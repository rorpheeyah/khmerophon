/** Percentiles like numpy.percentile (method "linear"), as in tools/model/bench.py. */
export function percentile(xs: readonly number[], q: number): number {
  if (xs.length === 0) return Number.NaN;
  const a = [...xs].sort((x, y) => x - y);
  const pos = (q / 100) * (a.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return a[lo]! + (a[hi]! - a[lo]!) * (pos - lo);
}

export function median(xs: readonly number[]): number {
  return percentile(xs, 50);
}

export interface P50P95 {
  n: number;
  p50: number;
  p95: number;
}

export function p50p95(xs: readonly number[]): P50P95 {
  return { n: xs.length, p50: percentile(xs, 50), p95: percentile(xs, 95) };
}

/** Collects per-key latencies over a typing session (experiment panel readout). */
export class LatencyLog {
  readonly quick: number[] = [];
  readonly top5: number[] = [];

  clear(): void {
    this.quick.length = 0;
    this.top5.length = 0;
  }

  summary(): { quick: P50P95; top5: P50P95 } {
    return { quick: p50p95(this.quick), top5: p50p95(this.top5) };
  }
}
