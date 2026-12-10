/**
 * A/B view (#ab, docs/PLAN.md W2, docs/ENGINE.md §3, owner decision E-6): one input typed into the engine with
 * two models side by side.
 *
 *   A  the engine (src/engine2) + original int8 model
 *   B  the engine + KV-cache model (the site's default since 1f1096f); when this build has no KV model
 *      (KHMEROPHON_KV=0, or no export) only A runs and the view says so
 *
 * Each side is its own EngineClient (its own worker), started when Compare is pressed and stopped when the view is
 * left (views rule: nothing it opens stays active outside it). The two run one after the other, never at the same
 * time, so their timings do not share the CPU. Per side: the eval procedure on the one row (#1 while typing, #1
 * after a pause, top-5) and the bench method per letter key (p50 / p95 over the keys, median of 3 passes).
 * Nothing typed leaves the page: the input goes to the two workers only and is never stored.
 *
 * Our own code.
 */
import type { BenchResult } from '../engine/bench';
import { EngineClient, type EngineChoice } from '../engine/client';
import type { EvalRowResult } from '../engine/evalrun';
import type { LoadedInfo } from '../engine/protocol';
import { KV_MODEL, MODEL_PINS } from '../engine2/pins';
import { niceMax } from './chart';
import { iconNode } from './icon-dom';
import type { IconName } from './icons';

const SAMPLE = 'nh jg tv sala rean jea muy mit pheak';
const PASSES = 3;

interface SideSpec { key: 'a' | 'b'; title: string; choice: EngineChoice }
interface SideResult {
  spec: SideSpec;
  row: EvalRowResult;
  bench: BenchResult;
  info: LoadedInfo;
}

/** Read-only hook for the e2e test: states and numbers, never the typed input. */
export interface AbHook {
  state: 'idle' | 'running' | 'done' | 'error';
  kvInBuild: boolean;
  sides: { key: string; engine: string; model: string; same?: boolean; quickP50?: number; top5P50?: number }[];
  workers(): number;
  error: string | null;
}

declare global {
  interface Window { khmerophonAb?: AbHook }
}

export function kvInBuild(): boolean {
  return Boolean(MODEL_PINS[KV_MODEL]?.inBuild);
}

function sides(): SideSpec[] {
  const kv = kvInBuild();
  return [
    { key: 'a', title: 'A · original model', choice: { engine: 'new', model: 'original' } },
    ...(kv ? [{ key: 'b' as const, title: 'B · KV-cache model', choice: { engine: 'new' as const, model: 'kv' as const } }] : []),
  ];
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, cls?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (cls) e.className = cls;
  return e;
}

const ms = (x: number | undefined): string => (x !== undefined && Number.isFinite(x) ? x.toFixed(1) : '–');
const km = (s: string): HTMLElement => {
  const e = s ? el('span', s) : el('span', '(empty)', 'empty');
  if (s) e.lang = 'km';
  return e;
};
const list = (xs: readonly string[]): HTMLElement => {
  const ol = el('ol', undefined, 'cands');
  ol.lang = 'km';
  for (const x of xs) ol.append(el('li', x));
  return ol;
};
/** Same / Differs: icon + word, never colour alone. */
const verdict = (same: boolean): HTMLElement => {
  const b = el('span', undefined, same ? 'pill ok' : 'pill bad');
  b.append(iconNode(same ? 'check' : 'x'), same ? 'Same' : 'Differs');
  return b;
};

function section(icon: IconName, title: string, meta: string, body: Node[]): HTMLElement {
  const head = el('div', undefined, 'section-head');
  head.append(iconNode(icon), el('h2', title, 'label'), el('span', meta, 'meta'));
  const box = el('section', undefined, 'section');
  const inner = el('div', undefined, 'section-body');
  inner.append(...body);
  box.append(head, inner);
  return box;
}

function table(head: string[], rows: (string | Node)[][], cls: string[] = []): HTMLElement {
  const wrap = el('div', undefined, 'table-wrap');
  const t = el('table', undefined, 'data-table');
  const tr = el('tr');
  head.forEach((h, i) => {
    const th = el('th', h);
    th.scope = 'col';
    if (cls[i]) th.className = cls[i]!;
    tr.append(th);
  });
  t.createTHead().append(tr);
  const body = t.createTBody();
  for (const r of rows) {
    const row = el('tr');
    r.forEach((c, i) => {
      const cell = i === 0 ? el('th') : el('td');
      if (i === 0) (cell as HTMLTableCellElement).scope = 'row';
      cell.append(c);
      if (cls[i]) cell.className = cls[i]!;
      row.append(cell);
    });
    body.append(row);
  }
  wrap.append(t);
  return wrap;
}

/** p50 / p95 bars for #1 and top-5 of both sides, one scale (inline SVG, colours from CSS). */
function chart(results: SideResult[]): HTMLElement {
  const NS = 'http://www.w3.org/2000/svg';
  const rows = results.flatMap((r) => [
    { label: `${r.spec.key.toUpperCase()} #1`, p50: r.bench.letter_quick.p50, p95: r.bench.letter_quick.p95 },
    { label: `${r.spec.key.toUpperCase()} top-5`, p50: r.bench.letter_top5.p50, p95: r.bench.letter_top5.p95 },
  ]);
  const top = niceMax(Math.max(10, ...rows.map((r) => (Number.isFinite(r.p95) ? r.p95 : 0))));
  const W = 400;
  const LABEL = 70;
  const BAR = 10;
  const ROW = 30;
  const H = rows.length * ROW + 18;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'ab-chart');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `Per-key time, p50 and p95 in ms, axis 0 to ${top} ms`);
  const add = (name: string, attrs: Record<string, string | number>, text?: string): void => {
    const e = document.createElementNS(NS, name);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
    if (text !== undefined) e.textContent = text;
    svg.append(e);
  };
  const x = (v: number): number => LABEL + (Math.min(Number.isFinite(v) ? v : 0, top) / top) * (W - LABEL - 8);
  rows.forEach((r, i) => {
    const y = i * ROW + 4;
    add('text', { x: 0, y: y + BAR + 2, class: 'ab-chart-label' }, r.label);
    add('rect', { x: LABEL, y, width: Math.max(1, x(r.p50) - LABEL), height: BAR, class: i % 2 ? 'ab-bar-top5' : 'ab-bar-quick' });
    add('rect', { x: LABEL, y: y + BAR + 2, width: Math.max(1, x(r.p95) - LABEL), height: BAR / 2, class: 'ab-bar-p95' });
  });
  add('line', { x1: LABEL, x2: W - 8, y1: H - 14, y2: H - 14, class: 'ab-axis' });
  add('text', { x: LABEL, y: H - 2, class: 'ab-chart-label' }, '0');
  add('text', { x: W - 8, y: H - 2, class: 'ab-chart-label', 'text-anchor': 'end' }, `${top} ms`);
  const fig = el('figure', undefined, 'ab-figure');
  const cap = el('figcaption', undefined, 'legend');
  const k1 = el('i', undefined, 'swatch ab-key-quick');
  const k2 = el('i', undefined, 'swatch ab-key-top5');
  const k3 = el('i', undefined, 'swatch ab-key-p95');
  cap.append(k1, '#1 p50 ', k2, 'top-5 p50 ', k3, 'p95 (thin bar)');
  fig.append(svg, cap);
  return fig;
}

const MARKUP_IDS = ['ab-input', 'ab-run', 'ab-status', 'ab-out', 'ab-note'] as const;

let mounted = false;
let active: EngineClient[] = [];
let generation = 0;
/** Rejects the waits of the run in progress when the view is left (a stopped worker answers nothing). */
let stopRun: ((e: Error) => void) | null = null;

/** Leaving the view: its engines stop (their workers and models go). Results stay on screen. */
export function leaveAb(): void {
  generation++;
  stopRun?.(new Error('stopped'));
  stopRun = null;
  for (const c of active) c.terminate();
  active = [];
  const hook = window.khmerophonAb;
  if (hook && hook.state === 'running') { hook.state = 'idle'; hook.error = null; }
  const status = document.getElementById('ab-status');
  if (status && document.body.dataset['ab'] === 'running') {
    status.textContent = 'Stopped: the view was left. Press Compare to run again.';
    document.body.dataset['ab'] = 'idle';
  }
  const run = document.getElementById('ab-run') as HTMLButtonElement | null;
  if (run) run.disabled = false;
}

export function mountAb(host: HTMLElement): void {
  if (mounted) return;
  mounted = true;
  const hook: AbHook = { state: 'idle', kvInBuild: kvInBuild(), sides: [], workers: () => active.length, error: null };
  window.khmerophonAb = hook;

  // static structure, built with the DOM (no markup strings)
  const head = el('section', undefined, 'run');
  head.setAttribute('aria-label', 'Input');
  const form = el('form', undefined, 'ab-form');
  const label = el('label', 'Romanized Khmer', 'label');
  label.htmlFor = 'ab-input';
  const input = el('input', undefined, 'ab-input');
  input.id = 'ab-input';
  input.type = 'text';
  input.value = SAMPLE;
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.setAttribute('autocapitalize', 'off');
  const run = el('button', undefined, 'btn primary compact');
  run.id = 'ab-run';
  run.type = 'submit';
  run.append(iconNode('gauge'), el('span', 'Compare', 'btn-label'));
  form.append(label, input, run);
  const status = el('p', 'Press Compare: each side loads its model, then types the input one key at a time.', 'meta');
  status.id = 'ab-status';
  status.setAttribute('role', 'status');
  const note = el('p', undefined, 'explainer');
  note.id = 'ab-note';
  note.append(kvInBuild()
    ? 'A = the engine with the original int8 model, B = the same engine with the KV-cache model. '
    : 'This build has no KV-cache model (built with KHMEROPHON_KV=0, or without the export; locally: bash tools/model/run_export.sh, npm run model, then build again). Only A runs: the engine with the original int8 model. ',
  'Per key = the bench method (each letter key: #1, then top-5, no pause), median of 3 passes. The sides run one after the other. Nothing you type is stored or sent.');
  head.append(form, status, note);
  const out = el('div', undefined, 'sections');
  out.id = 'ab-out';
  host.replaceChildren(head, out);
  for (const id of MARKUP_IDS) if (!host.querySelector(`#${id}`)) throw new Error(`#${id} is missing in the A/B view`);

  const setStatus = (state: AbHook['state'], text: string): void => {
    hook.state = state;
    document.body.dataset['ab'] = state;
    if (status.textContent !== text) status.textContent = text;
    run.disabled = state === 'running';
  };

  const runSide = async (spec: SideSpec, text: string, gen: number, stopped: Promise<never>): Promise<SideResult> => {
    const client = new EngineClient({}, spec.choice);
    active.push(client);
    try {
      setStatus('running', `${spec.title}: loading…`);
      const info = await Promise.race([client.load({}), stopped]);
      if (gen !== generation) throw new Error('stopped');
      setStatus('running', `${spec.title}: typing…`);
      const res = await client.call('eval', {
        realChat: { file: 'web/src/ui/ab.ts#input', text: `sing\texpected\n${text}\t-\n` },
        context: { file: 'web/src/ui/ab.ts#none', text: 'sing\texpected\tambiguous\n' },
        bench: { repeat: PASSES },
      });
      const row = res.doc.real_chat.rows[0];
      if (!row || !res.bench) throw new Error('the engine gave no result');
      return { spec, row, bench: res.bench, info };
    } finally {
      client.terminate();
      active = active.filter((c) => c !== client);
    }
  };

  const render = (rs: SideResult[]): void => {
    const two = rs.length === 2; // one side when the build has no KV model
    const cols = rs.map((r) => r.spec.key.toUpperCase());
    const same = (f: (r: SideResult) => string): boolean => rs.every((r) => f(r) === f(rs[0]!));
    const sameQuick = same((r) => r.row.quick);
    const sameTop1 = same((r) => r.row.top1);
    const sameTop5 = same((r) => JSON.stringify(r.row.candidates));
    const mark = (ok: boolean): (string | Node)[] => (two ? [verdict(ok)] : []);
    const pair = (p: { p50: number; p95: number }): string => `${ms(p.p50)} / ${ms(p.p95)}`;
    const outputs = table(['', ...cols, ...(two ? [''] : [])], [
      ['#1 while typing', ...rs.map((r) => km(r.row.quick)), ...mark(sameQuick)],
      ['#1 after a pause', ...rs.map((r) => km(r.row.top1)), ...mark(sameTop1)],
      ['Top-5', ...rs.map((r) => list(r.row.candidates)), ...mark(sameTop5)],
    ], ['words', ...rs.map(() => 'km-cell wide'), 'mark']);
    const load = (i: LoadedInfo): string => ms(i.loadTimes.totalMs + i.warmupMs);
    const verify = (i: LoadedInfo): string => {
      const v = (i.loadTimes as { verifyMs?: number }).verifyMs;
      return v === undefined ? '–' : `${ms(v)} ms`;
    };
    const speed = table(['Per key, ms', ...cols.map((c) => `${c} p50 / p95`)], [
      [`#1 (${rs[0]!.bench.letter_quick.n} letter keys)`, ...rs.map((r) => pair(r.bench.letter_quick))],
      ['Top-5', ...rs.map((r) => pair(r.bench.letter_top5))],
      ['Model load (model thread, ms)', ...rs.map((r) => load(r.info))],
      ['Model check (size + SHA-256)', ...rs.map((r) => verify(r.info))],
    ], ['words', ...rs.map(() => 'num')]);
    const differ = [sameQuick, sameTop1, sameTop5].filter((x) => !x).length;
    out.replaceChildren(
      section('table', 'Outputs', two ? `${differ} of 3 differ` : 'A only: no KV-cache model in this build', [outputs]),
      section('gauge', 'Speed', 'p50 / p95', [speed, chart(rs)]),
    );
    hook.sides = rs.map((r) => ({ key: r.spec.key, engine: r.spec.choice.engine, model: r.spec.choice.model,
      same: sameQuick && sameTop1 && sameTop5, quickP50: r.bench.letter_quick.p50, top5P50: r.bench.letter_top5.p50 }));
  };

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = input.value.replace(/[\t\r\n]+/g, ' ').trim();
    if (!text) { setStatus('idle', 'Type some romanized Khmer first.'); input.focus(); return; }
    const gen = ++generation;
    const stopped = new Promise<never>((_, reject) => { stopRun = reject; });
    stopped.catch(() => { /* the view was left */ });
    void (async () => {
      try {
        const results: SideResult[] = [];
        for (const spec of sides()) results.push(await runSide(spec, text, gen, stopped));
        if (gen !== generation) return;
        render(results);
        stopRun = null;
        hook.error = null;
        setStatus('done', 'Done. The engines were stopped again.');
      } catch (err) {
        if (gen !== generation) return; // the view was left: leaveAb() said so
        hook.error = err instanceof Error ? err.message : String(err);
        setStatus('error', `Failed: ${hook.error}`);
      }
    })();
  });
}
