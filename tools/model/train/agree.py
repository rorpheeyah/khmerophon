#!/usr/bin/env python3
"""Does the app's engine run our checkpoint the way PyTorch does? Greedy output of the PyTorch checkpoint (fp32)
vs greedy #1 of the exported ONNX int8 model in the engine (tools/model/eval.py --json), row by row.

    tools/model/.venv-export/bin/python tools/model/train/agree.py CKPT_DIR EVAL_JSON
    (tools/model/train/overfit_check.sh runs it)

Rows: the eval JSON's real_chat rows (one chunk each: up to 6 words). Prints agreement counts; exit 0.
Reads weights with safetensors only (torch.load is blocked), no network.
"""
import json
import os
import sys

os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["TRANSFORMERS_OFFLINE"] = "1"

import torch  # noqa: E402

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from train import Vocab  # noqa: E402  (importing train.py blocks sockets and torch.load)
from transformers import T5ForConditionalGeneration  # noqa: E402



def main(ckpt: str, eval_json: str) -> int:
    vocab = Vocab(os.path.join(ckpt, "tokenizer.json"))
    model = T5ForConditionalGeneration.from_pretrained(ckpt, use_safetensors=True, local_files_only=True).eval()
    with open(eval_json, encoding="utf-8") as f:
        rows = json.load(f)["real_chat"]["rows"]
    same = exact_torch = exact_engine = 0
    diffs = []
    with torch.no_grad():
        for r in rows:
            ids = torch.tensor([vocab.encode(r["sing"])])
            out = model.generate(input_ids=ids, attention_mask=torch.ones_like(ids), max_new_tokens=160, num_beams=1,
                                 do_sample=False)
            got = vocab.decode(out[0].tolist()[1:])
            same += got == r["quick"]
            exact_torch += got == r["expected"]
            exact_engine += r["quick"] == r["expected"]
            if got != r["quick"] and len(diffs) < 5:
                diffs.append((r["sing"], got, r["quick"]))
    n = len(rows)
    print(f"| Rows | PyTorch fp32 greedy = engine int8 greedy #1 | PyTorch exact | engine exact |")
    print(f"|---|---|---|---|")
    print(f"| {n} | {same}/{n} | {exact_torch}/{n} | {exact_engine}/{n} |")
    for s, a, b in diffs:
        print(f"differs: {s!r}: torch {a!r} / engine {b!r}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1], sys.argv[2]))
