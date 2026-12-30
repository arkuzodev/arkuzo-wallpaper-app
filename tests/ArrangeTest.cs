using System;
using System.Collections.Generic;
using System.Drawing;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace Arkuzo
{
    /// <summary>Picking, moving and resizing widgets on the desktop, on monitors larger than the ones this computer has.</summary>
    internal static class ArrangeTest
    {
        private const BindingFlags Hidden = BindingFlags.Instance | BindingFlags.Static | BindingFlags.NonPublic;
        private static int _failed;
        private static LayoutOverlayForm _form;
        private static Point _origin;

        [DllImport("user32.dll")]
        private static extern bool GetWindowRect(IntPtr window, [Out] int[] rect);

        private static void Check(string name, bool ok) { Console.WriteLine((ok ? "ok   " : "FAIL ") + name); if (!ok) _failed++; }

        private static object Field(string name) { return typeof(LayoutOverlayForm).GetField(name, Hidden).GetValue(_form); }

        private static void Mouse(string handler, int x, int y)
        {
            typeof(LayoutOverlayForm).GetMethod(handler, Hidden).Invoke(_form, new object[] { new MouseEventArgs(MouseButtons.Left, 1, x - _origin.X, y - _origin.Y, 0) });
        }

        private static string Pull(int x, int y, int dx, int dy)
        {
            string got = "";
            Action<string, double, double> shape = delegate(string key, double w, double h) { got = key + " shape"; };
            Action<string, string, double, double, double> size = delegate(string key, string device, double px, double py, double sc) { if (got == "") got = key + " size " + device; };
            Action<string, string, double, double> move = delegate(string key, string device, double px, double py) { got = key + " moved " + device; };
            _form.ShapeChanged += shape; _form.TransformChanged += size; _form.PositionChanged += move;
            Mouse("OnMouseDown", x, y); Mouse("OnMouseMove", x + dx, y + dy); Mouse("OnMouseUp", x + dx, y + dy);
            _form.ShapeChanged -= shape; _form.TransformChanged -= size; _form.PositionChanged -= move;
            return got;
        }

        [STAThread]
        private static int Main()
        {
            typeof(Program).GetMethod("MakeDpiAware", Hidden).Invoke(null, null);
            List<MonitorArea> areas = new List<MonitorArea>
            {
                new MonitorArea { Device = "left", Bounds = new Rectangle(-3840, -300, 3840, 2160) },
                new MonitorArea { Device = "main", Bounds = new Rectangle(0, 0, 3840, 2160), Primary = true }
            };
            // The large one comes last, so it lies on top of the small one inside it.
            Dictionary<string, Rectangle> bounds = new Dictionary<string, Rectangle>
            {
                { "clock", new Rectangle(1100, 700, 240, 100) }, { "music", new Rectangle(-3000, 100, 420, 58) }, { "profiles", new Rectangle(1000, 600, 700, 600) }
            };
            _form = new LayoutOverlayForm(areas, bounds, null);
            _form.Units = new Dictionary<string, double> { { "clock", 240 }, { "music", 420 }, { "profiles", 240 } };
            Rectangle all = new Rectangle(-3840, -300, 7680, 2460);
            _origin = all.Location;
            _form.Show();
            Application.DoEvents();

            int[] rim = new int[4];
            GetWindowRect(_form.Handle, rim);
            Check("covers all monitors", Rectangle.FromLTRB(rim[0], rim[1], rim[2], rim[3]) == all);
            object[] update = { _form.Handle, Field("_update") };
            Check("Windows takes the picture", (bool)typeof(LayoutOverlayForm).GetMethod("UpdateLayeredWindowIndirect", Hidden).Invoke(null, update));
            Check("small widget can be moved inside a large one", Pull(1200, 750, 300, 0) == "clock moved main");
            _form.UpdateBounds(bounds);
            Check("and resized at its edge", Pull(1342, 750, 40, 0) == "clock shape");
            _form.UpdateBounds(bounds);
            Check("and at its corner", Pull(1342, 802, 40, 20) == "clock size main");
            _form.UpdateBounds(bounds);
            Check("the large one is still there around it", Pull(1600, 1000, 30, 0) == "profiles moved main");
            Check("left of the main monitor", Pull(-2900, 130, 0, 200) == "music moved left");
            Check("onto the next monitor", Pull(-2900, 330, 3500, 0) == "music moved main");

            // Only the touched monitor is drawn anew while something moves: the picture must be the same as a whole new one.
            Mouse("OnMouseDown", 1600, 1000); Mouse("OnMouseMove", 1700, 1100); Mouse("OnMouseMove", 2200, 1300); Mouse("OnMouseUp", 2200, 1300);
            Bitmap shown = (Bitmap)Field("_canvas");
            int different = 0;
            using (Bitmap whole = _form.RenderPreviewBitmap())
                for (int y = 0; y < whole.Height; y += 7) for (int x = 0; x < whole.Width; x += 7) if (whole.GetPixel(x, y) != shown.GetPixel(x, y)) different++;
            Check("no traces of the movement (" + different + ")", different == 0);
            _form.Close();
            _form.Dispose();
            return _failed;
        }
    }
}
