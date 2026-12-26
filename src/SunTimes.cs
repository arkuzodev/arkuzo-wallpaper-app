using System;
using System.Collections.Generic;

namespace Arkuzo
{
    /// <summary>Sunrise and sunset from the place and the date alone, right to a few minutes. Slot Canyon calculates it the same way.</summary>
    internal static class SunTimes
    {
        public static void For(DateTime date, double lat, double lon, out DateTime riseUtc, out DateTime setUtc)
        {
            const double rad = Math.PI / 180;
            int n = date.DayOfYear - 1;
            double b = 2 * Math.PI * (n - 80) / 365, tilt = -23.44 * rad * Math.Cos(2 * Math.PI * (n + 11) / 365);
            double late = 9.87 * Math.Sin(2 * b) - 7.53 * Math.Cos(b) - 1.5 * Math.Sin(b);
            double c = (Math.Sin(-.833 * rad) - Math.Sin(lat * rad) * Math.Sin(tilt)) / (Math.Cos(lat * rad) * Math.Cos(tilt));
            // Near the poles the sun may not rise or set for weeks. There is always a little of both here.
            double half = Math.Max(1, Math.Min(11, Math.Acos(Math.Max(-1, Math.Min(1, c))) / rad / 15));
            DateTime noon = DateTime.SpecifyKind(date.Date, DateTimeKind.Utc).AddHours(12 - lon / 15 - late / 60);
            riseUtc = noon.AddHours(-half);
            setUtc = noon.AddHours(half);
        }
    }

    internal sealed partial class WallpaperStore
    {
        /// <summary>The city of the weather widget. False when none was chosen.</summary>
        public bool TryGetPlace(out double lat, out double lon)
        {
            lat = lon = double.NaN;
            object text;
            if (!Overlay.TryGetValue("weatherLocation", out text) || string.IsNullOrEmpty(text as string)) return false;
            try
            {
                Dictionary<string, object> place = _json.Deserialize<Dictionary<string, object>>((string)text);
                if (place == null) return false;
                object value;
                if (place.TryGetValue("lat", out value)) lat = ToDouble(value, double.NaN);
                if (place.TryGetValue("lon", out value)) lon = ToDouble(value, double.NaN);
            }
            catch (ArgumentException) { }
            catch (InvalidOperationException) { }
            return Math.Abs(lat) <= 90 && Math.Abs(lon) <= 180;
        }
    }
}
