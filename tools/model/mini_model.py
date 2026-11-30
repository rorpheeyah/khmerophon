"""Python port of android/app/src/main/java/com/akkhara/keyboard/MiniModel.kt (line by line).

  1. tokenizer: every Unicode code point -> an id (tokenizer.json model.vocab), unk = 2,
     at most maxIn - 1 = 159 ids, then </s> = 1
  2. encoder: ids -> hidden states (once per chunk)
  3. decoder: hidden states + Khmer letters so far -> scores for the next letter (no KV cache:
     the whole prefix is re-run every step, exactly like the app)
     greedy = best letter each step (#1); beam = top-k with the app's beam search

Numerics follow the Kotlin code: float32 scores, logSoftmax with a float64 sequential sum and a
float32 result, a STABLE descending sort over (beam, token) insertion order.
"""
import json
import os
import time
from typing import Callable, Optional

import numpy as np
import onnxruntime as ort

import ktcompat as kt

PAD = 0   # T5: the decoder starts from <pad>
EOS = 1   # </s>
UNK = 2   # unknown character
MAX_IN = 160
MAX_OUT = 160

ENCODER_FILE = "encoder.int8.onnx"
DECODER_FILE = "decoder.int8.onnx"


def _read_text(path: str) -> str:
    # String(bytes, Charsets.UTF_8) never throws: malformed bytes become U+FFFD
    with open(path, "rb") as f:
        return f.read().decode("utf-8", errors="replace")


def parse_abbreviations(text: str) -> dict[str, str]:
    """abbreviations.tsv: abbreviation -> full Khmer name (MiniModel.kt lines 45-50)."""
    out: dict[str, str] = {}
    for line in kt.line_sequence(text):
        if kt.is_blank(line) or line.startswith("#") or line.startswith("abbreviation\t"):
            continue
        parts = line.split("\t")  # Kotlin split('\t') keeps empty fields, like str.split
        if len(parts) >= 2:
            out[kt.lowercase(kt.trim(parts[0]))] = kt.trim(parts[1])  # toMap(): later wins
    return out


def load_abbreviations(path: str) -> dict[str, str]:
    try:
        return parse_abbreviations(_read_text(path))
    except Exception:  # optional file, like the app
        return {}


class Tokenizer:
    """One id per Unicode code point (= the Python Split(".") pre-tokenizer), then </s>."""

    def __init__(self, vocab: dict[str, int]):
        self.vocab = vocab
        self.id_to_char = {}
        for ch, i in vocab.items():  # associate {}: a later duplicate id wins
            self.id_to_char[i] = ch

    @classmethod
    def from_json_text(cls, text: str) -> "Tokenizer":
        v = json.loads(text)["model"]["vocab"]
        return cls({k: int(i) for k, i in v.items()})

    def encode(self, text: str) -> list[int]:
        ids: list[int] = []
        for ch in text:  # Python iterates code points (Kotlin: codePointAt / charCount)
            if len(ids) >= MAX_IN - 1:
                break
            ids.append(self.vocab.get(ch, UNK))
        ids.append(EOS)
        return ids

    def decode(self, ids: list[int]) -> str:
        return "".join(self.id_to_char.get(i, "") for i in ids if i > UNK)


def log_softmax_rows(x: np.ndarray) -> np.ndarray:
    """MiniModel.logSoftmax for each row of a float32 [b, V] array.

    m = max (float32); s = sum of exp((v - m).toDouble()) in float64, left to right
    (np.cumsum is sequential, np.sum is pairwise); log = m + log(s).toFloat(); x - log in float32.
    """
    m = x.max(axis=1)
    d = (x - m[:, None]).astype(np.float64)
    s = np.cumsum(np.exp(d), axis=1)[:, -1]
    log = m + np.log(s).astype(np.float32)
    return x - log[:, None]


class _Encoded:
    __slots__ = ("hidden", "mask")

    def __init__(self, hidden: np.ndarray, mask: np.ndarray):
        self.hidden = hidden  # float32 [1, srcLen, dim]
        self.mask = mask      # int64 [1, srcLen]


class MiniModel:
    def __init__(self, model_dir: str, threads: int = 0,
                 encoder_file: str = ENCODER_FILE, decoder_file: str = DECODER_FILE):
        """threads = 0: ORT default intra-op threads (the app sets 4). Graph optimisation ALL."""
        opts = ort.SessionOptions()
        if threads > 0:
            opts.intra_op_num_threads = threads
        opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
        opts.log_severity_level = 3
        providers = ["CPUExecutionProvider"]

        def asset(name: str) -> bytes:
            with open(os.path.join(model_dir, name), "rb") as f:
                return f.read()

        self.load_ms: dict[str, float] = {}
        t = time.perf_counter()
        self.encoder = ort.InferenceSession(asset(encoder_file), sess_options=opts, providers=providers)
        self.load_ms["encoder"] = (time.perf_counter() - t) * 1000
        t = time.perf_counter()
        self.decoder = ort.InferenceSession(asset(decoder_file), sess_options=opts, providers=providers)
        self.load_ms["decoder"] = (time.perf_counter() - t) * 1000
        self._logits_name = self.decoder.get_outputs()[0].name  # Kotlin: out[0]
        self._hidden_name = self.encoder.get_outputs()[0].name

        self.abbreviations = load_abbreviations(os.path.join(model_dir, "abbreviations.tsv"))
        self.tokenizer = Tokenizer.from_json_text(_read_text(os.path.join(model_dir, "tokenizer.json")))

        # decoder call statistics (for bench.py): batch size -> [calls, seconds]
        self.decoder_stats: dict[int, list] = {}

    # ---- model calls ---------------------------------------------------------------------
    def _encode(self, text: str) -> _Encoded:
        ids = np.array([self.tokenizer.encode(text)], dtype=np.int64)
        mask = np.ones_like(ids)
        hidden = self.encoder.run([self._hidden_name], {"input_ids": ids, "attention_mask": mask})[0]
        return _Encoded(np.ascontiguousarray(hidden, dtype=np.float32), mask)

    def _next_log_probs(self, enc: _Encoded, prefixes: list[list[int]]) -> np.ndarray:
        """Log-probabilities [b, V] of the next letter for each prefix (all for the same input)."""
        b = len(prefixes)
        dec = np.array(prefixes, dtype=np.int64)          # [b, t]
        hidden = np.repeat(enc.hidden, b, axis=0)         # copied once per beam, like the app
        mask = np.repeat(enc.mask, b, axis=0)
        t0 = time.perf_counter()
        logits = self.decoder.run([self._logits_name], {
            "decoder_input_ids": dec, "encoder_hidden_states": hidden, "attention_mask": mask})[0]
        st = self.decoder_stats.setdefault(b, [0, 0.0])
        st[0] += 1
        st[1] += time.perf_counter() - t0
        last = np.ascontiguousarray(logits[:, -1, :], dtype=np.float32)  # only the LAST position
        return log_softmax_rows(last)

    # ---- greedy: #1 only (typing) --------------------------------------------------------
    def greedy(self, text: str, cancelled: Optional[Callable[[], bool]] = None) -> str:
        if kt.is_blank(text):
            return ""
        enc = self._encode(text)
        seq = [PAD]
        for _ in range(MAX_OUT):
            if cancelled is not None and cancelled():
                return self.tokenizer.decode(seq)
            lp = self._next_log_probs(enc, [seq])[0]
            best = int(np.argmax(lp))  # first index of the maximum, like `if (lp[i] > lp[best])`
            if best == EOS:
                return self.tokenizer.decode(seq)
            seq.append(best)
        return self.tokenizer.decode(seq)

    # ---- beam search: top-k --------------------------------------------------------------
    def top_k(self, text: str, k: int = 5, beams: int = 5,
              cancelled: Optional[Callable[[], bool]] = None) -> list[tuple[str, np.float32]]:
        """Top-k (khmer, score). Score = sum of log-probs / length, like transformers' generate."""
        if kt.is_blank(text):
            return []
        enc = self._encode(text)
        seqs: list[list[int]] = [[PAD]]
        scores = np.zeros(1, dtype=np.float32)
        finished: list[tuple[np.float32, list[int]]] = []
        for step in range(MAX_OUT):
            if cancelled is not None and cancelled():
                return []
            lp = self._next_log_probs(enc, seqs)              # [b, V] float32
            vocab = lp.shape[1]
            flat = (scores[:, None] + lp).ravel()             # float32, (beam, token) order
            # all (beam, letter) pairs, best first (stable); keep the top 2 x beams
            order = np.argsort(-flat, kind="stable")[: 2 * beams]
            new_seqs: list[list[int]] = []
            new_scores: list[np.float32] = []
            for idx in order:
                bi, tok = divmod(int(idx), vocab)
                s = flat[idx]
                seq = seqs[bi] + [tok]
                if tok == EOS:
                    finished.append((s / np.float32(len(seq) - 1), seq))
                else:
                    new_seqs.append(seq)
                    new_scores.append(s)
                if len(new_seqs) == beams:
                    break
            if len(finished) >= k and new_scores:
                worst_kept = sorted((f[0] for f in finished), reverse=True)[k - 1]
                if max(new_scores) / np.float32(step + 1) < worst_kept:
                    break
            if not new_seqs:
                break
            seqs = new_seqs
            scores = np.array(new_scores, dtype=np.float32)
        if len(finished) < k:
            for i, q in enumerate(seqs):
                finished.append((scores[i] / np.float32(max(1, len(q) - 1)), q))
        out: list[tuple[str, np.float32]] = []
        seen: set[str] = set()
        for s, q in sorted(finished, key=lambda f: f[0], reverse=True):  # stable, like sortedByDescending
            txt = self.tokenizer.decode(q)
            if txt not in seen:
                seen.add(txt)
                out.append((txt, s))
            if len(out) == k:
                break
        return out
