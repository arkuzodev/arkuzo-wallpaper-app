using System;
using System.Diagnostics;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;

namespace Arkuzo
{
    internal sealed class FullscreenWatcher : IDisposable
    {
        [StructLayout(LayoutKind.Sequential)]
        private struct RECT
        {
            public int Left, Top, Right, Bottom;
        }

        [DllImport("user32.dll")]
        private static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll")]
        private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

        [DllImport("user32.dll")]
        private static extern bool IsIconic(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool IsZoomed(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool IsWindowVisible(IntPtr hWnd);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

        [DllImport("user32.dll")]
        private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        private readonly Timer _timer;
        private readonly int _ownPid;
        private bool _covered;

        public bool Enabled { get; set; }
        public event Action<bool> CoverStateChanged;

        public FullscreenWatcher()
        {
            _ownPid = Process.GetCurrentProcess().Id;
            Enabled = true;
            _timer = new Timer();
            _timer.Interval = 1200;
            _timer.Tick += OnTick;
        }

        public void Start()
        {
            _timer.Start();
        }

        private void OnTick(object sender, EventArgs e)
        {
            bool next = Enabled && IsDesktopCovered();
            if (next != _covered)
            {
                _covered = next;
                if (CoverStateChanged != null)
                {
                    CoverStateChanged(_covered);
                }
            }
        }

        private bool IsDesktopCovered()
        {
            IntPtr fg = GetForegroundWindow();
            if (fg == IntPtr.Zero || !IsWindowVisible(fg) || IsIconic(fg)) return false;

            uint pid;
            GetWindowThreadProcessId(fg, out pid);
            if ((int)pid == _ownPid) return false;

            StringBuilder sb = new StringBuilder(128);
            GetClassName(fg, sb, sb.Capacity);
            string cls = sb.ToString();
            if (cls == "Progman" || cls == "WorkerW" || cls == "Shell_TrayWnd" || cls == "Shell_SecondaryTrayWnd" || cls == "NotifyIconOverflowWindow")
            {
                return false;
            }

            RECT r;
            if (!GetWindowRect(fg, out r)) return false;

            Rectangle work = Screen.PrimaryScreen.WorkingArea;
            Rectangle full = Screen.PrimaryScreen.Bounds;
            int w = r.Right - r.Left;
            int h = r.Bottom - r.Top;

            if (w <= 0 || h <= 0) return false;

            // Fullscreen app covering primary monitor
            if (r.Left <= full.Left + 4 && r.Top <= full.Top + 4 && w >= full.Width - 8 && h >= full.Height - 8)
            {
                return true;
            }

            // Maximized window covering >= 95% of primary work area
            if (IsZoomed(fg))
            {
                long areaWin = (long)w * h;
                long areaWork = (long)work.Width * work.Height;
                if (areaWork > 0 && (double)areaWin / areaWork >= 0.94)
                {
                    return true;
                }
            }

            return false;
        }

        public void Dispose()
        {
            _timer.Stop();
            _timer.Dispose();
        }
    }
}
