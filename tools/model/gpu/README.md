# Full v2 run on a rented GPU

Trains the 30-epoch v2 model (`tools/model/train/configs/full-gpu.json`) on one rented NVIDIA GPU (RTX 4090 class),
then brings the weights back to this Mac for export and the scoreboard. Same data, seed, model and settings as the
Mac runs; only the device (CUDA) and bf16 arithmetic differ.

**Who does what.** You: the account, the prepaid credit, starting and stopping the machine. Claude: everything over
SSH once you give it the machine's SSH line. Claude never creates accounts, pays, or starts or stops a machine.

## No surprise bill

| Guard | What it does |
|---|---|
| Prepaid credit, auto top-up **off** (e.g. $10) | The bill can never be more than the credit. The strongest guard: set it first |
| Timing run first (~10 min, ~$0.10) | Measures the real speed; you see hours and cost before the full run starts |
| Hard cap | From the first minute: `setup` arms 2 h (setup, timing run and your decision fit in it); `full HOURS` replaces it with the run's cap. Stops the machine whatever happens. On RunPod with its built-in `runpodctl` (stop = GPU billing ends; the disk with the weights stays, a few cents a day) |
| Weights fetched and checked first | `fetch` copies them to the Mac and compares every SHA-256; only after **VERIFIED** do you stop the machine |

On Vast.ai the cap uses Vast's own `vastai` tool if the image has it. On VMs (Lambda), `shutdown` stops the
system, but billing may go on until you **terminate** the machine in the console. There, rely on the prepaid limit and
terminate it yourself.

## What leaves this Mac

Only 12 files: `train.py`, two configs, the 4 machine scripts with their hash-pinned package list
(`requirements-gpu.txt`), and the licensed training data (`models/data/v2/` train + val + tokenizer + `MANIFEST.json`,
438,083-pair build, no user text, no test split). No other repo file, no notes. Your SSH key stays on the Mac; the
scripts need no API key or token.

## Steps

| # | Who | Step |
|---|---|---|
| 1 | You | RunPod account (runpod.io). Billing: add **$10** prepaid credit, auto top-up **off** |
| 2 | You | Settings → SSH Public Keys: paste your Mac's public key (`cat ~/.ssh/id_ed25519.pub`; make one with `ssh-keygen -t ed25519` if missing) |
| 3 | You | Deploy a Pod: **Secure Cloud, 1 × RTX 4090**, an image with **Ubuntu 24.04 / Python 3.12 + CUDA 12.8** (e.g. a "PyTorch 2.8, py3.12, CUDA 12.8" template; any `nvidia/cuda:12.8.*-ubuntu24.04` image works too), container disk 30 GB, volume 20 GB at `/workspace`, **SSH over exposed TCP** on. Note the hourly price on the page |
| 4 | You | Copy the pod's SSH line, e.g. `ssh root@203.0.113.7 -p 22105`, and give it to Claude |
| 5 | Claude | `bash tools/model/gpu/pod.sh root@HOST PORT push` (upload, SHA-256 checked on the machine) |
| 6 | Claude | `bash tools/model/gpu/pod.sh root@HOST PORT setup` (GPU, driver, CUDA recorded; pinned packages; data check) |
| 7 | Claude | `bash tools/model/gpu/pod.sh root@HOST PORT timing PRICE` → table: speed, hours, cost, cap (also in `tools/model/out/gpu/estimate.md`) |
| 8 | **You** | **Go or no go**, with that cost in front of you |
| 9 | Claude | `bash tools/model/gpu/pod.sh root@HOST PORT full CAP` (cap first, then the run; detached, so the Mac can sleep) |
| 10 | Claude | `bash tools/model/gpu/pod.sh root@HOST PORT status` now and then. If the machine stopped early: you start it again, Claude runs `resume CAP` |
| 11 | Claude | When it is done: `bash tools/model/gpu/pod.sh root@HOST PORT fetch` → **VERIFIED** |
| 12 | **You** | **Stop (or terminate) the pod in the console** |
| 13 | Claude | On the Mac: `bash tools/model/train/export_v2.sh models/v2/full-gpu` (KV int8, SHA-256 sums, scoreboard), a `docs/BENCHMARKS.md` row naming the GPU |

Vast.ai or Lambda instead: same steps 4-13 with that provider's SSH line. Choose an Ubuntu 24.04 + CUDA 12.8 image.

## Cost

| | Before (estimate, not measured) | After the timing run (measured) |
|---|---|---|
| Speed | RTX 4090, bf16: roughly 50-150k tokens/s (this Mac: 12.2k measured) | _from `estimate.md`_ |
| Full run (644M tokens + 40 checks) | about 1.5-4 h | _from `estimate.md`_ |
| Cost at the pod's price (example $0.69/h) | about $1-3 | _from `estimate.md`_ |
| Hard cap → most it can cost | ~6 h → ~$4 | _from `estimate.md`_ |
| For comparison: this Mac | 14.8 h, $0 | - |

The price is the one on the pod page that day; the examples use $0.69/h. The timing run itself costs about $0.10.

## Files

| File | Runs on | What |
|---|---|---|
| `pod.sh` | Mac | the commands above (SSH; `local:DIR` as the host is a dry run against a folder) |
| `pod_setup.sh` | machine | GPU check, Python 3.12/3.13 venv with `requirements-gpu.txt` (`--require-hashes`, wheels only), data check |
| `pod_train.sh` | machine | timing run + estimate; full run and resume (detached); status |
| `watchdog.sh` | machine | the hard cap (`check`, `arm HOURS`) |
| `estimate.py` | either | hours, cost and cap from the timing run |
| `lock.py` → `requirements-gpu.txt` | Mac | the 41 packages for Linux x86_64 + CPython 3.12/3.13 (torch 2.9.1 CUDA 12.8 build), same versions as the Mac's pins, every wheel's SHA-256 |

Checkpoints are safetensors + JSON only (no pickle); `train.py` blocks the network while it trains; the newest and
the best checkpoint stay on the machine's volume until you terminate it.
