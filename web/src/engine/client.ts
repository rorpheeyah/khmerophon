/**
 * Main-thread handle on the engine worker. Typical use (UI):
 *
 *   const engine = new EngineClient({ onQuick, onTop5, onIdle, onError });
 *   const info = await engine.load();                // model from <base>models/akkhara-mini/
 *   input.oninput = () => engine.update(sing);       // every key: #1 now, top-5 after the pause
 *   chip.onclick = () => { insert(item); engine.commit(); };
 *   const best = await engine.commitBest();          // , . ? " ! or enter
 *   engine.setSettings({ beams: 3 });                // new engine, empty cache
 *   engine.latency.summary();                        // p50/p95 of #1 and top-5 this session
 */
import { defaultModelUrl } from './paths';
import type { FromWorker, LoadedInfo, ToWorker } from './protocol';
import type { QuickEvent, SessionListener, Top5Event } from './session';
import type { EngineSettings } from './settings';
import { LatencyLog } from './stats';

export interface ClientListener extends SessionListener {
  onSettings?(s: EngineSettings): void;
}

export class EngineClient {
  readonly latency = new LatencyLog();
  private readonly worker: Worker;
  private readonly listener: ClientListener;
  private loaded: ((info: LoadedInfo) => void) | null = null;
  private loadFailed: ((e: Error) => void) | null = null;
  private nextReq = 0;
  private readonly pending = new Map<number, (best: string) => void>();

  constructor(listener: ClientListener = {}) {
    this.listener = listener;
    this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'khmerophon-engine' });
    this.worker.onmessage = (ev: MessageEvent<FromWorker>) => this.onMessage(ev.data);
    this.worker.onerror = (ev) => {
      const e = new Error(ev.message || 'engine worker failed');
      this.loadFailed?.(e);
      this.listener.onError?.(e);
    };
  }

  private send(m: ToWorker): void {
    this.worker.postMessage(m);
  }

  private onMessage(m: FromWorker): void {
    switch (m.type) {
      case 'loaded': this.loaded?.(m.info); this.loaded = this.loadFailed = null; break;
      case 'settings': this.listener.onSettings?.(m.settings); break;
      case 'quick': {
        const e: QuickEvent = { id: m.id, text: m.text, first: m.first, ms: m.ms };
        this.latency.quick.push(m.ms);
        this.listener.onQuick?.(e);
        break;
      }
      case 'top5': {
        const e: Top5Event = { id: m.id, text: m.text, items: m.items, ms: m.ms };
        this.latency.top5.push(m.ms);
        this.listener.onTop5?.(e);
        break;
      }
      case 'idle': this.listener.onIdle?.(); break;
      case 'committed': this.pending.get(m.req)?.(m.best); this.pending.delete(m.req); break;
      case 'error': {
        const e = new Error(m.message);
        if (this.loadFailed) { this.loadFailed(e); this.loaded = this.loadFailed = null; }
        this.listener.onError?.(e);
        break;
      }
    }
  }

  /** Load the model in the worker, then the app's warm-up. Resolves with load times. */
  load(settings: Partial<EngineSettings> = {}, modelUrl = defaultModelUrl()): Promise<LoadedInfo> {
    return new Promise((resolve, reject) => {
      this.loaded = resolve;
      this.loadFailed = reject;
      this.send({ type: 'load', modelUrl, settings });
    });
  }

  /** New settings = new LiveEngine (empty cache). Latency log is kept; call latency.clear() to reset. */
  setSettings(settings: Partial<EngineSettings>): void {
    this.send({ type: 'settings', settings });
  }

  /** The Sing buffer changed (AkkharaIME.predict). */
  update(text: string): void {
    this.send({ type: 'update', text });
  }

  /** A candidate was inserted: clear the buffer state (AkkharaIME.commit). */
  commit(): void {
    this.send({ type: 'commit' });
  }

  /** , . ? " ! or enter: the #1 for the current buffer (AkkharaIME.commitBest). */
  commitBest(): Promise<string> {
    const req = ++this.nextReq;
    return new Promise((resolve) => {
      this.pending.set(req, resolve);
      this.send({ type: 'commitBest', req });
    });
  }

  terminate(): void {
    this.worker.terminate();
  }
}
