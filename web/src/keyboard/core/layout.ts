/**
 * Keyboard layouts as data (docs/KEYBOARD.md §3). A layout file (layouts/*.json, format "khmerophon-layout/1") is
 * pages of rows of keys; each key says what it types on each layer, how wide it is, which physical key it mirrors
 * and what a long press offers. parseLayout() checks a file and fills in the defaults, so the core and every
 * renderer read one shape.
 *
 * /1 grew in K3 + K4 without breaking a file written before: `pages`, `short`, `physical`, the key kinds `layer`,
 * `layout-switch` and `panel`, and the key fields `alts` and `to` are all optional, and every older file means the
 * same as before. K8 (full NiDA) added, the same way: the key kind `level` (the AltGr level), the key field `from`
 * (a key's text per level from the physical map), `name` per layer, and `wide` (a full grid for a wide keyboard).
 * A reader from before rejects the new kinds and fields with a LayoutError (it fails, it never misreads); a key
 * label that starts with a combining mark is now drawn on a dotted circle (◌ិ), a change of look only.
 *
 * No DOM here: the same files are meant for a future Android app (its own code), read by its own small parser.
 */

export const LAYOUT_FORMAT = 'khmerophon-layout/1';

/**
 * char types its `out`; shift, backspace and enter are the special keys; level is the AltGr level key (it shows the
 * layers `alt` and, with Shift, `alt-shift`; once / locked like Shift); gap is empty room in a row; layer shows
 * another layer (`to`: a symbol page, back to the letters); layout-switch asks the page for the next layout (a long
 * press: the list); panel asks the page to open a panel in place of the keys (`to`: "emoji").
 */
export type KeyKind = 'char' | 'shift' | 'level' | 'backspace' | 'enter' | 'gap' | 'layer' | 'layout-switch' | 'panel';
const KINDS: readonly KeyKind[] = ['char', 'shift', 'level', 'backspace', 'enter', 'gap', 'layer', 'layout-switch', 'panel'];

/** Text per layer; one string = the same on every layer. */
export type PerLayer = string | Readonly<Record<string, string>>;

/** A long-press alternative: the text it types, or that text with its own label and accessible name. */
export type AltSpec = string | { readonly out: string; readonly label?: string; readonly name?: string };

/** Long-press alternatives per layer; one list = the same on every layer. */
export type AltsSpec = readonly AltSpec[] | Readonly<Record<string, readonly AltSpec[]>>;

/** A key as written in a layout file. */
export interface KeySpec {
  id: string;
  kind?: KeyKind;
  /** what a char key types (required for char keys, on the page's first layer at least; "" = the key types nothing
   *  on that layer and shows blank, "" on every layer = a blank key, kept for the grid's shape) */
  out?: PerLayer;
  /** char keys: "physical" = `out` per layer from the layout's physical map, row `code` (its first), a layer named
   *  like a level (base, shift, alt, alt-shift) taking that level; an `out` given too overrides those layers */
  from?: 'physical';
  /** what the key shows; default: `out` for char keys (a combining mark on a dotted circle), a glyph for the special
   *  keys */
  label?: PerLayer;
  /** the accessible name, one for every layer or per layer; default: the label (a renderer may name the character
   *  instead), or the kind ("Shift", "Backspace", "Enter", "AltGr") */
  name?: PerLayer;
  /** KeyboardEvent.code of the physical key it mirrors (highlight only; the typed key is matched first) */
  code?: string | readonly string[];
  /** in key units (1 = a letter key); default 1 */
  width?: number;
  /** repeats while held (backspace) */
  repeat?: boolean;
  /** char keys: what a long press offers, in order (the first is chosen when the finger does not move) */
  alts?: AltsSpec;
  /** layer keys: the layer to show (per layer); panel keys: the panel to open ("emoji") */
  to?: PerLayer;
}

/** More keys on their own grid: a symbol page. Its layers share its rows, like the letters' base and shift. */
export interface PageSpec {
  id: string;
  layers: readonly string[];
  rows: readonly (readonly KeySpec[])[];
}

/** The levels of a physical key, in this order: plain, Shift, AltGr (Option on a Mac), Shift + AltGr. */
export type PhysicalLevel = 'base' | 'shift' | 'alt' | 'alt-shift';
const LEVELS: readonly PhysicalLevel[] = ['base', 'shift', 'alt', 'alt-shift'];

/**
 * What the real keyboard types in this layout, by KeyboardEvent.code (a US keyboard can type it), for layouts the
 * browser cannot type itself (Khmer). Latin layouts leave it out: the browser types the system's letters.
 */
export interface PhysicalSpec {
  /** the columns of `keys` */
  levels: readonly PhysicalLevel[];
  /** code -> text per level; "" or a missing column = the key types nothing on that level */
  keys: Readonly<Record<string, readonly string[]>>;
  /** code point ranges ("1780-17FF"): a key whose character is in one of them comes from a system layout of this
   *  script, and goes through as the system typed it */
  system?: readonly string[];
  /** where the table comes from (one line) */
  source?: string;
}

/** A layout file. */
export interface LayoutSpec {
  format: typeof LAYOUT_FORMAT;
  id: string;
  name: string;
  /** a short name for the layout indicator ("ខ្មែរ", "EN"); default: `name` */
  short?: string;
  description?: string;
  /** BCP 47 tag of what it types (km-Latn: romanized Khmer, km: Khmer script, en) */
  lang: string;
  /** the letters page: layers[0] is the base; a layer named "shift" is what Shift shows */
  layers: readonly string[];
  rows: readonly (readonly KeySpec[])[];
  /** more pages (symbols), each with its own rows and layers */
  pages?: readonly PageSpec[];
  physical?: PhysicalSpec;
  /** the letters page for a wide keyboard (the full grid, number row and all): the renderer's page uses it instead of
   *  `rows` when the keyboard may be `minWidth` CSS px wide or more; same layers, the same `pages` */
  wide?: WideSpec;
}

export interface WideSpec {
  minWidth: number;
  rows: readonly (readonly KeySpec[])[];
}

/** A long-press alternative after parseLayout(). */
export interface Alt {
  readonly out: string;
  readonly label: string;
  readonly name: string;
}

/** A key after parseLayout(): every field filled. */
export interface Key {
  readonly id: string;
  readonly kind: KeyKind;
  readonly out: Readonly<Record<string, string>>;
  readonly label: Readonly<Record<string, string>>;
  /** the name on the page's first layer (the file's, or the default) */
  readonly name: string;
  /** names the file gives, per layer (a layer without one: the renderer names the key by what it shows or types) */
  readonly names: Readonly<Record<string, string>>;
  readonly codes: readonly string[];
  readonly width: number;
  readonly repeat: boolean;
  /** per layer of its page; a layer without any = none */
  readonly alts: Readonly<Record<string, readonly Alt[]>>;
  /** per layer of its page (layer keys: the layer; panel keys: the panel) */
  readonly to: Readonly<Record<string, string>>;
  /** index of its page in Layout.pages, and of its row in that page */
  readonly page: number;
  readonly row: number;
}

export interface Page {
  readonly id: string;
  readonly layers: readonly string[];
  readonly rows: readonly (readonly Key[])[];
  /** the widest row, in key units */
  readonly units: number;
}

export interface PhysicalMap {
  /** code -> text per level (base, shift, alt, alt-shift); "" = nothing */
  readonly keys: ReadonlyMap<string, readonly [string, string, string, string]>;
  readonly system: readonly (readonly [number, number])[];
  readonly source: string;
}

export interface Layout {
  readonly id: string;
  readonly name: string;
  readonly short: string;
  readonly description: string;
  readonly lang: string;
  /** every layer of every page, the letters page's first (layers[0] is the base) */
  readonly layers: readonly string[];
  /** the letters page's rows (pages[0].rows) */
  readonly rows: readonly (readonly Key[])[];
  readonly pages: readonly Page[];
  /** layer -> index of its page */
  readonly layerPage: ReadonlyMap<string, number>;
  readonly keys: ReadonlyMap<string, Key>;
  /** the letters page's widest row, in key units */
  readonly units: number;
  readonly physical: PhysicalMap | null;
  /** "" = the rows every keyboard can show; "wide" = this is the `wide` variant */
  readonly variant: string;
  /** the variant for a wide keyboard (null: none, or this is it) and the width it needs (CSS px; 0 = none) */
  readonly wide: Layout | null;
  readonly minWidth: number;
}

export class LayoutError extends Error {
  override name = 'LayoutError';
}

const DEFAULT_NAMES: Record<Exclude<KeyKind, 'char' | 'layer' | 'panel'>, string> = {
  shift: 'Shift', level: 'AltGr', backspace: 'Backspace', enter: 'Enter', gap: '', 'layout-switch': 'Next keyboard',
};

/** U+25CC DOTTED CIRCLE: the base a combining mark is shown on when it stands alone (a key cap, a long-press item) */
export const DOTTED_CIRCLE = '\u25cc';
const STARTS_WITH_MARK = /^\p{M}/u;

/** How a key shows a text: a combining mark (ិ ់ ្ ា) on a dotted circle, everything else as it is. */
export function capOf(text: string): string {
  return STARTS_WITH_MARK.test(text) ? DOTTED_CIRCLE + text : text;
}

function perLayer(v: PerLayer | undefined, layers: readonly string[], where: string): Record<string, string> {
  if (v === undefined) return {};
  if (typeof v === 'string') return Object.fromEntries(layers.map((l) => [l, v]));
  if (typeof v !== 'object' || v === null) throw new LayoutError(`${where}: expected a string or a {layer: text} object`);
  const out: Record<string, string> = {};
  for (const [layer, text] of Object.entries(v)) {
    if (!layers.includes(layer)) throw new LayoutError(`${where}: unknown layer "${layer}"`);
    if (typeof text !== 'string') throw new LayoutError(`${where}.${layer}: expected a string`);
    out[layer] = text;
  }
  // a layer the key does not name takes what the page's first layer has
  const base = out[layers[0]!];
  if (base !== undefined) for (const l of layers) out[l] ??= base;
  return out;
}

function alt(a: AltSpec, where: string): Alt {
  if (typeof a === 'string') {
    if (a.length === 0) throw new LayoutError(`${where}: empty alternative`);
    return { out: a, label: capOf(a), name: a };
  }
  if (!a || typeof a !== 'object' || typeof a.out !== 'string' || a.out.length === 0) throw new LayoutError(`${where}: an alternative needs "out"`);
  if (a.label !== undefined && typeof a.label !== 'string') throw new LayoutError(`${where}: bad "label"`);
  if (a.name !== undefined && typeof a.name !== 'string') throw new LayoutError(`${where}: bad "name"`);
  return { out: a.out, label: a.label ?? capOf(a.out), name: a.name ?? a.label ?? a.out };
}

function altsPerLayer(v: AltsSpec | undefined, layers: readonly string[], where: string): Record<string, readonly Alt[]> {
  if (v === undefined) return {};
  const list = (xs: readonly AltSpec[], w: string): readonly Alt[] => {
    if (!Array.isArray(xs)) throw new LayoutError(`${w}: expected a list`);
    return xs.map((a, i) => alt(a, `${w}[${i}]`));
  };
  if (Array.isArray(v)) {
    const all = list(v, where);
    return Object.fromEntries(layers.map((l) => [l, all]));
  }
  if (typeof v !== 'object' || v === null) throw new LayoutError(`${where}: expected a list or a {layer: list} object`);
  const out: Record<string, readonly Alt[]> = {};
  for (const [layer, xs] of Object.entries(v as Record<string, readonly AltSpec[]>)) {
    if (!layers.includes(layer)) throw new LayoutError(`${where}: unknown layer "${layer}"`);
    out[layer] = list(xs, `${where}.${layer}`);
  }
  return out;
}

function checkLayers(layers: unknown, where: string): readonly string[] {
  if (!Array.isArray(layers) || layers.length === 0 || !layers.every((l) => typeof l === 'string' && l.length > 0)) {
    throw new LayoutError(`${where}: "layers" must list at least one layer name`);
  }
  if (new Set(layers).size !== layers.length) throw new LayoutError(`${where}: a layer is listed twice`);
  return layers as readonly string[];
}

const HEX_RANGE = /^([0-9A-Fa-f]{4,6})-([0-9A-Fa-f]{4,6})$/;

function parsePhysical(p: PhysicalSpec, where: string): PhysicalMap {
  if (!p || typeof p !== 'object') throw new LayoutError(`${where}: expected an object`);
  const levels = p.levels;
  if (!Array.isArray(levels) || levels.length === 0 || !levels.every((l) => LEVELS.includes(l))) {
    throw new LayoutError(`${where}.levels: a list of ${LEVELS.join(', ')}`);
  }
  if (!p.keys || typeof p.keys !== 'object') throw new LayoutError(`${where}.keys: expected an object`);
  const keys = new Map<string, readonly [string, string, string, string]>();
  for (const [code, outs] of Object.entries(p.keys)) {
    if (!Array.isArray(outs) || outs.length > levels.length || !outs.every((o) => typeof o === 'string')) {
      throw new LayoutError(`${where}.keys.${code}: a list of at most ${levels.length} strings`);
    }
    const row: [string, string, string, string] = ['', '', '', ''];
    outs.forEach((o, i) => { row[LEVELS.indexOf(levels[i]!)] = o; });
    keys.set(code, row);
  }
  const system = (p.system ?? []).map((r, i): readonly [number, number] => {
    const m = typeof r === 'string' ? HEX_RANGE.exec(r) : null;
    if (!m) throw new LayoutError(`${where}.system[${i}]: expected "XXXX-XXXX"`);
    return [parseInt(m[1]!, 16), parseInt(m[2]!, 16)];
  });
  return { keys, system, source: typeof p.source === 'string' ? p.source : '' };
}

/** Check a layout file and fill in the defaults. Throws LayoutError naming the first problem. */
export function parseLayout(spec: unknown): Layout {
  const s = spec as Partial<LayoutSpec> | null;
  if (!s || typeof s !== 'object') throw new LayoutError('layout: expected an object');
  if (s.format !== LAYOUT_FORMAT) throw new LayoutError(`layout: format must be "${LAYOUT_FORMAT}"`);
  for (const f of ['id', 'name', 'lang'] as const) {
    if (typeof s[f] !== 'string' || s[f].length === 0) throw new LayoutError(`layout: "${f}" is missing`);
  }
  if (s.short !== undefined && (typeof s.short !== 'string' || s.short.length === 0)) throw new LayoutError('layout: bad "short"');
  if (s.pages !== undefined && !Array.isArray(s.pages)) throw new LayoutError('layout: "pages" must be a list');
  const physical = s.physical === undefined ? null : parsePhysical(s.physical, 'physical');
  const main = parseVariant(s, s.rows as PageSpec['rows'], physical, '', 'rows');
  const w = s.wide;
  if (w === undefined) return { ...main, wide: null, minWidth: 0 };
  if (!w || typeof w !== 'object' || typeof w.minWidth !== 'number' || !(w.minWidth > 0)) {
    throw new LayoutError('wide: needs "minWidth" (CSS px, > 0) and "rows"');
  }
  const wide: Layout = { ...parseVariant(s, w.rows, physical, 'wide', 'wide.rows'), wide: null, minWidth: w.minWidth };
  return { ...main, wide, minWidth: w.minWidth };
}

type Variant = Omit<Layout, 'wide' | 'minWidth'>;

/** One variant of a layout: these letter rows + the file's pages. */
function parseVariant(s: Partial<LayoutSpec>, letterRows: PageSpec['rows'], physical: PhysicalMap | null, variant: string, rowsAt: string): Variant {
  const pageSpecs: PageSpec[] = [
    { id: 'letters', layers: checkLayers(s.layers, 'layout'), rows: letterRows },
    ...(s.pages ?? []).map((p, i) => {
      if (!p || typeof p.id !== 'string' || p.id.length === 0) throw new LayoutError(`pages[${i}]: "id" is missing`);
      return { id: p.id, layers: checkLayers(p.layers, `pages[${i}] (${p.id})`), rows: p.rows };
    }),
  ];
  if (new Set(pageSpecs.map((p) => p.id)).size !== pageSpecs.length) throw new LayoutError('layout: a page id is used twice');
  const layerPage = new Map<string, number>();
  pageSpecs.forEach((p, i) => {
    for (const l of p.layers) {
      if (layerPage.has(l)) throw new LayoutError(`pages: layer "${l}" is on two pages`);
      layerPage.set(l, i);
    }
  });

  const keys = new Map<string, Key>();
  const pages = pageSpecs.map((ps, pi): Page => {
    const layers = ps.layers;
    const at = pi === 0 ? rowsAt : `pages[${pi - 1}].rows`;
    if (!Array.isArray(ps.rows) || ps.rows.length === 0) throw new LayoutError(`${at}: empty`);
    let units = 0;
    const rows = ps.rows.map((row, r) => {
      if (!Array.isArray(row) || row.length === 0) throw new LayoutError(`${at}[${r}]: empty row`);
      let rowUnits = 0;
      const parsed = row.map((k: KeySpec, c): Key => {
        const where = `${at}[${r}][${c}]`;
        if (!k || typeof k.id !== 'string' || k.id.length === 0) throw new LayoutError(`${where}: "id" is missing`);
        if (keys.has(k.id)) throw new LayoutError(`${where}: id "${k.id}" is used twice`);
        const kind = k.kind ?? 'char';
        const w = `${where} (${k.id})`;
        if (!KINDS.includes(kind)) throw new LayoutError(`${w}: unknown kind "${kind}"`);
        const width = k.width ?? 1;
        if (typeof width !== 'number' || !(width > 0) || width > 10) throw new LayoutError(`${w}: width must be in (0, 10]`);
        const codes = k.code === undefined ? [] : typeof k.code === 'string' ? [k.code] : [...k.code];
        if (!codes.every((x) => typeof x === 'string' && x.length > 0)) throw new LayoutError(`${w}: bad "code"`);
        const out = { ...fromPhysical(k, kind, codes, layers, physical, w), ...perLayer(k.out, layers, `${w}.out`) };
        if (kind === 'char' && out[layers[0]!] === undefined) throw new LayoutError(`${w}: a char key needs "out" on the page's first layer`);
        if (kind !== 'char' && k.out !== undefined) throw new LayoutError(`${w}: only char keys have "out"`);
        if (kind !== 'char' && k.alts !== undefined) throw new LayoutError(`${w}: only char keys have "alts"`);
        const shown: Record<string, string> = kind === 'char' ? Object.fromEntries(Object.entries(out).map(([l, t]) => [l, capOf(t)]))
          : kind === 'level' ? Object.fromEntries(layers.map((l) => [l, DEFAULT_NAMES.level])) : {};
        const label = { ...shown, ...perLayer(k.label, layers, `${w}.label`) };
        const to = perLayer(k.to, layers, `${w}.to`);
        if ((kind === 'layer' || kind === 'panel') && !to[layers[0]!]) throw new LayoutError(`${w}: a ${kind} key needs "to"`);
        if (kind !== 'layer' && kind !== 'panel' && k.to !== undefined) throw new LayoutError(`${w}: only layer and panel keys have "to"`);
        if (kind === 'layer') {
          for (const t of Object.values(to)) if (!layerPage.has(t)) throw new LayoutError(`${w}: "to" names an unknown layer "${t}"`);
          if (!label[layers[0]!]) throw new LayoutError(`${w}: a layer key needs a "label"`);
        }
        const alts = altsPerLayer(k.alts, layers, `${w}.alts`);
        const names = perLayer(k.name, layers, `${w}.name`);
        const name = names[layers[0]!] ?? (kind === 'char' ? out[layers[0]!]! : kind === 'layer' ? label[layers[0]!]!
          : kind === 'panel' ? to[layers[0]!]! : DEFAULT_NAMES[kind]);
        const key: Key = { id: k.id, kind, out, label, name, names, codes, width, repeat: k.repeat === true, alts, to, page: pi, row: r };
        keys.set(key.id, key);
        rowUnits += width;
        return key;
      });
      units = Math.max(units, rowUnits);
      return parsed;
    });
    return { id: ps.id, layers, rows, units };
  });
  return {
    id: s.id!, name: s.name!, short: s.short ?? s.name!, description: s.description ?? '', lang: s.lang!,
    layers: pages.flatMap((p) => p.layers), rows: pages[0]!.rows, pages, layerPage, keys, units: pages[0]!.units, physical,
    variant,
  };
}

/** `from: "physical"`: the key's text per layer from the physical map (a layer named like a level takes that level). */
function fromPhysical(k: KeySpec, kind: KeyKind, codes: readonly string[], layers: readonly string[], physical: PhysicalMap | null,
  w: string): Record<string, string> {
  if (k.from === undefined) return {};
  if (k.from !== 'physical') throw new LayoutError(`${w}: "from" can only be "physical"`);
  if (kind !== 'char') throw new LayoutError(`${w}: only char keys have "from"`);
  const row = physical && codes[0] !== undefined ? physical.keys.get(codes[0]) : undefined;
  if (!row) throw new LayoutError(`${w}: "from": "physical" needs a "code" the physical map has`);
  const out: Record<string, string> = {};
  for (const l of layers) {
    const i = LEVELS.indexOf(l as PhysicalLevel);
    if (i >= 0) out[l] = row[i]!;
  }
  return out;
}

/** A character in one of the physical map's system ranges (a system layout of this script typed it). */
export function inSystemRange(map: PhysicalMap, text: string): boolean {
  const cp = text.codePointAt(0);
  return cp !== undefined && map.system.some(([a, b]) => cp >= a && cp <= b);
}
