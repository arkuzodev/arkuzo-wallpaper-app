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
        public int TopCropPx;
        public HashSet<IntPtr> ClippedSiblings = new HashSet<IntPtr>();
        public IntPtr LocationHook;
        public int LastClipOuterW;
        public int LastClipOuterH;
        public int OrigBackdropType;
        public int OrigDarkMode;
        public PinnedContourOverlay Contour;
    }

    internal sealed class PinnedContourOverlay : Form
    {
        [StructLayout(LayoutKind.Sequential)]
        private struct POINT { public int x, y; }

        [StructLayout(LayoutKind.Sequential)]
        private struct SIZE { public int cx, cy; }

        [StructLayout(LayoutKind.Sequential, Pack = 1)]
        private struct BLENDFUNCTION
        {
            public byte BlendOp;
            public byte BlendFlags;
            public byte SourceConstantAlpha;
            public byte AlphaFormat;
        }

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool UpdateLayeredWindow(IntPtr hwnd, IntPtr hdcDst, ref POINT pptDst, ref SIZE psize,
            IntPtr hdcSrc, ref POINT pprSrc, int crKey, ref BLENDFUNCTION pblend, int dwFlags);

        [DllImport("user32.dll")]
        private static extern IntPtr GetDC(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern int ReleaseDC(IntPtr hWnd, IntPtr hDC);

        [DllImport("user32.dll")]
        private static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

        [DllImport("user32.dll")]
        private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);

        [DllImport("gdi32.dll")]
        private static extern IntPtr CreateCompatibleDC(IntPtr hDC);

        [DllImport("gdi32.dll")]
        private static extern bool DeleteDC(IntPtr hdc);

        [DllImport("gdi32.dll")]
        private static extern IntPtr SelectObject(IntPtr hDC, IntPtr hObject);

        [DllImport("gdi32.dll")]
        private static extern bool DeleteObject(IntPtr hObject);

        private const int WS_EX_LAYERED = 0x00080000;
        private const int WS_EX_TRANSPARENT = 0x00000020;
        private const int WS_EX_TOOLWINDOW = 0x00000080;
        private const int WS_EX_NOACTIVATE = 0x08000000;
        private const int ULW_ALPHA = 0x00000002;
        private const byte AC_SRC_OVER = 0x00;
        private const byte AC_SRC_ALPHA = 0x01;
        private const uint SWP_NOSIZE = 0x0001;
        private const uint SWP_NOZORDER = 0x0004;
        private const uint SWP_NOACTIVATE = 0x0010;
        private const uint SWP_SHOWWINDOW = 0x0040;
        private const int SW_HIDE = 0;
        private const int SW_SHOWNOACTIVATE = 4;
        private const int Pad = 3;

        private int _lastW;
        private int _lastH;
        private bool _rendered;

        public PinnedContourOverlay()
        {
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.Manual;
        }

        protected override bool ShowWithoutActivation { get { return true; } }

        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams cp = base.CreateParams;
                cp.ExStyle |= WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE;
                return cp;
            }
        }

        public void HideOverlay()
        {
            if (IsDisposed || !IsHandleCreated) return;
            ShowWindow(Handle, SW_HIDE);
        }

        public void UpdateContour(Rectangle visibleScreenRect)
        {
            if (IsDisposed || visibleScreenRect.Width < 40 || visibleScreenRect.Height < 40) return;

            int tx = visibleScreenRect.X - Pad;
            int ty = visibleScreenRect.Y - Pad;
            int tw = visibleScreenRect.Width + Pad * 2;
            int th = visibleScreenRect.Height + Pad * 2;

            if (!IsHandleCreated)
            {
                IntPtr unused = Handle;
            }
            ShowWindow(Handle, SW_SHOWNOACTIVATE);

            if (_rendered && tw == _lastW && th == _lastH)
            {
                SetWindowPos(Handle, IntPtr.Zero, tx, ty, 0, 0, SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_SHOWWINDOW);
                return;
            }

            _lastW = tw;
            _lastH = th;
            _rendered = true;

            using (Bitmap bmp = new Bitmap(tw, th, PixelFormat.Format32bppPArgb))
            {
                using (Graphics g = Graphics.FromImage(bmp))
                {
                    g.SmoothingMode = SmoothingMode.AntiAlias;
                    g.PixelOffsetMode = PixelOffsetMode.HighQuality;
                    g.Clear(Color.Transparent);

                    float vw = visibleScreenRect.Width;
                    float vh = visibleScreenRect.Height;

                    using (GraphicsPath shadowPath = RoundedRectPath(Pad - 0.6f, Pad - 0.6f, vw + 1.2f, vh + 1.2f, 16.5f))
                    using (Pen shadowPen = new Pen(Color.FromArgb(68, 0, 0, 0), 2.4f))
                    {
                        g.DrawPath(shadowPen, shadowPath);
                    }

                    using (GraphicsPath collarPath = RoundedRectPath(Pad, Pad, vw, vh, 16.0f))
                    using (Pen collarPen = new Pen(Color.FromArgb(150, 11, 15, 24), 1.8f))
                    {
                        g.DrawPath(collarPen, collarPath);
                    }

                    using (GraphicsPath rimPath = RoundedRectPath(Pad + 0.55f, Pad + 0.55f, vw - 1.1f, vh - 1.1f, 15.5f))
                    using (LinearGradientBrush rimBrush = new LinearGradientBrush(
                        new PointF(0f, 0f), new PointF(tw, th),
                        Color.FromArgb(68, 255, 255, 255),
                        Color.FromArgb(26, 255, 255, 255)))
                    using (Pen rimPen = new Pen(rimBrush, 1.15f))
                    {
                        g.DrawPath(rimPen, rimPath);
                    }
                }

                IntPtr screenDc = IntPtr.Zero;
                IntPtr memDc = IntPtr.Zero;
                IntPtr hBitmap = IntPtr.Zero;
                IntPtr oldBitmap = IntPtr.Zero;
                try
                {
                    screenDc = GetDC(IntPtr.Zero);
                    memDc = CreateCompatibleDC(screenDc);
                    hBitmap = bmp.GetHbitmap(Color.FromArgb(0));
                    oldBitmap = SelectObject(memDc, hBitmap);

                    SIZE size = new SIZE { cx = tw, cy = th };
                    POINT topPos = new POINT { x = tx, y = ty };
                    POINT ptSrc = new POINT { x = 0, y = 0 };
                    BLENDFUNCTION blend = new BLENDFUNCTION
                    {
                        BlendOp = AC_SRC_OVER,
                        BlendFlags = 0,
                        SourceConstantAlpha = 255,
                        AlphaFormat = AC_SRC_ALPHA
                    };
                    UpdateLayeredWindow(Handle, screenDc, ref topPos, ref size, memDc, ref ptSrc, 0, ref blend, ULW_ALPHA);
                }
                finally
                {
                    if (oldBitmap != IntPtr.Zero) SelectObject(memDc, oldBitmap);
                    if (hBitmap != IntPtr.Zero) DeleteObject(hBitmap);
                    if (memDc != IntPtr.Zero) DeleteDC(memDc);
                    if (screenDc != IntPtr.Zero) ReleaseDC(IntPtr.Zero, screenDc);
                }
            }
        }

        private static GraphicsPath RoundedRectPath(float x, float y, float w, float h, float r)
        {
            GraphicsPath gp = new GraphicsPath();
            float d = Math.Min(r * 2f, Math.Min(w, h));
            if (d <= 0.5f)
            {
                gp.AddRectangle(new RectangleF(x, y, w, h));
                return gp;
            }
            gp.AddArc(x, y, d, d, 180, 90);
            gp.AddArc(x + w - d, y, d, d, 270, 90);
            gp.AddArc(x + w - d, y + h - d, d, d, 0, 90);
            gp.AddArc(x, y + h - d, d, d, 90, 90);
            gp.CloseFigure();
            return gp;
        }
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

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetApplicationUserModelId(IntPtr hProcess, ref uint applicationUserModelIdLength, StringBuilder applicationUserModelId);

        [DllImport("gdi32.dll")]
        private static extern IntPtr CreateRoundRectRgn(int nLeftRect, int nTopRect, int nRightRect, int nBottomRect, int nWidthEllipse, int nHeightEllipse);

        [DllImport("gdi32.dll")]
        private static extern bool DeleteObject(IntPtr hObject);

        [DllImport("user32.dll")]
        private static extern int SetWindowRgn(IntPtr hWnd, IntPtr hRgn, bool bRedraw);

        [DllImport("user32.dll")]
        private static extern uint GetDpiForWindow(IntPtr hwnd);

        [DllImport("user32.dll")]
        private static extern bool ClientToScreen(IntPtr hWnd, ref POINT lpPoint);

        [DllImport("user32.dll")]
        private static extern int GetWindowRgnBox(IntPtr hWnd, out RECT lprc);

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

        private const int DWMWA_NCRENDERING_POLICY = 2;
        private const int DWMNCRP_USEWINDOWSTYLE = 0;
        private const int DWMNCRP_DISABLED = 1;
        private const int DWMWA_CLOAKED = 14;
        private const int DWMWA_USE_IMMERSIVE_DARK_MODE = 20;
        private const int DWMWA_WINDOW_CORNER_PREFERENCE = 33;
        private const int DWMWA_BORDER_COLOR = 34;
        private const int DWMWA_SYSTEMBACKDROP_TYPE = 38;
        private const int DWMSBT_NONE = 1;
        private const int DWMWA_COLOR_NONE = unchecked((int)0xFFFFFFFE);
        private const int DWMWA_COLOR_DEFAULT = unchecked((int)0xFFFFFFFF);
        private const int DWMWCP_ROUND = 2;
        private const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;

        private const uint EVENT_SYSTEM_FOREGROUND = 0x0003;
        private const uint EVENT_SYSTEM_MOVESIZEEND = 0x000B;
        private const uint EVENT_SYSTEM_MINIMIZEEND = 0x0017;
        private const uint EVENT_OBJECT_DESTROY = 0x8001;
        private const uint EVENT_OBJECT_LOCATIONCHANGE = 0x800B;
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

                if (!cfg.AutoLaunch) continue;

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
                    ProcessStartInfo psi;
                    if (!string.IsNullOrEmpty(aumid))
                    {
                        psi = new ProcessStartInfo("explorer.exe", "shell:AppsFolder\\" + aumid);
                        psi.UseShellExecute = true;
                    }
                    else
                    {
                        psi = new ProcessStartInfo(cfg.ExePath);
                        psi.UseShellExecute = true;
                    }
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
                Rectangle outer = VisibleToOuterRect(ToScreenRect(MonitorLayout.Current(), apw.Config), apw.TopCropPx);
                bool restoreThick = (apw.OrigStyle & WS_THICKFRAME) != 0;
                long framelessStyle = GetWindowLongPtr64(apw.Hwnd, GWL_STYLE).ToInt64() & ~framelessMask;
                ResizeFramelessWindow(apw.Hwnd, HWND_BOTTOM, outer, framelessStyle, restoreThick);
                ApplyCleanClipRegion(apw);
                return;
            }

            RECT rgnBox;
            int rgnType = GetWindowRgnBox(apw.Hwnd, out rgnBox);
            RECT wr;
            int curW = 0, curH = 0;
            if (GetWindowRect(apw.Hwnd, out wr))
            {
                curW = wr.Right - wr.Left;
                curH = wr.Bottom - wr.Top;
            }
            if (rgnType == 0 || curW != apw.LastClipOuterW || curH != apw.LastClipOuterH)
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
                        Rectangle outer = Rectangle.FromLTRB(r.Left, r.Top, r.Right, r.Bottom);
                        map[cfg.Id] = OuterToVisibleRect(outer, apw.TopCropPx);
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
            ApplyScreenRectToConfig(MonitorLayout.Current(), cfg, targetRect);

            ActivePinnedWindow apw = new ActivePinnedWindow();
            apw.Config = cfg;
            apw.Hwnd = hwnd;
            apw.Pid = (int)pid;
            apw.OrigStyle = origStyle;
            apw.OrigExStyle = origExStyle;
            apw.OrigRect = origRect;
            apw.OrigTopMost = (origExStyle & WS_EX_TOPMOST) != 0;
            apw.TopCropPx = ComputeTopBarCropPx(hwnd, cfg.ClassName, cfg.ProcessName);
            CaptureOrigDwmAttributes(apw);

            _active[cfg.Id] = apw;
            _store.PinnedWindows.Add(cfg);
            InstallPerPinnedHook(apw);

            ApplyPinnedWindowStyles(apw, targetRect);
            RECT actualR;
            if (GetWindowRect(hwnd, out actualR))
            {
                Rectangle outerActual = Rectangle.FromLTRB(actualR.Left, actualR.Top, actualR.Right, actualR.Bottom);
                ApplyScreenRectToConfig(MonitorLayout.Current(), cfg, OuterToVisibleRect(outerActual, apw.TopCropPx));
            }

            _store.SaveConfig();
            SaveRestoreState();
            ScheduleChildFillSettle(apw);
            return cfg;
        }

        private void BindExistingWindow(PinnedWindowConfig cfg, IntPtr hwnd)
        {
            if (cfg == null || hwnd == IntPtr.Zero || !IsWindow(hwnd)) return;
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
            apw.TopCropPx = ComputeTopBarCropPx(hwnd, cfg.ClassName, cfg.ProcessName);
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
            bool restoreThick = (apw.OrigStyle & WS_THICKFRAME) != 0;
            long curStyle = GetWindowLongPtr64(apw.Hwnd, GWL_STYLE).ToInt64();
            long framelessStyle = curStyle & ~(WS_CAPTION | WS_THICKFRAME | WS_MINIMIZEBOX | WS_MAXIMIZEBOX | WS_SYSMENU | WS_BORDER | WS_MAXIMIZE | WS_MINIMIZE);

            Rectangle outerTarget = VisibleToOuterRect(targetRect, apw.TopCropPx);
            ResizeFramelessWindow(apw.Hwnd, zAfter, outerTarget, framelessStyle, restoreThick);
            // The cropped title bar scales with the DPI of the monitor the window just moved to.
            int crop = ComputeTopBarCropPx(apw.Hwnd, apw.Config.ClassName, apw.Config.ProcessName);
            if (crop != apw.TopCropPx)
            {
                apw.TopCropPx = crop;
                ResizeFramelessWindow(apw.Hwnd, zAfter, VisibleToOuterRect(targetRect, crop), framelessStyle, restoreThick);
            }
            ApplyCleanClipRegion(apw);

            RECT actualR;
            Rectangle actualVisible = GetWindowRect(apw.Hwnd, out actualR)
                ? OuterToVisibleRect(Rectangle.FromLTRB(actualR.Left, actualR.Top, actualR.Right, actualR.Bottom), apw.TopCropPx)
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
                Rectangle r = VisibleToOuterRect(ToScreenRect(MonitorLayout.Current(), apw.Config), apw.TopCropPx);
                SetWindowPos(apw.Hwnd, active ? HWND_NOTOPMOST : HWND_BOTTOM, r.X, r.Y, r.Width, r.Height, SWP_NOACTIVATE | SWP_SHOWWINDOW);
                ApplyCleanClipRegion(apw);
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

            ApplyFramelessDwmAttributes(hwnd);

            if (toggleHide) ShowWindow(hwnd, SW_SHOWNOACTIVATE);

            IntPtr zAfter = _inAdjustMode ? HWND_NOTOPMOST : HWND_BOTTOM;
            Rectangle outerTarget = VisibleToOuterRect(targetRect, apw.TopCropPx);
            ResizeFramelessWindow(hwnd, zAfter, outerTarget, newStyle, restoreThick);

            RECT actualR;
            if (GetWindowRect(hwnd, out actualR))
            {
                Rectangle scr = MonitorLayout.Find(MonitorLayout.Current(), apw.Config.Monitor).Bounds;
                Rectangle outerActual = Rectangle.FromLTRB(actualR.Left, actualR.Top, actualR.Right, actualR.Bottom);
                Rectangle vis = OuterToVisibleRect(outerActual, apw.TopCropPx);
                int vx = vis.X;
                int vy = vis.Y;
                int vw = vis.Width;
                int vh = vis.Height;
                bool shifted = false;
                if (vx + vw > scr.Right - 8) { vx = Math.Max(scr.Left + 8, scr.Right - 8 - vw); shifted = true; }
                if (vy + vh > scr.Bottom - 8) { vy = Math.Max(scr.Top + 8, scr.Bottom - 8 - vh); shifted = true; }
                if (shifted)
                {
                    Rectangle shiftedOuter = VisibleToOuterRect(new Rectangle(vx, vy, vw, vh), apw.TopCropPx);
                    SetWindowPos(hwnd, zAfter, shiftedOuter.X, shiftedOuter.Y, shiftedOuter.Width, shiftedOuter.Height, SWP_NOACTIVATE | SWP_SHOWWINDOW);
                }
            }
            ApplyCleanClipRegion(apw);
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
            ScheduleSingleSettleTick(apw, 180);
            ScheduleSingleSettleTick(apw, 480);
        }

        private void ScheduleSingleSettleTick(ActivePinnedWindow apw, int delayMs)
        {
            Timer t = new Timer();
            t.Interval = delayMs;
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
                ApplyCleanClipRegion(apw);
            };
            t.Start();
        }

        internal static bool IsBrowserProcess(string procName)
        {
            if (string.IsNullOrEmpty(procName)) return false;
            string p = procName.Trim();
            return p.Equals("chrome", StringComparison.OrdinalIgnoreCase) ||
                   p.Equals("msedge", StringComparison.OrdinalIgnoreCase) ||
                   p.Equals("brave", StringComparison.OrdinalIgnoreCase) ||
                   p.Equals("opera", StringComparison.OrdinalIgnoreCase) ||
                   p.Equals("opera_gx", StringComparison.OrdinalIgnoreCase) ||
                   p.Equals("vivaldi", StringComparison.OrdinalIgnoreCase) ||
                   p.Equals("firefox", StringComparison.OrdinalIgnoreCase) ||
                   p.Equals("zen", StringComparison.OrdinalIgnoreCase) ||
                   p.Equals("floorp", StringComparison.OrdinalIgnoreCase) ||
                   p.Equals("librewolf", StringComparison.OrdinalIgnoreCase) ||
                   p.Equals("waterfox", StringComparison.OrdinalIgnoreCase) ||
                   p.Equals("arc", StringComparison.OrdinalIgnoreCase) ||
                   p.Equals("comet", StringComparison.OrdinalIgnoreCase) ||
                   p.Equals("thorium", StringComparison.OrdinalIgnoreCase) ||
                   p.Equals("chromium", StringComparison.OrdinalIgnoreCase) ||
                   p.Equals("yandex", StringComparison.OrdinalIgnoreCase) ||
                   p.Equals("browser", StringComparison.OrdinalIgnoreCase) ||
                   p.Equals("maxthon", StringComparison.OrdinalIgnoreCase) ||
                   p.Equals("iridium", StringComparison.OrdinalIgnoreCase) ||
                   p.Equals("tor", StringComparison.OrdinalIgnoreCase) ||
                   p.Equals("duckduckgo", StringComparison.OrdinalIgnoreCase);
        }

        internal static int ComputeTopBarCropPx(IntPtr hwnd, string className, string procName)
        {
            int basePx = 0;
            string cls = className ?? "";
            string proc = procName ?? "";

            if (IsBrowserProcess(proc)) return 0;

            if (cls.Equals("WinUIDesktopWin32WindowClass", StringComparison.OrdinalIgnoreCase) ||
                cls.Equals("ApplicationFrameWindow", StringComparison.OrdinalIgnoreCase) ||
                proc.StartsWith("WhatsApp", StringComparison.OrdinalIgnoreCase))
            {
                basePx = 42;
            }
            else if (cls.Equals("CASCADIA_HOSTING_WINDOW_CLASS", StringComparison.OrdinalIgnoreCase) ||
                     proc.Equals("WindowsTerminal", StringComparison.OrdinalIgnoreCase))
            {
                basePx = 38;
            }
            else if (cls.Equals("SDL_app", StringComparison.OrdinalIgnoreCase) ||
                     proc.Equals("steamwebhelper", StringComparison.OrdinalIgnoreCase) ||
                     proc.Equals("steam", StringComparison.OrdinalIgnoreCase))
            {
                basePx = 38;
            }
            else if (proc.Equals("Antigravity", StringComparison.OrdinalIgnoreCase))
            {
                basePx = 48;
            }
            else if (cls.Equals("Chrome_WidgetWin_1", StringComparison.OrdinalIgnoreCase) ||
                     cls.Equals("Chrome_WidgetWin_0", StringComparison.OrdinalIgnoreCase) ||
                     proc.Equals("Discord", StringComparison.OrdinalIgnoreCase) ||
                     proc.Equals("Spotify", StringComparison.OrdinalIgnoreCase) ||
                     proc.Equals("Code", StringComparison.OrdinalIgnoreCase) ||
                     proc.Equals("Slack", StringComparison.OrdinalIgnoreCase) ||
                     proc.Equals("Notion", StringComparison.OrdinalIgnoreCase) ||
                     proc.Equals("Obsidian", StringComparison.OrdinalIgnoreCase) ||
                     proc.Equals("ms-teams", StringComparison.OrdinalIgnoreCase) ||
                     proc.Equals("Telegram", StringComparison.OrdinalIgnoreCase) ||
                     proc.Equals("Zed", StringComparison.OrdinalIgnoreCase))
            {
                basePx = 40;
            }

            if (basePx <= 0) return 0;

            double scale = 1.0;
            try
            {
                if (hwnd != IntPtr.Zero)
                {
                    uint dpi = GetDpiForWindow(hwnd);
                    if (dpi >= 96) scale = dpi / 96.0;
                }
            }
            catch { }
            return (int)Math.Round(basePx * scale);
        }

        private static Rectangle VisibleToOuterRect(Rectangle visible, int topCrop)
        {
            int crop = Math.Max(0, topCrop);
            if (crop == 0) return visible;
            return new Rectangle(visible.X, visible.Y - crop, visible.Width, visible.Height + crop);
        }

        private static Rectangle OuterToVisibleRect(Rectangle outer, int topCrop)
        {
            int crop = Math.Max(0, Math.Min(topCrop, Math.Max(0, outer.Height - 60)));
            if (crop == 0) return outer;
            return new Rectangle(outer.X, outer.Y + crop, outer.Width, outer.Height - crop);
        }

        private void ApplyCleanClipRegion(ActivePinnedWindow apw)
        {
            if (apw == null || !IsWindow(apw.Hwnd)) return;
            RECT wr;
            if (!GetWindowRect(apw.Hwnd, out wr)) return;
            int outerW = wr.Right - wr.Left;
            int outerH = wr.Bottom - wr.Top;
            if (outerW < 60 || outerH < 60) return;

            int clipLeft = 0;
            int clipTop = 0;
            int clipRight = outerW;
            int clipBottom = outerH;
            int clientTop = 0;

            RECT cr;
            POINT clientOrigin = new POINT();
            if (GetClientRect(apw.Hwnd, out cr) && ClientToScreen(apw.Hwnd, ref clientOrigin))
            {
                int cl = clientOrigin.X - wr.Left;
                int ct = clientOrigin.Y - wr.Top;
                int crx = cl + (cr.Right - cr.Left);
                int cby = ct + (cr.Bottom - cr.Top);
                if (cl >= 0 && cl <= 40) clipLeft = Math.Max(clipLeft, cl);
                if (ct >= 0 && ct <= 60)
                {
                    clientTop = ct;
                    clipTop = Math.Max(clipTop, ct);
                }
                if (crx > clipLeft + 60 && crx <= outerW) clipRight = Math.Min(clipRight, crx);
                if (cby > clipTop + 60 && cby <= outerH) clipBottom = Math.Min(clipBottom, cby);
            }

            int desiredTop = clientTop + Math.Max(0, apw.TopCropPx);
            clipTop = Math.Max(clipTop, Math.Min(desiredTop, Math.Max(0, clipBottom - 60)));

            int clientW = Math.Max(1, clipRight - clipLeft);
            int clientH = Math.Max(1, clipBottom - clientTop);
            int bestArea = 0;
            RECT bestChild = new RECT();
            EnumChildWindows(apw.Hwnd, delegate(IntPtr chWnd, IntPtr lParam)
            {
                if (!IsWindowVisible(chWnd)) return true;
                string chCls = GetWindowClass(chWnd);
                if (chCls.Equals("Intermediate D3D Window", StringComparison.OrdinalIgnoreCase)) return true;
                RECT cwr;
                if (GetWindowRect(chWnd, out cwr))
                {
                    int chw = cwr.Right - cwr.Left;
                    int chh = cwr.Bottom - cwr.Top;
                    if (chw > outerW + 4 || chh > outerH + 4) return true;
                    if (chw >= (clientW * 60) / 100 && chh >= (clientH * 60) / 100)
                    {
                        int area = chw * chh;
                        if (area > bestArea)
                        {
                            bestArea = area;
                            bestChild = cwr;
                        }
                    }
                }
                return true;
            }, IntPtr.Zero);

            bool isBrowser = apw.Config != null && IsBrowserProcess(apw.Config.ProcessName);
            if (bestArea > 0)
            {
                int cLeft = bestChild.Left - wr.Left;
                int cTop = bestChild.Top - wr.Top;
                int cRight = bestChild.Right - wr.Left;
                int cBottom = bestChild.Bottom - wr.Top;
                if (cLeft > clipLeft && (cLeft - clipLeft) <= 40) clipLeft = cLeft;
                if (!isBrowser && cTop > clipTop && (cTop - clipTop) <= 110) clipTop = cTop;
                if (cRight < clipRight && (clipRight - cRight) <= 64) clipRight = cRight;
                if (cBottom < clipBottom && (clipBottom - cBottom) <= 64) clipBottom = cBottom;
            }

            if (apw.Config != null && string.Equals(apw.Config.ProcessName, "Antigravity", StringComparison.OrdinalIgnoreCase))
            {
                double dpiScale = 1.0;
                try
                {
                    uint dpi = GetDpiForWindow(apw.Hwnd);
                    if (dpi >= 96) dpiScale = dpi / 96.0;
                }
                catch { }
                int pad = (int)Math.Round(8 * dpiScale);
                clipLeft += pad;
                clipRight -= pad;
                clipBottom -= pad;
            }

            if (clipRight - clipLeft < 60) { clipLeft = 0; clipRight = outerW; }
            if (clipBottom - clipTop < 60) { clipTop = 0; clipBottom = outerH; }

            apw.LastClipOuterW = outerW;
            apw.LastClipOuterH = outerH;

            IntPtr hRgn = CreateRoundRectRgn(clipLeft, clipTop, clipRight + 1, clipBottom + 1, 32, 32);
            if (hRgn != IntPtr.Zero)
            {
                if (SetWindowRgn(apw.Hwnd, hRgn, true) == 0)
                {
                    DeleteObject(hRgn);
                }
            }

            if (apw.Pid > 0)
            {
                string targetTitle = apw.Config != null ? (apw.Config.Title ?? "") : "";
                EnumWindows(delegate(IntPtr sibHwnd, IntPtr lParam)
                {
                    if (sibHwnd == apw.Hwnd || !IsWindowVisible(sibHwnd)) return true;
                    uint sibPid;
                    GetWindowThreadProcessId(sibHwnd, out sibPid);
                    if ((int)sibPid != apw.Pid) return true;
                    string sibCls = GetWindowClass(sibHwnd);
                    if (!sibCls.Equals("Chrome_WidgetWin_1", StringComparison.OrdinalIgnoreCase) &&
                        !sibCls.Equals("Chrome_WidgetWin_0", StringComparison.OrdinalIgnoreCase))
                    {
                        return true;
                    }
                    string sibTitle = GetWindowTitleText(sibHwnd);
                    if (!string.IsNullOrEmpty(sibTitle) &&
                        !string.Equals(sibTitle, targetTitle, StringComparison.OrdinalIgnoreCase))
                    {
                        return true;
                    }
                    RECT sr;
                    if (!GetWindowRect(sibHwnd, out sr)) return true;
                    if (Math.Abs(sr.Left - wr.Left) <= 24 && Math.Abs(sr.Top - wr.Top) <= 24 &&
                        Math.Abs(sr.Right - wr.Right) <= 24 && Math.Abs(sr.Bottom - wr.Bottom) <= 24)
                    {
                        int sl = (wr.Left + clipLeft) - sr.Left;
                        int st = (wr.Top + clipTop) - sr.Top;
                        int sright = (wr.Left + clipRight) - sr.Left;
                        int sbottom = (wr.Top + clipBottom) - sr.Top;
                        if (sright - sl >= 60 && sbottom - st >= 60)
                        {
                            IntPtr sibRgn = CreateRoundRectRgn(sl, st, sright + 1, sbottom + 1, 32, 32);
                            if (sibRgn != IntPtr.Zero)
                            {
                                if (SetWindowRgn(sibHwnd, sibRgn, true) == 0)
                                {
                                    DeleteObject(sibRgn);
                                }
                                else
                                {
                                    apw.ClippedSiblings.Add(sibHwnd);
                                }
                            }
                        }
                    }
                    return true;
                }, IntPtr.Zero);
            }

            SyncContourForPinned(apw, new Rectangle(wr.Left + clipLeft, wr.Top + clipTop, clipRight - clipLeft, clipBottom - clipTop));
        }

        private static void DisposeContour(ActivePinnedWindow apw)
        {
            if (apw == null || apw.Contour == null) return;
            try
            {
                if (!apw.Contour.IsDisposed)
                {
                    apw.Contour.HideOverlay();
                    apw.Contour.Dispose();
                }
            }
            catch { }
            apw.Contour = null;
        }

        private void SyncContourForPinned(ActivePinnedWindow apw, Rectangle visibleScreenRect)
        {
            if (_disposed || _inAdjustMode || apw == null || !IsWindow(apw.Hwnd) || !IsWindowVisible(apw.Hwnd) || IsIconic(apw.Hwnd))
            {
                if (apw != null && apw.Contour != null) apw.Contour.HideOverlay();
                return;
            }

            if (apw.Contour == null || apw.Contour.IsDisposed)
            {
                apw.Contour = new PinnedContourOverlay();
            }
            apw.Contour.UpdateContour(visibleScreenRect);
            SetWindowPos(apw.Contour.Handle, HWND_BOTTOM, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW);
            SetWindowPos(apw.Hwnd, apw.Contour.Handle, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
        }

        internal IntPtr GetContourHandleForTest(string id)
        {
            ActivePinnedWindow apw;
            if (string.IsNullOrEmpty(id) || !_active.TryGetValue(id, out apw) || apw.Contour == null || apw.Contour.IsDisposed || !apw.Contour.IsHandleCreated)
            {
                return IntPtr.Zero;
            }
            return apw.Contour.Handle;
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

            SetWindowRgn(hwnd, IntPtr.Zero, true);
            try
            {
                int defPolicy = DWMNCRP_USEWINDOWSTYLE;
                DwmSetWindowAttribute(hwnd, DWMWA_NCRENDERING_POLICY, ref defPolicy, sizeof(int));
                int origBackdrop = apw.OrigBackdropType;
                DwmSetWindowAttribute(hwnd, DWMWA_SYSTEMBACKDROP_TYPE, ref origBackdrop, sizeof(int));
                int origDark = apw.OrigDarkMode;
                DwmSetWindowAttribute(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE, ref origDark, sizeof(int));
                int defBorder = DWMWA_COLOR_DEFAULT;
                DwmSetWindowAttribute(hwnd, DWMWA_BORDER_COLOR, ref defBorder, sizeof(int));
            }
            catch { }
            foreach (IntPtr sib in apw.ClippedSiblings)
            {
                if (IsWindow(sib)) SetWindowRgn(sib, IntPtr.Zero, true);
            }
            apw.ClippedSiblings.Clear();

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

        private static void CaptureOrigDwmAttributes(ActivePinnedWindow apw)
        {
            if (apw == null || !IsWindow(apw.Hwnd)) return;
            try
            {
                int origBackdrop = 0;
                DwmGetWindowAttribute(apw.Hwnd, DWMWA_SYSTEMBACKDROP_TYPE, out origBackdrop, sizeof(int));
                apw.OrigBackdropType = origBackdrop;
                int origDark = 0;
                DwmGetWindowAttribute(apw.Hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE, out origDark, sizeof(int));
                apw.OrigDarkMode = origDark;
            }
            catch { }
        }

        private static void ApplyFramelessDwmAttributes(IntPtr hwnd)
        {
            if (hwnd == IntPtr.Zero || !IsWindow(hwnd)) return;
            try
            {
                int ncrp = DWMNCRP_DISABLED;
                DwmSetWindowAttribute(hwnd, DWMWA_NCRENDERING_POLICY, ref ncrp, sizeof(int));
                int noBackdrop = DWMSBT_NONE;
                DwmSetWindowAttribute(hwnd, DWMWA_SYSTEMBACKDROP_TYPE, ref noBackdrop, sizeof(int));
                int dark = 1;
                DwmSetWindowAttribute(hwnd, DWMWA_USE_IMMERSIVE_DARK_MODE, ref dark, sizeof(int));
                int noBorder = DWMWA_COLOR_NONE;
                DwmSetWindowAttribute(hwnd, DWMWA_BORDER_COLOR, ref noBorder, sizeof(int));
            }
            catch { }
        }

        private void PushToDesktopBottom(ActivePinnedWindow apw)
        {
            if (apw == null || !IsWindow(apw.Hwnd)) return;
            if (apw.Contour != null && !apw.Contour.IsDisposed && apw.Contour.IsHandleCreated && !_inAdjustMode)
            {
                SetWindowPos(apw.Contour.Handle, HWND_BOTTOM, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW);
                SetWindowPos(apw.Hwnd, apw.Contour.Handle, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
            }
            else
            {
                SetWindowPos(apw.Hwnd, HWND_BOTTOM, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
            }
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
            IntPtr exactFound = IntPtr.Zero;
            IntPtr fallbackFound = IntPtr.Zero;
            EnumWindows(delegate(IntPtr hwnd, IntPtr lParam)
            {
                if (IsPinnedWindow(hwnd)) return true;
                if (!IsWindowVisible(hwnd)) return true;

                int cloaked = 0;
                if (DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, out cloaked, sizeof(int)) == 0 && cloaked != 0)
                {
                    return true;
                }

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

                if (!IsIconic(hwnd))
                {
                    RECT wr;
                    if (GetWindowRect(hwnd, out wr) && ((wr.Right - wr.Left) < 80 || (wr.Bottom - wr.Top) < 60))
                    {
                        return true;
                    }
                }

                string title = GetWindowTitleText(hwnd);
                if (string.IsNullOrWhiteSpace(title)) return true;

                if (!string.IsNullOrEmpty(cfg.Title) && string.Equals(title, cfg.Title, StringComparison.OrdinalIgnoreCase))
                {
                    exactFound = hwnd;
                    return false;
                }
                if (fallbackFound == IntPtr.Zero) fallbackFound = hwnd;
                return true;
            }, IntPtr.Zero);
            return exactFound != IntPtr.Zero ? exactFound : fallbackFound;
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

        internal static void ApplyScreenRectToConfig(List<MonitorArea> areas, PinnedWindowConfig cfg, Rectangle rect)
        {
            if (cfg == null || rect.X <= -16000 || rect.Y <= -16000 || rect.Width < 120 || rect.Height < 80) return;
            MonitorArea area = MonitorLayout.Of(areas, rect, false);
            Rectangle scr = area.Bounds;
            cfg.Monitor = area.Device;
            int sw = Math.Max(1, scr.Width);
            int sh = Math.Max(1, scr.Height);
            double w = Math.Max(0.10, Math.Min(0.95, (double)rect.Width / sw));
            double h = Math.Max(0.10, Math.Min(0.95, (double)rect.Height / sh));
            double x = Math.Max(0.0, Math.Min(Math.Min(0.88, Math.Max(0.0, 1.0 - w)), (double)(rect.X - scr.X) / sw));
            double y = Math.Max(0.0, Math.Min(Math.Min(0.88, Math.Max(0.0, 1.0 - h)), (double)(rect.Y - scr.Y) / sh));
            cfg.X = x;
            cfg.Y = y;
            cfg.W = w;
            cfg.H = h;
        }

        private static string TryGetProcessAumid(uint pid)
        {
            IntPtr hProc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
            if (hProc == IntPtr.Zero) return "";
            try
            {
                uint len = 260;
                StringBuilder sb = new StringBuilder((int)len);
                int hr = GetApplicationUserModelId(hProc, ref len, sb);
                if (hr == 0) return sb.ToString();
            }
            catch { }
            finally
            {
                CloseHandle(hProc);
            }
            return "";
        }

        private static string ResolveLaunchAumid(PinnedWindowConfig cfg)
        {
            if (cfg == null) return "";
            if (!string.IsNullOrEmpty(cfg.Aumid)) return cfg.Aumid;
            if (string.IsNullOrEmpty(cfg.ExePath)) return "";

            int idx = cfg.ExePath.IndexOf("\\WindowsApps\\", StringComparison.OrdinalIgnoreCase);
            if (idx < 0) return "";
            try
            {
                string after = cfg.ExePath.Substring(idx + "\\WindowsApps\\".Length);
                int slash = after.IndexOf('\\');
                if (slash <= 0) return "";
                string pkgFolder = after.Substring(0, slash);
                int firstUnderscore = pkgFolder.IndexOf('_');
                int lastUnderscore = pkgFolder.LastIndexOf('_');
                if (firstUnderscore <= 0 || lastUnderscore <= firstUnderscore) return "";
                string pkgName = pkgFolder.Substring(0, firstUnderscore);
                string publisherId = pkgFolder.Substring(lastUnderscore + 1);
                string pfn = pkgName + "_" + publisherId;

                string appId = "App";
                string manifestPath = Path.Combine(cfg.ExePath.Substring(0, idx + "\\WindowsApps\\".Length + slash), "AppxManifest.xml");
                if (File.Exists(manifestPath))
                {
                    string xml = File.ReadAllText(manifestPath, Encoding.UTF8);
                    System.Text.RegularExpressions.Match m = System.Text.RegularExpressions.Regex.Match(xml, "<Application\\b[^>]*\\bId\\s*=\\s*\"([^\"]+)\"");
                    if (m.Success && !string.IsNullOrEmpty(m.Groups[1].Value))
                    {
                        appId = m.Groups[1].Value;
                    }
                }
                return pfn + "!" + appId;
            }
            catch { }
            return "";
        }

        internal static Rectangle ToScreenRect(List<MonitorArea> areas, PinnedWindowConfig cfg)
        {
            Rectangle scr = MonitorLayout.Find(areas, cfg.Monitor).Bounds;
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
