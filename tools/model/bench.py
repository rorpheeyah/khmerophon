#!/usr/bin/env python3
"""Desktop latency per key, like typing in the app, plus accuracy, as one docs/BENCHMARKS.md row.

    python tools/model/bench.py --model models/akkhara-mini/onnx [--threads 0|1] [--repeat 5]

  1. Load: MiniModel() (both ORT sessions + tokenizer + abbreviations) in a fresh process,
     median of --load-runs runs (the OS file cache is warm after the first run).
  2. Warm-up like the app: quick("nh jg tv sala rean").
  3. Typing: for each real_chat sentence, ONE LiveEngine (cache shared by that sentence's keys,
     like the app), one character at a time with the keyboard's Sing-mode rules (ime_sim.py):
       letter  = any key that leaves a non-blank buffer, except space: time quick() (#1, greedy),
                 then candidates() (top-5). Unlike the app, top-5 runs on every key (no 200 ms
                 pause). The main #1 / top-5 numbers are letter keys only.
       space   = text in the buffer: same two calls, reported apart. Empty buffer: a literal
                 space, no model call (counted only).
       , . ? " ! = commitBest(): the top-5 for this buffer is ready, so its #1 is taken (timed as
                 candidates(buffer), a cache hit); the buffer is cleared and the next keys start a
                 fresh buffer on the same engine. Empty buffer: no model call (counted only).
     In the app the top-5 runs only after a 200 ms pause and only top-5 results are cached
     (greedy results are not), so a space or mark typed before that pause re-runs greedy
     (quick() on the same text, on the UI thread for a mark): the ~0 ms space and mark times
     here are a best case.
     The whole pass runs --repeat times with fresh engines; each keystroke counts once with its
     median over the passes; p50/p95 (numpy linear) over the keystrokes of each kind.
  4. Full sentence without cache (fresh engine): the eval's greedy pass and beam pass.
  5. Accuracy: same code as eval.py.
RAM: peak resident set (ru_maxrss) of the load-only processes (the load's peak, which includes the model file
bytes read before the sessions are built) and of this process (after everything above). A ByT5 folder (tools/model/export_byt5.py, EVAL ONLY) runs with the same settings.
"""
import argparse
import json
import os
import platform
import re
import resource
import subprocess
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import numpy as np  # noqa: E402
import onnxruntime as ort  # noqa: E402

import eval as evalmod  # noqa: E402  (tools/model/eval.py)
import ktcompat as kt  # noqa: E402
from ime_sim import PUNCT, segments  # noqa: E402
from live_engine import LiveEngine  # noqa: E402
from mini_model import KvMiniModel, open_model  # noqa: E402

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
    """Short HEAD, plus '+dirty' when tools/model/ has changed or new (non-ignored) files vs HEAD."""
    try:
        head = subprocess.run(["git", "-C", REPO, "rev-parse", "--short", "HEAD"], capture_output=True,
                              text=True, check=True).stdout.strip()
    except Exception:
        return "?"
    status = subprocess.run(["git", "-C", REPO, "status", "--porcelain", "--", "tools/model/"],
                            capture_output=True, text=True).stdout.strip()
    return head + ("+dirty" if status else "")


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
    kv = "KV-cache int8" if dec.startswith("decoder_model_merged") else enc
    return f"{kv} {evalmod.sha256(os.path.join(model_dir, dec))[:7]}"


def pct(xs, q) -> float:
    return float(np.percentile(np.asarray(xs, dtype=np.float64), q)) if xs else float("nan")


def max_rss_mb() -> float:
    """Peak resident set size of this process so far, MB (macOS reports bytes, Linux KiB)."""
    r = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    return r / 1e6 if sys.platform == "darwin" else r * 1024 / 1e6


def load_once(args) -> dict:
    t = time.perf_counter()
    m = open_model(args.model, threads=args.threads, encoder_file=args.encoder, decoder_file=args.decoder,
                   kleidiai=args.kleidiai)
    total = (time.perf_counter() - t) * 1000
    return {"total_ms": total, **{f"{k}_ms": v for k, v in m.load_ms.items()}, "max_rss_mb": max_rss_mb()}


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--model", required=True)
    p.add_argument("--real-chat", default=os.path.join(REPO, "docs/eval/real_chat.tsv"))
    p.add_argument("--context", default=os.path.join(REPO, "docs/eval/context.tsv"))
    p.add_argument("--beams", type=int, default=5)
    p.add_argument("--k", type=int, default=5)
    p.add_argument("--chunk", type=int, default=6)
    p.add_argument("--threads", type=int, default=0, help="ORT intra-op threads, 0 = ORT default")
    p.add_argument("--encoder", default=None, help="encoder file (default: from the folder)")
    p.add_argument("--decoder", default=None, help="decoder file (default: from the folder)")
    p.add_argument("--kleidiai", action="store_true", help="keep native ORT's KleidiAI int8 kernels on (default off)")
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
    model = open_model(args.model, threads=args.threads, encoder_file=args.encoder, decoder_file=args.decoder,
                       kleidiai=args.kleidiai)
    args.encoder, args.decoder = model.encoder_file, model.decoder_file
    cmd = [sys.executable, os.path.abspath(__file__), "--load-only", "--model", args.model,
           "--threads", str(args.threads), "--encoder", args.encoder, "--decoder", args.decoder,
           *(["--kleidiai"] if args.kleidiai else [])]
    loads = [json.loads(subprocess.run(cmd, capture_output=True, text=True, check=True).stdout)
             for _ in range(max(1, args.load_runs))]
    load_ms = float(np.median([x["total_ms"] for x in loads]))
    sessions_ms = float(np.median([x["encoder_ms"] + x["decoder_ms"] for x in loads]))

    LiveEngine(model, args.chunk, args.k, args.beams).quick(WARMUP)  # 2. warm-up, not timed
    model.decoder_stats.clear()
    model.encoder_stats[:] = [0, 0.0]

    # 3. typing, one character at a time, with the keyboard's rules
    sentences = [r["sing"] for r in evalmod.read_tsv(args.real_chat, ["sing", "expected"])]
    kinds = ("letter", "space", "punct")
    runs = {k: {"quick": [], "candidates": []} for k in kinds}  # [pass][keystroke] per kind
    runs["punct"] = {"commit": []}
    counts: dict[str, int] = {}
    for _ in range(args.repeat):
        for series in runs.values():
            for lst in series.values():
                lst.append([])
        counts = {"letter": 0, "space": 0, "punct": 0, "space_empty": 0, "punct_empty": 0, "other": 0}
        for s in sentences:
            engine = LiveEngine(model, args.chunk, args.k, args.beams)
            buf = ""
            for ch in s:
                if ch in PUNCT:  # onText(): commitBest(), then the mark as typed
                    if buf and not kt.is_blank(buf):
                        t = time.perf_counter()
                        engine.candidates(buf)  # the ready top-5 (cache hit); commitBest takes [0]
                        runs["punct"]["commit"][-1].append((time.perf_counter() - t) * 1000)
                        counts["punct"] += 1
                    else:
                        counts["punct_empty"] += 1
                    buf = ""
                    continue
                if ch == " " and not buf:  # onSpace(): empty buffer -> literal space
                    counts["space_empty"] += 1
                    continue
                buf += ch
                if kt.is_blank(buf):  # AkkharaIME.predict(): nothing to do
                    counts["other"] += 1
                    continue
                kind = "space" if ch == " " else "letter"
                t = time.perf_counter()
                engine.quick(buf)
                t1 = time.perf_counter()
                engine.candidates(buf)
                t2 = time.perf_counter()
                runs[kind]["quick"][-1].append((t1 - t) * 1000)
                runs[kind]["candidates"][-1].append((t2 - t1) * 1000)
                counts[kind] += 1

    def per_key(series):  # one value per keystroke: median over the passes
        a = np.asarray(series, dtype=np.float64)
        return np.median(a, axis=0).tolist() if a.size else []

    med = {k: {c: per_key(v) for c, v in series.items()} for k, series in runs.items()}
    quick_ms, cand_ms = med["letter"]["quick"], med["letter"]["candidates"]
    steps = {b: {"calls": c, "mean_ms": 1000 * sec / c} for b, (c, sec) in sorted(model.decoder_stats.items())}
    enc_calls, enc_sec = model.encoder_stats
    encoder = {"calls": enc_calls, "mean_ms": 1000 * enc_sec / enc_calls if enc_calls else None}

    # 4. full sentence, fresh engine (empty chunk cache): the eval's greedy pass and beam pass
    full_q_runs, full_c_runs = [], []  # [pass][sentence]
    for _ in range(args.repeat):
        full_q_runs.append([])
        full_c_runs.append([])
        for s in sentences:
            pieces = [x for kind, x in segments(s) if kind == "model"]
            e = LiveEngine(model, args.chunk, args.k, args.beams)
            e2 = LiveEngine(model, args.chunk, args.k, args.beams)
            t = time.perf_counter()
            for x in pieces:
                e.quick(x)
            t1 = time.perf_counter()
            for x in pieces:
                e2.candidates(x)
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
    dev = f"{device_name()}, ORT {ort.__version__} CPU, {threads}, KleidiAI {'on' if args.kleidiai else 'off'}"
    if getattr(model, "byte_tokenizer", False):  # ByT5-Small (eval only, docs/eval/BYT5.md)
        kind = "int8" if ".int8." in args.decoder else "fp32"
        name = f"ByT5-Small KV-cache {kind} {evalmod.sha256(os.path.join(args.model, args.decoder))[:7]} (eval only)"
    else:
        name = pinned_label(args.model, args.encoder, args.decoder)
    label = f"{name}, {args.beams} beams, top-{args.k}, {args.chunk}-word chunks"
    rss_load = float(np.median([x["max_rss_mb"] for x in loads]))
    rss_run = max_rss_mb()

    def pp(xs):
        return f"{pct(xs, 50):.1f} / {pct(xs, 95):.1f}" if xs else "n/a"

    def acc(a, n):
        return f"{a}/{n} ({100.0 * a / n:.0f}%)" if n else "0/0"

    print(f"## Desktop bench: {dev}")
    print()
    print(f"{len(sentences)} sentences; each keystroke = median of {args.repeat} passes; "
          f"load = median of {len(loads)} fresh processes")
    print()
    print("| Measure | Keys | p50 / p95 ms |")
    print("|---|---|---|")
    print(f"| letter key #1 (quick, greedy) | {counts['letter']} | {pp(quick_ms)} |")
    print(f"| letter key top-5 (candidates, beam) | {counts['letter']} | {pp(cand_ms)} |")
    print(f"| space key, text in buffer: #1 | {counts['space']} | {pp(med['space']['quick'])} |")
    print(f"| space key, text in buffer: top-5 | {counts['space']} | {pp(med['space']['candidates'])} |")
    print(f"| space key, empty buffer (literal space, no model call) | {counts['space_empty']} | - |")
    print(f"| mark {''.join(sorted(PUNCT))} commit (ready top-5 #1) | {counts['punct']} | "
          f"{pp(med['punct']['commit'])} |")
    print(f"| mark with empty buffer (no model call) | {counts['punct_empty']} | - |")
    print()
    print("Space and mark times are a best case: in the app top-5 runs only after a 200 ms pause and only")
    print("top-5 results are cached, so a space or mark typed before that pause re-runs greedy.")
    print()
    print("| Measure | p50 / p95 ms |")
    print("|---|---|")
    print(f"| full sentence #1, fresh engine (empty chunk cache) | {pp(full_q)} |")
    print(f"| full sentence top-5, fresh engine (empty chunk cache) | {pp(full_c)} |")
    for b, st in steps.items():
        print(f"| decoder step, batch {b} (mean, {st['calls']} calls) | {st['mean_ms']:.2f} |")
    if encoder["calls"]:
        print(f"| encoder call (mean, {encoder['calls']} calls) | {encoder['mean_ms']:.2f} |")
    print(f"| load (MiniModel: 2 sessions + tokenizer) | {load_ms:.0f} (sessions {sessions_ms:.0f}) |")
    print()
    print(f"RAM peak (max RSS): {rss_load:.0f} MB during the load (fresh process, median; includes the file bytes); "
          f"{rss_run:.0f} MB in this process after typing, full sentences and accuracy")
    print()
    print("BENCHMARKS.md row:")
    print(f"| {time.strftime('%Y-%m-%d')} | {git_head()} | desktop | {dev} | {label} | {pp(quick_ms)} | "
          f"{pp(cand_ms)} | {load_ms:.0f} ms | {size_mb:.1f} | {acc(real['top1'], real['rows'])} / "
          f"{acc(real['top5'], real['rows'])} | {acc(ctx['top1'], ctx['rows'])} | {args.notes} |")

    if args.json:
        summary = {f"{k}_{c}": {"keys": len(v), "p50": pct(v, 50) if v else None,
                                "p95": pct(v, 95) if v else None}
                   for k, series in med.items() for c, v in series.items()}
        doc = {"device": dev, "label": label, "threads": args.threads, "repeat": args.repeat,
               "commit": git_head(), "counts": counts, "summary_ms": summary,
               "per_pass_ms": runs, "full_quick_ms": full_q,
               "full_candidates_ms": full_c, "decoder_steps": steps, "encoder_calls": encoder, "loads": loads,
               "max_rss_mb": {"load": rss_load, "run": rss_run}, "size_mb": size_mb, "real_chat": real,
               "context": ctx}
        os.makedirs(os.path.dirname(os.path.abspath(args.json)), exist_ok=True)
        with open(args.json, "w", encoding="utf-8") as f:
            json.dump(doc, f, ensure_ascii=False, indent=1)
            f.write("\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
