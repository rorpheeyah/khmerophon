/**
 * Per-key latency like tools/model/bench.py (steps 2 and 3), in the browser:
 *   warm-up quick(WARMUP_TEXT); then for each sentence ONE LiveEngine, one character at a time with the
 *   keyboard's Sing-mode rules. Letter key = time quick() (#1, greedy) then candidates() (top-5). Unlike
 *   the app, top-5 runs on every key (no 200 ms pause). Spaces with text in the buffer are reported apart;
 *   , . ? " ! commit (a cache hit). Each keystroke counts once with its median over the passes; p50/p95
 *   (numpy linear) over the keystrokes of each kind.
 */
import { direct, type Exec } from './evalrun';
import { PUNCT } from './ime';
import { isBlank } from './kt';
import { LiveEngine } from './live';
import type { MiniModel } from './model';
import { DEFAULT_SETTINGS, WARMUP_TEXT, type EngineSettings } from './settings';
import { median, p50p95, type P50P95 } from './stats';

export interface BenchResult {
  repeat: number;
  sentences: number;
  counts: Record<'letter' | 'space' | 'punct' | 'space_empty' | 'punct_empty' | 'other', number>;
  letter_quick: P50P95;
  letter_top5: P50P95;
  space_quick: P50P95;
  space_top5: P50P95;
  punct_commit: P50P95;
  warmup_ms: number;
  /** batch size -> calls and mean ms per decoder call */
  decoder_steps: Record<string, { calls: number; mean_ms: number }>;
  /** the new engine's counters over the timed passes (docs/ENGINE.md §4); absent for the port */
  engine?: { encoder_runs_per_key: number; ms_outside_decoder_per_beam_step: number;
    bytes_per_decoder_step: number; first_steps_reused: number; decoder_kind: string };
}

/** What the bench needs from an engine and its model; the port (live.ts) by default. */
export interface BenchKit {
  newEngine(settings: Partial<EngineSettings>): { quick(text: string): Promise<string>; candidates(text: string): Promise<string[]> };
  decoderStats: Map<number, [number, number]>;
  /** the new engine's counters (src/engine2/net.ts Counters) */
  counters?: { clear(): void; encoderRuns: number; beamSteps: number; beamOutsideMs: number; steps: number;
    stepBytes: number; firstStepHits: number };
  kind?: string;
}

type Kind = 'letter' | 'space';

/** `exec` runs each sentence (and the warm-up) as one piece of model work, see evalrun.ts Exec. */
export async function benchTyping(model: MiniModel | BenchKit, sentences: readonly string[], repeat = 5,
                                  settings: Partial<EngineSettings> = {}, exec: Exec = direct): Promise<BenchResult> {
  const s = { ...DEFAULT_SETTINGS, ...settings };
  const kit: BenchKit = 'newEngine' in model ? model
    : { newEngine: (x) => new LiveEngine(model, x), decoderStats: model.decoderStats };
  const warmupMs = await exec(async () => {
    const t0 = performance.now();
    await kit.newEngine(s).quick(WARMUP_TEXT); // warm-up, not timed in the per-key numbers
    return performance.now() - t0;
  });
  let t = 0;
  kit.decoderStats.clear();
  kit.counters?.clear();

  // [pass][keystroke]
  const runs: Record<Kind, { quick: number[][]; top5: number[][] }> = {
    letter: { quick: [], top5: [] }, space: { quick: [], top5: [] },
  };
  const commits: number[][] = [];
  let counts: BenchResult['counts'] = { letter: 0, space: 0, punct: 0, space_empty: 0, punct_empty: 0, other: 0 };
  for (let pass = 0; pass < repeat; pass++) {
    for (const k of ['letter', 'space'] as const) { runs[k].quick.push([]); runs[k].top5.push([]); }
    commits.push([]);
    counts = { letter: 0, space: 0, punct: 0, space_empty: 0, punct_empty: 0, other: 0 };
    for (const sentence of sentences) {
      await exec(async () => { // one sentence = one piece of model work
        const engine = kit.newEngine(s);
        let buf = '';
        for (const ch of sentence) {
          if (PUNCT.has(ch)) { // onText(): commitBest(), then the mark as typed
            if (buf.length > 0 && !isBlank(buf)) {
              t = performance.now();
              await engine.candidates(buf); // the ready top-5 (cache hit); commitBest takes [0]
              commits[pass]!.push(performance.now() - t);
              counts.punct++;
            } else counts.punct_empty++;
            buf = '';
            continue;
          }
          if (ch === ' ' && buf.length === 0) { counts.space_empty++; continue; } // literal space
          buf += ch;
          if (isBlank(buf)) { counts.other++; continue; }
          const kind: Kind = ch === ' ' ? 'space' : 'letter';
          t = performance.now();
          await engine.quick(buf);
          const t1 = performance.now();
          await engine.candidates(buf);
          const t2 = performance.now();
          runs[kind].quick[pass]!.push(t1 - t);
          runs[kind].top5[pass]!.push(t2 - t1);
          counts[kind]++;
        }
      });
    }
  }
  const perKey = (series: number[][]): number[] => {
    const n = series[0]?.length ?? 0;
    return Array.from({ length: n }, (_, i) => median(series.map((p) => p[i]!)));
  };
  const steps: BenchResult['decoder_steps'] = {};
  for (const [b, [calls, ms]] of [...kit.decoderStats.entries()].sort((x, y) => x[0] - y[0])) {
    steps[String(b)] = { calls, mean_ms: ms / calls };
  }
  const c = kit.counters;
  const keys = repeat * (counts.letter + counts.space + counts.punct); // the timed keys
  return {
    ...(c ? { engine: {
      encoder_runs_per_key: keys ? c.encoderRuns / keys : 0,
      ms_outside_decoder_per_beam_step: c.beamSteps ? c.beamOutsideMs / c.beamSteps : 0,
      bytes_per_decoder_step: c.steps ? c.stepBytes / c.steps : 0,
      first_steps_reused: c.firstStepHits, decoder_kind: kit.kind ?? '?',
    } } : {}),
    repeat, sentences: sentences.length, counts,
    letter_quick: p50p95(perKey(runs.letter.quick)), letter_top5: p50p95(perKey(runs.letter.top5)),
    space_quick: p50p95(perKey(runs.space.quick)), space_top5: p50p95(perKey(runs.space.top5)),
    punct_commit: p50p95(perKey(commits)), warmup_ms: warmupMs, decoder_steps: steps,
  };
}
