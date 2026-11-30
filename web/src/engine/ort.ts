/**
 * ONNX Runtime Web, CPU (WebAssembly) only, every file from our own origin.
 *
 * - `onnxruntime-web/wasm` = the CPU build; its JS glue is inside the bundle, so the only runtime
 *   file it needs is ort-wasm-simd-threaded.wasm. Vite emits that file next to our own assets
 *   (`?url` import) and we hand ORT its exact URL, so ORT never derives a path itself (no CDN).
 * - 1 thread: GitHub Pages cannot send the COOP/COEP headers that WebAssembly threads need, and
 *   with 1 thread ORT starts no extra workers. No proxy worker either: the caller decides where
 *   the engine runs (main thread or our own worker, see worker.ts).
 * - Graph optimisation ALL, like MiniModel.kt (setOptimizationLevel(ALL_OPT)).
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
