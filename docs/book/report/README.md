# Project report (private)

What Khmerophon has built so far, for the owner to read and learn from: eight static HTML pages, English with Khmer
key terms. Kept in the repo, opened from disk, **never deployed** (not part of `web/` or the Pages workflow).

## Open it

Double-click `index.html` in Finder (or drag it into a browser window). From a terminal at the repo root:

```bash
open docs/book/report/index.html
```

No build step, no server, no internet: every link is relative, the fonts are in `fonts/`, the diagram is inline SVG,
and there is no JavaScript. Each page carries a Content-Security-Policy that blocks scripts and every other origin.
Light or dark follows the system setting; the pages fit a phone width too.

## Pages

| File | What it answers |
|---|---|
| `index.html` | Overview: what Khmerophon is, what is live, the parts diagram |
| `v1-v2.html` | Why there is a "v2" but no "v1" the owner trained; which model is whose |
| `features.html` | Everything that exists, grouped, with the commit and date it arrived |
| `numbers.html` | Before / after tables: speed, size, load time, accuracy, with the machine for each |
| `timeline.html` | Phases and rounds, what merged when |
| `decisions.html` | The owner's decisions (quoted where recorded) and what is still open |
| `credits.html` | Credits and licences in plain words; what changes when v2 ships |
| `glossary.html` | English term, Khmer term, one-line meaning; unsure Khmer terms are marked "? check" |

## Sources and limits

- Written 2026-12-05 from `main` at `41d6c1d`: `docs/PLAN.md`, `docs/BOARD.md`, `docs/BENCHMARKS.md`,
  `docs/eval/SCOREBOARD.md`, `docs/eval/BYT5.md`, `docs/SPEC.md`, `docs/KEYBOARD.md`, `docs/ENGINE.md`,
  `docs/TYPING.md`, `docs/SECURITY.md`, `docs/OWN_MODEL.md`, `docs/ATTRIBUTION.md`, `docs/DESIGN.md`, `README.md`,
  `CLAUDE.md` and `git log`. Each page cites its sources in small print.
- Numbers are copied, not re-measured. Where docs disagree, the newer one is used and the page says so.
- **No v2 results.** The full v2 run (rented GPU, chosen 2026-12-04) was reported running by the coordinator when this
  was written; `docs/PLAN.md` V7 still lists the cost go-ahead as needed.
- It is a snapshot: it does not update itself. Re-check against `docs/PLAN.md` and `docs/BENCHMARKS.md` for later work.

## Files

- `report.css`: the Media Lab tokens from `web/src/style.css` (`:root`), light and dark.
- `fonts/`: copies of six of the playground's web fonts (`web/public/fonts/`): Roboto 400 / 500 / 700,
  Kantumruy Pro 400 / 600, Geist Mono 400, byte-identical, with their SIL OFL 1.1 texts in `fonts/licenses/`.
  Copied (not linked to `../../../web/public/fonts/`) because some browsers block fonts from a parent folder when a
  page is opened from disk. Recorded in `docs/ATTRIBUTION.md`.
