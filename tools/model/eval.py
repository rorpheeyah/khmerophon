#!/usr/bin/env python3
"""Accuracy of a model folder on docs/eval/*.tsv, with the same logic and settings as the app.

    python tools/model/eval.py --model models/akkhara-mini/onnx [--json tools/model/out/eval.json]
    python tools/model/eval.py --model models/akkhara-mini-kv/onnx     # KV-cache export (export.py)
    python tools/model/eval.py --model models/akkhara-byt5-small-kv/onnx   # ByT5-Small, EVAL ONLY (BYT5.md)

The folder decides the model: encoder.int8.onnx + decoder.int8.onnx (original, no cache) or
encoder_model.int8.onnx + decoder_model_merged.int8.onnx (KV cache, tools/model/export.py); a folder with
a ByT5 byte tokenizer (tools/model/export_byt5.py) runs byte_model.KvByteModel with the same settings.
Native ORT's KleidiAI int8 kernels are off unless --kleidiai (Mac = Linux = browser numerics).

Every row is typed into one fresh LiveEngine with the keyboard's Sing-mode rules (ime_sim.py,
from AkkharaIME.kt): the marks , . ? " ! commit the buffer and go in as typed (ASCII), a space
with an empty buffer goes in as a literal space, everything else goes into the buffer.
  greedy #1 = every commit takes quick(buffer)            (what the user sees while typing)
  top-1     = every commit takes candidates(buffer)[0]    (the user paused, so top-5 was ready)
  top-5     = candidates of the last buffer, each put back into the full output
Metrics:
  top-1 = output == expected      top-5 = expected in the top-5 list      greedy = quick output
  CER = edit distance / expected length (code points), summed over the file (top-1 and greedy)
Strings are compared exactly (no Unicode normalisation; TSV cells are trimmed at the ends), with one exception
(owner, 2026-12-05): subscript ta ្ត (U+17D2 U+178F) and subscript da ្ដ (U+17D2 U+178A) look the same and both
are typed for the same words (ស្តាប់ / ស្ដាប់), so they count as equal (same_looking). Outputs are kept as typed.
--by-note (V2-0): one more table, real_chat.tsv per category named in its `note` column (CATEGORIES below;
a note may name several, split on commas, semicolons, slashes or spaces; other words are ignored; rows that
name none count as "untagged"); the JSON gets real_chat.by_note. Without the flag the output is unchanged.
stdout is Markdown and deterministic (no timings); timings go to stderr.
Exit code: 0 whatever the accuracy, non-zero on errors (missing files, malformed TSV, crash).
"""
import argparse
import hashlib
import json
import os
import re
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import numpy as np  # noqa: E402
import onnxruntime as ort  # noqa: E402

from ime_sim import PUNCT, type_row  # noqa: E402
from live_engine import LiveEngine  # noqa: E402
from mini_model import MAX_IN, KvMiniModel, MiniModel, open_model  # noqa: E402

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
# --by-note: the categories of docs/OWN_MODEL.md section 4 (E2-E7), in this order, then "untagged"
CATEGORIES = ("names", "numbers", "mixed", "abbrev", "long", "glued", "chat")
UNTAGGED = "untagged"
# The scoring rules' version: part of the scoreboard's cache key, so a rule change re-runs every model.
SCORING = "2026-12-05 subscript ta = subscript da"
COENG_TA, COENG_DA = "\u17d2\u178f", "\u17d2\u178a"


class EvalError(Exception):
    pass


def read_tsv(path: str, required: list[str]) -> list[dict]:
    """UTF-8 TSV with one header line. Blank lines are skipped; cells are trimmed at the ends."""
    with open(path, encoding="utf-8") as f:
        lines = f.read().split("\n")
    header = [h.strip().lstrip("﻿") for h in lines[0].rstrip("\r").split("\t")]
    for col in required:
        if col not in header:
            raise EvalError(f"{path}: header has no '{col}' column (got {header})")
    rows = []
    for n, line in enumerate(lines[1:], start=2):
        line = line.rstrip("\r")
        if not line.strip():
            continue
        cells = [c.strip() for c in line.split("\t")]
        row = {h: (cells[i] if i < len(cells) else "") for i, h in enumerate(header)}
        for col in required:
            if not row[col]:
                raise EvalError(f"{path}:{n}: empty '{col}'")
        row["line"] = n
        rows.append(row)
    return rows


def edit_distance(a: str, b: str) -> int:
    """Levenshtein distance over code points."""
    if len(a) < len(b):
        a, b = b, a
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]


def same_looking(s: str) -> str:
    """The form strings are compared in: subscript da written as subscript ta (they look the same)."""
    return s.replace(COENG_DA, COENG_TA)


def sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def run_rows(model: MiniModel, rows: list[dict], args) -> list[dict]:
    out = []
    for row in rows:
        engine = LiveEngine(model, chunk_words=args.chunk, k=args.k, beams=args.beams)
        typed = type_row(engine, row["sing"])
        quick, cands, top1 = typed["quick"], typed["candidates"], typed["top1"]
        exp = same_looking(row["expected"])
        r = {k: v for k, v in row.items()}
        r.update({
            "quick": quick,
            "candidates": cands,
            "segments": typed["segments"],
            "top1": top1,
            "top1_ok": same_looking(top1) == exp,
            "top5_ok": exp in [same_looking(c) for c in cands],
            "quick_ok": same_looking(quick) == exp,
            "top1_edits": edit_distance(exp, same_looking(top1)),
            "quick_edits": edit_distance(exp, same_looking(quick)),
            "expected_len": len(exp),
        })
        out.append(r)
    return out


def summarize(results: list[dict]) -> dict:
    n = len(results)
    chars = sum(r["expected_len"] for r in results)
    return {
        "rows": n,
        "top1": sum(r["top1_ok"] for r in results),
        "top5": sum(r["top5_ok"] for r in results),
        "quick": sum(r["quick_ok"] for r in results),
        "expected_chars": chars,
        "top1_edits": sum(r["top1_edits"] for r in results),
        "quick_edits": sum(r["quick_edits"] for r in results),
        "cer_top1": (sum(r["top1_edits"] for r in results) / chars) if chars else 0.0,
        "cer_quick": (sum(r["quick_edits"] for r in results) / chars) if chars else 0.0,
    }


def note_tags(note: str) -> list[str]:
    """Categories named in a `note` cell, in CATEGORIES order; [UNTAGGED] when it names none."""
    words = {w for w in re.split(r"[\s,;/]+", (note or "").lower()) if w}
    tags = [c for c in CATEGORIES if c in words]
    return tags or [UNTAGGED]


def by_note(results: list[dict]) -> dict[str, dict]:
    """summarize() per category; every category is listed, with 0 rows when none is tagged."""
    groups: dict[str, list[dict]] = {c: [] for c in (*CATEGORIES, UNTAGGED)}
    for r in results:
        for tag in note_tags(r.get("note", "")):
            groups[tag].append(r)
    return {c: summarize(rs) for c, rs in groups.items()}


def frac(a: int, n: int) -> str:
    return f"{a}/{n} ({100.0 * a / n:.1f}%)" if n else "0/0"


def md(s: str) -> str:
    return s.replace("|", "\\|") if s else "(empty)"


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--model", required=True, help="model folder (encoder, decoder, tokenizer.json, abbreviations.tsv)")
    p.add_argument("--real-chat", default=os.path.join(REPO, "docs/eval/real_chat.tsv"))
    p.add_argument("--context", default=os.path.join(REPO, "docs/eval/context.tsv"))
    p.add_argument("--beams", type=int, default=5, help="beam size (app: 5)")
    p.add_argument("--k", type=int, default=5, help="candidates returned (app: 5)")
    p.add_argument("--chunk", type=int, default=6, help="words per chunk (app: 6)")
    p.add_argument("--threads", type=int, default=0, help="ORT intra-op threads, 0 = ORT default (app: 4)")
    p.add_argument("--encoder", default=None, help="encoder file (default: from the folder)")
    p.add_argument("--decoder", default=None, help="decoder file (default: from the folder)")
    p.add_argument("--kleidiai", action="store_true",
                   help="keep native ORT's KleidiAI int8 kernels on (Apple arm64; default off)")
    p.add_argument("--json", help="write machine-readable results here")
    p.add_argument("--by-note", action="store_true",
                   help=f"also real_chat per category of its note column ({', '.join(CATEGORIES)})")
    args = p.parse_args(argv)
    if args.beams < 1 or args.k < 1 or args.chunk < 1 or args.threads < 0:
        p.error("--beams, --k, --chunk must be >= 1 and --threads >= 0")

    real = read_tsv(args.real_chat, ["sing", "expected"])
    ctx = read_tsv(args.context, ["sing", "expected", "ambiguous"])

    t0 = time.perf_counter()
    model = open_model(args.model, threads=args.threads, encoder_file=args.encoder, decoder_file=args.decoder,
                       kleidiai=args.kleidiai)
    args.encoder, args.decoder = model.encoder_file, model.decoder_file
    load_s = time.perf_counter() - t0
    t0 = time.perf_counter()
    real_res = run_rows(model, real, args)
    ctx_res = run_rows(model, ctx, args)
    run_s = time.perf_counter() - t0
    print(f"[eval] model load {load_s * 1000:.0f} ms, {len(real) + len(ctx)} rows in {run_s:.2f} s",
          file=sys.stderr)

    real_sum = summarize(real_res)
    ctx_sum = summarize(ctx_res)
    by_word: dict[str, dict] = {}
    for r in ctx_res:
        w = by_word.setdefault(r["ambiguous"], {"rows": 0, "top1": 0})
        w["rows"] += 1
        w["top1"] += int(r["top1_ok"])
    by_word = dict(sorted(by_word.items()))

    byte_model = getattr(model, "byte_tokenizer", False)  # ByT5 (eval only); False for akkhara-mini
    tokenizer_files = getattr(model, "tokenizer_files", ("tokenizer.json",))
    files = {f: sha256(os.path.join(args.model, f))
             for f in (args.encoder, args.decoder, *tokenizer_files, "abbreviations.tsv")
             if os.path.exists(os.path.join(args.model, f))}
    settings = {"beams": args.beams, "k": args.k, "chunk_words": args.chunk, "threads": args.threads,
                "graph_optimization": "ALL", "provider": "CPUExecutionProvider", "kleidiai": args.kleidiai,
                "kv_cache": isinstance(model, KvMiniModel),
                "max_in": MAX_IN, "max_out": model.max_out, "punct": "".join(sorted(PUNCT))}
    if byte_model:
        settings["tokenizer"] = f"bytes (ByT5, offset {model.tokenizer.offset})"
    threads = "default threads" if args.threads == 0 else f"{args.threads} thread(s)"

    o = []
    o.append(f"## Eval: `{args.model}`")
    o.append("")
    o.append(f"Model: `{args.encoder}` {files.get(args.encoder, '?')[:12]}, `{args.decoder}` "
             f"{files.get(args.decoder, '?')[:12]} (sha256) · ORT {ort.__version__} CPU, {threads}, "
             f"KleidiAI {'on' if args.kleidiai else 'off'} · "
             f"{args.beams} beams, top-{args.k}, {args.chunk}-word chunks · "
             f"{len(model.abbreviations)} abbreviations · keyboard marks `, . ? \" !` go in as typed"
             + (f" · byte tokenizer (ByT5, offset {model.tokenizer.offset}), at most {model.max_out} bytes out, "
                "EVAL ONLY (docs/eval/BYT5.md)" if byte_model else ""))
    o.append("")
    o.append("| File | Rows | Top-1 | Top-5 | #1 while typing (greedy) | CER top-1 | CER greedy |")
    o.append("|---|---|---|---|---|---|---|")
    for name, s in ((os.path.basename(args.real_chat), real_sum), (os.path.basename(args.context), ctx_sum)):
        o.append(f"| {name} | {s['rows']} | {frac(s['top1'], s['rows'])} | {frac(s['top5'], s['rows'])} | "
                 f"{frac(s['quick'], s['rows'])} | {100 * s['cer_top1']:.2f}% | {100 * s['cer_quick']:.2f}% |")
    o.append("")
    o.append("| Context: ambiguous word | Rows | Top-1 |")
    o.append("|---|---|---|")
    for w, s in by_word.items():
        o.append(f"| `{md(w)}` | {s['rows']} | {frac(s['top1'], s['rows'])} |")
    o.append(f"| all | {ctx_sum['rows']} | {frac(ctx_sum['top1'], ctx_sum['rows'])} |")
    notes = by_note(real_res) if args.by_note else None
    if notes is not None:
        o.append("")
        o.append(f"| {os.path.basename(args.real_chat)}: category (note) | Rows | Top-1 | Top-5 | "
                 "#1 while typing (greedy) | CER top-1 |")
        o.append("|---|---|---|---|---|---|")
        for c, s in notes.items():
            cer = f"{100 * s['cer_top1']:.2f}%" if s["rows"] else "-"
            o.append(f"| {c if c == UNTAGGED else f'`{c}`'} | {s['rows']} | {frac(s['top1'], s['rows'])} | "
                     f"{frac(s['top5'], s['rows'])} | {frac(s['quick'], s['rows'])} | {cer} |")
    for name, res in ((os.path.basename(args.real_chat), real_res), (os.path.basename(args.context), ctx_res)):
        wrong = [r for r in res if not (r["top1_ok"] and r["quick_ok"])]
        o.append("")
        o.append(f"### Wrong in {name}: {len(wrong)} (top-1 or greedy #1 differs from expected)")
        if not wrong:
            continue
        o.append("")
        o.append("| Line | Input | Expected | Got (top-1) | Greedy #1 | In top-5 | Top-5 |")
        o.append("|---|---|---|---|---|---|---|")
        for r in wrong:
            o.append(f"| {r['line']} | {md(r['sing'])} | {md(r['expected'])} | "
                     f"{md(r['top1'])}{'' if r['top1_ok'] else ' (wrong)'} | "
                     f"{md(r['quick'])}{'' if r['quick_ok'] else ' (wrong)'} | "
                     f"{'yes' if r['top5_ok'] else 'no'} | {' / '.join(md(c) for c in r['candidates'])} |")
    print("\n".join(o))

    if args.json:
        def clean(rows):
            keep = ("line", "sing", "expected", "note", "ambiguous", "quick", "candidates", "segments", "top1",
                    "top1_ok", "top5_ok", "quick_ok", "top1_edits", "quick_edits")
            return [{k: r[k] for k in keep if k in r} for r in rows]
        doc = {
            "tool": "tools/model/eval.py",
            "format": 1,
            "model": {"dir": args.model, "sha256": files, "abbreviations": len(model.abbreviations)},
            "runtime": {"onnxruntime": ort.__version__, "numpy": np.__version__},
            "settings": settings,
            "real_chat": {"file": os.path.relpath(args.real_chat, REPO), "summary": real_sum,
                          "rows": clean(real_res), **({"by_note": notes} if notes is not None else {})},
            "context": {"file": os.path.relpath(args.context, REPO), "summary": ctx_sum,
                        "by_ambiguous": by_word, "rows": clean(ctx_res)},
        }
        os.makedirs(os.path.dirname(os.path.abspath(args.json)), exist_ok=True)
        with open(args.json, "w", encoding="utf-8") as f:
            json.dump(doc, f, ensure_ascii=False, indent=1, sort_keys=True)
            f.write("\n")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (EvalError, OSError) as e:
        print(f"eval.py: error: {e}", file=sys.stderr)
        sys.exit(2)
