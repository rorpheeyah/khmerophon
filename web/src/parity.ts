/**
 * Parity harness: types every row of the eval TSVs into a fresh engine exactly like tools/model/eval.py
 * and shows the results in the shape of eval.json (window.khmerophonParity.result and #result).
 *
 *   parity.html            runs docs/eval/*.tsv (served at <base>eval/) with the app's settings
 *   parity.html?manual=1   waits: scripts/parity.mjs calls window.khmerophonParity.run({...})
 *
 * The model runs on this page's thread (no worker): results do not depend on where it runs.
 */
import './style.css';
import { benchTyping, type BenchResult } from './engine/bench';
import { EngineClient } from './engine/client';
import { runEval, type EvalDoc, type EvalFile, type EvalRowResult } from './engine/evalrun';
import { FAKE_MODEL_ID, fakeSessions } from './engine/fake';
import { segments } from './engine/ime';
import { decodeUtf8 } from './engine/kt';
import { LiveEngine } from './engine/live';
import type { Top5Event } from './engine/session';
import { ABBREVIATIONS_FILE, DECODER_FILE, ENCODER_FILE, MiniModel, TOKENIZER_FILE, type LoadTimes } from './engine/model';
import { defaultModelUrl, evalFileUrl } from './engine/paths';
import type { EngineSettings } from './engine/settings';
import type { P50P95 } from './engine/stats';
import { parseAbbreviations, Tokenizer } from './engine/tokenizer';
import { initThemeToggle } from './theme';
import { iconNode } from './ui/icon-dom';
import type { IconName } from './ui/icons';
import { initShell } from './ui/shell';

export interface ParityRunOptions {
  realChat?: EvalFile;
  context?: EvalFile;
  settings?: Partial<EngineSettings>;
  /** per-key latency like tools/model/bench.py on the real_chat sentences; null = skip */
  bench?: { repeat: number } | null;
  /** logic parity: run the fake model of src/engine/fake.ts (its id, e.g. "fnv1a-v1") instead of the ONNX model */
  fake?: string;
}

export interface SessionCheckResult {
  load: { totalMs: number; warmupMs: number };
  rows: { buffer: string; quickEvents: number; top5: string[]; direct: string[]; same: boolean }[];
  latency: { quick: P50P95; top5: P50P95 };
  keyDelayMs: number;
}

export interface ParityRunResult {
  doc: EvalDoc;
  bench: BenchResult | null;
  load: LoadTimes & { cold: boolean };
}

declare global {
  interface Window {
    khmerophonParity: {
      ready: boolean;
      run(opts?: ParityRunOptions): Promise<ParityRunResult>;
      result: ParityRunResult | null;
      error: string | null;
      /** the UI path: EngineClient (model in a worker), typed key by key; top-5 checked against the direct engine */
      sessionCheck(sentences: string[], keyDelayMs?: number): Promise<SessionCheckResult>;
      /** diagnostics for parity failures: raw model calls on the loaded model */
      debug: {
        topK(text: string, k?: number, beams?: number): Promise<[string, number][]>;
        greedy(text: string): Promise<string>;
        encode(text: string): Promise<number[]>;
        logProbsAfter(text: string, prefixes: number[][]): Promise<number[][]>;
      };
    };
  }
}

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

/**
 * The run's state, in words: the badge at the top (#status inside it is the live region) and, like the
 * playground's model status, the status bar's first cell (#run-mirror, hidden from screen readers).
 */
type RunState = 'waiting' | 'running' | 'done' | 'error';
const MIRROR: Record<RunState, string> = { waiting: '', running: 'loading', done: 'ready', error: 'failed' };
function setRun(state: RunState, text: string): void {
  const badge = $('run-badge');
  badge.dataset['state'] = state;
  badge.className = `pill run-badge${state === 'done' ? ' ok' : state === 'error' ? ' bad' : ''}`;
  let lead: Element;
  if (state === 'done' || state === 'error') lead = iconNode(state === 'done' ? 'circle-check' : 'circle-alert');
  else { lead = document.createElement('span'); lead.className = 'dot'; }
  badge.firstElementChild!.replaceWith(lead);
  $('status').textContent = text;
  const m = $('run-mirror');
  if (MIRROR[state]) m.dataset['state'] = MIRROR[state];
  else delete m.dataset['state'];
  m.textContent = text;
  m.title = text;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function fetchBytes(url: string, optional = false): Promise<Uint8Array | undefined> {
  const r = await fetch(url, { credentials: 'same-origin' });
  if (!r.ok) {
    if (optional) return undefined;
    throw new Error(`${url}: HTTP ${r.status}${url.includes('/models/') ? ' (run "npm run model" in web/)' : ''}`);
  }
  return new Uint8Array(await r.arrayBuffer());
}

interface Loaded { model: MiniModel; sha256: Record<string, string>; load: LoadTimes; modelDir: string }
let loading: Promise<Loaded> | null = null;
let loadCount = 0;

/** Fetch + hash + both sessions, once per page. Hashing is not part of the load time. */
function loadModel(): Promise<Loaded> {
  loading ??= (async () => {
    const base = defaultModelUrl();
    const t0 = performance.now();
    const names = [ENCODER_FILE, DECODER_FILE, TOKENIZER_FILE, ABBREVIATIONS_FILE] as const;
    const [enc, dec, tok, abbr] = await Promise.all(names.map((n, i) => fetchBytes(new URL(n, base).href, i === 3)));
    const fetchMs = performance.now() - t0;
    const model = await MiniModel.fromFiles({ encoder: enc!, decoder: dec!, tokenizer: tok!, abbreviations: abbr });
    const load: LoadTimes = { ...model.loadTimes!, fetchMs, totalMs: fetchMs + model.loadTimes!.totalMs };
    model.loadTimes = load;
    const sha256: Record<string, string> = {};
    for (const [i, b] of [enc, dec, tok, abbr].entries()) if (b) sha256[names[i]!] = await sha256Hex(b);
    return { model, sha256, load, modelDir: new URL(base).pathname };
  })();
  return loading;
}

/** The fake model (engine/fake.ts) with the real tokenizer and abbreviations: no ONNX session. */
let fakeLoading: Promise<Loaded> | null = null;
function loadFake(): Promise<Loaded> {
  fakeLoading ??= (async () => {
    const base = defaultModelUrl();
    const t0 = performance.now();
    const tok = (await fetchBytes(new URL(TOKENIZER_FILE, base).href))!;
    const abbr = await fetchBytes(new URL(ABBREVIATIONS_FILE, base).href, true);
    const tokenizer = Tokenizer.fromJsonText(decodeUtf8(tok));
    const { encoder, decoder } = fakeSessions(Math.max(...tokenizer.vocab.values()) + 1);
    const model = MiniModel.fromSessions(encoder, decoder, tokenizer, abbr ? parseAbbreviations(decodeUtf8(abbr)) : new Map());
    const ms = performance.now() - t0;
    const load: LoadTimes = { fetchMs: ms, encoderSessionMs: 0, decoderSessionMs: 0, parseMs: 0, totalMs: ms,
      bytes: tok.byteLength + (abbr?.byteLength ?? 0) };
    model.loadTimes = load;
    const sha256: Record<string, string> = { [TOKENIZER_FILE]: await sha256Hex(tok) };
    if (abbr) sha256[ABBREVIATIONS_FILE] = await sha256Hex(abbr);
    return { model, sha256, load, modelDir: `fake:${FAKE_MODEL_ID}` };
  })();
  return fakeLoading;
}

async function evalFile(name: string): Promise<EvalFile> {
  return { file: `docs/eval/${name}`, text: decodeUtf8((await fetchBytes(evalFileUrl(name)))!) };
}

async function run(opts: ParityRunOptions = {}): Promise<ParityRunResult> {
  if (opts.fake !== undefined && opts.fake !== FAKE_MODEL_ID) {
    throw new Error(`fake model "${opts.fake}" requested, this page has "${FAKE_MODEL_ID}"`);
  }
  try {
    setRun('running', opts.fake ? `Loading the fake model (${opts.fake})…` : 'Loading the model…');
    const cold = opts.fake === undefined && loadCount++ === 0;
    const { model, sha256, load, modelDir } = await (opts.fake ? loadFake() : loadModel());
    const realChat = opts.realChat ?? await evalFile('real_chat.tsv');
    const context = opts.context ?? await evalFile('context.tsv');
    const doc = await runEval(model, { realChat, context }, {
      settings: opts.settings, modelDir, sha256,
      runtime: { 'onnxruntime-web': model.ortVersion, userAgent: navigator.userAgent, ...(opts.fake ? { fake: opts.fake } : {}) },
      onRow: (i, n) => setRun('running', `Typing row ${i} of ${n}`),
    });
    let bench: BenchResult | null = null;
    if (opts.bench) {
      setRun('running', 'Timing per key…');
      const sentences = doc.real_chat.rows.map((r) => r.sing);
      bench = await benchTyping(model, sentences, opts.bench.repeat, opts.settings);
    }
    const result: ParityRunResult = { doc, bench, load: { ...load, cold } };
    render(result);
    window.khmerophonParity.result = result;
    setRun('done', 'Done');
    document.body.dataset['state'] = 'done';
    return result;
  } catch (e) {
    setRun('error', `Failed: ${e instanceof Error ? e.message : String(e)}`);
    throw e;
  }
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

async function sessionCheck(sentences: string[], keyDelayMs = 120): Promise<SessionCheckResult> {
  const { model } = await loadModel(); // direct engine on this thread, for the comparison
  const seen: { quick: number; top5: Top5Event | null; error: Error | null } = { quick: 0, top5: null, error: null };
  const latest = (): Top5Event | null => seen.top5; // read through a call: the listener sets it meanwhile
  const client = new EngineClient({
    onQuick: () => { seen.quick++; },
    onTop5: (e) => { seen.top5 = e; },
    onError: (e) => { seen.error = e instanceof Error ? e : new Error(String(e)); },
  });
  try {
    const info = await client.load();
    const rows: SessionCheckResult['rows'] = [];
    for (const sentence of sentences) {
      for (const [kind, buffer] of segments(sentence)) {
        if (kind !== 'model') continue;
        seen.quick = 0;
        seen.top5 = null;
        for (let i = 1; i <= buffer.length; i++) { // one key at a time, like a fast typist
          client.update(buffer.slice(0, i));
          await sleep(keyDelayMs);
        }
        const t0 = performance.now(); // the pause: the top-5 for the whole buffer arrives
        while (latest()?.text !== buffer && !seen.error && performance.now() - t0 < 30_000) await sleep(10);
        if (seen.error) throw seen.error;
        const got = latest();
        const top5 = got?.text === buffer ? got.items : [];
        const direct = await new LiveEngine(model).candidates(buffer);
        rows.push({ buffer, quickEvents: seen.quick, top5, direct, same: JSON.stringify(top5) === JSON.stringify(direct) });
        await client.commitBest();
      }
    }
    return { load: { totalMs: info.loadTimes.totalMs, warmupMs: info.warmupMs }, rows,
      latency: client.latency.summary(), keyDelayMs };
  } finally {
    client.terminate();
  }
}

// ---- rendering (docs/DESIGN.md §5, parity page) ---------------------------------------------------------
type Cell = string | Node;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, cls?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (cls) e.className = cls;
  return e;
}

/** A section like the playground's inspector groups: 16px icon + label + mono meta, then the body. */
function section(icon: IconName, title: string, meta: string, body: Node[], collapsible = false): HTMLElement {
  const head = el(collapsible ? 'summary' : 'div', undefined, 'section-head');
  const h = el('h2', title, 'label');
  head.append(iconNode(icon), h, el('span', meta, 'meta'));
  if (collapsible) head.append(iconNode('chevron-down', 'chevron'));
  const box = el(collapsible ? 'details' : 'section', undefined, 'section');
  const inner = el('div', undefined, 'section-body');
  inner.append(...body);
  box.append(head, inner);
  return box;
}

/** A table that scrolls sideways inside its section on narrow screens. `cls[i]` styles column i. */
function table(head: (string | { sr: string })[], rows: Cell[][], cls: string[] = []): HTMLElement {
  const wrap = el('div', undefined, 'table-wrap');
  const t = el('table', undefined, 'data-table');
  const tr = el('tr');
  head.forEach((h, i) => {
    const th = el('th');
    th.scope = 'col';
    if (typeof h === 'string') th.textContent = h;
    else th.append(el('span', h.sr, 'sr-only'));
    if (cls[i]) th.className = cls[i]!;
    tr.append(th);
  });
  t.createTHead().append(tr);
  const body = t.createTBody();
  for (const r of rows) {
    const row = el('tr');
    if (r.length === 1 && r[0] instanceof HTMLTableCellElement) { row.className = 'group'; row.append(r[0]); body.append(row); continue; }
    r.forEach((c, i) => {
      const td = el('td');
      td.append(c);
      if (cls[i]) td.className = cls[i]!;
      row.append(td);
    });
    body.append(row);
  }
  wrap.append(t);
  return wrap;
}

/** A sub-label row inside a table (Speed: load / per key / decoder). */
function group(label: string, span: number): HTMLTableCellElement {
  const th = el('th', label, 'label');
  th.scope = 'colgroup';
  th.colSpan = span;
  return th;
}

const km = (s: string): Node => {
  if (!s) return el('span', '(empty)', 'empty');
  const e = el('span', s);
  e.lang = 'km';
  return e;
};
/** The top-5 list: Khmer candidates split by muted separators (CSS), a list for screen readers. */
const cands = (xs: string[]): Node => {
  const ol = el('ol', undefined, 'cands');
  ol.lang = 'km';
  for (const x of xs) ol.append(el('li', x));
  return xs.length ? ol : el('span', '(none)', 'empty');
};
/** Pass / Fail: icon + word, never colour alone. */
const mark = (ok: boolean): Node => {
  const b = el('span', undefined, ok ? 'pill ok' : 'pill bad');
  b.append(iconNode(ok ? 'check' : 'x'), ok ? 'Pass' : 'Fail');
  return b;
};
const ms = (x: number): string => (Number.isFinite(x) ? x.toFixed(1) : 'n/a');
const pct = (x: number): string => `${(100 * x).toFixed(2)}%`;
const pair = (p: { p50: number; p95: number }): string => `${ms(p.p50)} / ${ms(p.p95)}`;

function render(r: ParityRunResult): void {
  const { doc, bench, load } = r;
  const a = doc.real_chat.summary;
  const b = doc.context.summary;
  const rows = a.rows + b.rows;
  const top1 = a.top1 + b.top1;

  // summary cells
  const chars = a.expected_chars + b.expected_chars;
  $('stat-rows').textContent = String(rows);
  $('stat-top1').textContent = `${top1}/${rows}`;
  $('stat-top5').textContent = `${a.top5 + b.top5}/${rows}`;
  $('stat-quick').textContent = `${a.quick + b.quick}/${rows}`;
  $('stat-cer').textContent = pct(chars ? (a.top1_edits + b.top1_edits) / chars : 0);
  $('stat-load').textContent = `${load.totalMs.toFixed(0)} ms`;
  const st = doc.settings as { beams: number; k: number; chunk_words: number };
  const model = doc.runtime['fake'] ? `fake model ${doc.runtime['fake']}` : 'original int8';
  $('run-meta').textContent = `${model} · ${st.beams} beams · top-${st.k} · ${st.chunk_words}-word chunks · `
    + `${rows} rows in ${(doc.timing.run_ms / 1000).toFixed(2)} s`;

  // accuracy per file
  const files = [[doc.real_chat.file, a], [doc.context.file, b]] as const;
  const accuracy = section('target', 'Accuracy', 'same procedure as tools/model/eval.py', [table(
    ['File', 'Rows', 'Top-1', 'Top-5', 'Greedy #1', 'CER top-1', 'CER greedy'],
    files.map(([f, s]) => [f, String(s.rows), `${s.top1}/${s.rows}`, `${s.top5}/${s.rows}`, `${s.quick}/${s.rows}`,
      pct(s.cer_top1), pct(s.cer_quick)]),
    ['mono', 'num', 'num', 'num', 'num', 'num', 'num'],
  )]);

  // every row
  const list: Cell[][] = [];
  const add = (file: string, rs: EvalRowResult[]): void => {
    for (const x of rs) {
      list.push([`${file}:${x.line}`, x.sing, km(x.expected), km(x.top1), mark(x.top1_ok), km(x.quick), mark(x.quick_ok),
        cands(x.candidates), ms(x.ms)]);
    }
  };
  add('real_chat', doc.real_chat.rows);
  add('context', doc.context.rows);
  const rowsSec = section('table', 'Rows', `${rows} rows · top-1 ${top1}/${rows}`, [table(
    ['Row', 'Sing', 'Expected', 'Top-1', { sr: 'Top-1 matches' }, 'Greedy #1', { sr: 'Greedy #1 matches' }, 'Top-5', 'ms'],
    list, ['mono', 'mono', 'km-cell', 'km-cell', 'mark', 'km-cell', 'mark', 'km-cell wide', 'num'],
  )]);

  // speed: load, then per key, then decoder calls
  const speed: Cell[][] = [
    [group('Load', 2)],
    ['Fetch 4 files', ms(load.fetchMs)],
    ['Encoder session', ms(load.encoderSessionMs)],
    ['Decoder session', ms(load.decoderSessionMs)],
    [`Total${load.cold ? ' (first load on this page)' : ''}`, ms(load.totalMs)],
  ];
  if (bench) {
    speed.push(
      [group('Per key, p50 / p95', 2)],
      [`Letter key #1 (greedy), ${bench.letter_quick.n} keys`, pair(bench.letter_quick)],
      [`Letter key top-5 (beam), ${bench.letter_top5.n} keys`, pair(bench.letter_top5)],
      [`Space key #1, ${bench.space_quick.n} keys`, pair(bench.space_quick)],
      [`Space key top-5, ${bench.space_top5.n} keys`, pair(bench.space_top5)],
      ['Warm-up quick()', ms(bench.warmup_ms)],
      [group('Decoder calls, mean', 2)],
      ...Object.entries(bench.decoder_steps).map(([k, s]): Cell[] => [`Batch ${k}, ${s.calls} calls`, ms(s.mean_ms)]),
    );
  }
  const speedSec = section('gauge', 'Speed', 'this browser, 1 thread', [table(['Measure', 'ms'], speed, ['', 'num'])]);

  // the whole result, collapsed
  const pre = el('pre', JSON.stringify(r, null, 1), 'json');
  pre.id = 'result';
  const json = section('braces', 'JSON', 'shape of tools/model/out/eval.json', [pre], true);

  $('out').replaceChildren(accuracy, rowsSec, speedSec, json);
}

// ---- start ----------------------------------------------------------------------------------------
initThemeToggle($('theme') as HTMLButtonElement);
initShell();
window.khmerophonParity = {
  ready: true, run, result: null, error: null, sessionCheck,
  debug: {
    topK: async (text, k = 5, beams = 5) => (await loadModel()).model.topK(text, k, beams),
    greedy: async (text) => (await loadModel()).model.greedy(text),
    encode: async (text) => (await loadModel()).model.tokenizer.encode(text),
    logProbsAfter: async (text, prefixes) =>
      (await (await loadModel()).model.logProbsAfter(text, prefixes)).map((r) => Array.from(r)),
  },
};
const manual = new URLSearchParams(location.search).has('manual');
if (!manual) {
  run({ bench: { repeat: 3 } }).catch((e: unknown) => { // run() has shown the failure
    window.khmerophonParity.error = e instanceof Error ? e.message : String(e);
    document.body.dataset['state'] = 'error';
  });
} else {
  setRun('waiting', 'Waiting for the test script…');
}
