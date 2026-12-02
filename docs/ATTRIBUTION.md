# Attribution and licences

Khmerophon is a fork of **Akkhara Keyboard** by Ing Muyleang.

| Part | Source | Licence | What we must do |
|---|---|---|---|
| App code | github.com/MuyleangIng/akkhara-keyboard | Apache-2.0 | Keep `LICENSE` and `NOTICE`; mark files we changed; credit the original author in the app's About screen and README |
| Model (akkhara-mini) | huggingface.co/muyleanging/Akkhara-Mini-Khmer-ONNX | Apache-2.0 | Credit the model and author; keep its licence notice with the bundled files |
| KV-cache re-export of akkhara-mini (W2; generated, never committed: `models/akkhara-mini-kv/onnx/`, deployed as `models/akkhara-mini-kv/`) | Made by `tools/model/export.py` from `model.safetensors` of huggingface.co/muyleanging/Akkhara-Mini-Khmer-ONNX at commit `0670120` (weights unchanged, no retraining; Optimum export + int8 quantisation) | Apache-2.0 (derived work of the model) | Credit the model and author like the original; the `NOTICE.txt` that `tools/model/export.py` writes next to the files (listed in `tools/model/kv.SHA256SUMS`) says it is our re-export and of what |
| Dictionary (`assets/dict/`) | Wiktionary | CC BY-SA 4.0 | Keep its NOTICE; changes to these files stay CC BY-SA |
| Fonts in the icon kit | Inter, Kantumruy Pro | SIL OFL 1.1 | Keep the OFL files (used for store graphics only) |

The Apache licence does not grant use of the Akkhara name or logo, which is why the fork is renamed.

## Data added by this fork

Add a row here before committing any new word list or data file.

| File | Source | Licence | Date added |
|---|---|---|---|
| `web/parity/stress.tsv` | Written for this repo (40 Sing Khmer inputs to stress chunking, abbreviations and punctuation in the browser parity test; no expected Khmer) | Apache-2.0 | 2026-11-30 |
| `web/test/engine-golden.json` | Generated for this repo by `web/scripts/engine-golden.mjs` (golden cases of the engine contract, `docs/ENGINE.md` §6): inputs from `docs/eval/*.tsv`, `web/parity/stress.tsv` and the generator's own cases; outputs of today's web engine running akkhara-mini by Ing Muyleang (Apache-2.0, credited in `meta.model`), which include Khmer names from the model's own `abbreviations.tsv` (same repository and licence); no other third-party text | Apache-2.0 | 2026-12-02 |
| `web/public/fonts/Roboto-{Regular,Medium,Bold}.woff2` | Roboto 400/500/700 web font, copied from Kalofon Studio's bundle (static weights made from the google/fonts variable source, github.com/google/fonts, Roboto Project Authors); deployed with the site, served same-origin | SIL OFL 1.1; text in `web/public/fonts/licenses/Roboto-OFL.txt` (shipped in `dist/fonts/licenses/`) | 2026-11-30 |
| `web/public/fonts/GeistMono-{Regular,Medium}.woff2` | Geist Mono 400/500 web font, copied from Kalofon Studio's bundle (github.com/vercel/geist-font, Geist Project Authors) | SIL OFL 1.1; text in `web/public/fonts/licenses/GeistMono-OFL.txt` | 2026-11-30 |
| `web/public/fonts/KantumruyPro-{Regular,Medium,SemiBold}.woff2` | Kantumruy Pro 400/500/600 web font (Khmer + Latin), copied from Kalofon Studio's bundle (static weights from the google/fonts variable source, github.com/googlefonts/kantumruy, Kantumruy Pro Project Authors) | SIL OFL 1.1; text in `web/public/fonts/licenses/KantumruyPro-OFL.txt` | 2026-11-30 |
| `web/src/ui/icons.ts` (SVG path data) | Lucide icons (lucide.dev; copied from lucide-react 1.61.0), 28 glyphs: keyboard, flask-conical, panel-left-close, panel-left-open, panel-right, sun, moon, refresh-cw, copy, check, eraser, rotate-ccw, chevron-down, minus, plus, external-link, lock, circle-check, wifi-off, circle-alert, x, target, table, gauge, braces, sliders-horizontal, activity, cpu. Ten of them (moon, check, lock, chevron-down, minus, plus, external-link, target, x, and circle-alert = Feather's alert-circle) are derived from Feather (feathericons.com, Cole Bemis), per the list in lucide-react's LICENSE | ISC (Lucide Icons and Contributors) + MIT for the Feather-derived ones; both notices kept in the file header | 2026-11-30 |
| `web/src/keyboard/layouts/sing-qwerty.json` | Written for this repo (the on-screen Sing Khmer keyboard layout: Latin QWERTY rows, Shift, Backspace, Space, Enter and the punctuation the engine uses) | Apache-2.0 | 2026-12-01 |
| `web/src/keyboard/dom/glyphs.ts` (SVG path data) | Drawn for this repo (shift, shift-lock, backspace and enter key glyphs); no third-party source, checked against Lucide's delete, arrow-big-up, arrow-big-up-dash and corner-down-left | Apache-2.0 | 2026-12-01 |
| `tools/model/kv.SHA256SUMS` | Written for this repo: SHA-256 of the four files `tools/model/export.py` produces (no third-party data) | Apache-2.0 | 2026-12-02 |
| `tools/model/requirements-export.txt` | Written for this repo: exact versions and wheel SHA-256 of the export's Python packages, read from PyPI's JSON API and download.pytorch.org (package metadata, no packaged code) | Apache-2.0 | 2026-12-02 |
| Spelling sample in `tools/model/parity_kv.py --sample` | Reads `android/app/src/main/assets/dict/spellings.tsv` (Wiktionary) at run time for an extra, ungated parity check; nothing is copied into a new file, results stay in git-ignored `tools/model/out/` | CC BY-SA 4.0 (the dictionary's row above) | 2026-12-02 |
