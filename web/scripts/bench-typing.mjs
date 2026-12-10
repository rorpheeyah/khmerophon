#!/usr/bin/env node
/**
 * Per-key cost of the typing UI (the main thread), in headless Chromium at desktop size.
 *
 *   node scripts/bench-typing.mjs                 # vite build, then the run below
 *   node scripts/bench-typing.mjs --no-build      # use the existing dist/
 *   node scripts/bench-typing.mjs --rounds 3      # how many times the sentence list is typed (default 2)
 *
 * Types docs/eval/real_chat.tsv plus the e2e sentences key by key (120 ms per key, a pause for the top-5, then
 * Enter) into #sing, like a person. For every key it records, in the page:
 *   handlers   time spent in the page's own keydown + beforeinput + input + keyup listeners (window capture
 *              listener to window bubble listener: composer, render, the on-screen keyboard's highlight)
 *   to frame   keydown to the end of the next frame (rAF, then a task after it: style, layout and paint done)
 * and, from the app hook, the model's #1 and top-5 times through the worker (engine side, not UI).
 * When the page has an on-screen keyboard (#kbd-toggle), the list is typed again with it shown, after a reload
 * (a fresh engine cache, so both passes time the model the same way). When it has layouts (the layout chip #kbd-layout,
 * or #kbd[data-layout] and the globe key on a build without the chip), the same
 * keys are typed again in Khmer (NiDA from the US keys) and English, keyboard shown: straight into the text, no model
 * (a 250 ms pause stands in for the top-5 wait).
 *
 * Nothing typed is stored: the probe keeps timings only. Markdown on stdout; out/bench-typing.json.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { build, preview } from 'vite';

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repo = resolve(web, '..');
const { values: args } = parseArgs({
  options: {
    'no-build': { type: 'boolean', default: false },
    rounds: { type: 'string', default: '2' },
    out: { type: 'string', default: join(web, 'out/bench-typing.json') },
  },
});
const rounds = Math.max(1, Number(args.rounds));
const realChat = readFileSync(join(repo, 'docs/eval/real_chat.tsv'), 'utf8').split('\n').slice(1)
  .map((l) => l.split('\t')[0]?.trim()).filter(Boolean);
const SENTENCES = [...new Set([...realChat, 'mae ng ov', 'nh jg tv sala rean', 'tngai nis nh rovul nas'])];

/** Runs in the page before its scripts: timings per key, never the keys themselves. */
function probe() {
  const samples = [];
  let key = null;
  let start = 0;
  const types = ['keydown', 'beforeinput', 'input', 'keyup'];
  for (const t of types) {
    addEventListener(t, (e) => {
      if (!(e.target instanceof HTMLTextAreaElement)) return;
      start = performance.now();
      if (t === 'keydown') {
        const k = { handlers: 0, frame: 0 };
        key = k;
        const t0 = start;
        requestAnimationFrame(() => {
          const ch = new MessageChannel();
          ch.port1.onmessage = () => { k.frame = performance.now() - t0; };
          ch.port2.postMessage(0);
        });
        samples.push(k);
      }
    }, true);
    addEventListener(t, (e) => {
      if (!(e.target instanceof HTMLTextAreaElement) || !key) return;
      key.handlers += performance.now() - start;
    });
  }
  window.__typingProbe = { samples, reset: () => { samples.length = 0; } };
}

const pct = (xs, p) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))];
};
const f1 = (x) => (Number.isFinite(x) ? x.toFixed(2) : 'n/a');

async function main() {
  if (!existsSync(join(web, 'public/models/akkhara-mini/encoder.int8.onnx'))) throw new Error('run "npm run model" first');
  if (!args['no-build']) await build({ root: web, logLevel: 'warn' });
  const server = await preview({ root: web, logLevel: 'warn', preview: { host: '127.0.0.1', port: 4174, strictPort: false, open: false } });
  const siteUrl = server.resolvedUrls?.local[0];
  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: 'light', serviceWorkers: 'block' });
  const origin = new URL(siteUrl).origin;
  await context.route((u) => !['data:', 'blob:'].includes(u.protocol) && u.origin !== origin, (r) => r.abort('blockedbyclient'));
  await context.addInitScript(probe);
  const page = await context.newPage();
  const result = { site: siteUrl, sentences: SENTENCES.length, rounds, runs: [] };
  try {
    await page.goto(new URL('playground/', siteUrl).href, { waitUntil: 'load' }); // the site's root is the landing page
    const hasKeyboard = (await page.locator('#kbd-toggle').count()) > 0;
    const hasLayouts = (await page.locator('#kbd-layout, #kbd[data-layout]').count()) > 0;
    // the layout in use and the switch: the layout chip in the field, else (a build without it) the globe key
    const chip = async () => (await page.locator('#kbd-layout').count()) > 0;
    const layoutNow = async () => page.locator(await chip() ? '#kbd-layout' : '#kbd').getAttribute('data-layout');
    const nextLayout = async () => page.locator(await chip() ? '#kbd-layout'
      : '#kbd .kb-page:not([hidden]) .kb-key[data-kind="layout-switch"]').click();
    const modes = hasKeyboard ? ['keyboard hidden', 'keyboard shown'] : ['no on-screen keyboard'];
    if (hasLayouts) modes.push('Khmer NiDA, shown', 'English, shown');
    const LAYOUT = { 'Khmer NiDA, shown': 'khmer-nida', 'English, shown': 'english-qwerty' };
    const sing = page.locator('#sing');
    for (const mode of modes) {
      const layout = LAYOUT[mode] ?? null; // null: Romanized Khmer, the model
      // a fresh page per pass: the engine's cache starts empty each time
      await page.evaluate((m) => {
        try {
          localStorage.setItem('khmerophon.keyboard', m);
        } catch { /* none */ }
      }, mode === 'keyboard hidden' ? 'hidden' : 'shown');
      await page.reload({ waitUntil: 'load' });
      await page.waitForFunction(() => document.body.dataset.model === 'ready', null, { timeout: 60_000 });
      // every visit opens in Romanized Khmer (the layout is not stored): the switch goes round to the one wanted
      for (let i = 0; layout && i < 3 && (await layoutNow()) !== layout; i++) await nextLayout();
      if (layout && (await layoutNow()) !== layout) throw new Error(`could not set "${mode}"`);
      if (!result.load) {
        const load = await page.evaluate(() => window.khmerophonApp.load);
        result.load = { modelMs: load.loadTimes.totalMs + load.warmupMs, readyAfterPageOpenMs: load.readyAtMs };
      }
      if (hasKeyboard && ((await page.locator('#kbd-toggle').getAttribute('aria-pressed')) === 'true') !== (mode !== 'keyboard hidden')) {
        throw new Error(`could not set "${mode}"`);
      }
      await page.evaluate(() => { window.__typingProbe.reset(); });
      await sing.focus();
      for (let r = 0; r < rounds; r++) {
        for (const s of SENTENCES) {
          await sing.pressSequentially(s, { delay: 120 });
          if (layout) await page.waitForTimeout(250);
          else await page.waitForFunction((t) => document.getElementById('top5')?.dataset.for === t, s, { timeout: 20_000 });
          await sing.press('Enter');
          await sing.press(' ');
        }
      }
      await page.waitForTimeout(300);
      const samples = await page.evaluate(() => window.__typingProbe.samples.map((k) => ({ ...k })));
      const engine = await page.evaluate(() => window.khmerophonApp.latency());
      const handlers = samples.map((k) => k.handlers);
      const frame = samples.map((k) => k.frame).filter((x) => x > 0);
      result.runs.push({
        mode, keys: samples.length,
        handlers: { p50: pct(handlers, 50), p95: pct(handlers, 95), max: Math.max(...handlers) },
        frame: { p50: pct(frame, 50), p95: pct(frame, 95) },
        engine,
      });
    }
  } finally {
    await browser.close();
    server.httpServer.closeAllConnections?.();
    await new Promise((r) => server.httpServer.close(r));
  }
  const lines = ['## Typing UI per key (headless Chromium, 1280 px, 120 ms/key)', '',
    `${SENTENCES.length} sentences × ${rounds}; model ready after page open ${f1(result.load.readyAfterPageOpenMs)} ms`, '',
    '| Mode | Keys | Handlers p50 / p95 / max ms | Key to frame p50 / p95 ms | #1 (worker) p50 / p95 ms | Top-5 p50 / p95 ms |',
    '|---|---|---|---|---|---|',
    ...result.runs.map((r) => `| ${r.mode} | ${r.keys} | ${f1(r.handlers.p50)} / ${f1(r.handlers.p95)} / ${f1(r.handlers.max)} | `
      + `${f1(r.frame.p50)} / ${f1(r.frame.p95)} | ${f1(r.engine.quick.p50)} / ${f1(r.engine.quick.p95)} | ${f1(r.engine.top5.p50)} / ${f1(r.engine.top5.p95)} |`), ''];
  console.log(lines.join('\n'));
  mkdirSync(dirname(resolve(args.out)), { recursive: true });
  writeFileSync(resolve(args.out), `${JSON.stringify(result, null, 1)}\n`);
}

main().then(() => process.exit(0), (e) => { console.error(e instanceof Error ? e.stack : e); process.exit(2); });
