using System;
using System.Collections.Generic;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;

namespace Arkuzo
{
    internal sealed partial class WallpaperHost
    {
        private readonly MusicSession _music = new MusicSession();
        private readonly Timer _musicInput = new Timer { Interval = 30 };
        private MonitorSurface _musicSurface;
        private bool _hovering, _tracking, _readingMusic, _down, _escape, _space, _expanded, _full;
        private int _lastMusicPoll, _lastClick, _lastRead;
        private Point _lastPoint;
        private Rectangle _card;
        private string _lastSong;

        [DllImport("user32.dll")] private static extern short GetAsyncKeyState(int key);
        [DllImport("user32.dll")] private static extern IntPtr WindowFromPoint(Point point);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetClassName(IntPtr hwnd, StringBuilder name, int size);
        [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();

        private static bool DesktopWindow(IntPtr hwnd)
        {
            var name = new StringBuilder(64);
            GetClassName(hwnd, name, name.Capacity);
            string c = name.ToString();
            return c == "SysListView32" || c == "SHELLDLL_DefView" || c == "WorkerW" || c == "Progman";
        }

        private bool MusicEnabled(MonitorSurface s)
        {
            object enabled;
            return !_disposed && !s.Disposed && !s.Paused && _store.Overlay.TryGetValue("showMusic", out enabled)
                && Convert.ToBoolean(enabled) && GetWidgetSurface("music") == s;
        }

        // Explorer owns the desktop icon layer. Only forward input over the player on the desktop.
        private void MusicInputTick(object sender, EventArgs args)
        {
            var s = _musicSurface;
            if (!MusicEnabled(s) || unchecked(Environment.TickCount - _lastMusicPoll) > 3000)
            {
                _musicInput.Stop();
                return;
            }
            Point point = Cursor.Position;
            bool down = (GetAsyncKeyState(1) & 0x8000) != 0;
            bool pressed = down && !_down, released = !down && _down;
            _down = down;
            if ((_expanded || _full) && DesktopWindow(GetForegroundWindow()))
            {
                bool escape = GetAsyncKeyState(27) < 0, space = _full && GetAsyncKeyState(32) < 0;
                if ((escape && !_escape) || (space && !_space))
                {
                    _lastClick = Environment.TickCount;
                    PostToSurface(s, new { type = "musicKey", key = escape ? "Escape" : " " });
                }
                _escape = escape;
                _space = space;
            }
            if (!pressed && !released && point == _lastPoint) return;
            _lastPoint = point;
            Rectangle mini;
            bool inside = _full || (_expanded && _card.Contains(point)) ||
                (LatestWidgetBounds.TryGetValue("music", out mini) && mini.Contains(point));
            if (!inside && _hovering) PostToSurface(s, new { type = "musicLeave" });
            _hovering = inside;
            if (pressed) _tracking = inside;
            if (!inside && !_tracking)
            {
                if (pressed && _expanded && DesktopWindow(WindowFromPoint(point)))
                    PostToSurface(s, new { type = "musicDismiss" });
                return;
            }
            if (released) _tracking = false;
            if (!s.Bounds.Contains(point) || !DesktopWindow(WindowFromPoint(point)))
            {
                if (released) PostToSurface(s, new { type = "musicCancel" });
                return;
            }
            if (pressed || released) _lastClick = Environment.TickCount;
            PostToSurface(s, new { type = "musicPointer", x = point.X - s.Bounds.X, y = point.Y - s.Bounds.Y,
                phase = pressed ? "down" : released ? "up" : "move" });
        }

        private async void HandleMusic(MonitorSurface s, string type, Dictionary<string, object> msg)
        {
            try
            {
                if (!MusicEnabled(s)) return;
                int now = Environment.TickCount;
                if (type == "musicCommand")
                {
                    if (_musicSurface != s || _lastClick == 0 || unchecked((uint)(now - _lastClick)) > 700) return;
                    _lastClick = 0;
                    await _music.Command(Convert.ToString(msg["action"]), Convert.ToDouble(msg["seconds"]));
                    return;
                }
                _musicSurface = s;
                _lastMusicPoll = now;
                _full = Convert.ToBoolean(msg["full"]);
                _expanded = Convert.ToBoolean(msg["expanded"]);
                _card = new Rectangle(s.Bounds.Left + Convert.ToInt32(msg["x"]), s.Bounds.Top + Convert.ToInt32(msg["y"]),
                    Convert.ToInt32(msg["w"]), Convert.ToInt32(msg["h"]));
                if (!_musicInput.Enabled)
                {
                    _musicInput.Tick -= MusicInputTick;
                    _musicInput.Tick += MusicInputTick;
                    _musicInput.Start();
                }
                if (_readingMusic || unchecked((uint)(now - _lastRead)) < 400) return;
                _lastRead = now;
                _readingMusic = true;
                try
                {
                    _music.KnownCover = Convert.ToInt32(msg["knownCover"]);
                    var media = await _music.Read();
                    if (!MusicEnabled(s)) return;
                    bool request = Convert.ToBoolean(msg["lyrics"]);
                    object lines = request ? _music.ReadLyrics(_music.SongKey != _lastSong) : null;
                    _lastSong = request ? _music.SongKey : null;
                    PostToSurface(s, new { type = "musicState", media, lines });
                }
                finally { _readingMusic = false; }
            }
            catch (Exception ex) { System.Diagnostics.Debug.WriteLine(ex.Message); }
        }
    }
}
