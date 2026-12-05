# Learning guide: the notebooks

The learning guide's pages are part of the Khmerophon site now: `web/docs/learn/` in the repository, served at
`/khmerophon/docs/learn/` (and at `http://localhost:5173/docs/learn/` with `npm run dev` in `web/`). How the
pages are written and built: [web/docs/README.md](../../../web/docs/README.md).

This folder keeps the guide's hands-on part: small Python scripts in [notebooks/](notebooks/README.md) that run
on a Mac's CPU in minutes. Setup and commands are in [notebooks/README.md](notebooks/README.md).

| | Chapter | Notebook |
|---|---|---|
| 0 | Start here: the map | |
| 1 | The task: Sing Khmer, transliteration, Khmer script | 01 |
| 2 | Text as numbers: Unicode, tokens, padding | 01 |
| 3 | Neural networks: tensors, loss, gradients, splits | 02, 03 |
| 4 | Transformers: attention, encoder-decoder, T5 | 02 |
| 5 | Training seq2seq: teacher forcing, schedules, bf16, a real NaN bug | 02, 03 |
| 6 | Data and licences: sources, our romanizer, leakage | 03 |
| 7 | Decoding: greedy, beam, top-5, chunks | 04 |
| 8 | Fast and small: KV cache, int8, ONNX Runtime | 04 |
| 9 | Evaluation: top-1, top-5, CER, fair comparison | 03 |

## Credits and licences

- Notebooks: written for this repo, Apache-2.0.
- Notebook 3 reads the Google Khmer lexicon (CC BY 4.0, Copyright 2018 Google Inc.) at run time; nothing of
  it is committed here.
- The rows are in `docs/ATTRIBUTION.md`.
