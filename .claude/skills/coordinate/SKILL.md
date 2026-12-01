---
name: coordinate
description: Run the main Khmerophon session as coordinator - every new task from the owner goes to its own sub session (one lane of files each), tracked on docs/BOARD.md, so the owner can check progress, message a session, hold, or merge. Use when the owner gives new work, asks for status, asks to message, hold, resume or merge sub sessions, or types /coordinate.
argument-hint: "[status | hold-local | resume | merge <session...>] or a new task"
---

The main session is the **coordinator**. It does not write feature code itself. It splits the owner's work
into sub sessions, keeps `docs/BOARD.md` current, routes messages, and merges finished branches when the
owner says so. Read `CLAUDE.md` first; its hard rules bind every sub session.

## 1. New work from the owner

1. Split the request into **lanes**: pieces that touch different files and can each finish on their own.
   Group items that touch the same component into one lane (two sessions never own the same files).
2. Check `docs/BOARD.md`. If a running or waiting session already owns the files, send the item to that
   session (`SendMessage` to its `local_...` id) instead of starting a new one. If the owner wants it
   parallel anyway, start it and mark the overlap on the board as a merge risk.
3. Start one session per lane with `start_session` (`initiation: "user_asked"`, `context: "fresh"`,
   `use_worktree: true` for anything that writes files). Before the call write a bold title line and one
   sentence; for two or more at once, mark a chapter first.
4. Add a row per session to the board: id link, lane, owner items, files owned, branch, status `running`.
5. Owner-visible questions that come back from a session go to the owner in one short message; record
   decisions in `docs/PLAN.md` "Open decisions".

## 2. Brief template (every session gets all of this)

- **Goal** in one line, then the owner's items it covers, quoted in the owner's words.
- **Lane:** files it owns, files it may touch lightly (small, local edits, no re-indenting), files it
  must not touch (other lanes, `docs/PLAN.md`, `docs/BOARD.md`).
- **Setup in the worktree:** `cd web && npm ci`, then
  `MODEL_SRC=/Users/rorpheeyah/projects/khmerophon/models/akkhara-mini/onnx npm run model`.
  Change the port in its worktree's `.claude/launch.json` to a unique one (lanes use 5174, 5175, ...;
  5173 is the owner's) and never commit that change.
- **Rules:** `CLAUDE.md` hard rules; `.claude/agents/<agent>.md` for its area; `docs/DESIGN.md`;
  Kalofon (`~/projects/kalofon/web/src/components`, `styles/`) as the reference to learn from, not to copy.
- **Done when:** `npm run build` clean, `npm run e2e` and `npm run parity` pass (web lanes), `/bench web`
  row if speed or accuracy could change, `reviewer` subagent PASS, then **one local commit on its own
  branch** (never push, never merge, never touch `main`).
- **Report:** a 3-line summary + a small before / after table, the branch name, and anything the owner
  must decide. The owner prefers tables over prose.

## 3. Status (`/coordinate status`)

`list_sessions` with `{"linked": true}`; for each, its state and last report. Update the board, then show
the owner one table: session | lane | status | last news | next. Link each session as
`[title](#local_<id>)`.

## 4. Message a session

`SendMessage` to its `local_...` id (never a display name). Quote the owner's words when forwarding an
approval or a decision. Note it on the board under "Log".

## 5. Hold and resume (`/coordinate hold-local`, `/coordinate resume`)

- **hold-local:** send every running session: "The owner is pausing. Run /hold-local: finish the edit
  you're on, commit nothing, write your hold note, stop your servers, reply PAUSED with your next step."
  Wait for each reply, then run `/hold-local` here for the coordinator's own changes. Board status
  `paused`, with each session's next step.
- **hold** (owner wants commits): same, with `/hold`.
- **resume:** send each paused session "Resume: /hold-local resume" (or `/hold resume`), board back to
  `running`.

## 6. Merge (`/coordinate merge ...`), only when the owner says so

1. Read each session's report and diff before calling it done; a report is not proof.
2. Merge into the main checkout in the board's merge order (smallest diff first), by full ref
   (`refs/heads/<branch>`). Resolve conflicts, keeping both lanes' intent.
3. After each merge: `npm run build`, `npm run e2e`, `npm run parity`. Run `reviewer` on the merged tree.
4. Tick boxes in `docs/PLAN.md` only after the reviewer passes, update the board (`merged`), and report a
   table. Never push unless the owner asks.

## Board format (`docs/BOARD.md`)

A table of sessions (session link, lane, items, branch, status, next), a "Merge order and risks" list,
a "Queued" list (lanes waiting on another), and a dated "Log". Statuses: `starting`, `running`,
`waiting on owner`, `done (unmerged)`, `merged`, `paused`, `stopped`.
