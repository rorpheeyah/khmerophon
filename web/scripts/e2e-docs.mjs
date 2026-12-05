#!/usr/bin/env node
/**
 * e2e checks of the docs (docs/DESIGN.md §9; the pages in web/docs/, listed in src/docs/books.ts). Called from
 * e2e.mjs, which counts every request of the run (same origin only) and every page error; or alone, for a quick run:
 *
 *   node scripts/e2e-docs.mjs                 # vite build, then the checks below (port 4174)
 *   node scripts/e2e-docs.mjs --no-build      # use the existing dist/
 *   node scripts/e2e-docs.mjs --headed        # watch it
 *
 * Checks (each in its own browser context, no service worker):
 *   docs pages      every page in books.ts loads (desktop, light): its title, one h1, the CSP, the brand mark and the
 *                   favicon, the rail marks its own chapter; every link on every page resolves (same-origin pages
 *                   answer 200, every #anchor exists on its page, the playground's hashes are its views); other sites
 *                   are links only, never loaded; the offline copy (sw.js) holds no docs file; gzip sizes of the docs'
 *                   HTML, JS and CSS
 *   docs links      the landing page's nav (desktop) and footer (phone) and the playground's rail link to the docs hub;
 *                   the playground's link is not marked as its current view; at 320px no sideways scroll on the
 *                   landing page, the playground (its Docs link hidden) and three docs pages
 *   docs theme      the system's theme on a first visit; the rail button flips it, stores khmerophon.theme, and a
 *                   reload paints it before any module runs; the choice is shared with the playground both ways; the
 *                   accent picker (keyboard) stores khmerophon.accent, which the playground uses too; "[" collapses the
 *                   rail and stores it
 *   docs panel      desktop 1440: open by default, its edge drags wider (stored khmerophon.panelWidth), arrow keys move
 *                   it, Enter resets it; the top bar's button closes it (stored khmerophon.docs.panel, kept on a
 *                   reload from the first paint) and reopens it at the stored width
 *   docs phone      375 px: hub, a report page, a guide chapter: no sideways scroll, no rail column (the rail is the
 *                   top row), the chapters card opens with the page marked, the panel is closed (no choice stored)
 *                   and the top bar's button opens it and scrolls to it
 *   docs pager      both books end to end with "Next", then back with "Previous": the order of books.ts
 *   docs progress   the guide's "done" tick: the rail's check mark, the cover's list and progress bar, kept in
 *                   khmerophon.learn.done, untick clears it
 *   docs spy        "On this page" marks the part in view as the text scrolls, and Sources shows that part's block
 *   docs shots      hub, a report page and a guide chapter with the panel open: light and dark, desktop and phone
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { BOOKS, docsPaths } from '../src/docs/books.ts';

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const VIEWS = ['licences', 'parity', 'collect', 'ab', 'playground']; // the playground's hashes (src/ui/router.ts)
const DESKTOP = { viewport: { width: 1280, height: 900 }, colorScheme: 'light', serviceWorkers: 'block' };
const PHONE = { viewport: { width: 375, height: 812 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
  colorScheme: 'light', serviceWorkers: 'block' };

/** The site address of a docs page ("report/index.html" -> docs/report/, as the pages link it). */
const pageUrl = (siteUrl, rel) => new URL(`docs/${rel.replace(/(^|\/)index\.html$/, '$1')}`, siteUrl).href;
const noHash = (u) => u.split('#')[0];
const gz = (file) => gzipSync(readFileSync(file), { level: 9 }).length;
const walk = (dir) => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));

/** Run the docs checks with e2e.mjs's helpers; returns what the report prints (pages, links, sizes). */
export async function docsChecks({ browser, siteUrl, watchContext, watch, fail, check, saveShot }) {
  const origin = new URL(siteUrl).origin;
  const appUrl = new URL('playground/', siteUrl).href;
  const hub = pageUrl(siteUrl, 'index.html');
  const out = { pages: 0, links: 0, external: 0, sizes: null };
  const open = async (opts, label) => {
    const ctx = await browser.newContext(opts);
    await watchContext(ctx);
    const p = await ctx.newPage();
    watch(p, label);
    return { ctx, p };
  };

  await check('docs pages', async () => {
    const { ctx, p } = await open(DESKTOP, 'docs pages');
    try {
      const ids = new Map(); // page address -> ids on it
      const links = new Map(); // link -> the first page it is on
      for (const rel of docsPaths()) {
        const url = pageUrl(siteUrl, rel);
        const res = await p.goto(url, { waitUntil: 'load' });
        if (!res?.ok()) fail(`${rel}: HTTP ${res?.status()}`);
        const [bookId, file] = rel.includes('/') ? rel.split('/') : [null, null];
        const book = BOOKS.find((b) => b.id === bookId);
        const page = book?.pages.find((x) => x.file === file);
        const want = page ? `${page.title} · ${book.title} · Khmerophon` : 'Khmerophon docs';
        const got = await p.evaluate(() => ({
          title: document.title.replace(/&amp;/g, '&'),
          h1: document.querySelectorAll('article.prose h1').length,
          csp: Boolean(document.querySelector('meta[http-equiv="Content-Security-Policy"]')),
          brand: Boolean(document.querySelector('.rail-home svg')),
          favicon: document.querySelector('link[rel="icon"]')?.href ?? '',
          current: document.querySelector('.rail-chapters a[aria-current="page"]')?.href ?? null,
          ids: [...document.querySelectorAll('[id]')].map((e) => e.id),
          links: [...document.querySelectorAll('a[href]')].map((a) => a.href),
        }));
        if (got.title !== want.replace(/&amp;/g, '&')) fail(`${rel}: title "${got.title}", expected "${want}"`);
        if (got.h1 !== 1) fail(`${rel}: ${got.h1} h1 in the text`);
        if (!got.csp) fail(`${rel}: no Content-Security-Policy`);
        if (!got.brand) fail(`${rel}: no brand mark in the rail`);
        if (new URL(got.favicon).origin !== origin || !got.favicon.endsWith('.svg')) fail(`${rel}: favicon ${got.favicon}`);
        if (book && got.current !== url) fail(`${rel}: the rail marks ${got.current} as this page`);
        ids.set(url, new Set(got.ids));
        for (const l of got.links) if (!links.has(l)) links.set(l, rel);
        out.pages++;
      }
      // every link: same-origin pages answer, anchors exist; other sites are only listed (a link, never loaded)
      const status = new Map();
      const html = new Map();
      for (const [href, from] of links) {
        const u = new URL(href);
        if (u.origin !== origin) {
          if (u.protocol !== 'https:') fail(`${from}: link ${href} is not https`);
          out.external++;
          continue;
        }
        out.links++;
        const target = noHash(href);
        if (!status.has(target)) {
          const r = await ctx.request.get(target);
          status.set(target, r.status());
          if (r.ok() && !ids.has(target)) html.set(target, await r.text());
        }
        if (status.get(target) !== 200) fail(`${from}: link ${href} answers HTTP ${status.get(target)}`);
        const id = decodeURIComponent(u.hash.slice(1));
        if (!id) continue;
        if (ids.has(target)) {
          if (!ids.get(target).has(id)) fail(`${from}: link ${href}: no #${id} on that page`);
        } else if (target === appUrl) {
          if (!VIEWS.includes(id)) fail(`${from}: link ${href}: #${id} is not a playground view`);
        } else if (!html.get(target)?.includes(`id="${id}"`)) fail(`${from}: link ${href}: no #${id} on that page`);
      }
      // the offline copy: no docs file (the docs are cached by the browser when visited, not precached)
      const sw = await (await ctx.request.get(new URL('sw.js', siteUrl).href)).text();
      const cached = [...sw.matchAll(/"([^"]+\.(?:html|js|css|svg))"/g)].map((m) => m[1]);
      const docsCached = cached.filter((f) => /^docs\/|^assets\/docs-/.test(f));
      if (!cached.length) fail('sw.js lists no files (the check cannot read it)');
      if (docsCached.length) fail(`the offline copy holds docs files: ${docsCached.join(', ')}`);
      // sizes: gzip -9 of the built files (the pages, and the one script and stylesheet they share)
      const dist = join(web, 'dist');
      const pages = walk(join(dist, 'docs')).filter((f) => f.endsWith('.html'));
      const assets = readdirSync(join(dist, 'assets')).filter((f) => /^docs-.*\.(js|css)$/.test(f));
      const js = assets.filter((f) => f.endsWith('.js')).map((f) => join(dist, 'assets', f));
      const css = assets.filter((f) => f.endsWith('.css')).map((f) => join(dist, 'assets', f));
      if (js.length !== 1 || css.length !== 1) fail(`expected one docs script and one stylesheet, found ${assets.join(', ')}`);
      const sizes = pages.map(gz).sort((a, b) => a - b);
      out.sizes = { js: gz(js[0]), css: gz(css[0]), htmlTotal: sizes.reduce((s, n) => s + n, 0), htmlMin: sizes[0],
        htmlMax: sizes[sizes.length - 1], htmlFiles: pages.length, jsFile: relative(dist, js[0]), cssFile: relative(dist, css[0]) };
      return out;
    } finally {
      await ctx.close();
    }
  });

  await check('docs links', async () => {
    const { ctx, p } = await open(DESKTOP, 'docs links');
    try {
      const atHub = async (what) => {
        await p.waitForURL((u) => u.href === hub, { timeout: 15_000 }).catch(() => fail(`${what} went to ${p.url()}`));
        if (await p.title() !== 'Khmerophon docs') fail(`${what}: the page is "${await p.title()}"`);
      };
      await p.goto(siteUrl, { waitUntil: 'load' });
      await p.locator('.h-nav a[href="docs/"]').click();
      await atHub('the landing nav\'s Docs');
      await p.setViewportSize({ width: 375, height: 812 });
      await p.goto(siteUrl, { waitUntil: 'load' });
      if (await p.locator('.h-nav').isVisible()) fail('the landing nav shows on a phone (expected: the footer link)');
      await p.locator('.h-foot-links a[href="docs/"]').click();
      await atHub('the landing footer\'s Docs');
      await p.setViewportSize({ width: 1280, height: 900 });
      await p.goto(appUrl, { waitUntil: 'domcontentloaded' });
      const link = p.locator('.rail a[href="../docs/"]');
      await link.waitFor({ state: 'visible', timeout: 15_000 });
      await p.waitForFunction(() => document.body.dataset.view === 'playground', null, { timeout: 30_000 });
      const marked = await link.evaluate((a) => a.classList.contains('active') || a.hasAttribute('aria-current'));
      if (marked) fail('the playground marks its Docs link as the current view');
      await link.click();
      await atHub('the playground rail\'s Docs');
      // the narrowest phones (320px): no sideways scroll on the pages that carry a Docs link (DESIGN §5, §9)
      await p.setViewportSize({ width: 320, height: 700 });
      const widths = {};
      const sideways = async (key, url, what, ready) => {
        await p.goto(url, { waitUntil: 'load' });
        if (ready) await ready();
        const [page, screen] = await p.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
        widths[key] = page;
        if (page > screen) fail(`${what} at 320px is ${page}px wide (sideways scroll)`);
      };
      await sideways('landing', siteUrl, 'the landing page');
      // measured once the model is ready: while it loads, the status bar's text is wider (older, not the rail)
      await sideways('playground', appUrl, 'the playground', () => p.waitForFunction(() => document.body.dataset.model === 'ready', null, { timeout: 60_000 }));
      if (await p.locator('.rail a[href="../docs/"]').isVisible()) fail('the playground shows its Docs link at 320px (expected: hidden under 340px)');
      await sideways('hub', hub, 'the docs hub');
      await sideways('report', pageUrl(siteUrl, 'report/numbers.html'), 'a report page');
      await sideways('learn', pageUrl(siteUrl, 'learn/07-decoding.html'), 'a guide chapter');
      return { at320: widths };
    } finally {
      await ctx.close();
    }
  });

  await check('docs theme', async () => {
    const { ctx, p } = await open(DESKTOP, 'docs theme');
    try {
      const report = pageUrl(siteUrl, 'report/numbers.html');
      const theme = () => p.evaluate(() => document.documentElement.dataset.theme);
      const stored = (k) => p.evaluate((key) => localStorage.getItem(key), k);
      await p.goto(hub, { waitUntil: 'load' });
      if (await theme() !== 'light') fail(`first visit: theme ${await theme()}, the system's is light`);
      await p.locator('#theme').click();
      if (await theme() !== 'dark' || await stored('khmerophon.theme') !== 'dark') fail('the theme button did not switch to dark and store it');
      // a reload paints the stored theme from the <head> script, before any module runs
      await p.addInitScript(() => {
        document.addEventListener('readystatechange', () => {
          if (document.readyState === 'interactive') window.khFirstTheme = window.khFirstTheme ?? document.documentElement.dataset.theme;
        });
        new MutationObserver((_, o) => {
          if (document.body) { window.khFirstTheme = document.documentElement.dataset.theme; o.disconnect(); }
        }).observe(document, { childList: true, subtree: true });
      });
      await p.reload({ waitUntil: 'load' });
      if (await p.evaluate(() => window.khFirstTheme) !== 'dark') fail(`after a reload the first paint was ${await p.evaluate(() => window.khFirstTheme)}`);
      // shared with the playground, both ways
      await p.goto(appUrl, { waitUntil: 'domcontentloaded' });
      if (await theme() !== 'dark') fail('the playground did not take the docs\' dark theme');
      await p.locator('#theme').click();
      await p.goto(report, { waitUntil: 'load' });
      if (await theme() !== 'light') fail('the docs did not take the playground\'s light theme');
      // the accent picker, by keyboard
      await p.locator('#accent').click();
      await p.keyboard.press('ArrowDown');
      await p.keyboard.press('Enter');
      const accent = await p.evaluate(() => document.documentElement.dataset.accent);
      if (!accent || await stored('khmerophon.accent') !== accent) fail(`the accent picker: data-accent ${accent}, stored ${await stored('khmerophon.accent')}`);
      await p.goto(appUrl, { waitUntil: 'domcontentloaded' });
      if (await p.evaluate(() => document.documentElement.dataset.accent) !== accent) fail('the playground did not take the docs\' accent');
      // the rail collapses with "[" (ui/shell.ts) and keeps it
      await p.goto(report, { waitUntil: 'load' });
      await p.locator('body').press('[');
      if (await p.evaluate(() => document.documentElement.dataset.rail) !== 'collapsed' || await stored('khmerophon.rail') !== 'collapsed') fail('"[" did not collapse the rail');
      await p.reload({ waitUntil: 'load' });
      if (await p.evaluate(() => document.documentElement.dataset.rail) !== 'collapsed') fail('the collapsed rail did not survive a reload');
      await p.locator('body').press('[');
      return { accent };
    } finally {
      await ctx.close();
    }
  });

  await check('docs panel', async () => {
    const { ctx, p } = await open({ ...DESKTOP, viewport: { width: 1440, height: 900 } }, 'docs panel');
    try {
      const chapter = pageUrl(siteUrl, 'learn/07-decoding.html');
      await p.goto(chapter, { waitUntil: 'load' });
      const handle = p.locator('.panel-resizer');
      const state = () => p.evaluate(() => {
        const panel = document.getElementById('panel');
        return { open: panel.open, visible: panel.getBoundingClientRect().width > 0 && getComputedStyle(panel).display !== 'none',
          width: Math.round(panel.getBoundingClientRect().width), expanded: document.getElementById('panel-toggle').getAttribute('aria-expanded'),
          stored: localStorage.getItem('khmerophon.panelWidth'), choice: localStorage.getItem('khmerophon.docs.panel') };
      });
      let s = await state();
      if (!s.open || !s.visible || s.expanded !== 'true') fail(`open by default at 1440 px: ${JSON.stringify(s)}`);
      const w0 = s.width;
      const b = await handle.boundingBox();
      if (!b) fail('the panel has no draggable edge');
      await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await p.mouse.down();
      await p.mouse.move(b.x + b.width / 2 - 50, b.y + b.height / 2, { steps: 4 });
      await p.mouse.move(b.x + b.width / 2 - 100, b.y + b.height / 2, { steps: 4 });
      await p.mouse.up();
      s = await state();
      if (Math.abs(s.width - (w0 + 100)) > 1 || Number(s.stored) !== s.width) fail(`drag 100 px: ${w0} -> ${s.width}, stored ${s.stored}`);
      await handle.focus();
      await p.keyboard.press('ArrowLeft');
      const keyed = await state();
      if (keyed.width <= s.width || Number(keyed.stored) !== keyed.width) fail(`ArrowLeft: ${s.width} -> ${keyed.width}, stored ${keyed.stored}`);
      const expanded = (v) => p.waitForFunction((want) => document.getElementById('panel-toggle').getAttribute('aria-expanded') === want,
        v, { timeout: 5000 }).catch(() => {}); // the details' toggle event comes a moment after the click
      await p.locator('#panel-toggle').click();
      await expanded('false');
      s = await state();
      if (s.open || s.visible || s.expanded !== 'false' || s.choice !== 'closed') fail(`closed by the top bar's button: ${JSON.stringify(s)}`);
      await p.reload({ waitUntil: 'domcontentloaded' });
      s = await state();
      if (s.open) fail('closed, then reloaded: the panel opened again');
      await p.waitForLoadState('load');
      await p.locator('#panel-toggle').click();
      await expanded('true');
      s = await state();
      if (!s.open || !s.visible || s.choice !== 'open' || s.width !== keyed.width) fail(`reopened: ${JSON.stringify(s)}, width expected ${keyed.width}`);
      await handle.focus();
      await p.keyboard.press('Enter');
      s = await state();
      if (s.width !== w0 || s.stored !== null) fail(`Enter: width ${s.width} (default ${w0}), stored ${s.stored}`);
      return { defaultWidth: w0, dragged: w0 + 100, keyed: keyed.width };
    } finally {
      await ctx.close();
    }
  });

  await check('docs phone', async () => {
    const { ctx, p } = await open(PHONE, 'docs phone');
    try {
      const got = {};
      for (const rel of ['index.html', 'report/numbers.html', 'learn/07-decoding.html']) {
        // the panel's open / closed choice is remembered (as the playground's): each page starts without one
        if (p.url().startsWith(origin)) await p.evaluate(() => localStorage.removeItem('khmerophon.docs.panel'));
        await p.goto(pageUrl(siteUrl, rel), { waitUntil: 'load' });
        const s = await p.evaluate(() => ({
          page: document.documentElement.scrollWidth, screen: innerWidth,
          railColumn: Boolean(document.querySelector('.rail-chapters')?.getBoundingClientRect().height),
          railHeight: Math.round(document.querySelector('.rail').getBoundingClientRect().height),
          chapters: Boolean(document.querySelector('.docs-chapters')?.getBoundingClientRect().height),
          panel: document.getElementById('panel')?.open ?? null,
        }));
        got[rel] = s;
        if (s.page > s.screen) fail(`${rel} at 375 px: ${s.page} px wide`);
        if (s.railColumn || s.railHeight > 64) fail(`${rel} at 375 px: the rail is not the top row (${JSON.stringify(s)})`);
        if (rel === 'index.html') continue;
        if (!s.chapters) fail(`${rel}: no chapters card on a phone`);
        if (s.panel !== false) fail(`${rel}: the panel is open on a phone before it is asked for`);
        await p.locator('.docs-chapters > summary').tap();
        const cur = p.locator('.docs-chapters a[aria-current="page"]');
        if (!(await cur.isVisible())) fail(`${rel}: the chapters card does not show this page`);
        await p.locator('#panel-toggle').tap();
        await p.waitForFunction(() => {
          const r = document.getElementById('panel').getBoundingClientRect();
          return document.getElementById('panel').open && r.top >= -1 && r.top < innerHeight / 2;
        }, null, { timeout: 5000 }).catch(() => fail(`${rel}: the panel toggle did not open the panel and scroll to it`));
      }
      return got;
    } finally {
      await ctx.close();
    }
  });

  await check('docs pager', async () => {
    const { ctx, p } = await open(DESKTOP, 'docs pager');
    try {
      const walked = {};
      for (const book of BOOKS) {
        const order = book.pages.map((x) => pageUrl(siteUrl, `${book.id}/${x.file}`));
        await p.goto(order[0], { waitUntil: 'load' });
        if (await p.locator('.docs-pager a.prev').count()) fail(`${book.id}: the first page has a Previous link`);
        for (let i = 1; i < order.length; i++) {
          await p.locator('.docs-pager a.next').click();
          await p.waitForURL(order[i], { timeout: 15_000 }).catch(() => fail(`${book.id}: Next from page ${i} went to ${p.url()}, expected ${order[i]}`));
        }
        if (await p.locator('.docs-pager a.next').count()) fail(`${book.id}: the last page has a Next link`);
        for (let i = order.length - 2; i >= 0; i--) {
          await p.locator('.docs-pager a.prev').click();
          await p.waitForURL(order[i], { timeout: 15_000 }).catch(() => fail(`${book.id}: Previous went to ${p.url()}, expected ${order[i]}`));
        }
        walked[book.id] = order.length;
      }
      return walked;
    } finally {
      await ctx.close();
    }
  });

  await check('docs progress', async () => {
    const { ctx, p } = await open(DESKTOP, 'docs progress');
    try {
      const chapter = pageUrl(siteUrl, 'learn/07-decoding.html');
      const cover = pageUrl(siteUrl, 'learn/index.html');
      const stored = () => p.evaluate(() => localStorage.getItem('khmerophon.learn.done'));
      await p.goto(chapter, { waitUntil: 'load' });
      const box = p.locator('#done');
      if (await box.isChecked()) fail('a first visit shows chapter 7 as done');
      await box.check();
      const rail = await p.evaluate(() => {
        const a = document.querySelector('.rail-chapters a[data-ch="07"]');
        return { cls: a.classList.contains('is-done'), mark: !a.querySelector('.rail-done').hidden };
      });
      if (!rail.cls || !rail.mark || await stored() !== '["07"]') fail(`ticked: rail ${JSON.stringify(rail)}, stored ${await stored()}`);
      await p.goto(cover, { waitUntil: 'load' });
      const c = await p.evaluate(() => ({
        st: document.querySelector('.chap-list a[data-ch="07"] .st')?.textContent,
        text: document.getElementById('progress-text')?.textContent,
        bar: document.getElementById('progress-bar')?.getBoundingClientRect().width,
      }));
      if (c.st !== 'Done' || c.text !== '1 of 13 chapters done' || !(c.bar > 0)) fail(`the cover: ${JSON.stringify(c)}`);
      await p.goto(chapter, { waitUntil: 'load' });
      if (!(await box.isChecked())) fail('the tick did not survive a visit to the cover');
      await box.uncheck();
      if (await stored() !== '[]') fail(`unticked: stored ${await stored()}`);
      return c;
    } finally {
      await ctx.close();
    }
  });

  await check('docs spy', async () => {
    const { ctx, p } = await open({ ...DESKTOP, viewport: { width: 1440, height: 900 } }, 'docs spy');
    try {
      await p.goto(pageUrl(siteUrl, 'learn/07-decoding.html'), { waitUntil: 'load' });
      const now = () => p.evaluate(() => ({
        toc: document.querySelector('#docs-toc a[aria-current="location"]')?.dataset.sec ?? null,
        src: document.querySelector('#docs-src .docs-src.in-view')?.dataset.sec ?? null,
        shown: [...document.querySelectorAll('#docs-src .docs-src')].filter((b) => b.getBoundingClientRect().height > 0).length,
      }));
      let s = await now();
      if (s.toc !== '0' || s.src !== '0' || s.shown !== 1) fail(`at the top: ${JSON.stringify(s)}`);
      const n = await p.locator('#docs-toc a').count();
      const seen = [];
      for (const i of [3, n - 2]) {
        await p.evaluate((k) => {
          const a = document.querySelectorAll('#docs-toc a')[k];
          document.getElementById(decodeURIComponent(a.hash.slice(1))).scrollIntoView({ block: 'start' });
        }, i);
        await p.waitForTimeout(300);
        s = await now();
        if (s.toc !== String(i) || s.src !== String(i) || s.shown !== 1) fail(`part ${i} in view: ${JSON.stringify(s)}`);
        seen.push(i);
      }
      await p.locator('#docs-toc a').nth(1).click();
      await p.waitForTimeout(300);
      s = await now();
      if (s.toc !== '1') fail(`after a click on part 1: ${JSON.stringify(s)}`);
      return { parts: n, seen };
    } finally {
      await ctx.close();
    }
  });

  await check('docs shots', async () => {
    const shots = [];
    for (const scheme of ['light', 'dark']) {
      for (const [size, opts] of [['desktop', { ...DESKTOP, viewport: { width: 1440, height: 900 } }], ['phone', PHONE]]) {
        const { ctx, p } = await open({ ...opts, colorScheme: scheme }, `docs shots ${size} ${scheme}`);
        try {
          for (const [name, rel, at] of [['hub', 'index.html', null], ['report', 'report/numbers.html', null],
            ['learn', 'learn/07-decoding.html', '#beam']]) {
            await p.goto(pageUrl(siteUrl, rel) + (at && size === 'desktop' ? at : ''), { waitUntil: 'load' });
            await p.evaluate(() => document.fonts.ready);
            await p.waitForTimeout(300);
            const file = `docs-${name}-${size}-${scheme}`;
            await saveShot(p, file);
            shots.push(file);
          }
        } finally {
          await ctx.close();
        }
      }
    }
    return { shots };
  });

  return out;
}

// ---- alone: build (unless --no-build), serve dist/, run the checks, print a table --------------------------------
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { parseArgs } = await import('node:util');
  const { mkdirSync } = await import('node:fs');
  const { chromium } = await import('playwright');
  const { build, preview } = await import('vite');
  const { values: args } = parseArgs({ options: { 'no-build': { type: 'boolean', default: false },
    headed: { type: 'boolean', default: false }, shots: { type: 'string', default: join(web, 'out/e2e') } } });
  if (!args['no-build']) await build({ root: web, logLevel: 'warn' });
  const server = await preview({ root: web, logLevel: 'warn', preview: { host: '127.0.0.1', port: 4174, open: false } });
  const siteUrl = server.resolvedUrls?.local[0];
  const origin = new URL(siteUrl).origin;
  mkdirSync(args.shots, { recursive: true });
  const browser = await chromium.launch({ headless: !args.headed });
  const foreign = [];
  const errors = [];
  const checks = [];
  try {
    await docsChecks({
      browser, siteUrl,
      watchContext: async (ctx) => {
        await ctx.route((u) => !['data:', 'blob:'].includes(u.protocol) && u.origin !== origin, (r) => {
          foreign.push(r.request().url());
          return r.abort('blockedbyclient');
        });
      },
      watch: (p, label) => {
        p.on('pageerror', (e) => errors.push(`${label}: ${e.message}`));
        p.on('console', (m) => { if (m.type() === 'error') errors.push(`${label}: console.error: ${m.text()}`); });
      },
      fail: (msg) => { throw new Error(msg); },
      check: async (name, fn) => {
        try {
          const detail = await fn();
          checks.push({ name, pass: true, detail });
          console.error(`[docs] pass  ${name}`);
        } catch (e) {
          checks.push({ name, pass: false, error: e instanceof Error ? e.message : String(e) });
          console.error(`[docs] FAIL  ${name}: ${e instanceof Error ? e.message : e}`);
        }
      },
      saveShot: (p, name) => p.screenshot({ path: join(args.shots, `${name}.png`) }),
    });
  } finally {
    await browser.close();
    server.httpServer.closeAllConnections?.();
    await new Promise((r) => server.httpServer.close(r));
  }
  checks.push({ name: 'same-origin requests only', pass: !foreign.length, error: foreign.join(', ') });
  checks.push({ name: 'no page errors', pass: !errors.length, error: errors.join(' | ') });
  console.log(['| Check | Result | Detail |', '|---|---|---|', ...checks.map((c) => `| ${c.name} | ${c.pass ? 'PASS' : '**FAIL**'} | ${c.pass ? JSON.stringify(c.detail ?? '').slice(0, 200) : c.error} |`)].join('\n'));
  process.exit(checks.every((c) => c.pass) ? 0 : 1);
}
