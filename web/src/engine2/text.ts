/**
 * Khmerophon engine v2: text rules (docs/ENGINE.md §2.1, X-1 to X-7).
 *
 * Our own code, written from the spec. The engine runs akkhara-mini by Ing Muyleang (Apache-2.0), see NOTICE.
 */

/** X-1: Unicode Zs, Zl, Zp and the ASCII controls \t \n \v \f \r and \x1C-\x1F. Not U+0085, not U+FEFF. */
const SPACE = /^[\p{Zs}\p{Zl}\p{Zp}\t\n\v\f\r\x1C-\x1F]$/u;
/** X-4: only these split words; NBSP, U+2003, U+3000 inside a text do not. */
const WORD_GAP = /[ \t\n\v\f\r]+/;

/** Every whitespace character of X-1 is one UTF-16 unit, so a test per unit is exact. */
export function isSpaceUnit(c: string): boolean {
  return SPACE.test(c);
}

/** X-2: empty, or only whitespace (X-1). */
export function isBlank(s: string): boolean {
  for (let i = 0; i < s.length; i++) if (!isSpaceUnit(s[i]!)) return false;
  return true;
}

/** X-3: whitespace (X-1) removed at both ends. */
export function trimSpace(s: string): string {
  let a = 0;
  let b = s.length;
  while (a < b && isSpaceUnit(s[a]!)) a++;
  while (b > a && isSpaceUnit(s[b - 1]!)) b--;
  return a === 0 && b === s.length ? s : s.slice(a, b);
}

/** X-4: trim, then split on runs of space, tab, newline, \v, \f, \r; no empty words. */
export function words(s: string): string[] {
  const t = trimSpace(s);
  if (t.length === 0) return [];
  return t.split(WORD_GAP).filter((w) => w.length > 0);
}

/** X-5: lower case without a locale. */
export function lower(s: string): string {
  return s.toLowerCase();
}

/** X-6: lines of a text file (\r\n, \n or \r). */
export function lines(s: string): string[] {
  return s.split(/\r\n|\n|\r/);
}

const UTF8 = new TextDecoder('utf-8', { ignoreBOM: true });

/** X-7: UTF-8 with a leading BOM kept; bad bytes become U+FFFD. */
export function decodeUtf8(bytes: Uint8Array): string {
  return UTF8.decode(bytes);
}

/** J-1: an ASCII letter (digits are not letters). */
function asciiLetter(c: string | undefined): boolean {
  if (c === undefined) return false;
  const x = c.charCodeAt(0);
  return (x >= 65 && x <= 90) || (x >= 97 && x <= 122);
}

/**
 * J-1: put two converted pieces together. Khmer pieces touch; a Latin letter on either side of the seam gets one
 * space. An empty side gives the other side.
 */
export function join(left: string, right: string): string {
  if (left.length === 0) return right;
  if (right.length === 0) return left;
  return asciiLetter(left[left.length - 1]) || asciiLetter(right[0]) ? `${left} ${right}` : left + right;
}
