#!/usr/bin/env python3
"""Fake-model reference for the web engine: tools/model's credited Python port of the app (MiniModel search,
LiveEngine, keyboard rules, eval.py rows and metrics) on a FAKE deterministic model, as JSON in the shape
of eval.json. scripts/parity.mjs runs the same fake model in the browser (src/engine/fake.ts) and requires
every output to be identical: this checks the engine's logic exactly, independent of ONNX Runtime kernels.

    tools/model/.venv/bin/python web/parity/fake_reference.py --json web/out/eval-fake.json
    tools/model/.venv/bin/python web/parity/fake_reference.py --beams 3 --chunk 4 --json web/out/eval-fake-b3c4.json

Uses the real tokenizer.json and abbreviations.tsv (models/akkhara-mini/onnx); no ONNX session is created.
Fake model spec "fnv1a-v1": see web/src/engine/fake.ts (keep both in step).
"""
import argparse
import json
import os
import sys

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.join(REPO, "tools/model"))

import numpy as np  # noqa: E402

import eval as evalmod  # noqa: E402  (tools/model/eval.py: read_tsv, run_rows, summarize, sha256)
from ime_sim import PUNCT  # noqa: E402
from mini_model import EOS, MAX_IN, MAX_OUT, MiniModel, Tokenizer, _read_text, load_abbreviations  # noqa: E402

FAKE_MODEL_ID = "fnv1a-v1"
M32 = 0xFFFFFFFF


def fnv1a(xs) -> int:
    h = 2166136261
    for x in xs:
        h = ((h ^ x) * 16777619) & M32
    return h


def mix(base: int, v: int) -> int:
    h = ((base ^ v) * 16777619) & M32
    h ^= h >> 13
    h = (h * 0x5BD1E995) & M32
    h ^= h >> 15
    return h


class FakeEncoder:
    def run(self, names, feeds):
        ids = feeds["input_ids"]
        return [ids.astype(np.float32).reshape(1, ids.shape[1], 1)]


class FakeDecoder:
    def __init__(self, vocab_size: int):
        self.V = vocab_size

    def run(self, names, feeds):
        dec = feeds["decoder_input_ids"]
        hid = feeds["encoder_hidden_states"]
        b, t = dec.shape
        n = hid.shape[1]
        V = self.V
        logits = np.zeros((b, t, V), dtype=np.float32)
        for r in range(b):
            src = [int(round(float(x))) for x in hid[r, :, 0]]
            p = [int(x) for x in dec[r]]
            base = fnv1a([0xC0FFEE, n, *src, t, *p])
            row = np.array([((mix(base, v) % 64) - 32) / 8 for v in range(V)], dtype=np.float32)
            pos = t - 1
            if pos < n - 1:
                row[3 + (src[pos] * 7 + 3) % (V - 3)] += np.float32(3)
            else:
                row[EOS] += np.float32(6)
            logits[r, t - 1] = row
        return [logits]


def fake_model(model_dir: str) -> MiniModel:
    m = object.__new__(MiniModel)  # MiniModel's search code, without ONNX sessions
    m.tokenizer = Tokenizer.from_json_text(_read_text(os.path.join(model_dir, "tokenizer.json")))
    m.abbreviations = load_abbreviations(os.path.join(model_dir, "abbreviations.tsv"))
    vocab_size = max(m.tokenizer.vocab.values()) + 1
    m.encoder = FakeEncoder()
    m.decoder = FakeDecoder(vocab_size)
    m._hidden_name = "encoder_hidden_states"
    m._logits_name = "logits"
    m.max_out = MAX_OUT
    m.decoder_stats = {}
    m.encoder_stats = [0, 0.0]
    m.load_ms = {}
    return m


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--model", default=os.path.join(REPO, "models/akkhara-mini/onnx"),
                   help="folder with tokenizer.json and abbreviations.tsv")
    p.add_argument("--real-chat", default=os.path.join(REPO, "web/parity/stress.tsv"))
    p.add_argument("--context", default=os.path.join(REPO, "docs/eval/context.tsv"))
    p.add_argument("--beams", type=int, default=5)
    p.add_argument("--k", type=int, default=5)
    p.add_argument("--chunk", type=int, default=6)
    p.add_argument("--json", required=True)
    args = p.parse_args()

    model = fake_model(args.model)
    ns = argparse.Namespace(chunk=args.chunk, k=args.k, beams=args.beams)
    real = evalmod.run_rows(model, evalmod.read_tsv(args.real_chat, ["sing", "expected"]), ns)
    ctx = evalmod.run_rows(model, evalmod.read_tsv(args.context, ["sing", "expected", "ambiguous"]), ns)
    by_word: dict = {}
    for r in ctx:
        w = by_word.setdefault(r["ambiguous"], {"rows": 0, "top1": 0})
        w["rows"] += 1
        w["top1"] += int(r["top1_ok"])

    keep = ("line", "sing", "expected", "note", "ambiguous", "quick", "candidates", "segments", "top1",
            "top1_ok", "top5_ok", "quick_ok", "top1_edits", "quick_edits")
    doc = {
        "tool": "web/parity/fake_reference.py",
        "format": 1,
        "model": {"fake": FAKE_MODEL_ID, "dir": args.model, "abbreviations": len(model.abbreviations),
                  "sha256": {f: evalmod.sha256(os.path.join(args.model, f))
                             for f in ("tokenizer.json", "abbreviations.tsv")}},
        "runtime": {"numpy": np.__version__},
        "settings": {"beams": args.beams, "k": args.k, "chunk_words": args.chunk, "max_in": MAX_IN,
                     "max_out": MAX_OUT, "punct": "".join(sorted(PUNCT))},
        "real_chat": {"file": os.path.relpath(args.real_chat, REPO), "summary": evalmod.summarize(real),
                      "rows": [{k: r[k] for k in keep if k in r} for r in real]},
        "context": {"file": os.path.relpath(args.context, REPO), "summary": evalmod.summarize(ctx),
                    "by_ambiguous": dict(sorted(by_word.items())),
                    "rows": [{k: r[k] for k in keep if k in r} for r in ctx]},
    }
    os.makedirs(os.path.dirname(os.path.abspath(args.json)), exist_ok=True)
    with open(args.json, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, indent=1, sort_keys=True)
        f.write("\n")
    n = len(real) + len(ctx)
    print(f"[fake] {n} rows, {args.beams} beams, top-{args.k}, {args.chunk}-word chunks -> {args.json}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
