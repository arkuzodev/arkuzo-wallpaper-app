using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Reflection;

namespace Arkuzo
{
    // Widgets of the user in the store: reading, adding, rights, profiles, backup, deleting.
    internal static class OwnWidgetTest
    {
        private const BindingFlags Private = BindingFlags.NonPublic | BindingFlags.Instance;
        private static int _failed;

        private static void Set(object o, string field, object value) { o.GetType().GetField(field, Private).SetValue(o, value); }

        private static void Check(string name, object expected, object actual)
        {
            bool ok = Equals(expected, actual);
            if (!ok) _failed++;
            Console.WriteLine((ok ? "ok    " : "FAIL  ") + name + (ok ? "" : "  expected " + expected + ", got " + actual));
        }

        private static WallpaperStore Store(string root)
        {
            WallpaperStore s = new WallpaperStore();
            string data = Path.Combine(root, "data");
            Set(s, "_appDir", FindApp());
            Set(s, "_dataDir", data);
            Set(s, "_configPath", Path.Combine(data, "config.json"));
            Set(s, "_workshopRoot", Path.Combine(data, "workshop"));
            Set(s, "_builtInRoot", Path.Combine(root, "wallpapers"));
            Directory.CreateDirectory(Path.Combine(root, "wallpapers"));
            s.Load();
            return s;
        }

        private static string FindApp()
        {
            string dir = Environment.CurrentDirectory;
            while (dir != null && !File.Exists(Path.Combine(dir, "ui", "widget-example", "widget.json"))) dir = Path.GetDirectoryName(dir);
            return dir;
        }

        private static string Folder(string root, string name, string manifest)
        {
            string dir = Path.Combine(root, name);
            Directory.CreateDirectory(dir);
            File.WriteAllText(Path.Combine(dir, "widget.json"), manifest);
            File.WriteAllText(Path.Combine(dir, "index.html"), name);
            return dir;
        }

        private static string Get(WallpaperStore s, string path)
        {
            string headers;
            using (Stream body = path.StartsWith("frame/") ? OwnWidgetPages.OpenFrame(s, path.Substring(5), out headers) : OwnWidgetPages.Open(s, path, out headers)) return body == null ? null : headers + "\n" + new StreamReader(body).ReadToEnd();
        }

        private static string Fails(Action a)
        {
            try { a(); return "went through"; }
            catch (InvalidDataException) { return "refused"; }
        }

        private static int Main()
        {
            string root = Path.Combine(Path.GetTempPath(), "arkuzo-widgets-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(root);
            try { Run(root); }
            finally { try { Directory.Delete(root, true); } catch (IOException) { } }
            Console.WriteLine(_failed == 0 ? "ALL PASSED" : _failed + " failed");
            return _failed;
        }

        private static void Run(string root)
        {
            WallpaperStore s = Store(root);

            // ---------- adding ----------
            string source = Folder(root, "source", "{\"name\":\"Train Times!\",\"width\":9999,\"internet\":[\"api.example.com\",\"evil.com; script-src *\"],\"options\":{\"rows\":{\"type\":\"range\",\"value\":3},\"internet\":{\"value\":true},\"a b\":{}}}");
            OwnWidget w = s.ImportWidgets(source)[0];
            Check("named after the widget, not the folder", "train-times", w.Id);
            Check("and switched on", true, s.IsWidgetOn(w.Key));
            Check("a size stays possible", 1600, w.Width);
            Check("a site is a plain host name", "api.example.com", string.Join(" ", w.Sites));
            Check("options with reserved or odd names are left out", 1, w.Options.Count);

            string zip = Path.Combine(root, "two.zip");
            string both = Path.Combine(root, "both");
            Folder(both, "one", "{\"name\":\"One\"}");
            Folder(both, "two", "{\"name\":\"Two\"}");
            ZipFile.CreateFromDirectory(both, zip);
            Check("a .zip file is told from a theme", true, WallpaperStore.HoldsWidget(zip) && !WallpaperStore.HoldsWidget(Path.Combine(root, "wallpapers")));
            Check("two widgets in one file", 2, s.ImportWidgets(zip).Count);
            Check("widget.json itself works too", "one", s.ImportWidgets(Path.Combine(both, "one", "widget.json"))[0].Id);
            Check("no page, no widget", "refused", Fails(delegate { File.Delete(Path.Combine(both, "two", "index.html")); s.ImportWidgets(Path.Combine(both, "two")); }));
            Check("the older copy is still there", true, s.FindOwnWidget("two") != null);
            Check("nothing is left behind", 3, Directory.GetDirectories(s.WidgetRoot).Length);
            using (ZipArchive bad = ZipFile.Open(Path.Combine(root, "bad.zip"), ZipArchiveMode.Create))
            {
                using (StreamWriter t = new StreamWriter(bad.CreateEntry("widget.json").Open())) t.Write("{\"name\":\"Bad\"}");
                using (StreamWriter t = new StreamWriter(bad.CreateEntry("../../../out.txt").Open())) t.Write("x");
            }
            Check("a file that leads out of the folder", "refused", Fails(delegate { s.ImportWidgets(Path.Combine(root, "bad.zip")); }));

            // ---------- what a page may load ----------
            Check("its page", true, Get(s, "/train-times/index.html").EndsWith("source"));
            Check("no internet at first", false, Get(s, "/train-times/index.html").Contains("example.com"));
            s.AllowInternet(w, true);
            Check("then only the site it asked for", true, Get(s, "/train-times/index.html").Contains("'unsafe-eval' https://api.example.com wss://api.example.com;"));
            Folder(root, "source", "{\"name\":\"Train Times!\",\"internet\":[\"*\"]}");
            w = s.ImportWidgets(source)[0];
            Check("a new version that wants more has to ask again", false, s.WidgetMayGoOnline(w));
            foreach (string path in new[] { "/train-times/../one/index.html", "/train-times/..%5C..%5Cconfig.json", "/train-times/C:%5CWindows%5Cwin.ini", "/-/..%2F..%2Findex.html", "/-/themes.css", "/nothing/index.html", "/train-times/" })
                Check("not " + path, null, Get(s, path));
            Check("the frame around it only shows this widget", true, Get(s, "frame/one").Contains("frame-src https://widgets.arkuzo.local/one/\n"));

            // ---------- profiles ----------
            s.SaveProfile("With");
            Check("the profile is the current one", true, s.DescribeProfiles()[0]["current"]);
            Check("and names its widgets", true, ((List<string>)s.DescribeProfiles()[0]["widgets"]).Contains("own_one"));
            s.Overlay["showOwn_one"] = false;
            s.Overlay["own_one.city"] = "Berlin";
            s.SaveProfile("Without");
            s.UseProfile("With");
            Check("a profile switches it on", true, s.IsWidgetOn("own_one"));
            Dictionary<string, object> foreign = s.FindProfile("Without");
            ((Dictionary<string, object>)foreign["overlay"])["own_two.internet"] = "*";
            ((Dictionary<string, object>)foreign["overlay"]).Remove("own_one.city");
            s.UseProfile("Without");
            Check("and off", false, s.IsWidgetOn("own_one"));
            Check("its settings stay", "Berlin", s.Overlay["own_one.city"]);
            Check("a profile cannot allow internet", false, s.Overlay.ContainsKey("own_two.internet"));

            // ---------- backup, new, delete ----------
            string saved = Path.Combine(root, "saved.zip"), other = Path.Combine(root, "other");
            s.SaveWidgetData(s.FindOwnWidget("one"), "{\"n\":\"<ä>\"}");
            s.PlanBackup().Write(saved);
            s.SavePending();
            Check("what a widget saved is on the disk when Arkuzo ends", "{\"n\":\"<ä>\"}", Store(root).WidgetData("one"));
            WallpaperStore o = Store(other);
            o.PrepareRestore(saved);
            o = Store(other);
            Check("a backup brings the widgets along", 3, o.OwnWidgets.Count);
            Check("and what they saved", "{\"n\":\"<ä>\"}", o.WidgetData("one"));

            OwnWidget mine = s.NewWidget(null), next = s.NewWidget(null);
            Check("the example works", "my-widget my-widget-2", mine.Id + " " + next.Id);
            Check("clicks only for those that ask", "True False", mine.Interactive + " " + s.FindOwnWidget("one").Interactive);
            Check("and has its options", 4, mine.Options.Count);
            Check("each new one has its own place", false, Equals(s.Overlay[mine.Key + "X"], s.Overlay[next.Key + "X"]) && Equals(s.Overlay[mine.Key + "Y"], s.Overlay[next.Key + "Y"]));
            Check("deleted", true, s.DeleteWidget(next.Key) && !Directory.Exists(next.Folder) && !s.Overlay.ContainsKey("showOwn_my-widget-2"));
            Check("the one with a similar name keeps its settings", true, s.IsWidgetOn(mine.Key));
            s.SaveWidgetData(mine, "1");
            s.DeleteWidget(mine.Key);
            Check("what a deleted one saved is gone too", "", s.WidgetData(mine.Id) + Store(root).WidgetData(mine.Id));

            // ---------- ready-made ones, and what they may use of the PC ----------
            OwnWidget launcher = s.AddReadyWidget("launcher"), calendar = s.AddReadyWidget("calendar");
            Check("ready-made widgets ask for what they need", "True False False True", launcher.Apps + " " + launcher.Calendar + " " + calendar.Apps + " " + calendar.Calendar);
            Check("only the ones that come with Arkuzo", "refused", Fails(delegate { s.AddReadyWidget("..\\widget-example"); }));
            string explorer = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "explorer.exe");
            s.AddApp(launcher, explorer);
            Check("no command line, no other computer, no other file, no widget that did not ask", "refused refused refused refused",
                Fails(delegate { s.AddApp(launcher, explorer + " /e"); }) + " " + Fails(delegate { s.AddApp(launcher, "\\\\pc\\share\\a.exe"); }) + " " +
                Fails(delegate { s.AddApp(launcher, Path.Combine(launcher.Folder, "index.html")); }) + " " + Fails(delegate { s.AddApp(calendar, explorer); }));
            s.AddCalendar(calendar, "webcal://example.com/secret-1.ics");
            Check("only encrypted addresses", "refused refused", Fails(delegate { s.AddCalendar(calendar, "http://example.com/a.ics"); }) + " " + Fails(delegate { s.AddCalendar(calendar, "file:///c:/a.ics"); }));
            s.SaveRights();
            Check("kept for the next start", "1 1", Store(root).RightsOf(launcher).Apps.Count + " " + Store(root).RightsOf(calendar).Calendars.Count);
            bool told = false;
            foreach (string f in Directory.GetFiles(root, "*", SearchOption.AllDirectories)) told |= File.ReadAllText(f).Contains("secret-1");
            Check("the address of a calendar is written nowhere in plain text", false, told);
            string trimmed = CalendarFeed.Trim("BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:1\r\nDTSTART:20270101T100000Z\r\nSUMMARY:Dentist\r\nATTENDEE:mailto:someone@example.com\r\nDESCRIPTION:Private\r\nEND:VEVENT\r\nEND:VCALENDAR", new DateTime(2026, 12, 1));
            Check("a widget sees no guests and no notes", "True False False", trimmed.Contains("Dentist") + " " + trimmed.Contains("someone") + " " + trimmed.Contains("Private"));
            s.DeleteWidget(launcher.Key); s.DeleteWidget(calendar.Key);
            Check("a deleted widget keeps no rights", 0, Store(root).RightsOf(launcher).Apps.Count);

            // ---------- a program that lives in the folder of its widget ----------
            Dictionary<string, string> limit = new Dictionary<string, string> { { "widget.json", "{\"name\":\"Limit\"}" }, { "index.html", "one" }, { "stats.json", "0" } };
            s.WriteWidget("limit", limit);
            string home = Path.Combine(s.WidgetRoot, "limit"), stats = Path.Combine(home, "stats.json"), page = Path.Combine(home, "index.html");
            File.WriteAllText(stats, "123");
            File.SetLastWriteTimeUtc(stats, DateTime.UtcNow.AddMinutes(1));
            Check("data a program keeps there does not load the page again", "False True", s.RefreshOwnWidgets() + " " + s.IsWidgetData(stats));
            File.SetLastWriteTimeUtc(page, DateTime.UtcNow.AddMinutes(1));
            Check("a new page does", "True False False False", s.RefreshOwnWidgets() + " " + s.IsWidgetData(page) + " " + s.IsWidgetData(home) + " " + s.IsWidgetData(Path.Combine(s.WidgetRoot, "new.widget")));
            long stamp = s.FindOwnWidget("limit").Stamp;
            s.WriteWidget("limit", new Dictionary<string, string> { { "data.json", "[]" } });
            Check("and new data from an AI", true, s.FindOwnWidget("limit").Stamp != stamp);
            using (System.Diagnostics.Process p = System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo("ping.exe", "-n 30 127.0.0.1") { WorkingDirectory = home, UseShellExecute = false, CreateNoWindow = true }))
            using (FileStream log = new FileStream(stats, FileMode.Open, FileAccess.Write, FileShare.None))
            {
                s.WriteWidget("limit", new Dictionary<string, string> { { "index.html", "two" }, { "sub/new.js", "x" } });
                Check("it can be changed while its program runs", "two x", File.ReadAllText(page) + " " + File.ReadAllText(Path.Combine(home, "sub", "new.js")));
                Check("a file in use stops the change, and nothing is half done", "refused two", Fails(delegate { s.WriteWidget("limit", new Dictionary<string, string> { { "index.html", "three" }, { "stats.json", "9" } }); }) + " " + File.ReadAllText(page));
                p.Kill();
            }
            Check("what the program wrote stays", "123", File.ReadAllText(stats));
            s.DeleteWidget("own_limit");

            for (int n = s.OwnWidgets.Count; n < WallpaperStore.MaxOwnWidgets; n++) Folder(s.WidgetRoot, "w" + n, "{}");
            s.RefreshOwnWidgets();
            Check("one too many", "refused", Fails(delegate { s.ImportWidgets(Folder(root, "zz", "{\"name\":\"zz\"}")); }));
        }
    }
}
