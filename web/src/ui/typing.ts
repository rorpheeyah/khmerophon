/**
 * Main view: the Khmer output, the live #1 and the top-5 list, the romanized Khmer input and its on-screen keyboard
 * (a keyboard's text box, candidate bar and keys). The rules live in sing-composer.ts (docs/TYPING.md); this file
 * maps browser events onto them and draws. A key of the on-screen keyboard (keyText / keyBackspace / keyEnter) takes the same path as
 * the same key on the real keyboard.
 *
 * Layouts (docs/KEYBOARD.md §3.4): in Romanized Khmer the keys feed the model (this view is the KeyTarget); in Khmer and
 * English they type straight into the text, no model (DirectTarget), and so do the real keys and a phone's own
 * keyboard: the field stays empty and every character goes into the text. Switching away from Romanized Khmer puts the
 * Latin still typed in first, as its #1. A word-suggestion hook (keyboard/suggest.ts) is asked after each direct key.
 * There the suggestion box says where Khmer suggestions are and offers the way back: one tap, or the layout shortcut.
 *
 * Typed text is only ever put into the page with textContent (never as HTML) and never sent anywhere.
 */
import type { EngineSettings } from '../engine/settings';
import type { Layout } from '../keyboard/core';
import { isLayoutId, nextLayout, type LayoutId } from '../keyboard/layouts';
import { lastWord, wordSuggester } from '../keyboard/suggest';
import '../styles/typing.css';
import { Composer, dropLast, PUNCT } from './sing-composer';
import { $, copyText } from './dom';
import { swapIcon } from './icon-dom';
import { OnScreenKeyboard, START_LAYOUT, type KeyRouting, type KeyTarget } from './onscreen';
import { combo, keys, LAYOUT_SHORTCUT, renderKeyHints, ShortcutHelp } from './shortcuts';

export interface TypingElements {
  sing: HTMLTextAreaElement;
  result: HTMLElement;
  best: HTMLButtonElement;
  bestMeta: HTMLElement;
  top5: HTMLOListElement;
  top5Meta: HTMLElement;
  top5Hint: HTMLElement;
  copy: HTMLButtonElement;
  clear: HTMLButtonElement;
  announce: HTMLElement;
  hint: HTMLElement;
}

export function typingElements(): TypingElements {
  return {
    sing: $('sing'), result: $('result'), best: $('best'), bestMeta: $('best-meta'), top5: $('top5'),
    top5Meta: $('top5-meta'), top5Hint: $('top5-hint'), copy: $('copy'), clear: $('clear'), announce: $('announce'),
    hint: $('sing-hint'),
  };
}

const ms = (x: number): string => `${x < 10 ? x.toFixed(1) : x.toFixed(0)} ms`;

const PICTOGRAPHIC = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u;
let graphemes: Intl.Segmenter | null = null;

/**
 * Code points Backspace deletes at the end of `text`: a whole emoji (a ZWJ sequence, a flag, a keycap), else one
 * (a Khmer cluster is typed a code point at a time, so it is deleted that way too).
 */
export function deleteCount(text: string): number {
  graphemes ??= new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  let last = '';
  for (const g of graphemes.segment(text.slice(-48))) last = g.segment;
  return PICTOGRAPHIC.test(last) ? Math.max(1, [...last].length) : 1;
}

/** Khmer and English keys: straight into the text, no model (the field stays empty). */
class DirectTarget implements KeyTarget {
  private readonly view: TypingView;
  constructor(view: TypingView) { this.view = view; }
  keyText(text: string): void { this.view.insert(text); }
  keyBackspace(): void { this.view.keyBackspace(); }
  keyEnter(): void { this.view.keyEnter(); }
  insert(text: string): void { this.view.insert(text); }
}

/** Word suggestions in a direct layout (from a registered WordSuggester; none ship yet). */
interface WordList {
  /** the text they belong to, the word they replace */
  forText: string;
  word: string;
  items: readonly string[];
}

export class TypingView implements KeyTarget, KeyRouting {
  private readonly el: TypingElements;
  private readonly settings: () => EngineSettings;
  composer!: Composer;
  private composing = false;
  private lastBest = '';
  private announced = '';
  private copyTimer: ReturnType<typeof setTimeout> | undefined;
  private refocus = false;
  keyboard!: OnScreenKeyboard;
  help!: ShortcutHelp;
  /** null: Romanized Khmer (keys feed the model); else the language of a layout typing straight into the text */
  private direct: string | null = null;
  private layoutId: LayoutId = START_LAYOUT;
  /** the way back to Romanized Khmer, in the empty suggestion row of Khmer / English (made the first time it shows) */
  private toSing: { root: HTMLElement; times: HTMLElement } | null = null;
  private readonly directTarget = new DirectTarget(this);
  private words: WordList | null = null;
  private dropComposition = false;
  /** the suggestion chosen with Alt / Option + ← →: which list (its id) and which chip; null = the #1. It lives only
   *  as long as that list is on screen and fresh, and is used up when it goes in. */
  private chosen: { list: string; index: number } | null = null;
  /** an id per suggestion list drawn (never the typed text): a new list, a new id */
  private readonly listIds = new WeakMap<object, string>();
  private nextListId = 1;
  /** a polite live region for the choice (made at start: a region that appears and speaks at once is often missed) */
  private readonly choiceSaid: HTMLElement = document.createElement('p');
  /** while > 0, render() only notes that it is due (one draw for several composer changes in one key) */
  private holdRender = 0;
  private renderDue = false;
  private fieldLabel: HTMLElement | null = null;
  private fieldMeta: HTMLElement | null = null;

  constructor(el: TypingElements, settings: () => EngineSettings) {
    this.el = el;
    this.settings = settings;
  }

  attach(composer: Composer): void {
    this.composer = composer;
    const { sing } = this.el;
    sing.addEventListener('compositionstart', () => { this.composing = true; });
    sing.addEventListener('compositionend', () => {
      this.composing = false;
      // the layout changed while composing: that Latin went in already (its #1), the field just empties
      if (this.dropComposition) { this.dropComposition = false; sing.value = ''; this.render(); return; }
      this.fromInput();
    });
    sing.addEventListener('beforeinput', (e) => this.beforeInput(e));
    sing.addEventListener('keydown', (e) => this.keyDown(e));
    sing.addEventListener('input', () => {
      if (this.composing) { if (this.direct === null) composer.input(sing.value); } // a phone keyboard's word in progress: as is
      else this.fromInput();
    });

    // tapping a suggestion keeps the focus (and a phone's keyboard) in the input
    for (const target of [this.el.top5, this.el.best]) {
      target.addEventListener('pointerdown', () => { this.refocus = document.activeElement === sing; });
      target.addEventListener('mousedown', (e) => e.preventDefault());
    }
    this.el.top5.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest('button');
      if (!b || b.disabled) return;
      if (b.dataset['word'] !== undefined) this.pickWord(Number(b.dataset['word']));
      else if (b.dataset['keep'] !== undefined) composer.keepLatin();
      else composer.pick(Number(b.dataset['i']));
      this.afterTap(e);
    });
    this.el.best.addEventListener('click', (e) => { composer.pick(0); this.afterTap(e); });
    this.el.copy.addEventListener('click', () => void this.copy());
    this.el.clear.addEventListener('click', () => { composer.clear(); sing.focus(); });
    // the output is read, not typed in: a click that selects nothing goes to the input
    this.el.result.addEventListener('click', () => {
      const sel = getSelection();
      if (sel && !sel.isCollapsed && this.el.result.contains(sel.anchorNode)) return; // selecting text to copy
      sing.focus({ preventScroll: true });
    });

    this.help = new ShortcutHelp();
    this.choiceSaid.className = 'sr-only';
    this.choiceSaid.setAttribute('aria-live', 'polite');
    this.choiceSaid.lang = 'en';
    this.el.announce.after(this.choiceSaid);
    this.fieldLabel = document.querySelector<HTMLElement>('label[for="sing"]');
    this.fieldMeta = this.fieldLabel?.nextElementSibling instanceof HTMLElement ? this.fieldLabel.nextElementSibling : null;
    this.keyboard = new OnScreenKeyboard({ host: $('kbd'), toggle: $('kbd-toggle'), field: sing }, this);
    keys.watch((p) => renderKeyHints(this.el.hint, p));
  }

  // ---- layouts: where the keys go ------------------------------------------------------------------------------
  targetFor(layout: Layout): KeyTarget {
    return layout.lang === 'km-Latn' ? this : this.directTarget;
  }

  layoutChanged(layout: Layout): void {
    const direct = layout.lang === 'km-Latn' ? null : layout.lang;
    const { sing } = this.el;
    // out of Romanized Khmer: the Latin still typed goes in as its #1 (like Enter), the field is the direct one's now
    if (direct !== null && this.direct === null && this.composer.buffer.length > 0) {
      this.composer.commitBest('');
      if (this.composing) this.dropComposition = true;
    }
    this.direct = direct;
    if (isLayoutId(layout.id)) this.layoutId = layout.id;
    this.words = null;
    sing.placeholder = direct === null ? 'Type here, e.g. nh tv psar' : 'Straight into the text';
    if (direct === null) sing.removeAttribute('lang');
    else sing.lang = direct;
    if (this.fieldLabel) this.fieldLabel.textContent = layout.name;
    if (this.fieldMeta) this.fieldMeta.textContent = direct === null ? 'type here, in Latin letters' : 'straight into the text';
    this.el.hint.hidden = direct !== null; // its rules (marks insert the #1) are Romanized Khmer's
    document.body.dataset['typing'] = direct === null ? 'sing' : 'direct';
    this.render();
  }

  /** Text straight into the text (a Khmer or English key, an emoji). In Romanized Khmer the Latin's #1 goes in first. */
  insert(text: string): void {
    this.focusField();
    if (this.composing || text.length === 0) return;
    this.batch(() => this.composer.commitBest(text)); // nothing typed in the field: the text as it is
    this.suggestWords();
  }

  /** Run composer changes and draw once after them (the composer draws on each change). */
  private batch(fn: () => void): void {
    this.holdRender++;
    try {
      fn();
    } finally {
      this.holdRender--;
    }
    if (this.holdRender === 0 && this.renderDue) {
      this.renderDue = false;
      this.render();
    }
  }

  /** Backspace with nothing in the field: from the text, a whole emoji or one code point. */
  private deleteBack(): void {
    const c = this.composer;
    const n = c.busy ? 1 : deleteCount(c.committed);
    this.batch(() => { for (let i = 0; i < n; i++) c.backspace(); });
    this.suggestWords();
  }

  /** Ask the language's word suggester (if any) about the word before the caret; draw its answer if still current. */
  private suggestWords(): void {
    const lang = this.direct;
    const s = lang === null ? null : wordSuggester(lang);
    const had = this.words !== null;
    this.words = null;
    const text = this.composer.committed;
    const word = s && lang !== null && !this.composer.busy ? lastWord(text, lang) : '';
    if (s && word) {
      void Promise.resolve(s.suggest(word, text, 5)).then((items) => {
        if (this.direct !== lang || this.composer.committed !== text || items.length === 0) return;
        this.words = { forText: text, word, items: items.slice(0, 5) };
        this.render();
      }, () => { /* a suggester that fails shows nothing */ });
    }
    if (had) this.render();
  }

  private pickWord(i: number): boolean {
    const w = this.words;
    const item = w?.items[i];
    if (!w || item === undefined || this.composer.busy || this.composer.committed !== w.forText) return false;
    this.words = null;
    for (let n = [...w.word].length; n > 0; n--) this.composer.backspace();
    this.composer.literal(item);
    return true;
  }

  // ---- keys of the on-screen keyboard: the same rules as the real keys ------------------------------------
  private focusField(): HTMLTextAreaElement {
    const { sing } = this.el;
    if (document.activeElement !== sing) sing.focus({ preventScroll: true });
    return sing;
  }

  /** A character key: the rule a real key would meet (beforeinput), else typed at the caret (input). */
  keyText(text: string): void {
    if (this.direct !== null) { this.insert(text); return; }
    const sing = this.focusField();
    if (this.composing || this.rule(text)) return;
    // execCommand types like a key (selection replaced, caret after it, undo kept) and fires input
    if (!document.execCommand('insertText', false, text)) {
      sing.setRangeText(text, sing.selectionStart, sing.selectionEnd, 'end');
      this.fromInput();
    }
  }

  /** Backspace: deletes in the field like the real key; an empty field deletes from the text. */
  keyBackspace(): void {
    const sing = this.focusField();
    if (this.composing) return;
    if (sing.value.length === 0) { this.deleteBack(); return; }
    if (!document.execCommand('delete', false)) {
      const { selectionStart: a, selectionEnd: b, value } = sing;
      if (a !== b) sing.setRangeText('', a, b, 'end');
      else if (a > 0) sing.setRangeText('', dropLast(value.slice(0, a)).length, a, 'end');
      this.fromInput();
    }
  }

  keyEnter(): void {
    this.focusField();
    if (this.composing) return;
    if (this.useChosen(null)) return;
    this.composer.enter();
    this.suggestWords();
  }

  /** The chip chosen with Alt / Option + ← → for the list on screen (null: none chosen, or the list changed). */
  private chosenChip(): HTMLButtonElement | null {
    const ch = this.chosen;
    if (!ch || ch.list !== (this.el.top5.dataset['list'] ?? '')) return null;
    const b = this.el.top5.querySelectorAll<HTMLButtonElement>('button')[ch.index];
    return b && !b.disabled ? b : null;
  }

  /**
   * Insert the chosen suggestion (then `mark`), if one is chosen and it can go in; false = nothing chosen or it could
   * not (the composer refused: the caller does what it would without a choice, the #1). The choice is used up either way.
   */
  private useChosen(mark: string | null): boolean {
    const chip = this.chosenChip();
    this.chosen = null;
    if (!chip) return false;
    const c = this.composer;
    let ok: boolean;
    if (chip.dataset['word'] !== undefined) ok = this.pickWord(Number(chip.dataset['word']));
    else if (chip.dataset['keep'] !== undefined) { ok = c.buffer.length > 0 && !c.busy; if (ok) c.keepLatin(); }
    else ok = c.pick(Number(chip.dataset['i']));
    if (ok && mark) c.literal(mark);
    return ok;
  }

  /**
   * Alt / Option + ← →: move the choice through the suggestion row. true = the key is taken: whenever the row shows
   * chips, fresh or not (on Windows Alt + ← is Back: never let it leave the page while suggestions are up); the
   * choice moves only on a fresh row. false = no row: the key keeps its own meaning.
   */
  private moveChoice(step: number): boolean {
    const chips = [...this.el.top5.querySelectorAll<HTMLButtonElement>('button')];
    if (chips.length === 0) return false;
    const list = this.el.top5.dataset['list'] ?? '';
    if (!list || chips.some((b) => b.disabled)) return true;
    const from = this.chosen?.list === list ? this.chosen.index : 0;
    const index = Math.min(chips.length - 1, Math.max(0, from + step));
    this.chosen = { list, index };
    this.markChosen();
    const chip = chips[index]!;
    chip.scrollIntoView({ block: 'nearest', inline: 'nearest' }); // a phone's one-line row scrolls sideways
    this.sayChoice(chip, index, chips.length);
    return true;
  }

  /** Screen readers: "2 of 6: <the suggestion>", the suggestion in its own language. */
  private sayChoice(chip: HTMLButtonElement, index: number, count: number): void {
    const txt = chip.querySelector<HTMLElement>('.txt');
    const word = document.createElement('span');
    word.lang = txt?.lang || 'und';
    word.textContent = txt?.textContent ?? '';
    const keep = chip.dataset['keep'] !== undefined ? 'keep as typed: ' : '';
    this.choiceSaid.replaceChildren(`${index + 1} of ${count}: ${keep}`, word);
  }

  /** The id of a suggestion list (an object the composer or the word suggester made): a new list, a new id. */
  private listId(list: object): string {
    let id = this.listIds.get(list);
    if (!id) {
      id = String(this.nextListId++);
      this.listIds.set(list, id);
    }
    return id;
  }

  /** Draw the choice on the chips; a choice for a list no longer on screen (or gone stale) is dropped. */
  private markChosen(): void {
    const list = this.el.top5.dataset['list'] ?? '';
    if (this.chosen && this.chosen.list !== list) this.chosen = null;
    const ch = this.chosen;
    this.el.top5.querySelectorAll<HTMLButtonElement>('button').forEach((b, i) => {
      const on = ch !== null && ch.index === i;
      if (b.hasAttribute('data-chosen') !== on) b.toggleAttribute('data-chosen', on);
      if (on) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    });
  }

  /** Back to the input after a tap, or after Enter / Space on a focused chip (detail 0: no pointer). */
  private afterTap(e: MouseEvent): void {
    if (this.refocus || e.detail === 0) this.el.sing.focus({ preventScroll: true });
    this.refocus = false;
  }

  /** The rules for a typed character before it reaches the field; true = taken (not typed into the field). */
  private rule(data: string): boolean {
    const c = this.composer;
    if (data.length === 1 && PUNCT.has(data)) {
      if (!this.useChosen(data)) c.commitBest(data); // the one chosen with Alt + ← →, then the mark; else the #1
      return true;
    }
    if (data === ' ' && c.buffer.length === 0) { c.literal(' '); return true; }
    return false;
  }

  private beforeInput(e: InputEvent): void {
    if (e.isComposing || this.composing) return;
    if (this.direct !== null) {
      // a real key or a phone keyboard in Khmer / English: the character goes into the text, not the field
      if (e.inputType === 'insertText' && e.data !== null) { e.preventDefault(); this.insert(e.data); }
      else if (e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph') { e.preventDefault(); this.keyEnter(); }
      return;
    }
    if (e.inputType === 'insertText' && e.data !== null) {
      if (this.rule(e.data)) e.preventDefault();
    } else if (e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph') {
      e.preventDefault();
      this.keyEnter(); // the chosen suggestion, else the #1 (a phone keyboard's Enter)
    }
  }

  private keyDown(e: KeyboardEvent): void {
    if (e.isComposing || this.composing || e.keyCode === 229) return;
    if (e.key === 'Enter') { e.preventDefault(); this.keyEnter(); return; }
    if (e.key === 'Backspace' && this.el.sing.value.length === 0) { e.preventDefault(); this.deleteBack(); return; }
    // owner decision K7: in Romanized Khmer, Alt / Option + 1…5 type nothing (on a Mac they would give ¡ ™ £ ¢ ∞, which
    // would reach the text and the model). By the physical key (e.code), with or without Shift; not with Ctrl, ⌘ or
    // AltGr (off a Mac: a system layout's third level). Khmer types NiDA's third level there, English the system's.
    if (this.direct === null && e.altKey && !e.ctrlKey && !e.metaKey && /^Digit[1-5]$/.test(e.code)
      && (keys.platform === 'mac' || !e.getModifierState?.('AltGraph'))) {
      e.preventDefault();
      return;
    }
    // Alt / Option + ← →: choose a suggestion (only while there is a row: otherwise the key keeps its own meaning,
    // word by word on a Mac, Back / Forward in a Windows or Linux browser)
    // never with AltGr held off a Mac (Linux reports AltGr without Ctrl): that is typing's third level, not the
    // shortcut. On a Mac, Firefox reports every Option press as AltGraph too, so there Option alone decides.
    if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (keys.platform === 'mac' || !e.getModifierState?.('AltGraph'))
      && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      if (this.moveChoice(e.key === 'ArrowRight' ? 1 : -1)) e.preventDefault();
    }
  }

  /** The input changed: marks, new lines or a leading space (paste, phone keyboards) go through the rules. */
  private fromInput(): void {
    const v = this.el.sing.value;
    if (this.direct !== null) {
      // pasted, or a phone keyboard's finished word: into the text as it is, the field empty again
      if (v.length > 0) { this.el.sing.value = ''; this.insert(v.replaceAll('\r', '')); }
      return;
    }
    if (/[,.?"!\n\r]/.test(v) || (this.composer.buffer.length === 0 && v.startsWith(' '))) this.composer.typeText(v);
    else this.composer.input(v);
  }

  private async copy(): Promise<void> {
    const text = await this.composer.finish(); // the Latin still typed goes in as its #1 first
    if (text.length === 0) return;
    const ok = await copyText(text);
    const b = this.el.copy;
    const label = b.querySelector('.btn-label') ?? b; // icon + word; the icon has no text, so textContent = the word
    label.textContent = ok ? 'Copied' : 'Copy failed';
    swapIcon(b, ok ? 'check' : 'copy');
    b.dataset['state'] = ok ? 'done' : 'error';
    clearTimeout(this.copyTimer);
    this.copyTimer = setTimeout(() => { label.textContent = 'Copy'; swapIcon(b, 'copy'); delete b.dataset['state']; }, 1600);
  }

  // ---- drawing ------------------------------------------------------------------------------------
  render(): void {
    if (this.holdRender > 0) { this.renderDue = true; return; }
    const c = this.composer;
    const { sing } = this.el;
    if (!this.composing && sing.value !== c.buffer) {
      sing.value = c.buffer;
      sing.setSelectionRange(c.buffer.length, c.buffer.length);
    }
    sing.style.height = 'auto';
    sing.style.height = `${sing.scrollHeight + sing.offsetHeight - sing.clientHeight}px`; // + the borders
    this.renderResult();
    this.renderBest();
    this.renderTop5();
  }

  private renderResult(): void {
    const c = this.composer;
    const r = this.el.result;
    const nodes: Node[] = [];
    if (c.committed) nodes.push(document.createTextNode(c.committed));
    for (const p of c.pending) {
      const s = document.createElement('span');
      s.className = p.latin ? 'pending latin' : 'pending';
      if (p.latin) s.lang = 'km-Latn';
      s.textContent = p.text;
      nodes.push(s);
    }
    if (c.buffer) {
      const s = document.createElement('span');
      s.className = 'composing';
      s.lang = 'km-Latn'; // romanized Khmer: Khmer in Latin letters
      s.textContent = c.buffer;
      nodes.push(s);
    }
    if (nodes.length === 0) {
      const s = document.createElement('span');
      s.className = 'placeholder';
      s.lang = 'en';
      s.textContent = 'Your Khmer text appears here.';
      nodes.push(s);
    }
    r.replaceChildren(...nodes);
    r.dataset['text'] = c.committed; // what Copy copies (tests read it)
    r.scrollTop = r.scrollHeight;
    const empty = c.committed.length === 0 && c.buffer.length === 0 && c.pending.length === 0;
    this.el.copy.disabled = empty;
    this.el.clear.disabled = empty;
  }

  private renderBest(): void {
    const c = this.composer;
    const b = this.el.best;
    const fresh = c.live !== null && c.live.forText === c.buffer && !c.busy;
    let text = '';
    let placeholder = '';
    if (this.direct !== null) { placeholder = 'Khmer suggestions work in Romanized Khmer'; this.lastBest = ''; }
    else if (c.failed) placeholder = 'Basic mode: the model did not load, Latin goes in as typed';
    else if (c.buffer.trim().length === 0) { placeholder = c.ready ? 'Type romanized Khmer below' : 'Loading model…'; this.lastBest = ''; }
    else if (fresh) text = this.lastBest = c.live!.items[0] ?? '';
    else if (!c.ready) placeholder = 'Loading model…';
    else text = this.lastBest; // the previous #1, dimmed until the new one arrives
    b.classList.toggle('placeholder', text.length === 0);
    b.classList.toggle('stale', text.length > 0 && !fresh);
    b.disabled = !fresh || this.direct !== null;
    b.lang = text ? 'km' : 'en';
    if (b.textContent !== (text || placeholder)) b.textContent = text || placeholder;
    b.dataset['for'] = fresh ? c.live!.forText : '';
    // short: the row never wraps (it would move the field while typing); a #1 from the top-5 has the top-5's time
    this.el.bestMeta.textContent = fresh ? (c.live!.kind === 'top5' ? '#1 from top-5' : `#1 greedy ${ms(c.live!.ms)}`)
      : c.buffer.trim() && c.ready ? '#1 computing…' : '';
  }

  /** A direct layout's suggestion row: the word suggester's words (none ship yet), else a line saying so. */
  private renderWords(): void {
    const w = this.words?.forText === this.composer.committed ? this.words : null;
    const items = (w?.items ?? []).map((t, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = i === 0 ? 'chip first' : 'chip';
      b.dataset['word'] = String(i);
      const txt = document.createElement('span');
      txt.className = 'txt';
      txt.lang = this.direct ?? 'und';
      txt.textContent = t;
      b.append(txt);
      const li = document.createElement('li');
      li.append(b);
      return li;
    });
    // no DOM write when nothing changed: this runs on every key
    const { top5, top5Meta, bestMeta } = this.el;
    if (items.length > 0 || top5.childElementCount > 0) top5.replaceChildren(...items);
    if (top5.classList.contains('stale')) top5.classList.remove('stale');
    if (top5.dataset['for'] !== '') top5.dataset['for'] = '';
    const id = w ? `w${this.listId(w)}` : '';
    if (top5.dataset['list'] !== id) top5.dataset['list'] = id;
    this.markChosen();
    if (top5Meta.textContent !== '') top5Meta.textContent = '';
    if (bestMeta.textContent !== '') bestMeta.textContent = '';
    this.showToSing();
  }

  /**
   * The empty suggestion row in Khmer / English: a button back to Romanized Khmer (one tap, from either), and the layout
   * shortcut, which goes round the layouts (from Khmer: English first, so "twice"). Not on a touch-only screen.
   */
  private showToSing(): void {
    if (!this.toSing) {
      const b = document.createElement('button');
      b.type = 'button';
      b.id = 'to-sing';
      b.className = 'btn secondary compact';
      b.textContent = 'Switch to Romanized Khmer';
      // like a suggestion: the field keeps the focus (and a phone its keyboard); back to it after a key press
      b.addEventListener('pointerdown', () => { this.refocus = document.activeElement === this.el.sing; });
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', (e) => {
        this.keyboard.setLayout(START_LAYOUT);
        this.afterTap(e);
      });
      const times = document.createElement('span');
      const shortcut = document.createElement('span');
      shortcut.className = 'fine-only to-sing-keys';
      keys.watch((p) => shortcut.replaceChildren('or ', combo(LAYOUT_SHORTCUT, p), times));
      const root = document.createElement('span');
      root.className = 'to-sing';
      root.append(b, shortcut);
      this.toSing = { root, times };
    }
    const { root, times } = this.toSing;
    let steps = 0;
    for (let id = this.layoutId; id !== START_LAYOUT && steps < 10; id = nextLayout(id)) steps++;
    const say = steps === 2 ? ' twice' : steps > 2 ? ` ${steps} times` : '';
    if (times.textContent !== say) times.textContent = say;
    if (this.el.top5Hint.firstChild !== root) this.el.top5Hint.replaceChildren(root); // no DOM write per key
  }

  private renderTop5(): void {
    const c = this.composer;
    const s = this.settings();
    const list = c.top5;
    const fresh = list !== null && list.forText === c.buffer && !c.busy;
    const items: HTMLLIElement[] = [];
    if (this.direct !== null) {
      this.renderWords();
      return;
    }
    if (list && c.buffer.trim()) {
      list.items.forEach((t, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = i === 0 ? 'chip km first' : 'chip km';
        b.dataset['i'] = String(i);
        b.disabled = !fresh;
        const rank = document.createElement('span');
        rank.className = 'rank';
        rank.textContent = String(i + 1);
        const txt = document.createElement('span');
        txt.className = 'txt';
        txt.lang = 'km';
        txt.textContent = t;
        b.append(rank, txt);
        const li = document.createElement('li');
        li.append(b);
        items.push(li);
      });
    }
    if (c.buffer.length > 0 && !c.busy) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip keep';
      b.dataset['keep'] = '';
      const latin = document.createElement('span');
      latin.className = 'txt';
      latin.lang = 'km-Latn';
      latin.textContent = `“${c.buffer.trim()}”`;
      const hint = document.createElement('span');
      hint.className = 'rank';
      hint.textContent = 'keep as typed';
      b.append(latin, hint);
      const li = document.createElement('li');
      li.append(b);
      items.push(li);
    }
    this.el.top5.replaceChildren(...items);
    this.el.top5.classList.toggle('stale', !fresh);
    this.el.top5.dataset['for'] = fresh ? list.forText : '';
    this.el.top5.dataset['list'] = fresh && items.length > 0 ? `s${this.listId(list)}` : '';
    this.markChosen();
    this.el.top5Meta.textContent = s.greedyOnly ? 'top-5 off (greedy only)'
      : fresh ? `top-5 · ${ms(list.ms)}`
      : c.ready && c.buffer.trim() ? (s.top5DelayMs === 0 ? 'top-5 as you type' : `top-5 after ${s.top5DelayMs} ms`)
      : '';
    // the empty top-5 row says what will be there (CSS shows it only while the list is empty), not a hole
    const hint = c.failed ? 'No suggestions in Basic mode.'
      : !c.ready ? 'The top-5 appears here once the model is ready.'
      : s.greedyOnly ? 'The top-5 is off: greedy only, in the experiment panel.'
      : s.top5DelayMs === 0 ? 'The top-5 appears here as you type.' // no pause: the KV model's default, or the slider at 0
      : `The top-5 appears here after a ${s.top5DelayMs} ms pause in typing.`;
    const h = this.el.top5Hint;
    if (h.childElementCount > 0 || h.textContent !== hint) h.textContent = hint; // no DOM write per key
    if (fresh && list.items[0] && list.items[0] !== this.announced) {
      this.announced = list.items[0];
      this.el.announce.textContent = list.items[0]; // screen readers: the settled #1, not every key
    }
  }
}
