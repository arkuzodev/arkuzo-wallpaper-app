using System;
using System.Collections.Generic;
using System.Drawing;
using System.Reflection;
using System.Windows.Forms;

namespace Arkuzo
{
    // Simulated monitors: a smaller one left of and below the primary (negative X), a larger one on the right.
    internal static class MultiMonitorTest
    {
        private static int _failed;

        private static void Check(string name, object expected, object actual)
        {
            bool ok = Equals(expected, actual);
            if (!ok) _failed++;
            Console.WriteLine((ok ? "ok    " : "FAIL  ") + name + (ok ? "" : "  expected " + expected + ", got " + actual));
        }

        private static List<MonitorArea> Areas(bool leftHasWallpaper)
        {
            return new List<MonitorArea>
            {
                new MonitorArea { Device = "LEFT", Bounds = new Rectangle(-1280, 200, 1280, 1024), HasWallpaper = leftHasWallpaper },
                new MonitorArea { Device = "MAIN", Bounds = new Rectangle(0, 0, 1920, 1080), Primary = true },
                new MonitorArea { Device = "RIGHT", Bounds = new Rectangle(1920, -180, 2560, 1440) }
            };
        }

        private static void Mouse(LayoutOverlayForm f, string handler, int screenX, int screenY)
        {
            MouseEventArgs e = new MouseEventArgs(MouseButtons.Left, 1, screenX - f.Left, screenY - f.Top, 0);
            typeof(LayoutOverlayForm).GetMethod(handler, BindingFlags.Instance | BindingFlags.NonPublic).Invoke(f, new object[] { e });
        }

        private static void Drag(LayoutOverlayForm f, Point from, Point to)
        {
            Mouse(f, "OnMouseDown", from.X, from.Y);
            Mouse(f, "OnMouseMove", to.X, to.Y);
            Mouse(f, "OnMouseUp", to.X, to.Y);
        }

        [STAThread]
        private static int Main()
        {
            List<MonitorArea> areas = Areas(true);
            Check("missing monitor falls back to primary", "MAIN", MonitorLayout.Find(areas, "GONE").Device);
            Check("old config without monitor uses primary", "MAIN", MonitorLayout.Find(areas, null).Device);
            Check("point in a dead zone picks the nearest monitor", "LEFT", MonitorLayout.At(areas, new Point(-600, 50), false).Device);
            Check("edge pixel belongs to the right monitor", "RIGHT", MonitorLayout.At(areas, new Point(1920, 500), false).Device);

            foreach (Rectangle r in new[] { new Rectangle(-1200, 300, 500, 400), new Rectangle(100, 100, 600, 400), new Rectangle(3600, 700, 800, 500) })
            {
                PinnedWindowConfig cfg = new PinnedWindowConfig();
                WindowWidgetManager.ApplyScreenRectToConfig(areas, cfg, r);
                Check("pinned window survives save/load at " + r, r, WindowWidgetManager.ToScreenRect(areas, cfg));
            }
            PinnedWindowConfig lost = new PinnedWindowConfig { Monitor = "GONE", X = 0.5, Y = 0.5, W = 0.3, H = 0.3 };
            Check("window from an unplugged monitor is on primary", true, areas[1].Bounds.Contains(WindowWidgetManager.ToScreenRect(areas, lost)));

            Dictionary<string, Rectangle> start = new Dictionary<string, Rectangle>();
            start["clock"] = new Rectangle(1000, 300, 240, 100);
            string device = null;
            double px = 0, py = 0;
            using (LayoutOverlayForm f = new LayoutOverlayForm(areas, start, null))
            {
                f.PositionChanged += delegate(string key, string dev, double x, double y) { device = dev; px = x; py = y; };
                // Windows caps window size at the real desktop, so the simulated size is only reachable with real monitors.
                Size cap = SystemInformation.MaxWindowTrackSize;
                Check("monitor layout spans all monitors", new Rectangle(-1280, -180, 5760, 1440), MonitorLayout.Union(areas));
                Check("overlay starts at the top-left monitor", new Rectangle(-1280, -180, Math.Min(5760, cap.Width), Math.Min(1440, cap.Height)), f.Bounds);

                Drag(f, new Point(1010, 310), new Point(-990, 710));
                Check("clock dragged to left monitor", "LEFT", device);
                Check("  x fraction", Math.Round(280.0 / 1280, 4), px);
                Check("  y fraction", Math.Round(500.0 / 1024, 4), py);

                Drag(f, new Point(-990, 710), new Point(3010, 410));
                Check("and on to the right monitor", "RIGHT", device);
                Check("  x fraction", Math.Round(1080.0 / 2560, 4), px);
                Check("  y fraction", Math.Round(580.0 / 1440, 4), py);

                Drag(f, new Point(3010, 410), new Point(1925, 410));
                Check("widget never straddles two monitors", Math.Round(24.0 / 2560, 4), px);

                Rectangle win = Rectangle.Empty;
                f.WindowRectChanged += delegate(string id, Rectangle r) { win = r; };
                f.AddWindowItem("win-1", "App", new Rectangle(2100, 300, 1900, 1000));
                Drag(f, new Point(2500, 700), new Point(-700, 700));
                Check("large window shrinks to fit the small monitor", true, areas[0].Bounds.Contains(win));

                using (Bitmap bmp = f.RenderPreviewBitmap())
                {
                    if (Environment.GetCommandLineArgs().Length > 1) bmp.Save(Environment.GetCommandLineArgs()[1]);
                    System.Diagnostics.Stopwatch sw = System.Diagnostics.Stopwatch.StartNew();
                    for (int i = 0; i < 20; i++) using (Bitmap b = f.RenderPreviewBitmap()) { }
                    Console.WriteLine("info  render " + bmp.Width + "x" + bmp.Height + ": " + sw.ElapsedMilliseconds / 20 + " ms per frame");
                }
            }

            // The measured rectangle includes the full frame, including the plush header.
            var pastel = new Dictionary<string, Rectangle> { { "clock", new Rectangle(350, 240, 274, 174) } };
            using (LayoutOverlayForm f = new LayoutOverlayForm(areas, pastel, null))
            {
                double scale = 0;
                f.TransformChanged += delegate(string key, string dev, double x, double y, double value) { scale = value; };
                Drag(f, new Point(623, 413), new Point(760, 500));
                Check("decorated clock corner resize", 1.5, scale);
                Drag(f, new Point(760, 500), new Point(390, 265));
                Check("decorated clock minimum scale", 0.55, scale);
            }

            // Pulled at an edge, only that side moves. The page counts the shape in the widget's usual width, here 200 px.
            var pc = new Dictionary<string, Rectangle> { { "pc", new Rectangle(400, 300, 300, 200) }, { "gpu", new Rectangle(1200, 700, 200, 150) } };
            using (LayoutOverlayForm f = new LayoutOverlayForm(areas, pc, null))
            {
                double w = -1, h = -1, x = -1;
                f.Units = new Dictionary<string, double> { { "pc", 200 } };
                f.ShapeChanged += delegate(string key, double a, double b) { w = a; h = b; };
                f.TransformChanged += delegate(string key, string dev, double a, double b, double value) { x = a; };
                Drag(f, new Point(704, 400), new Point(904, 400));
                Check("right edge pulled: width", 2.5, w);
                Check("  the height stays", 1.0, h);
                Check("  and the place", Math.Round(400.0 / 1920, 4), x);
                Drag(f, new Point(500, 504), new Point(500, 604));
                Check("lower edge pulled: height", 1.5, h);
                Drag(f, new Point(396, 400), new Point(296, 400));
                Check("left edge pulled: wider and further left", 3.0 + Math.Round(300.0 / 1920, 4), w + x);
                Drag(f, new Point(904, 400), new Point(1208, 400));
                Check("an edge catches the edge of another widget", 4.5, w);
                Drag(f, new Point(1204, 400), new Point(0, 400));
                Check("a widget keeps a smallest width", .45, w);
                w = 9;
                Drag(f, new Point(1404, 750), new Point(1500, 750));
                Check("a widget without a reported unit has no edges to pull", 9.0, w);
                typeof(LayoutOverlayForm).GetMethod("OnMouseDown", BindingFlags.Instance | BindingFlags.NonPublic).Invoke(f,
                    new object[] { new MouseEventArgs(MouseButtons.Left, 2, 393 - f.Left, 400 - f.Top, 0) });
                Check("a double-click brings the usual shape back", 0.0, w + h);
            }

            using (LayoutOverlayForm f = new LayoutOverlayForm(Areas(false), start, null))
            {
                f.PositionChanged += delegate(string key, string dev, double x, double y) { device = dev; };
                Drag(f, new Point(1010, 310), new Point(-990, 710));
                Check("built-in widget stays off a monitor without wallpaper", "MAIN", device);
            }

            Console.WriteLine(_failed == 0 ? "ALL PASSED" : _failed + " FAILED");
            return _failed;
        }
    }
}
