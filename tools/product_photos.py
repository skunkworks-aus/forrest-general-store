"""Puts every product on the same background: the store's own timber bench, with its shelves blurred behind.

Run: python3 tools/product_photos.py SOURCE_FOLDER tools/product-list.json [NAME ...]
Needs opencv-python-headless, numpy and Pillow. Add names at the end to make only those.

tools/product-list.json:
  "bench" and "shelves": the two store photos the background is made from.
  "products": output name -> {"src", "height", "items"}.
    src     the original photo
    height  how tall the product stands in the 1200px-high picture
    items   one entry per object, left to right: points traced around it in photo pixels
            ("square": true keeps the corners sharp, for boxes). Leave items out for a dark
            bottle on a plain cloth, which can be cut out automatically.
    add     points around a part the automatic cut misses, such as a shiny cap
Writes assets/photos/NAME.webp (900x1200) and NAME-600.webp. The product itself is never redrawn.
"""
import json
import pathlib
import sys

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageOps

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from cutout_bottles import cutout, traced, trim  # noqa: E402
from prepare_photos import grade  # noqa: E402

OUT = pathlib.Path(__file__).resolve().parent.parent / 'assets' / 'photos'
W, H = 900, 1200
BENCH_Y = 850   # where the back edge of the bench meets the shelves
BASE_Y = 1070   # where products stand
GAP = 14


def load(folder, name):
    return ImageOps.exif_transpose(Image.open(folder / name)).convert('RGB')


def background(folder, spec):
    out = np.zeros((H, W, 3), np.uint8)
    shelves = grade(load(folder, spec['shelves']))
    w, h = shelves.size
    shelves = shelves.crop((0, int(h * .14), int(w * .72), int(h * .58))).resize((W + 300, BENCH_Y + 10))
    out[:BENCH_Y] = cv2.GaussianBlur(np.asarray(shelves), (0, 0), 20)[:BENCH_Y, 90:90 + W]
    bench = np.asarray(grade(load(folder, spec['bench'])))
    h, w = bench.shape[:2]
    depth = H - BENCH_Y
    boards = cv2.resize(bench[int(h * .80):int(h * .995)], (W, 540), interpolation=cv2.INTER_CUBIC)
    tilt = cv2.getPerspectiveTransform(np.float32([[195, 0], [W - 195, 0], [W, 540], [0, 540]]),
                                       np.float32([[0, 0], [W, 0], [W, depth], [0, depth]]))
    out[BENCH_Y:] = cv2.warpPerspective(boards, tilt, (W, depth))
    soft = cv2.GaussianBlur(out, (0, 0), 4)   # the back edge is a little out of focus
    fade = np.zeros((H, 1, 1))
    fade[BENCH_Y - 12:BENCH_Y + 60, 0, 0] = np.concatenate([np.ones(24), np.linspace(1, 0, 48)])
    return Image.fromarray((out * (1 - fade) + soft * fade).astype(np.uint8))


def cut(img, item, add=None):
    if item is None:
        return cutout(img, add=add)
    if item.get('square'):
        mask = np.zeros((img.height, img.width), np.uint8)
        cv2.fillPoly(mask, [np.array(item['outline'], np.int32)], 255, cv2.LINE_AA)
        mask = cv2.GaussianBlur(mask, (3, 3), 0)
    else:
        mask = traced(img, item['outline'])
    return trim(img, cv2.erode(mask, np.ones((3, 3), np.uint8)))


def stand(scene, piece, x):
    """Stands one cut-out on the bench at x, with a soft shadow and a dark line where it touches."""
    box = piece.getchannel('A').getbbox()
    piece = piece.crop(box)
    w = piece.width
    for grow, up, down, right, strength, blur in ((8, 40, 24, 46, 165, 20), (-12, 26, 7, 0, 215, 7)):
        shadow = Image.new('L', (W, H), 0)
        ImageDraw.Draw(shadow).ellipse((x - grow, BASE_Y - up, x + w + grow + right, BASE_Y + down), fill=strength)
        scene.paste(Image.new('RGB', (W, H), (24, 17, 11)), (0, 0), shadow.filter(ImageFilter.GaussianBlur(blur)))
    return piece


def make(folder, spec, scene):
    img = load(folder, spec['src'])
    pieces = [cut(img, i, spec.get('add')) for i in spec.get('items', [None])]
    scale = spec['height'] / max(p.height for p in pieces)
    pieces = [p.resize((round(p.width * scale), round(p.height * scale)), Image.LANCZOS) for p in pieces]
    x = (W - sum(p.width for p in pieces) - GAP * (len(pieces) - 1)) // 2
    placed = []
    for p in pieces:
        p = stand(scene, p, x)
        placed.append((p, x))
        x += p.width + GAP
    for p, x in placed:
        scene.paste(p, (x, BASE_Y - p.height), p)
    return scene


def main(folder, list_file, *only):
    folder = pathlib.Path(folder)
    spec = json.loads(pathlib.Path(list_file).read_text())
    scene = background(folder, spec)
    for name, product in spec['products'].items():
        if only and name not in only:
            continue
        done = make(folder, product, scene.copy())
        done.save(OUT / f'{name}.webp', 'WEBP', quality=80, method=6)
        done.resize((600, 800), Image.LANCZOS).save(OUT / f'{name}-600.webp', 'WEBP', quality=78, method=6)
        print(name)


if __name__ == '__main__':
    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    main(*sys.argv[1:])
