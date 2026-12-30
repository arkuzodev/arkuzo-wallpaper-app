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
    // Clicks, drags, the wheel and saving for widgets with "interactive": true, in the real WallpaperHost. Not part of run.ps1.
    // The mouse of the PC is left alone: SendPointer and MouseCatcher.Handle get what the hook would hand them.
    // Usage: WidgetInputE2E.exe <app folder> <empty temp folder>. WebView2Loader.dll must be next to the exe. All data stays in the temp folder.
    internal static class WidgetInputE2E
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

        private const string Page = "<style>#b{position:absolute;right:2px;top:2px;width:14px;height:14px;padding:0}#r{position:absolute;left:10px;top:40px;width:200px;margin:0}#s{position:absolute;left:10px;top:80px;width:120px;height:60px;overflow:auto}" +
            "#s div{height:900px}#d{position:absolute;left:150px;top:80px;width:40px;height:40px;background:#fff}#b:hover{color:rgb(1,2,3)}</style><button id=b>x</button><input id=r type=range min=0 max=100 value=0><div id=s><div></div></div><div id=d></div>" +
            "<script>let s={who:'NAME',clicks:0,trusted:true,all:0,moves:0,gone:0,x:0,double:0,saved:'none',load:{}};const mid=e=>{const c=e.getBoundingClientRect();return[c.x+c.width/2,c.y+c.height/2]};" +
            "function tell(){s.w=innerWidth;s.at={b:mid(b),r:mid(r),s:mid(document.getElementById('s')),d:mid(d)};s.range=+r.value;s.top=document.getElementById('s').scrollTop;s.hover=getComputedStyle(b).color;const c=getComputedStyle(document.documentElement);s.accent=c.getPropertyValue('--accent');s.text=c.color;s.font=c.fontFamily;s.last=document.documentElement.lastElementChild.tagName;parent.postMessage(s,'*')}" +
            "for(const t of['pointerdown','pointermove','pointerup','click','wheel'])addEventListener(t,e=>{s.all++;s.trusted=s.trusted&&e.isTrusted});b.onclick=()=>s.clicks++;b.ondblclick=()=>s.double++;" +
            "d.onpointerdown=e=>{d.setPointerCapture(e.pointerId);s.drag='down'};d.onpointermove=e=>{if(e.buttons){s.moves++;s.x=e.clientX}};d.onpointerup=()=>s.drag='up';document.documentElement.onpointerleave=()=>s.gone++;" +
            "arkuzo.onSaved(v=>{s.saved=v===null?'null':v.n});addEventListener('message',e=>{if(e.data.keep)arkuzo.save({n:e.data.keep})});new octos.UserOptions().on('load',e=>{s.load[e.id]=e.value});setInterval(tell,40)</script>";

        private static void Widget(string id, string extra, string page)
        {
            string dir = Path.Combine(_store.WidgetRoot, id);
            Directory.CreateDirectory(dir);
            File.WriteAllText(Path.Combine(dir, "widget.json"), "{\"name\":\"" + id + "\",\"width\":240,\"height\":160,\"frame\":false" + extra + "}");
            File.WriteAllText(Path.Combine(dir, "index.html"), page.Replace("NAME", id));
        }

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

            Widget("play", ",\"interactive\":true,\"options\":{\"h\":{\"type\":\"heading\",\"label\":\"Part\"},\"day\":{\"type\":\"date\",\"value\":\"2027-01-31\"}}", Page);
            Widget("still", "", Page);
            foreach (string id in new[] { "play", "still" })
            {
                _store.Overlay["showOwn_" + id] = true;
                _store.Overlay["own_" + id + "X"] = id == "play" ? .2 : .6;
                _store.Overlay["own_" + id + "Y"] = .4;
                _store.Overlay["own_" + id + "Scale"] = 1.4;
            }
            _store.RefreshOwnWidgets();
            await _host.SyncMonitorsAsync();
            Check("both run", true, await Until("told.play&&told.still&&told.play.at&&told.still.at", 12000));
            Check("the pointer is looked for from the start", true, ((Timer)Get(_host, "_widgetInput")).Enabled);
            Check("nothing saved yet", "null", await Js("told.play.saved"));
            Check("a heading is no option, a date is", "{\\\"day\\\":\\\"2027-01-31\\\"}", await Js("JSON.stringify(told.play.load)"));
            await Task.Delay(400);

            IntPtr front = GetForegroundWindow();
            foreach (double zoom in new[] { 1.0, 1.5 })
            {
                string at = "at " + zoom * 100 + " %: ";
                CoreWebView2Controller c = (CoreWebView2Controller)Get(Surface(), "Controller");
                c.ShouldDetectMonitorScaleChanges = false;
                c.RasterizationScale = zoom;
                await Task.Delay(700);
                Check(at + "the page has this scale", zoom, Get(Surface(), "PixelRatio"));
                int before = int.Parse(await Js("told.play.clicks"));
                Point b = await At("play", "b");
                Mouse("mouseMoved", new Point(b.X - 1, b.Y));
                await Settle();
                Mouse("mouseMoved", b);
                await Settle();
                Check(at + "hover", "rgb(1, 2, 3)", await Js("told.play.hover"));
                Mouse("mousePressed", b);
                Mouse("mouseReleased", b);
                await Settle();
                Check(at + "a click on a button of 14 pixels", before + 1, int.Parse(await Js("told.play.clicks")));
                Call(_host, "SendLeave");
                await Settle();
                Check(at + "hover ends", false, "rgb(1, 2, 3)" == await Js("told.play.hover"));
                Mouse("mousePressed", b);
                Mouse("mouseReleased", b);
                await Settle();
                Check(at + "a click right after coming back", before + 2, int.Parse(await Js("told.play.clicks")));
                Point r = await At("play", "r"), box = await At("play", "d"), s = await At("play", "s");
                double px = _host.LatestWidgetBounds["own_play"].Width / 240.0;
                await Drag(new Point(r.X - (int)(90 * px), r.Y), r);
                Check(at + "a slider can be dragged (" + await Js("told.play.range") + ")", true, Math.Abs(int.Parse(await Js("told.play.range")) - 50) < 4);
                await Drag(box, new Point(box.X + (int)(300 * px), box.Y));
                Check(at + "a drag goes on outside the widget (" + await Js("told.play.drag+' '+told.play.moves+' moves, x '+told.play.x") + ")", true, await Js("told.play.drag==='up'&&told.play.moves>8&&told.play.x>230") == "true");
                double top = double.Parse(await Js("told.play.top"), System.Globalization.CultureInfo.InvariantCulture);
                Mouse("mouseMoved", s);
                Mouse("mouseWheel", s, -120);
                await Task.Delay(500);
                Check(at + "the wheel scrolls (" + await Js("told.play.top") + ")", true, double.Parse(await Js("told.play.top"), System.Globalization.CultureInfo.InvariantCulture) > top + 20);
                Call(_host, "SendLeave");
                await Settle();
            }
            Check("real input", "true", await Js("told.play.trusted"));
            Check("the theme behind it saw no press and no wheel", "0", await Js("mine"));
            Check("the window in front keeps the keyboard", front, GetForegroundWindow());

            Point q = await At("still", "b");
            Mouse("mouseMoved", q);
            Mouse("mousePressed", q);
            Mouse("mouseReleased", q);
            Mouse("mouseWheel", await At("still", "s"), -120);
            await Settle();
            Check("a widget that did not ask gets nothing", "0", await Js("told.still.all"));
            Check("not even when the mouse leaves another", "BODY", await Js("told.still.last"));
            Check("and has no box for the mouse", 1, ((ICollection)Call(_host, "InteractiveBoxes", new object[] { null })).Count);

            // ---------- what the hook takes ----------
            List<string> got = new List<string>();
            bool free = true;
            using (MouseCatcher m = new MouseCatcher(desktop, new[] { new Rectangle(100, 100, 50, 50) }, delegate { return free; }, delegate(string type, Point p, int w, int side) { got.Add(type + " " + p.X + " " + w + " " + side); }))
            {
                m.Boxes = new[] { new Rectangle(90000, 90000, 50, 50) };
                Check("the hook can be set", true, m.Works);
                m.Boxes = new Rectangle[0];
                await Task.Delay(50);
                got.Clear();
                Point on = new Point(90010, 90010), off = new Point(80000, 80000);
                m.Boxes = new[] { new Rectangle(90000, 90000, 50, 50) };
                Check("moves go on to Windows", false, m.Handle(0x200, on, 0) || m.Handle(0x200, off, 0));
                Check("a press beside a widget is Explorer's", false, m.Handle(0x201, off, 0) || m.Handle(0x202, off, 0));
                Check("a press on it is not", true, m.Handle(0x201, on, 0));
                Check("nor its release, wherever", true, m.Handle(0x202, off, 0));
                Check("the right button is Explorer's", false, m.Handle(0x204, on, 0) || m.Handle(0x205, on, 0));
                m.Handle(0x201, on, 0);
                Check("a press after a lost release", true, m.Handle(0x201, on, 0) && m.Handle(0x202, on, 0) && !m.Handle(0x202, on, 0));
                Check("the wheel", true, m.Handle(0x20A, on, -120) && m.Handle(0x20E, on, 120) && !m.Handle(0x20A, off, 120));
                free = false;
                Check("under a window nothing is taken", false, m.Handle(0x201, on, 0) || m.Handle(0x202, on, 0) || m.Handle(0x20A, on, 120));
                await Task.Delay(100);
                got.RemoveAll(delegate(string g) { return g.StartsWith("mouseMoved"); });
                Check("and all of it is told", "mousePressed 90010 0 0, mouseReleased 80000 0 0, mousePressed 90010 0 0, mouseReleased 90010 0 0, mousePressed 90010 0 0, mouseReleased 90010 0 0, mouseWheel 90010 -120 0, mouseWheel 90010 0 120", string.Join(", ", got));
            }

            // ---------- saving ----------
            string file = Path.Combine(data, "widget-data", "play.json");
            _store.SaveProfile("Before");
            await Tell("play", "{keep:'first'}");
            await Tell("play", "{keep:'second'}");
            await Task.Delay(1800);
            Check("saved in a file of its own", "{\"n\":\"second\"}", File.Exists(file) ? File.ReadAllText(file) : "none");
            Check("and not among the settings", false, File.ReadAllText(Path.Combine(data, "config.json")).Contains("second"));
            Check("the widget was not loaded again for it", "null", await Js("told.play.saved"));
            _store.UseProfile("Before");
            Widget("play", ",\"interactive\":true,\"version\":\"2\"", Page);
            await Js("delete told.play");
            Show();
            Check("a new version gets what the old one saved", true, await Until("told.play&&told.play.saved==='second'"));
            await Js("window.chrome.webview.postMessage({type:'ownWidgetSave',key:'own_nobody',json:'1'});window.chrome.webview.postMessage({type:'ownWidgetSave',key:'own_play',json:'x'.repeat(70000)})");
            await Task.Delay(1500);
            Check("too much, or for nobody, is not kept", "1 {\"n\":\"second\"}", Directory.GetFiles(Path.GetDirectoryName(file)).Length + " " + File.ReadAllText(file));

            // ---------- the look of one widget ----------
            string accent = await Js("told.play.accent"), font = await Js("told.play.font");
            _store.Overlay["own_playAccent"] = "#ff0044";
            _store.Overlay["own_playText"] = "#00ff88";
            Show();
            await Task.Delay(300);
            Check("own colors only when switched on", accent, await Js("told.play.accent"));
            _store.Overlay["own_playColors"] = true;
            _store.Overlay["own_playFont"] = "Georgia";
            _store.Overlay["own_playOpacity"] = 50;
            Show();
            Check("own colors", true, await Until("told.play.accent==='#ff0044'&&told.play.text==='rgb(0, 255, 136)'"));
            Check("own font", true, (await Js("told.play.font")).StartsWith("Georgia"));
            Check("the other widget keeps the look", accent + font, await Js("told.still.accent+told.still.font"));
            _store.Overlay["own_playCard"] = "With card";
            Show();
            Check("a card for a widget without one", true, await Until("(c=>c&&getComputedStyle(c).opacity==='0.5')(document.getElementById('arkuzo-global-overlay-host').shadowRoot.querySelector('.ov-own.ov-card.clicks'))"));

            // ---------- the example ----------
            foreach (string id in new[] { "play", "still" }) _store.Overlay["showOwn_" + id] = false;
            OwnWidget list = _store.NewWidget("My list");
            _store.Overlay[list.Key + "X"] = .4;
            _store.Overlay[list.Key + "Y"] = .4;
            _store.Overlay[list.Key + "Scale"] = 1.8;
            Show();
            await Task.Delay(1500);
            Rectangle at2 = _host.LatestWidgetBounds[list.Key];
            Console.WriteLine("      example at " + at2);
            await Shot(Path.Combine(root, "example-1.png"));
            double k = at2.Height / 220.0;
            Point first = new Point(at2.X + at2.Width / 2, at2.Y + (int)(80 * k)), third = new Point(first.X, first.Y + (int)(66 * k));
            await Drag(third, new Point(third.X, third.Y - (int)(70 * k)));
            await Task.Delay(1500);
            Console.WriteLine("      " + _store.WidgetData(list.Id));
            Check("the example: a task dragged to the top", true, _store.WidgetData(list.Id).StartsWith("{\"order\":[\"Write your own in Arkuzo\""));
            Mouse("mouseMoved", first);
            Mouse("mousePressed", first);
            Mouse("mouseReleased", first);
            await Task.Delay(1500);
            await Shot(Path.Combine(root, "example-2.png"));
            Check("and ticked off", true, _store.WidgetData(list.Id).Contains("\"done\":[\"Write your own in Arkuzo\"]"));

            // ---------- paused, and the end ----------
            int queued = ((ICollection)Get(_host, "_pointerQueue")).Count;
            _host.SetPaused(true);
            await Task.Delay(300);
            Check("paused: no widget takes the mouse", 0, ((ICollection)Call(_host, "InteractiveBoxes", new object[] { null })).Count + queued);
            Check("and nobody looks at the pointer", false, ((Timer)Get(_host, "_widgetInput")).Enabled);
            _host.SetPaused(false);
            await Task.Delay(300);
            Check("and again afterwards", true, ((Timer)Get(_host, "_widgetInput")).Enabled);
            // Another theme: the old page goes, the new one brings the widgets back.
            string beta = Path.Combine(root, "wallpapers", "Beta");
            Directory.CreateDirectory(beta);
            File.WriteAllText(Path.Combine(beta, "index.html"), "<title>Beta</title>");
            ((Timer)Get(_host, "_widgetInput")).Stop();
            _store.RefreshWallpapers();
            _store.SelectedId = "Beta";
            _host.ShowThemes(new string[0], false);
            Check("another theme", true, await Until("document.title==='Beta'&&document.getElementById('arkuzo-global-overlay-host')", 10000));
            await Task.Delay(1500);
            Check("the pointer is looked for there too", true, ((Timer)Get(_host, "_widgetInput")).Enabled);
            BackupPlan backup = _store.PlanBackup();
            Check("a backup has what widgets saved", true, backup.Json.Contains("second"));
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
