"""Draw bigSity's app icons into bigSity-food/app/icons/.

- Phone home screen + install icons: "bigSity" in cream on tomato red (square;
  phones round the corners themselves).
- Browser tab icon: just a "b", since the full word is unreadable at 16px.

Run:  python bigSity/bigSity-food/tools/make_icons.py
Needs Pillow (pip install pillow). Font: Fraunces Black (SIL Open Font License).
"""
import pathlib
from PIL import Image, ImageDraw, ImageFont

HERE = pathlib.Path(__file__).parent
OUT = HERE.parent / "app" / "icons"
FONT = HERE / "fonts" / "fraunces-900.ttf"
RED, CREAM = (210, 69, 47), (251, 246, 238)
SS = 4  # draw 4x bigger, then shrink, for crisp edges


def draw(text, size, width_share, rounded=False):
    big = size * SS
    img = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if rounded:
        d.rounded_rectangle([0, 0, big - 1, big - 1], radius=int(big * 0.22), fill=RED)
    else:
        d.rectangle([0, 0, big, big], fill=RED)
    # Find the font size that makes the text fill the chosen share of the width.
    fs = big
    font = ImageFont.truetype(str(FONT), fs)
    l, t, r, b = d.textbbox((0, 0), text, font=font)
    fs = int(fs * (big * width_share) / (r - l))
    font = ImageFont.truetype(str(FONT), fs)
    l, t, r, b = d.textbbox((0, 0), text, font=font)
    x = (big - (r - l)) / 2 - l
    y = (big - (b - t)) / 2 - t
    d.text((x, y), text, font=font, fill=CREAM)
    return img.resize((size, size), Image.LANCZOS)


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for size in (512, 192):
        draw("bigSity", size, 0.80).save(OUT / f"icon-{size}.png")
    draw("bigSity", 180, 0.80).save(OUT / "apple-touch-icon.png")
    # Android "maskable" icon: keep the word inside the safe middle area.
    draw("bigSity", 512, 0.62).save(OUT / "icon-maskable-512.png")
    for size in (16, 32, 48):
        draw("b", size, 0.52, rounded=True).save(OUT / f"favicon-{size}.png")
    print("Icons written to", OUT)
