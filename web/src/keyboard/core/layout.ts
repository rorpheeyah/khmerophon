/**
 * Keyboard layouts as data (docs/KEYBOARD.md §3). A layout file (layouts/*.json, format "khmerophon-layout/1") is
 * rows of keys; each key says what it types on each layer, how wide it is, and which physical key it mirrors.
 * parseLayout() checks a file and fills in the defaults, so the core and every renderer read one shape.
 *
 * No DOM here: the same files are meant to be read by the Android keyboard (KeysView.kt keeps its Canvas renderer).
 */

export const LAYOUT_FORMAT = 'khmerophon-layout/1';

/** char types its `out`; shift, backspace and enter are the special keys; gap is empty room in a row. */
export type KeyKind = 'char' | 'shift' | 'backspace' | 'enter' | 'gap';
const KINDS: readonly KeyKind[] = ['char', 'shift', 'backspace', 'enter', 'gap'];

/** Text per layer; one string = the same on every layer. */
export type PerLayer = string | Readonly<Record<string, string>>;

/** A key as written in a layout file. */
export interface KeySpec {
  id: string;
  kind?: KeyKind;
  /** what a char key types (required for char keys, on the base layer at least) */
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
}

/** A layout file. */
export interface LayoutSpec {
  format: typeof LAYOUT_FORMAT;
  id: string;
  name: string;
  description?: string;
  /** BCP 47 tag of what it types (km-Latn: Sing Khmer, km: Khmer script, en) */
  lang: string;
  /** layers[0] is the base; a layer named "shift" is what Shift shows */
  layers: readonly string[];
  rows: readonly (readonly KeySpec[])[];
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
  readonly row: number;
}

export interface Layout {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly lang: string;
  readonly layers: readonly string[];
  readonly rows: readonly (readonly Key[])[];
  readonly keys: ReadonlyMap<string, Key>;
  /** the widest row, in key units */
  readonly units: number;
}

export class LayoutError extends Error {
  override name = 'LayoutError';
}

const DEFAULT_NAMES: Record<Exclude<KeyKind, 'char'>, string> = { shift: 'Shift', backspace: 'Backspace', enter: 'Enter', gap: '' };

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
  // a layer the key does not name types what the base layer types
  const base = out[layers[0]!];
  if (base !== undefined) for (const l of layers) out[l] ??= base;
  return out;
}

/** Check a layout file and fill in the defaults. Throws LayoutError naming the first problem. */
export function parseLayout(spec: unknown): Layout {
  const s = spec as Partial<LayoutSpec> | null;
  if (!s || typeof s !== 'object') throw new LayoutError('layout: expected an object');
  if (s.format !== LAYOUT_FORMAT) throw new LayoutError(`layout: format must be "${LAYOUT_FORMAT}"`);
  for (const f of ['id', 'name', 'lang'] as const) {
    if (typeof s[f] !== 'string' || s[f].length === 0) throw new LayoutError(`layout: "${f}" is missing`);
  }
  const layers = s.layers;
  if (!Array.isArray(layers) || layers.length === 0 || !layers.every((l) => typeof l === 'string' && l.length > 0)) {
    throw new LayoutError('layout: "layers" must list at least one layer name');
  }
  if (new Set(layers).size !== layers.length) throw new LayoutError('layout: a layer is listed twice');
  if (!Array.isArray(s.rows) || s.rows.length === 0) throw new LayoutError('layout: "rows" is empty');

  const keys = new Map<string, Key>();
  let units = 0;
  const rows = s.rows.map((row, r) => {
    if (!Array.isArray(row) || row.length === 0) throw new LayoutError(`rows[${r}]: empty row`);
    let rowUnits = 0;
    const parsed = row.map((k: KeySpec, c): Key => {
      const where = `rows[${r}][${c}]`;
      if (!k || typeof k.id !== 'string' || k.id.length === 0) throw new LayoutError(`${where}: "id" is missing`);
      if (keys.has(k.id)) throw new LayoutError(`${where}: id "${k.id}" is used twice`);
      const kind = k.kind ?? 'char';
      if (!KINDS.includes(kind)) throw new LayoutError(`${where} (${k.id}): unknown kind "${kind}"`);
      const width = k.width ?? 1;
      if (typeof width !== 'number' || !(width > 0) || width > 10) throw new LayoutError(`${where} (${k.id}): width must be in (0, 10]`);
      const out = perLayer(k.out, layers, `${where} (${k.id}).out`);
      if (kind === 'char' && !out[layers[0]!]) throw new LayoutError(`${where} (${k.id}): a char key needs "out" on the base layer`);
      if (kind !== 'char' && k.out !== undefined) throw new LayoutError(`${where} (${k.id}): only char keys have "out"`);
      const label = { ...(kind === 'char' ? out : {}), ...perLayer(k.label, layers, `${where} (${k.id}).label`) };
      const codes = k.code === undefined ? [] : typeof k.code === 'string' ? [k.code] : [...k.code];
      if (!codes.every((x) => typeof x === 'string' && x.length > 0)) throw new LayoutError(`${where} (${k.id}): bad "code"`);
      const name = k.name ?? (kind === 'char' ? (label[layers[0]!] ?? out[layers[0]!]!) : DEFAULT_NAMES[kind]);
      const key: Key = { id: k.id, kind, out, label, name, codes, width, repeat: k.repeat === true, row: r };
      keys.set(key.id, key);
      rowUnits += width;
      return key;
    });
    units = Math.max(units, rowUnits);
    return parsed;
  });
  return { id: s.id!, name: s.name!, description: s.description ?? '', lang: s.lang!, layers: [...layers], rows, keys, units };
}
