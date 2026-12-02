# Attribution and licences

Khmerophon is a fork of **Akkhara Keyboard** by Ing Muyleang.

| Part | Source | Licence | What we must do |
|---|---|---|---|
| App code | github.com/MuyleangIng/akkhara-keyboard | Apache-2.0 | Keep `LICENSE` and `NOTICE`; mark files we changed; credit the original author in the app's About screen and README |
| Model (akkhara-mini) | huggingface.co/muyleanging/Akkhara-Mini-Khmer-ONNX | Apache-2.0 | Credit the model and author; keep its licence notice with the bundled files |
| Dictionary (`assets/dict/`) | Wiktionary | CC BY-SA 4.0 | Keep its NOTICE; changes to these files stay CC BY-SA |
| Fonts in the icon kit | Inter, Kantumruy Pro | SIL OFL 1.1 | Keep the OFL files (used for store graphics only) |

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
| `web/src/keyboard/layouts/sing-qwerty.json` | Written for this repo (the on-screen Sing Khmer keyboard layout: Latin QWERTY rows, Shift, Backspace, Space, Enter and the punctuation the engine uses; 2026-12-02: bottom row with symbols, globe and emoji keys, the common phone symbol pages) | Apache-2.0 | 2026-12-01 |
| `web/src/keyboard/layouts/english-qwerty.json` | Written for this repo (English QWERTY, the same symbol pages, accented Latin letters on long presses) | Apache-2.0 | 2026-12-02 |
| `web/src/keyboard/layouts/khmer-nida.json` | Written for this repo from the NiDA Khmer Unicode keyboard standard (National ICT Development Authority, Cambodia, 2005): the `physical` table is the standard key for key (4 levels), the on-screen rows are our phone variant of it (docs/KEYBOARD.md §3.2). Checked by hand against two public implementations of the standard, nothing copied from either: X.Org xkeyboard-config `symbols/kh` (NiDA layout, Jens Herden 2005; MIT/X11-style licence) and macOS's Khmer layout as recorded in Unicode CLDR release 43 `keyboards/osx/km-t-k0-osx.xml` (Unicode License v3). Not derived from the upstream Android app (owner decision 2026-12-02) | Apache-2.0 | 2026-12-02 |
| `web/src/keyboard/media/emoji-data.json` | Made by `web/scripts/gen-emoji.mjs` from Unicode's `emoji-test.txt`, version 15.1 (https://unicode.org/Public/emoji/15.1/emoji-test.txt, SHA-256 `d876ee249aa28eaa76cfa6dfaa702847a8d13b062aa488d465d0395ee8137ed9`, checked by the script), © 2023 Unicode, Inc.: the fully-qualified emoji and their names by group, skin-tone variants and the Component group left out | Unicode License v3 (UNICODE LICENSE V3); the full notice in `web/src/keyboard/media/LICENSE-Unicode.txt` (from https://www.unicode.org/license.txt), named in the data file's `license` and `copyright` fields | 2026-12-02 |
| `web/src/keyboard/dom/glyphs.ts` (SVG path data) | Drawn for this repo (shift, shift-lock, backspace and enter key glyphs; 2026-12-02: globe = a circle, an ellipse meridian and two parallels; emoji = a circle face); no third-party source, checked against Lucide's delete, arrow-big-up, arrow-big-up-dash, corner-down-left, globe and smile | Apache-2.0 | 2026-12-01 |
