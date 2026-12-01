/**
 * Main view: the Khmer output, the live #1 and the top-5 list, the Sing Khmer input and its on-screen keyboard
 * (AkkharaIME's text box, candidate bar and keys). The rules live in composer.ts; this file maps browser events
 * onto them and draws. A key of the on-screen keyboard (keyText / keyBackspace / keyEnter) takes the same path as
 * the same key on the real keyboard.
 *
 * Typed text is only ever put into the page with textContent (never as HTML) and never sent anywhere.
 */
import type { EngineSettings } from '../engine/settings';
import '../styles/typing.css';
import { Composer, dropLast, PUNCT } from './composer';
import { $, copyText } from './dom';
import { swapIcon } from './icon-dom';
import { OnScreenKeyboard, type KeyTarget } from './onscreen';
import { keys, renderKeyHints, ShortcutHelp } from './shortcuts';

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

export class TypingView implements KeyTarget {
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

  constructor(el: TypingElements, settings: () => EngineSettings) {
    this.el = el;
    this.settings = settings;
  }

  attach(composer: Composer): void {
    this.composer = composer;
    const { sing } = this.el;
    sing.addEventListener('compositionstart', () => { this.composing = true; });
    sing.addEventListener('compositionend', () => { this.composing = false; this.fromInput(); });
    sing.addEventListener('beforeinput', (e) => this.beforeInput(e));
    sing.addEventListener('keydown', (e) => this.keyDown(e));
    sing.addEventListener('input', () => {
      if (this.composing) composer.input(sing.value); // a phone keyboard's word in progress: as is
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
      if (b.dataset['keep'] !== undefined) composer.keepLatin();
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
    this.keyboard = new OnScreenKeyboard({ host: $('kbd'), toggle: $('kbd-toggle'), field: sing }, this);
    keys.watch((p) => renderKeyHints(this.el.hint, p));
  }

  // ---- keys of the on-screen keyboard: the same rules as the real keys ------------------------------------
  private focusField(): HTMLTextAreaElement {
    const { sing } = this.el;
    if (document.activeElement !== sing) sing.focus({ preventScroll: true });
    return sing;
  }

  /** A character key: the rule a real key would meet (beforeinput), else typed at the caret (input). */
  keyText(text: string): void {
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
    if (sing.value.length === 0) { this.composer.backspace(); return; }
    if (!document.execCommand('delete', false)) {
      const { selectionStart: a, selectionEnd: b, value } = sing;
      if (a !== b) sing.setRangeText('', a, b, 'end');
      else if (a > 0) sing.setRangeText('', dropLast(value.slice(0, a)).length, a, 'end');
      this.fromInput();
    }
  }

  keyEnter(): void {
    this.focusField();
    if (!this.composing) this.composer.enter();
  }

  /** Back to the input after a tap, or after Enter / Space on a focused chip (detail 0: no pointer). */
  private afterTap(e: MouseEvent): void {
    if (this.refocus || e.detail === 0) this.el.sing.focus({ preventScroll: true });
    this.refocus = false;
  }

  /** The rules for a typed character before it reaches the field; true = taken (not typed into the field). */
  private rule(data: string): boolean {
    const c = this.composer;
    if (data.length === 1 && PUNCT.has(data)) { c.commitBest(data); return true; }
    if (data === ' ' && c.buffer.length === 0) { c.literal(' '); return true; }
    return false;
  }

  private beforeInput(e: InputEvent): void {
    if (e.isComposing || this.composing) return;
    if (e.inputType === 'insertText' && e.data !== null) {
      if (this.rule(e.data)) e.preventDefault();
    } else if (e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph') {
      e.preventDefault();
      this.composer.enter();
    }
  }

  private keyDown(e: KeyboardEvent): void {
    if (e.isComposing || this.composing || e.keyCode === 229) return;
    const c = this.composer;
    if (e.key === 'Enter') { e.preventDefault(); c.enter(); return; }
    if (e.key === 'Backspace' && this.el.sing.value.length === 0) { e.preventDefault(); c.backspace(); return; }
    if (e.altKey && !e.ctrlKey && !e.metaKey) {
      // by the physical key (e.code): on a Mac, Option+1 types "¡" (e.key), and other layouts differ too
      const m = /^(?:Digit|Numpad)([1-5])$/.exec(e.code);
      if (m) { e.preventDefault(); c.pick(Number(m[1]) - 1); }
    }
  }

  /** The input changed: marks, new lines or a leading space (paste, phone keyboards) go through the rules. */
  private fromInput(): void {
    const v = this.el.sing.value;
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
      s.lang = 'km-Latn'; // Sing Khmer: Khmer in Latin letters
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
    if (c.failed) placeholder = 'Basic mode: the model did not load, Latin goes in as typed';
    else if (c.buffer.trim().length === 0) { placeholder = c.ready ? 'Type Sing Khmer below' : 'Loading model…'; this.lastBest = ''; }
    else if (fresh) text = this.lastBest = c.live!.items[0] ?? '';
    else if (!c.ready) placeholder = 'Loading model…';
    else text = this.lastBest; // the previous #1, dimmed until the new one arrives
    b.classList.toggle('placeholder', text.length === 0);
    b.classList.toggle('stale', text.length > 0 && !fresh);
    b.disabled = !fresh;
    b.lang = text ? 'km' : 'en';
    b.textContent = text || placeholder;
    b.dataset['for'] = fresh ? c.live!.forText : '';
    // short: the row never wraps (it would move the field while typing); a #1 from the top-5 has the top-5's time
    this.el.bestMeta.textContent = fresh ? (c.live!.kind === 'top5' ? '#1 from top-5' : `#1 greedy ${ms(c.live!.ms)}`)
      : c.buffer.trim() && c.ready ? '#1 computing…' : '';
  }

  private renderTop5(): void {
    const c = this.composer;
    const s = this.settings();
    const list = c.top5;
    const fresh = list !== null && list.forText === c.buffer && !c.busy;
    const items: HTMLLIElement[] = [];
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
    this.el.top5Meta.textContent = s.greedyOnly ? 'top-5 off (greedy only)'
      : fresh ? `top-5 · ${ms(list.ms)}`
      : c.ready && c.buffer.trim() ? `top-5 after ${s.top5DelayMs} ms`
      : '';
    // the empty top-5 row says what will be there (CSS shows it only while the list is empty), not a hole
    const hint = c.failed ? 'No suggestions in Basic mode.'
      : !c.ready ? 'The top-5 appears here once the model is ready.'
      : s.greedyOnly ? 'The top-5 is off: greedy only, in the experiment panel.'
      : `The top-5 appears here after a ${s.top5DelayMs} ms pause in typing.`;
    if (this.el.top5Hint.textContent !== hint) this.el.top5Hint.textContent = hint; // no DOM write per key
    if (fresh && list.items[0] && list.items[0] !== this.announced) {
      this.announced = list.items[0];
      this.el.announce.textContent = list.items[0]; // screen readers: the settled #1, not every key
    }
  }
}
