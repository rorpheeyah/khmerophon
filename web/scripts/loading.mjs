#!/usr/bin/env node
/**
 * Model loading and tab switching, measured in headless Chromium on the built site (vite preview).
 * Markdown on stdout (medians over --runs), all samples in out/loading.json.
 *
 *   npm run loading                    # vite build, then 3 runs
 *   npm run loading -- --no-build      # use the existing dist/
 *   npm run loading -- --runs 5
 *   npm run loading -- --no-build --dist /path/to/other/dist   # e.g. a build of an older commit (before/after)
 *
 * One run = one fresh browser profile, desktop size (1280 x 900):
 *   cold       open the playground (playground/; the site's root in a build from before the landing page took it;
 *              no offline copy yet): load stages from window.khmerophonApp.load,
 *              time to "ready", main-thread long tasks (PerformanceObserver "longtask") until ready
 *   offline    wait for the offline copy, reload: the same numbers with the files from the service worker
 *   repeat     4 more reloads, 1.5 s apart (Chrome has written its compiled-code cache for the .wasm by then):
 *              the median of each number over those 4, i.e. a returning visitor
 *   switches   rail "Parity check" -> usable (the parity run is typing rows or done: #run-status, or #status on
 *              the old separate parity.html page), wait for the run;
 *              rail "Playground" -> usable (model ready); then both once more. For each: click to view
 *              shown, click to usable, long tasks from the click until usable and until the run is done.
 * Every request is recorded; a request to another origin is blocked and reported.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { build, preview } from 'vite';

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { values: args } = parseArgs({
  options: {
    'no-build': { type: 'boolean', default: false },
    dist: { type: 'string' },
    runs: { type: 'string', default: '3' },
    out: { type: 'string', default: join(web, 'out/loading.json') },
    headed: { type: 'boolean', default: false },
  },
});
const RUNS = Math.max(1, Number(args.runs));

/** Long tasks in the page's own timeline, as [start epoch ms, duration]; kept across client-side view switches. */
const LONGTASKS = `(() => {
  window.__lt = [];
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push([performance.timeOrigin + e.startTime, e.duration]); })
      .observe({ type: 'longtask', buffered: true });
  } catch (e) { window.__lt = null; }
})();`;

const median = (xs) => {
  const v = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return NaN;
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};
const f0 = (x) => (Number.isFinite(x) ? x.toFixed(0) : 'n/a');

/** waitForFunction that survives a full navigation (old parity.html / index.html links) and returns its value. */
async function waitValue(page, fn, arg, timeout = 120_000) {
  const end = Date.now() + timeout;
  for (;;) {
    try {
      const h = await page.waitForFunction(fn, arg, { timeout: Math.max(1000, end - Date.now()), polling: 16 });
      return await h.jsonValue();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (Date.now() < end && /context was destroyed|navigat|Target closed|frame was detached/i.test(msg)) {
        await page.waitForLoadState('domcontentloaded').catch(() => {});
        continue;
      }
      throw e;
    }
  }
}

const now = () => performance.timeOrigin + performance.now();
const isReady = () => document.body?.dataset.model === 'ready' && document.getElementById('sing')?.offsetParent !== null
  && performance.timeOrigin + performance.now();
const playgroundShown = () => document.getElementById('sing')?.offsetParent != null && performance.timeOrigin + performance.now();
const parityShown = () => document.getElementById('run-badge')?.offsetParent != null && performance.timeOrigin + performance.now();
const parityUsable = () => /^(Typing row|Timing per key|Done)/.test((document.getElementById('run-status') ?? document.getElementById('status'))?.textContent ?? '')
  && document.getElementById('run-badge')?.offsetParent != null && performance.timeOrigin + performance.now();
const parityDone = () => ((document.getElementById('run-status') ?? document.getElementById('status'))?.textContent ?? '') === 'Done'
  && performance.timeOrigin + performance.now();

async function longTasks(page, from, to) {
  const lt = await waitValue(page, () => window.__lt !== undefined && window.__lt, null, 10_000).catch(() => null);
  if (!lt) return { n: NaN, total: NaN, max: NaN };
  const xs = lt.filter(([s]) => s >= from - 1 && s <= to);
  return { n: xs.length, total: xs.reduce((a, [, d]) => a + d, 0), max: xs.reduce((a, [, d]) => Math.max(a, d), 0) };
}

async function loadSample(page, t0) {
  const ready = await waitValue(page, isReady);
  const h = await page.evaluate(() => window.khmerophonApp?.load ?? null);
  const lt = await longTasks(page, t0, ready);
  const l = h?.loadTimes ?? {};
  return {
    fetchMs: l.fetchMs, encoderSessionMs: l.encoderSessionMs, decoderSessionMs: l.decoderSessionMs, parseMs: l.parseMs,
    warmupMs: h?.warmupMs, modelMs: (l.totalMs ?? NaN) + (h?.warmupMs ?? NaN), readyAfterOpenMs: h?.readyAtMs,
    clickToReadyMs: ready - t0, fromCache: h?.fromCache ?? null, longTasks: lt,
  };
}

async function switchTo(page, name) {
  const link = page.getByRole('link', { name, exact: true }).first();
  const t0 = await page.evaluate(now);
  await link.click();
  if (name === 'Parity check') {
    const shown = await waitValue(page, parityShown);
    const usable = await waitValue(page, parityUsable);
    const done = await waitValue(page, parityDone, null, 600_000);
    const parityLoad = await page.evaluate(() => window.khmerophonParity?.result?.load ?? null);
    return { view: 'parity', shownMs: shown - t0, usableMs: usable - t0, doneMs: done - t0,
      longTasksToUsable: await longTasks(page, t0, usable), longTasksToDone: await longTasks(page, t0, done), parityLoad };
  }
  const shown = await waitValue(page, playgroundShown);
  const usable = await waitValue(page, isReady);
  return { view: 'playground', shownMs: shown - t0, usableMs: usable - t0, longTasksToUsable: await longTasks(page, t0, usable) };
}

async function main() {
  if (!existsSync(join(web, 'public/models/akkhara-mini/encoder.int8.onnx'))) {
    throw new Error('web/public/models/akkhara-mini/ is empty: run "npm run model" in web/ first');
  }
  if (!args['no-build']) {
    console.error('[loading] vite build');
    await build({ root: web, logLevel: 'warn' });
  }
  const server = await preview({ root: web, logLevel: 'warn', ...(args.dist ? { build: { outDir: resolve(args.dist) } } : {}),
    preview: { host: '127.0.0.1', port: 4180, strictPort: false, open: false } });
  const siteUrl = server.resolvedUrls?.local[0];
  const origin = new URL(siteUrl).origin;
  // the playground: playground/ since the landing page is the site's root; an older build (--dist) has it at the root
  const appUrl = new URL(existsSync(join(resolve(args.dist ?? join(web, 'dist')), 'playground/index.html')) ? 'playground/' : './', siteUrl).href;
  console.error(`[loading] serving dist/ at ${siteUrl}, the playground at ${appUrl}`);
  const browser = await chromium.launch({ headless: !args.headed });
  const runs = [];
  const requests = [];
  const foreign = [];
  const pageErrors = [];
  try {
    for (let r = 0; r < RUNS; r++) {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'allow', colorScheme: 'light' });
      await context.addInitScript(LONGTASKS);
      context.on('request', (q) => requests.push(q.url()));
      await context.route((u) => !['data:', 'blob:'].includes(u.protocol) && u.origin !== origin, (route) => {
        foreign.push(route.request().url());
        return route.abort('blockedbyclient');
      });
      const page = await context.newPage();
      page.on('pageerror', (e) => pageErrors.push(e.message));
      page.on('console', (m) => { if (m.type() === 'error') pageErrors.push(`console.error: ${m.text()}`); });
      const run = {};
      let t0 = Date.now();
      await page.goto(appUrl, { waitUntil: 'commit' });
      t0 = await page.evaluate(() => performance.timeOrigin);
      run.cold = await loadSample(page, t0);
      console.error(`[loading] run ${r + 1}: cold ready after ${f0(run.cold.readyAfterOpenMs)} ms`);
      await waitValue(page, () => document.body.dataset.offline === 'ready' && navigator.serviceWorker.controller !== null, null, 180_000);
      await page.reload({ waitUntil: 'commit' });
      t0 = await page.evaluate(() => performance.timeOrigin);
      run.offline = await loadSample(page, t0);
      console.error(`[loading] run ${r + 1}: offline-copy ready after ${f0(run.offline.readyAfterOpenMs)} ms`);
      const repeats = [];
      for (let i = 0; i < 4; i++) {
        await page.waitForTimeout(1500);
        await page.reload({ waitUntil: 'commit' });
        t0 = await page.evaluate(() => performance.timeOrigin);
        repeats.push(await loadSample(page, t0));
      }
      const mid = (pick) => median(repeats.map(pick));
      run.repeat = { fetchMs: mid((x) => x.fetchMs), encoderSessionMs: mid((x) => x.encoderSessionMs),
        decoderSessionMs: mid((x) => x.decoderSessionMs), parseMs: mid((x) => x.parseMs), warmupMs: mid((x) => x.warmupMs),
        modelMs: mid((x) => x.modelMs), readyAfterOpenMs: mid((x) => x.readyAfterOpenMs),
        longTasks: { n: mid((x) => x.longTasks.n), total: mid((x) => x.longTasks.total), max: mid((x) => x.longTasks.max) },
        samples: repeats };
      console.error(`[loading] run ${r + 1}: repeat visit ready after ${f0(run.repeat.readyAfterOpenMs)} ms`);
      run.switches = [];
      for (const name of ['Parity check', 'Playground', 'Parity check', 'Playground']) {
        const s = await switchTo(page, name);
        run.switches.push(s);
        console.error(`[loading] run ${r + 1}: -> ${name}: usable after ${f0(s.usableMs)} ms`);
      }
      runs.push(run);
      await context.close();
    }
  } finally {
    await browser.close();
    await new Promise((res) => server.httpServer.close(res));
  }

  const col = (pick) => median(runs.map(pick));
  const load = (k) => [
    ['Fetch 4 model files', col((x) => x[k].fetchMs)],
    ['Encoder session (incl. ORT start)', col((x) => x[k].encoderSessionMs)],
    ['Decoder session', col((x) => x[k].decoderSessionMs)],
    ['Tokenizer + abbreviations', col((x) => x[k].parseMs)],
    ['Warm-up', col((x) => x[k].warmupMs)],
    ['Model thread total', col((x) => x[k].modelMs)],
    ['Ready after page open', col((x) => x[k].readyAfterOpenMs)],
    ['Main-thread long tasks until ready (count)', col((x) => x[k].longTasks.n)],
    ['Main-thread long tasks until ready (total ms)', col((x) => x[k].longTasks.total)],
  ];
  const lines = [`## Model loading (headless Chromium, 1280 px, median of ${RUNS} runs)`, '',
    '| Stage | Cold (network) ms | Offline copy ms | Repeat visit ms |', '|---|---|---|---|',
    ...load('cold').map(([n, v], i) => `| ${n} | ${f0(v)} | ${f0(load('offline')[i][1])} | ${f0(load('repeat')[i][1])} |`), '',
    '## Tab switches (after the offline-copy load)', '',
    '| Switch | View shown ms | Usable ms | Long tasks to usable (n / total ms / max ms) | Run done ms | Long tasks to done (n / total / max) |',
    '|---|---|---|---|---|---|'];
  const names = ['Playground -> Parity check (1st)', 'Parity check -> Playground (1st)', 'Playground -> Parity check (2nd)', 'Parity check -> Playground (2nd)'];
  names.forEach((n, i) => {
    const s = (pick) => col((x) => pick(x.switches[i]));
    const lt = (k) => `${f0(s((x) => x[k]?.n))} / ${f0(s((x) => x[k]?.total))} / ${f0(s((x) => x[k]?.max))}`;
    const parity = runs[0].switches[i].view === 'parity';
    lines.push(`| ${n} | ${f0(s((x) => x.shownMs))} | ${f0(s((x) => x.usableMs))} | ${lt('longTasksToUsable')} | ` +
      `${parity ? f0(s((x) => x.doneMs)) : ''} | ${parity ? lt('longTasksToDone') : ''} |`);
  });
  const offOrigin = [...new Set([...foreign, ...requests.filter((u) => { const x = new URL(u); return !['data:', 'blob:'].includes(x.protocol) && x.origin !== origin; })])];
  lines.push('', `Network: ${requests.length} requests, ${offOrigin.length ? `**other origins: ${offOrigin.join(', ')}**` : 'all same-origin'}.`,
    pageErrors.length ? `Page errors: ${pageErrors.join(' | ')}` : 'No page errors.', '');
  console.log(lines.join('\n'));
  mkdirSync(dirname(resolve(args.out)), { recursive: true });
  writeFileSync(resolve(args.out), `${JSON.stringify({ site: appUrl, runs, foreign: offOrigin, pageErrors }, null, 1)}\n`);
  console.error(`[loading] results in ${relative(process.cwd(), resolve(args.out))}`);
  return offOrigin.length || pageErrors.length ? 1 : 0;
}

main().then((c) => process.exit(c), (e) => {
  console.error(`loading: error: ${e instanceof Error ? e.stack : e}`);
  process.exit(2);
});
