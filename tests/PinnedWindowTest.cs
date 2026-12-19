using System;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace Arkuzo
{
    internal static class PinnedWindowTest
    {
        [StructLayout(LayoutKind.Sequential)]
        private struct RECT { public int Left, Top, Right, Bottom; }
        [DllImport("user32.dll")]
        private static extern int GetWindowRgnBox(IntPtr hWnd, out RECT lprc);
        [DllImport("user32.dll")]
        private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
        [DllImport("user32.dll")]
        private static extern bool SetWindowPos(IntPtr hWnd, IntPtr after, int x, int y, int cx, int cy, uint flags);

        private const uint EVENT_SYSTEM_MOVESIZEEND = 0x000B;
        private static int _failed;

        private static void Check(string name, object expected, object actual)
        {
            bool ok = Equals(expected, actual);
            if (!ok) _failed++;
            Console.WriteLine((ok ? "ok    " : "FAIL  ") + name + (ok ? "" : "  expected " + expected + ", got " + actual));
        }

        private static Rectangle RectOf(IntPtr h)
        {
            RECT r;
            GetWindowRect(h, out r);
            return Rectangle.FromLTRB(r.Left, r.Top, r.Right, r.Bottom);
        }

        [STAThread]
        private static int Main()
        {
            // Never write to the real settings: the app may be running.
            string dir = Path.Combine(Path.GetTempPath(), "arkuzo-tests", "data");
            Directory.CreateDirectory(dir);
            WallpaperStore store = new WallpaperStore();
            BindingFlags priv = BindingFlags.Instance | BindingFlags.NonPublic;
            typeof(WallpaperStore).GetField("_dataDir", priv).SetValue(store, dir);
            typeof(WallpaperStore).GetField("_configPath", priv).SetValue(store, Path.Combine(dir, "config.json"));
            store.PinnedWindows.Clear();

            using (Form f = new Form())
            using (WindowWidgetManager mgr = new WindowWidgetManager(store, f))
            {
                f.ShowInTaskbar = false;
                // Content that starts 80 px down, like an app that draws its own bar.
                f.Controls.Add(new Panel { Dock = DockStyle.Fill });
                f.Controls.Add(new Label { Dock = DockStyle.Top, Height = 80 });
                f.Show();

                Rectangle target = new Rectangle(200, 150, 700, 500);
                PinnedWindowConfig cfg = mgr.PinWindow(f.Handle, target);
                RECT box;
                GetWindowRgnBox(f.Handle, out box);
                Check("pinned window fills its slot", target, RectOf(f.Handle));
                Check("top of the window is not cut off", 0, box.Top);
                Check("slot shown in Adjust Mode includes the bar", target, mgr.GetPinnedRects()[cfg.Id]);

                // What dragging the window by its own bar does.
                SetWindowPos(f.Handle, IntPtr.Zero, 320, 260, 0, 0, 0x0001 | 0x0004 | 0x0010);
                typeof(WindowWidgetManager).GetMethod("OnWinEvent", priv).Invoke(mgr,
                    new object[] { IntPtr.Zero, EVENT_SYSTEM_MOVESIZEEND, f.Handle, 0, 0, 0u, 0u });
                Rectangle outline = RectOf(mgr.GetContourHandleForTest(cfg.Id));
                Check("outline follows a dragged window", new Point(317, 257), outline.Location);
                mgr.RepositionPinned();
                Rectangle kept = RectOf(f.Handle);
                Check("dragged window keeps its new place", true, Math.Abs(kept.X - 320) <= 1 && Math.Abs(kept.Y - 260) <= 1);
            }

            Console.WriteLine(_failed == 0 ? "ALL PASSED" : _failed + " FAILED");
            return _failed;
        }
    }
}
