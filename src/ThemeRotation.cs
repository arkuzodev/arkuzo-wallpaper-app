using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Globalization;
using System.IO;
using Microsoft.Win32;

namespace Arkuzo
{
    internal sealed class RotationSettings
    {
        public const string Off = "off";
        public const string Interval = "interval";
        public const string DayNight = "daynight";
        private const int MaxMinutes = 7 * 24 * 60;

        public string Mode = Off;
        public string LastMode = Interval;      // what the tray turns on again
        public bool FavoritesOnly;
        public bool Shuffle;
        public int Minutes = 60;
        public string DayTheme = "";
        public string NightTheme = "";
        public bool Sun;                // day and night follow the sun at the city of the weather widget
        public TimeSpan DayAt = TimeSpan.FromHours(7);
        public TimeSpan NightAt = TimeSpan.FromHours(19);

        // Progress, so a restart continues where it was.
        public DateTime Due;            // UTC, interval mode
        public string Period = "";      // the day or night that already has its theme, or was overruled by hand

        /// <summary>Takes over what is present and valid and leaves the rest as it is.</summary>
        public void Read(Dictionary<string, object> d)
        {
            if (d == null) return;
            string mode = Text(d, "mode"), last = Text(d, "lastMode");
            if (last == Interval || last == DayNight) LastMode = last;
            if (mode == Off || mode == Interval || mode == DayNight) Mode = mode;
            if (Mode != Off) LastMode = Mode;
            Sun = Flag(d, "sun", Sun);
            FavoritesOnly = Flag(d, "favorites", FavoritesOnly);
            Shuffle = Flag(d, "shuffle", Shuffle);
            int minutes;
            if (int.TryParse(Text(d, "minutes"), NumberStyles.Integer, CultureInfo.InvariantCulture, out minutes))
                Minutes = Math.Max(1, Math.Min(MaxMinutes, minutes));
            DayTheme = Text(d, "dayTheme") ?? DayTheme;
            NightTheme = Text(d, "nightTheme") ?? NightTheme;
            DayAt = Time(d, "dayAt", DayAt);
            NightAt = Time(d, "nightAt", NightAt);
            DateTime due;
            if (DateTime.TryParse(Text(d, "due"), CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out due)) Due = due;
            Period = Text(d, "period") ?? Period;
        }

        public Dictionary<string, object> ToConfig()
        {
            Dictionary<string, object> d = new Dictionary<string, object>();
            d["mode"] = Mode;
            d["lastMode"] = LastMode;
            d["sun"] = Sun;
            d["favorites"] = FavoritesOnly;
            d["shuffle"] = Shuffle;
            d["minutes"] = Minutes;
            d["dayTheme"] = DayTheme;
            d["nightTheme"] = NightTheme;
            d["dayAt"] = DayAt.ToString(@"hh\:mm");
            d["nightAt"] = NightAt.ToString(@"hh\:mm");
            d["due"] = Due.ToString("yyyy-MM-ddTHH:mm:ssZ", CultureInfo.InvariantCulture);
            d["period"] = Period;
            return d;
        }

        private static string Text(Dictionary<string, object> d, string key)
        {
            object v;
            return d.TryGetValue(key, out v) && v != null ? Convert.ToString(v, CultureInfo.InvariantCulture) : null;
        }

        private static bool Flag(Dictionary<string, object> d, string key, bool fallback)
        {
            object v;
            return d.TryGetValue(key, out v) && v is bool ? (bool)v : fallback;
        }

        private static TimeSpan Time(Dictionary<string, object> d, string key, TimeSpan fallback)
        {
            TimeSpan t;
            return TimeSpan.TryParseExact(Text(d, key) ?? "", @"hh\:mm", CultureInfo.InvariantCulture, out t) ? t : fallback;
        }
    }

    /// <summary>Changes the default theme after an interval or at day and night. One timer waits for the next change.</summary>
    internal sealed class ThemeRotation : IDisposable
    {
        private static readonly TimeSpan StartDelay = TimeSpan.FromMinutes(10);

        private readonly WallpaperStore _store;
        private readonly ISynchronizeInvoke _ui;
        private readonly Func<bool> _canShow;
        private readonly Action _changed;
        private readonly System.Windows.Forms.Timer _timer = new System.Windows.Forms.Timer();
        private bool _listening;

        // Replaced by the tests.
        public Func<DateTime> UtcNow = delegate { return DateTime.UtcNow; };
        public Func<TimeZoneInfo> Zone = delegate { return TimeZoneInfo.Local; };
        public Func<int, int> Pick = new Random().Next;

        /// <param name="canShow">Whether a change would be visible. If not, Check has to be called when it is.</param>
        /// <param name="changed">Called after the store has a new default theme.</param>
        public ThemeRotation(WallpaperStore store, ISynchronizeInvoke ui, Func<bool> canShow, Action changed)
        {
            _store = store;
            _ui = ui;
            _canShow = canShow;
            _changed = changed;
            _timer.Tick += delegate { Check(); };
        }

        /// <summary>The wait for the next change, or null while nothing is scheduled.</summary>
        public int? WaitMs { get { return _timer.Enabled ? _timer.Interval : (int?)null; } }

        /// <summary>Call before the first theme is loaded, so that day or night does not load a second one.</summary>
        public void Start()
        {
            if (!_listening)
            {
                _listening = true;
                SystemEvents.PowerModeChanged += OnPowerModeChanged;
                SystemEvents.TimeChanged += OnTimeChanged;
            }
            RotationSettings r = _store.Rotation;
            // A change missed while Arkuzo was closed comes soon, but not at every start right away.
            if (r.Mode == RotationSettings.Interval && r.Due <= UtcNow())
            {
                TimeSpan every = TimeSpan.FromMinutes(r.Minutes);
                r.Due = UtcNow() + (every < StartDelay ? every : StartDelay);
            }
            Check(true);
        }

        /// <summary>Makes a due change if it can be seen, then waits for the next one.</summary>
        public void Check()
        {
            Check(false);
        }

        private void Check(bool nothingLoaded)
        {
            _timer.Stop();
            RotationSettings r = _store.Rotation;
            DateTime now = UtcNow();
            DateTime next;
            if (r.Mode == RotationSettings.Interval)
            {
                DateTime full = now.AddMinutes(r.Minutes);
                if (r.Due > full) r.Due = full;             // the clock was set back
                if (r.Due <= now)
                {
                    if (!nothingLoaded && !_canShow()) return;
                    r.Due = full;
                    SwitchTo(NextTheme());
                }
                next = r.Due;
            }
            else if (r.Mode == RotationSettings.DayNight)
            {
                string period, wanted;
                next = CurrentPeriod(now, out period, out wanted);
                if (wanted != null && period != r.Period)
                {
                    bool same = string.Equals(wanted, _store.SelectedId, StringComparison.OrdinalIgnoreCase);
                    if (!same && !nothingLoaded && !_canShow()) return;
                    r.Period = period;
                    if (same) _store.SaveConfig();
                    else SwitchTo(wanted);
                }
            }
            else
            {
                return;
            }
            _timer.Interval = (int)Math.Max(1, Math.Min(int.MaxValue, Math.Ceiling((next - now).TotalMilliseconds)));
            _timer.Start();
        }

        /// <summary>The user picked a default theme: the interval starts again, and day or night leaves it alone until the next change.</summary>
        public void ManualChange()
        {
            string period, wanted;
            CurrentPeriod(UtcNow(), out period, out wanted);
            _store.Rotation.Period = period;
            _store.Rotation.Due = UtcNow().AddMinutes(_store.Rotation.Minutes);
            Check();
        }

        public void Configure(Dictionary<string, object> settings)
        {
            RotationSettings r = _store.Rotation;
            string mode = r.Mode, before = WantedNow();
            int minutes = r.Minutes;
            r.Read(settings);
            if (mode != r.Mode || minutes != r.Minutes) r.Due = UtcNow().AddMinutes(r.Minutes);
            // Only a different theme for right now ends what the user picked by hand.
            if (mode != r.Mode || WantedNow() != before) r.Period = "";
            _store.SaveConfig();
            Check();
        }

        public void Toggle()
        {
            RotationSettings r = _store.Rotation;
            Dictionary<string, object> d = new Dictionary<string, object>();
            d["mode"] = r.Mode == RotationSettings.Off ? r.LastMode : RotationSettings.Off;
            Configure(d);
        }

        /// <summary>When day and night begin today by the sun, as local time, or null when they do not follow it.</summary>
        public string[] SunToday()
        {
            double lat, lon;
            if (!_store.Rotation.Sun || !_store.TryGetPlace(out lat, out lon)) return null;
            DateTime rise, set;
            SunTimes.For(TimeZoneInfo.ConvertTimeFromUtc(UtcNow(), Zone()), lat, lon, out rise, out set);
            return Array.ConvertAll(new[] { rise, set }, delegate(DateTime t) { return TimeZoneInfo.ConvertTimeFromUtc(t, Zone()).ToString("HH:mm", CultureInfo.InvariantCulture); });
        }

        /// <summary>Why nothing will change, for the settings page. Empty when all is well.</summary>
        public string Problem()
        {
            RotationSettings r = _store.Rotation;
            if (r.Mode == RotationSettings.Interval && Pool().Count < 2)
            {
                return r.FavoritesOnly
                    ? "Nothing to rotate yet: mark at least two themes as favorites."
                    : "Nothing to rotate yet: add at least two themes to your library.";
            }
            if (r.Mode == RotationSettings.DayNight)
            {
                if (!IsUsable(_store.Find(r.DayTheme)) || !IsUsable(_store.Find(r.NightTheme))) return "Choose a theme for the day and one for the night.";
                if (!FollowsSun() && r.DayAt == r.NightAt) return "Choose two different times.";
                if (string.Equals(r.DayTheme, r.NightTheme, StringComparison.OrdinalIgnoreCase)) return "Day and night use the same theme, so nothing changes.";
                if (r.Sun && !FollowsSun()) return "Choose your city. Until then the times above count.";
            }
            return "";
        }

        private bool FollowsSun()
        {
            double lat, lon;
            return _store.Rotation.Sun && _store.TryGetPlace(out lat, out lon);
        }

        private void SwitchTo(string id)
        {
            if (id == null) return;
            _store.SelectedId = id;
            _store.SaveConfig();
            _changed();
        }

        private List<WallpaperItem> Pool()
        {
            RotationSettings r = _store.Rotation;
            return _store.Wallpapers.FindAll(delegate(WallpaperItem w)
            {
                return (!r.FavoritesOnly || _store.Favorites.Exists(delegate(string f) { return string.Equals(f, w.Id, StringComparison.OrdinalIgnoreCase); })) && IsUsable(w);
            });
        }

        // The library is not watched while the window is closed, so its files may be gone.
        internal static bool IsUsable(WallpaperItem w)
        {
            return w != null && File.Exists(Path.Combine(w.FolderPath, w.EntryFile));
        }

        /// <summary>What the rotation would show next, or null when there is nothing else.</summary>
        public string NextTheme()
        {
            List<WallpaperItem> pool = Pool();
            if (pool.Count < 2) return null;
            WallpaperItem now = _store.GetSelected();
            if (_store.Rotation.Shuffle)
            {
                pool.Remove(now);
                return pool[Pick(pool.Count)].Id;
            }
            List<WallpaperItem> all = _store.Wallpapers;
            int at = all.IndexOf(now);
            for (int i = 1; i <= all.Count; i++)
            {
                WallpaperItem w = all[(at + i) % all.Count];
                if (w != now && pool.Contains(w)) return w.Id;
            }
            return null;
        }

        private string WantedNow()
        {
            string period, wanted;
            CurrentPeriod(UtcNow(), out period, out wanted);
            return _store.Rotation.Mode == RotationSettings.DayNight ? wanted : null;
        }

        /// <summary>Returns when the current day or night ends (UTC). The theme is null until both are usable.</summary>
        private DateTime CurrentPeriod(DateTime now, out string period, out string theme)
        {
            RotationSettings r = _store.Rotation;
            TimeZoneInfo zone = Zone();
            DateTime today = DateTime.SpecifyKind(TimeZoneInfo.ConvertTimeFromUtc(now, zone).Date, DateTimeKind.Unspecified);
            DateTime last = DateTime.MinValue, next = DateTime.MaxValue;
            bool day = false;
            double lat, lon;
            bool sun = _store.TryGetPlace(out lat, out lon) && r.Sun;
            period = "";
            for (int i = 0; i < 10; i++)        // two days around today: the city may be in another time zone than this PC
            {
                bool isDay = i % 2 == 0;
                DateTime date = today.AddDays(i / 2 - 2), utc;
                if (sun)
                {
                    DateTime rise, set;
                    SunTimes.For(date, lat, lon, out rise, out set);
                    utc = isDay ? rise : set;
                }
                else
                {
                    DateTime local = date + (isDay ? r.DayAt : r.NightAt);
                    while (zone.IsInvalidTime(local)) local = local.AddMinutes(15);     // skipped when summer time begins
                    utc = TimeZoneInfo.ConvertTimeToUtc(local, zone);
                }
                if (utc > now)
                {
                    if (utc < next) next = utc;
                }
                else if (utc > last)
                {
                    last = utc;
                    day = isDay;
                    // By date and not by moment: a manual choice survives a new time zone.
                    period = date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) + (isDay ? " day" : " night");
                }
            }
            bool ready = IsUsable(_store.Find(r.DayTheme)) && IsUsable(_store.Find(r.NightTheme)) && (sun || r.DayAt != r.NightAt);
            theme = ready ? _store.Find(day ? r.DayTheme : r.NightTheme).Id : null;
            return next;
        }

        private void OnPowerModeChanged(object sender, PowerModeChangedEventArgs e)
        {
            if (e.Mode == PowerModes.Resume) CheckOnUi();
        }

        private void OnTimeChanged(object sender, EventArgs e)
        {
            TimeZoneInfo.ClearCachedData();
            CheckOnUi();
        }

        private void CheckOnUi()
        {
            try { _ui.BeginInvoke(new Action(Check), null); }
            catch (InvalidOperationException) { }       // the window is already gone
        }

        public void Dispose()
        {
            SystemEvents.PowerModeChanged -= OnPowerModeChanged;
            SystemEvents.TimeChanged -= OnTimeChanged;
            _timer.Dispose();
        }
    }
}
