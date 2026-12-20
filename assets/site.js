/* Forrest General Store v2: menu, ordering, club and order status. No libraries. */
(function () {
  'use strict';
  var API = window.FGS_API_URL || '';
  var PHONE = '(03) 5236 6496';
  var TEL = 'tel:0352366496';
  var TZ = 'Australia/Melbourne';
  var DEFAULT_HOURS = { weekday: '08:00-16:00', weekend: '08:00-14:00' };

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function money(cents) { return '$' + (cents / 100).toFixed(cents % 100 ? 2 : 0); }
  function el(tag, attrs, text) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    if (text !== undefined) n.textContent = text;
    return n;
  }

  function api(action, body) {
    if (!API) return Promise.reject(new Error('offline'));
    var payload = Object.assign({ action: action }, body || {});
    return fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(payload) })
      .then(function (r) { return r.json(); });
  }

  var catalogPromise = null;
  function catalog() {
    if (catalogPromise) return catalogPromise;
    try {
      var hit = JSON.parse(sessionStorage.getItem('fgs-catalog') || 'null');
      if (hit && Date.now() - hit.at < 60000) return (catalogPromise = Promise.resolve(hit.data));
    } catch (e) { /* storage can be blocked */ }
    catalogPromise = api('catalog').then(function (data) {
      if (!data || !data.ok) throw new Error('catalog');
      try { sessionStorage.setItem('fgs-catalog', JSON.stringify({ at: Date.now(), data: data })); } catch (e) { /* ignore */ }
      return data;
    });
    return catalogPromise;
  }

  // ------------------------------------------------ time in Forrest
  function nowParts() {
    var p = {};
    new Intl.DateTimeFormat('en-AU', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23' })
      .formatToParts(new Date()).forEach(function (x) { p[x.type] = x.value; });
    return { date: p.year + '-' + p.month + '-' + p.day, minutes: Number(p.hour) * 60 + Number(p.minute), weekday: p.weekday };
  }
  function toMin(t) { var p = String(t).split(':'); return Number(p[0]) * 60 + Number(p[1]); }
  function hhmm(m) { return ('0' + Math.floor(m / 60)).slice(-2) + ':' + ('0' + (m % 60)).slice(-2); }
  function time12(m) { var h = Math.floor(m / 60), mm = m % 60; return (h % 12 || 12) + (mm ? ':' + ('0' + mm).slice(-2) : '') + (h < 12 ? 'am' : 'pm'); }
  function isWeekend(date) { var d = new Date(date + 'T12:00:00Z').getUTCDay(); return d === 0 || d === 6; }
  function hoursFor(date, hours) {
    var spec = (isWeekend(date) ? hours.weekend : hours.weekday) || '08:00-16:00';
    var p = spec.split('-');
    return { open: toMin(p[0]), close: toMin(p[1]) };
  }
  function addDays(date, n) { return new Date(Date.parse(date + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10); }
  function longDate(d) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return d;
    return new Intl.DateTimeFormat('en-AU', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(d + 'T12:00:00Z'));
  }

  // ------------------------------------------------ header
  function initHeader() {
    var toggle = $('.nav-toggle');
    var nav = $('.site-nav');
    if (toggle && nav) {
      var setOpen = function (open) {
        nav.hidden = !open;
        toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      };
      toggle.addEventListener('click', function () { setOpen(nav.hidden); });
      // close the drop-down with Escape, a tap outside it, or after picking a link
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && !nav.hidden) { setOpen(false); toggle.focus(); }
      });
      document.addEventListener('click', function (e) {
        if (!nav.hidden && !nav.contains(e.target) && !toggle.contains(e.target)) setOpen(false);
      });
      nav.addEventListener('click', function (e) { if (e.target.closest('a')) setOpen(false); });
    }
    var banner = $('[data-test-banner]');
    if (banner && window.FGS_TEST_MODE) banner.hidden = false;
    paintOpenNow(DEFAULT_HOURS, ['2026-12-25', '2026-12-26', '2027-12-25', '2027-12-26']);
    catalog().then(function (c) {
      paintOpenNow(c.hours, c.closed_dates);
      var n = $('[data-notice]');
      if (n && c.notice) { n.textContent = c.notice; n.hidden = false; }
    }).catch(function () { /* keep the defaults */ });
  }

  function paintOpenNow(hours, closed) {
    var now = nowParts();
    var h = hoursFor(now.date, hours);
    var shut = (closed || []).indexOf(now.date) >= 0;
    $$('[data-open-now]').forEach(function (node) {
      var open = !shut && now.minutes >= h.open && now.minutes < h.close;
      node.classList.toggle('is-open', open);
      if (shut) node.textContent = 'Closed today';
      else if (open) node.textContent = 'Open now until ' + time12(h.close);
      else if (now.minutes < h.open) node.textContent = 'Opens ' + time12(h.open) + ' today';
      else node.textContent = 'Closed now';
    });
  }

  // ------------------------------------------------ menu specials
  function initSpecials() {
    var box = $('[data-specials]');
    var items = $$('[data-board] li');
    if (!box && !items.length) return;
    catalog().then(function (c) {
      if (box && c.specials.length) {
        var list = $('[data-specials-list]', box);
        c.specials.forEach(function (s) { list.appendChild(el('li', {}, s)); });
        box.hidden = false;
      }
      if (items.length && c.sold_out.length) {
        var gone = c.sold_out.map(function (s) { return s.toLowerCase(); });
        items.forEach(function (li) {
          var name = li.textContent.toLowerCase();
          if (gone.some(function (g) { return name.indexOf(g) >= 0 || g.indexOf(name) >= 0; })) {
            li.classList.add('sold');
            li.appendChild(el('span', { class: 'visually-hidden' }, ' (sold out today)'));
          }
        });
      }
    }).catch(function () {});
  }

  // ------------------------------------------------ forms (shared)
  function setStatus(form, kind, message) {
    var s = $('.form-status', form);
    if (!s) return;
    s.className = 'form-status' + (kind ? ' ' + kind : '');
    s.textContent = message || '';
    if (message) s.focus && s.setAttribute('tabindex', '-1');
    if (message && kind === 'error') s.focus();
  }
  function clearErrors(form) {
    $$('[aria-invalid]', form).forEach(function (n) { n.removeAttribute('aria-invalid'); });
    $$('.field-error', form).forEach(function (n) { n.textContent = ''; });
  }
  function fieldError(form, name, message) {
    var input = form.elements[name];
    if (!input || !input.setAttribute) return false;
    input.setAttribute('aria-invalid', 'true');
    var holder = $('#' + name + '-error', form);
    if (holder) holder.textContent = message;
    input.focus();
    return true;
  }
  function busy(button, on, label) {
    if (!button) return;
    if (on) { button.dataset.label = button.textContent; button.textContent = label; button.disabled = true; button.setAttribute('aria-busy', 'true'); }
    else { button.textContent = button.dataset.label || button.textContent; button.disabled = false; button.removeAttribute('aria-busy'); }
  }
  function offlineMessage(container) {
    container.innerHTML = '';
    var p = el('p', { class: 'empty-state' });
    p.appendChild(document.createTextNode('Online ordering opens soon. Until then, call us on '));
    p.appendChild(el('a', { href: TEL }, PHONE));
    p.appendChild(document.createTextNode(' and we will take your order over the phone.'));
    container.appendChild(p);
  }

  // ------------------------------------------------ order form
  function initOrderForm() {
    var form = $('[data-order-form]');
    if (!form) return;
    var kind = form.getAttribute('data-kind');
    var itemsBox = $('[data-items]', form);
    var summary = $('[data-summary]', form);
    var payBtn = $('[data-pay]', form);
    var dateInput = form.elements.pickup_date;
    var timeSelect = form.elements.pickup_time;
    var dateHint = $('#pickup_date-hint', form);
    var qty = {};
    var products = [];
    var c = null;

    function renderSummary() {
      summary.innerHTML = '';
      var total = 0;
      products.forEach(function (p) {
        if (!qty[p.id]) return;
        total += qty[p.id] * p.price_cents;
        var row = el('div', { class: 'row' });
        row.appendChild(el('span', {}, qty[p.id] + ' × ' + p.name));
        row.appendChild(el('span', {}, money(qty[p.id] * p.price_cents)));
        summary.appendChild(row);
      });
      if (!total) summary.appendChild(el('p', { class: 'muted' }, 'Nothing chosen yet.'));
      var t = el('div', { class: 'row total' });
      t.appendChild(el('span', {}, 'Total (incl. GST)'));
      t.appendChild(el('span', {}, money(total)));
      summary.appendChild(t);
      payBtn.textContent = total ? 'Pay ' + money(total) + ' with Square' : 'Choose something to order';
      payBtn.disabled = !total;
    }

    function renderItems() {
      itemsBox.innerHTML = '';
      products.forEach(function (p) {
        var row = el('div', { class: 'item' });
        var text = el('div', { class: 'item-text' });
        text.appendChild(el('span', { class: 'item-name', id: 'n-' + p.id }, p.name));
        if (p.description) text.appendChild(el('span', { class: 'muted small' }, p.description));
        row.appendChild(text);
        row.appendChild(el('span', { class: 'item-price' }, money(p.price_cents)));
        var st = el('div', { class: 'stepper', role: 'group', 'aria-labelledby': 'n-' + p.id });
        var minus = el('button', { type: 'button', 'aria-label': 'One less ' + p.name }, '−');
        var out = el('output', { 'aria-live': 'polite', 'aria-label': 'How many ' + p.name }, '0');
        var plus = el('button', { type: 'button', 'aria-label': 'One more ' + p.name }, '+');
        minus.addEventListener('click', function () { qty[p.id] = Math.max(0, (qty[p.id] || 0) - 1); out.textContent = qty[p.id]; renderSummary(); });
        plus.addEventListener('click', function () { qty[p.id] = Math.min(50, (qty[p.id] || 0) + 1); out.textContent = qty[p.id]; renderSummary(); });
        st.appendChild(minus); st.appendChild(out); st.appendChild(plus);
        row.appendChild(st);
        itemsBox.appendChild(row);
      });
    }

    function earliest() {
      var n = c.notice_days[kind] || 0;
      var d = addDays(c.today, n);
      for (var i = 0; i < 30 && c.closed_dates.indexOf(d) >= 0; i++) d = addDays(d, 1);
      return d;
    }

    function renderTimes() {
      var date = dateInput.value;
      var keep = timeSelect.value;
      timeSelect.innerHTML = '';
      if (!date) { timeSelect.appendChild(el('option', { value: '' }, 'Choose a date first')); return; }
      var h = hoursFor(date, c.hours);
      var from = h.open;
      if (kind === 'picnics' && date === nowParts().date) from = Math.max(from, Math.ceil((nowParts().minutes + c.picnic_lead_minutes) / 30) * 30);
      var count = 0;
      for (var m = from; m <= h.close - 30; m += 30) {
        timeSelect.appendChild(el('option', { value: hhmm(m) }, time12(m)));
        count++;
      }
      if (!count) timeSelect.appendChild(el('option', { value: '' }, 'No times left that day'));
      if (keep && $('option[value="' + keep + '"]', timeSelect)) timeSelect.value = keep;
    }

    function checkDate() {
      var d = dateInput.value;
      var msg = '';
      if (d && d < dateInput.min) msg = 'The earliest pick-up is ' + longDate(dateInput.min) + '.';
      else if (d && c.closed_dates.indexOf(d) >= 0) msg = 'We are not taking pick-ups that day. Please choose another.';
      var holder = $('#pickup_date-error', form);
      holder.textContent = msg;
      if (msg) dateInput.setAttribute('aria-invalid', 'true'); else dateInput.removeAttribute('aria-invalid');
      renderTimes();
    }

    catalog().then(function (data) {
      c = data;
      products = c.products.filter(function (p) { return p.kind === kind; });
      if (!c.ordering_open || !products.length) {
        offlineMessage(itemsBox);
        $$('[data-needs-order]', form).forEach(function (n) { n.hidden = true; });
        return;
      }
      renderItems();
      renderSummary();
      var min = earliest();
      dateInput.min = min;
      dateInput.max = addDays(c.today, 120);
      if (kind === 'picnics') dateInput.value = c.today;
      if (dateHint) {
        dateHint.textContent = kind === 'picnics'
          ? 'Same day is fine. Allow about an hour.'
          : 'Earliest pick-up: ' + longDate(min) + '. Weekends close at 2pm. Closed Christmas Day and Boxing Day.';
      }
      checkDate();
      dateInput.addEventListener('change', checkDate);
    }).catch(function () {
      offlineMessage(itemsBox);
      $$('[data-needs-order]', form).forEach(function (n) { n.hidden = true; });
    });

    form.addEventListener('input', function () { if ($('.form-status.error', form)) setStatus(form, '', ''); });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      clearErrors(form);
      setStatus(form, '', '');
      var items = Object.keys(qty).filter(function (id) { return qty[id] > 0; }).map(function (id) { return { id: id, qty: qty[id] }; });
      if (!items.length) { setStatus(form, 'error', 'Please choose at least one item.'); return; }
      var f = form.elements;
      var body = {
        kind: kind, items: items, pickup_date: f.pickup_date.value, pickup_time: f.pickup_time.value,
        name: f.name.value, email: f.email.value, phone: f.phone.value, notes: f.notes ? f.notes.value : '', website: f.website.value
      };
      var required = [['pickup_date', 'Please choose a pick-up date.'], ['pickup_time', 'Please choose a pick-up time.'], ['name', 'Please enter your name.'], ['phone', 'Please enter a phone number.'], ['email', 'Please enter your email.']];
      for (var i = 0; i < required.length; i++) {
        if (!String(body[required[i][0]]).trim()) { fieldError(form, required[i][0], required[i][1]); setStatus(form, 'error', required[i][1]); return; }
      }
      busy(payBtn, true, 'Taking you to Square…');
      api('createOrder', body).then(function (r) {
        if (r.ok && r.pay_url) {
          setStatus(form, 'ok', 'Order ' + r.order + ' started. Taking you to Square to pay…');
          window.location.href = r.pay_url;
          return;
        }
        busy(payBtn, false);
        if (r.field) fieldError(form, r.field, r.error);
        setStatus(form, 'error', r.error || 'Something went wrong. Please try again.');
      }).catch(function () {
        busy(payBtn, false);
        setStatus(form, 'error', 'We could not reach the shop\'s system. Check your connection and try again, or call ' + PHONE + '.');
      });
    });
  }

  // ------------------------------------------------ vouchers
  function initVoucherForm() {
    var form = $('[data-voucher-form]');
    if (!form) return;
    var box = $('[data-amounts]', form);
    var btn = $('[data-pay]', form);
    catalog().then(function (c) {
      if (!c.ordering_open || !c.voucher_amounts.length) {
        offlineMessage(box);
        $$('[data-needs-order]', form).forEach(function (n) { n.hidden = true; });
        return;
      }
      box.innerHTML = '';
      c.voucher_amounts.forEach(function (a, i) {
        var l = el('label', { class: 'choice' });
        var input = el('input', { type: 'radio', name: 'voucher_amount', value: String(a) });
        if (i === 1 || c.voucher_amounts.length === 1) input.checked = true;
        l.appendChild(input);
        l.appendChild(el('span', {}, '$' + a));
        box.appendChild(l);
      });
      function label() { var v = form.querySelector('input[name=voucher_amount]:checked'); btn.textContent = v ? 'Pay $' + v.value + ' with Square' : 'Choose an amount'; }
      box.addEventListener('change', label);
      label();
    }).catch(function () { offlineMessage(box); $$('[data-needs-order]', form).forEach(function (n) { n.hidden = true; }); });

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      clearErrors(form);
      var f = form.elements;
      var chosen = form.querySelector('input[name=voucher_amount]:checked');
      if (!chosen) { setStatus(form, 'error', 'Please choose an amount.'); return; }
      if (!f.name.value.trim()) { fieldError(form, 'name', 'Please enter your name.'); setStatus(form, 'error', 'Please enter your name.'); return; }
      if (!f.email.value.trim()) { fieldError(form, 'email', 'Please enter your email.'); setStatus(form, 'error', 'Please enter your email.'); return; }
      busy(btn, true, 'Taking you to Square…');
      api('createOrder', {
        kind: 'voucher', voucher_amount: Number(chosen.value), name: f.name.value, email: f.email.value,
        recipient_name: f.recipient_name.value, recipient_email: f.recipient_email.value, message: f.message.value, website: f.website.value
      }).then(function (r) {
        if (r.ok && r.pay_url) { window.location.href = r.pay_url; return; }
        busy(btn, false);
        if (r.field) fieldError(form, r.field, r.error);
        setStatus(form, 'error', r.error || 'Something went wrong. Please try again.');
      }).catch(function () {
        busy(btn, false);
        setStatus(form, 'error', 'We could not reach the shop\'s system. Please try again, or call ' + PHONE + '.');
      });
    });
  }

  // ------------------------------------------------ become a supplier
  function initSupplierForm() {
    var form = $('[data-supplier-form]');
    if (!form) return;
    var need = [['business', 'Please enter your business name.'], ['name', 'Please enter your name.'], ['email', 'Please enter your email.'], ['products', 'Please tell us a little about what you make.']];
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      clearErrors(form);
      var data = {};
      ['business', 'name', 'email', 'phone', 'place', 'products', 'website'].forEach(function (k) { data[k] = form.elements[k].value.trim(); });
      var missing = need.filter(function (n) { return !data[n[0]]; });
      if (missing.length) {
        missing.slice().reverse().forEach(function (n) { fieldError(form, n[0], n[1]); });
        setStatus(form, 'error', missing[0][1]);
        return;
      }
      var btn = $('button[type=submit]', form);
      busy(btn, true, 'Sending…');
      api('supplierEnquiry', data).then(function (r) {
        busy(btn, false);
        if (r.ok) {
          form.reset();
          setStatus(form, 'ok', 'Thanks. It\'s with the store now, and we\'ll reply to your email.');
        } else {
          if (r.field) fieldError(form, r.field, r.error);
          setStatus(form, 'error', r.error || 'Please try again.');
        }
      }).catch(function () {
        busy(btn, false);
        setStatus(form, 'error', 'We could not send that just now. Please email forrestgeneralstore@gmail.com or call ' + PHONE + '.');
      });
    });
  }

  // ------------------------------------------------ club
  function initClub() {
    $$('[data-club-form]').forEach(function (form) {
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        clearErrors(form);
        var btn = $('button[type=submit]', form);
        var email = form.elements.email.value.trim();
        if (!email) { fieldError(form, 'email', 'Please enter your email.'); setStatus(form, 'error', 'Please enter your email.'); return; }
        busy(btn, true, 'Joining…');
        api('joinClub', { email: email, website: form.elements.website.value }).then(function (r) {
          busy(btn, false);
          if (r.ok) {
            if (form.hasAttribute('data-redirect')) { window.location.href = 'club.html?joined=1'; return; }
            form.reset();
            setStatus(form, 'ok', 'You\'re in. Check your inbox for a welcome email.');
          } else {
            setStatus(form, 'error', r.error || 'Please try again.');
          }
        }).catch(function () {
          busy(btn, false);
          setStatus(form, 'error', API ? 'We could not reach the shop\'s system. Please try again.' : 'The club opens soon. Ask at the counter to join.');
        });
      });
    });
    var leave = $('[data-club-leave]');
    var params = new URLSearchParams(location.search);
    if (params.get('joined')) { var j = $('[data-club-joined]'); if (j) j.hidden = false; }
    if (leave && params.get('leave')) {
      leave.hidden = false;
      var msg = $('.form-status', leave);
      msg.className = 'form-status';
      msg.textContent = 'Taking you off the list…';
      api('leaveClub', { token: params.get('leave') }).then(function (r) {
        msg.className = 'form-status ' + (r.ok ? 'ok' : 'error');
        msg.textContent = r.ok ? 'Done. You have left the club and won\'t get any more emails.' : r.error;
      }).catch(function () { msg.className = 'form-status error'; msg.textContent = 'We could not reach the shop\'s system. Please try again.'; });
    }
  }

  // ------------------------------------------------ order received
  function initOrderStatus() {
    var box = $('[data-order-status]');
    if (!box) return;
    var params = new URLSearchParams(location.search);
    var id = params.get('order');
    var token = params.get('t');
    var title = $('[data-title]', box);
    var lede = $('[data-lede]', box);
    var details = $('[data-details]', box);
    var steps = $('[data-steps]', box);
    var tries = 0;
    if (!id || !token) { title.textContent = 'We could not find that order'; lede.textContent = 'Check the link in your email, or call ' + PHONE + '.'; return; }

    function show(o) {
      details.innerHTML = '';
      var when = o.pickup_date ? longDate(o.pickup_date) + ' at ' + time12(toMin(o.pickup_time)) : '';
      String(o.items).split('\n').forEach(function (line) { details.appendChild(el('div', { class: 'row' }, line)); });
      var t = el('div', { class: 'row total' }); t.appendChild(el('span', {}, 'Total')); t.appendChild(el('span', {}, money(o.total_cents))); details.appendChild(t);
      details.hidden = false;
      steps.innerHTML = '';
      function step(done, a, b) { var li = el('li', done ? { class: 'done' } : {}); li.appendChild(el('span', {}, a)); li.appendChild(el('span', { class: 'muted' }, b)); steps.appendChild(li); }
      var paid = ['Paid', 'Confirmed', 'Ready', 'Collected', 'Issued'].indexOf(o.status) >= 0;
      if (o.status === 'Awaiting payment') {
        title.textContent = 'Waiting for your payment';
        lede.textContent = 'If you have just paid, this page will update in a moment.';
        if (o.pay_url) { var a = el('a', { class: 'btn', href: o.pay_url }, 'Pay with Square'); steps.appendChild(a); }
        return false;
      }
      if (o.kind === 'voucher') {
        title.textContent = 'Thanks, ' + o.first_name + '. Your voucher is on its way.';
        lede.textContent = 'We have emailed it as a PDF. It lasts at least three years.';
        return true;
      }
      if (o.status === 'Declined') { title.textContent = 'Sorry, we can\'t make this order'; lede.textContent = 'We have refunded you in full and sent an email. Call ' + PHONE + ' and we will find another day.'; return true; }
      if (o.status === 'Abandoned' || o.status === 'Cancelled') { title.textContent = 'This order was not paid'; lede.textContent = 'Nothing was charged. You can start a new order any time.'; return true; }
      title.textContent = 'Thanks, ' + o.first_name + '. Your order is in.';
      lede.textContent = 'Order ' + o.id + '. We have emailed you a copy.';
      step(paid, 'Paid', 'Your receipt from Square is in your inbox.');
      if (o.kind !== 'picnics') step(o.status !== 'Paid', o.status === 'Paid' ? 'We confirm within one business day' : 'Confirmed', o.status === 'Paid' ? 'We check the kitchen can do it, then email you. If we can\'t, you get a full refund.' : 'See you at the counter.');
      step(o.status === 'Collected', 'Collect at the counter', when + '. Just give your name.');
      return true;
    }

    function poll() {
      tries++;
      api('checkOrder', { order: id, token: token }).then(function (r) {
        if (!r.ok) { title.textContent = 'We could not find that order'; lede.textContent = r.error + ' Call ' + PHONE + ' if you were charged.'; return; }
        var settled = show(r.order);
        if (!settled && tries < 20) setTimeout(poll, 3000);
        if (!settled && tries >= 20) lede.textContent = 'We have not seen your payment yet. If you paid, it can take a few minutes: we will email you as soon as it arrives.';
      }).catch(function () {
        if (tries < 5) setTimeout(poll, 3000);
        else { title.textContent = 'We could not check your order'; lede.textContent = 'If you paid, you will get an email from us. Questions: ' + PHONE + '.'; }
      });
    }
    poll();
  }

  function initCabinet() {
    var cab = $('[data-cabinet]');
    if (!cab) return;
    var chips = $$('[data-filter]', cab), items = $$('[data-kind]', cab);
    chips.forEach(function (chip) {
      chip.addEventListener('click', function () {
        var f = chip.getAttribute('data-filter');
        chips.forEach(function (c) { c.setAttribute('aria-pressed', String(c === chip)); });
        items.forEach(function (it) { it.hidden = f !== 'all' && it.getAttribute('data-kind') !== f; });
        $$('.shelf', cab).forEach(function (sh) { sh.hidden = !$$('[data-kind]', sh).some(function (it) { return !it.hidden; }); });
      });
    });
    var dlg = $('[data-bottle-dialog]', cab);
    if (!dlg || typeof dlg.showModal !== 'function') return;
    var opener = null;
    $$('.bottle-btn', cab).forEach(function (btn) {
      btn.addEventListener('click', function () {
        opener = btn;
        var pic = $('img', btn).cloneNode(false);
        pic.className = ''; pic.removeAttribute('loading'); pic.setAttribute('data-bottle-photo', '');
        $('[data-bottle-photo]', dlg).replaceWith(pic);
        $('[data-bottle-maker]', dlg).textContent = btn.getAttribute('data-maker');
        $('[data-bottle-name]', dlg).textContent = btn.getAttribute('data-name') || btn.getAttribute('data-maker');
        $('[data-bottle-detail]', dlg).textContent = btn.getAttribute('data-detail');
        var todo = $('[data-bottle-todo]', dlg), t = btn.getAttribute('data-todo');
        todo.hidden = !t; todo.textContent = t ? 'TO UPDATE: ' + t : '';
        dlg.showModal();
      });
    });
    $('[data-bottle-close]', dlg).addEventListener('click', function () { dlg.close(); });
    dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener('close', function () { if (opener) opener.focus(); });
  }

  // ------------------------------------------------ photos staff add in the Galleries tab of the Sheet
  // They go first in their gallery. If the Sheet can't be reached, the built-in photos show as they are.
  var SAFE_LINK = /^(https:\/\/[^\s"'<>]+|[a-z0-9-]+\.html(#[a-z0-9-]+)?)$/;
  function sheetItem(it) {
    if (!it || !/^https:\/\/[^\s"'<>]+$/.test(it.src || '') || !it.alt) return null;
    var fig = el('figure', { class: 'g-item', 'data-from-sheet': '' });
    var img = el('img', { alt: it.alt, loading: 'lazy', decoding: 'async' });
    img.src = it.src;
    img.addEventListener('error', function () { fig.remove(); }); // a Drive file that isn't shared yet
    var cap = el('figcaption');
    if (it.title) { cap.appendChild(el('strong', {}, it.title)); if (it.caption) cap.appendChild(el('span', {}, it.caption)); }
    else cap.textContent = it.caption || '';
    if (it.link && SAFE_LINK.test(it.link)) {
      var a = el('a', { class: 'g-link', href: it.link });
      if (/^https:/.test(it.link)) a.setAttribute('rel', 'noopener');
      img.setAttribute('alt', '');
      cap.appendChild(el('span', { class: 'go' }, 'Have a look'));
      a.appendChild(img); a.appendChild(cap); fig.appendChild(a);
    } else {
      fig.appendChild(img); fig.appendChild(cap);
    }
    return fig;
  }
  function addSheetPhotos() {
    var galleries = $$('[data-gallery]');
    if (!galleries.length) return;
    catalog().then(function (c) {
      var extra = (c && c.galleries) || {};
      galleries.forEach(function (g) {
        var list = extra[g.getAttribute('data-gallery')];
        if (!list || !list.length) return;
        var track = $('.g-track', g);
        list.slice().reverse().forEach(function (it) { var f = sheetItem(it); if (f) track.insertBefore(f, track.firstChild); });
      });
      window.dispatchEvent(new Event('resize')); // galleries re-check whether they need arrows
    }).catch(function () {});
  }

  // ------------------------------------------------ rolling photo galleries
  // A row of photos you can swipe or step through with the arrows. While a gallery is on screen it moves on
  // by one photo every few seconds; it stops for good once the visitor touches it, and never moves with reduced motion set.
  var GALLERY_STEP_MS = 4500;
  function initGalleries() {
    var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    $$('[data-gallery]').forEach(function (g) {
      var track = $('.g-track', g), controls = $('.g-controls', g);
      var timer = null, visible = false, hovered = false, stopped = still;

      function overflows() { return track.scrollWidth > track.clientWidth + 4; }
      function step() { var first = $('.g-item', track); return first ? first.getBoundingClientRect().width + 16 : track.clientWidth; }
      function atEnd() { return track.scrollLeft + track.clientWidth >= track.scrollWidth - 4; }
      function move(dir) {
        if (dir > 0 && atEnd()) track.scrollTo({ left: 0, behavior: still ? 'auto' : 'smooth' });
        else if (dir < 0 && track.scrollLeft <= 4) track.scrollTo({ left: track.scrollWidth, behavior: still ? 'auto' : 'smooth' });
        else track.scrollBy({ left: dir * step(), behavior: still ? 'auto' : 'smooth' });
      }
      function sync() {
        controls.hidden = !overflows();
        clearInterval(timer); timer = null;
        if (!stopped && visible && !hovered && !document.hidden && overflows()) timer = setInterval(function () { move(1); }, GALLERY_STEP_MS);
      }
      function stop() { stopped = true; sync(); }

      $$('[data-dir]', controls).forEach(function (b) {
        b.addEventListener('click', function () { stop(); move(Number(b.getAttribute('data-dir'))); });
      });
      ['pointerdown', 'wheel', 'keydown', 'touchstart'].forEach(function (ev) { track.addEventListener(ev, stop, { passive: true }); });
      g.addEventListener('focusin', stop);
      g.addEventListener('mouseenter', function () { hovered = true; sync(); });
      g.addEventListener('mouseleave', function () { hovered = false; sync(); });
      document.addEventListener('visibilitychange', sync);
      window.addEventListener('resize', sync);
      if ('IntersectionObserver' in window) {
        new IntersectionObserver(function (entries) { visible = entries[0].isIntersecting; sync(); }, { threshold: 0.5 }).observe(g);
      } else { visible = true; }
      sync();
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    initGalleries();
    addSheetPhotos();
    initHeader();
    initSpecials();
    initOrderForm();
    initVoucherForm();
    initClub();
    initSupplierForm();
    initOrderStatus();
    initCabinet();
  });
})();
