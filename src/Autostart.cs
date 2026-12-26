using System;
using System.Diagnostics;
using System.IO;
using System.Security;
using System.Security.Principal;
using System.Text;
using Microsoft.Win32;

namespace Arkuzo
{
    // Start with Windows. In administrator mode this is a scheduled task: a normal entry would ask for permission at every sign-in.
    internal static class Autostart
    {
        private const string Name = "Arkuzo";
        private const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";

        public static bool IsEnabled()
        {
            return Command().Length > 0 || HasTask();
        }

        /// <summary>What Windows runs when the user signs in, or an empty text.</summary>
        public static string Command()
        {
            try
            {
                using (RegistryKey key = Registry.CurrentUser.OpenSubKey(RunKey, false))
                {
                    if (key != null) return Convert.ToString(key.GetValue(Name)) ?? "";
                }
            }
            catch (Exception ex) { Log.Write("Autostart", ex); }
            return "";
        }

        /// <summary>False when Windows refused: only an administrator may change the task.</summary>
        public static bool Set(bool enable, bool asAdmin, string exe)
        {
            bool ok = true;
            bool task = enable && asAdmin && Elevation.IsAdmin;
            if (task) ok = CreateTask(exe);
            else if (HasTask()) ok = Schtasks("/Delete /F /TN " + Name) == 0;
            try
            {
                using (RegistryKey key = Registry.CurrentUser.CreateSubKey(RunKey))
                {
                    if (enable && !(task && ok)) key.SetValue(Name, "\"" + exe + "\" --minimized");
                    else key.DeleteValue(Name, false);
                }
            }
            catch (Exception ex)
            {
                Log.Write("Autostart", ex);
                ok = false;
            }
            return ok;
        }

        /// <summary>For good, asking for administrator rights when the task needs them. An entry of another copy stays. False when it is still there.</summary>
        public static bool Remove(string exe)
        {
            string command = Command();
            if (command.Length > 0 && command.IndexOf(exe, StringComparison.OrdinalIgnoreCase) < 0) return true;
            if (Set(false, false, exe)) return true;
            ProcessStartInfo psi = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "schtasks.exe"), "/Delete /F /TN " + Name);
            psi.Verb = "runas";
            psi.WindowStyle = ProcessWindowStyle.Hidden;
            try { using (Process p = Process.Start(psi)) p.WaitForExit(); }
            catch (System.ComponentModel.Win32Exception) { }       // declined
            return !IsEnabled();
        }

        // The task files are readable for administrators only, so Windows itself has to answer.
        private static bool HasTask()
        {
            return Schtasks("/Query /TN " + Name) == 0;
        }

        private static bool CreateTask(string exe)
        {
            string file = Path.Combine(Path.GetTempPath(), "arkuzo-" + Guid.NewGuid().ToString("N") + ".xml");
            try
            {
                File.WriteAllText(file, TaskXml(exe, WindowsIdentity.GetCurrent().User.Value), Encoding.Unicode);
                return Schtasks("/Create /F /TN " + Name + " /XML \"" + file + "\"") == 0;
            }
            catch (Exception ex)
            {
                Log.Write("Autostart", ex);
                return false;
            }
            finally
            {
                try { File.Delete(file); } catch (IOException) { }
            }
        }

        // The defaults would not start it on battery and would end it after three days.
        internal static string TaskXml(string exe, string user)
        {
            return "<?xml version=\"1.0\" encoding=\"UTF-16\"?>" +
                "<Task version=\"1.2\" xmlns=\"http://schemas.microsoft.com/windows/2004/02/mit/task\">" +
                "<Triggers><LogonTrigger><Enabled>true</Enabled><UserId>" + user + "</UserId></LogonTrigger></Triggers>" +
                "<Principals><Principal id=\"Author\"><UserId>" + user + "</UserId><LogonType>InteractiveToken</LogonType><RunLevel>HighestAvailable</RunLevel></Principal></Principals>" +
                "<Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>" +
                "<StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><ExecutionTimeLimit>PT0S</ExecutionTimeLimit><Priority>5</Priority></Settings>" +
                "<Actions Context=\"Author\"><Exec><Command>" + SecurityElement.Escape(exe) + "</Command><Arguments>--minimized</Arguments>" +
                "<WorkingDirectory>" + SecurityElement.Escape(Path.GetDirectoryName(exe)) + "</WorkingDirectory></Exec></Actions></Task>";
        }

        private static int Schtasks(string arguments)
        {
            ProcessStartInfo psi = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "schtasks.exe"), arguments);
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            try
            {
                using (Process p = Process.Start(psi))
                {
                    if (!p.WaitForExit(10000)) return -1;
                    return p.ExitCode;
                }
            }
            catch (Exception ex)
            {
                Log.Write("Autostart", ex);
                return -1;
            }
        }
    }
}
