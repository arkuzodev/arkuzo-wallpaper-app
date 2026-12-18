using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

namespace Arkuzo
{
    internal sealed class WallpaperHost : IDisposable
    {
        private delegate bool EnumWindowsProc(IntPtr hwnd, IntPtr lParam);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr FindWindow(string lpClassName, string lpWindowName);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr FindWindowEx(IntPtr hwndParent, IntPtr hwndChildAfter, string lpszClass, string lpszWindow);

        [DllImport("user32.dll", SetLastError = true)]
        private static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam, uint fuFlags, uint uTimeout, out IntPtr lpdwResult);

        [DllImport("user32.dll")]
        private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

        [DllImport("user32.dll")]
        private static extern IntPtr SetParent(IntPtr hWndChild, IntPtr hWndNewParent);

        [DllImport("user32.dll")]
        private static extern bool MoveWindow(IntPtr hWnd, int X, int Y, int nWidth, int nHeight, bool bRepaint);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern bool SystemParametersInfo(uint uiAction, uint uiParam, string pvParam, uint fWinIni);

        [DllImport("user32.dll")]
        private static extern bool RedrawWindow(IntPtr hWnd, IntPtr lprcUpdate, IntPtr hrgnUpdate, uint flags);

        private const uint SPI_SETDESKWALLPAPER = 0x0014;
        private const uint SPIF_SENDCHANGE = 0x0002;
        private const uint RDW_INVALIDATE = 0x0001;
        private const uint RDW_UPDATENOW = 0x0100;
        private const uint RDW_ALLCHILDREN = 0x0080;
        private const uint RDW_FRAME = 0x0400;

        private readonly WallpaperStore _store;
        private readonly JavaScriptSerializer _json = new JavaScriptSerializer();
        private readonly Form _hostForm;
        private readonly System.Windows.Forms.Timer _suspendTimer;
        private readonly System.Windows.Forms.Timer _repaintTimer;

        private CoreWebView2Environment _env;
        private CoreWebView2Controller _controller;
        private CoreWebView2 _webView;
        private IntPtr _workerW;
        private bool _paused;
        private bool _suspended;
        private bool _hideOnSuspend;
        private bool _idle;
        private WallpaperItem _currentItem;
        private string _lastTelemetryJson;

        public bool IsPaused { get { return _paused; } }
        public WallpaperItem CurrentItem { get { return _currentItem; } }
        public CoreWebView2Environment SharedEnvironment { get { return _env; } }
        public Dictionary<string, Rectangle> LatestWidgetBounds { get; private set; }
        public event Action<bool> PauseStateChanged;
        public event Action Initialized;
        public event Action<Dictionary<string, Rectangle>> WidgetBoundsUpdated;

        public WallpaperHost(WallpaperStore store)
        {
            _store = store;

            _hostForm = new Form();
            _hostForm.FormBorderStyle = FormBorderStyle.None;
            _hostForm.ShowInTaskbar = false;
            _hostForm.BackColor = Color.Black;
            _hostForm.StartPosition = FormStartPosition.Manual;
            Rectangle bounds = Screen.PrimaryScreen.Bounds;
            _hostForm.Bounds = bounds;

            _suspendTimer = new System.Windows.Forms.Timer();
            _suspendTimer.Interval = 350;
            _suspendTimer.Tick += OnSuspendTimerTick;
            _repaintTimer = new System.Windows.Forms.Timer();
            _repaintTimer.Interval = 150;
            _repaintTimer.Tick += OnRepaintTimerTick;
            LatestWidgetBounds = new Dictionary<string, Rectangle>(StringComparer.OrdinalIgnoreCase);
        }

        public async Task InitializeAsync()
        {
            AttachToDesktop();

            string userData = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Arkuzo", "WebView2");
            Directory.CreateDirectory(userData);

            CoreWebView2EnvironmentOptions opts = new CoreWebView2EnvironmentOptions();
            opts.AdditionalBrowserArguments =
                "--disable-extensions --disable-background-networking --disable-sync " +
                "--disable-component-update --disable-default-apps " +
                "--disable-backgrounding-occluded-windows --disable-renderer-backgrounding " +
                "--disable-features=msWebOOUI,msPdfOOUI,Translate,OptimizationHints,MediaRouter,CalculateNativeWinOcclusion";

            _env = await CoreWebView2Environment.CreateAsync(null, userData, opts);
            _controller = await _env.CreateCoreWebView2ControllerAsync(_hostForm.Handle);
            _controller.DefaultBackgroundColor = Color.Black;
            _controller.Bounds = new Rectangle(0, 0, _hostForm.ClientSize.Width, _hostForm.ClientSize.Height);
            _controller.IsVisible = true;

            _webView = _controller.CoreWebView2;
            _webView.Settings.AreDevToolsEnabled = false;
            _webView.Settings.AreDefaultContextMenusEnabled = false;
            _webView.Settings.IsStatusBarEnabled = false;
            _webView.Settings.IsZoomControlEnabled = false;

            if (Directory.Exists(_store.BuiltInRoot))
            {
                _webView.SetVirtualHostNameToFolderMapping("arkuzo.local", _store.BuiltInRoot, CoreWebView2HostResourceAccessKind.Allow);
            }
            string uiDir = Path.Combine(_store.AppDir, "ui");
            if (Directory.Exists(uiDir))
            {
                _webView.SetVirtualHostNameToFolderMapping("arkuzo-ui.local", uiDir, CoreWebView2HostResourceAccessKind.Allow);
            }

            await _webView.AddScriptToExecuteOnDocumentCreatedAsync(BuildBridgeScript());
            string overlayPath = Path.Combine(_store.AppDir, "ui", "overlay.js");
            if (File.Exists(overlayPath))
            {
                try
                {
                    string overlayJs = File.ReadAllText(overlayPath, Encoding.UTF8);
                    await _webView.AddScriptToExecuteOnDocumentCreatedAsync(overlayJs);
                }
                catch { }
            }
            _webView.WebMessageReceived += OnWallpaperWebMessage;
            _webView.NavigationCompleted += OnNavigationCompleted;

            WallpaperItem initial = _store.GetSelected();
            if (initial != null)
            {
                NavigateTo(initial);
            }
            if (Initialized != null) Initialized();
        }

        private void AttachToDesktop()
        {
            IntPtr progman = FindWindow("Progman", null);
            IntPtr result;
            SendMessageTimeout(progman, 0x052C, new IntPtr(0xD), new IntPtr(0x1), 0, 1000, out result);

            IntPtr workerw = IntPtr.Zero;
            EnumWindows(delegate(IntPtr topHandle, IntPtr topParam)
            {
                IntPtr shell = FindWindowEx(topHandle, IntPtr.Zero, "SHELLDLL_DefView", null);
                if (shell != IntPtr.Zero)
                {
                    workerw = FindWindowEx(IntPtr.Zero, topHandle, "WorkerW", null);
                    return false;
                }
                return true;
            }, IntPtr.Zero);

            if (workerw == IntPtr.Zero && progman != IntPtr.Zero)
            {
                // Windows 11 24H2 fallback: WorkerW may be a child of Progman
                workerw = FindWindowEx(progman, IntPtr.Zero, "WorkerW", null);
            }

            _hostForm.Show();
            Rectangle bounds = Screen.PrimaryScreen.Bounds;
            if (workerw != IntPtr.Zero)
            {
                _workerW = workerw;
                SetParent(_hostForm.Handle, workerw);
                MoveWindow(_hostForm.Handle, 0, 0, bounds.Width, bounds.Height, true);
            }
            else if (progman != IntPtr.Zero)
            {
                _workerW = progman;
                SetParent(_hostForm.Handle, progman);
                MoveWindow(_hostForm.Handle, 0, 0, bounds.Width, bounds.Height, true);
            }
        }

        private static string BuildBridgeScript()
        {
            return @"(function(){
  if (window.__arkuzoBridge) return;
  window.__arkuzoBridge = true;
  var opts = {};
  var optListeners = { load: [], change: [] };
  var pcListeners = [];
  var audioListeners = [];
  var overlayListeners = [];
  var pauseListeners = [];
  var idleListeners = [];
  var lastPc = null;
  var lastOverlay = null;
  var lastPaused = false;
  var lastIdle = false;
  var renderedFrames = 0;
  var pausedQueue = [];
  var nativeRafMap = {};
  var nextFakeId = -1;
  var origRAF = window.requestAnimationFrame ? window.requestAnimationFrame.bind(window) : null;
  var origCAF = window.cancelAnimationFrame ? window.cancelAnimationFrame.bind(window) : null;

  if (origRAF && origCAF) {
    window.requestAnimationFrame = function(cb) {
      if (typeof cb !== 'function') return 0;
      if (!lastPaused || renderedFrames < 2) {
        var fakeId = nextFakeId--;
        var realId = origRAF(function(ts) {
          delete nativeRafMap[fakeId];
          renderedFrames++;
          cb(ts);
        });
        nativeRafMap[fakeId] = realId;
        return fakeId;
      }
      var heldId = nextFakeId--;
      pausedQueue.push({ id: heldId, cb: cb });
      return heldId;
    };

    window.cancelAnimationFrame = function(id) {
      if (nativeRafMap[id] !== undefined) {
        origCAF(nativeRafMap[id]);
        delete nativeRafMap[id];
        return;
      }
      for (var i = pausedQueue.length - 1; i >= 0; i--) {
        if (pausedQueue[i].id === id) {
          pausedQueue.splice(i, 1);
          break;
        }
      }
    };
  }

  function fire(arr, arg) {
    for (var i = 0; i < arr.length; i++) {
      try { arr[i](arg); } catch (e) {}
    }
  }

  window.arkuzo = {
    onTelemetry: function(fn) { if (typeof fn === 'function') { pcListeners.push(fn); if (lastPc) fn(lastPc); } },
    onAudio: function(fn) { if (typeof fn === 'function') { audioListeners.push(fn); } },
    onOverlay: function(fn) { if (typeof fn === 'function') { overlayListeners.push(fn); if (lastOverlay) fn(lastOverlay); } },
    onPause: function(fn) { if (typeof fn === 'function') { pauseListeners.push(fn); fn(lastPaused); } },
    onIdle: function(fn) { if (typeof fn === 'function') { idleListeners.push(fn); fn(lastIdle); } },
    getOptions: function() { return opts; }
  };

  function UserOptions() {}
  UserOptions.prototype.on = function(ev, fn) {
    if (typeof fn !== 'function') return;
    if (ev === 'load') {
      optListeners.load.push(fn);
      for (var k in opts) if (Object.prototype.hasOwnProperty.call(opts, k)) fn({ id: k, value: opts[k].value });
    } else if (ev === 'change') {
      optListeners.change.push(fn);
    }
  };
  UserOptions.prototype.requestOptions = function() {
    return Promise.resolve(opts);
  };
  window.octos = { UserOptions: UserOptions };

  if (window.chrome && window.chrome.webview) {
    window.chrome.webview.addEventListener('message', function(ev) {
      var m = ev.data;
      if (!m || !m.type) return;
      if (m.type === 'options' && m.data) {
        opts = m.data;
        for (var k in opts) {
          if (Object.prototype.hasOwnProperty.call(opts, k)) {
            fire(optListeners.load, { id: k, value: opts[k].value });
          }
        }
      } else if (m.type === 'option') {
        if (!opts[m.id]) opts[m.id] = {};
        opts[m.id].value = m.value;
        fire(optListeners.change, { id: m.id, value: m.value });
      } else if (m.type === 'pc' && m.data) {
        lastPc = m.data;
        fire(pcListeners, m.data);
      } else if (m.type === 'audio' && m.data) {
        fire(audioListeners, m.data);
      } else if (m.type === 'overlay' && m.data) {
        lastOverlay = m.data;
        fire(overlayListeners, m.data);
      } else if (m.type === 'pause') {
        var wasPaused = lastPaused;
        lastPaused = !!m.paused;
        fire(pauseListeners, lastPaused);
        if (wasPaused && !lastPaused && pausedQueue.length > 0 && origRAF) {
          var toFlush = pausedQueue.splice(0, pausedQueue.length);
          for (var qi = 0; qi < toFlush.length; qi++) {
            (function(item) {
              var realId = origRAF(function(ts) {
                delete nativeRafMap[item.id];
                renderedFrames++;
                item.cb(ts);
              });
              nativeRafMap[item.id] = realId;
            })(toFlush[qi]);
          }
        }
      } else if (m.type === 'idle') {
        lastIdle = !!m.idle;
        fire(idleListeners, lastIdle);
      }
    });
  }
})();";
        }

        private void WakeForLiveEdit()
        {
            _suspendTimer.Stop();
            _hideOnSuspend = false;
            if (_suspended && _webView != null)
            {
                try { _webView.Resume(); } catch { }
                _suspended = false;
            }
            if (_controller != null && !_controller.IsVisible)
            {
                _controller.IsVisible = true;
            }
            if (_paused)
            {
                _paused = false;
                if (PauseStateChanged != null) PauseStateChanged(false);
                PostMessage(new Dictionary<string, object> { { "type", "pause" }, { "paused", false } });
            }
            if (_idle)
            {
                _idle = false;
                PostMessage(new Dictionary<string, object> { { "type", "idle" }, { "idle", false } });
            }
            ForceDesktopRepaint();
        }

        private static string GetFolderHostName(string folderPath)
        {
            string norm = (folderPath ?? "").Trim().ToLowerInvariant();
            uint hash = 2166136261u;
            for (int i = 0; i < norm.Length; i++)
            {
                hash ^= norm[i];
                hash *= 16777619u;
            }
            return "wp-" + hash.ToString("x8") + ".arkuzo.local";
        }

        public void NavigateTo(WallpaperItem item)
        {
            if (item == null) return;
            _currentItem = item;
            if (_webView == null) return;

            WakeForLiveEdit();
            string bust = "?v=" + unchecked((uint)Environment.TickCount).ToString();

            if (item.IsBuiltIn)
            {
                string url = "https://arkuzo.local/" + Uri.EscapeDataString(item.Id) + "/" + item.EntryFile + bust;
                _webView.Navigate(url);
            }
            else
            {
                string hostName = GetFolderHostName(item.FolderPath);
                _webView.SetVirtualHostNameToFolderMapping(hostName, item.FolderPath, CoreWebView2HostResourceAccessKind.Allow);
                string url = "https://" + hostName + "/" + item.EntryFile + bust;
                _webView.Navigate(url);
            }
        }

        private void OnNavigationCompleted(object sender, CoreWebView2NavigationCompletedEventArgs e)
        {
            if (!e.IsSuccess || _currentItem == null) return;
            SendAllOptions(_currentItem);
            SendOverlayConfig(_store.Overlay);
            if (!string.IsNullOrEmpty(_lastTelemetryJson))
            {
                SendTelemetryJson(_lastTelemetryJson);
            }
            PostMessage(new Dictionary<string, object> { { "type", "pause" }, { "paused", _paused } });
            PostMessage(new Dictionary<string, object> { { "type", "idle" }, { "idle", _idle } });
            ForceDesktopRepaint();
            _repaintTimer.Stop();
            _repaintTimer.Start();
        }

        public void SendAllOptions(WallpaperItem item)
        {
            if (item == null || _webView == null) return;
            Dictionary<string, object> effective = _store.GetEffectiveOptions(item);
            Dictionary<string, object> wrapped = new Dictionary<string, object>();
            foreach (KeyValuePair<string, object> kv in effective)
            {
                Dictionary<string, object> entry = new Dictionary<string, object>();
                entry["value"] = kv.Value;
                wrapped[kv.Key] = entry;
            }
            Dictionary<string, object> msg = new Dictionary<string, object>();
            msg["type"] = "options";
            msg["data"] = wrapped;
            PostMessage(msg);
        }

        public void SendSingleOption(string id, object value)
        {
            if (_webView == null) return;
            WakeForLiveEdit();
            Dictionary<string, object> msg = new Dictionary<string, object>();
            msg["type"] = "option";
            msg["id"] = id;
            msg["value"] = value;
            PostMessage(msg);
        }

        public void SendTelemetryJson(string rawPcJson)
        {
            _lastTelemetryJson = rawPcJson;
            if (_webView == null || _paused || _suspended) return;
            try
            {
                if (_hostForm.InvokeRequired)
                {
                    _hostForm.BeginInvoke(new Action<string>(SendTelemetryJson), rawPcJson);
                    return;
                }
                _webView.PostWebMessageAsJson("{\"type\":\"pc\",\"data\":" + rawPcJson + "}");
            }
            catch { }
        }

        public void RequestWidgetBounds()
        {
            if (_webView == null) return;
            PostMessage(new Dictionary<string, object> { { "type", "requestBounds" } });
        }

        private void OnWallpaperWebMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            try
            {
                Dictionary<string, object> msg = _json.Deserialize<Dictionary<string, object>>(e.WebMessageAsJson);
                if (msg == null || !msg.ContainsKey("type")) return;
                if (Convert.ToString(msg["type"]) != "widgetBounds") return;

                Dictionary<string, object> rawBounds = msg.ContainsKey("bounds") ? msg["bounds"] as Dictionary<string, object> : null;
                if (rawBounds == null) return;

                Dictionary<string, Rectangle> parsed = new Dictionary<string, Rectangle>(StringComparer.OrdinalIgnoreCase);
                string[] keys = new string[] { "clock", "pc", "weather", "agents" };
                for (int i = 0; i < keys.Length; i++)
                {
                    string k = keys[i];
                    if (!rawBounds.ContainsKey(k)) continue;
                    Dictionary<string, object> r = rawBounds[k] as Dictionary<string, object>;
                    if (r == null) continue;
                    bool vis = !r.ContainsKey("visible") || Convert.ToBoolean(r["visible"]);
                    if (!vis) continue;
                    int x = r.ContainsKey("x") ? Convert.ToInt32(r["x"]) : 0;
                    int y = r.ContainsKey("y") ? Convert.ToInt32(r["y"]) : 0;
                    int w = r.ContainsKey("w") ? Convert.ToInt32(r["w"]) : 0;
                    int h = r.ContainsKey("h") ? Convert.ToInt32(r["h"]) : 0;
                    if (w > 10 && h > 10)
                    {
                        parsed[k] = new Rectangle(x, y, w, h);
                    }
                }

                LatestWidgetBounds = parsed;
                if (WidgetBoundsUpdated != null) WidgetBoundsUpdated(parsed);
            }
            catch { }
        }

        public void SendOverlayConfig(Dictionary<string, object> overlay)
        {
            if (_webView == null || overlay == null) return;
            WakeForLiveEdit();
            Dictionary<string, object> msg = new Dictionary<string, object>();
            msg["type"] = "overlay";
            msg["data"] = overlay;
            PostMessage(msg);
        }

        public void SendAudioJson(string rawAudioJson)
        {
            if (_webView == null || _paused || _suspended) return;
            try
            {
                if (_hostForm.InvokeRequired)
                {
                    _hostForm.BeginInvoke(new Action<string>(SendAudioJson), rawAudioJson);
                    return;
                }
                _webView.PostWebMessageAsJson("{\"type\":\"audio\",\"data\":" + rawAudioJson + "}");
            }
            catch { }
        }

        public void SetIdle(bool idle)
        {
            if (_idle == idle) return;
            _idle = idle;
            if (_webView != null && !_paused && !_suspended)
            {
                PostMessage(new Dictionary<string, object> { { "type", "idle" }, { "idle", _idle } });
            }
        }

        public void SetPaused(bool paused)
        {
            SetPaused(paused, false);
        }

        public void SetPaused(bool paused, bool hideForSuspend)
        {
            if (_paused == paused) return;

            _paused = paused;
            _hideOnSuspend = false;
            if (PauseStateChanged != null) PauseStateChanged(_paused);

            if (_webView == null) return;

            _suspendTimer.Stop();
            if (_suspended)
            {
                try { _webView.Resume(); } catch { }
                _suspended = false;
            }
            if (_controller != null && !_controller.IsVisible)
            {
                _controller.IsVisible = true;
            }

            if (!paused)
            {
                PostMessage(new Dictionary<string, object> { { "type", "pause" }, { "paused", false } });
                PostMessage(new Dictionary<string, object> { { "type", "idle" }, { "idle", _idle } });
                if (!string.IsNullOrEmpty(_lastTelemetryJson)) SendTelemetryJson(_lastTelemetryJson);
            }
            else
            {
                // Freeze rAF via bridge while keeping _controller.IsVisible = true so static wallpaper remains visible
                PostMessage(new Dictionary<string, object> { { "type", "pause" }, { "paused", true } });
            }
        }

        private void OnSuspendTimerTick(object sender, EventArgs e)
        {
            _suspendTimer.Stop();
        }

        private void OnRepaintTimerTick(object sender, EventArgs e)
        {
            _repaintTimer.Stop();
            ForceDesktopRepaint();
        }

        private void ForceDesktopRepaint()
        {
            try
            {
                if (_controller != null)
                {
                    if (!_controller.IsVisible) _controller.IsVisible = true;
                    _controller.NotifyParentWindowPositionChanged();
                }
                if (_hostForm != null && !_hostForm.IsDisposed)
                {
                    _hostForm.Invalidate(true);
                    _hostForm.Update();
                    RedrawWindow(_hostForm.Handle, IntPtr.Zero, IntPtr.Zero, RDW_INVALIDATE | RDW_UPDATENOW | RDW_ALLCHILDREN | RDW_FRAME);
                }
                if (_workerW != IntPtr.Zero)
                {
                    RedrawWindow(_workerW, IntPtr.Zero, IntPtr.Zero, RDW_INVALIDATE | RDW_UPDATENOW | RDW_ALLCHILDREN);
                }
            }
            catch { }
        }

        private void PostMessage(object payload)
        {
            if (_webView == null) return;
            try
            {
                if (_hostForm.InvokeRequired)
                {
                    _hostForm.BeginInvoke(new Action<object>(PostMessage), payload);
                    return;
                }
                _webView.PostWebMessageAsJson(_json.Serialize(payload));
            }
            catch { }
        }

        public void Dispose()
        {
            _suspendTimer.Stop();
            _suspendTimer.Dispose();
            _repaintTimer.Stop();
            _repaintTimer.Dispose();
            try
            {
                if (_controller != null) _controller.Close();
            }
            catch { }
            try
            {
                _hostForm.Close();
                _hostForm.Dispose();
            }
            catch { }
            try
            {
                // Refresh desktop wallpaper cleanly when Arkuzo exits
                SystemParametersInfo(SPI_SETDESKWALLPAPER, 0, null, SPIF_SENDCHANGE);
            }
            catch { }
        }
    }
}
