# Eval data

The upstream test sets are not public, so these files are ours. Only a native speaker should write them.

- `real_chat.tsv`: real Sing Khmer the way you and your friends type it, and the exact Khmer you expect. Aim for 100+ lines. Mix short and long, English words, names, abbreviations.
- `context.tsv`: sentences where one short word has several meanings (`ng`, `tos`, `yt` ...). The third column names that word.

Tab-separated, UTF-8, one header line. Replace the example rows. Never put private messages here.

Punctuation works like the keyboard: the 5 marks `, . ? " !` commit the Khmer typed so far and go in as ASCII, exactly as typed; the model never converts them. So the expected column uses the same ASCII mark (`?` stays `?`, `.` stays `.`, never `។`), and a space typed just before one of these marks is dropped, as in the app (`nh tv ?` gives `ខ្ញុំទៅ?`).
Any other punctuation (`'`, `:`, `។` ...) goes to the model like a letter.

Run the eval (from the repo root; downloads the pinned model and sets up `tools/model/.venv` on first use):

```
bash tools/model/run_eval.sh
```
