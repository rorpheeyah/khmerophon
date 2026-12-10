/**
 * App shell (docs/DESIGN.md §5): the rail collapses to icons with its foot button or the "[" key, and the choice
 * is kept in this browser (localStorage khmerophon.rail). Under 1024px it is always collapsed and has no toggle.
 * The page's <head> applies a stored "collapsed" before first paint (data-rail on <html>).
 */
import { swapIcon } from './icon-dom';

const KEY = 'khmerophon.rail';

function typingTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  return t.isContentEditable || t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement;
}

function overlayOpen(): boolean {
  if (document.querySelector('dialog[open]')) return true;
  try {
    return document.querySelector(':popover-open') !== null;
  } catch {
    return false; // a browser without the popover API has no open popover
  }
}

export function initShell(): void {
  const root = document.documentElement;
  const toggle = document.getElementById('rail-toggle') as HTMLButtonElement | null;
  const narrow = matchMedia('(max-width: 1023px)');
  // collapsed, a nav item's name is its tooltip (it is always its accessible name: the label stays in the DOM)
  const named = [...document.querySelectorAll<HTMLElement>('.rail-nav .rail-item, #rail-toggle')];

  const render = (): void => {
    const pref = root.dataset['rail'] === 'collapsed';
    const collapsed = pref || narrow.matches;
    if (toggle) {
      swapIcon(toggle, pref ? 'panel-left-open' : 'panel-left-close');
      toggle.querySelector('.rail-label')!.textContent = pref ? 'Expand' : 'Collapse';
      toggle.setAttribute('aria-expanded', String(!pref));
    }
    for (const el of named) {
      const label = el.querySelector('.rail-label')?.textContent ?? '';
      if (collapsed) el.title = `${label}${el === toggle ? ' ([)' : ''}`;
      else el.removeAttribute('title');
    }
  };
  const flip = (): void => {
    const collapse = root.dataset['rail'] !== 'collapsed';
    if (collapse) root.dataset['rail'] = 'collapsed';
    else delete root.dataset['rail'];
    try {
      if (collapse) localStorage.setItem(KEY, 'collapsed');
      else localStorage.removeItem(KEY);
    } catch {
      /* storage blocked: the choice lasts for this page only */
    }
    render();
  };

  toggle?.addEventListener('click', flip);
  document.addEventListener('keydown', (e) => {
    if (e.key !== '[' || e.ctrlKey || e.metaKey || e.altKey || e.isComposing || narrow.matches) return;
    if (typingTarget(e.target)) return; // "[" typed into the Romanized Khmer field stays a character
    if (overlayOpen()) return; // the shortcut help or the accent picker is open: the key is not for the page behind
    e.preventDefault();
    flip();
  });
  narrow.addEventListener('change', render);
  render();
}
