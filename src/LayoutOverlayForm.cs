using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace Arkuzo
{
    internal sealed class LayoutOverlayForm : Form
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
        private static extern bool SetForegroundWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern int ReleaseDC(IntPtr hWnd, IntPtr hDC);

        [DllImport("gdi32.dll")]
        private static extern IntPtr CreateCompatibleDC(IntPtr hDC);

        [DllImport("gdi32.dll")]
        private static extern bool DeleteDC(IntPtr hdc);

        [DllImport("gdi32.dll")]
        private static extern IntPtr SelectObject(IntPtr hDC, IntPtr hObject);

        [DllImport("gdi32.dll")]
        private static extern bool DeleteObject(IntPtr hObject);

        private const int WS_EX_LAYERED = 0x00080000;
        private const int WS_EX_TOPMOST = 0x00000008;
        private const int ULW_ALPHA = 0x00000002;
        private const byte AC_SRC_OVER = 0x00;
        private const byte AC_SRC_ALPHA = 0x01;

        private sealed class DragItem
        {
            public string Key;
            public string Label;
            public Rectangle Rect;
            public double Scale;
        }

        private readonly List<DragItem> _items = new List<DragItem>();
        private readonly Dictionary<string, double> _scales = new Dictionary<string, double>(StringComparer.OrdinalIgnoreCase);
        private Rectangle _toolbarRect;
        private Rectangle _resetBtnRect;
        private Rectangle _finishBtnRect;

        private string _hoverKey;
        private bool _hoverResize;
        private bool _hoverReset;
        private bool _hoverFinish;

        private DragItem _dragging;
        private Point _dragOffset;

        private DragItem _resizing;
        private Point _resizeStartMouse;
        private Rectangle _resizeStartRect;
        private double _resizeStartScale;

        private const int EdgePad = 24;
        private const int SnapDist = 12;

        private int _lastEmitTick;
        private int? _snapX;
        private int? _snapY;

        public event Action<string, double, double> PositionChanged;
        public event Action<string, double> ScaleChanged;
        public event Action<string, double, double, double> TransformChanged;
        public event Action ResetRequested;

        public LayoutOverlayForm(Dictionary<string, Rectangle> bounds, Dictionary<string, double> scales)
        {
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.Manual;
            WindowState = FormWindowState.Normal;
            ShowInTaskbar = false;
            TopMost = true;
            KeyPreview = true;

            Rectangle scr = Screen.PrimaryScreen.Bounds;
            Bounds = scr;

            int tbW = 500;
            int tbH = 48;
            int tbX = (scr.Width - tbW) / 2;
            int tbY = 22;
            _toolbarRect = new Rectangle(tbX, tbY, tbW, tbH);
            _resetBtnRect = new Rectangle(tbX + tbW - 178, tbY + 9, 76, 30);
            _finishBtnRect = new Rectangle(tbX + tbW - 94, tbY + 9, 82, 30);

            if (scales != null)
            {
                foreach (KeyValuePair<string, double> kv in scales)
                {
                    _scales[kv.Key] = kv.Value;
                }
            }
            LoadItems(bounds);
        }

        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams cp = base.CreateParams;
                cp.ExStyle |= WS_EX_LAYERED | WS_EX_TOPMOST;
                return cp;
            }
        }

        protected override void OnShown(EventArgs e)
        {
            base.OnShown(e);
            RedrawLayered();
            Activate();
            SetForegroundWindow(Handle);
        }

        public void UpdateBounds(Dictionary<string, Rectangle> bounds)
        {
            if (_dragging != null || _resizing != null) return;
            LoadItems(bounds);
            if (IsHandleCreated && Visible) RedrawLayered();
        }

        public void UpdateScales(Dictionary<string, double> scales)
        {
            if (scales != null)
            {
                foreach (KeyValuePair<string, double> kv in scales)
                {
                    _scales[kv.Key] = kv.Value;
                }
            }
            for (int i = 0; i < _items.Count; i++)
            {
                double sc;
                _items[i].Scale = _scales.TryGetValue(_items[i].Key, out sc) ? sc : 1.0;
            }
            if (IsHandleCreated && Visible && _resizing == null) RedrawLayered();
        }

        private void LoadItems(Dictionary<string, Rectangle> bounds)
        {
            _items.Clear();
            if (bounds == null) return;
            AddIfPresent(bounds, "clock", "Clock");
            AddIfPresent(bounds, "pc", "PC Statistics");
            AddIfPresent(bounds, "weather", "Weather");
            AddIfPresent(bounds, "agents", "AI Agents");
        }

        private void AddIfPresent(Dictionary<string, Rectangle> bounds, string key, string label)
        {
            Rectangle r;
            if (bounds.TryGetValue(key, out r) && r.Width > 10 && r.Height > 10)
            {
                DragItem it = new DragItem();
                it.Key = key;
                it.Label = label;
                it.Rect = r;
                double sc;
                it.Scale = _scales.TryGetValue(key, out sc) ? sc : 1.0;
                _items.Add(it);
            }
        }

        private static Rectangle GetResizeHandleHitRect(Rectangle box)
        {
            return new Rectangle(box.Right - 10, box.Bottom - 10, 22, 22);
        }

        protected override void OnKeyDown(KeyEventArgs e)
        {
            base.OnKeyDown(e);
            if (e.KeyCode == Keys.Escape || e.KeyCode == Keys.Enter)
            {
                Close();
            }
        }

        protected override void OnMouseDown(MouseEventArgs e)
        {
            base.OnMouseDown(e);
            if (e.Button != MouseButtons.Left) return;

            if (_finishBtnRect.Contains(e.Location))
            {
                Close();
                return;
            }
            if (_resetBtnRect.Contains(e.Location))
            {
                if (ResetRequested != null) ResetRequested();
                return;
            }

            // 1. Check bottom-right resize handles first
            for (int i = _items.Count - 1; i >= 0; i--)
            {
                DragItem it = _items[i];
                Rectangle box = Rectangle.Inflate(it.Rect, 4, 4);
                if (GetResizeHandleHitRect(box).Contains(e.Location))
                {
                    _resizing = it;
                    _resizeStartMouse = e.Location;
                    _resizeStartRect = it.Rect;
                    _resizeStartScale = it.Scale > 0.1 ? it.Scale : 1.0;
                    Capture = true;
                    RedrawLayered();
                    return;
                }
            }

            // 2. Check widget move hit boxes
            for (int i = _items.Count - 1; i >= 0; i--)
            {
                DragItem it = _items[i];
                Rectangle hit = Rectangle.Inflate(it.Rect, 6, 6);
                if (hit.Contains(e.Location))
                {
                    _dragging = it;
                    _dragOffset = new Point(e.X - it.Rect.X, e.Y - it.Rect.Y);
                    Capture = true;
                    RedrawLayered();
                    return;
                }
            }
        }

        protected override void OnMouseMove(MouseEventArgs e)
        {
            base.OnMouseMove(e);
            if (_resizing != null)
            {
                int vw = Math.Max(1, Width);
                int vh = Math.Max(1, Height);
                double baseW = Math.Max(40.0, _resizeStartRect.Width);
                double baseH = Math.Max(40.0, _resizeStartRect.Height);
                int dx = e.X - _resizeStartMouse.X;
                int dy = e.Y - _resizeStartMouse.Y;

                // Diagonal vector projection for smooth symmetric grow/shrink
                double dot = (baseW + dx) * baseW + (baseH + dy) * baseH;
                double denom = baseW * baseW + baseH * baseH;
                double factor = denom > 1.0 ? (dot / denom) : 1.0;

                double newScale = ClampScale(_resizeStartScale * factor);
                double ratio = newScale / _resizeStartScale;
                double candW = Math.Max(36.0, baseW * ratio);
                double candH = Math.Max(28.0, baseH * ratio);

                int candX = ClampCoord(_resizeStartRect.X, EdgePad, Math.Max(EdgePad, vw - EdgePad - (int)Math.Round(candW)));
                int candY = ClampCoord(_resizeStartRect.Y, EdgePad, Math.Max(EdgePad, vh - EdgePad - (int)Math.Round(candH)));

                // Collect magnetic snapline targets (screen edges, centers, sibling widget edges)
                List<int> xTargets = new List<int>();
                xTargets.Add(EdgePad);
                xTargets.Add(vw - EdgePad);
                xTargets.Add(vw / 2);
                List<int> yTargets = new List<int>();
                yTargets.Add(EdgePad);
                yTargets.Add(vh - EdgePad);
                yTargets.Add(vh / 2);
                for (int i = 0; i < _items.Count; i++)
                {
                    DragItem other = _items[i];
                    if (other == _resizing) continue;
                    xTargets.Add(other.Rect.X);
                    xTargets.Add(other.Rect.Right);
                    yTargets.Add(other.Rect.Y);
                    yTargets.Add(other.Rect.Bottom);
                }

                // Evaluate closest snap on X and Y
                double bestDelta = SnapDist + 0.01;
                double snappedScale = newScale;
                bool hasSnap = false;

                bool rightClamped = candX < _resizeStartRect.X;
                for (int i = 0; i < xTargets.Count; i++)
                {
                    int tx = xTargets[i];
                    double edgeX = rightClamped ? candX : (candX + candW);
                    double dist = Math.Abs(edgeX - tx);
                    if (dist <= SnapDist && dist < bestDelta)
                    {
                        double targetW = rightClamped ? ((vw - EdgePad) - tx) : (tx - candX);
                        if (targetW >= 36.0)
                        {
                            double sc = ClampScale(_resizeStartScale * (targetW / baseW));
                            double actualW = baseW * (sc / _resizeStartScale);
                            int actualX = rightClamped
                                ? ClampCoord(_resizeStartRect.X, EdgePad, Math.Max(EdgePad, vw - EdgePad - (int)Math.Round(actualW)))
                                : candX;
                            double actualEdge = rightClamped ? actualX : (actualX + actualW);
                            if (Math.Abs(actualEdge - tx) <= 2.5)
                            {
                                bestDelta = dist;
                                snappedScale = sc;
                                hasSnap = true;
                            }
                        }
                    }
                }

                bool bottomClamped = candY < _resizeStartRect.Y;
                for (int i = 0; i < yTargets.Count; i++)
                {
                    int ty = yTargets[i];
                    double edgeY = bottomClamped ? candY : (candY + candH);
                    double dist = Math.Abs(edgeY - ty);
                    if (dist <= SnapDist && dist < bestDelta)
                    {
                        double targetH = bottomClamped ? ((vh - EdgePad) - ty) : (ty - candY);
                        if (targetH >= 28.0)
                        {
                            double sc = ClampScale(_resizeStartScale * (targetH / baseH));
                            double actualH = baseH * (sc / _resizeStartScale);
                            int actualY = bottomClamped
                                ? ClampCoord(_resizeStartRect.Y, EdgePad, Math.Max(EdgePad, vh - EdgePad - (int)Math.Round(actualH)))
                                : candY;
                            double actualEdge = bottomClamped ? actualY : (actualY + actualH);
                            if (Math.Abs(actualEdge - ty) <= 2.5)
                            {
                                bestDelta = dist;
                                snappedScale = sc;
                                hasSnap = true;
                            }
                        }
                    }
                }

                if (hasSnap) newScale = snappedScale;

                double finalRatio = newScale / _resizeStartScale;
                int newW = Math.Max(36, Math.Min(Math.Max(36, vw - EdgePad * 2), (int)Math.Round(baseW * finalRatio)));
                int newH = Math.Max(28, Math.Min(Math.Max(28, vh - EdgePad * 2), (int)Math.Round(baseH * finalRatio)));
                int newX = ClampCoord(_resizeStartRect.X, EdgePad, Math.Max(EdgePad, vw - EdgePad - newW));
                int newY = ClampCoord(_resizeStartRect.Y, EdgePad, Math.Max(EdgePad, vh - EdgePad - newH));

                _snapX = null;
                _snapY = null;
                for (int i = 0; i < xTargets.Count; i++)
                {
                    int tx = xTargets[i];
                    if (Math.Abs(newX - tx) <= 2 || Math.Abs((newX + newW) - tx) <= 2)
                    {
                        _snapX = tx;
                        break;
                    }
                }
                for (int i = 0; i < yTargets.Count; i++)
                {
                    int ty = yTargets[i];
                    if (Math.Abs(newY - ty) <= 2 || Math.Abs((newY + newH) - ty) <= 2)
                    {
                        _snapY = ty;
                        break;
                    }
                }

                _resizing.Scale = newScale;
                _scales[_resizing.Key] = newScale;
                _resizing.Rect = new Rectangle(newX, newY, newW, newH);
                RedrawLayered();

                int now = Environment.TickCount;
                if (unchecked(now - _lastEmitTick) >= 16)
                {
                    _lastEmitTick = now;
                    EmitTransform(_resizing);
                }
                return;
            }

            if (_dragging != null)
            {
                int vw = Math.Max(1, Width);
                int vh = Math.Max(1, Height);
                int nx = e.X - _dragOffset.X;
                int ny = e.Y - _dragOffset.Y;

                nx = ClampCoord(nx, EdgePad, Math.Max(EdgePad, vw - _dragging.Rect.Width - EdgePad));
                ny = ClampCoord(ny, EdgePad, Math.Max(EdgePad, vh - _dragging.Rect.Height - EdgePad));

                _snapX = null;
                _snapY = null;

                int centerTargetX = (vw - _dragging.Rect.Width) / 2;
                int centerTargetY = (vh - _dragging.Rect.Height) / 2;
                if (Math.Abs(nx - EdgePad) <= SnapDist) { nx = EdgePad; _snapX = EdgePad; }
                else if (Math.Abs((nx + _dragging.Rect.Width) - (vw - EdgePad)) <= SnapDist) { nx = vw - EdgePad - _dragging.Rect.Width; _snapX = vw - EdgePad; }
                else if (Math.Abs(nx - centerTargetX) <= SnapDist) { nx = centerTargetX; _snapX = vw / 2; }

                if (Math.Abs(ny - EdgePad) <= SnapDist) { ny = EdgePad; _snapY = EdgePad; }
                else if (Math.Abs((ny + _dragging.Rect.Height) - (vh - EdgePad)) <= SnapDist) { ny = vh - EdgePad - _dragging.Rect.Height; _snapY = vh - EdgePad; }
                else if (Math.Abs(ny - centerTargetY) <= SnapDist) { ny = centerTargetY; _snapY = vh / 2; }

                for (int i = 0; i < _items.Count; i++)
                {
                    DragItem other = _items[i];
                    if (other == _dragging) continue;
                    if (Math.Abs(nx - other.Rect.X) <= SnapDist) { nx = other.Rect.X; _snapX = other.Rect.X; }
                    else if (Math.Abs(nx - other.Rect.Right) <= SnapDist) { nx = other.Rect.Right; _snapX = other.Rect.Right; }
                    else if (Math.Abs((nx + _dragging.Rect.Width) - other.Rect.Right) <= SnapDist) { nx = other.Rect.Right - _dragging.Rect.Width; _snapX = other.Rect.Right; }
                    else if (Math.Abs((nx + _dragging.Rect.Width) - other.Rect.X) <= SnapDist) { nx = other.Rect.X - _dragging.Rect.Width; _snapX = other.Rect.X; }

                    if (Math.Abs(ny - other.Rect.Y) <= SnapDist) { ny = other.Rect.Y; _snapY = other.Rect.Y; }
                    else if (Math.Abs(ny - other.Rect.Bottom) <= SnapDist) { ny = other.Rect.Bottom; _snapY = other.Rect.Bottom; }
                    else if (Math.Abs((ny + _dragging.Rect.Height) - other.Rect.Bottom) <= SnapDist) { ny = other.Rect.Bottom - _dragging.Rect.Height; _snapY = other.Rect.Bottom; }
                    else if (Math.Abs((ny + _dragging.Rect.Height) - other.Rect.Y) <= SnapDist) { ny = other.Rect.Y - _dragging.Rect.Height; _snapY = other.Rect.Y; }
                }

                _dragging.Rect = new Rectangle(nx, ny, _dragging.Rect.Width, _dragging.Rect.Height);
                RedrawLayered();

                int now = Environment.TickCount;
                if (unchecked(now - _lastEmitTick) >= 16)
                {
                    _lastEmitTick = now;
                    EmitPosition(_dragging);
                }
                return;
            }

            string prevHover = _hoverKey;
            bool prevResize = _hoverResize;
            bool prevReset = _hoverReset;
            bool prevFinish = _hoverFinish;

            _hoverReset = _resetBtnRect.Contains(e.Location);
            _hoverFinish = _finishBtnRect.Contains(e.Location);
            _hoverKey = null;
            _hoverResize = false;

            if (!_hoverReset && !_hoverFinish)
            {
                for (int i = _items.Count - 1; i >= 0; i--)
                {
                    Rectangle box = Rectangle.Inflate(_items[i].Rect, 4, 4);
                    if (GetResizeHandleHitRect(box).Contains(e.Location))
                    {
                        _hoverKey = _items[i].Key;
                        _hoverResize = true;
                        break;
                    }
                    if (Rectangle.Inflate(_items[i].Rect, 6, 6).Contains(e.Location))
                    {
                        _hoverKey = _items[i].Key;
                        break;
                    }
                }
            }

            Cursor = _hoverResize ? Cursors.SizeNWSE
                : (_hoverKey != null ? Cursors.SizeAll
                : ((_hoverReset || _hoverFinish) ? Cursors.Hand : Cursors.Default));

            if (prevHover != _hoverKey || prevResize != _hoverResize || prevReset != _hoverReset || prevFinish != _hoverFinish)
            {
                RedrawLayered();
            }
        }

        protected override void OnMouseUp(MouseEventArgs e)
        {
            base.OnMouseUp(e);
            if (_resizing != null)
            {
                DragItem finished = _resizing;
                _resizing = null;
                _snapX = null;
                _snapY = null;
                Capture = false;
                EmitTransform(finished);
                RedrawLayered();
            }
            else if (_dragging != null)
            {
                DragItem finished = _dragging;
                _dragging = null;
                _snapX = null;
                _snapY = null;
                Capture = false;
                EmitPosition(finished);
                RedrawLayered();
            }
        }

        protected override void OnMouseWheel(MouseEventArgs e)
        {
            base.OnMouseWheel(e);
            if (_dragging != null || _resizing != null) return;
            int vw = Math.Max(1, Width);
            int vh = Math.Max(1, Height);
            for (int i = _items.Count - 1; i >= 0; i--)
            {
                DragItem it = _items[i];
                if (Rectangle.Inflate(it.Rect, 6, 6).Contains(e.Location))
                {
                    double oldSc = it.Scale > 0.1 ? it.Scale : 1.0;
                    double nextSc = ClampScale(oldSc + (e.Delta > 0 ? 0.05 : -0.05));
                    double ratio = nextSc / oldSc;
                    int newW = Math.Max(36, Math.Min(Math.Max(36, vw - EdgePad * 2), (int)Math.Round(it.Rect.Width * ratio)));
                    int newH = Math.Max(28, Math.Min(Math.Max(28, vh - EdgePad * 2), (int)Math.Round(it.Rect.Height * ratio)));
                    int newX = ClampCoord(it.Rect.X, EdgePad, Math.Max(EdgePad, vw - EdgePad - newW));
                    int newY = ClampCoord(it.Rect.Y, EdgePad, Math.Max(EdgePad, vh - EdgePad - newH));
                    it.Scale = nextSc;
                    _scales[it.Key] = nextSc;
                    it.Rect = new Rectangle(newX, newY, newW, newH);
                    EmitTransform(it);
                    RedrawLayered();
                    return;
                }
            }
        }

        private static double ClampScale(double v)
        {
            return Math.Max(0.55, Math.Min(1.80, v));
        }

        private static int ClampCoord(int v, int lo, int hi)
        {
            if (hi < lo) return lo;
            if (v < lo) return lo;
            if (v > hi) return hi;
            return v;
        }

        private void EmitPosition(DragItem it)
        {
            if (it == null || PositionChanged == null) return;
            double nx = Math.Max(0.0, Math.Min(1.0, (double)it.Rect.X / Math.Max(1, Width)));
            double ny = Math.Max(0.0, Math.Min(1.0, (double)it.Rect.Y / Math.Max(1, Height)));
            PositionChanged(it.Key, Math.Round(nx, 4), Math.Round(ny, 4));
        }

        private void EmitTransform(DragItem it)
        {
            if (it == null) return;
            double nx = Math.Max(0.0, Math.Min(1.0, (double)it.Rect.X / Math.Max(1, Width)));
            double ny = Math.Max(0.0, Math.Min(1.0, (double)it.Rect.Y / Math.Max(1, Height)));
            double sc = Math.Round(it.Scale, 3);
            if (TransformChanged != null)
            {
                TransformChanged(it.Key, Math.Round(nx, 4), Math.Round(ny, 4), sc);
            }
            else if (ScaleChanged != null)
            {
                ScaleChanged(it.Key, sc);
            }
        }

        private void EmitScale(DragItem it)
        {
            if (it == null || ScaleChanged == null) return;
            ScaleChanged(it.Key, Math.Round(it.Scale, 3));
        }

        private void RedrawLayered()
        {
            if (!IsHandleCreated || Width <= 0 || Height <= 0) return;

            using (Bitmap bmp = new Bitmap(Width, Height, PixelFormat.Format32bppPArgb))
            {
                using (Graphics g = Graphics.FromImage(bmp))
                {
                    g.SmoothingMode = SmoothingMode.AntiAlias;
                    g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;

                    g.Clear(Color.FromArgb(20, 6, 10, 18));

                    if (_snapX.HasValue)
                    {
                        using (Pen sp = new Pen(Color.FromArgb(180, 56, 189, 248), 1.5f))
                        {
                            sp.DashStyle = DashStyle.Dash;
                            g.DrawLine(sp, _snapX.Value, 0, _snapX.Value, Height);
                        }
                    }
                    if (_snapY.HasValue)
                    {
                        using (Pen sp = new Pen(Color.FromArgb(180, 56, 189, 248), 1.5f))
                        {
                            sp.DashStyle = DashStyle.Dash;
                            g.DrawLine(sp, 0, _snapY.Value, Width, _snapY.Value);
                        }
                    }

                    using (Font tagFont = new Font("Segoe UI", 9.5f, FontStyle.Bold))
                    {
                        for (int i = 0; i < _items.Count; i++)
                        {
                            DragItem it = _items[i];
                            bool active = (_dragging == it) || (_resizing == it) || (_hoverKey == it.Key);
                            bool resizingThis = (_resizing == it) || (_hoverKey == it.Key && _hoverResize);
                            Rectangle box = Rectangle.Inflate(it.Rect, 4, 4);

                            using (GraphicsPath path = RoundedRect(box, 14))
                            {
                                using (SolidBrush fill = new SolidBrush(Color.FromArgb(active ? 26 : 10, 56, 189, 248)))
                                {
                                    g.FillPath(fill, path);
                                }
                                using (Pen pen = new Pen(Color.FromArgb(active ? 245 : 155, 56, 189, 248), active ? 2.2f : 1.4f))
                                {
                                    if (!active) pen.DashPattern = new float[] { 5f, 4f };
                                    g.DrawPath(pen, path);
                                }
                            }

                            // Bottom-right resize grip handle
                            Rectangle grip = new Rectangle(box.Right - 7, box.Bottom - 7, 14, 14);
                            using (GraphicsPath gp = RoundedRect(grip, 4))
                            using (SolidBrush gbg = new SolidBrush(resizingThis ? Color.FromArgb(255, 125, 211, 252) : Color.FromArgb(235, 56, 189, 248)))
                            using (Pen gbd = new Pen(Color.FromArgb(255, 6, 19, 31), 1.4f))
                            {
                                g.FillPath(gbg, gp);
                                g.DrawPath(gbd, gp);
                            }

                            string tagText = string.Format("{0} · {1}%", it.Label, Math.Round(it.Scale * 100));
                            SizeF ts = g.MeasureString(tagText, tagFont);
                            int pillW = (int)Math.Ceiling(ts.Width) + 16;
                            int pillH = 22;
                            int pillY = box.Y - pillH - 4;
                            if (pillY < 8) pillY = box.Y + 6;
                            Rectangle pill = new Rectangle(box.X, pillY, pillW, pillH);

                            using (GraphicsPath pp = RoundedRect(pill, 7))
                            using (SolidBrush pbg = new SolidBrush(Color.FromArgb(235, 16, 22, 34)))
                            using (Pen pbd = new Pen(Color.FromArgb(active ? 240 : 140, 56, 189, 248), 1f))
                            {
                                g.FillPath(pbg, pp);
                                g.DrawPath(pbd, pp);
                            }
                            using (SolidBrush tb = new SolidBrush(Color.FromArgb(245, 224, 242, 254)))
                            {
                                g.DrawString(tagText, tagFont, tb, pill.X + 8, pill.Y + 3);
                            }
                        }
                    }

                    using (GraphicsPath tbPath = RoundedRect(_toolbarRect, 14))
                    using (SolidBrush tbBg = new SolidBrush(Color.FromArgb(242, 17, 22, 33)))
                    using (Pen tbBorder = new Pen(Color.FromArgb(140, 56, 189, 248), 1.2f))
                    {
                        g.FillPath(tbBg, tbPath);
                        g.DrawPath(tbBorder, tbPath);
                    }

                    using (Font msgFont = new Font("Segoe UI", 9.8f, FontStyle.Regular))
                    using (SolidBrush msgBrush = new SolidBrush(Color.FromArgb(235, 232, 240, 250)))
                    {
                        g.DrawString("Drag to move · drag corner to resize", msgFont, msgBrush, _toolbarRect.X + 18, _toolbarRect.Y + 14);
                    }

                    using (GraphicsPath rp = RoundedRect(_resetBtnRect, 8))
                    using (SolidBrush rbg = new SolidBrush(_hoverReset ? Color.FromArgb(255, 42, 52, 72) : Color.FromArgb(255, 28, 35, 49)))
                    using (Pen rbd = new Pen(Color.FromArgb(110, 255, 255, 255), 1f))
                    {
                        g.FillPath(rbg, rp);
                        g.DrawPath(rbd, rp);
                    }
                    using (Font btnFont = new Font("Segoe UI", 9.5f, FontStyle.Bold))
                    using (SolidBrush rtb = new SolidBrush(Color.FromArgb(245, 220, 230, 245)))
                    {
                        StringFormat sf = new StringFormat();
                        sf.Alignment = StringAlignment.Center;
                        sf.LineAlignment = StringAlignment.Center;
                        g.DrawString("Reset", btnFont, rtb, _resetBtnRect, sf);

                        using (GraphicsPath fp = RoundedRect(_finishBtnRect, 8))
                        using (SolidBrush fbg = new SolidBrush(_hoverFinish ? Color.FromArgb(255, 102, 207, 252) : Color.FromArgb(255, 56, 189, 248)))
                        {
                            g.FillPath(fbg, fp);
                        }
                        using (SolidBrush ftb = new SolidBrush(Color.FromArgb(255, 6, 19, 31)))
                        {
                            g.DrawString("Finish", btnFont, ftb, _finishBtnRect, sf);
                        }
                    }
                }

                IntPtr screenDc = GetDC(IntPtr.Zero);
                IntPtr memDc = CreateCompatibleDC(screenDc);
                IntPtr hBitmap = IntPtr.Zero;
                IntPtr oldBitmap = IntPtr.Zero;
                try
                {
                    hBitmap = bmp.GetHbitmap(Color.FromArgb(0));
                    oldBitmap = SelectObject(memDc, hBitmap);
                    SIZE size = new SIZE { cx = bmp.Width, cy = bmp.Height };
                    POINT topPos = new POINT { x = Left, y = Top };
                    POINT srcPos = new POINT { x = 0, y = 0 };
                    BLENDFUNCTION blend = new BLENDFUNCTION
                    {
                        BlendOp = AC_SRC_OVER,
                        BlendFlags = 0,
                        SourceConstantAlpha = 255,
                        AlphaFormat = AC_SRC_ALPHA
                    };
                    UpdateLayeredWindow(Handle, screenDc, ref topPos, ref size, memDc, ref srcPos, 0, ref blend, ULW_ALPHA);
                }
                finally
                {
                    if (oldBitmap != IntPtr.Zero) SelectObject(memDc, oldBitmap);
                    if (hBitmap != IntPtr.Zero) DeleteObject(hBitmap);
                    DeleteDC(memDc);
                    ReleaseDC(IntPtr.Zero, screenDc);
                }
            }
        }

        private static GraphicsPath RoundedRect(Rectangle r, int radius)
        {
            int d = radius * 2;
            GraphicsPath path = new GraphicsPath();
            path.AddArc(r.X, r.Y, d, d, 180, 90);
            path.AddArc(r.Right - d, r.Y, d, d, 270, 90);
            path.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
            path.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
            path.CloseFigure();
            return path;
        }
    }
}
