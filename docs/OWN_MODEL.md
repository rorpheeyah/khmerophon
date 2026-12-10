# Own model (v2): plan

Plan only. Written 2026-12-01 for the owner's item #8: our own model with more enhancements, published on Hugging Face as an independent model or tool, and a map of which credit must stay where.

- Nothing here changes v1. **Update 2026-12-03:** the owner decided to start v2 now (decisions 1-5 in `docs/PLAN.md`); hard rule 4 in `CLAUDE.md` allows v2 training from scratch on the Tier A sources listed in `docs/ATTRIBUTION.md`.
- No credit is removed or moved before phase V2-7, and then only as section 3 allows. Adding notices earlier is fine (decision 13, M0's `NOTICE` update).
- v2 started 2026-12-03 (owner), before the decision point. It does not block M0-M3. Until V2-5 passes and the owner approves the switch, our model runs only locally and in CI; the public site and the app keep akkhara-mini.
- **Not legal advice.** ⚖️ = confirm with a lawyer before acting (questions L1-L10 in section 3).
- Sources are numbered [S1]... at the end. All were read on 2026-12-01.

## 0. Short answer

| Question | Today | (a) fine-tune akkhara-mini | (b) train from scratch on our data | (c) = (b) + clean-room engine |
|---|---|---|---|---|
| Does our model need Ing Muyleang's credit? | yes (it is his model) | **yes**: model card + `NOTICE` of our model | **no** ⚖️ L5, L6; courtesy line recommended | no ⚖️ L5, L6 |
| Does the repo still need `LICENSE` + `NOTICE`? | yes | yes | yes: Android and web code are forked | web: no, only if the typing rules are rewritten too **and** akkhara-mini is no longer served (W2's A/B view serves it) ⚖️ L4. Android: **yes**, the keyboard stays forked |
| Does a licence require credit **in the main UI**? | Apache-2.0: no [S1 §4(d)]. CC BY-SA, ODC-BY: a notice is needed; an About or licences page is likely enough ⚖️ [S6 §3(a)(2), S8 §4.3] | as today | as today | as today |
| Can we choose the model's licence? | no (Apache-2.0) | only for our changes [S1 §4]; the akkhara-mini part stays Apache-2.0, and its training data (CC BY-SA Wikipedia, MADLAD-400, CC-100) comes with it ⚖️ L2, L3 | yes, limited by our data (section 5) | as (b) |
| Effort | - | low | medium | high |
| Lead's pick | | | **yes** | later, web only |

The credit in the project comes from the **forked code**, not from the model. Option (b) makes the model independent. The owner's idea "only the model mentions the credit" is what (a) gives for the model, but in (a) the repo keeps `NOTICE` as well, because the code is still forked.

## 1. What exists

| Item | akkhara-mini | Source |
|---|---|---|
| Author | Ing Muyleang | [S3] |
| Licence | Apache-2.0 (card metadata). The HF repo has no `LICENSE` and no `NOTICE` file | [S3], [S4] |
| Architecture | T5 (`T5ForConditionalGeneration`): 6 encoder + 3 decoder layers, d_model 384, d_ff 1024, 6 heads x 64, gated-GELU, 32 relative-position buckets, tied embeddings | [S4] `config.json` |
| Parameters | 17.8M | [S3] |
| Tokenizer | one token per Unicode code point (`WordLevel`, split on regex `.`), 243 entries; `<pad>` 0, `</s>` 1, `<unk>` 2; input up to 160 | [S4] `tokenizer.json`, `tokenizer_config.json` |
| Files | fp32 `model.safetensors` (71 MB); ONNX fp32 encoder + decoder; int8 `encoder.int8.onnx` (11.0 MB) + `decoder.int8.onnx` (7.5 MB) = 18.5 MB; `abbreviations.tsv` (46 entries, a plain list, not learned) | [S4], [S3] |
| KV cache | none: the exported decoder re-runs the whole prefix every letter | `CLAUDE.md`, [S4] |
| Training data | 398k Sing Khmer -> Khmer pairs, collected, generated and checked by the author with AI tools. Dataset `muyleanging/Akkhara-Sing-Khmer`: **CC BY-SA 4.0, gated (manual approval)**; it contains text derived from Khmer Wikipedia, MADLAD-400 and CC-100, and asks users to credit Ing Muyleang and cite it | [S3], [S5] |
| Data named in the upstream `NOTICE` | training text from Khmer Wikipedia (CC BY-SA), MADLAD-400 (ODC-BY) and CC-100; some romanized spellings (`data/manual_variants.tsv`, not in this repo) from Chhunneng/khmer-text-transliteration (MIT) | `NOTICE` [S2] |
| Training settings | not published (hardware, time, settings) | [S3] |
| Published scores | test split (7,821): top-1 58.1%, top-5 76.6%, CER 4.55%. Real chat (39 sentences): 85% / 92%. Context: 80% / 99%. Other test sets than ours: not comparable with `docs/eval/` | [S3] |
| Our pin | HF commit `0670120`, SHA-256 per file | `scripts/get_model.sh` |
| Our baseline | `docs/BENCHMARKS.md`, **provisional** (3 example rows) until the owner fills `docs/eval/` (W0) | `docs/PLAN.md` |

The app: `MuyleangIng/akkhara-keyboard`, Apache-2.0. Our `LICENSE` and `NOTICE` are byte-identical to upstream `main` (`aa2476c`, checked 2026-12-01) [S2].

## 2. Credit map today

What Apache-2.0 asks when we distribute the work or a derivative [S1]:

- §4(a) give recipients a copy of the licence.
- §4(b) files we changed carry a notice saying so.
- §4(c) keep the copyright and attribution notices in the source.
- §4(d) the work has a `NOTICE` file, so our derivative includes its text in at least one place: a `NOTICE` file, the source or docs, or "a display generated by the Derivative Works, if and wherever such third-party notices normally appear" (an About -> licences screen).
- §6 no right to use the Akkhara name or logo, except to describe where the work comes from.
- **Apache-2.0 does not require credit in the main UI.** The UI credit today is our own policy: `docs/ATTRIBUTION.md` ("credit the original author in the app's About screen and README") and `CLAUDE.md` rule 3.

| Part | Derives from | Licence | What the licence requires | Credit today |
|---|---|---|---|---|
| Android app code (`AkkharaIME.kt`, `KeysView.kt`, `KeyboardView.kt`, `MiniModel.kt`, `LiveEngine.kt`, `Dictionary.kt`, ...) | Akkhara Keyboard, Ing Muyleang | Apache-2.0 [S2] | §4(a)-(d) above | `LICENSE`, `NOTICE` in the repo; setup screen "Made by Ing Muyleang" (`MainActivity.kt:460`); app name still "Akkhara" until M0 |
| Engine ports: `web/src/engine/model.ts`, `live.ts`, `tokenizer.ts`, `ime.ts`, `kt.ts` were deleted in E3 (2026-12-02; the new engine `web/src/engine2/` is our own code); still ported: `web/src/engine/session.ts` and `web/src/ui/composer.ts` (until E3b), `tools/model/{mini_model,live_engine,ime_sim}.py` | `MiniModel.kt`, `LiveEngine.kt`, `AkkharaIME.kt`, "ported line by line" (file headers) | Apache-2.0: Derivative Works (§1) [S1] | same | web status bar "akkhara-mini and Akkhara Keyboard by Ing Muyleang (Apache-2.0)" (`web/playground/index.html:213`, the status bar's `.sb-credits` cell); `NOTICE` |
| Model weights (`encoder.int8.onnx`, `decoder.int8.onnx`, `tokenizer.json`) | akkhara-mini, Ing Muyleang | Apache-2.0 [S3] | §4(a), §4(c). No `NOTICE` in the HF repo, so §4(d) adds no text for the weights ⚖️ L1 | web status bar; `NOTICE.txt` + `model.json` next to the deployed files (`web/scripts/fill-model.mjs`); `docs/ATTRIBUTION.md`. APK: bundled in `assets/akkhara-mini/` with no notice next to it |
| `abbreviations.tsv` (46 entries) | akkhara-mini HF repo | Apache-2.0 [S3] | as the weights | as the weights |
| `assets/dict/khmer_en.tsv` (~9k words) | Wiktionary via kaikki.org | CC BY-SA 4.0 [S6], [S10] | §3(a): name the creators, keep the licence notice + link, say it was changed, "in any reasonable manner" for the medium. §3(b): our changes stay CC BY-SA | `assets/dict/NOTICE.txt` (ships in the APK); `docs/ATTRIBUTION.md` |
| `assets/dict/spellings.tsv` (~22k words) | Akkhara, "built by `akkhara build-dictionary`" (`Dictionary.kt:6`) | only the repo's Apache-2.0; **origin of the spellings not stated**. Possible inputs: Chhunneng (MIT, per `NOTICE`), the Akkhara dataset's `lexicon_*` parts (CC BY-SA) [S5] ⚖️ L7 | as app code, until L7 says otherwise | no notice of its own |
| ONNX Runtime Web 1.31.1 (JS + wasm, deployed with the site) | Microsoft | MIT [S26] | keep the copyright + permission notice with copies | none |
| ONNX Runtime Android 1.20.0, kotlinx-coroutines 1.9.0 (in the APK, `build.gradle.kts:62-63`) | Microsoft; JetBrains | MIT; Apache-2.0 [S26] | MIT notice; Apache §4(a) | none |
| Fonts: Roboto, Geist Mono, Kantumruy Pro (web); Inter, Kantumruy Pro (store graphics) | their font projects | SIL OFL 1.1 [S24] | ship the copyright notice + licence with the fonts; changed fonts may not use Reserved Font Names; no UI credit | `web/public/fonts/licenses/`, `brand/icons/fonts/OFL-*.txt`; `docs/ATTRIBUTION.md` |
| Icons: Lucide (29 glyphs, 11 from Feather) | Lucide, Feather | ISC + MIT [S25] | keep the copyright + permission notice with copies | `/**` header of `web/src/ui/icons.ts` (to check: minifiers usually drop such comments from the built bundle); `docs/ATTRIBUTION.md` |
| Brand icon (hand-drawn ខ) | the owner | own work | - | - |
| Upstream Akkhara logo and launcher PNGs | Akkhara | §6: no trademark licence | stop using: M0 deletes the launcher PNGs; `docs/assets/logo.png` (shown by `docs/UPSTREAM_README.md`) is not on M0's list | - |

**Finding for v1 (not v2):** the APK and the deployed site ship no Apache `LICENSE` / `NOTICE` text and no notices for ONNX Runtime, coroutines or (probably) the Lucide icons. The site ships the model's `NOTICE.txt` and the font licences; the APK ships only the dictionary's `NOTICE.txt` (`copyModel` in `android/app/build.gradle.kts` copies only the 4 model files). Apache §4(a), §4(d) and the MIT/ISC notices ask for these with distributed copies. A licences page (web) and screen (Android) fixes it: decision 13.

## 3. Credit map per option

**Stays** = required where it is. **Move** = may leave the main UI for an About or licences page, `NOTICE`, or the model card. **Gone** = no duty left (a courtesy line is still our choice).

| Part | (a) fine-tune | (b) from scratch | (c) = (b) + clean-room engine |
|---|---|---|---|
| Android app code | Stays: `LICENSE` + `NOTICE` in repo and APK. Move: "Made by" -> About -> licences | as (a) | as (a): the keyboard stays forked. Gone only if the whole Android app is rewritten (not planned) ⚖️ L4 |
| Engine ports (web, `tools/model`, Android `MiniModel.kt` / `LiveEngine.kt`) | Stays (`NOTICE`). Move: web status bar -> About page | as (a) | web engine (and `tools/model` ports, if rewritten too): Gone ⚖️ L4, old files deleted. Android ports: Stay (V2-6 is web only) |
| Typing-rule ports (`session.ts`, `composer.ts` until E3b; `ime_sim.py`; `ime.ts` deleted in E3, 2026-12-02) | Stays | Stays | Gone only if rewritten too ⚖️ L4 |
| Our model weights | Stays **with the model**: card lineage, `base_model` metadata [S20], `NOTICE` "fine-tuned from akkhara-mini by Ing Muyleang" with a change note [S1 §4(b), §4(c)], and the Apache `LICENSE` text, which the HF repo lacks [S1 §4(a)] ⚖️ L1. In the app: Move UI -> About | Gone ⚖️ L5, L6; courtesy "inspired by" line in the card | Gone ⚖️ L5, L6 |
| akkhara-mini itself, if still shipped (e.g. web A/B baseline) | Stays wherever shipped | Stays wherever shipped | Stays wherever shipped |
| `abbreviations.tsv` | Stays if reused | Gone: we write our own list | Gone |
| Training-data notices | Stays: akkhara-mini's data credits (`NOTICE`) + ours ⚖️ L2, L3; the Akkhara dataset's credit + citation if we use it ⚖️ L9 | ours only, per source (section 5), e.g. ODC-BY §4.3 notice [S8], CC BY credits | as (b) |
| `khmer_en.tsv` (CC BY-SA) | Stays while shipped. Move: About -> licences is likely a "reasonable manner" [S6 §3(a)(2)] ⚖️ | as (a) | as (a) |
| `spellings.tsv` | Stays while shipped | as (a); never training data until L7 is answered | as (a) |
| ONNX Runtime, coroutines, fonts, icons | Stay (licence files, headers); unrelated to the model | as (a) | as (a) |
| "Akkhara" name | §6: not in our names (app, HF repo); "fine-tuned from akkhara-mini" is fine | "inspired by akkhara-mini" is fine | as (b) |

Can the project drop Ing Muyleang's credit entirely?

| | Today | (a) | (b) | (c) |
|---|---|---|---|---|
| Our model | no | no | yes ⚖️ | yes ⚖️ |
| Web playground | no | no | no | yes, if the typing rules are rewritten too and akkhara-mini is no longer served ⚖️ |
| Android app | no | no | no | no |

Lead's view: keep a one-line credit on the About page in every option ("Khmerophon started as a fork of Akkhara Keyboard by Ing Muyleang"). While forked code ships, our rule 3 and `docs/ATTRIBUTION.md` ask for it (Apache-2.0 alone would accept a licences screen), and it keeps the lineage honest.

### Questions for a lawyer

Data questions are answered in V2-0, before any data work; publishing questions before V2-5.

| # | Question | Option | When |
|---|---|---|---|
| L1 | Are fine-tuned weights a Derivative Work of akkhara-mini under Apache-2.0, needing its notices in our model repo? (We assume yes.) | a | V2-5 |
| L2 | Does CC BY-SA ShareAlike reach a model trained on CC BY-SA text, and its outputs? Creative Commons' own conservative reading: share the model under the same licence [S7]. Under (a) this also covers akkhara-mini's own Wikipedia data | a, b | V2-0 |
| L3 | Web-crawl corpora: ODC-BY licenses the database, not the text in it (§2.4) [S8]. May we train on it and publish the model, and with which notice (§4.3)? MADLAD-400's card says `odc-by` in its metadata but "CC-BY-4.0" in its License section [S11]: which applies? Under (a) this also covers akkhara-mini's MADLAD-400 and CC-100 data | a, b | V2-0 |
| L4 | Is a "clean-room" rewrite by AI agents, in a repo whose agents have read the original code, independent enough to drop Apache duties for those files? | c | V2-5 (before V2-6 starts) |
| L5 | Same architecture numbers (`config.json`) and the same kind of character vocabulary: any duty? (Facts and ideas; we assume no.) | b, c | V2-5 |
| L6 | Would labelling our data with akkhara-mini (distillation) make our model a derivative? (We plan not to do it.) | b, c | V2-5 |
| L7 | Origin and licence of `spellings.tsv` | all | V2-0 |
| L8 | Can a CC BY-SA model file ship inside the Apache-2.0 APK and site as a separate file? | if the model is CC BY-SA | V2-5 |
| L9 | Akkhara-Sing-Khmer is gated by manual approval and asks to "credit Ing Muyleang and cite the dataset": any terms beyond CC BY-SA 4.0? | a, or if decision 3 uses it | V2-0 |
| L10 | Jurisdiction: Cambodia (owner) and where the files are hosted; training exceptions differ by country [S7] | all | V2-0 |

### Rule and doc changes needed (all after the decision point)

| Rule or doc | Today | Proposed change | Phase |
|---|---|---|---|
| `CLAUDE.md` rule 4 | "No retraining in v1. ... Weights come from Hugging Face `muyleanging/Akkhara-Mini-Khmer-ONNX`." | "No retraining in v1. v2: training allowed as planned in `docs/OWN_MODEL.md`, only with data listed in `docs/ATTRIBUTION.md`. Shipped weights (site and app): akkhara-mini from `muyleanging/Akkhara-Mini-Khmer-ONNX` at the pinned commit, until our model passes V2-5 and the owner approves the switch; then our own HF repo, built by `tools/model`." | V2-0 |
| `docs/SPEC.md` | v1 out of scope: retraining; "existing model weights only" | add a v2 section | V2-0 |
| `CLAUDE.md` rule 6 | data licence recorded before commit | also for training data that is never committed: `ATTRIBUTION.md` row + manifest before use | V2-0 |
| `CLAUDE.md` rule 1 | nothing typed leaves the device | add: "never train on what users type" | V2-0 |
| `CLAUDE.md` rule 3 | keep `LICENSE`, `NOTICE`, CC BY-SA notice, credit to Ing Muyleang and akkhara-mini | credit to Ing Muyleang for the forked code: unchanged. Credit to akkhara-mini: required only where akkhara-mini is shipped | V2-7 |
| `docs/ATTRIBUTION.md` | v1 rows | a row per v2 data source and for our model | V2-1, V2-7 |

## 4. Enhancements worth training for

How every row is measured (rule 5):

- Accuracy: `python3 tools/model/eval.py --model <dir> --json <out>`: top-1, top-5, greedy, CER on `docs/eval/real_chat.tsv` and `context.tsv`, app settings (5 beams, top-5, 6-word chunks).
- Speed and size: `python3 tools/model/bench.py --model <dir>`: #1 and top-5 p50/p95 per key, load time, MB.
- Against the akkhara-mini rows in `docs/BENCHMARKS.md`, **real** baseline (W0: 100+ owner rows), not the 3 example rows. Both models on the same machine with KleidiAI off: top-5 order can differ across machines (`docs/PLAN.md`, open decision on reference numbers).
- Per category: tag `real_chat.tsv` rows in its `note` column (`names`, `numbers`, `mixed`, `abbrev`, `long`, `glued`) and add `--by-note` to `eval.py` (small change, `model-export`, V2-0). `context.tsv` already names its word in the `ambiguous` column.
- No eval sentence may appear in the training data (checked in V2-1).

| # | Enhancement | Needs training? | Measured by | Target vs akkhara-mini |
|---|---|---|---|---|
| E1 | KV cache (decoder with past) | **no**: export only (W2 does it for akkhara-mini); v2 is exported this way from day one | bench #1 and top-5 p50/p95; int8 vs fp32 top-1 parity | faster; accuracy equal |
| E2 | Context across chunks: input = last committed Khmer (up to N letters) + separator + Sing chunk; train on 2-24-word windows | yes (new input format, 2 special tokens) | `context.tsv` top-1; `long` rows; must beat W3's overlap prefix, which needs no training | context top-1 higher |
| E3 | Chat abbreviations (`tmr`, `sry`, `nh`, `b`, `o`) | yes (data) | `abbrev` rows top-1 / top-5 | higher |
| E4 | Numbers, Khmer digits, ៛, dates, times, %, ។ ៕ | yes (data) | `numbers` rows top-1, CER | higher |
| E5 | Mixed Khmer-English (English words kept, loan spellings in the top-5) | yes (data) | `mixed` rows top-1 / top-5 | higher |
| E6 | Names: people, provinces, ministries, banks | yes (data: GeoNames, our list) | `names` rows | higher |
| E7 | Glued words, no spaces (`nhtvpsar`) | yes (noise in data) | `glued` rows | higher |
| E8 | Smaller or faster (e.g. 4 + 2 layers, d_model 256; int8 with calibration) | yes (new size) | bench MB, load, p50/p95; all eval rows | faster and smaller |

Every row also has to keep overall top-1 and top-5 not lower (rule 5). The errors in the real W0 eval decide which of E2-E7 go first.

## 5. Data

Only sources with a known licence, each with a `docs/ATTRIBUTION.md` row before use (rule 6). **Never** text typed by users (rule 1).

**Tier A: text under a clear licence**

| Source | What we take | Licence | Consequence for our model | Size |
|---|---|---|---|---|
| Our own pairs (owner + volunteers, written consent) | real chat-style Sing -> Khmer | ours: CC0 or CC BY 4.0 (decision 6) | none | 3-10k pairs (goal) |
| Our romanizer (new code) | Khmer -> Sing spellings: rules + chat noise | Apache-2.0 (ours) | none | - |
| Google `language-resources` Khmer lexicon | Khmer words + phonemic transcription (romanizer input) | CC BY 4.0, in the file header [S14] | credit in card + `NOTICE` | 69,415 entries |
| GeoNames, Cambodia extract `KH.zip` | place names | CC BY 4.0 [S15] | credit | 0.8 MB zip |
| ALT Parallel Corpus (NICT download, Khmer side) | Khmer news sentences, translated from English Wikinews (CC BY 2.5) | CC BY 4.0 [S16] | credit NICT + Wikinews | 20,106 sentences |
| Tatoeba sentence exports (tatoeba.org) | short everyday sentences | CC BY 2.0 FR; part CC0 1.0 [S17] | credit | small; count in V2-1 |
| Chhunneng/khmer-text-transliteration | romanized spelling variants | MIT [S18] | keep the MIT notice | 1.7 MB repo |
| Khmer Wikipedia | Khmer text | CC BY-SA 4.0 + GFDL [S9] | ShareAlike ⚖️ L2: conservative = model under CC BY-SA [S7] | 13,099 articles [S19] |
| Wiktionary (kaikki.org) | Khmer words | CC BY-SA 4.0 [S10] | as Wikipedia | ~9k words |

**Mixed: Akkhara-Sing-Khmer (only after L2, L3, L9, and only the parts they clear)**

| Source | Contents | Licence | Consequence | Size |
|---|---|---|---|---|
| `muyleanging/Akkhara-Sing-Khmer` | pairs from text derived from Khmer Wikipedia (CC BY-SA 4.0), MADLAD-400 (ODC-BY 1.0) and CC-100 (Common Crawl terms of use); made with AI tools; also `real_posts`, `real_chat`, `lexicon_manual`, `lexicon_generated` parts | CC BY-SA 4.0, gated; "you must credit Ing Muyleang and cite the dataset" [S5] | ShareAlike ⚖️ L2; web-crawl parts ⚖️ L3; AI-generated parts: decision 5; credit + citation in card and `NOTICE` | 100k-1M rows (card) |

**Tier B: web crawls (the database is licensed, the text in it is not) ⚖️ L3**

| Source | Licence | Consequence | Size |
|---|---|---|---|
| MADLAD-400, `km` | card metadata `odc-by`, License section `CC-BY-4.0` [S11]; ODC-BY does not cover the contents (§2.4) [S8] | e.g. §4.3 notice "Contains information from MADLAD-400, made available under the ODC Attribution License" | ~5M sentences (card table) |
| FineWeb-2, `khm_Khmr` | ODC-By 1.0 + Common Crawl Terms of Use [S12] | §4.3 notice | 2.3 GB parquet (train) |

**Not used now**

| Source | Why |
|---|---|
| CC-100 `km`, HPLT v2, OSCAR | web text with no licence for the text itself. CC-100: "No claims of intellectual property are made on the work of preparation of the corpus" [S13]; HPLT: CC0 for the packaging, "We do not own any of the text" [S21]; OSCAR card `cc0-1.0`, gated [S22]. Same position as Tier B: only if L3 clears web text |
| ALT Khmer treebank (`km-nova`) and HF `mutiyama/alt` `alt-km` config | the treebank is CC BY-NC-SA 4.0 (non-commercial) [S16]; the HF card shows one blanket `cc-by-4.0` for all configs |
| `Helsinki-NLP/tatoeba_mt` | a test benchmark (dev/test splits only), gated; use the tatoeba.org exports instead |
| FLORES+ (CC BY-SA 4.0) [S23] | a test set; keep it out of training, use it as extra eval if wanted |
| Khmer datasets on HF with no licence in their card | rule 6 |
| Printed dictionaries without an open licence | copyright |
| `spellings.tsv` | origin unknown (L7) |
| akkhara-mini outputs (distillation) | L6 |
| LLM-generated pairs | only if decision 5 says yes |

**Building pairs** (scripts in `tools/model/data/`, deterministic, seeded):

1. Khmer text -> clean (Khmer, allowed Latin, digits), cut into 2-12-word pieces (words split by dictionary longest match with the Google lexicon). Strings compared exactly, as in `eval.py`.
2. Each word -> Sing spellings: (i) chat spellings from our list and Chhunneng; (ii) the romanizer on the lexicon's phonemes; (iii) chat noise: dropped vowels (`knhom` -> `knh`), short forms (`nh`, `b`, `o`), glued words, English words kept, digits.
3. 2-4 spellings per sentence -> pairs. Every row keeps `source` and `licence`, so a source can be dropped and the set rebuilt.
4. Real pairs from volunteers: own form, consent, licence. Mostly for eval and the last fine-tune.
5. Dedupe; drop pairs whose Khmer matches a `docs/eval/` row or shares a long n-gram with one.
6. Split train / val / test by source document; manifest with URL, version or date, SHA-256, licence, row counts.

Size: akkhara-mini used 398k pairs [S3]. Plan: 400k-1M synthetic + 3-10k real, ~100-300 MB JSONL. **Not in git**: scripts and the manifest are.

## 6. Training and export pipeline

```
tools/model/
  requirements-train.txt  pinned torch, transformers, datasets, tokenizers, optimum, onnx (apart from the eval pins)
  data/
    sources.yaml          every source: URL, version or date, licence, SHA-256
    fetch.py              download into models/data/raw/ (gitignored)
    romanize.py           Khmer -> Sing spellings (rules + noise), unit-tested
    build_pairs.py        sources -> pairs.jsonl, source + licence per row, seeded
    split.py              train / val / test + eval hold-out check
  train.py                T5 from a config (b) or from akkhara-mini at a pinned commit (a); char vocab built from our data
  runs/<id>.yaml          one file per run: config, data manifest hash, seed, git commit
  export.py               (from W2) ONNX with past + int8 dynamic quantisation + parity
  eval.py, bench.py       unchanged: the referee
```

**Compute estimate** (V2-2 measures it with a 1-epoch run first):

| Item | Estimate |
|---|---|
| Tokens per pair | ~65 code points (Sing ~35 + Khmer ~30) |
| One epoch, 400k pairs | ~26M tokens; 6 x 17.8M params x 26M ≈ 3 x 10^15 FLOPs |
| Full run (~30 epochs) | ≈ 10^17 FLOPs |
| Apple M-series laptop (MPS, ~1-3 TFLOP/s effective) | ~10-30 h per run (overnight) |
| One rented GPU (~10-30 TFLOP/s effective at this small size) | ~1-3 h per run; at ~$1-3/h, under $10 per run and under $100 for a 10-run sweep |
| Data build, eval, export | CPU; minutes to hours |

"6 x parameters x tokens" is the usual rule of thumb; small models use a GPU poorly, so the ranges are wide. A rented GPU gets only licensed text and volunteer pairs whose consent covers it (decision 6); no user text exists in this pipeline.

**Reproducibility**

- Python 3.13 like `tools/model`; every package pinned, transitive ones too (same style as `requirements.txt`).
- Seeds for Python, NumPy, PyTorch (`transformers.set_seed`); deterministic algorithms where available; seeded shuffles.
- SHA-256 for every raw file and for the built pairs; each run file records the manifest hash and the git commit.
- Option (a): akkhara-mini pinned by commit, like `scripts/get_model.sh`.
- Output per run: model, `eval.json`, bench JSON, run file. The HF commit message names our git commit.
- GPU kernels are not bit-exact across machines: "reproduced" = same top-1 on the eval set (as in the W1 KleidiAI note in `docs/PLAN.md`).

## 7. Publishing on Hugging Face

| Item | Plan |
|---|---|
| Repo | `<hf-account>/khmerophon-mini` (model); optional `<hf-account>/khmerophon-sing-khmer` (pairs). No "Akkhara" in names [S1 §6] |
| Files | `model.safetensors`, `config.json`, `generation_config.json`, `tokenizer.json`, `tokenizer_config.json`; `onnx/` encoder + decoder with past, fp32 and int8; our `abbreviations.tsv`; `LICENSE`; `NOTICE`; `eval/results.json` |
| Card metadata | `license`, `language: [km, en]`, `pipeline_tag`, `tags`, `datasets`. Option (a) only: `base_model: muyleanging/Akkhara-Mini-Khmer-ONNX` + `base_model_relation: finetune`, which shows the lineage on the Hub [S20] |
| Card text | what it does; how to use it (transformers + ONNX); **lineage**: (a) "fine-tuned from akkhara-mini by Ing Muyleang", (b) "trained from scratch on the data below; same size class as akkhara-mini by Ing Muyleang, which inspired it; no weights or training data from it; our eval tools are ports of the Akkhara Keyboard code"; data table with licences and notices; eval table vs akkhara-mini on the same eval set, settings and machine; limits; privacy (no user data); licence; citation |
| Eval results | `eval/results.json` from `eval.py --json`; the card's table is generated from it |
| Versioning | semver tags on the HF repo (`v2.0.0`, ...) + changelog in the card; apps pin the commit + SHA-256, like `scripts/get_model.sh`; `new_version` metadata if a later model moves to a new repo [S20] |
| Tokens | write token on the owner's machine or as a GitHub Actions secret only; before V2-5, CI reads the private HF repo with a read token stored as an Actions secret; never in the repo, no model files in workflow artifacts (rule 7) |
| Order | private repo -> reviewer, lawyer (for the option's L-items), owner OK -> public |
| Optional tool | `khmerophon-engine`: the web engine as an npm package (ONNX Runtime Web) and/or a Python package (beam search, chunking, abbreviations), Apache-2.0. Without (c) it keeps the Akkhara `NOTICE`: fine, just honest |

**Licence for the model**

| Licence | Pick it when | Consequence |
|---|---|---|
| Apache-2.0 (lead's default) | (b) trained on Tier A data without ShareAlike (+ Tier B if L3 allows) | permissive, patent grant, same as the app; others keep our `NOTICE` |
| CC BY-SA 4.0 | training used CC BY-SA text (Wikipedia, Wiktionary, Akkhara dataset), conservative reading [S7] | changed versions must stay CC BY-SA; check L8 before bundling in the APK |
| Apache-2.0 with akkhara-mini credit | (a) | the akkhara-mini part stays Apache-2.0 with its credit; our changes may carry other terms [S1 §4]. akkhara-mini's own CC BY-SA and web-crawl data come along, so L2 and L3 may push this to CC BY-SA too ⚖️ |

## 8. Phases (after the decision point) and owner decisions

| Phase | Work | Agents | Gate (reviewer PASS + numbers) |
|---|---|---|---|
| V2-0 Decide | owner decisions below; rule edits (section 3); lawyer answers to the data questions (L2, L3, L7, L9, L10); `--by-note` in `eval.py` | lead, owner, `model-export` | W0 real eval (100+ rows) and real baseline row exist; decisions recorded in `docs/PLAN.md`; lawyer answers recorded for the data questions the chosen sources need |
| V2-1 Data | `ATTRIBUTION.md` rows first; fetch, romanize, build, split | `model-export`, `reviewer` | a licence row for every source; 0 eval rows in training; manifest hashes |
| V2-2 Reproduce | 1-epoch timing, then a full run at akkhara-mini's size; a `BENCHMARKS.md` row | `model-export` | real-chat top-1 and top-5 within 2 points of akkhara-mini (same machine, KleidiAI off) -> go on; else stop and report |
| V2-3 Enhance | E2-E8, one per run, a `BENCHMARKS.md` row each | `model-export` | its own metric higher; overall top-1 / top-5 not lower (rule 5) |
| V2-4 Export + A/B | ONNX with past + int8; web A/B vs akkhara-mini, local and CI only (not deployed before V2-5) | `model-export`, `web-ui` | int8 vs fp32 top-1 parity ≥ 99%; web + desktop bench rows; accuracy ≥ akkhara-mini |
| V2-5 Publish | lawyer answers to the publishing questions (L1, L4-L6, L8); HF private -> public; card; licence; then (owner's call) our model on the public site and in the app | `release`, `reviewer` | lawyer OK; owner OK |
| V2-6 Clean-room (option c only) | spec written from behaviour (`SPEC.md`, tests, eval files); a fresh session that never opens `android/` or the ports implements the web engine; provenance log | `web-ui` (fresh session) | same top-1 / top-5 as the old engine on the eval files and `web/parity/stress.tsv` |
| V2-7 Credits | apply section 3 for the chosen option: `NOTICE`, `ATTRIBUTION.md`, About page | `release`, `reviewer` | reviewer checks every row of section 3 |

v2 replaces akkhara-mini for users only if it is at least as good on top-1 and top-5 (rule 5), unless the owner approves otherwise.

**Owner decisions** (lead's default in brackets)

1. Option: (a), (b) or (b) + (c). Note: (a) brings akkhara-mini's CC BY-SA and web-crawl training data with it (L2, L3), so decision 3's default cannot hold under (a). [(b) now; (c) for the web later, if a fully independent playground matters]
2. Allow training in v2: change rule 4 as in section 3. [yes, after the decision point]
3. CC BY-SA text for training (Wikipedia, Wiktionary, Akkhara dataset)? Yes means the model is CC BY-SA 4.0 (conservative). [not in the first model; keep Apache-2.0]
4. Web-crawl text (MADLAD-400, FineWeb-2)? [only after the lawyer answers L3]
5. LLM-generated or LLM-checked pairs? [no; a native speaker spot-checks instead]
6. Real pairs: who writes them, consent, licence. Consent must cover training on a rented GPU and public release, since the eval TSVs are deployed with the site (`.github/workflows/pages.yml:133`). [owner + friends, one-line written consent, CC0]
7. Compute and budget. [Mac for the 1-epoch timing; up to $100 of rented GPU for the sweep]
8. Hugging Face account and repo names. [owner's account, `khmerophon-mini`]
9. Credit in the UI after v2: one line on the About page, or the licences screen only. [About line]
10. Tell Ing Muyleang before publishing (courtesy); ask for dataset access only if (a) or decision 3 uses his dataset. [yes]
11. Lawyer consults: data questions in V2-0, publishing questions before V2-5. [yes]
12. Publish our pairs as a dataset too? Its licence is chosen with the lawyer; Tier B text may not be ours to redistribute ⚖️. [yes, Tier A sources only]
13. v1 finding (section 2): add a licences page and screen with `LICENSE`, `NOTICE` and the third-party notices (ONNX Runtime, coroutines, Lucide, fonts, dictionary) to the site and the APK. Take ONNX Runtime's MIT text and its third-party notices from the ONNX Runtime release itself, not from `node_modules` (the npm package may carry only a licence field; check what the shipped wasm and AAR need). [yes, as a `web-ui` / `release` task, not v2]

## Sources

- [S1] Apache License 2.0: `LICENSE` in this repo (§1, §4, §6); https://www.apache.org/licenses/LICENSE-2.0
- [S2] Akkhara Keyboard: https://github.com/MuyleangIng/akkhara-keyboard (GitHub licence Apache-2.0; `LICENSE` and `NOTICE` identical to ours at `aa2476c`)
- [S3] akkhara-mini model card at the pinned commit: https://huggingface.co/muyleanging/Akkhara-Mini-Khmer-ONNX/blob/0670120da6f63c4dcf8a3a1b77aa1dde93b980bc/README.md
- [S4] akkhara-mini files at the pinned commit (`config.json`, `tokenizer.json`, `tokenizer_config.json`, `onnx/`): https://huggingface.co/muyleanging/Akkhara-Mini-Khmer-ONNX/tree/0670120da6f63c4dcf8a3a1b77aa1dde93b980bc
- [S5] Akkhara-Sing-Khmer dataset: https://huggingface.co/datasets/muyleanging/Akkhara-Sing-Khmer; metadata (`license: cc-by-sa-4.0`, `gated: manual`, configs) from https://huggingface.co/api/datasets/muyleanging/Akkhara-Sing-Khmer; contents, credit and citation duty from the open preview card: https://huggingface.co/datasets/muyleanging/Akkhara-Sing-Khmer-Preview/blob/4e5b47505e60a22476c352050fb5b0260c1eb821/README.md
- [S6] CC BY-SA 4.0 legal code (§3(a), §3(b)): https://creativecommons.org/licenses/by-sa/4.0/legalcode.en
- [S7] Creative Commons, "Using CC-licensed Works for AI Training" (2025): https://creativecommons.org/using-cc-licensed-works-for-ai-training/
- [S8] ODC Attribution License 1.0 (§2.4 contents not covered, §4.3 notice for Produced Works): https://opendatacommons.org/licenses/by/1-0/
- [S9] Wikimedia Terms of Use (text under CC BY-SA 4.0 and GFDL): https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use
- [S10] Wiktionary Khmer entries via kaikki.org: https://kaikki.org/dictionary/Khmer/; licence as stated in `android/app/src/main/assets/dict/NOTICE.txt`
- [S11] MADLAD-400 (metadata `license: odc-by`; License section "CC-BY-4.0"; `km` row): https://huggingface.co/datasets/allenai/MADLAD-400
- [S12] FineWeb-2 (ODC-By 1.0 + Common Crawl Terms of Use): https://huggingface.co/datasets/HuggingFaceFW/fineweb-2, https://commoncrawl.org/terms-of-use
- [S13] CC-100: https://data.statmt.org/cc-100/
- [S14] Google `language-resources`, Khmer lexicon (CC BY 4.0 header): https://github.com/google/language-resources/blob/a90601024f07ab7e96c911243324e0adeb16da96/km/data/lexicon.tsv
- [S15] GeoNames dump readme (CC BY 4.0): https://download.geonames.org/export/dump/readme.txt
- [S16] ALT (NICT): https://www2.nict.go.jp/astrec-att/member/mutiyama/ALT/ (Parallel Corpus CC BY 4.0, 20,106 sentences from English Wikinews under CC BY 2.5; Khmer treebank `km-nova` CC BY-NC-SA 4.0); HF copy with one blanket card: https://huggingface.co/datasets/mutiyama/alt
- [S17] Tatoeba downloads (CC BY 2.0 FR; part CC0 1.0): https://tatoeba.org/en/downloads
- [S18] Chhunneng/khmer-text-transliteration (MIT): https://github.com/Chhunneng/khmer-text-transliteration
- [S19] Khmer Wikipedia statistics (13,099 articles on 2026-12-01): https://km.wikipedia.org/w/api.php?action=query&meta=siteinfo&siprop=statistics&format=json
- [S20] Hugging Face model cards (`base_model`, `base_model_relation`, `new_version`): https://huggingface.co/docs/hub/model-cards; licence ids: https://huggingface.co/docs/hub/repositories-licenses
- [S21] HPLT v2 terms (CC0 packaging, text not owned): https://hplt-project.org/datasets/v2.0
- [S22] OSCAR 23.01 (`cc0-1.0`, gated): https://huggingface.co/datasets/oscar-corpus/OSCAR-2301
- [S23] FLORES+ (`cc-by-sa-4.0`): https://huggingface.co/datasets/openlanguagedata/flores_plus
- [S24] SIL Open Font License 1.1: texts in `web/public/fonts/licenses/` and `brand/icons/fonts/`
- [S25] ISC (Lucide) and MIT (Feather): header of `web/src/ui/icons.ts`
- [S26] Package licences: onnxruntime-web 1.31.1 (MIT) https://registry.npmjs.org/onnxruntime-web/1.31.1; onnxruntime-android 1.20.0 (MIT) https://repo1.maven.org/maven2/com/microsoft/onnxruntime/onnxruntime-android/1.20.0/onnxruntime-android-1.20.0.pom; kotlinx-coroutines-android 1.9.0 (Apache-2.0) https://repo1.maven.org/maven2/org/jetbrains/kotlinx/kotlinx-coroutines-android/1.9.0/kotlinx-coroutines-android-1.9.0.pom

## V2 progress

2026-12-03, sub session `v2-model` (branch `claude/v2-model-bacf8e`). Owner's choice: option (b), training allowed, data "open lexicons + our pairs", eval data "me + a collector page".

| Phase | State | Where |
|---|---|---|
| V2-0 | `eval.py --by-note` (categories `names`, `numbers`, `mixed`, `abbrev`, `long`, `glued`, `chat`; output unchanged without the flag); one scoreboard for every model | `bash tools/model/run_scoreboard.sh` -> `docs/eval/SCOREBOARD.md` |
| V2-1 | licensed data, our romanizer, 438k pairs (since 2026-12-03 without Chhunneng's spellings and chat variants, on hold until V8: they came in or were changed in an undocumented bulk commit), reproducible (byte-identical rebuilds), 0 eval rows inside | `bash tools/model/run_data.sh`, `tools/model/data/`, manifest `tools/model/data/MANIFEST.json`, rows in `docs/ATTRIBUTION.md` |
| V2-2 (first half) | training script; pilot (1 epoch on 60k pairs, a timing run, not a usable model: about 0%, e.g. 0/3 chat, 4/800 dictionary, 1/300 test split) exported with KV + int8 and on the scoreboard; overfit check (1,000 pairs learned, then exported): the app's engine gives back 74/100 of them, PyTorch 73/100, the same output on 88/100 rows (72 right on both), so trainer and engine agree | `tools/model/train/`, `docs/model-io-v2.md`, `docs/BENCHMARKS.md` |
| V2-2 (second half) | 3-epoch Mac run done (V7 first step, 2026-12-05): val top-1 0.6% -> 28.6%, CER 88% -> 20% over the run, 12.2k tokens/s, 1 h 29 min; still far below akkhara-mini on the dictionary sample (10% vs 33% top-1). **Full 30-epoch run done** (2026-12-05, owner's go; rented RTX 4090, `tools/model/gpu/`): 1.7 h at 105k tokens/s, about $2; val top-1 42% (CER 10%), flat from epoch 20; dictionary sample 13% top-1 / 24% top-5 (akkhara-mini 33% / 50%), our test split 46% / 68% (akkhara-mini 21% / 30%), real_chat 1/3 top-1, 3/3 top-5 (akkhara-mini 3/3). Not as good as akkhara-mini on real rows or the dictionary: the shipped weights stay akkhara-mini | `docs/eval/SCOREBOARD.md`, `docs/BENCHMARKS.md` |
| Fine-tune of akkhara-mini (owner 2026-12-05, eval only) | 1 epoch of our pairs on akkhara-mini's weights, rented RTX 4090, 3.7 min training, about $0.25 (`configs/finetune-gpu.json`, `train/score_ft.sh`). **Worse on the owner's 193 real chat rows**: top-1 87.0% -> 72.0% (short forms 82.5% -> 65.0%), dictionary sample 270 -> 201; better only on our own test split (64 -> 153). Not shipped; akkhara-mini stays. Our synthetic pairs do not teach real chat typing | `docs/BENCHMARKS.md` (2026-12-05, 960c666) |
| Retrain with Akkhara-Sing-Khmer parts (owner 2026-12-08: "Yes, accept CC BY-SA"; a v2 trained with it is CC BY-SA 4.0 and credits Ing Muyleang) | Data build done: Akkhara's rule-based spelling table (16,274 words) and chat forms (2,039 words) in our romanizer, its words as word rows, and 7,565 of the author's 44,536 own pairs: the other 36,971 wrap Wikipedia / web text (19,570) or AI chat text (2,793), carry a sentence of unknown origin (2,480) or use AI-suggested spellings (12,128). Vocabulary 156 -> 177 (khan ។, Khmer signs, ASCII punctuation); the leak check also covers the owner's 193 rows and the Akkhara eval sets. 414,041 train pairs, reproducible. Mac overfit check passed (engine = PyTorch on 93/100 rows, engine top-1 65/100). **30-epoch run `akk-gpu` done** (2026-12-10, rented RTX 4090): 1.2 h at 142k tokens/s, pod about 1.6-1.9 h, about $1.45-1.70; val top-1 45.8% (CER 9.4%). Much better than `full-gpu` on real chat (owner's 193 rows top-1 / top-5 118 / 149 vs 101 / 131; Akkhara real_chat 9 / 12 vs 0 / 2; dictionary 206 / 344 vs 103 / 189) but still far below akkhara-mini (168 / 181; 26 / 29; 267 / 405); ahead only on our own synthetic test split (130 / 199 vs 74 / 117), which favours v2. Not shipped (rules 4, 5). A hybrid list (#1 akkhara-mini, #2 v2; `tools/model/hybrid.py`, eval only) keeps akkhara-mini's top-1 and top-5 on real chat and adds nothing there (owner top-2 173 vs 175) | `tools/model/data/akkhara.py`, `bash tools/model/run_data.sh`, `docs/ATTRIBUTION.md` (v2 training data), `docs/BENCHMARKS.md` (2026-12-10) |

Full-run estimate (decision 7), 30 epochs on all 420,859 train pairs = about 644M real tokens (845M with padding, 9.0 x 10^16 FLOPs):

| Where | Speed | Time per full run | Cost |
|---|---|---|---|
| This Mac (Apple M4, 16 GB, MPS, fp32), measured | 7.4k tokens/s (pilot, machine shared) to ~13k (idle, fixed-shape probe) | 14-25 h (1-2 nights), GPU and 3-7 GB memory busy | $0 |
| Rented GPU, estimated from FLOPs (not measured): L4 / A10G class, bf16 | 10-20 TFLOP/s effective (a model this small may use a GPU worse) | 1.3-2.5 h | ~$1-3 |
| Rented GPU, estimated: A100 class, bf16 | 30-60 TFLOP/s effective | 0.5-1 h (+ setup) | ~$1-3 |
| **Rented RTX 4090 (RunPod), bf16, measured 2026-12-05** | 105k tokens/s | 1.7 h (+ about 20 min setup and timing) | about $2 at $0.90/h |

A rented GPU needs one more step first: hash-pinned CUDA torch wheels (`requirements-export.txt` pins the CPU wheel on Linux). It would get only the licensed public data above (no user text exists in this pipeline).

Data: Google lexicon, GeoNames, ALT Khmer, Tatoeba Khmer, Chhunneng (word list only); since 2026-12-08 the Akkhara-Sing-Khmer parts above (CC BY-SA 4.0); our own pairs: none marked for training yet. Not used: Wikipedia / Wiktionary, web crawls (also not the Akkhara pairs built from them), AI-written or AI-suggested Akkhara rows, `spellings.tsv`, any model output, anything users type.

Open for the owner: decision 7 (compute); keep or drop ALT, Tatoeba and Chhunneng (added by the coordinator, each removable; Chhunneng's spellings are on hold, V8); a native speaker's look at `tools/model/data/chat_forms.tsv` and a sample of pairs (our romanizer's spellings are synthetic: akkhara-mini gets only 21% top-1 (62/300) on our test split, so its spellings and ours differ, and only real rows can say which is closer to how people type).
