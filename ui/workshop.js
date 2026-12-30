/* The Workshop tab: a film of the chosen theme on top, a list of all themes with tags below, the details in the side panel. */
window.createWorkshop = function (app) {
  'use strict';
  var NEW = 3, NEW_DAYS = 14;      // only the newest ones, and not forever
  function $(id) { return document.getElementById(id); }
  var stage = $('ws-stage'), stageText = $('ws-stage-text'), filters = $('ws-filters'), grid = $('workshop-grid'), none = $('ws-none'), search = $('ws-search'), btnSort = $('ws-sort'), sortMenu = $('ws-sort-menu'), detail = $('ws-detail');
  var own = $('ws-own'), btnOwn = $('btn-ws-own'), btnUpdate = $('btn-ws-update'), status = $('ws-status'), btnRetry = $('btn-ws-retry');
  var items = [], error = '', loaded = false, open = false, chosen = '', picked = [], words = '', sort = 'Newest first', rows = {}, busy = {}, failed = {}, detailKey = '';
  var calm = matchMedia('(prefers-reduced-motion: reduce)');

  function make(tag, cls, text) {
    var el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined) el.textContent = text;
    return el;
  }
  function ownWords(el) { el.translate = false; return el; }
  function put(el, text) { if (el.said !== text) el.textContent = el.said = text; }      // the German text stays when nothing changed
  function find(id) { return items.find(function (x) { return x.id === id; }); }
  function german() { return app.state().language === 'de'; }
  function mb(bytes) { return Math.max(.1, bytes / 1048576).toLocaleString(german() ? 'de-DE' : 'en-GB', { minimumFractionDigits: 1, maximumFractionDigits: 1 }); }
  function day(date, long) { return new Date(date + 'T12:00').toLocaleDateString(german() ? 'de-DE' : 'en-GB', { day: 'numeric', month: long ? 'long' : 'short', year: long ? 'numeric' : undefined }); }

  // ---------- Films ----------
  // At most one plays: that of the row below the mouse, otherwise the big one. None without focus, and none is kept in memory once the tab is left.
  function film(cls) {
    var v = make('video', cls);
    v.muted = v.loop = v.playsInline = true;
    v.disableRemotePlayback = true;
    v.addEventListener('playing', function () { v.classList.add('in'); });
    return v;
  }
  var big = film('stage-pic'), small = film('wp-thumb ws-film'), hovered = '', hoverTimer = 0, seen = true;
  stage.insertBefore(big, stageText);
  new IntersectionObserver(function (e) { seen = e[e.length - 1].isIntersecting; films(); }, { threshold: .15 }).observe(stage);

  function play(v, url) {
    if (v.getAttribute('src') !== url) {
      stop(v);
      v.src = url;
    }
    v.play().catch(function () {});     // offline or not filmed yet: the picture stays
  }
  function stop(v) {
    if (!v.hasAttribute('src')) return;
    v.classList.remove('in');
    v.removeAttribute('src');
    v.load();
  }
  function films() {
    var item = find(chosen), over = find(hovered === chosen ? '' : hovered), on = open && !document.hidden && !calm.matches;
    if (!on) { stop(big); stop(small); return small.remove(); }
    var focus = document.hasFocus();
    if (over && over.film && focus) {
      rows[hovered].wrap.append(small);
      play(small, over.film);
    } else { stop(small); small.remove(); }
    if (item && item.film && focus && seen && !small.isConnected) play(big, item.film);
    else if (item && big.getAttribute('src') === item.film) big.pause();
    else stop(big);
  }
  ['focus', 'blur'].forEach(function (e) { window.addEventListener(e, films); });
  document.addEventListener('visibilitychange', films);
  calm.addEventListener('change', films);
  function hover(id) {
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(function () {
      if (hovered === id) return;
      hovered = id;
      films();
    }, id ? 250 : 0);
  }

  // ---------- Themes ----------
  function row(item) {
    var r = rows[item.id];
    if (r) return r;
    r = rows[item.id] = { el: make('div', 'ws-row'), wrap: make('div', 'wp-thumb-wrap'), pic: make('img', 'wp-thumb'), use: ownWords(make('button', 'wp-use')),
      name: ownWords(make('b', 'wp-name')), version: ownWords(make('span', 'ws-version')), badge: make('span', 'ws-badge'), desc: make('p'), tags: make('div', 'tags'),
      updated: ownWords(make('span')), size: ownWords(make('span')), act: make('button', 'ws-act') };
    r.pic.alt = '';
    r.pic.loading = 'lazy';
    r.pic.decoding = 'async';
    r.pic.onerror = function () { r.pic.style.visibility = 'hidden'; };
    r.pic.onload = function () { r.pic.style.visibility = ''; };
    r.use.type = r.act.type = 'button';
    var head = make('div', 'ws-head'), body = make('div', 'ws-body'), side = make('div', 'ws-side');
    head.append(r.name, r.version, r.badge);
    body.append(head, r.desc, r.tags);
    side.append(r.updated, r.size);
    r.wrap.append(r.pic);
    r.el.append(r.use, r.wrap, body, side, r.act);
    r.el.addEventListener('click', function (e) {
      if (!e.target.closest('.tag, .ws-act')) choose(item.id);
    });
    r.act.addEventListener('click', function () {
      var now = find(item.id);
      if (now.installed && !now.hasUpdate) app.displays.apply(now.id);
      else install([now]);
    });
    r.el.addEventListener('pointerenter', function () { if (item.id !== chosen || !seen) hover(item.id); });
    r.el.addEventListener('pointerleave', function () { hover(''); });
    return r;
  }

  // ---------- Tags ----------
  // What the app can tell from the settings of a theme, and the words from its octos.json. A click filters, several narrow down.
  function tagsOf(item) {
    return app.themeTags(item).concat(item.installed ? [['check', 'Installed']] : []);
  }
  function tagged(item, name) { return tagsOf(item).some(function (t) { return t[1] === name; }); }
  function tagButton(t) {
    var b = make('button', 'tag', t[1]), on = picked.indexOf(t[1]) >= 0;
    b.type = 'button';
    b.dataset.tag = t[1];
    if (t[0]) b.dataset.icon = t[0];
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
    return b;
  }
  function putTags(box, list) {
    var key = JSON.stringify([list, picked.filter(function (p) { return list.some(function (t) { return t[1] === p; }); })]);
    if (box.said === key) return;
    box.said = key;
    box.replaceChildren.apply(box, list.map(tagButton));
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('#view-workshop .tag, #ws-detail .tag');
    if (!b) return;
    var at = picked.indexOf(b.dataset.tag);
    if (b.dataset.tag === 'All') picked = [];
    else if (at < 0) picked.push(b.dataset.tag);
    else picked.splice(at, 1);
    var list = shown();
    if (list.length && !list.some(function (x) { return x.id === chosen; })) chosen = list[0].id;      // the film shows something from the list
    window.keepFocus(render);
  });

  function badge(item) {
    if (busy[item.id]) return 'Downloading';
    if (item.installed) return item.hasUpdate ? 'Update' : app.displays.badge(item.id) || 'Installed';
    return items.indexOf(item) < NEW && item.added && Date.now() - new Date(item.added + 'T00:00') < NEW_DAYS * 864e5 ? 'New' : '';
  }

  function choose(id) {
    chosen = id;
    showOwn(false);
    hover('');
    hovered = '';
    render();
  }
  function showOwn(on) {
    own.hidden = !on;
    detail.hidden = on;
    btnOwn.setAttribute('aria-pressed', String(on));
  }

  // The search also reads the description and the tags, in the language of the window.
  function matches(item, tags) {
    var text = [item.name, item.description, item.author, item.category, translated(item.category), translated(item.description)];
    tagsOf(item).forEach(function (t) { text.push(t[1], translated(t[1])); });
    text = text.join(' ').toLowerCase();
    return tags.every(function (t) { return tagged(item, t); }) && words.toLowerCase().split(/\s+/).every(function (w) { return text.indexOf(w) >= 0; });
  }
  function translated(text) { return german() && (window.arkuzoGerman || { text: {} }).text[text] || ''; }

  var SORTS = {
    'Newest first': null,       // the order of the catalog
    'Last updated': function (a, b) { return (b.updated || '').localeCompare(a.updated || ''); },
    'Name': function (a, b) { return a.name.localeCompare(b.name); },
    'Smallest first': function (a, b) { return a.size - b.size; }
  };
  function shown() {
    var list = items.filter(function (x) { return matches(x, picked); });
    return SORTS[sort] ? list.sort(SORTS[sort]) : list;
  }

  function renderFilters() {
    var sums = {}, icons = {};
    items.forEach(function (x) { tagsOf(x).forEach(function (t) { sums[t[1]] = (sums[t[1]] || 0) + 1; icons[t[1]] = t[0]; }); });
    picked = picked.filter(function (t) { return sums[t]; });
    // A tag that only one theme has, or all but one, narrows nothing down. It still works when it is clicked in the list.
    var names = Object.keys(sums).filter(function (t) { return picked.indexOf(t) >= 0 || t === 'Installed' || sums[t] > 1 && sums[t] < items.length - 1; });
    function rank(t) { return t === 'Installed' ? 0 : sums[t]; }
    names.sort(function (a, b) { return rank(b) - rank(a); });
    var list = [['', 'All']].concat(names.map(function (t) { return [icons[t], t]; }));
    putTags(filters, list);
    list.forEach(function (t, i) {
      var b = filters.children[i], all = !i, on = all ? !picked.length : picked.indexOf(t[1]) >= 0;
      var left = items.filter(function (x) { return matches(x, all ? [] : on ? picked : picked.concat(t[1])); }).length;
      b.dataset.count = left;
      b.disabled = !left && !on;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
  }
  search.addEventListener('input', function () { words = search.value.trim(); render(); });
  $('btn-ws-clear').addEventListener('click', function () {
    picked = [];
    words = search.value = '';
    render();
    search.focus();
  });
  sortMenu.append.apply(sortMenu, Object.keys(SORTS).map(function (name) {
    var b = make('button', 'select-item', name);
    b.type = 'button';
    b.dataset.sort = name;
    b.addEventListener('click', function () { sort = name; sortOpen(false); render(); });
    return b;
  }));
  function sortOpen(on) { sortMenu.hidden = !on; sortMenu.parentNode.classList.toggle('open', on); }
  btnSort.addEventListener('click', function () { sortOpen(sortMenu.hidden); });
  document.addEventListener('click', function (e) { if (!sortMenu.parentNode.contains(e.target)) sortOpen(false); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !sortMenu.hidden) { sortOpen(false); btnSort.focus(); } });

  function render() {
    status.hidden = !error && items.length > 0;
    put(status.firstElementChild, error || (loaded ? 'There are no online themes right now.' : 'Checking online themes from GitHub...'));
    btnRetry.hidden = !loaded;
    stage.hidden = !items.length;
    [filters, search.parentNode, btnSort.parentNode].forEach(function (x) { x.hidden = !items.length; });
    renderFilters();
    if (!find(chosen)) chosen = items.length ? items[0].id : '';

    var waiting = items.filter(function (x) { return x.installed && x.hasUpdate && !busy[x.id]; }).length;
    btnUpdate.hidden = !waiting;
    put(btnUpdate, waiting === 1 ? 'Update 1 theme' : 'Update ' + waiting + ' themes');

    put(btnSort.firstElementChild, sort);
    btnSort.setAttribute('aria-label', 'Sort: ' + sort);
    Array.prototype.forEach.call(sortMenu.children, function (b) { b.classList.toggle('active', b.dataset.sort === sort); });
    var list = shown(), first = !grid.firstChild;
    none.hidden = !!list.length || !items.length;
    var els = list.map(function (item) {
      var r = row(item), text = badge(item), p = busy[item.id];
      if (item.imageUrl && r.pic.getAttribute('src') !== item.imageUrl) r.pic.src = item.imageUrl;
      put(r.name, item.name || item.id);
      put(r.version, item.version || '');
      put(r.badge, text);
      r.badge.hidden = !text;
      r.badge.classList.toggle('update', text === 'Update');
      put(r.desc, item.description || '');
      putTags(r.tags, app.themeTags(item));
      put(r.updated, item.updated ? day(item.updated) : '');
      put(r.size, item.size ? mb(item.size) + ' MB' : '');
      var active = item.installed && app.displays.themeId() === item.id;
      put(r.act, p ? percent(p) : !item.installed ? 'Install' : item.hasUpdate ? 'Update' : active ? 'Active' : 'Apply');
      r.act.setAttribute('aria-label', r.act.said + ': ' + (item.name || item.id));
      r.updated.title = 'Updated';
      if (p || item.installed && !item.hasUpdate) r.act.removeAttribute('data-icon');
      else r.act.dataset.icon = 'download';
      r.act.disabled = !!p || active && !item.hasUpdate;
      r.act.classList.toggle('get', !item.installed || !!item.hasUpdate);
      r.act.style.setProperty('--done', p && p.total ? p.done / p.total : 0);
      r.use.setAttribute('aria-label', item.name || item.id);
      r.use.setAttribute('aria-pressed', String(item.id === chosen));
      r.el.classList.toggle('active', item.id === chosen);
      return r.el;
    });
    if (els.length !== grid.children.length || els.some(function (el, i) { return grid.children[i] !== el; })) {
      grid.replaceChildren.apply(grid, els);
      if (first) els.slice(0, 8).forEach(function (el, i) { app.enter(el, { transform: 'translateY(10px)' }, i); });
    }
    renderChosen();
    films();
  }

  function renderChosen() {
    var item = find(chosen);
    if (!item) { detail.textContent = detailKey = ''; return; }
    if (stageText.dataset.theme !== item.id) {
      stageText.dataset.theme = item.id;
      stageText.querySelector('h1').textContent = item.name || item.id;
      app.enter(stageText, { transform: 'translateY(12px)' });
      app.enter(detail, { transform: 'translateY(8px)' }, 2);
    }
    app.showPicture(stage, item.imageUrl || '', big);

    var active = item.installed && app.displays.themeId() === item.id, apply = app.displays.applyLabel();
    var key = JSON.stringify([item, active, apply, !!busy[item.id], !!failed[item.id], german(), picked]);
    if (key === detailKey) return;
    detailKey = key;
    var focused = detail.contains(document.activeElement);
    var version = make('p', 'ws-lead'), tags = make('div', 'tags');
    version.append(make('span', '', 'Version'), ' ', ownWords(make('b', '', item.version || '1.0.0')));
    if (item.hasUpdate) version.append(' ', make('span', '', 'You have'), ' ', ownWords(make('b', '', item.installedVersion)));
    putTags(tags, app.themeTags(item));
    detail.replaceChildren(ownWords(make('h2', 'ws-name', item.name || item.id)), version, actions(item, active, apply), make('p', 'ws-desc', item.description || ''), tags);
    if ((item.options || []).length) {
      var set = make('div', 'ws-set');
      item.options.forEach(function (o) { set.append(make('span', '', o.label), ' '); });
      detail.append(make('h3', '', 'What you can change'), set);
    }
    var dl = make('dl', 'ws-facts');
    function line(name, value, ours) { dl.append(make('dt', '', name), ours ? make('dd', '', value) : ownWords(make('dd', '', value))); }
    line('Made by', item.author || 'Arkuzo');
    if (item.updated) line('Updated', day(item.updated, true));
    if (item.added) line('Added', day(item.added, true));
    if (item.size) line('Size', mb(item.size) + ' MB');
    if ((item.options || []).length) line('Sound', item.options.some(function (o) { return o.id === 'volume'; }) ? 'Yes, can be turned off' : 'None', true);
    detail.append(dl);
    if (focused) (detail.querySelector('button:not(:disabled)') || detail.querySelector('[tabindex]')).focus({ preventScroll: true });
  }

  function actions(item, active, apply) {
    var box = make('div', 'ws-actions');
    function button(cls, icon, text, click) {
      var b = make('button', cls, text);
      b.type = 'button';
      b.dataset.icon = icon;
      b.addEventListener('click', click);
      box.append(b);
      return b;
    }
    function withSize(word) { return item.size ? word + ', ' + mb(item.size) + ' MB' : word; }
    if (busy[item.id]) {
      box.innerHTML = '<div class="ws-prog-text"><span></span><span></span></div><div class="ws-prog" role="progressbar" tabindex="-1" aria-label="Downloading" aria-valuemin="0" aria-valuemax="100"><i></i></div>';
      showProgress(box, busy[item.id]);
      return box;
    }
    if (failed[item.id]) {
      var note = make('p', 'ws-failed', 'The theme could not be installed. Check your internet connection and try again.');
      note.setAttribute('role', 'alert');
      box.append(note);
    }
    if (!item.installed || item.hasUpdate) button('ws-btn-install', 'download', withSize(item.installed ? 'Update' : 'Install'), function () { install([item]); });
    if (item.installed) {
      button(item.hasUpdate ? 'ws-btn-apply' : 'ws-btn-apply primary-btn', active ? 'check' : 'display', active ? 'Active' : apply, function () { app.displays.apply(item.id); }).disabled = active;
      button('rm-btn', 'trash', 'Uninstall', function () { app.send({ type: 'uninstallWorkshopTheme', id: item.id }); });
    }
    return box;
  }

  function percent(p) { return p.total ? Math.round(p.done / p.total * 100) + ' %' : '...'; }
  function showProgress(box, p) {
    var bar = box.querySelector('.ws-prog'), text = box.querySelectorAll('.ws-prog-text span'), percent = p.total ? Math.round(p.done / p.total * 100) : 0;
    put(text[0], p.total && p.done >= p.total ? 'Installing...' : 'Downloading');
    put(text[1], p.total ? mb(p.done) + ' of ' + mb(p.total) + ' MB' : '');
    bar.classList.toggle('unknown', !p.total);
    bar.firstChild.style.transform = p.total ? 'scaleX(' + percent / 100 + ')' : '';
    if (p.total) bar.setAttribute('aria-valuenow', percent);
    else bar.removeAttribute('aria-valuenow');
  }

  function install(list) {
    list.forEach(function (item) {
      busy[item.id] = { done: 0, total: 0 };
      delete failed[item.id];
      app.send({ type: 'installWorkshopTheme', id: item.id });
    });
    render();
  }
  btnUpdate.addEventListener('click', function () { install(items.filter(function (x) { return x.installed && x.hasUpdate && !busy[x.id]; })); });
  btnOwn.addEventListener('click', function () { showOwn(own.hidden); });
  btnRetry.addEventListener('click', function () { request(true); });

  function request(force) {
    loaded = false;
    error = '';
    render();
    app.send({ type: 'fetchWorkshop', force: force });
  }
  // Only while the tab is open. The host answers when something was published, installed or removed.
  function poll() { if (open && loaded) app.send({ type: 'fetchWorkshop', poll: true }); }
  setInterval(poll, 15000);

  return {
    render: function () { if (loaded) render(); },
    show: function (on) {
      open = on;
      if (!on) return films();
      if (loaded) { poll(); films(); }
      else request(false);
    },
    receive: function (m) {
      if (m.type === 'workshopList') {
        loaded = true;
        var empty = !items.length;
        items = m.items || [];
        if (empty || !items.length) showOwn(!items.length);
        error = m.error || '';
      } else if (m.type === 'workshopProgress') {
        if (!busy[m.id]) return;
        busy[m.id] = m;
        put(rows[m.id].act, percent(m));
        rows[m.id].act.style.setProperty('--done', m.total ? m.done / m.total : 0);
        if (m.id === chosen && detail.querySelector('.ws-prog')) showProgress(detail, m);
        return;
      } else {
        delete busy[m.id];
        var item = find(m.id);
        if (!m.ok) failed[m.id] = true;
        else if (item) { item.installed = true; item.hasUpdate = false; }      // the new list follows a moment later
      }
      window.keepFocus(render);
    }
  };
};
