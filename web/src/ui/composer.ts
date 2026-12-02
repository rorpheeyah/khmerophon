/**
 * The typing model of the main view: android/.../AkkharaIME.kt in Sing mode, without the DOM.
 *
 *   committed   the Khmer text so far (the app's text box)
 *   buffer      the Latin being typed (the app's underlined composing text)
 *   live        what the candidate bar shows for exactly this buffer: [#1] right after a key (greedy),
 *               the top-5 after the typing pause (EngineClient does both)
 *
 * Rules (AkkharaIME.onText / onSpace / onEnter / onBackspace / onCandidate / onKeepLatin / commitBest):
 *   letter                        goes into the buffer, the model runs (#1 now, top-5 after the pause)
 *   space, buffer empty           a literal " " goes into the text; otherwise the space stays in the buffer
 *   , . ? " !                     commitBest(): the #1 on screen for this exact buffer (or #1 computed now),
 *                                 then the mark as typed
 *   enter                         buffer not empty: commitBest(); empty: a new line
 *   backspace, buffer empty       deletes the last character of the text
 *   tap a candidate               it replaces the Latin; "keep as typed" commits the Latin itself
 *   model not loaded (or failed)  commitBest() commits the Latin as typed (Basic mode)
 *
 * Commits that must wait for the model (#1 not on screen yet) are queued, so the text stays in typing
 * order; while one is pending the new buffer is held back and sent when the queue is empty (the worker
 * session clears its buffer when commitBest finishes, so an update sent earlier would be lost).
 */
import { PUNCT } from '../engine2/keys';
import { isBlank } from '../engine2/text';
import type { QuickEvent, Top5Event } from '../engine/session';

export { PUNCT };

/** The part of EngineClient the composer uses. */
export interface ComposerEngine {
  update(text: string): void;
  commit(): void;
  commitBest(): Promise<string>;
}

export interface Suggestions {
  /** the buffer text these belong to */
  forText: string;
  items: string[];
  kind: 'quick' | 'top5';
  ms: number;
}

type Op =
  | { kind: 'text'; text: string }
  | { kind: 'best'; sing: string; mark: string }
  | { kind: 'delete' }
  | { kind: 'clear' };

/** Remove the last code point (a Khmer cluster is several code points; the app's text box deletes one). */
export function dropLast(s: string): string {
  if (s.length === 0) return s;
  const last = s.codePointAt(s.length - 2);
  return s.slice(0, last !== undefined && last > 0xffff ? -2 : -1);
}

export class Composer {
  committed = '';
  buffer = '';
  /** suggestions for exactly `buffer` (null: none yet) */
  live: Suggestions | null = null;
  /** the last top-5 list; stale when its forText is not the buffer */
  top5: Suggestions | null = null;
  ready = false;
  failed = false;

  private readonly engine: ComposerEngine;
  private readonly onChange: () => void;
  private readonly queue: Op[] = [];
  private running = false;
  private lastSent = '';
  private abortWait: ((latin: string) => void) | null = null;
  private drainWaiters: (() => void)[] = [];

  constructor(engine: ComposerEngine, onChange: () => void) {
    this.engine = engine;
    this.onChange = onChange;
  }

  /** A commit is waiting for the model. */
  get busy(): boolean {
    return this.running || this.queue.length > 0;
  }

  /** Queued pieces not in `committed` yet (shown dimmed after the text). */
  get pending(): { latin: boolean; text: string }[] {
    return this.queue.flatMap((op): { latin: boolean; text: string }[] =>
      op.kind === 'best' ? [{ latin: true, text: op.sing + op.mark }] : op.kind === 'text' ? [{ latin: false, text: op.text }] : []);
  }

  // ---- engine events ----------------------------------------------------------------------------
  setReady(): void {
    this.ready = true;
    this.lastSent = '';
    if (!this.busy) this.send(this.buffer);
    this.onChange();
  }

  setFailed(): void {
    this.failed = true;
    this.abortWait?.(''); // a commit waiting for the model goes in as typed
    this.onChange();
  }

  onQuick(e: QuickEvent): void {
    if (this.busy || e.text !== this.buffer) return; // typed on meanwhile: a newer result comes
    this.live = { forText: e.text, items: [e.first], kind: 'quick', ms: e.ms };
    this.onChange();
  }

  onTop5(e: Top5Event): void {
    if (this.busy || e.text !== this.buffer) return;
    this.live = this.top5 = { forText: e.text, items: e.items, kind: 'top5', ms: e.ms };
    this.onChange();
  }

  onIdle(): void {
    if (!isBlank(this.buffer)) return;
    this.live = null;
    this.onChange();
  }

  onError(): void {
    this.abortWait?.(''); // never leave the queue hanging
  }

  /** New engine settings: the worker started a new session with an empty buffer. */
  settingsChanged(): void {
    this.lastSent = '';
    this.live = null;
    if (!this.busy) this.send(this.buffer);
    this.onChange();
  }

  // ---- user actions -----------------------------------------------------------------------------
  /** The Latin in the input changed (letter, backspace inside the Latin, cursor edit, composition). */
  input(text: string): void {
    if (text === this.buffer) return;
    this.buffer = text;
    if (this.live?.forText !== text) this.live = null;
    if (isBlank(text)) this.top5 = null;
    if (!this.busy) this.send(text);
    this.onChange();
  }

  /** Space with an empty buffer, or any literal text (marks, new lines). */
  literal(text: string): void {
    if (text.length > 0) this.push({ kind: 'text', text });
  }

  /** , . ? " ! (mark) or enter (mark ""): the #1 for the buffer, then the mark. */
  commitBest(mark: string): void {
    const sing = this.buffer;
    if (sing.length === 0) { this.literal(mark); return; }
    const live = this.live;
    this.resetBuffer();
    if (!this.ready || this.failed) { this.push({ kind: 'text', text: sing + mark }); return; }
    if (!this.busy && live?.forText === sing && live.items.length > 0) {
      this.committed += live.items[0]! + mark;
      this.engine.commit();
      this.lastSent = '';
      this.onChange();
      return;
    }
    this.push({ kind: 'best', sing, mark });
  }

  enter(): void {
    if (this.buffer.length > 0) this.commitBest('');
    else this.literal('\n');
  }

  /** Backspace in an empty buffer: delete from the text. */
  backspace(): void {
    this.push({ kind: 'delete' });
  }

  /** Tap on candidate i of the list on screen (must belong to this buffer). */
  pick(i: number): boolean {
    const live = this.live;
    if (this.busy || !live || live.forText !== this.buffer || i < 0 || i >= live.items.length) return false;
    this.commitText(live.items[i]!);
    return true;
  }

  /** "keep as typed": the Latin goes in as it is. */
  keepLatin(): void {
    if (this.buffer.length > 0) this.commitText(this.buffer);
  }

  clear(): void {
    this.resetBuffer();
    this.push({ kind: 'clear' });
    if (!this.busy && this.lastSent !== '') { this.engine.commit(); this.lastSent = ''; }
  }

  /**
   * Text that arrived in one piece (paste, a word from a phone keyboard's composition): typed through
   * the same rules character by character, from an empty buffer (ime.ts segments(), like eval.py).
   * Returns the Latin left in the buffer.
   */
  typeText(text: string): string {
    let buf = '';
    for (const ch of text.replaceAll('\r', '')) {
      if (PUNCT.has(ch) || ch === '\n') {
        this.buffer = buf;
        this.commitBest(ch === '\n' ? '' : ch);
        if (ch === '\n') this.literal('\n');
        buf = '';
      } else if (ch === ' ' && buf.length === 0) this.literal(' ');
      else buf += ch;
    }
    this.buffer = '';
    this.input(buf);
    return buf;
  }

  /** Commit the Latin still in the buffer (#1), wait for the queue, and return the whole text (Copy). */
  async finish(): Promise<string> {
    if (this.buffer.length > 0) this.commitBest('');
    if (this.busy) await new Promise<void>((r) => this.drainWaiters.push(r));
    return this.committed;
  }

  // ---- internals ------------------------------------------------------------------------------------
  private send(text: string): void {
    if (text === this.lastSent) return;
    this.lastSent = text;
    this.engine.update(text);
  }

  private resetBuffer(): void {
    this.buffer = '';
    this.live = null;
    this.top5 = null;
  }

  private commitText(text: string): void {
    this.resetBuffer();
    if (this.busy) { this.push({ kind: 'text', text }); return; }
    this.committed += text;
    this.engine.commit();
    this.lastSent = '';
    this.onChange();
  }

  private push(op: Op): void {
    this.queue.push(op);
    void this.pump();
    this.onChange();
  }

  /** Apply queued ops in order; only a 'best' op waits (for the model). */
  private async pump(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      while (this.queue.length > 0) {
        const op = this.queue[0]!;
        if (op.kind === 'text') this.committed += op.text;
        else if (op.kind === 'delete') this.committed = dropLast(this.committed);
        else if (op.kind === 'clear') this.committed = '';
        else {
          let best: string;
          if (!this.ready || this.failed) best = op.sing;
          else {
            this.send(op.sing); // the worker's buffer = this piece
            best = await Promise.race([
              this.engine.commitBest(),
              new Promise<string>((r) => { this.abortWait = () => r(op.sing); }),
            ]);
            this.abortWait = null;
            this.lastSent = ''; // the worker cleared its buffer
          }
          this.committed += best + op.mark;
        }
        this.queue.shift();
        if (this.queue.length > 0) this.onChange();
      }
    } finally {
      this.running = false;
    }
    if (this.buffer.length > 0) this.send(this.buffer); // resume live suggestions for the new Latin
    else if (this.lastSent !== '') { this.engine.commit(); this.lastSent = ''; }
    for (const w of this.drainWaiters.splice(0)) w();
    this.onChange();
  }
}
