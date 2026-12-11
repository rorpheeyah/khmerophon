# Khmerophon web playground

Type romanized Khmer, get Khmer script, with akkhara-mini running in the browser (ONNX Runtime Web, WebAssembly,
1 thread): by default our KV-cache int8 export of it (same weights, no retraining), the original int8 files
when picked in the Engine panel. Nothing you type leaves the page: the site only loads its own
files, and the built pages carry a Content-Security-Policy that blocks every other origin.

## Commands (run in `web/`, Node 24)

```
npm ci --ignore-scripts     # exact versions from package-lock.json
npm run model               # fill public/models/akkhara-mini/ and akkhara-mini-kv/ (see below)
npm run dev                 # http://localhost:5173/          (base "/"; the playground at /playground/)
npm run build               # type check + dist/              (base "/khmerophon/", GitHub Pages)
npm run preview             # serve dist/ at http://localhost:4173/khmerophon/ (playground: …/khmerophon/playground/)
npm run parity:refs         # Python references (needs tools/model/.venv: bash tools/model/run_eval.sh once)
npm run parity              # build, then headless Chromium vs the Python references; exit 1 on a gated mismatch
npm run e2e                 # build, then the playground end to end (typing, panel, offline); exit 1 on a failure
npm run loading             # build, then the model's load stages, view switches and main-thread long tasks
npm run contrast            # every accent preset on the page colours, light and dark (>= 4.5:1); exit 1 on a miss
node scripts/bench-typing.mjs   # build, then the typing UI's main-thread cost per key (docs/BENCHMARKS.md)
node scripts/eval-sets.mjs --tsv name=rows.tsv --variant 'off={"englishWords":"off","preferred":false}' --variant 'on={}'
                                # top-1 / top-5 of the web engine on any TSV (sing, expected), word lists off and on
```

`npm run parity -- --no-build` and `npm run e2e -- --no-build` reuse `dist/` (CI runs both after one build).

`KHMEROPHON_BASE=/other/ npm run build` changes the base path (forks, custom domain).

## Main view

Follows the keyboard's Sing mode (`docs/TYPING.md`). The Latin you type stays underlined in the
Khmer output; the #1 updates on every key (greedy), the top-5 too with the KV-cache model (the default; after a
200 ms pause in typing with the original model).

| You do | What happens |
|---|---|
| letters, space inside the Latin | the Latin grows; the model runs |
| space with an empty input | a literal space goes into the text |
| `, . ? " !` or Enter | the #1 for the Latin goes in (computed now if not on screen yet), then the mark; Enter with an empty input = new line |
| tap a suggestion (or Alt / Option + ← → to choose, then Enter) | it replaces the Latin; "keep as typed" puts the Latin in as it is |
| Backspace with an empty input | deletes the last character of the text |
| paste | the same rules, character by character |
| Copy | puts the Latin still typed in as its #1, then copies the whole text ("Copied" for 1.6 s) |

On a phone the top-5 is one row you swipe, like the keyboard's candidate bar, so the text, the #1 and the
input stay above the on-screen keyboard. The **experiment panel** (collapsed on phones) changes beam size,
chunk size, top-5 delay and greedy-only live (a new engine session, empty chunk cache), shows #1 and top-5
latency per key (samples, p50/p95, last; bar charts of recent keys with p50/p95 lines and a mark where the
settings changed; Reset) and the model load steps.

## Offline

The build writes `dist/sw.js` (template `src/sw.js`, plugin `khmerophon-sw` in `vite.config.ts`): it precaches
every file of `dist/` (pages, JS, CSS, icon, ONNX Runtime `.wasm`, the default model's files, both models'
`NOTICE.txt` and `model.json`, eval files; 35.0 MB) in the cache `khmerophon-<hash of all files>`, scope = the base
(`/khmerophon/`), each file checked against the SHA-256 the build listed (a stale or changed file fails the install:
a version's cache holds exactly its build). The other model's four files (18.5 MB) are listed as `ON_DEMAND`: the
worker caches each one when a page loads it and its size and SHA-256 match (marked `X-Khmerophon-Kept: on-demand`),
and a new version keeps the marked ones from the old cache when their bytes are unchanged (PLAN M4). A model file an
older version only precached (the original, before the KV export became the default) is not kept: a returning visitor
stores only the model they use. The docs pages are cached by the browser when visited. A first
visit registers it after the model has loaded; a returning visit (already served by it) at once.

New deploys (`src/ui/offline.ts`): the page looks for a new `sw.js` on every visit and when the tab shows
again (no polling). The new version installs next to the old one and waits, so a page never mixes two builds.
When nothing is typed (Sing field, Khmer text, pending commit all empty, nothing typed into another field, no
Eval data rows waiting to be downloaded), the
playground view is shown and this is the site's only tab, the page applies it on its own: input frozen (`inert`)
for the moment of the swap, checked again when the new version takes control, one reload, at most once per
version in a tab (`sessionStorage` `khmerophon.updated`: build hashes only); no `inert`, no automatic update. Otherwise it
waits: **New version ready · Update** in the status bar or **Update** in the top bar applies it (asking first
if there is typed text, which a reload clears and which is never saved), and so does the next empty load. The
pages stay cache-first too (`playground/index.html`, `index.html`): the model files and fonts have fixed names, so a
network-first page could start a new `playground/index.html` on the old version's files. The SW only answers same-origin
GET requests in its scope. `npm run dev` has no service worker (it serves source modules on the fly); use
`npm run build && npm run preview` to try offline.

## Model folders

`web/public/models/akkhara-mini/` (gitignored) holds `encoder.int8.onnx`, `decoder.int8.onnx`,
`tokenizer.json`, `abbreviations.tsv` and a `model.json` manifest (Hugging Face repo, commit, sizes, SHA-256).
`npm run model` copies the files from `../models/akkhara-mini/onnx/` (or `$MODEL_SRC`) after checking each
SHA-256 against the pins in `scripts/get_model.sh`; if the source folder is incomplete it runs
`scripts/get_model.sh` first (Hugging Face, pinned commit). Vite copies `public/` into `dist/`, so the model
is deployed with the site and served same-origin. Never commit these files.

`web/public/models/akkhara-mini-kv/` (gitignored): the KV-cache export (`encoder_model.int8.onnx`,
`decoder_model_merged.int8.onnx`, the same `tokenizer.json` and `abbreviations.tsv`, its `NOTICE.txt`), copied by
`npm run model` from `../models/akkhara-mini-kv/onnx/` (made by `bash tools/model/run_export.sh`, every file checked
against `tools/model/kv.SHA256SUMS`). A build has it, as the default model, when these files match the pins;
`KHMEROPHON_KV=1` makes it required (CI exports it on every run), `KHMEROPHON_KV=0` leaves it out,
`KHMEROPHON_MODEL=original` keeps the original as the default. A visitor's pick of the other model is kept in
`localStorage` (`khmerophon.model`).

## Layout

```
index.html                  the landing page, the site's home (src/home/, docs/DESIGN.md §8); its <head> sends the
                            playground's old addresses on to playground/ (a view's hash, or a tab of the old playground
                            reloading there: its history entry holds the view)
playground/index.html       the playground: branded shell, views Playground (playground/), Parity check (#parity), Eval
                            data (#collect), Licences (#licences), A/B engines (#ab)
home.html                   redirect to ./ (the landing page's old address; query and hash kept)
parity.html                 redirect to playground/#parity (old links; the query is kept, e.g. ?manual=1)
src/style.css               Media Lab tokens + shell and component styles (docs/DESIGN.md)
src/theme.ts                Light / Dark (the system's until the viewer picks one; stored), wires the accent picker
src/styles/                 appearance.css (accent presets, rail foot, accent picker, brand mark), loading.css
                            (loading card, progress, stages), panel.css (resizable inspector), typing.css (field,
                            hints, Kbd, shortcut help, tooltip), views.css (one page, two views)
public/fonts/               Roboto, Geist Mono, Kantumruy Pro (woff2, SIL OFL 1.1; licences/ shipped too)
src/main.ts                 the page: shell, playground, router; loads the parity view on first use
src/ui/                     the UI
  app.ts                    engine + typing view + panel + offline; window.khmerophonApp (timings, states) for e2e
  loading.ts                loading card + status words: download (bytes, %), build sessions, warm up, ready; Retry
  router.ts                 client-side views (no reload: the worker and its model stay alive), Back/forward
  shell.ts                  the rail: collapse / expand, "[" key, kept in this browser
  accent.ts                 accent presets and the accent picker (popover, radio group)
  sing-composer.ts          the keyboard's commit rules without the DOM (docs/TYPING.md §2.3-2.5)
  typing.ts                 input events -> composer; Khmer output, #1, top-5, hints
  onscreen.ts               the on-screen keyboard: show / hide (button, ⌘K / Ctrl+K), its keys -> typing.ts
  shortcuts.ts, tooltip.ts  the shortcut list, Kbd, the help dialog; the tooltip
  panel.ts, chart.ts        experiment panel; inline-SVG bar chart (no library)
  resize.ts                 the inspector's drag / keyboard splitter, its stored width
  icons.ts                  Lucide glyphs as SVG strings (ISC); <i data-icon> in the pages is inlined by vite.config.ts
  offline.ts                service worker registration, new versions (automatic on an empty page), offline status
src/keyboard/               the on-screen keyboard: headless core, layouts (JSON), DOM view + skin, platform keys
                            (docs/KEYBOARD.md)
src/sw.js                   service worker template (dist/sw.js is generated by the build)
src/parity.ts               parity view: eval + bench in the engine worker (window.khmerophonParity)
src/engine2/                the engine (our own code from docs/ENGINE.md), independent of the UI
  text.ts, vocab.ts         text rules, tokenizer + abbreviations.tsv
  numerics.ts, search.ts    log-softmax and score order, greedy + beam search
  net.ts                    the two graphs, full-prefix and KV-cache decoder paths
  translator.ts, engine.ts  one input (encode, greedy, top-k); chunks, caches, abbreviations (#1 and top-5)
  lists.ts                  the owner's word lists: English words -> Khmer, preferred readings (ENGINE.md §2.16)
  keys.ts                   keyboard commit rules for , . ? " ! and space (the eval's typing procedure)
  load.ts, pins.ts          fetch + size/SHA-256 check against the pins baked into the build, sessions
  engine2-worker.ts         the model in a Web Worker, one per page (protocol.ts)
src/engine/                 glue around the engine
  typing-session.ts         TypingSession: #1 per key, top-5 after the pause, cancel (docs/TYPING.md §2.1-2.2)
  client.ts                 EngineClient, the UI's handle on the worker (load state with progress, Retry, model
                            choice, parity calls)
  settings.ts               beams 5, k 5, chunkWords 6, greedyOnly false, top5DelayMs 200, englishWords first,
                            preferred true
src/lists/                  the owner's word lists (english-words.tsv, preferred-readings.tsv), bundled with the
                            engine worker: edit them, then build
  evalrun.ts, bench.ts      eval.py rows/metrics/JSON and bench.py per-key timing, in the browser
  fake.ts                   fake deterministic model for logic parity (same as parity/fake_reference.py)
  ort.ts, paths.ts          ONNX Runtime Web setup (same-origin .wasm, 1 thread); file URLs
parity/stress.tsv           extra Sing inputs for parity (chunks, abbreviations, marks, English, digits ...)
parity/fake_reference.py    Python side of the fake-model logic parity
parity/make_refs.sh         writes the Python references
scripts/fill-model.mjs      npm run model
scripts/parity.mjs          npm run parity
scripts/e2e.mjs             npm run e2e (e2e-panel.mjs: its inspector-resize check)
scripts/loading.mjs         npm run loading: load stages, tab switches, main-thread long tasks
scripts/contrast.mjs        npm run contrast: accent presets on the page colours (docs/DESIGN.md §2)
scripts/bench-typing.mjs    the typing UI's main-thread cost per key, keyboard hidden and shown
scripts/eval-sets.mjs       accuracy of the web engine on any TSV files, under several settings (word lists off / on)
```

UI use: `new EngineClient({ onQuick, onTop5, onIdle, onError })`, `subscribe(state => ...)` (loading with
progress / ready / failed), `await load(settings)`, then `update(sing)` on every change, `commit()` after
inserting a candidate, `await commitBest()` for `, . ? " !` and enter, `setSettings({...})` (new engine, empty
cache), `latency.summary()` for p50/p95 of #1 and top-5, `retry()` after a failed load (fresh worker),
`call('eval' | 'direct' | 'topK' | ..., args)` for work on the same model (the parity view). The page has one
client: the model loads once per page, and the page's own thread never runs it.

## End-to-end test

`npm run e2e` serves the built site with `vite preview` (base `/khmerophon/`, or `KHMEROPHON_BASE`) and drives
it in headless Chromium at 390 x 844 (touch): load, type `nh tv psar` key by key (#1 = ខ្ញុំទៅផ្សារ, top-5
shown), tap a candidate, the keyboard rules (space, `.`, Backspace, a commit before the #1 is ready, typing
on meanwhile), Copy (clipboard), paste, beam 3 + chunk 4, greedy only, latency readout after six sentences,
the views (rail "Parity check" and back: no reload, the model loaded once, typing gets its #1 while the parity
run goes on), a failed model download (failed state, Basic mode, Retry), then offline: the service worker has
every file, the server is stopped and the network switched off, the page reloads and still converts, and the old
address `parity.html` redirects to the parity view, which runs. Last, a deploy (`scripts/e2e-update.mjs`: build B
= this build with a marker, served at the same address): an empty page reloads once into B on its own, never in a
loop; a page with typed text keeps it and its status bar button applies B; with two tabs neither reloads on its
own; B works offline. Every request is recorded; any other origin fails the run. Markdown report on stdout,
`out/e2e.json`, viewport screenshots (what the screen shows; phone and
desktop, light and dark) in `out/e2e/`. Exit 1 on any failed check.

## Parity

`npm run parity` types every row of each reference's TSV files into a fresh engine exactly like
`tools/model/eval.py` and compares row by row:

| Reference | Model | Gate |
|---|---|---|
| `tools/model/out/eval-kv.json` | KV-cache int8 (the default; `--model kv`) | top-1 identical |
| `out/eval-kv-stress.json` | KV-cache int8 | top-1 identical |
| `tools/model/out/eval.json` | original int8 (`--model original`, or a build without the KV export) | top-1 identical (docs/PLAN.md W1) |
| `out/eval-stress.json` | original int8 | top-1 identical |
| `out/eval-fake.json`, `out/eval-fake-b3c4.json` | fake, two settings | every field identical |

Greedy #1 and top-5 lists on the real model are listed but not gated. The differences are not WebAssembly
rounding: the Python reference on Apple arm64 (native ONNX Runtime 1.32, optimisation ALL) runs KleidiAI int8
kernels, which shift scores by up to 1.9 nats. ONNX Runtime Web matches native ONNX Runtime with KleidiAI off
(session option `mlas.disable_kleidiai=1`) to 4 decimals: then the stress set gives greedy 41/41 and top-5 36/41
(the other 5 are true near-ties, places 3-5 swapped, 0.0006-0.006 apart) and the eval rows match on every
field (4/4). The fake-model references check the engine's logic exactly, independent of kernels. `--strict` gates
every field on the real model too.
The run also types the eval sentences key by key through `EngineClient` (worker) and requires the same
top-5 as the direct engine, and records every network request: any other origin fails the run.
Results: `out/parity.json`.
