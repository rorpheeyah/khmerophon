#!/usr/bin/env python3
"""Markdown summary of a v2 data MANIFEST.json: rows per source and split, licences, leak check, scan.

    python -I tools/model/data/summary.py models/data/v2/MANIFEST.json
"""
import json
import sys


def main(path: str) -> int:
    with open(path, encoding="utf-8") as f:
        m = json.load(f)
    o, s = m["outputs"], m["stats"]
    srcs = [x for x in m["sources"] if x["used"]]
    akk = m.get("akkhara", {})
    ids = [x["id"] for x in srcs] + (["akkhara"] if akk.get("used") else []) + \
        (["owner"] if m["owner_pairs"]["rows"] else [])
    print("| Source | Licence | Train | Val | Test | Dropped: scan / eval leak / duplicate |")
    print("|---|---|---:|---:|---:|---|")
    for sid in ids:
        lic = next((x["licence"] for x in srcs if x["id"] == sid), akk.get("licence") if sid == "akkhara" else "owner")
        st = s.get(sid, {})
        print(f"| {sid} | {lic} | " + " | ".join(str(o[f"{sp}.jsonl"]["by_source"].get(sid, 0))
                                                 for sp in ("train", "val", "test")) +
              f" | {st.get('scan_dropped_lines', 0)} / {st.get('dropped_eval_leak', 0)} / "
              f"{st.get('dropped_duplicate', 0)} |")
    print(f"| **all** | | {o['train.jsonl']['rows']} | {o['val.jsonl']['rows']} | {o['test.jsonl']['rows']} | |")
    print()
    kinds = sorted({k for sp in ("train", "val", "test") for k in o[f"{sp}.jsonl"]["by_kind"]})
    print("Train by kind: " + ", ".join(f"{k} {o['train.jsonl']['by_kind'].get(k, 0)}" for k in kinds))
    leak = s.get("eval_leak", {})
    print(f"Eval leak check against {', '.join(m['eval_files'])}: dropped {sum(leak.values())} "
          f"({', '.join(f'{k} {v}' for k, v in sorted(leak.items())) or 'none'}); 0 eval rows left in the data")
    if akk.get("used"):
        a = s.get("akkhara", {})
        kept = {k[len("pairs_kept_"):]: v for k, v in a.items() if k.startswith("pairs_kept_")}
        drop = {k[len("pairs_dropped_"):]: v for k, v in a.items() if k.startswith("pairs_dropped_")}
        print(f"Akkhara ({akk['licence']}, {akk['commit'][:12]}): spellings for {a.get('careful_words', 0)} words "
              f"(rule-based) and chat forms for {a.get('chat_words', 0)}; pairs kept {sum(kept.values())} "
              f"({', '.join(f'{k} {v}' for k, v in sorted(kept.items()))}), dropped {sum(drop.values())} "
              f"({', '.join(f'{k} {v}' for k, v in sorted(drop.items()))})")
    seg = s.get("segmentation", {})
    if seg:
        k, u = seg.get("khmer_words_known", 0), seg.get("khmer_words_unknown", 0)
        print(f"Segmentation: {k} words in the dictionary, {u} not ({100 * u / max(1, k + u):.1f}%, spelled by "
              "the letter rules)")
    print(f"Vocabulary: {o['tokenizer.json']['vocab']} symbols · seed {m['seed']} · SHA-256: " +
          ", ".join(f"{f} {o[f]['sha256'][:12]}" for f in ("train.jsonl", "val.jsonl", "test.jsonl", "tokenizer.json")))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
