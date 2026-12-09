# Khmerophon web: design system

The web playground follows **Media Lab** (`ai-media-studio` in the owner's Colophon library,
`~/projects/personal/skillui/colophon/systems/ai-media-studio/`), the same way Kalofon Studio does
(`~/projects/kalofon/web/src/styles/tokens.css`, `docs/DESIGN.md` there). Kalofon's tokens and component
styles are the starting point: copy values from them, not from the raw Colophon extraction. Owner decision,
2026-11-30: "Media Lab. Kalofon has a lot of things or components that could be used."

Tokens live in `web/src/style.css` (`:root`). Never hard-code a colour, size, radius or duration in a
component rule: add a token first.

## 1. Principles

- **Calm, compact, lab-like.** Khmer script is the content; the interface stays quiet around it.
- **Data in mono.** Timings, counts, ranks, settings values and table numbers use Geist Mono, tabular.
- **One accent.** The accent (blue by default; the viewer may pick another preset, §2) means interactive or
  chosen: focus, the #1 suggestion, the primary button, selected.
  Status colours mean status only, always with a word next to them.
- **Khmer first-class.** Khmer is never below 15px, never under line-height 1.7, never uppercase,
  letter-spaced or italic. Khmer elements carry `lang="km"`.
- **Nothing remote.** Fonts and icons are bundled. No CDN (hard rule 1; the build's CSP enforces it).
- **Works on a phone.** Desktop is compact (32px controls); a coarse pointer gets 44px targets.

## 2. Colour

Themes: Light and Dark only (owner, 2026-12-01: "make toggle theme only light/dark"). A first visit takes the
system's preference and follows it while nothing is stored; the rail button (`#theme`) flips Light ↔ Dark and stores
the choice (`localStorage` `khmerophon.theme`). `<html data-theme>` is always `light` or `dark`, set by the inline
`<head>` script before first paint. The phone browser's bar (`theme-color`) follows the theme in use.
Written once with `light-dark(light, dark)`.

| Token | Light | Dark | Use |
|---|---|---|---|
| `--color-bg` | `#f6f7f9` | `#121418` | Page, top bar |
| `--color-surface` | `#ffffff` | `#17191e` | Cards, inspector, status bar |
| `--color-surface-raised` | `#ffffff` | `#1b1e24` | Result box, popovers |
| `--color-hover` | `rgba(0,0,0,.05)` | `rgba(255,255,255,.06)` | Hover fill |
| `--color-selected` | `rgba(0,0,0,.07)` | `rgba(255,255,255,.08)` | Rank square, selected |
| `--color-border` | `rgba(0,0,0,.22)` | `rgba(255,255,255,.15)` | Borders, dividers |
| `--color-border-strong` | `rgba(0,0,0,.42)` | `rgba(255,255,255,.30)` | Hover borders |
| `--color-text` | `#14161a` | `#fafafa` | Text |
| `--color-text-secondary` | `#4a4e56` | `#a3a3a3` | Labels, secondary |
| `--color-text-muted` | `#5b5f67` | `#8a8d94` | Meta, placeholders |
| `--color-accent` | preset, `#1d5bd0` by default | preset, `#74aaff` by default | Interactive, #1, focus |
| `--color-on-accent` | `#ffffff` | `#0b1220` | Text on accent fill |
| `--color-success` | `#0b6e47` | `#6ee7b7` | Ready, copied, offline ready |
| `--color-warning` | `#7d5200` | `#fcd34d` | Slow, waiting |
| `--color-danger` | `#b4232a` | `#f87171` | Failed, p95 line |
| `--tint-{accent,success,warning,danger}` | colour at 12% | colour at 12% | Badge / chip fill |
| `--tint-*-border` | colour at 35% | colour at 30% | Badge / chip border |

### Accent presets

The accent is a per-viewer preference (owner, 2026-12-01: "a app theme color pick with some pre colors option"):
seven presets, Blue the default. It is not the brand colour: the brand-colour question in `docs/PLAN.md` "Open
decisions" stays open. Picked in the rail foot (`#accent`, §6), kept in `localStorage` `khmerophon.accent` (Blue is
not stored), applied before first paint as `<html data-accent>`. Each preset is four primitives in
`web/src/styles/appearance.css` (`--accent-light`, `--accent-dark`, and `--on-accent-light` / `--on-accent-dark`,
`#ffffff` / `#0b1220` for all); `style.css` builds `--color-accent`, `--color-on-accent` and the accent tints from them
(`color-mix(in srgb, <accent> 12% | 35% | 30%, transparent)`, the same values as before for Blue). Light values sit
at OKLCH L ≈ 0.50 (Green and Teal 0.475), dark at L ≈ 0.74, like the default blue; Graphite is near-ink (L 0.32 / 0.88).

Targets, both themes: accent text and links 4.5:1 on every surface it sits on (bg, surface, raised, the accent tint
over bg / surface / raised, hover over bg, selected over surface / raised), so focus rings and marks clear 3:1;
on-accent text 4.5:1 on the accent fill. Checked by `node web/scripts/contrast.mjs` (this table, exit 1 on a miss)
and measured in the browser by `npm run e2e` ("appearance").

| Preset | Light | Text, lowest | On-accent | Dark | Text, lowest | On-accent |
|---|---|---|---|---|---|---|
| Blue (default) | `#1d5bd0` | 4.76 (tint on bg) | 6.07 | `#74aaff` | 5.63 (selected on raised) | 7.97 |
| Violet | `#743bc3` | 5.19 (tint on bg) | 6.65 | `#b598f2` | 5.50 (selected on raised) | 7.79 |
| Pink | `#ac1b6e` | 5.13 (tint on bg) | 6.70 | `#e987b3` | 5.40 (selected on raised) | 7.65 |
| Orange | `#a24102` | 4.97 (tint on bg) | 6.38 | `#ee8f63` | 5.51 (selected on raised) | 7.80 |
| Green | `#026f31` | 4.95 (tint on bg) | 6.32 | `#62c37a` | 6.05 (selected on raised) | 8.56 |
| Teal | `#066a68` | 5.03 (tint on bg) | 6.42 | `#28c2be` | 6.01 (selected on raised) | 8.51 |
| Graphite | `#2f3339` | 9.56 (tint on bg) | 12.70 | `#d4d8dd` | 8.68 (tint on raised) | 13.08 |

No red preset: red means danger here. Green and Teal sit near the success hue; status always has its word and icon,
so nothing reads by colour alone. Adding a preset = one rule in `appearance.css`, one entry in `ui/accent.ts`
(`ACCENTS`), a passing `contrast.mjs`, and a row here.

Chart inks: `--chart-1` (#1 per key) is the default blue, fixed: data colours do not follow the viewer's accent (a
Pink or Orange accent would sit next to `--chart-2` / `--chart-3` in the load stack); `--chart-2` `oklch(0.68 0.203 313.9)` (top-5);
`--chart-3` `oklch(0.675 0.203 48.9)`; `--chart-4` `oklch(0.645 0.203 113.9)`; `--chart-5`
`oklch(0.6 0.203 188.9)`. Each must reach 3:1 on `--color-surface` in both themes; darken the light value if not.
In use (web/src/style.css): the bars are drawn on `--color-bg` (the chart box), where the light values above
give 2.94:1, so the light ones are 0.02 darker in L (0.66 / 0.655 / 0.625 / 0.58: 3.17 to 3.20:1 on bg, 3.40:1
on surface); dark as listed (5.5:1 or more). Measured in the browser, both themes.

The brand icon keeps its own colour (`brand/icons/`, placeholder `#1D4ED8`, still an open decision in
`docs/PLAN.md`). Two uses on the web:

- **Rail mark:** logo 20 in one colour (`brand/icons/svg/khmerophon-icon-mono.svg`: the keyboard with the ខ cut out,
  `currentColor`), inlined into the page at build time (`<i data-brand="khmerophon-icon-mono">` → `svg.brand-mark`,
  `vite.config.ts`), drawn in `--color-accent`, so it follows the viewer's accent. No request, no flash.
- **Favicon:** the rounded tile (`khmerophon-icon.svg`), not the mono mark. A favicon cannot take the page's colour
  (`currentColor` renders black in the tab strip and vanishes on a dark one); the tile carries its own background, so
  it reads on light and dark tab strips and at 16px, and it is the brand, not a per-viewer choice.

## 3. Type

Fonts, bundled as woff2 from Kalofon (`~/projects/kalofon/web/public/fonts/`, SIL OFL 1.1, licence texts kept):
Roboto 400/500/700 (UI), Geist Mono 400/500 (data, labels, kbd), Kantumruy Pro 400/500/600 (Khmer).

Kalofon's scale, unchanged (owner, 2026-11-30: "compact … like Kalofon, even typography"). At most four
sizes per screen besides Khmer.

| Token | Size / line | Use |
|---|---|---|
| `--text-label` | 11 / 16, mono 500, uppercase, `.12em` | Section labels: KHMER, SUGGESTIONS, SING KHMER, SETTINGS |
| `--text-small` | 12 / 16 | Meta, hints, badges, status bar |
| `--text-body` | 14 / 20 | UI text, buttons, nav, the Sing Khmer field |
| `--text-title` | 16 / 24, 600 | Top-bar page name, wordmark |
| `--text-display` | 24 / 32, 700 | Rare: big numbers |
| `--text-khmer-sm` | 15 / 1.7 | Dense Khmer (the minimum) |
| `--text-khmer` | 16 / 1.7 | Top-5 chips |
| `--text-khmer-lg` | 18 / 1.7 | The Khmer output |
| `--km-best` | 24 / 1.7, 600 | The #1 (display size) |

Coarse pointer (phones) only: the Sing Khmer field is 16px (iOS zooms under 16).

## 4. Shape and space

4px grid. Radius 2px for controls, cards, fields and the #1; 3px for chips, badges, kbd; 999px only for the
status dot, switch, load track and the nav bar. Borders 1px; flat (no shadows except `--shadow-overlay` on popovers). Motion 150ms
hover/colour, 200ms toggles, `--ease-out cubic-bezier(.22,1,.36,1)`; reduced motion = none.

## 5. Layout

Kalofon's app shell (`AppShell.css`, `Rail.css`, `TopBar.css`, `StatusBar.css`): rail + top bar + main +
status bar, `height: 100dvh`, main scrolls inside.

```
┌ rail 176 ─────┬ top bar 48 ─────────────────────────────────────────────┐
│ [▣] Khmerophon│ Playground  Sing Khmer to Khmer script   [Update] [▯ panel]│
│───────────────├──────────────────────────────────────┬──────────────────┤
│ ⌨ Playground  │ workspace (padding 16, max 880)     ⋮│ inspector 320    │
│ ✓ Parity check│  KHMER output          [Clear][Copy] │ ⚙ SETTINGS       │
│ ▦ Eval data   │  output · SUGGESTIONS #1 · top-5     │ ∿ LATENCY        │
│───────────────│  SING KHMER field ⌨, hints, Shortcuts│ ▤ MODEL LOAD     │
│ ☀ Light theme │                                      │                  │
│ ■ Blue accent │                                      │                  │
│ « Collapse [  │                                      │                  │
├───────────────┴──────────────────────────────────────┴──────────────────┤
│ ● Model ready 332 ms │ ✓ Works offline │ 5 beams · 6-word chunks · … │ p50 #1 · top-5 │ 🔒 Nothing you type leaves this page │ akkhara-mini · Ing Muyleang │
└──────────────────────────────────────────────────────────────────────────┘
```

- **Rail** (`--rail-width` 176px; collapsed 56px, icons only with the label as `title` and accessible name):
  home = the one-colour brand mark 18px in the accent (§2) + wordmark. Nav group: Playground (`keyboard`, `./`), Parity check
  (`flask-conical`, `#parity`) and Eval data (`table`, `#collect`): views of one page, switched without a reload (`ui/router.ts`; the model stays
  loaded); the current view is active (`--color-selected`, 2px accent bar on the left,
  `aria-current="page"`). Foot (above a hairline): Docs (`book-open`, `../docs/`, §9; another page, so not in the nav,
  whose links are this page's views), the theme button (`sun` / `moon` + Light / Dark, the theme in use,
  + the muted word "theme": "Light theme"; a click flips it; name "Light theme", the words on screen, so a voice
  command that says them finds it; tooltip "Switch to dark theme"), the accent button (a 12px swatch of the accent +
  its name + the muted word "accent": "Blue accent"; name "Blue accent colour"; opens the accent picker, §6) and
  Collapse / Expand (`panel-left-close` / `panel-left-open`,
  key `[` shown as a kbd hint on the wide rail with a fine pointer, kept in `localStorage` `khmerophon.rail`; `[` does
  nothing while the shortcut help or the accent picker is open). The muted words ("theme", "accent": `.rail-suffix`,
  `--color-text-muted`, a word's space from the value) go with the labels when the rail is icons only. Under 1024px the
  rail is always collapsed and has no toggle. Only pages that exist are linked.
- **Top bar** 48px, `--color-bg`, bottom border: page name (title, 600) + one-line description (secondary,
  hidden under 1024px). Actions right: Update (primary, compact, only when shown) and the inspector toggle
  (ghost icon button `panel-right`, `aria-expanded`, toggles `#panel` like its summary does).
- **Main ≥ 1024px:** workspace + the experiment panel as a right inspector (`--inspector-width` 320px default,
  `--color-surface`, left border, own scroll). Sections stacked, each headed by a 16px icon + `.label`.
  Closed = the inspector column goes away and the workspace takes the width. The inspector has no header of its
  own (the `#panel` summary is hidden there; the top-bar toggle is the control).
- **Inspector width (resizable, ≥ 1024px):** a splitter on its left edge (Kalofon's `ResizablePanel`):
  `role="separator"`, vertical, `aria-controls="panel"`, `aria-valuenow/min/max` in px; a 16px hit area
  (24px coarse) reaching 4px over the workspace and the rest over the panel (the workspace scrollbar stays
  grabbable), `col-resize` cursor, three muted grip dots always shown; hover and drag
  light an 8px strip (`--color-hover`, border lines; accent while dragging); keyboard focus = accent outline
  inside the strip. Drag with pointer capture (Escape puts it back); Left / Right move the edge 16px (Shift
  64px), Home / End = narrowest / widest, Enter or double-click = 320px. Limits (`src/styles/panel.css`):
  min `--inspector-min` 280px; max = the smallest of `--inspector-max` 560px, `--inspector-share` 45% of the
  main area and what leaves the workspace `--workspace-min` 420px (at 1024px with the rail open: 381px).
  CSS clamps (`--inspector-size`), so the layout is right before any script and on every window or rail
  change; the stored preference is kept and comes back when there is room. Kept in `localStorage`
  `khmerophon.panelWidth` (whole px); the `<head>` script sets it as `--inspector-width` on `<html>` before
  the first paint. From 400px wide the latency table shows the words under the names and Last again
  (container query). Nothing animates; under 1024px there is no splitter.
- **768–1023px:** collapsed rail; the inspector follows the workspace as a collapsible section (a card whose
  summary is a chevron + "Experiment panel"); the top-bar toggle opens it and scrolls to it.
- **Phones < 768px:** no rail. The top bar shows the brand mark + "Khmerophon" (the mark alone under 400px: with
  three nav icons the row is 392px wide at 375px otherwise; the Docs link in the rail foot goes under 340px, where the
  row would be 334px wide at 320px), then icon-only nav (Playground, Parity check, Eval data),
  Docs (from 340px), theme, accent and inspector toggles; 40px icon buttons. The page scrolls normally
  (no fixed shell height). The model status stays visible above the input while the model loads.
  Built as one DOM: the rail becomes the left part of the top row (horizontal); the page name stays in the
  `h1` for screen readers only; the active nav item's 2px accent bar sits under the icon instead of on the left.
- **Workspace** (top to bottom, max 880px, gap 16px; 12px on phones):
  1. *While the model loads or after it failed, every screen size:* the loading card (§6).
  2. *Output:* `KHMER` label + mono meta "output", then Clear (secondary, `eraser`) and Copy (primary, `copy`;
     `check` while "Copied"); the output under it reads as output, not a field (W1.1, owner #2).
  3. *Suggestions*, read like the keyboard's candidate bar: one header row (`.sugg-bar`: the `SUGGESTIONS` label, the
     #1's meta beside it, "#1 greedy 20 ms" or "#1 from top-5", and the top-5's meta at the right end, "top-5 · 134 ms",
     "top-5 after 200 ms" while it waits (original model), "top-5 as you type" (KV model, no pause), "top-5 off
     (greedy only)"), the #1, and the top-5 strip right under it. The header row is one line on every screen: the
     metas are short and, on a narrow phone, cut with an ellipsis (the
     top-5's first) rather than wrap, because a second line appearing while typing would move the field. With no chips
     the strip's row keeps its height and says what will be there (`#top5-hint`, §6), so the field never jumps on the
     first key and the empty state is not a hole.
  4. *Input:* `SING KHMER` label + mono meta "type here, in Latin letters", the field with the on-screen keyboard
     button inside it, the on-screen keyboard under the field when shown (docs/KEYBOARD.md), then the key hints
     (each hint one row of words and key caps on a shared centre line) with a Shortcuts button at their end: its
     label on the first hint line, its text flush with the field's right edge. A touch-only screen (`(hover: none)
     and (pointer: coarse)`) has no shortcut keys, so no Shortcuts button there (`?` and ⌘/ / Ctrl+/ still open the
     help with a hardware keyboard).
     The label follows the keyboard layout (docs/KEYBOARD.md §3.4): `SING KHMER`, `KHMER (NIDA)` or `ENGLISH`; in
     Khmer and English the meta reads "straight into the text", the placeholder "Straight into the text", the #1
     slot "Khmer suggestions work in Sing Khmer", the empty suggestion row a secondary compact button "Switch to
     Sing Khmer" (one tap back; 44px on touch) followed, with a hardware keyboard, by "or ⌘⇧Space" ("twice" from
     Khmer; Ctrl+Shift+Space off a Mac) in key caps, and the Sing Khmer hints are hidden (their rules do not apply).
     Every visit opens in Sing Khmer (owner bug report 2026-12-02: no suggestions on a Mac / PC).
     The ខ្មែរ keyboard (K8, docs/KEYBOARD.md §3.2) is wider where there is room: from 680px of field width it shows
     NiDA's full grid (number row, 15 units, tray up to 880px) instead of the phone's 11 columns; its level key "Alt"
     looks like Shift (mod key; once / locked = accent tint, locked also underlines the label), combining marks sit on
     a dotted circle, a key with nothing on the level is an empty key, words on keys (ZWNJ, NBSP) use the UI font.
  Order: the text flows up, like a chat composer: what you type (bottom, next to the keys), the choices above it,
  the document on top.
  The settings glance and the model and offline states live in the status bar, not in the workspace.
- **Status bar** (Kalofon `StatusBar`, 32px, `--color-surface`, top border, `--text-small`, cells split by
  1px borders): model status (dot + words), offline status, the settings glance in mono, a flexible fill,
  lock icon + "Nothing you type leaves this page." (`--color-text`, 500), then, in the same cell after a 1px
  divider, "Licences", a plain link to the Licences view (`#licences`). No model line: the owner moved the model's
  credit to the Licences view (2026-12-02, "Move it to Licences only"), where it comes first; hard rule 3 is met
  there, and the link that leads to it never goes away. Narrow screens drop the glance first; the privacy note and
  the Licences link never go away and stay on one row, down to 375px. On phones it is in normal flow at the page
  end and wraps; never fixed over the on-screen keyboard.
  As built: `#model-status` (a long error is cut at 40% of the bar from 768px; its `title` has it all; on phones the
  cell takes what it needs, so "Model ready in 571 ms" stays on one line), `#offline-status`
  (badge: `circle-check` Works offline, `wifi-off` Offline copy failed; the cell is hidden while the badge and the
  button are), and in its place when a new version waits `#offline-update`, the badge as a button: `refresh-cw`
  "New version ready · **Update**" (accent text on the accent tint, "Update" underlined, 24px tall, 44px on touch;
  name "New version ready Update", `title` "Reload the page with the new version"; same action as the top bar's
  Update; a playground with nothing typed applies the version on its own, so the button shows while there is text,
  another tab of the site is open, another view is shown, or this tab already took that version on its own once),
  the glance in the free space between offline and privacy: `#panel-glance` (the
  settings, "5 beams · 6-word chunks · top-5 as you type", or "… · top-5 after 200 ms" with the original model)
  then `#latency-glance` ("p50 #1 20.6 ms · top-5 142.8 ms", once there are samples), two items, each shown whole
  or not at all, never cut, the latency first to go,
  so typing never takes the settings away (the inspector's "In use" line says the same; gone under 1024px),
  privacy and Licences. From 768px the bar is one 32px row; phones: model + offline, then privacy and Licences,
  one row each.
- **Parity check view** (`./#parity`; the old `parity.html` redirects there): the same page with Parity check
  active; no inspector, no toggle, no settings glance. It runs in the page's engine worker on the loaded model and
  the run starts the first time the view opens ("Run again" in the run row; `?manual=1` waits for the scripts).
  Main (max 1200px, padding 16): a run summary (the run badge with a mono meta line beside it: model, settings,
  rows and run time; six stat cells: Rows, Top-1, Top-5, Greedy #1, CER top-1, Load total; one small secondary
  explainer line), then four sections: Accuracy (`target`, meta "same procedure as tools/model/eval.py", one row
  per file), Rows (`table`, meta "n rows · top-1 x/n"), Speed (`gauge`, meta "this browser, 1 thread"; sub-label
  rows, a short label + its words in sentence case: "LOAD the page's model, loaded once", "PER KEY p50 / p95",
  "DECODER CALLS mean"; row names in `--text-small`, like the other tables' cells) and JSON (`braces`, collapsed,
  `#parity-json`). `#run-status` in the badge is the run's live region; the status bar keeps the page's model status
  (`#model-status`), then privacy and Licences.
- **Eval data view** (`./#collect`, rail item "Eval data", `table`; lane `eval-collector`, owner 2026-12-03 "Me + a
  collector page"): the same page, like the Parity check: no inspector, no toggle, no settings glance; the playground's
  dialogs close with their view; built once and kept, so its rows survive view switches (never a reload: they live in
  the tab's memory only, no browser storage). Main (the parity page's frame, max 1200px): a success pill with `lock`
  "Stays on this device. Download to keep it." and one explainer line; then, from 960px of page width, two columns
  (the form 440px; files and rows beside it), one column below (form, files, rows). *New row* section (text-only head,
  "Edit row n" while editing, a mono meta with the Enter hint): fields in the playground's `.field` box with the
  label + meta toolbar: Sing Khmer (Latin), the model's guess (label "Model", meta "#1 and top-5, typed like eval.py";
  the playground's top-5 chips, chip 1 accent-tinted, faded while a new guess runs; an empty row says what comes
  there), Expected Khmer (Kantumruy Pro 18px; "Use #1" secondary compact button with `check` at the toolbar's end;
  in the field the layout chip, ខ្មែរ / EN, and the keyboard button; the ខ្មែរ (NiDA) on-screen keyboard under the
  field, shown by default on a touch-only screen with `inputmode="none"`, hidden with a fine pointer; real keys type
  NiDA, ⌘⇧Space / Ctrl+Shift+Space switches, in key caps in the hint), Category (the segmented look with checkboxes,
  several on, wrapping; disabled with a one-line reason for a context row), Ambiguous word and Note side by side from
  480px of form width, "For training too" as a `.setting` row with the switch (off by default) and its sub-line, the
  notes (icon + words: danger for "Same Sing Khmer as row n" and missing fields, warning for "#1 already gives this",
  a word not in the sentence, an invisible character; secondary "Goes into …"), then Add row (primary, `plus`), Cancel
  (while editing) and Clear (ghost, `eraser`). *Files* section: a pill ("Not downloaded yet: …" in warning, "Every file
  is downloaded." in success, both with icon), the three downloads (real_chat.tsv primary, then context.tsv,
  training_consent.tsv; each with "· n rows"), Load TSV… (secondary) and "Load this site's eval files" (ghost), and a
  status line. *Rows* section (meta "real_chat.tsv n · context.tsv m", "· checking n" while the model checks rows): the
  count in mono 24px "n of 100", a 6px progress bar (accent; success from 100), the count per category in
  `--text-small` (zeros muted: the gaps in the spread); an Undo line after a delete; then a data table, newest first:
  #, Sing Khmer, Expected Khmer (Khmer 16px), File · group (mono file name, tags as small outlined badges, "for
  training too" success-tinted, "no category" dashed; the note muted under them), Checks (icon + words), Edit and a
  `x` icon button named "Delete row n". When the list is under 640px wide (a phone, or beside the form) each row is a
  card: the number as a muted gutter, Sing Khmer and the actions on the first line, then the Khmer, the tags, the
  checks; the header row stays for screen readers and explicit table roles keep it a table. The row being edited is
  accent-tinted. Coarse pointer: 44px targets, 16px Latin fields.
- **Licences view** (`./#licences`, linked from the status bar; no rail item, so none is active there): the
  same page, like the Parity check: no inspector, no toggle, no settings glance; the playground's dialogs close with
  their view. Main (the parity page's frame, max 1200px): an intro (`--text-body`, at most 72ch) and an explainer line
  naming the build check, then two sections with text-only heads (`.label` + mono meta). *Components* ("9 parts this
  site ships"): a data table, one row per entry of `web/src/ui/licences.json`; Component = the name linked to its
  home (accent, `external-link` 12px), "by" in secondary and what it is in muted `--text-small`, wrapping (column
  from 240px); Version (+ a secondary note: "Hugging Face commit", "lucide-react") and Licence (SPDX) in mono; Full
  text = links to the texts, files of this site opened in a new tab. *Full texts* ("12 files · open one to read it
  here"): one collapsible row per file (a file several parts share, like the Apache licence, once): "Part: title"
  14/500 + the path as mono meta + the turning chevron, rows split by hairlines, 40px (44 coarse); open = "Open as a
  text file", then the text in mono 12/16 in a `--color-bg` well with a hairline border, radius 2px, its own scroll
  up to `--pre-max`; fetched the first time it opens and shown as plain text ("Loading…" muted; a failure in danger
  with words). Phones (< 768px): each table row is a card (name and words; Version and Licence side by side, each
  with its column name as a `.label`; then the links), so nothing hides behind a sideways scroll; the header row
  stays for screen readers and explicit table roles keep it a table. Coarse pointer: the links are 44px targets.
  `web/scripts/licences.mjs` checks the list against every build (CI).
- **A/B view** (`./#ab`, linked from the inspector's Engine group "Compare A/B"; no rail item): the same
  page, like the Parity check: no inspector, no toggle, no settings glance. Main (the parity page's frame): a `.run`
  head with the `.label` "Sing Khmer", a mono text input (compact height, 1px border, radius 2px, focus ring) and the
  primary compact button Compare (`gauge`); a status line (`role="status"`, muted) and an explainer saying what A
  and B are (since E3, owner E-6: A = the engine + original int8, B = the same engine + the KV-cache model; when the
  build has no KV model only A runs and the line says so in words). Results, two sections with icon heads: *Outputs*
  (`table`; meta "n of 3 differ", or "A only…"): rows #1 while typing, #1 after a pause, Top-5 (the `.cands` list),
  columns A, B and Same / Differs as a pill (icon + word, never colour alone; no pill with one side); *Speed* (`gauge`; "p50 / p95"): a mono number table
  per letter key (#1, top-5), model load and model check, then a horizontal bar chart (inline SVG, one scale, 0 to a
  1-2-5 axis): per side #1 p50 in `--chart-1`, top-5 p50 in `--chart-2`, p95 as a thin `--color-text-muted` bar under
  each, labels in mono 11px secondary, a legend with swatches. The sides run one after the other and their engines
  stop when the run ends; leaving the view stops a run (views rule).
- **Inspector Engine group** (first group, `cpu`, meta "restarts the model"): one row of the segmented control,
  Model: Original | KV cache (KV disabled when the build has no KV model; the old engine choice went in E3), a muted
  note in words, and a compact secondary link button "Compare A/B" (`gauge`) to `#ab`. A change restarts the model in
  a fresh worker (the loading card and status bar show it); the choice is kept in `localStorage` `khmerophon.model`.

## 6. Components

- **Status row:** 8px dot + `--text-small` secondary. Loading = accent dot, pulse; ready = success;
  failed = danger text. Offline status = badge (success or danger tint). While loading, `#model-status` says the
  stage ("Downloading the model… you can type already") with the bytes / % beside it in mono (shown, not announced).
- **Loading card** (`ui/loading.ts`, `styles/loading.css`; Kalofon Progress + compact StageList): first in the
  workspace while the model loads or after it failed, gone when ready. `--color-surface` card, 1px border, radius
  2px, `--text-small`. Head: status row with the stage words + "you can type already", the numbers right in mono
  ("12.3 / 33.3 MB · 37%", "from the offline copy" in the words when the service worker serves the files).
  A 4px pill progress bar: the download percentage when every file has a Content-Length; no percentage (a moving
  35% bar) for building sessions and warming up, or when a size is unknown; reduced motion = a still, dim full bar.
  Stages in one row: Download, Build sessions, Warm up, Ready; done = success `check`, current = accent dot + 500,
  pending = muted ring, failed = danger `circle-alert`; each with its state in words for screen readers. Failed:
  danger border, "Model failed to load", the message, "Latin goes in as typed until the model loads", and a
  compact secondary Retry (`rotate-ccw`) that starts a fresh engine worker.
- **Buttons** (Kalofon `.btn`): 32px, padding 0 12px, radius 2px, 14px 500. Copy = primary (one per view);
  Clear, App defaults, Reset = secondary or ghost. Copy's `data-state="done"` = success tint + text,
  `"error"` = danger tint. Disabled = 50% opacity. Coarse pointer: every text button is 44px tall, compact ones too
  (Run again, App defaults, Reset, Retry); icon buttons stay 40px on phones.
- **Output** (`#result`, read-only textbox): a tinted well (`--color-well`, a translator's output pane), no border,
  radius 2px, padding 12/16, default cursor, Kantumruy Pro `--text-khmer-lg`. Composing Latin = Roboto, accent,
  underline. A click that selects nothing puts the caret in the input. Keyboard focus = the standard 2px outline.
- **#1** (`#best`): `--tint-accent` fill, `--tint-accent-border`, radius 2px, accent text, `--km-best`;
  hover border = accent. Placeholder: dashed border, muted, `--text-body`.
- **Top-5 chips:** border 1px, radius 3px, transparent, `--text-khmer`. Rank = mono 11px in an 18px square,
  radius 2px, `--color-selected`. First chip = tint-accent fill and border, accent text; its rank is solid
  accent with on-accent text. "Keep as typed" = dashed border, Roboto 14px. The chip chosen with Alt / Option + ← →
  (Enter or a mark inserts it) = a 2px accent ring, 1px off the chip (`aria-current`). Phones: one swipe row. No chips yet (an
  empty field, the model loading, Basic mode, greedy only): the row keeps the chips' height and shows `#top5-hint`
  instead, `--text-small` muted ("The top-5 appears here as you type." with the KV model, "… after a 200 ms pause
  in typing." with the original, "… once the model is ready.", "The top-5 is off: greedy only, in the experiment
  panel.", "No suggestions in Basic mode.").
- **Sing Khmer field** (the input): a `.field` box, `--color-surface-raised`, 1px `--color-border-strong` border (hover
  `--color-text-muted`), radius 2px; the textarea inside has no border, padding 6px 10px, `--text-body` (16px on a
  coarse pointer), accent caret. Focus = accent border + 1px accent ring on the box (field focus). Trailing inside
  it: the on-screen keyboard button (32px, 44px coarse; ghost; `keyboard` icon; `aria-pressed`; on = accent tint;
  tooltip "Show / Hide the on-screen keyboard (⌘K / Ctrl+K)"). Before it, the layout chip: the active layout's short
  name ("Sing", "ខ្មែរ" in Kantumruy Pro 15px, "EN"), 12px / 600 Latin, same height, 1px `--color-border` outline so it
  reads as a button on touch too; a click switches to the next layout; tooltip "Keyboard: Khmer (NiDA). Next: English
  (⌘⇧Space)". Other focusable things: 2px accent outline, 2px offset.
- **On-screen keyboard:** docs/KEYBOARD.md §4 (headless core, a skin = `--kb-*` tokens; default `media-lab`). Bottom
  row on every layout: symbols (`?123`, `១២៣` in Khmer), globe, a mark, space (it shows the layout's name: the
  indicator), a mark, emoji, Enter. Khmer keys: Kantumruy Pro 18px, space and symbol labels 15px. A key with long-press
  alternatives has a 3px `--color-text-muted` dot in its top-right corner; the alternatives open in a row above the key
  (`--color-surface-raised`, strong border, `--shadow-overlay`), the one under the finger lit like a pressed key.
- **Media panel** (emoji, docs/KEYBOARD.md §8): in place of the keys, at least 256px tall (the page grows by the
  difference on a phone); a category strip (emoji as icons, 36px, the chosen one accent tint), the grid (44px cells on
  touch, 40px with a mouse, emoji 26px in the system's emoji font), a bottom bar with ABC, the provider tabs and
  backspace (mod keys' colours).
- **Shortcut help** (Kalofon Dialog): native modal `<dialog>`, 520px, `--color-surface-raised`, strong border, radius
  2px, `--shadow-overlay`, scrim; title 16/600 + ghost close (`x`); a segmented control Mac | Windows & Linux to view
  either list (opens on this device's, "this device: …" beside it; a view only, nothing saved or rebound; the chosen
  option in Kalofon's SegmentedControl "on" look: accent tint, tint border, accent text, not the grey of a hover);
  groups with `.label` heads, rows = keys left, words right,
  hairlines between. Opens with `?` (outside a text field), ⌘/ or Ctrl+/, or the Shortcuts button; Esc closes and the
  focus goes back. Shortcut keys match the character the keyboard layout gives (`e.key`), so Ctrl / ⌘ + "-" on a
  German, Spanish or Nordic layout stays zoom out and Dvorak's K is K; the physical key (`e.code`) only where the layout
  gives no ASCII character (Khmer, Cyrillic, an accented letter), so the shortcuts still exist there (`isShortcutKey`,
  keyboard/platform.ts). Ctrl+Shift+/ on a US keyboard (`e.key` "?") opens the help too.
- **Tooltip** (Kalofon Tooltip): `--color-surface-raised`, strong border, radius 3px, `--text-small`; after 400ms hover
  or at once on keyboard focus; describes, never names.
- **Kbd:** mono 12px, 20px high, radius 3px, `--color-hover` fill, 1px border. Combinations follow the platform:
  ⌘ K side by side on a Mac (symbols in the system font, 14px, with their names for screen readers), Ctrl + K
  elsewhere; one list in `web/src/ui/shortcuts.ts` feeds the help, the hint and the tooltips.
- **Accent picker** (Kalofon `Popover` + `SegmentedControl` keys + `Menu` rows; `web/src/ui/accent.ts`): the rail
  button has `aria-haspopup="dialog"` and `aria-expanded`, a `--color-selected` fill while open. The popover is a
  non-modal `role="dialog"` in the top layer (`popover="manual"`), right of the rail (bottom edges aligned) from
  768px, under the button on phones, kept in the window; `--color-surface-raised`, `--color-border-strong`, radius
  2px, `--shadow-overlay`. Inside: the `.label` "Accent colour", a `radiogroup` of seven rows (16px swatch with a
  hairline, the name in text, "default" after Blue, a `check` tick in the accent on the chosen row, which also has
  `--color-selected` and 500 weight; 32px rows, 44px on a coarse pointer), and "Kept in this browser only."
  Opening focuses the chosen colour; arrows / Home / End move the choice and apply it at once; Enter, Space or a
  click picks and closes; Escape closes; focus returns to the button. A click outside or Tab out closes it (it
  sits right after its button in the DOM, so Tab goes on to Collapse).
- **Inspector sections:** heading in `.label` style with a mono meta beside it; sections split by 1px borders.
  Each section is a collapsible group (`<details class="panel-sec" data-group>`, open by default): its summary
  row (min 40px, 44 coarse) is the icon + label + meta and a `chevron-down` that turns; open or closed is kept
  in `localStorage` `khmerophon.inspector.closed`. App defaults and Reset are compact secondary buttons with
  `rotate-ccw`.
  Setting rows min 40px (44px coarse). Stepper = one bordered group, radius 2px, 32px −/+ buttons (44px coarse), value in
  mono 500; changed = accent value and accent border. Range = `accent-color` + mono value. Greedy = Kalofon
  switch (36×20 outlined track, 12px thumb; on = accent track, 14px on-accent thumb) on the existing checkbox;
  its off outline is `--color-text-muted` (Kalofon's `--color-border-strong` is 2.7:1 on the dark surface).
- **Tables:** header cells in `.label` style; numbers mono, right-aligned; 1px row borders. Number tables are
  `--text-small`; in an inspector under 400px and on phones the latency table drops the words under the names
  ("every key", "beam search") and the Last column.
- **Charts:** box 96px, `--color-bg` inside the surface, 1px border, radius 2px; bars `--chart-1` / `--chart-2`;
  p50 dashed `--color-text` at 70%; p95 dotted `--color-danger`; settings mark `--color-text-muted`.
  Load stack: 8px pill track, segments `--chart-1`…`--chart-5`.
- **Run badge** (parity): the badge component; running = accent tint + pulsing 8px dot + "Typing row 3 of 4"
  (also "Loading the model…", "Timing per key…"), done = success tint + `circle-check` "Done", failed = danger
  tint + `circle-alert` "Failed: …", waiting (manual mode) = neutral + muted dot.
- **Stat cells** (parity): a grid of cells split by hairlines (6 across from 900px, 3 below), `--color-surface`;
  `.label` above, the value in mono 16/24 500, never wrapping.
- **Sections** (parity): `--color-surface`, 1px border, radius 2px; head row like an inspector group (16px icon +
  `.label` + mono meta; a collapsible one adds the turning chevron); tables run edge to edge inside.
- **Data tables** (parity): label heads; row ids, Sing and numbers mono 12px, numbers right-aligned; Latin and
  single Khmer phrases never wrap (`lang="km"`, 15px); a table wider than its section scrolls sideways inside it.
  Match columns are badges with an icon and a word: `check` Pass (success) / `x` Fail (danger). The top-5 list is
  a list of Khmer candidates split by muted "·"; it may wrap between candidates on a wide screen, one line on a
  phone.
- **Icons** (everywhere, like Kalofon): Lucide outline glyphs (ISC), inlined as SVG, 16px (12px in badges),
  stroke 2, `currentColor`, `aria-hidden` next to a visible word. Set: keyboard, flask-conical (nav);
  sun, moon (theme); panel-left-close, panel-left-open, panel-right (rail and inspector);
  refresh-cw (update); copy, check (copied), eraser (clear); lock (privacy); circle-check, wifi-off
  (offline status); sliders-horizontal (settings), activity (latency), cpu (model load), rotate-ccw
  (app defaults, reset); chevron-down; minus, plus (steppers); external-link (credit links); parity page:
  target, table, gauge, braces (sections), check / x (Pass / Fail), circle-check / circle-alert (run done /
  failed). Docs (§9; `src/docs/icons.ts`, inlined into the HTML at build time, never in a script): book-open (Docs),
  file-text (project report), graduation-cap (learning guide), list (On this page, chapters), file-code (sources),
  arrow-left / arrow-right (previous / next); check marks a chapter done.
  Section labels in the workspace (KHMER, SUGGESTIONS, SING KHMER) stay text-only.

## 7. Don't

No gradients, glow, blur or heavy shadows. No colour without a word. No Khmer in mono or uppercase. No new
runtime dependency for UI. No remote font, icon or stylesheet.

## 8. Landing page (`index.html`, the site's home)

A separate page entry (`web/index.html`, `web/src/home/`), not a view of the app: the site's first impression ("smooth,
fast and smart", owner 2026-12-03), built from the same system. Since the root switch (owner 2026-12-03) it is the site's
root; the playground is at `playground/`. It links to the playground (`playground/`) and to the Licences view
(`playground/#licences`); those links carry `data-app-link`. Old addresses: `home.html` redirects to `./`; at the root,
a view's hash (`#parity`, `#collect`, `#licences`, `#ab`) and a tab of the old playground reloading there (its history
entry holds `khView`, e.g. the reload of an update) go on to `playground/` from the `<head>`, before the first paint
(the page stays hidden for that moment, 3 s at most); the landing's own anchors stay.

- **Same system, larger.** `home.css` pulls in `style.css` with a CSS `@import` (one stylesheet; a JS import shared with
  `main.ts` would split the app's CSS into a shared chunk) and adds landing sizes as `--home-*` / `--text-hero` /
  `--text-h2` / `--km-show` tokens in its own `:root`. Colours are the app's tokens only; buttons, `.label`, `.meta`,
  `.pill`, `.status`, kbd and focus are the app's. The viewer's theme (`khmerophon.theme`) and accent
  (`khmerophon.accent`) apply here too; the header has the theme button, no accent picker.
- **Layout.** Sticky 56px header (`--color-bg`, hairline): brand mark + wordmark, section links (Demo, How it works,
  Privacy, FAQ; hidden under 768px), the EN | ខ្មែរ segmented control, the theme icon button and "Start typing"
  (primary, compact). Sections in a 1120px column, 80px apart (56px on phones); every other one a `--color-surface`
  band with hairlines, whose cards are `--color-bg`. Order: hero (text + the hero card), live demo (text + chat frame),
  spell it your way (three cards), how it works (three steps, then "Why it's smart" cards, "Fast" numbers + bar chart,
  the full diagram in a collapsible), keyboards (four cards), privacy (five items), platforms (four cards with status
  pills: success "Available now", accent "Planned", neutral "Later"), FAQ (`details` rows), credits, footer (privacy
  line, App, Licences, GitHub). Two columns from 900px, one below; 375px phones have no sideways scroll.
- **Hero card.** "You type" (Sing in Geist Mono 20px with an accent caret), "#1 suggestion" (Kantumruy Pro 600 at
  `--km-show`, 44px / 32px phones, accent), the top 5 as the app's chips (fixed two rows, three under 480px, so nothing
  moves), a caption and the example buttons + Pause. It replays the engine's recorded #1 key by key
  (`src/home/frames.json`), then fades in the top 5 (200ms), holds 3.2s, next example; it stops when off screen or the
  tab is hidden. Reduced motion: no autoplay, no caret blink, the end state; the buttons switch examples.
- **Live demo.** A chat frame (`--color-border-strong`, 560px / 460px phones): header (avatar square in accent tint, name,
  "Demo chat · stays on this page"), the log on `--color-bg` (incoming bubble raised + border, sent bubble accent fill
  with the Latin typed under it in mono 11px), then the status row (`.status` dot + words, `role="status"`, changed only
  when its words change, so each stage is announced once; beside it, not announced, the download's MB while loading and
  then this device's #1 / top 5 times in mono), a 2px progress bar while the model loads, the suggestion row
  (the app's chip look; stale chips at `--opacity-stale-chip`, not clickable), the field (16px) and a 40px primary send
  button. Nothing of the engine loads before the visitor focuses the field or taps a "Try" example (or, when the
  site's offline copy controls the page, on idle).
- **A new version takes over.** The landing never registers the service worker, but once a visitor has used the app
  it is served by it; when another tab's Update (or the app's automatic update) brings a new version in, the old files
  are deleted at once. Nothing typed in the demo (empty box, no sent message): the page reloads quietly. Text in the
  demo: it stays, and a fixed note at the bottom (`--color-surface-raised`, strong border, `--shadow-overlay`, inside a
  `role="status"` region) says "New version" with a compact primary Reload, "clears the demo chat" and a close button;
  nothing moves under it. If the demo's code cannot load at all, its status line says so with a Reload button.
- **Two languages.** Both are in the HTML (`.l-en` / `.l-km` with `lang="km"`), `html[data-lang]` shows one: no flash,
  no script needed. Set before the first paint by the `<head>` script: the stored choice (`khmerophon.lang`, a UI
  preference), else the browser's language. Khmer follows §3 (15px minimum, line-height 1.7, never uppercase or
  letter-spaced: Khmer labels drop the mono caps style). Attributes, the title and the demo's words come from
  `src/home/i18n.ts`.
- **Honesty.** Every Sing → Khmer example on the page is the engine's output: `data-claim` elements are checked by
  `scripts/home-examples.mjs` in every e2e run (and `frames.json` is recorded by it, never edited by hand). Numbers
  quote `docs/BENCHMARKS.md` rows with their device and model (the stats: the newest row of the site's engine and model;
  the bar chart: one session's three rows, so the bars compare fairly; each says its commit); sizes come from the build's own pins. The model is named
  with its author (FAQ) and credited in the Licences view; nothing calls it ours.
- **Budget.** Before the demo: JS + CSS under 60 KB gzip, no layout shift (CLS < 0.1), no engine, model or runtime
  request (e2e "landing").

## 9. Docs (`docs/`: the project report and the learning guide)

Public pages of the same site, built from the same system: the hub `docs/` (two cards) and one page per chapter in
`docs/report/` and `docs/learn/`. A source page (`web/docs/<book>/<file>.html`) holds only its text,
`<article class="prose">`; `web/src/docs/books.ts` lists the pages and `web/src/docs/build.ts` wraps each in the
shell at build time, so the shell is written once. One script (`src/docs/docs.ts`) and one stylesheet
(`src/docs/docs.css`, which `@import`s `style.css` and `styles/panel.css` as the landing does); both are the docs'
own files (`assets/docs-*`): the app's chunks stay byte-identical and the offline copy holds no docs file (a visited
page is cached by the browser as usual). The text reads the same without the script.

- **Shell (§5).** The playground's rail, top bar, main, inspector and status bar, unchanged. Rail nav: Docs
  (`book-open`), Project report (`file-text`), Learning guide (`graduation-cap`), Playground (`keyboard`); the hub
  is `active`, the book a page is in is `in-book` (text colour, 500). Foot: the playground's theme, accent and
  Collapse buttons, the same keys (`khmerophon.theme`, `.accent`, `.rail`): a choice made here holds in the
  playground and back. Top bar: the page's name + "Project report · page 4 of 8" (the guide: "chapter 7 of 12",
  "glossary"); on book pages the inspector toggle (`panel-right`, "Page panel"). Status bar: when the book was
  written, and Licences. Favicon `khmerophon-icon.svg`, rail mark `khmerophon-icon-mono` (`data-brand`).
- **Chapter navigation.** Under the nav, above a hairline, a `.label` with the book's name, then its chapters as rail
  items: a mono number (`.rail-num`, `--text-label`, muted; accent when active) + the title; the page's chapter is
  `active` with `aria-current="page"`. A guide chapter marked done ends in a success `check` (12px, "done" for
  screen readers). A long book scrolls inside the rail (from 768px; the foot stays put) and opens scrolled to the
  page's chapter. Icons-only rail (collapsed, or under 1024px): the group head folds away and the numbers stay.
- **Next / previous.** After the text, `nav.docs-pager`: two surface boxes side by side, each a `.label` ("Previous",
  "Next") over the title with `arrow-left` / `arrow-right`; the first page has Next only (on the right), the last
  Previous only. Then the book's footer (small, secondary, above a hairline). The order is `books.ts`.
- **Prose.** A reading column (`.docs-col`): at most `--docs-prose-max` 760px (about 75 characters) plus the
  workspace padding, left in the main area. Reading type: body `--docs-text-read` 16/26, lead 18/28 secondary,
  h1 = `--text-display`, h2 `--docs-text-h2` 20/28 (18/26 on phones) with a hairline and 48px above (32px on
  phones), h3 = `--text-title`; Khmer in Kantumruy Pro at its own sizes (§3), never mono or uppercase. The kicker
  is the app's `.label`. Inline code mono on `--color-selected`; links are the app's (accent, underlined). Source lines
  (`.src`, "Sources: …") in `--text-small` muted after the part they back. The owner's "? check" marks
  (`.unsure`, `.check`) are a warning-tint pill with the word. Spacing extends §4 with `--space-8` 32px and
  `--space-12` 48px for long text.
- **Surface boxes.** One rule for every block that sits on the page: `--color-surface`, 1px `--color-border`,
  radius 2px, 12-16px padding. Code blocks, tables (`.table-wrap`; numbers mono `.num`), cards, callouts, charts,
  diagrams, figures, exercises, the "done" box, the cover's chapter rows, the pager and the hub cards. Callouts
  (the report's `.callout`, the guide's `.box`) carry a title (`.callout-title`, or a `.label` `.box-title`): a
  `.callout` or `.box.here` is accent-tinted, `.warn` warning-tinted, `.ok` success; a plain `.box` stays a surface.
- **Figures.** `<figure>` holding an inline SVG drawn for the page (`.fig`), its caption in `--text-small`
  secondary ("Figure 7.1. …"). The SVG's classes map to tokens (strokes `.b`, `.b-soft`, `.b-acc`, …; fills
  `.fill-acc`, `.fill-c2…4`; text `.t-sm`, `.t-mono`, `.t-km`, …, sized by `--docs-svg-*` in SVG units; strokes `--docs-stroke-*`, dashes `--docs-dash`), so a
  figure follows the theme and the accent. Before / after bars: before in `--docs-chart-before` (neutral), after in
  `--chart-1`, the value printed beside each bar; a legend names both.
- **Exercises.** `ol.ex`: each question a surface box led by "Exercise n." in the accent (500); its answer a
  `details.ans` ("Answer", secondary; open shows the answer under a hairline). Further reading: `ul.refs`, each
  reference followed by a muted line on why to read it (`.why`). Papers are cited, never linked or loaded.
- **Glossary.** One per book (they differ in scope and form). The report: tables by topic (English, Khmer, meaning).
  The guide: `nav.letters` (36px squares, the app's control look) and per letter an h2 and `dl.gloss`: the term
  (500), its Khmer (`.gk`, `lang="km"`) or "usually said in English" (muted), a "check" pill when unsure, the
  meaning, and the chapters it appears in (`.gch`, mono, muted). The guide's entries are written by
  `web/docs/learn/glossary.py`.
- **The panel.** The playground's inspector (`panel.css`, `ui/resize.ts`): the left edge drags (and takes arrows,
  Home / End, Enter to reset), the width is `khmerophon.panelWidth`, shared with the playground. The handle's
  name is "Side panel width" here (`docs.ts` renames the playground's "Experiment panel width"). Two groups: *On
  this page* (`list`; meta "n parts"): the h1 and every h2, links styled like rail items (`.docs-toc-link` repeats
  `.rail-item`'s look: the app's phone rule for `.rail-item` is not scoped to the rail, so the class itself can't be
  used in the panel); the part in view (the last
  heading above a line 30% down the window) has `aria-current="location"` and the 2px accent bar. *Sources*
  (`file-code`; meta "part in view"): that part's source lines and its code paths (a `.label` "Code paths", then
  mono paths); without the script every part's block is listed. Open by default from 1024px, closed below; the top
  bar's toggle opens and closes it and the choice is kept (`khmerophon.docs.panel`). Under 1024px it is a section
  after the text, and the toggle scrolls to it (the playground's rule).
- **Phones (under 768px).** No rail column: the rail is the top row (§5): brand mark, the four links (the book's
  link gets the 2px accent bar under its icon), theme, accent, then the panel toggle; under 480px the wordmark goes
  (as the playground's under 400px), so 375px has no sideways scroll; under 360px the accent picker goes too
  (the row is 334px wide at 320px otherwise; the stored accent still applies). Above the text a chapters card
  (`details.panel-sec.docs-chapters`, the panel's section look): "Project report · page 4 of 8", opening to the
  chapter list with the page marked.
- **Hub.** `.label` "Docs", h1, lead, then two `a.docs-card` (surface box, the book's icon + title, its one line, a
  meta line: "8 pages · snapshot 2026-12-05"), side by side when there is room (at least 260px each).
- **Guide progress.** A chapter ends in a "done" box (checkbox in the accent, "I finished this chapter (kept in this
  browser only)"); the cover lists the chapters as surface rows (mono number, title + one line, the status word
  "Done" in success) under a 6px pill bar (`--color-selected`, accent fill) and its `.label` "n of 13 chapters
  done". Kept in `khmerophon.learn.done` (chapter numbers only, docs/SECURITY.md W5); nothing leaves the browser.
- **Print.** The shell, pager and panel are hidden: the text alone.
