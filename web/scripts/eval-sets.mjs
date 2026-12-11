#!/usr/bin/env node
/**
 * Accuracy of the web engine on any TSV files (columns sing, expected), in the built site's engine worker, under one
 * or more engine settings. Made for the word lists (docs/ENGINE.md §2.16): the same rows with the lists off and on.
 *
 *   node scripts/eval-sets.mjs --tsv owner=/path/rows.tsv --tsv dict=/path/dict.tsv \
 *        --variant 'off={"englishWords":"off","preferred":false}' --variant 'a={"englishWords":"first"}'
 *   node scripts/eval-sets.mjs --no-build ...      # use the existing dist/
 *   node scripts/eval-sets.mjs --model original ...  # the original model (default: the build's default)
 *   node scripts/eval-sets.mjs --out out/eval-sets.json ...   # every row's result (default: out/eval-sets.json)
 *
 * Each row is typed on a fresh engine exactly like tools/model/eval.py (the parity view's eval call), and scored like
 * eval.py: subscript ta ្ត and subscript da ្ដ count as equal (same_looking, owner 2026-12-05). The first variant is the
 * baseline: for every other one the rows it gains and loses (top-1, top-5) are listed. TSV files are read from disk and
 * handed to the page; nothing is fetched from another origin (a request there fails the run). The rows can be private
 * (the owner's): they stay on this machine, and --out goes under web/out/ (git-ignored) unless told otherwise.
 *
 * Exit: 0 = done (whatever the accuracy); 1 = a page error or a foreign request; 2 = error.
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
    tsv: { type: 'string', multiple: true },
    variant: { type: 'string', multiple: true },
    'no-build': { type: 'boolean', default: false },
    model: { type: 'string' },
    out: { type: 'string', default: join(web, 'out/eval-sets.json') },
    headed: { type: 'boolean', default: false },
  },
});
if (!args.tsv?.length) throw new Error('give at least one --tsv name=path');
if (args.model !== undefined && !['original', 'kv'].includes(args.model)) throw new Error('--model must be original or kv');

const named = (spec, what) => {
  const i = spec.indexOf('=');
  if (i < 1) throw new Error(`${what} "${spec}": expected name=value`);
  return [spec.slice(0, i), spec.slice(i + 1)];
};
const sets = args.tsv.map((s) => {
  const [name, path] = named(s, '--tsv');
  return { name, path: resolve(path), text: readFileSync(resolve(path), 'utf8') };
});
const variants = (args.variant?.length ? args.variant : ['default={}']).map((s) => {
  const [name, json] = named(s, '--variant');
  return { name, settings: JSON.parse(json) };
});

/** eval.py same_looking(): subscript ta and subscript da look the same and count as equal. */
const sameLooking = (s) => s.replaceAll('្ដ', '្ត');

function score(rows) {
  let top1 = 0;
  let top5 = 0;
  let quick = 0;
  const out = rows.map((r) => {
    const exp = sameLooking(r.expected);
    const t1 = sameLooking(r.top1) === exp;
    const t5 = r.candidates.some((c) => sameLooking(c) === exp);
    const q = sameLooking(r.quick) === exp;
    top1 += +t1; top5 += +t5; quick += +q;
    return { line: r.line, sing: r.sing, expected: r.expected, top1: r.top1, quick: r.quick, candidates: r.candidates,
      top1_ok: t1, top5_ok: t5, quick_ok: q };
  });
  return { summary: { rows: rows.length, top1, top5, quick }, rows: out };
}

async function main() {
  if (!args['no-build']) {
    console.error('[eval-sets] vite build');
    await build({ root: web, logLevel: 'warn' });
  } else if (!existsSync(join(web, 'dist/playground/index.html'))) {
    throw new Error('dist/ has no playground/index.html: run without --no-build (or npm run build)');
  }
  const sw = readFileSync(join(web, 'dist/sw.js'), 'utf8');
  const precache = sw.slice(sw.indexOf('const PRECACHE = ['), sw.indexOf('const ON_DEMAND = ['));
  const buildDefault = precache.includes('"models/akkhara-mini-kv/encoder_model.int8.onnx"') ? 'kv' : 'original';
  const model = args.model ?? buildDefault;
  const server = await preview({ root: web, logLevel: 'warn', preview: { host: '127.0.0.1', port: 4175, strictPort: false, open: false } });
  const siteUrl = server.resolvedUrls?.local[0];
  if (!siteUrl) throw new Error('vite preview did not report a URL');
  const origin = new URL(siteUrl).origin;
  const browser = await chromium.launch({ headless: !args.headed });
  const context = await browser.newContext({ serviceWorkers: 'block' });
  await context.addInitScript(([m, d]) => {
    if (m === d) localStorage.removeItem('khmerophon.model'); else localStorage.setItem('khmerophon.model', m);
  }, [model, buildDefault]);
  const foreign = [];
  const pageErrors = [];
  await context.route((u) => !['data:', 'blob:'].includes(u.protocol) && u.origin !== origin, (route) => {
    foreign.push(route.request().url());
    return route.abort('blockedbyclient');
  });
  let exit = 0;
  const doc = { tool: 'web/scripts/eval-sets.mjs', model, scoring: 'same_looking (subscript ta = subscript da)', variants: [] };
  try {
    const page = await context.newPage();
    page.on('pageerror', (e) => pageErrors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') pageErrors.push(`console.error: ${m.text()}`); });
    await page.goto(new URL('playground/?manual=1#parity', siteUrl).href, { waitUntil: 'load' });
    await page.waitForFunction(() => window.khmerophonParity?.ready === true, null, { timeout: 30_000 });
    const context1 = { file: 'docs/eval/context.tsv', text: readFileSync(join(repo, 'docs/eval/context.tsv'), 'utf8') };
    for (const v of variants) {
      const entry = { name: v.name, settings: v.settings, sets: {} };
      for (const s of sets) {
        const t0 = Date.now();
        const res = await page.evaluate((o) => window.khmerophonParity.run(o),
          { realChat: { file: s.name, text: s.text }, context: context1, settings: v.settings, bench: null });
        entry.sets[s.name] = score(res.doc.real_chat.rows);
        entry.engineSettings = res.doc.settings;
        const m = entry.sets[s.name].summary;
        console.error(`[eval-sets] ${v.name} ${s.name}: top-1 ${m.top1}/${m.rows}, top-5 ${m.top5}/${m.rows}, greedy ${m.quick}/${m.rows} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
      }
      doc.variants.push(entry);
    }
  } finally {
    await browser.close();
    await new Promise((r) => server.httpServer.close(r));
  }

  // report: one table, then per variant the rows gained and lost against the first
  const head = ['| Set | Rows |', ...variants.map((v) => ` ${v.name} top-1 / top-5 / greedy |`)].join('');
  const lines = ['## Accuracy (web engine, ' + model + ' model; ្ត = ្ដ)', '', head,
    `|---|---|${variants.map(() => '---|').join('')}`];
  for (const s of sets) {
    const cells = doc.variants.map((e) => { const m = e.sets[s.name].summary; return ` ${m.top1} / ${m.top5} / ${m.quick} |`; });
    lines.push(`| ${s.name} | ${doc.variants[0].sets[s.name].summary.rows} |${cells.join('')}`);
  }
  const base = doc.variants[0];
  for (const e of doc.variants.slice(1)) {
    for (const s of sets) {
      const a = base.sets[s.name].rows;
      const b = e.sets[s.name].rows;
      const changed = b.map((r, i) => ({ r, was: a[i] })).filter(({ r, was }) => r.top1 !== was.top1
        || JSON.stringify(r.candidates) !== JSON.stringify(was.candidates) || r.quick !== was.quick);
      if (!changed.length) continue;
      lines.push('', `### ${s.name}: ${e.name} vs ${base.name} (${changed.length} rows changed)`, '',
        '| Line | Typed | Expected | Top-1 before -> after | Greedy before -> after | Top-5 before -> after |', '|---|---|---|---|---|---|');
      const mark = (ok) => (ok ? 'ok' : 'no');
      for (const { r, was } of changed) {
        lines.push(`| ${r.line} | ${r.sing} | ${r.expected} | ${was.top1} (${mark(was.top1_ok)}) -> ${r.top1} (${mark(r.top1_ok)}) | `
          + `${was.quick} (${mark(was.quick_ok)}) -> ${r.quick} (${mark(r.quick_ok)}) | ${mark(was.top5_ok)} -> ${mark(r.top5_ok)} |`);
      }
    }
  }
  console.log(lines.join('\n'));
  mkdirSync(dirname(resolve(args.out)), { recursive: true });
  writeFileSync(resolve(args.out), JSON.stringify(doc, null, 1));
  console.error(`[eval-sets] rows written to ${resolve(args.out)}`);
  if (foreign.length) { console.error(`[eval-sets] FAIL: ${foreign.length} request(s) to another origin`); exit = 1; }
  if (pageErrors.length) { console.error(`[eval-sets] FAIL: page errors:\n  ${pageErrors.join('\n  ')}`); exit = 1; }
  process.exit(exit);
}

main().catch((e) => {
  console.error(`[eval-sets] ${e instanceof Error ? e.stack : e}`);
  process.exit(2);
});
