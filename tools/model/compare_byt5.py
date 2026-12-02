#!/usr/bin/env python3
"""EVAL ONLY: accuracy of ByT5-Small (fp32, int8) next to akkhara-mini (original, KV) on one harness.

    python tools/model/compare_byt5.py [--sample 800] [--subsample N] [--json F] [--rows-md F]
    (bash tools/model/run_byt5.sh runs it with the documented settings; docs/eval/BYT5.md has the results)

Models (owner's exception to hard rule 4, 2026-12-02: ByT5 is measured, never shipped):
  mini       akkhara-mini original int8       models/akkhara-mini/onnx (scripts/get_model.sh)
  mini-kv    akkhara-mini KV-cache int8       models/akkhara-mini-kv/onnx (tools/model/export.py)
  byt5-fp32  ByT5-Small KV-cache fp32         models/akkhara-byt5-small-kv/onnx (tools/model/export_byt5.py)
  byt5-int8  ByT5-Small KV-cache int8         same folder, the int8 files
Every row is typed exactly like eval.py and parity_kv.py: one fresh LiveEngine per row, the keyboard's
Sing-mode rules, 5 beams, top-5, 6-word chunks, akkhara-mini's abbreviation table, KleidiAI off.
Sets: docs/eval/real_chat.tsv, docs/eval/context.tsv, web/parity/stress.tsv (no expected: differences only),
and --sample N rows of the spelling dictionary (parity_kv.sample_rows with the same seed = the same rows as
`parity_kv.py --sample N`); --subsample M keeps a seeded random M of those N (for a slow model).
Metrics as in eval.py: top-1 / top-5 / greedy #1 exact match, CER = edits / expected letters.

stdout = Markdown, deterministic (timings go to stderr and the JSON). The dictionary sample's rows are
written only to --rows-md / --json (git-ignored tools/model/out/): its Khmer is Wiktionary text
(CC BY-SA 4.0), read at run time and never copied into a committed file.
"""
import argparse
import json
import os
import random
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import onnxruntime as ort  # noqa: E402

import eval as evalmod  # noqa: E402
import parity_kv  # noqa: E402
from mini_model import open_model  # noqa: E402

REPO = evalmod.REPO
BYT5 = "models/akkhara-byt5-small-kv/onnx"
MODELS = {  # key: (label, folder, encoder, decoder)
    "mini": ("Mini original int8", "models/akkhara-mini/onnx", None, None),
    "mini-kv": ("Mini KV int8", "models/akkhara-mini-kv/onnx", None, None),
    "byt5-fp32": ("ByT5 fp32 KV", BYT5, "encoder_model.onnx", "decoder_model_merged.onnx"),
    "byt5-int8": ("ByT5 int8 KV", BYT5, "encoder_model.int8.onnx", "decoder_model_merged.int8.onnx"),
}
A, B = "mini-kv", "byt5-int8"   # the pair whose differing rows are listed


def md(s: str) -> str:
    return parity_kv.md(s)


def pct(a: int, n: int) -> str:
    return f"{a}/{n} ({100.0 * a / n:.1f}%)" if n else "-"


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--models", default=",".join(MODELS), help=f"comma list of {', '.join(MODELS)}")
    p.add_argument("--beams", type=int, default=5)
    p.add_argument("--k", type=int, default=5)
    p.add_argument("--chunk", type=int, default=6)
    p.add_argument("--threads", type=int, default=0)
    p.add_argument("--kleidiai", action="store_true", help="keep native ORT's KleidiAI kernels on (default off)")
    p.add_argument("--sample", type=int, default=800, help="dictionary rows (parity_kv.py --sample); 0 = none")
    p.add_argument("--seed", type=int, default=20261202, help="parity_kv.py's seed")
    p.add_argument("--subsample", type=int, default=0, help="keep a seeded random M of the --sample rows")
    p.add_argument("--json", help="every row of every model (git-ignored path)")
    p.add_argument("--rows-md", help="every differing row incl. the dictionary sample (git-ignored path)")
    args = p.parse_args(argv)
    keys = [k for k in args.models.split(",") if k]
    if any(k not in MODELS for k in keys):
        p.error(f"--models: one of {', '.join(MODELS)}")

    sets = {rel: parity_kv.read_rows(rel) for rel in parity_kv.GATED}
    if args.sample:
        rows = parity_kv.sample_rows(args.sample, args.seed)
        if args.subsample and args.subsample < len(rows):
            keep = sorted(random.Random(args.seed).sample(range(len(rows)), args.subsample))
            rows = [rows[i] for i in keep]
        sets["sample"] = rows
    sample_title = (f"dictionary sample (seed {args.seed}, {len(sets['sample'])} of {args.sample}"
                    f"{', subsample' if args.subsample and args.subsample < args.sample else ''})"
                    if "sample" in sets else "")

    results: dict[str, dict[str, list]] = {name: {} for name in sets}
    times: dict[str, dict[str, float]] = {k: {} for k in keys}
    files: dict[str, dict] = {}
    for k in keys:
        label, folder, enc, dec = MODELS[k]
        t = time.perf_counter()
        model = open_model(os.path.join(REPO, folder), threads=args.threads, encoder_file=enc, decoder_file=dec,
                           kleidiai=args.kleidiai)
        load = time.perf_counter() - t
        files[k] = {"folder": folder, "encoder": model.encoder_file, "decoder": model.decoder_file,
                    "decoder_sha256": evalmod.sha256(os.path.join(REPO, folder, model.decoder_file)),
                    "encoder_sha256": evalmod.sha256(os.path.join(REPO, folder, model.encoder_file))}
        for name, rows in sets.items():
            t = time.perf_counter()
            results[name][k] = parity_kv.run(model, rows, args)
            times[k][name] = time.perf_counter() - t
            print(f"[compare] {label}: {name} {len(rows)} rows in {times[k][name]:.1f} s", file=sys.stderr, flush=True)
        print(f"[compare] {label}: load {load * 1000:.0f} ms, total {sum(times[k].values()):.1f} s", file=sys.stderr)
        del model

    o = ["## ByT5-Small vs akkhara-mini: accuracy (EVAL ONLY, owner's exception to hard rule 4)", "",
         "Models: " + " · ".join(f"{MODELS[k][0]} = `{files[k]['folder']}` `{files[k]['decoder']}` "
                                 f"{files[k]['decoder_sha256'][:12]}" for k in keys), "",
         f"ORT {ort.__version__} CPU, KleidiAI {'on' if args.kleidiai else 'off'} · {args.beams} beams, "
         f"top-{args.k}, {args.chunk}-word chunks · akkhara-mini's abbreviation table for every model · "
         "rows typed like eval.py", "",
         "| Set | n | Model | Top-1 | Top-5 | Greedy #1 | CER top-1 | CER greedy |",
         "|---|---|---|---|---|---|---|---|"]
    summary: dict[str, dict] = {}
    for name, res in results.items():
        title = sample_title if name == "sample" else name
        summary[name] = {}
        for k in keys:
            m = parity_kv.metrics(res[k])
            summary[name][k] = m
            if m["with_expected"]:
                o.append(f"| {title} | {m['rows']} | {MODELS[k][0]} | {pct(m['top1'], m['with_expected'])} | "
                         f"{pct(m['top5'], m['with_expected'])} | {pct(m['greedy'], m['with_expected'])} | "
                         f"{100 * m['cer_top1']:.2f}% | {100 * m['cer_greedy']:.2f}% |")
            else:
                o.append(f"| {title} | {m['rows']} | {MODELS[k][0]} | no expected | | | | |")

    pairs = [(x, y) for x, y in ((A, B), ("byt5-fp32", "byt5-int8"), ("mini", "mini-kv"), ("mini-kv", "byt5-fp32"))
             if x in keys and y in keys]
    if pairs:
        o += ["", "| Set | n | " + " | ".join(f"top-1 {MODELS[x][0]} = {MODELS[y][0]}" for x, y in pairs) + " |",
              "|---|---|" + "---|" * len(pairs)]
        for name, res in results.items():
            n = len(sets[name])
            same = [sum(a["top1"] == b["top1"] for a, b in zip(res[x], res[y])) for x, y in pairs]
            o.append(f"| {sample_title if name == 'sample' else name} | {n} | " +
                     " | ".join(f"{s}/{n}" for s in same) + " |")
            summary[name]["same_top1"] = {f"{x}={y}": s for (x, y), s in zip(pairs, same)}

    diff_rows: list[tuple[str, dict, dict]] = []
    if A in keys and B in keys:
        for name, res in results.items():
            for a, b in zip(res[A], res[B]):
                if a["top1"] != b["top1"] or a["quick"] != b["quick"] or a["candidates"] != b["candidates"]:
                    diff_rows.append((name, a, b))
        # outcome breakdown against expected (rows with an expected value)
        o += ["", f"### {MODELS[A][0]} vs {MODELS[B][0]}: top-1 against expected", "",
              "| Set | n | both right | only ByT5 right | only Mini right | both wrong, same | both wrong, different |",
              "|---|---|---|---|---|---|---|"]
        for name, res in results.items():
            scored = [(a, b) for a, b in zip(res[A], res[B]) if a["has_expected"]]
            if not scored:
                continue
            c = [sum(a["top1_ok"] and b["top1_ok"] for a, b in scored),
                 sum(b["top1_ok"] and not a["top1_ok"] for a, b in scored),
                 sum(a["top1_ok"] and not b["top1_ok"] for a, b in scored),
                 sum(not a["top1_ok"] and not b["top1_ok"] and a["top1"] == b["top1"] for a, b in scored),
                 sum(not a["top1_ok"] and not b["top1_ok"] and a["top1"] != b["top1"] for a, b in scored)]
            o.append(f"| {sample_title if name == 'sample' else name} | {len(scored)} | " +
                     " | ".join(map(str, c)) + " |")
            summary[name]["outcome_top1"] = dict(zip(
                ("both_right", "only_byt5", "only_mini", "both_wrong_same", "both_wrong_different"), c))

        def table(rows):
            t = ["| Set | Line | Input | Expected | Mini KV top-1 | ByT5 int8 top-1 | Greedy Mini / ByT5 | "
                 "Mini KV top-5 | ByT5 int8 top-5 |", "|---|---|---|---|---|---|---|---|---|"]
            for name, a, b in rows:
                exp = md(a["expected"]) if a["has_expected"] else "-"
                mark = (lambda r: "" if not r["has_expected"] else (" ✓" if r["top1_ok"] else " ✗"))
                g = md(a["quick"]) if a["quick"] == b["quick"] else f"{md(a['quick'])} / {md(b['quick'])}"
                t.append(f"| {name} | {a['line']} | {md(a['sing'])} | {exp} | {md(a['top1'])}{mark(a)} | "
                         f"{md(b['top1'])}{mark(b)} | {g} | {' / '.join(map(md, a['candidates']))} | "
                         f"{' / '.join(map(md, b['candidates']))} |")
            return t

        listed = [r for r in diff_rows if r[0] != "sample"]
        in_sample = len(diff_rows) - len(listed)
        o += ["", f"### Rows where {MODELS[B][0]} and {MODELS[A][0]} differ (top-1, greedy #1 or top-5 list): "
                  f"{len(listed)} outside the dictionary sample" +
              (f", {in_sample} in it (listed only in the git-ignored --rows-md file)" if "sample" in sets else "")]
        if listed:
            o += [""] + table(listed)
    print("\n".join(o))

    if args.rows_md:
        os.makedirs(os.path.dirname(os.path.abspath(args.rows_md)), exist_ok=True)
        with open(args.rows_md, "w", encoding="utf-8") as f:
            f.write(f"# Every row where {MODELS[B][0]} and {MODELS[A][0]} differ ({len(diff_rows)})\n\n"
                    "Git-ignored: the dictionary sample's Khmer is Wiktionary text (CC BY-SA 4.0).\n\n")
            f.write("\n".join(table(diff_rows) if diff_rows else ["(none)"]) + "\n")
    if args.json:
        keep = ("file", "line", "sing", "expected", "has_expected", "quick", "candidates", "top1", "top1_ok",
                "top5_ok", "quick_ok", "top1_edits", "quick_edits")
        doc = {"tool": "tools/model/compare_byt5.py", "eval_only": True, "models": files,
               "settings": {"beams": args.beams, "k": args.k, "chunk_words": args.chunk, "threads": args.threads,
                            "kleidiai": args.kleidiai, "seed": args.seed, "sample": args.sample,
                            "subsample": args.subsample},
               "runtime": {"onnxruntime": ort.__version__}, "seconds": times, "summary": summary,
               "rows": {name: {k: [{f: r[f] for f in keep if f in r} for r in v] for k, v in res.items()}
                        for name, res in results.items()}}
        os.makedirs(os.path.dirname(os.path.abspath(args.json)), exist_ok=True)
        with open(args.json, "w", encoding="utf-8") as f:
            json.dump(doc, f, ensure_ascii=False, indent=1)
            f.write("\n")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (evalmod.EvalError, OSError, ValueError) as e:
        print(f"compare_byt5.py: error: {e}", file=sys.stderr)
        sys.exit(2)
