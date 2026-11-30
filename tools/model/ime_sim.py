"""Sing-mode commit rules of android/.../AkkharaIME.kt, applied to a whole input string.

  onText(s):   if s in PUNCT -> commitBest(), then the mark is committed as typed (ASCII);
               otherwise s goes into the Latin buffer
  onSpace():   empty buffer -> a literal " " is committed; otherwise the space goes into the buffer
  commitBest() (buffer not empty): candidates[0] if the top-5 for this exact buffer is ready,
               otherwise quick(buffer); then the buffer is cleared. commitText() simply appends,
               there is no join() between committed pieces.

So the model never sees , . ? " ! and each piece after a mark starts with an empty buffer (no left
context). A space typed just before a mark stays in the buffer and is trimmed by the engine.
No numpy / onnxruntime import: the tests use a stub engine.
"""
import ktcompat as kt

PUNCT = frozenset(',.?"!')  # AkkharaIME.PUNCT


def segments(text: str) -> list[tuple[str, str]]:
    """Cut the typed text into ("model", buffer) and ("text", literal) pieces, in order.

    Consecutive literals are merged. A buffer is passed to the engine exactly as typed (it can end
    with a space). A blank but non-empty buffer commits "" in the app, so it yields no piece.
    """
    out: list[tuple[str, str]] = []
    buf = ""

    def literal(s: str) -> None:
        if out and out[-1][0] == "text":
            out[-1] = ("text", out[-1][1] + s)
        else:
            out.append(("text", s))

    def commit() -> None:
        nonlocal buf
        if buf and not kt.is_blank(buf):
            out.append(("model", buf))
        buf = ""

    for ch in text:
        if ch in PUNCT:
            commit()
            literal(ch)
        elif ch == " " and not buf:
            literal(" ")
        else:
            buf += ch
    commit()
    return out


def type_row(engine, text: str) -> dict:
    """Type `text` on one LiveEngine (cache shared across its pieces) and commit like the app.

    quick:      every commit takes quick(buffer)  (the user never paused: top-5 never ran)
    top1:       every commit takes candidates(buffer)[0]  (the user paused before each commit, so
                the top-5 for this exact buffer was ready, which is what commitBest() then uses)
    candidates: each candidate of the LAST model piece put back into the full output
                (committed prefix + candidate + any literal after it, e.g. a trailing mark)

    The greedy pass runs first: quick() returns a cached beam #1 when the last chunk's top-5 is
    known, so running candidates() first would change the greedy column. Beam results do not
    depend on the cache.
    """
    segs = segments(text)
    quick_parts = [engine.quick(s) if kind == "model" else s for kind, s in segs]

    top_parts: list[str] = []
    seg_info: list[dict] = []
    last_model = None
    last_cands: list[str] = []
    for i, (kind, s) in enumerate(segs):
        if kind == "text":
            top_parts.append(s)
            seg_info.append({"kind": "text", "text": s})
            continue
        cands = engine.candidates(s)
        best = cands[0] if cands else engine.quick(s)  # commitBest(): no top-5 -> quick()
        top_parts.append(best)
        seg_info.append({"kind": "model", "sing": s, "quick": quick_parts[i], "top1": best,
                         "candidates": cands})
        last_model, last_cands = i, (cands or [best])

    top1 = "".join(top_parts)
    if last_model is None:
        candidates = [top1]  # only marks / spaces: the text goes in as typed
    else:
        head = "".join(top_parts[:last_model])
        tail = "".join(top_parts[last_model + 1:])
        candidates = [head + c + tail for c in last_cands]
    return {"quick": "".join(quick_parts), "top1": top1, "candidates": candidates,
            "segments": seg_info}
