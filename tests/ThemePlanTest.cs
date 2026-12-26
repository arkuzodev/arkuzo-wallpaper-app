using System;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using System.Windows.Forms;

namespace Arkuzo
{
    // Which theme each monitor shows, and theme rotation with a clock and dice that the test controls.
    internal static class ThemePlanTest
    {
        private static int _failed;
        private static string _root;
        private static DateTime _now;
        private static bool _visible = true;
        private static int _switches;

        private static void Check(string name, object expected, object actual)
        {
            bool ok = Equals(expected, actual);
            if (!ok) _failed++;
            Console.WriteLine((ok ? "ok    " : "FAIL  ") + name + (ok ? "" : "  expected " + expected + ", got " + actual));
        }

        private static void Theme(string name)
        {
            string dir = Path.Combine(_root, "wallpapers", name);
            Directory.CreateDirectory(dir);
            File.WriteAllText(Path.Combine(dir, "index.html"), name);
        }

        private static void Set(object o, string field, object value)
        {
            o.GetType().GetField(field, BindingFlags.NonPublic | BindingFlags.Instance).SetValue(o, value);
        }

        // Never the real settings: every path points into the temp folder before anything is read or saved.
        private static WallpaperStore Open()
        {
            WallpaperStore s = new WallpaperStore();
            Set(s, "_dataDir", _root);
            Set(s, "_configPath", Path.Combine(_root, "config.json"));
            Set(s, "_workshopRoot", Path.Combine(_root, "workshop"));
            Set(s, "_builtInRoot", Path.Combine(_root, "wallpapers"));
            s.Load();
            return s;
        }

        private static WallpaperStore OpenWith(string config)
        {
            File.WriteAllText(Path.Combine(_root, "config.json"), config);
            return Open();
        }

        private static ThemeRotation Rotate(WallpaperStore s)
        {
            ThemeRotation r = new ThemeRotation(s, new Form(), delegate { return _visible; }, delegate { _switches++; });
            r.UtcNow = delegate { return _now; };
            r.Zone = delegate { return TimeZoneInfo.FindSystemTimeZoneById("W. Europe Standard Time"); };
            r.Pick = delegate { return 0; };
            return r;
        }

        private static Dictionary<string, object> Map(params object[] pairs)
        {
            Dictionary<string, object> d = new Dictionary<string, object>();
            for (int i = 0; i < pairs.Length; i += 2) d[(string)pairs[i]] = pairs[i + 1];
            return d;
        }

        private static DateTime Utc(int month, int day, int hour, int minute)
        {
            return new DateTime(2026, month, day, hour, minute, 0, DateTimeKind.Utc);
        }

        private static void Selection()
        {
            WallpaperStore s = OpenWith("{\"selectedId\":\"B\"}");
            Check("old config: no own themes", 0, s.MonitorThemes.Count);
            Check("old config: rotation is off", "off", s.Rotation.Mode);
            Check("a monitor follows the default", "B", s.GetForMonitor("\\\\.\\DISPLAY1").Id);

            s.SetMonitorTheme("\\\\.\\DISPLAY2", "C");
            s = Open();
            Check("own theme survives a restart", "C", s.GetForMonitor("\\\\.\\display2").Id);
            Check("the other monitor is untouched", "B", s.GetForMonitor("\\\\.\\DISPLAY1").Id);
            s.SetMonitorEnabled("\\\\.\\DISPLAY2", false);
            s.SetMonitorEnabled("\\\\.\\DISPLAY2", true);
            Check("a disabled monitor keeps its theme", "C", s.GetForMonitor("\\\\.\\DISPLAY2").Id);
            Check("a renamed monitor follows the default", "B", s.GetForMonitor("\\\\.\\DISPLAY3").Id);

            string folder = Path.Combine(_root, "wallpapers", "C");
            Directory.Move(folder, folder + "-away");
            Directory.Move(folder + "-away", Path.Combine(_root, "C-away"));
            s.RefreshWallpapers();
            Check("a missing theme falls back to the default", "B", s.GetForMonitor("\\\\.\\DISPLAY2").Id);
            Check("and is not an own theme", null, s.GetOwnTheme("\\\\.\\DISPLAY2"));
            Directory.Move(Path.Combine(_root, "C-away"), folder);
            s.RefreshWallpapers();
            Check("a theme that comes back is shown again", "C", s.GetForMonitor("\\\\.\\DISPLAY2").Id);
            s.ForgetTheme("C");
            Check("removing one of two copies keeps the choice", "C", s.GetForMonitor("\\\\.\\DISPLAY2").Id);
            s.Wallpapers.Remove(s.Find("C"));
            s.ForgetTheme("C");
            Check("removing the theme forgets the choice", 0, Open().MonitorThemes.Count);

            s.SetMonitorTheme("\\\\.\\DISPLAY2", "B");
            s.SetMonitorTheme("\\\\.\\DISPLAY2", null);
            Check("same as the others", null, s.GetOwnTheme("\\\\.\\DISPLAY2"));
            Check("no device name", "B", s.GetForMonitor(null).Id);

            s = OpenWith("{\"selectedId\":\"B\",\"favorites\":[\"A\"],\"monitorThemes\":{\"X\":\"Gone\",\"Y\":5,\"Z\":{\"a\":1},\"\":\"A\",\"OK\":\"A\"},\"rotation\":{\"mode\":\"bogus\",\"minutes\":\"x\",\"dayAt\":\"99:99\",\"due\":[1],\"shuffle\":\"maybe\",\"dayTheme\":7}}");
            Check("broken entries are skipped", "OK,X", string.Join(",", new SortedSet<string>(s.MonitorThemes.Keys)));
            Check("an unknown theme shows the default", "B", s.GetForMonitor("X").Id);
            Check("broken rotation keeps the defaults", "off 60 07:00:00", s.Rotation.Mode + " " + s.Rotation.Minutes + " " + s.Rotation.DayAt);
            Check("broken rotation loses nothing else", "A", s.Favorites[0]);
            s = OpenWith("{\"selectedId\":\"B\",\"monitorThemes\":[1],\"rotation\":\"x\"}");
            Check("wrong types are ignored", "B", s.GetForMonitor("X").Id);
        }

        private static void Interval()
        {
            WallpaperStore s = OpenWith("{\"selectedId\":\"A\"}");
            _now = Utc(6, 1, 8, 0);
            _switches = 0;
            using (ThemeRotation r = Rotate(s))
            {
                r.Start();
                Check("off: no timer", null, r.WaitMs);
                r.Configure(Map("mode", "interval", "minutes", 30));
                Check("turning it on changes nothing yet", "A", s.SelectedId);
                Check("one timer for the next change", 30 * 60000, r.WaitMs);
                _now = _now.AddMinutes(10);
                r.Check();
                Check("asking early changes nothing", "A 1200000", s.SelectedId + " " + r.WaitMs);
                _now = _now.AddMinutes(20);
                r.Check();
                Check("due: next in order", "B", s.SelectedId);
                _now = _now.AddMinutes(30);
                r.Check();
                _now = _now.AddMinutes(30);
                r.Check();
                Check("the order starts over", "A", s.SelectedId);

                _visible = false;
                _switches = 0;
                _now = _now.AddMinutes(30);
                r.Check();
                Check("covered: no change and no timer", "A ", s.SelectedId + " " + r.WaitMs);
                _now = _now.AddHours(9);
                _visible = true;
                r.Check();
                r.Check();
                Check("visible again: exactly one change", "B 1", s.SelectedId + " " + _switches);
                Check("and a full interval from now", 30 * 60000, r.WaitMs);

                _visible = false;
                _now = _now.AddMinutes(31);
                r.Check();
                s.SelectedId = "C";
                r.ManualChange();
                _visible = true;
                r.Check();
                Check("a choice by hand replaces a waiting change", "C", s.SelectedId);
                Check("and restarts the interval", 30 * 60000, r.WaitMs);

                _now = _now.AddDays(-40);
                r.Check();
                Check("clock set back: at most one interval", 30 * 60000, r.WaitMs);

                r.Configure(Map("shuffle", true));
                Check("other settings keep the running interval", 30 * 60000, r.WaitMs);
                List<string> seen = new List<string>();
                Random dice = new Random(1);
                r.Pick = dice.Next;
                bool repeated = false;
                for (int i = 0; i < 60; i++)
                {
                    string before = s.SelectedId;
                    _now = _now.AddMinutes(30);
                    r.Check();
                    repeated |= before == s.SelectedId;
                    if (!seen.Contains(s.SelectedId)) seen.Add(s.SelectedId);
                }
                Check("shuffle never repeats and reaches every theme", "False 3", repeated + " " + seen.Count);

                s.Favorites.Clear();
                r.Configure(Map("favorites", true));
                Check("no favorites: the page is told", true, r.Problem().Contains("favorites"));
                s.Favorites.AddRange(new[] { "Gone", "A" });
                Check("a missing favorite does not count", true, r.Problem().Length > 0);
                s.SelectedId = "B";
                _now = _now.AddMinutes(30);
                r.Check();
                Check("fewer than two: stays", "B", s.SelectedId);
                s.Favorites.Add("c");
                Check("two favorites are enough", "", r.Problem());
                r.Configure(Map("shuffle", false));
                _now = _now.AddMinutes(30);
                r.Check();
                Check("favorites follow from a theme outside the list", "C", s.SelectedId);
                _now = _now.AddMinutes(30);
                r.Check();
                Check("only favorites", "A", s.SelectedId);
                r.Configure(Map("minutes", 99999999));
                Check("very long intervals are capped", 7 * 24 * 60, s.Rotation.Minutes);
                r.Configure(Map("minutes", 60));
            }

            _now = _now.AddMinutes(20);
            s = Open();
            using (ThemeRotation r = Rotate(s))
            {
                r.Start();
                Check("restart continues the interval", "A 2400000", s.SelectedId + " " + r.WaitMs);
            }
            _now = _now.AddHours(12);
            s = Open();
            using (ThemeRotation r = Rotate(s))
            {
                r.Start();
                Check("a change missed while closed waits ten minutes", "A 600000", s.SelectedId + " " + r.WaitMs);
                _now = _now.AddMinutes(10);
                r.Check();
                Check("and then comes", "C", s.SelectedId);
            }
        }

        private static void Sun()
        {
            const string berlin = "{\"name\":\"Berlin\",\"lat\":52.52,\"lon\":13.4}";
            WallpaperStore s = OpenWith("{\"selectedId\":\"C\"}");
            _visible = true;
            _now = Utc(12, 21, 6, 30);      // 7:30 in Berlin: day by the clock, still dark outside
            using (ThemeRotation r = Rotate(s))
            {
                r.Start();
                r.Configure(Map("mode", "daynight", "dayTheme", "A", "nightTheme", "B", "sun", true));
                Check("without a city the fixed times count, and the page is told", "A True", s.SelectedId + " " + r.Problem().Contains("city"));
                Check("no times to show", null, r.SunToday());
                s.Overlay["weatherLocation"] = berlin;
                r.Check();
                Check("a city: still night", "B ", s.SelectedId + " " + r.Problem());
                string[] today = r.SunToday();
                Check("winter in Berlin", "08:1 15:5", today[0].Substring(0, 4) + " " + today[1].Substring(0, 4));
                _now = Utc(12, 21, 7, 30);
                r.Check();
                Check("the sun is up", "A", s.SelectedId);
                _now = Utc(12, 21, 15, 10);
                r.Check();
                Check("and down", "B", s.SelectedId);
                _now = Utc(6, 21, 12, 0);
                Check("summer in Berlin", "04:4 21:3", r.SunToday()[0].Substring(0, 4) + " " + r.SunToday()[1].Substring(0, 4));
                r.Configure(Map("dayAt", "08:00", "nightAt", "08:00"));
                Check("equal fixed times do not matter then", "", r.Problem());
                foreach (string place in new[] { "[78.2,15.6]", "[-77.8,166.7]", "[90,0]", "[0,180]", "[0,-180]", "[-33.9,151.2]" })
                {
                    string[] at = place.Trim('[', ']').Split(',');
                    s.Overlay["weatherLocation"] = "{\"lat\":" + at[0] + ",\"lon\":" + at[1] + "}";
                    int changes = 0;
                    string before = null;
                    for (int h = 0; h <= 48; h++)
                    {
                        _now = Utc(6, 20, 0, 0).AddHours(h);
                        r.Check();
                        if (before != null && before != s.SelectedId) changes++;
                        before = s.SelectedId;
                    }
                    Check("one day and one night a day at " + place, 4, changes);
                }
                foreach (string broken in new[] { "x", "[]", "{}", "{\"lat\":\"a\",\"lon\":1}", "{\"lat\":99,\"lon\":1}", "null" })
                {
                    s.Overlay["weatherLocation"] = broken;
                    Check("no city: " + broken, true, r.SunToday() == null);
                }

                r.Toggle();
                Check("the tray turns it off", "off", s.Rotation.Mode);
                s.SaveConfig();
            }
            s = Open();
            Check("sun survives a restart", true, s.Rotation.Sun);
            using (ThemeRotation r = Rotate(s))
            {
                r.Toggle();
                Check("and on again as it was, also after a restart", "daynight", s.Rotation.Mode);
                r.Configure(Map("mode", "off"));
                s.SelectedId = "A";
                Check("next theme works without rotation", "B", r.NextTheme());
            }
            s = OpenWith("{}");
            using (ThemeRotation r = Rotate(s)) { r.Toggle(); Check("never used: an interval", "interval", s.Rotation.Mode); }
        }

        private static void DayNight()
        {
            WallpaperStore s = OpenWith("{\"selectedId\":\"C\"}");
            _visible = true;
            _switches = 0;
            _now = Utc(7, 1, 10, 0);        // 12:00 in Berlin
            using (ThemeRotation r = Rotate(s))
            {
                r.Start();
                r.Configure(Map("mode", "daynight"));
                Check("no themes chosen: the page is told, nothing changes", "C True", s.SelectedId + " " + (r.Problem().Length > 0));
                r.Configure(Map("dayTheme", "A"));
                r.Configure(Map("nightTheme", "B"));
                Check("day theme right away", "A", s.SelectedId);
                Check("timer until 19:00 local time", 7 * 3600000, r.WaitMs);
                s.SelectedId = "C";
                r.ManualChange();
                _now = Utc(7, 1, 14, 0);
                r.Check();
                r.Configure(Map("nightAt", "20:00"));
                Check("a choice by hand holds, also when the night moves", "C", s.SelectedId);
                r.Configure(Map("dayTheme", "B"));
                Check("a new day theme is shown", "B", s.SelectedId);
                r.Configure(Map("dayTheme", "A", "nightAt", "19:00"));

                _visible = false;
                _now = Utc(7, 1, 17, 0);
                r.Check();
                Check("covered at nightfall: waits", "A ", s.SelectedId + " " + r.WaitMs);
                _switches = 0;
                _now = Utc(7, 2, 6, 0);
                _visible = true;
                r.Check();
                Check("next seen by day: nothing to load", "A 0", s.SelectedId + " " + _switches);
                _now = Utc(7, 2, 23, 0);
                r.Check();
                Check("after midnight it is still night", "B", s.SelectedId);
                Check("until 7:00", 6 * 3600000, r.WaitMs);

                s.SelectedId = "C";
                r.ManualChange();
                s.SaveConfig();
            }
            _visible = false;
            s = Open();
            using (ThemeRotation r = Rotate(s))
            {
                r.Start();
                Check("a choice by hand survives a restart", "C", s.SelectedId);
            }
            _now = Utc(7, 3, 8, 0);
            s = Open();
            using (ThemeRotation r = Rotate(s))
            {
                r.Start();
                Check("started by day after a night: day theme before the first load", "A", s.SelectedId);
                _visible = true;

                r.Zone = delegate { return TimeZoneInfo.FindSystemTimeZoneById("Tokyo Standard Time"); };
                _now = Utc(7, 3, 11, 0);    // 13:00 in Berlin, 20:00 in Tokyo
                r.Check();
                Check("another time zone counts at once", "B", s.SelectedId);
                r.Zone = delegate { return TimeZoneInfo.FindSystemTimeZoneById("W. Europe Standard Time"); };

                // Summer time begins on March 29, 2026: 2:00 to 3:00 does not exist.
                r.Configure(Map("dayAt", "02:30", "nightAt", "19:00"));
                _now = Utc(3, 28, 20, 0);
                r.Check();
                Check("night before the change", "B 18000000", s.SelectedId + " " + r.WaitMs);
                _now = Utc(3, 29, 1, 0);
                r.Check();
                Check("a skipped time begins at 3:00", "A", s.SelectedId);
                Check("that day is an hour shorter", 16 * 3600000, r.WaitMs);
                // Summer time ends on October 25, 2026: 2:30 exists twice, one change.
                _now = Utc(10, 24, 20, 0);
                r.Check();
                _switches = 0;
                foreach (int minutes in new[] { 0, 30, 60, 90, 120 }) { _now = Utc(10, 25, 0, 0).AddMinutes(minutes); r.Check(); }
                Check("a time that exists twice changes once", "A 1", s.SelectedId + " " + _switches);

                string night = Path.Combine(_root, "wallpapers", "B");
                Directory.Move(night, Path.Combine(_root, "B-away"));
                _now = Utc(10, 25, 19, 0);
                r.Check();
                Check("night theme deleted while the window is closed: stays", "A True", s.SelectedId + " " + (r.WaitMs > 0));
                Directory.Move(Path.Combine(_root, "B-away"), night);
                r.Check();
                Check("and comes when it is back", "B", s.SelectedId);

                r.Configure(Map("dayAt", "19:00"));
                Check("equal times: the page is told", "Choose two different times.", r.Problem());
                r.Configure(Map("dayAt", "07:00", "nightTheme", "A"));
                Check("equal themes: the page is told", true, r.Problem().Length > 0);
                r.Configure(Map("mode", "off"));
                Check("off again: no timer", null, r.WaitMs);
            }
        }

        [STAThread]
        private static int Main()
        {
            _root = Path.Combine(Path.GetTempPath(), "arkuzo-plan-" + Guid.NewGuid().ToString("N"));
            try
            {
                Theme("A");
                Theme("B");
                Theme("C");
                Selection();
                Interval();
                DayNight();
                Sun();
            }
            finally
            {
                Directory.Delete(_root, true);
            }
            Console.WriteLine(_failed == 0 ? "ALL PASSED" : _failed + " FAILED");
            return _failed;
        }
    }
}
