#!/usr/bin/env node
/**
 * KV-cache encoder + decoder-step time in ONNX Runtime Web (wasm, 1 thread, in Node) for any KV export folder,
 * one model after the other in the same process: by default akkhara-mini KV int8 and ByT5-Small KV int8.
 * EVAL ONLY for ByT5 (docs/eval/BYT5.md; owner's exception to hard rule 4, 2026-12-02): it reads the local
 * git-ignored export, nothing of it goes into web/.
 *
 *   bash tools/model/run_byt5.sh                     # makes both folders, then runs this
 *   (cd web && npm ci --ignore-scripts)              # onnxruntime-web, the version the playground pins
 *   node tools/model/bench_kv_web.mjs [--reps 10] [--letters 30] [--src 30] [--model DIR ...]
 *
 * Per model: session creation (encoder + merged decoder; the second of two creations, so the one-time wasm start-up
 * is not charged to the first model), one encoder run on --src input ids, then a search-like
 * run: step 1 at batch 1 without cache, then the cached steps for --letters Khmer letters at 5 beams and at 1 beam,
 * fed as docs/model-io.md says (newest token only, self cache grown each step, cross cache at batch 1, empty
 * encoder_hidden_states on cached steps). A byte model (no tokenizer.json, a ByT5 tokenizer_config.json) needs
 * 3 steps per Khmer letter (3 UTF-8 bytes), so it runs 3 x --letters steps. Layers, heads and sizes are read
 * from the graphs (inputMetadata). p50 / p95 / mean per step over --reps runs. Reads only local files; no network.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const { values: a } = parseArgs({ options: {
  reps: { type: 'string', default: '10' }, letters: { type: 'string', default: '30' }, src: { type: 'string', default: '30' },
  model: { type: 'string', multiple: true, default: [join(repo, 'models/akkhara-mini-kv/onnx'), join(repo, 'models/akkhara-byt5-small-kv/onnx')] },
  ort: { type: 'string', default: join(repo, 'web/node_modules/onnxruntime-web/dist/ort.node.min.mjs') },
} });
const ENC = 'encoder_model.int8.onnx', DEC = 'decoder_model_merged.int8.onnx';
for (const [f, how] of [[a.ort, '(cd web && npm ci --ignore-scripts)'], ...a.model.flatMap((d) => [[join(d, ENC), 'bash tools/model/run_byt5.sh'], [join(d, DEC), 'bash tools/model/run_byt5.sh']])]) {
  if (!existsSync(f)) { console.error(`missing ${f}: ${how}`); process.exit(2); }
}
const ort = await import(pathToFileURL(a.ort).href);
ort.env.wasm.numThreads = 1;
ort.env.logLevel = 'error';
const REPS = Number(a.reps), LETTERS = Number(a.letters), S = Number(a.src);
const now = () => performance.now();
const pct = (xs, p) => { const s = [...xs].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]; };
const mean = (xs) => xs.reduce((x, y) => x + y, 0) / xs.length;
const i64 = (xs, dims) => new ort.Tensor('int64', BigInt64Array.from(xs, BigInt), dims);
const f32 = (data, dims) => new ort.Tensor('float32', data, dims);
const bool = (v) => new ort.Tensor('bool', new Uint8Array([v ? 1 : 0]), [1]);
const empty = (dims) => f32(new Float32Array(0), dims);
const tile = (t, b) => { const n = t.data.length; const o = new Float32Array(n * b); for (let i = 0; i < b; i++) o.set(t.data, i * n); return f32(o, [b, ...t.dims.slice(1)]); };
const isByte = (d) => !existsSync(join(d, 'tokenizer.json')) && existsSync(join(d, 'tokenizer_config.json'))
  && JSON.parse(readFileSync(join(d, 'tokenizer_config.json'), 'utf8')).tokenizer_class === 'ByT5Tokenizer';

const rows = [];
for (const dir of a.model) {
  const byte = isByte(dir);
  const opts = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' };
  for (const f of [ENC, DEC]) await (await ort.InferenceSession.create(readFileSync(join(dir, f)), opts)).release(); // warm-up
  let t = now();
  const enc = await ort.InferenceSession.create(readFileSync(join(dir, ENC)), opts);
  const encMs = now() - t;
  t = now();
  const dec = await ort.InferenceSession.create(readFileSync(join(dir, DEC)), opts);
  const decMs = now() - t;
  const meta = Object.fromEntries(dec.inputMetadata.map((m) => [m.name, m]));
  const selfNames = dec.inputNames.filter((n) => /^past_key_values\.\d+\.decoder\./.test(n));
  const crossNames = dec.inputNames.filter((n) => /^past_key_values\.\d+\.encoder\./.test(n));
  const [, H, , D] = meta[selfNames[0]].shape;
  const DM = meta.encoder_hidden_states.shape[2];
  // input: S - 1 ids then </s> (1); ids are letters: Mini = its vocabulary range, byte model = ASCII a-z + 3
  const ids = Array.from({ length: S }, (_, i) => (i === S - 1 ? 1 : byte ? 3 + 97 + ((i * 7) % 26) : 3 + ((i * 7) % 60)));
  const mask1 = i64(ids.map(() => 1), [1, S]);
  const encTimes = [];
  let hidden;
  for (let r = 0; r < REPS; r++) {
    t = now();
    hidden = (await enc.run({ input_ids: i64(ids, [1, S]), attention_mask: mask1 })).last_hidden_state;
    encTimes.push(now() - t);
  }
  const steps = LETTERS * (byte ? 3 : 1);
  const out = { dir, byte, layers: selfNames.length / 2, H, D, DM, encMs, decMs, encTimes, beams: {} };
  for (const b of [5, 1]) {
    const first = [], cached = [];
    for (let r = 0; r < REPS; r++) {
      const feeds0 = { input_ids: i64([0], [1, 1]), encoder_hidden_states: hidden, encoder_attention_mask: mask1, use_cache_branch: bool(false) };
      for (const n of [...selfNames, ...crossNames]) feeds0[n] = empty([1, H, 0, D]);
      t = now();
      const o = await dec.run(feeds0);
      first.push(now() - t);
      const cross = Object.fromEntries(crossNames.map((n) => [n, o[n.replace('past_key_values', 'present')]]));
      let self = selfNames.map((n) => tile(o[n.replace('past_key_values', 'present')], b));
      const maskB = i64(Array(b * S).fill(1), [b, S]);
      const fetch = ['logits', ...selfNames.map((n) => n.replace('past_key_values', 'present'))];
      for (let s = 0; s < steps; s++) {
        const feeds = { input_ids: i64(Array(b).fill(byte ? 3 + 0xe1 : 5 + (s % 50)), [b, 1]), encoder_attention_mask: maskB,
          encoder_hidden_states: empty([b, 0, DM]), use_cache_branch: bool(true), ...cross };
        selfNames.forEach((n, i) => { feeds[n] = self[i]; });
        t = now();
        const r2 = await dec.run(feeds, fetch);
        cached.push(now() - t);
        self = selfNames.map((n) => r2[n.replace('past_key_values', 'present')]);
      }
    }
    out.beams[b] = { first, cached, steps };
  }
  rows.push(out);
  await enc.release();
  await dec.release();
}

const name = (r) => `${r.dir.replace(repo + '/', '')}${r.byte ? ' (byte model, eval only)' : ''}`;
const mb = (d) => ((statSync(join(d, ENC)).size + statSync(join(d, DEC)).size) / 1e6).toFixed(1);
console.log([`## KV encoder + decoder step, ONNX Runtime Web ${ort.env.versions.web ?? ''} wasm, 1 thread, Node ${process.versions.node}`, '',
  `Input of ${S} ids; ${LETTERS} Khmer letters of output = ${LETTERS} cached steps (letter model) or ${3 * LETTERS} (byte model); ${REPS} runs each.`, '',
  '| Model | int8 MB | layers enc? / dec, heads x d_kv, d_model | Session create ms (enc + dec) | Encoder run p50 ms | Beams | First step p50 ms | Cached step p50 / p95 / mean ms | Steps per run | Decoder per Khmer letter ms (p50) |',
  '|---|---|---|---|---|---|---|---|---|---|',
  ...rows.flatMap((r) => [5, 1].map((b) => {
    const x = r.beams[b];
    return `| ${name(r)} | ${mb(r.dir)} | ${r.layers} dec, ${r.H}x${r.D}, ${r.DM} | ${r.encMs.toFixed(0)} + ${r.decMs.toFixed(0)} | ${pct(r.encTimes, 50).toFixed(2)} | ${b} | ${pct(x.first, 50).toFixed(2)} | ${pct(x.cached, 50).toFixed(2)} / ${pct(x.cached, 95).toFixed(2)} / ${mean(x.cached).toFixed(2)} | ${x.steps} | ${(pct(x.cached, 50) * (r.byte ? 3 : 1)).toFixed(2)} |`;
  }))].join('\n'));
