using System;
using System.Collections.Generic;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace Arkuzo
{
    /// <summary>A real text box that lies over the text field of a widget while someone types in it. The wallpaper never has the keyboard,
    /// and catching the keys of the whole PC for it would be the wrong way to get them.</summary>
    internal sealed class WidgetEditor : Form
    {
        private const int EM_SETMARGINS = 0xD3, EM_LINESCROLL = 0xB6, EM_SETRECT = 0xB3;

        [StructLayout(LayoutKind.Sequential)] private struct Box { public int Left, Top, Right, Bottom; }

        [DllImport("user32.dll")] private static extern IntPtr SendMessage(IntPtr window, int message, IntPtr w, IntPtr l);
        [DllImport("user32.dll")] private static extern IntPtr SendMessage(IntPtr window, int message, IntPtr w, ref Box l);
        [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] private static extern bool SetForegroundWindow(IntPtr window);
        [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, IntPtr process);
        [DllImport("user32.dll")] private static extern bool AttachThreadInput(uint from, uint to, bool attach);
        [DllImport("kernel32.dll")] private static extern uint GetCurrentThreadId();

        public readonly string Key;
        private readonly TextBox _text;
        private readonly Action<string, bool> _tell;
        private bool _closing;

        /// <summary>tell gets the text after every change, and once more with true when the box closes.</summary>
        public WidgetEditor(string key, Rectangle place, Dictionary<string, object> field, double zoom, Action<string, bool> tell)
        {
            Key = key;
            _tell = tell;
            bool lines = WallpaperStore.ToBool(Get(field, "lines"), false);
            FormBorderStyle = FormBorderStyle.None;
            AutoScaleMode = AutoScaleMode.None;
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.Manual;
            MinimumSize = new Size(1, 1);
            Bounds = place;
            BackColor = Paint(Get(field, "back"), Color.FromArgb(24, 30, 36));
            float size = (float)Math.Max(8, Math.Min(200, Number(field, "size") * zoom));
            _text = new TextBox
            {
                BorderStyle = BorderStyle.None, Multiline = lines, WordWrap = true, AcceptsReturn = lines, AcceptsTab = false,
                Font = new Font(Installed(Convert.ToString(Get(field, "font"))), size, Number(field, "weight") >= 600 ? FontStyle.Bold : FontStyle.Regular, GraphicsUnit.Pixel),
                BackColor = BackColor, ForeColor = Paint(Get(field, "color"), Color.White), MaxLength = (int)Math.Max(1, Math.Min(32000, Number(field, "max"))),
                Text = Breaks(Convert.ToString(Get(field, "text")), "\r\n")
            };
            _text.Bounds = lines ? ClientRectangle : new Rectangle(0, Math.Max(0, (place.Height - _text.PreferredHeight) / 2), place.Width, _text.PreferredHeight);
            Controls.Add(_text);
            _text.TextChanged += delegate { _tell(Value, false); };
            _text.KeyDown += delegate(object sender, KeyEventArgs e)
            {
                if (e.KeyCode == Keys.Escape || (e.KeyCode == Keys.Enter && (!lines || e.Control))) { e.SuppressKeyPress = true; Close(); }
                else if (e.Control && e.KeyCode == Keys.A) { e.SuppressKeyPress = true; _text.SelectAll(); }
            };
            Point click = new Point((int)(Number(field, "x") * place.Width), (int)(Number(field, "y") * place.Height));
            int above = (int)Math.Round(Number(field, "scroll") * zoom / Math.Max(1, _text.Font.Height));
            Shown += delegate
            {
                SendMessage(_text.Handle, EM_SETMARGINS, new IntPtr(3), IntPtr.Zero);
                Box all = new Box { Right = _text.Width, Bottom = _text.Height };
                if (lines) SendMessage(_text.Handle, EM_SETRECT, IntPtr.Zero, ref all);
                if (above > 0) SendMessage(_text.Handle, EM_LINESCROLL, IntPtr.Zero, new IntPtr(above));
                int at = _text.GetCharIndexFromPosition(click);
                // The answer is the last character, never the place behind it.
                if (at >= _text.TextLength - 1 && _text.TextLength > 0 && click.X > _text.GetPositionFromCharIndex(at).X + size / 3) at = _text.TextLength;
                _text.Select(at, 0);
                TakeKeyboard();
            };
        }

        private string Value { get { return Breaks(_text.Text, "\n"); } }

        protected override CreateParams CreateParams
        {
            get { CreateParams c = base.CreateParams; c.ExStyle |= 0x80; return c; }      // no entry in Alt+Tab
        }

        // The click that led here was kept from Explorer, so Windows may not let this window to the front by itself.
        private void TakeKeyboard()
        {
            Activate();
            IntPtr front = GetForegroundWindow();
            if (front != Handle)
            {
                uint other = GetWindowThreadProcessId(front, IntPtr.Zero), mine = GetCurrentThreadId();
                AttachThreadInput(mine, other, true);
                SetForegroundWindow(Handle);
                AttachThreadInput(mine, other, false);
            }
            _text.Focus();
            if (GetForegroundWindow() != Handle) Log.Write("Typing in a widget", "Windows did not give the text field the keyboard");
        }

        protected override void OnDeactivate(EventArgs e)
        {
            base.OnDeactivate(e);
            // Coming to the front can take it away again for a moment.
            if (!_closing && IsHandleCreated) BeginInvoke(new Action(delegate { if (!_closing && !IsDisposed && GetForegroundWindow() != Handle) Close(); }));
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (!_closing) { _closing = true; _tell(Value, true); }
            base.OnFormClosing(e);
        }

        private static string Breaks(string text, string with) { return text.Replace("\r\n", "\n").Replace("\r", "\n").Replace("\n", with); }

        private static object Get(Dictionary<string, object> d, string key) { object v; return d.TryGetValue(key, out v) ? v : null; }

        private static double Number(Dictionary<string, object> d, string key)
        {
            double n = WallpaperStore.ToDouble(Get(d, key), 0);
            return double.IsNaN(n) || double.IsInfinity(n) ? 0 : n;
        }

        private static Color Paint(object value, Color fallback)
        {
            string s = Convert.ToString(value);
            int rgb;
            return s.Length == 7 && s[0] == '#' && int.TryParse(s.Substring(1), System.Globalization.NumberStyles.HexNumber, null, out rgb) ? Color.FromArgb(255, Color.FromArgb(rgb)) : fallback;
        }

        private static string Installed(string name)
        {
            foreach (FontFamily f in FontFamily.Families) if (string.Equals(f.Name, name, StringComparison.OrdinalIgnoreCase)) return f.Name;
            return "Segoe UI";
        }
    }
}
