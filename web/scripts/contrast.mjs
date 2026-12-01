#!/usr/bin/env node
/**
 * Contrast of every accent preset (src/styles/appearance.css) on the page colours (src/style.css), light and dark.
 * Prints the markdown table that docs/DESIGN.md §2 carries; exits 1 if a preset misses a target.
 *
 *   node scripts/contrast.mjs
 *
 * Targets (WCAG 2.2 AA): accent text and links 4.5:1 on every surface it sits on (bg, surface, raised, the accent tint
 * over bg / surface / raised, hover over bg, selected over surface / raised); the same colour as a focus ring or mark
 * then clears 3:1 too; on-accent text 4.5:1 on the accent fill. e2e.mjs measures the same pairs in the browser.
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = resolve(dirname(fileURLToPath(import.meta.url)), '../src');
const style = readFileSync(resolve(src, 'style.css'), 'utf8');
const appearance = readFileSync(resolve(src, 'styles/appearance.css'), 'utf8');

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const rgba = (s) => { const p = s.split(',').map(Number); return [p[0] / 255, p[1] / 255, p[2] / 255, p[3]]; };
const color = (s) => (s.startsWith('#') ? [...hex(s), 1] : rgba(s.replace(/^rgba\(|\)$/g, '')));
/** `--name: light-dark(<light>, <dark>)` from style.css */
function pair(name) {
  const m = style.match(new RegExp(`${name}: light-dark\\((#[0-9a-f]{6}|rgba\\([^)]*\\)), (#[0-9a-f]{6}|rgba\\([^)]*\\))\\)`));
  if (!m) throw new Error(`style.css: ${name} is not light-dark(<colour>, <colour>)`);
  return { light: color(m[1]), dark: color(m[2]) };
}
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const over = (fg, alpha, bg) => [0, 1, 2].map((i) => fg[i] * alpha + bg[i] * (1 - alpha));

const page = Object.fromEntries(['--color-bg', '--color-surface', '--color-surface-raised', '--color-hover', '--color-selected']
  .map((n) => [n, pair(n)]));
// the tints' strength, from style.css (color-mix(in srgb, var(--accent-light) 12%, transparent))
const tintPct = style.match(/--tint-accent: light-dark\(color-mix\(in srgb, var\(--accent-light\) (\d+)%, transparent\), color-mix\(in srgb, var\(--accent-dark\) (\d+)%/);
if (!tintPct) throw new Error('style.css: --tint-accent is not a color-mix of the accent primitives');
const tint = { light: Number(tintPct[1]) / 100, dark: Number(tintPct[2]) / 100 };

// presets: `:root, [data-accent="blue"] { --accent-light: #..; --accent-dark: #..; --on-accent-light: ..; }` etc.
const presets = [...appearance.matchAll(/\[data-accent="([a-z]+)"\]\s*\{([^}]*)\}/g)].map(([, id, body]) => {
  const v = (k) => body.match(new RegExp(`--${k}: (#[0-9a-f]{6})`))?.[1];
  return { id, light: v('accent-light'), dark: v('accent-dark'), onLight: v('on-accent-light'), onDark: v('on-accent-dark') };
});
const base = presets.find((p) => p.id === 'blue');
if (!base?.onLight || !base.onDark) throw new Error('appearance.css: the blue preset must set the on-accent defaults');

const TEXT = 4.5;
let failed = 0;
const rows = presets.map((p) => {
  const cells = [`${p.id[0].toUpperCase()}${p.id.slice(1)}${p === base ? ' (default)' : ''}`];
  for (const t of ['light', 'dark']) {
    const acc = hex(p[t]);
    const on = hex(p[t === 'light' ? 'onLight' : 'onDark'] ?? base[t === 'light' ? 'onLight' : 'onDark']);
    const g = (n) => page[n][t];
    const ink = (n) => over(g(n), g(n)[3], g('--color-bg'));
    const grounds = {
      bg: g('--color-bg'), surface: g('--color-surface'), raised: g('--color-surface-raised'),
      'tint on bg': over(acc, tint[t], g('--color-bg')), 'tint on surface': over(acc, tint[t], g('--color-surface')),
      'tint on raised': over(acc, tint[t], g('--color-surface-raised')),
      'hover on bg': ink('--color-hover'),
      'selected on surface': over(g('--color-selected'), g('--color-selected')[3], g('--color-surface')),
      'selected on raised': over(g('--color-selected'), g('--color-selected')[3], g('--color-surface-raised')),
    };
    const [where, min] = Object.entries(grounds).map(([k, v]) => [k, ratio(acc, v)]).sort((a, b) => a[1] - b[1])[0];
    const onRatio = ratio(on, acc);
    if (min < TEXT || onRatio < TEXT) failed++;
    cells.push(`\`${p[t]}\``, `${min.toFixed(2)} (${where})`, onRatio.toFixed(2));
  }
  return `| ${cells.join(' | ')} |`;
});
console.log([
  '| Preset | Light | Text, lowest | On-accent | Dark | Text, lowest | On-accent |',
  '|---|---|---|---|---|---|---|',
  ...rows,
].join('\n'));
console.log(failed ? `\n${failed} preset/theme pair(s) under ${TEXT}:1` : `\nAll presets pass: text >= ${TEXT}:1 on every surface, on-accent >= ${TEXT}:1, so rings and marks >= 3:1.`);
process.exit(failed ? 1 : 0);
