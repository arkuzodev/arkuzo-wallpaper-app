using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

namespace Arkuzo
{
    /// <summary>A widget the user added: a folder with widget.json and a page.</summary>
    internal sealed class OwnWidget
    {
        public string Id, Key, Name, Description, Author, Version, Folder, Entry;
        public int Width, Height;
        public bool Frame;              // in the card of the chosen look, or free on the wallpaper
        public bool Pc;                 // gets the PC readings
        public bool Interactive;        // gets clicks, drags and the wheel (WidgetInput.cs)
        public bool Apps;               // starts programs the user picked (WidgetAccess.cs)
        public bool Calendar;           // shows calendars the user connected (WidgetCalendar.cs)
        public bool Audio;              // hears the music, as themes do
        public bool FullAccess;         // files, commands and helpers of its own (WidgetFullAccess.cs)
        public List<string> Sites = new List<string>();     // what it asks to reach, "*" for any site
        public List<WallpaperOptionDef> Options = new List<WallpaperOptionDef>();
        public long Stamp;              // changes with any of its files, so a page is loaded again
    }

    // Everything about a widget is kept with the other widget settings, under its key: showOwn_x, own_xX, own_x.option.
    // own_x.internet holds the sites the user agreed to. A new version that asks for others has to ask again.
    internal sealed partial class WallpaperStore
    {
        public const string WidgetFile = "widget.json";
        public const int MaxOwnWidgets = 24;
        private const string OwnPrefix = "own_", Internet = ".internet";
        private const long MaxWidgetBytes = 200L * 1024 * 1024;
        private const int MaxWidgetFiles = 2000;
        private static readonly string[] BuiltInWidgets = { "clock", "pc", "weather", "gpu", "agents", "music", "profiles" };

        public readonly List<OwnWidget> OwnWidgets = new List<OwnWidget>();
        public string WidgetRoot { get { return Path.Combine(_dataDir, "widgets"); } }

        /// <summary>The keys of all widgets, the built-in ones first.</summary>
        public List<string> WidgetKeys()
        {
            List<string> keys = new List<string>(BuiltInWidgets);
            foreach (OwnWidget w in OwnWidgets) keys.Add(w.Key);
            return keys;
        }

        public OwnWidget FindOwnWidget(string idOrKey)
        {
            return OwnWidgets.Find(delegate(OwnWidget w) { return Same(w.Id, idOrKey) || Same(w.Key, idOrKey); });
        }

        /// <summary>A change of these loads the widget again. Not of data and pictures: a program that keeps its state there would make it flicker.</summary>
        internal static bool IsWidgetCode(string file)
        {
            return Regex.IsMatch(file, @"(\.(html|js|mjs|css|ps1|psm1|py|cmd|bat|cs)|[\\/]widget\.json)$", RegexOptions.IgnoreCase);
        }

        /// <summary>Whether a changed file is only data inside a widget.</summary>
        internal bool IsWidgetData(string path)
        {
            string root = WidgetRoot + "\\";
            return path.StartsWith(root, StringComparison.OrdinalIgnoreCase) && path.IndexOf('\\', root.Length) > 0 && Path.HasExtension(path) && !IsWidgetCode(path);
        }

        /// <summary>Reads the widget folders again. True when something changed.</summary>
        public bool RefreshOwnWidgets()
        {
            string before = _json.Serialize(OwnWidgets);
            OwnWidgets.Clear();
            if (Directory.Exists(WidgetRoot))
            {
                foreach (string folder in Folders(WidgetRoot))
                {
                    if (Path.GetFileName(folder)[0] == '.' || OwnWidgets.Count == MaxOwnWidgets) continue;
                    OwnWidget w = TryReadWidget(folder);
                    if (w != null && FindOwnWidget(w.Id) == null) OwnWidgets.Add(w);
                }
            }
            return _json.Serialize(OwnWidgets) != before;
        }

        public static string WidgetId(string name)
        {
            string id = Regex.Replace((name ?? "").ToLowerInvariant(), "[^a-z0-9]+", "-").Trim('-');
            return id.Length > 40 ? id.Substring(0, 40).Trim('-') : id;
        }

        /// <summary>Null when the folder is no widget.</summary>
        public OwnWidget TryReadWidget(string folder)
        {
            try
            {
                string manifest = Path.Combine(folder, WidgetFile);
                if (!File.Exists(manifest)) return null;
                Dictionary<string, object> d = _json.Deserialize<Dictionary<string, object>>(File.ReadAllText(manifest, Encoding.UTF8));
                OwnWidget w = new OwnWidget { Folder = folder, Id = WidgetId(Path.GetFileName(folder.TrimEnd('\\', '/'))) };
                if (d == null || w.Id.Length == 0) return null;
                w.Key = OwnPrefix + w.Id;
                w.Name = Text(d, "name", Path.GetFileName(folder));
                w.Description = Text(d, "description", "");
                w.Author = Text(d, "author", "");
                w.Version = Text(d, "version", "");
                w.Entry = Text(d, "entry", "index.html").Replace('\\', '/');
                if (!IsInside(folder, w.Entry) || !File.Exists(Path.Combine(folder, w.Entry))) return null;
                object value;
                w.Width = (int)Math.Max(60, Math.Min(1600, ToDouble(d.TryGetValue("width", out value) ? value : null, 280)));
                w.Height = (int)Math.Max(28, Math.Min(1200, ToDouble(d.TryGetValue("height", out value) ? value : null, 160)));
                w.Frame = ToBool(d.TryGetValue("frame", out value) ? value : null, true);
                w.Pc = ToBool(d.TryGetValue("pc", out value) ? value : null, false);
                w.Interactive = ToBool(d.TryGetValue("interactive", out value) ? value : null, false);
                w.Apps = ToBool(d.TryGetValue("apps", out value) ? value : null, false);
                w.Calendar = ToBool(d.TryGetValue("calendar", out value) ? value : null, false);
                w.Audio = ToBool(d.TryGetValue("audio", out value) ? value : null, false);
                w.FullAccess = ToBool(d.TryGetValue("fullAccess", out value) ? value : null, false);
                if (d.TryGetValue("internet", out value) && value is ArrayList)
                {
                    foreach (object o in (ArrayList)value)
                    {
                        string site = Convert.ToString(o).Trim().ToLowerInvariant();
                        // Goes into a header, so nothing but a plain host name.
                        if (site == "*" || Regex.IsMatch(site, @"^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$")) w.Sites.Add(site);
                    }
                }
                w.Options = ReadOptions(d.TryGetValue("options", out value) ? value as Dictionary<string, object> : null);
                w.Options.RemoveAll(delegate(WallpaperOptionDef o) { return !Regex.IsMatch(o.Id, "^[A-Za-z0-9_-]{1,40}$") || Same("." + o.Id, Internet); });
                foreach (string file in Directory.GetFiles(folder, "*", SearchOption.AllDirectories)) if (IsWidgetCode(file)) w.Stamp = unchecked(w.Stamp * 31 + File.GetLastWriteTimeUtc(file).Ticks);
                return w;
            }
            catch (Exception ex)
            {
                Log.Write("Widget " + Path.GetFileName(folder), ex);
                return null;
            }
        }

        private static string Text(Dictionary<string, object> d, string key, string fallback)
        {
            object value;
            string text = d.TryGetValue(key, out value) && value != null ? Convert.ToString(value).Trim() : "";
            return text.Length == 0 ? fallback : text.Length > 300 ? text.Substring(0, 300) : text;
        }

        public bool WidgetMayGoOnline(OwnWidget w)
        {
            object value;
            return w.Sites.Count > 0 && Overlay.TryGetValue(w.Key + Internet, out value) && string.Join(" ", w.Sites) == value as string;
        }

        /// <summary>True when a folder or .zip file is a widget or has some directly inside it.</summary>
        public static bool HoldsWidget(string path)
        {
            if (Directory.Exists(path))
            {
                if (File.Exists(Path.Combine(path, WidgetFile))) return true;
                foreach (string sub in Directory.GetDirectories(path)) if (File.Exists(Path.Combine(sub, WidgetFile))) return true;
                return false;
            }
            if (Same(Path.GetFileName(path), WidgetFile)) return true;
            using (ZipArchive zip = ZipFile.OpenRead(path))
            {
                foreach (ZipArchiveEntry e in zip.Entries) if (Same(e.Name, WidgetFile) && e.FullName.Split('/', '\\').Length <= 2) return true;
            }
            return false;
        }

        /// <summary>Copies the widgets of a folder or .zip file in and switches them on. The same widget replaces its older copy.</summary>
        public List<OwnWidget> ImportWidgets(string path)
        {
            if (Same(Path.GetFileName(path), WidgetFile) && File.Exists(path)) path = Path.GetDirectoryName(path);
            List<string> ids = new List<string>();
            string stage = Path.Combine(WidgetRoot, "." + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(stage);
            try
            {
                string source = path;
                if (File.Exists(path))
                {
                    source = Path.Combine(stage, "zip");
                    Directory.CreateDirectory(source);
                    using (ZipArchive zip = ZipFile.OpenRead(path))
                    {
                        long bytes = 0;
                        foreach (ZipArchiveEntry e in zip.Entries) bytes += e.Length;
                        if (bytes > MaxWidgetBytes || zip.Entries.Count > MaxWidgetFiles) throw new InvalidDataException("A widget may have up to 2000 files and 200 MB.");
                        ThemeImport.Extract(zip, source);
                    }
                }
                List<string> found = new List<string>();
                if (File.Exists(Path.Combine(source, WidgetFile))) found.Add(source);
                else foreach (string sub in Directory.GetDirectories(source)) if (File.Exists(Path.Combine(sub, WidgetFile))) found.Add(sub);
                foreach (string folder in found)
                {
                    // Written right in the widget folder: nothing to copy.
                    if (Same(Path.GetDirectoryName(Path.GetFullPath(folder)), Path.GetFullPath(WidgetRoot))) { ids.Add(WidgetId(Path.GetFileName(folder))); continue; }
                    string copy = Path.Combine(stage, "widget");
                    long left = MaxWidgetBytes;
                    int files = MaxWidgetFiles;
                    CopyWidget(new DirectoryInfo(folder), copy, ref left, ref files, null);
                    OwnWidget fresh = TryReadWidget(copy);
                    if (fresh == null) throw new InvalidDataException("Its widget.json cannot be read, or the page it names is missing.");
                    string id = WidgetId(fresh.Name);
                    if (id.Length == 0) id = WidgetId(Path.GetFileName(folder == source ? path : folder));
                    if (id.Length == 0) id = "widget";
                    PlaceWidget(copy, id, stage, null, false);
                    ids.Add(id);
                }
            }
            finally
            {
                try { Directory.Delete(stage, true); } catch (Exception ex) { Log.Write("Clearing up after a widget", ex); }
            }
            RefreshOwnWidgets();
            List<OwnWidget> added = new List<OwnWidget>();
            foreach (string id in ids)
            {
                OwnWidget w = FindOwnWidget(id);
                if (w == null) throw new InvalidDataException(OwnWidgets.Count >= MaxOwnWidgets ? "Arkuzo shows up to 24 added widgets. Delete one first." : "Its widget.json cannot be read, or the page it names is missing.");
                ShowNew(w.Id);
                added.Add(w);
            }
            SaveConfig();
            return added;
        }

        // changed: the files that are new, null for all of them. stay: the old folder has files that could not be copied.
        private void PlaceWidget(string copy, string id, string stage, ICollection<string> changed, bool stay)
        {
            File.SetLastWriteTimeUtc(Path.Combine(copy, WidgetFile), DateTime.UtcNow);      // loads the page again, also when only its data is new
            string target = Path.Combine(WidgetRoot, id), aside = Path.Combine(stage, "old");
            bool replaces = Directory.Exists(target);
            TakeFullAccess(id);      // whoever made this version is not necessarily who made the last one
            if (stay) { OverwriteWidget(copy, target, changed); return; }
            try { if (replaces) Directory.Move(target, aside); }
            catch (IOException) { OverwriteWidget(copy, target, changed); return; }      // a program of the widget runs in its folder
            try { Directory.Move(copy, target); }
            catch
            {
                if (replaces) Directory.Move(aside, target);
                throw;
            }
            if (replaces) Directory.Move(aside, Path.Combine(stage, Guid.NewGuid().ToString("N")));
        }

        private static void OverwriteWidget(string copy, string target, ICollection<string> changed)
        {
            List<string> files = new List<string>();
            foreach (string file in Directory.GetFiles(copy, "*", SearchOption.AllDirectories))
            {
                string name = file.Substring(copy.Length + 1);
                if (name == WidgetFile || (changed != null && !changed.Contains(name.Replace('\\', '/')))) continue;
                if (File.Exists(Path.Combine(target, name)) && Same(File.ReadAllBytes(file), Path.Combine(target, name))) continue;
                files.Add(name);
            }
            files.Add(WidgetFile);      // last: it makes the page load again
            // All of them or none.
            foreach (string name in files)
            {
                try { if (File.Exists(Path.Combine(target, name))) using (new FileStream(Path.Combine(target, name), FileMode.Open, FileAccess.Write, FileShare.ReadWrite)) { } }
                catch (Exception ex)
                {
                    if (!(ex is IOException) && !(ex is UnauthorizedAccessException)) throw;
                    throw new InvalidDataException("\"" + name + "\" is in use. End the program that has it open and try again.");
                }
            }
            foreach (string name in files)
            {
                Directory.CreateDirectory(Path.GetDirectoryName(Path.Combine(target, name)));
                File.Copy(Path.Combine(copy, name), Path.Combine(target, name), true);
            }
        }

        private static bool Same(byte[] a, string file)
        {
            if (new FileInfo(file).Length != a.Length) return false;
            try { return System.Linq.Enumerable.SequenceEqual(a, File.ReadAllBytes(file)); }
            catch (IOException) { return false; }
        }

        private static void CopyWidget(DirectoryInfo from, string to, ref long bytes, ref int files, List<string> locked)
        {
            Directory.CreateDirectory(to);
            foreach (FileInfo f in from.GetFiles())
            {
                bytes -= f.Length;
                if (bytes < 0 || --files < 0) throw new InvalidDataException("A widget may have up to 2000 files and 200 MB.");
                try { f.CopyTo(Path.Combine(to, f.Name), true); }
                catch (IOException) { if (locked == null) throw; locked.Add(f.Name); }       // a program of the widget is writing to it
            }
            foreach (DirectoryInfo sub in from.GetDirectories())
            {
                if (sub.Name[0] != '.' && (sub.Attributes & FileAttributes.ReparsePoint) == 0) CopyWidget(sub, Path.Combine(to, sub.Name), ref bytes, ref files, locked);
            }
        }

        /// <summary>Switches a new widget on, at a place no other added widget has.</summary>
        private void ShowNew(string id)
        {
            string key = "own_" + id;
            Overlay["showOwn_" + id] = true;
            if (Overlay.ContainsKey(key + "X")) return;
            for (int n = 0; n < 9; n++)
            {
                double x = .28 + .18 * (n % 3), y = .25 + .2 * (n / 3);
                Overlay[key + "X"] = x;
                Overlay[key + "Y"] = y;
                if (!OwnWidgets.Exists(delegate(OwnWidget w) { return w.Id != id && Math.Abs(OverlayNumber(w.Key + "X", .4) - x) < .09 && Math.Abs(OverlayNumber(w.Key + "Y", .4) - y) < .1; })) return;
            }
        }

        private const string Helpers = "ps1|psm1|py|cmd|bat|cs|ini";        // what a widget with full access may bring along to run

        /// <summary>The files of a widget: the text of those that are text, null for the others.</summary>
        public Dictionary<string, string> ReadWidget(string id)
        {
            OwnWidget w = FindOwnWidget(id);
            Dictionary<string, string> files = new Dictionary<string, string>();
            foreach (string file in Directory.GetFiles(w.Folder, "*", SearchOption.AllDirectories))
            {
                bool text = Regex.IsMatch(Path.GetExtension(file), @"^\.(html|js|mjs|css|json|txt|svg|" + Helpers + ")$", RegexOptions.IgnoreCase) && new FileInfo(file).Length < 512 * 1024;
                files[file.Substring(w.Folder.Length + 1).Replace('\\', '/')] = text ? File.ReadAllText(file, Encoding.UTF8) : null;
            }
            return files;
        }

        /// <summary>Creates or changes a widget. It only takes the place of the old one when the result is a widget.</summary>
        public OwnWidget WriteWidget(string id, Dictionary<string, string> texts)
        {
            if (id.Length == 0 || WidgetId(id) != id) throw new InvalidDataException("The id may have small letters, digits and - in between, up to 40 characters.");
            OwnWidget old = FindOwnWidget(id);
            if (old == null && OwnWidgets.Count >= MaxOwnWidgets) throw new InvalidDataException("Arkuzo shows up to 24 added widgets. Delete one first.");
            string stage = Path.Combine(WidgetRoot, "." + Guid.NewGuid().ToString("N")), copy = Path.Combine(stage, id);
            Directory.CreateDirectory(copy);
            try
            {
                long bytes = MaxWidgetBytes;
                int files = MaxWidgetFiles;
                List<string> locked = new List<string>();
                if (old != null) CopyWidget(new DirectoryInfo(old.Folder), copy, ref bytes, ref files, locked);
                foreach (KeyValuePair<string, string> f in texts)
                {
                    if (!Regex.IsMatch(f.Key, @"^[A-Za-z0-9_-][A-Za-z0-9_. -]*(/[A-Za-z0-9_-][A-Za-z0-9_. -]*)*$") || Regex.IsMatch(f.Key, @"(^|/)(con|prn|aux|nul|com[0-9]|lpt[0-9])\s*(\.|/|$)", RegexOptions.IgnoreCase) || !IsInside(copy, f.Key) || !OwnWidgetPages.Types.ContainsKey(Path.GetExtension(f.Key)) && !Regex.IsMatch(f.Key, @"\.(" + Helpers + ")$", RegexOptions.IgnoreCase))
                        throw new InvalidDataException("\"" + f.Key + "\" is not a file name a widget can use.");
                    if (--files < 0) throw new InvalidDataException("A widget may have up to 2000 files and 200 MB.");
                    string target = Path.Combine(copy, f.Key);
                    Directory.CreateDirectory(Path.GetDirectoryName(target));
                    // Windows PowerShell takes a script for ANSI text unless it starts with this mark.
                    File.WriteAllText(target, f.Value, new UTF8Encoding(Regex.IsMatch(f.Key, @"\.psm?1$", RegexOptions.IgnoreCase)));
                }
                if (TryReadWidget(copy) == null) throw new InvalidDataException("This is no widget yet: it needs a valid widget.json, and the page it names (index.html).");
                PlaceWidget(copy, id, stage, texts.Keys, locked.Count > 0);
            }
            finally
            {
                try { Directory.Delete(stage, true); } catch (Exception ex) { Log.Write("Clearing up after a widget", ex); }
            }
            RefreshOwnWidgets();
            if (old == null) ShowNew(id);
            SaveConfig();
            return FindOwnWidget(id);
        }

        /// <summary>The widgets that come with Arkuzo and can be added with one click, by the name of their folder.</summary>
        public static readonly string[] ReadyWidgets = { "calendar", "notes", "launcher" };

        /// <summary>A new widget from the example, ready to be changed.</summary>
        public OwnWidget NewWidget(string name)
        {
            name = (name ?? "").Trim();
            return CopyNew(WidgetId(name).Length == 0 ? "My widget" : name, "widget-example");
        }

        /// <summary>A copy of a ready-made widget. It is the user's from then on: updates leave it as it is, like any other.</summary>
        public OwnWidget AddReadyWidget(string ready)
        {
            if (Array.IndexOf(ReadyWidgets, ready) < 0) throw new InvalidDataException("There is no ready-made widget \"" + ready + "\".");
            return CopyNew(ready, "widget-ready\\" + ready);
        }

        private OwnWidget CopyNew(string name, string from)
        {
            string id = WidgetId(name), folder = Path.Combine(WidgetRoot, id);
            for (int n = 2; Directory.Exists(folder); n++) folder = Path.Combine(WidgetRoot, WidgetId(id + "-" + n));
            long bytes = MaxWidgetBytes;
            int files = MaxWidgetFiles;
            CopyWidget(new DirectoryInfo(Path.Combine(_appDir, "ui", from)), folder, ref bytes, ref files, null);
            string manifest = Path.Combine(folder, WidgetFile), german = Path.Combine(folder, "widget.de.json");
            if (File.Exists(german))
            {
                if (Language == "de") File.Copy(german, manifest, true);
                File.Delete(german);
            }
            File.WriteAllText(manifest, File.ReadAllText(manifest, Encoding.UTF8).Replace("\"My widget\"", _json.Serialize(name)), new UTF8Encoding(false));
            RefreshOwnWidgets();
            OwnWidget w = FindOwnWidget(Path.GetFileName(folder));
            if (w == null) throw new InvalidDataException("Arkuzo shows up to 24 added widgets. Delete one first.");
            ShowNew(w.Id);
            SaveConfig();
            return w;
        }

        // ---------- what a widget saves (arkuzo.save) ----------
        // Not in its folder, which a new version replaces, and not with the settings, which a widget profile takes back to an older state.
        private const int MaxWidgetData = 64000;
        private readonly Dictionary<string, string> _widgetData = new Dictionary<string, string>();
        private readonly HashSet<string> _widgetDataLeft = new HashSet<string>();      // not on the disk yet
        private Timer _widgetDataTimer;

        private string WidgetDataFile(string id) { return Path.Combine(_dataDir, "widget-data", id + ".json"); }

        /// <summary>What the widget saved last, as JSON, or "".</summary>
        public string WidgetData(string id)
        {
            string json;
            if (_widgetData.TryGetValue(id, out json)) return json;
            json = "";
            try { if (File.Exists(WidgetDataFile(id))) json = File.ReadAllText(WidgetDataFile(id), Encoding.UTF8); }
            catch (Exception ex) { Log.Write("Reading what a widget saved", ex); }
            return _widgetData[id] = json;
        }

        private void KeepWidgetData(string id, string json)
        {
            if (string.IsNullOrEmpty(json) || json.Length > MaxWidgetData || WidgetId(id) != id || id.Length == 0) return;
            _widgetData[id] = json;
            _widgetDataLeft.Add(id);
        }

        public void SaveWidgetData(OwnWidget w, string json)
        {
            if (json == WidgetData(w.Id)) return;
            KeepWidgetData(w.Id, json);
            if (_widgetDataTimer == null)
            {
                _widgetDataTimer = new Timer { Interval = 1000 };
                _widgetDataTimer.Tick += delegate { WriteWidgetData(); };
            }
            _widgetDataTimer.Start();      // not from the start again: a widget that saves all the time still gets it written
        }

        private void WriteWidgetData()
        {
            if (_widgetDataTimer != null) _widgetDataTimer.Stop();
            foreach (string id in new List<string>(_widgetDataLeft))
            {
                try
                {
                    Directory.CreateDirectory(Path.GetDirectoryName(WidgetDataFile(id)));
                    WriteWhole(WidgetDataFile(id), _widgetData[id], null);
                    _widgetDataLeft.Remove(id);
                }
                catch (Exception ex) { Log.Write("Saving for a widget", ex); }
            }
        }

        /// <summary>Moves a widget and what it saved to the Recycle Bin and forgets its settings.</summary>
        public bool DeleteWidget(string idOrKey)
        {
            OwnWidget w = FindOwnWidget(idOrKey);
            if (w == null || !RecycleBin.Take(w.Folder)) return false;
            foreach (string key in new List<string>(Overlay.Keys)) if (OwnKeyOf(key) == w.Key) Overlay.Remove(key);
            ForgetRights(w);
            WriteWidgetData();
            _widgetData.Remove(w.Id);
            _widgetDataLeft.Remove(w.Id);
            if (File.Exists(WidgetDataFile(w.Id))) RecycleBin.Take(WidgetDataFile(w.Id));
            if (Directory.Exists(WidgetFiles(w))) RecycleBin.Take(WidgetFiles(w));
            RefreshOwnWidgets();
            SaveConfig();
            return true;
        }

        // The key of the added widget a setting belongs to, or null.
        private static string OwnKeyOf(string setting)
        {
            // Without ignoring case: the name is lower case, and what follows it starts with a capital or a dot.
            Match m = Regex.Match(setting, "^(?:showO|o)wn_([a-z0-9-]+)");
            return m.Success ? OwnPrefix + m.Groups[1].Value : null;
        }

        public void AllowInternet(OwnWidget w, bool allow)
        {
            Overlay[w.Key + Internet] = allow ? string.Join(" ", w.Sites) : "";
            SaveConfig();
        }

        /// <summary>The widgets for the Widgets page.</summary>
        public List<Dictionary<string, object>> DescribeOwnWidgets()
        {
            List<Dictionary<string, object>> list = new List<Dictionary<string, object>>();
            foreach (OwnWidget w in OwnWidgets)
            {
                Dictionary<string, object> d = DescribeWidget(w);
                d["id"] = w.Id;
                d["description"] = w.Description;
                d["author"] = w.Author;
                d["version"] = w.Version;
                d["sites"] = w.Sites;
                d["internet"] = WidgetMayGoOnline(w);
                d["options"] = DescribeOptions(w.Options);
                d["look"] = DescribeOptions(LookOptions);
                list.Add(d);
            }
            return list;
        }

        // What the user can change about any added widget, whether it brings options or not. Kept as own_xCard and so on; ui/overlay.js draws it.
        public static readonly List<WallpaperOptionDef> LookOptions = new List<WallpaperOptionDef>
        {
            new WallpaperOptionDef { Id = "Card", Label = "Card", Type = "select", Value = "As designed", Choices = new List<string> { "As designed", "With card", "Without card" } },
            new WallpaperOptionDef { Id = "Font", Label = "Font", Type = "select", Value = "From the look", Choices = new List<string> { "From the look", "Jakarta", "Grotesk", "Chrome", "Fraktur", "Segoe UI", "Georgia", "Consolas" } },
            new WallpaperOptionDef { Id = "Opacity", Label = "Opacity", Type = "range", Min = 20, Max = 100, Step = 5, Value = 100, Unit = "%" },
            new WallpaperOptionDef { Id = "Colors", Label = "Own colors", Type = "checkbox", Value = false },
            new WallpaperOptionDef { Id = "Accent", Label = "Accent color", Type = "color", Value = "#7dd3fc", ShowIf = "Colors" },
            new WallpaperOptionDef { Id = "Text", Label = "Text color", Type = "color", Value = "#f3f7ff", ShowIf = "Colors" }
        };

        public static List<Dictionary<string, object>> DescribeOptions(List<WallpaperOptionDef> options)
        {
            List<Dictionary<string, object>> list = new List<Dictionary<string, object>>();
            foreach (WallpaperOptionDef o in options)
            {
                Dictionary<string, object> d = new Dictionary<string, object>();
                d["id"] = o.Id;
                d["label"] = o.Label;
                d["type"] = o.Type;
                d["value"] = o.Value;
                d["min"] = o.Min;
                d["max"] = o.Max;
                d["step"] = o.Step;
                d["choices"] = o.Choices;
                d["hint"] = o.Hint;
                d["showIf"] = o.ShowIf;
                d["unit"] = o.Unit;
                list.Add(d);
            }
            return list;
        }

        /// <summary>What a page needs to show a widget.</summary>
        public Dictionary<string, object> DescribeWidget(OwnWidget w)
        {
            Dictionary<string, object> d = new Dictionary<string, object>(), values = new Dictionary<string, object>();
            foreach (WallpaperOptionDef o in w.Options)
            {
                if (o.Type == "heading") continue;
                object value;
                values[o.Id] = Overlay.TryGetValue(w.Key + "." + o.Id, out value) ? value : o.Value;
            }
            d["key"] = w.Key;
            d["name"] = w.Name;
            d["width"] = w.Width;
            d["height"] = w.Height;
            d["frame"] = w.Frame;
            d["pc"] = w.Pc;
            d["interactive"] = w.Interactive;
            d["saved"] = WidgetData(w.Id);
            d["values"] = values;
            DescribeAccess(w, d);
            // Another address for other rights: the page has to be asked for again.
            d["url"] = OwnWidgetPages.FrameRoot + w.Id + "?v=" + unchecked((ulong)w.Stamp).ToString("x") + (WidgetMayGoOnline(w) ? "i" : "") + (WidgetMayDoAll(w) ? "f" : "");      // loads again when a right comes or goes
            return d;
        }
    }

    // The code of a widget comes from anyone. It runs in a sandboxed frame of its own, sees nothing of the wallpaper or the app,
    // and may only load its own files. The policy is sent with every file, so the page cannot take it off.
    // No policy of its own keeps a page from leaving for another site with data in the address. So it sits in a second frame,
    // whose policy says what may be shown inside. (Cancelling in FrameNavigationStarting is too late: the request is out by then.)
    // shortcut: Chromium still opens a bare connection to the address of a page it then refuses, so a host name can get out; needs a proxy to stop.
    internal static class OwnWidgetPages
    {
        public const string Host = "widgets.arkuzo.local";
        public const string Root = "https://" + Host + "/";
        public const string FrameHost = "widget-frame.arkuzo.local";
        public const string FrameRoot = "https://" + FrameHost + "/";
        private const long MaxFile = 64 * 1024 * 1024;
        internal static readonly Dictionary<string, string> Types = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            { ".html", "text/html; charset=utf-8" }, { ".js", "text/javascript; charset=utf-8" }, { ".mjs", "text/javascript; charset=utf-8" }, { ".css", "text/css; charset=utf-8" },
            { ".json", "application/json; charset=utf-8" }, { ".txt", "text/plain; charset=utf-8" }, { ".svg", "image/svg+xml" }, { ".png", "image/png" }, { ".jpg", "image/jpeg" },
            { ".jpeg", "image/jpeg" }, { ".webp", "image/webp" }, { ".gif", "image/gif" }, { ".avif", "image/avif" }, { ".ico", "image/x-icon" }, { ".woff2", "font/woff2" }, { ".woff", "font/woff" },
            { ".ttf", "font/ttf" }, { ".otf", "font/otf" }, { ".mp4", "video/mp4" }, { ".webm", "video/webm" }, { ".mp3", "audio/mpeg" }, { ".ogg", "audio/ogg" }, { ".wav", "audio/wav" }, { ".wasm", "application/wasm" }
        };

        public static string Policy(WallpaperStore store, OwnWidget w)
        {
            string own = Root + w.Id + "/ " + Root + "-/", sites = "";
            if (store.WidgetMayGoOnline(w)) foreach (string s in w.Sites) sites += s == "*" ? " https: wss:" : " https://" + s + " wss://" + s;
            if (store.WidgetMayDoAll(w)) sites += " http://127.0.0.1:* ws://127.0.0.1:* http://localhost:* ws://localhost:*";      // helpers and other programs on this PC
            return "default-src " + own + " data: blob: 'unsafe-inline' 'unsafe-eval'" + sites + "; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; webrtc 'block'; sandbox allow-scripts";
        }

        /// <summary>Lets a page show widgets. ownBridge: the page is not a wallpaper, so the frames still need the bridge.</summary>
        public static async Task Prepare(CoreWebView2 web, WallpaperStore store, bool ownBridge)
        {
            try
            {
                Serve(web, store);
                if (ownBridge) await web.AddScriptToExecuteOnDocumentCreatedAsync("if(location.hostname==='" + Host + "'){" + ThemeAccess.Script + WallpaperHost.BuildBridgeScript() + "}");
                await web.AddScriptToExecuteOnDocumentCreatedAsync(File.ReadAllText(Path.Combine(store.AppDir, "ui", "widget-frame.js"), Encoding.UTF8));
            }
            catch (Exception ex) { Log.Write("Preparing own widgets", ex); }      // a WebView2 runtime from before 2024: everything else still works
        }

        /// <summary>Hands out the files of the widgets, and the fonts of the looks under "-".</summary>
        public static void Serve(CoreWebView2 web, WallpaperStore store)
        {
            // The frame has a process of its own. Only this way its files are asked for here as well.
            foreach (string root in new[] { Root, FrameRoot }) web.AddWebResourceRequestedFilter(root + "*", CoreWebView2WebResourceContext.All, CoreWebView2WebResourceRequestSourceKinds.All);
            web.WebResourceRequested += delegate(object sender, CoreWebView2WebResourceRequestedEventArgs e)
            {
                bool frame = e.Request.Uri.StartsWith(FrameRoot, StringComparison.OrdinalIgnoreCase);
                if (!frame && !e.Request.Uri.StartsWith(Root, StringComparison.OrdinalIgnoreCase)) return;
                string headers = null;
                Stream body = null;
                try { string path = new Uri(e.Request.Uri).AbsolutePath; body = frame ? OpenFrame(store, path, out headers) : Open(store, path, out headers); }
                catch (Exception ex) { Log.Write("A file of a widget", ex); }
                e.Response = body != null ? web.Environment.CreateWebResourceResponse(body, 200, "OK", headers)
                    : web.Environment.CreateWebResourceResponse(null, 404, "Not found", "Content-Security-Policy: default-src 'none'");
            };
        }

        /// <summary>The page of Arkuzo around a widget. It has a host for itself: the code of a widget can give its page any other address of its own host.</summary>
        internal static Stream OpenFrame(WallpaperStore store, string path, out string headers)
        {
            headers = null;
            OwnWidget shown = store.FindOwnWidget(path.TrimStart('/'));
            if (shown == null) return null;
            headers = "Content-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nContent-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-src " + Root + shown.Id + "/";
            return new MemoryStream(Encoding.UTF8.GetBytes("<!DOCTYPE html><style>html,body{margin:0;height:100%;overflow:hidden}iframe{display:block;width:100%;height:100%;border:0}</style>" +
                "<iframe sandbox=\"allow-scripts\" referrerpolicy=\"no-referrer\" src=\"" + Root + shown.Id + "/" + Uri.EscapeUriString(shown.Entry).Replace("\"", "%22") + "?v=" + unchecked((ulong)shown.Stamp).ToString("x") + "\"></iframe>" +
                "<script>const inner=document.querySelector('iframe').contentWindow,app=window.chrome&&chrome.webview;addEventListener('message',e=>{const d=e.data,direct=d&&d.type==='direct';" +
                // What is "direct" is between the widget and Arkuzo (WidgetFullAccess.cs). The theme around this page neither gets it nor gets it through.
                "if(e.source===parent){if(!direct)inner.postMessage(d,'*')}else if(e.source===inner){if(!direct)parent.postMessage(d,'*');else if(app)app.postMessage(d)}});" +
                "if(app)app.addEventListener('message',e=>inner.postMessage({type:'direct',answer:e.data},'*'))</script>"));
        }

        internal static Stream Open(WallpaperStore store, string path, out string headers)
        {
            headers = null;
            string[] parts = Uri.UnescapeDataString(path).TrimStart('/').Split(new[] { '/' }, 2);
            if (parts.Length < 2 || parts[1].Length == 0) return null;
            string folder, policy;
            if (parts[0] == "-")
            {
                folder = Path.Combine(store.AppDir, "ui", "widgets");
                policy = "default-src 'none'";
                string[] own = parts[1].Split('/');
                OwnWidget asks = own.Length == 2 ? store.WidgetByToken(own[0]) : null;
                if (asks != null)
                {
                    byte[] supply = store.WidgetSupply(asks, own[1]);
                    if (supply == null) return null;
                    headers = "Content-Type: " + Types[Path.GetExtension(own[1])] + "\r\nAccess-Control-Allow-Origin: *\r\nCache-Control: no-store\r\nContent-Security-Policy: " + policy;
                    return new MemoryStream(supply);
                }
                if (parts[1] == "calendar.js") folder = Path.Combine(store.AppDir, "ui");
                else if (!parts[1].EndsWith(".woff2", StringComparison.OrdinalIgnoreCase)) return null;
            }
            else
            {
                OwnWidget w = store.FindOwnWidget(parts[0]);
                if (w == null) return null;
                folder = w.Folder;
                policy = Policy(store, w);
            }
            if (!WallpaperStore.IsInside(folder, parts[1])) return null;
            FileInfo file = new FileInfo(Path.Combine(folder, parts[1]));
            if (!file.Exists || file.Length > MaxFile) return null;
            string type;
            if (!Types.TryGetValue(file.Extension, out type)) type = "application/octet-stream";
            // The frame has no origin of its own, so even its own files count as foreign without the permission.
            headers = "Content-Type: " + type + "\r\nAccess-Control-Allow-Origin: *\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nContent-Security-Policy: " + policy;
            return new MemoryStream(File.ReadAllBytes(file.FullName));
        }
    }

    internal static class RecycleBin
    {
        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct FileOperation
        {
            public IntPtr Window;
            public uint Action;
            public string From, To;
            public ushort Flags;
            public bool Aborted;
            public IntPtr Names;
            public string Title;
        }

        [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
        private static extern int SHFileOperation(ref FileOperation op);

        public static bool Take(string folder)
        {
            // delete; undo, no question, no window, no error window
            FileOperation op = new FileOperation { Action = 3, From = folder + "\0", Flags = 0x40 | 0x10 | 0x4 | 0x400 };
            return SHFileOperation(ref op) == 0 && !op.Aborted && !Directory.Exists(folder) && !File.Exists(folder);
        }
    }

    internal sealed partial class ManagerForm
    {
        /// <summary>After any change to the added widgets.</summary>
        private void ShowOwnWidgets()
        {
            if (!_host.ManuallyPaused) _watcher.PulseLiveEdit(3500);
            _host.SendOverlayConfig(_store.Overlay);
            SyncTelemetryState();
            _host.SendProfiles();
            PushFullState();
        }

        private void PickWidget()
        {
            using (OpenFileDialog dialog = new OpenFileDialog())
            {
                dialog.Title = Lang.T("Add a widget");
                dialog.Filter = Lang.T("Widgets") + "|" + WallpaperStore.WidgetFile + ";*.zip";
                dialog.RestoreDirectory = true;
                if (dialog.ShowDialog(this) == DialogResult.OK) ImportThemesAsync(new List<string> { dialog.FileName });
            }
        }

        private async void SendPrograms()
        {
            List<object> list = new List<object>();
            foreach (WidgetApp a in await Task.Run(new Func<List<WidgetApp>>(StartApps.List))) list.Add(new Dictionary<string, object> { { "name", a.Name }, { "target", a.Target } });
            if (_uiWeb != null) _uiWeb.PostWebMessageAsJson(_json.Serialize(new Dictionary<string, object> { { "type", "programs" }, { "programs", list } }));
        }

        private void PickProgram(OwnWidget w)
        {
            using (OpenFileDialog dialog = new OpenFileDialog())
            {
                dialog.Title = Lang.T("Choose a program");
                dialog.Filter = Lang.T("Programs") + "|*.exe;*.lnk;*.url";
                dialog.DereferenceLinks = false;      // a shortcut knows how its program has to be started
                dialog.RestoreDirectory = true;
                if (dialog.ShowDialog(this) != DialogResult.OK) return;
                try
                {
                    _store.AddApp(w, dialog.FileName);
                    _store.SaveRights();
                    ShowOwnWidgets();
                }
                catch (InvalidDataException ex) { TellWidgets(new List<OwnWidget>(), Lang.T(ex.Message)); }
            }
        }

        private void TellWidgets(List<OwnWidget> added, string error)
        {
            if (_uiWeb == null) return;
            Dictionary<string, object> msg = new Dictionary<string, object>();
            msg["type"] = "widgetsChanged";
            msg["key"] = added.Count > 0 ? added[added.Count - 1].Key : "";
            msg["error"] = error;
            _uiWeb.PostWebMessageAsJson(_json.Serialize(msg));
        }

        private void OnOwnWidgetMessage(string type, Dictionary<string, object> msg)
        {
            string id = msg.ContainsKey("id") ? Convert.ToString(msg["id"]) : "";
            OwnWidget w = _store.FindOwnWidget(id);
            try
            {
                if (type == "addOwnWidget") BeginInvoke(new Action(PickWidget));
                else if (type == "newOwnWidget")
                {
                    w = _store.NewWidget(null);
                    ShowOwnWidgets();
                    TellWidgets(new List<OwnWidget> { w }, "");
                    Elevation.OpenAsUser(w.Folder);
                }
                else if (type == "readyOwnWidget")
                {
                    w = _store.AddReadyWidget(Convert.ToString(msg["ready"]));
                    ShowOwnWidgets();
                    TellWidgets(new List<OwnWidget> { w }, "");
                }
                else if (w == null) return;
                else if (type == "listOwnWidget") SendPrograms();
                else if (type == "pickOwnWidget") BeginInvoke(new Action(delegate { PickProgram(w); }));
                else if (type == "appsOwnWidget" || type == "calendarOwnWidget")
                {
                    bool apps = type == "appsOwnWidget";
                    string gone = msg.ContainsKey("remove") ? Convert.ToString(msg["remove"]) : null;
                    if (gone != null && apps) _store.RightsOf(w).Apps.RemoveAll(delegate(WidgetApp a) { return a.Id == gone; });
                    else if (gone != null) _store.RightsOf(w).Calendars.RemoveAll(delegate(WidgetCalendar c) { return c.Id == gone; });
                    else if (apps) _store.AddApp(w, Convert.ToString(msg["add"]));
                    else _store.AddCalendar(w, Convert.ToString(msg["add"]));
                    _store.SaveRights();
                    ShowOwnWidgets();
                    TellWidgets(new List<OwnWidget>(), "");
                    if (!apps) _host.RefreshCalendars(false);
                }
                else if (type == "openOwnWidget") Elevation.OpenAsUser(w.Folder);
                else if (type == "setOwnWidgetInternet")
                {
                    _store.AllowInternet(w, Convert.ToBoolean(msg["value"]));
                    ShowOwnWidgets();
                }
                else if (type == "setOwnWidgetFull")
                {
                    _store.AllowAll(w, Convert.ToBoolean(msg["value"]));
                    ShowOwnWidgets();
                }
                else if (type == "deleteOwnWidget")
                {
                    bool gone = _store.DeleteWidget(id);
                    ShowOwnWidgets();
                    if (!gone) TellWidgets(new List<OwnWidget>(), w.Name + " could not be deleted. One of its files is probably open in another program.");
                }
            }
            catch (Exception ex)
            {
                Log.Write("Own widget", ex);
                TellWidgets(new List<OwnWidget>(), Lang.T(ex.Message));
            }
        }
    }
}
