#!/usr/bin/env python3
"""Notebook 4 (chapters 7 and 8): greedy decoding vs beam search on akkhara-mini, step by step and timed.

    tools/model/.venv/bin/python docs/book/learn/notebooks/04_greedy_vs_beam.py
    ... --model models/akkhara-mini/onnx        # the original files (no KV cache): slower, same answers
    ... --text "sok sabay te"                   # your own input

The model is akkhara-mini by Ing Muyleang (Apache-2.0, huggingface.co/muyleanging/Akkhara-Mini-Khmer-ONNX at
commit 0670120): `bash scripts/get_model.sh` puts the original in models/akkhara-mini/onnx/, and
`bash tools/model/run_export.sh` makes our KV-cache re-export in models/akkhara-mini-kv/onnx/ (preferred here).
It runs through tools/model/mini_model.py, the repo's Python reference of the app's search (same numerics).

This is the raw model on one whole input. The engine adds chunking, abbreviations and the typing rules on top
(docs/ENGINE.md, chapter 7). Timings are for your machine and this script only, not a benchmark row.
Needs numpy and onnxruntime (tools/model/requirements.txt; `bash tools/model/run_eval.sh` makes the venv).
The "# %%" lines mark the parts the chapters refer to. Run the whole file with plain python; editors that
run cells need Jupyter, which is not pinned in this repo and not needed.
"""
import argparse
import math
import os
import statistics
import sys
import time
from pathlib import Path

import numpy as np

REPO = Path(__file__).resolve().parents[4]
sys.path.insert(0, str(REPO / "tools" / "model"))
import mini_model  # noqa: E402  (tools/model/mini_model.py)

kv_dir = REPO / "models" / "akkhara-mini-kv" / "onnx"
orig_dir = REPO / "models" / "akkhara-mini" / "onnx"
p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
p.add_argument("--model", default=str(kv_dir if kv_dir.exists() else orig_dir))
p.add_argument("--text", default=None, help="an extra input to try")
p.add_argument("--threads", type=int, default=1, help="ONNX Runtime threads (1 = like the browser)")
args = p.parse_args()
if not os.path.exists(os.path.join(args.model, "tokenizer.json")):
    sys.exit(f"no model in {args.model}: run `bash scripts/get_model.sh` (and `bash tools/model/run_export.sh`)")


def show(title: str) -> None:
    print("\n" + title + "\n" + "-" * len(title), flush=True)


model = mini_model.open_model(args.model, threads=args.threads)
kind = "KV-cache re-export" if isinstance(model, mini_model.KvMiniModel) else "original (no KV cache)"
print(f"akkhara-mini by Ing Muyleang, {kind}: {args.model}")
tok = model.tokenizer

# %% 1. Greedy, one step at a time: the best letter wins, every time
show("1. Greedy, step by step: 'nh tv psar'")
text = "nh tv psar"
state = model._decoder_state(model._encode(text))  # private helpers of mini_model.py, used here to look inside
seq, parents = [mini_model.PAD], None
print("  step  chosen  p(chosen)   runner-up   p")
for step in range(40):
    lp = model._step(state, [seq], parents)[0]
    parents = [0]
    top = np.argsort(-lp)[:2]
    name = lambda i: "</s>" if i == mini_model.EOS else tok.id_to_char.get(int(i), "?")  # noqa: E731
    print(f"  {step:>4}  {name(top[0]):^6}  {math.exp(lp[top[0]]):9.4f}   {name(top[1]):^9}  {math.exp(lp[top[1]]):.4f}")
    if top[0] == mini_model.EOS:
        break
    seq.append(int(top[0]))
print("  result:", tok.decode(seq), " (model.greedy gives:", model.greedy(text) + ")")

# %% 2. Beam search: keep 5 partial answers, return the 5 best finished ones
show("2. Beam search (k = 5, beams = 5)")
inputs = ["nh tv psar", "knhom tov psar", "sok sabay te", "nh tv ផ្សារ"] + ([args.text] if args.text else [])
for t in inputs:
    g = model.greedy(t)
    top = model.top_k(t, k=5, beams=5)
    print(f"  {t!r}: greedy = {g}" + ("   (beam #1 differs!)" if top and top[0][0] != g else ""))
    whole = []
    for i, (khmer, score) in enumerate(top, 1):
        n = len(tok.encode(khmer))  # letters + </s>: the length the score was divided by
        whole.append(math.exp(float(score) * n))
        print(f"     {i}. {khmer:<16} score {float(score):8.4f}   p(whole answer) = exp(score x {n}) = "
              f"{whole[-1]:.4f}")
    best = int(np.argmax(whole))
    if best != 0:
        print(f"     -> #{best + 1} has the highest probability as a whole, but dividing by length ranks it lower")
print("  score = sum of log-probabilities / length (mini_model.top_k), so long and short answers compare fairly")

# %% 3. Cost: more beams, more work
show("3. Time per call (p50 of 15 runs, this machine, 1 input)")


def p50(fn, runs=15):
    fn()  # warm-up
    ts = []
    for _ in range(runs):
        t0 = time.perf_counter()
        fn()
        ts.append((time.perf_counter() - t0) * 1000)
    return statistics.median(ts)


print(f"  greedy           {p50(lambda: model.greedy(text)):7.1f} ms")
for beams in (1, 3, 5, 10):
    ms = p50(lambda: model.top_k(text, k=min(5, beams), beams=beams))
    print(f"  beams = {beams:<2}       {ms:7.1f} ms   #1 = {model.top_k(text, k=1, beams=beams)[0][0]}")
print("  (one-off numbers for learning; real measurements go through /bench and docs/BENCHMARKS.md)")

# %% 4. Abbreviations: some inputs never reach the model
show("4. The abbreviation table shipped with the model")
ab = model.abbreviations
print(f"  {len(ab)} entries in abbreviations.tsv; for example: " +
      ", ".join(f"{k} -> {v}" for k, v in list(ab.items())[:3]))
print("  The engine looks these up before it calls the model (docs/ENGINE.md); this script does not.")
