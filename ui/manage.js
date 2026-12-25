/* A question before something is deleted. */
window.askFirst = function (title, name, lines, action, yes) {
  'use strict';
  var box = document.createElement('dialog');
  box.className = 'ask';
  box.innerHTML = '<h3></h3><b translate="no"></b><div class="ask-text"></div><div class="modal-actions"><button type="button" class="ghost-btn">Cancel</button><button type="button" class="danger-btn"></button></div>';
  box.querySelector('h3').textContent = title;
  var who = box.querySelector('b');
  who.translate = false;
  who.textContent = name || '';
  who.hidden = !name;
  lines.forEach(function (text) {
    var p = document.createElement('p');
    p.textContent = text;
    box.querySelector('.ask-text').appendChild(p);
  });
  var go = box.querySelector('.danger-btn');
  go.textContent = action;
  go.addEventListener('click', function () { box.close(); yes(); });
  box.querySelector('.ghost-btn').addEventListener('click', function () { box.close(); });
  box.addEventListener('close', function () { setTimeout(function () { box.remove(); }, 200); });     // after it has faded
  document.body.appendChild(box);
  box.showModal();
};

/* Choosing and deleting themes in the library. */
window.createThemeManager = function (app) {
  'use strict';
  var TRASH = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4.2h11M6.2 4V2.6h3.6V4M4 4.4l.6 9h6.8l.6-9M6.7 6.8v4.2M9.3 6.8v4.2"/></svg>';
  var open = document.getElementById('btn-manage'), bar = document.getElementById('lib-manage');
  var all = document.getElementById('mg-all'), del = document.getElementById('mg-delete'), restore = document.getElementById('mg-restore'), count = document.getElementById('mg-count');
  var on = false, picked = {}, shown = [];

  function themes() { return app.state().wallpapers || []; }
  function chosen() { return themes().filter(function (w) { return picked[w.id]; }); }

  function remove(list) {
    if (!list.length) return;
    var every = list.length === themes().length;
    function some(test) { return list.some(test); }
    var lines = [];
    if (some(function (w) { return w.isBuiltIn; })) lines.push('Built-in themes can be restored at any time.');
    if (some(function (w) { return w.isWorkshop; })) lines.push('Workshop themes can be installed again.');
    if (some(function (w) { return w.ownCopy; })) lines.push('Arkuzo deletes its copies of your videos, pictures and imported themes for good. Your original files stay.');
    if (some(function (w) { return !w.isBuiltIn && !w.isWorkshop && !w.ownCopy; })) lines.push('Folders you added only leave the library. Their files stay.');
    if (every) lines.push('Without a theme you see the normal Windows background, and widgets are hidden.');
    window.askFirst(list.length === 1 ? 'Delete this theme?' : every ? 'Delete all themes?' : 'Delete ' + list.length + ' themes?', list.length === 1 ? list[0].name : '', lines, 'Delete', function () {
      app.send({ type: 'deleteThemes', ids: list.map(function (w) { return w.id; }) });
      picked = {};
      setOn(false);
    });
  }

  function setOn(value) {
    on = value;
    picked = {};
    app.render();
  }

  open.addEventListener('click', function () { setOn(!on); });
  all.addEventListener('click', function () {
    var every = shown.every(function (w) { return picked[w.id]; });
    shown.forEach(function (w) { picked[w.id] = !every; });
    app.render();
  });
  del.addEventListener('click', function () { remove(chosen()); });
  restore.addEventListener('click', function () { app.send({ type: 'restoreThemes' }); });

  return {
    remove: remove,
    /* Before the cards are drawn. */
    update: function (list) {
      shown = list;
      // Only what is on the screen can be deleted.
      Object.keys(picked).forEach(function (id) { if (!list.some(function (w) { return w.id === id; })) delete picked[id]; });
      var hidden = app.state().hiddenThemes || 0, n = chosen().length;
      if (!themes().length && !hidden) on = false;
      open.textContent = on ? 'Done' : 'Manage';
      open.setAttribute('aria-pressed', String(on));
      bar.hidden = !on;
      all.textContent = shown.length && shown.every(function (w) { return picked[w.id]; }) ? 'Select none' : 'Select all';
      all.disabled = !shown.length;
      del.disabled = !n;
      count.textContent = n + ' selected';
      restore.hidden = !hidden;
    },
    /* Returns true while a click on a card chooses it instead of showing the theme. */
    card: function (card, wrap, w) {
      if (!on) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'fav-btn del-btn';
        b.title = 'Delete theme';
        b.setAttribute('aria-label', 'Delete theme');
        b.innerHTML = TRASH;
        b.addEventListener('click', function (ev) { ev.stopPropagation(); remove([w]); });
        wrap.appendChild(b);
        return false;
      }
      var toggle = function () { picked[w.id] = !picked[w.id]; app.render(w.id); };
      card.classList.add('picking');
      card.classList.toggle('picked', !!picked[w.id]);
      card.dataset.theme = w.id;
      card.tabIndex = 0;
      card.setAttribute('role', 'checkbox');
      card.setAttribute('aria-label', w.name);
      card.translate = false;
      card.setAttribute('aria-checked', String(!!picked[w.id]));
      card.addEventListener('click', toggle);
      card.addEventListener('keydown', function (ev) { if (ev.key === ' ' || ev.key === 'Enter') { ev.preventDefault(); toggle(); } });
      return true;
    },
    empty: function (grid) {
      if (themes().length) return;
      var box = document.createElement('div');
      box.className = 'lib-empty';
      box.innerHTML = '<b>No themes</b><p>You see the normal Windows background, and widgets are hidden. Add a theme to bring them back.</p><button type="button" class="primary-btn">Restore built-in themes</button>';
      var b = box.querySelector('button');
      b.hidden = !app.state().hiddenThemes;
      b.addEventListener('click', function () { app.send({ type: 'restoreThemes' }); });
      grid.appendChild(box);
    }
  };
};

/* Saved arrangements of widgets and app windows, at the top of the Widgets page. */
window.createWidgetProfiles = function (app) {
  'use strict';
  var row = document.getElementById('wg-profiles');
  var ICON = {
    update: '<path d="M13 8a5 5 0 1 1-1.6-3.7M13.2 1.8v3h-3"/>',
    rename: '<path d="M3 13l.6-2.8 7-7a1.2 1.2 0 0 1 1.7 0l.5.5a1.2 1.2 0 0 1 0 1.7l-7 7L3 13z"/>',
    share: '<path d="M8 10V2.5M5.2 5L8 2.3 10.8 5M3 9.5V13h10V9.5"/>',
    remove: '<path d="M4 4l8 8M12 4l-8 8"/>'
  };
  var editing = null;       // the profile being renamed, or '' for a new one

  function profiles() { return app.state().widgetProfiles || []; }
  function find(name) { return profiles().find(function (p) { return p.name.toLowerCase() === name.toLowerCase(); }); }

  function icon(kind, title, click) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'select-item';
    b.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true">' + ICON[kind] + '</svg>';
    b.appendChild(document.createTextNode(title));
    b.addEventListener('click', click);
    return b;
  }

  function field(old) {
    var form = document.createElement('form');
    form.className = 'wg-prof editing';
    form.innerHTML = '<input type="text" maxlength="40" placeholder="Profile name" aria-label="Profile name"><button class="ws-refresh-btn">Save</button>';
    var input = form.querySelector('input');
    input.value = old;
    function close() { editing = null; render(); }
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var name = input.value.trim(), known = find(name);
      if (!name) { input.focus(); return; }
      if (old) {
        if (known && known.name !== old) { input.setCustomValidity('There is already a profile with this name.'); input.reportValidity(); return; }
        app.send({ type: 'renameWidgetProfile', name: old, to: name });
      } else if (known) {
        replace(known.name);
      } else {
        app.send({ type: 'saveWidgetProfile', name: name });
      }
      close();
    });
    input.addEventListener('input', function () { input.setCustomValidity(''); });
    input.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') close(); });
    return form;
  }

  function replace(name) {
    window.askFirst('Replace this profile?', name, ['It then holds the widgets and app windows as they are now.'], 'Replace', function () { app.send({ type: 'saveWidgetProfile', name: name }); });
  }

  function chip(p) {
    var box = document.createElement('div'), use = document.createElement('button'), text = document.createElement('small'), name = document.createElement('b');
    box.className = 'wg-prof select-wrap' + (p.current ? ' current' : '');
    use.type = 'button';
    use.className = 'wg-prof-use';
    use.setAttribute('aria-pressed', String(!!p.current));
    name.translate = false;
    name.textContent = p.name;
    var parts = [p.widgets.length + (p.widgets.length === 1 ? ' widget' : ' widgets')];
    if (p.apps.length) { parts.push(p.apps.length + (p.apps.length === 1 ? ' app window' : ' app windows')); use.title = p.apps.join(', '); }
    parts.forEach(function (t) { var s = document.createElement('span'); s.textContent = t; text.appendChild(s); });
    use.appendChild(name);
    use.addEventListener('click', function () { app.send({ type: 'useWidgetProfile', name: p.name }); });
    box.appendChild(use);
    var more = document.createElement('button'), menu = document.createElement('div');
    more.type = 'button';
    more.className = 'wg-prof-more';
    more.title = 'Change this profile';
    more.setAttribute('aria-label', 'Change this profile');
    more.setAttribute('aria-haspopup', 'true');
    more.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="3.5" cy="8" r="1.2"/><circle cx="8" cy="8" r="1.2"/><circle cx="12.5" cy="8" r="1.2"/></svg>';
    menu.className = 'select-menu';
    menu.hidden = true;
    more.setAttribute('aria-expanded', 'false');
    more.addEventListener('click', function () { menu.hidden = !menu.hidden; box.classList.toggle('open', !menu.hidden); more.setAttribute('aria-expanded', String(!menu.hidden)); });
    menu.addEventListener('click', function () { menu.hidden = true; box.classList.remove('open'); });
    menu.appendChild(text);
    box.appendChild(more);
    box.appendChild(menu);
    if (!p.current) menu.appendChild(icon('update', 'Replace with the current widgets', function () { replace(p.name); }));
    menu.appendChild(icon('rename', 'Rename profile', function () { editing = p.name; render(); }));
    menu.appendChild(icon('share', 'Save as a file to share', function () { app.send({ type: 'exportWidgetProfile', name: p.name }); }));
    menu.appendChild(icon('remove', 'Delete profile', function () {
      window.askFirst('Delete this profile?', p.name, ['Your widgets stay as they are now.'], 'Delete', function () { app.send({ type: 'deleteWidgetProfile', name: p.name }); });
    }));
    return box;
  }

  function render() {
    row.textContent = '';
    profiles().forEach(function (p) { row.appendChild(editing === p.name ? field(p.name) : chip(p)); });
    if (editing === '') row.appendChild(field(''));
    var input = row.querySelector('input');
    if (input) { input.focus(); input.select(); }
    if (editing === '') return;
    var add = document.createElement('button');
    add.type = 'button';
    add.className = 'wg-prof-add';
    add.textContent = '+ Save as profile';
    add.title = 'Saves which widgets are on, where they are, how they look, and your pinned app windows';
    add.addEventListener('click', function () { editing = ''; render(); });
    row.appendChild(add);
    var load = document.createElement('button');
    load.type = 'button';
    load.className = 'wg-prof-add';
    load.textContent = 'Import';
    load.title = 'Adds a widget profile that someone shared as a file';
    load.addEventListener('click', function () { app.send({ type: 'importWidgetProfile' }); });
    row.appendChild(load);
  }

  return { update: function () { if (editing === null) render(); } };
};
