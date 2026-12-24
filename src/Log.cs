using System;
using System.IO;

namespace Arkuzo
{
    /// <summary>One small text log beside the settings. It holds what went wrong, never what the user did.</summary>
    internal static class Log
    {
        private const long MaxBytes = 256 * 1024;
        private static readonly object Sync = new object();
        private static string _lastLine;

        internal static string Folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Arkuzo");

        public static void Write(string where, Exception ex)
        {
            Write(where, ex == null ? "unknown error" : ex.ToString());
        }

        public static void Write(string where, string what)
        {
            try
            {
                lock (Sync)
                {
                    string line = "[" + where + "] " + what;
                    if (line == _lastLine) return;   // the same failure on every tick needs one entry
                    _lastLine = line;
                    Directory.CreateDirectory(Folder);
                    string path = Path.Combine(Folder, "arkuzo.log");
                    FileInfo file = new FileInfo(path);
                    if (file.Exists && file.Length > MaxBytes)
                    {
                        string old = Path.Combine(Folder, "arkuzo.old.log");
                        File.Delete(old);
                        File.Move(path, old);
                    }
                    File.AppendAllText(path, DateTime.Now.ToString("s") + " " + AutoUpdater.CurrentVersion + " " + line + Environment.NewLine);
                }
            }
            catch { }   // the log must never cause a failure of its own
        }
    }
}
