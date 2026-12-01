# Session board

Kept by the coordinator (`/coordinate`). One sub session per lane, each in its own worktree; it commits only on its own branch. Merging into `main` waits for the owner. Items are the owner's numbers from 2026-12-01 (`docs/PLAN.md` W1.1).

| Session | Lane | Items | Port | Status | Next |
|---|---|---|---|---|---|
| `appearance` (local_2c779686-484b-45cb-bbe8-04206253be35) | theme toggle, accent picker, `brand/icons` from khmerophon-resources | #1, #11, #6, #9 (rail foot) | 5174 | merged (8303d87) | - |
| `model-loading` (local_741868c3-2953-4586-8e0f-9a7968289d84) | staged loading state, Playground + Parity as one page, model kept in the worker | #4 | 5175 | done (unmerged): `claude/model-loading-df276f` a52f8b1, 26 files, e2e 16/16; Parity switch 10.8 s -> 0.1 s | merge when the owner says |
| `typing-keyboard` (local_fd005d8d-4bb2-4b4c-82ef-10dbabb3892a) | input vs output, virtual keyboard (headless core), shortcut help for Mac / Windows, `docs/KEYBOARD.md` | #2, #3, #5, #10, #9 (typing area) | 5176 | merged (535369e) | - |
| `panel-resize` (local_a7c4bc17-b1fc-4eea-bf30-477179e880b4) | drag-to-resize inspector, min / max width | #7, #9 (inspector) | 5177 | merged (805599f) | - |
| `own-model-plan` (local_8688f509-f8e0-412c-8544-7e5315d63826) | `docs/OWN_MODEL.md`: own model, Hugging Face, credit map | #8 | - | merged (231dfd9) | owner decisions (PLAN "Open decisions") |

## Merge order and risks

Done: `own-model-plan` -> `panel-resize` -> `appearance` -> `typing-keyboard` (2026-12-01). Next: `model-loading`.

- `model-loading` starts from 3b5730f, before all four merges. Its lane notes: one link in `web/index.html`, a few lines in `docs/DESIGN.md`, `web/README.md`, `web/package.json`; nothing in `style.css`. `web/scripts/e2e.mjs` and `parity.mjs` changed on both sides: expect conflicts there. Its benchmark after row says "W1.1 (this commit)": put a52f8b1 there when merging.
- `web/parity.html`: `model-loading` turns it into a redirect; `appearance` (now in `main`) changed its head script. Keep the theme / accent head script in the one page.
- `docs/BENCHMARKS.md`: `model-loading` appends rows after the typing rows. Keep all.
- `docs/DESIGN.md`: edited by every lane; check the sketch and §5 / §6 after merging.

## Queued

- UX polish pass across the merged page (#9): Kalofon components and type applied everywhere, not its layout. Starts after the web lanes merge. Also take the reviewer notes: unused `monitor` icon still in `icons.ts` and `docs/ATTRIBUTION.md`; `contrast.mjs` not in `npm` scripts or CI; `docs/OWN_MODEL.md:58` line reference now 190; `docs/DESIGN.md:180` still says "brand icon" for the phone top bar; `appearance.css:1` section reference (accent picker is §6); no browser test reads theme and accent before first paint on `index.html`. From the typing merge review: mod+/ matched on `e.code` (`shortcuts.ts:156`) blocks zoom-out (Ctrl/⌘ + "-") on German, Spanish and Nordic layouts, same pattern for `KeyK` (`onscreen.ts:63`) on Dvorak; `[` still collapses the rail behind the open help dialog (`shell.ts:50-55`); full-page phone screenshots in e2e show the mouse layout, use viewport shots; `docs/DESIGN.md:110,117,297` still say TEXT / Text box.
- Licences page (found by `own-model-plan`): neither the site nor the APK ships the Apache `LICENSE` / `NOTICE` text or the ONNX Runtime notices. In PLAN "Open decisions"; web part goes to a `web-ui` lane, APK part to `release`.

## Log

- 2026-12-01: owner's 11-item list split into 5 lanes; all 5 sessions started. W1.1 added to `docs/PLAN.md`.
- 2026-12-01: `panel-resize`, `appearance`, `own-model-plan` done on their branches (each: reviewer PASS; web lanes build clean, e2e 15/15, parity pass). Commits checked on each branch.
- 2026-12-01: owner said merge the three. Merged into `main` (231dfd9, 805599f, 8303d87); conflicts in the `index.html` head script and `e2e.mjs`, both lanes kept. Merged tree: build clean, e2e 16/16, parity PASS, reviewer PASS. PLAN boxes ticked; own-model decisions, licences page and keyboard defaults added to "Open decisions".
- 2026-12-01: `typing-keyboard` done on its branch (260ed02, e2e 19/19, reviewer PASS, per-key speed unchanged). `model-loading` re-measuring after reviewer fixes.
- 2026-12-01: owner said merge typing-keyboard. Merged as 535369e (conflict in `docs/DESIGN.md`, both kept). Merged tree: build clean, e2e 21/21, parity PASS. Reviewer FAIL on two missing `docs/ATTRIBUTION.md` rows (own work: `sing-qwerty.json`, `glyphs.ts`), fixed by the coordinator, recheck PASS. PLAN boxes ticked.
- 2026-12-01: `model-loading` done on its branch (a52f8b1, reviewer PASS after 8 fixes, e2e 16/16, parity unchanged, per-key speed unchanged). Not merged.
