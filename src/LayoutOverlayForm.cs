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
        private struct UPDATELAYEREDWINDOWINFO
        {
            public int cbSize;
            public IntPtr hdcDst, pptDst, psize, hdcSrc, pptSrc;
            public int crKey;
            public IntPtr pblend;
            public int dwFlags;
            public IntPtr prcDirty;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct BITMAPINFOHEADER
        {
            public int biSize, biWidth, biHeight;
            public short biPlanes, biBitCount;
            public int biCompression, biSizeImage, biXPelsPerMeter, biYPelsPerMeter, biClrUsed, biClrImportant;
        }

        [DllImport("user32.dll", SetLastError = true)]
        private static extern bool UpdateLayeredWindowIndirect(IntPtr hwnd, ref UPDATELAYEREDWINDOWINFO info);

        [DllImport("gdi32.dll", SetLastError = true)]
        private static extern IntPtr CreateDIBSection(IntPtr hdc, ref BITMAPINFOHEADER header, uint usage, out IntPtr bits, IntPtr section, uint offset);

        [DllImport("user32.dll")]
        private static extern bool SetForegroundWindow(IntPtr hWnd);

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
        private const int SourceAlphaOver = 0x01FF0000;      // BLENDFUNCTION: AC_SRC_OVER, 0, 255, AC_SRC_ALPHA
        private const int ULW_ALPHA = 0x00000002;

        private enum ResizeMode { None, SE, E, S, W, N, NE, SW, NW }

        private sealed class DragItem
        {
            public string Key;
            public string Label;
            public Rectangle Rect;
            public double Scale;
            public bool IsWindowWidget;
        }

        private sealed class DrawerChip
        {
            public WindowCandidate Candidate;
            public Rectangle Rect;
        }

        private readonly List<MonitorArea> _areas;
        private readonly Rectangle _whole;       // all monitors together; Bounds can be less, Windows Forms cuts large windows off
        private readonly Point _origin;
        private readonly List<DragItem> _items = new List<DragItem>();
        private readonly Dictionary<string, string> _ownNames;      // the widgets the user added, by key
        private readonly Dictionary<string, double> _scales = new Dictionary<string, double>(StringComparer.OrdinalIgnoreCase);
        private readonly List<WindowCandidate> _candidates = new List<WindowCandidate>();
        private readonly List<DrawerChip> _chips = new List<DrawerChip>();
        private Rectangle _toolbarRect;
        private Rectangle _addWinBtnRect;
        private Rectangle _resetBtnRect;
        private Rectangle _finishBtnRect;
        private Rectangle _drawerRect;

        private bool _drawerOpen;
        private string _hoverKey;
        private bool _hoverResize;
        private ResizeMode _hoverResizeMode;
        private bool _hoverClose;
        private bool _hoverAddWin;
        private bool _hoverReset;
        private bool _hoverFinish;
        private int _hoverChipIdx = -1;

        private DragItem _dragging;
        private Point _dragOffset;
        private Size _dragStartSize;

        private DragItem _resizing;
        private ResizeMode _resizeMode;
        private Point _resizeStartMouse;
        private Rectangle _resizeStartRect;
        private double _resizeStartScale;

        private WindowCandidate _chipDragging;
        private Point _chipDragStart;
        private bool _chipDraggedOut;
        private Rectangle _chipPreviewRect;

        // The usual width of each widget in screen pixels, as its page reports it.
        public Dictionary<string, double> Units;

        private double UnitOf(DragItem it)
        {
            double unit;
            return !it.IsWindowWidget && Units != null && Units.TryGetValue(it.Key, out unit) && unit > 20 ? unit : 0;
        }

        private const int EdgePad = 24;
        private const int SnapDist = 12;

        private int _lastEmitTick;
        private int? _snapX;
        private int? _snapY;

        public event Action<string, string, double, double> PositionChanged;
        public event Action<string, double> ScaleChanged;
        public event Action<string, string, double, double, double> TransformChanged;
        // An edge was pulled: width and height in units (see Units), 0 for the widget's own shape. TransformChanged follows.
        public event Action<string, double, double> ShapeChanged;
        public event Action DragFinished;
        public event Action ResetRequested;
        public event Action<IntPtr, Rectangle> WindowPinRequested;
        public event Action<string, Rectangle> WindowRectChanged;
        public event Action<string> WindowRemoveRequested;
        public event Action RefreshCandidatesRequested;

        public LayoutOverlayForm(List<MonitorArea> areas, Dictionary<string, Rectangle> bounds, Dictionary<string, double> scales, Dictionary<string, string> ownNames = null)
        {
            _areas = areas;
            _ownNames = ownNames ?? new Dictionary<string, string>();
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.Manual;
            WindowState = FormWindowState.Normal;
            ShowInTaskbar = false;
            TopMost = true;
            KeyPreview = true;

            Bounds = _whole = MonitorLayout.Union(_areas);
            _origin = _whole.Location;
            Rectangle scr = MonitorLayout.Find(_areas, null).Bounds;

            int tbW = 640;
            int tbH = 48;
            int tbX = scr.X + (scr.Width - tbW) / 2;
            int tbY = scr.Y + 22;
            _toolbarRect = new Rectangle(tbX, tbY, tbW, tbH);
            _addWinBtnRect = new Rectangle(tbX + tbW - 314, tbY + 9, 108, 30);
            _resetBtnRect = new Rectangle(tbX + tbW - 198, tbY + 9, 96, 30);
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

        public void SetCandidateWindows(List<WindowCandidate> candidates)
        {
            for (int i = 0; i < _candidates.Count; i++)
            {
                if (_candidates[i] != null && _candidates[i].IconBitmap != null)
                {
                    try { _candidates[i].IconBitmap.Dispose(); } catch { }
                    _candidates[i].IconBitmap = null;
                }
            }
            _candidates.Clear();
            if (candidates != null) _candidates.AddRange(candidates);
            RebuildDrawerLayout();
            if (IsHandleCreated && Visible && _drawerOpen) RedrawLayered();
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                for (int i = 0; i < _candidates.Count; i++)
                {
                    if (_candidates[i] != null && _candidates[i].IconBitmap != null)
                    {
                        try { _candidates[i].IconBitmap.Dispose(); } catch { }
                        _candidates[i].IconBitmap = null;
                    }
                }
                _candidates.Clear();
            }
            FreeCanvas();
            base.Dispose(disposing);
        }

        public void SetDrawerOpen(bool open)
        {
            _drawerOpen = open;
            RebuildDrawerLayout();
            if (IsHandleCreated && Visible) RedrawLayered();
        }

        public void AddWindowItem(string id, string label, Rectangle rect)
        {
            if (string.IsNullOrEmpty(id)) return;
            for (int i = 0; i < _items.Count; i++)
            {
                if (string.Equals(_items[i].Key, id, StringComparison.OrdinalIgnoreCase))
                {
                    _items[i].Label = label;
                    _items[i].Rect = rect;
                    if (IsHandleCreated && Visible) RedrawLayered();
                    return;
                }
            }
            DragItem it = new DragItem();
            it.Key = id;
            it.Label = string.IsNullOrEmpty(label) ? "Window" : label;
            it.Rect = rect;
            it.Scale = 1.0;
            it.IsWindowWidget = true;
            _items.Add(it);
            if (IsHandleCreated && Visible) RedrawLayered();
        }

        public void RemoveWindowItem(string id)
        {
            for (int i = _items.Count - 1; i >= 0; i--)
            {
                if (_items[i].IsWindowWidget && string.Equals(_items[i].Key, id, StringComparison.OrdinalIgnoreCase))
                {
                    _items.RemoveAt(i);
                }
            }
            if (IsHandleCreated && Visible) RedrawLayered();
        }

        public void UpdateWindowRect(string id, Rectangle actualRect)
        {
            if (_resizing != null || _dragging != null) return;
            for (int i = 0; i < _items.Count; i++)
            {
                if (_items[i].IsWindowWidget && string.Equals(_items[i].Key, id, StringComparison.OrdinalIgnoreCase))
                {
                    _items[i].Rect = actualRect;
                    break;
                }
            }
            if (IsHandleCreated && Visible) RedrawLayered();
        }

        private void RebuildDrawerLayout()
        {
            _chips.Clear();
            int cols = 2;
            int chipW = 282;
            int chipH = 38;
            int gap = 8;
            int pad = 14;
            int shown = Math.Min(10, _candidates.Count);
            int rows = shown > 0 ? (int)Math.Ceiling(shown / (double)cols) : 1;
            int dw = _toolbarRect.Width;
            int dh = pad * 2 + rows * chipH + Math.Max(0, rows - 1) * gap + 26;
            _drawerRect = new Rectangle(_toolbarRect.X, _toolbarRect.Bottom + 8, dw, dh);

            for (int i = 0; i < shown; i++)
            {
                int col = i % cols;
                int row = i / cols;
                int cx = _drawerRect.X + pad + col * (chipW + gap);
                int cy = _drawerRect.Y + pad + row * (chipH + gap);
                DrawerChip chip = new DrawerChip();
                chip.Candidate = _candidates[i];
                chip.Rect = new Rectangle(cx, cy, chipW, chipH);
                _chips.Add(chip);
            }
        }

        private void LoadItems(Dictionary<string, Rectangle> bounds)
        {
            List<DragItem> preservedWindows = new List<DragItem>();
            for (int i = 0; i < _items.Count; i++)
            {
                if (_items[i].IsWindowWidget) preservedWindows.Add(_items[i]);
            }
            _items.Clear();
            if (bounds != null)
            {
                AddIfPresent(bounds, "clock", Lang.T("Clock"));
                AddIfPresent(bounds, "pc", Lang.T("PC Statistics"));
                AddIfPresent(bounds, "weather", Lang.T("Weather"));
                AddIfPresent(bounds, "gpu", Lang.T("Graphics card"));
                AddIfPresent(bounds, "agents", Lang.T("AI Agents"));
                AddIfPresent(bounds, "music", Lang.T("Galaxy Music"));
                AddIfPresent(bounds, "profiles", Lang.T("Profile switcher"));
                foreach (KeyValuePair<string, string> own in _ownNames) AddIfPresent(bounds, own.Key, own.Value);
            }
            _items.AddRange(preservedWindows);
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

        private MouseEventArgs ToScreen(MouseEventArgs e)
        {
            return new MouseEventArgs(e.Button, e.Clicks, e.X + _origin.X, e.Y + _origin.Y, e.Delta);
        }

        // Built-in widgets are drawn by the wallpaper, so they can only live on monitors that show one.
        private Rectangle AreaAt(DragItem it, Point pt)
        {
            return MonitorLayout.At(_areas, pt, !it.IsWindowWidget).Bounds;
        }

        private Rectangle AreaOf(Rectangle rect)
        {
            return MonitorLayout.Of(_areas, rect, false).Bounds;
        }

        private Rectangle GetResizeHandleHitRect(Rectangle box)
        {
            Rectangle area = AreaOf(box);
            int rx = Math.Min(area.Right - 24, box.Right - 14);
            int ry = Math.Min(area.Bottom - 24, box.Bottom - 14);
            return new Rectangle(rx, ry, 26, 26);
        }

        private ResizeMode HitTestResizeMode(DragItem it, Point pt)
        {
            Rectangle box = Rectangle.Inflate(it.Rect, 4, 4);
            if (GetResizeHandleHitRect(box).Contains(pt)) return ResizeMode.SE;
            if (!it.IsWindowWidget)
            {
                // Narrower than on a window: most of a small widget is there to be moved.
                Rectangle zone = Rectangle.Inflate(box, 6, 6);
                if (UnitOf(it) <= 0 || !zone.Contains(pt)) return ResizeMode.None;
                if (pt.X >= box.Right - 6) return ResizeMode.E;
                if (pt.Y >= box.Bottom - 6) return ResizeMode.S;
                if (pt.X <= box.Left + 6) return ResizeMode.W;
                return pt.Y <= box.Top + 6 ? ResizeMode.N : ResizeMode.None;
            }

            if (new Rectangle(box.Left - 8, box.Top - 8, 20, 20).Contains(pt)) return ResizeMode.NW;
            if (new Rectangle(box.Right - 12, box.Top - 8, 20, 20).Contains(pt)) return ResizeMode.NE;
            if (new Rectangle(box.Left - 8, box.Bottom - 12, 20, 20).Contains(pt)) return ResizeMode.SW;

            if (!Rectangle.Inflate(box, 8, 8).Contains(pt)) return ResizeMode.None;
            bool nearL = Math.Abs(pt.X - box.Left) <= 10;
            bool nearR = Math.Abs(pt.X - box.Right) <= 10;
            bool nearT = Math.Abs(pt.Y - box.Top) <= 10;
            bool nearB = Math.Abs(pt.Y - box.Bottom) <= 10;
            if (nearR) return ResizeMode.E;
            if (nearB) return ResizeMode.S;
            if (nearL) return ResizeMode.W;
            if (nearT) return ResizeMode.N;
            return ResizeMode.None;
        }

        private List<DragItem> SmallestFirst()
        {
            List<DragItem> sorted = new List<DragItem>(_items);
            sorted.Sort(delegate(DragItem a, DragItem b) { return ((long)a.Rect.Width * a.Rect.Height).CompareTo((long)b.Rect.Width * b.Rect.Height); });
            return sorted;
        }

        private Rectangle GetCloseBtnRect(Rectangle box)
        {
            int y = box.Y - 26;
            if (y < AreaOf(box).Top + 6) y = box.Y + 4;
            return new Rectangle(box.Right - 22, y, 22, 22);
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
            e = ToScreen(e);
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
            if (_addWinBtnRect.Contains(e.Location))
            {
                _drawerOpen = !_drawerOpen;
                if (_drawerOpen && RefreshCandidatesRequested != null) RefreshCandidatesRequested();
                RebuildDrawerLayout();
                RedrawLayered();
                return;
            }

            if (_drawerOpen && _drawerRect.Contains(e.Location))
            {
                for (int i = 0; i < _chips.Count; i++)
                {
                    if (_chips[i].Rect.Contains(e.Location))
                    {
                        _chipDragging = _chips[i].Candidate;
                        _chipDragStart = e.Location;
                        _chipDraggedOut = false;
                        Capture = true;
                        RedrawLayered();
                        return;
                    }
                }
                return;
            }

            if (_drawerOpen)
            {
                _drawerOpen = false;
                RedrawLayered();
            }

            // 1. Check close (X) buttons on custom window widgets first
            for (int i = _items.Count - 1; i >= 0; i--)
            {
                DragItem it = _items[i];
                if (!it.IsWindowWidget) continue;
                Rectangle box = Rectangle.Inflate(it.Rect, 4, 4);
                if (GetCloseBtnRect(box).Contains(e.Location))
                {
                    if (WindowRemoveRequested != null) WindowRemoveRequested(it.Key);
                    return;
                }
            }

            // 2. Resize handles and edges, else the widget itself. The smallest one wins, or it could not be reached behind a larger one.
            foreach (DragItem it in SmallestFirst())
            {
                ResizeMode rm = HitTestResizeMode(it, e.Location);
                if (rm != ResizeMode.None)
                {
                    if (e.Clicks == 2 && UnitOf(it) > 0)
                    {
                        if (ShapeChanged != null) ShapeChanged(it.Key, 0, 0);
                        EmitTransform(it);
                        if (DragFinished != null) DragFinished();
                        return;
                    }
                    _resizing = it;
                    _resizeMode = rm;
                    _resizeStartMouse = e.Location;
                    _resizeStartRect = it.Rect;
                    _resizeStartScale = it.Scale > 0.1 ? it.Scale : 1.0;
                    Capture = true;
                    RedrawLayered();
                    return;
                }

                Rectangle hit = Rectangle.Inflate(it.Rect, 6, 6);
                if (hit.Contains(e.Location))
                {
                    _dragging = it;
                    _dragOffset = new Point(e.X - it.Rect.X, e.Y - it.Rect.Y);
                    _dragStartSize = it.Rect.Size;
                    Capture = true;
                    RedrawLayered();
                    return;
                }
            }
        }

        protected override void OnMouseMove(MouseEventArgs e)
        {
            base.OnMouseMove(e);
            e = ToScreen(e);
            if (_chipDragging != null)
            {
                Rectangle area = MonitorLayout.At(_areas, e.Location, false).Bounds;
                int minX = area.Left + EdgePad, maxX = area.Right - EdgePad;
                int minY = area.Top + EdgePad, maxY = area.Bottom - EdgePad;
                int distMoved = Math.Abs(e.X - _chipDragStart.X) + Math.Abs(e.Y - _chipDragStart.Y);
                if (distMoved > 8)
                {
                    _chipDraggedOut = true;
                    int pw = Math.Min(560, Math.Max(300, area.Width / 3));
                    int ph = Math.Min(380, Math.Max(220, area.Height / 3));
                    int px = ClampCoord(e.X - pw / 2, minX, maxX - pw);
                    int py = ClampCoord(e.Y - 24, minY, maxY - ph);

                    _snapX = null;
                    _snapY = null;
                    if (Math.Abs(px - minX) <= SnapDist) { px = minX; _snapX = minX; }
                    else if (Math.Abs((px + pw) - maxX) <= SnapDist) { px = maxX - pw; _snapX = maxX; }
                    if (Math.Abs(py - minY) <= SnapDist) { py = minY; _snapY = minY; }
                    else if (Math.Abs((py + ph) - maxY) <= SnapDist) { py = maxY - ph; _snapY = maxY; }
                    for (int i = 0; i < _items.Count; i++)
                    {
                        DragItem other = _items[i];
                        if (Math.Abs(px - other.Rect.X) <= SnapDist) { px = other.Rect.X; _snapX = other.Rect.X; }
                        else if (Math.Abs(px - other.Rect.Right) <= SnapDist) { px = other.Rect.Right; _snapX = other.Rect.Right; }
                        if (Math.Abs(py - other.Rect.Y) <= SnapDist) { py = other.Rect.Y; _snapY = other.Rect.Y; }
                        else if (Math.Abs(py - other.Rect.Bottom) <= SnapDist) { py = other.Rect.Bottom; _snapY = other.Rect.Bottom; }
                    }

                    _chipPreviewRect = new Rectangle(px, py, pw, ph);
                    RedrawLayered();
                }
                return;
            }

            if (_resizing != null)
            {
                Rectangle area = AreaOf(_resizeStartRect);
                int minX = area.Left + EdgePad, maxX = area.Right - EdgePad;
                int minY = area.Top + EdgePad, maxY = area.Bottom - EdgePad;
                int dx = e.X - _resizeStartMouse.X;
                int dy = e.Y - _resizeStartMouse.Y;

                if (_resizing.IsWindowWidget || _resizeMode != ResizeMode.SE)
                {
                    double unit = UnitOf(_resizing);
                    int minW = _resizing.IsWindowWidget ? 200 : (int)Math.Max(60, unit * .45);
                    int minH = _resizing.IsWindowWidget ? 140 : (int)Math.Max(28, unit * .1);
                    int left = _resizeStartRect.Left;
                    int top = _resizeStartRect.Top;
                    int right = _resizeStartRect.Right;
                    int bottom = _resizeStartRect.Bottom;

                    bool moveL = _resizeMode == ResizeMode.W || _resizeMode == ResizeMode.NW || _resizeMode == ResizeMode.SW;
                    bool moveR = _resizeMode == ResizeMode.E || _resizeMode == ResizeMode.NE || _resizeMode == ResizeMode.SE;
                    bool moveT = _resizeMode == ResizeMode.N || _resizeMode == ResizeMode.NW || _resizeMode == ResizeMode.NE;
                    bool moveB = _resizeMode == ResizeMode.S || _resizeMode == ResizeMode.SW || _resizeMode == ResizeMode.SE;

                    if (moveL) left = Math.Max(minX, Math.Min(right - minW, left + dx));
                    if (moveR) right = Math.Min(maxX, Math.Max(left + minW, right + dx));
                    if (moveT) top = Math.Max(minY, Math.Min(bottom - minH, top + dy));
                    if (moveB) bottom = Math.Min(maxY, Math.Max(top + minH, bottom + dy));

                    List<int> winXTargets = new List<int> { minX, maxX, (minX + maxX) / 2 };
                    List<int> winYTargets = new List<int> { minY, maxY, (minY + maxY) / 2 };
                    for (int i = 0; i < _items.Count; i++)
                    {
                        DragItem other = _items[i];
                        if (other == _resizing) continue;
                        winXTargets.Add(other.Rect.X);
                        winXTargets.Add(other.Rect.Right);
                        winYTargets.Add(other.Rect.Y);
                        winYTargets.Add(other.Rect.Bottom);
                    }

                    _snapX = null;
                    _snapY = null;
                    for (int i = 0; i < winXTargets.Count; i++)
                    {
                        int tx = winXTargets[i];
                        if (moveR && Math.Abs(right - tx) <= SnapDist && (tx - left) >= minW)
                        {
                            right = tx;
                            _snapX = tx;
                            break;
                        }
                        if (moveL && Math.Abs(left - tx) <= SnapDist && (right - tx) >= minW)
                        {
                            left = tx;
                            _snapX = tx;
                            break;
                        }
                    }
                    for (int i = 0; i < winYTargets.Count; i++)
                    {
                        int ty = winYTargets[i];
                        if (moveB && Math.Abs(bottom - ty) <= SnapDist && (ty - top) >= minH)
                        {
                            bottom = ty;
                            _snapY = ty;
                            break;
                        }
                        if (moveT && Math.Abs(top - ty) <= SnapDist && (bottom - ty) >= minH)
                        {
                            top = ty;
                            _snapY = ty;
                            break;
                        }
                    }

                    _resizing.Rect = Rectangle.FromLTRB(left, top, right, bottom);
                    RedrawLayered();
                    int nowWin = Environment.TickCount;
                    if (unchecked(nowWin - _lastEmitTick) >= 24)
                    {
                        _lastEmitTick = nowWin;
                        if (!_resizing.IsWindowWidget) EmitShape(_resizing);
                        else if (WindowRectChanged != null) WindowRectChanged(_resizing.Key, _resizing.Rect);
                    }
                    return;
                }

                double baseW = Math.Max(40.0, _resizeStartRect.Width);
                double baseH = Math.Max(40.0, _resizeStartRect.Height);

                // Diagonal vector projection for smooth symmetric grow/shrink
                double dot = (baseW + dx) * baseW + (baseH + dy) * baseH;
                double denom = baseW * baseW + baseH * baseH;
                double factor = denom > 1.0 ? (dot / denom) : 1.0;

                double newScale = ClampScale(_resizeStartScale * factor);
                double ratio = newScale / _resizeStartScale;
                double candW = Math.Max(36.0, baseW * ratio);
                double candH = Math.Max(28.0, baseH * ratio);

                int candX = ClampCoord(_resizeStartRect.X, minX, maxX - (int)Math.Round(candW));
                int candY = ClampCoord(_resizeStartRect.Y, minY, maxY - (int)Math.Round(candH));

                // Collect magnetic snapline targets (screen edges, centers, sibling widget edges)
                List<int> xTargets = new List<int>();
                xTargets.Add(minX);
                xTargets.Add(maxX);
                xTargets.Add((minX + maxX) / 2);
                List<int> yTargets = new List<int>();
                yTargets.Add(minY);
                yTargets.Add(maxY);
                yTargets.Add((minY + maxY) / 2);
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
                        double targetW = rightClamped ? (maxX - tx) : (tx - candX);
                        if (targetW >= 36.0)
                        {
                            double sc = ClampScale(_resizeStartScale * (targetW / baseW));
                            double actualW = baseW * (sc / _resizeStartScale);
                            int actualX = rightClamped
                                ? ClampCoord(_resizeStartRect.X, minX, maxX - (int)Math.Round(actualW))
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
                        double targetH = bottomClamped ? (maxY - ty) : (ty - candY);
                        if (targetH >= 28.0)
                        {
                            double sc = ClampScale(_resizeStartScale * (targetH / baseH));
                            double actualH = baseH * (sc / _resizeStartScale);
                            int actualY = bottomClamped
                                ? ClampCoord(_resizeStartRect.Y, minY, maxY - (int)Math.Round(actualH))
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
                int newW = Math.Max(36, Math.Min(Math.Max(36, maxX - minX), (int)Math.Round(baseW * finalRatio)));
                int newH = Math.Max(28, Math.Min(Math.Max(28, maxY - minY), (int)Math.Round(baseH * finalRatio)));
                int newX = ClampCoord(_resizeStartRect.X, minX, maxX - newW);
                int newY = ClampCoord(_resizeStartRect.Y, minY, maxY - newH);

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
                Rectangle area = AreaAt(_dragging, e.Location);
                int minX = area.Left + EdgePad, maxX = area.Right - EdgePad;
                int minY = area.Top + EdgePad, maxY = area.Bottom - EdgePad;
                if (_dragging.IsWindowWidget)
                {
                    _dragging.Rect.Width = Math.Min(_dragStartSize.Width, maxX - minX);
                    _dragging.Rect.Height = Math.Min(_dragStartSize.Height, maxY - minY);
                }
                int nx = e.X - _dragOffset.X;
                int ny = e.Y - _dragOffset.Y;

                nx = ClampCoord(nx, minX, maxX - _dragging.Rect.Width);
                ny = ClampCoord(ny, minY, maxY - _dragging.Rect.Height);

                _snapX = null;
                _snapY = null;

                int centerTargetX = (minX + maxX - _dragging.Rect.Width) / 2;
                int centerTargetY = (minY + maxY - _dragging.Rect.Height) / 2;
                if (Math.Abs(nx - minX) <= SnapDist) { nx = minX; _snapX = minX; }
                else if (Math.Abs((nx + _dragging.Rect.Width) - maxX) <= SnapDist) { nx = maxX - _dragging.Rect.Width; _snapX = maxX; }
                else if (Math.Abs(nx - centerTargetX) <= SnapDist) { nx = centerTargetX; _snapX = (minX + maxX) / 2; }

                if (Math.Abs(ny - minY) <= SnapDist) { ny = minY; _snapY = minY; }
                else if (Math.Abs((ny + _dragging.Rect.Height) - maxY) <= SnapDist) { ny = maxY - _dragging.Rect.Height; _snapY = maxY; }
                else if (Math.Abs(ny - centerTargetY) <= SnapDist) { ny = centerTargetY; _snapY = (minY + maxY) / 2; }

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
            ResizeMode prevRm = _hoverResizeMode;
            bool prevClose = _hoverClose;
            bool prevAddWin = _hoverAddWin;
            bool prevReset = _hoverReset;
            bool prevFinish = _hoverFinish;
            int prevChip = _hoverChipIdx;

            _hoverAddWin = _addWinBtnRect.Contains(e.Location);
            _hoverReset = _resetBtnRect.Contains(e.Location);
            _hoverFinish = _finishBtnRect.Contains(e.Location);
            _hoverKey = null;
            _hoverResize = false;
            _hoverResizeMode = ResizeMode.None;
            _hoverClose = false;
            _hoverChipIdx = -1;

            if (_drawerOpen && _drawerRect.Contains(e.Location))
            {
                for (int i = 0; i < _chips.Count; i++)
                {
                    if (_chips[i].Rect.Contains(e.Location))
                    {
                        _hoverChipIdx = i;
                        break;
                    }
                }
            }
            else if (!_hoverAddWin && !_hoverReset && !_hoverFinish)
            {
                foreach (DragItem it in SmallestFirst())
                {
                    Rectangle box = Rectangle.Inflate(it.Rect, 4, 4);
                    if (it.IsWindowWidget && GetCloseBtnRect(box).Contains(e.Location))
                    {
                        _hoverKey = it.Key;
                        _hoverClose = true;
                        break;
                    }
                    ResizeMode rm = HitTestResizeMode(it, e.Location);
                    if (rm != ResizeMode.None)
                    {
                        _hoverKey = it.Key;
                        _hoverResize = true;
                        _hoverResizeMode = rm;
                        break;
                    }
                    if (Rectangle.Inflate(it.Rect, 6, 6).Contains(e.Location))
                    {
                        _hoverKey = it.Key;
                        break;
                    }
                }
            }

            Cursor = (_hoverClose || _hoverAddWin || _hoverReset || _hoverFinish || _hoverChipIdx >= 0) ? Cursors.Hand
                : (_hoverResize ? ((_hoverResizeMode == ResizeMode.NE || _hoverResizeMode == ResizeMode.SW) ? Cursors.SizeNESW
                    : ((_hoverResizeMode == ResizeMode.E || _hoverResizeMode == ResizeMode.W) ? Cursors.SizeWE
                    : ((_hoverResizeMode == ResizeMode.N || _hoverResizeMode == ResizeMode.S) ? Cursors.SizeNS : Cursors.SizeNWSE)))
                : (_hoverKey != null ? Cursors.SizeAll : Cursors.Default));

            if (prevHover != _hoverKey || prevResize != _hoverResize || prevRm != _hoverResizeMode || prevClose != _hoverClose ||
                prevAddWin != _hoverAddWin || prevReset != _hoverReset || prevFinish != _hoverFinish || prevChip != _hoverChipIdx)
            {
                RedrawLayered();
            }
        }

        protected override void OnMouseUp(MouseEventArgs e)
        {
            base.OnMouseUp(e);
            if (_chipDragging != null)
            {
                WindowCandidate cand = _chipDragging;
                bool dragged = _chipDraggedOut;
                Rectangle dropRect = _chipPreviewRect;
                _chipDragging = null;
                _chipDraggedOut = false;
                _snapX = null;
                _snapY = null;
                Capture = false;

                if (!dragged)
                {
                    Rectangle area = MonitorLayout.Find(_areas, null).Bounds;
                    int minX = area.Left + EdgePad, maxX = area.Right - EdgePad;
                    int minY = area.Top + EdgePad, maxY = area.Bottom - EdgePad;
                    int pw = Math.Min(560, Math.Max(300, area.Width / 3));
                    int ph = Math.Min(380, Math.Max(220, area.Height / 3));
                    int offset = (_items.Count % 5) * 28;
                    dropRect = new Rectangle(
                        ClampCoord(area.X + 60 + offset, minX, maxX - pw),
                        ClampCoord(area.Y + 96 + offset, minY, maxY - ph),
                        pw, ph);
                }

                _drawerOpen = false;
                if (WindowPinRequested != null) WindowPinRequested(cand.Hwnd, dropRect);
                RedrawLayered();
                return;
            }
            if (_resizing != null)
            {
                DragItem finished = _resizing;
                bool pulled = !finished.IsWindowWidget && _resizeMode != ResizeMode.SE && finished.Rect != _resizeStartRect;
                _resizing = null;
                _resizeMode = ResizeMode.None;
                _snapX = null;
                _snapY = null;
                Capture = false;
                if (pulled) EmitShape(finished); else EmitTransform(finished);
                RedrawLayered();
                if (DragFinished != null) DragFinished();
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
                if (DragFinished != null) DragFinished();
            }
        }

        protected override void OnMouseWheel(MouseEventArgs e)
        {
            base.OnMouseWheel(e);
            e = ToScreen(e);
            if (_dragging != null || _resizing != null) return;
            for (int i = _items.Count - 1; i >= 0; i--)
            {
                DragItem it = _items[i];
                Rectangle area = AreaOf(it.Rect);
                int minX = area.Left + EdgePad, maxX = area.Right - EdgePad;
                int minY = area.Top + EdgePad, maxY = area.Bottom - EdgePad;
                if (Rectangle.Inflate(it.Rect, 6, 6).Contains(e.Location))
                {
                    if (it.IsWindowWidget)
                    {
                        double factor = e.Delta > 0 ? 1.06 : 0.94;
                        int newW = Math.Max(200, Math.Min(Math.Max(200, maxX - minX), (int)Math.Round(it.Rect.Width * factor)));
                        int newH = Math.Max(140, Math.Min(Math.Max(140, maxY - minY), (int)Math.Round(it.Rect.Height * factor)));
                        int newX = ClampCoord(it.Rect.X, minX, maxX - newW);
                        int newY = ClampCoord(it.Rect.Y, minY, maxY - newH);
                        it.Rect = new Rectangle(newX, newY, newW, newH);
                        EmitTransform(it);
                        RedrawLayered();
                        return;
                    }
                    double oldSc = it.Scale > 0.1 ? it.Scale : 1.0;
                    double nextSc = ClampScale(oldSc + (e.Delta > 0 ? 0.05 : -0.05));
                    double ratio = nextSc / oldSc;
                    int nw = Math.Max(36, Math.Min(Math.Max(36, maxX - minX), (int)Math.Round(it.Rect.Width * ratio)));
                    int nh = Math.Max(28, Math.Min(Math.Max(28, maxY - minY), (int)Math.Round(it.Rect.Height * ratio)));
                    int nx = ClampCoord(it.Rect.X, minX, maxX - nw);
                    int ny = ClampCoord(it.Rect.Y, minY, maxY - nh);
                    it.Scale = nextSc;
                    _scales[it.Key] = nextSc;
                    it.Rect = new Rectangle(nx, ny, nw, nh);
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
            if (it == null) return;
            if (it.IsWindowWidget)
            {
                if (WindowRectChanged != null) WindowRectChanged(it.Key, it.Rect);
                return;
            }
            if (PositionChanged == null) return;
            MonitorArea area = MonitorLayout.Of(_areas, it.Rect, true);
            double nx = Math.Max(0.0, Math.Min(1.0, (double)(it.Rect.X - area.Bounds.X) / area.Bounds.Width));
            double ny = Math.Max(0.0, Math.Min(1.0, (double)(it.Rect.Y - area.Bounds.Y) / area.Bounds.Height));
            PositionChanged(it.Key, area.Device, Math.Round(nx, 4), Math.Round(ny, 4));
        }

        private void EmitShape(DragItem it)
        {
            double unit = UnitOf(it);
            if (unit > 0 && ShapeChanged != null) ShapeChanged(it.Key, Math.Round(it.Rect.Width / unit, 3), Math.Round(it.Rect.Height / unit, 3));
            EmitTransform(it);
        }

        private void EmitTransform(DragItem it)
        {
            if (it == null) return;
            if (it.IsWindowWidget)
            {
                if (WindowRectChanged != null) WindowRectChanged(it.Key, it.Rect);
                return;
            }
            MonitorArea area = MonitorLayout.Of(_areas, it.Rect, true);
            double nx = Math.Max(0.0, Math.Min(1.0, (double)(it.Rect.X - area.Bounds.X) / area.Bounds.Width));
            double ny = Math.Max(0.0, Math.Min(1.0, (double)(it.Rect.Y - area.Bounds.Y) / area.Bounds.Height));
            double sc = Math.Round(it.Scale, 3);
            if (TransformChanged != null)
            {
                TransformChanged(it.Key, area.Device, Math.Round(nx, 4), Math.Round(ny, 4), sc);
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

        internal Bitmap RenderPreviewBitmap()
        {
            Bitmap bmp = new Bitmap(_whole.Width, _whole.Height, PixelFormat.Format32bppPArgb);
            RenderToBitmap(bmp, _whole);
            return bmp;
        }

        // One picture for as long as the form is open: with several large monitors a new one per mouse move is far too slow.
        private IntPtr _memDc, _dib, _oldDib, _numbers;
        private UPDATELAYEREDWINDOWINFO _update;
        private Bitmap _canvas;
        private Rectangle _drawnAt;

        private bool EnsureCanvas()
        {
            if (_canvas != null) return true;
            BITMAPINFOHEADER header = new BITMAPINFOHEADER { biSize = 40, biWidth = _whole.Width, biHeight = -_whole.Height, biPlanes = 1, biBitCount = 32 };
            IntPtr bits;
            _dib = CreateDIBSection(IntPtr.Zero, ref header, 0, out bits, IntPtr.Zero, 0);
            if (_dib == IntPtr.Zero) return false;
            _memDc = CreateCompatibleDC(IntPtr.Zero);
            _oldDib = SelectObject(_memDc, _dib);
            _canvas = new Bitmap(_whole.Width, _whole.Height, _whole.Width * 4, PixelFormat.Format32bppPArgb, bits);

            // Windows wants pointers: place and size of the window, where the picture starts, how it is blended, what changed.
            _numbers = Marshal.AllocHGlobal(44);
            Marshal.Copy(new[] { _whole.X, _whole.Y, _whole.Width, _whole.Height, 0, 0, SourceAlphaOver }, 0, _numbers, 7);
            _update = new UPDATELAYEREDWINDOWINFO
            {
                cbSize = Marshal.SizeOf(typeof(UPDATELAYEREDWINDOWINFO)), hdcSrc = _memDc, dwFlags = ULW_ALPHA,
                pptDst = _numbers, psize = _numbers + 8, pptSrc = _numbers + 16, pblend = _numbers + 24, prcDirty = _numbers + 28
            };
            return true;
        }

        private void FreeCanvas()
        {
            if (_canvas != null) _canvas.Dispose();
            _canvas = null;
            if (_memDc != IntPtr.Zero) { SelectObject(_memDc, _oldDib); DeleteDC(_memDc); }
            if (_dib != IntPtr.Zero) DeleteObject(_dib);
            if (_numbers != IntPtr.Zero) Marshal.FreeHGlobal(_numbers);
            _memDc = _dib = _numbers = IntPtr.Zero;
        }

        // While a widget is moved, only the monitors it touches change.
        private Rectangle ChangedPart()
        {
            DragItem moving = _dragging ?? _resizing;
            Rectangle before = _drawnAt;
            _drawnAt = moving == null ? Rectangle.Empty : Rectangle.Inflate(moving.Rect, 300, 80);      // with its label
            if (moving == null || before.IsEmpty) return _whole;
            Rectangle part = Rectangle.Empty;
            foreach (MonitorArea a in _areas)
            {
                if (!a.Bounds.IntersectsWith(before) && !a.Bounds.IntersectsWith(_drawnAt)) continue;
                part = part.IsEmpty ? a.Bounds : Rectangle.Union(part, a.Bounds);
            }
            return part.IsEmpty ? _whole : part;
        }

        private void RedrawLayered()
        {
            if (!IsHandleCreated || !EnsureCanvas()) return;
            Rectangle part = ChangedPart();
            RenderToBitmap(_canvas, part);
            Marshal.Copy(new[] { part.Left - _origin.X, part.Top - _origin.Y, part.Right - _origin.X, part.Bottom - _origin.Y }, 0, _update.prcDirty, 4);
            UpdateLayeredWindowIndirect(Handle, ref _update);
        }

        private void RenderToBitmap(Bitmap bmp, Rectangle part)
        {
            using (Graphics g = Graphics.FromImage(bmp))
            {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;

                g.TranslateTransform(-_origin.X, -_origin.Y);
                g.SetClip(part);
                g.Clear(Color.FromArgb(20, 6, 10, 18));

                if (_snapX.HasValue)
                {
                    using (Pen sp = new Pen(Color.FromArgb(180, 56, 189, 248), 1.5f))
                    {
                        sp.DashStyle = DashStyle.Dash;
                        g.DrawLine(sp, _snapX.Value, _origin.Y, _snapX.Value, _origin.Y + bmp.Height);
                    }
                }
                if (_snapY.HasValue)
                {
                    using (Pen sp = new Pen(Color.FromArgb(180, 56, 189, 248), 1.5f))
                    {
                        sp.DashStyle = DashStyle.Dash;
                        g.DrawLine(sp, _origin.X, _snapY.Value, _origin.X + bmp.Width, _snapY.Value);
                    }
                }

                using (Font tagFont = new Font("Segoe UI", 9.5f, FontStyle.Bold))
                {
                    for (int i = 0; i < _items.Count; i++)
                    {
                        DragItem it = _items[i];
                        bool active = (_dragging == it) || (_resizing == it) || (_hoverKey == it.Key);
                        bool resizingThis = (_resizing == it) || (_hoverKey == it.Key && _hoverResize);
                        bool closingThis = it.IsWindowWidget && (_hoverKey == it.Key && _hoverClose);
                        Rectangle box = Rectangle.Inflate(it.Rect, 4, 4);

                        // Pinned windows have rounded corners (radius 16): draw the frame right on their edge.
                        using (GraphicsPath path = it.IsWindowWidget ? RoundedRect(new Rectangle(it.Rect.X - 1, it.Rect.Y - 1, it.Rect.Width + 1, it.Rect.Height + 1), 17) : RoundedRect(box, 14))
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

                        // The edges can be pulled as well.
                        if (active && UnitOf(it) > 0)
                        {
                            using (Pen bar = new Pen(Color.FromArgb(255, 125, 211, 252), 5f) { StartCap = LineCap.Round, EndCap = LineCap.Round })
                            {
                                int cx = box.X + box.Width / 2, cy = box.Y + box.Height / 2;
                                int lx = Math.Min(14, box.Width / 6), ly = Math.Min(14, box.Height / 6);
                                g.DrawLine(bar, box.Left, cy - ly, box.Left, cy + ly);
                                g.DrawLine(bar, box.Right, cy - ly, box.Right, cy + ly);
                                g.DrawLine(bar, cx - lx, box.Top, cx + lx, box.Top);
                                g.DrawLine(bar, cx - lx, box.Bottom, cx + lx, box.Bottom);
                            }
                        }

                        // Close (X) button for custom window widgets
                        if (it.IsWindowWidget)
                        {
                            Rectangle closeRect = GetCloseBtnRect(box);
                            using (GraphicsPath cp = RoundedRect(closeRect, 6))
                            using (SolidBrush cbg = new SolidBrush(closingThis ? Color.FromArgb(255, 239, 68, 68) : Color.FromArgb(235, 22, 28, 42)))
                            using (Pen cbd = new Pen(Color.FromArgb(closingThis ? 255 : 170, 248, 113, 113), 1.1f))
                            {
                                g.FillPath(cbg, cp);
                                g.DrawPath(cbd, cp);
                            }
                            using (Pen xp = new Pen(Color.FromArgb(255, 255, 255, 255), 1.8f))
                            {
                                xp.StartCap = LineCap.Round;
                                xp.EndCap = LineCap.Round;
                                g.DrawLine(xp, closeRect.X + 7, closeRect.Y + 7, closeRect.Right - 7, closeRect.Bottom - 7);
                                g.DrawLine(xp, closeRect.Right - 7, closeRect.Y + 7, closeRect.X + 7, closeRect.Bottom - 7);
                            }
                        }

                        bool pulling = _resizing == it && _resizeMode != ResizeMode.SE;
                        string tagText = it.IsWindowWidget || pulling
                            ? string.Format("{0} · {1}×{2}", it.Label, it.Rect.Width, it.Rect.Height)
                            : string.Format("{0} · {1}%", it.Label, Math.Round(it.Scale * 100));
                        SizeF ts = g.MeasureString(tagText, tagFont);
                        int pillW = (int)Math.Ceiling(ts.Width) + 16;
                        int pillH = 22;
                        int pillY = box.Y - pillH - 4;
                        if (pillY < AreaOf(box).Top + 8) pillY = box.Y + 6;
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

                    if (_chipDragging != null && _chipDraggedOut)
                    {
                        using (GraphicsPath dpp = RoundedRect(_chipPreviewRect, 14))
                        using (SolidBrush dpFill = new SolidBrush(Color.FromArgb(34, 56, 189, 248)))
                        using (Pen dpPen = new Pen(Color.FromArgb(240, 125, 211, 252), 2.2f))
                        {
                            dpPen.DashStyle = DashStyle.Dash;
                            g.FillPath(dpFill, dpp);
                            g.DrawPath(dpPen, dpp);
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

                using (Font msgFont = new Font("Segoe UI", 9.6f, FontStyle.Regular))
                using (SolidBrush msgBrush = new SolidBrush(Color.FromArgb(235, 232, 240, 250)))
                {
                    g.DrawString(Lang.T("Drag widgets · pull edges or corner"), msgFont, msgBrush, _toolbarRect.X + 18, _toolbarRect.Y + 14);
                }

                using (Font btnFont = new Font("Segoe UI", 9.3f, FontStyle.Bold))
                using (SolidBrush rtb = new SolidBrush(Color.FromArgb(245, 220, 230, 245)))
                {
                    StringFormat sf = new StringFormat();
                    sf.Alignment = StringAlignment.Center;
                    sf.LineAlignment = StringAlignment.Center;

                    using (GraphicsPath ap = RoundedRect(_addWinBtnRect, 8))
                    using (SolidBrush abg = new SolidBrush(_drawerOpen || _hoverAddWin ? Color.FromArgb(255, 34, 52, 78) : Color.FromArgb(255, 24, 34, 50)))
                    using (Pen abd = new Pen(Color.FromArgb(_drawerOpen ? 235 : 130, 56, 189, 248), 1.1f))
                    {
                        g.FillPath(abg, ap);
                        g.DrawPath(abd, ap);
                    }
                    using (SolidBrush atb = new SolidBrush(Color.FromArgb(255, 186, 230, 253)))
                    {
                        g.DrawString(Lang.T("+ Add Window"), btnFont, atb, _addWinBtnRect, sf);
                    }

                    using (GraphicsPath rp = RoundedRect(_resetBtnRect, 8))
                    using (SolidBrush rbg = new SolidBrush(_hoverReset ? Color.FromArgb(255, 42, 52, 72) : Color.FromArgb(255, 28, 35, 49)))
                    using (Pen rbd = new Pen(Color.FromArgb(110, 255, 255, 255), 1f))
                    {
                        g.FillPath(rbg, rp);
                        g.DrawPath(rbd, rp);
                    }
                    g.DrawString(Lang.T("Reset"), btnFont, rtb, _resetBtnRect, sf);

                    using (GraphicsPath fp = RoundedRect(_finishBtnRect, 8))
                    using (SolidBrush fbg = new SolidBrush(_hoverFinish ? Color.FromArgb(255, 102, 207, 252) : Color.FromArgb(255, 56, 189, 248)))
                    {
                        g.FillPath(fbg, fp);
                    }
                    using (SolidBrush ftb = new SolidBrush(Color.FromArgb(255, 6, 19, 31)))
                    {
                        g.DrawString(Lang.T("Finish"), btnFont, ftb, _finishBtnRect, sf);
                    }
                }

                if (_drawerOpen)
                {
                    using (GraphicsPath drPath = RoundedRect(_drawerRect, 14))
                    using (SolidBrush drBg = new SolidBrush(Color.FromArgb(244, 15, 20, 30)))
                    using (Pen drBorder = new Pen(Color.FromArgb(140, 56, 189, 248), 1.1f))
                    {
                        g.FillPath(drBg, drPath);
                        g.DrawPath(drBorder, drPath);
                    }

                    using (Font chipTitleFont = new Font("Segoe UI", 9.2f, FontStyle.Bold))
                    using (Font chipSubFont = new Font("Segoe UI", 8.2f, FontStyle.Regular))
                    using (SolidBrush titleBrush = new SolidBrush(Color.FromArgb(245, 232, 242, 255)))
                    using (SolidBrush subBrush = new SolidBrush(Color.FromArgb(210, 148, 163, 184)))
                    {
                        if (_chips.Count == 0)
                        {
                            StringFormat csf = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center };
                            g.DrawString(Lang.T("No eligible open windows found — open an app and reopen this menu"), chipSubFont, subBrush, _drawerRect, csf);
                        }
                        else
                        {
                            for (int i = 0; i < _chips.Count; i++)
                            {
                                DrawerChip chip = _chips[i];
                                bool hov = (_hoverChipIdx == i);
                                using (GraphicsPath cp = RoundedRect(chip.Rect, 9))
                                using (SolidBrush cbg = new SolidBrush(hov ? Color.FromArgb(255, 34, 46, 66) : Color.FromArgb(255, 24, 31, 46)))
                                using (Pen cbd = new Pen(Color.FromArgb(hov ? 220 : 85, 56, 189, 248), 1f))
                                {
                                    g.FillPath(cbg, cp);
                                    g.DrawPath(cbd, cp);
                                }
                                string lbl = string.IsNullOrEmpty(chip.Candidate.ProcessName) ? "App" : chip.Candidate.ProcessName;
                                string ttl = chip.Candidate.Title ?? "";
                                if (ttl.Length > 24) ttl = ttl.Substring(0, 23) + "…";
                                Rectangle iconRect = new Rectangle(chip.Rect.X + 9, chip.Rect.Y + 8, 22, 22);
                                if (chip.Candidate.IconBitmap != null)
                                {
                                    InterpolationMode prevInterp = g.InterpolationMode;
                                    g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                                    g.DrawImage(chip.Candidate.IconBitmap, iconRect);
                                    g.InterpolationMode = prevInterp;
                                }
                                else
                                {
                                    using (GraphicsPath ip = RoundedRect(iconRect, 5))
                                    using (SolidBrush ibg = new SolidBrush(Color.FromArgb(45, 56, 189, 248)))
                                    using (Pen ibd = new Pen(Color.FromArgb(140, 56, 189, 248), 1f))
                                    {
                                        g.FillPath(ibg, ip);
                                        g.DrawPath(ibd, ip);
                                    }
                                    StringFormat isf = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center };
                                    g.DrawString(lbl.Substring(0, 1).ToUpperInvariant(), chipTitleFont, titleBrush, iconRect, isf);
                                }
                                g.DrawString(lbl, chipTitleFont, titleBrush, chip.Rect.X + 38, chip.Rect.Y + 4);
                                g.DrawString(ttl, chipSubFont, subBrush, chip.Rect.X + 38, chip.Rect.Y + 20);
                            }
                            g.DrawString(Lang.T("Drag a window chip onto the desktop or click to pin framelessly"), chipSubFont, subBrush, _drawerRect.X + 16, _drawerRect.Bottom - 22);
                        }
                    }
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
