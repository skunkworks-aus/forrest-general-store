# Forrest General Store website

The website for Forrest General Store, a cafe, provedore and post office at 33 Grant St, Forrest VIC 3236.
It shows the menu, hours and directions, and takes orders for catering, cakes, picnic packs, hampers and gift vouchers, paid with Square and collected in store. It also has the Forrest Trails game, the club, and a staff page.

Live at https://forrestgeneralstore.au/ (the old address https://skunkworks-aus.github.io/forrest-general-store/ forwards there). Until launch every page asks for a preview password first.

## Who owns it

The site and its content belong to Forrest General Store. Skunkworks Australia (https://skunkworksau.com) built it and looks after it. The store can take this repository elsewhere at any time.

## How it is built

Static pages with no libraries. Orders go to a free Google Apps Script with a Google Sheet behind it.

| Path | What it is |
| --- | --- |
| `src/layout.html`, `src/pages/` | Page sources |
| `build.py` | Joins the layout with each page. Run `python3 build.py` after editing |
| `*.html` | Built pages. Don't edit by hand |
| `staff.html` | Staff page (PIN protected). Not linked from the site |
| `assets/` | Styles, scripts, photos, `config.js` (the ordering server address) |
| `assets/galleries.json` | The rolling photo galleries. `build.py` draws them where a page says `<!--gallery:NAME-->` |
| `tools/product_photos.py` | Puts product photos on the shared store background. See `PHOTOS.md` |
| `tools/prepare_photos.py` | Grades, resizes and strips location data from new photos. See `PHOTOS.md` |
| `assets/cabinet.json`, `tools/cutout_bottles.py` | The wine cabinet: the stock list and the tool that cuts bottles out of photos |
| `assets/gate.js` | Preview password screen on every page until launch. Not real security, since this repository is public. The file says how to change the password or remove it |
| `v2/` | Built by `build.py`: sends old `/v2/` links to the same page at the main address |
| `CNAME` | The domain GitHub Pages serves the site on |
| `404.html` | Page shown for a wrong address |
| `og.jpg` | Picture used when the link is shared |
| `apps-script/` | The ordering server and its setup guide (`apps-script/README.md`) |
| `tests/` | Backend tests, a local test server and browser tests |
| `v1/` | The first version, the drawn scroll journey. Kept for reference, hidden from search |

## Change something

1. Edit the files in `src/`.
2. Run `python3 build.py`.
3. Run `node tests/server.js`, open http://localhost:8080/ and check it, including on a phone-width window. The browser tests (`tests/e2e.py`) expect the test date 3 December 2026, so start the server with `FAKE_NOW=2026-12-03T10:00:00+11:00 node tests/server.js` before running them.
4. Commit on a branch and open a pull request. Anything merged to `main` goes live.

## Not built yet

- Some photos ("Photo to come" on the page): catering, picnic packs, and the walks and places on the Explore page. The list is in `PHOTOS.md`

## Rules for this public repository

No passwords, keys, client notes, reports or proposals. Strip location data from photos before adding them.
