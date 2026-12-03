/**
 * The playground view: engine (model in a Web Worker) + typing view + experiment panel + offline copy.
 * Everything typed stays in this tab: the engine worker only receives the Latin buffer, and the page
 * loads nothing but its own files (Content-Security-Policy in the built pages).
 *
 * The engine is the page's one engine: startApp() returns it and the Parity check view uses it too
 * (ui/router.ts), so switching views never loads the model again. While it loads, the loading card
 * (ui/loading.ts) and the status bar show the stage; typing works the whole time; a failed load offers Retry.
 */
import { EngineClient, storeChoice, type EngineChoice, type EngineState } from '../engine/client';
import type { LoadedInfo } from '../engine/protocol';
import type { EngineSettings } from '../engine/settings';
import type { P50P95 } from '../engine/stats';
import { Composer } from './sing-composer';
import { $, duration } from './dom';
import { iconNode } from './icon-dom';
import type { IconName } from './icons';
import { describeLoad, LoadCard, type LoadStage } from './loading';
import { startOffline, type Offline, type OfflineState } from './offline';
import { Panel } from './panel';
import { TypingView, typingElements } from './typing';

type ModelState = 'loading' | 'ready' | 'failed';

/** Read-only hook for the e2e test (scripts/e2e.mjs). Holds timings and states, never typed text. */
export interface AppHook {
  model: ModelState;
  load: (LoadedInfo & { readyAtMs: number; fromCache: boolean }) | null;
  /** loading stages shown, in order, with the time since the page was opened (ms) */
  stages: { stage: LoadStage | 'failed'; atMs: number }[];
  /** how many times the model became ready in this page (1 unless a Retry loaded it again) */
  loads: number;
  settings(): EngineSettings;
  /** the engine and model in use (experiment panel, Engine group) */
  engine(): EngineChoice;
  /** sizes of the engine's caches of typed text (numbers only; null before a model is loaded) */
  cacheInfo(): Promise<{ chunks: number; sources: number } | null>;
  latency(): { quick: P50P95; top5: P50P95 };
  offline(): OfflineState;
}

declare global {
  interface Window { khmerophonApp?: AppHook }
}

/** `unsavedWork`: another view holds work not saved yet (the Eval data view's rows not downloaded). */
export function startApp(opts: { unsavedWork: () => boolean }): { engine: EngineClient; leavePlayground: () => void } {
  const view = new TypingView(typingElements(), () => panel.settings);
  let offline: Offline | null = null;
  const engine = new EngineClient({
    onQuick: (e) => { composer.onQuick(e); panel.sample(); },
    onTop5: (e) => { composer.onTop5(e); panel.sample(); },
    onIdle: () => composer.onIdle(),
    onError: (e) => {
      composer.onError();
      if (hook.model === 'ready') status('failed', `Model error: ${e instanceof Error ? e.message : String(e)}`);
    },
    onSettings: (s) => { panel.applied(s); composer.settingsChanged(); },
  });
  const composer = new Composer(engine, () => view.render());
  const panel = new Panel(engine.latency, (s) => engine.setSettings(s), {
    choice: engine.choice,
    onChange: (c) => { // another engine or model: a fresh worker loads it; typing goes on (Latin as typed meanwhile)
      storeChoice(c);
      void engine.restart(c, panel.settings).catch(() => { /* shown by the subscription */ });
    },
  });
  view.attach(composer);

  const hook: AppHook = {
    model: 'loading',
    load: null,
    stages: [],
    loads: 0,
    settings: () => ({ ...panel.settings }),
    engine: () => engine.choice,
    cacheInfo: () => engine.call('cacheInfo', {}),
    latency: () => engine.latency.summary(),
    offline: () => offline?.state() ?? { kind: 'installing' },
  };
  window.khmerophonApp = hook;

  const statusEl = $('model-status');
  /** `numbers` (bytes, %) are shown but not announced: the live region speaks once per stage, not per chunk. */
  const status = (state: ModelState, text: string, numbers = ''): void => {
    hook.model = state;
    document.body.dataset['model'] = state;
    statusEl.dataset['state'] = state;
    if (statusEl.firstChild?.textContent !== text || statusEl.childNodes.length !== (numbers ? 2 : 1)) {
      statusEl.replaceChildren(text);
      if (numbers) {
        const n = document.createElement('span');
        n.className = 'sb-numbers';
        n.setAttribute('aria-hidden', 'true');
        statusEl.append(n);
      }
    }
    const n = statusEl.querySelector<HTMLElement>('.sb-numbers');
    if (n) n.textContent = ` · ${numbers}`;
    statusEl.title = numbers ? `${text} · ${numbers}` : text; // the status bar may cut a long message short
  };

  const pill = $('offline-status');
  // a new version: the status bar's badge becomes a button ("New version ready · Update"), and the top bar's Update
  const updates = [$<HTMLButtonElement>('update'), $<HTMLButtonElement>('offline-update')];
  for (const b of updates) b.addEventListener('click', () => offline?.update());
  const onOffline = (s: OfflineState): void => {
    panel.offline(s);
    document.body.dataset['offline'] = s.kind;
    pill.hidden = s.kind === 'unsupported' || s.kind === 'update';
    pill.className = s.kind === 'ready' ? 'pill ok' : s.kind === 'error' ? 'pill bad' : 'pill';
    const text = s.kind === 'ready' ? 'Works offline' : s.kind === 'installing' ? 'Saving for offline…'
      : s.kind === 'error' ? 'Offline copy failed' : '';
    const icon: IconName | null = s.kind === 'ready' ? 'circle-check' : s.kind === 'error' ? 'wifi-off' : null;
    pill.replaceChildren(...(icon ? [iconNode(icon)] : []), text); // icon + word, never colour alone
    for (const b of updates) b.hidden = s.kind !== 'update';
  };
  /** Nothing typed: the Sing field, the Khmer text and any commit still being worked on are empty, and no other view
   *  holds work not saved yet (Eval data rows not downloaded). offline.ts applies a new version on its own only then.
   *  Reads the state, keeps nothing. */
  const sing = $<HTMLTextAreaElement>('sing');
  const typedNothing = (): boolean => sing.value === '' && composer.committed === '' && composer.buffer === ''
    && composer.pending.length === 0 && !opts.unsavedWork();
  const startOfflineCopy = (): void => { offline ??= startOffline(onOffline, typedNothing); };

  if (matchMedia('(pointer: fine)').matches) $('sing').focus();
  view.render();

  const fromCache = Boolean(navigator.serviceWorker?.controller);
  const card = new LoadCard(() => {
    void engine.retry(panel.settings).catch(() => { /* shown by the subscription */ });
  });
  let lastStage: LoadStage = 'download';
  let lastKind: EngineState['kind'] | null = null;
  engine.subscribe((s) => {
    const w = describeLoad(s, fromCache, lastStage);
    card.render(w);
    const shown = w.failed ? 'failed' : w.stage;
    if (hook.stages.at(-1)?.stage !== shown) hook.stages.push({ stage: shown, atMs: performance.now() });
    if (!w.failed) lastStage = w.stage;
    const kind = s.kind;
    if (kind === 'idle' || kind === 'loading') {
      status('loading', `${w.title}… you can type already`, w.numbers);
    } else if (kind === 'ready' && lastKind !== 'ready') {
      const readyAtMs = performance.now(); // since the page was opened
      hook.load = { ...s.info, readyAtMs, fromCache };
      hook.loads++;
      status('ready', `Model ready in ${duration(s.info.loadTimes.totalMs + s.info.warmupMs)}`);
      panel.applied(s.info.settings);
      panel.loaded(s.info, readyAtMs, fromCache);
      composer.failed = false; // after a Retry: out of Basic mode
      composer.setReady();
    } else if (kind === 'failed' && lastKind !== 'failed') {
      status('failed', `Model failed to load: ${s.message}. Latin goes in as typed.`);
      composer.setFailed();
    }
    lastKind = kind;
  });

  // A returning visitor's page comes from the offline copy: look for a new version now, before the model has loaded
  // (an update then reloads before anything is typed). A first visit starts it after the model (offline.ts).
  if (fromCache) startOfflineCopy();
  engine.load(panel.settings).catch(() => { /* shown by the subscription */ }).finally(startOfflineCopy);
  // another view: keys held on the on-screen keyboard are let go, nothing typed into the hidden playground
  return { engine, leavePlayground: () => view.keyboard.release() };
}
