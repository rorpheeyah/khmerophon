#!/usr/bin/env node
/**
 * Headless-browser parity test: the web engine (built site, headless Chromium) vs the Python port.
 *
 *   npm run parity:refs                             # Python references (needs tools/model/.venv)
 *   npm run parity                                  # vite build, then compare with every reference found
 *   npm run parity -- --ref a.json --ref b.json     # explicit references (eval.json shape)
 *   npm run parity -- --no-build                    # use the existing dist/
 *   npm run parity -- --bench 0                     # skip the per-key timing (default: 5 passes)
 *   npm run parity -- --strict                      # real model: also fail on greedy / top-5 differences
 *   npm run parity -- --key-delay 120               # UI-path check: ms between keys (0 = skip the check)
 *   npm run parity -- --model kv                    # the KV-cache model (the build must have it: KHMEROPHON_KV=1)
 *   npm run parity -- --model original              # the original model (picked in the page, as a visitor would)
 *
 * Model: by default the build's default model (vite.config.ts: the KV-cache export whenever the build has it, read
 * from dist/sw.js), which the page then loads with nothing stored; --model picks one and stores it in the page
 * (localStorage khmerophon.model), as the Engine panel would.
 *
 * References (default: those that exist):
 *   ../tools/model/out/eval.json      eval.py, original model, docs/eval/*.tsv       (required for --model original)
 *   out/eval-stress.json              eval.py, original model, parity/stress.tsv + context.tsv
 *   ../tools/model/out/eval-kv.json   eval.py --model <KV folder>, docs/eval/*.tsv   (required for --model kv; top-1
 *   out/eval-kv-stress.json           eval.py --model <KV folder>, stress.tsv        gated, the rest reported)
 *   out/eval-fake.json, out/eval-fake-b3c4.json   parity/fake_reference.py: fake model, two settings
 *   (parity/make_refs.sh writes them all)
 *
 * For each reference, its TSV files (repo-relative) are typed in the browser with its settings (beams,
 * k, chunk_words), exactly like eval.py, on the same model files (SHA-256 checked), with the owner's word lists off
 * (docs/ENGINE.md §2.16: eval.py has none, so an entry the owner adds never fails this check). The per-key timing
 * runs apart, with the app's settings (word lists on).
 * Gates:
 *   fake model  every field must be identical (top-1, greedy #1, top-5 list, segments, summary): the
 *               engine's logic, independent of ONNX Runtime kernels
 *   real model  top-1 must be identical (docs/PLAN.md W1). Greedy #1 / top-5 differences are listed as
 *               kernel numerics (ONNX Runtime wasm vs native CPU); --strict makes them fail too
 * The eval runs in the parity view (playground/#parity, reached through the old address parity.html?manual=1,
 * which redirects) in the page's engine worker, on the model the page loaded.
 * UI path: the eval sentences are typed key by key through a second EngineClient (its own worker, the app's
 * typing loop and top-5 pause); the top-5 after the pause must equal a direct engine's (gated).
 * Every network request of the pages is recorded; a request to another origin is blocked and fails the run.
 *
 * Exit: 0 = pass; 1 = a gated mismatch, a foreign request or a page error; 2 = error.
 * Writes the browser results to out/parity.json (gitignored).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { build, preview } from 'vite';

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repo = resolve(web, '..');
const MODEL_FILES = ['encoder.int8.onnx', 'decoder.int8.onnx', 'tokenizer.json', 'abbreviations.tsv'];
/** The Python references know no word lists (docs/ENGINE.md §2.16): compared with them off. */
const NO_LISTS = { englishWords: 'off', preferred: false };

const { values: args } = parseArgs({
  options: {
    ref: { type: 'string', multiple: true },
    'no-build': { type: 'boolean', default: false },
    bench: { type: 'string', default: '5' },
    out: { type: 'string', default: join(web, 'out/parity.json') },
    headed: { type: 'boolean', default: false },
    strict: { type: 'boolean', default: false },
    'key-delay': { type: 'string', default: '120' },
    engine: { type: 'string', default: 'new' },
    model: { type: 'string' }, // default: the build's default model
  },
});
// one engine since step E3 (src/engine2); --engine new is still accepted, the port (old) is gone
if (args.engine !== 'new') throw new Error(`--engine ${args.engine}: the only engine is "new" (the port was deleted in step E3)`);
if (args.model !== undefined && !['original', 'kv'].includes(args.model)) {
  throw new Error('--model must be original or kv');
}
// asked for the KV model: the build must have it (vite.config.ts KHMEROPHON_KV=1 fails the build without its files)
if (args.model === 'kv') process.env.KHMEROPHON_KV = '1';
/** The references for a model: the first is required, the others are used when they exist. */
const refsFor = (model) => {
  if (args.ref?.length) return args.ref.map((p) => resolve(p));
  const all = model === 'kv'
    ? [join(repo, 'tools/model/out/eval-kv.json'), join(web, 'out/eval-kv-stress.json'), // eval.py --model <kv folder>
      join(web, 'out/eval-fake.json'), join(web, 'out/eval-fake-b3c4.json')]
    : [join(repo, 'tools/model/out/eval.json'), join(web, 'out/eval-stress.json'),
      join(web, 'out/eval-fake.json'), join(web, 'out/eval-fake-b3c4.json')];
  return all.filter((p, i) => i === 0 || existsSync(p));
};
const benchRepeat = Number(args.bench);

class UsageError extends Error {}

/** JSON with object keys sorted, so two results compare by value (Python writes sort_keys=True). */
function canon(x) {
  if (Array.isArray(x)) return x.map(canon);
  if (x && typeof x === 'object') return Object.fromEntries(Object.keys(x).sort().map((k) => [k, canon(x[k])]));
  return x;
}
const same = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));
const cell = (s) => (s === '' ? '(empty)' : String(s).replaceAll('|', '\\|'));
const yn = (ok) => (ok ? 'yes' : '**NO**');
const ms = (x) => (Number.isFinite(x) ? x.toFixed(1) : 'n/a');

function readRef(path) {
  if (!existsSync(path)) {
    throw new UsageError(`${path} not found. Make it with:\n  bash tools/model/run_eval.sh --json ${relative(repo, path)}`);
  }
  const ref = JSON.parse(readFileSync(path, 'utf8'));
  for (const k of ['model', 'settings', 'real_chat', 'context']) if (!(k in ref)) throw new UsageError(`${path}: no "${k}"`);
  const s = ref.settings;
  if (s.max_in !== 160 || s.max_out !== 160 || s.punct !== '!",.?') {
    throw new UsageError(`${path}: max_in/max_out/punct differ from the app (${s.max_in}/${s.max_out}/${s.punct})`);
  }
  return ref;
}

/**
 * Row-by-row comparison. Returns the table lines, counts per field, and the problems split into
 * gated (fail the run) and numeric (reported; gated only with --strict or for the fake model).
 */
function compareSection(name, py, br, exact) {
  const n = { rows: 0, top1: 0, quick: 0, top5: 0, segments: 0 };
  const table = [];
  const gated = [];
  const numeric = [];
  if (py.rows.length !== br.rows.length) {
    gated.push(`${name}: row count differs: Python ${py.rows.length}, browser ${br.rows.length}`);
    return { n, table, gated, numeric };
  }
  for (let i = 0; i < py.rows.length; i++) {
    const p = py.rows[i];
    const b = br.rows[i];
    if (p.line !== b.line || p.sing !== b.sing) {
      gated.push(`${name}: row ${i} is a different input (Python line ${p.line} "${p.sing}", browser line ${b.line} "${b.sing}")`);
      continue;
    }
    const t1 = p.top1 === b.top1;
    const q = p.quick === b.quick;
    const t5 = same(p.candidates, b.candidates);
    const sg = same(p.segments, b.segments);
    n.rows++; n.top1 += +t1; n.quick += +q; n.top5 += +t5; n.segments += +sg;
    const where = `${name}:${p.line} \`${p.sing}\``;
    if (!t1) gated.push(`${where}: top-1 differs`);
    const other = [!q && 'greedy #1', !t5 && 'top-5 list', !sg && 'segments'].filter(Boolean);
    if (other.length) (exact ? gated : numeric).push(`${where}: ${other.join(', ')} differ`);
    table.push(`| ${name}:${p.line} | ${cell(p.sing)} | ${cell(p.top1)} | ${cell(b.top1)} | ${yn(t1)} | ${yn(q)} | ${yn(t5)} | ${yn(sg)} |`);
    if (!t5) table.push(`|  | top-5 Python: ${cell(p.candidates.join(' / '))} | browser: ${cell(b.candidates.join(' / '))} | | | | | |`);
    if (!q) table.push(`|  | greedy Python: ${cell(p.quick)} | browser: ${cell(b.quick)} | | | | | |`);
  }
  // summaries: all fields for the fake model; the top-1 fields for the real model
  const keys = exact ? Object.keys(py.summary) : ['rows', 'top1', 'expected_chars', 'top1_edits', 'cer_top1'];
  const diff = keys.filter((k) => !same(py.summary[k], br.summary[k]));
  if (diff.length) {
    gated.push(`${name}: summary differs in ${diff.map((k) => `${k} (Python ${py.summary[k]}, browser ${br.summary[k]})`).join(', ')}`);
  }
  return { n, table, gated, numeric };
}

async function main() {
  for (const f of MODEL_FILES) {
    if (!existsSync(join(web, 'public/models/akkhara-mini', f))) {
      throw new UsageError(`web/public/models/akkhara-mini/${f} is missing: run "npm run model" in web/ first`);
    }
  }
  if (!args['no-build']) {
    console.error('[parity] vite build');
    await build({ root: web, logLevel: 'warn' });
  } else if (!existsSync(join(web, 'dist/parity.html')) || !existsSync(join(web, 'dist/playground/index.html'))) {
    throw new UsageError('dist/ has no playground/index.html or parity.html: run without --no-build (or npm run build)');
  }
  // the build's default model: the one its offline copy precaches (vite.config.ts)
  const sw = readFileSync(join(web, 'dist/sw.js'), 'utf8');
  const precache = sw.slice(sw.indexOf('const PRECACHE = ['), sw.indexOf('const ON_DEMAND = ['));
  const buildDefault = precache.includes('"models/akkhara-mini-kv/encoder_model.int8.onnx"') ? 'kv' : 'original';
  const model = args.model ?? buildDefault;
  if (model === 'kv' && !existsSync(join(web, 'dist/models/akkhara-mini-kv/decoder_model_merged.int8.onnx'))) {
    throw new UsageError('dist/ has no KV-cache model: build with KHMEROPHON_KV=1 (bash tools/model/run_export.sh, npm run model)');
  }
  console.error(`[parity] model: ${model}${model === buildDefault ? ' (the build\'s default)' : ` (picked; the build's default is ${buildDefault})`}`);
  const references = refsFor(model).map((p) => ({ path: p, doc: readRef(p) }));
  const server = await preview({ root: web, logLevel: 'warn', preview: { host: '127.0.0.1', port: 4173, strictPort: false, open: false } });
  const siteUrl = server.resolvedUrls?.local[0];
  if (!siteUrl) throw new Error('vite preview did not report a URL');
  const origin = new URL(siteUrl).origin;
  console.error(`[parity] serving dist/ at ${siteUrl}`);

  const browser = await chromium.launch({ headless: !args.headed });
  const context = await browser.newContext({ serviceWorkers: 'block' }); // cold load: no offline copy in the way
  // the model the page starts with: nothing stored = the build's default; else stored by name, as the Engine panel
  // does (engine/client.ts storedChoice / storeChoice)
  await context.addInitScript(([m, d]) => {
    if (m === d) localStorage.removeItem('khmerophon.model'); else localStorage.setItem('khmerophon.model', m);
  }, [model, buildDefault]);
  const requests = [];
  const foreign = [];
  const pageErrors = [];
  context.on('request', (r) => requests.push({ url: r.url(), type: r.resourceType() }));
  // block (and record) anything that is not our own origin; data: and blob: never reach the network
  await context.route((u) => !['data:', 'blob:'].includes(u.protocol) && u.origin !== origin, (route) => {
    foreign.push(route.request().url());
    return route.abort('blockedbyclient');
  });
  const watch = (page, label) => {
    page.on('pageerror', (e) => pageErrors.push(`${label}: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') pageErrors.push(`${label}: console.error: ${m.text()}`); });
  };

  let exit = 0;
  const report = [];
  const results = [];
  const summary = [];
  let benched = false;
  try {
    // 1. the parity view of the page, through the old address (a redirect that keeps the query)
    const page = await context.newPage();
    watch(page, 'playground/#parity');
    await page.goto(new URL('parity.html?manual=1', siteUrl).href, { waitUntil: 'load' });
    await page.waitForURL((u) => u.pathname === new URL('playground/', siteUrl).pathname && u.search === '?manual=1' && u.hash === '#parity',
      { timeout: 30_000 });
    await page.waitForFunction(() => window.khmerophonParity?.ready === true, null, { timeout: 30_000 });

    for (const ref of references) {
      const s = ref.doc.settings;
      const file = (rel) => ({ file: rel, text: readFileSync(resolve(repo, rel), 'utf8') });
      const opts = {
        realChat: file(ref.doc.real_chat.file),
        context: file(ref.doc.context.file),
        settings: { beams: s.beams, k: s.k, chunkWords: s.chunk_words, ...NO_LISTS },
        bench: null,
        ...(ref.doc.model.fake ? { fake: ref.doc.model.fake } : {}),
      };
      if (!ref.doc.model.fake && benchRepeat > 0 && !benched) { // per-key timing: the app's settings, word lists on
        benched = true;
        console.error(`[parity] per-key timing (${benchRepeat} passes, app settings with the word lists)`);
        const app = { beams: s.beams, k: s.k, chunkWords: s.chunk_words };
        const timed = await page.evaluate((o) => window.khmerophonParity.run(o), { ...opts, settings: app, bench: { repeat: benchRepeat } });
        results.push({ ref: 'per-key timing (word lists on)', ...timed });
      }
      console.error(`[parity] ${relative(repo, ref.path)}: typing ${ref.doc.real_chat.rows.length + ref.doc.context.rows.length} rows in the browser`);
      const res = await page.evaluate((o) => window.khmerophonParity.run(o), opts);
      results.push({ ref: relative(repo, ref.path), ...res });

      const fake = ref.doc.model.fake;
      const exact = Boolean(fake) || args.strict;
      const fileProblems = [];
      for (const [f, want] of Object.entries(ref.doc.model.sha256 ?? {})) {
        const got = res.doc.model.sha256[f];
        if (want !== got) fileProblems.push(`model file ${f} differs: Python ${want?.slice(0, 12)}, browser ${got?.slice(0, 12)}`);
      }
      const rc = compareSection('real_chat', ref.doc.real_chat, res.doc.real_chat, exact);
      const cx = compareSection('context', ref.doc.context, res.doc.context, exact);
      const gated = [...fileProblems, ...rc.gated, ...cx.gated];
      const numeric = [...rc.numeric, ...cx.numeric];
      if (gated.length) exit = 1;

      const tot = (k) => rc.n[k] + cx.n[k];
      const what = fake
        ? `fake model ${fake} (logic parity, every field gated)`
        : `onnxruntime ${ref.doc.runtime?.onnxruntime} CPU vs onnxruntime-web ${res.doc.runtime['onnxruntime-web']} wasm 1 thread (${args.strict ? 'every field gated: --strict' : 'top-1 gated'})`;
      report.push(`## Parity: ${relative(repo, ref.path)}`, '',
        `${what} · ${s.beams} beams, top-${s.k}, ${s.chunk_words}-word chunks · ` +
        `model files ${fileProblems.length ? '**differ**' : 'identical (SHA-256)'}`, '',
        '| Row | Romanized | Python top-1 | Browser top-1 | Top-1 | Greedy #1 | Top-5 list | Segments |',
        '|---|---|---|---|---|---|---|---|',
        ...rc.table, ...cx.table, '',
        `Totals: ${tot('rows')} rows · top-1 ${tot('top1')}/${tot('rows')} · greedy #1 ${tot('quick')}/${tot('rows')} · ` +
        `top-5 list ${tot('top5')}/${tot('rows')} · segments ${tot('segments')}/${tot('rows')} · ` +
        `${gated.length ? '**FAIL**' : 'PASS'}`);
      if (gated.length) report.push('', 'Gated mismatches:', ...gated.map((l) => `- ${l}`));
      if (numeric.length) report.push('', 'Not gated (ONNX Runtime wasm vs native kernel numerics; --strict to gate):', ...numeric.map((l) => `- ${l}`));
      report.push('');
      summary.push({ ref: relative(repo, ref.path), fake: fake ?? null, rows: tot('rows'), top1: tot('top1'),
        quick: tot('quick'), top5: tot('top5'), segments: tot('segments'), pass: gated.length === 0 });
    }

    // 2. the UI path: EngineClient + worker, key by key
    const keyDelay = Number(args['key-delay']);
    const firstReal = references.find((r) => !r.doc.model.fake);
    if (keyDelay > 0 && firstReal) {
      const sentences = [...firstReal.doc.real_chat.rows, ...firstReal.doc.context.rows].map((r) => r.sing);
      console.error(`[parity] UI path: typing ${sentences.length} sentences key by key through the worker (${keyDelay} ms per key)`);
      const sc = await page.evaluate(([xs, d]) => window.khmerophonParity.sessionCheck(xs, d), [sentences, keyDelay]);
      results.push({ ref: 'ui-path', session: sc });
      const bad = sc.rows.filter((r) => !r.same);
      if (bad.length) exit = 1;
      report.push('## UI path: EngineClient (model in a Web Worker), typed key by key', '',
        `${sc.rows.length} buffers, ${sc.keyDelayMs} ms between keys, ${model === 'kv' ? 'top-5 with no pause (new + KV default)' : 'top-5 after the 200 ms pause'} · ` +
        `worker load ${ms(sc.load.totalMs)} ms + warm-up ${ms(sc.load.warmupMs)} ms · ` +
        `top-5 equal to the direct engine: ${sc.rows.length - bad.length}/${sc.rows.length} ${bad.length ? '**FAIL**' : 'PASS'}`, '',
        '| Per key (this session) | Results | p50 / p95 ms |', '|---|---|---|',
        `| #1 (quick) | ${sc.latency.quick.n} | ${ms(sc.latency.quick.p50)} / ${ms(sc.latency.quick.p95)} |`,
        `| top-5 (${model === 'kv' ? 'every key, no pause' : 'after the pause'}) | ${sc.latency.top5.n} | ${ms(sc.latency.top5.p50)} / ${ms(sc.latency.top5.p95)} |`, '');
      for (const r of bad) report.push(`- \`${r.buffer}\`: worker ${r.top5.join(' / ')} vs direct ${r.direct.join(' / ')}`);
    }

    report.unshift(`Engine: src/engine2 · model: ${model}${model === buildDefault ? ' (the build\'s default)' : ' (picked)'}`, '',
      '## Summary', '', '| Reference | Model | Rows | Top-1 | Greedy #1 | Top-5 list | Segments | Result |',
      '|---|---|---|---|---|---|---|---|',
      ...summary.map((x) => `| ${x.ref} | ${x.fake ? `fake ${x.fake}` : model === 'kv' ? 'KV-cache int8' : 'original int8'} | ${x.rows} | ${x.top1}/${x.rows} | ` +
        `${x.quick}/${x.rows} | ${x.top5}/${x.rows} | ${x.segments}/${x.rows} | ${x.pass ? 'PASS' : '**FAIL**'} |`), '');

    // timing (first real-model run)
    const first = results.find((r) => r.bench) ?? results.find((r) => !r.doc.runtime.fake);
    if (first) {
      const l = first.load;
      report.push('## Speed (headless Chromium, ONNX Runtime Web wasm, 1 thread)', '', '| Measure | ms |', '|---|---|',
        `| load: fetch 4 model files${l.downloadBytes ? ' + ONNX Runtime .wasm' : ''} (cold, localhost) | ${ms(l.fetchMs)} |`,
        `| load: encoder + decoder sessions | ${ms(l.encoderSessionMs + l.decoderSessionMs)} |`,
        `| load: total | ${ms(l.totalMs)} |`);
      const b = first.bench;
      if (b) {
        report.push(
          `| letter key #1 (greedy), ${b.letter_quick.n} keys, p50 / p95 | ${ms(b.letter_quick.p50)} / ${ms(b.letter_quick.p95)} |`,
          `| letter key top-5 (beam), ${b.letter_top5.n} keys, p50 / p95 | ${ms(b.letter_top5.p50)} / ${ms(b.letter_top5.p95)} |`,
          `| space key #1, ${b.space_quick.n} keys, p50 / p95 | ${ms(b.space_quick.p50)} / ${ms(b.space_quick.p95)} |`,
          `| space key top-5, ${b.space_top5.n} keys, p50 / p95 | ${ms(b.space_top5.p50)} / ${ms(b.space_top5.p95)} |`,
          ...Object.entries(b.decoder_steps).map(([k, v]) => `| decoder call, batch ${k} (mean of ${v.calls}) | ${ms(v.mean_ms)} |`),
          ...(b.engine ? [
            `| engine: decoder path | ${b.engine.decoder_kind} |`,
            `| engine: encoder runs per timed key | ${b.engine.encoder_runs_per_key.toFixed(2)} |`,
            `| engine: ms per beam step outside the decoder call | ${b.engine.ms_outside_decoder_per_beam_step.toFixed(3)} |`,
            `| engine: typed-array bytes it allocates per decoder step | ${b.engine.bytes_per_decoder_step.toFixed(0)} |`,
            `| engine: first decoder steps reused (no call) | ${b.engine.first_steps_reused} |`,
            ...(l.verifyMs !== undefined ? [`| load: size + SHA-256 check of the model files | ${ms(l.verifyMs)} |`] : []),
          ] : []),
          '', `Per key: median of ${b.repeat} passes over ${b.sentences} real_chat sentences, top-5 on every key (method of tools/model/bench.py).`);
      }
      report.push('');
    }
  } finally {
    await browser.close();
    await new Promise((r) => server.httpServer.close(r));
  }

  // network log
  const byHost = new Map();
  for (const r of requests) {
    const u = new URL(r.url);
    const key = ['data:', 'blob:'].includes(u.protocol) ? u.protocol : u.origin;
    byHost.set(key, (byHost.get(key) ?? 0) + 1);
  }
  report.push('## Network log', '', '| Origin | Requests | Same-origin |', '|---|---|---|',
    ...[...byHost].map(([h, c]) => `| ${h} | ${c} | ${h === origin ? 'yes' : h === 'data:' || h === 'blob:' ? 'local (no network)' : '**NO**'} |`), '');
  const offOrigin = requests.filter((r) => { const u = new URL(r.url); return !['data:', 'blob:'].includes(u.protocol) && u.origin !== origin; });
  if (offOrigin.length || foreign.length) {
    exit = 1;
    report.push('Requests to other origins (blocked):', ...[...new Set([...foreign, ...offOrigin.map((r) => r.url)])].map((u) => `- ${u}`), '');
  } else report.push(`Only same-origin requests (${requests.length} in total).`, '');
  if (pageErrors.length) {
    exit = 1;
    report.push('## Page errors', '', ...pageErrors.map((e) => `- ${e}`), '');
  }

  console.log(report.join('\n'));
  mkdirSync(dirname(resolve(args.out)), { recursive: true });
  writeFileSync(resolve(args.out), `${JSON.stringify({ site: siteUrl, results, requests, foreign, pageErrors, exit }, null, 1)}\n`);
  console.error(`[parity] ${exit === 0 ? 'PASS' : 'FAIL'}; browser results in ${relative(process.cwd(), resolve(args.out))}`);
  return exit;
}

main().then((code) => process.exit(code), (e) => {
  console.error(`parity: ${e instanceof UsageError ? '' : 'error: '}${e instanceof Error ? (e instanceof UsageError ? e.message : e.stack) : e}`);
  process.exit(2);
});
