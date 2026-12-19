using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace Arkuzo
{
    internal sealed class WindowCandidate
    {
        public IntPtr Hwnd;
        public string Title;
        public string ProcessName;
        public string ExePath;
        public string ClassName;
        public Rectangle Rect;
        public Bitmap IconBitmap;
    }

    internal sealed class ActivePinnedWindow
    {
        public PinnedWindowConfig Config;
        public IntPtr Hwnd;
        public int Pid;
        public long OrigStyle;
        public long OrigExStyle;
        public Rectangle OrigRect;
        public bool OrigTopMost;
    }

    internal sealed class WindowWidgetManager : IDisposable
    {
        private delegate bool EnumWindowsProc(IntPtr hwnd, IntPtr lParam);
        private delegate void WinEventDelegate(IntPtr hWinEventHook, uint eventType, IntPtr hwnd,
            int idObject, int idChild, uint dwEventThread, uint dwmsEventTime);

        [StructLayout(LayoutKind.Sequential)]
        private struct RECT
        {
            public int Left, Top, Right, Bottom;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct POINT { public int X, Y; }

        [StructLayout(LayoutKind.Sequential)]
        private struct WINDOWPLACEMENT
        {
            public int length;
            public int flags;
            public int showCmd;
            public POINT ptMinPosition;
            public POINT ptMaxPosition;
            public RECT rcNormalPosition;
        }

        [DllImport("user32.dll")]
        private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

        [DllImport("user32.dll")]
        private static extern bool EnumChildWindows(IntPtr hWndParent, EnumWindowsProc lpEnumFunc, IntPtr lParam);

        [DllImport("user32.dll")]
        private static extern bool IsWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool IsWindowVisible(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool IsIconic(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool IsZoomed(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

        [DllImport("user32.dll")]
        private static extern bool GetClientRect(IntPtr hWnd, out RECT lpRect);

        [DllImport("user32.dll")]
        private static extern bool PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);

        [DllImport("user32.dll")]
        private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        [DllImport("user32.dll")]
        private static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);

        [DllImport("user32.dll")]
        private static extern bool GetWindowPlacement(IntPtr hWnd, ref WINDOWPLACEMENT lpwndpl);

        [DllImport("user32.dll")]
        private static extern bool SetWindowPlacement(IntPtr hWnd, [In] ref WINDOWPLACEMENT lpwndpl);

        [DllImport("user32.dll")]
        private static extern bool RedrawWindow(IntPtr hWnd, IntPtr lprcUpdate, IntPtr hrgnUpdate, uint flags);

        [DllImport("user32.dll")]
        private static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam, uint fuFlags, uint uTimeout, out IntPtr lpdwResult);

        [DllImport("user32.dll", EntryPoint = "GetClassLongPtr")]
        private static extern IntPtr GetClassLongPtr64(IntPtr hWnd, int nIndex);

        [DllImport("user32.dll")]
        private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

        [DllImport("user32.dll", EntryPoint = "GetWindowLongPtr")]
        private static extern IntPtr GetWindowLongPtr64(IntPtr hWnd, int nIndex);

        [DllImport("user32.dll", EntryPoint = "SetWindowLongPtr")]
        private static extern IntPtr SetWindowLongPtr64(IntPtr hWnd, int nIndex, IntPtr dwNewLong);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

        [DllImport("user32.dll")]
        private static extern int GetWindowTextLength(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        [DllImport("user32.dll")]
        private static extern IntPtr SetWinEventHook(uint eventMin, uint eventMax, IntPtr hmodWinEventProc,
            WinEventDelegate lpfnWinEventProc, uint idProcess, uint idThread, uint dwFlags);

        [DllImport("user32.dll")]
        private static extern bool UnhookWinEvent(IntPtr hWinEventHook);

        [DllImport("dwmapi.dll")]
        private static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out int pvAttribute, int cbAttribute);

        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr hwnd, int dwAttribute, ref int pvAttribute, int cbAttribute);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, uint dwProcessId);

        [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
        private static extern bool QueryFullProcessImageName(IntPtr hProcess, uint dwFlags, StringBuilder lpExeName, ref int lpdwSize);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool CloseHandle(IntPtr hObject);

        private const int GWL_STYLE = -16;
        private const int GWL_EXSTYLE = -20;

        private const long WS_CAPTION = 0x00C00000L;
        private const long WS_THICKFRAME = 0x00040000L;
        private const long WS_MINIMIZEBOX = 0x00020000L;
        private const long WS_MAXIMIZEBOX = 0x00010000L;
        private const long WS_SYSMENU = 0x00080000L;
        private const long WS_BORDER = 0x00800000L;
        private const long WS_MAXIMIZE = 0x01000000L;
        private const long WS_MINIMIZE = 0x20000000L;

        private const long WS_EX_DLGMODALFRAME = 0x00000001L;
        private const long WS_EX_WINDOWEDGE = 0x00000100L;
        private const long WS_EX_CLIENTEDGE = 0x00000200L;
        private const long WS_EX_STATICEDGE = 0x00020000L;
        private const long WS_EX_TOOLWINDOW = 0x00000080L;
        private const long WS_EX_APPWINDOW = 0x00040000L;
        private const long WS_EX_TOPMOST = 0x00000008L;

        private static readonly IntPtr HWND_BOTTOM = new IntPtr(1);
        private static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);
        private static readonly IntPtr HWND_NOTOPMOST = new IntPtr(-2);

        private const uint SWP_NOSIZE = 0x0001;
        private const uint SWP_NOMOVE = 0x0002;
        private const uint SWP_NOZORDER = 0x0004;
        private const uint SWP_NOACTIVATE = 0x0010;
        private const uint SWP_FRAMECHANGED = 0x0020;
        private const uint SWP_SHOWWINDOW = 0x0040;

        private const int SW_HIDE = 0;
        private const int SW_SHOWNORMAL = 1;
        private const int SW_SHOWNOACTIVATE = 4;
        private const int SW_MINIMIZE = 6;
        private const int SW_SHOWMINNOACTIVE = 7;
        private const int SW_RESTORE = 9;
        private const uint WM_SIZE = 0x0005;
        private const uint WM_GETICON = 0x007F;
        private const uint WM_SYSCOMMAND = 0x0112;
        private const int SC_MINIMIZE = 0xF020;
        private const int ICON_SMALL = 0;
        private const int ICON_BIG = 1;
        private const int ICON_SMALL2 = 2;
        private const int GCLP_HICON = -14;
        private const int GCLP_HICONSM = -34;
        private const uint SMTO_ABORTIFHUNG = 0x0002;
        private const uint RDW_INVALIDATE = 0x0001;
        private const uint RDW_ERASE = 0x0004;
        private const uint RDW_ALLCHILDREN = 0x0080;
        private const uint RDW_UPDATENOW = 0x0100;
        private const uint RDW_FRAME = 0x0400;

        private const int DWMWA_CLOAKED = 14;
        private const int DWMWA_WINDOW_CORNER_PREFERENCE = 33;
        private const int DWMWCP_ROUND = 2;
        private const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;

        private const uint EVENT_SYSTEM_FOREGROUND = 0x0003;
        private const uint EVENT_SYSTEM_MOVESIZEEND = 0x000B;
        private const uint EVENT_SYSTEM_MINIMIZEEND = 0x0017;
        private const uint EVENT_OBJECT_DESTROY = 0x8001;
        private const uint WINEVENT_OUTOFCONTEXT = 0x0000;
        private const uint WINEVENT_SKIPOWNPROCESS = 0x0002;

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
        }

        private void InstallHooks()
        {
            if (_hooks.Count > 0) return;
            uint flags = WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS;
            IntPtr h1 = SetWinEventHook(EVENT_SYSTEM_FOREGROUND, EVENT_SYSTEM_FOREGROUND, IntPtr.Zero, _winEventProc, 0, 0, flags);
            IntPtr h2 = SetWinEventHook(EVENT_SYSTEM_MOVESIZEEND, EVENT_SYSTEM_MOVESIZEEND, IntPtr.Zero, _winEventProc, 0, 0, flags);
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
                    _lastManualClose[id] = DateTime.UtcNow;
                    SaveRestoreState();
                    if (_inAdjustMode && PinnedWindowClosed != null)
                    {
                        PinnedWindowClosed(id);
                    }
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
                        PushToDesktopBottom(pinnedFg.Hwnd);
                    }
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
                    ExternalWindowDropped(cfg, rect);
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
                if (existing != null) _active.Remove(cfg.Id);

                if (!cfg.AutoLaunch) continue;

                IntPtr runningHwnd = FindMatchingWindow(cfg);
                if (runningHwnd != IntPtr.Zero)
                {
                    BindExistingWindow(cfg, runningHwnd);
                    continue;
                }

                if (string.IsNullOrEmpty(cfg.ExePath) || !File.Exists(cfg.ExePath)) continue;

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
                    ProcessStartInfo psi = new ProcessStartInfo(cfg.ExePath);
                    psi.UseShellExecute = true;
                    Process.Start(psi);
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
                }
                Rectangle r = ToScreenRect(apw.Config);
                SetWindowPos(apw.Hwnd, HWND_BOTTOM, r.X, r.Y, r.Width, r.Height, SWP_NOACTIVATE | SWP_SHOWWINDOW);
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
                if (cfg == null) { bound.Add(id); continue; }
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
            foreach (ActivePinnedWindow apw in _active.Values)
            {
                if (!IsWindow(apw.Hwnd)) continue;
                RECT r;
                if (GetWindowRect(apw.Hwnd, out r))
                {
                    map[apw.Config.Id] = Rectangle.FromLTRB(r.Left, r.Top, r.Right, r.Bottom);
                }
                else
                {
                    map[apw.Config.Id] = ToScreenRect(apw.Config);
                }
            }
            return map;
        }

        public Dictionary<string, string> GetPinnedLabels()
        {
            Dictionary<string, string> map = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            foreach (ActivePinnedWindow apw in _active.Values)
            {
                string lbl = !string.IsNullOrEmpty(apw.Config.ProcessName) ? apw.Config.ProcessName : apw.Config.Title;
                if (string.IsNullOrEmpty(lbl)) lbl = "Window";
                map[apw.Config.Id] = lbl;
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
            cfg.AutoLaunch = true;
            ApplyScreenRectToConfig(cfg, targetRect);

            ActivePinnedWindow apw = new ActivePinnedWindow();
            apw.Config = cfg;
            apw.Hwnd = hwnd;
            apw.Pid = (int)pid;
            apw.OrigStyle = origStyle;
            apw.OrigExStyle = origExStyle;
            apw.OrigRect = origRect;
            apw.OrigTopMost = (origExStyle & WS_EX_TOPMOST) != 0;

            _active[cfg.Id] = apw;
            _store.PinnedWindows.Add(cfg);

            ApplyPinnedWindowStyles(apw, targetRect);
            RECT actualR;
            if (GetWindowRect(hwnd, out actualR))
            {
                ApplyScreenRectToConfig(cfg, Rectangle.FromLTRB(actualR.Left, actualR.Top, actualR.Right, actualR.Bottom));
            }

            _store.SaveConfig();
            SaveRestoreState();
            ScheduleChildFillSettle(apw);
            return cfg;
        }

        private void BindExistingWindow(PinnedWindowConfig cfg, IntPtr hwnd)
        {
            if (cfg == null || hwnd == IntPtr.Zero || !IsWindow(hwnd)) return;
            Rectangle origRect = GetNormalWindowRect(hwnd, ToScreenRect(cfg));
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

            _active[cfg.Id] = apw;
            Rectangle targetRect = ToScreenRect(cfg);
            ApplyPinnedWindowStyles(apw, targetRect);
            SaveRestoreState();
            ScheduleChildFillSettle(apw);
        }

        public Rectangle UpdateWindowSlot(string id, Rectangle targetRect)
        {
            ActivePinnedWindow apw;
            if (string.IsNullOrEmpty(id) || !_active.TryGetValue(id, out apw) || !IsWindow(apw.Hwnd))
            {
                return targetRect;
            }

            if (IsZoomed(apw.Hwnd)) ShowWindow(apw.Hwnd, SW_SHOWNORMAL);

            IntPtr zAfter = _inAdjustMode ? HWND_NOTOPMOST : HWND_BOTTOM;
            bool restoreThick = (apw.OrigStyle & WS_THICKFRAME) != 0;
            long curStyle = GetWindowLongPtr64(apw.Hwnd, GWL_STYLE).ToInt64();
            long framelessStyle = curStyle & ~(WS_CAPTION | WS_THICKFRAME | WS_MINIMIZEBOX | WS_MAXIMIZEBOX | WS_SYSMENU | WS_BORDER | WS_MAXIMIZE | WS_MINIMIZE);

            ResizeFramelessWindow(apw.Hwnd, zAfter, targetRect, framelessStyle, restoreThick);

            RECT actualR;
            Rectangle actual = GetWindowRect(apw.Hwnd, out actualR)
                ? Rectangle.FromLTRB(actualR.Left, actualR.Top, actualR.Right, actualR.Bottom)
                : targetRect;

            ApplyScreenRectToConfig(apw.Config, actual);
            return actual;
        }

        public void UnpinWindow(string id, bool minimizeAfterRestore = false)
        {
            if (string.IsNullOrEmpty(id)) return;
            ActivePinnedWindow apw;
            if (_active.TryGetValue(id, out apw))
            {
                _active.Remove(id);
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
            foreach (ActivePinnedWindow apw in _active.Values)
            {
                if (!IsWindow(apw.Hwnd)) continue;
                if (IsIconic(apw.Hwnd)) ShowWindow(apw.Hwnd, SW_SHOWNOACTIVATE);
                Rectangle r = ToScreenRect(apw.Config);
                SetWindowPos(apw.Hwnd, active ? HWND_NOTOPMOST : HWND_BOTTOM, r.X, r.Y, r.Width, r.Height, SWP_NOACTIVATE | SWP_SHOWWINDOW);
            }
            if (!active)
            {
                _store.SaveConfig();
            }
        }

        private void ApplyPinnedWindowStyles(ActivePinnedWindow apw, Rectangle targetRect)
        {
            IntPtr hwnd = apw.Hwnd;
            long newStyle = apw.OrigStyle & ~(WS_CAPTION | WS_THICKFRAME | WS_MINIMIZEBOX | WS_MAXIMIZEBOX | WS_SYSMENU | WS_BORDER | WS_MAXIMIZE | WS_MINIMIZE);
            long newExStyle = apw.OrigExStyle & ~(WS_EX_DLGMODALFRAME | WS_EX_WINDOWEDGE | WS_EX_CLIENTEDGE | WS_EX_STATICEDGE | WS_EX_TOPMOST);

            if (_store.HidePinnedFromTaskbar)
            {
                newExStyle = (newExStyle | WS_EX_TOOLWINDOW) & ~WS_EX_APPWINDOW;
            }

            bool toggleHide = _store.HidePinnedFromTaskbar && ((apw.OrigExStyle & WS_EX_TOOLWINDOW) == 0);
            if (toggleHide) ShowWindow(hwnd, SW_HIDE);

            bool restoreThick = (apw.OrigStyle & WS_THICKFRAME) != 0;
            SetWindowLongPtr64(hwnd, GWL_STYLE, new IntPtr(newStyle));
            SetWindowLongPtr64(hwnd, GWL_EXSTYLE, new IntPtr(newExStyle));

            try
            {
                int round = DWMWCP_ROUND;
                DwmSetWindowAttribute(hwnd, DWMWA_WINDOW_CORNER_PREFERENCE, ref round, sizeof(int));
            }
            catch { }

            if (toggleHide) ShowWindow(hwnd, SW_SHOWNOACTIVATE);

            IntPtr zAfter = _inAdjustMode ? HWND_NOTOPMOST : HWND_BOTTOM;
            ResizeFramelessWindow(hwnd, zAfter, targetRect, newStyle, restoreThick);

            RECT actualR;
            if (GetWindowRect(hwnd, out actualR))
            {
                Rectangle scr = Screen.PrimaryScreen.Bounds;
                int aw = actualR.Right - actualR.Left;
                int ah = actualR.Bottom - actualR.Top;
                int ax = actualR.Left;
                int ay = actualR.Top;
                bool shifted = false;
                if (ax + aw > scr.Right - 8) { ax = Math.Max(scr.Left + 8, scr.Right - 8 - aw); shifted = true; }
                if (ay + ah > scr.Bottom - 8) { ay = Math.Max(scr.Top + 8, scr.Bottom - 8 - ah); shifted = true; }
                if (shifted)
                {
                    SetWindowPos(hwnd, zAfter, ax, ay, aw, ah, SWP_NOACTIVATE | SWP_SHOWWINDOW);
                }
            }
        }

        private static void ResizeFramelessWindow(IntPtr hwnd, IntPtr zAfter, Rectangle targetRect, long framelessStyle, bool allowThickFallback)
        {
            RECT beforeR;
            int beforeW = 0, beforeH = 0;
            if (GetWindowRect(hwnd, out beforeR))
            {
                beforeW = beforeR.Right - beforeR.Left;
                beforeH = beforeR.Bottom - beforeR.Top;
            }

            // Fast path: keep WS_THICKFRAME stripped so WinUI3/WebView2/Chrome receive the full frameless ClientRect WM_SIZE
            SetWindowLongPtr64(hwnd, GWL_STYLE, new IntPtr(framelessStyle));
            SetWindowPos(hwnd, IntPtr.Zero, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED);
            SetWindowPos(hwnd, zAfter, targetRect.X, targetRect.Y, targetRect.Width, targetRect.Height, SWP_NOACTIVATE | SWP_SHOWWINDOW);

            RECT afterR;
            int afterW = 0, afterH = 0;
            if (GetWindowRect(hwnd, out afterR))
            {
                afterW = afterR.Right - afterR.Left;
                afterH = afterR.Bottom - afterR.Top;
            }

            bool matchedTarget = Math.Abs(afterW - targetRect.Width) <= 2 && Math.Abs(afterH - targetRect.Height) <= 2;
            if (matchedTarget)
            {
                // If outer size didn't change (e.g. initial pin at same size), nudge 1px so child bridges re-layout to full client rect
                if (afterW == beforeW && afterH == beforeH && afterW > 60)
                {
                    SetWindowPos(hwnd, IntPtr.Zero, targetRect.X, targetRect.Y, targetRect.Width - 1, targetRect.Height, SWP_NOZORDER | SWP_NOACTIVATE);
                    SetWindowPos(hwnd, zAfter, targetRect.X, targetRect.Y, targetRect.Width, targetRect.Height, SWP_NOACTIVATE | SWP_SHOWWINDOW);
                }
                return;
            }

            if (allowThickFallback)
            {
                // SDL2/Steam fallback: temporarily restore WS_THICKFRAME so WM_GETMINMAXINFO allows resize to targetRect
                SetWindowLongPtr64(hwnd, GWL_STYLE, new IntPtr(framelessStyle | WS_THICKFRAME));
                SetWindowPos(hwnd, zAfter, targetRect.X, targetRect.Y, targetRect.Width, targetRect.Height, SWP_NOACTIVATE | SWP_SHOWWINDOW);
                SetWindowLongPtr64(hwnd, GWL_STYLE, new IntPtr(framelessStyle));
                SetWindowPos(hwnd, IntPtr.Zero, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED);

                RECT cr;
                if (GetClientRect(hwnd, out cr))
                {
                    int cw = Math.Max(1, cr.Right - cr.Left);
                    int ch = Math.Max(1, cr.Bottom - cr.Top);
                    PostMessage(hwnd, WM_SIZE, IntPtr.Zero, new IntPtr((ch << 16) | (cw & 0xFFFF)));
                }
                RedrawWindow(hwnd, IntPtr.Zero, IntPtr.Zero, RDW_INVALIDATE | RDW_ERASE | RDW_FRAME | RDW_ALLCHILDREN | RDW_UPDATENOW);
            }
        }

        private void ScheduleChildFillSettle(ActivePinnedWindow apw)
        {
            if (_disposed || apw == null || !IsWindow(apw.Hwnd)) return;
            Timer t = new Timer();
            t.Interval = 160;
            t.Tick += delegate
            {
                t.Stop();
                t.Dispose();
                if (_disposed || !IsWindow(apw.Hwnd) || !_active.ContainsKey(apw.Config.Id)) return;
                RECT cr;
                if (!GetClientRect(apw.Hwnd, out cr)) return;
                int cw = cr.Right - cr.Left;
                int ch = cr.Bottom - cr.Top;
                if (cw <= 60 || ch <= 60) return;

                bool hasSmallerChild = false;
                EnumChildWindows(apw.Hwnd, delegate(IntPtr chWnd, IntPtr lParam)
                {
                    if (!IsWindowVisible(chWnd)) return true;
                    RECT cwr;
                    if (GetWindowRect(chWnd, out cwr))
                    {
                        int chw = cwr.Right - cwr.Left;
                        int chh = cwr.Bottom - cwr.Top;
                        if (chw > 100 && chh > 100 && (cw - chw > 2 || ch - chh > 2))
                        {
                            hasSmallerChild = true;
                            return false;
                        }
                    }
                    return true;
                }, IntPtr.Zero);

                if (hasSmallerChild)
                {
                    RECT wr;
                    if (GetWindowRect(apw.Hwnd, out wr))
                    {
                        int w = wr.Right - wr.Left;
                        int h = wr.Bottom - wr.Top;
                        IntPtr zAfter = _inAdjustMode ? HWND_NOTOPMOST : HWND_BOTTOM;
                        SetWindowPos(apw.Hwnd, IntPtr.Zero, wr.Left, wr.Top, w - 1, h, SWP_NOZORDER | SWP_NOACTIVATE);
                        SetWindowPos(apw.Hwnd, zAfter, wr.Left, wr.Top, w, h, SWP_NOACTIVATE | SWP_SHOWWINDOW);
                        RedrawWindow(apw.Hwnd, IntPtr.Zero, IntPtr.Zero, RDW_INVALIDATE | RDW_ERASE | RDW_FRAME | RDW_ALLCHILDREN | RDW_UPDATENOW);
                    }
                }
            };
            t.Start();
        }

        private void ApplyTaskbarVisibility(ActivePinnedWindow apw, bool hide)
        {
            IntPtr hwnd = apw.Hwnd;
            long curEx = GetWindowLongPtr64(hwnd, GWL_EXSTYLE).ToInt64();
            long nextEx;
            if (hide)
            {
                nextEx = (curEx | WS_EX_TOOLWINDOW) & ~WS_EX_APPWINDOW;
            }
            else
            {
                nextEx = (curEx & ~WS_EX_TOOLWINDOW) | (apw.OrigExStyle & (WS_EX_TOOLWINDOW | WS_EX_APPWINDOW));
            }
            if (nextEx == curEx) return;

            ShowWindow(hwnd, SW_HIDE);
            SetWindowLongPtr64(hwnd, GWL_EXSTYLE, new IntPtr(nextEx));
            ShowWindow(hwnd, SW_SHOWNOACTIVATE);
            IntPtr zAfter = _inAdjustMode ? HWND_NOTOPMOST : HWND_BOTTOM;
            SetWindowPos(hwnd, zAfter, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED | SWP_SHOWWINDOW);
        }

        private void RestoreOriginalWindowState(ActivePinnedWindow apw, bool minimize)
        {
            if (apw == null || !IsWindow(apw.Hwnd)) return;
            IntPtr hwnd = apw.Hwnd;
            long safeStyle = apw.OrigStyle & ~WS_MINIMIZE;
            long curEx = GetWindowLongPtr64(hwnd, GWL_EXSTYLE).ToInt64();
            bool needTaskbarRefresh = (curEx & WS_EX_TOOLWINDOW) != (apw.OrigExStyle & WS_EX_TOOLWINDOW);
            if (needTaskbarRefresh) ShowWindow(hwnd, SW_HIDE);

            SetWindowLongPtr64(hwnd, GWL_STYLE, new IntPtr(safeStyle));
            SetWindowLongPtr64(hwnd, GWL_EXSTYLE, new IntPtr(apw.OrigExStyle));

            IntPtr zAfter = apw.OrigTopMost ? HWND_TOPMOST : HWND_NOTOPMOST;
            Rectangle r = apw.OrigRect;
            if (r.X <= -16000 || r.Width < 120 || r.Height < 80)
            {
                r = new Rectangle(120, 120, 800, 560);
            }

            if (minimize)
            {
                WINDOWPLACEMENT wp = new WINDOWPLACEMENT();
                wp.length = Marshal.SizeOf(typeof(WINDOWPLACEMENT));
                if (GetWindowPlacement(hwnd, ref wp))
                {
                    wp.rcNormalPosition = new RECT { Left = r.Left, Top = r.Top, Right = r.Right, Bottom = r.Bottom };
                    wp.showCmd = SW_SHOWMINNOACTIVE;
                    SetWindowPlacement(hwnd, ref wp);
                }
                SetWindowPos(hwnd, zAfter, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED);
                ShowWindowAsync(hwnd, SW_MINIMIZE);
                PostMessage(hwnd, WM_SYSCOMMAND, new IntPtr(SC_MINIMIZE), IntPtr.Zero);
                return;
            }

            if (needTaskbarRefresh) ShowWindow(hwnd, SW_SHOWNOACTIVATE);
            SetWindowPos(hwnd, zAfter, r.X, r.Y, r.Width, r.Height, SWP_NOACTIVATE | SWP_FRAMECHANGED | SWP_SHOWWINDOW);
        }

        private void PushToDesktopBottom(IntPtr hwnd)
        {
            if (!IsWindow(hwnd)) return;
            SetWindowPos(hwnd, HWND_BOTTOM, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
        }

        private bool IsEligibleCandidate(IntPtr hwnd, bool allowMinimized)
        {
            if (!IsWindowVisible(hwnd)) return false;
            if (!allowMinimized && IsIconic(hwnd)) return false;

            uint pid;
            GetWindowThreadProcessId(hwnd, out pid);
            if ((int)pid == _ownPid) return false;

            int cloaked = 0;
            if (DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, out cloaked, sizeof(int)) == 0 && cloaked != 0)
            {
                return false;
            }

            long ex = GetWindowLongPtr64(hwnd, GWL_EXSTYLE).ToInt64();
            if ((ex & WS_EX_TOOLWINDOW) != 0) return false;

            string cls = GetWindowClass(hwnd);
            if (cls == "Progman" || cls == "WorkerW" || cls == "Shell_TrayWnd" || cls == "Shell_SecondaryTrayWnd" ||
                cls == "NotifyIconOverflowWindow" || cls == "Windows.UI.Core.CoreWindow" || cls == "ApplicationFrameWindow" ||
                cls == "DesktopWindowXamlSource" || cls == "ForegroundStaging" || cls == "DummyDWMListenerWindow")
            {
                return false;
            }

            return true;
        }

        private IntPtr FindMatchingWindow(PinnedWindowConfig cfg)
        {
            IntPtr found = IntPtr.Zero;
            EnumWindows(delegate(IntPtr hwnd, IntPtr lParam)
            {
                if (IsPinnedWindow(hwnd)) return true;
                if (!IsWindowVisible(hwnd)) return true;
                uint pid;
                GetWindowThreadProcessId(hwnd, out pid);
                if ((int)pid == _ownPid) return true;

                string exe;
                string proc;
                if (!TryGetProcessInfo(pid, out exe, out proc)) return true;

                bool exeMatch = !string.IsNullOrEmpty(cfg.ExePath) && string.Equals(exe, cfg.ExePath, StringComparison.OrdinalIgnoreCase);
                bool procMatch = !string.IsNullOrEmpty(cfg.ProcessName) && string.Equals(proc, cfg.ProcessName, StringComparison.OrdinalIgnoreCase);
                if (!exeMatch && !procMatch) return true;

                if (!string.IsNullOrEmpty(cfg.ClassName))
                {
                    string cls = GetWindowClass(hwnd);
                    if (!string.Equals(cls, cfg.ClassName, StringComparison.OrdinalIgnoreCase)) return true;
                }

                string title = GetWindowTitleText(hwnd);
                if (string.IsNullOrWhiteSpace(title)) return true;

                found = hwnd;
                return false;
            }, IntPtr.Zero);
            return found;
        }

        private ActivePinnedWindow FindActiveByHwnd(IntPtr hwnd)
        {
            foreach (ActivePinnedWindow apw in _active.Values)
            {
                if (apw.Hwnd == hwnd) return apw;
            }
            return null;
        }

        private PinnedWindowConfig FindConfig(string id)
        {
            for (int i = 0; i < _store.PinnedWindows.Count; i++)
            {
                if (string.Equals(_store.PinnedWindows[i].Id, id, StringComparison.OrdinalIgnoreCase))
                {
                    return _store.PinnedWindows[i];
                }
            }
            return null;
        }

        private static void ApplyScreenRectToConfig(PinnedWindowConfig cfg, Rectangle rect)
        {
            Rectangle scr = Screen.PrimaryScreen.Bounds;
            int sw = Math.Max(1, scr.Width);
            int sh = Math.Max(1, scr.Height);
            cfg.X = Math.Max(0.0, Math.Min(1.0, (double)(rect.X - scr.X) / sw));
            cfg.Y = Math.Max(0.0, Math.Min(1.0, (double)(rect.Y - scr.Y) / sh));
            cfg.W = Math.Max(0.05, Math.Min(1.0, (double)rect.Width / sw));
            cfg.H = Math.Max(0.05, Math.Min(1.0, (double)rect.Height / sh));
        }

        private static Rectangle ToScreenRect(PinnedWindowConfig cfg)
        {
            Rectangle scr = Screen.PrimaryScreen.Bounds;
            int x = scr.X + (int)Math.Round(cfg.X * scr.Width);
            int y = scr.Y + (int)Math.Round(cfg.Y * scr.Height);
            int w = Math.Max(180, (int)Math.Round(cfg.W * scr.Width));
            int h = Math.Max(120, (int)Math.Round(cfg.H * scr.Height));
            return new Rectangle(x, y, w, h);
        }

        private static Rectangle GetNormalWindowRect(IntPtr hwnd, Rectangle fallback)
        {
            try
            {
                WINDOWPLACEMENT wp = new WINDOWPLACEMENT();
                wp.length = Marshal.SizeOf(typeof(WINDOWPLACEMENT));
                if (GetWindowPlacement(hwnd, ref wp))
                {
                    Rectangle nr = Rectangle.FromLTRB(wp.rcNormalPosition.Left, wp.rcNormalPosition.Top, wp.rcNormalPosition.Right, wp.rcNormalPosition.Bottom);
                    if (nr.Width >= 120 && nr.Height >= 80 && nr.X > -16000)
                    {
                        if (IsIconic(hwnd)) return nr;
                    }
                }
                RECT r;
                if (GetWindowRect(hwnd, out r))
                {
                    Rectangle wr = Rectangle.FromLTRB(r.Left, r.Top, r.Right, r.Bottom);
                    if (wr.Width >= 120 && wr.Height >= 80 && wr.X > -16000) return wr;
                }
            }
            catch { }
            return fallback;
        }

        internal static Bitmap ExtractWindowIconBitmap(IntPtr hwnd, string exePath)
        {
            try
            {
                IntPtr hIcon = IntPtr.Zero;
                IntPtr res;
                if (hwnd != IntPtr.Zero)
                {
                    if (SendMessageTimeout(hwnd, WM_GETICON, new IntPtr(ICON_BIG), IntPtr.Zero, SMTO_ABORTIFHUNG, 60, out res) != IntPtr.Zero && res != IntPtr.Zero)
                        hIcon = res;
                    else if (SendMessageTimeout(hwnd, WM_GETICON, new IntPtr(ICON_SMALL2), IntPtr.Zero, SMTO_ABORTIFHUNG, 60, out res) != IntPtr.Zero && res != IntPtr.Zero)
                        hIcon = res;
                    else if (SendMessageTimeout(hwnd, WM_GETICON, new IntPtr(ICON_SMALL), IntPtr.Zero, SMTO_ABORTIFHUNG, 60, out res) != IntPtr.Zero && res != IntPtr.Zero)
                        hIcon = res;
                    if (hIcon == IntPtr.Zero) hIcon = GetClassLongPtr64(hwnd, GCLP_HICON);
                    if (hIcon == IntPtr.Zero) hIcon = GetClassLongPtr64(hwnd, GCLP_HICONSM);
                }

                if (hIcon != IntPtr.Zero)
                {
                    using (Icon ic = Icon.FromHandle(hIcon))
                    {
                        Bitmap bmp = new Bitmap(24, 24);
                        using (Graphics g = Graphics.FromImage(bmp))
                        {
                            g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
                            g.DrawIcon(ic, new Rectangle(0, 0, 24, 24));
                        }
                        return bmp;
                    }
                }

                if (!string.IsNullOrEmpty(exePath) && File.Exists(exePath))
                {
                    using (Icon ic = Icon.ExtractAssociatedIcon(exePath))
                    {
                        if (ic != null)
                        {
                            Bitmap bmp = new Bitmap(24, 24);
                            using (Graphics g = Graphics.FromImage(bmp))
                            {
                                g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
                                g.DrawIcon(ic, new Rectangle(0, 0, 24, 24));
                            }
                            return bmp;
                        }
                    }
                }
            }
            catch { }
            return null;
        }

        private static string GetWindowClass(IntPtr hwnd)
        {
            StringBuilder sb = new StringBuilder(128);
            GetClassName(hwnd, sb, sb.Capacity);
            return sb.ToString();
        }

        private static string GetWindowTitleText(IntPtr hwnd)
        {
            int len = GetWindowTextLength(hwnd);
            if (len <= 0) return "";
            StringBuilder sb = new StringBuilder(len + 1);
            GetWindowText(hwnd, sb, sb.Capacity);
            return sb.ToString();
        }

        private static bool TryGetProcessInfo(uint pid, out string exePath, out string procName)
        {
            exePath = "";
            procName = "";
            IntPtr hProc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
            if (hProc == IntPtr.Zero) return false;
            try
            {
                StringBuilder sb = new StringBuilder(512);
                int cap = sb.Capacity;
                if (!QueryFullProcessImageName(hProc, 0, sb, ref cap)) return false;
                exePath = sb.ToString();
                procName = Path.GetFileNameWithoutExtension(exePath);
                return !string.IsNullOrEmpty(exePath);
            }
            catch
            {
                return false;
            }
            finally
            {
                CloseHandle(hProc);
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
            catch { }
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
            catch { }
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

            List<ActivePinnedWindow> copy = new List<ActivePinnedWindow>(_active.Values);
            _active.Clear();
            for (int i = 0; i < copy.Count; i++)
            {
                RestoreOriginalWindowState(copy[i], false);
            }
            try { if (File.Exists(_restorePath)) File.Delete(_restorePath); } catch { }
        }
    }
}
