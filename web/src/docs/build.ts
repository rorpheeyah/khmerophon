/**
 * The docs pages (docs/DESIGN.md §9), built into the same site as the playground: one Vite plugin, used by
 * vite.config.ts. Plain strings: no DOM and no Node API here (file reads come in through `readFile`), so both
 * tsconfigs check it. vite.config.ts also hands in books.ts and icons.ts: imported here they would need a file
 * extension (Vite's native config loader) that the app's tsconfig refuses, so this file imports their types only.
 *
 *  - Inputs: every page in books.ts (web/docs/index.html, web/docs/<book>/<file>) becomes a page of the build.
 *  - Shell: a source page holds only its text, `<article class="prose">…</article>` (moved from docs/book/). The
 *    plugin wraps it in the playground's shell (docs/DESIGN.md §5): the rail (brand mark, Docs / books / Playground,
 *    the book's chapters, theme, accent, collapse), the top bar (page name, panel toggle), the main column and the
 *    inspector panel (On this page + the sources and code paths of each section), the next / previous links and the
 *    book's footer, the <head> (favicon, theme before first paint) and the module script src/docs/docs.ts. It runs
 *    before khmerophon-icons, so the shell's `<i data-icon>` / `<i data-brand>` are inlined like everywhere else.
 *    Headings get ids (kept when the text has them), so "On this page" works without a script.
 *  - Icons: `<i data-icon="…">` with a name from src/docs/icons.ts becomes its SVG on any page (static only).
 *  - Own copies: the docs script reuses the playground's modules (theme.ts, ui/shell.ts, ui/resize.ts and what they
 *    import). Imported plainly, the bundler would move them into a chunk shared with the playground and change the
 *    app's files; so imports made from src/docs/ resolve to a copy of the module (`?docs`), and the app's own
 *    stylesheets they import resolve to nothing (src/docs/docs.css @imports them). The app's output stays as it was.
 *  - Offline copy: docsOnlyFiles lists what only the docs use (their pages, script and stylesheet); vite.config.ts
 *    leaves those out of the service worker's precache. A visited docs page is cached by the browser as usual.
 */
import type { Plugin } from 'vite';
import type * as Site from './books.ts';
import type { DocsBook, DocsPage } from './books.ts';
import type * as Icons from './icons.ts';

export interface DocsOptions {
  /** web/, absolute */
  root: string;
  /** reads a source file as UTF-8 (the app modules the docs bundle takes its own copies of) */
  readFile: (path: string) => string;
  /** src/docs/books.ts: the books and their pages */
  site: typeof Site;
  /** src/docs/icons.ts: the glyphs only the docs use */
  icons: typeof Icons;
}

/** dist/ paths only the docs pages use, filled when the bundle is written (vite.config.ts: not precached). */
export const docsOnlyFiles = new Set<string>();

const COPY = '?docs';
const NOOP = '\0khmerophon-docs-noop';
const posix = (p: string): string => p.replace(/\\/g, '/');
const clean = (id: string): string => id.split('?')[0]!;

/** Text of an HTML fragment: tags out, entities kept (it goes back into HTML), whitespace folded. */
const text = (html: string): string => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const slug = (html: string): string => text(html).toLowerCase().replace(/&[a-z0-9#]+;/g, ' ')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const attr = (s: string): string => s.replace(/&(?![a-z0-9#]+;)/g, '&amp;').replace(/"/g, '&quot;');

/** A repository path or file name in a <code> or a sources line ("web/src/engine2/search.ts", "README.md"). */
const PATH_IN_TEXT = /(?:^|[\s(>"'`])((?:\.github|android|brand|docs|models|scripts|tools|web)\/[\w.@*/-]*[\w*/])/g;
const isPath = (s: string): boolean => /^(?:\.github|android|brand|docs|models|scripts|tools|web)\/\S+$/.test(s)
  || /^[\w.-]+\.(?:md|py|sh|ts|mjs|js|json|tsv|yml|kt|css|html|txt)$/.test(s);

interface Section { id: string; title: string; sources: string[]; paths: string[] }

/** Ids on the h1 and every h2, the article cut into sections at its h2s, each with its sources and code paths. */
function readArticle(article: string): { html: string; sections: Section[] } {
  const used = new Set<string>();
  for (const m of article.matchAll(/\bid="([^"]+)"/g)) used.add(m[1]!);
  const unique = (want: string, n: number): string => {
    let id = want || `section-${n}`;
    for (let i = 2; used.has(id); i++) id = `${want || `section-${n}`}-${i}`;
    used.add(id);
    return id;
  };
  let h1Title = '';
  let html = article.replace(/<h1\b([^>]*)>([\s\S]*?)<\/h1>/, (_, attrs: string, inner: string) => {
    h1Title = text(inner);
    if (/\bid="/.test(attrs)) return `<h1${attrs}>${inner}</h1>`;
    return `<h1 id="${unique('page-title', 0)}"${attrs}>${inner}</h1>`;
  });
  const h1Id = /<h1\b[^>]*\bid="([^"]+)"/.exec(html)?.[1] ?? 'page-title';
  const heads: { id: string; title: string; at: number }[] = [];
  let n = 0;
  html = html.replace(/<h2\b([^>]*)>([\s\S]*?)<\/h2>/g, (_, attrs: string, inner: string) => {
    n++;
    const has = /\bid="([^"]+)"/.exec(attrs)?.[1];
    const id = has ?? unique(slug(inner), n);
    heads.push({ id, title: text(inner), at: -1 });
    return has ? `<h2${attrs}>${inner}</h2>` : `<h2 id="${id}"${attrs}>${inner}</h2>`;
  });
  // section i runs from its h2 to the next one; section 0 is the text before the first h2
  const starts = [...html.matchAll(/<h2\b/g)].map((m) => m.index!);
  const bounds = [0, ...starts, html.length];
  const sections: Section[] = [];
  for (let i = 0; i < bounds.length - 1; i++) {
    const part = html.slice(bounds[i], bounds[i + 1]);
    const sources = [...part.matchAll(/<(p|span) class="src">([\s\S]*?)<\/\1>/g)].map((m) => m[2]!.trim());
    const paths: string[] = [];
    const add = (p: string): void => { if (!paths.includes(p)) paths.push(p); };
    for (const m of part.matchAll(/<code>([^<]+)<\/code>/g)) if (isPath(m[1]!.trim())) add(m[1]!.trim());
    for (const s of sources) for (const m of text(s).matchAll(PATH_IN_TEXT)) add(m[1]!);
    const head = i === 0 ? { id: h1Id, title: h1Title } : heads[i - 1]!;
    sections.push({ id: head.id, title: head.title, sources, paths });
  }
  return { html, sections };
}

interface Where { rel: string; book: DocsBook | null; index: number }

/** The page's place: "index.html" = the hub; "<book>/<file>" = that book's page. */
function where(site: typeof Site, rel: string): Where | null {
  if (rel === 'index.html') return { rel, book: null, index: -1 };
  const [id, file, extra] = rel.split('/');
  const book = site.BOOKS.find((b) => b.id === id);
  const index = book && !extra ? book.pages.findIndex((p) => p.file === file) : -1;
  return book && index >= 0 ? { rel, book, index } : null;
}

const pageHref = (p: DocsPage): string => (p.file === 'index.html' ? './' : p.file);
/** "page 4 of 8", "chapter 7 of 12" (the guide counts from chapter 0), "glossary", or "13 chapters" on a cover. */
const count = (book: DocsBook, page: DocsPage): string => {
  const nums = book.pages.map((p) => p.num ?? '').filter((n) => /^\d+$/.test(n));
  if (page.num && /^\d+$/.test(page.num)) return `${book.unit} ${Number(page.num)} of ${Math.max(...nums.map(Number))}`;
  return page.num ? page.title.toLowerCase() : `${nums.length} ${book.unit}s`;
};

const HEAD_SCRIPT = "try{var d=document.documentElement,s=localStorage,t=s.getItem('khmerophon.theme'),a=s.getItem('khmerophon.accent');d.dataset.theme=t==='light'||t==='dark'?t:matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';if(a&&/^[a-z]+$/.test(a))d.dataset.accent=a;if(s.getItem('khmerophon.rail')==='collapsed')d.dataset.rail='collapsed';var w=s.getItem('khmerophon.panelWidth');if(/^\\d{3}$/.test(w))d.style.setProperty('--inspector-width',w+'px')}catch(e){}";
/** Right after the panel: open on wide screens unless closed by the viewer, closed on narrow ones (as the playground). */
const PANEL_SCRIPT = "try{var p=document.getElementById('panel'),v=localStorage.getItem('khmerophon.docs.panel');p.open=v?v==='open':matchMedia('(min-width: 1024px)').matches}catch(e){}";

/** The whole page: the shell around the source's article. */
function renderPage(site: typeof Site, w: Where, article: string): string {
  const book = w.book;
  const page = book ? book.pages[w.index]! : null;
  const toDocs = book ? '../' : './';
  const toSite = `${toDocs}../`;
  const title = page ? `${page.title} · ${book!.title} · Khmerophon` : 'Khmerophon docs';
  const description = book ? book.summary : site.HUB.summary;
  const { html, sections } = readArticle(article);

  const navItem = (href: string, icon: string, label: string, state: 'page' | 'book' | ''): string =>
    `<li><a class="rail-item${state === 'page' ? ' active' : state === 'book' ? ' in-book' : ''}" href="${href}"${state === 'page' ? ' aria-current="page"' : ''}>`
    + `<i data-icon="${icon}"></i><span class="rail-label">${label}</span></a></li>`;
  const chapterLink = (b: DocsBook, p: DocsPage, cls: string): string => {
    const current = p === page;
    const done = b.id === 'learn' && p.num ? ` data-ch="${p.num}"` : '';
    return `<li><a class="${cls}${current ? ' active' : ''}" href="${pageHref(p)}"${current ? ' aria-current="page"' : ''}${done}>`
      + `<span class="rail-num" aria-hidden="true">${p.num ?? '·'}</span><span class="rail-label">${attr(p.title)}</span>`
      + (done ? '<span class="rail-done" hidden><i data-icon="check"></i><span class="sr-only">done</span></span>' : '')
      + '</a></li>';
  };
  const chapters = book ? book.pages.map((p) => chapterLink(book, p, 'rail-item')).join('\n            ') : '';

  const rail = `<aside class="rail" id="rail" aria-label="Khmerophon">
        <a class="rail-home" href="${toSite}" aria-label="Khmerophon, home">
          <i data-brand="khmerophon-icon-mono"></i>
          <span class="wordmark">Khmerophon</span>
        </a>
        <nav class="rail-nav" aria-label="Docs">
          <ul>
            ${navItem(toDocs, 'book-open', 'Docs', book ? '' : 'page')}
            ${site.BOOKS.map((b) => navItem(`${toDocs}${b.id}/`, b.icon, b.title, b === book ? 'book' : '')).join('\n            ')}
            ${navItem(`${toSite}playground/`, 'keyboard', 'Playground', '')}
          </ul>${book ? `
          <p class="label rail-group" id="rail-chapters">${book.title}</p>
          <ol class="rail-chapters" aria-labelledby="rail-chapters">
            ${chapters}
          </ol>` : ''}
        </nav>
        <div class="rail-foot">
          <button class="rail-item" id="theme" type="button"><i data-icon="sun"></i><span class="rail-label">Light</span><span class="rail-suffix" aria-hidden="true">theme</span></button>
          <button class="rail-item" id="accent" type="button"><span class="accent-dot" aria-hidden="true"></span><span class="rail-label">Blue</span><span class="rail-suffix" aria-hidden="true">accent</span></button>
          <button class="rail-item rail-toggle" id="rail-toggle" type="button" aria-controls="rail" aria-expanded="true" aria-keyshortcuts="["><i data-icon="panel-left-close"></i><span class="rail-label">Collapse</span><kbd class="rail-kbd" aria-hidden="true">[</kbd></button>
        </div>
      </aside>`;

  const topbar = `<header class="topbar">
        <div class="topbar-heading">
          <p class="topbar-name">${page ? attr(page.title) : site.HUB.title}</p>
          <p class="topbar-desc">${book ? `${book.title} · ${count(book, page!)}` : 'Project report and learning guide'}</p>
        </div>${book ? `
        <div class="topbar-actions">
          <button class="btn ghost icon-btn" id="panel-toggle" type="button" aria-controls="panel" aria-expanded="false" aria-label="Page panel" title="Page panel"><i data-icon="panel-right"></i></button>
        </div>` : ''}
      </header>`;

  // phones: the rail has no room for the chapters, so they open from a card above the text
  const phoneChapters = book ? `<details class="panel-sec docs-chapters">
              <summary><h2><i data-icon="list"></i><span>${book.title}</span> <span class="meta">${count(book, page!)}</span></h2><i data-icon="chevron-down" class="chevron"></i></summary>
              <ol class="docs-toc">
                ${book.pages.map((p) => chapterLink(book, p, 'docs-toc-link')).join('\n                ')}
              </ol>
            </details>` : '';

  const prev = book && w.index > 0 ? book.pages[w.index - 1]! : null;
  const next = book && w.index < book.pages.length - 1 ? book.pages[w.index + 1]! : null;
  const pager = book ? `<nav class="docs-pager" aria-label="Previous and next ${book.unit}">
              ${prev ? `<a class="docs-pager-link prev" href="${pageHref(prev)}" rel="prev"><span class="label">Previous</span><span class="docs-pager-title"><i data-icon="arrow-left"></i>${attr(prev.title)}</span></a>` : '<span></span>'}
              ${next ? `<a class="docs-pager-link next" href="${pageHref(next)}" rel="next"><span class="label">Next</span><span class="docs-pager-title">${attr(next.title)}<i data-icon="arrow-right"></i></span></a>` : ''}
            </nav>
            <footer class="docs-foot">
              ${book.foot}
            </footer>` : '';

  const toc = sections.map((s, i) => `<li><a class="docs-toc-link" href="#${s.id}" data-sec="${i}">${s.title || 'Top'}</a></li>`).join('\n                    ');
  const sources = sections.map((s, i) => `<div class="docs-src" data-sec="${i}">
                    <p class="docs-src-head">${s.title || 'Top'}</p>${s.sources.length ? `
                    <ul class="docs-src-list">${s.sources.map((x) => `<li>${x}</li>`).join('')}</ul>` : ''}${s.paths.length ? `
                    <p class="label">Code paths</p>
                    <ul class="docs-paths">${s.paths.map((x) => `<li><code>${x}</code></li>`).join('')}</ul>` : ''}${s.sources.length || s.paths.length ? '' : `
                    <p class="docs-src-none">No sources or code paths in this section.</p>`}
                  </div>`).join('\n                  ');
  const panel = book ? `
        <details id="panel" class="panel docs-panel" open>
          <summary>
            <i data-icon="chevron-down" class="chevron"></i>
            <span class="summary-title">On this page</span>
          </summary>
          <div class="panel-body">
            <details class="panel-sec" data-group="toc" open>
              <summary><h2><i data-icon="list"></i><span>On this page</span> <span class="meta">${sections.length} ${sections.length === 1 ? 'part' : 'parts'}</span></h2><i data-icon="chevron-down" class="chevron"></i></summary>
              <div class="sec-body">
                <ol class="docs-toc" id="docs-toc">
                    ${toc}
                </ol>
              </div>
            </details>
            <details class="panel-sec" data-group="sources" open>
              <summary><h2><i data-icon="file-code"></i><span>Sources</span> <span class="meta" id="docs-src-meta">by part</span></h2><i data-icon="chevron-down" class="chevron"></i></summary>
              <div class="sec-body" id="docs-src">
                  ${sources}
              </div>
            </details>
          </div>
        </details>
        <script>${PANEL_SCRIPT}</script>` : '';

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="referrer" content="no-referrer" />
    <meta name="description" content="${attr(description)}" />
    <meta name="color-scheme" content="light dark" />
    <meta name="theme-color" content="#f6f7f9" media="(prefers-color-scheme: light)" />
    <meta name="theme-color" content="#121418" media="(prefers-color-scheme: dark)" />
    <title>${title}</title>
    <link rel="icon" type="image/svg+xml" href="${toSite}../brand/icons/svg/khmerophon-icon.svg" />
    <script>${HEAD_SCRIPT}</script>
  </head>
  <body class="docs" data-docs="${book ? book.id : 'hub'}">
    <div class="shell">
      <a class="skip-link" href="#main">Skip to the text</a>

      ${rail}

      ${topbar}

      <main id="main" class="shell-main" tabindex="-1">
        <div class="work-col">
          <div class="docs-col">
            ${phoneChapters}
            ${html}
            ${pager}
          </div>
        </div>${panel}
      </main>

      <footer class="statusbar" aria-label="Status">
        <div class="sb-cell"><span class="sb-item meta">${book ? book.snapshot : `${site.BOOKS.length} books`}</span></div>
        <div class="sb-fill"></div>
        <div class="sb-cell sb-end"><p class="sb-item credits"><a href="${toSite}playground/#licences">Licences</a></p></div>
      </footer>
    </div>
    <script type="module" src="/src/docs/docs.ts"></script>
  </body>
</html>
`;
}

export function docsPages(opts: DocsOptions): Plugin {
  const root = posix(opts.root).replace(/\/$/, '');
  const docsDir = `${root}/docs/`;
  const appSrc = `${root}/src/`;
  const docsSrc = `${root}/src/docs/`;
  const { isDocsIcon, docsIconSvg } = opts.icons;
  const withIcons = (html: string): string => html.replace(/<i data-icon="([a-z-]+)"(?: class="([^"]*)")?><\/i>/g,
    (m, name: string, cls?: string) => (isDocsIcon(name) ? docsIconSvg(name, cls ?? '') : m));
  const fromDocs = (importer: string): boolean => importer.endsWith(COPY) || posix(clean(importer)).startsWith(docsSrc);
  return {
    name: 'khmerophon-docs',
    config() {
      const input = Object.fromEntries(opts.site.docsPaths().map((p) => [`docs/${p.replace(/\.html$/, '')}`, `${docsDir}${p}`]));
      return { build: { rolldownOptions: { input } } };
    },
    resolveId: {
      order: 'pre',
      async handler(source, importer, options) {
        // Vite adds its modulepreload polyfill to every page's script. Shared by the app and the docs it would become
        // a chunk of its own and change the app's chunks; the docs load one chunk and preload nothing, so none here.
        if (source === 'vite/modulepreload-polyfill' && importer && posix(clean(importer)).startsWith(docsDir)) return NOOP;
        if (!importer || !fromDocs(importer)) return null;
        const r = await this.resolve(source, clean(importer), { ...options, skipSelf: true });
        if (!r || r.external) return r;
        const id = posix(r.id);
        if (id.includes('?') || id.startsWith('\0') || !id.startsWith(appSrc) || id.startsWith(docsSrc)) return r;
        if (id.endsWith('.css')) return NOOP; // docs.css @imports the app's stylesheets itself
        return `${r.id}${COPY}`;
      },
    },
    load(id) {
      if (id === NOOP) return 'export {};';
      if (!id.endsWith(COPY)) return null;
      const file = clean(id);
      return { code: opts.readFile(file), moduleType: file.endsWith('.ts') ? 'ts' : 'js' };
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        // every page: the docs icons (static) before khmerophon-icons, which knows only src/ui/icons.ts
        html = withIcons(html);
        const file = posix(ctx.filename);
        if (!file.startsWith(docsDir)) return html;
        const w = where(opts.site, file.slice(docsDir.length));
        if (!w) throw new Error(`khmerophon-docs: ${ctx.path} is not in src/docs/books.ts`);
        const article = /<article\b[\s\S]*<\/article>/.exec(html)?.[0];
        if (!article) throw new Error(`khmerophon-docs: ${ctx.path} has no <article>`);
        return withIcons(renderPage(opts.site, w, article));
      },
    },
    buildStart() {
      docsOnlyFiles.clear();
    },
    writeBundle(_, bundle) {
      // a chunk is the docs' own when every module in it is: their script, the copies, the html entries' proxies
      const ours = (id: string): boolean => {
        const p = posix(id);
        return p === NOOP || p.endsWith(COPY) || clean(p).startsWith(docsSrc) || clean(p).startsWith(docsDir);
      };
      for (const out of Object.values(bundle)) {
        if (out.type === 'asset') {
          if (out.fileName.startsWith('docs/')) docsOnlyFiles.add(out.fileName);
          continue;
        }
        if (!out.moduleIds.length || !out.moduleIds.every(ours)) continue;
        docsOnlyFiles.add(out.fileName);
        const meta = (out as { viteMetadata?: { importedCss?: Set<string> } }).viteMetadata;
        for (const css of meta?.importedCss ?? []) docsOnlyFiles.add(css);
      }
    },
  };
}
