/**
 * Khmerophon typing loop, page side (docs/TYPING.md §1.3, §2.3 to §2.5): the text so far, the Latin being typed, the
 * suggestions for it, and the commits in typing order. No DOM, no timers, no storage: ui/typing.ts draws this state
 * and turns keys into the calls below; the engine worker is reached through `ComposerEngine` (an EngineClient).
 *
 * Our own code, written from docs/TYPING.md (E3b).
 */
import type { QuickEvent, Top5Event } from '../engine/typing-session';
import { PUNCT } from '../engine2/keys';
import { isBlank } from '../engine2/text';

/** IF-10: the five marks that commit the Latin (`, . ? " !`). */
export { PUNCT };

/** IF-11: the part of the engine client the composer uses. */
export interface ComposerEngine {
  update(text: string): void;
  commit(): void;
  commitBest(): Promise<string>;
}

/** IF-12: suggestions for exactly `forText`. */
export interface Suggestions {
  forText: string;
  items: string[];
  kind: 'quick' | 'top5';
  ms: number;
}

/** IF-13, M-7: `s` without its last code point (a surrogate pair counts as one). */
export function dropLast(s: string): string {
  const n = s.length;
  if (n === 0) return s;
  const low = s.charCodeAt(n - 1);
  const high = n > 1 ? s.charCodeAt(n - 2) : 0;
  const pair = low >= 0xdc00 && low <= 0xdfff && high >= 0xd800 && high <= 0xdbff;
  return s.slice(0, pair ? n - 2 : n - 1);
}

/** R-18 (T1): a #1 that holds nothing (blank) for Latin that is not blank: the Latin as typed, never lost. */
function orLatin(best: string, latin: string): string {
  return isBlank(best) && !isBlank(latin) ? latin : best;
}

/** H-1: what goes into the text, in typing order. Only `commit` waits for the worker. */
type Step =
  | { kind: 'text'; text: string }
  | { kind: 'delete' }
  | { kind: 'clear' }
  | { kind: 'commit'; latin: string; mark: string };

export class Composer {
  /** M-1: the text so far */
  committed = '';
  /** M-1: the Latin being typed */
  buffer = '';
  /** M-2: the suggestions for exactly `buffer` */
  live: Suggestions | null = null;
  /** M-4: the last top-5 list (kept, stale, while the Latin changes) */
  top5: Suggestions | null = null;
  /** M-3: the model is loaded */
  ready = false;
  /** M-3: Basic mode (written by the app too) */
  failed = false;

  /** H-1: steps not yet in `committed`; a commit being worked on stays first until it is done */
  private readonly steps: Step[] = [];
  /** H-4: the last Latin sent to the worker, '' = none */
  private lastSent = '';
  /** H-6: ends the wait of the commit being worked on with its Latin as typed */
  private giveUp: (() => void) | null = null;
  /** R-14: finish() calls waiting for the steps to run out */
  private readonly finishers: ((text: string) => void)[] = [];

  constructor(private readonly engine: ComposerEngine, private readonly onChange: () => void) {}

  /** M-5: a commit is being worked on, or steps are queued. */
  get busy(): boolean {
    return this.steps.length > 0;
  }

  /** M-6: the queued steps that will add text, in order (commits as Latin + mark). */
  get pending(): { latin: boolean; text: string }[] {
    const out: { latin: boolean; text: string }[] = [];
    for (const s of this.steps) {
      if (s.kind === 'commit') out.push({ latin: true, text: s.latin + s.mark });
      else if (s.kind === 'text') out.push({ latin: false, text: s.text });
    }
    return out;
  }

  // ---- engine events (IF-17) ---------------------------------------------------------------------------------------

  /** R-15: the model is ready. */
  setReady(): void {
    this.ready = true;
    this.lastSent = '';
    if (!this.busy) this.sendLatin(this.buffer);
    this.onChange();
  }

  /** R-16: Basic mode; a commit waiting for the worker takes its Latin as typed (H-6). */
  setFailed(): void {
    this.failed = true;
    this.giveUp?.();
    this.onChange();
  }

  /** R-3: a #1 from the worker. */
  onQuick(e: QuickEvent): void {
    if (this.busy || e.text !== this.buffer) return;
    this.live = { forText: e.text, items: [e.first], kind: 'quick', ms: e.ms };
    this.onChange();
  }

  /** R-3: a top-5 from the worker. */
  onTop5(e: Top5Event): void {
    if (this.busy || e.text !== this.buffer) return;
    const list: Suggestions = { forText: e.text, items: e.items, kind: 'top5', ms: e.ms };
    this.live = list;
    this.top5 = list;
    this.onChange();
  }

  /** R-3: the worker saw a blank buffer. */
  onIdle(): void {
    if (!isBlank(this.buffer)) return;
    this.live = null;
    this.onChange();
  }

  /** R-16: an engine error; a commit waiting for the worker takes its Latin as typed (H-6). */
  onError(): void {
    this.giveUp?.();
  }

  /** R-17: the worker started a new session with an empty buffer. */
  settingsChanged(): void {
    this.lastSent = '';
    this.live = null;
    if (!this.busy) this.sendLatin(this.buffer);
    this.onChange();
  }

  // ---- user actions (IF-18) ----------------------------------------------------------------------------------------

  /** R-1: the field's value changed. */
  input(text: string): void {
    if (text === this.buffer) return;
    this.buffer = text;
    if (this.live && this.live.forText !== text) this.live = null;
    if (isBlank(text)) this.top5 = null;
    if (!this.busy) { // H-3: while busy it waits for the queue to run out
      if (text === '') this.latinGone(); // R-19 (T2): deleted to empty, the worker empties its caches now
      else this.sendLatin(text);
    }
    this.onChange();
  }

  /** R-2: text that goes in as it is (after any waiting commit). */
  literal(text: string): void {
    if (text === '') return;
    this.queue({ kind: 'text', text });
  }

  /** R-4 to R-6: a mark (or '') commits the Latin with the #1, then the mark goes in. */
  commitBest(mark: string): void {
    if (this.buffer === '') {
      this.literal(mark);
      return;
    }
    const latin = this.buffer;
    const live = this.live;
    this.emptyBuffer();
    if (!this.ready || this.failed) { // R-6: no model: as typed, never sent
      this.queue({ kind: 'text', text: latin + mark });
      return;
    }
    if (!this.busy && live !== null && live.forText === latin && live.items.length > 0) { // R-4: the #1 on screen
      this.committed += orLatin(live.items[0]!, latin) + mark;
      this.lastSent = '';
      this.engine.commit();
      this.onChange();
      return;
    }
    this.queue({ kind: 'commit', latin, mark }); // R-5: the worker's #1
  }

  /** R-7: Enter. */
  enter(): void {
    if (this.buffer !== '') this.commitBest('');
    else this.literal('\n');
  }

  /** R-8: Backspace with no Latin: the last code point of the text goes (in turn). */
  backspace(): void {
    this.queue({ kind: 'delete' });
  }

  /** R-9: insert suggestion i of the fresh row. */
  pick(i: number): boolean {
    const row = this.live;
    if (this.busy || row === null || row.forText !== this.buffer || !(i >= 0 && i < row.items.length)) return false;
    this.insertKnown(orLatin(row.items[i]!, this.buffer));
    return true;
  }

  /** R-10: insert the Latin exactly as typed. */
  keepLatin(): void {
    if (this.buffer !== '') this.insertKnown(this.buffer);
  }

  /** R-12: empty the text (in turn). */
  clear(): void {
    this.emptyBuffer();
    this.queue({ kind: 'clear' });
  }

  /**
   * R-13: text that arrives in one piece, typed through the rules from an empty buffer. Returns the Latin left over
   * (also put into the buffer).
   */
  typeText(text: string): string {
    let latin = '';
    for (const ch of text.replaceAll('\r', '')) {
      if (PUNCT.has(ch)) {
        this.buffer = latin; // as if typed: nothing sent, the suggestions stay
        this.commitBest(ch);
        latin = '';
      } else if (ch === '\n') {
        this.buffer = latin;
        this.commitBest('');
        this.literal('\n');
        latin = '';
      } else if (ch === ' ' && latin === '') {
        this.literal(' ');
      } else {
        latin += ch;
      }
    }
    this.buffer = '';
    this.input(latin);
    return latin;
  }

  /** R-14: commit the Latin with its #1, wait until nothing is queued, then the text. */
  finish(): Promise<string> {
    if (this.buffer !== '') this.commitBest('');
    if (!this.busy) return Promise.resolve(this.committed);
    return new Promise((resolve) => { this.finishers.push(resolve); });
  }

  // ---- inside ------------------------------------------------------------------------------------------------------

  /** H-4: send the Latin unless it was the last one sent. */
  private sendLatin(latin: string): void {
    if (latin === this.lastSent) return;
    this.lastSent = latin;
    this.engine.update(latin);
  }

  private emptyBuffer(): void {
    this.buffer = '';
    this.live = null;
    this.top5 = null;
  }

  /** R-11: a known text (a picked suggestion, the Latin as typed) goes in. */
  private insertKnown(text: string): void {
    this.emptyBuffer();
    if (this.busy) {
      this.queue({ kind: 'text', text });
      return;
    }
    this.committed += text;
    this.lastSent = '';
    this.engine.commit();
    this.onChange();
  }

  /** H-1: queue a step; with nothing ahead of it, it runs now. */
  private queue(step: Step): void {
    this.steps.push(step);
    if (this.steps.length === 1) this.runSteps();
    else this.onChange(); // behind a waiting commit: shown as pending
  }

  /** H-1, H-7: apply steps in order until one has to wait for the worker or none is left (then H-5). */
  private runSteps(): void {
    while (this.steps.length > 0) {
      const step = this.steps[0]!;
      if (step.kind === 'commit') {
        void this.awaitWorker(step);
        this.onChange();
        return;
      }
      if (step.kind === 'text') this.committed += step.text;
      else if (step.kind === 'delete') this.committed = dropLast(this.committed);
      else this.committed = '';
      this.steps.shift();
      if (this.steps.length > 0) this.onChange();
    }
    this.drained();
  }

  /** H-2, H-6: a commit's turn: the worker's #1 for its Latin, or the Latin as typed. */
  private async awaitWorker(step: { latin: string; mark: string }): Promise<void> {
    let piece = step.latin;
    if (this.ready && !this.failed) {
      this.sendLatin(step.latin);
      piece = orLatin(await new Promise<string>((settle) => {
        this.giveUp = () => settle(step.latin);
        this.engine.commitBest().then(settle, () => settle(''));
      }), step.latin); // R-18: '' (no session, a lost worker, a failed #1, an empty #1) -> the Latin as typed
      this.giveUp = null;
      this.lastSent = ''; // the worker emptied its buffer
    }
    this.committed += piece + step.mark;
    this.steps.shift();
    if (this.steps.length > 0) this.onChange();
    this.runSteps();
  }

  /** H-5: the queue ran out: resume the Latin typed meanwhile, or tell the worker the Latin it had is gone. */
  private drained(): void {
    if (this.buffer !== '') this.sendLatin(this.buffer);
    else this.latinGone();
    for (const done of this.finishers.splice(0)) done(this.committed);
    this.onChange();
  }

  /** H-5, R-19: no Latin any more; if the worker still has some, it is told `commit` (it empties its caches). */
  private latinGone(): void {
    if (this.lastSent === '') return;
    this.lastSent = '';
    this.engine.commit();
  }
}
