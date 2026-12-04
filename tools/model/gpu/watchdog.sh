#!/usr/bin/env bash
# ON THE POD: the hard cap. After HOURS the machine is stopped, whatever happens (training done, stuck or crashed,
# SSH gone, laptop closed). Started by pod_train.sh before every full run.
#
#   bash tools/model/gpu/watchdog.sh check        # say how this machine would be stopped (changes nothing)
#   bash tools/model/gpu/watchdog.sh arm HOURS    # wait HOURS, then stop the machine (blocks: run it detached)
#   bash tools/model/gpu/watchdog.sh rearm HOURS  # replace any armed cap with a new one, detached (setup: 2 h; full run)
#
# How it stops, first that works:
#   RunPod:  runpodctl stop pod $RUNPOD_POD_ID   (RunPod puts runpodctl and a key for this pod only in every pod;
#            stop ends GPU billing, the volume disk stays so the weights survive)
#   Vast.ai: vastai stop instance $CONTAINER_ID  (with the key Vast puts in the instance for itself)
#   any VM:  shutdown -h now                      (Lambda and other VMs: the OS stops, but billing may go on until
#            you TERMINATE it in the provider's console: see README)
# No key is stored, printed or logged by this script: it only uses what the provider injects into this machine.
set -uo pipefail
cd "$(dirname "$0")/../../.."
mkdir -p logs

method() {
  if command -v runpodctl >/dev/null && [ -n "${RUNPOD_POD_ID:-}" ]; then echo runpod
  elif command -v vastai >/dev/null && [ -n "${CONTAINER_ID:-}" ] && [ -n "${CONTAINER_API_KEY:-}" ]; then echo vast
  elif command -v shutdown >/dev/null && [ "$(id -u)" = 0 ]; then echo shutdown
  else echo none; fi
}

stop_now() {
  echo "$(date -u +%FT%TZ) cap reached: stopping the machine ($(method))"
  pkill -f "train/train.py" || true
  sync
  case "$(method)" in
    runpod) runpodctl stop pod "$RUNPOD_POD_ID" ;;
    vast) vastai stop instance "$CONTAINER_ID" --api-key "$CONTAINER_API_KEY" >/dev/null ;;
    shutdown) shutdown -h now ;;
  esac
  sleep 120
  echo "still running after the stop command: trying shutdown, then poweroff"
  shutdown -h now 2>/dev/null || poweroff 2>/dev/null || kill -TERM 1
}

case "${1:-check}" in
  check)
    m="$(method)"
    echo "cap check: this machine would be stopped by: $m"
    [ "$m" = none ] && { echo "NO WAY TO STOP THIS MACHINE FROM INSIDE: do not start a long run here"; exit 1; }
    [ "$m" = shutdown ] && echo "note: shutdown stops the OS; on some providers (Lambda) billing goes on until you terminate"
    exit 0 ;;
  arm)
    hours="${2:?hours}"
    secs="$(awk -v h="$hours" 'BEGIN { printf "%d", h * 3600 }')"
    [ "$secs" -gt 0 ] || { echo "hours must be > 0"; exit 2; }
    date -u -d "@$(( $(date +%s) + secs ))" +%FT%TZ > logs/watchdog.deadline 2>/dev/null || \
      echo "in $hours h" > logs/watchdog.deadline
    echo "$(date -u +%FT%TZ) armed for $hours h ($(method)), deadline $(cat logs/watchdog.deadline)"
    sleep "$secs"
    stop_now ;;
  rearm)
    hours="${2:?hours}"
    pkill -f "watchdog.sh arm" 2>/dev/null || true
    nohup bash "$0" arm "$hours" >> logs/watchdog.log 2>&1 &
    sleep 1
    echo "cap armed: the machine stops in $hours h whatever happens (deadline $(cat logs/watchdog.deadline 2>/dev/null), logs/watchdog.log)" ;;
  *) echo "usage: $0 check | arm HOURS | rearm HOURS"; exit 2 ;;
esac
