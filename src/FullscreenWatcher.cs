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

        [DllImport("dwmapi.dll")]
        private static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out int pvAttribute, int cbAttribute);

        [DllImport("shell32.dll")]
        private static extern int SHQueryUserNotificationState(out int pquns);

        private const int DWMWA_CLOAKED = 14;
        private const int GWL_EXSTYLE = -20;
        private const int WS_EX_TOOLWINDOW = 0x00000080;
        private const int SW_MINIMIZE = 6;
        private const int SW_RESTORE = 9;
        private const int QUNS_BUSY = 2;
        private const int QUNS_RUNNING_D3D_FULL_SCREEN = 3;
        private const uint GW_OWNER = 4;
        private const uint IdleThresholdMs = 20000;

        private readonly Timer _timer;
        private readonly int _ownPid;
        private bool _covered;
        private bool _idle;
        private bool _sessionLocked;
        private int _liveEditUntilTick;
        private bool _hasLiveEditPulse;

        public bool Enabled { get; set; }
        public bool SuppressPause { get; set; }
        public event Action<bool> CoverStateChanged;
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
            if (_covered)
            {
                _covered = false;
                if (CoverStateChanged != null) CoverStateChanged(false);
            }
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

        private void CheckNow()
        {
            bool nextCovered = Enabled && !SuppressPause && IsDesktopCovered();
            if (nextCovered != _covered)
            {
                _covered = nextCovered;
                if (CoverStateChanged != null)
                {
                    CoverStateChanged(_covered);
                }
            }

            bool nextIdle = !nextCovered && IsUserIdle();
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

        private bool IsDesktopCovered()
        {
            if (_sessionLocked) return true;
            if (_hasLiveEditPulse)
            {
                if (unchecked(_liveEditUntilTick - Environment.TickCount) > 0) return false;
                _hasLiveEditPulse = false;
            }

            Rectangle work = Screen.PrimaryScreen.WorkingArea;
            Rectangle full = Screen.PrimaryScreen.Bounds;
            long areaWork = (long)work.Width * work.Height;
            if (areaWork <= 0) return false;

            IntPtr fg = GetForegroundWindow();
            if (fg != IntPtr.Zero && IsWindowVisible(fg) && !IsIconic(fg))
            {
                uint fgPid;
                GetWindowThreadProcessId(fg, out fgPid);
                if ((int)fgPid == _ownPid && !IsZoomed(fg))
                {
                    return false;
                }
                IntPtr owner = GetWindow(fg, GW_OWNER);
                if (owner != IntPtr.Zero)
                {
                    uint ownerPid;
                    GetWindowThreadProcessId(owner, out ownerPid);
                    if ((int)ownerPid == _ownPid) return false;
                }
            }

            try
            {
                int quns;
                if (SHQueryUserNotificationState(out quns) == 0 && (quns == QUNS_BUSY || quns == QUNS_RUNNING_D3D_FULL_SCREEN))
                {
                    return true;
                }
            }
            catch { }

            bool foundCover = false;
            EnumWindows(delegate(IntPtr hwnd, IntPtr lParam)
            {
                if (!IsWindowVisible(hwnd) || IsIconic(hwnd)) return true;

                uint pid;
                GetWindowThreadProcessId(hwnd, out pid);
                if ((int)pid == _ownPid) return true;

                int cloaked = 0;
                if (DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, out cloaked, sizeof(int)) == 0 && cloaked != 0)
                {
                    return true;
                }

                StringBuilder sb = new StringBuilder(128);
                GetClassName(hwnd, sb, sb.Capacity);
                string cls = sb.ToString();
                if (cls == "Progman" || cls == "WorkerW" || cls == "Shell_TrayWnd" || cls == "Shell_SecondaryTrayWnd" || cls == "NotifyIconOverflowWindow")
                {
                    return true;
                }

                RECT r;
                if (!GetWindowRect(hwnd, out r)) return true;

                Rectangle winRect = Rectangle.FromLTRB(r.Left, r.Top, r.Right, r.Bottom);
                if (winRect.Width <= 0 || winRect.Height <= 0) return true;

                // Fullscreen app or borderless game covering primary monitor
                if (r.Left <= full.Left + 4 && r.Top <= full.Top + 4 && winRect.Width >= full.Width - 8 && winRect.Height >= full.Height - 8)
                {
                    foundCover = true;
                    return false;
                }

                // Maximized window covering >= 95% of primary work area
                if (IsZoomed(hwnd))
                {
                    Rectangle inter = Rectangle.Intersect(winRect, work);
                    long interArea = (long)inter.Width * inter.Height;
                    if ((double)interArea / areaWork >= 0.95)
                    {
                        foundCover = true;
                        return false;
                    }
                }

                return true;
            }, IntPtr.Zero);

            return foundCover;
        }

        public static List<IntPtr> MinimizeOtherWindows(int ownPid)
        {
            List<IntPtr> list = new List<IntPtr>();
            EnumWindows(delegate(IntPtr hwnd, IntPtr lParam)
            {
                if (!IsWindowVisible(hwnd) || IsIconic(hwnd)) return true;

                uint pid;
                GetWindowThreadProcessId(hwnd, out pid);
                if ((int)pid == ownPid) return true;

                int cloaked = 0;
                if (DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, out cloaked, sizeof(int)) == 0 && cloaked != 0)
                {
                    return true;
                }

                if ((GetWindowLong(hwnd, GWL_EXSTYLE) & WS_EX_TOOLWINDOW) != 0) return true;
                if (GetWindowTextLength(hwnd) == 0) return true;

                StringBuilder sb = new StringBuilder(128);
                GetClassName(hwnd, sb, sb.Capacity);
                string cls = sb.ToString();
                if (cls == "Progman" || cls == "WorkerW" || cls == "Shell_TrayWnd" || cls == "Shell_SecondaryTrayWnd" || cls == "NotifyIconOverflowWindow" || cls == "Button")
                {
                    return true;
                }

                list.Add(hwnd);
                return true;
            }, IntPtr.Zero);

            for (int i = list.Count - 1; i >= 0; i--)
            {
                ShowWindow(list[i], SW_MINIMIZE);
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
