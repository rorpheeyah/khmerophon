#!/usr/bin/env node
/**
 * Make the emoji panel's data (src/keyboard/media/emoji-data.json) from Unicode's emoji-test.txt, at a pinned
 * version, checked by its SHA-256. Run by hand when the pin changes; the output is committed and lazy-loaded by the
 * page (its own file, no request elsewhere at runtime).
 *
 *   node scripts/gen-emoji.mjs                       # download the pinned file from unicode.org, check, write
 *   node scripts/gen-emoji.mjs --input emoji-test.txt   # a copy you already have (checked the same way)
 *
 * Kept: the fully-qualified emoji of every group but "Component", in the file's (CLDR) order, with their names.
 * Left out: skin-tone variants (the panel has no tone picker yet), minimally- and unqualified forms.
 *
 * Licence: Unicode License v3 (web/src/keyboard/media/LICENSE-Unicode.txt; docs/ATTRIBUTION.md).
 * To move to a newer version: change VERSION, URL and SHA256 together (the hash of the new file, checked by hand),
 * rerun, look at the panel on the devices the owner uses (a system font without the new emoji draws empty boxes).
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const VERSION = '15.1';
const URL = `https://unicode.org/Public/emoji/${VERSION}/emoji-test.txt`;
const SHA256 = 'd876ee249aa28eaa76cfa6dfaa702847a8d13b062aa488d465d0395ee8137ed9';

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(web, 'src/keyboard/media/emoji-data.json');
const { values: args } = parseArgs({ options: { input: { type: 'string' } } });

/** The panel's tab for each group: an emoji of the group (drawn by the system font) and a short name. */
const GROUPS = {
  'Smileys & Emotion': { id: 'smileys', icon: '😀', short: 'Smileys' },
  'People & Body': { id: 'people', icon: '👋', short: 'People' },
  'Animals & Nature': { id: 'nature', icon: '🐻', short: 'Animals & nature' },
  'Food & Drink': { id: 'food', icon: '🍔', short: 'Food & drink' },
  'Travel & Places': { id: 'travel', icon: '🚗', short: 'Travel & places' },
  Activities: { id: 'activities', icon: '⚽', short: 'Activities' },
  Objects: { id: 'objects', icon: '💡', short: 'Objects' },
  Symbols: { id: 'symbols', icon: '🔣', short: 'Symbols' },
  Flags: { id: 'flags', icon: '🏁', short: 'Flags' },
};
const SKIN_TONE = /\b1F3F[B-F]\b/;

async function source() {
  if (args.input) return readFileSync(args.input);
  console.error(`[emoji] downloading ${URL}`);
  const r = await fetch(URL);
  if (!r.ok) throw new Error(`${URL}: HTTP ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

const bytes = await source();
const sha = createHash('sha256').update(bytes).digest('hex');
if (sha !== SHA256) throw new Error(`emoji-test.txt SHA-256 is ${sha}, the pin is ${SHA256} (version ${VERSION})`);
const text = bytes.toString('utf8');
if (!new RegExp(`^# Version: ${VERSION.replace('.', '\\.')}$`, 'm').test(text)) throw new Error(`not version ${VERSION}`);
const copyright = /^# (© \d{4} Unicode®, Inc\.)$/m.exec(text)?.[1];
if (!copyright) throw new Error('no copyright line');

const groups = [];
let group = null;
for (const line of text.split('\n')) {
  const g = /^# group: (.+)$/.exec(line);
  if (g) {
    const meta = GROUPS[g[1].trim()];
    group = meta ? { id: meta.id, name: meta.short, icon: meta.icon, emoji: [], names: [] } : null;
    if (group) groups.push(group);
    continue;
  }
  if (!group || line.startsWith('#') || !line.trim()) continue;
  const m = /^([0-9A-F ]+?)\s*;\s*([a-z-]+)\s*#\s*(\S+)\s+E\d+\.\d+\s+(.+)$/.exec(line);
  if (!m) throw new Error(`cannot read: ${line}`);
  const [, cps, status, , name] = m;
  if (status !== 'fully-qualified' || SKIN_TONE.test(cps)) continue;
  group.emoji.push(String.fromCodePoint(...cps.split(' ').map((h) => parseInt(h, 16))));
  group.names.push(name.trim());
}
if (groups.length !== Object.keys(GROUPS).length) throw new Error(`found ${groups.length} groups`);

const data = {
  format: 'khmerophon-emoji/1',
  unicode: VERSION,
  source: URL,
  sha256: SHA256,
  license: 'Unicode-3.0 (UNICODE LICENSE V3; text in web/src/keyboard/media/LICENSE-Unicode.txt, https://www.unicode.org/license.txt)',
  copyright,
  note: 'Made by web/scripts/gen-emoji.mjs: fully-qualified emoji, skin-tone variants and the Component group left out, CLDR order',
  groups,
};
// one group per line: diffs stay readable, the file stays small
const body = Object.entries(data).filter(([k]) => k !== 'groups').map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`);
body.push(`  "groups": [\n${groups.map((g) => `    ${JSON.stringify(g)}`).join(',\n')}\n  ]`);
writeFileSync(OUT, `{\n${body.join(',\n')}\n}\n`);
const count = groups.reduce((n, g) => n + g.emoji.length, 0);
console.error(`[emoji] ${count} emoji in ${groups.length} groups -> ${OUT} (${(readFileSync(OUT).length / 1024).toFixed(1)} KB)`);
