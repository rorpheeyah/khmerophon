#!/usr/bin/env bash
# ON THE POD (run by tools/model/gpu/pod.sh): start a training run in the background, or show its state.
#
#   bash tools/model/gpu/pod_train.sh timing            # ~5-10 min: configs/timing-gpu.json, then the estimate
#   bash tools/model/gpu/pod_train.sh full HOURS [RUN]   # the cap starts FIRST, then RUN's config (below)
#   bash tools/model/gpu/pod_train.sh resume HOURS [RUN] # same, from the newest checkpoint of RUN
#      RUN = full-gpu (default: configs/full-gpu.json, v2 from scratch), ft-gpu (configs/finetune-gpu.json:
#      akkhara-mini's weights fine-tuned, owner 2026-12-05) or akk-gpu (configs/akk-gpu.json: v2 from scratch on
#      the build with the Akkhara parts, owner 2026-12-08)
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
newest_checkpoint() {  # newest_checkpoint RUN: models/v2/RUN/checkpoint-<highest step>, finished ones only
  local n run="$1"
  n="$(ls -d "models/v2/$run"/checkpoint-* 2>/dev/null | grep -v '\.part$' | sed 's/.*checkpoint-//' \
       | grep -E '^[0-9]+$' | sort -n | tail -1)"
  [ -n "$n" ] && [ -f "models/v2/$run/checkpoint-$n/model.safetensors" ] && echo "models/v2/$run/checkpoint-$n"
}
config_of() {  # the only runs this script starts (allow-list)
  case "$1" in
    full-gpu) echo tools/model/train/configs/full-gpu.json ;;
    ft-gpu) echo tools/model/train/configs/finetune-gpu.json ;;
    akk-gpu) echo tools/model/train/configs/akk-gpu.json ;;
    *) return 1 ;;
  esac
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
    run="${3:-full-gpu}"
    config="$(config_of "$run")" || { echo "unknown run '$run' (full-gpu, ft-gpu or akk-gpu)"; exit 2; }
    if pgrep -f "train/train.py" >/dev/null; then echo "a training run is already running"; exit 1; fi
    ck=""
    if [ "$cmd" = resume ]; then
      ck="$(newest_checkpoint "$run")" || true
      [ -n "$ck" ] || { echo "no finished checkpoint to resume from"; exit 1; }
    fi
    bash tools/model/gpu/watchdog.sh check
    bash tools/model/gpu/watchdog.sh rearm "$hours"
    if [ -n "$ck" ]; then
      start "$config" "$run" --resume "$ck"
    else
      start "$config" "$run"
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
  *) echo "usage: $0 timing [PRICE_PER_HOUR] | full HOURS [RUN] | resume HOURS [RUN] | cap HOURS | status [RUN]"; exit 2 ;;
esac
