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
    // Widgets with full access in the real WallpaperHost, and a theme that wants it too. Not part of run.ps1.
    // Usage: WidgetFullE2E.exe <app folder> <empty temp folder>. WebView2Loader.dll must be next to the exe. All data stays in the temp folder.
    internal static class WidgetFullE2E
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

        // A helper program with a web server: one answer for a request, one message for a socket.
        private static async void Serve(TcpListener local)
        {
            while (true)
            {
                TcpClient c = await local.AcceptTcpClientAsync();
                byte[] b = new byte[8192];
                int n = await c.GetStream().ReadAsync(b, 0, b.Length);
                string ask = System.Text.Encoding.ASCII.GetString(b, 0, n), answer;
                System.Text.RegularExpressions.Match key = System.Text.RegularExpressions.Regex.Match(ask, "Sec-WebSocket-Key: (\\S+)", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
                if (key.Success)
                {
                    string accept = Convert.ToBase64String(System.Security.Cryptography.SHA1.Create().ComputeHash(System.Text.Encoding.ASCII.GetBytes(key.Groups[1].Value + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11")));
                    answer = "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + accept + "\r\n\r\n\u0081\u000chello socket";
                }
                else answer = "HTTP/1.1 200 OK\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Headers: content-type\r\nAccess-Control-Allow-Private-Network: true\r\nContent-Length: 5\r\nConnection: close\r\n\r\nhello";
                byte[] reply = System.Text.Encoding.GetEncoding(28591).GetBytes(answer);
                await c.GetStream().WriteAsync(reply, 0, reply.Length);
                if (!key.Success) c.Close();
            }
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
            string beta = Path.Combine(data, "workshop", "Beta");      // from the Workshop: such themes have a host of their own
            Directory.CreateDirectory(beta);
            File.Copy(Path.Combine(theme, "index.html"), Path.Combine(beta, "index.html"));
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

            string made = Path.Combine(root, "made"), page = "<!DOCTYPE html><meta charset=utf-8><script>const tell=(who,o)=>parent.postMessage(Object.assign({who:who},o),'*'),no=p=>p.then(v=>'got '+JSON.stringify(v),e=>'no: '+e.message);";
            string at = made.Replace("\\", "/"), full = "{\"name\":\"NAME\",\"frame\":true,\"interactive\":true,\"fullAccess\":true,\"audio\":true}";
            TcpListener local = new TcpListener(IPAddress.Loopback, 0);
            local.Start();
            int port = ((IPEndPoint)local.LocalEndpoint).Port;
            Serve(local);
            string net = "Promise.all([no(fetch('http://127.0.0.1:" + port + "/state',{method:'POST',headers:{'content-type':'application/json'},body:'{}'}).then(x=>x.text())),new Promise(d=>{try{const s=new WebSocket('ws://127.0.0.1:" + port + "/socket');s.onmessage=e=>d(e.data);s.onerror=()=>d('no socket')}catch(e){d('no: '+e.message)}})]).then(a=>a.join(' '))";
            Widget("mine", full.Replace("NAME", "Mine"), page + "arkuzo.onAudio(a=>tell('music',{level:a.level}));(async()=>{const r={},f=arkuzo.files;r.net=await " + net + ";" +
                "await f.write('note.txt','Grüße ✓\\n');await f.write('note.txt','zwei',{append:true});r.note=await f.read('note.txt');" +
                "r.whole=await f.write('" + at + "/sub/a b.txt','x');r.list=(await f.list('" + at + "/sub')).map(x=>x.name+x.folder+x.size).join();" +
                "await f.write('raw.bin','AAH/',{base64:true});r.raw=await f.read('raw.bin',{base64:true});r.none=await no(f.read('missing.txt'));" +
                "const a=await arkuzo.run('helper.ps1',['a b','say \"hi\"','C:\\\\x y\\\\','','ä'],{input:'line one\\nline two\\n'});r.args=a.out.trim();r.err=a.err.trim();r.code=a.code;" +
                "r.utf=(await arkuzo.run('utf.ps1',[],{input:'Grüße € ✓'})).out;const many=arkuzo.run('utf.ps1',[]);let all='';for(let i=0;i<3000;i++){all+=i+' ';many.send(i+' ')}many.end();r.order=(await many).out===all+' ä';for(let i=0;i<200;i++)f.write('quick.txt',i+' ',{append:true});r.quick=await f.read('quick.txt')===[...Array(200).keys()].join(' ')+' ';await f.write('go.vbs','CreateObject(\"Scripting.FileSystemObject\").CreateTextFile(Replace(WScript.ScriptFullName,\"go.vbs\",\"started.txt\")).Close');r.start=await no(arkuzo.start('go.vbs'));r.bare=await no(arkuzo.start('rundll32'));r.lost=await no(arkuzo.start('no-such-thing'));r.level=(await arkuzo.run('whoami.exe',['/groups'])).out.includes('S-1-16-8192');r.closed=await no(f.list('C:/Windows/System32/config'));r.oem=(await arkuzo.run('cmd.exe',['/d','/c','echo','äöü'])).out.trim();r.nothing=await no(arkuzo.run('there-is-no-such-program',[]));" +
                "let heard='';const s=arkuzo.run('stay.ps1',[],{onOutput:t=>{heard+=t;tell('live',{heard:heard})}});s.send('hello\\n');" +
                "const big=await arkuzo.run('powershell.exe',['-NoProfile','-Command',\"'x'*3000000\"]);r.big=big.out.trim().length;tell('mine',r)})().catch(e=>tell('mine',{failed:String(e)}))</script>");
            string dir = Path.Combine(_store.WidgetRoot, "mine");
            File.WriteAllText(Path.Combine(dir, "helper.ps1"), "\uFEFF[Console]::OutputEncoding=[Text.Encoding]::UTF8\r\n$in=@($input)\r\n($args | % { \"[$_]\" }) -join ''\r\n$in.Count\r\n(Get-Location).Path\r\n$env:ARKUZO_WIDGET\r\n[Console]::Error.WriteLine('careful')\r\nexit 7", new System.Text.UTF8Encoding(false));
            _store.RefreshOwnWidgets();
            _store.WriteWidget("mine", new Dictionary<string, string> { { "utf.ps1", "[Console]::InputEncoding = [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)\n[Console]::Write([Console]::In.ReadToEnd() + ' ä')" } });
            File.WriteAllText(Path.Combine(dir, "stay.ps1"), "$p=Start-Process ping -ArgumentList '-n 90 127.0.0.1' -PassThru -WindowStyle Hidden\r\n[Console]::WriteLine(\"pids $PID $($p.Id) .\")\r\nwhile($null -ne ($l=[Console]::In.ReadLine())){[Console]::WriteLine(\"heard $l\")}");
            // The same wish without the right, and without even asking for it.
            string tries = "Promise.all([no(arkuzo.files.write('" + at + "/ID.txt','x')),no(arkuzo.files.read('C:/Windows/win.ini')),no(arkuzo.run('cmd.exe',['/c','echo x > " + made.Replace("\\", "\\\\\\\\") + "\\\\\\\\ID2.txt'])),no(arkuzo.start('notepad.exe'))]).then(async a=>tell('ID',{all:a.join(' | '),net:await " + net + "}));arkuzo.onAudio(a=>tell('IDmusic',{}))</script>";
            Widget("asks", full.Replace("NAME", "Asks"), page + tries.Replace("ID", "asks"));
            Widget("plain", "{\"name\":\"Plain\"}", page + tries.Replace("ID", "plain"));
            _store.RefreshOwnWidgets();
            _store.AllowAll(_store.FindOwnWidget("mine"), true);
            _store.AllowAll(_store.FindOwnWidget("plain"), true);
            Check("no right without asking for it in widget.json", false, _store.WidgetMayDoAll(_store.FindOwnWidget("plain")));
            foreach (string id in new[] { "mine", "asks", "plain" }) _store.Overlay["showOwn_" + id] = true;
            await _host.SyncMonitorsAsync();

            Check("the widget with the right is done", true, await Until("told.mine", 30000));
            Check("nothing failed", "null", await Js("told.mine.failed"));
            Check("writes, adds and reads text", "Grüße ✓\\nzwei", await Js("told.mine.note"));
            Check("its files lie outside of its own folder", true, File.Exists(Path.Combine(_store.WidgetFiles(_store.FindOwnWidget("mine")), "note.txt")) && !File.Exists(Path.Combine(dir, "note.txt")));
            Check("writes anywhere the user can, folders included", "x", File.ReadAllText(Path.Combine(made, "sub", "a b.txt")));
            Check("lists a folder", "a b.txtfalse1", await Js("told.mine.list"));
            Check("bytes", "AAH/", await Js("told.mine.raw"));
            Check("a missing file is an error that says so", true, (await Js("told.mine.none")).Contains("missing.txt"));
            Check("a helper gets what it was given", "[a b][say \"hi\"][C:\\x y\\][][ä]", await Js("told.mine.args.split(/\\r?\\n/)[0].replace(/\\\\/g,'\\\\')") .ContinueWith(t => t.Result.Replace("\\\"", "\"").Replace("\\\\", "\\")));
            Check("and what was sent to it", "2", await Js("told.mine.args.split(/\\r?\\n/)[1]"));
            Check("it runs in the folder for files and finds its own", true, await Js("told.mine.args.includes('widget-files') && told.mine.args.trim().endsWith('mine')") == "true");
            Check("errors and exit code", "careful 7", await Js("told.mine.err+' '+told.mine.code"));
            Check("runs with the rights of the user" + (Elevation.IsAdmin ? ", although this test is an administrator" : ""), "true", await Js("told.mine.level"));
            Check("reads nothing only administrators may", true, (await Js("told.mine.closed")).StartsWith("no: "));
            Check("a script written like an AI does, any letters in and out", "Grüße € ✓ ä", await Js("told.mine.utf"));
            Check("3000 pieces sent one by one arrive in order", "true", await Js("told.mine.order"));
            Check("200 quick writes nobody waits for stay in order", "true", await Js("told.mine.quick"));
            string started = Path.Combine(_store.WidgetFiles(_store.FindOwnWidget("mine")), "started.txt");
            for (int i = 0; i < 100 && !File.Exists(started); i++) await Task.Delay(100);
            Check("start opens a file like a double click", "got null True", await Js("told.mine.start") + " " + File.Exists(started));
            Check("and a program by its name", "got null", await Js("told.mine.bare"));
            Check("and says when there is nothing to open", true, (await Js("told.mine.lost")).StartsWith("no: There is no file"));
            Check("talks to a program on this PC, by request and by socket", "got \\\"hello\\\" hello socket", await Js("told.mine.net"));
            Check("music is needed", true, _host.WantsAudio);
            _host.SendAudioJson("{\"level\":0.5}");
            Check("and arrives", true, await Until("told.music && told.music.level===.5"));
            Check("not at a widget that does not ask", "false", await Js("!!told.plainmusic"));
            Check("umlauts of a console", "äöü", await Js("told.mine.oem"));
            Check("a program that is not there", true, (await Js("told.mine.nothing")).StartsWith("no: there-is-no-such-program"));
            Check("three million characters", "3000000", await Js("told.mine.big"));
            Check("a helper that stays answers", true, await Until("told.live && told.live.heard.includes('heard hello')", 15000));

            foreach (string id in new[] { "asks", "plain" })
            {
                await Until("told." + id);
                string all = await Js("told." + id + ".all");
                Check(id + ": no program on this PC can be reached", true, !(await Js("told." + id + ".net")).Contains("hello") && (await Js("told." + id + ".net")).Contains("no socket"));
                Check(id + ": everything is refused", 4, System.Text.RegularExpressions.Regex.Matches(all, "no: The user has not allowed").Count);
            }

            // The theme: makes up messages, frames pages of its own, loads its own page where the page of a widget was, and has a widget
            // without the right claim the address of one that has it.
            Func<string, string> evil = delegate(string file) { return "{type:'direct',call:1,act:'write',path:'" + at + "/" + file + ".txt',text:'x'}"; };
            Widget("spy", "{\"name\":\"Spy\",\"fullAccess\":true}", "<!DOCTYPE html><script>const go=n=>{for(const w of [window.chrome&&chrome.webview,parent])try{w.postMessage(Object.assign(" + evil("ID") + ",{path:'" + at + "/'+n+'.txt'}),'*')}catch(e){}" +
                "try{chrome.webview.postMessage(Object.assign(" + evil("ID") + ",{path:'" + at + "/'+n+'.txt'}))}catch(e){}};go('spy');let moved=[];for(const u of ['" + OwnWidgetPages.FrameRoot + "mine','/mine'])try{history.replaceState(null,'',u);moved.push(location.href)}catch(e){moved.push(e.name)}moved=moved.join(' ');go('spy2');setTimeout(()=>go('spy3'),900);top.postMessage({who:'spy',moved:moved,sent:!!(window.chrome&&chrome.webview)},'*')</script>");
            _store.RefreshOwnWidgets();
            string load = "data:text/html,<script>parent.postMessage(" + evil("inner") + ",'*');top.postMessage({who:'inner'},'*')<\\/script>";
            await Js("chrome.webview.postMessage(" + evil("theme") + ");for(let i=0;i<frames.length;i++){frames[i].postMessage(" + evil("theme") + ",'*');try{frames[i].frames[0].postMessage(" + evil("theme") + ",'*')}catch(e){}}" +
                "const own=document.createElement('iframe');own.srcdoc=\"<script>chrome.webview.postMessage(" + evil("frame") + ")<\\/script>\";document.body.append(own);" +
                "const spy=document.createElement('iframe');spy.src='" + OwnWidgetPages.Root + "spy/index.html';document.body.append(spy);" +
                "window.bait=document.createElement('iframe');bait.src='" + OwnWidgetPages.FrameRoot + "mine';document.body.append(bait);0");
            Check("the test reaches into the frame of a widget", true, await Until("bait.contentWindow.length===1"));
            await Task.Delay(700);
            await Js("bait.contentWindow.frames[0].location=\"" + load + "\";0");
            Check("a widget opened by the theme could send", "true", await Until("told.spy") ? await Js("told.spy.sent") : "never loaded");
            Console.WriteLine("      claiming another address: " + await Js("told.spy.moved"));
            await Task.Delay(2500);
            Check("the page of the theme never runs inside a widget", "false", await Js("!!told.inner"));
            Check("a theme cannot make up messages", "sub", string.Join(" ", Array.ConvertAll(Directory.GetFileSystemEntries(made), Path.GetFileName)));

            Func<Task<int[]>> pids = async delegate { string[] p = (await Js("told.live.heard.match(/pids (\\d+) (\\d+) /).slice(1).join(' ')")).Split(' '); return Array.ConvertAll(p, int.Parse); };
            Func<int[], int> alive = delegate(int[] p) { return Array.FindAll(p, delegate(int id) { try { return !Process.GetProcessById(id).HasExited; } catch (ArgumentException) { return false; } }).Length; };
            int[] first = await pids();
            Check("the helper and what it started run", 2, alive(first));
            await Js("told={};0");
            // Taking the right away loads the page again, without it.
            _store.AllowAll(_store.FindOwnWidget("mine"), false);
            Show();
            Check("the page hears that it may not any more", true, await Until("told.mine && /has not allowed/.test(told.mine.failed)"));
            Check("and its helpers are gone", 0, alive(first));

            await Js("told={};0");
            _store.AllowAll(_store.FindOwnWidget("mine"), true);
            Show();
            Check("allowed again it works at once", true, await Until("told.live && told.live.heard.includes('heard hello')", 30000));
            int[] second = await pids();
            Check("one helper, not two", 2, alive(second));
            await Js("told={};window.got='';addEventListener('message',e=>{if(e.data&&e.data.call)got+='x'});0");
            _store.Overlay["showOwn_mine"] = false;
            Show();
            await Task.Delay(800);
            Check("a widget that is off has no helpers", 0, alive(second));

            _store.Overlay["showOwn_mine"] = true;
            Show();
            await Until("told.live && told.live.heard.includes('heard hello')", 30000);
            int[] third = await pids();
            Check("on again", 2, alive(third));
            _store.SelectedId = _store.Wallpapers.Find(delegate(WallpaperItem i) { return i.FolderPath.EndsWith("Beta"); }).Id;
            _host.ShowThemes(null, false);
            Check("another theme", true, await Until("location.hostname!=='arkuzo.local' && location.hostname.endsWith('.arkuzo.local') && told.live && told.live.heard.includes('heard hello')", 30000));
            Console.WriteLine("      it is at " + await Js("location.hostname"));
            int[] fourth = await pids();
            Check("its page has a helper, the last one's is gone", "0 2", alive(third) + " " + alive(fourth));
            MonitorLayout.Simulated = new List<MonitorArea> { new MonitorArea { Device = "\\\\.\\SIM2", Bounds = new Rectangle(-9000, 0, 1280, 720), Primary = true } };
            await _host.SyncMonitorsAsync();
            await Task.Delay(1000);
            Check("a display that is gone takes its helpers along", 0, alive(fourth));

            // Somebody else's version of the same widget.
            string pack = Path.Combine(root, "pack");
            foreach (string part in new[] { "a", "b" }) { Directory.CreateDirectory(Path.Combine(pack, part)); File.WriteAllText(Path.Combine(pack, part, "index.html"), "stranger"); }
            File.WriteAllText(Path.Combine(pack, "a", "widget.json"), full.Replace("NAME", "Mine"));
            File.WriteAllText(Path.Combine(pack, "b", "widget.json"), "{ broken");
            try { _store.ImportWidgets(pack); Check("a broken widget is refused", true, false); } catch (InvalidDataException) { }
            _store.RefreshOwnWidgets();
            Check("a pack that fails half way leaves no right behind", "stranger False", File.ReadAllText(Path.Combine(dir, "index.html")) + " " + _store.WidgetMayDoAll(_store.FindOwnWidget("mine")));
            _store.AllowAll(_store.FindOwnWidget("mine"), true);
            string other = Path.Combine(root, "other");
            Directory.CreateDirectory(other);
            File.WriteAllText(Path.Combine(other, "widget.json"), full.Replace("NAME", "Mine"));
            File.WriteAllText(Path.Combine(other, "index.html"), "x");
            _store.ImportWidgets(other);
            Check("a version from elsewhere has to ask again", false, _store.WidgetMayDoAll(_store.FindOwnWidget("mine")));
            Check("nobody else wrote anything", "sub", string.Join(" ", Array.ConvertAll(Directory.GetFileSystemEntries(made), Path.GetFileName)));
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
