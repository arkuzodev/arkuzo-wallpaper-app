using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;

namespace Arkuzo
{
    internal static class ElevationTest
    {
        private static int _failed;

        private static void Check(string name, object expected, object actual)
        {
            bool ok = Equals(expected, actual);
            if (!ok) _failed++;
            Console.WriteLine((ok ? "ok    " : "FAIL  ") + name + (ok ? "" : "  expected " + expected + ", got " + actual));
        }

        private static WallpaperStore TempStore(string dir)
        {
            WallpaperStore store = new WallpaperStore();
            BindingFlags priv = BindingFlags.Instance | BindingFlags.NonPublic;
            typeof(WallpaperStore).GetField("_dataDir", priv).SetValue(store, dir);
            typeof(WallpaperStore).GetField("_configPath", priv).SetValue(store, Path.Combine(dir, "config.json"));
            return store;
        }

        private static int Main()
        {
            string dir = Path.Combine(Path.GetTempPath(), "arkuzo-tests", "admin-data");
            if (Directory.Exists(dir)) Directory.Delete(dir, true);
            Directory.CreateDirectory(dir);

            WallpaperStore fresh = TempStore(dir);
            fresh.Load();
            Check("off by default", false, fresh.RunAsAdmin);
            fresh.RunAsAdmin = true;
            fresh.PinnedWindows.Add(new PinnedWindowConfig { Id = "win-test", Title = "Task Manager", NeedsAdmin = true, W = 0.3, H = 0.3 });
            fresh.SaveConfig();
            WallpaperStore again = TempStore(dir);
            again.Load();
            Check("choice is saved", true, again.RunAsAdmin);
            Check("admin app is remembered", true, again.PinnedWindows[0].NeedsAdmin);

            Check("own rights are recognised", Elevation.IsAdmin, Elevation.IsAdminProcess((uint)Process.GetCurrentProcess().Id));
            Check("a system process counts as admin", true, Elevation.IsAdminProcess((uint)Process.GetProcessesByName("winlogon")[0].Id));

            using (Process p = Process.Start(new ProcessStartInfo("cmd.exe", "/c ping -n 2 127.0.0.1 >nul") { UseShellExecute = false, CreateNoWindow = true }))
            {
                // Only the waiting for the old copy; the WebView part depends on whether Arkuzo is open right now.
                Elevation.WaitForPrevious(p.Id);
                Check("new copy waits for the old one", true, p.HasExited);
            }

            // Windows checks the task without creating it (flag 1).
            string xml = Autostart.TaskXml("C:\\A & B ü\\Arkuzo.exe", System.Security.Principal.WindowsIdentity.GetCurrent().User.Value);
            string problem = "";
            try
            {
                Type type = Type.GetTypeFromProgID("Schedule.Service");
                object service = Activator.CreateInstance(type);
                type.InvokeMember("Connect", System.Reflection.BindingFlags.InvokeMethod, null, service, new object[4]);
                object folder = type.InvokeMember("GetFolder", System.Reflection.BindingFlags.InvokeMethod, null, service, new object[] { "\\" });
                folder.GetType().InvokeMember("RegisterTask", System.Reflection.BindingFlags.InvokeMethod, null, folder, new object[] { "ArkuzoTest", xml, 1, null, null, 3, null });
            }
            catch (System.Reflection.TargetInvocationException ex) { problem = ex.InnerException.Message; }
            Check("Windows accepts the autostart task", "", problem);

            Check("imported themes may load libraries", true, ThemeAccess.MayLoad("GET", "https://cdn.jsdelivr.net/npm/three") && ThemeAccess.MayLoad("GET", "https://video.itunes.apple.com/a.mp4"));
            Check("and their own files", true, ThemeAccess.MayLoad("GET", "https://wp-1.arkuzo.local/a.js") && ThemeAccess.MayLoad("GET", "data:image/png;base64,"));
            Check("but reach no other site", false, ThemeAccess.MayLoad("GET", "https://example.com/?x") || ThemeAccess.MayLoad("GET", "https://evil-arkuzo.local.example.com/")
                || ThemeAccess.MayLoad("GET", "https://notitunes.apple.com.evil.net/") || ThemeAccess.MayLoad("POST", "https://unpkg.com/x"));

            Console.WriteLine(_failed == 0 ? "ALL PASSED" : _failed + " FAILED");
            return _failed;
        }
    }
}
