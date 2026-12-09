#!/usr/bin/env node
/**
 * Licences check: everything the built site ships has an entry on the Licences view (src/ui/licences.json, shown by
 * src/ui/licences.ts), with the right version and its full texts in dist/. Run after `npm run build`; CI runs it next
 * to the build (.github/workflows/pages.yml). Markdown report on stdout, findings on stderr.
 *
 *   node scripts/licences.mjs            check dist/, plus a throwaway build (temp dir, no public/) that records what
 *                                        every output file is made of
 *   node scripts/licences.mjs --update   first rewrite the texts copied from this repo (LICENSE, NOTICE) and from
 *                                        node_modules (Vite, Rolldown) into public/licences/; if one changed, it
 *                                        stops (exit 1): build again, then check
 *
 * Exit 0 = pass, 1 = a finding, 2 = setup error (no dist/, no model files).
 *
 * Checks:
 *   build     dist/ is the build of this tree (the recorded build's file names are all in dist/)
 *   modules   every module in the page's and the engine worker's scripts maps to an entry: our sources by repo path
 *             (ships.modules), npm packages by name (ships.packages), bundler helpers by id (ships.virtual); every
 *             asset the bundle takes from a file (the ONNX Runtime .wasm, the brand icon) and every file a stylesheet
 *             pulls in with @import too (a remote @import fails)
 *   files     every file in dist/ is claimed by an entry (ships.files) or is one of the listed texts
 *   fonts     every .woff2 in dist/: its family and version, read from the font's own name table, match an entry
 *   stale     every package, helper, module glob, file glob and font an entry lists still ships
 *   versions  each entry's version = its source (the installed npm package, model.json, the fonts, a source line)
 *   texts     every text is in dist/ and not empty, and names the entry's licence; the copies of this repo's LICENSE
 *             and NOTICE are identical to them; texts from npm packages equal the installed package's file; texts
 *             fetched from a release start with a header line (source URL, release, SHA-256 of the text below) that
 *             matches the text and the entry's version; every file in public/licences/ is listed
 *   link      the playground (dist/playground/index.html) links the Licences view (#licences)
 *
 * Limits: a module is matched by where it lives. Everything under web/src/ counts as this repo's (Apache-2.0); code
 * copied into it from elsewhere (like the Lucide path data in src/ui/icons.ts) needs its own entry claiming that file
 * (ships.modules) and a docs/ATTRIBUTION.md row: the check keeps such an entry from going stale, it cannot find a
 * copy nobody listed.
 *
 * Texts from a release (ONNX Runtime, Lucide) are fetched at dev time only, never by the page (hard rule 1). When the
 * pinned onnxruntime-web changes, this check fails until they are fetched again: LICENSE and ThirdPartyNotices.txt of
 * the matching ONNX Runtime release (the GitHub tag; while github.com/microsoft/onnxruntime answers 404, the
 * onnxruntime wheel of that version on PyPI, which carries both under onnxruntime/), each with the header line in
 * front (copy the current one's shape), and the rows in docs/ATTRIBUTION.md (rule 6).
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { brotliDecompressSync } from 'node:zlib';
import { build } from 'vite';

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repo = resolve(web, '..');
const dist = join(web, 'dist');
const pub = join(web, 'public');
const MANIFEST = 'web/src/ui/licences.json';
const { values: args } = parseArgs({ options: { update: { type: 'boolean', default: false } } });

class SetupError extends Error {}
const findings = [];
const bad = (area, msg) => { if (!findings.includes(`${area}: ${msg}`)) findings.push(`${area}: ${msg}`); };
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const posix = (p) => p.split(sep).join('/');
/** "assets/main-*.js", "web/src/**": * = within one path segment, ** = anything */
const globRe = (g) => new RegExp(`^${g.split(/(\*\*|\*)/).map((p) => (p === '**' ? '.*' : p === '*' ? '[^/]*'
  : p.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))).join('')}$`);
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  if (e.name.startsWith('.')) return []; // like the service worker's precache list (vite.config.ts)
  const p = join(dir, e.name);
  return e.isDirectory() ? walk(p) : [p];
});

/** Text files from a release or a package: one header line, a blank line, then the text exactly as published. */
const HEADER = /^\[Khmerophon\] Source: (\S+) \(file ([^)]+)\); release: (\S+) (\S+); SHA-256 of the text below: ([0-9a-f]{64}); fetched (\d{4}-\d{2}-\d{2})\.(.*)$/;
function splitHeader(buf) {
  const text = buf.toString('utf8');
  const nl = text.indexOf('\n');
  const m = nl > 0 ? HEADER.exec(text.slice(0, nl)) : null;
  if (!m || text[nl + 1] !== '\n') return null;
  const body = buf.subarray(Buffer.byteLength(text.slice(0, nl + 2)));
  return { url: m[1], file: m[2], release: m[3], version: m[4], sha: m[5], fetched: m[6], body };
}

const STYLESHEET = /\.(css|scss|sass|less|styl|pcss|sss)(\?|$)/;

/** The words that show a text is the licence it claims to be (SPDX id -> a line every copy of it has). */
const MARKS = { 'Apache-2.0': 'Apache License', MIT: 'MIT License', ISC: 'ISC License', 'OFL-1.1': 'SIL OPEN FONT LICENSE', 'Unicode-3.0': 'UNICODE LICENSE V3' };

// ---- woff2: family and version from the font's own name table (W3C WOFF2 §5, OpenType "name") -------------------
const WOFF2_TAGS = ['cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca', 'prep',
  'CFF ', 'VORG', 'EBDT', 'EBLC', 'gasp', 'hdmx', 'kern', 'LTSH', 'PCLT', 'VDMX', 'vhea', 'vmtx', 'BASE', 'GDEF', 'GPOS',
  'GSUB', 'EBSC', 'JSTF', 'MATH', 'CBDT', 'CBLC', 'COLR', 'CPAL', 'SVG ', 'sbix', 'acnt', 'avar', 'bdat', 'bloc', 'bsln',
  'cvar', 'fdsc', 'feat', 'fmtx', 'fvar', 'gvar', 'hsty', 'just', 'lcar', 'mort', 'morx', 'opbd', 'prop', 'trak', 'Zapf',
  'Silf', 'Glat', 'Gloc', 'Feat', 'Sill'];
function woff2Names(file) {
  const b = readFileSync(file);
  if (b.toString('latin1', 0, 4) !== 'wOF2' || b.toString('latin1', 4, 8) === 'ttcf') throw new Error('not a single-font WOFF2 file');
  let p = 48;
  const base128 = () => {
    let v = 0;
    for (let i = 0; i < 5; i++) {
      const x = b[p++];
      v = v * 128 + (x & 127);
      if (!(x & 128)) return v;
    }
    throw new Error('bad UIntBase128');
  };
  const tables = [];
  for (let i = 0, n = b.readUInt16BE(12); i < n; i++) {
    const flags = b[p++];
    const tag = (flags & 63) === 63 ? b.toString('latin1', p, (p += 4)) : WOFF2_TAGS[flags & 63];
    const orig = base128();
    const version = (flags >> 6) & 3;
    const transformed = tag === 'glyf' || tag === 'loca' ? version === 0 : version !== 0;
    tables.push({ tag, length: transformed ? base128() : orig });
  }
  const data = brotliDecompressSync(b.subarray(p, p + b.readUInt32BE(20)));
  let off = 0;
  let name = null;
  for (const t of tables) {
    if (t.tag === 'name') name = data.subarray(off, off + t.length);
    off += t.length;
  }
  if (!name) throw new Error('no name table');
  const out = {};
  const strings = name.readUInt16BE(4);
  for (let i = 0, n = name.readUInt16BE(2); i < n; i++) {
    const r = 6 + i * 12;
    const [platform, id, length, at] = [name.readUInt16BE(r), name.readUInt16BE(r + 6), name.readUInt16BE(r + 8), name.readUInt16BE(r + 10)];
    if (platform !== 3 || out[id] !== undefined) continue; // Windows, UTF-16BE
    const s = name.subarray(strings + at, strings + at + length);
    out[id] = String.fromCharCode(...Array.from({ length: s.length / 2 }, (_, k) => s.readUInt16BE(2 * k)));
  }
  const family = out[16] ?? out[1]; // the typographic family ("Kantumruy Pro"), else the legacy one
  const version = /Version (\d+\.\d+)/.exec(out[5] ?? '')?.[1];
  if (!family || !version) throw new Error(`no family or version in its name table (${JSON.stringify(out[5])})`);
  return { family, version };
}

// ---- a throwaway build that records what every output file is made of ------------------------------------------
async function recordBuild() {
  const out = mkdtempSync(join(tmpdir(), 'khmerophon-licences-'));
  const parts = new Map(); // module id or asset source -> output files
  const outputs = new Set();
  const add = (id, file) => parts.set(id, [...(parts.get(id) ?? []), file]);
  const record = (bundle, top) => {
    for (const [file, o] of Object.entries(bundle)) {
      if (top) outputs.add(file);
      if (o.type === 'chunk') {
        for (const [id, m] of Object.entries(o.modules ?? {})) {
          // a module tree-shaken to nothing does not ship; a stylesheet always has length 0 here (its rules go to
          // the .css file), so it counts
          if (m && m.renderedLength === 0 && !STYLESHEET.test(id)) continue;
          add(id, file);
        }
      } else {
        for (const src of o.originalFileNames ?? []) add(src, file);
      }
    }
  };
  // the page: what is written (Vite drops the empty chunk of a page without a script of its own); the engine worker
  // is bundled in memory and handed to the page's bundle as a file, so it is recorded when it is generated
  const page = { name: 'khmerophon-licences-record', writeBundle: (_, bundle) => record(bundle, true) };
  const worker = { name: 'khmerophon-licences-record-worker', generateBundle: (_, bundle) => record(bundle, false) };
  // CSS @import: the CSS step inlines the imported file, so it never becomes a module of the bundle. Before that step,
  // every @import of a stylesheet (and theirs, recursively) is resolved like Vite does (relative first, then a package)
  // and recorded under the stylesheet that pulls it in.
  const imported = new Map(); // imported file -> the stylesheet that imports it
  const IMPORT = /@import\s+(?:url\(\s*)?(["']?)([^"')\s;]+)\1/g;
  const cssImports = {
    name: 'khmerophon-licences-css-imports',
    enforce: 'pre',
    async transform(code, id) {
      const file = id.split('?')[0];
      if (id.startsWith('\0') || !STYLESHEET.test(file)) return null;
      const seen = new Set([file]);
      const scan = async (text, from) => {
        for (const [, , spec] of text.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(IMPORT)) {
          if (/^([a-z][a-z0-9+.-]*:)?\/\//i.test(spec)) { imported.set(`remote:${spec}`, from); continue; }
          const local = /^[./]/.test(spec) ? null : await this.resolve(`./${spec}`, from);
          const target = (local ?? await this.resolve(spec, from))?.id?.split('?')[0];
          if (!target) { imported.set(`unresolved:${spec}`, from); continue; }
          imported.set(target, from);
          if (!seen.has(target) && STYLESHEET.test(target) && existsSync(target)) {
            seen.add(target);
            await scan(readFileSync(target, 'utf8'), target);
          }
        }
      };
      await scan(code, file);
      return null;
    },
  };
  try {
    await build({
      root: web, configFile: join(web, 'vite.config.ts'), logLevel: 'silent',
      plugins: [cssImports, page], worker: { plugins: () => [cssImports, worker] },
      build: { outDir: out, emptyOutDir: true, copyPublicDir: false },
    });
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
  for (const [target, from] of imported) {
    let top = from; // the stylesheet that is a module of the bundle
    for (let i = 0; !parts.has(top) && imported.has(top) && i < 100; i++) top = imported.get(top);
    for (const f of parts.get(top) ?? [`a stylesheet imported by ${posix(relative(repo, from))}`]) add(target, f);
  }
  return { parts, outputs };
}

/** A module id or an asset's source file: an npm package, a bundler helper, or a file of this repo. */
function classify(id) {
  if (id.startsWith('\0')) return { kind: 'virtual', name: id.slice(1) };
  if (id.startsWith('remote:')) return { kind: 'outside', name: `CSS @import of ${id.slice(7)} (another origin, hard rule 1)` };
  if (id.startsWith('unresolved:')) return { kind: 'outside', name: `CSS @import "${id.slice(11)}" (could not be resolved)` };
  const path = resolve(web, id.split('?')[0]); // module ids are absolute; asset sources are relative to web/
  const key = `${sep}node_modules${sep}`;
  const at = path.lastIndexOf(key);
  if (at >= 0) {
    const [a, b] = path.slice(at + key.length).split(sep);
    return { kind: 'package', name: a.startsWith('@') ? `${a}/${b}` : a };
  }
  const rel = posix(relative(repo, path));
  return rel.startsWith('../') ? { kind: 'outside', name: path } : { kind: 'module', name: rel };
}

// ---- --update: the texts copied from this repo and from node_modules ---------------------------------------------
function update(components) {
  let wrote = 0;
  const lock = JSON.parse(readFileSync(join(web, 'package-lock.json'), 'utf8'));
  const today = new Date().toISOString().slice(0, 10);
  for (const c of components) {
    for (const t of c.texts) {
      const dest = join(pub, t.file);
      if (!t.from || t.from.release || !posix(relative(pub, dest)).startsWith('licences/')) continue;
      let bytes;
      if (t.from.repo) {
        bytes = readFileSync(join(repo, t.from.repo));
      } else if (t.from.npm) {
        const pkg = t.from.npm;
        const src = join(web, 'node_modules', pkg, t.from.file);
        const { version } = JSON.parse(readFileSync(join(web, 'node_modules', pkg, 'package.json'), 'utf8'));
        const entry = lock.packages?.[`node_modules/${pkg}`];
        if (!entry?.resolved || entry.version !== version) throw new SetupError(`${pkg}: not in package-lock.json at ${version}; run npm ci`);
        const body = readFileSync(src);
        const old = existsSync(dest) ? splitHeader(readFileSync(dest)) : null;
        if (old && old.version === version && old.body.equals(body)) continue; // unchanged: keep its fetch date
        const head = `[Khmerophon] Source: ${entry.resolved} (file package/${t.from.file}); release: ${pkg} ${version}; `
          + `SHA-256 of the text below: ${sha256(body)}; fetched ${today}. Copied from web/node_modules/${pkg}/${t.from.file} as `
          + 'installed by npm ci (integrity checked against web/package-lock.json).';
        bytes = Buffer.concat([Buffer.from(`${head}\n\n`), body]);
      } else {
        continue;
      }
      if (existsSync(dest) && readFileSync(dest).equals(bytes)) continue;
      writeFileSync(dest, bytes);
      wrote++;
      console.error(`[licences] wrote ${posix(relative(web, dest))}`);
    }
  }
  return wrote;
}

// ---- the check -----------------------------------------------------------------------------------------------------
async function main() {
  const { components: all } = JSON.parse(readFileSync(join(repo, MANIFEST), 'utf8'));
  if (args.update && update(all) > 0) {
    // dist/ still has the old texts: the check below would only report that
    console.error('[licences] public/licences/ changed: run npm run build, then this check again');
    return 1;
  }
  if (!existsSync(join(dist, 'index.html'))) throw new SetupError('web/dist/ has no index.html: run npm run build first');
  if (!existsSync(join(dist, 'models/akkhara-mini/model.json'))) {
    throw new SetupError('web/dist/ has no model files: run npm run model, then npm run build');
  }
  // a build without the KV-cache export (KHMEROPHON_KV=0, or no export in public/) ships none of its files: its entry
  // and the claims on its folder are left out, as the Licences view does (src/ui/licences.ts)
  const KV_DIR = 'models/akkhara-mini-kv/';
  const kvInBuild = existsSync(join(dist, KV_DIR));
  const components = kvInBuild ? all : all.filter((c) => c.id !== 'akkhara-mini-kv').map((c) => (c.ships?.files
    ? { ...c, ships: { ...c.ships, files: c.ships.files.filter((g) => !g.startsWith(KV_DIR)) } } : c));
  const ids = new Set();
  for (const c of components) {
    if (ids.has(c.id)) bad('manifest', `two entries with the id "${c.id}"`);
    ids.add(c.id);
    for (const k of ['name', 'version', 'licence', 'by', 'what']) if (!c[k]) bad('manifest', `${c.id} has no "${k}"`);
    if (!c.texts?.length) bad('manifest', `${c.id} lists no licence text`);
    if (!['files', 'modules', 'packages', 'virtual', 'fonts'].some((k) => c.ships?.[k]?.length)) {
      bad('manifest', `${c.id} lists nothing it ships (ships.files, modules, packages, virtual or fonts)`);
    }
  }

  // what the page and the engine worker are made of
  const { parts, outputs } = await recordBuild();
  const distFiles = walk(dist).map((p) => posix(relative(dist, p))).sort();
  const inDist = new Set(distFiles);
  const missingOut = [...outputs].filter((f) => !inDist.has(f));
  if (missingOut.length) {
    bad('build', `dist/ is not the build of this tree (not in dist/: ${missingOut.join(', ')}); run npm run build, then this check`);
  }
  const used = new Set();
  for (const [id, files] of parts) {
    const p = classify(id);
    const where = `(in ${[...new Set(files)].join(', ')})`;
    const label = p.kind === 'virtual' ? `bundler helper "${p.name}"` : p.kind === 'package' ? `npm package "${p.name}"` : p.name;
    if (p.kind === 'outside') { bad('modules', `${label} ${where} is not a file of this repository or of an npm package`); continue; }
    const owners = components.filter((c) => (p.kind === 'virtual' ? c.ships?.virtual?.includes(p.name)
      : p.kind === 'package' ? c.ships?.packages?.includes(p.name)
        : c.ships?.modules?.some((g) => globRe(g).test(p.name))));
    if (!owners.length) bad('modules', `${label} ${where} ships with no entry in ${MANIFEST} (ships.${p.kind === 'module' ? 'modules' : p.kind === 'package' ? 'packages' : 'virtual'})`);
    for (const c of owners) {
      if (p.kind === 'virtual') used.add(`${c.id} virtual ${p.name}`);
      else if (p.kind === 'package') used.add(`${c.id} packages ${p.name}`);
      else for (const g of c.ships.modules.filter((x) => globRe(x).test(p.name))) used.add(`${c.id} modules ${g}`);
    }
  }

  // every file in dist/
  const textFiles = new Map(components.flatMap((c) => c.texts.map((t) => [t.file, c])));
  for (const f of distFiles) {
    const owners = components.filter((c) => c.ships?.files?.some((g) => globRe(g).test(f)));
    for (const c of owners) for (const g of c.ships.files.filter((x) => globRe(x).test(f))) used.add(`${c.id} files ${g}`);
    if (!owners.length && !textFiles.has(f)) bad('files', `dist/${f} ships with no entry in ${MANIFEST} (ships.files)`);
  }

  // fonts, by their own name table
  const fontVersions = new Map();
  for (const f of distFiles.filter((x) => x.endsWith('.woff2'))) {
    let font;
    try {
      font = woff2Names(join(dist, f));
    } catch (e) {
      bad('fonts', `dist/${f}: ${e.message}`);
      continue;
    }
    const owner = components.find((c) => c.ships?.fonts?.includes(font.family));
    if (!owner) { bad('fonts', `dist/${f} is ${font.family} ${font.version}: no entry lists the font "${font.family}"`); continue; }
    used.add(`${owner.id} fonts ${font.family}`);
    if (!owner.ships.files?.some((g) => globRe(g).test(f))) bad('fonts', `dist/${f} (${font.family}) is not in ${owner.id}'s ships.files`);
    const seen = fontVersions.get(font.family);
    if (seen && seen !== font.version) bad('fonts', `${font.family}: dist/ has versions ${seen} and ${font.version}`);
    fontVersions.set(font.family, font.version);
  }

  // stale entries: listed, but no longer shipped
  for (const c of components) {
    for (const kind of ['virtual', 'packages', 'modules', 'files', 'fonts']) {
      for (const x of c.ships?.[kind] ?? []) {
        if (!used.has(`${c.id} ${kind} ${x}`)) bad('stale', `${c.id}: ships.${kind} "${x}" is not in the build (remove it, or the entry)`);
      }
    }
  }

  // versions
  const npmVersion = (pkg) => JSON.parse(readFileSync(join(web, 'node_modules', pkg, 'package.json'), 'utf8')).version;
  for (const c of components) {
    const v = c.versionFrom ?? {};
    let want;
    try {
      if (v.npm) want = npmVersion(v.npm);
      else if (v.json) want = String(JSON.parse(readFileSync(join(repo, v.json), 'utf8'))[v.key] ?? '').slice(0, v.length ?? undefined);
      else if (v.text) want = new RegExp(v.pattern).exec(readFileSync(join(repo, v.text), 'utf8'))?.[1];
      else if (v.font) want = fontVersions.get(v.font);
      else bad('versions', `${c.id} has no versionFrom`);
    } catch (e) {
      bad('versions', `${c.id}: ${e.message}`);
    }
    if (want !== undefined && want !== c.version) bad('versions', `${c.id}: the page says ${c.version}, its source says ${want ?? 'nothing'}`);
    for (const pkg of c.ships?.packages ?? []) {
      const got = npmVersion(pkg);
      if (got !== c.version) bad('versions', `${c.id}: the page says ${c.version}, ${pkg} is ${got}`);
    }
  }

  // the texts
  for (const c of components) {
    const bodies = [];
    for (const t of c.texts) {
      const file = join(dist, t.file);
      if (!existsSync(file) || statSync(file).size === 0) { bad('texts', `${c.id}: dist/${t.file} is missing or empty`); continue; }
      const buf = readFileSync(file);
      const head = splitHeader(buf);
      bodies.push((head?.body ?? buf).toString('utf8'));
      if (head && sha256(head.body) !== head.sha) bad('texts', `dist/${t.file}: the text does not match the SHA-256 in its header line`);
      if (t.from?.repo) {
        if (!buf.equals(readFileSync(join(repo, t.from.repo)))) bad('texts', `dist/${t.file} differs from ${t.from.repo} (node scripts/licences.mjs --update)`);
      } else if (t.from?.npm) {
        const version = npmVersion(t.from.npm);
        if (!head) bad('texts', `dist/${t.file} has no header line (node scripts/licences.mjs --update)`);
        else if (head.release !== t.from.npm || head.version !== version || !head.body.equals(readFileSync(join(web, 'node_modules', t.from.npm, t.from.file)))) {
          bad('texts', `dist/${t.file} is not ${t.from.npm} ${version}'s ${t.from.file} (node scripts/licences.mjs --update)`);
        }
      } else if (t.from?.release) {
        if (!head) bad('texts', `dist/${t.file} has no header line (source, release, SHA-256)`);
        else if (head.release !== t.from.release || head.version !== c.version) {
          bad('texts', `dist/${t.file} is from ${head.release} ${head.version}, the entry ships ${c.version}: fetch it from the ${t.from.release} ${c.version} release (see the top of this script)`);
        }
      }
    }
    for (const id of c.licence.split(/ (?:AND|OR) /)) {
      const mark = MARKS[id];
      if (!mark) bad('texts', `${c.id}: unknown licence id "${id}" (add its mark to MARKS)`);
      else if (!bodies.some((b) => b.includes(mark))) bad('texts', `${c.id}: none of its texts is the ${id} licence ("${mark}")`);
    }
  }
  const listed = new Set(components.flatMap((c) => c.texts.map((t) => t.file)));
  for (const f of walk(join(pub, 'licences')).map((p) => posix(relative(pub, p)))) {
    if (!listed.has(f)) bad('texts', `web/public/${f} is on no entry (list it, or delete it)`);
  }

  // the way in
  if (!readFileSync(join(dist, 'playground/index.html'), 'utf8').includes('href="#licences"')) bad('link', 'dist/playground/index.html has no link to #licences');

  // report
  const lines = ['## Licences (web/src/ui/licences.json against web/dist)', '',
    '| Component | Version | Licence | Texts |', '|---|---|---|---|',
    ...components.map((c) => `| ${c.name} | ${c.version} | ${c.licence} | ${c.texts.map((t) => t.file).join(', ')} |`), '',
    `${distFiles.length} files in dist/, ${parts.size} modules and assets in the bundles.`, ''];
  if (findings.length) lines.push(`**FAIL**: ${findings.length} finding(s)`, '', ...findings.map((f) => `- ${f}`), '');
  else lines.push('PASS: every shipped package, helper, font and file has an entry, with its version and full texts.', '');
  console.log(lines.join('\n'));
  for (const f of findings) console.error(`[licences] ${f}`);
  return findings.length ? 1 : 0;
}

main().then((code) => process.exit(code), (e) => {
  console.error(`licences: ${e instanceof SetupError ? e.message : `error: ${e instanceof Error ? e.stack : e}`}`);
  process.exit(2);
});
