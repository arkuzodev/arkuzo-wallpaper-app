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

        private const uint SPI_SETDESKWALLPAPER = 0x0014;
        private const uint SPIF_SENDCHANGE = 0x0002;

        private readonly WallpaperStore _store;
        private readonly JavaScriptSerializer _json = new JavaScriptSerializer();
        private readonly Form _hostForm;
        private readonly System.Windows.Forms.Timer _suspendTimer;

        private CoreWebView2Environment _env;
        private CoreWebView2Controller _controller;
        private CoreWebView2 _webView;
        private bool _paused;
        private bool _suspended;
        private WallpaperItem _currentItem;
        private string _lastTelemetryJson;

        public bool IsPaused { get { return _paused; } }
        public CoreWebView2Environment SharedEnvironment { get { return _env; } }
        public event Action<bool> PauseStateChanged;
        public event Action Initialized;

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
            _suspendTimer.Interval = 2400;
            _suspendTimer.Tick += OnSuspendTimerTick;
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

            await _webView.AddScriptToExecuteOnDocumentCreatedAsync(BuildBridgeScript());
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
                SetParent(_hostForm.Handle, workerw);
                MoveWindow(_hostForm.Handle, 0, 0, bounds.Width, bounds.Height, true);
            }
            else if (progman != IntPtr.Zero)
            {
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
  var pauseListeners = [];
  var lastPc = null;
  var lastPaused = false;

  function fire(arr, arg) {
    for (var i = 0; i < arr.length; i++) {
      try { arr[i](arg); } catch (e) {}
    }
  }

  window.arkuzo = {
    onTelemetry: function(fn) { if (typeof fn === 'function') { pcListeners.push(fn); if (lastPc) fn(lastPc); } },
    onPause: function(fn) { if (typeof fn === 'function') { pauseListeners.push(fn); fn(lastPaused); } },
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
      } else if (m.type === 'pause') {
        lastPaused = !!m.paused;
        fire(pauseListeners, lastPaused);
      }
    });
  }
})();";
        }

        private void WakeForLiveEdit()
        {
            _suspendTimer.Stop();
            if (_suspended && _webView != null)
            {
                try { _webView.Resume(); } catch { }
                _suspended = false;
            }
            if (_paused)
            {
                _paused = false;
                if (PauseStateChanged != null) PauseStateChanged(false);
                PostMessage(new Dictionary<string, object> { { "type", "pause" }, { "paused", false } });
            }
        }

        public void NavigateTo(WallpaperItem item)
        {
            if (item == null) return;
            _currentItem = item;
            if (_webView == null) return;

            WakeForLiveEdit();

            if (item.IsBuiltIn)
            {
                string url = "https://arkuzo.local/" + Uri.EscapeDataString(item.Id) + "/" + item.EntryFile;
                _webView.Navigate(url);
            }
            else
            {
                _webView.SetVirtualHostNameToFolderMapping("custom.arkuzo.local", item.FolderPath, CoreWebView2HostResourceAccessKind.Allow);
                string url = "https://custom.arkuzo.local/" + item.EntryFile;
                _webView.Navigate(url);
            }
        }

        private void OnNavigationCompleted(object sender, CoreWebView2NavigationCompletedEventArgs e)
        {
            if (!e.IsSuccess || _currentItem == null) return;
            SendAllOptions(_currentItem);
            if (!string.IsNullOrEmpty(_lastTelemetryJson))
            {
                SendTelemetryJson(_lastTelemetryJson);
            }
            PostMessage(new Dictionary<string, object> { { "type", "pause" }, { "paused", _paused } });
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

        public void SetPaused(bool paused)
        {
            if (_paused == paused) return;
            _paused = paused;
            if (PauseStateChanged != null) PauseStateChanged(_paused);

            if (_webView == null) return;

            if (!paused)
            {
                _suspendTimer.Stop();
                if (_suspended)
                {
                    try { _webView.Resume(); } catch { }
                    _suspended = false;
                }
                PostMessage(new Dictionary<string, object> { { "type", "pause" }, { "paused", false } });
                if (!string.IsNullOrEmpty(_lastTelemetryJson)) SendTelemetryJson(_lastTelemetryJson);
            }
            else
            {
                PostMessage(new Dictionary<string, object> { { "type", "pause" }, { "paused", true } });
                _suspendTimer.Stop();
                _suspendTimer.Start();
            }
        }

        private async void OnSuspendTimerTick(object sender, EventArgs e)
        {
            _suspendTimer.Stop();
            if (!_paused || _webView == null || _suspended) return;
            try
            {
                _suspended = await _webView.TrySuspendAsync();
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
