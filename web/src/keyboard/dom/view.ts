/**
 * The browser renderer of the headless keyboard (docs/KEYBOARD.md §4): builds one <button> per key from the layout
 * (every page; only the page of the visible layer is shown), paints KeyboardCore's state (layer labels, lit keys,
 * Shift, the long-press popup) and turns pointer events into core events. It holds no typing rules and no text: the
 * page acts on the core's actions. A new layout in the core (setLayout), or another variant of it (the wide grid), is
 * built on the next paint.
 *
 *   .kb (root)  > .kb-keys > .kb-page[data-page] > .kb-row > button.kb-key[data-key][data-kind]
 *               > .kb-popup > .kb-alt[data-i]        while a long press is open
 *   (the page may add its own children to the root, such as the media panel; the view leaves them alone)
 *
 * Look = a skin: CSS custom properties on .kb (keyboard.css holds the defaults, the Media Lab skin); another skin
 * sets other values under .kb[data-kb-skin="<id>"]. The markup never changes with the skin.
 *
 * Focus stays where it is (the text field): keys are not in the tab order and a press never takes focus.
 */
import type { Key, KeyboardCore, KeyboardState, Layout, Popup } from '../core';
import { textName } from '../charnames';
import { glyphNode, type GlyphName } from './glyphs';
import './keyboard.css';

export interface KeyboardViewOptions {
  /** data-kb-skin; default "media-lab" (the values in keyboard.css) */
  skin?: string;
  /** accessible name of the keyboard group; default "On-screen keyboard, <layout name>" */
  label?: (layoutName: string) => string;
  /** a lit key stays lit at least this long, so a quick tap is seen (ms) */
  minLitMs?: number;
}

/** a label that is a word or an abbreviation (ZWNJ, NBSP, Alt), not a character: drawn at the label size */
const WORD = /^[A-Za-z][A-Za-z+ ]{2,}$/;

/** a cap's font for a canvas (at 100px) and its letter-spacing in em */
interface CapFont { font: string; ls: number }

/**
 * A char key's accessible name on `layer`: the file's name for it; else what it types, by Unicode name where the
 * renderer has one (Khmer: "vowel sign i" for a key that shows "◌ិ"); else what it shows ("Q" on shift); a key with
 * nothing on the layer is "blank".
 */
function charKeyName(key: Key, layer: string, base: string, shown: string): string {
  const given = key.names[layer];
  if (given !== undefined) return given;
  const out = key.out[layer] ?? key.out[base] ?? '';
  if (out === '') return 'blank';
  return textName(out) ?? (shown || key.name);
}

function glyphOf(key: Key): GlyphName | null {
  switch (key.kind) {
    case 'shift': return 'shift';
    case 'backspace': return 'backspace';
    case 'enter': return 'enter';
    case 'layout-switch': return 'globe';
    case 'panel': return Object.values(key.to)[0] === 'emoji' && !Object.keys(key.label).length ? 'emoji' : null;
    default: return null;
  }
}

export class KeyboardView {
  readonly root: HTMLElement;
  /** the keys (every page); hide it to show something else in their place */
  readonly keys: HTMLElement;
  private readonly core: KeyboardCore;
  private readonly minLitMs: number;
  private readonly label: (name: string) => string;
  private buttons = new Map<string, HTMLButtonElement>();
  private caps = new Map<string, HTMLElement>();
  private pages: HTMLElement[] = [];
  private built: Layout | null = null;
  private layer = '';
  /** key ids drawn lit, with when they lit up; and the timers that put them out */
  private readonly lit = new Map<string, number>();
  private readonly outTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly activePointers = new Set<number>();
  private shiftKeys: HTMLButtonElement[] = [];
  private levelKeys: HTMLButtonElement[] = [];
  private popupEl: HTMLElement | null = null;
  private popupDrawn: Popup | null = null;
  /** the popup items' left / right edges, read once when it opens (client px), and the key's bottom */
  private popupHit: { edges: [number, number][]; top: number; bottom: number } | null = null;
  /**
   * Shrink to fit: each label's width in em, by font + text. First a canvas measure in the cap's own computed font (no
   * layout); then, once the label is drawn, its drawn width over its drawn size (calibrate), which is what counts: at
   * 9-15px a platform may draw wider than a linear measure says (Linux Chromium hints glyph advances: ZWNJ +6 %).
   * The fonts of a label and of a word label, read from a cap once per build; what each cap's --kb-cap-em holds, and
   * which label it shows; how often each label was calibrated at the keys' current width (twice: the second at the
   * size the first chose).
   */
  private readonly ems = new Map<string, number>();
  private measurer: CanvasRenderingContext2D | null | undefined;
  private capFonts: { cap?: CapFont; word?: CapFont } = {};
  private readonly capEm = new Map<HTMLElement, string>();
  private readonly capLabel = new Map<HTMLElement, { k: string; text: string; word: boolean }>();
  private readonly calibrated = new Map<string, number>();
  private calibrateQueued = false;
  private keysWidth = -1;

  constructor(root: HTMLElement, core: KeyboardCore, options: KeyboardViewOptions = {}) {
    this.root = root;
    this.core = core;
    this.minLitMs = options.minLitMs ?? 100;
    this.label = options.label ?? ((name) => `On-screen keyboard, ${name}`);
    root.classList.add('kb');
    root.dataset['kbSkin'] = options.skin ?? 'media-lab';
    root.setAttribute('role', 'group');
    this.keys = document.createElement('div');
    this.keys.className = 'kb-keys';
    root.prepend(this.keys);
    this.listen();
    this.paint(core.state);
    // a web font that arrives later has other widths than the face measured before it: measure again
    document.fonts?.addEventListener('loadingdone', () => this.refit());
    void document.fonts?.ready.then(() => this.refit());
    // the keys shown (from hidden, or the panel closed) or another width: calibrate the labels drawn again
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver((entries) => {
        const w = entries[entries.length - 1]!.contentRect.width;
        if (w === this.keysWidth) return;
        this.keysWidth = w;
        if (w <= 0) return;
        this.calibrated.clear();
        this.queueCalibrate();
      }).observe(this.keys);
    }
  }

  /** Measure the labels again (the fonts or the skin changed) and fit the page shown. */
  refit(): void {
    this.ems.clear();
    this.calibrated.clear();
    this.capFonts = {};
    this.layer = ''; // the next paint redraws the labels of the page shown
    this.paint(this.core.state);
  }

  /** Draw a new core state (call from the core's onChange). */
  paint(s: KeyboardState): void {
    if (this.core.layout !== this.built) this.build();
    const layout = this.core.layout;
    if (s.layer !== this.layer) {
      this.layer = s.layer;
      this.root.dataset['layer'] = s.layer;
      this.root.dataset['page'] = s.page;
      const pi = layout.layerPage.get(s.layer) ?? 0;
      this.pages.forEach((p, i) => { p.hidden = i !== pi; });
      const base = layout.pages[pi]!.layers[0]!;
      for (const [id, cap] of this.caps) {
        const key = layout.keys.get(id)!;
        if (key.page !== pi) continue;
        const text = key.label[s.layer] ?? key.label[base] ?? '';
        if (cap.textContent !== text) cap.textContent = text;
        const b = this.buttons.get(id)!;
        const word = WORD.test(text);
        b.toggleAttribute('data-word', word); // "ZWNJ", "Alt": a word, drawn smaller than a letter
        this.fit(cap, text, word);
        if (key.kind !== 'char') continue;
        b.setAttribute('aria-label', charKeyName(key, s.layer, base, text));
        const blank = (key.out[s.layer] ?? key.out[base]) === '';
        b.toggleAttribute('data-blank', blank);
        if (blank) b.setAttribute('aria-disabled', 'true');
        else b.removeAttribute('aria-disabled');
        const alts = !blank && (key.alts[s.layer]?.length ?? 0) > 0;
        b.toggleAttribute('data-alts', alts);
        if (alts) b.setAttribute('aria-haspopup', 'listbox');
        else b.removeAttribute('aria-haspopup');
      }
    }
    for (const shift of this.shiftKeys) {
      if (shift.dataset['shift'] === s.shift) continue;
      shift.dataset['shift'] = s.shift;
      shift.setAttribute('aria-pressed', String(s.shift !== 'off'));
      shift.setAttribute('aria-label', s.shift === 'lock' ? 'Shift, locked' : 'Shift');
      shift.querySelector('.kb-glyph')?.replaceWith(glyphNode(s.shift === 'lock' ? 'shift-lock' : 'shift'));
    }
    for (const level of this.levelKeys) {
      if (level.dataset['level'] === s.level) continue;
      level.dataset['level'] = s.level;
      level.setAttribute('aria-pressed', String(s.level !== 'off'));
      const name = layout.keys.get(level.dataset['key']!)!.name;
      level.setAttribute('aria-label', s.level === 'lock' ? `${name}, locked` : name);
    }
    if (s.popup !== this.popupDrawn) this.drawPopup(s.popup);
    const now = performance.now();
    for (const id of s.pressed) {
      clearTimeout(this.outTimers.get(id));
      this.outTimers.delete(id);
      if (!this.lit.has(id)) {
        this.lit.set(id, now);
        this.buttons.get(id)?.setAttribute('data-pressed', '');
      }
    }
    for (const [id, since] of this.lit) {
      if (s.pressed.has(id) || this.outTimers.has(id)) continue;
      const left = this.minLitMs - (now - since);
      if (left <= 0) this.putOut(id);
      else this.outTimers.set(id, setTimeout(() => this.putOut(id), left));
    }
  }

  /** (Re)build the keys of the core's layout. */
  private build(): void {
    const layout = this.core.layout;
    for (const t of this.outTimers.values()) clearTimeout(t);
    this.outTimers.clear();
    this.lit.clear();
    this.drawPopup(null);
    this.buttons = new Map();
    this.caps = new Map();
    this.capEm.clear();
    this.capLabel.clear();
    this.calibrated.clear(); // other keys, other widths: calibrate as they are drawn
    this.capFonts = {}; // the layout's script may bring another face
    this.built = layout;
    this.layer = '';
    this.root.dataset['layout'] = layout.id;
    if (layout.variant) this.root.dataset['variant'] = layout.variant;
    else delete this.root.dataset['variant'];
    this.root.lang = layout.lang;
    this.root.setAttribute('aria-label', this.label(layout.name));
    this.pages = layout.pages.map((p) => {
      const el = document.createElement('div');
      el.className = 'kb-page';
      el.dataset['page'] = p.id;
      el.append(...p.rows.map((row) => this.row(row)));
      return el;
    });
    this.keys.replaceChildren(...this.pages);
    this.shiftKeys = [...layout.keys.values()].filter((k) => k.kind === 'shift').map((k) => this.buttons.get(k.id)!);
    this.levelKeys = [...layout.keys.values()].filter((k) => k.kind === 'level').map((k) => this.buttons.get(k.id)!);
  }

  /**
   * Shrink to fit (keyboard.css): give the cap its label's width in em; CSS draws it at most --kb-cap-fit of the key's
   * inner width. No width (no canvas, the cap not styled yet): the cap keeps its size.
   */
  private fit(cap: HTMLElement, text: string, word: boolean): void {
    const font = text ? this.fontOf(cap, word) : null;
    let em = 0;
    if (font) {
      const k = `${font.font}|${font.ls}\n${text}`;
      this.capLabel.set(cap, { k, text, word });
      em = this.emOf(k, text, font);
      if ((this.calibrated.get(k) ?? 0) < 2) this.queueCalibrate();
    } else this.capLabel.delete(cap);
    const v = em > 0 ? em.toFixed(3) : '';
    if (this.capEm.get(cap) === v) return;
    this.capEm.set(cap, v);
    if (v) cap.style.setProperty('--kb-cap-em', v);
    else cap.style.removeProperty('--kb-cap-em');
  }

  /** The cap's own computed font (style, weight, family; letter-spacing in em), read once per build per kind of label. */
  private fontOf(cap: HTMLElement, word: boolean): CapFont | null {
    const slot = word ? 'word' : 'cap';
    const known = this.capFonts[slot];
    if (known) return known;
    const cs = getComputedStyle(cap);
    if (!cs.fontFamily) return null; // not styled yet: on the next paint
    const ls = cs.letterSpacing === 'normal' ? 0 : (parseFloat(cs.letterSpacing) || 0) / (parseFloat(cs.fontSize) || 1);
    const font: CapFont = { font: `${cs.fontStyle} ${cs.fontWeight} 100px ${cs.fontFamily}`, ls };
    this.capFonts[slot] = font;
    return font;
  }

  /** The label's width in em: calibrated if it was drawn, else measured on a canvas (once). */
  private emOf(k: string, text: string, font: CapFont): number {
    let em = this.ems.get(k);
    if (em === undefined) {
      if (this.measurer === undefined) this.measurer = document.createElement('canvas').getContext('2d');
      if (!this.measurer) return 0;
      this.measurer.font = font.font;
      em = this.measurer.measureText(text).width / 100 + font.ls * [...text].length;
      this.ems.set(k, em);
    }
    return em;
  }

  private queueCalibrate(): void {
    if (this.calibrateQueued || typeof requestAnimationFrame === 'undefined') return;
    this.calibrateQueued = true;
    requestAnimationFrame(() => this.calibrate());
  }

  /**
   * Before the next frame: the labels drawn and not yet calibrated at this width, by their drawn width over their drawn
   * size (one layout, then writes only). A label more than 0.5 % off gets its new em and is fitted again (one more pass
   * at the size that chose); one within 0.5 % is done.
   */
  private calibrate(): void {
    this.calibrateQueued = false;
    const drawn = new Map<string, number>();
    for (const [cap, l] of this.capLabel) {
      if (drawn.has(l.k) || (this.calibrated.get(l.k) ?? 0) >= 2 || !cap.isConnected) continue;
      const w = cap.getBoundingClientRect().width;
      if (w <= 0) continue; // not drawn (another page, the keys hidden): when it is
      const size = parseFloat(getComputedStyle(cap).fontSize);
      if (size > 0) drawn.set(l.k, w / size);
    }
    const changed = new Set<string>();
    for (const [k, em] of drawn) {
      const was = this.ems.get(k);
      if (was === undefined || Math.abs(em - was) > was * 0.005) {
        this.ems.set(k, em);
        this.calibrated.set(k, (this.calibrated.get(k) ?? 0) + 1);
        changed.add(k);
      } else this.calibrated.set(k, 2);
    }
    if (!changed.size) return;
    for (const [cap, l] of this.capLabel) if (changed.has(l.k)) this.fit(cap, l.text, l.word);
  }

  private putOut(id: string): void {
    this.outTimers.delete(id);
    if (this.core.state.pressed.has(id)) return;
    this.lit.delete(id);
    this.buttons.get(id)?.removeAttribute('data-pressed');
  }

  private row(keys: readonly Key[]): HTMLElement {
    const row = document.createElement('div');
    row.className = 'kb-row';
    const layout = this.core.layout;
    for (const key of keys) {
      if (key.kind === 'gap') {
        const gap = document.createElement('span');
        gap.className = 'kb-gap';
        gap.style.setProperty('--kb-w', String(key.width));
        row.append(gap);
        continue;
      }
      const base = layout.pages[key.page]!.layers[0]!;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'kb-key';
      b.tabIndex = -1;
      b.dataset['key'] = key.id;
      b.dataset['kind'] = key.kind;
      if (layout.lang !== 'en') b.lang = 'en'; // its accessible name is English ("vowel sign i", "Letters")
      if (key.out[base] === ' ') b.dataset['space'] = '';
      b.style.setProperty('--kb-w', String(key.width));
      const glyph = glyphOf(key);
      if (glyph) b.append(glyphNode(glyph));
      if (key.kind === 'char' || key.kind === 'layer' || (!glyph && key.label[base])) {
        const cap = document.createElement('span');
        cap.className = 'kb-cap';
        cap.setAttribute('aria-hidden', 'true');
        cap.lang = layout.lang; // what it shows: the layout's script
        this.caps.set(key.id, cap);
        b.append(cap);
      }
      b.setAttribute('aria-label', key.name);
      if (key.kind === 'shift' || key.kind === 'level') b.setAttribute('aria-pressed', 'false');
      if (key.kind === 'layout-switch' || Object.keys(key.alts).length > 0) b.setAttribute('aria-haspopup', 'listbox');
      this.buttons.set(key.id, b);
      row.append(b);
    }
    return row;
  }

  // ---- long-press popup ---------------------------------------------------------------------------------------------
  private drawPopup(p: Popup | null): void {
    const drawn = this.popupDrawn;
    this.popupDrawn = p;
    if (!p) {
      this.popupEl?.remove();
      this.popupEl = null;
      this.popupHit = null;
      return;
    }
    if (!this.popupEl || drawn?.key !== p.key || drawn.items !== p.items) {
      this.popupEl?.remove();
      const key = this.buttons.get(p.key);
      if (!key) return;
      const el = document.createElement('div');
      el.className = 'kb-popup';
      el.setAttribute('role', 'listbox');
      el.setAttribute('aria-label', `Alternatives: ${key.getAttribute('aria-label') ?? ''}`);
      el.append(...p.items.map((item, i) => {
        const a = document.createElement('span');
        a.className = 'kb-alt';
        a.dataset['i'] = String(i);
        a.setAttribute('role', 'option');
        // an item named by its own text ("ឱ") is announced by its Unicode name, as the keys are
        a.setAttribute('aria-label', item.text !== undefined && item.name === item.text ? textName(item.text) ?? item.name : item.name);
        if (item.layout !== undefined) a.dataset['layout'] = item.layout;
        if (this.core.layout.lang !== 'en') {
          a.lang = 'en'; // the name is English; the text it shows is in the layout's script
          const t = document.createElement('span');
          t.lang = item.layout !== undefined ? 'en' : this.core.layout.lang;
          t.textContent = item.label;
          a.append(t);
        } else a.textContent = item.label;
        return a;
      }));
      const kr = key.getBoundingClientRect();
      const rr = this.root.getBoundingClientRect();
      el.style.setProperty('--kb-alt-w', `${Math.max(kr.width, 32)}px`);
      this.root.append(el);
      const w = el.offsetWidth;
      const left = Math.min(Math.max(kr.left - rr.left - (this.root.clientLeft || 0), 0), Math.max(0, this.root.clientWidth - w));
      el.style.left = `${left}px`;
      el.style.top = `${kr.top - rr.top - (this.root.clientTop || 0) - el.offsetHeight - 4}px`;
      this.popupEl = el;
      // hold on to the finger while its row is open: past the row's edges, even above the keyboard, it stays a choice
      try { this.root.setPointerCapture(p.pointer); } catch { /* a pointer the browser does not know (tests) */ }
      const items = [...el.children].map((c) => c.getBoundingClientRect());
      this.popupHit = { edges: items.map((r) => [r.left, r.right]), top: items[0]?.top ?? kr.top, bottom: kr.bottom };
    }
    this.popupEl.querySelectorAll<HTMLElement>('.kb-alt').forEach((a, i) => {
      const on = i === p.index;
      a.toggleAttribute('data-selected', on);
      a.setAttribute('aria-selected', String(on));
    });
  }

  /** The popup item under the pointer: by its x (the row extends to both sides), none when far above or below. */
  private altIndex(e: PointerEvent): number | null {
    const hit = this.popupHit;
    if (!hit) return null;
    const h = hit.bottom - hit.top;
    if (e.clientY < hit.top - h / 2 || e.clientY > hit.bottom + h) return null;
    const { edges } = hit;
    for (let i = 0; i < edges.length; i++) if (e.clientX < edges[i]![1] + 1) return i;
    return edges.length - 1;
  }

  // ---- input ----------------------------------------------------------------------------------------------------------
  private keyOf(t: EventTarget | null): string | null {
    const b = t instanceof Element ? t.closest<HTMLElement>('.kb-key') : null;
    return b && this.root.contains(b) ? b.dataset['key'] ?? null : null;
  }

  private listen(): void {
    const r = this.root;
    r.addEventListener('pointerdown', (e) => {
      const id = this.keyOf(e.target);
      if (id === null || (e.pointerType === 'mouse' && e.button !== 0)) return;
      e.preventDefault(); // no focus change, no text selection
      const el = e.target as Element;
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId); // touch: let the finger slide to another key
      this.activePointers.add(e.pointerId);
      this.core.pointerDown(e.pointerId, id);
    });
    r.addEventListener('pointerover', (e) => {
      if (!this.activePointers.has(e.pointerId)) return;
      const id = this.keyOf(e.target);
      if (id !== null) this.core.pointerMove(e.pointerId, id); // between keys: the last key stays
    });
    r.addEventListener('pointermove', (e) => {
      if (!this.popupHit || !this.activePointers.has(e.pointerId)) return;
      this.core.popupMove(e.pointerId, this.altIndex(e));
    });
    const end = (e: PointerEvent, commit: boolean): void => {
      if (!this.activePointers.delete(e.pointerId)) return;
      if (commit) this.core.pointerUp(e.pointerId);
      else this.core.pointerCancel(e.pointerId);
    };
    r.addEventListener('pointerup', (e) => end(e, true));
    r.addEventListener('pointercancel', (e) => end(e, false));
    r.addEventListener('pointerleave', (e) => end(e, false)); // slid off the keyboard: nothing typed
    r.addEventListener('mousedown', (e) => e.preventDefault()); // the focus stays in the field (also from a panel in the root)
    r.addEventListener('contextmenu', (e) => e.preventDefault()); // long press: no menu
    // a click without a pointer press (screen reader, keyboard on a focused key): press and release
    r.addEventListener('click', (e) => {
      if (e.detail !== 0) return;
      const id = this.keyOf(e.target);
      if (id !== null) this.core.tap(id);
    });
  }
}
