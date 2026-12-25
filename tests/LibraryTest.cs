using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;

namespace Arkuzo
{
    internal static class LibraryTest
    {
        private static int _failed;

        private static void Check(bool ok, string what)
        {
            Console.WriteLine((ok ? "ok    " : "FAIL  ") + what);
            if (!ok) _failed++;
        }

        private static string Theme(string folder, string name)
        {
            Directory.CreateDirectory(folder);
            File.WriteAllText(Path.Combine(folder, "index.html"), "<p>" + name);
            File.WriteAllText(Path.Combine(folder, "octos.json"), "{\"name\":\"" + name + "\"}");
            return folder;
        }

        private static string Zip(string folder, string file)
        {
            if (File.Exists(file)) File.Delete(file);
            Directory.CreateDirectory(Path.GetDirectoryName(file));
            ZipFile.CreateFromDirectory(folder, file);
            return file;
        }

        private static bool WaitFor(Func<bool> done, int ms)
        {
            DateTime end = DateTime.UtcNow.AddMilliseconds(ms);
            while (!done() && DateTime.UtcNow < end) { Application.DoEvents(); Thread.Sleep(15); }
            return done();
        }

        [STAThread]
        private static int Main()
        {
            string root = Path.Combine(Path.GetTempPath(), "arkuzo-library-" + Guid.NewGuid().ToString("N"));
            string import = Path.Combine(root, "imported");
            try
            {
                WallpaperStore store = new WallpaperStore();
                Func<string, WallpaperItem> read = store.TryReadTheme;

                string one = Theme(Path.Combine(root, "pack", "One"), "One");
                Theme(Path.Combine(root, "pack", "Two"), "Two");
                Directory.CreateDirectory(Path.Combine(root, "pack", "notes"));
                Check(ThemeImport.Find(one, read).Count == 1, "a theme folder is found");
                Check(ThemeImport.Find(Path.Combine(root, "pack"), read).Count == 2, "a folder of themes gives each theme");
                Check(ThemeImport.Find(Path.Combine(root, "pack", "notes"), read).Count == 0, "a folder without a theme gives nothing");

                string big = Theme(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "workshop", "BigPicture"), "Big Picture");
                File.WriteAllBytes(Path.Combine(big, "image.png"), new byte[3000000]);
                File.WriteAllText(Path.Combine(one, "octos.json"), "{\"name\":\"One\",\"image\":\"\\\\\\\\server\\\\share\\\\a.png\"}");
                Check(read(one).ImageFile == null, "a theme with a picture on a server still loads, without it");
                Theme(one, "One");
                Check(WallpaperStore.IsInside(one, "img/a.png") && WallpaperStore.IsInside(one, "..a.png") && !WallpaperStore.IsInside(one, "../Two/a.png")
                    && !WallpaperStore.IsInside(one, @"\\server\share\a.png") && !WallpaperStore.IsInside(one, "//server/share/a.png") && !WallpaperStore.IsInside(one, @"C:\a.png"), "a theme can only name its own files");
                object listed = typeof(WorkshopService).GetMethod("Present", System.Reflection.BindingFlags.NonPublic | System.Reflection.BindingFlags.Static).Invoke(null, new object[] { null, root });
                string sent = new System.Web.Script.Serialization.JavaScriptSerializer().Serialize(listed);
                Check(sent.Contains("Big Picture") && sent.Length < 100000, "a large preview picture does not break the Workshop message");
                Directory.Delete(big, true);

                List<string> got = ThemeImport.Unzip(Zip(one, Path.Combine(root, "theme.zip")), import, read);
                Check(got.Count == 1 && got[0] == Path.Combine(import, "theme"), "a zip with the files at its top is unpacked");
                got = ThemeImport.Unzip(Zip(one, Path.Combine(root, "theme.zip")), import, read);
                Check(got[0] == Path.Combine(import, "theme"), "the same theme replaces its older copy");
                got = ThemeImport.Unzip(Zip(Path.Combine(root, "pack", "Two"), Path.Combine(root, "b", "theme.zip")), import, read);
                Check(got[0] == Path.Combine(import, "theme 2") && read(Path.Combine(import, "theme")).Name == "One", "another theme in a zip of the same name keeps both");
                Check(ThemeImport.Unzip(Zip(Path.Combine(root, "pack"), Path.Combine(root, "pack.zip")), import, read).Count == 2, "a zip of several folders gives each theme");

                string evil = Path.Combine(root, "evil.zip");
                using (ZipArchive z = ZipFile.Open(evil, ZipArchiveMode.Create))
                using (StreamWriter w = new StreamWriter(z.CreateEntry("../../escaped.html").Open())) w.Write("x");
                bool refused = false;
                try { ThemeImport.Unzip(evil, import, read); } catch (InvalidDataException) { refused = true; }
                Check(refused && !File.Exists(Path.Combine(root, "escaped.html")), "a zip cannot write outside its folder");
                Check(Directory.GetDirectories(import, ".*").Length == 0, "no temporary folders are left behind");

                Form form = new Form();
                IntPtr handle = form.Handle;
                int changes = 0;
                using (LibraryWatcher watcher = new LibraryWatcher(form))
                {
                    string live = Path.Combine(root, "live");
                    Directory.CreateDirectory(live);
                    watcher.Changed += delegate { changes++; };
                    watcher.Watch(new string[] { live, Path.Combine(root, "missing") }, new string[] { one });
                    Theme(Path.Combine(live, "New"), "New");
                    Check(WaitFor(delegate { return changes > 0; }, 4000) && changes == 1, "a new theme is reported once");
                    changes = 0;
                    File.WriteAllText(Path.Combine(one, "octos.json"), "{\"name\":\"Renamed\"}");
                    Check(WaitFor(delegate { return changes > 0; }, 4000), "an edited single theme is reported");
                    changes = 0;
                    watcher.Stop();
                    Theme(Path.Combine(live, "Later"), "Later");
                    Check(!WaitFor(delegate { return changes > 0; }, 1200), "a stopped watcher stays quiet");
                }
            }
            finally
            {
                Directory.Delete(root, true);
            }
            Console.WriteLine(_failed == 0 ? "ALL PASSED" : _failed + " FAILED");
            return _failed;
        }
    }
}
