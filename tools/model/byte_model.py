"""ByT5 byte tokenizer + KV-cache model for the EVAL-ONLY ByT5-Small comparison (docs/eval/BYT5.md).

EVAL ONLY: muyleanging/Akkhara-ByT5-Small-Khmer is measured on desktop next to akkhara-mini under the
owner's exception to hard rule 4 (2026-12-02, evaluation only). Its weights and exports never go into
web/, the app, CI or git (tools/model/export_byt5.py writes them to git-ignored folders).

KvByteModel = mini_model.KvMiniModel (same KV decoder loop, greedy, beam search, numerics; LiveEngine and
the keyboard rules on top are unchanged) with two differences:
  tokenizer  ByteTokenizer, built from the model's own tokenizer_config.json, added_tokens.json and
             config.json and checked against them on load (nothing assumed):
               <pad> 0 = decoder start, </s> 1, <unk> 2 (the same ids as akkhara-mini's PAD / EOS / UNK)
               byte b -> id b + offset; offset = 3 = the number of special ids below the byte range
               <extra_id_0..124> = ids 259..383 (never produced by encode, dropped by decode)
             encode: the UTF-8 bytes of the text, at most MAX_IN - 1 = 159, then </s>   (ByT5Tokenizer)
             decode: the bytes of the ids in [offset, offset + 256), UTF-8 with errors="ignore"
                     (ByT5Tokenizer.convert_tokens_to_string with skip_special_tokens=True)
             tools/model/export_byt5.py checks this class against transformers' ByT5Tokenizer.
  max_out    3 * MAX_OUT = 480 decoder steps (bytes): the Mini's 160-letter limit for Khmer text,
             where every letter is 3 UTF-8 bytes.
A ByT5 folder (models/akkhara-byt5-small-kv/onnx) has no tokenizer.json; mini_model.open_model() sends it
here. File names are the Mini KV ones: encoder_model.int8.onnx + decoder_model_merged.int8.onnx (default),
or encoder_model.onnx + decoder_model_merged.onnx (fp32) with --encoder / --decoder.
"""
import json
import os

from mini_model import EOS, KV_DECODER_FILE, KV_ENCODER_FILE, MAX_IN, MAX_OUT, PAD, UNK, KvMiniModel

TOKENIZER_CONFIG = "tokenizer_config.json"
ADDED_TOKENS = "added_tokens.json"
CONFIG = "config.json"
BYTE_MAX_OUT = 3 * MAX_OUT


def _load_json(path: str) -> dict:
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def is_byte_model_dir(model_dir: str) -> bool:
    """A folder with a ByT5 tokenizer config and no tokenizer.json (the akkhara-mini folders have one)."""
    if os.path.exists(os.path.join(model_dir, "tokenizer.json")):
        return False
    path = os.path.join(model_dir, TOKENIZER_CONFIG)
    if not os.path.exists(path):
        return False
    try:
        return _load_json(path).get("tokenizer_class") == "ByT5Tokenizer"
    except ValueError:
        return False


class ByteTokenizer:
    """UTF-8 bytes + ByT5's special-token offset (ids read from the model's files, see the module doc)."""

    def __init__(self, offset: int, pad: int, eos: int, unk: int, vocab_size: int):
        self.offset, self.pad, self.eos, self.unk, self.vocab_size = offset, pad, eos, unk, vocab_size

    @classmethod
    def from_dir(cls, model_dir: str) -> "ByteTokenizer":
        cfg = _load_json(os.path.join(model_dir, TOKENIZER_CONFIG))
        conf = _load_json(os.path.join(model_dir, CONFIG))
        where = os.path.join(model_dir, TOKENIZER_CONFIG)
        if cfg.get("tokenizer_class") != "ByT5Tokenizer":
            raise ValueError(f"{where}: tokenizer_class is {cfg.get('tokenizer_class')!r}, not ByT5Tokenizer")
        if not isinstance(cfg.get("added_tokens_decoder"), dict):
            raise ValueError(f"{where}: no added_tokens_decoder")
        decoder = {int(i): t["content"] for i, t in cfg["added_tokens_decoder"].items()}
        by_name = {c: i for i, c in decoder.items()}
        try:
            pad, eos, unk = by_name[cfg["pad_token"]], by_name[cfg["eos_token"]], by_name[cfg["unk_token"]]
        except KeyError as e:
            raise ValueError(f"{where}: special token {e} not in added_tokens_decoder") from e
        low = sorted(i for i, c in decoder.items() if not c.startswith("<extra_id_"))
        offset = len(low)
        if low != list(range(offset)) or set(low) != {pad, eos, unk}:
            raise ValueError(f"{where}: special ids {low} are not exactly <pad> </s> <unk> at 0..{offset - 1}")
        vocab = int(conf["vocab_size"])
        extras = sorted(i for i, c in decoder.items() if c.startswith("<extra_id_"))
        if extras != list(range(offset + 256, vocab)) or any(
                decoder[i] != f"<extra_id_{i - offset - 256}>" for i in extras):
            raise ValueError(f"{where}: <extra_id_*> are not ids {offset + 256}..{vocab - 1} in order")
        added_path = os.path.join(model_dir, ADDED_TOKENS)
        if os.path.exists(added_path) and _load_json(added_path) != {decoder[i]: i for i in extras}:
            raise ValueError(f"{added_path} does not match the <extra_id_*> of {TOKENIZER_CONFIG}")
        # the search code (mini_model) uses PAD as decoder start, EOS as end, UNK as the lowest real id - 1
        start = conf.get("decoder_start_token_id")
        if (pad, eos, unk) != (PAD, EOS, UNK) or start != PAD or conf.get("eos_token_id") != EOS:
            raise ValueError(f"{model_dir}: pad / eos / unk / decoder start = {pad} / {eos} / {unk} / {start}, "
                             f"the search expects {PAD} / {EOS} / {UNK} / {PAD}")
        return cls(offset, pad, eos, unk, vocab)

    def encode(self, text: str) -> list[int]:
        ids = [b + self.offset for b in text.encode("utf-8")[: MAX_IN - 1]]
        ids.append(self.eos)
        return ids

    def decode(self, ids: list[int]) -> str:
        lo, hi = self.offset, self.offset + 256
        return bytes(i - lo for i in ids if lo <= i < hi).decode("utf-8", errors="ignore")


class KvByteModel(KvMiniModel):
    """ByT5-Small KV-cache export (tools/model/export_byt5.py; I/O: docs/model-io-byt5.md). Eval only."""

    byte_tokenizer = True
    tokenizer_files = (TOKENIZER_CONFIG, ADDED_TOKENS, CONFIG)

    def __init__(self, model_dir: str, threads: int = 0, encoder_file: str = KV_ENCODER_FILE,
                 decoder_file: str = KV_DECODER_FILE, kleidiai: bool = False):
        super().__init__(model_dir, threads, encoder_file, decoder_file, kleidiai)
        self.max_out = BYTE_MAX_OUT

    def _load_tokenizer(self, model_dir: str) -> ByteTokenizer:
        return ByteTokenizer.from_dir(model_dir)
