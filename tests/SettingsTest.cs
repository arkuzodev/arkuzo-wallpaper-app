using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Reflection;

namespace Arkuzo
{
    // Damaged settings, broken themes and failed replacements must never cost the user anything.
    internal static class SettingsTest
    {
        private static int _failed;

        private static void Check(bool ok, string what)
        {
            Console.WriteLine((ok ? "ok    " : "FAIL  ") + what);
            if (!ok) _failed++;
        }

        private static WallpaperStore Store(string root)
        {
            WallpaperStore s = new WallpaperStore();
            Set(s, "_dataDir", root);
            Set(s, "_configPath", Path.Combine(root, "config.json"));
            Set(s, "_builtInRoot", Path.Combine(root, "wallpapers"));
            Set(s, "_workshopRoot", Path.Combine(root, "workshop"));
            return s;
        }

        private static void Set(WallpaperStore s, string field, object value)
        {
            typeof(WallpaperStore).GetField(field, BindingFlags.NonPublic | BindingFlags.Instance).SetValue(s, value);
        }

        private static WallpaperStore Loaded(string root)
        {
            WallpaperStore s = Store(root);
            s.Load();
            return s;
        }

        private static void Theme(string folder, string name, string manifest)
        {
            Directory.CreateDirectory(folder);
            File.WriteAllText(Path.Combine(folder, "index.html"), name);
            File.WriteAllText(Path.Combine(folder, "octos.json"), manifest ?? "{\"name\":\"" + name + "\"}");
        }

        private static int Main()
        {
            string root = Path.Combine(Path.GetTempPath(), "arkuzo-settings-" + Guid.NewGuid().ToString("N"));
            string config = Path.Combine(root, "config.json");
            Directory.CreateDirectory(root);
            Log.Folder = root;
            try
            {
                Theme(Path.Combine(root, "wallpapers", "Good"), "Good", null);
                Theme(Path.Combine(root, "wallpapers", "BadEntry"), "BadEntry", "{\"name\":\"x\",\"entry\":\"a|b<>.html\"}");
                Theme(Path.Combine(root, "wallpapers", "BadImage"), "BadImage", "{\"name\":\"x\",\"image\":\"a|b\\u0000.png\"}");
                Theme(Path.Combine(root, "wallpapers", "BadJson"), "BadJson", "{\"name\":");

                WallpaperStore s = Loaded(root);
                Check(s.Find("Good") != null, "broken theme folders do not hide the good ones or stop the start");
                Check(s.Find("BadJson") != null, "a theme with a damaged octos.json still shows its page");

                s.Favorites.Add("Good");
                s.SaveConfig();
                s.Favorites.Add("BadJson");
                s.SaveConfig();
                Check(Loaded(root).Favorites.Count == 2 && !File.Exists(config + ".new"), "settings are saved and read back");

                File.WriteAllText(config, "{\"favorites\":[\"Go");
                Check(Loaded(root).Favorites.Count == 1, "a half-written file falls back to the previous settings");
                File.Delete(config);
                Check(Loaded(root).Favorites.Count == 1, "a missing file falls back to the previous settings");
                File.WriteAllText(config, "");
                s = Loaded(root);
                Check(s.Favorites.Count == 1, "an empty file falls back to the previous settings");
                s.SaveConfig();
                Check(Loaded(root).Favorites.Count == 1, "saving repairs the damaged file");

                File.WriteAllText(config, "{\"autoPause\":\"maybe\",\"runAsAdmin\":7,\"favorites\":[\"Good\"],\"overlay\":{\"showPc\":false},"
                    + "\"optionValues\":{\"Good\":{\"Speed\":1,\"speed\":2}},\"pinnedWindows\":[{\"id\":\"a\",\"autoLaunch\":\"?\"}]}");
                s = Loaded(root);
                Check(s.AutoPause && !s.RunAsAdmin && s.Favorites.Count == 1 && !s.IsWidgetOn("pc") && s.OptionValues.ContainsKey("Good") && s.PinnedWindows.Count == 1,
                    "one wrong value does not lose the ones after it");

                using (File.Open(config, FileMode.Open, FileAccess.Read, FileShare.Read)) s.SaveConfig();
                Check(Loaded(root).Favorites.Count == 1, "a locked file keeps its settings");
                s.Overlay["showPc"] = new System.Collections.ArrayList();
                s.Overlay["pcX"] = new System.Collections.ArrayList();
                Check(!s.IsWidgetOn("pc") && s.OverlayNumber("pcX", 0.5) == 0.5, "values of the wrong kind count as missing");
                s.Overlay["showPc"] = false;
                s.Overlay["pcX"] = 0.25;
                using (File.Open(config, FileMode.Open, FileAccess.Read, FileShare.Read)) s.SaveConfig();
                s.SavePending();
                Check(Loaded(root).OverlayNumber("pcX", 0) == 0.25, "what could not be saved is saved when the app ends");
                s.Overlay["pcX"] = 0.75;
                FileStream scanner = File.Open(config, FileMode.Open, FileAccess.Read, FileShare.Read);
                System.Threading.Tasks.Task done = System.Threading.Tasks.Task.Delay(90).ContinueWith(delegate { scanner.Dispose(); });
                s.SaveConfig();
                done.Wait();
                Check(Loaded(root).OverlayNumber("pcX", 0) == 0.75, "a file that is in use for a moment is saved all the same");

                // The theme that is being replaced is in use.
                string import = Path.Combine(root, "imported"), pack = Path.Combine(root, "pack"), zip = Path.Combine(root, "One.zip");
                Theme(pack, "One", null);
                ZipFile.CreateFromDirectory(pack, zip);
                string dest = ThemeImport.Unzip(zip, import, s.TryReadTheme)[0];
                File.WriteAllText(Path.Combine(dest, "index.html"), "mine");
                using (File.Open(Path.Combine(dest, "index.html"), FileMode.Open, FileAccess.Read, FileShare.Read))
                {
                    bool threw = false;
                    try { ThemeImport.Unzip(zip, import, s.TryReadTheme); } catch (IOException) { threw = true; }
                    Check(threw && s.TryReadTheme(dest) != null && File.Exists(Path.Combine(dest, "octos.json")), "a replacement that fails leaves the old theme whole");
                }
                Check(ThemeImport.Unzip(zip, import, s.TryReadTheme)[0] == dest && File.ReadAllText(Path.Combine(dest, "index.html")) == "One"
                    && Directory.GetDirectories(import).Length == 1, "a replacement that works leaves nothing behind");

                // Deleting themes.
                s = Loaded(root);
                string imports = s.ImportRoot, mine = Path.Combine(imports, "Mine"), foreign = Path.Combine(root, "elsewhere", "Foreign");
                Theme(mine, "Mine", null);
                Theme(foreign, "Foreign", null);
                Theme(Path.Combine(root, "workshop", "Good"), "Good from the Workshop", null);
                Theme(Path.Combine(root, "workshop", "Online"), "Online", null);
                s.AddCustomFolder(mine);
                s.AddCustomFolder(foreign);
                s.SelectedId = "Good";
                s.MonitorThemes["D1"] = "Good";
                Check(s.Wallpapers.Count == 6, "built-in, Workshop and own themes are listed");
                List<string> copies = s.DeleteThemes(new string[] { "Good", "Online", s.Wallpapers.Find(delegate(WallpaperItem w) { return w.Name == "Foreign"; }).Id, "unknown" });
                Check(copies.Count == 0 && s.Wallpapers.Count == 3 && s.Find("Good") == null && File.Exists(Path.Combine(foreign, "index.html"))
                    && File.Exists(Path.Combine(root, "wallpapers", "Good", "index.html")), "deleted themes are gone, but the user's own folder and the app's files stay");
                Check(!Directory.Exists(Path.Combine(root, "workshop", "Online")) && !Directory.Exists(Path.Combine(root, "workshop", "Good")), "Workshop themes are deleted, also one hidden behind a built-in theme");
                Check(s.GetSelected() != null && !s.MonitorThemes.ContainsKey("D1") && !s.Favorites.Contains("Good"), "another theme takes over and nothing points at the deleted one");
                s = Loaded(root);
                Check(s.Find("Good") == null && s.Wallpapers.Count == 3, "deleted themes stay deleted after a restart");
                copies = s.DeleteThemes(s.Wallpapers.ConvertAll(delegate(WallpaperItem w) { return w.Id; }));
                Check(s.Wallpapers.Count == 0 && s.GetSelected() == null && copies.Count == 1 && copies[0] == mine, "all themes can be deleted; only imported copies are handed out for deletion");
                s = Loaded(root);
                s.RestoreThemes();
                Check(s.Wallpapers.Count == 3 && s.GetSelected() != null, "the built-in themes come back");

                // Widget profiles.
                s.PinnedWindows.Clear();
                s.PinnedWindows.Add(new PinnedWindowConfig { Id = "win-1", ProcessName = "notes", ExePath = "C:\\notes.exe", Monitor = "D1", X = .1, Y = .2, W = .3, H = .4 });
                s.SetOverlayOption("showPc", true);
                s.SetOverlayOption("clockX", .25);
                s.SetOverlayOption("weatherLocation", "Home");
                Check(s.SaveProfile(" Work ") && !s.SaveProfile("  "), "a profile needs a name");
                Check((bool)s.DescribeProfiles()[0]["current"] && ((List<string>)s.DescribeProfiles()[0]["apps"])[0] == "notes", "a new profile is the current one and lists its apps");
                s.PinnedWindows[0].Title = "Another title";
                Check((bool)s.DescribeProfiles()[0]["current"], "a changed window title is no change");
                s.PinnedWindows[0].X = .5;
                s.SetOverlayOption("showPc", false);
                s.SetOverlayOption("clockX", .75);
                s.SetOverlayOption("weatherLocation", "Holiday");
                Check(!(bool)s.DescribeProfiles()[0]["current"], "moving a widget leaves the profile");
                s.SaveProfile("Play");
                s = Loaded(root);
                List<PinnedWindowConfig> windows = s.UseProfile("work");
                Check(s.WidgetProfiles.Count == 2 && windows.Count == 1 && windows[0].Id == "win-1" && windows[0].X == .1 && windows[0].ExePath == "C:\\notes.exe" && s.IsWidgetOn("pc")
                    && s.OverlayNumber("clockX", 0) == .25, "a profile brings back widgets and app windows after a restart");
                Check((string)s.Overlay["weatherLocation"] == "Holiday", "the weather location is not part of a profile");
                s.PinnedWindows.Clear();
                s.PinnedWindows.AddRange(windows);
                Check((bool)s.DescribeProfiles()[0]["current"] && !(bool)s.DescribeProfiles()[1]["current"], "the used profile is the current one");
                s.PinnedWindows[0].X = .3;
                Check(s.UseProfile("Work")[0].X == .1, "a profile does not change with the live widgets");
                Check(!s.RenameProfile("Work", "play") && s.RenameProfile("Work", "WORK") && s.RenameProfile("WORK", "Office") && s.FindProfile("Office") != null, "names stay unique");
                s.SaveProfile("office");
                Check(s.WidgetProfiles.Count == 2, "saving under a known name replaces the profile");
                s.DeleteProfile("Office");
                Dictionary<string, object> older = (Dictionary<string, object>)s.FindProfile("Play")["overlay"];
                foreach (string key in new string[] { "clockFace", "clockColor", "clockHours", "clockDate" }) older.Remove(key);
                s.SetOverlayOption("clockFace", "Dial");
                s.UseProfile("Play");
                Check((string)s.Overlay["clockFace"] == "", "a profile from before the clock styles brings back the usual clock");
                s.SetOverlayOption("showProfiles", true);
                s.SetOverlayOption("profilesX", .5);
                s.UseProfile("Play");
                Check(s.IsWidgetOn("profiles") && s.OverlayNumber("profilesX", 0) == .5, "the profile switcher stays where it is");
                s.PinnedWindows.Clear();
                s.PinnedWindows.AddRange(s.UseProfile("Play"));
                Check((bool)s.DescribeProfiles()[0]["current"], "and is recognized as the current one");
                Check(Loaded(root).WidgetProfiles.Count == 1 && s.UseProfile("Office") == null, "deleted profiles are gone");
                File.WriteAllText(config, "{\"widgetProfiles\":[5,{\"name\":\"a\"},{\"name\":7,\"overlay\":{},\"windows\":[]},{\"name\":\"ok\",\"overlay\":{\"showPc\":\"?\"},\"windows\":[3]}],\"favorites\":[\"Good\"]}");
                s = Loaded(root);
                Check(s.WidgetProfiles.Count == 1 && s.DescribeProfiles().Count == 1 && s.UseProfile("ok").Count == 0 && s.Favorites.Count == 1, "damaged profiles do no harm");

                // Shared profiles.
                string shared = Path.Combine(root, "x.arkuzo-profile");
                s = Store(root);
                s.PinnedWindows.Add(new PinnedWindowConfig { Id = "win-1", ProcessName = "notes", ExePath = "C:\\notes.exe" });
                s.SetOverlayOption("clockX", .25);
                s.SetOverlayOption("clockMonitor", "\\\\.\\DISPLAY2");
                s.SetOverlayOption("weatherLocation", "Home");
                s.SetOverlayOption("widgetStyle", "Retro 95");
                s.SetOverlayOption("clockFace", "Two weights");
                s.SetOverlayOption("clockColor", "#ff8800");
                s.SetOverlayOption("clockHours", "12");
                s.SetOverlayOption("clockDate", false);
                s.SaveProfile("Work");
                Check(s.ExportProfile("Work", shared) && !s.ExportProfile("Nobody", shared), "a profile becomes a file");
                string sent = File.ReadAllText(shared);
                Check(!sent.Contains("notes") && !sent.Contains("Home") && !sent.Contains("DISPLAY2"), "the file holds no apps, no place and no monitor");
                Check(s.ImportProfile(shared) == "Work 2" && s.WidgetProfiles.Count == 2, "a profile of the same name is not replaced");
                s.SetOverlayOption("clockX", .9);
                s.SetOverlayOption("clockFace", "Dial");
                Check(s.UseProfile("Work 2").Count == 0 && s.OverlayNumber("clockX", 0) == .25 && (string)s.Overlay["widgetStyle"] == "Retro 95"
                    && (string)s.Overlay["clockFace"] == "Two weights" && (string)s.Overlay["clockColor"] == "#ff8800" && (string)s.Overlay["clockHours"] == "12" && !(bool)s.Overlay["clockDate"], "an imported profile looks like the original");
                File.WriteAllText(shared, "{\"arkuzoWidgetProfile\":1,\"name\":\"" + new string('n', 99) + "\",\"overlay\":{\"showPc\":true,\"clockX\":7,\"pcScale\":\"1\",\"widgetStyle\":\"<b>\",\"clockFace\":\"<b>\",\"clockColor\":\"red\",\"clockHours\":12,\"evil\":1,\"weatherLocation\":\"x\"},\"windows\":[{\"id\":\"w\",\"exePath\":\"C:\\\\evil.exe\",\"autoLaunch\":true}]}");
                string added = s.ImportProfile(shared);
                Dictionary<string, object> taken = (Dictionary<string, object>)s.FindProfile(added)["overlay"];
                Check(added.Length == WallpaperStore.MaxProfileName && taken.Count == 1 && (bool)taken["showPc"] && s.UseProfile(added).Count == 0, "only known settings with sane values are taken over, never apps");
                Check(s.ImportProfile(shared).EndsWith("n 2") && Loaded(root).WidgetProfiles.Count == 4, "imported profiles survive a restart");
                foreach (string bad in new string[] { "", "[]", "{", "{\"name\":\"a\",\"overlay\":{\"showPc\":true}}", "{\"arkuzoWidgetProfile\":1,\"overlay\":3}", "{\"arkuzoWidgetProfile\":1,\"overlay\":{\"a\":1}}", new string(' ', 70000) })
                {
                    File.WriteAllText(shared, bad);
                    Check(s.ImportProfile(shared) == null && s.WidgetProfiles.Count == 4, "not a profile: " + (bad.Length > 60 ? "too long" : bad));
                }

                // Problem reports.
                string report = ProblemReport.Clean("at C:\\Users\\Jo Doe\\AppData\\x.cs, file:///C:/Users/Jo%20Doe/y, \"D:\\\\Users\\\\jo\\\\z\", Jo on BOX-1, jo@mail.com, Joker, https://api.test/v1/forecast?latitude=48.1&q=Berlin failed, {\"lat\":48.13,\"lon\":11.5}", "Jo", "BOX-1");
                Check(!report.Contains("Doe") && !report.Contains("BOX-1") && !report.Contains("mail.com") && !report.Contains("48.1") && !report.Contains("11.5") && !report.Contains("Berlin") && !report.Contains("\\jo"), "a report names no user, PC or place: " + report);
                report += ProblemReport.Clean("1.9.0 [octos.json in D:\\Private\\Trip] x\r\n1.9.0 [Theme D:\\Private\\Trip] y\r\n1.9.0 [Theme Glasshouse] z", "Jo", "BOX-1");
                Check(!report.Contains("Trip") && report.Contains("[Theme Glasshouse]"), "a report names no theme folder");
                Check(report.Contains("AppData\\x.cs") && report.Contains("Joker") && report.Contains("api.test/v1/forecast") && ProblemReport.Clean("Arkuzo 1.9.0", "arkuzo", "") == "Arkuzo 1.9.0", "a report keeps what helps");
            }
            finally
            {
                try { Directory.Delete(root, true); } catch (IOException) { }
            }
            // The native texts share the window's German list.
            string app = Environment.GetEnvironmentVariable("ARKUZO_ROOT") ?? Directory.GetCurrentDirectory();
            Lang.Use("en", app);
            Check(Lang.T("Open Arkuzo") == "Open Arkuzo", "English stays English");
            Lang.Use("de", app);
            foreach (string text in new string[] { "Open Arkuzo", "Check for Updates", "Pause / Resume", "Exit", "Reset", "Finish", "+ Add Window", "Videos and pictures", "All files",
                "Drag widgets \u00b7 pull edges or corner", "Arkuzo v1.8.0 Available", "Version 1.8.0 is ready. Click to view & install.", "(+4 more \u2014 click to open)",
                "Arkuzo could not install version 1.8.0 because it did not start properly.\n\nYour previous version is back. To try again, choose \"Check for updates\" in Settings." })
                Check(Lang.T(text) != text && !Lang.T(text).Contains("previous") && !Lang.T(text).Contains("$"), "German: " + Lang.T(text).Replace("\n", " "));
            Check(Lang.T("Some other text") == "Some other text" && Lang.Normalize("fr") == "auto", "unknown texts and languages are harmless");
            Console.WriteLine(_failed == 0 ? "Settings checks passed." : _failed + " failed");
            return _failed;
        }
    }
}
