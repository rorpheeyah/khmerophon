# ByT5-Small vs akkhara-mini (desktop eval, EVAL ONLY)

> **Eval only.** `muyleanging/Akkhara-ByT5-Small-Khmer` (Ing Muyleang, Apache-2.0, fine-tuned from google/byt5-small,
> 299.6M parameters) is measured here under the owner's exception to hard rule 4 (2026-12-02: "Yes, measure it";
> evaluation only). It is never shipped: its weights and exports are not in `web/`, the app, CI or git. Weights come
> only from `model.safetensors` at the pinned commit `5fe44e3` (never `main`), no pickle files, no `trust_remote_code`;
> the SHA-256 of every downloaded and produced file is in `tools/model/byt5.SHA256SUMS`. The rows below that name
> ByT5 all fall under this exception.

Question (owner, 2026-12-02): the author's card says ByT5-Small is more accurate. How much accuracy does a 17x bigger
model buy, and what does it cost?

## In short

| | akkhara-mini KV int8 (ours) | ByT5-Small int8 KV | ByT5 vs Mini |
|---|---|---|---|
| Dictionary sample, 800 inputs: top-1 / top-5 | 266 / 404 (33.2% / 50.5%) | 287 / 421 (35.9% / 52.6%) | **+2.6 / +2.1 points** (top-1 p = 0.035) |
| Dictionary sample: CER top-1 | 17.26% | 14.87% | -2.4 points |
| Our labelled chat rows (3 + 1) | 4/4 | 3/4 (misses `ng`, right answer is #3) | no gain shown |
| Size (encoder + decoder) | 18.5 MB | 301.1 MB | 16x |
| RAM peak during load | 130 MB | 1,072 MB | 8x |
| Per letter key, desktop 1 thread: #1 / top-5 p50 | 2.9 / 5.7 ms | 45.6 / 106.5 ms | 16x / 19x slower |
| Browser estimate (wasm, 1 thread): top-5 per letter key | ~17 ms measured (E2 row) | ~0.8 s (estimate) | far over the 30 / 60 ms target |

A small, real accuracy gain on dictionary words, none visible on chat (too few rows to tell), at 16x the size and
10-19x the time on desktop. **Recommendation: (a) keep it as a ceiling to re-measure once the real chat set exists
(PLAN B2); (b) a teacher only after owner + lawyer answers (⚖️, nothing decided here); (c) no; not (d).**

## Reproduce

```bash
bash tools/model/run_byt5.sh
```

One command from a clean checkout, ~25 min on an Apple M4: Mini original (`scripts/get_model.sh`), Mini KV
(`tools/model/run_export.sh`, checked against `kv.SHA256SUMS`), ByT5 export (`tools/model/export_byt5.py`, 1.2 GB
download once, checked against `byt5.SHA256SUMS`), accuracy of all four models (`compare_byt5.py`, ~17 min), desktop
speed at 1 thread and default threads (`bench.py`, ~3.5 min), the wasm step (`bench_kv_web.mjs`; needs
`cd web && npm ci --ignore-scripts`). Parts: `run_byt5.sh accuracy | speed | web`. Every output goes to
`tools/model/out/byt5/` (git-ignored). Settings everywhere: 5 beams, top-5, 6-word chunks, the keyboard's Sing-mode
rules (`ime_sim.py`), akkhara-mini's abbreviation table for every model (same engine, only the model differs),
KleidiAI off, ORT 1.32.0 CPU. The Mini rows of `run_eval.sh` and `parity_kv.py` are byte-identical to before this
change.

## Comparison

Apple M4 (10 cores, 16 GB), 2026-12-02, commit `5cea83f`, all runs in one session on an otherwise idle machine; the
three wasm rows come from a later run at `162dd52` (`bench_kv_web.mjs` with a warm-up session).
"Default threads" = ORT's own choice.

| | Mini original int8 | Mini KV int8 | ByT5 fp32 KV | ByT5 int8 KV |
|---|---|---|---|---|
| Parameters | 17.8 M | 17.8 M | 299.6 M | 299.6 M |
| Size MB (encoder + decoder) | 18.5 | 18.5 | 1,201.3 (870.8 + 330.5) | 301.1 (218.1 + 83.0) |
| Real chat (`real_chat.tsv`, 3 rows) top-1 / top-5 | 3 / 3 | 3 / 3 | 3 / 3 | 3 / 3 |
| Context (`context.tsv`, 1 row) top-1 / top-5 | 1 / 1 | 1 / 1 | 0 / 1 | 0 / 1 |
| Stress set (40 rows, no expected): top-1 same as Mini KV | 40/40 | - | 33/40 | 33/40 |
| Dictionary sample (800): top-1 | 263 (32.9%) | 266 (33.2%) | **295 (36.9%)** | 287 (35.9%) |
| Dictionary sample: top-5 | 401 (50.1%) | 404 (50.5%) | **425 (53.1%)** | 421 (52.6%) |
| Dictionary sample: greedy #1 while typing | 255 (31.9%) | 255 (31.9%) | **289 (36.1%)** | 280 (35.0%) |
| Dictionary sample: CER top-1 / greedy | 17.40% / 17.96% | 17.26% / 17.89% | **14.24% / 14.65%** | 14.87% / 14.93% |
| #1 per letter key p50 / p95 ms, 1 thread | 4.2 / 8.3 | **2.9 / 4.4** | 142.9 / 230.5 | 45.6 / 70.3 |
| #1 per letter key, default threads | 5.1 / 7.3 | **3.9 / 6.3** | 107.2 / 171.4 | 39.4 / 62.8 |
| Top-5 per letter key p50 / p95 ms, 1 thread | 16.8 / 41.8 | **5.7 / 9.6** | 347.0 / 517.7 | 106.5 / 160.3 |
| Top-5 per letter key, default threads | 12.6 / 27.7 | **6.9 / 11.4** | 174.3 / 255.9 | 66.7 / 99.6 |
| Full sentence top-5, fresh engine p50 / p95 ms, 1 thread | 26.6 / 30.5 | 7.7 / 8.1 | 492.8 / 525.3 | 154.5 / 160.9 |
| Decoder step mean ms, 1 / 5 beams, 1 thread | 0.44 / 1.87 (no cache) | 0.29 / 0.46 | 5.14 / 10.98 | 1.54 / 3.54 |
| Decoder steps per letter key (1 + 5 beams) | - | 8.7 + 9.3 | 22.1 + 26.5 | 22.3 + 25.4 |
| Encoder call mean ms, 1 thread (2 per letter key) | 0.83 | 0.74 | 37.37 | 11.05 |
| Load ms (median of 5 fresh processes), 1 thread | 66 | 83 | 686 | 275 |
| RAM peak MB during the load (fresh process; includes the model file bytes read before the sessions are built, ~300 MB of ByT5 int8's) | 118 | 130 | 4,033 | 1,072 |
| ONNX Runtime Web (Node, wasm, 1 thread): cached step p50 ms, 5 / 1 beams | - | 2.13 / 0.92 | - | 22.12 / 10.05 |
| wasm: decoder ms per Khmer letter (5 beams; ByT5 = 3 byte steps) | - | 2.13 | - | 66.36 |
| wasm: encoder run, 30 ids / session create (enc + dec, after a warm-up) ms | - | 15.1 / 45 + 106 | - | 260.6 / 115 + 138 |
| Accuracy run, 800 + 44 rows, default threads | 53 s | 20 s | 601 s | 278 s |

Per letter key = the keyboard typing the 3 `real_chat.tsv` sentences one key at a time (28 letter keys, median of 5
passes; `bench.py`). Steps per key: a Khmer letter is 3 UTF-8 bytes, so ByT5 runs ~2.7x as many decoder steps as the
Mini for the same text (English and digits are 1 byte), each 7.7x slower at 5 beams.

**Browser / phone estimate.** In wasm a ByT5 cached step is 10.4x a Mini step and a Khmer letter needs 3 of them
(31x per letter); the encoder is 17x. With the desktop counts per letter key (1 encoder run + ~25 five-beam steps for
top-5; 1 + ~21 one-beam steps for #1), in ms: top-5 ≈ 261 + 16 + 25 x 22 ≈ **0.8 s per key**, #1 ≈ 261 + 16 + 20 x 10
≈ **0.5 s**; a full 6-word chunk (~75 byte steps) ≈ 1.9 s. (The same estimate gives the Mini KV 37 ms top-5, where the
browser engine measured 16.7 ms p50: the estimate is rough, the ratio is not.) Targets (`docs/ENGINE.md` §4): #1 ≤ 10 /
20 ms, top-5 ≤ 30 / 60 ms. A phone is slower than an M4 and a 301 MB download plus ~1 GB of RAM rules out most phones
before speed does. ByT5 does not fit the browser or the phone.

## Accuracy in detail

**Paired, dictionary sample, Mini KV vs ByT5** (same 800 inputs; exact McNemar test on the rows where only one is right):

| | only Mini KV right | only ByT5 right | p (two-sided) | Top-1 difference, 95% CI |
|---|---|---|---|---|
| ByT5 int8, top-1 | 35 | 56 | 0.035 | +2.6 points (+0.3 .. +5.0) |
| ByT5 int8, top-5 | 38 | 55 | 0.097 | |
| ByT5 int8, greedy #1 | 36 | 61 | 0.014 | |
| ByT5 fp32, top-1 | 34 | 63 | 0.004 | +3.6 points (+1.2 .. +6.0) |
| ByT5 fp32, top-5 | 36 | 57 | 0.038 | |

Top-1 against the dictionary, Mini KV vs ByT5 int8: both right 231, only ByT5 56, only Mini 35, both wrong with the
same output 160, both wrong with different outputs 318. That last group is large because the sample's
"expected" is approximate (below).

**Single words vs phrases** (the sample is 400 single words, then 400 phrases of 2-6 words):

| | Mini original | Mini KV | ByT5 fp32 | ByT5 int8 |
|---|---|---|---|---|
| 400 single words: top-1 / top-5 / CER | 226 / 320 / 16.20% | 228 / 320 / 16.12% | 246 / 317 / 12.78% | 240 / 317 / 13.96% |
| 400 phrases: top-1 / top-5 / CER | 37 / 81 / 17.71% | 38 / 84 / 17.54% | 49 / 108 / 14.61% | 47 / 104 / 15.11% |

ByT5 helps most on phrases (top-5 84 -> 104); on single words its top-5 is the same and only the #1 order improves.

**int8 costs ByT5 more than it costs the Mini.** ByT5 int8 vs fp32: top-1 identical on 644/800 (80.5%); the Mini's
KV int8 vs its original int8: 757/800. Net, int8 loses ByT5 8 correct rows (17 only fp32, 9 only int8; p = 0.17) and
0.6 points of CER. Per-channel or static quantisation might keep more; not tried (eval only).

## Rows where ByT5 int8 and Mini KV differ

Our files (`docs/eval/*.tsv`, `web/parity/stress.tsv`): 41 of 44 rows differ in top-1, greedy #1 or the top-5 list.
Dictionary sample: 799 of 800 differ in at least the top-5 list; those rows are listed only in the git-ignored
`tools/model/out/byt5/rows.md` (Wiktionary text, CC BY-SA 4.0: counts only here).

**Top-1 or greedy #1 differs: 8 rows**

| Row | Input | Expected | Mini KV top-1 | ByT5 int8 top-1 | ByT5 fp32 top-1 | Greedy #1 Mini KV | Greedy #1 ByT5 int8 |
|---|---|---|---|---|---|---|---|
| context.tsv:2 | mae ng ov | ម៉ែនិងឪ | ម៉ែនិងឪ ✓ | ម៉ែនឹងឪ ✗ (expected is #3 of its top-5) | ម៉ែនឹងឪ | ម៉ែនិងឪ | ម៉ែនឹងឪ |
| stress.tsv:5 | NH TV PSAR | - | ខ្ញុំ TV PSAR | NH TV PSAR | NH TV PSAR | ខ្ញុំ TV PSAR | NH TV PSAR |
| stress.tsv:14 | theanakear aba | - | ធនាគារ aba | ធានាគារ aba | ធានាគារ aba | ធនាគារ aba | ធានាគារ aba |
| stress.tsv:27 | nh rean english | - | ខ្ញុំរៀនឯង lish | ខ្ញុំរៀនអង់គ្លេស | ខ្ញុំរៀនអង់គ្លេស | ខ្ញុំរៀនឯង lish | ខ្ញុំរៀនអង់គ្លេស |
| stress.tsv:33 | nh sok sabay 😀 | - | ខ្ញុំសុខសប្បាយ | ខ្ញុំសុខសប្បាយ😀 | ខ្ញុំសុខសប្បាយ😀 | ខ្ញុំសុខសប្បាយ | ខ្ញុំសុខសប្បាយ😀 |
| stress.tsv:34 | nh tv psar (no-break space after `nh`) | - | ខ្ញុំ ទៅផ្សារ (plain space) | ខ្ញុំ ទៅផ្សារ (keeps the no-break space) | the same as int8 | as top-1 | as top-1 |
| stress.tsv:35 | nh tv ផ្សារ | - | ខ្ញុំទៅពិសោធន៍ | ខ្ញុំទៅផ្សារ | ខ្ញុំទៅផ្សារ | ខ្ញុំទៅៈ | ខ្ញុំទៅផ្សារ |
| stress.tsv:41 | mae ng ov tv psar ng tinh trey | - | ម៉ែនិងឪទៅផ្សារហ្នឹងទិញត្រី | មេនឹងឪទៅផ្សារហ្នឹងទិញត្រី | មេនឹងឪទៅផ្សារហ្នឹងទិញត្រី | ម៉ែនិងឪទៅផ្សារហ្នឹងទិញត្រី | មេនឹងឪទៅផ្សារហ្នឹងទិញត្រី |

Reading (no expected for the stress rows, so this is a reading, not a score): ByT5 handles what a byte model can see
and a character vocabulary cannot: Khmer already in the input (`ផ្សារ`), an emoji, the English word `english`, an
upper-case line left as typed. It is worse on the ambiguous chat word `ng` (`និង` "and" -> `នឹង`), and writes
`ធានាគារ` for "bank" where the Mini writes the standard `ធនាគារ`. fp32 and int8 have the same top-1 on all 8 (greedy
differs on stress.tsv:33, where fp32 writes `ខ្ញុំសុខសប្បាយ!!`).

**Same top-1 and greedy #1, different top-5 list: 33 rows** (the column = how many of the 5 candidates both lists share)

| Row | Input | Top-1 (both) | In both top-5 lists |
|---|---|---|---|
| real_chat.tsv:2 | nh tv psar | ខ្ញុំទៅផ្សារ | 4 of 5 |
| real_chat.tsv:3 | sok sabay te | សុខសប្បាយទេ | 2 of 5 |
| real_chat.tsv:4 | tos nham bay | តោះញ៉ាំបាយ | 3 of 5 |
| stress.tsv:2 | nh jg tv sala rean | ខ្ញុំចង់ទៅសាលារៀន | 1 of 5 |
| stress.tsv:3 | knhom jong tov sala rean | ខ្ញុំចង់ទៅសាលារៀន | 1 of 5 |
| stress.tsv:4 | nh tv psar | ខ្ញុំទៅផ្សារ | 4 of 5 |
| stress.tsv:6 | Sok Sabay Te | សុខសប្បាយទេ | 2 of 5 |
| stress.tsv:7 | nh  tv   psar | ខ្ញុំទៅផ្សារ | 4 of 5 |
| stress.tsv:8 | nh jg tv sala rean jea muy mit pheak nh | ខ្ញុំចង់ទៅសាលារៀនជាមួយមិត្តភក្តិខ្ញុំ | 3 of 5 |
| stress.tsv:9 | thngai nis nh rovul nas min ban tv tver kar te | ថ្ងៃនេះខ្ញុំរវល់ណាស់មិនបានទៅធ្វើការទេ | 4 of 5 |
| stress.tsv:10 | bong eng nham bay nov ponman haey bong srolanh oun nas | បងឯងញ៉ាំបាយនៅប៉ុន្មានហើយបងស្រឡាញ់អូនណាស់ | 1 of 5 |
| stress.tsv:11 | kh nham bay nov phteah jea muy kruosar thngai nis haey nh sok chet nas | ក្រុមហ៊ុនញ៉ាំបាយនៅផ្ទះជាមួយគ្រួសារថ្ងៃនេះហើយខ្ញុំសុខចិត្តណាស់ | 3 of 5 |
| stress.tsv:12 | nh tv aba | ខ្ញុំទៅ aba | 3 of 5 |
| stress.tsv:13 | nh rean nov rupp | ខ្ញុំរៀននៅ rupp | 2 of 5 |
| stress.tsv:16 | nh tver kar nov mptc haey | ខ្ញុំធ្វើការនៅ mptc ហើយ | 2 of 5 |
| stress.tsv:18 | nh tv cadt rean | ខ្ញុំទៅ cadt រៀន | 2 of 5 |
| stress.tsv:19 | sok sabay te? | សុខសប្បាយទេ? | 2 of 5 |
| stress.tsv:20 | nh tv psar, bong tv na? | ខ្ញុំទៅផ្សារ, បងទៅណា? | 4 of 5 |
| stress.tsv:21 | "hello" nh | "hello" ខ្ញុំ | 3 of 5 |
| stress.tsv:22 | ot te! | អត់ទេ! | 2 of 5 |
| stress.tsv:23 | nh tv ? | ខ្ញុំទៅ? | 2 of 5 |
| stress.tsv:25 | a.b | អ.b | 2 of 5 |
| stress.tsv:26 | nh tv aba. | ខ្ញុំទៅ aba. | 3 of 5 |
| stress.tsv:28 | ok bong | ok បង | 1 of 5 |
| stress.tsv:29 | hello sok sabay te | hello សុខសប្បាយទេ | 1 of 5 |
| stress.tsv:30 | nh mean 2 nak | ខ្ញុំមាន២នាក់ | 4 of 5 |
| stress.tsv:31 | tlai 5000 riel | ថ្លៃ៥០០០រៀល | 2 of 5 |
| stress.tsv:32 | nh tv @ psar | ខ្ញុំទៅ@ផ្សារ | 1 of 5 |
| stress.tsv:36 | nh ot deng te | ខ្ញុំអត់ដឹងទេ | 2 of 5 |
| stress.tsv:37 | bong nham bay nov | បងញ៉ាំបាយនៅ | 2 of 5 |
| stress.tsv:38 | tos tv nham kafe | តោះទៅញ៉ាំកាហ្វេ | 1 of 5 |
| stress.tsv:39 | oun srolanh bong | អូនស្រឡាញ់បង | 3 of 5 |
| stress.tsv:40 | ng | និង | 2 of 5 |

Identical in every field: 3 stress rows (15, 17, 24). Full top-5 lists of every row: `tools/model/out/byt5/compare.md`.

## How the export was checked

`tools/model/export_byt5.py` (the pinned export venv, `tools/model/requirements-export.txt`; no new package):

| Check | Result |
|---|---|
| Source | commit `5fe44e3` (last modified 2026-11-11); 5 files, each SHA-256 checked (`model.safetensors` = the Hugging Face LFS oid `992c352e…`, 1,198.6 MB); a pickle file in the folder stops the export, `torch.load` is blocked, no `trust_remote_code`, offline after the download |
| Weights load | `tie_word_embeddings=False`: the file has its own `lm_head.weight` (cosine -0.02 to `shared.weight`). Read as written, transformers 4.57.6 would tie the two and rescale the logits: the card's examples then come out as `yyyy…` or a blank instead of Khmer (checked on every export run; the script's output table shows them). Why: `docs/model-io-byt5.md` |
| Model card examples, with the card's own call (5 beams, 5 returned, 128 new tokens) | #1 = the card's output, 3/3 |
| Byte tokenizer (`tools/model/byte_model.py`) vs transformers' `ByT5Tokenizer` from the same `tokenizer_config.json` | same ids and text on 45/45 inputs plus special and cut-byte cases; offset 3, vocabulary 384, `<extra_id_*>` = 259..383 as in `added_tokens.json` |
| Optimum's check of the 3 fp32 graphs against PyTorch | all close at atol 5e-4 (Optimum's T5 default 1e-5 fails on float rounding in a 300M model: logits max diff 3.1e-4 for the decoder without past, 1.0e-4 with past; `export_byt5.py --atol 1e-5` shows it) |
| ONNX fp32 with our KV loop vs PyTorch, greedy | identical text on 45/45 inputs (card examples, `docs/eval/*.tsv`, stress set) |
| Reproducible | a second run gives byte-identical files (every hash matches `tools/model/byt5.SHA256SUMS`) |
| Cost of the export | 51 s, peak RAM 5.8 GB (`/usr/bin/time -l`; includes the as-written load of the check above) |

Our numbers vs the author's card at `5fe44e3` (held-out test of 7,821 sentences: top-1 57.9% -> 62.0%, CER 4.55% ->
3.73%; real chat 39 sentences: 87% / 95% for both; context 81 vs 80 of 86): the same picture. ByT5 is a few points
better on formal / dictionary text and no better on chat.

## What our eval data can tell (PLAN B2)

- **Real chat: 3 rows, context: 1 row.** No conclusion about chat is possible from 4 rows. The one context row
  ByT5 misses is a single `ng` case. The author's own 39 real-chat sentences show no gain either, which is consistent
  but not ours.
- **Stress set: 40 rows, no expected.** It shows behaviour (above), not accuracy.
- **Dictionary sample: 800 rows, an approximate expected.** The dictionary's Khmer is one spelling per word, phrases
  are random words glued without spaces (not real sentences, no context), and the romanisation is the dictionary's,
  not chat. Hence the low absolute scores (33-37% top-1) and the 318 rows where both models are wrong differently.
  The *difference* between models is still meaningful (paired test above), but only for this kind of input.
- So the measured gain, +2.6 points top-1 for int8, is a dictionary-word gain with a 95% interval of +0.3 to +5.0
  points. Whether chat gains anything needs `real_chat.tsv` with 100+ real sentences (B2). Then re-run
  `bash tools/model/run_byt5.sh accuracy` (17 min).

## Recommendation

| Use | Verdict | Why |
|---|---|---|
| **(a) Ceiling only** | **yes** | The best Akkhara model available gains 2.6-3.6 points top-1 on dictionary words at 17x the parameters. The Mini is close to the ceiling of this approach and data, so model size is not where the next gain is: context, data and the engine are. Keep `run_byt5.sh` as the ceiling check and re-run it when B2 lands. |
| **(b) Teacher for our v2 model** | ⚖️ **owner + lawyer; nothing decided** | Technically useful (better on 56 vs 35 of the words where they differ, better on phrases). Open: `docs/OWN_MODEL.md` decision 5 says no model-generated pairs today (owner default); **L6** (does labelling our data with a model make ours a derivative? asked for akkhara-mini, same question here); **L2** (ByT5 was trained on `muyleanging/Akkhara-Sing-Khmer`, CC BY-SA 4.0 incl. Wikipedia-derived text: does ShareAlike reach its outputs?); **L3** (that dataset's MADLAD-400 / CC-100 parts); **L9** (the dataset is gated and asks for credit and citation); the card says the pairs were "generated, cleaned and checked by the author with AI tools", so the terms of those tools are a further question for the lawyer. Training at all also waits for the rule 4 change (decision 2, after the decision point). |
| **(c) Optional "accurate" mode on desktop** | **no, not now** | Our only desktop surface is the web playground, where ByT5 would be a 301 MB download, ~1 GB of RAM and ~0.8 s per key. Natively it costs 10-19x the time per key for +2.6 points on dictionary words and no shown gain on chat. Shipping it would also need a new owner decision on rule 4 (this exception is evaluation only). Worth asking again only if B2's real chat set shows a much larger gap. |
| **(d) Not useful** | no | It is useful as (a). |

**For the owner to decide:**
1. Keep ByT5-Small as an eval-only ceiling and re-run it when `real_chat.tsv` has 100+ rows (B2)? (lead's default: yes)
2. Put "ByT5 as a teacher for v2" on the `docs/OWN_MODEL.md` list next to decision 5, with lawyer questions L2, L3,
   L6, L9 and the AI-tool terms? (lead's default: list it, decide later, no use before the lawyer answers)
