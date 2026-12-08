# Khmerophon

Android keyboard: type Sing Khmer (Khmer in Latin letters, e.g. `nh tv psar`) and pick the Khmer script (`ខ្ញុំទៅផ្សារ`) from on-device suggestions. Also plain ខ្មែរ (NiDA) and English layouts. Hard fork of Akkhara Keyboard by Ing Muyleang (Apache-2.0); the model is akkhara-mini (18M char-level T5, ONNX int8).

**Current focus: the web track** (browser playground to test and experiment). The Android work waits for the decision point in `docs/PLAN.md`.

Owner, 2026-12-02: **Security-by-Default** everywhere (draft policy `docs/SECURITY.md`, rules there bind only after the owner approves them). The mobile app will be **new code**: `android/` is the upstream source, kept as reference only; copy nothing from it.

Owner: Rorpheeyah (Android developer, Phnom Penh). He wants short, direct updates and prefers visual comparisons: report results as small tables (before / after), not long prose.

## Hard rules (never break)

1. **Nothing typed leaves the device.** The Android app never declares `android.permission.INTERNET`. The web playground makes no third-party requests at runtime (only its own files). Never send typed text, clipboard, or usage anywhere. No analytics, no crash SDKs. Never train on what users type.
2. **Password fields:** no suggestions, no storage, no learning.
3. **Attribution stays.** Keep `LICENSE`, `NOTICE`, the dictionary's CC BY-SA notice, and credit to Ing Muyleang and the akkhara-mini model. See `docs/ATTRIBUTION.md`.
4. **No retraining of v1.** v1 model work = re-export, quantization, decoding and integration only. **v2 (our own model, owner 2026-12-03):** trained from scratch as planned in `docs/OWN_MODEL.md` (option b), only on data listed in `docs/ATTRIBUTION.md`. Shipped weights (site and app) stay akkhara-mini from `muyleanging/Akkhara-Mini-Khmer-ONNX` at the pinned commit until v2 is at least as good on top-1 and top-5 (rule 5), passes V2-5 and the owner approves the switch. Owner exceptions: ByT5-Small is eval only; one fine-tune of akkhara-mini as an experiment (2026-12-05, "Fine-tune akkhara-mini"; worse on his rows, not shipped). Weights may also come from the owner's verified byte-identical backup copy `sasaosawa/Akkhara-Mini-Khmer-ONNX-mirror` (fallback in `scripts/get_model.sh`). v2 may train on the Akkhara-Sing-Khmer dataset's hand-made parts under CC BY-SA 4.0 (owner 2026-12-08, "Yes, accept CC BY-SA"): v2 then credits Ing Muyleang and the dataset and ships under CC BY-SA; AI-made rows, web-crawl and Wikipedia pairs, and any model output stay out.
5. **Measure before and after** every speed or accuracy change with `/bench web` or `/bench android`, and record it in `docs/BENCHMARKS.md`. A change that makes accuracy worse is reverted unless the owner approves.
6. **Licences:** any new word list or data file gets its source and licence in `docs/ATTRIBUTION.md` before it is committed. Training data that is never committed gets its row and a manifest (source, version, SHA-256) before it is used. No data without a known licence.
7. **Secrets:** signing keys and keystore passwords never go in the repo.

## Map

```
android/app/src/main/java/.../keyboard/   (package renamed in phase 0)
  AkkharaIME.kt      keyboard service: typing logic, candidates, editing
  KeyboardView.kt    candidate bar, panels
  KeysView.kt        all keys on one Canvas (Sing / ខ្មែរ NiDA / English) - keep Canvas, it is the fast path
  MiniModel.kt       ONNX Runtime: tokenizer, encoder, decoder, greedy + beam search
  LiveEngine.kt      chunking + cache for live typing
  MainActivity.kt    setup screen (moves to Compose in phase 0/4)
scripts/get_model.sh        downloads the original int8 model
brand/icons/                icon set + generator (build_icons.py); store graphics in brand/icons/play/
tools/model/                (new) export, quantize, eval, desktop bench (Python)
web/                        (new, phase W1) browser playground with ONNX Runtime Web - the current focus
docs/                       SPEC, PLAN, BENCHMARKS, ATTRIBUTION, eval data; UPSTREAM_README.md = original Akkhara README
```

## Known performance problems (found in the upstream code)

- The decoder has **no KV cache**: every new Khmer letter re-runs the decoder over all previous letters, and cross-attention over the encoder output is recomputed each step.
- Beam search copies the encoder output once per beam per step and sorts beams × vocabulary every step: heavy allocation and GC.
- Top-5 only starts after a 200 ms typing pause (`TOP5_DELAY_MS`), then runs the full beam.
- Text is cut into fixed 6-word chunks: a word at the start of a chunk loses its left context.
- Sessions are built with full graph optimisation on every load; no saved optimised model; CPU only.

## Commands

```
bash scripts/get_model.sh                      # original model (baseline)
cd android && ./gradlew assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
python3 tools/model/eval.py --model <dir>      # accuracy on docs/eval/*.tsv (phase 1)
```

Requirements: Java 17, Android SDK 35, Python 3.11+ for tools/model.

## How the team works

The main session is the **lead**. It plans from `docs/PLAN.md`, delegates to subagents, checks results, and reports to the owner. Subagents stay in their lane:

| Agent | Owns |
|---|---|
| `web-ui` | web/ (current focus) |
| `model-export` | tools/model/, model files, eval and desktop benchmarks |
| `android-ime` | everything under android/ except release config (mobile track) |
| `release` | rebrand, store listing, privacy policy, signing setup, Play checklist |
| `reviewer` | read-only checks against acceptance criteria and hard rules |

The lead runs as **coordinator** (`/coordinate`, `.claude/skills/coordinate/SKILL.md`): every new task from the owner goes to its own sub session (own worktree, own lane of files), tracked in `docs/BOARD.md`, so the owner can check status, message a session, hold or merge. Sessions commit only on their own branch; merging into `main` waits for the owner.

Independent tasks run in parallel. After each task the reviewer checks it against the phase's acceptance criteria. Tick boxes in `docs/PLAN.md` only after review passes. Open questions for the owner go in the "Open decisions" list in `docs/PLAN.md`, not in code comments.

## Definition of done (any task)

Builds without warnings it introduced; benchmark row added if speed or accuracy could change; no INTERNET permission and no third-party runtime requests; attribution intact; PLAN updated; a 3-line summary for the owner (what changed, numbers, what's next).
