#!/usr/bin/env bash
# ON THE POD (run by tools/model/gpu/pod.sh): start a training run in the background, or show its state.
#
#   bash tools/model/gpu/pod_train.sh timing            # ~5-10 min: configs/timing-gpu.json, then the estimate
#   bash tools/model/gpu/pod_train.sh full HOURS        # the cap starts FIRST, then configs/full-gpu.json
#   bash tools/model/gpu/pod_train.sh resume HOURS      # same, from the newest checkpoint of full-gpu
#   bash tools/model/gpu/pod_train.sh cap HOURS         # (re-)arm the cap only, e.g. after the machine restarted
#   bash tools/model/gpu/pod_train.sh status [RUN]      # last log lines, checkpoints, cap
#
# Runs are detached (nohup), so a dropped SSH connection does not stop them; logs in logs/<run>.log and
# models/v2/<run>/log.jsonl. train.py blocks the network while it runs; checkpoints are safetensors + JSON only.
set -euo pipefail
cd "$(dirname "$0")/../../.."
mkdir -p logs
cmd="${1:-status}"
py=venv/bin/python
[ -x "$py" ] || { echo "run pod_setup.sh first"; exit 1; }

start() {  # start <config> <run> [train.py args]
  local config="$1" run="$2"; shift 2
  PYTHONHASHSEED=0 nohup "$py" tools/model/train/train.py --config "$config" "$@" >> "logs/$run.log" 2>&1 &
  echo "started $run (pid $!): logs/$run.log"
}
newest_checkpoint() {  # models/v2/full-gpu/checkpoint-<highest step>, finished ones only (no .part)
  local n
  n="$(ls -d models/v2/full-gpu/checkpoint-* 2>/dev/null | grep -v '\.part$' | sed 's/.*checkpoint-//' \
       | grep -E '^[0-9]+$' | sort -n | tail -1)"
  [ -n "$n" ] && [ -f "models/v2/full-gpu/checkpoint-$n/model.safetensors" ] && echo "models/v2/full-gpu/checkpoint-$n"
}

case "$cmd" in
  timing)
    PYTHONHASHSEED=0 "$py" tools/model/train/train.py --config tools/model/train/configs/timing-gpu.json \
      > logs/timing-gpu.log 2>&1 || { tail -20 logs/timing-gpu.log; exit 1; }
    grep "\[train\]" logs/timing-gpu.log | tail -4
    "$py" tools/model/gpu/estimate.py models/v2/timing-gpu tools/model/train/configs/full-gpu.json "${2:-}"
    ;;
  full|resume)
    hours="${2:?give the hard cap in hours, e.g. $0 $cmd 6}"
    if pgrep -f "train/train.py" >/dev/null; then echo "a training run is already running"; exit 1; fi
    ck=""
    if [ "$cmd" = resume ]; then
      ck="$(newest_checkpoint)" || true
      [ -n "$ck" ] || { echo "no finished checkpoint to resume from"; exit 1; }
    fi
    bash tools/model/gpu/watchdog.sh check
    bash tools/model/gpu/watchdog.sh rearm "$hours"
    if [ -n "$ck" ]; then
      start tools/model/train/configs/full-gpu.json full-gpu --resume "$ck"
    else
      start tools/model/train/configs/full-gpu.json full-gpu
    fi
    ;;
  cap)
    bash tools/model/gpu/watchdog.sh check
    bash tools/model/gpu/watchdog.sh rearm "${2:?hours}"
    ;;
  status)
    run="${2:-full-gpu}"
    pgrep -fa "train/train.py" || echo "no training running"
    [ -f "logs/$run.log" ] && { grep "\[train\]" "logs/$run.log" | tail -5 || true; }
    ls -d models/v2/"$run"/checkpoint-* models/v2/"$run"/final 2>/dev/null || true
    if pgrep -f "watchdog.sh arm" >/dev/null && [ -f logs/watchdog.deadline ]; then
      echo "cap: the machine stops at $(cut -d' ' -f1 logs/watchdog.deadline) (UTC)"
    else
      echo "cap: NONE armed (after a restart: pod.sh ... cap HOURS)"
    fi
    nvidia-smi --query-gpu=utilization.gpu,memory.used --format=csv,noheader || true
    ;;
  *) echo "usage: $0 timing [PRICE_PER_HOUR] | full HOURS | resume HOURS | cap HOURS | status [RUN]"; exit 2 ;;
esac
