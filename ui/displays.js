// A dropdown: pick(value) is called with a choice, the function it returns fills it.
window.arkuzoSelect = function (host, label, pick) {
  var wrap = document.createElement('div');
  wrap.className = 'select-wrap';
  wrap.innerHTML = '<button type="button" class="select-btn" aria-haspopup="true" aria-expanded="false"><span></span>' +
    '<svg class="select-chev" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M2.5 4.5L6 8l3.5-3.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>' +
    '<div class="select-menu" hidden></div>';
  var btn = wrap.firstChild, text = btn.querySelector('span'), menu = wrap.lastChild, last = '';
  host.appendChild(wrap);

  function open(on) {
    wrap.classList.toggle('open', on);
    menu.hidden = !on;
    btn.setAttribute('aria-expanded', String(on));
  }
  btn.addEventListener('click', function () { open(menu.hidden); });
  document.addEventListener('click', function (e) { if (!wrap.contains(e.target)) open(false); });
  wrap.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !menu.hidden) { open(false); btn.focus(); }
  });

  return function update(items, value, placeholder) {
    var now = JSON.stringify([items, value]);
    if (now === last) return;
    last = now;
    var chosen = items.find(function (x) { return x[0] === value; });
    text.textContent = chosen ? chosen[1] : placeholder;
    btn.setAttribute('aria-label', label + ': ' + text.textContent);
    menu.innerHTML = '';
    items.forEach(function (x) {
      var it = document.createElement('button');
      it.type = 'button';
      it.className = 'select-item' + (x === chosen ? ' active' : '');
      it.textContent = x[1];
      it.addEventListener('click', function () { open(false); btn.focus(); pick(x[0]); });
      menu.appendChild(it);
    });
  };
};

// The display the library applies to, and theme rotation. Controls are built once and then only updated,
// so a new state from the app never takes the focus away.
window.createDisplays = function (send, showPicture, targetChanged, cityPicker) {
  'use strict';

  var state = {};
  var device = '';      // '' stands for every display without its own theme

  function monitors() { return state.monitors || []; }
  function enabled() { return monitors().filter(function (m) { return m.enabled; }); }
  function own() { return enabled().filter(function (m) { return m.ownTheme; }); }
  function labels(list) { return list.map(function (m) { return m.label; }).join(', '); }
  function themeName(id) {
    var w = (state.wallpapers || []).find(function (x) { return x.id === id; });
    return w ? w.name : '';
  }
  function target() {
    return monitors().length === 1 ? monitors()[0] : enabled().find(function (m) { return m.device === device; });
  }
  function themeId() {
    var t = target();
    return (t && t.theme) || state.selectedId;
  }

  var makeSelect = window.arkuzoSelect;

  function resetButton(m, text) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'ver-btn';
    b.textContent = text;
    b.addEventListener('click', function () { send({ type: 'resetMonitorTheme', device: m.device }); });
    return b;
  }

  // ---------- Apply to ----------
  var targetBox = document.getElementById('apply-target');
  targetBox.innerHTML = '<span class="opt-label">Apply to</span>';
  var updateTarget = makeSelect(targetBox, 'Apply to', function (value) {
    device = value;
    renderTarget();
    targetChanged();
  });
  var targetReset = document.createElement('div');
  targetBox.appendChild(targetReset);

  function renderTarget() {
    targetBox.hidden = monitors().length < 2;
    if (monitors().length < 2 || !target()) device = '';
    var mine = own();
    var all = !mine.length ? 'All displays' : mine.length < enabled().length ? 'All except ' + labels(mine) : 'Default theme';
    updateTarget([['', all]].concat(enabled().map(function (m) {
      return [m.device, m.label + (m.ownTheme ? ' · ' + themeName(m.theme) : '')];
    })), device);
    targetReset.innerHTML = '';
    if (device && target().ownTheme) targetReset.appendChild(resetButton(target(), 'Same as the others'));
    renderDesk();
  }

  // ---------- The displays as they stand on the desk ----------
  // With several, a click on one chooses it as "Apply to" does. The lit ones are those the next theme goes to.
  var desk = document.getElementById('desk'), screens = {};
  function renderDesk() {
    var list = monitors().length ? monitors() : [{ device: '', width: 16, height: 9, x: 0, y: 0, enabled: true, theme: state.selectedId }];
    var left = Math.min.apply(null, list.map(function (m) { return m.x; })), top = Math.min.apply(null, list.map(function (m) { return m.y; }));
    var wide = Math.max.apply(null, list.map(function (m) { return m.x + m.width; })) - left, high = Math.max.apply(null, list.map(function (m) { return m.y + m.height; })) - top;
    var many = list.length > 1;
    desk.style.setProperty('--shape', wide / high);
    desk.classList.toggle('many', many);
    var els = list.map(function (m) {
      var key = many + m.device, s = screens[key];
      if (!s) {
        s = screens[key] = document.createElement(many ? 'button' : 'div');
        s.className = 'screen';
        s.appendChild(document.createElement('span'));
        if (many) {
          s.type = 'button';
          s.addEventListener('click', function () { device = device === m.device ? '' : m.device; renderTarget(); targetChanged(); });
        }
      }
      var lit = m.enabled && (device ? m.device === device : !m.ownTheme), w = m.enabled && (state.wallpapers || []).find(function (x) { return x.id === (m.theme || state.selectedId); });
      s.style.cssText = 'left:' + (m.x - left) / wide * 100 + '%;top:' + (m.y - top) / high * 100 + '%;width:' + m.width / wide * 100 + '%;height:' + m.height / high * 100 + '%;--drop:' + (high - (m.y - top) - m.height) / m.height * 100 + '%';
      s.lastChild.textContent = !m.enabled ? 'Off' : many ? m.label : '';
      s.classList.toggle('lit', !!lit);
      if (many) {
        s.disabled = !m.enabled;
        s.title = m.label + (w ? ' · ' + w.name : '');
        s.setAttribute('aria-pressed', String(!!lit));
      }
      showPicture(s, w && w.imageUrl || '', s.lastChild);
      return s;
    });
    if (els.length !== desk.children.length || els.some(function (e, i) { return desk.children[i] !== e; })) desk.replaceChildren.apply(desk, els);
  }

  // ---------- Rotation ----------
  var card = document.getElementById('rotation-card');
  card.innerHTML =
    '<div class="settings-card-head"><h2 data-icon="shuffle">Theme rotation</h2><p>Change the wallpaper automatically.</p></div><div class="settings-rows">' +
    '<div class="settings-row" data-icon="refresh"><span class="opt-label">Change theme</span><div class="rot-controls" data-at="mode"></div></div>' +
    '<div class="settings-row" data-mode="interval" data-icon="clock"><label class="opt-label" for="rot-every">Every</label><div class="rot-controls" data-at="unit"><input type="number" id="rot-every" class="rot-input" min="1" step="1"></div></div>' +
    '<div class="settings-row" data-mode="interval" data-icon="library"><span class="opt-label">Themes</span><div class="rot-controls" data-at="pool"></div></div>' +
    '<div class="settings-row" data-mode="interval" data-icon="shuffle"><span class="opt-label" id="rot-shuffle-label">Shuffle</span><button type="button" id="rot-shuffle" class="toggle" role="switch" aria-labelledby="rot-shuffle-label"><span class="toggle-knob"></span></button></div>' +
    '<div class="settings-row" data-mode="daynight" data-icon="sun"><span class="opt-label">Day</span><div class="rot-controls" data-at="dayTheme"><input type="time" id="rot-day" class="rot-input" aria-label="Day starts at"></div></div>' +
    '<div class="settings-row" data-mode="daynight" data-icon="moon"><span class="opt-label">Night</span><div class="rot-controls" data-at="nightTheme"><input type="time" id="rot-night" class="rot-input" aria-label="Night starts at"></div></div>' +
    '<div class="settings-row" data-mode="daynight" data-icon="sunrise"><span class="opt-label" id="rot-sun-label">Follow sunrise and sunset</span><button type="button" id="rot-sun" class="toggle" role="switch" aria-labelledby="rot-sun-label"><span class="toggle-knob"></span></button></div>' +
    '<div class="settings-row" data-mode="daynight" data-sun data-icon="location"><span class="opt-label">City</span><div class="rot-city"></div></div>' +
    '<p id="rot-note" class="rot-note" role="status" hidden></p></div>';

  function set(key, value) {
    var v = {};
    v[key] = value;
    send({ type: 'setRotation', value: v });
  }
  function select(at, label, pick) { return makeSelect(card.querySelector('[data-at=' + at + ']'), label, pick); }

  var every = document.getElementById('rot-every');
  var shuffle = document.getElementById('rot-shuffle');
  var note = document.getElementById('rot-note');
  var times = { dayAt: document.getElementById('rot-day'), nightAt: document.getElementById('rot-night') };
  var sun = document.getElementById('rot-sun');
  var city = cityPicker('rotation', 'Also used by the weather widget.');
  card.querySelector('.rot-city').append(city.wrap, city.hint);
  var unit = 60;
  var updateMode = select('mode', 'Change theme', function (v) { set('mode', v); });
  var updateUnit = select('unit', 'Unit', function (v) { unit = v; sendEvery(); });
  var updatePool = select('pool', 'Themes', function (v) { set('favorites', v); });
  var updateDay = select('dayTheme', 'Day theme', function (v) { set('dayTheme', v); });
  var updateNight = select('nightTheme', 'Night theme', function (v) { set('nightTheme', v); });

  function sendEvery() {
    var n = Math.floor(Number(every.value));
    if (n >= 1) set('minutes', Math.min(n * unit, 10080));
    else renderRotation();
  }
  every.addEventListener('change', sendEvery);
  shuffle.addEventListener('click', function () { set('shuffle', !state.rotation.shuffle); });
  sun.addEventListener('click', function () { set('sun', !state.rotation.sun); });
  Object.keys(times).forEach(function (key) {
    times[key].addEventListener('change', function () { if (times[key].value) set(key, times[key].value); });
  });

  function renderRotation() {
    var r = state.rotation;
    card.hidden = !r;
    if (!r) return;
    card.querySelectorAll('[data-mode]').forEach(function (row) { row.hidden = row.dataset.mode !== r.mode || ('sun' in row.dataset && !r.sun); });
    updateMode([['off', 'Never'], ['interval', 'After a set time'], ['daynight', 'Day and night']], r.mode);
    // Keep the unit the user typed in: 60 minutes stay 60 minutes.
    if (Number(every.value) * unit !== r.minutes) {
      unit = r.minutes % 60 ? 1 : 60;
      every.value = r.minutes / unit;
    }
    updateUnit([[1, 'minutes'], [60, 'hours']], unit);
    updatePool([[false, 'All themes'], [true, 'Favorites']], r.favorites);
    shuffle.classList.toggle('on', r.shuffle);
    shuffle.setAttribute('aria-checked', String(r.shuffle));
    var themes = (state.wallpapers || []).map(function (w) { return [w.id, w.name]; });
    updateDay(themes, r.dayTheme, 'Choose a theme');
    updateNight(themes, r.nightTheme, 'Choose a theme');
    Object.keys(times).forEach(function (key) {
      if (document.activeElement !== times[key]) times[key].value = r.sunToday ? r.sunToday[key === 'dayAt' ? 0 : 1] : r[key];
      times[key].disabled = !!r.sunToday;
      times[key].title = r.sunToday ? 'Today, by the sun' : '';
    });
    sun.classList.toggle('on', !!r.sun);
    sun.setAttribute('aria-checked', String(!!r.sun));
    city.update(state.overlay || {});
    var problem = r.mode === 'off' ? '' : r.problem;
    if (r.mode !== 'off' && !problem && own().length) {
      problem = own().length === enabled().length
        ? 'Every display has its own theme, so nothing changes.'
        : labels(own()) + (own().length > 1 ? ' keep their own themes.' : ' keeps its own theme.');
    }
    note.textContent = problem;
    note.hidden = !problem;
  }

  return {
    update: function (next) {
      state = next;
      renderTarget();
      renderRotation();
    },

    /** The theme the inspector and the highlighted card stand for. */
    themeId: themeId,

    options: function () {
      return (themeId() === state.selectedId ? state.options : (state.ownOptions || {})[themeId()]) || {};
    },

    apply: function (id) {
      var t = target();
      if (id === themeId() && !(device && !t.ownTheme)) return;
      var msg = { type: 'selectWallpaper', id: id };
      if (device) msg.device = device;
      send(msg);
    },

    applyLabel: function () { return device ? 'Apply to ' + target().label : 'Set as wallpaper'; },

    /** Where a theme is in use, or '' if it is not. */
    badge: function (id) {
      if (monitors().length < 2 || !own().length) return id === themeId() ? 'Active' : '';
      return labels(enabled().filter(function (m) { return m.theme === id; })) || (id === state.selectedId ? 'Default' : '');
    },

    describe: function (m, text, row) {
      if (m.enabled && themeName(m.theme)) text.textContent += ' · ' + themeName(m.theme);
      if (m.ownTheme) row.appendChild(resetButton(m, 'Same as the others'));
    }
  };
};
