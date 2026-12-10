/**
 * The files of the Eval data view (ui/collect.ts): rows in, TSV text out, and back. Pure functions, no DOM.
 *
 *   real_chat.tsv          sing \t expected \t note        (docs/eval/, read by tools/model/eval.py)
 *   context.tsv            sing \t expected \t ambiguous   (docs/eval/, read by tools/model/eval.py)
 *   training_consent.tsv   file \t sing \t expected        (the rows the owner is willing to give for training later,
 *                                                           docs/OWN_MODEL.md decision 6; never read by the eval)
 *
 * UTF-8, LF, one header line, no BOM, a final LF. Cells are written the way eval.py's read_tsv reads them back: tabs and
 * line breaks inside a cell become one space (they would split it), then the cell is trimmed at the ends with Python's
 * strip(); nothing else changes (no Unicode normalisation, inner spaces kept), because eval.py compares exactly.
 * So readTsv(write(rows)) gives every cell back as written. Loading uses readTsv (engine/evalrun.ts), the port of
 * read_tsv, so a file the eval would refuse is refused here with the same message.
 *
 * Categories have no column of their own: real_chat.tsv's note column is free text, so they go first in it, comma
 * separated ("chat, names"), and any other note follows ("chat, names, from the group chat"). context.tsv has no note
 * column: its rows are grouped by their ambiguous word.
 */
import { readTsv } from '../engine/evalrun';

export const CATEGORIES = ['chat', 'names', 'numbers', 'mixed', 'abbrev', 'long', 'glued'] as const;
export type Category = (typeof CATEGORIES)[number];

export const REAL_CHAT = 'real_chat.tsv';
export const CONTEXT = 'context.tsv';
export const CONSENT = 'training_consent.tsv';
export type EvalFileName = typeof REAL_CHAT | typeof CONTEXT;

export const HEADERS = {
  [REAL_CHAT]: ['sing', 'expected', 'note'],
  [CONTEXT]: ['sing', 'expected', 'ambiguous'],
  [CONSENT]: ['file', 'sing', 'expected'],
} as const;

export interface EvalRow {
  sing: string;
  expected: string;
  /** real_chat.tsv rows; always [] for a context.tsv row */
  categories: Category[];
  /** the note column after the categories (real_chat.tsv only) */
  note: string;
  /** '' = a real_chat.tsv row; a word = a context.tsv row */
  ambiguous: string;
  /** the owner is willing to give this row for training later (training_consent.tsv); off by default */
  training: boolean;
}

export const fileOf = (r: Pick<EvalRow, 'ambiguous'>): EvalFileName => (r.ambiguous ? CONTEXT : REAL_CHAT);

// Python str.isspace() = what str.strip() with no argument removes (the same set as engine/evalrun.ts).
const PY_SPACE = /[\t\n\x0B\f\r\x1C-\x20\x85\xA0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]/;

function pyStrip(s: string): string {
  let a = 0;
  let b = s.length;
  while (a < b && PY_SPACE.test(s[a]!)) a++;
  while (b > a && PY_SPACE.test(s[b - 1]!)) b--;
  return s.slice(a, b);
}

/**
 * A cell as eval.py will read it back: no tab or line break inside (one space for each run; also the separators an
 * editor may show as a line break: VT, FF, NEL, U+2028, U+2029), trimmed at the ends with Python's strip().
 */
export function cell(s: string): string {
  // a lone surrogate cannot be written as UTF-8 (the Blob would write U+FFFD): make it U+FFFD here, so what is shown,
  // compared and saved is the same text
  const wellFormed = s.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '\uFFFD');
  return pyStrip(wellFormed.replace(/[\t\n\r\v\f\x85\u2028\u2029]+/g, ' '));
}

/** Two rows are the same sentence when their romanized Khmer matches, ignoring case and runs of spaces. */
export function dedupeKey(sing: string): string {
  return cell(sing).replace(/\s+/g, ' ').toLowerCase();
}

/** The words of a romanized Khmer text (for "is the ambiguous word in the sentence"). */
export function singWords(sing: string): string[] {
  return cell(sing).toLowerCase().split(/[\s,.?"!]+/).filter(Boolean);
}

const isCategory = (s: string): s is Category => (CATEGORIES as readonly string[]).includes(s);

/** Canonical order, no repeats. */
export function sortCategories(cs: Iterable<string>): Category[] {
  const set = new Set([...cs].map((c) => c.toLowerCase()));
  return CATEGORIES.filter((c) => set.has(c));
}

/**
 * Categories and the free note as they will come back from the file: category words at the start of the note are
 * categories (parseNote reads them so), so they are moved there now; the note then starts with something else.
 */
function splitNote(r: Pick<EvalRow, 'categories' | 'note'>): { categories: Category[]; note: string } {
  const n = parseNote(cell(r.note));
  return { categories: sortCategories([...r.categories, ...n.categories]), note: n.note };
}

/** The note column: categories first, then the free note. */
export function noteCell(r: Pick<EvalRow, 'categories' | 'note'>): string {
  const n = splitNote(r);
  return cell([...n.categories, n.note].filter(Boolean).join(', '));
}

/** Back from a note cell: the leading comma-separated parts that are categories, then the rest as written. */
export function parseNote(note: string): { categories: Category[]; note: string } {
  const parts = note.split(',');
  const cats: string[] = [];
  let i = 0;
  for (; i < parts.length; i++) {
    const p = pyStrip(parts[i]!).toLowerCase();
    if (!isCategory(p)) break;
    cats.push(p);
  }
  return { categories: sortCategories(cats), note: cell(parts.slice(i).join(',')) };
}

/** A row as it will be saved, and read back: every cell clean; a context row carries no categories or note. */
export function cleanRow(r: EvalRow): EvalRow {
  const ambiguous = cell(r.ambiguous);
  const n = splitNote(r);
  return {
    sing: cell(r.sing), expected: cell(r.expected), ambiguous, training: r.training,
    categories: ambiguous ? [] : n.categories, note: ambiguous ? '' : n.note,
  };
}

const tsv = (header: readonly string[], lines: string[][]): string =>
  [header, ...lines].map((cells) => cells.join('\t')).join('\n') + '\n';

export function realChatTsv(rows: readonly EvalRow[]): string {
  return tsv(HEADERS[REAL_CHAT], rows.filter((r) => fileOf(r) === REAL_CHAT).map((r) => [cell(r.sing), cell(r.expected), noteCell(r)]));
}

export function contextTsv(rows: readonly EvalRow[]): string {
  return tsv(HEADERS[CONTEXT], rows.filter((r) => fileOf(r) === CONTEXT).map((r) => [cell(r.sing), cell(r.expected), cell(r.ambiguous)]));
}

export function consentTsv(rows: readonly EvalRow[]): string {
  return tsv(HEADERS[CONSENT], rows.filter((r) => r.training).map((r) => [fileOf(r), cell(r.sing), cell(r.expected)]));
}

export interface ConsentKey { file: EvalFileName; sing: string; expected: string }

export type LoadedFile =
  | { kind: EvalFileName; rows: EvalRow[] }
  | { kind: typeof CONSENT; keys: ConsentKey[] };

/**
 * One file the owner picked, told apart by its header: file + sing + expected = the consent list, ambiguous = a
 * context file, sing + expected = a real_chat file. Read with readTsv (eval.py's rules); throws with its message.
 */
export function parseFile(text: string, name: string): LoadedFile {
  const header = (text.replace(/\r\n|\r/g, '\n').split('\n')[0] ?? '').split('\t').map((h) => pyStrip(h).replace(/^\uFEFF+/, ''));
  const has = (c: string): boolean => header.includes(c);
  if (has('file') && has('sing') && has('expected')) {
    const keys: ConsentKey[] = [];
    for (const r of readTsv(text, ['file', 'sing', 'expected'], name)) {
      const file = r.cells['file']!;
      if (file !== REAL_CHAT && file !== CONTEXT) throw new Error(`${name}:${r.line}: file must be ${REAL_CHAT} or ${CONTEXT}, got '${file}'`);
      keys.push({ file, sing: r.cells['sing']!, expected: r.cells['expected']! });
    }
    return { kind: CONSENT, keys };
  }
  if (has('ambiguous')) {
    return {
      kind: CONTEXT,
      rows: readTsv(text, ['sing', 'expected', 'ambiguous'], name).map((r) => ({
        sing: r.cells['sing']!, expected: r.cells['expected']!, ambiguous: r.cells['ambiguous']!,
        categories: [], note: '', training: false,
      })),
    };
  }
  if (has('sing') && has('expected')) {
    return {
      kind: REAL_CHAT,
      rows: readTsv(text, ['sing', 'expected'], name).map((r) => ({
        sing: r.cells['sing']!, expected: r.cells['expected']!, ambiguous: '', training: false,
        ...parseNote(r.cells['note'] ?? ''),
      })),
    };
  }
  throw new Error(`${name}: not an eval file (header ${JSON.stringify(header)}; want sing, expected and note or ambiguous)`);
}
