# Backup copy of akkhara-mini

Owner, 2026-12-05: keep akkhara-mini, and keep **a copy of it on his own Hugging Face account**, so our builds
keep working if the original (`muyleanging/Akkhara-Mini-Khmer-ONNX`) is moved or deleted.

The copy is **not our model**. akkhara-mini is by Ing Muyleang, under Apache-2.0. Apache-2.0 allows copying and
re-hosting it as long as the licence and the credit go with it (hard rule 3). So every file keeps its exact bytes.
The author's model card stays, renamed to `ORIGINAL_README.md`. Our own card (`README.md`) says it is a copy and
links to the original, and `LICENSE`, `NOTICE` and `SHA256SUMS` are added. We never remove the credit, and we never
write "our model" or "trained by Khmerophon".

**The copy:** [huggingface.co/sasaosawa/Akkhara-Mini-Khmer-ONNX-mirror](https://huggingface.co/sasaosawa/Akkhara-Mini-Khmer-ONNX-mirror), public. Uploaded by the owner on 2026-12-07 at commit `5021a45fc40e709a5e3c6192203b513f3bdadc1d`; `verify` result: VERIFIED, 24 of 24 files the same, no extras.

| File | What |
|---|---|
| `tools/model/mirror.py` | `pin` (once per pinned commit), `build`, `verify OWNER/NAME` |
| `tools/model/mirror/akkhara-mini.json` | Every file at the pinned commit: path, bytes, SHA-256 and Hugging Face's own id. Checked against Hugging Face's hashes and against our own pins in `scripts/get_model.sh` and `train/configs/finetune-gpu.json`. |
| `tools/model/out/mirror-<commit12>/upload/` | What goes up (git-ignored, about 163 MB): the 20 original files, plus `README.md`, `LICENSE`, `NOTICE` and `SHA256SUMS` |

## 1. Build (Mac, about 1 minute; downloads only the files the Mac doesn't already have)

```bash
python3 -I tools/model/mirror.py build
```

`upload/` appears only once the build is complete; a stopped build leaves `upload.part/`, which is never uploaded.

## 2. Upload (the owner, in the browser; no token, nothing to install)

1. Go to huggingface.co, sign in to **your** account, then **New → Model**.
   - Name: for example `Akkhara-Mini-Khmer-ONNX-mirror`. Keep "mirror" or "backup" in the name.
   - Licence: `apache-2.0`.
   - **Public**, so builds and CI can download it without a token (no secret to keep).
2. In the new repo, open **Files and versions → Add file → Upload files**.
3. In Finder, open `tools/model/out/mirror-0670120da6f6/upload/` and press **Cmd + Shift + .** to show the hidden
   `.gitattributes` file. Select **everything**: the `onnx` and `images` folders, `.gitattributes` and all the
   other files. Drag the selection onto the page.
4. Commit message: `Unchanged copy of muyleanging/Akkhara-Mini-Khmer-ONNX @ 0670120`. Then click **Commit**.

## 3. Check (Claude or anyone; reads the public file list only, no download)

```bash
python3 -I tools/model/mirror.py verify YOUR-NAME/Akkhara-Mini-Khmer-ONNX-mirror
```

`VERIFIED` means every file matches: same size, and same SHA-256 (or the same git id for small files), with no extra
files. If `.gitattributes` shows `BYTES DIFFER`, upload that one file again (it was hidden in Finder).

## Not done here

- Switching `scripts/get_model.sh` and `web/scripts/fill-model.mjs` to fall back to the copy belongs to the
  coordinator and the web-ui lane. The SHA-256 pins stay the same, because the files are the same.
- Hard rule 4 in `CLAUDE.md` says the shipped weights come "from muyleanging/Akkhara-Mini-Khmer-ONNX at the pinned
  commit". A byte-identical copy still meets that. If the copy becomes a download source, the coordinator may want
  to say so in the rule.
