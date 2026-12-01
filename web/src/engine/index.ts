/**
 * Khmerophon engine: akkhara-mini (original int8) in ONNX Runtime Web, ported from the Android app.
 * Independent of the UI. Two ways to use it:
 *   - EngineClient (client.ts): the model in a Web Worker, the app's typing loop and the parity view's eval
 *     (recommended for any page: the page's own thread never runs the model)
 *   - MiniModel + LiveEngine directly (same thread), e.g. inside the worker, tests and tools
 */
export { EngineClient, type ClientListener, type EngineState } from './client';
export { defaultModelUrl, evalFileUrl } from './paths';
export { LiveEngine, join, withAbbreviations } from './live';
export { MiniModel, fetchModelFiles, type LoadTimes, type ModelFiles, type ModelLoadProgress, type Scored, type Cancelled } from './model';
export { PUNCT, segments, typeRow, type TypedRow, type SegmentResult } from './ime';
export { TypingSession, SerialQueue, type SessionListener, type QuickEvent, type Top5Event } from './session';
export { DEFAULT_SETTINGS, WARMUP_TEXT, type EngineSettings } from './settings';
export { LatencyLog, percentile, p50p95, type P50P95 } from './stats';
export type { LoadedInfo, LoadProgress, EvalCall, EvalCallResult } from './protocol';
