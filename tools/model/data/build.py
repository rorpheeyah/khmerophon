#!/usr/bin/env python3
"""Build the v2 training pairs (Sing Khmer -> Khmer) from the fetched sources, deterministically.

    python -I tools/model/data/build.py [--seed 20261203] [--out models/data/v2]
    (bash tools/model/run_data.sh = fetch + build twice + compare; the normal way)

Input: models/data/raw/<source>/ (fetch.py, pinned SHA-256), tools/model/data/chat_forms.tsv (ours),
the owner's download of Akkhara-Sing-Khmer (akkhara.py: CC BY-SA 4.0, owner 2026-12-08; its spelling tables and
the author's own pairs that pass its filters; --no-akkhara leaves it out), docs/eval/*.tsv, the owner's rows in
tools/model/out/owner/real_chat_owner.tsv and the Akkhara eval sets (only to keep their rows OUT of the data),
optional --owner-pairs (rows the owner marked for training). Output (git-ignored): <out>/{train,val,test}.jsonl,
tokenizer.json, MANIFEST.json; the manifest is also written to tools/model/data/MANIFEST.json (committed).

Steps:
  1. scan: every source line goes through scan.py (secrets, personal data); a line with a hit is dropped
  2. text: ALT and Tatoeba sentences are cut at punctuation into runs, Khmer runs are split into words
     (khmer.Segmenter, fewest dictionary words), runs are cut into pieces of 2-12 words (seeded)
     words: every Khmer word of the Google lexicon, every Chhunneng spelling pair, every word of Akkhara's
     rule-based spelling table, GeoNames Khmer names
  3. spellings: 2-4 per piece (words: 2) from romanize.Romanizer, the first one "clean", the others "chat"
     with probability CHAT_P; piece noise: glued words, a word split at a syllable, a capital first letter;
     Khmer digits are typed as ASCII digits, Latin words and ASCII digits stay as they are. Clean spellings
     come from the Google phonemes or Akkhara's rule-based table (equal weight when a word has both), else the
     letter rules; chat forms from chat_forms.tsv and Akkhara's abbreviations and confirmed spellings
     pairs: the Akkhara author's own pairs (akkhara.py filters), as typed
  4. target: the Khmer words joined like the engine joins pieces (live_engine.join: no space between Khmer,
     one space next to a Latin word)
  5. eval leak check: a pair is dropped when its Khmer equals an eval row's expected, contains one
     (6+ letters), shares 20+ letters in a row with one, or its Sing equals an eval input (eval rows: docs/eval,
     the owner's rows, the Akkhara eval sets)
  6. dedupe on (sing, khmer); split by source document: sha256("split:" + doc) -> train 96% / val 2% /
     test 2%, so one sentence, word or name never lands in two splits
  7. tokenizer.json: our own character vocabulary from the train split (count >= 2, plus ASCII letters,
     digits, space, Khmer khan and signs, ASCII punctuation), <pad> 0, </s> 1, <unk> 2 like the engine expects
Every row: sing, khmer, source, licence, doc, kind (sentence / word / name / owner / pair), spell (the spelling
resources used: google-lexicon-km phonemes, chhunneng spellings or variants, akkhara tables or pairs, ours =
chat_forms.tsv and the letter rules). Randomness: one random.Random per document, seeded from (--seed, doc), so a row does not
depend on the order of the others, and a dropped source changes nothing else.
"""
import argparse
import hashlib
import json
import os
import random
import re
import sys
import unicodedata

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import akkhara  # noqa: E402
import khmer  # noqa: E402
import scan  # noqa: E402
from romanize import Romanizer, load_chat_forms  # noqa: E402

REPO = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
RAW = os.path.join(REPO, "models", "data", "raw")
SOURCES = os.path.join(HERE, "sources.json")
CHAT_FORMS = os.path.join(HERE, "chat_forms.tsv")
EVAL_DIR = os.path.join(REPO, "docs", "eval")
COMMITTED_MANIFEST = os.path.join(HERE, "MANIFEST.json")
OWNER_EVAL = os.path.join(REPO, "tools", "model", "out", "owner", "real_chat_owner.tsv")  # owner's 193 rows (eval)
CODE_FILES = ("build.py", "romanize.py", "khmer.py", "scan.py", "chat_forms.tsv", "sources.json", "fetch.py",
              "akkhara.py", "akkhara-sing-khmer.json")

MAX_CHARS = 150          # engine: at most 159 ids + </s> in, 160 out
PIECE_MIN, PIECE_MAX = 2, 12
CHAT_P = 0.6             # a spelling after the first is "chat" style with this probability
GLUE_ALL_P = 0.05        # piece typed without spaces (nhtvpsar), pieces of <= 4 words
GLUE_PAIR_P = 0.04       # two neighbouring words glued
SPLIT_WORD_P = 0.06      # a multi-syllable word typed in two parts (sab bay)
CAPITAL_P = 0.03         # first letter capitalised (phone keyboards)
LOWER_LATIN_P = 0.5      # a Latin word lowercased (both sides)
LEAK_CONTAINS_MIN = 6
LEAK_NGRAM = 20
SPLITS = (("train", 960), ("val", 980), ("test", 1000))


def sha256_file(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def is_latin_letter(c: str) -> bool:
    return ord(c) < 128 and c.isalpha()


def join(left: str, right: str) -> str:
    """tools/model/live_engine.py join(): the engine's rule for gluing Khmer pieces."""
    if not left:
        return right
    if not right:
        return left
    if is_latin_letter(left[-1]) or is_latin_letter(right[0]):
        return left + " " + right
    return left + right


def doc_rng(seed: int, doc: str) -> random.Random:
    return random.Random(int(hashlib.sha256(f"{seed}:{doc}".encode()).hexdigest()[:16], 16))


def split_of(doc: str) -> str:
    x = int(hashlib.sha256(f"split:{doc}".encode()).hexdigest()[:8], 16) % 1000
    return next(name for name, cut in SPLITS if x < cut)


# ---- sources ---------------------------------------------------------------------------------------------
class Stats:
    def __init__(self):
        self.d: dict[str, dict] = {}

    def add(self, source: str, key: str, n: int = 1):
        s = self.d.setdefault(source, {})
        s[key] = s.get(key, 0) + n


def clean_line(text: str, source: str, stats: Stats) -> str | None:
    h = scan.hits(text)
    if h:
        for rule in h:
            stats.add(source, f"scan_dropped_{rule}")
        stats.add(source, "scan_dropped_lines")
        return None
    return text


def read_lexicon(stats: Stats) -> tuple[dict[str, list[str]], set[str]]:
    lex: dict[str, list[str]] = {}
    words: set[str] = set()
    with open(os.path.join(RAW, "google-lexicon-km", "lexicon.tsv"), encoding="utf-8") as f:
        for line in f:
            if line.startswith("#") or not line.strip():
                continue
            w, _, ph = line.rstrip("\n").partition("\t")
            w = khmer.nfc(w.strip())
            if not w or not khmer.is_khmer_letter(w[0]) or not all(khmer.is_khmer_letter(c) for c in w):
                stats.add("google-lexicon-km", "skipped_not_khmer")
                continue
            if clean_line(w, "google-lexicon-km", stats) is None:
                continue
            words.add(w)
            if ph.strip():
                lex.setdefault(w, []).append(ph.strip())
            else:
                stats.add("google-lexicon-km", "no_phonemes")
    stats.add("google-lexicon-km", "words", len(words))
    return lex, words


def read_chhunneng(stats: Stats, held: set[str] = frozenset()) -> tuple[dict[str, list[str]],
                                                                         dict[str, list[str]], set[str]]:
    """formal: eng_khm_data.txt 'ខ្មែរ: khmer'; variants: 'ខ្មែរ=khmer,khmae'; words: khmer_words.txt.
    A file named in `held` (on hold in sources.json) is not opened: it counts as empty."""
    def src(name: str) -> str:
        return os.devnull if name in held else os.path.join(folder, name)
    folder = os.path.join(RAW, "chhunneng")
    formal: dict[str, list[str]] = {}
    variants: dict[str, list[str]] = {}
    words: set[str] = set()
    ok = re.compile(r"^[A-Za-z][A-Za-z' ]*$")
    with open(src("eng_khm_data.txt"), encoding="utf-8") as f:
        for line in f:
            k, sep, v = line.rstrip("\n").partition(":")
            k, v = khmer.nfc(k.strip()), v.strip()
            if not sep or not k or not v or not all(khmer.is_khmer_letter(c) for c in k) or not ok.match(v):
                stats.add("chhunneng", "formal_skipped")
                continue
            if clean_line(v, "chhunneng", stats) is None:
                continue
            formal.setdefault(k, [])
            if v.lower() not in formal[k]:
                formal[k].append(v.lower())
    for i in (1, 2, 3):
        with open(src(f"variants_{i}.txt"), encoding="utf-8") as f:
            for line in f:
                k, sep, v = line.rstrip("\n").partition("=")
                k = khmer.nfc(k.strip())
                forms = [x.strip().lower() for x in v.split(",") if ok.match(x.strip())]
                if sep and k and forms and all(khmer.is_khmer_letter(c) for c in k) and \
                        clean_line(line, "chhunneng", stats) is not None:
                    variants.setdefault(k, [])
                    variants[k] += [x for x in forms if x not in variants[k]]
    with open(src("khmer_words.txt"), encoding="utf-8") as f:
        for line in f:
            w = khmer.nfc(line.strip())
            if w and all(khmer.is_khmer_letter(c) for c in w) and clean_line(w, "chhunneng", stats) is not None:
                words.add(w)
    stats.add("chhunneng", "formal_words", len(formal))
    stats.add("chhunneng", "variant_words", len(variants))
    stats.add("chhunneng", "list_words", len(words))
    return formal, variants, words


def read_alt(stats: Stats) -> list[tuple[str, str]]:
    import fetch  # read_member: one named member, with a size limit (the zip's SHA-256 is checked before)
    out = []
    data = fetch.read_member(os.path.join(RAW, "alt-km", "ALT-Parallel-Corpus-20191206.zip"), "zip",
                             "ALT-Parallel-Corpus-20191206/data_khm.txt", 20_000_000).decode("utf-8")
    for line in data.split("\n"):
        line = line.rstrip("\r")
        sid, sep, text = line.partition("\t")
        if not sep or not text.strip():
            continue
        m = re.match(r"SNT\.(\d+)\.", sid)
        if not m:
            continue
        stats.add("alt-km", "sentences")
        if clean_line(text, "alt-km", stats) is None:
            continue
        out.append((f"alt:{m.group(1)}", text))
    return out


def read_tatoeba(stats: Stats) -> list[tuple[str, str]]:
    out = []
    with open(os.path.join(RAW, "tatoeba-khm", "khm_sentences.tsv"), encoding="utf-8") as f:
        for line in f:
            parts = line.rstrip("\n").split("\t")
            if len(parts) < 3 or parts[1] != "khm":
                continue
            stats.add("tatoeba-khm", "sentences")
            if clean_line(parts[2], "tatoeba-khm", stats) is None:
                continue
            out.append((f"tatoeba:{parts[0]}", parts[2]))
    return out


def read_geonames(stats: Stats) -> list[tuple[str, str, str]]:
    """(geonameid, khmer name, ascii name) for every Khmer-script alternate name."""
    out = []
    with open(os.path.join(RAW, "geonames-kh", "KH.txt"), encoding="utf-8") as f:
        for line in f:
            c = line.rstrip("\n").split("\t")
            if len(c) < 4:
                continue
            stats.add("geonames-kh", "places")
            for alt in c[3].split(","):
                alt = khmer.nfc(alt.strip())
                if alt and all(khmer.is_khmer_letter(ch) or ch == " " for ch in alt) and \
                        any(khmer.is_khmer_letter(ch) for ch in alt):
                    if clean_line(alt, "geonames-kh", stats) is None:
                        continue
                    out.append((c[0], alt, c[2]))
    stats.add("geonames-kh", "khmer_names", len(out))
    return out


def read_owner(path: str | None, stats: Stats) -> list[tuple[str, str, str]]:
    """Rows the owner marked for training: TSV with sing, expected, train (yes) and optional licence."""
    if not path:
        return []
    rows = []
    with open(path, encoding="utf-8") as f:
        header = f.readline().rstrip("\n").split("\t")
        for line in f:
            r = dict(zip(header, [x.strip() for x in line.rstrip("\n").split("\t")]))
            if r.get("train", "").lower() in ("yes", "y", "1", "true") and r.get("sing") and r.get("expected"):
                if clean_line(r["sing"] + " " + r["expected"], "owner", stats) is None:
                    continue
                rows.append((r["sing"], khmer.nfc(r["expected"]), r.get("licence") or "CC0 1.0 (owner)"))
    stats.add("owner", "marked_for_training", len(rows))
    return rows


# ---- pieces and spellings ------------------------------------------------------------------------------
class Speller:
    RESOURCE = {"ph": "google-lexicon-km", "formal": "chhunneng", "careful": "akkhara", "letters": "ours"}

    def __init__(self, rom: Romanizer, chat_ours: dict, chat_chh: dict, chat_akk: dict = None):
        self.rom = rom
        self.chat_src = {}
        for k, forms in chat_chh.items():
            for x in forms:
                self.chat_src.setdefault((k, x), "chhunneng")
        for k, forms in (chat_akk or {}).items():
            for x in forms:
                self.chat_src.setdefault((k, x), "akkhara")
        for k, forms in chat_ours.items():
            for x in forms:
                self.chat_src[(k, x)] = "ours"

    def word(self, w: str, rng: random.Random, style: str, used: set) -> str:
        """One spelling of one Khmer word; records the resource that made it (romanize.Romanizer.last): a chat
        form (ours first, then Chhunneng, then Akkhara), phonemes, a formal pair, Akkhara's table or letter rules."""
        core = w.rstrip(khmer.LEK_TOO)
        s = self.rom.spell(w, rng, style, split_p=SPLIT_WORD_P if style == "clean" else 0.0)
        kind, form = self.rom.last
        used.add(self.chat_src.get((core, form), "ours") if kind == "chat" else self.RESOURCE[kind])
        return s


def tokens_to_words(run: list[tuple[str, str]], seg: khmer.Segmenter) -> list[tuple[str, str]]:
    """Tokens of one run -> words: (kind, text); Khmer tokens split by the segmenter (unknown runs kept)."""
    out = []
    for kind, t in run:
        if kind == "sep":
            continue
        if kind == "khmer":
            lek = t.startswith(khmer.LEK_TOO)
            if lek and out and out[-1][0] == "khmer":  # ៗ belongs to the word before
                out[-1] = ("khmer", out[-1][1] + khmer.LEK_TOO)
                t = t[1:]
                if not t:
                    continue
            for piece, _known in seg.segment(t):
                if piece.startswith(khmer.LEK_TOO) and out and out[-1][0] == "khmer":
                    out[-1] = ("khmer", out[-1][1] + khmer.LEK_TOO)
                    piece = piece[1:]
                if piece:
                    out.append(("khmer", piece))
        else:
            out.append((kind, t))
    return out


def cut_pieces(words: list, rng: random.Random) -> list[list]:
    pieces, i = [], 0
    while i < len(words):
        n = rng.randint(PIECE_MIN, PIECE_MAX)
        piece = words[i:i + n]
        i += n
        if len(piece) < PIECE_MIN:
            if pieces and len(pieces[-1]) + len(piece) <= PIECE_MAX:
                pieces[-1] = pieces[-1] + piece
            continue
        pieces.append(piece)
    return pieces


def target_of(words: list[tuple[str, str]]) -> str:
    out = ""
    for _kind, t in words:
        out = join(out, t)
    return out


def spell_piece(words: list[tuple[str, str]], sp: Speller, rng: random.Random, style: str,
                used: set) -> str:
    parts = []
    for kind, t in words:
        if kind == "khmer":
            parts.append(sp.word(t, rng, style, used))
        elif kind == "kdigit":
            parts.append(t.translate(khmer.TO_ASCII_DIGITS))
        else:
            parts.append(t)
    if len(parts) <= 4 and style == "chat" and rng.random() < GLUE_ALL_P:
        s = "".join(p.replace(" ", "") for p in parts)
    else:
        s = parts[0]
        for p in parts[1:]:
            s += ("" if style == "chat" and rng.random() < GLUE_PAIR_P else " ") + p
    if s and rng.random() < CAPITAL_P:
        s = s[0].upper() + s[1:]
    return re.sub(r" +", " ", s).strip()


def make_rows(doc: str, words: list, n_spell: int, sp: Speller, rng: random.Random, meta: dict,
              extra: list[str] = ()) -> list[dict]:
    if any(k == "latin" for k, _ in words) and rng.random() < LOWER_LATIN_P:
        words = [(k, t.lower() if k == "latin" else t) for k, t in words]
    tgt = target_of(words)
    rows, seen = [], set()
    for i in range(n_spell):
        used: set = set()
        style = "clean" if i == 0 else ("chat" if rng.random() < CHAT_P else "clean")
        s = spell_piece(words, sp, rng, style, used)
        if s and s not in seen:
            seen.add(s)
            rows.append({**meta, "doc": doc, "sing": s, "khmer": tgt, "spell": sorted(used)})
    for s in extra:
        if s and s not in seen:
            seen.add(s)
            rows.append({**meta, "doc": doc, "sing": s, "khmer": tgt, "spell": [meta["source"]]})
    return rows


# ---- eval leak check -------------------------------------------------------------------------------------
class LeakCheck:
    """Rows of every eval set we score on: docs/eval/*.tsv, the owner's rows (OWNER_EVAL, when on this machine)
    and `extra` (the Akkhara eval sets: akkhara.Akkhara.eval_rows). An extra set with contains=False (Akkhara's
    synthetic test split: 2-12-word web-text chunks, some only one common word such as លទ្ធផល) is checked for
    equal, 20 letters in a row and equal input only, so a common word inside a sentence does not drop it."""

    def __init__(self, extra: list[tuple[str, str, list[tuple[str, str]], bool]] = ()):
        self.expected: set[str] = set()
        self.long_expected: list[str] = []
        self.ngrams: set[str] = set()
        self.sings: set[str] = set()
        self.files: dict[str, str] = {}
        self._prefix: dict[str, list[str]] | None = None
        tsvs = [os.path.join(EVAL_DIR, f) for f in sorted(os.listdir(EVAL_DIR)) if f.endswith(".tsv")]
        if os.path.exists(OWNER_EVAL):
            tsvs.append(OWNER_EVAL)
        else:
            print(f"[build] NOTE: {os.path.relpath(OWNER_EVAL, REPO)} not on this machine: the owner's eval rows are "
                  "not in the leak check", file=sys.stderr)
        for path in tsvs:
            self.files[os.path.relpath(path, REPO)] = sha256_file(path)
            with open(path, encoding="utf-8") as fh:
                header = fh.readline().rstrip("\n").lstrip("﻿").split("\t")
                for line in fh:
                    r = dict(zip(header, line.rstrip("\n").split("\t")))
                    self.add(r.get("sing", ""), r.get("expected", ""))
        for label, sha, rows, contains in extra:
            self.files[label] = sha
            for sing, expected in rows:
                self.add(sing, expected, contains)

    def add(self, sing: str, expected: str, contains: bool = True) -> None:
        self._prefix = None  # rebuilt on the next contains()
        e = re.sub(r"\s+", "", khmer.nfc(expected))
        if e:
            self.expected.add(e)
            if contains and len(e) >= LEAK_CONTAINS_MIN:
                self.long_expected.append(e)
            for i in range(len(e) - LEAK_NGRAM + 1):
                self.ngrams.add(e[i:i + LEAK_NGRAM])
        s = norm_sing(sing)
        if s:
            self.sings.add(s)

    def contains(self, t: str) -> bool:
        """Some long expected inside t (same as any(e in t), via the first LEAK_CONTAINS_MIN letters of each)."""
        if self._prefix is None:
            self._prefix = {}
            for e in sorted(set(self.long_expected)):
                self._prefix.setdefault(e[:LEAK_CONTAINS_MIN], []).append(e)
        for i in range(len(t) - LEAK_CONTAINS_MIN + 1):
            for e in self._prefix.get(t[i:i + LEAK_CONTAINS_MIN], ()):
                if t.startswith(e, i):
                    return True
        return False

    def why(self, row: dict) -> str | None:
        t = re.sub(r"\s+", "", row["khmer"])
        if t in self.expected:
            return "equal"
        if self.contains(t):
            return "contains"
        if any(t[i:i + LEAK_NGRAM] in self.ngrams for i in range(len(t) - LEAK_NGRAM + 1)):
            return f"ngram{LEAK_NGRAM}"
        if norm_sing(row["sing"]) in self.sings:
            return "sing_equal"
        return None


def norm_sing(s: str) -> str:
    return " ".join(s.lower().split())


# ---- main ------------------------------------------------------------------------------------------------
def build(args) -> dict:
    with open(SOURCES, encoding="utf-8") as f:
        sources = {s["id"]: s for s in json.load(f)["sources"]}
    use = {k for k, s in sources.items() if s.get("use", True)}
    if args.drop:
        use -= set(args.drop)
    stats = Stats()
    for sid in sorted(use):  # every raw file still matches its pin
        for fi in sources[sid]["files"]:
            if not fi.get("use", True):  # on hold (sources.json "hold"): not read
                continue
            p = os.path.join(RAW, sid, fi["name"])
            if not os.path.exists(p) or sha256_file(p) != fi["sha256"]:
                raise SystemExit(f"build.py: {p} missing or not as pinned: run fetch.py")

    lex, lex_words = read_lexicon(stats) if "google-lexicon-km" in use else ({}, set())
    held = {(k, fi["name"]) for k, s in sources.items() for fi in s["files"] if not fi.get("use", True)}
    formal, variants, chh_words = (read_chhunneng(stats, {n for k, n in held if k == "chhunneng"})
                                   if "chhunneng" in use else ({}, {}, set()))
    chat_ours = load_chat_forms(CHAT_FORMS)
    akk = None if args.no_akkhara else akkhara.Akkhara(args.akkhara_dir)  # SHA-256 of every file it reads
    careful, chat_akk = akk.spellings(stats) if akk else ({}, {})
    chat = {k: list(v) for k, v in variants.items()}
    for forms in (chat_akk, chat_ours):
        for k, v in forms.items():
            chat.setdefault(k, [])
            chat[k] += [x for x in v if x not in chat[k]]
    rom = Romanizer(lex, formal, chat, careful)
    sp = Speller(rom, chat_ours, variants, chat_akk)
    seg = khmer.Segmenter(lex_words | chh_words | set(formal) | set(chat) | set(careful))
    lic = {k: s["licence"] for k, s in sources.items()}
    lic["akkhara"] = akkhara.LICENCE

    rows: list[dict] = []
    # sentences
    sent_docs = []
    if "alt-km" in use:
        sent_docs += [("alt-km", d, t) for d, t in read_alt(stats)]
    if "tatoeba-khm" in use:
        sent_docs += [("tatoeba-khm", d, t) for d, t in read_tatoeba(stats)]
    by_doc: dict[str, list] = {}
    for src, d, t in sent_docs:
        by_doc.setdefault(d, []).append((src, t))
    unknown = known = 0
    for d in sorted(by_doc):
        rng = doc_rng(args.seed, d)
        for src, text in by_doc[d]:
            for run in khmer.runs(text):
                words = tokens_to_words(run, seg)
                for kind, t in words:
                    if kind == "khmer":
                        if t.rstrip(khmer.LEK_TOO) in seg.words:
                            known += 1
                        else:
                            unknown += 1
                for piece in cut_pieces(words, rng):
                    if not any(k == "khmer" for k, _ in piece):
                        continue
                    n = rng.choice((2, 3, 4))
                    rows += make_rows(d, piece, n, sp, rng, {"source": src, "licence": lic[src],
                                                             "kind": "sentence"})
    stats.add("segmentation", "khmer_words_known", known)
    stats.add("segmentation", "khmer_words_unknown", unknown)
    # words: lexicon, Chhunneng pairs (their own spelling is one of the rows), Akkhara's spelled words
    word_src: dict[str, str] = {}
    for w in sorted(lex):
        word_src.setdefault(w, "google-lexicon-km")
    for w in sorted(formal):
        word_src.setdefault(w, "chhunneng")
    for w in sorted(careful):  # Akkhara words with rule-based spellings that no other source has
        word_src.setdefault(w, "akkhara")
    for w in sorted(word_src):
        d = f"word:{w}"
        rng = doc_rng(args.seed, d)
        src = word_src[w]
        extra = [formal[w][0]] if w in formal else []
        rows += make_rows(d, [("khmer", w)], 2, sp, rng, {"source": src, "licence": lic[src], "kind": "word"},
                          extra=extra if src == "chhunneng" else [])
        if src != "chhunneng" and w in formal:  # the Chhunneng spelling of a lexicon word: its own row
            rows.append({"source": "chhunneng", "licence": lic["chhunneng"], "kind": "word", "doc": d,
                         "sing": formal[w][0], "khmer": w, "spell": ["chhunneng"]})
    # names: GeoNames Khmer names
    if "geonames-kh" in use:
        seen_names = set()
        for gid, name, ascii_name in read_geonames(stats):
            if name in seen_names:
                continue
            seen_names.add(name)
            d = f"name:{name}"
            rng = doc_rng(args.seed, d)
            words = []
            for part in name.split():
                words += tokens_to_words([("khmer", part)], seg)
            latin = ascii_name.lower().split() if not scan.hits(ascii_name) else []
            extra = [" ".join(latin)] if latin and len(latin) == len(words) and \
                all(re.fullmatch(r"[a-z']+", x) for x in latin) else []
            rows += make_rows(d, words, 2, sp, rng, {"source": "geonames-kh", "licence": lic["geonames-kh"],
                                                     "kind": "name", "geonameid": gid}, extra=extra)
    for sing, exp, licence in read_owner(args.owner_pairs, stats):
        rows.append({"source": "owner", "licence": licence, "kind": "owner", "doc": f"owner:{exp}",
                     "sing": sing, "khmer": exp, "spell": ["owner"]})
    # pairs: the Akkhara author's own pairs that pass akkhara.py's filters (one document per Khmer target)
    if akk:
        allowed = {(k, s) for k, forms in chat.items() for s in forms} | \
                  {(k, s) for k, forms in careful.items() for s, _ in forms}
        for p in akk.pairs(stats, allowed):
            # one Khmer word that also has word rows: the same document, so it never lands in two splits
            doc = f"word:{p['khmer']}" if p["khmer"] in word_src else f"akk:{p['khmer']}"
            rows.append({"source": "akkhara", "licence": akkhara.LICENCE, "kind": "pair", "doc": doc,
                         "sing": p["sing"], "khmer": p["khmer"], "spell": ["akkhara"], "akk_part": p["part"]})

    # length, leak, dedupe, split
    leak = LeakCheck(akk.eval_rows() if akk else ())
    out = {name: [] for name, _ in SPLITS}
    seen = set()
    for r in rows:
        r["sing"] = unicodedata.normalize("NFC", r["sing"])
        if not r["sing"] or not r["khmer"] or len(r["sing"]) > MAX_CHARS or len(r["khmer"]) > MAX_CHARS:
            stats.add(r["source"], "dropped_length")
            continue
        why = leak.why(r)
        if why:
            stats.add("eval_leak", f"dropped_{why}")
            stats.add(r["source"], "dropped_eval_leak")
            continue
        key = (r["sing"], r["khmer"])
        if key in seen:
            stats.add(r["source"], "dropped_duplicate")
            continue
        seen.add(key)
        out[split_of(r["doc"])].append(r)
    for name in out:
        out[name].sort(key=lambda r: (r["doc"], r["khmer"], r["sing"]))

    os.makedirs(args.out, exist_ok=True)
    files = {}
    for name, rs in out.items():
        path = os.path.join(args.out, f"{name}.jsonl")
        with open(path, "w", encoding="utf-8", newline="\n") as f:
            for r in rs:
                f.write(json.dumps(r, ensure_ascii=False, sort_keys=True) + "\n")
        files[f"{name}.jsonl"] = {"sha256": sha256_file(path), "rows": len(rs),
                                  "by_source": count_by(rs, "source"), "by_kind": count_by(rs, "kind")}
    vocab = build_vocab(out["train"])
    tok_path = os.path.join(args.out, "tokenizer.json")
    write_tokenizer(vocab, tok_path)
    files["tokenizer.json"] = {"sha256": sha256_file(tok_path), "vocab": len(vocab)}

    manifest = {
        "format": 1,
        "what": "v2 training pairs, Sing Khmer -> Khmer (docs/OWN_MODEL.md option b). Built by "
                "tools/model/run_data.sh; the data itself is never committed (models/data/v2/, git-ignored).",
        "seed": args.seed,
        "settings": {"piece_words": [PIECE_MIN, PIECE_MAX], "spellings_per_piece": [2, 4], "chat_p": CHAT_P,
                     "glue_all_p": GLUE_ALL_P, "glue_pair_p": GLUE_PAIR_P, "split_word_p": SPLIT_WORD_P,
                     "capital_p": CAPITAL_P, "max_chars": MAX_CHARS, "split_per_mille": dict(SPLITS),
                     "leak": {"contains_min": LEAK_CONTAINS_MIN, "ngram": LEAK_NGRAM,
                              "no_contains": sorted(k for k, v in akkhara.CONTAINS_CHECK.items() if not v)}},
        "sources": [{"id": k, "name": s["name"], "home": s["home"], "version": s["version"],
                     "licence": s["licence"], "credit": s["credit"], "used": k in use,
                     "files": [{"name": fi["name"], "url": fi["url"], "sha256": fi["sha256"],
                                "used": k in use and fi.get("use", True), **({"hold": fi["hold"]} if "hold" in fi else {})}
                               for fi in s["files"]]}
                    for k, s in sources.items()],
        "ours": {"chat_forms.tsv": {"sha256": sha256_file(CHAT_FORMS), "words": len(chat_ours),
                                    "licence": "Apache-2.0 (written for this repo)"}},
        "akkhara": {"used": True, **akk.manifest()} if akk else {"used": False},
        "owner_pairs": {"file": os.path.relpath(args.owner_pairs, REPO) if args.owner_pairs else None,
                        "rows": stats.d.get("owner", {}).get("marked_for_training", 0)},
        "eval_files": leak.files,
        "code_sha256": {f: sha256_file(os.path.join(HERE, f)) for f in CODE_FILES},
        "stats": {k: dict(sorted(v.items())) for k, v in sorted(stats.d.items())},
        "outputs": files,
    }
    text = json.dumps(manifest, ensure_ascii=False, indent=1, sort_keys=True) + "\n"
    with open(os.path.join(args.out, "MANIFEST.json"), "w", encoding="utf-8") as f:
        f.write(text)
    if not args.no_commit_manifest:
        with open(COMMITTED_MANIFEST, "w", encoding="utf-8") as f:
            f.write(text)
    return manifest


def count_by(rows: list[dict], key: str) -> dict:
    out: dict[str, int] = {}
    for r in rows:
        out[r[key]] = out.get(r[key], 0) + 1
    return dict(sorted(out.items()))


def build_vocab(train: list[dict]) -> list[str]:
    counts: dict[str, int] = {}
    for r in train:
        for c in r["sing"] + r["khmer"]:
            counts[c] = counts.get(c, 0) + 1
    # letters, digits, space, and the punctuation people type (Khmer khan and signs U+17D4-U+17DA; ASCII marks)
    must = set("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 '") | \
        {chr(c) for c in range(0x17D4, 0x17DB)} | set(".,!?\"-:;()/%")
    chars = sorted({c for c, n in counts.items() if n >= 2} | must)
    return ["<pad>", "</s>", "<unk>", *chars]


def write_tokenizer(vocab: list[str], path: str) -> None:
    """Character-level tokenizer in the tokenizers JSON layout the engine reads (model.vocab: char -> id;
    one id per code point via a Split on '.'); built from our own data."""
    special = [{"id": i, "content": t, "single_word": False, "lstrip": False, "rstrip": False,
                "normalized": False, "special": True} for i, t in enumerate(vocab[:3])]
    doc = {
        "version": "1.0", "truncation": {"direction": "Right", "max_length": 160, "strategy": "LongestFirst",
                                         "stride": 0},
        "padding": {"strategy": "BatchLongest", "direction": "Right", "pad_to_multiple_of": None, "pad_id": 0,
                    "pad_type_id": 0, "pad_token": "<pad>"},
        "added_tokens": special, "normalizer": None,
        "pre_tokenizer": {"type": "Split", "pattern": {"Regex": "."}, "behavior": "Isolated", "invert": False},
        "post_processor": {"type": "TemplateProcessing",
                           "single": [{"Sequence": {"id": "A", "type_id": 0}},
                                      {"SpecialToken": {"id": "</s>", "type_id": 0}}],
                           "pair": [{"Sequence": {"id": "A", "type_id": 0}}, {"Sequence": {"id": "B", "type_id": 1}}],
                           "special_tokens": {"</s>": {"id": "</s>", "ids": [1], "tokens": ["</s>"]}}},
        "decoder": {"type": "Fuse"},
        "model": {"type": "WordLevel", "vocab": {t: i for i, t in enumerate(vocab)}, "unk_token": "<unk>"},
    }
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        json.dump(doc, f, ensure_ascii=False, indent=1)
        f.write("\n")


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--seed", type=int, default=20261203)
    p.add_argument("--out", default=os.path.join(REPO, "models", "data", "v2"))
    p.add_argument("--drop", nargs="*", default=[], help="leave these source ids out (to see their effect)")
    p.add_argument("--owner-pairs", default=None, help="TSV of owner rows; only rows with train=yes are used")
    p.add_argument("--no-commit-manifest", action="store_true", help="do not write tools/model/data/MANIFEST.json")
    p.add_argument("--no-akkhara", action="store_true",
                   help="leave Akkhara-Sing-Khmer out (CC BY-SA 4.0; gated download on the owner's Mac)")
    p.add_argument("--akkhara-dir", default=None,
                   help="the dataset's main@<commit> folder (default: tools/model/data/akkhara-sing-khmer.json)")
    args = p.parse_args(argv)
    m = build(args)
    o = m["outputs"]
    print(f"[build] train {o['train.jsonl']['rows']}, val {o['val.jsonl']['rows']}, test {o['test.jsonl']['rows']} "
          f"rows; vocab {o['tokenizer.json']['vocab']}; eval leak dropped "
          f"{sum(m['stats'].get('eval_leak', {}).values())}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
