/**
 * e2e checks "update after a deploy" (called from e2e.mjs): a new deploy reaches a returning visitor on its own
 * (src/ui/offline.ts, src/sw.js), never at the cost of typed text, and offline keeps working.
 *
 * Deploy B = this build again with one marker in its pages (<meta name="khmerophon-e2e-build" content="B">), built
 * into out/e2e-dist-b/: a different version (sw.js hashes every file). The site's server switches between dist/
 * (version A) and B at the same address, like a deploy. Each check has its own browser profile.
 *
 *   update: empty page          A installed; B deployed; a visit: the page reloads once on its own and runs B (page,
 *                               offline copy, model); no second reload
 *   update: no reload loop      the server goes back and forth (A, then B again: a half-updated CDN), the tab shown
 *                               again: one automatic reload into A, none into B a second time (once per version in a
 *                               tab): the button waits, no reload in 3 s
 *   update: typed text stays    text typed (Khmer + Latin still typed), B deployed, the tab shown again: no reload, the
 *                               text stays, the status bar shows the button "New version ready · Update" (a real
 *                               button, focusable, named) and the top bar its Update; clicking it asks first, then
 *                               reloads into B; the typed text is in no storage (local, session, IndexedDB, Cache)
 *   update: offline after       offline, server stopped: the updated page reloads as B and "nh tv psar" converts
 *   update: typed in another view  text typed into the A/B view's field, back in an empty playground: no automatic
 *                               reload (only the button)
 *   update: Eval rows not downloaded  rows in the Eval data view not downloaded, back in an empty playground: no
 *                               reload, no leave warning, not frozen; once downloaded, the next show updates (1 reload)
 *   update: Stay on the leave warning  with such rows, the button, its question accepted, then "Stay" on the browser's
 *                               leave warning: the page gets its input back, keeps its rows and the button, no reload
 *   update: two tabs            one tab with text, one empty: B is applied in neither on its own (another tab is
 *                               open); Update in the empty one reloads it into B; the other keeps its text and shows
 *                               the button, which then applies B there
 *   update: picked model kept   (builds with both models, PLAN M4) the other model picked on A, its four files cached
 *                               when loaded; B deployed: B's cache has them (carried over, none downloaded again) and the
 *                               page still runs that model. Then the same files as an older version only precached
 *                               them (no X-Khmerophon-Kept mark): B does not keep them
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'vite';

const MARK = 'khmerophon-e2e-build';
const KHMER = 'ខ្ញុំទៅផ្សារ'; // nh tv psar
const LATIN = 'kbqzx'; // still in the Sing field: a sentinel that is in no file of the site

/** Build deploy B into `outDir`: the same site, one marker more in its pages. */
export async function buildDeployB(web, outDir) {
  await build({
    root: web, logLevel: 'warn', build: { outDir, emptyOutDir: true },
    plugins: [{ name: 'e2e-deploy-b', transformIndexHtml: (html) => html.replace('</head>', `  <meta name="${MARK}" content="B" />\n  </head>`) }],
  });
}

export const versionOf = (dir) => {
  const m = /const VERSION = "([0-9a-f]+)"/.exec(readFileSync(join(dir, 'sw.js'), 'utf8'));
  if (!m) throw new Error(`${dir}/sw.js has no version`);
  return m[1];
};

/**
 * `siteUrl`: the site's root (base); `appUrl`: the playground (playground/), the page these checks open.
 * `serve(dir)`: the site's server now serves `dir` at the same address; `stopServer()`: no server at all.
 * `newContext()`: a fresh profile (service workers allowed, own-origin only, requests logged by e2e.mjs).
 * Screenshots go to `shots` (status bar with the update button, light and dark); `noteShot(path)` lists them.
 * `onDemand`: { model, urls } of the model sw.js caches only when loaded (its ON_DEMAND list), or null (one model).
 */
export async function deployChecks({ check, siteUrl, appUrl, distA, distB, serve, stopServer, newContext, watch, fail, out, shots, noteShot, onDemand }) {
  const vA = versionOf(distA);
  const vB = versionOf(distB);
  if (vA === vB) throw new Error('deploy B has the same version as A');
  out.deploy = { versionA: vA, versionB: vB };

  /** A page that counts its loads (each reload is one). */
  const open = async (ctx, label) => {
    const p = await ctx.newPage();
    watch(p, label);
    const t = { p, loads: 0 };
    p.on('load', () => { t.loads++; });
    return t;
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  /** Wait for `fn` in the page, across reloads (an evaluate during a navigation just tries again). */
  const until = async (p, fn, arg, what, ms = 120_000) => {
    const end = Date.now() + ms;
    for (;;) {
      try { if (await p.evaluate(fn, arg)) return; } catch { /* the page is navigating */ }
      if (Date.now() > end) {
        const seen = await p.evaluate(() => ({ text: document.getElementById('result')?.dataset.text, sing: document.getElementById('sing')?.value,
          offline: document.body.dataset.offline, model: document.body.dataset.model })).catch(() => null);
        fail(`timed out: ${what} (page: ${JSON.stringify(seen)})`);
      }
      await sleep(150);
    }
  };
  const ready = (p, build, version) => until(p, ([mark, b, v]) => (document.querySelector(`meta[name="${mark}"]`)?.content ?? 'A') === b
    && document.body.dataset.model === 'ready' && document.body.dataset.offline === 'ready'
    && navigator.serviceWorker.controller !== null && window.khmerophonApp?.offline().version === v,
  [MARK, build, version], `build ${build} (version ${version}) ready, offline copy and model`);
  const waitUpdate = (p) => until(p, () => document.body.dataset.offline === 'update', null, 'the page says a new version is ready');
  /** The tab hidden and shown again (another tab in front, then back): the page looks for a new version. */
  const hideShow = async (ctx, p) => {
    const other = await ctx.newPage();
    await other.bringToFront();
    await sleep(200);
    await p.bringToFront();
    await other.close();
    // headless Chromium may keep every tab "visible": then the event is sent as the browser would send it
    if (await p.evaluate(() => window.__e2eSawHidden === true)) return 'real';
    await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    return 'simulated';
  };
  const visibilityProbe = (p) => p.evaluate(() => {
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') window.__e2eSawHidden = true; });
  });
  const control = (p) => p.evaluate(() => {
    const b = document.getElementById('offline-update');
    const top = document.getElementById('update');
    return {
      tag: b?.tagName ?? null, hidden: b ? b.hidden || b.getClientRects().length === 0 : true, disabled: b?.disabled ?? null,
      text: b?.textContent.replace(/\s+/g, ' ').trim() ?? null, top: top ? !top.hidden && top.getClientRects().length > 0 : false,
      badge: !document.getElementById('offline-status').hidden,
    };
  });
  const typed = (p) => p.evaluate(() => ({ text: document.getElementById('result').dataset.text ?? '', sing: document.getElementById('sing').value }));
  const typeText = async (p) => {
    const sing = p.locator('#sing');
    await sing.click();
    await sing.pressSequentially('nh tv psar', { delay: 70 });
    await until(p, (t) => document.getElementById('best')?.dataset.for === t, 'nh tv psar', 'the #1', 20_000);
    await sing.pressSequentially('.', { delay: 70 }); // a mark puts the #1 in, then the mark
    await until(p, (k) => document.getElementById('result').dataset.text === `${k}.`, KHMER, 'the Khmer text', 20_000);
    await sing.pressSequentially(LATIN, { delay: 70 });
    const t = await typed(p);
    if (t.text !== `${KHMER}.` || t.sing !== LATIN) fail(`typed: ${JSON.stringify(t)}`);
    return t;
  };

  const toView = async (p, hash, view) => {
    await p.evaluate((h) => { location.hash = h; }, hash);
    await until(p, (v) => document.body.dataset.view === v, view, `the ${view} view`, 10_000);
  };
  /** Rows in the Eval data view, not downloaded: the site's eval files loaded, row 1 deleted (no input event on the
   *  way); back in an empty playground. */
  const unsavedRows = async (p) => {
    await toView(p, 'collect', 'collect');
    await until(p, () => Boolean(window.khmerophonCollect), null, 'the eval data view', 10_000);
    await p.locator('#col-load-site').click();
    await until(p, () => window.khmerophonCollect.rows() > 0, null, 'rows loaded', 10_000);
    await p.getByRole('button', { name: 'Delete row 1', exact: true }).click();
    await until(p, () => window.khmerophonCollect.unsaved().length > 0, null, 'rows not downloaded', 10_000);
    await toView(p, '', 'playground');
    if (JSON.stringify(await typed(p)) !== JSON.stringify({ text: '', sing: '' })) fail('the playground is not empty');
  };
  const downloadAll = async (p) => {
    const sel = { 'real_chat.tsv': '#col-dl-real', 'context.tsv': '#col-dl-context', 'training_consent.tsv': '#col-dl-consent' };
    for (const f of await p.evaluate(() => window.khmerophonCollect.unsaved())) {
      await Promise.all([p.waitForEvent('download', { timeout: 10_000 }), p.locator(sel[f]).click()]);
    }
    await until(p, () => window.khmerophonCollect.unsaved().length === 0, null, 'every file downloaded', 10_000);
  };

  await check('update: empty page', async () => {
    await serve(distA);
    const ctx = await newContext();
    try {
      const tab = await open(ctx, 'update: empty');
      const { p } = tab;
      await p.goto(appUrl, { waitUntil: 'load' });
      await ready(p, 'A', vA);
      await serve(distB); // the deploy
      tab.loads = 0;
      await p.goto(appUrl, { waitUntil: 'load' }); // a returning visit
      const t0 = Date.now();
      await ready(p, 'B', vB);
      const tookMs = Date.now() - t0;
      if (tab.loads !== 2) fail(`${tab.loads - 1} automatic reloads (want 1)`);
      await sleep(3000);
      if (tab.loads !== 2) fail(`reloaded again: ${tab.loads - 1} automatic reloads`);
      const applied = await p.evaluate(() => sessionStorage.getItem('khmerophon.updated'));
      if (applied !== JSON.stringify([vB])) fail(`sessionStorage khmerophon.updated: ${applied}`);
      out.deploy.emptyPage = { automaticReloads: tab.loads - 1, bMs: tookMs };
      return out.deploy.emptyPage;
    } finally {
      await ctx.close();
    }
  });

  await check('update: no reload loop', async () => {
    await serve(distA);
    const ctx = await newContext();
    try {
      const tab = await open(ctx, 'update: loop');
      const { p } = tab;
      await p.goto(appUrl, { waitUntil: 'load' });
      await ready(p, 'A', vA);
      await serve(distB);
      tab.loads = 0;
      await p.goto(appUrl, { waitUntil: 'load' });
      await ready(p, 'B', vB); // one automatic reload into B (as above)
      await visibilityProbe(p);
      // the server goes back to A: for this tab A is a new version, never applied on its own before
      await serve(distA);
      tab.loads = 0;
      const shown = await hideShow(ctx, p);
      await ready(p, 'A', vA);
      if (tab.loads !== 1) fail(`back to A: ${tab.loads} reloads (want 1)`);
      // and to B again: B was applied on its own once in this tab, so it waits for the button
      await visibilityProbe(p);
      await serve(distB);
      tab.loads = 0;
      await hideShow(ctx, p);
      await waitUpdate(p);
      await sleep(3000);
      if (tab.loads !== 0) fail(`B a second time: ${tab.loads} reloads (want 0: once per version)`);
      const c = await control(p);
      if (c.hidden) fail(`the update button is not shown: ${JSON.stringify(c)}`);
      return { reloadsIntoA: 1, reloadsIntoBAgain: tab.loads, button: c.text, tabShownAgain: shown };
    } finally {
      await ctx.close();
    }
  });

  let after = null; // the page updated by its button, for the offline check
  await check('update: typed text stays', async () => {
    await serve(distA);
    const ctx = await newContext();
    let keep = false;
    try {
      const tab = await open(ctx, 'update: typed');
      const { p } = tab;
      await p.goto(appUrl, { waitUntil: 'load' });
      await ready(p, 'A', vA);
      await visibilityProbe(p);
      const before = await typeText(p);
      await serve(distB);
      tab.loads = 0;
      await hideShow(ctx, p);
      await waitUpdate(p);
      await sleep(3000); // B installed and waiting: the page must not reload under the text
      if (tab.loads !== 0) fail(`the page with typed text reloaded (${tab.loads})`);
      const kept = await typed(p);
      if (JSON.stringify(kept) !== JSON.stringify(before)) fail(`typed text changed: ${JSON.stringify(kept)}`);
      const c = await control(p);
      if (c.tag !== 'BUTTON' || c.hidden || c.disabled || !c.top || c.badge) fail(`update controls: ${JSON.stringify(c)}`);
      const btn = p.locator('.statusbar').getByRole('button', { name: 'New version ready Update', exact: true });
      if (await btn.count() !== 1) fail(`no button named "New version ready Update" in the status bar (${c.text})`);
      await btn.focus();
      if (await p.evaluate(() => document.activeElement?.id) !== 'offline-update') fail('the status bar button takes no keyboard focus');
      await p.evaluate(() => document.activeElement.blur());
      for (const scheme of ['light', 'dark']) { // the status bar with the button, desktop, both themes
        await p.emulateMedia({ colorScheme: scheme });
        await sleep(300);
        const path = join(shots, `desktop-update-statusbar-${scheme}.png`);
        await p.locator('.statusbar').screenshot({ path });
        noteShot(path);
      }
      await p.emulateMedia({ colorScheme: 'light' });
      let asked = null;
      p.once('dialog', (d) => { asked = d.message(); void d.accept(); });
      await btn.click();
      await ready(p, 'B', vB);
      if (!asked || !/cleared/.test(asked)) fail(`no question before the typed text is cleared: ${asked}`);
      if (tab.loads !== 1) fail(`${tab.loads} reloads after the button (want 1)`);
      const now = await typed(p);
      if (now.text !== '' || now.sing !== '') fail(`text after the update: ${JSON.stringify(now)}`);
      // the typed text was written nowhere: storage, IndexedDB, the offline copy (exactly the build's files)
      const sw = readFileSync(join(distB, 'sw.js'), 'utf8'); // PRECACHE only: the ON_DEMAND model files were never loaded here
      const precache = [...sw.slice(sw.indexOf('const PRECACHE = ['), sw.indexOf('const ON_DEMAND = [')).matchAll(/^ {2}\{"path":"([^"]+)"/gm)].map((m) => m[1]);
      const st = await p.evaluate(async () => {
        const dump = (s) => Object.fromEntries(Array.from({ length: s.length }, (_, i) => [s.key(i), s.getItem(s.key(i))]));
        const files = {};
        for (const name of await caches.keys()) {
          const c = await caches.open(name);
          files[name] = [];
          for (const req of await c.keys()) {
            const type = (await c.match(req)).headers.get('content-type') ?? '';
            const body = /text|json|javascript|svg|tab-separated/.test(type) ? await (await c.match(req)).text() : '';
            files[name].push({ url: req.url, body });
          }
        }
        const dbs = indexedDB.databases ? (await indexedDB.databases()).map((d) => d.name) : [];
        return { local: dump(localStorage), session: dump(sessionStorage), dbs, files };
      });
      const names = Object.keys(st.files);
      if (names.length !== 1 || names[0] !== `khmerophon-${vB}`) fail(`caches: ${names.join(', ')}`);
      const base = new URL('.', new URL(siteUrl)).href;
      const urls = st.files[names[0]].map((f) => f.url.slice(base.length)).sort();
      if (JSON.stringify(urls) !== JSON.stringify([...precache].sort())) fail('the offline copy holds files that are not the build\'s');
      const everything = JSON.stringify([st.local, st.session, st.dbs, st.files]);
      if (everything.includes(LATIN)) fail('the Latin still typed is in the browser storage');
      if (JSON.stringify([st.local, st.session, st.dbs]).includes(KHMER)) fail('the Khmer text is in the browser storage');
      if (Object.keys(st.session).some((k) => k !== 'khmerophon.updated')) fail(`sessionStorage keys: ${Object.keys(st.session).join(', ')}`);
      after = { ctx, p, tab };
      keep = true;
      return { asked: asked.slice(0, 60), reloads: tab.loads, control: c.text, cachedFiles: urls.length };
    } finally {
      if (!keep) await ctx.close();
    }
  });

  // right after: a later check serves A again, and this page's own check on load must not see that
  await check('update: offline after', async () => {
    if (!after) fail('no updated page (the "typed text stays" check failed)');
    const { ctx, p, tab } = after;
    try {
      await ctx.setOffline(true);
      await stopServer();
      tab.loads = 0;
      await p.reload({ waitUntil: 'load' });
      await ready(p, 'B', vB);
      const sing = p.locator('#sing');
      await sing.click();
      await sing.pressSequentially('nh tv psar', { delay: 70 });
      await until(p, (t) => document.getElementById('best')?.dataset.for === t, 'nh tv psar', '#1 offline', 20_000);
      const best = await p.locator('#best').textContent();
      if (best !== KHMER) fail(`offline #1: "${best}"`);
      if (tab.loads !== 1) fail(`${tab.loads} loads offline (want 1)`);
      return { build: 'B', best };
    } finally {
      await ctx.setOffline(false).catch(() => {});
      await ctx.close();
    }
  });

  await check('update: typed in another view', async () => {
    await serve(distA);
    const ctx = await newContext();
    try {
      const tab = await open(ctx, 'update: A/B input');
      const { p } = tab;
      await p.goto(appUrl, { waitUntil: 'load' });
      await ready(p, 'A', vA);
      await visibilityProbe(p);
      await p.evaluate(() => { location.hash = 'ab'; });
      await until(p, () => document.getElementById('ab-input') !== null, null, 'the A/B view', 10_000);
      await p.locator('#ab-input').press('End');
      await p.locator('#ab-input').pressSequentially(' kh', { delay: 50 }); // typed into the A/B view's own field
      await p.getByRole('link', { name: 'Playground', exact: true }).first().click();
      await until(p, () => document.body.dataset.view === 'playground', null, 'back in the playground', 10_000);
      if (JSON.stringify(await typed(p)) !== JSON.stringify({ text: '', sing: '' })) fail('the playground is not empty');
      await serve(distB);
      tab.loads = 0;
      await hideShow(ctx, p);
      await waitUpdate(p);
      await sleep(3000);
      if (tab.loads !== 0) fail(`reloaded with text in the A/B field (${tab.loads})`);
      const c = await control(p);
      if (c.hidden) fail('no update button');
      return { reloads: tab.loads, button: c.text };
    } finally {
      await ctx.close();
    }
  });

  await check('update: Eval rows not downloaded', async () => {
    await serve(distA);
    const ctx = await newContext();
    try {
      const tab = await open(ctx, 'update: eval rows');
      const { p } = tab;
      await p.goto(appUrl, { waitUntil: 'load' });
      await ready(p, 'A', vA);
      await visibilityProbe(p);
      await unsavedRows(p);
      let leaveAsked = 0;
      p.on('dialog', (d) => { if (d.type() === 'beforeunload') leaveAsked++; void d.dismiss(); });
      await serve(distB);
      tab.loads = 0;
      await hideShow(ctx, p);
      await waitUpdate(p);
      await sleep(3000);
      if (tab.loads !== 0 || leaveAsked) fail(`rows not downloaded: ${tab.loads} reloads, ${leaveAsked} leave warnings`);
      if (await p.evaluate(() => document.body.inert)) fail('the page stayed frozen');
      const c = await control(p);
      if (c.hidden) fail('no update button');
      // downloaded: the empty page may update on its own (the next time the tab shows)
      await toView(p, 'collect', 'collect');
      await downloadAll(p);
      await toView(p, '', 'playground');
      await visibilityProbe(p);
      await hideShow(ctx, p);
      await ready(p, 'B', vB);
      if (tab.loads !== 1 || leaveAsked) fail(`after the download: ${tab.loads} reloads (want 1), ${leaveAsked} leave warnings`);
      return { reloadsWithRows: 0, reloadsAfter: tab.loads };
    } finally {
      await ctx.close();
    }
  });

  await check('update: Stay on the leave warning', async () => {
    // the button with rows not downloaded: the visitor agrees to update, then answers "Stay" to the browser's leave
    // warning: the page keeps its rows, gets its input back (at most 10 s), keeps the button, reloads on its own never
    await serve(distA);
    const ctx = await newContext();
    try {
      const tab = await open(ctx, 'update: stay');
      const { p } = tab;
      await p.goto(appUrl, { waitUntil: 'load' });
      await ready(p, 'A', vA);
      await unsavedRows(p);
      await serve(distB);
      tab.loads = 0;
      await visibilityProbe(p);
      await hideShow(ctx, p);
      await waitUpdate(p);
      const seen = [];
      p.on('dialog', (d) => { seen.push(d.type()); void (d.type() === 'beforeunload' ? d.dismiss() : d.accept()); });
      await p.locator('#offline-update').click();
      await until(p, () => !document.body.inert && document.body.dataset.offline === 'update'
        && !document.getElementById('offline-update').hidden, null, 'input back after "Stay"', 15_000);
      if (seen.join() !== 'confirm,beforeunload') fail(`dialogs: ${seen.join()}`);
      await sleep(2000);
      if (tab.loads !== 0) fail(`reloaded after "Stay" (${tab.loads})`);
      const rows = await p.evaluate(() => ({ rows: window.khmerophonCollect.rows(), unsaved: window.khmerophonCollect.unsaved().length }));
      if (!(rows.rows > 0 && rows.unsaved > 0)) fail(`rows after "Stay": ${JSON.stringify(rows)}`);
      return { dialogs: seen, reloads: tab.loads, rowsKept: rows.rows };
    } finally {
      await ctx.close();
    }
  });

  await check('update: two tabs', async () => {
    await serve(distA);
    const ctx = await newContext();
    try {
      const one = await open(ctx, 'update: tab with text');
      await one.p.goto(appUrl, { waitUntil: 'load' });
      await ready(one.p, 'A', vA);
      await visibilityProbe(one.p);
      const before = await typeText(one.p);
      const two = await open(ctx, 'update: empty tab');
      await serve(distB);
      one.loads = 0;
      await two.p.goto(appUrl, { waitUntil: 'load' }); // a second tab opens after the deploy
      await waitUpdate(two.p);
      await sleep(3000);
      if (two.loads !== 1) fail(`the empty tab reloaded on its own with another tab open (${two.loads - 1})`);
      const emptyTabAutoReloads = two.loads - 1;
      await hideShow(ctx, one.p);
      await waitUpdate(one.p);
      // Update in the empty tab: it reloads into B; the new version takes over the other tab, which keeps its text
      await two.p.locator('#offline-update').click();
      await ready(two.p, 'B', vB);
      await until(one.p, () => document.body.dataset.offline === 'update' && !document.getElementById('offline-update').hidden,
        null, 'the tab with text still offers the update', 10_000);
      await sleep(2000);
      if (one.loads !== 0) fail(`the tab with typed text reloaded (${one.loads})`);
      const kept = await typed(one.p);
      if (JSON.stringify(kept) !== JSON.stringify(before)) fail(`typed text changed in the other tab: ${JSON.stringify(kept)}`);
      let asked = false;
      one.p.once('dialog', (d) => { asked = true; void d.accept(); });
      await one.p.locator('#offline-update').click();
      await ready(one.p, 'B', vB);
      if (!asked) fail('no question before the typed text is cleared');
      return { emptyTabAutoReloads, textTabKept: true };
    } finally {
      await ctx.close();
    }
  });

  await check('update: picked model kept', async () => {
    if (!onDemand) return { skipped: 'this build has only one model' };
    const { model, urls } = onDemand;
    /** How many of `urls` the cache `name` holds, and how many of those carry the on-demand mark. */
    const count = (p, name) => p.evaluate(async ([n, us]) => {
      const c = await caches.open(n);
      let held = 0;
      let marked = 0;
      for (const u of us) {
        const r = await c.match(u);
        if (r) held++;
        if (r?.headers.get('X-Khmerophon-Kept') === 'on-demand') marked++;
      }
      return { held, marked };
    }, [name, urls]);
    const allMarked = (p, name, what) => until(p, async ([n, us]) => {
      const c = await caches.open(n);
      for (const u of us) if ((await c.match(u))?.headers.get('X-Khmerophon-Kept') !== 'on-demand') return false;
      return true;
    }, [name, urls], what, 30_000);
    const result = {};

    // picked on A: carried into B's cache, not downloaded again
    await serve(distA);
    let ctx = await newContext();
    try {
      const fetched = [];
      ctx.on('request', (r) => { if (r.serviceWorker()) fetched.push(r.url().split('?')[0]); });
      const { p } = await open(ctx, 'update: picked model');
      await p.goto(appUrl, { waitUntil: 'load' });
      await ready(p, 'A', vA);
      const n = await p.evaluate(() => window.khmerophonApp.loads);
      await p.locator(`label[for="model-pick-${model}"]`).click();
      await until(p, (x) => window.khmerophonApp.loads > x && document.body.dataset.model === 'ready', n, `the ${model} model loaded on A`);
      await allMarked(p, `khmerophon-${vA}`, `its files cached by A`);
      await serve(distB);
      const from = fetched.length;
      await p.goto(appUrl, { waitUntil: 'load' }); // a returning visit: one automatic reload into B
      await ready(p, 'B', vB);
      const inB = await count(p, `khmerophon-${vB}`);
      if (inB.marked !== urls.length) fail(`B's cache: ${JSON.stringify(inB)} of ${urls.length} files (want all, marked)`);
      const again = fetched.slice(from).filter((u) => urls.includes(u));
      if (again.length) fail(`downloaded again after the update: ${again.join(', ')}`);
      const on = await p.evaluate(() => window.khmerophonApp.engine().model);
      if (on !== model) fail(`B runs ${on} (want ${model}, the picked one)`);
      result.picked = { model, carried: inB.marked, downloadedAgain: 0 };
    } finally {
      await ctx.close();
    }

    // only precached by an older version (no mark), never picked: B does not keep them
    await serve(distA);
    ctx = await newContext();
    try {
      const { p } = await open(ctx, 'update: precached model');
      await p.goto(appUrl, { waitUntil: 'load' });
      await ready(p, 'A', vA);
      await p.evaluate(async (us) => {
        const legacy = await caches.open('khmerophon-0-precached'); // as an older version's precache: no mark
        for (const u of us) await legacy.put(u, new Response(await (await fetch(u)).arrayBuffer()));
      }, urls);
      await allMarked(p, `khmerophon-${vA}`, 'the fetches cached by A');
      await p.evaluate(async ([n, us]) => { const c = await caches.open(n); for (const u of us) await c.delete(u); }, [`khmerophon-${vA}`, urls]);
      await serve(distB);
      await p.goto(appUrl, { waitUntil: 'load' });
      await ready(p, 'B', vB);
      const inB = await count(p, `khmerophon-${vB}`);
      if (inB.held) fail(`B kept ${inB.held} file(s) an older version only precached`);
      const left = await p.evaluate(async () => (await caches.keys()).filter((k) => k.startsWith('khmerophon-')));
      if (left.length !== 1) fail(`caches after the update: ${left.join(', ')} (want only B's)`);
      result.precachedOnly = { kept: inB.held };
    } finally {
      await ctx.close();
    }
    return result;
  });
}
