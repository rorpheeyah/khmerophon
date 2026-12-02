"""Python port of android/app/src/main/java/com/akkhara/keyboard/MiniModel.kt (line by line).

  1. tokenizer: every Unicode code point -> an id (tokenizer.json model.vocab), unk = 2,
     at most maxIn - 1 = 159 ids, then </s> = 1
  2. encoder: ids -> hidden states (once per chunk)
  3. decoder: hidden states + Khmer letters so far -> scores for the next letter (no KV cache:
     the whole prefix is re-run every step, exactly like the app)
     greedy = best letter each step (#1); beam = top-k with the app's beam search

KvMiniModel (W2): the same search on the KV-cache export of tools/model/export.py (docs/model-io.md):
the decoder sees only the newest letter per beam plus the cached keys / values; the cross-attention
keys / values are computed once per input. open_model() picks the class from the files in the folder
(a folder with a ByT5 byte tokenizer instead of tokenizer.json: byte_model.KvByteModel, eval only).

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
KV_ENCODER_FILE = "encoder_model.int8.onnx"          # tools/model/export.py
KV_DECODER_FILE = "decoder_model_merged.int8.onnx"   # decoder with and without past, one graph (If node)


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
                 encoder_file: str = ENCODER_FILE, decoder_file: str = DECODER_FILE,
                 kleidiai: bool = False):
        """threads = 0: ORT default intra-op threads (the app sets 4). Graph optimisation ALL.

        kleidiai = False: native ORT's KleidiAI int8 kernels (Apple arm64) are switched off, so Mac =
        Linux CI = browser (wasm) to 4 decimals; KleidiAI-off numbers are the reference (owner decision
        2026-12-02). On machines without KleidiAI the option changes nothing.
        """
        opts = ort.SessionOptions()
        if threads > 0:
            opts.intra_op_num_threads = threads
        opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
        opts.log_severity_level = 3
        if not kleidiai:
            opts.add_session_config_entry("mlas.disable_kleidiai", "1")
        self.kleidiai = kleidiai
        self.encoder_file = encoder_file
        self.decoder_file = decoder_file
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
        self.tokenizer = self._load_tokenizer(model_dir)
        self.max_out = MAX_OUT  # decoder steps per input (byte_model.KvByteModel: more, one per byte)

        # decoder call statistics (for bench.py): batch size -> [calls, seconds]; encoder: [calls, seconds]
        self.decoder_stats: dict[int, list] = {}
        self.encoder_stats: list = [0, 0.0]

    def _load_tokenizer(self, model_dir: str) -> "Tokenizer":
        return Tokenizer.from_json_text(_read_text(os.path.join(model_dir, "tokenizer.json")))

    # ---- model calls ---------------------------------------------------------------------
    def _encode(self, text: str) -> _Encoded:
        ids = np.array([self.tokenizer.encode(text)], dtype=np.int64)
        mask = np.ones_like(ids)
        t0 = time.perf_counter()
        hidden = self.encoder.run([self._hidden_name], {"input_ids": ids, "attention_mask": mask})[0]
        self.encoder_stats[0] += 1
        self.encoder_stats[1] += time.perf_counter() - t0
        return _Encoded(np.ascontiguousarray(hidden, dtype=np.float32), mask)

    def _decoder_state(self, enc: _Encoded):
        """Per-input decoder state (here: just the encoder output; KvMiniModel adds the cache)."""
        return enc

    def _step(self, state, prefixes: list[list[int]], parents: Optional[list[int]]) -> np.ndarray:
        """Log-probabilities [b, V] of the next letter after each prefix. parents[i] = the row of the
        previous step that prefixes[i] grew from (None at the first step). Here every step re-runs
        the whole prefix, so parents is not needed."""
        return self._next_log_probs(state, prefixes)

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
        state = self._decoder_state(self._encode(text))
        seq = [PAD]
        parents: Optional[list[int]] = None
        for _ in range(self.max_out):
            if cancelled is not None and cancelled():
                return self.tokenizer.decode(seq)
            lp = self._step(state, [seq], parents)[0]
            parents = [0]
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
        state = self._decoder_state(self._encode(text))
        seqs: list[list[int]] = [[PAD]]
        parents: Optional[list[int]] = None                 # row of the previous step per prefix
        scores = np.zeros(1, dtype=np.float32)
        finished: list[tuple[np.float32, list[int]]] = []
        for step in range(self.max_out):
            if cancelled is not None and cancelled():
                return []
            lp = self._step(state, seqs, parents)           # [b, V] float32
            vocab = lp.shape[1]
            flat = (scores[:, None] + lp).ravel()             # float32, (beam, token) order
            # all (beam, letter) pairs, best first (stable); keep the top 2 x beams
            order = np.argsort(-flat, kind="stable")[: 2 * beams]
            new_seqs: list[list[int]] = []
            new_parents: list[int] = []
            new_scores: list[np.float32] = []
            for idx in order:
                bi, tok = divmod(int(idx), vocab)
                s = flat[idx]
                seq = seqs[bi] + [tok]
                if tok == EOS:
                    finished.append((s / np.float32(len(seq) - 1), seq))
                else:
                    new_seqs.append(seq)
                    new_parents.append(bi)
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
            parents = new_parents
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


# ---- W2: the KV-cache export ---------------------------------------------------------------------
class _KvState:
    """Decoder state for one input: encoder output, cross-attention cache (batch 1, computed once),
    self-attention cache of the last step (one row per prefix)."""
    __slots__ = ("enc", "cross", "self_kv", "masks")

    def __init__(self, enc: _Encoded):
        self.enc = enc
        self.cross: Optional[dict[str, np.ndarray]] = None   # past_key_values.{l}.encoder.{key,value}
        self.self_kv: Optional[list[np.ndarray]] = None      # present.{l}.decoder.{key,value}, [b, h, t, d]
        self.masks: dict[int, np.ndarray] = {}               # encoder_attention_mask per batch size


class KvMiniModel(MiniModel):
    """akkhara-mini with a KV cache (tools/model/export.py; names and shapes: docs/model-io.md).

    Same tokenizer, same search code and numerics as MiniModel; only the decoder call differs:
      first step    use_cache_branch = False, empty past: logits + self cache + cross cache
      later steps   use_cache_branch = True: the newest letter of each prefix + the cache;
                    the self cache is reordered to the parent beams (one gather per step, none when
                    the order did not change); the cross cache stays batch 1 (MatMul broadcasts it to
                    every beam, checked: identical logits) and encoder_hidden_states is empty
                    (the cached branch never reads it), so nothing of the encoder side is copied
                    per beam or per step.
    """

    def __init__(self, model_dir: str, threads: int = 0, encoder_file: str = KV_ENCODER_FILE,
                 decoder_file: str = KV_DECODER_FILE, kleidiai: bool = False):
        super().__init__(model_dir, threads, encoder_file, decoder_file, kleidiai)
        ins = {i.name: i for i in self.decoder.get_inputs()}
        self._self_names = sorted((n for n in ins if n.startswith("past_key_values.") and ".decoder." in n),
                                  key=_kv_order)
        self._cross_names = sorted((n for n in ins if n.startswith("past_key_values.") and ".encoder." in n),
                                   key=_kv_order)
        if not self._self_names or len(self._self_names) != len(self._cross_names):
            raise ValueError(f"{decoder_file}: not a KV-cache decoder (inputs {sorted(ins)})")
        shape = ins[self._self_names[0]].shape                     # [batch, heads, past, d_kv]
        self._heads, self._d_kv = int(shape[1]), int(shape[3])
        self._d_model = int(ins["encoder_hidden_states"].shape[2])
        outs = [o.name for o in self.decoder.get_outputs()]
        self._present_self = [n.replace("past_key_values.", "present.") for n in self._self_names]
        self._present_cross = [n.replace("past_key_values.", "present.") for n in self._cross_names]
        missing = [n for n in ["logits", *self._present_self, *self._present_cross] if n not in outs]
        if missing:
            raise ValueError(f"{decoder_file}: outputs {missing} not found")
        self._hidden_name = self.encoder.get_outputs()[0].name   # last_hidden_state

    def _decoder_state(self, enc: _Encoded) -> _KvState:
        return _KvState(enc)

    def _mask(self, state: _KvState, b: int) -> np.ndarray:
        m = state.masks.get(b)
        if m is None:
            m = state.masks[b] = np.repeat(state.enc.mask, b, axis=0)
        return m

    def _step(self, state: _KvState, prefixes: list[list[int]], parents: Optional[list[int]]) -> np.ndarray:
        b = len(prefixes)
        ids = np.array([[p[-1]] for p in prefixes], dtype=np.int64)   # [b, 1]: the newest letter only
        feeds = {"input_ids": ids, "encoder_attention_mask": self._mask(state, b)}
        if state.self_kv is None:  # first step: no cache yet
            if any(len(p) != 1 for p in prefixes):
                raise ValueError("the first KV step must start from the decoder start token")
            empty = np.zeros((b, self._heads, 0, self._d_kv), dtype=np.float32)
            feeds["encoder_hidden_states"] = np.repeat(state.enc.hidden, b, axis=0) if b > 1 else state.enc.hidden
            feeds["use_cache_branch"] = np.array([False])
            for n in self._self_names + self._cross_names:
                feeds[n] = empty
            fetch = ["logits", *self._present_self, *self._present_cross]
        else:
            if parents is None or len(parents) != b:
                raise ValueError("every later step needs the parent row of each prefix")
            identity = parents == list(range(len(parents))) and b == state.self_kv[0].shape[0]
            for n, arr in zip(self._self_names, state.self_kv):
                feeds[n] = arr if identity else arr[parents]          # gather: [b, h, t, d]
            feeds.update(state.cross)
            feeds["encoder_hidden_states"] = np.zeros((b, 0, self._d_model), dtype=np.float32)
            feeds["use_cache_branch"] = np.array([True])
            fetch = ["logits", *self._present_self]
        t0 = time.perf_counter()
        out = self.decoder.run(fetch, feeds)
        st = self.decoder_stats.setdefault(b, [0, 0.0])
        st[0] += 1
        st[1] += time.perf_counter() - t0
        n_self = len(self._present_self)
        state.self_kv = out[1:1 + n_self]
        if state.cross is None:
            cross = out[1 + n_self:]
            if b > 1:  # keep one row: every row is the same input
                cross = [c[:1] for c in cross]
            state.cross = dict(zip(self._cross_names, cross))
        last = np.ascontiguousarray(out[0][:, -1, :], dtype=np.float32)
        return log_softmax_rows(last)


def _kv_order(name: str) -> tuple:
    """past_key_values.{layer}.{decoder|encoder}.{key|value} -> (layer, kind, key/value)."""
    parts = name.split(".")
    return int(parts[1]), parts[2], parts[3]


def open_model(model_dir: str, threads: int = 0, encoder_file: Optional[str] = None,
               decoder_file: Optional[str] = None, kleidiai: bool = False) -> MiniModel:
    """The original model (encoder.int8.onnx + decoder.int8.onnx) or the KV-cache export
    (encoder_model.int8.onnx + decoder_model_merged.int8.onnx), from the files in the folder.
    A folder with a ByT5 byte tokenizer (tools/model/export_byt5.py, eval only): byte_model.KvByteModel."""
    import byte_model  # here, not at the top: byte_model imports this module
    if byte_model.is_byte_model_dir(model_dir):
        return byte_model.KvByteModel(model_dir, threads, encoder_file or KV_ENCODER_FILE,
                                      decoder_file or KV_DECODER_FILE, kleidiai)
    if decoder_file is None:
        kv = os.path.exists(os.path.join(model_dir, KV_DECODER_FILE))
        orig = os.path.exists(os.path.join(model_dir, DECODER_FILE))
        if kv and orig:
            raise ValueError(f"{model_dir} has both {DECODER_FILE} and {KV_DECODER_FILE}: pass --decoder")
        decoder_file = KV_DECODER_FILE if kv else DECODER_FILE
    if decoder_file == KV_DECODER_FILE:
        return KvMiniModel(model_dir, threads, encoder_file or KV_ENCODER_FILE, decoder_file, kleidiai)
    return MiniModel(model_dir, threads, encoder_file or ENCODER_FILE, decoder_file, kleidiai)
