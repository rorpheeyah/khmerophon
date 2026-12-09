/**
 * Khmerophon landing page (index.html, the site's home): theme and language toggles, the hero card's recorded typing, the sizes the page
 * quotes (from this build's own pins), the architecture diagram (loaded when opened), and the live demo, whose engine
 * module and model load only when the visitor starts it (or on idle when the site's offline copy already has them).
 *
 * Same origin only, no analytics, no innerHTML with data: every text written here goes in with textContent.
 * Our own code (Apache-2.0).
 */
import './home.css'; // @imports the app's style.css (tokens, base, components): one stylesheet, nothing shared with the app's chunks
import { KV_MODEL, MODEL_PINS, ORIGINAL_MODEL } from '../engine2/pins';
import frames from './frames.json';
import { applyAttributes, lang, setLang, words } from './i18n';

declare const __ORT_WASM_BYTES__: number;
/** The build's default model (vite.config.ts): the KV-cache export whenever the build has it. */
declare const __KHMEROPHON_DEFAULT_MODEL__: 'kv' | 'original';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T | null => document.getElementById(id) as T | null;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
/** Words in the page's language, as a span carrying it (Khmer gets the Khmer type rules, docs/DESIGN.md §3). */
const said = (text: string): HTMLSpanElement => {
  const span = document.createElement('span');
  span.lang = lang();
  span.textContent = text;
  return span;
};

// ---- theme: the app's choice and key (khmerophon.theme), the system's while nothing is stored ------------------------
const THEME_KEY = 'khmerophon.theme';
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
type Theme = 'light' | 'dark';
const theme = (): Theme => (document.documentElement.dataset['theme'] === 'dark' ? 'dark' : 'light');

function syncTheme(): void {
  const button = $<HTMLButtonElement>('theme');
  if (button) {
    const key = theme() === 'dark' ? 'themeLight' : 'themeDark';
    button.dataset['i18nLabel'] = key;
    button.setAttribute('aria-label', words()[key]);
  }
  const bg = getComputedStyle(document.body).backgroundColor;
  for (const m of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) m.content = bg;
  document.dispatchEvent(new CustomEvent('khmerophon:theme'));
}

function initTheme(): void {
  $<HTMLButtonElement>('theme')?.addEventListener('click', () => {
    const next: Theme = theme() === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset['theme'] = next;
    try { localStorage.setItem(THEME_KEY, next); } catch { /* blocked: this page only */ }
    syncTheme();
  });
  darkQuery.addEventListener('change', () => {
    let stored: string | null = null;
    try { stored = localStorage.getItem(THEME_KEY); } catch { /* blocked */ }
    if (stored === 'light' || stored === 'dark') return;
    document.documentElement.dataset['theme'] = darkQuery.matches ? 'dark' : 'light';
    syncTheme();
  });
  syncTheme();
}

// ---- language ---------------------------------------------------------------------------------------------------
function initLang(): void {
  const buttons = [...document.querySelectorAll<HTMLButtonElement>('[data-set-lang]')];
  const sync = (): void => {
    for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset['setLang'] === lang()));
  };
  for (const b of buttons) {
    b.addEventListener('click', () => {
      setLang(b.dataset['setLang'] === 'km' ? 'km' : 'en', true); // pressing the current one stores it too
      sync();
    });
  }
  applyAttributes();
  sync();
}

// ---- sizes the page quotes: this build's default model's pinned files + ONNX Runtime's .wasm -----------------------
function initSizes(): void {
  const pins = MODEL_PINS[__KHMEROPHON_DEFAULT_MODEL__ === 'kv' ? KV_MODEL : ORIGINAL_MODEL];
  if (!pins) return;
  const files = [pins.encoder, pins.decoder, pins.tokenizer, pins.abbreviations];
  if (files.some((f) => f.bytes === null)) return; // not in this build: keep the page's words
  const model = files.reduce((s, f) => s + (f.bytes ?? 0), 0);
  const text = { model: `${(model / 1e6).toFixed(1)} MB`, download: `${Math.round((model + __ORT_WASM_BYTES__) / 1e6)} MB` };
  for (const el of document.querySelectorAll<HTMLElement>('[data-size]')) {
    const v = text[el.dataset['size'] as keyof typeof text];
    if (v && el.textContent !== v) el.textContent = v;
  }
}

// ---- hero card: the engine's recorded #1 key by key, then its top 5 ------------------------------------------------
interface Example { sing: string; keys: [string, string][]; top5: string[] }
const EXAMPLES = (frames as unknown as { examples: Example[] }).examples; // written by scripts/home-examples.mjs --write

function initShow(): void {
  const card = $('show');
  const sing = $('show-sing');
  const best = $('show-best');
  const top5 = $('show-top5');
  const keys = $('show-keys');
  const meta = $('show-meta');
  const sr = $('show-sr');
  const play = $<HTMLButtonElement>('show-play');
  const picks = [...document.querySelectorAll<HTMLButtonElement>('[data-pick]')];
  if (!card || !sing || !best || !top5 || !keys || !meta || !sr || !play || EXAMPLES.length === 0) return;

  let index = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let auto = !reducedMotion.matches;
  let visible = true;
  let step = 0; // keys shown of the current example; > keys.length = the top 5 is shown

  const ex = (): Example => EXAMPLES[index]!;
  const renderTop5 = (items: string[], on: boolean): void => {
    top5.replaceChildren(...items.map((t) => {
      const li = document.createElement('li');
      li.lang = 'km';
      li.textContent = t;
      return li;
    }));
    top5.dataset['state'] = on ? 'on' : 'off';
  };
  const draw = (): void => {
    const e = ex();
    const n = Math.min(step, e.keys.length);
    const w = words();
    sing.textContent = n === 0 ? '' : e.keys[n - 1]![0];
    best.textContent = n === 0 ? '' : e.keys[n - 1]![1];
    best.dataset['state'] = n === 0 ? 'empty' : 'on';
    keys.replaceChildren(said(w.keys(n, e.keys.length)));
    meta.replaceChildren(said(step > e.keys.length ? w.plusTop5 : w.everyKey));
    card.dataset['typing'] = String(auto && step <= e.keys.length);
  };
  const showExample = (i: number, end: boolean): void => {
    index = i;
    const e = ex();
    step = end ? e.keys.length + 1 : 0;
    card.dataset['example'] = String(i);
    renderTop5(e.top5, end);
    const latin = document.createElement('span');
    latin.lang = 'km-Latn';
    latin.textContent = e.sing;
    sr.replaceChildren(latin, ` → ${e.keys.at(-1)?.[1] ?? ''}`);
    for (const p of picks) p.setAttribute('aria-pressed', String(Number(p.dataset['pick']) === i));
    draw();
  };
  const stop = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  // a steady rhythm with a little variation, like a person typing (same every time: no random numbers)
  const keyDelay = (k: number): number => 95 + ((k * 37) % 5) * 18;
  const tick = (): void => {
    timer = undefined;
    if (!auto || !visible || document.hidden) return;
    const e = ex();
    if (step < e.keys.length) {
      step++;
      draw();
      timer = setTimeout(tick, step === e.keys.length ? 420 : keyDelay(step));
    } else if (step === e.keys.length) {
      step++;
      renderTop5(e.top5, true);
      draw();
      timer = setTimeout(tick, 3200);
    } else {
      showExample((index + 1) % EXAMPLES.length, false);
      timer = setTimeout(tick, 500);
    }
  };
  const syncPlay = (): void => {
    play.hidden = reducedMotion.matches;
    play.replaceChildren(said(auto ? words().pause : words().play));
    play.dataset['state'] = auto ? 'playing' : 'paused';
  };
  play.addEventListener('click', () => {
    auto = !auto;
    stop();
    if (auto) {
      if (step > ex().keys.length) showExample((index + 1) % EXAMPLES.length, false);
      timer = setTimeout(tick, 300);
    } else {
      showExample(index, true);
    }
    syncPlay();
  });
  for (const p of picks) {
    p.addEventListener('click', () => {
      stop();
      auto = false;
      showExample(Number(p.dataset['pick']), reducedMotion.matches);
      if (!reducedMotion.matches) { // play this one once, then hold
        const once = (): void => {
          timer = undefined;
          const e = ex();
          if (step < e.keys.length) { step++; draw(); timer = setTimeout(once, step === e.keys.length ? 420 : keyDelay(step)); }
          else if (step === e.keys.length) { step++; renderTop5(e.top5, true); draw(); }
        };
        timer = setTimeout(once, 200);
      }
      syncPlay();
    });
  }
  new IntersectionObserver((entries) => {
    visible = entries.some((x) => x.isIntersecting);
    if (visible && auto && timer === undefined) timer = setTimeout(tick, 400);
  }).observe(card);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && auto && visible && timer === undefined) timer = setTimeout(tick, 400);
  });
  reducedMotion.addEventListener('change', () => {
    if (reducedMotion.matches) { auto = false; stop(); showExample(index, true); }
    syncPlay();
  });
  document.addEventListener('khmerophon:lang', () => { draw(); syncPlay(); });

  // first paint: the page shows example 1's end state (no script needed); it stays, then the next one is typed
  showExample(0, true);
  syncPlay();
  if (auto) timer = setTimeout(tick, 2600);
}

// ---- architecture diagram (docs/hf images), fetched only when its section is opened -------------------------------
const DIAGRAM = {
  light: new URL('../../../docs/hf/khmerophon-mini-kv/images/architecture-light.svg', import.meta.url).href,
  dark: new URL('../../../docs/hf/khmerophon-mini-kv/images/architecture-dark.svg', import.meta.url).href,
};
function initDiagram(): void {
  const box = $<HTMLDetailsElement>('diagram');
  const img = $<HTMLImageElement>('diagram-img');
  if (!box || !img) return;
  const set = (): void => {
    if (box.open) img.src = DIAGRAM[theme()];
  };
  box.addEventListener('toggle', set);
  document.addEventListener('khmerophon:theme', set);
}

// ---- the live demo: engine and model only on the visitor's first move ---------------------------------------------
type DemoModule = typeof import('./demo');
let demo: Promise<DemoModule> | null = null;
/** Start the demo from an event: a failure is already on the page (demoFailed), nothing more to do here. */
const startFromEvent = (): void => { startDemo().catch(() => { /* shown by demoFailed; the next move tries again */ }); };

function startDemo(): Promise<DemoModule> {
  demo ??= import('./demo').then((m) => {
    m.mountDemo();
    return m;
  }, (e: unknown) => {
    demo = null; // a later move tries again
    demoFailed();
    throw e;
  });
  return demo;
}

/** The demo's code did not load (the site was updated under this tab, or the network is gone): say so, offer a reload. */
function demoFailed(): void {
  const status = $('chat-status');
  if (!status) return;
  const dot = document.createElement('span');
  dot.className = 'status';
  dot.dataset['state'] = 'failed';
  dot.lang = lang();
  const text = document.createElement('span');
  text.className = 'h-status-text';
  text.textContent = `${words().demoFailed} `;
  const again = document.createElement('button');
  again.type = 'button';
  again.className = 'btn secondary compact h-retry';
  again.textContent = words().reload;
  again.addEventListener('click', () => location.reload());
  text.append(again);
  dot.append(text);
  status.replaceChildren(dot);
}

/** Nothing typed into the demo: its box is empty and nothing was sent into the chat. */
function demoEmpty(): boolean {
  const input = $<HTMLInputElement>('chat-input');
  return (input?.value.trim() ?? '') === '' && document.querySelector('#chat-log .h-msg.out') === null;
}

// ---- a new version of the site takes over this tab ----------------------------------------------------------------
/**
 * The page never registers the service worker (the app does, src/ui/offline.ts) but is served by it once a visitor
 * has used the app. When a new version takes over (another tab's Update, or the app's automatic update), the old
 * version's files are deleted at once, so files this page has not loaded yet (the demo's code, the diagram) are gone.
 * Nothing typed into the demo: the page reloads quietly into the new version. Text in the demo: it stays, and a small
 * note offers the reload (which clears the demo chat; it is never saved). The first control (an offline copy installed
 * by another tab) changes no file under this page: nothing to do.
 */
function initUpdates(): void {
  const sw = navigator.serviceWorker;
  const note = $('update-note');
  const box = note?.querySelector<HTMLElement>('.h-update-box');
  if (!sw || !note || !box) return;
  let controlled = sw.controller !== null;
  /** where the focus was when the note appeared: it goes back there when the note is closed */
  let back: Element | null = null;
  $('update-reload')?.addEventListener('click', () => location.reload());
  $('update-close')?.addEventListener('click', () => {
    const inside = box.contains(document.activeElement);
    box.hidden = true;
    if (inside && back instanceof HTMLElement && back.isConnected) back.focus({ preventScroll: true });
  });
  sw.addEventListener('controllerchange', () => {
    const before = controlled;
    controlled = sw.controller !== null;
    if (!before) return;
    if (demoEmpty()) { location.reload(); return; }
    back = document.activeElement;
    box.hidden = false; // inside the live region: announced
    note.dataset['state'] = 'shown';
  });
}

function initDemo(): void {
  const input = $<HTMLInputElement>('chat-input');
  const form = $<HTMLFormElement>('chat-form');
  if (!input || !form) return;
  // until the demo module is here, nothing may submit the form (it would reload the page)
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    startFromEvent();
  });
  // every move asks: the module loads once (startDemo keeps it); after a failed load the next move tries again
  for (const ev of ['focus', 'pointerdown', 'input'] as const) input.addEventListener(ev, startFromEvent);
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-try]')) {
    b.addEventListener('click', () => {
      const text = b.dataset['try'] ?? '';
      startDemo().then((m) => m.typeSample(text), () => { /* shown by demoFailed */ });
    });
  }
  // a returning visitor whose offline copy already holds the model: start it when the page is idle (no download)
  if (navigator.serviceWorker?.controller) {
    const idle = (cb: () => void): void => {
      if ('requestIdleCallback' in window) requestIdleCallback(cb, { timeout: 4000 });
      else setTimeout(cb, 2000);
    };
    addEventListener('load', () => idle(startFromEvent), { once: true });
  }
}

initTheme();
initLang();
initUpdates();
initSizes();
initShow();
initDiagram();
initDemo();

