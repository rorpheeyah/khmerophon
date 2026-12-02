/**
 * Khmerophon engine: akkhara-mini by Ing Muyleang (original int8, or our KV-cache export) in ONNX Runtime Web.
 * The engine itself is src/engine2 (our own code, docs/ENGINE.md); this folder is the glue around it.
 * Independent of the UI. Two ways to use it:
 *   - EngineClient (client.ts): the model in a Web Worker, the app's typing loop and the parity view's eval
 *     (recommended for any page: the page's own thread never runs the model)
 *   - loadModel + Engine directly (same thread), e.g. inside the worker, tests and tools
 */
export { EngineClient, type ClientListener, type EngineState } from './client';
export { defaultModelUrl, evalFileUrl } from './paths';
export { Engine } from '../engine2/engine';
export { join, decodeUtf8 } from '../engine2/text';
export { Translator, type LoadTimes } from '../engine2/translator';
export { loadModel, type ModelLoadProgress } from '../engine2/load';
export type { Scored, Cancelled } from '../engine2/search';
export { PUNCT, segments, typeRow, type TypedRow, type SegmentResult } from '../engine2/keys';
export { TypingSession, SerialQueue, type SessionListener, type QuickEvent, type Top5Event } from './typing-session';
export { DEFAULT_SETTINGS, WARMUP_TEXT, type EngineSettings } from './settings';
export { LatencyLog, percentile, p50p95, type P50P95 } from './stats';
export type { LoadedInfo, LoadProgress, EvalCall, EvalCallResult } from './protocol';
