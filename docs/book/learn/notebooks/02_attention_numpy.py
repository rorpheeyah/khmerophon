#!/usr/bin/env python3
"""Notebook 2 (chapters 3, 4 and 5): softmax, loss, gradient descent and attention by hand, in NumPy.

    tools/model/.venv/bin/python docs/book/learn/notebooks/02_attention_numpy.py

Needs only numpy (pinned in tools/model/requirements.txt; `bash tools/model/run_eval.sh` makes that venv).
Runs in a second. No model, no data, no files written. Every number here can be checked by hand.
The "# %%" lines mark the parts the chapters refer to. Run the whole file with plain python; editors that
run cells need Jupyter, which is not pinned in this repo and not needed.
"""
import numpy as np

np.set_printoptions(precision=3, suppress=True)


def show(title: str) -> None:
    print("\n" + title + "\n" + "-" * len(title))


# %% Part 1 (chapter 3): softmax turns scores into probabilities
show("1. Softmax of the toy scores in Figure 3.1")


def softmax(x, axis=-1):
    x = np.asarray(x, dtype=np.float64)
    z = x - x.max(axis=axis, keepdims=True)  # subtracting the max changes nothing, but avoids overflow
    e = np.exp(z)
    return e / e.sum(axis=axis, keepdims=True)


logits = np.array([3.0, 2.0, 0.5, -1.0])
probs = softmax(logits)
print("  scores:", logits, " probabilities:", probs, " sum:", round(float(probs.sum()), 6))

# %% Cross-entropy: minus the log of the probability given to the right answer
show("2. Cross-entropy loss")
for right in (0, 1):
    print(f"  if the right answer is item {right}: loss = -ln({probs[right]:.3f}) = {-np.log(probs[right]):.3f}")
for p in (0.9, 0.5, 0.1, 1 / 243):
    print(f"  probability {p:.4f} on the right letter -> loss {-np.log(p):.3f}")
print("  1/243 is a model that guesses evenly over akkhara-mini's 243 tokens: ln(243) =", round(np.log(243), 3))

# %% Gradient descent on one parameter: f(w) = (w - 3)^2, slope 2(w - 3)
show("3. Gradient descent (the shape of Figure 3.2)")
w, lr = -1.0, 0.225
for step in range(6):
    slope = 2 * (w - 3)
    print(f"  step {step}: w = {w:6.3f}  loss = {(w - 3) ** 2:7.3f}  slope = {slope:7.3f}")
    w = w - lr * slope
print("  each step keeps 55% of the distance to the bottom (1 - 2 x 0.225): steps shrink as the slope flattens")
for bad in (1.05,):
    w = -1.0
    for _ in range(4):
        w = w - bad * 2 * (w - 3)
    print(f"  with lr = {bad}: after 4 steps w = {w:.1f} (too big a step: it jumps past the bottom and grows)")

# %% Part 2 (chapter 4): scaled dot-product attention on three tokens
show("4. Attention by hand: three positions, d = 4")
# Three positions, e.g. the letters of "n h </s>". Small integer vectors so you can redo it on paper.
X = np.array([[1, 0, 1, 0],
              [0, 2, 0, 0],
              [1, 1, 1, 1]], dtype=np.float64)
Wq = np.eye(4)                 # in a real model these three matrices are learned
Wk = np.eye(4)
Wv = np.array([[1, 0, 0, 0],
               [0, 1, 0, 0],
               [0, 0, 1, 0],
               [0, 0, 0, 1]], dtype=np.float64) * 10
Q, K, V = X @ Wq, X @ Wk, X @ Wv
scores = Q @ K.T / np.sqrt(4)  # how well each query matches each key, divided by sqrt(d)
weights = softmax(scores)      # each ROW sums to 1: how much position i looks at position j
out = weights @ V              # each output row is a weighted mix of the value rows
print("  scores = Q K^T / sqrt(4):\n", scores)
print("  weights = softmax(scores) per row:\n", weights)
print("  output = weights @ V:\n", out)
print("  Note: T5, and so akkhara-mini, does NOT divide by sqrt(d). Its initialisation keeps the scores small")
print("  instead (transformers' modeling_t5.py: 'Mesh TensorFlow initialization to avoid scaling before softmax').")

# %% Masks: the decoder may not look ahead; nobody may look at padding
show("5. Causal mask (decoder self-attention)")
causal = np.triu(np.ones((3, 3), dtype=bool), k=1)  # True above the diagonal = the future
masked = np.where(causal, -np.inf, scores)
print("  scores with the future set to -inf:\n", masked)
print("  weights:\n", softmax(masked))
print("  row 0 can only look at itself; row 2 sees everything before it")

show("6. Padding mask (encoder): position 2 is padding")
pad = np.array([False, False, True])
print("  weights:\n", softmax(np.where(pad[None, :], -np.inf, scores)))
print("  the padding column gets weight 0 in every row")

# %% Part 3 (chapter 5): a row where EVERY key is masked
show("7. A fully masked row -> NaN (the filler-row bug, commit 5243524)")
all_masked = np.full(3, -np.inf)
with np.errstate(invalid="ignore"):
    print("  softmax([-inf, -inf, -inf]) =", softmax(all_masked))
print("  max is -inf, and -inf - (-inf) is not a number: NaN.")
print("  The filler row's loss is ignored (labels -100), but in the backward pass its numbers are still multiplied by 0, and 0 x NaN =",
      np.float64(0.0) * np.nan)
print("  so the NaN still reaches the gradients, and the next optimizer step writes it into the weights.")
print("  The fix in train.py gives each filler row one real token (</s>), so no row is fully masked:")
one_real = np.array([0.0, -np.inf, -np.inf])
print("  softmax([0, -inf, -inf]) =", softmax(one_real), "(finite; the row's loss is ignored anyway, labels -100)")

# %% Part 4 (chapter 4): the shapes of akkhara-mini's attention
show("8. Shapes in akkhara-mini (docs/model-io.md): d_model 384 = 6 heads x 64")
rng = np.random.default_rng(0)
T = 11                                 # "nh tv psar" + </s> = 11 ids
H, dk = 6, 64
x = rng.standard_normal((T, H * dk))
Wq = rng.standard_normal((H * dk, H * dk)) / np.sqrt(H * dk)
q = (x @ Wq).reshape(T, H, dk).transpose(1, 0, 2)
print(f"  input [T={T}, 384] -> queries split into heads {list(q.shape)} = [heads, positions, 64]")
print(f"  one head's score matrix: [{T}, {T}]; 6 heads -> {H * T * T} scores per layer for this input")
