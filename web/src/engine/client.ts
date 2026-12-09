/**
 * Main-thread handle on the engine worker. One per page: the Playground and the Parity check views share it,
 * so the model is loaded once per page. Typical use (UI):
 *
 *   const engine = new EngineClient({ onQuick, onTop5, onIdle, onError });
 *   engine.subscribe((s) => show(s));                // loading (with progress) / ready / failed
 *   const info = await engine.load();                // the visitor's model, else the build's default (KV when in it)
 *   input.oninput = () => engine.update(sing);       // every key: #1 now, top-5 after the pause (none with KV)
 *   chip.onclick = () => { insert(item); engine.commit(); };
 *   const best = await engine.commitBest();          // , . ? " ! or enter
 *   engine.setSettings({ beams: 3 });                // new engine, empty cache
 *   engine.latency.summary();                        // p50/p95 of #1 and top-5 this session
 *   await engine.retry(settings);                    // after a failed load: a fresh worker, load again
 *   await engine.call('eval', {...}, onProgress);    // parity view: eval, bench, diagnostics in the worker
 *   await engine.restart({ engine: 'new', model: 'kv' }); // another model: a fresh worker, load again
 *
 * The engine is src/engine2 (since step E3 the only one; its worker speaks protocol.ts), with the KV-cache model (the
 * default whenever the build has it, PLAN M3) or the original int8 model. A visitor's pick of the model that is not the
 * build's default is kept in localStorage (khmerophon.model; validated on read); picking the default removes the key.
 */
import { KV_MODEL, MODEL_PINS, modelFolderUrl } from '../engine2/pins';
import { defaultModelUrl } from './paths';
import type { CallName, Calls, FromWorker, LoadedInfo, LoadProgress, ToWorker } from './protocol';
import type { QuickEvent, SessionListener, Top5Event } from './typing-session';
import { DEFAULT_SETTINGS, FORGET_WHEN_HIDDEN, KV_TOP5_DELAY_MS, type EngineSettings } from './settings';
import { LatencyLog } from './stats';

/** The engine: since step E3 only the new one (src/engine2); the field stays so a choice reads the same. */
export type EngineKind = 'new';
export type ModelChoice = 'original' | 'kv';
export interface EngineChoice { engine: EngineKind; model: ModelChoice }

/**
 * The build's starting model (vite.config.ts): 'kv' when the build has the KV-cache model, else 'original'
 * (KHMEROPHON_MODEL=original makes the original the default of a build with both).
 */
declare const __KHMEROPHON_DEFAULT_MODEL__: ModelChoice;
export const DEFAULT_MODEL: ModelChoice = __KHMEROPHON_DEFAULT_MODEL__;
const MODEL_KEY = 'khmerophon.model';
/** E2's old / new engine choice: no longer read; removed the next time a model is stored */
const OLD_ENGINE_KEY = 'khmerophon.engine';

/**
 * The visitor's model: the one stored, else the build's default; the original one when the build has no KV model.
 * Before the KV model became the default nothing was stored for the original (it was the default then), so those
 * visitors start on the KV model now.
 */
export function storedChoice(): EngineChoice {
  let m: string | null = null;
  try { m = localStorage.getItem(MODEL_KEY); } catch { /* storage blocked */ }
  const kv = Boolean(MODEL_PINS[KV_MODEL]?.inBuild);
  const want = m === 'kv' || m === 'original' ? m : DEFAULT_MODEL;
  return { engine: 'new', model: want === 'kv' && kv ? 'kv' : 'original' };
}

/** Keep a pick: the build's default removes the key (a later default follows), the other model is stored by name. */
export function storeChoice(c: EngineChoice): void {
  try {
    localStorage.removeItem(OLD_ENGINE_KEY);
    if (c.model === DEFAULT_MODEL) localStorage.removeItem(MODEL_KEY);
    else localStorage.setItem(MODEL_KEY, c.model);
  } catch { /* storage blocked: the choice lasts for this page */ }
}

/** The app defaults for a model: DEFAULT_SETTINGS, with no top-5 pause for the KV-cache model. */
export function defaultsFor(c: EngineChoice): EngineSettings {
  return c.model === 'kv' ? { ...DEFAULT_SETTINGS, top5DelayMs: KV_TOP5_DELAY_MS } : { ...DEFAULT_SETTINGS };
}

/** The model folder of a choice (defaultModelUrl: the original model's folder, web/public/models/akkhara-mini/). */
export function modelUrlFor(c: EngineChoice): string {
  return c.model === 'kv' ? modelFolderUrl(KV_MODEL) : defaultModelUrl();
}

export interface ClientListener extends SessionListener {
  onSettings?(s: EngineSettings): void;
}

/** The model's state for the page. `loading.progress` is null until the worker's first message. */
export type EngineState =
  | { kind: 'idle' }
  | { kind: 'loading'; progress: LoadProgress | null; attempt: number }
  | { kind: 'ready'; info: LoadedInfo }
  | { kind: 'failed'; message: string };

interface PendingCall {
  resolve(v: unknown): void;
  reject(e: Error): void;
  onProgress?: (text: string) => void;
}

export class EngineClient {
  readonly latency = new LatencyLog();
  private worker: Worker;
  private readonly listener: ClientListener;
  private current: EngineState = { kind: 'idle' };
  private readonly watchers = new Set<(s: EngineState) => void>();
  private attempts = 0;
  private lastLoad: { settings: Partial<EngineSettings>; modelUrl: string } | null = null;
  private nextReq = 0;
  private readonly pending = new Map<number, (best: string) => void>();
  private readonly calls = new Map<number, PendingCall>();
  private engineChoice: EngineChoice;
  private readonly onVisibility = (): void => {
    if (FORGET_WHEN_HIDDEN && document.visibilityState === 'hidden') this.send({ type: 'forget' });
  };

  constructor(listener: ClientListener = {}, choice: EngineChoice = storedChoice()) {
    this.listener = listener;
    this.engineChoice = { ...choice };
    this.worker = this.spawn();
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.onVisibility);
  }

  /** The engine and model this client runs. */
  get choice(): EngineChoice {
    return { ...this.engineChoice };
  }

  private spawn(): Worker {
    const w = new Worker(new URL('../engine2/engine2-worker.ts', import.meta.url), { type: 'module', name: 'khmerophon-engine' });
    w.onmessage = (ev: MessageEvent<FromWorker>) => this.onMessage(ev.data);
    w.onerror = (ev) => {
      const e = new Error(ev.message || 'engine worker failed');
      if (this.current.kind === 'loading') this.set({ kind: 'failed', message: e.message });
      this.failCalls(e);
      this.settleCommits();
      this.listener.onError?.(e);
    };
    return w;
  }

  /** The model's state now. */
  get state(): EngineState {
    return this.current;
  }

  /** `fn` now with the current state, then on every change (progress included). Returns the unsubscribe. */
  subscribe(fn: (s: EngineState) => void): () => void {
    this.watchers.add(fn);
    fn(this.current);
    return () => { this.watchers.delete(fn); };
  }

  private set(s: EngineState): void {
    this.current = s;
    for (const fn of [...this.watchers]) fn(s);
  }

  private send(m: ToWorker): void {
    this.worker.postMessage(m);
  }

  private failCalls(e: Error): void {
    for (const c of this.calls.values()) c.reject(e);
    this.calls.clear();
  }

  /** Waiting commitBest() calls get '' (the composer then commits the Latin as typed). */
  private settleCommits(): void {
    for (const r of this.pending.values()) r('');
    this.pending.clear();
  }

  private onMessage(m: FromWorker): void {
    switch (m.type) {
      case 'progress':
        if (this.current.kind === 'loading') this.set({ ...this.current, progress: m.progress });
        break;
      case 'loaded': this.set({ kind: 'ready', info: m.info }); break;
      case 'loadFailed': this.set({ kind: 'failed', message: m.message }); break;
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
      case 'callProgress': this.calls.get(m.req)?.onProgress?.(m.text); break;
      case 'result': this.calls.get(m.req)?.resolve(m.value); this.calls.delete(m.req); break;
      case 'failed': this.calls.get(m.req)?.reject(new Error(m.message)); this.calls.delete(m.req); break;
      case 'error': this.listener.onError?.(new Error(m.message)); break;
    }
  }

  /** Resolves when the model is ready (now or later); rejects if the load that is running (or ran) failed. */
  ready(): Promise<LoadedInfo> {
    return new Promise((resolve, reject) => {
      let off = (): void => {};
      let done = false;
      off = this.subscribe((s) => {
        if (s.kind === 'ready') { done = true; resolve(s.info); }
        else if (s.kind === 'failed') { done = true; reject(new Error(s.message)); }
        if (done) off();
      });
      if (done) off();
    });
  }

  /** Load the model in the worker, then the app's warm-up. Resolves with load times. */
  load(settings: Partial<EngineSettings> = {}, modelUrl = modelUrlFor(this.engineChoice)): Promise<LoadedInfo> {
    if (this.current.kind === 'loading' || this.current.kind === 'ready') return this.ready();
    if (this.current.kind === 'failed') { // a failed ORT start stays failed in that worker: start a fresh one
      this.lastLoad = { settings, modelUrl };
      return this.retry(settings);
    }
    this.lastLoad = { settings, modelUrl };
    this.set({ kind: 'loading', progress: null, attempt: ++this.attempts });
    settings = { ...defaultsFor(this.engineChoice), ...settings }; // a field left out = this engine + model's app default
    // first visit: ORT's .wasm is downloaded with the model (one progress); offline copy: ORT streams it (ort.ts)
    const runtime = !(typeof navigator !== 'undefined' && navigator.serviceWorker?.controller);
    this.send({ type: 'load', modelUrl, settings, runtime });
    return this.ready();
  }

  /**
   * After a failed load: a fresh worker (a crashed one cannot be trusted) and the load again, with these
   * settings (default: the last ones). Pending calls fail; the latency log is kept.
   */
  retry(settings?: Partial<EngineSettings>): Promise<LoadedInfo> {
    if (this.current.kind === 'loading' || this.current.kind === 'ready') return this.ready();
    this.worker.terminate();
    this.failCalls(new Error('the engine restarted'));
    this.settleCommits();
    this.worker = this.spawn();
    this.current = { kind: 'idle' };
    return this.load(settings ?? this.lastLoad?.settings ?? {}, this.lastLoad?.modelUrl ?? modelUrlFor(this.engineChoice));
  }

  /**
   * Another engine or model: the worker is replaced (pending calls fail, waiting commits get ''), then the load
   * runs again with the last settings. The latency log is kept.
   */
  restart(choice: EngineChoice, settings?: Partial<EngineSettings>): Promise<LoadedInfo> {
    this.engineChoice = { ...choice };
    this.worker.terminate();
    this.failCalls(new Error('the engine restarted'));
    this.settleCommits();
    this.worker = this.spawn();
    this.set({ kind: 'idle' });
    return this.load(settings ?? this.lastLoad?.settings ?? {}, modelUrlFor(this.engineChoice));
  }

  /** New settings = new engine (empty caches). Latency log is kept; call latency.clear() to reset. */
  setSettings(settings: Partial<EngineSettings>): void {
    this.send({ type: 'settings', settings });
  }

  /** The Sing buffer changed (docs/TYPING.md W-1). */
  update(text: string): void {
    this.send({ type: 'update', text });
  }

  /** A candidate was inserted: clear the buffer state (W-5). */
  commit(): void {
    this.send({ type: 'commit' });
  }

  /** , . ? " ! or enter: the #1 for the current buffer (W-6). */
  commitBest(): Promise<string> {
    const req = ++this.nextReq;
    return new Promise((resolve) => {
      this.pending.set(req, resolve);
      this.send({ type: 'commitBest', req });
    });
  }

  /**
   * Work on the worker's model besides typing (parity view): eval + bench, a direct top-k, diagnostics.
   * Waits for a model that is still loading; `onProgress` gets words like "Typing row 3 of 45".
   */
  call<K extends CallName>(op: K, args: Calls[K]['args'], onProgress?: (text: string) => void): Promise<Calls[K]['result']> {
    const req = ++this.nextReq;
    return new Promise((resolve, reject) => {
      this.calls.set(req, { resolve: resolve as (v: unknown) => void, reject, onProgress });
      this.send({ type: 'call', req, call: { op, args } as Extract<ToWorker, { type: 'call' }>['call'] });
    });
  }

  terminate(): void {
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.onVisibility);
    this.worker.terminate();
    this.failCalls(new Error('the engine was stopped'));
    this.settleCommits();
  }
}
