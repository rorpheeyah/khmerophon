---
name: bench
description: Measure Khmerophon typing speed and model accuracy, then log a row in docs/BENCHMARKS.md. Use before and after any change to decoding, the model, or the typing pipeline. Target is "web" (default) or "android".
argument-hint: [web | android]
---

Target: $ARGUMENTS (default `web`).

**web**
1. Note the commit, the model folder, and the playground settings (beam size, chunk size, model A/B).
2. Build the playground and serve it locally. In a headless browser, type each sentence of `docs/eval/real_chat.tsv` one key at a time through the page's input, and record per-key time to #1 and to top-5, plus model load time. Report p50 and p95. Record the browser and machine (CPU model) in the Device column.
3. Run the playground's eval (or `tools/model/eval.py` for the same model and settings): real-chat top-1 / top-5, context top-1.
4. Record the size of the model files the page downloads.

**android** (mobile track)
1. Note the commit and the phone (`adb shell getprop ro.product.model`). No phone connected: say so and stop.
2. Build and install the debug APK; run the in-app benchmark screen (or, before it exists, collect the `quick` / `top5` timings from logcat while typing `docs/eval/real_chat.tsv`). p50 and p95 per key, cold model load time, APK size.
3. Run `tools/model/eval.py` on the model folder the APK uses.

**Both:** append one row to `docs/BENCHMARKS.md`, then show the owner this row next to the baseline row and the previous row of the same platform as a small table with the change in each number. Flag anything that got worse.
