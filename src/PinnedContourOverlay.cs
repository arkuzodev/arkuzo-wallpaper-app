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
        public HashSet<IntPtr> ClippedSiblings = new HashSet<IntPtr>();
        public IntPtr LocationHook;
        public Rectangle LastClipRect;
        // Empty border the app leaves inside its window. Slots and outlines use the visible part.
        public Padding Insets;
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

        // Solid background for apps that draw on the Windows 11 material, which is lost without a frame. Empty for all others.
        internal readonly Color Fill;

        public PinnedContourOverlay(Color fill)
        {
            Fill = fill;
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
                    using (Brush fillBrush = new SolidBrush(Fill))
                    {
                        if (!Fill.IsEmpty) g.FillPath(fillBrush, collarPath);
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
}
