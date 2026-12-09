---
license: apache-2.0
base_model: muyleanging/Akkhara-Mini-Khmer-ONNX
base_model_relation: quantized
language:
- km
pipeline_tag: translation
library_name: onnx
tags:
- transliteration
- romanization
- khmer
- sing-khmer
- t5
- onnx
- int8
- kv-cache
- ime
- keyboard
- on-device
---

<!--
DRAFT, not published. Repository name `<owner>/khmerophon-mini-kv` is a placeholder until the owner decides
(account, name, and whether to host this at all: docs/PLAN.md open decisions E2-3 / M3, docs/OWN_MODEL.md decision 8).
Before publishing: NOTICE.txt (written by tools/model/export.py) could also name the modified files; that is the
model-export lane and changes its hash in tools/model/kv.SHA256SUMS.
Images: plain Markdown links to the light PNGs. They carry their own background, so they read on Hugging Face's
light and dark themes. Rebuild them with `node docs/hf/make_images.mjs --png` in the Khmerophon repository.
-->

# khmerophon-mini-kv

**akkhara-mini by Ing Muyleang, re-exported with a KV cache (ONNX, int8).** It turns Sing Khmer (Khmer typed in
Latin letters, `nh tv psar`) into Khmer script (`ខ្ញុំទៅផ្សារ`), on the device.

This is **not a new model and not a retrained one.** The weights are akkhara-mini's, unchanged. Only the ONNX
export is new: the decoder can now keep its keys and values between steps, so it reads one new letter per step
instead of the whole prefix. The model, its training data and its published scores are the work of
**Ing Muyleang**: see [muyleanging/Akkhara-Mini-Khmer-ONNX](https://huggingface.co/muyleanging/Akkhara-Mini-Khmer-ONNX).
Khmerophon made this export for its on-device keyboard and browser playground.

![How a key becomes Khmer with the Khmerophon engine: Sing text, chunks, tokenizer, encoder, decoder with a self-attention cache and a cross-attention cache, search, suggestion bar. Below, the browser: page, engine worker, model check, service worker and model files, all on the device; the public site runs the KV export by default, the original int8 files load when picked](images/architecture-light.png)

## What changed, and what did not

| | akkhara-mini (original int8, commit `0670120`) | This export |
|---|---|---|
| Weights | `model.safetensors`, 17.8M parameters ([his card](https://huggingface.co/muyleanging/Akkhara-Mini-Khmer-ONNX/blob/0670120da6f63c4dcf8a3a1b77aa1dde93b980bc/README.md)) | the same file, **unchanged**; no training of any kind |
| Architecture | T5, 6 encoder + 3 decoder layers, d_model 384, 6 heads × 64, vocabulary 243 (one token per character) | the same |
| Encoder | `encoder.int8.onnx` (opset 17) | `encoder_model.int8.onnx` (opset 18); with the original decoder, results identical to the original on all 800 dictionary inputs (row `e2926a3`) |
| Decoder | `decoder.int8.onnx`: every step re-runs the whole prefix | `decoder_model_merged.int8.onnx`: one graph, two branches (`If` on `use_cache_branch`). Step 1 runs without a cache and returns the cross-attention keys / values; every later step takes only the newest letter plus the cached keys / values |
| Quantisation | dynamic int8 | dynamic int8 with the original files' settings: QInt8 weights, one scale per tensor, MatMul + Gather (`per_channel=False`, `reduce_range=False`) |
| `tokenizer.json`, `abbreviations.tsv` | | unchanged copies (same SHA-256) |
| Size | 18.5 MB | 18.5 MB (10.9 + 7.6 MB) |

**How it was made:** [`tools/model/export.py`](https://github.com/rorpheeyah/khmerophon/blob/main/tools/model/export.py)
in the Khmerophon repository: `T5ForConditionalGeneration` loaded from `model.safetensors` only (a pickle file
stops the export); Optimum 2.1.0 / optimum-onnx 0.1.0, task `text2text-generation-with-past`, opset 18, every graph
validated against PyTorch 2.9.1; ONNX Runtime 1.32.0 `quantize_dynamic`; Optimum `merge_decoders`. Every source
file is fetched from the pinned commit and checked against its SHA-256; every Python package is pinned with its
hash. The output is byte-identical from run to run on the machine it was made on (Mac); a Linux build has not been
compared yet.

**Notice of modification (Apache-2.0 §4(b)).** `encoder_model.int8.onnx` and `decoder_model_merged.int8.onnx` are
modified files: Khmerophon exported them again from akkhara-mini's `model.safetensors` (commit `0670120`), with a
KV cache, re-quantised to int8 and with the two decoders merged into one graph. The weights were not changed.
`tokenizer.json` and `abbreviations.tsv` are unchanged copies of the files at that commit. `NOTICE.txt`, next to
the files, credits akkhara-mini and Ing Muyleang, links the pinned weights and names the export script.

## Files

| File | Bytes | SHA-256 | What |
|---|---|---|---|
| `encoder_model.int8.onnx` | 10,925,379 | `b2eb4db4cafd2a65ed9b1874d04704e3c9112dfca88a0aa4b45d56cbf5937940` | encoder: `input_ids`, `attention_mask` → `last_hidden_state` `[1, S, 384]` |
| `decoder_model_merged.int8.onnx` | 7,596,552 | `1bdca49edca7d7fc6a6b9bebf4a18ea77de2e66e59c0e875688d6aa671bd0c39` | decoder with KV cache, both branches in one graph |
| `tokenizer.json` | 5,866 | `da53503df6597fca5363f0d6912cd50675d55021669ffaf7ca5378a324d37d71` | 243 entries: `<pad>` 0, `</s>` 1, `<unk>` 2, one entry per character |
| `abbreviations.tsv` | 4,217 | `6e00e1f60762cf3c3e2598929453a79fafd23674a94e71aec5eb29d0b792369a` | 46 abbreviations and their Khmer names (a list, not learned) |
| `NOTICE.txt` | 532 | `b95c8b528d87b1248bf6cf5e84f2d7d13a1731698923b3437ace4aa024af693a` | credit, licence, what this export is |

The hashes are the ones in [`tools/model/kv.SHA256SUMS`](https://github.com/rorpheeyah/khmerophon/blob/main/tools/model/kv.SHA256SUMS).
Check them before you load the files; the Khmerophon engine checks size and SHA-256 on every load.

## How to run it

Every input and output, read from the graphs, is in
[`docs/model-io.md`](https://github.com/rorpheeyah/khmerophon/blob/main/docs/model-io.md). The decoder loop in short:

| Step | Feed | Keep |
|---|---|---|
| Per input | encoder once: one id per character (at most 159), then `</s>` (1); mask all 1 | `last_hidden_state` `[1, S, 384]` |
| Step 1 | `input_ids` `[[0]]` (`<pad>`), the encoder output, `encoder_attention_mask` `[1, S]` all 1, `use_cache_branch` = false, the 12 `past_key_values.*` as empty `[1, 6, 0, 64]` tensors | `present.{l}.encoder.*`: the cross-attention cache, for the whole input; `present.{l}.decoder.*`: the self-attention cache |
| Step n ≥ 2 | `input_ids` `[b, 1]` (newest letter of each beam), `encoder_attention_mask` `[b, S]` all 1, `use_cache_branch` = true, the self cache of step n − 1, the step-1 cross cache (batch 1 is fine), `encoder_hidden_states` may be empty `[b, 0, 384]` | `present.{l}.decoder.*`, one letter longer; do not fetch `present.{l}.encoder.*` here (empty placeholders) |
| Beams | before each step, gather every self-cache tensor by parent beam (row i = old row `parents[i]`); never reorder the cross cache; `encoder_attention_mask` needs `b` rows | |

Stop at `</s>` or after 160 steps. Logits are `[b, 1, 243]`; take the last position.

### Python (ONNX Runtime)

`pip install onnxruntime numpy`. Greedy (the #1). Tested with ONNX Runtime 1.32.0 and NumPy 2.5.5 (Apple M4,
KleidiAI off as below):
`nh tv psar` → `ខ្ញុំទៅផ្សារ`, `nh jg tv sala rean` → `ខ្ញុំចង់ទៅសាលារៀន`.

```python
import json

import numpy as np
import onnxruntime as ort

d = "khmerophon-mini-kv"  # a folder with the files above (check their SHA-256 first)
vocab = json.load(open(f"{d}/tokenizer.json", encoding="utf-8"))["model"]["vocab"]
chars = {i: t for t, i in vocab.items()}
opts = ort.SessionOptions()
opts.add_session_config_entry("mlas.disable_kleidiai", "1")  # Apple arm64: the reference numbers have KleidiAI off
enc = ort.InferenceSession(f"{d}/encoder_model.int8.onnx", opts)
dec = ort.InferenceSession(f"{d}/decoder_model_merged.int8.onnx", opts)
names = [o.name for o in dec.get_outputs()]
cached = [n for n in names if ".encoder." not in n]  # steps >= 2: the cross cache outputs are empty placeholders
L = 3  # decoder layers


def greedy(text):
    ids = [vocab.get(c, 2) for c in text][:159] + [1]  # one id per character (2 = unknown), then </s>
    x = np.array([ids], dtype=np.int64)
    mask = np.ones_like(x)
    hidden = enc.run(None, {"input_ids": x, "attention_mask": mask})[0]  # [1, S, 384], once per input

    empty = np.zeros((1, 6, 0, 64), np.float32)
    past = {f"past_key_values.{l}.{side}.{kv}": empty
            for l in range(L) for side in ("decoder", "encoder") for kv in ("key", "value")}
    feed = {"input_ids": np.array([[0]], np.int64), "encoder_hidden_states": hidden,
            "encoder_attention_mask": mask, "use_cache_branch": np.array([False]), **past}  # step 1: [PAD]
    out = []
    for step in range(160):
        fetch = names if step == 0 else cached
        res = dict(zip(fetch, dec.run(fetch, feed)))
        nxt = int(res["logits"][0, -1].argmax())
        if nxt == 1:  # </s>
            break
        out.append(nxt)
        for l in range(L):
            for kv in ("key", "value"):
                past[f"past_key_values.{l}.decoder.{kv}"] = res[f"present.{l}.decoder.{kv}"]  # grows by 1
                if step == 0:  # cross-attention cache: from step 1 only, then reused as is
                    past[f"past_key_values.{l}.encoder.{kv}"] = res[f"present.{l}.encoder.{kv}"]
        feed = {"input_ids": np.array([[nxt]], np.int64),  # only the newest letter
                "encoder_hidden_states": np.zeros((1, 0, 384), np.float32),  # not read in this branch
                "encoder_attention_mask": mask, "use_cache_branch": np.array([True]), **past}
    return "".join(chars[i] for i in out if i > 2)


print(greedy("nh tv psar"))  # ខ្ញុំទៅផ្សារ
```

### Browser (ONNX Runtime Web)

The same loop with `onnxruntime-web` (WebAssembly). The loop was tested in Node 24 with onnxruntime-web 1.31.1
(same outputs as above). Serve the files from your own origin and check each file's SHA-256
(`crypto.subtle.digest`) before you create a session.

```js
import * as ort from 'onnxruntime-web';

ort.env.wasm.numThreads = 1;
const base = './khmerophon-mini-kv/'; // your same-origin copy of the files
const bytes = async (f) => new Uint8Array(await (await fetch(base + f)).arrayBuffer());
const enc = await ort.InferenceSession.create(await bytes('encoder_model.int8.onnx'), { executionProviders: ['wasm'] });
const dec = await ort.InferenceSession.create(await bytes('decoder_model_merged.int8.onnx'), { executionProviders: ['wasm'] });
const vocab = JSON.parse(new TextDecoder().decode(await bytes('tokenizer.json'))).model.vocab;

const cached = dec.outputNames.filter((n) => !n.includes('.encoder.')); // steps >= 2: no cross-cache outputs
const chars = Object.fromEntries(Object.entries(vocab).map(([t, i]) => [i, t]));
const i64 = (xs, dims) => new ort.Tensor('int64', BigInt64Array.from(xs, BigInt), dims);
const f32 = (dims) => new ort.Tensor('float32', new Float32Array(0), dims); // zero-size
const flag = (on) => new ort.Tensor('bool', new Uint8Array([on ? 1 : 0]), [1]);

async function greedy(text) {
  const ids = [...text].map((c) => vocab[c] ?? 2).slice(0, 159).concat(1); // one id per code point, then </s>
  const S = ids.length;
  const mask = i64(ids.map(() => 1), [1, S]);
  const { last_hidden_state: hidden } = await enc.run({ input_ids: i64(ids, [1, S]), attention_mask: mask });

  const past = {};
  for (let l = 0; l < 3; l++) for (const s of ['decoder', 'encoder']) for (const kv of ['key', 'value'])
    past[`past_key_values.${l}.${s}.${kv}`] = f32([1, 6, 0, 64]);
  let feed = { input_ids: i64([0], [1, 1]), encoder_hidden_states: hidden,
    encoder_attention_mask: mask, use_cache_branch: flag(false), ...past }; // step 1 from [PAD]
  const out = [];
  for (let step = 0; step < 160; step++) {
    const res = await dec.run(feed, step === 0 ? dec.outputNames : cached);
    const row = res.logits.data.subarray(res.logits.data.length - 243); // last position, 243 logits
    let next = 0;
    for (let i = 1; i < 243; i++) if (row[i] > row[next]) next = i;
    if (next === 1) break; // </s>
    out.push(next);
    for (let l = 0; l < 3; l++) for (const kv of ['key', 'value']) {
      past[`past_key_values.${l}.decoder.${kv}`] = res[`present.${l}.decoder.${kv}`]; // grows by one
      if (step === 0) past[`past_key_values.${l}.encoder.${kv}`] = res[`present.${l}.encoder.${kv}`]; // kept
    }
    feed = { input_ids: i64([next], [1, 1]), encoder_hidden_states: f32([1, 0, 384]),
      encoder_attention_mask: mask, use_cache_branch: flag(true), ...past };
  }
  return out.filter((i) => i > 2).map((i) => chars[i]).join('');
}

console.log(await greedy('nh tv psar')); // ខ្ញុំទៅផ្សារ
```

A keyboard needs more than this loop: 5-beam search for the top-5, 6-word chunks with a cache, abbreviations.
The Khmerophon engine does all of it (next section); its behaviour is specified in
[`docs/ENGINE.md`](https://github.com/rorpheeyah/khmerophon/blob/main/docs/ENGINE.md).

## Accuracy vs the original

**Our own evaluation is still small.** Only 4 rows have hand-checked expected Khmer: 3 example sentences and 1 context
row. The 40 stress rows have no expected Khmer: they only check that this export agrees with the original. The 800
dictionary inputs (400 single words + 400 phrases of 2-6 words from the Wiktionary spelling list) have expected Khmer
from the dictionary, but for the phrases it is only an approximation (the words joined without spaces). A real-chat
set of 100+ sentences is planned. Every number below is from
[`docs/BENCHMARKS.md`](https://github.com/rorpheeyah/khmerophon/blob/main/docs/BENCHMARKS.md) (row = its commit column).

| Check | Setup | Original int8 | This export | Row |
|---|---|---|---|---|
| Top-1 on the gated rows (3 examples + 1 context + 40 stress rows) | Apple M4, Python, ONNX Runtime 1.32.0 CPU, KleidiAI off; `tools/model/parity_kv.py`; 5 beams, top-5, 6-word chunks | reference | identical on 44 / 44 | `e2926a3` |
| 800 dictionary inputs (not gated): same top-1 as the original | same | reference | 757 / 800 | `e2926a3` |
| 800 dictionary inputs vs the dictionary (phrase targets approximate): top-1 / top-5 / CER | same | 263 / 401 / 17.40% | 266 / 404 / 17.26% | `e2926a3` |
| Keyboard cases in the browser (golden fixture), top-1 vs the original | Apple M4, headless Chromium, onnxruntime-web 1.31.1 wasm, 1 thread, Khmerophon engine | reference | 116 / 117 (99.1%); one differs (`i-number-khmer`) | `7104144` |
| Example sentences: real chat top-1 / top-5, context top-1 | both setups above | 3/3, 3/3, 1/1 | 3/3, 3/3, 1/1 | `e2926a3`, `7104144` |

Why anything differs at all: activations are quantised per call (dynamic int8), so one cached step is not
bit-identical to re-running the whole prefix. It is not the export: the re-exported encoder with the original
decoder gives identical results on all 800 inputs (row `e2926a3`).

**The author's numbers** for akkhara-mini, from
[his model card at commit `0670120`](https://huggingface.co/muyleanging/Akkhara-Mini-Khmer-ONNX/blob/0670120da6f63c4dcf8a3a1b77aa1dde93b980bc/README.md),
on his test sets (we have not re-run them, on either file set): test split (7,821 sentences) top-1 58.1%, top-5
76.6%, CER 4.55%; real chat (39 sentences) 85% / 92%; context words (86 tests) 80% / 99%. They describe the
original model; this export has the same weights, so on our checks above it matches the original on top-1 except
where noted.

## Speed vs the original

![Per-key latency in the browser: #1 p50 / p95 19.1 / 38.9 ms (first engine, deleted in E3, original), 19.0 / 38.8 (Khmerophon engine, original), 11.0 / 17.0 (Khmerophon engine, KV); top-5 86.1 / 167.3, 79.8 / 158.2, 16.7 / 29.4](images/latency-per-key-light.png)

![One decoder step: 1 beam 5.45 / 8.84 ms without the cache, 0.88 / 0.95 ms with it; 5 beams 24.71 / 41.67 ms without, 1.98 / 2.26 ms with](images/decoder-step-light.png)

p50 / p95 in milliseconds. "Per key" = engine time of the #1 call and of the top-5 call for each letter key while
typing the example sentences (the method of `tools/model/bench.py`; no UI; the top-5 timed on every key).

| What | Setup | Original int8 | This export | Row |
|---|---|---|---|---|
| Browser, per key, #1 | Apple M4, headless Chromium (Playwright 1.64.0), onnxruntime-web 1.31.1 wasm, 1 thread; Khmerophon engine; 5 beams, top-5, 6-word chunks | 19.0 / 38.8 | **11.0 / 17.0** | `7104144` |
| Browser, per key, top-5 | same | 79.8 / 158.2 | **16.7 / 29.4** | `7104144` |
| Decoder step, 1 beam | Apple M4, Node 24.21.0, onnxruntime-web 1.31.1 wasm, 1 thread; 30-id input, 30 cached steps | 5.45 / 8.84 | **0.88 / 0.95** (6.2× at p50) | `a365681` |
| Decoder step, 5 beams | same | 24.71 / 41.67 | **1.98 / 2.26** (12.5× at p50) | `a365681` |
| Desktop, per key, #1 | Apple M4, Python, ONNX Runtime 1.32.0 CPU, **1 thread**, KleidiAI off; `tools/model/bench.py`; 5 beams, top-5, 6-word chunks | 4.1 / 7.8 | **2.9 / 4.5** | `e2926a3` |
| Desktop, per key, top-5 | same | 16.5 / 38.5 | **5.8 / 9.7** | `e2926a3` |
| Desktop, per key, #1 | same, ONNX Runtime's **default threads** | 4.7 / 7.5 | 4.7 / 7.9 (no gain: thread overhead on tiny steps) | `e2926a3` |
| Desktop, per key, top-5 | same, default threads | 12.6 / 25.6 | **8.9 / 13.5** | `e2926a3` |
| Load (both sessions built) | desktop, 1 thread | 63 ms | 93 ms (the merged decoder takes longer to build) | `e2926a3` |
| Load (model thread total, cold) | browser, as above | 561 ms | 560 ms | `7104144` |

Not measured yet: Android phones, GPUs, other CPUs.

<!-- engine-section:start -->
### The engine

Khmerophon's web engine (`web/src/engine2/` in the
[Khmerophon repository](https://github.com/rorpheeyah/khmerophon)) is our own code, written clean-room from a
behaviour spec ([`docs/ENGINE.md`](https://github.com/rorpheeyah/khmerophon/blob/main/docs/ENGINE.md)). It
replaced the first web engine, a credited port of the upstream Akkhara Keyboard code, on 2026-12-02 (step E3 in
`docs/PLAN.md`): the port is deleted and this is the playground's only engine (the public site runs it with the
KV-cache export by default; the original int8 files load when picked). The typing loop around it was rewritten as our own code too (E3b, 2026-12-02,
`web/src/engine/typing-session.ts` and `web/src/ui/sing-composer.ts`). It runs akkhara-mini by Ing Muyleang: the original int8 files (full-prefix path) or the
KV-cache export (KV path). What it does differently (the comparison was measured before the switch):

| | First web engine (port, deleted in E3) | Khmerophon engine | Measured (`docs/BENCHMARKS.md` row) |
|---|---|---|---|
| Decoding | every step re-ran the whole prefix | KV path: one new letter per step, keys and values cached | one decoder step 24.71 → 1.98 ms p50 at 5 beams (Node; `a365681`) |
| Encoder side per beam | encoder output copied for every beam on every step | KV path: cross-attention cache at batch 1, never copied; full-prefix path: tiled once per search, not every step | full-prefix path: 424 B allocated by the engine per decoder step (browser, original model; `7104144`); KV path: not measured |
| Encoder runs | 2 per letter key (#1 and top-5 each encoded) | once per chunk text, shared by #1 and top-5 | 0.82 per key (browser, original model; `7104144`) |
| Beam step | full sort of 5 × 243 scores | partial selection, same order | 0.015 ms per beam step outside the decoder (browser, original model; `7104144`) |
| Model files | not checked in the browser | size + SHA-256 of every file on every load, pins built into the bundle; a mismatch stops the load | 8.5 ms original, 8.9 ms KV (browser; `7104144`) |
| Typed text in caches | kept for the page's life | emptied on every commit, on new settings and when the page is hidden | e2e checks (`docs/ENGINE.md` S-6) |

All on Apple M4. Browser = headless Chromium (Playwright 1.64.0), onnxruntime-web 1.31.1 wasm, 1 thread, 5 beams,
top-5, 6-word chunks. Node = Node 24.21.0 with the same onnxruntime-web (wasm, 1 thread), no browser, 30-id input.

Same output: on the original model the Khmerophon engine matched the first one on all 384 golden cases, every field,
before the first one was deleted (browser; `7104144`). Engine time per letter key in the browser (rows `7104144`),
p50 / p95 ms:

| | First engine (deleted in E3) + original | Khmerophon engine + original | Khmerophon engine + KV export |
|---|---|---|---|
| #1 | 19.1 / 38.9 | 19.0 / 38.8 | **11.0 / 17.0** |
| Top-5 | 86.1 / 167.3 | 79.8 / 158.2 | **16.7 / 29.4** |

On the original model the two engines were about as fast on #1 and the Khmerophon engine slightly faster on top-5
(at the switch, same setup, rows `5250993` → `5bfad6a`: #1 p50 20.1 → 19.6 ms, top-5 p50 90.3 → 81.7 ms); the big
gain comes from the KV export, which the Khmerophon engine was built for.
<!-- engine-section:end -->

## Intended use and limitations

**Intended use:** on-device suggestions in a keyboard or input method: the user types Sing Khmer, sees the #1 and
the top-5 and picks one (in Khmerophon, a punctuation mark or Enter puts in the chosen one, else the #1).

**Limitations**

- Everything in [akkhara-mini's card](https://huggingface.co/muyleanging/Akkhara-Mini-Khmer-ONNX) applies: same
  weights, same strengths and gaps. Sing Khmer has no standard spelling and short words depend on context.
- No pass-through: numbers, English words and symbols go to the model like letters, and what comes out is the
  model's choice (`i love you` → `i love យូរ` in our fixture). Upper case can change the result. Characters outside
  the 243-entry vocabulary become `<unk>` and usually vanish.
- One call reads at most 159 characters; longer input is cut without a warning. A keyboard cuts text into chunks
  (Khmerophon: 6 words), so the first word of a chunk does not see the words before it.
- Not bit-identical to the original (dynamic int8 per step): top-1 differs on 43 of our 800 dictionary inputs.
- The top-5 lists can differ between runtimes: browser (wasm) vs native ONNX Runtime gave identical top-5 lists on
  3 / 4 and 36 / 41 rows, and the same top-1 on all of them (row `7104144`).
- Measured on CPU only (Apple M4: native and WebAssembly). Not yet on phones.

**Not for:** standard transliteration or romanisation schemes, translation, or any use where a wrong suggestion
is accepted without a person choosing it.

## Privacy

- The model runs where the files are: no server, no network call per keystroke. Once the files are on the device it
  works offline.
- In the Khmerophon playground nothing typed leaves the page: the site loads only its own files, its
  Content-Security-Policy blocks other origins, there are no analytics, and typed text lives in memory only.
- These files contain no user data. Khmerophon collected none and trained nothing.

## Credit and licence

- **Model:** akkhara-mini by **Ing Muyleang**, Apache-2.0:
  [muyleanging/Akkhara-Mini-Khmer-ONNX](https://huggingface.co/muyleanging/Akkhara-Mini-Khmer-ONNX). How it was
  trained, on what data, and its evaluation: his card. Questions about training go to him.
- **This export:** a derivative work of akkhara-mini, Apache-2.0
  ([licence text](https://www.apache.org/licenses/LICENSE-2.0)); see the notice of modification above and
  `NOTICE.txt`. Made by the Khmerophon project, not by the author of akkhara-mini, and not endorsed by him.
- **Khmerophon** is a fork of [Akkhara Keyboard](https://github.com/MuyleangIng/akkhara-keyboard) by Ing Muyleang
  (Apache-2.0). Images on this card: Khmerophon, Apache-2.0; the Khmer letters in the diagram are outlines of
  Kantumruy Pro (SIL OFL 1.1).

## Citation

This export adds no new model. If you use it, please cite akkhara-mini (the author's citation, unchanged):

```bibtex
@misc{ing2026akkharamini,
  author    = {Ing, Muyleang},
  title     = {Akkhara-mini: a small character-level Sing Khmer to Khmer script transliteration model},
  year      = {2026},
  publisher = {Hugging Face},
  url       = {https://huggingface.co/muyleanging/Akkhara-Mini-Khmer-ONNX}
}
```
