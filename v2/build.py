"""Builds the v2 pages: joins src/layout.html with each page in src/pages/.

Run: python3 v2/build.py   (from the repo root or from v2/)
Each page starts with a line like:
<!--{"title": "Catering", "description": "...", "nav": "catering"}-->
"""
import json
import pathlib
import re

HERE = pathlib.Path(__file__).resolve().parent
LAYOUT = (HERE / 'src' / 'layout.html').read_text()
NAV = [('menu', 'menu.html', 'Menu'), ('catering', 'catering.html', 'Catering'),
       ('hampers', 'hampers.html', 'Hampers and gifts'), ('visit', 'visit.html', 'Visit')]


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
    print(f'built {count} pages')


if __name__ == '__main__':
    build()
