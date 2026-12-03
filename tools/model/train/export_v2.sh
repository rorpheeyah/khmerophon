#!/usr/bin/env bash
# Export a trained v2 run to ONNX with a KV cache, int8, the same way as akkhara-mini (tools/model/export.py):
#
#   bash tools/model/train/export_v2.sh models/v2/<run>            # <run>/final -> <run>/onnx, then the scoreboard
#   bash tools/model/train/export_v2.sh models/v2/<run> --no-scoreboard
#
# Output (git-ignored): <run>/onnx/{encoder_model.int8.onnx, decoder_model_merged.int8.onnx, tokenizer.json,
# abbreviations.tsv (akkhara-mini's, for a like-for-like eval), NOTICE.txt, v2.json, SHA256SUMS}.
set -euo pipefail
cd "$(dirname "$0")/../../.."
[ $# -ge 1 ] || { echo "usage: $0 models/v2/<run> [--no-scoreboard]" >&2; exit 2; }
run="${1%/}"
[ -f "$run/final/model.safetensors" ] || { echo "$run/final/model.safetensors not found (train first)" >&2; exit 1; }
bash scripts/get_model.sh 1>&2   # akkhara-mini's pinned abbreviations.tsv, for the like-for-like eval
bash tools/model/run_export.sh --checkpoint "$run/final" --out "$run/onnx"
if [ "${2:-}" != --no-scoreboard ]; then
  bash tools/model/run_scoreboard.sh
fi
