/** Messages between EngineClient (main thread) and the engine worker. Typed text never leaves the tab. */
import type { BenchResult } from './bench';
import type { EvalDoc, EvalFile } from './evalrun';
import type { ModelLoadProgress } from '../engine2/load';
import type { LoadTimes } from '../engine2/translator';
import type { EngineSettings } from './settings';

/** Where the model load is. Sent by the worker while it loads (`download` at most every 50 ms), then the warm-up. */
export type LoadProgress = ModelLoadProgress | { stage: 'warmup' };

/** The parity harness's eval, run in the worker on the loaded model (or on the fake model). */
export interface EvalCall {
  realChat: EvalFile;
  context: EvalFile;
  settings?: Partial<EngineSettings>;
  /** per-key latency like tools/model/bench.py on the real_chat sentences; null = skip */
  bench?: { repeat: number } | null;
  /** logic parity: the fake model of fake.ts (its id) instead of the ONNX model */
  fake?: string;
}

export interface EvalCallResult {
  doc: EvalDoc;
  bench: BenchResult | null;
  /** the load of the model the eval ran on (the worker's load; the fake model's own load) */
  load: LoadTimes;
}

/** Requests answered once ('result' or 'failed' with the same req). */
export interface Calls {
  eval: { args: EvalCall; result: EvalCallResult };
  /** a fresh engine's top-k for `text` (the parity harness's "direct engine") */
  direct: { args: { text: string; settings?: Partial<EngineSettings> }; result: string[] };
  topK: { args: { text: string; k: number; beams: number }; result: [string, number][] };
  greedy: { args: { text: string }; result: string };
  encode: { args: { text: string }; result: number[] };
  logProbsAfter: { args: { text: string; prefixes: number[][] }; result: number[][] };
  /** sizes of the typing session's caches of typed text (numbers only; null before a model is loaded) */
  cacheInfo: { args: Record<string, never>; result: { chunks: number; sources: number } | null };
}
export type CallName = keyof Calls;
export type CallRequest = { [K in CallName]: { op: K; args: Calls[K]['args'] } }[CallName];

export type ToWorker =
  | { type: 'load'; modelUrl: string; settings: Partial<EngineSettings>; /** fetch ONNX Runtime's .wasm with the model (engine2/load.ts) */ runtime: boolean }
  | { type: 'settings'; settings: Partial<EngineSettings> }
  | { type: 'update'; text: string }
  | { type: 'commit' }
  | { type: 'commitBest'; req: number }
  /** the page was hidden: empty the engine's caches of typed text, keep the buffer (docs/ENGINE.md S-6) */
  | { type: 'forget' }
  | { type: 'call'; req: number; call: CallRequest };

export interface LoadedInfo {
  loadTimes: LoadTimes;
  warmupMs: number;
  abbreviations: number;
  /** entries in the owner's word lists bundled with the worker (docs/ENGINE.md §2.16) */
  lists: { english: number; preferred: number };
  ortVersion: string;
  settings: EngineSettings;
}

export type FromWorker =
  | { type: 'progress'; progress: LoadProgress }
  | { type: 'loaded'; info: LoadedInfo }
  | { type: 'loadFailed'; message: string }
  | { type: 'settings'; settings: EngineSettings }
  | { type: 'quick'; id: number; text: string; first: string; ms: number }
  | { type: 'top5'; id: number; text: string; items: string[]; ms: number }
  | { type: 'idle' }
  | { type: 'committed'; req: number; best: string }
  | { type: 'callProgress'; req: number; text: string }
  | { type: 'result'; req: number; value: unknown }
  | { type: 'failed'; req: number; message: string }
  | { type: 'error'; message: string };
