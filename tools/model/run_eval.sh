#!/usr/bin/env bash
# One command from a clean checkout: pinned model (scripts/get_model.sh), Python 3.13 venv with the
# pinned requirements, abbreviation test, then the eval. Extra arguments go to eval.py, e.g.
#
#   bash tools/model/run_eval.sh
#   bash tools/model/run_eval.sh --json tools/model/out/eval.json
#
# stdout = the eval's Markdown table; everything else goes to stderr.
set -euo pipefail
cd "$(dirname "$0")/../.."

bash scripts/get_model.sh 1>&2

py="${PYTHON:-$(command -v python3.13 || echo /opt/homebrew/bin/python3.13)}"
venv=tools/model/.venv
[ -x "$venv/bin/python" ] || "$py" -m venv "$venv"
if ! "$venv/bin/python" -c 'import sys; sys.exit(sys.version_info[:2] != (3, 13))'; then
  echo "$venv is not Python 3.13: delete it and re-run (or set PYTHON=/path/to/python3.13)" >&2
  exit 1
fi
"$venv/bin/python" -m pip install -q --disable-pip-version-check -r tools/model/requirements.txt 1>&2

"$venv/bin/python" tools/model/test_abbreviations.py
"$venv/bin/python" tools/model/eval.py --model models/akkhara-mini/onnx "$@"
