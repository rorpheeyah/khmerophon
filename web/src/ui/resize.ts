/**
 * The experiment panel's width (from 1024px, where it is the right inspector): a drag handle on its left edge,
 * a WAI-ARIA window splitter (pattern and numbers from Kalofon's ResizablePanel).
 *
 *  - Mouse, pen or finger: drag the edge (pointer capture); Escape (or a cancelled pointer) puts it back.
 *  - Keyboard: Left / Right move the edge 16px (Shift 64px), Home / End = narrowest / widest,
 *    Enter or a double click = the default width (320px).
 *  - Limits (panel.css, read from there): at least --inspector-min (280px); at most --inspector-max (560px),
 *    --inspector-share (45%) of the main area, and whatever leaves the workspace --workspace-min (420px).
 *    CSS does the clamping, so a stored width that no longer fits the window is shown clamped before the first
 *    paint and on every window resize; the stored value stays as it is (it comes back when there is room again).
 *  - The width lives in `--inspector-width` on <html> and in localStorage `khmerophon.panelWidth` (whole px).
 *    The <head> script in playground/index.html applies the stored value before the first paint, so there is no jump.
 *
 * Under 1024px the handle is hidden (the panel is a section after the workspace) and nothing changes.
 * Nothing animates: the width follows the pointer directly.
 */
import '../styles/panel.css';

const KEY = 'khmerophon.panelWidth';
const PROP = '--inspector-width';
const STEP = 16;
const STEP_BIG = 64;

const root = document.documentElement;
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
const cssPx = (name: string): number => parseFloat(getComputedStyle(root).getPropertyValue(name));

export function initPanelResize(panel: HTMLElement): void {
  const main = panel.parentElement;
  if (!main) return;

  const handle = document.createElement('div');
  handle.className = 'panel-resizer';
  handle.tabIndex = 0;
  handle.title = 'Drag to resize · double-click to reset';
  for (const [k, v] of Object.entries({
    role: 'separator', 'aria-orientation': 'vertical', 'aria-controls': panel.id,
    'aria-label': 'Experiment panel width', 'aria-keyshortcuts': 'ArrowLeft ArrowRight Home End Enter',
  })) handle.setAttribute(k, v);
  const bar = document.createElement('span');
  bar.className = 'panel-resizer-bar';
  bar.setAttribute('aria-hidden', 'true');
  bar.append(Object.assign(document.createElement('span'), { className: 'panel-resizer-grip' }));
  handle.append(bar);
  const said = Object.assign(document.createElement('span'), { className: 'sr-only' });
  said.setAttribute('role', 'status');
  panel.before(handle, said);

  /** The limits for the main area as it is now (the same formula as --inspector-size in panel.css). */
  const limits = (): { min: number; max: number } => {
    const min = cssPx('--inspector-min');
    const w = main.clientWidth;
    const max = Math.min(cssPx('--inspector-max'), (w * cssPx('--inspector-share')) / 100, w - cssPx('--workspace-min'));
    return { min, max: Math.max(min, Math.floor(max)) }; // floor: a stored max never exceeds what CSS allows
  };
  /** The width shown: the stored or default `--inspector-width`, clamped to the limits. */
  const current = (): number => {
    const { min, max } = limits();
    return clamp(Math.round(cssPx(PROP)), min, max);
  };
  const sync = (): void => {
    const { min, max } = limits();
    const now = clamp(Math.round(cssPx(PROP)), min, max);
    handle.setAttribute('aria-valuemin', String(min));
    handle.setAttribute('aria-valuemax', String(max));
    handle.setAttribute('aria-valuenow', String(now));
    handle.setAttribute('aria-valuetext', `${now} pixels`);
  };
  const store = (v: string | null): void => {
    try { if (v === null) localStorage.removeItem(KEY); else localStorage.setItem(KEY, v); } catch { /* storage blocked */ }
  };
  const set = (px: number, commit: boolean): void => {
    const { min, max } = limits();
    const next = clamp(Math.round(px), min, max);
    root.style.setProperty(PROP, `${next}px`);
    if (commit) store(String(next));
    sync();
  };
  const reset = (): void => {
    root.style.removeProperty(PROP); // back to the default in style.css
    store(null);
    sync();
  };
  const announce = (): void => { said.textContent = `Panel ${current()} pixels wide`; };

  // ---- pointer: drag the edge left to widen, right to narrow; one style write per frame ----
  // `prev` = the value before the drag, put back on Escape or a press without a move (which stores nothing, so a
  // stored width that is clamped for now survives a click)
  let drag: { id: number; x: number; w: number; next: number; prev: string } | null = null;
  let frame = 0;
  const end = (commit: boolean): void => {
    if (!drag) return;
    cancelAnimationFrame(frame);
    const { id, w, next, prev } = drag;
    drag = null;
    if (handle.hasPointerCapture(id)) handle.releasePointerCapture(id);
    handle.removeAttribute('data-active');
    root.classList.remove('panel-dragging');
    if (commit && Math.round(next) !== w) { set(next, true); return; }
    if (prev) root.style.setProperty(PROP, prev); else root.style.removeProperty(PROP);
    sync();
  };
  handle.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || drag) return;
    handle.setPointerCapture(e.pointerId); // the press itself focuses the handle (no focus ring for a pointer)
    const w = current();
    drag = { id: e.pointerId, x: e.clientX, w, next: w, prev: root.style.getPropertyValue(PROP) };
    handle.setAttribute('data-active', '');
    root.classList.add('panel-dragging'); // no text selection, the resize cursor everywhere
  });
  handle.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    drag.next = drag.w - (e.clientX - drag.x);
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => { if (drag) set(drag.next, false); });
  });
  handle.addEventListener('pointerup', (e) => { if (drag && e.pointerId === drag.id) end(true); });
  handle.addEventListener('pointercancel', (e) => { if (drag && e.pointerId === drag.id) end(false); }); // the browser took the pointer: undo
  handle.addEventListener('lostpointercapture', () => end(true));
  handle.addEventListener('dblclick', () => { reset(); announce(); });

  // ---- keyboard: the arrows move the edge (Left = wider), Home / End = the limits, Enter = default ----
  handle.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drag) { end(false); e.preventDefault(); return; }
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const step = e.shiftKey ? STEP_BIG : STEP;
    const { min, max } = limits();
    if (e.key === 'ArrowLeft') set(current() + step, true);
    else if (e.key === 'ArrowRight') set(current() - step, true);
    else if (e.key === 'Home') set(min, true);
    else if (e.key === 'End') set(max, true);
    else if (e.key === 'Enter') reset();
    else return;
    e.preventDefault();
    announce();
  });

  // the limits follow the main area: window resize, rail collapsed or expanded (CSS re-clamps the layout itself)
  new ResizeObserver(sync).observe(main);
  sync();
}
