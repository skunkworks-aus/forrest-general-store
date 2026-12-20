# Photos

## How to add a photo

The quick way, for staff: add a row to the **Galleries** tab in the store's Google Sheet. See "Adding photos to the website" in `apps-script/README.md`.

The built-in way, for photos that should always be there:

1. Put the original in a folder, add a line for it to `tools/photo-list.json` (name, file, crop).
2. Run `python3 tools/prepare_photos.py FOLDER tools/photo-list.json`. It applies the warm grade, makes a 1200px and a 600px `.webp`, and drops all camera and location data.
3. To show it in a gallery, add it to `assets/galleries.json` with alt text and a caption. Run `python3 build.py`.

## Still needed

The site shows a "Photo to come" box wherever one of these is missing.

| Photo | Where it goes |
| --- | --- |
| Catering platters (Luca has these) | Home page "Order ahead" card, In store page "Catering" card |
| Picnic pack | Home page "Order ahead" card |
| A packed hamper (the gift table stands in for now) | Home page and In store "Hampers" cards |
| Lake Elizabeth, the bike trails, a platypus tour, Forrest Guesthouse, the caravan park, campgrounds | Explore and Visit pages, for thumbnails. Our own photos, or ones each business or Parks Victoria says we can use |

## Done (20 December 2026)

Forrest merch and caps, Hello Coffee beans, cake cabinet (the counter), firewood, family pies, the wine and beer wall, pantry shelves, milk, meat, ice creams, honey, tea, preserves, the post box.

## Adding a bottle to the wine cabinet

1. Photograph the bottle standing on the plain cloth backdrop, like the others.
2. Add it to `tools/cabinet-list.json` and run `python3 tools/cutout_bottles.py FOLDER tools/cabinet-list.json`. It cuts the bottle out, applies the warm grade and drops camera data.
3. Add it to `assets/cabinet.json` (shelf, maker, name, a short shelf tag, and only details printed on the label). Run `python3 build.py`.
