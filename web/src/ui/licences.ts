/**
 * The Licences view (playground/#licences): what this site ships and under which licence, one row per component
 * (src/ui/licences.json), then every full text, collapsible. scripts/licences.mjs checks the list against a build.
 *
 * Every text is a file of this site (web/public/licences/, public/fonts/licenses/, the model's NOTICE.txt), so the view
 * makes same-origin requests only and works offline (the service worker precaches every file of dist/). A text is
 * fetched the first time it is opened and shown as plain text (textContent): file text never goes through innerHTML.
 * The view is built once per page and kept, like the Parity check; switching views keeps the loaded model.
 */
import { KV_MODEL, MODEL_PINS, ORIGINAL_MODEL } from '../engine2/pins';
import { iconNode } from './icon-dom';
import data from './licences.json';

interface Text { title: string; file: string }
interface Component {
  id: string; name: string; version: string; versionNote?: string; licence: string;
  by: string; what: string; home?: string; texts: Text[];
}
/** The KV-cache export's entry only in a build that ships it (vite.config.ts KHMEROPHON_KV). */
const kvInBuild = Boolean(MODEL_PINS[KV_MODEL]?.inBuild);
/** The model a page starts with (vite.config.ts): the KV export when the build has it, unless KHMEROPHON_MODEL=original. */
declare const __KHMEROPHON_DEFAULT_MODEL__: 'kv' | 'original';
const components: Component[] = data.components.filter((c) => c.id !== KV_MODEL || kvInBuild);

/** Hook for the e2e test (scripts/e2e.mjs): the state of each full text. */
declare global {
  interface Window { khmerophonLicences?: { components: number; texts(): Record<string, string> } }
}

const urlOf = (file: string): string => new URL(`${import.meta.env.BASE_URL}${file}`, location.href).href;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, cls?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (cls) e.className = cls;
  return e;
}

/** A link to a file of this site, opened in a new tab so this page (and its model) stays. */
function fileLink(text: string, file: string): HTMLAnchorElement {
  const a = el('a', text);
  a.href = urlOf(file);
  a.target = '_blank';
  a.rel = 'noopener';
  return a;
}

/** A section like the Parity check's: label + mono meta in the head, then the body. Text-only head (DESIGN §6). */
function section(id: string, title: string, meta: string, body: Node[]): HTMLElement {
  const box = el('section', undefined, 'section');
  const head = el('div', undefined, 'section-head');
  const h = el('h2', title, 'label');
  h.id = id;
  head.append(h, el('span', meta, 'meta'));
  box.setAttribute('aria-labelledby', id);
  const inner = el('div', undefined, 'section-body');
  inner.append(...body);
  box.append(head, inner);
  return box;
}

/**
 * One row per component. On a phone each row is a small card (styles/licences.css): the column names show inside the
 * cells (hidden from screen readers, which have the real column headers), and explicit table roles keep the table a
 * table for them although its rows are laid out as a grid.
 */
function componentsTable(): HTMLElement {
  const wrap = el('div', undefined, 'table-wrap');
  const t = el('table', undefined, 'data-table licences-table');
  t.id = 'licences-table';
  t.setAttribute('role', 'table');
  const tr = el('tr');
  tr.setAttribute('role', 'row');
  for (const [h, cls] of [['Component', ''], ['Version', ''], ['Licence', ''], ['Full text', 'col-texts']] as const) {
    const th = el('th', h, cls || undefined);
    th.scope = 'col';
    th.setAttribute('role', 'columnheader');
    tr.append(th);
  }
  const head = t.createTHead();
  head.setAttribute('role', 'rowgroup');
  head.append(tr);
  const body = t.createTBody();
  body.setAttribute('role', 'rowgroup');
  /** a data cell, with its column's name for the phone layout */
  const cell = (column: string, cls: string, ...content: (string | Node)[]): HTMLTableCellElement => {
    const td = el('td', undefined, cls);
    td.setAttribute('role', 'cell');
    const label = el('span', column, 'label lic-cell-label');
    label.setAttribute('aria-hidden', 'true');
    td.append(label, ...content);
    return td;
  };
  for (const c of components) {
    const row = el('tr');
    row.setAttribute('role', 'row');
    row.dataset['id'] = c.id;
    const name = el('th', undefined, 'lic-name');
    name.scope = 'row';
    name.setAttribute('role', 'rowheader');
    if (c.home) {
      const a = el('a', c.name);
      a.href = c.home;
      a.target = '_blank'; // a new tab: this page keeps its loaded model
      a.rel = 'noopener noreferrer';
      a.append(iconNode('external-link', 'link-icon'));
      name.append(a);
    } else {
      name.append(c.name);
    }
    name.append(el('span', c.by, 'lic-by'), el('span', c.what, 'lic-what'));
    const version = cell('Version', 'mono', c.version);
    if (c.versionNote) version.append(el('span', c.versionNote, 'lic-sub'));
    const licence = cell('Licence', 'mono', c.licence);
    const list = el('ul', undefined, 'lic-files');
    for (const x of c.texts) {
      const li = el('li');
      li.append(fileLink(x.title, x.file));
      list.append(li);
    }
    const texts = cell('Full text', 'col-texts', list);
    row.append(name, version, licence, texts);
    body.append(row);
  }
  wrap.append(t);
  return wrap;
}

type TextState = 'closed' | 'loading' | 'ready' | 'error';

/** One collapsible full text per file (a file several components share, like the Apache licence, is shown once). */
function fullTexts(): { nodes: HTMLElement[]; states: () => Record<string, string> } {
  const byFile = new Map<string, { title: string; owners: string[] }>();
  for (const c of components) {
    for (const x of c.texts) {
      const seen = byFile.get(x.file);
      if (seen) seen.owners.push(c.name);
      else byFile.set(x.file, { title: x.title, owners: [c.name] });
    }
  }
  const nodes: HTMLElement[] = [];
  const state = new Map<string, TextState>();
  for (const [file, { title, owners }] of byFile) {
    const box = el('details', undefined, 'lic-text');
    box.dataset['file'] = file;
    const summary = el('summary');
    const words = el('span', undefined, 'lic-text-words');
    words.append(el('span', `${owners.join(', ')}: ${title}`, 'lic-text-title'), el('span', file, 'meta'));
    summary.append(words, iconNode('chevron-down', 'chevron'));
    const pre = el('pre', undefined, 'lic-pre');
    pre.tabIndex = 0; // it scrolls: keyboard users reach it
    pre.setAttribute('role', 'region'); // a named region, so the name is announced
    pre.setAttribute('aria-label', `${title}, full text`);
    const tools = el('p', undefined, 'lic-tools');
    tools.append(fileLink('Open as a text file', file));
    box.append(summary, tools, pre);
    state.set(file, 'closed');
    const set = (s: TextState): void => {
      state.set(file, s);
      box.dataset['state'] = s;
    };
    set('closed');
    box.addEventListener('toggle', () => {
      if (!box.open || state.get(file) === 'loading' || state.get(file) === 'ready') return;
      set('loading');
      pre.textContent = 'Loading…';
      fetch(urlOf(file), { credentials: 'same-origin' })
        .then(async (r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return new TextDecoder('utf-8').decode(await r.arrayBuffer());
        })
        .then((text) => {
          pre.textContent = text; // plain text, never markup
          set('ready');
        }, (e: unknown) => {
          pre.textContent = `This text did not load (${e instanceof Error ? e.message : String(e)}). Close and open it again, or open it as a text file.`;
          set('error');
        });
    });
    nodes.push(box);
  }
  return { nodes, states: () => Object.fromEntries(state) };
}

/**
 * The model's credit, first in the view (owner, 2026-12-02: the credit lives here, not in the status bar). Its words
 * come from the model's entry, so they cannot drift from the row and the texts below.
 */
function modelCredit(): HTMLElement {
  const m = components.find((c) => c.id === ORIGINAL_MODEL);
  if (!m) throw new Error('licences.json has no akkhara-mini entry');
  const p = el('p', undefined, 'lic-lead');
  p.id = 'lic-model-credit';
  const name = el('a', 'akkhara-mini');
  if (m.home) {
    name.href = m.home;
    name.target = '_blank'; // a new tab: this page keeps its loaded model
    name.rel = 'noopener noreferrer';
    name.append(iconNode('external-link', 'link-icon'));
  }
  p.append('The model is ', m.home ? name : 'akkhara-mini', ` by ${m.by} (${m.licence}), `
    + (kvInBuild ? (__KHMEROPHON_DEFAULT_MODEL__ === 'kv'
      ? 'in two forms: our KV-cache export of its weights (no retraining), which this site runs by default, and '
        + 'the original files, served unchanged.'
      : 'in two forms: our KV-cache export of its weights (no retraining) and the original files, served unchanged, '
        + 'which this build runs by default.') + ' Their NOTICEs and the licence are the first texts below.'
      : 'served unchanged. Its NOTICE and licence are the first texts below.'));
  return p;
}

let mounted = false;

/** Put the view into `host` (once per page); later calls (the view shown again) keep it as it is. */
export function mountLicences(host: HTMLElement): void {
  if (mounted) return;
  mounted = true;
  const intro = el('div', undefined, 'lic-intro');
  intro.append(
    modelCredit(),
    el('p', 'Khmerophon runs in this browser, from files this site serves. These are the parts it ships, each with its '
      + 'licence and its full text, which this site serves too: nothing here comes from anywhere else, and it works offline.',
    'lic-lead'),
    el('p', 'Kept in step with the build: web/scripts/licences.mjs fails when the site ships a package, font or file '
      + 'that this page does not list, or a version that does not match.', 'explainer'),
  );
  const texts = fullTexts();
  host.replaceChildren(
    intro,
    section('lic-components-h', 'Components', `${components.length} parts this site ships`, [componentsTable()]),
    section('lic-texts-h', 'Full texts', `${texts.nodes.length} files · open one to read it here`, texts.nodes),
  );
  window.khmerophonLicences = { components: components.length, texts: texts.states };
}
