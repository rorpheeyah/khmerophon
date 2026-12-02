/**
 * The layouts this build ships (layouts/*.json, checked by parseLayout), in the order the layout key cycles through
 * them. Add a file and a line here. They are bundled (no request) and small; only the one in use is parsed.
 */
import { parseLayout, type Layout } from '../core';
import englishQwerty from './english-qwerty.json';
import khmerNida from './khmer-nida.json';
import singQwerty from './sing-qwerty.json';

const FILES = {
  'sing-qwerty': singQwerty,
  'khmer-nida': khmerNida,
  'english-qwerty': englishQwerty,
} as const;

export type LayoutId = keyof typeof FILES;

/** Every layout, in switch order. */
export const LAYOUT_IDS = Object.keys(FILES) as LayoutId[];

export function isLayoutId(id: unknown): id is LayoutId {
  return typeof id === 'string' && Object.hasOwn(FILES, id);
}

const parsed = new Map<LayoutId, Layout>();

export function getLayout(id: LayoutId): Layout {
  let l = parsed.get(id);
  if (!l) {
    l = parseLayout(FILES[id]);
    parsed.set(id, l);
  }
  return l;
}

/** The layout after `id` in switch order. */
export function nextLayout(id: LayoutId): LayoutId {
  return LAYOUT_IDS[(LAYOUT_IDS.indexOf(id) + 1) % LAYOUT_IDS.length]!;
}

/** id and name of every layout (the layout key's long-press list), without parsing the files. */
export function layoutNames(): { id: LayoutId; name: string; short: string }[] {
  return LAYOUT_IDS.map((id) => ({ id, name: FILES[id].name, short: FILES[id].short }));
}
