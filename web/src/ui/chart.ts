/**
 * Tiny inline-SVG bar chart of recent per-key times (no chart library). One bar per sample, newest on
 * the right, dashed p50 / p95 lines of the whole session, thin vertical lines where the settings changed.
 * Colours come from CSS classes (light and dark themes).
 */
const NS = 'http://www.w3.org/2000/svg';
const W = 10; // viewBox units per slot
const H = 100;

export interface BarChartData {
  samples: readonly number[];
  /** bars shown (the last `slots` samples) */
  slots: number;
  p50: number;
  p95: number;
  /** sample indices where new settings started */
  marks: readonly number[];
  barClass: string;
  label: string;
}

/** 1, 2, 5 x 10^n at or above x */
export function niceMax(x: number): number {
  const p = 10 ** Math.floor(Math.log10(Math.max(x, 1e-9)));
  for (const m of [1, 2, 5, 10]) if (m * p >= x) return m * p;
  return 10 * p;
}

function el(name: string, attrs: Record<string, string | number>): SVGElement {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

/** Draw into `box`; returns the top of the y axis in ms. */
export function drawBars(box: HTMLElement, d: BarChartData): number {
  const shown = d.samples.slice(-d.slots);
  const offset = d.samples.length - shown.length;
  const top = niceMax(Math.max(10, ...shown, Number.isFinite(d.p95) ? d.p95 : 0));
  const y = (v: number): number => H - (Math.min(v, top) / top) * H;
  const svg = el('svg', {
    viewBox: `0 0 ${d.slots * W} ${H}`, preserveAspectRatio: 'none', class: 'chart', role: 'img',
    'aria-label': `${d.label}: ${shown.length} samples, axis up to ${top} ms`,
  });
  for (let g = 1; g < 4; g++) svg.append(el('line', { x1: 0, x2: d.slots * W, y1: (g * H) / 4, y2: (g * H) / 4, class: 'grid' }));
  shown.forEach((v, i) => {
    const h = Math.max(1, H - y(v));
    svg.append(el('rect', { x: i * W + 1, y: H - h, width: W - 2, height: h, class: d.barClass, rx: 1 }));
  });
  for (const m of d.marks) {
    const i = m - offset;
    if (i > 0 && i < shown.length) svg.append(el('line', { x1: i * W, x2: i * W, y1: 0, y2: H, class: 'mark' }));
  }
  if (shown.length > 0) {
    if (Number.isFinite(d.p50)) svg.append(el('line', { x1: 0, x2: d.slots * W, y1: y(d.p50), y2: y(d.p50), class: 'p50' }));
    if (Number.isFinite(d.p95)) svg.append(el('line', { x1: 0, x2: d.slots * W, y1: y(d.p95), y2: y(d.p95), class: 'p95' }));
  }
  box.replaceChildren(svg);
  return top;
}
