/**
 * Appearance controls in the rail foot (docs/DESIGN.md §2, §5): the theme button and, when the page has one, the
 * accent picker (#accent, ui/accent.ts).
 *
 * Theme: light or dark, always set on <html data-theme>. With no stored choice it is the system's preference and
 * follows it; the button flips Light <-> Dark and stores the choice in this browser (localStorage khmerophon.theme).
 * The inline script in the <head> of playground/index.html (and of the landing page, index.html) applies it before first paint.
 */
import { initAccentPicker } from './ui/accent';
import { iconNode } from './ui/icon-dom';
import type { IconName } from './ui/icons';

const KEY = 'khmerophon.theme';
type Theme = 'light' | 'dark';
const LABEL: Record<Theme, string> = { light: 'Light', dark: 'Dark' };
const ICON: Record<Theme, IconName> = { light: 'sun', dark: 'moon' };
const darkQuery = matchMedia('(prefers-color-scheme: dark)');

const isTheme = (v: unknown): v is Theme => v === 'light' || v === 'dark';
const systemTheme = (): Theme => (darkQuery.matches ? 'dark' : 'light');

function stored(): Theme | null {
  try {
    const v = localStorage.getItem(KEY);
    return isTheme(v) ? v : null;
  } catch {
    return null; // storage blocked: the choice lasts for this page only
  }
}

function current(): Theme {
  const t = document.documentElement.dataset['theme'];
  return isTheme(t) ? t : systemTheme();
}

/** The phone browser's bar takes the page colour of the theme in use, not only the system's. */
function syncThemeColor(): void {
  const bg = getComputedStyle(document.body).backgroundColor;
  for (const m of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) m.content = bg;
}

function apply(t: Theme): void {
  document.documentElement.dataset['theme'] = t;
  syncThemeColor();
}

/** Wire the theme button (icon + "Light" / "Dark", the theme in use) and the accent picker next to it. */
export function initThemeToggle(button: HTMLButtonElement): void {
  const render = (): void => {
    const t = current();
    const next = t === 'light' ? 'dark' : 'light';
    const label = document.createElement('span');
    label.className = 'rail-label';
    label.textContent = LABEL[t];
    // "Light theme": the word says what the button sets; hidden with the label when the rail is icons only
    const suffix = document.createElement('span');
    suffix.className = 'rail-suffix';
    suffix.setAttribute('aria-hidden', 'true');
    suffix.textContent = 'theme';
    button.replaceChildren(iconNode(ICON[t]), label, suffix);
    button.setAttribute('aria-label', `${LABEL[t]} theme`); // the words on screen (WCAG 2.5.3 label in name)
    button.title = `Switch to ${LABEL[next].toLowerCase()} theme`;
  };
  button.addEventListener('click', () => {
    const next: Theme = current() === 'light' ? 'dark' : 'light';
    try {
      localStorage.setItem(KEY, next);
    } catch {
      /* storage blocked: the choice lasts for this page only */
    }
    apply(next);
    render();
  });
  // no stored choice: follow the system while the page is open
  darkQuery.addEventListener('change', () => {
    if (stored()) return;
    apply(systemTheme());
    render();
  });
  // a choice made in another tab of this site
  addEventListener('storage', (e) => {
    if (e.key !== KEY) return;
    apply(stored() ?? systemTheme());
    render();
  });
  apply(stored() ?? current()); // the <head> script already did this unless storage was blocked
  render();

  const accent = document.getElementById('accent');
  if (accent instanceof HTMLButtonElement) initAccentPicker(accent);
}
