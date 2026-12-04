#!/usr/bin/env bash
# ON THE POD (run by tools/model/gpu/pod.sh): start a training run in the background, or show its state.
#
#   bash tools/model/gpu/pod_train.sh timing            # ~5-10 min: configs/timing-gpu.json, then the estimate
#   bash tools/model/gpu/pod_train.sh full HOURS        # the cap starts FIRST, then configs/full-gpu.json
#   bash tools/model/gpu/pod_train.sh resume HOURS      # same, from the newest checkpoint of full-gpu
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
  if pgrep -f "train/train.py" >/dev/null; then echo "a training run is already running"; exit 1; fi
  PYTHONHASHSEED=0 nohup "$py" tools/model/train/train.py --config "$config" "$@" > "logs/$run.log" 2>&1 &
  echo "started $run (pid $!): logs/$run.log"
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
    bash tools/model/gpu/watchdog.sh check
    bash tools/model/gpu/watchdog.sh rearm "$hours"
    if [ "$cmd" = resume ]; then
      ck="$(ls -d models/v2/full-gpu/checkpoint-* 2>/dev/null | sort -t- -k2 -n | tail -1)"
      [ -n "$ck" ] || { echo "no checkpoint to resume from"; exit 1; }
      start tools/model/train/configs/full-gpu.json full-gpu --resume "$ck"
    else
      start tools/model/train/configs/full-gpu.json full-gpu
    fi
    ;;
  status)
    run="${2:-full-gpu}"
    pgrep -fa "train/train.py" || echo "no training running"
    [ -f "logs/$run.log" ] && grep "\[train\]" "logs/$run.log" | tail -5
    ls -d models/v2/"$run"/checkpoint-* models/v2/"$run"/final 2>/dev/null || true
    [ -f logs/watchdog.deadline ] && echo "cap: machine stops at $(cat logs/watchdog.deadline) (UTC)"
    nvidia-smi --query-gpu=utilization.gpu,memory.used --format=csv,noheader || true
    ;;
  *) echo "usage: $0 timing [PRICE_PER_HOUR] | full HOURS | resume HOURS | status [RUN]"; exit 2 ;;
esac
