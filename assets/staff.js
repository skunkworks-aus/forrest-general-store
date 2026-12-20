/* Staff page: orders, approvals, calendar, vouchers, specials and hours. */
(function () {
  'use strict';
  var API = window.FGS_API_URL || '';
  var token = null;
  var data = null;
  var weekOffset = 0;

  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function el(tag, attrs, text) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function money(c) { return '$' + (c / 100).toFixed(2); }
  function time12(t) { var p = String(t).split(':'); var h = Number(p[0]); return (h % 12 || 12) + (p[1] && p[1] !== '00' ? ':' + p[1] : '') + (h < 12 ? 'am' : 'pm'); }
  function longDate(d) { return new Intl.DateTimeFormat('en-AU', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(d + 'T12:00:00Z')); }
  function shortDate(d) { return new Intl.DateTimeFormat('en-AU', { weekday: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(d + 'T12:00:00Z')); }
  function addDays(d, n) { return new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10); }
  function store(k, v) { try { if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, v); } catch (e) { /* ignore */ } }
  function recall(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }

  function call(action, body) {
    if (!API) return Promise.reject(new Error('The ordering server is not connected yet. See apps-script/README.md.'));
    return fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(Object.assign({ action: action, token: token }, body || {})) })
      .then(function (r) { return r.json(); })
      .then(function (r) {
        if (!r.ok && r.field === 'auth') { signOut('Please sign in again.'); throw new Error('auth'); }
        return r;
      });
  }

  function status(kind, msg) {
    var s = $('[data-app-status]');
    s.className = 'form-status' + (kind ? ' ' + kind : '');
    s.textContent = msg || '';
  }

  // ---------------------------------------------- sign in / out
  function showApp(on) {
    $('[data-login]').hidden = on;
    $('[data-app]').hidden = !on;
  }
  function signOut(msg) {
    token = null;
    store('fgs-staff', null);
    showApp(false);
    var s = $('[data-login-form] .form-status');
    s.className = 'form-status' + (msg ? ' error' : '');
    s.textContent = msg || '';
  }

  // ---------------------------------------------- load and render
  function load(keepMessage) {
    if (!keepMessage) status('', 'Loading…');
    return call('staffData').then(function (r) {
      if (!r.ok) { status('error', r.error); return; }
      data = r;
      if (!keepMessage) status('', '');
      render();
    }).catch(function (e) { if (e.message !== 'auth') status('error', 'Could not reach the ordering server. Check the internet and press Refresh.'); });
  }

  function render() {
    var requests = data.orders.filter(function (o) { return o.status === 'Paid'; });
    $('[data-count-requests]').textContent = requests.length ? String(requests.length) : '';
    $('[data-emails]').textContent = 'Emails left today: ' + data.emails_left;
    renderToday();
    renderRequests(requests);
    renderWeek();
    renderVoucherList();
    renderSettings();
  }

  function actionButton(o, move, label, cls) {
    var b = el('button', { type: 'button', class: 'btn small ' + (cls || '') }, label);
    b.addEventListener('click', function () { act(o, move, b); });
    return b;
  }

  function act(o, move, button) {
    var note = '';
    if (move === 'decline') {
      note = window.prompt('Decline ' + o.id + ' and refund ' + money(o.total_cents) + ' in full?\n\nOptional message for ' + o.name + ':', '');
      if (note === null) return;
    }
    if (move === 'noshow' && !window.confirm('Mark ' + o.id + ' as not collected?')) return;
    var label = button.textContent;
    button.disabled = true;
    button.textContent = 'Saving…';
    call('staffAction', { order: o.id, move: move, note: note }).then(function (r) {
      if (!r.ok) { status('error', r.error); button.disabled = false; button.textContent = label; return; }
      var i = data.orders.findIndex(function (x) { return x.id === o.id; });
      data.orders[i] = r.order;
      var words = { approve: 'approved, confirmation emailed', decline: 'declined and refunded', ready: 'marked ready, customer emailed', collected: 'marked collected', noshow: 'marked not collected' };
      status('ok', o.id + ' ' + words[move] + '.');
      render();
    }).catch(function (e) { if (e.message !== 'auth') { status('error', 'Could not save. Nothing was changed. Try again.'); button.disabled = false; button.textContent = label; } });
  }

  function orderRow(o, actions) {
    var row = el('article', { class: 'order-row' });
    row.appendChild(el('span', { class: 'time' }, o.pickup_time ? time12(o.pickup_time) : ''));
    var what = el('div', { class: 'what' });
    what.appendChild(el('strong', {}, o.items.split('\n').join(', ') + ' · ' + o.id));
    if (o.notes) what.appendChild(el('span', { class: 'alert' }, 'Note: ' + o.notes));
    what.appendChild(el('span', { class: 'muted small' }, o.name + ' · ' + o.phone + ' · ' + o.status + ' · ' + money(o.total_cents)));
    if (o.staff_note) what.appendChild(el('span', { class: 'muted small' }, o.staff_note));
    row.appendChild(what);
    var box = el('div', { class: 'order-actions' });
    actions.forEach(function (a) { box.appendChild(a); });
    row.appendChild(box);
    return row;
  }

  function renderToday() {
    var list = $('[data-today-list]');
    list.innerHTML = '';
    var today = data.orders.filter(function (o) { return o.pickup_date === data.today && ['Confirmed', 'Ready', 'Collected', 'No-show', 'Paid'].indexOf(o.status) >= 0; })
      .sort(function (a, b) { return a.pickup_time < b.pickup_time ? -1 : 1; });
    $('[data-today-title]').textContent = longDate(data.today);
    var waiting = data.orders.filter(function (o) { return o.status === 'Paid'; }).length;
    $('[data-today-sub]').textContent = today.length + ' collection' + (today.length === 1 ? '' : 's') + ' · ' + waiting + ' request' + (waiting === 1 ? '' : 's') + ' waiting';
    if (!today.length) { list.appendChild(el('p', { class: 'empty-state' }, 'No pick-ups today.')); return; }
    today.forEach(function (o) {
      var a = [];
      if (o.status === 'Confirmed') a.push(actionButton(o, 'ready', 'Mark ready', 'secondary'));
      if (o.status === 'Ready' || o.status === 'Confirmed') { a.push(actionButton(o, 'collected', 'Collected')); a.push(actionButton(o, 'noshow', 'Not collected', 'secondary')); }
      if (o.status === 'Paid') a.push(actionButton(o, 'approve', 'Approve'));
      list.appendChild(orderRow(o, a));
    });
  }

  function renderRequests(requests) {
    var list = $('[data-requests-list]');
    list.innerHTML = '';
    if (!requests.length) { list.appendChild(el('p', { class: 'empty-state' }, 'Nothing waiting. New paid orders appear here and in your email.')); return; }
    requests.forEach(function (o) {
      var card = el('article', { class: 'panel' });
      card.appendChild(el('strong', {}, o.kind.charAt(0).toUpperCase() + o.kind.slice(1) + ' · ' + o.id + ' · ' + money(o.total_cents)));
      card.appendChild(el('span', {}, longDate(o.pickup_date) + ' at ' + time12(o.pickup_time)));
      card.appendChild(el('span', { class: 'muted' }, o.items.split('\n').join(', ')));
      if (o.notes) card.appendChild(el('span', { class: 'field-error' }, 'Note: ' + o.notes));
      card.appendChild(el('span', { class: 'muted small' }, o.name + ' · ' + o.phone + ' · ' + o.email));
      var row = el('div', { class: 'order-actions' });
      row.appendChild(actionButton(o, 'approve', 'Approve'));
      row.appendChild(actionButton(o, 'decline', 'Decline and refund', 'secondary danger'));
      card.appendChild(row);
      list.appendChild(card);
    });
  }

  function renderWeek() {
    var grid = $('[data-week-grid]');
    grid.innerHTML = '';
    var dow = new Date(data.today + 'T12:00:00Z').getUTCDay();
    var monday = addDays(data.today, -((dow + 6) % 7) + weekOffset * 7);
    $('[data-week-title]').textContent = 'Week of ' + longDate(monday).replace(/^\w+ /, '');
    var blocked = String(data.settings.blocked_dates || '').split(',').map(function (s) { return s.trim(); });
    for (var i = 0; i < 7; i++) {
      var d = addDays(monday, i);
      var cell = el('div', { class: 'day' + (d === data.today ? ' today' : '') });
      cell.appendChild(el('strong', {}, shortDate(d)));
      if (blocked.indexOf(d) >= 0 || (d.slice(5) === '12-25' || d.slice(5) === '12-26')) cell.appendChild(el('span', { class: 'closed' }, 'No pick-ups'));
      data.orders.filter(function (o) { return o.pickup_date === d && ['Confirmed', 'Ready', 'Collected', 'Paid'].indexOf(o.status) >= 0; })
        .sort(function (a, b) { return a.pickup_time < b.pickup_time ? -1 : 1; })
        .forEach(function (o) { cell.appendChild(el('span', { class: 'pill' }, time12(o.pickup_time) + ' ' + o.kind + (o.status === 'Paid' ? ' (to approve)' : '') + ' · ' + o.id)); });
      grid.appendChild(cell);
    }
  }

  function renderVoucherList() {
    var list = $('[data-voucher-list]');
    list.innerHTML = '';
    if (!data.vouchers.length) { list.appendChild(el('p', { class: 'muted' }, 'No vouchers sold yet.')); return; }
    var head = el('div', { class: 'vrow muted small' });
    ['Code', 'Value', 'Left', 'Expires'].forEach(function (h) { head.appendChild(el('span', {}, h)); });
    list.appendChild(head);
    data.vouchers.forEach(function (v) {
      var r = el('div', { class: 'vrow' });
      r.appendChild(el('span', { class: 'mono' }, v.code));
      r.appendChild(el('span', {}, money(v.value_cents)));
      r.appendChild(el('span', {}, money(v.balance_cents)));
      r.appendChild(el('span', { class: 'muted' }, v.expires));
      list.appendChild(r);
    });
  }

  function showVoucher(v) {
    var box = $('[data-voucher-result]');
    box.innerHTML = '';
    var card = el('article', { class: 'panel' });
    card.style.maxWidth = '560px';
    card.appendChild(el('strong', { class: 'mono' }, v.code + ' · ' + money(v.value_cents) + ' voucher'));
    card.appendChild(el('span', { style: 'font-size:28px;font-weight:300' }, money(v.balance_cents) + ' left'));
    card.appendChild(el('span', { class: 'muted small' }, 'Expires ' + v.expires));
    if (v.balance_cents > 0) {
      var f = el('form', { class: 'btn-row', novalidate: '' });
      f.style.alignItems = 'end';
      f.innerHTML = '<div class="field"><label for="v-spend">Amount spent today ($)</label><input id="v-spend" name="spend" type="text" inputmode="decimal" style="width:160px"></div><button class="btn" type="submit">Take off balance</button>';
      f.addEventListener('submit', function (e) {
        e.preventDefault();
        var dollars = Number(String(f.elements.spend.value).replace(/[$\s]/g, ''));
        if (!(dollars > 0)) { status('error', 'Enter the amount spent, e.g. 12.50'); return; }
        var b = $('button', f); b.disabled = true; b.textContent = 'Saving…';
        call('staffVoucher', { code: v.code, spend_cents: Math.round(dollars * 100) }).then(function (r) {
          if (!r.ok) { status('error', r.error); b.disabled = false; b.textContent = 'Take off balance'; return; }
          status('ok', money(Math.round(dollars * 100)) + ' taken off. ' + money(r.voucher.balance_cents) + ' left on ' + r.voucher.code + '.');
          showVoucher(r.voucher);
          load(true);
        }).catch(function (e2) { if (e2.message !== 'auth') { status('error', 'Could not save. Try again.'); b.disabled = false; b.textContent = 'Take off balance'; } });
      });
      card.appendChild(f);
    } else {
      card.appendChild(el('span', { class: 'field-error' }, 'Nothing left on this voucher.'));
    }
    if (v.history) card.appendChild(el('pre', { class: 'muted small', style: 'white-space:pre-wrap;margin:0;font-family:inherit' }, v.history));
    box.appendChild(card);
  }

  function renderSettings() {
    var f = $('[data-settings-form]');
    var s = data.settings;
    f.elements.specials.value = s.specials;
    f.elements.sold_out.value = s.sold_out;
    f.elements.notice.value = s.notice;
    f.elements.hours_weekday.value = s.hours_weekday;
    f.elements.hours_weekend.value = s.hours_weekend;
    f.elements.blocked_dates.value = s.blocked_dates;
    f.elements.ordering_open.checked = s.ordering_open;
  }

  // ---------------------------------------------- wire up
  // A gift voucher's QR code opens staff.html#voucher=CODE. Take the code off the address straight away,
  // then look it up as soon as staff are signed in.
  var pendingVoucher = null;
  function openPendingVoucher() {
    if (!pendingVoucher) return;
    var code = pendingVoucher;
    pendingVoucher = null;
    $('[data-tab="vouchers"]').click();
    var f = $('[data-voucher-lookup]');
    f.elements.code.value = code;
    f.requestSubmit ? f.requestSubmit() : f.dispatchEvent(new Event('submit', { cancelable: true }));
  }

  document.addEventListener('DOMContentLoaded', function () {
    if (window.FGS_TEST_MODE) $('[data-test-banner]').hidden = false;
    var m = /^#voucher=([A-Za-z0-9-]{6,20})$/.exec(location.hash);
    if (m) {
      pendingVoucher = decodeURIComponent(m[1]).toUpperCase();
      try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* older browsers keep the hash */ }
      var note = $('[data-login] .form-status');
      if (note) { note.className = 'form-status'; note.textContent = 'Sign in to open voucher ' + pendingVoucher + '.'; }
    }

    $('[data-login-form]').addEventListener('submit', function (e) {
      e.preventDefault();
      var f = e.target;
      var s = $('.form-status', f);
      var b = $('button', f);
      if (!f.elements.pin.value) { s.className = 'form-status error'; s.textContent = 'Enter the staff PIN.'; return; }
      b.disabled = true; b.textContent = 'Signing in…';
      call('staffLogin', { pin: f.elements.pin.value }).then(function (r) {
        b.disabled = false; b.textContent = 'Sign in';
        if (!r.ok) { s.className = 'form-status error'; s.textContent = r.error; return; }
        token = r.token;
        store('fgs-staff', token);
        f.reset(); s.textContent = '';
        showApp(true);
        load();
        openPendingVoucher();
      }).catch(function (err) { b.disabled = false; b.textContent = 'Sign in'; s.className = 'form-status error'; s.textContent = err.message && err.message.indexOf('not connected') >= 0 ? err.message : 'Could not reach the ordering server.'; });
    });

    $$('[data-tab]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        $$('[data-tab]').forEach(function (x) { x.removeAttribute('aria-current'); });
        btn.setAttribute('aria-current', 'page');
        $$('[data-panel]').forEach(function (p) { p.hidden = p.getAttribute('data-panel') !== btn.getAttribute('data-tab'); });
        status('', '');
      });
    });
    $$('[data-week]').forEach(function (b) { b.addEventListener('click', function () { weekOffset += Number(b.getAttribute('data-week')); renderWeek(); }); });
    $('[data-refresh]').addEventListener('click', function () { load(); });
    $('[data-signout]').addEventListener('click', function () { signOut(''); });

    $('[data-voucher-lookup]').addEventListener('submit', function (e) {
      e.preventDefault();
      var code = e.target.elements.code.value.trim();
      if (!code) { status('error', 'Type the voucher code.'); return; }
      status('', 'Looking up…');
      call('staffVoucher', { code: code }).then(function (r) {
        if (!r.ok) { status('error', r.error); $('[data-voucher-result]').innerHTML = ''; return; }
        status('', '');
        showVoucher(r.voucher);
      }).catch(function (err) { if (err.message !== 'auth') status('error', 'Could not reach the ordering server.'); });
    });

    $('[data-settings-form]').addEventListener('submit', function (e) {
      e.preventDefault();
      var f = e.target;
      var b = $('button[type=submit]', f);
      b.disabled = true; b.textContent = 'Saving…';
      call('staffSettings', {
        specials: f.elements.specials.value, sold_out: f.elements.sold_out.value, notice: f.elements.notice.value,
        hours_weekday: f.elements.hours_weekday.value.trim(), hours_weekend: f.elements.hours_weekend.value.trim(),
        blocked_dates: f.elements.blocked_dates.value.trim(), ordering_open: f.elements.ordering_open.checked
      }).then(function (r) {
        b.disabled = false; b.textContent = 'Save';
        if (!r.ok) { status('error', r.error); return; }
        status('ok', 'Saved. The website updates within a minute.');
        load(true);
      }).catch(function (err) { b.disabled = false; b.textContent = 'Save'; if (err.message !== 'auth') status('error', 'Could not save. Try again.'); });
    });

    token = recall('fgs-staff');
    if (token) { showApp(true); load(); openPendingVoucher(); }
  });
})();
