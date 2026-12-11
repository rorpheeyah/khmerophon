/**
 * Khmerophon engine v2: a typed text -> #1 and top-k (docs/ENGINE.md §1.4, §2.8 to §2.11).
 *
 *   words -> pieces (abbreviations apart, A-4) -> chunks of `chunkWords` words (C-1) -> the model per chunk
 *
 * Chunk cache (C-4): chunk text -> its top-k, least recently used dropped above 500, never an empty result. With it
 * a small cache of encoder sides (translator.ts SourceCache), so #1 and top-5 of the chunk being typed encode once.
 * Both hold data derived from typed text, only in memory: clear() empties both (every commit, new settings) and
 * forget() too (the page was hidden; S-6, owner decision E-4). Every quick() / candidates() takes one keep-check at
 * its start and every store goes through it, so work that was running when the caches were emptied finishes but
 * stores nothing; after forget() nothing is stored until the next typed text (resume()), also not a top-5 that a
 * timer starts while the page is hidden.
 *
 * The owner's word lists (§2.16) rewrite or reorder a chunk's list before it is cached (ranked()), and the #1 of a
 * chunk that is not cached (fastBest()); with them off (or empty) the engine answers exactly as without them.
 *
 * Our own code, written from the spec. The model is akkhara-mini by Ing Muyleang (Apache-2.0).
 */
import { DEFAULT_SETTINGS, type EngineSettings } from '../engine/settings';
import { applyEnglish, applyPreferred, englishFirst, ENGLISH_MODES, NO_LISTS, type WordLists } from './lists';
import type { Cancelled, Scored } from './search';
import { join, lower, words } from './text';
import { SourceCache, type SourceStore, type Translator } from './translator';

/** C-4: chunks kept between keys. */
export const CHUNK_CACHE_SIZE = 500;
/** Encoder sides kept (the chunk being typed, and a few before it). */
export const SOURCE_CACHE_SIZE = 4;
/** A-3: marks that may trail an abbreviation (kept with it). */
const TRAILING = new Set(['.', ',', '!', '?', '។', '៕']);

type Piece =
  | { kind: 'plain'; text: string }
  | { kind: 'abbr'; word: string; name: string; marks: string };

/** ST-3: missing fields (or undefined ones) take the default, not the value in use before. */
export function fullSettings(s: Partial<EngineSettings> = {}): EngineSettings {
  const d = DEFAULT_SETTINGS;
  return {
    beams: s.beams ?? d.beams,
    k: s.k ?? d.k,
    chunkWords: s.chunkWords ?? d.chunkWords,
    greedyOnly: s.greedyOnly ?? d.greedyOnly,
    top5DelayMs: s.top5DelayMs ?? d.top5DelayMs,
    englishWords: s.englishWords ?? d.englishWords,
    preferred: s.preferred ?? d.preferred,
  };
}

export class Engine {
  readonly settings: EngineSettings;
  private readonly chunks = new Map<string, Scored[]>();
  private readonly sources = new SourceCache(SOURCE_CACHE_SIZE);
  /** counts clear() calls: a keep-check made before one is no longer valid */
  private epoch = 0;
  /** forget() was called and no new text was typed since: nothing is stored */
  private hidden = false;

  constructor(readonly model: Translator, settings: Partial<EngineSettings> = {}, readonly lists: WordLists = NO_LISTS) {
    this.settings = fullSettings(settings);
    const { beams, k, chunkWords, englishWords } = this.settings;
    if (!(beams >= 1) || !(k >= 1) || !(chunkWords >= 1)) throw new Error('engine settings: beams, k and chunkWords must be at least 1'); // ST-1
    if (!ENGLISH_MODES.includes(englishWords)) throw new Error('engine settings: englishWords must be first, extra or off'); // WL-5
  }

  /** Chunks held in the cache (0 after a commit). */
  get cacheSize(): number {
    return this.chunks.size;
  }

  /** Encoder sides held (0 after a commit). */
  get sourceCount(): number {
    return this.sources.size;
  }

  /** Forget every typed text this engine holds (S-6): a commit or new settings. */
  clear(): void {
    this.chunks.clear();
    this.sources.clear();
    this.epoch++;
  }

  /** The page was hidden: clear(), and store nothing until resume() (S-6, E-4). */
  forget(): void {
    this.clear();
    this.hidden = true;
  }

  /** Text is typed again (the page is in use): results may be stored again. */
  resume(): void {
    this.hidden = false;
  }

  /**
   * One check per typed text: false once clear() or forget() came after it was made, and while the page is hidden
   * (forget() without a resume() since; read when a result would be stored).
   */
  private keepCheck(): SourceStore {
    const at = this.epoch;
    return { cache: this.sources, keep: () => at === this.epoch && !this.hidden };
  }

  /** L-1: the #1 for `text`, as fast as possible (greedy for the chunk being typed unless it is cached). */
  async quick(text: string, cancelled?: Cancelled): Promise<string> {
    const store = this.keepCheck();
    const pieces = this.pieces(words(text));
    if (!pieces) return this.fastBest(text, store, cancelled);
    // A-6 candidate 1 with every plain piece's fast #1 (L-1)
    const parts: string[] = [];
    for (const p of pieces) parts.push(p.kind === 'plain' ? await this.fastBest(p.text, store, cancelled) : p.word);
    return parts.reduce(join, '');
  }

  /** L-2: up to k candidates for `text`, best first. */
  async candidates(text: string, cancelled?: Cancelled): Promise<string[]> {
    const store = this.keepCheck();
    const pieces = this.pieces(words(text));
    return pieces ? this.withAbbreviations(pieces, store, cancelled) : this.rankedTexts(text, store, cancelled);
  }

  /** C-1, C-2: words in groups of `chunkWords`, each joined by one space. */
  private chunksOf(text: string): string[] {
    const ws = words(text);
    const out: string[] = [];
    for (let i = 0; i < ws.length; i += this.settings.chunkWords) out.push(ws.slice(i, i + this.settings.chunkWords).join(' '));
    return out;
  }

  /** C-4: a cached chunk, counted as a use. */
  private cached(chunk: string): Scored[] | undefined {
    const hit = this.chunks.get(chunk);
    if (hit) { this.chunks.delete(chunk); this.chunks.set(chunk, hit); }
    return hit;
  }

  /**
   * C-3 to C-5: a chunk's top-k (from the cache, else the model; stored unless empty or `store` says no). The word
   * lists act on the model's list before it is stored (WL-9): preferred readings first, then English words.
   */
  private async ranked(chunk: string, store: SourceStore, cancelled?: Cancelled): Promise<Scored[]> {
    const hit = this.cached(chunk);
    if (hit) return hit;
    const { k, beams, greedyOnly } = this.settings;
    let list: Scored[];
    if (greedyOnly) {
      const g = await this.model.greedyRun(chunk, cancelled, store);
      list = g.cancelled ? [] : [[g.text, Number.NaN]];
    } else {
      list = await this.model.topK(chunk, k, beams, cancelled, store);
    }
    if (this.settings.preferred) list = applyPreferred(chunk, list, this.lists);
    list = applyEnglish(chunk, list, this.lists, this.settings.englishWords, greedyOnly ? 1 : k); // §1.4: greedy = one result
    if (list.length > 0 && store.keep()) {
      this.chunks.set(chunk, list);
      if (this.chunks.size > CHUNK_CACHE_SIZE) this.chunks.delete(this.chunks.keys().next().value!);
    }
    return list;
  }

  /** #1s of the finished chunks, joined (O-4: never cancelled, they serve the next keys too). */
  private async finishedPrefix(chunks: readonly string[], store: SourceStore): Promise<string> {
    let out = '';
    for (const c of chunks) out = join(out, (await this.ranked(c, store))[0]?.[0] ?? '');
    return out;
  }

  /** C-3: the finished chunks and the chunk being typed; null when the text has no words. */
  private layout(text: string): { finished: string[]; typing: string } | null {
    const finished = this.chunksOf(text);
    const typing = finished.pop();
    return typing === undefined ? null : { finished, typing };
  }

  /**
   * L-1 for a text without abbreviations. The chunk being typed is looked at first (that sets the cache's use
   * order): its cached beam #1, or greedy.
   */
  private async fastBest(text: string, store: SourceStore, cancelled?: Cancelled): Promise<string> {
    const l = this.layout(text);
    if (!l) return '';
    const known = this.cached(l.typing);
    const head = known ? known[0]![0]
      : englishFirst(l.typing, await this.model.greedy(l.typing, cancelled, store), this.lists, this.settings.englishWords);
    return join(await this.finishedPrefix(l.finished, store), head);
  }

  /** L-2 for a text without abbreviations: only the chunk being typed varies, finished chunks show their #1 (L-3). */
  private async rankedTexts(text: string, store: SourceStore, cancelled?: Cancelled): Promise<string[]> {
    const l = this.layout(text);
    if (!l) return [];
    const prefix = await this.finishedPrefix(l.finished, store);
    const tail = await this.ranked(l.typing, store, cancelled);
    return tail.map((scored) => join(prefix, scored[0]));
  }

  /** A-3: the word as an abbreviation (trailing marks removed, lower case), or null. */
  private abbreviation(word: string): { name: string; marks: string } | null {
    const table = this.model.abbreviations;
    if (table.size === 0) return null;
    let end = word.length;
    while (end > 0 && TRAILING.has(word[end - 1]!)) end--;
    if (end === 0) return null;
    const name = table.get(lower(word.slice(0, end)));
    return name === undefined ? null : { name, marks: word.slice(end) };
  }

  /** A-4: plain pieces and abbreviations in order; null when no word is an abbreviation (A-2). */
  private pieces(ws: readonly string[]): Piece[] | null {
    const out: Piece[] = [];
    let plain: string[] = [];
    let any = false;
    for (const w of ws) {
      const a = this.abbreviation(w);
      if (!a) { plain.push(w); continue; }
      any = true;
      if (plain.length) out.push({ kind: 'plain', text: plain.join(' ') });
      plain = [];
      out.push({ kind: 'abbr', word: w, name: a.name, marks: a.marks });
    }
    if (!any) return null;
    if (plain.length) out.push({ kind: 'plain', text: plain.join(' ') });
    return out;
  }

  /**
   * A-6: [every piece's #1 with abbreviations as typed, the same with their Khmer names, then the other candidates
   * of the last plain piece with abbreviations as typed]; no duplicates after the first two; at most k.
   */
  private async withAbbreviations(pieces: readonly Piece[], store: SourceStore, cancelled?: Cancelled): Promise<string[]> {
    const k = this.settings.k;
    // every plain piece's candidates (L-2), in order; abbreviations have none
    const options: string[][] = [];
    for (const p of pieces) options.push(p.kind === 'plain' ? await this.rankedTexts(p.text, store, cancelled) : []);
    // each piece as candidate 1 shows it: a plain piece's #1 (A-8: its Latin when it has none), a word as typed
    const asTyped = pieces.map((p, i) => (p.kind === 'plain' ? options[i]![0] ?? p.text : p.word));
    const withNames = pieces.reduce((acc, p, i) => (p.kind === 'abbr' ? withName(acc, p.name + p.marks) : join(acc, asTyped[i]!)), '');
    const shown = [asTyped.reduce(join, ''), withNames];
    const lastPlain = pieces.map((p) => p.kind).lastIndexOf('plain');
    if (lastPlain < 0) return shown.slice(0, k); // L-2: up to k, also with k = 1
    for (const alt of options[lastPlain]!.slice(1)) {
      if (shown.length >= k) break;
      const parts = asTyped.slice();
      parts[lastPlain] = alt;
      const variant = parts.reduce(join, '');
      if (!shown.includes(variant)) shown.push(variant);
    }
    return shown.slice(0, k);
  }
}

/**
 * A-7: a Khmer name after what is already written. If the output ends with the first n units of the name (n from
 * its length - 1 down to 3), only the rest is added; else the whole name.
 */
function withName(out: string, full: string): string {
  for (let n = full.length - 1; n >= 3; n--) {
    if (out.endsWith(full.slice(0, n))) return join(out, full.slice(n));
  }
  return join(out, full);
}
