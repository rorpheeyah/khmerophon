/**
 * Accent colour (docs/DESIGN.md §2, §6): a per-viewer preference from a few presets, kept in this browser
 * (localStorage khmerophon.accent; blue, the default, is not stored) and applied before first paint by the inline
 * script in the <head> of playground/index.html as data-accent on <html>. The colours live in styles/appearance.css only.
 *
 * The picker (Kalofon Popover + SegmentedControl keys + Menu rows): the rail-foot button opens a non-modal popover
 * holding a radio group. Focus goes to the chosen colour; arrows (and Home / End) move the choice and apply it at
 * once; Enter, Space or a click picks and closes; Escape closes; focus then returns to the button. A click outside or
 * Tab out of the popover closes it. Every colour is named in text and the chosen one has a tick, never colour alone.
 */
import { iconNode } from './icon-dom';

export const ACCENTS = [
  { id: 'blue', name: 'Blue' },
  { id: 'violet', name: 'Violet' },
  { id: 'pink', name: 'Pink' },
  { id: 'orange', name: 'Orange' },
  { id: 'green', name: 'Green' },
  { id: 'teal', name: 'Teal' },
  { id: 'graphite', name: 'Graphite' },
] as const;
export type AccentId = (typeof ACCENTS)[number]['id'];
export const DEFAULT_ACCENT: AccentId = 'blue';

const KEY = 'khmerophon.accent';
const isAccent = (v: unknown): v is AccentId => ACCENTS.some((a) => a.id === v);
const nameOf = (id: AccentId): string => ACCENTS.find((a) => a.id === id)!.name;

export function currentAccent(): AccentId {
  const a = document.documentElement.dataset['accent'];
  return isAccent(a) ? a : DEFAULT_ACCENT;
}

function applyAccent(id: AccentId, store: boolean): void {
  const root = document.documentElement;
  if (id === DEFAULT_ACCENT) delete root.dataset['accent'];
  else root.dataset['accent'] = id;
  if (!store) return;
  try {
    if (id === DEFAULT_ACCENT) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, id);
  } catch {
    /* storage blocked: the choice lasts for this page only */
  }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** Wire the rail-foot button (#accent: a swatch of the accent in use + its name) to its picker. */
export function initAccentPicker(trigger: HTMLButtonElement): void {
  const pop = el('div', 'accent-pop');
  pop.id = 'accent-pop';
  pop.popover = 'manual'; // the top layer: never clipped by the rail; closing is handled here, like Kalofon's Popover
  pop.tabIndex = -1;
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-labelledby', 'accent-pop-h');
  const head = el('p', 'label', 'Accent colour');
  head.id = 'accent-pop-h';
  const group = el('div', 'accent-list');
  group.setAttribute('role', 'radiogroup');
  group.setAttribute('aria-labelledby', 'accent-pop-h');
  const radios = ACCENTS.map((a) => {
    const b = el('button', 'accent-opt');
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.dataset['accent'] = a.id; // the swatch inside takes this preset's colours (appearance.css)
    const swatch = el('span', 'accent-swatch');
    swatch.setAttribute('aria-hidden', 'true');
    const tick = el('span', 'accent-tick');
    tick.append(iconNode('check'));
    b.append(swatch, el('span', 'accent-name', a.name));
    if (a.id === DEFAULT_ACCENT) b.append(el('span', 'accent-meta', 'default'));
    b.append(tick);
    group.append(b);
    return b;
  });
  pop.append(head, group, el('p', 'accent-note', 'Kept in this browser only.'));
  trigger.after(pop); // in the DOM right after its button, so Tab order runs button, colours, next control

  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.setAttribute('aria-controls', pop.id);
  trigger.setAttribute('aria-expanded', 'false');

  const render = (): void => {
    const id = currentAccent();
    radios.forEach((r, i) => {
      const on = ACCENTS[i]!.id === id;
      r.setAttribute('aria-checked', String(on));
      r.tabIndex = on ? 0 : -1;
    });
    trigger.querySelector('.rail-label')!.textContent = nameOf(id);
    trigger.setAttribute('aria-label', `${nameOf(id)} accent colour`); // holds the words on screen, "Blue accent"
    trigger.title = `Accent colour: ${nameOf(id)}`;
  };
  const pick = (i: number): void => {
    applyAccent(ACCENTS[i]!.id, true);
    render();
  };

  // Placement: right of the button while the rail is a column (from 768px), under it on phones (the rail is the top
  // row); kept inside the window, recomputed on resize and scroll while open.
  const phone = matchMedia('(max-width: 767px)');
  const place = (): void => {
    const gap = parseFloat(getComputedStyle(pop).getPropertyValue('--pop-gap')) || 8;
    const a = trigger.getBoundingClientRect();
    const w = pop.offsetWidth;
    const h = pop.offsetHeight;
    let left: number;
    let top: number;
    if (phone.matches) {
      left = a.right - w;
      top = a.bottom + gap;
    } else {
      left = (trigger.closest('.rail') ?? trigger).getBoundingClientRect().right + gap; // off the rail's edge
      top = a.bottom - h; // the foot is low on the screen: the popover grows upwards from the button's bottom edge
    }
    left = Math.min(Math.max(gap, left), Math.max(gap, innerWidth - w - gap));
    top = Math.min(Math.max(gap, top), Math.max(gap, innerHeight - h - gap));
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  };

  const isOpen = (): boolean => pop.matches(':popover-open');
  const onPointer = (e: PointerEvent): void => {
    const t = e.target as Node;
    if (!pop.contains(t) && !trigger.contains(t)) close(false);
  };
  const open = (): void => {
    if (isOpen()) return;
    render();
    pop.showPopover();
    place();
    trigger.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', onPointer, true);
    addEventListener('resize', place);
    addEventListener('scroll', place, true);
    radios.find((r) => r.tabIndex === 0)?.focus({ preventScroll: true });
  };
  function close(restoreFocus: boolean): void {
    if (!isOpen()) return;
    pop.hidePopover();
    trigger.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', onPointer, true);
    removeEventListener('resize', place);
    removeEventListener('scroll', place, true);
    if (restoreFocus) trigger.focus();
  }

  trigger.addEventListener('click', () => (isOpen() ? close(true) : open()));
  radios.forEach((r, i) => {
    r.addEventListener('click', () => {
      pick(i);
      close(true);
    });
  });
  group.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const from = radios.indexOf(document.activeElement as HTMLButtonElement);
    if (from < 0) return;
    const n = radios.length;
    let to: number;
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') to = (from + 1) % n;
    else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') to = (from - 1 + n) % n;
    else if (e.key === 'Home') to = 0;
    else if (e.key === 'End') to = n - 1;
    else return;
    e.preventDefault();
    pick(to);
    radios[to]!.focus();
  });
  const onEscape = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || !isOpen()) return;
    e.preventDefault();
    e.stopPropagation(); // the page's own Escape handling (if any) is not for this
    close(true);
  };
  pop.addEventListener('keydown', onEscape);
  trigger.addEventListener('keydown', onEscape);
  // Tab (or a click) moved focus out of both the popover and its button: close, focus stays where it went
  pop.addEventListener('focusout', (e) => {
    const next = e.relatedTarget as Node | null;
    if (next && !pop.contains(next) && !trigger.contains(next)) close(false);
  });
  phone.addEventListener('change', () => close(false));
  addEventListener('storage', (e) => {
    if (e.key !== KEY) return;
    let v: string | null = null;
    try {
      v = localStorage.getItem(KEY);
    } catch {
      /* blocked */
    }
    applyAccent(isAccent(v) ? v : DEFAULT_ACCENT, false);
    render();
  });
  render();
}
