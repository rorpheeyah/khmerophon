/**
 * The browser renderer of the headless keyboard (docs/KEYBOARD.md §4): builds one <button> per key from the layout
 * (every page; only the page of the visible layer is shown), paints KeyboardCore's state (layer labels, lit keys,
 * Shift, the long-press popup) and turns pointer events into core events. It holds no typing rules and no text: the
 * page acts on the core's actions. A new layout in the core (setLayout) is built on the next paint.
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
import type { Key, KeyboardCore, KeyboardState, Popup } from '../core';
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
  private layoutId = '';
  private layer = '';
  /** key ids drawn lit, with when they lit up; and the timers that put them out */
  private readonly lit = new Map<string, number>();
  private readonly outTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly activePointers = new Set<number>();
  private shiftKeys: HTMLButtonElement[] = [];
  private popupEl: HTMLElement | null = null;
  private popupDrawn: Popup | null = null;
  /** the popup items' left / right edges, read once when it opens (client px), and the key's bottom */
  private popupHit: { edges: [number, number][]; top: number; bottom: number } | null = null;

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
  }

  /** Draw a new core state (call from the core's onChange). */
  paint(s: KeyboardState): void {
    if (s.layout !== this.layoutId) this.build();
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
        // a key named by its own label ("q") is announced as it shows ("Q"); a named key ("Comma") keeps its name
        if (key.kind === 'char' && key.name === key.label[base] && text) b.setAttribute('aria-label', text);
        if (key.kind === 'char') b.toggleAttribute('data-alts', (key.alts[s.layer]?.length ?? 0) > 0);
      }
    }
    for (const shift of this.shiftKeys) {
      if (shift.dataset['shift'] === s.shift) continue;
      shift.dataset['shift'] = s.shift;
      shift.setAttribute('aria-pressed', String(s.shift !== 'off'));
      shift.setAttribute('aria-label', s.shift === 'lock' ? 'Shift, locked' : 'Shift');
      shift.querySelector('.kb-glyph')?.replaceWith(glyphNode(s.shift === 'lock' ? 'shift-lock' : 'shift'));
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
    this.layoutId = layout.id;
    this.layer = '';
    this.root.dataset['layout'] = layout.id;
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
      if (key.out[base] === ' ') b.dataset['space'] = '';
      b.style.setProperty('--kb-w', String(key.width));
      const glyph = glyphOf(key);
      if (glyph) b.append(glyphNode(glyph));
      if (key.kind === 'char' || key.kind === 'layer' || (!glyph && key.label[base])) {
        const cap = document.createElement('span');
        cap.className = 'kb-cap';
        cap.setAttribute('aria-hidden', 'true');
        this.caps.set(key.id, cap);
        b.append(cap);
      }
      b.setAttribute('aria-label', key.name);
      if (key.kind === 'shift') b.setAttribute('aria-pressed', 'false');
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
        a.setAttribute('aria-label', item.name);
        if (item.layout !== undefined) a.dataset['layout'] = item.layout;
        a.textContent = item.label;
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
