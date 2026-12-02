/**
 * Khmerophon typing loop, worker side (docs/TYPING.md §2.1, §2.2): the Latin buffer the page sends, the #1 for it
 * at once and the top-5 after the typing pause, everything on one queue of model work.
 *
 * Our own code, written from docs/TYPING.md (E3b).
 */
import type { Cancelled } from '../engine2/search';
import { isBlank } from '../engine2/text';
import { LatencyLog } from './stats';

/** A #1 for `text` (IF-1). `ms` = the engine time of that result (W-9); `id` = the request it answers (W-10). */
export interface QuickEvent { id: number; text: string; first: string; ms: number }
/** A top-k for `text` (IF-2), never empty. */
export interface Top5Event { id: number; text: string; items: string[]; ms: number }

/** What the session tells its owner (IF-3); every member optional. */
export interface SessionListener {
  /** W-2: a #1 result */
  onQuick?(e: QuickEvent): void;
  /** W-3: a top-k result, once the typing pause has passed */
  onTop5?(e: Top5Event): void;
  /** W-1: nothing to suggest, the Latin is blank */
  onIdle?(): void;
  /** Q-5: the engine failed (its fixed words, never typed text) */
  onError?(e: unknown): void;
}

/** The engine a session drives (IF-7): typed by shape, so any engine with these members fits. */
export interface TypingEngine {
  quick(text: string, cancelled?: Cancelled): Promise<string>;
  candidates(text: string, cancelled?: Cancelled): Promise<string[]>;
  /** read on every use */
  readonly settings: { readonly greedyOnly: boolean; readonly top5DelayMs: number };
}

/**
 * Q-1: model work one task at a time, in the order handed in. A task starts as soon as the one before it has settled
 * either way (a promise reaction, no macrotask between them); a failure reaches only its own caller.
 */
export class SerialQueue {
  private last: Promise<void> = Promise.resolve();

  run<T>(task: () => Promise<T>): Promise<T> {
    const result = this.last.then(task);
    this.last = result.then(() => undefined, () => undefined);
    return result;
  }
}

/** Q-2: resolves after one macrotask (a message through a fresh MessageChannel, closed after use). */
export function macrotask(): Promise<void> {
  return new Promise((wake) => {
    const pipe = new MessageChannel();
    pipe.port1.onmessage = () => {
      pipe.port1.close();
      wake();
    };
    pipe.port2.postMessage(null);
  });
}

const NOTHING_SHOWN: { items: readonly string[]; forText: string } = Object.freeze({ items: Object.freeze([]), forText: '' });

/**
 * The worker's typing session (W-1 to W-10). Timers, the clock and the yield are looked up in the global scope each
 * time they are used (Q-6).
 */
export class TypingSession {
  readonly latency = new LatencyLog();
  /** the Latin buffer */
  private buf = '';
  /** request counter: every update, commit and commitBest makes older work outdated (Q-4) */
  private req = 0;
  /** W-4: what this session last put on screen, and the text it belongs to */
  private onScreen: { items: readonly string[]; forText: string } = NOTHING_SHOWN;
  private pause: ReturnType<typeof setTimeout> | undefined;
  /** when the running task last let other messages in */
  private yieldedAt = 0;
  private readonly queue: SerialQueue;
  private readonly yieldEveryMs: number;

  constructor(readonly engine: TypingEngine, private readonly listener: SessionListener = {},
              opts: { queue?: SerialQueue; yieldEveryMs?: number } = {}) {
    this.queue = opts.queue ?? new SerialQueue();
    this.yieldEveryMs = opts.yieldEveryMs ?? 8;
  }

  /** The Latin buffer. */
  get text(): string {
    return this.buf;
  }

  /** What the session believes the page shows: the last #1 or top-k list and the text it belongs to. */
  get shown(): { items: readonly string[]; forText: string } {
    return this.onScreen;
  }

  /** W-1, W-2: the buffer changed. */
  update(text: string): void {
    this.buf = text;
    const req = ++this.req;
    this.stopPause();
    if (isBlank(text)) {
      this.listener.onIdle?.();
      return;
    }
    void this.queue.run(() => this.firstTask(req, text));
  }

  /** W-5: a suggestion was inserted on the page; nothing is sent back. */
  commit(): void {
    this.buf = '';
    this.onScreen = NOTHING_SHOWN;
    this.req++;
    this.stopPause();
  }

  /**
   * W-6: the #1 for the buffer, to be committed: the one on screen when it belongs to exactly this buffer, else the
   * engine's, queued behind running work and never cancelled. Then the buffer is committed.
   */
  async commitBest(): Promise<string> {
    const text = this.buf;
    if (text === '') return '';
    this.stopPause();
    this.req++;
    const seen = this.onScreen;
    const best = seen.forText === text && seen.items.length > 0
      ? seen.items[0]!
      : await this.queue.run(() => this.engine.quick(text));
    this.commit();
    return best;
  }

  /** W-7: the first run after a load; no event, not timed, the buffer untouched. */
  warmUp(text: string): Promise<string> {
    return this.queue.run(() => this.engine.quick(text));
  }

  private stopPause(): void {
    if (this.pause !== undefined) {
      clearTimeout(this.pause);
      this.pause = undefined;
    }
  }

  /** Q-3: the cancel check for the task of request `req`. */
  private outdatedCheck(req: number): Cancelled {
    return async () => {
      if (performance.now() - this.yieldedAt >= this.yieldEveryMs) {
        await macrotask();
        this.yieldedAt = performance.now();
      }
      return req !== this.req;
    };
  }

  /** W-2: the #1 task; Q-4 outdated checks, Q-5 errors. */
  private async firstTask(req: number, text: string): Promise<void> {
    if (req !== this.req) return;
    try {
      const start = performance.now();
      this.yieldedAt = start;
      const first = await this.engine.quick(text, this.outdatedCheck(req));
      if (req !== this.req) return;
      const ms = performance.now() - start;
      this.latency.quick.push(ms);
      this.onScreen = { items: [first], forText: text };
      this.listener.onQuick?.({ id: req, text, first, ms });
      if (!this.engine.settings.greedyOnly) this.schedulePause();
    } catch (e) {
      this.listener.onError?.(e);
    }
  }

  /** W-2, W-3: the typing pause, started after a #1 is posted; when it ends, the top-k of the buffer then. */
  private schedulePause(): void {
    this.stopPause();
    this.pause = setTimeout(() => {
      this.pause = undefined;
      const text = this.buf;
      const req = this.req;
      if (isBlank(text)) return;
      void this.queue.run(() => this.topTask(req, text));
    }, this.engine.settings.top5DelayMs);
  }

  /** W-3: the top-k task; an empty result is never shown. */
  private async topTask(req: number, text: string): Promise<void> {
    if (req !== this.req) return;
    try {
      const start = performance.now();
      this.yieldedAt = start;
      const items = await this.engine.candidates(text, this.outdatedCheck(req));
      if (req !== this.req || items.length === 0) return;
      const ms = performance.now() - start;
      this.latency.top5.push(ms);
      this.onScreen = { items, forText: text };
      this.listener.onTop5?.({ id: req, text, items, ms });
    } catch (e) {
      this.listener.onError?.(e);
    }
  }
}
