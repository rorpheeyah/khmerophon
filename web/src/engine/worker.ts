/**
 * The model thread (AkkharaIME's `worker` executor): owns the MiniModel, the LiveEngine and the typing
 * session. The main thread only sends the buffer text and shows the results.
 */
import { LiveEngine } from './live';
import { MiniModel } from './model';
import type { FromWorker, ToWorker } from './protocol';
import { SerialQueue, TypingSession } from './session';
import { WARMUP_TEXT, type EngineSettings } from './settings';

const scope = self as unknown as {
  postMessage(m: FromWorker): void;
  onmessage: ((e: MessageEvent<ToWorker>) => void) | null;
};
const post = (m: FromWorker): void => scope.postMessage(m);
const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

let model: MiniModel | null = null;
let session: TypingSession | null = null;
const queue = new SerialQueue(); // shared by every session: one model call at a time

function newSession(settings: Partial<EngineSettings>): TypingSession {
  const engine = new LiveEngine(model!, settings); // new settings = new engine = empty cache
  return new TypingSession(engine, {
    onQuick: (e) => post({ type: 'quick', ...e }),
    onTop5: (e) => post({ type: 'top5', ...e }),
    onIdle: () => post({ type: 'idle' }),
    onError: (e) => post({ type: 'error', message: errorText(e) }),
  }, { queue });
}

scope.onmessage = (ev: MessageEvent<ToWorker>) => {
  const m = ev.data;
  switch (m.type) {
    case 'load':
      void (async () => {
        try {
          model = await MiniModel.load(m.modelUrl);
          session = newSession(m.settings);
          const t = performance.now();
          await session.warmUp(WARMUP_TEXT);
          post({ type: 'loaded', info: {
            loadTimes: model.loadTimes!, warmupMs: performance.now() - t,
            abbreviations: model.abbreviations.size, ortVersion: model.ortVersion,
            settings: { ...session.engine.settings },
          } });
        } catch (e) {
          post({ type: 'error', message: `model failed to load: ${errorText(e)}` });
        }
      })();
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
        .catch((e) => post({ type: 'error', message: errorText(e) }));
      break;
  }
};
