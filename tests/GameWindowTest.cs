using System;
using System.Collections.Generic;
using System.Drawing;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

namespace Arkuzo
{
    // A borderless game in front of, behind and minimized from the desktop. Runs on a Windows desktop of its own that is never shown.
    internal static class GameWindowTest
    {
        private delegate IntPtr Proc(IntPtr h, uint m, IntPtr w, IntPtr l);
        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct WNDCLASS { public uint style; public Proc proc; public int a, b; public IntPtr instance, icon, cursor, back; public string menu, name; }
        [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern IntPtr CreateDesktop(string name, IntPtr device, IntPtr mode, int flags, uint access, IntPtr security);
        [DllImport("user32.dll", SetLastError = true)] private static extern bool SetThreadDesktop(IntPtr desktop);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern ushort RegisterClass(ref WNDCLASS c);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr CreateWindowEx(int ex, string cls, string title, uint style, int x, int y, int w, int h, IntPtr parent, IntPtr menu, IntPtr instance, IntPtr param);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern IntPtr DefWindowProc(IntPtr h, uint m, IntPtr w, IntPtr l);
        [DllImport("user32.dll")] private static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int w, int t, uint flags);
        [DllImport("user32.dll")] private static extern bool ShowWindow(IntPtr h, int how);

        private const uint POPUP = 0x80000000, VISIBLE = 0x10000000, CHILD = 0x40000000, KEEP = 0x13;      // size, place and focus stay
        private static readonly Proc Default = DefWindowProc;
        private static int _failed;

        private static void Check(string name, bool ok) { Console.WriteLine((ok ? "ok   " : "FAIL ") + name); if (!ok) _failed++; }

        private static IntPtr Window(string cls, Rectangle r, IntPtr parent)
        {
            WNDCLASS c = new WNDCLASS { proc = Default, name = cls };
            RegisterClass(ref c);
            IntPtr h = CreateWindowEx(0, cls, cls, (parent == IntPtr.Zero ? POPUP : CHILD) | VISIBLE, r.X, r.Y, r.Width, r.Height, parent, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero);
            if (h == IntPtr.Zero) throw new InvalidOperationException(cls + " was not created");
            return h;
        }

        private static void Run()
        {
            IntPtr desk = CreateDesktop("arkuzo-test-" + Guid.NewGuid().ToString("N"), IntPtr.Zero, IntPtr.Zero, 0, 0x10000000, IntPtr.Zero);
            if (desk == IntPtr.Zero || !SetThreadDesktop(desk)) throw new InvalidOperationException("No test desktop: " + Marshal.GetLastWin32Error());
            Rectangle screen = Screen.PrimaryScreen.Bounds;
            const BindingFlags inside = BindingFlags.Instance | BindingFlags.Static | BindingFlags.NonPublic;
            using (FullscreenWatcher watcher = new FullscreenWatcher())
            {
                typeof(FullscreenWatcher).GetField("_ownPid", inside).SetValue(watcher, 0);      // the windows here stand for other programs
                MethodInfo compute = typeof(FullscreenWatcher).GetMethod("ComputeMonitorCoverStates", inside), fills = typeof(FullscreenWatcher).GetMethod("FillsScreen", inside);
                Func<bool> covered = () => ((Dictionary<string, bool>)compute.Invoke(watcher, null))[Screen.PrimaryScreen.DeviceName];
                int state = 5;
                FullscreenWatcher.ShellState = () => state;

                IntPtr desktop = Window("Progman", screen, IntPtr.Zero);
                Window("SHELLDLL_DefView", new Rectangle(0, 0, 100, 100), desktop);
                Check("the empty desktop shows the theme", !covered());
                IntPtr game = Window("UnrealWindow", screen, IntPtr.Zero);
                Check("a borderless game in front pauses it", covered());
                SetWindowPos(desktop, IntPtr.Zero, 0, 0, 0, 0, KEEP);
                Check("the desktop in front of the game shows the theme", !covered());
                SetWindowPos(game, IntPtr.Zero, 0, 0, 0, 0, KEEP);
                Check("back in the game it pauses again", covered());

                IntPtr small = Window("Notepad", new Rectangle(50, 50, 400, 300), IntPtr.Zero);
                Check("a small window in front of the game changes nothing", covered());
                Check("  and does not fill the screen itself", !(bool)fills.Invoke(null, new object[] { small }));
                Check("the game does", (bool)fills.Invoke(null, new object[] { game }));
                ShowWindow(game, 7);
                Check("a minimized game shows the theme", !covered());
                Check("  and no longer fills the screen", !(bool)fills.Invoke(null, new object[] { game }));
                state = 3;
                Check("  also while Windows still reports a full-screen game", !covered());
            }
        }

        private static int Main()
        {
            Exception error = null;
            Thread thread = new Thread(() => { try { Run(); } catch (Exception ex) { error = ex; } });
            thread.Start(); thread.Join();
            if (error != null) { Console.WriteLine("FAIL " + error); _failed++; }
            Console.WriteLine(_failed == 0 ? "ALL PASSED" : _failed + " FAILED");
            return _failed == 0 ? 0 : 1;
        }
    }
}
