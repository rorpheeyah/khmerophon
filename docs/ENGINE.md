# Engine contract (web)

Status: **2026-12-02. The owner answered all six questions of §8 (lead's defaults) the same day.** Step 2 (E2, the new engine in `web/src/engine2/`) and step 3 (E3, the port deleted) are merged into main; the typing loop's rewrite (E3b) has its own contract, `docs/TYPING.md`.

The web engine turns Sing Khmer into Khmer script with **akkhara-mini** by **Ing Muyleang** (18M char-level T5, int8 ONNX, Apache-2.0, `muyleanging/Akkhara-Mini-Khmer-ONNX` @ `0670120`). The new engine still runs his model; the credit in `NOTICE`, `docs/ATTRIBUTION.md` and the page stays (hard rule 3).

Owner decision 2026-12-02: rewrite the engine as our own code, "the same or mirror but better". This file says **what** the engine does, never how today's code does it. **Same** is proven by the golden fixture (§6), **better** by `docs/BENCHMARKS.md` rows (§4).

How to read the rule tables:

| Column | Meaning |
|---|---|
| Rule | What the engine must do. Behaviour only. |
| Example | Input -> output. Values marked (fixture) are in `web/test/engine-golden.json`. |
| Learned from | `file:line` at `5250993` (before E3; the port files were deleted in E3, see git history). For the reviewer only: the implementer must **not** open these files (§7). Paths are under `web/src/` unless shown. |
| Parity | **Keep** = must stay exactly; the fixture checks it. **Keep (quirk)** = odd, but kept for parity; a later change needs a measurement and the owner's yes (hard rule 5). **Improve** = the new engine changes how, never what (no output change). **May improve** = a later, measured change (method given). |

---

## 1. Scope

### 1.1 Files

| File (`web/src/engine/`) | Today | After the rewrite |
|---|---|---|
| `tokenizer.ts`, `model.ts`, `live.ts`, `ime.ts`, `kt.ts` | Credited port of upstream Kotlin (`MiniModel.kt`, `LiveEngine.kt`, `AkkharaIME.kt`) | **Replaced** by the new engine (`web/src/engine2/`), deleted in E3 (2026-12-02) |
| `worker.ts` | Our own: the port's worker | Deleted in E3 (2026-12-02); `web/src/engine2/engine2-worker.ts` speaks the same protocol |
| `client.ts`, `protocol.ts`, `settings.ts`, `bench.ts`, `stats.ts`, `evalrun.ts`, `fake.ts`, `ort.ts`, `paths.ts`, `index.ts` | Our own glue | **Stay.** Only their imports from the five files above are re-pointed to the new engine (E3). |
| `session.ts`, `web/src/ui/composer.ts` | Credited ports of `AkkharaIME.kt`'s typing loop, **not** our own glue | Kept until E3b, which rewrites them as our own code from `docs/TYPING.md` (owner 2026-12-02) |
| `web/src/ui/*`, `web/src/parity.ts` | Page | Stay; the UI keeps using the worker protocol (§1.2) and `PUNCT` / `isBlank` / `segments` / `decodeUtf8` (§1.5). |

### 1.2 Worker protocol (the door the page uses)

Messages to the worker (`protocol.ts:43-51`):

| Message | Fields | What happens | Sent by |
|---|---|---|---|
| `load` | `modelUrl`, `settings`, `runtime` | Fetch the four model files (and ONNX Runtime's `.wasm` when `runtime`), build both sessions, start a typing session, warm up with `WARMUP_TEXT`; posts `progress` then `loaded` or `loadFailed`. A second `load` while loading or loaded is ignored. (`worker.ts:65-88`) | `client.ts:204-217` |
| `settings` | partial `EngineSettings` | Ends the old session, starts a new engine with an **empty cache**, replies `settings` with the full settings. Ignored before a model is loaded. (`worker.ts:218-223`) | `client.ts:248-250` |
| `update` | `text` | The Latin buffer changed: blank -> `idle`; else `quick` as soon as the queue reaches it, then a timer of `top5DelayMs` starts (after the #1 is posted) and `top5` follows; never `top5` with `greedyOnly`. Ignored without a session. (`session.ts:91-110`, `worker.ts:224-226`) | `client.ts:253-255`, `ui/composer.ts:226-230` |
| `commit` | — | A candidate was inserted, or (TYPING R-19, 2026-12-09) the Latin was deleted to empty: clear the buffer, stop its pending work, and (new, decision 4) empty the engine's caches of typed text (C-4, K-1). Ignored without a session. (`session.ts:136-142`, `worker.ts:227-229`; the cache clear: `engine2-worker.ts:205-208`) | `client.ts:258-260`, `ui/composer.ts:160`, `:194`, `:242`, `:284` |
| `commitBest` | `req` | #1 on screen for this exact buffer, else `quick(buffer)` queued behind running work (no cancel); replies `committed`; `''` when no session; on an error `committed ''` and then `error`. Like `commit`, it empties the engine's caches of typed text (decision 4, S-6). (`session.ts:148-158`, `worker.ts:230-238`; the cache clear after the #1 is known: `engine2-worker.ts:209-220`) | `client.ts:263-269`, `ui/composer.ts:263-273` |
| `forget` | — | The page was hidden: empty the engine's caches of typed text (C-4, K-1) and keep nothing new in them until the next `update`; the buffer and the work in the queue stay. No reply. New in E2 (decision 4, S-6); the port ignores it. (`protocol.ts:49-50`, `engine2-worker.ts:221-223`, `:201-202`) | `client.ts:97-99`, `:105` (`visibilitychange` to `hidden`, `FORGET_WHEN_HIDDEN` in `settings.ts:36-42`) |
| `call` | `req`, `{op, args}` | One of the ops in §1.3; replies `result` or `failed`. A call waits for a load that is running; with no load asked for or a failed one it fails. (`worker.ts:91-95`, `:186-210`, `:239-244`) | `client.ts:275-281`, `parity.ts:175`, `:221`, `:236-239` |

Messages from the worker (`protocol.ts:61-73`):

| Message | Fields | Meaning |
|---|---|---|
| `progress` | `download {loaded, total \| null}` · `build {part}` · `warmup` | Load stages; bytes at most every 50 ms (`worker.ts:54-63`, `protocol.ts:8`, `model.ts:43-45`) |
| `loaded` | `info {loadTimes, warmupMs, abbreviations, ortVersion, settings}` | Model ready (`protocol.ts:53-59`, `worker.ts:75-79`) |
| `loadFailed` | `message` | Load failed; a new `load` may try again (`worker.ts:82-87`) |
| `settings` | full `EngineSettings` | New session in use |
| `quick` | `id, text, first, ms` | #1 for `text` (`session.ts:105`) |
| `top5` | `id, text, items, ms` | Top-k for `text`, only if non-empty and still current; never with `greedyOnly` (`session.ts:106-108`, `:121-125`) |
| `idle` | — | Buffer is blank: clear suggestions (`session.ts:95`) |
| `committed` | `req, best` | Answer to `commitBest` |
| `callProgress` | `req, text` | Progress words for a long call ("Typing row 3 of 45") |
| `result` / `failed` | `req, value` / `req, message` | Answer to `call` |
| `error` | `message` | Session error (never contains typed text, §5) |

### 1.3 Call ops (`protocol.ts:29-39`, `worker.ts:186-210`)

| Op | Args -> result | Engine behaviour it needs |
|---|---|---|
| `eval` | `{realChat, context, settings?, bench?, fake?}` -> `{doc, bench, load}` | Each TSV row typed on a **fresh** engine with the IME rules (§2.12 `typeRow`), eval.json shape (`evalrun.ts:109-134`, `:183-221`); `fake` = the fake model of `fake.ts` instead of ONNX (`worker.ts:136-154`) |
| `direct` | `{text, settings?}` -> `string[]` | A fresh engine's `candidates(text)` (`worker.ts:189-193`) |
| `topK` | `{text, k, beams}` -> `[text, score][]` | Model-level beam search, no chunking, no abbreviations (§2.7) |
| `greedy` | `{text}` -> `string` | Model-level greedy (§2.6) |
| `encode` | `{text}` -> `number[]` | Tokenizer ids incl. the final `</s>` (§2.3) |
| `logProbsAfter` | `{text, prefixes}` -> `number[][]` | Log-probabilities of the next token after each prefix (PAD first; all prefixes the same length) (`model.ts:335-337`) |
| `cacheInfo` | `{}` -> `{chunks, sources}` or `null` | Sizes of the typing session's caches of typed text, numbers only (S-5, S-6); the new engine answers, the port answers `null`. Added in E2 for the e2e cache checks (`protocol.ts:37-38`, `engine2-worker.ts:185`, `worker.ts:208`, `ui/app.ts:76`) |

### 1.4 Settings (`settings.ts:1-27`)

| Setting | Default | Panel range | Meaning | Learned from |
|---|---|---|---|---|
| `beams` | 5 | 1-10 | Beam width of top-k | `settings.ts:3-4,19`, `playground/index.html:128` |
| `k` | 5 | not in panel | Candidates returned | `settings.ts:5-6,20` |
| `chunkWords` | 6 | 1-12 | Words per chunk | `settings.ts:7-8,21`, `playground/index.html:136` |
| `greedyOnly` | false | switch | No beam search anywhere: #1 greedy, candidate list = that one result, finished chunks greedy too | `settings.ts:9-13,22`, `playground/index.html:151`, `live.ts:133-136`, `session.ts:106` |
| `top5DelayMs` | 200 (the engine's; the page uses 0 with the KV model, the site's default: `KV_TOP5_DELAY_MS`) | 0-1000, step 50 | Typing pause before the top-k runs (session glue) | `settings.ts:14-15,23`, `playground/index.html:145`, `session.ts:107` |
| `WARMUP_TEXT` | `nh jg tv sala rean` | — | One `quick()` after load, not timed per key | `settings.ts:27`, `worker.ts:72-74` |
| `englishWords` | `first` | `first` / `extra` / `off` | The owner's English chat words (§2.16, WL-5): the Khmer in #1, or right after #1, or not used. Ours: no upstream counterpart | path A; default `first` = owner's pick, 2026-12-10, "(a) Khmer #1" (he accepted the Akkhara test-set drop, `docs/BENCHMARKS.md`) |
| `preferred` | true | switch | The owner's preferred readings (§2.16, WL-7) put first when offered. Ours: no upstream counterpart | path A, 2026-12-10 |

| Rule | Learned from | Parity |
|---|---|---|
| ST-1. `beams`, `k`, `chunkWords` below 1 -> the engine refuses to start (error). | `live.ts:96-101` | Keep |
| ST-2. New settings = new engine = empty chunk cache. | `worker.ts:43-44`, `:218-222` | Keep |
| ST-3. Settings arrive partial (`load`, `settings`, `direct`, `eval`); a missing field takes the **default** of this table, not the value in use before. | `live.ts:97`; `evalrun.ts:190`; `bench.ts:36` | Keep |

### 1.5 What the glue imports from the engine today

The new engine must offer the same capabilities (names may change; the glue's imports are re-pointed).

| Capability | Used by | Today in |
|---|---|---|
| `PUNCT` (the five commit marks) | `ui/composer.ts:23`, `bench.ts:10`, `evalrun.ts:6` | `ime.ts:16` |
| `isBlank` (Kotlin blank, §2.1) | `ui/composer.ts:24`, `bench.ts:11`, `session.ts:12` | `kt.ts:28-31` |
| `decodeUtf8` (UTF-8, BOM kept, bad bytes -> U+FFFD) | `worker.ts:14`, `parity.ts:20` | `kt.ts:65-67` |
| `segments(text)` (§2.12) | `parity.ts:19`, `:208` | `ime.ts:25-44` |
| `typeRow(engine, text)` + `SegmentResult` | `evalrun.ts:6`, `:120` | `ime.ts:46-99` |
| Live engine: `new(model, settings)`, `quick(text, cancelled?)`, `candidates(text, cancelled?)`, `settings` | `worker.ts:44`, `:192`; `session.ts:100`, `:120`; `evalrun.ts:115`; `bench.ts:39`, `:57` | `live.ts:89-184` |
| Model: `load(url, onProgress, {runtime})`, `fromSessions(enc, dec, tokenizer, abbreviations)`, `fork()` (own `decoderStats`), `greedy`, `topK`, `logProbsAfter`, `tokenizer.encode`, `tokenizer.vocab`, `abbreviations.size`, `loadTimes`, `ortVersion`, `decoderStats` (calls and ms per batch size) | `worker.ts:69`, `:142-147`, `:166`, `:196-206`; `bench.ts:43`, `:91`; `evalrun.ts:210`, `:219` | `model.ts:182-406` |
| File names `encoder.int8.onnx`, `decoder.int8.onnx`, `tokenizer.json`, `abbreviations.tsv` | `worker.ts:16`, `:123` | `model.ts:23-26` |
| Types `LoadTimes`, `ModelLoadProgress`, `Cancelled`, `SessionLike`, `TensorLike` | `protocol.ts:4`, `session.ts:14`, `fake.ts:16`, `parity.ts:21` | `model.ts:18`, `:28-45`, `:56-64` |
| Public re-exports: `LiveEngine`, `join`, `withAbbreviations`, `MiniModel`, `fetchModelFiles`, `ModelFiles`, `Scored`, `PUNCT`, `segments`, `typeRow`, `TypedRow`, `SegmentResult` (nothing in `web/src` imports `join`, `withAbbreviations`, `fetchModelFiles` today; keep or drop them with the owner's yes) | `index.ts:10-12` | `live.ts`, `model.ts`, `ime.ts` |
| `Tokenizer.fromJsonText`, `parseAbbreviations`, `EOS`, `MAX_IN`, `MAX_OUT` | `worker.ts:20`, `:141-143`; `fake.ts:17`; `evalrun.ts:10` | `tokenizer.ts:7-11`, `:17-25`, `:39-47` |

---

## 2. Behaviour

### 2.1 Text rules (whitespace)

| Rule | Example | Learned from | Parity |
|---|---|---|---|
| X-1. **Whitespace** (for trim and blank) = Unicode Zs, Zl, Zp plus `\t \n \x0B \f \r \x1C \x1D \x1E \x1F`. Not U+0085, not U+FEFF. | U+00A0 and U+3000 are whitespace; U+FEFF is not | `kt.ts:9-16` | Keep |
| X-2. **Blank** = empty or only X-1 whitespace. | `"　"` is blank -> `idle` (fixture `l-ideographic-space`) | `kt.ts:27-31` | Keep |
| X-3. **Trim** removes X-1 whitespace at both ends. | `" nh tv "` -> `"nh tv"` (fixture `l-nbsp-ends`) | `kt.ts:18-25` | Keep |
| X-4. **Words** = trim (X-3), then split on runs of `[ \t\n\x0B\f\r]` only (not JS `\s`), empty pieces dropped. NBSP, U+2003, U+3000 inside a text do **not** split words. | `nh\ttv\tpsar` = 3 words -> `ខ្ញុំទៅផ្សារ`; `nh`+NBSP+`tv psar` = 2 words, NBSP reaches the model as `<unk>` -> `ខ្ញុំ ទៅផ្សារ` (fixture `l-tabs`, `l-nbsp-inside`) | `kt.ts:38-47` | Keep (quirk); may improve: NBSP as a word break, measured on `web/parity/stress.tsv:34` and `l-nbsp-inside` |
| X-5. **Lower case** = locale-free lower case. | `ABA` -> `aba` | `kt.ts:33-36` | Keep |
| X-6. **Lines** of a text file split on `\r\n`, `\n` or `\r`. | | `kt.ts:49-52` | Keep |
| X-7. Files are decoded as UTF-8 with a leading BOM **kept** and bad bytes as U+FFFD. | | `kt.ts:61-67` | Keep |

### 2.2 Model files and loading

| Rule | Learned from | Parity |
|---|---|---|
| F-1. Four files from one folder URL: `encoder.int8.onnx`, `decoder.int8.onnx`, `tokenizer.json` (required), `abbreviations.tsv` (optional: missing, unreadable or unparsable -> no abbreviations). | `model.ts:23-26`, `:47-53`, `:172-180`, `:232-237` | Keep |
| F-2. Same origin only: a folder or file on another origin is refused with an error before any request. | `model.ts:134-139`, `:258`; `worker.ts:98-100` | Keep (security W3) |
| F-3. All files are fetched in parallel; progress = bytes loaded and total. A file's size = its `Content-Length` (ignored when the response is compressed), else its size in `model.json` (the `.wasm`: the size built into the bundle), else `null`: then bytes only, never a made-up percentage. | `model.ts:88-92`, `:128-170`, `:260-272` | Keep |
| F-4. With `runtime`, ONNX Runtime's `.wasm` is downloaded with the model files (one progress) and handed to ORT as bytes, then released once both sessions are built. Without `runtime` (offline copy), ORT fetches it itself. | `model.ts:250-281`, `ort.ts:11-15`, `:44-56`, `client.ts:213-215` | Keep |
| F-5. Sessions: WebAssembly CPU, 1 thread, no proxy worker, graph optimisation `all`, log level error. | `ort.ts:22-31`, `:59-70` | Keep; may improve: a saved optimised model (load time, §4) |
| F-6. `loadTimes` = fetch, encoder session, decoder session, parse, total ms, model bytes, download bytes. | `model.ts:28-40`, `:241-245`, `:279-280` | Keep (panel and BENCHMARKS read it) |
| F-7. The model files are **not** hash-checked in the browser today. | `model.ts:255-277`; `docs/SECURITY.md` G4 | **Improve** (§5) |

### 2.3 Tokenizer (`tokenizer.json`)

Facts of the file (`tokenizer.json`, sha256 `da53503d…`): `model.type` WordLevel, 243 entries, ids 0-242 contiguous, no duplicate ids; `normalizer` null; pre-tokenizer = split on every character; post-processor appends `</s>`; truncation 160; decoder Fuse.

| Id | Token | Role |
|---|---|---|
| 0 | `<pad>` | Decoder start token (T5) |
| 1 | `</s>` | End of sequence (EOS) |
| 2 | `<unk>` | Unknown character |
| 3 | `" "` | Space; the only whitespace in the vocabulary |
| 4-242 | 239 single characters | ASCII printable, a-z, A-Z, 0-9, Khmer letters, vowels, signs and digits, `។` (not `៕`), some Latin accents, symbols, U+200E, U+2063 |

| Rule | Example | Learned from | Parity |
|---|---|---|---|
| T-1. One id per Unicode **code point** (a surrogate pair is one), exact lookup, case-sensitive, no normalisation (é precomposed and e + U+0301 differ). | `nh tv psar` -> `[78,72,3,84,86,3,80,83,65,82,1]`; `a😀b` -> `[65,2,66,1]`; `🇰🇭` -> `[2,2,1]`; `e`+U+0301 `é` -> `[69,2,3,103,1]` (fixture `t-sing`, `t-emoji`, `t-flag`, `t-combining`) | `tokenizer.ts:27-58`; `tokenizer.json` (`normalizer: null`) | Keep |
| T-2. A code point not in the vocabulary -> 2 (`<unk>`). Tab, newline, CR, NBSP, U+3000, U+200B, `៕` are unknown. | `a\tb\nc\rd` -> `[65,2,66,2,67,2,68,1]` (fixture `t-tab-newline`, `t-nbsp`) | `tokenizer.ts:54` | Keep |
| T-3. Special-token text typed by a user is **not** special: `<pad>` is five characters. | `<pad></s><unk>` -> 14 ids + 1 (fixture `t-special-text`) | `tokenizer.ts:52-55` | Keep (quirk) |
| T-4. At most 159 ids, then `</s>` (1). Longer input is cut silently, counted in code points. | 160 × `a` -> 159 × 65, then 1; 158 × `a` + 😀 + `b` -> 158 × 65, 2, 1 (fixture `t-159`, `t-160`, `t-astral-at-limit`) | `tokenizer.ts:10`, `:49-58` | Keep |
| T-5. Empty text -> `[1]`. | (fixture `t-empty`) | `tokenizer.ts:56` | Keep |
| T-6. **Decode**: drop ids 0, 1, 2; every other id -> its character; join with nothing. An id with no entry -> nothing. | | `tokenizer.ts:60-65` | Keep |
| T-7. The vocabulary is read from `model.vocab`; an id that is not an integer is a load error. | | `tokenizer.ts:38-47` | Keep |

### 2.4 Encoder and decoder (original model, no KV cache)

Tensor names below are the **original** export's, from `model.ts` and confirmed with ONNX Runtime on the files. The KV model's names are in `docs/model-io.md` (§3), not here.

| Graph | Inputs | Output |
|---|---|---|
| `encoder.int8.onnx` | `input_ids` int64 `[1, n]`, `attention_mask` int64 `[1, n]` all 1 | `encoder_hidden_states` float32 `[1, n, 384]` |
| `decoder.int8.onnx` | `decoder_input_ids` int64 `[b, t]`, `encoder_hidden_states` float32 `[b, n, 384]`, `attention_mask` int64 `[b, n]` all 1 | `logits` float32 `[b, t, 243]` |

| Rule | Learned from | Parity |
|---|---|---|
| E-1. The encoder runs once per call of greedy / top-k on the token ids of §2.3, mask all ones. | `model.ts:285-299` | Keep (what); **Improve** (once per chunk text across #1 and top-5, §3) |
| E-2. Output names are taken by position: the first output of each graph. | `model.ts:201-202` | Keep |
| E-3. Each decoder step runs the **whole** prefix `[b, t]` (no cache), with the encoder output repeated once per beam **every step**; only the last position's logits are used. | `model.ts:302-332` | Keep the numbers; **Improve** how: the KV path per §3; the full-prefix path (kept for exact parity, K-10) tiles the encoder output once per batch size per search (K-5), not every step |
| E-4. `decoderStats`: per batch size, number of decoder calls and total ms (bench reports the mean). | `model.ts:187-188`, `:318-321`; `bench.ts:90-93` | Keep |

### 2.5 Numerics (needed for exact top-5 order)

| Rule | Learned from | Parity |
|---|---|---|
| N-1. **Log-softmax** of one logits row: `m` = max (float32); `s` = sum of `exp(float32(x - m))` in float64; `lse` = float32(`m` + float32(ln `s`)); output = float32(`x - lse`). | `model.ts:73-82`, `kt.ts:87-93` | Keep |
| N-2. Beam scores are float32: each step's sum is rounded to float32. Normalised scores (sum / length) are rounded to float32. | `model.ts:361`, `:370`, `:379`, `:385`, `:392` | Keep |
| N-3. Score order = descending by Java `Float.compare`: NaN above everything, +0 above -0. | `kt.ts:69-85`, `model.ts:372`, `:384`, `:395` | Keep |
| N-4. All sorts are stable (ties keep their earlier order). | `model.ts:372`, `:394-396` | Keep |
| N-5. **Batching is part of the numbers.** One decoder call per step with all live beams as one batch, in live-beam order; greedy = batch 1. ONNX Runtime's logits differ in the last digits with the batch size: `nh tv psar` -> `ខ្ញុំទៅផ្សារ` scores -0.0017047 (1 beam), -0.0017017 (3), -0.0017011 (5), -0.0017020 (10) (fixture `m-k1-b1`, `m-k3-b3`, `m-eval-1`, `m-k10-b10`). Exact parity needs the same batches. | `model.ts:302-317`, `:346`, `:365` | Keep |

### 2.6 Greedy (#1)

| Rule | Example | Learned from | Parity |
|---|---|---|---|
| G-1. Blank text -> `""` (no model call). | (fixture `m-empty`, `m-tab`) | `model.ts:341` | Keep |
| G-2. Start from `[PAD]`; each step pick the highest log-probability (N-1) by strict greater-than from id 0 up: on a tie the **lowest id** wins and a NaN never takes over. Greedy can differ from the beam #1. | `nh tv ផ្សារ`: greedy `ខ្ញុំទៅៈ`, beam #1 `ខ្ញុំទៅពិសោធន៍` (fixture `m-khmer-in`) | `model.ts:343-348` | Keep |
| G-3. Stop when the pick is `</s>` (not added) or after 160 steps (MAX_OUT). PAD and UNK picks are kept in the sequence and vanish in decode (T-6). | | `model.ts:344`, `:349-352`, `tokenizer.ts:11` | Keep |
| G-4. Cancel check before every decoder step; when cancelled, return what is decoded so far (the caller drops it). | | `model.ts:345` | Keep (what is shown never changes) |

### 2.7 Beam search (top-k)

| Rule | Example | Learned from | Parity |
|---|---|---|---|
| B-1. Blank text -> `[]`. | (fixture `m-empty`) | `model.ts:358` | Keep |
| B-2. Start with one live beam `[PAD]`, score 0. | | `model.ts:360-362` | Keep |
| B-3. Each step: score every (live beam, token) pair = float32(beam score + log-prob); order all pairs by score descending (N-3), ties by beam order then token id (stable over beam-major, token-minor enumeration). | | `model.ts:366-372` | Keep (what); **Improve** (how): a partial selection of the best 2 × `beams` instead of sorting `beams` × 243 pairs, with the identical order |
| B-4. Walk the ordered pairs, at most 2 × `beams` of them: a pair ending in `</s>` becomes **finished** with normalised score float32(sum / generated length incl. `</s>`); any other pair becomes a new live beam. Stop the walk as soon as `beams` live beams exist. | | `model.ts:373-382` | Keep |
| B-5. Early stop: once at least `k` beams are finished and live beams exist, stop when float32(best live sum / (step + 1)) < the `k`-th best finished score. | | `model.ts:383-386` | Keep (quirk: it decides the top-5) |
| B-6. Also stop when no live beam is left, or after 160 steps. | | `model.ts:363`, `:387` | Keep |
| B-7. Cancel check before every step; cancelled -> `[]`. | | `model.ts:364` | Keep |
| B-8. If fewer than `k` finished: add every live beam with float32(sum / max(1, generated length)), the length without the start PAD. | | `model.ts:391-393` | Keep |
| B-9. Sort finished by score descending, stable (earlier finished first on ties). | | `model.ts:394-396` | Keep |
| B-10. Decode each (T-6); keep the first of equal texts (sequences that differ only in PAD/UNK decode the same); return at most `k`, maybe fewer. `k` may exceed `beams`. | `ng`, k 10, 5 beams -> 10 results (fixture `m-ng-k10-b5`) | `model.ts:397-404` | Keep |
| B-11. Score returned = the normalised score (sum of log-probs / length, like transformers' `generate`). | `nh tv psar` -> `[ខ្ញុំទៅផ្សារ, -0.0017011], [ញ៉ាំទៅផ្សារ, -0.36868], …` (fixture `m-eval-1`) | `model.ts:20-21`, `:356` | Keep |
| B-12. `beams` = 1 still returns up to `k` results (2 pairs per step, `</s>` pairs finish). | `nh tv psar`, k 5, 1 beam -> `ខ្ញុំទៅផ្សារ`, `ខ្ញុំទៅផ្សារៗ`, `ខ្ញុំទៅផ្សារៗៈ`, … (fixture `m-k5-b1`) | `model.ts:375` | Keep (quirk) |

### 2.8 Chunking and the cache

| Rule | Example | Learned from | Parity |
|---|---|---|---|
| C-1. Text -> words (X-4) -> consecutive groups of `chunkWords` words, each joined with one space. The last chunk may be shorter. | 13 words -> 6 + 6 + 1 (fixture `l-words-13`, `i-chunk-13`) | `live.ts:120-126` | Keep; may improve: overlap (§4, W3) |
| C-2. Several spaces or tabs between words collapse into one space before the model (the model-level calls in §1.3 do **not** collapse). | `"nh  tv   psar"`: live = model of `"nh tv psar"` (fixture `i-chunk-double-spaces`, `m-spaces`) | `live.ts:124`, `kt.ts:45-47` | Keep |
| C-3. Every chunk but the last is a **finished** chunk: its top-k is computed (never cancelled) and cached; its #1 is used. | | `live.ts:144-151` | Keep |
| C-4. Cache: key = chunk text, value = its top-k list with scores; least recently used is dropped above 500 entries; a read counts as a use; an empty (cancelled) result is never stored. One cache per engine (per settings), kept across the keystrokes of one buffer. In the port it also lives across commits for the page's life; **decision 4: emptied on every commit and when the page is hidden** (S-6). | | `live.ts:14`, `:92-113`, `:129-142`; `worker.ts:43-51`; new engine: `engine2-worker.ts:205-223` | Keep within a buffer; **change**: emptied at every commit and when the page is hidden (decision 4, owner 2026-12-02). The fixture is unaffected (every case starts fresh); measured: UI path #1 p50 / p95 not worse (§4) |
| C-5. `greedyOnly`: a chunk's "top-k" is the one greedy result (score NaN); cancelled or blank -> empty. | | `live.ts:133-136` | Keep |

### 2.9 Joining pieces

| Rule | Example | Learned from | Parity |
|---|---|---|---|
| J-1. `join(left, right)`: if either is empty -> the other; if the last char of left or the first char of right is an ASCII letter (A-Z, a-z) -> `left + " " + right`; else `left + right` (Khmer pieces touch). Digits are not letters. | `ខ្ញុំទៅ` + `aba` -> `ខ្ញុំទៅ aba` | `live.ts:16-27` | Keep |
| J-2. Chunks are joined with J-1, and so are the abbreviation and plain pieces of A-6. IME pieces (§2.12) are **not**: they are simply appended. | `aba` + 9 words -> `aba ខ្ញុំចង់…` (fixture `l-abbr-then-9`) | `live.ts:72`, `:148`, `:167`, `:182`; `ime.ts:90` | Keep |

### 2.10 Abbreviations (`abbreviations.tsv`)

The file today: 46 entries (two comment lines, one header), e.g. `aba` -> `ធនាគារអេប៊ីអេ`; `ifc` and `ifk` share one name.

| Rule | Example | Learned from | Parity |
|---|---|---|---|
| A-1. Parse: lines (X-6); skip blank lines, lines starting with `#`, and the header line starting with `abbreviation<TAB>`; split on TAB; need 2+ fields; key = lower case (X-5) of trimmed field 1; value = trimmed field 2; a later duplicate wins. | | `tokenizer.ts:13-25` | Keep |
| A-2. Empty table -> abbreviations play no part. | | `live.ts:43` | Keep |
| A-3. A word (X-4) is an abbreviation when, with trailing `. , ! ? ។ ៕` removed, it is non-empty and its lower case is a key. The word keeps its typed form and marks. | `ABA!`, `aba។` match; `abacus` does not (fixture `l-abbr-bang-upper`, `l-abbr-khmer-stop`, `l-abbr-prefix-only`) | `live.ts:13`, `:46-52` | Keep |
| A-4. Words between abbreviations form plain pieces (joined by one space); each plain piece is converted on its own, so an abbreviation is also a chunk boundary. No abbreviation in the text -> plain conversion (§2.11). | `aba` + 9 words -> plain piece of 9 words = 6 + 3 (fixture `l-abbr-then-9`) | `live.ts:44-54` | Keep (quirk) |
| A-5. Abbreviations never reach the model. | | `live.ts:35-40`, `:56` | Keep |
| A-6. Candidate 1 = every plain piece's #1 + each abbreviation **as typed**; candidate 2 = the same with each abbreviation's **Khmer name** (+ its trailing marks); then candidates 2..n of the **last** plain piece (abbreviations as typed), no duplicates, up to `k`. No plain piece -> only 2 candidates. Candidates 1 and 2 are not compared with each other (they always differ). | `nh tv aba` -> `ខ្ញុំទៅ aba`, `ខ្ញុំទៅធនាគារអេប៊ីអេ`, `ខ្ញុំ tv aba`, `ខ្ញុំធ្វើ aba`, `ញ៉ាំទៅ aba`; `ABA!` -> `ABA!`, `ធនាគារអេប៊ីអេ!` (fixture `l-abbr-spaces`, `l-abbr-bang-upper`, `i-abbr-*`) | `live.ts:55-86` | Keep |
| A-7. A Khmer name does not repeat Khmer already written: let `full` = name + the word's trailing marks; for n from `len(full)` − 1 **down to** 3 (UTF-16 units), the first n where the output so far ends with the first n units of `full` -> only the rest is added; no such n -> all of `full`. The whole name already written is **not** detected (n never equals the full length). | `theanakear aba` -> `ធនាគារ aba`, then `ធនាគារអេប៊ីអេ` (not `ធនាគារធនាគារ…`); `mptc mptc` -> candidate 2 has the name twice (fixture `l-abbr-overlap`, `i-abbr-same-twice`) | `live.ts:29-33`, `:66` | Keep (quirk) |
| A-8. A plain piece with no result keeps its first result, or its Latin text if it has none. | | `live.ts:68-70` | Keep |
| A-9. Keys such as `constructor` or `__proto__` are ordinary words (no object-prototype lookups). | (fixture `l-not-abbr-*`) | `tokenizer.ts:14-16` | Keep |

### 2.11 `quick()` (#1) and `candidates()` (top-k) on a text

| Rule | Example | Learned from | Parity |
|---|---|---|---|
| L-1. `quick(text)`: with an abbreviation -> candidate 1 of A-6 (each plain piece by `quick`); else: no words -> `""`; else join(#1 of every finished chunk, #1 of the last chunk). The last chunk's #1 = the cached top-k #1 if that chunk is cached, else greedy. The last chunk is done **before** the finished chunks (this sets the cache's use order, C-4). | 13 words -> beam #1, beam #1, greedy (fixture `l-words-13`) | `live.ts:153-168` | Keep (quirk: after a pause on the same text, #1 = beam #1) |
| L-2. `candidates(text)`: with an abbreviation -> A-6 with `k`; else: no words -> `[]`; else each top-k result of the last chunk joined after the finished chunks' #1s. | | `live.ts:170-183` | Keep |
| L-3. Only the **last** chunk varies across the candidates; finished chunks always show their #1. | | `live.ts:181-182` | Keep; may improve (W3) |
| L-4. Cancelled `candidates`: the last chunk's top-k comes back empty and is not cached; finished chunks are still computed and cached (O-4); with an abbreviation the result is still non-empty (plain pieces fall back to their Latin, A-8). The session drops any result whose request is outdated, so none of this is ever shown. | | `live.ts:68-70`, `:77`, `:140`, `:181`; `session.ts:101`, `:121` | Keep |

### 2.12 IME rules (Sing mode)

What the engine owns (`ime.ts`) is the procedure the eval uses; the UI applies the same rules key by key (`ui/composer.ts`, `ui/typing.ts`, glue that stays). The rules apply in the **Sing** layout only: in the ខ្មែរ (NiDA) and English layouts keys go straight into the text and the model never runs; switching away from Sing first commits the buffer's #1, like Enter (`ui/typing.ts:167-189`, `:386-391`, `:425-428`).

| Rule | Example | Learned from | Parity |
|---|---|---|---|
| I-1. `PUNCT` = the five ASCII marks `, . ? " !`. Any other mark (`'`, `:`, `។`, `៕`) is a letter for the model. | `nh tv psar ។` -> `ខ្ញុំទៅផ្សារ•` (the model's choice) (fixture `i-punct-khmer-stop`) | `ime.ts:15-16` | Keep |
| I-2. A mark **commits** the buffer (in the page: the suggestion chosen with Alt / Option + ← → if there is one, else the #1; in `typeRow`: the #1), then goes in as typed (ASCII). An empty buffer -> just the mark. In the page only (TYPING R-18, 2026-12-09): a blank #1 for Latin that is not blank -> the Latin as typed, then the mark; `typeRow` (the eval procedure) is unchanged and inserts the #1 as it is. | `nh tv psar, bong tv na.` -> `ខ្ញុំទៅផ្សារ, បងទៅណា.`; `!!!` -> `!!!` (fixture `i-punct-two-sentences`, `i-punct-only-3`) | `ime.ts:38`; `ui/typing.ts:376-377`; `ui/composer.ts:152-166` | Keep |
| I-3. Space with an **empty** buffer -> a literal space; otherwise the space goes into the buffer. | `nh tv. psar` -> `ខ្ញុំទៅ. ផ្សារ` (fixture `i-punct-space-after`) | `ime.ts:39`; `ui/typing.ts:380` | Keep |
| I-4. A space just before a mark disappears (it was in the buffer; words drop it). | `nh tv psar .` -> `ខ្ញុំទៅផ្សារ.` (fixture `i-punct-space-before`, `web/parity/stress.tsv:23`) | `ime.ts:39-40`; `docs/eval/README.md:10` | Keep |
| I-5. A blank but non-empty buffer (e.g. only NBSP) commits nothing: the typed whitespace vanishes. | | `ime.ts:33-36` | Keep (quirk) |
| I-6. `segments(text)` cuts a whole text into model pieces and literal pieces in order, consecutive literals merged; a model piece is passed exactly as typed. Only U+0020 with an empty buffer is literal: tab and newline go into the buffer here (the UI treats Enter apart, I-8). | | `ime.ts:20-44` | Keep |
| I-7. `typeRow(engine, text)` on **one** engine (cache shared by its pieces): first every piece's `quick` (= "the user never paused"), then every piece's `candidates[0]`, or `quick` if empty (= "paused before each commit"); the row's top-5 = each candidate of the **last** model piece with the rest of the text around it (that piece has no candidates -> its committed #1 alone); no model piece -> `[top1]`. | 3 of 117 rows have quick ≠ top-1, e.g. `nh tv ផ្សារ`: `ខ្ញុំទៅៈ` vs `ខ្ញុំទៅពិសោធន៍`; `?` -> `["?"]` (fixture `ime`) | `ime.ts:57-99` | Keep |
| I-8. **Enter**: buffer not empty -> insert the chosen suggestion, else the #1 (no newline); empty -> a newline. Pasted text with a newline commits the #1 and adds the newline. | | `ui/composer.ts:168-171`, `:202-209`; `ui/typing.ts:281-287`, `:394-396`, `:402` | Keep (UI) |
| I-9. **Backspace**: buffer not empty -> edits the Latin; empty -> deletes the last code point of the committed text, or a whole emoji (ZWJ sequence, flag, keycap) when the text ends in one (a Khmer cluster goes one code point at a time). | | `ui/typing.ts:48-60`, `:214-219`, `:269-279`, `:403`; `ui/composer.ts:51-55`, `:174-176` | Keep (UI) |
| I-10. `commitBest`: the #1 on screen if it belongs to this exact buffer (greedy #1 or top-5 #1, whichever arrived last), else `quick(buffer)` queued behind running work (no cancel). | | `session.ts:144-158` | Keep (glue) |
| I-11. Tap on candidate i commits it; Alt / Option + ← → move a choice through the suggestion row (only while it shows chips) and Enter or a mark inserts the chosen one (I-2, I-8); "keep as typed" commits the Latin; model not loaded or failed -> a commit puts the Latin in as typed. In Sing Khmer, Alt / Option + 1…5 type nothing (owner K7). | | `ui/composer.ts:157`, `:179-189`; `ui/typing.ts:289-332`, `:404-411`, `:412-419` | Keep (UI) |

### 2.13 Numbers, Latin, symbols, unknown characters

| Rule | Example | Learned from | Parity |
|---|---|---|---|
| P-1. There is **no** pass-through: digits, Latin words, symbols and emoji go to the model like letters (only abbreviations bypass it, A-5). What comes out is the model's choice (an English word of the owner's list is then rewritten in its output, WL-4). | `123` -> `១២៣`; `tlai 25000 riel` -> `ថ្លៃ២៥០០០រៀល`; `nh chhob work` -> `ខ្ញុំឈប់ work`; `i love you` -> `i love យូរ`; `nh 😀 tv` -> `ខ្ញុំ ទៅ` (fixture `i-number-*`, `i-latin-*`, `i-unknown-*`) | `live.ts:161-167`, `tokenizer.ts:50-58` | Keep; may improve: a pass-through for digits / Latin, measured on the `i-number-*` and `i-latin-*` rows plus new eval rows with expected Khmer from the owner |
| P-2. Upper case goes to the model unchanged (the vocabulary has A-Z); results can differ from lower case. | `SOK SABAY TE` -> `SOK SABAY TE`, `sok sabay te` -> `សុខសប្បាយទេ`; `nH tV pSaR` -> `ខ្ញុំ tV pSaR` (fixture `i-case-*`, `m-upper`) | `tokenizer.ts:54`, `tokenizer.json` | Keep; may improve: lower-case before the model, measured on `i-case-*` and `web/parity/stress.tsv:5-6` |
| P-3. Characters outside the vocabulary become `<unk>` and usually vanish from the output (T-2, T-6). | `nh tv ✓` -> `ខ្ញុំទៅ` (fixture `i-unknown-symbol`) | `tokenizer.ts:54`, `:63` | Keep |

### 2.14 Cancellation and order (with the session glue)

| Rule | Learned from | Parity |
|---|---|---|
| O-1. `Cancelled` is a check that may be async; the engine awaits it before **every** decoder step. The session's check yields to the event loop at most every 8 ms so a new key is seen. Yielding never changes a result. | `model.ts:17-18`, `:84-86`; `session.ts:80-88` | Keep |
| O-2. All model work runs one task at a time, in order (one queue for typing and parity calls). | `session.ts:30-39`; `worker.ts:32`, `:37-41` | Keep (glue) |
| O-3. A cancelled or outdated result is never shown; an empty (cancelled) chunk result is never cached (L-4). | `session.ts:97`, `:101`, `:121`; `live.ts:140` | Keep |
| O-4. Finished chunks are computed without a cancel check (they are reused by the next key). | `live.ts:147` | Keep |

### 2.15 Quirks kept for parity vs improvements

**Decision 5:** all of these stay in v1 of the new engine; each later fix is its own measured change (hard rule 5).

| Kept for parity (odd but tested) | Rule |
|---|---|
| Scores depend on the decoder batch size, so batches must match | N-5 |
| NBSP / U+3000 inside a text do not split words | X-4 |
| Special-token text (`<pad>`) is ordinary characters | T-3 |
| Silent cut at 159 code points | T-4 |
| Early stop rule of the beam search decides the top-5 | B-5 |
| `beams` = 1 still gives several results | B-12 |
| An abbreviation splits the text into separately chunked pieces | A-4 |
| After a pause on the same text, #1 = beam #1 (not greedy) | L-1 |
| A blank non-empty buffer vanishes | I-5 |
| Enter commits without a newline; paste with a newline adds one | I-8 |
| No pass-through for numbers / Latin; upper case to the model as typed | P-1, P-2 |

| Improvement | Now or later | Changes output? | Measured by |
|---|---|---|---|
| KV-cache decoding (§3) | now (step 2) | no with the original model; KV model: top-1 ≥ 99% | §4 latency rows; §6 gates |
| No per-step copy of the encoder output per beam (KV path; full-prefix path: once per search) | now | no | bytes per decoder step (§4) |
| Partial selection instead of a full sort per beam step | now | no | time per beam step outside the decoder (§4) |
| Encoder (and cross-attention) once per chunk text for #1 and top-5 | now | no | encoder runs per key (§4) |
| Model hash and size check before the session (§5) | now | no | load time (§4), e2e |
| Caches of typed text emptied on every commit and when the page is hidden (decision 4; the engine offers a clear, the session's `commit` calls it, and the page tells the worker when it is hidden: a small glue change, designed in E2) | now | not in the fixture (every case starts fresh); in the page, a buffer typed again after a commit gets greedy #1 instead of a cached beam #1 until its top-5 arrives (L-1) | UI path #1 p50 / p95 (§4), e2e cache-size check |
| Top-5 without the 200 ms wait | done with the KV model (owner 2026-12-02, E2-1; the site's default since `1f1096f`, 2026-12-09); the original keeps 200 ms | no (when it appears, not what) | UI path p50 / p95 (§4) |
| Context across chunks: 1-3 overlap words, Khmer forced as decoder prefix (W3) | later | yes | eval top-1 / top-5 / CER, `i-chunk-*` rows, hard rule 5 |
| NBSP as a word break; lower case before the model; digit / Latin pass-through | later, owner's call | yes | the rows named in X-4, P-1, P-2 |

---

### 2.16 Word lists (owner-written, path A, 2026-12-10)

Ours, with no upstream counterpart (owner, 2026-12-10: "A now, B next", path A in `docs/FINETUNE.md` §2, on branch `claude/v2-model-bacf8e`): two small
lists the owner writes fix akkhara-mini's misses on his real chat rows **without changing the model**. Both are
bundled into the engine worker at build time (`web/src/lists/*.tsv`, `?raw` imports: no request, part of the code),
and both only rewrite or reorder what the model gave.

| Rule | Example | Parity |
|---|---|---|
| WL-1. Files: `web/src/lists/english-words.tsv` (header `english`) and `web/src/lists/preferred-readings.tsv` (header `typed`). Parse: lines (X-6); skip blank lines and lines starting with `#`, and the header line (the first other line, when its field 1 is the header word; a later line with that key is an entry); split on TAB; need 2+ fields; key = lower case (X-5) of trimmed field 1, ASCII letters `a-z` only (else the line is skipped); value = trimmed field 2, not empty; a later duplicate wins; a Map (A-9). | `Home<TAB>ផ្ទះ` -> key `home` | New |
| WL-2. A word (X-4) of a chunk (C-1) matches an entry when its lower case, trailing `. , ! ? ។ ៕` removed (A-3), is a key. Only the chunk's own words count. An abbreviation never reaches a chunk (A-5), so it stays an abbreviation. | `HOME` matches `home`; `homework` does not | New |
| WL-3. Settings `englishWords` (`first`, `extra`, `off`) and `preferred` (§1.4); a missing field takes the default (ST-3); any other `englishWords` -> the engine refuses to start (like ST-1). Off, or an empty list -> every answer is exactly the engine's without lists. | | New |
| WL-4. Khmer of a text: every longest run of ASCII letters and digits that is not part of a longer Latin word (no `-`, `'`, `’`, `_`, `@` or `/` right before or after it, and no `.` with a letter or digit on its other side) and whose lower case is the key of a matched English entry (WL-2) becomes that entry's Khmer; one U+0020 right before and one right after the run are dropped; the parts are put back together with J-1. | `ខ្ញុំនៅ home` -> `ខ្ញុំនៅផ្ទះ`; `ខ្ញុំ call tv` -> `ខ្ញុំខល tv`; `ដល់home ហើយនៅ` -> `ដល់ផ្ទះហើយនៅ`; `home-made` stays | New |
| WL-5. A chunk's list: j = the first candidate WL-4 changes; none -> the list as it is. `first`: every candidate with WL-4, and candidate j as typed right after its Khmer; `extra`: the list as it is, and candidate j's Khmer right after it; `off`: unchanged. Then WL-6, with `k` = 1 when `greedyOnly` (C-5: one result). The #1 of a chunk without a list (greedy, L-1): `first` -> WL-4 of it; `extra`, `off` -> as it is. | `nh nv home`, `first`: `ខ្ញុំនៅផ្ទះ`, `ខ្ញុំនៅ home`, `ញ៉ាំនៅផ្ទះ`, …; `extra`: `ខ្ញុំនៅ home`, `ខ្ញុំនៅផ្ទះ`, `ញ៉ាំនៅ home`, … | New |
| WL-6. The same text twice keeps its first place; at most `k` (the last one goes). New entries keep their source's score. | | New |
| WL-7. Preferred readings: for each word of the chunk in the preferred list, in typed order: the first candidate after #1 that is #1 with that word read as its preferred Khmer (WL-8) moves to #1. A reading that is not among the candidates is never added; a greedy #1 alone is unchanged. | `mk dol hz`: `ម៉ាក់ដល់ហើយ`, `មកដល់ហើយ`, … -> `មកដល់ហើយ`, `ម៉ាក់ដល់ហើយ`, … | New |
| WL-8. "`b` is `a` with one word read as `p`": cut the longest common start and the longest common end of `a` and `b` (not overlapping); what is left of `b` lies inside one occurrence of `p` in `b`; the part of `a` in that occurrence's place (its length changed by `len(a) - len(b)`) is not empty, so `b` does not only add `p`; and what is left of `a` does not lie inside an occurrence of `p` in `a`. So the move replaces one reading of #1 with `p`; it cannot tell which typed word that reading belongs to (Khmer has no spaces), which matters only when the model offers such a candidate. | `ដែរ` / `ដើរ` with `ដើរ`: yes; `ដែរ` / `ឌ័រ`: no; `ម៉ាក់ទៅ` / `ម៉ាក់ទៅមក` with `មក`: no (only adds) | New |
| WL-9. Where: on the model's list of a chunk, before it is cached (C-4): WL-7 (when `preferred`), then WL-5. Finished chunks show the changed #1 (L-3); A-6, L-1, L-2 and I-7 see the changed lists. | | New |
| WL-10. Fixed: a list changes only when the owner edits its file (a new build). Nothing typed or picked changes them (hard rule 1; learning from picks is open, `docs/FINETUNE.md` §6.5). The parity check and the engine golden (§6) run with the lists **off**: `eval.py` and the port have none, so an entry the owner adds never fails them; `web/scripts/eval-sets.mjs` measures the lists on (and off) on any TSV, and e2e checks them in the page. | | New |

## 3. KV-cache decoding (contract)

The tensor contract is **`docs/model-io.md`** (on main): its "Decoder loop contract (KV-cache export)" section (per input, step 1, step n ≥ 2, beams, numerics) and its "KV-cache export" tables (every input and output, read from the graphs). This section adds only what the engine must do on top and does not repeat those tables. `model-io.md` names a Python reference implementation under `tools/model/`: the implementer does not open it (§7); the contract text is enough.

| Rule | Measured by |
|---|---|
| K-1. The encoder runs once per distinct chunk text; its output (and the cross-attention keys / values, where the export exposes them) is reused for every decoder step and for both the #1 and the top-5 of that text. | encoder runs per key = 1 (today 2: greedy and top-k each encode) |
| K-2. Step 1 runs the merged decoder's no-cache branch from `[PAD]` (b = 1) and keeps the cross-attention cache it returns for the whole input; every later step runs the cached branch with only the newest token per row, `[b, 1]`, plus the self-attention cache of every layer from the step before (`model-io.md`, step 1 and step n ≥ 2). | decoder input length per step = 1 |
| K-3. After each beam step the past keys / values are **gathered by parent beam** (a beam that spawned two children is used twice; dropped beams are dropped), in the order of B-4. Cross-attention keys / values are the same for every beam of one input and are not reordered. | §6 gates (same top-5 as the full-prefix path on the original model's numbers) |
| K-4. The batch size follows the live beams (it shrinks when beams finish). | |
| K-5. No per-step copy of the encoder output per beam: in the cached branch the cross cache is fed at batch 1 and the encoder output is not needed (`model-io.md`); the full-prefix path tiles once per batch size per search (E-3). Buffers for gathered keys / values are reused (double buffer), not allocated per step; ONNX Runtime output tensors are disposed after use. | bytes per decoder step (§4) |
| K-6. Greedy is the same loop with one beam. | |
| K-7. All of §2.5-§2.7 apply unchanged on top of the KV logits (log-softmax, float32 scores, order, early stop, dedupe). | §6 |
| K-8. MAX_IN / MAX_OUT stay 160; the past length the export supports must be ≥ 160 (`model-io.md`). | |
| K-9. `logProbsAfter` keeps working (diagnostics): it runs the given prefix through the KV path. | §6 `steps` (reported) |
| K-10. The engine runs **both** decoder kinds behind one search: full-prefix (original model and the fake model of `fake.ts`) and KV. The full-prefix path is how "same" is proven exactly (§6). Which path runs is decided from the model folder itself (the decoder's input names as `model-io.md` lists them), so the `load` message and the protocol stay unchanged. **Decision 3: kept.** | §6 gates |
| K-11. Cache between keystrokes stays per chunk text (C-4); decoder keys / values are not kept across keystrokes (the encoder input changes with every key). | |

**A/B view (W2, built in step 2):** the same input to (old engine + original model) and (new engine + KV model), side by side: #1, top-5, per-key ms for each, differences marked. **Decision 6:** in step 3 the old engine goes and the view stays, as (new engine + original) vs (new engine + KV) (`docs/PLAN.md` E-6); its numbers feed the model comparison in `docs/DECISION.md` (to be written).

---

## 4. "Better" targets (each measured)

Today = `docs/BENCHMARKS.md` row `79a941a` (web, Apple M4, headless Chromium, onnxruntime-web 1.31.1 wasm, 1 thread, original int8, 5 beams, top-5, 6-word chunks) unless noted. **Targets accepted by the owner, 2026-12-02 (decision 2).**

| Measure | Today | Target | How measured |
|---|---|---|---|
| #1 per letter key, p50 / p95 | 19.1 / 39.4 ms | ≤ 10 / 20 ms | `npm run parity` bench (method of `tools/model/bench.py`), `/bench web` row |
| Top-5 per letter key, p50 / p95 | 86.8 / 168.8 ms | ≤ 30 / 60 ms | same |
| UI path at 120 ms per key: #1 p50 / p95 | 25.5 / 48.1 ms (row `260ed02`) | ≤ 15 / 30 ms | parity UI path (`sessionCheck`) |
| UI path: top-5 shown after the key, p50 / p95 | 162.9 / 196.8 ms after the pause (row `260ed02`) | with `top5DelayMs` = 0: ≤ 60 / 100 ms after the key, and #1 p95 not worse than the row above | same, `top5DelayMs` 0 |
| Decoder call, batch 1 / batch 5 (mean) | 2.3 / 10.7 ms, whole prefix re-run (`npm run parity` bench, 2026-12-02; not yet a BENCHMARKS row: step 2 records it in its "before" row) | KV path: flat per step, independent of step number | bench `decoder_steps` |
| Time per beam step outside the decoder (scoring, selection, reorder), 5 beams | not measured separately today (a full sort of 5 × 243 pairs per step) | ≤ 0.3 ms | engine counter (new, reported by bench) |
| JS bytes allocated per decoder step, 5 beams, n input tokens, step t | ≈ 5·n·384·4 + 5·t·243·4 (n 30, t 25: ≈ 0.35 MB), computed from E-3 | KV path: ≤ 8 KB, independent of n and t (full-prefix path: reported only) | engine counter of bytes it allocates per step (new, reported by bench) |
| Encoder runs per letter key (last chunk) | 2 | 1 | engine counter |
| Load: model thread total, cold / ready after page open | 560 / 606 ms | ≤ today + the hash check (§5), measured | `npm run loading -- --runs 5` |
| Accuracy: eval top-1 / top-5 / CER | 3/3, 3/3, context 1/1 (provisional rows) | not lower (hard rule 5) | `/bench web`, `tools/model/eval.py` |
| Context across chunks (W3) | hard cuts every 6 words | overlap 1-3 words as forced prefix; top-1 on long rows ≥ today, no row worse | `i-chunk-*` rows + owner's long eval rows |

---

## 5. Security built in

From `docs/SECURITY.md` (on main; a draft until the owner approves its section 5): rules R1, W2, W3, W7, M4 and gap G4. Decision 1 (§8) answers its question 4.

| Rule | Check |
|---|---|
| S-1. Pins: every model file's **size** and **SHA-256** are **baked into the bundle at build time** (from `scripts/get_model.sh`, and `tools/model/kv.SHA256SUMS` for the KV model, as `model-io.md` asks), never read from `model.json` next to the files (same origin as the files, so it proves nothing). When the hash is checked follows S-4. | e2e: a changed byte in a served model file -> load fails |
| S-2. Size is checked against the pin on every download (`Content-Length` or the bytes read so far) and stops a download that grows past it. | e2e with an oversized file |
| S-3. Mismatch = fail closed: no session, `loadFailed` naming the file (never its content), the offline-cache entry for that file deleted. | e2e |
| S-4. When to hash. **Decision 1:** (A) if step 2 measures it at ≤ 40 ms (`npm run loading`, cold, same machine as §4), else (B). **(A) every load**, before each session is built (est. 20-40 ms on 18.5 MB, to be measured); or **(B) first download only**: the page hashes the files it fetches from the network, and the service worker hashes them when it stores them (its precache is a separate fetch); loads from the offline cache trust it after that. | `npm run loading` row for the chosen option |
| S-4a. Hashing needs `crypto.subtle`, which exists only in a secure context (https, localhost). Without it the load fails closed with a message saying the page must be opened over https (GitHub Pages and `localhost` are fine; a plain-http LAN preview is not). | `worker.ts:109-112` today; e2e |
| S-5. No typed text (buffer, chunk, candidate) in logs, `console`, error messages, `postMessage` errors, storage, URLs or `performance` marks. Errors are fixed words plus file names and numbers. | e2e sentinel test (SECURITY G9), review |
| S-6. Typed text lives only in memory: the session buffer, the chunk cache (C-4, ≤ 500 chunks) and any encoder-output cache of K-1 (derived from typed text); never persisted. The warm-up text can stay in the session's cache (two or more chunks when `chunkWords` ≤ 4). **Decision 4:** the engine's caches of typed text (chunk cache, any encoder-output cache) are emptied on every commit (`commit`, `commitBest`; the page also sends `commit` when the Latin is deleted to empty, TYPING R-19), when the page is hidden (owner 2026-12-02, `docs/PLAN.md` E-4) and on new settings; between commits the caches hold only chunks typed since the last commit. | e2e: the session's cache size is 0 after a commit and after the page is hidden (bench / panel readout), review |
| S-7. No `innerHTML` and no DOM at all in the engine (it runs in the worker). | review, `grep` |
| S-8. Same origin only (F-2); no `eval` / `new Function`; the page's CSP (`worker-src 'self'`) applies. | parity / golden runs block and fail on any foreign request |
| S-9. Parsing model files is defensive: bad `tokenizer.json` ids are a load error (T-7), a bad `abbreviations.tsv` means no abbreviations (F-1); no prototype lookups with typed keys (A-9). | fixture |

---

## 6. Golden tests

**Fixture:** `web/test/engine-golden.json` (data; our own, derived from today's engine on the eval files; credit row in `docs/ATTRIBUTION.md`). **Generator / runner:** `web/scripts/engine-golden.mjs`. Every call runs with the owner's word lists off (§2.16, WL-10).

| Fixture section | Cases | Covers rules |
|---|---|---|
| `tokenize` | 21 | T-1 to T-5 |
| `model` | 35 (28 at k 5 / 5 beams, 7 with other k / beams) | E-1 to E-3, N-1 to N-5, G-1 to G-3, B-1 to B-12, P-2 |
| `steps` | 21 (2 greedy paths, every step) | N-1, E-1 to E-3 (the original model's numbers) |
| `live` | 33 (7 blank -> `idle`) | X-1 to X-4, C-1 to C-4, J-1, A-1 to A-9, L-1 to L-4, I-10 |
| `ime` | 117 (4 eval + 40 stress + 73 own) | I-1 to I-7 and, through them, §2.8 to §2.13 |
| `ime_fake` | 117 | the same rows on the fake model: order and tie rules without ONNX numerics |
| `ime_settings` | 41 | §1.4 settings, C-5; A-6 and L-2 at k 1 (`k1/i-abbr-k1`) |
| **Total** | **385** | |

Own IME rows by kind: punctuation 16, chunk boundaries 13, abbreviations 12 (+ 2 look-alikes), numbers 10, Latin 8, case 3, Khmer input 2, unknown / special / symbols 6, one 168-character word.

What each section holds (one case per line, ids are stable names):

| Section | One case = | Through (§1.3) |
|---|---|---|
| `tokenize` | text -> ids | `encode` |
| `model` | text, k, beams -> greedy (5/5 only) and top-k with scores | `greedy`, `topK` |
| `steps` | text, prefix -> vocab size, log-prob of `</s>`, top 5 (id, log-prob) | `logProbsAfter` |
| `live` | text -> fresh engine's candidates; fresh session's #1, top-5 after the pause, `commitBest` (or `idle`) | `direct`; `settings`, `update`, `commitBest` |
| `ime` | TSV row -> quick, top1, top-5, segments (eval.py procedure, fresh engine per row) | `eval` |
| `ime_fake` | the same rows on the fake model `fnv1a-v1` (ties everywhere: tests order and tie rules without ONNX numerics) | `eval` with `fake` |
| `ime_settings` | 10 rows × 4 settings (3 beams + 4-word chunks, 1 beam, k 3, greedy only), and `nh aba` at k 1 (an abbreviation with one candidate) | `eval` with `settings` |

Inputs: `docs/eval/real_chat.tsv` and `context.tsv` (4 rows), `web/parity/stress.tsv` (40 rows; 41 with the context row, the parity stress set), and our own cases in the generator: punctuation commits, chunk boundaries at 1/5/6/7/11/12/13/18/19/24/25/60 words, abbreviations, numbers, Latin, case, Khmer input, unknown characters, empty, blank, edge whitespace and a 168-character word. TSV cells are trimmed, so IME rows cannot start or end with whitespace; those inputs are in `live`.

| Command | What |
|---|---|
| `node web/scripts/engine-golden.mjs` | Build, then rebuild the fixture from the engine in `dist/` (today: the port) |
| `node web/scripts/engine-golden.mjs --check` | Type the fixture's **own** inputs again (never today's eval files) and compare every field, inputs first; table on stdout, fresh results in `web/out/engine-golden-check.json`. Floats exact (`--tol 1e-5` only across machines) |
| `… --check --only ime_fake` | Only the named sections (comma list) |
| `… --check --worker '<regex>' --model-url models/<folder>/ --gate top1` | Another worker file in `dist/assets/` and another model folder |

**Runner plan for the new engine** (same way `npm run parity` works: built site, `vite preview`, headless Chromium, foreign requests blocked, page errors fail):

| Gate | Engine + model | Must hold |
|---|---|---|
| G-same-logic | new + fake model (`--check --only ime_fake`; the worker still loads the ONNX model first, so the new engine's load must work) | `ime_fake` identical, every field |
| G-same | new + original int8 (full-prefix path, K-10) | **every** section identical (`--gate all`; floats exact on the same machine, `--tol` only across machines) |
| G-kv | new + KV model | `tokenize` and `ime_fake` identical; `ime` top-1 ≥ 99% (PLAN W2), every other difference listed (`--gate top1`). Also compare, as data, with the Python KV loop's eval output that `model-io.md` names as its parity reference (native ORT vs wasm differences reported, like `npm run parity`) |
| G-glue | new engine in the page | `npm run parity` PASS and `npm run e2e` PASS, unchanged scripts |

The fixture is frozen at the port's last commit (`meta.engine_sources` holds the SHA-256 of the files that produced it). One exception: its `settings.ts` hash is `5250993`'s (`eb3152a3`), the version that typed the row `k1/i-abbr-k1`, while the other 384 rows were made with `eb29fcfd` (`e9b8c63`); `DEFAULT_SETTINGS` and `WARMUP_TEXT` are the same in both, so no output changes. After step 3 it cannot be rebuilt from the old engine; a later intended output change (W3 overlap, P-1, P-2) is a new fixture file with the owner's approval and a `docs/BENCHMARKS.md` row, never an output change in this one. Determinism: same sources + same model + same browser build -> same bytes (two runs on 2026-12-02 compared with `cmp`: identical). The row `k1/i-abbr-k1` (E3b, 2026-12-02) came in through the fixture itself: its input was added, `--check` typed it on today's port and the fresh results (`--check-out`) became the fixture, every other row unchanged. The generator's lists do not have it (the generator is E3's to change), so a rebuild from the lists leaves it out; after step 3 the fixture is not rebuilt anyway. A run takes about 2.5-3.5 minutes. Produced on Apple M4; other CPUs are expected to give the same WebAssembly results, which the first `--check` on another machine confirms.

---

## 7. Clean-room note (for step 2)

| The implementer may read | Must not open (the code to "learn from, copy nothing") |
|---|---|
| This file, `docs/model-io.md`, `docs/SECURITY.md`, `docs/PLAN.md`, `docs/BENCHMARKS.md` | `web/src/engine/tokenizer.ts`, `model.ts`, `live.ts`, `ime.ts`, `kt.ts` (also through `git log -p`, `git show`, blame or old branches) |
| The model files, `tokenizer.json`, `abbreviations.tsv`, `model.json` | `android/` (all of it: `MiniModel.kt`, `LiveEngine.kt`, `AkkharaIME.kt`, tests) |
| The glue: `worker.ts`, `client.ts`, `protocol.ts`, `settings.ts`, `bench.ts`, `stats.ts`, `evalrun.ts`, `fake.ts`, `ort.ts`, `paths.ts`, `index.ts` | All of `tools/model/` (`mini_model.py`, `live_engine.py`, `ime_sim.py`, `ktcompat.py` are Python ports of the same code; `eval.py`, `bench.py`, `test_abbreviations.py` drive them); `web/parity/fake_reference.py` |
| `session.ts` and `web/src/ui/composer.ts`: **for their interface only**. Both are credited ports of `AkkharaIME.kt`'s typing loop that stay as glue; copy none of their logic into the engine (the engine needs only §1.5 and §2.12) | The `Learned from` column's targets: they are for the reviewer |
| The rest of `web/src/ui/*`, `web/src/parity.ts`, `web/scripts/*.mjs`, `web/parity/stress.tsv`, `make_refs.sh`, the golden fixture and its generator | |

`docs/model-io.md` points at Python code in `tools/model/` (reference loop, parity scripts): read the contract text, never those files; `tools/model/kv.SHA256SUMS` is data and may be read. When the spec is unclear: ask the lead (who asks the owner), never peek. The new engine's files carry our own header (no "ported from"), keep the model credit, and add no third-party code without a `docs/ATTRIBUTION.md` row first (hard rule 6).

---

## 8. Owner decisions (2026-12-02)

The owner took the lead's defaults on all six questions ("Take the lead's defaults on all 6 questions"); `docs/PLAN.md` E-1 to E-6 record the same.

| # | Question | Decision | Where it lands |
|---|---|---|---|
| 1 | Model hash check: every load, or first download only? | Every load if step 2 measures it at ≤ 40 ms, else first download only | S-4; `docs/SECURITY.md` question 4 / G4 |
| 2 | The "better" targets in §4 | Accepted as written | §4 |
| 3 | Keep a full-prefix path for the original model | Yes: exact "same" proof and the A/B view | K-10, §6 G-same |
| 4 | Typed text in the caches | Emptied on every commit, when the page is hidden (owner: "Yes, clear when hidden", PLAN E-4) and on new settings | C-4, S-6, §1.2 `commit`, `commitBest`, `forget` |
| 5 | Quirks of §2.15 | All kept in v1; any fix later is its own measured change | §2.15 |
| 6 | A/B view after step 3 | Stays after the old engine is deleted, as (new engine + original) vs (new engine + KV) (PLAN E-6) | §3 |
