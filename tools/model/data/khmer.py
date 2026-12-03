"""Khmer text helpers for the v2 data build: character classes, clusters, cleaning and word segmentation.

Written for this repo (Apache-2.0) from the Unicode Khmer block (U+1780-U+17FF); standard library only.
"""
import re
import unicodedata

ZWSP = "​"
COENG = "្"           # subscript marker
BANTOC = "់"          # ់ shortens the vowel
TOANDAKHIAT = "៍"     # ៍ the letter before it is silent
ROBAT = "៌"           # ៌
MUUSIKATOAN = "៉"     # ៉ to 1st series
TRIISAP = "៊"         # ៊ to 2nd series
NIKAHIT = "ំ"         # ំ
REAHMUK = "ះ"         # ះ
YUUKALEAPINTU = "ៈ"   # ៈ
LEK_TOO = "ៗ"         # ៗ repeat the word before
KHAN = "។"            # ។
BARIYOOSAN = "៕"      # ៕
KHMER_DIGITS = "០១២៣៤៥៦៧៨៩"
TO_ASCII_DIGITS = str.maketrans(KHMER_DIGITS, "0123456789")
TO_KHMER_DIGITS = str.maketrans("0123456789", KHMER_DIGITS)

CONSONANTS = {chr(c) for c in range(0x1780, 0x17A3)}
INDEP_VOWELS = {chr(c) for c in range(0x17A3, 0x17B4)}
DEP_VOWELS = {chr(c) for c in range(0x17B6, 0x17C6)}
SIGNS = {chr(c) for c in range(0x17C6, 0x17D4)} | {"៝"}


def is_khmer_letter(ch: str) -> bool:
    o = ord(ch)
    return 0x1780 <= o <= 0x17D3 or o == 0x17DD or ch == LEK_TOO


def is_khmer_digit(ch: str) -> bool:
    return ch in KHMER_DIGITS


def clusters(word: str) -> list[str]:
    """Orthographic clusters: a base letter with its subscripts (coeng + consonant), vowel signs and marks.
    A word is only ever split between clusters."""
    out: list[str] = []
    i = 0
    while i < len(word):
        j = i + 1
        while j < len(word):
            c = word[j]
            if c == COENG and j + 1 < len(word):
                j += 2
            elif c in DEP_VOWELS or c in SIGNS:
                j += 1
            else:
                break
        out.append(word[i:j])
        i = j
    return out


def nfc(s: str) -> str:
    return unicodedata.normalize("NFC", s)


# ---- cleaning: a raw line -> runs of tokens, cut at punctuation ------------------------------------------
TOKEN = re.compile(r"[ក-៓៝ៗ]+|[០-៩]+|[0-9]+|[A-Za-z]+")


def runs(text: str) -> list[list[tuple[str, str]]]:
    """Split a line into runs at any punctuation (។ ៕ , . " ( ) : ; ? ! - ...); a run is a list of
    (kind, text) tokens, kind in khmer / kdigit / digit / latin, in order. ZWSP and spaces only separate
    tokens. Anything else (symbols, other scripts) ends the run, so no piece ever spans it."""
    text = nfc(text)
    out: list[list[tuple[str, str]]] = []
    cur: list[tuple[str, str]] = []
    i = 0
    while i < len(text):
        m = TOKEN.match(text, i)
        if m:
            t = m.group(0)
            kind = ("khmer" if is_khmer_letter(t[0]) else "kdigit" if is_khmer_digit(t[0])
                    else "digit" if t[0].isdigit() else "latin")
            # "ប៉ូលC" -> Khmer and Latin glued: still two tokens; mark the boundary as glued
            cur.append((kind, t))
            i = m.end()
            continue
        ch = text[i]
        if ch in (" ", ZWSP, " ", "\t"):
            cur.append(("sep", ch))
        else:
            if any(k != "sep" for k, _ in cur):
                out.append(cur)
            cur = []
        i += 1
    if any(k != "sep" for k, _ in cur):
        out.append(cur)
    return out


# ---- word segmentation: fewest dictionary words, unknown clusters cost more ------------------------------
class Segmenter:
    """Dictionary segmentation of a Khmer token (no spaces) into words, over whole clusters.
    Cost: 1 per dictionary word, UNKNOWN per cluster not covered by a dictionary word; ties: fewer unknown
    clusters, then the longest first word. Deterministic."""
    UNKNOWN = 3

    def __init__(self, words):
        self.words = set(w for w in words if w)
        self.max_clusters = 1
        for w in self.words:
            self.max_clusters = max(self.max_clusters, len(clusters(w)))
        self.max_clusters = min(self.max_clusters, 12)

    def segment(self, token: str) -> list[tuple[str, bool]]:
        """[(piece, known)], known = in the dictionary. Unknown neighbours are merged into one piece."""
        cs = clusters(token)
        n = len(cs)
        INF = (1 << 30, 0)
        best: list[tuple[int, int]] = [INF] * (n + 1)   # (cost, unknown clusters) from i to the end
        step: list[tuple[int, bool]] = [(0, False)] * (n + 1)
        best[n] = (0, 0)
        for i in range(n - 1, -1, -1):
            cand = (best[i + 1][0] + self.UNKNOWN, best[i + 1][1] + 1)
            choice = (i + 1, False)
            s = ""
            for j in range(i + 1, min(n, i + self.max_clusters) + 1):
                s += cs[j - 1]
                if s in self.words:
                    c = (best[j][0] + 1, best[j][1])
                    if c < cand or (c == cand and j > choice[0]):
                        cand, choice = c, (j, True)
            best[i], step[i] = cand, choice
        out: list[tuple[str, bool]] = []
        i = 0
        while i < n:
            j, known = step[i]
            piece = "".join(cs[i:j])
            if not known and out and not out[-1][1]:
                out[-1] = (out[-1][0] + piece, False)
            else:
                out.append((piece, known))
            i = j
        return out
