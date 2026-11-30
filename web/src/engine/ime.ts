/**
 * Sing-mode commit rules of android/.../AkkharaIME.kt, applied to a whole input string
 * (mirror of tools/model/ime_sim.py, which eval.py uses).
 *
 *   onText(s):   if s in PUNCT -> commitBest(), then the mark is committed as typed (ASCII);
 *                otherwise s goes into the Latin buffer
 *   onSpace():   empty buffer -> a literal " " is committed; otherwise the space goes into the buffer
 *   commitBest() (buffer not empty): candidates[0] if the top-5 for this exact buffer is ready,
 *                otherwise quick(buffer); then the buffer is cleared. Committed pieces are simply
 *                appended (no join()).
 */
import { isBlank } from './kt';
import type { LiveEngine } from './live';

/** AkkharaIME.PUNCT */
export const PUNCT: ReadonlySet<string> = new Set([',', '.', '?', '"', '!']);

export type Segment = ['model' | 'text', string];

/**
 * Cut the typed text into ("model", buffer) and ("text", literal) pieces, in order. Consecutive literals
 * are merged. A buffer is passed to the engine exactly as typed (it can end with a space). A blank but
 * non-empty buffer commits "" in the app, so it yields no piece.
 */
export function segments(text: string): Segment[] {
  const out: Segment[] = [];
  let buf = '';
  const literal = (s: string): void => {
    const lastSeg = out[out.length - 1];
    if (lastSeg !== undefined && lastSeg[0] === 'text') lastSeg[1] += s;
    else out.push(['text', s]);
  };
  const commit = (): void => {
    if (buf.length > 0 && !isBlank(buf)) out.push(['model', buf]);
    buf = '';
  };
  for (const ch of text) {
    if (PUNCT.has(ch)) { commit(); literal(ch); }
    else if (ch === ' ' && buf.length === 0) literal(' ');
    else buf += ch;
  }
  commit();
  return out;
}

export type SegmentResult =
  | { kind: 'text'; text: string }
  | { kind: 'model'; sing: string; quick: string; top1: string; candidates: string[] };

export interface TypedRow {
  quick: string;
  top1: string;
  candidates: string[];
  segments: SegmentResult[];
}

/**
 * Type `text` on one LiveEngine (cache shared across its pieces) and commit like the app.
 *
 * quick:      every commit takes quick(buffer)  (the user never paused: top-5 never ran)
 * top1:       every commit takes candidates(buffer)[0]  (the user paused before each commit)
 * candidates: each candidate of the LAST model piece put back into the full output
 *
 * The greedy pass runs first: quick() returns a cached beam #1 when the last chunk's top-5 is known.
 */
export async function typeRow(engine: LiveEngine, text: string): Promise<TypedRow> {
  const segs = segments(text);
  const quickParts: string[] = [];
  for (const [kind, s] of segs) quickParts.push(kind === 'model' ? await engine.quick(s) : s);

  const topParts: string[] = [];
  const segInfo: SegmentResult[] = [];
  let lastModel: number | null = null;
  let lastCands: string[] = [];
  for (let i = 0; i < segs.length; i++) {
    const [kind, s] = segs[i]!;
    if (kind === 'text') {
      topParts.push(s);
      segInfo.push({ kind: 'text', text: s });
      continue;
    }
    const cands = await engine.candidates(s);
    const best = cands.length > 0 ? cands[0]! : await engine.quick(s); // commitBest(): no top-5 -> quick()
    topParts.push(best);
    segInfo.push({ kind: 'model', sing: s, quick: quickParts[i]!, top1: best, candidates: cands });
    lastModel = i;
    lastCands = cands.length > 0 ? cands : [best];
  }

  const top1 = topParts.join('');
  let candidates: string[];
  if (lastModel === null) candidates = [top1]; // only marks / spaces: the text goes in as typed
  else {
    const head = topParts.slice(0, lastModel).join('');
    const tail = topParts.slice(lastModel + 1).join('');
    candidates = lastCands.map((c) => head + c + tail);
  }
  return { quick: quickParts.join(''), top1, candidates, segments: segInfo };
}
