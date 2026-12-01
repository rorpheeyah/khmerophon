# Session board

Kept by the coordinator (`/coordinate`). One sub session per lane, each in its own worktree; it commits only on its own branch. Merging into `main` waits for the owner. Items are the owner's numbers from 2026-12-01 (`docs/PLAN.md` W1.1).

| Session | Lane | Items | Port | Status | Next |
|---|---|---|---|---|---|
| `appearance` (local_2c779686-484b-45cb-bbe8-04206253be35) | theme toggle, accent picker, `brand/icons` from khmerophon-resources | #1, #11, #6, #9 (rail foot) | 5174 | merged (8303d87) | - |
| `model-loading` (local_741868c3-2953-4586-8e0f-9a7968289d84) | staged loading state, Playground + Parity as one page, model kept in the worker | #4 | 5175 | running: re-measuring after reviewer fixes, not committed | commit, then merge when the owner says |
| `typing-keyboard` (local_fd005d8d-4bb2-4b4c-82ef-10dbabb3892a) | input vs output, virtual keyboard (headless core), shortcut help for Mac / Windows, `docs/KEYBOARD.md` | #2, #3, #5, #10, #9 (typing area) | 5176 | done (unmerged): `claude/typing-keyboard-5f46fe` 260ed02, 23 files, e2e 19/19 | merge when the owner says |
| `panel-resize` (local_a7c4bc17-b1fc-4eea-bf30-477179e880b4) | drag-to-resize inspector, min / max width | #7, #9 (inspector) | 5177 | merged (805599f) | - |
| `own-model-plan` (local_8688f509-f8e0-412c-8544-7e5315d63826) | `docs/OWN_MODEL.md`: own model, Hugging Face, credit map | #8 | - | merged (231dfd9) | owner decisions (PLAN "Open decisions") |

## Merge order and risks

Done: `own-model-plan` -> `panel-resize` -> `appearance` (2026-12-01). Next: `typing-keyboard` -> `model-loading`.

- `web/index.html`, `web/src/style.css`, `web/scripts/e2e.mjs`: both remaining lanes edit them, and both branches start before the three merges. Expect conflicts in the `<head>` script, the workspace markup and the e2e check list.
- `web/parity.html`: `model-loading` turns it into a redirect; `appearance` (now in `main`) changed its head script. Keep the theme / accent head script in the one page.
- `docs/BENCHMARKS.md`: `model-loading` and `typing-keyboard` both append rows. Keep both.
- `docs/DESIGN.md`: both remaining lanes edit it.

## Queued

- UX polish pass across the merged page (#9): Kalofon components and type applied everywhere, not its layout. Starts after the web lanes merge. Also take the reviewer notes: unused `monitor` icon still in `icons.ts` and `docs/ATTRIBUTION.md`; `contrast.mjs` not in `npm` scripts or CI; `docs/OWN_MODEL.md:58` line reference now 190; `docs/DESIGN.md:180` still says "brand icon" for the phone top bar; `appearance.css:1` section reference (accent picker is §6); no browser test reads theme and accent before first paint on `index.html`.
- Licences page (found by `own-model-plan`): neither the site nor the APK ships the Apache `LICENSE` / `NOTICE` text or the ONNX Runtime notices. In PLAN "Open decisions"; web part goes to a `web-ui` lane, APK part to `release`.

## Log

- 2026-12-01: owner's 11-item list split into 5 lanes; all 5 sessions started. W1.1 added to `docs/PLAN.md`.
- 2026-12-01: `panel-resize`, `appearance`, `own-model-plan` done on their branches (each: reviewer PASS; web lanes build clean, e2e 15/15, parity pass). Commits checked on each branch.
- 2026-12-01: owner said merge the three. Merged into `main` (231dfd9, 805599f, 8303d87); conflicts in the `index.html` head script and `e2e.mjs`, both lanes kept. Merged tree: build clean, e2e 16/16, parity PASS, reviewer PASS. PLAN boxes ticked; own-model decisions, licences page and keyboard defaults added to "Open decisions".
- 2026-12-01: `typing-keyboard` done on its branch (260ed02, e2e 19/19, reviewer PASS, per-key speed unchanged). `model-loading` re-measuring after reviewer fixes.
