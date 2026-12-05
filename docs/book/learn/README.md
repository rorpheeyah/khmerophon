# Learning guide: the field behind Khmerophon

A personal course in Natural Language Processing, taught through this repository's own code: what
transliteration is, how text becomes numbers, how a Transformer like akkhara-mini works, how one is trained,
fed with licensed data, decoded, made fast, evaluated, and turned into research. English, with Khmer key
terms. Private study notes: kept in the repo, opened from your disk, never deployed.

## Open it

Open `docs/book/learn/index.html` in any browser (double-click it in Finder, or):

```bash
open docs/book/learn/index.html
```

No server, no build step, no internet. Pages follow your system's light or dark setting. In a narrow window
the chapter list moves into a "Chapters" menu at the top.

## Study plan

Start with Chapter 0 (`00-start.html`): the map of the field, the prerequisites, a 16-week plan, and what a
master's in Computational Linguistics or CS with NLP expects. Then one chapter a week:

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
| 10 | Input methods and HCI | |
| 11 | Ethics, privacy, licences | |
| 12 | From project to research | |
| G | Glossary: English, Khmer, one line each | |

Each chapter: the idea in plain words, where it lives in this repo (file paths and short quotes), a diagram,
exercises with folded answers, and further reading (cited, not copied). The notebooks are small Python
scripts in `notebooks/`; setup and commands in [notebooks/README.md](notebooks/README.md).

## Ground rules

- **Code facts quote paths.** Open the file and check; if a page and the code disagree, the code wins.
- **akkhara-mini is Ing Muyleang's model** (Apache-2.0). Khmerophon re-exports it and runs it with its own
  engine; it did not train it. Khmerophon is a hard fork of Akkhara Keyboard by Ing Muyleang.
- **No v2 results.** v2 is still being trained and scored; the guide teaches the method, not its numbers.
- **Khmer terms marked "check"** are my best rendering; please confirm or correct them (most are in the
  glossary).

## Privacy

Every page has a Content-Security-Policy that allows only the guide's own files (`default-src 'none'`,
styles, fonts and the one script from `'self'`): nothing loads from the internet, and links to papers are
plain references. The "done" ticks live in this browser's localStorage (key `khmerophon.learn.done`, a list
of chapter numbers) and are never sent anywhere.

## Editing

Pages are hand-written HTML with inline SVG figures. One stylesheet (`assets/learn.css`, colours and type
from `web/src/style.css`) and one small script (`assets/learn.js`, the ticks and the progress bar).

After adding or renaming a chapter, update `CHAPTERS` in `_tools/sync.py` and run it. It rewrites the
chapter menus, the previous/next links and the cover's list, then checks that every relative link and
`#anchor` exists and that nothing loads from outside:

```bash
python3 docs/book/learn/_tools/sync.py
```

The glossary's entries live in `_tools/glossary.py` (one line per term); edit them there, then run
`python3 docs/book/learn/_tools/glossary.py docs/book/learn/glossary.html`. `sync.py --check` only checks. Rules for pages: no inline `style=` attributes and no inline scripts (the CSP blocks
them), no external URLs in `src`, `href` of stylesheets or CSS `url()`, Khmer text in `lang="km"` elements.

## Credits and licences

- Text, figures (drawn for this guide), notebooks and `_tools/`: written for this repo, Apache-2.0.
- Fonts in `assets/fonts/`: copies of `web/public/fonts/` (Roboto, Geist Mono, Kantumruy Pro), SIL OFL 1.1,
  texts in `assets/fonts/licenses/`.
- Notebook 3 reads the Google Khmer lexicon (CC BY 4.0, Copyright 2018 Google Inc.) at run time; nothing of
  it is committed here.
- The rows are in `docs/ATTRIBUTION.md`.
