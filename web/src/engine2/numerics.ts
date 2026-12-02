/**
 * Khmerophon engine v2: the numbers that decide the order of the suggestions (docs/ENGINE.md §2.5, N-1 to N-4).
 * Scores are float32 values held in JavaScript numbers: every sum and quotient goes through Math.fround.
 *
 * Our own code, written from the spec.
 */
export const f32 = Math.fround;

/**
 * N-1: log-softmax of `n` logits at `src[from]`, written to `dst[to]`. Max in float32, sum of exp in float64,
 * log-sum-exp rounded to float32, each output rounded to float32.
 */
export function logSoftmax(src: Float32Array, from: number, n: number, dst: Float32Array, to: number): void {
  let m = src[from]!;
  for (let i = 1; i < n; i++) {
    const x = src[from + i]!;
    if (x > m) m = x;
  }
  let sum = 0;
  for (let i = 0; i < n; i++) sum += Math.exp(f32(src[from + i]! - m));
  const lse = f32(m + f32(Math.log(sum)));
  for (let i = 0; i < n; i++) dst[to + i] = f32(src[from + i]! - lse);
}

const word = new Int32Array(1);
const single = new Float32Array(word.buffer);
/** float32 bits of the canonical NaN */
const NAN_BITS = 0x7fc00000;

/**
 * A whole number that orders float32 values the way N-3 does: the IEEE bits, with negative values' magnitude bits
 * flipped, so -0 lands just below +0 and every NaN (one canonical pattern) above +Infinity.
 */
function totalOrderKey(x: number): number {
  single[0] = x;
  const bits = Number.isNaN(x) ? NAN_BITS : word[0]!;
  return bits < 0 ? bits ^ 0x7fffffff : bits;
}

/** N-3 (Java's Float.compare): -1, 0 or 1; NaN is above everything and equal to itself; -0 is below +0. */
export function floatCompare(a: number, b: number): number {
  if (a < b) return -1;
  if (a > b) return 1;
  // equal, signed zeros or NaN: decided by the total order of the bit patterns
  return Math.sign(totalOrderKey(a) - totalOrderKey(b));
}

/** True when score `a` ranks strictly above `b` in the descending order of N-3. */
export function ranksAbove(a: number, b: number): boolean {
  if (a > b) return true;
  if (a < b) return false;
  return floatCompare(a, b) > 0;
}

/** N-3 + N-4: comparator for a stable sort, best score first. */
export function byScoreDesc(a: number, b: number): number {
  return floatCompare(b, a);
}
