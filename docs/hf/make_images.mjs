#!/usr/bin/env node
// Images of the Khmerophon README and the Hugging Face card draft (docs/hf/khmerophon-mini-kv/README.md).
//
//   node docs/hf/make_images.mjs            write the SVGs (light + dark) into docs/hf/khmerophon-mini-kv/images/
//   node docs/hf/make_images.mjs --png      also the PNGs (2x), rendered by the headless Chromium of web/ (Playwright)
//   node docs/hf/make_images.mjs --check    rebuild the SVGs in memory and compare them with the files (exit 1 on a
//                                           difference); also checks that README.md and the card share the same
//                                           Engine section
//
// Every number in the charts is read from docs/BENCHMARKS.md (rows picked by commit and model, below); the script
// stops when a row is missing or its format changed, so a chart never shows a number the log does not have.
// Khmer text is drawn from outlines (docs/hf/khmer-outlines.json, made by docs/hf/khmer_outlines.py), so the
// images need no Khmer font. No dependencies for the SVGs; --png needs Playwright (cd web && npm ci), or
// KHMEROPHON_PLAYWRIGHT=<path to a playwright package>. Nothing is fetched: the PNG step blocks every request.
//
// Written for this repo (Apache-2.0). Colours: one hue, two steps (p50 dark, p95 light), checked for both themes.

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '../..');
const OUT = join(HERE, 'khmerophon-mini-kv/images');
const args = new Set(process.argv.slice(2));

// ---- data: docs/BENCHMARKS.md ------------------------------------------------------------------------------

function benchRows() {
  const md = readFileSync(join(REPO, 'docs/BENCHMARKS.md'), 'utf8');
  const rows = [];
  for (const line of md.split('\n')) {
    if (!/^\| 20\d\d-\d\d-\d\d \|/.test(line)) continue;
    const cells = line.split('|').slice(1, -1).map((s) => s.trim());
    if (cells.length !== 12) throw new Error(`BENCHMARKS.md: a row with ${cells.length} cells: ${line.slice(0, 60)}`);
    const [date, commit, platform, device, model, top1, top5, load, size, realChat, context, notes] = cells;
    rows.push({ date, commit, platform, device, model, top1, top5, load, size, realChat, context, notes });
  }
  return rows;
}

function one(rows, commit, test, what) {
  const hit = rows.filter((r) => r.commit === commit && test(r));
  if (hit.length !== 1) throw new Error(`BENCHMARKS.md: expected 1 row for ${what} (${commit}), found ${hit.length}`);
  return hit[0];
}

function pair(cell, what) {
  const m = /^(\d+(?:\.\d+)?) \/ (\d+(?:\.\d+)?)$/.exec(cell);
  if (!m) throw new Error(`BENCHMARKS.md: "${cell}" is not "p50 / p95" (${what})`);
  return { p50: m[1], p95: m[2] }; // strings: printed exactly as logged
}

function data() {
  const rows = benchRows();
  const web = (r) => r.platform === 'web';
  const oldOrig = one(rows, '7104144', (r) => web(r) && r.model.includes('**old engine**'), 'old engine + original');
  const newOrig = one(rows, '7104144', (r) => web(r) && r.model.includes('**new engine** (src/engine2, full-prefix path)'),
    'new engine + original');
  const newKv = one(rows, '7104144', (r) => web(r) && r.model.startsWith('KV-cache int8 1bdca49'), 'new engine + KV');
  const perKey = [
    { label: 'First engine (deleted in E3) · original', row: oldOrig },
    { label: 'Khmerophon engine · original', row: newOrig },
    { label: 'Khmerophon engine · KV export', row: newKv, strong: true },
  ].map((s) => ({ ...s, top1: pair(s.row.top1, s.label), top5: pair(s.row.top5, s.label) }));

  const step = one(rows, 'a365681', (r) => r.model.startsWith('decoder step only'), 'decoder step');
  const re = /p50 \/ p95 ms per step: 5 beams merged ([\d.]+) \/ ([\d.]+), two files [\d.]+ \/ [\d.]+, original \(whole prefix re-run, prefixes 1-31\) ([\d.]+) \/ ([\d.]+); 1 beam merged ([\d.]+) \/ ([\d.]+), two files [\d.]+ \/ [\d.]+, original ([\d.]+) \/ ([\d.]+)\./;
  const m = re.exec(step.notes);
  if (!m) throw new Error('BENCHMARKS.md a365681: the decoder-step numbers changed format');
  const [, k5a, k5b, o5a, o5b, k1a, k1b, o1a, o1b] = m;
  const x = (a, b) => (Number(a) / Number(b)).toFixed(1);
  const speed5 = x(o5a, k5a);
  const speed1 = x(o1a, k1a);
  if (!step.notes.includes(`${speed5}x faster at 5 beams, ${speed1}x at 1 beam`))
    throw new Error(`BENCHMARKS.md a365681: computed ${speed5}x / ${speed1}x, the row says otherwise`);
  const decoder = {
    beam1: [{ label: 'No cache (original decoder)', v: { p50: o1a, p95: o1b } },
      { label: 'KV cache (merged decoder)', v: { p50: k1a, p95: k1b }, strong: true, note: `${speed1}× faster at p50` }],
    beam5: [{ label: 'No cache (original decoder)', v: { p50: o5a, p95: o5b } },
      { label: 'KV cache (merged decoder)', v: { p50: k5a, p95: k5b }, strong: true, note: `${speed5}× faster at p50` }],
  };
  return { perKey, decoder, rows: { oldOrig, newOrig, newKv, step } };
}

// ---- theme -------------------------------------------------------------------------------------------------

const THEMES = {
  light: {
    bg: '#fcfcfb', ink: '#0b0b0b', ink2: '#52514e', grid: '#e1e0d9', axis: '#c3c2b7', frame: '#e1e0d9',
    p50: '#2a78d6', p95: '#86b6ef',
    box: '#ffffff', boxLine: '#c3c2b7', accent: '#2a78d6', accentFill: '#edf4fd', zone: '#f3f2ee',
    arrow: '#52514e', cellFill: '#cde2fb', no: '#d03b3b',
  },
  dark: {
    bg: '#1a1a19', ink: '#f0efec', ink2: '#c3c2b7', grid: '#2c2c2a', axis: '#383835', frame: '#2c2c2a',
    p50: '#3987e5', p95: '#184f95',
    box: '#232322', boxLine: '#4a4945', accent: '#3987e5', accentFill: '#152436', zone: '#212120',
    arrow: '#c3c2b7', cellFill: '#1c3a63', no: '#e66767',
  },
};
const SANS = "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace";

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n = (v) => Math.round(v * 10) / 10; // one decimal in the SVG: same bytes on every machine

function text(x, y, s, { size = 13, fill, weight = 400, anchor = 'start', mono = false, cls = '' } = {}) {
  return `<text x="${n(x)}" y="${n(y)}" font-size="${size}"${weight !== 400 ? ` font-weight="${weight}"` : ''}`
    + `${anchor !== 'start' ? ` text-anchor="${anchor}"` : ''}${mono ? ` font-family="${MONO}"` : ''}`
    + `${cls ? ` class="${cls}"` : ''} fill="${fill}">${esc(s)}</text>`;
}

function svgOpen(w, h, t, title, desc) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" `
    + `aria-labelledby="t d" font-family="${SANS}">\n<title id="t">${esc(title)}</title>\n<desc id="d">${esc(desc)}</desc>\n`
    + `<rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="12" fill="${t.bg}" stroke="${t.frame}"/>\n`;
}

// ---- charts ------------------------------------------------------------------------------------------------

// A bar for one row: p50 from the baseline (square ends), a 2px surface gap, then p95 with a 4px rounded end.
function bar(t, x0, y, h, k, v) {
  const a = x0 + Number(v.p50) * k;
  const b = x0 + Number(v.p95) * k;
  const r = Math.min(4, (b - a - 2) / 2, h / 2);
  let s = `<rect x="${n(x0)}" y="${n(y)}" width="${n(a - x0)}" height="${h}" fill="${t.p50}"/>`;
  if (b - a > 3) {
    const x = a + 2;
    s += `<path d="M${n(x)} ${n(y)}H${n(b - r)}Q${n(b)} ${n(y)} ${n(b)} ${n(y + r)}V${n(y + h - r)}`
      + `Q${n(b)} ${n(y + h)} ${n(b - r)} ${n(y + h)}H${n(x)}Z" fill="${t.p95}"/>`;
  }
  return { svg: s, end: b };
}

function legend(t, x, y) {
  return `<rect x="${x}" y="${y - 10}" width="12" height="12" rx="2" fill="${t.p50}"/>`
    + text(x + 18, y, 'p50 (median)', { size: 13, fill: t.ink2 })
    + `<rect x="${x + 124}" y="${y - 10}" width="12" height="12" rx="2" fill="${t.p95}"/>`
    + text(x + 142, y, 'p95', { size: 13, fill: t.ink2 });
}

// Horizontal bar chart in panels that share one x scale. panels: [{heading, sub, rows: [{label, v, strong, note}]}]
function barChart(t, { w, title, subtitle, panels, max, ticks, unit, footer, desc }) {
  const pad = 32;
  const x0 = 312;
  const x1 = w - 150;
  const k = (x1 - x0) / max;
  const rowH = 40;
  const barH = 20;
  let y = 48;
  let body = text(pad, y, title, { size: 19, weight: 600, fill: t.ink });
  y += 26;
  body += text(pad, y, subtitle, { size: 13, fill: t.ink2 });
  y += 30;
  body += legend(t, pad, y);
  y += 22;
  for (const p of panels) {
    y += 22;
    body += text(pad, y, p.heading, { size: 14.5, weight: 600, fill: t.ink })
      + (p.sub ? text(pad + p.headingWidth, y, p.sub, { size: 13, fill: t.ink2 }) : '');
    const top = y + 12;
    const bottom = top + p.rows.length * rowH;
    for (const v of ticks) {
      const gx = x0 + v * k;
      body += `<line x1="${n(gx)}" y1="${top}" x2="${n(gx)}" y2="${bottom}" stroke="${v === 0 ? t.axis : t.grid}" stroke-width="1"/>`;
      body += text(gx, bottom + 18, v === ticks[ticks.length - 1] ? `${v} ${unit}` : String(v),
        { size: 12, fill: t.ink2, anchor: 'middle', cls: 'tick' });
    }
    p.rows.forEach((r, i) => {
      const ry = top + i * rowH + (rowH - barH) / 2;
      const cy = ry + barH / 2 + 4.5;
      body += text(pad, cy, r.label, { size: 13.5, weight: r.strong ? 600 : 400, fill: t.ink });
      const b = bar(t, x0, ry, barH, k, r.v);
      body += b.svg;
      body += text(b.end + 8, cy, `${r.v.p50} / ${r.v.p95} ms`, { size: 13, fill: t.ink, weight: r.strong ? 600 : 400 });
      // fixed room for the value label ("0.88 / 0.95 ms" is about 95 px at 13 px in common system fonts)
      if (r.note) body += text(b.end + 8 + 112, cy, `· ${r.note}`, { size: 13, fill: t.ink2 });
    });
    y = bottom + 30;
  }
  y += 10;
  for (const line of footer) {
    body += text(pad, y, line, { size: 12, fill: t.ink2 });
    y += 18;
  }
  const h = y + 10;
  return `${svgOpen(w, h, t, title, desc)}${body}\n</svg>\n`;
}

function perKeyChart(t, d) {
  const rows = (key) => d.perKey.map((s) => ({ label: s.label, v: s[key], strong: s.strong }));
  const desc = `Per letter key in the browser, p50 / p95 ms. #1: ${d.perKey.map((s) => `${s.label} ${s.top1.p50} / ${s.top1.p95}`).join('; ')}. `
    + `Top-5: ${d.perKey.map((s) => `${s.label} ${s.top5.p50} / ${s.top5.p95}`).join('; ')}. Source: docs/BENCHMARKS.md rows 7104144.`;
  return barChart(t, {
    w: 960,
    title: 'Per-key latency in the browser',
    subtitle: 'Engine time per letter key while typing the example sentences (no UI), lower is better. Same machine, session, keys.',
    panels: [
      { heading: '#1 suggestion', sub: '· greedy, on every key', headingWidth: 106, rows: rows('top1') },
      { heading: 'Top-5 suggestions', sub: '· 5-beam search, timed on every key', headingWidth: 138, rows: rows('top5') },
    ],
    max: 200,
    ticks: [0, 50, 100, 150, 200],
    unit: 'ms',
    footer: [
      'Apple M4 · headless Chromium (Playwright 1.64.0) · onnxruntime-web 1.31.1, wasm, 1 thread · 5 beams, top-5, 6-word chunks ·',
      'npm run parity bench (the method of tools/model/bench.py). Source: docs/BENCHMARKS.md, the three rows of commit 7104144 (2026-12-02).',
    ],
    desc,
  });
}

function decoderChart(t, d) {
  const desc = `Decoder step, p50 / p95 ms per step. Batch 1: ${d.decoder.beam1.map((r) => `${r.label} ${r.v.p50} / ${r.v.p95}`).join('; ')}. `
    + `Batch 5: ${d.decoder.beam5.map((r) => `${r.label} ${r.v.p50} / ${r.v.p95}`).join('; ')}. Source: docs/BENCHMARKS.md row a365681.`;
  return barChart(t, {
    w: 960,
    title: 'One decoder step, with and without the KV cache',
    subtitle: 'Milliseconds per decoder step (30-id input, 30 cached steps), lower is better.',
    panels: [
      { heading: '1 beam', sub: '· batch 1, as for the greedy #1', headingWidth: 62, rows: d.decoder.beam1 },
      { heading: '5 beams', sub: '· batch 5, as for the top-5', headingWidth: 70, rows: d.decoder.beam5 },
    ],
    max: 45,
    ticks: [0, 10, 20, 30, 40],
    unit: 'ms',
    footer: [
      'Apple M4 · Node 24.21.0 (no browser) · onnxruntime-web 1.31.1, wasm, 1 thread · 30-id input, 30 cached steps, 15 runs × 2 orders;',
      'no cache = the original decoder re-runs the whole prefix (1-31 letters) every step. Source: docs/BENCHMARKS.md row a365681 (2026-12-02),',
      'node tools/model/bench_decoders_web.mjs.',
    ],
    desc,
  });
}

// ---- architecture diagram ----------------------------------------------------------------------------------

const KHMER = JSON.parse(readFileSync(join(HERE, 'khmer-outlines.json'), 'utf8'));

function khmer(label, weight, x, baseline, size, fill) {
  const g = KHMER.labels[`${label}@${weight}`];
  if (!g) throw new Error(`khmer-outlines.json has no "${label}" at weight ${weight}: add it to khmer_outlines.py`);
  const s = size / KHMER.unitsPerEm;
  return { svg: `<path transform="translate(${n(x)} ${n(baseline)}) scale(${s})" fill="${fill}" d="${g.d}"/>`, width: g.advance * s };
}

// A box: title + lines (strings, or {t, mono}); class "box" lets the PNG step check that the text fits.
function box(t, { x, y, w, h, title, lines = [], accent = false, fill, titleSize = 15, extra = '' }) {
  const f = fill ?? (accent ? t.accentFill : t.box);
  let s = `<g class="box"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="10" fill="${f}" stroke="${accent ? t.accent : t.boxLine}" stroke-width="${accent ? 1.5 : 1}"/>`;
  s += text(x + 16, y + 27, title, { size: titleSize, weight: 600, fill: t.ink });
  let ly = y + 50;
  for (const l of lines) {
    const o = typeof l === 'string' ? { t: l } : l;
    s += text(x + 16, ly, o.t, { size: o.mono ? 12.5 : 13, fill: o.mono ? t.ink : t.ink2, mono: !!o.mono });
    ly += 20;
  }
  return `${s}${extra}</g>\n`;
}

function arrow(t, pts, { label, lx, ly, anchor = 'middle', color } = {}) {
  const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${n(x)} ${n(y)}`).join('');
  let s = `<path d="${d}" fill="none" stroke="${color ?? t.arrow}" stroke-width="1.5" stroke-linejoin="round" marker-end="url(#ah)"/>`;
  if (label) s += text(lx, ly, label, { size: 12, fill: t.ink2, anchor });
  return `${s}\n`;
}

function architecture(t) {
  const W = 1040;
  const H = 1228;
  const desc = 'Panel 1, how a key becomes Khmer: you type Sing Khmer (nh tv psar); the text is cut into chunks of 6 words '
    + '(finished chunks cached, cache emptied on commit); the tokenizer gives one id per character (243-entry vocabulary, at '
    + 'most 159 ids then end of sequence); the encoder (6 layers, d_model 384) runs once per chunk text; the decoder (3 layers, '
    + '6 heads of 64, int8) runs one step per Khmer letter with two caches: the cross-attention cache, made once at step 1 '
    + 'and reused at batch 1, and the self-attention cache, which grows by one letter per step and is gathered by parent beam; '
    + 'the search takes greedy for #1 and a 5-beam search for the top-5; the suggestion bar shows ខ្ញុំទៅផ្សារ as #1 and '
    + 'ញ៉ាំទៅផ្សារ as #2. Panel 2, in the browser: the page (main thread) sends the Latin to the engine worker (our engine '
    + 'with ONNX Runtime Web, wasm, 1 thread) and shows #1 and top-5; before load the model check compares size and SHA-256 '
    + 'of every model file with pins built into the bundle (Khmerophon engine); the model files come from the same origin, kept offline by the '
    + 'service worker (the public site runs the KV export by default and keeps it offline; the original int8 files '
    + 'are cached when picked); typed text stays in memory, the caches are emptied on commit, on new settings and when the page is '
    + 'hidden; nothing typed leaves the device.';
  let s = svgOpen(W, H, t, 'Khmerophon: akkhara-mini with a KV cache, and the web engine', desc);
  s += `<defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">`
    + `<path d="M0 0L10 5L0 10Z" fill="${t.arrow}"/></marker></defs>\n`;

  // Panel 1
  s += text(32, 48, 'How a key becomes Khmer', { size: 22, weight: 600, fill: t.ink });
  s += text(32, 74, 'akkhara-mini by Ing Muyleang (Apache-2.0), re-exported with a KV cache, as the Khmerophon engine runs it.',
    { size: 13.5, fill: t.ink2 });
  const ay = 100;
  const ah = 116;
  s += box(t, { x: 32, y: ay, w: 220, h: ah, title: 'You type', lines: [{ t: 'nh tv psar', mono: true }, 'Sing Khmer, Latin letters', 'underlined until you pick'] });
  s += box(t, { x: 284, y: ay, w: 220, h: ah, title: 'Chunks', lines: ['6 words per chunk', 'finished chunks: top-5 cached', 'cache emptied on commit'] });
  s += box(t, { x: 536, y: ay, w: 220, h: ah, title: 'Tokenizer', lines: ['one id per character', '243-entry vocabulary', 'at most 159 ids, then </s>'] });
  s += box(t, { x: 788, y: ay, w: 220, h: ah, accent: true, title: 'Encoder', lines: ['6 layers · d_model 384', 'once per chunk text', { t: '[1, S, 384]', mono: true }] });
  for (const x of [252, 504, 756]) s += arrow(t, [[x, ay + ah / 2], [x + 31, ay + ah / 2]]);

  const by = 268;
  const bh = 228;
  // Decoder block with the two caches
  s += `<g class="box"><rect x="480" y="${by}" width="528" height="${bh}" rx="12" fill="${t.accentFill}" stroke="${t.accent}" stroke-width="1.5"/>`
    + text(496, by + 28, 'Decoder · 3 layers · 6 heads × 64 · int8', { size: 15, weight: 600, fill: t.ink })
    + text(496, by + 49, 'one step per Khmer letter', { size: 13, fill: t.ink2 }) + '</g>\n';
  const cy = by + 64;
  const ch = 150;
  let cells = '';
  for (let i = 0; i < 7; i++) {
    const last = i === 6;
    cells += `<rect x="${512 + i * 20}" y="${cy + 72}" width="16" height="16" rx="3" fill="${last ? t.accent : t.cellFill}"/>`;
  }
  cells += text(512 + 7 * 20 + 4, cy + 85, '+1 per step', { size: 12.5, fill: t.ink2 });
  s += box(t, { x: 496, y: cy, w: 240, h: ch, title: 'Self-attention cache', titleSize: 14, lines: ['the letters so far, per beam'], extra: cells
    + text(512, cy + 112, 'rows gathered by parent beam', { size: 13, fill: t.ink2 })
    + text(512, cy + 134, '[b, 6, n, 64] × 3 layers', { size: 12.5, fill: t.ink, mono: true }) });
  s += box(t, { x: 752, y: cy, w: 240, h: ch, title: 'Cross-attention cache', titleSize: 14,
    lines: ['the encoder side, made once', 'at step 1, reused every step', 'batch 1: never copied per beam', { t: '[1, 6, S, 64] × 3 layers', mono: true }] });
  s += arrow(t, [[872, ay + ah], [872, cy - 1]], { label: 'step 1', lx: 880, ly: ay + ah + 28, anchor: 'start' });

  s += box(t, { x: 244, y: by, w: 184, h: bh, title: 'Search', lines: ['#1: greedy', 'top-5: beam search,', '5 beams', 'scores in float32'] });
  s += arrow(t, [[480, by + 92], [429, by + 92]], { label: 'logits', lx: 454, ly: by + 84 });
  s += arrow(t, [[428, by + 150], [479, by + 150]], { label: 'letters', lx: 454, ly: by + 142 });

  const k1 = khmer('ខ្ញុំទៅផ្សារ', 600, 48, by + 92, 26, t.ink);
  const k2 = khmer('ញ៉ាំទៅផ្សារ', 400, 48, by + 156, 20, t.ink2);
  s += box(t, { x: 32, y: by, w: 180, h: bh, title: 'Suggestion bar', lines: [],
    extra: text(48, by + 56, '#1', { size: 12, fill: t.ink2 }) + k1.svg + text(48, by + 124, '#2', { size: 12, fill: t.ink2 }) + k2.svg
      + text(48, by + 196, '… up to the top-5', { size: 13, fill: t.ink2 }) });
  s += arrow(t, [[244, by + bh / 2], [213, by + bh / 2]]);

  let y = by + bh + 34;
  for (const line of [
    "Step 1 runs the decoder's no-cache branch from [PAD] and keeps the cross-attention cache for the whole input.",
    'Every later step feeds only the newest letter of each beam, with the self-attention cache of the step before.',
    'The original export has no cache: each step re-runs the whole prefix, with the encoder output repeated for every beam.',
  ]) {
    s += text(32, y, line, { size: 13, fill: t.ink2 });
    y += 21;
  }

  // Panel 2
  const p2 = 618;
  s += `<line x1="32" y1="${p2}" x2="${W - 32}" y2="${p2}" stroke="${t.grid}"/>\n`;
  s += text(32, p2 + 44, 'In the browser', { size: 22, weight: 600, fill: t.ink });
  s += text(32, p2 + 70, 'With the Khmerophon engine. The page, the engine and the model all run on your device; the site loads only its own files.', { size: 13.5, fill: t.ink2 });
  const zy = p2 + 96;
  const zh = 358;
  s += `<rect x="32" y="${zy}" width="976" height="${zh}" rx="14" fill="${t.zone}" stroke="${t.frame}"/>`
    + text(52, zy + 26, 'Your device', { size: 13, weight: 600, fill: t.ink2 }) + '\n';
  const r1 = zy + 44;
  const rh = 128;
  s += box(t, { x: 56, y: r1, w: 256, h: rh, title: 'Page (main thread)', lines: ['typing area, on-screen keyboard,', 'suggestion bar, A/B view', 'sends the Latin, shows results'] });
  s += box(t, { x: 384, y: r1, w: 272, h: rh, accent: true, title: 'Engine worker', lines: ['our engine (web/src/engine2)', 'ONNX Runtime Web: wasm, 1 thread', 'typed text in memory only'] });
  s += box(t, { x: 712, y: r1, w: 272, h: rh, title: 'Model check, every load', lines: ['size + SHA-256 of every file', 'pins built into the bundle', 'mismatch: no session, load fails'] });
  s += arrow(t, [[312, r1 + 50], [383, r1 + 50]], { label: 'Latin', lx: 348, ly: r1 + 42 });
  s += arrow(t, [[384, r1 + 92], [313, r1 + 92]], { label: '#1, top-5', lx: 348, ly: r1 + 84 });
  s += arrow(t, [[712, r1 + 64], [657, r1 + 64]], { label: 'checked', lx: 684, ly: r1 + 56 });
  const r2 = r1 + rh + 34;
  const rh2 = 124;
  s += box(t, { x: 56, y: r2, w: 256, h: rh2, title: 'Typed text stays here', lines: ['in memory only, never sent', 'engine caches emptied on', 'commit and when hidden'] });
  s += box(t, { x: 384, y: r2, w: 272, h: rh2, title: 'Service worker', lines: ["offline copy of the site's files", 'same-origin GET requests only', 'original: cached when picked'] });
  s += box(t, { x: 712, y: r2, w: 272, h: rh2, title: 'Model files (same origin)', lines: ['public site: the KV export', 'original int8: when picked', '+ tokenizer, abbreviations'] });
  s += arrow(t, [[656, r2 + 62], [711, r2 + 62]], { label: 'offline', lx: 684, ly: r2 + 54 });
  s += arrow(t, [[848, r2], [848, r1 + rh + 1]]);

  // Outside the device
  const oy = zy + zh + 30;
  s += box(t, { x: 712, y: oy, w: 272, h: 92, title: 'Site origin (GitHub Pages)', lines: ['first visit: HTML, JS, wasm, model', 'later visits: the offline copy'] });
  s += arrow(t, [[848, oy], [848, r2 + rh2 + 1]], { label: 'same origin', lx: 856, ly: oy - 10, anchor: 'start' });
  const nx = 184;
  const ny = oy + 46;
  s += `<path d="M${nx} ${r2 + rh2}V${ny - 13}" stroke="${t.arrow}" stroke-width="1.5"/>`
    + `<circle cx="${nx}" cy="${ny}" r="12" fill="${t.bg}" stroke="${t.no}" stroke-width="1.5"/>`
    + `<path d="M${nx - 5} ${ny - 5}L${nx + 5} ${ny + 5}M${nx + 5} ${ny - 5}L${nx - 5} ${ny + 5}" stroke="${t.no}" stroke-width="2" stroke-linecap="round"/>`
    + text(nx + 22, ny - 4, 'Nothing typed leaves the device:', { size: 13.5, weight: 600, fill: t.ink })
    + text(nx + 22, ny + 15, 'no analytics, no third-party requests.', { size: 13, fill: t.ink2 }) + '\n';

  s += text(32, H - 22, 'Model: akkhara-mini by Ing Muyleang (Apache-2.0), Hugging Face muyleanging/Akkhara-Mini-Khmer-ONNX @ 0670120. '
    + 'Diagram: Khmerophon.', { size: 12, fill: t.ink2 });
  return `${s}</svg>\n`;
}

// ---- build -------------------------------------------------------------------------------------------------

function build() {
  const d = data();
  const files = {};
  for (const [name, t] of Object.entries(THEMES)) {
    files[`architecture-${name}.svg`] = architecture(t);
    files[`latency-per-key-${name}.svg`] = perKeyChart(t, d);
    files[`decoder-step-${name}.svg`] = decoderChart(t, d);
  }
  return files;
}

function engineSection(file) {
  const s = readFileSync(join(REPO, file), 'utf8');
  const m = /<!-- engine-section:start -->\n([\s\S]*?)<!-- engine-section:end -->/.exec(s);
  if (!m) throw new Error(`${file}: no engine-section markers`);
  return m[1];
}

async function png(files) {
  const req = createRequire(join(REPO, 'web/package.json'));
  const where = process.env.KHMEROPHON_PLAYWRIGHT ?? 'playwright';
  let pw;
  try {
    pw = req(where);
  } catch {
    throw new Error('Playwright not found: run (cd web && npm ci --ignore-scripts), or set KHMEROPHON_PLAYWRIGHT');
  }
  const browser = await pw.chromium.launch();
  let bad = 0;
  try {
    for (const [name, svg] of Object.entries(files)) {
      const [, w, h] = /width="(\d+)" height="(\d+)"/.exec(svg).map(Number);
      const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
      await page.route('**', (r) => r.abort());
      await page.setContent(`<!doctype html><html><body style="margin:0;background:transparent">${svg}</body></html>`);
      // Every text of a box must sit inside its rectangle, and nothing may leave the image.
      const over = await page.evaluate(() => {
        const out = [];
        const svgEl = document.querySelector('svg');
        const W = svgEl.viewBox.baseVal.width;
        const box = (el) => { const b = el.getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height }; };
        for (const g of document.querySelectorAll('g.box')) {
          const r = box(g.querySelector('rect'));
          for (const el of g.querySelectorAll('text, path')) {
            const b = box(el);
            if (b.x < r.x + 4 || b.x + b.width > r.x + r.width - 4 || b.y < r.y || b.y + b.height > r.y + r.height)
              out.push(`${(el.textContent || 'path').slice(0, 40)} in box at ${r.x},${r.y}`);
          }
        }
        for (const el of document.querySelectorAll('text')) {
          const b = box(el);
          if (b.x < 0 || b.x + b.width > W - 16) out.push(`${el.textContent.slice(0, 40)} leaves the image`);
        }
        return out;
      });
      for (const o of over) console.error(`  ${name}: ${o}`);
      bad += over.length;
      const file = join(OUT, name.replace(/\.svg$/, '.png'));
      await page.screenshot({ path: file, omitBackground: true, clip: { x: 0, y: 0, width: w, height: h } });
      console.log('wrote', relative(REPO, file));
      await page.close();
    }
  } finally {
    await browser.close();
  }
  if (bad) throw new Error(`${bad} text(s) do not fit (see above)`);
}

async function main() {
  const files = build();
  if (args.has('--check')) {
    let diff = 0;
    for (const [name, svg] of Object.entries(files)) {
      const f = join(OUT, name);
      const same = existsSync(f) && readFileSync(f, 'utf8') === svg;
      console.log(`${same ? 'same    ' : 'DIFFERS '} ${relative(REPO, f)}`);
      if (!same) diff++;
    }
    const a = engineSection('README.md');
    const b = engineSection('docs/hf/khmerophon-mini-kv/README.md');
    console.log(`${a === b ? 'same    ' : 'DIFFERS '} Engine section of README.md and the card`);
    if (a !== b) diff++;
    process.exit(diff ? 1 : 0);
  }
  mkdirSync(OUT, { recursive: true });
  for (const [name, svg] of Object.entries(files)) {
    writeFileSync(join(OUT, name), svg);
    console.log('wrote', relative(REPO, join(OUT, name)));
  }
  if (args.has('--png')) await png(files);
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
