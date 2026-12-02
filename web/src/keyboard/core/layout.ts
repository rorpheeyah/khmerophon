/**
 * Keyboard layouts as data (docs/KEYBOARD.md §3). A layout file (layouts/*.json, format "khmerophon-layout/1") is
 * pages of rows of keys; each key says what it types on each layer, how wide it is, which physical key it mirrors
 * and what a long press offers. parseLayout() checks a file and fills in the defaults, so the core and every
 * renderer read one shape.
 *
 * /1 grew in K3 + K4 without breaking a file written before: `pages`, `short`, `physical`, the key kinds `layer`,
 * `layout-switch` and `panel`, and the key fields `alts` and `to` are all optional, and every older file means the
 * same as before. A reader from before K3 rejects the new kinds with a LayoutError (it fails, it never misreads).
 *
 * No DOM here: the same files are meant for a future Android app (its own code), read by its own small parser.
 */

export const LAYOUT_FORMAT = 'khmerophon-layout/1';

/**
 * char types its `out`; shift, backspace and enter are the special keys; gap is empty room in a row; layer shows
 * another layer (`to`: a symbol page, back to the letters); layout-switch asks the page for the next layout (a long
 * press: the list); panel asks the page to open a panel in place of the keys (`to`: "emoji").
 */
export type KeyKind = 'char' | 'shift' | 'backspace' | 'enter' | 'gap' | 'layer' | 'layout-switch' | 'panel';
const KINDS: readonly KeyKind[] = ['char', 'shift', 'backspace', 'enter', 'gap', 'layer', 'layout-switch', 'panel'];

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
  /** what a char key types (required for char keys, on the page's first layer at least) */
  out?: PerLayer;
  /** what the key shows; default: `out` for char keys, a glyph for the special keys */
  label?: PerLayer;
  /** the accessible name; default: the base label, or the kind ("Shift", "Backspace", "Enter") */
  name?: string;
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
  /** BCP 47 tag of what it types (km-Latn: Sing Khmer, km: Khmer script, en) */
  lang: string;
  /** the letters page: layers[0] is the base; a layer named "shift" is what Shift shows */
  layers: readonly string[];
  rows: readonly (readonly KeySpec[])[];
  /** more pages (symbols), each with its own rows and layers */
  pages?: readonly PageSpec[];
  physical?: PhysicalSpec;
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
  readonly name: string;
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
}

export class LayoutError extends Error {
  override name = 'LayoutError';
}

const DEFAULT_NAMES: Record<Exclude<KeyKind, 'char' | 'layer' | 'panel'>, string> = {
  shift: 'Shift', backspace: 'Backspace', enter: 'Enter', gap: '', 'layout-switch': 'Next keyboard',
};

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
    return { out: a, label: a, name: a };
  }
  if (!a || typeof a !== 'object' || typeof a.out !== 'string' || a.out.length === 0) throw new LayoutError(`${where}: an alternative needs "out"`);
  if (a.label !== undefined && typeof a.label !== 'string') throw new LayoutError(`${where}: bad "label"`);
  if (a.name !== undefined && typeof a.name !== 'string') throw new LayoutError(`${where}: bad "name"`);
  const label = a.label ?? a.out;
  return { out: a.out, label, name: a.name ?? label };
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
  const pageSpecs: PageSpec[] = [
    { id: 'letters', layers: checkLayers(s.layers, 'layout'), rows: s.rows as PageSpec['rows'] },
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
    const at = pi === 0 ? '' : `pages[${pi - 1}].`;
    if (!Array.isArray(ps.rows) || ps.rows.length === 0) throw new LayoutError(`${at}rows: empty`);
    let units = 0;
    const rows = ps.rows.map((row, r) => {
      if (!Array.isArray(row) || row.length === 0) throw new LayoutError(`${at}rows[${r}]: empty row`);
      let rowUnits = 0;
      const parsed = row.map((k: KeySpec, c): Key => {
        const where = `${at}rows[${r}][${c}]`;
        if (!k || typeof k.id !== 'string' || k.id.length === 0) throw new LayoutError(`${where}: "id" is missing`);
        if (keys.has(k.id)) throw new LayoutError(`${where}: id "${k.id}" is used twice`);
        const kind = k.kind ?? 'char';
        const w = `${where} (${k.id})`;
        if (!KINDS.includes(kind)) throw new LayoutError(`${w}: unknown kind "${kind}"`);
        const width = k.width ?? 1;
        if (typeof width !== 'number' || !(width > 0) || width > 10) throw new LayoutError(`${w}: width must be in (0, 10]`);
        const out = perLayer(k.out, layers, `${w}.out`);
        if (kind === 'char' && !out[layers[0]!]) throw new LayoutError(`${w}: a char key needs "out" on the page's first layer`);
        if (kind !== 'char' && k.out !== undefined) throw new LayoutError(`${w}: only char keys have "out"`);
        if (kind !== 'char' && k.alts !== undefined) throw new LayoutError(`${w}: only char keys have "alts"`);
        const label = { ...(kind === 'char' ? out : {}), ...perLayer(k.label, layers, `${w}.label`) };
        const to = perLayer(k.to, layers, `${w}.to`);
        if ((kind === 'layer' || kind === 'panel') && !to[layers[0]!]) throw new LayoutError(`${w}: a ${kind} key needs "to"`);
        if (kind !== 'layer' && kind !== 'panel' && k.to !== undefined) throw new LayoutError(`${w}: only layer and panel keys have "to"`);
        if (kind === 'layer') {
          for (const t of Object.values(to)) if (!layerPage.has(t)) throw new LayoutError(`${w}: "to" names an unknown layer "${t}"`);
          if (!label[layers[0]!]) throw new LayoutError(`${w}: a layer key needs a "label"`);
        }
        const codes = k.code === undefined ? [] : typeof k.code === 'string' ? [k.code] : [...k.code];
        if (!codes.every((x) => typeof x === 'string' && x.length > 0)) throw new LayoutError(`${w}: bad "code"`);
        const alts = altsPerLayer(k.alts, layers, `${w}.alts`);
        const name = k.name ?? (kind === 'char' || kind === 'layer' ? (label[layers[0]!] ?? out[layers[0]!]!)
          : kind === 'panel' ? to[layers[0]!]! : DEFAULT_NAMES[kind]);
        const key: Key = { id: k.id, kind, out, label, name, codes, width, repeat: k.repeat === true, alts, to, page: pi, row: r };
        keys.set(key.id, key);
        rowUnits += width;
        return key;
      });
      units = Math.max(units, rowUnits);
      return parsed;
    });
    return { id: ps.id, layers, rows, units };
  });
  const physical = s.physical === undefined ? null : parsePhysical(s.physical, 'physical');
  return {
    id: s.id!, name: s.name!, short: s.short ?? s.name!, description: s.description ?? '', lang: s.lang!,
    layers: pages.flatMap((p) => p.layers), rows: pages[0]!.rows, pages, layerPage, keys, units: pages[0]!.units, physical,
  };
}

/** A character in one of the physical map's system ranges (a system layout of this script typed it). */
export function inSystemRange(map: PhysicalMap, text: string): boolean {
  const cp = text.codePointAt(0);
  return cp !== undefined && map.system.some(([a, b]) => cp >= a && cp <= b);
}
