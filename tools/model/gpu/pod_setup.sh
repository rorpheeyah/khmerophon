#!/usr/bin/env bash
# ON THE POD (run by tools/model/gpu/pod.sh setup): check the GPU, make the pinned Python environment, check the data.
#
#   bash tools/model/gpu/pod_setup.sh
#
# 0. a 2 h safety cap (watchdog.sh) from the first minute: setup, the timing run and your go / no-go fit in it
# 1. GPU: nvidia-smi must work; GPU name, driver and CUDA version go to logs/setup.log and logs/gpu.txt
# 2. Python 3.12 or 3.13 (the image's, or Ubuntu's python3.12 + venv via apt when root); venv ./venv with
#    tools/model/gpu/requirements-gpu.txt: exact versions + SHA-256 of every wheel, --require-hashes, wheels only
# 3. torch must see the GPU and run a bf16 matmul on it
# 4. the uploaded files must match SHA256SUMS (made on the Mac), and the data its MANIFEST.json
# Fails closed: any step that fails stops here, before a paid minute is spent training.
set -euo pipefail
cd "$(dirname "$0")/../../.."
mkdir -p logs
exec > >(tee -a logs/setup.log) 2>&1
echo "== pod_setup $(date -u +%FT%TZ)"

echo "-- 0. safety cap"
bash tools/model/gpu/watchdog.sh check || exit 1
if pgrep -f "train/train.py" >/dev/null; then
  echo "a training run is running: its cap stays as it is"
else
  bash tools/model/gpu/watchdog.sh rearm 2 || exit 1
  echo "the machine stops in 2 h unless the full run re-arms the cap (bash tools/model/gpu/pod_train.sh full HOURS)"
fi

echo "-- 1. GPU"
command -v nvidia-smi >/dev/null || { echo "no nvidia-smi: this machine has no NVIDIA GPU driver"; exit 1; }
nvidia-smi --query-gpu=name,driver_version,memory.total --format=csv,noheader | tee logs/gpu.txt
nvidia-smi | grep -o "CUDA Version: [0-9.]*" | tee -a logs/gpu.txt || true

echo "-- 2. Python and packages"
py=""
for c in python3.13 python3.12 python3; do
  if command -v "$c" >/dev/null && "$c" -c 'import sys; sys.exit(not ((3, 12) <= sys.version_info[:2] <= (3, 13)))'; then
    py="$(command -v "$c")"; break
  fi
done
if [ -z "$py" ] && [ "$(id -u)" = 0 ] && command -v apt-get >/dev/null && grep -q 'VERSION_ID="24.04"' /etc/os-release; then
  echo "no Python 3.12/3.13 found: installing Ubuntu 24.04's python3.12 (apt, Ubuntu's signed packages)"
  DEBIAN_FRONTEND=noninteractive apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq python3.12 python3.12-venv
  py="$(command -v python3.12)"
fi
[ -n "$py" ] || { echo "needs Python 3.12 or 3.13 (numpy 2.5.5): pick an image with one (README: Ubuntu 24.04 / py3.12)"; exit 1; }
echo "python: $py ($("$py" --version))"
if ! venv/bin/python -m pip --version >/dev/null 2>&1; then  # missing or half-made (no pip): make it again
  "$py" -m venv --clear venv || { echo "python venv failed: apt-get install python3.12-venv, then re-run"; exit 1; }
fi
venv/bin/python -m pip install -q --disable-pip-version-check --no-input --require-hashes --only-binary :all: \
  -r tools/model/gpu/requirements-gpu.txt

echo "-- 3. torch on the GPU"
venv/bin/python - <<'EOF'
import torch
assert torch.cuda.is_available(), "torch does not see the GPU (driver too old for CUDA 12.8? see logs/gpu.txt)"
x = torch.randn(1024, 1024, device="cuda", dtype=torch.bfloat16)
y = (x @ x).float().sum().item()
print(f"torch {torch.__version__}, CUDA {torch.version.cuda}, cuDNN {torch.backends.cudnn.version()}, "
      f"{torch.cuda.get_device_name(0)}, bf16 matmul ok")
EOF

echo "-- 4. files and data"
sha256sum -c --quiet SHA256SUMS || { echo "uploaded files do not match SHA256SUMS: push again"; exit 1; }
echo "every uploaded file matches SHA256SUMS"
venv/bin/python - <<'EOF'
import hashlib, json
m = json.load(open("models/data/v2/MANIFEST.json", encoding="utf-8"))
for f in ("train.jsonl", "val.jsonl", "tokenizer.json"):
    h = hashlib.sha256(open(f"models/data/v2/{f}", "rb").read()).hexdigest()
    assert h == m["outputs"][f]["sha256"], f"{f} does not match MANIFEST.json"
print(f"data matches MANIFEST.json: train {m['outputs']['train.jsonl']['rows']} rows, val {m['outputs']['val.jsonl']['rows']}")
EOF
echo "== setup done: bash tools/model/gpu/pod_train.sh timing"
