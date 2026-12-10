#!/usr/bin/env python3
"""Re-export akkhara-mini with a KV cache, int8, reproducibly (docs/PLAN.md W2). No retraining.

    bash tools/model/run_export.sh                 # one command from a clean checkout (pinned venv + this)
    python tools/model/export.py [--out DIR] [--update-sums] [--keep-fp32]
    python tools/model/export.py --checkpoint models/v2/<run>/final --out models/v2/<run>/onnx   # v2 (ours)

Output (git-ignored), default models/akkhara-mini-kv/onnx/:
    encoder_model.int8.onnx          input ids -> hidden states (once per chunk)
    decoder_model_merged.int8.onnx   one graph, two branches (If on use_cache_branch): the first step
                                     (no cache: computes the cross-attention keys / values once) and
                                     every later step (only the newest letter + the cached keys / values)
    tokenizer.json, abbreviations.tsv   unchanged from the pinned commit
    NOTICE.txt                       credit and licence (Apache-2.0, Ing Muyleang), what this re-export is
    SHA256SUMS                       sha256sum format, checked against tools/model/kv.SHA256SUMS
Every input and output: docs/model-io.md (python tools/model/model_io.py <folder>).

Steps:
  1. Source files from Hugging Face muyleanging/Akkhara-Mini-Khmer-ONNX at the commit pinned in
     scripts/get_model.sh, each checked against the SHA-256 below (tokenizer.json / abbreviations.tsv:
     the pins in scripts/get_model.sh). Cached in tools/model/out/hf-<commit>/.
  2. T5ForConditionalGeneration from model.safetensors only (use_safetensors=True, offline).
  3. Optimum ONNX export, task text2text-generation-with-past: encoder, decoder (no past), decoder
     with past; Optimum validates every graph against PyTorch.
  4. onnxruntime quantize_dynamic, the settings of the original int8 files (read from their graphs:
     int8 weights, one scale per tensor, MatMul + Gather): QInt8, per_channel=False, reduce_range=False.
  5. The two int8 decoders merged into one graph (optimum merge_decoders; shared weights stored once).
     Why merged and not two files: in ONNX Runtime Web a cached step of the merged graph is within 3% of
     the two-file layout (tools/model/bench_decoders_web.mjs: 30-letter input, onnxruntime-web 1.31.1 wasm,
     1 thread, p50 per step: 5 beams 1.98 vs 1.93 ms, 1 beam 0.88 vs 0.86 ms; the original decoder without a
     cache: 24.7 and 5.5 ms), and merged is one 7.6 MB file and one session instead of 7.5 + 6.6 MB and two
     sessions (download, memory, load time).
  6. SHA256SUMS of every produced file; compared with the committed tools/model/kv.SHA256SUMS
     (exit 1 on a difference; --update-sums rewrites the committed file after a deliberate change).

Security-by-Default:
  - weights only from .safetensors; a pickle file (.bin .pt .pth .pkl .ckpt) in the source folder stops
    the export, and torch.load is replaced by a function that raises while this script runs
  - only the files listed here, only from huggingface.co at the pinned commit, every byte SHA-256 checked;
    transformers / huggingface_hub run offline (HF_HUB_OFFLINE=1), so nothing else is fetched
  - runs only in the pinned venv: every package of tools/model/requirements-export.txt must be installed at
    exactly its pinned version (run_export.sh installs them with --require-hashes)
  - PYTHONHASHSEED=0 (set by re-running itself), so the output is byte-identical run to run

--checkpoint DIR (v2, our own model trained by tools/model/train/train.py; bash tools/model/train/export_v2.sh):
the same steps 2-5 on a local checkpoint folder (model.safetensors + config.json + our tokenizer.json; any
pickle file stops the export) instead of the Hugging Face download; Optimum's PyTorch check uses atol V2_ATOL
(1e-4) instead of 1e-5. Next to the export: our tokenizer.json,
akkhara-mini's abbreviations.tsv (pinned in scripts/get_model.sh, Apache-2.0, Ing Muyleang) so the scoreboard
runs every model with the same table (not part of our model), a NOTICE.txt saying both, the run's run.json as
v2.json, and SHA256SUMS of every file (no comparison with kv.SHA256SUMS; the folder's own sums are checked by
run_scoreboard.sh).
"""
import argparse
import hashlib
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
GET_MODEL = os.path.join(REPO, "scripts/get_model.sh")
REQUIREMENTS = os.path.join(HERE, "requirements-export.txt")
SUMS = os.path.join(HERE, "kv.SHA256SUMS")
DEFAULT_OUT = os.path.join(REPO, "models/akkhara-mini-kv/onnx")

# Source files at the pinned commit (HF_SHA in scripts/get_model.sh) that are not in get_model.sh.
# sha256 = the Hugging Face LFS oid for model.safetensors; the plain hash of the JSON files.
SOURCE_SHA256 = {
    "config.json": "18e6eef69894466fd005bd441d4df37649d9655d0a8c471377e470126a948758",
    "generation_config.json": "3e86730fbbf95c76021b894c3af32bf3500029fe2379240ca8894b1b834c6280",
    "model.safetensors": "bceda7d90c61bab80210c84e942540e0b26ea18561f1a14f02cca75e1c3620a2",
}
# Copied next to the export unchanged; their pins are the ones in scripts/get_model.sh.
PASSTHROUGH = ("tokenizer.json", "abbreviations.tsv")
PICKLE_SUFFIXES = (".bin", ".pt", ".pth", ".pkl", ".pickle", ".ckpt")

OPSET = 18           # Optimum's minimum for T5 (opset 17 exports, with a warning that it may be suboptimal)
TASK = "text2text-generation-with-past"
ENCODER = "encoder_model"
DECODER = "decoder_model"
DECODER_PAST = "decoder_with_past_model"
MERGED = "decoder_model_merged.int8.onnx"
NOTICE = "NOTICE.txt"
PRODUCED = (f"{ENCODER}.int8.onnx", MERGED, *PASSTHROUGH, NOTICE)


class ExportError(Exception):
    pass


def log(msg: str) -> None:
    print(f"[export] {msg}", file=sys.stderr, flush=True)


def sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


# ---- 0. pinned venv ----------------------------------------------------------------------------------
def read_pins(path: str) -> dict[str, str]:
    """name -> version for every `name==version` line (markers for other platforms are skipped)."""
    from packaging.markers import Marker  # in requirements.txt
    pins: dict[str, str] = {}
    text = open(path, encoding="utf-8").read().replace("\\\n", " ")
    for line in text.splitlines():
        line = line.split("#", 1)[0].strip()
        if not line or line.startswith("-"):
            continue
        spec, _, marker = line.partition(";")
        marker = marker.split("--hash", 1)[0].strip()
        if marker and not Marker(marker).evaluate():
            continue
        name, sep, version = spec.split("--hash", 1)[0].strip().partition("==")
        if not sep:
            raise ExportError(f"{path}: not pinned exactly: {line}")
        pins[re.sub(r"[-_.]+", "-", name.strip().lower())] = version.strip()
    return pins


def check_venv() -> None:
    from importlib import metadata
    if sys.version_info[:2] != (3, 13):
        raise ExportError(f"Python {sys.version.split()[0]}: the export is pinned to Python 3.13 (run_export.sh)")
    if sys.prefix == sys.base_prefix:
        raise ExportError("not in a venv: run bash tools/model/run_export.sh")
    wrong = []
    for name, want in read_pins(REQUIREMENTS).items():
        try:
            got = metadata.version(name)
        except metadata.PackageNotFoundError:
            got = None
        if got != want:
            wrong.append(f"{name}: installed {got}, pinned {want}")
    if wrong:
        raise ExportError("the venv does not match tools/model/requirements-export.txt "
                          "(run bash tools/model/run_export.sh):\n  " + "\n  ".join(wrong))


# ---- 1. source files ---------------------------------------------------------------------------------
def get_model_pins() -> tuple[str, str, dict[str, str]]:
    text = open(GET_MODEL, encoding="utf-8").read()
    repo = re.search(r'^HF_REPO="([^"]+)"$', text, re.M)
    commit = re.search(r'^HF_SHA="([0-9a-f]{40})"$', text, re.M)
    files = dict(re.findall(r"^(\S+\.(?:onnx|json|tsv)) ([0-9a-f]{64})$", text, re.M))
    if not repo or not commit or not all(f in files for f in PASSTHROUGH):
        raise ExportError(f"could not read the pins in {GET_MODEL}")
    return repo.group(1), commit.group(1), files


def fetch(url: str, dest: str, want: str) -> None:
    """Download url to dest unless dest already has the wanted SHA-256; check the hash; no partial files."""
    if os.path.exists(dest) and sha256(dest) == want:
        log(f"ok (cached)  {os.path.basename(dest)}")
        return
    if not url.startswith("https://huggingface.co/"):
        raise ExportError(f"refusing to download from {url}")
    part = dest + ".part"
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "khmerophon-export"})
            with urllib.request.urlopen(req, timeout=60) as r, open(part, "wb") as f:
                shutil.copyfileobj(r, f, 1 << 20)
            break
        except OSError as e:
            if attempt == 2:
                raise ExportError(f"download failed: {url}: {e}") from e
            time.sleep(2 * (attempt + 1))
    got = sha256(part)
    if got != want:
        os.remove(part)
        raise ExportError(f"SHA-256 mismatch for {url}: got {got}, want {want}")
    os.replace(part, dest)
    log(f"ok           {os.path.basename(dest)}")


def fetch_sources(cache: str) -> tuple[str, str, str]:
    hf_repo, hf_sha, pins = get_model_pins()
    src = os.path.join(cache, f"hf-{hf_sha[:12]}")
    os.makedirs(src, exist_ok=True)
    base = f"https://huggingface.co/{hf_repo}/resolve/{hf_sha}"
    for name, want in SOURCE_SHA256.items():
        fetch(f"{base}/{name}", os.path.join(src, name), want)
    for name in PASSTHROUGH:
        fetch(f"{base}/onnx/{name}", os.path.join(src, name), pins[name])
    unexpected = sorted(set(os.listdir(src)) - set(SOURCE_SHA256) - set(PASSTHROUGH))
    pickles = [f for f in unexpected if f.lower().endswith(PICKLE_SUFFIXES)]
    if pickles:
        raise ExportError(f"pickle files in {src}: {pickles} (weights are read from .safetensors only)")
    if unexpected:
        raise ExportError(f"unexpected files in {src}: {unexpected}")
    return src, hf_repo, hf_sha


# ---- 2-5. export, quantize, merge ----------------------------------------------------------------------
def export(src: str, work: str, out: str, atol: float | None = None) -> dict:
    os.environ["HF_HUB_OFFLINE"] = "1"
    os.environ["TRANSFORMERS_OFFLINE"] = "1"
    os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
    import random

    import numpy as np
    import torch

    def no_pickle(*_a, **_k):
        raise ExportError("torch.load was called: this export reads weights from .safetensors only")
    torch.load = no_pickle  # transformers with use_safetensors=True never needs it; make sure

    from onnxruntime.quantization import QuantType, quantize_dynamic
    from optimum.exporters.onnx import onnx_export_from_model
    from optimum.onnx import merge_decoders
    from transformers import T5ForConditionalGeneration

    random.seed(0)
    np.random.seed(0)
    torch.manual_seed(0)
    model, info = T5ForConditionalGeneration.from_pretrained(
        src, use_safetensors=True, local_files_only=True, output_loading_info=True)
    bad = {k: v for k, v in info.items() if v}
    if bad:
        raise ExportError(f"model.safetensors does not match the config: {bad}")
    model.eval()
    params = sum(p.numel() for p in model.parameters())
    log(f"loaded T5ForConditionalGeneration from model.safetensors ({params / 1e6:.1f} M parameters)")

    # Optimum validates every graph against PyTorch on CPU, in this process, and only LOGS a tolerance miss
    # ("succeeded with the warning"): collect its messages and make a miss fatal.
    import logging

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
    try:
        with torch.no_grad():
            onnx_export_from_model(model, fp32, task=TASK, opset=OPSET, do_validation=True, no_post_process=True,
                                   device="cpu", **({"atol": atol} if atol is not None else {}))
    finally:
        olog.removeHandler(seen)
    misses = [m for m in seen.messages if "with the warning" in m or "error occurred" in m.lower()]
    close = [m for m in seen.messages if "all values close" in m]
    graphs = [m for m in seen.messages if "Validating ONNX model" in m]
    if misses or not close or len(graphs) < 3:
        raise ExportError("Optimum's validation against PyTorch did not pass:\n" + "\n".join(misses or seen.messages))
    log(f"exported (Optimum, {TASK}, opset {OPSET}); validation against PyTorch: {len(graphs)} graphs, "
        f"{len(close)} outputs all close ({close[0].split('(')[-1].rstrip(')')})")

    int8 = os.path.join(work, "int8")
    os.makedirs(int8, exist_ok=True)
    for name in (ENCODER, DECODER, DECODER_PAST):
        quantize_dynamic(os.path.join(fp32, f"{name}.onnx"), os.path.join(int8, f"{name}.int8.onnx"),
                         weight_type=QuantType.QInt8, per_channel=False, reduce_range=False)
    log("quantized (dynamic int8: QInt8 weights, one scale per tensor, like the original files)")

    os.makedirs(out, exist_ok=True)
    merge_decoders(os.path.join(int8, f"{DECODER}.int8.onnx"), os.path.join(int8, f"{DECODER_PAST}.int8.onnx"),
                   save_path=os.path.join(out, MERGED), strict=False)
    shutil.copyfile(os.path.join(int8, f"{ENCODER}.int8.onnx"), os.path.join(out, f"{ENCODER}.int8.onnx"))
    log("merged the two int8 decoders into one graph")
    return {"parameters": params, "fp32": fp32, "int8": int8}


def write_notice(out: str, hf_repo: str, hf_sha: str) -> None:
    """Credit and licence next to the files, so they travel together (docs/ATTRIBUTION.md)."""
    text = "\n".join([
        "akkhara-mini (Sing Khmer to Khmer script) by Ing Muyleang, re-exported by Khmerophon with a KV cache, ONNX int8.",
        f"Weights: model.safetensors of https://huggingface.co/{hf_repo}/tree/{hf_sha} (unchanged, no retraining).",
        f"Export: tools/model/export.py in the Khmerophon repository (Optimum {TASK}, onnxruntime dynamic int8).",
        "Licence: Apache License 2.0 (https://www.apache.org/licenses/LICENSE-2.0).",
        "See docs/ATTRIBUTION.md in the Khmerophon repository.",
        "",
    ])
    with open(os.path.join(out, NOTICE), "w", encoding="utf-8", newline="\n") as f:
        f.write(text)


def write_sums(out: str, produced=PRODUCED) -> str:
    lines = [f"{sha256(os.path.join(out, f))}  {f}" for f in sorted(produced)]
    text = "\n".join(lines) + "\n"
    with open(os.path.join(out, "SHA256SUMS"), "w", encoding="utf-8") as f:
        f.write(text)
    return text


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--out", default=DEFAULT_OUT, help="output folder (git-ignored)")
    p.add_argument("--cache", default=os.path.join(HERE, "out"), help="downloads and intermediate files")
    p.add_argument("--update-sums", action="store_true", help=f"rewrite {os.path.relpath(SUMS, REPO)}")
    p.add_argument("--keep-fp32", action="store_true", help="keep the fp32 and per-decoder int8 graphs")
    p.add_argument("--checkpoint", default=None, help="v2: export our own checkpoint folder instead (see above)")
    args = p.parse_args(argv)

    check_venv()
    if args.checkpoint:
        return export_checkpoint(args)
    out = os.path.abspath(args.out)
    t0 = time.perf_counter()
    src, hf_repo, hf_sha = fetch_sources(os.path.abspath(args.cache))
    os.makedirs(args.cache, exist_ok=True)
    work = tempfile.mkdtemp(prefix="kv-export-", dir=os.path.abspath(args.cache))
    try:
        info = export(src, work, out)
        for name in PASSTHROUGH:
            shutil.copyfile(os.path.join(src, name), os.path.join(out, name))
        write_notice(out, hf_repo, hf_sha)
        if args.keep_fp32:
            keep = os.path.join(os.path.abspath(args.cache), "kv-intermediate")
            if os.path.exists(keep):
                shutil.rmtree(keep)
            shutil.copytree(work, keep)
            log(f"intermediate graphs kept in {keep}")
    finally:
        shutil.rmtree(work, ignore_errors=True)
    sums = write_sums(out)

    rows = [(f, os.path.getsize(os.path.join(out, f))) for f in PRODUCED]
    print(f"## KV-cache export: {hf_repo} @ {hf_sha[:7]} -> {os.path.relpath(out, REPO)}")
    print()
    print("| File | Bytes | SHA-256 |")
    print("|---|---:|---|")
    for f, n in rows:
        print(f"| {f} | {n} | {sha256(os.path.join(out, f))[:16]} |")
    print()
    print(f"{info['parameters'] / 1e6:.1f} M parameters · opset {OPSET} · {time.perf_counter() - t0:.0f} s")

    rel = os.path.relpath(SUMS, REPO)
    if args.update_sums:
        with open(SUMS, "w", encoding="utf-8") as f:
            f.write(sums)
        log(f"wrote {rel}")
        return 0
    if not os.path.exists(SUMS):
        log(f"{rel} does not exist: run with --update-sums once and commit it")
        return 1
    want = open(SUMS, encoding="utf-8").read()
    if want != sums:
        log(f"the export differs from {rel}:")
        print(f"--- {rel}\n{want}+++ {os.path.relpath(out, REPO)}/SHA256SUMS\n{sums}", file=sys.stderr)
        return 1
    log(f"SHA-256 of every file matches {rel}")
    return 0


# Optimum checks every graph against PyTorch with an absolute tolerance on the logits (1e-5 by default, kept
# for akkhara-mini). A trained v2 model has larger logits (the overfit check: max diff 2.1e-5 at fp32), so v2
# uses 1e-4: still far below what int8 quantisation changes; a miss stays fatal (Optimum reports the difference
# only when a check fails).
V2_ATOL = 1e-4
V2_PRODUCED = (f"{ENCODER}.int8.onnx", MERGED, "tokenizer.json", "abbreviations.tsv", NOTICE, "v2.json")


def export_checkpoint(args) -> int:
    """v2: our own checkpoint -> KV-cache int8 ONNX (the same export as akkhara-mini's)."""
    import json
    src = os.path.abspath(args.checkpoint)
    if os.path.abspath(args.out) == os.path.abspath(DEFAULT_OUT):
        raise ExportError("--checkpoint needs --out (e.g. models/v2/<run>/onnx)")
    out = os.path.abspath(args.out)
    names = set(os.listdir(src))
    pickles = sorted(f for f in names if f.lower().endswith(PICKLE_SUFFIXES))
    if pickles:
        raise ExportError(f"pickle files in {src}: {pickles} (v2 checkpoints are safetensors only)")
    for need in ("model.safetensors", "config.json", "tokenizer.json"):
        if need not in names:
            raise ExportError(f"{src} has no {need}")
    _, _, pins = get_model_pins()
    abbrev = os.path.join(REPO, "models/akkhara-mini/onnx/abbreviations.tsv")
    if not os.path.exists(abbrev) or sha256(abbrev) != pins["abbreviations.tsv"]:
        raise ExportError("models/akkhara-mini/onnx/abbreviations.tsv missing or not as pinned: "
                          "bash scripts/get_model.sh")
    t0 = time.perf_counter()
    os.makedirs(os.path.abspath(args.cache), exist_ok=True)
    # Optimum reads only config.json, generation_config.json and model.safetensors: give it exactly those
    stage = tempfile.mkdtemp(prefix="v2-src-", dir=os.path.abspath(args.cache))
    work = tempfile.mkdtemp(prefix="v2-export-", dir=os.path.abspath(args.cache))
    try:
        for f in ("config.json", "generation_config.json", "model.safetensors"):
            if f in names:
                shutil.copyfile(os.path.join(src, f), os.path.join(stage, f))
        info = export(stage, work, out, atol=V2_ATOL)
    finally:
        shutil.rmtree(stage, ignore_errors=True)
        shutil.rmtree(work, ignore_errors=True)
    shutil.copyfile(os.path.join(src, "tokenizer.json"), os.path.join(out, "tokenizer.json"))
    shutil.copyfile(abbrev, os.path.join(out, "abbreviations.tsv"))
    run = {}
    if "run.json" in names:
        with open(os.path.join(src, "run.json"), encoding="utf-8") as f:
            run = json.load(f)
    init = run.get("init")
    if "init.json" in names:  # a fine-tune of akkhara-mini (train.py "init"): written into every checkpoint
        with open(os.path.join(src, "init.json"), encoding="utf-8") as f:
            init = json.load(f)
        run.setdefault("run", init.get("run", "?"))
        run["init"] = init
    run["checkpoint"] = os.path.relpath(src, REPO)
    run["checkpoint_sha256"] = sha256(os.path.join(src, "model.safetensors"))
    with open(os.path.join(out, "v2.json"), "w", encoding="utf-8") as f:
        json.dump(run, f, indent=1, sort_keys=True)
        f.write("\n")
    if "data.json" in names:  # every checkpoint since 2026-12-08 (train.py save_checkpoint): its data sources
        with open(os.path.join(src, "data.json"), encoding="utf-8") as f:
            data = json.load(f)
        run.setdefault("run", data.get("run", "?"))
        run["data_sources"] = data["data_sources"]
    elif "data_sources" not in run and run.get("data_manifest_sha256") is None:
        print("NOTE: no data.json or run.json data sources in this checkpoint (made before 2026-12-08): the NOTICE "
              "lists the sources of the builds of that time (no Akkhara-Sing-Khmer data)", file=sys.stderr)
    akk = next((s for s in run.get("data_sources", []) if s["id"] == "akkhara"), None)
    if init:  # (a fine-tune's data_sources: the further training data; akkhara-mini's own data is on its card)
        origin = [
            f"Khmerophon fine-tune of akkhara-mini, run {run.get('run', '?')}: starts from akkhara-mini by Ing Muyleang "
            "(Apache-2.0, https://huggingface.co/muyleanging/Akkhara-Mini-Khmer-ONNX at the commit pinned in "
            f"scripts/get_model.sh; model.safetensors sha256 {init['sha256']['model.safetensors']}; its tokenizer, "
            "unchanged), further trained by Khmerophon (tools/model/train/train.py). akkhara-mini's own training data "
            "is described on its card (muyleanging/Akkhara-Sing-Khmer, CC BY-SA 4.0)"
            + ("; parts of it were used here too (below)." if akk else "; none of it was used here."),
            "Khmerophon's further training data:"]
    else:
        origin = [
            f"Khmerophon v2 model, run {run.get('run', '?')}: trained from scratch by Khmerophon "
            "(tools/model/train/train.py), no weights from akkhara-mini or ByT5"
            + ("; part of its training data is from the dataset akkhara-mini was trained on (below)." if akk
               else ", no training data from akkhara-mini or ByT5."),
            "Training data:"]
    akk_text = [
        f"This model was trained with data from {akk['credit']} (dataset commit {akk['commit'][:12]}; only its "
        "spelling tables and the author's own pairs, filtered: tools/model/data/akkhara.py). Credit Ing Muyleang "
        "and cite: Ing, Muyleang (2026). Akkhara: Sing Khmer to Khmer script transliteration dataset. Hugging Face. "
        "Licence: any copy of these weights is shared under CC BY-SA 4.0, "
        "https://creativecommons.org/licenses/by-sa/4.0/ (owner decision 2026-12-08).",
    ] if akk else []
    text = "\n".join([
        origin[0],
        origin[1] + " see tools/model/data/MANIFEST.json and docs/ATTRIBUTION.md (v2 training data) in the "
        "Khmerophon repository: Google language-resources Khmer lexicon (CC BY 4.0, Google Inc.), GeoNames "
        "(CC BY 4.0), ALT Parallel Corpus (CC BY 4.0, NICT; from English Wikinews, CC BY 2.5), Tatoeba "
        "(CC BY 2.0 FR), Chhunneng/khmer-text-transliteration (MIT, (c) 2025 Chrea Chanchhunneng)"
        + (", Akkhara-Sing-Khmer (CC BY-SA 4.0, (c) 2026 Ing Muyleang)." if akk else "."),
        *akk_text,
        "LOCAL EVALUATION BUILD, not for release (docs/OWN_MODEL.md V2-5 decides the model's licence and card).",
        "abbreviations.tsv here is akkhara-mini's table by Ing Muyleang (Apache-2.0, "
        "https://huggingface.co/muyleanging/Akkhara-Mini-Khmer-ONNX), copied unchanged so every model is "
        "evaluated with the same table; it is not part of this model.",
        f"Export: tools/model/export.py --checkpoint (Optimum {TASK}, onnxruntime dynamic int8).",
        "",
    ])
    with open(os.path.join(out, NOTICE), "w", encoding="utf-8", newline="\n") as f:
        f.write(text)
    write_sums(out, V2_PRODUCED)
    print(f"## v2 export: {os.path.relpath(src, REPO)} -> {os.path.relpath(out, REPO)}")
    print()
    print("| File | Bytes | SHA-256 |")
    print("|---|---:|---|")
    for f in V2_PRODUCED:
        print(f"| {f} | {os.path.getsize(os.path.join(out, f))} | {sha256(os.path.join(out, f))[:16]} |")
    print()
    print(f"{info['parameters'] / 1e6:.2f} M parameters · opset {OPSET} · {time.perf_counter() - t0:.0f} s")
    return 0


if __name__ == "__main__":
    if os.environ.get("PYTHONHASHSEED") != "0":  # set iteration orders: byte-identical output run to run
        env = dict(os.environ, PYTHONHASHSEED="0")
        sys.exit(subprocess.run([sys.executable, *sys.argv], env=env).returncode)
    try:
        sys.exit(main())
    except ExportError as e:
        print(f"export.py: error: {e}", file=sys.stderr)
        sys.exit(2)
