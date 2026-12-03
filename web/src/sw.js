/**
 * Khmerophon service worker: the playground works offline after the first visit.
 *
 * Template. The build (vite.config.ts, plugin "khmerophon-sw") fills in VERSION and PRECACHE and writes
 * dist/sw.js. VERSION is a hash of every deployed file, so any change makes a new sw.js: the browser
 * installs it next to the old one, and when it activates the old caches are deleted.
 *
 *   install   download every file of the build (pages, JS, CSS, icons, ONNX Runtime .wasm, model files,
 *             eval files) into the cache "khmerophon-<VERSION>". `cache: 'no-cache'` revalidates with the
 *             server, so nothing stale from the HTTP cache ends up in a new version. Each file must be a
 *             same-origin, non-redirected answer whose SHA-256 is the one this build listed: a stale or
 *             changed file (a half-updated CDN, a proxy) fails the install, so a version's cache holds exactly
 *             that build's files, or nothing (the browser tries again on the next visit or update check).
 *   activate  delete every other khmerophon-* cache, take control of open pages.
 *   fetch     same-origin GET inside the scope: the cached copy, else the network. Navigations map to the
 *             cached page (query ignored). Requests to other origins are never touched (and the pages'
 *             Content-Security-Policy blocks them anyway).
 *
 * The page stays cache-first too, on purpose: index.html and the files it loads (the model files and fonts
 * have fixed names, not hashed ones) must come from one build. A network-first page could start a new
 * index.html against the old version's model and files, which its model pins refuse. A new deploy reaches a
 * visitor instead through the update check (every visit, src/ui/offline.ts on load and when the tab shows
 * again) and the page's automatic update on an empty page: one reload.
 *
 * Updates (src/ui/offline.ts): a new version installs next to the old one and waits, so a page never mixes
 * files of two builds. The page activates it:
 *   'skip-waiting'          the Update button: always.
 *   'version'               (reply on the message port) this worker's VERSION, for the page's
 *                           one-automatic-reload-per-version rule, and how many tabs of the site are open.
 *   'skip-waiting-if-alone' (reply on the port) the automatic update of an empty page: only when that page is
 *                           the site's only open tab, so it never swaps the files under another tab that may
 *                           hold typed text.
 * Nothing typed is ever seen here: the playground sends no typed text over the network, and this worker only
 * stores the site's own files.
 */
const VERSION = /* @khmerophon:version */ 'dev';
const PRECACHE = /* @khmerophon:precache */ [];

const PREFIX = 'khmerophon-';
const CACHE = PREFIX + VERSION;
const SCOPE = new URL(self.registration.scope);
const urlOf = (path) => new URL(path, SCOPE).href;
const inScope = (href) => {
  const u = new URL(href);
  return u.origin === SCOPE.origin && u.pathname.startsWith(SCOPE.pathname);
};
const TOTAL_BYTES = PRECACHE.reduce((s, f) => s + f.bytes, 0);
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
/** Every open tab of the site (controlled by the old version or by none); an asking page is one of them. */
const siteTabs = async () => (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter((c) => inScope(c.url));

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    try {
      // a few at a time: the model and the .wasm are large
      const queue = [...PRECACHE];
      const workers = Array.from({ length: 4 }, async () => {
        for (let f = queue.shift(); f; f = queue.shift()) {
          const url = urlOf(f.path);
          const res = await fetch(new Request(url, { cache: 'no-cache', credentials: 'same-origin' }));
          if (!res.ok) throw new Error(`precache ${f.path}: HTTP ${res.status}`);
          if (res.type !== 'basic' || res.redirected || !inScope(res.url)) throw new Error(`precache ${f.path}: not a same-origin file`);
          const sha = hex(await crypto.subtle.digest('SHA-256', await res.clone().arrayBuffer()));
          if (sha !== f.sha256) throw new Error(`precache ${f.path}: SHA-256 is not this build's`);
          await cache.put(url, res);
        }
      });
      await Promise.all(workers);
    } catch (e) {
      await caches.delete(CACHE); // no half-filled version; the browser retries on the next visit
      throw e;
    }
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith(PREFIX) && name !== CACHE) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  const msg = event.data;
  const reply = event.ports[0];
  if (msg?.type === 'skip-waiting') {
    void self.skipWaiting();
  } else if (msg?.type === 'version') {
    event.waitUntil((async () => reply?.postMessage({ version: VERSION, tabs: (await siteTabs()).length }))());
  } else if (msg?.type === 'skip-waiting-if-alone') {
    event.waitUntil((async () => {
      const tabs = await siteTabs();
      const alone = tabs.length === 1 && tabs[0].id === event.source?.id;
      if (alone) await self.skipWaiting();
      reply?.postMessage({ ok: alone });
    })());
  } else if (msg?.type === 'status') {
    event.waitUntil((async () => {
      const cache = await caches.open(CACHE);
      const keys = new Set((await cache.keys()).map((r) => r.url));
      const cached = PRECACHE.filter((f) => keys.has(urlOf(f.path)));
      event.source?.postMessage({
        type: 'sw-status', version: VERSION, files: PRECACHE.length, cachedFiles: cached.length,
        bytes: TOTAL_BYTES, cachedBytes: cached.reduce((s, f) => s + f.bytes, 0),
      });
    })());
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (!inScope(url.href)) return; // not ours: untouched
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    let key = url.origin + url.pathname;
    if (req.mode === 'navigate' && key.endsWith('/')) key += 'index.html';
    const hit = await cache.match(key, { ignoreSearch: true, ignoreVary: true });
    return hit ?? fetch(req);
  })());
});
