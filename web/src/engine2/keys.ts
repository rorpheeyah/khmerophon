/**
 * Khmerophon engine v2: the Sing-mode key rules as a procedure over a whole text (docs/ENGINE.md §2.12, I-1 to I-7),
 * used by the eval (one row typed the way tools/model/eval.py defines it). The page applies the same rules key by
 * key in its own code (ui/sing-composer.ts, ui/typing.ts).
 *
 * Our own code, written from the spec.
 */
import type { Engine } from './engine';
import { isBlank } from './text';

/** I-1: the five ASCII marks that commit the buffer. Any other mark is a letter for the model. */
export const PUNCT: ReadonlySet<string> = new Set([',', '.', '?', '"', '!']);

/** A piece of a typed text: what goes to the model, or what goes in as typed. */
export type Segment = readonly ['model' | 'text', string];

/**
 * I-2 to I-6: a whole text cut into model pieces (exactly as typed) and literal pieces, in order, literals merged.
 * A mark commits the buffer then goes in as typed; a space with an empty buffer is literal (tab and newline go
 * into the buffer); a blank but non-empty buffer commits nothing.
 */
export function segments(text: string): Segment[] {
  // pass 1, the keys as events: a buffer handed to the model (maybe blank), or a character that goes in as typed
  const events: { toModel: boolean; s: string }[] = [];
  let typing = '';
  for (const ch of text) {
    const mark = PUNCT.has(ch);
    if (!mark && !(ch === ' ' && typing === '')) { typing += ch; continue; }
    if (mark) { // I-2: the mark commits what was typed before it
      events.push({ toModel: true, s: typing });
      typing = '';
    }
    events.push({ toModel: false, s: ch });
  }
  events.push({ toModel: true, s: typing });
  // pass 2: a blank buffer gives nothing (I-5); characters in a row become one literal piece (I-6)
  const pieces: ['model' | 'text', string][] = [];
  for (const e of events) {
    const prev = pieces.at(-1);
    if (e.toModel) {
      if (!isBlank(e.s)) pieces.push(['model', e.s]);
    } else if (prev?.[0] === 'text') prev[1] += e.s;
    else pieces.push(['text', e.s]);
  }
  return pieces;
}

/** One piece of a typed row with what the engine gave for it (the eval.json shape). */
export type SegmentResult =
  | { kind: 'model'; sing: string; quick: string; top1: string; candidates: string[] }
  | { kind: 'text'; text: string };

export interface TypedRow {
  /** every piece's #1 as the user would see it without pausing */
  quick: string;
  /** every piece's committed #1 after a pause (its top-k #1, or quick if there is none) */
  top1: string;
  /** the row's top-k: the candidates of the last model piece, the rest of the row around them */
  candidates: string[];
  segments: SegmentResult[];
}

/**
 * I-7: type one row on ONE engine (its cache shared by the pieces): first every piece's quick ("never paused"), then
 * every piece's candidates ("paused before each commit"). Pieces are appended, not joined (J-2).
 */
export async function typeRow(engine: Engine, text: string): Promise<TypedRow> {
  const segs = segments(text);
  const quicks: string[] = [];
  for (const [kind, s] of segs) if (kind === 'model') quicks.push(await engine.quick(s));
  const lists: string[][] = [];
  for (const [kind, s] of segs) if (kind === 'model') lists.push(await engine.candidates(s));
  const tops = lists.map((l, i) => l[0] ?? quicks[i]!);
  const assemble = (pick: (m: number) => string): string => {
    let out = '';
    let m = 0;
    for (const [kind, s] of segs) out += kind === 'model' ? pick(m++) : s;
    return out;
  };
  const quick = assemble((m) => quicks[m]!);
  const top1 = assemble((m) => tops[m]!);
  const last = lists.length - 1;
  const candidates = last < 0 || lists[last]!.length === 0 ? [top1]
    : lists[last]!.map((c) => assemble((m) => (m === last ? c : tops[m]!)));
  let m = 0;
  const results: SegmentResult[] = segs.map(([kind, s]) => {
    if (kind === 'text') return { kind, text: s };
    const i = m++;
    return { kind, sing: s, quick: quicks[i]!, top1: tops[i]!, candidates: lists[i]! };
  });
  return { quick, top1, candidates, segments: results };
}
