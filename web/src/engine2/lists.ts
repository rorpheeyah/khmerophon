/**
 * Khmerophon engine v2: the owner's word lists (docs/ENGINE.md §2.16, WL-1 to WL-10).
 *
 *   src/lists/english-words.tsv        an English chat word -> its Khmer        (`home` -> ផ្ទះ, `call` -> ខល)
 *   src/lists/preferred-readings.tsv   a typed word -> the reading to put first (`mk` -> មក before ម៉ាក់)
 *
 * Fixed lists the owner writes, bundled with the engine. They only rewrite or reorder what the model gave for a chunk
 * (engine.ts ranked() and the #1 of fastBest()): the model is unchanged, and nothing is learned from what is typed or
 * picked (CLAUDE.md hard rule 1; learning from picks is the owner's open decision, docs/FINETUNE.md §6.5, on branch claude/v2-model-bacf8e).
 *
 * Our own code.
 */
import type { Scored } from './search';
import { isBlank, join, lines, lower, trimSpace, words } from './text';

/** WL-5: where the Khmer of an English word goes. */
export type EnglishMode = 'first' | 'extra' | 'off';
export const ENGLISH_MODES: readonly EnglishMode[] = ['first', 'extra', 'off'];

export interface WordLists {
  /** WL-1: English word (lower-case ASCII letters) -> Khmer */
  readonly english: ReadonlyMap<string, string>;
  /** WL-1: typed word (lower-case ASCII letters) -> preferred Khmer reading */
  readonly preferred: ReadonlyMap<string, string>;
}

export const NO_LISTS: WordLists = Object.freeze({ english: new Map<string, string>(), preferred: new Map<string, string>() });

/** WL-1: a key is ASCII letters only (after lower case). */
const KEY = /^[a-z]+$/;
/** WL-2: the marks a typed word may end with (A-3's). */
const TRAILING = new Set(['.', ',', '!', '?', '។', '៕']);
/** WL-4: a run of ASCII letters and digits in a candidate. */
const LATIN_RUN = /[A-Za-z0-9]+/g;
/** WL-4: marks that join a run to more Latin (`home-made`, `home's`, `a@home`, `home/work`). */
const JOINERS = new Set(['-', "'", '\u2019', '_', '@', '/']);
const ALNUM = /^[A-Za-z0-9]$/;

/** WL-4: is the run [from, to) of `text` part of a longer Latin word? (a joiner next to it, or `.` + letter or digit) */
function joined(text: string, from: number, to: number): boolean {
  const prev = text[from - 1] ?? '';
  const next = text[to] ?? '';
  if (JOINERS.has(prev) || JOINERS.has(next)) return true;
  return (prev === '.' && ALNUM.test(text[from - 2] ?? '')) || (next === '.' && ALNUM.test(text[to + 1] ?? ''));
}

/**
 * WL-1: one list file. Lines (X-6); blank lines and lines starting with `#` are skipped, and so is the header line (the
 * first other line, when its field 1 is `header`); a line needs two TAB-separated fields; key = lower case of the trimmed field 1, ASCII letters only;
 * value = trimmed field 2, not blank; a later line wins. A Map, so typed words never meet object prototypes (A-9).
 */
export function parseList(text: string, header: string): Map<string, string> {
  const table = new Map<string, string>();
  let first = true;
  for (const line of lines(text)) {
    if (isBlank(line) || line.startsWith('#')) continue;
    const fields = line.split('\t');
    const key = lower(trimSpace(fields[0]!));
    const isHeader = first && key === header;
    first = false;
    if (isHeader || fields.length < 2) continue;
    const value = trimSpace(fields[1]!);
    if (!KEY.test(key) || value === '') continue;
    table.set(key, value);
  }
  return table;
}

/** Both lists from their file texts (english-words.tsv: header `english`; preferred-readings.tsv: header `typed`). */
export function parseLists(englishText: string, preferredText: string): WordLists {
  return { english: parseList(englishText, 'english'), preferred: parseList(preferredText, 'typed') };
}

/** WL-2: a typed word's key: trailing marks removed, lower case (A-3). */
function core(word: string): string {
  let end = word.length;
  while (end > 0 && TRAILING.has(word[end - 1]!)) end--;
  return lower(word.slice(0, end));
}

/** WL-2: the list entries whose key is a word of `chunk`, in typed order, each once. */
function typedEntries(chunk: string, table: ReadonlyMap<string, string>): [string, string][] {
  if (table.size === 0) return [];
  const out = new Map<string, string>();
  for (const w of words(chunk)) {
    const key = core(w);
    const value = table.get(key);
    if (value !== undefined && !out.has(key)) out.set(key, value);
  }
  return [...out];
}

/**
 * WL-4: every run of ASCII letters and digits in `text` that is not part of a longer Latin word (joined()) and whose
 * lower case is a key of `active` becomes its Khmer. One
 * U+0020 right before and right after the run goes (the J-1 space of a Latin word), then the parts are put back
 * together with J-1, so Khmer touches Khmer and a Latin neighbour keeps one space.
 */
export function withKhmer(text: string, active: ReadonlyMap<string, string>): string {
  if (active.size === 0) return text;
  let out = '';
  let rest = 0; // start of the text not yet copied
  let dropSpace = false; // the copied part starts right after a replaced run
  for (const m of text.matchAll(LATIN_RUN)) {
    const khmer = active.get(lower(m[0]));
    if (khmer === undefined || joined(text, m.index, m.index + m[0].length)) continue;
    let before = text.slice(rest, m.index);
    if (dropSpace && before.startsWith(' ')) before = before.slice(1);
    if (before.endsWith(' ')) before = before.slice(0, -1);
    out = join(join(out, before), khmer);
    rest = m.index + m[0].length;
    dropSpace = true;
  }
  if (!dropSpace) return text;
  let after = text.slice(rest);
  if (after.startsWith(' ')) after = after.slice(1);
  return join(out, after);
}

/** WL-6: the same text twice keeps its first place; at most `k`. */
function firstOf<T>(items: readonly T[], text: (x: T) => string, k: number): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const x of items) {
    if (out.length === k) break;
    const t = text(x);
    if (seen.has(t)) continue;
    seen.add(t);
    out.push(x);
  }
  return out;
}

/**
 * WL-5: the English words of `chunk` in its candidate list. j = the first candidate the Khmer changes; none -> the list
 * as it is. 'first': every candidate with the Khmer, candidate j as typed right after its Khmer; 'extra': the list as it
 * is, with candidate j's Khmer right after it; 'off': unchanged. Then WL-6. A new entry keeps its source's score.
 */
export function applyEnglish(chunk: string, list: readonly Scored[], lists: WordLists, mode: EnglishMode,
                             k: number): Scored[] {
  if (mode === 'off' || list.length === 0) return list.slice();
  const active = new Map(typedEntries(chunk, lists.english));
  if (active.size === 0) return list.slice();
  const subbed = list.map((x): Scored => [withKhmer(x[0], active), x[1]]);
  const j = subbed.findIndex((x, i) => x[0] !== list[i]![0]);
  if (j < 0) return list.slice();
  const out = mode === 'first'
    ? [...subbed.slice(0, j + 1), list[j]!, ...subbed.slice(j + 1)]
    : [...list.slice(0, j + 1), subbed[j]!, ...list.slice(j + 1)];
  return firstOf(out, (x) => x[0], k);
}

/** WL-5 for a #1 alone (greedy, no list): 'first' -> its Khmer; 'extra' and 'off' -> as it is. */
export function englishFirst(chunk: string, best: string, lists: WordLists, mode: EnglishMode): string {
  if (mode !== 'first') return best;
  return withKhmer(best, new Map(typedEntries(chunk, lists.english)));
}

/** Where an occurrence of `p` in `s` holds the span [from, to); -1 if none. (An empty span counts when touched.) */
function occurrenceAround(s: string, from: number, to: number, p: string): number {
  for (let at = s.indexOf(p); at >= 0 && at <= from; at = s.indexOf(p, at + 1)) {
    if (at + p.length >= to) return at;
  }
  return -1;
}

/**
 * WL-8: `b` is `a` with one word read as `p`: after their common start and common end, what is left of `b` lies
 * inside an occurrence of `p` in `b`; the part of `a` in that occurrence's place (its length changed by the length
 * difference of `a` and `b`) is not empty, so `b` does not only add `p`; and what is left of `a` does not lie inside
 * an occurrence of `p` in `a`.
 */
export function readsAs(a: string, b: string, p: string): boolean {
  if (a === b || p === '') return false;
  const max = Math.min(a.length, b.length);
  let start = 0;
  while (start < max && a[start] === b[start]) start++;
  let end = 0;
  while (end < max - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const at = occurrenceAround(b, start, b.length - end, p);
  if (at < 0 || p.length + a.length - b.length <= 0) return false; // b only adds p: no reading of a is replaced
  return occurrenceAround(a, start, a.length - end, p) < 0;
}

/**
 * WL-7, WL-8: for each typed word of `chunk` in the preferred list (in typed order): the first candidate after #1 that
 * is #1 with that word read the preferred way moves to #1. A reading that is not among the candidates is not added.
 */
export function applyPreferred(chunk: string, list: readonly Scored[], lists: WordLists): Scored[] {
  const out = list.slice();
  if (out.length < 2) return out;
  for (const [, p] of typedEntries(chunk, lists.preferred)) {
    const j = out.findIndex((x, i) => i > 0 && readsAs(out[0]![0], x[0], p));
    if (j > 0) out.unshift(...out.splice(j, 1));
  }
  return out;
}
