# Photos

## How to add a photo

The quick way, for staff: add a row to the **Galleries** tab in the store's Google Sheet. See "Adding photos to the website" in `apps-script/README.md`.

The built-in way, for photos that should always be there:

1. Put the original in a folder, add a line for it to `tools/photo-list.json` (name, file, crop).
2. Run `python3 tools/prepare_photos.py FOLDER tools/photo-list.json`. It applies the warm grade, makes a 1200px and a 600px `.webp`, and drops all camera and location data.
3. To show it in a gallery, add it to `assets/galleries.json` with alt text and a caption. Run `python3 build.py`.

## Still needed

Where one of these goes, the site shows a "Photo needed" box. In a page, that is `<!--photo-needed:a packed hamper-->`: swap it for the `<img>` when the photo arrives. In `assets/galleries.json`, swap `needed` for `photo` and `alt`. On the order forms, add the photo in the Sheet's Galleries tab with gallery `order` and the item's exact name as the title.

| Photo | Where it goes |
| --- | --- |
| Sandwich platter, spanakopita tray, mini sausage rolls, frittata | Beside each item on the catering form. The platter also goes on Home, Order ahead and In store |
| A whole carrot cake | Home, Order ahead and the cake form |
| Each picnic pack, packed | Home, Order ahead and the picnic form |
| A packed hamper | Home, Order ahead, In store and Hampers |
| A printed gift voucher | Order ahead |
| Pantry shelf with milk and bread, a full ice cream freezer | In store |
| A food truck night or event day | Home page banner |
| The gift table and homewares without Christmas stock | Home, In store and Hampers, from January |
| Lake Elizabeth, the bike trails, Stevensons Falls | Explore and Visit (lists for now). Our own photos, or ones we have permission to use |

## Done (20 December 2026)

Forrest merch and caps, Hello Coffee beans, cake cabinet (the counter), firewood, family pies, the wine and beer wall, pantry shelves, milk, meat, ice creams, honey, tea, preserves, the post box.

## Adding a bottle to the wine cabinet

1. Photograph the bottle standing on the plain cloth backdrop, like the others.
2. Add it to `tools/cabinet-list.json` and run `python3 tools/cutout_bottles.py FOLDER tools/cabinet-list.json`. It cuts the bottle out, applies the warm grade and drops camera data.
3. Add it to `assets/cabinet.json` (shelf, maker, name, a short shelf tag, and only details printed on the label). Run `python3 build.py`.

## Product photos (one shared background)

Every single-product photo stands on the store's timber bench with its shelves blurred behind. Both come from the store's own photos.

1. Photograph the product upright, from the front, on something plain, with the whole product in the frame.
2. Add it to `tools/product-list.json` with its photo, its height in the picture, and the points around its edge. Dark bottles can leave the points out.
3. Run `python3 tools/product_photos.py FOLDER tools/product-list.json NAME`, look at the result, then list it in `assets/galleries.json`.

The tool never redraws the product, so labels stay exactly as the maker printed them. Do not use an AI generator on the product itself, because it can change the words on a label.
