"""Draw Tallee's logo (option "Tally marks") into every icon size the app ships.

Needs Pillow and fontTools (+brotli) and Inter SemiBold as a .woff2/.ttf:
    python3 -I tools/brand/make_icons.py path/to/Inter-SemiBold.woff2

Writes apps/tallee/src-tauri/icons/** (desktop, Android adaptive, iOS) and the
SVG sources in apps/tallee/brand/. Geometry is on Android's 108 dp adaptive
grid; launchers show the middle 72 dp, so the mark sits inside the 66 dp
safe circle.
"""
import os
import sys

from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ICONS = os.path.join(ROOT, "apps/tallee/src-tauri/icons")
BRAND = os.path.join(ROOT, "apps/tallee/brand")

GRAPHITE = "#16181C"
STROKE = "#E8EAED"
MINT = "#7FD6B0"
MINT_ON_LIGHT = "#2E8B66"

# The mark, in 108-unit adaptive-icon coordinates.
TALLY_X = (35.125, 46.375, 57.625, 68.875)  # 11.25 apart
TALLY_Y = (37, 71)
TALLY_W = 6
SLASH = ((29, 66), (76, 42))
SLASH_W = 7
VIEW = (18, 90)  # what a launcher mask shows

SS = 8  # supersampling


def hexrgb(h, a=255):
    h = h.lstrip("#")
    return tuple(int(h[i : i + 2], 16) for i in (0, 2, 4)) + (a,)


def draw_line(d, p, q, w, color, s):
    (x1, y1), (x2, y2) = [(x * s, y * s) for x, y in (p, q)]
    d.line([(x1, y1), (x2, y2)], fill=color, width=round(w * s))
    r = w * s / 2
    for x, y in ((x1, y1), (x2, y2)):
        d.ellipse([x - r, y - r, x + r, y + r], fill=color)


def mark(size, view=(0, 108), mono=False):
    """The foreground layer: transparent, `view` of the 108 grid mapped to size."""
    big = size * SS
    s = big / (view[1] - view[0])
    img = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    off = -view[0]

    def sh(p):
        return (p[0] + off, p[1] + off)

    for x in TALLY_X:
        draw_line(d, sh((x, TALLY_Y[0])), sh((x, TALLY_Y[1])), TALLY_W, hexrgb(STROKE), s)
    draw_line(d, sh(SLASH[0]), sh(SLASH[1]), SLASH_W, hexrgb(STROKE if mono else MINT), s)
    return img.resize((size, size), Image.LANCZOS)


def shape_mask(size, shape, margin=0.0):
    big = size * SS
    m = Image.new("L", (big, big), 0)
    d = ImageDraw.Draw(m)
    inset = big * margin
    box = [inset, inset, big - inset - 1, big - inset - 1]
    if shape == "circle":
        d.ellipse(box, fill=255)
    elif shape == "square":
        d.rectangle(box, fill=255)
    else:
        d.rounded_rectangle(box, radius=(big - 2 * inset) * 0.22, fill=255)
    return m.resize((size, size), Image.LANCZOS)


def full_icon(size, shape="rounded", margin=0.0):
    """Graphite tile with the mark, as a launcher shows it."""
    inner = round(size * (1 - 2 * margin))
    tile = Image.new("RGBA", (inner, inner), hexrgb(GRAPHITE))
    tile.alpha_composite(mark(inner, VIEW))
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(tile, (round(size * margin),) * 2)
    out.putalpha(Image.composite(out.getchannel("A"), Image.new("L", out.size, 0), shape_mask(size, shape, margin)))
    return out


def save(img, *parts):
    path = os.path.join(ICONS, *parts)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.save(path)


def android():
    for dpi, scale in (("mdpi", 1), ("hdpi", 1.5), ("xhdpi", 2), ("xxhdpi", 3), ("xxxhdpi", 4)):
        d = f"android/mipmap-{dpi}"
        save(mark(round(108 * scale)), d, "ic_launcher_foreground.png")
        save(mark(round(108 * scale), mono=True), d, "ic_launcher_monochrome.png")
        save(full_icon(round(48 * scale), "rounded", 0.04), d, "ic_launcher.png")
        save(full_icon(round(48 * scale), "circle", 0.04), d, "ic_launcher_round.png")
    with open(os.path.join(ICONS, "android/mipmap-anydpi-v26/ic_launcher.xml"), "w") as f:
        f.write(
            '<?xml version="1.0" encoding="utf-8"?>\n'
            '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
            '  <background android:drawable="@color/ic_launcher_background"/>\n'
            '  <foreground android:drawable="@mipmap/ic_launcher_foreground"/>\n'
            '  <monochrome android:drawable="@mipmap/ic_launcher_monochrome"/>\n'
            "</adaptive-icon>\n"
        )
    with open(os.path.join(ICONS, "android/values/ic_launcher_background.xml"), "w") as f:
        f.write(
            '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n'
            f'  <color name="ic_launcher_background">{GRAPHITE}</color>\n</resources>\n'
        )


def desktop():
    for name, px in (("32x32.png", 32), ("64x64.png", 64), ("128x128.png", 128), ("128x128@2x.png", 256), ("icon.png", 512)):
        save(full_icon(px, "rounded", 0.06), name)
    for px in (30, 44, 71, 89, 107, 142, 150, 284, 310):
        save(full_icon(px, "rounded", 0.06), f"Square{px}x{px}Logo.png")
    save(full_icon(50, "rounded", 0.06), "StoreLogo.png")
    big = full_icon(1024, "rounded", 0.06)
    big.save(os.path.join(ICONS, "icon.ico"), sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (256, 256)])
    big.save(os.path.join(ICONS, "icon.icns"))


def ios():
    # iOS masks the corners itself and rejects transparency.
    for f in sorted(os.listdir(os.path.join(ICONS, "ios"))):
        px = Image.open(os.path.join(ICONS, "ios", f)).size[0]
        save(full_icon(px, "square").convert("RGB"), "ios", f)


def svg_mark(view, bg, slash):
    lines = "".join(
        f'<line x1="{x}" y1="{TALLY_Y[0]}" x2="{x}" y2="{TALLY_Y[1]}"/>' for x in TALLY_X
    )
    (a, b), (c, d) = SLASH
    w = view[1] - view[0]
    rect = f'<rect x="{view[0]}" y="{view[0]}" width="{w}" height="{w}" fill="{bg}"/>' if bg else ""
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{view[0]} {view[0]} {w} {w}">{rect}'
        f'<g stroke="{STROKE}" stroke-width="{TALLY_W}" stroke-linecap="round">{lines}</g>'
        f'<line x1="{a}" y1="{b}" x2="{c}" y2="{d}" stroke="{slash}" stroke-width="{SLASH_W}" stroke-linecap="round"/></svg>\n'
    )


def wordmark(font_path, text_color, slash_color):
    """'tallee' in Inter SemiBold as outlines, with the mint slash through 'll'."""
    from fontTools.pens.boundsPen import BoundsPen
    from fontTools.pens.svgPathPen import SVGPathPen
    from fontTools.ttLib import TTFont

    font = TTFont(font_path)
    gs = font.getGlyphSet()
    cmap = font.getBestCmap()
    upm = font["head"].unitsPerEm
    tracking = -0.02 * upm
    x, paths, l_boxes = 0.0, [], []
    for i, ch in enumerate("tallee"):
        g = cmap[ord(ch)]
        pen = SVGPathPen(gs)
        gs[g].draw(pen)
        paths.append(f'<path transform="translate({x:.1f} 0)" d="{pen.getCommands()}"/>')
        if i in (2, 3):
            bp = BoundsPen(gs)
            gs[g].draw(bp)
            l_boxes.append((x + bp.bounds[0], x + bp.bounds[2]))
        x += gs[g].width + tracking
    width = x - tracking
    asc, desc = font["hhea"].ascent, font["hhea"].descent
    cap = font["OS/2"].sCapHeight if hasattr(font["OS/2"], "sCapHeight") else 0.73 * upm
    x0 = l_boxes[0][0] - 0.12 * (l_boxes[1][1] - l_boxes[0][0])
    x1 = l_boxes[1][1] + 0.12 * (l_boxes[1][1] - l_boxes[0][0])
    y0, y1 = 0.18 * cap, 0.62 * cap  # font units, y up
    sw = 0.09 * upm
    h = asc - desc
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width:.0f} {h}">'
        f'<g transform="translate(0 {asc}) scale(1 -1)">'
        f'<g fill="{text_color}">{"".join(paths)}</g>'
        f'<line x1="{x0:.0f}" y1="{y0:.0f}" x2="{x1:.0f}" y2="{y1:.0f}" stroke="{slash_color}" stroke-width="{sw:.0f}" stroke-linecap="round"/>'
        "</g></svg>\n"
    )


def brand(font_path):
    os.makedirs(BRAND, exist_ok=True)
    files = {
        "icon.svg": svg_mark(VIEW, GRAPHITE, MINT),
        "icon-foreground.svg": svg_mark((0, 108), None, MINT),
        "wordmark-on-dark.svg": wordmark(font_path, STROKE, MINT),
        "wordmark-on-light.svg": wordmark(font_path, GRAPHITE, MINT_ON_LIGHT),
    }
    for name, body in files.items():
        with open(os.path.join(BRAND, name), "w") as f:
            f.write(body)


if __name__ == "__main__":
    android()
    desktop()
    ios()
    brand(sys.argv[1])
