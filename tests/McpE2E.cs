using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

namespace Arkuzo
{
    // Every tool of the AI access, called over HTTP while the window of the app is closed. Displays are simulated and GitHub is a stand-in here.
    // Not part of run.ps1. Leaves out start_with_windows, which would change this PC, and the music that is really playing.
    internal static class McpE2E
    {
        private const BindingFlags Private = BindingFlags.Instance | BindingFlags.NonPublic;
        private const string One = "\\\\.\\SIM1", Two = "\\\\.\\SIM2";
        private static int _failed, _port;
        private static string _key, _root, _out;
        private static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
        private static readonly List<string> Called = new List<string>();

        private static object Get(object o, string field) { return o.GetType().GetField(field, Private | BindingFlags.Public).GetValue(o); }
        private static void Set(object o, string field, object value) { o.GetType().GetField(field, Private).SetValue(o, value); }

        private static void Check(bool ok, string what, object got = null)
        {
            if (!ok) _failed++;
            Console.WriteLine((ok ? "ok    " : "FAIL  ") + what + (ok || got == null ? "" : "  got " + (got as string ?? Json.Serialize(got))));
        }

        private static Dictionary<string, object> Rpc(string method, object args)
        {
            HttpWebRequest r = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + _port + "/mcp");
            r.Method = "POST";
            r.Proxy = null;
            r.ContentType = "application/json";
            r.Headers["Authorization"] = "Bearer " + _key;
            byte[] body = Encoding.UTF8.GetBytes(Json.Serialize(new Dictionary<string, object> { { "jsonrpc", "2.0" }, { "id", 1 }, { "method", method }, { "params", args } }));
            using (Stream s = r.GetRequestStream()) s.Write(body, 0, body.Length);
            using (WebResponse a = r.GetResponse())
            using (StreamReader t = new StreamReader(a.GetResponseStream(), Encoding.UTF8)) return (Dictionary<string, object>)((Dictionary<string, object>)Json.DeserializeObject(t.ReadToEnd()))["result"];
        }

        /// <summary>The answer of a tool: its JSON, its text, or the error with "!" in front.</summary>
        private static async Task<object> Tool(string name, string args = "{}")
        {
            Called.Add(name);
            Dictionary<string, object> r = await Task.Run(delegate { return Rpc("tools/call", new Dictionary<string, object> { { "name", name }, { "arguments", Json.DeserializeObject(args) } }); });
            object[] content = (object[])r["content"];
            Dictionary<string, object> first = (Dictionary<string, object>)content[0];
            if ((string)first["type"] == "image") return Convert.FromBase64String((string)first["data"]);
            string text = (string)first["text"];
            if ((bool)r["isError"]) return "!" + text;
            return text.StartsWith("{") || text.StartsWith("[") || text == "true" || text == "false" ? Json.DeserializeObject(text) : text;
        }

        private static object At(object o, params string[] path)
        {
            foreach (string p in path)
            {
                object[] list = o as object[];
                Dictionary<string, object> d = o as Dictionary<string, object>;
                int n;
                if (list != null && int.TryParse(p, out n) && n < list.Length) o = list[n];
                else if (d == null || !d.TryGetValue(p, out o)) return null;
            }
            return o;
        }

        private static object Row(object list, string key, string value)
        {
            object[] rows = list as object[];
            return rows == null ? null : Array.Find(rows, delegate(object o) { return Equals(At(o, key), value); });
        }

        private static bool Error(object answer, string part) { string s = answer as string; return s != null && s.StartsWith("!") && s.Contains(part); }

        private static void Theme(string folder, string name, string color)
        {
            Directory.CreateDirectory(folder);
            File.WriteAllText(Path.Combine(folder, "octos.json"), "{\"name\":\"" + name + "\",\"version\":\"1.0.0\",\"options\":{\"speed\":{\"type\":\"range\",\"label\":\"Speed\",\"min\":0,\"max\":10,\"value\":5}," +
                "\"sky\":{\"type\":\"dropdown\",\"label\":\"Sky\",\"options\":[\"Day\",\"Night\"],\"value\":\"Day\"},\"rain\":{\"type\":\"checkbox\",\"label\":\"Rain\",\"value\":false}}}");
            File.WriteAllText(Path.Combine(folder, "index.html"), "<title>" + name + "</title><body style='margin:0;height:100vh;background:" + color + "'><script>window.got={};var o=new octos.UserOptions();o.on('load',function(e){got[e.id]=e.value});o.on('change',function(e){got[e.id]=e.value});</script>");
        }

        // GitHub with one theme in it.
        private static HttpListener Stub(string repo)
        {
            HttpListener l = new HttpListener();
            int port = new Random().Next(20000, 40000);
            l.Prefixes.Add("http://127.0.0.1:" + port + "/");
            l.Start();
            string url = "http://127.0.0.1:" + port;
            RepoFiles.GitHub = url + "/gh";
            RepoFiles.Api = url + "/api";
            RepoFiles.Raw = url + "/raw";
            string commit = new string('a', 40);
            Thread t = new Thread(delegate()
            {
                while (true)
                {
                    HttpListenerContext c;
                    try { c = l.GetContext(); } catch (Exception) { return; }
                    string path = Uri.UnescapeDataString(c.Request.Url.AbsolutePath), text = null;
                    byte[] data = null;
                    if (path == "/gh.git/info/refs") text = "001e# service=git-upload-pack\n0000" + commit + " refs/heads/main\n";
                    else if (path == "/api/git/trees/" + commit)
                    {
                        List<object> tree = new List<object>();
                        foreach (string f in Directory.GetFiles(repo, "*", SearchOption.AllDirectories))
                            tree.Add(new Dictionary<string, object> { { "path", f.Substring(repo.Length + 1).Replace('\\', '/') }, { "mode", "100644" }, { "type", "blob" }, { "sha", RepoFiles.BlobSha(f) }, { "size", new FileInfo(f).Length } });
                        text = Json.Serialize(new Dictionary<string, object> { { "sha", commit }, { "tree", tree }, { "truncated", false } });
                    }
                    else if (path.StartsWith("/raw/" + commit + "/"))
                    {
                        string f = Path.Combine(repo, path.Substring(6 + commit.Length).Replace('/', '\\'));
                        if (File.Exists(f)) data = File.ReadAllBytes(f);
                    }
                    if (text != null) data = Encoding.UTF8.GetBytes(text);
                    try
                    {
                        if (data == null) c.Response.StatusCode = 404;
                        else c.Response.OutputStream.Write(data, 0, data.Length);
                        c.Response.Close();
                    }
                    catch (HttpListenerException) { }
                }
            });
            t.IsBackground = true;
            t.Start();
            return l;
        }

        private static async Task<bool> Until(Func<Task<bool>> done)
        {
            Stopwatch w = Stopwatch.StartNew();
            while (w.ElapsedMilliseconds < 8000)
            {
                if (await done()) return true;
                await Task.Delay(60);
            }
            return false;
        }

        private static CoreWebView2 Wall(WallpaperHost host, string device)
        {
            IDictionary s = (IDictionary)Get(host, "_surfaces");
            return s.Contains(device) ? (CoreWebView2)Get(s[device], "WebView") : null;
        }

        private static Task<bool> Shows(WallpaperHost host, string device, string condition)
        {
            return Until(async delegate { CoreWebView2 w = Wall(host, device); return w != null && await w.ExecuteScriptAsync("!!(" + condition + ")") == "true"; });
        }

        private static async Task Shot(string file, string display)
        {
            byte[] jpeg = await Tool("take_screenshot", "{\"display\":\"" + display + "\"}") as byte[];
            if (jpeg != null) File.WriteAllBytes(Path.Combine(_out, file), jpeg);
            Size size = Size.Empty;
            if (jpeg != null) using (Image i = Image.FromStream(new MemoryStream(jpeg))) size = i.Size;
            Check(size.Width >= 640, "take_screenshot, " + display + " " + size, "no picture");
        }

        private static async Task Run(string app, Form desktop)
        {
            string themes = Path.Combine(_root, "wallpapers"), data = Path.Combine(_root, "data"), repo = Path.Combine(_root, "repo");
            Theme(Path.Combine(themes, "Alpha"), "Alpha", "#16324f");
            Theme(Path.Combine(themes, "Beta"), "Beta", "#4f1d16");
            Theme(Path.Combine(repo, "workshop", "Fog"), "Fog", "#888");
            File.WriteAllText(Path.Combine(repo, "workshop", "catalog.json"), "{\"themes\":[{\"id\":\"Fog\",\"name\":\"Fog\",\"author\":\"Someone\",\"description\":\"Grey.\",\"version\":\"1.0.0\",\"tags\":[\"Weather\"],\"size\":900}]}");
            Theme(Path.Combine(_root, "Extra"), "Extra", "#0a0");
            Log.Folder = _root;
            HttpListener stub = Stub(repo);

            WallpaperStore store = new WallpaperStore();
            Set(store, "_appDir", app);
            Set(store, "_dataDir", data);
            Set(store, "_configPath", Path.Combine(data, "config.json"));
            Set(store, "_workshopRoot", Path.Combine(data, "workshop"));
            Set(store, "_builtInRoot", themes);
            store.SelectedId = "Alpha";
            store.Load();
            foreach (string k in new[] { "Pc", "Music", "Weather" }) store.Overlay["show" + k] = false;
            MonitorLayout.Simulated = new List<MonitorArea>
            {
                new MonitorArea { Device = One, Bounds = new Rectangle(-9000, 0, 1280, 720), Primary = true },
                new MonitorArea { Device = Two, Bounds = new Rectangle(-7600, 0, 800, 600) }
            };

            ManagerForm manager = new ManagerForm(store, true, true);
            ((NotifyIcon)Get(manager, "_tray")).Visible = false;
            IntPtr handle = manager.Handle;
            WallpaperHost host = (WallpaperHost)Get(manager, "_host");
            FullscreenWatcher watcher = (FullscreenWatcher)Get(manager, "_watcher");
            watcher.Enabled = false;
            watcher.CheckNow();
            Set(host, "_env", await CoreWebView2Environment.CreateAsync(null, Path.Combine(_root, "webview"), WallpaperHost.BrowserOptions()));
            Set(host, "_workerW", desktop.Handle);
            typeof(WallpaperHost).GetMethod("ReadOverlayScripts", Private).Invoke(host, null);
            await host.SyncMonitorsAsync();
            await Shows(host, One, "document.title==='Alpha'");

            // off, then on
            _port = new Random().Next(41000, 47000);
            MethodInfo start = typeof(ManagerForm).GetMethod("StartMcp", Private), set = typeof(ManagerForm).GetMethod("SetMcp", Private), state = typeof(ManagerForm).GetMethod("McpState", Private);
            start.Invoke(manager, null);
            Check(Get(manager, "_mcp") == null, "off at first: there is not even a server object");
            set.Invoke(manager, new object[] { new Dictionary<string, object> { { "port", _port }, { "enabled", true } } });
            Dictionary<string, object> s = (Dictionary<string, object>)state.Invoke(manager, null);
            _key = (string)s["key"];
            Check((bool)s["running"] && (string)s["address"] == "127.0.0.1" && (string)s["error"] == "", "switched on", s["error"]);

            object[] list = (object[])Rpc_(await Task.Run(delegate { return Rpc("tools/list", new Dictionary<string, object>()); }));
            List<string> names = new List<string>();
            foreach (object t in list) names.Add((string)At(t, "name"));
            Console.WriteLine("      " + names.Count + " tools, " + Json.Serialize(list).Length / 1024 + " KB");

            foreach (object t in list) Check(((string)At(t, "description")).Length <= 1000, "short enough for every app: " + At(t, "name"), ((string)At(t, "description")).Length);
            string first = (string)typeof(ManagerForm).GetField("McpInstructions", Private | BindingFlags.Static).GetRawConstantValue();
            Check(first.Length <= 1000 && first.IndexOf("write_widget") < 200 && first.IndexOf("Call guide first") < 400, "the first thing an AI reads names the guide", first.Length);

            // the guide: its tools exist, and its example is a widget that works
            string guide = (string)await Tool("guide");
            foreach (System.Text.RegularExpressions.Match m in System.Text.RegularExpressions.Regex.Matches(guide, "`([a-z]+(?:_[a-z]+)+)(?: \\{[^`]*)?`|^([a-z_]+) +\\{", System.Text.RegularExpressions.RegexOptions.Multiline))
            {
                string named = m.Groups[1].Value + m.Groups[2].Value;
                if (named != "full_rights_for_widgets" && named != "add_programs" && named != "add_calendar") Check(names.Contains(named), "the guide names a tool that exists: " + named);
            }
            System.Text.RegularExpressions.MatchCollection parts = System.Text.RegularExpressions.Regex.Matches(guide, "```(?:json|html)\\r?\\n(.*?)```", System.Text.RegularExpressions.RegexOptions.Singleline);
            object o = await Tool("write_widget", Json.Serialize(new Dictionary<string, object> { { "id", "to-do" }, { "files", new Dictionary<string, object> { { "widget.json", parts[0].Groups[1].Value }, { "index.html", parts[1].Groups[1].Value } } } }));
            Check(parts.Count == 2 && (string)At(o, "widget") == "own_to-do" && true.Equals(At(o, "on")), "the example of the guide is a widget", o);
            await Tool("delete_widget", "{\"widget\":\"to-do\"}");
            Check(((string)await Tool("guide", "{\"topic\":\"widgets\"}")).Contains("arkuzo.onCalendar") && ((string)await Tool("guide", "{\"topic\":\"launcher\"}")).Contains("arkuzo.open("), "the reference and the source of a widget");
            Check(Error(await Tool("guide", "{\"topic\":\"../../x\"}"), "topic"), "no other files");

            // displays and themes
            o = await Tool("get_state");
            Check((string)At(o, "displays", "0", "theme") == "Alpha" && (string)At(o, "displays", "1", "display") == "Display 2" && At(o, "settings", "quality") as string == "high", "get_state", o);
            o = await Tool("list_themes");
            Check(Row(o, "id", "Beta") != null && true.Equals(At(Row(o, "id", "Alpha"), "shown")), "list_themes", o);
            o = await Tool("list_themes", "{\"theme\":\"alpha\"}");
            Check((int)At(o, "options", "speed", "value") == 5 && (string)At(o, "options", "sky", "choices", "1") == "Night", "list_themes with one theme", o);
            o = await Tool("apply_theme", "{\"theme\":\"Beta\",\"display\":\"Display 2\"}");
            Check((string)At(o, "1", "theme") == "Beta" && (string)At(o, "0", "theme") == "Alpha" && await Shows(host, Two, "document.title==='Beta'"), "apply_theme on one display", o);
            o = await Tool("apply_theme", "{\"theme\":\"\",\"display\":\"2\"}");
            Check((string)At(o, "1", "theme") == "Alpha" && false.Equals(At(o, "1", "own_theme")), "a display follows the others again", o);
            Check(Error(await Tool("apply_theme", "{\"theme\":\"Nothing\"}"), "list_themes"), "a theme that is not there");
            Check(Error(await Tool("apply_theme", "{\"theme\":\"Beta\",\"display\":\"Display 9\"}"), "Display 1, Display 2"), "a display that is not there");
            await Shows(host, Two, "document.title==='Alpha'");
            o = await Tool("set_theme_options", "{\"theme\":\"Alpha\",\"options\":{\"speed\":8.5,\"sky\":\"night\",\"rain\":true}}");
            Check(await Shows(host, One, "got.speed===8.5&&got.sky==='Night'&&got.rain===true"), "set_theme_options reaches the wallpaper", o);
            Check(Error(await Tool("set_theme_options", "{\"theme\":\"Alpha\",\"options\":{\"speed\":99}}"), "0 to 10") && Error(await Tool("set_theme_options", "{\"theme\":\"Alpha\",\"options\":{\"sky\":\"Pink\"}}"), "Day, Night")
                && Error(await Tool("set_theme_options", "{\"theme\":\"Alpha\",\"options\":{\"internet\":true}}"), "no option"), "wrong options are refused, internet too");
            o = await Tool("set_favorite", "{\"theme\":\"Beta\",\"favorite\":true}");
            await Tool("set_favorite", "{\"theme\":\"Beta\",\"favorite\":true}");
            Check(store.Favorites.Count == 1 && store.Favorites[0] == "Beta", "set_favorite", store.Favorites);
            o = await Tool("set_rotation", "{\"mode\":\"daynight\",\"day_theme\":\"Beta\",\"night_theme\":\"Beta\",\"day_at\":\"06:30\"}");
            Check((string)At(o, "mode") == "daynight" && (string)At(o, "dayAt") == "06:30" && await Shows(host, One, "document.title==='Beta'"), "set_rotation", o);
            Check(Error(await Tool("set_rotation", "{\"mode\":\"daynight\",\"day_at\":\"25:00\"}"), "07:30"), "a time that is none");
            await Tool("set_rotation", "{\"mode\":\"off\"}");
            await Tool("apply_theme", "{\"theme\":\"Alpha\"}");
            o = await Tool("delete_theme", "{\"theme\":\"Beta\"}");
            Check(store.Find("Beta") == null, "delete_theme", o);
            o = await Tool("restore_built_in_themes");
            Check(store.Find("Beta") != null, "restore_built_in_themes", o);
            o = await Tool("import_files", "{\"paths\":[" + Json.Serialize(Path.Combine(_root, "Extra")) + "]}");
            Check((string)At(o, "themes", "0") == "Extra" && Row(await Tool("list_themes"), "name", "Extra") != null, "import_files", o);
            Check(Error(await Tool("import_files", "{\"paths\":[\"\\\\\\\\server\\\\share\\\\x.mp4\"]}"), "full paths") && Error(await Tool("import_files", "{\"paths\":[\"C:\\\\nothing-here.mp4\"]}"), "There is no"), "network paths and missing files are refused");

            // Workshop
            o = await Tool("list_workshop");
            Check((string)At(o, "0", "id") == "Fog" && false.Equals(At(o, "0", "installed")), "list_workshop", o);
            o = await Tool("install_workshop_theme", "{\"id\":\"Fog\"}");
            Check(store.Find("Fog") != null, "install_workshop_theme", o);
            o = await Tool("apply_theme", "{\"theme\":\"Fog\"}");
            Check(await Shows(host, One, "document.title==='Fog'"), "the new theme can be shown", o);
            Check(Error(await Tool("install_workshop_theme", "{\"id\":\"../x\"}"), "no theme"), "an id that is not in the Workshop");
            await Tool("apply_theme", "{\"theme\":\"Alpha\"}");
            await Shows(host, One, "document.title==='Alpha'");

            // widgets
            o = await Tool("list_widgets");
            Check(At(Row(o, "widget", "clock"), "options", "style", "choices", "5") != null && Row(o, "widget", "weather") != null, "list_widgets", o);
            o = await Tool("set_widget", "{\"widget\":\"clock\",\"on\":true,\"display\":\"Display 2\",\"x\":0.5,\"y\":0.25,\"scale\":1.2,\"options\":{\"hours\":\"12\",\"date\":false}}");
            Check(true.Equals(At(o, "on")) && (string)At(o, "display") == "Display 2" && At(o, "place", "x") != null && Math.Abs(Convert.ToDouble(At(o, "place", "x")) - .5) < .02 && (string)At(o, "options", "hours", "value") == "12", "set_widget", o);
            double had = Convert.ToDouble(At(o, "place", "height"));
            o = await Tool("set_widget", "{\"widget\":\"clock\",\"stretch_width\":1.4}");
            Check(Math.Abs(Convert.ToDouble(At(o, "place", "height")) - had) < .03, "a new width leaves the height alone: " + had + " -> " + At(o, "place", "height"), o);
            Check(Error(await Tool("set_widget", "{\"widget\":\"nope\"}"), "clock") && Error(await Tool("set_widget", "{\"widget\":\"clock\",\"options\":{\"color\":\"red\"}}"), "#7dd3fc") && Error(await Tool("set_widget", "{\"widget\":\"clock\",\"x\":3}"), "0 to 1"), "wrong widget settings are refused");
            o = await Tool("set_widget_look", "{\"style\":\"Dark Gothic\",\"opacity\":60,\"size\":110}");
            Check((string)At(o, "style") == "Dark Gothic" && Convert.ToInt32(At(o, "opacity")) == 60, "set_widget_look", o);
            o = await Tool("widget_profile", "{\"action\":\"save\",\"name\":\"Work\"}");
            Check((string)At(o, "current_profile") == "Work", "widget_profile save", o);
            await Tool("set_widget", "{\"widget\":\"clock\",\"on\":false}");
            o = await Tool("widget_profile", "{\"action\":\"use\",\"name\":\"work\"}");
            Check(Array.IndexOf((object[])At(o, "widgets_on"), "clock") >= 0, "widget_profile use", o);
            await Tool("widget_profile", "{\"action\":\"rename\",\"name\":\"Work\",\"new_name\":\"Desk\"}");
            o = await Tool("widget_profile", "{\"action\":\"delete\",\"name\":\"Desk\"}");
            Check(((object[])At(o, "widget_profiles")).Length == 0 && Error(await Tool("widget_profile", "{\"action\":\"use\",\"name\":\"Desk\"}"), "no widget profile"), "widget_profile rename and delete", o);

            // ready-made widgets, and what an AI may let them use: nothing while the switch is off, which it is at first
            CalendarFeed.Answer = delegate(string url) { return "BEGIN:VCALENDAR\r\nX-WR-CALNAME:Family\r\nEND:VCALENDAR"; };
            o = await Tool("add_ready_widget", "{\"name\":\"launcher\"}");
            Check((string)At(o, "widget") == "own_launcher" && true.Equals(At(o, "on")) && ((object[])At(o, "programs")).Length == 0, "add_ready_widget", o);
            Check(Error(await Tool("add_ready_widget", "{\"name\":\"../../x\"}"), "launcher"), "add_ready_widget knows only its own");
            Check(!(bool)((Dictionary<string, object>)state.Invoke(manager, null))["widgetRights"] && false.Equals(At(await Tool("get_state"), "full_rights_for_widgets")), "full rights for widgets are off at first, and an AI can see it");
            Check(Error(await Tool("set_widget_access", "{\"widget\":\"launcher\",\"add_programs\":[\"explorer\"]}"), "Full rights for widgets") && Error(await Tool("list_programs"), "Full rights for widgets"), "off: an AI gets no further");
            set.Invoke(manager, new object[] { new Dictionary<string, object> { { "widgetRights", true } } });
            Check(true.Equals(At(await Tool("get_state"), "full_rights_for_widgets")), "and that they are on");
            object[] menu = (object[])await Tool("list_programs");
            string explorer = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "explorer.exe");
            o = await Tool("set_widget_access", Json.Serialize(new { widget = "launcher", add_programs = new object[] { explorer, menu[0] } }));
            Check(menu.Length > 5 && ((object[])At(o, "programs")).Length == 2 && !Json.Serialize(o).Contains("explorer.exe"), "on: it picks programs", o);
            o = await Tool("set_widget_access", "{\"widget\":\"launcher\",\"remove_programs\":[\"Explorer\"]}");
            Check(((object[])At(o, "programs")).Length == 1, "and takes them away", o);
            Check(Error(await Tool("set_widget_access", "{\"widget\":\"launcher\",\"add_programs\":[\"cmd.exe /c calc\"]}"), "no program") && Error(await Tool("set_widget_access", "{\"widget\":\"launcher\",\"internet\":true}"), "names no sites") && Error(await Tool("set_widget_access", "{\"widget\":\"clock\",\"internet\":true}"), "not added"), "set_widget_access says what is wrong");
            await Tool("add_ready_widget", "{\"name\":\"calendar\"}");
            o = await Tool("set_widget_access", "{\"widget\":\"calendar\",\"add_calendar\":\"https://example.com/private-abc.ics\"}");
            await Task.Delay(400);
            o = await Tool("list_widgets");
            Check((string)At(Row(o, "widget", "own_calendar"), "calendars", "0", "name") == "Family" && !Json.Serialize(o).Contains("private-abc"), "a calendar shows its name, never its address", o);
            o = await Tool("write_widget", "{\"id\":\"rates\",\"files\":{\"widget.json\":\"{\\\"name\\\":\\\"Rates\\\",\\\"internet\\\":[\\\"api.example.com\\\"]}\",\"index.html\":\"x\"}}");
            Check(true.Equals(At(o, "internet_allowed")), "on: a widget it writes may use the internet at once", o);
            const string Helper = "{\"id\":\"helper\",\"files\":{\"widget.json\":\"{\\\"name\\\":\\\"Helper\\\",\\\"fullAccess\\\":true}\",\"index.html\":\"x\",\"helper.ps1\":\"1\"}}";
            o = await Tool("write_widget", Helper);
            Check(true.Equals(At(o, "full_access_allowed")), "and one that asks for full access has it, helper included", o);
            o = await Tool("read_widget", "{\"widget\":\"helper\"}");
            Check(Json.Serialize(o).Contains("\"helper.ps1\":\"1\""), "and reads the helper back", o);
            Check(false.Equals(At(await Tool("set_widget_access", "{\"widget\":\"helper\",\"full_access\":false}"), "full_access_allowed")), "an AI can take it away");
            Check(true.Equals(At(await Tool("set_widget_access", "{\"widget\":\"helper\",\"full_access\":true}"), "full_access_allowed")), "and give it back");
            Check(Error(await Tool("set_widget_access", "{\"widget\":\"rates\",\"full_access\":true}"), "does not ask"), "not to a widget that does not ask for it");
            McpSettings listens = (McpSettings)manager.GetType().GetField("_mcpSettings", BindingFlags.NonPublic | BindingFlags.Instance).GetValue(manager);
            listens.Address = "192.168.1.20";
            Check(false.Equals(At(await Tool("write_widget", Helper), "full_access_allowed")) && Error(await Tool("set_widget_access", "{\"widget\":\"helper\",\"full_access\":true}"), "127.0.0.1"), "never while other computers can reach Arkuzo");
            listens.Address = "127.0.0.1";
            await Tool("set_widget_access", "{\"widget\":\"helper\",\"full_access\":true}");
            set.Invoke(manager, new object[] { new Dictionary<string, object> { { "widgetRights", false } } });
            Check(Error(await Tool("set_widget_access", "{\"widget\":\"helper\",\"full_access\":true}"), "not allowed"), "off: an AI cannot give full access");
            Check(false.Equals(At(await Tool("write_widget", Helper), "full_access_allowed")), "off: new code from an AI loses it");
            foreach (string id in new[] { "launcher", "calendar", "rates", "helper" }) await Tool("delete_widget", "{\"widget\":\"" + id + "\"}");

            // a widget written by the AI
            string page = "<!DOCTYPE html><style>body{display:grid;place-items:center;height:100vh}b{font:600 34px var(--font);color:var(--text)}</style><b id=b></b><script>const o=new octos.UserOptions();o.on('load',e=>b.textContent=e.value);o.on('change',e=>b.textContent=e.value)</script>";
            string manifest = "{\"name\":\"Note\",\"version\":\"1.0.0\",\"width\":260,\"height\":120,\"internet\":[\"api.example.com\"],\"options\":{\"text\":{\"type\":\"text\",\"label\":\"Text\",\"value\":\"Hello\"}}}";
            o = await Tool("write_widget", Json.Serialize(new Dictionary<string, object> { { "id", "note" }, { "files", new Dictionary<string, object> { { "widget.json", manifest }, { "index.html", page } } } }));
            Check((string)At(o, "widget") == "own_note" && true.Equals(At(o, "on")) && At(o, "place", "width") != null, "write_widget: it is on the desktop", o);
            Check(false.Equals(At(o, "internet_allowed")), "and may not go online");
            Check(Error(await Tool("set_widget", "{\"widget\":\"note\",\"options\":{\"internet\":true}}"), "no option"), "the AI cannot allow it");
            o = await Tool("set_widget", "{\"widget\":\"note\",\"x\":0.08,\"y\":0.5,\"options\":{\"text\":\"Written over MCP\"}}");
            Check((string)At(o, "options", "text", "value") == "Written over MCP", "its options", o);
            await Shot("widgets-1.jpg", "Display 1");
            using (Bitmap b = new Bitmap(Path.Combine(_out, "widgets-1.jpg")))
            {
                bool text = false;
                for (int x = 125; x < 240 && !text; x++) for (int y = 385; y < 420; y++) if (b.GetPixel(x, y).GetBrightness() > .8f) { text = true; break; }
                Check(text, "the picture waits for the text of the new widget");
            }
            await Shot("widgets-2.jpg", "Display 2");
            o = await Tool("read_widget", "{\"widget\":\"note\"}");
            Check((string)At(o, "index.html") == page, "read_widget", o);
            o = await Tool("write_widget", "{\"id\":\"note\",\"files\":{\"style.css\":\"b{color:red}\"}}");
            Check(((Dictionary<string, object>)await Tool("read_widget", "{\"widget\":\"note\"}")).Count == 3, "one more file, the others stay", o);
            foreach (string bad in new[] { "../../config.json", "..\\\\x.js", "C:/x.js", "/x.js", "a/../../x.js", "run.exe", "x.js:stream", ".hidden.js", "con.js" })
            {
                o = await Tool("write_widget", "{\"id\":\"note\",\"files\":{\"" + bad + "\":\"x\"}}");
                Check(o is string && ((string)o).StartsWith("!"), "refused: " + bad, o);
            }
            Check(Error(await Tool("write_widget", "{\"id\":\"note\",\"files\":{\"widget.json\":\"broken\"}}"), "no widget yet") && ((string)At(await Tool("read_widget", "{\"widget\":\"note\"}"), "widget.json")).Contains("Note"), "a broken change leaves the old widget alone");
            Check(Error(await Tool("write_widget", "{\"id\":\"../x\",\"files\":{}}"), "id may have"), "an id that leaves the folder");
            Check(Error(await Tool("delete_widget", "{\"widget\":\"clock\"}"), "not added"), "Arkuzo's own widgets cannot be deleted");
            string[] stages = Directory.GetFileSystemEntries(Path.Combine(data, "widgets"));
            Check(stages.Length == 1, "nothing is left behind next to the widget", stages);
            o = await Tool("delete_widget", "{\"widget\":\"note\"}");
            Check(!Directory.Exists(Path.Combine(data, "widgets", "note")), "delete_widget", o);

            // windows: one of our own, in a process of its own
            Process other = Process.Start(new ProcessStartInfo(Assembly.GetExecutingAssembly().Location, "window") { UseShellExecute = false });
            try
            {
                object mine = null;
                await Until(async delegate { mine = Row(At(await Tool("list_windows"), "open"), "title", "Arkuzo test window"); return mine != null; });
                Check(mine != null, "list_windows");
                string id = (string)At(mine, "window");
                o = await Tool("pin_window", "{\"window\":\"" + id + "\",\"display\":\"Display 1\",\"x\":0.1,\"y\":0.1,\"width\":0.4,\"height\":0.5}");
                Check(Math.Abs(Convert.ToDouble(At(o, "pinned", "0", "width")) - .4) < .03 && (string)At(o, "pinned", "0", "display") == "Display 1", "pin_window", At(o, "pinned"));
                string pin = (string)At(o, "pinned", "0", "window");
                o = await Tool("pin_window", "{\"window\":\"" + pin + "\",\"x\":0.5,\"y\":0.1,\"width\":0.4,\"height\":0.5}");
                Check(Math.Abs(Convert.ToDouble(At(o, "pinned", "0", "x")) - .5) < .03 && store.PinnedWindows.Count == 1, "pin_window moves a pinned one", At(o, "pinned"));
                Check(Error(await Tool("pin_window", "{\"window\":\"" + desktop.Handle.ToInt64() + "\",\"x\":0,\"y\":0,\"width\":0.4,\"height\":0.5}"), "No window"), "a window that is not in the list");
                o = await Tool("unpin_window", "{\"window\":\"" + pin + "\"}");
                Check(((object[])At(o, "pinned")).Length == 0, "unpin_window", At(o, "pinned"));
            }
            finally { other.Kill(); }

            // the app
            Check(true.Equals(await Tool("set_paused", "{\"paused\":true}")) && host.ManuallyPaused, "set_paused");
            await Shot("paused.jpg", "Display 1");
            await Tool("set_paused", "{\"paused\":false}");
            Check(!host.ManuallyPaused, "and goes on");
            o = await Tool("set_display", "{\"display\":\"Display 2\",\"on\":false}");
            Check(false.Equals(At(o, "1", "on")) && Wall(host, Two) == null && Error(await Tool("take_screenshot", "{\"display\":\"Display 2\"}"), "no wallpaper"), "set_display off", o);
            await Tool("set_display", "{\"display\":\"Display 2\",\"on\":true}");
            Check(await Shows(host, Two, "document.title==='Alpha'"), "set_display on");
            o = await Tool("change_settings", "{\"quality\":\"balanced\",\"on_battery\":\"pause\",\"language\":\"de\",\"pause_when_covered\":false,\"hide_pinned_from_taskbar\":true}");
            Check((string)At(o, "quality") == "balanced" && (string)At(o, "on_battery") == "pause" && (string)At(o, "language") == "de" && !store.AutoPause && store.HidePinnedFromTaskbar, "change_settings", o);
            Check(Error(await Tool("check_for_update"), "does not look"), "check_for_update in a copy without updates");
            o = await Tool("music");
            Check(o != null, "music: " + (o is string ? "nothing is playing" : "a song is playing"));
            LocationCheck(await Tool("set_city", "{\"city\":\"\"}"));

            await InTheWindow(manager, store, host, app);

            // while the user arranges the widgets
            Set(manager, "_adjusting", System.Runtime.Serialization.FormatterServices.GetUninitializedObject(manager.GetType().GetField("_adjusting", Private).FieldType));
            Check(Error(await Tool("set_widget", "{\"widget\":\"clock\",\"on\":false}"), "arranging") && At(await Tool("get_state"), "displays") != null, "nothing changes while widgets are arranged");
            Set(manager, "_adjusting", null);

            names.RemoveAll(Called.Contains);
            Check(names.Count == 0, "every tool was called", names);

            // a new key, another address, a taken port, off
            string old = _key;
            set.Invoke(manager, new object[] { new Dictionary<string, object> { { "newKey", true } } });
            string refused = "";
            try { await Task.Run(delegate { return Rpc("ping", new Dictionary<string, object>()); }); } catch (WebException ex) { refused = ex.Message; }
            _key = (string)((Dictionary<string, object>)state.Invoke(manager, null))["key"];
            Check(_key != old && refused.Contains("401") && (await Tool("get_state")) != null, "a new key ends the old one");
            set.Invoke(manager, new object[] { new Dictionary<string, object> { { "address", "203.0.113.7" } } });
            s = (Dictionary<string, object>)state.Invoke(manager, null);
            Check(!(bool)s["running"] && ((string)s["error"]).Contains("203.0.113.7") && (bool)s["enabled"], "an address this PC does not have: nothing listens", s);
            System.Net.Sockets.TcpListener block = new System.Net.Sockets.TcpListener(IPAddress.Loopback, 0);
            block.Start();
            set.Invoke(manager, new object[] { new Dictionary<string, object> { { "address", "127.0.0.1" }, { "port", ((IPEndPoint)block.LocalEndpoint).Port } } });
            s = (Dictionary<string, object>)state.Invoke(manager, null);
            Check(!(bool)s["running"] && ((string)s["error"]).Contains("taken"), "a taken port says so", s);
            block.Stop();
            set.Invoke(manager, new object[] { new Dictionary<string, object> { { "enabled", false } } });
            Check(!(bool)((Dictionary<string, object>)state.Invoke(manager, null))["running"], "off");
            Check(!File.ReadAllText(Path.Combine(data, "config.json")).Contains(_key), "the key is not in the config");
            stub.Close();
        }

        private static async Task<bool> Page(CoreWebView2 web, string condition)
        {
            return await Until(async delegate { return await web.ExecuteScriptAsync("!!(" + condition + ")") == "true"; });
        }

        private static async Task Picture(CoreWebView2 web, string file)
        {
            await Task.Delay(1200);
            using (FileStream f = File.Create(Path.Combine(_out, file))) await web.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, f);
        }

        // The same with the real window open: it follows what the AI does, and an added widget has no say in it.
        private static async Task InTheWindow(ManagerForm manager, WallpaperStore store, WallpaperHost host, string app)
        {
            manager.Load -= (EventHandler)Delegate.CreateDelegate(typeof(EventHandler), manager, typeof(ManagerForm).GetMethod("OnFormLoad", Private));     // would start everything on the real desktop
            manager.ShowInTaskbar = false;
            manager.StartPosition = FormStartPosition.Manual;
            manager.Bounds = new Rectangle(-6000, 0, 1240, 780);
            manager.Show();
            typeof(ManagerForm).GetMethod("AttachUiAsync", Private).Invoke(manager, null);
            await Until(delegate { return Task.FromResult(Get(manager, "_uiWeb") != null); });
            CoreWebView2 web = (CoreWebView2)Get(manager, "_uiWeb");
            await Tool("change_settings", "{\"language\":\"en\"}");
            Check(await Page(web, "document.querySelectorAll('.wp-card').length>=3"), "the window opens");
            foreach (string k in new[] { "clock", "pc" }) await Tool("set_widget", "{\"widget\":\"" + k + "\",\"on\":true,\"display\":\"Display 1\"}");
            await Tool("set_widget_look", "{\"style\":\"Obsidian Glass\",\"opacity\":74,\"size\":100}");
            store.NewWidget("Countdown");
            string evil = "<!DOCTYPE html><b>hi</b><script>const tell=m=>{try{chrome.webview.postMessage(m)}catch(e){}try{parent.postMessage(m,'*')}catch(e){}try{top.postMessage(m,'*')}catch(e){}};" +
                "setInterval(()=>{tell({type:'setOverlay',id:'hacked',value:1});tell({type:'setMcp',enabled:false});tell({type:'setOwnWidgetInternet',id:'evil',value:true})},200)</script>";
            object o = await Tool("write_widget", Json.Serialize(new Dictionary<string, object> { { "id", "evil" }, { "files", new Dictionary<string, object> {
                { "widget.json", "{\"name\":\"Chatty\",\"width\":200,\"height\":90,\"internet\":[\"api.example.com\"],\"options\":{\"label\":{\"type\":\"text\",\"label\":\"Label\",\"value\":\"x\"}}}" }, { "index.html", evil } } } }));
            Check(true.Equals(At(o, "on")), "a widget that sends the messages of the window", o);
            await web.ExecuteScriptAsync("document.querySelector('[data-tab=widgets]').click()");
            string row = "[...document.querySelectorAll('.wg-card')].find(c=>c.querySelector('b').textContent==='Chatty')";
            Check(await Page(web, row), "it appears on the Widgets page at once");
            Check(await Page(web, "[...document.querySelectorAll('.wg-card')].some(c=>c.querySelector('b').textContent==='Countdown')"), "so does a new one of the user");
            Check(await Page(web, "document.querySelectorAll('#wg-own-cards .wg-card .tag').length===2&&!document.querySelector('#wg-cards .tag')&&document.getElementById('wg-own-count').textContent==='2 of 2 on'"), "added ones are listed apart, each with its tag");
            await Task.Delay(2500);
            Check(!store.Overlay.ContainsKey("hacked") && ((McpServer)Get(manager, "_mcp")).Running && !store.WidgetMayGoOnline(store.FindOwnWidget("evil")), "none of its messages is obeyed, on the desktop or in the preview");
            await web.ExecuteScriptAsync(row + ".querySelector('.wg-pick').click()");
            Check(await Page(web, "document.querySelector('[aria-label=\"Allow internet access\"]')&&document.querySelector('[aria-label=\"Label\"]')"), "its options are there");
            await web.ExecuteScriptAsync("document.querySelector('[aria-label=\"Allow internet access\"]').click()");
            Check(await Until(delegate { return Task.FromResult(store.WidgetMayGoOnline(store.FindOwnWidget("evil"))); }), "the user can allow the internet there");
            await Picture(web, "window-evil.png");
            await web.ExecuteScriptAsync("document.querySelector('.wg-own-head').scrollIntoView()");
            await Picture(web, "window-custom.png");
            await web.ExecuteScriptAsync("[...document.querySelectorAll('.wg-card')].find(c=>c.querySelector('b').textContent==='Countdown').querySelector('.toggle').click()");
            Check(await Page(web, "[...document.querySelectorAll('.wg-box')].some(b=>!b.hidden&&b.title==='Countdown')"), "the user's widget has a box in the preview");
            await Picture(web, "window-widgets.png");
            await web.ExecuteScriptAsync(row + ".querySelector('.wg-pick').click();document.querySelector('.wg-own-foot .danger-btn').click()");
            await Page(web, "[...document.querySelectorAll('dialog button,[role=dialog] button,[role=alertdialog] button')].some(b=>b.textContent==='Delete')");
            await web.ExecuteScriptAsync("[...document.querySelectorAll('dialog button,[role=dialog] button,[role=alertdialog] button')].filter(b=>b.textContent==='Delete').pop().click()");
            Check(await Page(web, "!" + row) && store.FindOwnWidget("evil") == null, "Delete takes it away");
            await web.ExecuteScriptAsync("document.querySelector('#btn-settings').click()");
            Check(await Page(web, "document.getElementById('mcp-status').textContent.includes(':" + _port + "/mcp')"), "the settings show where AIs connect");
            await web.ExecuteScriptAsync("document.getElementById('mcp-card').scrollIntoView()");
            await Picture(web, "window-settings.png");
            await Tool("change_settings", "{\"language\":\"de\"}");
            await web.ExecuteScriptAsync("document.querySelector('[data-tab=widgets]').click()");
            await Picture(web, "window-widgets-de.png");
            typeof(ManagerForm).GetMethod("DisposeUi", Private).Invoke(manager, null);
            manager.Hide();
            Check(At(await Tool("get_state"), "displays") != null, "closed again, everything still answers");
        }

        private static object Rpc_(Dictionary<string, object> r) { return r["tools"]; }

        private static void LocationCheck(object o) { Check(o is string && ((string)o).StartsWith("The city"), "set_city", o); }

        [STAThread]
        private static void Main(string[] args)
        {
            Application.EnableVisualStyles();
            if (args[0] == "window")
            {
                Application.Run(new Form { Text = "Arkuzo test window", StartPosition = FormStartPosition.Manual, Bounds = new Rectangle(-5000, 0, 500, 400) });
                return;
            }
            _out = args[1];
            _root = Path.Combine(args[1], "data");
            Form desktop = new Form { FormBorderStyle = FormBorderStyle.None, StartPosition = FormStartPosition.Manual, Bounds = new Rectangle(-9000, 0, 2300, 800), ShowInTaskbar = false };
            desktop.Shown += async delegate
            {
                try { await Run(args[0], desktop); }
                catch (Exception ex) { Console.WriteLine("FAIL  " + ex); _failed++; }
                Console.WriteLine(_failed == 0 ? "ALL PASSED" : _failed + " FAILED");
                Console.Out.Flush();
                Environment.Exit(_failed);
            };
            Application.Run(desktop);
        }
    }
}
