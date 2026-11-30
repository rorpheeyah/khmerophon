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

try {
  main();
} catch (e) {
  console.error(`fill-model: error: ${e instanceof Error ? e.message : e}`);
  process.exit(2);
}
