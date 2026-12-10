#!/usr/bin/env node
/**
 * Golden cases of the typing loop (docs/TYPING.md §6): the page's Composer (src/ui/composer.ts) and the worker's
 * TypingSession (src/engine/session.ts), wired the way src/engine/client.ts and the engine worker wire them, run on a
 * scripted fake engine and a virtual clock. No browser, no model, no network: Node and Vite's module loader only.
 *
 *   node web/scripts/typing-golden.mjs               # run the scenarios below, write web/test/typing-golden.json
 *   node web/scripts/typing-golden.mjs --check       # replay the fixture's OWN scenarios, compare; exit 1 on a difference
 *   … --check --gate outcome                         # gate only the states the view would draw and the end state
 *   … --check --only ty-pick,ty-clear                # only these scenarios
 *
 * --gate all (default; the rewrite must pass it) compares every trace event: what the user did, every message between
 * page and worker (the request ids aside), every engine call and its end, every distinct state the composer asked the
 * view to draw, with its virtual time (and the ms of each #1 and top-5, measured on that clock). --gate outcome compares the drawn states (without times) and the end state; the rest is reported.
 *
 * The fixture is data made only from today's code. Ids are stable names: add new scenarios at the end of the list.
 * Typed text here is made up for the test; nothing is stored but the fixture, nothing is sent anywhere.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createServer } from 'vite';

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { values: args } = parseArgs({
  options: {
    check: { type: 'boolean', default: false },
    out: { type: 'string', default: join(web, 'test/typing-golden.json') },
    'check-out': { type: 'string', default: join(web, 'out/typing-golden-check.json') },
    gate: { type: 'string', default: 'all' },
    only: { type: 'string' },
  },
});

const SOURCES = ['src/engine/typing-session.ts', 'src/ui/sing-composer.ts'];

// ---- the fake engine and the world around the two files (fixed: part of the fixture's meaning) --------------------
const FAKE_ID = 'fake-typing-v1';
/** what the page asks for when nothing else is said (DEFAULT_SETTINGS of src/engine/settings.ts on 2026-12-02) */
const DEFAULTS = Object.freeze({ beams: 5, k: 5, chunkWords: 6, greedyOnly: false, top5DelayMs: 200 });
const WARMUP = 'nh jg tv sala rean'; // WARMUP_TEXT
const LOAD_MS = 50; // fetch + sessions, before the worker has a session
const STEP_MS = 2; // one decoder step
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];
const cps = (s) => [...s].length;
const blank = (s) => /^[\s\u00a0\u2007\u202f\u001c-\u001f]*$/u.test(s); // close enough for the fake (inputs are ASCII)

/**
 * The scripted engine (the part of the engine TypingSession uses: quick, candidates, settings; and the worker's
 * clear / forget / resume for the caches of typed text). Outputs show what it was asked:
 *   quick(text)       "Q[text]" after 1 + min(code points, 20) steps; "" for a blank text
 *   candidates(text)  k of "A[text]", "B[text]", … after 3 × that many steps; [] for a blank text
 * Markers in the text: "~" -> candidates() finds nothing ([]); "=" -> quick() answers ""; "%" -> both throw at their
 * last step. Before every step it awaits `cancelled()` when given one (O-1) and stops with "" / [] when it says so.
 * Cache: the texts it finished since the last clear (forget: none kept until the next update, like the new engine).
 */
class FakeEngine {
  constructor(sim, settings, log) {
    this.sim = sim;
    this.log = log;
    this.settings = { ...DEFAULTS, ...settings };
    this.cache = new Set();
    this.paused = false;
  }

  clear() { this.cache.clear(); this.log({ engine: 'clear' }); }
  forget() { this.cache.clear(); this.paused = true; this.log({ engine: 'forget' }); }
  resume() { this.paused = false; }

  async run(kind, text, steps, cancelled) {
    for (let i = 0; i < steps; i++) {
      if (cancelled && (await cancelled())) {
        this.log({ engine: kind, text, end: 'cancelled', at: i });
        return false;
      }
      this.sim.computing = true;
      await new Promise((r) => this.sim.add('cpu', this.sim.now + STEP_MS, r));
      this.sim.computing = false;
      if (i === steps - 1 && text.includes('%')) {
        this.log({ engine: kind, text, end: 'threw', at: i });
        throw new Error('fake engine: failed on purpose'); // fixed words, never the text (S-5)
      }
    }
    this.log({ engine: kind, text, end: 'done', at: steps });
    if (!this.paused) this.cache.add(text);
    return true;
  }

  async quick(text, cancelled) {
    if (blank(text)) { this.log({ engine: 'quick', text, end: 'blank' }); return ''; }
    const ok = await this.run('quick', text, 1 + Math.min(cps(text), 20), cancelled);
    return !ok || text.includes('=') ? '' : `Q[${text}]`;
  }

  async candidates(text, cancelled) {
    if (blank(text)) { this.log({ engine: 'candidates', text, end: 'blank' }); return []; }
    const ok = await this.run('candidates', text, 3 * (1 + Math.min(cps(text), 20)), cancelled);
    return !ok || text.includes('~') ? [] : LETTERS.slice(0, this.settings.k).map((l) => `${l}[${text}]`);
  }
}

/**
 * Virtual time with two threads. Page tasks run at their time. Worker tasks (its messages, its timers, the session's
 * MessageChannel yields) run in order of (time, arrival), but never while the worker is inside a decoder step: then
 * they wait for the step's end ('cpu' tasks), like messages waiting for a busy worker. Promises run between tasks.
 */
class Sim {
  constructor() {
    this.now = 0;
    this.seq = 0;
    this.gen = 1; // worker generation (a restart drops the old worker's tasks)
    this.tasks = [];
    this.computing = false;
  }

  add(thread, at, fn) {
    const t = { at, seq: ++this.seq, thread, fn, gen: this.gen };
    this.tasks.push(t);
    return t.seq;
  }

  remove(id) {
    const i = this.tasks.findIndex((t) => t.seq === id);
    if (i >= 0) this.tasks.splice(i, 1);
  }

  dropWorker() {
    this.tasks = this.tasks.filter((t) => t.thread === 'page' || t.gen !== this.gen);
    this.computing = false;
    this.gen++;
  }

  pick() {
    let best = null;
    for (const t of this.tasks) {
      if (t.thread === 'worker' && this.computing) continue;
      if (!best || t.at < best.at || (t.at === best.at && t.seq < best.seq)) best = t;
    }
    return best;
  }

  async run() {
    for (let n = 0; ; n++) {
      await flush();
      const t = this.pick();
      if (!t) break;
      if (n > 1_000_000) throw new Error('the scenario does not settle');
      this.tasks.splice(this.tasks.indexOf(t), 1);
      if (t.at > this.now) this.now = t.at;
      t.fn();
    }
    await flush();
  }
}

const realSetImmediate = globalThis.setImmediate;
/** every promise reaction queued so far, and the ones they queue, has run */
const flush = () => new Promise((r) => realSetImmediate(r));

/** setTimeout / clearTimeout / MessageChannel / performance.now of the worker thread, on the virtual clock */
function installClock(sim) {
  const saved = {
    setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout, MessageChannel: globalThis.MessageChannel,
    performance: Object.getOwnPropertyDescriptor(globalThis, 'performance'),
  };
  globalThis.setTimeout = (fn, ms = 0, ...a) => sim.add('worker', sim.now + Math.max(0, Math.floor(Number(ms) || 0)), () => fn(...a));
  globalThis.clearTimeout = (id) => { if (id !== undefined) sim.remove(id); };
  globalThis.MessageChannel = class {
    constructor() {
      const port1 = { onmessage: null, close() {} };
      this.port1 = port1;
      this.port2 = { postMessage: (data) => sim.add('worker', sim.now, () => port1.onmessage?.({ data })), close() {} };
    }
  };
  Object.defineProperty(globalThis, 'performance', { value: { now: () => sim.now }, configurable: true, writable: true });
  return () => {
    globalThis.setTimeout = saved.setTimeout;
    globalThis.clearTimeout = saved.clearTimeout;
    globalThis.MessageChannel = saved.MessageChannel;
    Object.defineProperty(globalThis, 'performance', saved.performance);
  };
}

// ---- one scenario: the page side (client.ts + app.ts), the worker side (the engine worker), the user ------------
const PUNCT = new Set([',', '.', '?', '"', '!']); // typing.ts routes these to commitBest (I-1)
const PICTO = /\p{Extended_Pictographic}|\p{Regional_Indicator}|⃣/u;
const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });
/** typing.ts deleteCount(): a whole emoji, else one code point */
function deleteCount(text) {
  let last = '';
  for (const g of segmenter.segment(text.slice(-48))) last = g.segment;
  return PICTO.test(last) ? Math.max(1, [...last].length) : 1;
}

/** the view keys the Alt + arrow choice on the top-5 list's identity (typing.ts listId): which object it is, by order seen */
function snapshot(c, refs) {
  if (c.top5 && !refs.has(c.top5)) refs.set(c.top5, refs.size + 1);
  return {
    committed: c.committed,
    buffer: c.buffer,
    pending: c.pending.map((p) => ({ latin: p.latin, text: p.text })),
    live: c.live && { forText: c.live.forText, items: [...c.live.items], kind: c.live.kind, ms: c.live.ms },
    top5: c.top5 && { forText: c.top5.forText, items: [...c.top5.items], kind: c.top5.kind, ms: c.top5.ms },
    top5Ref: c.top5 ? refs.get(c.top5) : null,
    busy: c.busy,
    ready: c.ready,
    failed: c.failed,
  };
}

async function runScenario(mods, sc) {
  const sim = new Sim();
  const trace = [];
  const log = (e) => trace.push({ t: sim.now, ...e });
  const restore = installClock(sim);
  try {
    // -- worker side: the engine worker's message handler (src/engine2/engine2-worker.ts, typing part)
    let toPage = null;
    function makeWorker() {
      const gen = sim.gen;
      const queue = new mods.SerialQueue();
      let engine = null;
      let session = null;
      let loading = false;
      const post = (m) => { if (gen === sim.gen) toPage(m); };
      const errorText = (e) => (e instanceof Error ? e.message : String(e));
      const newSession = (settings) => {
        engine?.clear();
        engine = new FakeEngine(sim, settings, log);
        return new mods.TypingSession(engine, {
          onQuick: (e) => post({ type: 'quick', text: e.text, first: e.first, ms: e.ms }),
          onTop5: (e) => post({ type: 'top5', text: e.text, items: [...e.items], ms: e.ms }),
          onIdle: () => post({ type: 'idle' }),
          onError: (e) => post({ type: 'error', message: errorText(e) }),
        }, { queue });
      };
      const worker = {
        gen,
        cache: () => (engine ? [...engine.cache] : []),
        onmessage(m) {
          switch (m.type) {
            case 'load':
              if (session || loading) return;
              loading = true;
              sim.add('worker', sim.now + LOAD_MS, () => {
                session = newSession(m.settings);
                session.warmUp(WARMUP).then(() => post({ type: 'loaded' }), (e) => post({ type: 'loadFailed', message: errorText(e) }));
              });
              break;
            case 'settings':
              if (!session) return;
              session.commit();
              session = newSession(m.settings);
              post({ type: 'settings', settings: { ...engine.settings } });
              break;
            case 'update':
              engine?.resume();
              session?.update(m.text);
              break;
            case 'commit':
              session?.commit();
              engine?.clear();
              break;
            case 'commitBest': {
              if (!session) { post({ type: 'committed', req: m.req, best: '' }); return; }
              const e = engine;
              session.commitBest()
                .then((best) => post({ type: 'committed', req: m.req, best }))
                .catch((err) => { post({ type: 'committed', req: m.req, best: '' }); post({ type: 'error', message: errorText(err) }); })
                .finally(() => e?.clear());
              break;
            }
            case 'forget':
              engine?.forget();
              break;
          }
        },
      };
      return worker;
    }

    // -- page side: EngineClient (src/engine/client.ts) and the app's wiring (src/ui/app.ts)
    let worker = makeWorker();
    let nextReq = 0;
    const pending = new Map();
    let composer = null;
    let lastState = '';
    const refs = new Map(); // top-5 list object -> 1, 2, … in the order first drawn
    const draw = () => {
      const s = snapshot(composer, refs);
      const j = JSON.stringify(s);
      if (j !== lastState) { lastState = j; log({ state: s }); }
    };
    const send = (m) => {
      const w = worker;
      log({ to: 'worker', m: { ...m, req: undefined } });
      sim.add('worker', sim.now, () => { if (w.gen === sim.gen) w.onmessage(m); });
    };
    toPage = (m) => {
      log({ to: 'page', m: { ...m, req: undefined } });
      sim.add('page', sim.now, () => onPage(m));
    };
    const client = {
      update: (text) => send({ type: 'update', text }),
      commit: () => send({ type: 'commit' }),
      commitBest: () => new Promise((res) => {
        const req = ++nextReq;
        pending.set(req, res);
        send({ type: 'commitBest', req });
      }),
    };
    const settleCommits = () => { for (const r of pending.values()) r(''); pending.clear(); };
    function onPage(m) {
      switch (m.type) {
        case 'loaded': composer.failed = false; composer.setReady(); break;
        case 'loadFailed': composer.setFailed(); break;
        case 'settings': composer.settingsChanged(); break;
        case 'quick': composer.onQuick({ id: 0, text: m.text, first: m.first, ms: m.ms }); break;
        case 'top5': composer.onTop5({ id: 0, text: m.text, items: m.items, ms: m.ms }); break;
        case 'idle': composer.onIdle(); break;
        case 'committed': pending.get(m.req)?.(m.best); pending.delete(m.req); break;
        case 'error': composer.onError(); break; // app.ts: onError() with no argument
      }
    }
    composer = new mods.Composer(client, draw);
    let loadSettings = {};
    draw();

    // -- the user and the page's own events (what src/ui/typing.ts and app.ts turn them into)
    const actions = {
      load: (settings = {}) => { loadSettings = settings; send({ type: 'load', settings: { ...DEFAULTS, ...settings } }); },
      fail: () => composer.setFailed(),
      restart: () => { // EngineClient.restart: a fresh worker, waiting commits get '', the load again
        sim.dropWorker();
        worker = makeWorker();
        settleCommits();
        send({ type: 'load', settings: { ...DEFAULTS, ...loadSettings } });
      },
      settings: (s) => send({ type: 'settings', settings: s }),
      hidden: () => send({ type: 'forget' }),
      key: (ch) => { // typing.ts rule(): a mark commits, a space with nothing typed is literal, else into the field
        if (PUNCT.has(ch)) composer.commitBest(ch);
        else if (ch === ' ' && composer.buffer.length === 0) composer.literal(' ');
        else composer.input(composer.buffer + ch);
      },
      input: (text) => composer.input(text),
      backspace: () => { // typing.ts keyBackspace(): in the field, else from the text (a whole emoji or one code point)
        if (composer.buffer.length > 0) composer.input([...composer.buffer].slice(0, -1).join(''));
        else { const n = composer.busy ? 1 : deleteCount(composer.committed); for (let i = 0; i < n; i++) composer.backspace(); }
      },
      enter: () => composer.enter(),
      pick: (i) => log({ returned: composer.pick(i) }),
      keep: () => composer.keepLatin(),
      clear: () => composer.clear(),
      literal: (text) => composer.literal(text),
      insert: (text) => composer.commitBest(text), // typing.ts insert(): an emoji from the panel, a Khmer / English key
      leaveSing: () => composer.commitBest(''), // typing.ts layoutChanged(): out of Romanized Khmer with Latin typed
      paste: (text) => { // typing.ts fromInput(): the field's value after the paste (at the end)
        const v = composer.buffer + text;
        if (/[,.?"!\n\r]/.test(v) || (composer.buffer.length === 0 && v.startsWith(' '))) log({ returned: composer.typeText(v) });
        else composer.input(v);
      },
      finish: () => { void composer.finish().then((text) => log({ finished: text })); },
    };
    for (const [t, name, ...a] of sc.steps) {
      if (!actions[name]) throw new Error(`${sc.id}: unknown action ${name}`);
      sim.add('page', t, () => {
        log({ do: [name, ...a] });
        actions[name](...a);
      });
    }
    await sim.run();
    const final = snapshot(composer, refs);
    return {
      trace,
      final: { ...final, drawn: lastState === JSON.stringify(final), engineCache: worker.cache(), waitingCommits: pending.size },
    };
  } finally {
    restore();
  }
}

// ---- the scenarios (inputs only; every expected value comes from today's code) ----------------------------------
/** keys typed one by one from time t0, `every` ms apart */
const keys = (t0, text, every) => [...text].map((ch, i) => [t0 + i * every, 'key', ch]);
const L = [[0, 'load']];

const SCENARIOS = [
  ['ty-type-pause', 'typing with pauses: #1 after every key, the top-5 after the pause', ['W-2', 'W-3', 'R-1', 'R-3'],
    [...L, ...keys(100, 'nh tv', 40)]],
  ['ty-type-fast', 'keys 1 ms apart: work for older text is skipped or cancelled, only the last text is shown', ['Q-3', 'Q-4', 'W-2'],
    [...L, ...keys(100, 'nh jg tv sala rean jea', 1)]],
  ['ty-mark-after-quick', 'a mark with the #1 on screen: it goes in at once, the worker is told commit', ['R-4', 'SEC-2'],
    [...L, ...keys(100, 'nh tv', 40), [300, 'key', '.']]],
  ['ty-mark-after-top5', 'a mark after the top-5: the top-5 #1 goes in', ['R-4', 'W-3'],
    [...L, ...keys(100, 'nh tv', 40), [600, 'key', '.']]],
  ['ty-mark-before-quick', 'a mark before the #1 arrived: a commit waits for the worker, shown as pending Latin', ['R-5', 'H-1', 'H-2', 'M-6', 'W-6'],
    [...L, ...keys(100, 'nh tv psar', 1), [111, 'key', '.']]],
  ['ty-type-on-after-mark', 'typing on while a commit waits: the new Latin is held back, then sent', ['H-3', 'H-5'],
    [...L, ...keys(100, 'tos nham bay.', 1), ...keys(115, 'sok', 1)]],
  ['ty-marks-queued', 'two commits waiting at once keep their order', ['H-1', 'H-2'],
    [...L, ...keys(100, 'nh tv,sok sabay.', 1)]],
  ['ty-enter', 'Enter: the #1 without a newline; with nothing typed, a newline', ['R-7'],
    [...L, ...keys(100, 'nh tv', 40), [300, 'enter'], [340, 'enter'], ...keys(380, 'sok', 40), [600, 'enter']]],
  ['ty-space', 'a space with nothing typed is literal; inside the Latin it is part of it (and goes to the engine as typed)', ['R-2', 'V-2'],
    [...L, [100, 'key', ' '], ...keys(140, 'nh tv ', 40), [500, 'key', '.']]],
  ['ty-backspace-text', 'Backspace with nothing typed: one code point, a whole emoji, a ZWJ sequence, a flag', ['R-8', 'M-7', 'V-4'],
    [...L, [100, 'insert', 'ខ្ញុំ😀'], [120, 'backspace'], [140, 'backspace'], [160, 'insert', '👩‍👩‍👧🇰🇭'],
      [180, 'backspace'], [200, 'backspace']]],
  ['ty-backspace-while-busy', 'Backspace while a commit waits: one delete, after it', ['R-8', 'H-1', 'V-4'],
    [...L, ...keys(100, 'nh tv psar.', 1), [113, 'backspace']]],
  ['ty-pick', 'tap a suggestion: only one of the list on screen for exactly this Latin', ['R-9', 'R-11'],
    [...L, ...keys(100, 'nh tv', 40), [600, 'pick', 2], [620, 'pick', 0], ...keys(640, 'sok', 40), [740, 'pick', 1], [760, 'pick', 0]]],
  ['ty-pick-stale', 'a list for other Latin cannot be picked', ['R-9', 'M-4'],
    [...L, ...keys(100, 'nh tv', 40), [600, 'key', ' '], [601, 'pick', 0]]],
  ['ty-pick-busy', 'no pick while a commit waits', ['R-9'],
    [...L, ...keys(100, 'nh tv psar.', 1), ...keys(112, 'sok', 1), [115, 'pick', 0]]],
  ['ty-keep', '"keep as typed" commits the Latin exactly as typed (trailing space too); nothing typed: nothing', ['R-10'],
    [...L, ...keys(100, 'nh tv ', 40), [400, 'keep'], [420, 'keep']]],
  ['ty-keep-busy', '"keep as typed" while a commit waits: queued as text', ['R-10', 'H-1', 'H-5', 'H-7'],
    [...L, ...keys(100, 'ab.', 1), ...keys(104, 'cd', 1), [107, 'keep']]],
  ['ty-clear', 'Clear empties the text and the Latin and tells the worker', ['R-12'],
    [...L, ...keys(100, 'nh tv', 40), [300, 'key', '.'], ...keys(320, 'sok', 40), [500, 'clear']]],
  ['ty-clear-busy', 'Clear while a commit waits: after it', ['R-12', 'H-1'],
    [...L, ...keys(100, 'nh tv psar.', 1), [112, 'clear']]],
  ['ty-paste-marks', 'pasted text with marks: typed through the same rules', ['R-13', 'V-6'],
    [...L, [100, 'paste', 'nh tv psar, tos nham bay']]],
  ['ty-paste-leading-space', 'pasted text starting with a space, nothing typed: a literal space, then Latin', ['R-13', 'V-6'],
    [...L, [100, 'paste', ' sok sabay']]],
  ['ty-paste-newline', 'pasted lines: the #1, a newline, CR dropped', ['R-13', 'R-7'],
    [...L, [100, 'paste', 'nh tv\r\npsar\n']]],
  ['ty-paste-into-buffer', 'a paste after typed Latin: the field\'s whole value goes through the rules (the #1 on screen is used)', ['R-13', 'R-4', 'V-6'],
    [...L, ...keys(100, 'nh tv', 40), [400, 'paste', ', sok']]],
  ['ty-paste-plain', 'a paste without marks just extends the Latin', ['R-1', 'V-6'],
    [...L, ...keys(100, 'nh', 40), [200, 'paste', ' tv psar']]],
  ['ty-before-ready', 'typing before the model is ready: no #1, a mark puts the Latin in as typed; ready resends the Latin', ['R-6', 'R-15', 'M-3', 'H-4', 'H-5'],
    [...L, ...keys(10, 'nh tv', 5), [40, 'key', '.'], ...keys(45, 'sok', 5)]],
  ['ty-load-failed', 'Basic mode (load failed): Latin goes in as typed', ['R-6', 'R-16'],
    [[0, 'fail'], ...keys(10, 'nh tv', 10), [100, 'key', '.'], [120, 'enter'], ...keys(130, 'sok', 10), [200, 'enter'], [210, 'pick', 0]]],
  ['ty-failed-while-waiting', 'the load fails while a commit waits: it goes in as typed', ['R-16', 'H-6'],
    [...L, ...keys(100, 'nh tv psar.', 1), [112, 'fail']]],
  ['ty-error-update', 'an engine error on the #1: shown as nothing; a commit whose own #1 fails puts the Latin in as typed', ['Q-5', 'H-6', 'R-18'],
    [...L, ...keys(100, 'ab%', 40), [300, 'key', '.']]],
  ['ty-error-while-waiting', 'an engine error while a commit waits: that commit goes in as typed', ['Q-5', 'H-6'],
    [...L, ...keys(100, 'ab%', 1), [103, 'key', '.']]],
  ['ty-restart-waiting', 'engine switch while a commit waits: the commit gets "", so its Latin goes in as typed', ['H-6', 'R-18'],
    [...L, ...keys(100, 'nh tv psar.', 1), [112, 'restart']]],
  ['ty-restart-type-mark', 'a mark while the new engine loads: no session, "", so the Latin goes in as typed', ['H-6', 'M-3', 'R-18'],
    [...L, [300, 'restart'], ...keys(305, 'sok.', 1)]],
  ['ty-settings', 'new settings: a new session, the Latin sent again, k = 3', ['W-8', 'R-17'],
    [...L, ...keys(100, 'nh tv', 40), [600, 'settings', { k: 3 }]]],
  ['ty-greedy-only', 'greedy only: never a top-5', ['W-3'],
    [[0, 'load', { greedyOnly: true }], ...keys(100, 'nh tv', 40), [600, 'key', '.']]],
  ['ty-top5-delay-0', 'no top-5 pause (new engine + KV default): the top-5 right after the #1', ['W-3'],
    [[0, 'load', { top5DelayMs: 0 }], ...keys(100, 'nh tv', 40)]],
  ['ty-top5-empty', 'an empty top-5 is not shown; the #1 stays', ['W-3', 'R-4'],
    [...L, ...keys(100, 'ab~', 40), [600, 'key', '.']]],
  ['ty-hidden', 'the page hidden: the caches emptied, the Latin kept, typing goes on', ['SEC-3'],
    [...L, ...keys(100, 'nh tv', 40), [600, 'hidden'], ...keys(620, ' ps', 40)]],
  ['ty-hidden-during-quick', 'hidden while the #1 runs: nothing typed is kept in the caches until typed again', ['SEC-3', 'Q-3'],
    [...L, ...keys(100, 'nh jg tv sala rean jea muy', 1), [130, 'hidden']]],
  ['ty-commit-clears', 'every commit path tells the worker (it empties its caches)', ['SEC-2', 'R-11'],
    [...L, ...keys(100, 'nh tv', 40), [600, 'pick', 0], ...keys(620, 'sok', 40), [800, 'keep'], ...keys(820, 'te', 40), [1000, 'key', '!']]],
  ['ty-blank-buffer', 'a blank Latin (a tab) commits nothing before the mark', ['R-13', 'R-5'],
    [...L, [100, 'paste', '\t.']]],
  ['ty-delete-to-empty', 'Latin deleted to empty: the list goes, the worker is told commit (it empties its caches)', ['R-1', 'R-19', 'SEC-2'],
    [...L, ...keys(100, 'nh', 40), [300, 'backspace'], [340, 'backspace']]],
  ['ty-finish', 'Copy: the Latin goes in as its #1, then the whole text', ['R-14'],
    [...L, ...keys(100, 'nh tv', 40), [300, 'finish']]],
  ['ty-finish-busy', 'Copy while a commit waits: waits for it', ['R-14', 'H-1'],
    [...L, ...keys(100, 'nh tv psar', 1), [112, 'finish']]],
  ['ty-finish-empty', 'Copy with nothing: ""', ['R-14'],
    [...L, [100, 'finish']]],
  ['ty-stale-top5', 'the last top-5 stays (stale) while the Latin changes, until the Latin is blank; empty: commit', ['M-4', 'R-1', 'R-19'],
    [...L, ...keys(100, 'nh tv', 40), [600, 'key', ' '], ...keys(640, 'ps', 40), [800, 'backspace'], [820, 'backspace'],
      [840, 'backspace'], [860, 'backspace'], [880, 'backspace'], [900, 'backspace'], [920, 'backspace'], [940, 'backspace']]],
  ['ty-mark-in-flight', 'a mark while the #1 is on its way to the page: the worker answers with that #1, no new work', ['W-4', 'W-6'],
    [...L, ...keys(100, 'nh tv', 40), [272, 'key', '.']]],
  ['ty-insert-emoji', 'an emoji in Romanized Khmer: the #1, then the emoji; nothing typed: just the emoji', ['R-4', 'V-11'],
    [...L, ...keys(100, 'nh tv', 40), [300, 'insert', '😀'], [320, 'insert', '👍']]],
  ['ty-leave-sing', 'leaving Romanized Khmer with Latin typed: its #1 goes in (like Enter)', ['R-4', 'V-11'],
    [...L, ...keys(100, 'nh tv', 40), [300, 'leaveSing']]],
  ['ty-chosen-mark', 'a suggestion chosen with Alt + arrows, then a mark: that suggestion, then the mark', ['R-9', 'R-2', 'V-10'],
    [...L, ...keys(100, 'nh tv', 40), [600, 'pick', 2], [600, 'literal', '.']]],
  ['ty-sentence', 'a sentence at 120 ms per key, as a person types', ['W-2', 'R-4'],
    [...L, ...keys(100, 'nh tv psar, bong tv na.', 120)]],
  ['ty-update-dedupe', 'the same Latin again is not sent again', ['H-4'],
    [...L, ...keys(100, 'nh', 40), [200, 'input', 'nh']]],
  ['ty-late-events', '#1 for older Latin arrives after newer typing: ignored (the delete to empty between was a commit)', ['R-3', 'R-19', 'Q-4'],
    [...L, [100, 'key', 'a'], [101, 'backspace'], [102, 'key', 'b']]],
  ['ty-settings-during-top5', 'new settings while the top-5 runs: the old session stops, the new one shares the queue', ['W-8', 'Q-1', 'Q-3'],
    [...L, ...keys(100, 'nh tv psar', 40), [700, 'settings', { beams: 3, chunkWords: 4 }]]],
  ['ty-commit-during-top5', 'a pick while the next top-5 runs stops it', ['W-5', 'Q-3'],
    [...L, ...keys(100, 'nh tv', 40), [600, 'key', ' '], ...keys(640, 'psar', 40), [1015, 'pick', 0]]],
  ['ty-delete-then-clear', 'Latin deleted to empty (commit, caches emptied), a literal space, Clear: nothing more to tell the worker', ['H-4', 'R-12', 'R-19', 'H-5', 'SEC-2'],
    [...L, ...keys(100, 'nh', 40), [300, 'backspace'], [340, 'backspace'], [380, 'key', ' '], [420, 'clear']]],
  ['ty-empty-first', 'a #1 that is "" on screen: a mark puts in the Latin as typed, then the mark', ['R-4', 'R-18'],
    [...L, ...keys(100, 'a=', 40), [300, 'key', '.']]],
  ['ty-settings-during-commit', 'new settings after a waiting commit\'s #1 was queued: that #1 has no cancel check and still answers', ['W-6', 'W-8'],
    [...L, ...keys(100, 'nh tv psar.', 1), [113, 'settings', { k: 3 }]]],
  ['ty-back-to-shown', 'back to Latin whose list the worker still holds: a commit takes that list\'s #1 at once', ['W-4', 'W-6'],
    [...L, ...keys(100, 'abcdefgh', 40), [900, 'key', 'i'], [901, 'backspace'], [902, 'key', '.']]],
  ['ty-tab-enter', 'Enter with only a tab typed: "Latin typed" means not empty, so a commit (of nothing), no newline', ['R-7', 'M-9'],
    [...L, [100, 'paste', '\t'], [200, 'enter']]],
  ['ty-empty-first-in-flight', 'a #1 that is "" on its way to the page when the mark comes: the worker answers "", the Latin goes in as typed', ['W-6', 'W-4', 'R-18'],
    [...L, ...keys(100, 'a=', 40), [146, 'key', '.']]],
  // T1 (R-18): a #1 that is blank never loses the Latin ("=": the fake's quick answers "")
  ['ty-t1-enter', 'Enter with a #1 that is "" on screen: the Latin as typed, no newline', ['R-18', 'R-7', 'R-4'],
    [...L, ...keys(100, 'a=', 40), [300, 'enter']]],
  ['ty-t1-mark-waiting', 'a mark before the #1 arrived, the worker\'s #1 is "": the Latin as typed, then the mark', ['R-18', 'R-5', 'H-2'],
    [...L, ...keys(100, 'a=', 1), [102, 'key', '.']]],
  ['ty-t1-insert-emoji', 'an emoji with a #1 that is "" on screen: the Latin as typed, then the emoji', ['R-18', 'R-4', 'V-11'],
    [...L, ...keys(100, 'a=', 40), [300, 'insert', '😀']]],
  ['ty-t1-leave-sing', 'leaving Romanized Khmer with a #1 that is "": the Latin as typed', ['R-18', 'R-4', 'V-11'],
    [...L, ...keys(100, 'a=', 40), [300, 'leaveSing']]],
  ['ty-t1-finish', 'Copy with a #1 that is "": the Latin as typed is in the copied text', ['R-18', 'R-14'],
    [...L, ...keys(100, 'a=', 40), [300, 'finish']]],
  ['ty-t1-paste', 'a paste whose pieces all have a #1 that is "": each piece as typed, the marks and space kept', ['R-18', 'R-13', 'H-1'],
    [...L, [100, 'paste', 'a=, b=.']]],
  ['ty-t1-pick-best', 'tapping the #1 button when it is "": the Latin as typed', ['R-18', 'R-9', 'R-11'],
    [...L, ...keys(100, 'a=', 40), [200, 'pick', 0]]],
  ['ty-t1-queued', 'two waiting commits whose #1 are both "": each goes in as typed, in order', ['R-18', 'H-1', 'H-2'],
    [...L, ...keys(100, 'a=,b=.', 1)]],
  ['ty-t1-hidden', 'the page hidden with a #1 that is "" on screen, then a mark: the Latin as typed', ['R-18', 'SEC-3', 'R-4'],
    [...L, ...keys(100, 'a=', 40), [200, 'hidden'], [300, 'key', '.']]],
  // T2 (R-19): Latin deleted to empty is a commit (the worker empties its caches), not update("")
  ['ty-t2-delete-retype', 'Latin deleted to empty, then typed again: commit, then fresh work from an empty cache', ['R-19', 'R-1', 'SEC-2'],
    [...L, ...keys(100, 'nh', 40), [300, 'backspace'], [340, 'backspace'], ...keys(380, 'nh', 40)]],
  ['ty-t2-mid-sentence', 'after a committed word, new Latin deleted to empty: commit; a mark then goes in as itself', ['R-19', 'R-2', 'R-4'],
    [...L, ...keys(100, 'nh tv', 40), [300, 'key', '.'], ...keys(340, 'ps', 40), [500, 'backspace'], [540, 'backspace'],
      [600, 'key', '.'], ...keys(640, 'sok', 40), [800, 'key', '.']]],
  ['ty-t2-delete-during-quick', 'the field emptied (input "") while the #1 runs: commit stops the work, caches emptied', ['R-19', 'Q-3', 'SEC-2'],
    [...L, ...keys(100, 'nh jg tv sala', 1), [120, 'input', '']]],
  ['ty-t2-delete-busy', 'Latin deleted to empty while a commit waits: nothing sent until the queue runs out, then nothing to tell', ['R-19', 'H-3', 'H-5'],
    [...L, ...keys(100, 'nh tv psar.', 1), ...keys(112, 'so', 1), [114, 'backspace'], [115, 'backspace']]],
  ['ty-t2-before-ready', 'Latin deleted to empty while the model loads: the Latin was sent, so commit goes out too (no session yet: nothing to empty); typing after ready goes on', ['R-19', 'R-15', 'H-4'],
    [...L, ...keys(10, 'nh', 5), [25, 'backspace'], [30, 'backspace'], ...keys(100, 'ok', 40)]],
  ['ty-t2-hidden-then-delete', 'the page hidden, then the Latin deleted to empty: commit (caches stay empty)', ['R-19', 'SEC-3', 'SEC-2'],
    [...L, ...keys(100, 'nh tv', 40), [600, 'hidden'], [620, 'backspace'], [640, 'backspace'], [660, 'backspace'],
      [680, 'backspace'], [700, 'backspace']]],
  // an IME: the field changes by input events (several letters at once), compositionend arrives as the field's value
  ['ty-ime-compose', 'an IME: Latin by input events, a mark at compositionend; a composition cancelled to empty: commit', ['R-1', 'R-13', 'R-19'],
    [...L, [100, 'input', 'n'], [140, 'input', 'nh'], [180, 'input', 'nh t'], [220, 'input', 'nh tv'], [400, 'paste', '.'],
      [500, 'input', 'so'], [540, 'input', '']]],
  // Basic mode (no suggestions)
  ['ty-basic-delete', 'Basic mode: Latin deleted to empty (commit to the worker that has no session), then typed again as typed', ['R-16', 'R-19', 'R-6'],
    [[0, 'fail'], ...keys(10, 'ab=', 10), [50, 'backspace'], [60, 'backspace'], [70, 'backspace'], ...keys(80, 'ab=', 10), [120, 'key', '.']]],
  // T1 and T2 with no top-5 pause (the site's default since 1f1096f: new engine + KV model, top5DelayMs 0)
  ['ty-kv-t1-mark', 'no top-5 pause: a #1 that is "" and an empty top-5 (both run on every key), then a mark: the Latin as typed, then the mark', ['R-18', 'W-3', 'R-4'],
    [[0, 'load', { top5DelayMs: 0 }], ...keys(100, 'a=~', 40), [300, 'key', '.']]],
  ['ty-kv-t2-delete-retype', 'no top-5 pause: Latin deleted to empty is a commit, then typed again from an empty cache', ['R-19', 'W-3', 'SEC-2'],
    [[0, 'load', { top5DelayMs: 0 }], ...keys(100, 'nh', 40), [300, 'backspace'], [340, 'backspace'], ...keys(380, 'nh', 40)]],
  ['ty-kv-t2-delete-during-top5', 'no top-5 pause: Latin deleted to empty while its top-5 runs: commit stops it, caches emptied', ['R-19', 'W-5', 'SEC-2'],
    [[0, 'load', { top5DelayMs: 0 }], ...keys(100, 'nh', 40), [155, 'backspace'], [156, 'backspace']]],
].map(([id, about, rules, steps]) => ({ id, about, rules, steps }));

{
  const ids = SCENARIOS.map((s) => s.id);
  const dup = ids.find((x, i) => ids.indexOf(x) !== i);
  if (dup) throw new Error(`scenario id ${dup} is used twice`);
}

// ---- fixture I/O ---------------------------------------------------------------------------------------------------
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const J = (x) => JSON.stringify(x);

/** one scenario per block, one trace event per line (small diffs) */
function serialize(doc) {
  const out = ['{'];
  for (const k of ['format', 'about', 'meta', 'counts']) out.push(` ${J(k)}: ${JSON.stringify(doc[k], null, 1).replaceAll('\n', '\n ')},`);
  out.push(' "scenarios": [');
  doc.scenarios.forEach((s, i) => {
    out.push(`  {"id":${J(s.id)},"about":${J(s.about)},"rules":${J(s.rules)},`);
    out.push(`   "steps":${J(s.steps)},`);
    out.push('   "trace":[');
    s.trace.forEach((e, j) => out.push(`    ${J(e)}${j < s.trace.length - 1 ? ',' : ''}`));
    out.push('   ],');
    out.push(`   "final":${J(s.final)}}${i < doc.scenarios.length - 1 ? ',' : ''}`);
  });
  out.push(' ]', '}');
  return `${out.join('\n')}\n`;
}

async function loadModules() {
  const server = await createServer({
    root: web, configFile: false, logLevel: 'error', appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] },
  });
  try {
    const session = await server.ssrLoadModule('/src/engine/typing-session.ts');
    const composer = await server.ssrLoadModule('/src/ui/sing-composer.ts');
    return { SerialQueue: session.SerialQueue, TypingSession: session.TypingSession, Composer: composer.Composer };
  } finally {
    await server.close(); // closed before any scenario: nothing of Vite's runs on the virtual clock
  }
}

// ---- check -----------------------------------------------------------------------------------------------------
const drawn = (trace) => trace.filter((e) => e.state).map((e) => e.state);

function compare(want, got) {
  const all = J(want.trace) === J(got.trace) && J(want.final) === J(got.final);
  const outcome = J(drawn(want.trace)) === J(drawn(got.trace)) && J(want.final) === J(got.final);
  let first = '';
  if (!all) {
    const n = Math.max(want.trace.length, got.trace.length);
    for (let i = 0; i < n; i++) {
      if (J(want.trace[i]) !== J(got.trace[i])) {
        first = `trace[${i}]: fixture ${J(want.trace[i]) ?? 'none'} / now ${J(got.trace[i]) ?? 'none'}`;
        break;
      }
    }
    if (!first) first = `final: fixture ${J(want.final)} / now ${J(got.final)}`;
  }
  return { all, outcome, first };
}

async function main() {
  if (!['all', 'outcome'].includes(args.gate)) throw new Error('--gate is all or outcome');
  if (args.only && !args.check) throw new Error('--only is for --check (the fixture is always written whole)');
  const mods = await loadModules();
  const want = args.check ? JSON.parse(readFileSync(resolve(args.out), 'utf8')) : null;
  if (want && want.meta?.fake?.id !== FAKE_ID) throw new Error(`the fixture was made with fake engine "${want.meta?.fake?.id}", this generator has "${FAKE_ID}"`);
  let list = want ? want.scenarios.map(({ id, about, rules, steps }) => ({ id, about, rules, steps })) : SCENARIOS;
  if (args.only) {
    const only = args.only.split(',').map((x) => x.trim());
    const unknown = only.filter((x) => !list.some((s) => s.id === x));
    if (unknown.length) throw new Error(`--only: unknown scenario(s) ${unknown.join(', ')}`);
    list = list.filter((s) => only.includes(s.id));
  }
  const scenarios = [];
  for (const sc of list) scenarios.push({ ...sc, ...(await runScenario(mods, sc)) });
  const vite = JSON.parse(readFileSync(join(web, 'node_modules/vite/package.json'), 'utf8')).version;
  const doc = {
    format: 1,
    about: 'Golden scenarios of the Khmerophon typing loop (docs/TYPING.md section 6): the page\'s Composer and the worker\'s '
      + 'TypingSession of meta.sources, wired like client.ts and the engine worker, on the fake engine below and a virtual '
      + 'clock. Data, not code. Rebuild: node web/scripts/typing-golden.mjs. Check a rewrite: --check.',
    meta: {
      spec: 'docs/TYPING.md',
      generator: 'web/scripts/typing-golden.mjs',
      sources: Object.fromEntries(SOURCES.map((f) => [`web/${f}`, existsSync(join(web, f)) ? sha256(readFileSync(join(web, f))) : null])),
      fake: { id: FAKE_ID, defaults: DEFAULTS, warmup: WARMUP, loadMs: LOAD_MS, stepMs: STEP_MS,
        quickSteps: '1 + min(code points, 20)', candidateSteps: '3 x (1 + min(code points, 20))',
        markers: { '~': 'no candidates', '=': 'quick answers ""', '%': 'quick and candidates throw at their last step' } },
      runtime: { node: process.version, vite },
    },
    counts: { scenarios: scenarios.length, events: scenarios.reduce((a, s) => a + s.trace.length, 0) },
    scenarios,
  };
  if (!args.check) {
    mkdirSync(dirname(resolve(args.out)), { recursive: true });
    writeFileSync(resolve(args.out), serialize(doc));
    console.error(`[typing-golden] wrote ${relative(process.cwd(), resolve(args.out))}: ${J(doc.counts)}`);
    return 0;
  }
  const byId = new Map(want.scenarios.map((s) => [s.id, s]));
  const lines = ['| Scenario | Events | Identical (all) | Same outcome | First difference |', '|---|---|---|---|---|'];
  let failed = 0;
  for (const s of scenarios) {
    const r = compare(byId.get(s.id), s);
    const ok = args.gate === 'all' ? r.all : r.outcome;
    if (!ok) failed++;
    if (!r.all) lines.push(`| ${s.id} | ${s.trace.length} | no | ${r.outcome ? 'yes' : '**no**'} | ${r.first.replaceAll('|', '\\|').slice(0, 300)} |`);
  }
  const same = scenarios.length - lines.length + 2;
  mkdirSync(dirname(resolve(args['check-out'])), { recursive: true });
  writeFileSync(resolve(args['check-out']), serialize(doc));
  console.log([`## Typing golden check (--gate ${args.gate}${args.only ? `, only ${args.only}` : ''})`, '',
    `${scenarios.length} scenarios, ${same} identical in every event${lines.length > 2 ? ':' : '.'}`, '',
    ...(lines.length > 2 ? [...lines, ''] : []), `Result: ${failed === 0 ? 'PASS' : '**FAIL**'}`, ''].join('\n'));
  console.error(`[typing-golden] fresh results in ${relative(process.cwd(), resolve(args['check-out']))}`);
  return failed === 0 ? 0 : 1;
}

main().then((code) => process.exit(code), (e) => {
  console.error(`typing-golden: ${e instanceof Error ? e.stack : e}`);
  process.exit(2);
});
