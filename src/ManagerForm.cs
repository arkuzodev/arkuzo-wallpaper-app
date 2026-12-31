using System;
using System.Collections;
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
    internal sealed partial class ManagerForm : Form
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
        private const uint WM_QUIT_ARKUZO = 0x8002;     // Removal
        private static readonly uint TaskbarCreated = RegisterWindowMessage("TaskbarCreated");
        private bool _autostart;

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern uint RegisterWindowMessage(string name);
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
        private ContextMenuStrip _trayMenu;
        private readonly JavaScriptSerializer _json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
        private readonly bool _startMinimized;
        private readonly bool _noUpdate;
        private readonly System.Windows.Forms.Timer _updateTimer;

        private CoreWebView2Controller _uiController;
        private CoreWebView2 _uiWeb;
        private bool _uiAttaching;
        private bool _allowClose, _servicesDue;
        private LayoutOverlayForm _adjusting;       // Adjust Mode, while it is open
        private UpdateInfo _pendingUpdate;
        private string _dismissedPopupVersion;
        private bool _checkingUpdate;
        private readonly LibraryWatcher _library;
        private readonly MediaImport _media;
        private bool _selectedMissing;
        private const string PictureRoot = "https://pictures.arkuzo.local/";
        private readonly Dictionary<string, string> _pictures = new Dictionary<string, string>();   // only these files are handed out
        private string _workshopJson;

        public ManagerForm(WallpaperStore store, bool startMinimized, bool noUpdate)
        {
            _store = store;
            _startMinimized = startMinimized;
            _noUpdate = noUpdate;

            Text = "Arkuzo";
            FormBorderStyle = FormBorderStyle.None;
            Rectangle screen = Screen.PrimaryScreen.WorkingArea;
            Size = new Size(Math.Max(880, Math.Min(1240, screen.Width - 80)), Math.Max(560, Math.Min(780, screen.Height - 60)));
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
            _host.CalendarsChanged = PushFullState;
            _rotation = new ThemeRotation(_store, this, delegate { return _host.ShowsDefault; }, OnRotated);
            _telemetry = new SystemTelemetry();
            _audio = new AudioCapture();
            _watcher = new FullscreenWatcher();
            _watcher.Enabled = _store.AutoPause;
            _winWidgets = new WindowWidgetManager(_store, this);
            _watcher.IgnoreWindowPredicate = delegate(IntPtr h) { return _winWidgets.IsPinnedWindow(h); };

            _telemetry.TelemetryReady += delegate(string json) { _host.SendTelemetryJson(json); };
            _audio.AudioReady += delegate(string json) { _host.SendAudioJson(json); };
            _watcher.MonitorCoverStatesChanged += _host.SetMonitorCoverStates;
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
                _rotation.Check();
                _host.ShowThemes(null, true);       // a monitor that was covered may have missed a change
                SyncTelemetryState();
                SyncAudioCaptureState();
                if (IsHandleCreated) BeginInvoke(new Action(PushStatus));
            };
            _host.WidgetContent += delegate(Dictionary<string, object> content)
            {
                if (_uiWeb == null) return;
                try { _uiWeb.PostWebMessageAsJson(_json.Serialize(content)); } catch { }
            };
            _host.ProfilePicked += UseWidgetProfile;
            _host.PerformanceChanged += delegate { PushPerformance(); PushStatus(); };
            _host.BrowserLost += DisposeUi;       // comes back with Initialized
            _host.Initialized += delegate
            {
                SyncTelemetryState();
                SyncAudioCaptureState();
                if (Visible && _uiController == null && IsHandleCreated)
                {
                    BeginInvoke(new Action(delegate { AttachUiAsync(); }));
                }
                if (_servicesDue)
                {
                    _servicesDue = false;
                    StartServices();
                }
            };

            _library = new LibraryWatcher(this);
            _library.Changed += RefreshLibrary;
            _library.Ignores = _store.IsWidgetData;
            _media = new MediaImport(_store.ImportRoot, Path.Combine(_store.AppDir, "ui"));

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
            _updateTimer.Tick += async delegate { await PollUpdatesAsync(false); };

            Load += OnFormLoad;
            FormClosing += OnFormClosing;
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            // Lets a second, normal start bring up this window while it runs as administrator.
            ChangeWindowMessageFilterEx(Handle, WM_SHOW_ARKUZO, MSGFLT_ALLOW, IntPtr.Zero);
            ChangeWindowMessageFilterEx(Handle, WM_QUIT_ARKUZO, MSGFLT_ALLOW, IntPtr.Zero);
            ChangeWindowMessageFilterEx(Handle, TaskbarCreated, MSGFLT_ALLOW, IntPtr.Zero);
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
            if (m.Msg == WM_QUIT_ARKUZO)
            {
                _allowClose = true;
                Close();
                return;
            }
            if (m.Msg == TaskbarCreated) _host.OnExplorerRestarted();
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
            MediaImport.Sweep(_store.ImportRoot);
            try
            {
                _rotation.Start();
                RefreshAutostart();
                _servicesDue = true;
                await _host.InitializeAsync();
            }
            catch (Exception ex)
            {
                MessageBox.Show(Lang.T("WebView2 initialization failed:\n" + ex.Message), "Arkuzo", MessageBoxButtons.OK, MessageBoxIcon.Error);
            }
        }

        // Once, when the first wallpaper is up. That can also be after the browser failed and came back.
        private void StartServices()
        {
            UpdateInstaller.ConfirmStart(_store.AppDir);
            _winWidgets.Start();
            _watcher.Start();
            StartMcp();
            ReportFailedUpdate();
            if (!_noUpdate) StartStartupUpdateCheck();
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
                _uiWeb.SetVirtualHostNameToFolderMapping("arkuzo-ui.local", uiDir, CoreWebView2HostResourceAccessKind.Allow);    // the widgets in the preview
                if (Directory.Exists(_store.BuiltInRoot))
                {
                    _uiWeb.SetVirtualHostNameToFolderMapping("arkuzo.local", _store.BuiltInRoot, CoreWebView2HostResourceAccessKind.Allow);
                }

                ServePictures(_uiWeb);
                await OwnWidgetPages.Prepare(_uiWeb, _store, true);
                _uiWeb.WebMessageReceived += OnUiMessageReceived;
                _uiWeb.ProcessFailed += delegate(object s, CoreWebView2ProcessFailedEventArgs f)
                {
                    if (f.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited && _uiWeb == s) _uiWeb.Reload();
                };
                _uiWeb.Navigate("https://ui.arkuzo.local/index.html");
            }
            catch (Exception ex) { Log.Write("Opening the window", ex); }
            finally
            {
                _uiAttaching = false;
            }
        }

        private void DisposeUi()
        {
            _library.Stop();
            _workshopJson = null;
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
                    WatchLibrary();
                    PushFullState();
                    _library.Poke();       // themes may have changed while the window was closed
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
                    ApplyTheme(Convert.ToString(msg["id"]), msg.ContainsKey("device") ? Convert.ToString(msg["device"]) : "");
                }
                else if (type == "resetMonitorTheme")
                {
                    ResetMonitorTheme(Convert.ToString(msg["device"]));
                }
                else if (type == "setRotation")
                {
                    _rotation.Configure(msg["value"] as Dictionary<string, object>);
                    PushFullState();
                }
                else if (type == "setOption" || type == "previewOption")
                {
                    WallpaperItem cur = _store.Find(Convert.ToString(msg["theme"]));
                    if (cur != null)
                    {
                        string oid = Convert.ToString(msg["id"]);
                        object oval = msg.ContainsKey("value") ? msg["value"] : null;
                        if (!_host.ManuallyPaused) _watcher.PulseLiveEdit(3500);
                        if (type == "setOption") _store.SetOptionValue(cur.Id, oid, oval);
                        _host.SendSingleOption(cur.Id, oid, oval);
                        if (oid == cur.AudioOption) SyncAudioCaptureState();
                    }
                }
                else if (type == "setOverlay")
                {
                    string oid = Convert.ToString(msg["id"]);
                    object oval = msg.ContainsKey("value") ? msg["value"] : null;
                    if (!_host.ManuallyPaused) _watcher.PulseLiveEdit(3500);
                    _store.SetOverlayOption(oid, oval);
                    _host.SendOverlayConfig(_store.Overlay);
                    SyncTelemetryState();
                    PushProfiles();
                    if (oid == "weatherLocation") PlaceChanged();
                }
                else if (type == "widgetContent")
                {
                    if (Convert.ToBoolean(msg["wake"]) && !_host.ManuallyPaused) _watcher.PulseLiveEdit(1500);      // a covered wallpaper draws nothing to take a picture of
                    _host.RequestWidgetContent(Convert.ToString(msg["device"]), Convert.ToBoolean(msg["picture"]), Convert.ToInt32(msg["cover"]));
                }
                else if (type == "startAdjustWidgets")
                {
                    StartWidgetLayoutMode();
                }
                else if (type == "togglePause")
                {
                    _host.SetPaused(!_host.ManuallyPaused);
                    PushStatus();
                }
                else if (type == "setLanguage")
                {
                    SetLanguage(Convert.ToString(msg["value"]));
                }
                else if (type == "setAutoPause")
                {
                    SetAutoPause(Convert.ToBoolean(msg["value"]));
                }
                else if (type == "setPerformance")
                {
                    if (!_host.ManuallyPaused) _watcher.PulseLiveEdit(3500);
                    _host.SetPerformance(Convert.ToString(msg["quality"]), Convert.ToString(msg["batteryMode"]));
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
                    SetAutostart(Convert.ToBoolean(msg["value"]));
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
                        fbd.Description = Lang.T("Select a wallpaper folder containing index.html");
                        if (fbd.ShowDialog(this) == DialogResult.OK)
                        {
                            ImportThemesAsync(new List<string> { fbd.SelectedPath });
                        }
                    }
                }
                else if (type == "addMedia")
                {
                    BeginInvoke(new Action(PickMedia));
                }
                else if (type == "deleteThemes")
                {
                    DeleteThemes(TextList(msg["ids"]));
                }
                else if (type == "restoreThemes")
                {
                    RestoreThemes();
                }
                else if (type == "saveWidgetProfile")
                {
                    _store.SaveProfile(Convert.ToString(msg["name"]));
                    PushProfiles();
                }
                else if (type == "useWidgetProfile")
                {
                    UseWidgetProfile(Convert.ToString(msg["name"]));
                }
                else if (type == "renameWidgetProfile")
                {
                    _store.RenameProfile(Convert.ToString(msg["name"]), Convert.ToString(msg["to"]));
                    PushProfiles();
                }
                else if (type == "deleteWidgetProfile")
                {
                    _store.DeleteProfile(Convert.ToString(msg["name"]));
                    PushProfiles();
                }
                else if (type == "exportWidgetProfile")
                {
                    string shared = Convert.ToString(msg["name"]);
                    BeginInvoke(new Action(delegate { ExportWidgetProfile(shared); }));
                }
                else if (type == "importWidgetProfile")
                {
                    BeginInvoke(new Action(ImportWidgetProfile));
                }
                else if (type == "saveReport")
                {
                    BeginInvoke(new Action(SaveProblemReport));
                }
                else if (type == "saveBackup")
                {
                    BeginInvoke(new Action(SaveBackup));
                }
                else if (type == "restoreBackup")
                {
                    BeginInvoke(new Action(RestoreBackup));
                }
                else if (type == "dropThemes")
                {
                    List<string> paths = new List<string>();
                    foreach (object o in e.AdditionalObjects)
                    {
                        CoreWebView2File file = o as CoreWebView2File;
                        if (file != null && !string.IsNullOrEmpty(file.Path)) paths.Add(file.Path);
                    }
                    ImportThemesAsync(paths);
                }
                else if (type == "fetchWorkshop")
                {
                    bool force = msg.ContainsKey("force") && Convert.ToBoolean(msg["force"]);
                    bool poll = msg.ContainsKey("poll") && Convert.ToBoolean(msg["poll"]);
                    if (!poll || WindowState != FormWindowState.Minimized) FetchWorkshopAsync(force, poll);
                }
                else if (type == "installWorkshopTheme")
                {
                    string wid = Convert.ToString(msg.ContainsKey("id") ? msg["id"] : "");
                    Task ignored = InstallWorkshopThemeAsync(wid);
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
                else if (type.EndsWith("OwnWidget", StringComparison.Ordinal) || type == "setOwnWidgetInternet")
                {
                    OnOwnWidgetMessage(type, msg);
                }
                else if (type == "setMcp")
                {
                    SetMcp(msg);
                }
                else if (type == "setThemeInternet")
                {
                    string id = Convert.ToString(msg["id"]);
                    _store.InternetThemes.Remove(id);
                    if (Convert.ToBoolean(msg["value"])) _store.InternetThemes.Add(id);
                    ShowSelected(id);
                }
            }
            catch (Exception ex) { Log.Write("Message from the window", ex); }
        }

        private void SetLanguage(string language)
        {
            _store.Language = Lang.Normalize(language);
            _store.SaveConfig();
            Lang.Use(_store.Language, _store.AppDir);
            ContextMenuStrip old = _trayMenu;
            _trayMenu = BuildTrayMenu();
            _tray.ContextMenuStrip = _trayMenu;
            old.Dispose();
            _host.SendOverlayConfig(_store.Overlay);
            PushFullState();
        }

        private void SetAutoPause(bool on)
        {
            _store.AutoPause = on;
            _watcher.Enabled = on;
            _watcher.CheckNow();
            _store.SaveConfig();
        }

        private void WatchLibrary()
        {
            if (_uiWeb == null) return;
            Directory.CreateDirectory(_store.WorkshopRoot);
            Directory.CreateDirectory(_store.WidgetRoot);
            _library.Watch(new string[] { _store.WidgetRoot, _store.BuiltInRoot, _store.WorkshopRoot, Path.Combine(_store.AppDir, "workshop") }, _store.CustomFolders);
        }

        private void RefreshLibrary()
        {
            if (_uiWeb == null) return;
            if (_store.RefreshOwnWidgets()) ShowOwnWidgets();
            string before = _store.LibrarySignature();
            string selected = _store.SelectedId;
            _store.RefreshWallpapers();
            bool gone = _store.SelectedId != selected || _host.ShowsMissingTheme;
            if (gone && !_selectedMissing)
            {
                // An active theme is probably just being replaced. Look again before switching away from it.
                _selectedMissing = true;
                _store.SelectedId = selected;
                _library.Poke();
                return;
            }
            _selectedMissing = false;
            if (gone) ShowSelected();
            else _host.ShowThemes(null, true);      // a monitor's own theme may be back
            SyncAudioCaptureState();
            if (_store.LibrarySignature() != before || _store.SelectedId != selected) PushFullState();
            if (_workshopJson != null) FetchWorkshopAsync(false, true);
        }

        /// <summary>Brings every monitor to its theme. Changed themes are loaded again where they are shown.</summary>
        private void ShowSelected(params string[] changedThemes)
        {
            _store.SaveConfig();
            if (_store.GetSelected() != null) _rotation.Check();      // a change may have waited until a monitor follows the default again
            _host.ShowThemes(changedThemes, false);
            SyncAudioCaptureState();
        }

        private void PickMedia()
        {
            using (OpenFileDialog dialog = new OpenFileDialog())
            {
                dialog.Title = Lang.T("Add videos and pictures");
                dialog.Filter = MediaImport.DialogFilter();
                dialog.Multiselect = true;
                dialog.RestoreDirectory = true;
                if (dialog.ShowDialog(this) == DialogResult.OK) ImportThemesAsync(new List<string>(dialog.FileNames));
            }
        }

        private void ShowImportProgress(string text)
        {
            if (_uiWeb == null) return;
            Dictionary<string, object> msg = new Dictionary<string, object>();
            msg["type"] = "importProgress";
            msg["text"] = text;
            try { _uiWeb.PostWebMessageAsJson(_json.Serialize(msg)); } catch { }
        }

        private sealed class ImportResult
        {
            public readonly List<string> Added = new List<string>(), Problems = new List<string>();
            public readonly List<OwnWidget> Widgets = new List<OwnWidget>();
            public bool Foreign;
        }

        private async void ImportThemesAsync(List<string> paths)
        {
            try
            {
                ImportResult r = await ImportAsync(paths);
                if (_uiWeb == null) return;
                if (r.Widgets.Count > 0) TellWidgets(r.Widgets, "");
                Dictionary<string, object> msg = new Dictionary<string, object>();
                msg["type"] = "themesAdded";
                msg["names"] = r.Added;
                msg["foreign"] = r.Foreign;
                msg["error"] = string.Join(" ", r.Problems);
                _uiWeb.PostWebMessageAsJson(_json.Serialize(msg));
            }
            catch (Exception ex) { Log.Write("Adding themes", ex); }
        }

        /// <summary>Adds videos, pictures, themes and widgets. The window may be closed.</summary>
        private async Task<ImportResult> ImportAsync(List<string> paths)
        {
            CoreWebView2Environment env = _host.SharedEnvironment;
            Progress<string> progress = new Progress<string>(ShowImportProgress);
            ImportResult result = new ImportResult();
            List<string> problems = result.Problems;
            if (paths.Count == 0) problems.Add("Drop a video, a picture, a theme folder or a .zip file.");
            foreach (string path in paths)
            {
                string source = path;
                try
                {
                    if (MediaImport.Handles(source) && !Directory.Exists(source))
                    {
                        string media = await _media.AddAsync(env, source, progress);
                        _store.AddCustomFolder(media);
                        result.Added.Add(_store.TryReadTheme(media).Name);
                        continue;
                    }
                    bool zip = File.Exists(source) && string.Equals(Path.GetExtension(source), ".zip", StringComparison.OrdinalIgnoreCase);
                    bool manifest = File.Exists(source) && string.Equals(Path.GetFileName(source), WallpaperStore.WidgetFile, StringComparison.OrdinalIgnoreCase);
                    if (!zip && !manifest && !Directory.Exists(source))
                    {
                        problems.Add(Path.GetFileName(source) + " cannot be used. Arkuzo takes " + MediaImport.Formats + ", theme folders and .zip files.");
                        continue;
                    }
                    if (WallpaperStore.HoldsWidget(source))
                    {
                        result.Widgets.AddRange(_store.ImportWidgets(source));
                        continue;
                    }
                    List<string> themes = await Task.Run(delegate
                    {
                        return zip ? ThemeImport.Unzip(source, _store.ImportRoot, _store.TryReadTheme) : ThemeImport.Find(source, _store.TryReadTheme);
                    });
                    if (themes.Count == 0) problems.Add(Path.GetFileName(source) + " has no index.html, so it is not a theme.");
                    result.Foreign |= themes.Count > 0;
                    foreach (string theme in themes)
                    {
                        WallpaperItem known = _store.Wallpapers.Find(delegate(WallpaperItem w) { return string.Equals(w.FolderPath, theme, StringComparison.OrdinalIgnoreCase); });
                        if (known == null) _store.AddCustomFolder(theme);
                        else if (_host.IsShowing(known.Id))
                        {
                            _store.RefreshWallpapers();     // a newer copy of the active theme may start from another page
                            ShowSelected(known.Id);
                        }
                        result.Added.Add(_store.TryReadTheme(theme).Name);
                    }
                }
                catch (Exception ex)
                {
                    problems.Add("Could not add " + Path.GetFileName(source) + ": " + ex.Message);
                }
            }
            if (IsDisposed) return result;
            _store.RefreshWallpapers();
            if (_host.ShowsMissingTheme) ShowSelected();
            if (result.Widgets.Count > 0) ShowOwnWidgets();
            WatchLibrary();
            PushFullState();
            return result;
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
                    w["version"] = item.Version;
                    WorkshopThemeInfo known = item.IsWorkshop && item.Tags.Count == 0 ? WorkshopService.Known(item.Id) : null;
                    w["category"] = known != null ? known.Category : item.Category;
                    w["tags"] = known != null ? known.Tags : item.Tags;
                    w["ownCopy"] = _store.IsOwnCopy(item);
                    if (ThemeAccess.IsImported(item) && !MediaImport.IsMedia(item)) w["internet"] = _store.InternetThemes.Contains(item.Id);
                    w["imageUrl"] = GetImageUrl(item);

                    w["options"] = WallpaperStore.DescribeOptions(item.Options);
                    wps.Add(w);
                }

                Rectangle b = Screen.PrimaryScreen.Bounds;
                Dictionary<string, object> data = new Dictionary<string, object>();
                data["wallpapers"] = wps;
                data["selectedId"] = sel != null ? sel.Id : "";
                data["favorites"] = _store.Favorites;
                data["paused"] = _host.IsPaused;
                data["pausedOnBattery"] = _host.PausedOnBattery;
                data["pausedByHand"] = _host.ManuallyPaused;
                data["autoPause"] = _store.AutoPause;
                data["startup"] = _autostart;
                data["hidePinnedFromTaskbar"] = _store.HidePinnedFromTaskbar;
                data["runAsAdmin"] = _store.RunAsAdmin;
                data["appVersion"] = AutoUpdater.CurrentVersion;
                data["updateChannel"] = _store.UpdateChannel;
                data["installedChannel"] = _store.InstalledChannel;
                data["devMode"] = _noUpdate;
                data["resolution"] = string.Format("{0}×{1}", b.Width, b.Height);
                data["options"] = sel != null ? _store.GetUserOptions(sel) : new Dictionary<string, object>();
                data["overlay"] = _store.Overlay;
                data["ownWidgets"] = _store.DescribeOwnWidgets();
                data["widgetProfiles"] = _store.DescribeProfiles();
                data["hiddenThemes"] = _store.HiddenThemes.Count;
                data["language"] = Lang.Current;
                data["languageSetting"] = _store.Language;
                data["monitors"] = _host.GetMonitorStatusList();
                AddThemeState(data);
                data["performance"] = PerformanceData();
                data["mcp"] = McpState();

                Dictionary<string, object> msg = new Dictionary<string, object>();
                msg["type"] = "state";
                msg["data"] = data;
                _uiWeb.PostWebMessageAsJson(_json.Serialize(msg));
            }
            catch (Exception ex) { Log.Write("Sending the state", ex); }
        }

        private string GetImageUrl(WallpaperItem item)
        {
            if (string.IsNullOrEmpty(item.ImageFile) || !File.Exists(item.ImageFile)) return "";
            if (item.IsBuiltIn)
            {
                string rel = Path.GetFileName(item.ImageFile);
                return "https://arkuzo.local/" + Uri.EscapeDataString(item.Id) + "/" + rel;
            }
            return LocalImageUrl(item.ImageFile);
        }

        /// <summary>A link the page can load. Embedding the picture would break the message: it may not exceed 2 MB.</summary>
        private string LocalImageUrl(string file)
        {
            if (string.IsNullOrEmpty(file) || !File.Exists(file)) return "";
            string url = PictureRoot + Uri.EscapeDataString(file) + "?v=" + File.GetLastWriteTimeUtc(file).Ticks;
            _pictures[url] = file;
            return url;
        }

        private void ServePictures(CoreWebView2 web)
        {
            web.AddWebResourceRequestedFilter(PictureRoot + "*", CoreWebView2WebResourceContext.Image);
            web.WebResourceRequested += delegate(object sender, CoreWebView2WebResourceRequestedEventArgs e)
            {
                string file;
                // ambient.js asks a second time, to read the colors. That needs its own address and the permission below.
                if (!_pictures.TryGetValue(e.Request.Uri.Replace("&tint", ""), out file)) return;
                try
                {
                    e.Response = web.Environment.CreateWebResourceResponse(new MemoryStream(File.ReadAllBytes(file)), 200, "OK", "Cache-Control: max-age=31536000\r\nAccess-Control-Allow-Origin: *");
                }
                catch { }
            };
        }

        private void PushStatus()
        {
            if (_uiWeb == null) return;
            try
            {
                Dictionary<string, object> msg = new Dictionary<string, object>();
                msg["type"] = "status";
                msg["paused"] = _host.IsPaused;
                msg["pausedOnBattery"] = _host.PausedOnBattery;
                msg["pausedByHand"] = _host.ManuallyPaused;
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
            if (_adjusting != null)
            {
                _adjusting.Close();     // brings this window back itself
                return;
            }
            if (_uiController != null && !ShowInTaskbar)
            {
                DisposeUi();
            }
            if (!ShowInTaskbar) ShowInTaskbar = true;
            Show();
            if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
            Activate();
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
            _allowClose = true;
            if (_adjusting != null) _adjusting.Close();     // saves the places and brings the other windows back
            _store.SavePending();
            DisposeUi();
            _media.Stop();
            StopMcp();
            _library.Dispose();
            _rotation.Dispose();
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

        // Asked once: Windows needs a moment to answer. Also moves the entry when the folder or the administrator mode changed.
        private async void RefreshAutostart()
        {
            bool admin = _store.RunAsAdmin;
            _autostart = await Task.Run(delegate
            {
                bool on = Autostart.IsEnabled();
                if (on && Elevation.IsAdmin && !_noUpdate) Autostart.Set(true, admin, Application.ExecutablePath);
                return on;
            });
            PushFullState();
        }

        private void SetAutostart(bool on)
        {
            if (Autostart.Set(on, _store.RunAsAdmin, Application.ExecutablePath)) _autostart = on;
            else
            {
                _autostart = Autostart.IsEnabled();
                PushFullState();
            }
        }

        private void SetRunAsAdmin(bool admin)
        {
            _store.RunAsAdmin = admin;
            _store.SaveConfig();
            if (_autostart && Elevation.IsAdmin) Autostart.Set(true, admin, Application.ExecutablePath);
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
            _audio.SetActive(_host.WantsAudio);
        }

        private void StartWidgetLayoutMode()
        {
            if (_adjusting != null) return;
            _watcher.SuppressPause = true;
            _watcher.CheckNow();
            _host.SetArranging(true);
            _host.RequestWidgetBounds();
            Hide();
            _winWidgets.BindRunningPinnedWindows();
            List<IntPtr> minimizedWindows = FullscreenWatcher.MinimizeOtherWindows(Process.GetCurrentProcess().Id, delegate(IntPtr h) { return _winWidgets.IsPinnedWindow(h); });
            _winWidgets.SetAdjustMode(true);

            Dictionary<string, Rectangle> initial = new Dictionary<string, Rectangle>(_host.LatestWidgetBounds, StringComparer.OrdinalIgnoreCase);

            // A widget the page has not reported yet starts with its usual size at its saved place.
            Dictionary<string, Size> usual = new Dictionary<string, Size>
            {
                { "clock", new Size(240, 100) }, { "pc", new Size(316, 320) }, { "weather", new Size(274, 175) },
                { "gpu", new Size(274, 200) }, { "agents", new Size(296, 190) }, { "music", new Size(420, 58) },
                { "profiles", new Size(240, 150) }
            };
            Dictionary<string, string> ownNames = new Dictionary<string, string>();
            foreach (OwnWidget w in _store.OwnWidgets)
            {
                usual[w.Key] = new Size(w.Width, w.Height);
                ownNames[w.Key] = w.Name;
            }
            Dictionary<string, double> scales = new Dictionary<string, double>(StringComparer.OrdinalIgnoreCase);
            foreach (KeyValuePair<string, Size> w in usual)
            {
                scales[w.Key] = _store.OverlayNumber(w.Key + "Scale", 1.0);
                if (!_store.IsWidgetOn(w.Key) || initial.ContainsKey(w.Key)) continue;
                Rectangle screen = _host.GetWidgetMonitorBounds(w.Key);
                initial[w.Key] = new Rectangle(screen.X + (int)(_store.OverlayNumber(w.Key + "X", 0.03) * screen.Width),
                    screen.Y + (int)(_store.OverlayNumber(w.Key + "Y", 0.04) * screen.Height), w.Value.Width, w.Value.Height);
            }

            LayoutOverlayForm layoutForm = new LayoutOverlayForm(_host.GetMonitorAreas(), initial, scales, ownNames);
            layoutForm.Units = _host.WidgetUnits;
            _adjusting = layoutForm;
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
                    MessageBox.Show(layoutForm, Lang.T("This app runs with administrator rights, so Arkuzo is not allowed to move it.\n\nTurn on \"Grant administrator rights\" in Arkuzo's Settings to pin it."),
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
            layoutForm.ShapeChanged += delegate(string key, double w, double h)
            {
                _store.Overlay[key + "W"] = w;
                _store.Overlay[key + "H"] = h;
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
                foreach (string key in usual.Keys) resetSc[key] = 1.0;
                layoutForm.UpdateScales(resetSc);
                _host.SendOverlayConfig(_store.Overlay);
                _host.RequestWidgetBounds();
            };
            layoutForm.FormClosed += delegate
            {
                _adjusting = null;
                _host.SetArranging(false);
                _host.WidgetBoundsUpdated -= boundsHandler;
                _winWidgets.ExternalWindowDropped -= extDropHandler;
                _winWidgets.PinnedWindowClosed -= extClosedHandler;
                _host.DisplayChanged -= displayHandler;
                _winWidgets.SetAdjustMode(false);
                _watcher.SuppressPause = false;
                _watcher.CheckNow();
                _store.SaveConfig();
                layoutForm.Dispose();
                FullscreenWatcher.RestoreWindows(minimizedWindows);
                if (!_allowClose && !Disposing)
                {
                    RestoreFromTray();
                    PushFullState();
                }
            };
            layoutForm.Show();
        }

        private void SyncTelemetryState()
        {
            bool pc = _store.IsWidgetOn("pc"), gpu = _store.IsWidgetOn("gpu"), agents = _store.IsWidgetOn("agents");
            foreach (OwnWidget w in _store.OwnWidgets) if (w.Pc && _store.IsWidgetOn(w.Key)) pc = gpu = true;
            _telemetry.SetWanted(pc, gpu, agents);
            _telemetry.SetPaused(_host.IsPaused || !(pc || gpu || agents));
            SyncAudioCaptureState();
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
                if (updated.Exists(_host.IsShowing)) ShowSelected(updated.ToArray());
                if (_uiWeb != null)
                {
                    PushFullState();
                    FetchWorkshopAsync(false);
                }
            }
            catch (Exception ex) { Log.Write("Updating Workshop themes", ex); }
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
                            string balloonTitle = Lang.T("Arkuzo v" + info.LatestVersion + " Available");
                            string balloonBody = BuildChangelogBalloonText(info);
                            _tray.ShowBalloonTip(5000, balloonTitle, balloonBody, ToolTipIcon.Info);
                        }
                        catch (Exception ex) { Log.Write("Checking for updates", ex); }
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
                return Lang.T("Version " + (info != null ? info.LatestVersion : "") + " is ready. Click to view & install.");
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
                sb.Append(Lang.T(string.Format("(+{0} more — click to open)", info.Notes.Count - 3)));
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
                    catch (Exception ex) { Log.Write("Checking for updates", ex); }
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

        private async void FetchWorkshopAsync(bool force, bool onlyChanges = false)
        {
            WorkshopFetchResult res = await WorkshopService.FetchThemesAsync(_store.WorkshopRoot, force);
            if (_uiWeb == null) return;
            if (onlyChanges && !string.IsNullOrEmpty(res.Error)) return;   // keep showing the list that worked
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
                    d["imageUrl"] = (t.ImageUrl ?? "").StartsWith("https:") ? t.ImageUrl : LocalImageUrl(t.ImageUrl);
                    d["version"] = t.Version ?? "1.0.0";
                    d["installedVersion"] = t.InstalledVersion ?? "";
                    d["installed"] = t.Installed;
                    d["hasUpdate"] = t.HasUpdate;
                    d["category"] = t.Category ?? "";
                    d["tags"] = t.Tags ?? new ArrayList();
                    d["added"] = t.Added ?? "";
                    d["updated"] = t.Updated ?? "";
                    d["size"] = t.Size;
                    d["options"] = t.Options;
                    d["film"] = t.FilmUrl;
                    list.Add(d);
                }

                Dictionary<string, object> msg = new Dictionary<string, object>();
                msg["type"] = "workshopList";
                msg["items"] = list;
                msg["error"] = res.Error ?? "";
                string json = _json.Serialize(msg);
                if (onlyChanges && json == _workshopJson) return;
                _workshopJson = json;
                _uiWeb.PostWebMessageAsJson(json);
            }
            catch (Exception ex) { Log.Write("Reading the Workshop", ex); }
        }

        private async void SetMonitorEnabledUiAsync(string deviceName, bool enabled)
        {
            await SetMonitorEnabledAsync(deviceName, enabled);
        }

        private async Task SetMonitorEnabledAsync(string deviceName, bool enabled)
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

        private async Task<bool> InstallWorkshopThemeAsync(string id)
        {
            int shown = -1;
            bool ok = await WorkshopService.InstallThemeAsync(id, _store.WorkshopRoot, delegate(long done, long total)
            {
                int percent = total > 0 ? (int)(done * 100 / total) : 0;
                if (percent == shown) return;
                shown = percent;
                try { BeginInvoke((Action)delegate { PostInstallProgress(id, done, total); }); }
                catch (InvalidOperationException) { }   // the window closed meanwhile; the theme is still installed
            });
            if (ok)
            {
                _store.RefreshWallpapers();
                if (_host.IsShowing(id) || _host.ShowsMissingTheme) ShowSelected(id);
                PushFullState();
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
                catch (Exception ex) { Log.Write("Installing a Workshop theme", ex); }
            }

            FetchWorkshopAsync(false);
            return ok;
        }

        private void PostInstallProgress(string id, long done, long total)
        {
            if (_uiWeb == null) return;
            Dictionary<string, object> msg = new Dictionary<string, object>();
            msg["type"] = "workshopProgress";
            msg["id"] = id;
            msg["done"] = done;
            msg["total"] = total;
            try { _uiWeb.PostWebMessageAsJson(_json.Serialize(msg)); }
            catch (Exception ex) { Log.Write("Installing a Workshop theme", ex); }
        }

        private void UninstallWorkshopTheme(string id)
        {
            WorkshopService.UninstallTheme(id, _store.WorkshopRoot);
            _store.RefreshWallpapers();
            _store.ForgetTheme(id);
            if (_host.ShowsMissingTheme) ShowSelected();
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
            bool ok = await AutoUpdater.DownloadAndInstallAsync(info, _store.AppDir, _store.InstalledChannel, delegate(int pct, string status)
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
                        catch (Exception ex) { Log.Write("Installing the update", ex); }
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

        private void ReportFailedUpdate()
        {
            string installedChannel;
            string message = UpdateInstaller.TakeFailure(_store.AppDir, out installedChannel);
            if (message == null) return;
            _store.InstalledChannel = AutoUpdater.NormalizeChannel(installedChannel);
            _store.SaveConfig();
            BeginInvoke(new Action(delegate { MessageBox.Show(this, Lang.T(message), "Arkuzo", MessageBoxButtons.OK, MessageBoxIcon.Warning); }));
        }
    }
}
