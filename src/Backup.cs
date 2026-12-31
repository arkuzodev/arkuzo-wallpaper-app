using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Text;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace Arkuzo
{
    /// <summary>One file with the settings, favorites, widget profiles and themes that are not part of Arkuzo itself.</summary>
    internal sealed class BackupPlan
    {
        public string Json;
        public readonly List<KeyValuePair<string, string>> Folders = new List<KeyValuePair<string, string>>();     // name in the file -> folder

        /// <summary>Writes beside the target first, so that a failed attempt never replaces an older backup.</summary>
        public void Write(string file)
        {
            string part = file + ".part";
            try
            {
                using (ZipArchive zip = new ZipArchive(new FileStream(part, FileMode.Create, FileAccess.Write), ZipArchiveMode.Create))
                {
                    using (StreamWriter w = new StreamWriter(zip.CreateEntry(WallpaperStore.BackupEntry).Open(), new UTF8Encoding(false))) w.Write(Json);
                    foreach (KeyValuePair<string, string> f in Folders) Add(zip, f.Key, new DirectoryInfo(f.Value));
                }
                if (File.Exists(file)) File.Replace(part, file, null);
                else File.Move(part, file);
            }
            finally
            {
                try { File.Delete(part); } catch (IOException) { } catch (UnauthorizedAccessException) { }
            }
        }

        private static void Add(ZipArchive zip, string name, DirectoryInfo folder)
        {
            foreach (FileInfo f in folder.GetFiles()) zip.CreateEntryFromFile(f.FullName, name + "/" + f.Name, CompressionLevel.Fastest);
            foreach (DirectoryInfo sub in folder.GetDirectories())
            {
                // Not .git and the like, and no links: they can lead in a circle.
                if (sub.Name[0] != '.' && (sub.Attributes & FileAttributes.ReparsePoint) == 0) Add(zip, name + "/" + sub.Name, sub);
            }
        }
    }

    // Restoring only unpacks next to the settings. The next start puts everything in place, before a page or a setting is loaded.
    internal sealed partial class WallpaperStore
    {
        public const string BackupEntry = "backup.json";
        private const string BackupMark = "arkuzoBackup";
        private const long MaxBackupJson = 16 * 1024 * 1024;

        public bool RestoreFailed { get; private set; }

        private string RestoreRoot { get { return Path.Combine(_dataDir, ".restore"); } }

        public BackupPlan PlanBackup()
        {
            BackupPlan plan = new BackupPlan();
            ArrayList themes = new ArrayList();
            foreach (string folder in CustomFolders)
            {
                if (TryReadTheme(folder) == null) continue;
                string name = "themes/" + themes.Count + "/" + Path.GetFileName(folder.TrimEnd('\\', '/'));
                plan.Folders.Add(new KeyValuePair<string, string>(name, folder));
                Dictionary<string, object> theme = new Dictionary<string, object>();
                theme["name"] = name;
                theme["folder"] = folder;
                themes.Add(theme);
            }
            if (Directory.Exists(_workshopRoot))
            {
                foreach (string folder in Folders(_workshopRoot))
                {
                    if (Path.GetFileName(folder)[0] != '.') plan.Folders.Add(new KeyValuePair<string, string>("workshop/" + Path.GetFileName(folder), folder));
                }
            }
            foreach (OwnWidget w in OwnWidgets) plan.Folders.Add(new KeyValuePair<string, string>("widgets/" + w.Id, w.Folder));
            Dictionary<string, object> d = new Dictionary<string, object>();
            d[BackupMark] = 1;
            d["saved"] = DateTime.Now.ToString("yyyy-MM-dd HH:mm", CultureInfo.InvariantCulture);
            d["themes"] = themes;
            d["config"] = ToConfig();
            Dictionary<string, object> saved = new Dictionary<string, object>();
            foreach (OwnWidget w in OwnWidgets) if (WidgetData(w.Id).Length > 0) saved[w.Id] = WidgetData(w.Id);
            d["widgetData"] = saved;
            plan.Json = _json.Serialize(d);
            return plan;
        }

        /// <summary>The description inside a backup, or null when the file is none.</summary>
        public Dictionary<string, object> ReadBackup(string file)
        {
            try
            {
                using (ZipArchive zip = ZipFile.OpenRead(file))
                {
                    ZipArchiveEntry entry = zip.GetEntry(BackupEntry);
                    if (entry == null || entry.Length > MaxBackupJson) return null;
                    using (StreamReader r = new StreamReader(entry.Open(), Encoding.UTF8)) return CheckBackup(r.ReadToEnd());
                }
            }
            catch (InvalidDataException) { return null; }
        }

        private Dictionary<string, object> CheckBackup(string json)
        {
            try
            {
                Dictionary<string, object> d = _json.Deserialize<Dictionary<string, object>>(json);
                object value;
                if (d == null || !d.ContainsKey(BackupMark) || !d.TryGetValue("config", out value)) return null;
                Dictionary<string, object> config = value as Dictionary<string, object>;
                if (config == null) return null;
                CheckApps(config);
                if (config.TryGetValue("widgetProfiles", out value) && value is ArrayList)
                {
                    foreach (object p in (ArrayList)value) if (p is Dictionary<string, object>) CheckApps((Dictionary<string, object>)p);
                }
                return d;
            }
            catch (ArgumentException) { return null; }
            catch (InvalidOperationException) { return null; }
        }

        // Pinned apps are started. A backup that came from someone else must not bring its own program along.
        private void CheckApps(Dictionary<string, object> holder)
        {
            foreach (string key in new[] { "pinnedWindows", "windows" })
            {
                object value;
                if (!holder.TryGetValue(key, out value)) continue;
                ArrayList good = new ArrayList();
                if (value is ArrayList)
                {
                    foreach (PinnedWindowConfig w in ReadPinned((ArrayList)value)) if (IsLocalProgram(w.ExePath) && w.Aumid.IndexOfAny(new[] { '"', '/' }) < 0) good.Add(w);
                }
                holder[key] = Copy(PinnedToConfig(new List<PinnedWindowConfig>((PinnedWindowConfig[])good.ToArray(typeof(PinnedWindowConfig)))));
            }
        }

        private bool IsLocalProgram(string path)
        {
            if (string.IsNullOrEmpty(path)) return true;
            try
            {
                string full = Path.GetFullPath(path);
                return full.Length > 2 && full[1] == ':' && Same(full, path) && !full.StartsWith(_dataDir + "\\", StringComparison.OrdinalIgnoreCase);
            }
            catch (ArgumentException) { return false; }
            catch (NotSupportedException) { return false; }
            catch (PathTooLongException) { return false; }
        }

        /// <summary>The apps a backup would open, by name.</summary>
        public List<string> AppsIn(Dictionary<string, object> backup)
        {
            object value;
            List<string> names = new List<string>();
            if (((Dictionary<string, object>)backup["config"]).TryGetValue("pinnedWindows", out value) && value is ArrayList)
            {
                foreach (PinnedWindowConfig w in ReadPinned((ArrayList)value)) if (w.AutoLaunch && w.ProcessName.Length > 0 && !names.Contains(w.ProcessName)) names.Add(w.ProcessName);
            }
            return names;
        }

        /// <summary>Unpacks a backup for the next start.</summary>
        public void PrepareRestore(string file)
        {
            string root = RestoreRoot;
            if (Directory.Exists(root)) Directory.Delete(root, true);
            Directory.CreateDirectory(root);
            try
            {
                using (ZipArchive zip = ZipFile.OpenRead(file))
                {
                    long bytes = 0;
                    foreach (ZipArchiveEntry entry in zip.Entries) bytes += entry.Length;
                    if (bytes > new DriveInfo(Path.GetPathRoot(root)).AvailableFreeSpace - 512L * 1024 * 1024) throw new IOException("There is not enough free space for this backup.");
                    ThemeImport.Extract(zip, Path.Combine(root, "files"));
                }
                File.Move(Path.Combine(root, "files", BackupEntry), Path.Combine(root, BackupEntry));     // last: only now it counts
            }
            catch
            {
                try { Directory.Delete(root, true); } catch (IOException) { } catch (UnauthorizedAccessException) { }
                throw;
            }
        }

        private void FinishRestore()
        {
            string root = RestoreRoot;
            if (!Directory.Exists(root)) return;
            try
            {
                string json = Path.Combine(root, BackupEntry);
                if (File.Exists(json)) Restore(CheckBackup(File.ReadAllText(json, Encoding.UTF8)), Path.Combine(root, "files"));
            }
            catch (Exception ex)
            {
                RestoreFailed = true;
                Log.Write("Restoring the backup", ex);
            }
            try { Directory.Delete(root, true); } catch (Exception ex) { Log.Write("Removing the unpacked backup", ex); }
        }

        private void Restore(Dictionary<string, object> backup, string files)
        {
            if (backup == null) throw new InvalidDataException("This file is not an Arkuzo backup.");
            Dictionary<string, object> now = ReadConfig(_configPath) ?? ReadConfig(_configPath + ".bak") ?? new Dictionary<string, object>();
            ArrayList own = new ArrayList();
            object value;
            if (now.TryGetValue("customFolders", out value) && value is ArrayList) own.AddRange((ArrayList)value);

            // Settings name an own theme by its folder, which is a different one on another PC.
            Dictionary<string, string> moved = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            if (backup.TryGetValue("themes", out value) && value is ArrayList)
            {
                foreach (object o in (ArrayList)value)
                {
                    Dictionary<string, object> theme = o as Dictionary<string, object>;
                    object name, folder;
                    if (theme == null || !theme.TryGetValue("name", out name) || !theme.TryGetValue("folder", out folder) || !(name is string) || !(folder is string)) continue;
                    if (!IsInside(files, (string)name)) continue;
                    string place = own.Contains(folder) && TryReadTheme((string)folder) != null ? (string)folder : TakeTheme(Path.Combine(files, (string)name));
                    if (place == null) continue;
                    moved[(string)folder] = place;
                    if (!own.Contains(place)) own.Add(place);
                }
            }
            foreach (string[] kind in new[] { new[] { "workshop", _workshopRoot }, new[] { "widgets", WidgetRoot } })
            {
                string source = Path.Combine(files, kind[0]);
                if (!Directory.Exists(source)) continue;
                Directory.CreateDirectory(kind[1]);
                foreach (string folder in Directory.GetDirectories(source))
                {
                    string target = Path.Combine(kind[1], Path.GetFileName(folder));
                    if (Directory.Exists(target)) continue;      // the installed one may be newer
                    if (kind[0] == "widgets") TakeFullAccess(Path.GetFileName(folder));
                    Directory.Move(folder, target);
                }
            }

            if (backup.TryGetValue("widgetData", out value) && value is Dictionary<string, object>)
            {
                foreach (KeyValuePair<string, object> kv in (Dictionary<string, object>)value) KeepWidgetData(kv.Key, kv.Value as string);
                WriteWidgetData();
            }

            Dictionary<string, object> config = (Dictionary<string, object>)Rename(backup["config"], moved);
            config["customFolders"] = own;
            // These describe this PC and this copy of Arkuzo.
            foreach (string key in new[] { "installedChannel", "runAsAdmin", "skippedVersion" })
            {
                if (now.TryGetValue(key, out value)) config[key] = value;
                else config.Remove(key);
            }
            if (File.Exists(_configPath)) File.Copy(_configPath, Path.Combine(_dataDir, "config-before-restore.json"), true);
            WriteConfig(config);
        }

        private string TakeTheme(string folder)
        {
            WallpaperItem fresh = Directory.Exists(folder) ? TryReadTheme(folder) : null;
            if (fresh == null) return null;
            string name = Path.GetFileName(folder), target = Path.Combine(ImportRoot, name);
            Directory.CreateDirectory(ImportRoot);
            for (int n = 2; Directory.Exists(target); n++)
            {
                WallpaperItem old = TryReadTheme(target);
                if (old != null && Same(old.Name, fresh.Name)) return target;
                target = Path.Combine(ImportRoot, name + " " + n);
            }
            Directory.Move(folder, target);
            return target;
        }

        private static object Rename(object value, Dictionary<string, string> names)
        {
            string text = value as string, renamed;
            if (text != null) return names.TryGetValue(text, out renamed) ? renamed : text;
            ArrayList list = value as ArrayList;
            if (list != null)
            {
                for (int i = 0; i < list.Count; i++) list[i] = Rename(list[i], names);
                return list;
            }
            Dictionary<string, object> map = value as Dictionary<string, object>;
            if (map == null) return value;
            Dictionary<string, object> result = new Dictionary<string, object>();
            foreach (KeyValuePair<string, object> kv in map) result[names.TryGetValue(kv.Key, out renamed) ? renamed : kv.Key] = Rename(kv.Value, names);
            return result;
        }
    }

    internal sealed partial class ManagerForm
    {
        private bool _backupBusy;

        private async void SaveBackup()
        {
            if (_backupBusy) return;
            using (SaveFileDialog dialog = new SaveFileDialog())
            {
                dialog.Title = Lang.T("Save backup");
                dialog.Filter = Lang.T("Arkuzo backups") + "|*.arkuzo-backup";
                dialog.InitialDirectory = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
                dialog.FileName = "Arkuzo-" + DateTime.Now.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) + ".arkuzo-backup";
                if (dialog.ShowDialog(this) != DialogResult.OK) return;
                await RunBackup("Saving the backup...", delegate
                {
                    BackupPlan plan = _store.PlanBackup();
                    string file = dialog.FileName;
                    return Task.Run(delegate { plan.Write(file); });
                }, "Backup saved.");
            }
        }

        private async void RestoreBackup()
        {
            if (_backupBusy) return;
            string file;
            using (OpenFileDialog dialog = new OpenFileDialog())
            {
                dialog.Title = Lang.T("Restore backup");
                dialog.Filter = Lang.T("Arkuzo backups") + "|*.arkuzo-backup|" + Lang.T("All files") + "|*.*";
                dialog.InitialDirectory = Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments);
                if (dialog.ShowDialog(this) != DialogResult.OK) return;
                file = dialog.FileName;
            }
            Dictionary<string, object> backup;
            try { backup = _store.ReadBackup(file); }
            catch (Exception ex) { Problem(ex.Message); return; }
            if (backup == null) { Problem("This file is not an Arkuzo backup."); return; }

            object saved;
            backup.TryGetValue("saved", out saved);
            List<string> apps = _store.AppsIn(backup);
            string question = "Restore the backup from " + saved + "?\n\nIt replaces your settings, favorites and widget profiles. The themes you have now stay. Arkuzo restarts.\n\nOnly use backups you made yourself."
                + (apps.Count > 0 ? "\n\nThese apps are pinned in it and will open: " + string.Join(", ", apps) : "");
            if (MessageBox.Show(this, Lang.T(question), "Arkuzo", MessageBoxButtons.YesNo, MessageBoxIcon.Question, MessageBoxDefaultButton.Button2) != DialogResult.Yes) return;
            if (await RunBackup("Unpacking the backup...", delegate { return Task.Run(delegate { _store.PrepareRestore(file); }); }, "Arkuzo restarts...")) Restart();
        }

        private async Task<bool> RunBackup(string doing, Func<Task> work, string done)
        {
            _backupBusy = true;
            PushBackup(doing, true);
            string error = null;
            try { await work(); }
            catch (Exception ex)
            {
                Log.Write("Backup", ex);
                error = ex.Message;
            }
            _backupBusy = false;
            if (IsDisposed) return false;
            PushBackup(error == null ? done : "", false);
            if (error != null) Problem(error);
            return error == null;
        }

        private void PushBackup(string text, bool busy)
        {
            if (_uiWeb == null) return;
            Dictionary<string, object> msg = new Dictionary<string, object>();
            msg["type"] = "backup";
            msg["text"] = text;
            msg["busy"] = busy;
            try { _uiWeb.PostWebMessageAsJson(_json.Serialize(msg)); } catch (Exception ex) { Log.Write("Sending the backup state", ex); }
        }

        private void Restart()
        {
            if (!Elevation.IsAdmin) Elevation.RestartNormally = true;
            else if (!Elevation.RestartAsAdmin(false, _noUpdate)) return;
            _allowClose = true;
            Close();
        }
    }
}
