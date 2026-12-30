using System;
using System.Collections;
using System.Collections.Generic;
using System.Drawing;

namespace Arkuzo
{
    // Named arrangements of all widgets: which are on, where, how they look, and the pinned app windows.
    internal sealed partial class WallpaperStore
    {
        public const int MaxProfileName = 40;
        // About the user, not about an arrangement.
        // The switcher stays put, or the first click on a profile without it would take it away.
        private static readonly string[] NotInProfiles = { "weatherLocation", "weatherUnits",
            "showProfiles", "profilesX", "profilesY", "profilesScale", "profilesW", "profilesH", "profilesMonitor" };

        // Each one: name, overlay, windows. The same form as in the settings file.
        public readonly List<Dictionary<string, object>> WidgetProfiles = new List<Dictionary<string, object>>();

        public Dictionary<string, object> FindProfile(string name)
        {
            return WidgetProfiles.Find(delegate(Dictionary<string, object> p) { return Same((string)p["name"], (name ?? "").Trim()); });
        }

        /// <summary>Saves the current widgets. A profile of the same name is replaced.</summary>
        public bool SaveProfile(string name)
        {
            name = CleanName(name);
            if (name.Length == 0) return false;
            Dictionary<string, object> now = CurrentWidgets(), old = FindProfile(name);
            now["name"] = old != null ? old["name"] : name;
            if (old != null) WidgetProfiles[WidgetProfiles.IndexOf(old)] = now;
            else WidgetProfiles.Add(now);
            SaveConfig();
            return true;
        }

        public bool RenameProfile(string name, string to)
        {
            Dictionary<string, object> p = FindProfile(name), other = FindProfile(CleanName(to));
            to = CleanName(to);
            if (p == null || to.Length == 0 || (other != null && other != p)) return false;
            p["name"] = to;
            SaveConfig();
            return true;
        }

        public void DeleteProfile(string name)
        {
            WidgetProfiles.Remove(FindProfile(name));
            SaveConfig();
        }

        /// <summary>Takes over the widget settings and returns the app windows the profile wants pinned.</summary>
        public List<PinnedWindowConfig> UseProfile(string name)
        {
            Dictionary<string, object> p = FindProfile(name);
            if (p == null) return null;
            Dictionary<string, object> next = CreateDefaultOverlay();
            foreach (KeyValuePair<string, object> kv in (Dictionary<string, object>)Copy(p["overlay"])) next[kv.Key] = kv.Value;
            foreach (string key in new List<string>(next.Keys)) if (key.EndsWith(Internet, StringComparison.OrdinalIgnoreCase)) next.Remove(key);      // a profile can come from someone else
            foreach (string key in NotInProfiles) if (Overlay.ContainsKey(key)) next[key] = Overlay[key];
            // A profile from before a widget was added switches it off, but its settings stay.
            foreach (KeyValuePair<string, object> kv in Overlay) if (OwnKeyOf(kv.Key) != null && !kv.Key.StartsWith("show", StringComparison.Ordinal) && !next.ContainsKey(kv.Key)) next[kv.Key] = kv.Value;
            Overlay.Clear();
            foreach (KeyValuePair<string, object> kv in next) Overlay[kv.Key] = kv.Value;
            SaveConfig();
            return ReadPinned((ArrayList)Copy(p["windows"]));
        }

        public List<Dictionary<string, object>> DescribeProfiles()
        {
            string now = Signature(CurrentWidgets());
            List<Dictionary<string, object>> list = new List<Dictionary<string, object>>();
            foreach (Dictionary<string, object> p in WidgetProfiles)
            {
                Dictionary<string, object> overlay = (Dictionary<string, object>)p["overlay"];
                List<string> on = new List<string>(), apps = new List<string>();
                foreach (string w in WidgetKeys()) if (w != "profiles" && IsOn(overlay, w)) on.Add(w);
                foreach (object o in (ArrayList)p["windows"])
                {
                    object app;
                    if (((Dictionary<string, object>)o).TryGetValue("processName", out app)) apps.Add(Convert.ToString(app));
                }
                Dictionary<string, object> d = new Dictionary<string, object>();
                d["name"] = p["name"];
                d["widgets"] = on;
                d["apps"] = apps;
                d["current"] = Signature(p) == now;
                list.Add(d);
            }
            return list;
        }

        private Dictionary<string, object> CurrentWidgets()
        {
            Dictionary<string, object> overlay = new Dictionary<string, object>(Overlay);
            foreach (string key in NotInProfiles) overlay.Remove(key);
            foreach (string key in new List<string>(overlay.Keys)) if (key.EndsWith(Internet, StringComparison.OrdinalIgnoreCase)) overlay.Remove(key);
            Dictionary<string, object> now = new Dictionary<string, object>();
            now["overlay"] = Copy(overlay);
            now["windows"] = Copy(PinnedToConfig(PinnedWindows));
            return now;
        }

        // Through JSON, so that a profile never shares anything with the live settings and always has the same types.
        private object Copy(object value)
        {
            Dictionary<string, object> box = new Dictionary<string, object>();
            box["v"] = value;
            return _json.Deserialize<Dictionary<string, object>>(_json.Serialize(box))["v"];
        }

        private static bool IsOn(Dictionary<string, object> overlay, string widget)
        {
            object value;
            return overlay.TryGetValue("show" + char.ToUpperInvariant(widget[0]) + widget.Substring(1), out value) && ToBool(value, false);
        }

        // Window titles change by themselves and places may be off by a pixel, so neither counts as a change.
        private string Signature(Dictionary<string, object> profile)
        {
            // A profile from before a setting existed means its default.
            SortedDictionary<string, object> overlay = new SortedDictionary<string, object>(CreateDefaultOverlay(), StringComparer.OrdinalIgnoreCase);
            foreach (string key in NotInProfiles) overlay.Remove(key);
            foreach (KeyValuePair<string, object> kv in (Dictionary<string, object>)profile["overlay"]) overlay[kv.Key] = kv.Value;
            // An added widget that is off or gone makes no difference.
            foreach (string key in new List<string>(overlay.Keys))
            {
                string own = OwnKeyOf(key);
                if (own != null && (FindOwnWidget(own) == null || !IsOn((Dictionary<string, object>)profile["overlay"], own))) overlay.Remove(key);
            }
            List<string> windows = new List<string>();
            foreach (PinnedWindowConfig w in ReadPinned((ArrayList)profile["windows"]))
            {
                windows.Add(w.Id + "|" + w.Monitor + "|" + Math.Round(w.X, 2) + "|" + Math.Round(w.Y, 2) + "|" + Math.Round(w.W, 2) + "|" + Math.Round(w.H, 2));
            }
            windows.Sort(StringComparer.Ordinal);
            return _json.Serialize(overlay) + string.Join("\n", windows);
        }

        private static string CleanName(string name)
        {
            name = (name ?? "").Trim();
            return name.Length > MaxProfileName ? name.Substring(0, MaxProfileName).Trim() : name;
        }

        // Must not throw: LoadConfig would skip the rest, and the next save would lose it.
        private void LoadProfiles(Dictionary<string, object> root)
        {
            object value;
            ArrayList list = root.TryGetValue("widgetProfiles", out value) ? value as ArrayList : null;
            if (list == null) return;
            foreach (object o in list)
            {
                Dictionary<string, object> p = o as Dictionary<string, object>;
                object name, overlay, windows;
                if (p == null || !p.TryGetValue("name", out name) || !p.TryGetValue("overlay", out overlay) || !p.TryGetValue("windows", out windows)) continue;
                if (CleanName(name as string).Length == 0 || !(overlay is Dictionary<string, object>) || !(windows is ArrayList) || FindProfile((string)name) != null) continue;
                p["name"] = CleanName((string)name);
                p["windows"] = Copy(PinnedToConfig(ReadPinned((ArrayList)windows)));
                WidgetProfiles.Add(p);
            }
        }
    }

    internal sealed partial class WindowWidgetManager
    {
        /// <summary>Pins exactly these windows: others are released and minimized, missing apps are started.</summary>
        public void SetPinned(List<PinnedWindowConfig> wanted)
        {
            foreach (PinnedWindowConfig old in _store.PinnedWindows.ToArray())
            {
                if (!wanted.Exists(delegate(PinnedWindowConfig w) { return string.Equals(w.Id, old.Id, StringComparison.OrdinalIgnoreCase); })) UnpinWindow(old.Id, true);
            }
            foreach (PinnedWindowConfig w in wanted)
            {
                _lastManualClose.Remove(w.Id);
                PinnedWindowConfig known = FindConfig(w.Id);
                if (known == null) { _store.PinnedWindows.Add(w); continue; }
                known.Monitor = w.Monitor;
                known.X = w.X; known.Y = w.Y; known.W = w.W; known.H = w.H;
                known.AutoLaunch = w.AutoLaunch;
                Rectangle place = ToScreenRect(MonitorLayout.Current(), known);
                if (_active.ContainsKey(w.Id)) UpdateWindowSlot(w.Id, place);
            }
            _store.SaveConfig();
            OnDesktopFocusDetected();
        }
    }

    internal sealed partial class ManagerForm
    {
        private void UseWidgetProfile(string name)
        {
            List<PinnedWindowConfig> windows = _store.UseProfile(name);
            if (windows == null) return;
            if (!_host.ManuallyPaused) _watcher.PulseLiveEdit(3500);
            _host.SendOverlayConfig(_store.Overlay);
            SyncTelemetryState();
            _winWidgets.SetPinned(windows);
            _host.SendProfiles();       // again, now that the app windows fit the profile too
            PushFullState();
        }

        private void PushProfiles()
        {
            _host.SendProfiles();
            if (_uiWeb == null) return;
            Dictionary<string, object> msg = new Dictionary<string, object>();
            msg["type"] = "widgetProfiles";
            msg["data"] = _store.DescribeProfiles();
            _uiWeb.PostWebMessageAsJson(_json.Serialize(msg));
        }
    }
}
