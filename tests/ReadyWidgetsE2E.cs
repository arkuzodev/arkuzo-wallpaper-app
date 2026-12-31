using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

namespace Arkuzo
{
    // The widgets in ui/widget-ready and what they need: typing, starting programs, calendars. In the real WallpaperHost, not part of run.ps1.
    // The mouse of the PC is left alone, no program is started and no calendar is asked for. Pictures of each step stay in the temp folder.
    // Usage: ReadyWidgetsE2E.exe <app folder> <empty temp folder>. WebView2Loader.dll must be next to the exe. All data stays in the temp folder.
    internal static class ReadyWidgetsE2E
    {
        private const BindingFlags Private = BindingFlags.NonPublic | BindingFlags.Instance;
        private const string One = "\\\\.\\SIM1";
        private static int _failed;
        private static WallpaperStore _store;
        private static WallpaperHost _host;

        [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();

        private static object Get(object o, string field) { return o.GetType().GetField(field, Private | BindingFlags.Public).GetValue(o); }
        private static void Set(object o, string field, object value) { o.GetType().GetField(field, Private | BindingFlags.Public).SetValue(o, value); }
        private static object Call(object o, string method, params object[] args) { return o.GetType().GetMethod(method, Private).Invoke(o, args); }

        private static void Check(string name, object expected, object actual)
        {
            bool ok = Equals(expected, actual);
            if (!ok) _failed++;
            Console.WriteLine((ok ? "ok    " : "FAIL  ") + name + (ok ? "" : "  expected " + expected + ", got " + actual));
        }

        private static object Surface() { return ((IDictionary)Get(_host, "_surfaces"))[One]; }
        private static CoreWebView2 Wall() { return (CoreWebView2)Get(Surface(), "WebView"); }
        private static async Task<string> Js(string code) { return (await Wall().ExecuteScriptAsync(code)).Trim('"'); }

        private static async Task<bool> Until(string condition, int ms = 6000)
        {
            Stopwatch w = Stopwatch.StartNew();
            while (w.ElapsedMilliseconds < ms)
            {
                if (await Js("!!(" + condition + ")") == "true") return true;
                await Task.Delay(40);
            }
            return false;
        }

        private static async Task Shot(string file)
        {
            using (FileStream f = File.Create(file)) await Wall().CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, f);
        }

        private static void Mouse(string type, Point at, int wheel = 0) 
        {
            ((Timer)Get(_host, "_widgetInput")).Stop();      // it would see that the real mouse is somewhere else
            Call(_host, "SendPointer", Surface(), type, at, wheel, 0);
        }

        private static async Task Settle()
        {
            while ((bool)Get(_host, "_pointerBusy")) await Task.Delay(5);
            await Task.Delay(120);
        }

        private static async Task Drag(Point from, Point to)
        {
            Mouse("mouseMoved", from);
            Mouse("mousePressed", from);
            for (int i = 1; i <= 12; i++)
            {
                Mouse("mouseMoved", new Point(from.X + (to.X - from.X) * i / 12, from.Y + (to.Y - from.Y) * i / 12));
                await Task.Delay(15);
            }
            Mouse("mouseReleased", to);
            await Settle();
        }

        // The middle of something in a widget, in screen pixels.
        private static async Task<Point> At(string who, string part)
        {
            Rectangle box = _host.LatestWidgetBounds["own_" + who];
            string[] r = (await Js("told." + who + ".at." + part + ".concat(told." + who + ".w).join(' ')")).Split(' ');
            double scale = box.Width / double.Parse(r[2], System.Globalization.CultureInfo.InvariantCulture);
            return new Point(box.X + (int)(double.Parse(r[0], System.Globalization.CultureInfo.InvariantCulture) * scale), box.Y + (int)(double.Parse(r[1], System.Globalization.CultureInfo.InvariantCulture) * scale));
        }

        // A place inside a widget, as a share of its page.
        private static Point In(OwnWidget w, double x, double y)
        {
            Rectangle r = ((Dictionary<string, Rectangle>)Get(_host, "_widgetPages"))[w.Key];
            return new Point(r.X + (int)(x * r.Width), r.Y + (int)(y * r.Height));
        }

        private static bool Refused(Action run) { try { run(); return false; } catch (InvalidDataException) { return true; } }

        private static async Task Click(Point at)
        {
            Mouse("mouseMoved", at);
            Mouse("mousePressed", at);
            Mouse("mouseReleased", at);
            await Settle();
            await Task.Delay(150);
        }

        private static async Task Type(string what, string text)
        {
            WidgetEditor editor = (WidgetEditor)Get(_host, "_editor");
            Check(what + ": a text box is open", true, editor != null);
            if (editor == null) return;
            TextBox box = (TextBox)editor.Controls[0];
            box.SelectedText = text;
            await Task.Delay(120);
            editor.Close();
            await Task.Delay(500);
        }

        // As a page would make it up.
        private static async Task Forge(string json) { await Js("chrome.webview.postMessage(" + json + ")"); await Task.Delay(200); }

        private static void Show()
        {
            _store.RefreshOwnWidgets();
            _host.SendOverlayConfig(_store.Overlay);
        }

        // From the theme's page into a widget's frame, past the overlay.
        private static Task<string> Tell(string who, string data)
        {
            return Js("[...document.getElementById('arkuzo-global-overlay-host').shadowRoot.querySelectorAll('iframe')].find(f=>f.title==='" + who + "').contentWindow.postMessage(" + data + ",'*')");
        }

        private static async Task Run(string app, string root, Form desktop)
        {
            string theme = Path.Combine(root, "wallpapers", "Alpha"), data = Path.Combine(root, "data");
            Directory.CreateDirectory(theme);
            File.WriteAllText(Path.Combine(theme, "index.html"), "<title>Alpha</title><body style='background:linear-gradient(120deg,#16324a,#5b7f8c)'><script>window.told={};window.mine=0;for(const t of['mousemove','mousedown','wheel'])addEventListener(t,()=>mine++);addEventListener('message',e=>{if(e.data&&e.data.who)told[e.data.who]=e.data})</script>");
            Log.Folder = root;
            _store = new WallpaperStore();
            Set(_store, "_appDir", app);
            Set(_store, "_dataDir", data);
            Set(_store, "_configPath", Path.Combine(data, "config.json"));
            Set(_store, "_workshopRoot", Path.Combine(data, "workshop"));
            Set(_store, "_builtInRoot", Path.Combine(root, "wallpapers"));
            _store.SelectedId = "Alpha";
            _store.Load();
            foreach (string built in new[] { "showClock", "showPc", "showWeather", "showGpu", "showAgents", "showMusic" }) _store.Overlay[built] = false;
            MonitorLayout.Simulated = new List<MonitorArea> { new MonitorArea { Device = One, Bounds = new Rectangle(-9000, 0, 1920, 1080), Primary = true } };
            _host = new WallpaperHost(_store);
            Set(_host, "_env", await CoreWebView2Environment.CreateAsync(null, Path.Combine(root, "webview"), WallpaperHost.BrowserOptions()));
            Set(_host, "_workerW", desktop.Handle);
            typeof(WallpaperHost).GetMethod("ReadOverlayScripts", Private).Invoke(_host, null);

            List<string> started = new List<string>();
            WallpaperStore.Start = delegate(string target) { started.Add(target); };
            DateTime now = DateTime.Now;
            string day = now.ToString("yyyyMMdd"), soon = now.AddDays(1).ToString("yyyyMMdd"), late = now.AddDays(2).ToString("yyyyMMdd");
            int asked = 0;
            CalendarFeed.Answer = delegate(string url)
            {
                asked++;
                if (url.Contains("gone")) return "<html>";
                return "BEGIN:VCALENDAR\r\nX-WR-CALNAME:" + (url.Contains("work") ? "Work" : "Family") + "\r\n" + (url.Contains("work")
                    ? "BEGIN:VEVENT\r\nUID:1\r\nDTSTART;TZID=Europe/Berlin:20260105T093000\r\nDTEND;TZID=Europe/Berlin:20260105T100000\r\nRRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR\r\nSUMMARY:Standup\r\nDESCRIPTION:secret-link\r\nATTENDEE:mailto:someone@example.com\r\nEND:VEVENT\r\n"
                    : "BEGIN:VEVENT\r\nUID:2\r\nDTSTART;TZID=Europe/Berlin:" + day + "T193000\r\nDTEND;TZID=Europe/Berlin:" + day + "T230000\r\nSUMMARY:Dinner with Mia\r\nLOCATION:Trattoria Nove\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:3\r\nDTSTART;VALUE=DATE:" + soon + "\r\nDTEND;VALUE=DATE:" + late + "\r\nSUMMARY:Day off\r\nEND:VEVENT\r\n") + "END:VCALENDAR\r\n";
            };

            OwnWidget calendar = _store.AddReadyWidget("calendar"), notes = _store.AddReadyWidget("notes"), launcher = _store.AddReadyWidget("launcher");
            Check("three widgets", "Calendar, Notes, Launcher", calendar.Name + ", " + notes.Name + ", " + launcher.Name);
            Check("no second language is left in the folder", false, File.Exists(Path.Combine(notes.Folder, "widget.de.json")));
            List<WidgetApp> menu = StartApps.List();
            Console.WriteLine("      programs in the Start menu: " + menu.Count);
            foreach (WidgetApp a in menu) if (_store.RightsOf(launcher).Apps.Count < 7 && !System.Text.RegularExpressions.Regex.IsMatch(a.Name, "ninstall|Admin|Verwalt")) _store.AddApp(launcher, a.Target);
            _store.SaveRights();
            double[] at = { .03, .05, .7, .05, .7, .58 };
            int n = 0;
            foreach (OwnWidget w in new[] { calendar, notes, launcher }) { _store.Overlay[w.Key + "Scale"] = 1.5; _store.Overlay[w.Key + "X"] = at[n++]; _store.Overlay[w.Key + "Y"] = at[n++]; }
            await _host.SyncMonitorsAsync();
            Check("runs", true, await Until("document.title==='Alpha'"));
            Show();
            await Task.Delay(2500);
            await Shot(Path.Combine(root, "1-empty.png"));

            // ---------- calendar ----------
            Check("no calendar, nothing is asked for", 0, asked);
            _store.AddCalendar(calendar, "webcal://calendar.google.com/calendar/ical/a%40example.com/private-work/basic.ics");
            _store.AddCalendar(calendar, "https://calendar.google.com/calendar/ical/a%40example.com/private-home/basic.ics");
            _store.SaveRights();
            Show();
            await Task.Delay(1500);
            Check("both are asked for once", 2, asked);
            Check("their names", "Work Family", _store.RightsOf(calendar).Calendars[0].Name + " " + _store.RightsOf(calendar).Calendars[1].Name);
            await Click(In(calendar, .5, .945));
            await Type("calendar", "18:15 Kino Gr\u00f6\u00dfe");
            Check("an own entry", true, _store.WidgetData(calendar.Id).Contains("\"time\":\"18:15\",\"title\":\"Kino Gr\u00f6\u00dfe\""));
            await Shot(Path.Combine(root, "2-calendar.png"));
            string page = System.Text.Encoding.UTF8.GetString(_store.WidgetSupply(calendar, "dates.json")), files = File.ReadAllText(Path.Combine(root, "data", "widget-access.json"));
            Check("no guests and no notes reach the widget", false, page.Contains("secret-link") || page.Contains("someone@"));
            Check("the address lies nowhere in the open", false, (page + files + _store.PlanBackup().Json + File.ReadAllText(Path.Combine(root, "data", "config.json"))).Contains("private-work"));
            string sent = new System.Web.Script.Serialization.JavaScriptSerializer().Serialize(_store.DescribeOwnWidgets());
            Check("nor does a page get it", false, sent.Contains("private-work") || sent.Contains("AppsFolder"));
            _store.AddCalendar(calendar, "https://example.com/gone.ics");
            Show();
            _host.RefreshCalendars(true);
            await Task.Delay(1200);
            Check("no calendar there: it says so", "There is no calendar at this address.", CalendarFeed.ErrorOf(_store.RightsOf(calendar).Calendars[2]));
            Check("and the log is silent about the address", false, File.Exists(Path.Combine(root, "arkuzo.log")) && File.ReadAllText(Path.Combine(root, "arkuzo.log")).Contains("gone.ics"));
            await Shot(Path.Combine(root, "3-error.png"));
            _store.RightsOf(calendar).Calendars.RemoveAt(2);
            Show();
            foreach (string bad in new[] { "http://example.com/a.ics", "https://localhost/a.ics", "https://192.168.0.1/a.ics", "file:///c:/a.ics", "https://calendar.google.com/calendar/embed?src=a", "" })
            {
                string why = "";
                try { _store.AddCalendar(calendar, bad); } catch (InvalidDataException ex) { why = ex.Message; }
                Check("not an address: " + bad, true, why.Length > 0);
            }

            // ---------- notes ----------
            await Click(In(notes, .5, .5));
            await Type("notes", "Milk\r\nBread \u00e4\u00f6\u00fc");
            Check("written down", true, _store.WidgetData(notes.Id).Contains("Milk\\nBread \u00e4\u00f6\u00fc"));
            await Click(In(notes, .94, .061));
            Check("a second note", true, _store.WidgetData(notes.Id).StartsWith("{\"at\":1"));
            await Click(In(notes, .5, .5));
            await Type("notes", "Call Tom\nabout Saturday");
            await Shot(Path.Combine(root, "4-notes.png"));
            await Click(In(notes, .556, .061));
            Check("back to the first", true, _store.WidgetData(notes.Id).StartsWith("{\"at\":0") && _store.WidgetData(notes.Id).Contains("Saturday"));
            await Click(In(notes, .684, .061));
            await Click(In(notes, .812, .061));
            await Task.Delay(400);
            Check("thrown away", true, _store.WidgetData(notes.Id).StartsWith("{\"at\":0") && !_store.WidgetData(notes.Id).Contains("Saturday"));

            // ---------- launcher ----------
            string first = _store.RightsOf(launcher).Apps[0].Id, key = launcher.Key;
            await Shot(Path.Combine(root, "5-launcher.png"));
            Check("typing started nothing", 0, started.Count);
            await Task.Delay(1600);
            await Forge("{type:'ownWidgetOpen',key:'" + key + "',id:'" + first + "'}");
            Check("a made-up message without a press starts nothing", 0, started.Count);
            await Click(In(calendar, .5, .4));
            await Forge("{type:'ownWidgetOpen',key:'" + key + "',id:'" + first + "'}");
            Check("nor does a press on another widget", 0, started.Count);
            await Click(In(launcher, .15, .3));
            Check("a click starts it", 1, started.Count);
            Check("the right one", true, started.Count == 1 && started[0] == _store.RightsOf(launcher).Apps[0].Target);
            await Forge("{type:'ownWidgetOpen',key:'" + key + "',id:'" + first + "'}");
            Check("one press, one program", 1, started.Count);
            await Task.Delay(700);
            await Drag(In(launcher, .15, .3), In(launcher, .85, .3));
            await Task.Delay(500);
            Check("a drag sorts and starts nothing", true, started.Count == 1 && _store.WidgetData(launcher.Id).Length > 20 && !_store.WidgetData(launcher.Id).StartsWith("[\"" + first));
            Mouse("mouseMoved", In(launcher, .4, .3));
            await Task.Delay(500);
            await Shot(Path.Combine(root, "6-sorted.png"));
            foreach (string bad in new[] { "C:\\Windows\\System32\\drivers\\etc\\hosts", "\\\\server\\share\\a.exe", "cmd.exe /c dir", "https://example.com", "C:\\none.exe", "" })
            {
                bool refused = false;
                try { _store.AddApp(launcher, bad); } catch (InvalidDataException) { refused = true; }
                Check("no program: " + bad, true, refused);
            }
            _store.AddApp(launcher, Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "explorer.exe"));
            Check("a file on this PC", "explorer", _store.RightsOf(launcher).Apps[7].Name);
            byte[] icon = _store.WidgetSupply(launcher, _store.RightsOf(launcher).Apps[7].Id + ".png");
            using (Bitmap b = new Bitmap(new MemoryStream(icon))) Check("its picture is large and see-through", "128 0", b.Width + " " + b.GetPixel(0, 0).A);
            Check("a widget that did not ask for programs", true, Refused(delegate { _store.AddApp(notes, menu[0].Target); }));
            Check("nor for calendars", true, Refused(delegate { _store.AddCalendar(notes, "https://example.com/a.ics"); }));

            // ---------- other looks, wide and in German ----------
            _store.Overlay[calendar.Key + "W"] = 2.2;
            _store.Overlay[calendar.Key + "H"] = 1.0;
            _store.Overlay[calendar.Key + ".numbers"] = true;
            _store.Language = "de";
            Lang.Use("de", app);
            _store.Overlay[calendar.Key + ".week"] = "Sunday";
            foreach (string look in WallpaperStore.WidgetStyles)
            {
                _store.Overlay["widgetStyle"] = look;
                Show();
                await Task.Delay(600);
                await Click(In(notes, .5, .6));
                await Until("true");
                await Task.Delay(150);
                Form box = Get(_host, "_editor") as Form;
                Check("readable while typing in " + look, true, box != null && Math.Abs(box.BackColor.GetBrightness() - box.Controls[0].ForeColor.GetBrightness()) > .4);
                if (box != null) box.Close();
                await Shot(Path.Combine(root, "look-" + look.Replace(" ", "") + ".png"));
            }

            // ---------- rights end with the widget ----------
            Call(_store, "ForgetRights", launcher);
            Check("deleted: nothing left to start", 0, _store.RightsOf(launcher).Apps.Count);
            _host.Dispose();
        }

        [STAThread]
        private static int Main(string[] args)
        {
            Form desktop = new Form { FormBorderStyle = FormBorderStyle.None, ShowInTaskbar = false, StartPosition = FormStartPosition.Manual, Bounds = new Rectangle(-9000, 0, 1920, 1080) };
            desktop.Shown += async delegate
            {
                try { await Run(args[0], args[1], desktop); }
                catch (Exception ex) { Console.WriteLine("FAIL  " + ex); _failed++; }
                Application.Exit();
            };
            Application.Run(desktop);
            Console.WriteLine(_failed == 0 ? "ALL PASSED" : _failed + " failed");
            return _failed;
        }
    }
}
