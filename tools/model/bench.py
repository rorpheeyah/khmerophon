#!/usr/bin/env python3
"""Desktop latency per key, like typing in the app, plus accuracy, as one docs/BENCHMARKS.md row.

    python tools/model/bench.py --model models/akkhara-mini/onnx [--threads 0|1] [--repeat 5]

  1. Load: MiniModel() (both ORT sessions + tokenizer + abbreviations) in a fresh process,
     median of --load-runs runs (the OS file cache is warm after the first run).
  2. Warm-up like the app: quick("nh jg tv sala rean").
  3. Typing: for each real_chat sentence, ONE LiveEngine (cache shared by that sentence's keys,
     like the app); type it one character at a time and on every key time quick() (#1, greedy)
     and then candidates() (top-5). Unlike the app, top-5 runs on every key (no 200 ms pause).
     The whole pass runs --repeat times with fresh engines; each keystroke counts once with its
     median over the passes; p50/p95 (numpy linear) over all keystrokes.
  4. Full sentence without cache (fresh engine): quick() and candidates() of the whole sentence.
  5. Accuracy: same code as eval.py.
"""
import argparse
import json
import os
import platform
import re
import subprocess
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import numpy as np  # noqa: E402
import onnxruntime as ort  # noqa: E402

import eval as evalmod  # noqa: E402  (tools/model/eval.py)
import ktcompat as kt  # noqa: E402
from live_engine import LiveEngine  # noqa: E402
from mini_model import DECODER_FILE, ENCODER_FILE, MiniModel  # noqa: E402

REPO = evalmod.REPO
WARMUP = "nh jg tv sala rean"  # AkkharaIME.loadModel()


def device_name() -> str:
    if sys.platform == "darwin":
        try:
            return subprocess.run(["sysctl", "-n", "machdep.cpu.brand_string"], capture_output=True,
                                  text=True, check=True).stdout.strip()
        except Exception:
            pass
    return platform.processor() or platform.machine()


def git_head() -> str:
    try:
        return subprocess.run(["git", "-C", REPO, "rev-parse", "--short", "HEAD"], capture_output=True,
                              text=True, check=True).stdout.strip()
    except Exception:
        return "?"


def pinned_label(model_dir: str, enc: str, dec: str) -> str:
    """'original int8 @<sha7>' when the files are exactly the ones pinned in scripts/get_model.sh."""
    try:
        with open(os.path.join(REPO, "scripts/get_model.sh"), encoding="utf-8") as f:
            script = f.read()
        hf_sha = re.search(r'^HF_SHA="([0-9a-f]{40})"', script, re.M).group(1)
        sums = dict(re.findall(r"^(\S+\.onnx) ([0-9a-f]{64})$", script, re.M))
        if (evalmod.sha256(os.path.join(model_dir, enc)) == sums.get(enc)
                and evalmod.sha256(os.path.join(model_dir, dec)) == sums.get(dec)):
            return f"original int8 @{hf_sha[:7]}"
    except Exception:
        pass
    return f"{enc} {evalmod.sha256(os.path.join(model_dir, enc))[:7]}"


def pct(xs, q) -> float:
    return float(np.percentile(np.asarray(xs, dtype=np.float64), q)) if xs else float("nan")


def load_once(args) -> dict:
    t = time.perf_counter()
    m = MiniModel(args.model, threads=args.threads, encoder_file=args.encoder, decoder_file=args.decoder)
    total = (time.perf_counter() - t) * 1000
    return {"total_ms": total, **{f"{k}_ms": v for k, v in m.load_ms.items()}}


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--model", required=True)
    p.add_argument("--real-chat", default=os.path.join(REPO, "docs/eval/real_chat.tsv"))
    p.add_argument("--context", default=os.path.join(REPO, "docs/eval/context.tsv"))
    p.add_argument("--beams", type=int, default=5)
    p.add_argument("--k", type=int, default=5)
    p.add_argument("--chunk", type=int, default=6)
    p.add_argument("--threads", type=int, default=0, help="ORT intra-op threads, 0 = ORT default")
    p.add_argument("--encoder", default=ENCODER_FILE)
    p.add_argument("--decoder", default=DECODER_FILE)
    p.add_argument("--repeat", type=int, default=5, help="typing passes over the sentences")
    p.add_argument("--load-runs", type=int, default=5, help="fresh processes for the load time")
    p.add_argument("--notes", default="")
    p.add_argument("--json", help="write raw numbers here")
    p.add_argument("--load-only", action="store_true", help=argparse.SUPPRESS)
    args = p.parse_args(argv)

    if args.load_only:
        print(json.dumps(load_once(args)))
        return 0

    # 1. cold load in fresh processes
    cmd = [sys.executable, os.path.abspath(__file__), "--load-only", "--model", args.model,
           "--threads", str(args.threads), "--encoder", args.encoder, "--decoder", args.decoder]
    loads = [json.loads(subprocess.run(cmd, capture_output=True, text=True, check=True).stdout)
             for _ in range(max(1, args.load_runs))]
    load_ms = float(np.median([x["total_ms"] for x in loads]))
    sessions_ms = float(np.median([x["encoder_ms"] + x["decoder_ms"] for x in loads]))

    model = MiniModel(args.model, threads=args.threads, encoder_file=args.encoder, decoder_file=args.decoder)
    LiveEngine(model, args.chunk, args.k, args.beams).quick(WARMUP)  # 2. warm-up, not timed
    model.decoder_stats.clear()

    # 3. typing, one character at a time
    sentences = [r["sing"] for r in evalmod.read_tsv(args.real_chat, ["sing", "expected"])]
    quick_runs, cand_runs = [], []  # [pass][keystroke]
    for _ in range(args.repeat):
        quick_runs.append([])
        cand_runs.append([])
        for s in sentences:
            engine = LiveEngine(model, args.chunk, args.k, args.beams)
            for i in range(1, len(s) + 1):
                text = s[:i]
                if kt.is_blank(text):  # AkkharaIME.predict(): nothing to do
                    continue
                t = time.perf_counter()
                engine.quick(text)
                t1 = time.perf_counter()
                engine.candidates(text)
                t2 = time.perf_counter()
                quick_runs[-1].append((t1 - t) * 1000)
                cand_runs[-1].append((t2 - t1) * 1000)
    quick_ms = np.median(np.asarray(quick_runs), axis=0).tolist()  # one value per keystroke
    cand_ms = np.median(np.asarray(cand_runs), axis=0).tolist()
    steps = {b: {"calls": c, "mean_ms": 1000 * sec / c} for b, (c, sec) in sorted(model.decoder_stats.items())}

    # 4. full sentence, fresh engine (no cache)
    full_q_runs, full_c_runs = [], []  # [pass][sentence]
    for _ in range(args.repeat):
        full_q_runs.append([])
        full_c_runs.append([])
        for s in sentences:
            e = LiveEngine(model, args.chunk, args.k, args.beams)
            e2 = LiveEngine(model, args.chunk, args.k, args.beams)
            t = time.perf_counter()
            e.quick(s)
            t1 = time.perf_counter()
            e2.candidates(s)
            t2 = time.perf_counter()
            full_q_runs[-1].append((t1 - t) * 1000)
            full_c_runs[-1].append((t2 - t1) * 1000)
    full_q = np.median(np.asarray(full_q_runs), axis=0).tolist()  # one value per sentence
    full_c = np.median(np.asarray(full_c_runs), axis=0).tolist()

    # 5. accuracy (same code as eval.py)
    ns = argparse.Namespace(chunk=args.chunk, k=args.k, beams=args.beams)
    real = evalmod.summarize(evalmod.run_rows(model, evalmod.read_tsv(args.real_chat, ["sing", "expected"]), ns))
    ctx = evalmod.summarize(evalmod.run_rows(
        model, evalmod.read_tsv(args.context, ["sing", "expected", "ambiguous"]), ns))

    size_mb = sum(os.path.getsize(os.path.join(args.model, f)) for f in (args.encoder, args.decoder)) / 1e6
    threads = "default threads" if args.threads == 0 else f"{args.threads} thread" + ("s" if args.threads > 1 else "")
    dev = f"{device_name()}, ORT {ort.__version__} CPU, {threads}"
    label = (f"{pinned_label(args.model, args.encoder, args.decoder)}, {args.beams} beams, top-{args.k}, "
             f"{args.chunk}-word chunks")

    def pp(xs):
        return f"{pct(xs, 50):.1f} / {pct(xs, 95):.1f}"

    def acc(a, n):
        return f"{a}/{n} ({100.0 * a / n:.0f}%)" if n else "0/0"

    print(f"## Desktop bench: {dev}")
    print()
    print(f"{len(sentences)} sentences, {len(quick_ms)} keystrokes (each = median of {args.repeat} passes); "
          f"load = median of {len(loads)} fresh processes")
    print()
    print("| Measure | p50 / p95 ms |")
    print("|---|---|")
    print(f"| per key #1 (quick, greedy) | {pp(quick_ms)} |")
    print(f"| per key top-5 (candidates, beam) | {pp(cand_ms)} |")
    print(f"| full sentence #1, no cache | {pp(full_q)} |")
    print(f"| full sentence top-5, no cache | {pp(full_c)} |")
    for b, st in steps.items():
        print(f"| decoder step, batch {b} (mean, {st['calls']} calls) | {st['mean_ms']:.2f} |")
    print(f"| load (MiniModel: 2 sessions + tokenizer) | {load_ms:.0f} (sessions {sessions_ms:.0f}) |")
    print()
    print("BENCHMARKS.md row:")
    print(f"| {time.strftime('%Y-%m-%d')} | {git_head()} | desktop | {dev} | {label} | {pp(quick_ms)} | "
          f"{pp(cand_ms)} | {load_ms:.0f} ms | {size_mb:.1f} | {acc(real['top1'], real['rows'])} / "
          f"{acc(real['top5'], real['rows'])} | {acc(ctx['top1'], ctx['rows'])} | {args.notes} |")

    if args.json:
        doc = {"device": dev, "label": label, "threads": args.threads, "repeat": args.repeat,
               "quick_ms_per_pass": quick_runs, "candidates_ms_per_pass": cand_runs, "full_quick_ms": full_q,
               "full_candidates_ms": full_c, "decoder_steps": steps, "loads": loads,
               "size_mb": size_mb, "real_chat": real, "context": ctx}
        os.makedirs(os.path.dirname(os.path.abspath(args.json)), exist_ok=True)
        with open(args.json, "w", encoding="utf-8") as f:
            json.dump(doc, f, ensure_ascii=False, indent=1)
            f.write("\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
