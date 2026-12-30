using System;
using System.Collections.Generic;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

namespace Arkuzo
{
    // Clicks, drags and the wheel for added widgets with "interactive": true. The wallpaper lies behind the desktop, so Windows gives the mouse
    // to Explorer. A slow look at the pointer costs nothing; only while it is over such a widget does MouseCatcher take the button and the wheel.
    // They reach the page as real browser input, so :hover, sliders, scrolling and pointer capture work as in any page.
    // shortcut: a desktop icon that lies on such a widget cannot be clicked, needs a hit test on Explorer's list to tell them apart.
    internal sealed partial class WallpaperHost
    {
        private sealed class PointerEvent
        {
            public MonitorSurface Surface;
            public string Type;
            public Point At;
            public int Wheel, Sideways, Clicks;
            public bool Held;
        }

        private readonly System.Windows.Forms.Timer _widgetInput = new System.Windows.Forms.Timer();
        private readonly List<PointerEvent> _pointerQueue = new List<PointerEvent>();
        private MouseCatcher _catcher;
        private MonitorSurface _pointerSurface;      // the display whose widget has the mouse
        private bool _pointerDown, _pointerBusy;
        private int _pressTime, _pressCount, _touchTime;
        private string _pressKey;       // the widget that was pressed and has not made use of it yet
        private WidgetEditor _editor;
        private readonly System.Windows.Forms.Timer _calendarTimer = new System.Windows.Forms.Timer { Interval = 60000 };
        private Point _pressAt, _lastAt;
        private Rectangle _pressBox;
        private readonly Dictionary<string, Rectangle> _widgetPages = new Dictionary<string, Rectangle>();      // where the page of an added widget is, without its card

        private static bool TakesInput(MonitorSurface s) { return s != null && !s.Disposed && !s.Paused && s.WebView != null; }

        private List<Rectangle> InteractiveBoxes(MonitorSurface only)
        {
            List<Rectangle> boxes = new List<Rectangle>();
            if (_disposed) return boxes;
            foreach (OwnWidget w in _store.OwnWidgets)
            {
                Rectangle box;
                if (!w.Interactive || !_store.IsWidgetOn(w.Key)) continue;
                MonitorSurface s = GetWidgetSurface(w.Key);
                if (TakesInput(s) && (only == null || only == s) && LatestWidgetBounds.ContainsKey(w.Key) && _widgetPages.TryGetValue(w.Key, out box)) boxes.Add(Rectangle.Intersect(box, s.Bounds));
            }
            return boxes;
        }

        private void SyncWidgetInput()
        {
            SyncCalendars();
            if (_widgetInput.Enabled || _disposed || !_store.OwnWidgets.Exists(delegate(OwnWidget w) { return w.Interactive && _store.IsWidgetOn(w.Key) && TakesInput(GetWidgetSurface(w.Key)); })) return;
            _widgetInput.Tick -= WidgetInputTick;
            _widgetInput.Tick += WidgetInputTick;
            _widgetInput.Interval = 100;
            _widgetInput.Start();
        }

        private void WidgetInputTick(object sender, EventArgs args)
        {
            if (!_store.OwnWidgets.Exists(delegate(OwnWidget w) { return w.Interactive && _store.IsWidgetOn(w.Key) && TakesInput(GetWidgetSurface(w.Key)); }))
            {
                _widgetInput.Stop();
                LeaveWidget();
                return;
            }
            Point at = Cursor.Position;
            if (_pointerDown && TakesInput(_pointerSurface)) return;      // a drag may leave the widget
            if (WidgetSurfaceAt(at) == null) { LeaveWidget(); return; }
            Rectangle[] boxes = InteractiveBoxes(null).ToArray();
            if (_catcher == null) _catcher = new MouseCatcher(_marshalForm, boxes, DesktopAt, OnWidgetMouse);
            else _catcher.Boxes = boxes;
        }

        private static bool DesktopAt(Point at) { return DesktopWindow(WindowFromPoint(at)); }

        // The display whose interactive widget lies open under the point, or null.
        private MonitorSurface WidgetSurfaceAt(Point at)
        {
            foreach (MonitorSurface s in _surfaces.Values)
            {
                if (!TakesInput(s) || !s.Bounds.Contains(at) || !InteractiveBoxes(s).Exists(delegate(Rectangle b) { return b.Contains(at); })) continue;
                return PlayerCovers(s, at) || !DesktopAt(at) ? null : s;
            }
            return null;
        }

        private void OnWidgetMouse(string type, Point at, int wheel, int sideways)
        {
            if (_disposed || _catcher == null) return;      // on its way when the mouse left
            MonitorSurface s = _pointerDown ? _pointerSurface : WidgetSurfaceAt(at);
            if (!TakesInput(s)) { LeaveWidget(); return; }
            SendPointer(s, type, at, wheel, sideways);
        }

        /// <summary>type: mousePressed, mouseMoved, mouseReleased or mouseWheel. The point is in screen pixels.</summary>
        private void SendPointer(MonitorSurface s, string type, Point at, int wheel, int sideways)
        {
            if (_pointerSurface != s)
            {
                SendLeave();
                _pointerSurface = s;
                if (type != "mouseMoved") SendPointer(s, "mouseMoved", at, 0, 0);      // takes the shield of ui/widget-frame.js away
            }
            _touchTime = Environment.TickCount;
            if (type == "mousePressed")
            {
                if (_editor != null) _editor.Close();      // the press never reaches Windows, so the box would stay
                _pressKey = null;
                foreach (KeyValuePair<string, Rectangle> page in _widgetPages) if (page.Value.Contains(at) && _store.IsWidgetOn(page.Key) && GetWidgetSurface(page.Key) == s) _pressKey = page.Key;
                bool again = unchecked((uint)(Environment.TickCount - _pressTime)) <= SystemInformation.DoubleClickTime && Math.Abs(at.X - _pressAt.X) < 5 && Math.Abs(at.Y - _pressAt.Y) < 5;
                _pressCount = again ? _pressCount + 1 : 1;
                _pressTime = Environment.TickCount;
                _pressAt = at;
                _pressBox = InteractiveBoxes(s).Find(delegate(Rectangle b) { return b.Contains(at); });
                _pointerDown = true;
            }
            // Input sent this way goes to whatever lies under it, so a drag stops at the edge of its widget or the rest would go to the theme.
            if (_pointerDown && _pressBox.Width > 2) at = new Point(Math.Max(_pressBox.Left + 1, Math.Min(_pressBox.Right - 2, at.X)), Math.Max(_pressBox.Top + 1, Math.Min(_pressBox.Bottom - 2, at.Y)));
            _lastAt = at;
            QueuePointer(s, type, at, wheel, sideways);
            if (type == "mouseReleased") _pointerDown = false;
        }

        private void QueuePointer(MonitorSurface s, string type, Point at, int wheel, int sideways)
        {
            PointerEvent last = _pointerQueue.Count > 0 ? _pointerQueue[_pointerQueue.Count - 1] : null;
            // A slow page gets the newest place and the whole way of the wheel. Presses and releases are never left out.
            if (last != null && last.Surface == s && last.Type == type && last.Held == _pointerDown && (type == "mouseMoved" || type == "mouseWheel"))
            {
                last.At = at;
                last.Wheel += wheel;
                last.Sideways += sideways;
            }
            else _pointerQueue.Add(new PointerEvent { Surface = s, Type = type, At = at, Wheel = wheel, Sideways = sideways, Held = _pointerDown && type != "mouseReleased", Clicks = type == "mousePressed" || type == "mouseReleased" ? _pressCount : 0 });
            if (!_pointerBusy) PumpPointer();
        }

        private async void PumpPointer()
        {
            _pointerBusy = true;
            while (_pointerQueue.Count > 0 && !_disposed)
            {
                PointerEvent e = _pointerQueue[0];
                _pointerQueue.RemoveAt(0);
                if (e.Surface.Disposed || e.Surface.WebView == null) continue;
                double dpr = e.Surface.PixelRatio;
                Dictionary<string, object> p = new Dictionary<string, object>
                {
                    { "type", e.Type }, { "x", (e.At.X - e.Surface.Bounds.X) / dpr }, { "y", (e.At.Y - e.Surface.Bounds.Y) / dpr },
                    { "button", e.Held || e.Type == "mouseReleased" ? "left" : "none" }, { "buttons", e.Held ? 1 : 0 }, { "clickCount", e.Clicks }, { "pointerType", "mouse" }
                };
                // One notch is 120 for Windows and 100 pixels in a page.
                if (e.Type == "mouseWheel") { p["deltaX"] = e.Sideways / 1.2; p["deltaY"] = -e.Wheel / 1.2; }
                try
                {
                    // The answer comes once the page has dealt with it, so moves never pile up. A page that hangs does not hold up the others.
                    Task<string> done = e.Surface.WebView.CallDevToolsProtocolMethodAsync("Input.dispatchMouseEvent", _json.Serialize(p));
                    if (await Task.WhenAny(done, Task.Delay(1000)) == done) await done;
                }
                catch (Exception ex) { Log.Write("Mouse for a widget", ex); }
            }
            _pointerBusy = false;
        }

        private async void SendLeave()
        {
            MonitorSurface s = _pointerSurface;
            if (s == null) return;
            if (_pointerDown) SendPointer(s, "mouseReleased", _pressBox.Location, 0, 0);
            _pointerSurface = null;
            PostToSurface(s, new { type = "ownPointerLeft" });
            // The page puts its shield up; the same place once more makes the browser notice.
            await Task.Delay(60);
            if (_pointerSurface == null && TakesInput(s)) QueuePointer(s, "mouseMoved", _lastAt, 0, 0);
        }

        private void LeaveWidget()
        {
            if (_catcher != null) _catcher.Dispose();
            _catcher = null;
            SendLeave();
            _pointerDown = false;
        }

        // Reaching out of its page is something a widget may do once for every press the user made on it, never by itself.
        // These messages come through the page of the theme, which could make them up: all it gets is what such a press allows.
        private OwnWidget PressedWidget(MonitorSurface s, Dictionary<string, object> msg)
        {
            OwnWidget w = _store.FindOwnWidget(Convert.ToString(msg["key"]));
            if (w == null || _pressKey != w.Key || !TakesInput(s) || GetWidgetSurface(w.Key) != s || unchecked((uint)(Environment.TickCount - _touchTime)) > 1500) return null;
            _pressKey = null;
            return w;
        }

        private void OpenFromWidget(MonitorSurface s, Dictionary<string, object> msg)
        {
            OwnWidget w = PressedWidget(s, msg);
            if (w != null) _store.OpenApp(w, Convert.ToString(msg["id"]));
        }

        private void EditInWidget(MonitorSurface s, Dictionary<string, object> msg)
        {
            Dictionary<string, object> field = msg["field"] as Dictionary<string, object>;
            OwnWidget w = field == null ? null : PressedWidget(s, msg);
            Rectangle page;
            if (w == null || !_widgetPages.TryGetValue(w.Key, out page)) return;
            double left = Share(field, "left"), top = Share(field, "top"), wide = Share(field, "width"), high = Share(field, "height"), across = WallpaperStore.ToDouble(field["page"], 0);
            Rectangle place = Rectangle.Intersect(page, new Rectangle(page.X + (int)Math.Round(left * page.Width), page.Y + (int)Math.Round(top * page.Height), (int)Math.Round(wide * page.Width), (int)Math.Round(high * page.Height)));
            if (place.Width < 8 || place.Height < 6 || !(across > 0)) return;
            if (_editor != null) _editor.Close();
            string key = w.Key;
            WidgetEditor editor = new WidgetEditor(key, place, field, page.Width / across, delegate(string text, bool done)
            {
                if (!s.Disposed) PostToSurface(s, new { type = "ownWidgetText", key = key, text = text, done = done });
            });
            editor.FormClosed += delegate { if (_editor == editor) _editor = null; editor.Dispose(); };
            _editor = editor;
            editor.Show();
        }

        private static double Share(Dictionary<string, object> field, string name)
        {
            object v;
            double n = WallpaperStore.ToDouble(field.TryGetValue(name, out v) ? v : null, 0);
            return n >= 0 && n <= 1 ? n : 0;
        }

        /// <summary>Something about the connected calendars is different: for the Widgets page.</summary>
        public Action CalendarsChanged;

        private List<WidgetCalendar> ShownCalendars()
        {
            List<WidgetCalendar> list = new List<WidgetCalendar>();
            if (!_disposed) foreach (OwnWidget w in _store.OwnWidgets) if (w.Calendar && _store.IsWidgetOn(w.Key) && TakesInput(GetWidgetSurface(w.Key))) list.AddRange(_store.RightsOf(w).Calendars);
            return list;
        }

        // Looks once a minute whether a calendar is due, and only while one can be seen.
        private void SyncCalendars()
        {
            if (_calendarTimer.Enabled || ShownCalendars().Count == 0) return;
            _calendarTimer.Tick -= CalendarTick;
            _calendarTimer.Tick += CalendarTick;
            _calendarTimer.Start();
            RefreshCalendars(false);
        }

        private void CalendarTick(object sender, EventArgs e)
        {
            if (ShownCalendars().Count == 0) _calendarTimer.Stop();
            else RefreshCalendars(false);
        }

        public async void RefreshCalendars(bool now)
        {
            try
            {
                if (!await CalendarFeed.Refresh(ShownCalendars(), now) || _disposed) return;
                _store.SaveRights();
                SendOverlayConfig(_store.Overlay);
                if (CalendarsChanged != null) CalendarsChanged();
            }
            catch (Exception ex) { Log.Write("Calendars", ex.GetType().Name); }
        }

        private void SaveOwnWidget(MonitorSurface s, Dictionary<string, object> msg)
        {
            OwnWidget w = _store.FindOwnWidget(Convert.ToString(msg["key"]));
            if (w != null && _store.IsWidgetOn(w.Key) && GetWidgetSurface(w.Key) == s) _store.SaveWidgetData(w, Convert.ToString(msg["json"]));
        }
    }

    /// <summary>Takes the left button and the wheel inside some boxes away from Explorer, which would draw its selection frame.
    /// Has a thread of its own: Windows holds every mouse move back until the hook has answered.</summary>
    internal sealed class MouseCatcher : IDisposable
    {
        private const int WM_QUIT = 0x12, WM_MOUSEMOVE = 0x200, WM_LBUTTONDOWN = 0x201, WM_LBUTTONUP = 0x202, WM_MOUSEWHEEL = 0x20A, WM_MOUSEHWHEEL = 0x20E;

        [StructLayout(LayoutKind.Sequential)]
        private struct HookData { public Point At; public int Data, Flags, Time; public IntPtr Extra; }

        [StructLayout(LayoutKind.Sequential)]
        private struct Message { public IntPtr Window; public uint Id; public IntPtr W, L; public uint Time; public Point At; }

        private delegate IntPtr HookProc(int code, IntPtr message, IntPtr data);

        [DllImport("user32.dll", SetLastError = true)] private static extern IntPtr SetWindowsHookEx(int kind, HookProc proc, IntPtr module, uint thread);
        [DllImport("user32.dll")] private static extern bool UnhookWindowsHookEx(IntPtr hook);
        [DllImport("user32.dll")] private static extern IntPtr CallNextHookEx(IntPtr hook, int code, IntPtr message, IntPtr data);
        [DllImport("user32.dll")] private static extern int GetMessage(out Message m, IntPtr window, uint first, uint last);
        [DllImport("user32.dll")] private static extern bool PeekMessage(out Message m, IntPtr window, uint first, uint last, uint remove);
        [DllImport("user32.dll")] private static extern bool PostThreadMessage(uint thread, uint message, IntPtr w, IntPtr l);
        [DllImport("kernel32.dll")] private static extern uint GetCurrentThreadId();
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] private static extern IntPtr GetModuleHandle(string name);

        private readonly Control _ui;
        private readonly Func<Point, bool> _free;
        private readonly Action<string, Point, int, int> _tell;
        private readonly HookProc _proc;          // kept, or the garbage collector takes it from Windows
        private readonly ManualResetEvent _ready = new ManualResetEvent(false);
        private volatile Rectangle[] _boxes;
        private uint _thread;
        private bool _down;                       // hook thread only
        private readonly object _moveLock = new object();
        private Point _moved;
        private bool _moveSent;

        public bool Works { get; private set; }
        public Rectangle[] Boxes { set { _boxes = value; } }

        public MouseCatcher(Control ui, Rectangle[] boxes, Func<Point, bool> free, Action<string, Point, int, int> tell)
        {
            _ui = ui;
            _boxes = boxes;
            _free = free;
            _tell = tell;
            _proc = OnHook;
            Thread t = new Thread(Run) { IsBackground = true, Name = "Mouse on widgets" };
            t.Start();
            _ready.WaitOne();
        }

        private void Run()
        {
            Message m;
            PeekMessage(out m, IntPtr.Zero, 0, 0, 0);      // makes the queue that Dispose posts to
            _thread = GetCurrentThreadId();
            IntPtr hook = SetWindowsHookEx(14, _proc, GetModuleHandle(null), 0);
            Works = hook != IntPtr.Zero;
            if (!Works) Log.Write("Mouse on widgets", new System.ComponentModel.Win32Exception());
            _ready.Set();
            if (!Works) return;
            while (GetMessage(out m, IntPtr.Zero, 0, 0) > 0) { }
            UnhookWindowsHookEx(hook);
        }

        public void Dispose() { PostThreadMessage(_thread, WM_QUIT, IntPtr.Zero, IntPtr.Zero); }

        private IntPtr OnHook(int code, IntPtr message, IntPtr data)
        {
            if (code >= 0)
            {
                HookData d = (HookData)Marshal.PtrToStructure(data, typeof(HookData));
                if (Handle((int)message, d.At, d.Data >> 16)) return new IntPtr(1);
            }
            return CallNextHookEx(IntPtr.Zero, code, message, data);
        }

        /// <summary>True when Explorer must not get it.</summary>
        internal bool Handle(int message, Point at, int turn)
        {
            if (message == WM_MOUSEMOVE)
            {
                // A mouse can report 8000 times a second. The page only ever needs the newest place.
                lock (_moveLock)
                {
                    _moved = at;
                    if (_moveSent) return false;
                    _moveSent = true;
                }
                Post(delegate
                {
                    Point now;
                    lock (_moveLock) { now = _moved; _moveSent = false; }
                    _tell("mouseMoved", now, 0, 0);
                });
                return false;
            }
            if (message == WM_LBUTTONDOWN && _down)
            {
                // Its release got lost, as when Windows asks for administrator rights in the middle of a drag.
                _down = false;
                Post(delegate { _tell("mouseReleased", at, 0, 0); });
            }
            if (message == WM_LBUTTONUP)
            {
                if (!_down) return false;
                _down = false;
                Post(delegate { _tell("mouseReleased", at, 0, 0); });
                return true;
            }
            bool wheel = message == WM_MOUSEWHEEL || message == WM_MOUSEHWHEEL;
            if ((message != WM_LBUTTONDOWN && !wheel) || !Array.Exists(_boxes, delegate(Rectangle b) { return b.Contains(at); }) || !_free(at)) return false;
            if (wheel) Post(delegate { _tell("mouseWheel", at, message == WM_MOUSEWHEEL ? turn : 0, message == WM_MOUSEHWHEEL ? turn : 0); });
            else
            {
                _down = true;
                Post(delegate { _tell("mousePressed", at, 0, 0); });
            }
            return true;
        }

        private void Post(Action action)
        {
            try { _ui.BeginInvoke(action); }
            catch (InvalidOperationException) { }      // Arkuzo is closing
        }
    }
}
