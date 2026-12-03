# Build spec (agreed)

- **Goal:** Fork Akkhara into **Khmerophon**, a fast, rebranded Sing Khmer → ខ្មែរ keyboard published on Google Play, built by a Claude Code agent team.
- **Users:** Khmer speakers on Android who chat in Sing Khmer; public Play Store release.
- **Order: web first.** The owner tests and experiments in the browser, then decides the mobile scope.
- **Must have, web track:**
  1. Web playground running the model in the browser (ONNX Runtime Web), no server, on GitHub Pages.
  2. Faster model (KV cache) with an A/B view against the original.
  3. Experiments (chunking, beam size) with results the owner can decide from.
- **Must have, mobile track (after the decision point):** rebrand Android; port the speed wins; word suggestions in ខ្មែរ and English modes; Play Store release.
- **Done:** name Khmerophon; logo concept 20 + mark 10; icon set in `brand/icons/`; this Claude Code kit.
- **Out of scope (v1):** iOS, retraining the model, swipe typing, any online feature. Learning the user's words moves to v1.1.
- **Constraints:** nothing typed leaves the device or the browser tab; the Android app has no internet permission; keep Apache-2.0 LICENSE/NOTICE and credit Ing Muyleang; keep the CC BY-SA dictionary attribution; Android 8.0+ (minSdk 26); Kotlin; existing model weights only.
- **Assumptions (confirm or change):**
  - Package ID `io.github.rorpheeyah.khmerophon` (decided at the decision point).
  - Website at `rorpheeyah.github.io/khmerophon` (the landing page); the web playground at `rorpheeyah.github.io/khmerophon/playground/` (owner 2026-12-03).
  - Speed targets on a mid-range phone: #1 suggestion ≤ 30 ms and top-5 ≤ 100 ms per key, measured p95.
  - Hard fork, no upstream tracking.
  - Keys stay on Canvas; settings and onboarding move to Compose.
  - Final brand colour still open (icons are regenerated with one command).
