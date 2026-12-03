/**
 * Keyboard shortcuts of the playground: the platform they are shown and heard in (⌘ ⌥ on a Mac, Ctrl Alt
 * elsewhere; detected), the list (one place: the help dialog, the hint under the input and the tooltips all read
 * it), and the help dialog (Kalofon Dialog + Kbd): the "?" key outside a text field, ⌘/ or Ctrl+/ anywhere, or the
 * Shortcuts button. The help can show the other platform's keys too; that is only a view, the shortcuts stay
 * those of this device.
 */
import {
  detectPlatform, isMod, isShortcutKey, joinsWithPlus, keyLabel, type KeyToken, type Platform,
} from '../keyboard/platform';
import { $ } from './dom';

// ---- platform ----------------------------------------------------------------------------------------------------
const detected = detectPlatform();

export const keys = {
  /** this device's keyboard: what the hint and tooltips show and which modifier the shortcuts listen to */
  get platform(): Platform { return detected; },
  /** Called now (the platform is fixed for the page; one place to hook a change later). */
  watch(fn: (p: Platform) => void): void { fn(detected); },
  isMod(e: KeyboardEvent): boolean { return isMod(e, detected); },
};

export const PLATFORM_NAMES: Record<Platform, string> = { mac: 'Mac', pc: 'Windows & Linux' };

// ---- the list -----------------------------------------------------------------------------------------------------
/** One shortcut: alternatives (each a combination of keys), joined by "or", or a range ("…"). */
export interface Shortcut {
  combos: KeyToken[][];
  join?: 'or' | 'range' | 'list';
  does: string;
  where?: string;
}

export const SHORTCUT_GROUPS: { title: string; items: Shortcut[] }[] = [
  {
    title: 'Typing, in the Sing Khmer field',
    items: [
      { combos: [[','], ['.'], ['?'], ['"'], ['!']], join: 'list', does: 'Insert the #1 (or the chosen one), then the mark' },
      { combos: [['Enter']], does: 'Insert the #1 (or the chosen one)', where: 'empty field: a new line' },
      {
        combos: [['alt', '←'], ['alt', '→']], join: 'or', does: 'Choose a suggestion: the one before or the next',
        where: 'Enter or a mark inserts the chosen one; with no suggestions on screen the keys are the system\'s (word by word on a Mac)',
      },
      {
        combos: [['alt', '1'], ['alt', '5']], join: 'range', does: 'Type nothing in Sing Khmer (a Mac\'s ¡ ™ £ ¢ ∞ stay out of the text)',
        where: 'Khmer (NiDA): its third level; English: the system\'s characters',
      },
      { combos: [['Space']], does: 'Keep typing: the words go to the model together', where: 'empty field: a space' },
      { combos: [['Backspace']], does: 'Delete the last Khmer letter', where: 'empty field' },
    ],
  },
  {
    title: 'Page',
    items: [
      { combos: [['mod', 'k']], does: 'Show or hide the on-screen keyboard' },
      {
        combos: [['mod', 'shift', 'Space']], does: 'Next layout: Sing Khmer, Khmer (NiDA), English',
        where: 'the system\'s own switch (⌃Space on a Mac, Win+Space on Windows) stays the system\'s',
      },
      { combos: [['altgr']], does: 'Khmer (NiDA): the third level of a key (ឯ ឱ ៖ ៈ ZWNJ …)', where: 'held with the key (Right Alt or Ctrl + Alt on Windows and Linux); on screen: the Alt key' },
      { combos: [['shift', 'altgr']], does: 'Khmer (NiDA): the fourth level, the lunar dates (᧠ … ᧿, ៰ … ៹)', where: 'held with the key' },
      { combos: [['shift', 'Space']], does: 'Khmer (NiDA): a zero width space (invisible word break)', where: 'Space alone: a space' },
      { combos: [['?'], ['mod', '/']], join: 'or', does: 'Show these shortcuts', where: '? outside a text field' },
      { combos: [['[']], does: 'Collapse or expand the side rail', where: 'wide screens, outside a text field' },
      { combos: [['Escape']], does: 'Close this help' },
    ],
  },
];

export const KEYBOARD_SHORTCUT: KeyToken[] = ['mod', 'k'];
/** next layout; not ⌃Space / Ctrl+Space, Win+Space or ⌃⌥Space: the systems' own input-source switches */
export const LAYOUT_SHORTCUT: KeyToken[] = ['mod', 'shift', 'Space'];

// ---- Kbd ------------------------------------------------------------------------------------------------------------
/** One key cap; a symbol carries its name for screen readers. */
export function kbd(token: KeyToken, p: Platform = keys.platform): HTMLElement {
  const l = keyLabel(token, p);
  const k = document.createElement('kbd');
  if (/^[⌘⌥⇧]$/.test(l.text)) k.className = 'kbd-sym'; // the Mac modifier symbols: a font that has them
  if (l.name !== l.text) {
    const shown = document.createElement('span');
    shown.setAttribute('aria-hidden', 'true');
    shown.textContent = l.text;
    const said = document.createElement('span');
    said.className = 'sr-only';
    said.textContent = l.name;
    k.append(shown, said);
  } else k.textContent = l.text;
  return k;
}

/** A combination: ⌘ K on a Mac (caps side by side), Ctrl + K elsewhere. */
export function combo(tokens: readonly KeyToken[], p: Platform = keys.platform): HTMLElement {
  const s = document.createElement('span');
  s.className = 'kbd-combo';
  tokens.forEach((t, i) => {
    if (i > 0 && joinsWithPlus(p)) s.append('+');
    s.append(kbd(t, p));
  });
  return s;
}

function shortcutKeys(sc: Shortcut, p: Platform): HTMLElement {
  const s = document.createElement('span');
  s.className = 'kbd-group';
  sc.combos.forEach((c, i) => {
    if (i > 0) {
      const sep = document.createElement('span');
      sep.className = 'kbd-then';
      sep.textContent = sc.join === 'range' ? '…' : sc.join === 'or' ? 'or' : '';
      if (sep.textContent) s.append(sep);
    }
    s.append(combo(c, p));
  });
  return s;
}

/** Fill every [data-keys="alt ←"] in `root` with the combination for this platform. */
export function renderKeyHints(root: ParentNode, p: Platform = keys.platform): void {
  for (const el of root.querySelectorAll<HTMLElement>('[data-keys]')) {
    el.replaceChildren(combo((el.dataset['keys'] ?? '').split(' ').filter(Boolean), p));
  }
}

// ---- help dialog ----------------------------------------------------------------------------------------------------
function typingTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  return t.isContentEditable || t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement;
}

export class ShortcutHelp {
  private readonly dialog: HTMLDialogElement;
  private readonly body: HTMLElement;
  private readonly choice: HTMLElement;
  private returnTo: HTMLElement | null = null;

  constructor() {
    this.dialog = $<HTMLDialogElement>('help');
    this.body = $('help-body');
    this.choice = $('help-platform');
    const open = $<HTMLButtonElement>('help-open');
    open.addEventListener('click', () => this.open());
    for (const p of ['mac', 'pc'] as const) {
      const id = `help-platform-${p}`;
      const input = document.createElement('input');
      input.type = 'radio';
      input.name = 'help-platform';
      input.id = id;
      input.value = p;
      input.addEventListener('change', () => { if (input.checked) this.show(p); }); // a view: nothing is saved or rebound
      const label = document.createElement('label');
      label.htmlFor = id;
      label.textContent = PLATFORM_NAMES[p];
      this.choice.append(input, label);
    }
    const note = document.createElement('span');
    note.className = 'meta';
    note.textContent = `this device: ${PLATFORM_NAMES[keys.platform]}`;
    this.choice.after(note);
    open.setAttribute('aria-keyshortcuts', `? ${keys.platform === 'mac' ? 'Meta' : 'Control'}+/`);
    this.show(keys.platform);
    $('help-close').addEventListener('click', () => this.dialog.close());
    this.dialog.addEventListener('close', () => {
      // the close event comes a task later: if the person already moved on (clicked the field), leave the focus there
      const a = document.activeElement;
      if (!a || a === document.body || this.dialog.contains(a)) this.returnTo?.focus({ preventScroll: true });
      this.returnTo = null;
    });
    // a click on the backdrop (outside the box) closes it
    this.dialog.addEventListener('click', (e) => { if (e.target === this.dialog) this.dialog.close(); });
    document.addEventListener('keydown', (e) => {
      if (e.defaultPrevented || e.isComposing || this.dialog.open) return;
      // the dialog lives in the playground view: in another view it would open hidden and make the page inert
      if ((document.body.dataset['view'] ?? 'playground') !== 'playground') return;
      // ⌘/ or Ctrl+/ by the layout's character; with Shift held a US keyboard gives "?" there (Ctrl+Shift+/)
      const slash = (isShortcutKey(e, '/', 'Slash') || e.key === '?') && keys.isMod(e) && !e.altKey;
      const question = e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey && !typingTarget(e.target);
      if (!slash && !question) return;
      e.preventDefault();
      this.open();
    });
  }

  get isOpen(): boolean {
    return this.dialog.open;
  }

  open(): void {
    if (this.dialog.open) return;
    this.returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.show(keys.platform); // opens on this device's keys
    this.dialog.showModal();
  }

  /** Show the list with one platform's keys (this device's, or the other one to compare). */
  private show(p: Platform): void {
    for (const i of this.choice.querySelectorAll('input')) i.checked = i.value === p;
    this.render(p);
  }

  private render(p: Platform): void {
    const groups = SHORTCUT_GROUPS.map((g) => {
      const sec = document.createElement('section');
      sec.className = 'sc-group';
      const h = document.createElement('h3');
      h.className = 'label';
      h.textContent = g.title;
      const dl = document.createElement('dl');
      dl.className = 'sc-list';
      for (const sc of g.items) {
        const dt = document.createElement('dt');
        dt.append(shortcutKeys(sc, p));
        const dd = document.createElement('dd');
        dd.textContent = sc.does;
        if (sc.where) {
          const w = document.createElement('span');
          w.className = 'sub';
          w.textContent = sc.where;
          dd.append(' ', w);
        }
        const row = document.createElement('div');
        row.className = 'sc-row';
        row.append(dt, dd);
        dl.append(row);
      }
      sec.append(h, dl);
      return sec;
    });
    this.body.replaceChildren(...groups);
  }
}
