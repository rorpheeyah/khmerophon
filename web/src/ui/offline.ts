/**
 * Offline copy: registers <base>sw.js (scope = the site base: /khmerophon/ on GitHub Pages), reports its state and
 * brings a new deploy in. Only in builds: the dev server serves source modules on the fly, which must not be cached.
 *
 * A first visit registers after the model has loaded, so the model is not downloaded twice at the same time (the
 * service worker revalidates what the page already has in the HTTP cache). A returning visitor's page is served by
 * the offline copy, so it starts at once (app.ts) and looks for a new version before the model has loaded.
 *
 * New versions (src/sw.js): a new deploy installs next to the old version and waits, so a page never mixes the
 * files of two builds. Then:
 *  - Looked for on every visit (the browser's own check, and update() here) and when the tab shows again
 *    (visibilitychange). No polling: a same-origin request for sw.js each time.
 *  - Applied on its own when the page has nothing typed (`typedNothing`: the Sing field, the Khmer text and any
 *    commit still being worked on are all empty, no Eval data rows wait to be downloaded; and nothing was typed into
 *    another text field, like the A/B view's), is in the playground view (another view may be running a check) and is the site's only tab (the
 *    worker counts them; another tab may hold typed text). The page then freezes its input (`inert`) for the
 *    moment of the swap and checks again when the new version takes control: it reloads once, and only if still
 *    empty. Browsers without `inert` get no automatic update. At most one automatic reload per version in a tab:
 *    the versions applied are kept in sessionStorage under khmerophon.updated (build hashes only, never typed
 *    text); without sessionStorage there is no automatic reload at all.
 *  - Otherwise it waits: the status bar's "New version ready · Update" button and the top bar's Update apply it
 *    (they ask first when there is typed text: a reload clears it, and it is never saved), and so does the next
 *    load with nothing typed.
 * Another tab's Update swaps the files under this page too (the new worker takes control of every tab): an empty
 * page then reloads, a page with typed text keeps it and shows the Update button.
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
  /** the Update buttons: activate the waiting new version and reload the page (asks first if there is typed text) */
  update(): void;
}

/** sessionStorage key: the versions this tab has reloaded into on its own (build hashes, never typed text). */
const APPLIED_KEY = 'khmerophon.updated';
const ASK = 'Update now? The page reloads with the new version and what you typed here is cleared (it is never saved). '
  + 'Copy or download it first if you need it.';
/** A swap or reload that has not happened by then is given up: the page gets its input back. */
const GIVE_BACK_MS = 10_000;

/** Versions this tab already updated to on its own; null = no sessionStorage, so no automatic update at all. */
function readApplied(): string[] | null {
  try {
    const v: unknown = JSON.parse(sessionStorage.getItem(APPLIED_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return null;
  }
}
function writeApplied(list: string[]): boolean {
  try {
    sessionStorage.setItem(APPLIED_KEY, JSON.stringify(list.slice(-20)));
    return true;
  } catch {
    return false;
  }
}

/** A question to a service worker, answered on a message port (null if it does not answer in time). */
function ask<T>(w: ServiceWorker, msg: { type: string }, ms = 5000): Promise<T | null> {
  return new Promise((resolve) => {
    const ch = new MessageChannel();
    const timer = setTimeout(() => { ch.port1.close(); resolve(null); }, ms);
    ch.port1.onmessage = (e: MessageEvent<T>) => { clearTimeout(timer); ch.port1.close(); resolve(e.data); };
    w.postMessage(msg, [ch.port2]);
  });
}

/** `inert` keeps every input out while a version is swapped in; without it there is no automatic update. */
const CAN_FREEZE = 'inert' in HTMLElement.prototype;
/** No input reaches the page until thawed: nothing can be typed while a version is swapped in. */
function freeze(): () => void {
  const focus = document.activeElement;
  document.body.inert = true;
  return () => {
    document.body.inert = false;
    if (focus instanceof HTMLElement && document.activeElement !== focus) focus.focus({ preventScroll: true });
  };
}

/** `typedNothing`: true when the Sing field, the Khmer text and any pending commit are all empty and no other view holds
 *  work not saved yet (Eval data rows not downloaded). */
export function startOffline(onState: (s: OfflineState) => void, typedNothing: () => boolean): Offline {
  let state: OfflineState = { kind: 'installing' };
  let reg: ServiceWorkerRegistration | null = null;
  /** we asked for the swap: reload when the new version takes control ('asked': the button, the visitor agreed;
   *  'auto': only if the page is still empty then) */
  let reloading: 'asked' | 'auto' | null = null;
  /** the page's input, frozen for the swap (null: not frozen) */
  let frozen: (() => void) | null = null;
  /** typed into a text field other than the Sing field (the A/B view's input): a reload waits for the button */
  let typedElsewhere = false;
  /** another tab's Update swapped the files under this page: it needs a reload */
  let switched = false;
  /** a reload was called off by the visitor ("Stay" on a leave warning): no automatic one in this page again */
  let held = false;
  /** an automatic update is being tried */
  let trying = false;
  const set = (s: OfflineState): void => { state = s; onState(s); };
  const quiet = (): boolean => (document.body.dataset['view'] ?? 'playground') === 'playground' && typedNothing()
    && !typedElsewhere;
  document.addEventListener('input', (e) => {
    const t = e.target;
    if ((t instanceof HTMLTextAreaElement || (t instanceof HTMLInputElement && ['text', 'search'].includes(t.type)))
      && t.id !== 'sing') typedElsewhere = true; // only that it happened, never what
  }, true);
  const thaw = (): void => { frozen?.(); frozen = null; };

  let giveBack: ReturnType<typeof setTimeout> | undefined;
  /** From here the page reloads when the new version takes control; if it never does, the page is given back. */
  const expectSwap = (kind: 'asked' | 'auto'): void => {
    reloading = kind;
    clearTimeout(giveBack);
    giveBack = setTimeout(() => {
      if (reloading !== kind) return;
      reloading = null;
      thaw();
      refresh();
    }, GIVE_BACK_MS);
  };
  /** an automatic swap called off (another tab, or text at the swap): the page is given back now */
  const callOff = (): void => { clearTimeout(giveBack); reloading = null; thaw(); };
  /** Reload, frozen. A page still here after GIVE_BACK_MS stayed (the visitor answered "Stay" to a leave warning, e.g.
   *  Eval data rows not downloaded): it gets its input back, keeps the button, and never reloads on its own again. */
  const reloadPage = (): void => {
    frozen ??= freeze();
    clearTimeout(giveBack);
    giveBack = setTimeout(() => {
      held = true;
      reloading = null;
      thaw();
      refresh();
    }, GIVE_BACK_MS);
    location.reload();
  };
  const api: Offline = {
    state: () => state,
    update: () => {
      const w = reg?.waiting ?? null;
      if (!switched && !w) return;
      if (!(typedNothing() && !typedElsewhere) && !confirm(ASK)) return;
      if (switched || !w) { reloadPage(); return; }
      frozen ??= freeze();
      expectSwap('asked');
      w.postMessage({ type: 'skip-waiting' });
    },
  };

  if (!import.meta.env.PROD) { set({ kind: 'unsupported', reason: 'dev server; use npm run build and npm run preview' }); return api; }
  if (!('serviceWorker' in navigator) || !window.isSecureContext) {
    set({ kind: 'unsupported', reason: 'needs https or localhost' });
    return api;
  }

  const sw = navigator.serviceWorker;
  let controlled = sw.controller !== null;

  /** The automatic update: only on a quiet page, the site's only tab, once per version (see the header). */
  const tryAuto = async (): Promise<void> => {
    if (trying || reloading || held || !reg || !quiet()) return;
    if (switched) { reloadPage(); return; } // the files changed under this page already: just reload
    const w = reg.waiting;
    if (!w || !sw.controller || !CAN_FREEZE) return;
    trying = true;
    let swapping = false;
    try {
      const v = await ask<{ version: string; tabs: number }>(w, { type: 'version' });
      const done = readApplied();
      // once per version, never in a loop; another tab of the site is open: it waits for the button
      if (!v || v.tabs !== 1 || !done || done.includes(v.version) || reg.waiting !== w) return;
      frozen = freeze();
      // something typed meanwhile: it waits for the button. The version is noted before the swap, never after.
      if (!quiet() || !writeApplied([...done, v.version])) return;
      expectSwap('auto'); // a controllerchange from here on is ours
      swapping = true;
      const r = await ask<{ ok: boolean }>(w, { type: 'skip-waiting-if-alone' });
      if (!r?.ok) { swapping = false; callOff(); writeApplied(done); } // a tab opened meanwhile
    } finally {
      if (!swapping) thaw(); // else frozen until the reload (or the 10 s give-back)
      trying = false;
    }
  };

  const refresh = (): void => {
    if (!reg) return;
    if (switched || (reg.waiting && sw.controller)) {
      set({ kind: 'update' });
      void tryAuto();
    } else if (reg.installing || (reg.waiting && !sw.controller)) set({ kind: 'installing' });
    else if (reg.active) reg.active.postMessage({ type: 'status' }); // answered with 'sw-status'
  };
  sw.addEventListener('message', (e: MessageEvent<SwStatus>) => {
    const m = e.data;
    if (m?.type !== 'sw-status' || state.kind === 'update') return;
    if (m.cachedFiles === m.files) set({ kind: 'ready', version: m.version, files: m.files, bytes: m.bytes });
    else set({ kind: 'error', message: `${m.cachedFiles} of ${m.files} files cached` });
  });
  sw.addEventListener('controllerchange', () => {
    const before = controlled;
    controlled = sw.controller !== null;
    if (before) switched = true; // the files changed under this page: it needs a reload (another tab's Update too)
    // ours: the button reloads; the automatic update only if the page is still empty (the freeze held)
    if (reloading === 'asked' || (reloading === 'auto' && quiet())) { reloadPage(); return; }
    if (reloading === 'auto') callOff();
    refresh();
  });
  sw.startMessages();

  /** Look for a new version (one request for sw.js; offline it just fails). */
  const check = (): void => { void reg?.update().catch(() => { /* offline, or the server is away: next time */ }); };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    check();
    refresh();
  });

  const base = import.meta.env.BASE_URL;
  sw.register(`${base}sw.js`, { scope: base, updateViaCache: 'none' }).then((r: ServiceWorkerRegistration | undefined) => {
    if (!r) { set({ kind: 'unsupported', reason: 'service workers are blocked in this browser' }); return; }
    reg = r;
    const watch = (w: ServiceWorker | null): void => w?.addEventListener('statechange', refresh);
    watch(r.installing);
    watch(r.waiting);
    r.addEventListener('updatefound', () => { watch(r.installing); refresh(); });
    refresh();
    if (controlled) check(); // a returning visit: a deploy since the last one installs now
  }, (e: unknown) => set({ kind: 'error', message: e instanceof Error ? e.message : String(e) }));
  return api;
}
