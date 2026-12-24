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

        // Chromium apps keep an empty 7 px border inside their window once the frame is gone.
        private sealed class ChromiumLikeForm : Form
        {
            protected override void WndProc(ref Message m)
            {
                if (m.Msg == 0x0083 && m.WParam != IntPtr.Zero)
                {
                    RECT r = (RECT)Marshal.PtrToStructure(m.LParam, typeof(RECT));
                    r.Left += 7; r.Right -= 7; r.Bottom -= 7;
                    Marshal.StructureToPtr(r, m.LParam, false);
                    return;
                }
                base.WndProc(ref m);
            }
        }

        private static Rectangle VisibleOf(IntPtr h)
        {
            RECT b;
            GetWindowRgnBox(h, out b);
            Rectangle o = RectOf(h);
            return Rectangle.FromLTRB(o.X + b.Left, o.Y + b.Top, o.X + b.Right, o.Y + b.Bottom);
        }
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
        [DllImport("dwmapi.dll")]
        private static extern int DwmSetWindowAttribute(IntPtr h, int a, ref int v, int size);
        [DllImport("dwmapi.dll")]
        private static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int size);
        [DllImport("user32.dll")]
        private static extern bool IsWindowVisible(IntPtr h);
        [DllImport("user32.dll")]
        private static extern IntPtr GetWindow(IntPtr h, uint cmd);

        private static IntPtr NextVisible(IntPtr h)
        {
            do h = GetWindow(h, 2); while (h != IntPtr.Zero && !IsWindowVisible(h));
            return h;
        }

        [DllImport("user32.dll")]
        private static extern bool IsIconic(IntPtr h);

        private static bool Until(Func<bool> done)
        {
            for (int i = 0; i < 100 && !done(); i++) { Application.DoEvents(); System.Threading.Thread.Sleep(30); }
            return done();
        }

        private static int Main(string[] args)
        {
            if (args.Length > 0)        // the other app, see below
            {
                Application.Run(new Form { Text = "Arkuzo test app", StartPosition = FormStartPosition.Manual, Bounds = new Rectangle(60, 60, 500, 400) });
                return 0;
            }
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

                // Dragged by its own bar: outside Adjust Mode it has to go back.
                SetWindowPos(f.Handle, IntPtr.Zero, 320, 260, 0, 0, 0x0001 | 0x0004 | 0x0010);
                typeof(WindowWidgetManager).GetMethod("OnWinEvent", priv).Invoke(mgr,
                    new object[] { IntPtr.Zero, EVENT_SYSTEM_MOVESIZEEND, f.Handle, 0, 0, 0u, 0u });
                Rectangle outline = RectOf(mgr.GetContourHandleForTest(cfg.Id));
                Check("dragged window goes back to its slot", target, RectOf(f.Handle));
                Check("outline stays with it", new Point(197, 147), outline.Location);

                // An app that moves itself sends no drag event, only a position change.
                SetWindowPos(f.Handle, IntPtr.Zero, 320, 260, 0, 0, 0x0001 | 0x0004 | 0x0010);
                mgr.ReenforceAllPinned();
                Check("window that moves itself goes back", target, RectOf(f.Handle));

                mgr.SetAdjustMode(true);
                Rectangle moved = new Rectangle(320, 260, 700, 500);
                Check("Adjust Mode still moves it", moved, mgr.UpdateWindowSlot(cfg.Id, moved));
            }

            store.PinnedWindows.Clear();
            using (Form f = new ChromiumLikeForm())
            using (WindowWidgetManager mgr = new WindowWidgetManager(store, f))
            {
                f.ShowInTaskbar = false;
                f.Show();
                Rectangle target = new Rectangle(200, 150, 700, 500);
                PinnedWindowConfig cfg = mgr.PinWindow(f.Handle, target);
                Check("bordered app: visible part fills the slot", target, VisibleOf(f.Handle));
                Check("bordered app: frame matches the visible part", VisibleOf(f.Handle), mgr.GetPinnedRects()[cfg.Id]);

                mgr.SetAdjustMode(true);
                Check("entering Adjust Mode moves nothing", target, VisibleOf(f.Handle));
                Rectangle bigger = new Rectangle(240, 180, 740, 520);  // fits GitHub's 1024 x 768 screen
                Check("resizing reports the visible size", bigger, mgr.UpdateWindowSlot(cfg.Id, bigger));
                Check("resizing sets the visible size", bigger, VisibleOf(f.Handle));
                mgr.SetAdjustMode(false);
                Rectangle left = VisibleOf(f.Handle);
                Check("leaving Adjust Mode keeps it (1 px rounding)", true, Math.Abs(left.X - bigger.X) <= 1 && Math.Abs(left.Y - bigger.Y) <= 1
                    && Math.Abs(left.Width - bigger.Width) <= 1 && Math.Abs(left.Height - bigger.Height) <= 1);
                Check("outline sits on the visible edge", Rectangle.Inflate(left, 3, 3), RectOf(mgr.GetContourHandleForTest(cfg.Id)));

                Rectangle outer = RectOf(f.Handle);
                SetWindowPos(f.Handle, IntPtr.Zero, outer.X + 50, outer.Y + 40, 0, 0, 0x0001 | 0x0004 | 0x0010);
                typeof(WindowWidgetManager).GetMethod("OnWinEvent", priv).Invoke(mgr,
                    new object[] { IntPtr.Zero, EVENT_SYSTEM_MOVESIZEEND, f.Handle, 0, 0, 0u, 0u });
                for (int i = 0; i < 5; i++) mgr.RepositionPinned();
                Rectangle after = VisibleOf(f.Handle);
                Check("bordered app goes back without drifting", true, Math.Abs(after.X - left.X) <= 1 && Math.Abs(after.Y - left.Y) <= 1
                    && Math.Abs(after.Width - left.Width) <= 1 && Math.Abs(after.Height - left.Height) <= 1);
            }

            store.PinnedWindows.Clear();
            using (Form f = new Form())
            using (WindowWidgetManager mgr = new WindowWidgetManager(store, f))
            {
                f.ShowInTaskbar = false;
                f.Show();
                int material = 2; // like Task Manager
                DwmSetWindowAttribute(f.Handle, 38, ref material, sizeof(int));
                PinnedWindowConfig cfg = mgr.PinWindow(f.Handle, new Rectangle(200, 150, 700, 500));
                PinnedContourOverlay back = (PinnedContourOverlay)Control.FromHandle(mgr.GetContourHandleForTest(cfg.Id));
                Check("app with Windows material gets a solid background", Color.FromArgb(243, 243, 243), back.Fill);
                Check("background is right behind it", back.Handle, NextVisible(f.Handle));
                mgr.SetAdjustMode(true);
                Check("background stays in Adjust Mode", true, IsWindowVisible(back.Handle));
                Check("and right behind it", back.Handle, NextVisible(f.Handle));
                mgr.UnpinWindow(cfg.Id);
                DwmGetWindowAttribute(f.Handle, 38, out material, sizeof(int));
                Check("unpinning restores the material", 2, material);
            }

            // Switching widget profiles with a window of another app.
            store.PinnedWindows.Clear();
            using (System.Diagnostics.Process app = System.Diagnostics.Process.Start(System.Reflection.Assembly.GetExecutingAssembly().Location, "app"))
            using (Form f = new Form())
            using (WindowWidgetManager mgr = new WindowWidgetManager(store, f))
            {
                IntPtr ignored = f.Handle;
                Until(delegate { app.Refresh(); return app.MainWindowHandle != IntPtr.Zero; });
                IntPtr h = app.MainWindowHandle;
                Rectangle place = new Rectangle(200, 150, 700, 500), other = new Rectangle(300, 220, 640, 480);
                PinnedWindowConfig cfg = mgr.PinWindow(h, place);
                cfg.AutoLaunch = false;
                store.SaveProfile("With app");
                mgr.UpdateWindowSlot(cfg.Id, other);
                mgr.SetPinned(store.UseProfile("With app"));
                Rectangle now = RectOf(h);
                Check("a profile puts a pinned window back in its place", true, Math.Abs(now.X - place.X) <= 1 && Math.Abs(now.Y - place.Y) <= 1 && Math.Abs(now.Width - place.Width) <= 1);
                mgr.SetPinned(new System.Collections.Generic.List<PinnedWindowConfig>());
                Check("a profile without it releases and minimizes the window", true, store.PinnedWindows.Count == 0 && Until(delegate { return IsIconic(h); }));
                mgr.SetPinned(store.UseProfile("With app"));
                now = RectOf(h);
                Check("the profile pins the running app again", true, mgr.IsPinnedWindow(h) && !IsIconic(h) && Math.Abs(now.X - place.X) <= 1 && Math.Abs(now.Width - place.Width) <= 1);
                mgr.UnpinWindow(cfg.Id);
                app.Kill();
            }

            Console.WriteLine(_failed == 0 ? "ALL PASSED" : _failed + " FAILED");
            return _failed;
        }
    }
}
