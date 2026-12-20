"""Prepares store photos for the site: one warm grade, web sizes, no location data.

Run: python3 tools/prepare_photos.py SOURCE_FOLDER tools/photo-list.json
Needs Pillow and numpy (pip install pillow numpy).

photo-list.json maps each output name to a source file, for example
  {"coffee-beans": {"src": "IMG_1961.jpeg", "crop": "3:4"}}
"crop" is optional: "3:4", "4:3", "1:1" or "16:9", centred, or with "focus": [x, y] (0 to 1).
Each photo is written twice into assets/photos/: NAME.webp (1200px on the long side)
and NAME-600.webp (600px), with no camera data (EXIF, GPS) kept.
"""
import json
import pathlib
import sys

import numpy as np
from PIL import Image, ImageOps

OUT = pathlib.Path(__file__).resolve().parent.parent / 'assets' / 'photos'
SIZES = {'': 1200, '-600': 600}


def grade(img):
    """The shared warm grade: slightly warmer white balance, lifted shadows, a little more colour."""
    a = np.asarray(img.convert('RGB'), dtype=np.float32) / 255.0
    a[..., 0] *= 1.035   # red up
    a[..., 2] *= 0.94    # blue down: warmer
    a = 0.03 + 0.97 * a  # lift the blacks a touch
    a = np.clip(a, 0, 1)
    a = a + 0.25 * a * (1 - a) * (2 * a - 1)  # gentle S-curve: a little more contrast in the mid-tones
    grey = a.mean(axis=2, keepdims=True)
    a = grey + (a - grey) * 1.1  # 10% more colour
    return Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))


def crop(img, ratio, focus=(0.5, 0.5)):
    if not ratio:
        return img
    rw, rh = (int(x) for x in ratio.split(':'))
    w, h = img.size
    target = rw / rh
    if w / h > target:
        nw = round(h * target)
        x = min(max(round(focus[0] * w - nw / 2), 0), w - nw)
        return img.crop((x, 0, x + nw, h))
    nh = round(w / target)
    y = min(max(round(focus[1] * h - nh / 2), 0), h - nh)
    return img.crop((0, y, w, y + nh))


def main(src_dir, list_file):
    src_dir = pathlib.Path(src_dir)
    items = json.loads(pathlib.Path(list_file).read_text())
    OUT.mkdir(parents=True, exist_ok=True)
    for name, spec in items.items():
        img = ImageOps.exif_transpose(Image.open(src_dir / spec['src']))
        img = crop(img, spec.get('crop'), tuple(spec.get('focus', (0.5, 0.5))))
        img = grade(img) if spec.get('grade', True) else img.convert('RGB')
        for suffix, size in SIZES.items():
            out = img.copy()
            out.thumbnail((size, size), Image.LANCZOS)
            out.save(OUT / f'{name}{suffix}.webp', 'WEBP', quality=80, method=6)  # no exif= argument, so no camera data
        print(f'{name}: {img.size[0]}x{img.size[1]}')


if __name__ == '__main__':
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    main(sys.argv[1], sys.argv[2])
