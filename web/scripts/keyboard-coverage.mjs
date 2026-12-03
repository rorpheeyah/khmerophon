#!/usr/bin/env node
/**
 * Coverage of the ខ្មែរ (Khmer NiDA) keyboard (docs/KEYBOARD.md §3.2): every assigned code point of the Khmer script
 * can be typed from it, on screen (phone rows and the wide grid) and from the physical keys. No browser: the layout file
 * through parseLayout() and the real KeyboardCore (Vite's module loader), a fake clock.
 *
 *   node web/scripts/keyboard-coverage.mjs                       # check web/src/keyboard/layouts/khmer-nida.json
 *   node web/scripts/keyboard-coverage.mjs --layout <file.json>  # another file (an older version: the "before" column)
 *   … --report-only                                              # print the table, exit 0 even when something is missing
 *
 * Wanted: U+1780–U+17DD, U+17E0–U+17E9, U+17F0–U+17F9 and U+19E0–U+19FF, every code point Unicode assigned there,
 * except the ones in LEFT_OUT (each with its reason; the lunar date symbols U+19E0–U+19FF all of them, owner
 * 2026-12-03). On screen = a tap on any key of any page, on every layer the keys reach (Shift, the level key, both,
 * the page keys), or an item of its long press. Physical = the physical map at every level. Also checked: no
 * invisible character (ZWSP, ZWNJ, ZWJ, NBSP: owner 2026-12-03, their keys blank) on screen or on the keys; every
 * row of a page the same width; every char key on every layer has an accessible name that is not its picture (◌ិ is
 * announced "vowel sign i").
 * Exit 1 when a wanted code point is missing anywhere, a LEFT_OUT one turns up (the list must stay true), or a check
 * fails. Writes out/keyboard-coverage.json.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createServer } from 'vite';

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { values: args } = parseArgs({
  options: {
    layout: { type: 'string', default: join(web, 'src/keyboard/layouts/khmer-nida.json') },
    out: { type: 'string', default: join(web, 'out/keyboard-coverage.json') },
    'report-only': { type: 'boolean', default: false },
  },
});

const RANGES = [[0x1780, 0x17dd], [0x17e0, 0x17e9], [0x17f0, 0x17f9], [0x19e0, 0x19ff]];
/** Left out on purpose, with the reason (docs/KEYBOARD.md §3.2 coverage table). */
const LEFT_OUT = {
  0x17a3: 'ឣ independent vowel qaq: deprecated by Unicode (write អ U+17A2)',
  0x17a4: 'ឤ independent vowel qaa: deprecated by Unicode (write អា U+17A2 U+17B6)',
  0x17b4: 'vowel inherent aq: invisible, for phonetic transcription only; Unicode discourages it in text',
  0x17b5: 'vowel inherent aa: invisible, as U+17B4',
  0x17d3: '៓ sign bathamasat: Unicode discourages it; lunar dates are written with the Khmer Symbols ᧠–᧿ (left out too)',
  0x17d8: '៘ sign beyyal: Unicode discourages it; the spelling ។ល។ is on the long press of ។ instead',
  // the lunar date symbols: rarely or never used (owner, 2026-12-03); no page, no NiDA fourth level for them
  ...Object.fromEntries(Array.from({ length: 32 }, (_, i) => [0x19e0 + i,
    `${String.fromCodePoint(0x19e0 + i)} lunar date symbol: rarely or never used (owner 2026-12-03)`])),
};
/** In, although Unicode discourages it: where and why. */
const KEPT = {
  0x17a8: 'ឨ independent vowel quk: an obsolete ligature of ឧក, kept where NiDA has it (AltGr + T), for old texts',
};
/** Never typed by this keyboard (owner, 2026-12-03): their keys are blank. */
const INVISIBLE = { 0x200b: 'ZWSP', 0x200c: 'ZWNJ', 0x200d: 'ZWJ', 0xa0: 'NBSP' };

const hex = (cp) => `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;
const assigned = (cp) => !/\p{Cn}/u.test(String.fromCodePoint(cp));
const wanted = RANGES.flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i)).filter(assigned);

const fakeClock = () => ({ now: () => 0, set: () => 0, clear: () => {} });

/**
 * Every layer state the on-screen keys reach, as the taps that reach it: from the letters page, the Shift, level and
 * page keys of the page shown, breadth first.
 */
function states(core, Core, layout) {
  const seen = new Map();
  const queue = [[]];
  const key = (s) => `${s.layer}|${s.shift}|${s.level}`;
  while (queue.length) {
    const taps = queue.shift();
    const c = new Core(layout, { clock: fakeClock() });
    for (const t of taps) c.tap(t);
    const k = key(c.state);
    if (seen.has(k)) continue;
    seen.set(k, taps);
    const page = layout.pages[layout.layerPage.get(c.state.layer)];
    for (const row of page.rows) for (const kk of row) if (['shift', 'level', 'layer'].includes(kk.kind)) queue.push([...taps, kk.id]);
  }
  return seen;
}

/** On screen: code point -> the first way found to type it. */
function onScreen(Core, layout) {
  const found = new Map();
  const add = (text, how) => { for (const ch of text) { const cp = ch.codePointAt(0); if (!found.has(cp)) found.set(cp, how); } };
  for (const [state, taps] of states(null, Core, layout)) {
    const probe = new Core(layout, { clock: fakeClock() });
    for (const t of taps) probe.tap(t);
    const page = layout.pages[layout.layerPage.get(probe.state.layer)];
    const where = `${page.id}/${probe.state.layer}${probe.state.shift !== 'off' ? '+shift' : ''}${probe.state.level !== 'off' ? '+level' : ''}`;
    for (const row of page.rows) {
      for (const k of row) {
        if (k.kind !== 'char') continue;
        const texts = [];
        const c = new Core(layout, { clock: fakeClock(), onAction: (a) => { if (a.type === 'text') texts.push(a.text); } });
        for (const t of taps) c.tap(t);
        c.tap(k.id);
        for (const t of texts) add(t, `${where}: ${k.id}`);
        for (const item of probe.altsOf(k.id)) if (item.text) add(item.text, `${where}: long press ${k.id}`);
      }
    }
    void state;
  }
  return found;
}

/** Physical keys: code point -> code + level. */
function physical(Core, layout) {
  const found = new Map();
  const core = new Core(layout, { clock: fakeClock() });
  const levels = [['', false, false], ['Shift+', true, false], ['AltGr+', false, true], ['Shift+AltGr+', true, true]];
  for (const code of layout.physical?.keys.keys() ?? []) {
    for (const [name, shiftKey, altGraph] of levels) {
      const t = core.physicalText({ code, key: '', shiftKey, altGraph, ctrlKey: altGraph, altKey: altGraph });
      if (t) for (const ch of t) { const cp = ch.codePointAt(0); if (!found.has(cp)) found.set(cp, `${name}${code}`); }
    }
  }
  return found;
}

/** Rows of a page the same width; every char key named on every layer, not by its picture. */
function shapeChecks(layout, textName) {
  const problems = [];
  for (const page of layout.pages) {
    const widths = page.rows.map((r) => r.reduce((n, k) => n + k.width, 0));
    if (widths.some((w) => Math.abs(w - widths[0]) > 1e-9)) problems.push(`${layout.variant || 'phone'} ${page.id}: rows ${widths.join(' / ')} units`);
    for (const row of page.rows) {
      for (const k of row) {
        if (k.kind !== 'char') continue;
        for (const l of page.layers) {
          const out = k.out[l] ?? k.out[page.layers[0]];
          if (out === '') continue; // a blank key: "blank"
          const name = k.names[l] ?? textName(out) ?? (k.label[l] ?? k.label[page.layers[0]]);
          if (!name || name.startsWith('◌')) problems.push(`${layout.variant || 'phone'} ${k.id} on ${l}: no name ("${name}")`);
        }
      }
    }
  }
  return problems;
}

async function main() {
  const server = await createServer({ root: web, logLevel: 'error', server: { middlewareMode: true, hmr: false }, appType: 'custom' });
  let report;
  try {
    const core = await server.ssrLoadModule('/src/keyboard/core/index.ts');
    const names = await server.ssrLoadModule('/src/keyboard/charnames.ts');
    const spec = JSON.parse(readFileSync(resolve(args.layout), 'utf8'));
    const layout = core.parseLayout(spec);
    const variants = [['phone rows', layout], ...(layout.wide ? [['wide grid', layout.wide]] : [])];
    const surfaces = variants.map(([name, l]) => ({ name, found: onScreen(core.KeyboardCore, l) }));
    surfaces.push({ name: 'physical keys', found: physical(core.KeyboardCore, layout) });
    const problems = [];
    const rows = surfaces.map((s) => {
      const missing = wanted.filter((cp) => !s.found.has(cp) && !(cp in LEFT_OUT));
      const leaked = Object.keys(LEFT_OUT).map(Number).filter((cp) => s.found.has(cp));
      const invisible = Object.keys(INVISIBLE).map(Number).filter((cp) => s.found.has(cp)).map((cp) => `${INVISIBLE[cp]} (${s.found.get(cp)})`);
      if (missing.length) problems.push(`${s.name}: missing ${missing.map((cp) => `${String.fromCodePoint(cp)} ${hex(cp)}`).join(', ')}`);
      if (leaked.length) problems.push(`${s.name}: ${leaked.map(hex).join(', ')} is reachable but listed as left out`);
      if (invisible.length) problems.push(`${s.name}: types ${invisible.join(', ')}`);
      return { surface: s.name, reachable: wanted.filter((cp) => s.found.has(cp)).length, missing: missing.map(hex), invisible: invisible.length ? invisible.join(', ') : 'none' };
    });
    for (const [, l] of variants) problems.push(...shapeChecks(l, names.textName));
    const allWays = Object.fromEntries(wanted.map((cp) => [hex(cp), Object.fromEntries(surfaces.map((s) => [s.name, s.found.get(cp) ?? null]))]));
    report = {
      layout: resolve(args.layout), wanted: wanted.length, leftOut: Object.fromEntries(Object.entries(LEFT_OUT).map(([cp, r]) => [hex(Number(cp)), r])),
      kept: Object.fromEntries(Object.entries(KEPT).map(([cp, r]) => [hex(Number(cp)), r])), surfaces: rows, problems, ways: allWays,
    };
  } finally {
    await server.close();
  }
  mkdirSync(dirname(resolve(args.out)), { recursive: true });
  writeFileSync(resolve(args.out), `${JSON.stringify(report, null, 1)}\n`);
  const target = report.wanted - Object.keys(report.leftOut).length;
  console.log(`## ខ្មែរ keyboard coverage (${args.layout.replace(`${web}/`, 'web/')})\n`);
  console.log(`${report.wanted} assigned code points in U+1780–17DD, 17E0–17E9, 17F0–17F9, 19E0–19FF; ${Object.keys(report.leftOut).length} left out on purpose; target ${target}.\n`);
  console.log('| Surface | Reachable | Missing | Invisible typed |\n|---|---|---|---|');
  for (const r of report.surfaces) console.log(`| ${r.surface} | ${r.reachable} / ${target} | ${r.missing.length ? r.missing.join(' ') : 'none'} | ${r.invisible} |`);
  if (report.problems.length) console.log(`\nProblems:\n${report.problems.map((p) => `- ${p}`).join('\n')}`);
  else console.log('\nPASS');
  if (report.problems.length && !args['report-only']) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 2;
});
