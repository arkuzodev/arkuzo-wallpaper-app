// The settings card for AI access (MCP): on or off, the address it listens on, and what an AI app needs to connect.
(function () {
  'use strict';
  var card = document.getElementById('mcp-card'), data = {};
  function send(more) { window.chrome.webview.postMessage(Object.assign({ type: 'setMcp' }, more)); }

  card.innerHTML =
    '<div class="settings-card-head"><h2 data-icon="plug">AI access</h2><p>Lets AI apps such as Claude Code or Cursor control Arkuzo over MCP.</p></div><div class="settings-rows">' +
    '<div class="settings-row" data-icon="plug"><div class="settings-copy"><span class="opt-label" id="mcp-label">Let AIs control Arkuzo</span><span class="settings-sub" id="mcp-status" role="status"></span></div>' +
      '<button type="button" id="tog-mcp" class="toggle" role="switch" aria-checked="false" aria-labelledby="mcp-label"><span class="toggle-knob"></span></button></div>' +
    '<div class="settings-row" data-on data-icon="location"><div class="settings-copy"><span class="opt-label">Address</span><span class="settings-sub" id="mcp-reach"></span></div><div class="mcp-address" translate="no"></div></div>' +
    '<div class="settings-row" data-on data-icon="settings"><div class="settings-copy"><label class="opt-label" for="mcp-port">Port</label><span class="settings-sub">Only change it when another program uses the same one.</span></div>' +
      '<input type="number" id="mcp-port" class="rot-input" min="1024" max="65535" step="1"></div>' +
    '<div class="settings-row" data-on data-icon="share"><div class="settings-copy"><span class="opt-label">Connect an AI app</span><span class="settings-sub">Paste this prompt into any AI app, and it connects itself. It contains the key.</span></div>' +
      '<button type="button" class="ws-refresh-btn" id="mcp-prompt">Copy prompt</button></div>' +
    '<div class="settings-row" data-on data-icon="widgets"><div class="settings-copy"><span class="opt-label" id="mcp-rights-label">Full rights for widgets</span><span class="settings-sub">Widgets that AIs make for you may do everything you can do on this PC, without asking: read, change and delete files, run programs and helpers of their own, use the internet and your calendars. Only turn this on if you trust the AI.</span></div>' +
      '<button type="button" id="tog-mcp-rights" class="toggle" role="switch" aria-checked="false" aria-labelledby="mcp-rights-label"><span class="toggle-knob"></span></button></div>' +
    '<div class="settings-row" data-on data-icon="shield"><div class="settings-copy"><span class="opt-label">Key</span><span class="settings-sub">Whoever has it can change your themes, widgets and settings, add files from this PC and write widgets. A new one locks out every app connected so far.</span></div>' +
      '<button type="button" class="ws-refresh-btn" id="mcp-key">New key</button></div></div>';

  var toggle = document.getElementById('tog-mcp'), port = document.getElementById('mcp-port'), status = document.getElementById('mcp-status');
  var pick = window.arkuzoSelect(card.querySelector('.mcp-address'), 'Address', function (value) { if (value !== data.address) send({ address: value }); });

  toggle.onclick = function () { send({ enabled: !data.enabled }); };
  var rights = document.getElementById('tog-mcp-rights');
  rights.onclick = function () { send({ widgetRights: !data.widgetRights }); };
  port.onchange = function () {
    if (port.value && port.checkValidity()) send({ port: Number(port.value) });
    else port.value = data.port;
  };
  document.getElementById('mcp-key').onclick = function () {
    window.askFirst('Make a new key?', 'AI access', ['Every app connected so far has to be connected again.'], 'New key', function () { send({ newKey: true }); });
  };

  function url() { return 'http://' + data.address + ':' + data.port + '/mcp'; }
  // For any AI app: it knows best where its own MCP servers are set up. In English, whatever the language of the window.
  function prompt() {
    return 'Connect yourself to Arkuzo, the wallpaper app on my PC. It has an MCP server:\n\n' +
      'Name: arkuzo\nType: HTTP (streamable)\nURL: ' + url() + '\nHeader: Authorization: Bearer ' + data.key + '\n\n' +
      'Add it to the MCP settings of the app you are running in, for all my projects, in the format this app uses. Keep the servers that are already there.\n\n' +
      'In Claude Code, run:\nclaude mcp add --scope user --transport http arkuzo ' + url() + ' --header "Authorization: Bearer ' + data.key + '"\n\n' +
      'Many other apps take this JSON:\n' + JSON.stringify({ mcpServers: { arkuzo: { type: 'http', url: url(), headers: { Authorization: 'Bearer ' + data.key } } } }, null, 2) + '\n\n' +
      'Then check that it connects, call its tool "guide" to learn what you can do for me, and tell me if I have to restart the app or open a new chat. If you cannot change these settings yourself, tell me step by step what to do. ' +
      'The key is a password: do not show it to anyone or put it into a project.';
  }
  var copy = document.getElementById('mcp-prompt'), label = copy.textContent;
  copy.onclick = function () {
    navigator.clipboard.writeText(prompt()).then(function () { copy.textContent = 'Copied'; }, function () { copy.textContent = 'Could not copy'; })
      .then(function () { setTimeout(function () { copy.textContent = label; }, 1600); });
  };

  var german = document.documentElement.lang === 'de';
  function render() {
    var here = data.address === '127.0.0.1';
    toggle.classList.toggle('on', data.enabled);
    toggle.setAttribute('aria-checked', String(data.enabled));
    rights.classList.toggle('on', !!data.widgetRights);
    rights.setAttribute('aria-checked', String(!!data.widgetRights));
    status.classList.toggle('mcp-error', !!data.error);
    status.textContent = data.error || (data.running ? 'Ready at ' + url() : 'Off. When on, they can change themes, widgets, displays, pinned windows and settings, and see a picture of the wallpaper.');
    card.querySelectorAll('[data-on]').forEach(function (row) { row.hidden = !data.enabled; });
    // The names of the networks come from Windows, so the list is translated here.
    pick([['127.0.0.1', german ? 'Nur dieser PC (127.0.0.1)' : 'This PC only (127.0.0.1)']].concat(data.addresses.map(function (a) {
      return [a.address, a.address + ' (' + (a.network || (german ? 'nicht verbunden' : 'not connected')) + ')'];
    })), data.address, data.address);
    document.getElementById('mcp-reach').textContent = here ? 'Only programs on this PC can connect.'
      : 'Every device in this network can reach it, but gets in only with the key. The connection is not encrypted, so use it only in a network you trust. Windows may ask you to allow it in the firewall.';
    if (document.activeElement !== port) port.value = data.port;
  }

  window.chrome.webview.addEventListener('message', function (e) {
    var m = e.data, next = m && (m.type === 'mcp' ? m.data : m.type === 'state' && m.data && m.data.mcp);
    if (!next) return;
    data = next;
    if (m.type === 'state' && m.data.language) german = m.data.language === 'de';
    card.hidden = false;
    render();
  });
})();
