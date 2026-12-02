/**
 * The model thread (AkkharaIME's `worker` executor): owns the MiniModel, the LiveEngine and the typing
 * session. The main thread only sends the buffer text and shows the results.
 *
 * One worker per page, kept for the page's whole life: the Playground and the Parity check are views of one
 * page (ui/router.ts), so switching between them never loads the model again. The parity view's eval, bench
 * and diagnostics run here too ('call' messages), on the same model, so the page's thread never runs the model.
 * Their model work goes through the typing queue one row or sentence at a time: a keystroke in the playground
 * gets its #1 between two rows.
 */
import { benchTyping } from './bench';
import { runEval, type EvalDoc, type Exec } from './evalrun';
import { FAKE_MODEL_ID, fakeSessions } from './fake';
import { decodeUtf8 } from './kt';
import { LiveEngine } from './live';
import { ABBREVIATIONS_FILE, DECODER_FILE, ENCODER_FILE, MiniModel, TOKENIZER_FILE, type LoadTimes } from './model';
import type { CallRequest, EvalCall, EvalCallResult, FromWorker, LoadProgress, ToWorker } from './protocol';
import { macrotask, SerialQueue, TypingSession } from './session';
import { WARMUP_TEXT, type EngineSettings } from './settings';
import { parseAbbreviations, Tokenizer } from './tokenizer';

const scope = self as unknown as {
  postMessage(m: FromWorker): void;
  onmessage: ((e: MessageEvent<ToWorker>) => void) | null;
};
const post = (m: FromWorker): void => scope.postMessage(m);
const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

let model: MiniModel | null = null;
let modelUrl = '';
let session: TypingSession | null = null;
const queue = new SerialQueue(); // shared by every session and the parity calls: one model call at a time

/** Settles when the load that is running (or the last one) ends. */
let loading: Promise<MiniModel> | null = null;

/** Parity calls: one row or sentence at a time in the typing queue, after letting waiting messages in. */
const exec: Exec = async (work) => {
  await macrotask(); // an 'update' that arrived meanwhile queues its quick() before our next piece
  return queue.run(work);
};

function newSession(settings: Partial<EngineSettings>): TypingSession {
  const engine = new LiveEngine(model!, settings); // new settings = new engine = empty cache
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
  if (model || loading) return; // loaded or loading: the page asked twice
  modelUrl = url;
  loading = (async () => {
    const m = await MiniModel.load(url, progress, { runtime });
    model = m;
    session = newSession(settings);
    progress({ stage: 'warmup' });
    const t = performance.now();
    await session.warmUp(WARMUP_TEXT);
    post({ type: 'loaded', info: {
      loadTimes: m.loadTimes!, warmupMs: performance.now() - t,
      abbreviations: m.abbreviations.size, ortVersion: m.ortVersion,
      settings: { ...session.engine.settings },
    } });
    return m;
  })();
  loading.catch((e: unknown) => {
    model = null;
    session = null;
    loading = null; // a new 'load' tries again (the page's Retry starts a fresh worker anyway)
    post({ type: 'loadFailed', message: errorText(e) });
  });
}

/** The loaded model; waits for a load that is running. */
async function loadedModel(): Promise<MiniModel> {
  if (model) return model;
  if (loading) return loading;
  throw new Error('the model is not loaded (no load was asked for, or it failed)');
}

// ---- parity calls --------------------------------------------------------------------------------------------
async function fetchBytes(url: string, optional = false): Promise<Uint8Array | undefined> {
  const u = new URL(url, modelUrl || self.location.href);
  if (u.origin !== self.location.origin) throw new Error(`same-origin files only: ${u.href}`);
  const r = await fetch(u, { credentials: 'same-origin' });
  if (!r.ok) {
    if (optional) return undefined;
    throw new Error(`${u.pathname}: HTTP ${r.status}${u.pathname.includes('/models/') ? ' (run "npm run model" in web/)' : ''}`);
  }
  return new Uint8Array(await r.arrayBuffer());
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  if (!crypto.subtle) throw new Error('SHA-256 needs a secure context (https or localhost)');
  const d = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>);
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * SHA-256 of the model files, read again from the same URLs the model was loaded from (the offline copy or
 * the HTTP cache: a few ms). Not kept from the load, so the page does not hold 18 MB it rarely needs.
 */
let realHashes: Promise<Record<string, string>> | null = null;
function modelHashes(): Promise<Record<string, string>> {
  realHashes ??= (async () => {
    const out: Record<string, string> = {};
    for (const [i, name] of [ENCODER_FILE, DECODER_FILE, TOKENIZER_FILE, ABBREVIATIONS_FILE].entries()) {
      const b = await fetchBytes(new URL(name, modelUrl).href, i === 3);
      if (b) out[name] = await sha256Hex(b);
    }
    return out;
  })();
  realHashes.catch(() => { realHashes = null; });
  return realHashes;
}

interface Fake { model: MiniModel; sha256: Record<string, string>; load: LoadTimes }
let fake: Promise<Fake> | null = null;
/** The fake model (fake.ts) with the real tokenizer and abbreviations: no ONNX session. */
function fakeModel(): Promise<Fake> {
  fake ??= (async () => {
    const t0 = performance.now();
    const tok = (await fetchBytes(new URL(TOKENIZER_FILE, modelUrl).href))!;
    const abbr = await fetchBytes(new URL(ABBREVIATIONS_FILE, modelUrl).href, true);
    const tokenizer = Tokenizer.fromJsonText(decodeUtf8(tok));
    const { encoder, decoder } = fakeSessions(Math.max(...tokenizer.vocab.values()) + 1);
    const m = MiniModel.fromSessions(encoder, decoder, tokenizer, abbr ? parseAbbreviations(decodeUtf8(abbr)) : new Map());
    const ms = performance.now() - t0;
    const load: LoadTimes = { fetchMs: ms, encoderSessionMs: 0, decoderSessionMs: 0, parseMs: 0, totalMs: ms,
      bytes: tok.byteLength + (abbr?.byteLength ?? 0) };
    m.loadTimes = load;
    const sha256: Record<string, string> = { [TOKENIZER_FILE]: await sha256Hex(tok) };
    if (abbr) sha256[ABBREVIATIONS_FILE] = await sha256Hex(abbr);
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
  let m: MiniModel;
  let sha256: Record<string, string>;
  let load: LoadTimes;
  if (o.fake) ({ model: m, sha256, load } = await fakeModel());
  else {
    m = (await loadedModel()).fork(); // own decoder stats: typing meanwhile does not count in the bench
    sha256 = await modelHashes();
    load = m.loadTimes!;
  }
  const doc: EvalDoc = await runEval(m, { realChat: o.realChat, context: o.context }, {
    settings: o.settings,
    modelDir: o.fake ? `fake:${FAKE_MODEL_ID}` : new URL(modelUrl).pathname,
    sha256,
    runtime: { 'onnxruntime-web': m.ortVersion, userAgent: navigator.userAgent, ...(o.fake ? { fake: o.fake } : {}) },
    onRow: (i, n) => say(`Typing row ${i} of ${n}`),
    exec,
  });
  let bench = null;
  if (o.bench) {
    say('Timing per key…');
    bench = await benchTyping(m, doc.real_chat.rows.map((r) => r.sing), o.bench.repeat, o.settings, exec);
  }
  return { doc, bench, load };
}

async function call(req: number, c: CallRequest): Promise<unknown> {
  switch (c.op) {
    case 'eval': return evalCall(req, c.args);
    case 'direct': {
      const m = await loadedModel();
      const a = c.args;
      return exec(() => new LiveEngine(m, a.settings).candidates(a.text));
    }
    case 'topK': {
      const m = await loadedModel();
      return exec(() => m.topK(c.args.text, c.args.k, c.args.beams));
    }
    case 'greedy': {
      const m = await loadedModel();
      return exec(() => m.greedy(c.args.text));
    }
    case 'encode': return (await loadedModel()).tokenizer.encode(c.args.text);
    case 'logProbsAfter': {
      const m = await loadedModel();
      const rows = await exec(() => m.logProbsAfter(c.args.text, c.args.prefixes));
      return rows.map((r) => Array.from(r));
    }
    case 'cacheInfo': return null; // the port has no cache readout (docs/ENGINE.md S-6 is the new engine's)
  }
}

scope.onmessage = (ev: MessageEvent<ToWorker>) => {
  const m = ev.data;
  switch (m.type) {
    case 'load':
      load(m.modelUrl, m.settings, m.runtime);
      break;
    case 'settings':
      if (!model) return;
      session?.commit(); // stops pending work of the old session
      session = newSession(m.settings);
      post({ type: 'settings', settings: { ...session.engine.settings } });
      break;
    case 'update':
      session?.update(m.text);
      break;
    case 'commit':
      session?.commit();
      break;
    case 'commitBest':
      if (!session) { post({ type: 'committed', req: m.req, best: '' }); return; }
      session.commitBest()
        .then((best) => post({ type: 'committed', req: m.req, best }))
        .catch((e) => {
          post({ type: 'committed', req: m.req, best: '' }); // never leave the page waiting
          post({ type: 'error', message: errorText(e) });
        });
      break;
    case 'call':
      call(m.req, m.call).then(
        (value) => post({ type: 'result', req: m.req, value }),
        (e: unknown) => post({ type: 'failed', req: m.req, message: errorText(e) }),
      );
      break;
  }
};
