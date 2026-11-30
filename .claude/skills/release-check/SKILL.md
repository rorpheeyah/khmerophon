---
name: release-check
description: Check that Khmerophon is ready for a Google Play upload (internal, closed, or production track). Use before every Play upload.
---

Use the `release` agent to gather facts and the `reviewer` agent to judge them. Check, with evidence:

1. Merged release manifest has no INTERNET permission; no analytics or network libraries in the dependency tree.
2. Package ID, app name and icons are the Khmerophon ones; no "Akkhara" in user-facing strings.
3. Version code increased; release AAB built and signed with the upload key from outside the repo.
4. Target API level meets Google Play's current requirement (cite the official page checked today).
5. Privacy policy URL works and matches the code; Data safety answers match the code.
6. Store listing assets present: 512 icon, 1024x500 feature graphic, phone screenshots, English and Khmer text.
7. `docs/ATTRIBUTION.md`, `LICENSE`, `NOTICE` and the in-app About credits are in place.
8. Latest `docs/BENCHMARKS.md` row meets the phase 1 targets.

Report a pass / todo table and the track it is ready for.
