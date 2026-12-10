/**
 * The landing page's live demo: a chat frame where the visitor types romanized Khmer and sees the engine's #1 on every key
 * and its top 5 (on every key with the KV-cache model, the default; after the typing pause with the original), with the
 * times this device took. Loaded by home.ts on the visitor's first
 * move (focus, a tap, a "Try" example), so the landing page itself carries no engine code.
 *
 * The engine is the app's (src/engine/client.ts → src/engine2 in a worker, akkhara-mini by Ing Muyleang), used through
 * its public API only. What is typed stays in this tab: the input, the worker's memory (emptied on every insert and
 * when the page is hidden, engine/settings.ts FORGET_WHEN_HIDDEN) and the chat list on the page. Nothing is stored.
 * Text goes into the page with textContent only. Our own code (Apache-2.0).
 */
import { EngineClient, type EngineState } from '../engine/client';
import { lang, words } from './i18n';

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`demo: #${id} is missing`);
  return el as T;
};

/** Suggestions for exactly `forText` (the #1 alone while the top 5 is not in yet). */
interface Shown { forText: string; items: string[]; top5: boolean }

const MAX_MESSAGES = 30;
const SAMPLE_KEY_MS = 85;

let mounted: Demo | null = null;

class Demo {
  private readonly input = $<HTMLInputElement>('chat-input');
  private readonly form = $<HTMLFormElement>('chat-form');
  private readonly sugg = $<HTMLOListElement>('chat-sugg');
  private readonly log = $<HTMLOListElement>('chat-log');
  private readonly status = $<HTMLElement>('chat-status');
  private readonly time = $<HTMLElement>('chat-time');
  private readonly bar = $<HTMLElement>('chat-bar');
  private readonly engine: EngineClient;
  private state: EngineState = { kind: 'idle' };
  private shown: Shown | null = null;
  private quickMs: number | null = null;
  private top5Ms: number | null = null;
  private note: 'stillLoading' | null = null;
  private sampleRun = 0;
  /** what the live region says now (language, state, words) */
  private statusKey = '';

  constructor() {
    this.engine = new EngineClient({
      onQuick: (e) => {
        if (e.text !== this.input.value) return;
        this.quickMs = e.ms;
        const rest = this.shown && this.shown.top5 ? this.shown.items.slice(1) : [];
        this.shown = { forText: e.text, items: [e.first, ...rest], top5: false };
        this.drawSuggestions();
        this.drawTime();
      },
      onTop5: (e) => {
        if (e.text !== this.input.value) return;
        this.top5Ms = e.ms;
        this.shown = { forText: e.text, items: e.items.slice(0, 5), top5: true };
        this.drawSuggestions();
        this.drawTime();
      },
      onIdle: () => {
        this.shown = null;
        this.drawSuggestions();
      },
    });
    this.engine.subscribe((s) => {
      const was = this.state.kind;
      this.state = s;
      if (s.kind === 'ready' && was !== 'ready') {
        this.note = null;
        if (this.input.value.trim()) this.engine.update(this.input.value); // what was typed while it loaded
      }
      this.drawStatus();
    });
    this.input.addEventListener('input', () => this.changed());
    this.input.addEventListener('keydown', (e) => {
      this.sampleRun++; // the visitor takes over from a "Try" example
      if (e.key === 'Escape' && this.input.value) { this.input.value = ''; this.changed(); }
    });
    this.form.addEventListener('submit', (e) => {
      e.preventDefault();
      void this.send();
    });
    this.sugg.addEventListener('click', (e) => {
      const chip = (e.target as Element).closest<HTMLButtonElement>('button[data-text]');
      if (chip && chip.getAttribute('aria-disabled') !== 'true') void this.send(chip.dataset['text']);
    });
    document.addEventListener('khmerophon:lang', () => { this.drawStatus(); this.drawSuggestions(); this.drawTime(); });
    void this.engine.load().catch(() => { /* drawn by subscribe */ });
    if (this.input.value) this.changed();
  }

  private changed(): void {
    const text = this.input.value;
    if (this.shown && this.shown.forText !== text) this.shown = { ...this.shown, forText: '' }; // stale now
    this.engine.update(text);
    if (!text.trim()) this.shown = null;
    this.drawSuggestions();
  }

  /** The #1 (or a tapped suggestion) goes into the chat as a sent message; the box is empty again. */
  private async send(chosen?: string): Promise<void> {
    const latin = this.input.value;
    if (!latin.trim()) return;
    this.sampleRun++;
    let khmer = chosen;
    if (khmer === undefined) {
      if (this.shown?.forText === latin && this.shown.items.length > 0) khmer = this.shown.items[0];
      else if (this.state.kind === 'ready') khmer = await this.engine.commitBest();
      else {
        this.note = 'stillLoading';
        this.drawStatus();
        return;
      }
    }
    if (!khmer || this.input.value !== latin) return;
    this.engine.commit();
    this.addMessage(khmer, latin);
    this.input.value = '';
    this.shown = null;
    this.drawSuggestions();
  }

  private addMessage(khmer: string, latin: string): void {
    const li = document.createElement('li');
    li.className = 'h-msg out';
    const bubble = document.createElement('span');
    bubble.className = 'h-bubble';
    bubble.lang = 'km';
    bubble.textContent = khmer;
    const typed = document.createElement('span');
    typed.className = 'h-typed';
    const sr = document.createElement('span');
    sr.className = 'sr-only';
    sr.textContent = `${words().you}: `;
    const code = document.createElement('span');
    code.lang = 'km-Latn';
    code.textContent = latin;
    typed.append(sr, code);
    li.append(bubble, typed);
    this.log.append(li);
    while (this.log.children.length > MAX_MESSAGES) this.log.firstElementChild?.remove();
    this.log.scrollTop = this.log.scrollHeight;
  }

  private drawSuggestions(): void {
    const w = words();
    const s = this.shown;
    const text = this.input.value;
    if (!s || !text.trim()) {
      delete this.sugg.dataset['for'];
      delete this.sugg.dataset['kind'];
      const li = document.createElement('li');
      li.className = 'h-sugg-empty';
      li.lang = lang();
      li.textContent = w.empty;
      this.sugg.replaceChildren(li);
      return;
    }
    const fresh = s.forText === text;
    // what the row answers, for the page's tests (scripts/home-examples.mjs): the Latin and quick (#1) or top5
    if (fresh) this.sugg.dataset['for'] = text;
    else delete this.sugg.dataset['for'];
    this.sugg.dataset['kind'] = s.top5 ? 'top5' : 'quick';
    this.sugg.replaceChildren(...s.items.map((item, i) => {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      b.className = i === 0 ? 'h-chip first' : 'h-chip';
      b.dataset['text'] = item;
      // the #1 is fresh once it answers this text; the others only with their own top 5
      const live = fresh && (i === 0 || s.top5);
      if (!live) { b.setAttribute('aria-disabled', 'true'); b.dataset['stale'] = ''; }
      const rank = document.createElement('span');
      rank.className = 'h-rank';
      rank.setAttribute('aria-hidden', 'true');
      rank.textContent = String(i + 1);
      const label = document.createElement('span');
      label.className = 'sr-only';
      label.lang = lang();
      label.textContent = `${w.rank(i + 1)}: `;
      const km = document.createElement('span');
      km.lang = 'km';
      km.textContent = item;
      b.append(rank, label, km);
      li.append(b);
      return li;
    }));
  }

  /** This device's times for the last #1 and top 5 (beside the status, not announced: they change on every key). */
  private drawTime(): void {
    if (this.quickMs === null) return; // nothing timed yet (while loading, the download numbers are there)
    const ms = (v: number | null): string => (v === null ? '' : `${v < 10 ? v.toFixed(1) : Math.round(v)} ms`);
    this.time.replaceChildren(this.said(words().time(ms(this.quickMs), ms(this.top5Ms))));
  }

  /** Words in the page's language, as a span carrying it (Khmer gets the Khmer type rules, 15px minimum). */
  private said(text: string): HTMLSpanElement {
    const span = document.createElement('span');
    span.lang = lang();
    span.textContent = text;
    return span;
  }

  /**
   * The model's state. The live region (#chat-status) changes only when its words change (a new stage, ready, failed),
   * so a screen reader hears each stage once; the download numbers go beside it (#chat-time), not announced.
   */
  private drawStatus(): void {
    const w = words();
    const s = this.state;
    const offline = Boolean(navigator.serviceWorker?.controller);
    let state: 'loading' | 'ready' | 'failed' = 'loading';
    let text: string = w.starting;
    let numbers = '';
    let pct: number | null = null;
    switch (s.kind) {
      case 'idle': break;
      case 'loading': {
        const p = s.progress;
        if (!p) text = offline ? w.offline : w.starting;
        else if (p.stage === 'download') {
          text = offline ? w.offline : w.download;
          numbers = p.total ? `${(p.loaded / 1e6).toFixed(1)} / ${(p.total / 1e6).toFixed(1)} MB` : `${(p.loaded / 1e6).toFixed(1)} MB`;
          if (p.total) pct = Math.min(100, (100 * p.loaded) / p.total);
        } else text = p.stage === 'build' ? w.build : w.warmup;
        break;
      }
      case 'ready': {
        state = 'ready';
        const ms = s.info.loadTimes.totalMs + s.info.warmupMs;
        text = w.ready(ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`);
        break;
      }
      case 'failed': state = 'failed'; text = w.failed; break;
    }
    if (this.note) text = state === 'ready' ? w.stillLoading : `${w.stillLoading} ${text}`;
    const key = `${lang()}|${state}|${text}`;
    if (key !== this.statusKey) {
      this.statusKey = key;
      const dot = document.createElement('span');
      dot.className = 'status';
      dot.lang = lang();
      dot.dataset['state'] = state;
      const line = document.createElement('span');
      line.className = 'h-status-text';
      line.textContent = text;
      if (state === 'failed') {
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'btn secondary compact h-retry';
        retry.textContent = w.retry;
        retry.addEventListener('click', () => { void this.engine.retry().catch(() => { /* drawn by subscribe */ }); });
        line.append(' ', retry);
      }
      dot.append(line);
      this.status.replaceChildren(dot);
    }
    const busy = state === 'loading';
    if (busy) {
      const num = this.said(numbers);
      num.className = 'h-num';
      this.time.replaceChildren(num);
    } else if (this.quickMs === null) this.time.replaceChildren();
    this.bar.dataset['state'] = busy ? (pct === null ? 'moving' : 'value') : 'off';
    this.bar.style.setProperty('--pct', String(pct ?? 0));
  }

  /** A "Try" example: typed into the box key by key, like a person, so every key gets its #1. */
  async typeSample(text: string): Promise<void> {
    const run = ++this.sampleRun;
    this.input.value = '';
    this.changed();
    for (const ch of text) {
      await new Promise((r) => setTimeout(r, SAMPLE_KEY_MS));
      if (run !== this.sampleRun) return; // the visitor typed or sent meanwhile
      this.input.value += ch;
      this.changed();
    }
  }
}

/** Start the demo (once): the engine worker and the model load now. */
export function mountDemo(): void {
  mounted ??= new Demo();
}

/** Type a "Try" example into the demo's box. */
export function typeSample(text: string): void {
  mountDemo();
  void mounted!.typeSample(text);
}
