"""Kotlin/JVM string semantics used by MiniModel.kt and LiveEngine.kt.

Python's str.strip(), str.isspace() and re's \\s do not match Kotlin exactly, so the port uses
these helpers instead. No third-party imports: the abbreviation test runs without the model.
"""
import re
import unicodedata

# Kotlin Char.isWhitespace() on the JVM = Character.isWhitespace(c) || Character.isSpaceChar(c)
# = Unicode Zs/Zl/Zp, plus \t \n \x0B \f \r \x1C \x1D \x1E \x1F.
# (Python's str.isspace() also accepts \x85, which Kotlin does not.)
_JVM_WS_CONTROL = frozenset("\t\n\x0b\x0c\r\x1c\x1d\x1e\x1f")


def is_whitespace(c: str) -> bool:
    return c in _JVM_WS_CONTROL or unicodedata.category(c) in ("Zs", "Zl", "Zp")


def trim(s: str) -> str:
    """Kotlin String.trim()."""
    a, b = 0, len(s)
    while a < b and is_whitespace(s[a]):
        a += 1
    while b > a and is_whitespace(s[b - 1]):
        b -= 1
    return s[a:b]


def is_blank(s: str) -> bool:
    """Kotlin CharSequence.isBlank()."""
    return all(is_whitespace(c) for c in s)


def lowercase(s: str) -> str:
    """Kotlin String.lowercase() (= toLowerCase(Locale.ROOT)); identical to str.lower() for ASCII."""
    return s.lower()


# Regex("\\s+") on the JVM: \s = [ \t\n\x0B\f\r] (no UNICODE_CHARACTER_CLASS flag).
# Use this exact class in every port (JavaScript's \s is wider: it includes NBSP, U+FEFF, ...).
WS_RUN = re.compile("[ \t\n\x0b\x0c\r]+")


def words(text: str) -> list[str]:
    """text.trim().split(Regex("\\\\s+")).filter { it.isNotEmpty() }"""
    return [w for w in WS_RUN.split(trim(text)) if w]


def line_sequence(s: str) -> list[str]:
    """Kotlin CharSequence.lineSequence(): splits on \\r\\n, \\n or \\r only (not str.splitlines())."""
    return re.split("\r\n|\n|\r", s)
