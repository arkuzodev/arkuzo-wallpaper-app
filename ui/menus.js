/* Keyboard and screen reader behavior shared by every dropdown (.select-wrap). Opening and closing itself stays with the page that made it. */
(function () {
  'use strict';
  function part(wrap, what) { return wrap.querySelector(what); }
  function isOpen(wrap) { return !part(wrap, '.select-menu').hidden; }
  function items(wrap) { return Array.prototype.slice.call(wrap.querySelectorAll('.select-item')); }

  function sync() {
    document.querySelectorAll('.select-wrap').forEach(function (w) { part(w, '[aria-haspopup]').setAttribute('aria-expanded', String(isOpen(w))); });
  }

  document.addEventListener('click', function (ev) {
    var wrap = ev.target.closest('.select-wrap');
    if (!wrap) return setTimeout(sync);
    var before = isOpen(wrap), chosen = ev.target.closest('.select-item');
    setTimeout(function () {
      sync();
      if (!wrap.isConnected) return;
      if (!before && isOpen(wrap)) (part(wrap, '.select-item.active') || part(wrap, '.select-item')).focus();
      else if (chosen && !isOpen(wrap) && (document.activeElement === document.body || wrap.contains(document.activeElement))) part(wrap, '[aria-haspopup]').focus({ preventScroll: true });
    });
  }, true);

  document.addEventListener('keydown', function (ev) {
    var wrap = ev.target.closest && ev.target.closest('.select-wrap');
    if (!wrap) return;
    var trigger = part(wrap, '[aria-haspopup]'), list = items(wrap), at = list.indexOf(ev.target);
    if (!isOpen(wrap)) {
      if (ev.target === trigger && (ev.key === 'ArrowDown' || ev.key === 'ArrowUp')) { ev.preventDefault(); trigger.click(); }
      return;
    }
    var to = { ArrowDown: at + 1, ArrowUp: at < 0 ? list.length - 1 : at - 1, Home: 0, End: list.length - 1 }[ev.key];
    if (to !== undefined) { ev.preventDefault(); list[(to + list.length) % list.length].focus(); }
    if (ev.key === 'Escape') setTimeout(sync);
    if (ev.key === 'Tab') { trigger.focus(); trigger.click(); }     // Tab goes on from the closed menu
  }, true);
})();

/* A new state from the app draws the controls again. This finds the one that had the keyboard, with the text typed so far. */
window.keepFocus = function (draw) {
  'use strict';
  var el = document.activeElement, home = el && el !== document.body && el.parentElement.closest('[id]');
  function controls() { var h = document.getElementById(home.id); return h ? Array.prototype.slice.call(h.querySelectorAll('button, input')) : []; }
  var at = home ? controls().indexOf(el) : -1, typing = at >= 0 && el.type === 'text' && { value: el.value, from: el.selectionStart, to: el.selectionEnd };
  draw();
  if (at < 0 || el.isConnected || document.activeElement !== document.body) return;
  var again = controls()[at];
  if (!again || again.type !== el.type) return;
  again.focus({ preventScroll: true });
  if (typing) { again.value = typing.value; again.setSelectionRange(typing.from, typing.to); }
};
