// Runs the real apps-script/Code.gs in Node with stand-ins for the Google services
// and a fake Square, so the whole ordering flow can be tested without accounts.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

function makeSpreadsheet() {
  const tabs = {};
  function sheet(name) {
    const rows = [];
    const sh = {
      name,
      rows,
      // Like Google Sheets: a leading apostrophe keeps text as typed, otherwise plain digits become a number.
      appendRow(r) { rows.push(r.map((v) => (typeof v === 'string' && v[0] === "'" ? v.slice(1) : typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v))); },
      getLastRow() { return rows.length; },
      getLastColumn() { return rows.reduce((m, r) => Math.max(m, r.length), 0); },
      getDataRange() { return { getValues: () => rows.map((r) => { const w = sh.getLastColumn(); const c = r.slice(); while (c.length < w) c.push(''); return c; }) }; },
      getRange(a, b, c, d) {
        if (typeof a === 'string') return { setNumberFormat() {}, setFontWeight() {} };
        const row = a; const col = b; const nr = c || 1; const nc = d || 1;
        return {
          getValues() { const out = []; for (let i = 0; i < nr; i++) { const r = rows[row - 1 + i] || []; out.push(Array.from({ length: nc }, (_, j) => (r[col - 1 + j] === undefined ? '' : r[col - 1 + j]))); } return out; },
          setValue(v) { while (rows.length < row) rows.push([]); const r = rows[row - 1]; while (r.length < col) r.push(''); r[col - 1] = v; },
          setFontWeight() {},
          setNumberFormat() {}
        };
      },
      setFrozenRows() {}
    };
    return sh;
  }
  return {
    tabs,
    getSheetByName(n) { return tabs[n] || null; },
    insertSheet(n) { tabs[n] = sheet(n); return tabs[n]; }
  };
}

function makeCache(clock) {
  const m = new Map();
  return {
    get(k) { const e = m.get(k); if (!e || e.exp < clock()) return null; return e.v; },
    put(k, v, s) { m.set(k, { v: String(v), exp: clock() + (s || 600) * 1000 }); },
    remove(k) { m.delete(k); },
    clear() { m.clear(); }
  };
}

function makeSquare(state) {
  // state.links: id -> link; state.orders: square order id -> order; state.refunds: []
  return function fetch(url, opts) {
    const u = new URL(url);
    const body = opts.payload ? JSON.parse(opts.payload) : null;
    const auth = (opts.headers || {}).Authorization;
    const reply = (code, data) => ({ getResponseCode: () => code, getContentText: () => JSON.stringify(data) });
    if (auth !== 'Bearer test-token') return reply(401, { errors: [{ code: 'UNAUTHORIZED' }] });
    if (state.failNext) { state.failNext = false; return reply(500, { errors: [{ code: 'INTERNAL' }] }); }
    if (opts.method === 'post' && u.pathname === '/v2/online-checkout/payment-links') {
      if (state.idem[body.idempotency_key]) return reply(200, { payment_link: state.idem[body.idempotency_key] });
      const n = Object.keys(state.links).length + 1;
      const orderId = 'SQORDER' + n;
      const total = body.order.line_items.reduce((t, l) => t + Number(l.quantity) * l.base_price_money.amount, 0);
      state.orders[orderId] = { id: orderId, state: 'OPEN', reference_id: body.order.reference_id, total, tenders: [], net_amount_due_money: { amount: total, currency: 'AUD' } };
      const link = { id: 'LINK' + n, order_id: orderId, url: state.payBase + '?link=LINK' + n, redirect: body.checkout_options.redirect_url };
      state.links[link.id] = link;
      state.idem[body.idempotency_key] = link;
      return reply(200, { payment_link: link });
    }
    let m;
    if (opts.method === 'get' && (m = u.pathname.match(/^\/v2\/orders\/(.+)$/))) {
      const o = state.orders[decodeURIComponent(m[1])];
      return o ? reply(200, { order: o }) : reply(404, { errors: [{ code: 'NOT_FOUND' }] });
    }
    if (opts.method === 'post' && u.pathname === '/v2/refunds') {
      if (state.idem[body.idempotency_key]) return reply(200, { refund: state.idem[body.idempotency_key] });
      const r = { id: 'REFUND' + (state.refunds.length + 1), status: 'PENDING', payment_id: body.payment_id, amount_money: body.amount_money };
      state.refunds.push(r);
      state.idem[body.idempotency_key] = r;
      return reply(200, { refund: r });
    }
    return reply(404, { errors: [{ code: 'NOT_FOUND', path: u.pathname }] });
  };
}

function createBackend(opts = {}) {
  let offset = 0;
  const clock = () => Date.now() + offset;
  const props = new Map(Object.entries(Object.assign({
    SQUARE_ENV: 'sandbox', SQUARE_TOKEN: 'test-token', SQUARE_LOCATION_ID: 'LOC1', SITE_URL: 'http://localhost:8080/'
  }, opts.props || {})));
  const ss = makeSpreadsheet();
  const cache = makeCache(clock);
  const mail = [];
  const square = { links: {}, orders: {}, refunds: [], idem: {}, payBase: opts.payBase || 'http://localhost:8080/fake-square/pay' };
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...a) { if (a.length) super(...a); else super(clock()); }
    static now() { return clock(); }
  }
  const tzFormat = (d, tz, fmt) => {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-AU', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(d).map((p) => [p.type, p.value]));
    return fmt.replace(/'T'/g, 'T').replace('yyyy', parts.year).replace('MM', parts.month).replace('dd', parts.day).replace('HH', parts.hour).replace('mm', parts.minute).replace('ss', parts.second);
  };
  const ctx = {
    Date: FakeDate,
    JSON, Math, Number, String, Array, Object, Error, RegExp, isNaN, parseInt, encodeURIComponent, decodeURIComponent, URL, console,
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (t) => ({ text: t, setMimeType() { return this; } }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => (props.has(k) ? props.get(k) : null), setProperty: (k, v) => props.set(k, String(v)) }) },
    CacheService: { getScriptCache: () => cache },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    SpreadsheetApp: { getActiveSpreadsheet: () => ss },
    MailApp: { getRemainingDailyQuota: () => 100 - mail.length, sendEmail: (o) => { if (ctx.__mailDown) throw new Error('Mail service down'); mail.push(o); } },
    UrlFetchApp: { fetch: makeSquare(square) },
    Utilities: {
      formatDate: tzFormat,
      getUuid: () => crypto.randomUUID(),
      computeDigest: (alg, s) => Array.from(crypto.createHash('sha256').update(s, 'utf8').digest()).map((b) => (b > 127 ? b - 256 : b)),
      DigestAlgorithm: { SHA_256: 'sha256' },
      Charset: { UTF_8: 'utf8' },
      newBlob: (html, type, name) => ({ getAs: () => ({ setName(n) { this.name = n; return this; }, html }) })
    },
    ScriptApp: { getProjectTriggers: () => [], deleteTrigger() {}, newTrigger: () => ({ timeBased: () => ({ everyMinutes: () => ({ create() {} }) }) }) }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'qrcode.gs'), 'utf8'), ctx, { filename: 'qrcode.gs' });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Code.gs'), 'utf8'), ctx, { filename: 'Code.gs' });
  ctx.setup();
  ctx.setStaffPin('246810');

  const api = (body) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).text);
  return {
    ctx, ss, mail, square, cache, props, api,
    advance(ms) { offset += ms; },
    setNow(iso) { offset = RealDate.parse(iso) - RealDate.now(); },
    table(name) { const v = ss.getSheetByName(name).getDataRange().getValues(); const h = v[0]; return v.slice(1).map((r) => Object.fromEntries(h.map((k, i) => [k, r[i]]))); },
    setProduct(id, price, active = true) {
      const sh = ss.getSheetByName('Products');
      const row = sh.rows.findIndex((r) => r[0] === id);
      if (row < 0) throw new Error('no product ' + id);
      sh.rows[row][4] = price; sh.rows[row][5] = active ? 'TRUE' : 'FALSE';
      cache.remove('catalog');
    },
    pay(linkId) {
      const link = square.links[linkId];
      const o = square.orders[link.order_id];
      o.tenders = [{ id: 'PAY-' + link.order_id, payment_id: 'PAY-' + link.order_id }];
      o.net_amount_due_money = { amount: 0, currency: 'AUD' };
      o.state = 'OPEN';
      return link.redirect;
    }
  };
}

module.exports = { createBackend };
