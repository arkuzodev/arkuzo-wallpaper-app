using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

namespace Arkuzo
{
    /// <summary>
    /// Takes Arkuzo off this PC, from Windows Settings > Apps. Deletes by name only what Arkuzo put there: older versions could be
    /// installed between the files of somebody else, and other programs use the data folder too.
    /// </summary>
    internal static class Removal
    {
        public const string Arg = "--uninstall", HelperArg = "--uninstall-from";

        private const string HelperFolder = "ArkuzoRemove_";
        private const uint WM_QUIT_ARKUZO = 0x8002;     // ManagerForm

        // Changed by the tests.
        internal static string Key = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\Arkuzo";
        internal static Predicate<string> StopAutostart = Autostart.Remove;
        internal static string[] Shipped = ReadShipped();
        internal static int PatienceMs = 15000;

        private static readonly string[] Data = { "WebView2", "workshop", "imported", "widgets", "widget-data", "widget-files", "widget-access.json", "ai-access.json", "config.json", "config.json.bak", "config-before-restore.json", ".restore", "window_restore.json", "arkuzo.log", "crash.log" };

        private delegate bool WindowCallback(IntPtr window, IntPtr parameter);

        [DllImport("user32.dll")] private static extern bool EnumWindows(WindowCallback callback, IntPtr parameter);
        [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out int pid);
        [DllImport("user32.dll")] private static extern bool PostMessage(IntPtr window, uint message, IntPtr wParam, IntPtr lParam);

        // build.ps1 lists the files of this and of older versions.
        private static string[] ReadShipped()
        {
            using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("files.txt"))
            {
                if (s == null) return new string[0];
                using (StreamReader r = new StreamReader(s)) return r.ReadToEnd().Split(new char[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries);
            }
        }

        /// <summary>The folder Arkuzo is developed in is no installation.</summary>
        public static bool IsWorkingCopy(string folder)
        {
            string git = Path.Combine(folder, ".git");
            return Directory.Exists(git) || File.Exists(git);
        }

        /// <summary>Lists Arkuzo in Windows Settings. Runs at every start, because an update changes the version.</summary>
        public static void Register(string folder)
        {
            if (IsWorkingCopy(folder)) return;
            try
            {
                string exe = Path.Combine(folder, "Arkuzo.exe");
                using (RegistryKey key = Registry.CurrentUser.CreateSubKey(Key))
                {
                    key.SetValue("DisplayName", "Arkuzo");
                    key.SetValue("DisplayVersion", AutoUpdater.CurrentVersion);
                    key.SetValue("Publisher", "Arkuzo");
                    key.SetValue("DisplayIcon", exe);
                    key.SetValue("InstallLocation", folder);
                    key.SetValue("UninstallString", "\"" + exe + "\" " + Arg);
                    key.SetValue("NoModify", 1);
                    key.SetValue("NoRepair", 1);
                }
            }
            catch (Exception ex) { Log.Write("Windows Settings entry", ex); }
        }

        private static string Registered()
        {
            using (RegistryKey key = Registry.CurrentUser.OpenSubKey(Key)) return key != null ? key.GetValue("InstallLocation") as string : null;
        }

        /// <summary>A program cannot delete itself, so a copy in the temp folder does the work.</summary>
        public static void Launch()
        {
            string dir = Path.Combine(Path.GetTempPath(), HelperFolder + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(dir);
            string helper = Path.Combine(dir, "Arkuzo.exe");
            File.Copy(Application.ExecutablePath, helper);
            // The dot keeps the last backslash from escaping the quote.
            Process.Start(new ProcessStartInfo(helper, HelperArg + " \"" + AppDomain.CurrentDomain.BaseDirectory + ".\"") { UseShellExecute = false, WorkingDirectory = dir }).Dispose();
        }

        /// <summary>Returns the folder when files of somebody else are left in it, otherwise null. Can be repeated after a failure.</summary>
        public static string Remove(string folder, bool withData, Action<string, int> report)
        {
            if (IsWorkingCopy(folder)) throw new IOException(Setup.T("This is the folder Arkuzo is developed in. Nothing was deleted.", "In diesem Ordner wird Arkuzo entwickelt. Es wurde nichts gelöscht."));
            string exe = Path.Combine(folder, "Arkuzo.exe");

            report(Setup.T("Closing Arkuzo", "Arkuzo wird beendet"), 5);
            Quit(exe);
            if (!StopAutostart(exe)) throw new IOException(Setup.T("Windows needs your permission to remove the entry that starts Arkuzo. Nothing was deleted.", "Windows braucht deine Erlaubnis, um den Autostart von Arkuzo zu entfernen. Es wurde nichts gelöscht."));

            string deleting = Setup.T("Deleting files", "Dateien werden gelöscht");
            for (int i = 0; i < Shipped.Length; i++)
            {
                report(deleting, 15 + 60 * i / Shipped.Length);
                Delete(RepoFiles.SafeJoin(folder, Shipped[i]));
            }
            foreach (string dir in new string[] { "ui", "assets", "wallpapers" }) DeleteEmpty(Path.Combine(folder, dir));
            // The program last: until then Windows Settings can start this again.
            foreach (string name in new string[] { "Microsoft.Web.WebView2.Core.dll", "WebView2Loader.dll", "VERSION", "version.json", "update-state.tmp", "Arkuzo.exe" }) Delete(Path.Combine(folder, name));
            DeleteEmpty(folder);

            // With a second installation, the shared things belong to the one that was started last.
            string registered = Registered();
            if (registered == null || string.Equals(Path.GetFullPath(registered).TrimEnd('\\'), folder.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase))
            {
                if (withData)
                {
                    report(Setup.T("Deleting your settings", "Deine Einstellungen werden gelöscht"), 80);
                    foreach (string name in Data) Delete(Path.Combine(Setup.DataDir, name));
                }
                Delete(Path.Combine(Setup.DataDir, "install-folder.txt"));
                DeleteEmpty(Setup.DataDir);
                Delete(Path.Combine(Setup.StartMenu, "Arkuzo.lnk"));
                Registry.CurrentUser.DeleteSubKeyTree(Key, false);
            }
            report(deleting, 100);
            return Directory.Exists(folder) ? folder : null;
        }

        // Asks first: only a proper end saves the settings and gives pinned windows back.
        private static void Quit(string exe)
        {
            List<Process> running = UpdateInstaller.Running(exe);
            if (running.Count == 0) return;
            EnumWindows(delegate(IntPtr window, IntPtr parameter)
            {
                int pid;
                GetWindowThreadProcessId(window, out pid);
                if (running.Exists(delegate(Process p) { return p.Id == pid; })) PostMessage(window, WM_QUIT_ARKUZO, IntPtr.Zero, IntPtr.Zero);
                return true;
            }, IntPtr.Zero);
            Stopwatch waited = Stopwatch.StartNew();
            while (waited.ElapsedMilliseconds < PatienceMs && UpdateInstaller.Running(exe).Count > 0) Thread.Sleep(200);
            UpdateInstaller.StopAll(exe);
            if (UpdateInstaller.Running(exe).Count > 0) throw new IOException(Setup.T("Arkuzo is still running. Close it from its icon in the taskbar and try again.", "Arkuzo läuft noch. Beende es über sein Symbol in der Taskleiste und versuche es nochmal."));
            Elevation.WaitForWebView();
        }

        // A file can be held for a moment longer, by a program that is just closing or by a virus scanner.
        private static void Delete(string path)
        {
            for (int attempt = 0; ; attempt++)
            {
                try
                {
                    if (Directory.Exists(path)) Directory.Delete(path, true);
                    else if (File.Exists(path))
                    {
                        File.SetAttributes(path, FileAttributes.Normal);
                        File.Delete(path);
                    }
                    return;
                }
                catch (Exception ex)
                {
                    if (!(ex is IOException) && !(ex is UnauthorizedAccessException)) throw;
                    if (attempt == 9) throw new IOException(Setup.T("This could not be deleted, maybe another program uses it: ", "Das ließ sich nicht löschen, vielleicht nutzt es ein anderes Programm: ") + path, ex);
                    Thread.Sleep(500);
                }
            }
        }

        private static void DeleteEmpty(string dir)
        {
            if (!Directory.Exists(dir) || (File.GetAttributes(dir) & FileAttributes.ReparsePoint) != 0) return;
            foreach (string sub in Directory.GetDirectories(dir)) DeleteEmpty(sub);
            if (Directory.GetFileSystemEntries(dir).Length > 0) return;
            try { Directory.Delete(dir); }
            catch (IOException) { }                     // open in Explorer
            catch (UnauthorizedAccessException) { }
        }

        /// <summary>At the end of the helper: deletes its own folder as soon as it has closed.</summary>
        public static void DeleteHelper()
        {
            string dir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
            if (!Path.GetFileName(dir).StartsWith(HelperFolder)) return;
            ProcessStartInfo psi = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "cmd.exe"),
                "/d /c for /l %i in (1,1,10) do @if exist \"%ARKUZO_REMOVE%\" (ping -n 2 127.0.0.1 >nul & rd /s /q \"%ARKUZO_REMOVE%\")");
            psi.EnvironmentVariables["ARKUZO_REMOVE"] = dir;
            psi.WorkingDirectory = Environment.SystemDirectory;
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            try { Process.Start(psi).Dispose(); }
            catch (Exception) { }                       // 1 MB in the temp folder stays
        }
    }
}
