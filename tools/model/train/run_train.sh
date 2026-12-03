#!/usr/bin/env bash
# Train a v2 model from a config, in the pinned venv (docs/OWN_MODEL.md option b, V2-2):
#
#   bash tools/model/train/run_train.sh tools/model/train/configs/pilot.json          # -> models/v2/pilot/
#   bash tools/model/train/run_train.sh CONFIG --resume models/v2/<run>/checkpoint-N  # extra args go to train.py
#
# Venv: tools/model/.venv-export (Python 3.13, tools/model/requirements-export.txt, --require-hashes, wheels
# only): torch, transformers and safetensors are the export's pins, so training and export use the same code.
# The data must exist and match its manifest (bash tools/model/run_data.sh). No network during training:
# train.py blocks sockets before it imports anything.
set -euo pipefail
cd "$(dirname "$0")/../../.."
[ $# -ge 1 ] || { echo "usage: $0 CONFIG.json [train.py args]" >&2; exit 2; }

py="${PYTHON:-$(command -v python3.13 || echo /opt/homebrew/bin/python3.13)}"
venv=tools/model/.venv-export
[ -x "$venv/bin/python" ] || "$py" -m venv "$venv"
index=()
[ "$(uname -s)" = Linux ] && index=(--extra-index-url https://download.pytorch.org/whl/cpu)
"$venv/bin/python" -m pip install -q --disable-pip-version-check --require-hashes --only-binary :all: \
  ${index[@]+"${index[@]}"} -r tools/model/requirements-export.txt 1>&2
[ -f models/data/v2/MANIFEST.json ] || { echo "no training data: run bash tools/model/run_data.sh first" >&2; exit 1; }

config="$1"
shift
PYTHONHASHSEED=0 "$venv/bin/python" tools/model/train/train.py --config "$config" "$@"
