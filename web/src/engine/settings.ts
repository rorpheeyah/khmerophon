/** Engine settings. Defaults = the Android app (and tools/model/eval.py). */
export interface EngineSettings {
  /** beam size of the top-k search (MiniModel.topK default: 5) */
  beams: number;
  /** candidates returned (MiniModel.topK default k = 5; LiveEngine.candidates uses 5) */
  k: number;
  /** words per chunk (LiveEngine default chunkWords = 6) */
  chunkWords: number;
  /**
   * Experiment, not in the app: never run the beam search. #1 is greedy, the candidate list is that one
   * greedy result, and finished chunks are also greedy. false = app behaviour.
   */
  greedyOnly: boolean;
  /** typing pause before the top-k search runs (AkkharaIME.TOP5_DELAY_MS = 200) */
  top5DelayMs: number;
}

export const DEFAULT_SETTINGS: Readonly<EngineSettings> = Object.freeze({
  beams: 5,
  k: 5,
  chunkWords: 6,
  greedyOnly: false,
  top5DelayMs: 200,
});

/**
 * Top-5 pause with the new engine and the KV-cache model: none (owner 2026-12-02, "turn off the 200 ms wait for new +
 * KV"; its top-5 p95 is 29.4 ms per key, docs/BENCHMARKS.md). The port and the original model keep 200 ms. The page
 * applies it as that pairing's app default (engine/client.ts defaultsFor); the engine's own default stays 200 (ST-3).
 */
export const KV_TOP5_DELAY_MS = 0;

/** Warm-up text of AkkharaIME.loadModel(): the first run is slower. */
export const WARMUP_TEXT = 'nh jg tv sala rean';

/**
 * Security-by-Default (docs/ENGINE.md S-6, PLAN E-4; owner 2026-12-02: "Yes, clear when hidden"): when the page is
 * hidden, the engine's caches of typed text are emptied (the buffer itself stays), as at every commit. Required
 * behaviour, not a setting the page offers; this constant is only the one place it is wired. The port
 * (src/engine/worker.ts, deleted in step E3) has no such cache clear and ignores the message.
 */
export const FORGET_WHEN_HIDDEN = true;
