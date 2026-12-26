"""Builds the 1200x630 preview image shown when a product link is shared."""
import io

from PIL import Image, ImageDraw, ImageFont

W, H = 1200, 630
BG = (10, 47, 71)
WHITE = (255, 255, 255)
MUTED = (160, 190, 208)

# grade -> (label, colour that reads well on the dark card, segments filled)
LEVELS = {
    "A": ("Low impact", (90, 209, 200), 1),
    "B": ("Low to moderate impact", (127, 207, 191), 2),
    "C": ("Moderate impact", (242, 196, 109), 3),
    "D": ("High impact", (242, 154, 107), 4),
    "F": ("Very high impact", (240, 123, 123), 5),
}


def level_for(grade):
    return LEVELS.get(grade)


def _font(size):
    try:
        return ImageFont.load_default(size=size)
    except Exception:
        return ImageFont.load_default()


def _wrap(draw, text, font, max_w, max_lines):
    words = (text or "").split()
    lines, cur = [], ""
    for w in words:
        trial = f"{cur} {w}".strip()
        if draw.textlength(trial, font=font) <= max_w:
            cur = trial
        else:
            if cur:
                lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    if len(lines) > max_lines:
        lines = lines[:max_lines]
        last = lines[-1]
        while last and draw.textlength(last + "...", font=font) > max_w:
            last = last[:-1]
        lines[-1] = last.rstrip() + "..."
    return lines


def make_card(name=None, brand=None, grade=None, detail=None):
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, 14, H], fill=(11, 111, 164))

    d.text((70, 52), "TRAWL", font=_font(34), fill=WHITE)
    lvl = level_for(grade) if name else None

    if not lvl:
        d.text((70, 190), "See what your seafood", font=_font(76), fill=WHITE)
        d.text((70, 280), "costs the ocean", font=_font(76), fill=(90, 209, 200))
        d.text((70, 420), "Scan a barcode to learn how it was caught", font=_font(34), fill=MUTED)
        d.text((70, 468), "and what that means for marine life.", font=_font(34), fill=MUTED)
        buf = io.BytesIO()
        img.save(buf, "PNG", optimize=True)
        return buf.getvalue()

    label, color, filled = lvl
    d.text((70, 130), "OCEAN IMPACT", font=_font(28), fill=MUTED)
    d.text((70, 168), label, font=_font(88), fill=color)

    x, y = 70, 290
    for i in range(5):
        d.rounded_rectangle([x + i * 112, y, x + i * 112 + 100, y + 18], radius=9,
                            fill=color if i < filled else (38, 78, 104))

    title_font = _font(54)
    for i, line in enumerate(_wrap(d, name, title_font, W - 140, 2)):
        d.text((70, 350 + i * 66), line, font=title_font, fill=WHITE)

    sub = " | ".join(p for p in (brand, detail) if p)
    if sub:
        sub_font = _font(30)
        d.text((70, 494), _wrap(d, sub, sub_font, W - 140, 1)[0], font=sub_font, fill=MUTED)

    d.text((70, 566), "AI-assisted estimate. Scan seafood barcodes with Trawl.", font=_font(26), fill=(120, 155, 176))
    buf = io.BytesIO()
    img.save(buf, "PNG", optimize=True)
    return buf.getvalue()
