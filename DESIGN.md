# Design direction

The page leads with the most characteristic thing about the place: arriving at a small white shopfront in the Otway forest.

## Colours

| Name | Value | Role |
| --- | --- | --- |
| Forest | `#0b1f1b` | Top bar, footer, page ground outside |
| Pine | `#14332f` | Text on light surfaces, main buttons |
| Paper | `#f4f7f1` | Cards and the Visit panel |
| Ochre | `#e3a72f` | Accents, focus ring, "coming soon" tags |
| Timber | `#2b1b12` and `#7a4526` | Inside-the-store ground and board frames |
| Slate | `#1f2325` | Chalkboard panels inside |

## Type

Barlow Condensed 700 for headings, Barlow 400 to 600 for text. Body text 17px, headings 28 to 84px.

## Shape

Square corners and no shadows. Panels are flat, like painted signs and chalkboards.

## Motion

The drawn journey moves only when the visitor scrolls. Steam and drifting cloud are the one ambient touch. With reduced motion set, ambient movement stops and the scene steps with the scroll.

## Reasons for choices that could look like defaults

- **Dark ground with an ochre accent:** the forest road is dark green and the store's interior is timber with brass lights; ochre is the brass.
- **Four equal boards inside:** they stand for four real areas of the shop (front counter, pie cabinet, shelves, post office counter).

## Version 2 (the main site since December 2026)

v2 drops the drawn scroll journey (it lagged on some laptops) for plain, fast pages built around ordering. The design was agreed through clickable mockups in November and December 2026.

The page leads with the chalkboard: the store's own handwritten pie board, with real prices.

| Name | Value | Role |
| --- | --- | --- |
| Olive | `#4A4E38` | Main buttons, links, club band |
| Charcoal | `#232323` | Text, footer, chalkboard |
| White | `#FAF9F6` | Page ground |
| Cream | `#EFE9DD` | Menu band |
| Sage | `#DDE6DE` | Shelves band |
| Timber | `#855A39` | Chalkboard frame, "to update" notes |

Type: Jost 300 to 600 for everything, Caveat only on the chalkboard because the real board is handwritten. Body 17px; headings 32 to 64px.

Shape: 2px corners, 1px borders, no shadows, no gradients. Photo spaces are dashed boxes until the photo shoot.

Motion: none apart from focus rings and button state. Nothing animates on scroll.

Reasons for choices that could look like defaults:

- **Cream and sage bands:** the store's walls and its painted side-wall badge; the olive is the verandah sign.
- **Small spaced capitals over sections:** they copy the lettering on the store's circular badge, and are used only above the main sections, not every heading.

## Photos and galleries (round 1, 20 December 2026)

- **Photos:** every store photo goes through `tools/prepare_photos.py`, which applies one shared warm grade (slightly warmer white balance, lifted shadows, a touch more colour) so photos shot on different days sit together. The old CSS filter that greyed photos down is gone. Asked for by the store: "make the photos warmer, they look dull".
- **Rolling galleries:** a row of photos you can swipe on a phone or step through with the arrows. This is the one motion on the site: each row drifts slowly by itself in an endless loop (changed 24 December 2026; it used to step and stop once touched). It waits under the mouse and for 3 seconds after a swipe or arrow, has a pause button, and never moves with reduced motion set. Asked for by the store ("the photos should move by themselves and should go infinitely"). Galleries come from `assets/galleries.json`, so adding a photo means adding one line.
- **Card thumbnails:** cards that stand for something you can see in the store carry a photo of it. Cards that link out (walks, maps, places to stay) stay text until we have photos we are allowed to use.

## Wine cabinet (round 4, 20 December 2026)

The cabinet page shows the store's real bottles, cut out of the photos and standing on drawn timber shelves in a dark frame, so it looks like the stocked cabinet in the store. Asked for by the store: "make it look like an actual stocked display". Bottles keep their real proportions (wine, beer bottle, small bottle, can). Each bottle opens a small window with only what its label says. Bottles lift 4px on hover or keyboard focus, which is a response to the visitor, not ambient motion.

## Review round (24 December 2026)

- **Home page:** five sections: opening, what's in the store, order ahead, local makers, visit with hours. The club form follows.
- **Spaced capitals:** only the line over the home page heading and the Hours caption. Everything else is a plain heading.
- **No boxes:** cards are a photo with words under it, no border. Places, makers and pages without a photo are plain lists (`.rows`). White panels are for forms only.
- **Menu button:** phones and tablets only, with a photo beside each group. Wide screens show the sections in the bar, and the footer links the rest.
- **Order ahead:** one page shows every way to order with live prices from the Sheet. The pick-up form is the next step.
- **Christmas items** (id starts with `christmas`) show only while they can be collected by 24 December.
- **Forrest Trails** is not linked from anywhere until the owner chooses how it should work.
- **No notes to the owner on public pages.** Open questions are in the client folder.
- **Home page album:** the top photo runs wide, leaving a strip of white on its right, and fades through the `album` list in `assets/galleries.json` in a random order, every 5 seconds, starting with the shopfront. It has a pause button. Asked for by Beth. Staff can add to it from the Sheet with gallery `album`.
- **Product photos** all share one background: the store's timber bench with its shelves blurred behind (`tools/product_photos.py`). Asked for by Beth, in place of the white cloth.
