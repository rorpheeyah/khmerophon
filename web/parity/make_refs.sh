#!/usr/bin/env bash
# Python references for `npm run parity` (eval.json shape). Run from anywhere:
#
#   bash web/parity/make_refs.sh            # or: npm run parity:refs (in web/)
#
# Needs the pinned model (bash scripts/get_model.sh) and tools/model/.venv with the pinned requirements
# (bash tools/model/run_eval.sh sets both up once). PYTHON=/path/to/python overrides the venv.
#   tools/model/out/eval.json        eval.py, docs/eval/*.tsv                  (the W1 acceptance reference)
#   web/out/eval-stress.json         eval.py, web/parity/stress.tsv + docs/eval/context.tsv
#   web/out/eval-fake.json           fake model, app settings (5 beams, top-5, 6-word chunks)
#   web/out/eval-fake-b3c4.json      fake model, 3 beams, 4-word chunks
# and, when the KV-cache export is there (bash tools/model/run_export.sh; CI makes it before this step):
#   tools/model/out/eval-kv.json     eval.py --model models/akkhara-mini-kv/onnx, docs/eval/*.tsv
#   web/out/eval-kv-stress.json      the same on web/parity/stress.tsv + docs/eval/context.tsv
# KV_REFS=1 makes the KV export required (CI: the site's default model must have its references).
set -euo pipefail
cd "$(dirname "$0")/../.."
py="${PYTHON:-tools/model/.venv/bin/python}"
model=models/akkhara-mini/onnx
"$py" tools/model/eval.py --model "$model" --json tools/model/out/eval.json >/dev/null
"$py" tools/model/eval.py --model "$model" --real-chat web/parity/stress.tsv --json web/out/eval-stress.json >/dev/null
"$py" web/parity/fake_reference.py --model "$model" --json web/out/eval-fake.json
"$py" web/parity/fake_reference.py --model "$model" --beams 3 --chunk 4 --json web/out/eval-fake-b3c4.json
echo "references ready: tools/model/out/eval.json web/out/eval-stress.json web/out/eval-fake.json web/out/eval-fake-b3c4.json" >&2
kv=models/akkhara-mini-kv/onnx
if [ -f "$kv/decoder_model_merged.int8.onnx" ]; then
  "$py" tools/model/eval.py --model "$kv" --json tools/model/out/eval-kv.json >/dev/null
  "$py" tools/model/eval.py --model "$kv" --real-chat web/parity/stress.tsv --json web/out/eval-kv-stress.json >/dev/null
  echo "references ready: tools/model/out/eval-kv.json web/out/eval-kv-stress.json (KV-cache export)" >&2
elif [ "${KV_REFS:-0}" = 1 ]; then
  echo "KV_REFS=1: $kv has no KV-cache export (bash tools/model/run_export.sh)" >&2
  exit 1
else
  echo "no KV-cache export in $kv: KV references skipped (bash tools/model/run_export.sh makes it)" >&2
fi
