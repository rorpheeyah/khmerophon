#!/usr/bin/env python3
"""Khmerophon icon set generator.

Builds every icon file from one source: the hand-drawn kha (glyph path below) and the
"solid keyboard" mark (concept 20). Change the colour and run it again:

    pip install cairosvg pillow
    python3 build_icons.py --accent "#1D4ED8"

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

def write_android(root, accent):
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
    (res / "drawable/ic_launcher_monochrome.xml").write_text(
        f'<?xml version="1.0" encoding="utf-8"?>\n<!-- Khmerophon themed-icon layer: hand-drawn kha only (build_icons.py) -->\n'
        f'<vector {NS}\n    android:width="108dp" android:height="108dp"\n'
        f'    android:viewportWidth="108" android:viewportHeight="108">\n'
        f'    <group android:translateX="{54 - GLYPH_W * s / 2:.3f}" android:translateY="{54 - MONO_H / 2:.3f}" '
        f'android:scaleX="{s:.6f}" android:scaleY="{s:.6f}">\n'
        f'        <path android:fillColor="#FFFFFF" android:fillType="evenOdd" android:pathData="{GLYPH}" />\n'
        f'    </group>\n</vector>\n')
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


def preview(root, accent, inter_dir):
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
    S = Image.new("RGB", (1240, 760), (244, 244, 245))
    d = ImageDraw.Draw(S)
    lab = ImageFont.truetype(str(Path(inter_dir) / "Inter-Medium.otf"), 18)
    ink = (82, 82, 91)
    full = adaptive_svg(accent)
    items = [("Circle", masked(full, 160, "circle")), ("Squircle", masked(full, 160, "squircle")),
             ("Rounded square", masked(full, 160, "rounded")),
             ("Themed (monochrome)", masked(mono_svg("#1E3A8A", "#DBEAFE"), 160, "circle")),
             ("Dark themed", masked(mono_svg("#BFDBFE", "#1E293B"), 160, "circle"))]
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
    mark = raster(mono_svg("#18181B"), 220)
    S.paste(mark, (60, 500), mark)
    d.text((60, 714), "Single-colour mark (10)", font=lab, fill=ink)
    S.save(root / "preview.png")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--accent", default="#1D4ED8", help="background / key colour, #RRGGBB")
    ap.add_argument("--out", default=".", help="output folder")
    ap.add_argument("--inter-dir", default="fonts")
    ap.add_argument("--khmer-font", default="fonts/KantumruyPro.ttf")
    a = ap.parse_args()
    accent = a.accent.upper()
    root = Path(a.out)
    (root / "svg").mkdir(parents=True, exist_ok=True)
    (root / "svg/khmerophon-icon.svg").write_text(tile_svg(accent))
    (root / "svg/khmerophon-icon-square.svg").write_text(tile_svg(accent, radius=0))
    (root / "svg/khmerophon-mark.svg").write_text(
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {GLYPH_W} {GLYPH_H}">'
        f'<path fill="currentColor" fill-rule="evenodd" d="{GLYPH}"/></svg>')
    (root / "svg/ic_launcher_foreground.svg").write_text(adaptive_svg(accent, with_bg=False))
    write_android(root, accent)
    (root / "play").mkdir(exist_ok=True)
    png(tile_svg(accent, radius=0), root / "play/icon-512.png", 512)
    feature_graphic(root, accent, a.inter_dir, a.khmer_font)
    preview(root, accent, a.inter_dir)
    print("done:", root.resolve())


if __name__ == "__main__":
    main()
