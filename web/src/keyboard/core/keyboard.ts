/**
 * The headless keyboard (docs/KEYBOARD.md §2): key state and behaviour, no DOM. A renderer (keyboard/dom/ in the
 * browser; later perhaps a new Android app) draws `state` and feeds events in; the page acts on the actions.
 *
 *   events in    physicalDown / physicalUp   a key of the real keyboard (mirrored; the page may type it, see
 *                                            physicalText)
 *                pointerDown / pointerMove / pointerUp / pointerCancel   mouse, pen or finger on an on-screen key
 *                popupMove                    the finger over the long-press popup (index of the item, or none)
 *                tap                          an on-screen key activated without a pointer (screen reader, tests)
 *                setLayout                    another layout (the page's switch)
 *                releaseAll                   focus left the page, the keyboard was hidden
 *   state out    layout, layer (base / shift / alt / alt-shift / a symbol layer), page, shift and level (off / once /
 *                lock), pressed (key ids lit now), popup (the long-press alternatives open now)
 *   actions out  text, backspace, enter, layout (next / a chosen one), panel (emoji)   only from on-screen keys
 *
 * Rules, like a phone keyboard: a char key types on release, on the key under the pointer then (slide to correct);
 * backspace acts on press and repeats while held; Shift once = the next char only, Shift twice quickly = lock. The
 * level key (AltGr) works the same way and shows the `alt` layer, with Shift `alt-shift` (Khmer NiDA's third and
 * fourth levels); a key with nothing on the layer shown types nothing.
 * A long press on a key with alternatives opens them in a row; the finger picks one, letting go types it (sliding off
 * the row types nothing). A layer key shows its layer (a symbol page) until another layer key; a layout key asks the
 * page for the next layout, a long press for the list.
 * A physical key lights the key that types the same character on the visible layer (so AZERTY or Dvorak light the
 * right key), else the key with its KeyboardEvent.code; held Shift or Caps Lock shows the shift layer, held AltGr
 * (Option on a Mac) the alt layer in a layout with a physical map. Keys held with Ctrl, Alt or Meta are shortcuts,
 * not typing: they do not light (AltGr is typing). Nothing is logged or kept after release.
 */
import { inSystemRange, type Alt, type Key, type Layout } from './layout';

export type ShiftState = 'off' | 'once' | 'lock';

/** One choice in the long-press popup: a text (an alternative) or a layout (the layout key's list). */
export interface PopupItem {
  readonly label: string;
  readonly name: string;
  readonly text?: string;
  readonly layout?: string;
}

export interface Popup {
  /** the key it belongs to, and the pointer holding it */
  readonly key: string;
  readonly pointer: number;
  readonly items: readonly PopupItem[];
  /** the item under the finger (letting go types it); null = none (letting go types nothing) */
  readonly index: number | null;
}

export interface KeyboardState {
  /** layout id */
  readonly layout: string;
  readonly layer: string;
  /** id of the page the layer is on ("letters", "symbols") */
  readonly page: string;
  readonly shift: ShiftState;
  /** the level key (AltGr): off, once (next character only), lock */
  readonly level: ShiftState;
  /** ids of the keys lit now (physical or pointer) */
  readonly pressed: ReadonlySet<string>;
  readonly popup: Popup | null;
}

export type KeyAction =
  | { readonly type: 'text'; readonly text: string; readonly key: string }
  | { readonly type: 'backspace'; readonly key: string; readonly repeat: boolean }
  | { readonly type: 'enter'; readonly key: string }
  /** to: a layout id from the long-press list; null = the next one */
  | { readonly type: 'layout'; readonly key: string; readonly to: string | null }
  | { readonly type: 'panel'; readonly key: string; readonly to: string };

/** The parts of a KeyboardEvent the core reads. */
export interface PhysicalKey {
  readonly code: string;
  readonly key: string;
  readonly shiftKey: boolean;
  readonly ctrlKey?: boolean;
  readonly altKey?: boolean;
  readonly metaKey?: boolean;
  /** getModifierState('CapsLock') */
  readonly capsLock?: boolean;
  /** the third level is held: AltGr (Windows, Linux; Ctrl + Alt on Windows) or Option (Mac). The DOM adapter knows
   *  the platform; while it is held, Ctrl and Alt are typing, not a shortcut. */
  readonly altGraph?: boolean;
}

/** Timers, injectable for tests and non-browser hosts. */
export interface Clock {
  now(): number;
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export interface KeyboardOptions {
  onAction?: (a: KeyAction) => void;
  onChange?: (s: KeyboardState) => void;
  clock?: Clock;
  /** backspace: first repeat after, then every (ms) */
  repeatDelayMs?: number;
  repeatIntervalMs?: number;
  /** two Shift (or level) taps within this = lock */
  doubleTapMs?: number;
  /** held this long, a key with alternatives opens them (ms) */
  longPressMs?: number;
  /** the layouts the layout key's long press lists (none: the long press does nothing more than a tap) */
  layouts?: () => readonly { readonly id: string; readonly name: string }[];
}

const defaultClock: Clock = {
  now: () => performance.now(),
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

type Opts = Required<Omit<KeyboardOptions, 'onAction' | 'onChange' | 'layouts'>> & Pick<KeyboardOptions, 'onAction' | 'onChange' | 'layouts'>;

export class KeyboardCore {
  private lay: Layout;
  private readonly opts: Opts;
  private shift: ShiftState = 'off';
  private level: ShiftState = 'off';
  private physicalShift = false;
  /** AltGr / Option held, in a layout with a physical map (its third level) */
  private physicalAlt = false;
  private capsLock = false;
  private lastShiftTap = Number.NEGATIVE_INFINITY;
  private lastLevelTap = Number.NEGATIVE_INFINITY;
  /** the layer a layer key chose (the letters' base, or a symbol layer); Shift applies on the letters' base */
  private chosen: string;
  /** physical code -> lit key id */
  private readonly physical = new Map<string, string>();
  /** pointer id -> key id under it */
  private readonly pointers = new Map<number, string>();
  private repeat: { pointer: number; handle: unknown } | null = null;
  private longPress: { pointer: number; key: string; handle: unknown } | null = null;
  private popup: Popup | null = null;
  /** per layer: typed text -> key id; and physical code -> key id */
  private byText = new Map<string, Map<string, string>>();
  private byCode = new Map<string, string>();
  private current: KeyboardState;
  /** the layout object the last state was made for (a variant swap keeps the id) */
  private emitted: Layout;

  constructor(layout: Layout, options: KeyboardOptions = {}) {
    this.opts = { clock: defaultClock, repeatDelayMs: 400, repeatIntervalMs: 60, doubleTapMs: 350, longPressMs: 450, ...options };
    this.lay = layout;
    this.chosen = layout.layers[0]!;
    this.index();
    this.emitted = layout;
    this.current = { layout: layout.id, layer: this.chosen, page: layout.pages[0]!.id, shift: 'off', level: 'off', pressed: new Set(), popup: null };
  }

  get layout(): Layout {
    return this.lay;
  }

  get state(): KeyboardState {
    return this.current;
  }

  /**
   * Show another layout: letters page, Shift and the level off, nothing held. Another variant of the same layout
   * (its wide grid, or back) keeps the page, Shift and the level: only the keys moved.
   */
  setLayout(layout: Layout): void {
    if (layout === this.lay) return;
    const variant = layout.id === this.lay.id && layout.layerPage.has(this.chosen);
    this.stopTimers();
    this.physical.clear();
    this.pointers.clear();
    this.popup = null;
    this.lay = layout;
    if (!variant) {
      this.chosen = layout.layers[0]!;
      this.shift = 'off';
      this.level = 'off';
    }
    this.index();
    this.emit();
  }

  /**
   * What this layout types for a real key, for layouts with a physical map (Khmer on a US keyboard); null = let the
   * browser type it: no map, a shortcut (⌘, Ctrl or Alt without AltGr), a key the system's own layout of this
   * script already typed (its character is in the map's system ranges), or a key the map does not have.
   * "" = the map has the key but nothing on that level: the key is taken and types nothing (Option + A on a Mac
   * must not put "å" into Khmer text).
   */
  physicalText(e: PhysicalKey): string | null {
    const map = this.lay.physical;
    if (!map || e.metaKey) return null;
    if (!e.altGraph && (e.ctrlKey || e.altKey)) return null;
    if (e.key.length > 0 && inSystemRange(map, e.key)) return null;
    const row = map.keys.get(e.code);
    if (!row) return null;
    return row[(e.altGraph ? 2 : 0) + (e.shiftKey ? 1 : 0)] ?? '';
  }

  // ---- physical keys (mirrored) ----------------------------------------------------------------------------------
  physicalDown(e: PhysicalKey): void {
    this.modifiers(e);
    // AltGr / Option is typing only in a layout with its own map (Khmer: its third level); elsewhere a shortcut
    if ((e.altGraph && this.lay.physical && !e.metaKey) || !(e.ctrlKey || e.altKey || e.metaKey)) {
      const id = this.match(e);
      if (id) this.physical.set(e.code || e.key, id);
    }
    this.emit();
  }

  physicalUp(e: PhysicalKey): void {
    this.modifiers(e);
    this.physical.delete(e.code || e.key);
    // macOS sends no keyup for keys released while Command is held: let go of everything with it
    if (e.key === 'Meta') this.physical.clear();
    this.emit();
  }

  // ---- on-screen keys ---------------------------------------------------------------------------------------------
  pointerDown(pointer: number, keyId: string): void {
    const key = this.lay.keys.get(keyId);
    if (!key || key.kind === 'gap') return;
    if (this.popup) this.closePopup(); // a second finger: the open popup types nothing
    this.stopRepeat(pointer);
    this.pointers.set(pointer, keyId);
    if (key.repeat) {
      this.fire(key, false);
      const again = (): void => {
        if (this.pointers.get(pointer) !== keyId) return;
        this.fire(key, true);
        this.repeat = { pointer, handle: this.opts.clock.set(again, this.opts.repeatIntervalMs) };
      };
      this.repeat = { pointer, handle: this.opts.clock.set(again, this.opts.repeatDelayMs) };
    } else this.armLongPress(pointer, key);
    this.emit();
  }

  /** The pointer is now over `keyId` (null: off the keyboard, which cancels it). While its popup is open, popupMove. */
  pointerMove(pointer: number, keyId: string | null): void {
    if (this.popup?.pointer === pointer) return;
    const was = this.pointers.get(pointer);
    if (was === undefined || was === keyId) return;
    this.stopRepeat(pointer);
    this.stopLongPress(pointer);
    const key = keyId === null ? undefined : this.lay.keys.get(keyId);
    if (!key || key.kind === 'gap') this.pointers.delete(pointer);
    else {
      this.pointers.set(pointer, key.id);
      this.armLongPress(pointer, key); // held on the new key: its alternatives
    }
    this.emit();
  }

  /** The finger over the open popup: item `index`, or null (away from it: letting go types nothing). */
  popupMove(pointer: number, index: number | null): void {
    const p = this.popup;
    if (!p || p.pointer !== pointer) return;
    const i = index === null || index < 0 || index >= p.items.length ? null : index;
    if (i === p.index) return;
    this.popup = { ...p, index: i };
    this.emit();
  }

  pointerUp(pointer: number): void {
    const id = this.pointers.get(pointer);
    if (id === undefined) return;
    this.pointers.delete(pointer);
    this.stopRepeat(pointer);
    this.stopLongPress(pointer);
    const p = this.popup;
    if (p && p.pointer === pointer) {
      this.popup = null;
      const item = p.index === null ? undefined : p.items[p.index];
      if (item) this.choose(this.lay.keys.get(p.key)!, item);
      this.emit();
      return;
    }
    const key = this.lay.keys.get(id)!;
    if (!key.repeat) this.fire(key, false);
    this.emit();
  }

  pointerCancel(pointer: number): void {
    if (!this.pointers.delete(pointer)) return;
    this.stopRepeat(pointer);
    this.stopLongPress(pointer);
    if (this.popup?.pointer === pointer) this.popup = null;
    this.emit();
  }

  /** Press and release in one go (keyboard or screen-reader activation of an on-screen key). */
  tap(keyId: string): void {
    const key = this.lay.keys.get(keyId);
    if (!key || key.kind === 'gap') return;
    this.fire(key, false);
    this.emit();
  }

  /** The alternatives a long press on this key offers on the visible layer. */
  altsOf(keyId: string): readonly PopupItem[] {
    const key = this.lay.keys.get(keyId);
    if (!key) return [];
    if (key.kind === 'layout-switch') {
      return (this.opts.layouts?.() ?? []).map((l) => ({ label: l.name, name: l.name, layout: l.id }));
    }
    if (key.kind === 'char' && key.out[this.layerNow()] === '') return []; // a blank key on this layer
    const list: readonly Alt[] = key.alts[this.layerNow()] ?? [];
    return list.map((a) => ({ label: a.label, name: a.name, text: a.out }));
  }

  releaseAll(): void {
    this.physical.clear();
    this.pointers.clear();
    this.stopTimers();
    this.popup = null;
    this.physicalShift = false;
    this.physicalAlt = false;
    this.emit();
  }

  // ---- internals ----------------------------------------------------------------------------------------------------
  private index(): void {
    this.byText = new Map();
    this.byCode = new Map();
    for (const l of this.lay.layers) this.byText.set(l, new Map());
    for (const k of this.lay.keys.values()) {
      if (k.kind === 'char') for (const [l, t] of Object.entries(k.out)) if (t && !this.byText.get(l)!.has(t)) this.byText.get(l)!.set(t, k.id);
      for (const c of k.codes) if (!this.byCode.has(c)) this.byCode.set(c, k.id);
    }
  }

  private modifiers(e: PhysicalKey): void {
    this.physicalShift = e.shiftKey; // true on Shift's own keydown, false on its keyup: heals a lost keyup too
    // AltGr / Option shows the third level only where the layout types it (a physical map: Khmer), never with ⌘
    this.physicalAlt = e.altGraph === true && !e.metaKey && this.lay.physical !== null;
    if (e.capsLock !== undefined) this.capsLock = e.capsLock;
  }

  private layerNow(): string {
    if (this.chosen !== this.lay.layers[0]) return this.chosen;
    // Caps Lock is Latin: a layout with its own physical map (Khmer) types the same with it on
    const upper = this.physicalShift || (this.capsLock && !this.lay.physical) || this.shift !== 'off';
    const alt = this.physicalAlt || this.level !== 'off';
    if (alt && upper && this.byText.has('alt-shift')) return 'alt-shift';
    if (alt && this.byText.has('alt')) return 'alt';
    return upper && this.byText.has('shift') ? 'shift' : this.chosen;
  }

  /** The on-screen key for a physical key: what it types (this layout's map first) on the visible page, then its code. */
  private match(e: PhysicalKey): string | undefined {
    const text = this.physicalText(e) ?? ([...e.key].length === 1 ? e.key : '');
    if (text.length > 0) {
      const layer = this.layerNow();
      const hit = this.byText.get(layer)!.get(text);
      if (hit) return hit;
      for (const l of this.lay.pages[this.lay.layerPage.get(layer)!]!.layers) {
        const any = this.byText.get(l)!.get(text);
        if (any) return any;
      }
    }
    return this.byCode.get(e.code);
  }

  private armLongPress(pointer: number, key: Key): void {
    const has = key.kind === 'layout-switch' ? Boolean(this.opts.layouts) : Object.keys(key.alts).length > 0;
    if (!has) return;
    this.stopLongPress(null);
    this.longPress = {
      pointer, key: key.id, handle: this.opts.clock.set(() => {
        this.longPress = null;
        if (this.pointers.get(pointer) !== key.id) return;
        const items = this.altsOf(key.id);
        if (items.length === 0) return;
        const at = key.kind === 'layout-switch' ? items.findIndex((i) => i.layout === this.lay.id) : 0;
        this.popup = { pointer, key: key.id, items, index: Math.max(0, at) };
        this.emit();
      }, this.opts.longPressMs),
    };
  }

  private choose(key: Key, item: PopupItem): void {
    const act = this.opts.onAction;
    if (item.layout !== undefined) {
      if (item.layout !== this.lay.id) act?.({ type: 'layout', key: key.id, to: item.layout });
      return;
    }
    if (item.text === undefined) return;
    this.typed();
    act?.({ type: 'text', text: item.text, key: key.id });
  }

  private fire(key: Key, repeat: boolean): void {
    const act = this.opts.onAction;
    switch (key.kind) {
      case 'char': {
        const layer = this.layerNow();
        const text = key.out[layer] ?? key.out[this.lay.pages[key.page]!.layers[0]!]!;
        if (!text) break; // nothing on this layer (NiDA's AltGr + A): the key types nothing, Shift and the level stay
        this.typed();
        act?.({ type: 'text', text, key: key.id });
        break;
      }
      case 'shift': {
        const now = this.opts.clock.now();
        this.shift = this.toggled(this.shift, now - this.lastShiftTap);
        this.lastShiftTap = now;
        break;
      }
      case 'level': {
        const now = this.opts.clock.now();
        this.level = this.toggled(this.level, now - this.lastLevelTap);
        this.lastLevelTap = now;
        break;
      }
      case 'layer': {
        const to = key.to[this.layerNow()] ?? key.to[this.lay.pages[key.page]!.layers[0]!]!;
        this.chosen = to;
        this.shift = 'off';
        this.level = 'off';
        break;
      }
      case 'backspace':
        act?.({ type: 'backspace', key: key.id, repeat });
        break;
      case 'enter':
        act?.({ type: 'enter', key: key.id });
        break;
      case 'layout-switch':
        act?.({ type: 'layout', key: key.id, to: null });
        break;
      case 'panel':
        act?.({ type: 'panel', key: key.id, to: key.to[this.layerNow()] ?? Object.values(key.to)[0]! });
        break;
      case 'gap':
        break;
    }
  }

  /** off -> once; once -> lock when tapped again quickly, else off; lock -> off */
  private toggled(s: ShiftState, sinceLastTap: number): ShiftState {
    if (s === 'off') return 'once';
    if (s === 'once') return sinceLastTap <= this.opts.doubleTapMs ? 'lock' : 'off';
    return 'off';
  }

  /** a character went in: Shift and the level held for one character let go */
  private typed(): void {
    if (this.shift === 'once') this.shift = 'off';
    if (this.level === 'once') this.level = 'off';
  }

  private closePopup(): void {
    const p = this.popup;
    if (!p) return;
    this.popup = null;
    this.pointers.delete(p.pointer);
  }

  private stopRepeat(pointer: number | null): void {
    if (!this.repeat || (pointer !== null && this.repeat.pointer !== pointer)) return;
    this.opts.clock.clear(this.repeat.handle);
    this.repeat = null;
  }

  private stopLongPress(pointer: number | null): void {
    if (!this.longPress || (pointer !== null && this.longPress.pointer !== pointer)) return;
    this.opts.clock.clear(this.longPress.handle);
    this.longPress = null;
  }

  private stopTimers(): void {
    this.stopRepeat(null);
    this.stopLongPress(null);
  }

  private emit(): void {
    const pressed = new Set([...this.physical.values(), ...this.pointers.values()]);
    const layer = this.layerNow();
    const s = this.current;
    const popup = this.popup;
    const samePopup = s.popup === null ? popup === null
      : popup !== null && s.popup.key === popup.key && s.popup.items === popup.items && s.popup.index === popup.index;
    const same = this.emitted === this.lay && s.layer === layer && s.shift === this.shift && s.level === this.level && samePopup
      && s.pressed.size === pressed.size && [...pressed].every((p) => s.pressed.has(p));
    if (same) return;
    const page = this.lay.pages[this.lay.layerPage.get(layer)!]!.id;
    this.emitted = this.lay;
    this.current = { layout: this.lay.id, layer, page, shift: this.shift, level: this.level, pressed, popup };
    this.opts.onChange?.(this.current);
  }
}
