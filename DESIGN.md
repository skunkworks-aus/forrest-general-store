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
- **Rolling galleries:** a row of photos you can swipe on a phone or step through with the arrows. This is the one motion on the site: while a gallery is on screen it moves on one photo every 4.5 seconds. It stops for good once the visitor touches, scrolls, clicks or tabs into it, pauses while the mouse is over it, and never moves with reduced motion set. Asked for by the store ("make them rolling photos, we will add more"). Galleries come from `assets/galleries.json`, so adding a photo means adding one line.
- **Card thumbnails:** cards that stand for something you can see in the store carry a photo of it. Cards that link out (walks, maps, places to stay) stay text until we have photos we are allowed to use.

## Wine cabinet (round 4, 20 December 2026)

The cabinet page shows the store's real bottles, cut out of the photos and standing on drawn timber shelves in a dark frame, so it looks like the stocked cabinet in the store. Asked for by the store: "make it look like an actual stocked display". Bottles keep their real proportions (wine, beer bottle, small bottle, can). Each bottle opens a small window with only what its label says. Bottles lift 4px on hover or keyboard focus, which is a response to the visitor, not ambient motion.
