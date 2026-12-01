# Session board

Kept by the coordinator (`/coordinate`). One sub session per lane, each in its own worktree; it commits only on its own branch. Merging into `main` waits for the owner. Items are the owner's numbers from 2026-12-01 (`docs/PLAN.md` W1.1).

| Session | Lane | Items | Port | Status | Next |
|---|---|---|---|---|---|
| `appearance` (local_2c779686-484b-45cb-bbe8-04206253be35) | theme toggle, accent picker, `brand/icons` from khmerophon-resources | #1, #11, #6, #9 (rail foot) | 5174 | merged (8303d87) | - |
| `model-loading` (local_741868c3-2953-4586-8e0f-9a7968289d84) | staged loading state, Playground + Parity as one page, model kept in the worker | #4 | 5175 | merged (80be332, fix 472a4a5) | - |
| `typing-keyboard` (local_fd005d8d-4bb2-4b4c-82ef-10dbabb3892a) | input vs output, virtual keyboard (headless core), shortcut help for Mac / Windows, `docs/KEYBOARD.md` | #2, #3, #5, #10, #9 (typing area) | 5176 | merged (535369e) | - |
| `panel-resize` (local_a7c4bc17-b1fc-4eea-bf30-477179e880b4) | drag-to-resize inspector, min / max width | #7, #9 (inspector) | 5177 | merged (805599f) | - |
| `own-model-plan` (local_8688f509-f8e0-412c-8544-7e5315d63826) | `docs/OWN_MODEL.md`: own model, Hugging Face, credit map | #8 | - | merged (231dfd9) | owner decisions (PLAN "Open decisions") |
| `ux-polish` (local_e818e924-670d-4609-a996-813630e875cb) | polish pass across the merged page (Kalofon components and type, not its layout) + every reviewer note from the W1.1 merges | #9 | 5178 | merged (edad3f2) | - |

## Merge order and risks

Done, all five: `own-model-plan` -> `panel-resize` -> `appearance` -> `typing-keyboard` -> `model-loading` (2026-12-01). No lane branches left to merge.

- Lessons for later lanes: views hide the playground column, so anything opened there (dialogs, popovers) must close or stay inactive outside the Playground view (fixed in 472a4a5); the e2e "views" check covers it.

## Queued

- Owner ideas held back by `ux-polish` (each changes the layout or an owner choice): round / outlined accent swatch on phones; input at the bottom with the output growing upward (chat style); one loading message instead of three; hide the hint lines on phones while the on-screen keyboard shows; on-screen keyboard as wide as the field.
- Licences page (found by `own-model-plan`): neither the site nor the APK ships the Apache `LICENSE` / `NOTICE` text or the ONNX Runtime notices. In PLAN "Open decisions"; web part goes to a `web-ui` lane, APK part to `release`.

## Log

- 2026-12-01: owner's 11-item list split into 5 lanes; all 5 sessions started. W1.1 added to `docs/PLAN.md`.
- 2026-12-01: `panel-resize`, `appearance`, `own-model-plan` done on their branches (each: reviewer PASS; web lanes build clean, e2e 15/15, parity pass). Commits checked on each branch.
- 2026-12-01: owner said merge the three. Merged into `main` (231dfd9, 805599f, 8303d87); conflicts in the `index.html` head script and `e2e.mjs`, both lanes kept. Merged tree: build clean, e2e 16/16, parity PASS, reviewer PASS. PLAN boxes ticked; own-model decisions, licences page and keyboard defaults added to "Open decisions".
- 2026-12-01: `typing-keyboard` done on its branch (260ed02, e2e 19/19, reviewer PASS, per-key speed unchanged). `model-loading` re-measuring after reviewer fixes.
- 2026-12-01: owner said merge typing-keyboard. Merged as 535369e (conflict in `docs/DESIGN.md`, both kept). Merged tree: build clean, e2e 21/21, parity PASS. Reviewer FAIL on two missing `docs/ATTRIBUTION.md` rows (own work: `sing-qwerty.json`, `glyphs.ts`), fixed by the coordinator, recheck PASS. PLAN boxes ticked.
- 2026-12-01: `model-loading` done on its branch (a52f8b1, reviewer PASS after 8 fixes, e2e 16/16, parity unchanged, per-key speed unchanged). Not merged.
- 2026-12-01: owner said merge model-loading. Merged as 80be332 (conflicts in `parity.html`, `e2e.mjs`, `DESIGN.md`, `BENCHMARKS.md`, all lanes kept). Browser check found `?` / mod+K acting in the Parity view (invisible modal), fixed in the merge. Reviewer FAIL on the same kind of bug via Back with the help open; fixed in 472a4a5 with an e2e step that fails without it. Recheck PASS; e2e 23/23, parity PASS. All W1.1 lanes merged; #9 polish pass and the licences page are next in Queued.
- 2026-12-01: owner said start the #9 polish pass; `ux-polish` started from main a27e99a.
- 2026-12-01: `ux-polish` done on its branch: 8 visual fixes + every queued reviewer note; 5 layout / owner-choice suggestions held back for the owner. Before / after crops in its worktree `web/out/polish/compare/`. Not merged.
- 2026-12-01: owner said merge it. `ux-polish` merged as edad3f2 (no conflicts; tree identical to the reviewed branch tip). Merged tree: build clean, contrast, e2e 23/23, parity PASS. W1.1 complete. Owner asked to push for deploy.
