#!/usr/bin/env bash
# Pipeline check before any long run: train -> safetensors -> ONNX KV int8 -> the app's engine must agree.
#
#   bash tools/model/train/overfit_check.sh        # ~10 min on an Apple M4
#
# 1. train configs/overfit.json (1,000 train pairs by heart) into models/v2-check/overfit/ (not models/v2/, so
#    the scoreboard never lists it)
# 2. export it like any v2 run (export.py --checkpoint)
# 3. take 100 of those same training pairs (up to 6 words, so the engine does not cut them into chunks) and run
#    tools/model/eval.py on them with the ONNX model: top-1 should be high (a model that learned its training
#    pairs); near 0 means the engine and the trainer disagree (tokenizer, start token, EOS, export)
# 4. agree.py: PyTorch fp32 greedy vs the engine's int8 greedy #1 on the same rows (should be (nearly) all equal)
# Output: tools/model/out/overfit/ (git-ignored). stdout = eval.py's table and the agreement table.
set -euo pipefail
cd "$(dirname "$0")/../../.."
run=models/v2-check/overfit
out=tools/model/out/overfit
mkdir -p "$out"
bash tools/model/train/run_train.sh tools/model/train/configs/overfit.json --out "$run" 2> "$out/train.log"
bash scripts/get_model.sh > /dev/null
bash tools/model/run_export.sh --checkpoint "$run/final" --out "$run/onnx" > "$out/export.md" 2> "$out/export.log"
tools/model/.venv-export/bin/python - "$out/pairs.tsv" <<'EOF'
import json, random, sys
sys.path.insert(0, "tools/model/train")
cfg = json.load(open("tools/model/train/configs/overfit.json", encoding="utf-8"))
rows = [json.loads(line) for line in open("models/data/v2/train.jsonl", encoding="utf-8") if line.strip()]
keep = sorted(random.Random(cfg["seed"]).sample(range(len(rows)), cfg["data"]["train_rows"]))  # train.py's subset
picked = [rows[i] for i in keep if len(rows[i]["sing"].split()) <= 6 and not set(rows[i]["sing"]) & set(',.?"!')]
with open(sys.argv[1], "w", encoding="utf-8") as f:
    f.write("sing\texpected\tnote\n")
    for r in picked[:100]:
        f.write(f"{r['sing']}\t{r['khmer']}\t{r['kind']}\n")
EOF
tools/model/.venv/bin/python tools/model/eval.py --model "$run/onnx" --real-chat "$out/pairs.tsv" --json "$out/eval.json" \
  | sed -n '1,8p'
tools/model/.venv-export/bin/python tools/model/train/agree.py "$run/final" "$out/eval.json"
