#!/usr/bin/env python3
"""Khmerophon icon set generator.

Builds every icon file from one source: the hand-drawn kha (glyph path below) and the
"solid keyboard" mark (concept 20). Change the colour and run it again:

    pip install cairosvg pillow
    python3 build_icons.py --accent "#1D4ED8"
    python3 build_icons.py --themed keyboard      # Android themed icon uses logo 20 instead of the letter

The one-colour logo (MONO20 below) is precomputed. After redrawing the letter, rebuild it with
    pip install shapely svgpathtools && python3 build_icons.py --rebuild-mono

Fonts (feature graphic only): Inter Bold/Medium and Kantumruy Pro. Pass --inter-dir and
--khmer-font if they are not at the default paths.
"""
import argparse, re
from pathlib import Path

# ---- source geometry --------------------------------------------------------------------
GLYPH = "M542.5 1678.9C463.9 1673.1 400.4 1658.3 334.5 1630.3C253.1 1595.7 182.8 1534.8 127.5 1451C64.8 1356.2 23.3 1232.9 11.6 1107.3C9.3 1082.7 7.7 1045.9 8.4 1032.5C9 1019 11.9 1002.6 15.7 990.6C19 980.1 27.6 961.8 33.5 953C46.8 933 72.3 923 95.8 928.5C103.6 930.4 109.8 933.5 122.5 942C202.3 995.5 285.6 1028.8 369.7 1041C418 1047.9 475.2 1047.7 526 1040.4C605.3 1029 687.2 1001.8 779 956.4C806.2 943 820.9 935 840.8 922.8C920.2 874.3 994.9 801.8 1035.8 733.3C1044.4 719 1057.5 692.1 1062.4 678.9C1076.7 640.1 1080.7 606.4 1076.1 564.5C1064 456.2 1020.7 363.9 947.5 290.4C892.3 234.8 824.7 195.3 743.3 171C657.5 145.2 561.5 142.4 468 162.9C412.4 175.1 364.2 195.4 320.5 225.1C288.2 247 254.8 280.4 234.5 311C208.4 350.3 192.9 392.3 187.4 438.5C184.6 462.6 185.9 502.5 190.4 527.6C192.4 538.9 197.6 559.7 201.2 571C208 592.1 218.9 610.6 234.3 626.6C267.2 661 315.6 680.1 370.5 680.1C408.9 680.2 442.5 671.6 471 654.5C476.1 651.4 476.9 650.3 482.1 640.3C504.5 597.4 509.7 556.6 497.3 520C491.2 501.8 477.9 480.6 462.5 464.2C458.4 459.8 455 456 455 455.7C455 454.8 466 449.1 478.5 443.6C537.4 417.4 586.2 423.2 621.8 460.4C639.4 478.9 649.1 497.9 655.1 525.9C658.1 539.8 658.8 571.9 656.6 589C651.3 628.8 635.9 669.2 614.4 699.1C599.1 720.4 571.6 744.8 544.1 761.4C501.8 787.1 445 804.2 386 809.1C366 810.8 322.9 809.7 306.5 807.2C241.4 797.1 187 770.4 143 726.9C34.8 620.1 11.8 433 88.1 280.7C110.3 236.4 142.9 193.8 183.3 156.1C251.8 92.3 329 52.1 424.8 30.4C648.7 -20.4 836.9 15.5 989.5 138.1C1031.7 172 1077.4 219.1 1109.2 261.5C1160.5 330 1196.1 413.5 1217.4 515.5C1231.6 583.4 1239 648.8 1245.2 759.5C1247.2 795.8 1246.9 910.9 1244.7 942.5C1239.8 1011.5 1233.7 1059.3 1222.4 1116.5C1184.4 1308.4 1106 1456.3 992 1551.1C886.8 1638.6 755.5 1680.5 588 1679.8C569 1679.8 548.5 1679.4 542.5 1678.9ZM628 1561C712.2 1553.2 795.4 1525.4 870.6 1479.9C908.2 1457.3 939.6 1430 968.6 1395C1052.5 1293.6 1107.5 1131.8 1117.1 958.2C1119.1 922.2 1116.8 836 1113.9 836C1113.5 836 1110.4 840.8 1107 846.6C1041.2 959.5 911.6 1059.2 750.1 1121.2C658.4 1156.3 560.5 1177.8 472.7 1182.1C373.4 1186.9 261.5 1161.9 157.2 1111.5L142 1104.1L142.6 1108.3C159.5 1227.5 200.1 1334.7 257.4 1411.3C308.4 1479.4 369.9 1520.3 460.4 1546.1C491.2 1554.8 518.4 1559.2 562.5 1562.4C571.4 1563.1 616.1 1562.1 628 1561Z"                       # your kha, viewBox 0 0 1255 1688 (traced from the drawing)
GLYPH_W, GLYPH_H = 1255, 1688
GLYPH_OUTER = re.findall(r"M[^M]*", GLYPH)[0]   # outer outline only (fills the lower loop)

# mark 20 on a 280 x 280 tile
KEYBOARD = ("M64 144 H216 A34 34 0 0 1 250 178 V216 A34 34 0 0 1 216 250 H64 "
            "A34 34 0 0 1 30 216 V178 A34 34 0 0 1 64 144 Z")
def _sq(x, y, s=26, r=7):
    return (f"M{x+r} {y} H{x+s-r} A{r} {r} 0 0 1 {x+s} {y+r} V{y+s-r} A{r} {r} 0 0 1 {x+s-r} {y+s} "
            f"H{x+r} A{r} {r} 0 0 1 {x} {y+s-r} V{y+r} A{r} {r} 0 0 1 {x+r} {y} Z")
KEYS = "".join(_sq(x, 192) for x in (87, 127, 167))
TILE_RADIUS = 64
G_H = 140                                  # glyph height on the tile
G_S = G_H / GLYPH_H
G_X = 140 - GLYPH_W * G_S / 2
G_Y = 96 - G_H / 2
RING = 12 / G_S                            # 6 px knockout ring where the letter dips into the keyboard

# adaptive icon: 280-unit content -> 108 dp canvas, inside the 66 dp safe circle
FG_S = 0.23
FG_TX, FG_TY = 54 - 140 * FG_S, 54 - 138 * FG_S
MONO_H = 48                                # monochrome glyph height in dp

# logo 20 in one colour (280-unit space): keyboard minus keys minus a 6-unit gap around the letter, plus the letter
MONO20 = "M133.29 165.27L140.1 165.26 143.01 165.09 145.82 164.8 148.87 164.34 151.49 163.8 154.34 163.06 156.78 162.27 159.13 161.36 161.41 160.34 163.61 159.2 165.99 157.77 168.03 156.37 170.23 154.65 172.21 152.89 174.1 151.01 175.9 148.99 177.6 146.85 179.21 144.57 180.73 142.17 182.15 139.64 183.47 136.99 184.7 134.22 185.83 131.33 186.86 128.32 187.79 125.2 188.61 121.96 189.34 118.6 189.97 115.15 190.46 111.75 191.19 104.17 191.34 96.73 191.23 88.99 190.5 79.13 190.07 75.43 189.5 71.75 188.85 68.39 188.18 65.57 187.33 62.53 186.46 59.95 185.5 57.48 184.44 55.12 183.28 52.87 181.86 50.46 180.31 48.18 178.41 45.74 176.23 43.28 173.89 40.88 171.47 38.66 169.26 36.85 166.67 34.97 164.26 33.44 161.52 31.93 158.98 30.73 156.38 29.68 153.72 28.79 150.99 28.06 148.2 27.48 145.34 27.06 142.42 26.79 137.75 26.68 132.58 26.98 127.59 27.65 122.16 28.76 117.9 30.03 114.22 31.5 110.77 33.28 107.5 35.39 104.15 38.05 101 41.12 98.25 44.43 96.15 47.64 95.26 49.28 94.38 51.2 93.07 54.8 92.52 56.79 92.1 58.81 91.61 62.86 91.56 65.88 91.76 68.87 92.29 72.12 93.04 74.95 94.04 77.67 95.29 80.25 96.78 82.67 98.52 84.91 100.53 86.96 102.52 88.59 104.67 89.98 107.26 91.26 109.73 92.13 112.69 92.83 114.75 93.08 118.07 93.17 120.32 93.07 123.08 92.71 125.43 92.22 127.99 91.47 130.39 90.55 132.31 89.6 134.22 88.41 135.86 87.16 137.57 85.57 138.75 84.2 139.76 82.67 140.65 80.95 141.51 78.78 142.13 76.5 142.44 74.57 142.52 72.51 142.33 69.85 141.71 67.62 141.34 66.74 140.73 65.67 139.3 63.95 137.83 62.78 137.04 62.33 135.94 61.87 134.76 61.58 133.85 61.47 132.57 61.48 131.57 61.59 130.19 61.88 128.75 62.34 126.8 63.18 125.69 63.8 127.39 65.79 128.61 67.75 129.29 69.41 129.7 71.47 129.69 73.61 129.5 74.87 129.17 76.15 128.57 77.78 127.94 79.11 127.4 80 127.02 80.28 125.66 81 124.52 81.47 122.06 82.12 120.41 82.34 119.04 82.4 116.23 82.25 113.59 81.69 112.35 81.26 110.89 80.59 108.77 79.22 107.83 78.41 106.95 77.49 105.83 75.96 104.86 73.97 104.06 71.23 103.62 68.89 103.4 66.21 103.43 63.21 103.75 60.75 104.35 58.24 105.1 56.12 106.21 53.78 107.57 51.55 108.91 49.8 110.72 47.84 112.72 46.03 114.8 44.49 117.26 43 120.73 41.36 122.56 40.68 124.79 40 129.1 39.06 133.78 38.5 138.43 38.41 142.68 38.73 146.82 39.45 150.94 40.6 155.07 42.2 158.6 44 161.88 46.1 165.14 48.74 168.11 51.76 169.37 53.26 170.72 55.08 172.75 58.36 173.64 60.08 174.55 62.15 175.65 65.23 176.42 68.11 177.03 71.45 177.34 74.5 177.29 77.04 176.98 79.19 176.3 81.67 175.38 83.9 174 86.58 172.22 89.3 170.06 92.03 167.34 94.94 164.32 97.71 161.36 100.07 158.26 102.18 155.09 104.04 151.21 105.98 147.57 107.63 144.04 109.04 140.6 110.21 137.24 111.16 133.95 111.89 130.95 112.38 127.68 112.68 123.37 112.73 119.53 112.46 115.85 111.85 112.18 110.9 108.54 109.64 105.22 108.2 101.35 106.15 97.12 103.51 96.37 103.15 95.58 102.94 94.59 102.89 93.62 103.03 92.7 103.36 91.86 103.86 91.14 104.52 90.73 105.04 90.14 106.08 89.45 107.63 88.95 109.36 88.67 111.32 88.65 113.17 88.81 116.44 89.1 119.53 89.53 122.57 90.1 125.58 90.88 128.87 91.72 131.78 92.69 134.62 93.77 137.37 94.83 139.75 96.13 142.32 97.37 144.51 98.93 146.93 100.36 148.93 101.87 150.81 103.44 152.57 105.09 154.21 106.8 155.73 108.57 157.13 110.41 158.4 112.31 159.55 113.98 160.43 116 161.34 118.42 162.29 120.85 163.09 123.31 163.77 128.11 164.71ZM139.59 155.5L134.98 155.6 131.93 155.34 128.17 154.74 124.74 153.81 121.17 152.48 117.97 150.87 115.34 149.15 112.72 146.93 110.33 144.35 108.12 141.37 106.23 138.25 104.41 134.55 102.83 130.55 101.5 126.31 100.52 122.19 99.73 117.57 102.58 118.93 105.15 120.01 107.74 120.98 110.33 121.81 112.93 122.52 115.85 123.17 118.43 123.6 120.97 123.9 123.48 124.06 125.95 124.08 131.18 123.71 136.93 122.81 142.77 121.43 146.01 120.46 148.9 119.47 151.9 118.3 154.94 116.98 157.55 115.71 160.37 114.19 163.07 112.58 165.64 110.87 168.08 109.08 170.36 107.22 172.49 105.29 174.25 103.51 176.07 101.46 177.55 99.58 180.34 95.34 180.53 96.87 180.65 100.35 180.65 104.13 180.54 106.57 179.88 112.69 178.79 118.6 177.28 124.24 176.32 127.08 175.38 129.52 174.22 132.15 173.11 134.38 171.77 136.76 170.5 138.74 169.16 140.6 167.85 142.22 166.27 143.94 164.86 145.29 163.38 146.53 161.81 147.68 158.12 149.91 156.05 150.97 153.62 152.06 151.47 152.9 148.97 153.72 146.45 154.4 144.22 154.88 141.97 155.25ZM62.5 144.03L59.52 144.3 56.57 144.82 53.68 145.6 50.87 146.64 48.17 147.91 45.58 149.42 43.14 151.15 40.86 153.09 38.76 155.22 36.85 157.53 35.15 160 33.68 162.61 32.45 165.34 31.45 168.16 30.82 170.57 30.3 173.52 30.09 175.51 30 178 30 216.5 30.3 220.48 31.05 224.4 32.09 227.73 33.68 231.39 35.42 234.42 37.78 237.64 40.14 240.22 43.14 242.85 46.43 245.11 49.51 246.76 53.21 248.24 56.57 249.18 60.02 249.77 63.5 250 216 250 218.99 249.87 221.47 249.56 223.43 249.18 225.84 248.55 227.73 247.91 229.59 247.17 231.83 246.09 233.57 245.11 235.66 243.74 237.64 242.22 239.14 240.91 240.91 239.14 242.22 237.64 244.58 234.42 245.61 232.71 246.76 230.49 248.08 227.26 248.95 224.4 249.63 220.97 249.97 217.5 250 177.5 249.82 174.51 249.38 171.55 248.4 167.68 246.97 163.96 245.11 160.43 242.85 157.14 240.22 154.14 237.25 151.46 234 149.15 230.49 147.24 227.26 145.92 224.4 145.05 221.47 144.44 218.49 144.09 216 144 186.6 144 184.58 147.34 182.21 150.7 179.81 153.64 177.27 156.35 174.56 158.84 171.58 161.2 168.63 163.2 165.31 165.1 162.07 166.63 158.45 168.04 154.96 169.11 151.05 170.03 147.31 170.66 143.12 171.1 139.12 171.3 134.33 171.3 130.98 171.1 127.2 170.65 123.6 170 120.15 169.14 116.74 168.06 113.33 166.73 110.65 165.47 107.8 163.85 105.29 162.16 102.68 160.11 100.41 158.04 98.03 155.54 95.83 152.89 93.76 150 91.88 147.01 90.24 144ZM93.41 192.03L106 192 107.18 192.1 108.61 192.5 109.92 193.2 111.05 194.16 111.96 195.33 112.69 196.95 112.99 198.7 112.97 211.59 112.6 213.33 111.96 214.67 111.05 215.84 109.67 216.96 108.05 217.69 106.3 217.99 93.41 217.97 91.67 217.6 90.33 216.96 89.16 216.05 88.04 214.67 87.31 213.05 87.01 211.3 87 199 87.1 197.82 87.31 196.95 87.75 195.85 88.37 194.84 89.16 193.95 90.08 193.2 91.12 192.62 92.24 192.23ZM133.11 192.06L146 192 147.18 192.1 148.61 192.5 149.92 193.2 151.05 194.16 151.96 195.33 152.69 196.95 152.99 198.7 152.97 211.59 152.69 213.05 151.96 214.67 151.05 215.84 149.67 216.96 148.05 217.69 146.3 217.99 133.41 217.97 131.95 217.69 130.33 216.96 129.16 216.05 128.04 214.67 127.31 213.05 127.01 211.3 127 199 127.23 197.24 127.62 196.12 128.2 195.08 128.95 194.16 129.84 193.37 130.85 192.75 131.95 192.31ZM173.11 192.06L186 192 187.18 192.1 188.61 192.5 189.92 193.2 191.05 194.16 191.96 195.33 192.69 196.95 192.99 198.7 192.97 211.59 192.69 213.05 191.96 214.67 191.05 215.84 189.67 216.96 188.05 217.69 186.3 217.99 173.41 217.97 171.95 217.69 170.33 216.96 169.16 216.05 168.04 214.67 167.31 213.05 167.01 211.3 167 199 167.23 197.24 167.62 196.12 168.2 195.08 168.95 194.16 169.84 193.37 170.85 192.75 171.95 192.31Z"
MONO20_BOX = (30, 26, 220, 224)            # tight viewBox: x y w h


def rebuild_mono20(gap=6.0):
    """Recompute MONO20 from GLYPH and the keyboard shapes (needs shapely + svgpathtools)."""
    from shapely.geometry import Polygon
    from shapely.ops import unary_union
    from shapely import affinity
    from svgpathtools import parse_path
    def rings(d, step):
        out = []
        for sub in re.findall(r"M[^M]*", d):
            pts = []
            for seg in parse_path(sub):
                n = max(2, int(seg.length() / step) + 1)
                pts += [seg.point(i / n) for i in range(n)]
            out.append([(z.real, z.imag) for z in pts])
        return out
    r = rings(GLYPH, 4.0)
    outer, inner = Polygon(r[0]), Polygon(r[1])
    t = lambda g: affinity.translate(affinity.scale(g, G_S, G_S, origin=(0, 0)), G_X, G_Y)
    glyph, silhouette = t(outer.difference(inner)), t(outer)
    kb = Polygon(rings(KEYBOARD, 0.5)[0])
    keys = unary_union([Polygon(rings(_sq(x, 192), 0.3)[0]) for x in (87, 127, 167)])
    mono = unary_union([kb.difference(keys).difference(silhouette.buffer(gap, quad_segs=16, join_style="round")), glyph]).simplify(0.06)
    f = lambda v: f"{v:.2f}".rstrip("0").rstrip(".")
    parts = []
    for poly in getattr(mono, "geoms", [mono]):
        for ring in [poly.exterior, *poly.interiors]:
            c = list(ring.coords)[:-1]
            parts.append(f"M{f(c[0][0])} {f(c[0][1])}L" + " ".join(f"{f(x)} {f(y)}" for x, y in c[1:]) + "Z")
    return "".join(parts)


def mono20_svg(color="currentColor"):
    x, y, w, h = MONO20_BOX
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{x} {y} {w} {h}">'
            f'<path fill="{color}" fill-rule="evenodd" d="{MONO20}"/></svg>')


def mark10_svg(color="currentColor"):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {GLYPH_W} {GLYPH_H}">'
            f'<path fill="{color}" fill-rule="evenodd" d="{GLYPH}"/></svg>')


def content_svg(accent):
    """Mark 20 without its tile, in 280-unit space."""
    return (f'<path fill="#FFFFFF" d="{KEYBOARD}"/>'
            f'<path fill="{accent}" d="{KEYS}"/>'
            f'<g transform="translate({G_X:.3f} {G_Y:.3f}) scale({G_S:.6f})">'
            f'<path fill="{accent}" stroke="{accent}" stroke-width="{RING:.1f}" stroke-linejoin="round" d="{GLYPH_OUTER}"/>'
            f'<path fill="#FFFFFF" fill-rule="evenodd" d="{GLYPH}"/></g>')


def tile_svg(accent, radius=TILE_RADIUS, size=None):
    wh = f' width="{size}" height="{size}"' if size else ""
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 280 280"{wh}>'
            f'<rect width="280" height="280" rx="{radius}" fill="{accent}"/>{content_svg(accent)}</svg>')


def content_only_svg(accent, size):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 280 280" width="{size}" height="{size}">{content_svg(accent)}</svg>'


def adaptive_svg(accent, with_bg=True):
    bg = f'<rect width="108" height="108" fill="{accent}"/>' if with_bg else ""
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108">{bg}'
            f'<g transform="translate({FG_TX:.3f} {FG_TY:.3f}) scale({FG_S})">{content_svg(accent)}</g></svg>')


def mono20_adaptive_svg(color="#FFFFFF", bg=None):
    b = f'<rect width="108" height="108" fill="{bg}"/>' if bg else ""
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108">{b}'
            f'<g transform="translate({FG_TX:.3f} {FG_TY:.3f}) scale({FG_S})"><path fill="{color}" fill-rule="evenodd" d="{MONO20}"/></g></svg>')


def mono_svg(color="#FFFFFF", bg=None):
    s = MONO_H / GLYPH_H
    x, y = 54 - GLYPH_W * s / 2, 54 - MONO_H / 2
    b = f'<rect width="108" height="108" fill="{bg}"/>' if bg else ""
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108">{b}'
            f'<g transform="translate({x:.3f} {y:.3f}) scale({s:.6f})"><path fill="{color}" fill-rule="evenodd" d="{GLYPH}"/></g></svg>')


# ---- Android resources ------------------------------------------------------------------
def vd_content(accent, indent="        "):
    i = indent
    return (f'{i}<path android:fillColor="#FFFFFF" android:pathData="{KEYBOARD}" />\n'
            f'{i}<path android:fillColor="{accent}" android:pathData="{KEYS}" />\n'
            f'{i}<group android:translateX="{G_X:.3f}" android:translateY="{G_Y:.3f}" android:scaleX="{G_S:.6f}" android:scaleY="{G_S:.6f}">\n'
            f'{i}    <path android:fillColor="{accent}" android:strokeColor="{accent}" android:strokeWidth="{RING:.1f}" '
            f'android:strokeLineJoin="round" android:pathData="{GLYPH_OUTER}" />\n'
            f'{i}    <path android:fillColor="#FFFFFF" android:fillType="evenOdd" android:pathData="{GLYPH}" />\n'
            f'{i}</group>\n')

NS = 'xmlns:android="http://schemas.android.com/apk/res/android"'

def write_android(root, accent, themed="letter"):
    res = root / "android/app/src/main/res"
    for sub in ("drawable", "mipmap-anydpi-v26"):
        (res / sub).mkdir(parents=True, exist_ok=True)
    adaptive = (f'<?xml version="1.0" encoding="utf-8"?>\n<!-- Khmerophon adaptive icon (build_icons.py) -->\n'
                f'<adaptive-icon {NS}>\n'
                '    <background android:drawable="@drawable/ic_launcher_background" />\n'
                '    <foreground android:drawable="@drawable/ic_launcher_foreground" />\n'
                '    <monochrome android:drawable="@drawable/ic_launcher_monochrome" />\n'
                '</adaptive-icon>\n')
    (res / "mipmap-anydpi-v26/ic_launcher.xml").write_text(adaptive)
    (res / "mipmap-anydpi-v26/ic_launcher_round.xml").write_text(adaptive)
    (res / "drawable/ic_launcher_background.xml").write_text(
        f'<?xml version="1.0" encoding="utf-8"?>\n<!-- Khmerophon icon background (build_icons.py) -->\n'
        f'<shape {NS} android:shape="rectangle">\n    <solid android:color="{accent}" />\n</shape>\n')
    (res / "drawable/ic_launcher_foreground.xml").write_text(
        f'<?xml version="1.0" encoding="utf-8"?>\n<!-- Khmerophon icon foreground: keyboard + hand-drawn kha (build_icons.py) -->\n'
        f'<vector {NS}\n    android:width="108dp" android:height="108dp"\n'
        f'    android:viewportWidth="108" android:viewportHeight="108">\n'
        f'    <group android:translateX="{FG_TX:.3f}" android:translateY="{FG_TY:.3f}" android:scaleX="{FG_S}" android:scaleY="{FG_S}">\n'
        f'{vd_content(accent)}    </group>\n</vector>\n')
    s = MONO_H / GLYPH_H
    if themed == "keyboard":                # logo 20 in one colour, same size and place as the full-colour foreground
        mono = (f'<!-- Khmerophon themed-icon layer: logo 20 in one colour (build_icons.py, themed = keyboard) -->\n'
                f'<vector {NS}\n    android:width="108dp" android:height="108dp"\n'
                f'    android:viewportWidth="108" android:viewportHeight="108">\n'
                f'    <group android:translateX="{FG_TX:.3f}" android:translateY="{FG_TY:.3f}" android:scaleX="{FG_S}" android:scaleY="{FG_S}">\n'
                f'        <path android:fillColor="#FFFFFF" android:fillType="evenOdd" android:pathData="{MONO20}" />\n'
                f'    </group>\n</vector>\n')
    else:                                   # mark 10: the letter alone
        mono = (f'<!-- Khmerophon themed-icon layer: hand-drawn kha only (build_icons.py) -->\n'
                f'<vector {NS}\n    android:width="108dp" android:height="108dp"\n'
                f'    android:viewportWidth="108" android:viewportHeight="108">\n'
                f'    <group android:translateX="{54 - GLYPH_W * s / 2:.3f}" android:translateY="{54 - MONO_H / 2:.3f}" '
                f'android:scaleX="{s:.6f}" android:scaleY="{s:.6f}">\n'
                f'        <path android:fillColor="#FFFFFF" android:fillType="evenOdd" android:pathData="{GLYPH}" />\n'
                f'    </group>\n</vector>\n')
    (res / "drawable/ic_launcher_monochrome.xml").write_text('<?xml version="1.0" encoding="utf-8"?>\n' + mono)
    (res / "drawable/logo_mark.xml").write_text(
        f'<?xml version="1.0" encoding="utf-8"?>\n<!-- Khmerophon logo shown in the app (build_icons.py) -->\n'
        f'<vector {NS}\n    android:width="60dp" android:height="60dp"\n'
        f'    android:viewportWidth="280" android:viewportHeight="280">\n'
        f'    <path android:fillColor="{accent}" android:pathData="M64 0 H216 A64 64 0 0 1 280 64 V216 A64 64 0 0 1 216 280 '
        f'H64 A64 64 0 0 1 0 216 V64 A64 64 0 0 1 64 0 Z" />\n'
        f'{vd_content(accent, "    ")}</vector>\n')


# ---- raster -----------------------------------------------------------------------------
def png(svg, out, w, h=None):
    import cairosvg
    cairosvg.svg2png(bytestring=svg.encode(), write_to=str(out), output_width=w, output_height=h or w)


def feature_graphic(root, accent, inter_dir, khmer_font):
    from PIL import Image, ImageDraw, ImageFont
    import io, cairosvg
    W, H = 1024, 500
    rgb = tuple(int(accent[i:i + 2], 16) for i in (1, 3, 5))
    img = Image.new("RGB", (W, H), rgb)
    mark = Image.open(io.BytesIO(cairosvg.svg2png(bytestring=content_only_svg(accent, 360).encode()))).convert("RGBA")
    img.paste(mark, (96, (H - 360) // 2), mark)
    d = ImageDraw.Draw(img)
    x, right = 470, W - 64
    size = 92
    while True:                                   # fit the name between the mark and the right margin
        title = ImageFont.truetype(str(Path(inter_dir) / "Inter-Bold.otf"), size)
        if d.textlength("Khmerophon", font=title) <= right - x or size <= 48:
            break
        size -= 2
    latin = ImageFont.truetype(str(Path(inter_dir) / "Inter-Medium.otf"), 40)
    khmer = ImageFont.truetype(str(khmer_font), 40, layout_engine=ImageFont.Layout.RAQM)
    try:
        khmer.set_variation_by_axes([500])
    except Exception:
        pass
    soft = tuple(round(255 * 0.82 + c * 0.18) for c in rgb)
    d.text((x, 246), "Khmerophon", font=title, fill=(255, 255, 255), anchor="ls")
    lead = "Sing Khmer \u2192 "
    d.text((x, 316), lead, font=latin, fill=soft, anchor="ls")
    d.text((x + d.textlength(lead, font=latin), 316), "\u1781\u17d2\u1798\u17c2\u179a", font=khmer, fill=soft, anchor="ls")
    (root / "play").mkdir(exist_ok=True)
    img.save(root / "play/feature-graphic-1024x500.png")


def preview(root, accent, inter_dir, themed="letter"):
    from PIL import Image, ImageDraw, ImageFont
    import io, cairosvg
    def raster(svg, size):
        return Image.open(io.BytesIO(cairosvg.svg2png(bytestring=svg.encode(), output_width=size, output_height=size))).convert("RGBA")
    def masked(svg, size, shape):
        full = raster(svg, int(size * 1.5))                 # 108 dp canvas -> 72 dp visible
        o = (full.width - size) // 2
        icon = full.crop((o, o, o + size, o + size))
        m = Image.new("L", (size, size), 0); md = ImageDraw.Draw(m)
        if shape == "circle":
            md.ellipse((0, 0, size - 1, size - 1), fill=255)
        elif shape == "rounded":
            md.rounded_rectangle((0, 0, size - 1, size - 1), radius=size * 0.22, fill=255)
        else:                                               # squircle
            r = size / 2
            pts = []
            for k in range(360):
                import math
                t = math.radians(k)
                c, s = math.cos(t), math.sin(t)
                pts.append((r + r * (abs(c) ** 0.5) * (1 if c >= 0 else -1), r + r * (abs(s) ** 0.5) * (1 if s >= 0 else -1)))
            md.polygon(pts, fill=255)
        icon.putalpha(m)
        return icon
    S = Image.new("RGB", (1240, 800), (244, 244, 245))
    d = ImageDraw.Draw(S)
    lab = ImageFont.truetype(str(Path(inter_dir) / "Inter-Medium.otf"), 18)
    ink = (82, 82, 91)
    full = adaptive_svg(accent)
    themed_svg = mono20_adaptive_svg if themed == "keyboard" else mono_svg
    items = [("Circle", masked(full, 160, "circle")), ("Squircle", masked(full, 160, "squircle")),
             ("Rounded square", masked(full, 160, "rounded")),
             ("Themed (monochrome)", masked(themed_svg("#1E3A8A", "#DBEAFE"), 160, "circle")),
             ("Dark themed", masked(themed_svg("#BFDBFE", "#1E293B"), 160, "circle"))]
    for i, (name, im) in enumerate(items):
        x = 60 + i * 230
        S.paste(im, (x, 70), im)
        d.text((x, 252), name, font=lab, fill=ink)
    smalls = [masked(full, n, "circle") for n in (96, 64, 48, 32)]
    x = 60
    for im in smalls:
        S.paste(im, (x, 330 + (96 - im.height)), im)
        x += im.width + 28
    d.text((60, 446), "Launcher sizes: 96, 64, 48, 32 px", font=lab, fill=ink)
    play = raster(tile_svg(accent, radius=0), 160)
    m = Image.new("L", (160, 160), 0); ImageDraw.Draw(m).rounded_rectangle((0, 0, 159, 159), radius=32, fill=255)
    play.putalpha(m)
    S.paste(play, (500, 300), play)
    d.text((500, 476), "Play Store icon", font=lab, fill=ink)
    fg = Image.open(root / "play/feature-graphic-1024x500.png").resize((480, 234))
    S.paste(fg, (700, 300))
    d.text((700, 552), "Feature graphic", font=lab, fill=ink)
    def plate(svg, bg, x, y, size=140):
        p = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        m = Image.new("L", (size, size), 0); ImageDraw.Draw(m).rounded_rectangle((0, 0, size - 1, size - 1), radius=20, fill=255)
        p.paste(Image.new("RGBA", (size, size), bg), (0, 0), m)
        art = Image.open(io.BytesIO(cairosvg.svg2png(bytestring=svg.encode(), output_height=int(size * 0.66)))).convert("RGBA")
        p.paste(art, ((size - art.width) // 2, (size - art.height) // 2), art)
        S.paste(p, (x, y), p)
    plate(mono20_svg("#18181B"), (255, 255, 255, 255), 60, 590)
    plate(mono20_svg("#FFFFFF"), (24, 24, 27, 255), 224, 590)
    plate(mark10_svg("#18181B"), (255, 255, 255, 255), 388, 590)
    plate(mark10_svg("#FFFFFF"), (24, 24, 27, 255), 552, 590)
    d.text((60, 750), "One colour: logo 20 and mark 10", font=lab, fill=ink)
    S.save(root / "preview.png")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--accent", default="#1D4ED8", help="background / key colour, #RRGGBB")
    ap.add_argument("--out", default=".", help="output folder")
    ap.add_argument("--inter-dir", default="fonts")
    ap.add_argument("--khmer-font", default="fonts/KantumruyPro.ttf")
    ap.add_argument("--themed", choices=("letter", "keyboard"), default="letter",
                    help="Android themed icon: the letter alone (mark 10) or the keyboard logo (20) in one colour")
    ap.add_argument("--rebuild-mono", action="store_true", help="recompute the one-colour logo from GLYPH (after redrawing)")
    a = ap.parse_args()
    accent = a.accent.upper()
    global MONO20
    if a.rebuild_mono:
        MONO20 = rebuild_mono20()
        me = Path(__file__)
        me.write_text(re.sub(r'MONO20 = "[^"]*"', lambda m: f'MONO20 = "{MONO20}"', me.read_text(), count=1))
        print("MONO20 rebuilt and saved in build_icons.py:", len(MONO20), "chars")
    root = Path(a.out)
    (root / "svg").mkdir(parents=True, exist_ok=True)
    (root / "svg/khmerophon-icon.svg").write_text(tile_svg(accent))
    (root / "svg/khmerophon-icon-square.svg").write_text(tile_svg(accent, radius=0))
    (root / "svg/khmerophon-mark.svg").write_text(mark10_svg())
    (root / "svg/khmerophon-icon-mono.svg").write_text(mono20_svg())
    (root / "png").mkdir(exist_ok=True)
    for name, svg in (("khmerophon-icon-mono", mono20_svg), ("khmerophon-mark", mark10_svg)):
        png(svg("#000000"), root / f"png/{name}-black.png", 1024, 1024 * (224 if "icon" in name else GLYPH_H) // (220 if "icon" in name else GLYPH_W))
        png(svg("#FFFFFF"), root / f"png/{name}-white.png", 1024, 1024 * (224 if "icon" in name else GLYPH_H) // (220 if "icon" in name else GLYPH_W))
    (root / "svg/ic_launcher_foreground.svg").write_text(adaptive_svg(accent, with_bg=False))
    write_android(root, accent, a.themed)
    (root / "play").mkdir(exist_ok=True)
    png(tile_svg(accent, radius=0), root / "play/icon-512.png", 512)
    feature_graphic(root, accent, a.inter_dir, a.khmer_font)
    preview(root, accent, a.inter_dir, a.themed)
    print("done:", root.resolve())


if __name__ == "__main__":
    main()
