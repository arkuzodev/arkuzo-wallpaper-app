/* Runs first in the page of every widget a user added (see docs/widgets.md). The widget talks to window.arkuzo and window.octos like a
   theme does; this file adds what only a widget needs: the look of the other widgets, and standing still while nobody can see it. */
(function () {
  'use strict';
  if (location.hostname !== 'widgets.arkuzo.local' || location.pathname.startsWith('/-/')) return;
  var paused = false, held = [], look = {}, lookListeners = [];

  // Timers wait while the wallpaper is paused or covered. requestAnimationFrame and CSS animations are held by the bridge.
  var timeout = window.setTimeout, interval = window.setInterval, clear = window.clearTimeout, waiting = {};
  window.setTimeout = function (fn, ms) {
    if (typeof fn !== 'function') return 0;      // no code from text: it would run past the pause
    var args = [].slice.call(arguments, 2), id = timeout(function () {
      if (!paused) return fn.apply(window, args);
      waiting[id] = 1;
      held.push(function () { if (waiting[id]) { delete waiting[id]; fn.apply(window, args); } });
    }, ms);
    return id;
  };
  window.setInterval = function (fn, ms) {
    if (typeof fn !== 'function') return 0;
    var args = [].slice.call(arguments, 2);
    return interval(function () { if (!paused) fn.apply(window, args); }, Math.max(16, Number(ms) || 0));
  };
  window.clearTimeout = window.clearInterval = function (id) { delete waiting[id]; clear(id); };

  var base = document.createElement('style');
  base.textContent = [['Plus Jakarta Sans', 'plus-jakarta-sans', '300 700'], ['Arkuzo Grotesk', 'space-grotesk', '300 700'], ['Arkuzo Chrome', 'chakra-petch', '700'], ['Arkuzo Fraktur', 'unifrakturmaguntia', '400']]
    .map(function (f) { return '@font-face{font-family:"' + f[0] + '";src:url("/-/' + f[1] + '.woff2");font-weight:' + f[2] + ';font-display:swap}'; }).join('') +
    // :where() counts for nothing, so any rule of the widget wins.
    ':where(html){background:transparent;color:var(--text,#f3f7ff);font:14px/1.35 var(--font,"Segoe UI",sans-serif);-webkit-font-smoothing:antialiased}' +
    ':where(html,body){margin:0;height:100%;overflow:hidden}:where(*){box-sizing:border-box}';
  function mount() { if (document.documentElement && !base.isConnected) document.documentElement.prepend(base); }
  mount();
  document.addEventListener('DOMContentLoaded', mount);

  window.arkuzo.onLook = function (fn) {
    if (typeof fn !== 'function') return;
    lookListeners.push(fn);
    if (look.style) fn(look);
  };
  window.arkuzo.onPause(function (value) {
    paused = value;
    if (!paused) held.splice(0).forEach(function (run) { run(); });
  });
  addEventListener('message', function (e) {
    if (e.source !== parent || !e.data || e.data.type !== 'look') return;
    look = e.data.look;
    document.documentElement.style.setProperty('--text', look.text);
    document.documentElement.style.setProperty('--muted', look.muted);
    document.documentElement.style.setProperty('--accent', look.accent);
    document.documentElement.style.setProperty('--font', look.font);
    document.documentElement.dataset.style = look.style;
    document.documentElement.lang = look.language;
    lookListeners.forEach(function (fn) { fn(look); });
  });
  document.addEventListener('DOMContentLoaded', function () { parent.postMessage({ type: 'ownWidgetReady' }, '*'); });
})();
