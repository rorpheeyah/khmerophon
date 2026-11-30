"""Python port of android/app/src/main/java/com/akkhara/keyboard/LiveEngine.kt (line by line).

  - long text is cut into chunks of 6 words (the model was trained on 2-12-word pieces)
  - finished chunks are cached (top-5 per chunk), so each keystroke only recomputes the LAST chunk
  - quick(): greedy #1 for the last chunk (or its cached best); candidates(): top-5 for the last chunk
  - known abbreviations never reach the model (with_abbreviations)

No numpy / onnxruntime import here: the abbreviation test runs without the model.
The web playground (W1) must reproduce this file exactly; tools/model/eval.py is the reference.
"""
from collections import OrderedDict
from typing import Callable, Optional

import ktcompat as kt

TRAIL = ".,!?។៕"
CACHE_MAX = 500  # LinkedHashMap.removeEldestEntry: size > 500


def is_latin(c: str) -> bool:
    """c.code < 128 && c.isLetter()  ->  ASCII A-Z / a-z."""
    return ord(c) < 128 and c.isalpha()


def join(left: str, right: str) -> str:
    """No space between Khmer pieces; one space next to a Latin word (training target rule)."""
    if not left:
        return right
    if not right:
        return left
    if is_latin(left[-1]) or is_latin(right[0]):
        return left + " " + right
    return left + right


def drop_overlap(out: str, full: str) -> str:
    """'theanakear aba': do not repeat ធនាគារ already written (>= 3 letters).

    Kotlin indexes UTF-16 units, Python code points: identical for BMP text (all Khmer and ASCII).
    """
    for n in range(len(full) - 1, 2, -1):  # full.length - 1 downTo 3
        if out.endswith(full[:n]):
            return full[n:]
    return full


def with_abbreviations(text: str, table: dict, k: int,
                       top_fn: Callable[[str], list]) -> Optional[list]:
    """Top-k for text with known abbreviations, which are NOT sent to the model.

    #1 = other words from the model + abbreviation as typed, #2 = the same with the full Khmer
    name, then other candidates of the last plain piece. None when the text has no known
    abbreviation.
    """
    if not table:
        return None
    segs: list[tuple[bool, str]] = []  # (isAbbreviation, text)
    cur: list[str] = []
    for w in kt.words(text):
        core = w.rstrip(TRAIL)
        if core and kt.lowercase(core) in table:
            if cur:
                segs.append((False, " ".join(cur)))
                cur.clear()
            segs.append((True, w))
        else:
            cur.append(w)
    if cur:
        segs.append((False, " ".join(cur)))
    if not any(abbr for abbr, _ in segs):
        return None
    results = [[] if abbr else top_fn(v) for abbr, v in segs]
    last = None
    for i, (abbr, _) in enumerate(segs):
        if not abbr:
            last = i

    def build(alt: int, full: bool) -> str:
        out = ""
        for i, (abbr, v) in enumerate(segs):
            if abbr:
                core = v.rstrip(TRAIL)
                piece = drop_overlap(out, table[kt.lowercase(core)] + v[len(core):]) if full else v
            else:
                r = results[i]
                j = alt if i == last else 0
                piece = r[j] if j < len(r) else (r[0] if r else v)  # getOrNull(j) ?: firstOrNull() ?: v
            out = join(out, piece)
        return out

    cands = [build(0, False), build(0, True)]
    if last is not None:
        for j in range(1, len(results[last])):
            c = build(j, False)
            if c not in cands:
                cands.append(c)
            if len(cands) >= k:
                break
    return cands[:k]


class LiveEngine:
    """One engine per typing session; the chunk cache is shared across keystrokes."""

    def __init__(self, model, chunk_words: int = 6, k: int = 5, beams: int = 5):
        if chunk_words < 1:
            raise ValueError("chunk_words must be >= 1")
        self.model = model
        self.chunk_words = chunk_words
        self.k = k          # Kotlin: model.topK defaults (k = 5) and withAbbreviations(..., 5)
        self.beams = beams  # Kotlin: model.topK default (beams = 5)
        # LinkedHashMap(256, 0.75f, accessOrder = true) with eldest removal at size > 500
        self._cache: "OrderedDict[str, list]" = OrderedDict()

    # ---- LinkedHashMap in access order ---------------------------------------------------
    def _cache_get(self, key: str):
        r = self._cache.get(key)
        if r is not None:
            self._cache.move_to_end(key)
        return r

    def _cache_put(self, key: str, value: list) -> None:
        self._cache[key] = value
        self._cache.move_to_end(key)
        if len(self._cache) > CACHE_MAX:
            self._cache.popitem(last=False)

    # ---------------------------------------------------------------------------------------
    def chunks(self, text: str) -> list[str]:
        ws = kt.words(text)
        n = self.chunk_words
        return [" ".join(ws[i:i + n]) for i in range(0, len(ws), n)]

    def _top(self, chunk: str, cancelled=None) -> list:
        """Top-k of one chunk (cached). A cancelled (empty) result is NOT cached."""
        known = self._cache_get(chunk)
        if known is not None:
            return known
        r = self.model.top_k(chunk, k=self.k, beams=self.beams, cancelled=cancelled)
        if r:
            self._cache_put(chunk, r)
        return r

    def _prefix_of(self, cs: list[str]) -> str:
        acc = ""
        for c in cs[:-1]:
            t = self._top(c)
            acc = join(acc, t[0][0] if t else "")
        return acc

    def quick(self, text: str, cancelled=None) -> str:
        """#1 only, greedy for the last chunk (uses the cached top-5 if it is already known)."""
        r = with_abbreviations(text, self.model.abbreviations, 1,
                               lambda s: [self._quick_plain(s, cancelled)])
        if r is not None:
            return r[0] if r else ""
        return self._quick_plain(text, cancelled)

    def _quick_plain(self, text: str, cancelled) -> str:
        cs = self.chunks(text)
        if not cs:
            return ""
        last = cs[-1]
        known = self._cache_get(last)
        last_khmer = known[0][0] if known else self.model.greedy(last, cancelled)
        return join(self._prefix_of(cs), last_khmer)  # Kotlin order: greedy first, then prefixOf

    def candidates(self, text: str, cancelled=None) -> list[str]:
        """Top-k whole-text candidates: best finished chunks + each candidate of the last chunk."""
        r = with_abbreviations(text, self.model.abbreviations, self.k,
                               lambda s: self._candidates_plain(s, cancelled))
        if r is not None:
            return r
        return self._candidates_plain(text, cancelled)

    def _candidates_plain(self, text: str, cancelled) -> list[str]:
        cs = self.chunks(text)
        if not cs:
            return []
        prefix = self._prefix_of(cs)
        return [join(prefix, t) for t, _ in self._top(cs[-1], cancelled)]
