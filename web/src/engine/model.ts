/**
 * akkhara-mini in the browser: MiniModel.kt ported line by line (cross-check: tools/model/mini_model.py).
 *
 *   1. tokenizer: every code point -> an id, then </s>                       (tokenizer.ts)
 *   2. encoder: ids -> hidden states                                           (once per chunk)
 *   3. decoder: hidden states + Khmer letters so far -> scores for the next letter. NO KV cache: the
 *      whole prefix is re-run every step and the encoder output is copied once per beam, exactly like
 *      the app (the KV-cache model is phase W2).
 *
 * Numerics follow the Kotlin code: float32 scores (Math.fround / Float32Array), logSoftmax with a
 * float64 sum and a float32 result, stable descending sorts with java.lang.Float.compare order.
 */
import { decodeUtf8, floatCompare, floatMax, isBlank } from './kt';
import { createSession, ort, ORT_VERSION, releaseWasmBinary, useWasmBinary, WASM_BYTES, wasmFileUrl } from './ort';
import { EOS, MAX_OUT, PAD, parseAbbreviations, Tokenizer } from './tokenizer';

/** A cancel check. May be async: the typing session yields to the event loop inside it. */
export type Cancelled = () => boolean | Promise<boolean>;

/** (khmer, score); score = sum of log-probs / length, like transformers' generate. */
export type Scored = [text: string, score: number];

export const ENCODER_FILE = 'encoder.int8.onnx';
export const DECODER_FILE = 'decoder.int8.onnx';
export const TOKENIZER_FILE = 'tokenizer.json';
export const ABBREVIATIONS_FILE = 'abbreviations.tsv';

export interface LoadTimes {
  /** fetch of all four files (network, HTTP cache or the offline copy); MiniModel.load: also ORT's .wasm (runtime) */
  fetchMs: number;
  encoderSessionMs: number;
  decoderSessionMs: number;
  /** tokenizer.json + abbreviations.tsv parsing */
  parseMs: number;
  totalMs: number;
  /** the model files */
  bytes: number;
  /** what the load read in all (MiniModel.load: model files, + ORT's .wasm with runtime) */
  downloadBytes?: number;
}

/** Steps of MiniModel.load, for a progress display (they never change the result). */
export type ModelLoadProgress =
  | { stage: 'download'; loaded: number; /** null: a file came without a usable Content-Length */ total: number | null }
  | { stage: 'build'; part: 'encoder' | 'decoder' };

export interface ModelFiles {
  encoder: Uint8Array;
  decoder: Uint8Array;
  tokenizer: Uint8Array;
  /** optional, like the app: missing or unreadable -> no abbreviations */
  abbreviations?: Uint8Array;
}

/** The part of ort.InferenceSession the engine uses (a fake model for logic tests implements it too). */
export interface TensorLike {
  readonly dims: readonly number[];
  readonly data: unknown;
  dispose?(): void;
}
export interface SessionLike {
  readonly outputNames: readonly string[];
  run(feeds: Record<string, ort.Tensor>, fetches: string[]): Promise<Record<string, TensorLike>>;
}

interface Encoded {
  hidden: Float32Array; // [1, srcLen, dim]
  srcLen: number;
  dim: number;
  mask: BigInt64Array; // [1, srcLen], all 1
}

/** MiniModel.logSoftmax: float32 max, float64 sum of exp((v - m).toDouble()), float32 result. */
export function logSoftmax(x: Float32Array): Float32Array {
  const m = floatMax(x);
  let s = 0.0;
  for (let i = 0; i < x.length; i++) s += Math.exp(Math.fround(x[i]! - m));
  const log = Math.fround(m + Math.fround(Math.log(s)));
  const out = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) out[i] = x[i]! - log; // float32 store = float32 subtraction
  return out;
}

async function isCancelled(cancelled: Cancelled | undefined): Promise<boolean> {
  return cancelled !== undefined && (await cancelled());
}

/** Content-Length of a response if it is the size of the body we read (not compressed), else null. */
function bodySize(r: Response): number | null {
  const n = Number(r.headers.get('content-length'));
  return r.headers.get('content-encoding') || !Number.isFinite(n) || n <= 0 ? null : n;
}

/**
 * The body, chunk by chunk (`onChunk` after each). `stream` false = in one piece (faster when the bytes are local
 * anyway: one copy less, one tick per file).
 */
async function readBody(r: Response, onChunk: (bytes: number) => void, stream = true): Promise<Uint8Array> {
  if (!r.body || !stream) {
    const b = new Uint8Array(await r.arrayBuffer());
    onChunk(b.byteLength);
    return b;
  }
  const reader = r.body.getReader();
  const parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    n += value.byteLength;
    onChunk(value.byteLength);
  }
  if (parts.length === 1) return parts[0]!;
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.byteLength; }
  return out;
}

interface FileSpec {
  url: string;
  optional?: boolean;
  /** the file's size if the server's Content-Length cannot be used (compressed or chunked); read at every chunk */
  bytes?: () => number | undefined;
}

/**
 * Same-origin files, read as streams so the caller can show progress: `onBytes(loaded, total)` after every
 * chunk; total = the sum of the sizes (Content-Length, else the file's `bytes`), or null while a file has none
 * (then show bytes only, never a made-up percentage). An optional file that is missing or unreadable comes back
 * undefined.
 */
export async function fetchFiles(files: readonly FileSpec[],
                                 onBytes?: (loaded: number, total: number | null) => void,
                                 stream = true): Promise<(Uint8Array | undefined)[]> {
  const responses = await Promise.all(files.map(async (f): Promise<Response | null> => {
    const url = new URL(f.url);
    if (url.origin !== self.location.origin) throw new Error(`model files must be same-origin: ${url.href}`);
    const name = url.pathname.split('/').pop();
    let r: Response;
    try {
      r = await fetch(url, { credentials: 'same-origin' });
    } catch (e) {
      if (f.optional) return null;
      throw new Error(`${name}: ${e instanceof Error ? e.message : String(e)}`); // offline, blocked, …
    }
    if (r.ok) return r;
    if (f.optional) return null;
    throw new Error(`${name}: HTTP ${r.status}${url.pathname.includes('/models/') ? ' (run "npm run model" in web/)' : ''}`);
  }));
  const header = responses.map((r) => (r ? bodySize(r) : 0));
  const total = (): number | null => {
    let sum = 0;
    for (const [i, h] of header.entries()) {
      const n = h ?? files[i]!.bytes?.() ?? null;
      if (n === null) return null;
      sum += n;
    }
    return sum;
  };
  let loaded = 0;
  onBytes?.(0, total());
  const tick = (n: number): void => { loaded += n; onBytes?.(loaded, total()); };
  return Promise.all(responses.map(async (r, i) => {
    if (!r) return undefined;
    const body = readBody(r, tick, stream);
    return files[i]!.optional ? body.catch(() => undefined) : body;
  }));
}

const MODEL_FILES = [ENCODER_FILE, DECODER_FILE, TOKENIZER_FILE, ABBREVIATIONS_FILE] as const;

/** The four model files from `baseUrl` (abbreviations.tsv optional, like the app); see fetchFiles. */
export async function fetchModelFiles(baseUrl: string,
                                      onBytes?: (loaded: number, total: number | null) => void): Promise<ModelFiles> {
  const [encoder, decoder, tokenizer, abbreviations] = await fetchFiles(
    MODEL_FILES.map((n, i) => ({ url: new URL(n, baseUrl).href, optional: i === 3 })), onBytes);
  return { encoder: encoder!, decoder: decoder!, tokenizer: tokenizer!, abbreviations };
}

export class MiniModel {
  readonly tokenizer: Tokenizer;
  readonly abbreviations: Map<string, string>;
  readonly ortVersion = ORT_VERSION;
  loadTimes: LoadTimes | null = null;
  /** decoder calls per batch size: [calls, total ms] (like mini_model.py decoder_stats) */
  readonly decoderStats = new Map<number, [number, number]>();

  private readonly encoder: SessionLike;
  private readonly decoder: SessionLike;
  private readonly hiddenName: string;
  private readonly logitsName: string;

  private constructor(encoder: SessionLike, decoder: SessionLike, tokenizer: Tokenizer,
                      abbreviations: Map<string, string>) {
    this.encoder = encoder;
    this.decoder = decoder;
    this.tokenizer = tokenizer;
    this.abbreviations = abbreviations;
    this.hiddenName = encoder.outputNames[0]!; // Kotlin: out[0]
    this.logitsName = decoder.outputNames[0]!;
  }

  /**
   * The same model (same sessions, tokenizer, abbreviations) with its own decoderStats: the parity bench counts
   * only its own decoder calls while the playground types on the original.
   */
  fork(): MiniModel {
    const m = new MiniModel(this.encoder, this.decoder, this.tokenizer, this.abbreviations);
    m.loadTimes = this.loadTimes;
    return m;
  }

  /** Any two sessions (tests: a fake model) with the real tokenizer and abbreviation table. */
  static fromSessions(encoder: SessionLike, decoder: SessionLike, tokenizer: Tokenizer,
                      abbreviations: Map<string, string>): MiniModel {
    return new MiniModel(encoder, decoder, tokenizer, abbreviations);
  }

  /** Both sessions + tokenizer + abbreviations from bytes already in memory. `onBuild` runs before each session. */
  static async fromFiles(files: ModelFiles, onBuild?: (part: 'encoder' | 'decoder') => void): Promise<MiniModel> {
    onBuild?.('encoder');
    let t = performance.now();
    const encoder = await createSession(files.encoder);
    const encoderSessionMs = performance.now() - t;
    onBuild?.('decoder');
    t = performance.now();
    const decoder = await createSession(files.decoder);
    const decoderSessionMs = performance.now() - t;
    t = performance.now();
    let abbreviations: Map<string, string>;
    try {
      abbreviations = files.abbreviations ? parseAbbreviations(decodeUtf8(files.abbreviations)) : new Map();
    } catch {
      abbreviations = new Map(); // optional file, like the app
    }
    const tokenizer = Tokenizer.fromJsonText(decodeUtf8(files.tokenizer));
    const parseMs = performance.now() - t;
    const m = new MiniModel(encoder, decoder, tokenizer, abbreviations);
    const bytes = files.encoder.byteLength + files.decoder.byteLength + files.tokenizer.byteLength +
      (files.abbreviations?.byteLength ?? 0);
    m.loadTimes = { fetchMs: 0, encoderSessionMs, decoderSessionMs, parseMs,
      totalMs: encoderSessionMs + decoderSessionMs + parseMs, bytes };
    return m;
  }

  /**
   * Fetch the four files from `baseUrl` (a folder URL ending in "/") and load. Same origin only.
   * `onProgress`: bytes while the files stream in, then each session build.
   * `runtime`: also download ONNX Runtime's .wasm here and hand ORT the bytes, and stream the files for a smooth
   * progress (a first visit). The page passes false when the offline copy serves the files: they are there in
   * milliseconds, and ORT's own streaming compile of the .wasm can reuse Chrome's compiled code (see ort.ts).
   */
  static async load(baseUrl: string, onProgress?: (p: ModelLoadProgress) => void,
                    opts: { runtime?: boolean } = {}): Promise<MiniModel> {
    const runtime = opts.runtime ?? true;
    if (new URL(baseUrl).origin !== self.location.origin) throw new Error(`model files must be same-origin: ${baseUrl}`);
    const t0 = performance.now();
    // sizes for the progress when the server compresses: model.json (written by `npm run model`, tiny, optional)
    const manifest: Record<string, number> = {};
    const manifestRead = fetch(new URL('model.json', baseUrl), { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { files?: Record<string, { bytes?: unknown }> } | null) => {
        for (const [name, f] of Object.entries(j?.files ?? {})) if (typeof f.bytes === 'number') manifest[name] = f.bytes;
      })
      .catch(() => { /* no manifest: bytes without a percentage */ });
    // The four model files (and with `runtime` ONNX Runtime's .wasm), all at once: one honest progress for everything.
    const [encoder, decoder, tokenizer, abbreviations, wasm] = await fetchFiles([
      ...MODEL_FILES.map((n, i) => ({ url: new URL(n, baseUrl).href, optional: i === 3, bytes: () => manifest[n] })),
      ...(runtime ? [{ url: wasmFileUrl(), optional: true, bytes: () => WASM_BYTES }] : []), // missing: ORT fetches it
    ], (loaded, total) => onProgress?.({ stage: 'download', loaded, total }), runtime);
    await manifestRead;
    if (wasm) useWasmBinary(wasm);
    const fetchMs = performance.now() - t0;
    const files: ModelFiles = { encoder: encoder!, decoder: decoder!, tokenizer: tokenizer!, abbreviations };
    const m = await MiniModel.fromFiles(files, (part) => onProgress?.({ stage: 'build', part }))
      .finally(() => { if (wasm) releaseWasmBinary(); }); // ORT has started: do not keep 14.8 MB around
    m.loadTimes = { ...m.loadTimes!, fetchMs, totalMs: performance.now() - t0,
      downloadBytes: m.loadTimes!.bytes + (wasm?.byteLength ?? 0) };
    return m;
  }

  // ---- model calls -----------------------------------------------------------------------------
  private async encode(text: string): Promise<Encoded> {
    const ids = this.tokenizer.encode(text);
    const idArr = BigInt64Array.from(ids, (x) => BigInt(x));
    const mask = new BigInt64Array(ids.length).fill(1n);
    const shape = [1, ids.length];
    const out = await this.encoder.run({
      input_ids: new ort.Tensor('int64', idArr, shape),
      attention_mask: new ort.Tensor('int64', mask, shape),
    }, [this.hiddenName]);
    const t = out[this.hiddenName]!;
    const dims = t.dims; // [1, srcLen, dim]
    const hidden = Float32Array.from(t.data as Float32Array); // FloatArray(buf.remaining()).also { buf.get(it) }
    t.dispose?.();
    return { hidden, srcLen: dims[1]!, dim: dims[2]!, mask };
  }

  /** Log-probabilities of the next letter for each of the given prefixes (all for the same input). */
  private async nextLogProbs(enc: Encoded, prefixes: readonly (readonly number[])[]): Promise<Float32Array[]> {
    const b = prefixes.length;
    const t = prefixes[0]!.length;
    const dec = new BigInt64Array(b * t);
    for (let i = 0; i < b * t; i++) dec[i] = BigInt(prefixes[Math.floor(i / t)]![i % t]!);
    // the encoder output is copied once per beam, like the app (removed in W2)
    const hidden = new Float32Array(b * enc.hidden.length);
    for (let i = 0; i < b; i++) hidden.set(enc.hidden, i * enc.hidden.length);
    const mask = new BigInt64Array(b * enc.srcLen);
    for (let i = 0; i < b; i++) mask.set(enc.mask, i * enc.srcLen);
    const t0 = performance.now();
    const out = await this.decoder.run({
      decoder_input_ids: new ort.Tensor('int64', dec, [b, t]),
      encoder_hidden_states: new ort.Tensor('float32', hidden, [b, enc.srcLen, enc.dim]),
      attention_mask: new ort.Tensor('int64', mask, [b, enc.srcLen]),
    }, [this.logitsName]);
    const st = this.decoderStats.get(b) ?? [0, 0];
    st[0] += 1;
    st[1] += performance.now() - t0;
    this.decoderStats.set(b, st);
    const lt = out[this.logitsName]!;
    const logits = lt.data as Float32Array; // [b, t, V]
    const v = logits.length / (b * t);
    const rows: Float32Array[] = [];
    for (let bi = 0; bi < b; bi++) {
      const start = (bi * t + t - 1) * v; // only the LAST position matters
      rows.push(logSoftmax(logits.subarray(start, start + v)));
    }
    lt.dispose?.();
    return rows;
  }

  /** Diagnostics (parity harness): log-probabilities of the next letter after each prefix of ids (PAD first). */
  async logProbsAfter(text: string, prefixes: number[][]): Promise<Float32Array[]> {
    return this.nextLogProbs(await this.encode(text), prefixes);
  }

  // ---- greedy: #1 only (typing) ------------------------------------------------------------------
  async greedy(text: string, cancelled?: Cancelled): Promise<string> {
    if (isBlank(text)) return '';
    const enc = await this.encode(text);
    const seq: number[] = [PAD];
    for (let r = 0; r < MAX_OUT; r++) {
      if (await isCancelled(cancelled)) return this.tokenizer.decode(seq); // a newer keystroke arrived
      const lp = (await this.nextLogProbs(enc, [seq]))[0]!;
      let best = 0;
      for (let i = 0; i < lp.length; i++) if (lp[i]! > lp[best]!) best = i;
      if (best === EOS) return this.tokenizer.decode(seq);
      seq.push(best);
    }
    return this.tokenizer.decode(seq);
  }

  // ---- beam search: top-k ------------------------------------------------------------------------
  /** Top-k (khmer, score). Score = sum of log-probs / length, like transformers' generate. */
  async topK(text: string, k = 5, beams = 5, cancelled?: Cancelled): Promise<Scored[]> {
    if (isBlank(text)) return [];
    const enc = await this.encode(text);
    let seqs: number[][] = [[PAD]];
    let scores = new Float32Array([0]);
    const finished: [number, number[]][] = [];
    for (let step = 0; step < MAX_OUT; step++) {
      if (await isCancelled(cancelled)) return []; // a newer keystroke arrived: stop early
      const lp = await this.nextLogProbs(enc, seqs);
      // all (beam, letter) pairs, best first (stable sort); keep the top 2 x beams
      const cand: [number, number, number][] = [];
      for (let bi = 0; bi < seqs.length; bi++) {
        const row = lp[bi]!;
        for (let tok = 0; tok < row.length; tok++) cand.push([Math.fround(scores[bi]! + row[tok]!), bi, tok]);
      }
      cand.sort((x, y) => floatCompare(y[0], x[0])); // Array.prototype.sort is stable (ES2019)
      const newSeqs: number[][] = [];
      const newScores: number[] = [];
      const take = Math.min(2 * beams, cand.length);
      for (let c = 0; c < take; c++) {
        const [s, bi, tok] = cand[c]!;
        const seq = [...seqs[bi]!, tok];
        if (tok === EOS) finished.push([Math.fround(s / (seq.length - 1)), seq]);
        else { newSeqs.push(seq); newScores.push(s); }
        if (newSeqs.length === beams) break;
      }
      if (finished.length >= k && newScores.length > 0) {
        const worstKept = finished.map((f) => f[0]).sort((x, y) => floatCompare(y, x))[k - 1]!;
        if (Math.fround(floatMax(newScores) / (step + 1)) < worstKept) break;
      }
      if (newSeqs.length === 0) break;
      seqs = newSeqs;
      scores = Float32Array.from(newScores);
    }
    if (finished.length < k) {
      seqs.forEach((q, i) => finished.push([Math.fround(scores[i]! / Math.max(1, q.length - 1)), q]));
    }
    const sorted = finished.map((f, i) => [f, i] as const)
      .sort((x, y) => floatCompare(y[0][0], x[0][0]) || x[1] - y[1]) // sortedByDescending: stable
      .map(([f]) => f);
    const out: Scored[] = [];
    const seen = new Set<string>();
    for (const [s, q] of sorted) {
      const txt = this.tokenizer.decode(q);
      if (!seen.has(txt)) { seen.add(txt); out.push([txt, s]); }
      if (out.length === k) break;
    }
    return out;
  }
}
