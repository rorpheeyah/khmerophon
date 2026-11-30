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
set -euo pipefail
cd "$(dirname "$0")/../.."
py="${PYTHON:-tools/model/.venv/bin/python}"
model=models/akkhara-mini/onnx
"$py" tools/model/eval.py --model "$model" --json tools/model/out/eval.json >/dev/null
"$py" tools/model/eval.py --model "$model" --real-chat web/parity/stress.tsv --json web/out/eval-stress.json >/dev/null
"$py" web/parity/fake_reference.py --model "$model" --json web/out/eval-fake.json
"$py" web/parity/fake_reference.py --model "$model" --beams 3 --chunk 4 --json web/out/eval-fake-b3c4.json
echo "references ready: tools/model/out/eval.json web/out/eval-stress.json web/out/eval-fake.json web/out/eval-fake-b3c4.json" >&2
