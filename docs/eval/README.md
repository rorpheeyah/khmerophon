# Eval data

The upstream test sets are not public, so these files are ours. Only a native speaker should write them.

- `real_chat.tsv`: real Sing Khmer the way you and your friends type it, and the exact Khmer you expect. Aim for 100+ lines. Mix short and long, English words, names, abbreviations.
- `context.tsv`: sentences where one short word has several meanings (`ng`, `tos`, `yt` ...). The third column names that word.

Tab-separated, UTF-8, one header line. Replace the example rows. Never put private messages here: these files are public (the site ships them).

Punctuation works like the keyboard: the 5 marks `, . ? " !` commit the Khmer typed so far and go in as ASCII, exactly as typed; the model never converts them. So the expected column uses the same ASCII mark (`?` stays `?`, `.` stays `.`, never `។`), and a space typed just before one of these marks is dropped, as in the app (`nh tv ?` gives `ខ្ញុំទៅ?`).
Any other punctuation (`'`, `:`, `។` ...) goes to the model like a letter.

Run the eval (from the repo root; downloads the pinned model and sets up `tools/model/.venv` on first use):

```
bash tools/model/run_eval.sh
```

## Writing rows: the Eval data page

The playground has a page for this: **Eval data** in the menu (`/#collect`). It works offline. Nothing you type there leaves the device, and nothing is saved in the browser either: the rows live in that tab only until you download them. If you try to close or reload the tab with rows not downloaded, it asks first. A phone may reload a tab in the background without asking, so on a phone download every few rows. A download counts as saved when you tap it: if the browser asks where to save or whether to allow it and you cancel, tap it again.

One row:

1. **Sing Khmer**: what you would really type, the way you type it in a chat. Don't tidy it up.
2. **Expected Khmer**: tap **Use #1** (or Enter in the Sing Khmer field) for the model's #1, or tap one of its top-5, then fix it. On the computer, the real keys type ខ្មែរ (NiDA) in this field, also on a US keyboard; a Khmer system layout works too. ⌘⇧Space (Ctrl+Shift+Space on Windows) switches to English for a Latin word and back. The keyboard button in the field shows the ខ្មែរ on-screen keyboard (on a phone it is there already). The #1 and top-5 come from typing the row exactly like `eval.py`, so "the #1" here is what the eval will score.
3. **Category** (one or more): see below. `chat` is ticked by default.
4. **Ambiguous word** (optional): fill it and the row goes to `context.tsv` instead (that file has no note column, so no category).
5. **For training too** (off by default): see below.
6. **Add row** (or Enter in the Expected field).

The list shows every row, newest first, with a count toward 100 and per category. Edit or delete a row there (Undo brings a deleted row back). It warns, but still lets you keep the row, when:

- the model's #1 already gives your expected Khmer. That is still a useful row: it keeps a good result from getting worse later;
- the ambiguous word is not a word of the sentence;
- the text has a character you cannot see (zero width space, no-break space ...), which makes an exact comparison fail.

The form refuses a sentence that is already in the list (same Sing Khmer, ignoring case and extra spaces) and names that row. A loaded file is taken as it is: a row that repeats a sentence with a different expected Khmer is kept and marked "Same Sing Khmer as row n", so you choose which one to delete.

### What makes a good row

- **Real.** Something you or a friend actually typed, or would. Not a sentence made up to trick the model.
- **Exact expected Khmer.** The eval compares character by character. Write what a careful writer would want to see, with the punctuation rule above.
- **One message per row.** Short and long both count.
- **Your own spelling habits.** If you write `nh` one day and `knhom` the next, both belong in the file, in different rows.
- **No private data.** No real phone numbers, addresses or private messages of other people. The files are public.

### Categories

| Category | For rows with | Example |
|---|---|---|
| `chat` | everyday chat (the default) | `sok sabay te` |
| `names` | people, places, brands, shops | `nh tv phsar thmey` |
| `numbers` | digits, prices, times, dates | `bey dolla` / `3 dollar` |
| `mixed` | English or other Latin words that should stay Latin | `nh tv meeting` |
| `abbrev` | short forms people type | `nh`, `k`, `ot` |
| `long` | 10 words or more | |
| `glued` | words typed without spaces | `nhtvpsar` |

A row can have more than one (`mixed` and `names`, say). In `real_chat.tsv` they go first in the note column, comma separated (`chat, mixed`), then any note you wrote (`chat, mixed, from the class group`). So a note that starts with a category word (`names, from Dara`) becomes that category.

**Aim:** 100+ rows in all, spread across the categories: at least 10 in each, the rest `chat`, and 10-20 `context.tsv` rows over several ambiguous words. The counts under the list show the gaps.

### "For training too"

Eval rows never go into training: a model tested on rows it was trained on looks better than it is. This switch only records that you would be willing to give that row for training **later** (`docs/OWN_MODEL.md` decision 6, still open). Those rows go into their own file, `training_consent.tsv` (`file`, `sing`, `expected`), so the eval files keep their format. Nothing uses it until that decision is made.

### Saving and continuing

1. **Download real_chat.tsv** and **Download context.tsv** (and **Download training_consent.tsv** if you switched any row on). The box above the buttons says which files are not downloaded yet.
2. Move them into `docs/eval/`, replacing the old ones. If the browser renamed a file (`real_chat (1).tsv`), give it its name back.
3. To go on another day: **Load TSV…** and pick the files, `training_consent.tsv` too (all at once is fine): the "for training too" flags come back only from that file. Rows already in the list are skipped. **Load this site's eval files** adds the rows the site was built with (now: the 3 + 1 examples; delete them when you have your own).
4. Check them: `bash tools/model/run_eval.sh` reads them the same way (a broken file stops it with the line number).
5. Commit:

   ```
   git add docs/eval/real_chat.tsv docs/eval/context.tsv
   git commit -m "Eval: real chat rows"
   ```

   Before the first commit of your own rows, `docs/ATTRIBUTION.md` needs a row for them (hard rule 6: source = written by you, and their licence). `training_consent.tsv` too, if you commit it.

The files the page writes: UTF-8 without a BOM, LF line ends, one header line, a final line end. Each cell is trimmed at the ends and a tab or line break inside a cell becomes a space, so `tools/model/eval.py` reads back exactly what you see; nothing else is changed (no Unicode normalisation).
