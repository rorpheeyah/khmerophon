#!/usr/bin/env bash
# Score every checkpoint of a fine-tune run (train.py "init", e.g. configs/finetune-gpu.json) the way the app runs it:
#
#   bash tools/model/train/score_ft.sh models/v2/ft-gpu [ROWS.tsv]
#
# 1. each models/v2/<run>/checkpoint-<step> -> KV int8 ONNX in tools/model/out/<run>/step-<step>/onnx (export.py
#    --checkpoint; outside models/v2, so docs/eval/SCOREBOARD.md does not list every step)
# 2. eval.py on ROWS.tsv (default: the owner's real chat rows, tools/model/out/owner/real_chat_owner.tsv)
# 3. scoreboard.py --v2 <every step> --no-bench into tools/model/out/<run>/SCOREBOARD-steps.md (dictionary sample
#    800 + v2 test split 300; results cached per model)
# 4. one table: step | owner rows top-1 / top-5 | dictionary | test split. Step 0 = akkhara-mini itself.
set -euo pipefail
cd "$(dirname "$0")/../../.."
[ $# -ge 1 ] || { sed -n '2,12p' "$0"; exit 2; }
run_dir="${1%/}"
run="$(basename "$run_dir")"
rows="${2:-tools/model/out/owner/real_chat_owner.tsv}"
[ -f "$rows" ] || { echo "no rows file: $rows" >&2; exit 1; }
out="tools/model/out/$run"
mkdir -p "$out"
steps="$(ls -d "$run_dir"/checkpoint-* | sed 's/.*checkpoint-//' | grep -E '^[0-9]+$' | sort -n)"
dirs=()
for s in $steps; do
  d="$out/step-$s/onnx"
  want="$(shasum -a 256 "$run_dir/checkpoint-$s/model.safetensors" | cut -d' ' -f1)"
  have="$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1])).get("checkpoint_sha256", ""))' \
          "$d/v2.json" 2>/dev/null || true)"
  if [ ! -f "$d/SHA256SUMS" ] || [ "$have" != "$want" ]; then  # a re-fetched run re-exports its changed steps
    bash tools/model/run_export.sh --checkpoint "$run_dir/checkpoint-$s" --out "$d" > "$out/export-$s.log" 2>&1 \
      || { tail -5 "$out/export-$s.log"; exit 1; }
  fi
  tools/model/.venv/bin/python tools/model/eval.py --model "$d" --real-chat "$rows" --threads 1 --by-note \
    --json "$out/rows-$s.json" > "$out/rows-$s.md" 2> "$out/rows-$s.log" || { tail -5 "$out/rows-$s.log"; exit 1; }
  dirs+=("$d")
  echo "step $s: exported and scored on $(basename "$rows")" >&2
done
tools/model/.venv/bin/python tools/model/scoreboard.py --v2 "${dirs[@]}" --no-bench \
  --out "$out/SCOREBOARD-steps.md" > /dev/null 2> "$out/scoreboard.log"
python3 -I - "$out" "$run" $steps <<'EOF'
import json, re, sys
out, run, steps = sys.argv[1], sys.argv[2], sys.argv[3:]
board = open(f"{out}/SCOREBOARD-steps.md", encoding="utf-8").read()
head = next(l for l in board.splitlines() if l.startswith("| Set |"))
cols = [c.strip() for c in head.strip("|").split("|")]
def cell(row_name, step):
    line = next((l for l in board.splitlines() if l.startswith(f"| {row_name}")), None)
    if not line:
        return "-"
    vals = [c.strip() for c in line.strip("|").split("|")]
    i = next((k for k, c in enumerate(cols) if f"`step-{step}`" in c), None)  # the step's own column
    return re.sub(r"<br>.*", "", vals[i]) if i is not None else "-"
print(f"| {run} step | owner rows top-1 / top-5 | dictionary 800 top-1 / top-5 / CER | v2 test 300 top-1 / top-5 / CER |")
print("|---|---|---|---|")
for s in steps:
    r = json.load(open(f"{out}/rows-{s}.json", encoding="utf-8"))["real_chat"]["summary"]
    n = r["rows"]
    print(f"| {s}{' (= akkhara-mini)' if s == '0' else ''} | {r['top1']} / {r['top5']} of {n} "
          f"({100 * r['top1'] / n:.1f}% / {100 * r['top5'] / n:.1f}%) | {cell('dictionary', s)} | {cell('v2 test', s)} |")
EOF
