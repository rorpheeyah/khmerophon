/**
 * Offline copy: registers <base>sw.js (scope = the site base: /khmerophon/ on GitHub Pages) and reports
 * its state. Only in builds: the dev server serves source modules on the fly, which must not be cached.
 *
 * Registered after the model has loaded, so the first visit does not download the model twice at the
 * same time (the service worker revalidates what the page already has in the HTTP cache).
 * A new deploy installs next to the old version and waits; the Update button activates it and reloads.
 */
export type OfflineState =
  | { kind: 'unsupported'; reason: string }
  | { kind: 'installing' }
  | { kind: 'ready'; version: string; files: number; bytes: number }
  | { kind: 'update' }
  | { kind: 'error'; message: string };

interface SwStatus {
  type: 'sw-status';
  version: string;
  files: number;
  cachedFiles: number;
  bytes: number;
  cachedBytes: number;
}

export interface Offline {
  state(): OfflineState;
  /** activate a waiting new version and reload the page */
  update(): void;
}

export function startOffline(onState: (s: OfflineState) => void): Offline {
  let state: OfflineState = { kind: 'installing' };
  let reg: ServiceWorkerRegistration | null = null;
  let reloading = false;
  const set = (s: OfflineState): void => { state = s; onState(s); };
  const api: Offline = {
    state: () => state,
    update: () => {
      if (!reg?.waiting) return;
      reloading = true;
      reg.waiting.postMessage({ type: 'skip-waiting' });
    },
  };

  if (!import.meta.env.PROD) { set({ kind: 'unsupported', reason: 'dev server; use npm run build and npm run preview' }); return api; }
  if (!('serviceWorker' in navigator) || !window.isSecureContext) {
    set({ kind: 'unsupported', reason: 'needs https or localhost' });
    return api;
  }

  const sw = navigator.serviceWorker;
  const refresh = (): void => {
    if (!reg) return;
    if (reg.waiting && sw.controller) set({ kind: 'update' });
    else if (reg.installing || (reg.waiting && !sw.controller)) set({ kind: 'installing' });
    else if (reg.active) reg.active.postMessage({ type: 'status' }); // answered with 'sw-status'
  };
  sw.addEventListener('message', (e: MessageEvent<SwStatus>) => {
    const m = e.data;
    if (m?.type !== 'sw-status' || state.kind === 'update') return;
    if (m.cachedFiles === m.files) set({ kind: 'ready', version: m.version, files: m.files, bytes: m.bytes });
    else set({ kind: 'error', message: `${m.cachedFiles} of ${m.files} files cached` });
  });
  sw.addEventListener('controllerchange', () => {
    if (reloading) location.reload();
    else refresh();
  });
  sw.startMessages();

  const base = import.meta.env.BASE_URL;
  sw.register(`${base}sw.js`, { scope: base, updateViaCache: 'none' }).then((r: ServiceWorkerRegistration | undefined) => {
    if (!r) { set({ kind: 'unsupported', reason: 'service workers are blocked in this browser' }); return; }
    reg = r;
    const watch = (w: ServiceWorker | null): void => w?.addEventListener('statechange', refresh);
    watch(r.installing);
    watch(r.waiting);
    r.addEventListener('updatefound', () => { watch(r.installing); refresh(); });
    refresh();
  }, (e: unknown) => set({ kind: 'error', message: e instanceof Error ? e.message : String(e) }));
  return api;
}
