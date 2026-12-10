#!/usr/bin/env python3
"""Akkhara-Sing-Khmer (Ing Muyleang, CC BY-SA 4.0) in the v2 training data: only the parts our data rules allow.

    import akkhara; a = akkhara.Akkhara(); careful, chat = a.spellings(stats); rows = a.pairs(stats, allowed)

Owner, 2026-12-08: "Yes, accept CC BY-SA": a v2 trained on this data credits Ing Muyleang, cites the dataset and
ships under CC BY-SA 4.0 (docs/ATTRIBUTION.md, v2 training data). The dataset is gated: the owner downloaded it
to the folder in tools/model/data/akkhara-sing-khmer.json (local_root: never committed, never uploaded; only the
built rows below go into models/data/v2, which the rented GPU gets); every file read here is checked against that
manifest's SHA-256 first.

Used (and nothing else):
  spellings   lexicon/generated.jsonl style careful (the author's rule-based romanizer, with its probabilities)
              -> spelling table for clean spellings; style abbrev (its chat abbreviations) -> chat forms.
              lexicon/manual.jsonl provenance native_speaker, curated, rule_based -> chat forms.
              Not used: generated style manual (a copy of lexicon_manual, mixed provenance), manual provenance
              ai_generated_filtered (AI suggestions) and external_list (Chhunneng list, on hold: V8).
  pairs       data/train.jsonl sources contrast, manual_phrases, manual_unused_words (the author's own data), each
              row kept only when (1) its Khmer shares no 12-letter run with a wikipedia / madlad400 / cc100 row
              (web and encyclopedia text: not in our data) nor with an agy_chat row (AI-written chat), in any
              split; (2) a manual_* row has no carrier sentence (fewer than 12 Khmer letters: the word or phrase
              alone; longer ones wrap corpus or AI text whose origin we cannot check); (3) no typed word or run of
              words (or such a run typed glued) is a spelling known only from ai_generated_filtered / external_list
              for a word of the target (a spelling also in the rule-based tables, the allowed provenances or our
              chat_forms.tsv is fine). two_sentences rows are not compared in (1): they join two rows of the other
              parts (agy_chat, compared directly, and the author's own pairs), so a shared run is expected.
  leak check  real_chat/test.jsonl, challenges/context.jsonl, challenges/glued.jsonl, data/test.jsonl: eval rows
              (tools/model/scoreboard.py), never training data; build.py keeps every pair that matches them out
              (data/test.jsonl: equal, 20 letters in a row or equal input; not "contains", see build.LeakCheck).
Never used as data: real_posts (never opened), the wikipedia / madlad400 / cc100 / agy_chat / two_sentences pairs (the
Khmer of the first four is only compared for filter 1), app/spellings.tsv, space/.
"""
import json
import os
import re
import sys
import unicodedata

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import khmer  # noqa: E402
import scan  # noqa: E402

MANIFEST = os.path.join(HERE, "akkhara-sing-khmer.json")
LICENCE = "CC BY-SA 4.0"
CREDIT = ("Akkhara: Sing Khmer to Khmer script transliteration dataset, (c) 2026 Ing Muyleang, CC BY-SA 4.0, "
          "https://huggingface.co/datasets/muyleanging/Akkhara-Sing-Khmer")
HAND = ("contrast", "manual_phrases", "manual_unused_words")
CORPUS = ("wikipedia", "madlad400", "cc100")
AI_TEXT = ("agy_chat",)
MANUAL_CHAT = ("native_speaker", "curated", "rule_based")
MANUAL_HELD = ("ai_generated_filtered", "external_list")
EVAL_SETS = (("akk-real-chat", "real_chat/test.jsonl"), ("akk-context", "challenges/context.jsonl"),
             ("akk-glued", "challenges/glued.jsonl"), ("akk-test", "data/test.jsonl"))
CONTAINS_CHECK = {"akk-real-chat": True, "akk-context": True, "akk-glued": True, "akk-test": False}
PAIR_SPLITS = ("data/train.jsonl", "data/validation.jsonl", "data/test.jsonl")
LEXICONS = ("lexicon/generated.jsonl", "lexicon/manual.jsonl")
NGRAM = 12
HELD_MAX_WORDS = 6       # longest held spelling, in words (lexicon/manual.jsonl: 4 on 2026-12-08); checked below
SPELLING = re.compile(r"[a-z][a-z' ]*[a-z']|[a-z]")
TOKEN_EDGE = ".,!?\"'()[]:;…"


def khmer_letters(s: str) -> str:
    return "".join(c for c in s if 0x1780 <= ord(c) <= 0x17FF)


def grams(s: str) -> list[str]:
    return [s[i:i + NGRAM] for i in range(len(s) - NGRAM + 1)]


def read_jsonl(path: str):
    with open(path, encoding="utf-8") as f:
        for line in f:
            if line.strip():
                yield json.loads(line)


class Akkhara:
    def __init__(self, root: str | None = None):
        with open(MANIFEST, encoding="utf-8") as f:
            m = json.load(f)
        main = m["branches"]["main"]
        self.commit = main["commit"]
        self.root = root or os.path.join(os.path.expanduser(m["local_root"].split()[0]), main["local_dir"])
        self.want = {f["path"]: f["sha256"] for f in main["file_list"]}
        self.checked: dict[str, str] = {}
        for rel in (*PAIR_SPLITS, *LEXICONS, *(p for _, p in EVAL_SETS)):
            self.path(rel)

    def path(self, rel: str) -> str:
        """The file in the owner's download, after its SHA-256 matched the manifest (once per file)."""
        p = os.path.join(self.root, rel)
        if rel not in self.checked:
            if not os.path.isfile(p):
                raise SystemExit(f"akkhara: {p} not found: the gated download is on the owner's Mac "
                                 f"({os.path.relpath(MANIFEST)}); build with --no-akkhara to leave it out")
            got = _sha256(p)
            if got != self.want[rel]:
                raise SystemExit(f"akkhara: {p} is not the file in {os.path.relpath(MANIFEST)} (sha256 {got}): "
                                 "re-download it, do not edit the dataset")
            self.checked[rel] = got
        return p

    # -- spelling tables -------------------------------------------------------------------------------
    def spellings(self, stats) -> tuple[dict[str, list[tuple[str, float]]], dict[str, list[str]]]:
        """careful: Khmer word -> [(spelling, probability)]; chat: Khmer word -> chat forms."""
        careful: dict[str, list[tuple[str, float]]] = {}
        chat: dict[str, list[str]] = {}

        def ok(r: dict, part: str) -> tuple[str, str] | None:
            k = unicodedata.normalize("NFC", r["khmer"].strip())
            s = " ".join(r["romanized"].strip().lower().split())
            if not k or not all(khmer.is_khmer_letter(c) for c in k):
                stats.add("akkhara", f"{part}_skipped_not_khmer_word")
                return None
            if not SPELLING.fullmatch(s):  # digits (phseng2 = ផ្សេងៗ: the romanizer writes the ៗ itself)
                stats.add("akkhara", f"{part}_skipped_spelling_chars")
                return None
            if scan.hits(s):
                stats.add("akkhara", f"{part}_scan_dropped")
                return None
            return k, s

        for r in read_jsonl(self.path("lexicon/generated.jsonl")):
            style = r["style"]
            if style == "manual":
                stats.add("akkhara", "generated_manual_not_used")
                continue
            ks = ok(r, "generated")
            if ks is None:
                continue
            k, s = ks
            if style == "careful":
                if all(s != x for x, _ in careful.get(k, [])):
                    careful.setdefault(k, []).append((s, max(float(r["probability"]), 1e-4)))
                    stats.add("akkhara", "careful_spellings")
            elif style == "abbrev":
                if s not in chat.get(k, []):
                    chat.setdefault(k, []).append(s)
                    stats.add("akkhara", "chat_forms_abbrev")
            else:
                stats.add("akkhara", f"generated_style_{style}_not_used")
        for r in read_jsonl(self.path("lexicon/manual.jsonl")):
            prov = r["provenance"]
            if prov not in MANUAL_CHAT:
                stats.add("akkhara", f"manual_{prov}_not_used")
                continue
            ks = ok(r, "manual")
            if ks is None:
                continue
            k, s = ks
            if s not in chat.get(k, []):
                chat.setdefault(k, []).append(s)
                stats.add("akkhara", f"chat_forms_{prov}")
        stats.add("akkhara", "careful_words", len(careful))
        stats.add("akkhara", "chat_words", len(chat))
        return careful, chat

    def held_spellings(self) -> dict[str, set[tuple[str, str]]]:
        """typed form -> {(Khmer word, spelling)} given only by ai_generated_filtered / external_list rows. A spelling
        of several words (sab bay) is also listed glued (sabbay), the way chat noise types it."""
        out: dict[str, set[tuple[str, str]]] = {}
        for r in read_jsonl(self.path("lexicon/manual.jsonl")):
            if r["provenance"] in MANUAL_HELD:
                s = " ".join(r["romanized"].strip().lower().split())
                k = unicodedata.normalize("NFC", r["khmer"].strip())
                if len(s.split()) > HELD_MAX_WORDS:
                    raise SystemExit(f"akkhara: a held spelling has more than {HELD_MAX_WORDS} words: raise HELD_MAX_WORDS")
                for form in {s, s.replace(" ", "")}:
                    out.setdefault(form, set()).add((k, s))
        return out

    # -- pairs -------------------------------------------------------------------------------------------
    def pairs(self, stats, allowed: set[tuple[str, str]]) -> list[dict]:
        """The author's own pairs that pass filters 1-3 (module doc). allowed: (Khmer word, spelling) pairs from
        the tables we use (rule-based, allowed provenances, ours)."""
        hand = []
        for r in read_jsonl(self.path("data/train.jsonl")):
            if r["source"] in HAND:
                hand.append(r)
        want = {g for r in hand for g in grams(khmer_letters(r["target"]))}
        seen = {"corpus": set(), "ai": set()}
        for rel in PAIR_SPLITS:  # only the Khmer letters of the other rows, for filter 1
            for r in read_jsonl(self.path(rel)):
                if r["source"] in HAND and rel != "data/train.jsonl":
                    stats.add("akkhara", "hand_rows_outside_train")
                key = "corpus" if r["source"] in CORPUS else "ai" if r["source"] in AI_TEXT else None
                if key:
                    seen[key].update(g for g in grams(khmer_letters(r["target"])) if g in want)
        held = self.held_spellings()
        out = []
        for r in hand:
            part = r["source"]
            sing = unicodedata.normalize("NFC", " ".join(r["input"].split()))
            tgt = unicodedata.normalize("NFC", r["target"].strip())
            gs = grams(khmer_letters(tgt))
            if any(g in seen["corpus"] for g in gs):
                why = "web_or_wikipedia_text"
            elif any(g in seen["ai"] for g in gs):
                why = "ai_chat_text"
            elif part != "contrast" and gs:
                why = "carrier_sentence"
            elif self.held_only(sing, tgt, held, allowed):
                why = "held_spelling"
            elif scan.hits(sing + " " + tgt):
                why = "scan"
            elif not sing or not tgt:
                why = "empty"
            else:
                why = None
            if why:
                stats.add("akkhara", f"pairs_dropped_{why}")
                continue
            stats.add("akkhara", f"pairs_kept_{part}")
            out.append({"sing": sing, "khmer": tgt, "part": part, "profile": r.get("profile", "")})
        return out

    @staticmethod
    def held_only(sing: str, tgt: str, held: dict[str, set[tuple[str, str]]], allowed: set[tuple[str, str]]) -> bool:
        """True when the typed text holds, for a Khmer word in the target, a spelling known only from the held
        lexicon rows (and from none of the tables we use): one typed word, or a run of up to HELD_MAX_WORDS typed
        words (a spelling with spaces), or one typed word that is such a spelling glued."""
        toks = [t.strip(TOKEN_EDGE) for t in sing.lower().split()]
        for i in range(len(toks)):
            for j in range(i + 1, min(len(toks), i + HELD_MAX_WORDS) + 1):
                typed = " ".join(toks[i:j])
                for k, s in held.get(typed, ()):
                    if k in tgt and (k, s) not in allowed and (k, typed) not in allowed:
                        return True
        return False

    # -- eval rows (leak check) ------------------------------------------------------------------------
    def eval_rows(self) -> list[tuple[str, str, list[tuple[str, str]], bool]]:
        """[(label, sha256, [(sing, expected)], contains check)] for build.LeakCheck."""
        out = []
        for name, rel in EVAL_SETS:
            rows = [(r["input"], r["target"]) for r in read_jsonl(self.path(rel))]
            out.append((f"akkhara:{rel} ({name})", self.checked[rel], rows, CONTAINS_CHECK[name]))
        return out

    def manifest(self) -> dict:
        return {"dataset": "muyleanging/Akkhara-Sing-Khmer", "commit": self.commit, "licence": LICENCE,
                "credit": CREDIT, "decision": "owner 2026-12-08: \"Yes, accept CC BY-SA\"",
                "files_read": {rel: sha for rel, sha in sorted(self.checked.items())},
                "used": "lexicon spellings (generated careful + abbrev; manual native_speaker, curated, rule_based) "
                        "and the author's own pairs (contrast, manual_phrases, manual_unused_words) after the "
                        "filters in tools/model/data/akkhara.py; eval sets only for the leak check"}


def _sha256(path: str) -> str:
    import hashlib
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()
