# ByT5-Small model inputs and outputs (EVAL ONLY)

**Eval only.** `muyleanging/Akkhara-ByT5-Small-Khmer` (Ing Muyleang, Apache-2.0, commit `5fe44e3`) is measured on
desktop next to akkhara-mini under the owner's exception to hard rule 4 (2026-12-02, evaluation only): it is never
shipped, and nothing here is for `web/` or the app. Results: `docs/eval/BYT5.md`. Export:
`tools/model/export_byt5.py` -> `models/akkhara-byt5-small-kv/onnx/` (git-ignored), hashes in
`tools/model/byt5.SHA256SUMS`. The tables below are **read from the graphs** by `tools/model/model_io.py`:

```
tools/model/.venv-export/bin/python tools/model/model_io.py models/akkhara-byt5-small-kv/onnx
```

## Decoder loop: same contract as akkhara-mini, other sizes

The loop is the KV-cache contract of `docs/model-io.md` unchanged (step 1 without cache computes the cross-attention
cache once; later steps feed only the newest token, the grown self cache reordered to the parent beams, the cross
cache at batch 1 and an empty `encoder_hidden_states` `[b, 0, 1472]`). Reference: `tools/model/byte_model.py`
`KvByteModel` (a subclass of `KvMiniModel`; only the tokenizer and the step limit differ). What changes:

| | akkhara-mini KV | ByT5-Small KV |
|---|---|---|
| Tokens | one per code point (`tokenizer.json`, 243 ids) | one per UTF-8 **byte**: id = byte + 3 (384 ids) |
| Special ids | `<pad>` 0 = decoder start, `</s>` 1, `<unk>` 2 | the same (from the model's `tokenizer_config.json`) |
| Other ids | - | `<extra_id_0..124>` = 259..383 (`added_tokens.json`): never fed, dropped when decoding |
| Input | at most 159 code points + `</s>` | at most 159 bytes + `</s>` (Sing Khmer is ASCII: the same length) |
| Decoder steps | one per Khmer letter, at most 160 | one per byte, **3 per Khmer letter**, at most 480 |
| Decode | ids > 2 -> characters | ids 3..258 -> bytes, UTF-8 with `errors="ignore"` (a cut letter at the end is dropped) |
| Encoder | 6 layers, `d_model` 384 | 12 layers, `d_model` 1472, `d_ff` 3584 (gated GELU) |
| Decoder | 3 layers x 6 heads x `d_kv` 64 | 4 layers x 6 heads x `d_kv` 64 |
| Self cache, 5 beams, 30 letters | 3 x 2 x 5 x 6 x 30 x 64 float32 = 1.38 MB | 4 x 2 x 5 x 6 x 90 x 64 float32 = 5.5 MB |
| Cross cache per input (`S` = 40) | 0.37 MB | 0.49 MB |
| Files (int8 / fp32) | 10.9 + 7.6 MB / - | 218.1 + 83.0 MB / 870.8 + 330.5 MB |

`tools/model/export_byt5.py` checks the byte tokenizer against transformers' `ByT5Tokenizer` built from the same
`tokenizer_config.json`, and the ONNX fp32 loop against PyTorch greedy (45/45 inputs identical).

**Loading the weights:** `config.json` says `tie_word_embeddings: true` (transformers 5.22.1 always writes `true` and
keeps the old meaning in `scale_decoder_outputs: false`). The file holds its own `lm_head.weight`, different from
`shared.weight` (cosine -0.02), and transformers 5 does not tie two stored tensors that differ. With the pinned
transformers 4.57.6 the export therefore loads with `tie_word_embeddings=False` (own `lm_head`, no output scaling).
Read as written, 4.57.6 would use `shared` as the output layer and scale by `d_model^-0.5`: the card's examples then
come out as `yyyy...` instead of the card's Khmer (checked on every run of `tools/model/export_byt5.py`).

## Graphs (`models/akkhara-byt5-small-kv/onnx/`)

### `decoder_model_merged.int8.onnx`

82998994 bytes · sha256 `74332a33369b2595` · opset 18 · producer `optimum-onnx` · 1 top-level nodes

| Input | dtype | shape |
|---|---|---|
| `encoder_attention_mask` | int64 | [batch_size, encoder_sequence_length] |
| `input_ids` | int64 | [batch_size, decoder_sequence_length] |
| `encoder_hidden_states` | float | [batch_size, encoder_sequence_length, 1472] |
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
| `past_key_values.3.decoder.key` | float | [batch_size, 6, past_decoder_sequence_length, 64] |
| `past_key_values.3.decoder.value` | float | [batch_size, 6, past_decoder_sequence_length, 64] |
| `past_key_values.3.encoder.key` | float | [batch_size, 6, encoder_sequence_length, 64] |
| `past_key_values.3.encoder.value` | float | [batch_size, 6, encoder_sequence_length, 64] |
| `use_cache_branch` | bool | [1] |

| Output | dtype | shape |
|---|---|---|
| `logits` | float | [batch_size, decoder_sequence_length, 384] |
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
| `present.3.decoder.key` | float | [batch_size, 6, past_decoder_sequence_length + decoder_sequence_length, 64] |
| `present.3.decoder.value` | float | [batch_size, 6, past_decoder_sequence_length + decoder_sequence_length, 64] |
| `present.3.encoder.key` | float | [batch_size, 6, encoder_sequence_length, 64] |
| `present.3.encoder.value` | float | [batch_size, 6, encoder_sequence_length, 64] |

One `If` node on `use_cache_branch`; graph inputs each branch reads:

| Branch | Reads | Does not read |
|---|---|---|
| `else_branch` (1024 nodes) | `encoder_attention_mask`, `encoder_hidden_states`, `input_ids` | `past_key_values.0.decoder.key`, `past_key_values.0.decoder.value`, `past_key_values.0.encoder.key`, `past_key_values.0.encoder.value`, `past_key_values.1.decoder.key`, `past_key_values.1.decoder.value`, `past_key_values.1.encoder.key`, `past_key_values.1.encoder.value`, `past_key_values.2.decoder.key`, `past_key_values.2.decoder.value`, `past_key_values.2.encoder.key`, `past_key_values.2.encoder.value`, `past_key_values.3.decoder.key`, `past_key_values.3.decoder.value`, `past_key_values.3.encoder.key`, `past_key_values.3.encoder.value` |
| `then_branch` (945 nodes) | `encoder_attention_mask`, `input_ids`, `past_key_values.0.decoder.key`, `past_key_values.0.decoder.value`, `past_key_values.0.encoder.key`, `past_key_values.0.encoder.value`, `past_key_values.1.decoder.key`, `past_key_values.1.decoder.value`, `past_key_values.1.encoder.key`, `past_key_values.1.encoder.value`, `past_key_values.2.decoder.key`, `past_key_values.2.decoder.value`, `past_key_values.2.encoder.key`, `past_key_values.2.encoder.value`, `past_key_values.3.decoder.key`, `past_key_values.3.decoder.value`, `past_key_values.3.encoder.key`, `past_key_values.3.encoder.value` | `encoder_hidden_states` |

### `decoder_model_merged.onnx`

330477032 bytes · sha256 `2f47da148dd3e412` · opset 18 · producer `optimum-onnx` · 1 top-level nodes

| Input | dtype | shape |
|---|---|---|
| `encoder_attention_mask` | int64 | [batch_size, encoder_sequence_length] |
| `input_ids` | int64 | [batch_size, decoder_sequence_length] |
| `encoder_hidden_states` | float | [batch_size, encoder_sequence_length, 1472] |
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
| `past_key_values.3.decoder.key` | float | [batch_size, 6, past_decoder_sequence_length, 64] |
| `past_key_values.3.decoder.value` | float | [batch_size, 6, past_decoder_sequence_length, 64] |
| `past_key_values.3.encoder.key` | float | [batch_size, 6, encoder_sequence_length, 64] |
| `past_key_values.3.encoder.value` | float | [batch_size, 6, encoder_sequence_length, 64] |
| `use_cache_branch` | bool | [1] |

| Output | dtype | shape |
|---|---|---|
| `logits` | float | [batch_size, decoder_sequence_length, 384] |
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
| `present.3.decoder.key` | float | [batch_size, 6, past_decoder_sequence_length + decoder_sequence_length, 64] |
| `present.3.decoder.value` | float | [batch_size, 6, past_decoder_sequence_length + decoder_sequence_length, 64] |
| `present.3.encoder.key` | float | [batch_size, 6, encoder_sequence_length, 64] |
| `present.3.encoder.value` | float | [batch_size, 6, encoder_sequence_length, 64] |

One `If` node on `use_cache_branch`; graph inputs each branch reads:

| Branch | Reads | Does not read |
|---|---|---|
| `else_branch` (861 nodes) | `encoder_attention_mask`, `encoder_hidden_states`, `input_ids` | `past_key_values.0.decoder.key`, `past_key_values.0.decoder.value`, `past_key_values.0.encoder.key`, `past_key_values.0.encoder.value`, `past_key_values.1.decoder.key`, `past_key_values.1.decoder.value`, `past_key_values.1.encoder.key`, `past_key_values.1.encoder.value`, `past_key_values.2.decoder.key`, `past_key_values.2.decoder.value`, `past_key_values.2.encoder.key`, `past_key_values.2.encoder.value`, `past_key_values.3.decoder.key`, `past_key_values.3.decoder.value`, `past_key_values.3.encoder.key`, `past_key_values.3.encoder.value` |
| `then_branch` (807 nodes) | `encoder_attention_mask`, `input_ids`, `past_key_values.0.decoder.key`, `past_key_values.0.decoder.value`, `past_key_values.0.encoder.key`, `past_key_values.0.encoder.value`, `past_key_values.1.decoder.key`, `past_key_values.1.decoder.value`, `past_key_values.1.encoder.key`, `past_key_values.1.encoder.value`, `past_key_values.2.decoder.key`, `past_key_values.2.decoder.value`, `past_key_values.2.encoder.key`, `past_key_values.2.encoder.value`, `past_key_values.3.decoder.key`, `past_key_values.3.decoder.value`, `past_key_values.3.encoder.key`, `past_key_values.3.encoder.value` | `encoder_hidden_states` |

### `encoder_model.int8.onnx`

218138899 bytes · sha256 `294a15057703bd05` · opset 18 · producer `onnx.quantize 0.1.0` · 1429 top-level nodes

| Input | dtype | shape |
|---|---|---|
| `input_ids` | int64 | [batch_size, encoder_sequence_length] |
| `attention_mask` | int64 | [batch_size, encoder_sequence_length] |

| Output | dtype | shape |
|---|---|---|
| `last_hidden_state` | float | [batch_size, encoder_sequence_length, 1472] |

### `encoder_model.onnx`

870821391 bytes · sha256 `96e8d8fc6f470b62` · opset 18 · producer `pytorch 2.9.1` · 1127 top-level nodes

| Input | dtype | shape |
|---|---|---|
| `input_ids` | int64 | [batch_size, encoder_sequence_length] |
| `attention_mask` | int64 | [batch_size, encoder_sequence_length] |

| Output | dtype | shape |
|---|---|---|
| `last_hidden_state` | float | [batch_size, encoder_sequence_length, 1472] |
