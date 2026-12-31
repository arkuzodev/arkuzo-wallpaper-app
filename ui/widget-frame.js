/* Runs first in the page of every widget a user added (see docs/widgets.md). The widget talks to window.arkuzo and window.octos like a
   theme does; this file adds what only a widget needs: the look of the other widgets, and standing still while nobody can see it. */
(function () {
  'use strict';
  if (location.hostname !== 'widgets.arkuzo.local') return;
  var paused = false, held = [], look = {}, lookListeners = [], saved, savedListeners = [], saving = 0,
    apps, appListeners = [], calendar, calendarListeners = [], dates = '', datesRead = '';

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
  // The programs the user picked for this widget. It gets a name and a picture, and can only start them right after a press on it.
  window.arkuzo.onApps = function (fn) {
    if (typeof fn !== 'function') return;
    appListeners.push(fn);
    if (apps) fn(apps);
  };
  window.arkuzo.open = function (id) { parent.postMessage({ type: 'ownWidgetOpen', id: String(id) }, '*'); };

  // Files, commands and helpers, with "fullAccess" and the right to it (src/WidgetFullAccess.cs). The page of
  // Arkuzo around this one hands them on past the theme, which must neither see nor make them up.
  var around = location.ancestorOrigins, calls = {}, lastCall = 0,
    direct = around.length === 2 && around[0] === 'https://widget-frame.arkuzo.local' && around[1] !== 'https://ui.arkuzo.local';      // in the window of Arkuzo a widget is only a picture
  function toArkuzo(message) { message.type = 'direct'; parent.postMessage(message, '*'); }
  function ask(message, hear) {
    message.call = ++lastCall;
    var answer = new Promise(function (resolve, reject) {
      if (!direct) return reject(new Error('This works on the desktop only.'));
      calls[message.call] = function (a) {
        if (hear && hear(a, resolve)) return;
        delete calls[message.call];
        if (a.error !== undefined) reject(new Error(a.error)); else if (!hear) resolve(a.value);
      };
      toArkuzo(message);
    });
    answer.call = message.call;
    return answer;
  }
  // With "audio": what themes get, but not through the page of the theme.
  var hearing = [];
  window.arkuzo.onAudio = function (fn) {
    if (typeof fn !== 'function') return;
    if (hearing.push(fn) === 1) ask({ act: 'audio' }).catch(function (e) { if (direct) console.error(e); });
  };
  window.arkuzo.files = {
    read: function (path, options) { return ask({ act: 'read', path: String(path), base64: !!(options && options.base64) }); },
    write: function (path, text, options) { return ask({ act: 'write', path: String(path), text: String(text), base64: !!(options && options.base64), append: !!(options && options.append) }); },
    list: function (path) { return ask({ act: 'list', path: String(path || '.') }); }
  };
  window.arkuzo.start = function (target) { return ask({ act: 'start', target: String(target) }); };
  // Resolves with { code, out, err }. With onOutput(text, isError) the text comes while it runs instead.
  window.arkuzo.run = function (program, args, options) {
    options = options || {};
    var out = '', err = '', run = ask({ act: 'run', program: String(program), args: (args || []).map(String), cwd: String(options.cwd || '') }, function (a, resolve) {
      if (a.error !== undefined) return false;
      if (a.code !== undefined) { resolve({ code: a.code, out: out, err: err }); return false; }
      var text = a.out !== undefined ? a.out : a.err;
      if (options.onOutput) options.onOutput(text, a.out === undefined);
      else if (a.out !== undefined) out += text;
      else err += text;
      return true;
    });
    function tell(message) { if (calls[run.call]) { message.call = run.call; toArkuzo(message); } }
    run.send = function (text) { tell({ act: 'input', text: String(text) }); };
    run.end = function () { tell({ act: 'input', text: '', end: true }); };
    run.stop = function () { tell({ act: 'stop' }); };
    if (options.input !== undefined) { run.send(options.input); run.end(); }
    return run;
  };

  // The calendars the user connected. Reading them is the work of calendar.js, which is only loaded for widgets that ask.
  window.arkuzo.onCalendar = function (fn) {
    if (typeof fn !== 'function') return;
    calendarListeners.push(fn);
    if (calendar) fn(calendar); else loadCalendar();
  };
  function loadCalendar() {
    if (!dates || dates === datesRead || !calendarListeners.length) return;
    var url = datesRead = dates;
    var code = window.arkuzoCalendar ? Promise.resolve() : new Promise(function (done, failed) {
      var s = document.createElement('script');
      s.src = '/-/calendar.js';
      s.onload = done;
      s.onerror = failed;
      document.head.appendChild(s);
    });
    Promise.all([fetch(url).then(function (r) { return r.json(); }), code]).then(function (all) {
      if (url !== dates) return;
      calendar = window.arkuzoCalendar(all[0]);
      calendarListeners.forEach(function (fn) { fn(calendar); });
    }).catch(function () { datesRead = ''; });
  }

  // Typing: the wallpaper never has the keyboard, so Arkuzo lays a text box of its own over the field that was clicked and sends the text back.
  var field = null;
  addEventListener('click', function (e) {
    var el = e.target.closest && e.target.closest('textarea,input');
    if (!e.isTrusted || !el || el.disabled || el.readOnly || (el.tagName === 'INPUT' && !/^(text|search|url|email|tel|number|)$/.test(el.getAttribute('type') || ''))) return;
    var r = el.getBoundingClientRect(), s = getComputedStyle(el), n = parseFloat;
    var left = r.left + n(s.borderLeftWidth) + n(s.paddingLeft), top = r.top + n(s.borderTopWidth) + n(s.paddingTop);
    var width = r.right - n(s.borderRightWidth) - n(s.paddingRight) - left, height = r.bottom - n(s.borderBottomWidth) - n(s.paddingBottom) - top;
    var ink = solid([s.color], el), rgb = parseInt(ink.slice(1), 16), light = (rgb >> 16) * .3 + (rgb >> 8 & 255) * .59 + (rgb & 255) * .11 < 128;
    field = el;
    parent.postMessage({ type: 'ownWidgetEdit', field: { left: left / innerWidth, top: top / innerHeight, width: width / innerWidth, height: height / innerHeight, page: innerWidth,
      x: (e.clientX - left) / width, y: (e.clientY - top) / height, scroll: el.scrollTop, lines: el.tagName === 'TEXTAREA', text: el.value, max: el.maxLength > 0 ? el.maxLength : 32000,
      font: s.fontFamily.split(',')[0].replace(/["']/g, '').trim(), size: n(s.fontSize), weight: n(s.fontWeight), color: ink, back: solid([], el, light) } }, '*');
  }, true);
  // The color something really has: see-through layers one over the other, down to the card, which is dark when the text is light.
  function solid(layers, el, light) {
    for (; el && el.nodeType === 1; el = el.parentNode) layers.push(getComputedStyle(el).backgroundColor);
    var c = document.createElement('canvas').getContext('2d');
    c.canvas.width = c.canvas.height = 1;
    c.fillStyle = light ? '#ececec' : '#1a2127';
    c.fillRect(0, 0, 1, 1);
    layers.reverse().forEach(function (color) { c.fillStyle = color; c.fillRect(0, 0, 1, 1); });
    return '#' + [].slice.call(c.getImageData(0, 0, 1, 1).data, 0, 3).map(function (v) { return (256 + v).toString(16).slice(1); }).join('');
  }
  function typed(text, done) {
    if (!field) return;
    if (field.value !== text) {
      field.value = text;
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (!done) return;
    var el = field;
    field = null;
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.blur();
  }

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
    if (e.data.type === 'direct') {
      var answer = direct && e.data.answer;
      if (answer && answer.audio) hearing.forEach(function (fn) { fn(answer.audio); });
      else if (answer && calls[answer.call]) calls[answer.call](answer);
      return;
    }
    if (e.data.type === 'saved' && saved === undefined) {
      saved = e.data.json;
      savedListeners.forEach(tellSaved);
    }
    if (e.data.type === 'access') {
      if (e.data.apps && JSON.stringify(e.data.apps) !== JSON.stringify(apps)) {
        apps = e.data.apps;
        appListeners.forEach(function (fn) { fn(apps); });
      }
      dates = e.data.dates || '';
      loadCalendar();
    }
    if (e.data.type === 'text') typed(String(e.data.text), e.data.done);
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
