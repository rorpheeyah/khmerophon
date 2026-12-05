#!/usr/bin/env python3
"""Train our own Sing Khmer -> Khmer model from scratch (v2, docs/OWN_MODEL.md option b, V2-2).

    bash tools/model/train/run_train.sh tools/model/train/configs/pilot.json      # the normal way
    python tools/model/train/train.py --config CONFIG.json [--out models/v2/<run>] [--resume CKPT_DIR]

Model: transformers T5ForConditionalGeneration built from a config (never downloaded, no pretrained weights),
the size of akkhara-mini to start (6 encoder + 3 decoder layers, d_model 384, d_ff 1024, 6 heads, gated-GELU,
32 relative-position buckets, tied embeddings), with OUR character vocabulary (models/data/v2/tokenizer.json,
made by tools/model/data/build.py). Data: models/data/v2/{train,val}.jsonl, checked against its MANIFEST.json.

Output (git-ignored) in --out, default models/v2/<run>/:
  checkpoint-<step>/   model.safetensors, config.json, generation_config.json, tokenizer.json,
                       optimizer.safetensors (AdamW state), trainer_state.json  (safetensors only, never pickle)
  final/               the checkpoint with the best val CER (copied), plus run.json
  log.jsonl            one line per log step (loss, lr, tokens/s) and per eval (val loss, val CER, val top-1)
  run.json             config, data manifest SHA-256, git commit, device, timings, final metrics
Then: bash tools/model/train/export_v2.sh models/v2/<run>  (ONNX with KV cache + int8, then the scoreboard)

Security-by-Default:
  - no network: the socket module is blocked before anything is imported, HF_HUB_OFFLINE=1; the model is
    built from a config, never from_pretrained() of a remote id; never trust_remote_code
  - no pickle: torch.load is replaced by a function that raises; checkpoints and optimizer state are
    safetensors + JSON only; resume reads them back the same way
  - runs only in the pinned, hash-checked venv (tools/model/.venv-export, requirements-export.txt)
  - the data files must match the SHA-256 in their manifest (built by run_data.sh)
Reproducibility: seeds for random, numpy and torch; seeded data order per epoch; deterministic algorithms on
CPU (MPS kernels are not bit-exact: "reproduced" = same eval numbers within noise, docs/OWN_MODEL.md).
"""
import os
import socket


def _no_network(*_a, **_k):
    raise OSError("network access is blocked during training (tools/model/train/train.py)")


socket.socket.connect = _no_network  # type: ignore[method-assign]
socket.socket.connect_ex = _no_network  # type: ignore[method-assign]
socket.socket.sendto = _no_network  # type: ignore[method-assign]
socket.create_connection = _no_network  # type: ignore[assignment]
socket.getaddrinfo = _no_network  # type: ignore[assignment]
os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["TRANSFORMERS_OFFLINE"] = "1"
os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
os.environ.setdefault("PYTORCH_ENABLE_MPS_FALLBACK", "0")

import argparse  # noqa: E402
import hashlib  # noqa: E402
import json  # noqa: E402
import math  # noqa: E402
import random  # noqa: E402
import shutil  # noqa: E402
import subprocess  # noqa: E402
import sys  # noqa: E402
import time  # noqa: E402

import numpy as np  # noqa: E402
import torch  # noqa: E402
from safetensors.torch import load_file, save_file  # noqa: E402


def _no_pickle(*_a, **_k):
    raise RuntimeError("torch.load was called: v2 checkpoints are safetensors only")


torch.load = _no_pickle  # type: ignore[assignment]

from transformers import GenerationConfig, T5Config, T5ForConditionalGeneration  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
PAD, EOS, UNK = 0, 1, 2
MAX_LEN = 160  # the engine: at most 159 ids + </s> in, 160 out


def log(msg: str) -> None:
    print(f"[train] {msg}", file=sys.stderr, flush=True)


def sha256_file(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def git_head() -> str:
    try:
        head = subprocess.run(["git", "-C", REPO, "rev-parse", "--short", "HEAD"], capture_output=True, text=True,
                              check=True).stdout.strip()
        dirty = subprocess.run(["git", "-C", REPO, "status", "--porcelain", "--", "tools/model/"],
                               capture_output=True, text=True).stdout.strip()
        return head + ("+dirty" if dirty else "")
    except Exception:
        return "?"


def hardware(device) -> dict:
    """What ran the training: for CUDA the GPU, driver, CUDA and cuDNN versions (recorded in log and run.json)."""
    hw = {"device": str(device), "torch": torch.__version__}
    if device.type == "cuda":
        try:
            driver = subprocess.run(["nvidia-smi", "--query-gpu=driver_version", "--format=csv,noheader"],
                                    capture_output=True, text=True, timeout=30).stdout.strip().splitlines()[0]
        except Exception:
            driver = "?"
        hw.update(gpu=torch.cuda.get_device_name(0), driver=driver, cuda=torch.version.cuda,
                  cudnn=torch.backends.cudnn.version(), gpu_count=torch.cuda.device_count())
    elif device.type == "mps":
        hw["gpu"] = "Apple MPS"
    return hw


def seed_all(seed: int) -> None:
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)


# ---- data ------------------------------------------------------------------------------------------------
class Vocab:
    def __init__(self, path: str):
        with open(path, encoding="utf-8") as f:
            v = json.load(f)["model"]["vocab"]
        self.stoi = {k: int(i) for k, i in v.items()}
        self.itos = {i: k for k, i in self.stoi.items()}
        assert self.stoi["<pad>"] == PAD and self.stoi["</s>"] == EOS and self.stoi["<unk>"] == UNK

    def encode(self, s: str) -> list[int]:
        return [self.stoi.get(c, UNK) for c in s][: MAX_LEN - 1] + [EOS]

    def decode(self, ids) -> str:
        out = []
        for i in ids:
            i = int(i)
            if i == EOS:
                break
            if i in (PAD, UNK):
                continue
            out.append(self.itos.get(i, ""))
        return "".join(out)

    def __len__(self):
        return len(self.stoi)


def load_split(path: str, vocab: Vocab, limit: int | None, seed: int) -> list[tuple[list[int], list[int], str]]:
    with open(path, encoding="utf-8") as f:
        rows = [json.loads(line) for line in f if line.strip()]
    if limit and limit < len(rows):
        keep = sorted(random.Random(seed).sample(range(len(rows)), limit))
        rows = [rows[i] for i in keep]
    return [(vocab.encode(r["sing"]), vocab.encode(r["khmer"]), r["khmer"]) for r in rows]


LENGTHS = (16, 32, 48, 64, 96, 128, 160)  # every batch is padded to one of these lengths (in and out)


def rnd(n: int) -> int:
    return next(x for x in LENGTHS if x >= n)


def batches(data, max_tokens: int, max_batch: int, rng: random.Random) -> list[list[int]]:
    """Fixed shapes: rows grouped by (input, output) length class (LENGTHS); every batch of a class has the
    same number of rows (max_tokens / padded row length, a multiple of 8, at most max_batch), the last one
    filled up with empty rows (-1: a single </s> as input, no loss). So training uses at most len(LENGTHS)^2 tensor
    shapes, each compiled once on MPS (a new shape per step made MPS 5-30x slower). Rows shuffled inside
    classes, batch order shuffled (seeded)."""
    idx = list(range(len(data)))
    rng.shuffle(idx)
    groups: dict[tuple[int, int], list[int]] = {}
    for i in idx:
        groups.setdefault((rnd(len(data[i][0])), rnd(len(data[i][1]))), []).append(i)
    out = []
    for (li, lo), g in sorted(groups.items()):
        size = max(8, min(max_batch, max_tokens // (li + lo)) // 8 * 8)
        for s in range(0, len(g), size):
            b = g[s:s + size]
            out.append(b + [-1] * (size - len(b)))
    rng.shuffle(out)
    return out


def collate(data, ids: list[int], device) -> dict:
    real = [i for i in ids if i >= 0]
    li = rnd(max(len(data[i][0]) for i in real))
    lo = rnd(max(len(data[i][1]) for i in real))
    x = torch.full((len(ids), li), PAD, dtype=torch.long)
    y = torch.full((len(ids), lo), -100, dtype=torch.long)
    for r, i in enumerate(ids):
        if i < 0:  # an empty row filling up the last batch of a shape class: one </s> in, no loss (labels -100).
            x[r, 0] = EOS  # never a fully masked row: under bf16 that gives softmax(-inf...) = NaN gradients
            continue
        a, b = data[i][0], data[i][1]
        x[r, :len(a)] = torch.tensor(a)
        y[r, :len(b)] = torch.tensor(b)
    return {"input_ids": x.to(device), "attention_mask": (x != PAD).long().to(device), "labels": y.to(device)}


# ---- model, optimizer, checkpoints ----------------------------------------------------------------------
def make_model(cfg: dict, vocab_size: int) -> T5ForConditionalGeneration:
    m = cfg["model"]
    conf = T5Config(vocab_size=vocab_size, d_model=m["d_model"], d_ff=m["d_ff"], d_kv=m["d_kv"],
                    num_layers=m["encoder_layers"], num_decoder_layers=m["decoder_layers"], num_heads=m["heads"],
                    feed_forward_proj=m.get("ffn", "gated-gelu"),
                    relative_attention_num_buckets=m.get("rel_buckets", 32),
                    relative_attention_max_distance=m.get("rel_max_distance", 128),
                    dropout_rate=m.get("dropout", 0.1), tie_word_embeddings=True, decoder_start_token_id=PAD,
                    pad_token_id=PAD, eos_token_id=EOS, use_cache=True)
    return T5ForConditionalGeneration(conf)


def lr_at(step: int, cfg: dict) -> float:
    o = cfg["optim"]
    warm, peak, total = o["warmup_steps"], o["lr"], max(1, cfg["_total_steps"])
    if step < warm:
        return peak * (step + 1) / warm
    p = min(1.0, (step - warm) / max(1, total - warm))
    return peak * (o.get("min_lr_ratio", 0.1) + (1 - o.get("min_lr_ratio", 0.1)) * 0.5 * (1 + math.cos(math.pi * p)))


def save_checkpoint(model, opt, state: dict, folder: str, tokenizer: str) -> None:
    tmp = folder + ".part"
    if os.path.exists(tmp):
        shutil.rmtree(tmp)
    model.save_pretrained(tmp, safe_serialization=True)
    names = {id(p): n for n, p in model.named_parameters()}
    tensors = {}
    for group in opt.param_groups:
        for p in group["params"]:
            st = opt.state.get(p)
            if not st:
                continue
            n = names[id(p)]
            for k, v in st.items():
                tensors[f"{n}::{k}"] = (v if torch.is_tensor(v) else torch.tensor(v)).detach().to("cpu").contiguous()
    save_file(tensors, os.path.join(tmp, "optimizer.safetensors"))
    shutil.copyfile(tokenizer, os.path.join(tmp, "tokenizer.json"))
    with open(os.path.join(tmp, "trainer_state.json"), "w", encoding="utf-8") as f:
        json.dump(state, f, indent=1, sort_keys=True)
    for name in os.listdir(tmp):
        if name.endswith((".bin", ".pt", ".pth", ".pkl", ".pickle", ".ckpt")):
            raise RuntimeError(f"pickle file in a checkpoint: {name}")
    if os.path.exists(folder):
        shutil.rmtree(folder)
    os.replace(tmp, folder)


def load_checkpoint(folder: str, model, opt) -> dict:
    sd = load_file(os.path.join(folder, "model.safetensors"))
    missing, unexpected = model.load_state_dict(sd, strict=False)
    missing = [k for k in missing if k not in ("encoder.embed_tokens.weight", "decoder.embed_tokens.weight",
                                               "lm_head.weight")]
    if missing or unexpected:
        raise RuntimeError(f"checkpoint does not match the model: missing {missing}, unexpected {unexpected}")
    model.tie_weights()
    ost = load_file(os.path.join(folder, "optimizer.safetensors"))
    params = dict(model.named_parameters())
    for key, v in ost.items():
        n, k = key.split("::")
        p = params[n]
        opt.state[p][k] = v.to(p.device) if k != "step" else v
    with open(os.path.join(folder, "trainer_state.json"), encoding="utf-8") as f:
        return json.load(f)


# ---- eval --------------------------------------------------------------------------------------------------
def edit_distance(a: str, b: str) -> int:
    if len(a) < len(b):
        a, b = b, a
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]


@torch.no_grad()
def evaluate(model, val, vocab: Vocab, device, cfg: dict) -> dict:
    model.eval()
    ev = cfg["eval"]
    loss_sum, tok = 0.0, 0
    for ids in batches(val, cfg["batch"]["max_tokens"], cfg["batch"]["max_batch"], random.Random(0)):
        b = collate(val, ids, device)
        n = int((b["labels"] != -100).sum())
        loss_sum += float(model(**b).loss) * n
        tok += n
    # a seeded sample across the whole val split (it is sorted by document: the first rows are all ALT)
    pick = sorted(random.Random(0).sample(range(len(val)), min(ev["decode_rows"], len(val))))
    sample = [val[i] for i in pick]
    edits = chars = exact = 0
    for s in range(0, len(sample), 64):
        part = sample[s:s + 64]
        b = collate(part, list(range(len(part))), device)
        out = model.generate(input_ids=b["input_ids"], attention_mask=b["attention_mask"], max_new_tokens=MAX_LEN,
                             num_beams=1, do_sample=False)
        for row, seq in zip(part, out.tolist()):
            got = vocab.decode(seq[1:])
            exp = row[2]
            edits += edit_distance(exp, got)
            chars += len(exp)
            exact += int(got == exp)
    model.train()
    return {"val_loss": loss_sum / max(1, tok), "val_cer": edits / max(1, chars),
            "val_top1": exact / max(1, len(sample)), "val_decode_rows": len(sample)}


# ---- main --------------------------------------------------------------------------------------------------
def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--config", required=True)
    p.add_argument("--out", default=None, help="default models/v2/<run name>")
    p.add_argument("--resume", default=None, help="a checkpoint-<step> folder of this run")
    p.add_argument("--device", default=None, help="mps / cpu / cuda (default: config, else mps if available)")
    args = p.parse_args(argv)
    with open(args.config, encoding="utf-8") as f:
        cfg = json.load(f)
    run = cfg["run"]
    out = os.path.abspath(args.out or os.path.join(REPO, "models", "v2", run))
    os.makedirs(out, exist_ok=True)
    data_dir = os.path.join(REPO, cfg["data"]["dir"])
    with open(os.path.join(data_dir, "MANIFEST.json"), encoding="utf-8") as f:
        manifest = json.load(f)
    for name in ("train.jsonl", "val.jsonl", "tokenizer.json"):
        if sha256_file(os.path.join(data_dir, name)) != manifest["outputs"][name]["sha256"]:
            raise SystemExit(f"train.py: {name} does not match its MANIFEST.json: rebuild with run_data.sh")
    device_name = args.device or cfg.get("device") or ("mps" if torch.backends.mps.is_available() else "cpu")
    device = torch.device(device_name)
    seed = cfg["seed"]
    seed_all(seed)
    if device.type == "cpu":
        torch.use_deterministic_algorithms(True, warn_only=True)
    torch.set_num_threads(cfg.get("cpu_threads", os.cpu_count() or 1))

    tok_path = os.path.join(data_dir, "tokenizer.json")
    vocab = Vocab(tok_path)
    t0 = time.perf_counter()
    train = load_split(os.path.join(data_dir, "train.jsonl"), vocab, cfg["data"].get("train_rows"), seed)
    val = load_split(os.path.join(data_dir, "val.jsonl"), vocab, cfg["data"].get("val_rows"), seed + 1)
    log(f"data: {len(train)} train, {len(val)} val rows ({time.perf_counter() - t0:.1f} s), vocab {len(vocab)}")

    model = make_model(cfg, len(vocab)).to(device)
    params = sum(p.numel() for p in model.parameters())
    o = cfg["optim"]
    opt = torch.optim.AdamW(model.parameters(), lr=o["lr"], betas=tuple(o.get("betas", (0.9, 0.98))),
                            eps=o.get("eps", 1e-8), weight_decay=o.get("weight_decay", 0.01))
    epochs = cfg["epochs"]
    steps_per_epoch = len(batches(train, cfg["batch"]["max_tokens"], cfg["batch"]["max_batch"], random.Random(seed)))
    cfg["_total_steps"] = min(cfg.get("max_steps") or 1 << 60, int(steps_per_epoch * epochs))
    log(f"model: T5 {cfg['model']['encoder_layers']}+{cfg['model']['decoder_layers']} layers, d{cfg['model']['d_model']}, "
        f"{params / 1e6:.2f} M parameters; device {device}; {steps_per_epoch} steps/epoch, {cfg['_total_steps']} steps")

    state = {"step": 0, "epoch": 0, "batch_in_epoch": 0, "best_cer": None, "best_step": None, "train_tokens": 0,
             "train_seconds": 0.0}
    if args.resume:
        state = load_checkpoint(args.resume, model, opt)
        log(f"resumed from {args.resume} at step {state['step']}")
    logf = open(os.path.join(out, "log.jsonl"), "a" if args.resume else "w", encoding="utf-8")  # no mixed runs

    def write(rec: dict) -> None:
        logf.write(json.dumps(rec, sort_keys=True) + "\n")
        logf.flush()

    hw = hardware(device)
    write({"kind": "hardware", "step": state["step"], **hw})
    log(f"hardware: {hw}")

    model.train()
    ev = cfg["eval"]
    amp = cfg.get("amp")
    amp_dtype = {"bf16": torch.bfloat16, "fp16": torch.float16}.get(amp or "", None)
    win_loss, win_tok, win_dt, win_t = 0.0, 0, 0.0, time.perf_counter()
    done = False
    first_metrics = None
    while state["epoch"] < math.ceil(epochs) and not done:
        plan = batches(train, cfg["batch"]["max_tokens"], cfg["batch"]["max_batch"],
                       random.Random(seed * 1000 + state["epoch"]))
        if epochs < state["epoch"] + 1:  # a fraction of an epoch
            plan = plan[: int(len(plan) * (epochs - state["epoch"]))]
        for bi in range(state["batch_in_epoch"], len(plan)):
            b = collate(train, plan[bi], device)
            for g in opt.param_groups:
                g["lr"] = lr_at(state["step"], cfg)
            if amp_dtype is not None:
                with torch.autocast(device.type, dtype=amp_dtype):
                    loss = model(**b).loss
            else:
                loss = model(**b).loss
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), o.get("clip", 1.0))
            opt.step()
            opt.zero_grad(set_to_none=True)
            ntok = int(b["attention_mask"].sum()) + int((b["labels"] != -100).sum())
            state["step"] += 1
            state["batch_in_epoch"] = bi + 1
            state["train_tokens"] += ntok
            win_tok += ntok
            win_loss += float(loss.detach())
            if state["step"] % cfg["log_every"] == 0:
                if device.type == "mps":
                    torch.mps.synchronize()
                now = time.perf_counter()
                win_dt += now - win_t
                state["train_seconds"] += now - win_t
                win_t, dt = now, win_dt
                rec = {"kind": "train", "step": state["step"], "epoch": state["epoch"] + (bi + 1) / len(plan),
                       "loss": win_loss / cfg["log_every"], "lr": opt.param_groups[0]["lr"], "tok_s": win_tok / dt,
                       "seconds": round(state["train_seconds"], 2), "tokens": state["train_tokens"]}
                write(rec)
                log(f"step {rec['step']} ep {rec['epoch']:.3f} loss {rec['loss']:.4f} lr {rec['lr']:.2e} "
                    f"{rec['tok_s']:.0f} tok/s")
                win_loss, win_tok, win_dt = 0.0, 0, 0.0
            last = state["step"] >= cfg["_total_steps"] or (bi + 1 == len(plan) and state["epoch"] + 1 >= epochs)
            if state["step"] % ev["every"] == 0 or last:
                if device.type == "mps":
                    torch.mps.synchronize()
                te = time.perf_counter()
                state["train_seconds"] += te - win_t  # training time since the last log line (eval excluded)
                win_dt += te - win_t
                m = evaluate(model, val, vocab, device, cfg)
                m.update({"kind": "eval", "step": state["step"], "seconds": time.perf_counter() - te})
                write(m)
                log(f"eval step {state['step']}: val loss {m['val_loss']:.4f}, CER {100 * m['val_cer']:.2f}%, "
                    f"top-1 {100 * m['val_top1']:.1f}% ({m['val_decode_rows']} rows greedy)")
                first_metrics = first_metrics or m
                ck = os.path.join(out, f"checkpoint-{state['step']}")
                if state["best_cer"] is None or m["val_cer"] < state["best_cer"]:
                    state["best_cer"], state["best_step"] = m["val_cer"], state["step"]
                save_checkpoint(model, opt, state, ck, tok_path)
                for old in os.listdir(out):  # keep the newest and the best checkpoint
                    if old.startswith("checkpoint-") and old not in (f"checkpoint-{state['step']}",
                                                                     f"checkpoint-{state['best_step']}"):
                        shutil.rmtree(os.path.join(out, old))
                win_t = time.perf_counter()
            if state["step"] >= cfg["_total_steps"]:
                done = True
                break
        else:
            state["epoch"] += 1
            state["batch_in_epoch"] = 0
            continue
        break
    logf.close()

    best = os.path.join(out, f"checkpoint-{state['best_step']}")
    final = os.path.join(out, "final")
    if os.path.exists(final):
        shutil.rmtree(final)
    shutil.copytree(best, final, ignore=shutil.ignore_patterns("optimizer.safetensors"))
    GenerationConfig(decoder_start_token_id=PAD, pad_token_id=PAD, eos_token_id=EOS,
                     max_length=MAX_LEN).save_pretrained(final)
    evals = [json.loads(line) for line in open(os.path.join(out, "log.jsonl"), encoding="utf-8")
             if '"kind": "eval"' in line]
    best_eval = next((e for e in reversed(evals) if e["step"] == state["best_step"]), evals[-1] if evals else {})
    info = {
        "run": run, "config": {k: v for k, v in cfg.items() if not k.startswith("_")},
        "config_file": os.path.relpath(os.path.abspath(args.config), REPO),
        "data_manifest_sha256": sha256_file(os.path.join(data_dir, "MANIFEST.json")),
        "data_outputs": {k: v["sha256"] for k, v in manifest["outputs"].items()},
        "eval_hashes": {os.path.basename(k): v for k, v in manifest["eval_files"].items()},
        "git": git_head(), "device": str(device), "torch": torch.__version__, "hardware": hw,
        "code_sha256": {"train.py": sha256_file(os.path.abspath(__file__)),
                        "config": sha256_file(os.path.abspath(args.config))},
        "params": params, "params_m": round(params / 1e6, 2), "vocab": len(vocab),
        "train_pairs": len(train), "val_pairs": len(val), "epochs": epochs, "steps": state["step"],
        "steps_per_epoch": steps_per_epoch, "train_tokens": state["train_tokens"],
        "train_seconds": round(state["train_seconds"], 1), "train_hours": round(state["train_seconds"] / 3600, 3),
        "tokens_per_second": round(state["train_tokens"] / max(1e-9, state["train_seconds"])),
        "best_step": state["best_step"], "best": best_eval, "first_eval": first_metrics,
    }
    for path in (os.path.join(out, "run.json"), os.path.join(final, "run.json")):
        with open(path, "w", encoding="utf-8") as f:
            json.dump(info, f, indent=1, sort_keys=True)
            f.write("\n")
    log(f"done: {state['step']} steps, {info['train_tokens']} tokens in {info['train_hours']} h "
        f"({info['tokens_per_second']} tok/s); best val CER {100 * state['best_cer']:.2f}% at step "
        f"{state['best_step']} -> {os.path.relpath(final, REPO)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
