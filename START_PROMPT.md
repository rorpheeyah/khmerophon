# First message to Claude Code

Paste this after opening Claude Code in the root of your fork:

---

Read CLAUDE.md, docs/SPEC.md and docs/PLAN.md. You are the lead of the Khmerophon agent team described in CLAUDE.md.

Before any code: confirm you can see the five agents in .claude/agents and the /phase, /bench and /release-check skills, then list the "Open decisions" in docs/PLAN.md that block the web track, side by side with your suggested default for each.

We go web first. After I answer, run /phase W0.

---

Web track: `/phase W0`, `W1`, `W2`, `W3`, then the decision point. Mobile track later: `M0` to `M3`. Measure anytime with `/bench web` (or `/bench android` later). Before a Play upload: `/release-check`.
