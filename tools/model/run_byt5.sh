#!/usr/bin/env bash
# EVAL ONLY: ByT5-Small (muyleanging/Akkhara-ByT5-Small-Khmer) next to akkhara-mini on desktop, one command from a
# clean checkout (docs/eval/BYT5.md). The owner allowed ByT5 as an exception to hard rule 4 for this measurement
# only (2026-12-02): its weights and exports stay in git-ignored folders and never go into web/, the app or CI.
#
#   bash tools/model/run_byt5.sh                # everything: ~25 min on an Apple M4 (most of it the 800-row accuracy run)
#   bash tools/model/run_byt5.sh accuracy       # or: speed | web   (setup and exports run first when needed)
#
# 1. models: scripts/get_model.sh (Mini original), run_export.sh (Mini KV, checked against kv.SHA256SUMS),
#    export_byt5.py --if-needed (ByT5 fp32 + int8 KV, checked against byt5.SHA256SUMS; ~1.2 GB download once)
# 2. accuracy: compare_byt5.py, all four models, docs/eval/*.tsv + web/parity/stress.tsv + the 800-row dictionary
#    sample (parity_kv.py's seed) -> tools/model/out/byt5/compare.{md,json}, rows.md
# 3. speed: bench.py for each model at 1 thread and at ORT's default threads -> tools/model/out/byt5/bench-*.{md,json}
#    (run it on an otherwise idle machine; the runs are sequential)
# 4. web: bench_kv_web.mjs (Node, onnxruntime-web wasm, 1 thread; needs `cd web && npm ci --ignore-scripts`)
#    -> tools/model/out/byt5/web.md
# Every output is in tools/model/out/byt5/ (git-ignored); stdout = a list of the files written.
set -euo pipefail
cd "$(dirname "$0")/../.."
part="${1:-all}"
case "$part" in all|accuracy|speed|web) ;; *) echo "usage: $0 [all|accuracy|speed|web]" >&2; exit 2 ;; esac
out=tools/model/out/byt5
mkdir -p "$out"

# 1. models (each step checks its own pins and hashes)
bash tools/model/run_eval.sh > "$out/mini-eval.md"   # get_model.sh + tools/model/.venv + the Mini eval
bash tools/model/run_export.sh > "$out/mini-kv-export.md"
tools/model/.venv-export/bin/python tools/model/export_byt5.py --if-needed > "$out/export.md"
py=tools/model/.venv/bin/python
written=("$out/mini-eval.md" "$out/mini-kv-export.md" "$out/export.md")

# 2. accuracy (default threads; results do not depend on the thread count)
if [ "$part" = all ] || [ "$part" = accuracy ]; then
  "$py" tools/model/compare_byt5.py --sample 800 --json "$out/compare.json" --rows-md "$out/rows.md" \
    > "$out/compare.md" 2> "$out/compare.log"
  written+=("$out/compare.md" "$out/compare.json" "$out/rows.md")
fi

# 3. speed, one model at a time
if [ "$part" = all ] || [ "$part" = speed ]; then
  byt5=models/akkhara-byt5-small-kv/onnx
  for threads in 1 0; do
    "$py" tools/model/bench.py --model models/akkhara-mini/onnx --threads "$threads" \
      --json "$out/bench-mini-t$threads.json" > "$out/bench-mini-t$threads.md"
    "$py" tools/model/bench.py --model models/akkhara-mini-kv/onnx --threads "$threads" \
      --json "$out/bench-mini-kv-t$threads.json" > "$out/bench-mini-kv-t$threads.md"
    "$py" tools/model/bench.py --model "$byt5" --threads "$threads" \
      --json "$out/bench-byt5-int8-t$threads.json" > "$out/bench-byt5-int8-t$threads.md"
    "$py" tools/model/bench.py --model "$byt5" --encoder encoder_model.onnx --decoder decoder_model_merged.onnx \
      --threads "$threads" --json "$out/bench-byt5-fp32-t$threads.json" > "$out/bench-byt5-fp32-t$threads.md"
    written+=("$out"/bench-*-t"$threads".md)
  done
fi

# 4. ONNX Runtime Web (wasm, 1 thread) in Node
if [ "$part" = all ] || [ "$part" = web ]; then
  if [ -f web/node_modules/onnxruntime-web/dist/ort.node.min.mjs ]; then
    node tools/model/bench_kv_web.mjs > "$out/web.md"
    written+=("$out/web.md")
  else
    echo "skipped the web step: run (cd web && npm ci --ignore-scripts) first" >&2
  fi
fi
printf '%s\n' "${written[@]}"
