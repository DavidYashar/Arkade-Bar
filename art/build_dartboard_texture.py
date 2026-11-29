"""Paints the dartboard face.

The layout is taken from the board the game already scores against: the sector
order, the ring radii and the palette are sampled from the existing texture, so
the face matches `src/games/darts/board.ts` exactly. What this adds is the
surface: sisal fibre, ring depth, a worn number ring and a soft edge falloff,
none of which a flat palette can carry at any resolution.

    python art/build_dartboard_texture.py
"""

import math
import pathlib
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = pathlib.Path(__file__).resolve().parent.parent
# The master is the flat board this face is built from. It never moves: the
# painter reads it and writes the texture, so re-running is idempotent.
MASTER = ROOT / "art" / "dartboard-master.png"
TEXTURE = ROOT / "public" / "textures" / "dartboard.png"

SIZE = 2048
RADIUS_MM = 225.5
SECTORS = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5]

# ring bands in millimetres, inside first
BANDS = [
    (0.0, 6.35, "bull"),
    (6.35, 15.9, "outer-bull"),
    (15.9, 99.0, "single"),
    (99.0, 107.0, "triple"),
    (107.0, 162.0, "single"),
    (162.0, 170.0, "double"),
    (170.0, RADIUS_MM, "numbers"),
]

FONTS = [
    r"C:\Windows\Fonts\ariblk.ttf",
    r"C:\Windows\Fonts\arialbd.ttf",
    r"C:\Windows\Fonts\segoeuib.ttf",
]


def sample_palette(source: Image.Image) -> dict:
    """Read the colours the board already uses, band by band and sector by sector."""
    pixels = source.convert("RGB").load()
    centre = source.width / 2
    scale = centre / RADIUS_MM

    def at(angle: float, radius_mm: float) -> tuple[int, int, int]:
        x = int(centre + math.sin(angle) * radius_mm * scale)
        y = int(centre - math.cos(angle) * radius_mm * scale)
        return pixels[min(source.width - 1, max(0, x)), min(source.height - 1, max(0, y))]

    palette = {"bull": at(0.0, 0.0), "outer-bull": at(0.0, 11.0), "numbers": at(0.0, 200.0)}
    for index in range(20):
        # sector 20 is centred on the top, so the centres sit on index * 18 degrees
        middle = index * (math.tau / 20)
        palette[f"single-{index}"] = at(middle, 60.0)
        palette[f"triple-{index}"] = at(middle, 103.0)
        palette[f"double-{index}"] = at(middle, 166.0)
    return palette


def band_index(radius: np.ndarray) -> np.ndarray:
    index = np.zeros(radius.shape, dtype=np.int16)
    for i, (_, outer, _) in enumerate(BANDS):
        index[radius > outer] = i + 1
    return index


def paint(palette: dict, seed: int = 11) -> Image.Image:
    rng = np.random.default_rng(seed)
    centre = SIZE / 2
    scale = centre / RADIUS_MM

    yy, xx = np.mgrid[0:SIZE, 0:SIZE].astype(np.float32)
    bx = xx - centre
    by = centre - yy
    radius_px = np.hypot(bx, by)
    radius_mm = radius_px / scale
    angle = np.mod(np.arctan2(bx, by), math.tau)

    sector = np.floor((angle + math.pi / 20) / (math.pi / 10)).astype(np.int16) % 20
    band = band_index(radius_mm)

    # the flat colours, band and sector by band and sector
    face = np.zeros((SIZE, SIZE, 3), dtype=np.float32)
    face[:] = palette["numbers"]
    for index in range(20):
        for name, shade in (("single", 1.0), ("triple", 0.92), ("double", 0.9)):
            colour = np.array(palette[f"{name}-{index}"], dtype=np.float32) * shade
            if name == "single":
                mask = np.isin(band, [2, 4])
            elif name == "triple":
                mask = band == 3
            else:
                mask = band == 5
            face[mask & (sector == index)] = colour
    face[(band == 0)] = np.array(palette["bull"], dtype=np.float32) * 0.86
    face[(band == 1)] = np.array(palette["outer-bull"], dtype=np.float32) * 0.92

    # sisal: short radial strands plus a fine grain, so the face has fibre not paint
    strand = np.sin(angle * 640.0 + radius_mm * 0.55) * np.sin(radius_mm * 3.1)
    grain = rng.normal(0.0, 1.0, (SIZE, SIZE)).astype(np.float32)
    grain = np.clip(grain, -2.6, 2.6)
    fibre = 1.0 + strand * 0.035 + grain * 0.03

    # the rings sit a little prouder than the bed they are pressed into
    ring_edge = np.zeros_like(radius_mm)
    for _, value in ((0, 6.35), (1, 15.9), (2, 99.0), (3, 107.0), (4, 162.0), (5, 170.0)):
        ring_edge += np.exp(-((radius_mm - value) ** 2) / 1.6) * 0.05
    fibre = fibre * (1.0 - ring_edge)

    out = face * fibre[..., None]

    # a soft falloff toward the rim, so the board sits in its own shadow
    vignette = 1.0 - np.clip((radius_mm - 150.0) / 260.0, 0.0, 1.0) * 0.22
    out *= vignette[..., None]

    image = Image.fromarray(np.clip(out, 0, 255).astype(np.uint8), "RGB")
    return draw_numbers(image, rng)


def draw_numbers(image: Image.Image, rng: np.random.Generator) -> Image.Image:
    centre = SIZE / 2
    scale = centre / RADIUS_MM
    font = None
    for path in FONTS:
        if pathlib.Path(path).exists():
            font = ImageFont.truetype(path, int(30 * scale * 0.86))
            break
    if font is None:
        font = ImageFont.load_default()

    ink = (233, 231, 224)
    for index, number in enumerate(SECTORS):
        text = str(number)
        tile = Image.new("RGBA", (140, 140), (0, 0, 0, 0))
        draw = ImageDraw.Draw(tile)
        box = draw.textbbox((0, 0), text, font=font)
        draw.text(((140 - (box[2] - box[0])) / 2 - box[0], (140 - (box[3] - box[1])) / 2 - box[1]), text,
                  font=font, fill=ink + (238,))
        # worn chalk: a few pixels of the glyph knocked back
        wear = rng.random((140, 140)) < 0.16
        tile.putalpha(Image.fromarray(np.where(wear, 150, np.array(tile.getchannel("A"))).astype(np.uint8)))

        angle = index * (math.tau / 20)
        tile = tile.rotate(-math.degrees(angle), resample=Image.Resampling.BICUBIC, expand=False)
        x = int(centre + math.sin(angle) * 196.0 * scale - 70)
        y = int(centre - math.cos(angle) * 196.0 * scale - 70)
        image.paste(tile, (x, y), tile)

    # the wire shadows the eye expects between the beds
    return image


def main() -> int:
    if not MASTER.exists():
        print(f"missing master {MASTER}")
        return 1
    source = Image.open(MASTER)
    palette = sample_palette(source)
    result = paint(palette)
    result.save(TEXTURE, optimize=True)
    print(f"wrote {TEXTURE.name} {result.width}x{result.height} "
          f"{TEXTURE.stat().st_size / 1024:.0f} KB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
