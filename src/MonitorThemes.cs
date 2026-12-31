using System;
using System.Collections.Generic;

namespace Arkuzo
{
    // SelectedId is the theme of every monitor that has no own theme.
    internal sealed partial class WallpaperStore
    {
        // Device name -> theme id. Entries for unplugged monitors and missing themes stay, so both can come back.
        public readonly Dictionary<string, string> MonitorThemes = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        public readonly RotationSettings Rotation = new RotationSettings();

        public WallpaperItem Find(string id)
        {
            return Wallpapers.Find(delegate(WallpaperItem w) { return string.Equals(w.Id, id, StringComparison.OrdinalIgnoreCase); });
        }

        /// <summary>The theme only this monitor shows, or null when it follows the default.</summary>
        public WallpaperItem GetOwnTheme(string deviceName)
        {
            string id;
            return deviceName != null && MonitorThemes.TryGetValue(deviceName, out id) ? Find(id) : null;
        }

        public WallpaperItem GetForMonitor(string deviceName)
        {
            return GetOwnTheme(deviceName) ?? GetSelected();
        }

        /// <summary>Without a theme the monitor follows the default again.</summary>
        public void SetMonitorTheme(string deviceName, string themeId)
        {
            if (string.IsNullOrEmpty(deviceName)) return;
            if (string.IsNullOrEmpty(themeId)) MonitorThemes.Remove(deviceName);
            else MonitorThemes[deviceName] = themeId;
            SaveConfig();
        }

        /// <summary>After the user removed a theme. A built-in theme of the same name keeps the entries alive.</summary>
        public void ForgetTheme(string themeId)
        {
            if (Find(themeId) == null)
            {
                foreach (string device in new List<string>(MonitorThemes.Keys))
                {
                    if (string.Equals(MonitorThemes[device], themeId, StringComparison.OrdinalIgnoreCase)) MonitorThemes.Remove(device);
                }
            }
            SaveConfig();
        }

        // Must not throw: LoadConfig would skip the rest, and the next save would lose it.
        private void LoadThemePlan(Dictionary<string, object> root)
        {
            object value;
            Dictionary<string, object> map = root.TryGetValue("monitorThemes", out value) ? value as Dictionary<string, object> : null;
            if (map != null)
            {
                foreach (KeyValuePair<string, object> kv in map)
                {
                    string id = kv.Value as string;
                    if (!string.IsNullOrEmpty(kv.Key) && !string.IsNullOrEmpty(id)) MonitorThemes[kv.Key] = id;
                }
            }
            Rotation.Read(root.TryGetValue("rotation", out value) ? value as Dictionary<string, object> : null);
        }

        private void SaveThemePlan(Dictionary<string, object> root)
        {
            root["monitorThemes"] = MonitorThemes;
            root["rotation"] = Rotation.ToConfig();
        }
    }

    internal sealed partial class WallpaperHost
    {
        /// <summary>Loads the theme each monitor should show, but only where that differs from what it shows now.</summary>
        /// <param name="reload">Themes whose files changed. Monitors showing one of them load it again.</param>
        /// <param name="visibleOnly">Leave covered monitors as they are; they are asked again when they can be seen.</param>
        public void ShowThemes(ICollection<string> reload, bool visibleOnly)
        {
            bool any = false;
            string bust = "?v=" + unchecked((uint)Environment.TickCount).ToString();
            foreach (MonitorSurface s in _surfaces.Values)
            {
                if (s.Disposed || (visibleOnly && IsCovered(s.DeviceName))) continue;
                WallpaperItem item = _store.GetForMonitor(s.DeviceName);
                if (item == null)
                {
                    if (s.Item != null) ShowNothing(s);
                    continue;
                }
                bool again = reload != null && !item.IsBuiltIn && reload.Contains(item.Id);
                if (IsSameTheme(s.Item, item) && !again)
                {
                    s.Item = item;      // the library may have been read again
                    continue;
                }
                NavigateSurface(s, item, bust);
                any = true;
            }
            if (any) ForceDesktopRepaint();
        }

        // A built-in and a Workshop theme can share an id, so the folder counts too.
        private static bool IsSameTheme(WallpaperItem a, WallpaperItem b)
        {
            return a != null && b != null &&
                string.Equals(a.Id, b.Id, StringComparison.OrdinalIgnoreCase) &&
                string.Equals(a.FolderPath, b.FolderPath, StringComparison.OrdinalIgnoreCase);
        }

        public bool IsShowing(string themeId)
        {
            foreach (MonitorSurface s in _surfaces.Values)
            {
                if (s.Item != null && string.Equals(s.Item.Id, themeId, StringComparison.OrdinalIgnoreCase)) return true;
            }
            return false;
        }

        /// <summary>True when a monitor shows a theme that is no longer in the library, or none although there is one.</summary>
        public bool ShowsMissingTheme
        {
            get
            {
                foreach (MonitorSurface s in _surfaces.Values)
                {
                    if (s.Item == null ? _store.GetForMonitor(s.DeviceName) != null : !IsSameTheme(s.Item, _store.Find(s.Item.Id))) return true;
                }
                return false;
            }
        }

        /// <summary>True when somebody could see the default theme change right now.</summary>
        public bool ShowsDefault
        {
            get
            {
                foreach (MonitorSurface s in _surfaces.Values)
                {
                    if (!s.Disposed && !IsCovered(s.DeviceName) && _store.GetOwnTheme(s.DeviceName) == null) return true;
                }
                return false;
            }
        }

        public bool WantsAudio
        {
            get
            {
                bool widget = _store.OwnWidgets.Exists(delegate(OwnWidget w) { return w.Audio && _store.IsWidgetOn(w.Key); });
                foreach (MonitorSurface s in _surfaces.Values)
                {
                    if (!s.Disposed && !s.Paused && (widget || _store.NeedsSound(s.Item))) return true;
                }
                return false;
            }
        }
    }
}
