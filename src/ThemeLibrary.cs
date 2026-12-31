using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.IO;
using System.IO.Compression;

namespace Arkuzo
{
    /// <summary>Reports, once things have settled, that a theme folder changed on disk.</summary>
    internal sealed class LibraryWatcher : IDisposable
    {
        private const int SettleMs = 700;

        private readonly ISynchronizeInvoke _ui;
        private readonly System.Windows.Forms.Timer _settle = new System.Windows.Forms.Timer();
        private readonly List<FileSystemWatcher> _watchers = new List<FileSystemWatcher>();

        public event Action Changed;
        public Predicate<string> Ignores = delegate { return false; };

        public LibraryWatcher(ISynchronizeInvoke ui)
        {
            _ui = ui;
            _settle.Interval = SettleMs;
            _settle.Tick += delegate
            {
                _settle.Stop();
                if (Changed != null) Changed();
            };
        }

        /// <summary>Roots hold one theme per subfolder. Single themes are watched without their subfolders.</summary>
        public void Watch(IEnumerable<string> roots, IEnumerable<string> themes)
        {
            Stop();
            foreach (string root in roots) Add(root, true);
            foreach (string theme in themes) Add(theme, false);
        }

        public void Poke()
        {
            _settle.Stop();
            _settle.Start();
        }

        public void Stop()
        {
            _settle.Stop();
            foreach (FileSystemWatcher w in _watchers) w.Dispose();
            _watchers.Clear();
        }

        public void Dispose()
        {
            Stop();
            _settle.Dispose();
        }

        private void Add(string folder, bool deep)
        {
            if (!Directory.Exists(folder)) return;
            FileSystemWatcher w = null;
            try
            {
                w = new FileSystemWatcher(folder);
                w.IncludeSubdirectories = deep;
                w.NotifyFilter = NotifyFilters.FileName | NotifyFilters.DirectoryName | NotifyFilters.LastWrite;
                w.InternalBufferSize = 32768;
                w.SynchronizingObject = _ui;
                FileSystemEventHandler changed = delegate(object sender, FileSystemEventArgs e) { if (!Ignores(e.FullPath)) Poke(); };
                w.Created += changed;
                w.Changed += changed;
                w.Deleted += changed;
                w.Renamed += delegate(object sender, RenamedEventArgs e) { if (!Ignores(e.FullPath)) Poke(); };
                w.Error += delegate { Poke(); };   // too many events at once, or the folder itself is gone
                w.EnableRaisingEvents = true;
                _watchers.Add(w);
            }
            catch
            {
                if (w != null) w.Dispose();        // for example a network drive that sends no events
            }
        }
    }

    /// <summary>Turns a dropped folder or .zip file into theme folders.</summary>
    internal static class ThemeImport
    {
        private const long MaxBytes = 2L * 1024 * 1024 * 1024;
        private const int MaxFiles = 20000;

        /// <summary>The folder itself if it is a theme, otherwise the themes directly inside it.</summary>
        public static List<string> Find(string folder, Func<string, WallpaperItem> read)
        {
            List<string> found = new List<string>();
            if (read(folder) != null)
            {
                found.Add(folder);
                return found;
            }
            foreach (string sub in Directory.GetDirectories(folder))
            {
                if (read(sub) != null) found.Add(sub);
            }
            return found;
        }

        /// <summary>Unpacks everything below the folder and refuses names that lead out of it.</summary>
        public static void Extract(ZipArchive zip, string folder)
        {
            string root = Path.GetFullPath(folder) + Path.DirectorySeparatorChar;
            foreach (ZipArchiveEntry entry in zip.Entries)
            {
                if (string.IsNullOrEmpty(entry.Name)) continue;
                string target = Path.GetFullPath(Path.Combine(root, entry.FullName));
                if (!target.StartsWith(root, StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException("The archive has an unsafe path.");
                Directory.CreateDirectory(Path.GetDirectoryName(target));
                entry.ExtractToFile(target, true);
            }
        }

        /// <summary>Unpacks a theme archive below importRoot. The same theme replaces its older copy.</summary>
        public static List<string> Unzip(string zipPath, string importRoot, Func<string, WallpaperItem> read)
        {
            List<string> result = new List<string>();
            string stage = Path.Combine(importRoot, "." + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(stage);
            try
            {
                using (ZipArchive zip = ZipFile.OpenRead(zipPath))
                {
                    long bytes = 0;
                    foreach (ZipArchiveEntry entry in zip.Entries) bytes += entry.Length;
                    if (bytes > MaxBytes || zip.Entries.Count > MaxFiles) throw new InvalidDataException("The archive is too large.");
                    Extract(zip, stage);
                }

                foreach (string theme in Find(stage, read))
                {
                    string name = theme == stage ? Path.GetFileNameWithoutExtension(zipPath) : Path.GetFileName(theme);
                    WallpaperItem fresh = read(theme);
                    // Without a manifest the name is the folder's, which is a random one for the stage.
                    string title = File.Exists(Path.Combine(theme, "octos.json")) ? fresh.Name : name;
                    string dest = Path.Combine(importRoot, name);
                    string aside = null;
                    for (int n = 2; Directory.Exists(dest); n++)
                    {
                        WallpaperItem old = read(dest);
                        if (old == null || string.Equals(old.Name, title, StringComparison.OrdinalIgnoreCase))
                        {
                            aside = Path.Combine(importRoot, "." + Guid.NewGuid().ToString("N"));
                            Directory.Move(dest, aside);
                            break;
                        }
                        dest = Path.Combine(importRoot, name + " " + n);
                    }
                    try { Directory.Move(theme, dest); }
                    catch
                    {
                        if (aside != null) Directory.Move(aside, dest);
                        throw;
                    }
                    if (aside != null)
                    {
                        try { Directory.Delete(aside, true); } catch (Exception ex) { Log.Write("Removing the replaced theme", ex); }
                    }
                    result.Add(dest);
                    if (theme == stage) break;
                }
                return result;
            }
            finally
            {
                try { if (Directory.Exists(stage)) Directory.Delete(stage, true); } catch { }
            }
        }
    }
}
