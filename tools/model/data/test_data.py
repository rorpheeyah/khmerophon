#!/usr/bin/env python3
"""Unit tests for the v2 data build (khmer.py, romanize.py, scan.py, build.py helpers). Standard library only.

    python -I tools/model/data/test_data.py        (run_data.sh runs it before every build)
The phoneme strings below are written in the tests (the lexicon's notation), so no download is needed.
"""
import os
import random
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import akkhara  # noqa: E402
import build  # noqa: E402
import khmer  # noqa: E402
import scan  # noqa: E402
from romanize import Romanizer, align, drop_vowels, letters, parse_phonemes  # noqa: E402

LEX = {"ខ្ញុំ": ["k ɲ o m"], "ទៅ": ["t ɨ w"], "ផ្សារ": ["p s aa"], "សប្បាយ": ["s a p . ɓ aa j"],
       "របស់": ["r ɔ . ɓ ɑ h"], "ថ្ងៃ": ["t ŋ a j"], "ឪ": ["ʔ ə w"], "កម្ពុជា": ["k a m . p u ʔ . c ie"]}


class KhmerTest(unittest.TestCase):
    def test_clusters_keep_subscripts_and_signs(self):
        self.assertEqual(khmer.clusters("ខ្ញុំ"), ["ខ្ញុំ"])
        self.assertEqual(khmer.clusters("ផ្សារ"), ["ផ្សា", "រ"])
        self.assertEqual(khmer.clusters("សប្បាយ"), ["ស", "ប្បា", "យ"])

    def test_segmenter_prefers_fewest_words(self):
        seg = khmer.Segmenter(["ខ្ញុំ", "ទៅ", "ផ្សារ", "ទៅផ្សារ"])
        self.assertEqual(seg.segment("ខ្ញុំទៅផ្សារ"), [("ខ្ញុំ", True), ("ទៅផ្សារ", True)])
        self.assertEqual(seg.segment("ខ្ញុំកកទៅ"), [("ខ្ញុំ", True), ("កក", False), ("ទៅ", True)])

    def test_runs_split_at_punctuation_and_keep_latin_digits(self):
        r = khmer.runs("ខ្ញុំ​ទៅ Google ២០២៤។ទៅ")
        self.assertEqual(len(r), 2)
        kinds = [k for k, _ in r[0] if k != "sep"]
        self.assertEqual(kinds, ["khmer", "khmer", "latin", "kdigit"])


class RomanizeTest(unittest.TestCase):
    def setUp(self):
        self.r = Romanizer(LEX)

    def test_canonical_spellings(self):
        got = {w: self.r.canonical(w) for w in LEX}
        self.assertEqual(got["ខ្ញុំ"], "khnhom")     # ខ spelled from the letter, ញ nh, ុំ om
        self.assertEqual(got["ទៅ"], "tov")          # ɨ w -> ov
        self.assertEqual(got["ផ្សារ"], "phsar")      # silent final រ written back
        self.assertEqual(got["សប្បាយ"], "sabbay")
        self.assertEqual(got["របស់"], "robos")       # final ស spelled s, not h
        self.assertEqual(got["ថ្ងៃ"], "thngai")      # ថ spelled th although pronounced t
        self.assertEqual(got["ឪ"], "ov")            # independent vowel spelled once
        self.assertEqual(got["កម្ពុជា"], "kampochea")

    def test_alignment_maps_phonemes_to_letters(self):
        cons = [p for s in parse_phonemes("r ɔ . ɓ ɑ h") for p in s["onset"] + s["coda"]]
        lets = letters("របស់")
        self.assertEqual([lets[j]["ch"] if j is not None else None for j in align(cons, lets)], ["រ", "ប", "ស"])

    def test_seeded_and_ascii(self):
        a = [self.r.spell(w, random.Random(7), "chat") for w in LEX]
        b = [self.r.spell(w, random.Random(7), "chat") for w in LEX]
        self.assertEqual(a, b)
        rng = random.Random(1)
        for w in LEX:
            for _ in range(50):
                s = self.r.spell(w, rng, "chat")
                self.assertTrue(s and s.isascii(), (w, s))

    def test_unknown_word_uses_letters(self):
        self.assertEqual(self.r.canonical("កក"), "kak")
        self.assertTrue(self.r.spell("ផ្សេងៗ", random.Random(3)).startswith("ph"))

    def test_drop_vowels(self):
        self.assertIn(drop_vowels("knhom", random.Random(0)), ("knhm", "knh"))


class ScanTest(unittest.TestCase):
    def test_hits(self):
        self.assertIn("email", scan.hits("ផ្ញើ​ទៅ a.b@example.com"))
        self.assertIn("phone", scan.hits("ទូរស័ព្ទ ០១២ ៣៤៥ ៦៧៨"))
        self.assertIn("url", scan.hits("see https://example.org/x"))
        self.assertIn("github_token", scan.hits("ghp_" + "a1B2" * 9))
        self.assertIn("card_number", scan.hits("4111 1111 1111 1111"))
        self.assertEqual(scan.hits("ឆ្នាំ២០០៧ ចំនួន 31-5 នាក់"), [])


class BuildTest(unittest.TestCase):
    def test_join_matches_engine(self):
        self.assertEqual(build.join("ខ្ញុំ", "ទៅ"), "ខ្ញុំទៅ")
        self.assertEqual(build.join("ទៅ", "office"), "ទៅ office")
        self.assertEqual(build.join("ឆ្នាំ", "2007"), "ឆ្នាំ2007")

    def test_split_is_by_document(self):
        self.assertEqual(build.split_of("alt:80188"), build.split_of("alt:80188"))
        counts = {"train": 0, "val": 0, "test": 0}
        for i in range(20000):
            counts[build.split_of(f"doc:{i}")] += 1
        self.assertTrue(0.94 < counts["train"] / 20000 < 0.98, counts)

    def test_held_files_are_not_read(self):
        held = {"eng_khm_data.txt", "variants_1.txt", "variants_2.txt", "variants_3.txt", "khmer_words.txt"}
        self.assertEqual(build.read_chhunneng(build.Stats(), held), ({}, {}, set()))

    def test_leak_check(self):
        leak = build.LeakCheck.__new__(build.LeakCheck)
        leak.expected = {"ខ្ញុំទៅផ្សារ"}
        leak.long_expected = ["ខ្ញុំទៅផ្សារ"]
        leak.ngrams = set()
        leak.sings = {"nh tv psar"}
        leak._prefix = None
        self.assertEqual(leak.why({"khmer": "ខ្ញុំទៅផ្សារ", "sing": "x"}), "equal")
        self.assertEqual(leak.why({"khmer": "ថ្ងៃនេះខ្ញុំទៅផ្សារ", "sing": "x"}), "contains")
        self.assertEqual(leak.why({"khmer": "ក", "sing": "NH  tv psar"}), "sing_equal")
        self.assertIsNone(leak.why({"khmer": "ខ្ញុំទៅ", "sing": "nh tv"}))

    def test_leak_check_extra_rows(self):
        leak = build.LeakCheck.__new__(build.LeakCheck)
        leak.expected, leak.long_expected, leak.ngrams, leak.sings, leak._prefix = set(), [], set(), set(), None
        leak.add("bong tov sala", "បងទៅសាលា")
        self.assertEqual(leak.why({"khmer": "ថ្ងៃនេះបងទៅសាលាហើយ", "sing": "x"}), "contains")
        self.assertEqual(leak.why({"khmer": "ក", "sing": "BONG tov  sala"}), "sing_equal")
        self.assertIsNone(leak.why({"khmer": "បងទៅ", "sing": "bong tov"}))
        leak.add("x", "ខ្ញុំទៅផ្សារ", contains=False)
        self.assertIsNone(leak.why({"khmer": "ថ្ងៃនេះខ្ញុំទៅផ្សារ", "sing": "y"}))
        self.assertEqual(leak.why({"khmer": "ខ្ញុំទៅផ្សារ", "sing": "y"}), "equal")

    def test_speller_records_the_resource(self):
        rom = Romanizer({}, {}, {"ទៅ": ["tv"]}, {"ទៅ": [("tov", 1.0)]})
        sp = build.Speller(rom, {}, {}, {"ទៅ": ["tv"]})
        seen = set()
        for i in range(60):
            used: set = set()
            s = sp.word("ទៅ", random.Random(i), "chat", used)
            seen |= used
            self.assertEqual(used, {"akkhara"}, (s, used))
        self.assertEqual(seen, {"akkhara"})
        used = set()
        build.Speller(Romanizer({}, {}, {}), {}, {}).word("ទៅ", random.Random(1), "clean", used)
        self.assertEqual(used, {"ours"})


class AkkharaTest(unittest.TestCase):
    def test_held_only_spellings(self):
        held = {"bng": {("បង", "bng")}, "mer": {("មើល", "mer")},
                "sab bay": {("សប្បាយ", "sab bay")}, "sabbay": {("សប្បាយ", "sab bay")}}
        allowed = {("មើល", "mer")}
        self.assertTrue(akkhara.Akkhara.held_only("bng tv", "បងទៅ", held, allowed))
        self.assertFalse(akkhara.Akkhara.held_only("mer kon", "មើលកុន", held, allowed))
        self.assertFalse(akkhara.Akkhara.held_only("bng", "ខ្ញុំ", held, allowed))
        self.assertTrue(akkhara.Akkhara.held_only("Bng!", "បង", held, allowed))
        self.assertTrue(akkhara.Akkhara.held_only("nh Sab bay nas", "ខ្ញុំសប្បាយណាស់", held, allowed))
        self.assertTrue(akkhara.Akkhara.held_only("nh sabbay", "ខ្ញុំសប្បាយ", held, allowed))
        self.assertFalse(akkhara.Akkhara.held_only("nh sab bay", "ខ្ញុំសប្បាយ", held, allowed | {("សប្បាយ", "sab bay")}))

    def test_grams_are_khmer_letters_only(self):
        self.assertEqual(akkhara.khmer_letters("send តាម yt មក"), "តាមមក")
        self.assertEqual(len(akkhara.grams("ក" * 13)), 2)


if __name__ == "__main__":
    unittest.main(verbosity=1)
