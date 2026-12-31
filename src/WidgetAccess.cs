using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

namespace Arkuzo
{
    internal sealed class WidgetApp { public string Id, Name, Target; }      // Target: shell:AppsFolder\id of a Start menu entry, or a file

    internal sealed class WidgetCalendar
    {
        public string Id, Name, Color, Address;       // Address: for this Windows user only (DPAPI), it opens the whole calendar
    }

    internal sealed class WidgetRights
    {
        public List<WidgetApp> Apps = new List<WidgetApp>();
        public List<WidgetCalendar> Calendars = new List<WidgetCalendar>();
        public bool Full;       // files, commands and helpers (WidgetFullAccess.cs)
    }

    // The programs a widget may start and the calendars it may read. Not kept with the other widget settings: those go to the page of
    // the theme, into profiles and backups. A widget only learns names and numbers, never a path or an address.
    // shortcut: not part of a backup, so both have to be picked again on a new PC. Paths and Windows keys rarely fit there anyway.
    internal sealed partial class WallpaperStore
    {
        public const int MaxWidgetApps = 40, MaxCalendars = 8;
        private const string StartMenu = "shell:AppsFolder\\";
        private Dictionary<string, WidgetRights> _rights;
        private readonly Dictionary<string, string> _widgetTokens = new Dictionary<string, string>();
        private readonly Dictionary<string, byte[]> _appIcons = new Dictionary<string, byte[]>();

        private string RightsFile { get { return Path.Combine(_dataDir, "widget-access.json"); } }

        public WidgetRights RightsOf(OwnWidget w)
        {
            if (_rights == null)
            {
                try { if (File.Exists(RightsFile)) _rights = new JavaScriptSerializer().Deserialize<Dictionary<string, WidgetRights>>(File.ReadAllText(RightsFile, Encoding.UTF8)); }
                catch (Exception ex) { Log.Write("Reading what widgets may use", ex); }
                if (_rights == null) _rights = new Dictionary<string, WidgetRights>();
            }
            WidgetRights r;
            if (!_rights.TryGetValue(w.Id, out r) || r == null) _rights[w.Id] = r = new WidgetRights();
            return r;
        }

        public void SaveRights()
        {
            Directory.CreateDirectory(_dataDir);
            WriteWhole(RightsFile, new JavaScriptSerializer().Serialize(_rights), null);
        }

        private void ForgetRights(OwnWidget w)
        {
            RightsOf(w);
            _rights.Remove(w.Id);
            _widgetTokens.Remove(w.Id);
            SaveRights();
        }

        /// <summary>Under this name a widget finds its pictures and dates. Others cannot guess it.</summary>
        private string TokenOf(OwnWidget w)
        {
            string token;
            if (!_widgetTokens.TryGetValue(w.Id, out token)) _widgetTokens[w.Id] = token = Guid.NewGuid().ToString("N");
            return token;
        }

        public OwnWidget WidgetByToken(string token)
        {
            return OwnWidgets.Find(delegate(OwnWidget w) { string t; return _widgetTokens.TryGetValue(w.Id, out t) && t == token; });
        }

        private static string ShortId(string text)
        {
            using (SHA256 sha = SHA256.Create()) return BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(text.ToLowerInvariant())), 0, 6).Replace("-", "").ToLowerInvariant();
        }

        /// <summary>Lets a widget start a program. Throws with a reason when that is not possible.</summary>
        public void AddApp(OwnWidget w, string target)
        {
            if (!w.Apps) throw new InvalidDataException("This widget does not start programs. It needs \"apps\": true in widget.json.");
            target = (target ?? "").Trim().Trim('"');
            WidgetApp app = StartApps.Find(delegate(WidgetApp a) { return Same(a.Target, target) || Same(a.Name, target); });
            if (app == null)
            {
                string kind = "";
                try { kind = Path.GetExtension(target).ToLowerInvariant(); } catch (ArgumentException) { }
                if ((kind != ".exe" && kind != ".lnk" && kind != ".url") || !IsLocalProgram(target) || !File.Exists(target))
                    throw new InvalidDataException("\"" + target + "\" is no program in the Start menu and no .exe, .lnk or .url file on this PC.");
                app = new WidgetApp { Name = Path.GetFileNameWithoutExtension(target), Target = target };
            }
            List<WidgetApp> apps = RightsOf(w).Apps;
            string id = ShortId(app.Target);
            if (apps.Exists(delegate(WidgetApp a) { return a.Id == id; })) return;
            if (apps.Count >= MaxWidgetApps) throw new InvalidDataException("A widget can have up to 40 programs.");
            apps.Add(new WidgetApp { Id = id, Name = app.Name, Target = app.Target });
        }

        public void AddCalendar(OwnWidget w, string address)
        {
            if (!w.Calendar) throw new InvalidDataException("This widget shows no calendar. It needs \"calendar\": true in widget.json.");
            string url = CalendarFeed.Clean(address);
            List<WidgetCalendar> list = RightsOf(w).Calendars;
            string id = ShortId(url);
            if (list.Exists(delegate(WidgetCalendar c) { return c.Id == id; })) return;
            if (list.Count >= MaxCalendars) throw new InvalidDataException("A widget can show up to 8 calendars.");
            string[] colors = { "#7dd3fc", "#fda4af", "#86efac", "#fcd34d", "#c4b5fd", "#fdba74", "#5eead4", "#f0abfc" };
            string color = Array.Find(colors, delegate(string c) { return !list.Exists(delegate(WidgetCalendar o) { return o.Color == c; }); });
            byte[] secret = ProtectedData.Protect(Encoding.UTF8.GetBytes(url), null, DataProtectionScope.CurrentUser);
            list.Add(new WidgetCalendar { Id = id, Name = "", Color = color, Address = Convert.ToBase64String(secret) });
        }

        private void DescribeAccess(OwnWidget w, Dictionary<string, object> d)
        {
            if (w.FullAccess) d["full"] = RightsOf(w).Full;
            if (w.Apps)
            {
                List<object> apps = new List<object>();
                foreach (WidgetApp a in RightsOf(w).Apps) apps.Add(new Dictionary<string, object> { { "id", a.Id }, { "name", a.Name }, { "icon", OwnWidgetPages.Root + "-/" + TokenOf(w) + "/" + a.Id + ".png" } });
                d["apps"] = apps;
            }
            if (w.Calendar)
            {
                List<object> calendars = new List<object>();
                foreach (WidgetCalendar c in RightsOf(w).Calendars) calendars.Add(new Dictionary<string, object> { { "id", c.Id }, { "name", CalendarFeed.NameOf(c) }, { "color", c.Color }, { "error", Lang.T(CalendarFeed.ErrorOf(c)) } });
                d["calendars"] = calendars;
                // Another address when something new came in.
                d["dates"] = OwnWidgetPages.Root + "-/" + TokenOf(w) + "/dates.json?v=" + CalendarFeed.Stamp + "-" + calendars.Count;
            }
        }

        // shortcut: the page of the theme hands the token to the widget, so a theme made for it could read the dates as well. Send them past it if themes from strangers ever need less trust.
        /// <summary>What lies under the token of a widget: dates.json, and the picture of each of its programs.</summary>
        public byte[] WidgetSupply(OwnWidget w, string name)
        {
            if (name == "dates.json") return w.Calendar ? Encoding.UTF8.GetBytes(CalendarFeed.ForWidget(RightsOf(w).Calendars)) : null;
            WidgetApp app = RightsOf(w).Apps.Find(delegate(WidgetApp a) { return a.Id + ".png" == name; });
            if (app == null) return null;
            byte[] png;
            if (!_appIcons.TryGetValue(app.Id, out png)) _appIcons[app.Id] = png = ShellIcon.Png(app.Target);
            return png;
        }

        // Tests put something else here.
        internal static Action<string> Start = delegate(string target)
        {
            if (target.StartsWith(StartMenu, StringComparison.OrdinalIgnoreCase))
                System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo("explorer.exe", "\"" + target + "\"") { UseShellExecute = true });
            else Elevation.OpenAsUser(target);
        };

        public void OpenApp(OwnWidget w, string id)
        {
            WidgetApp app = RightsOf(w).Apps.Find(delegate(WidgetApp a) { return a.Id == id; });
            if (!w.Apps || app == null) return;
            try { Start(app.Target); }
            catch (Exception ex) { Log.Write("Starting " + app.Name, ex); }
        }
    }

    /// <summary>The programs of the Start menu, the ones from the Microsoft Store and games included.</summary>
    internal static class StartApps
    {
        private static List<WidgetApp> _list = new List<WidgetApp>();
        private static int _read;

        public static List<WidgetApp> List()
        {
            if (_list.Count > 0 && unchecked(Environment.TickCount - _read) < 60000) return _list;
            List<WidgetApp> found = new List<WidgetApp>();
            Thread t = new Thread(delegate()
            {
                try
                {
                    object shell = Activator.CreateInstance(Type.GetTypeFromProgID("Shell.Application"));
                    object items = Call(Call(shell, "NameSpace", "shell:AppsFolder"), "Items");
                    int count = (int)Read(items, "Count");
                    for (int i = 0; i < count; i++)
                    {
                        object item = Call(items, "Item", i);
                        string name = Read(item, "Name") as string, id = Read(item, "Path") as string;
                        // Links to help pages lie there as well.
                        if (string.IsNullOrEmpty(name) || string.IsNullOrEmpty(id) || id.IndexOf('"') >= 0 || id.StartsWith("http", StringComparison.OrdinalIgnoreCase)) continue;
                        found.Add(new WidgetApp { Name = name, Target = "shell:AppsFolder\\" + id });
                    }
                }
                catch (Exception ex) { Log.Write("Reading the Start menu", ex); }
            });
            t.SetApartmentState(ApartmentState.STA);
            t.IsBackground = true;
            t.Start();
            if (!t.Join(8000)) return _list;
            found.Sort(delegate(WidgetApp a, WidgetApp b) { return string.Compare(a.Name, b.Name, StringComparison.CurrentCultureIgnoreCase); });
            _read = Environment.TickCount;
            return _list = found;
        }

        public static WidgetApp Find(Predicate<WidgetApp> which) { return List().Find(which); }

        private static object Call(object o, string name, params object[] args) { return o.GetType().InvokeMember(name, BindingFlags.InvokeMethod, null, o, args); }
        private static object Read(object o, string name) { return o.GetType().InvokeMember(name, BindingFlags.GetProperty, null, o, null); }
    }

    /// <summary>The picture Windows shows for a program, larger than the 32 pixels .NET gives.</summary>
    internal static class ShellIcon
    {
        [StructLayout(LayoutKind.Sequential)] private struct Extent { public int Width, Height; }

        [ComImport, Guid("bcc18b79-ba16-442f-80c4-8a59c30c463b"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IShellItemImageFactory { [PreserveSig] int GetImage(Extent size, int flags, out IntPtr bitmap); }

        [StructLayout(LayoutKind.Sequential)]
        private struct Dib
        {
            public int Type, Width, Height, WidthBytes;
            public short Planes, BitsPixel;
            public IntPtr Bits;
            public int HeaderSize, HeaderWidth, HeaderHeight;
            public short HeaderPlanes, HeaderBits;
            public int Compression, SizeImage, XPels, YPels, ClrUsed, ClrImportant, Red, Green, Blue;
            public IntPtr Section;
            public int Offset;
        }

        [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
        private static extern void SHCreateItemFromParsingName(string name, IntPtr bind, [MarshalAs(UnmanagedType.LPStruct)] Guid id, [MarshalAs(UnmanagedType.Interface)] out IShellItemImageFactory item);
        [DllImport("gdi32.dll")] private static extern int GetObject(IntPtr o, int size, out Dib data);
        [DllImport("gdi32.dll")] private static extern bool DeleteObject(IntPtr o);

        /// <summary>Null when Windows has none.</summary>
        public static byte[] Png(string target)
        {
            foreach (int size in new[] { 128, 48 })
            {
                bool framed;
                byte[] png = Png(target, size, out framed);
                if (png == null || !framed) return png;
            }
            bool any;
            return Png(target, 32, out any);
        }

        // Windows puts an old, small icon into the middle of an empty frame. Then a smaller picture shows more.
        private static bool Framed(Bitmap b)
        {
            int inset = b.Width / 8;
            for (int i = inset; i < b.Width - inset; i++)
                if (b.GetPixel(i, inset).A + b.GetPixel(inset, i).A + b.GetPixel(i, b.Height - 1 - inset).A + b.GetPixel(b.Width - 1 - inset, i).A > 0) return false;
            return b.GetPixel(b.Width / 2, 0).A > 0 && b.GetPixel(0, b.Height / 2).A > 0;
        }

        private static byte[] Png(string target, int size, out bool framed)
        {
            framed = false;
            IntPtr bitmap = IntPtr.Zero;
            try
            {
                IShellItemImageFactory item;
                SHCreateItemFromParsingName(target, IntPtr.Zero, typeof(IShellItemImageFactory).GUID, out item);
                if (item.GetImage(new Extent { Width = size, Height = size }, 0x104, out bitmap) != 0) return null;      // the icon and no preview; a small one is made larger, not put into a frame
                Dib d;
                if (GetObject(bitmap, Marshal.SizeOf(typeof(Dib)), out d) == 0 || d.Bits == IntPtr.Zero || d.BitsPixel != 32) return null;
                // Bitmap.FromHbitmap would lose the transparency. Rows from the bottom up are turned over.
                using (Bitmap raw = new Bitmap(d.Width, d.Height, d.WidthBytes, PixelFormat.Format32bppPArgb, d.Bits))
                using (Bitmap copy = new Bitmap(raw))
                using (MemoryStream png = new MemoryStream())
                {
                    if (d.HeaderHeight > 0) copy.RotateFlip(RotateFlipType.RotateNoneFlipY);
                    framed = Framed(copy);
                    copy.Save(png, ImageFormat.Png);
                    return png.ToArray();
                }
            }
            catch (Exception ex) { Log.Write("The picture of a program", ex); return null; }
            finally { if (bitmap != IntPtr.Zero) DeleteObject(bitmap); }
        }
    }
}
