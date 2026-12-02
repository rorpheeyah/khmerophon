/**
 * Khmerophon engine v2: fetch, check and open a model folder (docs/ENGINE.md §2.2 F-1 to F-6, §5 S-1 to S-4a, S-8).
 *
 *   1. the folder must be on this page's origin and have pins in this build (pins.ts), else no request is made
 *   2. the four files (and ONNX Runtime's .wasm on a first visit) are fetched in parallel, one byte progress;
 *      a file larger than its pin stops downloading
 *   3. every model file's size and SHA-256 are checked against the pins on EVERY load (decision 1), before any
 *      session is built; a mismatch fails closed: no session, an error naming the file, and that file is deleted
 *      from the offline copy so the next load fetches it again
 *   4. tokenizer + abbreviations parsed, encoder and decoder sessions built (1 thread, wasm)
 *
 * Our own code, written from the spec. The model is akkhara-mini by Ing Muyleang (Apache-2.0).
 */
import { createSession, releaseWasmBinary, useWasmBinary, WASM_BYTES, wasmFileUrl } from '../engine/ort';
import { Net, ortSession } from './net';
import { pinsFor, type FilePin } from './pins';
import { decodeUtf8 } from './text';
import { Translator, type LoadTimes } from './translator';
import { parseAbbreviations, Vocab } from './vocab';

/** Load stages for the page (the shape the loading card reads). */
export type ModelLoadProgress =
  | { stage: 'download'; loaded: number; total: number | null }
  | { stage: 'build'; part: 'encoder' | 'decoder' };

export interface Loaded {
  model: Translator;
  /** verified SHA-256 per file name (for the eval's model record) */
  sha256: Record<string, string>;
  /** the tokenizer and abbreviation texts (the fake model reuses them) */
  tokenizerText: string;
  abbreviationsText: string | null;
}

/** Name of the offline caches (src/sw.js). */
const SW_CACHE_PREFIX = 'khmerophon-';

export class ModelCheckError extends Error {}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error('the model check needs a secure context: open the page over https (or on localhost)'); // S-4a
  }
  const d = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  let s = '';
  for (const b of new Uint8Array(d)) s += b.toString(16).padStart(2, '0');
  return s;
}

/** S-3: a file that failed its check leaves the offline copy (best effort). */
async function dropFromOfflineCopy(url: string): Promise<void> {
  try {
    if (typeof caches === 'undefined') return;
    for (const name of await caches.keys()) {
      if (name.startsWith(SW_CACHE_PREFIX)) await (await caches.open(name)).delete(url, { ignoreSearch: true });
    }
  } catch { /* storage blocked: nothing to delete */ }
}

interface Download { url: string; pin: FilePin | null; optional: boolean }

/**
 * One file, streamed: bytes counted for the progress, stopped as soon as it is larger than its pin (S-2).
 * null = an optional file that is not there (F-1).
 */
async function download(d: Download, onBytes: (delta: number) => void, onTotal: (n: number | null) => void): Promise<Uint8Array | null> {
  const res = await fetch(d.url, { credentials: 'same-origin', redirect: 'error' }); // a redirect could leave the origin
  const path = new URL(d.url).pathname;
  if (!res.ok) {
    if (d.optional) { onTotal(0); return null; }
    throw new Error(`${path}: HTTP ${res.status}${path.includes('/models/') ? ' (run "npm run model" in web/)' : ''}`);
  }
  const length = res.headers.get('Content-Encoding') ? null : Number(res.headers.get('Content-Length') ?? Number.NaN);
  const declared = length !== null && Number.isFinite(length) ? length : null;
  const limit = d.pin?.bytes ?? null;
  const name = d.pin?.name ?? path;
  if (limit !== null && declared !== null && declared !== limit) {
    await res.body?.cancel();
    await dropFromOfflineCopy(d.url); // S-3
    throw new ModelCheckError(`${name}: ${declared} bytes, this build expects ${limit}`);
  }
  onTotal(limit ?? declared);
  if (!res.body) {
    const b = new Uint8Array(await res.arrayBuffer());
    onBytes(b.byteLength);
    return b;
  }
  const reader = res.body.getReader();
  const size = limit ?? declared;
  let buf = new Uint8Array(size ?? 1 << 20);
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (limit !== null && n + value.byteLength > limit) {
      await reader.cancel();
      await dropFromOfflineCopy(d.url); // S-3
      throw new ModelCheckError(`${name}: larger than the ${limit} bytes this build expects`);
    }
    if (n + value.byteLength > buf.byteLength) {
      const grown = new Uint8Array(Math.max(buf.byteLength * 2, n + value.byteLength));
      grown.set(buf.subarray(0, n));
      buf = grown;
    }
    buf.set(value, n);
    n += value.byteLength;
    onBytes(value.byteLength);
  }
  return n === buf.byteLength ? buf : buf.slice(0, n);
}

/**
 * Load a pinned model folder (same origin). `runtime`: fetch ONNX Runtime's .wasm with the model and hand it over
 * as bytes (first visit, F-4); else ORT fetches it itself (offline copy).
 */
export async function loadModel(folderUrl: string, onProgress: (p: ModelLoadProgress) => void,
                                opts: { runtime: boolean }): Promise<Loaded> {
  const t0 = performance.now();
  const folder = new URL(folderUrl);
  if (folder.origin !== self.location.origin) throw new Error(`same-origin model files only: ${folder.origin}`); // F-2
  const pins = pinsFor(folder.href);
  if (!pins) throw new ModelCheckError(`no pins for the model folder ${folder.pathname} in this build`);
  if (!globalThis.crypto?.subtle) await sha256Hex(new Uint8Array(0)); // S-4a: fail before any download
  const files = [pins.encoder, pins.decoder, pins.tokenizer, pins.abbreviations];
  // S-1, S-2: every file needs its size pin too (it is baked only for files that were in the build); else fail closed
  const unsized = files.find((f) => f.bytes === null);
  if (unsized) throw new ModelCheckError(`${unsized.name}: this build has no size pin for it (the model was not in web/public/models when it was built)`);
  const jobs: Download[] = files.map((pin, i) => ({ url: new URL(pin.name, folder).href, pin, optional: i === 3 }));
  if (opts.runtime) jobs.push({ url: wasmFileUrl(), pin: { name: 'ort-wasm-simd-threaded.wasm', sha256: '', bytes: WASM_BYTES }, optional: false });
  for (const j of jobs) if (new URL(j.url).origin !== self.location.origin) throw new Error('same-origin files only');

  // F-3: one progress over every file; the total is known once every file's size is
  const totals: (number | null | undefined)[] = jobs.map(() => undefined);
  let loaded = 0;
  const report = (): void => {
    const known = totals.every((x) => typeof x === 'number');
    onProgress({ stage: 'download', loaded, total: known ? totals.reduce<number>((a, x) => a + (x as number), 0) : null });
  };
  const hashes: (Promise<string> | null)[] = jobs.map(() => null);
  let verifyMs = 0;
  const bytes = await Promise.all(jobs.map(async (j, i) => {
    const b = await download(j, (delta) => { loaded += delta; report(); }, (n) => { totals[i] = n; });
    if (b && i < 4) { // S-1, S-4 (A): hash each model file as soon as it is in
      const h = (async () => {
        const h0 = performance.now();
        const hex = await sha256Hex(b);
        verifyMs += performance.now() - h0;
        return hex;
      })();
      h.catch(() => {}); // awaited below; a failed download elsewhere must not leave it unhandled
      hashes[i] = h;
    }
    return b;
  }));
  const fetchMs = performance.now() - t0;
  const sha256: Record<string, string> = {};
  for (let i = 0; i < 4; i++) {
    const b = bytes[i];
    if (!b) continue;
    const pin = files[i]!;
    const got = await hashes[i]!;
    if ((pin.bytes !== null && b.byteLength !== pin.bytes) || got !== pin.sha256) {
      await dropFromOfflineCopy(jobs[i]!.url);
      throw new ModelCheckError(`${pin.name} does not match this build's pinned size and SHA-256: not loaded`);
    }
    sha256[pin.name] = got;
  }

  const p0 = performance.now();
  const tokenizerText = decodeUtf8(bytes[2]!);
  const vocab = Vocab.parse(tokenizerText);
  let abbreviationsText: string | null = null;
  let table = new Map<string, string>();
  if (bytes[3]) {
    try {
      abbreviationsText = decodeUtf8(bytes[3]);
      table = parseAbbreviations(abbreviationsText);
    } catch { abbreviationsText = null; table = new Map(); } // F-1: unreadable -> no abbreviations
  }
  const parseMs = performance.now() - p0;

  if (opts.runtime) useWasmBinary(bytes[4]!);
  onProgress({ stage: 'build', part: 'encoder' });
  const e0 = performance.now();
  const encoder = await createSession(bytes[0]!);
  const encoderSessionMs = performance.now() - e0;
  onProgress({ stage: 'build', part: 'decoder' });
  const d0 = performance.now();
  const decoder = await createSession(bytes[1]!);
  const decoderSessionMs = performance.now() - d0;
  if (opts.runtime) releaseWasmBinary();

  const model = new Translator(new Net(ortSession(encoder), ortSession(decoder)), vocab, table);
  const modelBytes = bytes.slice(0, 4).reduce((a, b) => a + (b?.byteLength ?? 0), 0);
  const times: LoadTimes = {
    fetchMs, encoderSessionMs, decoderSessionMs, parseMs, totalMs: performance.now() - t0, bytes: modelBytes, verifyMs,
  };
  if (opts.runtime) times.downloadBytes = modelBytes + (bytes[4]?.byteLength ?? 0);
  model.loadTimes = times;
  return { model, sha256, tokenizerText, abbreviationsText };
}
