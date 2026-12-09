# Khmerophon

Type Khmer the way you chat: **Sing Khmer → ខ្មែរ**. Type `nh tv psar`, pick `ខ្ញុំទៅផ្សារ`. A small model on your
own device makes the suggestions; nothing you type leaves it.

> **Status: in development, web first.** What works today is the website
> ([rorpheeyah.github.io/khmerophon](https://rorpheeyah.github.io/khmerophon/): a landing page with a live demo) and the
> browser playground ([…/khmerophon/playground/](https://rorpheeyah.github.io/khmerophon/playground/)). The Android keyboard comes after the
> web track and will be **new code**: `android/` holds the upstream Android source, kept as reference only.
>
> Khmerophon is a fork of **[Akkhara Keyboard](https://github.com/MuyleangIng/akkhara-keyboard) by Ing Muyleang**
> (Apache-2.0) and runs his model **[akkhara-mini](https://huggingface.co/muyleanging/Akkhara-Mini-Khmer-ONNX)**.
> The original README is kept in [`docs/UPSTREAM_README.md`](docs/UPSTREAM_README.md).

## The playground

- **Sing Khmer keyboard:** type Latin letters; the #1 suggestion updates on every key and the top-5 follows. Pick one
  with a tap, or with Alt / Option + ← → and Enter; `, . ? " !` and Enter put the chosen one (else the #1) in.
- **ខ្មែរ (NiDA) and English layouts**, switched with the globe key or a shortcut; symbol pages, long-press
  alternatives, emoji.
- **Works offline** after the first visit (service worker).
- **For testing:** an experiment panel (beams, chunk size, top-5 delay, greedy only) with per-key latency; an A/B
  view that runs the engine with the original model and with the KV-cache model side by side on the same input (a
  build without the KV export shows the original model only); a parity check; a Licences view.

## How it works

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/hf/khmerophon-mini-kv/images/architecture-dark.svg">
  <img alt="How a key becomes Khmer with the Khmerophon engine: Sing text, chunks, tokenizer, encoder, decoder with a self-attention cache and a cross-attention cache, search, suggestion bar. Below, the browser: page, engine worker, model check, service worker and model files, all on the device; the public site runs the KV export by default, the original int8 files load when picked; nothing typed leaves the device." src="docs/hf/khmerophon-mini-kv/images/architecture-light.svg" width="100%">
</picture>

The diagram shows the Khmerophon engine (next section):

1. **Chunks.** The Latin you type is cut into chunks of 6 words. Finished chunks keep their top-5 in a cache until
   you commit.
2. **Encoder.** One id per character goes into akkhara-mini's encoder (T5, 6 layers, d_model 384), once per chunk
   text.
3. **Decoder.** The decoder (3 layers) writes the Khmer one letter per step. With our KV-cache export it reads
   only the newest letter: the keys and values of the letters before it are kept (self-attention cache, grows by
   one per step), and so is the encoder side (cross-attention cache, made once).
4. **Search.** Greedy gives the #1 on every key; a 5-beam search gives the top-5. You tap or choose one; a
   punctuation mark or Enter puts in the chosen one, else the #1.

In the browser, the engine runs in a worker with ONNX Runtime Web (WebAssembly, 1 thread). Before the Khmerophon
engine loads a model, it checks every file's size and SHA-256 against pins built into the page.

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

## Speed

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/hf/khmerophon-mini-kv/images/latency-per-key-dark.svg">
  <img alt="Per-key latency in the browser, p50 / p95 ms. #1: first engine (deleted in E3) with the original model 19.1 / 38.9, Khmerophon engine with the original model 19.0 / 38.8, Khmerophon engine with the KV-cache model 11.0 / 17.0. Top-5: 86.1 / 167.3, 79.8 / 158.2, 16.7 / 29.4." src="docs/hf/khmerophon-mini-kv/images/latency-per-key-light.svg" width="100%">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/hf/khmerophon-mini-kv/images/decoder-step-dark.svg">
  <img alt="One decoder step, p50 / p95 ms. 1 beam: 5.45 / 8.84 without the cache, 0.88 / 0.95 with it (6.2 times faster at p50). 5 beams: 24.71 / 41.67 without, 1.98 / 2.26 with (12.5 times faster)." src="docs/hf/khmerophon-mini-kv/images/decoder-step-light.svg" width="100%">
</picture>

"Per key" is the engine's time for the #1 call and for the top-5 call on each letter key while typing the example
sentences (no UI). Through the page (Apple M4, headless Chromium, typing at 120 ms per key, 6 sentences, 92 keys;
row `76f2871`), the Khmerophon engine with the KV export no longer waits for a 200 ms pause before the top-5: it is
on screen 79.0 / 96.5 ms after the last key, against 306 / 336 ms with the pause.
Every run, with its machine and settings: [`docs/BENCHMARKS.md`](docs/BENCHMARKS.md). The charts are drawn from
those rows by [`docs/hf/make_images.mjs`](docs/hf/make_images.mjs).

## Accuracy

The KV export has akkhara-mini's weights, unchanged, so it should suggest what the original suggests. On our checks
it does: the same top-1 on all 44 gated rows and on 757 of 800 dictionary inputs (the rest differ by int8 rounding
per step; Apple M4, Python, ONNX Runtime 1.32.0 CPU, KleidiAI off; row `e2926a3`), and on 116 of 117 keyboard cases
in the browser (Apple M4, headless Chromium, onnxruntime-web 1.31.1 wasm; row `7104144`).

**Our own eval is still small.** Only 4 rows have hand-checked expected Khmer (3 example sentences + 1 context
row). The 40 stress rows have none: they check that the two models agree. The 800 dictionary inputs (400 words +
400 phrases of 2-6 words) take their expected Khmer from the dictionary, only approximately for the phrases. A
real-chat set of 100+ sentences is planned (`docs/PLAN.md` W0). The author's own scores for akkhara-mini are on
[his model card](https://huggingface.co/muyleanging/Akkhara-Mini-Khmer-ONNX); we have not re-run them.

## Privacy and security

Security-by-Default: the safe choice is the default, and a failed check stops instead of falling back.

- **Nothing typed leaves the device.** The playground loads only its own files; its Content-Security-Policy blocks
  every other origin; no analytics, no crash reporting. The Android app will not have the INTERNET permission, and
  password fields will get no suggestions, no storage and no learning.
- **Typed text stays in memory.** By design it is never stored, logged or put in an error (`docs/ENGINE.md` S-5; a
  test that proves it for storage and the console is still a gap, `docs/SECURITY.md` G9). The Khmerophon engine
  empties its caches of typed text on every commit, on new settings and when the page is hidden.
- **Model files are checked.** `scripts/get_model.sh` pins the Hugging Face commit and the SHA-256 of every file;
  the Khmerophon engine checks size and SHA-256 again on every load; the KV export reads weights from safetensors
  only.
- The draft policy is [`docs/SECURITY.md`](docs/SECURITY.md) (its rules bind once the owner approves them).

## The KV-cache export

[`tools/model/export.py`](tools/model/export.py) re-exports akkhara-mini from its `model.safetensors` (pinned
commit) with a KV cache, int8, the two decoders merged into one graph; no retraining. Inputs and outputs:
[`docs/model-io.md`](docs/model-io.md); hashes: [`tools/model/kv.SHA256SUMS`](tools/model/kv.SHA256SUMS). A
Hugging Face model card for it is drafted in
[`docs/hf/khmerophon-mini-kv/README.md`](docs/hf/khmerophon-mini-kv/README.md); whether and where to publish it is
not decided (`docs/PLAN.md`, open decision HF1). The public site runs this export by default: CI makes it and checks
every file against `kv.SHA256SUMS` (PLAN M3); the original int8 files load, and are cached, only when picked in the
playground or run as side A of the A/B view (PLAN M4).

## Run it yourself

Node 24 for the playground; Python 3.13 for `tools/model` (what CI uses).

```bash
bash scripts/get_model.sh
```

```bash
cd web && npm ci --ignore-scripts && npm run model && npm run dev
```

The KV-cache export (Python 3.13, hash-pinned packages):

```bash
bash tools/model/run_export.sh
```

More commands (build, parity, e2e, offline): [`web/README.md`](web/README.md).

## What's in this repo

```
web/                  browser playground (current focus): engine, keyboard layouts, panel, A/B view, offline
tools/model/          KV-cache export, eval, parity, desktop bench (Python)
docs/                 PLAN, ENGINE (engine spec), model-io, BENCHMARKS, SECURITY (draft), ATTRIBUTION, eval data
docs/hf/              Hugging Face card draft, the images above and the script that draws them
scripts/get_model.sh  downloads akkhara-mini at the pinned commit, SHA-256 checked
brand/icons/          Khmerophon icon set, store graphics and their generator
android/              upstream Akkhara Keyboard source (Kotlin), reference only: the app will be new code
CLAUDE.md             rules and map for Claude Code; .claude/ holds its agents and skills
```

Work follows [`docs/PLAN.md`](docs/PLAN.md): web track (W0-W3), then a decision point, then the mobile track. Every
speed or accuracy change gets a before and after row in `docs/BENCHMARKS.md`.

## Credits and licence

- **Code:** Apache-2.0. Khmerophon is a fork of Akkhara Keyboard by **Ing Muyleang** (see [`LICENSE`](LICENSE),
  [`NOTICE`](NOTICE), and the original README in [`docs/UPSTREAM_README.md`](docs/UPSTREAM_README.md)). Khmerophon
  is an independent project; the Apache licence does not cover the Akkhara name or logo, so the fork has its own name.
- **Model:** [akkhara-mini](https://huggingface.co/muyleanging/Akkhara-Mini-Khmer-ONNX) by **Ing Muyleang**,
  Apache-2.0. Our KV-cache export is a derivative of it, same licence.
- **Other parts:** the dictionary (Wiktionary, CC BY-SA 4.0), fonts (SIL OFL 1.1), icons (ISC / MIT), ONNX Runtime
  Web (MIT), emoji data (Unicode License v3): [`docs/ATTRIBUTION.md`](docs/ATTRIBUTION.md) and the playground's
  Licences view.
