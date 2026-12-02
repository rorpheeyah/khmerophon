/**
 * The per-row eval of tools/model/eval.py, in the browser: same TSV reading, same typing procedure
 * (ime.ts typeRow on a fresh LiveEngine per row), same metrics and the same JSON shape as eval.json.
 * Used by the parity view (index.html#parity, in the engine worker) and, later, the in-browser eval page (W3).
 */
import { PUNCT, typeRow, type SegmentResult, type TypedRow } from './ime';
import { LiveEngine } from './live';
import type { MiniModel } from './model';
import { DEFAULT_SETTINGS, type EngineSettings } from './settings';
import { MAX_IN, MAX_OUT } from './tokenizer';

// Python str.isspace() (str.strip() with no argument): bidi WS/B/S or category Zs.
const PY_SPACE = /[\t\n\x0B\f\r\x1C-\x20\x85\xA0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]/;

function pyStrip(s: string, re: RegExp = PY_SPACE): string {
  let a = 0;
  let b = s.length;
  while (a < b && re.test(s[a]!)) a++;
  while (b > a && re.test(s[b - 1]!)) b--;
  return s.slice(a, b);
}

export interface EvalInputRow {
  line: number;
  cells: Record<string, string>;
}

/**
 * eval.py read_tsv(): UTF-8 TSV with one header line, blank lines skipped, cells trimmed at the ends
 * (Python strip()). The file is read in Python text mode, so \r\n and \r count as line ends.
 * `text` must be decoded with the BOM kept (kt.decodeUtf8); the header drops it like eval.py.
 */
export function readTsv(text: string, required: readonly string[], name = 'tsv'): EvalInputRow[] {
  const lines = text.replace(/\r\n|\r/g, '\n').split('\n');
  const header = lines[0]!.split('\t').map((h) => pyStrip(h).replace(/^\uFEFF+/, ''));
  for (const col of required) {
    if (!header.includes(col)) throw new Error(`${name}: header has no '${col}' column (got ${JSON.stringify(header)})`);
  }
  const rows: EvalInputRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const n = i + 1;
    const line = lines[i]!;
    if (pyStrip(line).length === 0) continue;
    const cells = line.split('\t').map((c) => pyStrip(c));
    const row: Record<string, string> = {};
    header.forEach((h, j) => { row[h] = j < cells.length ? cells[j]! : ''; });
    for (const col of required) if (!row[col]) throw new Error(`${name}:${n}: empty '${col}'`);
    rows.push({ line: n, cells: row });
  }
  return rows;
}

/** Levenshtein distance over code points (eval.py edit_distance). */
export function editDistance(a: string, b: string): number {
  let x = Array.from(a);
  let y = Array.from(b);
  if (x.length < y.length) [x, y] = [y, x];
  let prev = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    for (let j = 1; j <= y.length; j++) {
      cur.push(Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (x[i - 1] !== y[j - 1] ? 1 : 0)));
    }
    prev = cur;
  }
  return prev[prev.length - 1]!;
}

export interface EvalRowResult {
  line: number;
  sing: string;
  expected: string;
  note?: string;
  ambiguous?: string;
  quick: string;
  candidates: string[];
  segments: SegmentResult[];
  top1: string;
  top1_ok: boolean;
  top5_ok: boolean;
  quick_ok: boolean;
  top1_edits: number;
  quick_edits: number;
  /** browser only (not in eval.json): time to type the whole row, greedy pass + beam pass */
  ms: number;
}

export interface EvalSummary {
  rows: number;
  top1: number;
  top5: number;
  quick: number;
  expected_chars: number;
  top1_edits: number;
  quick_edits: number;
  cer_top1: number;
  cer_quick: number;
}

/**
 * Runs one piece of model work (a row, a sentence). Default: right away. The engine worker passes one that
 * waits its turn in the typing queue, so a keystroke in the playground gets its #1 between two rows. The
 * results never depend on it; a row's time is taken inside the piece.
 */
export type Exec = <T>(work: () => Promise<T>) => Promise<T>;
export const direct: Exec = (work) => work();

/**
 * Types one row on a fresh engine with the given settings (ime.ts typeRow on a new LiveEngine by default). The new
 * engine (src/engine2) passes its own, so the same eval runs on either engine.
 */
export type RowTyper = (settings: Partial<EngineSettings>) => (sing: string) => Promise<TypedRow>;
const portTyper = (model: MiniModel): RowTyper => (settings) => {
  const engine = new LiveEngine(model, settings);
  return (sing) => typeRow(engine, sing);
};

/** What the eval reads from a model besides typing rows. */
export interface EvalModel { abbreviations: { size: number }; loadTimes?: unknown }

/** `onRow(i)` is called before row i (1-based) is typed: progress for the page, results do not depend on it. */
export async function runRows(model: MiniModel | null, rows: readonly EvalInputRow[],
                              settings: Partial<EngineSettings> = {},
                              onRow?: (i: number) => void, exec: Exec = direct,
                              typer: RowTyper = portTyper(model!)): Promise<EvalRowResult[]> {
  const out: EvalRowResult[] = [];
  for (const row of rows) {
    onRow?.(out.length + 1);
    const type = typer(settings);
    const sing = row.cells['sing']!;
    const exp = row.cells['expected']!;
    const { typed, ms } = await exec(async () => {
      const t = performance.now();
      const typed = await type(sing);
      return { typed, ms: performance.now() - t };
    });
    const r: EvalRowResult = {
      line: row.line, sing, expected: exp,
      quick: typed.quick, candidates: typed.candidates, segments: typed.segments, top1: typed.top1,
      top1_ok: typed.top1 === exp, top5_ok: typed.candidates.includes(exp), quick_ok: typed.quick === exp,
      top1_edits: editDistance(exp, typed.top1), quick_edits: editDistance(exp, typed.quick), ms,
    };
    if ('note' in row.cells) r.note = row.cells['note'];
    if ('ambiguous' in row.cells) r.ambiguous = row.cells['ambiguous'];
    out.push(r);
  }
  return out;
}

export function summarize(results: readonly EvalRowResult[]): EvalSummary {
  const n = results.length;
  const chars = results.reduce((a, r) => a + Array.from(r.expected).length, 0);
  const sum = (f: (r: EvalRowResult) => number): number => results.reduce((a, r) => a + f(r), 0);
  const top1Edits = sum((r) => r.top1_edits);
  const quickEdits = sum((r) => r.quick_edits);
  return {
    rows: n,
    top1: sum((r) => +r.top1_ok),
    top5: sum((r) => +r.top5_ok),
    quick: sum((r) => +r.quick_ok),
    expected_chars: chars,
    top1_edits: top1Edits,
    quick_edits: quickEdits,
    cer_top1: chars ? top1Edits / chars : 0,
    cer_quick: chars ? quickEdits / chars : 0,
  };
}

/** Python sorted() on str = code point order (JavaScript's default sort is UTF-16 order). */
function codePointCompare(a: string, b: string): number {
  const x = Array.from(a, (c) => c.codePointAt(0)!);
  const y = Array.from(b, (c) => c.codePointAt(0)!);
  for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i]! - y[i]!;
  return x.length - y.length;
}

export interface EvalFile {
  /** repo-relative path, as in eval.json ("docs/eval/real_chat.tsv") */
  file: string;
  text: string;
}

export interface EvalDoc {
  tool: string;
  format: 1;
  model: { dir: string; sha256: Record<string, string>; abbreviations: number };
  runtime: Record<string, string>;
  settings: Record<string, unknown>;
  real_chat: { file: string; summary: EvalSummary; rows: EvalRowResult[] };
  context: { file: string; summary: EvalSummary; by_ambiguous: Record<string, { rows: number; top1: number }>;
    rows: EvalRowResult[] };
  /** browser only */
  timing: { load: unknown; run_ms: number };
}

/** eval.py main(): both files, summaries, by-ambiguous table; JSON in the shape of eval.json. */
export async function runEval(model: MiniModel | EvalModel, files: { realChat: EvalFile; context: EvalFile },
                              opts: { settings?: Partial<EngineSettings>; modelDir: string;
                                /** the engine rows are typed on (default: the port, on `model`) */
                                typer?: RowTyper;
                                sha256: Record<string, string>; runtime: Record<string, string>;
                                /** progress only: row i of n (both files) is about to be typed */
                                onRow?: (i: number, n: number) => void;
                                /** where each row runs (see Exec) */
                                exec?: Exec }): Promise<EvalDoc> {
  const s = { ...DEFAULT_SETTINGS, ...opts.settings };
  const real = readTsv(files.realChat.text, ['sing', 'expected'], files.realChat.file);
  const ctx = readTsv(files.context.text, ['sing', 'expected', 'ambiguous'], files.context.file);
  const t0 = performance.now();
  const n = real.length + ctx.length;
  const typer = opts.typer ?? portTyper(model as MiniModel);
  const realRes = await runRows(null, real, s, (i) => opts.onRow?.(i, n), opts.exec, typer);
  const ctxRes = await runRows(null, ctx, s, (i) => opts.onRow?.(real.length + i, n), opts.exec, typer);
  const runMs = performance.now() - t0;
  const byWord: Record<string, { rows: number; top1: number }> = {};
  const tmp = new Map<string, { rows: number; top1: number }>();
  for (const r of ctxRes) {
    const w = tmp.get(r.ambiguous!) ?? { rows: 0, top1: 0 };
    w.rows += 1;
    w.top1 += +r.top1_ok;
    tmp.set(r.ambiguous!, w);
  }
  for (const k of [...tmp.keys()].sort(codePointCompare)) byWord[k] = tmp.get(k)!;
  return {
    tool: 'web/index.html#parity',
    format: 1,
    model: { dir: opts.modelDir, sha256: opts.sha256, abbreviations: model.abbreviations.size },
    runtime: opts.runtime,
    settings: {
      beams: s.beams, k: s.k, chunk_words: s.chunkWords, greedy_only: s.greedyOnly, threads: 1,
      graph_optimization: 'ALL', provider: 'wasm', max_in: MAX_IN, max_out: MAX_OUT,
      punct: [...PUNCT].sort(codePointCompare).join(''),
    },
    real_chat: { file: files.realChat.file, summary: summarize(realRes), rows: realRes },
    context: { file: files.context.file, summary: summarize(ctxRes), by_ambiguous: byWord, rows: ctxRes },
    timing: { load: model.loadTimes, run_ms: runMs },
  };
}
