/**
 * The Parity check view (playground/#parity): types every row of the eval TSVs into a fresh engine exactly like
 * tools/model/eval.py and shows the results in the shape of eval.json (window.khmerophonParity.result and the
 * JSON section).
 *
 *   #parity               runs docs/eval/*.tsv (served at <base>eval/) with the app's settings, the first time
 *                         the view opens; "Run again" runs it again
 *   ./?manual=1#parity    waits: scripts/parity.mjs and e2e.mjs call window.khmerophonParity.run({...})
 *   parity.html[?…]       old address: redirects to playground/[?…]#parity
 *
 * Everything runs in the page's one engine worker, on the model the Playground already loaded (EngineClient.call):
 * this page's thread never runs the model, so the page never freezes, and switching views never loads it again.
 * The worker runs the eval one row at a time in the typing queue, so typing in the Playground meanwhile still gets
 * its suggestions. Results do not depend on where the model runs.
 */
import { EngineClient } from './engine/client';
import type { BenchResult } from './engine/bench';
import type { EvalDoc, EvalFile, EvalRowResult } from './engine/evalrun';
import { segments } from './engine2/keys';
import { decodeUtf8 } from './engine2/text';
import type { LoadTimes } from './engine2/translator';
import { evalFileUrl } from './engine/paths';
import type { Top5Event } from './engine/typing-session';
import type { EngineSettings } from './engine/settings';
import type { P50P95 } from './engine/stats';
import { iconNode } from './ui/icon-dom';
import type { IconName } from './ui/icons';
import { describeLoad } from './ui/loading';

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
  /** the load of the model the run used (the page's engine worker); cold = the first real-model run of this page */
  load: LoadTimes & { cold: boolean };
}

declare global {
  interface Window {
    khmerophonParity?: {
      ready: boolean;
      run(opts?: ParityRunOptions): Promise<ParityRunResult>;
      result: ParityRunResult | null;
      error: string | null;
      /** the UI path: a second EngineClient (its own worker), typed key by key; top-5 checked against a direct engine */
      sessionCheck(sentences: string[], keyDelayMs?: number): Promise<SessionCheckResult>;
      /** diagnostics for parity failures: raw model calls on the loaded model (in the worker) */
      debug: {
        topK(text: string, k?: number, beams?: number): Promise<[string, number][]>;
        greedy(text: string): Promise<string>;
        encode(text: string): Promise<number[]>;
        logProbsAfter(text: string, prefixes: number[][]): Promise<number[][]>;
      };
    };
  }
}

/** The view's markup (docs/DESIGN.md §5, Parity check). */
const MARKUP = `
  <section class="run" aria-label="Run">
    <div class="run-head">
      <p id="run-badge" class="pill run-badge" data-state="waiting"><span class="dot"></span><span id="run-status" role="status">Starting…</span><span id="run-numbers" class="run-numbers" aria-hidden="true" hidden></span></p>
      <span id="run-meta" class="meta"></span>
      <span class="spacer"></span>
      <button id="run-again" class="btn secondary compact" type="button" disabled><span class="btn-label">Run again</span></button>
    </div>
    <dl class="stats">
      <div class="stat"><dt class="label">Rows</dt><dd id="stat-rows">–</dd></div>
      <div class="stat"><dt class="label">Top-1</dt><dd id="stat-top1">–</dd></div>
      <div class="stat"><dt class="label">Top-5</dt><dd id="stat-top5">–</dd></div>
      <div class="stat"><dt class="label">Greedy #1</dt><dd id="stat-quick">–</dd></div>
      <div class="stat"><dt class="label">CER top-1</dt><dd id="stat-cer">–</dd></div>
      <div class="stat"><dt class="label">Load total</dt><dd id="stat-load">–</dd></div>
    </dl>
    <p class="explainer">Types every row of <span class="mono">docs/eval/*.tsv</span> into a fresh engine, exactly like
      <span class="mono">tools/model/eval.py</span>, with the app's settings, on the model the Playground loaded;
      <span class="mono">npm&nbsp;run&nbsp;parity</span> compares the result with the Python eval.</p>
  </section>
  <div id="parity-out" class="sections"></div>`;

type RunState = 'waiting' | 'running' | 'done' | 'error';

/** A text file of this site; another origin is refused before any request (docs/SECURITY.md G4, ENGINE.md F-2). */
async function fetchText(url: string): Promise<string> {
  const u = new URL(url, location.href);
  if (u.origin !== location.origin) throw new Error(`same-origin files only: ${u.origin}`);
  const r = await fetch(u, { credentials: 'same-origin', redirect: 'error' }); // a redirect could leave the origin
  if (!r.ok) throw new Error(`${u.pathname}: HTTP ${r.status}`);
  return decodeUtf8(new Uint8Array(await r.arrayBuffer()));
}

async function evalFile(name: string): Promise<EvalFile> {
  return { file: `docs/eval/${name}`, text: await fetchText(evalFileUrl(name)) };
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

let mounted = false;

/**
 * Put the view into `host` (once per page) and start the first run unless ?manual=1. Later calls (the view
 * shown again) keep the result on screen.
 */
export function mountParity(host: HTMLElement, engine: EngineClient): void {
  if (mounted) return;
  mounted = true;
  host.innerHTML = MARKUP; // a constant: no typed or fetched text
  const $ = <T extends HTMLElement>(id: string): T => {
    const e = host.querySelector<T>(`#${id}`);
    if (!e) throw new Error(`#${id} is missing in the parity view`);
    return e;
  };
  const again = $<HTMLButtonElement>('run-again');
  again.prepend(iconNode('rotate-ccw'));
  let running = 0;
  let realRuns = 0;

  /**
   * The run's state, in words: the badge (#run-status inside it is the live region, changed only when the words
   * change). `numbers` (bytes, %) are shown beside it but not announced.
   */
  const setRun = (state: RunState, text: string, numbers = ''): void => {
    const badge = $('run-badge');
    badge.dataset['state'] = state;
    badge.className = `pill run-badge${state === 'done' ? ' ok' : state === 'error' ? ' bad' : ''}`;
    let lead: Element;
    if (state === 'done' || state === 'error') lead = iconNode(state === 'done' ? 'circle-check' : 'circle-alert');
    else { lead = document.createElement('span'); lead.className = 'dot'; }
    badge.firstElementChild!.replaceWith(lead);
    const words = $('run-status');
    if (words.textContent !== text) words.textContent = text;
    const nums = $('run-numbers');
    nums.textContent = numbers ? ` · ${numbers}` : '';
    nums.hidden = !numbers;
    document.body.dataset['parity'] = state;
    again.disabled = running > 0;
  };

  /** Until the model is ready: its loading stage in the badge (the playground's card has the detail). */
  const waitForModel = async (): Promise<void> => {
    if (engine.state.kind === 'failed') await engine.retry(); // Run again after a failed load = Retry
    const off = engine.subscribe((s) => {
      if (s.kind === 'loading' || s.kind === 'idle') {
        const w = describeLoad(s, Boolean(navigator.serviceWorker?.controller));
        setRun('running', `Waiting for the model: ${w.title.toLowerCase()}…`, w.numbers);
      }
    });
    try {
      await engine.ready();
    } finally {
      off();
    }
  };

  const run = async (opts: ParityRunOptions = {}): Promise<ParityRunResult> => {
    running++;
    try {
      setRun('running', opts.fake ? `Loading the fake model (${opts.fake})…` : 'Starting…');
      if (!opts.fake) await waitForModel();
      const realChat = opts.realChat ?? await evalFile('real_chat.tsv');
      const context = opts.context ?? await evalFile('context.tsv');
      const res = await engine.call('eval', {
        realChat, context, settings: opts.settings, bench: opts.bench ?? null,
        ...(opts.fake !== undefined ? { fake: opts.fake } : {}),
      }, (text) => setRun('running', text));
      const cold = opts.fake === undefined && realRuns++ === 0;
      const result: ParityRunResult = { doc: res.doc, bench: res.bench, load: { ...res.load, cold } };
      render(result, $);
      api.result = result;
      api.error = null;
      running--;
      setRun('done', 'Done');
      return result;
    } catch (e) {
      running--;
      const msg = e instanceof Error ? e.message : String(e);
      api.error = msg;
      setRun('error', `Failed: ${msg}`);
      throw e;
    }
  };

  const sessionCheck = async (sentences: string[], keyDelayMs = 120): Promise<SessionCheckResult> => {
    const seen: { quick: number; top5: Top5Event | null; error: Error | null } = { quick: 0, top5: null, error: null };
    const latest = (): Top5Event | null => seen.top5; // read through a call: the listener sets it meanwhile
    const client = new EngineClient({ // its own worker: the UI path from a clean start, apart from the playground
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
          const direct = await client.call('direct', { text: buffer }); // a fresh engine, app settings
          rows.push({ buffer, quickEvents: seen.quick, top5, direct, same: JSON.stringify(top5) === JSON.stringify(direct) });
          await client.commitBest();
        }
      }
      return { load: { totalMs: info.loadTimes.totalMs, warmupMs: info.warmupMs }, rows,
        latency: client.latency.summary(), keyDelayMs };
    } finally {
      client.terminate();
    }
  };

  const api: NonNullable<Window['khmerophonParity']> = {
    ready: true, run, result: null, error: null, sessionCheck,
    debug: {
      topK: (text, k = 5, beams = 5) => engine.call('topK', { text, k, beams }),
      greedy: (text) => engine.call('greedy', { text }),
      encode: (text) => engine.call('encode', { text }),
      logProbsAfter: (text, prefixes) => engine.call('logProbsAfter', { text, prefixes }),
    },
  };
  window.khmerophonParity = api;

  const auto = (): void => {
    run({ bench: { repeat: 3 } }).catch(() => { /* run() has shown the failure */ });
  };
  again.addEventListener('click', auto);
  if (new URLSearchParams(location.search).has('manual')) setRun('waiting', 'Waiting for the test script…');
  else auto();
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

/** A sub-label row inside a table (Speed: load / per key / decoder): a short label, then its words in sentence case. */
function group(label: string, span: number, words = ''): HTMLTableCellElement {
  const th = el('th', label, 'label');
  if (words) th.append(' ', el('span', words, 'sub'));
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

function render(r: ParityRunResult, $: <T extends HTMLElement>(id: string) => T): void {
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
  const model = doc.runtime['fake'] ? `fake model ${doc.runtime['fake']}`
    : doc.runtime['engine'] === 'v2 (kv)' ? 'KV-cache int8' : 'original int8'; // the model the playground loaded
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
    ['Row', 'Romanized', 'Expected', 'Top-1', { sr: 'Top-1 matches' }, 'Greedy #1', { sr: 'Greedy #1 matches' }, 'Top-5', 'ms'],
    list, ['mono', 'mono', 'km-cell', 'km-cell', 'mark', 'km-cell', 'mark', 'km-cell wide', 'num'],
  )]);

  // speed: load, then per key, then decoder calls
  const speed: Cell[][] = [
    [group('Load', 2, 'the page\'s model, loaded once')],
    [load.downloadBytes ? 'Fetch 4 model files + ONNX Runtime .wasm' : 'Fetch model files', ms(load.fetchMs)],
    ['Encoder session', ms(load.encoderSessionMs)],
    ['Decoder session', ms(load.decoderSessionMs)],
    ['Total', ms(load.totalMs)],
  ];
  if (bench) {
    speed.push(
      [group('Per key', 2, 'p50 / p95')],
      [`Letter key #1 (greedy), ${bench.letter_quick.n} keys`, pair(bench.letter_quick)],
      [`Letter key top-5 (beam), ${bench.letter_top5.n} keys`, pair(bench.letter_top5)],
      [`Space key #1, ${bench.space_quick.n} keys`, pair(bench.space_quick)],
      [`Space key top-5, ${bench.space_top5.n} keys`, pair(bench.space_top5)],
      ['Warm-up quick()', ms(bench.warmup_ms)],
      [group('Decoder calls', 2, 'mean')],
      ...Object.entries(bench.decoder_steps).map(([k, s]): Cell[] => [`Batch ${k}, ${s.calls} calls`, ms(s.mean_ms)]),
    );
  }
  const speedSec = section('gauge', 'Speed', 'this browser, 1 thread',
    [table(['Measure', 'ms'], speed, ['words', 'num'])]);

  // the whole result, collapsed
  const pre = el('pre', JSON.stringify(r, null, 1), 'json');
  pre.id = 'parity-json';
  const json = section('braces', 'JSON', 'shape of tools/model/out/eval.json', [pre], true);

  $('parity-out').replaceChildren(accuracy, rowsSec, speedSec, json);
}

