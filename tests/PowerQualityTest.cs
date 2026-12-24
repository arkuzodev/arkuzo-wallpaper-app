using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using System.Windows.Forms;

namespace Arkuzo
{
    // Quality presets and battery mode: what a page gets, what is saved, and how the pause reasons combine.
    internal static class PowerQualityTest
    {
        private const BindingFlags Private = BindingFlags.Instance | BindingFlags.NonPublic;
        private static int _failed;

        private static void Check(bool ok, string name)
        {
            Console.WriteLine((ok ? "ok    " : "FAIL  ") + name);
            if (!ok) _failed++;
        }

        private static WallpaperStore Store(string dir)
        {
            var store = new WallpaperStore();
            typeof(WallpaperStore).GetField("_dataDir", Private).SetValue(store, dir);
            typeof(WallpaperStore).GetField("_configPath", Private).SetValue(store, Path.Combine(dir, "config.json"));
            return store;
        }

        private static WallpaperStore Reload(string dir)
        {
            var store = Store(dir);
            typeof(WallpaperStore).GetMethod("LoadConfig", Private).Invoke(store, null);
            return store;
        }

        private static void Limits(string quality, string mode, bool battery, int fps, double scale, string by)
        {
            RenderLimits l = RenderLimits.For(quality, mode, battery);
            Check(l.Fps == fps && l.Scale == scale && l.FpsBy == by, quality + ", " + mode + (battery ? ", on battery" : ", plugged in") + ": " + l.Fps + " FPS, " + l.Scale);
        }

        [STAThread]
        private static int Main()
        {
            string dir = Path.Combine(Path.GetTempPath(), "arkuzo-power-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(dir);
            try
            {
                Power();
                Presets();
                Options(dir);
                Pausing(dir);
            }
            finally { Directory.Delete(dir, true); }
            Console.WriteLine(_failed == 0 ? "ALL PASSED" : _failed + " FAILED");
            return _failed;
        }

        private static void Power()
        {
            PowerState p = PowerState.From(PowerLineStatus.Offline, BatteryChargeStatus.High);
            Check(p.HasBattery && p.OnBattery, "unplugged laptop is on battery");
            p = PowerState.From(PowerLineStatus.Online, BatteryChargeStatus.Charging);
            Check(p.HasBattery && !p.OnBattery, "charging laptop is plugged in");
            p = PowerState.From(PowerLineStatus.Offline, 0);
            Check(p.OnBattery, "half full battery without any flag counts");
            p = PowerState.From(PowerLineStatus.Unknown, BatteryChargeStatus.Low);
            Check(p.HasBattery && !p.OnBattery, "unknown power line counts as plugged in");
            p = PowerState.From(PowerLineStatus.Offline, BatteryChargeStatus.NoSystemBattery);
            Check(!p.HasBattery && !p.OnBattery, "no battery counts as plugged in");
            p = PowerState.From(PowerLineStatus.Offline, BatteryChargeStatus.Unknown);
            Check(!p.HasBattery && !p.OnBattery, "unknown battery counts as plugged in");
        }

        private static void Presets()
        {
            Limits("high", "run", true, 0, 1, "");
            Limits("high", "save", false, 0, 1, "");
            Limits("high", "pause", true, 0, 1, "");
            Limits("balanced", "run", false, 30, 0.75, "Balanced");
            Limits("low", "run", false, 24, 0.5, "Low");
            Limits("high", "save", true, 24, 0.75, "battery mode");
            Limits("balanced", "save", true, 24, 0.75, "battery mode");
            Limits("low", "save", true, 24, 0.5, "Low");
            RenderLimits b = RenderLimits.For("balanced", "run", false);
            Check((int)b.Apply("fps", 60) == 30 && (int)b.Apply("FPS", 48.5m) == 30, "higher frame rates are limited");
            Check((int)b.Apply("fps", 24) == 24 && (int)b.Apply("fps", 0) == 0, "lower frame rates stay");
            Check((string)b.Apply("fps", "auto") == "auto" && b.Apply("fps", null) == null && (int)b.Apply("speed", 90) == 90, "other values stay");
        }

        private static WallpaperItem Theme()
        {
            var item = new WallpaperItem { Id = "T" };
            item.Options.Add(new WallpaperOptionDef { Id = "fps", Type = "range", Value = 48 });
            item.Options.Add(new WallpaperOptionDef { Id = "speed", Type = "range", Value = 90 });
            return item;
        }

        private static void Options(string dir)
        {
            File.WriteAllText(Path.Combine(dir, "config.json"), "{\"selectedId\":\"T\",\"optionValues\":{\"T\":{\"fps\":60}}}");
            WallpaperStore store = Reload(dir);
            WallpaperItem item = Theme();
            Check(store.Quality == "high" && store.BatteryMode == "run", "an existing config keeps today's behaviour");
            store.OnBattery = true;
            Check((int)store.GetEffectiveOptions(item)["fps"] == 60, "defaults change nothing on battery");
            store.Quality = "balanced";
            Check((int)store.GetEffectiveOptions(item)["fps"] == 30 && (int)store.GetEffectiveOptions(item)["speed"] == 90, "a page gets the limited frame rate");
            Check((int)store.GetUserOptions(item)["fps"] == 60, "the settings show the user's own frame rate");
            store.BatteryMode = "save";
            Check((int)store.GetEffectiveOptions(item)["fps"] == 24, "battery mode limits further");
            store.SaveConfig();
            string saved = File.ReadAllText(Path.Combine(dir, "config.json"));
            Check(saved.Contains("\"T\":{\"fps\":60}"), "limits are never saved");
            store = Reload(dir);
            Check(store.Quality == "balanced" && store.BatteryMode == "save" && !store.OnBattery, "both settings survive a restart");
            File.WriteAllText(Path.Combine(dir, "config.json"), "{\"quality\":\"ultra\",\"batteryMode\":7}");
            store = Reload(dir);
            Check(store.Quality == "high" && store.BatteryMode == "run", "unknown values fall back to the defaults");
        }

        private static void AddSurface(WallpaperHost host, string name)
        {
            Type type = typeof(WallpaperHost).GetNestedType("MonitorSurface", BindingFlags.NonPublic);
            object surface = Activator.CreateInstance(type, true);
            type.GetField("DeviceName").SetValue(surface, name);
            ((IDictionary)typeof(WallpaperHost).GetField("_surfaces", Private).GetValue(host)).Add(name, surface);
        }

        private static void Pausing(string dir)
        {
            WallpaperStore store = Store(dir);
            using (var host = new WallpaperHost(store))
            {
                PowerState now = PowerState.From(PowerLineStatus.Online, BatteryChargeStatus.High);
                host.ReadPower = delegate { return now; };
                Action unplug = delegate { now.OnBattery = true; host.RefreshPower(); };
                Action plug = delegate { now.OnBattery = false; host.RefreshPower(); };
                AddSurface(host, "A");
                AddSurface(host, "B");
                host.RefreshPower();
                unplug();
                Check(!host.IsPaused, "keep running: unplugging changes nothing");
                host.SetPerformance("high", "pause");
                Check(host.IsPaused && host.PausedOnBattery && !host.ManuallyPaused, "choosing Pause on battery pauses at once");
                plug();
                Check(!host.IsPaused, "plugging in resumes");

                host.SetPaused(true);
                unplug();
                Check(host.IsPaused && !host.PausedOnBattery, "manual pause stays the reason on battery");
                plug();
                Check(host.IsPaused && host.ManuallyPaused, "plugging in keeps a manual pause");
                unplug();
                host.SetPaused(false);
                Check(host.IsPaused && host.PausedOnBattery, "a manual resume still waits for power");
                host.SetPerformance("high", "save");
                Check(!host.IsPaused, "leaving Pause resumes");
                host.SetPerformance("high", "pause");

                host.SetMonitorCoverStates(new Dictionary<string, bool> { { "A", true }, { "B", true } });
                plug();
                Check(host.IsPaused, "plugging in keeps covered monitors paused");
                unplug();
                host.SetMonitorCoverStates(null);
                Check(host.IsPaused, "uncovering keeps the battery pause");
                int changes = 0;
                host.PerformanceChanged += delegate { changes++; };
                host.RefreshPower();
                Check(changes == 0, "a changed battery level alone does nothing");
                plug();
                Check(!host.IsPaused && changes == 1, "all reasons gone resumes");
            }
        }
    }
}
