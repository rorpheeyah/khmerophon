#!/usr/bin/env bash
# v2 training data, one command from a clean checkout (docs/OWN_MODEL.md section 5, V2-1):
#
#   bash tools/model/run_data.sh                          # fetch (pinned), test, build, build again, compare
#   bash tools/model/run_data.sh --owner-pairs FILE.tsv   # extra arguments go to tools/model/data/build.py
#
# 1. venv tools/model/.venv-data (Python 3.13, no packages: tools/model/requirements-data.txt lists none on
#    purpose; the build is standard library only), every script run with `python -I` (isolated mode)
# 2. fetch.py: the sources in tools/model/data/sources.json, HTTPS from the named hosts only, size limits,
#    SHA-256 pins -> models/data/raw/ (git-ignored)
# 3. test_data.py: romanizer, segmenter, scan and leak-check unit tests
# 4. build.py -> models/data/v2/{train,val,test}.jsonl, tokenizer.json, MANIFEST.json (git-ignored) and
#    tools/model/data/MANIFEST.json (committed)
# 5. reproducibility: a second build into models/data/v2-check/ must be byte-identical (every output file)
# stdout = the build summary (Markdown); logs go to stderr.
set -euo pipefail
cd "$(dirname "$0")/../.."

reqs=tools/model/requirements-data.txt
pkgs="$(grep -v '^[[:space:]]*#' "$reqs" | grep '[^[:space:]]' || true)"
if [ -n "$pkgs" ] && ! grep -q -- '--hash=' "$reqs"; then
  echo "$reqs: every package needs exact pins and --hash lines" >&2
  exit 1
fi
py="${PYTHON:-$(command -v python3.13 || echo /opt/homebrew/bin/python3.13)}"
venv=tools/model/.venv-data
[ -x "$venv/bin/python" ] || "$py" -m venv --without-pip "$venv"
if ! "$venv/bin/python" -c 'import sys; sys.exit(sys.version_info[:2] != (3, 13))'; then
  echo "$venv is not Python 3.13: delete it and re-run (or set PYTHON=/path/to/python3.13)" >&2
  exit 1
fi
if [ -n "$pkgs" ]; then
  "$py" -m pip --python "$venv/bin/python" install -q --disable-pip-version-check --require-hashes \
    --only-binary :all: -r "$reqs" 1>&2
fi
dpy=("$venv/bin/python" -I)

"${dpy[@]}" tools/model/data/fetch.py
"${dpy[@]}" tools/model/data/test_data.py 1>&2
"${dpy[@]}" tools/model/data/build.py "$@"

check=models/data/v2-check
"${dpy[@]}" tools/model/data/build.py --no-commit-manifest --out "$check" "$@" 2>/dev/null
for f in train.jsonl val.jsonl test.jsonl tokenizer.json MANIFEST.json; do
  if ! cmp -s "models/data/v2/$f" "$check/$f"; then
    echo "[data] NOT reproducible: $f differs between two builds" >&2
    exit 1
  fi
done
echo "[data] reproducible: a second build ($check) is byte-identical (train, val, test, tokenizer, MANIFEST)" >&2
"${dpy[@]}" tools/model/data/summary.py models/data/v2/MANIFEST.json
