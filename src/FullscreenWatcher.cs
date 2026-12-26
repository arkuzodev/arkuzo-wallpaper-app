using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;
using Microsoft.Win32;

namespace Arkuzo
{
    internal sealed class FullscreenWatcher : IDisposable
    {
        private delegate bool EnumWindowsProc(IntPtr hwnd, IntPtr lParam);

        [StructLayout(LayoutKind.Sequential)]
        private struct RECT
        {
            public int Left, Top, Right, Bottom;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct LASTINPUTINFO
        {
            public uint cbSize;
            public uint dwTime;
        }

        [DllImport("user32.dll")]
        private static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string title);

        [DllImport("user32.dll")]
        private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

        [DllImport("user32.dll")]
        private static extern bool IsIconic(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool IsZoomed(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool IsWindowVisible(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool IsWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        [DllImport("user32.dll")]
        private static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);

        [DllImport("user32.dll")]
        private static extern bool PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);

        [DllImport("user32.dll")]
        private static extern int GetWindowLong(IntPtr hWnd, int nIndex);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetWindowTextLength(IntPtr hWnd);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

        [DllImport("user32.dll")]
        private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        [DllImport("user32.dll")]
        private static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);

        [DllImport("user32.dll")]
        private static extern bool GetLastInputInfo(ref LASTINPUTINFO plii);

        [DllImport("user32.dll")]
        private static extern bool GetLayeredWindowAttributes(IntPtr hwnd, out uint pcrKey, out byte pbAlpha, out uint pdwFlags);

        [DllImport("dwmapi.dll")]
        private static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out int pvAttribute, int cbAttribute);

        [DllImport("dwmapi.dll")]
        private static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out RECT pvAttribute, int cbAttribute);

        [DllImport("shell32.dll")]
        private static extern int SHQueryUserNotificationState(out int pquns);

        private const int DWMWA_EXTENDED_FRAME_BOUNDS = 9;
        private const int DWMWA_CLOAKED = 14;
        private const int GWL_EXSTYLE = -20;
        private const int WS_EX_TRANSPARENT = 0x00000020;
        private const int WS_EX_TOOLWINDOW = 0x00000080;
        private const int WS_EX_LAYERED = 0x00080000;
        private const uint LWA_ALPHA = 0x00000002;
        private const int SW_MINIMIZE = 6;
        private const int SW_RESTORE = 9;
        private const uint WM_SYSCOMMAND = 0x0112;
        private const int SC_MINIMIZE = 0xF020;
        private const int QUNS_RUNNING_D3D_FULL_SCREEN = 3;
        private const uint GW_OWNER = 4;
        private const uint IdleThresholdMs = 20000;

        private readonly Timer _timer;
        private readonly int _ownPid;
        private Dictionary<string, bool> _coveredByMonitor = new Dictionary<string, bool>(StringComparer.OrdinalIgnoreCase);
        private bool _idle;
        private bool _sessionLocked;
        private int _liveEditUntilTick;
        private bool _hasLiveEditPulse;

        public bool Enabled { get; set; }
        public bool SuppressPause { get; set; }
        public Func<IntPtr, bool> IgnoreWindowPredicate { get; set; }
        public event Action<Dictionary<string, bool>> MonitorCoverStatesChanged;
        public event Action<bool> IdleStateChanged;

        public FullscreenWatcher()
        {
            _ownPid = Process.GetCurrentProcess().Id;
            Enabled = true;
            _timer = new Timer();
            _timer.Interval = 350;
            _timer.Tick += OnTick;
            SystemEvents.SessionSwitch += OnSessionSwitch;
        }

        public void Start()
        {
            CheckNow();
            _timer.Start();
        }

        public void PulseLiveEdit(int durationMs = 3500)
        {
            _liveEditUntilTick = unchecked(Environment.TickCount + durationMs);
            _hasLiveEditPulse = true;
            CheckNow();
        }

        private void OnSessionSwitch(object sender, SessionSwitchEventArgs e)
        {
            if (e.Reason == SessionSwitchReason.SessionLock)
            {
                _sessionLocked = true;
                CheckNow();
            }
            else if (e.Reason == SessionSwitchReason.SessionUnlock)
            {
                _sessionLocked = false;
                CheckNow();
            }
        }

        private void OnTick(object sender, EventArgs e)
        {
            CheckNow();
        }

        internal void CheckNow()
        {
            Dictionary<string, bool> nextStates = ComputeMonitorCoverStates();
            bool changed = nextStates.Count != _coveredByMonitor.Count;
            if (!changed)
            {
                foreach (KeyValuePair<string, bool> kv in nextStates)
                {
                    bool prev;
                    if (!_coveredByMonitor.TryGetValue(kv.Key, out prev) || prev != kv.Value)
                    {
                        changed = true;
                        break;
                    }
                }
            }

            if (changed)
            {
                _coveredByMonitor = nextStates;
                if (MonitorCoverStatesChanged != null)
                {
                    MonitorCoverStatesChanged(new Dictionary<string, bool>(_coveredByMonitor, StringComparer.OrdinalIgnoreCase));
                }
            }

            bool allCovered = nextStates.Count > 0;
            foreach (KeyValuePair<string, bool> kv in nextStates)
            {
                if (!kv.Value) { allCovered = false; break; }
            }

            bool nextIdle = !allCovered && IsUserIdle();
            if (nextIdle != _idle)
            {
                _idle = nextIdle;
                if (IdleStateChanged != null)
                {
                    IdleStateChanged(_idle);
                }
            }
        }

        private static bool IsUserIdle()
        {
            try
            {
                LASTINPUTINFO lii = new LASTINPUTINFO();
                lii.cbSize = (uint)Marshal.SizeOf(typeof(LASTINPUTINFO));
                if (!GetLastInputInfo(ref lii)) return false;
                uint idleMs = unchecked((uint)Environment.TickCount - lii.dwTime);
                return idleMs >= IdleThresholdMs;
            }
            catch
            {
                return false;
            }
        }

        internal static bool IsWindowCoveringMonitor(
            Rectangle winRect,
            Rectangle full,
            Rectangle work,
            bool isZoomed,
            int exStyle,
            bool hasLayeredAlpha,
            byte layeredAlpha,
            string cls)
        {
            if (winRect.Width <= 0 || winRect.Height <= 0) return false;
            if (cls == "Progman" || cls == "WorkerW" || cls == "Shell_TrayWnd" || cls == "Shell_SecondaryTrayWnd" ||
                cls == "NotifyIconOverflowWindow" || cls == "EdgeUiInputTopWndClass" || cls == "DummyDWMListenerWindow" ||
                cls == "ForegroundStaging" || cls == "ApplicationManager_DesktopShellWindow")
            {
                return false;
            }
            if ((exStyle & WS_EX_TRANSPARENT) != 0 || (exStyle & WS_EX_TOOLWINDOW) != 0)
            {
                return false;
            }
            if ((exStyle & WS_EX_LAYERED) != 0 && hasLayeredAlpha && layeredAlpha < 200)
            {
                return false;
            }

            long areaFull = (long)full.Width * full.Height;
            if (areaFull > 0)
            {
                Rectangle interFull = Rectangle.Intersect(winRect, full);
                long interFullArea = (long)interFull.Width * interFull.Height;
                if ((double)interFullArea / areaFull >= 0.96) return true;
            }

            long areaWork = (long)work.Width * work.Height;
            if (isZoomed && areaWork > 0)
            {
                Rectangle interWork = Rectangle.Intersect(winRect, work);
                long interWorkArea = (long)interWork.Width * interWork.Height;
                if ((double)interWorkArea / areaWork >= 0.95) return true;
            }

            return false;
        }

        private Dictionary<string, bool> ComputeMonitorCoverStates()
        {
            Screen[] screens = Screen.AllScreens;
            Dictionary<string, bool> states = new Dictionary<string, bool>(StringComparer.OrdinalIgnoreCase);
            for (int i = 0; i < screens.Length; i++)
            {
                states[screens[i].DeviceName] = false;
            }

            if (_sessionLocked)
            {
                for (int i = 0; i < screens.Length; i++) states[screens[i].DeviceName] = true;
                return states;
            }

            if (!Enabled || SuppressPause || screens.Length == 0) return states;
            if (_hasLiveEditPulse)
            {
                if (unchecked(_liveEditUntilTick - Environment.TickCount) > 0) return states;
                _hasLiveEditPulse = false;
            }

            try
            {
                // Windows may go on reporting an exclusive game after it was minimized, so its window must still be in front.
                if (ShellState() == QUNS_RUNNING_D3D_FULL_SCREEN && FillsScreen(GetForegroundWindow()))
                {
                    for (int i = 0; i < screens.Length; i++) states[screens[i].DeviceName] = true;
                    return states;
                }
            }
            catch (Exception ex) { Log.Write("Watching for covered monitors", ex); }

            string liveEditScreen = null;
            IntPtr fg = GetForegroundWindow();
            if (fg != IntPtr.Zero && IsWindowVisible(fg) && !IsIconic(fg))
            {
                uint fgPid;
                GetWindowThreadProcessId(fg, out fgPid);
                bool ownFg = (int)fgPid == _ownPid && !IsZoomed(fg);
                if (!ownFg)
                {
                    IntPtr owner = GetWindow(fg, GW_OWNER);
                    if (owner != IntPtr.Zero)
                    {
                        uint ownerPid;
                        GetWindowThreadProcessId(owner, out ownerPid);
                        if ((int)ownerPid == _ownPid) ownFg = true;
                    }
                }
                if (ownFg)
                {
                    liveEditScreen = Screen.FromHandle(fg).DeviceName;
                }
            }

            EnumWindows(delegate(IntPtr hwnd, IntPtr lParam)
            {
                if (!IsWindowVisible(hwnd) || IsIconic(hwnd)) return true;
                // From front to back: what lies behind the desktop hides nothing. Show desktop leaves borderless games there without minimizing them.
                if (IsDesktop(hwnd)) return false;

                uint pid;
                GetWindowThreadProcessId(hwnd, out pid);
                if ((int)pid == _ownPid && !IsZoomed(hwnd)) return true;      // only Arkuzo's own window can be maximized
                if (IgnoreWindowPredicate != null && IgnoreWindowPredicate(hwnd)) return true;

                int cloaked = 0;
                if (DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, out cloaked, sizeof(int)) == 0 && cloaked != 0)
                {
                    return true;
                }

                string cls = ClassOf(hwnd);

                RECT r;
                if (DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, out r, Marshal.SizeOf(typeof(RECT))) != 0)
                {
                    if (!GetWindowRect(hwnd, out r)) return true;
                }

                Rectangle winRect = Rectangle.FromLTRB(r.Left, r.Top, r.Right, r.Bottom);
                if (winRect.Width <= 0 || winRect.Height <= 0) return true;

                int exStyle = GetWindowLong(hwnd, GWL_EXSTYLE);
                bool hasAlpha = false;
                byte alpha = 255;
                if ((exStyle & WS_EX_LAYERED) != 0)
                {
                    uint key;
                    uint flags;
                    if (GetLayeredWindowAttributes(hwnd, out key, out alpha, out flags) && (flags & LWA_ALPHA) != 0)
                    {
                        hasAlpha = true;
                    }
                }

                bool zoomed = IsZoomed(hwnd);
                bool allMarked = true;
                for (int i = 0; i < screens.Length; i++)
                {
                    Screen s = screens[i];
                    if (states[s.DeviceName]) continue;
                    if (IsWindowCoveringMonitor(winRect, s.Bounds, s.WorkingArea, zoomed, exStyle, hasAlpha, alpha, cls))
                    {
                        states[s.DeviceName] = true;
                    }
                    else
                    {
                        allMarked = false;
                    }
                }

                return !allMarked;
            }, IntPtr.Zero);

            if (!string.IsNullOrEmpty(liveEditScreen) && states.ContainsKey(liveEditScreen))
            {
                states[liveEditScreen] = false;
            }

            return states;
        }

        internal static Func<int> ShellState = delegate { int state; return SHQueryUserNotificationState(out state) == 0 ? state : 0; };

        private static string ClassOf(IntPtr hwnd)
        {
            StringBuilder sb = new StringBuilder(128);
            GetClassName(hwnd, sb, sb.Capacity);
            return sb.ToString();
        }

        // The window that carries the desktop icons
        private static bool IsDesktop(IntPtr hwnd)
        {
            string cls = ClassOf(hwnd);
            return (cls == "Progman" || cls == "WorkerW") && FindWindowEx(hwnd, IntPtr.Zero, "SHELLDLL_DefView", null) != IntPtr.Zero;
        }

        private static bool FillsScreen(IntPtr hwnd)
        {
            RECT r;
            if (hwnd == IntPtr.Zero || !IsWindowVisible(hwnd) || IsIconic(hwnd) || !GetWindowRect(hwnd, out r)) return false;
            Rectangle full = Screen.FromHandle(hwnd).Bounds;
            return IsWindowCoveringMonitor(Rectangle.FromLTRB(r.Left, r.Top, r.Right, r.Bottom), full, full, false, 0, false, 255, ClassOf(hwnd));
        }

        // Tests must not touch the windows of whoever runs them.
        internal static bool LeaveOtherWindows;

        public static List<IntPtr> MinimizeOtherWindows(int ownPid, Func<IntPtr, bool> skipPredicate = null)
        {
            Rectangle desktopBounds = SystemInformation.VirtualScreen;
            List<IntPtr> list = new List<IntPtr>();
            if (LeaveOtherWindows) return list;
            EnumWindows(delegate(IntPtr hwnd, IntPtr lParam)
            {
                if (!IsWindowVisible(hwnd) || IsIconic(hwnd)) return true;

                uint pid;
                GetWindowThreadProcessId(hwnd, out pid);
                if ((int)pid == ownPid) return true;
                if (skipPredicate != null && skipPredicate(hwnd)) return true;

                int cloaked = 0;
                if (DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, out cloaked, sizeof(int)) == 0 && cloaked != 0)
                {
                    return true;
                }

                if ((GetWindowLong(hwnd, GWL_EXSTYLE) & WS_EX_TOOLWINDOW) != 0) return true;
                if (GetWindowTextLength(hwnd) == 0) return true;

                string cls = ClassOf(hwnd);
                if (cls == "Progman" || cls == "WorkerW" || cls == "Shell_TrayWnd" || cls == "Shell_SecondaryTrayWnd" || cls == "NotifyIconOverflowWindow" || cls == "Button")
                {
                    return true;
                }

                RECT r;
                if (GetWindowRect(hwnd, out r))
                {
                    Rectangle winRect = Rectangle.FromLTRB(r.Left, r.Top, r.Right, r.Bottom);
                    if (!winRect.IntersectsWith(desktopBounds)) return true;
                }

                list.Add(hwnd);
                return true;
            }, IntPtr.Zero);

            for (int i = list.Count - 1; i >= 0; i--)
            {
                ShowWindow(list[i], SW_MINIMIZE);
                if (!IsIconic(list[i]))
                {
                    ShowWindowAsync(list[i], SW_MINIMIZE);
                    PostMessage(list[i], WM_SYSCOMMAND, new IntPtr(SC_MINIMIZE), IntPtr.Zero);
                }
            }
            return list;
        }

        public static void RestoreWindows(List<IntPtr> hwnds)
        {
            if (hwnds == null) return;
            for (int i = hwnds.Count - 1; i >= 0; i--)
            {
                IntPtr h = hwnds[i];
                if (h != IntPtr.Zero && IsWindow(h))
                {
                    ShowWindow(h, SW_RESTORE);
                }
            }
        }

        public void Dispose()
        {
            SystemEvents.SessionSwitch -= OnSessionSwitch;
            _timer.Stop();
            _timer.Dispose();
        }
    }
}
