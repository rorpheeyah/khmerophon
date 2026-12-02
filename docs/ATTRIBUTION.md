# Attribution and licences

Khmerophon is a fork of **Akkhara Keyboard** by Ing Muyleang.

| Part | Source | Licence | What we must do |
|---|---|---|---|
| App code | github.com/MuyleangIng/akkhara-keyboard | Apache-2.0 | Keep `LICENSE` and `NOTICE`; mark files we changed; credit the original author in the app's About screen and README |
| Model (akkhara-mini) | huggingface.co/muyleanging/Akkhara-Mini-Khmer-ONNX | Apache-2.0 | Credit the model and author; keep its licence notice with the bundled files |
| Dictionary (`assets/dict/`) | Wiktionary | CC BY-SA 4.0 | Keep its NOTICE; changes to these files stay CC BY-SA |
| Fonts in the icon kit | Inter, Kantumruy Pro | SIL OFL 1.1 | Keep the OFL files (used for store graphics only) |
| ONNX Runtime Web (web site: inside the engine worker's script, and the `.wasm`) | npm `onnxruntime-web` (Microsoft) | MIT | Ship its `LICENSE` and `ThirdPartyNotices.txt` with the site, from the ONNX Runtime release that matches the pinned version (Licences view) |
| Everything the web site ships | `web/src/ui/licences.json` | as listed there | The Licences view (`#licences`, linked from the credits) serves each part's full text; `web/scripts/licences.mjs` (CI) fails when a shipped package, bundler helper, font or file has no entry, or a version or text is off |

The Apache licence does not grant use of the Akkhara name or logo, which is why the fork is renamed.

## Data added by this fork

Add a row here before committing any new word list or data file.

| File | Source | Licence | Date added |
|---|---|---|---|
| `web/parity/stress.tsv` | Written for this repo (40 Sing Khmer inputs to stress chunking, abbreviations and punctuation in the browser parity test; no expected Khmer) | Apache-2.0 | 2026-11-30 |
| `web/public/fonts/Roboto-{Regular,Medium,Bold}.woff2` | Roboto 400/500/700 web font, copied from Kalofon Studio's bundle (static weights made from the google/fonts variable source, github.com/google/fonts, Roboto Project Authors); deployed with the site, served same-origin | SIL OFL 1.1; text in `web/public/fonts/licenses/Roboto-OFL.txt` (shipped in `dist/fonts/licenses/`) | 2026-11-30 |
| `web/public/fonts/GeistMono-{Regular,Medium}.woff2` | Geist Mono 400/500 web font, copied from Kalofon Studio's bundle (github.com/vercel/geist-font, Geist Project Authors) | SIL OFL 1.1; text in `web/public/fonts/licenses/GeistMono-OFL.txt` | 2026-11-30 |
| `web/public/fonts/KantumruyPro-{Regular,Medium,SemiBold}.woff2` | Kantumruy Pro 400/500/600 web font (Khmer + Latin), copied from Kalofon Studio's bundle (static weights from the google/fonts variable source, github.com/googlefonts/kantumruy, Kantumruy Pro Project Authors) | SIL OFL 1.1; text in `web/public/fonts/licenses/KantumruyPro-OFL.txt` | 2026-11-30 |
| `web/src/ui/icons.ts` (SVG path data) | Lucide icons (lucide.dev; copied from lucide-react 1.61.0), 28 glyphs: keyboard, flask-conical, panel-left-close, panel-left-open, panel-right, sun, moon, refresh-cw, copy, check, eraser, rotate-ccw, chevron-down, minus, plus, external-link, lock, circle-check, wifi-off, circle-alert, x, target, table, gauge, braces, sliders-horizontal, activity, cpu. Ten of them (moon, check, lock, chevron-down, minus, plus, external-link, target, x, and circle-alert = Feather's alert-circle) are derived from Feather (feathericons.com, Cole Bemis), per the list in lucide-react's LICENSE | ISC (Lucide Icons and Contributors) + MIT for the Feather-derived ones; both notices kept in the file header | 2026-11-30 |
| `web/src/keyboard/layouts/sing-qwerty.json` | Written for this repo (the on-screen Sing Khmer keyboard layout: Latin QWERTY rows, Shift, Backspace, Space, Enter and the punctuation the engine uses) | Apache-2.0 | 2026-12-01 |
| `web/src/keyboard/dom/glyphs.ts` (SVG path data) | Drawn for this repo (shift, shift-lock, backspace and enter key glyphs); no third-party source, checked against Lucide's delete, arrow-big-up, arrow-big-up-dash and corner-down-left | Apache-2.0 | 2026-12-01 |
| `web/public/licences/LICENSE.txt`, `web/public/licences/NOTICE.txt` | Copies of this repo's `LICENSE` and `NOTICE`, byte-identical (checked by `web/scripts/licences.mjs`), served with the site for Apache-2.0 §4(a) and §4(d) | Apache-2.0 | 2026-12-02 |
| `web/public/licences/onnxruntime-LICENSE.txt`, `web/public/licences/onnxruntime-ThirdPartyNotices.txt` | ONNX Runtime release 1.31.1 (the pinned `onnxruntime-web` 1.31.1): `onnxruntime/LICENSE` and `onnxruntime/ThirdPartyNotices.txt` of the PyPI wheel `onnxruntime-1.31.1-cp313-cp313-macosx_14_0_arm64.whl` (SHA-256 `e4ad067d…`, as PyPI lists it), identical apart from line ends to NuGet `Microsoft.ML.OnnxRuntime.Managed` 1.31.1. The GitHub tag `v1.31.1` could not be read: github.com/microsoft/onnxruntime answered 404 on 2026-12-02. Text SHA-256 `2f07c727…` and `143764b9…`; source, release and full SHA-256 in each file's header line | MIT; the notices carry the licences of the parts ONNX Runtime includes | 2026-12-02 |
| `web/public/licences/lucide-LICENSE.txt` | `package/LICENSE` of lucide-react 1.61.0 (npm tarball, integrity in the header line), the version `web/src/ui/icons.ts` copies its icons from; text SHA-256 `b495047b…` | ISC (Lucide) + MIT (Feather, for the icons it lists) | 2026-12-02 |
| `web/public/licences/vite-LICENSE.txt` | `LICENSE.md` of vite 8.4.0 (npm, as `npm ci` installs it from `web/package-lock.json`); header line written by `node scripts/licences.mjs --update` | MIT (Vite); the file also lists the licences of Vite's own bundled tooling | 2026-12-02 |
| `web/public/licences/rolldown-LICENSE.txt`, `web/public/licences/rolldown-THIRD-PARTY-LICENSE.txt` | `LICENSE` and `THIRD-PARTY-LICENSE` of rolldown 1.3.4 (npm, as installed); header lines written by `node scripts/licences.mjs --update` | MIT (Rolldown); the second file lists the licences of the code Rolldown derives from (Rollup, esbuild and others) | 2026-12-02 |
| `web/src/ui/licences.json` | Written for this repo (the Licences view's list of what the site ships, checked against every build) | Apache-2.0 | 2026-12-02 |
