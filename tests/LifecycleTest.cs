using System;
using System.Collections;
using System.Collections.Generic;
using System.Reflection;

namespace Arkuzo
{
    internal static class LifecycleTest
    {
        private const BindingFlags Private = BindingFlags.Instance | BindingFlags.NonPublic;

        private static void Check(bool ok, string name)
        {
            if (!ok) throw new Exception(name);
            Console.WriteLine("ok    " + name);
        }

        // Exercise the real host without attaching windows to the Windows desktop.
        private static void AddSurface(IDictionary surfaces, string name)
        {
            Type type = typeof(WallpaperHost).GetNestedType("MonitorSurface", BindingFlags.NonPublic);
            object surface = Activator.CreateInstance(type, true);
            type.GetField("DeviceName").SetValue(surface, name);
            surfaces.Add(name, surface);
        }

        [STAThread]
        private static int Main()
        {
            var store = new WallpaperStore();
            using (var host = new WallpaperHost(store))
            {
                var surfaces = (IDictionary)typeof(WallpaperHost).GetField("_surfaces", Private).GetValue(host);
                Check(host.IsPaused && !host.ManuallyPaused, "no monitors need no services");
                AddSurface(surfaces, "A");
                AddSurface(surfaces, "B");
                host.SetPaused(true);
                host.SendSingleOption("theme", "test", 1);
                Check(host.IsPaused, "settings preserve manual pause");
                host.SendOverlayConfig(store.Overlay);
                Check(host.IsPaused, "widget changes preserve manual pause");
                host.ShowThemes(null, false);
                Check(host.IsPaused, "navigation preserves manual pause");
                host.SetMonitorCoverStates(new Dictionary<string, bool> { { "A", true }, { "B", true } });
                host.SetPaused(false);
                Check(host.IsPaused && !host.ManuallyPaused, "resume honors newly covered monitors");
                host.SetPaused(true);
                host.SetMonitorCoverStates(new Dictionary<string, bool> { { "B", true } });
                Check(host.IsPaused, "uncover does not override manual pause");
                host.SetPaused(false);
                Check(!host.IsPaused, "one uncovered monitor resumes services");
                bool? paused = null;
                host.PauseStateChanged += value => paused = value;
                surfaces.Remove("A");
                typeof(WallpaperHost).GetMethod("ApplyPauseStates", Private).Invoke(host, new object[] { true });
                Check(paused == true, "removing last visible monitor stops services");
                host.SetMonitorCoverStates(null);
                Check(paused == false, "cleared coverage resumes services");
            }
            Console.WriteLine("ALL PASSED");
            return 0;
        }
    }
}
