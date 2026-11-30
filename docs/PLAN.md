# Plan

Work one phase at a time with `/phase <n>`. Tick a box only after the `reviewer` agent passes it. Numbers go in `docs/BENCHMARKS.md`.

## Open decisions (owner)

- [ ] Final brand colour (then `cd brand/icons && python3 build_icons.py --accent "#......"`)
- [ ] Package ID (default `io.github.rorpheeyah.khmerophon`)
- [ ] Reference test phone (model name goes in every benchmark row)
- [ ] Google Play developer account ready
- [ ] Where the privacy policy page lives (default: GitHub Pages)

---

## Phase 0: Fork and rebrand

Owner: `release` (rebrand), `android-ime` (code moves), `reviewer`.

- [ ] Fork builds unchanged first: `get_model.sh`, `assembleDebug`, installs, types `nh tv psar` → ខ្ញុំទៅផ្សារ.
- [ ] Rename `applicationId`, namespace and Kotlin package to the chosen package ID.
- [ ] App name "Khmerophon" everywhere the user sees it (launcher, IME picker, setup screen, notifications). No "Akkhara" left in user-facing strings.
- [ ] Drop in the icon set (copy `brand/icons/android/app/src/main/res/` over `android/app/src/main/res/`), delete `drawable-nodpi/ic_launcher_foreground.png`, `drawable-nodpi/logo_mark.png`, and `android/tools/make_icons.py`.
- [ ] `docs/ATTRIBUTION.md` in place; `NOTICE` updated to name the fork and keep the original notices.
- [ ] GitHub Actions: build debug APK on every push.
- [ ] Baseline benchmark row recorded with the **original** model and code (`/bench`).

**Accept:** clean build in CI; launcher shows the new icon (circle, squircle, themed); no INTERNET permission in the merged manifest; baseline row exists.

## Phase 1: Speed (top priority)

Owner: `model-export` (1.1-1.3), `android-ime` (1.4-1.9).

- [ ] 1.1 Eval set: owner fills `docs/eval/real_chat.tsv` (aim for 100+ real sentences) and `docs/eval/context.tsv`. `tools/model/eval.py` reports top-1, top-5, CER for any model folder.
- [ ] 1.2 Re-export akkhara-mini with a KV cache (Optimum, `text2text-generation-with-past`), int8 dynamic quantisation. Write the exact input/output tensor names to `docs/model-io.md`. Script: `tools/model/export.py`, reproducible from the Hugging Face weights; outputs are git-ignored and built in CI.
- [ ] 1.3 Parity: new export vs original on the eval set. Top-1 must match on ≥ 99% of sentences; explain every mismatch. Desktop per-step latency, before vs after.
- [ ] 1.4 `MiniModel.kt`: decoder loop with past key/values. Encoder and cross-attention computed once per input. Beam search reorders the cache by beam index each step.
- [ ] 1.5 No allocation inside the per-step loop: reuse buffers and tensors, partial top-k instead of sorting beams × vocabulary.
- [ ] 1.6 Remove the 200 ms top-5 wait: show #1 immediately, top-5 as soon as it is ready, cancel on the next key (keep the existing cancellation).
- [ ] 1.7 Context across chunks: replace hard 6-word cuts with an overlap (e.g. 2 words) whose Khmer is forced as the decoder prefix. Keep only if context accuracy does not drop and speed targets hold.
- [ ] 1.8 Session tuning, each measured: thread count (2 vs 4), XNNPACK execution provider, saved optimised model to cut cold start.
- [ ] 1.9 Benchmark screen in the app (debug menu): types fixed sentences, shows p50/p95 for #1 and top-5, cold load time.

**Accept (p95, reference phone):** #1 ≤ 30 ms, top-5 ≤ 100 ms per key; real-chat top-1 not lower than baseline; context top-1 not lower than baseline; APK size not more than +5 MB.

## Phase 2: Suggestions in ខ្មែរ and English modes

Owner: `android-ime`, `release` (licences).

- [ ] Offline word lists with known licences, recorded in `docs/ATTRIBUTION.md` (Khmer: start from the bundled `dict/spellings.tsv` words, CC BY-SA; English: a permissively licensed list, check its licence before adding).
- [ ] ខ្មែរ mode: find the current word before the cursor (Khmer has no spaces: dictionary longest-match on the text before the cursor), suggest completions.
- [ ] English mode: prefix completion, most frequent first.
- [ ] Same suggestion bar as Sing mode; tap inserts; password fields excluded.

**Accept:** suggestions in ≤ 16 ms per key; no network; works with the existing per-app mode memory.

## Phase 3: Web UI

Owner: `web-ui`.

- [ ] `web/`: one page, type Sing Khmer, see top-5 Khmer, copy the result. Runs the same int8 KV-cache model in the browser with ONNX Runtime Web; tokenizer and beam search ported from `MiniModel.kt`.
- [ ] Works offline after the first load (service worker); no analytics; no requests except the page's own files.
- [ ] Deployed to GitHub Pages; also hosts the privacy policy page.

**Accept:** same top-1 as Android on the eval set; first suggestion under 100 ms on a mid-range laptop after load.

## Phase 4: Play Store release

Owner: `release`, `reviewer`.

- [ ] Release signing via Play App Signing; upload key kept outside the repo; AAB build.
- [ ] Target API level meets Google Play's **current** requirement (check the official page at the time of release).
- [ ] Privacy policy page: no data collected, no internet permission, typing stays on the phone.
- [ ] Data safety form: no data collected or shared.
- [ ] Store listing: `brand/icons/play/icon-512.png`, `brand/icons/play/feature-graphic-1024x500.png`, phone screenshots (Sing mode, ខ្មែរ mode, setup), short and full description in English and Khmer.
- [ ] Internal testing track first, then closed testing, then production.

**Accept:** `/release-check` passes; internal test build installs from Play.

## v1.1 (after launch)

- [ ] Learn the user's picks: a local personal dictionary that ranks their chosen Khmer first; clear-all in settings; never in password fields.
