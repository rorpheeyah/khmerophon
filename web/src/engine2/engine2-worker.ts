/**
 * Khmerophon engine v2 in a Web Worker: the engine thread of the page (docs/ENGINE.md §1.2, §1.3,
 * src/engine/protocol.ts); the page, the parity view and web/scripts/engine-golden.mjs talk to it through those
 * messages. The typing loop (#1 now, top-5 after the pause) is src/engine/typing-session.ts (docs/TYPING.md).
 *
 * What is new here: the model folder is checked against this build's pins before any session (load.ts); the
 * engine's caches of typed text are emptied on every commit and, when the page asks ('forget'), when it is hidden;
 * every engine gets the owner's word lists, bundled with this script (docs/ENGINE.md §2.16).
 *
 * Our own code. The model is akkhara-mini by Ing Muyleang (Apache-2.0).
 */
import { benchTyping } from '../engine/bench';
import { runEval, type EvalDoc, type Exec, type RowTyper } from '../engine/evalrun';
import { FAKE_MODEL_ID, fakeSessions } from '../engine/fake';
import type { CallRequest, EvalCall, EvalCallResult, FromWorker, LoadProgress, ToWorker } from '../engine/protocol';
import { macrotask, SerialQueue, TypingSession } from '../engine/typing-session';
import { WARMUP_TEXT, type EngineSettings } from '../engine/settings';
import { Engine } from './engine';
import { typeRow } from './keys';
import { parseLists } from './lists';
import { loadModel, type Loaded } from './load';
import { Net } from './net';
import { Translator, type LoadTimes } from './translator';
import { parseAbbreviations, Vocab } from './vocab';
import englishWordsText from '../lists/english-words.tsv?raw';
import preferredReadingsText from '../lists/preferred-readings.tsv?raw';

/** The owner's word lists (docs/ENGINE.md §2.16), bundled with this worker: fixed data, never changed by typing. */
const LISTS = parseLists(englishWordsText, preferredReadingsText);

const scope = self as unknown as {
  postMessage(m: FromWorker): void;
  onmessage: ((e: MessageEvent<ToWorker>) => void) | null;
};
const post = (m: FromWorker): void => scope.postMessage(m);
/** Errors are fixed words, file names and numbers; never typed text (S-5). */
const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

let loadedModel: Loaded | null = null;
let modelUrl = '';
let engine: Engine | null = null;
let session: TypingSession | null = null;
const queue = new SerialQueue(); // one model task at a time: typing and parity calls (O-2)
let loading: Promise<Loaded> | null = null;

/** Parity calls: one row or sentence at a time in the typing queue, after letting waiting messages in. */
const exec: Exec = async (work) => {
  await macrotask();
  return queue.run(work);
};

function newSession(settings: Partial<EngineSettings>): TypingSession {
  engine?.clear();
  engine = new Engine(loadedModel!.model, settings, LISTS); // new settings = new engine = empty caches (ST-2)
  return new TypingSession(engine, {
    onQuick: (e) => post({ type: 'quick', ...e }),
    onTop5: (e) => post({ type: 'top5', ...e }),
    onIdle: () => post({ type: 'idle' }),
    onError: (e) => post({ type: 'error', message: errorText(e) }),
  }, { queue });
}

/** Progress to the page: every stage change at once, bytes at most every 50 ms (and the last chunk). */
let lastBytesPost = 0;
function progress(p: LoadProgress): void {
  if (p.stage === 'download') {
    const now = performance.now();
    const last = p.total !== null && p.loaded >= p.total;
    if (!last && p.loaded > 0 && now - lastBytesPost < 50) return;
    lastBytesPost = now;
  }
  post({ type: 'progress', progress: p });
}

function load(url: string, settings: Partial<EngineSettings>, runtime: boolean): void {
  if (loadedModel || loading) return; // loaded or loading: the page asked twice
  modelUrl = url;
  loading = (async () => {
    const l = await loadModel(url, progress, { runtime });
    loadedModel = l;
    session = newSession(settings);
    progress({ stage: 'warmup' });
    const t = performance.now();
    await session.warmUp(WARMUP_TEXT);
    post({ type: 'loaded', info: {
      loadTimes: l.model.loadTimes! as never, warmupMs: performance.now() - t,
      abbreviations: l.model.abbreviations.size, ortVersion: l.model.ortVersion,
      lists: { english: LISTS.english.size, preferred: LISTS.preferred.size },
      settings: { ...engine!.settings },
    } });
    return l;
  })();
  loading.catch((e: unknown) => {
    loadedModel = null;
    session = null;
    engine = null;
    loading = null;
    post({ type: 'loadFailed', message: errorText(e) });
  });
}

async function model(): Promise<Loaded> {
  if (loadedModel) return loadedModel;
  if (loading) return loading;
  throw new Error('the model is not loaded (no load was asked for, or it failed)');
}

const typerOf = (m: Translator): RowTyper => (settings) => {
  const e = new Engine(m, settings, LISTS);
  return (sing) => typeRow(e, sing);
};

interface Fake { model: Translator; sha256: Record<string, string>; load: LoadTimes }
let fake: Promise<Fake> | null = null;
/** The fake model (engine/fake.ts) with the loaded model's tokenizer and abbreviations: no ONNX session. */
function fakeModel(): Promise<Fake> {
  fake ??= (async () => {
    const l = await model();
    const t0 = performance.now();
    const vocab = Vocab.parse(l.tokenizerText);
    const table = l.abbreviationsText === null ? new Map<string, string>() : parseAbbreviations(l.abbreviationsText);
    const s = fakeSessions(vocab.size);
    const m = new Translator(new Net(s.encoder, s.decoder), vocab, table);
    const ms = performance.now() - t0;
    const load: LoadTimes = { fetchMs: 0, encoderSessionMs: 0, decoderSessionMs: 0, parseMs: ms, totalMs: ms, bytes: 0 };
    m.loadTimes = load;
    const sha256: Record<string, string> = {};
    for (const [name, h] of Object.entries(l.sha256)) if (/\.(json|tsv)$/.test(name)) sha256[name] = h;
    return { model: m, sha256, load };
  })();
  fake.catch(() => { fake = null; });
  return fake;
}

async function evalCall(req: number, o: EvalCall): Promise<EvalCallResult> {
  if (o.fake !== undefined && o.fake !== FAKE_MODEL_ID) {
    throw new Error(`fake model "${o.fake}" requested, this build has "${FAKE_MODEL_ID}"`);
  }
  const say = (text: string): void => post({ type: 'callProgress', req, text });
  let m: Translator;
  let sha256: Record<string, string>;
  let load: LoadTimes;
  if (o.fake) ({ model: m, sha256, load } = await fakeModel());
  else {
    const l = await model();
    m = l.model.fork(); // own counters: typing meanwhile does not count in the bench
    sha256 = l.sha256;
    load = m.loadTimes!;
  }
  const doc: EvalDoc = await runEval(m, { realChat: o.realChat, context: o.context }, {
    settings: o.settings,
    typer: typerOf(m),
    modelDir: o.fake ? `fake:${FAKE_MODEL_ID}` : new URL(modelUrl).pathname,
    sha256,
    runtime: { 'onnxruntime-web': m.ortVersion, userAgent: navigator.userAgent, engine: `v2 (${m.kind})`,
      ...(o.fake ? { fake: o.fake } : {}) },
    onRow: (i, n) => say(`Typing row ${i} of ${n}`),
    exec,
  });
  let bench = null;
  if (o.bench) {
    say('Timing per key…');
    bench = await benchTyping({
      newEngine: (s) => new Engine(m, s, LISTS), decoderStats: m.decoderStats, counters: m.counters, kind: m.kind,
    }, doc.real_chat.rows.map((r) => r.sing), o.bench.repeat, o.settings, exec);
  }
  return { doc, bench, load: load as never };
}

async function call(req: number, c: CallRequest): Promise<unknown> {
  switch (c.op) {
    case 'eval': return evalCall(req, c.args);
    case 'direct': {
      const m = (await model()).model;
      const a = c.args;
      return exec(() => new Engine(m, a.settings, LISTS).candidates(a.text));
    }
    case 'topK': {
      const m = (await model()).model;
      return exec(() => m.topK(c.args.text, c.args.k, c.args.beams));
    }
    case 'greedy': {
      const m = (await model()).model;
      return exec(() => m.greedy(c.args.text));
    }
    case 'encode': return (await model()).model.encode(c.args.text);
    case 'logProbsAfter': {
      const m = (await model()).model;
      const rows = await exec(() => m.logProbsAfter(c.args.text, c.args.prefixes));
      return rows.map((r) => Array.from(r));
    }
    case 'cacheInfo': return engine ? { chunks: engine.cacheSize, sources: engine.sourceCount } : null;
  }
}

scope.onmessage = (ev: MessageEvent<ToWorker>) => {
  const m = ev.data;
  switch (m.type) {
    case 'load':
      load(m.modelUrl, m.settings, m.runtime);
      break;
    case 'settings':
      if (!loadedModel) return;
      session?.commit(); // stops pending work of the old session
      session = newSession(m.settings);
      post({ type: 'settings', settings: { ...engine!.settings } });
      break;
    case 'update':
      engine?.resume(); // typed text again: the page is in use
      session?.update(m.text);
      break;
    case 'commit':
      session?.commit();
      engine?.clear(); // decision 4: typed text leaves the caches at every commit
      break;
    case 'commitBest': {
      if (!session) { post({ type: 'committed', req: m.req, best: '' }); return; }
      const e = engine;
      session.commitBest()
        .then((best) => post({ type: 'committed', req: m.req, best }))
        .catch((err) => {
          post({ type: 'committed', req: m.req, best: '' }); // never leave the page waiting
          post({ type: 'error', message: errorText(err) });
        })
        .finally(() => e?.clear()); // after the #1 is known: it may come from the cache (L-1)
      break;
    }
    case 'forget':
      engine?.forget(); // the page was hidden: empty the caches, keep nothing until the next typed text (E-4)
      break;
    case 'call':
      call(m.req, m.call).then(
        (value) => post({ type: 'result', req: m.req, value }),
        (e: unknown) => post({ type: 'failed', req: m.req, message: errorText(e) }),
      );
      break;
  }
};
