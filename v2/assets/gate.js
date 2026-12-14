// Preview password screen for v2 until launch.
// This only hides the pages from casual visitors. The repository is public, so it is not real security.
// To change the password: python3 -c "import hashlib;print(hashlib.sha256(b'NEW PASSWORD').hexdigest())"
// and paste the result below. To remove the screen at launch, delete this file's <script> tag
// from v2/src/layout.html and v2/staff.html, then run python3 v2/build.py.
(function () {
  var HASH = '47a4330ccde462910914990d88bb087575532cbf51c87680af9baf1a67bbbdd3';
  var KEY = 'fgs-preview';
  try { if (localStorage.getItem(KEY) === HASH) return; } catch (e) { /* storage blocked: show the screen */ }

  var root = document.documentElement;
  root.classList.add('gated');
  var style = document.createElement('style');
  style.textContent =
    'html.gated body > :not(.gate) { display: none !important; }' +
    '.gate { min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 24px; background: #EFE9DD; }' +
    '.gate form { background: #FAF9F6; border: 1px solid #E5E2DA; padding: 32px; width: 100%; max-width: 380px; display: grid; gap: 14px; }' +
    '.gate h1 { font-size: 30px; font-weight: 300; }' +
    '.gate p { color: #5E625A; font-size: 15px; }' +
    '.gate label { font-weight: 500; font-size: 15px; }' +
    '.gate input { font: inherit; min-height: 48px; padding: 0 12px; border: 1px solid #B9B4A8; border-radius: 2px; width: 100%; }' +
    '.gate .gate-error { color: #8A2B1E; }';
  document.head.appendChild(style);

  function hex(buf) {
    return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }

  function show() {
    var box = document.createElement('div');
    box.className = 'gate';
    box.innerHTML =
      '<form novalidate>' +
      '<h1>Forrest General</h1>' +
      '<p>This site is a preview and isn\'t open yet. Enter the password to see it.</p>' +
      '<label for="gate-pw">Password</label>' +
      '<input id="gate-pw" type="password" autocomplete="current-password" required>' +
      '<p class="gate-error" role="alert" hidden>That password isn\'t right.</p>' +
      '<button class="btn" type="submit">Enter</button>' +
      '</form>';
    document.body.insertBefore(box, document.body.firstChild);
    var input = box.querySelector('input');
    var error = box.querySelector('.gate-error');
    input.focus();
    box.querySelector('form').addEventListener('submit', function (ev) {
      ev.preventDefault();
      crypto.subtle.digest('SHA-256', new TextEncoder().encode(input.value)).then(function (buf) {
        if (hex(buf) === HASH) {
          try { localStorage.setItem(KEY, HASH); } catch (e) { /* remembered for this page only */ }
          box.remove();
          root.classList.remove('gated');
        } else {
          error.hidden = false;
          input.select();
        }
      });
    });
  }

  if (document.body) show();
  else document.addEventListener('DOMContentLoaded', show);
})();
