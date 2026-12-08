/**
 * Khmerophon web playground.
 *
 * Pages: index.html = the landing page (src/home/), the site's home; playground/index.html = the playground (src/main.ts,
 * its views #parity, #collect, #licences, #ab); home.html and parity.html = redirects from old addresses; docs/ = the
 * docs hub and its books (web/docs/, built by the plugin in src/docs/build.ts, which adds them to the inputs).
 *
 * base: "/khmerophon/" for the build and `vite preview` (GitHub Pages: rorpheeyah.github.io/khmerophon/),
 * "/" for `vite` dev. Override with KHMEROPHON_BASE (for example "/" for a custom domain).
 *
 * Same-origin only:
 *  - model files: web/public/models/akkhara-mini/ (gitignored, filled by `npm run model`), copied to dist/
 *  - ONNX Runtime Web: the .wasm is emitted into dist/assets/ (see src/engine/ort.ts); its size is the define
 *    __ORT_WASM_BYTES__ (the loading progress: servers that compress send no usable Content-Length)
 *  - eval files: docs/eval/*.tsv served at <base>eval/ and emitted into dist/eval/
 *  - brand icons: the pages point at brand/icons/svg/ of the repository, relative to the page (one source); the
 *    build hashes them into dist/assets/, the dev server serves that folder (the relative URL lands on /brand/icons/svg/)
 *  - UI icons: Lucide glyphs from src/ui/icons.ts, inlined into the pages as SVG (khmerophon-icons)
 *  - web fonts: public/fonts/*.woff2 (+ licenses/), copied to dist/fonts/; style.css points at /fonts/...,
 *    which Vite prefixes with the base in the build
 *  - the built pages carry a Content-Security-Policy that only allows our own origin
 *  - dist/sw.js (offline): precaches every file of dist/ except models/akkhara-mini-kv/ (the KV model loads only
 *    when picked, PLAN M4), each checked against its SHA-256, cache versioned by a hash of the build
 *  - model pins (__KHMEROPHON_MODEL_PINS__, src/engine2/pins.ts): size and SHA-256 of every model file, from
 *    scripts/get_model.sh and tools/model/kv.SHA256SUMS, checked by the engine before any session is built
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, searchForWorkspaceRoot, type Plugin } from 'vite';
import { iconSvg, isIconName } from './src/ui/icons.ts';
import { docsOnlyFiles, docsPages } from './src/docs/build.ts';
import * as docsSite from './src/docs/books.ts';
import * as docsIcons from './src/docs/icons.ts';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..');
const evalDir = resolve(repo, 'docs/eval');
const brandDir = resolve(repo, 'brand/icons/svg');
/** ONNX Runtime's .wasm: its size goes into the bundle (the loading progress needs it when the server compresses). */
const ortWasm = createRequire(import.meta.url).resolve('onnxruntime-web/ort-wasm-simd-threaded.wasm');

/**
 * Pins of the model files the new engine may load (docs/ENGINE.md S-1): hashes from the repository's pin files,
 * never from model.json. A size is baked only when the file is in web/public/models/<id>/ with the pinned hash
 * (then `inBuild`); otherwise the hash alone is checked and the model is reported as not in this build.
 */
function modelPins(kvServed: boolean): Record<string, unknown> {
  const sha = (path: string): string => createHash('sha256').update(readFileSync(path)).digest('hex');
  const getModel = readFileSync(resolve(repo, 'scripts/get_model.sh'), 'utf8');
  const original = Object.fromEntries([...getModel.matchAll(/^(\S+\.(?:onnx|json|tsv)) ([0-9a-f]{64})$/gm)]
    .map((m) => [m[1]!, m[2]!]));
  const kv = Object.fromEntries(readFileSync(resolve(repo, 'tools/model/kv.SHA256SUMS'), 'utf8').split('\n')
    .map((l) => /^([0-9a-f]{64})\s+\*?(\S+)$/.exec(l.trim())).filter((m) => m !== null).map((m) => [m[2]!, m[1]!]));
  const models = [
    { id: 'akkhara-mini', label: 'original int8', sums: original,
      files: ['encoder.int8.onnx', 'decoder.int8.onnx', 'tokenizer.json', 'abbreviations.tsv'] },
    { id: 'akkhara-mini-kv', label: 'KV-cache int8', sums: kv,
      files: ['encoder_model.int8.onnx', 'decoder_model_merged.int8.onnx', 'tokenizer.json', 'abbreviations.tsv'] },
  ];
  const out: Record<string, unknown> = {};
  for (const m of models) {
    let inBuild = true;
    const pins = m.files.map((name) => {
      const want = m.sums[name];
      if (!want) throw new Error(`model pins: no SHA-256 for ${m.id}/${name}`);
      const file = resolve(here, 'public/models', m.id, name);
      let bytes: number | null = null;
      try { if (sha(file) === want) bytes = statSync(file).size; } catch { /* not in this build */ }
      if (bytes === null) inBuild = false;
      return { name, sha256: want, bytes };
    });
    if (m.id === 'akkhara-mini-kv' && !kvServed) inBuild = false;
    out[m.id] = { id: m.id, label: m.label, encoder: pins[0], decoder: pins[1], tokenizer: pins[2], abbreviations: pins[3], inBuild };
  }
  return out;
}
/** The KV model is never precached (it loads when picked, PLAN M4), nor the docs (docs/: cached when visited). */
const NOT_PRECACHED = /^(?:models\/akkhara-mini-kv|docs)\//;
/**
 * The KV model goes into a build only with KHMEROPHON_KV=1 (the dev server always serves it from public/): its
 * deploy path (PLAN M3) and its Licences entry are not decided, and CI has no KV export. Without it, dist/ has only
 * the original model, and the A/B view says the KV model is not in the build.
 */
const KV_IN_BUILD = process.env.KHMEROPHON_KV === '1';

/**
 * docs/eval/*.tsv at <base>eval/ (dev server) and in dist/eval/ (build, then preview / Pages).
 * Dev server only: brand/icons/svg/*.svg at /brand/icons/svg/.
 */
function repoFiles(): Plugin {
  const list = (dir: string, ext: string): string[] => readdirSync(dir).filter((f) => f.endsWith(ext)).sort();
  let base = '/';
  return {
    name: 'khmerophon-repo-files',
    configResolved(c) {
      base = c.base;
    },
    configureServer(server) {
      const routes = [
        { prefix: () => `${base}eval/`, dir: evalDir, ext: '.tsv', type: 'text/tab-separated-values; charset=utf-8' },
        { prefix: () => '/brand/icons/svg/', dir: brandDir, ext: '.svg', type: 'image/svg+xml' },
      ];
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? '').split('?')[0]!;
        for (const r of routes) {
          const prefix = r.prefix();
          const name = path.startsWith(prefix) ? decodeURIComponent(path.slice(prefix.length)) : '';
          if (!name || !list(r.dir, r.ext).includes(name)) continue;
          res.setHeader('Content-Type', r.type);
          res.setHeader('Cache-Control', 'no-store');
          res.end(readFileSync(resolve(r.dir, name)));
          return;
        }
        next();
      });
    },
    generateBundle() {
      for (const f of list(evalDir, '.tsv')) {
        this.emitFile({ type: 'asset', fileName: `eval/${f}`, source: readFileSync(resolve(evalDir, f)) });
      }
    },
  };
}

/**
 * Dev and build: `<i data-icon="copy"></i>` (optionally with class="...") in a page becomes the inline SVG of
 * src/ui/icons.ts, so static icons are in the HTML itself (no flash, no request). Unknown names fail the build.
 * `<i data-brand="khmerophon-icon-mono"></i>` becomes brand/icons/svg/khmerophon-icon-mono.svg inline, as
 * `svg.brand-mark` (decorative): a one-colour mark in currentColor, so CSS can colour it (the rail's accent).
 */
function inlineIcons(): Plugin {
  return {
    name: 'khmerophon-icons',
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        return html.replace(/<i data-icon="([a-z-]+)"(?: class="([^"]*)")?><\/i>/g, (_, name: string, cls?: string) => {
          if (!isIconName(name)) throw new Error(`khmerophon-icons: ${ctx.path} uses unknown icon "${name}"`);
          return iconSvg(name, cls ?? '');
        }).replace(/<i data-brand="([a-z0-9-]+)"><\/i>/g, (_, name: string) => {
          const file = resolve(brandDir, `${name}.svg`);
          const svg = readdirSync(brandDir).includes(`${name}.svg`) ? readFileSync(file, 'utf8').trim() : '';
          if (!/^<svg[\s>]/.test(svg) || !svg.includes('currentColor')) {
            throw new Error(`khmerophon-icons: ${ctx.path} uses brand "${name}": brand/icons/svg/${name}.svg is missing or not one-colour`);
          }
          return svg.replace(/^<svg/, '<svg class="brand-mark" aria-hidden="true" focusable="false"');
        });
      },
    },
  };
}

/**
 * Build only: a Content-Security-Policy <meta> in every page. The browser itself then refuses any
 * request to another origin (hard rule 1). 'wasm-unsafe-eval' lets ONNX Runtime compile its .wasm;
 * inline <script> blocks are allowed by their SHA-256 only.
 */
function contentSecurityPolicy(): Plugin {
  return {
    name: 'khmerophon-csp',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const hashes = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)]
          .map((m) => `'sha256-${createHash('sha256').update(m[1]!).digest('base64')}'`);
        const csp = [
          "default-src 'self'",
          `script-src 'self' 'wasm-unsafe-eval' ${hashes.join(' ')}`.trim(),
          "style-src 'self' 'unsafe-inline'",
          "img-src 'self' data: blob:",
          "font-src 'self'",
          "connect-src 'self'",
          "worker-src 'self'",
          "manifest-src 'self'",
          "object-src 'none'",
          "base-uri 'self'",
          "form-action 'none'",
        ].join('; ');
        const meta = `<meta http-equiv="Content-Security-Policy" content="${csp}" />`;
        if (!/<meta charset="UTF-8" \/>/.test(html)) throw new Error('khmerophon-csp: page has no <meta charset="UTF-8" />');
        return html.replace(/<meta charset="UTF-8" \/>/, (m) => `${m}\n    ${meta}`);
      },
    },
  };
}

/**
 * Build only: dist/sw.js from src/sw.js (the offline service worker). After everything is written
 * (bundle + public/ incl. the model files + eval files), every file in dist/ goes into the precache list
 * with its size and SHA-256 (the worker caches a file only with that hash), and VERSION = hash of all paths
 * and contents: any change = a new sw.js = a new cache, and the old caches are deleted when it activates.
 * Registered by src/ui/offline.ts with scope = base.
 */
function serviceWorker(): Plugin {
  const template = resolve(here, 'src/sw.js');
  let outDir = '';
  return {
    name: 'khmerophon-sw',
    apply: 'build',
    configResolved(c) {
      outDir = resolve(c.root, c.build.outDir);
    },
    closeBundle() {
      if (!KV_IN_BUILD) rmSync(resolve(outDir, 'models/akkhara-mini-kv'), { recursive: true, force: true });
      const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
        if (e.name.startsWith('.')) return [];
        const p = resolve(dir, e.name);
        return e.isDirectory() ? walk(p) : [relative(outDir, p).split(sep).join('/')];
      });
      const files = walk(outDir).filter((f) => f !== 'sw.js' && !NOT_PRECACHED.test(f) && !docsOnlyFiles.has(f)).sort();
      for (const page of ['index.html', 'playground/index.html']) {
        if (!files.includes(page)) throw new Error(`khmerophon-sw: ${outDir} has no ${page}`);
      }
      const all = createHash('sha256');
      const precache = files.map((path) => {
        const bytes = readFileSync(resolve(outDir, path));
        const sha256 = createHash('sha256').update(bytes).digest('hex');
        all.update(`${path}\0${sha256}\n`);
        return { path, bytes: bytes.length, sha256 }; // sw.js installs a file only with this hash
      });
      const version = all.digest('hex').slice(0, 12);
      const src = readFileSync(template, 'utf8');
      const marks = [/\/\* @khmerophon:version \*\/ '[^']*'/, /\/\* @khmerophon:precache \*\/ \[\]/];
      if (!marks.every((m) => m.test(src))) throw new Error('khmerophon-sw: markers missing in src/sw.js');
      const out = src
        .replace(marks[0]!, JSON.stringify(version))
        .replace(marks[1]!, `[\n${precache.map((f) => `  ${JSON.stringify(f)},`).join('\n')}\n]`);
      writeFileSync(resolve(outDir, 'sw.js'), out);
      const mb = precache.reduce((s, f) => s + f.bytes, 0) / 1e6;
      this.info?.(`sw.js: version ${version}, ${precache.length} files, ${mb.toFixed(1)} MB precached`);
    },
  };
}

export default defineConfig(({ command, isPreview }) => ({
  base: process.env.KHMEROPHON_BASE ?? (command === 'build' || isPreview ? '/khmerophon/' : '/'),
  // docsPages: the docs pages (web/docs/, src/docs/build.ts): inputs, shell, docs-only icons; before khmerophon-icons
  plugins: [repoFiles(), docsPages({ root: here, readFile: (p) => readFileSync(p, 'utf8'), site: docsSite, icons: docsIcons }), inlineIcons(), contentSecurityPolicy(), serviceWorker()],
  define: {
    __ORT_WASM_BYTES__: JSON.stringify(statSync(ortWasm).size),
    __KHMEROPHON_MODEL_PINS__: JSON.stringify(modelPins(command === 'serve' || KV_IN_BUILD)),
    // the model a page starts with until the visitor picks one: the original; KHMEROPHON_MODEL=kv only for measurements
    // (npm run loading on such a build, with KHMEROPHON_KV=1)
    __KHMEROPHON_DEFAULT_MODEL__: JSON.stringify(process.env.KHMEROPHON_MODEL === 'kv' ? 'kv' : 'original'),
  },
  optimizeDeps: {
    exclude: ['onnxruntime-web'],
  },
  // dev server: the default, plus the architecture diagram the landing page shows (docs/hf images; the build hashes it)
  server: { fs: { allow: [searchForWorkspaceRoot(process.cwd()), resolve(repo, 'docs/hf/khmerophon-mini-kv/images')] } },
  worker: {
    format: 'es',
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    // the ONNX Runtime .wasm is a separate 15 MB asset, not a JS chunk
    chunkSizeWarningLimit: 600,
    rolldownOptions: {
      input: {
        main: resolve(here, 'playground/index.html'), // the playground (src/main.ts)
        parity: resolve(here, 'parity.html'), // redirect: old address of the parity view
        home: resolve(here, 'index.html'), // the landing page (src/home/), the site's home
        homeOld: resolve(here, 'home.html'), // redirect: old address of the landing page
      },
    },
  },
}));
