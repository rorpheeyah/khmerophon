#!/usr/bin/env python3
"""Backup copy (mirror) of akkhara-mini, byte for byte, for the owner to upload to his OWN Hugging Face account.

    python3 -I tools/model/mirror.py pin                  # once per pinned commit (done for 0670120): list the
        # original repo at the commit, download every file, check each against Hugging Face's own hashes and our
        # existing pins, write tools/model/mirror/akkhara-mini.json (committed)
    python3 -I tools/model/mirror.py build                # every file checked against that manifest ->
        # tools/model/out/mirror-<commit12>/upload/  (git-ignored; this folder is what goes up, nothing else)
    python3 -I tools/model/mirror.py verify OWNER/NAME    # after the upload: compare the public copy on Hugging
        # Face (API listing only, no download, no token) with upload/, file by file

Owner, 2026-12-05 ("Keep akkhara-mini", then "Yes, prepare it"): keep a copy so Khmerophon's builds do not depend on
the original repo staying up. The copy is NOT our model: akkhara-mini is by Ing Muyleang (Apache-2.0); every file
keeps its bytes, the author's model card is kept as ORIGINAL_README.md, and README.md / LICENSE / NOTICE /
SHA256SUMS are added (credit and licence, hard rule 3). The pin (repo + commit) is read from scripts/get_model.sh,
the single source of the model pins. Standard library only; HTTPS only, to huggingface.co and its download hosts
(*.huggingface.co, *.hf.co, redirects included);
nothing is uploaded from here: the owner uploads, with his own account and token, which never pass through here.
"""
import hashlib
import http.client
import json
import os
import re
import shutil
import sys
import time
import urllib.parse
import urllib.request

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
GET_MODEL = os.path.join(ROOT, "scripts", "get_model.sh")
FT_CONFIG = os.path.join(ROOT, "tools", "model", "train", "configs", "finetune-gpu.json")
LICENSE_FILE = os.path.join(ROOT, "LICENSE")
LICENSE_SHA256 = "cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30"  # the Apache-2.0 text
MANIFEST = os.path.join(ROOT, "tools", "model", "mirror", "akkhara-mini.json")
OUT = os.path.join(ROOT, "tools", "model", "out")
API = "https://huggingface.co/api/models"
PICKLE_SUFFIXES = (".bin", ".pt", ".pth", ".pkl", ".pickle", ".ckpt")
ADDED = ("README.md", "LICENSE", "NOTICE", "SHA256SUMS")  # written by build; every other file keeps its bytes
RENAMED = {"README.md": "ORIGINAL_README.md"}            # original path -> path in the copy


class MirrorError(Exception):
    pass


def log(msg: str) -> None:
    print(f"[mirror] {msg}", file=sys.stderr)


def sha256(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def git_blob_sha1(path: str) -> str:
    """The id git (and Hugging Face's API) gives a file that is not stored with LFS."""
    h = hashlib.sha1()
    h.update(b"blob %d\0" % os.path.getsize(path))
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def hf_host(url: str) -> bool:
    """HTTPS to Hugging Face: huggingface.co, *.huggingface.co or *.hf.co (where file downloads are redirected)."""
    u = urllib.parse.urlsplit(url)
    host = (u.hostname or "").lower()
    return u.scheme == "https" and (host == "huggingface.co" or host.endswith((".huggingface.co", ".hf.co")))


class HttpsOnly(urllib.request.HTTPRedirectHandler):
    max_redirections = 5

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not hf_host(newurl):
            raise MirrorError(f"refusing a redirect to {newurl}")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


OPENER = urllib.request.build_opener(HttpsOnly)


def check_url(url: str) -> None:
    if not url.startswith("https://huggingface.co/"):
        raise MirrorError(f"refusing {url}")


def get_json(url: str):
    check_url(url)
    req = urllib.request.Request(url, headers={"User-Agent": "khmerophon-mirror"})
    with OPENER.open(req, timeout=60) as r:
        return json.load(r)


def download(url: str, dest: str) -> None:
    """url -> dest via dest.part; never leaves a partial file under the final name."""
    check_url(url)
    os.makedirs(os.path.dirname(dest), exist_ok=True)
    part = dest + ".part"
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "khmerophon-mirror"})
            with OPENER.open(req, timeout=60) as r, open(part, "wb") as f:
                shutil.copyfileobj(r, f, 1 << 20)
            break
        except (OSError, http.client.HTTPException) as e:
            if attempt == 2:
                if os.path.exists(part):
                    os.remove(part)
                raise MirrorError(f"download failed: {url}: {e}") from e
            time.sleep(2 * (attempt + 1))
    os.replace(part, dest)


def pins() -> tuple[str, str, dict[str, str]]:
    """HF_REPO, HF_SHA and the onnx/<file> SHA-256 lines of scripts/get_model.sh."""
    text = open(GET_MODEL, encoding="utf-8").read()
    repo = re.search(r'^HF_REPO="([^"]+)"$', text, re.M)
    commit = re.search(r'^HF_SHA="([0-9a-f]{40})"$', text, re.M)
    files = dict(re.findall(r"^(\S+\.(?:onnx|json|tsv)) ([0-9a-f]{64})$", text, re.M))
    if not repo or not commit or len(files) != 4:
        raise MirrorError(f"could not read the pins in {GET_MODEL}")
    return repo.group(1), commit.group(1), {f"onnx/{k}": v for k, v in files.items()}


def known_sha256() -> dict[str, str]:
    """Hashes the repo already pins elsewhere: the manifest must agree with every one of them."""
    _, _, known = pins()
    init = json.load(open(FT_CONFIG, encoding="utf-8"))["init"]["sha256"]
    for name in ("config.json", "model.safetensors", "tokenizer.json"):
        known[name] = init[name]
    return known


def local_copies(commit: str, path: str) -> list[str]:
    """Files this checkout already holds for the same commit (used only if their SHA-256 matches)."""
    base = os.path.basename(path)
    return [os.path.join(OUT, f"hf-{commit[:12]}", base) if "/" not in path else "",
            os.path.join(ROOT, "models", "akkhara-mini", "onnx", base) if path.startswith("onnx/") else ""]


def files_dir(commit: str) -> str:
    return os.path.join(OUT, f"mirror-{commit[:12]}", "files")


def fetch(repo: str, commit: str, entry: dict, dest: str) -> None:
    """dest = the file at the commit, checked against the manifest entry (size + SHA-256)."""
    if os.path.exists(dest) and os.path.getsize(dest) == entry["size"] and sha256(dest) == entry["sha256"]:
        return
    for src in local_copies(commit, entry["path"]):
        if src and os.path.isfile(src) and sha256(src) == entry["sha256"]:
            os.makedirs(os.path.dirname(dest), exist_ok=True)
            shutil.copyfile(src, dest + ".part")
            os.replace(dest + ".part", dest)
            log(f"ok (local copy)  {entry['path']}")
            return
    download(f"https://huggingface.co/{repo}/resolve/{commit}/{urllib.parse.quote(entry['path'])}", dest)
    if os.path.getsize(dest) != entry["size"] or sha256(dest) != entry["sha256"]:
        os.remove(dest)
        raise MirrorError(f"{entry['path']}: size or SHA-256 differs from the manifest")
    log(f"ok (downloaded)  {entry['path']}")


# ---- pin -------------------------------------------------------------------------------------------------
def cmd_pin() -> None:
    repo, commit, _ = pins()
    tree = get_json(f"{API}/{repo}/tree/{commit}?recursive=true")
    info = get_json(f"{API}/{repo}/revision/{commit}")
    licence = (info.get("cardData") or {}).get("license")
    if licence != "apache-2.0":
        raise MirrorError(f"the original's card says licence {licence!r}, not apache-2.0: stop, ask the owner")
    entries = sorted((e for e in tree if e["type"] == "file"), key=lambda e: e["path"])
    ours = {n.lower() for n in ADDED if n not in RENAMED} | {n.lower() for n in RENAMED.values()}
    clash = {}  # lower-case name -> paths: a Mac disk ignores case, so two such files would overwrite each other
    for e in entries:
        clash.setdefault(e["path"].lower(), []).append(e["path"])

    def refused(p: str) -> bool:  # pickles, odd paths, and names the copy itself writes (would be overwritten)
        return (p.lower().endswith(PICKLE_SUFFIXES) or ".." in p.split("/") or p.startswith("/")
                or p.lower() in ours or len(clash[p.lower()]) > 1)
    bad = [e["path"] for e in entries if refused(e["path"])]
    if bad:
        raise MirrorError(f"files this mirror does not take: {bad}")
    known = known_sha256()
    out = files_dir(commit)
    files = []
    for e in entries:
        dest = os.path.join(out, e["path"])
        lfs = e.get("lfs")
        if not (os.path.exists(dest) and os.path.getsize(dest) == e["size"]):
            done = False
            want = known.get(e["path"])
            for src in local_copies(commit, e["path"]):
                if src and os.path.isfile(src) and want and sha256(src) == want:
                    os.makedirs(os.path.dirname(dest), exist_ok=True)
                    shutil.copyfile(src, dest + ".part")
                    os.replace(dest + ".part", dest)
                    done = True
                    log(f"ok (local copy)  {e['path']}")
                    break
            if not done:
                download(f"https://huggingface.co/{repo}/resolve/{commit}/{urllib.parse.quote(e['path'])}", dest)
                log(f"ok (downloaded)  {e['path']}")
        digest = sha256(dest)
        problem = None
        if os.path.getsize(dest) != e["size"]:
            problem = f"{os.path.getsize(dest)} bytes, Hugging Face says {e['size']}"
        elif lfs and digest != lfs["oid"]:
            problem = f"SHA-256 {digest}, Hugging Face's LFS id {lfs['oid']}"
        elif not lfs and git_blob_sha1(dest) != e["oid"]:
            problem = f"git blob id differs from Hugging Face's {e['oid']}"
        elif e["path"] in known and known[e["path"]] != digest:
            problem = f"SHA-256 {digest} differs from our own pin {known[e['path']]}"
        if problem:
            os.remove(dest)  # a file that fails its check is not kept
            raise MirrorError(f"{e['path']}: {problem}")
        files.append({"path": e["path"], "size": e["size"], "sha256": digest,
                      "hf_id": ("lfs sha256 " if lfs else "git blob ") + (lfs["oid"] if lfs else e["oid"])})
    missing = sorted(set(known) - {f["path"] for f in files})
    if missing:
        raise MirrorError(f"pinned elsewhere but not at the commit: {missing}")
    manifest = {
        "what": "every file of the original akkhara-mini repo at one commit (tools/model/mirror.py)",
        "model": "akkhara-mini", "author": "Ing Muyleang", "licence": "Apache-2.0 (the original's model card)",
        "source": f"https://huggingface.co/{repo}/tree/{commit}", "hf_repo": repo, "hf_sha": commit,
        "commit_date": info.get("lastModified"),
        "checked": "size + Hugging Face's own id (LFS SHA-256 or git blob SHA-1) + our pins in scripts/get_model.sh "
                   "and train/configs/finetune-gpu.json",
        "files": files,
    }
    os.makedirs(os.path.dirname(MANIFEST), exist_ok=True)
    with open(MANIFEST, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=1, ensure_ascii=False)
        f.write("\n")
    log(f"{len(files)} files, {sum(x['size'] for x in files):,} bytes, all checked -> {os.path.relpath(MANIFEST, ROOT)}")


# ---- build -----------------------------------------------------------------------------------------------
def card(m: dict, sums: list[tuple[str, int, str]]) -> str:
    repo, commit = m["hf_repo"], m["hf_sha"]
    rows = "\n".join(f"| `{p}` | {size:,} | `{h}` |" for p, size, h in sums)
    return f"""---
license: apache-2.0
language:
- km
- en
datasets:
- muyleanging/Akkhara-Sing-Khmer
tags:
- khmer
- transliteration
- mirror
---

# akkhara-mini by Ing Muyleang (backup copy)

**This is an unchanged copy of someone else's model, kept as a backup.** akkhara-mini was made and trained by
**Ing Muyleang**. The original is [{repo}](https://huggingface.co/{repo}): please use, credit and cite the original
(the author's citation is at the end of [ORIGINAL_README.md](ORIGINAL_README.md)).

- Copied from commit [`{commit}`](https://huggingface.co/{repo}/tree/{commit}) ({(m.get("commit_date") or "")[:10]}).
  Every original file has the same bytes as there (SHA-256 below and in [SHA256SUMS](SHA256SUMS)).
- The author's own model card, unchanged, is [ORIGINAL_README.md](ORIGINAL_README.md): what the model does, its
  training data, results and how to use it.
- Licence: Apache License 2.0, the original's licence. Full text in [LICENSE](LICENSE), credit in [NOTICE](NOTICE).
- Why the copy: the Khmerophon keyboard ships akkhara-mini unchanged and keeps this copy so its builds still work if
  the original moves. Khmerophon did not train or change this model, and is not affiliated with or endorsed by its
  author.
- Changes from the original: `README.md` was renamed `ORIGINAL_README.md` (same bytes); this `README.md`, `LICENSE`,
  `NOTICE` and `SHA256SUMS` were added. Nothing else.

| File | Bytes | SHA-256 |
|---|---:|---|
{rows}
"""


def notice(m: dict) -> str:
    repo, commit = m["hf_repo"], m["hf_sha"]
    return (
        "akkhara-mini (Sing Khmer to Khmer script), safetensors and ONNX files, by Ing Muyleang.\n"
        f"Original: https://huggingface.co/{repo} (commit {commit}).\n"
        "Licence: Apache License 2.0 (LICENSE in this folder; https://www.apache.org/licenses/LICENSE-2.0).\n"
        "\n"
        "This is an unchanged backup copy kept for the Khmerophon keyboard: every original file has the same bytes as at that\n"
        "commit (SHA256SUMS). Changes: README.md renamed ORIGINAL_README.md (same bytes); README.md, LICENSE, NOTICE\n"
        "and SHA256SUMS added. Khmerophon did not train or change the model.\n"
    )


def cmd_build() -> None:
    repo, commit, _ = pins()
    m = json.load(open(MANIFEST, encoding="utf-8"))
    if (m["hf_repo"], m["hf_sha"]) != (repo, commit):
        raise MirrorError(f"{MANIFEST} is for {m['hf_repo']}@{m['hf_sha'][:7]}, the pin is {repo}@{commit[:7]}: "
                          "run pin first")
    known = known_sha256()
    for f in m["files"]:
        if f["path"] in known and known[f["path"]] != f["sha256"]:
            raise MirrorError(f"manifest and our pins disagree on {f['path']}")
    if sha256(LICENSE_FILE) != LICENSE_SHA256:
        raise MirrorError(f"{LICENSE_FILE} is not the Apache-2.0 text this script expects")
    src = files_dir(commit)
    for f in m["files"]:
        fetch(repo, commit, f, os.path.join(src, f["path"]))
    final_up = os.path.join(OUT, f"mirror-{commit[:12]}", "upload")
    up = final_up + ".part"  # filled here, renamed to upload/ only when complete
    for d in (up, final_up):
        if os.path.exists(d):  # folders this script made: start clean so nothing stale goes up
            shutil.rmtree(d)
    for f in m["files"]:
        to = RENAMED.get(f["path"], f["path"])
        dest = os.path.join(up, to)
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        shutil.copyfile(os.path.join(src, f["path"]), dest)
        if sha256(dest) != f["sha256"]:
            raise MirrorError(f"copy of {f['path']} differs")
    shutil.copyfile(LICENSE_FILE, os.path.join(up, "LICENSE"))
    with open(os.path.join(up, "NOTICE"), "w", encoding="utf-8") as fh:
        fh.write(notice(m))
    payload = []
    for dirpath, _, names in os.walk(up):
        for n in names:
            p = os.path.relpath(os.path.join(dirpath, n), up)
            payload.append((p, os.path.getsize(os.path.join(up, p)), sha256(os.path.join(up, p))))
    payload.sort()
    with open(os.path.join(up, "README.md"), "w", encoding="utf-8") as fh:
        fh.write(card(m, payload))
    final = []
    for dirpath, _, names in os.walk(up):
        for n in names:
            p = os.path.relpath(os.path.join(dirpath, n), up)
            if p != "SHA256SUMS":
                final.append((p, sha256(os.path.join(up, p))))
    with open(os.path.join(up, "SHA256SUMS"), "w", encoding="utf-8") as fh:
        fh.writelines(f"{h}  {p}\n" for p, h in sorted(final))
    total = sum(os.path.getsize(os.path.join(dp, n)) for dp, _, ns in os.walk(up) for n in ns)
    os.replace(up, final_up)
    up = final_up
    log(f"ready: {os.path.relpath(up, ROOT)} ({len(final) + 1} files, {total:,} bytes); "
        f"{len(m['files'])} original files unchanged, {len(ADDED)} added, README.md -> ORIGINAL_README.md")
    print(os.path.relpath(up, ROOT))


# ---- verify ----------------------------------------------------------------------------------------------
def cmd_verify(target: str, revision: str) -> None:
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]*/[A-Za-z0-9][A-Za-z0-9._-]*", target):
        raise MirrorError(f"not a repo id: {target!r} (OWNER/NAME)")
    if not re.fullmatch(r"[A-Za-z0-9._/-]+", revision) or ".." in revision:
        raise MirrorError(f"not a revision: {revision!r}")
    _, commit, _ = pins()
    up = os.path.join(OUT, f"mirror-{commit[:12]}", "upload")
    if not os.path.isdir(up):
        raise MirrorError("no upload/ folder: run build first")
    try:
        tree = get_json(f"{API}/{target}/tree/{urllib.parse.quote(revision, safe='')}?recursive=true")
    except OSError as e:
        raise MirrorError(f"cannot list {target} ({e}); a private repo cannot be checked without a token, "
                          "and this script takes none") from e
    remote = {e["path"]: e for e in tree if e["type"] == "file"}
    local = sorted(os.path.relpath(os.path.join(dp, n), up) for dp, _, ns in os.walk(up) for n in ns)
    rows, ok = [], True
    for p in local:
        e = remote.get(p)
        lp = os.path.join(up, p)
        if e is None:
            state = "MISSING"
        elif e["size"] != os.path.getsize(lp):
            state = "SIZE DIFFERS"
        elif e.get("lfs"):
            state = "same" if e["lfs"]["oid"] == sha256(lp) else "SHA-256 DIFFERS"
        else:
            state = "same" if e["oid"] == git_blob_sha1(lp) else "BYTES DIFFER"
        ok &= state == "same"
        rows.append((p, state))
    extra = sorted(set(remote) - set(local))
    for p, state in rows:
        print(f"{state:16} {p}")
    for p in extra:
        print(f"{'EXTRA (remote)':16} {p}")
    print(f"{'VERIFIED' if ok and not extra else 'NOT VERIFIED'}: {target}@{revision}, "
          f"{sum(s == 'same' for _, s in rows)} of {len(rows)} files the same, {len(extra)} extra")
    if not ok or extra:
        sys.exit(1)


def main(argv: list[str]) -> None:
    if len(argv) >= 1 and argv[0] == "pin" and len(argv) == 1:
        cmd_pin()
    elif len(argv) >= 1 and argv[0] == "build" and len(argv) == 1:
        cmd_build()
    elif len(argv) in (2, 4) and argv[0] == "verify" and (len(argv) == 2 or argv[2] == "--revision"):
        cmd_verify(argv[1], argv[3] if len(argv) == 4 else "main")
    else:
        print(__doc__.split("\n\n")[0], file=sys.stderr)
        sys.exit(2)


if __name__ == "__main__":
    try:
        main(sys.argv[1:])
    except MirrorError as e:
        log(f"STOP: {e}")
        sys.exit(1)
