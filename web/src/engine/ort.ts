/**
 * ONNX Runtime Web, CPU (WebAssembly) only, every file from our own origin.
 *
 * - `onnxruntime-web/wasm` = the CPU build; its JS glue is inside the bundle, so the only runtime
 *   file it needs is ort-wasm-simd-threaded.wasm. Vite emits that file next to our own assets
 *   (`?url` import) and we hand ORT its exact URL, so ORT never derives a path itself (no CDN).
 * - 1 thread: GitHub Pages cannot send the COOP/COEP headers that WebAssembly threads need, and
 *   with 1 thread ORT starts no extra workers. No proxy worker either: the caller decides where
 *   the engine runs (main thread or our own worker, see src/engine2/engine2-worker.ts).
 * - Graph optimisation ALL, like the Android app (setOptimizationLevel(ALL_OPT)).
 * - Where the .wasm comes from (src/engine2/load.ts, measured in docs/BENCHMARKS.md):
 *     first visit (no offline copy yet): downloaded next to the model files, with them in one honest progress,
 *       and handed to ORT as bytes (env.wasm.wasmBinary): one download, in parallel with the model
 *     offline copy (service worker): ORT fetches it itself and compiles it streaming, which lets Chrome reuse
 *       its compiled code from the last visit (bytes would cost ~80 ms on every repeat load)
 */
import * as ort from 'onnxruntime-web/wasm';
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';

export { ort };

let configured = false;

export function configureOrt(): void {
  if (configured) return;
  ort.env.wasm.wasmPaths = { wasm: new URL(wasmUrl, self.location.href).href };
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  ort.env.logLevel = 'error';
  configured = true;
}

export const ORT_VERSION: string = ort.env.versions.web ?? ort.env.versions.common ?? '?';

/** Size of the .wasm in bytes (vite.config.ts define), for the loading progress. */
declare const __ORT_WASM_BYTES__: number;
export const WASM_BYTES: number = __ORT_WASM_BYTES__;

/** Same-origin URL of ONNX Runtime's .wasm (14.8 MB): the model load (engine2/load.ts) reads it with the model files. */
export function wasmFileUrl(): string {
  return new URL(wasmUrl, self.location.href).href;
}

/**
 * Hand ORT the .wasm bytes the model load already downloaded, so it does not fetch the file again while the first
 * session is built. Only read when ORT starts, i.e. before the first session of this thread.
 */
export function useWasmBinary(bytes: Uint8Array): void {
  configureOrt();
  ort.env.wasm.wasmBinary = bytes;
}

/** After ORT has started (the first session): let the bytes go. */
export function releaseWasmBinary(): void {
  ort.env.wasm.wasmBinary = undefined;
}


export function sessionOptions(): ort.InferenceSession.SessionOptions {
  return {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
    logSeverityLevel: 3,
  };
}

export async function createSession(bytes: Uint8Array): Promise<ort.InferenceSession> {
  configureOrt();
  return ort.InferenceSession.create(bytes, sessionOptions());
}
