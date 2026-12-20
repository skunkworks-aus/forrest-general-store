// Local test server: the site, the real Code.gs behind /api, and a stand-in Square checkout.
// Run: node tests/server.js   then open http://localhost:8080/
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { createBackend } = require('./harness');

const PORT = Number(process.env.PORT || 8080);
const ROOT = path.join(__dirname, '..');
const b = createBackend({ props: { SITE_URL: `http://localhost:${PORT}/` }, payBase: `http://localhost:${PORT}/fake-square/pay` });
if (process.env.FAKE_NOW) b.setNow(process.env.FAKE_NOW);
// Test prices only, so the forms have something to show. The real prices come from the owner.
b.setProduct('sandwich-platter', 45);
b.setProduct('frittata', 32.5);
b.setProduct('carrot-cake', 40);
b.setProduct('lake-elizabeth-pack', 28);
b.setProduct('christmas-hamper', 120);

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json' };

function send(res, code, type, body, headers) { res.writeHead(code, Object.assign({ 'Content-Type': type }, headers || {})); res.end(body); }

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  if (url.pathname === '/api' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const out = b.ctx.doPost({ postData: { contents: body } }).text;
      send(res, 200, 'application/json', out);
    });
    return;
  }
  if (url.pathname === '/fake-square/pay') {
    const link = url.searchParams.get('link');
    if (req.method === 'POST') return send(res, 303, 'text/plain', '', { Location: b.pay(link) });
    const l = b.square.links[link];
    if (!l) return send(res, 404, 'text/plain', 'no such link');
    const o = b.square.orders[l.order_id];
    return send(res, 200, 'text/html; charset=utf-8', `<!doctype html><title>Test checkout</title><main style="font-family:sans-serif;padding:40px"><h1>Test checkout (stand-in for Square)</h1><p>Total $${(o.total / 100).toFixed(2)}</p><form method="post"><button type="submit">Pay (test)</button></form><p><a href="${l.redirect}">Back without paying</a></p></main>`);
  }
  if (url.pathname === '/test/gallery-row' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const r = JSON.parse(body);
      b.ss.getSheetByName('Galleries').appendRow(['gallery', 'image_url', 'title', 'caption', 'alt', 'link', 'active', 'sort'].map((k) => (r[k] === undefined ? '' : r[k])));
      b.cache.remove('catalog');
      send(res, 200, 'application/json', '{"ok":true}');
    });
    return;
  }
  if (url.pathname === '/test/state') return send(res, 200, 'application/json', JSON.stringify({ orders: b.table('Orders'), vouchers: b.table('Vouchers'), club: b.table('Club'), mail: b.mail, refunds: b.square.refunds }));
  if (url.pathname === '/assets/config.js') {
    return send(res, 200, 'text/javascript', `window.FGS_API_URL = 'http://localhost:${PORT}/api'; window.FGS_TEST_MODE = true;`);
  }
  let file = path.join(ROOT, decodeURIComponent(url.pathname));
  if (!file.startsWith(ROOT)) return send(res, 403, 'text/plain', 'no');
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file)) return send(res, 404, 'text/html; charset=utf-8', fs.readFileSync(path.join(ROOT, '404.html')));
  send(res, 200, TYPES[path.extname(file)] || 'application/octet-stream', fs.readFileSync(file));
});
server.listen(PORT, () => console.log(`Test site on http://localhost:${PORT}/  (staff PIN 246810)`));
