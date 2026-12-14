"""Builds the site pages: joins src/layout.html with each page in src/pages/.
Also writes v2/*.html, small pages that send old /v2/ links to the same page at the main address.

Run: python3 build.py
Each page starts with a line like:
<!--{"title": "Catering", "description": "...", "nav": "catering"}-->
"""
import json
import pathlib
import re

HERE = pathlib.Path(__file__).resolve().parent
LAYOUT = (HERE / 'src' / 'layout.html').read_text()
NAV = [('menu', 'menu.html', 'Menu'), ('store', 'store.html', 'In store'), ('catering', 'catering.html', 'Catering'),
       ('hampers', 'hampers.html', 'Hampers and gifts'), ('visit', 'visit.html', 'Visit'),
       ('explore', 'explore.html', 'Explore Forrest')]


def nav_html(current):
    out = []
    for key, href, label in NAV:
        cur = ' aria-current="page"' if key == current else ''
        out.append(f'<a href="{href}"{cur}>{label}</a>')
    return '\n'.join(out)


def build():
    count = 0
    for src in sorted((HERE / 'src' / 'pages').glob('*.html')):
        text = src.read_text()
        m = re.match(r'<!--(\{.*?\})-->\n', text, re.S)
        if not m:
            raise SystemExit(f'{src.name}: missing the settings line at the top')
        meta = json.loads(m.group(1))
        body = text[m.end():]
        page = (LAYOUT
                .replace('{{title}}', meta['title'])
                .replace('{{description}}', meta['description'])
                .replace('{{nav}}', nav_html(meta.get('nav', '')))
                .replace('{{page}}', src.name)
                .replace('{{body}}', body))
        if '{{' in page:
            raise SystemExit(f'{src.name}: unfilled {{{{ }}}} left in the page')
        (HERE / src.name).write_text(page)
        count += 1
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
