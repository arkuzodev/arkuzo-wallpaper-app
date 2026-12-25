using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace Arkuzo
{
    internal sealed partial class WindowWidgetManager : IDisposable
    {
        private readonly WallpaperStore _store;
        private readonly Control _marshalControl;
        private readonly JavaScriptSerializer _json = new JavaScriptSerializer();
        private readonly int _ownPid;
        private readonly string _restorePath;

        private readonly Dictionary<string, ActivePinnedWindow> _active = new Dictionary<string, ActivePinnedWindow>(StringComparer.OrdinalIgnoreCase);
        private readonly Dictionary<string, DateTime> _lastLaunchAttempt = new Dictionary<string, DateTime>(StringComparer.OrdinalIgnoreCase);
        private readonly Dictionary<string, DateTime> _lastManualClose = new Dictionary<string, DateTime>(StringComparer.OrdinalIgnoreCase);
        private readonly HashSet<string> _pendingAutoBind = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        private readonly WinEventDelegate _winEventProc;
        private readonly List<IntPtr> _hooks = new List<IntPtr>();
        private Timer _desktopRestoreTimer;
        private Timer _launchWatchTimer;
        private Timer _reenforceTimer;
        private int _launchWatchTicks;
        private bool _inAdjustMode;
        private bool _disposed;

        public event Action<PinnedWindowConfig, Rectangle> ExternalWindowDropped;
        public event Action<string> PinnedWindowClosed;

        public WindowWidgetManager(WallpaperStore store, Control marshalControl)
        {
            _store = store;
            _marshalControl = marshalControl;
            _ownPid = Process.GetCurrentProcess().Id;
            _restorePath = Path.Combine(_store.DataDir, "window_restore.json");
            _winEventProc = OnWinEvent;
        }

        public void Start()
        {
            if (_disposed) return;
            RecoverOrphanedWindows();
            InstallHooks();
            BindRunningPinnedWindows();
            IntPtr fg = GetForegroundWindow();
            if (fg != IntPtr.Zero && IsDesktopClassName(GetWindowClass(fg)))
            {
                OnDesktopFocusDetected();
            }
        }

        public void BindRunningPinnedWindows()
        {
            if (_disposed) return;
            bool configChanged = false;
            for (int i = 0; i < _store.PinnedWindows.Count; i++)
            {
                PinnedWindowConfig cfg = _store.PinnedWindows[i];
                if (cfg == null || string.IsNullOrEmpty(cfg.Id)) continue;

                ActivePinnedWindow existing;
                if (_active.TryGetValue(cfg.Id, out existing) && IsWindow(existing.Hwnd))
                {
                    continue;
                }
                if (existing != null) _active.Remove(cfg.Id);

                IntPtr runningHwnd = FindMatchingWindow(cfg);
                if (runningHwnd != IntPtr.Zero)
                {
                    string prevAumid = cfg.Aumid;
                    BindExistingWindow(cfg, runningHwnd);
                    if (!string.Equals(prevAumid, cfg.Aumid, StringComparison.Ordinal))
                    {
                        configChanged = true;
                    }
                }
            }
            if (configChanged)
            {
                _store.SaveConfig();
            }
        }

        private void InstallHooks()
        {
            if (_hooks.Count > 0) return;
            uint flags = WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS;
            IntPtr h1 = SetWinEventHook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND, IntPtr.Zero, _winEventProc, 0, 0, flags);
            IntPtr h2 = SetWinEventHook(EVENT_SYSTEM_MOVESIZESTART, EVENT_SYSTEM_MOVESIZEEND, IntPtr.Zero, _winEventProc, 0, 0, flags);
            IntPtr h3 = SetWinEventHook(EVENT_SYSTEM_MINIMIZEEND, EVENT_SYSTEM_MINIMIZEEND, IntPtr.Zero, _winEventProc, 0, 0, flags);
            IntPtr h4 = SetWinEventHook(EVENT_OBJECT_DESTROY, EVENT_OBJECT_DESTROY, IntPtr.Zero, _winEventProc, 0, 0, flags);
            if (h1 != IntPtr.Zero) _hooks.Add(h1);
            if (h2 != IntPtr.Zero) _hooks.Add(h2);
            if (h3 != IntPtr.Zero) _hooks.Add(h3);
            if (h4 != IntPtr.Zero) _hooks.Add(h4);
        }

        internal static bool IsDesktopClassName(string cls)
        {
            if (string.IsNullOrEmpty(cls)) return false;
            return cls == "Progman" || cls == "WorkerW" || cls == "DesktopWindowXamlSource";
        }

        private void OnWinEvent(IntPtr hWinEventHook, uint eventType, IntPtr hwnd,
            int idObject, int idChild, uint dwEventThread, uint dwmsEventTime)
        {
            if (_disposed) return;

            if (eventType == EVENT_OBJECT_DESTROY)
            {
                if (idObject != 0 || hwnd == IntPtr.Zero) return;
                ActivePinnedWindow closed = FindActiveByHwnd(hwnd);
                if (closed != null)
                {
                    string id = closed.Config.Id;
                    _active.Remove(id);
                    RemovePerPinnedHook(closed);
                    DisposeContour(closed);
                    _lastManualClose[id] = DateTime.UtcNow;
                    SaveRestoreState();
                    if (_inAdjustMode && PinnedWindowClosed != null)
                    {
                        PinnedWindowClosed(id);
                    }
                }
                return;
            }

            if (eventType == EVENT_OBJECT_LOCATIONCHANGE)
            {
                if (idObject != 0 || idChild != 0 || hwnd == IntPtr.Zero || _inAdjustMode) return;
                if (FindActiveByHwnd(hwnd) != null)
                {
                    ScheduleReenforceAll();
                }
                return;
            }

            if (eventType == EVENT_SYSTEM_FOREGROUND)
            {
                IntPtr fg = hwnd != IntPtr.Zero ? hwnd : GetForegroundWindow();
                if (fg != IntPtr.Zero)
                {
                    string cls = GetWindowClass(fg);
                    if (IsDesktopClassName(cls))
                    {
                        OnDesktopFocusDetected();
                        return;
                    }
                    ActivePinnedWindow pinnedFg = FindActiveByHwnd(fg);
                    if (pinnedFg != null && !_inAdjustMode)
                    {
                        // Keep pinned window above wallpaper at bottom z-order
                        PushToDesktopBottom(pinnedFg);
                    }
                }
                if (_active.Count > 0 && !_inAdjustMode)
                {
                    ScheduleReenforceAll();
                }
                return;
            }

            if (eventType == EVENT_SYSTEM_MINIMIZEEND)
            {
                IntPtr fg = GetForegroundWindow();
                if (fg != IntPtr.Zero && IsDesktopClassName(GetWindowClass(fg)))
                {
                    OnDesktopFocusDetected();
                }
                return;
            }

            // Pinned windows only move in Adjust Mode: stop a drag as it starts and undo what got through.
            if ((eventType == EVENT_SYSTEM_MOVESIZESTART || eventType == EVENT_SYSTEM_MOVESIZEEND) && !_inAdjustMode)
            {
                ActivePinnedWindow moved = FindActiveByHwnd(hwnd);
                if (moved != null && eventType == EVENT_SYSTEM_MOVESIZESTART) PostMessage(hwnd, WM_CANCELMODE, IntPtr.Zero, IntPtr.Zero);
                else if (moved != null) EnsurePinnedAppearance(moved, true);
                return;
            }

            if (eventType == EVENT_SYSTEM_MOVESIZEEND && _inAdjustMode && hwnd != IntPtr.Zero && idObject == 0)
            {
                if (IsPinnedWindow(hwnd)) return;
                uint pid;
                GetWindowThreadProcessId(hwnd, out pid);
                if ((int)pid == _ownPid) return;
                if (!IsEligibleCandidate(hwnd, false)) return;

                RECT r;
                if (!GetWindowRect(hwnd, out r)) return;
                Rectangle rect = Rectangle.FromLTRB(r.Left, r.Top, r.Right, r.Bottom);
                if (rect.Width < 80 || rect.Height < 60) return;

                PinnedWindowConfig cfg = PinWindow(hwnd, rect);
                if (cfg != null && ExternalWindowDropped != null)
                {
                    ExternalWindowDropped(cfg, GetPinnedRects()[cfg.Id]);
                }
            }
        }

        internal void OnDesktopFocusDetected()
        {
            if (_disposed || _inAdjustMode) return;

            // 1. Schedule a short 120ms restore so Win+D minimize sweep finishes first
            if (_desktopRestoreTimer == null)
            {
                _desktopRestoreTimer = new Timer();
                _desktopRestoreTimer.Interval = 120;
                _desktopRestoreTimer.Tick += delegate
                {
                    _desktopRestoreTimer.Stop();
                    RestoreMinimizedPinnedWindows();
                };
            }
            _desktopRestoreTimer.Stop();
            _desktopRestoreTimer.Start();

            // 2. Bind already-running matching windows or auto-launch missing ones
            BindRunningPinnedWindows();

            bool needWatch = false;
            DateTime now = DateTime.UtcNow;
            for (int i = 0; i < _store.PinnedWindows.Count; i++)
            {
                PinnedWindowConfig cfg = _store.PinnedWindows[i];
                if (cfg == null || string.IsNullOrEmpty(cfg.Id)) continue;

                ActivePinnedWindow existing;
                if (_active.TryGetValue(cfg.Id, out existing) && IsWindow(existing.Hwnd))
                {
                    continue;
                }

                if (!cfg.AutoLaunch || (cfg.NeedsAdmin && !Elevation.IsAdmin)) continue;
                // Already running, but with administrator rights we lack: starting it again would not help.
                if (FindMatchingWindow(cfg) != IntPtr.Zero) continue;

                string aumid = ResolveLaunchAumid(cfg);
                bool hasExe = !string.IsNullOrEmpty(cfg.ExePath) && File.Exists(cfg.ExePath);
                if (string.IsNullOrEmpty(aumid) && !hasExe) continue;

                DateTime lastLaunch;
                if (_lastLaunchAttempt.TryGetValue(cfg.Id, out lastLaunch) && (now - lastLaunch).TotalSeconds < 15.0)
                {
                    continue;
                }
                DateTime lastClosed;
                if (_lastManualClose.TryGetValue(cfg.Id, out lastClosed) && (now - lastClosed).TotalSeconds < 45.0)
                {
                    continue;
                }

                _lastLaunchAttempt[cfg.Id] = now;
                try
                {
                    if (!string.IsNullOrEmpty(aumid))
                    {
                        Process.Start(new ProcessStartInfo("explorer.exe", "shell:AppsFolder\\" + aumid) { UseShellExecute = true });
                    }
                    else
                    {
                        Elevation.OpenAsUser(cfg.ExePath);
                    }
                    _pendingAutoBind.Add(cfg.Id);
                    needWatch = true;
                }
                catch { }
            }

            if (needWatch)
            {
                StartLaunchWatcher();
            }
        }

        private void RestoreMinimizedPinnedWindows()
        {
            if (_disposed || _inAdjustMode) return;
            foreach (ActivePinnedWindow apw in _active.Values)
            {
                if (!IsWindow(apw.Hwnd)) continue;
                if (IsIconic(apw.Hwnd) || !IsWindowVisible(apw.Hwnd))
                {
                    ShowWindow(apw.Hwnd, SW_SHOWNOACTIVATE);
                    for (int w = 0; w < 10 && IsIconic(apw.Hwnd); w++)
                    {
                        System.Threading.Thread.Sleep(15);
                    }
                }
                EnsurePinnedAppearance(apw, true);
                ScheduleChildFillSettle(apw);
            }
        }

        private void InstallPerPinnedHook(ActivePinnedWindow apw)
        {
            if (_disposed || apw == null || apw.LocationHook != IntPtr.Zero || apw.Pid <= 0) return;
            uint flags = WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS;
            apw.LocationHook = SetWinEventHook(EVENT_OBJECT_LOCATIONCHANGE, EVENT_OBJECT_LOCATIONCHANGE, IntPtr.Zero, _winEventProc, (uint)apw.Pid, 0, flags);
        }

        private static void RemovePerPinnedHook(ActivePinnedWindow apw)
        {
            if (apw == null || apw.LocationHook == IntPtr.Zero) return;
            try { UnhookWinEvent(apw.LocationHook); } catch { }
            apw.LocationHook = IntPtr.Zero;
        }

        private void ScheduleReenforceAll()
        {
            if (_disposed || _inAdjustMode) return;
            if (_reenforceTimer == null)
            {
                _reenforceTimer = new Timer();
                _reenforceTimer.Interval = 80;
                _reenforceTimer.Tick += delegate
                {
                    _reenforceTimer.Stop();
                    if (_disposed || _inAdjustMode) return;
                    ReenforceAllPinned();
                };
            }
            _reenforceTimer.Stop();
            _reenforceTimer.Start();
        }

        internal void ReenforceAllPinned()
        {
            if (_disposed || _inAdjustMode) return;
            foreach (ActivePinnedWindow apw in _active.Values)
            {
                EnsurePinnedAppearance(apw, false);
            }
        }

        internal void RepositionPinned()
        {
            if (_disposed || _inAdjustMode) return;
            foreach (ActivePinnedWindow apw in _active.Values)
            {
                EnsurePinnedAppearance(apw, true);
            }
        }

        internal void EnsurePinnedAppearance(ActivePinnedWindow apw, bool forceReposition)
        {
            if (apw == null || !IsWindow(apw.Hwnd)) return;
            if (IsIconic(apw.Hwnd) || !IsWindowVisible(apw.Hwnd))
            {
                if (apw.Contour != null) apw.Contour.HideOverlay();
                return;
            }
            long curStyle = GetWindowLongPtr64(apw.Hwnd, GWL_STYLE).ToInt64();
            long framelessMask = WS_CAPTION | WS_THICKFRAME | WS_MINIMIZEBOX | WS_MAXIMIZEBOX | WS_SYSMENU | WS_BORDER | WS_MAXIMIZE | WS_MINIMIZE;
            bool styleReset = (curStyle & (WS_CAPTION | WS_THICKFRAME | WS_BORDER)) != 0;
            if (styleReset)
            {
                long framelessStyle = curStyle & ~framelessMask;
                SetWindowLongPtr64(apw.Hwnd, GWL_STYLE, new IntPtr(framelessStyle));
                SetWindowPos(apw.Hwnd, IntPtr.Zero, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED);
            }

            if (forceReposition || styleReset)
            {
                ApplyFramelessDwmAttributes(apw.Hwnd);
                long framelessStyle = GetWindowLongPtr64(apw.Hwnd, GWL_STYLE).ToInt64() & ~framelessMask;
                PlaceVisible(apw, HWND_BOTTOM, ToScreenRect(MonitorLayout.Current(), apw.Config), framelessStyle);
                return;
            }

            RECT rgnBox;
            int rgnType = GetWindowRgnBox(apw.Hwnd, out rgnBox);
            RECT wr;
            GetWindowRect(apw.Hwnd, out wr);
            // Some apps move themselves while dragged. Only the position counts: fighting over the size could loop.
            if (new Point(wr.Left, wr.Top) != apw.LastClipRect.Location)
            {
                EnsurePinnedAppearance(apw, true);
                return;
            }
            if (rgnType == 0 || Rectangle.FromLTRB(wr.Left, wr.Top, wr.Right, wr.Bottom) != apw.LastClipRect)
            {
                ApplyFramelessDwmAttributes(apw.Hwnd);
                ApplyCleanClipRegion(apw);
            }
        }

        private void StartLaunchWatcher()
        {
            if (_launchWatchTimer == null)
            {
                _launchWatchTimer = new Timer();
                _launchWatchTimer.Interval = 250;
                _launchWatchTimer.Tick += OnLaunchWatchTick;
            }
            _launchWatchTicks = 0;
            _launchWatchTimer.Stop();
            _launchWatchTimer.Start();
        }

        private void OnLaunchWatchTick(object sender, EventArgs e)
        {
            _launchWatchTicks++;
            if (_disposed || _pendingAutoBind.Count == 0 || _launchWatchTicks > 40)
            {
                _pendingAutoBind.Clear();
                _launchWatchTimer.Stop();
                return;
            }

            List<string> bound = new List<string>();
            foreach (string id in _pendingAutoBind)
            {
                PinnedWindowConfig cfg = FindConfig(id);
                if (cfg == null || _active.ContainsKey(id)) { bound.Add(id); continue; }     // bound meanwhile: a second window must not take its place
                IntPtr hwnd = FindMatchingWindow(cfg);
                if (hwnd != IntPtr.Zero)
                {
                    BindExistingWindow(cfg, hwnd);
                    bound.Add(id);
                }
            }
            for (int i = 0; i < bound.Count; i++) _pendingAutoBind.Remove(bound[i]);
            if (_pendingAutoBind.Count == 0) _launchWatchTimer.Stop();
        }

        public bool IsPinnedWindow(IntPtr hwnd)
        {
            if (hwnd == IntPtr.Zero) return false;
            foreach (ActivePinnedWindow apw in _active.Values)
            {
                if (apw.Hwnd == hwnd) return true;
            }
            return false;
        }

        public Dictionary<string, Rectangle> GetPinnedRects()
        {
            Dictionary<string, Rectangle> map = new Dictionary<string, Rectangle>(StringComparer.OrdinalIgnoreCase);
            for (int i = 0; i < _store.PinnedWindows.Count; i++)
            {
                PinnedWindowConfig cfg = _store.PinnedWindows[i];
                if (cfg == null || string.IsNullOrEmpty(cfg.Id)) continue;
                ActivePinnedWindow apw;
                if (_active.TryGetValue(cfg.Id, out apw) && IsWindow(apw.Hwnd))
                {
                    RECT r;
                    if (GetWindowRect(apw.Hwnd, out r))
                    {
                        map[cfg.Id] = ToVisible(r, apw.Insets);
                        continue;
                    }
                }
                map[cfg.Id] = ToScreenRect(MonitorLayout.Current(), cfg);
            }
            return map;
        }

        public Dictionary<string, string> GetPinnedLabels()
        {
            Dictionary<string, string> map = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            for (int i = 0; i < _store.PinnedWindows.Count; i++)
            {
                PinnedWindowConfig cfg = _store.PinnedWindows[i];
                if (cfg == null || string.IsNullOrEmpty(cfg.Id)) continue;
                string lbl = !string.IsNullOrEmpty(cfg.ProcessName) ? cfg.ProcessName : cfg.Title;
                if (string.IsNullOrEmpty(lbl)) lbl = "Window";
                map[cfg.Id] = lbl;
            }
            return map;
        }

        public List<WindowCandidate> GetCandidateWindows(List<IntPtr> extraIncludedHwnds)
        {
            List<WindowCandidate> list = new List<WindowCandidate>();
            EnumWindows(delegate(IntPtr hwnd, IntPtr lParam)
            {
                if (IsPinnedWindow(hwnd)) return true;
                if (!IsEligibleCandidate(hwnd, true)) return true;

                uint pid;
                GetWindowThreadProcessId(hwnd, out pid);
                string exePath;
                string procName;
                if (!TryGetProcessInfo(pid, out exePath, out procName)) return true;

                string title = GetWindowTitleText(hwnd);
                if (string.IsNullOrWhiteSpace(title)) return true;

                RECT r;
                if (!GetWindowRect(hwnd, out r)) return true;
                Rectangle rect = Rectangle.FromLTRB(r.Left, r.Top, r.Right, r.Bottom);

                WindowCandidate c = new WindowCandidate();
                c.Hwnd = hwnd;
                c.Title = title;
                c.ProcessName = procName;
                c.ExePath = exePath;
                c.ClassName = GetWindowClass(hwnd);
                c.Rect = rect;
                c.IconBitmap = ExtractWindowIconBitmap(hwnd, exePath);
                list.Add(c);
                return true;
            }, IntPtr.Zero);

            return list;
        }

        public PinnedWindowConfig PinWindow(IntPtr hwnd, Rectangle targetRect)
        {
            if (hwnd == IntPtr.Zero || !IsWindow(hwnd)) return null;
            ActivePinnedWindow already = FindActiveByHwnd(hwnd);
            if (already != null) return already.Config;
            if (!CanControl(hwnd)) return null;

            uint pid;
            GetWindowThreadProcessId(hwnd, out pid);
            string exePath;
            string procName;
            if (!TryGetProcessInfo(pid, out exePath, out procName))
            {
                exePath = "";
                procName = "App";
            }

            Rectangle origRect = GetNormalWindowRect(hwnd, targetRect);
            if (IsIconic(hwnd) || IsZoomed(hwnd))
            {
                ShowWindow(hwnd, SW_SHOWNORMAL);
                for (int w = 0; w < 10 && IsIconic(hwnd); w++)
                {
                    System.Threading.Thread.Sleep(15);
                }
            }

            long origStyle = GetWindowLongPtr64(hwnd, GWL_STYLE).ToInt64() & ~WS_MINIMIZE;
            long origExStyle = GetWindowLongPtr64(hwnd, GWL_EXSTYLE).ToInt64();

            PinnedWindowConfig cfg = new PinnedWindowConfig();
            cfg.Id = "win-" + Guid.NewGuid().ToString("N").Substring(0, 8);
            cfg.Title = GetWindowTitleText(hwnd);
            cfg.ExePath = exePath;
            cfg.ProcessName = procName;
            cfg.ClassName = GetWindowClass(hwnd);
            cfg.Aumid = TryGetProcessAumid(pid);
            cfg.AutoLaunch = true;
            cfg.NeedsAdmin = Elevation.IsAdminProcess(pid);
            ApplyScreenRectToConfig(MonitorLayout.Current(), cfg, targetRect);

            ActivePinnedWindow apw = new ActivePinnedWindow();
            apw.Config = cfg;
            apw.Hwnd = hwnd;
            apw.Pid = (int)pid;
            apw.OrigStyle = origStyle;
            apw.OrigExStyle = origExStyle;
            apw.OrigRect = origRect;
            apw.OrigTopMost = (origExStyle & WS_EX_TOPMOST) != 0;
            CaptureOrigDwmAttributes(apw);

            _active[cfg.Id] = apw;
            _store.PinnedWindows.Add(cfg);
            InstallPerPinnedHook(apw);

            ApplyPinnedWindowStyles(apw, targetRect);
            RECT actualR;
            if (GetWindowRect(hwnd, out actualR))
            {
                ApplyScreenRectToConfig(MonitorLayout.Current(), cfg, ToVisible(actualR, apw.Insets));
            }

            _store.SaveConfig();
            SaveRestoreState();
            ScheduleChildFillSettle(apw);
            return cfg;
        }

        // Windows refuses even a call that changes nothing when the window belongs to an admin app and we are not one.
        internal static bool CanControl(IntPtr hwnd)
        {
            return SetWindowPos(hwnd, IntPtr.Zero, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE);
        }

        private void BindExistingWindow(PinnedWindowConfig cfg, IntPtr hwnd)
        {
            if (cfg == null || hwnd == IntPtr.Zero || !IsWindow(hwnd) || !CanControl(hwnd)) return;
            Rectangle origRect = GetNormalWindowRect(hwnd, ToScreenRect(MonitorLayout.Current(), cfg));
            if (IsIconic(hwnd) || IsZoomed(hwnd))
            {
                ShowWindow(hwnd, SW_SHOWNORMAL);
                for (int w = 0; w < 10 && IsIconic(hwnd); w++)
                {
                    System.Threading.Thread.Sleep(15);
                }
            }

            uint pid;
            GetWindowThreadProcessId(hwnd, out pid);
            if (string.IsNullOrEmpty(cfg.Aumid))
            {
                cfg.Aumid = TryGetProcessAumid(pid);
            }

            long origStyle = GetWindowLongPtr64(hwnd, GWL_STYLE).ToInt64() & ~WS_MINIMIZE;
            long origExStyle = GetWindowLongPtr64(hwnd, GWL_EXSTYLE).ToInt64();

            ActivePinnedWindow apw = new ActivePinnedWindow();
            apw.Config = cfg;
            apw.Hwnd = hwnd;
            apw.Pid = (int)pid;
            apw.OrigStyle = origStyle;
            apw.OrigExStyle = origExStyle;
            apw.OrigRect = origRect;
            apw.OrigTopMost = (origExStyle & WS_EX_TOPMOST) != 0;
            CaptureOrigDwmAttributes(apw);

            _active[cfg.Id] = apw;
            InstallPerPinnedHook(apw);
            Rectangle targetRect = ToScreenRect(MonitorLayout.Current(), cfg);
            ApplyPinnedWindowStyles(apw, targetRect);
            SaveRestoreState();
            ScheduleChildFillSettle(apw);
        }

        public Rectangle UpdateWindowSlot(string id, Rectangle targetRect)
        {
            if (string.IsNullOrEmpty(id)) return targetRect;
            ActivePinnedWindow apw;
            if (!_active.TryGetValue(id, out apw) || !IsWindow(apw.Hwnd))
            {
                PinnedWindowConfig cfg = FindConfig(id);
                if (cfg != null) ApplyScreenRectToConfig(MonitorLayout.Current(), cfg, targetRect);
                return targetRect;
            }

            if (IsZoomed(apw.Hwnd)) ShowWindow(apw.Hwnd, SW_SHOWNORMAL);

            IntPtr zAfter = _inAdjustMode ? HWND_NOTOPMOST : HWND_BOTTOM;
            long curStyle = GetWindowLongPtr64(apw.Hwnd, GWL_STYLE).ToInt64();
            long framelessStyle = curStyle & ~(WS_CAPTION | WS_THICKFRAME | WS_MINIMIZEBOX | WS_MAXIMIZEBOX | WS_SYSMENU | WS_BORDER | WS_MAXIMIZE | WS_MINIMIZE);

            PlaceVisible(apw, zAfter, targetRect, framelessStyle);

            RECT actualR;
            Rectangle actualVisible = GetWindowRect(apw.Hwnd, out actualR)
                ? ToVisible(actualR, apw.Insets)
                : targetRect;

            ApplyScreenRectToConfig(MonitorLayout.Current(), apw.Config, actualVisible);
            return actualVisible;
        }

        public void UnpinWindow(string id, bool minimizeAfterRestore = false)
        {
            if (string.IsNullOrEmpty(id)) return;
            ActivePinnedWindow apw;
            if (_active.TryGetValue(id, out apw))
            {
                _active.Remove(id);
                RemovePerPinnedHook(apw);
                DisposeContour(apw);
                RestoreOriginalWindowState(apw, minimizeAfterRestore);
            }
            for (int i = _store.PinnedWindows.Count - 1; i >= 0; i--)
            {
                if (string.Equals(_store.PinnedWindows[i].Id, id, StringComparison.OrdinalIgnoreCase))
                {
                    _store.PinnedWindows.RemoveAt(i);
                }
            }
            _pendingAutoBind.Remove(id);
            _store.SaveConfig();
            SaveRestoreState();
        }

        public void SetHideFromTaskbar(bool hide)
        {
            foreach (ActivePinnedWindow apw in _active.Values)
            {
                if (!IsWindow(apw.Hwnd)) continue;
                ApplyTaskbarVisibility(apw, hide);
            }
        }

        public void SetAdjustMode(bool active)
        {
            _inAdjustMode = active;
            if (active)
            {
                BindRunningPinnedWindows();
            }
            foreach (ActivePinnedWindow apw in _active.Values)
            {
                if (!IsWindow(apw.Hwnd)) continue;
                if (active && apw.Contour != null) apw.Contour.HideOverlay();
                if (IsIconic(apw.Hwnd)) ShowWindow(apw.Hwnd, SW_SHOWNOACTIVATE);
                Rectangle r = ToOuter(ToScreenRect(MonitorLayout.Current(), apw.Config), apw.Insets);
                SetWindowPos(apw.Hwnd, active ? HWND_NOTOPMOST : HWND_BOTTOM, r.X, r.Y, r.Width, r.Height, SWP_NOACTIVATE | SWP_SHOWWINDOW);
                ApplyCleanClipRegion(apw);
            }
            if (!active)
            {
                _store.SaveConfig();
            }
        }

        private void SaveRestoreState()
        {
            try
            {
                Directory.CreateDirectory(_store.DataDir);
                if (_active.Count == 0)
                {
                    if (File.Exists(_restorePath)) File.Delete(_restorePath);
                    return;
                }
                List<Dictionary<string, object>> list = new List<Dictionary<string, object>>();
                foreach (ActivePinnedWindow apw in _active.Values)
                {
                    Dictionary<string, object> d = new Dictionary<string, object>();
                    d["hwnd"] = apw.Hwnd.ToInt64();
                    d["pid"] = apw.Pid;
                    d["origStyle"] = apw.OrigStyle;
                    d["origExStyle"] = apw.OrigExStyle;
                    d["x"] = apw.OrigRect.X;
                    d["y"] = apw.OrigRect.Y;
                    d["w"] = apw.OrigRect.Width;
                    d["h"] = apw.OrigRect.Height;
                    d["origTopMost"] = apw.OrigTopMost;
                    list.Add(d);
                }
                File.WriteAllText(_restorePath, _json.Serialize(list), Encoding.UTF8);
            }
            catch (Exception ex) { Log.Write("Remembering pinned windows", ex); }
        }

        private void RecoverOrphanedWindows()
        {
            try
            {
                if (!File.Exists(_restorePath)) return;
                string raw = File.ReadAllText(_restorePath, Encoding.UTF8);
                ArrayList arr = _json.Deserialize<ArrayList>(raw);
                if (arr != null)
                {
                    foreach (object item in arr)
                    {
                        Dictionary<string, object> d = item as Dictionary<string, object>;
                        if (d == null) continue;
                        IntPtr hwnd = new IntPtr(Convert.ToInt64(d["hwnd"]));
                        int savedPid = Convert.ToInt32(d["pid"]);
                        if (!IsWindow(hwnd)) continue;
                        uint curPid;
                        GetWindowThreadProcessId(hwnd, out curPid);
                        if ((int)curPid != savedPid) continue;

                        ActivePinnedWindow apw = new ActivePinnedWindow();
                        apw.Hwnd = hwnd;
                        apw.Pid = savedPid;
                        apw.OrigStyle = Convert.ToInt64(d["origStyle"]);
                        apw.OrigExStyle = Convert.ToInt64(d["origExStyle"]);
                        apw.OrigRect = new Rectangle(Convert.ToInt32(d["x"]), Convert.ToInt32(d["y"]), Convert.ToInt32(d["w"]), Convert.ToInt32(d["h"]));
                        apw.OrigTopMost = d.ContainsKey("origTopMost") && Convert.ToBoolean(d["origTopMost"]);
                        RestoreOriginalWindowState(apw, false);
                    }
                }
                File.Delete(_restorePath);
            }
            catch (Exception ex) { Log.Write("Restoring pinned windows", ex); }
        }

        public void Dispose()
        {
            if (_disposed) return;
            _disposed = true;
            for (int i = 0; i < _hooks.Count; i++)
            {
                try { UnhookWinEvent(_hooks[i]); } catch { }
            }
            _hooks.Clear();

            if (_desktopRestoreTimer != null)
            {
                _desktopRestoreTimer.Stop();
                _desktopRestoreTimer.Dispose();
                _desktopRestoreTimer = null;
            }
            if (_launchWatchTimer != null)
            {
                _launchWatchTimer.Stop();
                _launchWatchTimer.Dispose();
                _launchWatchTimer = null;
            }
            if (_reenforceTimer != null)
            {
                _reenforceTimer.Stop();
                _reenforceTimer.Dispose();
                _reenforceTimer = null;
            }

            List<ActivePinnedWindow> copy = new List<ActivePinnedWindow>(_active.Values);
            _active.Clear();
            for (int i = 0; i < copy.Count; i++)
            {
                RemovePerPinnedHook(copy[i]);
                DisposeContour(copy[i]);
                RestoreOriginalWindowState(copy[i], false);
            }
            try { if (File.Exists(_restorePath)) File.Delete(_restorePath); } catch { }
        }
    }
}
