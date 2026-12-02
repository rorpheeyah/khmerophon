/**
 * Live typing loop of android/.../AkkharaIME.kt (predict, requestTop5, show, commit, commitBest):
 *   - every change of the buffer: the fast #1 (greedy, quick()) right away
 *   - the slower top-k (candidates()) only after a pause of `top5DelayMs` (app: 200 ms)
 *   - work for an old buffer stops as soon as a newer one arrives (cancel check between decoder steps)
 *   - all model work runs one task at a time, in order (the app's single-thread executor)
 *
 * Runs on the main thread or inside a worker (worker.ts). The cancel check yields to the event loop at
 * most every `yieldEveryMs`, so a new keystroke can be seen while a search is running (on Android a
 * second thread flips requestId; JavaScript needs the yield). Yielding never changes any result.
 */
import type { Engine as LiveEngine } from '../engine2/engine';
import type { Cancelled } from '../engine2/search';
import { isBlank } from '../engine2/text';
import { LatencyLog } from './stats';

export interface QuickEvent { id: number; text: string; first: string; ms: number }
export interface Top5Event { id: number; text: string; items: string[]; ms: number }

export interface SessionListener {
  /** #1 for `text` (greedy, or the cached beam #1 of the last chunk) */
  onQuick?(e: QuickEvent): void;
  /** top-k for `text` (after the typing pause) */
  onTop5?(e: Top5Event): void;
  /** the buffer is blank: clear the suggestions */
  onIdle?(): void;
  onError?(e: unknown): void;
}

/** Executors.newSingleThreadExecutor(): tasks run one at a time, in submission order. */
export class SerialQueue {
  private tail: Promise<unknown> = Promise.resolve();

  run<T>(task: () => Promise<T>): Promise<T> {
    const p = this.tail.then(task, task);
    this.tail = p.catch(() => undefined);
    return p;
  }
}

/** A macrotask (MessageChannel), so pending input events or worker messages are handled. */
export function macrotask(): Promise<void> {
  return new Promise((resolve) => {
    const ch = new MessageChannel();
    ch.port1.onmessage = () => { ch.port1.close(); resolve(); };
    ch.port2.postMessage(null);
  });
}

export class TypingSession {
  readonly engine: LiveEngine;
  readonly latency = new LatencyLog();
  private readonly listener: SessionListener;
  private readonly queue: SerialQueue;
  private readonly yieldEveryMs: number;
  private lastYield = 0;
  private buffer = '';
  private requestId = 0; // newer keystrokes make older results useless
  private candidates: string[] = [];
  private candidatesFor = ''; // the buffer text the candidates belong to
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(engine: LiveEngine, listener: SessionListener = {},
              opts: { queue?: SerialQueue; yieldEveryMs?: number } = {}) {
    this.engine = engine;
    this.listener = listener;
    this.queue = opts.queue ?? new SerialQueue();
    this.yieldEveryMs = opts.yieldEveryMs ?? 8;
  }

  get text(): string {
    return this.buffer;
  }

  /** The suggestions on screen and the text they belong to. */
  get shown(): { items: readonly string[]; forText: string } {
    return { items: this.candidates, forText: this.candidatesFor };
  }

  private cancelFor(id: number): Cancelled {
    return async () => {
      if (performance.now() - this.lastYield >= this.yieldEveryMs) {
        await macrotask();
        this.lastYield = performance.now();
      }
      return id !== this.requestId;
    };
  }

  /** AkkharaIME.predict(): call after every change of the buffer (key, backspace, paste, cursor edit). */
  update(text: string): void {
    this.buffer = text;
    const id = ++this.requestId;
    clearTimeout(this.timer);
    if (isBlank(text)) { this.listener.onIdle?.(); return; }
    void this.queue.run(async () => {
      if (id !== this.requestId) return; // already outdated: skip
      this.lastYield = performance.now();
      const t = performance.now();
      const first = await this.engine.quick(text, this.cancelFor(id)); // fast #1, stops if outdated
      if (id !== this.requestId) return;
      const ms = performance.now() - t;
      this.latency.quick.push(ms);
      this.show([first], text);
      this.listener.onQuick?.({ id, text, first, ms });
      if (!this.engine.settings.greedyOnly) {
        this.timer = setTimeout(() => this.requestTop5(), this.engine.settings.top5DelayMs);
      }
    }).catch((e) => this.listener.onError?.(e));
  }

  private requestTop5(): void {
    const text = this.buffer;
    const id = this.requestId;
    if (isBlank(text)) return;
    void this.queue.run(async () => {
      if (id !== this.requestId) return;
      this.lastYield = performance.now();
      const t = performance.now();
      const top = await this.engine.candidates(text, this.cancelFor(id));
      if (id !== this.requestId || top.length === 0) return;
      const ms = performance.now() - t;
      this.latency.top5.push(ms);
      this.show(top, text);
      this.listener.onTop5?.({ id, text, items: top, ms });
    }).catch((e) => this.listener.onError?.(e));
  }

  private show(items: string[], forText: string): void {
    if (forText !== this.buffer) return; // typed on meanwhile: a newer result comes
    this.candidates = items;
    this.candidatesFor = forText;
  }

  /** AkkharaIME.commit(): the chosen Khmer went into the text; clear the buffer. */
  commit(): void {
    this.buffer = '';
    this.candidates = [];
    this.candidatesFor = '';
    this.requestId++;
    clearTimeout(this.timer);
  }

  /**
   * AkkharaIME.commitBest() (space-less commit: , . ? " ! and enter): the #1 on screen if it belongs
   * to this exact buffer, otherwise quick(buffer) now. Clears the buffer and returns the Khmer.
   */
  async commitBest(): Promise<string> {
    if (this.buffer.length === 0) return '';
    const text = this.buffer;
    clearTimeout(this.timer);
    this.requestId++; // stop background work for this text: we answer it right here
    const best = this.candidatesFor === text && this.candidates.length > 0
      ? this.candidates[0]!
      : await this.queue.run(() => this.engine.quick(text)); // only when the #1 was not ready yet
    this.commit();
    return best;
  }

  /** AkkharaIME.loadModel() warm-up: one quick() (the first run is slower). Not counted in the latency. */
  warmUp(text: string): Promise<string> {
    return this.queue.run(() => this.engine.quick(text));
  }
}
