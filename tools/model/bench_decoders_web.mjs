#!/usr/bin/env node
/**
 * Decoder step time in ONNX Runtime Web (wasm, 1 thread, in Node): the merged KV-cache decoder vs Optimum's two
 * files (decoder_model + decoder_with_past_model) vs the original decoder without a cache. The numbers behind the
 * merged-decoder choice in tools/model/export.py (docs/BENCHMARKS.md).
 *
 *   bash tools/model/run_export.sh --keep-fp32       # also keeps the two int8 decoders (tools/model/out/kv-intermediate/int8)
 *   (cd web && npm ci --ignore-scripts)              # onnxruntime-web, the version the playground pins
 *   node tools/model/bench_decoders_web.mjs [--reps 15] [--steps 30] [--src 30]
 *
 * One synthetic input of --src ids (the encoder runs once); then --steps decoder steps at 5 beams and at 1 beam, fed as
 * docs/model-io.md says (newest letter only, self cache grown each step, cross cache at batch 1, empty
 * encoder_hidden_states on cached steps). The original decoder re-runs the whole prefix at every step (steps 1..steps+1).
 * Every layout runs --reps times in two orders (merged first, then split first); p50 / p95 / mean per step over all.
 * Reads only local files; no network.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const { values: a } = parseArgs({ options: {
  reps: { type: 'string', default: '15' }, steps: { type: 'string', default: '30' }, src: { type: 'string', default: '30' },
  int8: { type: 'string', default: join(repo, 'tools/model/out/kv-intermediate/int8') },
  merged: { type: 'string', default: join(repo, 'models/akkhara-mini-kv/onnx/decoder_model_merged.int8.onnx') },
  orig: { type: 'string', default: join(repo, 'models/akkhara-mini/onnx') },
} });
const ortPath = join(repo, 'web/node_modules/onnxruntime-web/dist/ort.node.min.mjs');
for (const [f, how] of [[ortPath, '(cd web && npm ci --ignore-scripts)'], [join(a.int8, 'decoder_with_past_model.int8.onnx'), 'bash tools/model/run_export.sh --keep-fp32'],
  [a.merged, 'bash tools/model/run_export.sh'], [join(a.orig, 'decoder.int8.onnx'), 'bash scripts/get_model.sh']]) {
  if (!existsSync(f)) { console.error(`missing ${f}: ${how}`); process.exit(2); }
}
const ort = await import(pathToFileURL(ortPath).href);
ort.env.wasm.numThreads = 1;
ort.env.logLevel = 'error';
const mk = (p) => ort.InferenceSession.create(readFileSync(p), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
const REPS = Number(a.reps), STEPS = Number(a.steps), S = Number(a.src), L = 3, H = 6, D = 64, DM = 384;
const i64 = (xs, dims) => new ort.Tensor('int64', BigInt64Array.from(xs, BigInt), dims);
const f32 = (data, dims) => new ort.Tensor('float32', data, dims);
const bool = (v) => new ort.Tensor('bool', new Uint8Array([v ? 1 : 0]), [1]);
const empty = (dims) => f32(new Float32Array(0), dims);
const ids = Array.from({ length: S }, (_, i) => (i === S - 1 ? 1 : 3 + ((i * 7) % 60)));
const now = () => performance.now();
const pct = (xs, p) => { const s = [...xs].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]; };
const tile = (t, b) => { const n = t.data.length; const o = new Float32Array(n * b); for (let i = 0; i < b; i++) o.set(t.data, i * n); return f32(o, [b, ...t.dims.slice(1)]); };
const kv = (prefix, kind) => Array.from({ length: L }, (_, l) => ['key', 'value'].map((x) => `${prefix}.${l}.${kind}.${x}`)).flat();

const enc = await mk(join(a.int8, 'encoder_model.int8.onnx'));
const hidden = (await enc.run({ input_ids: i64(ids, [1, S]), attention_mask: i64(ids.map(() => 1), [1, S]) })).last_hidden_state;

/** One search-like run: step 1 at batch 1, then STEPS cached steps at batch b (rows copied from row 0 at step 2). */
async function kvRun(b, first, cached) {
  const ts = [];
  let t = now();
  const o = await first();
  ts.push(now() - t);
  const cross = Object.fromEntries(kv('past_key_values', 'encoder').map((n) => [n, o[n.replace('past_key_values', 'present')]]));
  let self = kv('present', 'decoder').map((n) => tile(o[n], b)); // step 2: every row from row 0
  for (let s = 0; s < STEPS; s++) {
    const feeds = { input_ids: i64(Array(b).fill(5 + (s % 50)), [b, 1]), encoder_attention_mask: i64(Array(b * S).fill(1), [b, S]), ...cross };
    kv('past_key_values', 'decoder').forEach((n, i) => { feeds[n] = self[i]; });
    t = now();
    const r = await cached(feeds, b);
    ts.push(now() - t);
    self = kv('present', 'decoder').map((n) => r[n]);
  }
  return ts;
}

const merged = await mk(a.merged);
const split0 = await mk(join(a.int8, 'decoder_model.int8.onnx'));
const split1 = await mk(join(a.int8, 'decoder_with_past_model.int8.onnx'));
const origDec = await mk(join(a.orig, 'decoder.int8.onnx'));
const origEnc = await mk(join(a.orig, 'encoder.int8.onnx'));
const origHidden = (await origEnc.run({ input_ids: i64(ids, [1, S]), attention_mask: i64(ids.map(() => 1), [1, S]) })).encoder_hidden_states;
const mask1 = i64(Array(S).fill(1), [1, S]);
const layouts = {
  merged: (b) => kvRun(b, () => merged.run({ input_ids: i64([0], [1, 1]), encoder_hidden_states: hidden, encoder_attention_mask: mask1,
    use_cache_branch: bool(false), ...Object.fromEntries([...kv('past_key_values', 'decoder'), ...kv('past_key_values', 'encoder')].map((n) => [n, empty([1, H, 0, D])])) }),
  (f, bb) => merged.run({ ...f, encoder_hidden_states: empty([bb, 0, DM]), use_cache_branch: bool(true) }, ['logits', ...kv('present', 'decoder')])),
  split: (b) => kvRun(b, () => split0.run({ input_ids: i64([0], [1, 1]), encoder_hidden_states: hidden, encoder_attention_mask: mask1 }),
    (f) => split1.run(f)),
  original: async (b) => { // no cache: step k re-runs the whole prefix of k letters
    const ts = [];
    const hid = tile(origHidden, b);
    const m = i64(Array(b * S).fill(1), [b, S]);
    for (let k = 1; k <= STEPS + 1; k++) {
      const pre = [];
      for (let r = 0; r < b; r++) for (let j = 0; j < k; j++) pre.push(j === 0 ? 0 : 5 + ((j - 1) % 50));
      const t = now();
      await origDec.run({ decoder_input_ids: i64(pre, [b, k]), encoder_hidden_states: hid, attention_mask: m });
      ts.push(now() - t);
    }
    return ts;
  },
};
const rows = [];
for (const b of [5, 1]) {
  const all = { merged: [], split: [], original: [] };
  for (const order of [['merged', 'split', 'original'], ['split', 'merged', 'original']]) {
    for (const name of order) for (let r = 0; r < REPS; r++) all[name].push(...(await layouts[name](b)));
  }
  for (const [name, xs] of Object.entries(all)) {
    rows.push(`| ${b} | ${name} | ${pct(xs, 50).toFixed(2)} | ${pct(xs, 95).toFixed(2)} | ${(xs.reduce((x, y) => x + y, 0) / xs.length).toFixed(2)} | ${xs.length} |`);
  }
}
console.log([`## Decoder step, ONNX Runtime Web ${ort.env.versions.web ?? ''} wasm, 1 thread, Node ${process.versions.node}`, '',
  `Input of ${S} ids; ${STEPS} cached steps per run (original: prefixes 1..${STEPS + 1}); ${REPS} runs x 2 orders per layout.`, '',
  '| Beams | Decoder | p50 ms | p95 ms | mean ms | steps |', '|---|---|---|---|---|---|', ...rows].join('\n'));
