(function () {
  'use strict';

  var state = {
    wallpapers: [],
    selectedId: '',
    favorites: [],
    paused: false,
    autoPause: true,
    hidePinnedFromTaskbar: true,
    runAsAdmin: false,
    startup: false,
    resolution: '1920×1080',
    monitors: [],
    options: {}
  };

  var activeTab = 'library';
  var activeFilter = 'all';

  var titlebar = document.getElementById('titlebar');
  var statusPill = document.getElementById('status-pill');
  var statusText = document.getElementById('status-text');
  var navTabs = document.getElementById('nav-tabs');
  var filterTabs = document.getElementById('filter-tabs');
  var viewLibrary = document.getElementById('view-library');
  var viewWorkshop = document.getElementById('view-workshop');
  var viewSettings = document.getElementById('view-settings');
  var shell = document.getElementById('app'), mainPane = document.querySelector('.main-pane');
  var stage = document.getElementById('stage');
  var ambient = window.createAmbient(document.documentElement);
  var btnTopAdjust = document.getElementById('btn-top-adjust');
  var btnMonRefresh = document.getElementById('btn-mon-refresh');
  var monitorList = document.getElementById('monitor-list');
  var cardGrid = document.getElementById('card-grid');
  var customList = document.getElementById('custom-list');

  var inspHead = document.getElementById('insp-head');
  var inspTitle = document.getElementById('insp-title');
  var inspFacts = document.getElementById('insp-facts');
  var inspDesc = document.getElementById('insp-desc');
  var inspOptions = document.getElementById('insp-options');
  var widgetSettings = document.createElement('div');     // sits below the chosen widget in the list
  widgetSettings.id = 'wg-settings';
  widgetSettings.className = 'insp-options';
  var openWidget = '';
  var widgetLooks = document.getElementById('wg-looks');
  var togAutoPause = document.getElementById('tog-autopause');
  var togStartup = document.getElementById('tog-startup');
  var togHideTaskbar = document.getElementById('tog-hide-taskbar');
  var togAdmin = document.getElementById('tog-admin');
  var appVersionEl = document.getElementById('app-version');
  var btnCheckUpdate = document.getElementById('btn-check-update');
  var channelWrap = document.getElementById('channel-wrap');
  var btnChannel = document.getElementById('btn-channel');
  var channelLabel = document.getElementById('channel-label');
  var channelMenu = document.getElementById('channel-menu');

  var updateBanner = document.getElementById('update-banner');
  var ubVer = document.getElementById('ub-ver');
  var ubSummary = document.getElementById('ub-summary');
  var btnUbNotes = document.getElementById('btn-ub-notes');
  var btnUbInstall = document.getElementById('btn-ub-install');

  var updateModal = document.getElementById('update-modal');
  var updVersions = document.getElementById('upd-versions');
  var updNotes = document.getElementById('upd-notes');
  var updProgWrap = document.getElementById('upd-prog-wrap');
  var updProgBar = document.getElementById('upd-prog-bar');
  var updProgTxt = document.getElementById('upd-prog-txt');
  var btnUpdClose = document.getElementById('btn-upd-close');
  var btnUpdLater = document.getElementById('btn-upd-later');
  var btnUpdGithub = document.getElementById('btn-upd-github');
  var btnUpdInstall = document.getElementById('btn-upd-install');
  var pendingReleaseUrl = 'https://github.com/arkuzodev/arkuzo-wallpaper-app/releases/latest';
  var pendingUpdate = null;
  var isInstallingUpdate = false;

  function send(msg) {
    if ((msg.type === 'setOption' || msg.type === 'previewOption') && !msg.theme) msg.theme = lastInspId;
    if (window.chrome && window.chrome.webview) {
      window.chrome.webview.postMessage(msg);
    }
  }

  var activeLocationPickers = {};
  var displays = window.createDisplays(send, showPicture, function () {
    renderGallery();
    renderInspector();
    workshop.render();
  }, cityPicker);

  // ---------- Frameless Window Drag & Controls ----------
  titlebar.addEventListener('mousedown', function (e) {
    if (e.button !== 0) return;
    if (e.target.closest('button')) return;
    send({ type: 'windowDrag' });
  });

  document.getElementById('btn-min').addEventListener('click', function () { send({ type: 'windowMinimize' }); });
  document.getElementById('btn-max').addEventListener('click', function () { send({ type: 'windowMaximize' }); });
  document.getElementById('btn-close').addEventListener('click', function () { send({ type: 'windowClose' }); });
  statusPill.addEventListener('click', function () { send({ type: 'togglePause' }); });
  document.getElementById('btn-add-folder').addEventListener('click', function () { send({ type: 'addFolder' }); });
  ['btn-add-media', 'btn-lib-add'].forEach(function (id) {
    document.getElementById(id).addEventListener('click', function () { send({ type: 'addMedia' }); });
  });

  togAutoPause.addEventListener('click', function () {
    state.autoPause = !state.autoPause;
    syncToggle(togAutoPause, state.autoPause);
    send({ type: 'setAutoPause', value: state.autoPause });
  });

  togStartup.addEventListener('click', function () {
    state.startup = !state.startup;
    syncToggle(togStartup, state.startup);
    send({ type: 'setStartup', value: state.startup });
  });

  if (togHideTaskbar) {
    togHideTaskbar.addEventListener('click', function () {
      state.hidePinnedFromTaskbar = !state.hidePinnedFromTaskbar;
      syncToggle(togHideTaskbar, state.hidePinnedFromTaskbar);
      send({ type: 'setHidePinnedFromTaskbar', value: state.hidePinnedFromTaskbar });
    });
  }

  togAdmin.addEventListener('click', function () {
    state.runAsAdmin = !state.runAsAdmin;
    syncToggle(togAdmin, state.runAsAdmin);
    send({ type: 'setRunAsAdmin', value: state.runAsAdmin });
  });

  document.getElementById('btn-backup').addEventListener('click', function () { send({ type: 'saveBackup' }); });
  document.getElementById('btn-restore').addEventListener('click', function () { send({ type: 'restoreBackup' }); });
  document.getElementById('btn-report').addEventListener('click', function () { send({ type: 'saveReport' }); });
  document.getElementById('btn-report-page').addEventListener('click', function () { send({ type: 'openExternal', url: 'https://github.com/arkuzodev/arkuzo-wallpaper-app/issues/new' }); });

  btnCheckUpdate.addEventListener('click', function () {
    btnCheckUpdate.textContent = 'Checking...';
    send({ type: 'checkUpdate' });
  });

  btnChannel.addEventListener('click', function () {
    channelMenu.hidden = !channelMenu.hidden;
    channelWrap.classList.toggle('open', !channelMenu.hidden);
    btnChannel.setAttribute('aria-expanded', String(!channelMenu.hidden));
  });

  channelMenu.addEventListener('click', function (e) {
    var item = e.target.closest('.select-item');
    if (!item) return;
    channelMenu.hidden = true;
    channelWrap.classList.remove('open');
    btnChannel.setAttribute('aria-expanded', 'false');
    if (isInstallingUpdate || item.dataset.channel === (state.updateChannel || 'main')) return;
    state.updateChannel = item.dataset.channel;
    renderChannel();
    pendingUpdate = null;
    updateBanner.hidden = true;
    btnCheckUpdate.textContent = 'Checking...';
    send({ type: 'setUpdateChannel', value: state.updateChannel });
  });

  function renderChannel() {
    channelMenu.querySelectorAll('.select-item').forEach(function (x) {
      var on = x.dataset.channel === (state.updateChannel || 'main');
      x.classList.toggle('active', on);
      if (on) channelLabel.textContent = x.textContent;
    });
  }

  btnUpdLater.addEventListener('click', dismissUpdateModal);
  btnUpdClose.addEventListener('click', dismissUpdateModal);

  updateModal.addEventListener('click', function (e) {
    if (e.target === updateModal) {
      dismissUpdateModal();
    }
  });

  updateModal.addEventListener('cancel', function (e) { e.preventDefault(); dismissUpdateModal(); });
  updateModal.addEventListener('close', function () { updateModal.hidden = true; });

  btnUbNotes.addEventListener('click', function () {
    if (pendingUpdate) {
      showUpdateModal(pendingUpdate);
    }
  });

  btnUbInstall.addEventListener('click', function () {
    if (pendingUpdate) {
      showUpdateModal(pendingUpdate);
      startInstallUpdate();
    }
  });

  btnUpdGithub.addEventListener('click', function () {
    send({ type: 'openExternal', url: pendingReleaseUrl });
  });

  btnUpdInstall.addEventListener('click', startInstallUpdate);

  function showUpdateBanner(data) {
    if (!data) return;
    ubVer.textContent = 'v' + (data.latestVersion || '');
    if (data.notes && data.notes.length) {
      ubSummary.textContent = data.notes.length > 1
        ? ('· ' + data.notes[0] + ' (+' + (data.notes.length - 1) + ' more)')
        : ('· ' + data.notes[0]);
    } else {
      ubSummary.textContent = '· New update ready to install';
    }
    updateBanner.hidden = false;
  }

  function dismissUpdateModal() {
    if (isInstallingUpdate) return;
    updateModal.close();
    updateModal.hidden = true;
    send({ type: 'dismissUpdate' });
  }

  function showProgress(percent) {
    updProgBar.style.width = percent + '%';
    document.getElementById('upd-prog').setAttribute('aria-valuenow', percent);
  }

  function startInstallUpdate() {
    if (isInstallingUpdate) return;
    isInstallingUpdate = true;
    btnUpdInstall.disabled = true;
    btnUpdLater.disabled = true;
    btnUpdClose.disabled = true;
    btnUbInstall.disabled = true;
    updProgWrap.hidden = false;
    showProgress(5);
    updProgTxt.textContent = 'Starting download...';
    send({ type: 'installUpdate' });
  }

  function showUpdateModal(data) {
    if (!data) return;
    updVersions.textContent = 'v' + (data.currentVersion || '1.0.0') + ' → v' + (data.latestVersion || '');
    pendingReleaseUrl = data.releaseUrl || pendingReleaseUrl;
    var shown = (state.wallpapers || []).find(function (w) { return w.id === state.selectedId; });
    updateModal.classList.toggle('lit', !!(shown && shown.imageUrl));
    if (shown && shown.imageUrl) updateModal.style.setProperty('--picture', 'url("' + shown.imageUrl.replace(/"/g, '%22') + '")');
    updNotes.innerHTML = '';
    var list = (data.notes && data.notes.length) ? data.notes : ['Performance improvements and bug fixes'];
    list.forEach(function (line) {
      var li = document.createElement('li');
      li.textContent = line;
      updNotes.appendChild(li);
    });
    if (!isInstallingUpdate) {
      updProgWrap.hidden = true;
      btnUpdInstall.disabled = false;
      btnUpdLater.disabled = false;
      btnUpdClose.disabled = false;
    }
    updateModal.hidden = false;
    if (!updateModal.open) updateModal.showModal();
  }

  function syncToggle(btn, on) {
    btn.classList.toggle('on', !!on);
    btn.setAttribute('aria-checked', on ? 'true' : 'false');
  }

  // ---------- Motion ----------
  // Everything here runs once and ends. Windows' "Animation effects" switch turns it off.
  var calm = matchMedia('(prefers-reduced-motion: reduce)'), turn = null;
  function enter(el, from, i) {
    if (calm.matches || document.hidden) return;
    el.animate([Object.assign({ opacity: 0 }, from), {}], { duration: 260, delay: Math.min(i || 0, 10) * 22, easing: 'cubic-bezier(.2, .8, .2, 1)', fill: 'backwards' });
  }

  // ---------- Pages ----------
  var PAGES = ['library', 'widgets', 'workshop', 'settings'];
  function switchTab(tab) {
    var way = PAGES.indexOf(tab) - PAGES.indexOf(activeTab);
    activeTab = tab;
    if (!way || calm.matches || document.hidden || !document.startViewTransition) return showTab(tab);
    document.documentElement.dataset.turn = way > 0 ? 'next' : 'back';     // names the moving parts, see style.css
    var mine = turn = document.startViewTransition(function () { showTab(activeTab); });
    mine.ready.catch(function () {});      // a quicker click replaced it
    mine.finished.finally(function () { if (turn !== mine) return; turn = null; delete document.documentElement.dataset.turn; });
  }

  function showTab(tab) {
    shell.dataset.page = tab;
    navTabs.querySelectorAll('.seg-btn').forEach(function (x) {
      x.classList.toggle('active', x.dataset.tab === tab);
      if (x.dataset.tab === tab) x.setAttribute('aria-current', 'page');
      else x.removeAttribute('aria-current');
    });
    viewLibrary.hidden = tab !== 'library';
    viewWorkshop.hidden = tab !== 'workshop';
    widgetPage.setVisible(tab === 'widgets', turn ? 340 : 0);
    viewSettings.hidden = tab !== 'settings';
    document.querySelectorAll('.inspector-pane [data-for]').forEach(function (x) { x.hidden = x.dataset.for !== tab; });
    mainPane.scrollTop = document.getElementById('inspector-scroll').scrollTop = 0;
    workshop.show(tab === 'workshop');
  }

  navTabs.addEventListener('click', function (e) {
    var b = e.target.closest('.seg-btn');
    if (b) switchTab(b.dataset.tab);
  });

  // The title bar lies on the picture and only becomes solid when something else scrolls below it.
  mainPane.addEventListener('scroll', function () {
    shell.classList.toggle('scrolled', mainPane.scrollTop > (activeTab === 'workshop' ? Math.max(4, document.getElementById('ws-stage').offsetHeight - 120) : 4));
  }, { passive: true });

  var languageWrap = document.getElementById('language-wrap');
  languageWrap.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (b) send({ type: 'setLanguage', value: b.dataset.language });
  });
  document.getElementById('btn-wg-add').addEventListener('click', function () { send({ type: 'addOwnWidget' }); });
  document.getElementById('btn-wg-new').addEventListener('click', function () { send({ type: 'newOwnWidget' }); });
  document.querySelectorAll('[data-ready]').forEach(function (b) { b.addEventListener('click', function () { send({ type: 'readyOwnWidget', ready: b.dataset.ready }); }); });
  document.getElementById('btn-wg-adjust').addEventListener('click', function () {
    send({ type: 'startAdjustWidgets' });
  });

  if (btnTopAdjust) {
    btnTopAdjust.addEventListener('click', function () {
      send({ type: 'startAdjustWidgets' });
    });
  }

  btnMonRefresh.addEventListener('click', function () {
    send({ type: 'refreshMonitors' });
  });

  // ---------- Drag & Drop Themes ----------
  var dropOverlay = document.getElementById('drop-overlay');
  var libStatus = document.getElementById('lib-status');
  var dropTimer = 0, libStatusTimer = 0;

  function hasFiles(e) {
    return e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types, 'Files') >= 0;
  }
  document.addEventListener('dragover', function (e) {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    dropOverlay.hidden = false;
    clearTimeout(dropTimer);
    // dragover repeats while something hovers, so its absence means the drag has left.
    dropTimer = setTimeout(function () { dropOverlay.hidden = true; }, 400);
  });
  document.addEventListener('drop', function (e) {
    if (!hasFiles(e)) return;
    e.preventDefault();
    clearTimeout(dropTimer);
    dropOverlay.hidden = true;
    showLibStatus('Adding...');
    if (window.chrome && window.chrome.webview) {
      window.chrome.webview.postMessageWithAdditionalObjects({ type: 'dropThemes' }, e.dataTransfer.files);
    }
  });
  function showLibStatus(text) {
    if (activeTab !== 'library') switchTab('library');
    clearTimeout(libStatusTimer);
    libStatus.textContent = text;
    libStatus.hidden = false;
  }

  filterTabs.addEventListener('click', function (e) {
    var b = e.target.closest('.seg-btn');
    if (!b) return;
    activeFilter = b.dataset.filter;
    filterTabs.querySelectorAll('.seg-btn').forEach(function (x) { x.classList.toggle('active', x === b); x.setAttribute('aria-pressed', String(x === b)); });
    renderGallery();
  });

  // ---------- Close Open Popovers ----------
  document.addEventListener('click', function (e) {
    if (!e.target.closest('.select-wrap')) {
      document.querySelectorAll('.select-wrap.open').forEach(function (el) {
        el.classList.remove('open');
        var m = el.querySelector('.select-menu');
        if (m) m.hidden = true;
      });
    }
  });
  document.addEventListener('keydown', function (e) {
    var open = e.key === 'Escape' && document.querySelector('.select-wrap.open');
    if (!open) return;
    open.classList.remove('open');
    open.querySelector('.select-menu').hidden = true;
    open.querySelector('[aria-haspopup]').focus();
  });

  // ---------- Renderers ----------
  function renderStatus() {
    statusPill.classList.toggle('paused', !!state.paused);
    statusText.textContent = state.paused ? (state.pausedOnBattery ? 'Paused on battery' : state.pausedByHand === false ? 'Paused while covered' : 'Paused') : 'Active';
    if (state.appVersion) appVersionEl.textContent = 'v' + state.appVersion + (state.installedChannel === 'beta' ? ' · Beta' : '') + (state.devMode ? ' · Dev' : '');
    syncToggle(togAutoPause, state.autoPause);
    syncToggle(togStartup, state.startup);
    if (togHideTaskbar) syncToggle(togHideTaskbar, state.hidePinnedFromTaskbar !== false);
    syncToggle(togAdmin, state.runAsAdmin);
    renderChannel();
  }

  function renderMonitors() {
    if (!monitorList) return;
    var list = state.monitors || [];
    monitorList.innerHTML = '';
    if (!list.length) {
      var empty = document.createElement('div');
      empty.className = 'ws-status';
      empty.textContent = 'No displays reported.';
      monitorList.appendChild(empty);
      return;
    }

    list.forEach(function (m) {
      var row = document.createElement('div');
      row.className = 'monitor-row' + (m.enabled ? '' : ' disabled');

      var left = document.createElement('div');
      left.className = 'mon-left';

      var icon = document.createElement('div');
      icon.className = 'mon-icon';
      icon.style.aspectRatio = m.width + ' / ' + m.height;
      var shown = m.enabled && (state.wallpapers || []).find(function (w) { return w.id === m.theme; });
      if (shown && shown.imageUrl) icon.style.backgroundImage = 'url("' + shown.imageUrl.replace(/"/g, '%22') + '")';

      var meta = document.createElement('div');
      meta.className = 'mon-meta';

      var titleRow = document.createElement('div');
      titleRow.className = 'mon-title-row';
      var b = document.createElement('b');
      b.textContent = m.label || m.device || 'Display';
      titleRow.appendChild(b);

      if (m.isPrimary) {
        var pri = document.createElement('span');
        pri.className = 'mon-badge';
        pri.textContent = 'Primary';
        titleRow.appendChild(pri);
      }

      var st = document.createElement('span');
      st.className = 'mon-state ' + (!m.enabled ? 'off' : (m.paused ? 'paused' : 'active'));
      st.textContent = !m.enabled ? 'Off' : (m.paused ? 'Paused' : 'Active');
      titleRow.appendChild(st);

      var sub = document.createElement('span');
      sub.className = 'mon-sub';
      sub.textContent = (m.width + '×' + m.height) + ' · Position (' + m.x + ', ' + m.y + ')';

      meta.appendChild(titleRow);
      meta.appendChild(sub);
      left.appendChild(icon);
      left.appendChild(meta);

      var tog = document.createElement('button');
      tog.type = 'button';
      tog.className = 'toggle';
      tog.setAttribute('role', 'switch');
      tog.innerHTML = '<span class="toggle-knob"></span>';
      tog.setAttribute('aria-label', m.label || m.device);
      syncToggle(tog, !!m.enabled);
      tog.addEventListener('click', function () {
        var next = !m.enabled;
        m.enabled = next;
        syncToggle(tog, next);
        send({ type: 'setMonitorEnabled', device: m.device, enabled: next });
      });

      row.appendChild(left);
      displays.describe(m, sub, row);
      row.appendChild(tog);
      monitorList.appendChild(row);
    });
  }

  function isFav(id) {
    return (state.favorites || []).indexOf(id) >= 0;
  }

  var thumbs = {}, shownIds = '', wasFav = {};
  function renderGallery() {
    var list = (state.wallpapers || []).filter(function (w) {
      if (activeFilter === 'favorites') return isFav(w.id);
      if (activeFilter === 'own') return !w.isBuiltIn && !w.isWorkshop;
      return true;
    });

    document.getElementById('lib-hint').textContent = state.runAsAdmin
      ? 'Windows blocks drag and drop while Arkuzo runs as administrator. Use the Add buttons instead.'
      : 'Drop a video, picture, theme folder or .zip file anywhere in this window to add it.';
    var all = state.wallpapers || [];
    var sums = { all: all.length, favorites: all.filter(function (w) { return isFav(w.id); }).length, own: all.filter(function (w) { return !w.isBuiltIn && !w.isWorkshop; }).length };
    filterTabs.querySelectorAll('.seg-btn').forEach(function (b) { b.dataset.count = sums[b.dataset.filter]; });
    manager.update(list);
    var focused = cardGrid.contains(document.activeElement) && document.activeElement.closest('.wp-card');
    var focusedPart = focused && document.activeElement.className;
    focused = focused && focused.dataset.theme;
    // When themes come, go or are filtered, the others glide to their new place.
    var ids = list.map(function (w) { return w.id; }).join('|'), places = null;
    function spot(card) {     // inside the grid, which itself moves when the big picture above changes its height
      var c = card.getBoundingClientRect(), g = cardGrid.getBoundingClientRect();
      return { x: c.x - g.x, y: c.y - g.y };
    }
    if (ids !== shownIds) {
      shownIds = ids;
      places = {};
      cardGrid.querySelectorAll('.wp-card').forEach(function (c) { places[c.dataset.theme] = spot(c); });
    }
    cardGrid.innerHTML = '';
    manager.empty(cardGrid);
    if (!list.length && (state.wallpapers || []).length) {
      var none = document.createElement('div');
      none.className = 'lib-empty';
      none.innerHTML = '<b></b><p></p>';
      none.firstChild.textContent = activeFilter === 'favorites' ? 'No favorites yet' : 'Nothing added yet';
      none.lastChild.textContent = activeFilter === 'favorites' ? 'Click the star on a theme to find it here.' : 'Your own videos, pictures and theme folders appear here.';
      cardGrid.appendChild(none);
    }

    // Your favorites stand in front, larger, and everything else on the shelf below them.
    var split = activeFilter === 'all' && list.some(function (w) { return isFav(w.id); }), shelves = {};
    function shelf(w) {
      var kind = split ? isFav(w.id) ? 'favs' : 'rest' : 'one';
      if (shelves[kind]) return shelves[kind];
      if (split) {
        var head = document.createElement('h2');
        head.className = 'lib-head';
        head.textContent = kind === 'favs' ? 'Favorites' : 'More themes';
        cardGrid.appendChild(head);
      }
      shelves[kind] = document.createElement('div');
      shelves[kind].className = 'card-grid ' + kind;
      return cardGrid.appendChild(shelves[kind]);
    }
    if (split) list = list.filter(function (w) { return isFav(w.id); }).concat(list.filter(function (w) { return !isFav(w.id); }));

    list.forEach(function (w) {
      var active = w.id === displays.themeId();
      var badgeText = displays.badge(w.id);
      var fav = isFav(w.id);
      var card = document.createElement('div');
      card.className = 'wp-card' + (active ? ' active' : '');
      card.dataset.theme = w.id;

      var wrap = document.createElement('div');
      wrap.className = 'wp-thumb-wrap';

      if (w.imageUrl) {
        // The same element is used again, so a new state from the app does not make the pictures flash.
        var img = thumbs[w.id];
        if (!img || img.getAttribute('src') !== w.imageUrl) {
          img = thumbs[w.id] = document.createElement('img');
          img.className = 'wp-thumb';
          img.loading = 'lazy';
          img.decoding = 'async';
          img.alt = '';
          img.src = w.imageUrl;
        }
        wrap.appendChild(img);
      }

      if (badgeText) {
        var badge = document.createElement('span');
        badge.className = 'active-badge';
        badge.dataset.icon = 'check';
        badge.textContent = badgeText;
        wrap.appendChild(badge);
      }

      var favBtn = document.createElement('button');
      favBtn.type = 'button';
      favBtn.className = 'fav-btn' + (fav ? ' on' : '');
      favBtn.title = fav ? 'Remove from Favorites' : 'Add to Favorites';
      favBtn.innerHTML = '<svg viewBox="0 0 16 16" fill="' + (fav ? 'currentColor' : 'none') + '" stroke="currentColor" stroke-width="1.4"><path d="M8 1.5l1.95 4 4.4.64-3.18 3.1.75 4.38L8 11.55l-3.92 2.07.75-4.38L1.65 6.14l4.4-.64L8 1.5z"/></svg>';
      favBtn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        send({ type: 'toggleFavorite', id: w.id });
      });
      favBtn.setAttribute('aria-label', favBtn.title);
      favBtn.setAttribute('aria-pressed', String(fav));

      var meta = document.createElement('div');
      meta.className = 'wp-meta';
      var nm = document.createElement('div');
      nm.className = 'wp-name';
      nm.translate = false;
      nm.textContent = w.name;
      var au = document.createElement('div');
      au.className = 'wp-author';
      au.textContent = w.category || (w.isBuiltIn ? 'Built in' : w.isWorkshop ? 'Workshop' : w.author && w.author !== 'Arkuzo' ? w.author : 'Added by you');
      meta.appendChild(nm);
      meta.appendChild(au);
      card.appendChild(wrap);
      card.appendChild(meta);
      if (!manager.card(card, wrap, w)) {
        // Covers the picture and is what the keyboard reaches. Its click is handled by the card.
        var use = document.createElement('button');
        use.type = 'button';
        use.className = 'wp-use';
        use.translate = false;
        use.setAttribute('aria-label', w.name);
        use.setAttribute('aria-pressed', String(active));
        wrap.insertBefore(use, wrap.querySelector('.del-btn'));
        card.addEventListener('click', function () {
          displays.apply(w.id);
        });
      }
      if (!card.classList.contains('picking')) wrap.appendChild(favBtn);

      shelf(w).appendChild(card);
      if (fav && wasFav[w.id] === false) enter(favBtn.firstChild, { transform: 'scale(.4)' });
      wasFav[w.id] = fav;
    });
    if (places) Array.prototype.map.call(cardGrid.querySelectorAll('.wp-card'), function (c) { return [c, spot(c), places[c.dataset.theme]]; })
      .forEach(function (x, i) {
        var now = x[1], old = x[2];
        if (!old) enter(x[0], { transform: 'translateY(10px)' }, i);
        else if (old.x !== now.x || old.y !== now.y) enter(x[0], { opacity: 1, transform: 'translate(' + (old.x - now.x) + 'px,' + (old.y - now.y) + 'px)' });
      });
    if (focused) {
      var again = cardGrid.querySelector('[data-theme="' + CSS.escape(focused) + '"]');
      again = again && (again.getElementsByClassName(focusedPart)[0] || again);
      if (again) again.focus({ preventScroll: true });
    }

    // Below "Add your own" in the Workshop
    customList.innerHTML = '';
    (state.wallpapers || []).filter(function (w) { return !w.isBuiltIn && !w.isWorkshop; }).forEach(function (w) {
      var row = document.createElement('div');
      row.className = 'custom-row';
      var info = document.createElement('div');
      var b = document.createElement('b'); b.translate = false; b.textContent = w.name;
      var s = document.createElement('span'); s.textContent = w.folderPath;
      info.appendChild(b); info.appendChild(s);
      var rm = document.createElement('button');
      rm.type = 'button'; rm.className = 'rm-btn icon-only'; rm.dataset.icon = 'trash'; rm.title = 'Remove'; rm.setAttribute('aria-label', 'Remove');
      rm.addEventListener('click', function () { manager.remove([w]); });
      var pic = document.createElement('img');
      pic.alt = '';
      pic.loading = 'lazy';
      if (w.imageUrl) pic.src = w.imageUrl;
      row.appendChild(pic); row.appendChild(info); row.appendChild(rm);
      customList.appendChild(row);
    });
  }

  var lastInspId = '';
  /* What a theme reacts to, read from its options: [icon, text] */
  /* Tags of a theme: what its settings tell, and the ones from its octos.json. */
  function themeTags(w) {
    var o = w.options || [], out = [];
    function has(id) { return o.some(function (x) { return id.test(x.id); }); }
    if (has(/^volume$/)) out.push(['volume', 'Sound']);
    if (has(/^weather/) || o.some(function (x) { return (x.choices || []).indexOf('Auto (Live)') >= 0; })) out.push(['weather', 'Weather']);
    if (has(/^(pulse|sensitivity)$/)) out.push(['music', 'Audio reactive']);
    (w.tags || []).forEach(function (t) { out.push([t === 'Interactive' ? 'person' : t === '3D models' ? 'camera' : '', String(t)]); });
    return out;
  }

  /* A new picture fades in over the old one. */
  function showPicture(box, url, before) {
    if (box.dataset.url === url) return;
    box.dataset.url = url;
    var old = box.querySelectorAll('img.stage-pic');
    function drop() { old.forEach(function (x) { x.remove(); }); }
    if (!url) return drop();
    var pic = document.createElement('img');
    pic.className = 'stage-pic';
    pic.alt = '';
    pic.onload = function () {
      if (box.dataset.url !== url) return pic.remove();
      pic.classList.add('in');
      setTimeout(drop, 500);
    };
    pic.onerror = function () { pic.remove(); if (box.dataset.url === url) drop(); };
    pic.src = url;
    box.insertBefore(pic, before);
  }

  var inspFav = document.getElementById('insp-fav');
  inspFav.addEventListener('click', function () { send({ type: 'toggleFavorite', id: displays.themeId() }); });

  function renderInspector() {
    var item = (state.wallpapers || []).find(function (w) { return w.id === displays.themeId(); });
    var url = item && item.imageUrl || '';
    if (stage.dataset.url !== url) ambient(stage.dataset.url = url);
    stage.classList.toggle('none', !item);
    showPicture(document.getElementById('desk-light'), url, null);
    inspFav.classList.toggle('on', !!item && isFav(item.id));
    inspFav.setAttribute('aria-pressed', String(!!item && isFav(item.id)));
    inspFav.dataset.icon = item && isFav(item.id) ? 'starred' : 'star';
    inspFav.textContent = item && isFav(item.id) ? 'In your favorites' : 'Add to favorites';
    document.getElementById('insp-theme').classList.toggle('none', !item);
    if (!item) {
      lastInspId = '';
      inspDesc.textContent = inspOptions.innerHTML = '';
      inspTitle.textContent = inspFacts.textContent = '';
      return;
    }

    if (lastInspId !== item.id) {
      enter(inspHead, { transform: 'translateY(12px)' });
      enter(document.getElementById('insp-theme'), { transform: 'translateY(8px)' }, 2);
    }
    lastInspId = item.id;
    inspTitle.textContent = item.name;
    inspDesc.textContent = item.description || '';
    var from = item.isBuiltIn ? ['logo', 'Built in'] : item.isWorkshop ? ['workshop', 'From the Workshop'] : ['person', 'Added by you'];
    inspFacts.replaceChildren.apply(inspFacts, [from].concat(themeTags(item)).map(function (t) {
      var x = document.createElement('li');
      x.className = 'tag';
      if (t[0]) x.dataset.icon = t[0];
      x.textContent = t[1];
      return x;
    }));
    if (item.version) {
      var version = document.createElement('li');
      version.className = 'lib-version';
      version.textContent = 'Version ' + item.version;
      inspFacts.appendChild(version);
    }
    var many = (item.options || []).length;
    document.getElementById('insp-count').textContent = !many ? '' : many === 1 ? '1 setting' : many + ' settings';
    inspOptions.innerHTML = '';

    var vals = displays.options();
    // Palettes such as Rhythm's have mutually exclusive preset and RGB modes.
    var customPalette, globalRainbow;
    function stopIndividualCycles() {
      inspOptions.querySelectorAll('.color-cycle[aria-pressed=true]').forEach(function (b) { b.click(); });
    }
    function editPalette() {
      if (!customPalette) return;
      if (globalRainbow && globalRainbow.classList.contains('on')) globalRainbow.click();
      if (!customPalette.classList.contains('active')) customPalette.click();
    }

    (item.options || []).forEach(function (opt) {
      var val = Object.prototype.hasOwnProperty.call(vals, opt.id) ? vals[opt.id] : opt.value;

      if (opt.type === 'select' || opt.type === 'dropdown') {
        var blk = document.createElement('div');
        blk.className = 'opt-block';
        var lbl = document.createElement('span');
        lbl.className = 'opt-label';
        lbl.textContent = opt.label;
        blk.appendChild(lbl);

        var wrap = document.createElement('div');
        wrap.className = 'select-wrap';
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'select-btn';
        btn.setAttribute('aria-haspopup', 'true');
        blk.classList.toggle('long', (opt.choices || []).some(function (c) { return String(c).length > 18; }));
        btn.setAttribute('aria-label', opt.label + ': ' + String(val || ''));
        btn.innerHTML = '<span></span><svg class="select-chev" viewBox="0 0 12 12" fill="none"><path d="M2.5 4.5L6 8l3.5-3.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
        btn.querySelector('span').textContent = String(val || '');

        var menu = document.createElement('div');
        menu.className = 'select-menu';
        menu.hidden = true;

        (opt.choices || []).forEach(function (ch) {
          var it = document.createElement('button');
          it.type = 'button';
          it.className = 'select-item' + (ch === String(val) ? ' active' : '');
          it.textContent = ch;
          if (ch === 'Custom RGB' && opt.id === 'theme') customPalette = it;
          it.addEventListener('click', function (ev) {
            ev.stopPropagation();
            if (customPalette && opt.id === 'theme' && it !== customPalette) {
              stopIndividualCycles();
              if (globalRainbow && globalRainbow.classList.contains('on')) globalRainbow.click();
            }
            btn.querySelector('span').textContent = ch;
            btn.setAttribute('aria-label', opt.label + ': ' + ch);
            menu.querySelectorAll('.select-item').forEach(function (x) { x.classList.toggle('active', x === it); });
            wrap.classList.remove('open');
            menu.hidden = true;
            vals[opt.id] = ch;
            send({ type: 'setOption', id: opt.id, value: ch });
          });
          menu.appendChild(it);
        });

        btn.addEventListener('click', function (ev) {
          ev.stopPropagation();
          var wasOpen = wrap.classList.contains('open');
          document.querySelectorAll('.select-wrap.open').forEach(function (el) {
            el.classList.remove('open');
            el.querySelector('.select-menu').hidden = true;
          });
          if (!wasOpen) {
            wrap.classList.add('open');
            menu.hidden = false;
          }
        });

        wrap.appendChild(btn);
        wrap.appendChild(menu);
        blk.appendChild(wrap);
        inspOptions.appendChild(blk);
      } else if (opt.type === 'range' || opt.type === 'number') {
        var rBlk = document.createElement('div');
        rBlk.className = 'opt-block';
        var rLbl = document.createElement('span');
        rLbl.className = 'opt-label';
        rLbl.textContent = opt.label;
        rBlk.appendChild(rLbl);

        var row = document.createElement('div');
        row.className = 'range-row';

        var min = Number(opt.min != null ? opt.min : 0);
        var max = Number(opt.max != null ? opt.max : 100);
        var step = Number(opt.step != null && opt.step > 0 ? opt.step : 1);
        var numVal = Number(val != null ? val : min);
        var isPct = /opacity/i.test(opt.id) || /opacity/i.test(opt.label);

        var slider = document.createElement('input');
        slider.type = 'range';
        slider.className = 'slider';
        slider.min = min;
        slider.max = max;
        slider.step = step;
        slider.value = numVal;
        slider.setAttribute('aria-label', opt.label);

        var pill = document.createElement('div');
        pill.className = 'val-pill';

        function syncSlider(v) {
          var pct = max > min ? ((v - min) / (max - min)) * 100 : 0;
          slider.style.setProperty('--pct', pct.toFixed(1) + '%');
          pill.textContent = String(v) + (isPct ? '%' : '');
        }
        syncSlider(numVal);

        slider.addEventListener('input', function () {
          var v = Number(slider.value);
          syncSlider(v);
          vals[opt.id] = v;
          send({ type: 'setOption', id: opt.id, value: v });
        });

        row.appendChild(slider);
        row.appendChild(pill);
        rBlk.appendChild(row);
        if (opt.id.toLowerCase() === 'fps') addFpsHint(rBlk, slider);
        inspOptions.appendChild(rBlk);
      } else if (opt.type === 'checkbox') {
        var tRow = document.createElement('div');
        tRow.className = 'opt-toggle-row';
        var tLbl = document.createElement('span');
        tLbl.className = 'opt-label';
        tLbl.textContent = opt.label;

        var on = typeof val === 'boolean' ? val : String(val).toLowerCase() !== 'false' && String(val) !== '0';
        var tog = document.createElement('button');
        tog.type = 'button';
        tog.className = 'toggle' + (on ? ' on' : '');
        tog.setAttribute('role', 'switch');
        tog.setAttribute('aria-checked', on ? 'true' : 'false');
        tog.innerHTML = '<span class="toggle-knob"></span>';

        tog.setAttribute('aria-label', opt.label);
        if (opt.id === 'rainbow') globalRainbow = tog;
        tog.addEventListener('click', function () {
          var next = !tog.classList.contains('on');
          if (next && tog === globalRainbow && customPalette) stopIndividualCycles();
          syncToggle(tog, next);
          vals[opt.id] = next;
          send({ type: 'setOption', id: opt.id, value: next });
        });

        tRow.appendChild(tLbl);
        tRow.appendChild(tog);
        inspOptions.appendChild(tRow);
      } else if (opt.type === 'color' || opt.type === 'color-picker') {
        var previewFrame = 0;
        var picker = window.createColorPicker(opt, val, function (next, preview) {
          if (!picker.isConnected || lastInspId !== item.id) return;
          editPalette();
          // A drag previews in the wallpaper. Only the final color is persisted.
          vals[opt.id] = next;
          if (preview) {
            if (!previewFrame) previewFrame = requestAnimationFrame(function () {
              previewFrame = 0;
              if (picker.isConnected) send({ type: 'previewOption', id: opt.id, value: vals[opt.id] });
            });
          } else {
            cancelAnimationFrame(previewFrame);
            previewFrame = 0;
            send({ type: 'setOption', id: opt.id, value: next });
          }
        });
        inspOptions.appendChild(picker);
      } else if (opt.type === 'location') {
        var locBlk = document.createElement('div');
        locBlk.className = 'opt-block';
        var locLbl = document.createElement('span');
        locLbl.className = 'opt-label';
        locLbl.textContent = opt.label;
        locBlk.appendChild(locLbl);

        var parsedLoc = null;
        if (val && typeof val === 'string') {
          try { parsedLoc = JSON.parse(val); } catch (e) {}
        } else if (val && typeof val === 'object') {
          parsedLoc = val;
        }

        var locWrap = document.createElement('div');
        locWrap.className = 'loc-wrap';

        var locRow = document.createElement('div');
        locRow.className = 'loc-row';

        var locInp = document.createElement('input');
        locInp.type = 'text';
        locInp.setAttribute('aria-label', opt.label);
        locInp.className = 'loc-input';
        locInp.setAttribute('aria-label', opt.label);
        locInp.placeholder = 'Automatic';
        locInp.value = parsedLoc && parsedLoc.name ? parsedLoc.name : (typeof val === 'string' ? val : '');

        var locBtn = document.createElement('button');
        locBtn.type = 'button';
        locBtn.className = 'loc-btn';
        locBtn.title = 'Use Device Location';
        locBtn.innerHTML = '<svg viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="3" stroke="currentColor" stroke-width="1.4"/><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';

        var locMenu = document.createElement('div');
        locMenu.className = 'loc-menu';
        locMenu.hidden = true;

        var locHint = document.createElement('div');
        locHint.className = 'loc-hint';
        if (parsedLoc && typeof parsedLoc.lat === 'number' && typeof parsedLoc.lon === 'number') {
          locHint.textContent = (parsedLoc.source === 'device' ? 'Device GPS · ' : (parsedLoc.source === 'ip' ? 'IP Location · ' : '')) + parsedLoc.lat.toFixed(2) + ', ' + parsedLoc.lon.toFixed(2);
        } else {
          locHint.textContent = 'Leave empty for automatic local weather';
        }

        // The answer may come after another theme was chosen, so it carries the theme it is for.
        var locKey = item.id + '|' + opt.id;
        activeLocationPickers[locKey] = { input: locInp, menu: locMenu, hint: locHint, btn: locBtn, vals: vals, theme: item.id, option: opt.id };

        var searchTimer = null;
        locInp.addEventListener('input', function () {
          var q = locInp.value.trim();
          clearTimeout(searchTimer);
          if (!q) {
            locMenu.hidden = true;
            vals[opt.id] = '';
            locHint.textContent = 'Automatic local weather';
            send({ type: 'setOption', id: opt.id, value: '' });
            return;
          }
          if (q.length < 2) {
            locMenu.hidden = true;
            return;
          }
          searchTimer = setTimeout(function () {
            send({ type: 'searchLocation', optionId: locKey, query: q });
          }, 260);
        });

        locBtn.addEventListener('click', function () {
          locBtn.disabled = true;
          locBtn.classList.add('spinning');
          locHint.textContent = 'Detecting device location...';
          send({ type: 'detectLocation', optionId: locKey });
        });

        locRow.appendChild(locInp);
        locRow.appendChild(locBtn);
        locWrap.appendChild(locRow);
        locWrap.appendChild(locMenu);
        locBlk.appendChild(locWrap);
        locBlk.appendChild(locHint);
        inspOptions.appendChild(locBlk);
      } else if (opt.type === 'text') {
        var txtBlk = document.createElement('div');
        txtBlk.className = 'opt-block';
        var txtLbl = document.createElement('span');
        txtLbl.className = 'opt-label';
        txtLbl.textContent = opt.label;
        var txtInp = document.createElement('input');
        txtInp.type = 'text';
        txtInp.setAttribute('aria-label', opt.label);
        txtInp.className = 'loc-input';
        txtInp.value = String(val || '');
        txtInp.addEventListener('change', function () {
          vals[opt.id] = txtInp.value;
          send({ type: 'setOption', id: opt.id, value: txtInp.value });
        });
        txtBlk.appendChild(txtLbl);
        txtBlk.appendChild(txtInp);
        inspOptions.appendChild(txtBlk);
      }
      var named = inspOptions.lastElementChild && inspOptions.lastElementChild.querySelector('.opt-label');
      if (named) named.dataset.icon = optionIcon(opt.id, opt.type);
    });

    if (item.internet !== undefined) {
      var netRow = document.createElement('div');
      netRow.className = 'opt-toggle-row';
      netRow.innerHTML = '<span class="opt-label">Allow internet access</span><button type="button" class="toggle' + (item.internet ? ' on' : '') +
        '" role="switch" aria-label="Allow internet access" aria-checked="' + !!item.internet + '"><span class="toggle-knob"></span></button>';
      netRow.lastChild.addEventListener('click', function () {
        item.internet = !item.internet;
        syncToggle(netRow.lastChild, item.internet);
        send({ type: 'setThemeInternet', id: item.id, value: item.internet });
      });
      var netNote = document.createElement('p');
      netNote.className = 'opt-note';
      netNote.textContent = 'This theme does not come from Arkuzo. It receives the values of your widgets, so by default it can only load fonts and libraries, not contact other websites.';
      inspOptions.appendChild(netRow);
      inspOptions.appendChild(netNote);
    }
  }

  /** Chooses the city that the weather widget and the rotation by the sun share. */
  function cityPicker(id, without) {
    var picker = { isOverlay: true, overlayKey: 'weatherLocation', vals: {} }, timer = null;
    var wrap = document.createElement('div');
    wrap.className = 'loc-wrap';
    wrap.innerHTML = '<div class="loc-row"><input type="text" class="loc-input" aria-label="City" placeholder="Search for a city"><button type="button" class="loc-btn" title="Use Device Location"><svg viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="3" stroke="currentColor" stroke-width="1.4"/><path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg></button></div><div class="loc-menu" hidden></div>';
    var input = picker.input = wrap.querySelector('input'), btn = picker.btn = wrap.querySelector('.loc-btn'), menu = picker.menu = wrap.querySelector('.loc-menu');
    var hint = picker.hint = document.createElement('div');
    hint.className = 'loc-hint';
    activeLocationPickers[id] = picker;

    input.addEventListener('input', function () {
      var q = input.value.trim();
      clearTimeout(timer);
      if (!q) {
        menu.hidden = true;
        hint.textContent = without;
        picker.vals.weatherLocation = '';
        send({ type: 'setOverlay', id: 'weatherLocation', value: '' });
        return;
      }
      if (q.length < 2) { menu.hidden = true; return; }
      timer = setTimeout(function () { send({ type: 'searchLocation', optionId: id, query: q }); }, 260);
    });
    btn.addEventListener('click', function () {
      btn.disabled = true;
      btn.classList.add('spinning');
      hint.textContent = 'Detecting device location...';
      send({ type: 'detectLocation', optionId: id });
    });

    return {
      wrap: wrap,
      hint: hint,
      update: function (vals) {
        picker.vals = vals;
        if (document.activeElement === input || btn.disabled) return;
        var at = null;
        try { at = JSON.parse(vals.weatherLocation || 'null'); } catch (e) {}
        input.value = at && at.name || '';
        hint.textContent = at && typeof at.lat === 'number'
          ? (at.source === 'device' ? 'Device GPS · ' : at.source === 'ip' ? 'IP Location · ' : '') + at.lat.toFixed(2) + ', ' + at.lon.toFixed(2)
          : without;
      }
    };
  }

  function widgetIcon(key) {
    return /Monitor$/.test(key) ? 'display' : /Scale$/.test(key) ? 'size' : /Processes/.test(key) ? 'list' : /Video/.test(key) ? 'film' : /Units/.test(key) ? 'weather' : optionIcon(key);
  }

  // What a widget the user added brings along, and what can be done with it.
  var showOwnRows = null;      // hides and shows the options that depend on others; set while an added widget is selected
  function addOwnSettings(parent, w, ov, setOv, addSelect, addToggle, addSlider, note) {
    var rows = [];
    // One option of widget.json or of LookOptions in src/OwnWidgets.cs, with its value under id.
    function addOption(o, id, prefix) {
      if (o.type === 'heading') {
        var title = document.createElement('h4');
        title.className = 'opt-title';
        title.textContent = o.label;
        parent.appendChild(title);
        rows.push([title, o.showIf, prefix]);
        return;
      }
      if (ov[id] === undefined) ov[id] = o.value;
      var row = document.createElement('div');
      row.className = 'opt-own';
      if (o.type === 'checkbox') addToggle(row, o.label, id);
      else if (o.type === 'range' || o.type === 'number') addSlider(row, o.label, id, o.min, o.max, o.step > 0 ? o.step : 1, 1, o.unit ? (o.unit === '%' ? '' : ' ') + o.unit : '');
      else if ((o.type === 'dropdown' || o.type === 'select') && o.choices.length) addSelect(row, o.label, id, o.choices.map(function (c) { return [c, c]; }));
      else if (o.type === 'color' || o.type === 'color-picker') {
        row.appendChild(window.createColorPicker(o, ov[id], function (next, preview) { if (!preview) setOv(id, next); }));
      } else if (/^(text|textarea|date|time)$/.test(o.type)) {
        var blk = document.createElement('div'), field = document.createElement(o.type === 'textarea' ? 'textarea' : 'input');
        blk.className = 'opt-block';
        blk.innerHTML = '<span class="opt-label" data-icon="' + (o.type === 'date' || o.type === 'time' ? 'clock' : 'text') + '"></span>';
        blk.firstChild.textContent = o.label;
        if (o.type !== 'textarea') field.type = o.type;
        field.className = 'loc-input';
        field.spellcheck = false;
        field.maxLength = 4000;
        field.setAttribute('aria-label', o.label);
        field.value = ov[id] == null ? '' : ov[id];
        field.addEventListener('change', function () { setOv(id, field.value); });
        blk.appendChild(field);
        row.appendChild(blk);
      } else return;
      if (o.hint) {
        var hint = document.createElement('p');
        hint.className = 'opt-note';
        hint.textContent = o.hint;
        row.appendChild(hint);
      }
      parent.appendChild(row);
      rows.push([row, o.showIf, prefix]);
    }
    // showIf: "option" (switched on or filled in), or "option=value".
    function showRows() {
      rows.forEach(function (r) {
        var m = /^([^=]+)(?:=(.*))?$/.exec(r[1] || ''), value = m && ov[r[2] + m[1].trim()];
        r[0].hidden = !!m && (m[2] === undefined ? !value : String(value) !== m[2].trim());
      });
    }
    window.addWidgetAccess(parent, w, send);
    w.options.forEach(function (o) { addOption(o, w.key + '.' + o.id, w.key + '.'); });
    if (w.look) {
      addOption({ type: 'heading', label: 'Look of this widget' });
      w.look.forEach(function (o) { addOption(o, w.key + o.id, w.key); });
    }
    showRows();
    showOwnRows = showRows;
    if (w.full !== undefined) {
      var all = document.createElement('div');
      all.className = 'opt-toggle-row';
      all.innerHTML = '<span class="opt-label" data-icon="shield">Full access to this PC</span><button type="button" class="toggle" role="switch" aria-label="Full access to this PC"><span class="toggle-knob"></span></button>';
      syncToggle(all.lastChild, w.full);
      all.lastChild.addEventListener('click', function () {
        w.full = !w.full;
        syncToggle(all.lastChild, w.full);
        send({ type: 'setOwnWidgetFull', id: w.id, value: w.full });
      });
      parent.appendChild(all);
      note('This widget may then read, change and delete your files and start any program, at any time and without a click. Only allow it if you trust where it comes from.');
    }
    if (w.sites.length) {
      var row = document.createElement('div');
      row.className = 'opt-toggle-row';
      row.innerHTML = '<span class="opt-label" data-icon="language">Allow internet access</span><button type="button" class="toggle" role="switch" aria-label="Allow internet access"><span class="toggle-knob"></span></button>';
      syncToggle(row.lastChild, w.internet);
      row.lastChild.addEventListener('click', function () {
        w.internet = !w.internet;
        syncToggle(row.lastChild, w.internet);
        send({ type: 'setOwnWidgetInternet', id: w.id, value: w.internet });
      });
      parent.appendChild(row);
      note(w.sites.indexOf('*') >= 0 ? 'This widget asks for access to any website.' : 'This widget asks for access to ' + w.sites.join(', ') + '.');
      if (w.pc) note('It also sees the readings of your PC. Only allow it if you trust where it comes from.');
    }
    var foot = document.createElement('div');
    foot.className = 'wg-own-foot';
    foot.innerHTML = '<button type="button" data-icon="folder" class="ws-refresh-btn">Open folder</button><button type="button" data-icon="trash" class="danger-btn">Delete</button>';
    foot.firstChild.onclick = function () { send({ type: 'openOwnWidget', id: w.id }); };
    foot.lastChild.onclick = function () {
      window.askFirst('Delete this widget?', w.name, ['Its folder and what it saved go to the Recycle Bin.'], 'Delete', function () { send({ type: 'deleteOwnWidget', id: w.id }); });
    };
    parent.appendChild(foot);
  }

  // Each tile is the real clock, at ten past ten.
  function addClockStyles(parent, ov, setOv, addSelect, addToggle) {
    var clock = window.arkuzoClock, auto = 'Match the look', now = new Date(2026, 0, 1, 10, 9);
    if (!document.getElementById('clock-css')) {
      var css = document.createElement('style');
      css.id = 'clock-css';
      css.textContent = clock.css;
      document.head.appendChild(css);
      clock.fonts(function (file) { return 'widgets/' + file; });
    }
    var head = document.createElement('div');
    head.className = 'clock-head';
    head.innerHTML = '<span class="opt-label" data-icon="palette">Clock style</span><span></span>';
    var grid = document.createElement('div');
    grid.className = 'skin-grid clock-grid';
    [[auto, '']].concat(clock.faces).forEach(function (f) {
      var tile = document.createElement('button'), face = document.createElement(f[1] ? 'div' : 'img');
      tile.type = 'button';
      tile.title = f[0];
      tile.setAttribute('aria-label', f[0]);
      tile.dataset.face = f[0];     // the title gets translated
      face.translate = false;
      if (f[1]) clock.draw(face, f[1], now, '10', '', { german: state.language === 'de' });
      else {
        face.src = 'widgets/' + (ov.widgetStyle || 'Obsidian Glass').toLowerCase().replace(/ /g, '-') + '.png';
        face.alt = '';
      }
      tile.appendChild(face);
      tile.onclick = function () { setOv('clockFace', f[0]); show(); };
      grid.appendChild(tile);
    });
    function show() {
      var name = clock.slug(ov.clockFace) ? ov.clockFace : auto;
      head.lastChild.textContent = name;
      grid.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.face === name)); });
    }
    // As large as the tile allows, once the page is on screen and again when the fonts are there.
    function fit() {
      if (!grid.clientWidth) return;
      grid.querySelectorAll('.cf').forEach(function (el) {
        el.style.setProperty('--s', 1);
        el.style.setProperty('--s', Math.min((el.parentNode.clientWidth - 16) / el.offsetWidth, 38 / el.offsetHeight));
      });
    }
    show();
    parent.appendChild(head);
    parent.appendChild(grid);
    new ResizeObserver(function () {
      fit();
      document.fonts.ready.then(fit);
    }).observe(grid);
    var frame = 0;
    parent.appendChild(window.createColorPicker({ label: 'Color', value: '#ffffff' }, ov.clockColor, function (next, preview) {
      cancelAnimationFrame(frame);
      if (!preview) return setOv('clockColor', next === '#ffffff' ? '' : next);     // white is what each style starts with
      frame = requestAnimationFrame(function () { setOv('clockColor', next); });
    }));
    addSelect(parent, 'Hours', 'clockHours', [['24', '24-hour'], ['12', '12-hour']]);
    if (ov.clockDate === undefined) ov.clockDate = true;
    addToggle(parent, 'Show the date', 'clockDate');
  }

  function renderWidgetsInspector() {
    widgetSettings.innerHTML = widgetLooks.innerHTML = '';
    var ov = state.overlay || {
      showClock: true,
      clockPosition: 'Top Right',
      showPc: true,
      showProcesses: true,
      pcPosition: 'Top Right',
      showWeather: false,
      weatherPosition: 'Bottom Left',
      weatherLocation: '',
      weatherUnits: 'Celsius (°C)',
      glassOpacity: 74,
      widgetScale: 100,
      widgetStyle: 'Obsidian Glass',
      showMusic: false, musicVideo: false, showAgents: false, showProfiles: false
    };
    state.overlay = ov;

    function setOv(key, val) {
      ov[key] = val;
      send({ type: 'setOverlay', id: key, value: val });
      widgetPage.update();
      if (showOwnRows) showOwnRows();
    }

    function addToggle(parent, label, key) {
      var row = document.createElement('div');
      row.className = 'opt-toggle-row';
      var lbl = document.createElement('span');
      lbl.className = 'opt-label';
      lbl.textContent = label;
      lbl.dataset.icon = widgetIcon(key);
      var on = !!ov[key];
      var tog = document.createElement('button');
      tog.type = 'button';
      tog.className = 'toggle' + (on ? ' on' : '');
      tog.setAttribute('role', 'switch');
      tog.setAttribute('aria-checked', on ? 'true' : 'false');
      tog.setAttribute('aria-label', label);
      tog.innerHTML = '<span class="toggle-knob"></span>';
      tog.addEventListener('click', function () {
        var next = !tog.classList.contains('on');
        syncToggle(tog, next);
        setOv(key, next);
      });
      row.appendChild(lbl);
      row.appendChild(tog);
      parent.appendChild(row);
    }

    // choices: [value, text]
    function addSelect(parent, label, key, choices, value) {
      if (value === undefined) value = ov[key] || choices[0][0];
      var blk = document.createElement('div');
      blk.className = 'opt-block';
      var lbl = document.createElement('span');
      lbl.className = 'opt-label';
      lbl.textContent = label;
      lbl.dataset.icon = widgetIcon(key);
      blk.appendChild(lbl);

      var wrap = document.createElement('div');
      wrap.className = 'select-wrap';
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'select-btn';
      btn.setAttribute('aria-haspopup', 'true');
      btn.innerHTML = '<span></span><svg class="select-chev" viewBox="0 0 12 12" fill="none"><path d="M2.5 4.5L6 8l3.5-3.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
      btn.querySelector('span').textContent = (choices.find(function (c) { return c[0] === value; }) || choices[0])[1];
      btn.setAttribute('aria-label', label + ': ' + btn.textContent.trim());

      var menu = document.createElement('div');
      menu.className = 'select-menu';
      menu.hidden = true;
      choices.forEach(function (ch) {
        var it = document.createElement('button');
        it.type = 'button';
        it.className = 'select-item' + (ch[0] === value ? ' active' : '');
        it.textContent = ch[1];
        it.addEventListener('click', function (ev) {
          ev.stopPropagation();
          btn.querySelector('span').textContent = ch[1];
          btn.setAttribute('aria-label', label + ': ' + ch[1]);
          menu.querySelectorAll('.select-item').forEach(function (x) { x.classList.toggle('active', x === it); });
          wrap.classList.remove('open');
          menu.hidden = true;
          setOv(key, ch[0]);
        });
        menu.appendChild(it);
      });

      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        var wasOpen = wrap.classList.contains('open');
        document.querySelectorAll('.select-wrap.open').forEach(function (el) {
          el.classList.remove('open');
          el.querySelector('.select-menu').hidden = true;
        });
        if (!wasOpen) {
          wrap.classList.add('open');
          menu.hidden = false;
        }
      });

      wrap.appendChild(btn);
      wrap.appendChild(menu);
      blk.appendChild(wrap);
      parent.appendChild(blk);
    }

    // factor: the setting is stored as a share, shown in percent
    function addSlider(parent, label, key, min, max, step, factor, unit) {
      var rBlk = document.createElement('div');
      rBlk.className = 'opt-block';
      var rLbl = document.createElement('span');
      rLbl.className = 'opt-label';
      rLbl.textContent = label;
      rLbl.dataset.icon = widgetIcon(key);
      rBlk.appendChild(rLbl);

      var row = document.createElement('div');
      row.className = 'range-row';
      var numVal = ov[key] == null ? (factor || min) : unit === undefined ? Math.round(Number(ov[key]) * (factor || 1)) : Number(ov[key]);
      var slider = document.createElement('input');
      slider.type = 'range';
      slider.className = 'slider';
      slider.min = min;
      slider.max = max;
      slider.step = step;
      slider.value = numVal;
      slider.setAttribute('aria-label', label);
      var pill = document.createElement('div');
      pill.className = 'val-pill';

      function sync(v) {
        var pct = max > min ? ((v - min) / (max - min)) * 100 : 0;
        slider.style.setProperty('--pct', pct.toFixed(1) + '%');
        pill.textContent = String(v) + (unit === undefined ? '%' : unit);
      }
      sync(numVal);

      slider.addEventListener('input', function () {
        var v = Number(slider.value);
        sync(v);
        setOv(key, v / (factor || 1));
      });

      row.appendChild(slider);
      row.appendChild(pill);
      rBlk.appendChild(row);
      parent.appendChild(rBlk);
    }

    // What belongs to the selected widget only
    var key = widgetPage.selected()[0], screens = widgetPage.monitors(), grp = widgetSettings;
    showOwnRows = null;
    widgetPage.card(key).after(grp);

    function note(text) {
      var p = document.createElement('p');
      p.className = 'opt-note';
      p.textContent = text;
      grp.appendChild(p);
    }

    if (screens.length > 1) {
      addSelect(grp, 'Display', key + 'Monitor', screens.map(function (m) { return [m.device, m.label]; }), widgetPage.monitorOf(key).device);
    }
    addSlider(grp, 'Size of this widget', key + 'Scale', 55, 180, 5, 100);
    if (ov[key + 'W'] > 0) {
      var form = document.createElement('div');
      form.className = 'opt-block wg-form';
      form.innerHTML = '<p class="opt-note">Width and height were changed by hand.</p><button type="button" class="ghost-btn">Back to the usual shape</button>';
      form.lastChild.onclick = function () { widgetPage.unshape(key); };
      grp.appendChild(form);
    }

    if (key === 'clock') addClockStyles(grp, ov, setOv, addSelect, addToggle);
    if (key === 'pc') addToggle(grp, 'Show the busiest programs', 'showProcesses');
    if (key === 'gpu') note('Works with AMD, Intel and NVIDIA. Values your card does not report are left out.');
    if (key === 'agents') note('Claude Code, Codex and other coding assistants appear while they run on this PC.');
    if (key === 'profiles') note('Click a profile on the desktop to switch to it. The switcher itself stays where it is.');
    if (key === 'music') {
      addToggle(grp, 'Music video covers', 'musicVideo');
      note('Click the song for controls and lyrics, or the cover for full screen. Artwork and previews come from iTunes, lyrics from LRCLIB.');
    }
    if (key === 'weather') {
      var wSub = grp;
      addSelect(wSub, 'Temperature units', 'weatherUnits', [['Celsius (°C)', 'Celsius (°C)'], ['Fahrenheit (°F)', 'Fahrenheit (°F)']]);

      var locBlk = document.createElement('div');
      locBlk.className = 'opt-block';
      var locLbl = document.createElement('span');
      locLbl.className = 'opt-label';
      locLbl.textContent = 'City';
      locLbl.dataset.icon = 'location';
      locBlk.appendChild(locLbl);
      var city = cityPicker('overlay:weatherLocation', 'Without a city, your internet address is used to find the place.');
      city.update(ov);
      locBlk.appendChild(city.wrap);
      locBlk.appendChild(city.hint);
      wSub.appendChild(locBlk);
    }

    var own = (state.ownWidgets || []).find(function (w) { return w.key === key; });
    if (own) addOwnSettings(grp, own, ov, setOv, addSelect, addToggle, addSlider, note);

    // The look of all widgets
    var head = document.createElement('div');
    head.className = 'looks-head';
    head.innerHTML = '<h2 data-icon="palette"><b>Look of all widgets</b><span translate="no"></span></h2>';
    var lookName = head.querySelector('span');
    widgetLooks.appendChild(head);
    addSlider(head, 'Opacity', 'glassOpacity', 20, 100, 2);
    addSlider(head, 'Size', 'widgetScale', 75, 125, 5);
    var styles = [
      'Obsidian Glass',
      'Dark Gothic',
      'Kawaii Pastel',
      'Soft Cloud',
      'Cyberpunk HUD',
      'CRT Terminal',
      'Frutiger Aero',
      'Y2K Chrome',
      'Neo-Brutalist',
      'Retro 95'
    ];
    var grid = document.createElement('div');
    grid.className = 'skin-grid';
    styles.forEach(function (name) {
      var tile = document.createElement('button');
      tile.type = 'button';
      tile.setAttribute('aria-pressed', String(name === (ov.widgetStyle || styles[0])));
      var image = document.createElement('img');
      image.src = 'widgets/' + name.toLowerCase().replace(/ /g, '-') + '.png';
      image.alt = '';
      tile.appendChild(image);
      tile.title = name;
      tile.setAttribute('aria-label', name);
      tile.onclick = function () {
        grid.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', String(tile === b)); });
        lookName.textContent = name;
        setOv('widgetStyle', name);
      };
      grid.appendChild(tile);
    });
    lookName.textContent = ov.widgetStyle || styles[0];
    widgetLooks.appendChild(grid);
    if (openWidget && openWidget !== key && !calm.matches) {
      grp.animate([{ height: 0, paddingTop: 0, paddingBottom: 0, opacity: 0, overflow: 'hidden' }, { height: grp.offsetHeight + 'px', overflow: 'hidden' }], { duration: 220, easing: 'cubic-bezier(.2, .8, .2, 1)' });
    }
    openWidget = key;
  }

  var manager = createThemeManager({
    state: function () { return state; },
    send: send,
    render: function (focus) {
      renderGallery();
      var card = focus && cardGrid.querySelector('[data-theme="' + CSS.escape(focus) + '"]');
      if (card) card.focus();
    }
  });
  var widgetProfiles = createWidgetProfiles({ state: function () { return state; }, send: send });

  var widgetPage = createWidgetPage({
    overlay: function () { return state.overlay || {}; },
    monitors: function () { return state.monitors || []; },
    language: function () { return state.language || 'en'; },
    profiles: function () { return state.widgetProfiles || []; },
    own: function () { return state.ownWidgets || []; },
    picture: function (device) {
      var m = (state.monitors || []).find(function (x) { return x.device === device; });
      var id = m ? m.theme : state.selectedId;
      var item = (state.wallpapers || []).find(function (w) { return w.id === id; });
      return item && item.imageUrl;
    },
    set: function (key, value, preview) {
      state.overlay[key] = value;
      if (!preview) send({ type: 'setOverlay', id: key, value: value });
    },
    theme: function (device) {
      var m = (state.monitors || []).find(function (x) { return x.device === device; });
      return m ? m.theme : state.selectedId;
    },
    ask: function (device, picture, wake, cover) { send({ type: 'widgetContent', device: device, picture: picture, wake: wake, cover: cover }); },
    onSelect: function () { renderWidgetsInspector(); }
  });

  var workshop = createWorkshop({
    state: function () { return state; },
    send: send,
    displays: displays,
    themeTags: themeTags,
    showPicture: showPicture,
    enter: enter
  });

  if (window.chrome && window.chrome.webview) {
    window.chrome.webview.addEventListener('message', function (ev) {
      var m = ev.data;
      if (!m || !m.type) return;
      if (m.type === 'state' && m.data) {
        state = m.data;
        setLanguage(state.language);
        languageWrap.querySelectorAll('button').forEach(function (b) {
          b.classList.toggle('active', b.dataset.language === state.languageSetting);
          b.setAttribute('aria-pressed', String(b.dataset.language === state.languageSetting));
        });
        keepFocus(function () {
          displays.update(state);
          renderStatus();
          renderMonitors();
          renderGallery();
          renderInspector();
          widgetPage.update();
          widgetProfiles.update();
          renderWidgetsInspector();
          workshop.render();
        });
      } else if (m.type === 'widgetContent' || m.type === 'widgetPicture') {
        widgetPage.receive(m);
      } else if (m.type === 'status') {
        state.paused = !!m.paused;
        state.pausedOnBattery = !!m.pausedOnBattery;
        state.pausedByHand = m.pausedByHand;
        renderStatus();
      } else if (m.type === 'updateAvailable' && m.data) {
        pendingUpdate = m.data;
        btnCheckUpdate.textContent = 'Check for updates';
        showUpdateBanner(m.data);
        if (m.openModal !== false) {
          showUpdateModal(m.data);
        }
      } else if (m.type === 'updateUpToDate') {
        btnCheckUpdate.textContent = 'Up to date ✓';
        setTimeout(function () { btnCheckUpdate.textContent = 'Check for updates'; }, 2500);
      } else if (m.type === 'updateDisabled') {
        btnCheckUpdate.textContent = 'Dev mode (off)';
        setTimeout(function () { btnCheckUpdate.textContent = 'Check for updates'; }, 2500);
      } else if (m.type === 'updateProgress') {
        updProgWrap.hidden = false;
        showProgress(m.percent || 0);
        updProgTxt.textContent = m.status || '';
        if (!m.percent) {   // failed: let the user close the window or try again
          isInstallingUpdate = false;
          [btnUpdInstall, btnUpdLater, btnUpdClose, btnUbInstall].forEach(function (b) { b.disabled = false; });
        }
      } else if (m.type === 'workshopList' || m.type === 'workshopProgress' || m.type === 'workshopInstallResult') {
        workshop.receive(m);
      } else if (m.type === 'importProgress') {
        // Brings up the library once, then leaves the user where they are.
        if (libStatus.hidden) showLibStatus(m.text);
        else {
          clearTimeout(libStatusTimer);
          libStatus.textContent = m.text;
        }
      } else if (m.type === 'widgetsChanged') {
        var wgStatus = document.getElementById('wg-status');
        wgStatus.textContent = m.error;
        wgStatus.hidden = !m.error;
        if (!m.key) return;
        if (activeTab !== 'widgets') switchTab('widgets');
        widgetPage.select(m.key);
        widgetPage.card(m.key).scrollIntoView({ block: 'nearest' });
      } else if (m.type === 'themesAdded') {
        var names = m.names || [], news = [names.length ? 'Added ' + names.join(', ') + '.' : '', m.foreign ? 'Only add themes from people you trust.' : '', m.error || ''].join(' ').trim();
        if (!news) return;      // only widgets were added
        showLibStatus(news);
        libStatusTimer = setTimeout(function () { libStatus.hidden = true; }, m.error ? 20000 : 7000);
      } else if (m.type === 'rotation') {
        state.rotation = m.data;
        displays.update(state);
      } else if (m.type === 'backup') {
        var backupNote = document.getElementById('backup-note');
        backupNote.textContent = m.text;
        backupNote.hidden = !m.text;
        document.getElementById('btn-backup').disabled = document.getElementById('btn-restore').disabled = m.busy;
      } else if (m.type === 'widgetProfiles') {
        state.widgetProfiles = m.data;
        widgetPage.update();
        widgetProfiles.update();
      } else if (m.type === 'themesDeleted') {
        if (!m.failed.length) return;
        showLibStatus('Could not delete ' + m.failed.join(', ') + '. Close programs that use the files and try again.');
        libStatusTimer = setTimeout(function () { libStatus.hidden = true; }, 20000);
      } else if (m.type === 'locationResults') {
        var pk = activeLocationPickers[m.optionId];
        if (!pk) return;
        pk.menu.innerHTML = '';
        var list = m.results || [];
        if (!list.length) {
          pk.menu.hidden = true;
          return;
        }
        list.forEach(function (r) {
          var label = r.name + (r.admin1 ? ', ' + r.admin1 : '') + (r.country ? ', ' + r.country : '');
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'loc-item';
          btn.textContent = label;
          btn.addEventListener('click', function () {
            var payload = JSON.stringify({ name: r.name + (r.country ? ', ' + r.country : ''), lat: r.lat, lon: r.lon, source: 'manual' });
            pk.input.value = r.name + (r.country ? ', ' + r.country : '');
            pk.hint.textContent = r.lat.toFixed(2) + ', ' + r.lon.toFixed(2);
            pk.menu.hidden = true;
            if (pk.isOverlay) {
              pk.vals[pk.overlayKey] = payload;
              send({ type: 'setOverlay', id: pk.overlayKey, value: payload });
            } else {
              pk.vals[pk.option] = payload;
              send({ type: 'setOption', theme: pk.theme, id: pk.option, value: payload });
            }
          });
          pk.menu.appendChild(btn);
        });
        pk.menu.hidden = false;
      } else if (m.type === 'locationDetected') {
        var pk2 = activeLocationPickers[m.optionId];
        if (!pk2) return;
        pk2.btn.disabled = false;
        pk2.btn.classList.remove('spinning');
        pk2.menu.hidden = true;
        if (m.ok) {
          var payload2 = JSON.stringify({ name: m.name, lat: m.lat, lon: m.lon, source: m.source || 'device' });
          pk2.input.value = m.name || '';
          pk2.hint.textContent = (m.source === 'device' ? 'Device GPS · ' : 'IP Location · ') + Number(m.lat).toFixed(2) + ', ' + Number(m.lon).toFixed(2);
          if (pk2.isOverlay) {
            pk2.vals[pk2.overlayKey] = payload2;
            send({ type: 'setOverlay', id: pk2.overlayKey, value: payload2 });
          } else {
            pk2.vals[pk2.option] = payload2;
            send({ type: 'setOption', theme: pk2.theme, id: pk2.option, value: payload2 });
          }
        } else {
          pk2.hint.textContent = m.error || 'Could not detect location';
        }
      }
    });
  }

  try {
    var previewSample = {
      currentVersion: '1.0.0',
      latestVersion: '1.1.0',
      notes: [
        '144 Hz gravitationally lensed black hole optimization',
        'Instant theme & option hot-reloading without returning to desktop',
        'New obsidian glass Manager UI with animated controls',
        'Automatic fullscreen pause with WebView2 TrySuspendAsync'
      ]
    };
    if (window.location.search.indexOf('previewUpdate=1') !== -1) {
      pendingUpdate = previewSample;
      showUpdateBanner(previewSample);
      showUpdateModal(previewSample);
    } else if (window.location.search.indexOf('previewBanner=1') !== -1) {
      pendingUpdate = previewSample;
      showUpdateBanner(previewSample);
    }
  } catch (e) {}

  send({ type: 'ready' });
})();
