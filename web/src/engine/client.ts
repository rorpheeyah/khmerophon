/**
 * Main-thread handle on the engine worker. One per page: the Playground and the Parity check views share it,
 * so the model is loaded once per page. Typical use (UI):
 *
 *   const engine = new EngineClient({ onQuick, onTop5, onIdle, onError });
 *   engine.subscribe((s) => show(s));                // loading (with progress) / ready / failed
 *   const info = await engine.load();                // model from <base>models/akkhara-mini/
 *   input.oninput = () => engine.update(sing);       // every key: #1 now, top-5 after the pause
 *   chip.onclick = () => { insert(item); engine.commit(); };
 *   const best = await engine.commitBest();          // , . ? " ! or enter
 *   engine.setSettings({ beams: 3 });                // new engine, empty cache
 *   engine.latency.summary();                        // p50/p95 of #1 and top-5 this session
 *   await engine.retry(settings);                    // after a failed load: a fresh worker, load again
 *   await engine.call('eval', {...}, onProgress);    // parity view: eval, bench, diagnostics in the worker
 *   await engine.restart({ engine: 'new', model: 'kv' }); // another engine / model: a fresh worker, load again
 *
 * Which engine: the port (worker.ts, 'old', the default until step E3) or the new engine (src/engine2, 'new'),
 * with the original model or (new engine only) the KV-cache model. The visitor's choice is kept in localStorage
 * (khmerophon.engine, khmerophon.model; validated on read). Both workers speak protocol.ts.
 */
import { KV_MODEL, MODEL_PINS, modelFolderUrl } from '../engine2/pins';
import { defaultModelUrl } from './paths';
import type { CallName, Calls, FromWorker, LoadedInfo, LoadProgress, ToWorker } from './protocol';
import type { QuickEvent, SessionListener, Top5Event } from './session';
import { DEFAULT_SETTINGS, FORGET_WHEN_HIDDEN, KV_TOP5_DELAY_MS, type EngineSettings } from './settings';
import { LatencyLog } from './stats';

export type EngineKind = 'old' | 'new';
export type ModelChoice = 'original' | 'kv';
export interface EngineChoice { engine: EngineKind; model: ModelChoice }

/** the build's starting choice: 'old' (until step E3); 'new' / 'new-kv' only in builds made for measurements */
declare const __KHMEROPHON_DEFAULT_ENGINE__: 'old' | 'new' | 'new-kv';
const ENGINE_KEY = 'khmerophon.engine';
const MODEL_KEY = 'khmerophon.model';

/** The visitor's engine and model (the build's default engine and the original model when none is stored). */
export function storedChoice(): EngineChoice {
  let e: string | null = null;
  let m: string | null = null;
  try { e = localStorage.getItem(ENGINE_KEY); m = localStorage.getItem(MODEL_KEY); } catch { /* storage blocked */ }
  const kv = Boolean(MODEL_PINS[KV_MODEL]?.inBuild); // a KV choice on a build without it: the original model
  if (e !== 'new' && e !== 'old') { // nothing picked yet: the build's default
    return __KHMEROPHON_DEFAULT_ENGINE__ === 'old' ? { engine: 'old', model: 'original' }
      : { engine: 'new', model: __KHMEROPHON_DEFAULT_ENGINE__ === 'new-kv' && kv ? 'kv' : 'original' };
  }
  return { engine: e, model: e === 'new' && m === 'kv' && kv ? 'kv' : 'original' };
}

export function storeChoice(c: EngineChoice): void {
  try {
    localStorage.setItem(ENGINE_KEY, c.engine);
    if (c.model === 'kv') localStorage.setItem(MODEL_KEY, 'kv');
    else localStorage.removeItem(MODEL_KEY);
  } catch { /* storage blocked: the choice lasts for this page */ }
}

/** The app defaults for an engine and model: DEFAULT_SETTINGS, with no top-5 pause for the new engine + KV model. */
export function defaultsFor(c: EngineChoice): EngineSettings {
  return c.engine === 'new' && c.model === 'kv' ? { ...DEFAULT_SETTINGS, top5DelayMs: KV_TOP5_DELAY_MS } : { ...DEFAULT_SETTINGS };
}

/** The model folder of a choice (the KV model only with the new engine). */
export function modelUrlFor(c: EngineChoice): string {
  return c.engine === 'new' && c.model === 'kv' ? modelFolderUrl(KV_MODEL) : defaultModelUrl();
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
    const w = this.engineChoice.engine === 'new'
      ? new Worker(new URL('../engine2/engine2-worker.ts', import.meta.url), { type: 'module', name: 'khmerophon-engine2' })
      : new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'khmerophon-engine' });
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
