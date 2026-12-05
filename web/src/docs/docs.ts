/**
 * Docs pages (docs/DESIGN.md §9): the playground's shell, theme and inspector panel, plus what only the docs need.
 * The page itself (shell, chapters, "On this page", sources) is built into the HTML by src/docs/build.ts; this script
 * adds behaviour only, and the text reads the same without it.
 *
 *  - theme and accent (theme.ts, the same storage keys as the playground: the choice is shared), the rail's
 *    collapse and its "[" key (ui/shell.ts); a long book's chapter list opens scrolled to the page's chapter
 *  - the panel: the top bar's toggle opens and closes it (khmerophon.docs.panel; the inline script after the panel
 *    applied the stored choice before the first paint), its edge drags wider or narrower (ui/resize.ts,
 *    khmerophon.panelWidth, shared with the playground); below 1024px it is a section after the text, and the toggle
 *    opens it and scrolls to it, as in the playground
 *  - the part in view: "On this page" marks it and the Sources group shows its sources and code paths
 *  - learning guide: "done" ticks (khmerophon.learn.done), in the rail, the cover's list and its progress bar
 *
 * Imports of the playground's modules resolve to the docs' own copies (build.ts), so the app's chunks stay as they are.
 */
import './docs.css';
import { initThemeToggle } from '../theme';
import { initPanelResize } from '../ui/resize';
import { initShell } from '../ui/shell';
import { initProgress } from './progress';

const PANEL_KEY = 'khmerophon.docs.panel';
const wide = matchMedia('(min-width: 1024px)');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');

initThemeToggle(document.getElementById('theme') as HTMLButtonElement);
initShell();
initProgress();
showCurrentChapter();

const panel = document.getElementById('panel');
if (panel instanceof HTMLDetailsElement) {
  initPanel(panel);
  initPanelResize(panel);
  // the playground's splitter names its own panel; here it sizes "On this page"
  panel.parentElement?.querySelector('.panel-resizer')?.setAttribute('aria-label', 'Side panel width');
  initSpy();
}

/** A long book: scroll the rail's chapter list so the page's own chapter is in view (the list scrolls, not the page). */
function showCurrentChapter(): void {
  const nav = document.querySelector<HTMLElement>('.rail-nav');
  const cur = nav?.querySelector<HTMLElement>('.rail-chapters [aria-current="page"]');
  if (!nav || !cur || nav.scrollHeight <= nav.clientHeight) return;
  const n = nav.getBoundingClientRect();
  const r = cur.getBoundingClientRect();
  if (r.top < n.top || r.bottom > n.bottom) nav.scrollTop += r.top - n.top - (n.height - r.height) / 2;
}

function initPanel(details: HTMLDetailsElement): void {
  const toggle = document.getElementById('panel-toggle');
  const sync = (): void => { toggle?.setAttribute('aria-expanded', String(details.open)); };
  details.addEventListener('toggle', () => {
    try { localStorage.setItem(PANEL_KEY, details.open ? 'open' : 'closed'); } catch { /* storage blocked */ }
    sync();
  });
  toggle?.addEventListener('click', () => {
    details.open = !details.open;
    if (details.open && !wide.matches) details.scrollIntoView({ block: 'start', behavior: reduced.matches ? 'auto' : 'smooth' });
  });
  sync();
}

/** The part of the page in view: the last heading above a line 30% down the window (the end of the page: the last). */
function initSpy(): void {
  const links = [...document.querySelectorAll<HTMLAnchorElement>('#docs-toc a[data-sec]')];
  const targets = links.map((a) => document.getElementById(decodeURIComponent(a.hash.slice(1))));
  const blocks = [...document.querySelectorAll<HTMLElement>('#docs-src .docs-src')];
  const meta = document.getElementById('docs-src-meta');
  if (!links.length || targets.some((t) => !t)) return;
  document.documentElement.classList.add('docs-spy'); // CSS: only the part in view's sources are shown
  if (meta) meta.textContent = 'part in view';
  let current = -1;
  const show = (i: number): void => {
    if (i === current) return;
    current = i;
    links.forEach((a, j) => {
      if (j === i) a.setAttribute('aria-current', 'location');
      else a.removeAttribute('aria-current');
    });
    blocks.forEach((b, j) => b.classList.toggle('in-view', j === i));
  };
  const scroller = (): Element => document.querySelector('.work-col') as Element;
  const atEnd = (): boolean => {
    const s = scroller();
    const own = s.scrollHeight > s.clientHeight + 1 && getComputedStyle(s).overflowY !== 'visible';
    return own ? s.scrollTop + s.clientHeight >= s.scrollHeight - 2
      : window.scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
  };
  let frame = 0;
  const update = (): void => {
    frame = 0;
    const line = innerHeight * 0.3;
    let i = 0;
    targets.forEach((t, j) => { if (j > 0 && t!.getBoundingClientRect().top <= line) i = j; });
    if (atEnd() && targets.length > 1 && targets[targets.length - 1]!.getBoundingClientRect().top < innerHeight) i = targets.length - 1;
    show(i);
  };
  const queue = (): void => { if (!frame) frame = requestAnimationFrame(update); };
  document.addEventListener('scroll', queue, { capture: true, passive: true }); // whichever box scrolls (§5 layouts)
  addEventListener('resize', queue);
  addEventListener('hashchange', queue);
  update();
}
