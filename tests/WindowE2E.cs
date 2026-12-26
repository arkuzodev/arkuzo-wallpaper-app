using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

namespace Arkuzo
{
    // The real window, opened by the app itself: Widgets page, languages and what reaches the wallpaper.
    // Usage: WindowE2E <app folder> <empty folder>
    internal static class WindowE2E
    {
        private const BindingFlags Private = BindingFlags.Instance | BindingFlags.NonPublic;
        private static int _failed;
        private static ManagerForm _manager;

        private static object Get(object o, string field) { return o.GetType().GetField(field, Private | BindingFlags.Public).GetValue(o); }
        private static void Set(object o, string field, object value) { o.GetType().GetField(field, Private).SetValue(o, value); }

        private static void Check(string name, bool ok)
        {
            if (!ok) _failed++;
            Console.WriteLine((ok ? "ok    " : "FAIL  ") + name);
        }

        private static CoreWebView2 Page { get { return (CoreWebView2)Get(_manager, "_uiWeb"); } }

        private static CoreWebView2 Wall()
        {
            foreach (object s in ((IDictionary)Get(Get(_manager, "_host"), "_surfaces")).Values) return (CoreWebView2)Get(s, "WebView");
            return null;
        }

        private static async Task Shows(string what, Func<CoreWebView2> web, string condition)
        {
            Stopwatch w = Stopwatch.StartNew();
            bool ok = false;
            while (!ok && w.ElapsedMilliseconds < 9000)
            {
                CoreWebView2 now = web();
                ok = now != null && await now.ExecuteScriptAsync("(()=>{try{return !!(" + condition + ")}catch(e){return false}})()") == "true";
                if (!ok) await Task.Delay(50);
            }
            Check(what, ok);
        }

        // Every widget has the same place, size and text in the preview as on the desktop.
        private static async Task Alike(string what, string preview, string desktop)
        {
            const string read = "JSON.stringify([...{0}.querySelectorAll('.ov-slot')].map(s=>{const r=s.getBoundingClientRect();return [r.x,r.y,r.width,r.height].map(Math.round)+' '+s.innerText}).concat({0}.host.style.getPropertyValue('--tint')))";
            Stopwatch w = Stopwatch.StartNew();
            string here = "", there = "";
            do
            {
                await Task.Delay(100);
                there = await Wall().ExecuteScriptAsync(read.Replace("{0}", desktop));
                here = await Page.ExecuteScriptAsync(read.Replace("{0}", preview));
            } while ((here != there || here.Length < 100) && w.ElapsedMilliseconds < 12000);
            Check(what, here == there && here.Length > 100);
            if (here != there) Console.WriteLine("      preview " + here + "\n      desktop " + there);
        }

        private static async Task Shot(string file)
        {
            await Task.Delay(700);
            using (FileStream f = File.Create(file)) await Page.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, f);
        }

        private static async Task Run(string app, string root, Form desktop)
        {
            string data = Path.Combine(root, "data"), config = Path.Combine(data, "config.json");
            Directory.CreateDirectory(data);
            WallpaperStore store = new WallpaperStore();
            Set(store, "_appDir", app);
            Set(store, "_dataDir", data);
            Set(store, "_configPath", config);
            Set(store, "_workshopRoot", Path.Combine(data, "workshop"));
            Set(store, "_builtInRoot", Path.Combine(app, "wallpapers"));
            store.Load();
            store.SelectedId = "ArkuzoSpace";
            store.Overlay["showWeather"] = false;       // asks the internet
            store.Overlay["showGpu"] = false;
            store.Language = "en";
            Lang.Use("en", app);
            MonitorArea display = new MonitorArea { Device = "\\\\.\\SIM1", Bounds = new Rectangle(-9000, 0, 1280, 720), Primary = true };
            MonitorArea broken = new MonitorArea { Device = "\\\\.\\SIM2", Bounds = new Rectangle(-7700, 0, 320, 240) };
            MonitorLayout.Simulated = new List<MonitorArea> { broken, display };

            _manager = new ManagerForm(store, true, true);
            // The normal start would change autostart and follow the windows of whoever runs this.
            _manager.Load -= (EventHandler)Delegate.CreateDelegate(typeof(EventHandler), _manager, typeof(ManagerForm).GetMethod("OnFormLoad", Private));
            _manager.ClientSize = new Size(1180, 780);
            _manager.StartPosition = FormStartPosition.Manual;
            _manager.Location = new Point(-7000, 0);
            _manager.ShowInTaskbar = false;
            NotifyIcon tray = (NotifyIcon)Get(_manager, "_tray");
            tray.Visible = false;
            IntPtr handle = _manager.Handle;
            FullscreenWatcher watcher = (FullscreenWatcher)Get(_manager, "_watcher");
            watcher.Enabled = false;
            watcher.CheckNow();
            WallpaperHost host = (WallpaperHost)Get(_manager, "_host");
            host.FindDesktop = delegate { return desktop.Handle; };
            CoreWebView2Environment env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(root, "webview"));
            host.CreateEnvironment = delegate { return Task.FromResult(env); };
            FullscreenWatcher.LeaveOtherWindows = true;
            Set(_manager, "_servicesDue", true);        // as the normal start does
            int before = Application.OpenForms.Count;
            Task start = host.InitializeAsync();
            Check("the page of the first display is being made", Application.OpenForms.Count == before + 1);
            Application.OpenForms[before].Dispose();
            await start;
            Check("a display that fails at the start does not stop the others", Wall() != null && ((IDictionary)Get(host, "_surfaces")).Count == 1);
            Check("  nor what starts after them", !(bool)Get(_manager, "_servicesDue"));
            MonitorLayout.Simulated = new List<MonitorArea> { display };
            await host.SyncMonitorsAsync();
            _manager.Show();
            typeof(ManagerForm).GetMethod("AttachUiAsync", Private).Invoke(_manager, null);

            Func<CoreWebView2> page = delegate { return Page; }, wall = Wall;
            const string frame = "document.querySelector('#wg-stage iframe').contentDocument.getElementById('arkuzo-global-overlay-host').shadowRoot";
            const string overlay = "document.getElementById('arkuzo-global-overlay-host').shadowRoot";
            await Shows("the window opens", page, "document.querySelectorAll('.wp-card').length>2");
            await Page.ExecuteScriptAsync("document.querySelector('[data-tab=widgets]').click()");
            await Shows("the preview shows the clock", page, "document.querySelector('.wg-box[aria-label=Clock]').offsetWidth>20");
            await Shows("the preview has its styles", page, frame + ".querySelector('link').sheet!==null");
            await Shows("the preview has the wallpaper as it looks now", page, "getComputedStyle(document.getElementById('wg-stage')).backgroundImage.includes('data:image/jpeg')");
            await Shows("  and it loads", page, "(window.pic=window.pic||Object.assign(new Image,{src:getComputedStyle(document.getElementById('wg-stage')).backgroundImage.slice(5,-2)})).naturalWidth>100");
            await Page.ExecuteScriptAsync("document.querySelectorAll('.wg-card .toggle')[2].click()");
            await Shows("a widget switched on appears in the preview", page, "document.querySelector('.wg-box[aria-label=\"Graphics card\"]').offsetWidth>20");
            await Shows("  and on the desktop", wall, overlay + ".querySelector('.gpu-title').getBoundingClientRect().width>5");
            await Shows("the widgets on the desktop take their tint from the theme picture", wall, "document.getElementById('arkuzo-global-overlay-host').style.getPropertyValue('--tint')!==''");
            await Wall().ExecuteScriptAsync("localStorage.setItem('arkuzo_overlay_weather_v2',JSON.stringify({ts:Date.now(),lat:1,lon:1,data:{tempC:-7,feelsC:-9,humidity:81,code:71,windKmh:33,isDay:false,maxC:-2,minC:-11,hours:[],locName:'Testdorf'}}))");
            foreach (string key in new[] { "showPc", "showWeather", "showAgents", "showProcesses" }) store.Overlay[key] = true;
            store.Overlay["pcX"] = 1; store.Overlay["pcY"] = 1; store.Overlay["agentsY"] = 1;        // where the height of a widget moves it
            host.SendOverlayConfig(store.Overlay);
            typeof(ManagerForm).GetMethod("SyncTelemetryState", Private).Invoke(_manager, null);
            typeof(ManagerForm).GetMethod("PushFullState", Private).Invoke(_manager, null);
            await Shows("the preview has the weather of the desktop", page, frame + ".querySelector('.w-temp').textContent==='-7\u00b0C'");
            await Alike("every widget looks the same in the preview and on the desktop", frame, overlay);
            await Shot(Path.Combine(root, "widgets-en.png"));
            using (FileStream f = File.Create(Path.Combine(root, "desktop-en.png"))) await Wall().CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, f);

            await Page.ExecuteScriptAsync("document.querySelector('.wg-card .wg-pick').click();document.querySelector('.clock-grid [data-face=\"Tall\"]').click()");
            await Shows("a clock style picked in the window appears on the desktop", wall, overlay + ".querySelector('.cf-tall').offsetWidth>50");
            await Shows("  in its own font", wall, "[...document.fonts].some(f=>f.family.includes('Arkuzo Barlow')&&f.status==='loaded')");
            await Alike("  and looks the same in the preview", frame, overlay);
            await Shot(Path.Combine(root, "clock-en.png"));
            // The profile switcher, with a click as the host passes it on from the desktop.
            store.SaveProfile("Work");
            store.Overlay["showGpu"] = false;
            store.Overlay["showProfiles"] = true;
            store.SaveProfile("Calm");
            host.SendOverlayConfig(store.Overlay);
            await Shows("the switcher lists the profiles on the desktop", wall, overlay + ".querySelectorAll('.pf-row').length===2&&" + overlay + ".querySelectorAll('.pf-row')[1].matches('.current')");
            object surface = null;
            foreach (object s in ((IDictionary)Get(host, "_surfaces")).Values) surface = s;
            string[] at = (await Wall().ExecuteScriptAsync("(r=>Math.round((r.x+20)*devicePixelRatio)+' '+Math.round((r.y+9)*devicePixelRatio))(" + overlay + ".querySelector('.pf-row').getBoundingClientRect())")).Trim('"').Split(' ');
            var click = new { type = "profilePointer", x = int.Parse(at[0]), y = int.Parse(at[1]), click = true };
            MethodInfo post = typeof(WallpaperHost).GetMethod("PostToSurface", Private);
            post.Invoke(host, new object[] { surface, click });
            await Task.Delay(400);
            Check("  a page cannot switch without a real click", !store.IsWidgetOn("gpu"));
            Set(host, "_profileClick", Environment.TickCount);
            post.Invoke(host, new object[] { surface, click });
            await Shows("  a click switches the profile", wall, overlay + ".querySelector('.gpu-title').getBoundingClientRect().width>5&&" + overlay + ".querySelector('.pf-row.current')");
            Check("  and the switcher stays", store.IsWidgetOn("gpu") && store.IsWidgetOn("profiles"));
            Check("  the mouse is watched only while it is needed", ((Timer)Get(host, "_profileInput")).Enabled && ((Timer)Get(host, "_profileInput")).Interval == 100);
            MethodInfo tick = typeof(WallpaperHost).GetMethod("ProfileInputTick", Private);
            Stopwatch cost = Stopwatch.StartNew();
            for (int i = 0; i < 6000; i++) tick.Invoke(host, new object[] { null, null });
            Check("  and ten minutes of watching take less than half a second (" + cost.ElapsedMilliseconds + " ms)", cost.ElapsedMilliseconds < 500);
            using (FileStream f = File.Create(Path.Combine(root, "switcher-desktop.png"))) await Wall().CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, f);
            await Page.ExecuteScriptAsync("document.querySelector('#wg-settings [aria-label=\"Show the date\"]').click()");
            await Shows("  the date can be switched off", wall, "!" + overlay + ".querySelector('.cf-d')");
            using (FileStream f = File.Create(Path.Combine(root, "clock-desktop.png"))) await Wall().CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, f);

            string workshop = (string)typeof(ManagerForm).GetMethod("LocalImageUrl", Private).Invoke(_manager, new object[] { Path.Combine(app, "workshop", "LiveWeather", "image.webp") });
            await Page.ExecuteScriptAsync("window.probe=document.createElement('i');createAmbient(probe)('" + workshop + "')");
            await Shows("the colors of a theme picture from the Workshop can be read", page, "Number(probe.style.getPropertyValue('--tint'))>0");

            await Page.ExecuteScriptAsync("document.querySelector('[data-language=de]').click()");
            await Shows("the window turns German", page, "document.querySelector('[data-tab=library]').textContent.trim()==='Bibliothek'");
            await Shows("the preview turns German", page, frame + ".querySelector('.gpu-title').textContent==='Grafikkarte'");
            await Shows("the desktop turns German", wall, overlay + ".querySelector('.gpu-title').textContent==='Grafikkarte'");
            Check("the tray menu turns German", tray.ContextMenuStrip.Items[0].Text == "Arkuzo \u00f6ffnen");
            Check("the language is saved", File.ReadAllText(config).Contains("\"language\":\"de\""));
            await Shot(Path.Combine(root, "widgets-de.png"));
            using (LayoutOverlayForm f = new LayoutOverlayForm(new List<MonitorArea> { new MonitorArea { Device = "A", Bounds = new Rectangle(0, 0, 1280, 720), Primary = true } },
                new Dictionary<string, Rectangle> { { "clock", new Rectangle(100, 200, 260, 110) }, { "gpu", new Rectangle(500, 200, 260, 170) } }, null))
            using (Bitmap b = f.RenderPreviewBitmap()) b.Save(Path.Combine(root, "adjust-de.png"));

            await Page.ExecuteScriptAsync("document.querySelector('[data-language=en]').click()");
            await Shows("the window turns English again and keeps its themes", page,
                "document.querySelector('[data-tab=library]').textContent.trim()==='Library'&&document.querySelectorAll('.wp-card').length>2");
            await Shows("the desktop turns English again", wall, overlay + ".querySelector('.gpu-title').textContent==='Graphics card'");
            Check("the tray menu turns English again", tray.ContextMenuStrip.Items[0].Text == "Open Arkuzo");

            ContextMenuStrip menu = tray.ContextMenuStrip;
            MethodInfo fill = typeof(ManagerForm).GetMethod("FillTrayMenu", Private);
            Func<string, ToolStripMenuItem> item = delegate(string text) { foreach (ToolStripItem i in menu.Items) if (i.Text == text) return (ToolStripMenuItem)i; return null; };
            Func<ToolStripMenuItem> saved = delegate { ToolStripItemCollection all = item("Widget profile").DropDownItems; return (ToolStripMenuItem)all[all.Count - 1]; };
            store.Favorites.Clear();
            fill.Invoke(_manager, new object[] { menu });
            Check("no favorites: the list is off", !item("Favorites").Enabled);
            string first = store.SelectedId;
            store.ToggleFavorite(first);
            store.SaveProfile("A & B");
            item("Next theme").PerformClick();
            Check("the tray shows the next theme", store.SelectedId != first);
            fill.Invoke(_manager, new object[] { menu });
            Check("the menu follows favorites and profiles", item("Favorites").Enabled && !((ToolStripMenuItem)item("Favorites").DropDownItems[0]).Checked && saved().Text == "A && B" && saved().Checked);
            store.Overlay["clockX"] = 0.77;
            saved().PerformClick();
            Check("a profile from the tray", store.OverlayNumber("clockX", 0) != 0.77);
            item("Favorites").DropDownItems[0].PerformClick();
            Check("a favorite from the tray", store.SelectedId == first);
            item("Theme rotation").PerformClick();
            fill.Invoke(_manager, new object[] { menu });
            Check("rotation on from the tray", store.Rotation.Mode == "interval" && item("Theme rotation").Checked);
            item("Theme rotation").PerformClick();
            Check("and off", store.Rotation.Mode == "off");

            // Adjust Mode ends with the window coming back or with the app, and keeps the places both times.
            Func<int> open = delegate { int n = 0; foreach (Form f in Application.OpenForms) if (f is LayoutOverlayForm) n++; return n; };
            MethodInfo adjust = typeof(ManagerForm).GetMethod("StartWidgetLayoutMode", Private);
            adjust.Invoke(_manager, null);
            adjust.Invoke(_manager, null);
            Check("Adjust Mode opens once and hides the window", open() == 1 && !_manager.Visible);
            LayoutOverlayForm layout = null;
            foreach (Form f in Application.OpenForms) layout = layout ?? f as LayoutOverlayForm;
            Rectangle gpu = host.LatestWidgetBounds["gpu"];
            string[] steps = { "OnMouseDown", "OnMouseMove", "OnMouseUp" };
            for (int i = 0; i < 3; i++)
                typeof(LayoutOverlayForm).GetMethod(steps[i], Private).Invoke(layout, new object[] { new MouseEventArgs(MouseButtons.Left, 1,
                    gpu.Right + 2 + (i > 0 ? 150 : 0) - layout.Left, gpu.Top + gpu.Height / 2 - layout.Top, 0) });
            await Shows("a widget pulled at its edge gets exactly that width on the desktop", wall, "Math.abs(" + overlay + ".querySelector('.ov-gpu').getBoundingClientRect().width*devicePixelRatio-" + (gpu.Width + 150) + ")<14&&" +
                overlay + ".querySelector('.ov-gpu').parentNode.matches('.sized')");
            await Task.Delay(300);
            Check("  and the frame around it fits (" + gpu + " -> " + host.LatestWidgetBounds["gpu"] + ")", Math.Abs(host.LatestWidgetBounds["gpu"].Width - gpu.Width - 150) < 14 && Math.Abs(host.LatestWidgetBounds["gpu"].Height - gpu.Height) < 3);
            store.Overlay["clockX"] = 0.33;
            typeof(ManagerForm).GetMethod("RestoreFromTray", Private).Invoke(_manager, null);
            Check("opening Arkuzo ends it and saves", open() == 0 && _manager.Visible && File.ReadAllText(config).Contains("\"clockX\":0.33"));
            adjust.Invoke(_manager, null);
            store.Overlay["clockX"] = 0.44;
            Message quit = Message.Create(_manager.Handle, 0x8002, IntPtr.Zero, IntPtr.Zero);      // what the uninstaller sends
            typeof(ManagerForm).GetMethod("WndProc", Private).Invoke(_manager, new object[] { quit });
            Check("the uninstaller closes Arkuzo, which ends it and saves", _manager.IsDisposed && open() == 0 && File.ReadAllText(config).Contains("\"clockX\":0.44"));
        }

        [STAThread]
        private static void Main(string[] args)
        {
            Application.EnableVisualStyles();
            Form desktop = new Form { FormBorderStyle = FormBorderStyle.None, StartPosition = FormStartPosition.Manual, Bounds = new Rectangle(-9000, 0, 1280, 720), ShowInTaskbar = false };
            desktop.Shown += async delegate
            {
                try { await Run(args[0], args[1], desktop); }
                catch (Exception ex) { Console.WriteLine("FAIL  " + ex); _failed++; }
                Console.WriteLine(_failed == 0 ? "ALL PASSED" : _failed + " FAILED");
                Console.Out.Flush();
                Environment.Exit(_failed);
            };
            Application.Run(desktop);
        }
    }
}
