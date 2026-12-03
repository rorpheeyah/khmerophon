#!/usr/bin/env node
/**
 * The landing page's examples are the engine's real outputs, never written by hand (home.html, src/home/frames.json).
 * This script types them into the landing page's own live demo (the real engine and model, in headless Chromium) and
 * compares, or records them.
 *
 *   node scripts/home-examples.mjs                      check: every claim on the page and in frames.json (exit 1 on a miss)
 *   node scripts/home-examples.mjs --write              record src/home/frames.json again (the hero card's key-by-key #1
 *                                                       and top 5), then check
 *   node scripts/home-examples.mjs --explore "a|b|c"    print #1 and top 5 of each input (to pick new examples)
 *   --url <page>                                        a running site's home.html (default: vite build + preview)
 *
 * What is checked (also by `npm run e2e`, step "landing", which imports checkLanding from here):
 *   - frames.json: for every example, the #1 after each key (the Latin typed so far) and the top 5 of the whole text
 *   - home.html: every element with data-claim="<Khmer>": its text (the Latin) gives that Khmer as #1, or as item n
 *     of the top 5 with data-claim-rank="n"; the Khmer the page shows next to it ([data-km] in the same [data-claims]
 *     box) is that same text; every [data-claim-list] (the Latin): its [data-km-list] items are the engine's top 5
 *   - the hero card without scripts (what the page shows before home.ts runs) = the first example's end state
 *
 * Our own code (Apache-2.0).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FRAMES = join(web, 'src/home/frames.json');
/** The hero card's examples, in order (the page's "Try" buttons and pick buttons name the same three). */
export const HERO = ['nh tv psar', 'sok sabay te', 'tos nham bay'];
/** The landing page's budget: its own JS + CSS before the demo starts, gzip (owner's brief, 2026-12-03). */
export const CODE_BUDGET = 60_000;
const KHMER = 'ខ្ញុំទៅផ្សារ';

/**
 * `npm run e2e` step "landing" (a fresh phone context, no service worker): the page alone loads no engine, model or
 * runtime, and its JS + CSS stay under CODE_BUDGET gzip (the built files' gzip -9 sizes, so the number does not depend
 * on the server); no layout shift while it loads and animates (CLS < 0.1); the language toggle (stored, kept on a
 * reload, before the first paint) and the theme button; the demo: "nh tv psar" typed key by key gets ខ្ញុំទៅផ្សារ as #1
 * and a top 5, Enter sends it into the chat; no sideways scroll on a 375 px phone in either language; then
 * checkLanding (every claim on the page). `saveShot(page, name)`
 * stores a screenshot.
 */
export async function landingStep({ browser, siteUrl, watchContext, watch, fail, saveShot }) {
  const home = new URL('home.html', siteUrl).href;
  const base = new URL(siteUrl).pathname;
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true,
    hasTouch: true, colorScheme: 'light', serviceWorkers: 'block' });
  await watchContext(ctx);
  const seen = [];
  ctx.on('request', (r) => seen.push(new URL(r.url())));
  try {
    const p = await ctx.newPage();
    watch(p, 'home.html');
    await p.addInitScript(() => {
      window.khmerophonCls = 0;
      new PerformanceObserver((l) => {
        for (const e of l.getEntries()) if (!e.hadRecentInput) window.khmerophonCls += e.value;
      }).observe({ type: 'layout-shift', buffered: true });
    });
    await p.goto(home, { waitUntil: 'load' });
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(2500); // the hero card types its first example; nothing else may load meanwhile
    const before = seen.filter((u) => u.origin === new URL(siteUrl).origin).map((u) => u.pathname);
    const heavy = before.filter((path) => /\/models\/|\.wasm$|engine2-worker|\/assets\/(demo|client)-/.test(path));
    if (heavy.length) fail(`loaded before the demo started: ${heavy.join(', ')}`);
    const gz = (path) => {
      const file = join(web, 'dist', path.slice(base.length));
      return existsSync(file) ? gzipSync(readFileSync(file), { level: 9 }).length : 0;
    };
    const code = before.filter((path) => /\.(js|css)$/.test(path));
    const weight = {
      files: before.length, html: gz(`${base}home.html`), code: code.reduce((s, path) => s + gz(path), 0),
      codeFiles: code.map((path) => path.slice(base.length)),
      fonts: before.filter((path) => path.endsWith('.woff2')).reduce((s, path) => s + readFileSync(join(web, 'dist', path.slice(base.length))).length, 0),
    };
    if (weight.code > CODE_BUDGET) fail(`landing JS + CSS ${weight.code} B gzip, budget ${CODE_BUDGET}`);
    const cls = await p.evaluate(() => window.khmerophonCls);
    if (!(cls < 0.1)) fail(`layout shift while loading: CLS ${cls}`);
    await saveShot(p, 'landing-phone-light');
    // a 375 px phone: nothing wider than the screen, in either language (checked again after the toggle)
    const sideways = async (label) => {
      await p.setViewportSize({ width: 375, height: 812 });
      const w = await p.evaluate(() => ({ page: document.documentElement.scrollWidth, screen: innerWidth }));
      await p.setViewportSize({ width: 390, height: 844 });
      if (w.page > w.screen) fail(`${label}: the page is ${w.page} px wide on a ${w.screen} px phone`);
    };
    await sideways('English');

    // language: the toggle, stored, kept on a reload (set before the first paint by the <head> script)
    await p.locator('[data-set-lang="km"]').click();
    const km = await p.evaluate(() => ({ lang: document.documentElement.lang, stored: localStorage.getItem('khmerophon.lang'),
      title: document.getElementById('hero-title').innerText, pressed: document.querySelector('[data-set-lang="km"]').getAttribute('aria-pressed') }));
    if (km.lang !== 'km' || km.stored !== 'km' || !/[ក-៿]/.test(km.title) || km.pressed !== 'true') fail(`Khmer toggle: ${JSON.stringify(km)}`);
    await p.reload({ waitUntil: 'load' });
    const kept = await p.evaluate(() => document.documentElement.dataset.lang);
    if (kept !== 'km') fail(`language after a reload: ${kept}`);
    await sideways('Khmer');
    await p.emulateMedia({ colorScheme: 'dark' });
    await p.waitForTimeout(300);
    await saveShot(p, 'landing-phone-dark-km');
    await p.emulateMedia({ colorScheme: 'light' });
    await p.locator('[data-set-lang="en"]').click();
    const en = await p.evaluate(() => ({ lang: document.documentElement.lang, title: document.getElementById('hero-title').innerText }));
    if (en.lang !== 'en' || /[ក-៿]/.test(en.title)) fail(`English toggle: ${JSON.stringify(en)}`);

    // theme button
    const t0 = await p.evaluate(() => document.documentElement.dataset.theme);
    await p.locator('#theme').click();
    const t1 = await p.evaluate(() => ({ theme: document.documentElement.dataset.theme, stored: localStorage.getItem('khmerophon.theme') }));
    if (t1.theme === t0 || t1.stored !== t1.theme) fail(`theme button: ${t0} -> ${JSON.stringify(t1)}`);
    await p.locator('#theme').click();

    // the demo, as a visitor uses it
    const input = p.locator('#chat-input');
    await input.scrollIntoViewIfNeeded();
    await input.click();
    await startDemo(p);
    await input.pressSequentially('nh tv psar', { delay: 70 });
    await p.waitForFunction(() => {
      const row = document.getElementById('chat-sugg');
      return row?.dataset.for === 'nh tv psar' && row.dataset.kind === 'top5';
    }, null, { timeout: 20_000 });
    const items = await p.locator('#chat-sugg button[data-text]').evaluateAll((bs) => bs.map((b) => b.dataset.text));
    if (items[0] !== KHMER || items.length < 2) fail(`demo top 5 for nh tv psar: ${items.join(' ')}`);
    const time = await p.locator('#chat-time').textContent();
    if (!/#1 \d/.test(time ?? '')) fail(`demo timings: "${time}"`);
    await input.press('Enter');
    await p.waitForFunction((k) => document.querySelector('#chat-log .h-msg.out:last-child .h-bubble')?.textContent === k, KHMER, { timeout: 10_000 });
    if (await input.inputValue() !== '') fail('the box is not empty after sending');
    await p.locator('#chat').scrollIntoViewIfNeeded();
    await saveShot(p, 'landing-phone-demo');

    const claims = await checkLanding(p, { siteHome: home });
    if (!claims.pass) fail(claims.failures.join('; '));
    return { weight, cls: Number(cls.toFixed(4)), demo: { top5: items, time }, claims: claims.claims };
  } finally {
    await ctx.close();
  }
}

/** Start the demo on an open home.html and wait for the model. */
export async function startDemo(page, timeout = 90_000) {
  await page.locator('#chat-input').focus();
  await page.waitForFunction(() => {
    const s = document.querySelector('#chat-status .status')?.dataset.state;
    return s === 'ready' || s === 'failed';
  }, null, { timeout });
  const state = await page.locator('#chat-status .status').getAttribute('data-state');
  if (state !== 'ready') throw new Error(`demo model ${state}: ${await page.locator('#chat-status').textContent()}`);
}

/** Put `text` in the demo's box (as one input event) and read the suggestion row once it answers it. */
export async function suggest(page, text, kind = 'top5', timeout = 20_000) {
  await page.locator('#chat-input').evaluate((el, t) => {
    el.value = t;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, text);
  await page.waitForFunction(([t, k]) => {
    const row = document.getElementById('chat-sugg');
    return row?.dataset.for === t && (k === 'quick' || row.dataset.kind === 'top5');
  }, [text, kind], { timeout });
  return page.evaluate(() => [...document.querySelectorAll('#chat-sugg button[data-text]')]
    .filter((b) => !b.hasAttribute('data-stale')).map((b) => b.dataset.text));
}

/** Every Latin prefix of `sing` with its #1, then the top 5 of the whole text. */
export async function record(page, sing) {
  const keys = [];
  for (let i = 1; i <= sing.length; i++) {
    const prefix = sing.slice(0, i);
    const [best] = await suggest(page, prefix, 'quick');
    keys.push([prefix, best]);
  }
  const top5 = await suggest(page, sing, 'top5');
  return { sing, keys, top5 };
}

/** The checks listed in the header. Returns { pass, rows, failures }. `page` = an open home.html of the site. */
export async function checkLanding(page, { siteHome } = {}) {
  await startDemo(page);
  const failures = [];
  const rows = [];
  const frames = JSON.parse(readFileSync(FRAMES, 'utf8'));
  if (frames.examples.map((e) => e.sing).join('|') !== HERO.join('|')) failures.push(`frames.json examples: ${frames.examples.map((e) => e.sing).join(', ')}`);
  for (const ex of frames.examples) {
    for (const [prefix, want] of ex.keys) {
      const [got] = await suggest(page, prefix, 'quick');
      if (got !== want) failures.push(`frames "${prefix}": page says ${want}, engine ${got}`);
    }
    const top5 = await suggest(page, ex.sing, 'top5');
    if (top5.join('|') !== ex.top5.join('|')) failures.push(`frames top 5 of "${ex.sing}": page ${ex.top5.join(' ')}, engine ${top5.join(' ')}`);
    rows.push({ sing: ex.sing, keys: ex.keys.length, best: ex.keys.at(-1)[1], top5: top5.length });
  }
  const claims = await page.evaluate(() => [...document.querySelectorAll('[data-claim]')].map((e) => ({
    sing: e.textContent.trim(), want: e.dataset.claim, rank: Number(e.dataset.claimRank ?? 1),
  })));
  if (claims.length === 0) failures.push('home.html has no data-claim examples');
  for (const c of claims) {
    const items = await suggest(page, c.sing, c.rank === 1 ? 'quick' : 'top5');
    const got = items[c.rank - 1];
    if (got !== c.want) failures.push(`claim "${c.sing}" #${c.rank}: page says ${c.want}, engine ${got ?? '(none)'}`);
    rows.push({ sing: c.sing, rank: c.rank, want: c.want, got });
  }
  const shown = await page.evaluate(() => [...document.querySelectorAll('[data-claims]')].map((box) => ({
    claims: [...new Set([...box.querySelectorAll('[data-claim]')].map((e) => e.dataset.claim))],
    km: [...box.querySelectorAll('[data-km]')].map((e) => e.textContent.trim()),
  })));
  for (const b of shown) {
    if (b.claims.length !== 1 || b.km.length === 0 || b.km.some((k) => k !== b.claims[0])) {
      failures.push(`a box shows ${b.km.join(', ') || '(no Khmer)'} for the claims ${b.claims.join(', ')}`);
    }
  }
  const lists = await page.evaluate(() => [...document.querySelectorAll('[data-claim-list]')].map((e) => ({
    sing: e.textContent.trim(),
    items: [...(e.closest('[data-claims-list]')?.querySelectorAll('[data-km-list] li') ?? [])].map((li) => li.textContent.trim()),
  })));
  for (const l of lists) {
    const items = await suggest(page, l.sing, 'top5');
    if (items.join('|') !== l.items.join('|')) failures.push(`top 5 of "${l.sing}": page ${l.items.join(' ')}, engine ${items.join(' ')}`);
    rows.push({ sing: l.sing, top5: items.length });
  }
  if (siteHome) { // the page before any script: the first example's end state
    const ctx = await page.context().browser().newContext({ javaScriptEnabled: false });
    try {
      const p = await ctx.newPage();
      await p.goto(siteHome, { waitUntil: 'load' });
      const hero = await p.evaluate(() => ({
        sing: document.getElementById('show-sing')?.textContent, best: document.getElementById('show-best')?.textContent,
        top5: [...document.querySelectorAll('#show-top5 li')].map((li) => li.textContent),
      }));
      const ex = frames.examples[0];
      if (hero.sing !== ex.sing || hero.best !== ex.keys.at(-1)[1] || hero.top5.join('|') !== ex.top5.join('|')) {
        failures.push(`hero card without scripts: ${JSON.stringify(hero)} vs frames ${ex.sing} ${ex.keys.at(-1)[1]} ${ex.top5.join(' ')}`);
      }
    } finally {
      await ctx.close();
    }
  }
  return { pass: failures.length === 0, rows, failures, claims: claims.length + lists.length };
}

async function main() {
  const { values: args } = parseArgs({ options: {
    write: { type: 'boolean', default: false }, explore: { type: 'string' }, url: { type: 'string' },
  } });
  const { chromium } = await import('playwright');
  let server = null;
  let url = args.url;
  if (!url) {
    const { build, preview } = await import('vite');
    console.error('[home-examples] vite build');
    await build({ root: web, logLevel: 'warn' });
    server = await preview({ root: web, logLevel: 'warn', preview: { host: '127.0.0.1', port: 4176, strictPort: false, open: false } });
    url = new URL('home.html', server.resolvedUrls.local[0]).href;
  }
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ serviceWorkers: 'block' });
    await page.goto(url, { waitUntil: 'load' });
    if (args.explore !== undefined) {
      await startDemo(page);
      for (const text of args.explore.split('|').map((s) => s.trim()).filter(Boolean)) {
        const items = await suggest(page, text, 'top5');
        console.log(`${text}\t${items.join('  ')}`);
      }
      return 0;
    }
    if (args.write) {
      await startDemo(page);
      const examples = [];
      for (const sing of HERO) examples.push(await record(page, sing));
      const model = JSON.parse(readFileSync(join(web, 'public/models/akkhara-mini/model.json'), 'utf8'));
      const out = {
        $comment: 'Made by web/scripts/home-examples.mjs --write: the engine\'s #1 after each key and its top 5, typed into the landing page\'s demo. Never edit by hand; `npm run e2e` checks it.',
        model: `akkhara-mini @ ${String(model.hf_sha ?? '').slice(0, 7)} (Ing Muyleang, Apache-2.0)`, settings: '5 beams, top 5, 6-word chunks (app defaults)',
        examples,
      };
      // one line per key: [Latin so far, its #1]
      const json = JSON.stringify(out, null, 1).replace(/\[\n\s+("(?:[^"\\]|\\.)*"),\n\s+("(?:[^"\\]|\\.)*")\n\s+\]/g, '[$1, $2]');
      writeFileSync(FRAMES, `${json}\n`);
      console.error(`[home-examples] wrote ${FRAMES}; build again so the page carries it`);
      return 0;
    }
    const r = await checkLanding(page, { siteHome: url });
    console.log(`landing: ${r.claims} claims on the page, ${HERO.length} recorded examples; ${r.pass ? 'PASS' : 'FAIL'}`);
    for (const f of r.failures) console.log(`  - ${f}`);
    return r.pass ? 0 : 1;
  } finally {
    await browser.close();
    if (server) await new Promise((res) => server.httpServer.close(res));
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().then((c) => process.exit(c), (e) => { console.error(e); process.exit(2); });
}
