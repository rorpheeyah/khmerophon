#!/usr/bin/env python3
"""Keep the guide's shared parts in step, and check every page. Standard library only.

    python3 docs/book/learn/_tools/sync.py          # rewrite the shared parts, then check
    python3 docs/book/learn/_tools/sync.py --check  # check only (exit 1 on a problem)

The pages are plain static HTML and work without this script (no build step). It only rewrites the blocks
between these markers in every page, from the chapter list below:
  <!-- nav --> ... <!-- /nav -->   the chapter list (sidebar on a wide screen, a menu on a phone)
  <!-- pn --> ... <!-- /pn -->     "chapter done" tick + previous / next links (chapter pages only)
  <!-- chapters --> ... <!-- /chapters -->   the chapter list on the cover (index.html)
A chapter whose file does not exist yet is listed without a link ("soon").

Checks: every relative href / src points to a file in this folder tree, every #anchor exists, no page loads
anything from outside (no http(s) URL in src, link rel=stylesheet, @import or url()), every page has a
<title>, the CSP meta and lang attributes on Khmer text are not checked here (the reviewer does that).
"""
import html
import os
import re
import sys
from html.parser import HTMLParser

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

# (id, file, title, one line for the cover)
CHAPTERS = [
    ("00", "00-start.html", "Start here: the map", "Which fields meet in Khmerophon, and a study plan"),
    ("01", "01-task.html", "The task", "Sing Khmer, transliteration, Khmer script"),
    ("02", "02-text-as-numbers.html", "Text as numbers", "Unicode, tokens, vocabularies, padding"),
    ("03", "03-neural-networks.html", "Neural networks", "Tensors, loss, gradients, training, splits"),
    ("04", "04-transformers.html", "Transformers", "Attention, encoder-decoder, T5"),
    ("05", "05-training.html", "Training seq2seq", "Teacher forcing, schedules, bf16, a real NaN bug"),
    ("06", "06-data.html", "Data and licences", "Sources, our romanizer, leakage, datasheets"),
    ("07", "07-decoding.html", "Decoding", "Greedy, beam search, top-5, chunks"),
    ("08", "08-fast-and-small.html", "Fast and small", "KV cache, int8, ONNX Runtime, p50 / p95"),
    ("09", "09-evaluation.html", "Evaluation", "Top-1, top-5, CER, fair comparisons"),
    ("10", "10-input-methods.html", "Input methods and HCI", "Keyboards, NiDA, suggestion UX"),
    ("11", "11-ethics.html", "Ethics, privacy, licences", "On-device ML, consent, clean-room"),
    ("12", "12-research.html", "From project to research", "Papers, thesis directions"),
]
EXTRA = [("G", "glossary.html", "Glossary", "English, Khmer, one line each")]
PAGES = ["index.html"] + [c[1] for c in CHAPTERS] + [e[1] for e in EXTRA]


def exists(name: str) -> bool:
    return os.path.exists(os.path.join(ROOT, name))


def toc(current: str) -> str:
    rows = []
    for cid, f, title, _ in CHAPTERS + EXTRA:
        cur = ' aria-current="page"' if f == current else ""
        num = "" if cid == "G" else cid
        t = html.escape(title)
        if exists(f):
            rows.append(f'<li><a href="{f}" data-ch="{cid}"{cur}><span class="n">{num}</span><span>{t}</span>'
                        f'<span class="tick" aria-label="done">✓</span></a></li>')
        else:
            rows.append(f'<li><a aria-disabled="true" class="soon"><span class="n">{num}</span><span>{t} '
                        f'<small class="muted">(soon)</small></span><span></span></a></li>')
    return "\n".join(rows)


def nav(current: str) -> str:
    brand = ('<a class="brand" href="index.html"><span class="brand-mark" lang="km">ខ</span>'
             '<span class="brand-text"><b>Khmerophon</b><span>Learning guide</span></span></a>')
    items = toc(current)
    return (f'<!-- nav -->\n<details class="mnav"><summary>{brand}<span class="menu-btn">Chapters</span></summary>\n'
            f'<nav aria-label="Chapters (menu)"><ul class="toc">\n{items}\n</ul></nav></details>\n'
            f'<aside class="side"><nav aria-label="Chapters">{brand}\n<p class="toc-label">Chapters</p>\n'
            f'<ul class="toc">\n{items}\n</ul></nav></aside>\n<!-- /nav -->')


def pn(current: str) -> str:
    order = [c for c in CHAPTERS + EXTRA if exists(c[1])]
    idx = next(i for i, c in enumerate(order) if c[1] == current)
    cid, _, title, _ = order[idx]
    out = ["<!-- pn -->"]
    if cid != "G":
        out.append(f'<div class="done"><input type="checkbox" id="done" data-ch="{cid}">'
                   f'<label for="done">I finished this chapter (kept in this browser only)</label></div>')
    out.append('<nav class="pn" aria-label="Previous and next">')
    if idx > 0:
        p = order[idx - 1]
        out.append(f'<a class="prev" href="{p[1]}"><span>Previous</span>{html.escape(p[2])}</a>')
    else:
        out.append('<a class="prev" href="index.html"><span>Previous</span>Contents</a>')
    if idx + 1 < len(order):
        n = order[idx + 1]
        out.append(f'<a class="next" href="{n[1]}"><span>Next</span>{html.escape(n[2])}</a>')
    else:
        out.append('<a class="next" href="index.html"><span>Back to</span>Contents</a>')
    out.append("</nav>")
    out.append('<p class="foot">Khmerophon learning guide, private study notes in the repo '
               '(<code>docs/book/learn/</code>). The model in the app is akkhara-mini by Ing Muyleang '
               '(Apache-2.0); Khmerophon is a hard fork of Akkhara Keyboard by Ing Muyleang.</p>')
    out.append("<!-- /pn -->")
    return "\n".join(out)


def cover_list() -> str:
    rows = []
    for cid, f, title, line in CHAPTERS + EXTRA:
        inner = (f'<span class="n">{cid}</span><span class="t"><b>{html.escape(title)}</b>'
                 f'<span>{html.escape(line)}</span></span>')
        if exists(f):
            rows.append(f'<li><a href="{f}" data-ch="{cid}">{inner}<span class="st"></span></a></li>')
        else:
            rows.append(f'<li><a aria-disabled="true" class="soon">{inner}<span class="st">soon</span></a></li>')
    return "<!-- chapters -->\n<ol class=\"chap-list\">\n" + "\n".join(rows) + "\n</ol>\n<!-- /chapters -->"


def replace_block(text: str, tag: str, new: str) -> str:
    pat = re.compile(rf"<!-- {tag} -->.*?<!-- /{tag} -->", re.S)
    if not pat.search(text):
        return text
    return pat.sub(lambda _m: new, text, count=1)


class Links(HTMLParser):
    def __init__(self):
        super().__init__()
        self.refs: list[tuple[str, str, str]] = []  # (tag, attr, value)
        self.ids: set[str] = set()
        self.title = False

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if "id" in a:
            self.ids.add(a["id"])
        if tag == "title":
            self.title = True
        for k in ("href", "src"):
            if k in a and a[k] is not None:
                self.refs.append((tag, k, a[k]))
        if tag == "link" and "stylesheet" in (a.get("rel") or "") and re.match(r"https?:", a.get("href") or ""):
            self.refs.append((tag, "remote-stylesheet", a["href"]))


def check() -> list[str]:
    problems = []
    parsed = {}
    for name in sorted(os.listdir(ROOT)):
        if name.endswith(".html"):
            p = Links()
            with open(os.path.join(ROOT, name), encoding="utf-8") as f:
                text = f.read()
            p.feed(text)
            parsed[name] = (p, text)
    for name, (p, text) in parsed.items():
        if not p.title:
            problems.append(f"{name}: no <title>")
        if re.search(r"@import|url\(\s*['\"]?https?:", text):
            problems.append(f"{name}: @import or remote url() in the page")
        for tag, attr, val in p.refs:
            if attr == "remote-stylesheet":
                problems.append(f"{name}: remote stylesheet {val}")
                continue
            if re.match(r"https?:", val):
                if attr == "src" or tag != "a":
                    problems.append(f"{name}: loads from outside: <{tag} {attr}={val}>")
                continue
            if val.startswith(("mailto:", "data:")):
                problems.append(f"{name}: unexpected {val[:20]}")
                continue
            path, _, frag = val.partition("#")
            target = name if not path else os.path.normpath(os.path.join(os.path.dirname(name), path))
            full = os.path.join(ROOT, target)
            if not os.path.exists(full):
                problems.append(f"{name}: broken link {val}")
                continue
            if frag and target.endswith(".html"):
                tp = parsed.get(target)
                if tp and frag not in tp[0].ids:
                    problems.append(f"{name}: missing anchor {val}")
    css = open(os.path.join(ROOT, "assets", "learn.css"), encoding="utf-8").read()
    for u in re.findall(r"url\(\s*['\"]?([^'\")]+)", css):
        if re.match(r"https?:", u):
            problems.append(f"learn.css: remote url {u}")
        elif not os.path.exists(os.path.join(ROOT, "assets", u)):
            problems.append(f"learn.css: missing {u}")
    return problems


def main(argv) -> int:
    if "--check" not in argv:
        for f in PAGES:
            path = os.path.join(ROOT, f)
            if not os.path.exists(path):
                continue
            with open(path, encoding="utf-8") as fh:
                text = fh.read()
            new = replace_block(text, "nav", nav(f))
            if f != "index.html":
                new = replace_block(new, "pn", pn(f))
            else:
                new = replace_block(new, "chapters", cover_list())
            if new != text:
                with open(path, "w", encoding="utf-8") as fh:
                    fh.write(new)
                print(f"updated {f}")
    problems = check()
    for p in problems:
        print("PROBLEM", p)
    print("ok" if not problems else f"{len(problems)} problem(s)")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
