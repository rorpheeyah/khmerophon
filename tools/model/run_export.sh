#!/usr/bin/env bash
# One command from a clean checkout: the KV-cache re-export of akkhara-mini (tools/model/export.py).
#
#   bash tools/model/run_export.sh                  # -> models/akkhara-mini-kv/onnx/ + SHA256SUMS check
#   bash tools/model/run_export.sh --update-sums    # extra arguments go to export.py
#
# Venv tools/model/.venv-export (Python 3.13) with tools/model/requirements-export.txt, installed with
# --require-hashes and wheels only (nothing built from source). On Linux, torch is the CPU-only wheel from
# download.pytorch.org (hash-pinned like the rest). stdout = the export's Markdown table; logs go to stderr.
set -euo pipefail
cd "$(dirname "$0")/../.."

py="${PYTHON:-$(command -v python3.13 || echo /opt/homebrew/bin/python3.13)}"
venv=tools/model/.venv-export
[ -x "$venv/bin/python" ] || "$py" -m venv "$venv"
if ! "$venv/bin/python" -c 'import sys; sys.exit(sys.version_info[:2] != (3, 13))'; then
  echo "$venv is not Python 3.13: delete it and re-run (or set PYTHON=/path/to/python3.13)" >&2
  exit 1
fi
index=()
[ "$(uname -s)" = Linux ] && index=(--extra-index-url https://download.pytorch.org/whl/cpu)
"$venv/bin/python" -m pip install -q --disable-pip-version-check --require-hashes --only-binary :all: \
  ${index[@]+"${index[@]}"} -r tools/model/requirements-export.txt 1>&2

"$venv/bin/python" tools/model/export.py "$@"
