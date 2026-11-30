/**
 * The playground page: engine (model in a Web Worker) + typing view + experiment panel + offline copy.
 * Everything typed stays in this tab: the engine worker only receives the Latin buffer, and the page
 * loads nothing but its own files (Content-Security-Policy in the built pages).
 */
import { EngineClient } from '../engine/client';
import type { LoadedInfo } from '../engine/protocol';
import type { EngineSettings } from '../engine/settings';
import type { P50P95 } from '../engine/stats';
import { Composer } from './composer';
import { $, duration } from './dom';
import { iconNode } from './icon-dom';
import type { IconName } from './icons';
import { startOffline, type Offline, type OfflineState } from './offline';
import { Panel } from './panel';
import { TypingView, typingElements } from './typing';

type ModelState = 'loading' | 'ready' | 'failed';

/** Read-only hook for the e2e test (scripts/e2e.mjs). Holds timings and states, never typed text. */
export interface AppHook {
  model: ModelState;
  load: (LoadedInfo & { readyAtMs: number; fromCache: boolean }) | null;
  settings(): EngineSettings;
  latency(): { quick: P50P95; top5: P50P95 };
  offline(): OfflineState;
}

declare global {
  interface Window { khmerophonApp?: AppHook }
}

export function startApp(): void {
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
  const panel = new Panel(engine.latency, (s) => engine.setSettings(s));
  view.attach(composer);

  const hook: AppHook = {
    model: 'loading',
    load: null,
    settings: () => ({ ...panel.settings }),
    latency: () => engine.latency.summary(),
    offline: () => offline?.state() ?? { kind: 'installing' },
  };
  window.khmerophonApp = hook;

  const statusEl = $('model-status');
  const status = (state: ModelState, text: string): void => {
    hook.model = state;
    document.body.dataset['model'] = state;
    statusEl.dataset['state'] = state;
    statusEl.textContent = text;
    statusEl.title = text; // the status bar may cut a long message short
  };

  const pill = $('offline-status');
  const update = $<HTMLButtonElement>('update');
  update.addEventListener('click', () => offline?.update());
  const onOffline = (s: OfflineState): void => {
    panel.offline(s);
    document.body.dataset['offline'] = s.kind;
    pill.hidden = s.kind === 'unsupported';
    pill.className = s.kind === 'ready' ? 'pill ok' : s.kind === 'error' ? 'pill bad' : 'pill';
    const text = s.kind === 'ready' ? 'Works offline' : s.kind === 'installing' ? 'Saving for offline…'
      : s.kind === 'update' ? 'New version ready' : s.kind === 'error' ? 'Offline copy failed' : '';
    const icon: IconName | null = s.kind === 'ready' ? 'circle-check' : s.kind === 'error' ? 'wifi-off'
      : s.kind === 'update' ? 'refresh-cw' : null;
    pill.replaceChildren(...(icon ? [iconNode(icon)] : []), text); // icon + word, never colour alone
    update.hidden = s.kind !== 'update';
  };

  if (matchMedia('(pointer: fine)').matches) $('sing').focus();
  view.render();

  const fromCache = Boolean(navigator.serviceWorker?.controller);
  engine.load(panel.settings).then((info) => {
    const readyAtMs = performance.now(); // since the page was opened
    hook.load = { ...info, readyAtMs, fromCache };
    status('ready', `Model ready in ${duration(info.loadTimes.totalMs + info.warmupMs)}`);
    panel.applied(info.settings);
    panel.loaded(info, readyAtMs, fromCache);
    composer.setReady();
  }, (e: unknown) => {
    status('failed', `Model failed to load: ${e instanceof Error ? e.message : String(e)}. Latin goes in as typed.`);
    composer.setFailed();
  }).finally(() => {
    offline = startOffline(onOffline);
  });
}
