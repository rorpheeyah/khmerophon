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
 *   keyboard tap    phone: the on-screen keyboard is shown by default (inputmode none); tapping its keys types like
 *                   real keys (#1, a mark, backspace into the text, caret kept, focus stays, Shift once)
 *   keyboard toggle the button hides / shows it, the choice survives a reload
 *   saved settings from before the rename to Romanized Khmer  keyboard, theme and landing language saved then
 *                   still load; an old khmerophon.layout = sing-qwerty is dropped; the new name shows, the chip's
 *                   ក in its own lang="km" span at >= 15px
 *   layouts         phone: the globe key switches Romanized Khmer -> Khmer (NiDA) -> English (chip, label, nothing stored);
 *                   the Latin still typed goes in as its #1; Khmer rows fit a 375 px phone (measured at 375 px, the
 *                   other steps run at 390: 11 keys >= 24 px wide, 44 px tall, Kantumruy Pro >= 15 px); Khmer and
 *                   English taps type straight into the text, no model; there the suggestion box says Khmer
 *                   suggestions work in Romanized Khmer, and its "Switch to Romanized Khmer" goes back in one tap (field
 *                   focused); a reload opens in Romanized Khmer, also with an English layout kept by an earlier version
 *                   (khmerophon.layout, removed at start), and "nh tv psar" gets its #1 and top-5 there
 *   symbols + long press  symbol pages (Latin digits into the Sing field, Khmer digits into the text, the second page);
 *                   a long press on ោ slides to ឲ, past the row's edge above the keyboard to ឳ; the globe's long
 *                   press lists the layouts
 *   ខ្មែរ levels + pages (phone)  the level key (Alt): the 13 common independent vowels first, the rarer ones after
 *                   (owner); once types ឯ and lets go, twice locks; with Shift still the
 *                   AltGr level (no lunar level: owner 2026-12-03); a blank key types nothing; Shift+Space = a space,
 *                   no ZWSP / NBSP on its long press (owner 2026-12-03); the Khmer pages, apart from the Latin ones:
 *                   digits + punctuation (៙ ៚, a digit's long press = its lunar digit), blank keys where ZWNJ / ZWJ
 *                   were, no lunar page, Latin symbols; keys named by Unicode name (◌ិ = "vowel sign i"),
 *                   combining marks on a dotted circle; shots of every level and page, light and dark; on each,
 *                   every label fits its key with 10 % to spare (a Khmer one held at 15px: inside its border), word
 *                   labels (Alt) in a bundled font; the same on English and Romanized Khmer
 *   emoji panel     its data loads only when the panel opens; an emoji after Latin puts the #1 in first; a flag is
 *                   deleted whole; recents for this visit (nothing stored)
 *   desktop keys    desktop (Windows keys): hidden by default, Ctrl+K shows it, a held physical key and Shift light
 *                   their on-screen key and layer
 *   help (Windows)  "?" outside the field and Ctrl+/ in it open the shortcut help with Ctrl / Alt labels; "?" typed
 *                   in the field stays a mark; "[" behind it leaves the rail; Esc closes it and gives the focus back;
 *                   shortcuts by the layout's character (German Ctrl+"-" stays zoom out, Dvorak K), the physical
 *                   key only where the layout has no Latin letter (Khmer)
 *   help (Mac)      Mac keys: ⌘K, ⌥ labels, Return; viewing the Windows list changes nothing (⌘K still works,
 *                   nothing stored); Option+→ chooses suggestion 2 (accent ring), Enter inserts it; with no
 *                   suggestions Option+← is left to the system (word by word)
 *   ខ្មែរ wide grid (Windows)  desktop 1280: the full NiDA grid (number row, 15 units); physical keys on every
 *                   level (Ctrl+Alt, Right Alt alone: ×, +; nothing on Shift + AltGr + Q, AltGr + ` / 1 (were ᧠, ZWJ,
 *                   ZWNJ) or AltGr + D; AltGr + Y ឥ; Shift+Space a space); held AltGr shows the alt layer, with Shift too; on-screen
 *                   level key and pages; narrower = the phone rows, same layer;
 *                   shots of each level, light and dark, each with its labels fitting (as the phone check)
 *   layout keys (Windows)  Ctrl+Shift+Space switches; in Khmer the US keys type NiDA (K ក, Shift+J ញ, AltGr+E ឯ), a
 *                   system Khmer layout's own character goes straight in, held keys light; the help lists the switch;
 *                   back in Romanized Khmer, Alt+→ → → ← and a mark insert suggestion 3, the page stays (no Back / Forward);
 *                   the choice is used up (same Latin again: Enter = #1), AltGr+→ is not taken, a typo + Backspace +
 *                   Alt+→ + mark puts a word in before the mark; Alt+1 takes nothing in Romanized Khmer, AltGr+1 left alone
 *   layout keys (Mac)  Romanized Khmer: Option+1…5 (Shift too) type nothing (owner K7); ⌘⇧Space switches; Khmer: Option+O
 *                   types ឱ, Option+D (no third level) nothing, Option+Y ឥ, Option+A +, Option+1 nothing (was ZWNJ), Option+2
 *                   @; English: Option+3
 *                   left to the system; the suggestion box's way back names ⌘⇧Space ("twice" from Khmer); desktop
 *                   shots of it and of the status bar, light and dark
 *   latency         a few sentences typed: p50/p95 > 0 with sample counts for #1 and top-5, chart drawn, reset
 *   panel resize    desktop: drag, keyboard, max clamp, stored width in a new tab's first frame (e2e-panel.mjs)
 *   appearance      theme: the system's on a first visit and followed, the button flips Light <-> Dark and stores it;
 *                   accent picker by keyboard (focus, arrows, Home / End, Escape, focus back) and by touch (tap,
 *                   tap outside); every preset >= 4.5:1 in both themes, measured; the <head> script of the playground
 *                   sets the stored theme and accent before any module runs; the rail mark takes the accent
 *   views           rail "Parity check" and back: one page (no reload), the model loaded once; the parity run starts
 *                   on that model; typing in the playground while the run goes on still gets its #1; Back works,
 *                   also to an entry made by the skip link (#main); a long press held on the keyboard while the view
 *                   changes types nothing; the playground's shortcuts (help, ⌘K, ⌘⇧Space) do nothing in other views
 *   licences view   the status bar has the privacy note and one link, "Licences", and no model line (the model's
 *                   credit is in the view, owner 2026-12-02); 375 px shots of the bar, light and dark; the link opens
 *                   the view (no reload): the model's credit first (intro line, first row, first full text); one
 *                   row per entry of src/ui/licences.json,
 *                   every text link a same-origin file that loads; the ONNX Runtime notices expand as plain text;
 *                   Forward into the view with the help open closes it; back to Playground keeps the text and the
 *                   model (loaded once); light and dark shots
 *   eval data view  the rail's "Eval data" opens #collect (no reload, model loaded once), "Stays on this device" line;
 *                   phone: the ខ្មែរ keyboard under Expected Khmer (inputmode none); a sentinel row typed, Use #1, corrected
 *                   with ខ្មែរ keys (a key, Backspace, the key again; focus stays), chat + mixed, for training too; a row left
 *                   as the #1 gets the "#1 already gives this" check; a context row (ambiguous ng: no category or note);
 *                   the same sentence in other case / spacing is refused; edit, delete and Undo; counts per category; no
 *                   sideways scroll at 375 px; a reload with rows not downloaded asks first (beforeunload) and staying
 *                   keeps them; real_chat.tsv, context.tsv and training_consent.tsv from Blob URLs, byte for byte;
 *                   loaded back: the same rows and flags, nothing unsaved, the next downloads identical; the sentinel in
 *                   no storage, cookie, URL, history, IndexedDB, cache, console message or request URL (the view makes
 *                   GET requests only); desktop: real keys type NiDA (K ក, Shift+J ញ), ⌘⇧Space / Ctrl+Shift+Space
 *                   switches to English and back; the site's eval files load as saved; 375 px and desktop shots, light
 *                   and dark
 *   failed + Retry  (own profile, no service worker) the encoder download fails: failed state with Retry, Latin goes
 *                   in as typed; Retry loads the model and "nh tv psar" converts
 *   engine and model switch  (own profile) the engine is src/engine2 (an E2 "old" choice in storage is ignored, the
 *                   panel offers no old engine); the page starts on the build's default model (the KV-cache model when
 *                   the build has it, PLAN M3), "nh tv psar" converts, its load time has a model check (size + SHA-256);
 *                   the other model (stored by name), and back to the default (key removed); the
 *                   engine's caches of typed text are 0 after a commit and after the page is hidden (owner E-4), and
 *                   the same buffer typed again is computed afresh (the encoder runs again); the top-5 pause is the
 *                   model's default (KV: none, owner; original: 200 ms); the choice survives a reload; sw.js precaches
 *                   the default model only, the other model's four files are ON_DEMAND (PLAN M4)
 *   model check     (own profile) a served model file with one byte changed, then one whose Content-Length
 *                   is above its pin, then one too large with no usable Content-Length (encoded): refused before any
 *                   session (failed state naming the file); Retry with the real files loads
 *   model check: offline copy  (own profile, service worker) a changed tokenizer.json in the offline copy is refused
 *                   and its entry deleted (S-3); Retry loads the real file
 *   other model on demand  (own profile, service worker) the model that is not the default is not in the offline copy
 *                   until picked; a wrong answer for one of its files (cut short) reaches the page but is not cached;
 *                   picked, it loads and the service worker keeps its four files (marked X-Khmerophon-Kept); offline, a
 *                   reload starts on it with no file from the network and "nh tv psar" converts
 *   new engine: commit / hide during #1, k = 1  the engine2 worker spoken to directly: a commit or a hidden page
 *                   while the #1 of a 9-word buffer runs leaves its caches at 0 (also the top-5 a timer starts later);
 *                   typed again they fill; k = 1 with an abbreviation gives one candidate
 *   A/B view        the panel's "Compare A/B" opens #ab (no reload): Compare runs A (original model) then B (KV-cache
 *                   model; only A when the build has none, said on the page): #1, top-5, per-key p50 / p95, a chart;
 *                   the engines stop when done; leaving the view mid-run stops them too
 *   landing         the landing page (the site's root, scripts/home-examples.mjs landingStep; own phone context, no service
 *                   worker): before the demo it loads no engine, model or runtime, and its JS + CSS are under 60 KB gzip;
 *                   no layout shift (CLS < 0.1); no sideways scroll at 375 px (EN, ខ្មែរ); EN / ខ្មែរ toggle (stored,
 *                   kept on a reload) and theme button; the demo
 *                   types "nh tv psar" key by key: #1 ខ្ញុំទៅផ្សារ and a top 5, Enter sends it into the chat; every
 *                   example on the page and in src/home/frames.json is the engine's own output (checkLanding); shots
 *   docs pages, links, theme, panel, phone, pager, progress, spy, shots   the docs hub and its two books
 *                   (scripts/e2e-docs.mjs docsChecks; own contexts, no service worker): every page in src/docs/books.ts
 *                   loads and every link and #anchor on it resolves; the Docs links of the landing page and the
 *                   playground; the theme and accent shared with the playground, the rail's collapse; the panel drags,
 *                   closes and reopens (stored); 375 px without sideways scroll; next / previous through both books;
 *                   the guide's "done" ticks; the part in view; the offline copy holds no docs file; shots, light and
 *                   dark, desktop and phone
 *   old addresses   the playground lived at the root until the landing page took it: a view's hash there (#licences)
 *                   goes on to playground/ with the query; a tab of the old playground reloading at the root (its
 *                   history entry holds a view) lands in that view of playground/; the landing's own anchors (#faq) stay
 *   offline ready   the service worker controls the page and has every file cached
 *   offline reload  offline + server stopped, reload: page and model load, "nh tv psar" still converts
 *   licences offline offline: the view opens and a full text not opened before loads from the offline copy
 *   landing offline the landing page's old address home.html goes to the root, from the offline copy (the app's
 *                   service worker covers it); its demo converts "nh tv psar" with the server stopped
 *   parity offline  the old address parity.html redirects to the parity view (playground/#parity), which runs the
 *                   eval files offline
 *   update: landing, nothing typed / with demo text   (home-examples.mjs landingUpdateChecks) an app tab's Update
 *                   brings deploy B in under an open landing tab: with nothing typed in its demo it reloads once into B
 *                   and the demo works; with demo text it keeps the text and shows "New version · Reload"
 *   update: empty page, no reload loop, typed text stays, offline after, typed in another view, Eval rows not
 *                   downloaded, Stay on the leave warning, two tabs, picked model kept   a deploy
 *                   (build B = this build with a marker, out/e2e-dist-b/, served at the same address): an empty page
 *                   reloads once into B on its own; once per version, never a loop; a page with typed text (also in the
 *                   A/B view's field, or Eval data rows not downloaded) never reloads, its status bar button applies B
 *                   (asking first; "Stay" on the leave warning gives the page back); with two tabs neither reloads on
 *                   its own; B works offline (e2e-update.mjs)
 *   same-origin     every request of the run went to the site's own origin (others are blocked)
 *   no page errors  no uncaught error and no console.error
 *
 * Exit: 0 = all pass, 1 = a check failed, 2 = setup error. Writes out/e2e.json and screenshots in out/e2e/.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { build, preview } from 'vite';
import { docsChecks } from './e2e-docs.mjs';
import { panelResize } from './e2e-panel.mjs';
import { buildDeployB, deployChecks } from './e2e-update.mjs';
import { landingStep, landingUpdateChecks } from './home-examples.mjs';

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
  const distA = join(web, 'dist');
  const distB = join(web, 'out/e2e-dist-b'); // "a deploy": the update checks serve it at the same address
  console.error('[e2e] vite build of deploy B (out/e2e-dist-b)');
  await buildDeployB(web, distB);
  const servePreview = (outDir, port, strictPort) => preview({ root: web, logLevel: 'warn', build: { outDir },
    preview: { host: '127.0.0.1', port, strictPort, open: false } });
  let server = await servePreview(distA, 4173, false);
  const siteUrl = server.resolvedUrls?.local[0];
  if (!siteUrl) throw new Error('vite preview did not report a URL');
  const origin = new URL(siteUrl).origin;
  const base = new URL(siteUrl).pathname; // "/khmerophon/" unless KHMEROPHON_BASE says otherwise
  const appUrl = new URL('playground/', siteUrl).href; // the playground; the site's root is the landing page
  let serverOpen = true;
  const stopServer = async () => {
    if (!serverOpen) return;
    serverOpen = false;
    server.httpServer.closeAllConnections?.();
    await new Promise((r) => server.httpServer.close(r));
  };
  /** The same address now serves `dir` (a deploy). */
  const serve = async (dir) => {
    await stopServer();
    server = await servePreview(dir, Number(new URL(siteUrl).port), true);
    serverOpen = true;
  };
  console.error(`[e2e] serving dist/ at ${siteUrl}`);
  mkdirSync(args.shots, { recursive: true });
  // the build's models (vite.config.ts): the default one is in sw.js's PRECACHE, the other one (when the build has both)
  // in its ON_DEMAND list. The KV model is in a build unless KHMEROPHON_KV=0 or its export is missing.
  const swList = (name) => {
    const m = new RegExp(`const ${name} = \\[([\\s\\S]*?)\\n\\];`).exec(readFileSync(join(distA, 'sw.js'), 'utf8'));
    if (!m) throw new UsageError(`dist/sw.js has no ${name} list`);
    return [...m[1].matchAll(/\{"path":"([^"]+)"/g)].map((x) => x[1]);
  };
  const MODELS = {
    original: { dir: 'akkhara-mini', files: ['encoder.int8.onnx', 'decoder.int8.onnx', 'tokenizer.json', 'abbreviations.tsv'] },
    kv: { dir: 'akkhara-mini-kv', files: ['encoder_model.int8.onnx', 'decoder_model_merged.int8.onnx', 'tokenizer.json', 'abbreviations.tsv'] },
  };
  const kvInBuild = existsSync(join(distA, 'models/akkhara-mini-kv/decoder_model_merged.int8.onnx'));
  const defaultModel = swList('PRECACHE').includes('models/akkhara-mini-kv/encoder_model.int8.onnx') ? 'kv' : 'original';
  const otherModel = defaultModel === 'kv' ? 'original' : 'kv';
  const DEF = MODELS[defaultModel]; // the folder a page loads when nothing is stored
  console.error(`[e2e] default model: ${defaultModel}${kvInBuild ? `; ${otherModel} loads when picked` : ' (no KV model in this build)'}`);

  const browser = await chromium.launch({ headless: !args.headed });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    colorScheme: 'light', serviceWorkers: 'allow',
  });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  const requests = [];
  const foreign = [];
  const pageErrors = [];
  const watchContext = async (ctx) => {
    ctx.on('request', (r) => requests.push({ url: r.url(), type: r.resourceType(), sw: Boolean(r.serviceWorker()) }));
    await ctx.route((u) => !['data:', 'blob:'].includes(u.protocol) && u.origin !== origin, (route) => {
      foreign.push(route.request().url());
      return route.abort('blockedbyclient');
    });
  };
  const watch = (p, label) => {
    p.on('pageerror', (e) => pageErrors.push(`${label}: ${e.message}`));
    p.on('console', (m) => { if (m.type() === 'error') pageErrors.push(`${label}: console.error: ${m.text()}`); });
  };

  await watchContext(context);

  const checks = [];
  const out = { site: siteUrl, load: null, latency: null, offline: null, landing: null, docs: null, screenshots: [] };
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
  /** A viewport shot: what the screen shows (a phone shows its top, not the whole page). `at`: a selector to scroll
   *  to first (its top at the top of the screen); default the top of the page. */
  const shot = async (name, at = null) => {
    const path = join(args.shots, `${name}.png`);
    await page.evaluate((sel) => {
      const el = sel ? document.querySelector(sel) : null;
      if (el) el.scrollIntoView({ block: 'start' });
      else window.scrollTo(0, 0);
    }, at);
    await page.waitForTimeout(300); // theme / layout changes settle
    await page.screenshot({ path });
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
  const clearText = async (p) => { if (await p.locator('#clear').isEnabled()) await p.locator('#clear').click(); };
  const tapKey = (p, id) => p.locator(`#kbd .kb-key[data-key="${id}"]`).tap();
  const keyId = (ch) => ({ ' ': 'space', '.': 'period', ',': 'comma', '?': 'question', '"': 'quote', '!': 'exclam' })[ch] ?? ch;
  const kbState = (p) => p.evaluate(() => ({
    shown: document.getElementById('kbd-toggle').getAttribute('aria-pressed') === 'true',
    hidden: document.getElementById('kbd').hidden,
    inputMode: document.getElementById('sing').inputMode,
    stored: localStorage.getItem('khmerophon.keyboard'),
    layer: document.getElementById('kbd').dataset.layer ?? null,
    variant: document.getElementById('kbd').dataset.variant ?? '',
    level: document.querySelector('#kbd .kb-key[data-kind="level"]')?.dataset.level ?? null,
    lit: [...document.querySelectorAll('#kbd .kb-key[data-pressed]')].map((e) => e.dataset.key),
    focus: document.activeElement?.id ?? null,
  }));
  /** The layout in use, as the page shows it. */
  const layoutState = (p) => p.evaluate(() => ({
    id: document.getElementById('kbd-layout')?.dataset.layout ?? null, keys: document.getElementById('kbd').dataset.layout ?? null,
    chip: document.getElementById('kbd-layout')?.textContent ?? null,
    label: document.querySelector('label[for="sing"]')?.textContent ?? null, stored: localStorage.getItem('khmerophon.layout'),
    space: document.querySelector('#kbd .kb-page:not([hidden]) .kb-key[data-space] .kb-cap')?.textContent ?? null,
  }));
  /** The suggestion box in Khmer / English: what it says and its way back to Romanized Khmer (keys as shown, null = hidden). */
  const toSingState = (p) => p.evaluate(() => {
    const shown = (el) => (el && getComputedStyle(el).display !== 'none' && el.getClientRects().length > 0 ? el : null);
    const visibleText = (el) => {
      const c = el.cloneNode(true);
      c.querySelectorAll('.sr-only').forEach((x) => x.remove());
      return c.textContent.replace(/\s+/g, ' ').trim();
    };
    const keysEl = shown(document.querySelector('#top5-hint .to-sing-keys'));
    return {
      best: document.getElementById('best').textContent, hint: shown(document.getElementById('top5-hint')) !== null,
      button: shown(document.getElementById('to-sing'))?.textContent ?? null, keys: keysEl ? visibleText(keysEl) : null,
    };
  });
  const NO_MODEL = 'Khmer suggestions work in Romanized Khmer';
  /** Hold a key until its alternatives open, slide to item `pick` (default: stay), let go. */
  const longPress = async (p, id, pick = null, shotName = null) => {
    const box = await p.locator(`#kbd .kb-key[data-key="${id}"]`).boundingBox();
    await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await p.mouse.down();
    await p.waitForSelector('#kbd .kb-popup', { timeout: 3000 }).catch(() => fail(`no popup on a long press of "${id}"`));
    const items = await p.locator('#kbd .kb-popup .kb-alt').allTextContents();
    if (pick !== null) {
      const ib = await p.locator('#kbd .kb-popup .kb-alt').nth(pick).boundingBox();
      await p.mouse.move(ib.x + ib.width / 2, ib.y + ib.height / 2, { steps: 5 });
    }
    const selected = await p.locator('#kbd .kb-popup .kb-alt[data-selected]').textContent();
    if (shotName) {
      out.screenshots.push(relative(web, join(args.shots, `${shotName}.png`)));
      await p.screenshot({ path: join(args.shots, `${shotName}.png`) });
    }
    await p.mouse.up();
    if (await p.locator('#kbd .kb-popup').count()) fail('the popup stayed after letting go');
    return { items, selected };
  };
  /**
   * The labels of the keyboard page shown: each fits its key with 10 % of the key's inner width to spare, so another
   * platform's text metrics (a pixel or two) can't flip it, while a real overflow still fails; one held at the Khmer
   * minimum (15px, DESIGN.md §1) may fill its key but never cross its border. Word labels (Alt, Romanized Khmer) are drawn
   * in a bundled face (a web font), never a system one. Returns the problems.
   */
  const capFit = async (p) => {
    await p.evaluate(() => document.fonts.ready);
    const bad = await p.evaluate(() => {
      const found = [];
      for (const b of document.querySelectorAll('#kbd .kb-page:not([hidden]) .kb-key')) {
        const c = b.querySelector('.kb-cap');
        if (!c?.textContent) continue;
        const w = c.getBoundingClientRect().width;
        const size = parseFloat(getComputedStyle(c).fontSize);
        const bs = getComputedStyle(b);
        const outer = b.getBoundingClientRect().width;
        const inner = outer - parseFloat(bs.borderLeftWidth) - parseFloat(bs.borderRightWidth); // exact (clientWidth rounds)
        const atMin = size <= parseFloat(bs.getPropertyValue('--kb-cap-min')) + 0.01;
        if (atMin ? w > outer : w > 0.9 * inner) {
          found.push(`${b.dataset.key} "${c.textContent}" ${w.toFixed(1)} px in ${inner.toFixed(1)} px at ${size.toFixed(1)} px`);
        }
      }
      return found;
    });
    const cdp = await p.context().newCDPSession(p);
    try {
      await cdp.send('DOM.enable');
      await cdp.send('CSS.enable');
      const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
      const sel = '#kbd .kb-page:not([hidden]) .kb-key[data-word] .kb-cap';
      const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector: sel });
      for (const nodeId of nodeIds) {
        const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId });
        if (fonts.length && fonts.every((f) => f.isCustomFont)) continue;
        const { outerHTML } = await cdp.send('DOM.getOuterHTML', { nodeId });
        bad.push(`"${outerHTML.replace(/<[^>]*>/g, '')}" drawn in ${fonts.map((f) => f.familyName).join(' + ') || 'nothing'}, not a bundled font`);
      }
    } finally {
      await cdp.detach();
    }
    return bad;
  };
  /** Shots of the on-screen keyboard alone (#kbd), light then dark; back to light. Then its labels must fit (capFit). */
  const kbShots = async (p, name) => {
    for (const scheme of ['light', 'dark']) {
      await p.emulateMedia({ colorScheme: scheme });
      await p.waitForTimeout(200);
      const path = join(args.shots, `${name}-${scheme}.png`);
      await p.locator('#kbd').screenshot({ path });
      out.screenshots.push(relative(web, path));
    }
    await p.emulateMedia({ colorScheme: 'light' });
    const bad = await capFit(p);
    if (bad.length) fail(`${name}, labels: ${bad.join('; ')}`);
  };
  /** A key's cap and accessible name. */
  const keyInfo = (p, id) => p.locator(`#kbd .kb-page:not([hidden]) .kb-key[data-key="${id}"]`).evaluate((b) => ({
    cap: b.querySelector('.kb-cap')?.textContent ?? '', name: b.getAttribute('aria-label'), blank: b.hasAttribute('data-blank'),
    disabled: b.getAttribute('aria-disabled'),
  }));
  /** Pretend to be a Mac or a Windows PC (navigator.platform and userAgentData), before the page's scripts run. */
  const asPlatform = (p) => {
    const mac = p === 'mac';
    Object.defineProperty(Navigator.prototype, 'platform', { get: () => (mac ? 'MacIntel' : 'Win32') });
    Object.defineProperty(Navigator.prototype, 'userAgentData', { get: () => ({ platform: mac ? 'macOS' : 'Windows', mobile: false, brands: [] }) });
  };

  try {
    await check('load', async () => {
      await page.goto(appUrl, { waitUntil: 'load' });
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

    await check('word lists (owner, docs/ENGINE.md §2.16)', async () => {
      const panel = page.locator('#panel');
      if (!(await panel.evaluate((d) => d.open))) await page.locator('#panel > summary').click();
      const s0 = await page.evaluate(() => window.khmerophonApp.settings());
      if (s0.englishWords !== 'first' || s0.preferred !== true) fail(`list defaults: ${s0.englishWords}, ${s0.preferred}`);
      const at = async (phrase) => {
        await page.locator('#clear').click();
        await sing.focus();
        await typeKeys(phrase);
        return waitTop5(phrase);
      };
      // preferred readings: the model's #1 is ម៉ាក់ដល់ហើយ, the list moves មកដល់ហើយ (2nd) to #1
      const p = await at('mk dol hz');
      if (p.best !== 'មកដល់ហើយ' || p.items[0] !== 'មកដល់ហើយ') fail(`preferred reading: #1 "${p.best}", list ${p.items.join(' / ')}`);
      if (!p.items.includes('ម៉ាក់ដល់ហើយ')) fail(`the model's #1 left the list: ${p.items.join(' / ')}`);
      // English words, Khmer #1 (default): the Khmer first, the word as typed right after it
      const a = await at('nh nv home');
      if (a.best !== 'ខ្ញុំនៅផ្ទះ' || a.items[1] !== 'ខ្ញុំនៅ home') fail(`English word, Khmer #1: ${a.items.join(' / ')}`);
      // Extra: the model's #1 stays, the Khmer right after it
      await page.locator('label[for="english-words-extra"]').click();
      await waitApplied('English words as an extra');
      const b = await at('nh nv home');
      if (b.best !== 'ខ្ញុំនៅ home' || b.items[1] !== 'ខ្ញុំនៅផ្ទះ') fail(`English word, extra: ${b.items.join(' / ')}`);
      // both lists off: the model's own list
      await page.locator('label[for="english-words-off"]').click();
      await page.locator('#preferred').uncheck();
      await waitApplied('no preferred readings');
      const c = await at('nh nv home');
      if (c.items.some((x) => x.includes('ផ្ទះ'))) fail(`English words off, still Khmer: ${c.items.join(' / ')}`);
      const d = await at('mk dol hz');
      if (d.best !== 'ម៉ាក់ដល់ហើយ') fail(`preferred readings off: #1 "${d.best}"`);
      await page.locator('#defaults').click();
      await waitApplied('(app defaults)');
      // leaves 'mk dol hz' typed: the next check starts with Clear, which an empty page disables
      return { preferred: p.items, first: a.items, extra: b.items, off: c.items };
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

    await check('keyboard tap', async () => {
      let st = await kbState(page);
      if (!st.shown || st.hidden) fail('touch device: the on-screen keyboard is not shown by default');
      if (st.inputMode !== 'none') fail(`inputmode "${st.inputMode}" while the on-screen keyboard is shown`);
      await clearText(page);
      for (const ch of 'nh tv psar') await tapKey(page, keyId(ch));
      const r = await waitTop5('nh tv psar');
      if (r.best !== KHMER) fail(`#1 after tapping keys: "${r.best}"`);
      st = await kbState(page);
      if (st.focus !== 'sing') fail(`focus went to ${st.focus}`);
      await tapKey(page, 'period'); // a mark inserts the #1, like the real "." key
      await page.waitForFunction((t) => document.getElementById('result').dataset.text === t, `${KHMER}.`, { timeout: 5000 })
        .catch(async () => fail(`after tapping ".": "${await resultText()}"`));
      await tapKey(page, 'backspace'); // empty field: deletes from the text
      if ((await resultText()) !== KHMER) fail(`after tapping backspace: "${await resultText()}"`);
      await tapKey(page, 't');
      await tapKey(page, 'v');
      await sing.evaluate((e) => e.setSelectionRange(1, 1));
      await tapKey(page, 'a'); // typed at the caret, caret after it
      const caret = await sing.evaluate((e) => ({ v: e.value, at: e.selectionStart }));
      if (caret.v !== 'tav' || caret.at !== 2) fail(`typing at the caret: "${caret.v}" caret ${caret.at}`);
      await tapKey(page, 'backspace'); // in the Latin: deletes before the caret
      if ((await sing.inputValue()) !== 'tv') fail(`backspace in the field: "${await sing.inputValue()}"`);
      await sing.evaluate((e) => e.setSelectionRange(2, 2));
      await tapKey(page, 'shift');
      st = await kbState(page);
      if (st.layer !== 'shift') fail(`Shift: layer ${st.layer}`);
      await tapKey(page, 'k');
      st = await kbState(page);
      if ((await sing.inputValue()) !== 'tvK' || st.layer !== 'base') fail(`Shift once: "${await sing.inputValue()}", layer ${st.layer}`);
      if (st.focus !== 'sing') fail(`focus went to ${st.focus}`);
      await clearText(page); // the text and the Latin in the field
      return { text: KHMER, caret };
    });

    await check('keyboard toggle', async () => {
      await page.locator('#kbd-toggle').tap();
      let st = await kbState(page);
      if (st.shown || !st.hidden || st.inputMode !== 'text' || st.stored !== 'hidden') fail(`hide: ${JSON.stringify(st)}`);
      await page.waitForTimeout(600); // a tap must not leave the mouse-hover tooltip behind
      if (await page.locator('#tooltip:not([hidden])').count()) fail('a tooltip stayed after a tap');
      await page.reload({ waitUntil: 'load' });
      await waitReady();
      st = await kbState(page);
      if (st.shown || !st.hidden) fail('hidden keyboard came back after a reload');
      await page.locator('#kbd-toggle').tap();
      st = await kbState(page);
      if (!st.shown || st.hidden || st.inputMode !== 'none' || st.stored !== 'shown') fail(`show: ${JSON.stringify(st)}`);
      return st;
    });

    await check('layouts', async () => {
      await clearText(page);
      let l = await layoutState(page);
      if (l.id !== 'sing-qwerty' || l.chip !== 'a→ក' || l.stored !== null || l.space !== 'Romanized Khmer') fail(`start: ${JSON.stringify(l)}`);
      // Romanized Khmer typed, then the globe: the Latin goes in as its #1 (like Enter), the field is empty again
      for (const ch of 'nh tv psar') await tapKey(page, keyId(ch));
      await waitBest('nh tv psar');
      await tapKey(page, 'layout');
      l = await layoutState(page);
      if (l.id !== 'khmer-nida' || l.keys !== l.id || l.chip !== 'ខ្មែរ' || l.label !== 'Khmer (NiDA)' || l.stored !== null || l.space !== 'ខ្មែរ') {
        fail(`globe -> ${JSON.stringify(l)}`);
      }
      await page.waitForFunction((t) => document.getElementById('result').dataset.text === t, KHMER, { timeout: 10_000 })
        .catch(async () => fail(`the switch did not put in the #1: "${await resultText()}"`));
      if ((await sing.inputValue()) !== '') fail('field not empty after the switch');
      // the phone rows on a 375 px phone (this test's screen is 390): 11 keys, at least 24 px wide and 44 px tall,
      // inside the screen; Khmer labels in Kantumruy Pro, 15 px or more
      await page.setViewportSize({ width: 375, height: 812 });
      await page.waitForTimeout(200);
      const geo = await page.evaluate(() => {
        const keys = [...document.querySelectorAll('#kbd .kb-page:not([hidden]) .kb-key')];
        const k = document.querySelector('#kbd .kb-key[data-key="k"]');
        const caps = [...document.querySelectorAll('#kbd .kb-page:not([hidden]) .kb-cap')].filter((c) => /[ក-៿]/.test(c.textContent));
        return {
          rows: [...document.querySelectorAll('#kbd .kb-page:not([hidden]) .kb-row')].map((r) => r.children.length).join(','),
          minHeight: Math.min(...keys.map((e) => e.getBoundingClientRect().height)), keyWidth: k.getBoundingClientRect().width,
          right: Math.max(...keys.map((e) => e.getBoundingClientRect().right)), viewport: innerWidth,
          pageWidth: document.documentElement.scrollWidth,
          minFont: Math.min(...caps.map((c) => parseFloat(getComputedStyle(c).fontSize))), font: getComputedStyle(k).fontFamily,
        };
      });
      await page.setViewportSize({ width: 390, height: 844 });
      if (geo.viewport !== 375 || geo.rows !== '11,11,10,8' || geo.minHeight < 44 || geo.keyWidth < 24 || geo.right > geo.viewport
        || geo.pageWidth > geo.viewport || geo.minFont < 15 || !geo.font.includes('Kantumruy Pro')) fail(`Khmer phone rows: ${JSON.stringify(geo)}`);
      // ខ្ញុំ = ខ ្ ញ ុ ំ: X, J, Shift J, U, Shift M; straight into the text, no model
      await clearText(page);
      for (const id of ['x', 'j', 'shift', 'j', 'u', 'shift', 'm']) await tapKey(page, id);
      if ((await resultText()) !== 'ខ្ញុំ') fail(`Khmer taps: "${await resultText()}"`);
      if ((await sing.inputValue()) !== '') fail('Khmer taps went into the field');
      const best = await page.locator('#best').textContent();
      if (hasKhmer(best)) fail(`a #1 in Khmer: "${best}"`);
      await tapKey(page, 'backspace'); // one code point (ំ), the way it was typed
      if ((await resultText()) !== 'ខ្ញុ') fail(`Khmer backspace: "${await resultText()}"`);
      await tapKey(page, 'shift');
      await tapKey(page, 'm');
      // the suggestion box says where Khmer suggestions are and offers the way back (no shortcut keys on a touch screen)
      let h = await toSingState(page);
      if (h.best !== NO_MODEL || !h.hint || h.button !== 'Switch to Romanized Khmer' || h.keys !== null) fail(`the hint in Khmer: ${JSON.stringify(h)}`);
      await shot('phone-khmer-light', '.input-block');
      await page.emulateMedia({ colorScheme: 'dark' });
      await shot('phone-khmer-dark', '.input-block');
      await page.emulateMedia({ colorScheme: 'light' });
      await page.setViewportSize({ width: 375, height: 812 });
      await shot('phone375-hint-khmer-light', '.suggestions');
      await page.emulateMedia({ colorScheme: 'dark' });
      await shot('phone375-hint-khmer-dark', '.suggestions');
      await page.emulateMedia({ colorScheme: 'light' });
      await page.setViewportSize({ width: 390, height: 844 });
      // English: straight into the text as well; its marks are only marks
      await tapKey(page, 'layout');
      l = await layoutState(page);
      if (l.id !== 'english-qwerty' || l.chip !== 'EN' || l.label !== 'English') fail(`globe -> ${JSON.stringify(l)}`);
      for (const id of ['space', 'shift', 'h', 'i', 'period']) await tapKey(page, id);
      if ((await resultText()) !== 'ខ្ញុំ Hi.') fail(`English taps: "${await resultText()}"`);
      h = await toSingState(page);
      if (h.best !== NO_MODEL || !h.hint || h.button !== 'Switch to Romanized Khmer') fail(`the hint in English: ${JSON.stringify(h)}`);
      await shot('phone-english-light', '.input-block');
      // one tap back to Romanized Khmer (the globe and the chip go round the layouts), the field keeps the focus
      await page.locator('#to-sing').tap();
      l = await layoutState(page);
      const back = { ...l, focus: await page.evaluate(() => document.activeElement?.id ?? null), button: await page.locator('#to-sing').count() };
      if (l.id !== 'sing-qwerty' || l.label !== 'Romanized Khmer' || l.stored !== null || back.focus !== 'sing' || back.button !== 0) {
        fail(`"Switch to Romanized Khmer": ${JSON.stringify(back)}`);
      }
      if ((await resultText()) !== 'ខ្ញុំ Hi.') fail(`the switch changed the text: "${await resultText()}"`);
      // a new visit opens in Romanized Khmer: also for a visitor whose earlier visit kept English (an earlier version
      // stored the layout in khmerophon.layout; it is removed at start), and Romanized Khmer has its suggestions
      await tapKey(page, 'layout');
      await tapKey(page, 'layout');
      if ((await layoutState(page)).id !== 'english-qwerty') fail('the globe twice did not reach English');
      await page.evaluate(() => localStorage.setItem('khmerophon.layout', 'english-qwerty'));
      await page.reload({ waitUntil: 'load' });
      await waitReady();
      l = await layoutState(page);
      if (l.id !== 'sing-qwerty' || l.chip !== 'a→ក' || l.label !== 'Romanized Khmer' || l.stored !== null) fail(`a stored English layout after a reload: ${JSON.stringify(l)}`);
      for (const ch of 'nh tv psar') await tapKey(page, keyId(ch));
      const r = await waitTop5('nh tv psar');
      if (r.best !== KHMER || r.items[0] !== KHMER || r.items.length < 2) fail(`after a reload, nh tv psar: ${JSON.stringify(r)}`);
      const stored = await page.evaluate(() => Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)])));
      if (Object.values(stored).some((v) => /Hi|ខ|nh tv/.test(v ?? ''))) fail(`typed text in storage: ${JSON.stringify(stored)}`);
      await clearText(page);
      return { geo, stored, afterReload: r };
    });

    await check('symbols + long press', async () => {
      await clearText(page);
      await tapKey(page, 'symbols');
      let st = await kbState(page);
      if (st.layer !== 'sym') fail(`?123: layer ${st.layer}`);
      await tapKey(page, 'd1');
      await tapKey(page, 'sym-2-1');
      if ((await sing.inputValue()) !== '1@') fail(`Sing symbols go into the field: "${await sing.inputValue()}"`);
      await tapKey(page, 'more');
      st = await kbState(page);
      const cap = await page.locator('#kbd .kb-key[data-key="d1"] .kb-cap').textContent();
      if (st.layer !== 'sym2' || cap !== '~') fail(`=\\<: layer ${st.layer}, first key "${cap}"`);
      await tapKey(page, 'sym-symbols');
      if ((await kbState(page)).layer !== 'base') fail('ABC did not go back to the letters');
      await clearText(page);
      // Khmer: digits ១…០ and Khmer punctuation on its own numbers page, into the text
      await tapKey(page, 'layout');
      await tapKey(page, 'symbols');
      for (const id of ['num-1', 'num-0', 'num-camnuc']) await tapKey(page, id);
      if ((await resultText()) !== '១០៖') fail(`Khmer symbols: "${await resultText()}"`);
      await tapKey(page, 'num-letters');
      // long press: ោ offers ឱ ឲ ឳ (NiDA's AltGr ឱ, and ឲ ឳ from the keys the phone rows leave out); slide to ឲ
      const lp = await longPress(page, 'o', 1, 'phone-longpress-light');
      if (lp.items.join(' ') !== 'ឱ ឲ ឳ' || lp.selected !== 'ឲ') fail(`long press ោ: ${JSON.stringify(lp)}`);
      if ((await resultText()) !== '១០៖ឲ') fail(`after the long press: "${await resultText()}"`);
      // past the row's right edge, above the keyboard: still a choice (the finger is held while its row is open)
      const kbox = await page.locator('#kbd .kb-key[data-key="o"]').boundingBox();
      await page.mouse.move(kbox.x + kbox.width / 2, kbox.y + kbox.height / 2);
      await page.mouse.down();
      await page.waitForSelector('#kbd .kb-popup', { timeout: 3000 });
      const pb = await page.locator('#kbd .kb-popup').boundingBox();
      const tray = await page.locator('#kbd').boundingBox();
      const past = { x: Math.min(pb.x + pb.width + 12, 389), y: pb.y + pb.height / 2 };
      await page.mouse.move(past.x, past.y, { steps: 5 });
      const edgeSel = await page.locator('#kbd .kb-popup .kb-alt[data-selected]').textContent().catch(() => null);
      await page.mouse.up();
      if (!(past.y < tray.y) || edgeSel !== 'ឳ' || (await resultText()) !== '១០៖ឲឳ') {
        fail(`past the row's edge: above the tray ${past.y < tray.y}, chosen ${edgeSel}, text "${await resultText()}"`);
      }
      // the globe's long press: every layout, the one in use chosen; slide to English
      const g = await longPress(page, 'layout', 2);
      if (g.items.join('|') !== 'Romanized Khmer|Khmer (NiDA)|English' || g.selected !== 'English') fail(`globe long press: ${JSON.stringify(g)}`);
      if ((await layoutState(page)).id !== 'english-qwerty') fail('the globe list did not switch');
      // English e: accents on a long press, shift gives the capitals
      const e = await longPress(page, 'e');
      if (e.items[0] !== 'è' || e.selected !== 'è' || !(await resultText()).endsWith('è')) fail(`long press e: ${JSON.stringify(e)}`);
      await tapKey(page, 'layout'); // English -> Romanized Khmer
      await clearText(page);
      return { khmer: lp, globe: g.items };
    });

    const khmerPhone = async () => {
      await clearText(page);
      await page.setViewportSize({ width: 375, height: 812 });
      await tapKey(page, 'layout'); // Romanized Khmer -> ខ្មែរ
      let st = await kbState(page);
      if ((await layoutState(page)).id !== 'khmer-nida' || st.variant !== '' || st.layer !== 'base') fail(`ខ្មែរ phone: ${JSON.stringify(st)}`);
      // a combining mark on a dotted circle; every key named by what it types (Unicode name), not by its picture
      const named = { i: await keyInfo(page, 'i'), k: await keyInfo(page, 'k'), quote: await keyInfo(page, 'quote'), level: await keyInfo(page, 'level') };
      if (named.i.cap !== '◌ិ' || named.i.name !== 'vowel sign i' || named.k.cap !== 'ក' || named.k.name !== 'letter ka'
        || named.quote.cap !== '◌់' || named.level.cap !== 'Alt' || named.level.name !== 'AltGr') fail(`caps and names: ${JSON.stringify(named)}`);
      await kbShots(page, 'phone375-khmer-base');
      await tapKey(page, 'shift');
      await kbShots(page, 'phone375-khmer-shift');
      await page.waitForTimeout(400);
      await tapKey(page, 'shift'); // off again (not a double tap)
      // the level key once: the AltGr level for one character
      await tapKey(page, 'level');
      st = await kbState(page);
      if (st.layer !== 'alt' || st.level !== 'once') fail(`level once: ${JSON.stringify(st)}`);
      const p = await keyInfo(page, 'p');
      if (p.cap !== 'ឯ' || p.name !== 'independent vowel qe') fail(`Alt p: ${JSON.stringify(p)}`);
      // owner 2026-12-03: the 13 common independent vowels first (the top row, then A S), in Unicode order; the rarer
      // AltGr characters in the keys left; the bottom letter row empty
      const altKeys = ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p', 'bracketleft', 'a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', 'semicolon', 'quote'];
      const altCaps = (await Promise.all(altKeys.map((id) => keyInfo(page, id)))).map((k) => k.cap).join('');
      const altBlank = (await Promise.all(['z', 'x', 'c', 'v', 'b', 'n', 'm'].map((id) => keyInfo(page, id)))).every((k) => k.blank);
      if (altCaps !== 'ឥឦឧឩឪឫឬឭឮឯឰឱឳឨឝឞៜ◌៝+-៖◌ៈ' || !altBlank) fail(`Alt level: ${altCaps}, bottom row blank ${altBlank}`);
      await kbShots(page, 'phone375-khmer-alt');
      await tapKey(page, 'p'); // ឯ, and the level lets go
      st = await kbState(page);
      if (st.layer !== 'base' || st.level !== 'off') fail(`after ឯ: ${JSON.stringify(st)}`);
      // a key with nothing on the level: blank, named "blank", types nothing, the level stays
      await tapKey(page, 'level');
      const z = await keyInfo(page, 'z');
      await page.locator('#kbd .kb-key[data-key="z"]').tap({ force: true }); // aria-disabled: a finger taps it anyway
      st = await kbState(page);
      if (!z.blank || z.name !== 'blank' || z.disabled !== 'true' || st.level !== 'once' || (await resultText()) !== 'ឯ') {
        fail(`blank Alt z: ${JSON.stringify(z)}, ${JSON.stringify(st)}, "${await resultText()}"`);
      }
      // Shift + the level: still the AltGr level (NiDA's fourth, the lunar dates, is left out: owner 2026-12-03)
      await tapKey(page, 'shift');
      st = await kbState(page);
      if (st.layer !== 'alt') fail(`Shift + level: ${JSON.stringify(st)}`);
      await tapKey(page, 'q'); // ឥ
      // twice quickly: locked, it stays after a character
      await tapKey(page, 'level');
      await tapKey(page, 'level');
      await tapKey(page, 'f'); // ឝ
      await tapKey(page, 'g'); // ឞ
      st = await kbState(page);
      if (st.layer !== 'alt' || st.level !== 'lock') fail(`level locked: ${JSON.stringify(st)}`);
      await tapKey(page, 'level');
      // Shift + Space = a space, as Space (no ZWSP, no NBSP on its long press: owner 2026-12-03, was K1)
      await tapKey(page, 'shift');
      const shiftSpace = { ...await keyInfo(page, 'space'), alts: await page.locator('#kbd .kb-page:not([hidden]) .kb-key[data-key="space"]').getAttribute('data-alts') };
      await tapKey(page, 'space');
      await tapKey(page, 'space');
      if (shiftSpace.cap !== 'ខ្មែរ' || shiftSpace.name !== 'Space' || shiftSpace.alts !== null || (await resultText()) !== 'ឯឥឝឞ  ') {
        fail(`levels typed ${JSON.stringify(await resultText())}, Shift space ${JSON.stringify(shiftSpace)}`);
      }
      // the Khmer pages (apart from the Latin layouts' pages): digits + punctuation; where ZWNJ and ZWJ were, two
      // blank keys (no label, type nothing: owner 2026-12-03); no lunar page (owner: rarely or never used)
      await tapKey(page, 'symbols');
      st = await kbState(page);
      if (st.layer !== 'num') fail(`១២៣: ${JSON.stringify(st)}`);
      const blanks = [await keyInfo(page, 'num-blank-1'), await keyInfo(page, 'num-blank-2')];
      for (const id of ['num-blank-1', 'num-blank-2']) await page.locator(`#kbd .kb-key[data-key="${id}"]`).tap({ force: true }); // aria-disabled
      if (blanks.some((b) => !b.blank || b.cap !== '' || b.name !== 'blank' || b.disabled !== 'true') || (await resultText()) !== 'ឯឥឝឞ  ') {
        fail(`blank keys: ${JSON.stringify(blanks)}, typed ${JSON.stringify(await resultText())}`);
      }
      for (const id of ['num-khan', 'num-phnaek-muan', 'num-koomuut']) await tapKey(page, id);
      const lunarDigit = await longPress(page, 'num-1', 1); // ១: its Latin digit and its lunar digit
      if (lunarDigit.items.join(' ') !== '1 ៱' || lunarDigit.selected !== '៱') fail(`long press ១: ${JSON.stringify(lunarDigit)}`);
      const khmerPages = await page.evaluate(() => [...document.querySelectorAll('#kbd .kb-page')].map((p) => p.dataset.page).join(','));
      if (khmerPages !== 'letters,numbers,latin') fail(`ខ្មែរ pages: ${khmerPages}`);
      await kbShots(page, 'phone375-khmer-numbers');
      // Latin symbols on a page of their own, two layers
      await tapKey(page, 'num-latin');
      await tapKey(page, 'sym-2-1'); // @
      await tapKey(page, 'sym-more');
      await tapKey(page, 'sym-1-8'); // ×
      await kbShots(page, 'phone375-khmer-latin');
      await tapKey(page, 'sym-letters');
      const text = await resultText();
      if (text !== 'ឯឥឝឞ  ។៙៚៱@×' || (await kbState(page)).layer !== 'base') fail(`pages typed ${JSON.stringify(text)}`);
      // the Latin layouts keep their own pages: no Khmer page there
      await tapKey(page, 'layout'); // -> English
      const latinPages = await page.evaluate(() => [...document.querySelectorAll('#kbd .kb-page')].map((p) => p.dataset.page).join(','));
      const latinFit = await capFit(page);
      await tapKey(page, 'layout'); // -> Romanized Khmer
      latinFit.push(...await capFit(page));
      if (latinPages !== 'letters,symbols' || (await layoutState(page)).id !== 'sing-qwerty' || latinFit.length) {
        fail(`English pages: ${latinPages}; labels: ${latinFit.join('; ')}`);
      }
      return { named, text: [...text].map((c) => c.codePointAt(0).toString(16)).join(' '), pages: khmerPages };
    };
    await check('ខ្មែរ levels + pages (phone)', async () => {
      try {
        return await khmerPhone();
      } finally { // a failure must not leave the next checks in ខ្មែរ or at 375 px
        await page.setViewportSize({ width: 390, height: 844 });
        for (let i = 0; i < 3 && (await layoutState(page)).id !== 'sing-qwerty'; i++) await page.locator('#kbd-layout').tap();
        if ((await kbState(page)).layer !== 'base') await page.reload({ waitUntil: 'load' }).then(waitReady);
        await clearText(page);
      }
    });

    await check('emoji panel', async () => {
      const emojiRequests = () => requests.filter((r) => !r.sw && /emoji-data/.test(r.url)).length;
      const before = emojiRequests();
      await clearText(page);
      for (const ch of 'nh tv psar') await tapKey(page, keyId(ch));
      await waitBest('nh tv psar');
      await tapKey(page, 'emoji');
      await page.waitForSelector('#kbd .emoji-key', { timeout: 10_000 });
      const after = emojiRequests();
      if (before !== 0 || after < 1) fail(`emoji data requests: ${before} before the panel opened, ${after} after`);
      const p = await page.evaluate(() => ({
        keys: document.querySelector('#kbd .kb-keys').hidden, cats: document.querySelectorAll('#kbd .emoji-cat').length,
        n: document.querySelectorAll('#kbd .emoji-key').length, font: getComputedStyle(document.querySelector('#kbd .emoji-key')).fontFamily,
        height: document.querySelector('#kbd .kb-media').getBoundingClientRect().height,
      }));
      if (!p.keys || p.cats !== 10 || p.n < 100) fail(`panel: ${JSON.stringify(p)}`);
      await page.locator('#kbd .emoji-key').first().tap(); // 😀 after Latin: the #1 goes in first, like a mark
      await page.waitForFunction((t) => document.getElementById('result').dataset.text === t, `${KHMER}😀`, { timeout: 10_000 })
        .catch(async () => fail(`emoji after Latin: "${await resultText()}"`));
      await page.locator('#kbd .emoji-cat[data-cat="flags"]').tap();
      await page.locator('#kbd .emoji-key[aria-label="flag: Cambodia"]').tap();
      if ((await resultText()) !== `${KHMER}😀🇰🇭`) fail(`flag: "${await resultText()}"`);
      await page.locator('#kbd .kb-media-backspace').tap(); // a flag is two code points: deleted whole
      if ((await resultText()) !== `${KHMER}😀`) fail(`backspace after a flag: "${await resultText()}"`);
      await page.locator('#kbd .emoji-key[aria-label="flag: Cambodia"]').tap();
      await page.locator('#kbd .kb-media-abc').tap();
      if (await page.locator('#kbd .kb-keys').isHidden()) fail('ABC did not bring the keys back');
      await tapKey(page, 'emoji'); // opens on the recents: newest first, this visit only
      const recent = await page.locator('#kbd .emoji-key').evaluateAll((b) => b.slice(0, 2).map((x) => x.textContent));
      const tab = await page.locator('#kbd .emoji-cat[aria-selected="true"]').getAttribute('data-cat');
      if (tab !== 'recent' || recent.join('') !== '🇰🇭😀') fail(`recents: tab ${tab}, ${recent.join(' ')}`);
      await shot('phone-emoji-light', '.input-block');
      await page.emulateMedia({ colorScheme: 'dark' });
      await shot('phone-emoji-dark', '.input-block');
      await page.emulateMedia({ colorScheme: 'light' });
      const stored = await page.evaluate(() => Object.keys(localStorage).filter((k) => /emoji|recent/i.test(k) || /😀|🇰🇭/.test(localStorage.getItem(k) ?? '')));
      if (stored.length) fail(`emoji stored: ${stored.join(', ')}`);
      await page.locator('#kbd .kb-media-abc').tap();
      await clearText(page);
      return { panel: p, requests: after, recent };
    });

    // a returning visitor from before the rename to Romanized Khmer (owner 2026-12-10): the layout id,
    // the storage keys and their values did not change, so the settings saved then still load (keyboard shown on a
    // mouse device, where the default is hidden; dark theme; the landing in Khmer), and the layout an even older
    // version kept (khmerophon.layout = sing-qwerty) is dropped as before; the page shows the new name
    await check('saved settings from before the rename', async () => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: 'light', serviceWorkers: 'block' });
      await watchContext(ctx);
      await ctx.addInitScript(() => {
        if (sessionStorage.getItem('e2e.seeded')) return;
        sessionStorage.setItem('e2e.seeded', '1');
        localStorage.setItem('khmerophon.keyboard', 'shown');
        localStorage.setItem('khmerophon.layout', 'sing-qwerty');
        localStorage.setItem('khmerophon.theme', 'dark');
        localStorage.setItem('khmerophon.lang', 'km');
      });
      const p = await ctx.newPage();
      watch(p, 'playground (settings saved before the rename)');
      await p.goto(appUrl, { waitUntil: 'load' });
      await p.waitForFunction(() => document.body.dataset.model === 'ready', null, { timeout: 60_000 });
      const st = await kbState(p);
      const l = await layoutState(p);
      const theme = await p.evaluate(() => document.documentElement.dataset.theme);
      if (!st.shown || st.hidden || st.stored !== 'shown') fail(`the saved keyboard choice: ${JSON.stringify(st)}`);
      if (l.id !== 'sing-qwerty' || l.chip !== 'a→ក' || l.label !== 'Romanized Khmer' || l.space !== 'Romanized Khmer' || l.stored !== null) {
        fail(`the layout with old saved values: ${JSON.stringify(l)}`);
      }
      if (theme !== 'dark') fail(`the saved theme: ${theme}`);
      // the chip's ក is Khmer: its own lang="km", the Khmer font, never under 15px (docs/DESIGN.md §1)
      const chipKm = await p.evaluate(() => {
        const s = document.querySelector('#kbd-layout span:lang(km)');
        return s ? { text: s.textContent, px: parseFloat(getComputedStyle(s).fontSize), font: getComputedStyle(s).fontFamily } : null;
      });
      if (!chipKm || chipKm.text !== 'ក' || chipKm.px < 15 || !/Kantumruy/.test(chipKm.font)) fail(`the chip's Khmer letter: ${JSON.stringify(chipKm)}`);
      await p.goto(siteUrl, { waitUntil: 'load' });
      const home = await p.evaluate(() => ({
        lang: document.documentElement.dataset.lang ?? null,
        card: [...document.querySelectorAll('#keyboards .is-smart .h-h3 span')].filter((e) => e.getClientRects().length > 0).map((e) => e.textContent),
      }));
      if (home.lang !== 'km' || home.card.join('|') !== 'ខ្មែរជាអក្សរឡាតាំង') fail(`the landing with the saved language: ${JSON.stringify(home)}`);
      const kept = await p.evaluate(() => Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)])));
      await ctx.close();
      return { keyboard: st.stored, layout: l.id, chip: l.chip, chipKm, theme, lang: home.lang, stored: kept };
    });

    // desktop: a mouse, a physical keyboard; Windows keys first, then a Mac
    const desk = await browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: 'light', serviceWorkers: 'block' });
    await watchContext(desk);
    const pc = await desk.newPage();
    watch(pc, 'index.html (desktop, Windows keys)');
    await pc.addInitScript(asPlatform, 'pc');
    const pcSing = pc.locator('#sing');
    const helpText = (p) => p.locator('#help-body').innerText();

    await check('desktop keys', async () => {
      await pc.goto(appUrl, { waitUntil: 'load' });
      await pc.waitForFunction(() => document.body.dataset.model === 'ready', null, { timeout: 60_000 });
      let st = await kbState(pc);
      if (st.shown || !st.hidden) fail('mouse device: the on-screen keyboard is shown by default');
      await pcSing.focus();
      await pc.keyboard.press('Control+KeyK');
      st = await kbState(pc);
      if (!st.shown || st.stored !== 'shown' || st.focus !== 'sing') fail(`Ctrl+K: ${JSON.stringify(st)}`);
      await pc.keyboard.down('a');
      st = await kbState(pc);
      if (!st.lit.includes('a')) fail(`held "a" lights ${JSON.stringify(st.lit)}`);
      await pc.keyboard.up('a');
      await pc.waitForFunction(() => !document.querySelector('#kbd .kb-key[data-pressed]'), null, { timeout: 2000 })
        .catch(() => fail('"a" still lit after keyup'));
      await pc.keyboard.down('Shift');
      await pc.keyboard.down('B');
      st = await kbState(pc);
      const cap = await pc.locator('#kbd .kb-key[data-key="b"] .kb-cap').textContent();
      if (st.layer !== 'shift' || !st.lit.includes('shift') || !st.lit.includes('b') || cap !== 'B') fail(`Shift+B: ${JSON.stringify(st)}, cap "${cap}"`);
      await pc.keyboard.up('B');
      await pc.keyboard.up('Shift');
      st = await kbState(pc);
      if (st.layer !== 'base') fail(`layer after Shift up: ${st.layer}`);
      if ((await pcSing.inputValue()) !== 'aB') fail(`typed "${await pcSing.inputValue()}"`);
      await pcSing.press('Backspace');
      await pcSing.press('Backspace');
      await pc.evaluate(() => document.activeElement?.blur());
      await pc.waitForTimeout(300);
      out.screenshots.push(relative(web, join(args.shots, 'desktop-keyboard-light.png')));
      await pc.screenshot({ path: join(args.shots, 'desktop-keyboard-light.png') });
      await pc.emulateMedia({ colorScheme: 'dark' });
      await pc.waitForTimeout(300);
      out.screenshots.push(relative(web, join(args.shots, 'desktop-keyboard-dark.png')));
      await pc.screenshot({ path: join(args.shots, 'desktop-keyboard-dark.png') });
      await pc.emulateMedia({ colorScheme: 'light' });
      return { default: 'hidden', ctrlK: 'shown' };
    });

    await check('help (Windows)', async () => {
      const hint = await pc.locator('#sing-hint').innerText();
      if (!/Alt\s*\+\s*←/.test(hint) || !/Alt\s*\+\s*→/.test(hint) || !hint.includes('Enter')) fail(`hint: ${hint}`);
      if ((await pc.locator('#kbd-toggle').getAttribute('aria-keyshortcuts')) !== 'Control+K') fail('aria-keyshortcuts');
      await pc.locator('#kbd-toggle').focus(); // out of the field, on a control
      await pc.keyboard.press('?');
      if (!(await pc.locator('#help').evaluate((d) => d.open))) fail('"?" outside the field did not open the help');
      const t = await helpText(pc);
      for (const w of ['Ctrl', 'Alt', 'Enter', 'Backspace']) if (!t.includes(w)) fail(`help has no "${w}"`);
      if (/[⌘⌥]/.test(t)) fail('Mac symbols on Windows');
      await pc.keyboard.press('Escape');
      if (await pc.locator('#help').evaluate((d) => d.open)) fail('Esc did not close the help');
      if ((await pc.evaluate(() => document.activeElement?.id)) !== 'kbd-toggle') fail('focus not given back');
      await pcSing.focus();
      await pcSing.press('?'); // in the field "?" is a mark, not the help
      if (await pc.locator('#help').evaluate((d) => d.open)) fail('"?" in the field opened the help');
      if ((await pc.locator('#result').evaluate((e) => e.dataset.text)) !== '?') fail('"?" in the empty field is not a mark');
      await pc.keyboard.press('Control+Slash');
      if (!(await pc.locator('#help').evaluate((d) => d.open))) fail('Ctrl+/ did not open the help');
      // "[" behind the open help: the rail stays as it is
      const railBefore = await pc.evaluate(() => document.documentElement.dataset.rail ?? 'expanded');
      await pc.keyboard.press('BracketLeft');
      const railAfter = await pc.evaluate(() => document.documentElement.dataset.rail ?? 'expanded');
      if (railAfter !== railBefore) fail('"[" collapsed the rail behind the help');
      await pc.keyboard.press('Escape');
      await pc.waitForTimeout(100); // the dialog's close event comes a task later
      if ((await pc.evaluate(() => document.activeElement?.id)) !== 'sing') fail('focus not back in the field');
      await clearText(pc);
      // shortcuts follow the character the layout gives, not the US key position: Ctrl+"-" on a German keyboard (the
      // US slash key) stays zoom out; Dvorak's K (US V key) is K, its T (US K key) is not; a Khmer layout gives no
      // Latin letter there, so the physical K key works
      const layouts = await pc.evaluate(() => {
        const field = document.getElementById('sing');
        const send = (init) => !field.dispatchEvent(
          new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ctrlKey: true, ...init }));
        const shown = () => document.getElementById('kbd-toggle').getAttribute('aria-pressed') === 'true';
        const help = () => document.getElementById('help').open;
        const r = {};
        r.germanMinus = { prevented: send({ key: '-', code: 'Slash' }), help: help() };
        r.germanSlash = { prevented: send({ key: '/', code: 'Digit7', shiftKey: true }), help: help() };
        document.getElementById('help').close();
        let before = shown();
        r.dvorakT = { prevented: send({ key: 't', code: 'KeyK' }), toggled: shown() !== before };
        before = shown();
        r.dvorakK = { prevented: send({ key: 'k', code: 'KeyV' }), toggled: shown() !== before };
        before = shown();
        r.khmerK = { prevented: send({ key: 'ក', code: 'KeyK' }), toggled: shown() !== before };
        return r;
      });
      await pc.waitForTimeout(100);
      if (layouts.germanMinus.prevented || layouts.germanMinus.help) {
        fail(`German Ctrl+"-" taken: ${JSON.stringify(layouts.germanMinus)}`);
      }
      if (!layouts.germanSlash.help) fail('German Ctrl+Shift+7 ("/") did not open the help');
      if (layouts.dvorakT.prevented || layouts.dvorakT.toggled) fail('Dvorak Ctrl+T (US K key) toggled the keyboard');
      if (!layouts.dvorakK.toggled || !layouts.khmerK.toggled) {
        fail(`Ctrl+K by character / Khmer fallback: ${JSON.stringify(layouts)}`);
      }
      await pcSing.focus();
      return { hint, layouts };
    });

    await check('layout keys (Windows)', async () => {
      await pcSing.focus();
      await clearText(pc);
      await pcSing.focus();
      await pc.keyboard.press('Control+Shift+Space');
      let l = await layoutState(pc);
      if (l.id !== 'khmer-nida' || l.stored !== null || l.chip !== 'ខ្មែរ') fail(`Ctrl+Shift+Space: ${JSON.stringify(l)}`);
      const pcHint = await toSingState(pc);
      if (pcHint.best !== NO_MODEL || pcHint.button !== 'Switch to Romanized Khmer' || pcHint.keys !== 'or Ctrl+Shift+Space twice') {
        fail(`the hint in Khmer (Windows): ${JSON.stringify(pcHint)}`);
      }
      await pcSing.press('k'); // US keys, NiDA out: K ក, Shift+J ញ, A ា
      await pcSing.press('Shift+KeyJ');
      await pcSing.press('a');
      await pc.keyboard.press('Control+Alt+KeyE'); // AltGr (Windows sends Ctrl + Alt): the third level, ឯ
      await pc.keyboard.insertText('ក'); // a system Khmer layout typed it itself: straight into the text
      await pc.keyboard.down('x');
      const st = await kbState(pc);
      await pc.keyboard.up('x');
      const text = await pc.locator('#result').evaluate((e) => e.dataset.text);
      if (text !== 'កញាឯកខ' || (await pcSing.inputValue()) !== '') fail(`physical Khmer: "${text}", field "${await pcSing.inputValue()}"`);
      if (!st.lit.includes('x')) fail(`held X lights ${JSON.stringify(st.lit)}`);
      await pcSing.press('Backspace');
      if ((await pc.locator('#result').evaluate((e) => e.dataset.text)) !== 'កញាឯក') fail('Backspace in Khmer');
      await pc.locator('#kbd-layout').hover();
      await pc.waitForTimeout(700);
      const tip = await pc.locator('#tooltip').textContent().catch(() => '');
      if (!tip.includes('Khmer (NiDA)') || !tip.includes('Ctrl+Shift+Space')) fail(`chip tooltip: "${tip}"`);
      await pc.locator('#help-open').click();
      const t = await helpText(pc);
      // innerText has each cap's screen-reader name too ("Ctrl Control + Shift + Space")
      if (!/Ctrl\s*(?:Control\s*)?\+\s*Shift\s*\+\s*Space/.test(t) || !t.includes('AltGr') || !t.includes('Next layout')
        || !t.includes('Type nothing in Romanized Khmer')) {
        fail(`the help does not list the layout keys: ${t.slice(t.indexOf('keyboard'), t.indexOf('Show these'))}`);
      }
      await pc.keyboard.press('Escape');
      await pcSing.focus();
      await pc.keyboard.press('Control+Shift+Space');
      await pc.keyboard.press('Control+Shift+Space');
      l = await layoutState(pc);
      if (l.id !== 'sing-qwerty' || l.stored !== null) fail(`back to Romanized Khmer: ${JSON.stringify(l)}`);
      await pcSing.press('a'); // Latin again, into the field
      if ((await pcSing.inputValue()) !== 'a') fail(`Sing after Khmer: "${await pcSing.inputValue()}"`);
      await pcSing.press('Backspace');
      // Alt+→ → → ← chooses suggestion 3, a mark inserts it (then the mark); the page stays (not Back / Forward)
      await clearText(pc);
      await pcSing.focus();
      await pcSing.pressSequentially('nh tv psar', { delay: 70 });
      await pc.waitForFunction((x) => document.getElementById('top5')?.dataset.for === x, 'nh tv psar', { timeout: 20_000 });
      const items = await pc.locator('#top5 .chip:not(.keep) .txt').allTextContents();
      const url = pc.url();
      for (let i = 0; i < 3; i++) await pc.keyboard.press('Alt+ArrowRight'); // #2, #3, #4
      await pc.keyboard.press('Alt+ArrowLeft'); // back to #3
      await pcSing.press('.');
      const picked = await pc.locator('#result').evaluate((e) => e.dataset.text);
      if (items.length < 3 || picked !== `${items[2]}.` || pc.url() !== url) fail(`Alt+→ ×3, ←, ".": "${picked}" (items ${items.join(' ')}), url ${pc.url()}`);
      // a choice is used up: the same Latin again has no ring and Enter inserts the #1; AltGr (Ctrl + Alt) + → is not taken
      const topFor = (x) => pc.waitForFunction((t) => document.getElementById('top5')?.dataset.for === t, x, { timeout: 20_000 });
      await clearText(pc);
      await pcSing.focus();
      await pcSing.pressSequentially('nh tv psar', { delay: 70 });
      await topFor('nh tv psar');
      const ringBefore = await pc.locator('#top5 .chip[data-chosen]').count();
      const altGrTaken = await pcSing.evaluate((e) => !e.dispatchEvent(new KeyboardEvent('keydown',
        { key: 'ArrowRight', code: 'ArrowRight', ctrlKey: true, altKey: true, bubbles: true, cancelable: true })));
      const ringAltGr = await pc.locator('#top5 .chip[data-chosen]').count();
      await pcSing.press('Enter');
      const again = await pc.locator('#result').evaluate((e) => e.dataset.text);
      if (ringBefore || altGrTaken || ringAltGr || again !== items[0]) {
        fail(`after a used choice: ring ${ringBefore}, AltGr+→ taken ${altGrTaken} (ring ${ringAltGr}), Enter gave "${again}"`);
      }
      // a typo and Backspace, then Alt+→ and a mark: a word goes in first, then the mark (never the mark alone)
      await clearText(pc);
      await pcSing.focus();
      await pcSing.pressSequentially('nh tv psar', { delay: 70 });
      await topFor('nh tv psar');
      await pcSing.press('x');
      await pcSing.press('Backspace');
      await pc.keyboard.press('Alt+ArrowRight');
      await pcSing.press('.');
      await pc.waitForFunction(() => document.getElementById('sing').value === '' && (document.getElementById('result').dataset.text ?? '').endsWith('.'),
        null, { timeout: 10_000 }).catch(() => {});
      const typo = await pc.locator('#result').evaluate((e) => e.dataset.text);
      if (!/^[ក-៿]+\.$/.test(typo)) fail(`typo, Backspace, Alt+→, ".": "${typo}"`);
      // owner decision K7: Alt+1…5 type nothing in Romanized Khmer; AltGr (Ctrl + Alt) + 1 is a system layout's, left alone
      await pcSing.focus();
      const altDigit = (init) => pcSing.evaluate((e, i) => !e.dispatchEvent(new KeyboardEvent('keydown',
        { ...i, code: 'Digit1', key: '1', bubbles: true, cancelable: true })), init);
      const k7 = { alt: await altDigit({ altKey: true }), altGr: await altDigit({ altKey: true, ctrlKey: true }) };
      if (!k7.alt || k7.altGr) fail(`Alt+1 / AltGr+1 in Romanized Khmer: ${JSON.stringify(k7)}`);
      await clearText(pc);
      return { text, tip, picked, typo };
    });

    await check('ខ្មែរ wide grid (Windows)', async () => {
      await clearText(pc);
      await pcSing.focus();
      await pc.keyboard.press('Control+Shift+Space');
      let st = await kbState(pc);
      const geo = await pc.evaluate(() => ({
        rows: [...document.querySelectorAll('#kbd .kb-page:not([hidden]) .kb-row')].map((r) => r.children.length).join(','),
        key: document.querySelector('#kbd .kb-key[data-key="k"]').getBoundingClientRect().width,
        right: document.getElementById('kbd').getBoundingClientRect().right, viewport: innerWidth,
      }));
      if ((await layoutState(pc)).id !== 'khmer-nida' || st.variant !== 'wide' || geo.rows !== '14,14,13,12,5' || geo.key < 36 || geo.right > geo.viewport) {
        fail(`wide grid: ${JSON.stringify(st)}, ${JSON.stringify(geo)}`);
      }
      await kbShots(pc, 'desktop-khmer-wide-base');
      // physical keys, every level: Shift + AltGr, AltGr (Ctrl + Alt), Right Alt alone (a US layout's), Shift + Space
      await pcSing.press('Control+Alt+Shift+KeyQ'); // nothing: the lunar dates are left out (owner 2026-12-03)
      await pcSing.press('Control+Alt+Backquote'); // nothing (was ZWJ)
      await pcSing.press('Control+Alt+Digit1'); // nothing (was ZWNJ)
      await pcSing.press('Control+Alt+Minus'); // ×
      await pcSing.press('Control+Alt+KeyA'); // +
      await pcSing.press('Control+Alt+KeyY'); // ឥ (owner 2026-12-03: the vowels fill AltGr's empty keys)
      await pcSing.press('Control+Alt+KeyD'); // nothing on that level
      await pcSing.press('Shift+Space'); // a space (was ZWSP)
      await pc.keyboard.down('AltRight');
      await pcSing.press('KeyE'); // ឯ
      await pc.keyboard.up('AltRight');
      // AltGr held shows the alt layer, with Shift too (no fourth level on screen)
      await pc.keyboard.down('Control');
      await pc.keyboard.down('Alt');
      const held = { alt: (await kbState(pc)).layer };
      await pc.keyboard.down('Shift');
      held.altShift = (await kbState(pc)).layer;
      await pc.keyboard.up('Shift');
      await pc.keyboard.up('Alt');
      await pc.keyboard.up('Control');
      held.after = (await kbState(pc)).layer;
      let text = await pc.locator('#result').evaluate((e) => e.dataset.text);
      if (text !== '×+ឥ ឯ' || held.alt !== 'alt' || held.altShift !== 'alt' || held.after !== 'base' || (await pcSing.inputValue()) !== '') {
        fail(`physical levels: ${JSON.stringify(text)}, held ${JSON.stringify(held)}, field "${await pcSing.inputValue()}"`);
      }
      // on-screen: the right-hand level key, then Shift; the pages
      const click = (id) => pc.locator(`#kbd .kb-page:not([hidden]) .kb-key[data-key="${id}"]`).click();
      await click('level-right');
      await kbShots(pc, 'desktop-khmer-wide-alt');
      await click('equal'); // ៎
      await click('level');
      await click('shift');
      st = await kbState(pc);
      if (st.layer !== 'alt') fail(`level + Shift on screen: ${JSON.stringify(st)}`);
      await click('digit5'); // € (the AltGr level: no fourth one)
      await click('symbols');
      await click('num-phnaek-muan'); // ៙
      await kbShots(pc, 'desktop-khmer-wide-numbers');
      await click('num-letters');
      // narrower: the phone rows, the state kept (level on); wide again
      await click('level');
      await pc.setViewportSize({ width: 560, height: 900 });
      await pc.waitForFunction(() => document.getElementById('kbd').dataset.variant === undefined, null, { timeout: 3000 }).catch(() => {});
      const narrow = await kbState(pc);
      await pc.waitForTimeout(400); // not a double tap (that locks)
      await click('level'); // off
      await pc.setViewportSize({ width: 1280, height: 900 });
      await pc.waitForFunction(() => document.getElementById('kbd').dataset.variant === 'wide', null, { timeout: 3000 }).catch(() => {});
      const wideAgain = await kbState(pc);
      text = await pc.locator('#result').evaluate((e) => e.dataset.text);
      if (narrow.variant !== '' || narrow.layer !== 'alt' || narrow.level !== 'once' || wideAgain.variant !== 'wide' || wideAgain.layer !== 'base'
        || text !== '×+ឥ ឯ៎€៙') {
        fail(`variants: narrow ${JSON.stringify(narrow)}, wide ${JSON.stringify(wideAgain)}, text ${JSON.stringify(text)}`);
      }
      await pcSing.focus();
      await pc.keyboard.press('Control+Shift+Space');
      await pc.keyboard.press('Control+Shift+Space');
      if ((await layoutState(pc)).id !== 'sing-qwerty') fail('back to Romanized Khmer');
      await clearText(pc);
      return { text: [...text].map((c) => c.codePointAt(0).toString(16)).join(' '), held, geo };
    });

    await check('help (Mac)', async () => {
      const mac = await desk.newPage();
      watch(mac, 'index.html (desktop, Mac keys)');
      await mac.addInitScript(asPlatform, 'mac');
      await mac.goto(appUrl, { waitUntil: 'load' });
      await mac.waitForFunction(() => document.body.dataset.model === 'ready', null, { timeout: 60_000 });
      const ms = mac.locator('#sing');
      const hint = await mac.locator('#sing-hint').innerText();
      if (!hint.includes('⌥') || !hint.includes('Return')) fail(`hint: ${hint}`);
      if ((await mac.locator('#kbd-toggle').getAttribute('aria-keyshortcuts')) !== 'Meta+K') fail('aria-keyshortcuts');
      await mac.locator('#help-open').click();
      let t = await helpText(mac);
      for (const w of ['⌘', '⌥', 'Return', 'Delete']) if (!t.includes(w)) fail(`Mac help has no "${w}"`);
      if (!(await mac.locator('#help-platform-mac').isChecked())) fail('Mac not chosen');
      await mac.waitForTimeout(300);
      out.screenshots.push(relative(web, join(args.shots, 'desktop-help-mac.png')));
      await mac.screenshot({ path: join(args.shots, 'desktop-help-mac.png') });
      await mac.locator('label[for="help-platform-pc"]').click(); // look at the other keyboard: a view only
      t = await helpText(mac);
      if (!t.includes('Ctrl') || /[⌘⌥]/.test(t)) fail('switch to Windows keys');
      await mac.keyboard.press('Escape');
      await ms.focus(); // straight back to typing: the dialog's late close event must not take the focus back
      const before = (await kbState(mac)).shown; // kept from the Windows page: same browser storage
      await mac.keyboard.press('Meta+KeyK'); // still ⌘K after viewing the Windows list
      if ((await kbState(mac)).shown === before) fail('⌘K did not toggle the keyboard after viewing the Windows keys');
      if (!(await mac.locator('#sing-hint').innerText()).includes('⌥')) fail('hint changed after viewing the Windows keys');
      if (await mac.evaluate(() => Object.keys(localStorage).some((k) => k !== 'khmerophon.keyboard' && k.startsWith('khmerophon.k')))) {
        fail('the platform view was stored');
      }
      await mac.locator('#help-open').click();
      if (!(await mac.locator('#help-platform-mac').isChecked())) fail('the help did not reopen on Mac keys');
      await mac.keyboard.press('Escape');
      await ms.focus();
      await ms.pressSequentially('nh tv psar', { delay: 70 });
      await mac.waitForFunction((x) => document.getElementById('top5')?.dataset.for === x, 'nh tv psar', { timeout: 20_000 });
      // Option+→ chooses the next suggestion (an accent ring on it), Enter inserts the chosen one
      const items = await mac.locator('#top5 .chip:not(.keep) .txt').allTextContents();
      await mac.keyboard.press('Alt+ArrowRight');
      const chosen = await mac.locator('#top5 .chip[data-chosen] .txt').textContent().catch(() => null);
      const ring = await mac.locator('#top5 .chip[data-chosen]').evaluate((b) => getComputedStyle(b).outlineStyle).catch(() => null);
      if (items.length < 2 || chosen !== items[1] || ring !== 'solid') fail(`Option+→: chosen "${chosen}" (items ${items.join(' ')}), ring ${ring}`);
      await mac.keyboard.press('Enter');
      const text = await mac.locator('#result').evaluate((e) => e.dataset.text);
      if (text !== items[1]) fail(`Enter after Option+→: "${text}", want "${items[1]}"`);
      // no suggestions on screen: Option+← is not taken (the system moves word by word)
      const free = await ms.evaluate((e) => e.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', code: 'ArrowLeft', altKey: true, bubbles: true, cancelable: true })));
      if (!free) fail('Option+← taken with no suggestions on screen');
      await mac.close();
      return { hint, chosen: text };
    });
    await check('layout keys (Mac)', async () => {
      const mac = await desk.newPage();
      watch(mac, 'index.html (desktop, Mac keys, layouts)');
      await mac.addInitScript(asPlatform, 'mac');
      await mac.goto(appUrl, { waitUntil: 'load' });
      await mac.waitForFunction(() => document.body.dataset.model === 'ready', null, { timeout: 60_000 });
      const ms = mac.locator('#sing');
      await ms.focus();
      // owner decision K7: in Romanized Khmer Option+1…5 type nothing (a Mac gives ¡ ™ £ ¢ ∞ there), with Shift too
      const optionDigit = (key, code, shiftKey = false) => ms.evaluate((e, init) => !e.dispatchEvent(new KeyboardEvent('keydown',
        { ...init, altKey: true, bubbles: true, cancelable: true })), { key, code, shiftKey });
      await ms.pressSequentially('nh', { delay: 50 });
      const singTaken = [await optionDigit('¡', 'Digit1'), await optionDigit('£', 'Digit3'), await optionDigit('ﬁ', 'Digit5', true)];
      // a real Option+1 carrying its character, as a Mac sends it (Playwright's own press sends no text with Alt)
      const cdp = await mac.context().newCDPSession(mac);
      for (const type of ['keyDown', 'keyUp']) {
        await cdp.send('Input.dispatchKeyEvent', { type, modifiers: 1, key: '¡', code: 'Digit1', windowsVirtualKeyCode: 49,
          ...(type === 'keyDown' ? { text: '¡', unmodifiedText: '1' } : {}) });
      }
      await cdp.detach();
      const singAfter = { field: await ms.inputValue(), text: await mac.locator('#result').evaluate((e) => e.dataset.text) };
      if (singTaken.includes(false) || singAfter.field !== 'nh' || singAfter.text !== '') {
        fail(`Option+digits in Romanized Khmer: taken ${singTaken.join(',')}, ${JSON.stringify(singAfter)}`);
      }
      await ms.press('Backspace');
      await ms.press('Backspace');
      await mac.keyboard.press('Meta+Shift+Space');
      const l = await layoutState(mac);
      if (l.id !== 'khmer-nida') fail(`⌘⇧Space: ${JSON.stringify(l)}`);
      const hints = { khmer: await toSingState(mac) };
      if (hints.khmer.best !== NO_MODEL || hints.khmer.button !== 'Switch to Romanized Khmer' || hints.khmer.keys !== 'or ⌘⇧Space twice') {
        fail(`the hint in Khmer (Mac): ${JSON.stringify(hints.khmer)}`);
      }
      for (const scheme of ['light', 'dark']) { // the suggestion box and the status bar at desktop size
        await mac.emulateMedia({ colorScheme: scheme });
        await mac.waitForTimeout(300);
        out.screenshots.push(relative(web, join(args.shots, `desktop-hint-khmer-${scheme}.png`)));
        await mac.screenshot({ path: join(args.shots, `desktop-hint-khmer-${scheme}.png`) });
      }
      await mac.emulateMedia({ colorScheme: 'light' });
      if ((await mac.locator('#kbd-layout').getAttribute('aria-keyshortcuts')) !== 'Meta+Shift+Space') fail('chip aria-keyshortcuts');
      await mac.keyboard.press('Alt+KeyO'); // Option: the third level, ឱ
      await mac.keyboard.press('Alt+KeyD'); // no third level on D: nothing typed (not the Mac's "∂")
      await mac.keyboard.press('Alt+KeyY'); // ឥ (owner 2026-12-03)
      await mac.keyboard.press('Alt+KeyA'); // + (as Google's NiDA)
      await mac.keyboard.press('Alt+Digit1'); // the digits' third level too: nothing (was ZWNJ), @
      await mac.keyboard.press('Alt+Digit2');
      const text = await mac.locator('#result').evaluate((e) => e.dataset.text);
      if (text !== 'ឱឥ+@' || (await ms.inputValue()) !== '') fail(`Option+O, D, Y, A, 1, 2: ${JSON.stringify(text)}, field "${await ms.inputValue()}"`);
      await mac.keyboard.press('Meta+Shift+Space');
      if ((await layoutState(mac)).id !== 'english-qwerty') fail('⌘⇧Space did not go on to English');
      hints.english = await toSingState(mac);
      if (hints.english.best !== NO_MODEL || hints.english.keys !== 'or ⌘⇧Space') fail(`the hint in English (Mac): ${JSON.stringify(hints.english)}`);
      // English: Option+3 is the Mac's £, English text: left to the system (not taken)
      if (await optionDigit('£', 'Digit3')) fail('Option+3 taken in English');
      await mac.keyboard.press('Meta+Shift+Space');
      if ((await layoutState(mac)).id !== 'sing-qwerty') fail('⌘⇧Space twice more did not come back to Romanized Khmer');
      await mac.close();
      return { text, singTaken, hints };
    });
    await desk.close();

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
      await shot('phone-panel-light', '#panel');
      return { quick, top5, chartBars: { quick: bars, top5: bars5 }, text: await resultText() };
    });

    await check('panel resize', () => panelResize({ page, context, siteUrl: appUrl, watch, shot, fail }));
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
      watch(p2, 'index.html (head script)');
      await p2.addInitScript(() => {
        new MutationObserver((_, obs) => {
          if (!document.body) return;
          window.__beforeModules = { ...document.documentElement.dataset };
          obs.disconnect();
        }).observe(document, { childList: true, subtree: true });
      });
      await p2.goto(appUrl, { waitUntil: 'load' }); // playground/index.html, the playground view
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

    await check('views: one page, one model', async () => {
      await page.evaluate(() => { window.__samePage = true; });
      const link = (name) => page.getByRole('link', { name, exact: true }).first();
      await page.evaluate(() => document.querySelector('.skip-link').click()); // a hash that is not a view (#main)
      if (await page.evaluate(() => document.body.dataset.view) !== 'playground') fail('the skip link changed the view');
      // a long press held on the keyboard while the view changes is let go: nothing goes into the hidden playground
      const held = page.locator('#kbd .kb-key[data-key="period"]');
      await held.scrollIntoViewIfNeeded();
      const textBefore = await resultText();
      const fieldBefore = await sing.inputValue();
      // the field must not have the focus: leaving it lets every key go by itself, which would hide what is tested here
      await page.evaluate(() => { if (document.activeElement?.id === 'sing') document.getElementById('main')?.focus(); });
      if ((await page.evaluate(() => document.activeElement?.id)) === 'sing') fail('the field kept the focus');
      const hb = await held.boundingBox();
      await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
      await page.mouse.down();
      try {
        await page.waitForSelector('#kbd .kb-popup', { timeout: 3000 }).catch(() => fail('no long-press row on "."'));
        await page.evaluate(() => document.querySelector('a[href="#licences"]').click()); // the view changes, the button is still down
        await page.waitForFunction(() => document.body.dataset.view === 'licences', null, { timeout: 10_000 });
      } finally {
        await page.mouse.up();
      }
      await page.goBack();
      await page.waitForFunction(() => document.body.dataset.view === 'playground', null, { timeout: 10_000 });
      const heldAfter = { text: await resultText(), field: await sing.inputValue(), popup: await page.locator('#kbd .kb-popup').count() };
      if (heldAfter.text !== textBefore || heldAfter.field !== fieldBefore || heldAfter.popup) {
        fail(`a key held across a view change typed: ${JSON.stringify({ textBefore, fieldBefore, ...heldAfter })}`);
      }
      let t = Date.now();
      await link('Parity check').click();
      await page.waitForFunction(() => document.body.dataset.view === 'parity'
        && document.getElementById('run-badge')?.offsetParent !== null, null, { timeout: 10_000 });
      const toParityMs = Date.now() - t;
      if (new URL(page.url()).hash !== '#parity') fail(`URL after the switch: ${page.url()}`);
      const skip = await page.locator('.skip-link').textContent();
      if (skip !== 'Skip to the results') fail(`skip link in the parity view: "${skip}"`);
      // the playground's shortcuts do nothing in this view: its help dialog and keyboard are hidden with it
      const keysHere = await page.evaluate(async () => {
        const main = document.getElementById('main');
        const kb = document.getElementById('kbd');
        const before = kb?.hidden ?? null;
        const layout = () => document.getElementById('kbd-layout')?.dataset.layout ?? null;
        const layoutBefore = layout();
        main?.focus();
        for (const init of [{ key: '?', code: 'Slash', shiftKey: true }, { key: '/', code: 'Slash', metaKey: true },
          { key: '/', code: 'Slash', ctrlKey: true }, { key: 'k', code: 'KeyK', metaKey: true }, { key: 'k', code: 'KeyK', ctrlKey: true },
          { key: ' ', code: 'Space', metaKey: true, shiftKey: true }, { key: ' ', code: 'Space', ctrlKey: true, shiftKey: true }]) {
          main?.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
        }
        await new Promise((r) => setTimeout(r, 100));
        return { help: document.getElementById('help')?.open ?? null, keyboardSame: (kb?.hidden ?? null) === before,
          layoutSame: layout() === layoutBefore };
      });
      if (keysHere.help || !keysHere.keyboardSame || !keysHere.layoutSame) fail(`playground shortcuts acted in the parity view: ${JSON.stringify(keysHere)}`);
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
      // help open, then Back to the parity view: the dialog closes with its view and the page stays clickable
      // (the Shortcuts button is not shown on a touch-only phone, which has no shortcut keys: click it from script)
      await page.evaluate(() => document.getElementById('help-open').click());
      if (!(await page.evaluate(() => document.getElementById('help')?.open))) fail('the help did not open');
      await page.goBack();
      await page.waitForFunction(() => document.body.dataset.view === 'parity', null, { timeout: 5_000 });
      if (await page.evaluate(() => document.getElementById('help')?.open)) fail('the help is still open in the parity view');
      await link('Playground').click({ timeout: 5_000 });
      await page.waitForFunction(() => document.body.dataset.view === 'playground', null, { timeout: 5_000 });
      return { toParityMs, backMs, parity: res, ...same };
    });

    await check('licences view', async () => {
      try {
        const manifest = JSON.parse(readFileSync(join(web, 'src/ui/licences.json'), 'utf8'));
        const before = await page.evaluate(() => { window.__samePage = true; return window.khmerophonApp.loads; });
        const text = await resultText();
        // the status bar: the privacy note and one link, Licences; the model's credit is in the view, not here
        const bar = await page.evaluate(() => {
          const b = document.querySelector('.statusbar');
          return { text: b.textContent.replace(/\s+/g, ' ').trim(), title: [...b.querySelectorAll('[title]')].map((e) => e.title).join(' '),
            links: [...b.querySelectorAll('a')].map((a) => ({ text: a.textContent.trim(), href: a.getAttribute('href') })) };
        });
        if (/akkhara|Muyleang|model:|huggingface/i.test(`${bar.text} ${bar.title} ${JSON.stringify(bar.links)}`)
          || bar.links.length !== 1 || bar.links[0].text !== 'Licences' || bar.links[0].href !== '#licences'
          || !bar.text.includes('Nothing you type leaves this page.')) fail(`status bar: ${JSON.stringify(bar)}`);
        await page.setViewportSize({ width: 375, height: 812 });
        await shot('phone375-statusbar-light', '.statusbar');
        await page.emulateMedia({ colorScheme: 'dark' });
        await shot('phone375-statusbar-dark', '.statusbar');
        await page.emulateMedia({ colorScheme: 'light' });
        await page.setViewportSize({ width: 390, height: 844 });
        const credits = page.locator('.credits').getByRole('link', { name: 'Licences', exact: true });
        await credits.click();
        await page.waitForFunction(() => document.body.dataset.view === 'licences'
          && (document.getElementById('licences-table')?.offsetParent ?? null) !== null, null, { timeout: 10_000 });
        if (new URL(page.url()).hash !== '#licences') fail(`URL after the switch: ${page.url()}`);
        if ((await page.title()) !== 'Khmerophon licences') fail(`title: ${await page.title()}`);
        if (await page.locator('.workspace').isVisible()) fail('the playground is still shown in the licences view');
        const rows = await page.evaluate(() => [...document.querySelectorAll('#licences-table tbody tr')].map((r) => ({
          id: r.dataset.id, links: [...r.querySelectorAll('.lic-files a')].map((a) => a.href) })));
        // the KV export's entry shows only in a build that ships it (ui/licences.ts)
        const ids = manifest.components.map((c) => c.id).filter((id) => id !== 'akkhara-mini-kv' || kvInBuild);
        if (JSON.stringify(rows.map((r) => r.id)) !== JSON.stringify(ids)) fail(`rows ${rows.map((r) => r.id)}, want ${ids}`);
        // the model's credit first: the intro's first line, the first row, the first full text (its NOTICE)
        const credit = await page.evaluate(() => {
          const first = document.querySelector('.lic-intro')?.firstElementChild;
          return { id: first?.id ?? null, text: first?.textContent.replace(/\s+/g, ' ').trim() ?? null, link: first?.querySelector('a')?.href ?? null,
            firstText: document.querySelector('details.lic-text')?.dataset.file ?? null };
        });
        const firstId = kvInBuild ? 'akkhara-mini-kv' : 'akkhara-mini';
        const creditText = !kvInBuild
          ? 'The model is akkhara-mini by Ing Muyleang (Apache-2.0), served unchanged. Its NOTICE and licence are the first texts below.'
          : 'The model is akkhara-mini by Ing Muyleang (Apache-2.0), in two forms: our KV-cache export of its weights (no retraining)'
            + (defaultModel === 'kv' ? ', which this site runs by default, and the original files, served unchanged.'
              : ' and the original files, served unchanged, which this build runs by default.')
            + ' Their NOTICEs and the licence are the first texts below.';
        if (credit.id !== 'lic-model-credit' || ids[0] !== firstId || credit.firstText !== `models/${firstId}/NOTICE.txt`
          || credit.text !== creditText
          || credit.link !== 'https://huggingface.co/muyleanging/Akkhara-Mini-Khmer-ONNX') fail(`model credit: ${JSON.stringify(credit)}, first row ${ids[0]}`);
        // every text: a file of this site that loads (the page fetches nothing from anywhere else)
        const links = [...new Set(rows.flatMap((r) => r.links))];
        const bad = links.filter((u) => new URL(u).origin !== origin || !new URL(u).pathname.startsWith(base));
        if (bad.length) fail(`text links off the site: ${bad.join(', ')}`);
        const sizes = await page.evaluate(async (us) => Promise.all(us.map(async (u) => {
          const r = await fetch(u);
          return { u, ok: r.ok, bytes: (await r.arrayBuffer()).byteLength };
        })), links);
        const broken = sizes.filter((x) => !x.ok || x.bytes === 0);
        if (broken.length) fail(`texts that do not load: ${broken.map((x) => x.u).join(', ')}`);
        // a full text expands, as plain text
        const ort = page.locator('details.lic-text[data-file="licences/onnxruntime-ThirdPartyNotices.txt"]');
        await ort.locator('summary').click();
        await page.waitForFunction(() => document.querySelector('details.lic-text[data-file="licences/onnxruntime-ThirdPartyNotices.txt"]')
          ?.dataset.state === 'ready', null, { timeout: 10_000 });
        const pre = await ort.locator('pre').evaluate((e) => ({ start: e.textContent.slice(0, 40), notices: e.textContent.includes('THIRD PARTY SOFTWARE NOTICES AND INFORMATION'),
          elements: e.childElementCount, chars: e.textContent.length }));
        if (!pre.start.startsWith('[Khmerophon] Source: ') || !pre.notices || pre.elements !== 0) fail(`ONNX Runtime notices: ${JSON.stringify(pre)}`);
        await shot('phone-licences-light');
        await page.emulateMedia({ colorScheme: 'dark' });
        await shot('phone-licences-dark', 'details.lic-text[open]');
        await page.emulateMedia({ colorScheme: 'light' });
        // Back to the playground, open the help there, Forward into this view: the help closes with its view
        await page.goBack();
        await page.waitForFunction(() => document.body.dataset.view === 'playground', null, { timeout: 5_000 });
        await page.evaluate(() => document.getElementById('help-open').click());
        if (!(await page.evaluate(() => document.getElementById('help')?.open))) fail('the help did not open');
        await page.goForward();
        await page.waitForFunction(() => document.body.dataset.view === 'licences', null, { timeout: 5_000 });
        if (await page.evaluate(() => document.getElementById('help')?.open)) fail('the help is still open in the licences view');
        if (await ort.getAttribute('data-state') !== 'ready') fail('the licences view was built again');
        // back to the playground: same page, same text, the model loaded once
        await page.getByRole('link', { name: 'Playground', exact: true }).first().click({ timeout: 5_000 });
        await page.waitForFunction(() => document.body.dataset.view === 'playground' && document.body.dataset.model === 'ready', null, { timeout: 5_000 });
        const same = await page.evaluate(() => ({ samePage: window.__samePage === true, loads: window.khmerophonApp.loads }));
        if (!same.samePage) fail('the page reloaded on a view switch');
        if (same.loads !== before) fail(`model loaded ${same.loads} times, ${before} before`);
        if ((await resultText()) !== text) fail(`text after the licences view: "${await resultText()}", was "${text}"`);
        return { rows: rows.length, texts: links.length, ortNoticesChars: pre.chars, bar: bar.text, credit: credit.text, ...same };
      } finally { // a failure above must not leave the next checks in this view
        await page.emulateMedia({ colorScheme: 'light' });
        await page.setViewportSize({ width: 390, height: 844 });
        if (await page.evaluate(() => document.body.dataset.view) !== 'playground') {
          await page.evaluate(() => document.getElementById('help')?.close());
          await page.getByRole('link', { name: 'Playground', exact: true }).first().click({ timeout: 5_000 }).catch(() => {});
        }
      }
    });

    await check('eval data view', async () => {
      const C = (p = page) => p.evaluate(() => ({ rows: window.khmerophonCollect.rows(), unsaved: window.khmerophonCollect.unsaved(),
        guess: window.khmerophonCollect.guess(), pending: window.khmerophonCollect.pendingChecks() }));
      const waitGuess = (p = page) => p.waitForFunction(() => ['ready', 'failed'].includes(window.khmerophonCollect?.guess()), null, { timeout: 30_000 });
      const chips = (p = page) => p.locator('#col-top5 .chip .txt').allTextContents();
      const expectedValue = (p = page) => p.locator('#col-expected').inputValue();
      const tapKey = (id) => page.locator(`#col-kbd .kb-page:not([hidden]) .kb-key[data-key="${id}"]`).tap();
      const tapKind = (kind) => page.locator(`#col-kbd .kb-page:not([hidden]) .kb-key[data-kind="${kind}"]`).tap();
      const leaveGuard = () => page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
      /** One row into the form: the Romanized Khmer typed key by key, then the model's guess (top-5) */
      const singRow = async (s) => {
        await page.locator('#col-sing').fill('');
        await page.locator('#col-sing').pressSequentially(s, { delay: 15 });
        await waitGuess();
        if ((await C()).guess !== 'ready') fail(`no model guess for "${s}"`);
        const top5 = await chips();
        if (top5.length < 1 || top5.length > 5 || !top5.every(hasKhmer)) fail(`top-5 for "${s}": ${JSON.stringify(top5)}`);
        return top5;
      };
      const rowLoc = (s) => page.locator('#col-tbody tr').filter({ has: page.locator('.col-sing-cell', { hasText: new RegExp(`^${s}$`) }) });
      const grab = async (sel, name, p = page) => {
        const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 10_000 }), p.locator(sel).click()]);
        if (dl.suggestedFilename() !== name) fail(`download named ${dl.suggestedFilename()}, want ${name}`);
        if (!dl.url().startsWith('blob:')) fail(`${name} came from ${dl.url()}, not a local Blob URL`);
        return readFileSync(await dl.path());
      };
      const logs = []; // every console message while the view is used (the sentinel must be in none)
      const onConsole = (m) => logs.push(`${m.type()}: ${m.text()}`);
      page.on('console', onConsole);
      const needles = [];
      const SENT = 'nh tv psar zqjxw'; // the sentinel row's romanized Khmer ("zqjxw" is in nothing else)
      try {
        const before = await page.evaluate(() => { window.__samePage = true; return window.khmerophonApp.loads; });
        // the rail item opens the view on the same page; the privacy line; the playground hidden
        await page.locator('.rail-nav a[href="#collect"]').click();
        await page.waitForFunction(() => document.body.dataset.view === 'collect' && Boolean(window.khmerophonCollect), null, { timeout: 10_000 });
        if (new URL(page.url()).hash !== '#collect' || (await page.title()) !== 'Khmerophon eval data') fail(`url ${page.url()}, title ${await page.title()}`);
        if ((await page.locator('#col-privacy').textContent()).trim() !== 'Stays on this device. Download to keep it.') fail('the privacy line is missing');
        if (await page.locator('.workspace').isVisible()) fail('the playground is still shown in the eval data view');
        // a phone: the ខ្មែរ keyboard is under Expected Khmer, the phone's own keyboard stays down there
        const kb = await page.evaluate(() => ({ hidden: document.getElementById('col-kbd').hidden, im: document.getElementById('col-expected').inputMode,
          layout: document.getElementById('col-kbd').dataset.layout, chip: document.getElementById('col-layout').textContent }));
        if (kb.hidden || kb.im !== 'none' || kb.layout !== 'khmer-nida' || kb.chip !== 'ខ្មែរ') fail(`phone keyboard: ${JSON.stringify(kb)}`);

        // row 1, the sentinel: Use #1, corrected on the ខ្មែរ keyboard (a key, Backspace, the key again); chat + mixed; for training
        const top5a = await singRow(SENT);
        await page.locator('#col-use1').tap();
        if ((await expectedValue()) !== top5a[0]) fail(`Use #1 put "${await expectedValue()}", want "${top5a[0]}"`);
        await tapKey('k');
        if ((await expectedValue()) !== `${top5a[0]}ក`) fail(`the ក key: "${await expectedValue()}"`);
        await tapKind('backspace');
        if ((await expectedValue()) !== top5a[0]) fail(`Backspace: "${await expectedValue()}"`);
        await tapKey('k');
        const expA = `${top5a[0]}ក`;
        if ((await expectedValue()) !== expA) fail(`the ក key again: "${await expectedValue()}"`);
        if (await page.evaluate(() => document.activeElement?.id) !== 'col-expected') fail('the keys took the focus from Expected Khmer');
        needles.push('zqjxw', expA);
        if (!(await page.locator('#col-cat-chat').isChecked())) fail('chat is not the default category');
        await page.locator('label[for="col-cat-mixed"]').tap();
        if (await page.locator('#col-train').isChecked()) fail('"for training too" is on by default');
        await page.locator('#col-train').tap();
        await page.locator('#col-add').tap();
        if ((await C()).rows !== 1) fail('row 1 was not added');
        await shot('phone-collect-light');

        // row 2: the model's #1 unchanged (allowed, with the "already right" check); row 3: a context row (ambiguous ng)
        const top5b = await singRow('sok sabay te');
        await page.locator('#col-use1').tap();
        await page.locator('#col-add').tap();
        const top5c = await singRow('mae ng ov');
        await page.locator('#col-use1').tap();
        await page.locator('#col-amb').fill('ng');
        if (!(await page.locator('#col-cat-chat').isDisabled()) || !(await page.locator('#col-note').isDisabled())) fail('a context row still offers categories / a note');
        await page.locator('#col-add').tap();
        if ((await C()).rows !== 3) fail(`${(await C()).rows} rows, want 3`);
        await page.waitForFunction(() => window.khmerophonCollect.pendingChecks() === 0, null, { timeout: 30_000 });
        if (await rowLoc('sok sabay te').locator('[data-check="same"]').count() !== 1) fail('row 2 has no "#1 already gives this" check');
        if (await rowLoc(SENT).locator('[data-check="same"]').count() !== 0) fail('row 1 (corrected) is flagged as the #1');

        // dedupe: the same sentence in other case and spacing is refused, naming the row
        await page.locator('#col-sing').fill('NH  tv psar zqjxw');
        await page.locator('#col-expected').fill('ក');
        await page.locator('#col-add').tap();
        const dup = await page.locator('#col-form-msg').textContent();
        if ((await C()).rows !== 3 || !dup.includes('Same romanized Khmer as row 1')) fail(`dedupe: ${(await C()).rows} rows, "${dup}"`);
        await page.locator('#col-clear').tap();

        // edit row 2 (a note), delete it and undo
        await page.locator('#col-tbody button[aria-label="Edit row 2"]').tap();
        if ((await page.locator('#col-sing').inputValue()) !== 'sok sabay te') fail('Edit did not fill the form');
        await page.locator('#col-note').fill('from e2e');
        await page.locator('#col-add').tap();
        if (!(await rowLoc('sok sabay te').locator('.col-row-note').textContent()).includes('from e2e')) fail('the edit was not saved');
        await page.locator('#col-tbody button[aria-label="Delete row 2"]').tap();
        if ((await C()).rows !== 2) fail('Delete did not remove the row');
        await page.locator('#col-undo-btn').tap();
        if ((await C()).rows !== 3 || await page.locator('#col-tbody tr').nth(1).locator('.col-sing-cell').textContent() !== 'sok sabay te') fail('Undo did not put row 2 back in its place');
        const counts = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#col-counts li')].map((li) => [li.dataset.cat, Number(li.querySelector('.mono').textContent)])));
        if (counts.chat !== 2 || counts.mixed !== 1 || counts.ambiguous !== 1 || counts.names !== 0 || (await page.locator('#col-count').textContent()) !== '3') fail(`counts: ${JSON.stringify(counts)}`);
        await page.setViewportSize({ width: 375, height: 812 });
        await page.waitForTimeout(200);
        const wide = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, viewport: innerWidth }));
        if (wide.page > 375 || wide.viewport !== 375) fail(`375 px: the page is ${wide.page} px wide (viewport ${wide.viewport})`);
        await shot('phone375-collect-rows-light', '.col-rows');
        await page.emulateMedia({ colorScheme: 'dark' });
        await shot('phone375-collect-rows-dark', '.col-rows');
        await shot('phone375-collect-form-dark', '#col-form');
        await page.emulateMedia({ colorScheme: 'light' });
        await page.setViewportSize({ width: 390, height: 844 });

        // the leave warning: rows not downloaded = beforeunload asks; staying keeps the page and its rows
        if ((await C()).unsaved.join() !== 'real_chat.tsv,context.tsv,training_consent.tsv') fail(`unsaved: ${(await C()).unsaved}`);
        if (!(await leaveGuard())) fail('no leave warning with rows not downloaded');
        const asked = page.waitForEvent('dialog', { timeout: 10_000 });
        await page.evaluate(() => { setTimeout(() => location.reload(), 0); });
        const dialog = await asked;
        const dialogType = dialog.type();
        await dialog.dismiss();
        if (dialogType !== 'beforeunload') fail(`a ${dialogType} dialog, want beforeunload`);
        await page.waitForTimeout(500);
        const stayed = await page.evaluate(() => ({ same: window.__samePage === true, rows: window.khmerophonCollect?.rows() }));
        if (!stayed.same || stayed.rows !== 3) fail(`after staying: ${JSON.stringify(stayed)}`);

        // the three files: exactly eval.py's formats (UTF-8, LF, one header, a final LF), local Blob URLs
        const realB = await grab('#col-dl-real', 'real_chat.tsv');
        const ctxB = await grab('#col-dl-context', 'context.tsv');
        const conB = await grab('#col-dl-consent', 'training_consent.tsv');
        const want = {
          real: `sing\texpected\tnote\n${SENT}\t${expA}\tchat, mixed\nsok sabay te\t${top5b[0]}\tchat, from e2e\n`,
          context: `sing\texpected\tambiguous\nmae ng ov\t${top5c[0]}\tng\n`,
          consent: `file\tsing\texpected\nreal_chat.tsv\t${SENT}\t${expA}\n`,
        };
        for (const [k, got] of [['real', realB], ['context', ctxB], ['consent', conB]]) {
          if (!Buffer.from(want[k], 'utf8').equals(got)) fail(`${k} bytes: ${JSON.stringify(got.toString('utf8'))}, want ${JSON.stringify(want[k])}`);
        }
        if ((await C()).unsaved.length || await leaveGuard()) fail('still unsaved after the downloads');
        out.collect = { realChat: realB.toString('utf8'), context: ctxB.toString('utf8'), consent: conB.toString('utf8') };

        // load them back into an empty list: the same rows, categories, note and training flag; nothing unsaved; and the
        // next download is byte-identical
        for (let i = 0; i < 3; i++) await page.locator('#col-tbody button[data-act="delete"]').first().tap();
        if ((await C()).rows !== 0) fail('the rows were not all deleted');
        await page.locator('#col-file').setInputFiles([
          { name: 'real_chat.tsv', mimeType: 'text/tab-separated-values', buffer: realB },
          { name: 'context.tsv', mimeType: 'text/tab-separated-values', buffer: ctxB },
          { name: 'training_consent.tsv', mimeType: 'text/tab-separated-values', buffer: conB },
        ]);
        await page.waitForFunction(() => window.khmerophonCollect.rows() === 3, null, { timeout: 10_000 });
        const back = await C();
        if (back.unsaved.length) fail(`after loading the downloads: unsaved ${back.unsaved}`);
        if (await rowLoc(SENT).locator('.col-tag.train').count() !== 1 || await page.locator('#col-tbody .col-tag.train').count() !== 1) fail('the training flag did not come back');
        if ((await rowLoc(SENT).locator('.col-tag').allTextContents()).join() !== 'chat,mixed,for training too') fail('categories did not come back');
        for (const [sel, name, bytes] of [['#col-dl-real', 'real_chat.tsv', realB], ['#col-dl-context', 'context.tsv', ctxB],
          ['#col-dl-consent', 'training_consent.tsv', conB]]) {
          if (!(await grab(sel, name)).equals(bytes)) fail(`${name} changed on a load / download round trip`);
        }

        // the sentinel: in no storage, cookie, URL, history entry, cache, console message or request
        const found = await page.evaluate(async (ns) => {
          const hits = [];
          const has = (s) => ns.some((n) => String(s).includes(n));
          for (const [name, st] of [['localStorage', localStorage], ['sessionStorage', sessionStorage]]) {
            for (let i = 0; i < st.length; i++) if (has(st.key(i)) || has(st.getItem(st.key(i)))) hits.push(`${name} ${st.key(i)}`);
          }
          if (has(document.cookie)) hits.push('cookie');
          if (has(location.href) || has(JSON.stringify(history.state))) hits.push('URL / history');
          for (const { name } of await indexedDB.databases()) {
            const db = await new Promise((res, rej) => { const r = indexedDB.open(name); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
            for (const store of db.objectStoreNames) {
              const all = await new Promise((res) => { const r = db.transaction(store).objectStore(store).getAll(); r.onsuccess = () => res(r.result); r.onerror = () => res([]); });
              if (has(JSON.stringify(all))) hits.push(`indexedDB ${name}/${store}`);
            }
            db.close();
          }
          const latin1 = new TextDecoder('latin1');
          const bytesOf = (s) => latin1.decode(new TextEncoder().encode(s));
          let cached = 0;
          for (const cname of await caches.keys()) {
            const c = await caches.open(cname);
            for (const req of await c.keys()) {
              cached++;
              if (has(req.url)) hits.push(`cache ${cname} url ${req.url}`);
              const body = latin1.decode(await (await c.match(req)).arrayBuffer());
              if (ns.some((n) => body.includes(bytesOf(n)))) hits.push(`cache ${cname} ${req.url}`);
            }
          }
          return { hits, cached, storage: [localStorage.length, sessionStorage.length] };
        }, needles);
        const inLogs = logs.filter((l) => needles.some((n) => l.includes(n)));
        const inRequests = requests.filter((r) => needles.some((n) => r.url.includes(n) || r.url.includes(encodeURIComponent(n))));
        if (found.hits.length || inLogs.length || inRequests.length) {
          fail(`sentinel found: ${[...found.hits, ...inLogs, ...inRequests.map((r) => r.url)].join(' | ')}`);
        }

        // back to the playground: same page, the model loaded once
        await page.getByRole('link', { name: 'Playground', exact: true }).first().click({ timeout: 5_000 });
        await page.waitForFunction(() => document.body.dataset.view === 'playground', null, { timeout: 5_000 });
        const same = await page.evaluate(() => ({ samePage: window.__samePage === true, loads: window.khmerophonApp.loads }));
        if (!same.samePage || same.loads !== before) fail(`after the view: ${JSON.stringify(same)}, ${before} loads before`);

        // desktop: keyboard hidden; real keys type NiDA in Expected (K ក, Shift+J ញ), the switch gives English and back;
        // the site's own eval files load as already saved; shots light and dark
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block', colorScheme: 'light' });
        await watchContext(ctx);
        const p = await ctx.newPage();
        watch(p, 'eval data (desktop)');
        p.on('console', onConsole);
        try {
          await p.goto(`${appUrl}#collect`, { waitUntil: 'load' });
          await p.waitForFunction(() => document.body.dataset.view === 'collect' && Boolean(window.khmerophonCollect), null, { timeout: 10_000 });
          if (!(await p.locator('#col-kbd').isHidden())) fail('desktop: the on-screen keyboard is shown by default');
          await p.locator('#col-expected').click();
          await p.keyboard.press('KeyK');
          await p.keyboard.press('Shift+KeyJ');
          await p.keyboard.press('ControlOrMeta+Shift+Space');
          const chipEn = await p.locator('#col-layout').textContent();
          await p.keyboard.press('KeyK');
          await p.keyboard.press('ControlOrMeta+Shift+Space');
          const keysTyped = await expectedValue(p);
          if (keysTyped !== 'កញk' || chipEn !== 'EN' || (await p.locator('#col-layout').textContent()) !== 'ខ្មែរ') fail(`desktop keys: "${keysTyped}", chip ${chipEn}`);
          await p.locator('#col-expected').fill('');
          await p.locator('#col-load-site').click();
          await p.waitForFunction(() => window.khmerophonCollect.rows() > 0, null, { timeout: 10_000 });
          const site = await C(p);
          if (site.unsaved.length) fail(`the site's files loaded as unsaved: ${site.unsaved}`);
          await p.locator('#col-sing').pressSequentially('tos nham bay ng mae', { delay: 15 });
          await waitGuess(p);
          await p.locator('#col-use1').click();
          await p.waitForFunction(() => window.khmerophonCollect.pendingChecks() === 0, null, { timeout: 30_000 });
          for (const scheme of ['light', 'dark']) {
            await p.emulateMedia({ colorScheme: scheme });
            await p.waitForTimeout(300);
            const path = join(args.shots, `desktop-collect-${scheme}.png`);
            await p.screenshot({ path });
            out.screenshots.push(relative(web, path));
          }
          return { rows: 3, siteRows: site.rows, top5: top5a.length, keys: keysTyped, cachedChecked: found.cached, logs: logs.length };
        } finally {
          await ctx.close();
        }
      } finally { // a failure above must not leave the next checks in this view, or behind a leave warning
        page.off('console', onConsole);
        await page.emulateMedia({ colorScheme: 'light' });
        await page.setViewportSize({ width: 390, height: 844 });
        const left = await page.evaluate(() => window.khmerophonCollect?.unsaved() ?? []).catch(() => []);
        for (const f of left) {
          const sel = { 'real_chat.tsv': '#col-dl-real', 'context.tsv': '#col-dl-context', 'training_consent.tsv': '#col-dl-consent' }[f];
          if (await page.evaluate(() => document.body.dataset.view) !== 'collect') await page.locator('.rail-nav a[href="#collect"]').click().catch(() => {});
          await Promise.all([page.waitForEvent('download', { timeout: 5_000 }), page.locator(sel).click()]).catch(() => {});
        }
        if (await page.evaluate(() => document.body.dataset.view) !== 'playground') {
          await page.getByRole('link', { name: 'Playground', exact: true }).first().click({ timeout: 5_000 }).catch(() => {});
        }
      }
    });

    await check('failed load + Retry', async () => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block', colorScheme: 'light' });
      ctx.on('request', (r) => requests.push({ url: r.url(), type: r.resourceType(), sw: Boolean(r.serviceWorker()) }));
      await ctx.route((u) => !['data:', 'blob:'].includes(u.protocol) && u.origin !== origin, (route) => {
        foreign.push(route.request().url());
        return route.abort('blockedbyclient');
      });
      let broken = true;
      await ctx.route(`**/models/${DEF.dir}/${DEF.files[0]}`, (route) => (broken ? route.abort('failed') : route.continue()));
      const p = await ctx.newPage();
      p.on('pageerror', (e) => pageErrors.push(`retry page: ${e.message}`));
      try {
        await p.goto(appUrl, { waitUntil: 'load' });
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

    // ---- the engine (src/engine2): model switch, model check, A/B view; own profiles ----
    const engineContext = async () => {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block', colorScheme: 'light' });
      await watchContext(ctx);
      return ctx;
    };
    const readyIn = async (p, timeout = 90_000) => {
      await p.waitForFunction(() => document.body.dataset.model !== 'loading', null, { timeout });
      const st = await p.evaluate(() => document.body.dataset.model);
      if (st !== 'ready') fail(`model ${st}: ${await p.locator('#model-status').textContent()}`);
    };
    const bestIn = async (p, text) => {
      await p.waitForFunction((t) => document.getElementById('best')?.dataset.for === t, text, { timeout: 20_000 });
      return p.locator('#best').textContent();
    };
    /** The top-5 pause is the model's app default: none with the KV model (owner), 200 ms with the original. */
    const checkDelay = (d, model) => {
      if (model === 'kv' ? d.setting !== 0 || d.out !== '0 ms' || !/top-5 as you type/.test(d.applied) || !/app defaults/.test(d.applied)
        : d.setting !== 200 || d.out !== '200 ms') fail(`${model} model top-5 pause: ${JSON.stringify(d)}`);
    };

    await check('engine and model switch', async () => {
      const ctx = await engineContext();
      const p = await ctx.newPage();
      watch(p, 'engine and model switch');
      try {
        await p.goto(appUrl, { waitUntil: 'load' });
        await readyIn(p);
        // E2 let a visitor keep the port ("old"); that key is ignored now: the engine is src/engine2
        await p.evaluate(() => localStorage.setItem('khmerophon.engine', 'old'));
        await p.reload({ waitUntil: 'load' });
        await readyIn(p);
        const now = await p.evaluate(() => ({ choice: window.khmerophonApp.engine(),
          verifyMs: window.khmerophonApp.load?.loadTimes?.verifyMs ?? null, oldPick: document.getElementById('engine-pick-old') !== null }));
        if (now.choice.engine !== 'new' || now.choice.model !== defaultModel) fail(`default: ${JSON.stringify(now)}`);
        if (now.oldPick) fail('the panel still offers the old engine');
        if (typeof now.verifyMs !== 'number') fail('the load has no model check time');
        const delayOf = () => p.evaluate(() => ({ out: document.getElementById('delay-out').textContent,
          applied: document.getElementById('applied').textContent, setting: window.khmerophonApp.settings().top5DelayMs }));
        checkDelay(await delayOf(), defaultModel);
        const field = p.locator('#sing');
        await field.click();
        await field.pressSequentially('nh tv psar', { delay: 70 });
        const best = await bestIn(p, 'nh tv psar');
        if (best !== KHMER) fail(`#1: "${best}"`);
        await p.waitForFunction(() => document.getElementById('top5')?.dataset.for === 'nh tv psar', null, { timeout: 20_000 });
        const before = await p.evaluate(() => window.khmerophonApp.cacheInfo());
        if (!before || before.chunks < 1) fail(`cache before the commit: ${JSON.stringify(before)}`);
        await field.press('Enter'); // commits the #1
        await p.waitForFunction(() => (document.getElementById('result')?.dataset.text ?? '').length > 0, null, { timeout: 10_000 });
        await p.waitForTimeout(300);
        const afterCommit = await p.evaluate(() => window.khmerophonApp.cacheInfo());
        if (!afterCommit || afterCommit.chunks !== 0 || afterCommit.sources !== 0) fail(`cache after the commit: ${JSON.stringify(afterCommit)}`);
        await field.pressSequentially(' sok sabay te', { delay: 70 });
        await bestIn(p, 'sok sabay te');
        await p.waitForFunction(() => document.getElementById('top5')?.dataset.for === 'sok sabay te', null, { timeout: 20_000 });
        await p.evaluate(() => { // the page goes to the background (tab switch): the switch empties the caches
          Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
          document.dispatchEvent(new Event('visibilitychange'));
        });
        await p.waitForTimeout(300);
        const afterHidden = await p.evaluate(() => window.khmerophonApp.cacheInfo());
        if (!afterHidden || afterHidden.chunks !== 0 || afterHidden.sources !== 0) fail(`cache after hiding the page: ${JSON.stringify(afterHidden)}`);
        await p.evaluate(() => { delete document.visibilityState; document.dispatchEvent(new Event('visibilitychange')); });
        // the same buffer typed again after the page was hidden: computed afresh (the encoder runs again), not cached
        await field.press('Backspace');
        await bestIn(p, 'sok sabay t');
        await field.press('e');
        const again = await bestIn(p, 'sok sabay te');
        const retyped = await p.evaluate(() => window.khmerophonApp.cacheInfo());
        if (!retyped || retyped.sources < 1) fail(`retyped buffer after hiding: ${JSON.stringify(retyped)}`);
        if (!hasKhmer(again)) fail(`#1 of the retyped buffer: "${again}"`);
        let other = null;
        if (kvInBuild) { // the other model (the original when the KV model is the default): its own pause, stored by name
          const n = await p.evaluate(() => window.khmerophonApp.loads);
          await p.locator(`label[for="model-pick-${otherModel}"]`).click();
          await p.waitForFunction((x) => window.khmerophonApp.loads > x, n, { timeout: 90_000 });
          await readyIn(p);
          checkDelay(await delayOf(), otherModel);
          const stored = await p.evaluate(() => localStorage.getItem('khmerophon.model'));
          if (stored !== otherModel) fail(`stored pick of the ${otherModel} model: ${JSON.stringify(stored)}`);
          await clearText(p);
          await field.click();
          await field.pressSequentially('nh tv psar', { delay: 70 });
          other = await bestIn(p, 'nh tv psar');
          if (other !== KHMER) fail(`#1 on the ${otherModel} model: "${other}"`);
        } else if (await p.locator('#model-pick-kv').isEnabled()) fail('KV model offered although this build has none');
        await p.reload({ waitUntil: 'load' });
        await readyIn(p);
        const kept = await p.evaluate(() => window.khmerophonApp.engine());
        if (kept.engine !== 'new' || kept.model !== (kvInBuild ? otherModel : 'original')) fail(`after reload: ${JSON.stringify(kept)}`);
        await p.screenshot({ path: join(args.shots, 'desktop-engine-new-light.png') });
        out.screenshots.push(relative(web, join(args.shots, 'desktop-engine-new-light.png')));
        if (kvInBuild) { // back to the default model: its own pause, the stored pick gone
          const n2 = await p.evaluate(() => window.khmerophonApp.loads);
          await p.locator(`label[for="model-pick-${defaultModel}"]`).click();
          await p.waitForFunction((x) => window.khmerophonApp.loads > x, n2, { timeout: 90_000 });
          await readyIn(p);
          const back = await p.evaluate(() => ({ choice: window.khmerophonApp.engine(), model: localStorage.getItem('khmerophon.model'),
            engineKey: localStorage.getItem('khmerophon.engine') }));
          if (back.choice.model !== defaultModel || back.model !== null || back.engineKey !== null) fail(`back to ${defaultModel}: ${JSON.stringify(back)}`);
          checkDelay(await delayOf(), defaultModel);
        }
        // the offline copy (PLAN M4): the default model's files precached, the other model's four model files only on
        // demand; both models' NOTICE.txt and model.json precached (the Licences view offline)
        const precache = swList('PRECACHE');
        const later = swList('ON_DEMAND');
        const want = (m) => MODELS[m].files.map((f) => `models/${MODELS[m].dir}/${f}`);
        const missing = want(defaultModel).filter((f) => !precache.includes(f) || later.includes(f));
        if (missing.length) fail(`default model files not precached: ${missing.join(', ')}`);
        if (kvInBuild) {
          const wrong = want(otherModel).filter((f) => precache.includes(f) || !later.includes(f));
          if (wrong.length || later.length !== 4) fail(`the ${otherModel} model's files are not (only) on demand: ${wrong.join(', ')}; on demand: ${later.join(', ')}`);
          const meta = ['akkhara-mini', 'akkhara-mini-kv'].flatMap((d) => [`models/${d}/NOTICE.txt`, `models/${d}/model.json`]).filter((f) => !precache.includes(f));
          if (meta.length) fail(`not precached: ${meta.join(', ')}`);
        } else if (later.length) fail(`on demand without a second model: ${later.join(', ')}`);
        return { verifyMs: now.verifyMs, defaultModel, best, before, afterCommit, afterHidden, retyped, other, kvInBuild, onDemand: later };
      } finally {
        await ctx.close();
      }
    });

    await check('model check: wrong hash, too large', async () => {
      const ctx = await engineContext();
      let mode = 'byte'; // byte -> declared (a Content-Length above the pin) -> stream (no usable length) -> real
      await ctx.route(`**/models/${DEF.dir}/tokenizer.json`, async (route) => {
        if (mode !== 'byte') return route.continue();
        const res = await route.fetch();
        const body = Buffer.from(await res.body());
        body[body.length - 2] ^= 0x01; // one byte changed
        return route.fulfill({ response: res, body });
      });
      await ctx.route(`**/models/${DEF.dir}/abbreviations.tsv`, async (route) => {
        if (mode !== 'declared' && mode !== 'stream') return route.continue();
        const res = await route.fetch();
        const body = Buffer.concat([Buffer.from(await res.body()), Buffer.from('\nxx\tyy\n')]);
        const headers = { ...res.headers() };
        delete headers['transfer-encoding'];
        if (mode === 'declared') { // a plain response whose Content-Length is above the pin: refused before reading
          delete headers['content-encoding'];
          headers['content-length'] = String(body.length);
        } else { // an encoded response: its Content-Length says nothing, the bytes read so far stop it
          headers['content-encoding'] = 'identity';
          delete headers['content-length'];
        }
        return route.fulfill({ status: 200, body, headers });
      });
      const p = await ctx.newPage();
      const seen = [];
      p.on('pageerror', (e) => pageErrors.push(`model check page: ${e.message}`));
      try {
        await p.goto(appUrl, { waitUntil: 'load' });
        await p.waitForFunction(() => document.body.dataset.model === 'failed', null, { timeout: 60_000 });
        const s1 = await p.locator('#model-status').textContent();
        if (!/tokenizer\.json/.test(s1) || !/SHA-256/.test(s1)) fail(`changed byte: ${s1}`);
        seen.push(s1);
        mode = 'declared';
        await p.locator('#load-retry').click();
        await p.waitForFunction(() => document.body.dataset.model === 'failed', null, { timeout: 60_000 });
        const s2 = await p.locator('#model-status').textContent();
        if (!/abbreviations\.tsv: \d+ bytes, this build expects \d+/.test(s2)) fail(`Content-Length above the pin: ${s2}`);
        seen.push(s2);
        mode = 'stream';
        await p.locator('#load-retry').click();
        await p.waitForFunction(() => document.body.dataset.model === 'failed', null, { timeout: 60_000 });
        const s3 = await p.locator('#model-status').textContent();
        if (!/abbreviations\.tsv: larger than the \d+ bytes/.test(s3)) fail(`too large, no Content-Length: ${s3}`);
        seen.push(s3);
        mode = 'real';
        await p.locator('#load-retry').click();
        await readyIn(p);
        const field = p.locator('#sing');
        await field.click();
        await field.pressSequentially('nh tv psar', { delay: 70 });
        const best = await bestIn(p, 'nh tv psar');
        if (best !== KHMER) fail(`#1 after the real files: "${best}"`);
        return { refused: seen, best };
      } finally {
        await ctx.close();
      }
    });

    await check('model check: offline copy (S-3)', async () => {
      // the offline copy holds a changed tokenizer.json: the new engine refuses it and deletes that entry, so Retry
      // fetches the real file from the network
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'allow', colorScheme: 'light' });
      await watchContext(ctx);
      const p = await ctx.newPage();
      p.on('pageerror', (e) => pageErrors.push(`offline S-3 page: ${e.message}`));
      const tok = new URL(`models/${DEF.dir}/tokenizer.json`, siteUrl).href;
      const entry = () => p.evaluate(async (u) => {
        for (const name of await caches.keys()) if (name.startsWith('khmerophon-') && await (await caches.open(name)).match(u)) return name;
        return null;
      }, tok);
      try {
        await p.goto(appUrl, { waitUntil: 'load' });
        await readyIn(p);
        await p.waitForFunction(() => document.body.dataset.offline === 'ready' && navigator.serviceWorker.controller !== null,
          null, { timeout: 120_000 });
        const cacheName = await entry();
        if (!cacheName) fail('tokenizer.json is not in the offline copy');
        await p.evaluate(async ([u, name]) => { // one byte changed, stored where the service worker serves it from
          const cache = await caches.open(name);
          const bytes = new Uint8Array(await (await cache.match(u)).arrayBuffer());
          bytes[bytes.length - 2] ^= 0x01;
          await cache.put(u, new Response(bytes, { headers: { 'Content-Type': 'application/json' } }));
        }, [tok, cacheName]);
        await p.reload({ waitUntil: 'load' });
        await p.waitForFunction(() => document.body.dataset.model === 'failed', null, { timeout: 60_000 });
        const status = await p.locator('#model-status').textContent();
        if (!/tokenizer\.json/.test(status) || !/SHA-256/.test(status)) fail(`changed offline copy: ${status}`);
        if (await entry()) fail('the changed tokenizer.json is still in the offline copy');
        await p.locator('#load-retry').click();
        await readyIn(p);
        return { status, dropped: true };
      } finally {
        await ctx.close();
      }
    });

    await check('other model on demand (cached when loaded, offline after)', async () => {
      // PLAN M4: only the default model is precached; the other one is fetched when picked, and the service worker keeps
      // it once its size and SHA-256 matched, so a page that starts on it works offline too
      if (!kvInBuild) return { skipped: 'this build has only the original model' };
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'allow', colorScheme: 'light' });
      await watchContext(ctx);
      const seen = [];
      ctx.on('request', (r) => seen.push({ url: r.url(), sw: Boolean(r.serviceWorker()) }));
      const p = await ctx.newPage();
      watch(p, 'other model on demand');
      const o = MODELS[otherModel];
      const urls = o.files.map((f) => new URL(`models/${o.dir}/${f}`, siteUrl).href);
      const cached = () => p.evaluate(async (us) => {
        const hits = new Set();
        for (const name of await caches.keys()) {
          if (!name.startsWith('khmerophon-')) continue;
          const c = await caches.open(name);
          for (const u of us) if (await c.match(u)) hits.add(u);
        }
        return [...hits];
      }, urls);
      try {
        await p.goto(appUrl, { waitUntil: 'load' });
        await readyIn(p);
        await p.waitForFunction(() => document.body.dataset.offline === 'ready' && navigator.serviceWorker.controller !== null,
          null, { timeout: 120_000 });
        const before = await cached();
        if (before.length) fail(`in the offline copy before it was picked: ${before.join(', ')}`);
        // a wrong answer (here: cut short) is passed on to the page but never cached
        const cut = urls.find((u) => u.endsWith('/tokenizer.json'));
        const isCut = (u) => u.href === cut;
        await ctx.route(isCut, (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{"cut":' }));
        const from0 = seen.length;
        const got = await p.evaluate(async (u) => (await fetch(u)).text(), cut);
        await ctx.unroute(isCut);
        await p.waitForTimeout(500); // the worker checks the answer after passing it on
        if (got !== '{"cut":') fail(`the cut answer reached the page as ${JSON.stringify(got.slice(0, 40))}`);
        if (!seen.slice(from0).some((r) => r.sw && r.url.split('?')[0] === cut)) fail('the cut answer did not come through the service worker');
        const wrong = await cached();
        if (wrong.length) fail(`a wrong answer was cached: ${wrong.join(', ')}`);
        const n = await p.evaluate(() => window.khmerophonApp.loads);
        await p.locator(`label[for="model-pick-${otherModel}"]`).click();
        await p.waitForFunction((x) => window.khmerophonApp.loads > x, n, { timeout: 90_000 });
        await readyIn(p);
        const t0 = Date.now();
        let after = await cached();
        while (after.length < urls.length && Date.now() - t0 < 20_000) { await p.waitForTimeout(250); after = await cached(); }
        if (after.length !== urls.length) fail(`cached after the load: ${after.length} of ${urls.length} files`);
        const marks = await p.evaluate(async (us) => {
          const out = [];
          for (const name of await caches.keys()) {
            if (!name.startsWith('khmerophon-')) continue;
            for (const u of us) { const r = await (await caches.open(name)).match(u); if (r) out.push(r.headers.get('X-Khmerophon-Kept')); }
          }
          return out;
        }, urls);
        if (marks.some((m) => m !== 'on-demand')) fail(`cached without the on-demand mark: ${JSON.stringify(marks)}`);
        // offline: a reload starts on the picked model, its files from the offline copy (none from the network)
        await ctx.setOffline(true);
        const from = seen.length;
        await p.reload({ waitUntil: 'load' });
        await readyIn(p);
        const kept = await p.evaluate(() => window.khmerophonApp.engine());
        if (kept.model !== otherModel) fail(`after the offline reload: ${JSON.stringify(kept)}`);
        const fetched = seen.slice(from).filter((r) => r.sw && urls.includes(r.url.split('?')[0]));
        if (fetched.length) fail(`fetched from the network although cached: ${fetched.map((r) => r.url).join(', ')}`);
        const field = p.locator('#sing');
        await field.click();
        await field.pressSequentially('nh tv psar', { delay: 70 });
        const best = await bestIn(p, 'nh tv psar');
        if (best !== KHMER) fail(`#1 on the ${otherModel} model offline: "${best}"`);
        return { model: otherModel, cached: after.length, wrongAnswerCached: false, best };
      } finally {
        await ctx.setOffline(false).catch(() => {});
        await ctx.close();
      }
    });

    await check('new engine: commit / hide during #1, k = 1', async () => {
      // the new engine's worker, spoken to directly: a commit or a hidden page while the #1 of a 9-word buffer runs
      // (its finished chunk is still being computed) leaves the caches empty (S-6); typed again, they fill; k = 1
      // with an abbreviation gives 1 candidate (L-2)
      const worker = readdirSync(join(web, 'dist/assets')).find((f) => /^engine2-worker-.*\.js$/.test(f));
      if (!worker) fail('no engine2 worker in dist/assets');
      const ctx = await engineContext();
      const p = await ctx.newPage();
      watch(p, 'engine2 worker');
      try {
        await p.goto(new URL('index.html?manual=1#parity', appUrl).href, { waitUntil: 'load' });
        await readyIn(p); // the page's own model first: one fetch per file at a time
        const r = await p.evaluate(async ({ workerUrl, modelUrl }) => {
          const w = new Worker(workerUrl, { type: 'module', name: 'e2e-engine2' });
          const seen = [];
          let wake = () => {};
          w.onmessage = (e) => { seen.push(e.data); wake(); };
          const until = (pred, ms = 60_000) => new Promise((resolve, reject) => {
            const t = setTimeout(() => reject(new Error('timed out waiting for the engine2 worker')), ms);
            const look = () => { const m = seen.find(pred); if (m) { clearTimeout(t); wake = () => {}; resolve(m); } else wake = look; };
            look();
          });
          let req = 1000;
          const call = async (op, args) => {
            const id = ++req;
            w.postMessage({ type: 'call', req: id, call: { op, args } });
            const m = await until((x) => (x.type === 'result' || x.type === 'failed') && x.req === id);
            if (m.type === 'failed') throw new Error(m.message);
            return m.value;
          };
          try {
            w.postMessage({ type: 'load', modelUrl, settings: {}, runtime: false });
            const l = await until((x) => x.type === 'loaded' || x.type === 'loadFailed', 120_000);
            if (l.type === 'loadFailed') throw new Error(l.message);
            const out = {};
            w.postMessage({ type: 'commit' }); // the warm-up's chunks go
            w.postMessage({ type: 'update', text: 'nh jg tv sala rean jea muy mit pheak' });
            w.postMessage({ type: 'commit' });
            await call('greedy', { text: 'nh' }); // queued after the #1 work
            out.afterCommit = await call('cacheInfo', {});
            w.postMessage({ type: 'update', text: 'thngai nis nh rovul nas min ban tv tver kar' });
            w.postMessage({ type: 'forget' });
            await new Promise((res) => setTimeout(res, 600)); // past the 200 ms top-5 pause: that top-5 stores nothing
            await call('greedy', { text: 'nh' });
            out.afterHidden = await call('cacheInfo', {});
            w.postMessage({ type: 'update', text: 'sok sabay te' });
            await until((x) => x.type === 'top5' && x.text === 'sok sabay te');
            out.typedAgain = await call('cacheInfo', {});
            out.k1 = await call('direct', { text: 'nh aba', settings: { k: 1 } });
            out.k1alone = await call('direct', { text: 'aba', settings: { k: 1 } });
            out.k5 = await call('direct', { text: 'nh aba' });
            return out;
          } finally {
            w.terminate();
          }
        }, { workerUrl: new URL(`assets/${worker}`, siteUrl).href, modelUrl: new URL('models/akkhara-mini/', siteUrl).href });
        const zero = (c) => c && c.chunks === 0 && c.sources === 0;
        if (!zero(r.afterCommit)) fail(`cache after a commit during the #1: ${JSON.stringify(r.afterCommit)}`);
        if (!zero(r.afterHidden)) fail(`cache after hiding during the #1: ${JSON.stringify(r.afterHidden)}`);
        if (!(r.typedAgain?.chunks >= 1)) fail(`cache when typing again: ${JSON.stringify(r.typedAgain)}`);
        if (r.k1.length !== 1 || r.k1[0] !== r.k5[0]) fail(`k = 1 with an abbreviation: ${JSON.stringify(r.k1)} (k 5: ${JSON.stringify(r.k5)})`);
        if (JSON.stringify(r.k1alone) !== '["aba"]') fail(`k = 1, abbreviation alone: ${JSON.stringify(r.k1alone)}`);
        if (r.k5.length !== 5) fail(`k = 5 with an abbreviation: ${JSON.stringify(r.k5)}`);
        return r;
      } finally {
        await ctx.close();
      }
    });

    await check('A/B view', async () => {
      const ctx = await engineContext();
      const p = await ctx.newPage();
      watch(p, 'A/B view');
      try {
        await p.goto(appUrl, { waitUntil: 'load' });
        await readyIn(p);
        const url0 = p.url();
        await p.locator('#panel a[href="#ab"]').click();
        await p.waitForFunction(() => document.body.dataset.view === 'ab' && Boolean(window.khmerophonAb), null, { timeout: 10_000 });
        if (new URL(p.url()).hash !== '#ab' || new URL(p.url()).pathname !== new URL(url0).pathname) fail(`A/B url: ${p.url()}`);
        const note = await p.locator('#ab-note').textContent();
        if (!kvInBuild && !/no KV-cache model/.test(note)) fail('the view does not say the KV model is missing');
        await p.locator('#ab-run').click();
        await p.waitForFunction(() => ['done', 'error'].includes(window.khmerophonAb.state), null, { timeout: 240_000 });
        const hook = await p.evaluate(() => ({ state: window.khmerophonAb.state, error: window.khmerophonAb.error,
          sides: window.khmerophonAb.sides, workers: window.khmerophonAb.workers(), kv: window.khmerophonAb.kvInBuild }));
        if (hook.state !== 'done') fail(`A/B run: ${hook.error}`);
        // owner E-6: A = original model, B = KV-cache model, one engine; without a KV model only A runs
        const models = hook.sides.map((x) => x.model).join(' ');
        if (models !== (kvInBuild ? 'original kv' : 'original') || !hook.sides.every((x) => x.engine === 'new')) fail(`sides: ${JSON.stringify(hook.sides)}`);
        if (!hook.sides.every((x) => x.quickP50 > 0 && x.top5P50 > 0)) fail(`timings: ${JSON.stringify(hook.sides)}`);
        if (hook.workers !== 0) fail(`${hook.workers} A/B engine(s) still running after the run`);
        const tables = await p.locator('#ab-out .data-table').count();
        const chart = await p.locator('#ab-out svg.ab-chart rect').count();
        if (tables < 2 || chart < 4 * hook.sides.length) fail(`results: ${tables} tables, ${chart} bars`);
        await p.screenshot({ path: join(args.shots, 'desktop-ab-light.png'), fullPage: true });
        out.screenshots.push(relative(web, join(args.shots, 'desktop-ab-light.png')));
        // leaving mid-run stops both engines (views rule)
        await p.locator('#ab-run').click();
        await p.waitForFunction(() => window.khmerophonAb.workers() > 0, null, { timeout: 10_000 });
        await p.getByRole('link', { name: 'Playground', exact: true }).first().click();
        await p.waitForFunction(() => document.body.dataset.view === 'playground', null, { timeout: 10_000 });
        await p.waitForFunction(() => window.khmerophonAb.workers() === 0, null, { timeout: 5_000 })
          .catch(() => fail('the A/B engines kept running outside the view'));
        const loads = await p.evaluate(() => window.khmerophonApp.loads);
        if (loads !== 1) fail(`the playground model loaded ${loads} times`);
        return { sides: hook.sides, kv: hook.kv };
      } finally {
        await ctx.close();
      }
    });

    await check('landing', async () => {
      const saveShot = (p, name) => {
        const path = join(args.shots, `${name}.png`);
        out.screenshots.push(relative(web, path));
        return p.screenshot({ path });
      };
      out.landing = await landingStep({ browser, siteUrl, watchContext, watch, fail, saveShot });
      return out.landing;
    });

    {
      const saveShot = (p, name) => {
        const path = join(args.shots, `${name}.png`);
        out.screenshots.push(relative(web, path));
        return p.screenshot({ path });
      };
      out.docs = await docsChecks({ browser, siteUrl, watchContext, watch, fail, check, saveShot });
    }

    await check('old addresses', async () => {
      // no service worker here: the redirects are the pages' own (the offline copy is checked by "landing offline")
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block', colorScheme: 'light' });
      await watchContext(ctx);
      const p = await ctx.newPage();
      watch(p, 'old addresses');
      const app = new URL(appUrl).pathname;
      const at = (u) => `${new URL(u).pathname}${new URL(u).search}${new URL(u).hash}`;
      const view = () => p.waitForFunction(() => document.body.dataset.view ?? null, null, { timeout: 30_000 }).then((h) => h.jsonValue());
      try {
        const got = {};
        await p.goto(new URL('?from=e2e#licences', siteUrl).href, { waitUntil: 'load' }); // a view's hash at the root
        await p.waitForURL((u) => u.pathname === app, { timeout: 30_000 });
        got.hash = { url: at(p.url()), view: await view() };
        if (got.hash.url !== `${app}?from=e2e#licences` || got.hash.view !== 'licences') fail(`#licences at the root: ${JSON.stringify(got.hash)}`);
        // a tab of the old playground: its history entry at the root holds the view it was in; the update's reload
        for (const [v, want] of [['collect', `${app}#collect`], ['playground', app]]) {
          await p.goto(siteUrl, { waitUntil: 'load' });
          if (new URL(p.url()).pathname !== base) fail(`the root did not stay the landing: ${p.url()}`);
          await p.evaluate((khView) => history.replaceState({ khView }, ''), v);
          await p.reload({ waitUntil: 'load' });
          await p.waitForURL((u) => u.pathname === app, { timeout: 30_000 });
          got[v] = { url: at(p.url()), view: await view() };
          if (got[v].url !== want || got[v].view !== v) fail(`old playground tab (${v}) reloading at the root: ${JSON.stringify(got[v])}`);
        }
        await p.goto(new URL('#faq', siteUrl).href, { waitUntil: 'load' }); // the landing's own anchor stays
        await p.waitForTimeout(500);
        got.anchor = at(p.url());
        if (got.anchor !== `${base}#faq` || !(await p.locator('body.home').count())) fail(`#faq at the root: ${got.anchor}`);
        return got;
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

    await check('licences offline', async () => {
      await page.locator('.credits').getByRole('link', { name: 'Licences', exact: true }).click();
      await page.waitForFunction(() => document.body.dataset.view === 'licences'
        && (document.getElementById('licences-table')?.offsetParent ?? null) !== null, null, { timeout: 10_000 });
      const lucide = page.locator('details.lic-text[data-file="licences/lucide-LICENSE.txt"]');
      await lucide.locator('summary').click();
      await page.waitForFunction(() => ['ready', 'error'].includes(document.querySelector('details.lic-text[data-file="licences/lucide-LICENSE.txt"]')
        ?.dataset.state ?? ''), null, { timeout: 10_000 });
      const got = await lucide.evaluate((e) => ({ state: e.dataset.state, isc: e.querySelector('pre').textContent.includes('ISC License') }));
      if (got.state !== 'ready' || !got.isc) fail(`Lucide licence offline: ${JSON.stringify(got)}`);
      await page.getByRole('link', { name: 'Playground', exact: true }).first().click();
      await page.waitForFunction(() => document.body.dataset.view === 'playground', null, { timeout: 5_000 });
      return got;
    });

    await check('landing offline', async () => {
      const p = await context.newPage();
      watch(p, 'landing offline');
      try {
        await p.goto(new URL('home.html', siteUrl).href, { waitUntil: 'load' }); // the landing's old address
        await p.waitForURL((u) => u.pathname === base, { timeout: 30_000 });
        await p.waitForLoadState('load');
        if (!(await p.evaluate(() => navigator.serviceWorker.controller !== null))) fail('the landing is not served by the offline copy');
        const input = p.locator('#chat-input');
        await input.click();
        await input.pressSequentially('nh tv psar', { delay: 60 });
        await p.waitForFunction(() => {
          const row = document.getElementById('chat-sugg');
          return row?.dataset.for === 'nh tv psar' && row.dataset.kind === 'top5';
        }, null, { timeout: 60_000 });
        const best = await p.locator('#chat-sugg button[data-text]').first().getAttribute('data-text');
        if (best !== KHMER) fail(`offline landing demo #1: "${best}"`);
        return { best };
      } finally {
        await p.close();
      }
    });

    await check('parity page offline', async () => {
      const p = await context.newPage();
      watch(p, 'parity.html');
      await p.goto(new URL('parity.html?manual=1', siteUrl).href, { waitUntil: 'load' }); // the old address
      await p.waitForURL((u) => u.pathname === new URL(appUrl).pathname && u.search === '?manual=1' && u.hash === '#parity', { timeout: 30_000 });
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

    await landingUpdateChecks({
      check, siteUrl, appUrl, distA, distB, serve, watch, fail,
      saveShot: (p, name) => {
        const path = join(args.shots, `${name}.png`);
        out.screenshots.push(relative(web, path));
        return p.screenshot({ path });
      },
      newContext: async () => {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'allow', colorScheme: 'light' });
        await watchContext(ctx);
        return ctx;
      },
    });

    await deployChecks({
      check, siteUrl, appUrl, distA, distB, serve, stopServer, watch, fail, out,
      onDemand: kvInBuild ? { model: otherModel, urls: MODELS[otherModel].files.map((f) => new URL(`models/${MODELS[otherModel].dir}/${f}`, siteUrl).href) } : null,
      shots: args.shots, noteShot: (path) => out.screenshots.push(relative(web, path)),
      newContext: async () => {
        const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'allow', colorScheme: 'light' });
        await watchContext(ctx);
        return ctx;
      },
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
  if (out.deploy?.emptyPage) {
    lines.push(`Deploy A ${out.deploy.versionA} -> B ${out.deploy.versionB}: an empty page ran B after ` +
      `${out.deploy.emptyPage.automaticReloads} automatic reload (${(out.deploy.emptyPage.bMs / 1000).toFixed(1)} s after the visit).`, '');
  }
  if (out.landing) {
    const w = out.landing.weight;
    lines.push(`Landing before the demo: JS + CSS ${(w.code / 1000).toFixed(1)} KB gzip (${w.codeFiles.join(', ')}), HTML ${(w.html / 1000).toFixed(1)} KB gzip, `
      + `fonts ${(w.fonts / 1000).toFixed(1)} KB, ${w.files} requests; CLS ${out.landing.cls}; ${out.landing.claims} examples checked against the engine.`, '');
  }
  if (out.docs?.sizes) {
    const z = out.docs.sizes;
    lines.push(`Docs: ${out.docs.pages} pages, ${out.docs.links} same-origin links checked; gzip JS ${(z.js / 1000).toFixed(1)} KB, CSS `
      + `${(z.css / 1000).toFixed(1)} KB (shared by every page), HTML ${(z.htmlMin / 1000).toFixed(1)}–${(z.htmlMax / 1000).toFixed(1)} KB a page `
      + `(${(z.htmlTotal / 1000).toFixed(1)} KB for all ${z.htmlFiles}); none of it in the offline copy.`, '');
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
