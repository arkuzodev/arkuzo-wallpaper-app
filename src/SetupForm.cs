using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

namespace Arkuzo
{
    /// <summary>
    /// The window of the first setup, of a repair and of the moment between two versions. It looks like the app,
    /// but is drawn here: WebView2 and the ui folder are what it still has to fetch.
    /// </summary>
    internal sealed class SetupForm : Form
    {
        // The app's colors for a wallpaper without a tint (style.css).
        private static readonly Color Panel = Grey(0x18), Field = Grey(0x29), FieldHover = Grey(0x38), Well = Grey(0x07);
        private static readonly Color Strong = Grey(0xF0), Soft = Grey(0xC9), Muted = Grey(0x9E), Accent = Grey(0xCA), AccentHover = Grey(0xDE), OnAccent = Grey(0x16);
        private static readonly Color Danger = Color.FromArgb(0xF0, 0x92, 0x8A);

        private const int W = 560, Hero = 200, Side = 28;

        internal static float Zoom;         // the tests look at other display scalings

        private readonly float _k;
        private readonly Image _picture, _logo;
        private readonly Font _title, _text, _small, _strong;
        private readonly Key _primary, _second, _change, _close;
        private readonly TextBox _folder;
        private readonly Tick _tick;
        private readonly System.Windows.Forms.Timer _motion = new System.Windows.Forms.Timer { Interval = 15 };
        private string _heading, _line, _error;
        private bool _wrong;                // _line is an error
        private double _shown;
        private bool _busy;                 // half a removal is worse than a window that stays
        private bool _endless;              // the bar shows that something happens, not how much
        private int _percent = -1;          // -1: no bar
        private Action _onPrimary, _onSecond;

        /// <summary>The Arkuzo.exe to start now, or null when the setup was cancelled.</summary>
        public string Exe { get; private set; }

        public bool Succeeded { get; private set; }

        [DllImport("user32.dll")] private static extern bool ReleaseCapture();
        [DllImport("user32.dll")] private static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);
        [DllImport("dwmapi.dll")] private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);

        private SetupForm(int height)
        {
            using (Graphics g = Graphics.FromHwnd(IntPtr.Zero)) _k = Zoom > 0 ? Zoom : g.DpiX / 96f;
            AutoScaleMode = AutoScaleMode.None;
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(S(W), S(height));
            BackColor = Panel;
            Text = Setup.T("Arkuzo Setup", "Arkuzo einrichten");
            try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
            SetStyle(ControlStyles.OptimizedDoubleBuffer | ControlStyles.AllPaintingInWmPaint | ControlStyles.UserPaint, true);

            _picture = Embedded("setup.jpg");
            _logo = Embedded("setup-logo.png");
            _title = Pick("Segoe UI Variable Display Semib", 24, "Segoe UI Semibold");
            _strong = Pick("Segoe UI Variable Text Semibold", 13, "Segoe UI Semibold");
            _text = Pick("Segoe UI Variable Text", 13, "Segoe UI");
            _small = Pick("Segoe UI Variable Text", 12, "Segoe UI");

            _folder = new TextBox { BorderStyle = BorderStyle.None, BackColor = Well, ForeColor = Strong, Font = _text, Visible = false };
            _folder.AccessibleName = Setup.T("Folder", "Ordner");
            _folder.SetBounds(S(Side + 12), S(308) + (S(36) - _folder.PreferredHeight) / 2, S(W - 2 * Side - 24 - 90), _folder.PreferredHeight);
            _change = new Key(this, 0) { Text = Setup.T("Change", "Ändern"), Visible = false };
            _change.SetBounds(S(W - Side - 4 - 86), S(312), S(86), S(28));
            _change.Click += delegate { Browse(); };
            _primary = new Key(this, 1) { Visible = false };
            _primary.Click += delegate { if (_onPrimary != null) _onPrimary(); };
            _second = new Key(this, 0) { Visible = false };
            _second.Click += delegate { if (_onSecond != null) _onSecond(); };
            _close = new Key(this, 2) { AccessibleName = Setup.T("Close", "Schließen"), TabStop = false };
            _close.SetBounds(S(W - 40), S(8), S(32), S(32));
            _close.Click += delegate { Close(); };
            _tick = new Tick(this) { Text = Setup.T("Also delete my settings and the wallpapers I added", "Auch meine Einstellungen und hinzugefügten Hintergründe löschen"), Visible = false };
            _tick.SetBounds(S(Side - 4), S(302), S(W - 2 * Side + 8), S(32));
            Controls.AddRange(new Control[] { _folder, _change, _tick, _second, _primary, _close });
            FormClosing += delegate(object s, FormClosingEventArgs e) { e.Cancel = _busy && e.CloseReason == CloseReason.UserClosing; };
            _motion.Tick += delegate
            {
                if (_endless) _shown = (_shown + 1.1) % 130;
                else _shown += (_percent - _shown) * .18;
                if (!_endless && Math.Abs(_percent - _shown) < .3) { _shown = _percent; _motion.Stop(); }
                Invalidate(Rectangle.Inflate(Bar(), 3, 3));
            };
        }

        // ---------- What it is used for ----------

        /// <summary>A new Arkuzo.exe. known is the folder of an installation that is already there, or null.</summary>
        public static SetupForm ForNew(string known, string exe)
        {
            SetupForm f = new SetupForm(432);
            if (known != null) f.Known(known, exe);
            else f.Ask(Setup.DefaultFolder, exe, null);
            return f;
        }

        /// <summary>Fetches what is missing beside the program, without a question.</summary>
        public static SetupForm ForRepair(string appDir)
        {
            SetupForm f = new SetupForm(432);
            f.Shown += delegate { f.Repair(appDir); };
            return f;
        }

        public static SetupForm ForUpdate()
        {
            SetupForm f = new SetupForm(328);
            f.Text = "Arkuzo";
            f._close.Visible = false;
            f.Say(Setup.T("Updating Arkuzo", "Arkuzo wird aktualisiert"),
                Setup.T("The new version is being put in place. Arkuzo starts by itself in a moment.", "Die neue Version wird eingesetzt. Arkuzo startet gleich von selbst."), null);
            f._percent = 0;
            f._endless = true;
            return f;
        }

        public static SetupForm ForRemoval(string folder)
        {
            SetupForm f = new SetupForm(432);
            f.Text = Setup.T("Remove Arkuzo", "Arkuzo entfernen");
            f.AskRemoval(folder, null);
            return f;
        }

        private void AskRemoval(string folder, string error)
        {
            Say(Setup.T("Remove Arkuzo?", "Arkuzo entfernen?"), error == null ? Setup.T("This deletes the program from\n", "Das löscht das Programm aus\n") + folder : null, null);
            if (error != null)
            {
                _line = error;
                _wrong = true;
            }
            _tick.Visible = true;
            Buttons(error == null ? Setup.T("Remove", "Entfernen") : Setup.T("Try again", "Nochmal versuchen"), delegate
            {
                bool data = _tick.Checked;
                string left = null;
                Work(Setup.T("Removing Arkuzo", "Arkuzo wird entfernt"), delegate { left = Removal.Remove(folder, data, Progress); }, delegate
                {
                    Free();
                    Say(Setup.T("Arkuzo is removed", "Arkuzo ist entfernt"), left != null
                        ? Setup.T("Files that are not from Arkuzo are still in\n", "Dateien, die nicht von Arkuzo sind, liegen noch in\n") + left
                        : data ? null : Setup.T("Your settings are kept in case you come back.", "Deine Einstellungen bleiben erhalten, falls du zurückkommst."), null);
                    Buttons(Setup.T("Close", "Schließen"), Close, null, null);
                }, delegate(string problem) { Free(); AskRemoval(folder, problem); });
                _busy = true;
                _line = null;
                _close.Visible = false;
                Buttons(null, null, null, null);
            }, Setup.T("Cancel", "Abbrechen"), Close);
        }

        private void Free()
        {
            _busy = false;
            _close.Visible = true;
        }

        /// <summary>Shows the update window on a thread of its own while the caller works. Dispose closes it.</summary>
        public static IDisposable WhileUpdating()
        {
            return new Background();
        }

        private void Known(string folder, string exe)
        {
            Say(Setup.T("Arkuzo is already installed", "Arkuzo ist schon installiert"), folder, null);
            Buttons(Setup.T("Open Arkuzo", "Arkuzo öffnen"), delegate { Finish(Path.Combine(folder, "Arkuzo.exe")); },
                Setup.T("Install in another folder", "In anderen Ordner installieren"), delegate { Ask(Setup.DefaultFolder, exe, null); });
        }

        private void Ask(string folder, string exe, string error)
        {
            Say(Setup.T("Install Arkuzo", "Arkuzo installieren"),
                Setup.T("Living wallpapers and widgets for your desktop.", "Lebendige Hintergründe und Widgets für deinen Desktop."), error);
            _folder.Text = folder;
            _folder.Visible = _change.Visible = true;
            Buttons(error == null ? Setup.T("Install", "Installieren") : Setup.T("Try again", "Nochmal versuchen"), delegate { Install(exe); }, Setup.T("Cancel", "Abbrechen"), Close);
        }

        private void Install(string exe)
        {
            string folder;
            try { folder = Setup.FolderFor(_folder.Text); }
            catch (Exception)
            {
                Ask(_folder.Text, exe, Setup.T("This is not a folder. Example: C:\\Apps\\Arkuzo", "Das ist kein Ordner. Beispiel: C:\\Apps\\Arkuzo"));
                return;
            }
            Work(Setup.T("Installing Arkuzo", "Arkuzo wird installiert"), delegate { Setup.Install(folder, exe, Progress); },
                delegate { Finish(Path.Combine(folder, "Arkuzo.exe")); }, delegate(string problem) { Ask(folder, exe, problem); });
        }

        private void Repair(string appDir)
        {
            Work(Setup.T("Completing Arkuzo", "Arkuzo wird vervollständigt"), delegate { Bootstrap.DownloadAndExtract(appDir, Progress); }, delegate { Finish(null); }, delegate(string problem)
            {
                Say(Setup.T("Some files are missing", "Es fehlen Dateien"), Setup.T("Arkuzo could not download them.", "Arkuzo konnte sie nicht herunterladen."), problem);
                Buttons(Setup.T("Try again", "Nochmal versuchen"), delegate { Repair(appDir); }, Setup.T("Close", "Schließen"), Close);
            });
        }

        private void Work(string heading, Action job, Action done, Action<string> failed)
        {
            Say(heading, Setup.T("Connecting...", "Verbinde..."), null);
            _percent = 0;
            _shown = 0;
            Buttons(null, null, Setup.T("Cancel", "Abbrechen"), Close);
            ThreadPool.QueueUserWorkItem(delegate
            {
                string problem = null;
                try { job(); }
                catch (Exception ex)
                {
                    Log.Write("Setup", ex);
                    problem = ex.Message;
                }
                Later(delegate { if (problem == null) done(); else failed(problem); });
            });
        }

        private void Progress(string status, int percent)
        {
            Later(delegate
            {
                _line = status;
                _percent = Math.Max(0, Math.Min(100, percent));
                _motion.Start();
                Invalidate();
            });
        }

        // The window may be closed while the download still runs.
        private void Later(Action action)
        {
            try { BeginInvoke(action); }
            catch (InvalidOperationException) { }
        }

        private void Finish(string exe)
        {
            Exe = exe;
            Succeeded = true;
            Close();
        }

        private void Browse()
        {
            using (FolderBrowserDialog dialog = new FolderBrowserDialog())
            {
                dialog.Description = Setup.T("Where should Arkuzo be installed?", "Wo soll Arkuzo installiert werden?");
                if (dialog.ShowDialog(this) != DialogResult.OK) return;
                try { _folder.Text = Setup.FolderFor(dialog.SelectedPath); }
                catch (Exception) { _folder.Text = dialog.SelectedPath; }       // Install says what is wrong with it
            }
        }

        // ---------- Look ----------

        private static Color Grey(int v) { return Color.FromArgb(v, v, v); }

        private int S(double v) { return (int)Math.Round(v * _k); }

        private Rectangle Box(double x, double y, double w, double h) { return new Rectangle(S(x), S(y), S(w), S(h)); }

        private Rectangle Bar() { return Box(Side, 292, W - 2 * Side, 6); }

        private Font Pick(string name, float size, string fallback)
        {
            Font f = new Font(name, size * _k, FontStyle.Regular, GraphicsUnit.Pixel);
            if (f.Name == name) return f;
            f.Dispose();
            return new Font(fallback, size * _k, FontStyle.Regular, GraphicsUnit.Pixel);
        }

        private static Image Embedded(string name)
        {
            Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream(name);
            return s != null ? Image.FromStream(s) : null;
        }

        private void Say(string heading, string line, string error)
        {
            _heading = heading;
            _line = line;
            _error = error;
            _percent = -1;
            _motion.Stop();
            _wrong = false;
            _folder.Visible = _change.Visible = _tick.Visible = false;
            Invalidate();
        }

        private void Buttons(string primary, Action onPrimary, string second, Action onSecond)
        {
            int right = S(W - Side), y = ClientSize.Height - S(24 + 34);
            foreach (Key key in new Key[] { _primary, _second })
            {
                string text = key == _primary ? primary : second;
                key.Visible = text != null;
                if (text == null) continue;
                key.Text = text;
                key.Size = new Size(TextRenderer.MeasureText(text, key.Font).Width + S(28), S(34));
                key.Location = new Point(right - key.Width, y);
                right = key.Left - S(8);
            }
            _onPrimary = onPrimary;
            _onSecond = onSecond;
            AcceptButton = primary != null ? _primary : null;
            CancelButton = _second;
            ActiveControl = primary != null ? _primary : _second;
        }

        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams p = base.CreateParams;
                p.ClassStyle |= 0x20000;        // CS_DROPSHADOW, for Windows 10
                p.Style |= 0x20000;             // WS_MINIMIZEBOX: the taskbar button minimizes it
                return p;
            }
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            int round = 2;
            try { DwmSetWindowAttribute(Handle, 33, ref round, 4); } catch { }      // rounded corners, Windows 11
        }

        protected override void OnMouseDown(MouseEventArgs e)
        {
            base.OnMouseDown(e);
            if (e.Button != MouseButtons.Left) return;
            ReleaseCapture();
            SendMessage(Handle, 0xA1, new IntPtr(2), IntPtr.Zero);       // drag it as if by a title bar
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
            Rectangle hero = Box(0, 0, W, Hero);
            if (_picture != null)
            {
                g.DrawImage(_picture, hero);
                Rectangle fade = Box(0, Hero - 90, W, 91);
                using (LinearGradientBrush b = new LinearGradientBrush(new Rectangle(fade.X, fade.Y - 1, fade.Width, fade.Height + 2), Color.FromArgb(0, Panel), Panel, 90f)) g.FillRectangle(b, fade);
            }
            if (_logo != null) g.DrawImage(_logo, Box(20, 18, 24, 24));

            TextRenderer.DrawText(g, _heading, _title, Box(Side - 2, 206, W - 2 * Side, 34), Strong, Fit | TextFormatFlags.VerticalCenter);
            if (_percent < 0) TextRenderer.DrawText(g, _line, _text, Box(Side, 242, W - 2 * Side, 56), _wrong ? Danger : Soft, Fit | TextFormatFlags.WordBreak);
            if (_folder.Visible)
            {
                TextRenderer.DrawText(g, Setup.T("Folder", "Ordner"), _strong, Box(Side, 282, 200, 20), Strong, Fit);
                using (GraphicsPath p = Round(Box(Side, 308, W - 2 * Side, 36), S(8)))
                using (Brush b = new SolidBrush(Well))
                using (Pen rim = new Pen(Field, Math.Max(1, _k)))
                {
                    g.FillPath(b, p);
                    g.DrawPath(rim, p);
                }
            }
            if (_error != null) TextRenderer.DrawText(g, _error, _small, Box(Side, _folder.Visible ? 350 : 284, W - 2 * Side, _folder.Visible ? 22 : 80), Danger, Fit | (_folder.Visible ? 0 : TextFormatFlags.WordBreak));
            if (_percent >= 0)
            {
                TextRenderer.DrawText(g, _line, _text, Box(Side, 242, W - 2 * Side, 40), Soft, Fit | TextFormatFlags.WordBreak);
                Rectangle bar = Bar();
                using (GraphicsPath p = Round(bar, bar.Height / 2))
                using (Brush b = new SolidBrush(Well)) g.FillPath(b, p);
                double from = _endless ? Math.Max(0, _shown - 30) : 0, to = Math.Min(100, _shown);
                bar = new Rectangle(bar.X + (int)(bar.Width * from / 100), bar.Y, (int)(bar.Width * (to - from) / 100), bar.Height);
                if (bar.Width >= bar.Height) using (GraphicsPath p = Round(bar, bar.Height / 2))
                using (Brush b = new SolidBrush(Accent)) g.FillPath(b, p);
            }
        }

        private const TextFormatFlags Fit = TextFormatFlags.NoPrefix | TextFormatFlags.EndEllipsis | TextFormatFlags.NoPadding;

        private static GraphicsPath Round(Rectangle r, int radius)
        {
            int d = Math.Max(1, radius * 2);
            GraphicsPath p = new GraphicsPath();
            p.AddArc(r.X, r.Y, d, d, 180, 90);
            p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
            p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
            p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
            p.CloseFigure();
            return p;
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing) _motion.Dispose();
            base.Dispose(disposing);
        }

        /// <summary>A button of the app: 0 normal, 1 primary, 2 the cross on the picture.</summary>
        private sealed class Key : Button
        {
            private readonly SetupForm _form;
            private readonly int _kind;
            private bool _over, _down;

            public Key(SetupForm form, int kind)
            {
                _form = form;
                _kind = kind;
                Font = kind == 1 ? form._strong : form._text;
                SetStyle(ControlStyles.SupportsTransparentBackColor | ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer, true);
                BackColor = Color.Transparent;
            }

            protected override void OnMouseEnter(EventArgs e) { _over = true; base.OnMouseEnter(e); Invalidate(); }
            protected override void OnMouseLeave(EventArgs e) { _over = false; base.OnMouseLeave(e); Invalidate(); }
            protected override void OnMouseDown(MouseEventArgs e) { _down = true; base.OnMouseDown(e); Invalidate(); }
            protected override void OnMouseUp(MouseEventArgs e) { _down = false; base.OnMouseUp(e); Invalidate(); }

            protected override void OnPaint(PaintEventArgs e)
            {
                Graphics g = e.Graphics;
                InvokePaintBackground(this, e);
                g.SmoothingMode = SmoothingMode.AntiAlias;
                float k = _form._k;
                Rectangle r = new Rectangle(1, 1, Width - 3, Height - 3);
                Color fill = _kind == 1 ? (_over ? AccentHover : Accent) : _over ? FieldHover : Field;
                using (GraphicsPath p = Round(r, (int)(7 * k)))
                {
                    if (_kind != 2 || _over)
                    {
                        using (Brush b = new SolidBrush(_down ? ControlPaint.Dark(fill, .02f) : fill)) g.FillPath(b, p);
                        using (LinearGradientBrush light = new LinearGradientBrush(new Rectangle(0, 0, Width, Height), Color.FromArgb(_kind == 1 ? 70 : 24, Color.White), Color.FromArgb(0, Color.White), 90f))
                            if (!_down) g.FillPath(light, p);
                    }
                    if (Focused && ShowFocusCues) using (Pen ring = new Pen(_kind == 1 ? Color.White : AccentHover, 2 * k)) g.DrawPath(ring, p);
                }
                if (_kind == 2)
                {
                    using (Pen cross = new Pen(Strong, 1.4f * k) { StartCap = LineCap.Round, EndCap = LineCap.Round })
                    {
                        float x = Width / 2f, y = Height / 2f, a = 4.2f * k;
                        g.DrawLine(cross, x - a, y - a, x + a, y + a);
                        g.DrawLine(cross, x + a, y - a, x - a, y + a);
                    }
                    return;
                }
                TextRenderer.DrawText(g, Text, Font, ClientRectangle, _kind == 1 ? OnAccent : Strong, TextFormatFlags.HorizontalCenter | TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix);
            }
        }

        private sealed class Tick : CheckBox
        {
            private readonly SetupForm _form;

            public Tick(SetupForm form)
            {
                _form = form;
                Font = form._text;
                BackColor = Panel;
                SetStyle(ControlStyles.UserPaint | ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer, true);
            }

            protected override void OnPaint(PaintEventArgs e)
            {
                Graphics g = e.Graphics;
                g.Clear(BackColor);
                g.SmoothingMode = SmoothingMode.AntiAlias;
                float k = _form._k;
                int side = _form.S(18), y = (Height - side) / 2;
                using (GraphicsPath p = Round(new Rectangle(_form.S(4), y, side, side), _form.S(5)))
                using (Brush b = new SolidBrush(Checked ? Accent : Well))
                using (Pen rim = new Pen(Focused && ShowFocusCues ? AccentHover : FieldHover, (Focused && ShowFocusCues ? 2 : 1) * k))
                {
                    g.FillPath(b, p);
                    g.DrawPath(rim, p);
                }
                if (Checked) using (Pen mark = new Pen(OnAccent, 2 * k) { StartCap = LineCap.Round, EndCap = LineCap.Round, LineJoin = LineJoin.Round })
                {
                    g.DrawLines(mark, new PointF[] { new PointF(8.5f * k, y + 9.5f * k), new PointF(11.7f * k, y + 12.7f * k), new PointF(17.5f * k, y + 5.8f * k) });
                }
                TextRenderer.DrawText(g, Text, Font, new Rectangle(_form.S(32), 0, Width - _form.S(32), Height), Strong, TextFormatFlags.VerticalCenter | TextFormatFlags.NoPrefix | TextFormatFlags.NoPadding);
            }
        }

        // An update must never depend on its window, so nothing that goes wrong here leaves this class.
        private sealed class Background : IDisposable
        {
            private readonly ManualResetEvent _ready = new ManualResetEvent(false);
            private SetupForm _form;

            public Background()
            {
                Thread t = new Thread(delegate()
                {
                    try
                    {
                        using (_form = ForUpdate())
                        {
                            _form.Shown += delegate { _form._motion.Start(); _ready.Set(); };
                            Application.Run(_form);
                        }
                    }
                    catch (Exception ex) { Log.Write("Update window", ex); }
                    _ready.Set();
                });
                t.IsBackground = true;
                t.SetApartmentState(ApartmentState.STA);
                t.Start();
            }

            public void Dispose()
            {
                if (_ready.WaitOne(3000) && _form != null) _form.Later(_form.Close);
            }
        }
    }
}
