/**
 * The model's loading state, in words and stages (docs/DESIGN.md §6 "Loading card"; Kalofon Progress + StageList):
 *
 *   Download → Build sessions → Warm up → Ready      (failed: the stage that failed, the message, Retry)
 *
 * `describeLoad()` turns the engine's state into the words both places use: the card at the top of the workspace
 * (`.loading-line`, while loading or failed) and the status bar's `#model-status`. The download shows bytes and a
 * percentage when every file has a Content-Length, otherwise bytes only with a moving bar (never a made-up number);
 * building and warming up have no percentage, so their bar moves without one. Reduced motion: the moving bar is a
 * still, dim full bar (styles/loading.css). Typing works the whole time (Latin goes in as typed until ready).
 */
import type { EngineState } from '../engine/client';
import { duration } from './dom';
import { iconNode } from './icon-dom';

export type LoadStage = 'download' | 'build' | 'warmup' | 'ready';
const STAGES: readonly { id: LoadStage; label: string }[] = [
  { id: 'download', label: 'Download' },
  { id: 'build', label: 'Build sessions' },
  { id: 'warmup', label: 'Warm up' },
  { id: 'ready', label: 'Ready' },
];

export interface LoadWords {
  stage: LoadStage;
  failed: boolean;
  /** "Downloading the model", "Building sessions", "Model ready in 812 ms", "Model failed to load" */
  title: string;
  /** mono numbers beside the title: "12.3 / 33.3 MB · 37%"; "" when there are none */
  numbers: string;
  /** 0..100, or null: no honest percentage for this stage (moving bar) */
  value: number | null;
  /** the failure message */
  message: string;
}

const mb = (b: number): string => (b / 1e6).toFixed(1);

/** The words for a state. `fromCache`: the page is controlled by the service worker (files from the offline copy). */
export function describeLoad(s: EngineState, fromCache: boolean, lastStage: LoadStage = 'download'): LoadWords {
  const base = { failed: false, numbers: '', value: null, message: '' };
  switch (s.kind) {
    case 'idle':
      return { ...base, stage: 'download', title: 'Starting the model' };
    case 'ready': {
      const ms = s.info.loadTimes.totalMs + s.info.warmupMs;
      return { ...base, stage: 'ready', title: `Model ready in ${duration(ms)}`, value: 100 };
    }
    case 'failed':
      return { ...base, stage: lastStage, failed: true, title: 'Model failed to load', message: s.message };
    case 'loading': {
      const p = s.progress;
      if (!p) return { ...base, stage: 'download', title: fromCache ? 'Opening the offline copy' : 'Starting the model' };
      if (p.stage === 'download') {
        const pct = p.total ? Math.min(100, (100 * p.loaded) / p.total) : null;
        const numbers = p.total ? `${mb(p.loaded)} / ${mb(p.total)} MB · ${Math.floor(pct!)}%` : `${mb(p.loaded)} MB`;
        return { ...base, stage: 'download', title: fromCache ? 'Loading from the offline copy' : 'Downloading the model',
          numbers, value: pct };
      }
      if (p.stage === 'build') {
        return { ...base, stage: 'build', title: 'Building sessions', numbers: p.part === 'encoder' ? 'encoder' : 'decoder' };
      }
      return { ...base, stage: 'warmup', title: 'Warming up' };
    }
  }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/**
 * The card. It takes the place of the page's static `.loading-line` (shown before any script runs), or goes first
 * in the workspace if the page has none. Not a live region: `#model-status` in the status bar announces the stages.
 */
export class LoadCard {
  readonly el: HTMLElement;
  private readonly title = el('span', 'load-title');
  private readonly hint = el('span', 'load-hint', 'you can type already');
  private readonly numbers = el('span', 'load-numbers');
  private readonly retry: HTMLButtonElement;
  private readonly track = el('div', 'progress-track');
  private readonly fill = el('div', 'progress-fill');
  private readonly items = new Map<LoadStage, { li: HTMLLIElement; state: HTMLSpanElement }>();
  private readonly message = el('p', 'load-message');

  constructor(onRetry: () => void) {
    const card = el('div', 'loading-line load-card');
    card.id = 'load-card';
    card.setAttribute('role', 'group');
    card.setAttribute('aria-label', 'Model loading');

    const head = el('div', 'load-head');
    const status = el('span', 'status');
    status.dataset['state'] = 'loading';
    status.append(this.title);
    this.retry = el('button', 'btn secondary compact load-retry');
    this.retry.type = 'button';
    this.retry.id = 'load-retry';
    this.retry.append(iconNode('rotate-ccw'), el('span', 'btn-label', 'Retry'));
    this.retry.hidden = true;
    this.retry.addEventListener('click', onRetry);
    head.append(status, this.hint, el('span', 'spacer'), this.numbers, this.retry);

    this.track.setAttribute('role', 'progressbar');
    this.track.setAttribute('aria-label', 'Model loading');
    this.track.setAttribute('aria-valuemin', '0');
    this.track.setAttribute('aria-valuemax', '100');
    this.track.append(this.fill);

    const list = el('ol', 'load-stages');
    list.setAttribute('aria-label', 'Loading stages');
    for (const s of STAGES) {
      const li = el('li', 'load-stage');
      const state = el('span', 'sr-only');
      li.append(el('span', 'load-mark'), el('span', 'load-label', s.label), state);
      list.append(li);
      this.items.set(s.id, { li, state });
    }
    this.message.hidden = true;
    card.append(head, this.track, list, this.message);
    this.el = card;

    const old = document.querySelector('.loading-line');
    if (old) old.replaceWith(card);
    else document.querySelector('.workspace')?.prepend(card);
  }

  render(w: LoadWords): void {
    const card = this.el;
    card.dataset['stage'] = w.stage;
    card.dataset['state'] = w.failed ? 'failed' : w.stage === 'ready' ? 'ready' : 'loading';
    const status = card.querySelector<HTMLElement>('.status')!;
    status.dataset['state'] = w.failed ? 'failed' : w.stage === 'ready' ? 'ready' : 'loading';
    this.title.textContent = w.title;
    this.hint.hidden = w.failed || w.stage === 'ready';
    this.numbers.textContent = w.numbers;
    this.numbers.hidden = !w.numbers;
    this.retry.hidden = !w.failed;
    this.message.hidden = !w.failed;
    this.message.textContent = w.failed ? `${w.message}. Latin goes in as typed until the model loads.` : '';

    const indeterminate = !w.failed && w.value === null;
    this.track.classList.toggle('indeterminate', indeterminate);
    this.track.hidden = w.failed;
    if (w.value === null) {
      this.track.removeAttribute('aria-valuenow');
      this.fill.style.removeProperty('width');
    } else {
      this.track.setAttribute('aria-valuenow', String(Math.round(w.value)));
      this.fill.style.width = `${w.value}%`;
    }
    this.track.setAttribute('aria-valuetext', w.numbers ? `${w.title}, ${w.numbers}` : w.title);

    const at = STAGES.findIndex((s) => s.id === w.stage);
    STAGES.forEach((s, i) => {
      const { li, state } = this.items.get(s.id)!;
      const st = w.stage === 'ready' || i < at ? 'done' : i === at ? (w.failed ? 'failed' : 'current') : 'pending';
      li.dataset['state'] = st;
      state.textContent = `, ${st === 'current' ? 'in progress' : st}`;
      if (st === 'current') li.setAttribute('aria-current', 'step');
      else li.removeAttribute('aria-current');
      const mark = li.querySelector('.load-mark')!;
      mark.replaceChildren(...(st === 'done' ? [iconNode('check')] : st === 'failed' ? [iconNode('circle-alert')] : []));
    });
  }
}
