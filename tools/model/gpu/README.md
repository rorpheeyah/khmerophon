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
| Hard cap | From the first minute: `setup` arms 2 h (setup, timing run and your decision fit in it); `full HOURS` replaces it with the run's cap. It stops the machine even if training hangs or SSH is gone, **if** `setup`'s check proved a stop method on that machine (RunPod `runpodctl`, Vast's `vastai`, or `shutdown` on a real VM). Otherwise setup stops before training. **First real run (RunPod, RTX 4090, 2026-12-05)**: push, setup, timing, the 30-epoch run and fetch all worked (1.7 h, about $2); the cap was armed but never fired, so the stop itself is still untested. On RunPod (2026-12-05) the pod's own key
was refused for the read-only check (`Unauthorized`); the owner then chose `accept-unproven-cap`: the cap still calls
`runpodctl stop pod`, unproven, and the prepaid credit is the real limit. A machine restart drops the cap; `pod.sh ... cap HOURS` re-arms it |
| Weights fetched and checked first | `fetch` copies them to the Mac and compares every SHA-256; only after **VERIFIED** do you stop the machine |

A stopped RunPod pod still bills for its volume disk (at the provider's storage price) until you **terminate** it, which
you do once the weights are on the Mac and exported (step 12). On VMs (Lambda), `shutdown` stops the system but billing
may go on until you terminate it, and Lambda bills a card, not prepaid credit: there, watch the run and terminate it
yourself.

## What leaves this Mac

17 files, plus their `SHA256SUMS` list and a short bundle note (commit, file list): `train.py`, four configs, the 4 machine scripts with their hash-pinned package list
(`requirements-gpu.txt`), the licensed training data (`models/data/v2/` train + val + tokenizer + `MANIFEST.json`, the
build in the committed `tools/model/data/MANIFEST.json`; since 2026-12-08 it includes the Akkhara-Sing-Khmer parts,
CC BY-SA 4.0; no user text, no test split) and akkhara-mini's pinned weights, config and tokenizer (Apache-2.0, for
the fine-tune). No other repo file, no notes. Your SSH key stays on the Mac; the scripts need no API key or token.

## Steps

| # | Who | Step |
|---|---|---|
| 1 | You | RunPod account (runpod.io). Billing: add **$10** prepaid credit, auto top-up **off** |
| 2 | You | Settings → SSH Public Keys: paste your Mac's public key (`cat ~/.ssh/id_ed25519.pub`; make one with `ssh-keygen -t ed25519` if missing) |
| 3 | You | Deploy a Pod: **Secure Cloud, 1 × RTX 4090**, the RunPod **PyTorch 2.8.0** template on **Ubuntu 24.04** (`runpod/pytorch:2.2.0-cu1320-torch280-ubuntu2404` on 2026-12-05; its CUDA 13.2 is fine: setup installs its own pinned PyTorch with CUDA 12.8, which runs on newer drivers; RunPod's templates run an SSH server, a bare `nvidia/cuda` image does not), container disk 30 GB, volume 20 GB at `/workspace`, **SSH over exposed TCP** on. Note the hourly price on the page |
| 4 | You | Copy the pod's SSH line, e.g. `ssh root@203.0.113.7 -p 22105`, and give it to Claude |
| 5 | Claude | `bash tools/model/gpu/pod.sh root@HOST PORT push` (upload, SHA-256 checked on the machine) |
| 6 | Claude | `bash tools/model/gpu/pod.sh root@HOST PORT setup`: the cap check first (if it says FAILED, stop the pod and try another template), the 2 h cap, GPU / driver / CUDA recorded, pinned packages, data check |
| 7 | Claude | `bash tools/model/gpu/pod.sh root@HOST PORT timing PRICE` → table: speed, hours, cost, cap (also in `tools/model/out/gpu/estimate.md`) |
| 8 | **You** | **Go or no go**, with that cost in front of you |
| 9 | Claude | `bash tools/model/gpu/pod.sh root@HOST PORT full CAP` (cap first, then the run; detached, so the Mac can sleep) |
| 10 | Claude | `bash tools/model/gpu/pod.sh root@HOST PORT status` now and then. If the machine stopped early: you start it again, Claude runs `resume CAP` (from the newest checkpoint, cap re-armed). If SSH then refuses a changed host key, delete that host's line in `tools/model/out/gpu/known_hosts` |
| 11 | Claude | When it is done: `bash tools/model/gpu/pod.sh root@HOST PORT fetch` → **VERIFIED** |
| 12 | **You** | **Stop the pod in the console**; **terminate** it once step 13 passed (a stopped pod's volume keeps billing) |
| 13 | Claude | On the Mac: `bash tools/model/train/export_v2.sh models/v2/full-gpu` (KV int8, SHA-256 sums, scoreboard), a `docs/BENCHMARKS.md` row naming the GPU |

Vast.ai or Lambda instead: same steps 4-13 with that provider's SSH line, on an image with Python 3.12 or 3.13, CUDA 12.8
and an SSH server. The cap check in step 6 decides whether a long run may start there.

## Fine-tune akkhara-mini (owner, 2026-12-05: "Fine-tune akkhara-mini", "Rented GPU")

Same pod steps 1-6 and 11-12 above; instead of the timing run and `full`:

| # | Who | Step |
|---|---|---|
| a | Claude | `push` also uploads akkhara-mini's pinned weights, config and tokenizer (Apache-2.0, checked against `configs/finetune-gpu.json` on the Mac and by `train.py` on the machine) |
| b | Claude | (RunPod) `accept-unproven-cap` again on the new pod: the owner's choice of 2026-12-05, the prepaid credit is the limit |
| c | Claude | `bash tools/model/gpu/pod.sh root@HOST PORT full 1 ft-gpu`: 1 epoch of our v2 data at a low learning rate (1e-4) from akkhara-mini's weights, about 5 min on an RTX 4090; checkpoints at step 0 (= akkhara-mini) and about every quarter epoch, all kept |
| d | Claude | `fetch ft-gpu` → **VERIFIED** (final + every checkpoint's model; never the optimizer state); then you stop and terminate the pod |
| e | Claude | On the Mac: `bash tools/model/train/score_ft.sh models/v2/ft-gpu`: every step exported and scored on the owner's real chat rows, the dictionary sample and the test split. If the owner's rows fall below step 0, our data does not help; nothing ships either way without the owner (rule 4) |

## Retrain with the Akkhara parts (owner, 2026-12-08: "Yes, accept CC BY-SA")

Same steps 1-12 with run `akk-gpu` (`configs/akk-gpu.json`: `full-gpu.json` on the new data build). The timing run can
be skipped: the RTX 4090 run of 2026-12-05 measured 105k tokens/s, 1.7 h for 30 epochs on a build of the same size.

| # | Who | Step |
|---|---|---|
| 1-6 | You, then Claude | as above (RunPod: `accept-unproven-cap` again on the new pod if the cap check is refused) |
| 9 | Claude | `bash tools/model/gpu/pod.sh root@HOST PORT full 3 akk-gpu` (3 h cap = 1.7 h x 1.3 + 1 h) |
| 11 | Claude | `fetch akk-gpu` -> **VERIFIED**; then you stop and terminate the pod |
| 13 | Claude | `bash tools/model/train/export_v2.sh models/v2/akk-gpu`: the export's `NOTICE` credits Ing Muyleang and states CC BY-SA 4.0; scoreboard and the owner's 193 rows; a `docs/BENCHMARKS.md` row |

Done 2026-12-10 on a RunPod RTX 4090 (cap check refused again; the owner chose `accept-unproven-cap` for that run,
cap 4 h, never fired): 1.225 h of training at 141.8k tokens/s, fetch VERIFIED, pod terminated by the owner after about 1.6-1.9 h. Results: the
2026-12-10 row in `docs/BENCHMARKS.md`.

## Cost

| | Before (estimate, not measured) | After the timing run (measured) |
|---|---|---|
| Speed | RTX 4090, bf16: roughly 50-150k tokens/s (this Mac: 12.2k measured) | _from `estimate.md`_ |
| Full run (644M tokens + 40 checks) | about 1.5-4 h | _from `estimate.md`_ |
| Cost at the pod's price (RTX 4090 Secure Cloud showed $0.90/h on 2026-12-05) | about $1.50-3.50 | _from `estimate.md`_ |
| Worst case: setup cap + run cap all used (cap = run x 1.3 + 1 h) | up to ~9 h → ~$8 at $0.90/h; never more than the prepaid credit | _from `estimate.md`_ |
| For comparison: this Mac | 14.8 h, $0 | - |

Prices are the ones on the provider's page that day; $0.90/h is what the page showed on 2026-12-05, not a quote. The timing run takes
about 10 minutes of that price.

## Files

| File | Runs on | What |
|---|---|---|
| `pod.sh` | Mac | the commands above, plus `cap HOURS` (SSH; `local:DIR` as the host is a dry run against a folder) |
| `pod_setup.sh` | machine | GPU check, Python 3.12/3.13 venv with `requirements-gpu.txt` (`--require-hashes`, wheels only), data check |
| `pod_train.sh` | machine | timing run + estimate; full run or the fine-tune (`full HOURS ft-gpu`) and resume (detached); cap; status |
| `watchdog.sh` | machine | the hard cap: `check` proves a stop method (one read-only provider call); `rearm HOURS` replaces the cap only once the new one runs |
| `estimate.py` | either | hours, cost and cap from the timing run |
| `lock.py` → `requirements-gpu.txt` | Mac | the 41 packages for Linux x86_64 + CPython 3.12/3.13 (torch 2.9.1 CUDA 12.8 build), same versions as the Mac's pins, every wheel's SHA-256 |

Checkpoints are safetensors + JSON only (no pickle); `train.py` blocks the network while it trains; the newest and
the best checkpoint stay on the machine's volume until you terminate it.
