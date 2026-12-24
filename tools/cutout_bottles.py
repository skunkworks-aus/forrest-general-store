"""Cuts bottles and cans out of photos taken on a plain backdrop, for the wine cabinet.

Run: python3 tools/cutout_bottles.py SOURCE_FOLDER tools/cabinet-list.json
Needs opencv-python-headless, numpy and Pillow.

tools/cabinet-list.json maps each output name to a source photo:
  {"pondalowie-shiraz": {"src": "IMG_1959.jpeg"}}
Cans photographed in a pack touch each other, so the automatic cut keeps part of the next can.
Those have an "outline" as well: points in photo pixels traced around one can.
"add" does the same for a part the automatic cut misses, such as a shiny bottle cap.
Add output names to the end of the command to redo only those.
Writes assets/cabinet/NAME.webp: the bottle on a transparent background, trimmed and
600px tall, with the shared warm grade and no camera or location data.
"""
import json
import pathlib
import sys

import cv2
import numpy as np
from PIL import Image, ImageOps

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from prepare_photos import grade  # noqa: E402  the same warm grade as every other photo

OUT = pathlib.Path(__file__).resolve().parent.parent / 'assets' / 'cabinet'
WORK = 900   # GrabCut runs on a smaller copy; the mask is scaled back up
HEIGHT = 600


def traced(img, outline):
    """A mask from hand-traced points, with the corners rounded and a soft edge."""
    pts = np.array(outline, np.float32)
    for _ in range(3):  # Chaikin corner cutting turns the straight steps into curves
        after = np.roll(pts, -1, axis=0)
        pts = np.stack([pts * 0.75 + after * 0.25, pts * 0.25 + after * 0.75], axis=1).reshape(-1, 2)
    mask = np.zeros((img.height, img.width), np.uint8)
    cv2.fillPoly(mask, [np.round(pts * 16).astype(np.int32)], 255, cv2.LINE_AA, shift=4)
    return cv2.GaussianBlur(mask, (5, 5), 0)


def cutout(img, outline=None, add=None):
    """GrabCut, started from 'the backdrop is the outer band of the frame'."""
    if outline:
        return trim(img, traced(img, outline))
    rgb = np.asarray(img.convert('RGB'))
    h, w = rgb.shape[:2]
    scale = WORK / max(h, w)
    small = cv2.resize(rgb, (round(w * scale), round(h * scale)), interpolation=cv2.INTER_AREA)
    sh, sw = small.shape[:2]
    mask = np.full((sh, sw), cv2.GC_PR_BGD, np.uint8)
    mask[:, : sw // 6] = cv2.GC_BGD
    mask[:, sw - sw // 6:] = cv2.GC_BGD
    mask[: sh // 30, :] = cv2.GC_BGD
    # The middle of the frame, where the bottle stands, starts as 'probably bottle'.
    mask[sh // 8: sh - sh // 12, sw * 2 // 5: sw * 3 // 5] = cv2.GC_PR_FGD
    bgd, fgd = np.zeros((1, 65), np.float64), np.zeros((1, 65), np.float64)
    cv2.grabCut(cv2.cvtColor(small, cv2.COLOR_RGB2BGR), mask, None, bgd, fgd, 8, cv2.GC_INIT_WITH_MASK)
    fg = np.where((mask == cv2.GC_FGD) | (mask == cv2.GC_PR_FGD), 255, 0).astype(np.uint8)
    # Keep only the biggest shape (the bottle), fill its holes, smooth the edge.
    n, labels, stats, _ = cv2.connectedComponentsWithStats(fg)
    if n > 1:
        keep = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
        fg = np.where(labels == keep, 255, 0).astype(np.uint8)
    contours, _ = cv2.findContours(fg, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    fg = np.zeros_like(fg)
    cv2.drawContours(fg, contours, -1, 255, thickness=cv2.FILLED)
    fg = cv2.morphologyEx(fg, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
    alpha = cv2.resize(fg, (w, h), interpolation=cv2.INTER_LINEAR)
    if add:  # a part the automatic cut misses, such as a shiny cap
        alpha = np.maximum(alpha, traced(img, add))
    return trim(img, cv2.GaussianBlur(alpha, (5, 5), 0))


def trim(img, alpha):
    h, w = alpha.shape
    out = np.dstack([np.asarray(grade(img)), alpha])
    ys, xs = np.where(alpha > 16)
    pad = 6
    y0, y1 = max(ys.min() - pad, 0), min(ys.max() + pad, h)
    x0, x1 = max(xs.min() - pad, 0), min(xs.max() + pad, w)
    return Image.fromarray(out[y0:y1, x0:x1], 'RGBA')


def main(src_dir, list_file, *only):
    src_dir = pathlib.Path(src_dir)
    items = json.loads(pathlib.Path(list_file).read_text())
    OUT.mkdir(parents=True, exist_ok=True)
    for name, spec in items.items():
        if only and name not in only:
            continue
        img = ImageOps.exif_transpose(Image.open(src_dir / spec['src']))
        cut = cutout(img.convert('RGB'), spec.get('outline'), spec.get('add'))
        cut = cut.resize((round(cut.width * HEIGHT / cut.height), HEIGHT), Image.LANCZOS)
        cut.save(OUT / f'{name}.webp', 'WEBP', quality=82, method=6)  # no exif= argument, so no camera data
        print(f'{name}: {cut.width}x{cut.height}')


if __name__ == '__main__':
    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    main(*sys.argv[1:])
