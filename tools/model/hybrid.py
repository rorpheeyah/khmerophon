#!/usr/bin/env python3
"""EVAL ONLY (PLAN V13, coordinator 2026-12-10): score a "hybrid" suggestion list built from two models' outputs.

    tools/model/.venv/bin/python -I tools/model/hybrid.py --v2 models/v2/<run>/onnx [--json OUT]

The order the owner wants: the common (chat) word #1, the exact spelling #2 (e.g. `nh` -> ខ្ញុំ #1, ញ #2).
Per row, each model's list = its top-1 output, then its top-5 candidates (duplicates dropped, in order):
  #1   = akkhara-mini KV's top-1
  #2   = v2's top-1 when it differs from #1, else v2's next candidate that differs
  #3-5 = akkhara-mini's remaining candidates (only akkhara-mini's: the list can be shorter than 5)
Reported: top-1 / top-2 / top-5 for akkhara-mini alone, v2 alone and the hybrid, on the owner's real chat rows
(--owner, git-ignored), Akkhara-Sing-Khmer's real_chat (owner's gated download, eval only) and the seeded sample
of our v2 test split (the scoreboard's rows). Same engine, settings and scoring as eval.py / scoreboard.py
(5 beams, top-5, 6-word chunks, 1 thread, KleidiAI off, ្ត = ្ដ). Nothing here changes the web app or the engine.
stdout = a Markdown table.
"""
import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import eval as evalmod  # noqa: E402
import scoreboard  # noqa: E402
from mini_model import open_model  # noqa: E402

REPO = evalmod.REPO
S = scoreboard.SETTINGS


def ranked(r: dict) -> list[str]:
    out = []
    for c in [r["top1"], *r["candidates"]]:
        if evalmod.same_looking(c) not in [evalmod.same_looking(o) for o in out]:
            out.append(c)
    return out


def hybrid(mini: dict, v2: dict) -> list[str]:
    m, v = ranked(mini), ranked(v2)
    out = m[:1]
    second = next((c for c in v if evalmod.same_looking(c) != evalmod.same_looking(out[0])), None)
    if second is not None:
        out.append(second)
    for c in m[1:]:
        if len(out) == 5:
            break
        if evalmod.same_looking(c) not in [evalmod.same_looking(o) for o in out]:
            out.append(c)
    return out


def hits(lists: list[list[str]], rows: list[dict]) -> dict:
    exp = [evalmod.same_looking(r["expected"]) for r in rows]
    at = {k: sum(e in [evalmod.same_looking(c) for c in lst[:k]] for e, lst in zip(exp, lists)) for k in (1, 2, 5)}
    return {"rows": len(rows), "top1": at[1], "top2": at[2], "top5": at[5]}


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--mini", default=os.path.join(REPO, "models/akkhara-mini-kv/onnx"))
    p.add_argument("--v2", required=True, help="a v2 export folder (models/v2/<run>/onnx)")
    p.add_argument("--owner", default=os.path.join(REPO, "tools/model/out/owner/real_chat_owner.tsv"))
    p.add_argument("--seed", type=int, default=20261202)
    p.add_argument("--test-rows", type=int, default=300)
    p.add_argument("--json", help="per-row lists and totals (keep it under tools/model/out/, git-ignored)")
    args = p.parse_args(argv)

    ns = argparse.Namespace(dict=0, test_rows=args.test_rows, seed=args.seed, akkhara_test=0, no_akkhara=False,
                            akkhara_dir=None)
    loaded = scoreboard.load_sets(ns)
    sets = {}
    if os.path.exists(args.owner):
        sets["owner real chat"] = evalmod.read_tsv(args.owner, ["sing", "expected"])
    for key, name in (("akk-real-chat", "Akkhara real_chat"), ("v2-test", "v2 test split (synthetic)")):
        if key in loaded:
            sets[name] = loaded[key]
    if not sets:
        raise SystemExit("hybrid: no eval set found")

    run = argparse.Namespace(chunk=S["chunk"], k=S["k"], beams=S["beams"])
    models = {k: open_model(f, threads=S["threads"], kleidiai=S["kleidiai"]) for k, f in (("mini", args.mini),
                                                                                          ("v2", args.v2))}
    doc = {"mini": os.path.relpath(args.mini, REPO), "v2": os.path.relpath(args.v2, REPO), "settings": S, "sets": {}}
    lines = [f"Hybrid list (eval only): #1 akkhara-mini KV top-1, #2 v2 `{doc['v2']}` top-1 (or its next "
             "different candidate), #3-5 akkhara-mini's remaining candidates. Counts, then percent.", "",
             "| Set | n | List | top-1 | top-2 | top-5 |", "|---|---|---|---|---|---|"]
    for name, rows in sets.items():
        res = {k: evalmod.run_rows(m, rows, run) for k, m in models.items()}
        lists = {"akkhara-mini": [ranked(r) for r in res["mini"]], "v2": [ranked(r) for r in res["v2"]]}
        lists["hybrid"] = [hybrid(a, b) for a, b in zip(res["mini"], res["v2"])]
        totals = {k: hits(v, rows) for k, v in lists.items()}
        doc["sets"][name] = {"totals": totals, "rows": [
            {"sing": r["sing"], "expected": r["expected"], **{k: lists[k][i] for k in lists}}
            for i, r in enumerate(rows)]}
        for k, t in totals.items():
            n = t["rows"]
            cell = " | ".join(f"{t[c]} ({100 * t[c] / n:.1f}%)" for c in ("top1", "top2", "top5"))
            lines.append(f"| {name} | {n} | {k} | {cell} |")
        print(f"[hybrid] {name}: {len(rows)} rows", file=sys.stderr, flush=True)
    if args.json:
        os.makedirs(os.path.dirname(os.path.abspath(args.json)), exist_ok=True)
        with open(args.json, "w", encoding="utf-8") as f:
            json.dump(doc, f, ensure_ascii=False, indent=1)
    print("\n".join(lines))
    return 0


if __name__ == "__main__":
    sys.exit(main())
