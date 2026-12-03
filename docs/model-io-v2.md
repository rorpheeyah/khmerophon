# Model inputs and outputs: v2 (our own model)

v2 (`docs/OWN_MODEL.md` option b) is exported by the same code as the akkhara-mini KV-cache re-export
(`tools/model/export.py --checkpoint`, via `tools/model/train/export_v2.sh`), so it has **the same decoder loop
contract as `docs/model-io.md`** (inputs, outputs, `use_cache_branch`, cache shapes, `PAD` 0 start, `EOS` 1, `UNK` 2,
at most 160 ids in and out). Only these differ:

| | akkhara-mini KV | v2 |
|---|---|---|
| Vocabulary (`logits` last dimension) | 243 (its `tokenizer.json`) | **our own**, from the train split: 156 in the current data build (`models/data/v2/tokenizer.json`, SHA-256 in `tools/model/data/MANIFEST.json`) |
| Character ids | akkhara-mini's | ours: `<pad>` 0, `</s>` 1, `<unk>` 2, then the characters sorted by code point. An engine must read the ids from the folder's `tokenizer.json`, never hard-code them |
| Files next to the graphs | `tokenizer.json`, `abbreviations.tsv`, `NOTICE.txt` | the same, plus `v2.json` (the training run: config, data manifest hash, metrics) and `SHA256SUMS`. `abbreviations.tsv` is akkhara-mini's table, copied only so every model is evaluated with the same table (local eval builds) |

The tables below are generated from the pilot export (`models/v2/pilot/onnx`, git-ignored):

```
tools/model/.venv-export/bin/python tools/model/model_io.py models/v2/pilot/onnx
```

### `decoder_model_merged.int8.onnx`

7529734 bytes · sha256 `9761d1068262323b` · opset 18 · producer `optimum-onnx` · 1 top-level nodes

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
| `logits` | float | [batch_size, decoder_sequence_length, 156] |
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

10891971 bytes · sha256 `41d101676cf74eac` · opset 18 · producer `onnx.quantize 0.1.0` · 763 top-level nodes

| Input | dtype | shape |
|---|---|---|
| `input_ids` | int64 | [batch_size, encoder_sequence_length] |
| `attention_mask` | int64 | [batch_size, encoder_sequence_length] |

| Output | dtype | shape |
|---|---|---|
| `last_hidden_state` | float | [batch_size, encoder_sequence_length, 384] |
