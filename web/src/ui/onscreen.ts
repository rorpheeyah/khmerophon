/**
 * The on-screen keyboard of the playground: the headless core (keyboard/core) + its DOM renderer (keyboard/dom),
 * shown or hidden by the button inside the Sing Khmer field or ⌘K / Ctrl+K, kept in localStorage
 * (khmerophon.keyboard = shown | hidden).
 *
 * Default when nothing is stored: shown on a touch-only device (pointer: coarse, no hover), where it stands in for
 * the phone's own keyboard (the field gets inputmode="none", so the two never fight; it is also how the Android
 * keyboard will behave, a key at a time, no autocorrect); hidden with a mouse or trackpad, where the real keyboard
 * is faster and the space goes to the suggestions.
 *
 * Its keys go through TypingView's key methods, the same rules as the real keyboard's keys. Physical keys pressed in
 * the field light their on-screen key. Nothing typed is stored or logged here.
 */
import { KeyboardCore, type KeyAction } from '../keyboard/core';
import { KeyboardView, mirrorPhysicalKeys } from '../keyboard/dom';
import { getLayout } from '../keyboard/layouts';
import { ariaShortcut, isShortcutKey, shortcutText } from '../keyboard/platform';
import { KEYBOARD_SHORTCUT, keys } from './shortcuts';
import { refreshTooltip, tooltip } from './tooltip';

const KEY = 'khmerophon.keyboard';

export interface KeyTarget {
  keyText(text: string): void;
  keyBackspace(): void;
  keyEnter(): void;
}

export interface OnScreenElements {
  host: HTMLElement;
  toggle: HTMLButtonElement;
  field: HTMLTextAreaElement;
}

function stored(): boolean | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === 'shown' ? true : v === 'hidden' ? false : null;
  } catch {
    return null;
  }
}

export function touchOnly(): boolean {
  return matchMedia('(pointer: coarse) and (hover: none)').matches;
}

export class OnScreenKeyboard {
  private readonly el: OnScreenElements;
  private readonly target: KeyTarget;
  private core: KeyboardCore | null = null;
  private shownNow = false;

  constructor(el: OnScreenElements, target: KeyTarget) {
    this.el = el;
    this.target = target;
    const { toggle } = el;
    toggle.addEventListener('mousedown', (e) => e.preventDefault()); // the field keeps the focus
    toggle.addEventListener('click', () => this.toggle(true));
    tooltip(toggle, () => this.tip());
    keys.watch((p) => toggle.setAttribute('aria-keyshortcuts', ariaShortcut(KEYBOARD_SHORTCUT, p)));
    document.addEventListener('keydown', (e) => {
      if (e.defaultPrevented || e.isComposing || e.altKey || e.shiftKey || !keys.isMod(e)) return;
      if (!isShortcutKey(e, 'k', 'KeyK')) return;
      if (document.querySelector('dialog[open]')) return;
      if ((document.body.dataset['view'] ?? 'playground') !== 'playground') return; // hidden in other views
      e.preventDefault();
      this.toggle(true);
    });
    this.set(stored() ?? touchOnly(), false, false);
  }

  get shown(): boolean {
    return this.shownNow;
  }

  toggle(remember: boolean): void {
    this.set(!this.shownNow, remember, true);
  }

  private tip(): string {
    return `${this.shownNow ? 'Hide' : 'Show'} the on-screen keyboard (${shortcutText(KEYBOARD_SHORTCUT, keys.platform)})`;
  }

  private set(shown: boolean, remember: boolean, focus: boolean): void {
    const { host, toggle, field } = this.el;
    this.shownNow = shown;
    if (shown && !this.core) this.build();
    host.hidden = !shown;
    toggle.setAttribute('aria-pressed', String(shown));
    // shown: the phone's own keyboard stays down; hidden: it comes back for the field
    field.inputMode = shown ? 'none' : 'text';
    if (!shown) this.core?.releaseAll();
    if (remember) {
      try {
        localStorage.setItem(KEY, shown ? 'shown' : 'hidden');
      } catch {
        /* storage blocked: this page only */
      }
    }
    refreshTooltip(toggle, this.tip());
    if (focus) {
      // a focused field reads inputmode again when it gets the focus back (phones open or close their keyboard)
      if (document.activeElement === field && touchOnly()) field.blur();
      field.focus({ preventScroll: true });
    }
  }

  private build(): void {
    const core = new KeyboardCore(getLayout('sing-qwerty'), {
      onAction: (a) => this.act(a),
      onChange: (s) => view.paint(s),
    });
    const view = new KeyboardView(this.el.host, core, { label: 'On-screen keyboard, Sing Khmer' });
    mirrorPhysicalKeys(this.el.field, core, () => this.shownNow);
    this.core = core;
  }

  private act(a: KeyAction): void {
    if (a.type === 'text') this.target.keyText(a.text);
    else if (a.type === 'backspace') this.target.keyBackspace();
    else this.target.keyEnter();
  }
}
