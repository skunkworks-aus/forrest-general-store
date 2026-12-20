'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createBackend } = require('./harness');

function fresh() {
  const b = createBackend();
  b.setNow('2026-12-03T10:00:00+11:00'); // Thursday morning in Forrest
  b.setProduct('sandwich-platter', 45);
  b.setProduct('frittata', '32.50');
  b.setProduct('carrot-cake', 40);
  b.setProduct('lake-elizabeth-pack', 28);
  b.setProduct('christmas-hamper', 120);
  return b;
}

const contact = { name: 'Sam Rivers', email: 'sam@example.com', phone: '0412 345 678' };
const catering = (extra = {}) => Object.assign({ action: 'createOrder', kind: 'catering', items: [{ id: 'sandwich-platter', qty: 2 }, { id: 'frittata', qty: 1 }], pickup_date: '2026-12-10', pickup_time: '12:00' }, contact, extra);

test('catalog shows only priced, active products and the store rules', () => {
  const b = fresh();
  const c = b.api({ action: 'catalog' });
  assert.equal(c.ok, true);
  assert.equal(c.ordering_open, true);
  assert.deepEqual(c.products.map((p) => p.id).sort(), ['carrot-cake', 'christmas-hamper', 'frittata', 'lake-elizabeth-pack', 'sandwich-platter']);
  assert.equal(c.products.find((p) => p.id === 'frittata').price_cents, 3250);
  assert.equal(c.notice_days.catering, 7);
  assert.ok(c.closed_dates.includes('2026-12-25'));
  assert.deepEqual(c.voucher_amounts, [25, 50, 100]);
});

test('ordering is closed when Square is not set up', () => {
  const b = createBackend({ props: { SQUARE_TOKEN: '' } });
  assert.equal(b.api({ action: 'catalog' }).ordering_open, false);
  const r = b.api(catering());
  assert.equal(r.ok, false);
  assert.match(r.error, /closed/);
});

test('catering order: pay, check, approve, ready, collected', () => {
  const b = fresh();
  const r = b.api(catering({ notes: 'One coeliac' }));
  assert.equal(r.ok, true, r.error);
  assert.match(r.order, /^FGS-\d+$/);
  const row = b.table('Orders')[0];
  assert.equal(row.status, 'Awaiting payment');
  assert.equal(row.total_cents, 2 * 4500 + 3250);
  assert.equal(b.square.orders[row.square_order_id].total, 12250);

  // Not paid yet
  let s = b.api({ action: 'checkOrder', order: r.order, token: row.token });
  assert.equal(s.order.status, 'Awaiting payment');
  assert.ok(s.order.pay_url);

  // Wrong token reveals nothing
  assert.equal(b.api({ action: 'checkOrder', order: r.order, token: 'nope' }).ok, false);

  const redirect = b.pay(row.square_link_id);
  assert.ok(redirect.includes('order-received.html?order=' + r.order));
  s = b.api({ action: 'checkOrder', order: r.order, token: row.token });
  assert.equal(s.order.status, 'Paid');
  assert.equal(s.order.first_name, 'Sam');
  assert.equal(s.order.pay_url, '');
  assert.equal(s.order.email, undefined, 'customer email is not exposed');
  const subjects = b.mail.map((m) => m.subject);
  assert.ok(subjects.includes('We have your order ' + r.order));
  assert.ok(subjects.some((x) => x.includes('to approve')));

  const login = b.api({ action: 'staffLogin', pin: '246810' });
  assert.equal(login.ok, true);
  const t = login.token;
  const data = b.api({ action: 'staffData', token: t });
  assert.equal(data.orders.length, 1);
  assert.equal(data.orders[0].notes, 'One coeliac');

  assert.equal(b.api({ action: 'staffAction', token: t, order: r.order, move: 'ready' }).ok, false, 'cannot skip approval');
  assert.equal(b.api({ action: 'staffAction', token: t, order: r.order, move: 'approve' }).order.status, 'Confirmed');
  assert.ok(b.mail.some((m) => m.subject === 'Confirmed: your order ' + r.order && m.to === 'sam@example.com'));
  assert.equal(b.api({ action: 'staffAction', token: t, order: r.order, move: 'approve' }).ok, false, 'no double approve');
  assert.equal(b.api({ action: 'staffAction', token: t, order: r.order, move: 'ready' }).order.status, 'Ready');
  assert.equal(b.api({ action: 'staffAction', token: t, order: r.order, move: 'collected' }).order.status, 'Collected');
});

test('declining refunds the full amount once', () => {
  const b = fresh();
  const r = b.api(catering());
  const row = b.table('Orders')[0];
  b.pay(row.square_link_id);
  b.ctx.reconcilePayments();
  assert.equal(b.table('Orders')[0].status, 'Paid');
  const t = b.api({ action: 'staffLogin', pin: '246810' }).token;
  const d = b.api({ action: 'staffAction', token: t, order: r.order, move: 'decline', note: 'Kitchen is full that day' });
  assert.equal(d.order.status, 'Declined');
  assert.equal(b.square.refunds.length, 1);
  assert.equal(b.square.refunds[0].amount_money.amount, 12250);
  assert.equal(b.square.refunds[0].payment_id, 'PAY-' + row.square_order_id);
  const email = b.mail.find((m) => m.subject.startsWith('Sorry'));
  assert.match(email.htmlBody, /Kitchen is full that day/);
  assert.match(email.htmlBody, /\$122\.50/);
  assert.equal(b.api({ action: 'staffAction', token: t, order: r.order, move: 'decline' }).ok, false);
  assert.equal(b.square.refunds.length, 1);
});

test('a failed refund changes nothing', () => {
  const b = fresh();
  const r = b.api(catering());
  b.pay(b.table('Orders')[0].square_link_id);
  b.ctx.reconcilePayments();
  const t = b.api({ action: 'staffLogin', pin: '246810' }).token;
  b.square.failNext = true;
  const d = b.api({ action: 'staffAction', token: t, order: r.order, move: 'decline' });
  assert.equal(d.ok, false);
  assert.match(d.error, /Nothing was changed/);
  assert.equal(b.table('Orders')[0].status, 'Paid');
});

test('pick-up rules', () => {
  const b = fresh();
  const err = (extra) => b.api(catering(extra));
  assert.match(err({ pickup_date: '2026-12-09' }).error, /7 days' notice. The earliest pick-up is 2026-12-10/);
  assert.match(err({ pickup_date: '2026-12-25' }).error, /not taking pick-ups/);
  assert.match(err({ pickup_time: '07:30' }).error, /between 8am and 3:30pm/);
  assert.match(err({ pickup_time: '15:45' }).error, /between/);
  assert.equal(err({ pickup_time: '15:30', email: 'late@example.com' }).ok, true);
  assert.match(err({ pickup_date: '2026-12-12', pickup_time: '14:00' }).error, /between 8am and 1:30pm/, 'Saturday closes at 2pm');
  assert.equal(err({ pickup_date: '2026-12-12', pickup_time: '13:30' }).ok, true);
  assert.match(err({ pickup_date: '' }).error, /pick-up date/);
  // picnic packs: same day, about an hour ahead
  const pic = (time) => b.api(Object.assign({ action: 'createOrder', kind: 'picnics', items: [{ id: 'lake-elizabeth-pack', qty: 1 }], pickup_date: '2026-12-03', pickup_time: time }, contact, { email: 'p' + time.replace(':', '') + '@example.com' }));
  assert.match(pic('10:30').error, /about an hour/);
  assert.equal(pic('11:00').ok, true);
  // staff block a day
  const t = b.api({ action: 'staffLogin', pin: '246810' }).token;
  assert.equal(b.api({ action: 'staffSettings', token: t, blocked_dates: '2026-12-11' }).ok, true);
  assert.match(err({ pickup_date: '2026-12-11', email: 'x@example.com' }).error, /not taking pick-ups/);
  assert.ok(b.api({ action: 'catalog' }).closed_dates.includes('2026-12-11'));
});

test('orders are checked against the Sheet, not the browser', () => {
  const b = fresh();
  assert.match(b.api(catering({ items: [{ id: 'carrot-cake', qty: 1 }] })).error, /no longer available/, 'wrong kind');
  assert.match(b.api(catering({ items: [{ id: 'mini-sausage-rolls', qty: 1 }] })).error, /no longer available/, 'unpriced');
  assert.match(b.api(catering({ items: [{ id: 'sandwich-platter', qty: 0 }] })).error, /between 1 and 50/);
  assert.equal(b.api(catering({ items: [{ id: 'sandwich-platter', qty: 2, price_cents: 1 }], email: 'cheap@example.com' })).ok, true);
  assert.equal(b.table('Orders').at(-1).total_cents, 9000, 'browser price ignored');
  assert.match(b.api(catering({ items: [] })).error, /at least one/);
  assert.match(b.api(catering({ email: 'not-an-email' })).error, /valid email/);
  assert.match(b.api(catering({ phone: '12' })).error, /phone/);
  assert.equal(b.api(catering({ website: 'spam.example' })).ok, false, 'honeypot');
  assert.equal(b.api({ action: 'nope' }).ok, false);
});

test('rate limit per email', () => {
  const b = fresh();
  for (let i = 0; i < 5; i++) assert.equal(b.api(catering()).ok, true);
  assert.match(b.api(catering()).error, /several orders/);
});

test('picnic packs confirm straight away once paid', () => {
  const b = fresh();
  const r = b.api(Object.assign({ action: 'createOrder', kind: 'picnics', items: [{ id: 'lake-elizabeth-pack', qty: 2 }], pickup_date: '2026-12-03', pickup_time: '13:00' }, contact));
  assert.equal(r.ok, true, r.error);
  const row = b.table('Orders')[0];
  b.pay(row.square_link_id);
  assert.equal(b.api({ action: 'checkOrder', order: r.order, token: row.token }).order.status, 'Confirmed');
  assert.ok(b.mail.some((m) => m.subject.startsWith('Confirmed')));
});

test('unpaid orders are abandoned after a day', () => {
  const b = fresh();
  b.api(catering());
  b.ctx.reconcilePayments();
  assert.equal(b.table('Orders')[0].status, 'Awaiting payment');
  b.advance(25 * 3600 * 1000);
  b.ctx.reconcilePayments();
  assert.equal(b.table('Orders')[0].status, 'Abandoned');
});

test('gift vouchers: buy, issue, look up, spend', () => {
  const b = fresh();
  assert.match(b.api(Object.assign({ action: 'createOrder', kind: 'voucher', voucher_amount: 75 }, contact)).error, /voucher amount/);
  const r = b.api(Object.assign({ action: 'createOrder', kind: 'voucher', voucher_amount: 50, recipient_name: 'Jo', recipient_email: 'jo@example.com', message: 'Happy birthday <3' }, contact, { phone: '' }));
  assert.equal(r.ok, true, r.error);
  const row = b.table('Orders')[0];
  b.pay(row.square_link_id);
  const s = b.api({ action: 'checkOrder', order: r.order, token: row.token });
  assert.equal(s.order.status, 'Issued');
  const v = b.table('Vouchers')[0];
  assert.match(v.code, /^FG-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.equal(v.balance_cents, 5000);
  assert.equal(v.expires, '2029-12-03');
  const toJo = b.mail.find((m) => m.to === 'jo@example.com');
  assert.ok(toJo && toJo.attachments.length === 1);
  assert.match(toJo.htmlBody, /Happy birthday &lt;3/, 'message escaped');

  const t = b.api({ action: 'staffLogin', pin: '246810' }).token;
  let L = b.api({ action: 'staffVoucher', token: t, code: v.code.toLowerCase() });
  assert.equal(L.voucher.balance_cents, 5000);
  L = b.api({ action: 'staffVoucher', token: t, code: v.code, spend_cents: 1350 });
  assert.equal(L.voucher.balance_cents, 3650);
  assert.match(b.api({ action: 'staffVoucher', token: t, code: v.code, spend_cents: 9999 }).error, /more than/);
  assert.equal(b.table('Vouchers')[0].balance_cents, 3650);
  assert.match(b.api({ action: 'staffVoucher', token: t, code: 'FG-XXXX-XXXX' }).error, /No voucher/);
});

test('staff page needs the PIN and locks out guessing', () => {
  const b = fresh();
  assert.equal(b.api({ action: 'staffData' }).field, 'auth');
  assert.equal(b.api({ action: 'staffData', token: 'made-up' }).field, 'auth');
  assert.equal(b.api({ action: 'staffAction', token: 'x', order: 'FGS-1001', move: 'decline' }).field, 'auth');
  assert.equal(b.api({ action: 'staffSettings', token: 'x', notice: 'hacked' }).field, 'auth');
  for (let i = 0; i < 8; i++) assert.match(b.api({ action: 'staffLogin', pin: '000000' }).error, /not right/);
  assert.match(b.api({ action: 'staffLogin', pin: '246810' }).error, /Too many tries/);
  b.advance(16 * 60 * 1000);
  assert.equal(b.api({ action: 'staffLogin', pin: '246810' }).ok, true);
});

test('staff sessions expire after 6 hours', () => {
  const b = fresh();
  const t = b.api({ action: 'staffLogin', pin: '246810' }).token;
  assert.equal(b.api({ action: 'staffData', token: t }).ok, true);
  b.advance(6 * 3600 * 1000 + 1000);
  assert.equal(b.api({ action: 'staffData', token: t }).field, 'auth');
});

test('specials and hours from the staff page reach the website', () => {
  const b = fresh();
  const t = b.api({ action: 'staffLogin', pin: '246810' }).token;
  assert.match(b.api({ action: 'staffSettings', token: t, hours_weekday: '8 till 4' }).error, /08:00-16:00/);
  assert.equal(b.api({ action: 'staffSettings', token: t, specials: 'Kasundi beef\nPumpkin soup', sold_out: 'Sausage rolls', notice: 'Closing at 1pm today', hours_weekday: '08:00-15:00' }).ok, true);
  const c = b.api({ action: 'catalog' });
  assert.deepEqual(c.specials, ['Kasundi beef', 'Pumpkin soup']);
  assert.deepEqual(c.sold_out, ['Sausage rolls']);
  assert.equal(c.notice, 'Closing at 1pm today');
  assert.equal(c.hours.weekday, '08:00-15:00');
  assert.match(b.api(catering({ pickup_time: '15:00' })).error, /between 8am and 2:30pm/);
  assert.equal(b.api({ action: 'staffSettings', token: t, ordering_open: false }).ok, true);
  assert.equal(b.api({ action: 'catalog' }).ordering_open, false);
});

test('club: join once, leave with the link', () => {
  const b = fresh();
  assert.match(b.api({ action: 'joinClub', email: 'nope' }).error, /valid email/);
  assert.equal(b.api({ action: 'joinClub', email: 'Fan@Example.com' }).ok, true);
  assert.equal(b.api({ action: 'joinClub', email: 'fan@example.com' }).ok, true);
  assert.equal(b.table('Club').length, 1);
  assert.equal(b.mail.filter((m) => m.to === 'fan@example.com').length, 1, 'one welcome email');
  const token = b.table('Club')[0].token;
  assert.ok(b.mail[0].htmlBody.includes('club.html?leave=' + token));
  assert.equal(b.api({ action: 'leaveClub', token }).ok, true);
  assert.equal(b.table('Club')[0].status, 'Left');
  assert.equal(b.api({ action: 'leaveClub', token: 'guess' }).ok, false);
});

test('customer input is escaped in emails', () => {
  const b = fresh();
  const r = b.api(catering({ name: '<img src=x onerror=alert(1)> Sam', notes: '<script>x</script>' }));
  b.pay(b.table('Orders')[0].square_link_id);
  b.ctx.reconcilePayments();
  for (const m of b.mail) {
    assert.ok(!m.htmlBody.includes('<img src=x'), m.subject);
    assert.ok(!m.htmlBody.includes('<script>'), m.subject);
  }
  assert.ok(r.ok);
});

test('a mobile number typed without spaces keeps its leading zero in the Sheet', () => {
  const b = fresh();
  const r = b.api(catering({ phone: '0412345678' }));
  assert.equal(r.ok, true);
  assert.equal(String(b.table('Orders')[0].phone), '0412345678');
});

test('a failed email is logged and does not hide a payment that went through', () => {
  const b = fresh();
  const r = b.api(catering());
  const row = b.table('Orders')[0];
  b.ctx.__mailDown = true;
  b.pay(row.square_link_id);
  const s = b.api({ action: 'checkOrder', order: r.order, token: row.token });
  assert.equal(s.ok, true);
  assert.equal(s.order.status, 'Paid');
  assert.ok(b.table('Log').some((l) => l.action === 'email failed'));
});

test('supplier enquiry emails the store, replies go to the maker', () => {
  const b = fresh();
  const ok = b.api({ action: 'supplierEnquiry', business: 'Otway Honey Co', name: 'Jo Bee', email: 'Jo@Example.com', phone: '0400 000 000', place: 'Barramunga', products: 'Raw honey from hives in the Otways.\nAlso beeswax candles.' });
  assert.equal(ok.ok, true);
  const m = b.mail[b.mail.length - 1];
  assert.equal(m.to, 'forrestgeneralstore@gmail.com');
  assert.equal(m.replyTo, 'jo@example.com');
  assert.match(m.subject, /Supplier enquiry: Otway Honey Co/);
  assert.match(m.htmlBody, /beeswax candles/);
});

test('supplier enquiry checks its fields, escapes text and ignores bots', () => {
  const b = fresh();
  assert.equal(b.api({ action: 'supplierEnquiry', business: '', name: 'Jo', email: 'jo@example.com', products: 'Raw honey from the Otways' }).field, 'business');
  assert.equal(b.api({ action: 'supplierEnquiry', business: 'X', name: 'Jo', email: 'nope', products: 'Raw honey from the Otways' }).field, 'email');
  assert.equal(b.api({ action: 'supplierEnquiry', business: 'X', name: 'Jo', email: 'jo@example.com', products: 'honey' }).field, 'products');
  const sent = b.mail.length;
  assert.equal(b.api({ action: 'supplierEnquiry', business: 'X', name: 'Jo', email: 'jo@example.com', products: 'Raw honey from the Otways', website: 'spam' }).ok, false);
  assert.equal(b.mail.length, sent);
  b.api({ action: 'supplierEnquiry', business: '<b>Bad</b>', name: 'Jo', email: 'jo2@example.com', products: '<script>x</script> honey and wax' });
  assert.doesNotMatch(b.mail[b.mail.length - 1].htmlBody, /<\s*script|<\s*b>bad/i);
});

test('supplier enquiry is rate limited per email', () => {
  const b = fresh();
  const req = { action: 'supplierEnquiry', business: 'Otway Honey Co', name: 'Jo', email: 'jo@example.com', products: 'Raw honey from the Otways' };
  for (let i = 0; i < 3; i++) assert.equal(b.api(req).ok, true);
  assert.equal(b.api(req).ok, false);
});

test('voucher PDF carries a QR code for the staff page and the code in words', () => {
  const b = fresh();
  const r = b.api(Object.assign({ action: 'createOrder', kind: 'voucher', voucher_amount: 50, recipient_name: 'Jo', message: 'Enjoy' }, contact));
  const row = b.table('Orders')[0];
  b.pay(row.square_link_id);
  b.api({ action: 'checkOrder', order: r.order, token: row.token });
  const code = b.table('Vouchers')[0].code;
  const pdf = b.mail.find((m) => m.to === contact.email && m.attachments).attachments[0];
  assert.match(pdf.name, new RegExp(code));
  assert.match(pdf.html, new RegExp('<strong>' + code + '</strong>'));
  assert.match(pdf.html, /aria-label="QR code"/);
  assert.equal(b.ctx.voucherQrUrl_(code), 'http://localhost:8080/staff.html#voucher=' + code);
  // The QR table has one cell per module plus a 4-module quiet zone, and dark cells.
  const rows = pdf.html.match(/<table style="border-collapse:collapse;border-spacing:0"[^>]*>(.*?)<\/table>/)[1].split('<tr>').length - 1;
  assert.ok(rows >= 25 + 8, 'QR rows ' + rows);
  assert.ok((pdf.html.match(/background:#232323/g) || []).length > 100);
});

test('Galleries tab: only active, valid rows, Drive links converted, text cleaned', () => {
  const b = fresh();
  const sh = b.ss.getSheetByName('Galleries');
  assert.ok(sh, 'setup makes the Galleries tab');
  const add = (r) => sh.appendRow(['gallery', 'image_url', 'title', 'caption', 'alt', 'link', 'active', 'sort'].map((k) => (r[k] === undefined ? '' : r[k])));
  add({ gallery: 'featured', image_url: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/view?usp=sharing', title: 'Soup Festival', caption: 'Sunday at the hall', alt: 'Bowls of soup', link: 'events.html', active: 'TRUE', sort: 2 });
  add({ gallery: 'featured', image_url: 'https://example.com/a.jpg', title: 'First', caption: '', alt: 'A thing', link: 'javascript:alert(1)', active: 'TRUE', sort: 1 });
  add({ gallery: 'featured', image_url: 'http://insecure.example.com/b.jpg', alt: 'No https', active: 'TRUE' });
  add({ gallery: 'featured', image_url: 'https://example.com/c.jpg', alt: '', active: 'TRUE' });
  add({ gallery: 'featured', image_url: 'https://example.com/d.jpg', alt: 'Turned off', active: 'FALSE' });
  add({ gallery: 'nope', image_url: 'https://example.com/e.jpg', alt: 'Unknown gallery', active: 'TRUE' });
  add({ gallery: 'shelves', image_url: 'javascript:alert(1)', alt: 'Bad', active: 'TRUE' });
  const g = b.api({ action: 'catalog' }).galleries;
  assert.deepEqual(Object.keys(g), ['featured']);
  assert.equal(g.featured.length, 2);
  assert.equal(g.featured[0].title, 'First');
  assert.equal(g.featured[0].link, undefined, 'javascript: link dropped');
  assert.equal(g.featured[1].src, 'https://lh3.googleusercontent.com/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345=w1200');
  assert.equal(g.featured[1].link, 'events.html');
});

test('catalog still works when the Galleries tab is missing', () => {
  const b = fresh();
  delete b.ss.tabs.Galleries;
  b.cache.remove('catalog');
  const c = b.api({ action: 'catalog' });
  assert.equal(c.ok, true);
  assert.deepEqual(c.galleries, {});
});
