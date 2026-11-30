/**
 * Kotlin/JVM string semantics used by MiniModel.kt and LiveEngine.kt (mirror of tools/model/ktcompat.py).
 *
 * JavaScript's String.trim(), \s and TextDecoder defaults do not match Kotlin, so the port uses these
 * helpers. Kotlin and JavaScript strings are both UTF-16, so indices and lengths match the Kotlin
 * code one to one (Python needed care here, JavaScript does not).
 */

// Kotlin Char.isWhitespace() on the JVM = Character.isWhitespace(c) || Character.isSpaceChar(c)
// = Unicode Zs/Zl/Zp, plus \t \n \x0B \f \r \x1C \x1D \x1E \x1F. (Not U+0085, not U+FEFF.)
const JVM_WS_CONTROL = new Set(['\t', '\n', '\x0B', '\f', '\r', '\x1C', '\x1D', '\x1E', '\x1F']);
const ZS_ZL_ZP = /^[\p{Zs}\p{Zl}\p{Zp}]$/u;

export function isWhitespace(c: string): boolean {
  return JVM_WS_CONTROL.has(c) || ZS_ZL_ZP.test(c);
}

/** Kotlin String.trim(). */
export function trim(s: string): string {
  let a = 0;
  let b = s.length;
  while (a < b && isWhitespace(s[a]!)) a++;
  while (b > a && isWhitespace(s[b - 1]!)) b--;
  return s.slice(a, b);
}

/** Kotlin CharSequence.isBlank(). */
export function isBlank(s: string): boolean {
  for (let i = 0; i < s.length; i++) if (!isWhitespace(s[i]!)) return false;
  return true;
}

/** Kotlin String.lowercase() (= toLowerCase(Locale.ROOT)); JavaScript's toLowerCase is locale-free. */
export function lowercase(s: string): string {
  return s.toLowerCase();
}

/**
 * Regex("\\s+") on the JVM: \s = [ \t\n\x0B\f\r] (no UNICODE_CHARACTER_CLASS flag).
 * NOT JavaScript's \s, which also matches NBSP, U+FEFF, U+2028 ...
 */
export const WS_RUN = /[ \t\n\x0B\f\r]+/;

/** text.trim().split(Regex("\\s+")).filter { it.isNotEmpty() } */
export function words(text: string): string[] {
  return trim(text).split(WS_RUN).filter((w) => w.length > 0);
}

/** Kotlin CharSequence.lineSequence(): splits on \r\n, \n or \r only. */
export function lineSequence(s: string): string[] {
  return s.split(/\r\n|\n|\r/);
}

/** s.trimEnd { it in chars } */
export function trimEndChars(s: string, chars: string): string {
  let b = s.length;
  while (b > 0 && chars.includes(s[b - 1]!)) b--;
  return s.slice(0, b);
}

/**
 * String(bytes, Charsets.UTF_8): malformed bytes become U+FFFD and a leading BOM is KEPT
 * (TextDecoder and Response.text() drop it by default).
 */
export function decodeUtf8(bytes: ArrayBuffer | Uint8Array): string {
  return new TextDecoder('utf-8', { ignoreBOM: true, fatal: false }).decode(bytes);
}

/**
 * java.lang.Float.compare(a, b): -0.0 < 0.0, NaN equals NaN and is greater than everything.
 * Kotlin sortByDescending / sortedDescending on Float use this order.
 */
export function floatCompare(a: number, b: number): number {
  if (a < b) return -1;
  if (a > b) return 1;
  const an = Number.isNaN(a);
  const bn = Number.isNaN(b);
  if (an || bn) return an === bn ? 0 : an ? 1 : -1;
  if (a === 0 && b === 0) {
    const ap = Object.is(a, 0);
    const bp = Object.is(b, 0);
    return ap === bp ? 0 : ap ? 1 : -1;
  }
  return 0;
}

/** Kotlin maxOf(Float, Float) / Iterable<Float>.max(): NaN wins, +0.0 > -0.0 (same as Math.max). */
export function floatMax(xs: ArrayLike<number>): number {
  if (xs.length === 0) throw new Error('max() of an empty list');
  let m = xs[0]!;
  for (let i = 1; i < xs.length; i++) m = Math.max(m, xs[i]!);
  return m;
}
