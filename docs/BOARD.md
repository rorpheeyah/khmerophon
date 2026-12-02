# Session board

Kept by the coordinator (`/coordinate`). One sub session per lane, each in its own worktree; it commits only on its own branch. Merging into `main` waits for the owner.

## Round 3 (owner, 2026-12-02): keyboard first, model, security

| Session | Lane | Items | Files owned | Port | Status | Next |
|---|---|---|---|---|---|---|
| `keyboard-layouts` (local_60d957e4-2a9c-4395-a78e-d9a2440620eb) | ខ្មែរ NiDA + English layouts, switch, symbols, long-press, emoji, media-panel slot | W1.2 | `web/src/keyboard/**`, `web/src/ui/onscreen.ts`, `typing.ts`, `docs/KEYBOARD.md` | 5174 | merged (fc36609, 98bd2fc, 49712cb) | done; queued notes below |
| `model-kv` (local_2d539082-f88e-4233-bbfe-ea6c7173d92d) | KV-cache export (safetensors only, SHA256SUMS), `docs/model-io.md`, parity gate, desktop numbers. Part 2 (playground) moved to the new engine | W2 export | `tools/model/**`, `docs/model-io.md` | 5175 | merged (978735f), archived by the owner | done. Parked `claude/model-kv-11fbae-part2-wip` (old-engine web work, unreviewed) deleted by the session (M5), restorable from 481ada5 via reflog |
| `security` (local_e615ea41-6fb5-4c88-9828-917f614e1b2e) | Security-by-Default policy draft + gap audit, no code | S0 | `docs/SECURITY.md` | - | merged (5396dd6), waiting on owner | S1-S5 in PLAN; rules 8-10 wait for approval |
| `engine-build` (local_3e04c1a9-414e-40e9-8349-a23c6fce4127) | E2: new engine (own code, clean room per `docs/ENGINE.md` §7), KV decoder, model hash + size check, A/B view | E2 | new engine folder, A/B view files, `web/src/ui/panel.ts`, `fill-model.mjs`, `parity.mjs`, `web/parity/**`; glue light | 5179 | merged (537963b); done (unmerged) | 76f2871 + 47caaae + 69eb1fb (owner E2-1: no top-5 pause for new + KV), 93ada29 (cache race, k cap, load-check tests), main merged in; reviewer PASS; in-lane only. Was: golden 384/384 (original), top-1 116/117 (KV); KV #1 p50/p95 11.0/17.0 ms, top-5 16.7/29.4 ms; hash check 8.9 ms every load; e2e 33/33; reviewer PASS incl. clean room. Overlap with main: `web/scripts/e2e.mjs` only |
| `engine-spec` (local_244f758f-1b53-44b2-9c69-837de53b6e68) | `docs/ENGINE.md` behaviour contract + golden fixture from today's engine; no engine code | E1 | `docs/ENGINE.md`, golden fixture + generator | 5177 | merged (5653a7f, 85cfc7c, 36a0e32, 4c1d9e3) | done; queued notes below |
| `licences-page` (local_7663bed5-f023-450c-96a2-189333af256a) | Licences view: repo `LICENSE` / `NOTICE`, ONNX Runtime notices from the release, fonts, icons; CI check | open decision (licences) | new view files, `web/public/licences/**`, `web/scripts/licences.mjs` | 5176 | merged (19dff70) | done; L1, L2 open in PLAN |

## Round 2 (W1.1, 2026-12-01): all merged

| Session | Lane | Items | Port | Status | Next |
|---|---|---|---|---|---|
| `appearance` (local_2c779686-484b-45cb-bbe8-04206253be35) | theme toggle, accent picker, `brand/icons` from khmerophon-resources | #1, #11, #6, #9 (rail foot) | 5174 | merged (8303d87) | - |
| `model-loading` (local_741868c3-2953-4586-8e0f-9a7968289d84) | staged loading state, Playground + Parity as one page, model kept in the worker | #4 | 5175 | merged (80be332, fix 472a4a5) | - |
| `typing-keyboard` (local_fd005d8d-4bb2-4b4c-82ef-10dbabb3892a) | input vs output, virtual keyboard (headless core), shortcut help for Mac / Windows, `docs/KEYBOARD.md` | #2, #3, #5, #10, #9 (typing area) | 5176 | merged (535369e) | - |
| `panel-resize` (local_a7c4bc17-b1fc-4eea-bf30-477179e880b4) | drag-to-resize inspector, min / max width | #7, #9 (inspector) | 5177 | merged (805599f) | - |
| `own-model-plan` (local_8688f509-f8e0-412c-8544-7e5315d63826) | `docs/OWN_MODEL.md`: own model, Hugging Face, credit map | #8 | - | merged (231dfd9) | owner decisions (PLAN "Open decisions") |
| `ux-polish` (local_e818e924-670d-4609-a996-813630e875cb) | polish pass across the merged page (Kalofon components and type, not its layout) + every reviewer note from the W1.1 merges | #9 | 5178 | merged (edad3f2) | - |

## Merge order and risks

Round 3 merge order: `security` (1 file) -> `engine-spec` (4 files) -> `model-kv` (14, no `web/`) -> `licences-page` (19) -> `keyboard-layouts` (31). Overlaps checked 2026-12-02: only `docs/ATTRIBUTION.md`, `docs/DESIGN.md`, `docs/BENCHMARKS.md`, `web/scripts/e2e.mjs`.

- After `keyboard-layouts` merges on top of `licences-page`, the licences check must list the keyboard's new shipped data (Unicode emoji data, Unicode License v3): add its row on the Licences view in the merge.
- `licences-page` asks for `LICENSE` / `NOTICE` in the Pages workflow's path triggers (PLAN L2): not done at the merge, waits for the owner's answer.
- Next merge (owner's word): `engine-spec` 5db15b3 + its ref fix, `keyboard-layouts` bfc14ea, d343a19 + the views fix. Both branches merge `main` in first, so these are small.

- `licences-page` also touches `router.ts`, `shell.ts`, `app.ts`, `sw.js`, `e2e.mjs`, `pages.yml` lightly (as `model-kv` does for its A/B view): a new view each; keep both.
- `model-kv` Part 2 cancelled (owner, "Yes, new engine"): the KV decoder and the A/B view are written once, in the new engine (E2).
- E2 will own `web/src/engine/**` and `web/src/ui/panel.ts`; start it only after `keyboard-layouts` and `licences-page` have merged or with their files marked off. E2 must not open `claude/model-kv-11fbae-part2-wip` (derived from the old port).

- Shared light-touch files between `keyboard-layouts` and `model-kv`: `web/scripts/e2e.mjs` (both add steps), `web/src/ui/app.ts`, `web/src/main.ts`, `docs/BENCHMARKS.md`, `docs/ATTRIBUTION.md`, `docs/DESIGN.md`. Expect small conflicts; keep both lanes' steps and rows.
- `model-kv` may need a hook in `typing.ts` (keyboard lane's file): it asks the coordinator instead of editing.

Round 2, done, all five: `own-model-plan` -> `panel-resize` -> `appearance` -> `typing-keyboard` -> `model-loading` (2026-12-01). No lane branches left to merge.

- Lessons for later lanes: views hide the playground column, so anything opened there (dialogs, popovers) must close or stay inactive outside the Playground view (fixed in 472a4a5); the e2e "views" check covers it.

## Queued

- Owner ideas held back by `ux-polish` (each changes the layout or an owner choice): round / outlined accent swatch on phones; input at the bottom with the output growing upward (chat style); one loading message instead of three; hide the hint lines on phones while the on-screen keyboard shows; on-screen keyboard as wide as the field.
- Licences page (found by `own-model-plan`): neither the site nor the APK ships the Apache `LICENSE` / `NOTICE` text or the ONNX Runtime notices. In PLAN "Open decisions"; web part goes to a `web-ui` lane, APK part to `release`.
- Word suggestions in ខ្មែរ and English modes: after the owner picks licensed word lists; uses the hook `keyboard-layouts` leaves.
- Security fixes: become lanes after the owner approves `docs/SECURITY.md`.
- Next touch of `engine-spec` (`docs/ENGINE.md`, from the 49712cb review): I-11 cites `typing.ts:404-408`, the Alt + ← → handler is now at `:412-419`; §1.2 needs a "page hidden" row (E2 designs it); C-4 last column still says commit only; §8 row 4 write "PLAN E-4" (clashes with rule E-4).
- Next touch of `engine-spec`, also: a golden fixture case for k = 1 with an abbreviation (`nh aba`), generated from today's engine.
- E3 brief (from the 537963b review): glue that still imports the five derived files: `bench.ts`, `evalrun.ts`, `fake.ts`, `index.ts`, `session.ts`, `protocol.ts:4`, `web/src/parity.ts:19-21`, `ui/composer.ts:23-24`, `engine2-worker.ts:14,49` (type `LiveEngine` + cast), old `worker.ts`; plus the `'old'` defaults (`client.ts`, `vite.config.ts`, `panel.ts`, `ab.ts` side A, `licences.json` worker entry, `engine-golden.mjs` / `parity.mjs` defaults, e2e engine-switch step). Also G4's origin check for `parity.ts:99-103`.
- E2-3 brief: a `KHMEROPHON_KV=1` build fails `licences.mjs` until a KV Licences entry exists.
- Next touch of `keyboard-layouts`: e2e case for Linux AltGr (`modifierAltGraph` without Ctrl) on Alt + → and Alt + 1; K8 below decides the off-Mac scope of K7.
- Stickers / GIF providers: after the owner decides offline packs vs online (PLAN "Open decisions").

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
- 2026-12-02: owner decided Security-by-Default, no upstream Android source in the mobile app, keyboard with ខ្មែរ + English + symbols + emoji (stickers / GIFs later), keyboard first. Started `keyboard-layouts`, `model-kv` (W2) and `security` (draft only, waits for the owner) from `main` fec0051. W1.2 and S0 added to `docs/PLAN.md`; new open decisions recorded there.
- 2026-12-02: owner answered: GIF online opt-in later (offline packs first); web engine rewritten as our own code ("same or mirror but better"); licences page now; KleidiAI off, keyboard defaults, parity auto-run and session-only emoji recents accepted. Started `licences-page`. Sent the GIF / recents decisions to `keyboard-layouts` and `security`, KleidiAI and "hold after Part 1" to `model-kv`.
- 2026-12-02: `security` draft done on its branch (2 commits, `docs/SECURITY.md` only, 240 lines): 15 gaps (11 S, 2 M open, G15 licences in progress, G11 accepted), 4 owner questions. Waiting on the owner.
- 2026-12-02: owner said "Yes, new engine": `model-kv` ends after Part 1 (no edits under `web/`); started `engine-spec` (E1). E2 (build, fresh lane) waits for the owner's review of the spec and for `model-kv`'s `docs/model-io.md`.
- 2026-12-02: all five round-3 lanes done on their branches; each diff checked against its lane (no stray files). `model-kv` had started Part 2 before the hold arrived and parked it on `claude/model-kv-11fbae-part2-wip`. `licences-page` took the ONNX Runtime texts from the official PyPI 1.31.1 package because `github.com/microsoft/onnxruntime` returns 404 (coordinator confirmed with `gh api`, 2026-12-02). Owner decisions collected in `docs/PLAN.md`. Nothing merged.
- 2026-12-02: owner said "Merge all five". Merged in order security 5396dd6, engine-spec 5653a7f, model-kv 978735f, licences-page 19dff70, keyboard-layouts fc36609 (coordinator docs first: 9a2abcf). Conflicts: `docs/ATTRIBUTION.md` (twice) and `docs/BENCHMARKS.md`, all rows kept. Merge fix: Unicode emoji data on the Licences view (the licences check failed without it). After each merge the checks for what it touched; merged tree: build clean, licences check, contrast, e2e 30/30, parity, golden 384/384, Python eval 0 wrong. Merged-tree reviewer PASS, no must-fix; should-fix: long press held across a view change types a letter in the hidden Playground (sent to `keyboard-layouts`), stale `ENGINE.md` refs (sent to `engine-spec`), Unicode licence copy now linked to its source (`from.repo`, drift caught), stale `views.css` comment fixed. PLAN ticked: W1.2 x4, W2 export + parity, S0 draft, E1. Owner had answered E-1..E-6 and K1-K5 in the lane sessions; recorded. Not pushed.
- 2026-12-02: `keyboard-layouts` fixed the held-key-across-views gap (f01a50e) and `engine-spec` the stale refs (6b22280), each after merging main into its branch; both checked, not merged. `model-kv` deleted `claude/model-kv-11fbae-part2-wip` (481ada5, never pushed).
- 2026-12-02: owner said "Merge both". Merged engine-spec follow-up 85cfc7c and keyboard follow-up 98bd2fc (no conflicts; board commit b31c966 first). Merged tree: build clean, licences, contrast, e2e 30/30 same-origin, parity, golden 384/384. Reviewer PASS (held-key fix proven: e2e 29/30 with it reverted). Should-fix sent to the lanes: `ENGINE.md` line refs into `typing.ts` and §8 wording (`engine-spec`); AltGraph guard, docs of the Mac key changes, hardware note (`keyboard-layouts`). New owner decision K7 (Mac Option keys in Sing Khmer). Not pushed.
- 2026-12-02: review notes done on the branches: `engine-spec` 44a09fe (docs only), `keyboard-layouts` db1d480 (AltGr guard + docs). Not merged. Owner archived `model-kv`.
- 2026-12-02: owner decided K7 "Type nothing" (Option+1…5 in Sing Khmer); sent to `keyboard-layouts`.
- 2026-12-02: owner said "Yes, start E2" in the `engine-spec` session (checked in its transcript). The app only starts sessions on the owner's words in the coordinator session, so E2 (`engine-build`, port 5179, clean room per `docs/ENGINE.md` §7) is a card waiting for the owner's click. Verified KV model copied to `models/akkhara-mini-kv/onnx` in the main checkout (5/5 match `tools/model/kv.SHA256SUMS`; git-ignored). E-4 "also when hidden": built as a switch, ON by default, owner's answer pending.
- 2026-12-02: `engine-spec` merged 44a09fe into main itself as 36a0e32 (owner, in that session: "merge 44a09fe"); docs only (`docs/ENGINE.md`, 14 lines), checked by the coordinator; coordinator's uncommitted BOARD / PLAN edits untouched. Not pushed.
- 2026-12-02: owner started E2 from the card (`engine-build`). Owner answered E-4 "Yes, clear when hidden"; sent to `engine-build`, and to `engine-spec` for one line in `docs/ENGINE.md` §8 (branch only, coordinator merges).
- Merge risk: `engine-build` and `keyboard-layouts` both touch `web/scripts/e2e.mjs`, `web/src/main.ts`, `web/src/ui/app.ts` lightly; `engine-build` must not touch `typing.ts`.
- 2026-12-02: `keyboard-layouts` K7 done (0574f59); `engine-spec` adf4cab (E-4 record). Both checked, not merged. `engine-build` has 3 commits on `claude/serene-sammet-c80b0d`, still working.
- 2026-12-02: owner said "Merge both". Merged engine-spec adf4cab as 4c1d9e3 and keyboard db1d480 + 0574f59 as 49712cb (no conflicts; board commit 214d081 first). Merged tree: build clean, licences, contrast, e2e 30/30 same-origin, parity, golden 384/384, typecheck. Reviewer PASS, no must-fix; small notes queued for the two lanes; K8 added to PLAN. Not pushed.
- 2026-12-02: `engine-build` (E2) done on its branch; diff checked: no excluded file, no file of another lane. Note for E3: the new worker imports the glue (`bench`, `evalrun`, `fake`, `session`, `settings`, `protocol`, `ort`) and a type from `engine/live.ts`; the glue still imports the old derived files, and `session.ts` / `composer.ts` are credited ports that the spec kept as glue. E2-1..E2-4 added to PLAN.
- 2026-12-02: owner said "Merge E2". Merged as 537963b (no conflicts; board commit first). Merged tree: build, licences, contrast, e2e 33/33 same-origin, parity old + new, golden old 384/384, new + original 384/384, new + KV top-1 116/117. Reviewer PASS, independent clean-room comparison: every engine2 file clean. Should-fix sent to `engine-build`: cache refilled after a commit during a long quick() (S-6 race), k = 1 returns 2 with an abbreviation, 2 load-check tests. PLAN ticked: W2 items 3 and 4, E2 (W2 Accept open until M3). Not pushed.
- 2026-12-02: owner: push waits for the E2 edge-bug fixes ("Wait for fixes"). Plan: fixes done -> owner's merge word -> merge + checks -> push.
- 2026-12-02: `engine-build` fixes done on its branch (93ada29) plus the owner's E2-1 change (76f2871, 47caaae, 69eb1fb); diff checked: 9 files, all in its lane, no excluded file, main unchanged since. Waiting for the owner's merge word, then push.
