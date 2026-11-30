---
name: phase
description: Run one phase of docs/PLAN.md with the Khmerophon agent team. Use when the owner types /phase <number> or asks to start or continue a phase.
argument-hint: <phase id, e.g. W1 or M0>
---

Run phase $ARGUMENTS of `docs/PLAN.md`.

1. Read `CLAUDE.md`, `docs/SPEC.md`, and phase $ARGUMENTS in `docs/PLAN.md`. Check that earlier phases in the same track have met their accept lines; mobile phases also need the decision point done. If not, say which and stop.
2. List the open boxes as tasks with an owner agent each. Note which can run in parallel and which depend on another (for example, Android decoding waits for `docs/model-io.md`).
3. If a task needs an owner decision from "Open decisions", ask the owner first, in one short message with the options side by side.
4. Delegate each task to its agent with: the task text, its accept criteria, the files it may touch, and what to report back. Run independent tasks in parallel.
5. After each task, run the `reviewer` agent on it. Only on PASS, tick the box in `docs/PLAN.md`. On FAIL, send the reviewer's findings back to the same agent once; if it fails again, stop and report.
6. When speed or accuracy could have changed, run `/bench web` (or `/bench android` on the mobile track) and make sure a row was added.
7. Finish with a short report for the owner: a table of task / agent / result / key number, then the next step. No long prose.
