#!/usr/bin/env python3
"""Notebook 1 (chapters 1 and 2): Khmer text as numbers.

    python3 docs/book/learn/notebooks/01_tokenize_khmer.py
    python3 docs/book/learn/notebooks/01_tokenize_khmer.py --tokenizer path/to/tokenizer.json

Standard library only (any Python 3.11+). Runs in a second. Reads, never writes.
Uses akkhara-mini's real tokenizer.json (Ing Muyleang, Apache-2.0) if it is on disk
(bash scripts/get_model.sh puts it in models/akkhara-mini/onnx/); without it, parts 4 and 5 are skipped.
The "# %%" lines mark the parts the chapters refer to. Run the whole file with plain python; editors that
run cells need Jupyter, which is not pinned in this repo and not needed.
"""
import argparse
import json
import os
import sys
import unicodedata
from pathlib import Path

REPO = Path(__file__).resolve().parents[4]
sys.path.insert(0, str(REPO / "tools" / "model" / "data"))
from khmer import clusters  # noqa: E402  (our code: tools/model/data/khmer.py, standard library only)

p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
p.add_argument("--tokenizer", default=str(REPO / "models" / "akkhara-mini" / "onnx" / "tokenizer.json"))
args = p.parse_args()


def show(title: str) -> None:
    print("\n" + title + "\n" + "-" * len(title))


# %% 1. Code points: what the computer stores for ខ្ញុំ ("I")
show("1. Code points of ខ្ញុំ")
word = "ខ្ញុំ"
for c in word:
    print(f"  U+{ord(c):04X}  {unicodedata.name(c)}")
print(f"  {len(word)} code points, drawn as one cluster on screen")

# %% 2. UTF-8 bytes and ByT5-style ids (byte + 3)
show("2. UTF-8 bytes")
sentence = "ខ្ញុំទៅផ្សារ"
b = sentence.encode("utf-8")
print(f"  '{sentence}': {len(sentence)} code points, {len(b)} bytes (3 bytes per Khmer code point)")
print("  bytes of ខ្ញុំ :", " ".join(f"{x:02x}" for x in word.encode("utf-8")))
print("  ByT5 ids (byte + 3, because ids 0-2 are <pad> </s> <unk>):",
      " ".join(str(x + 3) for x in word.encode("utf-8")))

# %% 3. Clusters: where a Khmer word may be cut (our data build never cuts inside one)
show("3. Orthographic clusters (tools/model/data/khmer.py clusters())")
for w in ["ខ្ញុំ", "ទៅ", "ផ្សារ", "ញ៉ាំ", "សួស្តី"]:
    parts = clusters(w)
    print(f"  {w:<8} -> {' | '.join(parts)}   ({len(w)} code points, {len(parts)} cluster{'s' if len(parts) > 1 else ''})")

# %% 3b. Normalisation: does NFC change Khmer?
show("3b. NFC and Khmer")
decomposable = [hex(cp) for cp in range(0x1780, 0x1800) if unicodedata.decomposition(chr(cp))]
print(f"  Khmer block characters with a canonical decomposition: {decomposable or 'none'}"
      f" (Unicode {unicodedata.unidata_version})")
print("  So NFC leaves Khmer letters as they are. It does not fix two different orders of the same signs.")
e1, e2 = "é", "é"
print(f"  Latin example: é as {len(e1)} vs {len(e2)} code points; equal after NFC:",
      unicodedata.normalize("NFC", e1) == unicodedata.normalize("NFC", e2))

# %% 4. akkhara-mini's vocabulary: one id per character
if not os.path.exists(args.tokenizer):
    print(f"\n(no tokenizer at {args.tokenizer}: run `bash scripts/get_model.sh` for parts 4 and 5)")
    sys.exit(0)
show("4. akkhara-mini's vocabulary (tokenizer.json, model.vocab)")
with open(args.tokenizer, encoding="utf-8") as f:
    vocab = json.load(f)["model"]["vocab"]
inv = {i: s for s, i in vocab.items()}
khmer = [s for s in vocab if len(s) == 1 and 0x1780 <= ord(s) <= 0x17FF]
ascii_ = [s for s in vocab if len(s) == 1 and ord(s) < 128]
special = [s for s in vocab if len(s) > 1]
print(f"  {len(vocab)} entries: {len(special)} special {special}, {len(khmer)} Khmer, "
      f"{len(ascii_)} ASCII (space included), {len(vocab) - len(special) - len(khmer) - len(ascii_)} other")
print("  first ids:", ", ".join(f"{i}={inv[i]!r}" for i in range(6)))
missing = [c for c in "!@#$%&" if c not in vocab]
print("  ASCII signs NOT in it (they become <unk>):", " ".join(missing) or "none")
print(f"  embedding table: {len(vocab)} x 384 = {len(vocab) * 384:,} numbers")


# %% 5. Encoding: the same rule as tools/model/mini_model.py Tokenizer.encode
def encode(text: str, max_in: int = 160) -> list[int]:
    ids = [vocab.get(c, 2) for c in text]   # unknown character -> 2 (<unk>); no normalisation
    return ids[: max_in - 1] + [1]           # at most 159 ids, then </s> = 1


show("5. Text -> ids")
for text in ["nh tv psar", "ខ្ញុំទៅផ្សារ", "a😀b", "nh tv ✓"]:
    ids = encode(text)
    print(f"  {text!r:<16} -> {ids}")
print("  decode back:", "".join(inv[i] for i in encode("ខ្ញុំទៅផ្សារ")[:-1]))

# %% 6. Padding a batch: every row padded to one length class (tools/model/train/train.py LENGTHS)
show("6. Padding (LENGTHS = 16, 32, 48, ...)")
LENGTHS = (16, 32, 48, 64, 96, 128, 160)
rows = [encode(t) for t in ["nh", "tv psar", "sok sabay te"]]
L = next(x for x in LENGTHS if x >= max(len(r) for r in rows))
for r in rows:
    padded = r + [0] * (L - len(r))
    print("  " + " ".join(f"{x:>3}" for x in padded))
real = sum(len(r) for r in rows)
print(f"  {real} real ids, {len(rows) * L - real} of {len(rows) * L} cells are padding (id 0), "
      "masked out by attention_mask")
