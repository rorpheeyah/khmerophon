#!/usr/bin/env node
/**
 * End-to-end test of the playground: the built site (base /khmerophon/, or KHMEROPHON_BASE) served by
 * `vite preview`, in headless Chromium at phone size. Markdown report on stdout, logs on stderr.
 *
 *   npm run e2e                     # vite build, then the checks below
 *   npm run e2e -- --no-build       # use the existing dist/
 *   npm run e2e -- --headed         # watch it
 *
 * Checks (each pass/fail, all run even when one fails):
 *   load            the page loads the model (time recorded); the loading stages were shown in order
 *                   (download, build sessions, warm up, ready) and the loading card is gone when ready
 *   type            "nh tv psar" key by key: #1 = ខ្ញុំទៅផ្សារ, the top-5 list appears
 *   tap             tapping a candidate puts it in the text, the input is empty again
 *   keyboard rules  space with empty input, a mark after #1, backspace into the text, a fast commit,
 *                   typing on while that commit waits for the model
 *   copy            Copy puts the text on the clipboard and shows "Copied"
 *   paste           a pasted sentence follows the same rules (#1 before ",", the rest stays Latin)
 *   settings        beam size 3 and chunk size 4 in the panel: still converts (short and chunked input)
 *   greedy only     #1 without a top-5 list, then back to the app defaults
 *   latency         a few sentences typed: p50/p95 > 0 with sample counts for #1 and top-5, chart drawn, reset
 *   views           rail "Parity check" and back: one page (no reload), the model loaded once; the parity run starts
 *                   on that model; typing in the playground while the run goes on still gets its #1; Back works,
 *                   also to an entry made by the skip link (#main)
 *   failed + Retry  (own profile, no service worker) the encoder download fails: failed state with Retry, Latin goes
 *                   in as typed; Retry loads the model and "nh tv psar" converts
 *   offline ready   the service worker controls the page and has every file cached
 *   offline reload  offline + server stopped, reload: page and model load, "nh tv psar" still converts
 *   parity offline  the old address parity.html redirects to the parity view, which runs the eval files offline
 *   same-origin     every request of the run went to the site's own origin (others are blocked)
 *   no page errors  no uncaught error and no console.error
 *
 * Exit: 0 = all pass, 1 = a check failed, 2 = setup error. Writes out/e2e.json and screenshots in out/e2e/.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { build, preview } from 'vite';

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MODEL_FILES = ['encoder.int8.onnx', 'decoder.int8.onnx', 'tokenizer.json', 'abbreviations.tsv'];
const { values: args } = parseArgs({
  options: {
    'no-build': { type: 'boolean', default: false },
    headed: { type: 'boolean', default: false },
    out: { type: 'string', default: join(web, 'out/e2e.json') },
    shots: { type: 'string', default: join(web, 'out/e2e') },
  },
});

const KHMER = 'ខ្ញុំទៅផ្សារ'; // nh tv psar (docs/eval/real_chat.tsv)
const SOK = 'សុខសប្បាយទេ'; // sok sabay te
const TOS = 'តោះញ៉ាំបាយ'; // tos nham bay
const SENTENCES = ['nh tv psar', 'sok sabay te', 'tos nham bay', 'mae ng ov', 'nh jg tv sala rean', 'tngai nis nh rovul nas'];

class UsageError extends Error {}
const fail = (msg) => { throw new Error(msg); };
const hasKhmer = (s) => /[ក-៿]/.test(s);

async function main() {
  for (const f of MODEL_FILES) {
    if (!existsSync(join(web, 'public/models/akkhara-mini', f))) {
      throw new UsageError(`web/public/models/akkhara-mini/${f} is missing: run "npm run model" in web/ first`);
    }
  }
  if (!args['no-build']) {
    console.error('[e2e] vite build');
    await build({ root: web, logLevel: 'warn' });
  } else if (!existsSync(join(web, 'dist/sw.js'))) {
    throw new UsageError('dist/ has no sw.js: run without --no-build (or npm run build)');
  }
  const server = await preview({ root: web, logLevel: 'warn', preview: { host: '127.0.0.1', port: 4173, strictPort: false, open: false } });
  const siteUrl = server.resolvedUrls?.local[0];
  if (!siteUrl) throw new Error('vite preview did not report a URL');
  const origin = new URL(siteUrl).origin;
  const base = new URL(siteUrl).pathname; // "/khmerophon/" unless KHMEROPHON_BASE says otherwise
  let serverOpen = true;
  const stopServer = async () => {
    if (!serverOpen) return;
    serverOpen = false;
    server.httpServer.closeAllConnections?.();
    await new Promise((r) => server.httpServer.close(r));
  };
  console.error(`[e2e] serving dist/ at ${siteUrl}`);
  mkdirSync(args.shots, { recursive: true });

  const browser = await chromium.launch({ headless: !args.headed });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    colorScheme: 'light', serviceWorkers: 'allow',
  });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  const requests = [];
  const foreign = [];
  const pageErrors = [];
  context.on('request', (r) => requests.push({ url: r.url(), type: r.resourceType(), sw: Boolean(r.serviceWorker()) }));
  await context.route((u) => !['data:', 'blob:'].includes(u.protocol) && u.origin !== origin, (route) => {
    foreign.push(route.request().url());
    return route.abort('blockedbyclient');
  });
  const watch = (p, label) => {
    p.on('pageerror', (e) => pageErrors.push(`${label}: ${e.message}`));
    p.on('console', (m) => { if (m.type() === 'error') pageErrors.push(`${label}: console.error: ${m.text()}`); });
  };

  const checks = [];
  const out = { site: siteUrl, load: null, latency: null, offline: null, screenshots: [] };
  const check = async (name, fn) => {
    const t0 = Date.now();
    try {
      const detail = await fn();
      checks.push({ name, pass: true, ms: Date.now() - t0, detail: detail ?? null });
      console.error(`[e2e] pass  ${name}`);
    } catch (e) {
      checks.push({ name, pass: false, ms: Date.now() - t0, error: e instanceof Error ? e.message : String(e) });
      console.error(`[e2e] FAIL  ${name}: ${e instanceof Error ? e.message : e}`);
    }
  };

  const page = await context.newPage();
  watch(page, 'index.html');
  const sing = page.locator('#sing');
  const shot = async (name) => {
    const path = join(args.shots, `${name}.png`);
    await page.evaluate(() => window.scrollTo(0, 0)); // sticky header at the top of a full-page shot
    await page.waitForTimeout(300); // theme / layout changes settle
    await page.screenshot({ path, fullPage: true });
    out.screenshots.push(relative(web, path));
  };
  const resultText = () => page.locator('#result').evaluate((e) => e.dataset.text ?? '');
  const waitReady = async () => {
    await page.waitForFunction(() => document.body.dataset.model !== 'loading', null, { timeout: 60_000 });
    const state = await page.evaluate(() => document.body.dataset.model);
    if (state !== 'ready') fail(`model ${state}: ${await page.locator('#model-status').textContent()}`);
  };
  /** the top-5 list (fresh, for exactly `text`) and the #1 */
  const waitTop5 = async (text, timeout = 20_000) => {
    await page.waitForFunction((t) => document.getElementById('top5')?.dataset.for === t
      && document.getElementById('best')?.dataset.for === t, text, { timeout });
    return page.evaluate(() => ({
      best: document.getElementById('best').textContent,
      items: [...document.querySelectorAll('#top5 .chip:not(.keep) .txt')].map((e) => e.textContent),
      keep: document.querySelector('#top5 .chip.keep .txt')?.textContent ?? null,
    }));
  };
  const waitBest = async (text, timeout = 20_000) => {
    await page.waitForFunction((t) => document.getElementById('best')?.dataset.for === t, text, { timeout });
    return page.locator('#best').textContent();
  };
  const typeKeys = (s, delay = 70) => sing.pressSequentially(s, { delay });
  const panelRow = (id) => page.locator(`#${id} td`).allTextContents().then((c) => ({ n: Number(c[0]), p50: Number(c[1]), p95: Number(c[2]) }));
  const setStepper = async (key, target) => {
    for (let i = 0; i < 20; i++) {
      const v = Number(await page.locator(`.stepper[data-key="${key}"] output`).textContent());
      if (v === target) return;
      await page.locator(`.stepper[data-key="${key}"] button[data-step="${v > target ? -1 : 1}"]`).click();
    }
    fail(`stepper ${key} did not reach ${target}`);
  };
  const waitApplied = (part) => page.waitForFunction((p) => document.getElementById('applied')?.textContent.includes(p), part, { timeout: 10_000 });

  try {
    await check('load', async () => {
      await page.goto(siteUrl, { waitUntil: 'load' });
      await waitReady();
      const h = await page.evaluate(() => window.khmerophonApp.load);
      out.load = { fetchMs: h.loadTimes.fetchMs, encoderSessionMs: h.loadTimes.encoderSessionMs,
        decoderSessionMs: h.loadTimes.decoderSessionMs, parseMs: h.loadTimes.parseMs, modelMs: h.loadTimes.totalMs,
        warmupMs: h.warmupMs, readyAfterPageOpenMs: h.readyAtMs, fromCache: h.fromCache, bytes: h.loadTimes.bytes };
      const status = await page.locator('#model-status').textContent();
      if (!/^Model ready in /.test(status)) fail(`status line: ${status}`);
      const stages = await page.evaluate(() => window.khmerophonApp.stages.map((x) => x.stage));
      const want = ['download', 'build', 'warmup', 'ready'];
      if (stages.filter((x) => want.includes(x)).join() !== want.join()) fail(`loading stages shown: ${stages.join(' > ')}`);
      if (await page.locator('#load-card').isVisible()) fail('loading card still shown after ready');
      out.load.stages = stages;
      return out.load;
    });

    await check('type nh tv psar', async () => {
      await sing.click();
      await typeKeys('nh tv psar');
      const r = await waitTop5('nh tv psar');
      if (r.best !== KHMER) fail(`#1 is "${r.best}", expected ${KHMER}`);
      if (r.items.length < 2) fail(`top-5 has ${r.items.length} items`);
      if (r.items[0] !== KHMER) fail(`top-5 #1 is "${r.items[0]}"`);
      if (r.keep !== '“nh tv psar”') fail(`keep-as-typed chip: ${r.keep}`);
      const lat = await page.evaluate(() => window.khmerophonApp.latency());
      if (!(lat.quick.n > 0)) fail('no #1 timing recorded');
      await shot('phone-light');
      await page.emulateMedia({ colorScheme: 'dark' });
      await shot('phone-dark');
      await page.emulateMedia({ colorScheme: 'light' });
      return r;
    });

    await check('tap candidate', async () => {
      await page.locator('#top5 .chip.first').tap();
      await page.waitForFunction(() => document.getElementById('result').dataset.text !== '', null, { timeout: 5000 });
      const text = await resultText();
      if (text !== KHMER) fail(`text is "${text}"`);
      if ((await sing.inputValue()) !== '') fail('input not cleared');
      if (await page.locator('#top5 .chip').count()) fail('suggestions still shown');
      const focused = await page.evaluate(() => document.activeElement?.id);
      return { text, focusAfterTap: focused };
    });

    await check('keyboard rules', async () => {
      await sing.focus();
      await typeKeys(' '); // empty input: a literal space goes into the text
      if ((await resultText()) !== `${KHMER} `) fail(`after space: "${await resultText()}"`);
      await typeKeys('sok sabay te');
      await waitTop5('sok sabay te');
      await typeKeys('.'); // , . ? " ! insert the #1, then the mark
      await page.waitForFunction((t) => document.getElementById('result').dataset.text === t, `${KHMER} ${SOK}.`, { timeout: 5000 })
        .catch(async () => fail(`after ".": "${await resultText()}"`));
      await sing.press('Backspace'); // empty input: deletes from the text
      if ((await resultText()) !== `${KHMER} ${SOK}`) fail(`after backspace: "${await resultText()}"`);
      await typeKeys(' tos nham bay.', 0); // fast: the mark can come before the #1 is on screen
      const want = `${KHMER} ${SOK} ${TOS}.`;
      await page.waitForFunction((t) => document.getElementById('result').dataset.text === t, want, { timeout: 10_000 })
        .catch(async () => fail(`fast commit: "${await resultText()}"`));
      // typing on right after a mark (the commit may still wait for the model): the new Latin gets its #1
      await typeKeys('sok', 0);
      await waitBest('sok');
      for (let i = 0; i < 3; i++) await sing.press('Backspace');
      if ((await sing.inputValue()) !== '' || (await resultText()) !== want) fail('typing on after a mark changed the text');
      return { text: await resultText() };
    });

    await check('copy', async () => {
      const text = await resultText();
      await page.locator('#copy').click();
      await page.waitForFunction(() => document.getElementById('copy').textContent === 'Copied', null, { timeout: 5000 });
      const clip = await page.evaluate(() => navigator.clipboard.readText());
      if (clip !== text) fail(`clipboard "${clip}" != text "${text}"`);
      return { clipboard: clip };
    });

    await check('paste', async () => {
      await page.locator('#clear').click();
      await page.evaluate(() => navigator.clipboard.writeText('nh tv psar, tos nham bay'));
      await sing.focus();
      await sing.press('ControlOrMeta+V'); // same rules as typing: the #1 before ",", then the rest stays Latin
      await page.waitForFunction((t) => document.getElementById('result').dataset.text === t, `${KHMER}, `, { timeout: 10_000 })
        .catch(async () => fail(`after paste: "${await resultText()}"`));
      if ((await sing.inputValue()) !== 'tos nham bay') fail(`input after paste: "${await sing.inputValue()}"`);
      const r = await waitTop5('tos nham bay');
      if (r.best !== TOS) fail(`#1 after paste: "${r.best}"`);
      await page.locator('#top5 .chip.first').tap();
      if ((await resultText()) !== `${KHMER}, ${TOS}`) fail(`after tap: "${await resultText()}"`);
      return { text: await resultText() };
    });

    await check('settings: beam 3, chunk 4', async () => {
      const panel = page.locator('#panel');
      if (!(await panel.evaluate((d) => d.open))) await page.locator('#panel > summary').click();
      await setStepper('beams', 3);
      await setStepper('chunkWords', 4);
      await waitApplied('3 beams · 4-word chunks');
      await page.locator('#clear').click();
      await sing.focus();
      await typeKeys('nh tv psar');
      const a = await waitTop5('nh tv psar');
      if (a.best !== KHMER) fail(`#1 with beam 3: "${a.best}"`);
      if (a.items.length < 1 || a.items.length > 5) fail(`top-5 has ${a.items.length} items`);
      await sing.press('Enter');
      if ((await resultText()) !== KHMER) fail(`after Enter: "${await resultText()}"`);
      const long = 'tos nham bay nh tv psar'; // 6 words = chunks of 4 + 2
      await typeKeys(` ${long}`);
      const b = await waitTop5(long);
      if (!hasKhmer(b.best)) fail(`#1 for 6 words in 4-word chunks: "${b.best}"`);
      await sing.press('Enter');
      return { beam3: a, chunked: b, text: await resultText() };
    });

    await check('greedy only', async () => {
      await page.locator('#greedy').check();
      await waitApplied('greedy only');
      await page.locator('#clear').click();
      await sing.focus();
      await typeKeys('nh tv psar');
      const best = await waitBest('nh tv psar');
      if (best !== KHMER) fail(`greedy #1: "${best}"`);
      await page.waitForTimeout(600);
      if (await page.locator('#top5 .chip:not(.keep)').count()) fail('top-5 list shown in greedy-only mode');
      const meta = await page.locator('#top5-meta').textContent();
      if (!meta.includes('greedy only')) fail(`top-5 label: ${meta}`);
      await page.locator('#defaults').click();
      await waitApplied('(app defaults)');
      await page.locator('#clear').click();
      return { best, top5Label: meta };
    });

    await check('latency readout', async () => {
      await page.locator('#lat-reset').click();
      const zero = await panelRow('lat-quick');
      if (zero.n !== 0) fail(`reset left ${zero.n} samples`);
      await sing.focus();
      for (const s of SENTENCES) { // like a person: a key every 120 ms, a pause, then Enter
        await typeKeys(s, 120);
        await waitTop5(s);
        await sing.press('Enter');
        await typeKeys(' ');
      }
      const quick = await panelRow('lat-quick');
      const top5 = await panelRow('lat-top5');
      for (const [k, r] of [['#1', quick], ['top-5', top5]]) {
        if (!(r.n > 0 && r.p50 > 0 && r.p95 > 0 && r.p95 >= r.p50)) fail(`${k}: n ${r.n}, p50 ${r.p50}, p95 ${r.p95}`);
      }
      const bars = await page.locator('#chart-quick rect').count();
      const bars5 = await page.locator('#chart-top5 rect').count();
      if (!bars || !bars5) fail(`chart bars: #1 ${bars}, top-5 ${bars5}`);
      out.latency = { sentences: SENTENCES, keyDelayMs: 120, quick, top5 };
      await page.setViewportSize({ width: 1280, height: 900 });
      await shot('desktop-light');
      await page.emulateMedia({ colorScheme: 'dark' });
      await shot('desktop-dark');
      await page.emulateMedia({ colorScheme: 'light' });
      await page.setViewportSize({ width: 390, height: 844 });
      await shot('phone-panel-light');
      return { quick, top5, chartBars: { quick: bars, top5: bars5 }, text: await resultText() };
    });

    await check('views: one page, one model', async () => {
      await page.evaluate(() => { window.__samePage = true; });
      const link = (name) => page.getByRole('link', { name, exact: true }).first();
      await page.evaluate(() => document.querySelector('.skip-link').click()); // a hash that is not a view (#main)
      if (await page.evaluate(() => document.body.dataset.view) !== 'playground') fail('the skip link changed the view');
      let t = Date.now();
      await link('Parity check').click();
      await page.waitForFunction(() => document.body.dataset.view === 'parity'
        && document.getElementById('run-badge')?.offsetParent !== null, null, { timeout: 10_000 });
      const toParityMs = Date.now() - t;
      if (new URL(page.url()).hash !== '#parity') fail(`URL after the switch: ${page.url()}`);
      const skip = await page.locator('.skip-link').textContent();
      if (skip !== 'Skip to the results') fail(`skip link in the parity view: "${skip}"`);
      // the run starts on the model that is already loaded (no second load)
      await page.waitForFunction(() => /^(Typing row|Timing per key|Done)/.test(document.getElementById('run-status')?.textContent ?? ''),
        null, { timeout: 10_000 }).catch(async () => fail(`parity run did not start: ${await page.locator('#run-status').textContent()}`));
      await shot('phone-parity-light');
      // Back while the run goes on (to the skip link's #main entry): the playground is there at once, and typing
      // still gets its #1
      t = Date.now();
      await page.goBack();
      await page.waitForFunction(() => document.body.dataset.view === 'playground' && document.body.dataset.model === 'ready',
        null, { timeout: 5_000 }).catch(async () => fail(`after Back: view ${await page.evaluate(() => document.body.dataset.view)}, ${page.url()}`));
      const backMs = Date.now() - t;
      await page.locator('#clear').click();
      await sing.focus();
      await typeKeys('nh tv psar');
      const best = await waitBest('nh tv psar', 30_000);
      if (best !== KHMER) fail(`#1 while the parity run goes on: "${best}"`);
      await sing.press('Enter');
      // and to the parity view again: the run finishes (or has finished) on the same model
      await link('Parity check').click();
      await page.waitForFunction(() => document.body.dataset.parity === 'done' || document.body.dataset.parity === 'error',
        null, { timeout: 180_000 });
      const res = await page.evaluate(() => ({ error: window.khmerophonParity?.error ?? null,
        rows: (window.khmerophonParity?.result?.doc.real_chat.summary.rows ?? 0) + (window.khmerophonParity?.result?.doc.context.summary.rows ?? 0),
        top1: (window.khmerophonParity?.result?.doc.real_chat.summary.top1 ?? 0) + (window.khmerophonParity?.result?.doc.context.summary.top1 ?? 0) }));
      if (res.error || !(res.rows > 0)) fail(`parity run: ${res.error ?? 'no rows'}`);
      await link('Playground').click();
      await page.waitForFunction(() => document.body.dataset.view === 'playground', null, { timeout: 5_000 });
      const same = await page.evaluate(() => ({ samePage: window.__samePage === true, loads: window.khmerophonApp.loads }));
      if (!same.samePage) fail('the page reloaded on a view switch');
      if (same.loads !== 1) fail(`model loaded ${same.loads} times`);
      if ((await resultText()) !== KHMER) fail(`text after the switches: "${await resultText()}"`);
      return { toParityMs, backMs, parity: res, ...same };
    });

    await check('failed load + Retry', async () => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block', colorScheme: 'light' });
      ctx.on('request', (r) => requests.push({ url: r.url(), type: r.resourceType(), sw: Boolean(r.serviceWorker()) }));
      await ctx.route((u) => !['data:', 'blob:'].includes(u.protocol) && u.origin !== origin, (route) => {
        foreign.push(route.request().url());
        return route.abort('blockedbyclient');
      });
      let broken = true;
      await ctx.route('**/models/akkhara-mini/encoder.int8.onnx', (route) => (broken ? route.abort('failed') : route.continue()));
      const p = await ctx.newPage();
      p.on('pageerror', (e) => pageErrors.push(`retry page: ${e.message}`));
      try {
        await p.goto(siteUrl, { waitUntil: 'load' });
        await p.waitForFunction(() => document.body.dataset.model === 'failed', null, { timeout: 60_000 });
        const status = await p.locator('#model-status').textContent();
        if (!/^Model failed to load/.test(status)) fail(`status line: ${status}`);
        if (!(await p.locator('#load-retry').isVisible())) fail('no Retry button');
        await p.screenshot({ path: join(args.shots, 'desktop-failed-light.png') });
        out.screenshots.push(relative(web, join(args.shots, 'desktop-failed-light.png')));
        const field = p.locator('#sing');
        await field.click();
        await field.pressSequentially('nh', { delay: 30 });
        await field.press('Enter'); // Basic mode: the Latin goes in as typed
        const basic = await p.locator('#result').evaluate((e) => e.dataset.text ?? '');
        if (basic !== 'nh') fail(`Basic mode text: "${basic}"`);
        broken = false;
        await p.locator('#load-retry').click();
        await p.waitForFunction(() => document.body.dataset.model === 'ready', null, { timeout: 60_000 });
        if (await p.locator('#load-card').isVisible()) fail('loading card still shown after Retry');
        await field.click();
        await field.pressSequentially(' nh tv psar', { delay: 70 });
        await p.waitForFunction((t) => document.getElementById('best')?.dataset.for === t, 'nh tv psar', { timeout: 20_000 });
        const best = await p.locator('#best').textContent();
        if (best !== KHMER) fail(`#1 after Retry: "${best}"`);
        return { status, basic, best };
      } finally {
        await ctx.close();
      }
    });

    await check('offline ready', async () => {
      await page.waitForFunction(() => document.body.dataset.offline === 'ready' && navigator.serviceWorker.controller !== null,
        null, { timeout: 120_000 });
      const st = await page.evaluate(() => window.khmerophonApp.offline());
      const cache = await page.evaluate(async () => {
        const names = (await caches.keys()).filter((n) => n.startsWith('khmerophon-'));
        let bytes = 0;
        let entries = 0;
        for (const n of names) {
          const c = await caches.open(n);
          for (const req of await c.keys()) { entries++; bytes += (await (await c.match(req)).blob()).size; }
        }
        return { names, entries, bytes, scope: (await navigator.serviceWorker.getRegistration()).scope };
      });
      if (cache.names.length !== 1) fail(`caches: ${cache.names.join(', ')}`);
      if (cache.entries !== st.files || cache.bytes !== st.bytes) fail(`cache has ${cache.entries} files / ${cache.bytes} B, manifest ${st.files} / ${st.bytes}`);
      if (new URL(cache.scope).pathname !== base) fail(`scope ${cache.scope}, site base ${base}`);
      out.offline = { version: st.version, files: st.files, bytes: st.bytes, cache: cache.names[0], scope: cache.scope };
      return out.offline;
    });

    await check('offline reload', async () => {
      await context.setOffline(true);
      await stopServer(); // nothing can come from the network now
      await page.reload({ waitUntil: 'load' });
      await waitReady();
      const h = await page.evaluate(() => window.khmerophonApp.load);
      if (!h.fromCache) fail('page not controlled by the service worker');
      await sing.click();
      await typeKeys('nh tv psar');
      const r = await waitTop5('nh tv psar');
      if (r.best !== KHMER) fail(`offline #1: "${r.best}"`);
      out.offline = { ...out.offline, reloadReadyMs: h.readyAtMs, reloadModelMs: h.loadTimes.totalMs + h.warmupMs };
      return { best: r.best, items: r.items, readyAfterReloadMs: h.readyAtMs };
    });

    await check('parity page offline', async () => {
      const p = await context.newPage();
      watch(p, 'parity.html');
      await p.goto(new URL('parity.html?manual=1', siteUrl).href, { waitUntil: 'load' }); // the old address
      await p.waitForURL((u) => u.search === '?manual=1' && u.hash === '#parity', { timeout: 30_000 });
      await p.waitForFunction(() => window.khmerophonParity?.ready === true, null, { timeout: 30_000 });
      const res = await p.evaluate(async () => {
        const r = await window.khmerophonParity.run();
        return { rows: r.doc.real_chat.summary.rows + r.doc.context.summary.rows,
          top1: r.doc.real_chat.summary.top1 + r.doc.context.summary.top1 };
      });
      await p.close();
      if (!(res.rows > 0)) fail('no eval rows ran');
      return res;
    });
  } finally {
    await context.setOffline(false).catch(() => {});
    await browser.close();
    await stopServer();
  }

  const byOrigin = {};
  for (const r of requests) {
    const u = new URL(r.url);
    const key = ['data:', 'blob:'].includes(u.protocol) ? u.protocol : u.origin;
    byOrigin[key] = (byOrigin[key] ?? 0) + 1;
  }
  const offOrigin = [...new Set([...foreign, ...requests.map((r) => r.url).filter((url) => {
    const u = new URL(url);
    return !['data:', 'blob:'].includes(u.protocol) && u.origin !== origin;
  })])];
  checks.push({ name: 'same-origin requests only', pass: offOrigin.length === 0,
    detail: { total: requests.length, byServiceWorker: requests.filter((r) => r.sw).length, byOrigin },
    ...(offOrigin.length ? { error: `other origins: ${offOrigin.join(', ')}` } : {}) });
  checks.push({ name: 'no page errors', pass: pageErrors.length === 0, ...(pageErrors.length ? { error: pageErrors.join(' | ') } : {}) });

  const exit = checks.every((c) => c.pass) ? 0 : 1;
  const f1 = (x) => (Number.isFinite(x) ? x.toFixed(1) : 'n/a');
  const cell = (e) => String(e).split('\n')[0].replaceAll('|', '\\|').slice(0, 300); // first line; full text in e2e.json
  const lines = ['## Playground e2e (headless Chromium, 390 px phone viewport)', '', '| Check | Result | Detail |', '|---|---|---|',
    ...checks.map((c) => `| ${c.name} | ${c.pass ? 'PASS' : '**FAIL**'} | ${c.pass ? '' : cell(c.error)} |`), ''];
  if (out.load) {
    lines.push('| Model load | ms |', '|---|---|', `| fetch 4 files | ${f1(out.load.fetchMs)} |`,
      `| encoder + decoder sessions | ${f1(out.load.encoderSessionMs + out.load.decoderSessionMs)} |`,
      `| warm-up | ${f1(out.load.warmupMs)} |`, `| model thread total | ${f1(out.load.modelMs + out.load.warmupMs)} |`,
      `| ready after page open | ${f1(out.load.readyAfterPageOpenMs)} |`, '');
  }
  if (out.latency) {
    const { quick: q, top5: t } = out.latency;
    lines.push(`| Per key (${out.latency.sentences.length} sentences, ${out.latency.keyDelayMs} ms/key) | Samples | p50 ms | p95 ms |`,
      '|---|---|---|---|', `| #1 | ${q.n} | ${f1(q.p50)} | ${f1(q.p95)} |`, `| top-5 | ${t.n} | ${f1(t.p50)} | ${f1(t.p95)} |`, '');
  }
  if (out.offline) {
    lines.push(`Offline copy: version ${out.offline.version}, ${out.offline.files} files, ${(out.offline.bytes / 1e6).toFixed(1)} MB, ` +
      `scope ${out.offline.scope}${out.offline.reloadReadyMs ? `; offline reload ready after ${f1(out.offline.reloadReadyMs)} ms` : ''}`, '');
  }
  lines.push(`Network: ${Object.entries(byOrigin).map(([o, n]) => `${o} ${n}`).join(', ')} (${requests.length} requests).`, '');
  console.log(lines.join('\n'));
  mkdirSync(dirname(resolve(args.out)), { recursive: true });
  writeFileSync(resolve(args.out), `${JSON.stringify({ ...out, checks, requests: { total: requests.length, byOrigin, foreign: offOrigin }, pageErrors, exit }, null, 1)}\n`);
  console.error(`[e2e] ${exit === 0 ? 'PASS' : 'FAIL'}; results in ${relative(process.cwd(), resolve(args.out))}`);
  return exit;
}

main().then((code) => process.exit(code), (e) => {
  console.error(`e2e: ${e instanceof UsageError ? e.message : `error: ${e instanceof Error ? e.stack : e}`}`);
  process.exit(2);
});
