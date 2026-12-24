using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace Arkuzo
{
    internal sealed partial class WindowWidgetManager
    {
        private bool IsEligibleCandidate(IntPtr hwnd, bool allowMinimized)
        {
            if (!IsWindowVisible(hwnd)) return false;
            if (!allowMinimized && IsIconic(hwnd)) return false;

            uint pid;
            GetWindowThreadProcessId(hwnd, out pid);
            if ((int)pid == _ownPid) return false;

            int cloaked = 0;
            if (DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, out cloaked, sizeof(int)) == 0 && cloaked != 0)
            {
                return false;
            }

            long ex = GetWindowLongPtr64(hwnd, GWL_EXSTYLE).ToInt64();
            if ((ex & WS_EX_TOOLWINDOW) != 0) return false;

            string cls = GetWindowClass(hwnd);
            if (cls == "Progman" || cls == "WorkerW" || cls == "Shell_TrayWnd" || cls == "Shell_SecondaryTrayWnd" ||
                cls == "NotifyIconOverflowWindow" || cls == "Windows.UI.Core.CoreWindow" || cls == "ApplicationFrameWindow" ||
                cls == "DesktopWindowXamlSource" || cls == "ForegroundStaging" || cls == "DummyDWMListenerWindow")
            {
                return false;
            }

            return true;
        }

        private IntPtr FindMatchingWindow(PinnedWindowConfig cfg)
        {
            IntPtr exactFound = IntPtr.Zero;
            IntPtr fallbackFound = IntPtr.Zero;
            EnumWindows(delegate(IntPtr hwnd, IntPtr lParam)
            {
                if (IsPinnedWindow(hwnd)) return true;
                if (!IsWindowVisible(hwnd)) return true;

                int cloaked = 0;
                if (DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, out cloaked, sizeof(int)) == 0 && cloaked != 0)
                {
                    return true;
                }

                uint pid;
                GetWindowThreadProcessId(hwnd, out pid);
                if ((int)pid == _ownPid) return true;

                string exe;
                string proc;
                if (!TryGetProcessInfo(pid, out exe, out proc)) return true;

                bool exeMatch = !string.IsNullOrEmpty(cfg.ExePath) && string.Equals(exe, cfg.ExePath, StringComparison.OrdinalIgnoreCase);
                bool procMatch = !string.IsNullOrEmpty(cfg.ProcessName) && string.Equals(proc, cfg.ProcessName, StringComparison.OrdinalIgnoreCase);
                if (!exeMatch && !procMatch) return true;

                if (!string.IsNullOrEmpty(cfg.ClassName))
                {
                    string cls = GetWindowClass(hwnd);
                    if (!string.Equals(cls, cfg.ClassName, StringComparison.OrdinalIgnoreCase)) return true;
                }

                if (!IsIconic(hwnd))
                {
                    RECT wr;
                    if (GetWindowRect(hwnd, out wr) && ((wr.Right - wr.Left) < 80 || (wr.Bottom - wr.Top) < 60))
                    {
                        return true;
                    }
                }

                string title = GetWindowTitleText(hwnd);
                if (string.IsNullOrWhiteSpace(title)) return true;

                if (!string.IsNullOrEmpty(cfg.Title) && string.Equals(title, cfg.Title, StringComparison.OrdinalIgnoreCase))
                {
                    exactFound = hwnd;
                    return false;
                }
                if (fallbackFound == IntPtr.Zero) fallbackFound = hwnd;
                return true;
            }, IntPtr.Zero);
            return exactFound != IntPtr.Zero ? exactFound : fallbackFound;
        }

        private ActivePinnedWindow FindActiveByHwnd(IntPtr hwnd)
        {
            foreach (ActivePinnedWindow apw in _active.Values)
            {
                if (apw.Hwnd == hwnd) return apw;
            }
            return null;
        }

        private PinnedWindowConfig FindConfig(string id)
        {
            for (int i = 0; i < _store.PinnedWindows.Count; i++)
            {
                if (string.Equals(_store.PinnedWindows[i].Id, id, StringComparison.OrdinalIgnoreCase))
                {
                    return _store.PinnedWindows[i];
                }
            }
            return null;
        }

        internal static void ApplyScreenRectToConfig(List<MonitorArea> areas, PinnedWindowConfig cfg, Rectangle rect)
        {
            if (cfg == null || rect.X <= -16000 || rect.Y <= -16000 || rect.Width < 120 || rect.Height < 80) return;
            MonitorArea area = MonitorLayout.Of(areas, rect, false);
            Rectangle scr = area.Bounds;
            cfg.Monitor = area.Device;
            int sw = Math.Max(1, scr.Width);
            int sh = Math.Max(1, scr.Height);
            double w = Math.Max(0.10, Math.Min(0.95, (double)rect.Width / sw));
            double h = Math.Max(0.10, Math.Min(0.95, (double)rect.Height / sh));
            double x = Math.Max(0.0, Math.Min(Math.Min(0.88, Math.Max(0.0, 1.0 - w)), (double)(rect.X - scr.X) / sw));
            double y = Math.Max(0.0, Math.Min(Math.Min(0.88, Math.Max(0.0, 1.0 - h)), (double)(rect.Y - scr.Y) / sh));
            cfg.X = x;
            cfg.Y = y;
            cfg.W = w;
            cfg.H = h;
        }

        private static string TryGetProcessAumid(uint pid)
        {
            IntPtr hProc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
            if (hProc == IntPtr.Zero) return "";
            try
            {
                uint len = 260;
                StringBuilder sb = new StringBuilder((int)len);
                int hr = GetApplicationUserModelId(hProc, ref len, sb);
                if (hr == 0) return sb.ToString();
            }
            catch { }
            finally
            {
                CloseHandle(hProc);
            }
            return "";
        }

        private static string ResolveLaunchAumid(PinnedWindowConfig cfg)
        {
            if (cfg == null) return "";
            if (!string.IsNullOrEmpty(cfg.Aumid)) return cfg.Aumid;
            if (string.IsNullOrEmpty(cfg.ExePath)) return "";

            int idx = cfg.ExePath.IndexOf("\\WindowsApps\\", StringComparison.OrdinalIgnoreCase);
            if (idx < 0) return "";
            try
            {
                string after = cfg.ExePath.Substring(idx + "\\WindowsApps\\".Length);
                int slash = after.IndexOf('\\');
                if (slash <= 0) return "";
                string pkgFolder = after.Substring(0, slash);
                int firstUnderscore = pkgFolder.IndexOf('_');
                int lastUnderscore = pkgFolder.LastIndexOf('_');
                if (firstUnderscore <= 0 || lastUnderscore <= firstUnderscore) return "";
                string pkgName = pkgFolder.Substring(0, firstUnderscore);
                string publisherId = pkgFolder.Substring(lastUnderscore + 1);
                string pfn = pkgName + "_" + publisherId;

                string appId = "App";
                string manifestPath = Path.Combine(cfg.ExePath.Substring(0, idx + "\\WindowsApps\\".Length + slash), "AppxManifest.xml");
                if (File.Exists(manifestPath))
                {
                    string xml = File.ReadAllText(manifestPath, Encoding.UTF8);
                    System.Text.RegularExpressions.Match m = System.Text.RegularExpressions.Regex.Match(xml, "<Application\\b[^>]*\\bId\\s*=\\s*\"([^\"]+)\"");
                    if (m.Success && !string.IsNullOrEmpty(m.Groups[1].Value))
                    {
                        appId = m.Groups[1].Value;
                    }
                }
                return pfn + "!" + appId;
            }
            catch { }
            return "";
        }

        internal static Rectangle ToScreenRect(List<MonitorArea> areas, PinnedWindowConfig cfg)
        {
            Rectangle scr = MonitorLayout.Find(areas, cfg.Monitor).Bounds;
            int x = scr.X + (int)Math.Round(cfg.X * scr.Width);
            int y = scr.Y + (int)Math.Round(cfg.Y * scr.Height);
            int w = Math.Max(180, (int)Math.Round(cfg.W * scr.Width));
            int h = Math.Max(120, (int)Math.Round(cfg.H * scr.Height));
            return new Rectangle(x, y, w, h);
        }

        private static Rectangle GetNormalWindowRect(IntPtr hwnd, Rectangle fallback)
        {
            try
            {
                WINDOWPLACEMENT wp = new WINDOWPLACEMENT();
                wp.length = Marshal.SizeOf(typeof(WINDOWPLACEMENT));
                if (GetWindowPlacement(hwnd, ref wp))
                {
                    Rectangle nr = Rectangle.FromLTRB(wp.rcNormalPosition.Left, wp.rcNormalPosition.Top, wp.rcNormalPosition.Right, wp.rcNormalPosition.Bottom);
                    if (nr.Width >= 120 && nr.Height >= 80 && nr.X > -16000)
                    {
                        if (IsIconic(hwnd)) return nr;
                    }
                }
                RECT r;
                if (GetWindowRect(hwnd, out r))
                {
                    Rectangle wr = Rectangle.FromLTRB(r.Left, r.Top, r.Right, r.Bottom);
                    if (wr.Width >= 120 && wr.Height >= 80 && wr.X > -16000) return wr;
                }
            }
            catch { }
            return fallback;
        }

        internal static Bitmap ExtractWindowIconBitmap(IntPtr hwnd, string exePath)
        {
            try
            {
                IntPtr hIcon = IntPtr.Zero;
                IntPtr res;
                if (hwnd != IntPtr.Zero)
                {
                    if (SendMessageTimeout(hwnd, WM_GETICON, new IntPtr(ICON_BIG), IntPtr.Zero, SMTO_ABORTIFHUNG, 60, out res) != IntPtr.Zero && res != IntPtr.Zero)
                        hIcon = res;
                    else if (SendMessageTimeout(hwnd, WM_GETICON, new IntPtr(ICON_SMALL2), IntPtr.Zero, SMTO_ABORTIFHUNG, 60, out res) != IntPtr.Zero && res != IntPtr.Zero)
                        hIcon = res;
                    else if (SendMessageTimeout(hwnd, WM_GETICON, new IntPtr(ICON_SMALL), IntPtr.Zero, SMTO_ABORTIFHUNG, 60, out res) != IntPtr.Zero && res != IntPtr.Zero)
                        hIcon = res;
                    if (hIcon == IntPtr.Zero) hIcon = GetClassLongPtr64(hwnd, GCLP_HICON);
                    if (hIcon == IntPtr.Zero) hIcon = GetClassLongPtr64(hwnd, GCLP_HICONSM);
                }

                if (hIcon != IntPtr.Zero)
                {
                    using (Icon ic = Icon.FromHandle(hIcon))
                    {
                        Bitmap bmp = new Bitmap(24, 24);
                        using (Graphics g = Graphics.FromImage(bmp))
                        {
                            g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
                            g.DrawIcon(ic, new Rectangle(0, 0, 24, 24));
                        }
                        return bmp;
                    }
                }

                if (!string.IsNullOrEmpty(exePath) && File.Exists(exePath))
                {
                    using (Icon ic = Icon.ExtractAssociatedIcon(exePath))
                    {
                        if (ic != null)
                        {
                            Bitmap bmp = new Bitmap(24, 24);
                            using (Graphics g = Graphics.FromImage(bmp))
                            {
                                g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
                                g.DrawIcon(ic, new Rectangle(0, 0, 24, 24));
                            }
                            return bmp;
                        }
                    }
                }
            }
            catch { }
            return null;
        }

        private static string GetWindowClass(IntPtr hwnd)
        {
            StringBuilder sb = new StringBuilder(128);
            GetClassName(hwnd, sb, sb.Capacity);
            return sb.ToString();
        }

        private static string GetWindowTitleText(IntPtr hwnd)
        {
            int len = GetWindowTextLength(hwnd);
            if (len <= 0) return "";
            StringBuilder sb = new StringBuilder(len + 1);
            GetWindowText(hwnd, sb, sb.Capacity);
            return sb.ToString();
        }

        private static bool TryGetProcessInfo(uint pid, out string exePath, out string procName)
        {
            exePath = "";
            procName = "";
            IntPtr hProc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
            if (hProc == IntPtr.Zero) return false;
            try
            {
                StringBuilder sb = new StringBuilder(512);
                int cap = sb.Capacity;
                if (!QueryFullProcessImageName(hProc, 0, sb, ref cap)) return false;
                exePath = sb.ToString();
                procName = Path.GetFileNameWithoutExtension(exePath);
                return !string.IsNullOrEmpty(exePath);
            }
            catch
            {
                return false;
            }
            finally
            {
                CloseHandle(hProc);
            }
        }
    }
}
