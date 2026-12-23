"""End-to-end test of the site against tests/server.js (real Code.gs, stand-in Square).
Run: node tests/server.js &  then  python3 tests/e2e.py
"""
import json, re, sys, urllib.request, pathlib
from playwright.sync_api import sync_playwright, expect

BASE = 'http://localhost:8080/'
SHOTS = pathlib.Path('/tmp/fgs-shots'); SHOTS.mkdir(exist_ok=True)
PAGES = ['index.html', 'menu.html', 'order.html', 'catering.html', 'cakes.html', 'picnics.html', 'hampers.html',
         'vouchers.html', 'visit.html', 'store.html', 'suppliers.html', 'events.html', 'cellar.html', 'explore.html', 'trails.html', 'club.html', 'terms.html', 'privacy.html', 'hello.html', 'staff.html']
results = []
# Skip the preview password screen (assets/gate.js); one test below checks the screen itself.
UNLOCK = "localStorage.setItem('fgs-preview', '47a4330ccde462910914990d88bb087575532cbf51c87680af9baf1a67bbbdd3')"

def check(name, fn):
    try:
        fn(); results.append(('PASS', name, ''))
    except Exception as e:
        results.append(('FAIL', name, str(e).split('\n')[0][:300]))

def state():
    return json.load(urllib.request.urlopen('http://localhost:8080/test/state'))

with sync_playwright() as p:
    browser = p.chromium.launch()
    # Reduced motion keeps the photo rows still while the tests click on them; galleries_loop tests the movement.
    ctx = browser.new_context(viewport={'width': 1280, 'height': 900}, reduced_motion='reduce')
    ctx.add_init_script(UNLOCK)
    page = ctx.new_page()
    errors = []
    # photos.example.test is the made-up photo host in the Sheet photos test, which serves one missing photo on purpose.
    page.on('console', lambda m: errors.append(f'{page.url}: {m.text}') if m.type == 'error' and 'fonts.g' not in m.text and 'photos.example.test' not in (m.location or {}).get('url', '') else None)
    page.on('pageerror', lambda e: errors.append(f'{page.url}: {e}'))

    def every_page_loads():
        for name in PAGES:
            r = page.goto(BASE + name)
            assert r.status == 200, name
            assert page.locator('h1').count() >= 1, name + ' has no h1'
            assert page.title().endswith('Forrest General Store'), name
    check('every page loads with a title and one h1', every_page_loads)

    def files_are_stamped():
        for name in PAGES:
            page.goto(BASE + name)
            urls = page.eval_on_selector_all('script[src], link[rel=stylesheet]', "e => e.map(x => x.getAttribute('src') || x.getAttribute('href'))")
            bare = [u for u in urls if u.startswith('assets/') and '?v=' not in u]
            assert urls and not bare, (name, bare)
    check('scripts and styles carry a version, so browsers pick up changes', files_are_stamped)

    def password_screen():
        c = browser.new_context(); pg = c.new_page()
        pg.goto(BASE + 'menu.html')
        expect(pg.locator('.gate')).to_be_visible()
        expect(pg.locator('main#main')).to_be_hidden()
        pg.fill('#gate-pw', 'wrong'); pg.click('.gate button')
        expect(pg.locator('.gate-error')).to_be_visible()
        pg.evaluate(UNLOCK)
        pg.goto(BASE + 'visit.html')
        expect(pg.locator('main#main')).to_be_visible()
        expect(pg.locator('.gate')).to_have_count(0)
        c.close()
    check('preview password screen hides pages until the password is entered', password_screen)

    def links_resolve():
        seen = set(); bad = []
        for name in PAGES:
            page.goto(BASE + name)
            for href in page.eval_on_selector_all('a[href]', 'els => els.map(e => e.href)'):
                if href.startswith('http://localhost:8080/') and href.split('#')[0] not in seen:
                    seen.add(href.split('#')[0])
                    code = urllib.request.urlopen(href.split('#')[0]).status if True else 0
                    if code != 200: bad.append(href)
        assert not bad, bad
    check('every internal link works', links_resolve)

    def catering_order():
        page.goto(BASE + 'catering.html')
        expect(page.locator('.item')).to_have_count(2)
        page.get_by_role('button', name='One more Sandwich platter').click()
        page.get_by_role('button', name='One more Sandwich platter').click()
        page.get_by_role('button', name='One more Frittata').click()
        expect(page.locator('[data-pay]')).to_have_text('Pay $122.50 with Square')
        page.locator('[data-pay]').click()
        expect(page.locator('.form-status')).to_contain_text('pick-up date')
        mn = page.locator('#pickup_date').get_attribute('min')
        assert mn == '2026-12-10', mn
        page.fill('#pickup_date', '2026-12-09'); page.locator('#pickup_date').dispatch_event('change')
        expect(page.locator('#pickup_date-error')).to_contain_text('earliest pick-up')
        page.fill('#pickup_date', '2026-12-12'); page.locator('#pickup_date').dispatch_event('change')
        opts = page.eval_on_selector_all('#pickup_time option', 'o => o.map(x => x.value)')
        assert opts[0] == '08:00' and opts[-1] == '13:30', opts
        page.select_option('#pickup_time', '11:30')
        page.fill('#name', 'Kim Park'); page.fill('#phone', '0412 000 111'); page.fill('#email', 'kim@example.com'); page.fill('#notes', 'Two vegetarian')
        page.screenshot(path=str(SHOTS / 'catering-filled.png'), full_page=True)
        page.locator('[data-pay]').click()
        page.wait_for_url(re.compile('fake-square'))
        page.get_by_role('button', name='Pay (test)').click()
        page.wait_for_url(re.compile('order-received'))
        expect(page.locator('[data-title]')).to_contain_text('Thanks, Kim')
        expect(page.locator('[data-steps]')).to_contain_text('We confirm within one business day')
        page.screenshot(path=str(SHOTS / 'order-received.png'), full_page=True)
        s = state()
        o = s['orders'][-1]
        assert o['status'] == 'Paid' and o['total_cents'] == 12250 and o['pickup_date'] == '2026-12-12', o
    check('catering: choose, validate, pay, see it is paid', catering_order)

    def staff_flow():
        page.goto(BASE + 'staff.html')
        page.fill('#pin', '111111'); page.get_by_role('button', name='Sign in').click()
        expect(page.locator('[data-login-form] .form-status')).to_contain_text('not right')
        page.fill('#pin', '246810'); page.get_by_role('button', name='Sign in').click()
        expect(page.locator('[data-count-requests]')).to_have_text('1')
        page.get_by_role('button', name=re.compile('^Requests')).click()
        expect(page.locator('[data-requests-list]')).to_contain_text('Two vegetarian')
        page.screenshot(path=str(SHOTS / 'staff-requests.png'), full_page=True)
        page.locator('[data-requests-list]').get_by_role('button', name='Approve').click()
        expect(page.locator('[data-app-status]')).to_contain_text('approved')
        page.get_by_role('button', name='Calendar').click()
        page.get_by_role('button', name='Next week').click()
        expect(page.locator('[data-week-grid]')).to_contain_text('11:30am catering')
        page.screenshot(path=str(SHOTS / 'staff-calendar.png'), full_page=True)
        assert any(m['subject'].startswith('Confirmed') and m['to'] == 'kim@example.com' for m in state()['mail'])
    check('staff: wrong PIN refused, approve sends confirmation, shows on calendar', staff_flow)

    def decline_flow():
        page.goto(BASE + 'cakes.html')
        page.get_by_role('button', name='One more Carrot cake').click()
        page.fill('#pickup_date', '2026-12-11'); page.locator('#pickup_date').dispatch_event('change')
        page.select_option('#pickup_time', '09:00')
        page.fill('#name', 'Lee Ng'); page.fill('#phone', '0400 000 000'); page.fill('#email', 'lee@example.com')
        page.locator('[data-pay]').click()
        page.wait_for_url(re.compile('fake-square')); page.get_by_role('button', name='Pay (test)').click()
        page.wait_for_url(re.compile('order-received'))
        expect(page.locator('[data-title]')).to_contain_text('Thanks, Lee')
        page.goto(BASE + 'staff.html')
        page.get_by_role('button', name=re.compile('^Requests')).click()
        page.once('dialog', lambda d: d.accept('Oven is booked that day'))
        page.get_by_role('button', name='Decline and refund').click()
        expect(page.locator('[data-app-status]')).to_contain_text('declined and refunded')
        s = state()
        assert s['refunds'] and s['refunds'][-1]['amount_money']['amount'] == 4000, s['refunds']
        assert any('Oven is booked' in m['htmlBody'] for m in s['mail'] if m['to'] == 'lee@example.com')
    check('staff: decline refunds the cake order in full', decline_flow)

    def voucher_flow():
        page.goto(BASE + 'vouchers.html')
        page.locator('.choice', has_text='$100').click()
        expect(page.locator('[data-pay]')).to_have_text('Pay $100 with Square')
        page.fill('#name', 'Alex'); page.fill('#email', 'alex@example.com'); page.fill('#recipient_name', 'Jo'); page.fill('#recipient_email', 'jo@example.com')
        page.locator('[data-pay]').click()
        page.wait_for_url(re.compile('fake-square')); page.get_by_role('button', name='Pay (test)').click()
        page.wait_for_url(re.compile('order-received'))
        expect(page.locator('[data-title]')).to_contain_text('voucher is on its way')
        code = state()['vouchers'][-1]['code']
        page.goto(BASE + 'staff.html')
        page.get_by_role('button', name='Vouchers').click()
        page.fill('#v-code', code.lower()); page.get_by_role('button', name='Look up').click()
        expect(page.locator('[data-voucher-result]')).to_contain_text('$100.00 left')
        page.fill('#v-spend', '23.50'); page.get_by_role('button', name='Take off balance').click()
        expect(page.locator('[data-voucher-result]')).to_contain_text('$76.50 left')
        page.screenshot(path=str(SHOTS / 'staff-voucher.png'), full_page=True)
    check('voucher: buy, emailed, staff look up and spend', voucher_flow)

    def settings_flow():
        page.goto(BASE + 'staff.html')
        page.get_by_role('button', name='Specials and hours').click()
        page.fill('#s-specials', 'Kasundi beef pie')
        page.fill('#s-sold', 'Sausage roll')
        page.fill('#s-notice', 'Closing at 1pm on Christmas Eve')
        page.get_by_role('button', name='Save').click()
        expect(page.locator('[data-app-status]')).to_contain_text('Saved')
        page.evaluate('sessionStorage.removeItem("fgs-catalog")')
        page.goto(BASE + 'menu.html')
        expect(page.locator('[data-specials]')).to_contain_text('Kasundi beef pie')
        expect(page.locator('[data-notice]')).to_have_text('Closing at 1pm on Christmas Eve')
        expect(page.locator('[data-board] li.sold')).to_have_count(1)
        page.screenshot(path=str(SHOTS / 'menu.png'), full_page=True)
    check('staff specials, sold out and notice show on the site', settings_flow)

    def club_flow():
        page.goto(BASE + 'index.html')
        page.get_by_role('button', name='Join the club').click()
        expect(page.locator('.club-form .form-status')).to_contain_text('enter your email')
        page.fill('#club-email', 'fan@example.com'); page.get_by_role('button', name='Join the club').click()
        expect(page.locator('.club-form .form-status')).to_contain_text("You're in")
        tok = state()['club'][-1]['token']
        page.goto(BASE + 'club.html?leave=' + tok)
        expect(page.locator('[data-club-leave] .form-status')).to_contain_text('left the club')
    check('club: join, welcome, leave', club_flow)

    def supplier_flow():
        page.goto(BASE + 'index.html')
        page.get_by_role('link', name='Become a supplier').click()
        expect(page).to_have_url(re.compile(r'suppliers\.html#become-a-supplier$'))
        page.get_by_role('button', name='Send to the store').click()
        expect(page.locator('[data-supplier-form] .form-status')).to_contain_text('business name')
        expect(page.locator('#sup-business')).to_have_attribute('aria-invalid', 'true')
        page.fill('#sup-business', 'Otway Honey Co'); page.fill('#sup-name', 'Jo Bee'); page.fill('#sup-email', 'jo@example.com')
        page.fill('#sup-products', 'Raw honey and beeswax candles from Barramunga.')
        page.get_by_role('button', name='Send to the store').click()
        expect(page.locator('[data-supplier-form] .form-status')).to_contain_text("with the store now")
        m = state()['mail'][-1]
        assert m['subject'] == 'Supplier enquiry: Otway Honey Co' and m['replyTo'] == 'jo@example.com', m
    check('become a supplier: errors, send, store emailed', supplier_flow)

    def home_banner():
        page.goto(BASE + 'index.html')
        slides = page.locator('[data-gallery="featured"] a.g-link:visible')
        assert slides.count() >= 6
        page.locator('[data-gallery="featured"] a.g-link[href="cellar.html"]').first.click()
        expect(page).to_have_url(re.compile(r'cellar\.html$'))
    check('home banner slides link to their pages', home_banner)

    def galleries_loop():
        c = browser.new_context(viewport={'width': 1280, 'height': 900}); c.add_init_script(UNLOCK)
        pg = c.new_page(); pg.goto(BASE + 'index.html')
        t = pg.locator('[data-gallery="featured"] .g-track')
        t.evaluate("e => e.scrollIntoView({block: 'center'})"); pg.mouse.move(2, 2)
        left = lambda: t.evaluate('e => e.scrollLeft')
        a = left(); pg.wait_for_timeout(1500); b = left()
        assert b - a > 20, f'did not move by itself: {a} to {b}'
        # near the end of the first set it carries on into the copies, then jumps back by one set without a gap
        w = t.evaluate("e => e.querySelector('[data-copy]').offsetLeft - e.firstElementChild.offsetLeft")
        t.evaluate("(e, w) => { e.dispatchEvent(new Event('wheel')); e.scrollLeft = w - 30; }", w)
        pg.wait_for_timeout(5500); d = left()
        assert 5 < d < 200, f'did not loop: set is {w}, now at {d}'
        assert t.evaluate('e => e.scrollWidth - e.clientWidth') > w, 'would show a gap at the end'
        pg.locator('[data-gallery="featured"] [data-pause]').click(); a = left(); pg.wait_for_timeout(800)
        assert left() == a, 'pause button did not pause'
        pg.locator('[data-gallery="featured"] [data-pause]').click(); pg.mouse.move(2, 2); pg.wait_for_timeout(1000)
        assert left() > a, 'did not start again'
        t.hover(position={'x': 200, 'y': 100}); pg.wait_for_timeout(100); a = left(); pg.wait_for_timeout(600)
        assert left() == a, 'moved under the mouse'
        c.close()
    check('photo rows move by themselves, loop for ever and can be paused', galleries_loop)

    def home_album():
        c = browser.new_context(viewport={'width': 1280, 'height': 900}); c.add_init_script(UNLOCK)
        pg = c.new_page(); pg.goto(BASE + 'index.html')
        src = lambda: pg.locator('.hero-media > img').last.get_attribute('src')
        box = pg.locator('.hero-media').bounding_box()
        assert 1280 - box['x'] - box['width'] >= 40, box
        seen = [src()]
        for _ in range(2):
            pg.wait_for_function("s => { const i = document.querySelectorAll('.hero-media > img'); return !i[i.length - 1].getAttribute('src').includes(s); }", arg=seen[-1], timeout=9000)
            seen.append(src())
        assert 'shopfront' in seen[0] and len(set(seen)) == 3, seen
        pg.locator('.album-pause').click(); a = src(); pg.wait_for_timeout(6000)
        assert src() == a and pg.locator('.hero-media > img').count() == 1
        c.close()
    check('home album: white on the right, photos shuffle, pause works', home_album)

    def order_page_and_seasons():
        page.goto(BASE + 'order.html')
        expect(page.locator('[data-kind-items="catering"] li')).to_have_count(2)
        expect(page.locator('[data-kind-items="hampers"]')).to_contain_text('Christmas hamper')
        expect(page.locator('[data-voucher-amounts]')).to_have_text('$25, $50, $100')
        page.goto(BASE + 'hampers.html')
        expect(page.locator('.item')).to_contain_text('Christmas hamper')
        assert 'TO UPDATE' not in page.locator('main').inner_text()
        assert page.locator('#pickup_date').get_attribute('max') == '2026-12-24'
        # from 23 December the earliest pick-up is after Christmas, so the Christmas hamper goes
        page.evaluate("const h = JSON.parse(sessionStorage.getItem('fgs-catalog')); h.data.today = '2026-12-23'; h.at = Date.now(); sessionStorage.setItem('fgs-catalog', JSON.stringify(h))")
        page.reload()
        expect(page.locator('.empty-state')).to_contain_text("next season's hampers")
        expect(page.locator('[data-pay]')).to_be_hidden()
        page.evaluate("sessionStorage.removeItem('fgs-catalog')")
    check('order page lists prices; Christmas hamper hides after its last pick-up', order_page_and_seasons)

    def wine_cabinet():
        page.goto(BASE + 'cellar.html')
        assert page.locator('.bottle-btn').count() >= 25
        page.get_by_role('button', name='Beer', exact=True).click()
        assert page.locator('.shelf-items li:visible').count() == 7
        page.get_by_role('button', name='All', exact=True).click()
        page.locator('.bottle-btn[data-name="Fiano 2023"]').click()
        expect(page.locator('[data-bottle-dialog]')).to_be_visible()
        expect(page.locator('#bottle-title')).to_have_text('Fiano 2023')
        page.keyboard.press('Escape')
        expect(page.locator('[data-bottle-dialog]')).not_to_be_visible()
        assert page.evaluate("document.activeElement.dataset.name") == 'Fiano 2023'
    check('wine cabinet: filters, bottle details, focus returns', wine_cabinet)

    def voucher_qr_opens_staff_page():
        code = state()['vouchers'][-1]['code']
        page.evaluate("sessionStorage.clear()")
        page.goto(BASE + 'staff.html#voucher=' + code)
        expect(page.locator('[data-login-form] .form-status')).to_contain_text('Sign in to open voucher ' + code)
        page.fill('[data-login-form] input[name=pin]', '246810'); page.get_by_role('button', name='Sign in').click()
        expect(page.locator('[data-voucher-result]')).to_contain_text(code)
        assert '#' not in page.url, page.url
    check('voucher QR link opens that voucher on the staff page', voucher_qr_opens_staff_page)

    def sheet_photos():
        photo = pathlib.Path('assets/photos/shopfront-day-600.webp').read_bytes()
        page.route('https://photos.example.test/**', lambda route: route.fulfill(status=404) if 'missing' in route.request.url else route.fulfill(status=200, content_type='image/webp', body=photo))
        def add(row):
            req = urllib.request.Request('http://localhost:8080/test/gallery-row', data=json.dumps(row).encode(), method='POST')
            urllib.request.urlopen(req).read()
        add({'gallery': 'featured', 'image_url': 'https://photos.example.test/soup.webp', 'title': 'Soup Festival', 'caption': 'Sunday at the hall', 'alt': 'Bowls of soup', 'link': 'events.html', 'active': 'TRUE', 'sort': 1})
        add({'gallery': 'featured', 'image_url': 'https://photos.example.test/missing.webp', 'title': 'Not shared yet', 'alt': 'Missing', 'active': 'TRUE', 'sort': 2})
        page.evaluate('sessionStorage.removeItem("fgs-catalog")')
        page.goto(BASE + 'index.html')
        first = page.locator('[data-gallery="featured"] .g-item').first
        expect(first).to_have_attribute('data-from-sheet', '')
        expect(first).to_contain_text('Soup Festival')
        expect(page.locator('[data-gallery="featured"] .g-item', has_text='Not shared yet')).to_have_count(0)
        first.locator('a').click()
        expect(page).to_have_url(re.compile(r'events\.html$'))
    check('photos added in the Sheet show first in their gallery', sheet_photos)

    def trails_flow():
        page.goto(BASE + 'trails.html')
        for i in range(6):
            page.locator('[data-trails-cards] input').first.fill('Forrest')
            page.locator('[data-trails-cards] form').first.get_by_role('button', name='Check answer').click()
        expect(page.locator('[data-trails-progress]')).to_have_text('6 of 6 cards collected')
        expect(page.locator('[data-trails-reward]')).to_be_visible()
    check('trails game collects six cards and shows the reward', trails_flow)

    def offline_mode():
        c2 = browser.new_context()
        c2.add_init_script(UNLOCK)
        pg = c2.new_page()
        pg.route('**/assets/config.js*', lambda r: r.fulfill(body="window.FGS_API_URL='';", content_type='text/javascript'))
        pg.goto(BASE + 'catering.html')
        expect(pg.locator('.empty-state')).to_contain_text('call us')
        expect(pg.locator('[data-pay]')).to_be_hidden()
        pg.goto(BASE + 'index.html')
        expect(pg.locator('[data-test-banner]')).to_be_hidden()
        c2.close()
    check('without the server, forms say to call instead', offline_mode)

    def phone_width():
        c3 = browser.new_context(viewport={'width': 320, 'height': 700}, is_mobile=True, has_touch=True)
        c3.add_init_script(UNLOCK)
        pg = c3.new_page()
        wide = []
        for name in PAGES:
            pg.goto(BASE + name)
            pg.wait_for_timeout(150)
            w = pg.evaluate('document.documentElement.scrollWidth')
            if w > 321: wide.append(f'{name}={w}')
        pg.goto(BASE + 'index.html'); pg.screenshot(path=str(SHOTS / 'phone-home.png'), full_page=True)
        pg.get_by_role('button', name='Menu').click()
        expect(pg.locator('#site-nav')).to_be_visible()
        pg.goto(BASE + 'catering.html'); pg.wait_for_timeout(300); pg.screenshot(path=str(SHOTS / 'phone-catering.png'), full_page=True)
        small = pg.evaluate("""() => [...document.querySelectorAll('a, button, input, select')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.height && r.height < 44 && getComputedStyle(e).position !== 'absolute' && !e.closest('.hp') && !e.closest('p, li, span'); }).map(e => e.outerHTML.slice(0, 60))""")
        c3.close()
        assert not wide, wide
        assert not small, small
    check('320px wide: no sideways scroll, menu opens, targets 44px', phone_width)

    def keyboard():
        page.goto(BASE + 'index.html')
        page.keyboard.press('Tab')
        assert page.evaluate('document.activeElement.textContent') == 'Skip to content'
        page.keyboard.press('Enter')
        page.goto(BASE + 'catering.html')
        page.locator('.stepper button').first.focus()
        page.keyboard.press('Enter')
        expect(page.locator('.stepper output').first).to_have_text('0')
        page.keyboard.press('Tab'); page.keyboard.press('Enter')
        expect(page.locator('.stepper output').first).to_have_text('1')
    check('keyboard: skip link and steppers work', keyboard)

    page.goto(BASE + 'index.html'); page.wait_for_timeout(300)
    page.screenshot(path=str(SHOTS / 'home.png'), full_page=True)
    def no_owner_notes():
        for name in [n for n in PAGES if n not in ('trails.html', 'staff.html')]:
            page.goto(BASE + name); page.wait_for_timeout(100)
            text = page.locator('body').inner_text()
            assert 'TO UPDATE' not in text and 'Photo to come' not in text, name
            assert page.locator('a[href="trails.html"]').count() == 0, name + ' links to the unfinished trails page'
    check('no owner notes, empty photo boxes or links to the unfinished trails game', no_owner_notes)
    check('no console errors', lambda: (_ for _ in ()).throw(AssertionError(errors[:5])) if errors else None)
    browser.close()

for r in results: print(*r)
print(f"{sum(r[0]=='PASS' for r in results)}/{len(results)} passed")
sys.exit(0 if all(r[0] == 'PASS' for r in results) else 1)
