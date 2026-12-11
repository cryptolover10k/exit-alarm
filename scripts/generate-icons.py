#!/usr/bin/env python3
"""Generate manifest icons (192/512) from the Exit Alarm logo (spec §8.1,
option D "Watched coin") using PIL — no AI-generated art.

The mark on a #0F1115 rounded square: coin #F5F5F2, "!" cut-out in #0F1115,
inner arc #F5F5F2, outer arc #E5484D.
Geometry mirrors the SVG in apps/web/public/favicon.svg:
  coin centre (25,39) r=17; arcs are circles centred (25,39) with r=23
  (inner) and r=32.5 (outer), sweeping from ~281deg to ~349deg (PIL angles,
  measured from 3 o'clock, increasing clockwise).
"""
import math
import os
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "apps", "web", "public", "icons")

BG = (15, 17, 21)        # #0F1115
COIN = (245, 245, 242)   # #F5F5F2
RED = (229, 72, 77)      # #E5484D

# Arc sweep in PIL degrees (from 3 o'clock, clockwise). Computed from the
# SVG endpoints: start (31,6.6)/(29.4,16.3) is up-right of centre (25,39),
# end (57.4,33)/(47.7,34.6) is right and slightly up.
ARC_START = 280.5
ARC_END = 349.5


def draw_logo(size: int) -> Image.Image:
    s = size / 64.0
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    # Rounded-square background.
    d.rounded_rectangle([0, 0, size - 1, size - 1], radius=int(size * 0.14), fill=BG + (255,))
    cx, cy = 25 * s, 39 * s
    # Coin.
    d.ellipse([cx - 17 * s, cy - 17 * s, cx + 17 * s, cy + 17 * s], fill=COIN + (255,))
    # "!" cut-out (background colour): bar + dot.
    d.rounded_rectangle(
        [22.6 * s, 29 * s, 27.4 * s, 41 * s], radius=2.4 * s, fill=BG + (255,)
    )
    d.ellipse(
        [cx - 2.7 * s, 46.5 * s - 2.7 * s, cx + 2.7 * s, 46.5 * s + 2.7 * s],
        fill=BG + (255,),
    )
    # Inner arc (r=23) and outer arc (r=32.5), stroke 4.5 units.
    w = max(1, int(round(4.5 * s)))
    d.arc(
        [cx - 23 * s, cy - 23 * s, cx + 23 * s, cy + 23 * s],
        ARC_START, ARC_END, fill=COIN + (255,), width=w,
    )
    d.arc(
        [cx - 32.5 * s, cy - 32.5 * s, cx + 32.5 * s, cy + 32.5 * s],
        ARC_START, ARC_END, fill=RED + (255,), width=w,
    )
    return img


def main() -> None:
    os.makedirs(OUT, exist_ok=True)
    for size in (192, 512):
        path = os.path.join(OUT, f"icon-{size}.png")
        draw_logo(size).save(path, "PNG")
        print(f"wrote {path}")


if __name__ == "__main__":
    main()
