using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

namespace Arkuzo
{
    internal sealed class ManagerForm : Form
    {
        [StructLayout(LayoutKind.Sequential)]
        private struct MARGINS
        {
            public int cxLeftWidth;
            public int cxRightWidth;
            public int cyTopHeight;
            public int cyBottomHeight;
        }

        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);

        [DllImport("dwmapi.dll")]
        private static extern int DwmExtendFrameIntoClientArea(IntPtr hWnd, ref MARGINS pMarInset);

        [DllImport("user32.dll")]
        private static extern bool ReleaseCapture();

        [DllImport("user32.dll")]
        private static extern IntPtr SendMessage(IntPtr hWnd, int Msg, int wParam, int lParam);

        private const int WM_NCLBUTTONDOWN = 0x00A1;
        private const int HTCAPTION = 0x0002;
        private const uint WM_SHOW_ARKUZO = 0x8001;
        private const uint MSGFLT_ALLOW = 1;

        [DllImport("user32.dll")]
        private static extern bool ChangeWindowMessageFilterEx(IntPtr hWnd, uint message, uint action, IntPtr changeInfo);

        private readonly WallpaperStore _store;
        private readonly WallpaperHost _host;
        private readonly SystemTelemetry _telemetry;
        private readonly AudioCapture _audio;
        private readonly FullscreenWatcher _watcher;
        private readonly WindowWidgetManager _winWidgets;
        private readonly NotifyIcon _tray;
        private readonly ContextMenuStrip _trayMenu;
        private readonly JavaScriptSerializer _json = new JavaScriptSerializer();
        private readonly bool _startMinimized;
        private readonly bool _noUpdate;
        private readonly System.Windows.Forms.Timer _updateTimer;

        private CoreWebView2Controller _uiController;
        private CoreWebView2 _uiWeb;
        private bool _uiAttaching;
        private bool _manualPause;
        private bool _allowClose;
        private UpdateInfo _pendingUpdate;
        private string _dismissedPopupVersion;
        private bool _checkingUpdate;

        public ManagerForm(WallpaperStore store, bool startMinimized, bool noUpdate)
        {
            _store = store;
            _startMinimized = startMinimized;
            _noUpdate = noUpdate;

            Text = "Arkuzo";
            FormBorderStyle = FormBorderStyle.None;
            Size = new Size(1040, 640);
            MinimumSize = new Size(880, 560);
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = Color.FromArgb(14, 17, 24);
            DoubleBuffered = true;

            string icoPath = Path.Combine(_store.AppDir, "assets", "arkuzo.ico");
            if (File.Exists(icoPath))
            {
                try { Icon = new Icon(icoPath); } catch { }
            }

            _host = new WallpaperHost(_store);
            _telemetry = new SystemTelemetry();
            _audio = new AudioCapture();
            _watcher = new FullscreenWatcher();
            _watcher.Enabled = _store.AutoPause;
            _winWidgets = new WindowWidgetManager(_store, this);
            _watcher.IgnoreWindowPredicate = delegate(IntPtr h) { return _winWidgets.IsPinnedWindow(h); };

            _telemetry.TelemetryReady += delegate(string json) { _host.SendTelemetryJson(json); };
            _audio.AudioReady += delegate(string json) { _host.SendAudioJson(json); };
            _watcher.MonitorCoverStatesChanged += delegate(Dictionary<string, bool> states)
            {
                if (_store.AutoPause && !_manualPause)
                {
                    _host.SetMonitorCoverStates(states);
                }
            };
            _watcher.IdleStateChanged += delegate(bool idle)
            {
                _host.SetIdle(idle);
            };
            _host.DisplayChanged += delegate
            {
                if (IsHandleCreated) BeginInvoke(new Action(PushFullState));
                _winWidgets.RepositionPinned();
            };
            _host.PauseStateChanged += delegate(bool paused)
            {
                SyncTelemetryState();
                SyncAudioCaptureState();
                if (IsHandleCreated) BeginInvoke(new Action(PushStatus));
            };
            _host.Initialized += delegate
            {
                SyncTelemetryState();
                SyncAudioCaptureState();
                if (Visible && _uiController == null && IsHandleCreated)
                {
                    BeginInvoke(new Action(delegate { AttachUiAsync(); }));
                }
            };

            _trayMenu = BuildTrayMenu();
            _tray = new NotifyIcon();
            _tray.Text = "Arkuzo";
            _tray.Icon = Icon ?? SystemIcons.Application;
            _tray.ContextMenuStrip = _trayMenu;
            _tray.Visible = true;
            _tray.MouseClick += delegate(object s, MouseEventArgs e)
            {
                if (e.Button == MouseButtons.Left) RestoreFromTray();
            };
            _tray.BalloonTipClicked += delegate { RestoreFromTray(); };

            Resize += delegate
            {
                CoreWebView2Controller ctrl = _uiController;
                if (ctrl != null && Visible && !IsDisposed && ClientSize.Width > 0 && ClientSize.Height > 0)
                {
                    try { ctrl.Bounds = new Rectangle(0, 0, ClientSize.Width, ClientSize.Height); } catch { }
                }
            };

            _updateTimer = new System.Windows.Forms.Timer();
            _updateTimer.Interval = 120000;
            _updateTimer.Tick += delegate { PollUpdatesAsync(false); };

            Load += OnFormLoad;
            FormClosing += OnFormClosing;
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            // Lets a second, normal start bring up this window while it runs as administrator.
            ChangeWindowMessageFilterEx(Handle, WM_SHOW_ARKUZO, MSGFLT_ALLOW, IntPtr.Zero);
            try
            {
                int dark = 1;
                DwmSetWindowAttribute(Handle, 20, ref dark, sizeof(int));
                int cornerRound = 2; // DWMWCP_ROUND
                DwmSetWindowAttribute(Handle, 33, ref cornerRound, sizeof(int));
                MARGINS m = new MARGINS();
                m.cxLeftWidth = 1;
                m.cxRightWidth = 1;
                m.cyTopHeight = 1;
                m.cyBottomHeight = 1;
                DwmExtendFrameIntoClientArea(Handle, ref m);
            }
            catch { }
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == WM_SHOW_ARKUZO)
            {
                RestoreFromTray();
                return;
            }
            base.WndProc(ref m);
        }

        private async void OnFormLoad(object sender, EventArgs e)
        {
            if (_startMinimized)
            {
                DisposeUi();
                Hide();
                if (ShowInTaskbar) ShowInTaskbar = false;
            }
            try
            {
                await _host.InitializeAsync();
                _winWidgets.Start();
                _watcher.Start();
                if (!_startMinimized && !_manualPause)
                {
                    _host.SetPaused(false);
                }
                if (!_noUpdate)
                {
                    StartStartupUpdateCheck();
                }
            }
            catch (Exception ex)
            {
                MessageBox.Show("WebView2 initialization failed:\n" + ex.Message, "Arkuzo", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }

        private async void AttachUiAsync()
        {
            if (_uiAttaching || _uiController != null || _host.SharedEnvironment == null || !Visible) return;
            _uiAttaching = true;
            try
            {
                CoreWebView2Controller ctrl = await _host.SharedEnvironment.CreateCoreWebView2ControllerAsync(Handle);
                if (!Visible || IsDisposed || !IsHandleCreated)
                {
                    try { ctrl.Close(); } catch { }
                    return;
                }
                _uiController = ctrl;
                _uiController.DefaultBackgroundColor = Color.FromArgb(14, 17, 24);
                _uiController.Bounds = new Rectangle(0, 0, ClientSize.Width, ClientSize.Height);
                _uiController.IsVisible = true;

                _uiWeb = _uiController.CoreWebView2;
                _uiWeb.Settings.AreDevToolsEnabled = false;
                _uiWeb.Settings.AreDefaultContextMenusEnabled = false;
                _uiWeb.Settings.IsStatusBarEnabled = false;
                _uiWeb.Settings.IsZoomControlEnabled = false;

                string uiDir = Path.Combine(_store.AppDir, "ui");
                _uiWeb.SetVirtualHostNameToFolderMapping("ui.arkuzo.local", uiDir, CoreWebView2HostResourceAccessKind.Allow);
                if (Directory.Exists(_store.BuiltInRoot))
                {
                    _uiWeb.SetVirtualHostNameToFolderMapping("arkuzo.local", _store.BuiltInRoot, CoreWebView2HostResourceAccessKind.Allow);
                }

                _uiWeb.WebMessageReceived += OnUiMessageReceived;
                _uiWeb.Navigate("https://ui.arkuzo.local/index.html");
            }
            catch { }
            finally
            {
                _uiAttaching = false;
            }
        }

        private void DisposeUi()
        {
            CoreWebView2 web = _uiWeb;
            CoreWebView2Controller ctrl = _uiController;
            _uiWeb = null;
            _uiController = null;
            try
            {
                if (web != null) web.WebMessageReceived -= OnUiMessageReceived;
                if (ctrl != null) ctrl.Close();
            }
            catch { }
        }

        private void OnUiMessageReceived(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            try
            {
                Dictionary<string, object> msg = _json.Deserialize<Dictionary<string, object>>(e.WebMessageAsJson);
                if (msg == null || !msg.ContainsKey("type")) return;
                string type = Convert.ToString(msg["type"]);

                if (type == "ready")
                {
                    PushFullState();
                    if (_pendingUpdate != null)
                    {
                        bool openModal = !string.Equals(_pendingUpdate.LatestVersion, _dismissedPopupVersion, StringComparison.OrdinalIgnoreCase);
                        PushUpdateAvailable(_pendingUpdate, openModal);
                    }
                }
                else if (type == "checkUpdate")
                {
                    CheckUpdatesManualAsync();
                }
                else if (type == "setUpdateChannel")
                {
                    _store.UpdateChannel = AutoUpdater.NormalizeChannel(Convert.ToString(msg["value"]));
                    _store.SaveConfig();
                    _pendingUpdate = null;
                    _dismissedPopupVersion = null;
                    _tray.Text = "Arkuzo";
                    CheckUpdatesManualAsync();
                }
                else if (type == "installUpdate")
                {
                    InstallPendingUpdateAsync();
                }
                else if (type == "dismissUpdate" || type == "skipUpdate")
                {
                    if (_pendingUpdate != null)
                    {
                        _dismissedPopupVersion = _pendingUpdate.LatestVersion;
                    }
                }
                else if (type == "openExternal")
                {
                    string url = Convert.ToString(msg["url"] ?? "");
                    if (url.StartsWith("https://github.com/", StringComparison.OrdinalIgnoreCase))
                    {
                        try { Elevation.OpenAsUser(url); } catch { }
                    }
                }
                else if (type == "windowDrag")
                {
                    ReleaseCapture();
                    SendMessage(Handle, WM_NCLBUTTONDOWN, HTCAPTION, 0);
                }
                else if (type == "windowMinimize")
                {
                    WindowState = FormWindowState.Minimized;
                }
                else if (type == "windowMaximize")
                {
                    WindowState = WindowState == FormWindowState.Maximized ? FormWindowState.Normal : FormWindowState.Maximized;
                }
                else if (type == "windowClose")
                {
                    BeginInvoke(new Action(HideToTray));
                }
                else if (type == "selectWallpaper")
                {
                    string id = Convert.ToString(msg["id"]);
                    WallpaperItem target = FindWallpaper(id);
                    if (target != null)
                    {
                        _watcher.PulseLiveEdit(3500);
                        _store.SelectedId = target.Id;
                        _store.SaveConfig();
                        _host.NavigateTo(target);
                        SyncAudioCaptureState();
                        PushFullState();
                    }
                }
                else if (type == "setOption")
                {
                    WallpaperItem cur = _store.GetSelected();
                    if (cur != null)
                    {
                        string oid = Convert.ToString(msg["id"]);
                        object oval = msg.ContainsKey("value") ? msg["value"] : null;
                        _watcher.PulseLiveEdit(3500);
                        _store.SetOptionValue(cur.Id, oid, oval);
                        _host.SendSingleOption(oid, oval);
                    }
                }
                else if (type == "setOverlay")
                {
                    string oid = Convert.ToString(msg["id"]);
                    object oval = msg.ContainsKey("value") ? msg["value"] : null;
                    _watcher.PulseLiveEdit(3500);
                    _store.SetOverlayOption(oid, oval);
                    _host.SendOverlayConfig(_store.Overlay);
                    SyncTelemetryState();
                }
                else if (type == "startAdjustWidgets")
                {
                    StartWidgetLayoutMode();
                }
                else if (type == "togglePause")
                {
                    _manualPause = !_manualPause;
                    _host.SetPaused(_manualPause);
                    PushStatus();
                }
                else if (type == "setAutoPause")
                {
                    _store.AutoPause = Convert.ToBoolean(msg["value"]);
                    _watcher.Enabled = _store.AutoPause;
                    _store.SaveConfig();
                    if (!_store.AutoPause && !_manualPause)
                    {
                        _host.SetMonitorCoverStates(new Dictionary<string, bool>());
                        _host.SetPaused(false);
                    }
                }
                else if (type == "setMonitorEnabled")
                {
                    string dev = Convert.ToString(msg.ContainsKey("device") ? msg["device"] : "");
                    bool en = msg.ContainsKey("enabled") && Convert.ToBoolean(msg["enabled"]);
                    SetMonitorEnabledUiAsync(dev, en);
                }
                else if (type == "refreshMonitors")
                {
                    RefreshMonitorsUiAsync();
                }
                else if (type == "setStartup")
                {
                    _store.SetStartupEnabled(Convert.ToBoolean(msg["value"]));
                }
                else if (type == "setHidePinnedFromTaskbar")
                {
                    bool hide = Convert.ToBoolean(msg["value"]);
                    _store.HidePinnedFromTaskbar = hide;
                    _store.SaveConfig();
                    _winWidgets.SetHideFromTaskbar(hide);
                }
                else if (type == "setRunAsAdmin")
                {
                    bool admin = Convert.ToBoolean(msg["value"]);
                    // Not from inside the page's own message: switching closes the page.
                    BeginInvoke(new Action(delegate { SetRunAsAdmin(admin); }));
                }
                else if (type == "toggleFavorite")
                {
                    _store.ToggleFavorite(Convert.ToString(msg["id"]));
                    PushFullState();
                }
                else if (type == "addFolder")
                {
                    using (FolderBrowserDialog fbd = new FolderBrowserDialog())
                    {
                        fbd.Description = "Select a wallpaper folder containing index.html";
                        if (fbd.ShowDialog(this) == DialogResult.OK)
                        {
                            _store.AddCustomFolder(fbd.SelectedPath);
                            PushFullState();
                        }
                    }
                }
                else if (type == "removeFolder")
                {
                    _store.RemoveCustomFolder(Convert.ToString(msg["folder"]));
                    PushFullState();
                }
                else if (type == "fetchWorkshop")
                {
                    bool force = msg.ContainsKey("force") && Convert.ToBoolean(msg["force"]);
                    FetchWorkshopAsync(force);
                }
                else if (type == "installWorkshopTheme")
                {
                    string wid = Convert.ToString(msg.ContainsKey("id") ? msg["id"] : "");
                    InstallWorkshopThemeAsync(wid);
                }
                else if (type == "uninstallWorkshopTheme")
                {
                    string wid = Convert.ToString(msg.ContainsKey("id") ? msg["id"] : "");
                    UninstallWorkshopTheme(wid);
                }
                else if (type == "detectLocation")
                {
                    string oid = Convert.ToString(msg.ContainsKey("optionId") ? msg["optionId"] : "location");
                    DetectLocationAsync(oid);
                }
                else if (type == "searchLocation")
                {
                    string oid = Convert.ToString(msg.ContainsKey("optionId") ? msg["optionId"] : "location");
                    string q = Convert.ToString(msg.ContainsKey("query") ? msg["query"] : "");
                    SearchLocationAsync(oid, q);
                }
            }
            catch { }
        }

        private WallpaperItem FindWallpaper(string id)
        {
            for (int i = 0; i < _store.Wallpapers.Count; i++)
            {
                if (string.Equals(_store.Wallpapers[i].Id, id, StringComparison.OrdinalIgnoreCase))
                    return _store.Wallpapers[i];
            }
            return null;
        }

        private void PushFullState()
        {
            if (_uiWeb == null) return;
            try
            {
                WallpaperItem sel = _store.GetSelected();
                List<Dictionary<string, object>> wps = new List<Dictionary<string, object>>();

                foreach (WallpaperItem item in _store.Wallpapers)
                {
                    Dictionary<string, object> w = new Dictionary<string, object>();
                    w["id"] = item.Id;
                    w["name"] = item.Name;
                    w["author"] = item.Author;
                    w["description"] = item.Description;
                    w["folderPath"] = item.FolderPath;
                    w["isBuiltIn"] = item.IsBuiltIn;
                    w["isWorkshop"] = item.IsWorkshop;
                    w["imageUrl"] = GetImageUrl(item);

                    List<Dictionary<string, object>> opts = new List<Dictionary<string, object>>();
                    foreach (WallpaperOptionDef o in item.Options)
                    {
                        Dictionary<string, object> od = new Dictionary<string, object>();
                        od["id"] = o.Id;
                        od["label"] = o.Label;
                        od["type"] = o.Type;
                        od["value"] = o.Value;
                        od["min"] = o.Min;
                        od["max"] = o.Max;
                        od["step"] = o.Step;
                        od["choices"] = o.Choices;
                        opts.Add(od);
                    }
                    w["options"] = opts;
                    wps.Add(w);
                }

                Rectangle b = Screen.PrimaryScreen.Bounds;
                Dictionary<string, object> data = new Dictionary<string, object>();
                data["wallpapers"] = wps;
                data["selectedId"] = sel != null ? sel.Id : "";
                data["favorites"] = _store.Favorites;
                data["paused"] = _host.IsPaused;
                data["autoPause"] = _store.AutoPause;
                data["startup"] = _store.IsStartupEnabled();
                data["hidePinnedFromTaskbar"] = _store.HidePinnedFromTaskbar;
                data["runAsAdmin"] = _store.RunAsAdmin;
                data["appVersion"] = AutoUpdater.GetEffectiveLocalVersion();
                data["updateChannel"] = _store.UpdateChannel;
                data["installedChannel"] = _store.InstalledChannel;
                data["devMode"] = _noUpdate;
                data["resolution"] = string.Format("{0}×{1}", b.Width, b.Height);
                data["options"] = sel != null ? _store.GetEffectiveOptions(sel) : new Dictionary<string, object>();
                data["overlay"] = _store.Overlay;
                data["monitors"] = _host.GetMonitorStatusList();

                Dictionary<string, object> msg = new Dictionary<string, object>();
                msg["type"] = "state";
                msg["data"] = data;
                _uiWeb.PostWebMessageAsJson(_json.Serialize(msg));
            }
            catch { }
        }

        private string GetImageUrl(WallpaperItem item)
        {
            if (string.IsNullOrEmpty(item.ImageFile) || !File.Exists(item.ImageFile)) return "";
            if (item.IsBuiltIn)
            {
                string rel = Path.GetFileName(item.ImageFile);
                return "https://arkuzo.local/" + Uri.EscapeDataString(item.Id) + "/" + rel;
            }
            try
            {
                byte[] bytes = File.ReadAllBytes(item.ImageFile);
                return "data:image/png;base64," + Convert.ToBase64String(bytes);
            }
            catch { return ""; }
        }

        private void PushStatus()
        {
            if (_uiWeb == null) return;
            try
            {
                Dictionary<string, object> msg = new Dictionary<string, object>();
                msg["type"] = "status";
                msg["paused"] = _host.IsPaused;
                _uiWeb.PostWebMessageAsJson(_json.Serialize(msg));
            }
            catch { }
        }

        private void HideToTray()
        {
            DisposeUi();
            Hide();
            if (ShowInTaskbar) ShowInTaskbar = false;
        }

        private void RestoreFromTray()
        {
            if (_uiController != null && !ShowInTaskbar)
            {
                DisposeUi();
            }
            if (!ShowInTaskbar) ShowInTaskbar = true;
            Show();
            if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
            Activate();
            if (!_manualPause) _host.SetPaused(false);
            if (_uiController == null) AttachUiAsync();
        }

        private void OnFormClosing(object sender, FormClosingEventArgs e)
        {
            if (!_allowClose && e.CloseReason == CloseReason.UserClosing)
            {
                e.Cancel = true;
                HideToTray();
                return;
            }
            DisposeUi();
            _updateTimer.Stop();
            _updateTimer.Dispose();
            _tray.Visible = false;
            _tray.Dispose();
            _winWidgets.Dispose();
            _watcher.Dispose();
            _audio.Dispose();
            _telemetry.Dispose();
            _host.Dispose();
        }

        private void SetRunAsAdmin(bool admin)
        {
            _store.RunAsAdmin = admin;
            _store.SaveConfig();
            if (admin == Elevation.IsAdmin) return;
            if (admin && !Elevation.RestartAsAdmin(false, _noUpdate))
            {
                _store.RunAsAdmin = false;
                _store.SaveConfig();
                PushFullState();
                return;
            }
            Elevation.RestartNormally = !admin;
            _allowClose = true;
            Close();
        }

        private void SyncAudioCaptureState()
        {
            WallpaperItem cur = _store.GetSelected();
            bool shouldCapture = !_host.IsPaused && cur != null && cur.WantsAudio;
            _audio.SetActive(shouldCapture);
        }

        private void StartWidgetLayoutMode()
        {
            _watcher.SuppressPause = true;
            _host.SetPaused(false);
            _host.RequestWidgetBounds();
            Hide();
            _winWidgets.BindRunningPinnedWindows();
            List<IntPtr> minimizedWindows = FullscreenWatcher.MinimizeOtherWindows(Process.GetCurrentProcess().Id, delegate(IntPtr h) { return _winWidgets.IsPinnedWindow(h); });
            _winWidgets.SetAdjustMode(true);

            Dictionary<string, Rectangle> initial = new Dictionary<string, Rectangle>(_host.LatestWidgetBounds, StringComparer.OrdinalIgnoreCase);

            bool showClock = _store.Overlay.ContainsKey("showClock") && Convert.ToBoolean(_store.Overlay["showClock"]);
            bool showPc = _store.Overlay.ContainsKey("showPc") && Convert.ToBoolean(_store.Overlay["showPc"]);
            bool showWeather = _store.Overlay.ContainsKey("showWeather") && Convert.ToBoolean(_store.Overlay["showWeather"]);
            bool showAgents = _store.Overlay.ContainsKey("showAgents") && Convert.ToBoolean(_store.Overlay["showAgents"]);

            if (showClock && !initial.ContainsKey("clock"))
            {
                double cx = _store.Overlay.ContainsKey("clockX") ? Convert.ToDouble(_store.Overlay["clockX"]) : 0.82;
                double cy = _store.Overlay.ContainsKey("clockY") ? Convert.ToDouble(_store.Overlay["clockY"]) : 0.04;
                Rectangle scr = _host.GetWidgetMonitorBounds("clock");
                initial["clock"] = new Rectangle(scr.X + (int)(cx * scr.Width), scr.Y + (int)(cy * scr.Height), 240, 100);
            }
            if (showPc && !initial.ContainsKey("pc"))
            {
                double px = _store.Overlay.ContainsKey("pcX") ? Convert.ToDouble(_store.Overlay["pcX"]) : 0.80;
                double py = _store.Overlay.ContainsKey("pcY") ? Convert.ToDouble(_store.Overlay["pcY"]) : 0.19;
                Rectangle scr = _host.GetWidgetMonitorBounds("pc");
                initial["pc"] = new Rectangle(scr.X + (int)(px * scr.Width), scr.Y + (int)(py * scr.Height), 316, 320);
            }
            if (showWeather && !initial.ContainsKey("weather"))
            {
                double wx = _store.Overlay.ContainsKey("weatherX") ? Convert.ToDouble(_store.Overlay["weatherX"]) : 0.03;
                double wy = _store.Overlay.ContainsKey("weatherY") ? Convert.ToDouble(_store.Overlay["weatherY"]) : 0.74;
                Rectangle scr = _host.GetWidgetMonitorBounds("weather");
                initial["weather"] = new Rectangle(scr.X + (int)(wx * scr.Width), scr.Y + (int)(wy * scr.Height), 274, 175);
            }
            if (Convert.ToBoolean(_store.Overlay["showMusic"]) && !initial.ContainsKey("music"))
            {
                Rectangle screen = _host.GetWidgetMonitorBounds("music");
                double x = Convert.ToDouble(_store.Overlay["musicX"]);
                double y = Convert.ToDouble(_store.Overlay["musicY"]);
                initial["music"] = new Rectangle(screen.Left + (int)(x * screen.Width), screen.Top + (int)(y * screen.Height), 420, 58);
            }
            if (showAgents && !initial.ContainsKey("agents"))
            {
                double ax = _store.Overlay.ContainsKey("agentsX") ? Convert.ToDouble(_store.Overlay["agentsX"]) : 0.03;
                double ay = _store.Overlay.ContainsKey("agentsY") ? Convert.ToDouble(_store.Overlay["agentsY"]) : 0.04;
                Rectangle scr = _host.GetWidgetMonitorBounds("agents");
                initial["agents"] = new Rectangle(scr.X + (int)(ax * scr.Width), scr.Y + (int)(ay * scr.Height), 296, 190);
            }

            Dictionary<string, double> scales = new Dictionary<string, double>(StringComparer.OrdinalIgnoreCase);
            scales["clock"] = _store.Overlay.ContainsKey("clockScale") ? Convert.ToDouble(_store.Overlay["clockScale"]) : 1.0;
            scales["pc"] = _store.Overlay.ContainsKey("pcScale") ? Convert.ToDouble(_store.Overlay["pcScale"]) : 1.0;
            scales["weather"] = _store.Overlay.ContainsKey("weatherScale") ? Convert.ToDouble(_store.Overlay["weatherScale"]) : 1.0;
            scales["music"] = _store.Overlay.ContainsKey("musicScale") ? Convert.ToDouble(_store.Overlay["musicScale"]) : 1.0;
            scales["agents"] = _store.Overlay.ContainsKey("agentsScale") ? Convert.ToDouble(_store.Overlay["agentsScale"]) : 1.0;

            LayoutOverlayForm layoutForm = new LayoutOverlayForm(_host.GetMonitorAreas(), initial, scales);
            Dictionary<string, Rectangle> winRects = _winWidgets.GetPinnedRects();
            Dictionary<string, string> winLabels = _winWidgets.GetPinnedLabels();
            foreach (KeyValuePair<string, Rectangle> kv in winRects)
            {
                string lbl = winLabels.ContainsKey(kv.Key) ? winLabels[kv.Key] : "Window";
                layoutForm.AddWindowItem(kv.Key, lbl, kv.Value);
            }
            layoutForm.SetCandidateWindows(_winWidgets.GetCandidateWindows(minimizedWindows));

            Action<Dictionary<string, Rectangle>> boundsHandler = delegate(Dictionary<string, Rectangle> b)
            {
                if (layoutForm.IsHandleCreated && !layoutForm.IsDisposed)
                {
                    layoutForm.BeginInvoke(new Action(delegate { layoutForm.UpdateBounds(b); }));
                }
            };
            _host.WidgetBoundsUpdated += boundsHandler;

            Action<PinnedWindowConfig, Rectangle> extDropHandler = delegate(PinnedWindowConfig cfg, Rectangle dropRect)
            {
                if (layoutForm.IsHandleCreated && !layoutForm.IsDisposed)
                {
                    layoutForm.BeginInvoke(new Action(delegate
                    {
                        string lbl = !string.IsNullOrEmpty(cfg.ProcessName) ? cfg.ProcessName : (cfg.Title ?? "Window");
                        layoutForm.AddWindowItem(cfg.Id, lbl, dropRect);
                        layoutForm.SetCandidateWindows(_winWidgets.GetCandidateWindows(minimizedWindows));
                    }));
                }
            };
            _winWidgets.ExternalWindowDropped += extDropHandler;

            Action<string> extClosedHandler = delegate(string closedId)
            {
                if (layoutForm.IsHandleCreated && !layoutForm.IsDisposed)
                {
                    layoutForm.BeginInvoke(new Action(delegate
                    {
                        layoutForm.RemoveWindowItem(closedId);
                    }));
                }
            };
            _winWidgets.PinnedWindowClosed += extClosedHandler;

            // The overlay is sized for the monitors present when it opened.
            Action displayHandler = delegate { layoutForm.Close(); };
            _host.DisplayChanged += displayHandler;
            layoutForm.DragFinished += delegate { _host.RequestWidgetBounds(); };

            layoutForm.RefreshCandidatesRequested += delegate
            {
                layoutForm.SetCandidateWindows(_winWidgets.GetCandidateWindows(minimizedWindows));
            };
            layoutForm.WindowPinRequested += delegate(IntPtr hwnd, Rectangle targetRect)
            {
                minimizedWindows.Remove(hwnd);
                PinnedWindowConfig cfg = _winWidgets.PinWindow(hwnd, targetRect);
                if (cfg != null)
                {
                    Dictionary<string, Rectangle> liveRects = _winWidgets.GetPinnedRects();
                    Rectangle actual = liveRects.ContainsKey(cfg.Id) ? liveRects[cfg.Id] : targetRect;
                    string lbl = !string.IsNullOrEmpty(cfg.ProcessName) ? cfg.ProcessName : (cfg.Title ?? "Window");
                    layoutForm.AddWindowItem(cfg.Id, lbl, actual);
                }
                else if (WindowWidgetManager.IsWindow(hwnd))
                {
                    MessageBox.Show(layoutForm, "This app runs with administrator rights, so Arkuzo is not allowed to move it.\n\nTurn on \"Grant administrator rights\" in Arkuzo's Settings to pin it.",
                        "Arkuzo", MessageBoxButtons.OK, MessageBoxIcon.Information);
                }
                layoutForm.SetCandidateWindows(_winWidgets.GetCandidateWindows(minimizedWindows));
            };
            layoutForm.WindowRectChanged += delegate(string id, Rectangle rect)
            {
                Rectangle actual = _winWidgets.UpdateWindowSlot(id, rect);
                if (actual != rect)
                {
                    layoutForm.UpdateWindowRect(id, actual);
                }
            };
            layoutForm.WindowRemoveRequested += delegate(string id)
            {
                _winWidgets.UnpinWindow(id, true);
                layoutForm.RemoveWindowItem(id);
                layoutForm.SetCandidateWindows(_winWidgets.GetCandidateWindows(minimizedWindows));
            };

            layoutForm.PositionChanged += delegate(string key, string device, double x, double y)
            {
                _store.Overlay[key + "Monitor"] = device;
                _store.Overlay[key + "X"] = x;
                _store.Overlay[key + "Y"] = y;
                _host.SendOverlayConfig(_store.Overlay);
            };
            layoutForm.ScaleChanged += delegate(string key, double sc)
            {
                _store.Overlay[key + "Scale"] = sc;
                _host.SendOverlayConfig(_store.Overlay);
            };
            layoutForm.TransformChanged += delegate(string key, string device, double x, double y, double sc)
            {
                _store.Overlay[key + "Monitor"] = device;
                _store.Overlay[key + "X"] = x;
                _store.Overlay[key + "Y"] = y;
                _store.Overlay[key + "Scale"] = sc;
                _host.SendOverlayConfig(_store.Overlay);
            };
            layoutForm.ResetRequested += delegate
            {
                _store.ResetOverlayPositions();
                Dictionary<string, double> resetSc = new Dictionary<string, double>(StringComparer.OrdinalIgnoreCase);
                resetSc["clock"] = 1.0;
                resetSc["pc"] = 1.0;
                resetSc["weather"] = 1.0;
                resetSc["music"] = 1.0;
                resetSc["agents"] = 1.0;
                layoutForm.UpdateScales(resetSc);
                _host.SendOverlayConfig(_store.Overlay);
                _host.RequestWidgetBounds();
            };
            layoutForm.FormClosed += delegate
            {
                _host.WidgetBoundsUpdated -= boundsHandler;
                _winWidgets.ExternalWindowDropped -= extDropHandler;
                _winWidgets.PinnedWindowClosed -= extClosedHandler;
                _host.DisplayChanged -= displayHandler;
                _winWidgets.SetAdjustMode(false);
                _watcher.SuppressPause = false;
                _store.SaveConfig();
                layoutForm.Dispose();
                FullscreenWatcher.RestoreWindows(minimizedWindows);
                RestoreFromTray();
                PushFullState();
            };
            layoutForm.Show();
        }

        private void SyncTelemetryState()
        {
            bool agentsOn = _store.IsAgentsOverlayEnabled();
            bool shouldRun = !_host.IsPaused && (_store.IsPcOverlayEnabled() || agentsOn);
            _telemetry.SetAgentsEnabled(agentsOn);
            _telemetry.SetPaused(!shouldRun);
        }

        private async void StartStartupUpdateCheck()
        {
            await Task.Delay(2400);
            await PollUpdatesAsync(true);
            await AutoUpdateWorkshopThemesAsync();
            if (!IsDisposed)
            {
                _updateTimer.Start();
            }
        }

        private async Task AutoUpdateWorkshopThemesAsync()
        {
            if (IsDisposed) return;
            try
            {
                List<string> updated = await WorkshopService.AutoUpdateInstalledThemesAsync(_store.WorkshopRoot);
                if (updated == null || updated.Count == 0 || IsDisposed) return;

                _store.RefreshWallpapers();
                for (int i = 0; i < updated.Count; i++)
                {
                    if (string.Equals(_store.SelectedId, updated[i], StringComparison.OrdinalIgnoreCase) && _store.GetSelected() != null)
                    {
                        _watcher.PulseLiveEdit(3500);
                        _host.NavigateTo(_store.GetSelected());
                        break;
                    }
                }
                if (_uiWeb != null)
                {
                    PushFullState();
                    FetchWorkshopAsync(false);
                }
            }
            catch { }
        }

        private async Task PollUpdatesAsync(bool isStartup)
        {
            if (_checkingUpdate) return;
            _checkingUpdate = true;
            try
            {
                if (!isStartup)
                {
                    await AutoUpdateWorkshopThemesAsync();
                }
                string channel = _store.UpdateChannel;
                UpdateInfo info = await AutoUpdater.CheckForUpdatesAsync(false, channel, _store.InstalledChannel);
                if (info == null || channel != _store.UpdateChannel) return;

                bool isNewDiscovery = _pendingUpdate == null || !string.Equals(_pendingUpdate.LatestVersion, info.LatestVersion, StringComparison.OrdinalIgnoreCase);
                _pendingUpdate = info;

                string tip = "Arkuzo — Update v" + info.LatestVersion + " available";
                _tray.Text = tip.Length > 63 ? tip.Substring(0, 63) : tip;

                bool shouldShowModal = !string.Equals(info.LatestVersion, _dismissedPopupVersion, StringComparison.OrdinalIgnoreCase);
                if (Visible && _uiWeb != null)
                {
                    PushUpdateAvailable(info, isNewDiscovery && shouldShowModal);
                }
                else if (!Visible)
                {
                    if (isStartup && shouldShowModal)
                    {
                        RestoreFromTray();
                    }
                    else if (isNewDiscovery)
                    {
                        try
                        {
                            string balloonTitle = "Arkuzo v" + info.LatestVersion + " Available";
                            string balloonBody = BuildChangelogBalloonText(info);
                            _tray.ShowBalloonTip(5000, balloonTitle, balloonBody, ToolTipIcon.Info);
                        }
                        catch { }
                    }
                }
            }
            catch { }
            finally
            {
                _checkingUpdate = false;
            }
        }

        private static string BuildChangelogBalloonText(UpdateInfo info)
        {
            if (info == null || info.Notes == null || info.Notes.Count == 0)
            {
                return "Version " + (info != null ? info.LatestVersion : "") + " is ready. Click to view & install.";
            }

            System.Text.StringBuilder sb = new System.Text.StringBuilder();
            int maxItems = Math.Min(3, info.Notes.Count);
            for (int i = 0; i < maxItems; i++)
            {
                string line = "• " + info.Notes[i];
                if (sb.Length > 0) sb.AppendLine();
                sb.Append(line);
            }
            if (info.Notes.Count > 3)
            {
                sb.AppendLine();
                sb.Append(string.Format("(+{0} more — click to open)", info.Notes.Count - 3));
            }
            string text = sb.ToString();
            if (text.Length > 240)
            {
                text = text.Substring(0, 237) + "...";
            }
            return text;
        }

        private async void CheckUpdatesManualAsync()
        {
            if (_noUpdate)
            {
                if (_uiWeb != null)
                {
                    try
                    {
                        Dictionary<string, object> msg = new Dictionary<string, object>();
                        msg["type"] = "updateDisabled";
                        _uiWeb.PostWebMessageAsJson(_json.Serialize(msg));
                    }
                    catch { }
                }
                return;
            }
            string channel = _store.UpdateChannel;
            UpdateInfo info = await AutoUpdater.CheckForUpdatesAsync(true, channel, _store.InstalledChannel);
            if (channel != _store.UpdateChannel) return; // switched again while checking
            if (info != null)
            {
                _pendingUpdate = info;
                _dismissedPopupVersion = null;
                string tip = "Arkuzo — Update v" + info.LatestVersion + " available";
                _tray.Text = tip.Length > 63 ? tip.Substring(0, 63) : tip;
                PushUpdateAvailable(info, true);
            }
            else if (_uiWeb != null)
            {
                try
                {
                    Dictionary<string, object> msg = new Dictionary<string, object>();
                    msg["type"] = "updateUpToDate";
                    msg["version"] = AutoUpdater.CurrentVersion;
                    _uiWeb.PostWebMessageAsJson(_json.Serialize(msg));
                }
                catch { }
            }
        }

        private async void FetchWorkshopAsync(bool force)
        {
            WorkshopFetchResult res = await WorkshopService.FetchThemesAsync(_store.WorkshopRoot, force);
            if (_uiWeb == null) return;
            try
            {
                List<Dictionary<string, object>> list = new List<Dictionary<string, object>>();
                foreach (WorkshopThemeInfo t in res.Themes)
                {
                    Dictionary<string, object> d = new Dictionary<string, object>();
                    d["id"] = t.Id;
                    d["name"] = t.Name;
                    d["author"] = t.Author;
                    d["description"] = t.Description;
                    d["imageUrl"] = t.ImageUrl;
                    d["version"] = t.Version ?? "1.0.0";
                    d["installedVersion"] = t.InstalledVersion ?? "";
                    d["installed"] = t.Installed;
                    d["hasUpdate"] = t.HasUpdate;
                    list.Add(d);
                }

                Dictionary<string, object> msg = new Dictionary<string, object>();
                msg["type"] = "workshopList";
                msg["items"] = list;
                msg["error"] = res.Error ?? "";
                _uiWeb.PostWebMessageAsJson(_json.Serialize(msg));
            }
            catch { }
        }

        private async void SetMonitorEnabledUiAsync(string deviceName, bool enabled)
        {
            await _host.SetMonitorEnabledAsync(deviceName, enabled);
            SyncAudioCaptureState();
            SyncTelemetryState();
            PushFullState();
        }

        private async void RefreshMonitorsUiAsync()
        {
            await _host.SyncMonitorsAsync();
            SyncAudioCaptureState();
            SyncTelemetryState();
            PushFullState();
        }

        private async void InstallWorkshopThemeAsync(string id)
        {
            bool ok = await WorkshopService.InstallThemeAsync(id, _store.WorkshopRoot);
            if (ok)
            {
                _store.RefreshWallpapers();
                if (string.Equals(_store.SelectedId, id, StringComparison.OrdinalIgnoreCase) && _store.GetSelected() != null)
                {
                    _watcher.PulseLiveEdit(3500);
                    _host.NavigateTo(_store.GetSelected());
                }
                PushFullState();
                FetchWorkshopAsync(false);
            }

            if (_uiWeb != null)
            {
                try
                {
                    Dictionary<string, object> msg = new Dictionary<string, object>();
                    msg["type"] = "workshopInstallResult";
                    msg["id"] = id;
                    msg["ok"] = ok;
                    _uiWeb.PostWebMessageAsJson(_json.Serialize(msg));
                }
                catch { }
            }

            FetchWorkshopAsync(false);
        }

        private void UninstallWorkshopTheme(string id)
        {
            bool wasSelected = string.Equals(_store.SelectedId, id, StringComparison.OrdinalIgnoreCase);
            WorkshopService.UninstallTheme(id, _store.WorkshopRoot);
            _store.RefreshWallpapers();
            if (wasSelected && _store.GetSelected() != null)
            {
                _watcher.PulseLiveEdit(3500);
                _host.NavigateTo(_store.GetSelected());
            }
            SyncAudioCaptureState();
            PushFullState();
            FetchWorkshopAsync(false);
        }

        private async void DetectLocationAsync(string optionId)
        {
            LocationResult res = await LocationService.DetectDeviceLocationAsync();
            if (_uiWeb == null) return;
            try
            {
                Dictionary<string, object> msg = new Dictionary<string, object>();
                msg["type"] = "locationDetected";
                msg["optionId"] = optionId;
                msg["ok"] = res.Ok;
                msg["name"] = res.Name ?? "";
                msg["lat"] = res.Lat;
                msg["lon"] = res.Lon;
                msg["source"] = res.Source ?? "";
                msg["error"] = res.Error ?? "";
                _uiWeb.PostWebMessageAsJson(_json.Serialize(msg));
            }
            catch { }
        }

        private async void SearchLocationAsync(string optionId, string query)
        {
            List<Dictionary<string, object>> results = await LocationService.SearchCitiesAsync(query);
            if (_uiWeb == null) return;
            try
            {
                Dictionary<string, object> msg = new Dictionary<string, object>();
                msg["type"] = "locationResults";
                msg["optionId"] = optionId;
                msg["results"] = results;
                _uiWeb.PostWebMessageAsJson(_json.Serialize(msg));
            }
            catch { }
        }

        private void PushUpdateAvailable(UpdateInfo info, bool openModal)
        {
            if (_uiWeb == null || info == null) return;
            try
            {
                Dictionary<string, object> d = new Dictionary<string, object>();
                d["currentVersion"] = info.CurrentVersion;
                d["latestVersion"] = info.LatestVersion;
                d["title"] = info.Title;
                d["releaseUrl"] = info.ReleaseUrl;
                d["downloadUrl"] = info.DownloadUrl;
                d["notes"] = info.Notes;

                Dictionary<string, object> msg = new Dictionary<string, object>();
                msg["type"] = "updateAvailable";
                msg["openModal"] = openModal;
                msg["data"] = d;
                _uiWeb.PostWebMessageAsJson(_json.Serialize(msg));
            }
            catch { }
        }

        private async void InstallPendingUpdateAsync()
        {
            UpdateInfo info = _pendingUpdate;
            if (info == null) return;
            bool ok = await AutoUpdater.DownloadAndInstallAsync(info, _store.AppDir, delegate(int pct, string status)
            {
                if (IsHandleCreated)
                {
                    BeginInvoke(new Action(delegate
                    {
                        if (_uiWeb == null) return;
                        try
                        {
                            Dictionary<string, object> msg = new Dictionary<string, object>();
                            msg["type"] = "updateProgress";
                            msg["percent"] = pct;
                            msg["status"] = status;
                            _uiWeb.PostWebMessageAsJson(_json.Serialize(msg));
                        }
                        catch { }
                    }));
                }
            });

            if (ok)
            {
                _store.InstalledChannel = info.Channel;
                _store.SaveConfig();
                _allowClose = true;
                Close();
            }
        }

        private ContextMenuStrip BuildTrayMenu()
        {
            ContextMenuStrip menu = new ContextMenuStrip();
            menu.Items.Add("Open Arkuzo", null, delegate { RestoreFromTray(); });
            menu.Items.Add("Check for Updates", null, delegate { RestoreFromTray(); CheckUpdatesManualAsync(); });
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("Pause / Resume", null, delegate
            {
                _manualPause = !_manualPause;
                _host.SetPaused(_manualPause);
                PushStatus();
            });
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("Exit", null, delegate
            {
                _allowClose = true;
                Close();
            });
            return menu;
        }
    }
}
