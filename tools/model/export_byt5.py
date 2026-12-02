#!/usr/bin/env python3
"""EVAL ONLY: muyleanging/Akkhara-ByT5-Small-Khmer to ONNX with a KV cache, fp32 + int8 (docs/eval/BYT5.md).

The owner allowed this model as an exception to hard rule 4 for evaluation only (2026-12-02): it is
measured on desktop next to akkhara-mini and never shipped. Nothing this script makes goes into web/,
the app, CI or git: the download stays in tools/model/out/, the export in models/ (both git-ignored).

    bash tools/model/run_byt5.sh                      # one command: this export + every ByT5 measurement
    python tools/model/export_byt5.py [--out DIR] [--if-needed] [--update-sums] [--atol X]   (export venv only)

Output, default models/akkhara-byt5-small-kv/onnx/ (I/O: docs/model-io-byt5.md):
    encoder_model.onnx, decoder_model_merged.onnx              fp32
    encoder_model.int8.onnx, decoder_model_merged.int8.onnx    dynamic int8, the Mini export's settings
    tokenizer_config.json, added_tokens.json, config.json, generation_config.json   unchanged from the pin
    abbreviations.tsv     akkhara-mini's table, unchanged (scripts/get_model.sh pin): same engine as the Mini
    NOTICE.txt            credit, licence, EVAL ONLY
    SHA256SUMS            of the files above
tools/model/byt5.SHA256SUMS (committed) = the SHA-256 of every downloaded and produced file; the run fails
when one differs (--update-sums rewrites it after a deliberate change).

Steps (the same approach as tools/model/export.py, which this reuses):
  1. Download the files below from huggingface.co at the pinned commit, every byte SHA-256 checked
     (model.safetensors: the Hugging Face LFS oid). Cached in tools/model/out/byt5-hf-<commit>/.
  2. T5ForConditionalGeneration from model.safetensors only, with tie_word_embeddings=False. Why: the
     checkpoint was saved by transformers 5.22.1, which always writes tie_word_embeddings: true and keeps
     the output scaling in a new field (scale_decoder_outputs: false); the file holds its own lm_head.weight,
     different from shared.weight, and transformers 5 does not tie two tensors that are both present and
     differ (modeling_utils.tie_weights). The pinned transformers 4.57.6 reads tie_word_embeddings: true as
     "lm_head = shared, logits scaled by d_model^-0.5", a different model. tie_word_embeddings=False there
     means: own lm_head, no scaling = the model as trained from google/byt5-small (T5 v1.1). Checked below:
     lm_head equals the file's tensor, the model card's three examples come out as #1, and loaded as written
     (tied + scaled) none of them does.
  3. ByteTokenizer (tools/model/byte_model.py, used by eval / bench) against transformers' ByT5Tokenizer
     from the same tokenizer_config.json: same ids for every check input, same text back.
  4. PyTorch reference: greedy output of every check input (the card's examples, docs/eval/*.tsv,
     web/parity/stress.tsv), and the card's examples with the card's own call (5 beams, 5 returned, 128 new
     tokens): #1 must be the card's output.
  5. Optimum ONNX export, task text2text-generation-with-past, opset 18, validated against PyTorch (a
     tolerance miss is fatal); dynamic int8 (QInt8, per_channel=False, reduce_range=False); the decoders
     merged into one graph per precision (optimum merge_decoders).
  6. ONNX fp32 with the KV loop of byte_model.KvByteModel, greedy, on the same check inputs: must equal
     PyTorch's greedy text on all of them.
  7. SHA256SUMS; compared with tools/model/byt5.SHA256SUMS.

Security-by-Default: pinned commit (never main); only .safetensors (a pickle file in the source folder stops
the export and torch.load raises while this runs); never trust_remote_code; transformers offline after the
download; only in the pinned venv (tools/model/requirements-export.txt, --require-hashes); PYTHONHASHSEED=0.
"""
import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import export as kvexport  # noqa: E402  (tools/model/export.py: venv check, pinned download, sha256)
from export import ExportError, sha256  # noqa: E402

REPO = kvexport.REPO
HF_REPO = "muyleanging/Akkhara-ByT5-Small-Khmer"
HF_SHA = "5fe44e30b7253e6d73fb6af9c2735d005ef049e1"   # last modified 2026-11-11; never `main`
# sha256 at HF_SHA: the Hugging Face LFS oid for model.safetensors, the plain hash of the JSON files
SOURCE_SHA256 = {
    "config.json": "211478b6272fbed803679b670df98ad814190116eab960b98a7a4315ddffada0",
    "generation_config.json": "c1a7ecb1262b827c6439b94754b70a16f6f96bfc0b9cc1dfabff32135d48fa8e",
    "tokenizer_config.json": "5584c41912720fe5b80b4bb59f91151f524e96896d10f7e6325221516a034adc",
    "added_tokens.json": "0004781309423057d33b9edf50d2669253d4347873ea33d4e7755cb866f23883",
    "model.safetensors": "992c352e91465b56bfa66905b522ba6114ce5f02cafca50132cf61a35a11c16f",
}
PASSTHROUGH = ("tokenizer_config.json", "added_tokens.json", "config.json", "generation_config.json")
ABBREVIATIONS = "abbreviations.tsv"   # from akkhara-mini (scripts/get_model.sh pin), so the engine is the same
SUMS = os.path.join(HERE, "byt5.SHA256SUMS")
DEFAULT_OUT = os.path.join(REPO, "models/akkhara-byt5-small-kv/onnx")
DEFAULT_CACHE = os.path.join(HERE, "out")
OPSET = kvexport.OPSET
# Optimum's default tolerance for T5 is 1e-5; ByT5-Small's fp32 graphs differ from PyTorch by up to ~3e-4 on the
# logits (3.1e-4 for the decoder without past, 1.0e-4 with past: float rounding in a 300M model; see it with
# --atol 1e-5, which fails and prints the max differences). The stricter check is step 6: ONNX fp32 greedy must
# equal PyTorch greedy on every check input.
ATOL = 5e-4
TASK = kvexport.TASK
ENC, DEC, DEC_PAST = "encoder_model", "decoder_model", "decoder_with_past_model"
FP32 = (f"{ENC}.onnx", f"{DEC}_merged.onnx")
INT8 = (f"{ENC}.int8.onnx", f"{DEC}_merged.int8.onnx")
NOTICE = "NOTICE.txt"
PRODUCED = (*FP32, *INT8, *PASSTHROUGH, ABBREVIATIONS, NOTICE)
CHECK_SETS = ("docs/eval/real_chat.tsv", "docs/eval/context.tsv", "web/parity/stress.tsv")
# The model card's examples at HF_SHA (README.md, "input | output (#1)"); Apache-2.0, Ing Muyleang.
CARD_EXAMPLES = (
    ('nh jg tv sala rean', "ខ្ញុំចង់ទៅសាលារៀន"),
    ('sl oun nah', "ស្រឡាញ់អូនណាស់"),
    ('sok sbay ot haha bro nv alov', "សុខសប្បាយអត់ haha bro នៅឥឡូវ"),
)


def log(msg: str) -> None:
    print(f"[export-byt5] {msg}", file=sys.stderr, flush=True)


def rel(path: str) -> str:
    return os.path.relpath(path, REPO)


# ---- 1. sources -----------------------------------------------------------------------------------------
def fetch_sources(cache: str) -> tuple[str, str]:
    src = os.path.join(cache, f"byt5-hf-{HF_SHA[:12]}")
    os.makedirs(src, exist_ok=True)
    base = f"https://huggingface.co/{HF_REPO}/resolve/{HF_SHA}"
    for name, want in SOURCE_SHA256.items():
        kvexport.fetch(f"{base}/{name}", os.path.join(src, name), want)
    unexpected = sorted(set(os.listdir(src)) - set(SOURCE_SHA256))
    pickles = [f for f in unexpected if f.lower().endswith(kvexport.PICKLE_SUFFIXES)]
    if pickles:
        raise ExportError(f"pickle files in {src}: {pickles} (weights are read from .safetensors only)")
    if unexpected:
        raise ExportError(f"unexpected files in {src}: {unexpected}")
    mini_repo, mini_sha, pins = kvexport.get_model_pins()   # same cache folder as tools/model/export.py
    mini_src = os.path.join(cache, f"hf-{mini_sha[:12]}")
    os.makedirs(mini_src, exist_ok=True)
    abbr = os.path.join(mini_src, ABBREVIATIONS)
    kvexport.fetch(f"https://huggingface.co/{mini_repo}/resolve/{mini_sha}/onnx/{ABBREVIATIONS}", abbr,
                   pins[ABBREVIATIONS])
    return src, abbr


def check_inputs() -> list[str]:
    import eval as evalmod  # tools/model/eval.py (read_tsv)
    texts = [s for s, _ in CARD_EXAMPLES]
    for r in CHECK_SETS:
        path = os.path.join(REPO, r)
        with open(path, encoding="utf-8") as f:
            header = f.readline()
        texts += [row["sing"] for row in evalmod.read_tsv(path, ["sing", "expected"] if "expected" in header
                                                           else ["sing"])]
    return list(dict.fromkeys(texts))


# ---- 2-4. PyTorch model, tokenizer, reference ------------------------------------------------------------
def load_torch(src: str):
    import torch

    def no_pickle(*_a, **_k):
        raise ExportError("torch.load was called: this export reads weights from .safetensors only")
    torch.load = no_pickle
    from safetensors import safe_open
    from transformers import T5ForConditionalGeneration

    model, info = T5ForConditionalGeneration.from_pretrained(
        src, use_safetensors=True, local_files_only=True, output_loading_info=True, tie_word_embeddings=False)
    model.eval()
    with safe_open(os.path.join(src, "model.safetensors"), framework="pt") as f:
        stored = set(f.keys())
        lm_head, shared = f.get_tensor("lm_head.weight"), f.get_tensor("shared.weight")
    # embed_tokens are T5's views of `shared` (never stored); anything else missing or unused is an error
    tied = {"encoder.embed_tokens.weight", "decoder.embed_tokens.weight"}
    bad = {k: [x for x in v if x not in tied] for k, v in info.items() if v}
    bad = {k: v for k, v in bad.items() if v}
    if bad:
        raise ExportError(f"model.safetensors does not match the model: {bad}")
    sd = model.state_dict()
    missing = sorted(stored - set(sd))
    if missing:
        raise ExportError(f"tensors in model.safetensors that the model does not use: {missing}")
    if model.config.tie_word_embeddings or not torch.equal(model.lm_head.weight, lm_head) \
            or torch.equal(lm_head, shared) or not torch.equal(model.shared.weight, shared) \
            or model.encoder.embed_tokens.weight.data_ptr() != model.shared.weight.data_ptr():
        raise ExportError("lm_head / shared are not loaded as stored (own lm_head, no output scaling)")
    params = sum(p.numel() for p in model.parameters())
    log(f"loaded T5ForConditionalGeneration from model.safetensors ({params / 1e6:.1f} M parameters; "
        f"own lm_head, no output scaling)")
    return model, params


def hf_tokenizer(src: str):
    """transformers' ByT5Tokenizer with the values of the model's tokenizer_config.json. (from_pretrained
    fails in transformers 4.57.6: the file was written by transformers 5, whose extra_special_tokens is a
    list.) Its <extra_id_*> ids are checked against added_tokens.json."""
    from transformers import ByT5Tokenizer
    with open(os.path.join(src, "tokenizer_config.json"), encoding="utf-8") as f:
        cfg = json.load(f)
    with open(os.path.join(src, "added_tokens.json"), encoding="utf-8") as f:
        added = json.load(f)
    tok = ByT5Tokenizer(eos_token=cfg["eos_token"], unk_token=cfg["unk_token"], pad_token=cfg["pad_token"],
                        extra_ids=int(cfg.get("extra_ids", 0)),
                        additional_special_tokens=cfg["additional_special_tokens"])
    got = {t: tok.convert_tokens_to_ids(t) for t in added}
    if got != added or [tok.pad_token_id, tok.eos_token_id, tok.unk_token_id] != [0, 1, 2]:
        raise ExportError("ByT5Tokenizer built from tokenizer_config.json does not match added_tokens.json")
    return tok


def check_tokenizer(src: str, texts: list[str]) -> int:
    from byte_model import ByteTokenizer
    hf = hf_tokenizer(src)
    ours = ByteTokenizer.from_dir(src)
    n = 0
    for t in texts:
        a, b = hf(t)["input_ids"], ours.encode(t)
        if a != b:
            raise ExportError(f"ByteTokenizer.encode differs from ByT5Tokenizer for {t!r}: {b} vs {a}")
        if ours.decode(b) != hf.decode(a, skip_special_tokens=True):
            raise ExportError(f"ByteTokenizer.decode differs from ByT5Tokenizer for {t!r}")
        n += 1
    # special and <extra_id_*> ids are dropped; a cut UTF-8 sequence is ignored, like ByT5Tokenizer
    for ids in ([0, 1, 2, 259, 383], [0, 3 + 0xE1, 3 + 0x9E, 1], [0, *ours.encode("ខ្")[:-2], 300, 1]):
        if ours.decode(ids) != hf.decode(ids, skip_special_tokens=True):
            raise ExportError(f"ByteTokenizer.decode differs from ByT5Tokenizer for ids {ids}")
    log(f"ByteTokenizer = transformers ByT5Tokenizer on {n} inputs (+3 special / cut-byte cases); "
        f"offset {ours.offset}, vocab {ours.vocab_size}")
    return n


def torch_reference(model, src: str, texts: list[str], max_out: int) -> tuple[dict, list]:
    import torch
    tok = hf_tokenizer(src)
    greedy = {}
    with torch.no_grad():
        for t in texts:
            ids = torch.tensor([tok(t)["input_ids"]])
            out = model.generate(input_ids=ids, attention_mask=torch.ones_like(ids), num_beams=1, do_sample=False,
                                 max_new_tokens=max_out)
            greedy[t] = tok.decode(out[0], skip_special_tokens=True)
        card = []
        for t, want in CARD_EXAMPLES:   # the card's own call (README "Use")
            enc = tok([t], return_tensors="pt", padding=True)
            out = model.generate(**enc, num_beams=5, num_return_sequences=5, max_new_tokens=128)
            got = tok.batch_decode(out, skip_special_tokens=True)
            card.append((t, want, got))
    bad = [(t, w, g[0]) for t, w, g in card if g[0] != w]
    if bad:
        raise ExportError(f"the model card's examples do not come out as #1 (wrong load?): {bad}")
    log(f"PyTorch: the model card's {len(card)} examples come out as #1 (5 beams, the card's call); "
        f"greedy reference for {len(greedy)} inputs")
    return greedy, card


# ---- 5. export, quantize, merge ------------------------------------------------------------------------
def check_tied_load_differs(src: str) -> list:
    """Loaded as config.json is written (transformers 4.57.6: lm_head tied to shared, logits scaled by
    d_model^-0.5), the card's examples must NOT come out: evidence that tie_word_embeddings=False is the load
    that matches the published model, not just one that happens to work."""
    import torch
    from transformers import T5ForConditionalGeneration
    tied = T5ForConditionalGeneration.from_pretrained(src, use_safetensors=True, local_files_only=True)
    tied.eval()
    if not tied.config.tie_word_embeddings or tied.lm_head.weight.data_ptr() != tied.shared.weight.data_ptr():
        raise ExportError("the as-written load did not tie lm_head to shared (transformers changed?)")
    tok = hf_tokenizer(src)
    got = []
    with torch.no_grad():
        for t, want in CARD_EXAMPLES:
            enc = tok([t], return_tensors="pt", padding=True)
            out = tied.generate(**enc, num_beams=5, num_return_sequences=5, max_new_tokens=128)
            got.append((t, want, tok.batch_decode(out, skip_special_tokens=True)[0]))
    del tied
    same = [g for g in got if g[1] == g[2]]
    if same:
        raise ExportError(f"the as-written (tied, scaled) load also gives the card's output: {same}")
    log("as written (tied + scaled) the card's examples come out as " +
        ", ".join(repr(g[2][:12] + ("..." if len(g[2]) > 12 else "")) for g in got) + ": not the published model")
    return got


def export_onnx(model, work: str, out: str, atol: float) -> dict:
    import logging

    from onnxruntime.quantization import QuantType, quantize_dynamic
    from optimum.exporters.onnx import onnx_export_from_model
    from optimum.onnx import merge_decoders
    import torch

    class Collect(logging.Handler):
        def __init__(self):
            super().__init__(logging.INFO)
            self.messages: list[str] = []

        def emit(self, record):
            self.messages.append(record.getMessage())

    seen = Collect()
    olog = logging.getLogger("optimum.exporters.onnx.convert")
    olog.addHandler(seen)
    olog.setLevel(logging.INFO)
    fp32 = os.path.join(work, "fp32")
    t = time.perf_counter()
    try:
        with torch.no_grad():
            onnx_export_from_model(model, fp32, task=TASK, opset=OPSET, do_validation=True, no_post_process=True,
                                   device="cpu", atol=atol)
    finally:
        olog.removeHandler(seen)
    misses = [m for m in seen.messages if "with the warning" in m or "error occurred" in m.lower()]
    close = [m for m in seen.messages if "all values close" in m]
    graphs = [m for m in seen.messages if "Validating ONNX model" in m]
    if misses or not close or len(graphs) < 3:
        raise ExportError(f"Optimum's validation against PyTorch did not pass at atol {atol:g}:\n" +
                          "\n".join(misses or seen.messages))
    log(f"exported (Optimum, {TASK}, opset {OPSET}) in {time.perf_counter() - t:.0f} s; validation against "
        f"PyTorch: {len(graphs)} graphs, {len(close)} outputs all close ({close[0].split('(')[-1].rstrip(')')})")

    extern = [f for f in os.listdir(fp32) if not f.endswith((".onnx", ".json", ".txt", ".model"))]
    if extern:
        raise ExportError(f"external data files in the export ({extern}): not handled here")

    int8 = os.path.join(work, "int8")
    os.makedirs(int8, exist_ok=True)
    for name in (ENC, DEC, DEC_PAST):
        quantize_dynamic(os.path.join(fp32, f"{name}.onnx"), os.path.join(int8, f"{name}.int8.onnx"),
                         weight_type=QuantType.QInt8, per_channel=False, reduce_range=False)
    log("quantized (dynamic int8: QInt8 weights, one scale per tensor, the Mini export's settings)")

    os.makedirs(out, exist_ok=True)
    merge_decoders(os.path.join(fp32, f"{DEC}.onnx"), os.path.join(fp32, f"{DEC_PAST}.onnx"),
                   save_path=os.path.join(out, FP32[1]), strict=False)
    merge_decoders(os.path.join(int8, f"{DEC}.int8.onnx"), os.path.join(int8, f"{DEC_PAST}.int8.onnx"),
                   save_path=os.path.join(out, INT8[1]), strict=False)
    shutil.copyfile(os.path.join(fp32, f"{ENC}.onnx"), os.path.join(out, FP32[0]))
    shutil.copyfile(os.path.join(int8, f"{ENC}.int8.onnx"), os.path.join(out, INT8[0]))
    left = [f for f in os.listdir(out) if f.endswith(".onnx_data") or f.endswith(".data")]
    if left:
        raise ExportError(f"merge wrote external data ({left}): not handled here")
    log("merged the decoders (fp32 and int8: one graph each, If on use_cache_branch)")
    return {"fp32_dir": fp32, "int8_dir": int8}


# ---- 6. ONNX vs PyTorch ----------------------------------------------------------------------------------
def check_onnx_greedy(out: str, reference: dict) -> int:
    from byte_model import KvByteModel
    m = KvByteModel(out, encoder_file=FP32[0], decoder_file=FP32[1])
    bad = [(t, reference[t], m.greedy(t)) for t in reference]
    bad = [b for b in bad if b[1] != b[2]]
    if bad:
        raise ExportError("ONNX fp32 (KV loop) greedy differs from PyTorch greedy:\n" +
                          "\n".join(f"  {t!r}: torch {w!r}, onnx {g!r}" for t, w, g in bad))
    log(f"ONNX fp32 KV greedy = PyTorch greedy on {len(reference)}/{len(reference)} inputs")
    return len(reference)


# ---- 7. notice, sums ----------------------------------------------------------------------------------------
def write_notice(out: str) -> None:
    text = "\n".join([
        "Akkhara-ByT5-Small-Khmer (Sing Khmer to Khmer script) by Ing Muyleang, exported by Khmerophon to ONNX "
        "with a KV cache (fp32 and dynamic int8).",
        "EVAL ONLY: measured on desktop next to akkhara-mini (docs/eval/BYT5.md); never shipped, never in web/, "
        "the app, CI or git.",
        f"Weights: model.safetensors of https://huggingface.co/{HF_REPO}/tree/{HF_SHA} (unchanged, no retraining).",
        "abbreviations.tsv: akkhara-mini's table (https://huggingface.co/muyleanging/Akkhara-Mini-Khmer-ONNX, "
        "pinned in scripts/get_model.sh), so both models run in the same engine.",
        f"Export: tools/model/export_byt5.py in the Khmerophon repository (Optimum {TASK}, onnxruntime dynamic int8).",
        "Licence: Apache License 2.0 (https://www.apache.org/licenses/LICENSE-2.0). See docs/ATTRIBUTION.md.",
        "",
    ])
    with open(os.path.join(out, NOTICE), "w", encoding="utf-8", newline="\n") as f:
        f.write(text)


def sums_text(src: str, out: str) -> str:
    """sha256sum lines for every downloaded and produced file, with the default repo-relative paths
    (shasum -a 256 -c tools/model/byt5.SHA256SUMS from the repo root checks a default run)."""
    src_rel = f"tools/model/out/byt5-hf-{HF_SHA[:12]}"
    out_rel = rel(DEFAULT_OUT)
    lines = [f"{sha256(os.path.join(src, f))}  {src_rel}/{f}" for f in sorted(SOURCE_SHA256)]
    lines += [f"{sha256(os.path.join(out, f))}  {out_rel}/{f}" for f in sorted(PRODUCED)]
    return "\n".join(lines) + "\n"


def outputs_match_sums(out: str) -> bool:
    if not os.path.exists(SUMS):
        return False
    want = {}
    for line in open(SUMS, encoding="utf-8"):
        h, _, path = line.rstrip("\n").partition("  ")
        if path.startswith(rel(DEFAULT_OUT) + "/"):
            want[os.path.basename(path)] = h
    return set(want) == set(PRODUCED) and all(
        os.path.exists(os.path.join(out, f)) and sha256(os.path.join(out, f)) == h for f, h in want.items())


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--out", default=DEFAULT_OUT, help="output folder (git-ignored)")
    p.add_argument("--cache", default=DEFAULT_CACHE, help="downloads and intermediate files (git-ignored)")
    p.add_argument("--if-needed", action="store_true",
                   help=f"do nothing when the output already matches {rel(SUMS)}")
    p.add_argument("--update-sums", action="store_true", help=f"rewrite {rel(SUMS)}")
    p.add_argument("--atol", type=float, default=ATOL,
                   help=f"Optimum's tolerance against PyTorch (default {ATOL:g}; 1e-5 = Optimum's T5 default, fails)")
    args = p.parse_args(argv)

    out = os.path.abspath(args.out)
    if args.if_needed and outputs_match_sums(out):
        log(f"{rel(out)} matches {rel(SUMS)}: nothing to do")
        print(f"## ByT5-Small KV-cache export (EVAL ONLY): {rel(out)} is up to date")
        print()
        print(f"Every produced file matches {rel(SUMS)} (export not re-run):")
        print()
        print("| File | Bytes |")
        print("|---|---:|")
        for f in PRODUCED:
            print(f"| {f} | {os.path.getsize(os.path.join(out, f))} |")
        return 0
    kvexport.check_venv()
    os.environ["HF_HUB_OFFLINE"] = "1"
    os.environ["TRANSFORMERS_OFFLINE"] = "1"
    os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
    import random

    import numpy as np
    import torch
    random.seed(0)
    np.random.seed(0)
    torch.manual_seed(0)

    t0 = time.perf_counter()
    cache = os.path.abspath(args.cache)
    src, abbr = fetch_sources(cache)
    from byte_model import BYTE_MAX_OUT
    texts = check_inputs()
    n_tok = check_tokenizer(src, texts)
    model, params = load_torch(src)
    reference, card = torch_reference(model, src, texts, BYTE_MAX_OUT)
    tied = check_tied_load_differs(src)
    work = tempfile.mkdtemp(prefix="byt5-export-", dir=cache)
    try:
        export_onnx(model, work, out, args.atol)
    finally:
        shutil.rmtree(work, ignore_errors=True)
    del model
    for name in PASSTHROUGH:
        shutil.copyfile(os.path.join(src, name), os.path.join(out, name))
    shutil.copyfile(abbr, os.path.join(out, ABBREVIATIONS))
    write_notice(out)
    n_greedy = check_onnx_greedy(out, reference)
    sums = sums_text(src, out)
    with open(os.path.join(out, "SHA256SUMS"), "w", encoding="utf-8") as f:
        f.write("".join(f"{line.split('  ')[0]}  {os.path.basename(line.split('  ')[1])}\n"
                        for line in sums.splitlines() if line.split("  ")[1].startswith(rel(DEFAULT_OUT))))

    print(f"## ByT5-Small KV-cache export (EVAL ONLY): {HF_REPO} @ {HF_SHA[:7]} -> {rel(out)}")
    print()
    print("| File | Bytes | SHA-256 |")
    print("|---|---:|---|")
    print(f"| (source) model.safetensors | {os.path.getsize(os.path.join(src, 'model.safetensors'))} | "
          f"{SOURCE_SHA256['model.safetensors'][:16]} |")
    for f in PRODUCED:
        print(f"| {f} | {os.path.getsize(os.path.join(out, f))} | {sha256(os.path.join(out, f))[:16]} |")
    print()
    print(f"{params / 1e6:.1f} M parameters · opset {OPSET} · tokenizer = ByT5Tokenizer on {n_tok} inputs · "
          f"card examples #1 {len(card)}/{len(card)} (as written, tied + scaled: 0/{len(tied)}) · "
          f"ONNX fp32 greedy = PyTorch on {n_greedy}/{n_greedy} · Optimum atol {args.atol:g} · "
          f"{time.perf_counter() - t0:.0f} s")
    print()
    print("| Card input | Card #1 = this export's PyTorch #1 | As written (tied + scaled) #1 |")
    print("|---|---|---|")
    for (t, want, _), (_, _, bad) in zip(card, tied):
        print(f"| {t} | {want} | {bad!r} |")

    if args.update_sums:
        with open(SUMS, "w", encoding="utf-8") as f:
            f.write(sums)
        log(f"wrote {rel(SUMS)}")
        return 0
    if not os.path.exists(SUMS):
        log(f"{rel(SUMS)} does not exist: run with --update-sums once and commit it")
        return 1
    want = open(SUMS, encoding="utf-8").read()
    if want != sums:
        log(f"the files differ from {rel(SUMS)}:")
        print(f"--- {rel(SUMS)}\n{want}+++ this run\n{sums}", file=sys.stderr)
        return 1
    log(f"SHA-256 of every downloaded and produced file matches {rel(SUMS)}")
    return 0


if __name__ == "__main__":
    if os.environ.get("PYTHONHASHSEED") != "0":  # set iteration orders: byte-identical output run to run
        env = dict(os.environ, PYTHONHASHSEED="0")
        sys.exit(subprocess.run([sys.executable, *sys.argv], env=env).returncode)
    try:
        sys.exit(main())
    except ExportError as e:
        print(f"export_byt5.py: error: {e}", file=sys.stderr)
        sys.exit(2)
