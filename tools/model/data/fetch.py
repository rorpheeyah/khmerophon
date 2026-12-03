#!/usr/bin/env python3
"""Download the v2 training sources (tools/model/data/sources.json) into models/data/raw/ (git-ignored).

    python -I tools/model/data/fetch.py                 # every source; files already there are re-checked
    python -I tools/model/data/fetch.py --repin geonames-kh   # adopt a new upstream snapshot (see below)

Security-by-Default (docs/SECURITY.md M1, M2, T14):
  - HTTPS only, and only from the hosts in ALLOWED_HOSTS (the named sources); a redirect to any other host,
    or to plain HTTP, stops the download
  - every file has a size limit (max_bytes, checked while streaming) and a pinned SHA-256; a mismatch deletes
    the file and stops (fail closed)
  - archives: only the named members are read, each with its own size limit (no extraction to disk paths
    taken from the archive, so no path traversal; no zip bombs)
  - nothing is executed or imported from the downloads: they are read as bytes / UTF-8 text by build.py
  - standard library only (no third-party code touches untrusted data); run it with `python -I`
Versions: sources pinned to a commit or a dated release keep their SHA-256 for ever. GeoNames (daily) and
Tatoeba (weekly) publish only their latest snapshot: when upstream changes, the download no longer matches
the pin and fetch stops. The cached raw file keeps rebuilds reproducible; to move to the new snapshot run
--repin <id>, which records the new SHA-256, size and date in sources.json (review and commit that diff,
then rebuild: the manifest hashes change).
A file with "use": false in sources.json is on hold (its "hold" field says why): not downloaded, not used.
"""
import argparse
import bz2
import datetime
import hashlib
import json
import os
import sys
import time
import urllib.parse
import urllib.request
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
SOURCES = os.path.join(HERE, "sources.json")
RAW = os.path.join(REPO, "models", "data", "raw")
ALLOWED_HOSTS = {
    "raw.githubusercontent.com",   # google/language-resources, Chhunneng/khmer-text-transliteration (pinned commits)
    "download.geonames.org",       # GeoNames KH.zip
    "www2.nict.go.jp",             # ALT Parallel Corpus (NICT)
    "downloads.tatoeba.org",       # Tatoeba per-language export
}


class FetchError(Exception):
    pass


def log(msg: str) -> None:
    print(f"[fetch] {msg}", file=sys.stderr, flush=True)


def sha256_file(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def check_url(url: str) -> None:
    u = urllib.parse.urlsplit(url)
    if u.scheme != "https" or u.hostname not in ALLOWED_HOSTS:
        raise FetchError(f"refusing {url}: only https:// from {sorted(ALLOWED_HOSTS)}")


class SameRulesRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        check_url(newurl)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def download(url: str, dest: str, max_bytes: int) -> None:
    check_url(url)
    opener = urllib.request.build_opener(SameRulesRedirect)
    part = dest + ".part"
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "khmerophon-data-fetch"})
            with opener.open(req, timeout=120) as r, open(part, "wb") as f:
                n = 0
                while True:
                    block = r.read(1 << 20)
                    if not block:
                        break
                    n += len(block)
                    if n > max_bytes:
                        raise FetchError(f"{url}: larger than its limit of {max_bytes} bytes")
                    f.write(block)
            return os.replace(part, dest)
        except FetchError:
            if os.path.exists(part):
                os.remove(part)
            raise
        except OSError as e:
            if os.path.exists(part):
                os.remove(part)
            if attempt == 2:
                raise FetchError(f"download failed: {url}: {e}") from e
            time.sleep(2 * (attempt + 1))


def read_member(archive: str, kind: str, member: str | None, max_bytes: int) -> bytes:
    """One member of a zip (by exact name) or the content of a .bz2, with a size limit."""
    if kind == "zip":
        with zipfile.ZipFile(archive) as z:
            info = z.getinfo(member)  # KeyError if absent
            if info.file_size > max_bytes:
                raise FetchError(f"{archive}:{member}: {info.file_size} bytes, over its limit {max_bytes}")
            with z.open(info) as f:
                data = f.read(max_bytes + 1)
    elif kind == "bz2":
        with bz2.open(archive, "rb") as f:
            data = f.read(max_bytes + 1)
    else:
        raise FetchError(f"unknown archive kind {kind}")
    if len(data) > max_bytes:
        raise FetchError(f"{archive}: unpacked member over its limit {max_bytes}")
    return data


def fetch_source(src: dict, repin: bool) -> list[dict]:
    folder = os.path.join(RAW, src["id"])
    os.makedirs(folder, exist_ok=True)
    changed = []
    for f in src["files"]:
        if not f.get("use", True):
            log(f"held         {src['id']}/{f['name']} (\"use\": false, not downloaded): {f.get('hold', '')[:60]}")
            continue
        dest = os.path.join(folder, f["name"])
        want = f.get("sha256", "")
        if os.path.exists(dest) and want and sha256_file(dest) == want and not repin:
            log(f"ok (cached)  {src['id']}/{f['name']}")
        else:
            download(f["url"], dest, f["max_bytes"])
            got = sha256_file(dest)
            if repin:
                if got != want:
                    changed.append({"file": f, "sha256": got, "bytes": os.path.getsize(dest)})
                    log(f"repinned     {src['id']}/{f['name']} {got[:16]}")
            elif got != want:
                os.remove(dest)
                hint = (f" (upstream publishes only its latest snapshot: review and run --repin {src['id']})"
                        if src.get("snapshot") else "")
                raise FetchError(f"SHA-256 mismatch for {f['url']}: got {got}, want {want or '(none)'}{hint}")
            else:
                log(f"ok           {src['id']}/{f['name']}")
        for m in f.get("extract", []):
            out = os.path.join(folder, m["as"])
            data = read_member(dest, m["kind"], m.get("member"), m["max_bytes"])
            with open(out + ".part", "wb") as fo:
                fo.write(data)
            os.replace(out + ".part", out)
    return changed


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--only", nargs="*", default=None, help="source ids (default: all)")
    p.add_argument("--repin", nargs="*", default=None, help="source ids whose new upstream snapshot to adopt")
    args = p.parse_args(argv)
    with open(SOURCES, encoding="utf-8") as f:
        doc = json.load(f)
    ids = [s["id"] for s in doc["sources"]]
    for x in (args.only or []) + (args.repin or []):
        if x not in ids:
            p.error(f"unknown source {x}: one of {', '.join(ids)}")
    repin = set(args.repin or [])
    dirty = False
    for src in doc["sources"]:
        if args.only is not None and src["id"] not in args.only and src["id"] not in repin:
            continue
        for c in fetch_source(src, src["id"] in repin):
            c["file"]["sha256"] = c["sha256"]
            c["file"]["bytes"] = c["bytes"]
            if src.get("snapshot"):
                src["version"] = f"{src['snapshot']} snapshot, fetched {datetime.date.today().isoformat()}"
            dirty = True
    if dirty:
        with open(SOURCES, "w", encoding="utf-8") as f:
            json.dump(doc, f, ensure_ascii=False, indent=1)
            f.write("\n")
        log(f"wrote new pins to {os.path.relpath(SOURCES, REPO)}: review the diff before committing")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (FetchError, KeyError, zipfile.BadZipFile, OSError) as e:
        print(f"fetch.py: error: {e}", file=sys.stderr)
        sys.exit(2)
