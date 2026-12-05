#!/usr/bin/env bash
# ON THE MACHINE: the hard cap. After HOURS the machine is stopped, even if training hangs, crashes or SSH is gone.
# Armed by pod_setup.sh (2 h) and re-armed by pod_train.sh full / resume / cap.
#
#   bash tools/model/gpu/watchdog.sh check        # prove this machine CAN be stopped from inside (exit 1 if not)
#   bash tools/model/gpu/watchdog.sh rearm HOURS  # replace any armed cap with a new one, detached; exit 1 if it fails
#   bash tools/model/gpu/watchdog.sh arm HOURS    # (internal) wait HOURS, then stop the machine
#
# Stop methods, first that `check` can prove:
#   runpod   runpodctl stop pod $RUNPOD_POD_ID, with the pod's own RUNPOD_API_KEY (RunPod puts both in the
#            container; an SSH session may not see them, so they are read from /proc/1/environ when missing)
#   vast     vastai stop instance $CONTAINER_ID, with the instance's own CONTAINER_API_KEY (same lookup)
#   systemd  shutdown -h now, only on a real VM (systemd running, not a container), as root
# `check` proves runpod / vast with one read-only call (get pod / show instance, whose answer must name this machine).
# RunPod's pod-scoped key may not read pod details (`get pod`: Unauthorized, seen 2026-12-05). Then the method is
# "runpod-unproven" only if the owner accepted it on this machine (logs/cap.accepted, written by
# `pod.sh ... accept-unproven-cap`), with the prepaid credit as the real limit.
# `arm` records the proven method; at the deadline it runs that stop command directly and retries it every 60 s
# until the machine is gone, logging only attempt numbers and exit codes. Keys are never printed or logged.
# UNTESTED ON A REAL PROVIDER until the first machine's `check` passes; the cap does not survive a machine restart
# (after a restart: pod_train.sh cap HOURS).
set -uo pipefail
cd "$(dirname "$0")/../../.."
mkdir -p logs

envvar() {  # value of $1 from this shell, else from the container's main process; never printed
  local v="${!1:-}"
  if [ -z "$v" ] && [ -r /proc/1/environ ]; then
    v="$(tr '\0' '\n' < /proc/1/environ | sed -n "s/^$1=//p" | head -1)"
  fi
  printf '%s' "$v"
}

method() {  # prints the stop method that works here, or "none"
  local id key out
  if command -v runpodctl >/dev/null; then
    id="$(envvar RUNPOD_POD_ID)" key="$(envvar RUNPOD_API_KEY)"
    if [ -n "$id" ] && [ -n "$key" ] && out="$(RUNPOD_API_KEY="$key" runpodctl get pod "$id" 2>/dev/null)"; then
      case "$out" in *"$id"*) echo runpod; return ;; esac
    fi
    if [ -n "$id" ] && [ -n "$key" ] && [ -f logs/cap.accepted ]; then
      echo runpod-unproven; return
    fi
  fi
  if command -v vastai >/dev/null; then
    id="$(envvar CONTAINER_ID)" key="$(envvar CONTAINER_API_KEY)"
    if [ -n "$id" ] && [ -n "$key" ] && out="$(vastai show instance "$id" --api-key "$key" 2>/dev/null)"; then
      case "$out" in *"$id"*) echo vast; return ;; esac
    fi
  fi
  if [ "$(id -u)" = 0 ] && command -v shutdown >/dev/null && [ -d /run/systemd/system ] \
     && [ ! -e /.dockerenv ] && [ ! -e /run/.containerenv ]; then
    echo systemd; return
  fi
  echo none
}

stop_now() {  # stop_now METHOD: the method `arm` proved; tried every 60 s until the machine is gone
  local m="$1" n=0 rc
  echo "$(date -u +%FT%TZ) cap reached: stopping the machine ($m)"
  pkill -f "train/train.py" || true
  sync
  while true; do
    n=$((n + 1))
    case "$m" in
      runpod|runpod-unproven) RUNPOD_API_KEY="$(envvar RUNPOD_API_KEY)" runpodctl stop pod "$(envvar RUNPOD_POD_ID)" >/dev/null 2>&1 ;;
      vast) vastai stop instance "$(envvar CONTAINER_ID)" --api-key "$(envvar CONTAINER_API_KEY)" >/dev/null 2>&1 ;;
      systemd) shutdown -h now >/dev/null 2>&1 ;;
      *) false ;;
    esac
    rc=$?
    echo "$(date -u +%FT%TZ) stop attempt $n ($m): exit code $rc"
    sleep 60
  done
}

valid_hours() { awk -v h="${1:-}" 'BEGIN { exit !(h ~ /^[0-9]+(\.[0-9]+)?$/ && h > 0 && h <= 72) }'; }

case "${1:-check}" in
  check)
    for t in pgrep pkill awk sed tr; do
      command -v "$t" >/dev/null || { echo "cap check: '$t' is missing on this machine"; exit 1; }
    done
    m="$(method)"
    if [ "$m" = none ]; then
      echo "cap check FAILED: no proven way to stop this machine from inside. Do not start a long run here."
      exit 1
    fi
    if [ "$m" = runpod-unproven ]; then
      echo "cap check: RunPod stop NOT proven (the pod key may not read pod details); accepted by the owner: $(cat logs/cap.accepted)"
    else
      echo "cap check ok: this machine can be stopped from inside ($m)"
    fi
    ;;
  arm)
    valid_hours "${2:-}" || { echo "hours must be a number in (0, 72]"; exit 2; }
    m="$(method)"
    [ "$m" != none ] || { echo "$(date -u +%FT%TZ) not armed: no proven way to stop this machine"; exit 1; }
    secs="$(awk -v h="$2" 'BEGIN { printf "%d", h * 3600 }')"
    echo "$(date -u -d "@$(( $(date +%s) + secs ))" +%FT%TZ) pid $$ method $m" > logs/watchdog.deadline.new
    mv logs/watchdog.deadline.new logs/watchdog.deadline
    echo "$(date -u +%FT%TZ) armed for $2 h: $(cat logs/watchdog.deadline)"
    sleep "$secs"
    stop_now "$m"
    ;;
  rearm)
    valid_hours "${2:-}" || { echo "hours must be a number in (0, 72]"; exit 2; }
    old="$(pgrep -f "watchdog.sh arm" || true)"
    nohup bash "$0" arm "$2" >> logs/watchdog.log 2>&1 &
    new=$!
    ok=0
    for _ in $(seq 1 30); do  # arm makes one provider call first: allow a slow API
      sleep 1
      if kill -0 "$new" 2>/dev/null && grep -q " pid $new method " logs/watchdog.deadline 2>/dev/null; then ok=1; break; fi
    done
    if [ "$ok" != 1 ]; then
      echo "cap NOT armed (the old one, if any, is still running): see logs/watchdog.log"
      exit 1
    fi
    for p in $old; do kill "$p" 2>/dev/null || true; done   # only now: the new cap is running
    echo "cap armed: the machine stops at $(cut -d' ' -f1 logs/watchdog.deadline) (UTC), in $2 h"
    ;;
  *) echo "usage: $0 check | rearm HOURS"; exit 2 ;;
esac
