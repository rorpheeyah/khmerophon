# On-screen keyboard: headless core, layouts as data, skins

Owner, 2026-12-01 (#10): "Keyboard can have many theme style or layout, but core still work the same. Should make it
headless?" Yes. The web playground's keyboard (W1.1) is built on that split now; more skins and layouts come later
(§7). Code: `web/src/keyboard/`.

## 1. The split

```
 layouts/*.json ──parseLayout()──▶ Layout ─┐
                                           ▼
 physical keys ─┐                 ┌─────────────────┐   state: layer, shift, pressed
 pointer / tap ─┴──── events ────▶│  KeyboardCore    │──────────────▶ renderer (paints)
                                  │  (no DOM)        │
                                  └─────────────────┘──────────────▶ page (types)
                                                        actions: text, backspace, enter
 renderer = keyboard/dom/ (browser, one <button> per key)      skin = CSS custom properties only
```

| Part | Where | Knows | Does not know |
|---|---|---|---|
| Layout | `web/src/keyboard/layouts/*.json` | rows, keys, widths, layers, labels, what each key types, which physical key it mirrors | how it looks, what happens to the text |
| Core | `web/src/keyboard/core/` | key state (pressed, Shift off / once / lock, Caps Lock, layer), rules (type on release, slide to correct, backspace repeat, double-tap Shift lock), physical-key mirroring | the DOM, the page, the model |
| Renderer | `web/src/keyboard/dom/` | builds the keys from the layout, paints the state, turns pointer events into core events, keeps the focus in the field | typing rules, the text |
| Skin | CSS on `.kb[data-kb-skin="<id>"]` | colours, sizes, radius, type, motion | markup, behaviour, words, order |
| Page glue | `web/src/ui/onscreen.ts`, `web/src/ui/typing.ts` | the toggle, storage, `inputmode`, routing actions into the same path as real keys | key geometry |

The core has no DOM and no timers it cannot be given (`Clock`), so it can run in tests, in a worker, or be ported to
Kotlin line by line. Nothing in the keyboard stores or logs keys: `pressed` lives only while a key is down.

## 2. Core API (`web/src/keyboard/core/keyboard.ts`)

| In | Meaning |
|---|---|
| `physicalDown(e)` / `physicalUp(e)` | a real key (code, key, modifiers, Caps Lock). Only mirrored: the browser types it. Keys held with Ctrl, Alt or ⌘ are shortcuts and do not light. |
| `pointerDown(id, key)` / `pointerMove(id, key or null)` / `pointerUp(id)` / `pointerCancel(id)` | mouse, pen or finger on an on-screen key |
| `tap(key)` | press and release in one go (screen reader, tests) |
| `releaseAll()` | focus left, keyboard hidden |

| Out | Meaning |
|---|---|
| `state.layer` | `base` or `shift` (Shift held, Caps Lock, or on-screen Shift on) |
| `state.shift` | `off`, `once` (next character only), `lock` (two taps within 350 ms) |
| `state.pressed` | key ids lit now; the renderer keeps a key lit at least 100 ms so a quick tap is seen |
| action `text` | a char key typed this text (on the visible layer) |
| action `backspace` | on press, then every 60 ms after 400 ms held |
| action `enter` | |

Rules: a char key types on release, the key under the finger then (slide to correct), sliding off the keyboard types
nothing. A physical key lights the key that types the same character on the visible layer (so AZERTY or Dvorak light
the right key), else the key whose `code` matches.

In the playground the actions go to `TypingView.keyText / keyBackspace / keyEnter`: the same rules as the real key
(`, . ? " !` and Enter insert the #1, Space in an empty field goes into the text, Backspace in an empty field deletes
from the text), typed at the caret with `execCommand('insertText')` so undo and the `input` path stay the same.

## 3. Layout data format, `khmerophon-layout/1`

One JSON file per layout. Example (`web/src/keyboard/layouts/sing-qwerty.json`, abridged):

```json
{
  "format": "khmerophon-layout/1",
  "id": "sing-qwerty",
  "name": "Sing Khmer",
  "lang": "km-Latn",
  "layers": ["base", "shift"],
  "rows": [
    [{ "id": "q", "out": { "base": "q", "shift": "Q" }, "code": "KeyQ" }, "…"],
    [{ "id": "gap-a", "kind": "gap", "width": 0.5 }, "…", { "id": "gap-l", "kind": "gap", "width": 0.5 }],
    [{ "id": "shift", "kind": "shift", "width": 1.5, "code": ["ShiftLeft", "ShiftRight"] }, "…",
     { "id": "backspace", "kind": "backspace", "width": 1.5, "repeat": true, "code": "Backspace" }],
    [{ "id": "comma", "out": ",", "name": "Comma" },
     { "id": "space", "out": " ", "label": "space", "name": "Space", "width": 3.5, "code": "Space" }, "…",
     { "id": "enter", "kind": "enter", "width": 1.5, "code": ["Enter", "NumpadEnter"] }]
  ]
}
```

| Field | Required | Meaning |
|---|---|---|
| `format` | yes | `khmerophon-layout/1`; a breaking change gets `/2` |
| `id`, `name`, `lang` | yes | `lang` is what it types: `km-Latn` Sing Khmer, `km` Khmer script, `en` |
| `description` | no | one line |
| `layers` | yes | `layers[0]` is the base; a layer named `shift` is what Shift shows |
| `rows` | yes | rows of keys, top to bottom |
| key `id` | yes | unique in the layout; the renderer, tests and highlights use it |
| key `kind` | no | `char` (default), `shift`, `backspace`, `enter`, `gap` (empty room) |
| key `out` | char keys | text per layer (`{"base": "q", "shift": "Q"}`), or one string for every layer; a layer left out types the base text |
| key `label` | no | what the key shows, per layer; default `out` (special keys draw a glyph) |
| key `name` | no | accessible name when the label is a symbol or a glyph |
| key `code` | no | `KeyboardEvent.code`(s) of the physical key it mirrors (highlight only) |
| key `width` | no | key units, default 1; keep every row the same total (10 here) so columns line up |
| key `repeat` | no | repeats while held (backspace) |

`parseLayout()` checks a file (unique ids, a base `out` on every char key, widths in (0, 10], known layers) and throws a
`LayoutError` naming the first problem; it fills every default so readers get one shape.

### Sharing with Android (`KeysView.kt` keeps its Canvas renderer)

| `KeysView.Key` | Layout file |
|---|---|
| `Kind.TEXT`, `out`, `shiftOut` | `kind: char`, `out: {base, shift}` |
| `Kind.SPACE` | `kind: char`, `out: " "` |
| `Kind.SHIFT`, `BACKSPACE`, `ENTER`, `SPACER` | `shift`, `backspace`, `enter`, `gap` |
| `weight` | `width` |
| `alts` (long-press extras) | not yet: an `alts` field per layer, added without breaking `/1` (§7 K4) |
| `GLOBE`, `SYMBOLS`, `PAGE`, number row, `Row.heightDp` | not yet: `kind: layout-switch`, `kind: layer` with `to`, row `height` (§7) |

Plan: the same JSON files go into `android/app/src/main/assets/layouts/`, read by a small Kotlin parser into today's
`Key` and `Row`; `KeysView` keeps drawing them on one Canvas (the fast path). A golden test parses every file on both
sides and compares the key list.

## 4. Renderer and skins (`web/src/keyboard/dom/`)

`new KeyboardView(host, core, { skin })` builds `.kb > .kb-row > button.kb-key[data-key][data-kind]` once, paints with
`data-layer` on the root, `data-pressed` on lit keys and `data-shift` + `aria-pressed` on Shift. Keys are not in the tab
order and never take the focus (mousedown is cancelled), so the Sing Khmer field keeps its caret. The tray has
`touch-action: none`: a finger that drifts slides to the next key instead of scrolling the page and cancelling the key.
A letter key's accessible name follows the visible layer ("Q" on shift). The special keys' glyphs
(`dom/glyphs.ts`) are drawn for this project, no third-party source.

A skin is CSS custom properties only, scoped to its id. `keyboard.css` holds the defaults: the `media-lab` skin, made
of the page's tokens (docs/DESIGN.md).

| Token | Default (media-lab) | Sets |
|---|---|---|
| `--kb-bg`, `--kb-border`, `--kb-radius`, `--kb-pad`, `--kb-gap`, `--kb-max-width` | transparent, `--color-border`, 2px, 4px, 4px, 640px | the tray |
| `--kb-key-height` | 40px (44px on touch) | key height |
| `--kb-key-radius`, `--kb-key-bg`, `--kb-key-fg`, `--kb-key-border`, `--kb-key-hover-border` | 2px, `--color-surface-raised`, `--color-text`, `--color-border`, `--color-border-strong` | char keys |
| `--kb-mod-bg`, `--kb-mod-fg` | `--color-selected`, `--color-text-secondary` | Shift, Backspace, Enter, Space |
| `--kb-active-bg`, `--kb-active-fg`, `--kb-active-border` | accent, on-accent, accent | a lit key (finger, mouse or physical key) |
| `--kb-on-bg`, `--kb-on-fg`, `--kb-on-border` | accent tint | Shift once / locked (locked also changes the glyph) |
| `--kb-font`, `--kb-font-size`, `--kb-font-weight`, `--kb-label-size`, `--kb-glyph-size` | Roboto 16px 400, 12px, 18px | type |
| `--kb-release` | 150ms | fade after release (lighting is instant) |

### Add a skin

1. Make `web/src/keyboard/skins/<id>.css` with only `--kb-*` values under `.kb[data-kb-skin="<id>"]` (per theme with
   `light-dark()`); no real properties, no `!important`, no `url()` or remote fonts (hard rule 1).
2. Import it next to `keyboard.css` and pass `{ skin: '<id>' }` to `KeyboardView`.
3. Keep the minimums: text 4.5:1 on its key, the lit key 3:1 against an unlit key, never colour alone (Shift lock has its
   glyph), keys 44px tall on touch, reduced motion honoured (the page's rule already shortens transitions).
4. Look at it in light and dark, desktop and phone; e2e `desktop keys` and `keyboard tap` must still pass.

### Add a layout (ខ្មែរ NiDA, English)

1. Write `web/src/keyboard/layouts/<id>.json` in the format above. NiDA first row, from `KeysView.kt`:
   `{"id": "chha", "out": {"base": "ឆ", "shift": "ឈ"}, "code": "KeyQ"}`, … Khmer keys get `lang: "km"`, and
   Khmer labels at 15px or more (the renderer's key text is `--kb-font-size`, 16px).
2. Add one line to `layouts/index.ts`.
3. The page decides where a layout's text goes: Sing Khmer keys feed the model; NiDA and English type straight into the
   text (a different `KeyTarget`, no model). That switch (a globe key or a picker) is §7 K3.

## 5. In the playground (W1.1)

| | |
|---|---|
| Toggle | the keyboard button inside the Sing Khmer field (`#kbd-toggle`, `aria-pressed`, tooltip with its shortcut), or ⌘K / Ctrl+K |
| Kept | `localStorage` `khmerophon.keyboard` = `shown` or `hidden` |
| Default | shown on a touch-only device (`pointer: coarse` and `hover: none`): it stands in for the phone's keyboard and behaves like the Android one will (a key at a time, no autocorrect). Hidden with a mouse or trackpad: the real keyboard is faster and the room goes to the suggestions. |
| Phones | while shown the field has `inputmode="none"`, so the phone's own keyboard stays down; hiding it gives the field back `inputmode="text"` |
| Real keys | pressed in the field, they light their on-screen key; Shift and Caps Lock show the shift layer |
| Shortcut keys | Mac (⌘ ⌥, Return, Delete) or Windows & Linux (Ctrl Alt, Enter, Backspace): detected from `navigator.userAgentData.platform`, then `navigator.platform`, then the user agent. The help can show the other platform's keys to compare (a view only: nothing saved, the shortcuts stay this device's). ⌥1…5 / Alt+1…5 match `e.code` (`Digit1`…), since Option+1 types "¡" on a Mac. |

## 6. Privacy

The keyboard never sends, stores or logs keys or text. Its only storage is shown or hidden. Layout files are bundled,
no request.

## 7. Phased plan (later)

| Phase | What | Done when |
|---|---|---|
| K1 (W1.1, now) | headless core, `sing-qwerty` layout, DOM renderer, `media-lab` skin, toggle, physical-key mirroring | this file, e2e `keyboard tap`, `desktop keys` |
| K2 skins | 2–3 more skins, tokens only: *keycap* (raised keys, bottom border), *high contrast* (7:1, thick focus), *compact* (36px keys); a skin picker in the experiment panel, kept in storage | each skin passes the minimums in §4, in both themes |
| K3 layouts | `khmer-nida` and `english-qwerty` files from `KeysView.kt`; a layout switch key (`kind: layout-switch`) and the page routing NiDA / English straight into the text | the three layouts typed in e2e; same key lists as Android |
| K4 extras | long-press alternatives (`alts` per layer, a popup row), number row, symbol pages (`kind: layer`, `to`), row heights | NiDA extras and symbols match `KeysView.kt` |
| K5 Android | the JSON files in Android assets, a Kotlin parser into `KeysView.Key`; golden test on both sides | `KeysView` draws from the shared files |
| K6 polish | key preview bubble on touch, per-key hit areas wider than the drawn key, a sticky keyboard at the bottom on phones | measured: per-key handler time not worse (`node web/scripts/bench-typing.mjs`) |
