using System;
using System.Runtime.CompilerServices;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

namespace Arkuzo
{
    internal static class Program
    {
        [DllImport("user32.dll")]
        private static extern bool SetProcessDPIAware();

        [DllImport("user32.dll")]
        private static extern bool SetProcessDpiAwarenessContext(IntPtr dpiContext);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr FindWindow(string lpClassName, string lpWindowName);

        [DllImport("user32.dll")]
        private static extern bool PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);

        private const uint WM_SHOW_ARKUZO = 0x8001;

        [STAThread]
        private static void Main(string[] args)
        {
            if (args.Length == 1 && args[0] == UpdateInstaller.HelperArg)
            {
                MakeDpiAware();
                using (IDisposable window = SetupForm.WhileUpdating())
                {
                    UpdateInstaller.Restarting = window.Dispose;
                    UpdateInstaller.Apply();
                }
                return;
            }

            if (args.Length == 1 && args[0] == Removal.Arg)
            {
                Removal.Launch();
                return;
            }

            MakeDpiAware();
            if (args.Length == 2 && args[0] == Removal.HelperArg)
            {
                Application.EnableVisualStyles();
                Application.Run(SetupForm.ForRemoval(System.IO.Path.GetFullPath(args[1])));
                Removal.DeleteHelper();
                return;
            }
            foreach (string arg in args)
            {
                int pid;
                if (arg.StartsWith(Elevation.WaitArg) && int.TryParse(arg.Substring(Elevation.WaitArg.Length), out pid)) Elevation.WaitForPrevious(pid);
            }
            McpServer.CloseInherited();

            bool createdNew = false;
            Mutex mutex = null;
            try
            {
                mutex = new Mutex(true, "Local\\ArkuzoWallpaperHost", out createdNew);
            }
            catch (UnauthorizedAccessException)
            {
                // Arkuzo already runs with administrator rights.
            }
            if (!createdNew)
            {
                IntPtr existing = FindWindow(null, "Arkuzo");
                if (existing != IntPtr.Zero)
                {
                    PostMessage(existing, WM_SHOW_ARKUZO, IntPtr.Zero, IntPtr.Zero);
                }
                return;
            }

            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
            Application.ThreadException += delegate(object s, System.Threading.ThreadExceptionEventArgs ex)
            {
                Log.Write("ThreadException", ex.Exception);
            };
            AppDomain.CurrentDomain.UnhandledException += delegate(object s, UnhandledExceptionEventArgs ex)
            {
                Log.Write("UnhandledException", ex.ExceptionObject as Exception);
            };

            bool startMinimized = false;
            bool bootstrapOnly = false;
            bool noUpdate = false;
            if (args != null)
            {
                for (int i = 0; i < args.Length; i++)
                {
                    string a = (args[i] ?? string.Empty).ToLowerInvariant();
                    if (a == "--minimized" || a == "--startup" || a == "-m")
                    {
                        startMinimized = true;
                    }
                    else if (a == "--bootstrap-only")
                    {
                        bootstrapOnly = true;
                    }
                    else if (a == "--no-update" || a == "--dev")
                    {
                        noUpdate = true;
                    }
                }
            }

            string exe = Application.ExecutablePath;
            if (!noUpdate && !bootstrapOnly && !startMinimized && Setup.IsNew(AppDomain.CurrentDomain.BaseDirectory))
            {
                string installed = Bootstrap.SetUp(exe);
                if (installed == null || !string.Equals(installed, exe, StringComparison.OrdinalIgnoreCase))
                {
                    mutex.Dispose();        // or the installed one would take this one for a running Arkuzo
                    if (installed != null) Elevation.OpenAsUser(installed);
                    return;
                }
            }

            bool ready = noUpdate
                ? Bootstrap.EnsureWebView2Only(AppDomain.CurrentDomain.BaseDirectory)
                : Bootstrap.EnsureRuntimeFiles(AppDomain.CurrentDomain.BaseDirectory);

            if (!ready)
            {
                GC.KeepAlive(mutex);
                return;
            }

            if (bootstrapOnly)
            {
                GC.KeepAlive(mutex);
                return;
            }

            RunApp(startMinimized, noUpdate);

            if (Elevation.RestartNormally)
            {
                mutex.Dispose();
                Elevation.WaitForWebView();
                Elevation.OpenAsUser(Application.ExecutablePath);
            }
            GC.KeepAlive(mutex);
        }

        private static void MakeDpiAware()
        {
            try
            {
                // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = -4
                if (!SetProcessDpiAwarenessContext(new IntPtr(-4)))
                {
                    SetProcessDPIAware();
                }
            }
            catch
            {
                try { SetProcessDPIAware(); } catch { }
            }
        }

        [MethodImpl(MethodImplOptions.NoInlining)]
        private static void RunApp(bool startMinimized, bool noUpdate)
        {
            WallpaperStore store = new WallpaperStore();
            store.Load();
            if (!noUpdate)
            {
                Setup.Remember(store.AppDir);
                Removal.Register(store.AppDir);
            }
            Lang.Use(store.Language, store.AppDir);
            if (store.RestoreFailed) MessageBox.Show(Lang.T("The backup could not be restored. Your settings are unchanged."), "Arkuzo", MessageBoxButtons.OK, MessageBoxIcon.Warning);

            if (store.RunAsAdmin && !Elevation.IsAdmin)
            {
                if (Elevation.RestartAsAdmin(startMinimized, noUpdate)) return;
                // Declined: carry on normally instead of asking again at every start.
                store.RunAsAdmin = false;
                store.SaveConfig();
            }

            using (ManagerForm form = new ManagerForm(store, startMinimized, noUpdate))
            {
                Application.Run(form);
            }
        }
    }
}
