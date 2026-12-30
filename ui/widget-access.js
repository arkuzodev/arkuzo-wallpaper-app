// What an added widget may use of this PC: the programs a launcher starts and the calendars a calendar shows (src/WidgetAccess.cs).
(function () {
  'use strict';
  var programs = null, waiting = null;
  function make(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  }
  function button(cls, icon, text, run) {
    var b = make('button', cls, text);
    b.type = 'button';
    if (icon) b.dataset.icon = icon;
    b.onclick = run;
    return b;
  }
  function own(e) { e.setAttribute('translate', 'no'); return e; }

  window.addWidgetAccess = function (parent, w, send) {
    function row(list, mark, name, hint, what, id) {
      var line = make('li', 'acc-row'), words = make('div');
      words.appendChild(own(make('span', '', name)));
      if (hint) words.appendChild(make('small', '', hint));
      var x = button('acc-x', 'trash', '', function () { send({ type: what, id: w.id, remove: id }); });
      x.setAttribute('aria-label', 'Remove');
      x.title = 'Remove';
      line.append(mark, words, x);
      list.appendChild(line);
    }

    if (w.apps) {
      parent.appendChild(make('h4', 'opt-title', 'Programs'));
      var list = make('ul', 'acc-list'), find = make('input', 'loc-input'), found = make('ul', 'acc-list acc-found');
      w.apps.forEach(function (a) {
        var img = make('img', 'acc-mark');
        img.alt = '';
        img.src = a.icon;
        img.onerror = function () { img.style.visibility = 'hidden'; };
        row(list, img, a.name, '', 'appsOwnWidget', a.id);
      });
      if (w.apps.length) parent.appendChild(list);
      find.type = 'search';
      find.placeholder = 'Search your programs';
      find.setAttribute('aria-label', 'Search your programs');
      find.spellcheck = false;
      function look() {
        var q = find.value.trim().toLowerCase();
        found.replaceChildren();
        if (!q) return;
        if (!programs) {
          waiting = look;
          send({ type: 'listOwnWidget', id: w.id });
          return;
        }
        // Names that start with it come first.
        var hits = programs.filter(function (p) { return p.name.toLowerCase().indexOf(q) >= 0; });
        hits.sort(function (a, b) { return (b.name.toLowerCase().indexOf(q) === 0) - (a.name.toLowerCase().indexOf(q) === 0); });
        hits.slice(0, 7).forEach(function (p) {
          var line = make('li');
          line.appendChild(own(button('acc-pick', 'add', p.name, function () { send({ type: 'appsOwnWidget', id: w.id, add: p.target }); })));
          found.appendChild(line);
        });
        if (!hits.length) found.appendChild(make('li', 'opt-note', 'Nothing found. Choose the file instead.'));
      }
      find.oninput = look;
      parent.append(find, found, button('ws-refresh-btn', 'folder', 'Choose a file', function () { send({ type: 'pickOwnWidget', id: w.id }); }),
        make('p', 'opt-note', 'The widget learns only the names and starts them only when you click it. Drag them on the desktop to sort.'));
    }

    if (w.calendars) {
      parent.appendChild(make('h4', 'opt-title', 'Google Calendar and others'));
      var rows = make('ul', 'acc-list'), field = make('input', 'loc-input'), add = make('form', 'acc-form'), help = make('details', 'acc-help');
      w.calendars.forEach(function (c) {
        var dot = make('i', 'acc-mark acc-dot');
        dot.style.background = c.color;
        row(rows, dot, c.name || '…', c.error, 'calendarOwnWidget', c.id);
      });
      if (w.calendars.length) parent.appendChild(rows);
      field.type = 'password';      // whoever sees the address can read the calendar
      field.autocomplete = 'off';
      field.placeholder = 'Secret iCal address';
      field.setAttribute('aria-label', 'Secret iCal address');
      var go = button('ws-refresh-btn', 'add', 'Connect');
      go.type = 'submit';
      add.append(field, go);
      add.onsubmit = function (e) {
        e.preventDefault();
        if (field.value.trim()) send({ type: 'calendarOwnWidget', id: w.id, add: field.value.trim() });
      };
      help.appendChild(make('summary', '', 'Where do I find the address?'));
      var steps = make('ol');
      ['Open calendar.google.com on this PC, then Settings.', 'Pick your calendar on the left, under "Settings for my calendars".', 'Go to "Integrate calendar" and copy the "Secret address in iCal format".'].forEach(function (s) { steps.appendChild(make('li', '', s)); });
      help.append(steps, make('p', 'opt-note', 'Outlook and iCloud have such an address as well. Work and school accounts may not show it.'));
      parent.append(add, help, make('p', 'opt-note', 'Optional and read only: Arkuzo shows these events and never changes them. New ones can take a while, that is up to Google. The address stays encrypted on this PC.'));
    }
  };

  window.chrome.webview.addEventListener('message', function (e) {
    if (!e.data || e.data.type !== 'programs') return;
    programs = e.data.programs;
    var run = waiting;
    waiting = null;
    if (run) run();
    setTimeout(function () { programs = null; }, 60000);      // something may be installed meanwhile
  });
})();
