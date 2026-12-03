/**
 * Accessible names of the characters a Khmer keyboard types (docs/KEYBOARD.md §4): the Unicode character names of the
 * Khmer (U+1780–U+17FF) and Khmer Symbols (U+19E0–U+19FF) blocks, lower case and without "KHMER " ("letter ka",
 * "vowel sign aa", "symbol muoy koet"), and the invisible characters (zero width space, joiners, no-break space).
 * A key that shows "◌ិ" or "ZWNJ" is announced by what it types, not by its picture.
 *
 * Source: the Unicode Character Database 16.0.0 (names only, via Python's unicodedata), © Unicode, Inc.,
 * Unicode License v3 (docs/ATTRIBUTION.md). Regenerate the two tables with:
 *   python3 -I -c "import unicodedata as u; n=lambda c: (u.name(chr(c), '').removeprefix('KHMER ').lower());
 *     print('|'.join(n(c) for c in range(0x1780, 0x1800))); print('|'.join(n(c) for c in range(0x19E0, 0x1A00)))"
 * An empty slot is a code point Unicode has not assigned.
 */
const KHMER =
  'letter ka|letter kha|letter ko|letter kho|letter ngo|letter ca|letter cha|letter co|letter cho|letter nyo|' +
  'letter da|letter ttha|letter do|letter ttho|letter nno|letter ta|letter tha|letter to|letter tho|letter no|' +
  'letter ba|letter pha|letter po|letter pho|letter mo|letter yo|letter ro|letter lo|letter vo|letter sha|' +
  'letter sso|letter sa|letter ha|letter la|letter qa|independent vowel qaq|independent vowel qaa|' +
  'independent vowel qi|independent vowel qii|independent vowel qu|independent vowel quk|independent vowel quu|' +
  'independent vowel quuv|independent vowel ry|independent vowel ryy|independent vowel ly|independent vowel lyy|' +
  'independent vowel qe|independent vowel qai|independent vowel qoo type one|independent vowel qoo type two|' +
  'independent vowel qau|vowel inherent aq|vowel inherent aa|vowel sign aa|vowel sign i|vowel sign ii|' +
  'vowel sign y|vowel sign yy|vowel sign u|vowel sign uu|vowel sign ua|vowel sign oe|vowel sign ya|vowel sign ie|' +
  'vowel sign e|vowel sign ae|vowel sign ai|vowel sign oo|vowel sign au|sign nikahit|sign reahmuk|' +
  'sign yuukaleapintu|sign muusikatoan|sign triisap|sign bantoc|sign robat|sign toandakhiat|sign kakabat|' +
  'sign ahsda|sign samyok sannya|sign viriam|sign coeng|sign bathamasat|sign khan|sign bariyoosan|' +
  'sign camnuc pii kuuh|sign lek too|sign beyyal|sign phnaek muan|sign koomuut|currency symbol riel|' +
  'sign avakrahasanya|sign atthacan|||digit zero|digit one|digit two|digit three|digit four|digit five|digit six|' +
  'digit seven|digit eight|digit nine|||||||symbol lek attak son|symbol lek attak muoy|symbol lek attak pii|' +
  'symbol lek attak bei|symbol lek attak buon|symbol lek attak pram|symbol lek attak pram-muoy|' +
  'symbol lek attak pram-pii|symbol lek attak pram-bei|symbol lek attak pram-buon||||||';
const KHMER_SYMBOLS =
  'symbol pathamasat|symbol muoy koet|symbol pii koet|symbol bei koet|symbol buon koet|symbol pram koet|' +
  'symbol pram-muoy koet|symbol pram-pii koet|symbol pram-bei koet|symbol pram-buon koet|symbol dap koet|' +
  'symbol dap-muoy koet|symbol dap-pii koet|symbol dap-bei koet|symbol dap-buon koet|symbol dap-pram koet|' +
  'symbol tuteyasat|symbol muoy roc|symbol pii roc|symbol bei roc|symbol buon roc|symbol pram roc|' +
  'symbol pram-muoy roc|symbol pram-pii roc|symbol pram-bei roc|symbol pram-buon roc|symbol dap roc|' +
  'symbol dap-muoy roc|symbol dap-pii roc|symbol dap-bei roc|symbol dap-buon roc|symbol dap-pram roc';
const OTHER: Readonly<Record<number, string>> = {
  0x20: 'space', 0xa0: 'no-break space', 0x200b: 'zero width space', 0x200c: 'zero width non-joiner', 0x200d: 'zero width joiner',
};

let khmer: readonly string[] | null = null;
let symbols: readonly string[] | null = null;

/** The name of one character (one code point), or null when this table has none. */
export function charName(ch: string): string | null {
  const cp = ch.codePointAt(0);
  if (cp === undefined || [...ch].length !== 1) return null;
  if (cp >= 0x1780 && cp <= 0x17ff) return ((khmer ??= KHMER.split('|'))[cp - 0x1780]) || null;
  if (cp >= 0x19e0 && cp <= 0x19ff) return ((symbols ??= KHMER_SYMBOLS.split('|'))[cp - 0x19e0]) || null;
  return OTHER[cp] ?? null;
}

/** A key's text by name: one character's name, a cluster's names joined ("vowel sign aa, sign nikahit"); null when a
 *  character in it has no name here (the renderer then uses what the key shows). */
export function textName(text: string): string | null {
  const names: string[] = [];
  for (const ch of text) {
    const n = charName(ch);
    if (n === null) return null;
    names.push(n);
  }
  return names.length ? names.join(', ') : null;
}
