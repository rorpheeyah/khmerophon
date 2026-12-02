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

## How the KV-cache decoder is called

`tools/model/mini_model.py` `KvMiniModel` and `web/src/engine/model.ts` `KvMiniModel` (the same code, Python and
TypeScript). One input = one chunk (at most 160 ids):

1. **Encoder**, once per input: `input_ids` + `attention_mask` (all ones) -> `last_hidden_state` `[1, S, 384]`.
2. **First decoder step** (`use_cache_branch = false`): `input_ids` = `[[0]]` (the decoder start token `<pad>`),
   `encoder_hidden_states` = the encoder output, `encoder_attention_mask` = ones `[1, S]`, and all 12
   `past_key_values.*` as empty tensors `[1, 6, 0, 64]` (the branch does not read them). Outputs: `logits`
   `[1, 1, 243]`, the self-attention cache `present.{l}.decoder.{key,value}` `[1, 6, 1, 64]` and the
   cross-attention cache `present.{l}.encoder.{key,value}` `[1, 6, S, 64]`, computed **once per input**.
3. **Every later step** (`use_cache_branch = true`): `input_ids` = the newest letter of each beam `[b, 1]`,
   `past_key_values.{l}.decoder.*` = the self cache of the last step, rows reordered to each beam's parent
   (no copy when the order is unchanged, always in greedy), `past_key_values.{l}.encoder.*` = the cross cache from
   step 2 **kept at batch 1** for every beam, `encoder_hidden_states` = empty `[b, 0, 384]` (the cached branch does
   not read it, see the table under the decoder), `encoder_attention_mask` = ones `[b, S]`. Outputs used: `logits`
   `[b, 1, 243]` and the new self cache `[b, 6, t, 64]`; the cached branch's `present.*.encoder.*` outputs are not
   fetched.
4. Search, scores and numerics are the original model's (`MiniModel.greedy` / `topK`); only the decoder call differs.

Batch-1 cross cache: the cross-attention `MatMul`s broadcast a batch of 1 to `b` beams (ONNX `MatMul` follows numpy
broadcasting). Checked on native ONNX Runtime 1.32 and ONNX Runtime Web 1.31.1: identical logits to a cross cache
tiled to `b` rows, and the browser parity (`npm run parity`, KV references) is identical to the Python side, which
uses the same trick. So the encoder side is never copied per beam or per step.

Merged decoder vs. two files: `tools/model/export.py` merges the int8 `decoder_model` and `decoder_with_past_model`
of Optimum into one graph with an `If` node; the reasons (same speed in ONNX Runtime Web, one 7.6 MB file instead of
7.5 + 6.6 MB) are in its docstring and `docs/BENCHMARKS.md`.

## KV-cache export (`models/akkhara-mini-kv/onnx/`, `tools/model/export.py`)

Hashes of these files: `tools/model/kv.SHA256SUMS` (checked by `export.py` and `web/scripts/fill-model.mjs`).

### `decoder_model_merged.int8.onnx`

7596552 bytes · sha256 `1bdca49edca7d7fc` · opset 18 · producer `optimum-onnx ` · 1 top-level nodes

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

