using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Windows.Forms;

namespace Arkuzo
{
    // Widget profiles as files. A file may come from anyone: only known widget settings with sane values are
    // taken over, and pinned apps are neither written nor read, because using them starts programs.
    internal sealed partial class WallpaperStore
    {
        private const int MaxProfileFile = 64 * 1024;
        private const string ProfileMark = "arkuzoWidgetProfile";
        internal static readonly string[] WidgetStyles =
        {
            "Obsidian Glass", "Dark Gothic", "Kawaii Pastel", "Soft Cloud", "Cyberpunk HUD", "CRT Terminal", "Frutiger Aero", "Y2K Chrome", "Neo-Brutalist", "Retro 95"
        };

        public bool ExportProfile(string name, string file)
        {
            Dictionary<string, object> p = FindProfile(name);
            if (p == null) return false;
            Dictionary<string, object> d = new Dictionary<string, object>();
            d[ProfileMark] = 1;
            d["name"] = p["name"];
            d["overlay"] = Shareable((Dictionary<string, object>)p["overlay"]);
            File.WriteAllText(file, _json.Serialize(d));
            return true;
        }

        /// <summary>Adds the profile under a free name and returns that name, or null when the file is no profile.</summary>
        public string ImportProfile(string file)
        {
            Dictionary<string, object> d;
            try
            {
                if (new FileInfo(file).Length > MaxProfileFile) return null;
                d = _json.DeserializeObject(File.ReadAllText(file)) as Dictionary<string, object>;
            }
            catch (ArgumentException) { return null; }
            catch (InvalidOperationException) { return null; }
            object mark, title, overlay;
            if (d == null || !d.TryGetValue(ProfileMark, out mark) || !d.TryGetValue("overlay", out overlay) || !(overlay is Dictionary<string, object>)) return null;
            Dictionary<string, object> good = Shareable((Dictionary<string, object>)overlay);
            if (good.Count == 0) return null;

            string name = CleanName(d.TryGetValue("name", out title) ? title as string : null);
            if (name.Length == 0) name = CleanName(Path.GetFileNameWithoutExtension(file));
            string free = name;
            for (int i = 2; FindProfile(free) != null; i++)
            {
                string end = " " + i;
                free = name.Substring(0, Math.Min(name.Length, MaxProfileName - end.Length)) + end;
            }
            Dictionary<string, object> p = new Dictionary<string, object>();
            p["name"] = free;
            p["overlay"] = Copy(good);
            p["windows"] = new ArrayList();
            WidgetProfiles.Add(p);
            SaveConfig();
            return free;
        }

        // Which monitor a widget is on stays out too: the names mean something else on another PC.
        private static Dictionary<string, object> Shareable(Dictionary<string, object> overlay)
        {
            Dictionary<string, object> good = new Dictionary<string, object>();
            foreach (string w in BuiltInWidgets)      // added widgets and their settings are private
            {
                if (w == "profiles") continue;
                TakeSwitch(overlay, good, "show" + char.ToUpperInvariant(w[0]) + w.Substring(1));
                TakeNumber(overlay, good, w + "X", 0, 1);
                TakeNumber(overlay, good, w + "Y", 0, 1);
                TakeNumber(overlay, good, w + "Scale", .55, 1.8);
                TakeNumber(overlay, good, w + "W", 0, 6);
                TakeNumber(overlay, good, w + "H", 0, 6);
            }
            TakeSwitch(overlay, good, "showProcesses");
            TakeSwitch(overlay, good, "clockDate");
            TakeText(overlay, good, "clockFace", "^[A-Za-z ]{0,20}$");      // a name the app does not know shows the usual clock
            TakeText(overlay, good, "clockColor", "^(#[0-9a-fA-F]{6})?$");
            TakeText(overlay, good, "clockHours", "^(12|24)$");
            TakeSwitch(overlay, good, "musicVideo");
            TakeNumber(overlay, good, "glassOpacity", 20, 100);
            TakeNumber(overlay, good, "widgetScale", 75, 125);
            object style;
            if (overlay.TryGetValue("widgetStyle", out style) && Array.IndexOf(WidgetStyles, style as string) >= 0) good["widgetStyle"] = style;
            return good;
        }

        private static void TakeSwitch(Dictionary<string, object> from, Dictionary<string, object> to, string key)
        {
            object value;
            if (from.TryGetValue(key, out value) && value is bool) to[key] = value;
        }

        private static void TakeText(Dictionary<string, object> from, Dictionary<string, object> to, string key, string pattern)
        {
            object value;
            if (from.TryGetValue(key, out value) && value is string && System.Text.RegularExpressions.Regex.IsMatch((string)value, pattern)) to[key] = value;
        }

        private static void TakeNumber(Dictionary<string, object> from, Dictionary<string, object> to, string key, double min, double max)
        {
            object value;
            if (!from.TryGetValue(key, out value) || !(value is int || value is decimal || value is double)) return;
            double number = Convert.ToDouble(value);
            if (number >= min && number <= max) to[key] = value;
        }
    }

    internal sealed partial class ManagerForm
    {
        private void ExportWidgetProfile(string name)
        {
            if (_store.FindProfile(name) == null) return;
            using (SaveFileDialog dialog = new SaveFileDialog())
            {
                dialog.Title = Lang.T("Share widget profile");
                dialog.Filter = ProfileFilter();
                string file = name;
                foreach (char c in Path.GetInvalidFileNameChars()) file = file.Replace(c, '-');
                dialog.FileName = file + ".arkuzo-profile";
                dialog.RestoreDirectory = true;
                if (dialog.ShowDialog(this) != DialogResult.OK) return;
                try { _store.ExportProfile(name, dialog.FileName); }
                catch (Exception ex) { Problem(ex.Message); }
            }
        }

        private void ImportWidgetProfile()
        {
            using (OpenFileDialog dialog = new OpenFileDialog())
            {
                dialog.Title = Lang.T("Import widget profile");
                dialog.Filter = ProfileFilter();
                dialog.RestoreDirectory = true;
                if (dialog.ShowDialog(this) != DialogResult.OK) return;
                try
                {
                    if (_store.ImportProfile(dialog.FileName) == null) Problem("This file is not a widget profile.");
                    else PushProfiles();
                }
                catch (Exception ex) { Problem(ex.Message); }
            }
        }

        private static string ProfileFilter()
        {
            return Lang.T("Widget profiles") + "|*.arkuzo-profile|" + Lang.T("All files") + "|*.*";
        }

        private void Problem(string text)
        {
            MessageBox.Show(this, Lang.T(text), "Arkuzo", MessageBoxButtons.OK, MessageBoxIcon.Warning);
        }
    }
}
