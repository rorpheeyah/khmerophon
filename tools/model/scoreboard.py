#!/usr/bin/env python3
"""One scoreboard for every model: akkhara-mini, Mini KV, ByT5 (eval only) and our own v2 checkpoints.

    bash tools/model/run_scoreboard.sh                 # sets up the models, then this; writes docs/eval/SCOREBOARD.md
    python tools/model/scoreboard.py [--v2 DIR ...] [--dict 800] [--test-rows 300] [--no-bench] [--refresh]

Every model runs with the same engine and settings (eval.py / bench.py): 5 beams, top-5, 6-word chunks, the
keyboard's Sing-mode rules (ime_sim.py), the abbreviation table in the model folder (akkhara-mini's for every
model, so only the model differs), ORT CPU, 1 thread, KleidiAI off.

Models (a folder that is missing is skipped, except akkhara-mini):
  mini      akkhara-mini original int8      models/akkhara-mini/onnx (scripts/get_model.sh)
  mini-kv   akkhara-mini KV-cache int8      models/akkhara-mini-kv/onnx (tools/model/run_export.sh)
  byt5      ByT5-Small KV int8, EVAL ONLY   models/akkhara-byt5-small-kv/onnx (tools/model/run_byt5.sh)
  v2-<name> our own model (KV int8)         models/v2/<name>/onnx (tools/model/train/export_v2.sh), and --v2 DIR

Eval sets (n = rows; printed next to every number):
  real_chat   docs/eval/real_chat.tsv, also per category of its note column (eval.py --by-note)
  context     docs/eval/context.tsv
  dict        --dict N rows of the spelling dictionary (parity_kv.sample_rows, its seed; read at run time, never
              copied: android/.../spellings.tsv, CC BY-SA 4.0). Biased both ways: its spellings come from the
              upstream dictionary (origin open, L7), and its Khmer words are also in v2's lexicon training data
  v2-test     --test-rows N seeded rows of our own held-out test split (models/data/v2/test.jsonl, made by
              tools/model/data/build.py). Biased toward v2: the Sing side is our romanizer's
Speed: bench.py, letter keys, #1 (greedy) and top-5 (beam) p50 / p95 ms per key, load ms; size = encoder + decoder.

Results are cached per model (SHA-256 of its files), set (SHA-256 of its rows) and settings in
tools/model/out/scoreboard/ (git-ignored), so a new checkpoint re-runs only itself; --refresh re-runs all.
Speed numbers are cached per machine too; run on an otherwise idle machine.
stdout = the Markdown written to --out.
"""
import argparse
import hashlib
import json
import os
import random
import subprocess
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import onnxruntime as ort  # noqa: E402

import bench as benchmod  # noqa: E402
import eval as evalmod  # noqa: E402
import parity_kv  # noqa: E402
from mini_model import open_model  # noqa: E402

REPO = evalmod.REPO
HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, "out", "scoreboard")
V2_ROOT = os.path.join(REPO, "models", "v2")
V2_TEST = os.path.join(REPO, "models", "data", "v2", "test.jsonl")
V2_MANIFEST = os.path.join(HERE, "data", "MANIFEST.json")
SETTINGS = {"beams": 5, "k": 5, "chunk": 6, "threads": 1, "kleidiai": False}
BUILTIN = (  # key, label, folder, kind
    ("mini", "akkhara-mini (original int8)", "models/akkhara-mini/onnx", "required"),
    ("mini-kv", "Mini KV (our KV export, int8)", "models/akkhara-mini-kv/onnx", "optional"),
    ("byt5", "ByT5-Small KV int8 (eval only)", "models/akkhara-byt5-small-kv/onnx", "optional"),
)


def sha256_bytes(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def model_files(model) -> list[str]:
    return [model.encoder_file, model.decoder_file, *getattr(model, "tokenizer_files", ("tokenizer.json",)),
            "abbreviations.tsv"]


def model_hash(folder: str, model) -> str:
    h = hashlib.sha256()
    for f in model_files(model):
        p = os.path.join(folder, f)
        h.update(f.encode() + b"\0" + (evalmod.sha256(p) if os.path.exists(p) else "-").encode() + b"\0")
    return h.hexdigest()


def rows_hash(rows: list[dict]) -> str:
    return sha256_bytes(json.dumps([[r["sing"], r["expected"], r.get("note", "")] for r in rows],
                                   ensure_ascii=False).encode())


def load_sets(args) -> dict[str, list[dict]]:
    sets = {
        "real_chat": evalmod.read_tsv(os.path.join(REPO, "docs/eval/real_chat.tsv"), ["sing", "expected"]),
        "context": evalmod.read_tsv(os.path.join(REPO, "docs/eval/context.tsv"), ["sing", "expected", "ambiguous"]),
    }
    if args.dict:
        sets["dict"] = parity_kv.sample_rows(args.dict, args.seed)
    if args.test_rows and os.path.exists(V2_TEST):
        with open(V2_TEST, encoding="utf-8") as f:
            pairs = [json.loads(line) for line in f if line.strip()]
        keep = sorted(random.Random(args.seed).sample(range(len(pairs)), min(args.test_rows, len(pairs))))
        sets["v2-test"] = [{"line": i + 1, "sing": pairs[i]["sing"], "expected": pairs[i]["khmer"]} for i in keep]
    return sets


def cached(key: str, fn):
    os.makedirs(CACHE, exist_ok=True)
    path = os.path.join(CACHE, key + ".json")
    if os.path.exists(path) and not ARGS.refresh:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    val = fn()
    with open(path, "w", encoding="utf-8") as f:
        json.dump(val, f, ensure_ascii=False, indent=1, sort_keys=True)
    return val


def run_set(model, rows: list[dict], name: str) -> dict:
    ns = argparse.Namespace(chunk=SETTINGS["chunk"], k=SETTINGS["k"], beams=SETTINGS["beams"])
    t = time.perf_counter()
    res = evalmod.run_rows(model, rows, ns)
    out = {"summary": evalmod.summarize(res), "seconds": round(time.perf_counter() - t, 1)}
    if name == "real_chat":
        out["by_note"] = evalmod.by_note(res)
    print(f"[scoreboard]   {name}: {len(rows)} rows in {out['seconds']} s", file=sys.stderr, flush=True)
    return out


def run_bench(folder: str, model) -> dict:
    with_json = os.path.join(CACHE, "bench-tmp.json")
    cmd = [sys.executable, os.path.join(HERE, "bench.py"), "--model", folder, "--threads", str(SETTINGS["threads"]),
           "--encoder", model.encoder_file, "--decoder", model.decoder_file, "--json", with_json]
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, cwd=REPO)
    with open(with_json, encoding="utf-8") as f:
        b = json.load(f)
    os.remove(with_json)
    s = b["summary_ms"]
    return {"quick_p50": s["letter_quick"]["p50"], "quick_p95": s["letter_quick"]["p95"],
            "top5_p50": s["letter_candidates"]["p50"], "top5_p95": s["letter_candidates"]["p95"],
            "keys": s["letter_quick"]["keys"], "load_ms": float(sorted(x["total_ms"] for x in b["loads"])[
                len(b["loads"]) // 2]), "device": b["device"]}


def discover(args) -> list[tuple[str, str, str]]:
    models = []
    for key, label, rel, kind in BUILTIN:
        folder = os.path.join(REPO, rel)
        if os.path.isdir(folder):
            models.append((key, label, folder))
        elif kind == "required":
            raise SystemExit(f"scoreboard: {rel} is missing (bash scripts/get_model.sh)")
        else:
            print(f"[scoreboard] skipped {key}: {rel} not found", file=sys.stderr)
    v2 = [os.path.join(V2_ROOT, d, "onnx") for d in sorted(os.listdir(V2_ROOT))] if os.path.isdir(V2_ROOT) else []
    for folder in [*v2, *args.v2]:
        folder = os.path.abspath(folder)
        if os.path.isdir(folder) and all(m[2] != folder for m in models):
            name = os.path.basename(os.path.dirname(folder)) if os.path.basename(folder) == "onnx" else \
                os.path.basename(folder)
            if v2_info(folder).get("init"):  # train.py "init": akkhara-mini's weights, trained further by us
                models.append((f"ft-{name}", f"akkhara-mini fine-tune `{name}` (Ing Muyleang's model + our data, "
                                             "KV int8)", folder))
            else:
                models.append((f"v2-{name}", f"v2 `{name}` (ours, KV int8)", folder))
    return models


def v2_info(folder: str) -> dict:
    p = os.path.join(folder, "v2.json")
    if os.path.exists(p):
        with open(p, encoding="utf-8") as f:
            return json.load(f)
    return {}


def cell(s: dict | None) -> str:
    if not s:
        return "-"
    n = s["rows"]
    if not n:
        return "-"
    return (f"{s['top1']} / {s['top5']} / {100 * s['cer_top1']:.1f}%"
            f"<br>({100 * s['top1'] / n:.0f}% / {100 * s['top5'] / n:.0f}%)")


def main(argv=None) -> int:
    global ARGS
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--v2", nargs="*", default=[], help="extra v2 model folders (KV int8 export)")
    p.add_argument("--dict", type=int, default=800, help="dictionary sample rows (0 = none)")
    p.add_argument("--test-rows", type=int, default=300, help="rows of the v2 test split (0 = none)")
    p.add_argument("--seed", type=int, default=20261202, help="parity_kv.py's seed (dictionary) and test sampling")
    p.add_argument("--no-bench", action="store_true", help="accuracy only")
    p.add_argument("--refresh", action="store_true", help="ignore the cache")
    p.add_argument("--out", default=os.path.join(REPO, "docs/eval/SCOREBOARD.md"))
    ARGS = args = p.parse_args(argv)

    sets = load_sets(args)
    set_keys = {name: rows_hash(rows) for name, rows in sets.items()}
    settings_key = json.dumps(SETTINGS, sort_keys=True)
    models = discover(args)
    results: dict[str, dict] = {}
    for key, label, folder in models:
        print(f"[scoreboard] {key}: {os.path.relpath(folder, REPO)}", file=sys.stderr, flush=True)
        model = open_model(folder, threads=SETTINGS["threads"], kleidiai=SETTINGS["kleidiai"])
        mh = model_hash(folder, model)
        r = {"label": label, "folder": os.path.relpath(folder, REPO), "sha": mh[:12], "sets": {},
             "size_mb": sum(os.path.getsize(os.path.join(folder, f))
                            for f in (model.encoder_file, model.decoder_file)) / 1e6,
             "info": v2_info(folder)}
        for name, rows in sets.items():
            ck = sha256_bytes(f"acc|{mh}|{name}|{set_keys[name]}|{settings_key}|{ort.__version__}|"
                              f"{evalmod.SCORING}".encode())
            r["sets"][name] = cached(ck, lambda m=model, rows=rows, name=name: run_set(m, rows, name))
        if not args.no_bench:
            bk = sha256_bytes(f"bench|{mh}|{set_keys['real_chat']}|{settings_key}|{ort.__version__}|"
                              f"{benchmod.device_name()}".encode())
            r["bench"] = cached(bk, lambda f=folder, m=model: run_bench(f, m))
        results[key] = r
        del model

    md = render(results, sets, args)
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    with open(args.out, "w", encoding="utf-8") as f:
        f.write(md)
    print(md, end="")
    return 0


def render(results: dict, sets: dict, args) -> str:
    keys = list(results)
    o = ["# Scoreboard", "",
         "Generated by `bash tools/model/run_scoreboard.sh` (`tools/model/scoreboard.py`); do not edit by hand.", ""]
    dev = benchmod.device_name()
    o.append(f"{time.strftime('%Y-%m-%d')} · commit `{benchmod.git_head()}` · {dev}, ORT {ort.__version__} CPU, "
             f"{SETTINGS['threads']} thread, KleidiAI off · {SETTINGS['beams']} beams, top-{SETTINGS['k']}, "
             f"{SETTINGS['chunk']}-word chunks, keyboard Sing-mode rules · every model with akkhara-mini's "
             "abbreviation table (same engine; only the model differs).")
    o.append("")
    o.append("Cells: **top-1 / top-5 / CER top-1** (counts, then percent). `n` = rows in the set. "
             "Subscript ta ្ត and subscript da ្ដ count as equal (they look the same; `eval.py`, owner 2026-12-05).")
    o.append("")
    head = "| Set | n | " + " | ".join(results[k]["label"] for k in keys) + " |"
    sep = "|---|---|" + "---|" * len(keys)
    o += ["## Accuracy", "", head, sep]
    titles = {"real_chat": "`real_chat.tsv` (owner)", "context": "`context.tsv` (owner)",
              "dict": f"dictionary sample (seed {args.seed}) ¹", "v2-test": "v2 test split (synthetic) ²"}
    for name, rows in sets.items():
        o.append(f"| {titles[name]} | {len(rows)} | " +
                 " | ".join(cell(results[k]["sets"][name]["summary"]) for k in keys) + " |")
    o += ["", "### `real_chat.tsv` per category (note column)", "", head, sep]
    for c in (*evalmod.CATEGORIES, evalmod.UNTAGGED):
        n = results[keys[0]]["sets"]["real_chat"]["by_note"][c]["rows"]
        name = c if c == evalmod.UNTAGGED else f"`{c}`"
        o.append(f"| {name} | {n} | " +
                 " | ".join(cell(results[k]["sets"]["real_chat"]["by_note"][c]) for k in keys) + " |")
    if any("bench" in r for r in results.values()):
        o += ["", "## Speed and size (desktop, per letter key)", "",
              "| Measure | " + " | ".join(results[k]["label"] for k in keys) + " |", "|---|" + "---|" * len(keys)]

        def b(k, f):
            x = results[k].get("bench")
            return f(x) if x else "-"
        keys_n = next((r["bench"]["keys"] for r in results.values() if "bench" in r), 0)
        o.append(f"| #1 (greedy) p50 / p95 ms, n = {keys_n} keys | " +
                 " | ".join(b(k, lambda x: f"{x['quick_p50']:.1f} / {x['quick_p95']:.1f}") for k in keys) + " |")
        o.append(f"| top-5 (beam) p50 / p95 ms, n = {keys_n} keys | " +
                 " | ".join(b(k, lambda x: f"{x['top5_p50']:.1f} / {x['top5_p95']:.1f}") for k in keys) + " |")
        o.append("| load ms (median of 5 fresh processes) | " +
                 " | ".join(b(k, lambda x: f"{x['load_ms']:.0f}") for k in keys) + " |")
    o.append("| size MB (encoder + decoder) | " + " | ".join(f"{results[k]['size_mb']:.1f}" for k in keys) + " |")
    o += ["", "## Models", "", "| Model | Folder | Files SHA-256 (12) | Notes |", "|---|---|---|---|"]
    for k in keys:
        r = results[k]
        info = r["info"]
        note = ""
        if info.get("init"):
            note = ("fine-tune of akkhara-mini by Ing Muyleang (Apache-2.0, huggingface.co/muyleanging/"
                    "Akkhara-Mini-Khmer-ONNX), its weights and tokenizer, trained further by Khmerophon; EVAL ONLY; ")
        if info:
            note += (f"run `{info.get('run', '?')}`: {info.get('params_m', '?')} M parameters, trained on "
                    f"{info.get('train_pairs', '?')} pairs for {info.get('epochs', '?')} epoch(s) "
                    f"({info.get('train_hours', '?')} h on {info.get('hardware', {}).get('gpu') or info.get('device', '?')}); data manifest "
                    f"`{str(info.get('data_manifest_sha256', '?'))[:12]}`")
            if info.get("eval_hashes") and info["eval_hashes"] != eval_hashes():
                note += "; **docs/eval changed after its data build: rebuild the data to re-check leakage**"
            cur = current_train_sha()
            if cur and info.get("data_outputs", {}).get("train.jsonl") not in (None, cur):
                note += "; trained on an earlier data build (not the current `tools/model/data/MANIFEST.json`)"
        elif k == "byt5":
            note = "EVAL ONLY (owner's exception to hard rule 4; `docs/eval/BYT5.md`)"
        o.append(f"| {r['label']} | `{r['folder']}` | `{r['sha']}` | {note} |")
    o += ["",
          "¹ Spellings from the upstream dictionary (`android/.../spellings.tsv`, CC BY-SA 4.0, read at run time, "
          "origin open: L7); its Khmer words are also in v2's lexicon training data. Biased both ways; indicative only." +
          (dict_overlap(sets["dict"]) if "dict" in sets else ""),
          "",
          "² Our own held-out test split (`tools/model/data/build.py`, split by source document, never trained on); "
          "its Sing side is our romanizer's, so it favours v2. Rows outside a model's character set count as wrong.",
          "",
          "The owner's sets (`real_chat.tsv`, `context.tsv`) decide; they are tiny until the collector page fills "
          "them (W0), so a 1-row difference is noise.", ""]
    return "\n".join(o)


def dict_overlap(rows: list[dict]) -> str:
    """How much of the dictionary sample is also in v2's training data (models/data/v2/train.jsonl)."""
    path = os.path.join(REPO, "models", "data", "v2", "train.jsonl")
    if not os.path.exists(path):
        return ""
    targets, pairs = set(), set()
    with open(path, encoding="utf-8") as f:
        for line in f:
            r = json.loads(line)
            targets.add(r["khmer"])
            pairs.add((r["sing"], r["khmer"]))
    t = sum(r["expected"] in targets for r in rows)
    pr = sum((r["sing"], r["expected"]) in pairs for r in rows)
    return (f" In the current v2 data build, {t} of the {len(rows)} expected outputs are also v2 training targets "
            f"and {pr} are the same Sing -> Khmer pair.")


def current_train_sha() -> str | None:
    if not os.path.exists(V2_MANIFEST):
        return None
    with open(V2_MANIFEST, encoding="utf-8") as f:
        return json.load(f)["outputs"]["train.jsonl"]["sha256"]


def eval_hashes() -> dict:
    d = os.path.join(REPO, "docs/eval")
    return {f: evalmod.sha256(os.path.join(d, f)) for f in sorted(os.listdir(d)) if f.endswith(".tsv")}


if __name__ == "__main__":
    sys.exit(main())
