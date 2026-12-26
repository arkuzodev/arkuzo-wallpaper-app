using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Text;

namespace Arkuzo
{
    // Saves a backup on one simulated PC and restores it on others. Never touches the real settings.
    internal static class BackupTest
    {
        private static int _failed;
        private static string _root;

        private static void Check(string name, object expected, object actual)
        {
            bool ok = Equals(Convert.ToString(expected), Convert.ToString(actual));
            if (!ok) _failed++;
            Console.WriteLine((ok ? "ok    " : "FAIL  ") + name + (ok ? "" : "  expected " + expected + ", got " + actual));
        }

        private static string Theme(string folder, string text, string title)
        {
            Directory.CreateDirectory(folder);
            File.WriteAllText(Path.Combine(folder, "index.html"), text);
            if (title != null) File.WriteAllText(Path.Combine(folder, "octos.json"), "{\"name\":\"" + title + "\"}");
            return folder;
        }

        private static WallpaperStore Open(string pc)
        {
            WallpaperStore s = new WallpaperStore();
            string data = Path.Combine(_root, pc, "data");
            Directory.CreateDirectory(data);
            foreach (string[] f in new[] { new[] { "_dataDir", data }, new[] { "_configPath", Path.Combine(data, "config.json") }, new[] { "_workshopRoot", Path.Combine(data, "workshop") }, new[] { "_builtInRoot", Path.Combine(_root, pc, "app") } })
                typeof(WallpaperStore).GetField(f[0], BindingFlags.NonPublic | BindingFlags.Instance).SetValue(s, f[1]);
            Theme(Path.Combine(_root, pc, "app", "Space"), "space", null);
            s.Load();
            return s;
        }

        private static string Read(WallpaperItem item)
        {
            return item == null ? "none" : File.ReadAllText(Path.Combine(item.FolderPath, "index.html"));
        }

        private static string Change(string file, string name, Func<string, string> change, string extraEntry)
        {
            string copy = Path.Combine(_root, name);
            File.Copy(file, copy);
            using (ZipArchive zip = ZipFile.Open(copy, ZipArchiveMode.Update))
            {
                ZipArchiveEntry entry = zip.GetEntry(WallpaperStore.BackupEntry);
                string json;
                using (StreamReader r = new StreamReader(entry.Open())) json = r.ReadToEnd();
                entry.Delete();
                using (StreamWriter w = new StreamWriter(zip.CreateEntry(WallpaperStore.BackupEntry).Open())) w.Write(change(json));
                if (extraEntry != null) using (StreamWriter w = new StreamWriter(zip.CreateEntry(extraEntry).Open())) w.Write("x");
            }
            return copy;
        }

        private static void Run()
        {
            WallpaperStore a = Open("a");
            string own = Theme(Path.Combine(_root, "a", "my themes", "Lava & Ice"), "lava", "Lava"), media = Theme(Path.Combine(a.ImportRoot, "media-1"), "video", "Holiday");
            Theme(Path.Combine(own, ".git"), "secret", null);
            Theme(Path.Combine(own, "sub"), "deep", null);
            Theme(Path.Combine(a.WorkshopRoot, "Rhythm"), "rhythm 1", null);
            a.AddCustomFolder(own);
            a.AddCustomFolder(media);
            a.SelectedId = own;
            a.ToggleFavorite(media);
            a.ToggleFavorite("Rhythm");
            a.InternetThemes.Add(own);
            a.SetMonitorTheme("\\\\.\\DISPLAY2", media);
            a.SetOptionValue(own, "speed", 7);
            a.Rotation.DayTheme = own;
            a.Rotation.Sun = true;
            a.Language = "de";
            a.RunAsAdmin = true;
            a.InstalledChannel = "beta";
            a.Overlay["clockX"] = 0.25;
            string notepad = Path.Combine(Environment.SystemDirectory, "notepad.exe");
            a.PinnedWindows.Add(new PinnedWindowConfig { Id = "1", ExePath = notepad, ProcessName = "notepad", X = .1, Y = .1, W = .3, H = .3 });
            a.SaveProfile("Work");
            a.SaveConfig();

            string file = Path.Combine(_root, "my.arkuzo-backup");
            File.WriteAllText(file, "older");
            a.PlanBackup().Write(file);
            Check("nothing is left beside the backup", 1, Directory.GetFiles(_root, "my.*").Length);
            Dictionary<string, object> info = a.ReadBackup(file);
            Check("apps that would open are known before", "notepad", string.Join(",", a.AppsIn(info)));
            using (ZipArchive zip = ZipFile.OpenRead(file))
            {
                bool git = false, deep = false;
                foreach (ZipArchiveEntry e in zip.Entries) { git |= e.FullName.Contains(".git"); deep |= e.FullName.EndsWith("sub/index.html"); }
                Check("subfolders are in it, .git is not", "True False", deep + " " + git);
            }

            // A new PC that already has something of its own. The old folders do not exist there.
            Directory.Move(Path.Combine(_root, "a"), Path.Combine(_root, "a-away"));
            WallpaperStore b = Open("b");
            string kept = Theme(Path.Combine(b.ImportRoot, "Lava & Ice"), "another theme", "Other");
            b.AddCustomFolder(kept);
            Theme(Path.Combine(b.WorkshopRoot, "Rhythm"), "rhythm 2", null);
            b.PrepareRestore(file);
            Check("nothing changes before the restart", "Space", b.SelectedId == "Space" ? "Space" : Path.GetFileName(b.GetSelected().FolderPath));
            b.Quality = "low";
            b.SaveConfig();
            b = Open("b");
            Check("no error", false, b.RestoreFailed);
            Check("own theme is active under its new folder", "lava", Read(b.GetSelected()));
            Check("a different theme with the same folder name stays", "another theme", Read(b.Find(kept)));
            Check("its options came along", 7, b.GetUserOptions(b.GetSelected()).ContainsKey("speed") ? b.GetUserOptions(b.GetSelected())["speed"] : b.OptionValues[b.SelectedId]["speed"]);
            Check("display theme", "video", Read(b.GetOwnTheme("\\\\.\\DISPLAY2")));
            Check("favorites", "video,rhythm 2", Read(b.Find(b.Favorites[0])) + "," + Read(b.Find(b.Favorites[1])));
            Check("internet permission and day theme follow the folder", b.SelectedId + b.SelectedId, b.InternetThemes[0] + b.Rotation.DayTheme);
            Check("settings, widgets and profiles", "de high True 0.25 Work 1", b.Language + " " + b.Quality + " " + b.Rotation.Sun + " " + b.OverlayNumber("clockX", 0).ToString(System.Globalization.CultureInfo.InvariantCulture) + " " + b.WidgetProfiles[0]["name"] + " " + b.PinnedWindows.Count);
            Check("this PC keeps its channel and rights", "main False", b.InstalledChannel + " " + b.RunAsAdmin);
            Check("the unpacked copy is gone, the old settings are kept", "False True", Directory.Exists(Path.Combine(b.DataDir, ".restore")) + " " + File.ReadAllText(Path.Combine(b.DataDir, "config-before-restore.json")).Contains("\"quality\":\"low\""));
            int themes = b.Wallpapers.Count;
            b.PrepareRestore(file);
            b = Open("b");
            Check("a second time adds nothing twice", themes, b.Wallpapers.Count);
            Check("and still finds the theme", "lava", Read(b.GetSelected()));

            // The same PC again: folders that still exist are used where they are.
            Directory.Move(Path.Combine(_root, "a-away"), Path.Combine(_root, "a"));
            a = Open("a");
            a.SelectedId = "Space";
            a.SaveConfig();
            a.PrepareRestore(file);
            a = Open("a");
            Check("same PC: the theme stays in its folder", own, a.SelectedId);
            Check("same PC: no copy", 1, Directory.GetDirectories(a.ImportRoot).Length);

            // Files that are none, or that someone tampered with.
            File.WriteAllText(Path.Combine(_root, "text"), "hello");
            Check("a text file", null, a.ReadBackup(Path.Combine(_root, "text")));
            Check("no marker", null, a.ReadBackup(Change(file, "z1", delegate(string j) { return "{\"config\":{}}"; }, null)));
            Check("broken text", null, a.ReadBackup(Change(file, "z2", delegate(string j) { return j.Substring(0, 50); }, null)));
            string evil = Change(file, "z3", delegate(string j) { return j; }, "../../evil.txt");
            string error = "";
            try { a.PrepareRestore(evil); } catch (InvalidDataException ex) { error = ex.Message; }
            Check("a path that leads out is refused", "The archive has an unsafe path. False", error + " " + Directory.Exists(Path.Combine(a.DataDir, ".restore")));
            foreach (string exe in new[] { "\\\\server\\share\\x.exe", Path.Combine(a.DataDir, "imported", "x.exe"), "x.exe" })
            {
                string from = notepad.Replace("\\", "\\\\"), to = exe.Replace("\\", "\\\\");
                info = a.ReadBackup(Change(file, "z" + exe.Length + "e", delegate(string j) { return j.Replace(from, to); }, null));
                object profiles = ((Dictionary<string, object>)info["config"])["widgetProfiles"];
                Check("not started: " + exe.Replace(_root, ""), "0 0", a.AppsIn(info).Count + " " + ((ArrayList)((Dictionary<string, object>)((ArrayList)profiles)[0])["windows"]).Count);
            }

            // Something goes wrong while the next start puts it in place.
            a.PrepareRestore(file);
            File.WriteAllText(Path.Combine(a.DataDir, ".restore", WallpaperStore.BackupEntry), "{", Encoding.UTF8);
            a = Open("a");
            Check("a failure is reported and changes nothing", "True " + own + " False", a.RestoreFailed + " " + a.SelectedId + " " + Directory.Exists(Path.Combine(a.DataDir, ".restore")));
            Directory.CreateDirectory(Path.Combine(a.DataDir, ".restore", "files"));
            a = Open("a");
            Check("half unpacked: ignored and removed", "False False", a.RestoreFailed + " " + Directory.Exists(Path.Combine(a.DataDir, ".restore")));
        }

        private static int Main()
        {
            _root = Path.Combine(Path.GetTempPath(), "ArkuzoBackupTest-" + Guid.NewGuid().ToString("N").Substring(0, 8));
            Directory.CreateDirectory(_root);
            try { Run(); }
            catch (Exception ex) { _failed++; Console.WriteLine("FAIL  " + ex); }
            finally { try { Directory.Delete(_root, true); } catch { } }
            Console.WriteLine(_failed == 0 ? "ALL PASSED" : _failed + " FAILED");
            return _failed;
        }
    }
}
