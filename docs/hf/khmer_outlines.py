#!/usr/bin/env python3
"""Khmer labels of the docs images as SVG outlines (no font needed to view them).

    python3 -I docs/hf/khmer_outlines.py            # rewrite docs/hf/khmer-outlines.json
    python3 -I docs/hf/khmer_outlines.py --check    # exit 1 if the JSON would change

Needs uharfbuzz 0.53.3 and fonttools 4.61.0 (any venv; only for this one-time step: docs/hf/make_images.mjs
reads the JSON and needs neither). Font: brand/icons/fonts/KantumruyPro.ttf (Kantumruy Pro, SIL OFL 1.1,
licence in brand/icons/fonts/OFL-KantumruyPro.txt; see docs/ATTRIBUTION.md). HarfBuzz shapes each string
(Khmer needs shaping: subscripts, vowel order), then every glyph is drawn as a path. Rendered outlines in an
image are artwork, not font software: the font itself is not copied.

Coordinates: font units (1000 per em), y down, origin at the left end of the baseline. make_images.mjs scales
them with transform="translate(x y) scale(size / 1000)".
"""
import argparse
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(os.path.dirname(HERE))
FONT = os.path.join(REPO, "brand/icons/fonts/KantumruyPro.ttf")
OUT = os.path.join(HERE, "khmer-outlines.json")

# (text, weight): every Khmer string the images draw. Add one here, run this script, then make_images.mjs.
LABELS = [
    ("ខ្ញុំទៅផ្សារ", 600),   # nh tv psar: #1 (docs/ENGINE.md B-11, fixture m-eval-1)
    ("ញ៉ាំទៅផ្សារ", 400),     # its #2 in the same fixture
]


class PathPen:
    """Minimal pen: SVG path data, y flipped (font units are y up)."""

    def __init__(self, dx, dy):
        self.dx = dx
        self.dy = dy
        self.parts = []

    def _pt(self, x, y):
        return f"{round(x + self.dx, 1):g} {round(-(y + self.dy), 1):g}"

    def moveTo(self, p):
        self.parts.append("M" + self._pt(*p))

    def lineTo(self, p):
        self.parts.append("L" + self._pt(*p))

    def qCurveTo(self, *pts):
        # TrueType quadratic spline: implied on-curve points between consecutive off-curve points
        *offs, end = pts
        if end is None:
            raise ValueError("closed quadratic contour without on-curve points")
        for i, c in enumerate(offs):
            if i + 1 < len(offs):
                n = offs[i + 1]
                mid = ((c[0] + n[0]) / 2, (c[1] + n[1]) / 2)
                self.parts.append("Q" + self._pt(*c) + " " + self._pt(*mid))
            else:
                self.parts.append("Q" + self._pt(*c) + " " + self._pt(*end))

    def curveTo(self, *pts):
        *offs, end = pts
        if len(offs) == 2:
            self.parts.append("C" + self._pt(*offs[0]) + " " + self._pt(*offs[1]) + " " + self._pt(*end))
        else:
            raise ValueError("unexpected cubic segment")

    def closePath(self):
        self.parts.append("Z")

    def endPath(self):
        pass


def outlines():
    import uharfbuzz as hb

    with open(FONT, "rb") as f:
        blob = hb.Blob(f.read())
    face = hb.Face(blob)
    out = {"font": "Kantumruy Pro (brand/icons/fonts/KantumruyPro.ttf), SIL OFL 1.1", "unitsPerEm": face.upem,
           "labels": {}}
    for text, weight in LABELS:
        font = hb.Font(face)
        font.set_variations({"wght": weight})
        buf = hb.Buffer()
        buf.add_str(text)
        buf.guess_segment_properties()
        hb.shape(font, buf, {})
        x = 0
        parts = []
        for info, pos in zip(buf.glyph_infos, buf.glyph_positions):
            pen = PathPen(x + pos.x_offset, pos.y_offset)
            font.draw_glyph_with_pen(info.codepoint, pen)
            parts.extend(pen.parts)
            x += pos.x_advance
        ext = font.get_font_extents("ltr")
        out["labels"][f"{text}@{weight}"] = {
            "text": text, "weight": weight, "advance": x,
            "ascender": ext.ascender, "descender": ext.descender, "d": "".join(parts),
        }
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args()
    data = json.dumps(outlines(), ensure_ascii=False, indent=1) + "\n"
    if args.check:
        with open(OUT, encoding="utf-8") as f:
            same = f.read() == data
        print("khmer-outlines.json:", "same" if same else "DIFFERS")
        sys.exit(0 if same else 1)
    with open(OUT, "w", encoding="utf-8") as f:
        f.write(data)
    print("wrote", os.path.relpath(OUT, REPO), len(LABELS), "labels")


if __name__ == "__main__":
    main()
