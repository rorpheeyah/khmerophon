# On-screen keyboard: headless core, layouts as data, skins

Owner, 2026-12-01 (#10): "Keyboard can have many theme style or layout, but core still work the same. Should make it
headless?" Yes. The web playground's keyboard (W1.1) is built on that split. Owner, 2026-12-02: "switch to native
language keyboard too (Khmer) … symbol and emoji and even for future like sticker or gif": K3 + K4 below add Khmer
(NiDA) and English next to Sing Khmer, a layout switch, symbol pages, long-press alternatives and an emoji panel in a
media-panel frame that stickers and GIFs can plug into later (§8). Owner, 2026-12-03: "Khmer virtual keyboard need
more improvement. It missing a lot of characters. It can be isolate from English or Latin layout": K8 gives ខ្មែរ all
four NiDA levels on screen (a level key like Google's "Ctrl + Alt"), a wide grid with the number row, its own Khmer
pages (digits and punctuation, the lunar dates, Latin symbols) and a coverage test (§3.2). Later the same day (K8b,
owner): "This Khmer symbols are rarely use or never": the lunar date symbols are left out (their page and NiDA's fourth
level), the keys of invisible characters (ZWSP, ZWNJ, ZWJ, NBSP) are blank, and the layout chip left the text field
(§3.2, §3.4). Code: `web/src/keyboard/`.

## 1. The split

```
 layouts/*.json ──parseLayout()──▶ Layout ─┐
                                           ▼
 physical keys ─┐                 ┌─────────────────┐   state: layout, layer, page, shift, pressed, popup
 pointer / tap ─┴──── events ────▶│  KeyboardCore    │──────────────▶ renderer (paints)
                                  │  (no DOM)        │
                                  └─────────────────┘──────────────▶ page (routes and types)
                                    actions: text, backspace, enter, layout, panel
 renderer = keyboard/dom/ (browser, one <button> per key)      skin = CSS custom properties only
 media panel = keyboard/media/ (in place of the keys; providers: emoji now, stickers / GIFs later)
```

| Part | Where | Knows | Does not know |
|---|---|---|---|
| Layout | `web/src/keyboard/layouts/*.json` | pages, rows, keys, widths, layers, labels, what each key types, long-press alternatives, which physical key it mirrors, what the real keys type (Khmer) | how it looks, what happens to the text |
| Core | `web/src/keyboard/core/` | key state (pressed, Shift off / once / lock, Caps Lock, layer, popup), rules (type on release, slide to correct, backspace repeat, double-tap Shift lock, long press), physical-key mirroring and the physical map | the DOM, the page, the model |
| Renderer | `web/src/keyboard/dom/` | builds the keys from the layout, paints the state, the long-press row, turns pointer events into core events, keeps the focus in the field | typing rules, the text |
| Skin | CSS on `.kb[data-kb-skin="<id>"]` | colours, sizes, radius, type, motion | markup, behaviour, words, order |
| Media panel | `web/src/keyboard/media/` | the frame (provider tabs, ABC, backspace), the emoji provider | the keys, the model |
| Page glue | `web/src/ui/onscreen.ts`, `web/src/ui/typing.ts` | the toggle, the layout switch, storage, `inputmode`, routing (§3.4) | key geometry |

The core has no DOM and no timers it cannot be given (`Clock`), so it can run in tests, in a worker, or be ported to
Kotlin line by line. Nothing in the keyboard stores or logs keys: `pressed` lives only while a key is down.

## 2. Core API (`web/src/keyboard/core/keyboard.ts`)

| In | Meaning |
|---|---|
| `physicalDown(e)` / `physicalUp(e)` | a real key (code, key, modifiers, Caps Lock, AltGr). Mirrored; keys held with Ctrl, Alt or ⌘ are shortcuts and do not light (AltGr / Option does in a layout with a physical map) |
| `physicalText(e)` | what the layout's physical map types for that key, or null = let the browser type it (§3.3) |
| `pointerDown(id, key)` / `pointerMove(id, key or null)` / `pointerUp(id)` / `pointerCancel(id)` | mouse, pen or finger on an on-screen key |
| `popupMove(id, index or null)` | the finger over the long-press row: which item (null: away from it) |
| `tap(key)` | press and release in one go (screen reader, tests) |
| `setLayout(layout)` | another layout: letters page, Shift off, nothing held |
| `releaseAll()` | focus left, keyboard hidden |

| Out | Meaning |
|---|---|
| `state.layout` | the layout id |
| `state.layer` | the visible layer: `base` or `shift` on the letters page (Shift held, Caps Lock, or on-screen Shift on), `alt` / `alt-shift` (the level key on, or AltGr / Option held in a layout with a physical map; with Shift), or a symbol layer (`sym`, `sym2`, `num`) |
| `state.page` | the page that layer is on (`letters`, `symbols`; ខ្មែរ: `numbers`, `latin`) |
| `state.shift` | `off`, `once` (next character only), `lock` (two taps within 350 ms) |
| `state.level` | the level key (AltGr), the same three states as Shift (K8) |
| `state.pressed` | key ids lit now; the renderer keeps a key lit at least 100 ms so a quick tap is seen |
| `state.popup` | the long-press row open now: key, items (`{label, name, text}` or `{label, name, layout}`), the item under the finger |
| action `text` | a char key (or a long-press item) typed this text; a key with nothing on the layer shown (`""`) types nothing and leaves Shift and the level as they are |
| action `backspace` | on press, then every 60 ms after 400 ms held |
| action `enter` | |
| action `layout` | the globe key: `to: null` = the next layout; from its long press, `to` = a layout id |
| action `panel` | a panel key: `to` = the panel (`emoji`) |

Rules: a char key types on release, the key under the finger then (slide to correct), sliding off the keyboard types
nothing. Held 450 ms, a key with alternatives opens them in a row above it, the first one chosen; sliding picks
another (the row extends to both sides; the finger is held while the row is open, so sliding past its edge, even above
the keyboard, still chooses), letting go types it, sliding well above or below the row types nothing. One row at a
time: a second finger closes an open row without typing and cancels a long press still waiting. A layer key shows its layer until another layer key (symbol pages stay up while you type
several symbols; Shift and the level are reset). The level key works like Shift: once = the next character only, twice
within 350 ms = locked, a third tap = off. `setLayout()` with another variant of the same layout (its wide grid, or
back) keeps the page, Shift and the level. A physical key lights the key that types the same character on the visible page
(so AZERTY or Dvorak light the right key; in Khmer, the character of the physical map), else the key whose `code`
matches. Caps Lock is Latin: in a layout with a physical map it neither shows nor types the shift layer.

## 3. Layout data format, `khmerophon-layout/1`

One JSON file per layout. Example (`web/src/keyboard/layouts/khmer-nida.json`, abridged):

```json
{
  "format": "khmerophon-layout/1",
  "id": "khmer-nida",
  "name": "Khmer (NiDA)",
  "short": "ខ្មែរ",
  "lang": "km",
  "layers": ["base", "shift", "alt"],
  "rows": [
    [{ "id": "q", "from": "physical", "code": "KeyQ", "alts": { "base": ["ៜ"], "shift": ["ៜ"] } }, "…",
     { "id": "o", "from": "physical", "code": "KeyO", "alts": { "base": ["ឱ", "ឲ", "ឳ"], "shift": ["ឱ", "ឲ", "ឳ"] } }, "…"],
    "…",
    [{ "id": "symbols", "kind": "layer", "to": "num", "label": "១២៣", "name": "Khmer digits and punctuation", "width": 1.5 },
     { "id": "layout", "kind": "layout-switch" },
     { "id": "level", "kind": "level", "label": "Alt", "name": "AltGr", "width": 1, "code": ["AltRight", "AltLeft"] },
     { "id": "slash", "from": "physical", "code": "Slash" },
     { "id": "space", "from": "physical", "code": "Space", "label": "ខ្មែរ", "name": "Space", "width": 3 },
     { "id": "period", "from": "physical", "code": "Period", "alts": { "base": ["៕", "៖", "ៗ", "?", "!"] } },
     { "id": "emoji", "kind": "panel", "to": "emoji", "name": "Emoji" },
     { "id": "enter", "kind": "enter", "width": 1.5, "code": ["Enter", "NumpadEnter"] }]
  ],
  "wide": { "minWidth": 680, "rows": [["… the number row …"], "…"] },
  "pages": [
    { "id": "numbers", "layers": ["num"], "rows": [
      [{ "id": "num-1", "out": "១", "alts": ["1", "៱"] }, "…"],
      [{ "id": "num-phnaek-muan", "out": "៙" }, "…", { "id": "num-blank-1", "out": "" }, "…"], "…"] },
    { "id": "latin", "layers": ["sym", "sym2"], "rows": ["…"] }
  ],
  "physical": {
    "levels": ["base", "shift", "alt", "alt-shift"],
    "system": ["1780-17FF", "19E0-19FF"],
    "keys": { "Digit1": ["១", "!", "", "៱"], "KeyQ": ["ឆ", "ឈ", "ៜ"], "…": [] }
  }
}
```

| Field | Required | Meaning |
|---|---|---|
| `format` | yes | `khmerophon-layout/1`; a breaking change gets `/2` |
| `id`, `name`, `lang` | yes | `lang` is what it types: `km-Latn` Sing Khmer, `km` Khmer script, `en` |
| `short` | no (K3) | the indicator's short name (`Sing`, `ខ្មែរ`, `EN`); default `name` |
| `description` | no | one line |
| `layers` | yes | the letters page's layers; `layers[0]` is the base; a layer named `shift` is what Shift shows; `alt` what the level key (or AltGr held) shows, `alt-shift` the two together (K8) |
| `rows` | yes | the letters page's rows of keys, top to bottom |
| `pages` | no (K4) | more pages, each `{id, layers, rows}` (a symbol page); its layers share its rows, like base and shift; layer names are unique across pages |
| `physical` | no (K3) | what the real keys type, for a layout the browser cannot type itself (§3.3) |
| `wide` | no (K8) | `{minWidth, rows}`: the letters page for a wide keyboard (NiDA's full grid with the number row), shown instead of `rows` while the keyboard's container is `minWidth` CSS px wide or more; same layers, same `pages`, its own key ids (they may repeat the phone rows' ids: one variant at a time). `parseLayout()` returns it as `Layout.wide` (`variant: "wide"`) |
| key `id` | yes | unique in the layout (all pages); the renderer, tests and highlights use it |
| key `kind` | no | `char` (default), `shift`, `level` (K8: the AltGr level, label default "AltGr"), `backspace`, `enter`, `gap` (empty room), `layer` (K4), `layout-switch` (K3), `panel` (§8) |
| key `out` | char keys | text per layer (`{"base": "q", "shift": "Q"}`), or one string for every layer; a layer left out types the page's first layer's text; `""` on a layer = nothing there (the key shows blank, is named "blank", types nothing); `""` for every layer = a blank key, kept for the grid's shape (K8b) |
| key `from` | no (K8) | `"physical"`: `out` per layer from the layout's `physical` table, row `code` (its first), a layer named like a level (`base`, `shift`, `alt`, `alt-shift`) taking that level; an `out` given too overrides layers. One table, so the on-screen keys can never disagree with the real ones |
| key `label` | no | what the key shows, per layer; default `out`, a combining mark on a dotted circle (`◌ិ`, K8) (special keys draw a glyph; layer keys need one) |
| key `name` | no | accessible name, one string or per layer (K8); default: the renderer names a char key by what it types (§4), other keys by their label or kind |
| key `code` | no | `KeyboardEvent.code`(s) of the physical key it mirrors (highlight only) |
| key `width` | no | key units, default 1; keep every row of a page the same total (10 for Latin, 11 for Khmer) so columns line up |
| key `repeat` | no | repeats while held (backspace) |
| key `alts` | no (K4) | char keys: long-press alternatives, a list for every layer or `{layer: list}`; an item is the text, or `{out, label, name}` (its own label and name: ។ល។ "khan lo khan (et cetera)") |
| key `to` | layer, panel keys | the layer to show (per layer: the `=\<` key on `sym` goes to `sym2`, on `sym2` back to `sym`), or the panel to open (`emoji`) |

`parseLayout()` checks a file (unique ids across pages, a first-layer `out` on every char key, widths in (0, 10], known
layers, `to` naming a known layer, alternatives only on char keys, the physical table's shape, `from` naming a row the
table has, `wide` with a `minWidth`) and throws a
`LayoutError` naming the first problem; it fills every default so readers get one shape (`Layout.pages`,
`Layout.layerPage`, `Key.alts`, `Key.to`, `Key.page`).

**Compatibility.** Every K3 / K4 / K8 addition is optional and every file written for W1.1 parses and means the same
(K8 changes one look: a label that starts with a combining mark gets its dotted circle). A
reader from before K3 rejects the new kinds with a `LayoutError` (it fails loudly, it never misreads), so the format
stays `/1`. A change that would change the meaning of an existing file gets `/2`.

### 3.1 The layouts shipped

| Layout | `lang` | Letters page | Pages | Types into |
|---|---|---|---|---|
| `sing-qwerty` Sing Khmer | `km-Latn` | QWERTY 10 / 9 / 7, bottom: `?123` 🌐 `,` space `.` (long press `? ! "`, owner ok 2026-12-02) 😊 ⏎ | symbols `sym`, `sym2` (10 / 10 / 7) | the model (§3.4) |
| `khmer-nida` Khmer (NiDA) | `km` | three levels (plain, Shift, Alt; NiDA's fourth, the lunar dates, left out: K8b). Phone: 11 / 11 / 8, bottom: `១២៣` 🌐 Alt ៊ space ។ 😊 ⏎; wide (≥ 680 px): NiDA's full grid, 13 + 13 + 11 + 10 keys and two Alt keys (§3.2) | its own: `numbers` (Khmer digits, punctuation, signs, ៙ ៚, two blank keys), `latin` (`sym`, `sym2`: Latin symbols) | the text, no model |
| `english-qwerty` English | `en` | QWERTY like Sing Khmer, accented letters on a long press (`e`: è é ê ë ē ė ę …) | as Sing Khmer | the text, no model |

Bottom row on every layout: symbols, the globe (layout switch), a mark, space (its label is the layout's name: the
indicator on the keys), a mark, emoji, Enter (ខ្មែរ adds its level key; its wide grid has Enter where a real keyboard
has it). The Latin symbol pages follow the common phone arrangement (digits; `@ #
$ _ & - + ( ) /`; `* " ' : ; ! ?`; and a second page), with alternatives on digits (`¹ ½ ⅓ ¼ ⅛`), `$` (`៛ € £ ¥ ¢`),
quotes and brackets.

### 3.2 Khmer NiDA: three levels, phone rows, the wide grid, its own pages

**Source.** The NiDA Khmer Unicode keyboard (National ICT Development Authority, Cambodia, 2005), four levels per key:
plain, Shift, AltGr, Shift + AltGr. The table in `physical.keys` is that standard key for key; it was written for this
repo from the standard and checked against two public implementations of it, the X.Org `symbols/kh` file (NiDA layout,
2005) and macOS's Khmer layout as recorded in Unicode CLDR 43 (`keyboards/osx/km-t-k0-osx.xml`); nothing is copied from
the upstream Android app (owner decision 2026-12-02). One choice where the two differ: **Space** types a space, Shift +
Space a zero-width space (ZWSP), AltGr + Space a no-break space, as on macOS; X.Org's NiDA puts ZWSP on plain Space.
Khmer writes no spaces between words, but a ZWSP is invisible and a keyboard where Space shows nothing reads as broken.
Owner approved, 2026-12-02 (K1); undone by K8b: Space types a space on every level. K8 (2026-12-03) compared the table key by key with the owner's screenshots of Google's
NiDA keyboard (reference only, not in the repo) and took its three AltGr extras the table lacked: AltGr + A `+`,
AltGr + S `-`, AltGr + `-` `×` (was a Latin `x`).

**Left out (K8b, owner, 2026-12-03).** "This Khmer symbols are rarely use or never": the lunar date symbols ᧠…᧿
(U+19E0–U+19FF) are gone from the screen and the real keys, with their page and NiDA's fourth level on the letters;
the real keys keep the fourth level only on the digits, the lunar digits ៰…៹ (Shift + AltGr + 1…0), which are also on
the digits' long press. "for like zwsp zwj ... character; make key blank no action no label": no key types ZWSP,
ZWNJ, ZWJ or NBSP. Where ZWNJ and ZWJ were on the numbers page there are two blank keys (`"out": ""`: no label,
named "blank", type nothing); AltGr + `` ` `` and AltGr + 1 are blank on the wide grid and type nothing on the real
keys; the space bar types a space on every level, says `ខ្មែរ` and has no long press. The coverage test checks both.

**The independent vowels first on Alt (K8b, owner, 2026-12-03).** "Khmer Independent Vowels ឥ, ឦ, ឧ, ឩ, ឪ, ឫ, ឬ,
ឭ, ឮ, ឯ, ឰ, ឱ, ឳ: these should be prioritize and fill gap when Alt", then "prioritize basic before others rare. move it
as first row or position. others rare place somewhere else left".

| Alt level | Row 1 (Q … `[`) | Row 2 (A … `'`) | Row 3 (Z … M) |
|---|---|---|---|
| phone rows (an `out` for `alt` on each key, over the physical table) | ឥ ឦ ឧ ឩ ឪ ឫ ឬ ឭ ឮ ឯ ឰ | ឱ ឳ, then the rarer ones: ឨ ឝ ឞ ៜ ៝ + - ៖ ៈ | empty (`,` stays `,`) |
| wide grid and real keys (the physical table) | NiDA: ៜ ៝ ឯ ឫ ឨ **ឥ ឧ** ឦ ឱ ឰ ឩ | + - · **ឬ ឭ ឮ ឪ** ឝ **ឳ** ៖ ៈ | NiDA: ឞ on B |

The phone rows take the owner's order: the 13 vowels in Unicode order, first. The wide grid and the real keys keep
NiDA's places, so a NiDA typist's AltGr still works as taught; the seven vowels NiDA lacks there fill its empty AltGr
keys (bold). A real key lights the on-screen key that types the same character, so AltGr + E (ឯ) lights P on the
phone rows. The long presses (ុ: ឧ ឩ ឪ, ល: ឮ ឭ, …) stay.

**Three levels on screen (K8, K8b).** The letters page has the layers `base`, `shift` and `alt` (AltGr), and every
letter key takes them from the physical table (`"from": "physical"`), so the screen and the real keys cannot disagree.
(K8 had the standard's fourth, `alt-shift`, the lunar dates, until K8b.) The level key **Alt** (Google's "Ctrl + Alt";
AltGr on Windows and Linux, Option on a Mac) shows `alt`, Shift with it too: once for one character, twice quickly
locked (its label underlined), a third tap off, like Shift. Holding AltGr / Option on the real keyboard shows the same layer. A key with nothing on a level (NiDA
has no AltGr + D) is drawn empty, named "blank", and types nothing. Combining marks (vowel signs, ់ ្ ៌ …) are drawn on
a dotted circle (◌ិ), and every key is announced by what it types, by its Unicode name ("vowel sign i", "independent
vowel qe", "symbol muoy koet"; `web/src/keyboard/charnames.ts`), not by its picture.

**Two variants of the letters page.** The page picks one by the room its container has (`ui/onscreen.ts`, a
ResizeObserver): the wide grid from 680 px, back to the phone rows only under 648 px (32 px of slack, more than a
scrollbar: the taller grid can bring one, and the two must not flip back and forth). A swap keeps the page, Shift and
the level.

| Variant | When | Rows (units) |
|---|---|---|
| phone rows | container under 680 px: every phone, a narrow window | 11 columns: ឆ…ៀ (Q…`[`), ា…់ (A…`'`), ⇧ ឋ…ុំ ⌫ (Z…`,`), `១២៣` 🌐 **Alt** ៊ space ។ 😊 ⏎; keys 26.6 px wide and 44 px tall on a 375 px phone |
| wide grid | container 680 px or more: desktop | NiDA's full grid, 15 units: `« ១ … ០ ឥ ឲ ⌫`; (gap) `ឆ … ៀ ឪ ឮ`; `១២៣ ា … ់ ⏎`; `⇧ ឋ … ុំ ។ ៊ ⇧`; `🌐 Alt space Alt 😊` (both Alt keys, as Google). Tray up to 880 px |

Why the phone rows: on a 375 px phone the keyboard is 343 px wide (16 px page margins), so NiDA's 13 columns would be
22 px wide, under the 24 px WCAG 2.2 minimum target; ten columns (the Latin layouts) would drop ៀ ើ ់ ុំ, among the most
typed signs. Every NiDA key keeps its place relative to the others, so a NiDA typist's fingers find the same letters,
and the four rows match the Latin layouts' height (switching never moves the page). What did not fit moved:

| Left out of the phone rows | Now |
|---|---|
| `]` ឪ / ឧ / ឳ | long press on ុ (ឧ ឩ ឪ) and ោ (ឱ ឲ ឳ) |
| `\` ឮ / ឭ / `\` | long press on ល (ឮ ឭ); `\` on the Latin page |
| `-` ឥ / ៌ / ×, `=` ឲ / = / ៎ | ឥ on ិ's long press (ឥ ឦ), ឲ on ោ's; ៌ ៎ on the numbers page and ់'s long press; × = on the Latin page |
| number row, every level (១…០; ! ៗ " ៛ % ៍ ័ ៏ ( ); @ ៑ $ € ៙ ៚ * { }; ៱…៰) and `` ` `` (« ») | the **numbers** page (`១២៣`): ១…០ (a long press: the Latin digit and the lunar digit ៱…៰), ៗ, ។ ៕ ៖ ៛ « » ( ) % - /, ៙ ៚, the signs ៍ ័ ៏ ៌ ៎ ៑; ! " @ $ € * { } on the Latin page |

**ខ្មែរ's own pages (K8), apart from the Latin layouts' pages.** Sing Khmer and English keep their `symbols` page as it
was; ខ្មែរ no longer shares that design.

| Page | Reached by | Keys |
|---|---|---|
| `numbers` (layer `num`) | `១២៣` on the letters page (phone: bottom left; wide: row 3 left) | ១ ២ ៣ ៤ ៥ ៦ ៧ ៨ ៩ ០ ៗ / ។ (long press ។ល។) ៕ ៖ ៛ « » ( ) % - / / ៙ ៚ ◌៍ ◌័ ◌៏ ◌៌ ◌៎ ◌៑ (blank) (blank) ⌫ / `កខគ` 🌐 `#+=` space 😊 ⏎ |
| `latin` (layers `sym`, `sym2`) | `#+=` on the numbers page | `sym`: 1…0 % / @ # $ & * - + = ( ) / / `=\<` ! ? , . : ; " ' ⌫; `sym2`: ~ (grave accent) \| • √ π ÷ × ¶ ∆ ^ / € £ ¥ ¢ ° _ { } [ ] \\ / `?123` © ® ™ < > … ‰ § ⌫ |

**Coverage (automated).** `node web/scripts/keyboard-coverage.mjs` drives the real core (every page, every Shift /
level state the keys reach, every long press, and the physical table at every level) and fails when an assigned code
point of U+1780–U+17DD, U+17E0–U+17E9, U+17F0–U+17F9 or U+19E0–U+19FF cannot be typed, when one left out can, when
ZWSP / ZWNJ / ZWJ / NBSP can be typed (K8b), when a page's rows differ in width, or when a key has no name but its
picture. 146 code points are assigned there; 38 are left out on purpose (32 of them the lunar date symbols, K8b), so
the target is 108 (140 before K8b).

| Surface | Before K8 | After K8 | After K8b |
|---|---|---|---|
| on screen, phone rows | 107 / 140 (no lunar dates ᧠…᧿, no ឨ, no ZWNJ / ZWJ) | 140 / 140, ZWSP ZWNJ ZWJ | 108 / 108, no invisible character |
| on screen, wide grid | (none) | 140 / 140, ZWSP ZWNJ ZWJ | 108 / 108, none |
| physical keys | 140 / 140 | 140 / 140 | 108 / 108, none |

| Left out | Why |
|---|---|
| ឣ U+17A3, ឤ U+17A4 | deprecated by Unicode (write អ, អា) |
| U+17B4, U+17B5 (inherent vowels) | invisible, for phonetic transcription only; Unicode discourages them in text |
| ᧠…᧿ U+19E0–U+19FF (32), the lunar date symbols | rarely or never used (owner, K8b) |
| ៓ U+17D3 bathamasat | discouraged; lunar dates are written with ᧠…᧿ (left out too) |
| ៘ U+17D8 beyyal | discouraged; its spelling ។ល។ is on the long press of ។ |
| **Kept although discouraged:** ឨ U+17A8 | an obsolete ligature of ឧក, kept where NiDA has it (AltGr + T), for old texts |

**Differences from Google's NiDA keyboard** (the owner's four screenshots: plain, Shift, Ctrl + Alt, and Caps Lock,
which shows the Shift level). Plain, Shift and Ctrl + Alt match key for key, including the dotted circles; what differs:

| Google | Khmerophon | Why |
|---|---|---|
| Space types a ZWSP ("ចន្លោះមើលមិនឃើញ"), Shift + Space a space | a space on every level, no ZWSP or NBSP | owner, K8b (K1 had Shift + Space = ZWSP, AltGr + Space = NBSP) |
| no fourth level on screen | none either; Shift + Alt shows the Alt level | owner, K8b: the lunar dates are rarely or never used |
| Ctrl + Alt: NiDA's places, Y, U, F, G, H, J, L empty | phone: the 13 common independent vowels first (top row), the rarer ones after; wide grid: NiDA + ឥ ឧ ឬ ឭ ឮ ឪ ឳ in its gaps | owner, K8b |
| a Caps Lock key (shows the Shift level) | none; Caps Lock does nothing in ខ្មែរ | Caps Lock is Latin (K3); the wide grid has `១២៣` there |
| "Ctrl + Alt" | "Alt" | one short label for Ctrl + Alt, Right Alt and a Mac's Option (the help and the name say AltGr) |
| ZWJ / ZWNJ drawn as ⇔ / ⇹ | blank keys: no label, type nothing | owner, K8b |
| no Enter, emoji, layout switch, pages | Enter, emoji, 🌐 and the Khmer pages | a phone-style keyboard for the playground |
| one 13-column grid | the phone rows under 680 px | 44 px keys on a phone (above) |

### 3.3 Physical keys (`physical`)

A layout the browser cannot type itself carries its real-key table: `levels` names the columns (`base`, `shift`,
`alt`, `alt-shift`), `keys` maps a `KeyboardEvent.code` to the text per level ("" = nothing), `system` lists code point
ranges of its script. `KeyboardCore.physicalText(e)` returns:

- null for a shortcut (⌘, or Ctrl / Alt without the third level), a key the table does not have (Enter, arrows), and a
  key whose character is in `system` (the person has the system's own Khmer layout on: its character goes in as typed);
- "" for a key the table has with nothing on the level held: the key is taken and types nothing (Option + D on a Mac
  must not put "∂" into Khmer text);
- else the text at the level held: Shift, the third level = AltGr on Windows and Linux (Windows sends Ctrl + Alt; Ctrl
  + Alt works on both), **Right Alt alone** (K8: a US system layout reports it as a plain Alt, not AltGr; the adapter
  tracks its keydown / keyup) or Option on a Mac, on every key, digits too (Option / AltGr + 2…5 = @ ៑ $ €; + 1
  nothing, K8b), and Shift + the third level = the fourth, on the digits only (the lunar digits ៰…៹; K8b left the lunar
  dates out). Choosing a suggestion moved to Alt /
  Option + ← → (owner, 2026-12-02), so nothing else claims those keys.

While AltGr / Option is held, the on-screen keyboard shows the `alt` layer (with Shift too), as it shows `shift`
while Shift is held; only in a layout with a physical map (in Sing Khmer and English Option / Alt stays a shortcut key).

Not checked on hardware (headless tests send key events, not the system's, and never trigger browser shortcuts):
- Option + E, I, U, N and ` are dead keys on a US Mac; the keydown is cancelled, but whether macOS still starts a
  composition needs a real Mac keyboard.
- Alt + ← on Windows and Linux: while no suggestion chips show, the page leaves it alone, so the browser goes Back:
  to an earlier view of this page (Parity check, Licences: the text is kept) or off the page (the text lives only in
  memory and is lost); while chips show, the page cancels it to choose a suggestion. That the cancel really stops
  Back, and that Alt + ← with no chips reaches the browser, needs a real Windows or Linux browser.
- Firefox on a Mac reports every Option press as AltGr: Option + ← →, Option + 1…5 in Sing Khmer (typing nothing)
  and the Khmer third level are written for that (the AltGr check applies off the Mac only), but e2e runs Chromium only.

So a US, French or Dvorak keyboard types NiDA by position, and a system Khmer layout keeps working. Sing Khmer and
English have no table: the browser types the system's letters (one exception: Alt / Option + 1…5 type nothing in Sing
Khmer, owner decision K7, §5).

### 3.4 Switching and routing (the page)

| | |
|---|---|
| Switch | the globe key (next layout; a long press lists them all, the one in use chosen) or ⌘⇧Space (Mac) / Ctrl+Shift+Space (Windows, Linux). Not ⌃Space, ⌃⌥Space, Win+Space, Ctrl+Shift alone or Alt+Shift: those are the systems' own input-source switches and stay theirs |
| Order | Sing Khmer → Khmer (NiDA) → English → Sing Khmer (`layouts/index.ts`) |
| Indicator | the field's label (`SING KHMER`, `KHMER (NIDA)`, `ENGLISH`), the space bar's label, a polite live-region line on a switch ("Keyboard: English"), `data-layout` on `#kbd` (shown or hidden). No chip in the field since K8b (owner, 2026-12-03); the #collect form keeps its own |
| Kept | for this page only, in memory: every visit opens in Sing Khmer (owner bug report 2026-12-02: a Khmer or English layout kept across visits opened the next visit without Khmer suggestions, and on a Mac or PC that read as a broken keyboard). Nothing is stored; `localStorage` `khmerophon.layout`, where earlier versions kept the id, is removed at start (try / catch) |
| Way back | in Khmer and English the #1 slot says "Khmer suggestions work in Sing Khmer" and the empty suggestion row has a "Switch to Sing Khmer" button (`#to-sing`, one tap from either layout; the field keeps the focus) and, with a hardware keyboard, the shortcut: "or ⌘⇧Space" from English, "or ⌘⇧Space twice" from Khmer |
| Applies to | the on-screen keys and the real ones, keyboard shown or hidden |

Where the keys go is the page's choice (`KeyRouting.targetFor(layout)` in `ui/onscreen.ts`):

| Layout `lang` | `KeyTarget` | Keys | Real keys and a phone's own keyboard |
|---|---|---|---|
| `km-Latn` (Sing Khmer) | `TypingView` | into the Latin field; the rules of §5 (marks and Enter insert the #1 or the one chosen with Alt + ← →, Space in an empty field goes into the text) | the same, as W1.1 |
| `km`, `en` | `DirectTarget` | straight into the text at its end, no model; Enter = a new line; Backspace = one code point (a Khmer cluster is typed a code point at a time), a whole emoji | Khmer: the physical map; anything typed into the field (a system layout, a phone keyboard's word, a paste) is moved into the text and the field stays empty |

Leaving Sing Khmer with Latin still typed puts it in first, as its #1 (like Enter). An emoji is text from a panel:
in Sing Khmer the Latin's #1 goes in before it, like a mark.

**Word suggestions hook** (`web/src/keyboard/suggest.ts`). Khmer and English have no suggestions yet: any word list
needs its source and licence decided first (CLAUDE.md rule 6). A later lane registers a `WordSuggester` for a language
(`registerWordSuggester('km', s)`); after every direct key the typing view asks it for words for the word before the
caret (`lastWord()`: the browser's word segmenter, which knows Khmer word boundaries), shows them in the suggestion row
(dropping a late answer for older text), and a pick replaces that word. A suggester must not send, store or log what it
is given.

### 3.5 Sharing with a new Android app

Owner decision 2026-12-02: the mobile app will not reuse the upstream author's Android source (`android/` is
reference only; nothing is copied from `KeysView.kt` or any upstream file). A future Khmerophon Android keyboard is
new code that reads **the same JSON files** from its assets:

| Web | New Android app (plan) |
|---|---|
| `layouts/*.json`, `khmerophon-layout/1` | the same files in `app/src/main/assets/layouts/`, copied by the build from `web/src/keyboard/layouts/` (one source) |
| `parseLayout()` | a small Kotlin parser with the same checks and defaults, into data classes (`Layout`, `Page`, `Key`, `Alt`) |
| `KeyboardCore` (no DOM, injectable `Clock`) | a Kotlin port of the same state machine: Shift once / lock, layers and pages, long press, backspace repeat, physical map |
| `keyboard/dom/` renderer | its own renderer (one Canvas or Compose), drawing the same rows, widths and labels |
| `KeyRouting` | the input method service: Sing Khmer to the model, Khmer and English committed straight to the `InputConnection` |
| media panel, providers | the same provider split (emoji now; stickers and GIFs later, Android's image-insertion API) |
| `emoji-data.json` | the same file, or Android's own emoji list |

A golden test parses every layout file on both sides and compares the parsed key lists (ids, kinds, outputs per layer,
alternatives, widths, physical table), so the two can never drift.

## 4. Renderer and skins (`web/src/keyboard/dom/`)

`new KeyboardView(host, core, { skin })` builds `.kb > .kb-keys > .kb-page[data-page] > .kb-row >
button.kb-key[data-key][data-kind]` (every page; only the visible layer's page is shown), and on a new layout (or
another variant of it) builds again. It paints with `data-layer`, `data-page`, `data-layout`, `data-variant` (`wide`)
and `lang` on the root, `data-pressed` on lit keys, `data-shift` / `data-level` + `aria-pressed` on Shift and the level
key ("AltGr, locked"), `data-blank` + `aria-disabled` on a key with nothing on the layer shown, `data-word` on a key
whose label is a word (Alt, Sing Khmer: drawn in the UI font, bundled Roboto, smaller), `data-alts` and
`aria-haspopup="listbox"` on keys with alternatives, and the
long-press row as `.kb-popup > .kb-alt[data-selected]` (`role=listbox` / `option`; the chosen one is not announced yet:
K4b). Keys are not in the tab order and never take the
focus (mousedown is cancelled), so the field keeps its caret. The keys have `touch-action: none`: a finger that drifts
slides to the next key instead of scrolling the page and cancelling the key. A letter key's accessible name follows the
visible layer: the file's name for that layer, else what it types by Unicode name where `keyboard/charnames.ts` has one
(Khmer and Khmer Symbols, the invisible spaces and joiners: "vowel sign i" for ◌ិ, "zero width non-joiner"), else what
it shows ("Q" on shift); a blank key is "blank". The names are English: in a layout that is not, the key carries
`lang="en"` and its cap the layout's language, so a screen reader with a Khmer voice does not read "vowel sign i" in
Khmer; the long-press items likewise. The special keys' glyphs (`dom/glyphs.ts`: shift, shift lock, backspace, enter, globe,
emoji face) are drawn for this project, no third-party source.

Shrink to fit (2026-12-03, after ZWNJ overflowed its key at 375px in Linux Chromium): each key is a size container
(`container-type: inline-size`) and its cap carries the label's width in em (`--kb-cap-em`), so CSS draws the label at
its size or smaller, at most `--kb-cap-fit` (0.85) of the key's inner width, never under `--kb-cap-min` (Khmer 15px,
DESIGN.md §1; Latin word labels no minimum). The width comes in two steps: a canvas measure in the cap's own computed
font (style, weight, family, letter-spacing; no layout), then, before the next frame after a label is first drawn, its
drawn width over its drawn size (one layout read): what counts, since a platform may draw small text wider than a linear
measure says (headless Linux Chromium hints glyph advances: ZWNJ at 9px drew 6 % wider, 0.903 of its key). A label more
than 0.5 % off is fitted again, one more pass at the size that chose; again when the keys change width or a web font
arrives (`document.fonts`). Tested by making the canvas measure 7 % low: every label still lands at 0.85. At 375px ZWNJ
is drawn at about 10px, ◌ោ about 16px; the phone row's ១២៣ key is 1.5 wide (Alt 1) so ១២៣ fits at 15px. Only Shift + ;
(◌ោះ), held at the 15px minimum, fills its key under 390px: to its border at 360px, past it by about 2px at 320px. The
e2e checks every label of every page it shows against the key's exact inner width: 10 % to spare (one held at 15px:
inside its border), word labels in a bundled font (Chrome DevTools `CSS.getPlatformFontsForNode`). Since K8b no key
shows a Khmer Symbol (᧠–᧿, which Kantumruy Pro lacks) and no word sits on a letter-sized key.

A skin is CSS custom properties only, scoped to its id. `keyboard.css` holds the defaults: the `media-lab` skin, made
of the page's tokens (docs/DESIGN.md).

| Token | Default (media-lab) | Sets |
|---|---|---|
| `--kb-bg`, `--kb-border`, `--kb-radius`, `--kb-pad`, `--kb-gap`, `--kb-max-width`, `--kb-max-width-wide` | transparent, `--color-border`, 2px, 4px, 4px, 640px, 880px (a wide variant) | the tray |
| `--kb-key-height` | 40px (44px on touch) | key height |
| `--kb-key-radius`, `--kb-key-bg`, `--kb-key-fg`, `--kb-key-border`, `--kb-key-hover-border` | 2px, `--color-surface-raised`, `--color-text`, `--color-border`, `--color-border-strong` | char keys |
| `--kb-mod-bg`, `--kb-mod-fg` | `--color-selected`, `--color-text-secondary` | Shift, Backspace, Enter, Space, layer, globe, emoji |
| `--kb-active-bg`, `--kb-active-fg`, `--kb-active-border` | accent, on-accent, accent | a lit key (finger, mouse or physical key), the chosen alternative |
| `--kb-on-bg`, `--kb-on-fg`, `--kb-on-border` | accent tint | Shift and the level key once / locked (locked also changes Shift's glyph, underlines the level key's label), the open panel tab |
| `--kb-font`, `--kb-font-size`, `--kb-font-weight`, `--kb-label-size`, `--kb-mod-font-size`, `--kb-glyph-size`, `--kb-word-size` | Roboto 16px 400, 12px, 14px, 18px, 12px | type (`--kb-word-size`: a word on a letter-sized key; none since K8b) |
| `--kb-font-km`, `--kb-font-size-km`, `--kb-label-size-km` | Kantumruy Pro, 18px, 15px | a Khmer layout (`.kb[lang="km"]`): keys, then space / layer labels (never under 15px) |
| `--kb-cap-fit`, `--kb-cap-min` | 0.85, 0px (Khmer: `--kb-label-size-km`, word labels 0px) | shrink to fit: a label takes at most 0.85 of its key's inner width, never under the minimum (shrink to fit, above) |
| `--kb-popup-bg`, `--kb-popup-border`, `--kb-popup-shadow` | `--color-surface-raised`, `--color-border-strong`, `--shadow-overlay` | the long-press row |
| `--kb-hint` | `--color-text-muted` | the dot on a key with alternatives |
| `--kb-media-min-height`, `--kb-emoji-size`, `--kb-emoji-cell`, `--kb-emoji-font` | 256px, 26px, the key height, the system emoji fonts | the media panel (§8) |
| `--kb-release` | 150ms | fade after release (lighting is instant) |

### Add a skin

1. Make `web/src/keyboard/skins/<id>.css` with only `--kb-*` values under `.kb[data-kb-skin="<id>"]` (per theme with
   `light-dark()`); no real properties, no `!important`, no `url()` or remote fonts (hard rule 1).
2. Import it next to `keyboard.css` and pass `{ skin: '<id>' }` to `KeyboardView`.
3. Keep the minimums: text 4.5:1 on its key, the lit key 3:1 against an unlit key, never colour alone (Shift lock has its
   glyph), keys 44px tall on touch, Khmer labels 15px or more, reduced motion honoured (the page's rule already shortens
   transitions).
4. Look at it in light and dark, desktop and phone, with each layout; e2e `desktop keys`, `keyboard tap` and `layouts`
   must still pass.

### Add a layout

1. Write `web/src/keyboard/layouts/<id>.json` in the format above, from a public standard or our own design (its source
   and licence in `docs/ATTRIBUTION.md` first, rule 6). Keep the bottom row (symbols, globe, space with the layout's name,
   emoji, Enter), every row of a page the same width, 44px keys on a 375 px phone (11 columns at most), labels in a
   font the page bundles.
2. Add one line to `layouts/index.ts` (the switch order).
3. Its `lang` decides the routing (§3.4); a script the browser cannot type gets a `physical` table.
4. An e2e step that types a word with it.

## 5. In the playground

| | |
|---|---|
| Toggle | the keyboard button inside the field (`#kbd-toggle`, `aria-pressed`, tooltip with its shortcut), or ⌘K / Ctrl+K |
| Layout | the globe key, or ⌘⇧Space / Ctrl+Shift+Space (§3.4); the field's label names it (no chip in the field since K8b) |
| Kept | `localStorage` `khmerophon.keyboard` = `shown` or `hidden`; the layout only for the page (§3.4) |
| Default | shown on a touch-only device (`pointer: coarse` and `hover: none`): it stands in for the phone's keyboard and behaves like a phone keyboard (a key at a time, no autocorrect). Hidden with a mouse or trackpad: the real keyboard is faster and the room goes to the suggestions. Layout: Sing Khmer |
| Phones | while shown the field has `inputmode="none"`, so the phone's own keyboard stays down; hiding it gives the field back `inputmode="text"` |
| Real keys | pressed in the field, they light their on-screen key; Shift and Caps Lock show the shift layer; in Khmer they type NiDA (§3.3), and AltGr / Option held shows its third level (with Shift too) |
| Shortcut keys | Mac (⌘ ⌥, Return, Delete) or Windows & Linux (Ctrl Alt, Enter, Backspace): detected from `navigator.userAgentData.platform`, then `navigator.platform`, then the user agent. The help can show the other platform's keys to compare (a view only: nothing saved, the shortcuts stay this device's). Alt / Option + ← → choose a suggestion (the chosen chip gets an accent ring and is read out as "2 of 6: …"; Enter or a mark inserts it; a new list, a stale one or an insert drops the choice, and a choice the model can no longer give falls back to the #1), taken while the suggestion row shows chips (fresh or not: on Windows Alt + ← is Back), so word-by-word moves (Mac) and Back / Forward keep working when there is no row; they replaced Alt+1…5 (owner, 2026-12-02) so Option / AltGr + 1…5 type NiDA's third level in Khmer. The help lists the layout switch, the Khmer third level (⌥ / AltGr) and Alt / Option + 1…5 (nothing in Sing Khmer) |
| Alt / Option + 1…5 | Sing Khmer: type nothing (owner decision K7, 2026-12-02: "Type nothing"), so what a Mac gives there (¡ ™ £ ¢ ∞ on the US layout; on other layouts other characters, some of them ordinary: # on a UK Mac's Option + 3, [ on a German Mac's Option + 5, which Sing Khmer now refuses too) never reaches the text or the model. Matched by the physical key (`e.code` Digit1…Digit5), Alt / Option held, with or without Shift, never with Ctrl, ⌘ or (off a Mac) AltGr, where a system layout's third level types as usual. Khmer (NiDA): NiDA's third level, nothing (was ZWNJ, K8b) @ ៑ $ € (§3.3). English: what the system gives (a Mac's £ on Option + 3 is English text; it goes straight into the text, no model involved) |
| Option + ← → on a Mac in Sing Khmer | choose a suggestion while the row shows chips, which is almost always while the field has text (the "keep as typed" chip is there), so they no longer move the caret word by word then; Option + Shift + ← → still select word by word |

In Sing Khmer the keys' actions go to `TypingView.keyText / keyBackspace / keyEnter`: the same rules as the real key
(`, . ? " !` and Enter insert the #1, or the one chosen with Alt / Option + ← →, Space in an empty field goes into the text, Backspace in an empty field deletes
from the text), typed at the caret with `execCommand('insertText')` so undo and the `input` path stay the same.

## 6. Privacy and Security-by-Default

The keyboard never sends, stores or logs keys or text. What it stores: shown or hidden (`localStorage`, nothing
else; a stored value that is not known is ignored). The layout is kept in memory for the page only (§3.4). Emoji recents live in memory for the
page session only (owner decision 2026-12-02). A media provider that needs the network is off unless the person
switches it on (§8); none exists. Layout files are bundled and the emoji data is a file of this site, loaded when the panel first
opens (the offline copy has it too): no request to another origin, no image set, the system's emoji font. No DOM is
built from data with `innerHTML` (key labels, emoji and names go in through `textContent`; the glyphs are constants).

## 7. Phased plan

| Phase | What | Done when |
|---|---|---|
| K1 (W1.1) ✓ | headless core, `sing-qwerty` layout, DOM renderer, `media-lab` skin, toggle, physical-key mirroring | this file, e2e `keyboard tap`, `desktop keys` |
| K2 skins | 2–3 more skins, tokens only: *keycap* (raised keys, bottom border), *high contrast* (7:1, thick focus), *compact* (36px keys); a skin picker in the experiment panel, kept in storage | each skin passes the minimums in §4, in both themes |
| K3 layouts ✓ (2026-12-02) | `khmer-nida` (from the NiDA standard, phone rows) and `english-qwerty`; the globe key, the chip and ⌘⇧Space / Ctrl+Shift+Space; routing Khmer / English straight into the text; NiDA from physical keys | e2e `layouts`, `layout keys (Windows)`, `layout keys (Mac)` |
| K4 extras ✓ (2026-12-02) | long-press alternatives (`alts`, the row), symbol pages (`pages`, `kind: layer`, `to`), NiDA's extra levels on long presses; emoji panel in the media frame (§8) | e2e `symbols + long press`, `emoji panel` |
| K4b later | row `height` (a shorter number row), a number row option, skin tones and search in the emoji panel, Khmer / English word suggestions (a licensed list first), a screen-reader path to the alternatives | owner decisions in the K3 + K4 report |
| K8 full NiDA ✓ (2026-12-03) | the four levels on screen (level key, `from: physical`, blank keys), the wide grid (`wide`), ខ្មែរ's own pages (numbers, lunar, Latin), dotted circles, Unicode names, Right Alt as AltGr | `node web/scripts/keyboard-coverage.mjs` 140 / 140 on phone, wide and physical; e2e `ខ្មែរ levels + pages (phone)`, `ខ្មែរ wide grid (Windows)` |
| K8b cleanup ✓ (2026-12-03, owner) | no layout chip in the field; the lunar date symbols out (page, fourth level); ZWSP / ZWNJ / ZWJ / NBSP keys blank, Space a space on every level; the 13 common independent vowels first on the phone's Alt level, in NiDA's empty AltGr keys on the wide grid and real keys | coverage 108 / 108 on phone, wide and physical, no invisible character; e2e `layouts`, `ខ្មែរ levels + pages (phone)`, `ខ្មែរ wide grid (Windows)`, `layout keys (Mac)` |
| K5 Android | a new Android keyboard (own code, §3.5) reading the same JSON files; golden test on both sides | the app draws from the shared files |
| K6 polish | key preview bubble on touch, per-key hit areas wider than the drawn key, a sticky keyboard at the bottom on phones | measured: per-key handler time not worse (`node web/scripts/bench-typing.mjs`) |

## 8. Media panel: emoji now, stickers and GIFs later (`web/src/keyboard/media/`)

A panel key (`kind: panel`, `to: "emoji"`) asks the page to show the media panel in place of the keys. The panel's
code and CSS are a separate chunk, loaded the first time; the keys' height is kept as its minimum (256 px at least,
so a phone shows a few rows of emoji). Frame: the provider's content, then a bar with ABC (back to the keys), one tab
per provider (`role=tablist`) and backspace (held: repeats like the key).

```ts
interface MediaProvider {
  id: string;     // what a panel key's `to` names
  label: string;  // the tab
  mount(body: HTMLElement, host: MediaHost): void | Promise<void>;  // first time shown; may load data lazily
  shown?(): void;                                                    // shown again
  network?: boolean;  // needs the network: left out unless the person switched it on (below)
}
interface MediaHost { insertText(text: string): void; backspace(): void; close(): void }
interface MediaPanelOptions { allowNetwork?: (providerId: string) => boolean }  // default: none allowed
new MediaPanel(host, providers, { allowNetwork })   // allowedProviders(): offline ones + network ones switched on
```

**Emoji provider.** Unicode emoji 15.1 (`emoji-test.txt`), turned into `media/emoji-data.json` by
`web/scripts/gen-emoji.mjs`, which records the source URL, the version and the file's SHA-256 and refuses any other
file: 1,898 fully-qualified emoji in 9 groups (the `Component` group and skin-tone variants left out), CLDR order,
with their names (accessible names and tooltips). 48 KB, 17 KB gzipped, its own chunk, fetched from this site when
the panel first opens. Drawn with the system's emoji font (Apple Color Emoji, Segoe UI Emoji, Noto Color Emoji): no
bundled images, no request. Version 15.1 because the systems the owner's testers use have had it for two years; a
newer version draws empty boxes where a system font lacks an emoji (owner, 2026-12-02: keep 15.1). Categories in a strip
(Recent first), the grid scrolls; a tap inserts (in Sing Khmer the Latin's #1 first). **Recents**: the last 32
inserted, newest first, in memory for this visit only, never stored (owner decision 2026-12-02: session only; persisting
them would store what the person typed). **Not yet**: skin tones, search.

**Stickers and GIFs.** Owner, 2026-12-02: offline sticker packs first; an online GIF provider may come later, opt-in
(and with it the CLAUDE.md rule 1 and CSP change: decided later).
Both become providers with the same interface, added next to emoji:

| Provider | Network | Rules |
|---|---|---|
| sticker packs (first) | no | images bundled with the site (each pack's source and licence in `docs/ATTRIBUTION.md` first, rule 6) or made on the device; same-origin only |
| online GIF search (maybe, later) | yes: `network: true` | **off by default**. The panel leaves a network provider out (`allowedProviders()`) unless the person turned it on with an explicit switch; turning it on shows its privacy notice first (what is sent where: the search words, never the text). The switch and the notice come with the provider; until then hard rule 1 holds as it is: the page makes no request to another origin, and the Content-Security-Policy (`connect-src 'self'`) would block one anyway, so enabling a GIF provider also means an owner-approved CSP change |

A text field (`KeyTarget.insert`) only takes text, so stickers and GIFs need an `insertImage` on the host (the Android
app: the platform's content-insertion API). In the playground today: the emoji provider only, `allowNetwork` answers
no for everything, no network code.
