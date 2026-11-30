/**
 * Khmerophon service worker: the playground works offline after the first visit.
 *
 * Template. The build (vite.config.ts, plugin "khmerophon-sw") fills in VERSION and PRECACHE and writes
 * dist/sw.js. VERSION is a hash of every deployed file, so any change makes a new sw.js: the browser
 * installs it next to the old one, and when it activates the old caches are deleted.
 *
 *   install   download every file of the build (pages, JS, CSS, icons, ONNX Runtime .wasm, model files,
 *             eval files) into the cache "khmerophon-<VERSION>". `cache: 'no-cache'` revalidates with the
 *             server, so nothing stale from the HTTP cache ends up in a new version.
 *   activate  delete every other khmerophon-* cache, take control of open pages.
 *   fetch     same-origin GET inside the scope: the cached copy, else the network. Navigations map to the
 *             cached page (query ignored). Requests to other origins are never touched (and the pages'
 *             Content-Security-Policy blocks them anyway).
 *
 * A new version waits until the page asks for it ({type: 'skip-waiting'}, the "Update" button), so a page
 * never mixes files of two builds. Nothing typed is ever seen here: the playground sends no typed text
 * over the network, and this worker only stores the site's own files.
 */
const VERSION = /* @khmerophon:version */ 'dev';
const PRECACHE = /* @khmerophon:precache */ [];

const PREFIX = 'khmerophon-';
const CACHE = PREFIX + VERSION;
const SCOPE = new URL(self.registration.scope);
const urlOf = (path) => new URL(path, SCOPE).href;
const TOTAL_BYTES = PRECACHE.reduce((s, f) => s + f.bytes, 0);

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
  if (msg?.type === 'skip-waiting') {
    void self.skipWaiting();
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
  if (url.origin !== SCOPE.origin || !url.pathname.startsWith(SCOPE.pathname)) return; // not ours: untouched
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    let key = url.origin + url.pathname;
    if (req.mode === 'navigate' && key.endsWith('/')) key += 'index.html';
    const hit = await cache.match(key, { ignoreSearch: true, ignoreVary: true });
    return hit ?? fetch(req);
  })());
});
