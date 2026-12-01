# Session board

Kept by the coordinator (`/coordinate`). One sub session per lane, each in its own worktree; it commits only on its own branch. Merging into `main` waits for the owner. Items are the owner's numbers from 2026-12-01 (`docs/PLAN.md` W1.1).

| Session | Lane | Items | Port | Status | Next |
|---|---|---|---|---|---|
| `appearance` (local_2c779686-484b-45cb-bbe8-04206253be35) | theme toggle, accent picker, `brand/icons` from khmerophon-resources | #1, #11, #6, #9 (rail foot) | 5174 | running | build, review, commit on its branch |
| `model-loading` (local_741868c3-2953-4586-8e0f-9a7968289d84) | staged loading state, Playground + Parity as one page, model kept in the worker | #4 | 5175 | running | measure before, then build |
| `typing-keyboard` (local_fd005d8d-4bb2-4b4c-82ef-10dbabb3892a) | input vs output, virtual keyboard (headless core), shortcut help for Mac / Windows, `docs/KEYBOARD.md` | #2, #3, #5, #10, #9 (typing area) | 5176 | running | build, bench, review |
| `panel-resize` (local_a7c4bc17-b1fc-4eea-bf30-477179e880b4) | drag-to-resize inspector, min / max width | #7, #9 (inspector) | 5177 | running | build, review |
| `own-model-plan` (local_8688f509-f8e0-412c-8544-7e5315d63826) | `docs/OWN_MODEL.md`: own model, Hugging Face, credit map | #8 | - | running | write plan, review |

## Merge order and risks

Planned order (smallest diff first): `own-model-plan` -> `panel-resize` -> `appearance` -> `typing-keyboard` -> `model-loading`.

- `web/index.html` and `web/src/style.css`: all four web lanes edit them (each its own region, new CSS in new files where possible). Expect small conflicts.
- `web/parity.html`: `appearance` edits its head and rail; `model-loading` turns it into a redirect. Port the theme / accent head script into the one page when merging.
- `docs/BENCHMARKS.md`: `model-loading` and `typing-keyboard` both append rows. Keep both.
- `docs/DESIGN.md`: three lanes edit different sections.

## Queued

- UX polish pass across the merged page (#9): Kalofon components and type applied everywhere, not its layout. Starts after the web lanes merge.

## Log

- 2026-12-01: owner's 11-item list split into 5 lanes; all 5 sessions started. W1.1 added to `docs/PLAN.md`.
