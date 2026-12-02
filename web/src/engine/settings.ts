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

/** Warm-up text of AkkharaIME.loadModel(): the first run is slower. */
export const WARMUP_TEXT = 'nh jg tv sala rean';

/**
 * Security-by-Default (docs/ENGINE.md S-6, PLAN E-4; owner 2026-12-02: "Yes, clear when hidden"): when the page is
 * hidden, the engine's caches of typed text are emptied (the buffer itself stays), as at every commit. Required
 * behaviour, not a setting the page offers; this constant is only the one place it is wired. The port
 * (src/engine/worker.ts, deleted in step E3) has no such cache clear and ignores the message.
 */
export const FORGET_WHEN_HIDDEN = true;
