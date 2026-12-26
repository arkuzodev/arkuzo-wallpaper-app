using System;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;

namespace Arkuzo
{
    /// <summary>The first start of a downloaded Arkuzo.exe: is it new on this PC, where does it go, and is it there already?</summary>
    internal static class Setup
    {
        // Changed by the tests.
        internal static string DataDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Arkuzo");
        internal static string StartMenu = Environment.GetFolderPath(Environment.SpecialFolder.Programs);

        private static string Record { get { return Path.Combine(DataDir, "install-folder.txt"); } }

        /// <summary>Beside the data in %LocalAppData%\Arkuzo, not in it.</summary>
        public static string DefaultFolder
        {
            get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "Arkuzo"); }
        }

        /// <summary>The language files are not here yet, so the few texts of the setup come in both languages.</summary>
        public static string T(string english, string german)
        {
            return CultureInfo.CurrentUICulture.TwoLetterISOLanguageName == "de" ? german : english;
        }

        /// <summary>Nothing of Arkuzo lies beside the program. Anything else is an installation that lost files.</summary>
        public static bool IsNew(string appDir)
        {
            return !Directory.Exists(Path.Combine(appDir, "ui")) && !Directory.Exists(Path.Combine(appDir, "wallpapers"))
                && !File.Exists(Path.Combine(appDir, "VERSION"));
        }

        public static bool IsInstalled(string folder)
        {
            return File.Exists(Path.Combine(folder, "Arkuzo.exe")) && File.Exists(Path.Combine(folder, "ui\\index.html"));
        }

        /// <summary>Every normal start notes its folder, so that a freshly downloaded Arkuzo.exe finds it.</summary>
        public static void Remember(string appDir)
        {
            try
            {
                string folder = Path.GetFullPath(appDir).TrimEnd('\\');
                if (File.Exists(Record) && File.ReadAllText(Record) == folder) return;
                Directory.CreateDirectory(DataDir);
                File.WriteAllText(Record, folder);
            }
            catch (Exception ex) { Log.Write("Install folder", ex); }
        }

        /// <summary>The folder Arkuzo is installed in, or null. Versions before 1.12 left no note, but maybe an autostart entry.</summary>
        public static string Find(string autostart)
        {
            string noted = null;
            try { if (File.Exists(Record)) noted = File.ReadAllText(Record).Trim(); }
            catch (Exception ex) { Log.Write("Install folder", ex); }
            foreach (string exe in new string[] { noted + "\\Arkuzo.exe", (autostart ?? "").TrimStart('"').Split('"')[0] })
            {
                try
                {
                    string folder = Path.GetDirectoryName(exe);
                    if (!string.IsNullOrEmpty(folder) && Path.IsPathRooted(folder) && IsInstalled(folder)) return folder;
                }
                catch (ArgumentException) { }       // not a path
                catch (PathTooLongException) { }
            }
            return null;
        }

        /// <summary>Where the files really go: never loose between the files of somebody else.</summary>
        public static string FolderFor(string picked)
        {
            string folder = (picked ?? "").Trim().Trim('"');
            if (!Path.IsPathRooted(folder) || folder.StartsWith("\\") && !folder.StartsWith("\\\\")) throw new ArgumentException();
            folder = Path.GetFullPath(folder);
            if (string.Equals(Path.GetFileName(folder.TrimEnd('\\')), "Arkuzo", StringComparison.OrdinalIgnoreCase)) return folder.TrimEnd('\\');
            if (Directory.Exists(folder) && !IsInstalled(folder) || Path.GetPathRoot(folder) == folder)
            {
                foreach (string entry in Directory.GetFileSystemEntries(folder))
                {
                    if (!string.Equals(Path.GetFileName(entry), "Arkuzo.exe", StringComparison.OrdinalIgnoreCase)) return Path.Combine(folder, "Arkuzo");
                }
            }
            return folder;
        }

        /// <summary>Arkuzo.exe comes last: without it, a setup that broke off never looks like an installation.</summary>
        public static void Install(string folder, string exe, Action<string, int> reportProgress)
        {
            bool made = !Directory.Exists(folder);
            try
            {
                try
                {
                    Directory.CreateDirectory(folder);
                    UpdateInstaller.RequireWritable(folder);
                }
                catch (UnauthorizedAccessException)
                {
                    throw new IOException(T("Arkuzo may not write to this folder. Please choose another one.", "Arkuzo darf in diesen Ordner nicht schreiben. Bitte wähle einen anderen."));
                }
                Bootstrap.DownloadAndExtract(folder, reportProgress);
                string target = Path.Combine(folder, "Arkuzo.exe");
                if (!string.Equals(Path.GetFullPath(exe), target, StringComparison.OrdinalIgnoreCase)) File.WriteAllBytes(target, File.ReadAllBytes(exe));
                Remember(folder);
                Removal.Register(folder);
                AddToStartMenu(target);
            }
            catch
            {
                try { if (made) Directory.Delete(folder); } catch { }       // only when nothing is in it
                throw;
            }
        }

        // Without the entry Arkuzo still works, so a failure here is no failed setup.
        internal static void AddToStartMenu(string exe)
        {
            try
            {
                IShellLink link = (IShellLink)new ShellLink();
                link.SetPath(exe);
                link.SetWorkingDirectory(Path.GetDirectoryName(exe));
                ((IPersistFile)link).Save(Path.Combine(StartMenu, "Arkuzo.lnk"), true);
            }
            catch (Exception ex) { Log.Write("Start menu", ex); }
        }

        // WScript.Shell would be shorter, but fails with letters outside the Windows code page.
        [ComImport, Guid("00021401-0000-0000-C000-000000000046")]
        private class ShellLink { }

        [ComImport, InterfaceType(ComInterfaceType.InterfaceIsIUnknown), Guid("000214F9-0000-0000-C000-000000000046")]
        private interface IShellLink
        {
            void GetPath(IntPtr file, int size, IntPtr data, uint flags);
            void GetIDList(out IntPtr list);
            void SetIDList(IntPtr list);
            void GetDescription(IntPtr text, int size);
            void SetDescription([MarshalAs(UnmanagedType.LPWStr)] string text);
            void GetWorkingDirectory(IntPtr folder, int size);
            void SetWorkingDirectory([MarshalAs(UnmanagedType.LPWStr)] string folder);
            void GetArguments(IntPtr arguments, int size);
            void SetArguments([MarshalAs(UnmanagedType.LPWStr)] string arguments);
            void GetHotkey(out short key);
            void SetHotkey(short key);
            void GetShowCmd(out int show);
            void SetShowCmd(int show);
            void GetIconLocation(IntPtr file, int size, out int index);
            void SetIconLocation([MarshalAs(UnmanagedType.LPWStr)] string file, int index);
            void SetRelativePath([MarshalAs(UnmanagedType.LPWStr)] string file, uint reserved);
            void Resolve(IntPtr window, uint flags);
            void SetPath([MarshalAs(UnmanagedType.LPWStr)] string file);
        }
    }
}
