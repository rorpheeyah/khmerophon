/**
 * The headless keyboard (docs/KEYBOARD.md §2): key state and behaviour, no DOM. A renderer (keyboard/dom/ in the
 * browser; later perhaps Android) draws `state` and feeds events in; the page acts on the actions that come out.
 *
 *   events in    physicalDown / physicalUp   a key of the real keyboard (only mirrored: the browser types it)
 *                pointerDown / pointerMove / pointerUp / pointerCancel   mouse, pen or finger on an on-screen key
 *                tap                          an on-screen key activated without a pointer (screen reader, tests)
 *                releaseAll                   focus left the page, the keyboard was hidden
 *   state out    layer (base / shift), shift (off / once / lock), pressed (key ids lit now)
 *   actions out  text, backspace, enter       only from on-screen keys
 *
 * Rules, like a phone keyboard: a char key types on release, on the key under the pointer then (slide to correct);
 * backspace acts on press and repeats while held; Shift once = the next char only, Shift twice quickly = lock.
 * A physical key lights the key that types the same character on the visible layer (so AZERTY or Dvorak light the
 * right key), else the key with its KeyboardEvent.code; held Shift or Caps Lock shows the shift layer. Keys held
 * with Ctrl, Alt or Meta are shortcuts, not typing: they do not light. Nothing is logged or kept after release.
 */
import type { Key, Layout } from './layout';

export type ShiftState = 'off' | 'once' | 'lock';

export interface KeyboardState {
  readonly layer: string;
  readonly shift: ShiftState;
  /** ids of the keys lit now (physical or pointer) */
  readonly pressed: ReadonlySet<string>;
}

export type KeyAction =
  | { readonly type: 'text'; readonly text: string; readonly key: string }
  | { readonly type: 'backspace'; readonly key: string; readonly repeat: boolean }
  | { readonly type: 'enter'; readonly key: string };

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
  /** two Shift taps within this = lock */
  doubleTapMs?: number;
}

const defaultClock: Clock = {
  now: () => performance.now(),
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export class KeyboardCore {
  readonly layout: Layout;
  private readonly opts: Required<Omit<KeyboardOptions, 'onAction' | 'onChange'>> & Pick<KeyboardOptions, 'onAction' | 'onChange'>;
  private shift: ShiftState = 'off';
  private physicalShift = false;
  private capsLock = false;
  private lastShiftTap = Number.NEGATIVE_INFINITY;
  /** physical code -> lit key id */
  private readonly physical = new Map<string, string>();
  /** pointer id -> key id under it */
  private readonly pointers = new Map<number, string>();
  private repeat: { pointer: number; handle: unknown } | null = null;
  /** per layer: typed text -> key id; and physical code -> key id */
  private readonly byText = new Map<string, Map<string, string>>();
  private readonly byCode = new Map<string, string>();
  private current: KeyboardState;

  constructor(layout: Layout, options: KeyboardOptions = {}) {
    this.layout = layout;
    this.opts = { clock: defaultClock, repeatDelayMs: 400, repeatIntervalMs: 60, doubleTapMs: 350, ...options };
    for (const l of layout.layers) this.byText.set(l, new Map());
    for (const k of layout.keys.values()) {
      if (k.kind === 'char') for (const [l, t] of Object.entries(k.out)) if (!this.byText.get(l)!.has(t)) this.byText.get(l)!.set(t, k.id);
      for (const c of k.codes) if (!this.byCode.has(c)) this.byCode.set(c, k.id);
    }
    this.current = { layer: layout.layers[0]!, shift: 'off', pressed: new Set() };
  }

  get state(): KeyboardState {
    return this.current;
  }

  // ---- physical keys (mirrored) ----------------------------------------------------------------------------------
  physicalDown(e: PhysicalKey): void {
    this.modifiers(e);
    if (!(e.ctrlKey || e.altKey || e.metaKey)) {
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
    const key = this.layout.keys.get(keyId);
    if (!key || key.kind === 'gap') return;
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
    }
    this.emit();
  }

  /** The pointer is now over `keyId` (null: off the keyboard, which cancels it). */
  pointerMove(pointer: number, keyId: string | null): void {
    const was = this.pointers.get(pointer);
    if (was === undefined || was === keyId) return;
    this.stopRepeat(pointer);
    const key = keyId === null ? undefined : this.layout.keys.get(keyId);
    if (!key || key.kind === 'gap') this.pointers.delete(pointer);
    else this.pointers.set(pointer, key.id);
    this.emit();
  }

  pointerUp(pointer: number): void {
    const id = this.pointers.get(pointer);
    if (id === undefined) return;
    this.pointers.delete(pointer);
    this.stopRepeat(pointer);
    const key = this.layout.keys.get(id)!;
    if (!key.repeat) this.fire(key, false);
    this.emit();
  }

  pointerCancel(pointer: number): void {
    if (!this.pointers.delete(pointer)) return;
    this.stopRepeat(pointer);
    this.emit();
  }

  /** Press and release in one go (keyboard or screen-reader activation of an on-screen key). */
  tap(keyId: string): void {
    const key = this.layout.keys.get(keyId);
    if (!key || key.kind === 'gap') return;
    this.fire(key, false);
    this.emit();
  }

  releaseAll(): void {
    this.physical.clear();
    this.pointers.clear();
    this.stopRepeat(null);
    this.physicalShift = false;
    this.emit();
  }

  // ---- internals ----------------------------------------------------------------------------------------------------
  private modifiers(e: PhysicalKey): void {
    this.physicalShift = e.shiftKey; // true on Shift's own keydown, false on its keyup: heals a lost keyup too
    if (e.capsLock !== undefined) this.capsLock = e.capsLock;
  }

  private layerNow(): string {
    const upper = this.physicalShift || this.capsLock || this.shift !== 'off';
    return upper && this.byText.has('shift') ? 'shift' : this.layout.layers[0]!;
  }

  /** The on-screen key for a physical key: what it types on the visible layer, any layer, then its code. */
  private match(e: PhysicalKey): string | undefined {
    if (e.key.length > 0 && [...e.key].length === 1) {
      const layer = this.layerNow();
      const hit = this.byText.get(layer)!.get(e.key);
      if (hit) return hit;
      for (const m of this.byText.values()) {
        const any = m.get(e.key);
        if (any) return any;
      }
    }
    return this.byCode.get(e.code);
  }

  private fire(key: Key, repeat: boolean): void {
    const act = this.opts.onAction;
    switch (key.kind) {
      case 'char': {
        const layer = this.layerNow();
        const text = key.out[layer] ?? key.out[this.layout.layers[0]!]!;
        if (this.shift === 'once') this.shift = 'off';
        act?.({ type: 'text', text, key: key.id });
        break;
      }
      case 'shift': {
        const now = this.opts.clock.now();
        if (this.shift === 'off') this.shift = 'once';
        else if (this.shift === 'once') this.shift = now - this.lastShiftTap <= this.opts.doubleTapMs ? 'lock' : 'off';
        else this.shift = 'off';
        this.lastShiftTap = now;
        break;
      }
      case 'backspace':
        act?.({ type: 'backspace', key: key.id, repeat });
        break;
      case 'enter':
        act?.({ type: 'enter', key: key.id });
        break;
      case 'gap':
        break;
    }
  }

  private stopRepeat(pointer: number | null): void {
    if (!this.repeat || (pointer !== null && this.repeat.pointer !== pointer)) return;
    this.opts.clock.clear(this.repeat.handle);
    this.repeat = null;
  }

  private emit(): void {
    const pressed = new Set([...this.physical.values(), ...this.pointers.values()]);
    const layer = this.layerNow();
    const s = this.current;
    const same = s.layer === layer && s.shift === this.shift && s.pressed.size === pressed.size && [...pressed].every((p) => s.pressed.has(p));
    if (same) return;
    this.current = { layer, shift: this.shift, pressed };
    this.opts.onChange?.(this.current);
  }
}
