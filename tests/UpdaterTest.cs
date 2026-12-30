using System;
using System.CodeDom.Compiler;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Text;
using System.Threading;
using Microsoft.CSharp;

namespace Arkuzo
{
    // Runs the real update from start to end: this program plays the old Arkuzo and the helper, a local server plays GitHub,
    // small programs compiled here play the new version. Everything lives in a folder with an awkward name.
    internal static class UpdaterTest
    {
        private const string Commit = "0123456789abcdef0123456789abcdef01234567";
        private const string ZipTop = "arkuzo-wallpaper-app-main/";
        private static readonly string Root = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "J\u00F6rg M\u00FCller & 100% %TEMP% ^x!");
        private static readonly string App = Path.Combine(Root, "Arkuzo App");
        private static readonly string Temp = Path.Combine(Root, "Temp \u00E4");
        private static readonly string OldApp = Path.Combine(Root, "Old App.exe");

        private static int _failed;
        private static int _port;
        private static HttpListener _server;

        // What the pretended GitHub holds and how it misbehaves.
        private static Dictionary<string, byte[]> _repo;
        private static byte[] _zip;
        private static string _wrongFile;
        private static bool _apiBlocked;
        private static readonly List<string> Requests = new List<string>();

        private static void Check(string name, object expected, object actual)
        {
            bool ok = Equals(expected, actual);
            if (!ok) _failed++;
            Console.WriteLine((ok ? "ok    " : "FAIL  ") + name + (ok ? "" : "  expected " + expected + ", got " + actual));
        }

        private static int Main(string[] args)
        {
            if (args.Length == 1 && args[0] == UpdateInstaller.HelperArg)
            {
                UpdateInstaller.Apply();
                return 0;
            }
            if (args.Length > 1) return PlayOldApp(args[1], args[2], args[3], args[4]);

            if (Directory.Exists(Root)) Directory.Delete(Root, true);
            Directory.CreateDirectory(Temp);
            File.Copy(typeof(UpdaterTest).Assembly.Location, OldApp);
            StartServer();
            PointToServer(_port);
            try
            {
                TestFiles();
                TestOffers();
                TestWorkshop();
                TestBootstrap();
                TestSetup();
                TestRemoval();
                TestConfirmation();
                TestUpdates();
            }
            finally
            {
                _server.Close();
                StopApps();
            }
            Console.WriteLine(_failed == 0 ? "ALL PASSED" : _failed + " FAILED");
            return _failed;
        }

        // ---------- The old Arkuzo, in its own process ----------

        private static int PlayOldApp(string port, string channel, string latest, string timeout)
        {
            PointToServer(int.Parse(port));
            UpdateInstaller.StartTimeoutMs = int.Parse(timeout);
            bool ok = false;
            foreach (string version in latest.Split(','))   // several: one attempt after the other
            {
                UpdateInfo info = new UpdateInfo();
                info.Channel = channel;
                info.LatestVersion = version;
                ok = AutoUpdater.DownloadAndInstallAsync(info, Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "Arkuzo App\\"), "beta", delegate(int pct, string status)
                {
                    if (pct == 0 || pct == 98) Console.WriteLine("        " + status);
                }).Result;
            }
            return ok ? 0 : 1;
        }

        private static void PointToServer(int port)
        {
            string url = "http://localhost:" + port;
            RepoFiles.GitHub = url + "/gh";
            RepoFiles.Api = url + "/api";
            RepoFiles.Raw = url + "/raw";
        }

        // ---------- The pretended GitHub ----------

        private static void StartServer()
        {
            for (_port = 28761; ; _port++)
            {
                _server = new HttpListener();
                _server.Prefixes.Add("http://localhost:" + _port + "/");
                try { _server.Start(); break; }
                catch (HttpListenerException) { }
            }
            Thread thread = new Thread(delegate()
            {
                while (true)
                {
                    try
                    {
                        HttpListenerContext c = _server.GetContext();
                        string path = Uri.UnescapeDataString(c.Request.RawUrl);
                        lock (Requests) Requests.Add(path);
                        byte[] body = Answer(path);
                        if (body == null) c.Response.StatusCode = path.StartsWith("/api") ? 403 : 404;
                        else c.Response.OutputStream.Write(body, 0, body.Length);
                        c.Response.Close();
                    }
                    catch (HttpListenerException) { return; }
                    catch (ObjectDisposedException) { return; }
                }
            });
            thread.IsBackground = true;
            thread.Start();
        }

        private static byte[] Answer(string path)
        {
            if (path.StartsWith("/gh.git/info/refs")) return Text("003d" + Commit + " refs/heads/beta\n003d" + Commit + " refs/heads/main\n0000");
            if (path.StartsWith("/gh/archive/")) return _zip;
            if (path.StartsWith("/api/") && _apiBlocked) return null;
            if (path.StartsWith("/api/contents/version.json")) return _repo["version.json"];
            if (path.StartsWith("/api/contents/workshop?")) return Text("[{\"type\":\"dir\",\"name\":\"Rhythm\"},{\"type\":\"file\",\"name\":\"catalog.json\"}]");
            if (path.StartsWith("/api/contents/workshop/Rhythm/octos.json?")) return _repo["workshop/Rhythm/octos.json"];
            if (path == "/api/git/trees/" + Commit + "?recursive=1")
            {
                StringBuilder sb = new StringBuilder("{\"truncated\":false,\"tree\":[{\"path\":\"ui\",\"mode\":\"040000\",\"type\":\"tree\",\"sha\":\"0\"}");
                foreach (KeyValuePair<string, byte[]> f in _repo)
                {
                    string temp = Path.Combine(Root, "blob");
                    File.WriteAllBytes(temp, f.Value);
                    sb.Append(",{\"path\":\"" + f.Key + "\",\"mode\":\"100644\",\"type\":\"blob\",\"sha\":\"" + RepoFiles.BlobSha(temp) + "\",\"size\":" + f.Value.Length + "}");
                }
                return Text(sb.Append("]}").ToString());
            }
            string raw = "/raw/" + Commit + "/";
            if (!path.StartsWith(raw) || !_repo.ContainsKey(path.Substring(raw.Length))) return null;
            return path.Substring(raw.Length) == _wrongFile ? Text("something else") : _repo[path.Substring(raw.Length)];
        }

        private static byte[] Text(string s)
        {
            return Encoding.UTF8.GetBytes(s);
        }

        private static byte[] Zip(Dictionary<string, byte[]> files, string top)
        {
            using (MemoryStream memory = new MemoryStream())
            {
                using (ZipArchive archive = new ZipArchive(memory, ZipArchiveMode.Create, true))
                {
                    foreach (KeyValuePair<string, byte[]> f in files)
                    {
                        using (Stream s = archive.CreateEntry(top + f.Key).Open()) s.Write(f.Value, 0, f.Value.Length);
                    }
                }
                return memory.ToArray();
            }
        }

        // ---------- Pretended Arkuzo versions ----------

        private static readonly Dictionary<string, byte[]> Built = new Dictionary<string, byte[]>();

        /// <summary>start: "confirm", "exit", "hang" or "legacy" (a version that knows nothing about confirming).</summary>
        private static byte[] BuildExe(string version, string start)
        {
            string key = version + start;
            if (Built.ContainsKey(key)) return Built[key];
            string confirm = "File.WriteAllText(dir + \"update-state.tmp\", \"{\\\"state\\\":\\\"started\\\",\\\"version\\\":\\\"" + version + "\\\"}\");";
            string source = "using System; using System.IO; namespace Arkuzo { static class AutoUpdater { public const string CurrentVersion = \"" + version + "\"; } "
                + (start == "legacy" ? "" : "static class UpdateInstaller { } ")
                + "static class P { static void Main() { string dir = AppDomain.CurrentDomain.BaseDirectory; File.AppendAllText(dir + \"started.log\", \"" + version + " \"); "
                + (start == "confirm" ? confirm : "") + (start == "hang" || start == "legacy" ? "System.Threading.Thread.Sleep(60000);" : "") + " } } }";
            CompilerParameters options = new CompilerParameters();
            options.GenerateExecutable = true;
            // Named like this program, as a real update meets another Arkuzo.exe: .NET is picky about two assemblies of one name.
            options.OutputAssembly = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "pretended\\UpdaterTest.exe");
            Directory.CreateDirectory(Path.GetDirectoryName(options.OutputAssembly));
            options.CompilerOptions = "/target:winexe /platform:x64";
            CompilerResults result = new CSharpCodeProvider().CompileAssemblyFromSource(options, source);
            if (result.Errors.HasErrors) throw new Exception(result.Errors[0].ToString());
            return Built[key] = File.ReadAllBytes(options.OutputAssembly);
        }

        private static void PublishVersion(string version, string start)
        {
            _repo = new Dictionary<string, byte[]>();
            _repo["Arkuzo.exe"] = BuildExe(version, start);
            _repo["VERSION"] = Text(version);
            _repo["version.json"] = Text("{\"version\":\"" + version + "\",\"notes\":[\"n\"]}");
            _repo["README.md"] = Text("readme");
            _repo["src/Program.cs"] = Text("source");
            _repo["assets/logo.png"] = Text("same picture");
            _repo["ui/app.js"] = Text("new app\n");
            _repo["ui/a b#1 100%.txt"] = Text("odd name");
            _repo["ui/index.html"] = Text("page\n");
            _repo["wallpapers/ArkuzoSpace/index.html"] = Text("new space\n");
            _repo["workshop/Rhythm/index.html"] = Text("rhythm");
            _repo["workshop/Rhythm/octos.json"] = Text("{\"version\":\"2.0.0\"}");
            _zip = Zip(_repo, ZipTop);
            _wrongFile = null;
            _apiBlocked = false;
        }

        private static void InstallOldVersion()
        {
            StopApps();
            if (Directory.Exists(App)) Directory.Delete(App, true);
            Directory.CreateDirectory(App);
            File.WriteAllBytes(Path.Combine(App, "Arkuzo.exe"), BuildExe("1.0.0", "exit"));
            Write("VERSION", "1.0.0");
            Write("version.json", "{\"version\":\"1.0.0\"}");
            Write("Microsoft.Web.WebView2.Core.dll", "dll");
            Write("WebView2Loader.dll", "dll");
            Write("assets\\logo.png", "same picture");
            Write("ui\\app.js", "old app\n");
            Write("ui\\index.html", "page\r\n");            // the same text, checked out with Windows line endings
            Write("wallpapers\\ArkuzoSpace\\index.html", "old space\n");
            Write("wallpapers\\VantaClouds\\index.html", "vanta");
            Write("wallpapers\\Mine\\index.html", "my theme");
            Write("src\\Program.cs", "my unsaved work");
            // Added widgets are in the data folder. Even with the app installed right there, no update may touch them.
            Write("widgets\\mine\\index.html", "my widget");
            Write("widgets\\mine\\ui\\app.js", "my script");
            Write("config.json", "my settings");
            foreach (string own in OwnFiles) File.SetLastWriteTimeUtc(Path.Combine(App, own), Long);
        }

        private static readonly string[] OwnFiles = { "widgets\\mine\\index.html", "widgets\\mine\\ui\\app.js", "config.json" };
        private static readonly DateTime Long = new DateTime(2025, 1, 2, 3, 4, 6, DateTimeKind.Utc);

        private static void CheckWidgets()
        {
            bool same = Directory.GetFiles(Path.Combine(App, "widgets"), "*", SearchOption.AllDirectories).Length == 2;
            foreach (string own in OwnFiles) same &= File.GetLastWriteTimeUtc(Path.Combine(App, own)) == Long;
            Check("added widgets are untouched", "True|my widget|my script|my settings", same + "|" + Read(OwnFiles[0]) + "|" + Read(OwnFiles[1]) + "|" + Read(OwnFiles[2]));
        }

        private static void Write(string file, string text)
        {
            file = Path.Combine(App, file);
            Directory.CreateDirectory(Path.GetDirectoryName(file));
            File.WriteAllText(file, text);
        }

        private static string Read(string file)
        {
            file = Path.Combine(App, file);
            return File.Exists(file) ? File.ReadAllText(file).Trim() : null;
        }

        private static void StopApps()
        {
            foreach (Process p in Process.GetProcessesByName("Arkuzo"))
            {
                try
                {
                    if (!p.MainModule.FileName.StartsWith(Root, StringComparison.OrdinalIgnoreCase)) continue; // the user's own Arkuzo
                    p.Kill();
                    p.WaitForExit(5000);
                }
                catch (Exception) { }
            }
        }

        /// <summary>Lets the old version update itself and close, then waits for the helper to finish.</summary>
        private static bool Update(string channel, string latest, int timeoutMs)
        {
            lock (Requests) Requests.Clear();
            ProcessStartInfo psi = new ProcessStartInfo(OldApp, "--old-app " + _port + " " + channel + " " + latest + " " + timeoutMs);
            psi.UseShellExecute = false;
            psi.EnvironmentVariables["TEMP"] = Temp;
            psi.EnvironmentVariables["TMP"] = Temp;
            bool closed;
            using (Process p = Process.Start(psi))
            {
                p.WaitForExit();
                closed = p.ExitCode == 0;
            }
            for (int i = 0; i < 300 && Installing(); i++) Thread.Sleep(100);
            Thread.Sleep(300);  // the program started last writes its log
            return closed;
        }

        private static bool Installing()
        {
            try { return Directory.GetFiles(Temp, "plan.json", SearchOption.AllDirectories).Length > 0; }
            catch (IOException) { return true; }
            catch (UnauthorizedAccessException) { return true; }  // the installer is deleting its folder right now
        }

        private static bool Requested(string part)
        {
            lock (Requests) return Requests.Exists(delegate(string r) { return r.Contains(part); });
        }

        // ---------- Tests ----------

        private static void TestFiles()
        {
            string file = Path.Combine(Root, "hash.txt");
            File.WriteAllText(file, "hello\n");
            Check("hash is the one git calculates", "ce013625030ba8dba906f756967f9e9ca394464a", RepoFiles.BlobSha(file));

            foreach (string bad in new string[] { "../x", "ui/../../x", "C:/x", "/x", "ui/x:y" })
            {
                bool refused = false;
                try { RepoFiles.SafeJoin(App, bad); }
                catch (Exception) { refused = true; }
                Check("path is refused: " + bad, true, refused);
            }

            Dictionary<string, byte[]> evil = new Dictionary<string, byte[]>();
            evil["ui/index.html"] = Text("page");
            evil["ui/../../../evil.txt"] = Text("evil");
            string zip = Path.Combine(Root, "evil.zip");
            File.WriteAllBytes(zip, Zip(evil, ZipTop));
            bool threw = false;
            try { RepoFiles.Extract(zip, delegate(string p) { return true; }, Path.Combine(Root, "evil\\stage")); }
            catch (InvalidDataException) { threw = true; }
            Check("zip that leads out of the folder is refused", true, threw);
            Check("nothing was written outside", 0, Directory.GetFiles(Root, "evil.txt", SearchOption.AllDirectories).Length);

            File.WriteAllBytes(zip, Zip(new Dictionary<string, byte[]> { { "ui/index.html", Text("a") }, { "VERSION", Text("b") } }, ""));
            Check("release zip without a top folder", "ui/index.html,VERSION",
                string.Join(",", RepoFiles.Extract(zip, delegate(string p) { return true; }, Path.Combine(Root, "flat")).ToArray()));
        }

        private static void TestOffers()
        {
            PublishVersion("99.0.0", "confirm");
            string files = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "VERSION");
            File.WriteAllText(files, "99.0.0");
            Check("an old Arkuzo.exe beside new files is still updated", "99.0.0", AutoUpdater.CheckForUpdatesAsync(false, "main", "main").Result.LatestVersion);
            File.Delete(files);
            string state = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "update-state.tmp");
            File.WriteAllText(state, "{\"state\":\"failed\",\"version\":\"99.0.0\"}");
            Check("a failed version is not offered by itself", null, AutoUpdater.CheckForUpdatesAsync(false, "main", "main").Result);
            Check("the user can ask for it", "99.0.0", AutoUpdater.CheckForUpdatesAsync(true, "main", "main").Result.LatestVersion);
            File.WriteAllText(state, "{\"state\":\"failed\",\"version\":\"98.0.0\"}");
            lock (Requests) Requests.Clear();
            Check("the version after it is offered", "99.0.0", AutoUpdater.CheckForUpdatesAsync(false, "main", "main").Result.LatestVersion);
            Check("no news, no API call for the version", false, Requested("/api/contents"));
            Check("the other channel is still read", "99.0.0", AutoUpdater.CheckForUpdatesAsync(false, "beta", "beta").Result.LatestVersion);
            Check("with an API call", true, Requested("/api/contents"));
            _repo["version.json"] = Text("{\"version\":\"" + AutoUpdater.CurrentVersion + "\"}");
            Check("a push without a higher version, like a new Workshop theme, is no update", null, AutoUpdater.CheckForUpdatesAsync(true, "main", "main").Result);
            File.Delete(state);

            string link = AutoUpdater.ParseVersionJson("{\"version\":\"1.0.0\",\"downloadUrl\":\"https://github.com/arkuzodev/arkuzo-wallpaper-app/archive/refs/heads/beta.zip\"}", "main").DownloadUrl;
            Check("main never downloads the beta archive", true, link.EndsWith("/main.zip"));
        }

        private static void TestWorkshop()
        {
            string themes = Path.Combine(Root, "themes");
            string page = Path.Combine(themes, "Rhythm\\index.html");
            lock (Requests) Requests.Clear();
            Check("theme installs", true, WorkshopService.InstallThemeAsync("Rhythm", themes).Result);
            Check("theme is complete", true, File.ReadAllText(page) == "rhythm" && File.Exists(Path.Combine(themes, "Rhythm\\octos.json")));
            Check("only its own files are downloaded", 2, Requests.FindAll(delegate(string r) { return r.StartsWith("/raw/"); }).Count);
            Check("not the archive", false, Requested("/gh/archive"));

            _apiBlocked = true;
            Directory.Delete(themes, true);
            Check("theme installs from the archive when the limit is reached", true, WorkshopService.InstallThemeAsync("Rhythm", themes).Result && File.ReadAllText(page) == "rhythm");
            _apiBlocked = false;
            Check("unknown theme is refused", false, WorkshopService.InstallThemeAsync("Nothing", themes).Result);

            File.WriteAllText(page, "old");
            using (File.Open(Path.Combine(themes, "Rhythm\\octos.json"), FileMode.Open, FileAccess.Read, FileShare.Read))
            {
                Check("a theme in use is not replaced", false, WorkshopService.InstallThemeAsync("Rhythm", themes).Result);
            }
            Check("and stays complete", true, File.ReadAllText(page) == "old" && File.Exists(Path.Combine(themes, "Rhythm\\octos.json")));
            Check("nothing is left beside it", 1, Directory.GetFileSystemEntries(themes).Length);
            Check("later it is", true, WorkshopService.InstallThemeAsync("Rhythm", themes).Result && File.ReadAllText(page) == "rhythm" && Directory.GetFileSystemEntries(themes).Length == 1);

            string local = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "workshop\\Rhythm");
            Directory.CreateDirectory(local);
            File.WriteAllText(Path.Combine(local, "index.html"), "newer");
            File.WriteAllText(Path.Combine(local, "octos.json"), "{\"version\":\"3.0.0\"}");
            Check("newer local theme wins", true, WorkshopService.InstallThemeAsync("Rhythm", themes).Result && File.ReadAllText(page) == "newer");
            Directory.Delete(Path.GetDirectoryName(local), true);

            List<long> bytes = new List<long>();
            long all = 0;
            Check("theme installs with progress", true, WorkshopService.InstallThemeAsync("Rhythm", themes, delegate(long done, long total) { bytes.Add(done); all = total; }).Result);
            bool rising = bytes.Count >= 2;
            for (int i = 1; i < bytes.Count; i++) rising &= bytes[i] > bytes[i - 1];
            Check("the bytes rise to the total", true, rising && all == _repo["workshop/Rhythm/index.html"].Length + _repo["workshop/Rhythm/octos.json"].Length && bytes[bytes.Count - 1] == all);

            _repo["workshop/catalog.json"] = Text("{\"themes\":[{\"id\":\"Zeta\",\"version\":\"1.0.0\"},{\"id\":\"..\\\\evil\"},{\"id\":\"Rhythm\",\"name\":\"R\",\"version\":\"2.1.0\","
                + "\"category\":\"Music\",\"tags\":[\"Night\",\"Sea\"],\"added\":\"2026-12-17\",\"size\":392783,\"options\":{\"theme\":{\"label\":\"Palette\",\"options\":[\"A\",\"B\"]}}}]}");
            lock (Requests) Requests.Clear();
            List<WorkshopThemeInfo> list = WorkshopService.FetchThemesAsync(themes, true).Result.Themes;
            Check("the catalog is enough", true, !Requested("/api/") && list.Count == 2);
            Check("and keeps its order", "Zeta", list[0].Id);
            WorkshopThemeInfo rhythm = list[1];
            Check("with all details", "R Music Night 2026-12-17 392783 Palette 2", rhythm.Name + " " + rhythm.Category + " " + rhythm.Tags[0] + " " + rhythm.Added + " " + rhythm.Size + " "
                + rhythm.Options[0]["label"] + " " + ((System.Collections.ArrayList)rhythm.Options[0]["choices"]).Count);
            Check("what is installed is compared", "True True 2.0.0", rhythm.Installed + " " + rhythm.HasUpdate + " " + rhythm.InstalledVersion);
            Check("a theme without tags", true, list[0].Tags == null);
            Check("installed copies find their tags in the list", "Night", Convert.ToString(WorkshopService.Known("rhythm").Tags[0]));
            Check("an unknown theme", true, WorkshopService.Known("Nope") == null);
            Check("a theme that is not installed", false, list[0].Installed || list[0].HasUpdate);
            foreach (string broken in new string[] { "{\"themes\":[{\"id\":", "{}", null })
            {
                if (broken == null) _repo.Remove("workshop/catalog.json");
                else _repo["workshop/catalog.json"] = Text(broken);
                list = WorkshopService.FetchThemesAsync(themes, true).Result.Themes;
                Check("without a usable catalog the folders are read", "Rhythm 2.0.0", list.Count == 1 ? list[0].Id + " " + list[0].Version : list.Count + " themes");
            }
        }

        private static void TestBootstrap()
        {
            foreach (bool blocked in new bool[] { false, true })
            {
                PublishVersion("2.0.0", "confirm");
                _apiBlocked = blocked;
                InstallOldVersion();
                Directory.Delete(Path.Combine(App, "ui"), true);
                lock (Requests) Requests.Clear();
                Bootstrap.DownloadAndExtract(App, delegate(string status, int pct) { });
                string how = blocked ? " (archive)" : " (single files)";
                Check("first start fetches the page" + how, "new app", Read("ui\\app.js"));
                Check("the way it should" + how, blocked, Requested("/gh/archive"));
                Check("and leaves other files alone" + how, "my unsaved work", Read("src\\Program.cs"));
            }
        }

        private static void TestSetup()
        {
            Setup.DataDir = Path.Combine(Root, "Setup data");
            Setup.StartMenu = Path.Combine(Root, "Start menu");
            Directory.CreateDirectory(Setup.StartMenu);
            string root = Path.GetFullPath(Root);     // TEMP can hold a shortened name such as RUNNER~1
            string download = Path.Combine(root, "Downloads"), exe = Path.Combine(download, "Arkuzo.exe"), apps = Path.Combine(root, "Apps");
            Directory.CreateDirectory(download);
            File.WriteAllText(exe, "the program");
            Check("a lone Arkuzo.exe is new", true, Setup.IsNew(download));
            Check("  and nothing is installed", null, Setup.Find(""));
            Check("its own folder is kept", download, Setup.FolderFor(download));
            File.WriteAllText(Path.Combine(download, "holiday.txt"), "");
            Check("a folder with other files gets a folder of its own", download + "\\Arkuzo", Setup.FolderFor(" \"" + download + "\" "));
            Check("a new folder is taken as it is", apps, Setup.FolderFor(apps));
            foreach (string wrong in new string[] { "", null, "Arkuzo", "\\Arkuzo", "C:\\a|b", "Q:\\" })
            {
                bool refused = false;
                try { Setup.FolderFor(wrong); } catch (Exception) { refused = true; }
                Check("not a folder: " + (wrong ?? "null"), true, refused);
            }

            PublishVersion("2.0.0", "confirm");
            string target = Setup.FolderFor(download);
            int last = 0;
            PointToServer(1);       // nobody answers there
            bool failed = false;
            try { Setup.Install(target, exe, delegate { }); } catch (Exception) { failed = true; }
            Check("a setup without internet fails", true, failed && !Setup.IsInstalled(target) && Setup.Find("") == null);
            PointToServer(_port);
            Directory.CreateDirectory(target);
            foreach (string dll in new string[] { "Microsoft.Web.WebView2.Core.dll", "WebView2Loader.dll" }) File.WriteAllText(Path.Combine(target, dll), "");     // these come from nuget.org
            Setup.Install(target, exe, delegate(string status, int percent) { last = percent; });
            Check("the setup fetches Arkuzo", true, Setup.IsInstalled(target) && last == 100);
            Check("  copies the program", "the program", File.ReadAllText(Path.Combine(target, "Arkuzo.exe")));
            Check("  leaves the download alone", 3, Directory.GetFileSystemEntries(download).Length);
            // Not from the folder above: Windows takes no shortcut to a path with the text %TEMP% in it.
            string odd = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "J\u00F6rg \u0416 100% ^x!", "Arkuzo.exe"), link = Path.Combine(Setup.StartMenu, "Arkuzo.lnk");
            Directory.CreateDirectory(Path.GetDirectoryName(odd));
            File.WriteAllText(odd, "");
            Setup.AddToStartMenu(odd);
            string raw = File.Exists(link) ? Encoding.Unicode.GetString(File.ReadAllBytes(link)) + Encoding.Unicode.GetString(File.ReadAllBytes(link), 1, (int)new FileInfo(link).Length - 1) : "";
            Check("  and can be found in the Start menu", true, raw.Contains("\u0416 100% ^x!"));
            Directory.Delete(Path.GetDirectoryName(odd), true);
            Check("the next download finds it", target, Setup.Find(""));
            File.Delete(Path.Combine(Setup.DataDir, "install-folder.txt"));
            Check("  also by the autostart of an older version", target, Setup.Find("\"" + target + "\\Arkuzo.exe\" --minimized"));
            Check("  but not by one that leads nowhere", null, Setup.Find("\"C:\\gone\\Arkuzo.exe\" --minimized"));
            Setup.Remember(target + "\\");
            Check("a start notes its folder", target, Setup.Find(null));
            Check("an installation is not new, even without its page", false, Setup.IsNew(target));
        }

        private static void TestRemoval()
        {
            string root = Path.Combine(Path.GetFullPath(Root), "Removal"), app = Path.Combine(root, "Mixed folder"), data = Path.Combine(root, "Data"), menu = Path.Combine(root, "Menu");
            string link = Path.Combine(menu, "Arkuzo.lnk"), realKey = Removal.Key;
            string stopped = null;
            bool allowed = false;
            Setup.DataDir = data;
            Setup.StartMenu = menu;
            Removal.Key = "Software\\ArkuzoTest" + Guid.NewGuid().ToString("N");
            Removal.StopAutostart = delegate(string exe) { stopped = exe; return allowed; };       // the real one would change this PC
            Removal.Shipped = new string[] { "ui/index.html", "ui/widgets/a.js", "ui/gone-since-1.5.css", "assets/logo.png", "wallpapers/EmberTide/index.html" };
            Action<string, int> quiet = delegate { };
            Action install = delegate
            {
                foreach (string rel in Removal.Shipped) if (!rel.Contains("gone")) Touch(Path.Combine(app, rel));
                foreach (string name in new string[] { "Arkuzo.exe", "VERSION", "version.json", "WebView2Loader.dll", "Microsoft.Web.WebView2.Core.dll" }) Touch(Path.Combine(app, name));
                foreach (string rel in new string[] { "config.json", "config.json.bak", "install-folder.txt", "imported/a/b.mp4", "widgets/a/index.html", "ai-access.json", "WebView2/c", "Roblox/Versions/d" }) Touch(Path.Combine(data, rel));
                Touch(link);
                File.SetAttributes(Path.Combine(app, "ui\\index.html"), FileAttributes.ReadOnly);
            };
            try
            {
                install();
                Touch(Path.Combine(app, ".git"));
                bool refused = false;
                try { Removal.Remove(app, true, quiet); } catch (IOException) { refused = true; }
                Removal.Register(app);
                Check("the development folder cannot be removed", true, refused && Setup.IsInstalled(app) && File.Exists(Path.Combine(data, "config.json")) && stopped == null);
                Check("  and is not listed in Windows Settings", null, Microsoft.Win32.Registry.CurrentUser.OpenSubKey(Removal.Key));
                File.Delete(Path.Combine(app, ".git"));

                Removal.Register(app);
                using (Microsoft.Win32.RegistryKey key = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(Removal.Key))
                {
                    Check("Windows Settings can start the removal", "\"" + app + "\\Arkuzo.exe\" --uninstall", key.GetValue("UninstallString"));
                    Check("  and shows the version", AutoUpdater.CurrentVersion, key.GetValue("DisplayVersion"));
                }
                refused = false;
                try { Removal.Remove(app, false, quiet); } catch (IOException) { refused = true; }
                Check("without the permission nothing is deleted", true, refused && Setup.IsInstalled(app) && stopped == Path.Combine(app, "Arkuzo.exe"));

                allowed = true;
                Touch(Path.Combine(app, "holiday.txt"));
                Touch(Path.Combine(app, "assets\\mine.png"));
                Touch(Path.Combine(app, "wallpapers\\My theme\\index.html"));
                Check("files of somebody else stay", app, Removal.Remove(app, false, quiet));
                string[] left = Directory.GetFiles(app, "*", SearchOption.AllDirectories);
                Array.Sort(left, StringComparer.OrdinalIgnoreCase);
                Check("  and only those", "assets\\mine.png|holiday.txt|wallpapers\\My theme\\index.html", string.Join("|", left).Replace(app + "\\", ""));
                Check("the settings stay", true, File.Exists(Path.Combine(data, "config.json")) && File.Exists(Path.Combine(data, "imported\\a\\b.mp4")));
                Check("no trace in Windows", true, !File.Exists(link) && !File.Exists(Path.Combine(data, "install-folder.txt")) && Microsoft.Win32.Registry.CurrentUser.OpenSubKey(Removal.Key) == null);
                Check("a second try does no harm", app, Removal.Remove(app, false, quiet));

                Directory.Delete(app, true);
                install();
                Removal.Register(Path.Combine(root, "Newer copy"));
                Check("an older copy goes completely", null, Removal.Remove(app, true, quiet));
                Check("  but leaves what the newer one uses", true, File.Exists(link) && File.Exists(Path.Combine(data, "config.json")) && Microsoft.Win32.Registry.CurrentUser.OpenSubKey(Removal.Key) != null);

                install();
                Removal.Register(app);
                Check("with the settings", null, Removal.Remove(app, true, quiet));
                Check("  other programs keep their data", "Roblox", string.Join("|", Directory.GetFileSystemEntries(data)).Replace(data + "\\", ""));

                install();
                using (File.Open(Path.Combine(app, "ui\\widgets\\a.js"), FileMode.Open, FileAccess.Read, FileShare.None))
                {
                    refused = false;
                    try { Removal.Remove(app, false, quiet); } catch (IOException) { refused = true; }
                    Check("a file in use stops it, and it can be repeated", true, refused && File.Exists(Path.Combine(app, "Arkuzo.exe")));
                }
                Check("  which then works", null, Removal.Remove(app, false, quiet));
            }
            finally
            {
                Microsoft.Win32.Registry.CurrentUser.DeleteSubKeyTree(Removal.Key, false);
                Removal.Key = realKey;
            }
        }

        private static void Touch(string file)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(file));
            File.WriteAllText(file, "");
        }

        private static void TestConfirmation()
        {
            string channel;
            InstallOldVersion();
            UpdateInstaller.ConfirmStart(App);
            Check("a normal start writes nothing", null, Read("update-state.tmp"));
            Write("update-state.tmp", "{\"state\":\"pending\",\"version\":\"" + AutoUpdater.CurrentVersion + "\"}");
            UpdateInstaller.ConfirmStart(App);
            Check("start after an update is confirmed", true, Read("update-state.tmp").Contains("\"started\"") && Read("update-state.tmp").Contains(AutoUpdater.CurrentVersion));
            Check("nothing to report", null, UpdateInstaller.TakeFailure(App, out channel));
        }

        private static void TestUpdates()
        {
            Console.WriteLine("-- success, single files");
            PublishVersion("2.0.0", "confirm");
            InstallOldVersion();
            Check("old version closes", true, Update("main", "2.0.0", 20000));
            CheckInstalled("2.0.0");
            Check("unchanged file is not downloaded", false, Requested("logo.png"));
            Check("changed file is", true, Requested("/raw/" + Commit + "/ui/app.js"));
            Check("other line endings are only downloaded again", "page", Read("ui\\index.html"));
            Check("no archive needed", false, Requested("/gh/archive"));

            Console.WriteLine("-- success, archive because the API limit is reached");
            _apiBlocked = true;
            InstallOldVersion();
            Check("old version closes", true, Update("main", "2.0.0", 20000));
            CheckInstalled("2.0.0");

            Console.WriteLine("-- wrong hash, then the archive");
            PublishVersion("2.0.0", "confirm");
            _wrongFile = "ui/app.js";
            InstallOldVersion();
            Check("old version closes", true, Update("main", "2.0.0", 20000));
            CheckInstalled("2.0.0");

            Console.WriteLine("-- wrong hash and truncated archive");
            _zip = Zip(_repo, ZipTop);
            Array.Resize(ref _zip, _zip.Length * 2 / 3);
            InstallOldVersion();
            Check("old version keeps running", false, Update("main", "2.0.0", 20000));
            CheckUntouched();
            Check("nothing was started", null, Read("started.log"));

            Console.WriteLine("-- archive without the page");
            _repo.Remove("ui/index.html");
            _zip = Zip(_repo, ZipTop);
            InstallOldVersion();
            Check("old version keeps running", false, Update("main", "2.0.0", 20000));
            CheckUntouched();

            Console.WriteLine("-- not the announced version, then a second attempt that is");
            PublishVersion("2.0.0", "confirm");
            InstallOldVersion();
            Check("refused", false, Update("main", "2.1.0", 20000));
            CheckUntouched();
            Check("second attempt in the same process", true, Update("main", "2.1.0,2.0.0", 20000));
            CheckInstalled("2.0.0");

            Console.WriteLine("-- a file is locked halfway");
            InstallOldVersion();
            using (new FileStream(Path.Combine(App, "wallpapers\\ArkuzoSpace\\index.html"), FileMode.Open, FileAccess.Read, FileShare.Read))
            {
                Check("old version closes", true, Update("main", "2.0.0", 20000));
            }
            CheckRolledBack("1.0.0", "ArkuzoSpace");

            Console.WriteLine("-- new version ends at once");
            PublishVersion("2.0.0", "exit");
            InstallOldVersion();
            Check("old version closes", true, Update("main", "2.0.0", 60000));
            CheckRolledBack("2.0.0 1.0.0", "did not start properly");

            Console.WriteLine("-- new version hangs");
            PublishVersion("2.0.0", "hang");
            InstallOldVersion();
            Check("old version closes", true, Update("main", "2.0.0", 4000));
            CheckRolledBack("2.0.0 1.0.0", "did not start properly");

            Console.WriteLine("-- back to an older main that cannot confirm its start, in a folder that is a junction");
            PublishVersion("0.9.0", "legacy");
            InstallOldVersion();
            string real = Path.Combine(Root, "Real");
            Directory.Move(App, real);
            ProcessStartInfo link = new ProcessStartInfo("cmd.exe", "/c mklink /J \"Arkuzo App\" Real >nul");
            link.WorkingDirectory = Root;
            link.UseShellExecute = false;
            Process.Start(link).WaitForExit();
            Check("folder is a junction", true, (File.GetAttributes(App) & FileAttributes.ReparsePoint) != 0);
            Check("old version closes", true, Update("main", "0.9.0", 20000));
            CheckInstalled("0.9.0");
            StopApps();
            Directory.Delete(App);  // only the junction
        }

        private static void CheckInstalled(string version)
        {
            CheckWidgets();
            Check("new program", version, InstalledVersion());
            Check("new files", "new app|new space|odd name|" + version, Read("ui\\app.js") + "|" + Read("wallpapers\\ArkuzoSpace\\index.html") + "|" + Read("ui\\a b#1 100%.txt") + "|" + Read("VERSION"));
            Check("new version was started", version, Read("started.log"));
            Check("Vanta Clouds is removed", false, Directory.Exists(Path.Combine(App, "wallpapers\\VantaClouds")));
            Check("own files are untouched", "my theme|my unsaved work", Read("wallpapers\\Mine\\index.html") + "|" + Read("src\\Program.cs"));
            Check("sources and Workshop themes are not installed", false, Directory.Exists(Path.Combine(App, "workshop")) || File.Exists(Path.Combine(App, "README.md")));
            Check("nothing is left behind", 0, Directory.GetFiles(App, "*.tmp", SearchOption.AllDirectories).Length);
        }

        private static string InstalledVersion()
        {
            bool confirms;
            return UpdateInstaller.ReadExeVersion(Path.Combine(App, "Arkuzo.exe"), out confirms);
        }

        private static void CheckUntouched()
        {
            CheckWidgets();
            Check("old program", "1.0.0", InstalledVersion());
            Check("old files", "old app|old space|vanta|1.0.0", Read("ui\\app.js") + "|" + Read("wallpapers\\ArkuzoSpace\\index.html") + "|" + Read("wallpapers\\VantaClouds\\index.html") + "|" + Read("VERSION"));
            Check("own files are untouched", "my theme|my unsaved work", Read("wallpapers\\Mine\\index.html") + "|" + Read("src\\Program.cs"));
            Check("no new files", false, File.Exists(Path.Combine(App, "ui\\a b#1 100%.txt")));
        }

        private static void CheckRolledBack(string started, string reason)
        {
            CheckUntouched();
            Check("old version runs again", started, Read("started.log"));
            Check("the version is remembered", "2.0.0", UpdateInstaller.FailedVersion(App));
            string channel;
            string message = UpdateInstaller.TakeFailure(App, out channel);
            Console.WriteLine("        " + (message ?? "").Replace("\n", " "));
            Check("the user is told why", true, message != null && message.Contains(reason));
            Check("the channel of the old files comes back", "beta", channel);
            Check("only once", null, UpdateInstaller.TakeFailure(App, out channel));
            Check("still remembered", "2.0.0", UpdateInstaller.FailedVersion(App));
        }
    }
}
