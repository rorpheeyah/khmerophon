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
 *   load            the page loads the model (time recorded)
 *   type            "nh tv psar" key by key: #1 = ខ្ញុំទៅផ្សារ, the top-5 list appears
 *   tap             tapping a candidate puts it in the text, the input is empty again
 *   keyboard rules  space with empty input, a mark after #1, backspace into the text, a fast commit,
 *                   typing on while that commit waits for the model
 *   copy            Copy puts the text on the clipboard and shows "Copied"
 *   paste           a pasted sentence follows the same rules (#1 before ",", the rest stays Latin)
 *   settings        beam size 3 and chunk size 4 in the panel: still converts (short and chunked input)
 *   greedy only     #1 without a top-5 list, then back to the app defaults
 *   latency         a few sentences typed: p50/p95 > 0 with sample counts for #1 and top-5, chart drawn, reset
 *   panel resize    desktop: drag, keyboard, max clamp, stored width in a new tab's first frame (e2e-panel.mjs)
 *   appearance      theme: the system's on a first visit and followed, the button flips Light <-> Dark and stores it;
 *                   accent picker by keyboard (focus, arrows, Home / End, Escape, focus back) and by touch (tap,
 *                   tap outside); every preset >= 4.5:1 in both themes, measured; the <head> script sets the stored
 *                   theme and accent before any module runs; the rail mark takes the accent
 *   offline ready   the service worker controls the page and has every file cached
 *   offline reload  offline + server stopped, reload: page and model load, "nh tv psar" still converts
 *   parity offline  parity.html loads and runs the eval files under the service worker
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
import { panelResize } from './e2e-panel.mjs';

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

    await check('panel resize', () => panelResize({ page, context, siteUrl, watch, shot, fail }));
    await check('appearance: theme and accent', async () => {
      const st = () => page.evaluate(() => {
        const d = document.documentElement;
        const a = document.activeElement;
        return { theme: d.dataset.theme ?? null, accent: d.dataset.accent ?? null,
          storedTheme: localStorage.getItem('khmerophon.theme'), storedAccent: localStorage.getItem('khmerophon.accent'),
          themeLabel: document.querySelector('#theme .rail-label')?.textContent ?? null,
          accentLabel: document.querySelector('#accent .rail-label')?.textContent ?? null,
          open: document.getElementById('accent-pop')?.matches(':popover-open') ?? null,
          expanded: document.getElementById('accent')?.getAttribute('aria-expanded') ?? null,
          focus: a?.id || a?.dataset?.accent || a?.tagName || null };
      });
      const expect = async (what, want) => {
        const s = await st();
        const bad = Object.entries(want).filter(([k, v]) => s[k] !== v);
        if (bad.length) fail(`${what}: ${bad.map(([k, v]) => `${k} ${JSON.stringify(s[k])}, want ${JSON.stringify(v)}`).join('; ')}`);
      };
      // theme: first visit = the system's, followed while nothing is stored; the button flips Light <-> Dark (no Auto)
      await expect('first visit', { theme: 'light', storedTheme: null, themeLabel: 'Light' });
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark', null, { timeout: 2000 });
      await page.emulateMedia({ colorScheme: 'light' });
      await page.waitForFunction(() => document.documentElement.dataset.theme === 'light', null, { timeout: 2000 });
      await page.locator('#theme').click();
      await expect('flip to dark', { theme: 'dark', storedTheme: 'dark', themeLabel: 'Dark' });
      await page.locator('#theme').click();
      await expect('flip to light', { theme: 'light', storedTheme: 'light', themeLabel: 'Light' });
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.waitForTimeout(100);
      await expect('stored choice over the system', { theme: 'light' });
      await page.emulateMedia({ colorScheme: 'light' });

      // accent picker by keyboard: focus on the chosen colour, arrows apply at once and wrap, Escape returns focus
      await page.locator('#accent').focus();
      await page.keyboard.press('Enter');
      await expect('open', { open: true, expanded: 'true', focus: 'blue', accent: null });
      const names = await page.locator('#accent-pop .accent-opt .accent-name').allTextContents();
      if (names.join() !== 'Blue,Violet,Pink,Orange,Green,Teal,Graphite') fail(`swatch names: ${names.join(', ')}`);
      await page.keyboard.press('ArrowDown');
      await expect('arrow down', { accent: 'violet', storedAccent: 'violet', focus: 'violet', accentLabel: 'Violet' });
      await page.keyboard.press('End');
      await expect('End', { accent: 'graphite', focus: 'graphite' });
      await page.keyboard.press('Home');
      await expect('Home = default, not stored', { accent: null, storedAccent: null, focus: 'blue' });
      await page.keyboard.press('ArrowUp');
      await expect('arrow up wraps', { accent: 'graphite', storedAccent: 'graphite' });
      await page.keyboard.press('Escape');
      await expect('Escape', { open: false, expanded: 'false', focus: 'accent', accent: 'graphite', accentLabel: 'Graphite' });
      // by touch: a tap picks and closes; a tap outside closes
      await page.locator('#accent').click();
      await page.locator('#accent-pop .accent-opt[data-accent="teal"]').click();
      await expect('tap Teal', { open: false, accent: 'teal', storedAccent: 'teal', accentLabel: 'Teal', focus: 'accent' });
      await page.locator('#accent').click();
      await page.locator('.statusbar .privacy').click(); // plain text: a tap that changes nothing else
      await expect('tap outside', { open: false, accent: 'teal' });

      // every preset, both themes, measured in the browser (the pairs of scripts/contrast.mjs)
      const contrast = await page.evaluate(() => {
        const probe = (css) => { const e = document.createElement('div'); e.style.cssText = css; document.body.append(e); return e; };
        const parse = (s) => {
          const m = s.match(/^rgba?\(([^)]+)\)/) ?? s.match(/^color\(srgb ([^)]+)\)/);
          if (!m) throw new Error(`colour ${s}`);
          const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
          const k = s.startsWith('rgb') ? 255 : 1;
          return [p[0] / k, p[1] / k, p[2] / k, p[3] ?? 1];
        };
        const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
        const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
        const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
        const over = (f, b) => [0, 1, 2].map((i) => f[i] * f[3] + b[i] * (1 - f[3]));
        const P = { acc: 'color: var(--color-accent)', on: 'color: var(--color-on-accent)', bg: 'background: var(--color-bg)',
          surface: 'background: var(--color-surface)', raised: 'background: var(--color-surface-raised)',
          tint: 'background: var(--tint-accent)', hover: 'background: var(--color-hover)', selected: 'background: var(--color-selected)' };
        const el = Object.fromEntries(Object.entries(P).map(([k, css]) => [k, probe(css)]));
        const get = (k) => parse(getComputedStyle(el[k])[k === 'acc' || k === 'on' ? 'color' : 'backgroundColor']);
        const d = document.documentElement;
        const keep = { theme: d.dataset.theme, accent: d.dataset.accent };
        const ids = [...document.querySelectorAll('#accent-pop .accent-opt')].map((b) => b.dataset.accent);
        const rows = [];
        for (const theme of ['light', 'dark']) {
          for (const id of ids) {
            d.dataset.theme = theme;
            if (id === 'blue') delete d.dataset.accent; else d.dataset.accent = id;
            const [acc, on, bg, su, ra, ti, ho, se] = ['acc', 'on', 'bg', 'surface', 'raised', 'tint', 'hover', 'selected'].map(get);
            const grounds = [bg, su, ra, over(ti, bg), over(ti, su), over(ti, ra), over(ho, bg), over(se, su), over(se, ra)];
            rows.push({ theme, id, text: Math.min(...grounds.map((g) => ratio(acc, g))), onAccent: ratio(on, acc) });
          }
        }
        Object.values(el).forEach((e) => e.remove());
        d.dataset.theme = keep.theme;
        if (keep.accent) d.dataset.accent = keep.accent; else delete d.dataset.accent;
        return rows;
      });
      const low = contrast.filter((r) => r.text < 4.5 || r.onAccent < 4.5);
      if (contrast.length !== 14) fail(`contrast rows: ${contrast.length}, want 7 presets x 2 themes`);
      if (low.length) fail(`under 4.5:1: ${low.map((r) => `${r.theme} ${r.id} text ${r.text.toFixed(2)} on-accent ${r.onAccent.toFixed(2)}`).join(', ')}`);

      await page.locator('#accent').click();
      await shot('phone-accent-light');
      await page.keyboard.press('Escape');
      await page.locator('#theme').click(); // dark, stored, with teal stored: the next page load starts from these

      // the <head> script applies both before any module runs: read when <body> is created
      const p2 = await context.newPage();
      watch(p2, 'parity.html (head script)');
      await p2.addInitScript(() => {
        new MutationObserver((_, obs) => {
          if (!document.body) return;
          window.__beforeModules = { ...document.documentElement.dataset };
          obs.disconnect();
        }).observe(document, { childList: true, subtree: true });
      });
      await p2.goto(new URL('parity.html?manual=1', siteUrl).href, { waitUntil: 'load' });
      const pre = await p2.evaluate(() => ({ ...window.__beforeModules,
        mark: getComputedStyle(document.querySelector('.rail-home .brand-mark')).color }));
      await p2.close();
      if (pre.theme !== 'dark' || pre.accent !== 'teal') fail(`before modules: ${JSON.stringify(pre)}`);
      if (pre.mark !== 'rgb(40, 194, 190)') fail(`rail mark ${pre.mark}, want the teal accent`);

      await page.locator('#accent').click();
      await shot('phone-accent-dark');
      await page.keyboard.press('Home'); // back to blue (not stored)
      await page.keyboard.press('Enter');
      await page.locator('#theme').click();
      await page.evaluate(() => localStorage.removeItem('khmerophon.theme')); // the system's again for the checks below
      await expect('restored', { theme: 'light', accent: null, storedAccent: null, storedTheme: null, open: false });
      return { presets: contrast.length / 2, lowestText: Math.min(...contrast.map((r) => r.text)).toFixed(2),
        lowestOnAccent: Math.min(...contrast.map((r) => r.onAccent)).toFixed(2), beforeModules: pre };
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
      await p.goto(new URL('parity.html?manual=1', siteUrl).href, { waitUntil: 'load' });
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
