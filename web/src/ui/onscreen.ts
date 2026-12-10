/**
 * The on-screen keyboard of the playground: the headless core (keyboard/core) + its DOM renderer (keyboard/dom),
 * shown or hidden by the button inside the text field or ⌘K / Ctrl+K, kept in localStorage
 * (khmerophon.keyboard = shown | hidden).
 *
 * Default when nothing is stored: shown on a touch-only device (pointer: coarse, no hover), where it stands in for
 * the phone's own keyboard (the field gets inputmode="none", so the two never fight; it is also how a phone keyboard
 * behaves, a key at a time, no autocorrect); hidden with a mouse or trackpad, where the real keyboard is faster and
 * the space goes to the suggestions.
 *
 * Layouts (docs/KEYBOARD.md §3.4): Romanized Khmer, Khmer (NiDA), English, switched by the globe key (a long press: the
 * list), the layout chip in the field, or ⌘⇧Space / Ctrl+Shift+Space. The host carries the layout too (data-layout),
 * the keyboard shown or not. Every visit opens in Romanized Khmer: the choice
 * lasts for this page only, in memory (a stored Khmer or English made the next visit look like a keyboard without
 * suggestions; the old khmerophon.layout key is removed at start). The layout applies to the real keys too, shown or
 * hidden: in Khmer they type NiDA on any system keyboard. Where keys go is the page's choice (KeyRouting): Romanized Khmer
 * feeds the model, Khmer and English type straight into the text.
 *
 * A layout with a wide variant (Khmer NiDA: the full grid with the number row) shows it while the keyboard's container
 * has room for it (`minWidth`), the phone rows otherwise; a resize swaps them, keeping the page, Shift and the level.
 *
 * Panel keys open the media panel (emoji) in place of the keys, loaded the first time. Nothing typed is stored or
 * logged here.
 */
import { KeyboardCore, type KeyAction, type Layout } from '../keyboard/core';
import { KeyboardView, mirrorPhysicalKeys, typePhysicalKeys } from '../keyboard/dom';
import { getLayout, isLayoutId, layoutNames, nextLayout, type LayoutId } from '../keyboard/layouts';
import type { MediaPanel } from '../keyboard/media';
import { ariaShortcut, isShortcutKey, shortcutText } from '../keyboard/platform';
import { KEYBOARD_SHORTCUT, keys, LAYOUT_SHORTCUT } from './shortcuts';
import { refreshTooltip, tooltip } from './tooltip';

const KEY = 'khmerophon.keyboard';
/** where earlier versions kept the layout across visits; no longer read or written, removed at start */
const OLD_LAYOUT_KEY = 'khmerophon.layout';
/** px under a layout's minWidth the wide grid stays (more than a scrollbar: no flip-flop at the edge) */
const WIDE_SLACK = 32;
/** every visit starts here: the layout with the model's suggestions */
export const START_LAYOUT: LayoutId = 'sing-qwerty';

export interface KeyTarget {
  keyText(text: string): void;
  keyBackspace(): void;
  keyEnter(): void;
  /** text from a panel (an emoji): into the text; in Romanized Khmer the Latin's #1 goes in first, like a mark */
  insert(text: string): void;
}

/** Where a layout's keys go, decided by the page. */
export interface KeyRouting {
  /** Romanized Khmer (km-Latn): the model's input; Khmer, English: straight into the text */
  targetFor(layout: Layout): KeyTarget;
  /** the layout in use changed (also called once at start) */
  layoutChanged(layout: Layout): void;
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

const KHMER_RUN = /([ក-៿᧠-᧿]+)/;

/**
 * The chip's short name. In a chip that is not Khmer (Romanized Khmer's `a→ក`), a Khmer letter gets its own
 * lang="km" span, so it is drawn in the Khmer font at the Khmer minimum (docs/DESIGN.md §1, typing.css). The runs go
 * in one line box: the chip is a grid, which would stack its children.
 */
function chipParts(short: string, lang: string): (string | HTMLElement)[] {
  if (lang === 'km' || !KHMER_RUN.test(short)) return [short];
  const line = document.createElement('span');
  line.append(...short.split(KHMER_RUN).filter((part) => part !== '').map((part) => {
    if (!KHMER_RUN.test(part)) return part;
    const span = document.createElement('span');
    span.lang = 'km';
    span.textContent = part;
    return span;
  }));
  return [line];
}

/** Drop the layout an earlier version kept across visits (a returning visitor would open in it otherwise). */
function forgetOldLayout(): void {
  try {
    localStorage.removeItem(OLD_LAYOUT_KEY);
  } catch {
    /* storage blocked: nothing was kept either */
  }
}

export function touchOnly(): boolean {
  return matchMedia('(pointer: coarse) and (hover: none)').matches;
}

export class OnScreenKeyboard {
  private readonly el: OnScreenElements;
  private readonly routing: KeyRouting;
  private readonly core: KeyboardCore;
  private view: KeyboardView | null = null;
  private media: MediaPanel | null = null;
  private mediaLoading: Promise<MediaPanel> | null = null;
  private shownNow = false;
  private layoutId: LayoutId;
  private readonly chip: HTMLButtonElement;
  private readonly said: HTMLElement;

  constructor(el: OnScreenElements, routing: KeyRouting) {
    this.el = el;
    this.routing = routing;
    const { toggle, field } = el;
    forgetOldLayout();
    this.layoutId = START_LAYOUT;
    // the core exists from the start: the layout also decides what the real keys type (Khmer), keyboard shown or not
    this.core = new KeyboardCore(getLayout(this.layoutId), {
      onAction: (a) => this.act(a),
      onChange: (s) => this.view?.paint(s),
      layouts: () => layoutNames().map((l) => ({ id: l.id, name: l.name })),
    });
    mirrorPhysicalKeys(field, this.core, () => this.shownNow);
    typePhysicalKeys(field, this.core, (t) => this.target.keyText(t));

    toggle.addEventListener('mousedown', (e) => e.preventDefault()); // the field keeps the focus
    toggle.addEventListener('click', () => this.toggle(true));
    tooltip(toggle, () => this.tip());
    keys.watch((p) => toggle.setAttribute('aria-keyshortcuts', ariaShortcut(KEYBOARD_SHORTCUT, p)));

    // the layout indicator: the active layout's short name in the field, a click switches to the next one
    this.chip = document.createElement('button');
    this.chip.type = 'button';
    this.chip.id = 'kbd-layout';
    this.chip.className = 'field-btn kbd-layout';
    this.chip.addEventListener('mousedown', (e) => e.preventDefault());
    this.chip.addEventListener('click', () => this.next());
    tooltip(this.chip, () => this.chipTip());
    keys.watch((p) => this.chip.setAttribute('aria-keyshortcuts', ariaShortcut(LAYOUT_SHORTCUT, p)));
    toggle.before(this.chip);
    this.said = document.createElement('span');
    this.said.className = 'sr-only';
    this.said.setAttribute('aria-live', 'polite');
    this.chip.after(this.said);

    document.addEventListener('keydown', (e) => {
      if (e.defaultPrevented || e.isComposing || e.altKey || !keys.isMod(e)) return;
      if (document.querySelector('dialog[open]')) return;
      if ((document.body.dataset['view'] ?? 'playground') !== 'playground') return; // hidden in other views
      if (!e.shiftKey && isShortcutKey(e, 'k', 'KeyK')) {
        e.preventDefault();
        this.toggle(true);
      } else if (e.shiftKey && e.code === 'Space') { // ⌘⇧Space / Ctrl+Shift+Space: not the system's own switch
        e.preventDefault();
        this.next();
      }
    });
    this.applyLayout(false);
    this.set(stored() ?? touchOnly(), false, false);
    // the wide grid when there is room: watch the container the keyboard fills (the keyboard itself has a max width)
    const room = el.host.parentElement;
    if (room && typeof ResizeObserver !== 'undefined') new ResizeObserver(() => this.fit()).observe(room);
  }

  get shown(): boolean {
    return this.shownNow;
  }

  /** The layout in use. */
  get layout(): Layout {
    return this.core.layout;
  }

  toggle(remember: boolean): void {
    this.set(!this.shownNow, remember, true);
  }

  /**
   * The page went elsewhere (another view): every key still held, a long press waiting and an open long-press row
   * are let go, typing nothing (a finger lifted later, even with the pointer captured, finds nothing held).
   */
  release(): void {
    this.core.releaseAll();
    this.media?.release(); // the panel's held backspace
  }

  /** Use layout `id`, for the rest of this page (not stored: the next visit opens in Romanized Khmer again). */
  setLayout(id: LayoutId): void {
    if (id === this.layoutId) return;
    this.layoutId = id;
    this.fit();
    this.applyLayout(true);
  }

  next(): void {
    this.setLayout(nextLayout(this.layoutId));
  }

  /**
   * The layout's variant for the room there is: its wide grid when the container is at least its minWidth wide; back
   * to the phone rows only WIDE_SLACK px below that, so a scrollbar that the taller grid brings (and that narrows the
   * container) cannot flip the two back and forth.
   */
  private fit(): void {
    const layout = getLayout(this.layoutId);
    const room = this.el.host.parentElement?.clientWidth ?? 0;
    const wideNow = this.core.layout === layout.wide;
    const wide = layout.wide !== null && room >= layout.minWidth - (wideNow ? WIDE_SLACK : 0);
    const want = wide ? layout.wide : layout;
    if (want !== this.core.layout) this.core.setLayout(want);
  }

  private get target(): KeyTarget {
    return this.routing.targetFor(this.core.layout);
  }

  private applyLayout(announce: boolean): void {
    const l = this.core.layout;
    const next = getLayoutName(nextLayout(this.layoutId));
    this.chip.lang = l.lang === 'km-Latn' ? 'en' : l.lang;
    this.chip.replaceChildren(...chipParts(l.short, this.chip.lang));
    this.chip.dataset['layout'] = l.id;
    this.chip.setAttribute('aria-label', `Keyboard layout: ${l.name}. Switch to ${next}`);
    refreshTooltip(this.chip, this.chipTip());
    this.el.host.dataset['layout'] = l.id;
    this.routing.layoutChanged(l);
    if (announce) this.said.textContent = `Keyboard: ${l.name}`;
  }

  private tip(): string {
    return `${this.shownNow ? 'Hide' : 'Show'} the on-screen keyboard (${shortcutText(KEYBOARD_SHORTCUT, keys.platform)})`;
  }

  private chipTip(): string {
    return `Keyboard: ${this.core.layout.name}. Next: ${getLayoutName(nextLayout(this.layoutId))} (${shortcutText(LAYOUT_SHORTCUT, keys.platform)})`;
  }

  private set(shown: boolean, remember: boolean, focus: boolean): void {
    const { host, toggle, field } = this.el;
    this.shownNow = shown;
    host.hidden = !shown;
    if (shown) this.fit();
    if (shown && !this.view) this.build();
    toggle.setAttribute('aria-pressed', String(shown));
    // shown: the phone's own keyboard stays down; hidden: it comes back for the field
    field.inputMode = shown ? 'none' : 'text';
    if (!shown) {
      this.core.releaseAll();
      this.closePanel();
    }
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
    this.view = new KeyboardView(this.el.host, this.core);
  }

  private act(a: KeyAction): void {
    switch (a.type) {
      case 'text': this.target.keyText(a.text); break;
      case 'backspace': this.target.keyBackspace(); break;
      case 'enter': this.target.keyEnter(); break;
      case 'layout': this.setLayout(a.to !== null && isLayoutId(a.to) ? a.to : nextLayout(this.layoutId)); break;
      case 'panel': void this.openPanel(a.to); break;
    }
  }

  // ---- media panel (emoji), in place of the keys ------------------------------------------------------------------
  private async openPanel(id: string): Promise<void> {
    const view = this.view;
    if (!view) return;
    this.mediaLoading ??= import('../keyboard/media').then((m) => {
      const panel = new m.MediaPanel({
        insertText: (t) => this.target.insert(t),
        backspace: () => this.target.keyBackspace(),
        close: () => this.closePanel(),
      }, [m.emojiProvider()], { allowNetwork: () => false }); // no network provider is switched on (there is no switch yet)
      view.root.append(panel.root);
      return panel;
    });
    let panel: MediaPanel;
    try {
      panel = await this.mediaLoading;
    } catch {
      this.mediaLoading = null; // offline before it was saved: the next press tries again
      return;
    }
    if (!this.shownNow) return;
    this.media = panel;
    this.core.releaseAll();
    view.root.style.setProperty('--kb-keys-height', `${view.keys.offsetHeight}px`);
    view.keys.hidden = true;
    view.root.dataset['panel'] = id;
    panel.open(id);
  }

  private closePanel(): void {
    if (!this.media || !this.view) return;
    this.media.hide();
    this.view.keys.hidden = false;
    delete this.view.root.dataset['panel'];
    this.media = null;
  }
}

function getLayoutName(id: LayoutId): string {
  return layoutNames().find((l) => l.id === id)?.name ?? id;
}
