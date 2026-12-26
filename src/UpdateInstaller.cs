using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace Arkuzo
{
    /// <summary>
    /// Puts a checked download in place. A running program cannot replace itself, so a copy of Arkuzo.exe in the temp folder does it:
    /// it waits for Arkuzo to close, backs up, copies, starts the new version and goes back if anything fails.
    /// Do not rename this class: an updater takes its presence in Arkuzo.exe as the sign that this version confirms its start.
    /// </summary>
    internal static class UpdateInstaller
    {
        public const string HelperArg = "--apply-update";

        // In the app folder, because it must be found again after a restart as administrator. *.tmp is ignored by git.
        private const string StateFile = "update-state.tmp";

        // Long enough for an unanswered Windows prompt for administrator rights, which gives up after two minutes.
        internal static int StartTimeoutMs = 180000;

        // Copied last: until then an interrupted update still counts as the old version and is offered again.
        private static readonly string[] Last = { "version.json", "VERSION", "Arkuzo.exe" };

        /// <summary>Called when the files are in place and an Arkuzo is about to start.</summary>
        internal static Action Restarting;

        private static readonly JavaScriptSerializer Json = new JavaScriptSerializer();

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool MoveFileEx(string from, string to, uint flags);

        [DllImport("kernel32.dll")]
        private static extern IntPtr OpenProcess(uint access, bool inherit, int pid);

        [DllImport("kernel32.dll")]
        private static extern bool CloseHandle(IntPtr handle);

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
        private static extern bool QueryFullProcessImageName(IntPtr process, uint flags, StringBuilder path, ref int length);

        private const uint MOVEFILE_REPLACE_EXISTING = 1;
        private const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;

        // ---------- In the running app, before it closes ----------

        public static void RequireWritable(string appDir)
        {
            string probe = Path.Combine(appDir, Guid.NewGuid().ToString("N") + ".tmp");
            try
            {
                File.WriteAllText(probe, "");
                File.Delete(probe);
            }
            catch (UnauthorizedAccessException)
            {
                throw new UnauthorizedAccessException("Arkuzo may not change its own folder. Turn on \"Grant administrator rights\" in Settings and try again.");
            }
        }

        /// <summary>Reads the version out of an Arkuzo.exe without running it, and whether that version confirms its start.</summary>
        public static string ReadExeVersion(string exePath, out bool confirmsStart)
        {
            // Its own AppDomain: .NET refuses to inspect a second Arkuzo.exe in the same one.
            string self = Assembly.GetExecutingAssembly().Location;
            AppDomainSetup setup = new AppDomainSetup();
            setup.ApplicationBase = Path.GetDirectoryName(self);
            AppDomain domain = AppDomain.CreateDomain("ReadExeVersion", null, setup);
            try
            {
                ExeReader reader = (ExeReader)domain.CreateInstanceFromAndUnwrap(self, typeof(ExeReader).FullName);
                string[] result = reader.Read(exePath);
                confirmsStart = result[1] != null;
                return result[0];
            }
            catch (Exception ex)
            {
                throw new InvalidDataException("The downloaded Arkuzo.exe is damaged.", ex);
            }
            finally
            {
                AppDomain.Unload(domain);
            }
        }

        private sealed class ExeReader : MarshalByRefObject
        {
            public string[] Read(string exePath)
            {
                Assembly asm = Assembly.ReflectionOnlyLoad(File.ReadAllBytes(exePath));
                FieldInfo version = asm.GetType("Arkuzo.AutoUpdater", true).GetField("CurrentVersion");
                Type installer = asm.GetType("Arkuzo.UpdateInstaller");
                return new string[] { (string)version.GetRawConstantValue(), installer != null ? installer.Name : null };
            }
        }

        /// <summary>Starts the helper. jobDir holds the new files in "new"; the caller has to close Arkuzo now.</summary>
        public static void Launch(string jobDir, string appDir, string version, bool confirmsStart, string installedChannel)
        {
            Dictionary<string, object> plan = new Dictionary<string, object>();
            plan["appDir"] = Path.GetFullPath(appDir);
            plan["pid"] = Process.GetCurrentProcess().Id;
            plan["path"] = PathOf(Process.GetCurrentProcess().Id);
            plan["version"] = version;
            plan["confirmsStart"] = confirmsStart;
            plan["installedChannel"] = installedChannel;
            plan["startTimeoutMs"] = StartTimeoutMs;
            File.WriteAllText(Path.Combine(jobDir, "plan.json"), Json.Serialize(plan), Encoding.UTF8);

            // A copy of this version, not the new one: an older main may not know the helper mode.
            string helper = Path.Combine(jobDir, "ArkuzoUpdate.exe");
            File.Copy(Application.ExecutablePath, helper, true);
            Run(helper, HelperArg);
        }

        // ---------- In the helper ----------

        public static void Apply()
        {
            string jobDir = AppDomain.CurrentDomain.BaseDirectory;
            string planFile = Path.Combine(jobDir, "plan.json");
            if (!File.Exists(planFile)) return;

            Dictionary<string, object> plan = Json.Deserialize<Dictionary<string, object>>(File.ReadAllText(planFile, Encoding.UTF8));
            string appDir = (string)plan["appDir"];
            string version = (string)plan["version"];
            string exe = Path.Combine(appDir, "Arkuzo.exe");
            string newDir = Path.Combine(jobDir, "new");
            string backupDir = Path.Combine(jobDir, "backup");
            WaitForExit((int)plan["pid"], (string)plan["path"]);

            List<string> touched = new List<string>();
            string problem = null;
            string started = exe;
            try
            {
                Install(newDir, appDir, backupDir, touched);
                WriteState(appDir, "pending", version, null, null);
                started = Run(exe, "");
                if (Restarting != null) Restarting();
                if (!StartsWell(started, appDir, version, (bool)plan["confirmsStart"], (int)plan["startTimeoutMs"])) problem = "it did not start properly";
            }
            catch (Exception ex)
            {
                problem = ex.Message;
            }

            if (problem == null)
            {
                TryDelete(Path.Combine(appDir, StateFile));
            }
            else
            {
                StopAll(started);
                bool restored = Restore(appDir, backupDir, touched);
                string message = "Arkuzo could not install version " + version + " because " + problem.TrimEnd('.') + ".\n\n" + (restored
                    ? "Your previous version is back. To try again, choose \"Check for updates\" in Settings."
                    : "Some files of the previous version could not be put back. They are in\n" + backupDir);
                try { WriteState(appDir, "failed", version, (string)plan["installedChannel"], message); } catch { }
                Elevation.WaitForWebView();
                try { Run(exe, ""); } catch { }
                if (!restored) return;
            }
            // The helper itself stays until the next update, because it cannot delete the program it is running.
            TryDelete(newDir);
            TryDelete(backupDir);
            TryDelete(planFile);
        }

        private static void Install(string newDir, string appDir, string backupDir, List<string> touched)
        {
            List<string> files = new List<string>();
            foreach (string file in Directory.GetFiles(newDir, "*", SearchOption.AllDirectories))
            {
                string rel = file.Substring(newDir.Length + 1);
                string target = Path.Combine(appDir, rel);
                if (Differs(file, target)) files.Add(rel);
            }
            foreach (string name in Last)
            {
                if (files.RemoveAll(delegate(string f) { return f.Equals(name, StringComparison.OrdinalIgnoreCase); }) > 0) files.Add(name);
            }

            // Vanta Clouds is no longer part of Arkuzo.
            List<string> obsolete = new List<string>();
            string vanta = Path.Combine(appDir, "wallpapers\\VantaClouds");
            if (Directory.Exists(vanta))
            {
                foreach (string file in Directory.GetFiles(vanta, "*", SearchOption.AllDirectories)) obsolete.Add(file.Substring(appDir.TrimEnd('\\').Length + 1));
            }

            List<string> all = new List<string>(files);
            all.AddRange(obsolete);
            foreach (string rel in all)
            {
                string current = Path.Combine(appDir, rel);
                if (File.Exists(current)) Put(current, Path.Combine(backupDir, rel), rel);
            }

            foreach (string rel in files)
            {
                touched.Add(rel);
                Put(Path.Combine(newDir, rel), Path.Combine(appDir, rel), rel);
            }
            if (Directory.Exists(vanta))
            {
                touched.AddRange(obsolete);
                TryDelete(vanta);
            }
        }

        private static bool Restore(string appDir, string backupDir, List<string> touched)
        {
            bool ok = true;
            foreach (string rel in touched)
            {
                string target = Path.Combine(appDir, rel);
                string saved = Path.Combine(backupDir, rel);
                try
                {
                    if (!File.Exists(saved)) TryDelete(target);     // did not exist before the update
                    else if (Differs(saved, target)) Put(saved, target, rel);
                }
                catch (IOException)
                {
                    ok = false;
                }
            }
            return ok;
        }

        private static bool Differs(string source, string target)
        {
            try
            {
                return !File.Exists(target) || RepoFiles.BlobSha(target) != RepoFiles.BlobSha(source);
            }
            catch (IOException) { return true; }    // held by another program: Put waits for it
            catch (UnauthorizedAccessException) { return true; }
        }

        // Writes beside the target and then swaps, so a power cut never leaves half a file. Waits a little for programs that hold it.
        private static void Put(string source, string target, string name)
        {
            string temp = target + ".arkuzo-update.tmp";
            for (int attempt = 0; ; attempt++)
            {
                try
                {
                    Directory.CreateDirectory(Path.GetDirectoryName(target));
                    File.Copy(source, temp, true);
                    File.SetAttributes(temp, FileAttributes.Normal);
                    if (File.Exists(target)) File.SetAttributes(target, FileAttributes.Normal);
                    if (!MoveFileEx(temp, target, MOVEFILE_REPLACE_EXISTING)) throw new Win32Exception();
                    if (Differs(source, target)) throw new IOException();
                    return;
                }
                catch (Exception)
                {
                    TryDelete(temp);
                    if (attempt == 9) throw new IOException("the file " + name + " could not be written. It may be in use by another program");
                    Thread.Sleep(500);
                }
            }
        }

        private static bool StartsWell(string exe, string appDir, string version, bool confirmsStart, int timeoutMs)
        {
            Stopwatch total = Stopwatch.StartNew();
            Stopwatch gone = new Stopwatch();
            while (total.ElapsedMilliseconds < timeoutMs)
            {
                Thread.Sleep(500);
                if (confirmsStart)
                {
                    Dictionary<string, object> state = ReadState(appDir);
                    if (state != null && (string)state["state"] == "started" && (string)state["version"] == version) return true;
                }

                // Looks for any Arkuzo from this folder, not for the process just started: it may have restarted itself as administrator.
                if (Running(exe).Count == 0) gone.Start(); else gone.Reset();
                if (gone.ElapsedMilliseconds > 8000) return false;

                // Versions from before this check cannot confirm. Still running after a while has to do.
                if (!confirmsStart && total.ElapsedMilliseconds > 10000 && !gone.IsRunning) return true;
            }
            return false;
        }

        internal static List<Process> Running(string exe)
        {
            List<Process> list = new List<Process>();
            foreach (Process p in Process.GetProcessesByName("Arkuzo"))
            {
                if (string.Equals(PathOf(p.Id), exe, StringComparison.OrdinalIgnoreCase)) list.Add(p);
            }
            return list;
        }

        // Process.MainModule cannot do this for a program that runs as administrator.
        private static string PathOf(int pid)
        {
            IntPtr process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
            if (process == IntPtr.Zero) return null;
            StringBuilder path = new StringBuilder(1024);
            int length = path.Capacity;
            bool ok = QueryFullProcessImageName(process, 0, path, ref length);
            CloseHandle(process);
            return ok ? path.ToString() : null;
        }

        internal static void StopAll(string exe)
        {
            foreach (Process p in Running(exe))
            {
                try
                {
                    p.Kill();
                    p.WaitForExit(5000);
                }
                catch (Win32Exception) { }          // more rights than the helper
                catch (InvalidOperationException) { } // gone already
            }
        }

        private static void WaitForExit(int pid, string path)
        {
            try
            {
                using (Process p = Process.GetProcessById(pid))
                {
                    if (PathOf(pid) != path) return;    // closed already, and Windows gave its number to another program
                    if (p.WaitForExit(60000)) return;
                    p.Kill();
                    p.WaitForExit(5000);
                }
            }
            catch (ArgumentException) { } // already gone
            catch (InvalidOperationException) { }
        }

        // Returns the path Windows knows the program by: it differs when the folder is a junction or a replaced drive letter.
        private static string Run(string exe, string args)
        {
            ProcessStartInfo psi = new ProcessStartInfo(exe, args);
            psi.WorkingDirectory = Path.GetDirectoryName(exe);
            psi.UseShellExecute = false;
            using (Process p = Process.Start(psi)) return PathOf(p.Id) ?? exe;
        }

        private static void TryDelete(string path)
        {
            try
            {
                if (Directory.Exists(path)) Directory.Delete(path, true);
                else File.Delete(path);
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
        }

        // ---------- In the version that was started ----------

        /// <summary>Tells a waiting helper that this version is up.</summary>
        public static void ConfirmStart(string appDir)
        {
            Dictionary<string, object> state = ReadState(appDir);
            if (state == null || (string)state["state"] != "pending") return;
            try { WriteState(appDir, "started", AutoUpdater.CurrentVersion, null, null); } catch { }
        }

        /// <summary>The version that was rolled back last, or null.</summary>
        public static string FailedVersion(string appDir)
        {
            Dictionary<string, object> state = ReadState(appDir);
            return state != null && (string)state["state"] == "failed" ? (string)state["version"] : null;
        }

        /// <summary>What to tell the user after a rollback, once, and the channel the restored files belong to.</summary>
        public static string TakeFailure(string appDir, out string installedChannel)
        {
            installedChannel = null;
            Dictionary<string, object> state = ReadState(appDir);
            if (state == null || (string)state["state"] != "failed" || state["message"] == null) return null;
            installedChannel = (string)state["installedChannel"];
            try { WriteState(appDir, "failed", (string)state["version"], null, null); } catch { }
            return (string)state["message"];
        }

        private static Dictionary<string, object> ReadState(string appDir)
        {
            try
            {
                string file = Path.Combine(appDir, StateFile);
                if (!File.Exists(file)) return null;
                Dictionary<string, object> state = Json.Deserialize<Dictionary<string, object>>(File.ReadAllText(file, Encoding.UTF8));
                return state != null && state.ContainsKey("state") && state.ContainsKey("version") ? state : null;
            }
            catch (Exception)
            {
                return null; // being written right now, or not ours
            }
        }

        private static void WriteState(string appDir, string state, string version, string installedChannel, string message)
        {
            Dictionary<string, object> data = new Dictionary<string, object>();
            data["state"] = state;
            data["version"] = version;
            data["installedChannel"] = installedChannel;
            data["message"] = message;
            File.WriteAllText(Path.Combine(appDir, StateFile), Json.Serialize(data), Encoding.UTF8);
        }
    }
}
