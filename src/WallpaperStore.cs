using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Web.Script.Serialization;
using Microsoft.Win32;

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
        public string FolderPath;
        public string EntryFile;
        public string ImageFile;
        public bool IsBuiltIn;
        public bool IsWorkshop;
        public bool WantsAudio;
        public List<WallpaperOptionDef> Options = new List<WallpaperOptionDef>();
    }

    internal sealed class WallpaperStore
    {
        private readonly JavaScriptSerializer _json = new JavaScriptSerializer();
        private readonly string _appDir;
        private readonly string _builtInRoot;
        private readonly string _workshopRoot;
        private readonly string _dataDir;
        private readonly string _configPath;

        public List<WallpaperItem> Wallpapers { get; private set; }
        public string SelectedId { get; set; }
        public bool AutoPause { get; set; }
        public string SkippedVersion { get; set; }
        public string UpdateChannel { get; set; }
        public string InstalledChannel { get; set; }
        public List<string> CustomFolders { get; private set; }
        public List<string> Favorites { get; private set; }
        public List<string> DisabledMonitors { get; private set; }
        public bool HidePinnedFromTaskbar { get; set; }
        public bool RunAsAdmin { get; set; }
        public List<PinnedWindowConfig> PinnedWindows { get; private set; }
        public Dictionary<string, Dictionary<string, object>> OptionValues { get; private set; }
        public Dictionary<string, object> Overlay { get; private set; }

        public string BuiltInRoot { get { return _builtInRoot; } }
        public string WorkshopRoot { get { return _workshopRoot; } }
        public string AppDir { get { return _appDir; } }
        public string DataDir { get { return _dataDir; } }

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
            DisabledMonitors = new List<string>();
            HidePinnedFromTaskbar = true;
            PinnedWindows = new List<PinnedWindowConfig>();
            OptionValues = new Dictionary<string, Dictionary<string, object>>(StringComparer.OrdinalIgnoreCase);
            Overlay = CreateDefaultOverlay();
            AutoPause = true;
            SkippedVersion = "";
            UpdateChannel = AutoUpdater.MainChannel;
            InstalledChannel = AutoUpdater.MainChannel;
            SelectedId = "ArkuzoSpace";
        }

        private static Dictionary<string, object> CreateDefaultOverlay()
        {
            Dictionary<string, object> d = new Dictionary<string, object>(StringComparer.OrdinalIgnoreCase);
            d["showClock"] = true;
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
            d["musicVideo"] = false;
            d["musicX"] = 0.39;
            d["musicY"] = 0.87;
            d["musicScale"] = 1.0;
            d["agentsX"] = 0.03;
            d["agentsY"] = 0.04;
            d["agentsScale"] = 1.0;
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
            Overlay["musicX"] = 0.39;
            Overlay["musicY"] = 0.87;
            Overlay["musicScale"] = 1.0;
            foreach (string key in new string[] { "clock", "pc", "weather", "agents", "music" }) Overlay.Remove(key + "Monitor");
            SaveConfig();
        }

        public void SetOverlayOption(string key, object value)
        {
            if (string.IsNullOrEmpty(key)) return;
            Overlay[key] = value;
            SaveConfig();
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

        public bool IsPcOverlayEnabled()
        {
            if (Overlay == null || !Overlay.ContainsKey("showPc") || Overlay["showPc"] == null) return true;
            try { return Convert.ToBoolean(Overlay["showPc"]); }
            catch { return true; }
        }

        public bool IsAgentsOverlayEnabled()
        {
            if (Overlay == null || !Overlay.ContainsKey("showAgents") || Overlay["showAgents"] == null) return false;
            try { return Convert.ToBoolean(Overlay["showAgents"]); }
            catch { return false; }
        }

        public void Load()
        {
            LoadConfig();
            RefreshWallpapers();
        }

        public void RefreshWallpapers()
        {
            Wallpapers.Clear();
            if (Directory.Exists(_builtInRoot))
            {
                string[] dirs = Directory.GetDirectories(_builtInRoot);
                Array.Sort(dirs, StringComparer.OrdinalIgnoreCase);
                foreach (string d in dirs)
                {
                    WallpaperItem item = TryReadWallpaper(d, true);
                    if (item != null) Wallpapers.Add(item);
                }
            }

            if (Directory.Exists(_workshopRoot))
            {
                string[] wdirs = Directory.GetDirectories(_workshopRoot);
                Array.Sort(wdirs, StringComparer.OrdinalIgnoreCase);
                foreach (string wd in wdirs)
                {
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

        public void RemoveCustomFolder(string folder)
        {
            for (int i = CustomFolders.Count - 1; i >= 0; i--)
            {
                if (string.Equals(CustomFolders[i], folder, StringComparison.OrdinalIgnoreCase))
                {
                    CustomFolders.RemoveAt(i);
                }
            }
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

        public Dictionary<string, object> GetEffectiveOptions(WallpaperItem item)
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

        public void SetOptionValue(string wallpaperId, string optionId, object value)
        {
            Dictionary<string, object> dict;
            if (!OptionValues.TryGetValue(wallpaperId, out dict))
            {
                dict = new Dictionary<string, object>(StringComparer.OrdinalIgnoreCase);
                OptionValues[wallpaperId] = dict;
            }
            dict[optionId] = value;
            SaveConfig();
        }

        private WallpaperItem TryReadWallpaper(string folder, bool builtIn)
        {
            string manifestPath = Path.Combine(folder, "octos.json");
            string indexPath = Path.Combine(folder, "index.html");
            string entry = "index.html";
            string name = Path.GetFileName(folder);
            string author = "Arkuzo";
            string desc = "";
            string img = Path.Combine(folder, "image.png");
            bool wantsAudio = false;
            List<WallpaperOptionDef> opts = new List<WallpaperOptionDef>();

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
                        if (root.ContainsKey("entry") && root["entry"] != null) entry = Convert.ToString(root["entry"]);
                        if (root.ContainsKey("audio") && root["audio"] != null)
                        {
                            try { wantsAudio = Convert.ToBoolean(root["audio"]); } catch { }
                        }
                        if (root.ContainsKey("image") && root["image"] != null)
                        {
                            string im = Convert.ToString(root["image"]);
                            if (!string.IsNullOrEmpty(im)) img = Path.Combine(folder, im);
                        }

                        Dictionary<string, object> optMap = null;
                        if (root.ContainsKey("options")) optMap = root["options"] as Dictionary<string, object>;
                        else if (root.ContainsKey("prefs")) optMap = root["prefs"] as Dictionary<string, object>;

                        if (optMap != null)
                        {
                            foreach (KeyValuePair<string, object> kv in optMap)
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
                                if (od.ContainsKey("options") && od["options"] is ArrayList)
                                {
                                    foreach (object c in (ArrayList)od["options"])
                                    {
                                        def.Choices.Add(Convert.ToString(c));
                                    }
                                }
                                opts.Add(def);
                            }
                        }
                    }
                }
                catch { }
            }
            else if (!File.Exists(indexPath))
            {
                return null;
            }

            if (!File.Exists(Path.Combine(folder, entry))) return null;

            WallpaperItem item = new WallpaperItem();
            item.WantsAudio = wantsAudio;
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

        private static double ToDouble(object o, double fallback)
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

        private void LoadConfig()
        {
            try
            {
                if (!File.Exists(_configPath)) return;
                string raw = File.ReadAllText(_configPath, Encoding.UTF8);
                Dictionary<string, object> root = _json.Deserialize<Dictionary<string, object>>(raw);
                if (root == null) return;

                if (root.ContainsKey("selectedId") && root["selectedId"] != null)
                    SelectedId = Convert.ToString(root["selectedId"]);
                if (root.ContainsKey("autoPause"))
                    AutoPause = Convert.ToBoolean(root["autoPause"]);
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
                    RunAsAdmin = Convert.ToBoolean(root["runAsAdmin"]);
                if (root.ContainsKey("hidePinnedFromTaskbar"))
                    HidePinnedFromTaskbar = Convert.ToBoolean(root["hidePinnedFromTaskbar"]);
                if (root.ContainsKey("pinnedWindows") && root["pinnedWindows"] is ArrayList)
                {
                    foreach (object itemObj in (ArrayList)root["pinnedWindows"])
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
                        cfg.NeedsAdmin = pw.ContainsKey("needsAdmin") && Convert.ToBoolean(pw["needsAdmin"]);
                        cfg.Monitor = pw.ContainsKey("monitor") ? Convert.ToString(pw["monitor"]) : "";
                        double rx = pw.ContainsKey("x") ? ToDouble(pw["x"], 0.1) : 0.1;
                        double ry = pw.ContainsKey("y") ? ToDouble(pw["y"], 0.1) : 0.1;
                        double rw = pw.ContainsKey("w") ? ToDouble(pw["w"], 0.3) : 0.3;
                        double rh = pw.ContainsKey("h") ? ToDouble(pw["h"], 0.3) : 0.3;
                        bool corrupted = rx >= 0.92 || ry >= 0.92 || rw < 0.08 || rh < 0.08 ||
                            (rx >= 0.99 && ry >= 0.99 && rw >= 0.99 && rh >= 0.99);
                        if (corrupted)
                        {
                            int idx = PinnedWindows.Count;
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
                        cfg.AutoLaunch = !pw.ContainsKey("autoLaunch") || Convert.ToBoolean(pw["autoLaunch"]);
                        PinnedWindows.Add(cfg);
                    }
                }
                if (root.ContainsKey("optionValues") && root["optionValues"] is Dictionary<string, object>)
                {
                    Dictionary<string, object> map = (Dictionary<string, object>)root["optionValues"];
                    foreach (KeyValuePair<string, object> kv in map)
                    {
                        Dictionary<string, object> inner = kv.Value as Dictionary<string, object>;
                        if (inner != null)
                        {
                            OptionValues[kv.Key] = new Dictionary<string, object>(inner, StringComparer.OrdinalIgnoreCase);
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
            }
            catch { }
        }

        public void SaveConfig()
        {
            try
            {
                Directory.CreateDirectory(_dataDir);
                Dictionary<string, object> root = new Dictionary<string, object>();
                root["selectedId"] = SelectedId;
                root["autoPause"] = AutoPause;
                root["skippedVersion"] = SkippedVersion ?? "";
                root["updateChannel"] = UpdateChannel;
                root["installedChannel"] = InstalledChannel;
                root["customFolders"] = CustomFolders;
                root["favorites"] = Favorites;
                root["disabledMonitors"] = DisabledMonitors;
                root["hidePinnedFromTaskbar"] = HidePinnedFromTaskbar;
                root["runAsAdmin"] = RunAsAdmin;
                List<Dictionary<string, object>> pwList = new List<Dictionary<string, object>>();
                for (int i = 0; i < PinnedWindows.Count; i++)
                {
                    PinnedWindowConfig pw = PinnedWindows[i];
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
                    pwList.Add(d);
                }
                root["pinnedWindows"] = pwList;
                root["optionValues"] = OptionValues;
                root["overlay"] = Overlay;
                File.WriteAllText(_configPath, _json.Serialize(root), Encoding.UTF8);
            }
            catch { }
        }

        public bool IsStartupEnabled()
        {
            try
            {
                using (RegistryKey key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run", false))
                {
                    if (key == null) return false;
                    object val = key.GetValue("Arkuzo");
                    return val != null && !string.IsNullOrEmpty(Convert.ToString(val));
                }
            }
            catch { return false; }
        }

        public void SetStartupEnabled(bool enable)
        {
            try
            {
                using (RegistryKey key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Run", true))
                {
                    if (key == null) return;
                    if (enable)
                    {
                        string exe = Path.Combine(_appDir, "Arkuzo.exe");
                        key.SetValue("Arkuzo", "\"" + exe + "\" --minimized");
                    }
                    else
                    {
                        key.DeleteValue("Arkuzo", false);
                    }
                }
            }
            catch { }
        }
    }
}
