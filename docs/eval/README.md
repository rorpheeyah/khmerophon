# Eval data

The upstream test sets are not public, so these files are ours. Only a native speaker should write them.

- `real_chat.tsv`: real Sing Khmer the way you and your friends type it, and the exact Khmer you expect. Aim for 100+ lines. Mix short and long, English words, names, abbreviations.
- `context.tsv`: sentences where one short word has several meanings (`ng`, `tos`, `yt` ...). The third column names that word.

Tab-separated, UTF-8, one header line. Replace the example rows. Never put private messages here.
