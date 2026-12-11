/**
 * Experiment panel (collapsible, secondary): beam size, chunk size, top-5 delay, greedy only, the owner's word lists
 * (English words: Khmer #1 / extra / off; preferred readings on / off; docs/ENGINE.md §2.16) (applied
 * live: a new engine session, empty chunk cache), per-key latency of this session (#1 and top-5,
 * p50/p95, samples, recent times as bars) and the model load time.
 *
 * From 1024px it is the right inspector: the top bar's #panel-toggle opens and closes it (the column goes away
 * when closed); below that it is a collapsible section after the workspace. Its three groups (settings, latency,
 * model load) are collapsible too; open or closed is remembered in this browser. As the inspector its left edge
 * drags wider or narrower (resize.ts).
 *
 * The Engine group (built here, first in the panel): the model of the engine (src/engine2), original or KV cache; a
 * change restarts the model in a fresh worker. A link opens the A/B view (#ab). The choice is kept in this browser
 * (engine/client.ts storedChoice).
 */
import { defaultsFor, type EngineChoice } from '../engine/client';
import type { LoadedInfo } from '../engine/protocol';
import type { EnglishMode } from '../engine2/lists';
import { KV_MODEL, MODEL_PINS } from '../engine2/pins';
import { DEFAULT_SETTINGS, type EngineSettings } from '../engine/settings';
import type { LatencyLog } from '../engine/stats';
import { drawBars } from './chart';
import { $, duration, megabytes } from './dom';
import { iconNode } from './icon-dom';
import type { OfflineState } from './offline';
import { initPanelResize } from './resize';

const PANEL_KEY = 'khmerophon.panel';
const GROUPS_KEY = 'khmerophon.inspector.closed';
const fmt = (x: number): string => (Number.isFinite(x) ? x.toFixed(1) : '–');

const ENGLISH_LABEL: Record<EnglishMode, string> = { first: 'English words as Khmer #1', extra: 'English words as an extra', off: 'English words off' };

/** The settings in a few words; the word lists (docs/ENGINE.md §2.16) only when they differ from the defaults. */
export function describe(s: EngineSettings): string {
  return [`${s.beams} beam${s.beams === 1 ? '' : 's'}`, `${s.chunkWords}-word chunks`,
    s.greedyOnly ? 'greedy only' : s.top5DelayMs === 0 ? `top-${s.k} as you type` : `top-${s.k} after ${s.top5DelayMs} ms`,
    ...(s.englishWords !== DEFAULT_SETTINGS.englishWords ? [ENGLISH_LABEL[s.englishWords]] : []),
    ...(s.preferred !== DEFAULT_SETTINGS.preferred ? [s.preferred ? 'preferred readings' : 'no preferred readings'] : []),
  ].join(' · ');
}

export class Panel {
  settings: EngineSettings = { ...DEFAULT_SETTINGS };
  private readonly latency: LatencyLog;
  private readonly onApply: (s: EngineSettings) => void;
  private readonly marks = { quick: [] as number[], top5: [] as number[] };
  private applyTimer: ReturnType<typeof setTimeout> | undefined;
  private drawQueued = false;
  private readonly details = $<HTMLDetailsElement>('panel');

  private engine: { choice: EngineChoice; onChange: (c: EngineChoice) => void } | null = null;
  /** the app defaults of the model in use (no top-5 pause with the KV-cache model) */
  private defaults: EngineSettings = { ...DEFAULT_SETTINGS };

  constructor(latency: LatencyLog, onApply: (s: EngineSettings) => void,
              engine?: { choice: EngineChoice; onChange: (c: EngineChoice) => void }) {
    this.latency = latency;
    this.onApply = onApply;
    if (engine) {
      this.engine = engine;
      this.defaults = defaultsFor(engine.choice);
      this.settings = { ...this.defaults };
      this.details.querySelector('.panel-body')?.prepend(this.engineGroup());
    }

    // open on wide screens by default, closed on phones; the choice is remembered in this browser
    let stored: string | null = null;
    try { stored = localStorage.getItem(PANEL_KEY); } catch { /* storage blocked */ }
    this.details.open = stored ? stored === 'open' : matchMedia('(min-width: 1024px)').matches;
    const toggle = document.getElementById('panel-toggle');
    const syncToggle = (): void => { toggle?.setAttribute('aria-expanded', String(this.details.open)); };
    this.details.addEventListener('toggle', () => {
      try { localStorage.setItem(PANEL_KEY, this.details.open ? 'open' : 'closed'); } catch { /* ignore */ }
      syncToggle();
      if (this.details.open) this.drawLatency();
    });
    toggle?.addEventListener('click', () => {
      this.details.open = !this.details.open;
      // below 1024px the panel is a section under the workspace: bring it into view
      if (this.details.open && !matchMedia('(min-width: 1024px)').matches) {
        this.details.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
      }
    });
    syncToggle();
    initPanelResize(this.details);

    let closed: string[] = [];
    try { closed = JSON.parse(localStorage.getItem(GROUPS_KEY) ?? '[]') as string[]; } catch { /* storage blocked or bad value */ }
    const groups = [...this.details.querySelectorAll<HTMLDetailsElement>('details.panel-sec')];
    for (const g of groups) {
      g.open = !closed.includes(g.dataset['group'] ?? '');
      g.addEventListener('toggle', () => {
        const now = groups.filter((x) => !x.open).map((x) => x.dataset['group'] ?? '');
        try { localStorage.setItem(GROUPS_KEY, JSON.stringify(now)); } catch { /* ignore */ }
      });
    }

    for (const st of document.querySelectorAll<HTMLElement>('.stepper')) {
      const key = st.dataset['key'] as 'beams' | 'chunkWords';
      const min = Number(st.dataset['min']);
      const max = Number(st.dataset['max']);
      st.addEventListener('click', (e) => {
        const b = (e.target as HTMLElement).closest('button');
        if (!b || b.disabled) return;
        const v = Math.min(max, Math.max(min, this.settings[key] + Number(b.dataset['step'])));
        if (v !== this.settings[key]) this.change({ [key]: v }, 250);
      });
    }
    const delay = $<HTMLInputElement>('delay');
    delay.addEventListener('input', () => { $('delay-out').textContent = `${delay.value} ms`; });
    delay.addEventListener('change', () => this.change({ top5DelayMs: Number(delay.value) }, 0));
    const greedy = $<HTMLInputElement>('greedy');
    greedy.addEventListener('change', () => this.change({ greedyOnly: greedy.checked }, 0));
    // the owner's word lists (docs/ENGINE.md §2.16): where English words go, and the preferred readings
    $('english-words').addEventListener('change', (e) => {
      const v = (e.target as HTMLInputElement).value as EnglishMode;
      if (v !== this.settings.englishWords) this.change({ englishWords: v }, 0);
    });
    const preferred = $<HTMLInputElement>('preferred');
    preferred.addEventListener('change', () => this.change({ preferred: preferred.checked }, 0));
    $('defaults').addEventListener('click', () => this.change({ ...this.defaults }, 0));
    $('lat-reset').addEventListener('click', () => {
      this.latency.clear();
      this.marks.quick.length = 0;
      this.marks.top5.length = 0;
      this.drawLatency();
    });
    this.renderSettings();
    this.drawLatency();
  }

  /** The Engine group: two radio groups in the segmented style and the A/B link (DOM only, no markup strings). */
  private engineGroup(): HTMLDetailsElement {
    const kv = Boolean(MODEL_PINS[KV_MODEL]?.inBuild);
    const box = document.createElement('details');
    box.className = 'panel-sec';
    box.dataset['group'] = 'engine';
    box.open = true;
    const summary = document.createElement('summary');
    const h = document.createElement('h2');
    h.id = 'eng-h';
    const title = document.createElement('span');
    title.textContent = 'Engine';
    const meta = document.createElement('span');
    meta.className = 'meta';
    meta.textContent = 'restarts the model';
    h.append(iconNode('cpu'), title, ' ', meta);
    summary.append(h, iconNode('chevron-down', 'chevron'));
    const body = document.createElement('div');
    body.className = 'sec-body';
    const radios = (name: string, legend: string, options: [string, string][]): HTMLFieldSetElement => {
      const row = document.createElement('fieldset');
      row.className = 'setting engine-row';
      const lg = document.createElement('legend');
      lg.className = 'sr-only';
      lg.textContent = legend;
      const lab = document.createElement('span');
      lab.textContent = legend;
      lab.setAttribute('aria-hidden', 'true');
      const seg = document.createElement('span');
      seg.className = 'segmented engine-pick';
      for (const [value, text] of options) {
        const input = document.createElement('input');
        input.type = 'radio';
        input.name = name;
        input.value = value;
        input.id = `${name}-${value}`;
        const l = document.createElement('label');
        l.htmlFor = input.id;
        l.textContent = text;
        seg.append(input, l);
      }
      row.append(lg, lab, seg);
      return row;
    };
    const modelRow = radios('model-pick', 'Model', [['original', 'Original'], ['kv', 'KV cache']]);
    const note = document.createElement('p');
    note.id = 'engine-note';
    note.className = 'meta engine-note';
    const foot = document.createElement('div');
    foot.className = 'sec-foot';
    const ab = document.createElement('a');
    ab.className = 'btn secondary compact';
    ab.href = '#ab';
    const abLabel = document.createElement('span');
    abLabel.className = 'btn-label';
    abLabel.textContent = 'Compare A/B';
    ab.append(iconNode('gauge'), abLabel);
    foot.append(ab);
    body.append(modelRow, note, foot);
    box.append(summary, body);

    const render = (): void => {
      const c = this.engine!.choice;
      for (const r of modelRow.querySelectorAll('input')) {
        r.checked = r.value === c.model;
        r.disabled = r.value === 'kv' && !kv;
      }
      note.textContent = `${c.model === 'kv' ? 'KV-cache' : 'Original'} model; every model file is checked (size + SHA-256) before it loads.`
        + (kv ? '' : ' This build has no KV-cache model.');
    };
    const pick = (): void => {
      const model = kv && modelRow.querySelector<HTMLInputElement>('input:checked')?.value === 'kv' ? 'kv' : 'original';
      const next: EngineChoice = { engine: 'new', model };
      if (next.model === this.engine!.choice.model) return;
      this.engine!.choice = next;
      // a setting still at the old model's default takes the new one's (top-5 pause: 0 with KV, else 200);
      // a value the visitor chose stays
      const before = this.defaults;
      this.defaults = defaultsFor(next);
      for (const k of Object.keys(before) as (keyof EngineSettings)[]) {
        if (this.settings[k] === before[k]) (this.settings as unknown as Record<string, unknown>)[k] = this.defaults[k];
      }
      this.renderSettings();
      render();
      this.engine!.onChange(next);
    };
    modelRow.addEventListener('change', pick);
    render();
    return box;
  }

  private change(patch: Partial<EngineSettings>, debounceMs: number): void {
    this.settings = { ...this.settings, ...patch };
    this.renderSettings();
    clearTimeout(this.applyTimer);
    this.applyTimer = setTimeout(() => {
      this.marks.quick.push(this.latency.quick.length);
      this.marks.top5.push(this.latency.top5.length);
      this.onApply({ ...this.settings });
    }, debounceMs);
  }

  private renderSettings(): void {
    const s = this.settings;
    for (const st of document.querySelectorAll<HTMLElement>('.stepper')) {
      const key = st.dataset['key'] as 'beams' | 'chunkWords';
      const v = s[key];
      st.querySelector('output')!.textContent = String(v);
      const [minus, plus] = st.querySelectorAll('button');
      minus!.disabled = v <= Number(st.dataset['min']) || (key === 'beams' && s.greedyOnly);
      plus!.disabled = v >= Number(st.dataset['max']) || (key === 'beams' && s.greedyOnly);
      st.classList.toggle('changed', v !== this.defaults[key]);
    }
    const delay = $<HTMLInputElement>('delay');
    delay.value = String(s.top5DelayMs);
    delay.disabled = s.greedyOnly;
    $('delay-out').textContent = `${s.top5DelayMs} ms`;
    $<HTMLInputElement>('greedy').checked = s.greedyOnly;
    for (const r of $('english-words').querySelectorAll<HTMLInputElement>('input')) r.checked = r.value === s.englishWords;
    $<HTMLInputElement>('preferred').checked = s.preferred;
    this.glance();
  }

  /** The worker confirmed the settings (new session). */
  applied(s: EngineSettings): void {
    const isDefault = (Object.keys(this.defaults) as (keyof EngineSettings)[]).every((k) => s[k] === this.defaults[k]);
    const a = $('applied');
    a.textContent = `In use: ${describe(s)}${isDefault ? ' (app defaults)' : ''}`;
    a.classList.toggle('changed', !isDefault);
  }

  /** A new #1 or top-5 time arrived. */
  sample(): void {
    if (this.drawQueued) return;
    this.drawQueued = true;
    requestAnimationFrame(() => { this.drawQueued = false; this.drawLatency(); });
  }

  private drawLatency(): void {
    const { quick, top5 } = this.latency.summary();
    const row = (id: string, n: number, p50: number, p95: number, last: number | undefined): void => {
      const cells = $(id).querySelectorAll('td');
      cells[0]!.textContent = String(n);
      cells[1]!.textContent = fmt(p50);
      cells[2]!.textContent = fmt(p95);
      cells[3]!.textContent = last === undefined ? '–' : fmt(last);
    };
    row('lat-quick', quick.n, quick.p50, quick.p95, this.latency.quick.at(-1));
    row('lat-top5', top5.n, top5.p50, top5.p95, this.latency.top5.at(-1));
    this.glance();
    if (!this.details.open) return;
    const qMax = drawBars($('chart-quick'), { samples: this.latency.quick, slots: 60, p50: quick.p50, p95: quick.p95,
      marks: this.marks.quick, barClass: 'bar-quick', label: '#1 time per key' });
    const tMax = drawBars($('chart-top5'), { samples: this.latency.top5, slots: 30, p50: top5.p50, p95: top5.p95,
      marks: this.marks.top5, barClass: 'bar-top5', label: 'Top-5 time per pause' });
    $('chart-quick-max').textContent = `axis ${qMax} ms`;
    $('chart-top5-max').textContent = `axis ${tMax} ms`;
  }

  /**
   * The status bar's glance: the settings, then the p50s, two items. Each shows whole or not at all, never cut, the
   * latency first to go (style.css), so typing (which adds the p50s) never takes the settings away.
   */
  private glance(): void {
    const { quick, top5 } = this.latency.summary();
    const g = $('panel-glance');
    g.textContent = describe(this.settings);
    g.title = g.textContent;
    const parts: string[] = [];
    if (quick.n) parts.push(`#1 ${fmt(quick.p50)} ms`);
    if (top5.n) parts.push(`top-5 ${fmt(top5.p50)} ms`);
    const l = $('latency-glance');
    l.textContent = parts.length ? `p50 ${parts.join(' · ')}` : '';
    l.title = l.textContent;
    l.hidden = parts.length === 0;
  }

  /** Model load breakdown: a stacked bar and a table. */
  loaded(info: LoadedInfo, readyAtMs: number, fromCache: boolean): void {
    const t = info.loadTimes;
    const steps: [string, number, string][] = [
      ['Fetch model files', t.fetchMs, 'c1'],
      ['Encoder session (incl. ONNX Runtime start)', t.encoderSessionMs, 'c2'],
      ['Decoder session', t.decoderSessionMs, 'c3'],
      ['Tokenizer + abbreviations', t.parseMs, 'c4'],
      ['Warm-up (first run)', info.warmupMs, 'c5'],
    ];
    const total = t.totalMs + info.warmupMs;
    $('load-total').textContent = duration(total);
    const stack = $('load-stack');
    stack.replaceChildren(...steps.map(([name, v, c]) => {
      const s = document.createElement('span');
      s.className = c;
      s.style.flexGrow = String(Math.max(v, 0.001));
      s.title = `${name}: ${duration(v)}`;
      return s;
    }));
    const body = $('load-table').querySelector('tbody')!;
    // the engine checks every model file (size + SHA-256) as it arrives, overlapping the download
    const verifyMs = (t as { verifyMs?: number }).verifyMs;
    const check = verifyMs === undefined ? [] : [['Model check, size + SHA-256 (during fetch)', verifyMs, ''] as const];
    body.replaceChildren(...[...steps, ...check, ['Total in the model thread', total, ''] as const,
      ['Ready after page open', readyAtMs, ''] as const].map(([name, v, c]) => {
      const tr = document.createElement('tr');
      const th = document.createElement('th');
      if (c) { const i = document.createElement('i'); i.className = `swatch ${c}`; th.append(i); }
      th.append(name);
      const td = document.createElement('td');
      td.textContent = v.toFixed(0);
      tr.append(th, td);
      return tr;
    }));
    $('load-note').textContent = `ONNX Runtime Web ${info.ortVersion}, WebAssembly, 1 thread · ` +
      `${megabytes(t.bytes)} model files from ${fromCache ? 'the offline copy' : 'the network'} · ` +
      `${info.abbreviations} abbreviations · your word lists: ${info.lists.english} English, ${info.lists.preferred} preferred`;
  }

  offline(s: OfflineState): void {
    const d = $('offline-detail');
    switch (s.kind) {
      case 'unsupported': d.textContent = `Offline copy: off (${s.reason}).`; break;
      case 'installing': d.textContent = 'Offline copy: saving the site and the model in this browser…'; break;
      case 'ready': d.textContent = `Offline copy: ready · ${megabytes(s.bytes)} in ${s.files} files · version ${s.version}`; break;
      case 'update': d.textContent = 'Offline copy: a new version is ready (Update button at the top).'; break;
      case 'error': d.textContent = `Offline copy: failed (${s.message}).`; break;
    }
  }
}
