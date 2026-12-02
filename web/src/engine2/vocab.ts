/**
 * Khmerophon engine v2: the character vocabulary of tokenizer.json (docs/ENGINE.md §2.3, T-1 to T-7) and the
 * abbreviation table of abbreviations.tsv (§2.10, A-1, A-9).
 *
 * Our own code, written from the spec. The vocabulary and the abbreviation list are part of akkhara-mini by
 * Ing Muyleang (Apache-2.0).
 */
import { isBlank, lines, lower, trimSpace } from './text';

/** Decoder start (T5 uses the padding id). */
export const PAD = 0;
/** End of sequence. */
export const EOS = 1;
/** A character the vocabulary does not have. */
export const UNK = 2;
/** Input ids per model call, the final EOS included (T-4). */
export const MAX_IN = 160;
/** Decoder steps per search (G-3, B-6). */
export const MAX_OUT = 160;

export class Vocab {
  /** id -> character; undefined for ids without an entry */
  private readonly chars: (string | undefined)[];

  private constructor(private readonly ids: ReadonlyMap<string, number>) {
    let top = -1;
    for (const id of ids.values()) if (id > top) top = id;
    this.chars = new Array<string | undefined>(top + 1);
    for (const [ch, id] of ids) this.chars[id] = ch;
  }

  /** T-7: the vocabulary is `model.vocab` (character -> id); an id that is not a whole number is a load error. */
  static parse(json: string): Vocab {
    const doc: unknown = JSON.parse(json);
    const vocab = (doc as { model?: { vocab?: unknown } } | null)?.model?.vocab;
    if (!vocab || typeof vocab !== 'object' || Array.isArray(vocab)) throw new Error('tokenizer.json: no model.vocab');
    const ids = new Map<string, number>();
    for (const [ch, id] of Object.entries(vocab as Record<string, unknown>)) {
      if (typeof id !== 'number' || !Number.isInteger(id) || id < 0) throw new Error('tokenizer.json: an id is not a whole number');
      ids.set(ch, id);
    }
    return new Vocab(ids);
  }

  /** Number of logits per position: the largest id + 1. */
  get size(): number {
    return this.chars.length;
  }

  /**
   * T-1 to T-5: one id per code point (exact, case-sensitive, no normalisation; unknown -> UNK), at most
   * MAX_IN - 1 of them, then EOS. Special-token text typed by a user is ordinary characters (T-3).
   */
  encode(text: string): number[] {
    const out: number[] = [];
    for (const ch of text) {
      if (out.length === MAX_IN - 1) break;
      out.push(this.ids.get(ch) ?? UNK);
    }
    out.push(EOS);
    return out;
  }

  /** T-6: PAD, EOS and UNK vanish; every other id is its character; an id without an entry gives nothing. */
  decode(ids: Iterable<number>): string {
    let s = '';
    for (const id of ids) {
      if (id === PAD || id === EOS || id === UNK) continue;
      s += this.chars[id] ?? '';
    }
    return s;
  }
}

/**
 * A-1: abbreviation -> Khmer name. Blank lines, `#` lines and the `abbreviation<TAB>…` header are skipped; a line
 * needs two TAB-separated fields; the key is the trimmed first field in lower case, the value the trimmed second
 * field; a later line wins. A Map, so typed words never meet object prototypes (A-9).
 */
export function parseAbbreviations(text: string): Map<string, string> {
  const table = new Map<string, string>();
  for (const line of lines(text)) {
    if (isBlank(line) || line.startsWith('#') || line.startsWith('abbreviation\t')) continue;
    const fields = line.split('\t');
    if (fields.length < 2) continue;
    table.set(lower(trimSpace(fields[0]!)), trimSpace(fields[1]!));
  }
  return table;
}
