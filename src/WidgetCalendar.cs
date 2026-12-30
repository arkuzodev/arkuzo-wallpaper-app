using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

namespace Arkuzo
{
    // Calendars a widget shows, read only, over the iCal address every calendar service hands out (Google: "Secret address in iCal format").
    // Whoever has the address can read the calendar: it is never logged, and no page gets it.
    internal static class CalendarFeed
    {
        private sealed class Feed { public string Tag, Text = "", Name = "", Error = ""; public int Read; public bool Tried, Busy; }

        public const int Minutes = 20;
        private const int MaxBytes = 12 * 1024 * 1024;
        private static readonly Dictionary<string, Feed> _feeds = new Dictionary<string, Feed>();
        private static readonly object _gate = new object();
        public static int Stamp { get; private set; }

        /// <summary>The address as it is asked for. Throws with a reason when it cannot be one.</summary>
        public static string Clean(string address)
        {
            string s = Regex.Replace((address ?? "").Trim(), "^webcal:", "https:", RegexOptions.IgnoreCase);
            Uri url;
            if (!Uri.TryCreate(s, UriKind.Absolute, out url) || url.Scheme != "https" || url.IsLoopback || url.HostNameType != UriHostNameType.Dns || url.Host.IndexOf('.') < 0 || url.UserInfo.Length > 0)
                throw new InvalidDataException("This is no calendar address. It starts with https:// and usually ends with .ics.");
            if (url.Host == "calendar.google.com" && !url.AbsolutePath.EndsWith(".ics", StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException("This is the page of the calendar. Copy the \"Secret address in iCal format\" from its settings, it ends with .ics.");
            return url.AbsoluteUri;
        }

        private static Feed Of(WidgetCalendar c)
        {
            lock (_gate)
            {
                Feed f;
                if (!_feeds.TryGetValue(c.Id, out f)) _feeds[c.Id] = f = new Feed();
                return f;
            }
        }

        public static string NameOf(WidgetCalendar c) { string name = Of(c).Name; return name.Length > 0 ? name : c.Name; }
        public static string ErrorOf(WidgetCalendar c) { return Of(c).Error; }

        /// <summary>Asks for the calendars that are due. True when something is different now.</summary>
        public static async Task<bool> Refresh(List<WidgetCalendar> calendars, bool now)
        {
            bool changed = false;
            foreach (WidgetCalendar c in new List<WidgetCalendar>(calendars))
            {
                Feed f = Of(c);
                if (f.Busy || (f.Tried && !now && unchecked(Environment.TickCount - f.Read) < (f.Error.Length > 0 ? 5 : Minutes) * 60000)) continue;
                f.Busy = true;
                string text = f.Text, error = f.Error, address;
                try
                {
                    address = Encoding.UTF8.GetString(ProtectedData.Unprotect(Convert.FromBase64String(c.Address), null, DataProtectionScope.CurrentUser));
                    string fresh = await Task.Run(delegate { return Load(address, f); });
                    if (fresh != null)
                    {
                        Match name = Regex.Match(fresh, @"^X-WR-CALNAME[^:\r\n]*:(.+)$", RegexOptions.Multiline);
                        f.Text = Trim(fresh, DateTime.UtcNow.AddDays(-400));
                        if (name.Success) f.Name = Plain(name.Groups[1].Value);
                    }
                    f.Error = "";
                }
                catch (InvalidDataException ex) { f.Error = ex.Message; }
                catch (CryptographicException) { f.Error = "This address was saved by another Windows user. Add it again."; }
                catch (WebException ex)
                {
                    HttpWebResponse r = ex.Response as HttpWebResponse;
                    int code = r == null ? 0 : (int)r.StatusCode;
                    f.Error = code == 0 ? "The calendar cannot be reached right now." : code == 403 || code == 404 ? "This address is not valid any more. Copy it again from the settings of the calendar." : "The calendar answered with error " + code + ".";
                    if (r != null) r.Close();
                }
                catch (Exception ex) { f.Error = "The calendar cannot be reached right now."; Log.Write("Reading a calendar", ex.GetType().Name); }      // the message could hold the address
                f.Read = Environment.TickCount;
                f.Tried = true;
                f.Busy = false;
                if (f.Name.Length > 0 && f.Name != c.Name) { c.Name = f.Name; changed = true; }
                if (f.Text != text || f.Error != error) { Stamp++; changed = true; }
            }
            return changed;
        }

        // Tests answer in its place.
        internal static Func<string, string> Answer;

        private static string Load(string address, Feed f)
        {
            string text;
            if (Answer != null) text = Answer(address);
            else
            {
                ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072;
                HttpWebRequest q = (HttpWebRequest)WebRequest.Create(address);
                q.UserAgent = "Arkuzo";
                q.Timeout = q.ReadWriteTimeout = 20000;
                q.MaximumAutomaticRedirections = 4;
                q.AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate;
                if (f.Tag != null) q.Headers[HttpRequestHeader.IfNoneMatch] = f.Tag;
                try
                {
                    using (HttpWebResponse r = (HttpWebResponse)q.GetResponse())
                    using (Stream s = r.GetResponseStream())
                    using (MemoryStream all = new MemoryStream())
                    {
                        if (r.ResponseUri.Scheme != "https") throw new InvalidDataException("The calendar sent Arkuzo to an address that is not encrypted.");
                        byte[] part = new byte[81920];
                        for (int n; (n = s.Read(part, 0, part.Length)) > 0; )
                        {
                            all.Write(part, 0, n);
                            if (all.Length > MaxBytes) throw new InvalidDataException("This calendar is too large.");
                        }
                        text = Encoding.UTF8.GetString(all.ToArray());
                        f.Tag = r.Headers[HttpResponseHeader.ETag];
                    }
                }
                catch (WebException ex)
                {
                    HttpWebResponse r = ex.Response as HttpWebResponse;
                    if (r == null || r.StatusCode != HttpStatusCode.NotModified) throw;
                    r.Close();
                    return null;
                }
            }
            if (!text.TrimStart('\uFEFF', ' ', '\r', '\n').StartsWith("BEGIN:VCALENDAR", StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException("There is no calendar at this address.");
            return text;
        }

        // What a widget needs to show an event, and nothing else: no guests, no notes, no links to meetings.
        private static readonly Regex Wanted = new Regex("^(UID|SUMMARY|LOCATION|DTSTART|DTEND|DURATION|RRULE|RDATE|EXDATE|RECURRENCE-ID|STATUS)[;:]", RegexOptions.IgnoreCase);

        internal static string Trim(string ics, DateTime from)
        {
            StringBuilder all = new StringBuilder(), one = null;
            string oldest = from.ToString("yyyyMMdd", CultureInfo.InvariantCulture), last = "";
            bool repeats = false;
            int inside = 0;
            foreach (string line in Regex.Replace(ics.Replace("\r", ""), "\n[ \t]", "").Split('\n'))
            {
                if (one == null)
                {
                    if (line == "BEGIN:VEVENT") { one = new StringBuilder("BEGIN:VEVENT\n"); last = ""; repeats = false; inside = 0; }
                    continue;
                }
                if (line.StartsWith("BEGIN:", StringComparison.Ordinal)) { inside++; continue; }      // a reminder
                if (line == "END:VEVENT")
                {
                    if (repeats || last.Length == 0 || string.CompareOrdinal(last, oldest) >= 0) all.Append(one).Append("END:VEVENT\n");
                    one = null;
                    continue;
                }
                if (line.StartsWith("END:", StringComparison.Ordinal)) { inside--; continue; }
                if (inside > 0 || !Wanted.IsMatch(line)) continue;
                one.Append(line.Length > 2000 && !line.StartsWith("EXDATE") && !line.StartsWith("RDATE") ? line.Substring(0, 2000) : line).Append('\n');
                if (line.StartsWith("RRULE") || line.StartsWith("RDATE") || line.StartsWith("RECURRENCE-ID")) repeats = true;
                if (line.StartsWith("DTSTART") || line.StartsWith("DTEND"))
                {
                    Match day = Regex.Match(line, @":(\d{8})");
                    if (day.Success && string.CompareOrdinal(day.Groups[1].Value, last) > 0) last = day.Groups[1].Value;
                }
            }
            return all.ToString();
        }

        private static string Plain(string s) { s = Regex.Replace(s.Trim(), @"\\([,;\\])", "$1"); return s.Length > 80 ? s.Substring(0, 80) : s; }

        public static string ForWidget(List<WidgetCalendar> calendars)
        {
            List<object> list = new List<object>();
            foreach (WidgetCalendar c in calendars)
            {
                Feed f = Of(c);
                list.Add(new Dictionary<string, object> { { "id", c.Id }, { "name", NameOf(c) }, { "color", c.Color }, { "ready", f.Tried }, { "error", Lang.T(f.Error) }, { "ics", f.Text } });
            }
            return new JavaScriptSerializer { MaxJsonLength = int.MaxValue }.Serialize(list);
        }
    }
}
