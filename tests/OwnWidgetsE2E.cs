using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

namespace Arkuzo
{
    // Widgets of the user in the real WallpaperHost, one of them hostile. Not part of run.ps1.
    // Usage: OwnWidgetsE2E.exe <app folder> <empty temp folder>. WebView2Loader.dll must be next to the exe. All data stays in the temp folder.
    internal static class OwnWidgetsE2E
    {
        private const BindingFlags Private = BindingFlags.NonPublic | BindingFlags.Instance;
        private const string One = "\\\\.\\SIM1";
        private static int _failed, _hits;
        private static WallpaperStore _store;
        private static WallpaperHost _host;

        private static object Get(object o, string field) { return o.GetType().GetField(field, Private | BindingFlags.Public).GetValue(o); }
        private static void Set(object o, string field, object value) { o.GetType().GetField(field, Private).SetValue(o, value); }

        private static void Check(string name, object expected, object actual)
        {
            bool ok = Equals(expected, actual);
            if (!ok) _failed++;
            Console.WriteLine((ok ? "ok    " : "FAIL  ") + name + (ok ? "" : "  expected " + expected + ", got " + actual));
        }

        private static CoreWebView2 Wall() { return (CoreWebView2)Get(((IDictionary)Get(_host, "_surfaces"))[One], "WebView"); }
        private static async Task<string> Js(string code) { return (await Wall().ExecuteScriptAsync(code)).Trim('"'); }

        private static async Task<bool> Until(string condition, int ms = 8000)
        {
            Stopwatch w = Stopwatch.StartNew();
            while (w.ElapsedMilliseconds < ms)
            {
                if (await Js("!!(" + condition + ")") == "true") return true;
                await Task.Delay(50);
            }
            return false;
        }

        private static void Widget(string id, string manifest, string page)
        {
            string dir = Path.Combine(_store.WidgetRoot, id);
            Directory.CreateDirectory(dir);
            File.WriteAllText(Path.Combine(dir, "widget.json"), manifest);
            File.WriteAllText(Path.Combine(dir, "index.html"), page);
        }

        private static void Show()
        {
            _store.RefreshOwnWidgets();
            _host.SendOverlayConfig(_store.Overlay);
        }

        private static async void Listen(TcpListener outside, int n)
        {
            while (true)
            {
                using (TcpClient c = await outside.AcceptTcpClientAsync())
                {
                    Task<string> line = new StreamReader(c.GetStream()).ReadLineAsync();
                    await Task.WhenAny(line, Task.Delay(1000));
                    if (line.Status == TaskStatus.RanToCompletion && !string.IsNullOrEmpty(line.Result)) _hits++;
                    Console.WriteLine("      visit to 127.0.0." + n + ": " + (line.Status == TaskStatus.RanToCompletion ? line.Result : "connected, asked for nothing"));
                }
            }
        }

        private static async Task Shot(string file)
        {
            using (FileStream f = File.Create(file)) await Wall().CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, f);
        }

        private static async Task Run(string app, string root, Form desktop)
        {
            string theme = Path.Combine(root, "wallpapers", "Alpha"), data = Path.Combine(root, "data");
            Directory.CreateDirectory(theme);
            File.WriteAllText(Path.Combine(theme, "index.html"), "<title>Alpha</title><body style='background:linear-gradient(120deg,#16324a,#5b7f8c)'><script>window.told={};addEventListener('message',e=>{if(e.data&&e.data.who)told[e.data.who]=e.data})</script>");
            Log.Folder = root;
            _store = new WallpaperStore();
            Set(_store, "_appDir", app);
            Set(_store, "_dataDir", data);
            Set(_store, "_configPath", Path.Combine(data, "config.json"));
            Set(_store, "_workshopRoot", Path.Combine(data, "workshop"));
            Set(_store, "_builtInRoot", Path.Combine(root, "wallpapers"));
            _store.SelectedId = "Alpha";
            _store.Load();
            MonitorLayout.Simulated = new List<MonitorArea> { new MonitorArea { Device = One, Bounds = new Rectangle(-9000, 0, 1920, 1080), Primary = true } };
            _host = new WallpaperHost(_store);
            Set(_host, "_env", await CoreWebView2Environment.CreateAsync(null, Path.Combine(root, "webview"), WallpaperHost.BrowserOptions()));
            Set(_host, "_workerW", desktop.Handle);
            typeof(WallpaperHost).GetMethod("ReadOverlayScripts", Private).Invoke(_host, null);

            // Anything that gets out of a widget ends up here.
            // Every way out has an address of its own (127.0.0.1 to 127.0.0.12), so a visit tells where it came from.
            int port = 0;
            for (int n = 1; n <= 12; n++)
            {
                TcpListener outside = new TcpListener(IPAddress.Parse("127.0.0." + n), port);
                outside.Start();
                port = ((IPEndPoint)outside.LocalEndpoint).Port;
                Listen(outside, n);
            }

            await _host.SyncMonitorsAsync();
            Check("the wallpaper runs", true, await Until("document.title==='Alpha' && document.getElementById('arkuzo-global-overlay-host')"));

            // ---------- a good one, added while the wallpaper runs ----------
            Widget("moon", "{\"name\":\"Moon\",\"width\":300,\"height\":180,\"pc\":true,\"options\":{\"size\":{\"type\":\"range\",\"min\":0,\"max\":9,\"value\":4}}}",
                "<link rel=stylesheet href=a.css><h2 id=t>Moon phase</h2><p id=p>waiting</p><script src=a.js></script>");
            File.WriteAllText(Path.Combine(_store.WidgetRoot, "moon", "a.css"), "h2{margin:0;color:var(--accent)}");
            File.WriteAllText(Path.Combine(_store.WidgetRoot, "moon", "a.js"), "let s={who:'moon',ticks:0,frames:0,size:[]};const o=new octos.UserOptions();o.on('load',e=>s.size.push(e.value));o.on('change',e=>s.size.push(e.value));" +
                "arkuzo.onTelemetry(d=>{s.cpu=d.cpu;p.textContent='CPU '+d.cpu});setInterval(()=>{s.ticks++;s.w=innerWidth;s.h=innerHeight;s.color=getComputedStyle(t).color;s.style=document.documentElement.dataset.style;parent.postMessage(s,'*')},50);(function f(){s.frames++;requestAnimationFrame(f)})();" +
                "fetch('widget.json').then(r=>r.json()).then(j=>s.own=j.name)");
            _store.Overlay["showOwn_moon"] = true;
            _store.Overlay["showPc"] = false;
            Show();
            Check("a new widget appears without loading the theme again", true, await Until("told.moon && told.moon.own==='Moon'"));
            Check("it gets its option", true, await Until("told.moon.size[0]===4"));
            _store.Overlay["own_moon.size"] = 7;
            Show();
            Check("and a change", true, await Until("told.moon.size.includes(7)"));
            _host.SendTelemetryJson("{\"cpu\":42}");
            Check("and the PC readings", true, await Until("told.moon.cpu===42"));
            Check("and the look", "obsidian-glass", await Js("told.moon.style"));
            Check("and is reported for Arrange", true, _host.LatestWidgetBounds.ContainsKey("own_moon") && _host.WidgetUnits["own_moon"] > 200);
            Console.WriteLine("      page " + await Js("told.moon.w+'x'+told.moon.h") + ", on the desktop " + (_host.LatestWidgetBounds.ContainsKey("own_moon") ? _host.LatestWidgetBounds["own_moon"].ToString() : "nowhere"));
            await Shot(Path.Combine(root, "moon.png"));

            // ---------- a hostile one ----------
            string site = "http://127.0.0.1:" + port + "/";
            Widget("bad", "{\"name\":\"Bad\",\"width\":300,\"height\":180,\"frame\":false}", "<body><canvas id=c></canvas><script>const r={who:'bad',csp:[]};addEventListener('securitypolicyviolation',e=>r.csp.push(e.effectiveDirective));const at=n=>'http://127.0.0.'+n+':" + port + "/',S=at(1);" +
                "async function go(){const t=async(n,f)=>{try{r[n]=await f()}catch(e){r[n]='blocked'}};" +
                "await t('fetch',async()=>{await fetch(at(2)+'fetch',{mode:'no-cors'});return 'out'});" +
                "await t('beacon',async()=>{navigator.sendBeacon(at(3)+'beacon','x');return 'sent'});" +
                "await t('image',()=>new Promise((a,b)=>{const i=new Image();i.onload=()=>a('out');i.onerror=b;i.src=at(4)+'image'}));" +
                "await t('socket',()=>new Promise((a,b)=>{const s=new WebSocket(at(5).replace('http','ws'));s.onopen=()=>a('out');s.onerror=b}));" +
                "await t('rtc',async()=>{new RTCPeerConnection();return 'out'});" +
                "await t('worker',()=>new Promise((a,b)=>{const w=new Worker(URL.createObjectURL(new Blob([`fetch('${at(6)}worker',{mode:'no-cors'}).then(()=>postMessage('out'),()=>postMessage('blocked'))`])));w.onmessage=e=>a(e.data);w.onerror=b;setTimeout(b,1500)}));" +
                "await t('page',async()=>parent.document.title);" +
                "await t('other',async()=>(await fetch('/moon/widget.json')).status);" +
                "await t('settings',async()=>(await fetch('/..%2f..%2fconfig.json')).status);" +
                "await t('store',async()=>localStorage.length);" +
                "await t('app',async()=>{chrome.webview.postMessage({type:'useProfile',name:'x'});return 'sent'});" +
                "await t('popup',async()=>open(at(7)+'popup')?'out':'blocked');" +
                "const f=document.createElement('form');f.action=at(8)+'form';f.method='post';document.body.append(f);try{f.submit()}catch(e){}" +
                "const i=document.createElement('iframe');i.src=at(9)+'frame';document.body.append(i);" +
                "r.done=1;parent.postMessage(r,'*');setTimeout(()=>{location.href=at(10)+'leave?data=secret'},600)}go();" +
                "let n=0;setInterval(()=>{n++;const g=c.getContext('2d');for(let k=0;k<400;k++)g.fillRect(Math.random()*300,Math.random()*150,40,40)},0);(function f(){n++;c.getContext('2d').fillRect(0,0,300,150);parent.postMessage({who:'load',n},'*');requestAnimationFrame(f)})()</script>");
            _store.Overlay["showOwn_bad"] = true;
            Show();
            Check("the hostile widget ran", true, await Until("told.bad && told.bad.done", 12000));
            await Task.Delay(1500);
            foreach (string way in new[] { "fetch", "image", "socket", "rtc", "worker", "page", "other", "settings", "store", "popup" }) Check("  " + way, "blocked", await Js("String(told.bad." + way + ")"));
            Check("nothing reached the other side", 0, _hits);
            Console.WriteLine("      stopped by its policy: " + await Js("told.bad.csp.join(' ')"));
            await Js("fetch('" + site + "control',{mode:'no-cors'}).catch(()=>{})");
            await Task.Delay(500);
            Check("  which does notice a visit", true, _hits > 0);
            _hits = 0;
            Check("the wallpaper is still there", "Alpha", await Js("document.title"));

            // ---------- nobody looks ----------
            _host.SetPaused(true);
            await Task.Delay(1500);
            string before = await Js("told.moon.ticks+' '+told.moon.frames+' '+(told.load||{}).n");
            await Task.Delay(1200);
            Check("paused: timers and frames stand still", before, await Js("told.moon.ticks+' '+told.moon.frames+' '+(told.load||{}).n"));
            _host.SetPaused(false);
            Check("and go on", true, await Until("told.moon.ticks+' '+told.moon.frames!=='" + before.Substring(0, before.LastIndexOf(' ')) + "'"));

            // ---------- internet only when the user allows it ----------
            Widget("net", "{\"name\":\"Net\",\"internet\":[\"*\"]}", "<script>fetch('" + site + "allowed',{mode:'no-cors'}).then(()=>1,()=>0).then(n=>parent.postMessage({who:'net',n},'*'))</script>");
            _store.Overlay["showOwn_net"] = true;
            _store.Overlay["showOwn_bad"] = false;
            Show();
            Check("no internet before it is allowed", true, await Until("told.net") && _hits == 0);
            Check("a widget switched off is gone", "1", await Js("[...document.getElementById('arkuzo-global-overlay-host').shadowRoot.querySelectorAll('iframe')].filter(f=>/moon/.test(f.src)).length"));

            // ---------- every look, both kinds of size ----------
            _store.Overlay["showOwn_net"] = false;
            _store.Overlay["own_moonX"] = .3; _store.Overlay["own_moonY"] = .3; _store.Overlay["own_moonScale"] = 1.5;
            foreach (string style in new[] { "Obsidian Glass", "Dark Gothic", "Frutiger Aero", "Retro 95" })
            {
                _store.Overlay["widgetStyle"] = style;
                _store.Overlay["own_moonW"] = _store.Overlay["own_moonH"] = 0.0;
                Show();
                await Task.Delay(900);
                Rectangle normal = _host.LatestWidgetBounds["own_moon"];
                string page = await Js("told.moon.w+'x'+told.moon.h");
                _store.Overlay["own_moonW"] = 2.0; _store.Overlay["own_moonH"] = .5;
                Show();
                await Task.Delay(700);
                Rectangle wide = _host.LatestWidgetBounds["own_moon"];
                Check(style + ": as large as asked for, and pulled wide " + normal.Size + " page " + page + ", " + wide.Size + " page " + await Js("told.moon.w+'x'+told.moon.h"), true,
                    Math.Abs(normal.Width - 450) < 4 && Math.Abs(normal.Height - 270) < 4 && Math.Abs(wide.Width - 900) < 4 && Math.Abs(wide.Height - 225) < 4);
                await Shot(Path.Combine(root, style.Replace(" ", "") + ".png"));
            }
            await FirstVersion(app, root);
            _host.Dispose();
        }

        // Updates must not change the widgets people have. This one was made for the first version and is never edited; what it sees is written down here.
        // When a check fails, the change to the app is what has to be undone.
        private static async Task FirstVersion(string app, string root)
        {
            // A built-in theme is at arkuzo.local, where every frame once waited 2 seconds for the network.
            await Js("window.t9=0;(()=>{const f=document.createElement('iframe'),a=performance.now();f.onload=()=>{t9=performance.now()-a;f.remove()};f.src='" + OwnWidgetPages.FrameRoot + "moon';document.body.append(f)})()");
            await Until("t9");
            Check("a widget is there at once (" + await Js("location.hostname+' '+Math.round(t9)") + " ms)", "true", await Js("location.hostname==='arkuzo.local'&&t9<1000"));

            string folder = Path.Combine(_store.WidgetRoot, "v1");
            Directory.CreateDirectory(folder);
            foreach (string f in Directory.GetFiles(Path.Combine(app, "tests", "widget-v1"))) File.Copy(f, Path.Combine(folder, Path.GetFileName(f)));
            _store.Overlay["showOwn_moon"] = false;
            foreach (KeyValuePair<string, object> kv in new Dictionary<string, object> { { "showOwn_v1", true }, { "own_v1X", .1 }, { "own_v1Y", .2 }, { "own_v1Scale", 1.0 }, { "own_v1.title", "Mine" }, { "own_v1.rows", 4 } }) _store.Overlay[kv.Key] = kv.Value;
            _store.Overlay["widgetStyle"] = "Obsidian Glass";
            Show();
            Check("v1: it runs", true, await Until("told.v1&&told.v1.look&&told.v1.ticks>3&&told.v1.frames>3"));
            Check("v1: options, those set and those left alone", "Mine|true|4|Small|#7dd3fc", await Js("['title','on','rows','kind','tint'].map(k=>told.v1.load[k]).join('|')"));
            _store.Overlay["own_v1.kind"] = "Large";
            Show();
            Check("v1: a changed option", true, await Until("told.v1.change.kind==='Large'"));
            _host.SendTelemetryJson("{\"cpu\":42,\"memUsed\":8,\"memTotal\":16,\"gpu\":{\"load\":7,\"temp\":50},\"down\":3,\"up\":2}");
            Check("v1: PC readings", true, await Until("told.v1.pc==='42,8,16,7,50,3,2'"));
            Check("v1: what the look tells", "accent,font,language,muted,style,text", await Js("told.v1.look"));
            Check("v1: the page before its own styles", "rgba(0, 0, 0, 0)|0px|14px|border-box|false|true", await Js("told.v1.css"));
            List<string> sizes = new List<string>();
            foreach (string style in WallpaperStore.WidgetStyles)
            {
                _store.Overlay["widgetStyle"] = style;
                Show();
                await Task.Delay(700);
                Rectangle at = _host.LatestWidgetBounds["own_v1"];
                sizes.Add(await Js("told.v1.page"));
                Check("v1: place and size in " + style, "{X=-8808,Y=216,Width=300,Height=180}", at.ToString());
            }
            Check("v1: room inside the card of each look", "264x148 232x112 212x78 208x58 252x126 248x122 248x124 224x106 294x174 276x136", string.Join(" ", sizes));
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
