"""Secrets and personal-data scan for v2 training text (docs/SECURITY.md T14, model supply chain).

Every line of every source goes through hits() before it is used; a line with a hit is dropped (never
fixed up), and the counts per rule and source go into the manifest. Written for this repo; standard library.

What it finds: credentials and keys (common token formats, private-key headers, long hex / base64 runs),
e-mail addresses, URLs, IP addresses, phone numbers (Cambodian and international forms, also in Khmer digits),
card-like digit runs (Luhn-checked) and any run of 9+ digits, @handles. What it cannot find: names of people
in news text (ALT is translated Wikinews: public reporting, kept; see the ALT README's note on personal data).
"""
import re

from khmer import TO_ASCII_DIGITS

RULES = [
    ("private_key", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
    ("aws_key", re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b")),
    ("github_token", re.compile(r"\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b")),
    ("hf_token", re.compile(r"\bhf_[A-Za-z0-9]{30,}\b")),
    ("slack_token", re.compile(r"\bxox[abprs]-[A-Za-z0-9-]{10,}\b")),
    ("google_key", re.compile(r"\bAIza[0-9A-Za-z_\-]{35}\b")),
    ("openai_like_key", re.compile(r"\bsk-[A-Za-z0-9_\-]{20,}\b")),
    ("jwt", re.compile(r"\beyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}")),
    ("long_hex", re.compile(r"\b[0-9a-fA-F]{32,}\b")),
    ("long_base64", re.compile(r"(?<![A-Za-z0-9+/])(?=[A-Za-z0-9+/]*[0-9])(?=[A-Za-z0-9+/]*[A-Z])"
                               r"(?=[A-Za-z0-9+/]*[a-z])[A-Za-z0-9+/]{40,}={0,2}")),
    ("email", re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9\-]+(?:\.[A-Za-z0-9\-]+)+")),
    ("url", re.compile(r"(?i)\b(?:https?://|www\.)\S+|\b[a-z0-9\-]+\.(?:com|org|net|kh|io|info)\b(?:/\S*)?")),
    ("ip", re.compile(r"\b\d{1,3}(?:\.\d{1,3}){3}\b")),
    ("phone", re.compile(r"(?:\+|00)\d[\d \-]{7,}\d|\b0\d{1,2}[ \-]?\d{3}[ \-]?\d{3,4}\b")),
    ("handle", re.compile(r"(?<![A-Za-z0-9.])@[A-Za-z0-9_]{3,}")),
]
DIGIT_RUN = re.compile(r"\d[\d \-]{11,22}\d")
LONG_DIGITS = re.compile(r"\d{9,}")


def luhn(digits: str) -> bool:
    s, alt = 0, False
    for ch in reversed(digits):
        d = int(ch)
        if alt:
            d = d * 2 - 9 if d > 4 else d * 2
        s += d
        alt = not alt
    return s % 10 == 0


def hits(text: str) -> list[str]:
    """Rule names that match the text (Khmer digits read as ASCII digits); [] = clean."""
    t = text.translate(TO_ASCII_DIGITS)
    out = [name for name, rx in RULES if rx.search(t)]
    for m in DIGIT_RUN.finditer(t):
        d = re.sub(r"[ \-]", "", m.group(0))
        if 13 <= len(d) <= 19 and luhn(d):
            out.append("card_number")
            break
    if LONG_DIGITS.search(t):
        out.append("long_digits")
    return out
