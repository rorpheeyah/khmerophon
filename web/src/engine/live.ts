/**
 * Live typing on top of MiniModel: LiveEngine.kt ported line by line (cross-check: tools/model/live_engine.py).
 *
 *  - long text is cut into chunks of `chunkWords` words (app: 6; the model was trained on 2-12-word pieces)
 *  - finished chunks are cached (top-k per chunk), so each keystroke only recomputes the LAST chunk
 *  - quick(): greedy #1 for the last chunk (or its cached best); candidates(): top-k for the last chunk
 *  - known abbreviations never reach the model (withAbbreviations)
 */
import { isBlank, lowercase, trimEndChars, words } from './kt';
import type { Cancelled, MiniModel, Scored } from './model';
import { DEFAULT_SETTINGS, type EngineSettings } from './settings';

const TRAIL = '.,!?។៕';
const CACHE_MAX = 500; // LinkedHashMap.removeEldestEntry: size > 500

/** c.code < 128 && c.isLetter()  ->  ASCII A-Z / a-z. */
function isLatin(c: string | undefined): boolean {
  return c !== undefined && /^[A-Za-z]$/.test(c);
}

/** No space between Khmer pieces; one space next to a Latin word (training target rule). */
export function join(left: string, right: string): string {
  if (left.length === 0) return right;
  if (right.length === 0) return left;
  if (isLatin(left[left.length - 1]) || isLatin(right[0])) return `${left} ${right}`;
  return left + right;
}

/** 'theanakear aba': do not repeat ធនាគារ already written (>= 3 letters). UTF-16 indices, like Kotlin. */
export function dropOverlap(out: string, full: string): string {
  for (let n = full.length - 1; n >= 3; n--) if (out.endsWith(full.substring(0, n))) return full.substring(n);
  return full;
}

/**
 * Top-k for text with known abbreviations, which are NOT sent to the model (alone, the model turned
 * "mptc" into a wrong ministry): #1 = other words from the model + abbreviation as typed, #2 = the
 * same with the full Khmer name, then other candidates of the last plain piece. null when the text has
 * no known abbreviation.
 */
export async function withAbbreviations(text: string, table: ReadonlyMap<string, string>, k: number,
                                        topFn: (s: string) => Promise<string[]>): Promise<string[] | null> {
  if (table.size === 0) return null;
  const segs: [boolean, string][] = []; // (isAbbreviation, text)
  const cur: string[] = [];
  for (const w of words(text)) {
    const core = trimEndChars(w, TRAIL);
    if (core.length > 0 && table.has(lowercase(core))) {
      if (cur.length > 0) { segs.push([false, cur.join(' ')]); cur.length = 0; }
      segs.push([true, w]);
    } else cur.push(w);
  }
  if (cur.length > 0) segs.push([false, cur.join(' ')]);
  if (!segs.some(([abbr]) => abbr)) return null;
  const results: string[][] = [];
  for (const [abbr, v] of segs) results.push(abbr ? [] : await topFn(v)); // in order, like segs.map
  let last: number | null = null;
  segs.forEach(([abbr], i) => { if (!abbr) last = i; });

  const build = (alt: number, full: boolean): string => {
    let out = '';
    segs.forEach(([abbr, v], i) => {
      let piece: string;
      if (abbr) {
        const core = trimEndChars(v, TRAIL);
        piece = full ? dropOverlap(out, table.get(lowercase(core))! + v.substring(core.length)) : v;
      } else {
        const r = results[i]!;
        const j = i === last ? alt : 0;
        piece = j < r.length ? r[j]! : r.length > 0 ? r[0]! : v; // getOrNull(j) ?: firstOrNull() ?: v
      }
      out = join(out, piece);
    });
    return out;
  };

  const cands = [build(0, false), build(0, true)];
  if (last !== null) {
    for (let j = 1; j < results[last]!.length; j++) {
      const c = build(j, false);
      if (!cands.includes(c)) cands.push(c);
      if (cands.length >= k) break;
    }
  }
  return cands.slice(0, k);
}

/** One engine per typing session; the chunk cache is shared across keystrokes. */
export class LiveEngine {
  readonly model: MiniModel;
  readonly settings: Readonly<EngineSettings>;
  // LinkedHashMap(256, 0.75f, accessOrder = true), eldest removed at size > 500. A JS Map keeps
  // insertion order, so an access = delete + set.
  private readonly cache = new Map<string, Scored[]>();

  constructor(model: MiniModel, settings: Partial<EngineSettings> = {}) {
    const s = { ...DEFAULT_SETTINGS, ...settings };
    if (s.chunkWords < 1 || s.beams < 1 || s.k < 1) throw new Error('chunkWords, beams and k must be >= 1');
    this.model = model;
    this.settings = Object.freeze(s);
  }

  private cacheGet(key: string): Scored[] | undefined {
    const r = this.cache.get(key);
    if (r !== undefined) { this.cache.delete(key); this.cache.set(key, r); }
    return r;
  }

  private cachePut(key: string, value: Scored[]): void {
    this.cache.delete(key);
    this.cache.set(key, value);
    if (this.cache.size > CACHE_MAX) this.cache.delete(this.cache.keys().next().value!);
  }

  /** Cached chunks (for the experiment panel). */
  get cacheSize(): number {
    return this.cache.size;
  }

  chunks(text: string): string[] {
    const ws = words(text);
    const n = this.settings.chunkWords;
    const out: string[] = [];
    for (let i = 0; i < ws.length; i += n) out.push(ws.slice(i, i + n).join(' '));
    return out;
  }

  /** Top-k of one chunk (cached). A cancelled (empty) result is NOT cached. */
  private async top(chunk: string, cancelled?: Cancelled): Promise<Scored[]> {
    const known = this.cacheGet(chunk);
    if (known !== undefined) return known;
    let r: Scored[];
    if (this.settings.greedyOnly) {
      // experiment setting (not in the app): no beam search anywhere, one greedy candidate per chunk
      const g = await this.model.greedy(chunk, cancelled);
      r = isBlank(chunk) || (cancelled !== undefined && (await cancelled())) ? [] : [[g, Number.NaN]];
    } else {
      r = await this.model.topK(chunk, this.settings.k, this.settings.beams, cancelled);
    }
    if (r.length > 0) this.cachePut(chunk, r);
    return r;
  }

  private async prefixOf(cs: readonly string[]): Promise<string> {
    let acc = '';
    for (const c of cs.slice(0, -1)) {
      const t = await this.top(c);
      acc = join(acc, t.length > 0 ? t[0]![0] : '');
    }
    return acc;
  }

  /** #1 only, greedy for the last chunk (uses the cached top-k if it is already known). */
  async quick(text: string, cancelled?: Cancelled): Promise<string> {
    const r = await withAbbreviations(text, this.model.abbreviations, 1,
      async (s) => [await this.quickPlain(s, cancelled)]);
    if (r !== null) return r.length > 0 ? r[0]! : '';
    return this.quickPlain(text, cancelled);
  }

  private async quickPlain(text: string, cancelled?: Cancelled): Promise<string> {
    const cs = this.chunks(text);
    if (cs.length === 0) return '';
    const last = cs[cs.length - 1]!;
    const known = this.cacheGet(last);
    const lastKhmer = known !== undefined && known.length > 0 ? known[0]![0] : await this.model.greedy(last, cancelled);
    return join(await this.prefixOf(cs), lastKhmer); // Kotlin order: greedy first, then prefixOf
  }

  /** Top-k whole-text candidates: best finished chunks + each candidate of the last chunk. */
  async candidates(text: string, cancelled?: Cancelled): Promise<string[]> {
    const r = await withAbbreviations(text, this.model.abbreviations, this.settings.k,
      (s) => this.candidatesPlain(s, cancelled));
    if (r !== null) return r;
    return this.candidatesPlain(text, cancelled);
  }

  private async candidatesPlain(text: string, cancelled?: Cancelled): Promise<string[]> {
    const cs = this.chunks(text);
    if (cs.length === 0) return [];
    const prefix = await this.prefixOf(cs);
    return (await this.top(cs[cs.length - 1]!, cancelled)).map(([t]) => join(prefix, t));
  }
}
