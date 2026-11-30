# Benchmarks

One row per `/bench` run. p50 / p95 in milliseconds per key. Platform is `web`, `desktop` (Python) or `android`.

| Date | Commit | Platform | Device | Model + settings | #1 p50/p95 | Top-5 p50/p95 | Load | Size MB | Real chat top-1 / top-5 | Context top-1 | Notes |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 2026-11-30 | 174aa54 | desktop | Apple M3, ORT 1.32.0 CPU, default threads | original int8 @0670120, 5 beams, top-5, 6-word chunks | 3.1 / 5.7 | 10.8 / 20.9 | 69 ms | 18.5 | 3/3 (100%) / 3/3 (100%) | 1/1 (100%) | provisional: 3 example sentences |
| 2026-11-30 | 174aa54 | desktop | Apple M3, ORT 1.32.0 CPU, 1 thread | original int8 @0670120, 5 beams, top-5, 6-word chunks | 3.4 / 7.8 | 14.2 / 35.2 | 68 ms | 18.5 | 3/3 (100%) / 3/3 (100%) | 1/1 (100%) | provisional: 3 example sentences |
| 2026-11-30 | cf27bb4 | desktop | Apple M3, ORT 1.32.0 CPU, default threads | original int8 @0670120, 5 beams, top-5, 6-word chunks | 3.5 / 5.4 | 11.9 / 21.9 | 65 ms | 18.5 | 3/3 (100%) / 3/3 (100%) | 1/1 (100%) | provisional: 3 example sentences; letter keys only (28 keys, spaces reported apart) |
| 2026-11-30 | cf27bb4 | desktop | Apple M3, ORT 1.32.0 CPU, 1 thread | original int8 @0670120, 5 beams, top-5, 6-word chunks | 3.9 / 7.5 | 15.6 / 38.9 | 65 ms | 18.5 | 3/3 (100%) / 3/3 (100%) | 1/1 (100%) | provisional: 3 example sentences; letter keys only (28 keys, spaces reported apart) |
| 2026-11-30 | e9b8c63 | web | Apple M4, headless Chromium (Playwright 1.64.0), onnxruntime-web 1.31.1 wasm, 1 thread | original int8 @0670120, 5 beams, top-5, 6-word chunks | 19.3 / 39.3 | 86.9 / 168.7 | 598 ms | 18.5 | 3/3 (100%) / 3/3 (100%) | 1/1 (100%) | provisional: 3 example sentences; letter keys only (28), bench.py method; through the UI worker at 120 ms/key: #1 34.1 / 49.6, top-5 after pause 178.1 / 196.3; page also downloads the 14.8 MB ORT wasm |
