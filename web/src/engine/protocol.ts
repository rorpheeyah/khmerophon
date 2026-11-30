/** Messages between EngineClient (main thread) and the engine worker. Typed text never leaves the tab. */
import type { LoadTimes } from './model';
import type { EngineSettings } from './settings';

export type ToWorker =
  | { type: 'load'; modelUrl: string; settings: Partial<EngineSettings> }
  | { type: 'settings'; settings: Partial<EngineSettings> }
  | { type: 'update'; text: string }
  | { type: 'commit' }
  | { type: 'commitBest'; req: number };

export interface LoadedInfo {
  loadTimes: LoadTimes;
  warmupMs: number;
  abbreviations: number;
  ortVersion: string;
  settings: EngineSettings;
}

export type FromWorker =
  | { type: 'loaded'; info: LoadedInfo }
  | { type: 'settings'; settings: EngineSettings }
  | { type: 'quick'; id: number; text: string; first: string; ms: number }
  | { type: 'top5'; id: number; text: string; items: string[]; ms: number }
  | { type: 'idle' }
  | { type: 'committed'; req: number; best: string }
  | { type: 'error'; message: string };
