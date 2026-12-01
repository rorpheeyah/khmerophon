/**
 * The browser renderer of the headless keyboard (docs/KEYBOARD.md §4): builds one <button> per key from the layout,
 * paints KeyboardCore's state (layer labels, lit keys, Shift) and turns pointer events into core events. It holds
 * no typing rules and no text: the page acts on the core's actions.
 *
 * Look = a skin: CSS custom properties on .kb (keyboard.css holds the defaults, the Media Lab skin); another skin
 * sets other values under .kb[data-kb-skin="<id>"]. The markup never changes with the skin.
 *
 * Focus stays where it is (the Sing Khmer field): keys are not in the tab order and a press never takes focus.
 */
import type { Key, KeyboardCore, KeyboardState } from '../core';
import { glyphNode, type GlyphName } from './glyphs';
import './keyboard.css';

export interface KeyboardViewOptions {
  /** data-kb-skin; default "media-lab" (the values in keyboard.css) */
  skin?: string;
  /** accessible name of the keyboard group */
  label?: string;
  /** a lit key stays lit at least this long, so a quick tap is seen (ms) */
  minLitMs?: number;
}

const SPECIAL_GLYPH: Partial<Record<Key['kind'], GlyphName>> = { shift: 'shift', backspace: 'backspace', enter: 'enter' };

export class KeyboardView {
  readonly root: HTMLElement;
  private readonly core: KeyboardCore;
  private readonly minLitMs: number;
  private readonly buttons = new Map<string, HTMLButtonElement>();
  private readonly caps = new Map<string, HTMLElement>();
  private layer = '';
  /** key ids drawn lit, with when they lit up; and the timers that put them out */
  private readonly lit = new Map<string, number>();
  private readonly outTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly activePointers = new Set<number>();
  private readonly shiftKey: HTMLButtonElement | undefined;

  constructor(root: HTMLElement, core: KeyboardCore, options: KeyboardViewOptions = {}) {
    this.root = root;
    this.core = core;
    this.minLitMs = options.minLitMs ?? 100;
    const layout = core.layout;
    root.classList.add('kb');
    root.dataset['kbSkin'] = options.skin ?? 'media-lab';
    root.dataset['layout'] = layout.id;
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', options.label ?? `On-screen keyboard, ${layout.name}`);
    root.replaceChildren(...layout.rows.map((row) => this.row(row)));
    const shiftId = [...layout.keys.values()].find((k) => k.kind === 'shift')?.id;
    this.shiftKey = shiftId === undefined ? undefined : this.buttons.get(shiftId);
    this.listen();
    this.paint(core.state);
  }

  /** Draw a new core state (call from the core's onChange). */
  paint(s: KeyboardState): void {
    if (s.layer !== this.layer) {
      this.layer = s.layer;
      this.root.dataset['layer'] = s.layer;
      const base = this.core.layout.layers[0]!;
      for (const [id, cap] of this.caps) {
        const key = this.core.layout.keys.get(id)!;
        const text = key.label[s.layer] ?? key.label[base] ?? '';
        cap.textContent = text;
        // a key named by its own label ("q") is announced as it shows ("Q"); a named key ("Comma") keeps its name
        if (key.kind === 'char' && key.name === key.label[base] && text) this.buttons.get(id)?.setAttribute('aria-label', text);
      }
    }
    const shift = this.shiftKey;
    if (shift && shift.dataset['shift'] !== s.shift) {
      shift.dataset['shift'] = s.shift;
      shift.setAttribute('aria-pressed', String(s.shift !== 'off'));
      shift.setAttribute('aria-label', s.shift === 'lock' ? 'Shift, locked' : 'Shift');
      shift.querySelector('.kb-glyph')?.replaceWith(glyphNode(s.shift === 'lock' ? 'shift-lock' : 'shift'));
    }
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

  private putOut(id: string): void {
    this.outTimers.delete(id);
    if (this.core.state.pressed.has(id)) return;
    this.lit.delete(id);
    this.buttons.get(id)?.removeAttribute('data-pressed');
  }

  private row(keys: readonly Key[]): HTMLElement {
    const row = document.createElement('div');
    row.className = 'kb-row';
    for (const key of keys) {
      if (key.kind === 'gap') {
        const gap = document.createElement('span');
        gap.className = 'kb-gap';
        gap.style.setProperty('--kb-w', String(key.width));
        row.append(gap);
        continue;
      }
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'kb-key';
      b.tabIndex = -1;
      b.dataset['key'] = key.id;
      b.dataset['kind'] = key.kind;
      if (key.id === 'space' || key.out[this.core.layout.layers[0]!] === ' ') b.dataset['space'] = '';
      b.style.setProperty('--kb-w', String(key.width));
      const glyph = SPECIAL_GLYPH[key.kind];
      if (glyph) b.append(glyphNode(glyph));
      const base = key.label[this.core.layout.layers[0]!] ?? '';
      if (key.kind === 'char' || base) {
        const cap = document.createElement('span');
        cap.className = 'kb-cap';
        cap.setAttribute('aria-hidden', 'true');
        this.caps.set(key.id, cap);
        b.append(cap);
      }
      b.setAttribute('aria-label', key.name);
      if (key.kind === 'shift') b.setAttribute('aria-pressed', 'false');
      this.buttons.set(key.id, b);
      row.append(b);
    }
    return row;
  }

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
    const end = (e: PointerEvent, commit: boolean): void => {
      if (!this.activePointers.delete(e.pointerId)) return;
      if (commit) this.core.pointerUp(e.pointerId);
      else this.core.pointerCancel(e.pointerId);
    };
    r.addEventListener('pointerup', (e) => end(e, true));
    r.addEventListener('pointercancel', (e) => end(e, false));
    r.addEventListener('pointerleave', (e) => end(e, false)); // slid off the keyboard: nothing typed
    r.addEventListener('mousedown', (e) => e.preventDefault()); // keeps the focus in the field
    r.addEventListener('contextmenu', (e) => e.preventDefault()); // long press: no menu
    // a click without a pointer press (screen reader, keyboard on a focused key): press and release
    r.addEventListener('click', (e) => {
      if (e.detail !== 0) return;
      const id = this.keyOf(e.target);
      if (id !== null) this.core.tap(id);
    });
  }
}
