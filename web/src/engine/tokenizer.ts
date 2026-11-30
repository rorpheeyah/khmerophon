/**
 * Tokenizer and abbreviation table, ported from MiniModel.kt (init block, tokenize, detokenize).
 * Cross-check: tools/model/mini_model.py (Tokenizer, parse_abbreviations).
 */
import { isBlank, lineSequence, lowercase, trim } from './kt';

export const PAD = 0; // T5: the decoder starts from <pad>
export const EOS = 1; // </s>
export const UNK = 2; // unknown character
export const MAX_IN = 160;
export const MAX_OUT = 160;

/**
 * abbreviations.tsv: abbreviation -> full Khmer name (MiniModel.kt lines 45-50).
 * A Map, not a plain object: keys such as "constructor" must not hit Object.prototype.
 */
export function parseAbbreviations(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of lineSequence(text)) {
    if (isBlank(line) || line.startsWith('#') || line.startsWith('abbreviation\t')) continue;
    const parts = line.split('\t'); // Kotlin split('\t') keeps empty fields, like String.split
    if (parts.length >= 2) out.set(lowercase(trim(parts[0]!)), trim(parts[1]!)); // toMap(): later wins
  }
  return out;
}

/** One id per Unicode code point (= the Python Split(".") pre-tokenizer), then </s>. */
export class Tokenizer {
  readonly vocab: Map<string, number>;
  readonly idToChar: Map<number, string>;

  constructor(vocab: Map<string, number>) {
    this.vocab = vocab;
    this.idToChar = new Map();
    for (const [ch, id] of vocab) this.idToChar.set(id, ch); // associate {}: a later duplicate id wins
  }

  /** tokenizer.json -> model.vocab (JSONObject.getLong for every key). */
  static fromJsonText(text: string): Tokenizer {
    const json = JSON.parse(text) as { model: { vocab: Record<string, number> } };
    const vocab = new Map<string, number>();
    for (const [k, id] of Object.entries(json.model.vocab)) {
      if (!Number.isSafeInteger(id)) throw new Error(`tokenizer.json: id of ${JSON.stringify(k)} is not an integer`);
      vocab.set(k, id);
    }
    return new Tokenizer(vocab);
  }

  /** At most MAX_IN - 1 = 159 ids, then </s>. Iterates code points (codePointAt / charCount). */
  encode(text: string): number[] {
    const ids: number[] = [];
    for (const ch of text) {
      if (ids.length >= MAX_IN - 1) break;
      ids.push(this.vocab.get(ch) ?? UNK);
    }
    ids.push(EOS);
    return ids;
  }

  /** ids.filter { it > unk }.joinToString("") { idToChar[it] ?: "" } */
  decode(ids: readonly number[]): string {
    let s = '';
    for (const id of ids) if (id > UNK) s += this.idToChar.get(id) ?? '';
    return s;
  }
}
