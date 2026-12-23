/**
 * Forrest General Store ordering server.
 *
 * Runs as a Google Apps Script web app, bound to the store's Google Sheet.
 * The Sheet is the database; Square takes payments; Gmail sends the emails.
 * Setup steps are in apps-script/README.md.
 * qrcode.gs (in the same project) draws the QR codes on gift vouchers.
 */

var TZ = 'Australia/Melbourne';
var SQUARE_VERSION = '2025-01-23';
var CURRENCY = 'AUD';
var KINDS = ['catering', 'cakes', 'picnics', 'hampers', 'voucher'];
var NEEDS_APPROVAL = { catering: true, cakes: true, hampers: true, picnics: false, voucher: false };

var TABLES = {
  Products: ['id', 'kind', 'name', 'description', 'price', 'active', 'sort'],
  Orders: ['id', 'created', 'status', 'kind', 'name', 'email', 'phone', 'pickup_date', 'pickup_time',
    'items', 'items_json', 'total_cents', 'notes', 'square_link_id', 'square_order_id',
    'square_payment_id', 'pay_url', 'token', 'updated', 'staff_note', 'voucher_json'],
  Vouchers: ['code', 'order_id', 'value_cents', 'balance_cents', 'created', 'expires', 'buyer_email',
    'recipient_name', 'recipient_email', 'message', 'history'],
  Club: ['email', 'joined', 'token', 'status'],
  Settings: ['key', 'value', 'what it does'],
  Galleries: ['gallery', 'image_url', 'title', 'caption', 'alt', 'link', 'active', 'sort'],
  Log: ['time', 'action', 'detail']
};

var DEFAULT_SETTINGS = [
  ['store_name', 'Forrest General Store', 'Name on emails'],
  ['store_email', 'forrestgeneralstore@gmail.com', 'Reply-to address on emails'],
  ['staff_email', 'forrestgeneralstore@gmail.com', 'Where new-order alerts go'],
  ['store_phone', '(03) 5236 6496', 'Phone shown in emails'],
  ['hours_weekday', '08:00-16:00', 'Monday to Friday opening hours, 24-hour clock'],
  ['hours_weekend', '08:00-14:00', 'Saturday and Sunday opening hours'],
  ['closed_dates', '2026-12-25,2026-12-26,2027-12-25,2027-12-26', 'Dates the store is closed, comma separated (YYYY-MM-DD)'],
  ['blocked_dates', '', 'Dates you will not take pick-ups, comma separated'],
  ['notice_days_catering', '7', 'Days of notice for catering'],
  ['notice_days_cakes', '7', 'Days of notice for whole cakes'],
  ['notice_days_hampers', '2', 'Days of notice for hampers (TO UPDATE with the owner)'],
  ['picnic_lead_minutes', '60', 'Minutes between ordering a picnic pack and pick-up'],
  ['voucher_amounts', '25,50,100', 'Gift voucher amounts in dollars (TO UPDATE with the owner)'],
  ['voucher_years', '3', 'Years a voucher lasts. Australian law needs at least 3'],
  ['specials', '', 'Today\'s specials, one per line'],
  ['sold_out', '', 'Sold out today, one per line'],
  ['notice', '', 'Short notice shown at the top of the site, e.g. Closing at 1pm today'],
  ['ordering_open', 'TRUE', 'FALSE turns off online ordering']
];

// ---------------------------------------------------------------- web app

function doGet(e) {
  return json_({ ok: true, service: 'forrest-general-store', time: new Date().toISOString() });
}

function doPost(e) {
  var req;
  try {
    req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return json_({ ok: false, error: 'Bad request.' });
  }
  var handler = ROUTES[req.action];
  if (!handler) return json_({ ok: false, error: 'Unknown action.' });
  try {
    return json_(handler(req));
  } catch (err) {
    if (err && err.userMessage) return json_({ ok: false, error: err.userMessage, field: err.field || null });
    log_('error', req.action + ': ' + (err && err.stack || err));
    return json_({ ok: false, error: 'Something went wrong on our side. Please call (03) 5236 6496.' });
  }
}

var ROUTES = {
  catalog: catalog,
  createOrder: createOrder,
  checkOrder: checkOrder,
  joinClub: joinClub,
  leaveClub: leaveClub,
  supplierEnquiry: supplierEnquiry,
  staffLogin: staffLogin,
  staffData: staffGuard_(staffData),
  staffAction: staffGuard_(staffAction),
  staffVoucher: staffGuard_(staffVoucher),
  staffSettings: staffGuard_(staffSettings)
};

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function UserError(message, field) {
  this.userMessage = message;
  this.field = field;
}

function fail_(message, field) {
  throw new UserError(message, field);
}

// ---------------------------------------------------------------- public

function catalog() {
  var cache = CacheService.getScriptCache();
  var hit = cache.get('catalog');
  if (hit) return JSON.parse(hit);
  var s = settings_();
  var products = readTable_('Products').rows
    .filter(function (p) { return isTrue_(p.active) && priceCents_(p.price) > 0 && KINDS.indexOf(p.kind) >= 0; })
    .sort(function (a, b) { return (Number(a.sort) || 0) - (Number(b.sort) || 0); })
    .map(function (p) {
      return { id: String(p.id), kind: p.kind, name: String(p.name), description: String(p.description || ''), price_cents: priceCents_(p.price) };
    });
  var out = {
    ok: true,
    ordering_open: isTrue_(s.ordering_open) && squareReady_(),
    products: products,
    today: today_(),
    hours: { weekday: s.hours_weekday, weekend: s.hours_weekend },
    closed_dates: list_(s.closed_dates).concat(list_(s.blocked_dates)),
    notice_days: { catering: num_(s.notice_days_catering, 7), cakes: num_(s.notice_days_cakes, 7), hampers: num_(s.notice_days_hampers, 2), picnics: 0 },
    picnic_lead_minutes: num_(s.picnic_lead_minutes, 60),
    voucher_amounts: list_(s.voucher_amounts).map(Number).filter(function (n) { return n > 0; }),
    specials: lines_(s.specials),
    sold_out: lines_(s.sold_out),
    notice: String(s.notice || ''),
    galleries: sheetGalleries_()
  };
  cache.put('catalog', JSON.stringify(out), 60);
  return out;
}

var GALLERY_NAMES = ['featured', 'makers', 'shelves', 'gifts', 'pie-warmer', 'coffee', 'cabinet', 'visit', 'order', 'album'];

/** Photos staff add in the Galleries tab. They show first in that gallery on the website. A broken row is skipped, never shown. */
function sheetGalleries_() {
  var out = {};
  var t;
  try { t = readTable_('Galleries'); } catch (e) { return out; } // tab not made yet: the site shows its built-in photos
  t.rows
    .filter(function (r) { return isTrue_(r.active) && GALLERY_NAMES.indexOf(String(r.gallery).trim()) >= 0; })
    .sort(function (a, b) { return (Number(a.sort) || 0) - (Number(b.sort) || 0); })
    .forEach(function (r) {
      var src = photoUrl_(r.image_url);
      var alt = clean_(r.alt, 200);
      if (!src || !alt) return; // a photo needs a working link and a description for people who can't see it
      var item = { src: src, alt: alt, title: clean_(r.title, 80), caption: clean_(r.caption, 160) };
      var link = linkUrl_(r.link);
      if (link) item.link = link;
      var g = String(r.gallery).trim();
      (out[g] = out[g] || []).push(item);
    });
  return out;
}

/** A photo address staff can paste: a Google Drive share link (the file must be shared as "anyone with the link") or any https image. */
function photoUrl_(v) {
  var u = String(v || '').trim();
  var drive = u.match(/^https:\/\/drive\.google\.com\/(?:file\/d\/|open\?id=|uc\?(?:export=\w+&)?id=)([\w-]{20,})/);
  if (drive) return 'https://lh3.googleusercontent.com/d/' + drive[1] + '=w1200';
  return /^https:\/\/[^\s"'<>]+$/.test(u) && u.length < 600 ? u : '';
}

/** Where a slide links to: a page of this site (like events.html) or an https address. */
function linkUrl_(v) {
  var u = String(v || '').trim();
  if (/^[a-z0-9-]+\.html(#[a-z0-9-]+)?$/.test(u)) return u;
  return /^https:\/\/[^\s"'<>]+$/.test(u) && u.length < 600 ? u : '';
}

function createOrder(req) {
  if (req.website) fail_('Please try again.'); // honeypot: people never fill it
  var s = settings_();
  if (!isTrue_(s.ordering_open) || !squareReady_()) fail_('Online ordering is closed right now. Please call (03) 5236 6496.');

  var kind = String(req.kind || '');
  if (KINDS.indexOf(kind) < 0) fail_('Please choose what you would like to order.');

  var name = clean_(req.name, 80);
  var email = clean_(req.email, 120).toLowerCase();
  var phone = clean_(req.phone, 20);
  var notes = clean_(req.notes, 500);
  if (name.length < 2) fail_('Please enter your name.', 'name');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) fail_('Please enter a valid email address.', 'email');
  if (kind !== 'voucher' && phone.replace(/\D/g, '').length < 8) fail_('Please enter a phone number we can call.', 'phone');

  var lines = [];
  var voucher = null;
  var pickupDate = '';
  var pickupTime = '';

  if (kind === 'voucher') {
    var dollars = Number(req.voucher_amount);
    if (list_(s.voucher_amounts).map(Number).indexOf(dollars) < 0) fail_('Please choose a voucher amount.', 'voucher_amount');
    voucher = {
      recipient_name: clean_(req.recipient_name, 80),
      recipient_email: clean_(req.recipient_email, 120).toLowerCase(),
      message: clean_(req.message, 200)
    };
    if (voucher.recipient_email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(voucher.recipient_email)) fail_('Please check the recipient\'s email address.', 'recipient_email');
    lines.push({ id: 'voucher-' + dollars, name: '$' + dollars + ' gift voucher', qty: 1, price_cents: dollars * 100 });
  } else {
    var products = {};
    readTable_('Products').rows.forEach(function (p) { products[String(p.id)] = p; });
    var items = Array.isArray(req.items) ? req.items : [];
    items.forEach(function (it) {
      var p = products[String(it.id)];
      var qty = Math.floor(Number(it.qty));
      if (!p || p.kind !== kind || !isTrue_(p.active) || priceCents_(p.price) <= 0) fail_('Something in your order is no longer available. Please refresh the page.');
      if (!(qty >= 1 && qty <= 50)) fail_('Please choose between 1 and 50 of each item.');
      lines.push({ id: String(p.id), name: String(p.name), qty: qty, price_cents: priceCents_(p.price) });
    });
    if (!lines.length) fail_('Please choose at least one item.');
    pickupDate = String(req.pickup_date || '');
    pickupTime = String(req.pickup_time || '');
    checkPickup_(kind, pickupDate, pickupTime, s);
  }

  var total = lines.reduce(function (t, l) { return t + l.qty * l.price_cents; }, 0);
  if (total <= 0 || total > 500000) fail_('Orders over $5,000 need a phone call: (03) 5236 6496.');

  // Counted only once the order is valid, so fixing a typo never locks anyone out.
  rateLimit_('order:' + email, 5, 3600, 'You have made several orders in the last hour. Please call us to order more.');
  rateLimit_('order:all', 80, 3600, 'Online ordering is busy right now. Please call (03) 5236 6496.');

  var id = newOrderId_();
  var token = randomToken_(24);
  var now = isoNow_();
  var order = {
    id: id, created: now, status: 'Awaiting payment', kind: kind, name: name, email: email, phone: phone,
    pickup_date: pickupDate, pickup_time: pickupTime,
    items: lines.map(function (l) { return l.qty + ' × ' + l.name; }).join('\n'),
    items_json: JSON.stringify(lines), total_cents: total, notes: notes, token: token, updated: now,
    voucher_json: voucher ? JSON.stringify(voucher) : ''
  };

  var link = squareCreateLink_(order, lines, email);
  order.square_link_id = link.id;
  order.square_order_id = link.order_id;
  order.pay_url = link.url;
  appendRecord_('Orders', order);
  log_('order created', id + ' ' + kind + ' $' + (total / 100).toFixed(2));
  return { ok: true, order: id, pay_url: link.url };
}

function checkOrder(req) {
  var found = findOrder_(String(req.order || ''));
  if (!found || found.rec.token !== String(req.token || '')) fail_('We could not find that order.');
  var o = found.rec;
  if (o.status === 'Awaiting payment') {
    o = reconcileOne_(found) || o;
  }
  return { ok: true, order: publicOrder_(o) };
}

function joinClub(req) {
  if (req.website) fail_('Please try again.');
  var email = clean_(req.email, 120).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) fail_('Please enter a valid email address.', 'email');
  rateLimit_('club:' + email, 3, 3600, 'Please try again later.');
  rateLimit_('club:all', 200, 3600, 'Please try again later.');
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var t = readTable_('Club');
    var existing = t.rows.filter(function (r) { return String(r.email).toLowerCase() === email; })[0];
    var token;
    if (existing) {
      token = existing.token;
      if (existing.status !== 'Subscribed') updateRecord_('Club', existing._row, { status: 'Subscribed' });
      else return { ok: true };
    } else {
      token = randomToken_(20);
      appendRecord_('Club', { email: email, joined: isoNow_(), token: token, status: 'Subscribed' });
    }
    var s = settings_();
    var unsub = siteUrl_() + 'club.html?leave=' + encodeURIComponent(token);
    sendEmail_(email, 'Welcome to the Forrest club',
      '<p>Thanks for joining. Now and then we will send seasonal hampers, specials and what is on in Forrest.</p>' +
      '<p><a href="' + esc_(unsub) + '">Leave the club</a> at any time.</p>', s);
  } finally {
    lock.releaseLock();
  }
  return { ok: true };
}

/** A maker or grower asking to sell through the store. Emails the store; nothing is stored but a log line. */
function supplierEnquiry(req) {
  if (req.website) fail_('Please try again.');
  var business = clean_(req.business, 120);
  var name = clean_(req.name, 80);
  var email = clean_(req.email, 120).toLowerCase();
  var phone = clean_(req.phone, 30);
  var place = clean_(req.place, 80);
  var products = clean_(req.products, 1500);
  if (!business) fail_('Please enter your business name.', 'business');
  if (!name) fail_('Please enter your name.', 'name');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) fail_('Please enter a valid email address.', 'email');
  if (products.length < 10) fail_('Please tell us a little about what you make.', 'products');
  rateLimit_('supplier:' + email, 3, 3600, 'Please try again later.');
  rateLimit_('supplier:all', 30, 3600, 'Please try again later.');
  var s = settings_();
  var to = s.staff_email || s.store_email;
  if (!to) fail_('Please email us instead.');
  sendEmail_(to, 'Supplier enquiry: ' + business,
    '<p><strong>' + esc_(business) + '</strong>' + (place ? ' · ' + esc_(place) : '') + '</p>' +
    '<p>' + esc_(name) + ' · ' + esc_(email) + (phone ? ' · ' + esc_(phone) : '') + '</p>' +
    '<p>' + esc_(products).replace(/\n/g, '<br>') + '</p>' +
    '<p>Reply to this email to answer them directly.</p>', s, null, email);
  log_('supplier enquiry', business + ' ' + email);
  return { ok: true };
}

function leaveClub(req) {
  var token = String(req.token || '');
  var t = readTable_('Club');
  var r = t.rows.filter(function (x) { return x.token && x.token === token; })[0];
  if (!r) fail_('That link has expired. Reply to any club email and we will remove you.');
  updateRecord_('Club', r._row, { status: 'Left' });
  return { ok: true };
}

// ---------------------------------------------------------------- pick-up rules

function checkPickup_(kind, date, time, s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fail_('Please choose a pick-up date.', 'pickup_date');
  if (!/^\d{2}:\d{2}$/.test(time)) fail_('Please choose a pick-up time.', 'pickup_time');
  var closed = list_(s.closed_dates).concat(list_(s.blocked_dates));
  if (closed.indexOf(date) >= 0) fail_('We are not taking pick-ups that day. Please choose another date.', 'pickup_date');
  var today = today_();
  var days = daysBetween_(today, date);
  var notice = { catering: num_(s.notice_days_catering, 7), cakes: num_(s.notice_days_cakes, 7), hampers: num_(s.notice_days_hampers, 2), picnics: 0 }[kind];
  if (days < notice) fail_('Please give us ' + notice + ' days\' notice. The earliest pick-up is ' + addDays_(today, notice) + '.', 'pickup_date');
  if (days > 120) fail_('We take orders up to four months ahead.', 'pickup_date');
  var hours = hoursFor_(date, s);
  var mins = toMinutes_(time);
  if (mins % 30 !== 0 || mins < hours.open || mins > hours.close - 30) {
    fail_('Please choose a time between ' + fromMinutes_(hours.open) + ' and ' + fromMinutes_(hours.close - 30) + '.', 'pickup_time');
  }
  if (kind === 'picnics' && days === 0) {
    var nowMins = toMinutes_(Utilities.formatDate(new Date(), TZ, 'HH:mm'));
    if (mins < nowMins + num_(s.picnic_lead_minutes, 60)) fail_('Picnic packs need about an hour. Please choose a later time.', 'pickup_time');
  }
}

function hoursFor_(date, s) {
  var dow = new Date(date + 'T12:00:00Z').getUTCDay();
  var spec = (dow === 0 || dow === 6) ? s.hours_weekend : s.hours_weekday;
  var parts = String(spec || '08:00-16:00').split('-');
  return { open: toMinutes_(parts[0]), close: toMinutes_(parts[1]) };
}

// ---------------------------------------------------------------- Square

function squareReady_() {
  var p = PropertiesService.getScriptProperties();
  return !!(p.getProperty('SQUARE_TOKEN') && p.getProperty('SQUARE_LOCATION_ID') && p.getProperty('SITE_URL'));
}

function squareFetch_(method, path, body) {
  var p = PropertiesService.getScriptProperties();
  var base = p.getProperty('SQUARE_ENV') === 'production' ? 'https://connect.squareup.com' : 'https://connect.squareupsandbox.com';
  var res = UrlFetchApp.fetch(base + path, {
    method: method,
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + p.getProperty('SQUARE_TOKEN'), 'Square-Version': SQUARE_VERSION },
    payload: body ? JSON.stringify(body) : undefined,
    muteHttpExceptions: true
  });
  var code = res.getResponseCode();
  var data = {};
  try { data = JSON.parse(res.getContentText() || '{}'); } catch (e) { data = {}; }
  if (code >= 300) {
    log_('square error', method + ' ' + path + ' ' + code + ' ' + res.getContentText().slice(0, 500));
    var err = new Error('Square ' + code);
    err.square = data;
    throw err;
  }
  return data;
}

function squareCreateLink_(order, lines, email) {
  var p = PropertiesService.getScriptProperties();
  var redirect = siteUrl_() + 'order-received.html?order=' + encodeURIComponent(order.id) + '&t=' + encodeURIComponent(order.token);
  var data;
  try {
    data = squareFetch_('post', '/v2/online-checkout/payment-links', {
      idempotency_key: order.id + '-' + order.token.slice(0, 8),
      description: 'Forrest General Store order ' + order.id,
      order: {
        location_id: p.getProperty('SQUARE_LOCATION_ID'),
        reference_id: order.id,
        line_items: lines.map(function (l) {
          return { name: l.name, quantity: String(l.qty), base_price_money: { amount: l.price_cents, currency: CURRENCY } };
        })
      },
      checkout_options: { redirect_url: redirect, ask_for_shipping_address: false },
      pre_populated_data: { buyer_email: email }
    });
  } catch (e) {
    fail_('We could not start the payment. Please try again, or call (03) 5236 6496.');
  }
  var link = data.payment_link || {};
  if (!link.url || !link.order_id) fail_('We could not start the payment. Please try again, or call (03) 5236 6496.');
  return link;
}

/** Asks Square whether an order has been paid. Returns the payment id, or ''. */
function squarePaidPaymentId_(squareOrderId) {
  var data = squareFetch_('get', '/v2/orders/' + encodeURIComponent(squareOrderId));
  var o = data.order || {};
  var tenders = o.tenders || [];
  var due = o.net_amount_due_money ? Number(o.net_amount_due_money.amount) : null;
  if (tenders.length && (due === 0 || o.state === 'COMPLETED' || due === null)) return String(tenders[0].payment_id || tenders[0].id || '');
  return '';
}

function squareRefund_(order) {
  var data = squareFetch_('post', '/v2/refunds', {
    idempotency_key: 'refund-' + order.id,
    payment_id: order.square_payment_id,
    amount_money: { amount: Number(order.total_cents), currency: CURRENCY },
    reason: 'Forrest General Store could not take order ' + order.id
  });
  return data.refund || {};
}

// ---------------------------------------------------------------- payment checks

/** Runs every 10 minutes (see installTriggers). Marks paid orders and drops abandoned ones. */
function reconcilePayments() {
  var t = readTable_('Orders');
  var cutoff = Date.now() - 24 * 3600 * 1000;
  t.rows.forEach(function (r) {
    if (r.status !== 'Awaiting payment') return;
    try {
      var updated = reconcileOne_({ rec: r });
      if (updated && updated.status === 'Awaiting payment' && new Date(r.created).getTime() < cutoff) {
        updateRecord_('Orders', r._row, { status: 'Abandoned', updated: isoNow_() });
      }
    } catch (e) {
      log_('reconcile error', r.id + ' ' + e);
    }
  });
}

function reconcileOne_(found) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var fresh = findOrder_(found.rec.id);
    var r = fresh.rec;
    if (r.status !== 'Awaiting payment' || !r.square_order_id) return r;
    var paymentId = squarePaidPaymentId_(r.square_order_id);
    if (!paymentId) return r;
    var patch = { square_payment_id: paymentId, updated: isoNow_() };
    var s = settings_();
    if (r.kind === 'voucher') {
      var v = issueVoucher_(r, s);
      patch.status = 'Issued';
      patch.staff_note = 'Voucher ' + v.code + ' issued';
    } else if (NEEDS_APPROVAL[r.kind]) {
      patch.status = 'Paid';
    } else {
      patch.status = 'Confirmed';
    }
    updateRecord_('Orders', r._row, patch);
    for (var k in patch) r[k] = patch[k];
    if (r.kind !== 'voucher') {
      emailCustomer_(r, NEEDS_APPROVAL[r.kind] ? 'paid' : 'confirmed', s);
      emailStaff_(r, s);
    }
    log_('paid', r.id);
    return r;
  } finally {
    lock.releaseLock();
  }
}

// ---------------------------------------------------------------- vouchers

function issueVoucher_(order, s) {
  var v = JSON.parse(order.voucher_json || '{}');
  var lines = JSON.parse(order.items_json || '[]');
  var value = lines.length ? lines[0].price_cents : 0;
  var years = Math.max(3, num_(s.voucher_years, 3));
  var code;
  var existing = {};
  readTable_('Vouchers').rows.forEach(function (x) { existing[x.code] = true; });
  do { code = voucherCode_(); } while (existing[code]);
  var created = today_();
  var expires = (Number(created.slice(0, 4)) + years) + created.slice(4);
  appendRecord_('Vouchers', {
    code: code, order_id: order.id, value_cents: value, balance_cents: value, created: created, expires: expires,
    buyer_email: order.email, recipient_name: v.recipient_name || '', recipient_email: v.recipient_email || '',
    message: v.message || '', history: created + ' issued $' + (value / 100).toFixed(2)
  });
  var html = voucherHtml_(code, value, expires, v, order, s);
  var pdf = Utilities.newBlob(html, 'text/html', 'voucher.html').getAs('application/pdf').setName('Forrest-General-voucher-' + code + '.pdf');
  var body = '<p>Thanks, ' + esc_(order.name) + '. Your $' + (value / 100).toFixed(0) + ' gift voucher is attached, ready to print or forward.</p>' +
    '<p>Code: <strong>' + code + '</strong><br>Use it in store before ' + longDate_(expires) + '.</p>';
  sendEmail_(order.email, 'Your Forrest General gift voucher', body, s, [pdf]);
  if (v.recipient_email) {
    sendEmail_(v.recipient_email, (order.name + ' sent you a Forrest General gift voucher'),
      '<p>' + esc_(order.name) + ' sent you a $' + (value / 100).toFixed(0) + ' voucher for Forrest General Store.</p>' +
      (v.message ? '<p>"' + esc_(v.message) + '"</p>' : '') +
      '<p>Code: <strong>' + code + '</strong><br>Use it in store at 33 Grant St, Forrest before ' + longDate_(expires) + '.</p>', s, [pdf]);
  }
  return { code: code };
}

function voucherCode_() {
  var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  var out = 'FG-';
  for (var i = 0; i < 8; i++) {
    if (i === 4) out += '-';
    out += chars.charAt(randomInt_(chars.length));
  }
  return out;
}

/** The address in the voucher's QR code: the staff page, which opens this voucher once staff sign in. */
function voucherQrUrl_(code) {
  return siteUrl_() + 'staff.html#voucher=' + encodeURIComponent(code);
}

/**
 * A QR code drawn as a table of black and white cells. Google's HTML-to-PDF converter draws tables
 * reliably, where it can drop images, so the code always prints. Uses qrcode.gs.
 */
function qrTableHtml_(text, cellPx) {
  var qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  var n = qr.getModuleCount();
  var quiet = 4;
  var rows = [];
  for (var r = -quiet; r < n + quiet; r++) {
    var cells = [];
    for (var c = -quiet; c < n + quiet; c++) {
      var dark = r >= 0 && c >= 0 && r < n && c < n && qr.isDark(r, c);
      cells.push('<td style="width:' + cellPx + 'px;height:' + cellPx + 'px;padding:0;background:' + (dark ? '#232323' : '#ffffff') + '"></td>');
    }
    rows.push('<tr>' + cells.join('') + '</tr>');
  }
  return '<table style="border-collapse:collapse;border-spacing:0" role="img" aria-label="QR code">' + rows.join('') + '</table>';
}

function voucherHtml_(code, value, expires, v, order, s) {
  var olive = '#4A4E38';
  return '<html><body style="margin:0;font-family:Arial,Helvetica,sans-serif;color:#232323;background:#ffffff">' +
    '<div style="margin:36px;border:10px solid ' + olive + ';padding:6px">' +
    '<div style="border:1px solid ' + olive + ';padding:40px 44px;background:#F1ECE0">' +
    '<p style="letter-spacing:6px;font-size:12px;margin:0;color:' + olive + '">FORREST GENERAL STORE · OTWAYS</p>' +
    '<p style="font-size:15px;margin:28px 0 0">A gift voucher for</p>' +
    '<h1 style="font-weight:300;font-size:64px;line-height:1;margin:6px 0 0">$' + (value / 100).toFixed(0) + '</h1>' +
    '<p style="font-size:15px;margin:6px 0 0">to spend at Forrest General Store</p>' +
    (v.recipient_name ? '<p style="font-size:20px;margin:28px 0 0">For ' + esc_(v.recipient_name) + ', from ' + esc_(order.name) + '</p>' : '') +
    (v.message ? '<p style="font-size:17px;font-style:italic;margin:12px 0 0;max-width:420px">"' + esc_(v.message) + '"</p>' : '') +
    '<table style="margin-top:32px;border-collapse:collapse"><tr>' +
    '<td style="vertical-align:middle;padding:0 24px 0 0">' + qrTableHtml_(voucherQrUrl_(code), 3) + '</td>' +
    '<td style="vertical-align:middle;padding:0">' +
    '<p style="font-size:12px;letter-spacing:3px;margin:0;color:' + olive + '">VOUCHER CODE</p>' +
    '<p style="font-size:26px;letter-spacing:2px;margin:6px 0 0"><strong>' + code + '</strong></p>' +
    '<p style="font-size:13px;margin:10px 0 0">Show this at the counter. We scan the code or type it in.</p>' +
    '</td></tr></table>' +
    '<p style="font-size:13px;margin:32px 0 0">Use in store at 33 Grant St, Forrest VIC 3236 before ' + longDate_(expires) + '. ' +
    'Spend it over more than one visit if you like: any balance stays on the voucher. ' + esc_(s.store_phone) + '</p>' +
    '</div></div></body></html>';
}

// ---------------------------------------------------------------- staff

function staffLogin(req) {
  var pin = String(req.pin || '');
  var cache = CacheService.getScriptCache();
  var fails = Number(cache.get('staff-fails') || 0);
  if (fails >= 8) fail_('Too many tries. Wait 15 minutes and try again.');
  var p = PropertiesService.getScriptProperties();
  var hash = p.getProperty('STAFF_PIN_HASH');
  var salt = p.getProperty('STAFF_PIN_SALT');
  if (!hash || !salt) fail_('The staff PIN has not been set up yet.');
  if (sha256_(salt + pin) !== hash) {
    cache.put('staff-fails', String(fails + 1), 900);
    fail_('That PIN is not right.');
  }
  var token = randomToken_(32);
  cache.put('staff:' + token, '1', 6 * 3600);
  return { ok: true, token: token };
}

function staffGuard_(fn) {
  return function (req) {
    var token = String(req.token || '');
    if (!token || !CacheService.getScriptCache().get('staff:' + token)) {
      var e = new UserError('Please sign in again.');
      e.field = 'auth';
      throw e;
    }
    return fn(req);
  };
}

function staffData(req) {
  var orders = readTable_('Orders').rows
    .filter(function (r) {
      if (r.status === 'Awaiting payment' || r.status === 'Abandoned') return false;
      var d = cellStr_(r.pickup_date) || cellStr_(r.created).slice(0, 10);
      return r.status === 'Paid' || daysBetween_(d, today_()) <= 45;
    })
    .map(staffOrder_);
  var s = settings_();
  return {
    ok: true,
    today: today_(),
    orders: orders,
    emails_left: MailApp.getRemainingDailyQuota(),
    settings: {
      specials: String(s.specials || ''), sold_out: String(s.sold_out || ''), notice: String(s.notice || ''),
      hours_weekday: s.hours_weekday, hours_weekend: s.hours_weekend,
      blocked_dates: String(s.blocked_dates || ''), ordering_open: isTrue_(s.ordering_open)
    },
    vouchers: readTable_('Vouchers').rows.slice(-20).reverse().map(function (v) {
      return { code: v.code, value_cents: Number(v.value_cents), balance_cents: Number(v.balance_cents), expires: cellStr_(v.expires) };
    })
  };
}

var STAFF_MOVES = {
  approve: { from: ['Paid'], to: 'Confirmed', email: 'confirmed' },
  decline: { from: ['Paid', 'Confirmed'], to: 'Declined', email: 'declined', refund: true },
  ready: { from: ['Confirmed'], to: 'Ready', email: 'ready' },
  collected: { from: ['Ready', 'Confirmed'], to: 'Collected' },
  noshow: { from: ['Ready', 'Confirmed'], to: 'No-show' }
};

function staffAction(req) {
  var move = STAFF_MOVES[req.move];
  if (!move) fail_('Unknown action.');
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var found = findOrder_(String(req.order || ''));
    if (!found) fail_('Order not found.');
    var r = found.rec;
    if (move.from.indexOf(r.status) < 0) fail_('This order is already ' + r.status + '. Refresh to see the latest.');
    var patch = { status: move.to, updated: isoNow_() };
    var note = clean_(req.note, 300);
    if (move.refund) {
      if (!r.square_payment_id) fail_('No Square payment found for this order. Refund it in Square, then mark it here.');
      try {
        var refund = squareRefund_(r);
        patch.staff_note = 'Refund ' + (refund.status || 'sent') + (note ? '. ' + note : '');
      } catch (e) {
        fail_('Square did not accept the refund. Nothing was changed. Try again, or refund it in Square.');
      }
    } else if (note) {
      patch.staff_note = note;
    }
    updateRecord_('Orders', found.rec._row, patch);
    for (var k in patch) r[k] = patch[k];
    if (move.email) emailCustomer_(r, move.email, settings_(), note);
    log_('staff ' + req.move, r.id);
    return { ok: true, order: staffOrder_(r) };
  } finally {
    lock.releaseLock();
  }
}

function staffVoucher(req) {
  var code = String(req.code || '').toUpperCase().replace(/\s/g, '');
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var t = readTable_('Vouchers');
    var v = t.rows.filter(function (x) { return String(x.code).toUpperCase() === code; })[0];
    if (!v) fail_('No voucher with that code.');
    var out = { code: v.code, value_cents: Number(v.value_cents), balance_cents: Number(v.balance_cents), expires: cellStr_(v.expires), created: cellStr_(v.created), history: String(v.history || '') };
    if (req.spend_cents === undefined || req.spend_cents === null || req.spend_cents === '') return { ok: true, voucher: out };
    var spend = Math.round(Number(req.spend_cents));
    if (!(spend > 0)) fail_('Enter the amount spent.');
    if (spend > out.balance_cents) fail_('That is more than the $' + (out.balance_cents / 100).toFixed(2) + ' left on this voucher.');
    if (out.expires < today_()) fail_('This voucher expired on ' + out.expires + '.');
    out.balance_cents -= spend;
    out.history += '\n' + today_() + ' spent $' + (spend / 100).toFixed(2) + ', $' + (out.balance_cents / 100).toFixed(2) + ' left';
    updateRecord_('Vouchers', v._row, { balance_cents: out.balance_cents, history: out.history });
    log_('voucher spend', code + ' ' + spend);
    return { ok: true, voucher: out };
  } finally {
    lock.releaseLock();
  }
}

function staffSettings(req) {
  var allowed = ['specials', 'sold_out', 'notice', 'hours_weekday', 'hours_weekend', 'blocked_dates', 'ordering_open'];
  var t = readTable_('Settings');
  var byKey = {};
  t.rows.forEach(function (r) { byKey[r.key] = r; });
  allowed.forEach(function (k) {
    if (req[k] === undefined) return;
    var val = String(req[k]).slice(0, 1000);
    if ((k === 'hours_weekday' || k === 'hours_weekend') && !/^\d{2}:\d{2}-\d{2}:\d{2}$/.test(val)) fail_('Write hours like 08:00-16:00.');
    if (k === 'blocked_dates' && val && !/^(\d{4}-\d{2}-\d{2})(,\s*\d{4}-\d{2}-\d{2})*$/.test(val)) fail_('Write dates like 2026-12-24, separated by commas.');
    if (k === 'ordering_open') val = req[k] === true || val === 'TRUE' ? 'TRUE' : 'FALSE';
    if (byKey[k]) updateRecord_('Settings', byKey[k]._row, { value: val });
    else appendRecord_('Settings', { key: k, value: val });
  });
  CacheService.getScriptCache().remove('catalog');
  log_('settings', Object.keys(req).filter(function (k) { return allowed.indexOf(k) >= 0; }).join(','));
  return { ok: true };
}

function staffOrder_(r) {
  return {
    id: r.id, status: r.status, kind: r.kind, name: r.name, email: r.email, phone: r.phone,
    pickup_date: cellStr_(r.pickup_date), pickup_time: cellStr_(r.pickup_time), items: String(r.items || ''),
    total_cents: Number(r.total_cents), notes: String(r.notes || ''), staff_note: String(r.staff_note || ''), created: cellStr_(r.created)
  };
}

function publicOrder_(r) {
  return {
    id: r.id, status: r.status, kind: r.kind, first_name: String(r.name).split(' ')[0],
    pickup_date: cellStr_(r.pickup_date), pickup_time: cellStr_(r.pickup_time), items: String(r.items || ''),
    total_cents: Number(r.total_cents), pay_url: r.status === 'Awaiting payment' ? r.pay_url : ''
  };
}

// ---------------------------------------------------------------- emails

function emailCustomer_(r, which, s, note) {
  var when = r.pickup_date ? longDate_(cellStr_(r.pickup_date)) + ' at ' + time12_(cellStr_(r.pickup_time)) : '';
  var items = '<p>' + esc_(r.items).replace(/\n/g, '<br>') + '<br><strong>Total $' + (Number(r.total_cents) / 100).toFixed(2) + '</strong></p>';
  var phone = esc_(s.store_phone);
  var subjects = {
    paid: 'We have your order ' + r.id,
    confirmed: 'Confirmed: your order ' + r.id,
    declined: 'Sorry, we can\'t make order ' + r.id,
    ready: 'Your order ' + r.id + ' is ready'
  };
  var bodies = {
    paid: '<p>Thanks, ' + esc_(r.name) + '. You have paid and your order is in.</p>' + items +
      '<p>We will check the kitchen can do it and confirm by email within one business day. If we can\'t, Square refunds you in full.</p>' +
      '<p>Pick-up: ' + esc_(when) + ', 33 Grant St, Forrest.</p>',
    confirmed: '<p>Good news, ' + esc_(r.name) + '. Your order is confirmed.</p>' + items +
      '<p>Pick up at the counter on ' + esc_(when) + '. Just give your name.</p>',
    declined: '<p>Sorry, ' + esc_(r.name) + '. We can\'t make your order for ' + esc_(when) + '.</p>' +
      (note ? '<p>' + esc_(note) + '</p>' : '') +
      '<p>We have refunded the full $' + (Number(r.total_cents) / 100).toFixed(2) + ' to your card. It can take a few business days to show.</p>' +
      '<p>Call us on ' + phone + ' and we will find another day.</p>',
    ready: '<p>Your order is ready at the counter, ' + esc_(r.name) + '.</p>' + items
  };
  sendEmail_(r.email, subjects[which], bodies[which] + '<p>Forrest General Store · 33 Grant St, Forrest VIC 3236 · ' + phone + '</p>', s);
}

function emailStaff_(r, s) {
  if (!s.staff_email) return;
  var when = r.pickup_date ? cellStr_(r.pickup_date) + ' ' + cellStr_(r.pickup_time) : '';
  sendEmail_(s.staff_email, 'New ' + r.kind + ' order ' + r.id + (NEEDS_APPROVAL[r.kind] ? ' to approve' : ''),
    '<p>' + esc_(r.name) + ' · ' + esc_(r.phone) + ' · ' + esc_(r.email) + '</p><p>Pick-up: ' + esc_(when) + '</p>' +
    '<p>' + esc_(r.items).replace(/\n/g, '<br>') + '</p><p>Notes: ' + esc_(r.notes || 'none') + '</p>' +
    (NEEDS_APPROVAL[r.kind] ? '<p>Approve or decline it on the staff page within one business day.</p>' : ''), s);
}

function sendEmail_(to, subject, html, s, attachments, replyTo) {
  if (MailApp.getRemainingDailyQuota() < 1) {
    log_('email skipped, daily limit reached', to + ' ' + subject);
    return;
  }
  var opts = { to: to, subject: subject, htmlBody: html, name: s.store_name || 'Forrest General Store', replyTo: replyTo || s.store_email || undefined };
  if (attachments) opts.attachments = attachments;
  // A failed email must not undo or hide a payment that already went through, so log it and carry on.
  try {
    MailApp.sendEmail(opts);
  } catch (err) {
    log_('email failed', to + ' ' + subject + ': ' + (err && err.message || err));
  }
}

// ---------------------------------------------------------------- Sheet helpers

function sheet_() {
  return SpreadsheetApp.getActiveSpreadsheet(); // the script is bound to the store's Sheet
}

function readTable_(name) {
  var sh = sheet_().getSheetByName(name);
  if (!sh) throw new Error('Missing tab ' + name + '. Run setup.');
  var values = sh.getDataRange().getValues();
  var headers = (values[0] || []).map(String);
  var rows = [];
  for (var i = 1; i < values.length; i++) {
    if (values[i].every(function (v) { return v === '' || v === null; })) continue;
    var rec = { _row: i + 1 };
    headers.forEach(function (h, j) { rec[h] = values[i][j]; });
    rows.push(rec);
  }
  return { sheet: sh, headers: headers, rows: rows };
}

// Columns the Sheet must keep as typed text. Without this, 0412345678 becomes the number 412345678.
var TEXT_COLUMNS = { phone: true };

function appendRecord_(name, rec) {
  var sh = sheet_().getSheetByName(name);
  var headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  sh.appendRow(headers.map(function (h) {
    var v = rec[h] === undefined ? '' : rec[h];
    return TEXT_COLUMNS[h] && v !== '' ? "'" + v : v;
  }));
}

function updateRecord_(name, row, patch) {
  var sh = sheet_().getSheetByName(name);
  var headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  Object.keys(patch).forEach(function (k) {
    var col = headers.indexOf(k);
    if (col >= 0) sh.getRange(row, col + 1).setValue(patch[k]);
  });
}

function findOrder_(id) {
  if (!/^FGS-\d{4,}$/.test(id)) return null;
  var t = readTable_('Orders');
  var r = t.rows.filter(function (x) { return x.id === id; })[0];
  return r ? { rec: r } : null;
}

function newOrderId_() {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var p = PropertiesService.getScriptProperties();
    var n = Number(p.getProperty('NEXT_ORDER') || 1001);
    p.setProperty('NEXT_ORDER', String(n + 1));
    return 'FGS-' + n;
  } finally {
    lock.releaseLock();
  }
}

function settings_() {
  var out = {};
  DEFAULT_SETTINGS.forEach(function (d) { out[d[0]] = d[1]; });
  readTable_('Settings').rows.forEach(function (r) { out[String(r.key)] = cellStr_(r.value); });
  return out;
}

function log_(action, detail) {
  try {
    var sh = sheet_().getSheetByName('Log');
    if (sh) sh.appendRow([isoNow_(), action, String(detail).slice(0, 1000)]);
  } catch (e) { /* logging must never break an order */ }
}

function rateLimit_(key, max, seconds, message) {
  var cache = CacheService.getScriptCache();
  var n = Number(cache.get('rl:' + key) || 0);
  if (n >= max) fail_(message);
  cache.put('rl:' + key, String(n + 1), seconds);
}

// ---------------------------------------------------------------- small helpers

function isTrue_(v) { return v === true || String(v).toUpperCase() === 'TRUE'; }
function num_(v, d) { var n = Number(v); return isNaN(n) || v === '' ? d : n; }
function list_(v) { return String(v || '').split(',').map(function (x) { return x.trim(); }).filter(String); }
function lines_(v) { return String(v || '').split('\n').map(function (x) { return x.trim(); }).filter(String); }
function clean_(v, max) { return String(v === undefined || v === null ? '' : v).replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').trim().slice(0, max); }
function priceCents_(v) { var n = Number(String(v).replace(/[$,\s]/g, '')); return isNaN(n) || v === '' ? 0 : Math.round(n * 100); }
function esc_(s) { return String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function isoNow_() { return Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd'T'HH:mm:ss"); }
function today_() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'); }
function toMinutes_(t) { var p = String(t).split(':'); return Number(p[0]) * 60 + Number(p[1]); }
function fromMinutes_(m) { return time12_(('0' + Math.floor(m / 60)).slice(-2) + ':' + ('0' + (m % 60)).slice(-2)); }
function time12_(t) {
  var p = String(t).split(':'); var h = Number(p[0]); var m = p[1] || '00';
  return (h % 12 || 12) + (m === '00' ? '' : ':' + m) + (h < 12 ? 'am' : 'pm');
}
function daysBetween_(a, b) { return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000); }
function addDays_(d, n) { return new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10); }
function longDate_(d) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return d;
  var days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var dt = new Date(d + 'T12:00:00Z');
  return days[dt.getUTCDay()] + ' ' + dt.getUTCDate() + ' ' + months[dt.getUTCMonth()] + ' ' + dt.getUTCFullYear();
}
function cellStr_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, TZ, v.getFullYear() < 1900 ? 'HH:mm' : 'yyyy-MM-dd');
  return String(v === undefined || v === null ? '' : v);
}
function randomInt_(n) {
  var bytes = Utilities.getUuid().replace(/-/g, '');
  return parseInt(bytes.slice(0, 8), 16) % n;
}
function randomToken_(len) {
  var out = '';
  while (out.length < len) out += Utilities.getUuid().replace(/-/g, '');
  return out.slice(0, len);
}
function sha256_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)
    .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
}
function siteUrl_() {
  var u = PropertiesService.getScriptProperties().getProperty('SITE_URL') || '';
  return u.charAt(u.length - 1) === '/' ? u : u + '/';
}

// ---------------------------------------------------------------- one-off setup (run from the editor)

/** Creates the tabs and headings. Safe to run again: it never deletes anything. */
function setup() {
  var ss = sheet_();
  Object.keys(TABLES).forEach(function (name) {
    var sh = ss.getSheetByName(name) || ss.insertSheet(name);
    if (sh.getLastRow() === 0) {
      sh.appendRow(TABLES[name]);
      sh.setFrozenRows(1);
      sh.getRange(1, 1, 1, TABLES[name].length).setFontWeight('bold');
    }
    if (name !== 'Products') sh.getRange('A:Z').setNumberFormat('@'); // keep dates and codes as typed
  });
  var settings = readTable_('Settings');
  var have = {};
  settings.rows.forEach(function (r) { have[r.key] = true; });
  DEFAULT_SETTINGS.forEach(function (d) { if (!have[d[0]]) appendRecord_('Settings', { key: d[0], value: d[1], 'what it does': d[2] }); });
  var products = readTable_('Products');
  if (!products.rows.length) {
    [
      ['sandwich-platter', 'catering', 'Sandwich platter', 'TO UPDATE: serves and fillings', '', 'FALSE', 1],
      ['spanakopita-tray', 'catering', 'Spanakopita tray', 'TO UPDATE: pieces per tray', '', 'FALSE', 2],
      ['mini-sausage-rolls', 'catering', 'Mini sausage rolls', 'Homemade. TO UPDATE: how many', '', 'FALSE', 3],
      ['frittata', 'catering', 'Frittata', 'TO UPDATE: whole or slices', '', 'FALSE', 4],
      ['carrot-cake', 'cakes', 'Carrot cake', 'Whole cake. TO UPDATE: size', '', 'FALSE', 10],
      ['banana-bread', 'cakes', 'Banana bread', 'Whole loaf', '', 'FALSE', 11],
      ['lake-elizabeth-pack', 'picnics', 'Lake Elizabeth dusk pack', 'For the walk to the lake. TO UPDATE: contents', '', 'FALSE', 20],
      ['stevensons-falls-pack', 'picnics', 'Stevensons Falls pack', 'For the waterfall walk. TO UPDATE: contents', '', 'FALSE', 21],
      ['trail-riders-pack', 'picnics', 'Trail riders\' pack', 'For the mountain bike trails. TO UPDATE: contents', '', 'FALSE', 22],
      ['christmas-hamper', 'hampers', 'Christmas hamper', 'TO UPDATE: contents', '', 'FALSE', 30],
      ['otways-pantry-hamper', 'hampers', 'Otways pantry hamper', 'TO UPDATE: contents', '', 'FALSE', 31]
    ].forEach(function (p) { products.sheet.appendRow(p); });
  }
}

/** Sets the staff PIN. Run setStaffPinPrompt from the editor; the PIN is stored only as a salted hash. */
function setStaffPin(pin) {
  pin = String(pin || '');
  if (!/^\d{6,10}$/.test(pin)) throw new Error('Use a PIN of 6 to 10 digits.');
  var salt = randomToken_(16);
  var p = PropertiesService.getScriptProperties();
  p.setProperty('STAFF_PIN_SALT', salt);
  p.setProperty('STAFF_PIN_HASH', sha256_(salt + pin));
}

function setStaffPinPrompt() {
  var ui = SpreadsheetApp.getUi();
  var r = ui.prompt('Staff PIN', 'Choose a 6 to 10 digit PIN for the staff page.', ui.ButtonSet.OK_CANCEL);
  if (r.getSelectedButton() === ui.Button.OK) {
    setStaffPin(r.getResponseText());
    ui.alert('Staff PIN saved.');
  }
}

/** Checks Square every 10 minutes for paid orders. Run once. */
function installTriggers() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'reconcilePayments') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('reconcilePayments').timeBased().everyMinutes(10).create();
}
