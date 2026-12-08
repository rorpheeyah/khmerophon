#!/usr/bin/env python3
"""Notebook 3 (chapters 3, 5, 6 and 9): train a tiny Sing Khmer -> Khmer model on your Mac's CPU.

    tools/model/.venv-export/bin/python docs/book/learn/notebooks/03_tiny_transliterator.py
    ... --minutes 2 --words 3000            # shorter
    ... --lexicon path/to/lexicon.tsv       # another copy of the same pinned file

What it does, the same way as the real pipeline but a hundred times smaller:
  1. data (chapter 6): Khmer words from the Google Khmer lexicon (CC BY 4.0, Copyright 2018 Google Inc.), the
     file tools/model/data/fetch.py downloads; its SHA-256 must match the pin in tools/model/data/sources.json.
     Sing spellings come from OUR romanizer (tools/model/data/romanize.py). Held out BY WORD: a test word is
     never seen in training, in any spelling (the split rule of build.py: a hash, not a random draw).
  2. model (chapter 4): a T5 built from a config (no download, no pretrained weights), like
     tools/model/train/train.py make_model(), but 2 + 2 layers of width 128 instead of 6 + 3 of 384.
  3. training (chapters 3 and 5): AdamW, warmup then cosine decay (lr_at() in train.py), gradient clipping,
     teacher forcing (the decoder sees the right previous letters), for a fixed number of minutes.
  4. evaluation (chapter 9): greedy decoding of every test word, exact match and character error rate (CER).

The numbers it prints describe this toy only: tiny data, tiny model, a few minutes. They say nothing about
akkhara-mini or about v2. Nothing is saved; nothing goes on the network (sockets are blocked, like train.py).

Needs: tools/model/.venv-export (torch, transformers; pinned with hashes in tools/model/requirements-export.txt)
and the lexicon (`python3 -I tools/model/data/fetch.py --only google-lexicon-km`). See notebooks/README.md.
The "# %%" lines mark the parts the chapters refer to. Run the whole file with plain python; editors that
run cells need Jupyter, which is not pinned in this repo and not needed.
"""
import os
import socket


def _no_network(*_a, **_k):
    raise OSError("network access is blocked in this notebook")


socket.socket.connect = _no_network  # type: ignore[method-assign]
socket.create_connection = _no_network  # type: ignore[assignment]
socket.getaddrinfo = _no_network  # type: ignore[assignment]
os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["TRANSFORMERS_OFFLINE"] = "1"
os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"

import argparse  # noqa: E402
import hashlib  # noqa: E402
import json  # noqa: E402
import math  # noqa: E402
import random  # noqa: E402
import sys  # noqa: E402
import time  # noqa: E402
from pathlib import Path  # noqa: E402

import torch  # noqa: E402
from transformers import T5Config, T5ForConditionalGeneration  # noqa: E402
from transformers.utils import logging as hf_logging  # noqa: E402

hf_logging.set_verbosity_error()
REPO = Path(__file__).resolve().parents[4]
sys.path.insert(0, str(REPO / "tools" / "model" / "data"))
import khmer  # noqa: E402  (ours, standard library only)
from romanize import Romanizer  # noqa: E402  (ours, standard library only)

p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
p.add_argument("--lexicon", default=str(REPO / "models" / "data" / "raw" / "google-lexicon-km" / "lexicon.tsv"))
p.add_argument("--words", type=int, default=4000, help="how many lexicon words to use (train + test)")
p.add_argument("--minutes", type=float, default=4.0, help="training time budget")
p.add_argument("--seed", type=int, default=0)
p.add_argument("--lr", type=float, default=1e-3, help="peak learning rate (the real configs use 1e-3; try 3e-3)")
args = p.parse_args()

random.seed(args.seed)
torch.manual_seed(args.seed)
torch.set_num_threads(max(1, min(4, os.cpu_count() or 1)))


def show(title: str) -> None:
    print("\n" + title + "\n" + "-" * len(title), flush=True)


# %% 1. Data: check the file is the pinned one, then read it the way build.py read_lexicon() does
show("1. Data")
if not os.path.exists(args.lexicon):
    sys.exit(f"no lexicon at {args.lexicon}\nfetch it: python3 -I tools/model/data/fetch.py --only google-lexicon-km")
with open(REPO / "tools" / "model" / "data" / "sources.json", encoding="utf-8") as f:
    src = next(s for s in json.load(f)["sources"] if s["id"] == "google-lexicon-km")
pin = src["files"][0]["sha256"]
got = hashlib.sha256(Path(args.lexicon).read_bytes()).hexdigest()
if got != pin:
    sys.exit(f"{args.lexicon} is not the pinned file (SHA-256 {got[:12]}..., pin {pin[:12]}...): run fetch.py")
print(f"  {src['name']}\n  licence {src['licence']}; SHA-256 matches the pin {pin[:12]}...")

lex: dict[str, list[str]] = {}
with open(args.lexicon, encoding="utf-8") as f:
    for line in f:
        if line.startswith("#") or not line.strip():
            continue
        w, _, ph = line.rstrip("\n").partition("\t")
        w = khmer.nfc(w.strip())
        if w and all(khmer.is_khmer_letter(c) for c in w) and ph.strip():
            lex.setdefault(w, []).append(ph.strip())
print(f"  {len(lex):,} Khmer words with phonemes")

# Short and medium words only, a seeded sample: enough to learn something in minutes on a CPU.
pool = sorted(w for w in lex if 2 <= len(w) <= 10)
words = random.Random(args.seed).sample(pool, min(args.words, len(pool)))


def split_of(word: str) -> str:
    """Held out by word, decided by a hash (like build.py's split_of by document): stable across runs."""
    h = int(hashlib.sha256(("split:" + word).encode("utf-8")).hexdigest()[:8], 16) % 100
    return "test" if h < 10 else "train"


rom = Romanizer(lex)
rng = random.Random(args.seed)
train, test = [], []
for w in words:
    if split_of(w) == "train":
        spellings = {rom.canonical(w)} | {rom.spell(w, rng, "clean") for _ in range(2)}
        train += [(s, w) for s in sorted(spellings)]
    else:
        test.append((rom.canonical(w), w))  # one fixed spelling per test word
print(f"  {len(words):,} words -> {len(train):,} training pairs (1-3 spellings each), {len(test):,} test words")
for s, w in train[:5]:
    print(f"    {s:<14} -> {w}")

# %% 2. Vocabulary: one id per character seen in TRAINING (like build.py's tokenizer); 0 1 2 are special
show("2. Vocabulary")
PAD, EOS, UNK = 0, 1, 2
chars = sorted({c for s, w in train for c in s + w})
stoi = {"<pad>": PAD, "</s>": EOS, "<unk>": UNK} | {c: i + 3 for i, c in enumerate(chars)}
itos = {i: c for c, i in stoi.items()}


def encode(s: str) -> list[int]:
    return [stoi.get(c, UNK) for c in s] + [EOS]


def decode(ids) -> str:
    out = []
    for i in ids:
        i = int(i)
        if i == EOS:
            break
        if i > UNK:
            out.append(itos[i])
    return "".join(out)


print(f"  {len(stoi)} entries ({len(chars)} characters + 3 special)")

# %% 3. Model: a small T5, built from a config like train.py make_model()
show("3. Model")
conf = T5Config(vocab_size=len(stoi), d_model=128, d_ff=256, d_kv=32, num_heads=4, num_layers=2,
                num_decoder_layers=2, feed_forward_proj="gated-gelu", relative_attention_num_buckets=32,
                relative_attention_max_distance=128, dropout_rate=0.1, tie_word_embeddings=True,
                decoder_start_token_id=PAD, pad_token_id=PAD, eos_token_id=EOS)
model = T5ForConditionalGeneration(conf)
n_params = sum(t.numel() for t in model.parameters())
print(f"  T5: 2 encoder + 2 decoder layers, d_model 128, 4 heads, gated-GELU, tied embeddings")
print(f"  {n_params:,} parameters (akkhara-mini: about 17.8 million)")


# %% 4. Training: teacher forcing, AdamW, warmup + cosine (train.py lr_at), clipping
def batch_of(pairs):
    li = max(len(encode(s)) for s, _ in pairs)
    lo = max(len(encode(w)) for _, w in pairs)
    x = torch.full((len(pairs), li), PAD, dtype=torch.long)
    y = torch.full((len(pairs), lo), -100, dtype=torch.long)  # -100 = no loss here (padding)
    for r, (s, w) in enumerate(pairs):
        a, b = encode(s), encode(w)
        x[r, :len(a)] = torch.tensor(a)
        y[r, :len(b)] = torch.tensor(b)
    return {"input_ids": x, "attention_mask": (x != PAD).long(), "labels": y}


def lr_at(step: int, peak=args.lr, warm=100, total=3000, min_ratio=0.1) -> float:
    if step < warm:
        return peak * (step + 1) / warm
    prog = min(1.0, (step - warm) / max(1, total - warm))
    return peak * (min_ratio + (1 - min_ratio) * 0.5 * (1 + math.cos(math.pi * prog)))


show(f"4. Training for {args.minutes:g} minutes")
opt = torch.optim.AdamW(model.parameters(), lr=lr_at(0), betas=(0.9, 0.98), weight_decay=0.01)
BATCH = 64
t0, step, epoch, avg = time.time(), 0, 0, None
budget = args.minutes * 60
est_total = 10**9  # the schedule's length in steps: set from the measured speed after 50 steps
model.train()
while time.time() - t0 < budget:
    epoch += 1
    order = list(range(len(train)))
    random.Random(args.seed + epoch).shuffle(order)
    for s in range(0, len(order) - BATCH + 1, BATCH):
        b = batch_of([train[i] for i in order[s:s + BATCH]])
        for g in opt.param_groups:
            g["lr"] = lr_at(step, total=est_total)
        loss = model(**b).loss  # teacher forcing: transformers shifts the labels right to make the decoder input
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        opt.step()
        opt.zero_grad(set_to_none=True)
        v = loss.item()
        avg = v if avg is None else 0.95 * avg + 0.05 * v
        if step % 100 == 0:
            print(f"  step {step:>5}  epoch {epoch}  loss {avg:.3f}  lr {lr_at(step, total=est_total):.5f}  "
                  f"{time.time() - t0:5.0f} s", flush=True)
        step += 1
        if step == 50:  # train.py knows its total steps from the data; here the budget is time, so estimate it
            est_total = max(200, int(step / (time.time() - t0) * budget))
            print(f"  schedule: warmup 100 steps, cosine decay to step {est_total} (about {args.minutes:g} min)")
        if time.time() - t0 >= budget:
            break
print(f"  stopped after {step} steps, {epoch} epoch(s), {time.time() - t0:.0f} s")


# %% 5. Evaluation on held-out words: greedy decoding, exact match, CER
def edit_distance(a: str, b: str) -> int:
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]


show("5. Evaluation on held-out words (greedy)")
model.eval()
exact = edits = chars_total = 0
rows = []
with torch.no_grad():
    for s in range(0, len(test), 128):
        part = test[s:s + 128]
        b = batch_of(part)
        out = model.generate(input_ids=b["input_ids"], attention_mask=b["attention_mask"], max_new_tokens=32,
                             num_beams=1, do_sample=False)
        for (sing, want), seq in zip(part, out.tolist()):
            got = decode(seq[1:])  # seq[0] is the decoder start token <pad>
            exact += got == want
            edits += edit_distance(want, got)
            chars_total += len(want)
            rows.append((sing, want, got))
print(f"  {len(test)} test words: exact match {exact / len(test):.1%}, CER {edits / max(1, chars_total):.1%}")
print("  (a toy: these numbers describe this run only)")
print("\n  Sing           expected     model")
for sing, want, got in rows[:12]:
    mark = "ok" if got == want else "  "
    print(f"  {sing:<14} {want:<12} {got:<12} {mark}")
