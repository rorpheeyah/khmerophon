"""Port of android/app/src/test/java/com/akkhara/keyboard/AbbreviationTest.kt (no model needed),
plus small checks that join / chunking / tokenizer / abbreviations.tsv parsing match the Kotlin,
and the keyboard's punctuation commit rules (ime_sim.py, from AkkharaIME.kt) with a stub engine.

    python tools/model/test_abbreviations.py
"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from ime_sim import segments, type_row  # noqa: E402
from live_engine import LiveEngine, join, with_abbreviations  # noqa: E402

T = {"mptc": "ក្រសួងប្រៃសណីយ៍និងទូរគមនាគមន៍", "aba": "ធនាគារអេប៊ីអេ",
     "rupp": "សាកលវិទ្យាល័យភូមិន្ទភ្នំពេញ"}
FAKE = {"nh tver ka nv": ["ខ្ញុំធ្វើការនៅ", "ខ្ញុំធ្វើការនូវ", "ខ្ញុំធ្វើកានៅ"],
        "nh bek account": ["ខ្ញុំបើក account"]}


def top(s):
    return FAKE.get(s, [s])


class AbbreviationTest(unittest.TestCase):
    """Same five cases as AbbreviationTest.kt."""

    def test_alone_never_sent_to_model(self):
        self.assertEqual(["mptc", "ក្រសួងប្រៃសណីយ៍និងទូរគមនាគមន៍"],
                         with_abbreviations("mptc", T, 5, lambda s: ["WRONG"]))

    def test_sentence_keeps_abbreviation_then_full_name(self):
        out = with_abbreviations("nh tver ka nv mptc", T, 5, top)
        self.assertEqual("ខ្ញុំធ្វើការនៅ mptc", out[0])
        self.assertEqual("ខ្ញុំធ្វើការនៅក្រសួងប្រៃសណីយ៍និងទូរគមនាគមន៍", out[1])
        self.assertEqual("ខ្ញុំធ្វើការនូវ mptc", out[2])

    def test_spacing_case_and_punctuation(self):
        self.assertEqual("ខ្ញុំបើក account ធនាគារអេប៊ីអេ", with_abbreviations("nh bek account aba", T, 5, top)[1])
        self.assertEqual(["RUPP?", "សាកលវិទ្យាល័យភូមិន្ទភ្នំពេញ?"], with_abbreviations("RUPP?", T, 5, top))

    def test_no_abbreviation_means_normal_model(self):
        self.assertIsNone(with_abbreviations("nh tv sala", T, 5, top))

    def test_no_repeated_word_before_full_name(self):
        self.assertEqual(["ធនាគារ aba", "ធនាគារអេប៊ីអេ"],
                         with_abbreviations("theanakear aba", T, 5, lambda s: ["ធនាគារ"]))


class FakeModel:
    """Stands in for MiniModel: records calls, returns deterministic fake output."""

    def __init__(self, abbreviations=None):
        self.abbreviations = abbreviations or {}
        self.calls = []

    def greedy(self, text, cancelled=None):
        self.calls.append(("greedy", text))
        return "[G:" + text + "]"  # brackets: not Latin letters, so join adds no space

    def top_k(self, text, k=5, beams=5, cancelled=None):
        self.calls.append(("top_k", text))
        return [("[B%d:%s]" % (i, text), -float(i)) for i in range(k)]


class JoinAndChunkTest(unittest.TestCase):
    def test_join(self):
        self.assertEqual("ខ្ញុំទៅ", join("ខ្ញុំ", "ទៅ"))
        self.assertEqual("ខ្ញុំ account", join("ខ្ញុំ", "account"))
        self.assertEqual("ok ខ្ញុំ", join("ok", "ខ្ញុំ"))
        self.assertEqual("12", join("1", "2"))  # digits are not Latin letters
        self.assertEqual("x", join("", "x"))
        self.assertEqual("x", join("x", ""))

    def test_chunks_trim_and_whitespace(self):
        e = LiveEngine(FakeModel(), chunk_words=6)
        self.assertEqual(["a b c d e f", "g"], e.chunks("  a b\tc  d\ne f g  "))
        self.assertEqual([], e.chunks("   "))
        # NBSP is trimmed at the ends (Kotlin isWhitespace) but is not a word separator (JVM \s)
        self.assertEqual(["a b c"], e.chunks(" a b c "))

    def test_quick_uses_greedy_for_last_chunk_and_beam_for_prefix(self):
        m = FakeModel()
        e = LiveEngine(m, chunk_words=2)
        self.assertEqual("[B0:a b][B0:c d][G:e]", e.quick("a b c d e"))
        self.assertEqual([("greedy", "e"), ("top_k", "a b"), ("top_k", "c d")], m.calls)
        # after candidates() the last chunk is cached: quick() returns its beam #1
        self.assertEqual("[B0:a b][B0:c d][B0:e]", e.candidates("a b c d e")[0])
        self.assertEqual("[B0:a b][B0:c d][B0:e]", e.quick("a b c d e "))


class TokenizerAndFileTest(unittest.TestCase):
    def test_tokenizer_truncates_at_159_then_eos(self):
        try:
            from mini_model import Tokenizer, EOS, UNK
        except ImportError:  # numpy / onnxruntime not installed
            self.skipTest("numpy/onnxruntime missing")
        tok = Tokenizer({"<pad>": 0, "</s>": 1, "<unk>": 2, "a": 3, "ខ": 4})
        self.assertEqual([3, 4, UNK, EOS], tok.encode("aខz"))
        self.assertEqual([UNK, EOS], tok.encode("\U0001F600"))  # one id per code point
        ids = tok.encode("a" * 500)
        self.assertEqual(160, len(ids))
        self.assertEqual(EOS, ids[-1])
        self.assertEqual("aខ", tok.decode([0, 3, 4, 1, 2]))

    def test_abbreviation_file_parsing(self):
        try:
            from mini_model import parse_abbreviations
        except ImportError:
            self.skipTest("numpy/onnxruntime missing")
        text = "# comment\r\nabbreviation\tkhmer\r\n ABA \t ធនាគារ \r\n\r\nbad-line\nx\ty\textra\naba\tlater\n"
        self.assertEqual({"aba": "later", "x": "y"}, parse_abbreviations(text))


class StubEngine:
    """Stands in for LiveEngine: records calls; output shows which call made it."""

    def __init__(self):
        self.calls = []

    def quick(self, s):
        self.calls.append(("quick", s))
        return "q<" + s + ">"

    def candidates(self, s):
        self.calls.append(("candidates", s))
        return ["c%d<%s>" % (i, s) for i in range(3)]


class PunctuationTest(unittest.TestCase):
    """AkkharaIME.kt Sing mode: , . ? " ! commit the buffer and go in as typed (ASCII)."""

    def test_mid_sentence_question_mark_then_space(self):
        self.assertEqual([("model", "nh tv"), ("text", "? "), ("model", "ok tv")], segments("nh tv? ok tv"))
        e = StubEngine()
        r = type_row(e, "nh tv? ok tv")
        self.assertEqual("c0<nh tv>? c0<ok tv>", r["top1"])
        self.assertEqual("q<nh tv>? q<ok tv>", r["quick"])
        # greedy pass first (it must not see beam results in the cache), then the beam pass
        self.assertEqual([("quick", "nh tv"), ("quick", "ok tv"),
                          ("candidates", "nh tv"), ("candidates", "ok tv")], e.calls)

    def test_trailing_full_stop(self):
        self.assertEqual([("model", "nh tv psar"), ("text", ".")], segments("nh tv psar."))
        r = type_row(StubEngine(), "nh tv psar.")
        self.assertEqual("c0<nh tv psar>.", r["top1"])
        self.assertEqual("q<nh tv psar>.", r["quick"])

    def test_leading_quote(self):
        self.assertEqual([("text", '"'), ("model", "nh tv")], segments('"nh tv'))
        self.assertEqual([("text", '"'), ("model", "nh tv"), ("text", '"')], segments('"nh tv"'))
        self.assertEqual('"c0<nh tv>"', type_row(StubEngine(), '"nh tv"')["top1"])

    def test_comma_without_space(self):
        self.assertEqual([("model", "nh"), ("text", ","), ("model", "tv")], segments("nh,tv"))
        self.assertEqual("c0<nh>,c0<tv>", type_row(StubEngine(), "nh,tv")["top1"])

    def test_only_punctuation(self):
        for text in ("?!", '"..."', ". , !"):
            e = StubEngine()
            r = type_row(e, text)
            self.assertEqual([("text", text)], segments(text))
            self.assertEqual(text, r["top1"])
            self.assertEqual(text, r["quick"])
            self.assertEqual([text], r["candidates"])
            self.assertEqual([], e.calls)  # the model is never called

    def test_top5_is_last_buffer_put_back_into_full_output(self):
        r = type_row(StubEngine(), "a, b c!")
        self.assertEqual(["c0<a>, c0<b c>!", "c0<a>, c1<b c>!", "c0<a>, c2<b c>!"], r["candidates"])
        self.assertEqual(r["top1"], r["candidates"][0])
        self.assertEqual([
            {"kind": "model", "sing": "a", "quick": "q<a>", "top1": "c0<a>",
             "candidates": ["c0<a>", "c1<a>", "c2<a>"]},
            {"kind": "text", "text": ", "},
            {"kind": "model", "sing": "b c", "quick": "q<b c>", "top1": "c0<b c>",
             "candidates": ["c0<b c>", "c1<b c>", "c2<b c>"]},
            {"kind": "text", "text": "!"}], r["segments"])

    def test_spaces_and_other_punctuation(self):
        # a space with an empty buffer goes in as typed; inside the buffer it stays in the buffer
        self.assertEqual([("text", " "), ("model", "nh  tv")], segments(" nh  tv"))
        self.assertEqual([("model", "nh"), ("text", ".  "), ("model", "tv")], segments("nh.  tv"))
        # a space just before a mark stays in the buffer (the engine trims it: see below)
        self.assertEqual([("model", "nh tv "), ("text", "?")], segments("nh tv ?"))
        # any other punctuation goes to the model, as in the app
        self.assertEqual([("model", "nh'tv: ok។")], segments("nh'tv: ok។"))

    def test_space_before_mark_is_dropped_by_the_engine(self):
        e = LiveEngine(FakeModel(), chunk_words=6)
        r = type_row(e, "a b ?")
        self.assertEqual("[B0:a b]?", r["top1"])
        self.assertEqual("[G:a b]?", r["quick"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
