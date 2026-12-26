using System;
using System.Collections.Generic;
using System.IO;

namespace Arkuzo
{
    // Deleting themes from the library, and getting the built-in ones back.
    internal sealed partial class WallpaperStore
    {
        // Built-in themes the user deleted. They are only left out: the updater would bring deleted files back.
        public readonly List<string> HiddenThemes = new List<string>();

        public bool IsOwnCopy(WallpaperItem item)
        {
            return ThemeAccess.IsImported(item) && string.Equals(Path.GetDirectoryName(item.FolderPath), ImportRoot, StringComparison.OrdinalIgnoreCase);
        }

        /// <summary>Takes themes out of the library. Returns the copies made by an import; the caller discards them once no page shows them.</summary>
        public List<string> DeleteThemes(IEnumerable<string> ids)
        {
            List<string> copies = new List<string>();
            List<string> gone = new List<string>();
            foreach (string id in ids)
            {
                WallpaperItem item = Find(id);
                if (item == null) continue;
                if (ThemeAccess.IsImported(item))
                {
                    if (IsOwnCopy(item)) copies.Add(item.FolderPath);
                    CustomFolders.RemoveAll(delegate(string f) { return Same(f, item.FolderPath); });
                }
                else
                {
                    if (item.IsBuiltIn) HiddenThemes.Add(item.Id);
                    // A built-in theme covers an installed one with the same id, which would show up in its place.
                    WorkshopService.UninstallTheme(item.Id, _workshopRoot);
                }
                gone.Add(item.Id);
            }
            RefreshWallpapers();
            foreach (string id in gone)
            {
                if (Find(id) != null) continue;     // its files could not be deleted
                Favorites.RemoveAll(delegate(string f) { return Same(f, id); });
                InternetThemes.RemoveAll(delegate(string f) { return Same(f, id); });
                foreach (string device in new List<string>(MonitorThemes.Keys))
                {
                    if (Same(MonitorThemes[device], id)) MonitorThemes.Remove(device);
                }
            }
            SaveConfig();
            return copies;
        }

        // Ember Tide and Last Train came with the app until 1.14.2. Whoever has them keeps them as Workshop themes with the same id.
        private void MoveFormerThemes()
        {
            string shared = Path.Combine(_builtInRoot, "atmosphere.js");
            foreach (string id in new string[] { "EmberTide", "LastTrain" })
            {
                try
                {
                    string old = Path.Combine(_builtInRoot, id);
                    if (Directory.Exists(old))
                    {
                        string target = Path.Combine(_workshopRoot, id);
                        bool deleted = HiddenThemes.Exists(delegate(string h) { return Same(h, id); });
                        if (!deleted && !Directory.Exists(target)) CopyFormerTheme(old, target);
                        Directory.Delete(old, true);
                    }
                    HiddenThemes.RemoveAll(delegate(string h) { return Same(h, id); });
                }
                catch (Exception ex)
                {
                    Log.Write("Moving " + id + " to the Workshop themes", ex);     // it stays where it is until the next start
                    shared = null;
                }
            }
            try { if (shared != null) File.Delete(shared); }
            catch (Exception ex) { Log.Write("Deleting atmosphere.js", ex); }
        }

        private void CopyFormerTheme(string old, string target)
        {
            string part = Path.Combine(_workshopRoot, "." + Path.GetFileName(target));     // hidden from the library until it is complete
            if (Directory.Exists(part)) Directory.Delete(part, true);
            Directory.CreateDirectory(part);
            foreach (string file in Directory.GetFiles(old)) File.Copy(file, Path.Combine(part, Path.GetFileName(file)));
            string page = Path.Combine(part, "index.html"), html = File.ReadAllText(page);
            foreach (string script in new string[] { "atmosphere.js", "weather.js" })
            {
                if (html.IndexOf("../" + script, StringComparison.Ordinal) < 0) continue;
                File.Copy(Path.Combine(_builtInRoot, script), Path.Combine(part, script));
                html = html.Replace("../" + script, script);
            }
            File.WriteAllText(page, html);
            Directory.Move(part, target);
        }

        public void RestoreThemes()
        {
            HiddenThemes.Clear();
            RefreshWallpapers();
            SaveConfig();
        }

        private static bool Same(string a, string b)
        {
            return string.Equals(a, b, StringComparison.OrdinalIgnoreCase);
        }
    }

    internal sealed partial class WallpaperHost
    {
        /// <summary>No theme left for this monitor: the normal Windows background shows again.</summary>
        private static void ShowNothing(MonitorSurface s)
        {
            s.Item = null;
            s.Ready = false;
            s.HostForm.Visible = false;
            if (s.WebView != null) s.WebView.Navigate("about:blank");
        }
    }

    internal sealed partial class ManagerForm
    {
        private void DeleteThemes(List<string> ids)
        {
            List<string> copies = _store.DeleteThemes(ids);
            if (_host.ShowsMissingTheme) ShowSelected();
            foreach (string folder in copies) MediaImport.Discard(folder);
            List<string> left = new List<string>();
            foreach (string id in ids)
            {
                WallpaperItem item = _store.Find(id);
                if (item != null) left.Add(item.Name);
            }
            WatchLibrary();
            PushFullState();
            Dictionary<string, object> msg = new Dictionary<string, object>();
            msg["type"] = "themesDeleted";
            msg["count"] = ids.Count - left.Count;
            msg["failed"] = left;
            if (_uiWeb != null) _uiWeb.PostWebMessageAsJson(_json.Serialize(msg));
            if (_workshopJson != null) FetchWorkshopAsync(false);
        }

        private void RestoreThemes()
        {
            _store.RestoreThemes();
            if (_host.ShowsMissingTheme) ShowSelected();
            PushFullState();
        }

        private static List<string> TextList(object value)
        {
            List<string> list = new List<string>();
            System.Collections.IEnumerable items = value as System.Collections.IEnumerable;
            if (items != null && !(value is string)) foreach (object o in items) list.Add(Convert.ToString(o));
            return list;
        }
    }
}
