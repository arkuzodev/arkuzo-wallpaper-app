using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Management;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Win32;

namespace Arkuzo
{
    /// <summary>A text file for bug reports. It is only saved, never sent, and names neither the user nor their files.</summary>
    internal static class ProblemReport
    {
        private const int MaxLog = 64 * 1024;

        public static string Clean(string text, string user, string machine)
        {
            text = Regex.Replace(text, @"([a-z]:(?:\\\\|[\\/])+Users(?:\\\\|[\\/])+)[^\\/\r\n""'<>|]+", "$1(user)", RegexOptions.IgnoreCase);
            text = Regex.Replace(text, @"[\w.+-]+@[\w-]+\.[\w.]+", "(email)");
            // Paths of the user's own themes at the start of a log line.
            text = Regex.Replace(text, @"\[(Theme |octos\.json in )[^\]\r\n]*\\[^\]\r\n]*\]", "[$1(own theme)]");
            foreach (string name in new string[] { user, machine })
            {
                if (string.IsNullOrEmpty(name) || string.Equals(name, "Arkuzo", StringComparison.OrdinalIgnoreCase)) continue;
                text = Regex.Replace(text, @"(?<!\w)" + Regex.Escape(name) + @"(?!\w)", name == user ? "(user)" : "(pc)", RegexOptions.IgnoreCase);
            }
            // Places looked up for the weather and songs looked up for lyrics are part of an address.
            text = Regex.Replace(text, @"(https?://[^\s?""']+)\?[^\s""']*", "$1?(removed)");
            return Regex.Replace(text, @"(""?\b(?:latitude|longitude|lat|lon)\b""?\s*[:=]\s*)-?\d+(?:[.,]\d+)?", "$1(removed)", RegexOptions.IgnoreCase);
        }

        /// <summary>The PC, as far as it matters for drawing wallpapers. Takes a moment, so not on the window's thread.</summary>
        public static string DescribePc()
        {
            StringBuilder s = new StringBuilder();
            const string nt = @"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\Windows NT\CurrentVersion";
            s.AppendLine("Windows: " + Registry.GetValue(nt, "DisplayVersion", "?") + ", build " + Registry.GetValue(nt, "CurrentBuildNumber", "?") + "." + Registry.GetValue(nt, "UBR", "?"));
            s.AppendLine(".NET: " + Registry.GetValue(@"HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full", "Release", "?"));
            string web;
            try { web = CoreWebView2Environment.GetAvailableBrowserVersionString(); }
            catch (Exception ex) { web = ex.Message; }
            s.AppendLine("WebView2: " + web);
            Query(s, "Processor", "SELECT Name, NumberOfLogicalProcessors FROM Win32_Processor");
            Query(s, "Graphics", "SELECT Name, DriverVersion FROM Win32_VideoController");
            Query(s, "Memory", "SELECT TotalPhysicalMemory FROM Win32_ComputerSystem");
            return s.ToString();
        }

        private static void Query(StringBuilder s, string label, string query)
        {
            try
            {
                using (ManagementObjectSearcher search = new ManagementObjectSearcher(query))
                using (ManagementObjectCollection found = search.Get())
                {
                    foreach (ManagementBaseObject o in found)
                    {
                        List<string> parts = new List<string>();
                        foreach (PropertyData p in o.Properties) parts.Add(Convert.ToString(p.Value).Trim());
                        s.AppendLine(label + ": " + string.Join(", ", parts));
                        o.Dispose();
                    }
                }
            }
            catch (Exception ex) { s.AppendLine(label + ": " + ex.Message); }
        }

        public static string ReadLog()
        {
            StringBuilder s = new StringBuilder();
            foreach (string name in new string[] { "arkuzo.old.log", "arkuzo.log" })
            {
                try { s.Append(File.ReadAllText(Path.Combine(Log.Folder, name))); }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
            }
            if (s.Length > MaxLog) s.Remove(0, s.Length - MaxLog);
            return s.Length == 0 ? "(empty)" : s.ToString();
        }
    }

    internal sealed partial class ManagerForm
    {
        private string DescribeSetup()
        {
            StringBuilder s = new StringBuilder();
            s.AppendLine("Version: " + AutoUpdater.CurrentVersion + ", " + _store.InstalledChannel + (Elevation.IsAdmin ? ", administrator" : ""));
            s.AppendLine("Quality: " + _store.Quality + ", on battery: " + _store.BatteryMode + ", pause when covered: " + _store.AutoPause);
            foreach (Dictionary<string, object> m in _host.GetMonitorStatusList())
            {
                WallpaperItem theme = _store.Find((string)m["theme"]);
                // The name of an imported theme is often the name of the user's own video.
                string shown = theme == null ? "none" : theme.IsBuiltIn || theme.IsWorkshop ? theme.Id : "(own theme)";
                s.AppendLine(m["label"] + ": " + m["width"] + "x" + m["height"] + " at " + m["x"] + "," + m["y"] + ((bool)m["isPrimary"] ? ", primary" : "")
                    + ((bool)m["enabled"] ? "" : ", off") + ((bool)m["paused"] ? ", paused" : "") + ", theme " + shown);
            }
            List<string> on = new List<string>();
            int added = 0;
            foreach (string w in _store.WidgetKeys())
            {
                if (!_store.IsWidgetOn(w)) continue;
                if (_store.FindOwnWidget(w) == null) on.Add(w);
                else added++;           // the names are the user's own business
            }
            if (added > 0) on.Add(added + " added by the user");
            object style;
            s.AppendLine("Widgets: " + (on.Count == 0 ? "none" : string.Join(", ", on)) + ", style " + (_store.Overlay.TryGetValue("widgetStyle", out style) ? style : "?") + ", pinned apps: " + _store.PinnedWindows.Count);
            s.AppendLine("Themes: " + _store.Wallpapers.Count + ", added by hand: " + _store.CustomFolders.Count);
            return s.ToString();
        }

        private async void SaveProblemReport()
        {
            string file;
            using (SaveFileDialog dialog = new SaveFileDialog())
            {
                dialog.Title = Lang.T("Save problem report");
                dialog.Filter = Lang.T("Text files") + "|*.txt";
                dialog.InitialDirectory = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
                dialog.FileName = "Arkuzo-report-" + DateTime.Now.ToString("yyyy-MM-dd-HHmm") + ".txt";
                if (dialog.ShowDialog(this) != DialogResult.OK) return;
                file = dialog.FileName;
            }
            try
            {
                string setup = DescribeSetup();
                string[] folders = _store.CustomFolders.ToArray();
                await Task.Run(delegate
                {
                    string text = "Arkuzo problem report\r\nUser name, PC name, places and file names of your own themes are left out.\r\n\r\n== Arkuzo\r\n" + setup
                        + "\r\n== PC\r\n" + ProblemReport.DescribePc() + "\r\n== Log\r\n" + ProblemReport.ReadLog();
                    foreach (string own in folders) text = Regex.Replace(text, Regex.Escape(own), "(own theme)", RegexOptions.IgnoreCase);
                    File.WriteAllText(file, ProblemReport.Clean(text, Environment.UserName, Environment.MachineName), Encoding.UTF8);
                });
                Process.Start("explorer.exe", "/select,\"" + file + "\"");
            }
            catch (Exception ex)
            {
                Log.Write("Saving the problem report", ex);
                if (!IsDisposed) Problem(ex.Message);
            }
        }
    }
}
