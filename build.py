"""Builds the site pages: joins src/layout.html with each page in src/pages/.
Also writes v2/*.html, small pages that send old /v2/ links to the same page at the main address.

Run: python3 build.py
Each page starts with a line like:
<!--{"title": "Catering", "description": "...", "nav": "catering"}-->
"""
import hashlib
import html
import json
import pathlib
import re
import struct

HERE = pathlib.Path(__file__).resolve().parent
LAYOUT = (HERE / 'src' / 'layout.html').read_text()
NAV = [('menu', 'menu.html', 'Food and coffee'), ('store', 'store.html', 'In store'), ('catering', 'catering.html', 'Catering'),
       ('hampers', 'hampers.html', 'Hampers and gifts'), ('visit', 'visit.html', 'Visit'),
       ('explore', 'explore.html', 'Explore')]


# The drop-down menu behind the Menu button. Every page people might look for, in groups.
# Each group has a small photo from assets/photos/ beside its heading.
MENU = [
    ('Food and coffee', 'pies', [('menu.html', 'Food and coffee'), ('cakes.html', 'Whole cakes'),
                         ('picnics.html', 'Picnic packs')]),
    ('Order ahead', 'counter', [('order.html', 'All ways to order'), ('catering.html', 'Catering'),
                     ('hampers.html', 'Hampers and gifts'), ('vouchers.html', 'Gift vouchers')]),
    ('In the store', 'shelves', [('store.html', "What's in store"), ('suppliers.html', 'Our suppliers'),
                      ('cellar.html', 'Wine cabinet')]),
    ('Visit Forrest', 'shopfront-day', [('visit.html', 'Opening hours and directions'), ('explore.html', 'Things to do'),
                       ('events.html', "What's on in Forrest")]),
    ('More', '', [('index.html', 'Home'), ('club.html', 'Forrest club'), ('terms.html', 'Order terms'),
              ('privacy.html', 'Privacy')]),
]


def nav_html(current):
    out = []
    for key, href, label in NAV:
        cur = ' aria-current="page"' if key == current else ''
        out.append(f'<a href="{href}"{cur}>{label}</a>')
    return '\n'.join(out)


def menu_html(page):
    out = []
    for i, (heading, photo, links) in enumerate(MENU):
        items = ''.join(f'<li><a href="{href}"' + (' aria-current="page"' if href == page else '') + f'>{label}</a></li>'
                        for href, label in links)
        thumb = f'<img src="assets/photos/{photo}-600.webp" alt="" width="64" height="64" loading="lazy" decoding="async">' if photo else ''
        out.append(f'<div class="menu-group"><div class="menu-head">{thumb}<h2 id="menu-g{i}">{heading}</h2></div><ul aria-labelledby="menu-g{i}">{items}</ul></div>')
    return '\n'.join(out)


GALLERIES = json.loads((HERE / 'assets' / 'galleries.json').read_text())


def webp_size(path):
    """Width and height of a .webp file, read from its header."""
    data = path.read_bytes()[:40]
    chunk = data[12:16]
    if chunk == b'VP8X':
        return 1 + int.from_bytes(data[24:27], 'little'), 1 + int.from_bytes(data[27:30], 'little')
    if chunk == b'VP8L':
        b = int.from_bytes(data[21:25], 'little')
        return 1 + (b & 0x3FFF), 1 + ((b >> 14) & 0x3FFF)
    w, h = struct.unpack('<HH', data[26:30])
    return w & 0x3FFF, h & 0x3FFF


def needed_html(what):
    """A labelled box where the right photo is still to be taken. See PHOTOS.md for the list."""
    what = html.escape(what)
    return f'<span class="pic photo-needed"><strong>Photo needed</strong><span>{what[0].upper() + what[1:]}</span></span>'


def gallery_html(name):
    """A rolling photo gallery, from assets/galleries.json. Works without JavaScript as a row you can swipe. site.js makes it drift in an endless loop."""
    if name not in GALLERIES:
        raise SystemExit(f'gallery "{name}" is not in assets/galleries.json')
    g = GALLERIES[name]
    items = []
    for item in g['photos']:
        if item.get('needed'):
            items.append(f'<figure class="g-item"><a class="g-link" href="{html.escape(item["href"])}">{needed_html(item["needed"])}'
                         f'<figcaption><strong>{html.escape(item["title"])}</strong><span>{html.escape(item["caption"])}</span>'
                         f'<span class="go">{html.escape(item["go"])}</span></figcaption></a></figure>')
            continue
        photo = item['photo']
        small = HERE / 'assets' / 'photos' / f'{photo}-600.webp'
        if not small.exists():
            raise SystemExit(f'gallery "{name}": assets/photos/{photo}-600.webp is missing (run tools/prepare_photos.py)')
        w, h = webp_size(small)
        alt, cap = html.escape(item['alt']), html.escape(item['caption'])
        img = (f'<img src="assets/photos/{photo}-600.webp" '
               f'srcset="assets/photos/{photo}-600.webp 600w, assets/photos/{photo}.webp 1200w" '
               f'sizes="(max-width: 600px) 75vw, 400px" width="{w}" height="{h}" alt="{alt}" loading="lazy" decoding="async">')
        if item.get('title'):
            cap = f'<strong>{html.escape(item["title"])}</strong><span>{cap}</span>'
        if item.get('href'):
            # A linked slide: the whole photo and caption is one link. The link's name comes from the caption, so the photo is decorative here.
            img = img.replace(f'alt="{alt}"', 'alt=""')
            items.append(f'<figure class="g-item"><a class="g-link" href="{html.escape(item["href"])}">{img}'
                         f'<figcaption>{cap}<span class="go">{html.escape(item.get("go", "Have a look"))}</span></figcaption></a></figure>')
        else:
            items.append(f'<figure class="g-item">{img}<figcaption>{cap}</figcaption></figure>')
    label = html.escape(g['label'])
    return (f'<div class="gallery" data-gallery="{name}" role="region" aria-roledescription="carousel" aria-label="{label}">'
            f'<div class="g-track" tabindex="0">{"".join(items)}</div>'
            '<div class="g-controls" hidden><button class="g-btn g-pause" type="button" data-pause aria-label="Pause the moving photos"><span aria-hidden="true"></span></button><button class="g-btn" type="button" data-dir="-1" aria-label="Previous photos">&#8592;</button>'
            '<button class="g-btn" type="button" data-dir="1" aria-label="Next photos">&#8594;</button></div></div>')


def album_html():
    """The home page album. The photos wait inside a <template>, so none of them load until site.js shows them."""
    out = []
    for item in GALLERIES['album']['photos']:
        w, h = webp_size(HERE / 'assets' / 'photos' / f'{item["photo"]}-600.webp')
        place = f' style="object-position:{html.escape(item["position"])}"' if item.get('position') else ''  # which part to keep when cropped
        out.append(f'<img class="pic" src="assets/photos/{item["photo"]}-600.webp" '
                   f'srcset="assets/photos/{item["photo"]}-600.webp 600w, assets/photos/{item["photo"]}.webp 1200w" '
                   f'sizes="(max-width: 900px) 92vw, 50vw" width="{w}" height="{h}" alt="{html.escape(item["alt"])}"{place}>')
    return '<template data-album-photos>' + ''.join(out) + '</template>'


CABINET = json.loads((HERE / 'assets' / 'cabinet.json').read_text())


def cabinet_html():
    """The wine cabinet: real bottles, cut out (tools/cutout_bottles.py), standing on drawn shelves."""
    out = ['<div class="cabinet">']
    for shelf in CABINET['shelves']:
        items = []
        for it in shelf['items']:
            photo = HERE / 'assets' / 'cabinet' / f'{it["photo"]}.webp'
            if not photo.exists():
                raise SystemExit(f'cabinet: assets/cabinet/{it["photo"]}.webp is missing (run tools/cutout_bottles.py)')
            w, h = webp_size(photo)
            maker, name = html.escape(it['maker']), html.escape(it.get('name', ''))
            label = (maker + (' ' + name if name else '')).strip()
            data = ' '.join(f'data-{k}="{html.escape(str(it.get(k, "")))}"' for k in ('maker', 'name', 'detail'))
            items.append(f'<li data-kind="{it["kind"]}"><button class="bottle-btn" type="button" aria-haspopup="dialog" {data}>'
                         f'<img class="bottle-img {it["size"]}" src="assets/cabinet/{it["photo"]}.webp" width="{w}" height="{h}" alt="" loading="lazy" decoding="async">'
                         f'<span class="tag">{html.escape(it.get("tag") or label)}</span>'
                         f'<span class="visually-hidden">: {html.escape(label)}, more about it</span></button></li>')
        out.append(f'<div class="shelf"><p class="shelf-label">{html.escape(shelf["label"])}</p><ul class="shelf-items">{"".join(items)}</ul></div>')
    out.append('</div>')
    return ''.join(out)


def fresh(page):
    """Adds a short fingerprint to each script and stylesheet address, so browsers fetch a file again as soon as it changes."""
    def stamp(m):
        code = hashlib.sha256((HERE / m.group(1)).read_bytes()).hexdigest()[:10]
        return f'"{m.group(1)}?v={code}"'
    return re.sub(r'"(assets/[a-z]+\.(?:css|js))(?:\?v=[0-9a-f]+)?"', stamp, page)


def build():
    count = 0
    for src in sorted((HERE / 'src' / 'pages').glob('*.html')):
        text = src.read_text()
        m = re.match(r'<!--(\{.*?\})-->\n', text, re.S)
        if not m:
            raise SystemExit(f'{src.name}: missing the settings line at the top')
        meta = json.loads(m.group(1))
        body = re.sub(r'<!--gallery:([a-z-]+)-->', lambda g: gallery_html(g.group(1)), text[m.end():])
        body = body.replace('<!--cabinet-->', cabinet_html()).replace('<!--album-->', album_html())
        body = re.sub(r'<!--photo-needed:(.*?)-->', lambda m: needed_html(m.group(1)), body)
        page = (LAYOUT
                .replace('{{title}}', meta['title'])
                .replace('{{description}}', meta['description'])
                .replace('{{nav}}', nav_html(meta.get('nav', '')))
                .replace('{{menu}}', menu_html(src.name))
                .replace('{{page}}', src.name)
                .replace('{{body}}', body))
        if '{{' in page:
            raise SystemExit(f'{src.name}: unfilled {{{{ }}}} left in the page')
        (HERE / src.name).write_text(fresh(page))
        count += 1
    staff = HERE / 'staff.html'  # written by hand, so only its file addresses are updated
    staff.write_text(fresh(staff.read_text()))
    write_redirects([p.name for p in (HERE / 'src' / 'pages').glob('*.html')] + ['staff.html'])
    print(f'built {count} pages')


REDIRECT = '''<!DOCTYPE html>
<html lang="en-AU">
<head>
<meta charset="utf-8">
<meta name="robots" content="noindex">
<title>Moved | Forrest General Store</title>
<link rel="canonical" href="../{name}">
<meta http-equiv="refresh" content="0; url=../{name}">
<script>location.replace('../{name}' + location.search + location.hash);</script>
</head>
<body><p>This page has moved to <a href="../{name}">a new address</a>.</p></body>
</html>
'''


def write_redirects(names):
    out = HERE / 'v2'
    out.mkdir(exist_ok=True)
    for name in sorted(names):
        (out / name).write_text(REDIRECT.replace('{name}', name))


if __name__ == '__main__':
    build()
