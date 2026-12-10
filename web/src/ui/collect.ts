/**
 * The Eval data view (playground/#collect): the owner writes real eval rows, one at a time, and downloads them as the
 * TSV files of docs/eval/ (formats: ui/collect-tsv.ts). A view of the one page like the Parity check: built the first
 * time it opens and kept; switching views keeps the loaded model and these rows.
 *
 * One row: the romanized Khmer he would really type; the model's #1 and top-5 for it, typed exactly like
 * tools/model/eval.py (the page's engine worker runs the eval on that one row), so "Use #1" or a tap on the top-5
 * fills the Expected Khmer, which he then corrects with the ខ្មែរ (NiDA) on-screen keyboard or real keys (NiDA on any
 * keyboard; a system Khmer layout types as usual); a category; optionally an ambiguous word (a context.tsv row); and a
 * "for training too" flag, off by default, kept in its own file (eval rows never go into training).
 *
 * Security by default: the rows live in this tab's memory only. Nothing is written to localStorage, IndexedDB, the
 * Cache API or the console; nothing goes over the network (the model runs in the page's own worker; "Load this site's
 * eval files" reads the site's own files). Downloads are local Blob URLs; loading reads a file the owner picks. Row
 * text only ever goes into the page with textContent / value, never innerHTML. Leaving the page with rows not
 * downloaded asks first (beforeunload).
 */
import type { EngineClient } from '../engine/client';
import { evalFileUrl } from '../engine/paths';
import { KeyboardCore, type KeyAction } from '../keyboard/core';
import { KeyboardView, mirrorPhysicalKeys, typePhysicalKeys } from '../keyboard/dom';
import { getLayout, layoutNames, type LayoutId } from '../keyboard/layouts';
import type { MediaPanel } from '../keyboard/media';
import { isShortcutKey } from '../keyboard/platform';
import {
  CATEGORIES, CONSENT, CONTEXT, REAL_CHAT, cell, cleanRow, consentTsv, contextTsv, dedupeKey, fileOf, parseFile,
  realChatTsv, singWords, type Category, type EvalRow, type LoadedFile,
} from './collect-tsv';
import { iconNode } from './icon-dom';
import type { IconName } from './icons';
import { combo, keys, LAYOUT_SHORTCUT } from './shortcuts';
import '../styles/collect.css'; // with this view's chunk: a visit that never opens it loads none of it

/** The aim for docs/eval: 100+ rows with a spread across the categories (docs/eval/README.md). */
const TARGET = 100;
/** An eval file is a few kB; anything far larger is the wrong file (and would freeze the page). */
const MAX_FILE_BYTES = 2_000_000;
type FileName = typeof REAL_CHAT | typeof CONTEXT | typeof CONSENT;
const FILES: FileName[] = [REAL_CHAT, CONTEXT, CONSENT];
/** The Expected Khmer field's layouts: Khmer first; English for a Latin word in a mixed row. */
type KbId = Extract<LayoutId, 'khmer-nida' | 'english-qwerty'>;
const KB_LAYOUTS: KbId[] = ['khmer-nida', 'english-qwerty'];
/** Characters you cannot see that make two texts differ (eval.py compares exactly). */
const INVISIBLE: Record<string, string> = {
  '\u200B': 'zero width space', '\u200C': 'zero width non-joiner', '\u200D': 'zero width joiner',
  '\u2060': 'word joiner', '\uFEFF': 'zero width no-break space', '\u00A0': 'no-break space',
  '\u200E': 'left-to-right mark', '\u200F': 'right-to-left mark', '\u00AD': 'soft hyphen',
  '\u034F': 'combining grapheme joiner', '\u180E': 'Mongolian vowel separator', '\u2061': 'function application',
  '\u2062': 'invisible times', '\u2063': 'invisible separator', '\u2064': 'invisible plus',
};

type Row = EvalRow;
interface Guess { top1: string; top5: string[] }
type GuessState = 'empty' | 'waiting' | 'ready' | 'failed';

declare global {
  interface Window {
    /** Read-only hook for the e2e test (scripts/e2e.mjs): counts and states, never row text. */
    khmerophonCollect?: {
      rows(): number;
      /** files whose rows changed since they were last downloaded (or loaded) */
      unsaved(): string[];
      /** rows still waiting for the model's check */
      pendingChecks(): number;
      /** the form's model guess */
      guess(): GuessState;
    };
  }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** A button: optional icon, words in .btn-label (icon + word, never an icon alone where it acts). */
function button(cls: string, label: string, icon?: IconName, id?: string): HTMLButtonElement {
  const b = el('button', `btn ${cls}`);
  b.type = 'button';
  if (id) b.id = id;
  if (icon) b.append(iconNode(icon));
  b.append(el('span', 'btn-label', label));
  return b;
}

const touchOnly = (): boolean => matchMedia('(pointer: coarse) and (hover: none)').matches;
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

/** The view's frame (docs/DESIGN.md §5, Eval data): constant markup, no row text (rows are built with the DOM). */
const MARKUP = `
  <section class="run col-intro" aria-label="About this view">
    <p class="pill ok col-privacy" id="col-privacy"><span>Stays on this device. Download to keep it.</span></p>
    <p class="explainer">Write the romanized Khmer you really type and the Khmer you expect. The rows live in this tab only,
      never in the browser's storage: download <span class="mono">real_chat.tsv</span> and
      <span class="mono">context.tsv</span> into <span class="mono">docs/eval/</span> (guide:
      <span class="mono">docs/eval/README.md</span>).</p>
  </section>
  <div class="col-layout">
    <div class="col-side">
      <section class="section" aria-labelledby="col-form-h">
        <div class="section-head"><h2 class="label" id="col-form-h">New row</h2><span class="meta" id="col-form-meta">Enter in Expected adds it</span></div>
        <form id="col-form" class="col-form" novalidate autocomplete="off">
          <div class="col-field">
            <div class="toolbar"><label class="label" for="col-sing">Romanized Khmer</label><span class="meta">what you would really type</span></div>
            <div class="field"><input id="col-sing" class="col-input" type="text" placeholder="e.g. nh tv psar"
              autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" enterkeyhint="next" /></div>
          </div>
          <div class="col-field col-guess" id="col-guess" data-state="empty">
            <div class="toolbar sugg-bar"><span class="label" id="col-guess-label">Model</span><span class="meta" id="col-guess-meta">#1 and top-5, typed like eval.py</span></div>
            <ol id="col-top5" class="chips" aria-labelledby="col-guess-label"></ol>
            <p id="col-top5-hint" class="chips-hint">Type the romanized Khmer: the model's top-5 shows here.</p>
          </div>
          <div class="col-field">
            <div class="toolbar"><label class="label" for="col-expected">Expected Khmer</label><span class="meta">what the eval should get</span><span class="spacer"></span><span id="col-use1-slot"></span></div>
            <div class="field col-km-field" id="col-expected-field"><input id="col-expected" class="col-input col-km" type="text" lang="km"
              autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" enterkeyhint="done" aria-describedby="col-expected-hint" /></div>
            <div id="col-kbd" class="kbd-host" hidden></div>
            <p class="hint" id="col-expected-hint"></p>
          </div>
          <fieldset class="col-field col-cats" id="col-cats">
            <legend class="label">Category</legend>
            <div class="segmented col-seg" id="col-seg"></div>
            <p class="hint" id="col-cats-note" hidden>context.tsv has no note column: a row with an ambiguous word is grouped by that word.</p>
          </fieldset>
          <div class="col-pair">
            <div class="col-field">
              <div class="toolbar"><label class="label" for="col-amb">Ambiguous word</label><span class="meta">optional · makes it a context.tsv row</span></div>
              <div class="field"><input id="col-amb" class="col-input" type="text" placeholder="e.g. ng"
                autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" /></div>
            </div>
            <div class="col-field">
              <div class="toolbar"><label class="label" for="col-note">Note</label><span class="meta">optional · real_chat.tsv only</span></div>
              <div class="field"><input id="col-note" class="col-input" type="text"
                autocomplete="off" autocorrect="off" spellcheck="false" /></div>
            </div>
          </div>
          <div class="setting col-train">
            <label for="col-train">For training too <span class="sub">Off by default. Eval rows never go into training; this
              only records that you would give this row later. Kept in its own file.</span></label>
            <input id="col-train" class="toggle" type="checkbox" role="switch" />
          </div>
          <ul id="col-form-msg" class="col-msgs" aria-live="polite"></ul>
          <div class="col-actions" id="col-actions"></div>
        </form>
      </section>
    </div>
    <div class="col-main">
      <section class="section" aria-labelledby="col-files-h">
        <div class="section-head"><h2 class="label" id="col-files-h">Files</h2><span class="meta">UTF-8 TSV, like docs/eval/</span></div>
        <div class="col-files">
          <p id="col-saved" class="pill col-saved" role="status"></p>
          <div class="col-dl" id="col-dl"></div>
          <div class="col-load" id="col-load">
            <input id="col-file" type="file" accept=".tsv,.txt,text/tab-separated-values,text/plain" multiple hidden />
          </div>
          <p id="col-files-msg" class="col-note" role="status"></p>
        </div>
      </section>
    <section class="section col-rows" aria-labelledby="col-rows-h">
      <div class="section-head"><h2 class="label" id="col-rows-h">Rows</h2><span class="meta" id="col-rows-meta"></span></div>
      <div class="col-progress">
        <p class="col-count"><span id="col-count" class="col-count-n">0</span> <span class="meta">of ${TARGET}</span></p>
        <div class="col-bar" aria-hidden="true"><span id="col-bar"></span></div>
        <ul class="col-counts" id="col-counts" aria-label="Rows per category"></ul>
      </div>
      <div class="col-undo" id="col-undo" hidden><span id="col-undo-text" role="status"></span></div>
      <div class="table-wrap">
        <table class="data-table col-table" id="col-table" role="table">
          <thead role="rowgroup"><tr role="row">
            <th scope="col" role="columnheader" class="num">#</th><th scope="col" role="columnheader">Romanized Khmer</th>
            <th scope="col" role="columnheader">Expected Khmer</th><th scope="col" role="columnheader">File · group</th>
            <th scope="col" role="columnheader">Checks</th><th scope="col" role="columnheader"><span class="sr-only">Actions</span></th>
          </tr></thead>
          <tbody id="col-tbody" role="rowgroup"></tbody>
        </table>
      </div>
      <p id="col-empty" class="col-empty">No rows yet. Add one with the form, or load a TSV under Files.</p>
    </section>
    </div>
  </div>`;

let mounted: { leave(): void; show(): void; unsaved(): boolean } | null = null;

/** Rows not downloaded yet (a file differs from what was last downloaded or loaded): the page must not reload on its
 *  own (ui/offline.ts). False while the view was never opened. A yes / no, never the rows. */
export function hasUnsavedRows(): boolean {
  return mounted?.unsaved() ?? false;
}

/** The view was left: keys held on its on-screen keyboard are let go, typing nothing; its checks pause. */
export function leaveCollect(): void {
  mounted?.leave();
}

/** Put the view into `host` (once per page); later calls show it again with its rows. */
export function mountCollect(host: HTMLElement, engine: EngineClient): void {
  if (mounted) {
    mounted.show();
    return;
  }
  host.innerHTML = MARKUP; // a constant: no typed, loaded or fetched text
  const $ = <T extends HTMLElement>(id: string): T => {
    const e = host.querySelector<T>(`#${id}`);
    if (!e) throw new Error(`#${id} is missing in the eval data view`);
    return e;
  };
  const visible = (): boolean => document.body.dataset['view'] === 'collect';

  // ---- state: this tab's memory only ---------------------------------------------------------------------------------
  const rows: Row[] = [];
  let editing: Row | null = null;
  /** the model's #1 and top-5 per romanized Khmer (cleaned), and the ones it could not give */
  const guesses = new Map<string, Guess>();
  const asking = new Map<string, Promise<Guess | null>>();
  /** bumped when another model (or the same one again) becomes ready: earlier answers are dropped */
  let modelGen = 0;
  const unchecked = new Set<string>();
  /** the text of each file when it was last downloaded (or loaded unchanged): what is on the owner's disk */
  const saved: Record<FileName, string> = { [REAL_CHAT]: realChatTsv([]), [CONTEXT]: contextTsv([]), [CONSENT]: consentTsv([]) };
  const textOf = (f: FileName): string => (f === REAL_CHAT ? realChatTsv(rows) : f === CONTEXT ? contextTsv(rows) : consentTsv(rows));
  const unsaved = (): FileName[] => FILES.filter((f) => textOf(f) !== saved[f]);

  // ---- elements ------------------------------------------------------------------------------------------------------
  const form = $<HTMLFormElement>('col-form');
  const sing = $<HTMLInputElement>('col-sing');
  const expected = $<HTMLInputElement>('col-expected');
  const amb = $<HTMLInputElement>('col-amb');
  const note = $<HTMLInputElement>('col-note');
  const train = $<HTMLInputElement>('col-train');
  const guessBox = $('col-guess');
  const guessMeta = $('col-guess-meta');
  const top5 = $<HTMLOListElement>('col-top5');
  const formMsg = $<HTMLUListElement>('col-form-msg');
  $('col-privacy').prepend(iconNode('lock'));

  const use1 = button('secondary compact', 'Use #1', 'check', 'col-use1');
  use1.disabled = true;
  $('col-use1-slot').replaceWith(use1);
  const add = button('primary', 'Add row', 'plus', 'col-add');
  add.type = 'submit';
  const cancel = button('secondary', 'Cancel', undefined, 'col-cancel');
  cancel.hidden = true;
  const clear = button('ghost', 'Clear', 'eraser', 'col-clear');
  $('col-actions').append(add, cancel, clear);

  const seg = $('col-seg');
  const catBoxes = new Map<Category, HTMLInputElement>();
  for (const c of CATEGORIES) {
    const box = el('input');
    box.type = 'checkbox';
    box.id = `col-cat-${c}`;
    box.value = c;
    const label = el('label', undefined, c);
    label.htmlFor = box.id;
    seg.append(box, label);
    catBoxes.set(c, box);
  }
  const setCategories = (cs: readonly Category[]): void => { for (const [c, b] of catBoxes) b.checked = cs.includes(c); };
  const categories = (): Category[] => CATEGORIES.filter((c) => catBoxes.get(c)!.checked);
  setCategories(['chat']);

  const dl = new Map<FileName, HTMLButtonElement>();
  for (const f of FILES) {
    const id = f === REAL_CHAT ? 'col-dl-real' : f === CONTEXT ? 'col-dl-context' : 'col-dl-consent';
    const b = button(f === REAL_CHAT ? 'primary' : 'secondary', `Download ${f}`, undefined, id);
    const n = el('span', 'col-dl-n');
    b.append(n);
    dl.set(f, b);
    $('col-dl').append(b);
  }
  const fileInput = $<HTMLInputElement>('col-file');
  const loadBtn = button('secondary', 'Load TSV…', undefined, 'col-load-file');
  const siteBtn = button('ghost', "Load this site's eval files", undefined, 'col-load-site');
  $('col-load').append(loadBtn, siteBtn);
  const undoBtn = button('ghost compact', 'Undo', 'rotate-ccw', 'col-undo-btn');
  $('col-undo').append(undoBtn);

  // ---- messages ------------------------------------------------------------------------------------------------------
  type Tone = 'info' | 'warn' | 'bad' | 'ok';
  const TONE_ICON: Record<Tone, IconName> = { info: 'circle-alert', warn: 'circle-alert', bad: 'circle-alert', ok: 'circle-check' };
  /** The form's notes under it: icon + words (never colour alone), rebuilt as the fields change. */
  let shownMsgs = '';
  const showFormMsgs = (msgs: { tone: Tone; text: string }[]): void => {
    const key = JSON.stringify(msgs);
    if (shownMsgs === key) return; // the live region speaks only when the words change
    shownMsgs = key;
    formMsg.replaceChildren(...msgs.map((m) => {
      const li = el('li', `col-msg ${m.tone}`);
      li.append(iconNode(TONE_ICON[m.tone]), el('span', undefined, m.text));
      return li;
    }));
  };
  const filesMsg = (text: string, tone: Tone = 'info'): void => {
    const p = $('col-files-msg');
    p.className = `col-note ${tone}`;
    p.textContent = text;
  };

  // ---- the model's guess (the page's engine, eval.py's procedure) ----------------------------------------------------
  const modelDown = (): boolean => engine.state.kind === 'failed';
  /** The model's #1 and top-5 for one romanized Khmer text: eval.py's typing of one row, in the page's engine worker. */
  const guess = (raw: string): Promise<Guess | null> => {
    const s = cell(raw);
    const known = guesses.get(s);
    if (!s) return Promise.resolve(null);
    if (known) return Promise.resolve(known);
    const running = asking.get(s);
    if (running) return running;
    const gen = modelGen;
    const p = (async (): Promise<Guess | null> => {
      try {
        if (modelDown()) return null;
        await engine.ready();
        const res = await engine.call('eval', {
          realChat: { file: 'eval data view', text: `sing\texpected\n${s}\t-\n` },
          context: { file: 'eval data view', text: 'sing\texpected\tambiguous\n' },
          bench: null,
        });
        const r = res.doc.real_chat.rows[0];
        if (!r) return null;
        const g: Guess = { top1: r.top1, top5: (r.candidates.length ? r.candidates : [r.top1]).slice(0, 5) };
        if (gen !== modelGen) return null; // the model changed while it ran
        guesses.set(s, g);
        return g;
      } catch {
        return null; // the model failed or restarted: the field stays the owner's
      } finally {
        if (gen === modelGen) asking.delete(s); // after a model change the map was emptied (and may hold a new run)
      }
    })();
    asking.set(s, p);
    return p;
  };

  let guessState: GuessState = 'empty';
  let shown: { sing: string; g: Guess } | null = null;
  const setGuess = (state: GuessState, g: Guess | null = null, s = ''): void => {
    guessState = state;
    guessBox.dataset['state'] = state;
    shown = g ? { sing: s, g } : null;
    use1.disabled = !g;
    guessMeta.textContent = state === 'waiting'
      ? (engine.state.kind === 'ready' ? 'thinking…' : 'waiting for the model to load…')
      : state === 'failed'
        ? (modelDown() ? 'the model did not load: type the Khmer yourself' : 'no answer from the model: type the Khmer yourself')
        : '#1 and top-5, typed like eval.py';
    top5.classList.toggle('stale', state === 'waiting');
    $('col-top5-hint').textContent = state === 'failed' ? 'No suggestions: type the expected Khmer yourself.'
      : "Type the romanized Khmer: the model's top-5 shows here.";
    if (state === 'waiting') return; // the last list stays, faded, until the new one comes
    top5.replaceChildren(...(g?.top5 ?? []).map((text, i) => {
      const b = el('button', `chip${i === 0 ? ' first' : ''}`);
      b.type = 'button';
      b.dataset['i'] = String(i);
      const txt = el('span', 'txt', text);
      txt.lang = 'km';
      b.append(el('span', 'rank', String(i + 1)), txt);
      b.setAttribute('aria-label', `Use suggestion ${i + 1}: ${text}`);
      const li = el('li');
      li.append(b);
      return li;
    }));
  };

  let askSeq = 0;
  let askTimer: ReturnType<typeof setTimeout> | undefined;
  /** The romanized Khmer changed: the guess for it, after a short pause in typing (one model run per pause). */
  const onSing = (): void => {
    clearTimeout(askTimer);
    const s = cell(sing.value);
    const seq = ++askSeq;
    if (!s) { setGuess('empty'); return; }
    const known = guesses.get(s);
    if (known) { setGuess('ready', known, s); return; }
    setGuess('waiting');
    askTimer = setTimeout(() => {
      void guess(s).then((g) => {
        if (seq !== askSeq) return; // typed on meanwhile
        setGuess(g ? 'ready' : 'failed', g, s);
        refreshForm();
        renderRows(); // a row with the same romanized Khmer gets its check too
      });
    }, 250);
  };

  /** Put a suggestion into the Expected Khmer field, caret at its end, ready to correct. */
  const useText = (text: string): void => {
    expected.value = text;
    expected.focus({ preventScroll: true });
    expected.setSelectionRange(text.length, text.length);
    refreshForm();
  };
  use1.addEventListener('click', () => { if (shown) useText(shown.g.top1); });
  top5.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLButtonElement>('button.chip');
    const i = Number(b?.dataset['i']);
    if (b && shown && Number.isInteger(i)) useText(shown.g.top5[i] ?? '');
  });

  // ---- the Expected Khmer field: ខ្មែរ (NiDA) on screen and on real keys -------------------------------------------------
  const kbHost = $('col-kbd');
  let kbLayout: KbId = 'khmer-nida';
  let kbShown = false;
  let kbView: KeyboardView | null = null;
  let media: MediaPanel | null = null;
  let mediaLoading: Promise<MediaPanel> | null = null;
  const core = new KeyboardCore(getLayout(kbLayout), {
    onAction: (a) => act(a),
    onChange: (s) => kbView?.paint(s),
    layouts: () => layoutNames().filter((l) => (KB_LAYOUTS as LayoutId[]).includes(l.id)).map((l) => ({ id: l.id, name: l.name })),
  });
  /** Text at the caret (over a selection), as if typed: the field's input listeners run. */
  const insertText = (text: string): void => {
    const a = expected.selectionStart ?? expected.value.length;
    const b = expected.selectionEnd ?? a;
    expected.setRangeText(text, a, b, 'end');
    expected.dispatchEvent(new Event('input', { bubbles: true }));
  };
  /** One code point back (a Khmer sign at a time, like a phone keyboard); a whole emoji or flag. */
  const backspace = (): void => {
    const a = expected.selectionStart ?? expected.value.length;
    const b = expected.selectionEnd ?? a;
    if (a !== b) { expected.setRangeText('', a, b, 'end'); }
    else if (a > 0) {
      const before = expected.value.slice(0, a);
      const graphemes = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(before)];
      const last = graphemes.at(-1)?.segment ?? '';
      const cut = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(last) ? last.length : (Array.from(last).at(-1)?.length ?? 1);
      expected.setRangeText('', a - cut, a, 'end');
    } else return;
    expected.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const act = (a: KeyAction): void => {
    switch (a.type) {
      case 'text': insertText(a.text); break;
      case 'backspace': backspace(); break;
      case 'enter': form.requestSubmit(add); break;
      case 'layout': setKbLayout(a.to === 'khmer-nida' || a.to === 'english-qwerty' ? a.to : kbLayout === 'khmer-nida' ? 'english-qwerty' : 'khmer-nida'); break;
      case 'panel': void openPanel(a.to); break;
    }
  };
  mirrorPhysicalKeys(expected, core, () => kbShown);
  typePhysicalKeys(expected, core, insertText);

  const chip = el('button', 'field-btn kbd-layout');
  chip.type = 'button';
  chip.id = 'col-layout';
  chip.addEventListener('mousedown', (e) => e.preventDefault()); // the field keeps the focus
  chip.addEventListener('click', () => setKbLayout(kbLayout === 'khmer-nida' ? 'english-qwerty' : 'khmer-nida'));
  const kbToggle = el('button', 'field-btn');
  kbToggle.type = 'button';
  kbToggle.id = 'col-kbd-toggle';
  kbToggle.setAttribute('aria-controls', 'col-kbd');
  kbToggle.setAttribute('aria-label', 'On-screen keyboard');
  kbToggle.title = 'On-screen keyboard';
  kbToggle.append(iconNode('keyboard'));
  kbToggle.addEventListener('mousedown', (e) => e.preventDefault());
  kbToggle.addEventListener('click', () => setKbShown(!kbShown, true));
  $('col-expected-field').append(chip, kbToggle);

  const hint = $('col-expected-hint');
  const drawHint = (): void => {
    const khmer = kbLayout === 'khmer-nida';
    const words = el('span', undefined, khmer
      ? 'Real keys type ខ្មែរ (NiDA) here, on any keyboard; a Khmer system layout types as usual.'
      : 'Real keys type your system layout here (English).');
    const parts: HTMLElement[] = [words];
    if (!touchOnly()) { // a hardware keyboard: the switch, in key caps
      const sw = el('span');
      sw.append(combo(LAYOUT_SHORTCUT, keys.platform), khmer ? 'English' : 'ខ្មែរ');
      parts.push(sw);
    }
    hint.replaceChildren(...parts);
  };
  function setKbLayout(id: KbId): void {
    if (id !== kbLayout) {
      kbLayout = id;
      core.setLayout(getLayout(id));
    }
    const l = core.layout;
    chip.textContent = l.short;
    chip.lang = l.lang;
    chip.dataset['layout'] = l.id;
    const other = layoutNames().find((x) => x.id === (id === 'khmer-nida' ? 'english-qwerty' : 'khmer-nida'))!.name;
    chip.setAttribute('aria-label', `Keyboard layout: ${l.name}. Switch to ${other}`);
    chip.title = `Keyboard: ${l.name}. Next: ${other}`;
    drawHint();
  }
  function setKbShown(on: boolean, focus: boolean): void {
    kbShown = on;
    if (on && !kbView) kbView = new KeyboardView(kbHost, core, { label: (name) => `On-screen keyboard for the Expected Khmer, ${name}` });
    kbHost.hidden = !on;
    kbToggle.setAttribute('aria-pressed', String(on));
    expected.inputMode = on ? 'none' : 'text'; // shown: the phone's own keyboard stays down
    if (!on) {
      core.releaseAll();
      closePanel();
    }
    if (focus) {
      if (document.activeElement === expected && touchOnly()) expected.blur(); // a phone reads inputmode on focus
      expected.focus({ preventScroll: true });
    }
  }
  expected.addEventListener('keydown', (e) => {
    if (e.isComposing || e.altKey || !keys.isMod(e) || !e.shiftKey || e.code !== 'Space') return;
    e.preventDefault();
    setKbLayout(kbLayout === 'khmer-nida' ? 'english-qwerty' : 'khmer-nida');
  });
  expected.addEventListener('keydown', (e) => { // ⌘K / Ctrl+K: the on-screen keyboard, like the playground's field
    if (e.isComposing || e.altKey || e.shiftKey || !keys.isMod(e) || !isShortcutKey(e, 'k', 'KeyK')) return;
    e.preventDefault();
    setKbShown(!kbShown, true);
  });

  async function openPanel(id: string): Promise<void> {
    const view = kbView;
    if (!view) return;
    mediaLoading ??= import('../keyboard/media').then((m) => {
      const panel = new m.MediaPanel({ insertText, backspace, close: () => closePanel() }, [m.emojiProvider()],
        { allowNetwork: () => false });
      view.root.append(panel.root);
      return panel;
    });
    let panel: MediaPanel;
    try {
      panel = await mediaLoading;
    } catch {
      mediaLoading = null; // offline before it was saved: the next press tries again
      return;
    }
    if (!kbShown) return;
    media = panel;
    core.releaseAll();
    view.root.style.setProperty('--kb-keys-height', `${view.keys.offsetHeight}px`);
    view.keys.hidden = true;
    view.root.dataset['panel'] = id;
    panel.open(id);
  }
  function closePanel(): void {
    if (!media || !kbView) return;
    media.hide();
    kbView.keys.hidden = false;
    delete kbView.root.dataset['panel'];
    media = null;
  }
  setKbLayout(kbLayout);
  setKbShown(touchOnly(), false);

  // ---- the form ------------------------------------------------------------------------------------------------------
  const position = (r: Row): number => rows.indexOf(r) + 1;
  /** The row the form holds now, cleaned as it will be saved. */
  const formRow = (): EvalRow => cleanRow({
    sing: sing.value, expected: expected.value, ambiguous: amb.value, note: note.value,
    categories: categories(), training: train.checked,
  });
  const sameSing = (r: EvalRow, except: Row | null): Row | undefined => {
    const k = dedupeKey(r.sing);
    return rows.find((x) => x !== except && dedupeKey(x.sing) === k);
  };
  const invisibleIn = (s: string): string[] => [...new Set([...s].filter((c) => c in INVISIBLE))]
    .map((c) => `${INVISIBLE[c]} (U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')})`);
  /** Notes about one row, for the form and the list (words, not colour). */
  const checksOf = (r: EvalRow, self: Row | null): { tone: Tone; text: string; kind: string }[] => {
    const out: { tone: Tone; text: string; kind: string }[] = [];
    const g = guesses.get(r.sing);
    const twin = r.sing ? sameSing(r, self) : undefined;
    if (twin) out.push({ tone: 'bad', kind: 'dup', text: `Same romanized Khmer as row ${position(twin)}` });
    if (g && r.expected && g.top1 === r.expected) out.push({ tone: 'warn', kind: 'same', text: "The model's #1 already gives this (still a useful row)" });
    if (r.ambiguous && r.sing && !singWords(r.sing).includes(r.ambiguous.toLowerCase())) {
      out.push({ tone: 'warn', kind: 'amb', text: `"${r.ambiguous}" is not a word of the romanized Khmer` });
    }
    const hidden = [...new Set([...invisibleIn(r.expected), ...invisibleIn(r.sing), ...invisibleIn(r.ambiguous)])];
    if (hidden.length) out.push({ tone: 'warn', kind: 'hidden', text: `Has a character you cannot see: ${hidden.join(', ')}` });
    return out;
  };

  let tried = false; // after a failed Add: say what is missing as the owner fixes it
  const missing = (r: EvalRow): string[] => {
    const m: string[] = [];
    if (!r.sing) m.push('Type the romanized Khmer.');
    if (!r.expected) m.push('Type or pick the expected Khmer.');
    if (!r.ambiguous && r.categories.length === 0) m.push('Pick at least one category.');
    return m;
  };
  /** The form's state: context row or not, its notes, the button's words. */
  function refreshForm(): void {
    const r = formRow();
    const context = Boolean(r.ambiguous);
    for (const b of catBoxes.values()) b.disabled = context;
    note.disabled = context;
    $('col-cats-note').hidden = !context;
    const msgs: { tone: Tone; text: string }[] = checksOf(r, editing).map(({ tone, text }) => ({ tone, text }));
    if (tried) msgs.unshift(...missing(r).map((text) => ({ tone: 'bad' as Tone, text })));
    if (r.sing && r.expected && !msgs.length) {
      msgs.push({ tone: 'info', text: `Goes into ${fileOf(r)}${r.training ? ', and training_consent.tsv' : ''}.` });
    }
    showFormMsgs(msgs);
  }
  for (const f of [expected, amb, note]) f.addEventListener('input', refreshForm);
  for (const b of [...catBoxes.values(), train]) b.addEventListener('change', refreshForm);
  sing.addEventListener('input', () => { onSing(); refreshForm(); });
  sing.addEventListener('keydown', (e) => { // Enter: the #1 into Expected (when it is there), then on to that field
    if (e.key !== 'Enter' || e.isComposing) return;
    e.preventDefault();
    const s = cell(sing.value);
    if (shown && shown.sing === s && guessState === 'ready' && !expected.value) useText(shown.g.top1);
    else expected.focus();
  });

  const resetForm = (): void => {
    editing = null;
    tried = false;
    for (const f of [sing, expected, amb, note]) f.value = '';
    setCategories(['chat']);
    train.checked = false;
    $('col-form-h').textContent = 'New row';
    $('col-form-meta').textContent = 'Enter in Expected adds it';
    add.querySelector('.btn-label')!.textContent = 'Add row';
    cancel.hidden = true;
    onSing();
    refreshForm();
    renderRows();
  };
  const edit = (r: Row): void => {
    editing = r;
    tried = false;
    sing.value = r.sing;
    expected.value = r.expected;
    amb.value = r.ambiguous;
    note.value = r.note;
    setCategories(r.categories);
    train.checked = r.training;
    const n = position(r);
    $('col-form-h').textContent = `Edit row ${n}`;
    $('col-form-meta').textContent = 'Enter in Expected saves it · Esc cancels';
    add.querySelector('.btn-label')!.textContent = `Save row ${n}`;
    cancel.hidden = false;
    onSing();
    refreshForm();
    renderRows();
    form.scrollIntoView({ block: 'nearest' });
    sing.focus({ preventScroll: true });
  };
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const r = formRow();
    tried = true;
    const twin = sameSing(r, editing);
    if (missing(r).length || twin) {
      refreshForm();
      if (!r.sing || twin) sing.focus();
      else if (!r.expected) expected.focus();
      else catBoxes.get('chat')!.focus();
      return;
    }
    let n: number;
    if (editing) {
      Object.assign(editing, r);
      n = position(editing);
    } else {
      rows.push({ ...r });
      n = rows.length;
    }
    const was = editing ? 'saved' : 'added';
    resetForm();
    changed();
    rowsSay(`Row ${n} ${was}. ${plural(rows.length, 'row')} of ${TARGET}.`);
    sing.focus({ preventScroll: true });
  });
  cancel.addEventListener('click', () => { resetForm(); sing.focus(); });
  clear.addEventListener('click', () => {
    const wasEditing = editing !== null;
    resetForm();
    if (wasEditing) rowsSay('Edit cancelled.');
    sing.focus();
  });
  form.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && editing) { e.preventDefault(); resetForm(); sing.focus(); }
  });

  // ---- the list --------------------------------------------------------------------------------------------------------
  const tbody = $<HTMLTableSectionElement>('col-tbody');
  let lastDeleted: { row: Row; index: number } | null = null;
  const rowsSay = (text: string, undo = false): void => {
    $('col-undo').hidden = false;
    $('col-undo-text').textContent = text;
    undoBtn.hidden = !undo;
    if (!undo) lastDeleted = null;
  };
  undoBtn.addEventListener('click', () => {
    if (!lastDeleted) return;
    rows.splice(Math.min(lastDeleted.index, rows.length), 0, lastDeleted.row);
    const n = position(lastDeleted.row);
    lastDeleted = null;
    changed();
    rowsSay(`Row ${n} is back.`);
  });
  const remove = (r: Row): void => {
    const index = rows.indexOf(r);
    if (index < 0) return;
    const n = index + 1;
    if (editing === r) resetForm();
    rows.splice(index, 1);
    lastDeleted = { row: r, index };
    changed();
    rowsSay(`Row ${n} deleted.`, true);
    undoBtn.focus({ preventScroll: true });
  };

  const td = (cls: string): HTMLTableCellElement => {
    const c = el('td', cls);
    c.setAttribute('role', 'cell');
    return c;
  };
  function renderRows(): void {
    const trs = rows.map((r, i) => {
      const tr = el('tr');
      tr.setAttribute('role', 'row');
      tr.dataset['file'] = fileOf(r);
      if (editing === r) tr.dataset['editing'] = '';
      const num = el('th', 'num mono', String(i + 1));
      num.scope = 'row';
      num.setAttribute('role', 'rowheader');
      const s = td('col-sing-cell');
      s.append(el('span', undefined, r.sing));
      const k = td('col-km-cell km-cell');
      const km = el('span', 'km', r.expected);
      km.lang = 'km';
      k.append(km);
      const grp = td('col-grp');
      const tags = el('span', 'col-tags');
      tags.append(el('span', 'col-file mono', fileOf(r)));
      if (r.ambiguous) tags.append(el('span', 'col-tag', `ambiguous: ${r.ambiguous}`));
      for (const c of r.categories) tags.append(el('span', 'col-tag', c));
      if (!r.ambiguous && r.categories.length === 0) tags.append(el('span', 'col-tag none', 'no category'));
      if (r.training) tags.append(el('span', 'col-tag train', 'for training too'));
      grp.append(tags);
      if (r.note) grp.append(el('span', 'col-row-note', r.note));
      const chk = td('col-checks');
      const notes = checksOf(r, r);
      const pending = !guesses.has(r.sing) && !unchecked.has(r.sing);
      if (notes.length === 0) chk.append(el('span', 'col-check muted', pending ? 'model check waiting…' : unchecked.has(r.sing) ? 'not checked (no model)' : '–'));
      for (const n of notes) {
        const p = el('span', `col-check ${n.tone}`);
        p.dataset['check'] = n.kind;
        p.append(iconNode(TONE_ICON[n.tone]), el('span', undefined, n.text));
        chk.append(p);
      }
      const acts = td('col-row-acts');
      const e = button('ghost compact', 'Edit', undefined);
      e.dataset['act'] = 'edit';
      e.setAttribute('aria-label', `Edit row ${i + 1}`);
      e.addEventListener('click', () => edit(r));
      const d = el('button', 'btn ghost compact icon-btn');
      d.type = 'button';
      d.dataset['act'] = 'delete';
      d.setAttribute('aria-label', `Delete row ${i + 1}`);
      d.title = `Delete row ${i + 1}`;
      d.append(iconNode('x'));
      d.addEventListener('click', () => remove(r));
      acts.append(e, d);
      tr.append(num, s, k, grp, chk, acts);
      return tr;
    });
    tbody.replaceChildren(...trs.reverse()); // the newest first: the one just added is at the top
    if (editing) { // its number follows rows deleted above it
      const n = position(editing);
      $('col-form-h').textContent = `Edit row ${n}`;
      add.querySelector('.btn-label')!.textContent = `Save row ${n}`;
    }
    $('col-empty').hidden = rows.length > 0;
    $('col-table').hidden = rows.length === 0;
    const real = rows.filter((r) => fileOf(r) === REAL_CHAT).length;
    const waiting = rows.filter((r) => !guesses.has(r.sing) && !unchecked.has(r.sing)).length;
    $('col-rows-meta').textContent = `${REAL_CHAT} ${real} · ${CONTEXT} ${rows.length - real}`
      + (waiting && !modelDown() ? ` · checking ${waiting}` : '');
    $('col-count').textContent = String(rows.length);
    $('col-bar').style.width = `${Math.min(100, (rows.length / TARGET) * 100)}%`;
    $('col-bar').parentElement!.classList.toggle('done', rows.length >= TARGET);
    const counts: [string, number][] = CATEGORIES.map((c) => [c, rows.filter((r) => r.categories.includes(c)).length]);
    counts.push(['ambiguous', rows.length - real]);
    const none = rows.filter((r) => !r.ambiguous && r.categories.length === 0).length;
    if (none) counts.push(['no category', none]);
    $('col-counts').replaceChildren(...counts.map(([c, n]) => {
      const li = el('li', n ? undefined : 'zero');
      li.dataset['cat'] = c;
      li.append(el('span', undefined, c), el('span', 'mono', String(n)));
      return li;
    }));
  }

  // ---- files -----------------------------------------------------------------------------------------------------------
  const onBeforeUnload = (e: BeforeUnloadEvent): void => {
    e.preventDefault();
    e.returnValue = true; // older browsers ask only with returnValue set
  };
  let guarding = false;
  function drawFiles(): void {
    const left = unsaved();
    const box = $('col-saved');
    box.replaceChildren(iconNode(left.length ? 'circle-alert' : 'circle-check'),
      el('span', undefined, left.length ? `Not downloaded yet: ${left.join(', ')}` : rows.length ? 'Every file is downloaded.' : 'Nothing to download yet.'));
    box.className = `pill col-saved ${left.length ? 'warn' : 'ok'}`;
    for (const [f, b] of dl) {
      const n = f === CONSENT ? rows.filter((r) => r.training).length : rows.filter((r) => fileOf(r) === f).length;
      b.querySelector('.col-dl-n')!.textContent = plural(n, 'row');
      b.setAttribute('aria-label', `Download ${f}, ${plural(n, 'row')}${left.includes(f) ? ', not downloaded yet' : ''}`);
      b.dataset['unsaved'] = String(left.includes(f));
    }
    // the leave warning, only while something is not downloaded (a listener keeps the page out of the back cache)
    if (left.length > 0 !== guarding) {
      guarding = left.length > 0;
      if (guarding) window.addEventListener('beforeunload', onBeforeUnload);
      else window.removeEventListener('beforeunload', onBeforeUnload);
    }
  }
  function changed(): void {
    renderRows();
    drawFiles();
    void checkRows();
  }

  /** One file to the owner's Downloads: a Blob URL of this page, nothing over the network. */
  const download = (f: FileName): void => {
    const text = textOf(f);
    const url = URL.createObjectURL(new Blob([text], { type: 'text/tab-separated-values;charset=utf-8' }));
    const a = el('a');
    a.href = url;
    a.download = f;
    a.hidden = true;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    saved[f] = text;
    drawFiles();
    const n = f === CONSENT ? rows.filter((r) => r.training).length : rows.filter((r) => fileOf(r) === f).length;
    filesMsg(`${f} downloaded, ${plural(n, 'row')}. Put it in docs/eval/.`, 'ok');
  };
  for (const [f, b] of dl) b.addEventListener('click', () => download(f));

  const UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }); // eval.py refuses bad UTF-8 too
  /** Files in: told apart by their headers, merged into the list (rows already in it are skipped). */
  function load(files: { name: string; text: string }[]): void {
    if (lastDeleted) { // Undo after a load could add a row the load brought back: it ends here
      lastDeleted = null;
      $('col-undo').hidden = true;
    }
    const parsed: LoadedFile[] = [];
    const errors: string[] = [];
    for (const f of files) {
      try {
        parsed.push(parseFile(f.text, f.name));
      } catch (e) {
        errors.push(e instanceof Error ? e.message : String(e));
      }
    }
    let added = 0;
    let skipped = 0;
    const got: string[] = [];
    for (const p of parsed) { // eval files first: the consent list marks their rows
      if (p.kind === CONSENT) continue;
      const before = rows.filter((r) => fileOf(r) === p.kind).length;
      let here = 0;
      for (const raw of p.rows) {
        const r = cleanRow(raw);
        const same = rows.find((x) => fileOf(x) === p.kind && x.sing === r.sing && x.expected === r.expected && x.ambiguous === r.ambiguous);
        if (same) { skipped++; continue; }
        rows.push(r);
        here++;
      }
      added += here;
      got.push(`${plural(here, 'row')} into ${p.kind}`);
      // the list is exactly that file: it is on the owner's disk already
      if (before === 0 && here === p.rows.length) saved[p.kind] = textOf(p.kind);
    }
    for (const p of parsed) {
      if (p.kind !== CONSENT) continue;
      let marked = 0;
      let lost = 0;
      for (const k of p.keys) {
        const r = rows.find((x) => fileOf(x) === k.file && x.sing === k.sing && x.expected === k.expected);
        if (r) { if (!r.training) marked++; r.training = true; }
        else lost++;
      }
      got.push(`${plural(marked, 'row')} marked for training${lost ? ` (${lost} not in the list)` : ''}`);
      if (lost === 0 && rows.filter((r) => r.training).length === p.keys.length) saved[CONSENT] = textOf(CONSENT);
    }
    if (editing && !rows.includes(editing)) resetForm();
    changed();
    const noConsent = parsed.some((p) => p.kind !== CONSENT) && !parsed.some((p) => p.kind === CONSENT)
      && !rows.some((r) => r.training);
    const words = [got.length ? `Loaded: ${got.join('; ')}.` : '', skipped ? `${plural(skipped, 'row')} already in the list, skipped.` : '',
      noConsent ? `If you have ${CONSENT}, load it too: its flags come back only from that file.` : '',
      errors.length ? `Not loaded: ${errors.join(' · ')}` : ''].filter(Boolean).join(' ');
    filesMsg(words || 'Nothing loaded.', errors.length ? 'bad' : added || got.length ? 'ok' : 'info');
  }
  loadBtn.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    const picked = [...(fileInput.files ?? [])];
    fileInput.value = ''; // the same file can be picked again
    void (async () => {
      const files: { name: string; text: string }[] = [];
      const errors: string[] = [];
      for (const f of picked) {
        if (f.size > MAX_FILE_BYTES) { errors.push(`${f.name}: ${(f.size / 1e6).toFixed(1)} MB is too large for an eval file`); continue; }
        try {
          files.push({ name: f.name, text: UTF8.decode(await f.arrayBuffer()) });
        } catch {
          errors.push(`${f.name}: not UTF-8 (eval.py would refuse it)`);
        }
      }
      load(files);
      if (errors.length) filesMsg(`${$('col-files-msg').textContent ?? ''} Not loaded: ${errors.join(' · ')}`.trim(), 'bad');
    })();
  });
  /** The eval files this site was built with (docs/eval/ at build time): same-origin files, in the offline copy. */
  siteBtn.addEventListener('click', () => {
    void (async () => {
      try {
        const files = await Promise.all([REAL_CHAT, CONTEXT].map(async (name) => {
          const u = new URL(evalFileUrl(name));
          if (u.origin !== location.origin) throw new Error(`same-origin files only: ${u.origin}`);
          const r = await fetch(u, { credentials: 'same-origin', redirect: 'error' });
          if (!r.ok) throw new Error(`${name}: HTTP ${r.status}`);
          return { name, text: UTF8.decode(await r.arrayBuffer()) };
        }));
        load(files);
      } catch (e) {
        filesMsg(`The site's eval files did not load: ${e instanceof Error ? e.message : String(e)}`, 'bad');
      }
    })();
  });

  // ---- the model's checks of the rows (#1 already right), one row at a time, while the view shows ----------------------
  let checking = false;
  async function checkRows(): Promise<void> {
    if (checking) return;
    checking = true;
    try {
      while (visible()) {
        const r = rows.find((x) => !guesses.has(x.sing) && !unchecked.has(x.sing));
        if (!r) break;
        if (modelDown()) {
          for (const x of rows) if (!guesses.has(x.sing)) unchecked.add(x.sing);
          break;
        }
        const g = await guess(r.sing);
        if (!g) unchecked.add(r.sing);
        renderRows();
        if (guessState !== 'ready' && cell(sing.value) === r.sing) onSing();
      }
    } finally {
      checking = false;
    }
    renderRows();
  }
  let readyInfo: unknown = engine.state.kind === 'ready' ? engine.state.info : null;
  engine.subscribe((s) => { // a Retry or a model switch: every row is checked again with the model now loaded
    if (s.kind !== 'ready' || s.info === readyInfo) return;
    const again = readyInfo !== null || unchecked.size > 0;
    readyInfo = s.info;
    if (!again) return;
    modelGen++;
    guesses.clear();
    asking.clear();
    unchecked.clear();
    onSing();
    renderRows();
    if (visible()) void checkRows();
  });

  window.khmerophonCollect = {
    rows: () => rows.length,
    unsaved: () => unsaved(),
    pendingChecks: () => rows.filter((r) => !guesses.has(r.sing) && !unchecked.has(r.sing)).length,
    guess: () => guessState,
  };

  mounted = {
    leave: () => {
      core.releaseAll();
      media?.release();
    },
    show: () => {
      void checkRows();
    },
    unsaved: () => unsaved().length > 0,
  };
  resetForm();
  drawFiles();
  if (matchMedia('(pointer: fine)').matches) sing.focus({ preventScroll: true });
}
