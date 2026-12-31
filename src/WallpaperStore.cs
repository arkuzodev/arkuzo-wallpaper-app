using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Web.Script.Serialization;

namespace Arkuzo
{
    internal sealed class WallpaperOptionDef
    {
        public string Id;
        public string Label;
        public string Type;
        public object Value;
        public double Min;
        public double Max;
        public double Step;
        public List<string> Choices = new List<string>();
        // Only for the options of added widgets.
        public string Hint = "", ShowIf = "", Unit = "";
    }

    internal sealed class PinnedWindowConfig
    {
        public string Id;
        public string Title;
        public string ExePath;
        public string ProcessName;
        public string ClassName;
        public string Monitor;
        public double X;
        public double Y;
        public double W;
        public double H;
        public bool AutoLaunch = true;
        public string Aumid;
        public bool NeedsAdmin;
    }

    internal sealed class WallpaperItem
    {
        public string Id;
        public string Name;
        public string Author;
        public string Description;
        public string Version = "";
        public string Category = "";
        public ArrayList Tags = new ArrayList();
        public string FolderPath;
        public string EntryFile;
        public string ImageFile;
        public bool IsBuiltIn;
        public bool IsWorkshop;
        public bool WantsAudio;
        /// <summary>The checkbox that turns sound on. Null: the theme always wants it.</summary>
        public string AudioOption;
        public List<WallpaperOptionDef> Options = new List<WallpaperOptionDef>();
    }

    internal sealed partial class WallpaperStore
    {
        private readonly JavaScriptSerializer _json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };
        private System.Windows.Forms.Timer _saveTimer;
        private readonly string _appDir;
        private readonly string _builtInRoot;
        private readonly string _workshopRoot;
        private readonly string _dataDir;
        private readonly string _configPath;

        public List<WallpaperItem> Wallpapers { get; private set; }
        public string SelectedId { get; set; }
        public bool AutoPause { get; set; }
        public string Language { get; set; }       // auto, en or de
        public string SkippedVersion { get; set; }
        public string UpdateChannel { get; set; }
        public string InstalledChannel { get; set; }
        public List<string> CustomFolders { get; private set; }
        public List<string> Favorites { get; private set; }
        public List<string> InternetThemes { get; private set; }     // imported themes that may reach any website
        public List<string> DisabledMonitors { get; private set; }
        public bool HidePinnedFromTaskbar { get; set; }
        public bool RunAsAdmin { get; set; }
        public string Quality { get; set; }
        public string BatteryMode { get; set; }
        public bool OnBattery { get; set; }     // the current power state, never saved
        public RenderLimits Limits { get { return RenderLimits.For(Quality, BatteryMode, OnBattery); } }
        public List<PinnedWindowConfig> PinnedWindows { get; private set; }
        public Dictionary<string, Dictionary<string, object>> OptionValues { get; private set; }
        public Dictionary<string, object> Overlay { get; private set; }

        public string BuiltInRoot { get { return _builtInRoot; } }
        public string WorkshopRoot { get { return _workshopRoot; } }
        public string AppDir { get { return _appDir; } }
        public string DataDir { get { return _dataDir; } }
        public string ImportRoot { get { return Path.Combine(_dataDir, "imported"); } }

        public WallpaperStore()
        {
            _appDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
            _builtInRoot = Path.Combine(_appDir, "wallpapers");
            _dataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Arkuzo");
            _workshopRoot = Path.Combine(_dataDir, "workshop");
            _configPath = Path.Combine(_dataDir, "config.json");
            Wallpapers = new List<WallpaperItem>();
            CustomFolders = new List<string>();
            Favorites = new List<string>();
            InternetThemes = new List<string>();
            DisabledMonitors = new List<string>();
            HidePinnedFromTaskbar = true;
            PinnedWindows = new List<PinnedWindowConfig>();
            OptionValues = new Dictionary<string, Dictionary<string, object>>(StringComparer.OrdinalIgnoreCase);
            Overlay = CreateDefaultOverlay();
            AutoPause = true;
            Quality = RenderLimits.NormalizeQuality(null);
            BatteryMode = RenderLimits.NormalizeBatteryMode(null);
            SkippedVersion = "";
            Language = "auto";
            UpdateChannel = AutoUpdater.MainChannel;
            InstalledChannel = AutoUpdater.MainChannel;
            SelectedId = "ArkuzoSpace";
        }

        private static Dictionary<string, object> CreateDefaultOverlay()
        {
            Dictionary<string, object> d = new Dictionary<string, object>(StringComparer.OrdinalIgnoreCase);
            d["showClock"] = true;
            d["clockFace"] = "";
            d["clockColor"] = "";
            d["clockHours"] = "24";
            d["clockDate"] = true;
            d["clockX"] = 0.82;
            d["clockY"] = 0.04;
            d["clockScale"] = 1.0;
            d["showPc"] = true;
            d["showProcesses"] = true;
            d["pcX"] = 0.80;
            d["pcY"] = 0.19;
            d["pcScale"] = 1.0;
            d["showWeather"] = false;
            d["weatherX"] = 0.03;
            d["weatherY"] = 0.74;
            d["weatherScale"] = 1.0;
            d["weatherLocation"] = "";
            d["weatherUnits"] = "Celsius (°C)";
            d["glassOpacity"] = 74;
            d["widgetScale"] = 100;
            d["widgetStyle"] = "Obsidian Glass";
            d["showAgents"] = false;
            d["showMusic"] = false;
            d["showProfiles"] = false;
            d["profilesX"] = 0.03;
            d["profilesY"] = 0.42;
            d["profilesScale"] = 1.0;
            d["musicVideo"] = false;
            d["musicX"] = 0.39;
            d["musicY"] = 0.87;
            d["musicScale"] = 1.0;
            d["agentsX"] = 0.03;
            d["agentsY"] = 0.04;
            d["agentsScale"] = 1.0;
            d["showGpu"] = false;
            d["gpuX"] = 0.58;
            d["gpuY"] = 0.19;
            d["gpuScale"] = 1.0;
            foreach (string key in BuiltInWidgets) d[key + "W"] = d[key + "H"] = 0.0;      // 0: as large as its content
            return d;
        }

        public void ResetOverlayPositions()
        {
            Overlay["clockX"] = 0.82;
            Overlay["clockY"] = 0.04;
            Overlay["clockScale"] = 1.0;
            Overlay["pcX"] = 0.80;
            Overlay["pcY"] = 0.19;
            Overlay["pcScale"] = 1.0;
            Overlay["weatherX"] = 0.03;
            Overlay["weatherY"] = 0.74;
            Overlay["weatherScale"] = 1.0;
            Overlay["agentsX"] = 0.03;
            Overlay["agentsY"] = 0.04;
            Overlay["agentsScale"] = 1.0;
            Overlay["gpuX"] = 0.58;
            Overlay["gpuY"] = 0.19;
            Overlay["gpuScale"] = 1.0;
            Overlay["musicX"] = 0.39;
            Overlay["musicY"] = 0.87;
            Overlay["musicScale"] = 1.0;
            Overlay["profilesX"] = 0.03;
            Overlay["profilesY"] = 0.42;
            Overlay["profilesScale"] = 1.0;
            foreach (string key in WidgetKeys())
            {
                Overlay.Remove(key + "Monitor");
                if (FindOwnWidget(key) != null) foreach (string part in new[] { "X", "Y", "Scale" }) Overlay.Remove(key + part);
                Overlay[key + "W"] = Overlay[key + "H"] = 0.0;
            }
            SaveConfig();
        }

        public void SetOverlayOption(string key, object value)
        {
            if (string.IsNullOrEmpty(key)) return;
            Overlay[key] = value;
            SaveSoon();
        }

        public bool IsMonitorEnabled(string deviceName)
        {
            if (string.IsNullOrEmpty(deviceName)) return true;
            for (int i = 0; i < DisabledMonitors.Count; i++)
            {
                if (string.Equals(DisabledMonitors[i], deviceName, StringComparison.OrdinalIgnoreCase))
                {
                    return false;
                }
            }
            return true;
        }

        public void SetMonitorEnabled(string deviceName, bool enabled)
        {
            if (string.IsNullOrEmpty(deviceName)) return;
            if (enabled)
            {
                for (int i = DisabledMonitors.Count - 1; i >= 0; i--)
                {
                    if (string.Equals(DisabledMonitors[i], deviceName, StringComparison.OrdinalIgnoreCase))
                    {
                        DisabledMonitors.RemoveAt(i);
                    }
                }
            }
            else if (IsMonitorEnabled(deviceName))
            {
                DisabledMonitors.Add(deviceName);
            }
            SaveConfig();
        }

        /// <summary>key: clock, pc, weather, gpu, agents, music or profiles.</summary>
        public bool IsWidgetOn(string key)
        {
            return IsOn(Overlay, key);
        }

        public double OverlayNumber(string key, double fallback)
        {
            object value;
            return Overlay.TryGetValue(key, out value) ? ToDouble(value, fallback) : fallback;
        }

        public void Load()
        {
            FinishRestore();
            LoadConfig();
            MoveFormerThemes();
            RefreshWallpapers();
            RefreshOwnWidgets();
        }

        // A folder Windows will not list must not keep Arkuzo from starting.
        private static string[] Folders(string root)
        {
            try
            {
                string[] dirs = Directory.GetDirectories(root);
                Array.Sort(dirs, StringComparer.OrdinalIgnoreCase);
                return dirs;
            }
            catch (Exception ex)
            {
                Log.Write("Reading the themes", ex);
                return new string[0];
            }
        }

        public void RefreshWallpapers()
        {
            Wallpapers.Clear();
            if (Directory.Exists(_builtInRoot))
            {
                foreach (string d in Folders(_builtInRoot))
                {
                    if (HiddenThemes.Exists(delegate(string h) { return Same(h, Path.GetFileName(d)); })) continue;
                    WallpaperItem item = TryReadWallpaper(d, true);
                    if (item != null) Wallpapers.Add(item);
                }
            }

            if (Directory.Exists(_workshopRoot))
            {
                foreach (string wd in Folders(_workshopRoot))
                {
                    if (Path.GetFileName(wd)[0] == '.') continue;     // an install that is still running
                    WallpaperItem item = TryReadWallpaper(wd, false);
                    if (item == null) continue;
                    item.IsWorkshop = true;
                    item.Id = Path.GetFileName(wd);
                    bool exists = false;
                    for (int i = 0; i < Wallpapers.Count; i++)
                    {
                        if (string.Equals(Wallpapers[i].Id, item.Id, StringComparison.OrdinalIgnoreCase))
                        {
                            exists = true;
                            break;
                        }
                    }
                    if (!exists) Wallpapers.Add(item);
                }
            }

            foreach (string custom in CustomFolders)
            {
                if (Directory.Exists(custom))
                {
                    WallpaperItem item = TryReadWallpaper(custom, false);
                    if (item != null) Wallpapers.Add(item);
                }
            }

            if (GetSelected() == null && Wallpapers.Count > 0)
            {
                SelectedId = Wallpapers[0].Id;
            }
        }

        /// <summary>Changes whenever something the library shows has changed on disk.</summary>
        public string LibrarySignature()
        {
            StringBuilder sb = new StringBuilder(_json.Serialize(Wallpapers));
            foreach (WallpaperItem item in Wallpapers)
            {
                if (item.ImageFile != null) sb.Append('|').Append(File.GetLastWriteTimeUtc(item.ImageFile).Ticks);
            }
            return sb.ToString();
        }

        public WallpaperItem GetSelected()
        {
            for (int i = 0; i < Wallpapers.Count; i++)
            {
                if (string.Equals(Wallpapers[i].Id, SelectedId, StringComparison.OrdinalIgnoreCase))
                {
                    return Wallpapers[i];
                }
            }
            return null;
        }

        public void AddCustomFolder(string folder)
        {
            if (string.IsNullOrEmpty(folder) || !Directory.Exists(folder)) return;
            foreach (string f in CustomFolders)
            {
                if (string.Equals(f, folder, StringComparison.OrdinalIgnoreCase)) return;
            }
            CustomFolders.Add(folder);
            RefreshWallpapers();
            SaveConfig();
        }

        public void ToggleFavorite(string id)
        {
            if (string.IsNullOrEmpty(id)) return;
            int idx = -1;
            for (int i = 0; i < Favorites.Count; i++)
            {
                if (string.Equals(Favorites[i], id, StringComparison.OrdinalIgnoreCase))
                {
                    idx = i;
                    break;
                }
            }
            if (idx >= 0) Favorites.RemoveAt(idx);
            else Favorites.Add(id);
            SaveConfig();
        }

        /// <summary>What a page gets: the user's values, limited by the quality preset and battery mode.</summary>
        public Dictionary<string, object> GetEffectiveOptions(WallpaperItem item)
        {
            Dictionary<string, object> res = GetUserOptions(item);
            foreach (string id in new List<string>(res.Keys)) res[id] = Limits.Apply(id, res[id]);
            return res;
        }

        /// <summary>What the settings show: the user's own values.</summary>
        public Dictionary<string, object> GetUserOptions(WallpaperItem item)
        {
            Dictionary<string, object> res = new Dictionary<string, object>(StringComparer.OrdinalIgnoreCase);
            if (item == null) return res;

            Dictionary<string, object> saved = null;
            OptionValues.TryGetValue(item.Id, out saved);

            foreach (WallpaperOptionDef opt in item.Options)
            {
                object val = opt.Value;
                if (saved != null && saved.ContainsKey(opt.Id))
                {
                    val = saved[opt.Id];
                }
                res[opt.Id] = val;
            }
            return res;
        }

        public bool NeedsSound(WallpaperItem item)
        {
            if (item == null || !item.WantsAudio || item.AudioOption == null) return item != null && item.WantsAudio;
            object on;
            return GetUserOptions(item).TryGetValue(item.AudioOption, out on) && true.Equals(on);
        }

        public void SetOptionValue(string wallpaperId, string optionId, object value)
        {
            Dictionary<string, object> dict;
            if (!OptionValues.TryGetValue(wallpaperId, out dict))
            {
                dict = new Dictionary<string, object>(StringComparer.OrdinalIgnoreCase);
                OptionValues[wallpaperId] = dict;
            }
            dict[optionId] = value;
            SaveSoon();
        }

        public WallpaperItem TryReadTheme(string folder)
        {
            return TryReadWallpaper(folder, false);
        }

        // One broken theme folder must not keep the app from starting.
        private WallpaperItem TryReadWallpaper(string folder, bool builtIn)
        {
            try { return ReadWallpaper(folder, builtIn); }
            catch (Exception ex)
            {
                Log.Write("Theme " + (builtIn ? Path.GetFileName(folder) : folder), ex);
                return null;
            }
        }

        private WallpaperItem ReadWallpaper(string folder, bool builtIn)
        {
            string manifestPath = Path.Combine(folder, "octos.json");
            string indexPath = Path.Combine(folder, "index.html");
            string entry = "index.html";
            string name = Path.GetFileName(folder);
            string author = "Arkuzo";
            string desc = "";
            string img = Path.Combine(folder, "image.png");
            bool wantsAudio = false;
            string audioOption = null;
            List<WallpaperOptionDef> opts = new List<WallpaperOptionDef>();
            WallpaperItem item = new WallpaperItem();

            if (File.Exists(manifestPath))
            {
                try
                {
                    string raw = File.ReadAllText(manifestPath, Encoding.UTF8);
                    Dictionary<string, object> root = _json.Deserialize<Dictionary<string, object>>(raw);
                    if (root != null)
                    {
                        if (root.ContainsKey("name") && root["name"] != null) name = Convert.ToString(root["name"]);
                        if (root.ContainsKey("author") && root["author"] != null) author = Convert.ToString(root["author"]);
                        if (root.ContainsKey("description") && root["description"] != null) desc = Convert.ToString(root["description"]);
                        if (root.ContainsKey("version")) item.Version = Convert.ToString(root["version"]);
                        if (root.ContainsKey("category")) item.Category = Convert.ToString(root["category"]);
                        if (root.ContainsKey("tags")) item.Tags = root["tags"] as ArrayList ?? item.Tags;
                        if (root.ContainsKey("entry") && root["entry"] != null) entry = Convert.ToString(root["entry"]);
                        if (root.ContainsKey("audio") && root["audio"] != null)
                        {
                            audioOption = root["audio"] as string;
                            if (bool.TryParse(audioOption, out wantsAudio)) audioOption = null;
                            else if (audioOption != null) wantsAudio = true;
                            else try { wantsAudio = Convert.ToBoolean(root["audio"]); } catch { }
                        }
                        if (root.ContainsKey("image") && root["image"] != null)
                        {
                            string im = Convert.ToString(root["image"]);
                            if (!string.IsNullOrEmpty(im)) img = IsInside(folder, im) ? Path.Combine(folder, im) : "";
                        }

                        Dictionary<string, object> optMap = null;
                        if (root.ContainsKey("options")) optMap = root["options"] as Dictionary<string, object>;
                        else if (root.ContainsKey("prefs")) optMap = root["prefs"] as Dictionary<string, object>;

                        opts = ReadOptions(optMap);
                    }
                }
                catch (Exception ex) { Log.Write("octos.json in " + folder, ex); }
            }
            else if (!File.Exists(indexPath))
            {
                return null;
            }

            if (!IsInside(folder, entry) || !File.Exists(Path.Combine(folder, entry))) return null;

            item.WantsAudio = wantsAudio;
            item.AudioOption = audioOption;
            item.Id = builtIn ? Path.GetFileName(folder) : folder;
            item.Name = name;
            item.Author = author;
            item.Description = desc;
            item.FolderPath = folder;
            item.EntryFile = entry;
            item.ImageFile = File.Exists(img) ? img : null;
            item.IsBuiltIn = builtIn;
            item.Options = opts;
            return item;
        }

        private static List<WallpaperOptionDef> ReadOptions(Dictionary<string, object> map)
        {
            List<WallpaperOptionDef> opts = new List<WallpaperOptionDef>();
            if (map == null) return opts;
            foreach (KeyValuePair<string, object> kv in map)
            {
                Dictionary<string, object> od = kv.Value as Dictionary<string, object>;
                if (od == null) continue;
                WallpaperOptionDef def = new WallpaperOptionDef();
                def.Id = kv.Key;
                def.Label = od.ContainsKey("label") ? Convert.ToString(od["label"]) : kv.Key;
                def.Type = od.ContainsKey("type") ? Convert.ToString(od["type"]).ToLowerInvariant() : "checkbox";
                def.Value = od.ContainsKey("value") ? od["value"] : null;
                def.Min = od.ContainsKey("min") ? ToDouble(od["min"], 0) : 0;
                def.Max = od.ContainsKey("max") ? ToDouble(od["max"], 100) : 100;
                def.Step = od.ContainsKey("step") ? ToDouble(od["step"], 1) : 1;
                def.Hint = Text(od, "hint", "");
                def.ShowIf = Text(od, "showIf", "");
                def.Unit = Text(od, "unit", "");
                if (od.ContainsKey("options") && od["options"] is ArrayList)
                {
                    foreach (object c in (ArrayList)od["options"])
                    {
                        def.Choices.Add(Convert.ToString(c));
                    }
                }
                opts.Add(def);
            }
            return opts;
        }

        // Even asking whether a file exists signs in to the server when its path is \\server\share, so a theme may only name its own files.
        internal static bool IsInside(string folder, string file)
        {
            if (Path.IsPathRooted(file)) return false;
            string root = Path.GetFullPath(folder).TrimEnd('\\') + "\\";
            return Path.GetFullPath(root + file).StartsWith(root, StringComparison.OrdinalIgnoreCase);
        }

        internal static double ToDouble(object o, double fallback)
        {
            if (o == null) return fallback;
            try
            {
                if (o is double) return (double)o;
                if (o is decimal) return (double)(decimal)o;
                if (o is float) return (float)o;
                if (o is int) return (int)o;
                if (o is long) return (long)o;
                double v;
                if (double.TryParse(Convert.ToString(o, System.Globalization.CultureInfo.InvariantCulture),
                    System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out v))
                {
                    return v;
                }
            }
            catch { }
            return fallback;
        }

        internal static bool ToBool(object o, bool fallback)
        {
            if (o is bool) return (bool)o;
            bool v;
            return bool.TryParse(Convert.ToString(o), out v) ? v : fallback;
        }

        private Dictionary<string, object> ReadConfig(string path)
        {
            try
            {
                return File.Exists(path) ? _json.Deserialize<Dictionary<string, object>>(File.ReadAllText(path, Encoding.UTF8)) : null;
            }
            catch (Exception ex)
            {
                Log.Write("Reading " + path, ex);
                return null;
            }
        }

        private void LoadConfig()
        {
            try
            {
                Dictionary<string, object> root = ReadConfig(_configPath) ?? ReadConfig(_configPath + ".bak");
                if (root == null) return;

                if (root.ContainsKey("selectedId") && root["selectedId"] != null)
                    SelectedId = Convert.ToString(root["selectedId"]);
                if (root.ContainsKey("autoPause"))
                    AutoPause = ToBool(root["autoPause"], AutoPause);
                if (root.ContainsKey("skippedVersion") && root["skippedVersion"] != null)
                    SkippedVersion = Convert.ToString(root["skippedVersion"]);
                if (root.ContainsKey("customFolders") && root["customFolders"] is ArrayList)
                {
                    foreach (object f in (ArrayList)root["customFolders"])
                    {
                        string s = Convert.ToString(f);
                        if (!string.IsNullOrEmpty(s)) CustomFolders.Add(s);
                    }
                }
                if (root.ContainsKey("favorites") && root["favorites"] is ArrayList)
                {
                    foreach (object f in (ArrayList)root["favorites"])
                    {
                        string s = Convert.ToString(f);
                        if (!string.IsNullOrEmpty(s)) Favorites.Add(s);
                    }
                }
                if (root.ContainsKey("internetThemes") && root["internetThemes"] is ArrayList)
                {
                    foreach (object f in (ArrayList)root["internetThemes"]) InternetThemes.Add(Convert.ToString(f));
                }
                if (root.ContainsKey("disabledMonitors") && root["disabledMonitors"] is ArrayList)
                {
                    foreach (object d in (ArrayList)root["disabledMonitors"])
                    {
                        string s = Convert.ToString(d);
                        if (!string.IsNullOrEmpty(s) && IsMonitorEnabled(s)) DisabledMonitors.Add(s);
                    }
                }
                if (root.ContainsKey("updateChannel"))
                    UpdateChannel = AutoUpdater.NormalizeChannel(Convert.ToString(root["updateChannel"]));
                if (root.ContainsKey("installedChannel"))
                    InstalledChannel = AutoUpdater.NormalizeChannel(Convert.ToString(root["installedChannel"]));
                if (root.ContainsKey("runAsAdmin"))
                    RunAsAdmin = ToBool(root["runAsAdmin"], RunAsAdmin);
                if (root.ContainsKey("language"))
                    Language = Lang.Normalize(Convert.ToString(root["language"]));
                if (root.ContainsKey("quality"))
                    Quality = RenderLimits.NormalizeQuality(Convert.ToString(root["quality"]));
                if (root.ContainsKey("batteryMode"))
                    BatteryMode = RenderLimits.NormalizeBatteryMode(Convert.ToString(root["batteryMode"]));
                if (root.ContainsKey("hidePinnedFromTaskbar"))
                    HidePinnedFromTaskbar = ToBool(root["hidePinnedFromTaskbar"], HidePinnedFromTaskbar);
                if (root.ContainsKey("pinnedWindows") && root["pinnedWindows"] is ArrayList)
                {
                    PinnedWindows.AddRange(ReadPinned((ArrayList)root["pinnedWindows"]));
                }
                if (root.ContainsKey("optionValues") && root["optionValues"] is Dictionary<string, object>)
                {
                    Dictionary<string, object> map = (Dictionary<string, object>)root["optionValues"];
                    foreach (KeyValuePair<string, object> kv in map)
                    {
                        Dictionary<string, object> inner = kv.Value as Dictionary<string, object>;
                        if (inner != null)
                        {
                            Dictionary<string, object> values = new Dictionary<string, object>(StringComparer.OrdinalIgnoreCase);
                            foreach (KeyValuePair<string, object> v in inner) values[v.Key] = v.Value;
                            OptionValues[kv.Key] = values;
                        }
                    }
                }
                if (root.ContainsKey("overlay") && root["overlay"] is Dictionary<string, object>)
                {
                    Dictionary<string, object> ov = (Dictionary<string, object>)root["overlay"];
                    foreach (KeyValuePair<string, object> kv in ov)
                    {
                        Overlay[kv.Key] = kv.Value;
                    }
                }
                LoadThemePlan(root);
                LoadProfiles(root);
                if (root.ContainsKey("hiddenThemes") && root["hiddenThemes"] is ArrayList)
                {
                    foreach (object id in (ArrayList)root["hiddenThemes"]) HiddenThemes.Add(Convert.ToString(id));
                }
            }
            catch (Exception ex) { Log.Write("Loading settings", ex); }
        }

        private List<PinnedWindowConfig> ReadPinned(ArrayList items)
        {
            List<PinnedWindowConfig> list = new List<PinnedWindowConfig>();
            foreach (object itemObj in items)
            {
                Dictionary<string, object> pw = itemObj as Dictionary<string, object>;
                if (pw == null) continue;
                string id = pw.ContainsKey("id") ? Convert.ToString(pw["id"]) : "";
                if (string.IsNullOrEmpty(id)) continue;
                PinnedWindowConfig cfg = new PinnedWindowConfig();
                cfg.Id = id;
                cfg.Title = pw.ContainsKey("title") ? Convert.ToString(pw["title"]) : "";
                cfg.ExePath = pw.ContainsKey("exePath") ? Convert.ToString(pw["exePath"]) : "";
                cfg.ProcessName = pw.ContainsKey("processName") ? Convert.ToString(pw["processName"]) : "";
                cfg.ClassName = pw.ContainsKey("className") ? Convert.ToString(pw["className"]) : "";
                cfg.Aumid = pw.ContainsKey("aumid") ? Convert.ToString(pw["aumid"]) : "";
                cfg.NeedsAdmin = pw.ContainsKey("needsAdmin") && ToBool(pw["needsAdmin"], false);
                cfg.Monitor = pw.ContainsKey("monitor") ? Convert.ToString(pw["monitor"]) : "";
                double rx = pw.ContainsKey("x") ? ToDouble(pw["x"], 0.1) : 0.1;
                double ry = pw.ContainsKey("y") ? ToDouble(pw["y"], 0.1) : 0.1;
                double rw = pw.ContainsKey("w") ? ToDouble(pw["w"], 0.3) : 0.3;
                double rh = pw.ContainsKey("h") ? ToDouble(pw["h"], 0.3) : 0.3;
                bool corrupted = rx >= 0.92 || ry >= 0.92 || rw < 0.08 || rh < 0.08 ||
                    (rx >= 0.99 && ry >= 0.99 && rw >= 0.99 && rh >= 0.99);
                if (corrupted)
                {
                    int idx = list.Count;
                    cfg.W = 0.34;
                    cfg.H = 0.44;
                    cfg.X = Math.Min(0.55, 0.08 + (idx % 4) * 0.06);
                    cfg.Y = Math.Min(0.45, 0.10 + (idx % 4) * 0.05);
                }
                else
                {
                    cfg.W = Math.Max(0.10, Math.Min(0.95, rw));
                    cfg.H = Math.Max(0.10, Math.Min(0.95, rh));
                    cfg.X = Math.Max(0.0, Math.Min(Math.Min(0.88, Math.Max(0.0, 1.0 - cfg.W)), rx));
                    cfg.Y = Math.Max(0.0, Math.Min(Math.Min(0.88, Math.Max(0.0, 1.0 - cfg.H)), ry));
                }
                cfg.AutoLaunch = !pw.ContainsKey("autoLaunch") || ToBool(pw["autoLaunch"], true);
                list.Add(cfg);
            }
            return list;
        }

        private static List<Dictionary<string, object>> PinnedToConfig(List<PinnedWindowConfig> windows)
        {
            List<Dictionary<string, object>> list = new List<Dictionary<string, object>>();
            for (int i = 0; i < windows.Count; i++)
            {
                PinnedWindowConfig pw = windows[i];
                if (pw == null || string.IsNullOrEmpty(pw.Id)) continue;
                Dictionary<string, object> d = new Dictionary<string, object>();
                d["id"] = pw.Id;
                d["title"] = pw.Title ?? "";
                d["exePath"] = pw.ExePath ?? "";
                d["processName"] = pw.ProcessName ?? "";
                d["className"] = pw.ClassName ?? "";
                d["monitor"] = pw.Monitor ?? "";
                d["x"] = Math.Round(pw.X, 4);
                d["y"] = Math.Round(pw.Y, 4);
                d["w"] = Math.Round(pw.W, 4);
                d["h"] = Math.Round(pw.H, 4);
                d["autoLaunch"] = pw.AutoLaunch;
                d["aumid"] = pw.Aumid ?? "";
                d["needsAdmin"] = pw.NeedsAdmin;
                list.Add(d);
            }
            return list;
        }

        private bool _unsaved;       // also after a failed attempt, so that the next one or the end of the app tries again

        /// <summary>For values that change many times a second, such as a slider: writes half a second after the last one.</summary>
        public void SaveSoon()
        {
            if (_saveTimer == null)
            {
                _saveTimer = new System.Windows.Forms.Timer { Interval = 500 };
                _saveTimer.Tick += delegate { SaveConfig(); };
            }
            _unsaved = true;
            _saveTimer.Stop();
            _saveTimer.Start();
        }

        /// <summary>Before the app ends.</summary>
        public void SavePending()
        {
            if (_unsaved) SaveConfig();
            WriteWidgetData();
        }

        public void SaveConfig()
        {
            if (_saveTimer != null) _saveTimer.Stop();
            _unsaved = true;
            try
            {
                Directory.CreateDirectory(_dataDir);
                WriteConfig(ToConfig());
                _unsaved = false;
            }
            catch (Exception ex) { Log.Write("Saving settings", ex); }
        }

        private Dictionary<string, object> ToConfig()
        {
            Dictionary<string, object> root = new Dictionary<string, object>();
            root["selectedId"] = SelectedId;
            root["autoPause"] = AutoPause;
            root["skippedVersion"] = SkippedVersion ?? "";
            root["updateChannel"] = UpdateChannel;
            root["installedChannel"] = InstalledChannel;
            root["customFolders"] = CustomFolders;
            root["favorites"] = Favorites;
            root["language"] = Language;
            root["internetThemes"] = InternetThemes;
            root["disabledMonitors"] = DisabledMonitors;
            root["hidePinnedFromTaskbar"] = HidePinnedFromTaskbar;
            root["runAsAdmin"] = RunAsAdmin;
            root["quality"] = Quality;
            root["batteryMode"] = BatteryMode;
            root["pinnedWindows"] = PinnedToConfig(PinnedWindows);
            root["widgetProfiles"] = WidgetProfiles;
            root["hiddenThemes"] = HiddenThemes;
            root["optionValues"] = OptionValues;
            root["overlay"] = Overlay;
            SaveThemePlan(root);
            return root;
        }

        private void WriteConfig(Dictionary<string, object> root)
        {
            // A crash or power cut while writing must never leave a half-written file behind.
            WriteWhole(_configPath, _json.Serialize(root), _configPath + ".bak");
        }

        private static void WriteWhole(string path, string text, string old)
        {
            string temp = path + ".new";
            byte[] bytes = Encoding.UTF8.GetBytes(text);
            using (FileStream f = new FileStream(temp, FileMode.Create, FileAccess.Write))
            {
                f.Write(bytes, 0, bytes.Length);
                f.Flush(true);
            }
            for (int attempt = 0; ; attempt++)
            {
                try
                {
                    if (File.Exists(path)) File.Replace(temp, path, old);
                    else File.Move(temp, path);
                    return;
                }
                catch (IOException) { if (attempt == 5) throw; }        // a virus scanner or backup is just reading it
                System.Threading.Thread.Sleep(50);
            }
        }
    }
}
