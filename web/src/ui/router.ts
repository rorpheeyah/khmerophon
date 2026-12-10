/**
 * Views of the one page (playground/index.html): Playground (the default, URL without a hash), Parity check (#parity),
 * Eval data (#collect), Licences (#licences) and A/B engines (#ab, reached from the experiment panel).
 * Switching is client-side, so the page, its engine worker and the loaded model stay alive: no reload, no second
 * model load. Rail links to this page are handled here (plain clicks only: Ctrl/Cmd/Shift/middle click still open a
 * new tab or window, which is a new page with its own model). Back and forward follow the views. Old links to
 * parity.html land here too: that page is a redirect to playground/#parity (query kept, e.g. ?manual=1 for the test scripts).
 *
 * Other hashes (the skip link's #main) are not views and leave the view as it is; their history entries remember
 * the view they were made in, so Back and forward always land in the right one.
 */
export type View = 'playground' | 'parity' | 'collect' | 'licences' | 'ab';

interface ViewText { title: string; name: string; desc: string; skip: string }
const TEXT: Record<View, ViewText> = {
  playground: { title: 'Khmerophon playground', name: 'Playground', desc: 'Romanized Khmer to Khmer script, in this browser',
    skip: 'Skip to the playground' },
  parity: { title: 'Khmerophon parity check', name: 'Parity check',
    desc: 'The eval files typed into the browser engine, like tools/model/eval.py', skip: 'Skip to the results' },
  collect: { title: 'Khmerophon eval data', name: 'Eval data', desc: 'Write real eval rows, download them as TSV',
    skip: 'Skip to the eval rows' },
  licences: { title: 'Khmerophon licences', name: 'Licences', desc: 'What this site ships, and under which licence',
    skip: 'Skip to the licences' },
  ab: { title: 'Khmerophon A/B engines', name: 'A/B engines', desc: 'One input, two engines and models, side by side',
    skip: 'Skip to the comparison' },
};

/** Every history entry of this page remembers its view (also entries made by other hashes, like the skip link's). */
interface ViewState { khView?: View }
const stateView = (): View | undefined => (history.state as ViewState | null)?.khView;

/** The view a URL asks for; null = not a view (keep the current one). */
export function viewOf(url: URL): View | null {
  if (/\/parity\.html$/.test(url.pathname)) return 'parity';
  const h = url.hash.replace(/^#\/?/, '');
  if (h === 'parity') return 'parity';
  if (h === 'collect') return 'collect';
  if (h === 'licences') return 'licences';
  if (h === 'ab') return 'ab';
  if (h === '' || h === 'playground') return 'playground';
  return null;
}

function urlFor(v: View): string {
  return `${location.pathname}${location.search}${v === 'playground' ? '' : `#${v}`}`;
}

export interface Router {
  readonly view: View;
  go(v: View, opts?: { replace?: boolean; focus?: boolean }): void;
}

/** `onView` runs for the first view right away, then on every switch. */
export function startRouter(onView: (v: View) => void): Router {
  const page = location.pathname;
  let current: View = stateView() ?? viewOf(new URL(location.href)) ?? 'playground'; // a reload keeps the entry's view

  const apply = (v: View, focus: boolean): void => {
    if (v !== 'playground') {
      // a dialog opened in the playground (the shortcut help) would stay open, hidden with its view; a modal one
      // would leave the page inert. Close it with its view.
      for (const d of document.querySelectorAll<HTMLDialogElement>('.shell-main dialog[open]')) d.close();
    }
    current = v;
    const t = TEXT[v];
    document.body.dataset['view'] = v;
    document.title = t.title;
    const name = document.querySelector('.topbar-name');
    const desc = document.querySelector('.topbar-desc');
    const skip = document.querySelector('.skip-link');
    if (name) name.textContent = t.name;
    if (desc) desc.textContent = t.desc;
    if (skip) skip.textContent = t.skip;
    for (const a of document.querySelectorAll<HTMLAnchorElement>('.rail-nav a.rail-item')) {
      const on = viewOf(new URL(a.href)) === v;
      a.classList.toggle('active', on);
      if (on) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    onView(v);
    if (focus) {
      // keyboard and screen reader users land in the new view; a fine pointer types right away in the playground
      const sing = document.getElementById('sing');
      if (v === 'playground' && sing && matchMedia('(pointer: fine)').matches) sing.focus({ preventScroll: true });
      else document.getElementById('main')?.focus({ preventScroll: true });
    }
  };

  const router: Router = {
    get view() { return current; },
    go(v, opts = {}) {
      if (v === current && !opts.replace) return;
      const url = urlFor(v);
      const state: ViewState = { khView: v };
      if (opts.replace) history.replaceState(state, '', url);
      else history.pushState(state, '', url);
      apply(v, opts.focus ?? false);
    },
  };

  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as Element | null)?.closest?.('a[href]');
    if (!(a instanceof HTMLAnchorElement) || (a.target && a.target !== '_self') || a.hasAttribute('download')) return;
    const url = new URL(a.href);
    if (url.origin !== location.origin) return;
    const samePage = url.pathname === page || (url.pathname.endsWith('/') && page === `${url.pathname}index.html`)
      || /\/parity\.html$/.test(url.pathname);
    const v = samePage ? viewOf(url) : null;
    if (!v) return; // another page, or a hash that is not a view (#main): the browser does it
    e.preventDefault();
    if (v === current) { // already here: just put the focus in the view
      apply(v, true);
      return;
    }
    router.go(v, { focus: true });
  });
  const follow = (): void => {
    const v = stateView() ?? viewOf(new URL(location.href));
    if (!v) { // a new entry for a hash that is not a view (#main): it belongs to the view it was made in
      history.replaceState({ ...(history.state as object | null), khView: current } satisfies ViewState, '');
      return;
    }
    if (v !== current) apply(v, false);
  };
  window.addEventListener('popstate', follow);
  window.addEventListener('hashchange', follow);

  // the first entry remembers its view too; a plain "#/parity" becomes "#parity" (and "#/licences" "#licences")
  const asked = viewOf(new URL(location.href));
  const first = asked && asked !== 'playground' && location.hash !== `#${asked}` ? urlFor(asked) : location.href;
  history.replaceState({ ...(history.state as object | null), khView: current } satisfies ViewState, '', first);
  apply(current, false);
  return router;
}
