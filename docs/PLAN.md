# Plan (web first)

Two tracks. **Web track first**: a browser playground to test and experiment with the model. Then a **decision point**: the owner decides the mobile scope from real numbers. The **mobile track** waits until then.

Run a phase with `/phase <id>` (for example `/phase W1`). Tick a box only after the `reviewer` agent passes it. Numbers go in `docs/BENCHMARKS.md`.

## Open decisions (owner)

- [x] Enable GitHub Pages for this repo with "GitHub Actions" as the source (needed for W1). Already on, checked 2026-11-30: `rorpheeyah.github.io/khmerophon`, HTTPS enforced.
- [ ] Final brand colour (then `cd brand/icons && python3 build_icons.py --accent "#......"`). Until then the brand icon uses the placeholder `#1D4ED8`. Since the Media Lab redesign (2026-11-30) the web page's accent is separate: `#1d5bd0` light / `#74aaff` dark (`docs/DESIGN.md`).
- [x] Which numbers count as the reference (found in W1, 2026-11-30). **Decided 2026-12-02: lead's default (KleidiAI off).** On Apple arm64, native ONNX Runtime 1.32 uses KleidiAI int8 kernels that shift scores by up to 1.9 nats. The browser (wasm) and native ORT with KleidiAI off agree to 4 decimals. With KleidiAI off, the Mac Python eval matches the browser greedy 41/41 (40/41 with it on); top-1 is 41/41 either way. Lead's default: `tools/model` turns KleidiAI off (`mlas.disable_kleidiai=1`) so Mac = Linux CI = browser, and the W0 baseline rows are rerun. Still to check: whether Android's `onnxruntime-android:1.20.0` uses KleidiAI. Also: two Linux CI runs on the same commit gave different top-5 orders on 2 of 4 rows (top-1 and greedy identical), so only top-1 is a stable reference across machines.
- [ ] Own model (v2), owner 2026-12-03 "Let's start with Model": decided **1 = (b) train from scratch**; **2 = allow training now** (rule 4 changed in `CLAUDE.md`, plus rule 1 "never train on what users type" and rule 6 manifests for uncommitted training data, from `docs/OWN_MODEL.md` section 3); **3/4 = no CC BY-SA text, no web crawls**: data = Tier A permissive only (Google Khmer lexicon CC BY 4.0, GeoNames CC BY 4.0, our own pairs, plus ALT CC BY 4.0, Tatoeba CC BY 2.0 FR (CC0 parts kept apart), Chhunneng MIT, added by the lead as the same licence class; the owner can drop them); **5 = no model-made pairs** (no distillation from akkhara-mini or ByT5); **eval data (B2) = owner + a local collector page**. Still open: 6 (friends' pairs and consent), 7 (compute budget), 8 (HF names), 9-12. Lanes `v2-model`, `eval-collector`. Remaining 13 decisions with the lead's defaults in `docs/OWN_MODEL.md` (option (b) chosen; rule 4 changed 2026-12-03; v2 started before the decision point by the owner's choice).
- [x] Licences page (found 2026-12-01, `docs/OWN_MODEL.md` decision 13): neither the site nor the APK ships the Apache `LICENSE` / `NOTICE` text or the ONNX Runtime notices. Lead's default: a licences page in the web playground now (`web-ui`), the APK screen in M0 (`release`). **Decided 2026-12-02: start now; lane `licences-page`.**
- [x] Virtual keyboard defaults (merged 535369e): on phones the on-screen keyboard is shown by default and the OS keyboard stays down; with a mouse it is hidden. Toggle shortcut ⌘K / Ctrl+K. **Decided 2026-12-02: keep.**
- [x] Parity check on one page (merged 80be332): it still runs on its own the first time the Parity tab opens (about 11 s in the background, the page stays usable). Lead's default: keep that; the other option is to run only on "Run again". **Decided 2026-12-02: keep.**
- Mobile-only decisions (package ID, reference phone, Play account, privacy policy host) wait for the decision point.
- [x] Web engine origin (raised 2026-12-02): the playground's tokenizer, beam search and chunking (`web/src/engine/`) are a port of the upstream `MiniModel.kt` / `LiveEngine.kt` (Apache-2.0, credited). The owner's "no upstream Android source" decision covers the mobile app. Lead's default: keep the web port (credited) for now; a clean-room engine is `docs/OWN_MODEL.md` option (c), later. **Decided 2026-12-02 (owner): rewrite it as our own code, "the same or mirror but better": learn from the port, copy nothing; parity is the proof of "same", `docs/BENCHMARKS.md` the proof of "better". How (spec first, KV decoder written once in the new engine) is the lead's proposal to the owner.**
- [x] Stickers and GIFs (raised 2026-12-02): online GIF search sends the search text to a third party and breaks hard rule 1. Lead's default: offline sticker packs bundled with the app (licensed, rule 6) only; any online provider is a separate, off-by-default owner decision. **Decided 2026-12-02 (owner): offline packs first; an online GIF provider later, off by default, behind an explicit switch and a privacy notice. It needs a hard-rule 1 change, drafted in `docs/SECURITY.md` for the owner.**
- [x] Emoji recents (raised 2026-12-02): lead's default under Security-by-Default: kept in memory for the page session only; persisting them is opt-in. **Decided 2026-12-02: memory only.**
- [ ] Word suggestions in ខ្មែរ and English modes (raised 2026-12-02): need word lists with known licences (rule 6). Lead's default: a later `web-ui` lane after the owner picks the sources (the `keyboard-layouts` lane leaves the hook).

Round 3 results, raised 2026-12-02 (lead's default in brackets; the owner can say "defaults" or name the ones to change). E-1 to E-6: the owner said "Take the lead's defaults on all 6 questions" in the `engine-spec` session (recorded in `docs/ENGINE.md` §8, commit 5db15b3).

- [x] K7 Mac physical keys in Sing Khmer after the Alt + ← → change (merged-tree review, 2026-12-02): Option+1…5 now type ¡ ™ £ ¢ ∞ into the Sing field (and so into the model) instead of picking a suggestion; Option+← → no longer move word by word while the suggestion row shows (almost always when the field has text; Option+Shift+arrows still select by word). [Option+1…5 type nothing in Sing Khmer; keep Option+← → for suggestions and say so in the help] **Decided 2026-12-02 (owner): "Type nothing". Sent to `keyboard-layouts`.**
- [ ] K10 K7 off the Mac (review of 49712cb): Alt + 1…5 are also taken in Sing Khmer on Windows and Linux, where they type nothing anyway; on Linux browsers that blocks Alt + 1…5 tab switching while the Sing field has focus (as before bfc14ea, when they picked a suggestion). [limit K7 to the Mac]
- [x] K11 Khmer keyboard content (owner, 2026-12-03, in the `khmer-keyboard` session): the lunar date symbols ᧠…᧿ are rarely used, so they are removed (coverage 140 -> 108 code points, on purpose); ZWSP / ZWNJ / ZWJ / NBSP keys are blank (no label, type nothing), Space is a plain space on every level; the 13 independent vowels ឥ…ឳ come first on the phone's Alt level, the wide grid and real keys keep NiDA; the `#kbd-layout` chip stays in the field. **Decided; merged c8887c3.**
- [x] E2-1 Top-5 without the 200 ms wait on the KV model: compute p95 29 ms (bar 60); in the page, top-5 shows 77 / 100 ms (p50 / p95) after the last key with no wait, #1 not slower. [drop the wait for the KV model] **Decided (owner, in the E2 session): "turn off the 200 ms wait for new + KV" (76f2871, on the E2 branch).**
- [ ] E2-2 KV #1 p50 is 11.0 ms vs the 10 ms target (p95 17 ms meets 20). [accept now; more in W3]
- [x] E2-3 KV model on the live site = M3. [CI export checked against `kv.SHA256SUMS`] **Done 2026-12-09 (owner "push"): 47d5486, merged 1f1096f, deployed by run 48353809379. The Linux CI export matched every pinned SHA-256 (first proof on Linux); the live `models/akkhara-mini-kv/` files match `kv.SHA256SUMS`; live `sw.js` precaches KV and lists the original ON_DEMAND.**
- [x] E2-4 The old engine (default until E3) does not empty its caches on commit / page hidden; only the new one does. [accept until E3, do E3 next] **Resolved by E3 (old engine deleted).**
- [ ] E3 scope (found in E2): the glue (`bench.ts`, `evalrun.ts`, `fake.ts`, `index.ts`) still imports the old derived files, and `session.ts` / `ui/composer.ts` are credited ports kept as glue by the spec. [E3 repoints the glue to the new engine and also rewrites `session.ts` / `composer.ts` from the spec, so no upstream-derived code is left in `web/`] **Resolved by E3b (merged 0837465): no upstream-derived code ships in `web/`.** E3 started 2026-12-02 without the rewrite (only their imports change); the rewrite is **E3b**, decided 2026-12-02 (owner: "Yes, E3b after E3"): spec for the typing loop by `engine-spec` now (docs only), build after E3 merges, in `engine-build` (owner informed; its small known exposure to `session.ts` / `composer.ts` is recorded in `docs/TYPING.md` §7 for the reviewer).
- [x] B1 `muyleanging/Akkhara-ByT5-Small-Khmer` (raised by the owner 2026-12-02; facts from its card, read 2026-12-02): ByT5-small, 299.6M params, byte tokens, one F32 safetensors file 1.2 GB, no ONNX / int8, Apache-2.0, not gated, same AI-made dataset as akkhara-mini. Card numbers (author's, 5 beams): test split top-1 62.0 vs 58.1, top-5 79.7 vs 76.6, CER 3.73 vs 4.55; real chat 39 sentences 87 / 95 vs 85 / 92 (the two cards disagree on the Mini numbers). Est. ~300 MB at int8, decoder ~20× the work per step and ~3× more steps (Khmer letters are 3 bytes). [do not ship it; with a rule-4 exception for eval only, measure it on desktop next to our KV model (accuracy, per-key ms, size) as a ceiling and a possible v2 teacher (⚖️ `docs/OWN_MODEL.md` decision 5)] **Decided 2026-12-02 (owner): "Yes, measure it". Exception to hard rule 4 for evaluation only (never shipped, never in `web/`, CI or git); lane `byt5-eval`, findings in `docs/eval/BYT5.md`.**
- [ ] B3 ByT5 result (`byt5-eval`, merged d6be435, merged-tree reviewer PASS; `docs/eval/BYT5.md`): on 800 dictionary words ByT5 int8 top-1 287 vs Mini KV 266 (+2.6 points, 95% interval +0.3 to +5.0), CER 14.87 vs 17.26%; on the 4 labelled chat / context rows no gain (misses the `ng` row); 301 MB int8, ~1 GB RAM, per key #1 / top-5 45.6 / 106.5 ms on desktop (Mini KV 2.9 / 5.7), ~66 ms per decoder step in wasm (~0.8 s per key in a browser). Keep it as an eval-only ceiling and re-run once B2 exists? [yes]
- [ ] CF1 Hosting idea (owner has a free Cloudflare account, 2026-12-03): Cloudflare Pages could send real headers: CSP `frame-ancestors` (`docs/SECURITY.md` G10) and COOP / COEP, so ONNX Runtime Web can use several threads (GitHub Pages cannot). Not needed now; the owner sets it up himself, no keys in chat or repo. [later, measure threads first]
- [x] B4 List "ByT5 as a teacher for v2" next to `docs/OWN_MODEL.md` decision 5, no use before the lawyer answers (L2, L3, L6, L9). [list it, decide later] Owner asked 2026-12-03 whether ByT5 outputs as training data would make v2 "pure ours" with no credit. Lead: no. Derivative status is open (L6), ByT5 learned from CC BY-SA and crawl text, its outputs cap us at ByT5 (no chat gain), and the romanizer already gives exact labels. Recommended: keep decision 5 (no model-made pairs); ByT5 stays an eval-only ceiling. **Decided 2026-12-03 (owner): "Yes, keep it clean": v2 uses no ByT5 or akkhara-mini outputs as training data.**
- [ ] B2 Real eval data (W0, still open): our accuracy numbers rest on 3 example rows + a 41-row stress set + 800 dictionary words; no model comparison means much until `docs/eval/real_chat.tsv` has 100+ real sentences. [owner fills it first]
- [ ] HF1 Publishing the model card (`docs/hf/`, lane `model-card`, draft done 4ded4e7): repo name, model name, publish the engine too; and whether the KV export's `NOTICE.txt` lists the changed files (Apache §4(b); changes its hash). Same as M3 / `docs/OWN_MODEL.md` decision 8. [draft now, publish after the owner decides] **Name decided (owner 2026-12-10): v2 = `khmerophon-translit-18m`** (17.8M parameters; replaces the placeholder `khmerophon-mini`, too close to `khmerophon-mini-kv`, which is akkhara-mini re-exported). The card says "romanized Khmer" / "transliteration", not "Sing Khmer" (misread as "sing" / "sync"). Still open: publishing, the engine, the KV `NOTICE.txt`.
- [x] C1 Model credit in the web (owner 2026-12-02): the site still ships akkhara-mini by Ing Muyleang (our KV export is his weights re-exported; our own trained model is v2), so Apache-2.0 and hard rule 3 keep his credit. Owner chose "Move it to Licences only": the status bar shows a Licences link; the Licences view puts the model credit first with its full texts. Lane `web-fixes`.
- [ ] V7 v2 compute (decision 7): pilot measured 7.4k tokens/s on the Mac GPU; full 30-epoch run 14-25 h on the Mac ($0) or ~1-2.5 h on a rented GPU (~$1-3, not measured). [a 3-epoch run on the Mac first (~2.5 h), then decide] **2026-12-04 (owner): "Start the run": 3-epoch run on the Mac started in `v2-model`; full-run compute decided after its numbers.** **2026-12-04 (owner): full run on a rented GPU ("Rented GPU", over Kaggle free tier and the Mac; budget tight): one RTX 4090-class card, provider-neutral scripts, timing run + cost estimate before the full run, auto power-off cap; the full run still needs the 3-epoch numbers and the owner's go on the cost.**
- [x] V10 Fine-tune of akkhara-mini (owner 2026-12-05 in `v2-model`: "Fine-tune akkhara-mini"): one experiment on a rented GPU (2431752), worse on the owner's rows (168/181 -> 139/169), not shipped. Recorded as an owner exception to rule 4 in `CLAUDE.md`. **Done.**
- [x] V11 Backup copy of akkhara-mini on the owner's Hugging Face account (owner 2026-12-07: "Keep akkhara-mini but mirror it", uploaded `sasaosawa/Akkhara-Mini-Khmer-ONNX-mirror`, 24/24 files verified byte-identical); `scripts/get_model.sh` falls back to it (77ee340). Not a new model: credit and licence unchanged. **Done.**
- [x] V12 Akkhara-Sing-Khmer dataset (gated, CC BY-SA 4.0, (c) Ing Muyleang): the author granted the owner access; owner 2026-12-08 "Yes, accept CC BY-SA". v2 retrains with its hand-made parts (44,536 pairs, spelling tables) minus AI-made rows (`ai_generated_filtered` and matches), external lists (V8 hold), Wikipedia / web-crawl pairs; its test sets are eval only. Consequences: v2's card and NOTICE credit Ing Muyleang and cite the dataset (L9), and v2 ships under CC BY-SA 4.0 (L2's conservative reading; L8 for the app and site still open). Answers L7: `spellings.tsv` is the dataset's file, CC BY-SA 4.0. **Decided; retrain in progress in `v2-model`.**
- [ ] V8 Keep ALT, Tatoeba and Chhunneng in the v2 data. [keep ALT and Tatoeba] Update 2026-12-03: Chhunneng's spellings and chat-variant files are **on hold** (no recorded origin; if model-made they would break B4), so v2 data is 438,083 pairs without them; its word list `khmer_words.txt` (same bulk commit) is still used. Owner: keep the word list, or drop Chhunneng entirely?
- [ ] V9 Native check of `tools/model/data/chat_forms.tsv` (our romanizer's chat spellings) and of the landing page's 141 Khmer strings. [owner]
- [ ] V13 Suggestion order (owner 2026-12-10, while the akk-gpu retrain runs): **common (chat) word #1, exact spelling #2**, e.g. `nh` -> ខ្ញុំ #1, ញ #2. People mostly want the common word; the spelling reading stays one tap away. Likely build: #1 and #3-5 from akkhara-mini (KV, as now), #2 = v2's spelling reading when it differs from #1. This changes how v2 is judged: chat sets score #1 (akkhara-mini's job), our spelling test split scores "spelling within the top 2" (v2's job). Shipping v2 weights for #2 is a rule 4 change (needs new V2-5 criteria for this role and the owner's approval) and a speed change (rule 5: two models per key). [record now; scoreboard shows both views after the retrain; playground test only on the owner's go]
- [x] L3 Site root: landing page at `/khmerophon/`, app at `/khmerophon/app/`, old links forward. [after the owner sees the screenshots] **Decided 2026-12-03 (owner, in the `landing` session): landing at `/khmerophon/`, playground at `/khmerophon/playground/` (not `app/`); `home.html` forwards to the root, `parity.html` to `playground/#parity`; returning visitors move on their own after one update. Merged d7d98a1, live from 3d30122.**
- [ ] K9 Word suggestions in ខ្មែរ mode from the Google lexicon (~217 KB gzip, loaded when ខ្មែរ is first picked; needs word frequencies to rank well, e.g. counts from the v2 data). [later]
- [ ] E7 Collector: does a download count as saved the moment it's tapped? [keep; the guide says tap again if the browser blocked it]
- [ ] K6 Always-shown number row on the keyboard (today digits are the first row of the symbol pages; `docs/KEYBOARD.md`). [not now: it costs a row of height on phones]

- [x] K1 NiDA Space bar: Space = normal space, Shift+Space = zero-width word break (as on macOS); Linux NiDA puts the break on plain Space. [keep as built] **Decided (owner, in the keyboard session): approved.**
- [x] K2 Emoji data at Unicode 15.1 so older phones show no empty boxes. [keep] **Decided (owner): stay at 15.1.**
- [x] K3 ⌥1…5 / Alt+1…5 still pick a suggestion in ខ្មែរ and English modes, so the rare NiDA characters there are on the symbol page only. [keep] **Decided (owner, changed): choosing a suggestion moves to Alt / Option + ← →; Alt+1…5 freed for NiDA's third level. Merged 98bd2fc (bfc14ea).**
- [x] K4 Sing Khmer `? ! "` moved from one tap to a long press on "." to make room for symbols, globe and emoji keys (physical keys unchanged). [keep] **Decided (owner): OK.**
- [ ] M1 Threads: the KV gain is at 1 thread (browser, likely phone); more threads give no gain on desktop. [1 thread]
- [x] M2 5.4% of single dictionary words get a different top-1 with the KV export (int8 rounding; accuracy not lower, closer to fp32 754 vs 737 of 800). [accept] **Decided (owner, 2026-12-09): "Yes, confirm all": accepted; KV is the site default (1f1096f).**
- [x] M3 Deploy path for the KV model: export in CI and check against `tools/model/kv.SHA256SUMS` (bytes matched on the Mac only so far), or host our export on Hugging Face. [CI export; Hugging Face only if Linux bytes differ] **Decided (owner, 2026-12-09): "Yes, confirm all": CI export, built in 47d5486 / merged 1f1096f. The first Linux CI run proves the bytes; Hugging Face only if they differ.**
- [x] M4 Offline copy grows 33.6 -> 52.6 MB with both models. [precache only the default model; the other loads when picked] **Built as recommended (offline copy 35.0 MB; the original's 18.5 MB is cached when picked; 47d5486 / merged 1f1096f). Decided (owner, 2026-12-09): "Yes, confirm all".**
- [x] M5 Parked branch `claude/model-kv-11fbae-part2-wip` (old-engine web work, unreviewed, derived from the port). [delete it; E2 must not read it] **Done 2026-12-02: deleted in the `model-kv` session (481ada5, never pushed).**
- [x] E-1 Model hash check (also `docs/SECURITY.md` question 4): every load, or only on first download. [every load if it costs ≤ 40 ms]
- [x] E-2 Speed targets in `docs/ENGINE.md` §4: #1 p50 / p95 ≤ 10 / 20 ms (today 19.1 / 39.4), top-5 ≤ 30 / 60 ms (today 86.8 / 168.8). [accept]
- [x] E-3 The new engine keeps a non-KV path for the original model so "same" is proven exactly. [yes]
- [x] E-4 Typed text in the chunk cache. [clear on every commit and when the page is hidden] **Decided: emptied on every commit (spec §8); "also when the page is hidden": owner 2026-12-02, "Yes, clear when hidden".**
- [x] E-5 Keep today's odd behaviours (listed in `docs/ENGINE.md`) for v1, change them later one by one with a benchmark. [yes]
- [x] E-6 A/B view stays after the old engine is deleted (new engine + original vs new engine + KV). [yes]
- [ ] L1 ONNX Runtime licence texts taken from Microsoft's official PyPI 1.31.1 package (NuGet identical) because `github.com/microsoft/onnxruntime` returns 404 (checked 2026-12-02). [accept; re-check if the repo returns]
- [ ] L2 Add root `LICENSE` / `NOTICE` to the Pages workflow's path triggers. [yes, at merge]
- [ ] S1 Security contact. [GitHub private vulnerability reporting only, no email]
- [ ] S2 Online GIF: hard-rule 1 wording (`docs/SECURITY.md` §3.9) and, on Android, companion app vs optional module for the fetch. [decide when GIF work starts]
- [ ] S3 Repo settings (secret scanning, push protection, Dependabot, `main` protection, private reports, required SHA pinning): `release` writes the checklist, the owner clicks. [yes]
- [ ] S4 `style-src 'unsafe-inline'` in the playground. [accept as known risk until Trusted Types]
- [ ] S5 New hard rules 8-10 and the reviewer security line (`docs/SECURITY.md` §5.1, §5.2). [approve]

Decided 2026-12-02 (owner):
- **Security-by-Default** for every track: the safe choice is the default and needs no setting. Policy draft in `docs/SECURITY.md` (lane `security`); its rules become hard rules only after the owner approves them.
- The mobile app will **not** reuse the upstream author's Android source. `android/` stays as reference only; nothing is copied from it (also not the NiDA layout: built from the public standard). The mobile track (M0-M3) is re-planned at the decision point, after the owner has confirmed the web playground.
- Keyboard scope: Sing Khmer (Latin, model) **and** ខ្មែរ (NiDA) **and** English layouts with a switch, symbol pages, emoji; stickers / GIFs later as plug-in providers (W1.2). Keyboard first; security waits for the owner's input.

Decided 2026-11-30 (owner took the lead's defaults):
- W0 baseline is **provisional** on the example rows until the owner fills the eval files; a real baseline row follows.
- The Hugging Face model is pinned to one commit (no `main`), locally and in CI.
- `tools/model` uses Python 3.13 with a pinned `requirements.txt`; CI uses 3.13 too.
- Desktop latency on Apple M3, CPU only: one row with default threads, one with 1 thread.

---

# Web track

## W0: Baseline and eval

Owner: `model-export`, `reviewer`.

- [ ] Owner fills `docs/eval/real_chat.tsv` (aim for 100+ real sentences) and `docs/eval/context.tsv`.
- [x] `tools/model/eval.py`: runs any model folder on the eval files with the same settings as the app (5 beams, top-5, 6-word chunks) and prints top-1, top-5, CER, plus every wrong sentence. Python, reproducible, one command. (`bash tools/model/run_eval.sh`; reviewer PASS 2026-11-30)
- [x] Baseline with the **original** int8 model: accuracy and desktop latency (per key, #1 and top-5) recorded in `docs/BENCHMARKS.md`. (provisional, 3 example rows; reviewer PASS 2026-11-30)
- [x] GitHub Actions: Python eval runs on every push that touches `tools/model/` or `docs/eval/`. (first run green on Linux, same results as the Mac: https://github.com/rorpheeyah/khmerophon/actions/runs/46374165037)
- [x] Before the real baseline (`model-export`): eval splits off `, . ? " !` and commits the #1 first, like the keyboard (`AkkharaIME.kt:39`, `:287`); bench reports space keystrokes (cache hits, ~0 ms) separately; the Commit column names the commit that adds `tools/model`. (`tools/model/ime_sim.py`; reviewer PASS 2026-11-30. Bench rows from here on count letter keys only, so they are not like-for-like with the two 174aa54 rows.)

**Accept:** baseline row exists; eval runs in CI; nothing model-related is committed as binary.

## W1: Web playground v1

Owner: `web-ui`, `reviewer`.

- [x] `web/`: Vite + TypeScript, ONNX Runtime Web (pinned), Khmerophon branding from `brand/icons/` (light and dark). (vite 8.4.0, typescript 7.0.2, onnxruntime-web 1.31.1; reviewer PASS 2026-11-30)
- [x] Runs the **original** int8 model in the browser: tokenizer and greedy + beam search ported from `android/.../MiniModel.kt`, chunking and cache from `LiveEngine.kt`, abbreviations from `abbreviations.tsv`. (`web/src/engine/`; fake-model port check 41/41 on every field; reviewer PASS 2026-11-30)
- [x] Main view: type Sing Khmer, see #1 live and the top-5 list, tap a candidate to insert it, copy the result. (`npm run e2e` 14/14; reviewer PASS 2026-11-30 after a dark-mode focus contrast fix)
- [x] Experiment panel: beam size, greedy only, chunk size, top-5 delay; live latency per key (#1 and top-5, p50/p95 over the session). (reviewer PASS 2026-11-30)
- [x] Model files are fetched from Hugging Face **in CI** and deployed with the site; nothing binary in git. Deploy to GitHub Pages with Actions. (`.github/workflows/pages.yml`; first run green and live: https://github.com/rorpheeyah/khmerophon/actions/runs/46394970151; reviewer PASS 2026-11-30)
- [x] Works offline after the first visit (service worker). No analytics, no third-party requests at runtime. A short "nothing you type leaves this page" note and credits to Ing Muyleang and akkhara-mini. (offline reload with server stopped passes; 33.6 MB cache; same-origin only; reviewer PASS 2026-11-30)
- [x] Parity test: the browser gives the same top-1 as `tools/model/eval.py` on the eval files (headless browser in CI). Read `tools/model/out/eval.json` (CI artifact). Split words on `[ \t\n\x0B\f\r]` like `tools/model/ktcompat.py`, not JS `\s`. (CI: top-1 4/4 eval rows, 41/41 stress set; reviewer PASS 2026-11-30)
- [x] Redesign in the Media Lab design system (owner's pick from Colophon, 2026-11-30), ported from Kalofon Studio: app shell with nav rail, top bar, inspector and status bar; Kalofon's type scale; bundled Roboto, Geist Mono and Kantumruy Pro (OFL) and Lucide icons (ISC/MIT). Parity page redesigned too (run badge, stat cells, Pass/Fail badges). Spec in `docs/DESIGN.md`. Engine: only an optional progress callback in `evalrun.ts`; results unchanged. (build clean, `npm run e2e` 14/14, parity 4/4 + 41/41, same-origin only; reviewer PASS 2026-11-30 after the icon attribution row was completed)

**Accept:** live on GitHub Pages; parity 100% with the Python eval for the same model and settings; latency readout works; network log shows only same-origin requests.

## W1.1: Playground round 2 (owner's list, 2026-12-01)

Owner: `web-ui` lanes in their own sub sessions (`/coordinate`, board in `docs/BOARD.md`), `reviewer`. Item numbers are the owner's.

- [x] Appearance: theme toggle is Light / Dark only (#1); accent colour picker with presets (#11); new icon resources from `khmerophon-resources`, mono variant adopted (#6). (7 presets, lowest contrast 4.76:1; rail uses the one-colour mark, favicon stays the tile; merged 8303d87, e2e 16/16, parity PASS; reviewer PASS 2026-12-01)
- [x] Loading: a visible staged loading state; switching between Playground and Parity keeps the loaded model (no reload, no main-thread freeze) (#4). Load time before / after in `docs/BENCHMARKS.md`. (one page with two views, `parity.html` redirects to `./#parity`; Playground -> Parity 10.8 s frozen -> 0.1 s, first visit ready 749 -> 604 ms, per-key unchanged, rows 3b5730f vs a52f8b1; merged 80be332 + 472a4a5, which closes the playground's dialogs when the view changes; e2e 23/23, parity PASS; reviewer PASS 2026-12-01)
- [x] Typing area: result no longer looks like an input (#2); virtual keyboard with a show / hide toggle inside the input, works with physical keys and clicks (#3); shortcut help shows Mac or Windows keys for the platform (#5). (output is a read-only well, toggle inside the field and ⌘K / Ctrl+K, help on `?` and ⌘/ / Ctrl+/; per-key latency unchanged, rows 3b5730f vs 260ed02; merged 535369e, e2e 21/21, parity PASS; reviewer PASS 2026-12-01 after two attribution rows were added)
- [x] Headless keyboard plan: core (layouts as data, key state, events) separate from skins and renderers, so new themes and layouts plug in (#10). Plan in `docs/KEYBOARD.md`; v1 keyboard built on that split, more skins later. (`web/src/keyboard/{core,layouts,dom}`; six-phase plan for skins and the NiDA / English layouts; merged 535369e; reviewer PASS 2026-12-01)
- [x] Experiment panel: drag to resize, with a minimum and a maximum width (#7). (280 px to min(560 px, 45% of the main area), keyboard separator, width remembered; merged 805599f; reviewer PASS 2026-12-01)
- [x] Own-model plan (v2): custom model with enhancements, published on Hugging Face as an independent model, and what credit can then move or stay (#8). Plan only; hard rules 3 and 4 unchanged until the owner approves. (`docs/OWN_MODEL.md`; merged 231dfd9; reviewer PASS 2026-12-01)
- [x] UX polish pass after the lanes merge: Kalofon components and type applied across the page, not a copy of its layout (#9; each lane also applies it in its own area). (8 visual fixes + every reviewer note from the merges; layout kept; 5 layout ideas held for the owner on the board; merged edad3f2, e2e 23/23, parity PASS, `npm run contrast` in CI; reviewer PASS 2026-12-01)

**Accept:** each lane: build clean, `npm run e2e` and parity pass, reviewer PASS; merged tree passes the same; network log still same-origin only.

## W1.2: Multi-language keyboard (owner, 2026-12-02)

Owner: `web-ui` (lane `keyboard-layouts`, `docs/BOARD.md`), `reviewer`. Plan in `docs/KEYBOARD.md` §7 K3 + K4.

- [x] Layouts `khmer-nida` (from the public NiDA standard, not from `android/`) and `english-qwerty` next to `sing-qwerty`; fits a 375 px phone. (phone NiDA keeps 11 columns, the rest on long press and the symbol page; merged fc36609; merged-tree reviewer PASS 2026-12-02)
- [x] Layout switch: globe key, a physical shortcut, active-layout indicator, last layout remembered (id only). Sing Khmer feeds the model; ខ្មែរ and English type straight into the text; physical keys type Khmer in ខ្មែរ mode. (globe / chip / ⌘⇧Space, Ctrl+Shift+Space; merged-tree reviewer PASS 2026-12-02)
- [x] Number row, symbol pages (Khmer digits and punctuation on the Khmer side), long-press alternatives. (digits are the first row of the symbol pages; an always-shown number row is open decision K6; merged-tree reviewer PASS 2026-12-02)
- [x] Emoji panel from pinned Unicode data (system emoji font, lazy-loaded, no network), in a media-panel framework where stickers / GIFs plug in later. (Unicode 15.1 by SHA-256, 16.7 KB loaded on first open, network providers off by default; e2e 30/30; merged-tree reviewer PASS 2026-12-02)

**Accept:** build clean; e2e covers the three layouts, switching, Khmer from physical keys, symbols, a long-press alt and an emoji; parity and contrast pass; per-key handler time not worse; same-origin only; `docs/ATTRIBUTION.md` rows for the NiDA layout and the emoji data.

## S0: Security-by-Default (owner, 2026-12-02)

Owner: lane `security`, `reviewer`. Light now; waits for the owner's input.

- [x] `docs/SECURITY.md`: our own policy (threat model, rules per area with how each is checked), a gap audit of the repo today, proposed hard-rule and reviewer-checklist changes, open questions. (merged 5396dd6; merged-tree reviewer PASS 2026-12-02)
- [ ] Owner reviews; approved rules go into `CLAUDE.md` and `.claude/agents/reviewer.md`; fixes become lanes.

## W2: Faster model, side by side

Owner: `model-export` (export, lane `model-kv`, started 2026-12-02), then the new engine (E1-E3 below) for the playground items. Weights load from safetensors only (Security-by-Default); `SHA256SUMS` for every produced file.

- [x] Re-export akkhara-mini with a KV cache (Optimum, `text2text-generation-with-past`) and int8 dynamic quantisation, reproducible by `tools/model/export.py`. Exact tensor names and shapes in `docs/model-io.md`. (`bash tools/model/run_export.sh`, safetensors only, same bytes every run on the Mac, `tools/model/kv.SHA256SUMS`; merged 978735f; merged-tree reviewer PASS 2026-12-02)
- [x] Parity vs original: top-1 matches on ≥ 99% of eval sentences; every mismatch listed. (44/44 gated rows; decoder step 4× faster desktop, 12.5× ORT Web at 5 beams; merged-tree reviewer PASS 2026-12-02)
- [x] Playground (built in the new engine, E2; owner 2026-12-02 "Yes, new engine"): decoder loop with past key/values; beam search reorders the cache per beam; encoder and cross-attention computed once per input. (`web/src/engine2/net.ts`: self cache gathered by parent, cross cache from step 1 reused, encoder once per chunk text; KV golden top-1 116/117; merged 537963b; merged-tree reviewer PASS 2026-12-02)
- [x] **A/B view:** original and KV-cache model side by side on the same input, with outputs and latency for each. (`#ab`: A = old engine + original, B = new engine + KV in builds with `KHMEROPHON_KV=1`; until 1f1096f (2026-12-09) the default build ran B on the original model; KV is now the default; merged-tree reviewer PASS 2026-12-02. W2 Accept stays open: "A/B view live" waits on M3; latency (#1 p50 19.1 -> 11.0 ms, top-5 86.1 -> 16.7 ms) and accuracy met)

**Accept:** A/B view live; per-key latency of the new model clearly lower in the benchmark table; accuracy not lower. **Met 2026-12-09:** deployed build has the KV model (CI `KHMEROPHON_KV=1`, run 48353809379), so `#ab` runs B on KV live; #1 19.5 -> 11.1 ms, top-5 80.9 -> 17.0 ms p50 (`docs/BENCHMARKS.md`, 47d5486 row); accuracy not lower (M2).

## E: Own engine (owner, 2026-12-02)

"The same or mirror but better": the web engine (`tokenizer.ts`, `model.ts`, `live.ts`, `ime.ts`, `kt.ts`, a credited port of the upstream Kotlin) is rewritten as our own code. Learn from the port, copy nothing. "Same" = the golden fixture and parity; "better" = `docs/BENCHMARKS.md`.

- [x] E1 spec (lane `engine-spec`): `docs/ENGINE.md` behaviour contract (interface, tokenizer, search, chunking, cache, IME rules, KV decoding, "better" targets, security) + golden fixture from today's engine. Owner reviews before E2. (108 rules, 384 golden cases, today's engine 384/384; merged 5653a7f; merged-tree reviewer PASS 2026-12-02. Owner answered its six questions in that session, recorded in `docs/ENGINE.md` §8, merged 85cfc7c)
- [x] E2 build (lane `engine-build`, started 2026-12-02; fresh lane, never opens the five derived files or `android/`): new engine from the spec, `docs/model-io.md` and the fixture; KV decoder from the start; model size + SHA-256 check before load (`docs/SECURITY.md` G4); W2 A/B view (old engine + original model vs new engine + KV model). (`web/src/engine2/`, golden 384/384 on the original model, parity old + new, hash + size check 8.9 ms on every load, fail closed; clean room rated clean in every file; merged 537963b; merged-tree reviewer PASS 2026-12-02. Before E3: fix the cache-clear race after a commit and the k = 1 cap, sent to `engine-build`)
- [x] E3 switch (owner 2026-12-02 "Start E3"; 5bfad6a + a01bc50, merged a091021; merged-tree reviewer PASS 2026-12-02: 6 files / 1,332 lines deleted unopened, e2e 35/35 default + KV builds, golden 384/384, KV 116/117, top-5 p50 90.3 -> 81.7 ms on the original model, JS 401 -> 297 KB; parity.ts origin check added, G4): new engine is the default, the port is deleted, credit for akkhara-mini stays (rule 3); `docs/ATTRIBUTION.md` updated for what is no longer derived.

- [x] T1 After E3b, a commit whose #1 comes back empty puts the Latin in as typed (today the Latin is lost; `docs/TYPING.md` quirk). [yes] **Done: c045f20, merged c9d3f4f (owner "Wait, merge both", 2026-12-09); TYPING R-18; typing golden 75/75; merged-tree reviewer PASS 2026-12-09.**
- [x] T2 Clear the engine's caches when the Latin is deleted back to nothing (today they stay until the next commit or hide). [yes, after E3b] **Done: c045f20, merged c9d3f4f; TYPING R-19 (delete to empty sends `commit`); retyping the same text right after costs ~+10 ms p50 on #1; merged-tree reviewer PASS 2026-12-09.**
- [x] T3 E3b keeps every other quirk listed in `docs/TYPING.md` (Latin sent twice at model-ready, keep-as-typed not trimmed, a mark before the model is ready inserts the Latin, Enter adds no newline, ...). [yes] **Met by E3b (fixture identical); T1 and T2 can now be decided.**
- [x] E3b-1 spec (lane `engine-spec`, e3090be + 1844ef9, refs fixed 31b6a55 merged 00a38ba: 66 rules, 18 interface rows, 11 quirks, 58-scenario typing golden fixture; reviewer PASS; merged 422b4e7): `docs/TYPING.md`, behaviour contract for the typing loop now in `session.ts` / `ui/composer.ts` (credited ports), its interface to `typing.ts` / `onscreen.ts`, tests that pin it, clean-room list.
- [x] E3b-2 build (merged 0837465 with the owner's credit cleanup; typing golden 58/58 on the new files, engine golden 385/385, e2e 35/35 default + KV builds, parity, licences; merged-tree reviewer PASS 2026-12-02, clean room rated clean for both new files; owner 2026-12-02 "Merge, start E3b"; in `engine-build`, clean room: new files from `docs/TYPING.md`, old two `git rm`'d unopened; behaviour identical, T1 / T2 not included): `session.ts` / `ui/composer.ts` rewritten from `docs/TYPING.md` without opening them; then no upstream-derived code is left in `web/`.

**Accept:** golden fixture and parity pass on the original model; KV model per-key latency clearly lower; accuracy not lower; reviewer PASS.

## W3: Experiments

Owner: `web-ui`, `model-export`.

- [ ] Eval page in the playground: runs the whole eval set in the browser and shows a results table (top-1, top-5, latency) per setting.
- [ ] Context across chunks: overlap (1-3 words) whose Khmer is forced as the decoder prefix, vs hard 6-word cuts.
- [ ] Sweep beam size (1, 3, 5) and chunk size (4, 6, 8) on both models.
- [ ] Every run logged as a row in `docs/BENCHMARKS.md` (platform `web`).
- [ ] PA Path A, owner word lists (owner 2026-12-10, "A now, B next", "Yes, send A"; `docs/FINETUNE.md` §2, §6, §7 on `claude/v2-model-bacf8e`): fix akkhara-mini's misses on the owner's chat rows with fixed, owner-written lists, no training (`docs/ENGINE.md` §2.16). English chat word -> Khmer, default "Khmer #1" (owner's pick 2026-12-10, "(a) Khmer #1"), and preferred readings that move an offered reading to #1. Lists hold only the 7 example entries; the owner writes the rest (licence: decision 4, `docs/FINETUNE.md` §6.4). Never learns from what is typed or picked (rule 1). Built on `claude/youthful-torvalds-69d893`; numbers in `docs/BENCHMARKS.md`.

**Accept:** a comparison table the owner can decide from: best setting for speed, best for accuracy, recommended default.

## Decision point

The lead writes `docs/DECISION.md`: one page with the W2/W3 tables, a recommended model + settings, and options for mobile (full keyboard, smaller first release, or web only for now). The owner picks; the lead updates this plan.

---

# Mobile track (after the decision)

> **Re-plan pending (owner, 2026-12-02):** the mobile app will be new code, not the upstream Android source. M0-M3 below were written for a fork and get rewritten at the decision point.

## M0: Rebrand Android

Owner: `release`, `android-ime`.

- [ ] Fork builds unchanged first; baseline phone benchmark with the original model.
- [ ] Package ID, app name "Khmerophon", icon set from `brand/icons/` (delete `drawable-nodpi/ic_launcher_foreground.png`, `drawable-nodpi/logo_mark.png`, `android/tools/make_icons.py`); no "Akkhara" in user-facing strings; `NOTICE` updated.
- [ ] GitHub Actions: debug APK on every push.

## M1: Port the speed wins

Owner: `android-ime`.

- [ ] Bring the winning model and settings from W2/W3 to `MiniModel.kt` / `LiveEngine.kt`: KV-cache decoding, no allocation per step, top-5 without the 200 ms wait, the chosen chunking.
- [ ] Session tuning, each measured: threads, XNNPACK, saved optimised model.
- [ ] Benchmark screen in the app's debug menu.

**Accept (p95, reference phone):** #1 ≤ 30 ms, top-5 ≤ 100 ms per key; accuracy not lower than baseline; APK size not more than +5 MB.

## M2: Suggestions in ខ្មែរ and English modes

Owner: `android-ime`, `release` (licences).

- [ ] Offline word lists with known licences in `docs/ATTRIBUTION.md`; ខ្មែរ mode current-word detection by dictionary longest-match; English prefix completion; password fields excluded.

**Accept:** ≤ 16 ms per key; no network.

## M3: Play Store release

Owner: `release`, `reviewer`.

- [ ] Play App Signing, AAB, target API per Google Play's current requirement (check the official page), privacy policy page, Data safety (no data collected), store listing from `brand/icons/play/`, internal → closed → production.

**Accept:** `/release-check` passes.

## v1.1

- [ ] Learn the user's picks: local personal dictionary, clear-all in settings, never in password fields.
