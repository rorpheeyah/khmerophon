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
