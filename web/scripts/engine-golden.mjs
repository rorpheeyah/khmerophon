#!/usr/bin/env node
/**
 * Golden cases for the engine contract (docs/ENGINE.md §6): what the port of the upstream engine answered, as data,
 * so the independently written engine (src/engine2) is checked against it through the same door the page uses.
 *
 * FROZEN: test/engine-golden.json was made by the port (src/engine/{tokenizer,model,live,ime,kt}.ts and its worker,
 * deleted in step E3). It cannot be made again, and this script refuses to overwrite it. A later intended output
 * change is a NEW fixture file (--out), with the owner's yes and a docs/BENCHMARKS.md row (ENGINE.md §6).
 *
 *   node scripts/engine-golden.mjs --check          # build, run again and compare with the fixture (exit 1 on a gated difference)
 *   node scripts/engine-golden.mjs --check --no-build   # use the existing dist/
 *   node scripts/engine-golden.mjs --check --model-url models/akkhara-mini-kv/ --gate top1   # the KV model (KHMEROPHON_KV=1 build)
 *   node scripts/engine-golden.mjs --out test/<new>.json  # write a NEW fixture from today's engine (owner's yes first)
 *
 * How: the built site (vite build + vite preview, base /khmerophon/), headless Chromium, the page
 * playground/?manual=1#parity (its CSP applies). The script starts its OWN engine worker from dist/assets/ and talks
 * the worker protocol of src/engine/protocol.ts to it, nothing else: 'load', then 'call' ops (encode, greedy, topK,
 * logProbsAfter, direct, eval) and the typing session ('settings', 'update' -> 'quick' / 'top5', 'commitBest').
 * The worker is dist/assets/engine2-worker-*.js (--worker <regex> picks another file).
 * Every request to another origin is blocked and fails the run, like npm run parity.
 *
 * A fixture is data, made only from one engine at default settings (+ one small settings section), on the
 * original int8 model in onnxruntime-web (wasm, 1 thread). No timings, no dates: two runs on the same sources
 * give the same bytes.
 *
 * --gate all   (default) every field of every section must be identical (floats exact; --tol 1e-5 only when
 *              comparing across machines: the batch-size effect of docs/ENGINE.md N-5 is about 4e-6)
 * --gate top1  for a different model (the KV export): tokenizer and fake-model sections exact, IME top-1 on
 *              >= 99% of rows (docs/PLAN.md W2); everything else is reported, not gated
 * --only ime_fake,tokenize   check only these sections (G-same-logic: --only ime_fake)
 * --check types the fixture's OWN inputs (text, k, beams, prefix, sing, settings), never today's eval files, so it
 * still works after those files change or the old engine is deleted (engine_sources then hash to null).
 * The owner's word lists (docs/ENGINE.md §2.16) are off in every call: the port had none, so this stays the check of
 * its contract whatever words the lists hold (the lists have their own e2e check and the eval in eval-sets.mjs).
 *
 * Exit: 0 = written / pass; 1 = gated difference, a foreign request or a page error; 2 = error.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { build, preview } from 'vite';

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** made by the port, which step E3 deleted: compared against, never rewritten */
const FROZEN = join(web, 'test/engine-golden.json');
const repo = resolve(web, '..');
const MODEL_FILES = ['encoder.int8.onnx', 'decoder.int8.onnx', 'tokenizer.json', 'abbreviations.tsv'];
/** The derived files the contract describes (their hashes go into the fixture: which code produced it). */
/** the sources a NEW fixture records the SHA-256 of (the frozen one names the port's, deleted in E3) */
const ENGINE_SOURCES = ['engine2/text.ts', 'engine2/vocab.ts', 'engine2/numerics.ts', 'engine2/net.ts', 'engine2/search.ts',
  'engine2/translator.ts', 'engine2/engine.ts', 'engine2/keys.ts', 'engine2/load.ts', 'engine2/engine2-worker.ts',
  'engine/typing-session.ts', 'engine/settings.ts'];
const FAKE = 'fnv1a-v1';
/** The port had no word lists: every call runs with them off (a row's own settings are added on top). */
const NO_LISTS = { englishWords: 'off', preferred: false };

const { values: args } = parseArgs({
  options: {
    'no-build': { type: 'boolean', default: false },
    check: { type: 'boolean', default: false },
    out: { type: 'string', default: FROZEN },
    'check-out': { type: 'string', default: join(web, 'out/engine-golden-check.json') },
    worker: { type: 'string', default: '^engine2-worker-[\\w-]+\\.js$' },
    'model-url': { type: 'string', default: 'models/akkhara-mini/' },
    gate: { type: 'string', default: 'all' },
    tol: { type: 'string', default: '0' },
    only: { type: 'string' },
    headed: { type: 'boolean', default: false },
  },
});
if (!['all', 'top1'].includes(args.gate)) throw new Error(`--gate must be all or top1, got ${args.gate}`);

// ---- cases ---------------------------------------------------------------------------------------------------
// Inputs only. Every expected value comes from the engine. Ids are stable names: add new cases at the end of a list.

const BASE25 = 'nh jg tv sala rean jea muy mit pheak nh haey yerng nham bay nov phteah bong srey thngai nis sok sabay nas haey ot'.split(' ');
const words = (n) => Array.from({ length: n }, (_, i) => BASE25[i % BASE25.length]).join(' ');

/** [id, text] -> encode */
const TOKENIZE = [
  ['t-empty', ''],
  ['t-space', ' '],
  ['t-sing', 'nh tv psar'],
  ['t-upper', 'NH Tv'],
  ['t-digits', '0123456789'],
  ['t-khmer', 'ខ្ញុំទៅផ្សារ'],
  ['t-khmer-digits', '២០២៦'],
  ['t-marks', ',.?"!'],
  ['t-tab-newline', 'a\tb\nc\rd'],
  ['t-nbsp', 'a b'],
  ['t-ideographic-space', 'a　b'],
  ['t-emoji', 'a😀b'],
  ['t-flag', '🇰🇭'],
  ['t-combining', 'é é'],
  ['t-special-text', '<pad></s><unk>'],
  ['t-lrm-zwsp', '‎​'],
  ['t-fullwidth', '：'],
  ['t-159', 'a'.repeat(159)],
  ['t-160', 'a'.repeat(160)],
  ['t-astral-at-limit', `${'a'.repeat(158)}😀b`],
  ['t-200-words', 'nh tv psar '.repeat(19)],
];

/** [id, text, k, beams] -> greedy (k = beams = 5 only) and topK with scores */
const MODEL = [
  ['m-empty', ''],
  ['m-space', ' '],
  ['m-tab', '\t'],
  ['m-eval-1', 'nh tv psar'],
  ['m-eval-2', 'sok sabay te'],
  ['m-eval-3', 'tos nham bay'],
  ['m-eval-4', 'mae ng ov'],
  ['m-warmup', 'nh jg tv sala rean'],
  ['m-long-spelling', 'knhom jong tov sala rean'],
  ['m-upper', 'NH TV PSAR'],
  ['m-title', 'Sok Sabay Te'],
  ['m-spaces', 'nh  tv   psar'],
  ['m-abbr-aba', 'aba'],
  ['m-abbr-mptc', 'mptc'],
  ['m-letter-a', 'a'],
  ['m-letter-x', 'x'],
  ['m-ng', 'ng'],
  ['m-digit', 'nh mean 2 nak'],
  ['m-number', 'tlai 5000 riel'],
  ['m-english', 'nh rean english'],
  ['m-greeting', 'hello sok sabay te'],
  ['m-emoji', 'nh sok sabay 😀'],
  ['m-khmer-in', 'nh tv ផ្សារ'],
  ['m-dot', 'nh tv psar.'],
  ['m-khmer-stop', 'nh tv psar។'],
  ['m-special-text', '<pad>'],
  ['m-6-words', words(6)],
  ['m-truncated', 'nhtvpsar'.repeat(21)],
].map(([id, text]) => [id, text, 5, 5]).concat([
  ['m-k1-b1', 'nh tv psar', 1, 1],
  ['m-k5-b1', 'nh tv psar', 5, 1],
  ['m-k3-b3', 'nh tv psar', 3, 3],
  ['m-k10-b10', 'nh tv psar', 10, 10],
  ['m-ng-k10-b5', 'ng', 10, 5],
  ['m-k5-b2', 'mae ng ov', 5, 2],
  ['m-k1-b5', 'sok sabay te', 1, 5],
]);

/** [id, text]: log-probabilities after each prefix of the greedy path (PAD first), top 5 + EOS */
const STEPS = [['s-eval-1', 'nh tv psar'], ['s-eval-4', 'mae ng ov']];

/** [id, text] -> direct (a fresh engine's candidates) and the typing session (quick, top5 after the pause, commitBest) */
const LIVE = [
  ['l-empty', ''],
  ['l-space', ' '],
  ['l-spaces', '   '],
  ['l-tab', '\t'],
  ['l-newline', '\n'],
  ['l-nbsp', ' '],
  ['l-ideographic-space', '　'],
  ['l-pad-ends', '  nh tv psar  '],
  ['l-tabs', 'nh\ttv\tpsar'],
  ['l-newline-inside', 'nh\ntv psar'],
  ['l-crlf-inside', 'nh\r\ntv'],
  ['l-nbsp-inside', 'nh tv psar'],
  ['l-nbsp-ends', ' nh tv '],
  ['l-emsp-inside', 'nh tv'],
  ['l-dot', 'nh tv psar.'],
  ['l-khmer-stop', 'nh tv psar។'],
  ['l-abbr-dot', 'aba.'],
  ['l-abbr-khmer-stop', 'nh tv aba។'],
  ['l-abbr-bang-upper', 'ABA!'],
  ['l-abbr-overlap', 'theanakear aba'],
  ['l-abbr-two', 'aba acleda'],
  ['l-abbr-then-9', `aba ${words(9)}`],
  ['l-abbr-middle', 'nh tver kar nov mptc haey'],
  ['l-abbr-prefix-only', 'abacus'],
  ['l-abbr-spaces', 'nh  tv   aba'],
  ['l-not-abbr-constructor', 'constructor'],
  ['l-not-abbr-proto', '__proto__'],
  ['l-words-6', words(6)],
  ['l-words-7', words(7)],
  ['l-words-12', words(12)],
  ['l-words-13', words(13)],
  ['l-words-60', words(60)],
  ['l-letter', 'x'],
];

/** IME rows of our own (one TSV, typed exactly like eval.py). TSV cells are trimmed, so no edge whitespace here. */
const IME_EXTRA = [
  ['i-punct-full-stop', 'nh tv psar.'],
  ['i-punct-space-before', 'nh tv psar .'],
  ['i-punct-two-sentences', 'nh tv psar, bong tv na.'],
  ['i-punct-first', ',nh tv'],
  ['i-punct-between', 'nh!tv'],
  ['i-punct-double', 'nh tv!!'],
  ['i-punct-quotes', '"nh tv psar"'],
  ['i-punct-space-after', 'nh tv. psar'],
  ['i-punct-before-word', 'nh tv .psar'],
  ['i-punct-only-1', '?'],
  ['i-punct-only-3', '!!!'],
  ['i-punct-khmer-stop', 'nh tv psar ។'],
  ['i-punct-khmer-end', 'nh tv psar៕'],
  ['i-punct-spaced', 'sok sabay te ? ot te !'],
  ['i-punct-letters', 'a,b,c'],
  ['i-punct-long', `${words(5)}, ${words(9)}.`],
  ...[1, 5, 6, 7, 11, 12, 13, 18, 19, 24, 25].map((n) => [`i-chunk-${n}`, words(n)]),
  ['i-chunk-60', words(60)],
  ['i-chunk-double-spaces', words(8).replaceAll(' ', '  ')],
  ['i-abbr-alone', 'aba'],
  ['i-abbr-upper', 'ABA'],
  ['i-abbr-title', 'Aba'],
  ['i-abbr-two', 'aba acleda'],
  ['i-abbr-alternating', 'nh tv aba haey tv acleda'],
  ['i-abbr-repeat', 'nh rean nov rupp nh rean nov rupp'],
  ['i-abbr-same-twice', 'mptc mptc'],
  ['i-abbr-then-long', `nh tver kar nov mef ${words(9)}`],
  ['i-abbr-khmer-stop', 'nh tv aba។'],
  ['i-abbr-prefix-only', 'abacus'],
  ['i-abbr-same-name', 'ifc ifk'],
  ['i-abbr-overlap-full', 'theanakear acleda'],
  ['i-not-abbr-constructor', 'constructor'],
  ['i-not-abbr-tostring', 'toString'],
  ['i-number-alone', '123'],
  ['i-number-zero', '0'],
  ['i-number-small', 'nh mean 3 nak'],
  ['i-number-big', 'tlai 25000 riel'],
  ['i-number-decimal', '1.5'],
  ['i-number-thousands', '10,000'],
  ['i-number-phone', 'lek 012 345 678'],
  ['i-number-year', 'nh kert 1995'],
  ['i-number-khmer', '២០២៦'],
  ['i-number-percent', '5%'],
  ['i-latin-hello', 'hello'],
  ['i-latin-title', 'Hello World'],
  ['i-latin-brands', 'facebook messenger'],
  ['i-latin-ok', 'ok'],
  ['i-latin-mixed', 'nh chhob work'],
  ['i-latin-sentence', 'i love you'],
  ['i-latin-alnum', 'covid19'],
  ['i-latin-first', 'email nh'],
  ['i-case-upper', 'SOK SABAY TE'],
  ['i-case-title', 'Nh Tv Psar'],
  ['i-case-mixed', 'nH tV pSaR'],
  ['i-khmer-alone', 'ខ្ញុំ'],
  ['i-khmer-mixed', 'nh ស្រលាញ់ oun'],
  ['i-unknown-emoji', 'nh 😀 tv'],
  ['i-unknown-symbol', 'nh tv ✓'],
  ['i-special-text-pad', 'nh tv <pad>'],
  ['i-special-text-eos', 'nh tv </s> psar'],
  ['i-symbol-amp', 'nh&tv'],
  ['i-symbols-only', '@#$'],
  ['i-long-word', 'nhtvpsar'.repeat(21)],
];

/** settings section: [id, settings]; rows: the IME_EXTRA ids below */
const SETTINGS = [
  ['b3-c4', { beams: 3, chunkWords: 4 }],
  ['b1', { beams: 1 }],
  ['k3', { k: 3 }],
  ['greedy', { greedyOnly: true }],
];
const SETTINGS_ROWS = ['i-punct-two-sentences', 'i-chunk-5', 'i-chunk-7', 'i-chunk-13', 'i-abbr-alternating',
  'i-abbr-then-long', 'i-number-small', 'i-latin-mixed', 'i-case-title', 'i-unknown-emoji'];

for (const list of [TOKENIZE, MODEL, STEPS, LIVE, IME_EXTRA, SETTINGS]) {
  const ids = list.map((x) => x[0]);
  const dup = ids.find((x, i) => ids.indexOf(x) !== i);
  if (dup) throw new Error(`case id ${dup} is used twice`);
}

// ---- helpers ---------------------------------------------------------------------------------------------------
class UsageError extends Error {}
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const tsv = (rows) => ['sing\texpected\tnote', ...rows.map(([id, sing]) => {
  if (sing !== sing.trim() || /[\t\n\r]/.test(sing) || !sing) throw new Error(`IME row ${id}: TSV cells are trimmed and one line`);
  return `${sing}\t-\t${id}`;
})].join('\n') + '\n';
const file = (rel) => ({ file: rel, text: readFileSync(resolve(repo, rel), 'utf8') });

/** One case per line inside each list: a changed case is one changed line in a diff. */
function serialize(doc) {
  const keys = Object.keys(doc);
  const out = ['{'];
  keys.forEach((k, i) => {
    const v = doc[k];
    const comma = i < keys.length - 1 ? ',' : '';
    if (Array.isArray(v) && v.length > 0 && typeof v[0] === 'object') {
      out.push(` ${JSON.stringify(k)}: [`);
      v.forEach((x, j) => out.push(`  ${JSON.stringify(x)}${j < v.length - 1 ? ',' : ''}`));
      out.push(` ]${comma}`);
    } else out.push(` ${JSON.stringify(k)}: ${JSON.stringify(v, null, 1).replaceAll('\n', '\n ')}${comma}`);
  });
  out.push('}');
  return `${out.join('\n')}\n`;
}

/** An eval row without what depends on the expected column or on time. */
function imeRow(id, group, r) {
  const row = { id, group, sing: r.sing, quick: r.quick, top1: r.top1, candidates: r.candidates, segments: r.segments };
  if (group === 'eval') row.expected = r.expected;
  return row;
}

// ---- the page side: our own engine worker, spoken to with the protocol of src/engine/protocol.ts ----------------
/* eslint-disable no-undef */
async function installClient({ workerUrl, modelUrl }) {
  const w = new Worker(workerUrl, { type: 'module', name: 'engine-golden' });
  const waiters = [];
  const calls = new Map();
  let req = 0;
  let fatal = null;
  const die = (e) => {
    fatal = e;
    for (const x of waiters.splice(0)) x.reject(e);
    for (const c of calls.values()) c.reject(e);
    calls.clear();
  };
  w.onmessage = (ev) => {
    const m = ev.data;
    if (m.type === 'result') { calls.get(m.req)?.resolve(m.value); calls.delete(m.req); return; }
    if (m.type === 'failed') { calls.get(m.req)?.reject(new Error(m.message)); calls.delete(m.req); return; }
    if (m.type === 'error' || m.type === 'loadFailed') { die(new Error(`worker ${m.type}: ${m.message}`)); return; }
    const i = waiters.findIndex((x) => x.test(m));
    if (i >= 0) waiters.splice(i, 1)[0].resolve(m);
  };
  w.onerror = (ev) => die(new Error(`worker failed: ${ev.message || 'no message'}`));
  const next = (test, ms = 300_000) => new Promise((resolve, reject) => {
    if (fatal) { reject(fatal); return; }
    const x = { test, resolve, reject };
    waiters.push(x);
    setTimeout(() => {
      const i = waiters.indexOf(x);
      if (i >= 0) { waiters.splice(i, 1); reject(new Error('timed out waiting for the worker')); }
    }, ms);
  });
  const loaded = next((m) => m.type === 'loaded');
  w.postMessage({ type: 'load', modelUrl, settings: { englishWords: 'off', preferred: false }, runtime: true }); // NO_LISTS
  const { info } = await loaded;
  window.engineGolden = {
    info,
    call: (op, a) => new Promise((resolve, reject) => {
      if (fatal) { reject(fatal); return; }
      const r = ++req;
      calls.set(r, { resolve, reject });
      w.postMessage({ type: 'call', req: r, call: { op, args: a } });
    }),
    /** A fresh session (empty cache), one update, the #1, the top-5 after the pause, then commitBest. */
    async session(text) {
      const s = next((m) => m.type === 'settings');
      w.postMessage({ type: 'settings', settings: { englishWords: 'off', preferred: false } }); // NO_LISTS
      await s;
      const first = next((m) => (m.type === 'quick' && m.text === text) || m.type === 'idle');
      w.postMessage({ type: 'update', text });
      const q = await first;
      if (q.type === 'idle') { w.postMessage({ type: 'commit' }); return { idle: true }; }
      const top5 = (await next((m) => m.type === 'top5' && m.text === text)).items;
      const c = next((m) => m.type === 'committed');
      w.postMessage({ type: 'commitBest', req: ++req });
      return { quick: q.first, top5, commitBest: (await c).best };
    },
  };
  return info;
}
/* eslint-enable no-undef */

// ---- run -------------------------------------------------------------------------------------------------------
const SECTIONS = ['tokenize', 'model', 'steps', 'live', 'ime', 'ime_fake', 'ime_settings'];
/** A context TSV for eval calls whose context rows are not wanted (check mode types the fixture's own rows). */
const STUB_CONTEXT = { file: 'web/scripts/engine-golden.mjs#STUB_CONTEXT', text: 'sing\texpected\tambiguous\nng\t-\tng\n' };

/**
 * The cases, run through the protocol. `want` = null: inputs from the lists above and the TSV files (generate).
 * `want` = the fixture: its own inputs (text, k, beams, prefix, sing, settings), so a check never depends on today's
 * eval files or on edits to the lists. `only` = the sections to run.
 */
async function collect(page, log, want, only) {
  const call = (op, a) => page.evaluate(([o, x]) => window.engineGolden.call(o, x), [op, a]);
  const doc = {};
  const on = (k) => only.includes(k);

  if (on('tokenize')) {
    const cases = want ? want.tokenize.map((c) => [c.id, c.text]) : TOKENIZE;
    log(`tokenize: ${cases.length} cases`);
    doc.tokenize = [];
    for (const [id, text] of cases) doc.tokenize.push({ id, text, ids: await call('encode', { text }) });
  }

  if (on('model')) {
    const cases = want ? want.model.map((c) => [c.id, c.text, c.k, c.beams]) : MODEL;
    log(`model: ${cases.length} cases (greedy + topK with scores)`);
    doc.model = [];
    for (const [id, text, k, beams] of cases) {
      const row = { id, text, k, beams };
      if (k === 5 && beams === 5) row.greedy = await call('greedy', { text });
      row.topk = await call('topK', { text, k, beams });
      doc.model.push(row);
    }
  }

  if (on('steps')) {
    let cases = want?.steps.map((c) => [c.id, c.text, c.prefix]);
    if (!cases) {
      cases = [];
      for (const [id, text] of STEPS) {
        const ids = (await call('encode', { text: await call('greedy', { text }) })).slice(0, -1);
        for (let t = 0; t <= ids.length; t++) cases.push([`${id}/${t}`, text, [0, ...ids.slice(0, t)]]);
      }
    }
    log(`steps: ${cases.length} prefixes, log-probabilities of the next token`);
    doc.steps = [];
    for (const [id, text, prefix] of cases) {
      const [row] = await call('logProbsAfter', { text, prefixes: [prefix] });
      const top = row.map((lp, i) => [i, lp]).sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 5);
      doc.steps.push({ id, text, prefix, vocab: row.length, eos: row[1], top });
    }
  }

  if (on('live')) {
    const cases = want ? want.live.map((c) => [c.id, c.text]) : LIVE;
    log(`live: ${cases.length} cases (direct candidates + typing session)`);
    doc.live = [];
    for (const [id, text] of cases) {
      const candidates = await call('direct', { text, settings: NO_LISTS });
      const s = await page.evaluate((x) => window.engineGolden.session(x), text);
      doc.live.push({ id, text, candidates, ...s });
    }
  }

  for (const [key, fake] of [['ime', undefined], ['ime_fake', FAKE]]) {
    if (!on(key)) continue;
    doc[key] = [];
    if (want) { // the fixture's rows, one TSV, the case id in the note column (every row gets a fresh engine anyway)
      log(`${key}: ${want[key].length} fixture rows`);
      const res = await call('eval', { realChat: { file: `web/test/engine-golden.json#${key}`, text: tsv(want[key].map((r) => [r.id, r.sing])) },
        context: STUB_CONTEXT, settings: NO_LISTS, bench: null, ...(fake ? { fake } : {}) });
      const byId = new Map(res.doc.real_chat.rows.map((r) => [r.note, r]));
      for (const w of want[key]) {
        const r = byId.get(w.id);
        if (!r) { doc[key].push({ id: w.id, group: w.group, sing: w.sing, missing: true }); continue; }
        doc[key].push({ ...imeRow(w.id, w.group, r), ...(w.expected !== undefined ? { expected: w.expected } : {}) });
      }
      continue;
    }
    const sources = [
      ['eval', file('docs/eval/real_chat.tsv')],
      ['stress', file('web/parity/stress.tsv')],
      ['extra', { file: 'web/scripts/engine-golden.mjs#IME_EXTRA', text: tsv(IME_EXTRA) }],
    ];
    const context = file('docs/eval/context.tsv');
    for (const [group, src] of sources) {
      log(`${key}: ${src.file}`);
      const res = await call('eval', { realChat: src, context, settings: NO_LISTS, bench: null, ...(fake ? { fake } : {}) });
      doc[key].push(...res.doc.real_chat.rows.map((r) => imeRow(group === 'extra' ? r.note : `${src.file}:${r.line}`, group, r)));
      if (group === 'eval') doc[key].push(...res.doc.context.rows.map((r) => imeRow(`${context.file}:${r.line}`, 'eval', r)));
    }
  }

  if (on('ime_settings')) {
    let groups; // [settings, [[id, sing]]]
    if (want) {
      const m = new Map();
      for (const w of want.ime_settings) {
        const k = JSON.stringify(w.settings);
        if (!m.has(k)) m.set(k, [w.settings, []]);
        m.get(k)[1].push([w.id, w.sing]);
      }
      groups = [...m.values()];
    } else {
      const pick = IME_EXTRA.filter(([id]) => SETTINGS_ROWS.includes(id));
      if (pick.length !== SETTINGS_ROWS.length) throw new Error('SETTINGS_ROWS names a row that is not in IME_EXTRA');
      groups = SETTINGS.map(([sid, settings]) => [settings, pick.map(([id, sing]) => [`${sid}/${id}`, sing])]);
    }
    log(`ime_settings: ${groups.length} settings, ${groups.reduce((a, g) => a + g[1].length, 0)} rows`);
    doc.ime_settings = [];
    for (const [settings, rows] of groups) {
      const res = await call('eval', { realChat: { file: 'web/scripts/engine-golden.mjs#SETTINGS', text: tsv(rows) },
        context: STUB_CONTEXT, settings: { ...NO_LISTS, ...settings }, bench: null });
      for (const r of res.doc.real_chat.rows) doc.ime_settings.push({ ...imeRow(r.note, 'extra', r), settings });
    }
  }
  return doc;
}

function meta(info, browserVersion) {
  const manifest = JSON.parse(readFileSync(join(web, 'public', args['model-url'], 'model.json'), 'utf8')); // the model run
  const pw = JSON.parse(readFileSync(join(web, 'node_modules/playwright/package.json'), 'utf8')).version;
  return {
    spec: 'docs/ENGINE.md',
    generator: 'web/scripts/engine-golden.mjs',
    engine_sources: Object.fromEntries(ENGINE_SOURCES.map((f) => [`web/src/${f}`,
      existsSync(join(web, 'src', f)) ? sha256(readFileSync(join(web, 'src', f))) : null])),
    model: { name: manifest.name, variant: manifest.variant, author: manifest.author, license: manifest.license,
      hf_repo: manifest.hf_repo, hf_sha: manifest.hf_sha,
      sha256: Object.fromEntries(Object.entries(manifest.files).map(([n, f]) => [n, f.sha256])) },
    runtime: { 'onnxruntime-web': info.ortVersion, threads: 1, playwright: pw, chromium: browserVersion },
    settings: info.settings,
    abbreviations: info.abbreviations,
  };
}

// ---- check -----------------------------------------------------------------------------------------------------
/** Input fields per section: must be equal before outputs are compared. */
const INPUTS = {
  tokenize: ['text'], model: ['text', 'k', 'beams'], steps: ['text', 'prefix'], live: ['text'],
  ime: ['sing'], ime_fake: ['sing'], ime_settings: ['sing', 'settings'],
};
const FIELDS = {
  tokenize: ['ids'], model: ['greedy', 'topk'], steps: ['vocab', 'eos', 'top'],
  live: ['idle', 'candidates', 'quick', 'top5', 'commitBest'],
  ime: ['quick', 'top1', 'candidates', 'segments'], ime_fake: ['quick', 'top1', 'candidates', 'segments'],
  ime_settings: ['quick', 'top1', 'candidates', 'segments'],
};

function eq(a, b, tol) {
  if (typeof a === 'number' && typeof b === 'number') return a === b || Math.abs(a - b) <= tol;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => eq(x, b[i], tol));
  if (a && typeof a === 'object') {
    if (!b || typeof b !== 'object' || Array.isArray(b)) return false;
    const ka = Object.keys(a).sort();
    const kb = Object.keys(b).sort();
    return ka.length === kb.length && ka.every((k, i) => k === kb[i] && eq(a[k], b[k], tol));
  }
  return a === b;
}

const short = (x) => {
  const s = JSON.stringify(x) ?? 'undefined';
  return s.length > 160 ? `${s.slice(0, 157)}...` : s;
};

/** --gate all: every field of every section. --gate top1: tokenizer and fake model exact, IME top-1 >= 99%. */
function check(want, got, only) {
  const tol = Number(args.tol);
  const lines = ['| Section | Cases | Identical | Differ | Gate |', '|---|---|---|---|---|'];
  const gatedDiffs = [];
  const otherDiffs = [];
  for (const [section, fields] of Object.entries(FIELDS)) {
    if (!only.includes(section)) continue;
    const exact = args.gate === 'all' || section === 'tokenize' || section === 'ime_fake';
    const a = want[section] ?? [];
    const b = new Map((got[section] ?? []).map((x) => [x.id, x]));
    const extra = (got[section] ?? []).filter((x) => !a.some((w) => w.id === x.id));
    for (const x of extra) otherDiffs.push(`${section} ${x.id}: not in the fixture (not compared)`);
    let same = 0;
    for (const w of a) {
      const g = b.get(w.id);
      // the same input, or the comparison means nothing (gated in every mode)
      const input = INPUTS[section].filter((f) => !eq(w[f], g?.[f], 0));
      if (g && input.length) { gatedDiffs.push(`${section} ${w.id}: input ${input.join(', ')} differs from the fixture`); continue; }
      const bad = g ? fields.filter((f) => !eq(w[f], g[f], tol)) : ['(missing)'];
      if (bad.length === 0) { same++; continue; }
      for (const f of bad) (exact ? gatedDiffs : otherDiffs).push(`${section} ${w.id} ${f}: fixture ${short(w[f])} / now ${short(g?.[f])}`);
    }
    lines.push(`| ${section} | ${a.length} | ${same} | ${a.length - same} | ${exact ? 'every field' : section === 'ime' ? 'top-1 >= 99% (below)' : 'reported'} |`);
    if (!exact && section === 'ime') {
      const ok = a.filter((w) => b.get(w.id)?.top1 === w.top1).length;
      const pct = a.length ? (100 * ok) / a.length : 100;
      lines.push(`| ime top-1 | ${a.length} | ${ok} | ${a.length - ok} | ${pct >= 99 ? 'PASS' : '**FAIL**'} (${pct.toFixed(1)}%) |`);
      if (pct < 99) gatedDiffs.push(`ime top-1 ${ok}/${a.length} (${pct.toFixed(1)}%) is below 99%`);
    }
  }
  return { lines, gatedDiffs, otherDiffs };
}

// ---- main ------------------------------------------------------------------------------------------------------
async function main() {
  for (const f of MODEL_FILES) {
    if (!existsSync(join(web, 'public/models/akkhara-mini', f))) {
      throw new UsageError(`web/public/models/akkhara-mini/${f} is missing: run "npm run model" in web/ first`);
    }
  }
  if (args.check && !existsSync(args.out)) throw new UsageError(`${args.out} not found`);
  if (!args.check && resolve(args.out) === resolve(FROZEN)) {
    throw new UsageError(`${relative(process.cwd(), FROZEN)} is frozen (made by the port, deleted in E3) and is never rewritten: `
      + 'use --check, or --out <new file> for a new fixture (owner\'s yes and a BENCHMARKS row first)');
  }
  const only = args.only ? args.only.split(',').map((x) => x.trim()) : SECTIONS;
  const unknown = only.filter((x) => !SECTIONS.includes(x));
  if (unknown.length) throw new UsageError(`--only: unknown section(s) ${unknown.join(', ')} (have ${SECTIONS.join(', ')})`);
  if (!args.check && args.only) throw new UsageError('--only is for --check (the fixture is always written whole)');
  const want = args.check ? JSON.parse(readFileSync(args.out, 'utf8')) : null;
  if (!args['no-build']) {
    console.error('[golden] vite build');
    await build({ root: web, logLevel: 'warn' });
  }
  const assets = join(web, 'dist/assets');
  if (!existsSync(assets)) throw new UsageError('dist/ is missing: run without --no-build');
  const re = new RegExp(args.worker);
  const workers = readdirSync(assets).filter((f) => re.test(f));
  if (workers.length !== 1) throw new UsageError(`--worker ${args.worker} matches ${workers.length} files in dist/assets (${workers.join(', ') || 'none'})`);

  const server = await preview({ root: web, logLevel: 'warn', preview: { host: '127.0.0.1', port: 4183, strictPort: false, open: false } });
  const siteUrl = server.resolvedUrls?.local[0];
  if (!siteUrl) throw new Error('vite preview did not report a URL');
  const origin = new URL(siteUrl).origin;
  const browser = await chromium.launch({ headless: !args.headed });
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const foreign = [];
  const pageErrors = [];
  await context.route((u) => !['data:', 'blob:'].includes(u.protocol) && u.origin !== origin, (route) => {
    foreign.push(route.request().url());
    return route.abort('blockedbyclient');
  });
  let exit = 0;
  try {
    const page = await context.newPage();
    page.on('pageerror', (e) => pageErrors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') pageErrors.push(`console.error: ${m.text()}`); });
    await page.goto(new URL('playground/?manual=1#parity', siteUrl).href, { waitUntil: 'load' });
    const workerUrl = new URL(`assets/${workers[0]}`, siteUrl).href;
    const modelUrl = new URL(args['model-url'], siteUrl).href;
    console.error(`[golden] worker ${workers[0]}, model ${new URL(modelUrl).pathname}`);
    const info = await page.evaluate(installClient, { workerUrl, modelUrl });
    const t0 = Date.now();
    const doc = await collect(page, (s) => console.error(`[golden] ${s}`), want, only);
    console.error(`[golden] collected in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    const counts = Object.fromEntries(Object.entries(doc).map(([k, v]) => [k, v.length]));
    const full = {
      format: 1,
      about: 'Golden cases of the Khmerophon web engine: inputs and what the engine of engine_sources answered, at the '
        + 'default settings unless a row says otherwise. Data, not code. Rebuild: node web/scripts/engine-golden.mjs. '
        + 'Check another engine: --check (docs/ENGINE.md section 6). Model: akkhara-mini by Ing Muyleang (Apache-2.0).',
      meta: meta(info, browser.version()),
      counts,
      ...doc,
    };
    if (pageErrors.length || foreign.length) {
      exit = 1;
      console.error(`[golden] FAIL: ${foreign.length} foreign request(s), ${pageErrors.length} page error(s)`);
      for (const x of [...foreign, ...pageErrors]) console.error(`  - ${x}`);
    }
    if (args.check) {
      const { lines, gatedDiffs, otherDiffs } = check(want, full, only);
      mkdirSync(dirname(resolve(args['check-out'])), { recursive: true });
      writeFileSync(resolve(args['check-out']), serialize(full));
      if (gatedDiffs.length) exit = 1;
      console.log([`## Engine golden check (--gate ${args.gate}, worker ${workers[0]}, model ${args['model-url']}${args.only ? `, only ${only.join(', ')}` : ''})`, '',
        ...lines, '', `Result: ${exit === 0 ? 'PASS' : '**FAIL**'}`, '',
        ...(gatedDiffs.length ? ['Gated differences:', ...gatedDiffs.map((l) => `- ${l}`), ''] : []),
        ...(otherDiffs.length ? ['Reported (not gated):', ...otherDiffs.map((l) => `- ${l}`), ''] : []),
      ].join('\n'));
      console.error(`[golden] fresh results in ${relative(process.cwd(), resolve(args['check-out']))}`);
    } else if (exit === 0) {
      mkdirSync(dirname(resolve(args.out)), { recursive: true });
      writeFileSync(resolve(args.out), serialize(full));
      console.error(`[golden] wrote ${relative(process.cwd(), resolve(args.out))}: ${JSON.stringify(counts)}`);
    }
  } finally {
    await browser.close();
    await new Promise((r) => server.httpServer.close(r));
  }
  return exit;
}

main().then((code) => process.exit(code), (e) => {
  console.error(`engine-golden: ${e instanceof UsageError ? e.message : `error: ${e instanceof Error ? e.stack : e}`}`);
  process.exit(2);
});
