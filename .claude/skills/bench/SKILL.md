---
name: bench
description: Measure Khmerophon typing speed on the reference phone and model accuracy on the eval set, then log a row in docs/BENCHMARKS.md. Use before and after any change to decoding, the model, or the typing pipeline.
---

1. Note the current commit and the reference phone model (`adb shell getprop ro.product.model`). If no phone is connected, say so and run only the desktop parts.
2. Build and install the debug APK. Run the in-app benchmark screen (or, before it exists, type the fixed sentences in `docs/eval/real_chat.tsv` through the debug hook and collect the `quick` / `top5` timings from logcat). Collect p50 and p95 for #1 and top-5 per key, and cold model load time.
3. Run `python3 tools/model/eval.py` on the model folder the APK uses: real-chat top-1 / top-5, context top-1.
4. Record the APK size.
5. Append one row to `docs/BENCHMARKS.md`. Then show the owner this row next to the baseline row and the previous row as a small table, with the change in each number. Flag anything that got worse.
