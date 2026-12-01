/** The layouts this build ships (layouts/*.json, checked by parseLayout). Add a file and a line here. */
import { parseLayout, type Layout } from '../core';
import singQwerty from './sing-qwerty.json';

const FILES = {
  'sing-qwerty': singQwerty,
} as const;

export type LayoutId = keyof typeof FILES;

const parsed = new Map<LayoutId, Layout>();

export function getLayout(id: LayoutId): Layout {
  let l = parsed.get(id);
  if (!l) {
    l = parseLayout(FILES[id]);
    parsed.set(id, l);
  }
  return l;
}
