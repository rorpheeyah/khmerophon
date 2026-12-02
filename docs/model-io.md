# Model inputs and outputs

Every input and output of every ONNX graph the playground uses, **read from the graphs** by
`tools/model/model_io.py` (never written by hand). Re-generate after any export change:

```
tools/model/.venv-export/bin/python tools/model/model_io.py models/akkhara-mini-kv/onnx
tools/model/.venv-export/bin/python tools/model/model_io.py models/akkhara-mini/onnx
```

Symbolic dimensions keep the names the graphs carry (`batch_size`, `encoder_sequence_length`, ...). Fixed values:
vocabulary 243, `d_model` 384, decoder 3 layers x 6 heads x `d_kv` 64 (encoder 6 layers), `config.json` at the pinned
commit `0670120` of `muyleanging/Akkhara-Mini-Khmer-ONNX`.

## Decoder loop contract (KV-cache export)

What any decoder loop (Python, the browser, Android) must do with `encoder_model.int8.onnx` +
`decoder_model_merged.int8.onnx`. Reference implementation: `tools/model/mini_model.py` `KvMiniModel` (its results are
the parity reference, `tools/model/parity_kv.py`). Every shape below was checked by running the graphs (ONNX Runtime
1.32, KleidiAI off). Constants: `PAD` = 0 (decoder start), `EOS` = 1, `UNK` = 2, at most 160 input ids and 160
decoder steps, vocabulary `V` = 243, layers `L` = 3, heads `H` = 6, `d_kv` = 64, `d_model` = 384.

**Per input** (one chunk of the live engine; the cache never crosses inputs):

1. Tokenize: one id per code point (`tokenizer.json`), at most 159, then `EOS`. `S` = number of ids.
2. Encoder: `input_ids` int64 `[1, S]`, `attention_mask` int64 `[1, S]` all 1 -> `last_hidden_state` float32
   `[1, S, 384]`.

**Step 1** (every search starts from the single prefix `[PAD]`, so `b` = 1):

| Feed | dtype | shape | value |
|---|---|---|---|
| `input_ids` | int64 | `[1, 1]` | `[[0]]` (PAD) |
| `encoder_hidden_states` | float32 | `[1, S, 384]` | the encoder output |
| `encoder_attention_mask` | int64 | `[1, S]` | all 1 |
| `use_cache_branch` | bool | `[1]` | `false` |
| `past_key_values.{l}.decoder.{key,value}`, `past_key_values.{l}.encoder.{key,value}` (12 tensors) | float32 | `[1, 6, 0, 64]` | empty (zero-size; required by the graph, not read in this branch) |

Fetch: `logits` `[1, 1, 243]`; `present.{l}.decoder.{key,value}` `[1, 6, 1, 64]` (the self-attention cache);
`present.{l}.encoder.{key,value}` `[1, 6, S, 64]` (the **cross-attention cache: computed here once, kept for the
whole input**).

**Step n >= 2** (`b` = rows this step, 1 for greedy, up to the beam size for beam search; `n - 1` letters cached):

| Feed | dtype | shape | value |
|---|---|---|---|
| `input_ids` | int64 | `[b, 1]` | the newest letter of each prefix only |
| `past_key_values.{l}.decoder.{key,value}` | float32 | `[b, 6, n - 1, 64]` | `present.{l}.decoder.{key,value}` of step n - 1, rows reordered to the parents (below) |
| `past_key_values.{l}.encoder.{key,value}` | float32 | `[1, 6, S, 64]` | the step-1 `present.{l}.encoder.{key,value}`, unchanged, at batch 1 (a copy tiled to `[b, 6, S, 64]` gives the same logits) |
| `encoder_hidden_states` | float32 | `[b, 0, 384]` | empty (this branch does not read it; the real `[b, S, 384]` also works but is copied for nothing) |
| `encoder_attention_mask` | int64 | `[b, S]` | all 1 |
| `use_cache_branch` | bool | `[1]` | `true` |

Fetch: `logits` `[b, 1, 243]` and `present.{l}.decoder.{key,value}` `[b, 6, n, 64]`: the self cache **grows by one
along axis 2 every step**. Do not fetch `present.{l}.encoder.*` here: in this branch they are empty placeholders
`[0, 6, 1, 64]`; the cross cache from step 1 stays the one to feed.

**Names**: `present.X` of one step is fed as `past_key_values.X` the next step (`X` = `{l}.decoder.key`,
`{l}.decoder.value`; `{l}.encoder.*` only from step 1). Sort by layer `l` = 0, 1, 2; key and value are separate tensors.

**Next letter**: `logits[:, -1, :]` per row, log-softmax in float32 with a float64 sum (`MiniModel.logSoftmax`),
greedy = first index of the maximum; `EOS` ends a prefix; at most 160 steps.

**Beams** (search code unchanged: `MiniModel.top_k`, 5 beams, top-5): after each step the search keeps up to
`beams` prefixes from the best `2 x beams` (prefix, letter) pairs. Record for every kept prefix `i` its **parent**
`parents[i]`: the row of the step it grew from. Before the next step, build each self-cache tensor row by row:
new row `i` = old row `parents[i]` (a gather on axis 0, all 6 tensors with the same `parents`). The row count can change:
step 2 has up to 5 rows that all have parent 0; finished prefixes (EOS) drop out, so `b` can shrink below the beam
size. When `parents` is `0, 1, ..., b - 1` with the same `b` (always in greedy) the tensors are fed as they are, no
copy. The cross cache is never reordered (every row is the same input). `encoder_attention_mask` must have `b` rows.

**Size of the cache**: self cache per step = 3 layers x 2 x `b` x 6 x `n` x 64 float32 (5 beams, `n` = 30: 1.38 MB);
cross cache = 3 x 2 x 6 x `S` x 64 float32 once per input (`S` = 40: 0.37 MB).

**Not used by the app's search, but accepted by the graph** (checked): `input_ids` `[b, k]` with `k` > 1 in either
branch (several letters in one call, logits `[b, k, 243]`; for a forced decoder prefix, `docs/PLAN.md` W3). With
dynamic int8 quantisation the scores can differ slightly from feeding the letters one at a time.

**Numerics**: activations are quantised per call (dynamic int8), so the KV loop is not bit-identical to the original
model, which re-runs the whole prefix every step: top-1 identical on 44/44 gated rows, 757/800 dictionary inputs
(`tools/model/parity_kv.py --sample 800`), and closer to the fp32 model than the original int8 (754 vs 737 of 800).
Two KV loops that follow this contract on the same runtime give the same results: the parity check of a new
engine is against `tools/model/eval.py --model models/akkhara-mini-kv/onnx` (same settings, KleidiAI off).

**Merged decoder vs. two files**: `tools/model/export.py` merges the int8 `decoder_model` and `decoder_with_past_model`
of Optimum into one graph with an `If` node. In ONNX Runtime Web a cached step is within 3% of the two-file layout
(`tools/model/bench_decoders_web.mjs`, p50: 5 beams 1.98 vs 1.93 ms, 1 beam 0.88 vs 0.86 ms; the original decoder
without a cache 24.7 and 5.5 ms), and it is one 7.6 MB file and one session instead of 7.5 + 6.6 MB and two.

## KV-cache export (`models/akkhara-mini-kv/onnx/`, `tools/model/export.py`)

Hashes of these files: `tools/model/kv.SHA256SUMS` (written and checked by `tools/model/export.py`; anything that serves or loads the files should check them against it too).

### `decoder_model_merged.int8.onnx`

7596552 bytes · sha256 `1bdca49edca7d7fc` · opset 18 · producer `optimum-onnx` · 1 top-level nodes

| Input | dtype | shape |
|---|---|---|
| `encoder_attention_mask` | int64 | [batch_size, encoder_sequence_length] |
| `input_ids` | int64 | [batch_size, decoder_sequence_length] |
| `encoder_hidden_states` | float | [batch_size, encoder_sequence_length, 384] |
| `past_key_values.0.decoder.key` | float | [batch_size, 6, past_decoder_sequence_length, 64] |
| `past_key_values.0.decoder.value` | float | [batch_size, 6, past_decoder_sequence_length, 64] |
| `past_key_values.0.encoder.key` | float | [batch_size, 6, encoder_sequence_length, 64] |
| `past_key_values.0.encoder.value` | float | [batch_size, 6, encoder_sequence_length, 64] |
| `past_key_values.1.decoder.key` | float | [batch_size, 6, past_decoder_sequence_length, 64] |
| `past_key_values.1.decoder.value` | float | [batch_size, 6, past_decoder_sequence_length, 64] |
| `past_key_values.1.encoder.key` | float | [batch_size, 6, encoder_sequence_length, 64] |
| `past_key_values.1.encoder.value` | float | [batch_size, 6, encoder_sequence_length, 64] |
| `past_key_values.2.decoder.key` | float | [batch_size, 6, past_decoder_sequence_length, 64] |
| `past_key_values.2.decoder.value` | float | [batch_size, 6, past_decoder_sequence_length, 64] |
| `past_key_values.2.encoder.key` | float | [batch_size, 6, encoder_sequence_length, 64] |
| `past_key_values.2.encoder.value` | float | [batch_size, 6, encoder_sequence_length, 64] |
| `use_cache_branch` | bool | [1] |

| Output | dtype | shape |
|---|---|---|
| `logits` | float | [batch_size, decoder_sequence_length, 243] |
| `present.0.decoder.key` | float | [batch_size, 6, past_decoder_sequence_length + decoder_sequence_length, 64] |
| `present.0.decoder.value` | float | [batch_size, 6, past_decoder_sequence_length + decoder_sequence_length, 64] |
| `present.0.encoder.key` | float | [batch_size, 6, encoder_sequence_length, 64] |
| `present.0.encoder.value` | float | [batch_size, 6, encoder_sequence_length, 64] |
| `present.1.decoder.key` | float | [batch_size, 6, past_decoder_sequence_length + decoder_sequence_length, 64] |
| `present.1.decoder.value` | float | [batch_size, 6, past_decoder_sequence_length + decoder_sequence_length, 64] |
| `present.1.encoder.key` | float | [batch_size, 6, encoder_sequence_length, 64] |
| `present.1.encoder.value` | float | [batch_size, 6, encoder_sequence_length, 64] |
| `present.2.decoder.key` | float | [batch_size, 6, past_decoder_sequence_length + decoder_sequence_length, 64] |
| `present.2.decoder.value` | float | [batch_size, 6, past_decoder_sequence_length + decoder_sequence_length, 64] |
| `present.2.encoder.key` | float | [batch_size, 6, encoder_sequence_length, 64] |
| `present.2.encoder.value` | float | [batch_size, 6, encoder_sequence_length, 64] |

One `If` node on `use_cache_branch`; graph inputs each branch reads:

| Branch | Reads | Does not read |
|---|---|---|
| `else_branch` (843 nodes) | `encoder_attention_mask`, `encoder_hidden_states`, `input_ids` | `past_key_values.0.decoder.key`, `past_key_values.0.decoder.value`, `past_key_values.0.encoder.key`, `past_key_values.0.encoder.value`, `past_key_values.1.decoder.key`, `past_key_values.1.decoder.value`, `past_key_values.1.encoder.key`, `past_key_values.1.encoder.value`, `past_key_values.2.decoder.key`, `past_key_values.2.decoder.value`, `past_key_values.2.encoder.key`, `past_key_values.2.encoder.value` |
| `then_branch` (784 nodes) | `encoder_attention_mask`, `input_ids`, `past_key_values.0.decoder.key`, `past_key_values.0.decoder.value`, `past_key_values.0.encoder.key`, `past_key_values.0.encoder.value`, `past_key_values.1.decoder.key`, `past_key_values.1.decoder.value`, `past_key_values.1.encoder.key`, `past_key_values.1.encoder.value`, `past_key_values.2.decoder.key`, `past_key_values.2.decoder.value`, `past_key_values.2.encoder.key`, `past_key_values.2.encoder.value` | `encoder_hidden_states` |

### `encoder_model.int8.onnx`

10925379 bytes · sha256 `b2eb4db4cafd2a65` · opset 18 · producer `onnx.quantize 0.1.0` · 763 top-level nodes

| Input | dtype | shape |
|---|---|---|
| `input_ids` | int64 | [batch_size, encoder_sequence_length] |
| `attention_mask` | int64 | [batch_size, encoder_sequence_length] |

| Output | dtype | shape |
|---|---|---|
| `last_hidden_state` | float | [batch_size, encoder_sequence_length, 384] |

## Original int8 (`models/akkhara-mini/onnx/`, `scripts/get_model.sh`)

The upstream files, unchanged (no cache: every decoder step re-runs the whole prefix `[b, t]`). The re-exported
`encoder_model.int8.onnx` gives the same results as `encoder.int8.onnx`: with the original decoder, top-1, greedy
and top-5 lists were identical on all 800 inputs of the `parity_kv.py --sample 800` set.

### `decoder.int8.onnx`

7526748 bytes · sha256 `5fcf75c450f5333c` · opset 17 · producer `onnx.quantize 0.1.0` · 838 top-level nodes

| Input | dtype | shape |
|---|---|---|
| `decoder_input_ids` | int64 | [batch, tgt_len] |
| `encoder_hidden_states` | float | [batch, src_len, 384] |
| `attention_mask` | int64 | [batch, src_len] |

| Output | dtype | shape |
|---|---|---|
| `logits` | float | [batch, tgt_len, 243] |

### `encoder.int8.onnx`

10965311 bytes · sha256 `085f618b8059c6cb` · opset 17 · producer `onnx.quantize 0.1.0` · 854 top-level nodes

| Input | dtype | shape |
|---|---|---|
| `input_ids` | int64 | [batch, src_len] |
| `attention_mask` | int64 | [batch, src_len] |

| Output | dtype | shape |
|---|---|---|
| `encoder_hidden_states` | float | [batch, src_len, 384] |

