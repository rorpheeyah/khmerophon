/**
 * A fake, deterministic akkhara-mini for LOGIC parity: the same integer-hash logits in TypeScript and in
 * Python (web/parity/fake_reference.py), exact in float32 and full of ties. With it, the browser engine
 * (src/engine2) and the Python reference of the engine and keyboard rules must agree on every output,
 * independent of ONNX Runtime kernels. Spec "fnv1a-v1" (keep both files in step):
 *
 *   encoder: hidden[0, i, 0] = ids[i]                                   (dim 1)
 *   decoder: for each batch row, src = round(hidden[row, :, 0]) (n ids incl. </s>), prefix p (t ids, PAD first)
 *     base     = fnv1a([0xC0FFEE, n, ...src, t, ...p])
 *     h(v)     = mix(base, v)   for every token v < V
 *     logit[v] = ((h(v) % 64) - 32) / 8                                 (-4 .. 3.875, step 1/8)
 *     if t - 1 < n - 1: logit[3 + (src[t-1] * 7 + 3) % (V - 3)] += 3     (follow the input, with noise)
 *     else:             logit[EOS] += 6                                  (input used up: end)
 *     only the last position is filled; the rest of [b, t, V] is 0
 */
import type { SessionLike, TensorLike } from '../engine2/net';
import { EOS } from '../engine2/vocab';

export const FAKE_MODEL_ID = 'fnv1a-v1';

function fnv1a(xs: readonly number[]): number {
  let h = 2166136261;
  for (const x of xs) h = Math.imul(h ^ x, 16777619) >>> 0;
  return h;
}

function mix(base: number, v: number): number {
  let h = Math.imul(base ^ v, 16777619) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 0x5bd1e995) >>> 0;
  h = (h ^ (h >>> 15)) >>> 0;
  return h;
}

export function fakeSessions(vocabSize: number): { encoder: SessionLike; decoder: SessionLike } {
  const V = vocabSize;
  const encoder: SessionLike = {
    outputNames: ['encoder_hidden_states'],
    async run(feeds) {
      const ids = feeds['input_ids']!.data as BigInt64Array;
      const hidden = Float32Array.from(ids, (x) => Number(x));
      const out: TensorLike = { dims: [1, ids.length, 1], data: hidden };
      return { encoder_hidden_states: out };
    },
  };
  const decoder: SessionLike = {
    outputNames: ['logits'],
    async run(feeds) {
      const dec = feeds['decoder_input_ids']!;
      const hid = feeds['encoder_hidden_states']!;
      const [b, t] = dec.dims as [number, number];
      const n = hid.dims[1]!;
      const decIds = dec.data as BigInt64Array;
      const hidden = hid.data as Float32Array;
      const logits = new Float32Array(b * t * V);
      for (let r = 0; r < b; r++) {
        const src = Array.from(hidden.subarray(r * n, (r + 1) * n), (x) => Math.round(x));
        const p = Array.from(decIds.subarray(r * t, (r + 1) * t), (x) => Number(x));
        const base = fnv1a([0xc0ffee, n, ...src, t, ...p]);
        const off = (r * t + t - 1) * V;
        for (let v = 0; v < V; v++) logits[off + v] = ((mix(base, v) % 64) - 32) / 8;
        const pos = t - 1;
        if (pos < n - 1) logits[off + 3 + ((src[pos]! * 7 + 3) % (V - 3))] += 3;
        else logits[off + EOS] += 6;
      }
      const out: TensorLike = { dims: [b, t, V], data: logits };
      return { logits: out };
    },
  };
  return { encoder, decoder };
}
