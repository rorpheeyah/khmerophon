/**
 * Word suggestions for the layouts that type straight into the text (Khmer, English): the hook a later lane fills
 * (docs/KEYBOARD.md §3.4). None ship: a word list needs its source and licence decided first (CLAUDE.md rule 6).
 *
 * A suggester registers for a language; after every key in that layout the typing view asks it for words for the
 * word before the caret and shows them in the suggestion row; picking one replaces that word. Everything stays in
 * the page: a suggester must not send, store or log what it is given.
 */

export interface WordSuggester {
  /**
   * Up to `max` replacements for `word` (the word being typed, at the end of `text`), best first. `text` is the text
   * up to the caret, for context. Synchronous or not; a late answer for older text is dropped.
   */
  suggest(word: string, text: string, max: number): readonly string[] | Promise<readonly string[]>;
}

const registry = new Map<string, WordSuggester>();

/** Use `s` for layouts typing `lang` (a BCP 47 tag: "km", "en"); null removes it. */
export function registerWordSuggester(lang: string, s: WordSuggester | null): void {
  if (s) registry.set(lang, s);
  else registry.delete(lang);
}

export function wordSuggester(lang: string): WordSuggester | null {
  return registry.get(lang) ?? null;
}

const segmenters = new Map<string, Intl.Segmenter>();

/**
 * The word at the end of `text` in `lang` ("" after a space or a mark). Khmer writes no spaces between words:
 * the browser's word segmenter (ICU's Khmer dictionary) finds the boundary.
 */
export function lastWord(text: string, lang: string): string {
  let seg = segmenters.get(lang);
  if (!seg) {
    seg = new Intl.Segmenter(lang, { granularity: 'word' });
    segmenters.set(lang, seg);
  }
  let last: Intl.SegmentData | undefined;
  for (const s of seg.segment(text.slice(-64))) last = s;
  return last?.isWordLike ? last.segment : '';
}
