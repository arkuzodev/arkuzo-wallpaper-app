using System;
using System.Collections.Generic;
using System.Windows.Forms;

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

        private Dictionary<string, object> RotationState()
        {
            Dictionary<string, object> rotation = _store.Rotation.ToConfig();
            rotation["problem"] = _rotation.Problem();
            rotation["sunToday"] = _rotation.SunToday();
            return rotation;
        }

        /// <summary>A new city can turn day into night. Only the rotation is sent, or the city field would lose the focus.</summary>
        private void PlaceChanged()
        {
            if (!_store.Rotation.Sun) return;
            _rotation.Check();
            if (_uiWeb == null) return;
            Dictionary<string, object> msg = new Dictionary<string, object>();
            msg["type"] = "rotation";
            msg["data"] = RotationState();
            _uiWeb.PostWebMessageAsJson(_json.Serialize(msg));
        }

        private ContextMenuStrip BuildTrayMenu()
        {
            ContextMenuStrip menu = new ContextMenuStrip();
            FillTrayMenu(menu);
            menu.Opening += delegate { FillTrayMenu(menu); };
            return menu;
        }

        // Filled again each time it opens: themes, favorites and profiles change while it is closed.
        private void FillTrayMenu(ContextMenuStrip menu)
        {
            while (menu.Items.Count > 0) menu.Items[0].Dispose();
            menu.Items.Add(Lang.T("Open Arkuzo"), null, delegate { RestoreFromTray(); });
            menu.Items.Add(new ToolStripSeparator());

            List<MonitorArea> monitors = MonitorLayout.Current();
            // With an own theme on every display the default is nowhere to be seen.
            bool themes = _adjusting == null && (monitors.Count < 2 || monitors.Exists(delegate(MonitorArea m) { return _store.GetOwnTheme(m.Device) == null; }));
            menu.Items.Add(Lang.T("Next theme"), null, delegate
            {
                string next = _rotation.NextTheme();
                if (next != null) ApplyTheme(next, null);
            }).Enabled = themes && _rotation.NextTheme() != null;

            ToolStripMenuItem favorites = AddTrayList(menu, "Favorites");
            foreach (string id in _store.Favorites)
            {
                WallpaperItem item = _store.Find(id);
                if (!ThemeRotation.IsUsable(item)) continue;
                AddTrayChoice(favorites, item.Name, item == _store.GetSelected(), delegate { ApplyTheme(item.Id, null); });
            }
            favorites.Enabled = themes && favorites.DropDownItems.Count > 0;

            ToolStripMenuItem profiles = AddTrayList(menu, "Widget profile");
            foreach (Dictionary<string, object> p in _store.DescribeProfiles())
            {
                string name = (string)p["name"];
                AddTrayChoice(profiles, name, (bool)p["current"], delegate { UseWidgetProfile(name); });
            }
            profiles.Enabled = _adjusting == null && profiles.DropDownItems.Count > 0;

            ToolStripMenuItem rotation = (ToolStripMenuItem)menu.Items.Add(Lang.T("Theme rotation"), null, delegate
            {
                _rotation.Toggle();
                PushFullState();
            });
            rotation.Checked = _store.Rotation.Mode != RotationSettings.Off;
            menu.Items.Add(Lang.T("Pause / Resume"), null, delegate
            {
                _host.SetPaused(!_host.ManuallyPaused);
                PushStatus();
            });
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add(Lang.T("Check for Updates"), null, delegate { RestoreFromTray(); CheckUpdatesManualAsync(); });
            menu.Items.Add(Lang.T("Exit"), null, delegate
            {
                _allowClose = true;
                Close();
            });
        }

        private static ToolStripMenuItem AddTrayList(ContextMenuStrip menu, string title)
        {
            return (ToolStripMenuItem)menu.Items.Add(Lang.T(title));
        }

        private static void AddTrayChoice(ToolStripMenuItem list, string name, bool active, Action pick)
        {
            ToolStripMenuItem choice = (ToolStripMenuItem)list.DropDownItems.Add(name.Replace("&", "&&"), null, delegate { pick(); });
            choice.Checked = active;
        }

        private void AddThemeState(Dictionary<string, object> data)
        {
            data["rotation"] = RotationState();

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
