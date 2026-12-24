using System;
using System.Collections.Generic;

namespace Arkuzo
{
    // Which theme goes to which monitor, and theme rotation.
    internal sealed partial class ManagerForm
    {
        private readonly ThemeRotation _rotation;

        /// <summary>Without a device this sets the default, which all monitors without an own theme show.</summary>
        private void ApplyTheme(string id, string device)
        {
            WallpaperItem target = _store.Find(id);
            if (target == null) return;
            // With one monitor connected there is only one meaning, even if it had an own theme next to a second one.
            List<MonitorArea> monitors = MonitorLayout.Current();
            if (monitors.Count > 1 && !string.IsNullOrEmpty(device))
            {
                _store.SetMonitorTheme(device, target.Id);
            }
            else
            {
                if (monitors.Count == 1) _store.MonitorThemes.Remove(monitors[0].Device);
                _store.SelectedId = target.Id;
                _rotation.ManualChange();
            }
            ShowSelected();
            PushFullState();
        }

        private void ResetMonitorTheme(string device)
        {
            _store.SetMonitorTheme(device, null);
            ShowSelected();
            PushFullState();
        }

        private void OnRotated()
        {
            _host.ShowThemes(null, true);
            SyncAudioCaptureState();
            PushFullState();
        }

        private void AddThemeState(Dictionary<string, object> data)
        {
            Dictionary<string, object> rotation = _store.Rotation.ToConfig();
            rotation["problem"] = _rotation.Problem();
            data["rotation"] = rotation;

            // The default theme's options are in data["options"].
            Dictionary<string, object> own = new Dictionary<string, object>();
            foreach (MonitorArea m in MonitorLayout.Current())
            {
                WallpaperItem item = _store.GetOwnTheme(m.Device);
                if (item != null) own[item.Id] = _store.GetUserOptions(item);
            }
            data["ownOptions"] = own;
        }
    }
}
