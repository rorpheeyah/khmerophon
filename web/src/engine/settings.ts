import type { EnglishMode } from '../engine2/lists';

/**
 * Engine settings (docs/ENGINE.md §1.4). The model's defaults are the upstream defaults (also tools/model/eval.py's);
 * the word lists (§2.16) are ours and have no upstream counterpart.
 */
export interface EngineSettings {
  /** beam size of the top-k search (upstream default 5) */
  beams: number;
  /** candidates returned (upstream default 5) */
  k: number;
  /** words per chunk (upstream default 6; ENGINE.md C-1) */
  chunkWords: number;
  /**
   * Experiment, not in the app: never run the beam search. #1 is greedy, the candidate list is that one
   * greedy result, and finished chunks are also greedy. false = app behaviour.
   */
  greedyOnly: boolean;
  /** typing pause before the top-k search runs (upstream default 200 ms; docs/TYPING.md W-2) */
  top5DelayMs: number;
  /**
   * The owner's English chat words (src/lists/english-words.tsv, ENGINE.md WL-5): 'first' = the Khmer in #1 and the
   * word as typed right after it; 'extra' = #1 as the model gave it, the Khmer right after it; 'off' = not used.
   * Default 'first': the owner's pick, 2026-12-10.
   */
  englishWords: EnglishMode;
  /** The owner's preferred readings (src/lists/preferred-readings.tsv, ENGINE.md WL-7): put first when offered. */
  preferred: boolean;
}

export const DEFAULT_SETTINGS: Readonly<EngineSettings> = Object.freeze({
  beams: 5,
  k: 5,
  chunkWords: 6,
  greedyOnly: false,
  top5DelayMs: 200,
  englishWords: 'first',
  preferred: true,
});

/**
 * Top-5 pause with the new engine and the KV-cache model: none (owner 2026-12-02, "turn off the 200 ms wait for new +
 * KV"; its top-5 p95 is 29.4 ms per key, docs/BENCHMARKS.md). The original model keeps 200 ms. The page applies it
 * as that model's app default (engine/client.ts defaultsFor); the engine's own default stays 200 (ST-3).
 */
export const KV_TOP5_DELAY_MS = 0;

/** Warm-up text (upstream default; ENGINE.md §1.4, TYPING.md W-7): one #1 after a load, the first run is slower. */
export const WARMUP_TEXT = 'nh jg tv sala rean';

/**
 * Security-by-Default (docs/ENGINE.md S-6, PLAN E-4; owner 2026-12-02: "Yes, clear when hidden"): when the page is
 * hidden, the engine's caches of typed text are emptied (the buffer itself stays), as at every commit. Required
 * behaviour, not a setting the page offers; this constant is only the one place it is wired.
 */
export const FORGET_WHEN_HIDDEN = true;
