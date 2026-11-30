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
const status = (s: string): void => { $('status').textContent = s; };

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
  status('loading model…');
  const cold = opts.fake === undefined && loadCount++ === 0;
  const { model, sha256, load, modelDir } = await (opts.fake ? loadFake() : loadModel());
  status(`model loaded in ${load.totalMs.toFixed(0)} ms; typing the eval rows…`);
  const realChat = opts.realChat ?? await evalFile('real_chat.tsv');
  const context = opts.context ?? await evalFile('context.tsv');
  const doc = await runEval(model, { realChat, context }, {
    settings: opts.settings, modelDir, sha256,
    runtime: { 'onnxruntime-web': model.ortVersion, userAgent: navigator.userAgent, ...(opts.fake ? { fake: opts.fake } : {}) },
  });
  let bench: BenchResult | null = null;
  if (opts.bench) {
    status('timing per key…');
    const sentences = doc.real_chat.rows.map((r) => r.sing);
    bench = await benchTyping(model, sentences, opts.bench.repeat, opts.settings);
  }
  const result: ParityRunResult = { doc, bench, load: { ...load, cold } };
  render(result);
  window.khmerophonParity.result = result;
  status('done');
  document.body.dataset['state'] = 'done';
  return result;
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

// ---- rendering ------------------------------------------------------------------------------------
function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, cls?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (cls) e.className = cls;
  return e;
}

function table(head: string[], rows: (string | HTMLElement)[][]): HTMLElement {
  const wrap = el('div', undefined, 'table-wrap');
  const t = el('table');
  const tr = el('tr');
  for (const h of head) tr.append(el('th', h));
  t.append(el('thead'), el('tbody'));
  t.tHead!.append(tr);
  for (const r of rows) {
    const row = el('tr');
    for (const c of r) {
      const td = el('td');
      td.append(c);
      row.append(td);
    }
    t.tBodies[0]!.append(row);
  }
  wrap.append(t);
  return wrap;
}

const km = (s: string): HTMLElement => el('span', s || '(empty)', 'km');
const mark = (ok: boolean): HTMLElement => el('span', ok ? 'yes' : 'no', ok ? 'ok' : 'bad');
const ms = (x: number): string => (Number.isFinite(x) ? x.toFixed(1) : 'n/a');

function render(r: ParityRunResult): void {
  const out = $('out');
  out.replaceChildren();
  const { doc, bench, load } = r;

  const s1 = el('section', undefined, 'card');
  s1.append(el('h2', 'Accuracy (same procedure as tools/model/eval.py)'));
  const sums = [[doc.real_chat.file, doc.real_chat.summary], [doc.context.file, doc.context.summary]] as const;
  s1.append(table(['File', 'Rows', 'Top-1', 'Top-5', '#1 while typing (greedy)', 'CER top-1', 'CER greedy'],
    sums.map(([f, s]) => [f, String(s.rows), `${s.top1}/${s.rows}`, `${s.top5}/${s.rows}`, `${s.quick}/${s.rows}`,
      `${(100 * s.cer_top1).toFixed(2)}%`, `${(100 * s.cer_quick).toFixed(2)}%`])));
  out.append(s1);

  const s2 = el('section', undefined, 'card');
  s2.append(el('h2', 'Rows'));
  const rows: (string | HTMLElement)[][] = [];
  const add = (file: string, rs: EvalRowResult[]): void => {
    for (const x of rs) {
      rows.push([`${file}:${x.line}`, el('span', x.sing, 'mono'), km(x.expected), km(x.top1), mark(x.top1_ok),
        km(x.quick), mark(x.quick_ok), km(x.candidates.join(' / ')), ms(x.ms)]);
    }
  };
  add('real_chat', doc.real_chat.rows);
  add('context', doc.context.rows);
  s2.append(table(['Row', 'Sing', 'Expected', 'Top-1', 'ok', 'Greedy #1', 'ok', 'Top-5', 'ms'], rows));
  out.append(s2);

  const s3 = el('section', undefined, 'card');
  s3.append(el('h2', 'Speed (this browser, 1 thread)'));
  const speed: string[][] = [
    ['Load: fetch 4 files', ms(load.fetchMs)],
    ['Load: encoder session', ms(load.encoderSessionMs)],
    ['Load: decoder session', ms(load.decoderSessionMs)],
    ['Load: total', `${ms(load.totalMs)}${load.cold ? ' (first load on this page)' : ''}`],
  ];
  if (bench) {
    speed.push(
      [`Letter key #1 (greedy), ${bench.letter_quick.n} keys, p50 / p95`, `${ms(bench.letter_quick.p50)} / ${ms(bench.letter_quick.p95)}`],
      [`Letter key top-5 (beam), ${bench.letter_top5.n} keys, p50 / p95`, `${ms(bench.letter_top5.p50)} / ${ms(bench.letter_top5.p95)}`],
      [`Space key #1, ${bench.space_quick.n} keys, p50 / p95`, `${ms(bench.space_quick.p50)} / ${ms(bench.space_quick.p95)}`],
      [`Space key top-5, ${bench.space_top5.n} keys, p50 / p95`, `${ms(bench.space_top5.p50)} / ${ms(bench.space_top5.p95)}`],
      ['Warm-up quick()', ms(bench.warmup_ms)],
      ...Object.entries(bench.decoder_steps).map(([b, st]) => [`Decoder call, batch ${b} (mean of ${st.calls})`, ms(st.mean_ms)]),
    );
  }
  s3.append(table(['Measure', 'ms'], speed));
  out.append(s3);

  const s4 = el('details', undefined, 'card');
  s4.append(el('summary', 'JSON (shape of tools/model/out/eval.json)'));
  const pre = el('pre', JSON.stringify(r, null, 1), 'mono');
  pre.id = 'result';
  pre.style.whiteSpace = 'pre-wrap';
  s4.append(pre);
  out.append(s4);
}

// ---- start ----------------------------------------------------------------------------------------
initThemeToggle($('theme') as HTMLButtonElement);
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
  run({ bench: { repeat: 3 } }).catch((e: unknown) => {
    const msg = e instanceof Error ? e.message : String(e);
    window.khmerophonParity.error = msg;
    document.body.dataset['state'] = 'error';
    status(`error: ${msg}`);
  });
} else {
  status('waiting for the test script…');
}
