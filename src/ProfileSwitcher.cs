using System;
using System.Collections.Generic;
using System.Drawing;
using System.Windows.Forms;

namespace Arkuzo
{
    /// <summary>The widget that switches between widget profiles: its list, and the clicks on it.</summary>
    internal sealed partial class WallpaperHost
    {
        private readonly Timer _profileInput = new Timer();
        private bool _profileHover, _profileDown, _profilePressed;
        private int _profileClick;
        private Point _profilePoint;

        public event Action<string> ProfilePicked;

        /// <summary>Sends the names again after a profile was saved, renamed, deleted or used.</summary>
        public void SendProfiles()
        {
            if (!_store.IsWidgetOn("profiles")) return;
            PostToSurface(GetWidgetSurface("profiles"), new { type = "overlay", data = new { profiles = ProfileNames() } });
            SyncProfileInput();
        }

        private List<object> ProfileNames()
        {
            List<object> names = new List<object>();
            foreach (Dictionary<string, object> p in _store.DescribeProfiles()) names.Add(new { name = p["name"], current = p["current"] });
            return names;
        }

        private bool TakesProfileClicks(MonitorSurface s)
        {
            return !_disposed && s != null && !s.Disposed && !s.Paused && _store.IsWidgetOn("profiles") && _store.WidgetProfiles.Count > 0;
        }

        private void SyncProfileInput()
        {
            if (_profileInput.Enabled || !TakesProfileClicks(GetWidgetSurface("profiles"))) return;
            _profileInput.Tick -= ProfileInputTick;
            _profileInput.Tick += ProfileInputTick;
            _profileInput.Interval = 100;
            _profileInput.Start();
        }

        private bool PlayerCovers(MonitorSurface s, Point point)
        {
            return _musicInput.Enabled && _musicSurface == s && (_full || (_expanded && _card.Contains(point)));
        }

        // Explorer owns the desktop, as with the music player. The mouse is only read closely while it is over the widget.
        private void ProfileInputTick(object sender, EventArgs args)
        {
            MonitorSurface s = GetWidgetSurface("profiles");
            if (!TakesProfileClicks(s))
            {
                _profileInput.Stop();
                return;
            }
            Point point = Cursor.Position;
            bool down = GetAsyncKeyState(1) < 0, pressed = down && !_profileDown, released = !down && _profileDown;
            _profileDown = down;
            Rectangle box;
            bool inside = !PlayerCovers(s, point) && LatestWidgetBounds.TryGetValue("profiles", out box) && box.Contains(point) && DesktopWindow(WindowFromPoint(point));
            if (inside != _profileHover)
            {
                _profileHover = inside;
                _profileInput.Interval = inside ? 30 : 100;
                if (!inside) PostToSurface(s, new { type = "profilePointer", x = -1, y = -1 });
            }
            if (pressed) _profilePressed = inside;
            if (!inside) return;
            bool click = released && _profilePressed;
            if (!click && point == _profilePoint) return;
            _profilePoint = point;
            if (click) _profileClick = Environment.TickCount;
            PostToSurface(s, new { type = "profilePointer", x = point.X - s.Bounds.X, y = point.Y - s.Bounds.Y, click });
        }

        // The page of an imported theme can send messages too, so a name only counts right after a real click on the widget.
        private void PickProfile(MonitorSurface s, string name)
        {
            if (s != GetWidgetSurface("profiles") || !TakesProfileClicks(s) || _profileClick == 0
                || unchecked((uint)(Environment.TickCount - _profileClick)) > 700) return;
            _profileClick = 0;
            if (ProfilePicked != null) ProfilePicked(name);
        }
    }
}
