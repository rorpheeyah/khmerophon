/**
 * Khmerophon engine v2: the two ONNX graphs and the two ways to step the decoder (docs/ENGINE.md §2.4, §3; the KV
 * tensors in docs/model-io.md).
 *
 *   full prefix  the original export: every step feeds the whole prefix [rows, t] and the encoder output tiled to
 *                the rows. The tile is filled once per search (rows only ever grow inside one buffer), not per step.
 *   kv           the KV-cache export (decoder_model_merged): step 1 runs the no-cache branch from [PAD] and returns
 *                the cross-attention cache, kept for the whole input; later steps feed only the newest letter per
 *                row and the self-attention cache of the step before, its rows gathered by parent. When the rows
 *                are unchanged (always in greedy) the cache tensors are fed back as they came, no copy.
 *
 * The kind is read from the decoder's input names (K-10): `use_cache_branch` and `past_key_values.*` = kv,
 * `decoder_input_ids` = full prefix (also the fake model of engine/fake.ts, which has no input names).
 *
 * Our own code, written from the spec. The graphs are akkhara-mini by Ing Muyleang (Apache-2.0); the KV export is
 * ours (tools/model/kv.SHA256SUMS).
 */
import { ort } from '../engine/ort';
import { MAX_OUT, PAD } from './vocab';

/** A tensor as the engine sees it: ONNX Runtime's, or the fake model's plain object. */
export interface TensorLike {
  readonly dims: readonly number[];
  readonly data: unknown;
  dispose?(): void;
}

/** An inference session: ONNX Runtime's (wrapped by `ortSession`) or the fake model's. */
export interface SessionLike {
  /** absent on the fake model: then the decoder is a full-prefix one */
  readonly inputNames?: readonly string[];
  readonly outputNames: readonly string[];
  run(feeds: Record<string, TensorLike>, fetches?: readonly string[]): Promise<Record<string, TensorLike>>;
}

export function ortSession(s: ort.InferenceSession): SessionLike {
  return {
    inputNames: s.inputNames,
    outputNames: s.outputNames,
    run: (feeds, fetches) => (fetches ? s.run(feeds as unknown as ort.InferenceSession.FeedsType, [...fetches]) : s.run(feeds as unknown as ort.InferenceSession.FeedsType)) as
      Promise<Record<string, TensorLike>>,
  };
}

export type DecoderKind = 'full' | 'kv';

/** Engine counters (docs/ENGINE.md §4), read by the bench. Reset with clear(). */
export class Counters {
  /** batch size -> [decoder calls, total ms] (E-4) */
  readonly decoder = new Map<number, [number, number]>();
  encoderRuns = 0;
  encoderMs = 0;
  /** steps that came from a cached first step (no decoder call) */
  firstStepHits = 0;
  /** beam steps, and their time outside the decoder call (scores, selection, cache reorder) */
  beamSteps = 0;
  beamOutsideMs = 0;
  /** decoder steps of any search, and the typed-array bytes the engine allocated for them */
  steps = 0;
  stepBytes = 0;

  addDecoder(rows: number, ms: number): void {
    const e = this.decoder.get(rows);
    if (e) { e[0]++; e[1] += ms; } else this.decoder.set(rows, [1, ms]);
  }

  clear(): void {
    this.decoder.clear();
    this.encoderRuns = 0;
    this.encoderMs = 0;
    this.firstStepHits = 0;
    this.beamSteps = 0;
    this.beamOutsideMs = 0;
    this.steps = 0;
    this.stepBytes = 0;
  }
}

/**
 * The encoder side of one input, shared by every search on it (K-1): the token ids, the encoder output and, once
 * the first decoder step has run, that step's result (it starts from [PAD] at one row in every search, so it is
 * the same each time) and, on the KV path, the cross-attention cache.
 */
export interface Source {
  readonly ids: readonly number[];
  readonly hidden: TensorLike;
  first: { logits: Float32Array; self: TensorLike[] | null; cross: TensorLike[] | null } | null;
}

/** One decoder step: row i continues row parents[i] of the step before with token tokens[i]. */
export interface Stepper {
  /**
   * Logits of the newest position, `rows` x vocabulary, valid until the next call. The first call has one row,
   * no parents and the token PAD.
   */
  step(rows: number, parents: Int32Array | null, tokens: Int32Array): Promise<Float32Array>;
  /** Dispose what the search still holds. */
  end(): void;
}

const LAYER_KEY = /^past_key_values\.(\d+)\.decoder\.key$/;
/** Heads and size per head of the KV export's attention (docs/model-io.md): the shape of the empty first-step caches. */
const KV_HEADS = 6;
const KV_HEAD_SIZE = 64;

/** Typed arrays that grow on demand and are reused by later searches (one set per search running at a time). */
class Scratch {
  private readonly f32 = new Map<string, Float32Array>();
  private readonly i64 = new Map<string, BigInt64Array>();
  /** the counters of the search that holds this scratch */
  counters = new Counters();

  floats(name: string, n: number): Float32Array {
    let a = this.f32.get(name);
    if (!a || a.length < n) {
      a = new Float32Array(Math.max(n, (a?.length ?? 0) * 2));
      this.counters.stepBytes += a.byteLength;
      this.f32.set(name, a);
    }
    return a;
  }

  /** `fill` is written into the new part when the array grows (masks of ones). */
  longs(name: string, n: number, fill?: bigint): BigInt64Array {
    let a = this.i64.get(name);
    if (!a || a.length < n) {
      const old = a;
      a = new BigInt64Array(Math.max(n, (old?.length ?? 0) * 2));
      if (fill !== undefined) a.fill(fill);
      this.counters.stepBytes += a.byteLength;
      this.i64.set(name, a);
    }
    return a;
  }
}

function floatData(t: TensorLike): Float32Array {
  if (!(t.data instanceof Float32Array)) throw new Error('model output is not float32');
  return t.data;
}

const tensor = (type: 'float32' | 'int64' | 'bool', data: Float32Array | BigInt64Array | Uint8Array,
  dims: readonly number[]): TensorLike => new ort.Tensor(type, data as Float32Array, dims);

/** Both graphs of one loaded model, and how to step its decoder. */
export class Net {
  readonly kind: DecoderKind;
  /** KV: number of decoder layers (from the input names) */
  private readonly layers: number;
  private readonly pastSelf: string[] = [];
  private readonly pastCross: string[] = [];
  private readonly presentSelf: string[] = [];
  private readonly presentCross: string[] = [];
  private readonly spare: Scratch[] = [];
  private readonly noCache = tensor('bool', new Uint8Array([0]), [1]);
  private readonly useCache = tensor('bool', new Uint8Array([1]), [1]);

  constructor(readonly encoder: SessionLike, readonly decoder: SessionLike) {
    const names = decoder.inputNames ?? [];
    if (names.includes('use_cache_branch')) {
      this.kind = 'kv';
      this.layers = names.filter((n) => LAYER_KEY.test(n)).length;
      for (let l = 0; l < this.layers; l++) {
        for (const kv of ['key', 'value']) {
          this.pastSelf.push(`past_key_values.${l}.decoder.${kv}`);
          this.pastCross.push(`past_key_values.${l}.encoder.${kv}`);
          this.presentSelf.push(`present.${l}.decoder.${kv}`);
          this.presentCross.push(`present.${l}.encoder.${kv}`);
        }
      }
      const need = [...this.pastSelf, ...this.pastCross, 'input_ids', 'encoder_hidden_states', 'encoder_attention_mask'];
      const outs = ['logits', ...this.presentSelf, ...this.presentCross];
      if (this.layers === 0 || need.some((n) => !names.includes(n)) || outs.some((n) => !decoder.outputNames.includes(n))) {
        throw new Error('the KV decoder does not have the inputs and outputs of docs/model-io.md');
      }
    } else {
      if (decoder.inputNames && !decoder.inputNames.includes('decoder_input_ids')) {
        throw new Error('the decoder has neither decoder_input_ids nor use_cache_branch');
      }
      this.kind = 'full';
      this.layers = 0;
    }
  }

  /** E-1, E-2: the encoder on one input (mask all ones); its first output, by position. */
  async encode(ids: readonly number[], counters: Counters): Promise<TensorLike> {
    const n = ids.length;
    const t0 = performance.now();
    const feeds = {
      input_ids: tensor('int64', BigInt64Array.from(ids, (x) => BigInt(x)), [1, n]),
      attention_mask: tensor('int64', new BigInt64Array(n).fill(1n), [1, n]),
    };
    const name = this.encoder.outputNames[0]!;
    const out = await this.encoder.run(feeds, [name]);
    counters.encoderRuns++;
    counters.encoderMs += performance.now() - t0;
    return out[name]!;
  }

  private takeScratch(counters: Counters): Scratch {
    const s = this.spare.pop() ?? new Scratch();
    s.counters = counters;
    return s;
  }

  /** A stepper for one search on `src` with at most `maxRows` rows per step. */
  stepper(src: Source, maxRows: number, counters: Counters): Stepper {
    const scratch = this.takeScratch(counters);
    const give = (): void => { this.spare.push(scratch); };
    return this.kind === 'kv'
      ? new KvStepper(this, src, maxRows, counters, scratch, give)
      : new FullStepper(this, src, maxRows, counters, scratch, give);
  }

  /** @internal names and flags for KvStepper */
  get kvNames(): { pastSelf: string[]; pastCross: string[]; presentSelf: string[]; presentCross: string[] } {
    return { pastSelf: this.pastSelf, pastCross: this.pastCross, presentSelf: this.presentSelf, presentCross: this.presentCross };
  }

  get cacheFlags(): { off: TensorLike; on: TensorLike } {
    return { off: this.noCache, on: this.useCache };
  }

  /**
   * Full prefix, diagnostics: logits of the next token after each prefix (all the same length), in ONE decoder
   * call with every prefix as a row, like a beam step (N-5).
   */
  async prefixLogits(src: Source, prefixes: readonly (readonly number[])[], counters: Counters): Promise<Float32Array[]> {
    const rows = prefixes.length;
    const t = prefixes[0]?.length ?? 0;
    if (rows === 0) return [];
    if (prefixes.some((p) => p.length !== t) || t === 0) throw new Error('logProbsAfter: prefixes must be non-empty and of one length');
    const [, n, d] = src.hidden.dims as [number, number, number];
    const hidden = floatData(src.hidden);
    const tile = new Float32Array(rows * n * d);
    for (let r = 0; r < rows; r++) tile.set(hidden.subarray(0, n * d), r * n * d);
    const ids = new BigInt64Array(rows * t);
    prefixes.forEach((p, r) => p.forEach((x, j) => { ids[r * t + j] = BigInt(x); }));
    const feeds = {
      decoder_input_ids: tensor('int64', ids, [rows, t]),
      encoder_hidden_states: tensor('float32', tile, [rows, n, d]),
      attention_mask: tensor('int64', new BigInt64Array(rows * n).fill(1n), [rows, n]),
    };
    const t0 = performance.now();
    const name = this.decoder.outputNames[0]!;
    const out = (await this.decoder.run(feeds, [name]))[name]!;
    counters.addDecoder(rows, performance.now() - t0);
    const v = out.dims[2]!;
    const data = floatData(out);
    return Array.from({ length: rows }, (_, r) => data.slice((r * t + t - 1) * v, (r * t + t) * v));
  }
}

/** Shared by both steppers: the first step is the same in every search on one input, so it runs once (K-1). */
abstract class BaseStepper implements Stepper {
  protected rows = 0;
  private done = false;

  constructor(protected readonly net: Net, protected readonly src: Source, protected readonly maxRows: number,
              protected readonly counters: Counters, protected readonly scratch: Scratch, private readonly give: () => void) {}

  abstract step(rows: number, parents: Int32Array | null, tokens: Int32Array): Promise<Float32Array>;

  protected abstract release(): void;

  end(): void {
    if (this.done) return;
    this.done = true;
    this.release();
    this.give();
  }

  protected async timed<T>(rows: number, run: () => Promise<T>): Promise<T> {
    const t0 = performance.now();
    const out = await run();
    this.counters.addDecoder(rows, performance.now() - t0);
    this.counters.steps++;
    return out;
  }
}

class FullStepper extends BaseStepper {
  private t = 0;
  private flip = false;
  private tiled = 0;

  async step(rows: number, parents: Int32Array | null, tokens: Int32Array): Promise<Float32Array> {
    const s = this.scratch;
    const t1 = this.t + 1;
    if (t1 > MAX_OUT) throw new Error('decoder prefix longer than MAX_OUT');
    const cur = s.longs(this.flip ? 'ids-b' : 'ids-a', this.maxRows * MAX_OUT);
    const next = s.longs(this.flip ? 'ids-a' : 'ids-b', this.maxRows * MAX_OUT);
    if (parents === null) next[0] = BigInt(PAD);
    else {
      for (let i = 0; i < rows; i++) {
        const p = parents[i]!;
        next.set(cur.subarray(p * this.t, p * this.t + this.t), i * t1);
        next[i * t1 + this.t] = BigInt(tokens[i]!);
      }
    }
    this.flip = !this.flip;
    this.t = t1;
    this.rows = rows;
    if (parents === null && this.src.first) { // step 1 of a later search on this input
      this.counters.firstStepHits++;
      return this.src.first.logits;
    }
    const [, n, d] = this.src.hidden.dims as [number, number, number];
    let hidden = this.src.hidden;
    if (rows > 1) { // K-5: the encoder output tiled once per search; rows only grow in it
      const tile = s.floats('tile', this.maxRows * n * d);
      if (this.tiled === 0) {
        tile.set(floatData(this.src.hidden).subarray(0, n * d), 0);
        this.tiled = 1;
      }
      for (; this.tiled < rows; this.tiled++) tile.copyWithin(this.tiled * n * d, 0, n * d);
      hidden = tensor('float32', tile.subarray(0, rows * n * d), [rows, n, d]);
    }
    const mask = s.longs('mask', this.maxRows * n, 1n);
    const feeds = {
      decoder_input_ids: tensor('int64', next.subarray(0, rows * t1), [rows, t1]),
      encoder_hidden_states: hidden,
      attention_mask: tensor('int64', mask.subarray(0, rows * n), [rows, n]),
    };
    const name = this.net.decoder.outputNames[0]!;
    const out = (await this.timed(rows, () => this.net.decoder.run(feeds, [name])))[name]!;
    const v = out.dims[2]!;
    const data = floatData(out);
    const logits = s.floats('logits', this.maxRows * v).subarray(0, rows * v);
    for (let r = 0; r < rows; r++) logits.set(data.subarray((r * t1 + t1 - 1) * v, (r * t1 + t1) * v), r * v);
    out.dispose?.();
    if (parents === null) {
      this.src.first = { logits: logits.slice(), self: null, cross: null };
      this.counters.stepBytes += logits.byteLength;
    }
    return logits;
  }

  protected release(): void { /* nothing held outside the scratch */ }
}

class KvStepper extends BaseStepper {
  /** self-attention cache of the last step: present.{l}.decoder.{key,value} */
  private self: TensorLike[] | null = null;
  private logitsOut: TensorLike | null = null;
  private readonly emptyHidden = new Float32Array(0);

  async step(rows: number, parents: Int32Array | null, tokens: Int32Array): Promise<Float32Array> {
    const names = this.net.kvNames;
    const flags = this.net.cacheFlags;
    const s = this.scratch;
    const [, n, d] = this.src.hidden.dims as [number, number, number];
    if (parents === null) {
      this.rows = 1;
      const first = this.src.first;
      if (first?.self && first.cross) {
        this.counters.firstStepHits++;
        this.self = first.self;
        return first.logits;
      }
      const empty = tensor('float32', new Float32Array(0), [1, KV_HEADS, 0, KV_HEAD_SIZE]);
      const feeds: Record<string, TensorLike> = {
        input_ids: tensor('int64', BigInt64Array.of(BigInt(PAD)), [1, 1]),
        encoder_hidden_states: this.src.hidden,
        encoder_attention_mask: tensor('int64', s.longs('mask', this.maxRows * n, 1n).subarray(0, n), [1, n]),
        use_cache_branch: flags.off,
      };
      for (const name of [...names.pastSelf, ...names.pastCross]) feeds[name] = empty;
      const out = await this.timed(1, () => this.net.decoder.run(feeds, ['logits', ...names.presentSelf, ...names.presentCross]));
      const logits = floatData(out['logits']!).slice();
      this.counters.stepBytes += logits.byteLength;
      out['logits']!.dispose?.();
      this.self = names.presentSelf.map((x) => out[x]!);
      this.src.first = { logits, self: this.self, cross: names.presentCross.map((x) => out[x]!) };
      return logits;
    }
    // K-3: rows follow their parents; fed as they came when nothing moved
    const prev = this.self!;
    let moved = rows !== this.rows;
    for (let i = 0; !moved && i < rows; i++) moved = parents[i] !== i;
    let past = prev;
    if (moved) {
      past = prev.map((tns, j) => {
        const [b, h, p, k] = tns.dims as [number, number, number, number];
        const row = h * p * k;
        const from = floatData(tns);
        const to = s.floats(`past-${j}`, this.maxRows * row);
        for (let i = 0; i < rows; i++) {
          const q = parents[i]!;
          if (q >= b) throw new Error('beam parent out of range');
          to.set(from.subarray(q * row, (q + 1) * row), i * row);
        }
        return tensor('float32', to.subarray(0, rows * row), [rows, h, p, k]);
      });
    }
    const ids = s.longs('step-ids', this.maxRows);
    for (let i = 0; i < rows; i++) ids[i] = BigInt(tokens[i]!);
    const feeds: Record<string, TensorLike> = {
      input_ids: tensor('int64', ids.subarray(0, rows), [rows, 1]),
      encoder_hidden_states: tensor('float32', this.emptyHidden, [rows, 0, d]),
      encoder_attention_mask: tensor('int64', s.longs('mask', this.maxRows * n, 1n).subarray(0, rows * n), [rows, n]),
      use_cache_branch: flags.on,
    };
    names.pastSelf.forEach((name, j) => { feeds[name] = past[j]!; });
    names.pastCross.forEach((name, j) => { feeds[name] = this.src.first!.cross![j]!; });
    const out = await this.timed(rows, () => this.net.decoder.run(feeds, ['logits', ...names.presentSelf]));
    this.dropSelf(prev);
    this.logitsOut?.dispose?.();
    this.logitsOut = out['logits']!;
    this.self = names.presentSelf.map((x) => out[x]!);
    this.rows = rows;
    return floatData(this.logitsOut);
  }

  /** Dispose a self cache unless it is the cached first step's (kept with the input). */
  private dropSelf(t: TensorLike[] | null): void {
    if (!t || t === this.src.first?.self) return;
    for (const x of t) x.dispose?.();
  }

  protected release(): void {
    this.dropSelf(this.self);
    this.self = null;
    this.logitsOut?.dispose?.();
    this.logitsOut = null;
  }
}
