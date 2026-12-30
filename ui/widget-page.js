/* The Widgets page: which widgets there are, which ones are on and where they sit on the desktop. */
window.createWidgetPage = function (app) {
  'use strict';
  var ICON = {
    clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.2 2"/>',
    pc: '<rect x="3.5" y="4.5" width="17" height="11.5" rx="2"/><path d="M9 20h6M12 16v4M7 11.5l2.5-3 2.5 3.5 2-2.5h3"/>',
    gpu: '<rect x="3" y="7" width="18" height="10" rx="2"/><circle cx="9" cy="12" r="2.6"/><path d="M15 10.5h3M15 13.5h3M6 17v2.5M10 17v2.5"/>',
    weather: '<path d="M7.5 18.5h9.2a3.8 3.8 0 0 0 .5-7.6 5.6 5.6 0 0 0-10.8 1.2 3.3 3.3 0 0 0 1.1 6.4z"/><path d="M5 8.5a4 4 0 0 1 4.5-3.8"/>',
    agents: '<rect x="4.5" y="8" width="15" height="11" rx="3"/><path d="M12 8V4.5M9 13v1.5M15 13v1.5"/><circle cx="12" cy="4" r="1"/>',
    music: '<path d="M9 17.5V6.5l10-2v11"/><circle cx="6.7" cy="17.5" r="2.3"/><circle cx="16.7" cy="15.5" r="2.3"/>',
    profiles: '<path d="M4.5 9h13M14 5.5L17.5 9 14 12.5M19.5 15.5h-13M10 12l-3.5 3.5L10 19"/>'
  };
  var WIDGETS = [
    ['clock', 'Clock', 'Time and date'],
    ['pc', 'PC statistics', 'Processor, memory, network and drives'],
    ['gpu', 'Graphics card', 'Load, memory, temperature and fan'],
    ['weather', 'Weather', 'The weather in your city right now'],
    ['agents', 'AI agents', 'Coding assistants that are running'],
    ['music', 'Music player', 'Current song, controls and lyrics'],
    ['profiles', 'Profile switcher', 'Change the widget profile with a click']
  ];
  var view = document.getElementById('view-widgets');
  var stage = document.getElementById('wg-stage'), cards = document.getElementById('wg-cards'), ownCards = document.getElementById('wg-own-cards');
  var count = document.getElementById('wg-count'), ownCount = document.getElementById('wg-own-count'), screens = document.getElementById('wg-screens');
  var place = document.getElementById('wg-display');
  var frame = null, loading = 0, frameReady = false, bounds = {}, boxes = {}, tiles = {};
  var selected = 'clock', device = '';
  var live = {}, pictures = {}, asking = 0, late = 0, turns = 0;      // what the desktop shows, per display

  function showKey(key) { return 'show' + key[0].toUpperCase() + key.slice(1); }
  function isOn(key) { return !!app.overlay()[showKey(key)]; }
  function monitors() { return app.monitors().filter(function (m) { return m.enabled; }); }
  function primary() {
    var all = monitors();
    return all.find(function (m) { return m.isPrimary; }) || all[0];
  }
  function monitorOf(key) {
    var want = app.overlay()[key + 'Monitor'];
    return monitors().find(function (m) { return m.device === want; }) || primary();
  }

  function select(key) {
    selected = key;
    var on = monitorOf(key);
    if (on) device = on.device;
    render();
    app.onSelect();
  }

  function toggle(key, on) {
    app.set(showKey(key), on);
    select(key);
  }

  // ---------- cards ----------
  var OWN = '<path d="M9.5 4.5h-4a1 1 0 0 0-1 1v4.2a2.3 2.3 0 1 1 0 4.6v4.2a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-13a1 1 0 0 0-1-1h-4.2a2.4 2.4 0 1 1-4.8 0z"/>';

  function build(w) {
    var key = w[0];
    var card = document.createElement('div');
    card.className = 'wg-card';
    card.innerHTML = '<button type="button" class="wg-pick"><svg viewBox="0 0 24 24" aria-hidden="true">' + (ICON[key] || OWN) + '</svg>' +
      '<span><b></b><small></small></span></button><button type="button" class="toggle" role="switch"><span class="toggle-knob"></span></button>';
    card.querySelector('b').textContent = w[1];
    card.querySelector('small').textContent = w[2];
    if (w[3]) {
      card.querySelector('.wg-pick span').translate = false;
      card.querySelector('b').insertAdjacentHTML('afterend', '<em class="tag on">Custom</em>');
    }
    var tog = card.querySelector('.toggle');
    tog.setAttribute('aria-label', w[1]);
    card.querySelector('.wg-pick').addEventListener('click', function () { select(key); });
    tog.addEventListener('click', function () { toggle(key, !isOn(key)); });
    (w[3] ? ownCards : cards).appendChild(card);
    tiles[key] = card;

    var box = document.createElement('button');
    box.type = 'button';
    box.className = 'wg-box';
    box.hidden = true;
    box.title = w[1];
    box.setAttribute('aria-label', w[1]);
    box.addEventListener('pointerdown', function (e) { drag(key, e); });
    box.addEventListener('keydown', function (e) {
      var d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!d) return;
      e.preventDefault();
      var b = bounds[key];
      if (!e.shiftKey) move(key, b.x + d[0] * 16, b.y + d[1] * 16, true);
      else if (b.unit) reshape(key, b.x, b.y, b.w + d[0] * 16, b.h + d[1] * 16, true);
    });
    box.addEventListener('pointermove', function (e) { if (!e.buttons) box.style.cursor = CURSOR[edgeAt(key, e)] || ''; });
    box.addEventListener('dblclick', function (e) { if (edgeAt(key, e)) unshape(key); });
    box.addEventListener('focus', function () { if (selected !== key) select(key); });
    stage.appendChild(box);
    boxes[key] = box;
  }
  WIDGETS.forEach(build);

  // The widgets the user added come and go while the page is open.
  function syncOwn() {
    var own = app.own().map(function (w) { return [w.key, w.name, w.description || (w.author ? 'By ' + w.author : 'Added by you'), true]; });
    if (JSON.stringify(own) === JSON.stringify(WIDGETS.filter(function (w) { return w[3]; }))) return;
    for (var i = WIDGETS.length - 1; i >= 0; i--) {
      if (!WIDGETS[i][3]) continue;
      var key = WIDGETS[i][0];
      [tiles[key], boxes[key]].forEach(function (el) { el.remove(); });
      delete tiles[key];
      delete boxes[key];
      WIDGETS.splice(i, 1);
    }
    own.forEach(function (w) { WIDGETS.push(w); build(w); });
    if (!tiles[selected]) selected = 'clock';
  }

  // ---------- the desktop preview ----------
  // As large as the page on the desktop. With Windows scaling that is less than the display has pixels.
  function size() {
    var m = monitors().find(function (x) { return x.device === device; }) || primary(), now = live[device];
    if (now && now.w > 0 && now.h > 0) return now;
    return m && m.width ? { w: m.width, h: m.height } : { w: 1920, h: 1080 };
  }

  function pictureKey() { return device + '|' + app.theme(device); }

  // Asks the desktop what it shows. The still of the wallpaper follows its weather and daylight more slowly,
  // and only the first one may wake a covered wallpaper.
  function ask() {
    clearTimeout(asking);
    var first = !(pictureKey() in pictures);
    if (first) turns = 0;
    var song = live[device] && live[device].music;
    if (!document.hidden && device) app.ask(device, turns++ % 5 === 0, first, song && song.cover && song.coverVersion || -1);
    asking = setTimeout(ask, 2000);
  }

  function receive(m) {
    if (!asking) return;
    if (m.type === 'widgetPicture') {
      var key = m.device + '|' + m.theme;
      pictures[key] = /^data:image\/jpeg;base64,[A-Za-z0-9+\/=]+$/.test(m.picture) ? m.picture : pictures[key] || '';
      paint();
      return;
    }
    var was = live[m.device] || {}, song = m.music;
    if (song && !song.cover && was.music && was.music.coverVersion === song.coverVersion) song.cover = was.music.cover;
    live[m.device] = m;
    if (m.device !== device) return;
    if (was.w !== m.w || was.h !== m.h) shape();
    reveal();
    if (frameReady) frame.contentWindow.postMessage(m, '*');
  }

  // Examples would flash up and jump, so the widgets wait a moment for the desktop.
  function reveal() {
    if (frame && bounds.clock && (live[device] || !late)) frame.classList.add('ready');
  }

  function paint() {
    var picture = pictures[pictureKey()] || app.picture(device);
    stage.style.backgroundImage = picture ? 'url("' + picture.replace(/"/g, '%22') + '")' : '';
  }

  function shape() {
    var s = size();
    stage.style.aspectRatio = s.w + ' / ' + s.h;
    stage.parentNode.style.setProperty('--shape', s.w / s.h);
    if (!frame) return;
    frame.style.width = s.w + 'px';
    frame.style.height = s.h + 'px';
    fit();
  }

  function move(key, x, y, done) {
    var b = bounds[key], s = size();
    app.set(key + 'X', Math.max(0, Math.min(1 - b.w / s.w, x / s.w)), !done);
    app.set(key + 'Y', Math.max(0, Math.min(1 - b.h / s.h, y / s.h)), !done);
    post();
  }

  // ---------- snapping, along the same lines as Arrange ----------
  var guides = ['x', 'y'].map(function (axis) {
    var line = document.createElement('i');
    line.className = 'wg-guide ' + axis;
    line.hidden = true;
    stage.appendChild(line);
    return line;
  });

  // The closest line wins: the rim and the middle of the screen, and the edges of the other widgets.
  // edge: only this side of the widget moves.
  function snap(key, axis, at, reach, edge) {
    var side = axis ? 'h' : 'w', from = axis ? 'y' : 'x', s = size(), full = s[side], long = edge ? 0 : bounds[key][side], best = null;
    var rim = Math.min(24, Math.floor(Math.min(s.w, s.h) * .045));      // as in overlay.js
    function line(pos, part) {
      var to = pos - long * part, off = Math.abs(to - at);
      if (to >= 0 && to <= full - long && off <= reach && (!best || off < best.off)) best = { off: off, to: to, line: pos };
    }
    line(rim, 0);
    line(full - rim, 1);
    line(full / 2, .5);
    WIDGETS.forEach(function (w) {
      var b = bounds[w[0]];
      if (w[0] === key || !b || !b.visible) return;
      [b[from], b[from] + b[side]].forEach(function (pos) { line(pos, 0); line(pos, 1); });
    });
    guides[axis].hidden = !best;
    if (best) guides[axis].style[axis ? 'top' : 'left'] = best.line / full * 100 + '%';
    return best ? best.to : at;
  }

  // ---------- width and height ----------
  var CURSOR = { e: 'ew-resize', w: 'ew-resize', n: 'ns-resize', s: 'ns-resize', se: 'nwse-resize' };

  // Which side of a widget the pointer is on. The corner changes its size, the sides change its shape.
  function edgeAt(key, e) {
    var r = boxes[key].getBoundingClientRect(), x = r.right - e.clientX, y = r.bottom - e.clientY;
    if (!bounds[key] || !bounds[key].unit) return '';
    if (x < 9 && y < 9) return 'se';
    return x < 4 ? 'e' : y < 4 ? 's' : e.clientX - r.left < 4 ? 'w' : e.clientY - r.top < 4 ? 'n' : '';
  }

  function reshape(key, x, y, w, h, done) {
    var s = size(), unit = bounds[key].unit;
    w = Math.max(60, unit * .45, Math.min(s.w, w));
    h = Math.max(28, unit * .1, Math.min(s.h, h));
    app.set(key + 'W', Math.round(w / unit * 1000) / 1000, !done);
    app.set(key + 'H', Math.round(h / unit * 1000) / 1000, !done);
    app.set(key + 'X', Math.max(0, x / s.w), !done);
    app.set(key + 'Y', Math.max(0, y / s.h), !done);
    post();
    if (done) app.onSelect();
  }

  function unshape(key) {
    app.set(key + 'W', 0);
    app.set(key + 'H', 0);
    post();
    app.onSelect();
  }

  function pull(key, side, e) {
    var b = Object.assign({}, bounds[key]), box = boxes[key], k = size().w / stage.clientWidth, sx = e.clientX, sy = e.clientY, moved = false;
    var scale = Number(app.overlay()[key + 'Scale']) || 1;
    box.setPointerCapture(e.pointerId);
    function to(ev, done) {
      var dx = (ev.clientX - sx) * k, dy = (ev.clientY - sy) * k, x = b.x, y = b.y, right = b.x + b.w, bottom = b.y + b.h;
      if (side === 'se') {
        app.set(key + 'Scale', Math.round(Math.max(.55, Math.min(1.8, scale * (1 + (dx * b.w + dy * b.h) / (b.w * b.w + b.h * b.h)))) * 100) / 100, !done);
        post();
        if (done) app.onSelect();
        return;
      }
      if (side === 'e') right = snap(key, 0, right + dx, 7 * k, true);
      if (side === 'w') x = Math.min(right - 60, snap(key, 0, x + dx, 7 * k, true));
      if (side === 's') bottom = snap(key, 1, bottom + dy, 7 * k, true);
      if (side === 'n') y = Math.min(bottom - 28, snap(key, 1, y + dy, 7 * k, true));
      reshape(key, x, y, right - x, bottom - y, done);
    }
    follow(box, function (ev) {
      if (!moved && Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) < 3) return;
      moved = true;
      to(ev, false);
    }, function (ev) { if (moved) to(ev, true); });
  }

  // Until the button is let go
  function follow(box, on, end) {
    function off(ev) {
      box.removeEventListener('pointermove', on);
      box.removeEventListener('pointerup', off);
      box.removeEventListener('pointercancel', off);
      end(ev);
      guides.forEach(function (line) { line.hidden = true; });
    }
    box.addEventListener('pointermove', on);
    box.addEventListener('pointerup', off);
    box.addEventListener('pointercancel', off);
  }

  function drag(key, e) {
    if (e.button) return;
    var side = edgeAt(key, e);
    if (side) return pull(key, side, e);
    var b = bounds[key], box = boxes[key], k = size().w / stage.clientWidth;
    var dx = b.x - e.clientX * k, dy = b.y - e.clientY * k, sx = e.clientX, sy = e.clientY, moved = false;
    box.setPointerCapture(e.pointerId);
    function to(ev, done) {
      move(key, snap(key, 0, ev.clientX * k + dx, 7 * k), snap(key, 1, ev.clientY * k + dy, 7 * k), done);
    }
    follow(box, function (ev) {
      if (!moved && Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) < 4) return;
      moved = true;
      to(ev, false);
    }, function (ev) { if (moved) to(ev, true); });
  }

  function post() {
    if (!frameReady) return;
    var cfg = Object.assign({}, app.overlay(), { language: app.language(), picture: app.picture(device), profiles: app.profiles() });
    WIDGETS.forEach(function (w) {
      var m = monitorOf(w[0]);
      if (m && m.device !== device) cfg[showKey(w[0])] = false;
    });
    cfg.own = app.own().filter(function (w) { return cfg[showKey(w.key)]; }).map(function (w) {
      var values = {};
      for (var id in w.values) values[id] = w.key + '.' + id in cfg ? cfg[w.key + '.' + id] : w.values[id];
      return Object.assign({}, w, { values: values });
    });
    frame.contentWindow.postMessage({ type: 'config', data: cfg }, '*');
  }

  function placeBoxes() {
    var s = size();
    WIDGETS.forEach(function (w) {
      var b = bounds[w[0]], box = boxes[w[0]];
      box.hidden = !b || !b.visible;
      if (box.hidden) return;
      box.style.left = b.x / s.w * 100 + '%';
      box.style.top = b.y / s.h * 100 + '%';
      box.style.width = b.w / s.w * 100 + '%';
      box.style.height = b.h / s.h * 100 + '%';
      box.style.zIndex = Math.max(1, 5000 - Math.round(Math.sqrt(b.w * b.h)));      // a small widget can be reached behind a large one
    });
  }

  function fit() {
    if (frame && stage.clientWidth) frame.style.transform = 'scale(' + stage.clientWidth / size().w + ')';
  }
  new ResizeObserver(fit).observe(stage);

  addEventListener('message', function (e) {
    if (!frame || e.source !== frame.contentWindow || !e.data) return;
    if (e.data.type === 'widgetPreviewReady') {
      frameReady = true;
      if (live[device]) frame.contentWindow.postMessage(live[device], '*');
      post();
    } else if (e.data.type === 'widgetBounds') {
      bounds = e.data.bounds;
      reveal();
      placeBoxes();
    }
  });

  function render() {
    syncOwn();
    var all = monitors(), many = all.length > 1;
    if (!all.some(function (m) { return m.device === device; })) device = primary() ? primary().device : '';
    [[count, false], [ownCount, true]].forEach(function (c) {
      var list = WIDGETS.filter(function (w) { return !!w[3] === c[1]; });
      c[0].textContent = list.length ? list.filter(function (w) { return isOn(w[0]); }).length + ' of ' + list.length + ' on' : '';
    });

    WIDGETS.forEach(function (w) {
      var key = w[0], on = isOn(key), card = tiles[key], tog = card.querySelector('.toggle');
      card.classList.toggle('on', on);
      card.classList.toggle('selected', key === selected);
      card.querySelector('.wg-pick').setAttribute('aria-pressed', String(key === selected));
      tog.classList.toggle('on', on);
      tog.setAttribute('aria-checked', String(on));
      card.querySelector('small').textContent = many && on ? monitorOf(key).label : w[2];
      boxes[key].classList.toggle('selected', key === selected);
    });

    screens.hidden = !many;
    screens.innerHTML = '';
    if (many) all.forEach(function (m) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'seg-btn' + (m.device === device ? ' active' : '');
      b.setAttribute('aria-pressed', String(m.device === device));
      b.textContent = m.label;
      b.addEventListener('click', function () { device = m.device; render(); });
      screens.appendChild(b);
    });

    var here = all.find(function (m) { return m.device === device; });
    place.textContent = here ? here.label + ' · ' + here.width + '×' + here.height : '';
    place.hidden = !here;
    paint();
    shape();
    if (asking && !(pictureKey() in pictures && live[device])) ask();
    if (!frame) return;
    post();
    placeBoxes();
  }

  return {
    update: render,
    select: function (key) { if (tiles[key]) select(key); },
    receive: receive,
    card: function (key) { return tiles[key]; },
    selected: function () { return WIDGETS.find(function (w) { return w[0] === selected; }); },
    monitorOf: monitorOf,
    monitors: monitors,
    unshape: unshape,
    // The preview only exists while it can be seen. It loads after the page has slid in, so the slide stays smooth.
    setVisible: function (visible, wait) {
      view.hidden = !visible;
      clearTimeout(loading);
      if (visible && !asking) {
        pictures = {};
        late = setTimeout(function () { late = 0; reveal(); }, 1500);
        ask();
      } else if (!visible) {
        clearTimeout(asking);
        clearTimeout(late);
        asking = late = 0;
        live = {};
      }
      if (visible && !frame) loading = setTimeout(function () {
        frame = document.createElement('iframe');
        frame.src = 'widget-preview.html';
        frame.tabIndex = -1;
        frame.setAttribute('aria-hidden', 'true');
        stage.insertBefore(frame, stage.firstChild);
        render();
      }, wait);
      else if (!visible && frame) {
        frame.remove();
        frame = null;
        frameReady = false;
        bounds = {};
        placeBoxes();
      }
    }
  };
};
