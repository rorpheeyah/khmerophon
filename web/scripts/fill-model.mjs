#!/usr/bin/env node
/**
 * Fill web/public/models/akkhara-mini/ (gitignored) with the pinned original int8 model, so the site
 * serves it from its own origin (Vite copies public/ into dist/).
 *
 *   npm run model                      # from web/
 *   MODEL_SRC=/path/to/onnx npm run model
 *
 * Source: $MODEL_SRC, else ../models/akkhara-mini/onnx. If that folder is missing or incomplete, runs
 * `bash scripts/get_model.sh` first (downloads from Hugging Face at the pinned commit). Every file is
 * checked against the SHA-256 pinned in scripts/get_model.sh. Writes model.json (repo, commit, sizes,
 * hashes, licence) and NOTICE.txt (credit and licence, docs/ATTRIBUTION.md) next to the files, so they
 * are deployed together. Never commit these files.
 *
 * Also the KV-cache export (the new engine's KV path, docs/model-io.md), when its folder exists:
 * web/public/models/akkhara-mini-kv/ from $KV_MODEL_SRC, else ../models/akkhara-mini-kv/onnx (made by
 * `bash tools/model/run_export.sh`). Every file, its NOTICE.txt included, is checked against
 * tools/model/kv.SHA256SUMS; a missing folder is skipped with a note (the build then says the KV model is not in
 * it), a wrong file stops with an error. With these files a build makes the KV model the site's default and precaches
 * it; the original model's files then load on demand (vite.config.ts: KHMEROPHON_KV, PLAN M3 / M4).
 */
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repo = resolve(web, '..');
const getModel = join(repo, 'scripts/get_model.sh');
const src = resolve(process.env.MODEL_SRC ?? join(repo, 'models/akkhara-mini/onnx'));
const dest = join(web, 'public/models/akkhara-mini');
const kvSums = join(repo, 'tools/model/kv.SHA256SUMS');
const kvSrc = resolve(process.env.KV_MODEL_SRC ?? join(repo, 'models/akkhara-mini-kv/onnx'));
const kvDest = join(web, 'public/models/akkhara-mini-kv');

/** HF_REPO, HF_SHA and the "file sha256" lines of scripts/get_model.sh (the single source of the pins). */
function pins() {
  const text = readFileSync(getModel, 'utf8');
  const hfRepo = /^HF_REPO="([^"]+)"$/m.exec(text)?.[1];
  const hfSha = /^HF_SHA="([0-9a-f]{40})"$/m.exec(text)?.[1];
  const files = Object.fromEntries([...text.matchAll(/^(\S+\.(?:onnx|json|tsv)) ([0-9a-f]{64})$/gm)].map((m) => [m[1], m[2]]));
  if (!hfRepo || !hfSha || Object.keys(files).length !== 4) throw new Error(`could not read the pins in ${getModel}`);
  return { hfRepo, hfSha, files };
}

function sha256(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function main() {
  const { hfRepo, hfSha, files } = pins();
  const complete = () => Object.keys(files).every((f) => existsSync(join(src, f)));
  if (!complete()) {
    if (process.env.MODEL_SRC) throw new Error(`MODEL_SRC=${src} is missing model files`);
    console.error(`[model] ${src} is incomplete: running scripts/get_model.sh (Hugging Face, pinned commit)`);
    const r = spawnSync('bash', [getModel], { cwd: repo, stdio: 'inherit' });
    if (r.status !== 0 || !complete()) throw new Error('scripts/get_model.sh failed');
  }
  mkdirSync(dest, { recursive: true });
  const source = `https://huggingface.co/${hfRepo}/tree/${hfSha}`;
  const manifest = { name: 'akkhara-mini', variant: 'original int8', author: 'Ing Muyleang', license: 'Apache-2.0',
    source, hf_repo: hfRepo, hf_sha: hfSha, files: {} };
  for (const [name, want] of Object.entries(files)) {
    const from = join(src, name);
    const got = sha256(from);
    if (got !== want) throw new Error(`SHA-256 mismatch for ${from}: got ${got}, want ${want} (re-run bash scripts/get_model.sh)`);
    const to = join(dest, name);
    if (existsSync(to) && sha256(to) === want) console.error(`[model] ok (same)  ${name}`);
    else { copyFileSync(from, to); console.error(`[model] copied     ${name}`); }
    manifest.files[name] = { sha256: want, bytes: statSync(to).size };
  }
  writeFileSync(join(dest, 'model.json'), `${JSON.stringify(manifest, null, 1)}\n`);
  writeFileSync(join(dest, 'NOTICE.txt'), [
    'akkhara-mini (Sing Khmer to Khmer script), ONNX int8, by Ing Muyleang.',
    `Source: ${source}`,
    'Licence: Apache License 2.0 (https://www.apache.org/licenses/LICENSE-2.0).',
    'Served unchanged by the Khmerophon web playground; see docs/ATTRIBUTION.md in the Khmerophon repository.',
    '',
  ].join('\n'));
  console.error(`[model] ready: ${dest} (${hfRepo} @ ${hfSha.slice(0, 7)})`);
}

/** "<sha256>  <name>" lines of tools/model/kv.SHA256SUMS. */
function kvPins() {
  const files = Object.fromEntries(readFileSync(kvSums, 'utf8').split('\n').map((l) => /^([0-9a-f]{64})\s+\*?(\S+)$/.exec(l.trim()))
    .filter(Boolean).map((m) => [m[2], m[1]]));
  for (const f of ['encoder_model.int8.onnx', 'decoder_model_merged.int8.onnx', 'tokenizer.json', 'abbreviations.tsv', 'NOTICE.txt']) {
    if (!files[f]) throw new Error(`${kvSums} has no line for ${f}`);
  }
  return files;
}

function fillKv() {
  const files = kvPins();
  if (!Object.keys(files).every((f) => existsSync(join(kvSrc, f)))) {
    if (process.env.KV_MODEL_SRC) throw new Error(`KV_MODEL_SRC=${kvSrc} is missing model files`);
    console.error(`[model] KV model: ${kvSrc} not found, skipped (bash tools/model/run_export.sh makes it; the build will say it is not in it)`);
    return;
  }
  mkdirSync(kvDest, { recursive: true });
  const { hfRepo, hfSha } = pins();
  const manifest = { name: 'akkhara-mini-kv', variant: 'KV-cache int8 (Khmerophon export)', author: 'Ing Muyleang', license: 'Apache-2.0',
    source: `https://huggingface.co/${hfRepo}/tree/${hfSha}`, hf_repo: hfRepo, hf_sha: hfSha,
    export: { script: 'tools/model/export.py', sums: 'tools/model/kv.SHA256SUMS' }, files: {} };
  for (const [name, want] of Object.entries(files)) {
    const from = join(kvSrc, name);
    const got = sha256(from);
    if (got !== want) throw new Error(`SHA-256 mismatch for ${from}: got ${got}, want ${want} (tools/model/kv.SHA256SUMS)`);
    const to = join(kvDest, name);
    if (existsSync(to) && sha256(to) === want) console.error(`[model] ok (same)  akkhara-mini-kv/${name}`);
    else { copyFileSync(from, to); console.error(`[model] copied     akkhara-mini-kv/${name}`); }
    if (name !== 'NOTICE.txt') manifest.files[name] = { sha256: want, bytes: statSync(to).size };
  }
  writeFileSync(join(kvDest, 'model.json'), `${JSON.stringify(manifest, null, 1)}\n`);
  console.error(`[model] ready: ${kvDest} (KV-cache export, checked against tools/model/kv.SHA256SUMS)`);
}

try {
  main();
  fillKv();
} catch (e) {
  console.error(`fill-model: error: ${e instanceof Error ? e.message : e}`);
  process.exit(2);
}
