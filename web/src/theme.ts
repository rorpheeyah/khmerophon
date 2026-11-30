/**
 * Theme: system (default), light or dark. Stored in this browser only (localStorage), applied before
 * first paint by the inline script in each page's <head>.
 */
import { iconNode } from './ui/icon-dom';
import type { IconName } from './ui/icons';

const KEY = 'khmerophon.theme';
type Theme = 'system' | 'light' | 'dark';
const ORDER: Theme[] = ['system', 'light', 'dark'];
const LABEL: Record<Theme, string> = { system: 'Auto', light: 'Light', dark: 'Dark' };
const ICON: Record<Theme, IconName> = { system: 'monitor', light: 'sun', dark: 'moon' };

function current(): Theme {
  const t = document.documentElement.dataset['theme'];
  return t === 'light' || t === 'dark' ? t : 'system';
}

function apply(t: Theme): void {
  if (t === 'system') delete document.documentElement.dataset['theme'];
  else document.documentElement.dataset['theme'] = t;
  try {
    if (t === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, t);
  } catch {
    /* storage blocked: the choice lasts for this page only */
  }
}

/** Wire a button that cycles Auto -> Light -> Dark. It shows the current choice: icon + word (the rail's label). */
export function initThemeToggle(button: HTMLButtonElement): void {
  const render = (): void => {
    const t = current();
    const label = document.createElement('span');
    label.className = 'rail-label';
    label.textContent = LABEL[t];
    button.replaceChildren(iconNode(ICON[t]), label);
    button.title = `Theme: ${LABEL[t]} (click to change)`;
    button.setAttribute('aria-label', `Theme: ${LABEL[t]}`);
  };
  button.addEventListener('click', () => {
    apply(ORDER[(ORDER.indexOf(current()) + 1) % ORDER.length]!);
    render();
  });
  render();
}
