using System;
using System.Collections.Generic;

namespace Arkuzo
{
    internal sealed partial class WallpaperHost
    {
        private readonly Dictionary<string, bool> _autoCovered = new Dictionary<string, bool>(StringComparer.OrdinalIgnoreCase);
        private bool _manualPaused;
        private bool _idle;
        public event Action<bool> PauseStateChanged;

        public bool ManuallyPaused { get { return _manualPaused; } }

        // With no visible consumers, audio capture and telemetry must also stop.
        public bool IsPaused
        {
            get
            {
                foreach (MonitorSurface s in _surfaces.Values)
                {
                    if (!s.Disposed && !s.Paused) return false;
                }
                return true;
            }
        }

        // The watcher handles auto-pause preferences, temporary previews and session locks.
        // Keep its latest snapshot even when manual pause takes precedence.
        private bool ShouldPause(string device)
        {
            return _manualPaused || BatteryPaused || IsCovered(device);
        }

        /// <summary>Nobody sees this display, while one that is only paused shows a still picture.</summary>
        private bool IsCovered(string device)
        {
            bool covered;
            return _autoCovered.TryGetValue(device, out covered) && covered;
        }

        public void SetIdle(bool idle)
        {
            if (_idle == idle) return;
            _idle = idle;
            foreach (MonitorSurface s in _surfaces.Values)
            {
                if (!s.Disposed && !s.Paused)
                {
                    PostToSurface(s, new Dictionary<string, object> { { "type", "idle" }, { "idle", _idle } });
                }
            }
        }

        public void SetPaused(bool paused)
        {
            _manualPaused = paused;
            ApplyPauseStates(false);
        }

        public void SetMonitorCoverStates(Dictionary<string, bool> coveredByDevice)
        {
            List<string> hidden = new List<string>();
            foreach (MonitorSurface s in _surfaces.Values) if (IsCovered(s.DeviceName)) hidden.Add(s.DeviceName);
            _autoCovered.Clear();
            if (coveredByDevice != null)
            {
                foreach (KeyValuePair<string, bool> kv in coveredByDevice)
                {
                    _autoCovered[kv.Key] = kv.Value;
                }
            }
            // A paused display can come back as well, and may have missed a change.
            ApplyPauseStates(hidden.Exists(delegate(string device) { return !IsCovered(device); }));
        }

        private void ApplyPauseStates(bool monitorsChanged)
        {
            bool changed = false;
            foreach (MonitorSurface s in _surfaces.Values)
            {
                if (s.Disposed) continue;
                bool nextPaused = ShouldPause(s.DeviceName);
                if (s.Paused != nextPaused)
                {
                    s.Paused = nextPaused;
                    if (s.WebView != null) s.WebView.IsMuted = nextPaused;
                    changed = true;
                    if (s.Controller != null && !s.Controller.IsVisible) s.Controller.IsVisible = true;
                    PostToSurface(s, new Dictionary<string, object> { { "type", "pause" }, { "paused", nextPaused } });
                    if (!nextPaused)
                    {
                        PostToSurface(s, new Dictionary<string, object> { { "type", "idle" }, { "idle", _idle } });
                        if (!string.IsNullOrEmpty(_lastTelemetryJson) && s.WebView != null)
                        {
                            try { s.WebView.PostWebMessageAsJson("{\"type\":\"pc\",\"data\":" + _lastTelemetryJson + "}"); } catch { }
                        }
                    }
                }
            }
            SyncProfileInput();
            SyncWidgetInput();
            if ((changed || monitorsChanged) && PauseStateChanged != null)
            {
                PauseStateChanged(IsPaused);
            }
        }

    }
}
