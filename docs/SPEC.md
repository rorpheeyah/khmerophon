# Build spec (agreed)

- **Goal:** Fork Akkhara into **Khmerophon**, a fast, rebranded Sing Khmer → ខ្មែរ keyboard published on Google Play, built by a Claude Code agent team.
- **Users:** Khmer speakers on Android who chat in Sing Khmer; public Play Store release.
- **Must have (in order):**
  1. Faster typing: KV-cache decoder, top-5 without the 200 ms wait, context across chunks for long sentences, benchmark screen.
  2. Word suggestions in the ខ្មែរ and English modes (offline word lists).
  3. Web UI running the same model in the browser (ONNX Runtime Web), no server.
  4. New name, logo, package ID (done: name Khmerophon, logo concept 20 + mark 10, icon set generated).
  5. Play Store readiness: signed AAB, privacy policy, Data safety, store listing.
  6. This Claude Code kit.
- **Out of scope (v1):** iOS, retraining the model, swipe typing, any online feature. Learning the user's words moves to v1.1.
- **Constraints:** zero internet permission; keep Apache-2.0 LICENSE/NOTICE and credit Ing Muyleang; keep the CC BY-SA dictionary attribution; Android 8.0+ (minSdk 26); Kotlin; existing model weights only.
- **Assumptions (confirm or change):**
  - Package ID `io.github.rorpheeyah.khmerophon`.
  - Speed targets on a mid-range phone: #1 suggestion ≤ 30 ms and top-5 ≤ 100 ms per key, measured p95.
  - Hard fork, no upstream tracking.
  - Keys stay on Canvas; settings and onboarding move to Compose.
  - Final brand colour still open (icons are regenerated with one command).
