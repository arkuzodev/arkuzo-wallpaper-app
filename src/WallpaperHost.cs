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
using Microsoft.Win32;

namespace Arkuzo
{
    internal sealed partial class WallpaperHost : IDisposable
    {
        private delegate bool EnumWindowsProc(IntPtr hwnd, IntPtr lParam);

        [StructLayout(LayoutKind.Sequential)]
        private struct POINT
        {
            public int X;
            public int Y;
        }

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
        private static extern IntPtr GetParent(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool IsWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool MoveWindow(IntPtr hWnd, int X, int Y, int nWidth, int nHeight, bool bRepaint);

        [DllImport("user32.dll")]
        private static extern bool ScreenToClient(IntPtr hWnd, ref POINT lpPoint);

        [DllImport("user32.dll")]
        private static extern bool RedrawWindow(IntPtr hWnd, IntPtr lprcUpdate, IntPtr hrgnUpdate, uint flags);

        private const uint RDW_INVALIDATE = 0x0001;
        private const uint RDW_UPDATENOW = 0x0100;
        private const uint RDW_ALLCHILDREN = 0x0080;
        private const uint RDW_FRAME = 0x0400;

        private sealed class MonitorSurface
        {
            public string DeviceName;
            public bool IsPrimary;
            public Rectangle Bounds;
            public Form HostForm;
            public CoreWebView2Controller Controller;
            public CoreWebView2 WebView;
            public WallpaperItem Item;      // the theme loaded into it
            public double PixelRatio = 1;  // screen pixels in one of the page's
            public bool Paused;
            public bool Ready;
            public bool Disposed;
            public List<WidgetSession> Widgets = new List<WidgetSession>();
            public bool Limited;           // see ThemeAccess
            public TaskCompletionSource<bool> Covered;      // the page shows the picture of the theme that comes next
            public int ContentAsked;       // when the Widgets page last asked for what this display shows
        }

        private readonly WallpaperStore _store;
        private readonly JavaScriptSerializer _json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };      // what widgets saved can be long
        private readonly Form _marshalForm;
        private readonly System.Windows.Forms.Timer _repaintTimer;
        private int _repaintBurstLeft;
        private readonly Dictionary<string, MonitorSurface> _surfaces = new Dictionary<string, MonitorSurface>(StringComparer.OrdinalIgnoreCase);


        private CoreWebView2Environment _env;
        private IntPtr _workerW;
        private bool _syncingMonitors, _syncAgain;
        private bool _disposed;
        private string _lastTelemetryJson;
        private string _overlayJsCache;

        public CoreWebView2Environment SharedEnvironment { get { return _env; } }
        public Dictionary<string, Rectangle> LatestWidgetBounds { get; private set; }
        // The usual width of each widget at its present size, in screen pixels. Its own width and height are counted in it.
        public readonly Dictionary<string, double> WidgetUnits = new Dictionary<string, double>(StringComparer.OrdinalIgnoreCase);
        public event Action Initialized;
        public event Action DisplayChanged;
        public event Action<Dictionary<string, Rectangle>> WidgetBoundsUpdated;
        public event Action<Dictionary<string, object>> WidgetContent;

        public WallpaperHost(WallpaperStore store)
        {
            _store = store;
            _marshalForm = new Form();
            _marshalForm.ShowInTaskbar = false;
            _marshalForm.FormBorderStyle = FormBorderStyle.None;
            _marshalForm.Size = new Size(1, 1);
            IntPtr h = _marshalForm.Handle; // force handle creation for UI-thread BeginInvoke

            _repaintTimer = new System.Windows.Forms.Timer();
            _repaintTimer.Interval = 220;
            _repaintTimer.Tick += OnRepaintTimerTick;
            LatestWidgetBounds = new Dictionary<string, Rectangle>(StringComparer.OrdinalIgnoreCase);
        }

        internal static Point ComputeClientOrigin(Rectangle monitorBounds, Rectangle parentScreenRect)
        {
            return new Point(monitorBounds.Left - parentScreenRect.Left, monitorBounds.Top - parentScreenRect.Top);
        }

        private void ReadOverlayScripts()
        {
            StringBuilder all = new StringBuilder();
            foreach (string name in new[] { "render-scale.js", "ambient.js", "clock-faces.js", "music.js", "overlay.js" })
            {
                string file = Path.Combine(_store.AppDir, "ui", name);
                try { if (File.Exists(file)) all.Append(File.ReadAllText(file, Encoding.UTF8)).Append('\n'); }
                catch (IOException ex) { Log.Write("Reading " + name, ex); }
            }
            _overlayJsCache = all.ToString();
        }

        public async Task InitializeAsync()
        {
            ReadOverlayScripts();
            _workerW = FindDesktop();
            _env = await CreateEnvironment();
            WatchBrowser(_env);
            SystemEvents.DisplaySettingsChanged += OnDisplaySettingsChanged;
            StartPowerEvents();

            await SyncAndAnnounceAsync();
        }

        // One display that fails must not keep the app window and everything else waiting for the ones that work.
        private async Task SyncAndAnnounceAsync()
        {
            try { await SyncMonitorsAsync(); }
            catch (Exception ex)
            {
                if (_surfaces.Count == 0) throw;
                Log.Write("Starting the displays", ex);
            }
            if (Initialized != null) Initialized();
        }

        // Tests put a window of their own here.
        internal Func<IntPtr> FindDesktop = FindWorkerW;
        internal Func<Task<CoreWebView2Environment>> CreateEnvironment = CreateDefaultEnvironment;

        private static Task<CoreWebView2Environment> CreateDefaultEnvironment()
        {
            string userData = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Arkuzo", "WebView2");
            Directory.CreateDirectory(userData);
            return CoreWebView2Environment.CreateAsync(null, userData, BrowserOptions());
        }

        internal static CoreWebView2EnvironmentOptions BrowserOptions()
        {
            CoreWebView2EnvironmentOptions opts = new CoreWebView2EnvironmentOptions();
            opts.AdditionalBrowserArguments =
                "--host-resolver-rules=\"MAP arkuzo.local ~NOTFOUND, MAP *.arkuzo.local ~NOTFOUND\" " +      // else every frame in a built-in theme (added widgets) waits 2 s for the network to know this name
                "--disable-extensions --disable-background-networking --disable-sync " +
                "--disable-component-update --disable-default-apps " +
                "--disable-backgrounding-occluded-windows --disable-renderer-backgrounding " +
                "--autoplay-policy=no-user-gesture-required " +      // nobody ever clicks a wallpaper, and videos may have sound
                "--disable-features=msWebOOUI,msPdfOOUI,Translate,OptimizationHints,MediaRouter,CalculateNativeWinOcclusion," +
                "HardwareMediaKeyHandling";                          // keeps videos away from the media keys and the music widget

            return opts;
        }

        private static IntPtr FindWorkerW()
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

            return workerw != IntPtr.Zero ? workerw : progman;
        }

        private void PositionSurface(MonitorSurface s)
        {
            if (s == null || s.Disposed || s.HostForm == null || s.HostForm.IsDisposed) return;

            Rectangle b = s.Bounds;
            POINT pt = new POINT { X = b.Left, Y = b.Top };
            if (_workerW != IntPtr.Zero && IsWindow(_workerW))
            {
                if (GetParent(s.HostForm.Handle) != _workerW)
                {
                    SetParent(s.HostForm.Handle, _workerW);
                }
                ScreenToClient(_workerW, ref pt);
            }

            MoveWindow(s.HostForm.Handle, pt.X, pt.Y, b.Width, b.Height, true);
            if (s.Controller != null)
            {
                try
                {
                    s.Controller.Bounds = new Rectangle(0, 0, b.Width, b.Height);
                    s.Controller.NotifyParentWindowPositionChanged();
                }
                catch { }
            }
        }

        public async Task SyncMonitorsAsync()
        {
            if (_disposed || _env == null) return;
            _syncAgain = true;      // displays often change again while the pages for the last change are still being made
            if (_syncingMonitors) return;
            _syncingMonitors = true;
            try
            {
                while (_syncAgain && !_disposed)
                {
                    _syncAgain = false;
                    await SyncOnceAsync();
                }
            }
            finally
            {
                _syncingMonitors = false;
            }
        }

        private async Task SyncOnceAsync()
        {
            if (_workerW == IntPtr.Zero || !IsWindow(_workerW))
            {
                _workerW = FindDesktop();
            }

            List<MonitorArea> screens = MonitorLayout.Current();
            HashSet<string> desired = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            List<MonitorArea> toCreate = new List<MonitorArea>();

            for (int i = 0; i < screens.Count; i++)
            {
                MonitorArea scr = screens[i];
                if (!_store.IsMonitorEnabled(scr.Device)) continue;
                desired.Add(scr.Device);

                MonitorSurface existing;
                if (_surfaces.TryGetValue(scr.Device, out existing))
                {
                    existing.IsPrimary = scr.Primary;
                    existing.Bounds = scr.Bounds;
                    PositionSurface(existing);
                }
                else
                {
                    toCreate.Add(scr);
                }
            }

            List<string> toRemove = new List<string>();
            foreach (string key in _surfaces.Keys)
            {
                if (!desired.Contains(key)) toRemove.Add(key);
            }

            if (toRemove.Count > 0)
            {
                for (int i = 0; i < toRemove.Count; i++)
                {
                    MonitorSurface oldSurf = _surfaces[toRemove[i]];
                    _surfaces.Remove(toRemove[i]);
                    DisposeSurface(oldSurf);
                }
                if (_workerW != IntPtr.Zero && IsWindow(_workerW))
                {
                    RedrawWindow(_workerW, IntPtr.Zero, IntPtr.Zero, RDW_INVALIDATE | RDW_UPDATENOW | RDW_ALLCHILDREN);
                }
            }

            Exception failure = null;
            for (int i = 0; i < toCreate.Count; i++)
            {
                try { await CreateSurfaceAsync(toCreate[i]); }
                catch (Exception ex) { failure = ex; }     // the other displays still get their wallpaper
            }
            if (_disposed) return;

            ApplyPauseStates(true);
            PostOverlay(_store.Overlay);
            ForceDesktopRepaint();
            RequestWidgetBounds();      // the pages only know their place on their own display
            if (DisplayChanged != null) DisplayChanged();
            if (failure != null) throw new InvalidOperationException("A display could not get its wallpaper.", failure);
        }

        private async Task CreateSurfaceAsync(MonitorArea scr)
        {
            if (_disposed || _env == null) return;

            Form f = new Form();
            f.FormBorderStyle = FormBorderStyle.None;
            f.ShowInTaskbar = false;
            f.BackColor = Color.Black;
            f.StartPosition = FormStartPosition.Manual;
            f.Bounds = scr.Bounds;
            f.Show();

            MonitorSurface surf = new MonitorSurface();
            surf.DeviceName = scr.Device;
            surf.IsPrimary = scr.Primary;
            surf.Bounds = scr.Bounds;
            surf.HostForm = f;
            PositionSurface(surf);
            try { await FillSurfaceAsync(surf, scr); }
            catch
            {
                _surfaces.Remove(scr.Device);
                DisposeSurface(surf);       // or a black window would stay on the desktop
                throw;
            }
        }

        private async Task FillSurfaceAsync(MonitorSurface surf, MonitorArea scr)
        {
            Form f = surf.HostForm;
            CoreWebView2Controller ctrl = await _env.CreateCoreWebView2ControllerAsync(f.Handle);
            if (_disposed || !_store.IsMonitorEnabled(scr.Device))
            {
                try { ctrl.Close(); } catch { }
                try { f.Close(); f.Dispose(); } catch { }
                return;
            }
            surf.Controller = ctrl;

            ctrl.DefaultBackgroundColor = Color.Black;
            ctrl.Bounds = new Rectangle(0, 0, scr.Bounds.Width, scr.Bounds.Height);
            ctrl.IsVisible = true;

            CoreWebView2 web = ctrl.CoreWebView2;
            web.Settings.AreDevToolsEnabled = false;
            web.Settings.AreDefaultContextMenusEnabled = false;
            web.Settings.IsStatusBarEnabled = false;
            web.Settings.IsZoomControlEnabled = false;

            if (Directory.Exists(_store.BuiltInRoot))
            {
                web.SetVirtualHostNameToFolderMapping("arkuzo.local", _store.BuiltInRoot, CoreWebView2HostResourceAccessKind.Allow);
            }
            string uiDir = Path.Combine(_store.AppDir, "ui");
            if (Directory.Exists(uiDir))
            {
                web.SetVirtualHostNameToFolderMapping("arkuzo-ui.local", uiDir, CoreWebView2HostResourceAccessKind.Allow);
            }

            await web.AddScriptToExecuteOnDocumentCreatedAsync(ThemeAccess.Script + BuildBridgeScript());
            await OwnWidgetPages.Prepare(web, _store, false);
            surf.Widgets = WidgetSession.Watch(web, _store);
            if (!string.IsNullOrEmpty(_overlayJsCache))
            {
                await web.AddScriptToExecuteOnDocumentCreatedAsync(_overlayJsCache);
            }

            web.WebMessageReceived += delegate(object s, CoreWebView2WebMessageReceivedEventArgs e)
            {
                OnWallpaperWebMessage(surf, e);
            };
            web.NavigationCompleted += delegate(object s, CoreWebView2NavigationCompletedEventArgs e)
            {
                OnSurfaceNavigationCompleted(surf, e);
            };

            web.ProcessFailed += delegate(object s, CoreWebView2ProcessFailedEventArgs e) { OnPageFailed(surf, e); };

            surf.WebView = web;
            GuardPage(surf);
            surf.Paused = ShouldPause(scr.Device);
            _surfaces[scr.Device] = surf;

            WallpaperItem item = _store.GetForMonitor(scr.Device);
            if (item != null)
            {
                NavigateSurface(surf, item, "?v=" + unchecked((uint)Environment.TickCount).ToString());
            }
            else ShowNothing(surf);
        }

        private void DisposeSurface(MonitorSurface s)
        {
            if (s == null || s.Disposed) return;
            s.Disposed = true;
            foreach (WidgetSession w in s.Widgets) w.End();      // a page that is closed as a whole does not tell its frames
            try
            {
                if (s.Controller != null) s.Controller.Close();
            }
            catch { }
            try
            {
                if (s.HostForm != null && !s.HostForm.IsDisposed)
                {
                    s.HostForm.Close();
                    s.HostForm.Dispose();
                }
            }
            catch { }
        }

        public async Task SetMonitorEnabledAsync(string deviceName, bool enabled)
        {
            _store.SetMonitorEnabled(deviceName, enabled);
            await SyncMonitorsAsync();
        }

        public List<Dictionary<string, object>> GetMonitorStatusList()
        {
            List<MonitorArea> ordered = MonitorLayout.Current();
            ordered.Sort(delegate(MonitorArea a, MonitorArea b)
            {
                if (a.Primary != b.Primary) return a.Primary ? -1 : 1;
                int cmpX = a.Bounds.Left.CompareTo(b.Bounds.Left);
                return cmpX != 0 ? cmpX : a.Bounds.Top.CompareTo(b.Bounds.Top);
            });

            List<Dictionary<string, object>> list = new List<Dictionary<string, object>>();
            for (int i = 0; i < ordered.Count; i++)
            {
                MonitorArea scr = ordered[i];
                bool enabled = _store.IsMonitorEnabled(scr.Device);
                MonitorSurface surf;
                bool paused = !enabled || (_surfaces.TryGetValue(scr.Device, out surf) && surf.Paused);
                WallpaperItem theme = _store.GetForMonitor(scr.Device);

                Dictionary<string, object> d = new Dictionary<string, object>();
                d["device"] = scr.Device;
                d["label"] = "Display " + (i + 1);
                d["isPrimary"] = scr.Primary;
                d["width"] = scr.Bounds.Width;
                d["height"] = scr.Bounds.Height;
                d["x"] = scr.Bounds.X;
                d["y"] = scr.Bounds.Y;
                d["enabled"] = enabled;
                d["paused"] = paused;
                d["theme"] = theme != null ? theme.Id : "";
                d["ownTheme"] = _store.GetOwnTheme(scr.Device) != null;
                list.Add(d);
            }
            return list;
        }

        private void OnDisplaySettingsChanged(object sender, EventArgs e)
        {
            if (_disposed || _marshalForm.IsDisposed) return;
            try
            {
                _marshalForm.BeginInvoke(new Action(async delegate
                {
                    try { await SyncMonitorsAsync(); }
                    catch (Exception ex) { Log.Write("Display change", ex); }
                }));
            }
            catch { }
        }

        internal static string BuildBridgeScript()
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
          if (pictureDue) pictureDue();
          if (!drawn) look();
          if (renderedFrames <= 3 && window.chrome && window.chrome.webview) {
            try { window.chrome.webview.postMessage({ type: 'firstFrame' }); } catch (e) {}
          }
        });
        nativeRafMap[fakeId] = realId;
        return fakeId;
      }
      var heldId = nextFakeId--;
      // A theme that asks from a timer would pile up a frame per tick for as long as it is covered.
      if (pausedQueue.length < 200) pausedQueue.push({ id: heldId, cb: cb });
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

  // CSS animations keep the graphics card busy behind a fullscreen window as well. A page that just loaded gets a moment to appear.
  var frozen = [], freezeTimer = 0;
  function freeze() {
    var widgets = document.getElementById('arkuzo-global-overlay-host');
    [document, widgets && widgets.shadowRoot].forEach(function(scope) {
      if (scope && scope.getAnimations) scope.getAnimations().forEach(function(a) {
        if (a.playState === 'running') { a.pause(); frozen.push(a); }
      });
    });
  }
  function holdAnimations(hold) {
    clearTimeout(freezeTimer);
    if (hold) freezeTimer = setTimeout(freeze, Math.max(0, 2000 - performance.now()));
    else frozen.splice(0).forEach(function(a) { if (a.playState === 'paused') a.play(); });
  }

  // A still of the wallpaper without the widgets. WebGL can only be read right after it was drawn, so this waits for a frame.
  var webgl = new WeakSet(), getContext = HTMLCanvasElement.prototype.getContext, pictureDue = null;
  HTMLCanvasElement.prototype.getContext = function(kind) {
    var c = getContext.apply(this, arguments);
    if (c && /webgl/.test(kind)) webgl.add(this);
    return c;
  };
  function drawPicture() {
    var w = 960, h = Math.round(w * innerHeight / innerWidth), k = w / innerWidth, waiting = false;
    var c = document.createElement('canvas'), tiny = document.createElement('canvas');
    c.width = w; c.height = h; tiny.width = 16; tiny.height = 9;
    var g = c.getContext('2d'), t = tiny.getContext('2d', { willReadFrequently: true });
    function empty(source) {
      t.clearRect(0, 0, 16, 9);
      t.drawImage(source, 0, 0, 16, 9);
      return !t.getImageData(0, 0, 16, 9).data.some(function(v, i) { return v && i % 4 !== 3; });
    }
    g.imageSmoothingQuality = 'high';
    g.fillStyle = '#000';
    g.fillRect(0, 0, w, h);
    document.querySelectorAll('canvas,img,video').forEach(function(el) {
      var r = el.getBoundingClientRect(), s = getComputedStyle(el);
      var iw = el.videoWidth || el.naturalWidth || el.width, ih = el.videoHeight || el.naturalHeight || el.height;
      if (!r.width || !r.height || !iw || !ih || s.visibility === 'hidden') return;
      if (webgl.has(el) && (el.getAnimations().length || empty(el))) { waiting = true; return; }
      var x = iw, y = ih, fit = s.objectFit;
      if (fit === 'cover' || fit === 'contain') {
        var z = Math[fit === 'cover' ? 'max' : 'min'](r.width / iw, r.height / ih);
        x *= z; y *= z;
      } else if (fit !== 'none') { x = r.width; y = r.height; }
      g.save();
      g.beginPath();
      g.rect(r.left * k, r.top * k, r.width * k, r.height * k);
      g.clip();
      g.globalAlpha = Number(s.opacity);
      g.drawImage(el, (r.left + (r.width - x) / 2) * k, (r.top + (r.height - y) / 2) * k, x * k, y * k);
      g.restore();
    });
    return waiting || empty(c) ? '' : c.toDataURL('image/jpeg', .85);
  }
  function picture(done) {
    if (pictureDue) return;
    function attempt(last) {
      var url = '';
      try { url = drawPicture(); } catch (e) { last = true; }     // a picture from another site cannot be read
      if (!url && !last) return;
      clearTimeout(timer);
      pictureDue = null;
      done(url);
    }
    var timer = setTimeout(attempt, 1500, true);
    pictureDue = attempt;
    attempt();
  }

  // A change is seen at once: the picture of the new theme lies over the old page, then over the new one until that has drawn.
  // A page that opens paused gets a moment below its picture, so that it stops with the light and weather of now.
  var widget = /^widget(s|-frame)\.arkuzo\.local$/.test(location.hostname);      // the page of a user's widget: small, so it stops at once
  var cover = null, drawn = widget, pauseKnown = false, pauseDue = false, settling = 0, looks = document.createElement('canvas');
  function showCover(url) {
    var old = cover;
    cover = new CSSStyleSheet();
    cover.replaceSync('html::after{content:\'\';position:fixed;inset:0;z-index:2147483646;pointer-events:none;background:url(' + JSON.stringify(url) + ') center/cover;transition:opacity .35s}');
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter(function(s) { return s !== old; }).concat(cover);
  }
  function dropCover() {
    var s = cover;
    if (!s) return;
    cover = null;
    s.cssRules[0].style.opacity = 0;
    setTimeout(function() { document.adoptedStyleSheets = document.adoptedStyleSheets.filter(function(x) { return x !== s; }); }, 400);
  }
  // Has the theme itself drawn? WebGL can only be read right after a frame, so the frames ask as well.
  function look() {
    if (drawn || !document.body) return;
    var all = [].filter.call(document.querySelectorAll('canvas,video'), function(el) { return el.clientWidth * el.clientHeight > innerWidth * innerHeight / 4; });
    if (!all.length ? document.readyState === 'complete' && performance.now() > 600 : all.some(function(el) {
      var s = getComputedStyle(el), g;
      if (s.visibility === 'hidden' || s.opacity < .95 || el.getAnimations().length) return false;
      if (el.tagName === 'VIDEO') return el.readyState > 1;
      try {
        looks.width = 16; looks.height = 9;
        g = looks.getContext('2d', { willReadFrequently: true });
        g.drawImage(el, 0, 0, 16, 9);
        return g.getImageData(0, 0, 16, 9).data.some(function(v, i) { return v > 3 && i % 4 !== 3; });
      } catch (e) { return true; }
    })) {
      drawn = true;
      clearInterval(looking);
      if (pauseDue) settling = setTimeout(settle, 6000);
      reveal();
    }
  }
  function reveal() { if (drawn && pauseKnown && !pauseDue) dropCover(); }
  function settle() {
    drawn = true;
    clearInterval(looking);
    if (pauseDue) setPaused(true, true);
    dropCover();
  }
  var looking = widget ? 0 : setInterval(look, 100);
  setTimeout(settle, 12000);
  if (window === window.top) {
    var coverUrl = /[?&]arkuzoCover=([^&]+)/.exec(location.search);
    if (coverUrl) showCover(decodeURIComponent(coverUrl[1]));
  }

  function setPaused(value, now) {
    pauseDue = value && !now && (!pauseKnown || pauseDue || !drawn);
    pauseKnown = true;
    clearTimeout(settling);
    if (pauseDue && drawn) settling = setTimeout(settle, 6000);
    reveal();
    if (pauseDue) return;
    var wasPaused = lastPaused;
    lastPaused = value;
    holdAnimations(lastPaused);
    scheduleColors();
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
  }

  function fire(arr, arg) {
    for (var i = 0; i < arr.length; i++) {
      try { arr[i](arg); } catch (e) {}
    }
  }

  // Animated options are stored once. Themes only receive standard hex strings.
  // A single clock serves all enabled colors, including imported Octos themes.
  var cycles = new Map();
  var colorTimer = 0;
  function colorAt(base, now) {
    var rgb = parseInt(base.slice(1),16);
    var r = rgb >> 16, g = (rgb >> 8) & 255, b = rgb & 255;
    var top = Math.max(r,g,b), d = top - Math.min(r,g,b);
    var phase = !d ? 0 : top === r ? (g-b)/d : top === g ? 2+(b-r)/d : 4+(r-g)/d;
    var hue = (phase + 6 + now % 18000 / 3000) % 6;
    // Keep dark accents dark, but give neutral swatches a visible spectrum.
    var value = top || 255, chroma = Math.max(d, value * .84);
    function channel(offset) {
      var k = (offset + hue) % 6;
      return Math.round(value - chroma * Math.max(0, Math.min(k,4-k,1)));
    }
    return '#' + ((channel(5)<<16) | (channel(3)<<8) | channel(1)).toString(16).padStart(6,'0');
  }
  function resolveColor(id, value) {
    if (value && /^#[0-9a-f]{6}$/i.test(value.arkuzoRainbow)) {
      cycles.set(id, value.arkuzoRainbow);
      return colorAt(value.arkuzoRainbow, Date.now());
    }
    cycles.delete(id);
    return value;
  }
  function scheduleColors() {
    clearTimeout(colorTimer);
    colorTimer = 0;
    if (cycles.size && !lastPaused && !document.hidden)
      colorTimer = setTimeout(tickColors, lastIdle ? 1000/24 : 1000/30);
  }
  function tickColors() {
    if (lastPaused || document.hidden) return;
    var now = Date.now();
    cycles.forEach(function(base, id) {
      var hex = colorAt(base, now);
      if (opts[id].value === hex) return;
      opts[id].value = hex;
      fire(optListeners.change, {id:id, value:hex});
    });
    scheduleColors();
  }
  document.addEventListener('visibilitychange', scheduleColors);

  window.arkuzo = {
    onTelemetry: function(fn) { if (typeof fn === 'function') { pcListeners.push(fn); if (lastPc) fn(lastPc); } },
    onAudio: function(fn) { if (typeof fn === 'function') { audioListeners.push(fn); } },
    onOverlay: function(fn) { if (typeof fn === 'function') { overlayListeners.push(fn); if (lastOverlay) fn(lastOverlay); } },
    onPause: function(fn) { if (typeof fn === 'function') { pauseListeners.push(fn); fn(lastPaused); } },
    onIdle: function(fn) { if (typeof fn === 'function') { idleListeners.push(fn); fn(lastIdle); } },
    getOptions: function() { return opts; },
    picture: picture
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

  // A widget is told everything by the page around it.
  var source = widget ? window : window.chrome && window.chrome.webview;
  if (source) {
    source.addEventListener('message', function(ev) {
      var m = ev.data;
      if (!m || !m.type || widget && ev.source !== parent) return;
      if (m.type === 'options' && m.data) {
        cycles.clear();
        opts = m.data;
        for (var k in opts) {
          if (Object.prototype.hasOwnProperty.call(opts, k)) {
            opts[k].value = resolveColor(k, opts[k].value);
            fire(optListeners.load, { id: k, value: opts[k].value });
          }
        }
        scheduleColors();
      } else if (m.type === 'option') {
        if (!opts[m.id]) opts[m.id] = {};
        m.value = resolveColor(m.id, m.value);
        opts[m.id].value = m.value;
        scheduleColors();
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
        setPaused(!!m.paused);
      } else if (m.type === 'cover') {
        var next = new Image(), said = false, tell = function() {
          if (said) return;
          said = true;
          window.chrome.webview.postMessage({ type: 'covered' });
        };
        next.onload = function() {
          showCover(m.url);
          setTimeout(tell, 60);
          if (origRAF) origRAF(function() { origRAF(tell); });
        };
        next.onerror = tell;
        next.src = m.url;
      } else if (m.type === 'idle') {
        lastIdle = !!m.idle;
        scheduleColors();
        fire(idleListeners, lastIdle);
      }
    });
  }
})();";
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
            return hash.ToString("x8") + ".arkuzo.local";
        }

        private void NavigateSurface(MonitorSurface s, WallpaperItem item, string bust)
        {
            if (s == null || s.Disposed || s.WebView == null || item == null) return;
            s.Ready = false;
            s.Item = item;
            if (!s.HostForm.Visible) s.HostForm.Visible = true;
            bust += ScaleQuery();
            bool limited = ThemeAccess.IsImported(item) && !_store.InternetThemes.Contains(item.Id);
            LimitPage(s, limited);
            s.WebView.IsMuted = s.Paused;       // a page that opens paused still runs for a moment
            string folder = "https://arkuzo.local/" + Uri.EscapeDataString(item.Id) + "/";
            if (!item.IsBuiltIn)
            {
                string hostName = (limited || item.IsWorkshop ? "wp-" : "web-") + GetFolderHostName(item.FolderPath);
                s.WebView.SetVirtualHostNameToFolderMapping(hostName, item.FolderPath, CoreWebView2HostResourceAccessKind.Allow);
                folder = "https://" + hostName + "/";
            }
            string picture = string.IsNullOrEmpty(item.ImageFile) || Path.GetDirectoryName(item.ImageFile) != item.FolderPath.TrimEnd('\\') ? null
                : folder + Uri.EscapeDataString(Path.GetFileName(item.ImageFile)) + "?v=" + File.GetLastWriteTimeUtc(item.ImageFile).Ticks;
            Open(s, item, folder + item.EntryFile + bust + (picture == null ? "" : "&arkuzoCover=" + Uri.EscapeDataString(picture)), picture);
        }

        private async void Open(MonitorSurface s, WallpaperItem item, string url, string picture)
        {
            try
            {
                if (picture != null)
                {
                    TaskCompletionSource<bool> covered = s.Covered = new TaskCompletionSource<bool>();
                    PostToSurface(s, new Dictionary<string, object> { { "type", "cover" }, { "url", picture } });
                    await Task.WhenAny(covered.Task, Task.Delay(250));      // a page that is still opening does not answer
                }
                await ForgetFiles(s.WebView);
                if (!_disposed && !s.Disposed && s.WebView != null && IsSameTheme(s.Item, item)) s.WebView.Navigate(url);
            }
            catch (Exception ex) { Log.Write("Opening a theme", ex); }
        }

        // The browser keeps scripts for hours. After a theme was replaced, its old script would draw the new pictures.
        internal static async Task ForgetFiles(CoreWebView2 web)
        {
            try { await web.CallDevToolsProtocolMethodAsync("Network.clearBrowserCache", "{}"); }
            catch (Exception ex) { Log.Write("Emptying the browser cache", ex); }
        }

        private void OnSurfaceNavigationCompleted(MonitorSurface s, CoreWebView2NavigationCompletedEventArgs e)
        {
            if (!e.IsSuccess || s.Item == null || s.Disposed) return;
            s.Ready = true;
            SendRenderScale(s);
            SendAllOptionsToSurface(s, s.Item);
            if (_store.Overlay != null)
            {
                PostToSurface(s, new Dictionary<string, object> { { "type", "overlay" }, { "data", OverlayFor(s, _store.Overlay) } });
            }
            if (!string.IsNullOrEmpty(_lastTelemetryJson) && !s.Paused)
            {
                try { s.WebView.PostWebMessageAsJson("{\"type\":\"pc\",\"data\":" + _lastTelemetryJson + "}"); } catch { }
            }
            PostToSurface(s, new Dictionary<string, object> { { "type", "pause" }, { "paused", s.Paused } });
            PostToSurface(s, new Dictionary<string, object> { { "type", "idle" }, { "idle", _idle } });
            ForceDesktopRepaint();
            _repaintBurstLeft = 4;
            _repaintTimer.Stop();
            _repaintTimer.Start();
        }

        private void SendAllOptionsToSurface(MonitorSurface s, WallpaperItem item)
        {
            if (s == null || s.Disposed || s.WebView == null || item == null) return;
            Dictionary<string, object> effective = _store.GetEffectiveOptions(item);
            Dictionary<string, object> wrapped = new Dictionary<string, object>();
            foreach (KeyValuePair<string, object> kv in effective)
            {
                Dictionary<string, object> entry = new Dictionary<string, object>();
                entry["value"] = kv.Value;
                wrapped[kv.Key] = entry;
            }
            PostToSurface(s, new Dictionary<string, object> { { "type", "options" }, { "data", wrapped } });
        }

        public void SendSingleOption(string themeId, string id, object value)
        {
            ForceDesktopRepaint();
            foreach (MonitorSurface s in _surfaces.Values)
            {
                if (s.Item == null || !string.Equals(s.Item.Id, themeId, StringComparison.OrdinalIgnoreCase)) continue;
                PostToSurface(s, new Dictionary<string, object> { { "type", "option" }, { "id", id }, { "value", _store.Limits.Apply(id, value) } });
            }
        }

        public void SendTelemetryJson(string rawPcJson)
        {
            _lastTelemetryJson = rawPcJson;
            if (_disposed || _marshalForm.IsDisposed) return;
            try
            {
                if (_marshalForm.InvokeRequired)
                {
                    _marshalForm.BeginInvoke(new Action<string>(SendTelemetryJson), rawPcJson);
                    return;
                }
                string payload = "{\"type\":\"pc\",\"data\":" + rawPcJson + "}";
                foreach (MonitorSurface s in _surfaces.Values)
                {
                    if (!s.Disposed && s.WebView != null && !s.Paused)
                    {
                        try { s.WebView.PostWebMessageAsJson(payload); } catch { }
                    }
                }
            }
            catch { }
        }

        /// <summary>Widgets that are away at the moment, like the player without music, show themselves while they are arranged.</summary>
        public void SetArranging(bool on)
        {
            PostAll(new Dictionary<string, object> { { "type", "arranging" }, { "on", on } });
        }

        public void RequestWidgetBounds()
        {
            PostAll(new Dictionary<string, object> { { "type", "requestBounds" } });
        }

        /// <summary>Asks a display for the readings in its widgets, and for a still of its wallpaper. WidgetContent brings the answers.</summary>
        public void RequestWidgetContent(string device, bool picture, int cover)
        {
            MonitorSurface s;
            if (!_surfaces.TryGetValue(device, out s) || !s.Ready) return;
            s.ContentAsked = Environment.TickCount | 1;
            PostToSurface(s, new { type = "requestContent", picture = picture, cover = cover });
        }

        public List<MonitorArea> GetMonitorAreas()
        {
            List<MonitorArea> areas = MonitorLayout.Current();
            foreach (MonitorArea a in areas) a.HasWallpaper = _surfaces.ContainsKey(a.Device);
            return areas;
        }

        public Rectangle GetWidgetMonitorBounds(string key)
        {
            MonitorSurface s = GetWidgetSurface(key);
            return s != null ? s.Bounds : Screen.PrimaryScreen.Bounds;
        }

        private MonitorSurface GetWidgetSurface(string key)
        {
            object device;
            MonitorSurface s;
            if (_store.Overlay.TryGetValue(key + "Monitor", out device) && device != null &&
                _surfaces.TryGetValue(Convert.ToString(device), out s) && !s.Disposed)
            {
                return s;
            }
            return GetPrimarySurface();
        }

        // Every surface runs the overlay, but each widget is only switched on for the monitor it lives on.
        private Dictionary<string, object> OverlayFor(MonitorSurface s, Dictionary<string, object> overlay)
        {
            Dictionary<string, object> copy = new Dictionary<string, object>(overlay, StringComparer.OrdinalIgnoreCase);
            foreach (string key in _store.WidgetKeys())
            {
                if (GetWidgetSurface(key) != s) copy["show" + char.ToUpperInvariant(key[0]) + key.Substring(1)] = false;
            }
            // Our own themes show the weather of this place too. Imported ones only get it with the widget, which lives in their page.
            if (ThemeAccess.IsImported(s.Item) && (GetWidgetSurface("weather") != s || !_store.IsWidgetOn("weather"))) copy["weatherLocation"] = "";
            if (GetWidgetSurface("profiles") == s && _store.IsWidgetOn("profiles")) copy["profiles"] = ProfileNames();
            List<object> own = new List<object>();
            foreach (OwnWidget w in _store.OwnWidgets) if (_store.IsWidgetOn(w.Key) && GetWidgetSurface(w.Key) == s) own.Add(_store.DescribeWidget(w));
            copy["own"] = own;
            copy["language"] = Lang.Current;
            // The widgets take their accent from the theme's picture, which lies next to its page.
            WallpaperItem item = s.Item;
            if (item != null && !string.IsNullOrEmpty(item.ImageFile) && Path.GetDirectoryName(item.ImageFile) == item.FolderPath)
                copy["picture"] = Uri.EscapeDataString(Path.GetFileName(item.ImageFile));
            return copy;
        }

        private void PostOverlay(Dictionary<string, object> overlay)
        {
            foreach (MonitorSurface s in _surfaces.Values)
            {
                PostToSurface(s, new Dictionary<string, object> { { "type", "overlay" }, { "data", OverlayFor(s, overlay) } });
            }
            SyncProfileInput();
            SyncWidgetInput();
        }

        private MonitorSurface GetPrimarySurface()
        {
            foreach (MonitorSurface s in _surfaces.Values)
            {
                if (s.IsPrimary && !s.Disposed) return s;
            }
            foreach (MonitorSurface s in _surfaces.Values)
            {
                if (!s.Disposed) return s;
            }
            return null;
        }

        private void OnWallpaperWebMessage(MonitorSurface surf, CoreWebView2WebMessageReceivedEventArgs e)
        {
            if (surf.Disposed) return;
            try
            {
                Dictionary<string, object> msg = _json.Deserialize<Dictionary<string, object>>(e.WebMessageAsJson);
                if (msg == null || !msg.ContainsKey("type")) return;
                string msgType = Convert.ToString(msg["type"]);
                if (msgType == "firstFrame") { ForceDesktopRepaint(); return; }
                if (msgType == "covered") { if (surf.Covered != null) surf.Covered.TrySetResult(true); ForceDesktopRepaint(); return; }
                if (msgType == "musicPoll" || msgType == "musicCommand")
                {
                    HandleMusic(surf, msgType, msg);
                    return;
                }
                if (msgType == "useProfile")
                {
                    PickProfile(surf, Convert.ToString(msg["name"]));
                    return;
                }
                if (msgType == "ownWidgetOpen") { OpenFromWidget(surf, msg); return; }
                if (msgType == "ownWidgetEdit") { EditInWidget(surf, msg); return; }
                if (msgType == "ownWidgetSave")
                {
                    SaveOwnWidget(surf, msg);
                    return;
                }
                if (msgType == "widgetContent" || msgType == "widgetPicture")
                {
                    if (!surf.Ready || surf.ContentAsked == 0 || unchecked(Environment.TickCount - surf.ContentAsked) > 3000 || WidgetContent == null) return;
                    msg["device"] = surf.DeviceName;
                    msg["theme"] = surf.Item.Id;
                    WidgetContent(msg);
                    return;
                }
                if (msgType != "widgetBounds") return;

                Dictionary<string, object> rawBounds = msg.ContainsKey("bounds") ? msg["bounds"] as Dictionary<string, object> : null;
                if (rawBounds == null) return;

                // The page reports CSS pixels relative to its own monitor; everything native works in screen pixels.
                double dpr = msg.ContainsKey("dpr") ? Convert.ToDouble(msg["dpr"]) : 1.0;
                if (dpr > 0) surf.PixelRatio = dpr;
                Dictionary<string, Rectangle> parsed = new Dictionary<string, Rectangle>(LatestWidgetBounds, StringComparer.OrdinalIgnoreCase);
                foreach (string k in _store.WidgetKeys())
                {
                    if (GetWidgetSurface(k) != surf) continue;
                    parsed.Remove(k);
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
                        WidgetUnits[k] = r.ContainsKey("unit") ? Convert.ToDouble(r["unit"]) * dpr : 0;
                        parsed[k] = new Rectangle(
                            surf.Bounds.X + (int)Math.Round(x * dpr), surf.Bounds.Y + (int)Math.Round(y * dpr),
                            (int)Math.Round(w * dpr), (int)Math.Round(h * dpr));
                        object[] page = r.ContainsKey("page") ? ((System.Collections.ArrayList)r["page"]).ToArray() : null;
                        if (page != null && page.Length == 4)
                            _widgetPages[k] = new Rectangle(surf.Bounds.X + (int)Math.Round(Convert.ToDouble(page[0]) * dpr), surf.Bounds.Y + (int)Math.Round(Convert.ToDouble(page[1]) * dpr),
                                (int)Math.Round(Convert.ToDouble(page[2]) * dpr), (int)Math.Round(Convert.ToDouble(page[3]) * dpr));
                    }
                }

                LatestWidgetBounds = parsed;
                SyncWidgetInput();      // the page is there now, also after a change of theme
                if (WidgetBoundsUpdated != null) WidgetBoundsUpdated(parsed);
            }
            catch (Exception ex) { Log.Write("Message from a theme", ex); }
        }

        public void SendOverlayConfig(Dictionary<string, object> overlay)
        {
            if (overlay == null) return;
            ForceDesktopRepaint();
            PostOverlay(overlay);
        }

        public void SendAudioJson(string rawAudioJson)
        {
            if (_disposed || _marshalForm.IsDisposed) return;
            try
            {
                if (_marshalForm.InvokeRequired)
                {
                    _marshalForm.BeginInvoke(new Action<string>(SendAudioJson), rawAudioJson);
                    return;
                }
                string payload = "{\"type\":\"audio\",\"data\":" + rawAudioJson + "}";
                foreach (MonitorSurface s in _surfaces.Values)
                {
                    if (!s.Disposed && s.WebView != null && !s.Paused && _store.NeedsSound(s.Item))
                    {
                        try { s.WebView.PostWebMessageAsJson(payload); } catch { }
                    }
                    if (!s.Disposed && !s.Paused) foreach (WidgetSession w in s.Widgets) w.Hear(rawAudioJson);
                }
            }
            catch { }
        }

        private void OnRepaintTimerTick(object sender, EventArgs e)
        {
            ForceDesktopRepaint();
            if (--_repaintBurstLeft <= 0) _repaintTimer.Stop();
        }

        private void ForceDesktopRepaint()
        {
            try
            {
                foreach (MonitorSurface s in _surfaces.Values)
                {
                    if (s.Disposed) continue;
                    if (s.Controller != null)
                    {
                        if (!s.Controller.IsVisible) s.Controller.IsVisible = true;
                        s.Controller.NotifyParentWindowPositionChanged();
                    }
                    if (s.HostForm != null && !s.HostForm.IsDisposed)
                    {
                        s.HostForm.Invalidate(true);
                        s.HostForm.Update();
                        RedrawWindow(s.HostForm.Handle, IntPtr.Zero, IntPtr.Zero, RDW_INVALIDATE | RDW_UPDATENOW | RDW_ALLCHILDREN | RDW_FRAME);
                    }
                }
                if (_workerW != IntPtr.Zero && IsWindow(_workerW))
                {
                    RedrawWindow(_workerW, IntPtr.Zero, IntPtr.Zero, RDW_INVALIDATE | RDW_UPDATENOW | RDW_ALLCHILDREN);
                }
            }
            catch { }
        }

        private void PostAll(object payload)
        {
            string json = _json.Serialize(payload);
            PostRawAll(json);
        }

        private void PostRawAll(string json)
        {
            if (_disposed || _marshalForm.IsDisposed) return;
            try
            {
                if (_marshalForm.InvokeRequired)
                {
                    _marshalForm.BeginInvoke(new Action<string>(PostRawAll), json);
                    return;
                }
                foreach (MonitorSurface s in _surfaces.Values)
                {
                    if (!s.Disposed && s.WebView != null)
                    {
                        try { s.WebView.PostWebMessageAsJson(json); } catch { }
                    }
                }
            }
            catch { }
        }

        private void PostToSurface(MonitorSurface s, object payload)
        {
            if (s == null || s.Disposed || s.WebView == null || _disposed || _marshalForm.IsDisposed) return;
            try
            {
                string json = _json.Serialize(payload);
                if (_marshalForm.InvokeRequired)
                {
                    _marshalForm.BeginInvoke(new Action(delegate
                    {
                        if (!s.Disposed && s.WebView != null)
                        {
                            try { s.WebView.PostWebMessageAsJson(json); } catch { }
                        }
                    }));
                    return;
                }
                s.WebView.PostWebMessageAsJson(json);
            }
            catch { }
        }

        public void Dispose()
        {
            _disposed = true;
            _musicInput.Dispose();
            _profileInput.Dispose();
            _widgetInput.Dispose();
            _calendarTimer.Dispose();
            if (_editor != null) _editor.Close();
            if (_catcher != null) _catcher.Dispose();
            try { SystemEvents.DisplaySettingsChanged -= OnDisplaySettingsChanged; } catch { }
            try { SystemEvents.PowerModeChanged -= OnPowerModeChanged; } catch { }
            _repaintTimer.Stop();
            _repaintTimer.Dispose();
            foreach (MonitorSurface s in _surfaces.Values)
            {
                DisposeSurface(s);
            }
            _surfaces.Clear();
            try
            {
                if (!_marshalForm.IsDisposed) _marshalForm.Dispose();
            }
            catch { }
        }
    }
}
