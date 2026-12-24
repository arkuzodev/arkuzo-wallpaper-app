using System;
using System.Collections.Generic;
using System.Globalization;
using System.Windows.Forms;
using Microsoft.Win32;

namespace Arkuzo
{
    internal struct PowerState
    {
        public bool HasBattery;
        public bool OnBattery;

        // An unknown charge status has every flag set, "no battery" included, so it counts as plugged in.
        public static PowerState From(PowerLineStatus line, BatteryChargeStatus charge)
        {
            PowerState p = new PowerState();
            p.HasBattery = (charge & BatteryChargeStatus.NoSystemBattery) == 0;
            p.OnBattery = p.HasBattery && line == PowerLineStatus.Offline;
            return p;
        }

        public static PowerState Current()
        {
            PowerStatus s = SystemInformation.PowerStatus;
            return From(s.PowerLineStatus, s.BatteryChargeStatus);
        }
    }

    /// <summary>What the quality preset and battery mode allow a theme. They never change the saved options.</summary>
    internal struct RenderLimits
    {
        public int Fps;             // 0 = no limit
        public double Scale;
        public string FpsBy;

        public static string NormalizeQuality(string value)
        {
            return value == "balanced" || value == "low" ? value : "high";
        }

        public static string NormalizeBatteryMode(string value)
        {
            return value == "save" || value == "pause" ? value : "run";
        }

        public static RenderLimits For(string quality, string batteryMode, bool onBattery)
        {
            RenderLimits l = new RenderLimits();
            l.Scale = 1;
            l.FpsBy = "";
            if (quality == "balanced") { l.Fps = 30; l.Scale = 0.75; l.FpsBy = "Balanced"; }
            else if (quality == "low") { l.Fps = 24; l.Scale = 0.5; l.FpsBy = "Low"; }
            if (onBattery && batteryMode == "save")
            {
                if (l.Fps == 0 || l.Fps > 24) { l.Fps = 24; l.FpsBy = "battery mode"; }
                l.Scale = Math.Min(l.Scale, 0.75);
            }
            return l;
        }

        public static bool IsFps(string optionId)
        {
            return string.Equals(optionId, "fps", StringComparison.OrdinalIgnoreCase);
        }

        public object Apply(string optionId, object value)
        {
            double v;
            return Fps > 0 && IsFps(optionId)
                && double.TryParse(Convert.ToString(value, CultureInfo.InvariantCulture), NumberStyles.Float, CultureInfo.InvariantCulture, out v)
                && v > Fps ? Fps : value;
        }
    }

    internal sealed partial class WallpaperHost
    {
        internal Func<PowerState> ReadPower = PowerState.Current;
        public PowerState Power { get; private set; }
        public event Action PerformanceChanged;

        private bool BatteryPaused { get { return _store.OnBattery && _store.BatteryMode == "pause"; } }
        public bool PausedOnBattery { get { return BatteryPaused && !_manualPaused; } }

        private void StartPowerEvents()
        {
            RefreshPower();
            SystemEvents.PowerModeChanged += OnPowerModeChanged;
        }

        // Windows reports plugging, unplugging and waking up here. The state is read again each time.
        private void OnPowerModeChanged(object sender, PowerModeChangedEventArgs e)
        {
            if (_disposed || _marshalForm.IsDisposed || e.Mode == PowerModes.Suspend) return;
            try { _marshalForm.BeginInvoke(new Action(RefreshPower)); } catch { }
        }

        internal void RefreshPower()
        {
            if (_disposed) return;
            PowerState now = ReadPower();
            if (now.Equals(Power)) return;
            Power = now;
            ChangePerformance(delegate { _store.OnBattery = now.OnBattery; });
        }

        public void SetPerformance(string quality, string batteryMode)
        {
            ChangePerformance(delegate
            {
                _store.Quality = RenderLimits.NormalizeQuality(quality);
                _store.BatteryMode = RenderLimits.NormalizeBatteryMode(batteryMode);
            });
            _store.SaveConfig();
        }

        private void ChangePerformance(Action change)
        {
            RenderLimits before = _store.Limits;
            change();
            ApplyPauseStates(false);    // first: a page that is about to pause must keep the picture it has
            if (!_store.Limits.Equals(before))
            {
                foreach (MonitorSurface s in _surfaces.Values) SendLimits(s, s.Item);
                ForceDesktopRepaint();
            }
            if (PerformanceChanged != null) PerformanceChanged();
        }

        // Only the frame rate and the resolution: sending every option again would restart things inside some themes.
        private void SendLimits(MonitorSurface s, WallpaperItem item)
        {
            SendRenderScale(s);
            foreach (KeyValuePair<string, object> kv in _store.GetEffectiveOptions(item))
            {
                if (RenderLimits.IsFps(kv.Key))
                    PostToSurface(s, new Dictionary<string, object> { { "type", "option" }, { "id", kv.Key }, { "value", kv.Value } });
            }
        }

        private void SendRenderScale(MonitorSurface s)
        {
            PostToSurface(s, new Dictionary<string, object> { { "type", "quality" }, { "scale", _store.Limits.Scale } });
        }

        // In the address, so the page has the right size from its first frame, even when it starts paused.
        private string ScaleQuery()
        {
            double scale = _store.Limits.Scale;
            return scale == 1 ? "" : "&arkuzoScale=" + scale.ToString(CultureInfo.InvariantCulture);
        }
    }

    internal sealed partial class ManagerForm
    {
        private Dictionary<string, object> PerformanceData()
        {
            RenderLimits l = _store.Limits;
            Dictionary<string, object> d = new Dictionary<string, object>();
            d["quality"] = _store.Quality;
            d["batteryMode"] = _store.BatteryMode;
            d["hasBattery"] = _host.Power.HasBattery;
            d["fps"] = l.Fps;
            d["fpsBy"] = l.FpsBy;
            return d;
        }

        private void PushPerformance()
        {
            if (_uiWeb == null) return;
            try
            {
                Dictionary<string, object> msg = new Dictionary<string, object>();
                msg["type"] = "performance";
                msg["data"] = PerformanceData();
                _uiWeb.PostWebMessageAsJson(_json.Serialize(msg));
            }
            catch { }
        }
    }
}
