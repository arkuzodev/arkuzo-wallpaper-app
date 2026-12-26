using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Reflection;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

namespace Arkuzo
{
    // Real files through the real importer and the real player page. Makes its own videos with the browser's recorder.
    internal static class MediaImportTest
    {
        private static int _failed;
        private static string _root, _ui;
        private static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
        private static CoreWebView2Environment _env;
        private static MediaImport _import;
        private static readonly WallpaperStore Store = new WallpaperStore();       // only reads folders here
        private static readonly List<string> Said = new List<string>();

        private sealed class Log : IProgress<string>
        {
            public void Report(string text) { lock (Said) Said.Add(text); }
        }

        private static void Check(bool ok, string what)
        {
            Console.WriteLine((ok ? "ok    " : "FAIL  ") + what);
            if (!ok) _failed++;
        }

        private static async Task<object> Js(CoreWebView2 web, string script)
        {
            Dictionary<string, object> call = new Dictionary<string, object>();
            call["expression"] = script;
            call["awaitPromise"] = true;
            call["returnByValue"] = true;
            string reply = await web.CallDevToolsProtocolMethodAsync("Runtime.evaluate", Json.Serialize(call));
            Dictionary<string, object> result = (Dictionary<string, object>)Json.Deserialize<Dictionary<string, object>>(reply)["result"];
            return result.ContainsKey("value") ? result["value"] : null;
        }

        private static async Task<bool> Until(CoreWebView2 web, string condition)
        {
            for (int i = 0; i < 100; i++)
            {
                if (true.Equals(await Js(web, "!!(" + condition + ")"))) return true;
                await Task.Delay(50);
            }
            return false;
        }

        private static async Task<CoreWebView2Controller> OpenPage(string host, string folder, string page, string script)
        {
            CoreWebView2Controller c = await _env.CreateCoreWebView2ControllerAsync(new IntPtr(-3));
            c.CoreWebView2.SetVirtualHostNameToFolderMapping("arkuzo-ui.local", _ui, CoreWebView2HostResourceAccessKind.Allow);
            c.CoreWebView2.SetVirtualHostNameToFolderMapping(host, folder, CoreWebView2HostResourceAccessKind.Allow);
            if (script != null) await c.CoreWebView2.AddScriptToExecuteOnDocumentCreatedAsync(script);
            TaskCompletionSource<bool> done = new TaskCompletionSource<bool>();
            c.CoreWebView2.NavigationCompleted += delegate { done.TrySetResult(true); };
            c.CoreWebView2.Navigate("https://" + host + "/" + page);
            await done.Task;
            return c;
        }

        private static void Post(CoreWebView2 web, string type, string key, object value)
        {
            Dictionary<string, object> m = new Dictionary<string, object>();
            m["type"] = type;
            m[key] = value;
            web.PostWebMessageAsJson(Json.Serialize(m));
        }

        private static void Option(CoreWebView2 web, string id, object value)
        {
            Dictionary<string, object> m = new Dictionary<string, object>();
            m["type"] = "option";
            m["id"] = id;
            m["value"] = value;
            web.PostWebMessageAsJson(Json.Serialize(m));
        }

        /// <summary>Opens an imported folder the way WallpaperHost does, with its bridge script and its messages.</summary>
        private static async Task<CoreWebView2Controller> Show(string folder, bool paused)
        {
            string bridge = (string)typeof(WallpaperHost).GetMethod("BuildBridgeScript", BindingFlags.NonPublic | BindingFlags.Static).Invoke(null, null);
            string host = "wp-" + Path.GetFileName(folder).Substring(6, 8) + ".arkuzo.local";
            CoreWebView2Controller c = await OpenPage(host, folder, "index.html", bridge);
            Dictionary<string, object> options = new Dictionary<string, object>();
            foreach (KeyValuePair<string, object> o in Store.GetEffectiveOptions(Store.TryReadTheme(folder)))
                options[o.Key] = new Dictionary<string, object> { { "value", o.Value } };
            Post(c.CoreWebView2, "options", "data", options);
            Post(c.CoreWebView2, "pause", "paused", paused);
            return c;
        }

        private static async Task<string> Add(string file)
        {
            return await _import.AddAsync(_env, file, new Log());
        }

        private static async Task<string> Refused(string file)
        {
            try { await Add(file); return null; }
            catch (Exception ex) { return ex.Message; }
        }

        private static string Picture(string name, int w, int h, ImageFormat format)
        {
            string file = Path.Combine(_root, "user", name);
            using (Bitmap b = new Bitmap(w, h))
            {
                using (Graphics g = Graphics.FromImage(b))
                {
                    g.Clear(Color.SteelBlue);
                    g.FillRectangle(Brushes.OrangeRed, 0, 0, w / 2, h / 2);
                }
                b.Save(file, format);
            }
            return file;
        }

        // A black second, then color.
        private static async Task<string> Record(CoreWebView2 web, string name)
        {
            string data = (string)await Js(web, @"new Promise(function (done) {
                var c = document.createElement('canvas'), g = c.getContext('2d'), n = 0; c.width = 640; c.height = 360;
                var t = setInterval(function () { n++; g.fillStyle = n < 25 ? '#000' : 'hsl(' + n * 4 + ',80%,50%)'; g.fillRect(0, 0, 640, 360); }, 40);
                var r = new MediaRecorder(c.captureStream(25), { mimeType: 'video/webm' }), parts = [];
                r.ondataavailable = function (e) { parts.push(e.data); };
                r.onstop = function () { clearInterval(t); var f = new FileReader(); f.onload = function () { done(f.result); }; f.readAsDataURL(new Blob(parts)); };
                r.start(); setTimeout(function () { r.stop(); }, 3000); })");
            string file = Path.Combine(_root, "user", name);
            File.WriteAllBytes(file, Convert.FromBase64String(data.Substring(data.IndexOf(',') + 1)));
            return file;
        }

        private static async Task Creation(string video)
        {
            byte[] before = File.ReadAllBytes(video);
            string folder = await Add(video);
            WallpaperItem item = Store.TryReadTheme(folder);
            Check(item != null && item.Name == "clip" && item.EntryFile == "index.html" && item.ImageFile != null, "a video becomes a theme with its name and a preview");
            Check(Convert.ToBase64String(File.ReadAllBytes(Path.Combine(folder, "media.webm"))) == Convert.ToBase64String(before), "the copy is identical");
            Check(Directory.GetFiles(folder).Length == 4, "no temporary files are left in the folder");
            string options = string.Join(" ", item.Options.ConvertAll(delegate(WallpaperOptionDef o) { return o.Id + "=" + o.Value; }).ToArray());
            Check(options == "fit=Fill background=Blurred color=#000000 volume=0 speed=1", "video options: " + options);

            using (CoreWebView2Dispose page = new CoreWebView2Dispose(await OpenPage("x.arkuzo.local", folder, "octos.json", null)))
            {
                object light = await Js(page.Web, "(async function () { var i = new Image(); i.src = 'image.webp'; await i.decode(); var c = document.createElement('canvas'); c.width = c.height = 1; var g = c.getContext('2d'); g.drawImage(i, 0, 0, 1, 1); var d = g.getImageData(0, 0, 1, 1).data; return Math.max(d[0], d[1], d[2]); })()");
                Check(Convert.ToInt32(light) > 60, "the preview is not one of the black frames: " + light);
            }

            string again = await Add(video);
            Check(again != folder && Store.TryReadTheme(folder) != null && Store.TryReadTheme(again) != null, "the same name twice keeps both");
            MediaImport.Discard(again);
            Check(!Directory.Exists(again) && Directory.Exists(folder), "removing one leaves the other");
            Check(Convert.ToBase64String(File.ReadAllBytes(video)) == Convert.ToBase64String(before), "the original is untouched");
            MediaImport.Discard(folder);
        }

        private static async Task Names()
        {
            string[] names = { "Größe & Übermut #1 100%.png", "it's \u201Cquoted\u201D {0} {1}.png", ".hidden.png", "con.x.png", ".png",
                "</title><script>window.hacked=1;alert(1)</script>".Replace('<', '\uFF1C').Replace('>', '\uFF1E').Replace('/', '\uFF0F') + ".png",
                "a';window.hacked=1;'b.png", "日本語 \U0001F30A.png", "ends with a space .png", new string('n', 140) + ".png" };
            string source = Picture("source.png", 64, 36, ImageFormat.Png);
            foreach (string name in names)
            {
                string file = Path.Combine(_root, "user", name);
                File.Copy(source, file, true);
                string folder = null, problem = null;
                try { folder = await Add(file); } catch (Exception ex) { problem = ex.Message; }
                string wanted = Path.GetFileNameWithoutExtension(name).Trim();
                bool ok = folder != null && Store.TryReadTheme(folder).Name == (wanted == "" ? "Picture" : wanted) &&
                    !File.ReadAllText(Path.Combine(folder, "index.html")).Contains("hacked");
                Check(ok, "file name " + (name.Length > 60 ? name.Length + " letters long" : name) + (problem != null ? ": " + problem : ""));
                if (folder != null) MediaImport.Discard(folder);
            }
        }

        private static async Task Refusals(string video)
        {
            string text = Path.Combine(_root, "user", "text.mp4");
            File.WriteAllText(text, "not a video");
            File.Copy(text, Path.Combine(_root, "user", "text.jpg"));
            File.WriteAllBytes(Path.Combine(_root, "user", "empty.webm"), new byte[0]);
            byte[] half = File.ReadAllBytes(Picture("whole.png", 800, 600, ImageFormat.Png));
            Array.Resize(ref half, half.Length / 2);
            File.WriteAllBytes(Path.Combine(_root, "user", "half.png"), half);
            byte[] start = File.ReadAllBytes(video);
            Array.Resize(ref start, 200);
            File.WriteAllBytes(Path.Combine(_root, "user", "start.webm"), start);
            foreach (string name in new string[] { "text.mp4", "text.jpg", "empty.webm", "half.png", "start.webm", "missing.mp4" })
            {
                string message = await Refused(Path.Combine(_root, "user", name));
                Check(message != null, name + " is refused: " + message);
            }
            using (new FileStream(video, FileMode.Open, FileAccess.ReadWrite, FileShare.ReadWrite))
            {
                string message = await Refused(video);
                Check(message != null && !message.Contains("damaged"), "a file that is still being written is refused: " + message);
            }
            Check(!MediaImport.Handles("a.txt") && !MediaImport.Handles("a.svg") && !MediaImport.Handles("a") && MediaImport.Handles("A.MP4"), "other file types are not taken");
            string space = null;
            try { MediaImport.CheckSpace(_root, long.MaxValue / 2); } catch (IOException ex) { space = ex.Message; }
            Check(space != null, "a full drive is noticed before copying: " + space);
            Check(Directory.GetDirectories(Path.Combine(_root, "imported")).Length == 0, "refused files leave nothing behind");
        }

        private static async Task Pictures()
        {
            string photo = Picture("photo.jpg", 400, 200, ImageFormat.Jpeg);
            byte[] jpeg = File.ReadAllBytes(photo);
            // Right after the start mark: an EXIF block that says "turn by 90 degrees".
            byte[] exif = { 0xFF, 0xE1, 0, 34, 69, 120, 105, 102, 0, 0, 77, 77, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0 };
            List<byte> turned = new List<byte>(jpeg);
            turned.InsertRange(2, exif);
            File.WriteAllBytes(photo, turned.ToArray());
            string folder = await Add(photo);
            Check(Store.TryReadTheme(folder).Description == "Picture, 200 × 400", "a turned photo stands upright: " + Store.TryReadTheme(folder).Description);
            using (CoreWebView2Dispose page = new CoreWebView2Dispose(await Show(folder, true)))
            {
                Check(await Until(page.Web, "document.querySelector('.media:not([hidden])').naturalHeight === 400 && document.getElementById('still').hidden"), "a picture is shown even while paused");
                Post(page.Web, "pause", "paused", false);
                await Task.Delay(300);
                await Js(page.Web, "window.asked = 0; ['requestAnimationFrame', 'setTimeout'].forEach(function (n) { var old = window[n]; window[n] = function () { asked++; return old.apply(window, arguments); }; })");
                await Task.Delay(700);
                Check(0.Equals(await Js(page.Web, "asked")), "a still picture runs nothing");
                Option(page.Web, "zoom", true);
                Check(await Until(page.Web, "asked > 10 && /scale/.test(document.querySelector('img:not([hidden])').style.transform)"), "slow zoom moves");
                Post(page.Web, "pause", "paused", true);
                await Task.Delay(150);
                object stopped = await Js(page.Web, "asked");
                await Task.Delay(500);
                Check(stopped.Equals(await Js(page.Web, "asked")), "slow zoom stops when paused");
                Option(page.Web, "fit", "Fit");
                Check(await Until(page.Web, "document.querySelector('.back') && getComputedStyle(document.querySelector('img:not([hidden])')).objectFit === 'contain'"), "Fit shows the blurred background");
                Option(page.Web, "background", "Color");
                Option(page.Web, "color", "#102030");
                Check(await Until(page.Web, "!document.querySelector('.back') && getComputedStyle(document.body).backgroundColor === 'rgb(16, 32, 48)'"), "or a color");
            }
            MediaImport.Discard(folder);

            string big = Picture("big.bmp", 7000, 5000, ImageFormat.Bmp);
            folder = await Add(big);
            using (CoreWebView2Dispose page = new CoreWebView2Dispose(await Show(folder, false)))
            {
                await Until(page.Web, "document.getElementById('still').hidden");
                object size = await Js(page.Web, "(function (v) { return v.naturalWidth + 'x' + v.naturalHeight; })(document.querySelector('img:not([hidden])'))");
                Check("3840x2743".Equals(size), "a very large picture still covers a 4K screen: " + size);
            }
            MediaImport.Discard(folder);

            // Two frames, 60 ms each: red, blue.
            string gif = Path.Combine(_root, "user", "moving.gif");
            File.WriteAllBytes(gif, Convert.FromBase64String("R0lGODlhAgACAIAAAP8AAAAA/yH5BAAGAAAALAAAAAACAAIAAAIChFEAIfkEAAYAAAAsAAAAAAIAAgAAAgKMXwA7"));
            folder = await Add(gif);
            Check(Store.TryReadTheme(folder).Description.StartsWith("Animated"), "a moving picture is recognised: " + Store.TryReadTheme(folder).Description);
            using (CoreWebView2Dispose page = new CoreWebView2Dispose(await Show(folder, false)))
            {
                const string Pixel = "document.querySelector('canvas.media').getContext('2d').getImageData(0, 0, 1, 1).data.join()";
                bool red = await Until(page.Web, Pixel + " === '255,0,0,255'"), blue = await Until(page.Web, Pixel + " === '0,0,255,255'");
                Check(red && blue, "it moves");
                Post(page.Web, "pause", "paused", true);
                await Task.Delay(200);
                object changes = await Js(page.Web, "new Promise(function (done) { var n = 0, last = " + Pixel + "; var t = setInterval(function () { var now = " + Pixel + "; if (now !== last) n++; last = now; }, 20); setTimeout(function () { clearInterval(t); done(n); }, 600); })");
                Check(0.Equals(changes), "and stands still when paused");
            }
            MediaImport.Discard(folder);
        }

        private static async Task Playing(string video)
        {
            const string Now = "(function (v) { return v.currentTime + '/' + v.getVideoPlaybackQuality().totalVideoFrames; })(document.querySelector('video'))";
            string folder = await Add(video);
            using (CoreWebView2Dispose page = new CoreWebView2Dispose(await Show(folder, true)))
            {
                await Task.Delay(400);
                Check(true.Equals(await Js(page.Web, "!document.getElementById('still').hidden && !document.querySelector('video').getAttribute('src')")), "a video that starts paused shows its preview and loads nothing");
                Post(page.Web, "pause", "paused", false);
                Check(await Until(page.Web, "document.getElementById('still').hidden && document.querySelector('video').currentTime > 0.3"), "it plays when resumed");
                Check(true.Equals(await Js(page.Web, "document.querySelector('video').muted")), "without sound by default");
                Post(page.Web, "pause", "paused", true);
                await Task.Delay(200);
                object at = await Js(page.Web, Now);
                await Task.Delay(1000);
                Check(at.Equals(await Js(page.Web, Now)), "pausing stops the decoding: " + at);
                Check(true.Equals(await Js(page.Web, "!document.querySelector('video').hidden")), "and keeps the frame");
                Option(page.Web, "speed", 2);
                Option(page.Web, "volume", 1);
                Post(page.Web, "pause", "paused", false);
                Check(await Until(page.Web, "(function (v) { return !v.paused && v.playbackRate === 2 && !v.muted && v.volume === 0.01; })(document.querySelector('video'))"), "speed and volume follow the options");
                await Js(page.Web, "window.high = window.turns = 0; setInterval(function () { var t = document.querySelector('video').currentTime; if (t < high) turns++; high = t; }, 20)");
                Check(await Until(page.Web, "turns > 0 && !document.querySelector('video').paused"), "it starts over at its end");

                using (CoreWebView2Dispose second = new CoreWebView2Dispose(await Show(folder, false)))
                {
                    Option(second.Web, "volume", 1);
                    await Until(second.Web, "document.querySelector('video').currentTime > 0");
                    await Task.Delay(300);
                    Check(true.Equals(await Js(second.Web, "document.querySelector('video').muted")) && false.Equals(await Js(page.Web, "document.querySelector('video').muted")), "on two monitors only one of them is heard");
                    Post(page.Web, "pause", "paused", true);
                    Check(await Until(second.Web, "!document.querySelector('video').muted") && true.Equals(await Js(page.Web, "document.querySelector('video').muted")), "the other takes over when the first is covered");
                }

                // Removed while it plays: the folder must not stay behind.
                Post(page.Web, "pause", "paused", false);
                await Until(page.Web, "!document.querySelector('video').paused");
                MediaImport.Discard(folder);
                page.Web.Navigate("about:blank");
                for (int i = 0; i < 100 && Directory.Exists(folder); i++) await Task.Delay(50);
                Check(!Directory.Exists(folder), "a video that is playing can be removed");
            }

            folder = await Add(video);
            File.WriteAllText(Path.Combine(folder, "media.webm"), "broken later");
            using (CoreWebView2Dispose page = new CoreWebView2Dispose(await Show(folder, false)))
            {
                await Task.Delay(700);
                Check(true.Equals(await Js(page.Web, "(function (s) { return !s.hidden && s.naturalWidth > 0 && document.querySelector('video').hidden; })(document.getElementById('still'))")), "a video that breaks later shows its preview");
            }
            MediaImport.Discard(folder);
        }

        private static async Task Interrupted(string video)
        {
            string imported = Path.Combine(_root, "imported");
            string large = Path.Combine(_root, "user", "large.webm");
            File.Copy(video, large);
            using (FileStream f = new FileStream(large, FileMode.Append)) f.SetLength(3L * 1024 * 1024 * 1024);
            lock (Said) Said.Clear();
            Task<string> add = Refused(large);
            MediaImport.CheckMs = 120000;  // GitHub's machine is slow
            DateTime end = DateTime.UtcNow.AddSeconds(150);
            while (DateTime.UtcNow < end && !add.IsCompleted && !Said.Exists(delegate(string s) { return s.StartsWith("Copying"); })) await Task.Delay(10);
            string copying = Said.Find(delegate(string s) { return s.StartsWith("Copying"); });
            _import.Stop();
            Check(copying != null, "a long copy tells how far it is: " + (copying ?? (add.IsCompleted ? add.Result : "nothing in 150 s")));
            Check(Directory.GetDirectories(imported).Length == 0, "closing the app takes the half copy away");
            await add;

            string left = Path.Combine(imported, "media-left"), kept = Path.Combine(imported, "media-kept");
            foreach (string d in new string[] { left, kept }) { Directory.CreateDirectory(d); File.WriteAllText(Path.Combine(d, "media.mp4"), "x"); }
            File.WriteAllText(Path.Combine(left, "unfinished.tmp"), "");
            MediaImport.Sweep(imported);
            Check(!Directory.Exists(left) && Directory.Exists(kept), "the next start clears only unfinished folders");
        }

        private sealed class CoreWebView2Dispose : IDisposable
        {
            private readonly CoreWebView2Controller _c;
            public CoreWebView2 Web { get { return _c.CoreWebView2; } }
            public CoreWebView2Dispose(CoreWebView2Controller c) { _c = c; }
            public void Dispose() { _c.Close(); }
        }

        private static async Task Run()
        {
            CoreWebView2EnvironmentOptions o = new CoreWebView2EnvironmentOptions();
            o.AdditionalBrowserArguments = "--autoplay-policy=no-user-gesture-required --disable-features=HardwareMediaKeyHandling";
            _env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(_root, "webview"), o);
            _import = new MediaImport(Path.Combine(_root, "imported"), _ui);
            Directory.CreateDirectory(Path.Combine(_root, "imported"));
            string video;
            using (CoreWebView2Dispose page = new CoreWebView2Dispose(await OpenPage("x.arkuzo.local", _ui, "media-probe.html", null)))
                video = await Record(page.Web, "clip.webm");
            await Creation(video);
            await Names();
            await Refusals(video);
            await Pictures();
            await Playing(video);
            await Interrupted(video);
        }

        [STAThread]
        private static int Main()
        {
            Console.OutputEncoding = Encoding.UTF8;
            _ui = Path.Combine(Environment.GetEnvironmentVariable("ARKUZO_ROOT"), "ui");
            _root = Path.Combine(Path.GetTempPath(), "amt-" + Guid.NewGuid().ToString("N").Substring(0, 6));
            Directory.CreateDirectory(Path.Combine(_root, "user"));
            Form form = new Form { ShowInTaskbar = false, Opacity = 0 };
            form.Shown += async delegate
            {
                try { await Run(); }
                catch (Exception ex) { Check(false, ex.ToString()); }
                form.Close();
            };
            Application.Run(form);
            for (int i = 0; i < 20 && Directory.Exists(_root); i++)
            {
                try { Directory.Delete(_root, true); } catch { System.Threading.Thread.Sleep(250); }    // the browser is still closing
            }
            Console.WriteLine(_failed == 0 ? "ALL PASSED" : _failed + " FAILED");
            return _failed;
        }
    }
}
