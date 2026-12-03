#!/usr/bin/env bash
# One scoreboard for every model (docs/eval/SCOREBOARD.md), one command from a clean checkout:
#
#   bash tools/model/run_scoreboard.sh                  # Mini, Mini KV, ByT5 (if built), every models/v2/*/onnx
#   bash tools/model/run_scoreboard.sh --with-byt5      # also build the ByT5 export first if missing (~25 min, 1.2 GB)
#   bash tools/model/run_scoreboard.sh --no-bench       # other arguments go to tools/model/scoreboard.py
#
# 1. run_eval.sh: the pinned akkhara-mini (scripts/get_model.sh) + tools/model/.venv (pinned requirements)
# 2. Mini KV: models/akkhara-mini-kv/onnx checked against tools/model/kv.SHA256SUMS, else re-exported
#    (run_export.sh, which checks it again)
# 3. ByT5 (EVAL ONLY, docs/eval/BYT5.md): used only when its files match tools/model/byt5.SHA256SUMS
# 4. v2: every models/v2/<run>/onnx must match its own SHA256SUMS (written by tools/model/train/export_v2.sh)
# 5. tools/model/scoreboard.py at 1 thread, KleidiAI off; results cached in tools/model/out/scoreboard/
# A file that fails its hash check stops the run (fail closed). stdout = the scoreboard Markdown.
set -euo pipefail
cd "$(dirname "$0")/../.."

with_byt5=0
args=()
for a in "$@"; do
  if [ "$a" = --with-byt5 ]; then with_byt5=1; else args+=("$a"); fi
done

sha256() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1
  else shasum -a 256 "$1" | cut -d' ' -f1; fi
}
# check_sums <sums file> <folder prefix to strip or ""> <folder>: every line "<sha>  <path>" must match
check_sums() {
  local sums="$1" prefix="$2" folder="$3" want path rest
  while read -r want path rest; do
    [ -z "$want" ] && continue
    case "$path" in "$prefix"*) ;; *) continue ;; esac
    path="${path#"$prefix"}"
    [ -f "$folder/$path" ] || return 1
    [ "$(sha256 "$folder/$path")" = "$want" ] || return 1
  done < "$sums"
}

bash tools/model/run_eval.sh > /dev/null

kv=models/akkhara-mini-kv/onnx
if ! check_sums tools/model/kv.SHA256SUMS "" "$kv" 2>/dev/null; then
  echo "[scoreboard] $kv missing or not as pinned: re-exporting (run_export.sh)" >&2
  bash tools/model/run_export.sh 1>&2
fi

byt5=models/akkhara-byt5-small-kv/onnx
if [ ! -d "$byt5" ] && [ "$with_byt5" = 1 ]; then
  echo "[scoreboard] building the ByT5 export (eval only, ~1.2 GB download once)" >&2
  bash tools/model/run_export.sh > /dev/null
  tools/model/.venv-export/bin/python tools/model/export_byt5.py --if-needed 1>&2
fi
if [ -d "$byt5" ]; then
  if ! check_sums tools/model/byt5.SHA256SUMS "$byt5/" "$byt5"; then
    echo "[scoreboard] $byt5 does not match tools/model/byt5.SHA256SUMS: stopping" >&2
    exit 1
  fi
else
  echo "[scoreboard] no ByT5 export: skipped (bash tools/model/run_scoreboard.sh --with-byt5 builds it)" >&2
fi

for d in models/v2/*/onnx; do
  [ -d "$d" ] || continue
  if [ ! -f "$d/SHA256SUMS" ] || ! check_sums "$d/SHA256SUMS" "" "$d"; then
    echo "[scoreboard] $d does not match its SHA256SUMS: stopping" >&2
    exit 1
  fi
done

tools/model/.venv/bin/python tools/model/scoreboard.py ${args[@]+"${args[@]}"}
