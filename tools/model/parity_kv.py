#!/usr/bin/env python3
"""Parity of the KV-cache export against the original int8 model (docs/PLAN.md W2), row by row.

    python tools/model/parity_kv.py                              # default folders, gate 99 %
    python tools/model/parity_kv.py --sample 800 --json tools/model/out/parity-kv.json

Both models type every row exactly like eval.py (same LiveEngine, keyboard rules, 5 beams, top-5,
6-word chunks, KleidiAI off unless --kleidiai), on:
  gated     docs/eval/real_chat.tsv, docs/eval/context.tsv, web/parity/stress.tsv
  extra     --sample N: a seeded sample of the app's spelling dictionary
            (android/app/src/main/assets/dict/spellings.tsv, Wiktionary, CC BY-SA 4.0; read, not copied):
            N/2 single words and N/2 phrases of 2-6 words; expected = the dictionary's Khmer (phrases:
            the words joined without spaces, an approximation). Reported, not gated.
Reports top-1 / top-5 / greedy #1 / CER of each model against `expected` (where there is one), and every
row whose top-1 (or greedy #1, or top-5 list) differs between the two models.
Gate: the two top-1 outputs are identical on >= --gate % of the gated rows. Exit 0 = pass, 1 = below, 2 = error.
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
from mini_model import open_model  # noqa: E402

REPO = evalmod.REPO
GATED = ("docs/eval/real_chat.tsv", "docs/eval/context.tsv", "web/parity/stress.tsv")
SPELLINGS = "android/app/src/main/assets/dict/spellings.tsv"


def read_rows(rel: str) -> list[dict]:
    path = os.path.join(REPO, rel)
    with open(path, encoding="utf-8") as f:
        header = f.readline().rstrip("\n").split("\t")
    rows = evalmod.read_tsv(path, ["sing", "expected"] if "expected" in header else ["sing"])
    for r in rows:
        r["file"] = rel
        r["has_expected"] = r.get("expected", "-") not in ("", "-")
        r.setdefault("expected", "")
    return rows


def sample_rows(n: int, seed: int) -> list[dict]:
    entries = []
    with open(os.path.join(REPO, SPELLINGS), encoding="utf-8") as f:
        for line in f:
            parts = line.rstrip("\n").split("\t")
            if len(parts) < 2 or not parts[0] or not parts[1]:
                continue
            khmer, spellings = parts[0].strip(), [s.strip() for s in parts[1].split(",") if s.strip()]
            if spellings and all(c.isascii() and c.isalpha() for c in spellings[0]):
                entries.append((khmer, spellings))
    rng = random.Random(seed)
    rows = []
    for i in range(n):
        k = 1 if i < n // 2 else rng.randint(2, 6)
        picks = [rng.choice(entries) for _ in range(k)]
        sing = " ".join(rng.choice(sp) for _, sp in picks)
        rows.append({"file": f"{SPELLINGS} (sample)", "line": i + 1, "sing": sing,
                     "expected": "".join(kh for kh, _ in picks), "has_expected": True})
    return rows


def run(model, rows: list[dict], args) -> list[dict]:
    ns = argparse.Namespace(chunk=args.chunk, k=args.k, beams=args.beams)
    return evalmod.run_rows(model, rows, ns)


def metrics(res: list[dict]) -> dict:
    scored = [r for r in res if r["has_expected"]]
    chars = sum(len(r["expected"]) for r in scored)
    return {
        "rows": len(res), "with_expected": len(scored),
        "top1": sum(r["top1_ok"] for r in scored), "top5": sum(r["top5_ok"] for r in scored),
        "greedy": sum(r["quick_ok"] for r in scored),
        "cer_top1": sum(r["top1_edits"] for r in scored) / chars if chars else 0.0,
        "cer_greedy": sum(r["quick_edits"] for r in scored) / chars if chars else 0.0,
    }


def md(s: str) -> str:
    return s.replace("|", "\\|") if s else "(empty)"


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--a", default=os.path.join(REPO, "models/akkhara-mini/onnx"), help="original int8 folder")
    p.add_argument("--b", default=os.path.join(REPO, "models/akkhara-mini-kv/onnx"), help="KV-cache int8 folder")
    p.add_argument("--beams", type=int, default=5)
    p.add_argument("--k", type=int, default=5)
    p.add_argument("--chunk", type=int, default=6)
    p.add_argument("--threads", type=int, default=0)
    p.add_argument("--kleidiai", action="store_true", help="keep native ORT's KleidiAI kernels on (default off)")
    p.add_argument("--sample", type=int, default=0, help="extra rows from the spelling dictionary (not gated)")
    p.add_argument("--seed", type=int, default=20261202)
    p.add_argument("--gate", type=float, default=99.0, help="min %% of gated rows with identical top-1")
    p.add_argument("--json", help="write every row of both models here")
    args = p.parse_args(argv)

    models = {}
    for key, folder in (("a", args.a), ("b", args.b)):
        models[key] = open_model(folder, threads=args.threads, kleidiai=args.kleidiai)
    sets = {rel: read_rows(rel) for rel in GATED}
    if args.sample:
        sets["sample"] = sample_rows(args.sample, args.seed)

    results: dict[str, dict] = {}
    times = {"a": 0.0, "b": 0.0}
    for name, rows in sets.items():
        results[name] = {}
        for key, model in models.items():
            t = time.perf_counter()
            results[name][key] = run(model, rows, args)
            times[key] += time.perf_counter() - t

    def label(m) -> str:
        return f"`{m.encoder_file}` + `{m.decoder_file}` ({evalmod.sha256(os.path.join(m_dir[m], m.decoder_file))[:12]})"
    m_dir = {models["a"]: args.a, models["b"]: args.b}
    o = ["## Parity: KV-cache export vs original int8", "",
         f"A = {label(models['a'])} · B = {label(models['b'])} · ORT {ort.__version__} CPU, "
         f"KleidiAI {'on' if args.kleidiai else 'off'} · {args.beams} beams, top-{args.k}, {args.chunk}-word chunks", "",
         "| Rows | n | Top-1 A = B | Greedy #1 A = B | Top-5 list A = B | A top-1 / top-5 / greedy | "
         "B top-1 / top-5 / greedy | A CER top-1 / greedy | B CER top-1 / greedy |",
         "|---|---|---|---|---|---|---|---|---|"]
    gated_n = gated_same = 0
    changed = []
    summary = {}
    for name, res in results.items():
        a, b = res["a"], res["b"]
        same_t1 = sum(x["top1"] == y["top1"] for x, y in zip(a, b))
        same_q = sum(x["quick"] == y["quick"] for x, y in zip(a, b))
        same_t5 = sum(x["candidates"] == y["candidates"] for x, y in zip(a, b))
        ma, mb = metrics(a), metrics(b)
        n = len(a)
        if name != "sample":
            gated_n += n
            gated_same += same_t1
        acc = (lambda m: f"{m['top1']} / {m['top5']} / {m['greedy']} of {m['with_expected']}"
               if m["with_expected"] else "no expected")
        cer = (lambda m: f"{100 * m['cer_top1']:.2f}% / {100 * m['cer_greedy']:.2f}%" if m["with_expected"] else "-")
        title = name if name != "sample" else f"spellings sample (seed {args.seed}, not gated)"
        o.append(f"| {title} | {n} | {same_t1}/{n} | {same_q}/{n} | {same_t5}/{n} | {acc(ma)} | {acc(mb)} | "
                 f"{cer(ma)} | {cer(mb)} |")
        summary[name] = {"rows": n, "same_top1": same_t1, "same_greedy": same_q, "same_top5": same_t5,
                         "a": ma, "b": mb}
        for x, y in zip(a, b):
            if x["top1"] != y["top1"] or x["quick"] != y["quick"] or x["candidates"] != y["candidates"]:
                changed.append((name, x, y))
    pct = 100.0 * gated_same / gated_n if gated_n else 100.0
    ok = pct >= args.gate
    o += ["", f"Gated rows: top-1 identical on {gated_same}/{gated_n} ({pct:.1f}%), gate {args.gate:g}% -> "
              f"{'PASS' if ok else '**FAIL**'} · time A {times['a']:.1f} s, B {times['b']:.1f} s", ""]
    t1 = [c for c in changed if c[1]["top1"] != c[2]["top1"]]
    o.append(f"### Rows whose top-1 changed: {len(t1)}")
    if t1:
        o += ["", "| Set | Line | Input | Expected | A top-1 | B top-1 |", "|---|---|---|---|---|---|"]
        for name, x, y in t1:
            o.append(f"| {name} | {x['line']} | {md(x['sing'])} | {md(x['expected']) if x['has_expected'] else '-'} | "
                     f"{md(x['top1'])} | {md(y['top1'])} |")
    rest = [c for c in changed if c[1]["top1"] == c[2]["top1"]]
    o += ["", f"### Rows with the same top-1 but a different greedy #1 or top-5 list: {len(rest)}"]
    if rest:
        o += ["", "| Set | Line | Input | Greedy A / B | Top-5 A | Top-5 B |", "|---|---|---|---|---|---|"]
        for name, x, y in rest:
            g = md(x["quick"]) if x["quick"] == y["quick"] else f"{md(x['quick'])} / {md(y['quick'])}"
            o.append(f"| {name} | {x['line']} | {md(x['sing'])} | {g} | {' / '.join(map(md, x['candidates']))} | "
                     f"{' / '.join(map(md, y['candidates']))} |")
    print("\n".join(o))

    if args.json:
        keep = ("file", "line", "sing", "expected", "has_expected", "quick", "candidates", "top1", "top1_ok",
                "top5_ok", "quick_ok", "top1_edits", "quick_edits")
        doc = {"tool": "tools/model/parity_kv.py", "a": args.a, "b": args.b, "gate": args.gate, "pass": ok,
               "settings": {"beams": args.beams, "k": args.k, "chunk_words": args.chunk, "kleidiai": args.kleidiai,
                            "seed": args.seed, "sample": args.sample},
               "runtime": {"onnxruntime": ort.__version__}, "summary": summary,
               "rows": {name: {k: [{f: r[f] for f in keep if f in r} for r in v] for k, v in res.items()}
                        for name, res in results.items()}}
        os.makedirs(os.path.dirname(os.path.abspath(args.json)), exist_ok=True)
        with open(args.json, "w", encoding="utf-8") as f:
            json.dump(doc, f, ensure_ascii=False, indent=1)
            f.write("\n")
    return 0 if ok else 1


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (evalmod.EvalError, OSError, ValueError) as e:
        print(f"parity_kv.py: error: {e}", file=sys.stderr)
        sys.exit(2)
