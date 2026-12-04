#!/usr/bin/env python3
"""Hours and cost of the full run, from the timing run's measured speed (on the pod, or on the Mac afterwards).

    python tools/model/gpu/estimate.py models/v2/timing-gpu tools/model/train/configs/full-gpu.json [PRICE_PER_HOUR]

Speed = median tokens/s of the timing run's log windows after the first (the first one includes start-up).
Tokens of the full run = real tokens of models/data/v2/train.jsonl (input + output + </s>) x epochs, the same
count train.py reports. Evals: one per eval.every steps, each as long as the timing run's final eval scaled by
the decode rows. Cap = projected hours x 1.3 + 1 h (fetching the weights), rounded up.
stdout = a Markdown table for the owner.
"""
import json
import math
import os
import statistics
import sys


def main(run_dir: str, config_path: str, price: str = "") -> int:
    here = os.path.dirname(os.path.abspath(__file__))
    repo = os.path.dirname(os.path.dirname(os.path.dirname(here)))
    recs = [json.loads(line) for line in open(os.path.join(run_dir, "log.jsonl"), encoding="utf-8") if line.strip()]
    train = [r for r in recs if r.get("kind") == "train"]
    evals = [r for r in recs if r.get("kind") == "eval"]
    hw = next((r for r in recs if r.get("kind") == "hardware"), {})
    if len(train) < 3:
        raise SystemExit("estimate.py: the timing run logged fewer than 3 windows")
    tok_s = statistics.median(r["tok_s"] for r in train[1:])
    cfg = json.load(open(config_path, encoding="utf-8"))
    timing_cfg = json.load(open(os.path.join(run_dir, "final", "run.json"), encoding="utf-8"))["config"] \
        if os.path.exists(os.path.join(run_dir, "final", "run.json")) else {}
    tokens_epoch = 0
    rows = 0
    with open(os.path.join(repo, cfg["data"]["dir"], "train.jsonl"), encoding="utf-8") as f:
        for line in f:
            r = json.loads(line)
            tokens_epoch += len(r["sing"]) + len(r["khmer"]) + 2
            rows += 1
    steps_per_token = train[-1]["step"] / max(1, train[-1]["tokens"])
    total_tokens = tokens_epoch * cfg["epochs"]
    total_steps = total_tokens * steps_per_token
    eval_s = evals[-1]["seconds"] if evals else 60.0
    eval_rows = (timing_cfg.get("eval") or {}).get("decode_rows", 200)
    eval_s_full = eval_s * cfg["eval"]["decode_rows"] / max(1, eval_rows)
    n_evals = math.ceil(total_steps / cfg["eval"]["every"])
    train_h = total_tokens / tok_s / 3600
    eval_h = n_evals * eval_s_full / 3600
    total_h = train_h + eval_h
    cap = math.ceil(total_h * 1.3 + 1)
    print(f"## Full-run estimate from the timing run ({hw.get('gpu', '?')}, driver {hw.get('driver', '?')}, "
          f"CUDA {hw.get('cuda', '?')})")
    print()
    print("| | Value |")
    print("|---|---|")
    print(f"| measured speed (median of {len(train) - 1} windows) | {tok_s:,.0f} tokens/s |")
    print(f"| full run: {cfg['epochs']} epochs x {rows:,} pairs | {total_tokens / 1e6:,.0f}M tokens, ~{total_steps:,.0f} steps |")
    print(f"| training | {train_h:.1f} h |")
    print(f"| {n_evals} accuracy checks (~{eval_s_full:.0f} s each) | {eval_h:.2f} h |")
    print(f"| **total** | **{total_h:.1f} h** |")
    print(f"| hard cap to use (x 1.3 + 1 h for fetching) | {cap} h |")
    if price:
        p = float(price)
        print(f"| cost at ${p:.2f}/h: expected / at most (cap) | **${p * total_h:.2f}** / ${p * cap:.2f} |")
    else:
        print("| cost | give the hourly price: estimate.py ... PRICE |")
    print(f"| for comparison: this Mac (3-epoch run, 12.2k tokens/s, MPS) | {total_tokens / 12216 / 3600:.1f} h, $0 |")
    return 0


if __name__ == "__main__":
    if len(sys.argv) < 3:
        print(__doc__, file=sys.stderr)
        sys.exit(2)
    sys.exit(main(*sys.argv[1:4]))
