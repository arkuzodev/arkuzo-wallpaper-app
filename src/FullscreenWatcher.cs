using System;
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
        private static extern bool IsWindowVisible(IntPtr hWnd);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

        [DllImport("user32.dll")]
        private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        [DllImport("user32.dll")]
        private static extern bool GetLastInputInfo(ref LASTINPUTINFO plii);

        [DllImport("dwmapi.dll")]
        private static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out int pvAttribute, int cbAttribute);

        private const int DWMWA_CLOAKED = 14;
        private const uint IdleThresholdMs = 20000;

        private readonly Timer _timer;
        private readonly int _ownPid;
        private bool _covered;
        private bool _idle;
        private bool _sessionLocked;

        public bool Enabled { get; set; }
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
            bool nextCovered = Enabled && IsDesktopCovered();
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

            IntPtr fg = GetForegroundWindow();
            if (fg == IntPtr.Zero) return false;

            if (IsWindowVisible(fg) && !IsIconic(fg))
            {
                uint fgPid;
                GetWindowThreadProcessId(fg, out fgPid);
                if ((int)fgPid == _ownPid)
                {
                    return false;
                }

                StringBuilder fgSb = new StringBuilder(128);
                GetClassName(fg, fgSb, fgSb.Capacity);
                string fgCls = fgSb.ToString();
                bool isDesktopOrTray = (fgCls == "Progman" || fgCls == "WorkerW" || fgCls == "Shell_TrayWnd" || fgCls == "Shell_SecondaryTrayWnd" || fgCls == "NotifyIconOverflowWindow");
                if (!isDesktopOrTray)
                {
                    // Another application window is in focus -> freeze to static frame
                    return true;
                }
            }

            Rectangle work = Screen.PrimaryScreen.WorkingArea;
            Rectangle full = Screen.PrimaryScreen.Bounds;
            long areaWork = (long)work.Width * work.Height;
            if (areaWork <= 0) return false;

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

                // Fullscreen app covering primary monitor
                if (r.Left <= full.Left + 4 && r.Top <= full.Top + 4 && winRect.Width >= full.Width - 8 && winRect.Height >= full.Height - 8)
                {
                    foundCover = true;
                    return false;
                }

                // Maximized or large window covering >= 90% of primary work area
                Rectangle inter = Rectangle.Intersect(winRect, work);
                long interArea = (long)inter.Width * inter.Height;
                if ((double)interArea / areaWork >= 0.90)
                {
                    foundCover = true;
                    return false;
                }

                return true;
            }, IntPtr.Zero);

            return foundCover;
        }

        public void Dispose()
        {
            SystemEvents.SessionSwitch -= OnSessionSwitch;
            _timer.Stop();
            _timer.Dispose();
        }
    }
}
