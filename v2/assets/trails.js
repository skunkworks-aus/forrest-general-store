/* Forrest Trails: progress is kept on the visitor's phone only. */
(function () {
  'use strict';
  // TO UPDATE with the owner: the real places, clues and answers.
  var TRAILS = [
    { id: 'lake', name: 'Lake Elizabeth', kind: 'Walk · family', clue: 'Example clue until the real one arrives: type FORREST.', answer: 'forrest' },
    { id: 'falls', name: 'Stevensons Falls', kind: 'Walk · waterfall', clue: 'Example clue until the real one arrives: type FORREST.', answer: 'forrest' },
    { id: 'mtb', name: 'Forrest mountain bike trails', kind: 'Ride', clue: 'Example clue until the real one arrives: type FORREST.', answer: 'forrest' },
    { id: 't4', name: 'Trail 4 (to update)', kind: 'To update', clue: 'Example clue until the real one arrives: type FORREST.', answer: 'forrest' },
    { id: 't5', name: 'Trail 5 (to update)', kind: 'To update', clue: 'Example clue until the real one arrives: type FORREST.', answer: 'forrest' },
    { id: 't6', name: 'Trail 6 (to update)', kind: 'To update', clue: 'Example clue until the real one arrives: type FORREST.', answer: 'forrest' }
  ];
  var KEY = 'fgs-trails-v1';
  var memory = {};
  function load() { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return memory; } }
  function save(s) { memory = s; try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* private mode: keep in memory */ } }
  function norm(s) { return String(s).toLowerCase().replace(/[^a-z0-9]/g, ''); }

  document.addEventListener('DOMContentLoaded', function () {
    var root = document.querySelector('[data-trails]');
    if (!root) return;
    var cards = root.querySelector('[data-trails-cards]');
    var progress = root.querySelector('[data-trails-progress]');
    var reward = root.querySelector('[data-trails-reward]');
    var codeBox = root.querySelector('[data-trails-code]');

    function render() {
      var state = load();
      var got = TRAILS.filter(function (t) { return state[t.id]; }).length;
      progress.textContent = got + ' of ' + TRAILS.length + ' cards collected';
      cards.innerHTML = '';
      TRAILS.forEach(function (t) {
        var card = document.createElement('article');
        card.className = 'card';
        var body = document.createElement('div');
        body.className = 'card-body';
        var tag = document.createElement('p');
        tag.className = 'eyebrow';
        tag.textContent = state[t.id] ? 'Collected' : t.kind;
        var h = document.createElement('h3');
        h.textContent = t.name;
        body.appendChild(tag);
        body.appendChild(h);
        if (!state[t.id]) {
          var form = document.createElement('form');
          form.className = 'stack';
          form.noValidate = true;
          var id = 'answer-' + t.id;
          form.innerHTML = '<p class="muted"></p><div class="field"><label for="' + id + '">Your answer</label><input id="' + id + '" type="text" autocomplete="off" autocapitalize="off" aria-describedby="' + id + '-error"><span class="field-error" id="' + id + '-error" aria-live="polite"></span></div><button class="btn small" type="submit">Check answer</button>';
          form.querySelector('p').textContent = t.clue;
          form.addEventListener('submit', function (e) {
            e.preventDefault();
            var input = form.querySelector('input');
            var err = form.querySelector('.field-error');
            if (norm(input.value) === norm(t.answer)) {
              var s = load(); s[t.id] = new Date().toISOString().slice(0, 10); save(s); render();
              var next = cards.querySelector('input'); if (next) next.focus(); else reward.querySelector('h2').focus();
            } else {
              input.setAttribute('aria-invalid', 'true');
              err.textContent = input.value ? 'Not quite. Have another look.' : 'Type your answer first.';
            }
          });
          body.appendChild(form);
        }
        card.appendChild(body);
        cards.appendChild(card);
      });
      if (got === TRAILS.length) {
        reward.hidden = false;
        reward.querySelector('h2').setAttribute('tabindex', '-1');
        var s = load();
        if (!s.code) { s.code = 'FT-' + Math.random().toString(36).slice(2, 6).toUpperCase(); save(s); }
        codeBox.textContent = s.code;
      }
    }
    render();
  });
})();
