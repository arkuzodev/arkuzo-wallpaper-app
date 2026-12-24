using System;
using System.Collections.Generic;
using System.Drawing;
using System.Windows.Forms;

namespace Arkuzo
{
    internal sealed class MonitorArea
    {
        public string Device;
        public Rectangle Bounds;
        public bool Primary;
        public bool HasWallpaper = true;
    }

    // Widget positions are stored as fractions of one monitor plus that monitor's device name.
    // shortcut: Windows can renumber \\.\DISPLAYn after re-plugging; switch to EDID paths if users report swapped monitors.
    internal static class MonitorLayout
    {
        internal static List<MonitorArea> Simulated = null;     // set by tests only

        public static List<MonitorArea> Current()
        {
            if (Simulated != null) return Simulated.ConvertAll(delegate(MonitorArea a) { return new MonitorArea { Device = a.Device, Bounds = a.Bounds, Primary = a.Primary }; });
            List<MonitorArea> areas = new List<MonitorArea>();
            foreach (Screen s in Screen.AllScreens)
            {
                areas.Add(new MonitorArea { Device = s.DeviceName, Bounds = s.Bounds, Primary = s.Primary });
            }
            return areas;
        }

        // An unplugged or unknown monitor falls back to the primary one so nothing ends up off-screen.
        public static MonitorArea Find(List<MonitorArea> areas, string device)
        {
            MonitorArea fallback = areas[0];
            foreach (MonitorArea a in areas)
            {
                if (string.Equals(a.Device, device, StringComparison.OrdinalIgnoreCase)) return a;
                if (a.Primary) fallback = a;
            }
            return fallback;
        }

        public static MonitorArea At(List<MonitorArea> areas, Point pt, bool wallpaperOnly)
        {
            MonitorArea best = null;
            long bestDist = long.MaxValue;
            foreach (MonitorArea a in areas)
            {
                if (wallpaperOnly && !a.HasWallpaper) continue;
                long dx = Math.Max(0, Math.Max(a.Bounds.Left - pt.X, pt.X - (a.Bounds.Right - 1)));
                long dy = Math.Max(0, Math.Max(a.Bounds.Top - pt.Y, pt.Y - (a.Bounds.Bottom - 1)));
                long dist = dx * dx + dy * dy;
                if (dist < bestDist)
                {
                    bestDist = dist;
                    best = a;
                }
            }
            return best ?? Find(areas, null);
        }

        public static MonitorArea Of(List<MonitorArea> areas, Rectangle rect, bool wallpaperOnly)
        {
            return At(areas, new Point(rect.X + rect.Width / 2, rect.Y + rect.Height / 2), wallpaperOnly);
        }

        public static Rectangle Union(List<MonitorArea> areas)
        {
            Rectangle all = areas[0].Bounds;
            foreach (MonitorArea a in areas) all = Rectangle.Union(all, a.Bounds);
            return all;
        }
    }
}
