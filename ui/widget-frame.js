/* Runs first in the page of every widget a user added (see docs/widgets.md). The widget talks to window.arkuzo and window.octos like a
   theme does; this file adds what only a widget needs: the look of the other widgets, and standing still while nobody can see it. */
(function () {
  'use strict';
  if (location.hostname !== 'widgets.arkuzo.local' || location.pathname.startsWith('/-/')) return;
  var paused = false, held = [], look = {}, lookListeners = [], saved, savedListeners = [], saving = 0;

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
    ':where(html,body){margin:0;height:100%;overflow:hidden}:where(html){user-select:none}:where(*){box-sizing:border-box}';
  function mount() { if (document.documentElement && !base.isConnected) document.documentElement.prepend(base); }
  mount();
  document.addEventListener('DOMContentLoaded', mount);

  window.arkuzo.onLook = function (fn) {
    if (typeof fn !== 'function') return;
    lookListeners.push(fn);
    if (look.style) fn(look);
  };
  // What the widget keeps for the next start. Many calls in a row, as in a drag, become one.
  window.arkuzo.save = function (value) {
    var json = JSON.stringify(value);
    if (json === undefined) throw new TypeError('arkuzo.save needs something that can be written as JSON.');
    if (json.length > 64000) throw new RangeError('arkuzo.save takes up to 64000 characters.');
    saved = json;
    if (!saving) saving = timeout(function () { saving = 0; parent.postMessage({ type: 'ownWidgetSave', json: saved }, '*'); }, 200);
  };
  window.arkuzo.onSaved = function (fn) {
    if (typeof fn !== 'function') return;
    savedListeners.push(fn);
    if (saved !== undefined) tellSaved(fn);
  };
  function tellSaved(fn) {
    var value = null;
    try { if (saved) value = JSON.parse(saved); } catch (e) {}
    fn(value);
  }
  // The mouse cannot be sent out of the frame. When it leaves, this lies over the page, so that nothing stays hovered.
  var shield = document.createElement('div'), lastX, lastY, leaving = false;
  shield.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647';
  addEventListener('pointermove', function (e) {
    // Arkuzo repeats the last place once, so that the browser sees the shield. Anything after that is the mouse coming back.
    if (!leaving || e.clientX !== lastX || e.clientY !== lastY) shield.remove();
    leaving = false;
    lastX = e.clientX;
    lastY = e.clientY;
  }, true);
  // Windows would take the mouse for its own drag and drop, which has nowhere to go here.
  addEventListener('dragstart', function (e) { e.preventDefault(); }, true);
  window.arkuzo.onPause(function (value) {
    paused = value;
    if (!paused) held.splice(0).forEach(function (run) { run(); });
  });
  addEventListener('message', function (e) {
    if (e.source !== parent || !e.data) return;
    if (e.data.type === 'saved' && saved === undefined) {
      saved = e.data.json;
      savedListeners.forEach(tellSaved);
    }
    if (e.data.type === 'pointerLeft') {
      leaving = true;
      document.documentElement.appendChild(shield);
    }
    if (e.data.type !== 'look') return;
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
