"""Our romanizer: Khmer word -> Sing Khmer spellings (Latin letters, the way people type Khmer in chat).

Written for this repo (Apache-2.0). Standard library only. Never uses the output of any model.

How a word is spelled (Romanizer.spell):
  1. phonemes: the word's pronunciation from the Google Khmer lexicon (CC BY 4.0), e.g. ផ្សារ = "p s aa".
     The consonant phonemes are aligned with the word's consonant letters (align()), so a consonant is spelled
     from its LETTER the way people do (ផ -> ph / p, ថ -> th, final ស -> s), and the vowels from the phonemes
     (the sound, which depends on the consonant series), e.g. ផ្សារ -> phsar / psar, ទៅ -> tov / tow / tou.
     A silent final រ may come back as "r" (psar, kar), as people write it.
  2. no lexicon entry: graphemes(), letter by letter with the series rules (a fallback, less good).
  3. chat: short forms people use (CHAT_FORMS in chat_forms.tsv, written for this repo, plus the MIT
     Chhunneng variants), dropped vowels (knhom -> knhm / knh), and the noise in noise().
Every choice is drawn from a seeded random.Random passed in by the caller; weights are in the tables below.
"""
import os
import random
import unicodedata

from khmer import (BANTOC, COENG, CONSONANTS, INDEP_VOWELS, LEK_TOO, MUUSIKATOAN, NIKAHIT, REAHMUK, ROBAT,
                   TOANDAKHIAT, TRIISAP, YUUKALEAPINTU, clusters)

HERE = os.path.dirname(os.path.abspath(__file__))

# ---- letters ---------------------------------------------------------------------------------------------
# letter: (series 1|2, phoneme classes it can stand for, onset spellings, coda spellings); spellings = [(s, w)]
L = {
    "ក": (1, {"k", "g"}, [("k", 9), ("g", 1)], [("k", 9), ("g", 1)]),
    "ខ": (1, {"kh", "k"}, [("kh", 6), ("k", 3)], [("k", 8), ("kh", 1)]),
    "គ": (2, {"k", "g"}, [("k", 9), ("g", 1)], [("k", 9)]),
    "ឃ": (2, {"kh", "k"}, [("kh", 5), ("k", 3)], [("k", 9)]),
    "ង": (2, {"ŋ"}, [("ng", 9)], [("ng", 9)]),
    "ច": (1, {"c", "ch"}, [("ch", 6), ("j", 3), ("c", 1)], [("ch", 8), ("t", 1)]),
    "ឆ": (1, {"ch", "c"}, [("ch", 6), ("chh", 3)], [("ch", 9)]),
    "ជ": (2, {"c", "ch"}, [("ch", 5), ("j", 5)], [("ch", 9)]),
    "ឈ": (2, {"ch", "c"}, [("ch", 6), ("chh", 3), ("j", 1)], [("ch", 9)]),
    "ញ": (2, {"ɲ"}, [("nh", 7), ("ny", 2)], [("nh", 7), ("n", 2)]),
    "ដ": (1, {"ɗ", "t"}, [("d", 9)], [("t", 6), ("d", 3)]),
    "ឋ": (1, {"th", "t"}, [("th", 7), ("t", 2)], [("t", 9)]),
    "ឌ": (2, {"ɗ", "t"}, [("d", 9)], [("t", 6), ("d", 3)]),
    "ឍ": (2, {"th", "t"}, [("th", 7), ("t", 2)], [("t", 9)]),
    "ណ": (1, {"n"}, [("n", 9)], [("n", 9)]),
    "ត": (1, {"t", "ɗ"}, [("t", 9)], [("t", 9)]),
    "ថ": (1, {"th", "t"}, [("th", 6), ("t", 3)], [("t", 8), ("th", 1)]),
    "ទ": (2, {"t", "ɗ"}, [("t", 9)], [("t", 9)]),
    "ធ": (2, {"th", "t"}, [("th", 6), ("t", 3)], [("t", 8), ("th", 1)]),
    "ន": (2, {"n"}, [("n", 9)], [("n", 9)]),
    "ប": (1, {"ɓ", "p"}, [("b", 9), ("p", 1)], [("b", 5), ("p", 4)]),
    "ផ": (1, {"ph", "p"}, [("ph", 5), ("p", 5)], [("p", 9)]),
    "ព": (2, {"p", "ɓ"}, [("p", 9), ("b", 1)], [("p", 7), ("b", 2)]),
    "ភ": (2, {"ph", "p"}, [("ph", 5), ("p", 4)], [("p", 9)]),
    "ម": (2, {"m"}, [("m", 9)], [("m", 9)]),
    "យ": (2, {"j"}, [("y", 9)], [("y", 7), ("i", 2)]),
    "រ": (2, {"r"}, [("r", 9)], [("r", 9)]),
    "ល": (2, {"l"}, [("l", 9)], [("l", 9)]),
    "វ": (2, {"w", "f"}, [("v", 7), ("w", 3)], [("v", 6), ("w", 2), ("o", 1)]),
    "ឝ": (1, {"s"}, [("s", 9)], [("s", 9)]),
    "ឞ": (1, {"s"}, [("s", 9)], [("s", 9)]),
    "ស": (1, {"s", "h"}, [("s", 9)], [("s", 7), ("h", 2)]),
    "ហ": (1, {"h", "f", "g", "z"}, [("h", 9)], [("h", 9)]),
    "ឡ": (1, {"l"}, [("l", 9)], [("l", 9)]),
    "អ": (1, {"ʔ"}, [("", 9)], [("", 9)]),
}
# independent vowels: spellings (they stand for ʔ + a vowel in the phonemes)
INDEP = {
    "ឣ": [("a", 9)], "ឤ": [("a", 9)], "ឥ": [("e", 6), ("i", 3)], "ឦ": [("ei", 6), ("i", 3)],
    "ឧ": [("o", 6), ("u", 4)], "ឨ": [("ou", 9)], "ឩ": [("ou", 6), ("u", 3)], "ឪ": [("ov", 6), ("ou", 4)],
    "ឫ": [("rue", 5), ("reu", 4)], "ឬ": [("rue", 5), ("reu", 4)], "ឭ": [("lue", 5), ("leu", 4)],
    "ឮ": [("lue", 5), ("leu", 4)], "ឯ": [("ae", 6), ("e", 3)], "ឰ": [("ai", 9)], "ឱ": [("ao", 6), ("o", 3)],
    "ឲ": [("ao", 6), ("aoy", 3)], "ឳ": [("av", 6), ("ov", 3)],
}

# ---- phonemes (Google lexicon inventory) -------------------------------------------------------------------
VOWELS = {
    "a": [("a", 7), ("o", 1)], "aa": [("a", 9), ("aa", 1)],
    "ɑ": [("o", 6), ("a", 2)], "ɑɑ": [("o", 5), ("or", 2), ("a", 1)],
    "ɔ": [("o", 6), ("or", 1)], "ɔɔ": [("o", 5), ("or", 2), ("oa", 1)],
    "i": [("i", 5), ("e", 4)], "ii": [("i", 4), ("ei", 3), ("ey", 2), ("y", 1)],
    "e": [("e", 7), ("ae", 1)], "ee": [("e", 7), ("ay", 1), ("ei", 1)],
    "ɛ": [("ae", 5), ("e", 3)], "ɛɛ": [("ae", 5), ("e", 3)], "ae": [("ae", 6), ("e", 2), ("ai", 1)],
    "ə": [("e", 6), ("eu", 1), ("er", 1)], "əə": [("eu", 4), ("er", 4), ("ae", 1)],
    "aə": [("ae", 4), ("eu", 3), ("er", 2)],
    "ɨ": [("e", 4), ("eu", 3), ("oe", 1), ("u", 1)], "ɨɨ": [("eu", 5), ("ue", 2), ("er", 1)],
    "ɨə": [("oea", 4), ("eua", 2), ("eu", 1)],
    "u": [("o", 5), ("u", 5)], "uu": [("u", 5), ("ou", 4), ("oo", 1)],
    "o": [("o", 7), ("u", 3)], "oo": [("o", 5), ("ou", 4), ("oh", 1)],
    "ie": [("ea", 6), ("ie", 2), ("ia", 1)], "iə": [("ie", 5), ("ea", 3), ("er", 1)],
    "ea": [("ea", 7), ("ia", 1)], "oa": [("oa", 5), ("ua", 2), ("o", 1)],
    "uə": [("uo", 5), ("ua", 3), ("uor", 1)], "ao": [("ao", 6), ("au", 2), ("o", 1)],
    "ɛə": [("ae", 4), ("ea", 3)],
}
# a vowel and the coda phoneme after it, spelled together (overrides both)
VOWEL_CODA = {
    ("ɨ", "w"): [("ov", 6), ("ow", 2), ("ou", 3), ("eu", 1)], ("ə", "w"): [("ov", 5), ("ou", 4)],
    ("a", "w"): [("av", 4), ("ao", 3), ("au", 3)], ("aa", "w"): [("av", 6), ("aw", 2), ("ao", 1)],
    ("a", "j"): [("ai", 6), ("ay", 3)], ("aa", "j"): [("ay", 7), ("ai", 3)], ("ɑ", "j"): [("oy", 6), ("ai", 2)],
    ("o", "m"): [("om", 6), ("um", 4)], ("a", "m"): [("am", 7), ("om", 1), ("um", 1)],
    ("u", "m"): [("um", 5), ("om", 5)], ("ɔ", "m"): [("om", 6), ("am", 2)],
}
CONS_PHONEMES = {
    "k": [("k", 9)], "kh": [("kh", 9)], "c": [("ch", 6), ("j", 3)], "ch": [("ch", 9)], "ɗ": [("d", 9)],
    "t": [("t", 9)], "th": [("th", 9)], "n": [("n", 9)], "ɲ": [("nh", 9)], "ŋ": [("ng", 9)], "p": [("p", 9)],
    "ɓ": [("b", 9)], "ph": [("ph", 9)], "m": [("m", 9)], "j": [("y", 9)], "r": [("r", 9)], "l": [("l", 9)],
    "w": [("v", 7), ("w", 3)], "s": [("s", 9)], "h": [("h", 9)], "ʔ": [("", 9)], "f": [("f", 9)],
    "g": [("g", 9)], "z": [("z", 9)],
}
CODA_PHONEMES = {  # coda consonants that come from a vowel sign, not a letter (ៅ ៃ ំ ះ ...)
    "w": [("v", 6), ("w", 2), ("u", 1)], "j": [("y", 6), ("i", 3)], "m": [("m", 9)],
    "h": [("h", 7), ("s", 1), ("", 2)], "ʔ": [("", 9)], "k": [("k", 9)], "ŋ": [("ng", 9)], "n": [("n", 9)],
    "p": [("p", 6), ("b", 3)], "t": [("t", 9)], "c": [("ch", 9)], "ɲ": [("nh", 9)], "l": [("l", 9)],
    "r": [("r", 9)], "s": [("s", 9)], "f": [("f", 9)],
}
VOWEL_SET = set(VOWELS)


def pick(rng: random.Random, options: list[tuple[str, int]]) -> str:
    total = sum(w for _, w in options)
    x = rng.random() * total
    for s, w in options:
        x -= w
        if x < 0:
            return s
    return options[-1][0]


def best(options: list[tuple[str, int]]) -> str:
    return max(options, key=lambda o: o[1])[0]


def parse_phonemes(ph: str) -> list[dict]:
    """'s a p . ɓ aa j' -> [{'onset': ['s'], 'vowel': 'a', 'coda': ['p']}, ...]"""
    out = []
    for syl in ph.split("."):
        ps = syl.split()
        if not ps:
            continue
        vi = next((i for i, p in enumerate(ps) if p in VOWEL_SET), None)
        if vi is None:
            out.append({"onset": ps, "vowel": "", "coda": []})
        else:
            out.append({"onset": ps[:vi], "vowel": ps[vi], "coda": ps[vi + 1:]})
    return out


def letters(word: str) -> list[dict]:
    """The word's consonant letters (base and subscript) and independent vowels, in order.
    silent: the letter carries ៍ (or is the coeng consonant right before it)."""
    out = []
    for cl in clusters(word):
        silent = TOANDAKHIAT in cl
        for i, ch in enumerate(cl):
            if ch in CONSONANTS:
                out.append({"ch": ch, "silent": silent, "sub": i > 0 and cl[i - 1] == COENG,
                            "robat": ROBAT in cl and i == 0})
            elif ch in INDEP_VOWELS:
                out.append({"ch": ch, "silent": False, "sub": False, "indep": True})
    return out


def align(cons: list[str], lets: list[dict]) -> list[int | None]:
    """For each consonant phoneme, the index of the letter it is spelled from (or None). Edit-distance DP:
    a phoneme on a letter that can stand for it costs 0, on another letter 2; a phoneme with no letter
    (ʔ inserted, a coda from a vowel sign) 0.5 for ʔ / h / w / j / m else 1.5; a letter with no phoneme
    (silent) 1. Deterministic tie-break: match before skip."""
    n, m = len(cons), len(lets)
    INF = float("inf")
    d = [[INF] * (m + 1) for _ in range(n + 1)]
    back = [[None] * (m + 1) for _ in range(n + 1)]
    d[0][0] = 0.0
    for i in range(n + 1):
        for j in range(m + 1):
            if d[i][j] == INF:
                continue
            if i < n and j < m:
                let = lets[j]
                if let.get("indep"):
                    c = 0.0 if cons[i] == "ʔ" else 2.0
                else:
                    c = 0.0 if cons[i] in L[let["ch"]][1] else 2.0
                if d[i][j] + c < d[i + 1][j + 1]:
                    d[i + 1][j + 1], back[i + 1][j + 1] = d[i][j] + c, ("m", i, j)
            if i < n:
                c = 0.5 if cons[i] in ("ʔ", "h", "w", "j", "m") else 1.5
                if d[i][j] + c < d[i + 1][j]:
                    d[i + 1][j], back[i + 1][j] = d[i][j] + c, ("p", i, j)
            if j < m:
                if d[i][j] + 1.0 < d[i][j + 1]:
                    d[i][j + 1], back[i][j + 1] = d[i][j] + 1.0, ("l", i, j)
    out: list[int | None] = [None] * n
    i, j = n, m
    while (i, j) != (0, 0):
        kind, pi, pj = back[i][j]
        if kind == "m":
            out[pi] = pj
        i, j = pi, pj
    return out


class Romanizer:
    def __init__(self, lexicon: dict[str, list[str]], formal: dict[str, list[str]] | None = None,
                 chat: dict[str, list[str]] | None = None, careful: dict[str, list[tuple[str, float]]] | None = None):
        self.lexicon = lexicon            # Khmer word -> phoneme strings (Google lexicon)
        self.formal = formal or {}        # Khmer word -> romanizations (Chhunneng, MIT)
        self.chat = chat or {}            # Khmer word -> chat forms (ours + Chhunneng variants + Akkhara)
        self.careful = careful or {}      # Khmer word -> [(spelling, weight)] (Akkhara rule-based, CC BY-SA)
        self.last: tuple[str, str] = ("", "")  # what made the last spelling: (chat, form) / ph / formal / careful / letters
        self._plan_cache: dict[str, list] = {}

    # -- phoneme path --------------------------------------------------------------------------------
    def plan(self, word: str, ph: str) -> list[list[tuple[str, list]]]:
        """Per syllable: [(role, options)], role in onset / vowel / coda / tail. Cached per (word, ph)."""
        key = word + "\t" + ph
        if key in self._plan_cache:
            return self._plan_cache[key]
        syls = parse_phonemes(ph)
        cons, where = [], []
        for si, s in enumerate(syls):
            for k, p in enumerate(s["onset"]):
                cons.append(p)
                where.append((si, "onset", k))
            for k, p in enumerate(s["coda"]):
                cons.append(p)
                where.append((si, "coda", k))
        lets = letters(word)
        al = align(cons, lets)
        used = {j for j in al if j is not None}
        plan: list[list[tuple[str, list]]] = [[] for _ in syls]
        aligned = {where[i]: al[i] for i in range(len(cons))}
        for si, s in enumerate(syls):
            parts: list[tuple[str, list]] = []
            indep = False  # an independent vowel letter (ឪ = ʔ ə w) spells its vowel and its own coda
            for k, p in enumerate(s["onset"]):
                j = aligned[(si, "onset", k)]
                if j is not None and lets[j].get("indep"):
                    parts.append(("vowel", INDEP[lets[j]["ch"]]))
                    indep = True
                    continue
                opts = L[lets[j]["ch"]][2] if j is not None else CONS_PHONEMES.get(p, [(p, 1)])
                if p == "ʔ" and j is None:
                    opts = [("", 9)]
                parts.append(("onset", opts))
            v, coda = s["vowel"], list(s["coda"])
            if indep:
                v = ""
                coda = [p for k, p in enumerate(coda) if aligned[(si, "coda", k)] is not None]
            if v and coda and (v, coda[0]) in VOWEL_CODA and (coda[0] in ("w", "j") or aligned[(si, "coda", 0)] is None):
                parts.append(("vowel", VOWEL_CODA[(v, coda[0])]))
                coda = coda[1:]
                start = 1
            else:
                if v and not (parts and parts[-1][0] == "vowel"):
                    parts.append(("vowel", VOWELS.get(v, [(v, 1)])))
                start = 0
            coda_keys = [k for k in range(len(s["coda"])) if not indep or aligned[(si, "coda", k)] is not None]
            for k, p in zip(coda_keys[start:], coda):
                j = aligned[(si, "coda", k)]
                if j is not None and not lets[j].get("indep"):
                    opts = L[lets[j]["ch"]][3]
                    if p == "h" and lets[j]["ch"] == "ស":
                        opts = [("s", 7), ("h", 2)]
                else:
                    opts = CODA_PHONEMES.get(p, [(p, 1)])
                parts.append(("coda", opts))
            plan[si] = parts
        # a silent final រ (ផ្សារ, ការ): people often write the r
        if lets and lets[-1]["ch"] == "រ" and (len(lets) - 1) not in used and plan:
            plan[-1].append(("tail", [("r", 6), ("", 4)]))
        self._plan_cache[key] = plan
        return plan

    def from_phonemes(self, word: str, ph: str, rng: random.Random | None, split_p: float = 0.0) -> str:
        syls = []
        for parts in self.plan(word, ph):
            syls.append("".join(pick(rng, o) if rng else best(o) for _, o in parts))
        if rng and split_p and len(syls) > 1 and rng.random() < split_p:
            cut = rng.randrange(1, len(syls))
            return "".join(syls[:cut]) + " " + "".join(syls[cut:])
        return "".join(syls)

    # -- grapheme fallback ---------------------------------------------------------------------------
    def graphemes(self, word: str, rng: random.Random | None) -> str:
        cls = clusters(word)
        out = []
        for ci, cl in enumerate(cls):
            base = cl[0]
            if base == LEK_TOO:
                continue
            if base in INDEP:
                out.append(pick(rng, INDEP[base]) if rng else best(INDEP[base]))
                continue
            if base not in L:
                out.append(base if base.isascii() else "")
                continue
            if TOANDAKHIAT in cl:
                continue
            series = L[base][0]
            if MUUSIKATOAN in cl:
                series = 1
            if TRIISAP in cl:
                series = 2
            sub = "".join(L[cl[i + 1]][2][0][0] for i, c in enumerate(cl[:-1]) if c == COENG and cl[i + 1] in L)
            vowel_chars = "".join(c for c in cl if 0x17B6 <= ord(c) <= 0x17C5 or c in (NIKAHIT, REAHMUK,
                                                                                        YUUKALEAPINTU))
            last = ci == len(cls) - 1
            if not vowel_chars and ci > 0 and (last or BANTOC in cl) and not sub:
                opts = L[base][3]
                out.append(pick(rng, opts) if rng else best(opts))   # final consonant
                continue
            onset = L[base][2]
            on = (pick(rng, onset) if rng else best(onset)) + sub
            vs = GRAPHEME_VOWELS.get(vowel_chars)
            if vs is None:
                v = ("a" if series == 1 else "o") if not vowel_chars else ""
            else:
                v = vs[series - 1]
            out.append(on + v)
        return "".join(out)

    # -- one word ------------------------------------------------------------------------------------
    def spell(self, word: str, rng: random.Random, style: str = "clean", split_p: float = 0.0) -> str:
        """One spelling of a Khmer word. style: 'clean' (pronunciation spellings) or 'chat' (short forms
        and dropped vowels too). Words with ៗ get it as a repeat ('2' or the word twice)."""
        rep = word.endswith(LEK_TOO)
        core = word.rstrip(LEK_TOO)
        s = self._spell_core(core, rng, style, split_p)
        if rep:
            r = rng.random()
            s = s + "2" if r < 0.4 else s + " 2" if r < 0.5 else s + " " + s
        return s

    def _spell_core(self, word: str, rng: random.Random, style: str, split_p: float) -> str:
        if style == "chat" and word in self.chat and rng.random() < 0.7:
            form = rng.choice(self.chat[word])
            self.last = ("chat", form)
            return form
        sources = []
        if word in self.lexicon:
            sources.append(("ph", 6))
        if word in self.formal:
            sources.append(("formal", 3))
        if word in self.careful:
            sources.append(("careful", 6))
        if not sources:
            s = self.graphemes(word, rng)
            self.last = ("letters", "")
        else:
            src = pick(rng, sources)
            self.last = (src, "")
            if src == "ph":
                s = self.from_phonemes(word, rng.choice(self.lexicon[word]), rng, split_p)
            elif src == "careful":
                s = pick(rng, self.careful[word])
            else:
                s = rng.choice(self.formal[word])
        if style == "chat" and len(s) >= 4 and rng.random() < 0.08:
            s = drop_vowels(s, rng)
        return s.lower() if rng.random() < 0.97 else s

    def canonical(self, word: str) -> str:
        """The most likely spelling (no randomness): for tests and reports."""
        if word in self.lexicon:
            return self.from_phonemes(word, self.lexicon[word][0], None)
        return self.graphemes(word, None)


# vowel signs after a consonant: (1st series, 2nd series) spellings, for the grapheme fallback
GRAPHEME_VOWELS = {
    "ា": ("a", "ea"), "ិ": ("e", "i"), "ី": ("ei", "i"), "ឹ": ("e", "eu"), "ឺ": ("eu", "eu"), "ុ": ("o", "u"),
    "ូ": ("o", "ou"), "ួ": ("uo", "uo"), "ើ": ("ae", "eu"), "ឿ": ("oea", "oea"), "ៀ": ("ie", "ie"),
    "េ": ("e", "e"), "ែ": ("ae", "ae"), "ៃ": ("ai", "ey"), "ោ": ("ao", "o"), "ៅ": ("av", "ov"),
    "ុំ": ("om", "um"), "ំ": ("am", "um"), "ាំ": ("am", "oam"), "ះ": ("ah", "eah"), "ុះ": ("oh", "uh"),
    "េះ": ("eh", "eh"), "ោះ": ("oh", "uoh"), "ាះ": ("ah", "eah"), "ៈ": ("ak", "eak"), "ិះ": ("eh", "ih"),
    "ែះ": ("aeh", "eh"), "ើះ": ("aeh", "euh"), "ាំង": ("ang", "eang"),
}

VOWEL_LETTERS = set("aeiou")


def drop_vowels(s: str, rng: random.Random) -> str:
    """Chat shorthand: knhom -> knhm (vowels after the first letter dropped), sometimes cut to the first
    consonant group (knh)."""
    if " " in s:
        return s
    head, rest = s[0], s[1:]
    cons = "".join(c for c in rest if c not in VOWEL_LETTERS)
    out = head + cons
    if rng.random() < 0.4:
        i = 1
        while i < len(s) and s[i] not in VOWEL_LETTERS:
            i += 1
        out = s[:i] if i >= 2 else out
    return out if len(out) >= 2 else s


def load_chat_forms(path: str) -> dict[str, list[str]]:
    """chat_forms.tsv: khmer <TAB> spellings (comma separated); # comments."""
    out: dict[str, list[str]] = {}
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.rstrip("\n")
            if not line or line.startswith("#") or line.startswith("khmer\t"):
                continue
            k, _, v = line.partition("\t")
            forms = [x.strip() for x in v.split(",") if x.strip()]
            if k and forms:
                out.setdefault(unicodedata.normalize("NFC", k.strip()), []).extend(forms)
    return out
