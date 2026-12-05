# Notebooks: small scripts to run while you read

Four plain Python scripts. Each runs on a Mac CPU in seconds or minutes, reads only local files, writes
nothing, and sends nothing anywhere. Run them from the repository root.

| Script | Chapters | What you see | Needs | Time |
|---|---|---|---|---|
| `01_tokenize_khmer.py` | 1, 2 | code points, UTF-8 bytes, clusters, akkhara-mini's 243-entry vocabulary, ids, padding | any Python 3.11+; the model's `tokenizer.json` for parts 4-6 | 1 s |
| `02_attention_numpy.py` | 3, 4, 5 | softmax, cross-entropy, gradient descent, attention by hand, masks, the fully masked row that gives NaN | numpy | 1 s |
| `03_tiny_transliterator.py` | 3, 5, 6, 9 | build pairs from a licensed lexicon with our romanizer, train a 0.8M-parameter T5, score it on held-out words | torch, transformers, the Google lexicon | 4 min (`--minutes`) |
| `04_greedy_vs_beam.py` | 7, 8 | greedy step by step, top-5 with scores, why length normalisation matters, cost of more beams | numpy, onnxruntime, akkhara-mini | 2 s |

## One-time setup

Everything uses the versions the repository already pins; nothing new is installed.

1. The model (akkhara-mini by Ing Muyleang, Apache-2.0, pinned commit `0670120`):

   ```bash
   bash scripts/get_model.sh
   ```

2. The small venv (numpy, onnxruntime; `tools/model/requirements.txt`), for scripts 1, 2 and 4:

   ```bash
   python3.13 -m venv tools/model/.venv
   ```

   ```bash
   tools/model/.venv/bin/python -m pip install -r tools/model/requirements.txt
   ```

   (`bash tools/model/run_eval.sh` does the same and then runs the full eval.)

3. The training venv (torch, transformers; `tools/model/requirements-export.txt`, every wheel hash-checked),
   for script 3. The same commands `tools/model/run_export.sh` and `tools/model/train/run_train.sh` use:

   ```bash
   python3.13 -m venv tools/model/.venv-export
   ```

   ```bash
   tools/model/.venv-export/bin/python -m pip install --require-hashes --only-binary :all: -r tools/model/requirements-export.txt
   ```

4. The Google Khmer lexicon (CC BY 4.0, Copyright 2018 Google Inc.), for script 3. The data build's own
   downloader: HTTPS from the pinned commit only, SHA-256 checked, standard library only:

   ```bash
   python3 -I tools/model/data/fetch.py --only google-lexicon-km
   ```

5. Optional, for script 4: our KV-cache re-export of akkhara-mini (`models/akkhara-mini-kv/onnx/`).
   Without it, script 4 uses the original files: same answers, slower.

   ```bash
   bash tools/model/run_export.sh
   ```

## Run

```bash
python3 docs/book/learn/notebooks/01_tokenize_khmer.py
```

```bash
tools/model/.venv/bin/python docs/book/learn/notebooks/02_attention_numpy.py
```

```bash
tools/model/.venv-export/bin/python docs/book/learn/notebooks/03_tiny_transliterator.py --minutes 4
```

```bash
tools/model/.venv/bin/python docs/book/learn/notebooks/04_greedy_vs_beam.py
```

Each script has `--help`. The `# %%` lines mark the parts the chapters refer to.

## Ground rules

- **Not results.** Script 3 trains a toy for a few minutes; its numbers describe that run only. They are not
  v2's numbers and say nothing about v2 (still being trained). Script 4's timings are one-off numbers for
  learning; real measurements go through `/bench` and `docs/BENCHMARKS.md` (hard rule 5).
- **Licensed data only.** Script 3 reads the Google lexicon (row in `docs/ATTRIBUTION.md`, v2 training data
  table) after checking its SHA-256 against `tools/model/data/sources.json`. It never reads anything typed
  by a user, and it saves no model.
- **No network.** Script 3 blocks sockets before it imports torch, like `tools/model/train/train.py`.
  The other scripts open no connections.
- **akkhara-mini is Ing Muyleang's model.** Scripts 1 and 4 read its files; this project did not train it.
