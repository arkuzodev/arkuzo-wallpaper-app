using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Threading;
using System.Windows.Forms;

namespace Arkuzo
{
    // Optional administrator mode. Windows blocks normal apps from moving the windows of admin apps such as Task Manager.
    internal static class Elevation
    {
        [DllImport("kernel32.dll")]
        private static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, uint dwProcessId);

        [DllImport("kernel32.dll")]
        private static extern bool CloseHandle(IntPtr hObject);

        [DllImport("advapi32.dll")]
        private static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);

        private const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
        private const uint TOKEN_DUPLICATE_AND_QUERY = 0x000A;

        public const string WaitArg = "--wait-for=";

        public static readonly bool IsAdmin = IsCurrentAdmin();

        // Set when administrator mode was switched off: Program starts a normal copy once this one is gone.
        public static bool RestartNormally;

        private static bool IsCurrentAdmin()
        {
            using (WindowsIdentity id = WindowsIdentity.GetCurrent())
            {
                return new WindowsPrincipal(id).IsInRole(WindowsBuiltInRole.Administrator);
            }
        }

        // False when the user declines the Windows prompt. The new copy waits until this process has exited.
        public static bool RestartAsAdmin(bool minimized, bool noUpdate)
        {
            ProcessStartInfo psi = new ProcessStartInfo(Application.ExecutablePath);
            psi.Arguments = WaitArg + Process.GetCurrentProcess().Id + (minimized ? " --minimized" : "") + (noUpdate ? " --no-update" : "");
            psi.WorkingDirectory = AppDomain.CurrentDomain.BaseDirectory;
            psi.UseShellExecute = true;
            psi.Verb = "runas";
            try
            {
                Process.Start(psi);
                return true;
            }
            catch (Win32Exception)
            {
                return false;
            }
        }

        public static void WaitForPrevious(int pid)
        {
            try
            {
                using (Process p = Process.GetProcessById(pid)) p.WaitForExit(15000);
            }
            catch (ArgumentException) { } // already gone
            WaitForWebView();
        }

        // WebView2 cannot share its data folder between a normal and an admin copy. Its lock file vanishes when it has shut down.
        public static void WaitForWebView()
        {
            string lockFile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Arkuzo", "WebView2", "EBWebView", "lockfile");
            for (int i = 0; i < 50 && File.Exists(lockFile); i++) Thread.Sleep(100);
        }

        // Opens a program or link with the user's normal rights, even from administrator mode: Explorer itself is not elevated.
        public static void OpenAsUser(string target)
        {
            ProcessStartInfo psi = IsAdmin
                ? new ProcessStartInfo(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "explorer.exe"), "\"" + target + "\"")
                : new ProcessStartInfo(target);
            psi.UseShellExecute = true;
            Process.Start(psi);
        }

        // A process whose token we may not even read counts as an admin process.
        public static bool IsAdminProcess(uint pid)
        {
            IntPtr process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
            if (process == IntPtr.Zero) return true;
            IntPtr token = IntPtr.Zero;
            try
            {
                if (!OpenProcessToken(process, TOKEN_DUPLICATE_AND_QUERY, out token)) return true;
                using (WindowsIdentity id = new WindowsIdentity(token))
                {
                    return new WindowsPrincipal(id).IsInRole(WindowsBuiltInRole.Administrator);
                }
            }
            finally
            {
                if (token != IntPtr.Zero) CloseHandle(token);
                CloseHandle(process);
            }
        }
    }
}
