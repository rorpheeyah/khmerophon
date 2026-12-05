#!/usr/bin/env bash
# ON THE MAC: drive a rented GPU machine over SSH for the v2 full run (owner steps: tools/model/gpu/README.md).
#
#   bash tools/model/gpu/pod.sh USER@HOST PORT push            # upload code + data (allow-list), check SHA-256 there
#   bash tools/model/gpu/pod.sh USER@HOST PORT setup           # GPU check, pinned Python packages, data check
#   bash tools/model/gpu/pod.sh USER@HOST PORT timing [PRICE]  # ~5-10 min timing run -> hours and cost estimate
#   bash tools/model/gpu/pod.sh USER@HOST PORT full HOURS      # arm the HOURS cap, start the 30-epoch run (detached)
#   bash tools/model/gpu/pod.sh USER@HOST PORT resume HOURS    # same, from the newest checkpoint
#   bash tools/model/gpu/pod.sh USER@HOST PORT cap HOURS       # re-arm the cap only (after a machine restart)
#   bash tools/model/gpu/pod.sh USER@HOST PORT accept-unproven-cap   # OWNER'S CHOICE ONLY: RunPod stop without a
#                                    read-only proof (pod key may not read pod details); prepaid credit is the limit
#   bash tools/model/gpu/pod.sh USER@HOST PORT status          # progress, checkpoints, cap
#   bash tools/model/gpu/pod.sh USER@HOST PORT fetch [RUN]     # weights back to the Mac, SHA-256 checked both sides
#
# USER@HOST and PORT are the provider's SSH line (RunPod: "ssh root@1.2.3.4 -p 12345"). Your own SSH key and
# ssh-agent are used as they are (KHM_SSH_KEY=/path/to/key picks one); the key never leaves the Mac and is never
# printed. The machine's host key is kept in tools/model/out/gpu/known_hosts (git-ignored).
# What goes up: only the files in BUNDLE below (train.py, two configs, the pod scripts and their hash-pinned
# requirements, the licensed training data with its MANIFEST.json). No other repo file, no notes, no keys.
# This script never stops, starts or pays for a machine: the owner does that in the provider's console.
set -euo pipefail
cd "$(dirname "$0")/../../.."
[ $# -ge 3 ] || { sed -n '2,20p' "$0"; exit 2; }
host="$1" port="$2" cmd="$3"
shift 3
mkdir -p tools/model/out/gpu
ssh_opts=(-p "$port" -o BatchMode=yes -o StrictHostKeyChecking=accept-new -o ServerAliveInterval=30
          -o UserKnownHostsFile=tools/model/out/gpu/known_hosts -o ForwardAgent=no -o ClearAllForwardings=yes)
[ -n "${KHM_SSH_KEY:-}" ] && ssh_opts+=(-i "$KHM_SSH_KEY" -o IdentitiesOnly=yes)
remote() { ssh "${ssh_opts[@]}" "$host" "$@"; }
case "$host" in local:*)  # test only: a local folder plays the machine (dry run of push / fetch without a rental)
  remote() { bash -c "$*"; } ;;
esac
if [ "${host#local:}" != "$host" ]; then rdir="${host#local:}"
else rdir="$(remote 'd=/workspace; [ -d "$d" ] && [ -w "$d" ] || d="$HOME"; echo "$d/khmerophon-v2"')"; fi

BUNDLE=(
  tools/model/train/train.py
  tools/model/train/configs/full-gpu.json
  tools/model/train/configs/timing-gpu.json
  tools/model/gpu/requirements-gpu.txt
  tools/model/gpu/pod_setup.sh
  tools/model/gpu/pod_train.sh
  tools/model/gpu/watchdog.sh
  tools/model/gpu/estimate.py
  models/data/v2/train.jsonl
  models/data/v2/val.jsonl
  models/data/v2/tokenizer.json
  models/data/v2/MANIFEST.json
)

sha256() { shasum -a 256 "$@"; }

case "$cmd" in
  push)
    # the data must be the committed build, and nothing secret-looking may go up
    tools/model/.venv-data/bin/python -I - <<'EOF'
import hashlib, json
import subprocess
committed = subprocess.run(["git", "show", "HEAD:tools/model/data/MANIFEST.json"], capture_output=True, text=True,
                           check=True).stdout
assert open("models/data/v2/MANIFEST.json", encoding="utf-8").read() == committed, \
    "models/data/v2 is not the build in the committed tools/model/data/MANIFEST.json"
m = json.loads(committed)
for f in ("train.jsonl", "val.jsonl", "tokenizer.json"):
    assert hashlib.sha256(open(f"models/data/v2/{f}", "rb").read()).hexdigest() == m["outputs"][f]["sha256"], f
print(f"data = committed build: {sum(m['outputs'][f]['rows'] for f in ('train.jsonl', 'val.jsonl', 'test.jsonl'))} pairs "
      f"(train {m['outputs']['train.jsonl']['rows']}, val {m['outputs']['val.jsonl']['rows']}; test stays on the Mac)")
EOF
    if grep -lE 'BEGIN [A-Z ]*PRIVATE KEY|ghp_[A-Za-z0-9]{30}|github_pat_|hf_[A-Za-z0-9]{30}|sk-[A-Za-z0-9_-]{20}|AKIA[0-9A-Z]{16}|xox[abprs]-|rpa_[A-Za-z0-9]{20}' "${BUNDLE[@]}"; then
      echo "refusing to upload: a file above looks like it holds a secret"; exit 1
    fi
    commit="$(git rev-parse --short HEAD)$(git status --porcelain -- tools/model | grep -q . && echo +dirty || true)"
    printf '{"commit": "%s", "made": "%s", "files": %s}\n' "$commit" "$(date -u +%FT%TZ)" \
      "$(printf '%s\n' "${BUNDLE[@]}" | python3 -c 'import json,sys; print(json.dumps(sys.stdin.read().split()))')" \
      > tools/model/out/gpu/bundle.json
    sha256 "${BUNDLE[@]}" > tools/model/out/gpu/SHA256SUMS
    echo "uploading ${#BUNDLE[@]} files ($(du -ch "${BUNDLE[@]}" | tail -1 | cut -f1)) to $host:$rdir"
    COPYFILE_DISABLE=1 tar -czf - --no-xattrs --uid 0 --gid 0 --uname root --gname root "${BUNDLE[@]}" \
        -C tools/model/out/gpu SHA256SUMS bundle.json \
      | remote "mkdir -p '$rdir' && tar -xzf - -C '$rdir' && cd '$rdir' && sha256sum -c --quiet SHA256SUMS && echo 'on the machine: every file matches SHA256SUMS'"
    ;;
  setup) remote "bash '$rdir/tools/model/gpu/pod_setup.sh'" ;;
  timing)
    remote "bash '$rdir/tools/model/gpu/pod_train.sh' timing ${1:-}" | tee tools/model/out/gpu/estimate.md
    echo "(saved: tools/model/out/gpu/estimate.md)"
    ;;
  full|resume)
    [ $# -ge 1 ] || { echo "give the hard cap in hours (estimate.md says which)"; exit 2; }
    remote "bash '$rdir/tools/model/gpu/pod_train.sh' $cmd '$1'"
    ;;
  cap) remote "bash '$rdir/tools/model/gpu/pod_train.sh' cap '${1:?hours}'" ;;
  accept-unproven-cap)
    remote "mkdir -p '$rdir/logs' && echo \"$(date -u +%FT%TZ) owner accepted an unproven RunPod stop; the prepaid credit is the limit\" > '$rdir/logs/cap.accepted'"
    echo "recorded on the machine: logs/cap.accepted" ;;
  status) remote "bash '$rdir/tools/model/gpu/pod_train.sh' status ${1:-full-gpu}" ;;
  fetch)
    run="${1:-full-gpu}"
    files="models/v2/$run/final models/v2/$run/run.json models/v2/$run/log.jsonl logs/$run.log logs/gpu.txt logs/setup.log bundle.json"
    remote "cd '$rdir' && test -f models/v2/$run/final/model.safetensors" || { echo "no models/v2/$run/final on the machine yet"; exit 1; }
    if remote "cd '$rdir' && find models/v2/$run/final -type f | grep -qE '\.(bin|pt|pth|pkl|pickle|ckpt)$'"; then
      echo "refusing: a pickle-format file is in models/v2/$run/final (safetensors only)"; exit 1
    fi
    remote "cd '$rdir' && find $files -type f 2>/dev/null | sort | xargs sha256sum" > "tools/model/out/gpu/$run-remote.sha256"
    remote "cd '$rdir' && tar -czf - $(echo $files)" | tar -xzf - -C "tools/model/out/gpu" 2>/dev/null || true
    mkdir -p "models/v2/$run"
    rsync -a "tools/model/out/gpu/models/v2/$run/" "models/v2/$run/"
    # every file: the Mac's copy must have the machine's SHA-256
    ok=0 bad=0
    while read -r want path; do
      local_path="tools/model/out/gpu/$path"
      case "$path" in models/v2/*) local_path="$path" ;; esac
      if [ -f "$local_path" ] && [ "$(sha256 "$local_path" | cut -d' ' -f1)" = "$want" ]; then ok=$((ok + 1)); else bad=$((bad + 1)); echo "MISMATCH $path"; fi
    done < "tools/model/out/gpu/$run-remote.sha256"
    if [ "$bad" -eq 0 ] && [ "$ok" -gt 0 ] && [ -f "models/v2/$run/final/model.safetensors" ]; then
      echo "VERIFIED: $ok files of $run on the Mac match the machine's SHA-256 (models/v2/$run/)."
      echo "It is now safe to STOP the machine in the provider's console. Next: bash tools/model/train/export_v2.sh models/v2/$run"
    else
      echo "NOT VERIFIED ($bad mismatches, $ok ok): do not stop the machine yet; run fetch again"; exit 1
    fi
    ;;
  *) sed -n '2,20p' "$0"; exit 2 ;;
esac
