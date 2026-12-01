/**
 * Tooltip (Kalofon Tooltip): shows after a short hover and at once on keyboard focus; Esc, a press or leaving hides
 * it. It describes, it does not name (the control keeps its own aria-label). Never the only place for something.
 */
let tip: HTMLElement | null = null;
let owner: HTMLElement | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const ID = 'tooltip';

function el(): HTMLElement {
  if (!tip) {
    tip = document.createElement('div');
    tip.id = ID;
    tip.className = 'tooltip';
    tip.setAttribute('role', 'tooltip');
    tip.hidden = true;
    document.body.append(tip);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && owner) hide();
    });
  }
  return tip;
}

function hide(): void {
  clearTimeout(timer);
  if (!owner) return;
  owner.removeAttribute('aria-describedby');
  owner = null;
  el().hidden = true;
}

function show(trigger: HTMLElement, text: string): void {
  const t = el();
  owner = trigger;
  t.textContent = text;
  t.hidden = false;
  trigger.setAttribute('aria-describedby', ID);
  const r = trigger.getBoundingClientRect();
  const w = t.offsetWidth;
  const h = t.offsetHeight;
  const gap = 6;
  const margin = 4;
  const above = r.top - h - gap >= margin;
  t.dataset['placement'] = above ? 'top' : 'bottom';
  t.style.top = `${above ? r.top - h - gap : r.bottom + gap}px`;
  t.style.left = `${Math.min(Math.max(margin, r.left + r.width / 2 - w / 2), window.innerWidth - w - margin)}px`;
}

/** `text()` is read each time it shows (it can follow the platform or the state). */
export function tooltip(trigger: HTMLElement, text: () => string): void {
  // a mouse only: a tap on a phone also sends mouse events, after its pointerdown, and would leave a tooltip behind
  trigger.addEventListener('pointerenter', (e) => {
    if (e.pointerType !== 'mouse') return;
    clearTimeout(timer);
    timer = setTimeout(() => show(trigger, text()), 400);
  });
  trigger.addEventListener('pointerleave', hide);
  trigger.addEventListener('focus', () => {
    if (trigger.matches(':focus-visible')) show(trigger, text()); // keyboard focus only: a click leaves none behind
  });
  trigger.addEventListener('blur', hide);
  trigger.addEventListener('pointerdown', hide);
}

/** Refresh the text if it is showing for `trigger` (the state changed under it). */
export function refreshTooltip(trigger: HTMLElement, text: string): void {
  if (owner === trigger) show(trigger, text);
}
