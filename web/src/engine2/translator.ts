/**
 * Khmerophon engine v2: one loaded model at the level of single inputs (docs/ENGINE.md §1.3 ops encode, greedy,
 * topK, logProbsAfter; §2.6, §2.7, K-9). No chunking and no abbreviations here: that is engine.ts.
 *
 * The encoder side of an input (encoder output, first decoder step, KV cross-attention cache) can be kept in a
 * SourceCache owned by the caller (handed over as a SourceStore), so #1 and top-5 of one chunk text run the encoder
 * once (K-1). The cache holds data derived from typed text: its owner empties it on every commit (S-6).
 *
 * Our own code, written from the spec. The model is akkhara-mini by Ing Muyleang (Apache-2.0).
 */
import { ORT_VERSION } from '../engine/ort';
import { Counters, type DecoderKind, type Net, type Source } from './net';
import { logSoftmax } from './numerics';
import { beamSearch, greedySearch, type Cancelled, type Scored, type SearchContext } from './search';
import { isBlank } from './text';
import { PAD, type Vocab } from './vocab';

/** F-6: where the load time went (the panel and docs/BENCHMARKS.md read it). */
export interface LoadTimes {
  fetchMs: number;
  encoderSessionMs: number;
  decoderSessionMs: number;
  parseMs: number;
  totalMs: number;
  /** model file bytes */
  bytes: number;
  /** bytes fetched incl. ONNX Runtime's .wasm, when it came with the model (F-4) */
  downloadBytes?: number;
  /** size + SHA-256 check of every model file against the pins of this build (S-1, S-4) */
  verifyMs?: number;
}

/** Recently used inputs' encoder sides; a small LRU. */
export class SourceCache {
  private readonly map = new Map<string, Source>();

  constructor(private readonly capacity = 4) {}

  get size(): number {
    return this.map.size;
  }

  take(text: string): Source | undefined {
    const s = this.map.get(text);
    if (s) { this.map.delete(text); this.map.set(text, s); }
    return s;
  }

  put(text: string, src: Source): void {
    this.map.set(text, src);
    if (this.map.size > this.capacity) this.map.delete(this.map.keys().next().value!);
  }

  /** Drop every entry (no dispose: a search that is still running may hold one). */
  clear(): void {
    this.map.clear();
  }
}

/**
 * Where a search may keep the encoder side of its input: in `cache`, but only while `keep()` says so. The engine
 * makes `keep` once per typed text (quick / candidates), so nothing computed for a text that was committed or
 * hidden meanwhile is put back (S-6).
 */
export interface SourceStore {
  readonly cache: SourceCache;
  keep(): boolean;
}

export class Translator {
  loadTimes: LoadTimes | null = null;
  readonly ortVersion: string = ORT_VERSION;

  constructor(readonly net: Net, readonly vocab: Vocab, readonly abbreviations: ReadonlyMap<string, string>,
              readonly counters: Counters = new Counters()) {}

  /** K-10: 'full' (original model, fake model) or 'kv' (KV-cache export). */
  get kind(): DecoderKind {
    return this.net.kind;
  }

  /** E-4: batch size -> [decoder calls, total ms] since the last clear(). */
  get decoderStats(): Map<number, [number, number]> {
    return this.counters.decoder;
  }

  /** The same sessions with counters of its own (an eval or bench apart from typing). */
  fork(): Translator {
    const t = new Translator(this.net, this.vocab, this.abbreviations, new Counters());
    t.loadTimes = this.loadTimes;
    return t;
  }

  encode(text: string): number[] {
    return this.vocab.encode(text);
  }

  private async source(text: string, store?: SourceStore): Promise<Source> {
    const hit = store?.cache.take(text);
    if (hit) return hit;
    const ids = this.vocab.encode(text);
    const src: Source = { ids, hidden: await this.net.encode(ids, this.counters), first: null };
    if (store?.keep()) store.cache.put(text, src);
    return src;
  }

  private context(src: Source): SearchContext {
    return { src, vocabSize: this.vocab.size, counters: this.counters,
      stepper: (maxRows) => this.net.stepper(src, maxRows, this.counters) };
  }

  /** §2.6 with the cancel flag: blank text -> '' without a model call (G-1). */
  async greedyRun(text: string, cancelled?: Cancelled, cache?: SourceStore): Promise<{ text: string; cancelled: boolean }> {
    if (isBlank(text)) return { text: '', cancelled: false };
    const r = await greedySearch(this.context(await this.source(text, cache)), cancelled);
    return { text: this.vocab.decode(r.ids), cancelled: r.cancelled };
  }

  /** §2.6: #1 by greedy decoding (what is decoded so far when cancelled; the caller drops it). */
  async greedy(text: string, cancelled?: Cancelled, cache?: SourceStore): Promise<string> {
    return (await this.greedyRun(text, cancelled, cache)).text;
  }

  /** §2.7: up to k texts with their scores, best first; [] for blank text or when cancelled (B-1, B-7, B-10). */
  async topK(text: string, k = 5, beams = 5, cancelled?: Cancelled, cache?: SourceStore): Promise<Scored[]> {
    if (isBlank(text)) return [];
    const found = await beamSearch(this.context(await this.source(text, cache)), k, beams, cancelled);
    if (!found) return [];
    const out: Scored[] = [];
    const seen = new Set<string>();
    for (const f of found) {
      if (out.length === k) break;
      const s = this.vocab.decode(f.ids);
      if (seen.has(s)) continue; // B-10: the first of equal texts (they differ only in PAD / UNK)
      seen.add(s);
      out.push([s, f.score]);
    }
    return out;
  }

  /**
   * Diagnostics (§1.3): log-probabilities of the next token after each prefix (PAD first, all the same length).
   * Full prefix: one decoder call with every prefix as a row. KV: the prefixes stepped through the cache (K-9).
   */
  async logProbsAfter(text: string, prefixes: readonly (readonly number[])[]): Promise<Float32Array[]> {
    const src = await this.source(text);
    const v = this.vocab.size;
    let rows: Float32Array[];
    if (this.net.kind === 'full') rows = await this.net.prefixLogits(src, prefixes, this.counters);
    else rows = await this.kvPrefixLogits(src, prefixes);
    return rows.map((x) => {
      if (x.length !== v) throw new Error('logits are not one row of the vocabulary');
      const lp = new Float32Array(v);
      logSoftmax(x, 0, v, lp, 0);
      return lp;
    });
  }

  private async kvPrefixLogits(src: Source, prefixes: readonly (readonly number[])[]): Promise<Float32Array[]> {
    const n = prefixes.length;
    const len = prefixes[0]?.length ?? 0;
    if (n === 0) return [];
    if (len === 0 || prefixes.some((p) => p.length !== len || p[0] !== PAD)) {
      throw new Error('logProbsAfter: prefixes must start with PAD and be of one length');
    }
    const v = this.vocab.size;
    const step = this.net.stepper(src, n, this.counters);
    try {
      let logits = await step.step(1, null, Int32Array.of(PAD));
      if (len === 1) return Array.from({ length: n }, () => logits.slice(0, v));
      const tokens = new Int32Array(n);
      const fromFirst = new Int32Array(n); // every row grows from the one first row
      const same = Int32Array.from({ length: n }, (_, i) => i);
      for (let j = 1; j < len; j++) {
        for (let r = 0; r < n; r++) tokens[r] = prefixes[r]![j]!;
        logits = await step.step(n, j === 1 ? fromFirst : same, tokens);
      }
      return Array.from({ length: n }, (_, r) => logits.slice(r * v, (r + 1) * v));
    } finally {
      step.end();
    }
  }
}
