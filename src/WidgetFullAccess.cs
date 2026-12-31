using System;
using System.Collections;
using System.Collections.Generic;
using System.ComponentModel;
using System.IO;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using Microsoft.Web.WebView2.Core;
using Microsoft.Win32.SafeHandles;

namespace Arkuzo
{
    // Widgets with "fullAccess" in widget.json that got the right to it: files, commands and helpers of their own.
    internal sealed partial class WallpaperStore
    {
        public bool WidgetMayDoAll(OwnWidget w) { return w.FullAccess && RightsOf(w).Full; }

        public void AllowAll(OwnWidget w, bool allow)
        {
            RightsOf(w).Full = allow && w.FullAccess;
            SaveRights();
        }

        private void TakeFullAccess(string id)
        {
            WidgetRights r = RightsOf(new OwnWidget { Id = id });
            if (!r.Full) return;
            r.Full = false;
            SaveRights();
        }

        /// <summary>Where a widget keeps its files. Not in its own folder: a change there loads its page again.</summary>
        public string WidgetFiles(OwnWidget w) { return Path.Combine(_dataDir, "widget-files", w.Id); }
    }

    /// <summary>
    /// Talks to the page of Arkuzo each widget is in (OwnWidgetPages), and not through the page of the theme, which could make up or read messages.
    /// Which widget asks is in the address of that page. Whatever it started ends with it.
    /// </summary>
    internal sealed class WidgetSession
    {
        private const int MaxFile = 32 * 1024 * 1024, MaxRunning = 16, MaxEntries = 5000;
        private const string Refused = "The user has not allowed this widget full access. They can do so in Arkuzo under Widgets.";

        private readonly CoreWebView2Frame _frame;
        private readonly WallpaperStore _store;
        private readonly SynchronizationContext _ui = SynchronizationContext.Current;
        private readonly Dictionary<int, UserProcess> _running = new Dictionary<int, UserProcess>();
        private Task _files = Task.FromResult(0);       // one after another, or two quick writes could change places
        private bool _hears;
        private int _page;      // counts the pages this frame has shown: an answer for the last one must not reach the next

        public static List<WidgetSession> Watch(CoreWebView2 web, WallpaperStore store)
        {
            List<WidgetSession> all = new List<WidgetSession>();
            web.FrameCreated += delegate(object sender, CoreWebView2FrameCreatedEventArgs e)
            {
                WidgetSession s = new WidgetSession(e.Frame, store);
                all.Add(s);
                e.Frame.Destroyed += delegate { all.Remove(s); };
            };
            web.ProcessFailed += delegate { foreach (WidgetSession s in all) s.End(); };
            return all;
        }

        private WidgetSession(CoreWebView2Frame frame, WallpaperStore store)
        {
            _frame = frame;
            _store = store;
            frame.WebMessageReceived += OnMessage;
            frame.NavigationStarting += delegate { End(); };
            frame.Destroyed += delegate { End(); };
        }

        /// <summary>The level of the music, for a widget that asked for it.</summary>
        public void Hear(string audio)
        {
            if (_hears) Post("{\"audio\":" + audio + "}");
        }

        public void End()
        {
            _hears = false;
            _page++;
            foreach (UserProcess p in _running.Values) p.Stop();
            _running.Clear();
        }

        private OwnWidget Asking(string source)
        {
            Uri from;
            if (!Uri.TryCreate(source, UriKind.Absolute, out from) || from.Scheme != "https" || from.Host != OwnWidgetPages.FrameHost || from.Segments.Length != 2) return null;
            return _store.FindOwnWidget(from.Segments[1]);
        }

        private void OnMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            OwnWidget w = Asking(e.Source);
            if (w == null) return;
            Dictionary<string, object> m;
            try { m = Json().Deserialize<Dictionary<string, object>>(e.WebMessageAsJson); }
            catch (Exception) { return; }
            int call;
            if (m == null || !int.TryParse(Get(m, "call"), out call)) return;
            if (call == 1) End();       // each page counts from 1, so the widget has loaded itself again
            try
            {
                if (Get(m, "act") == "audio")
                {
                    if (!w.Audio) throw new InvalidOperationException("Put \"audio\": true into widget.json.");
                    _hears = true;
                    Answer(call, new Dictionary<string, object> { { "value", null } });
                    return;
                }
                if (!_store.WidgetMayDoAll(w)) throw new UnauthorizedAccessException(Refused);
                Do(w, call, Get(m, "act"), m);
            }
            catch (Exception ex) { Fail(call, ex); }
        }

        private void Do(OwnWidget w, int call, string act, Dictionary<string, object> m)
        {
            string home = _store.WidgetFiles(w);
            UserProcess p;
            if (act == "input") { if (_running.TryGetValue(call, out p)) p.Write(Get(m, "text"), Is(m, "end")); }
            else if (act == "stop") { if (_running.TryGetValue(call, out p)) p.Stop(); }
            else if (act == "run") Run(w, home, call, m);
            else if (act == "start")
            {
                string target = Get(m, "target");
                if (target.IndexOf('"') >= 0) throw new ArgumentException("There is a \" in it.");
                if (!Regex.IsMatch(target, Address))
                {
                    string place = Place(home, target);
                    target = File.Exists(place) || Directory.Exists(place) ? place : FindProgram(target);
                    if (target == null) throw new FileNotFoundException("There is no file, folder or program \"" + Get(m, "target") + "\".");
                }
                Elevation.OpenAsUser(target);
                Answer(call, new Dictionary<string, object> { { "value", null } });
            }
            else if (act == "read" || act == "write" || act == "list")
            {
                string path = Place(home, Get(m, "path"));
                int page = _page;
                _files = _files.ContinueWith(delegate
                {
                    Dictionary<string, object> answer;
                    try
                    {
                        object value = null;
                        UserProcess.AsUser(delegate { value = act == "read" ? Read(path, Is(m, "base64")) : act == "list" ? List(path) : Write(path, Get(m, "text"), Is(m, "base64"), Is(m, "append")); });
                        answer = new Dictionary<string, object> { { "value", value } };
                    }
                    catch (Exception ex) { answer = new Dictionary<string, object> { { "error", ex.Message } }; }
                    _ui.Post(delegate { if (page == _page) Answer(call, answer); }, null);
                }, TaskScheduler.Default);
            }
            else throw new ArgumentException("Unknown: " + act);
        }

        private const string Address = "^[A-Za-z][A-Za-z0-9+.-]+:";       // such as https: or steam:, not C:

        // A program by its name alone, the way the Run box finds it.
        private static string FindProgram(string name)
        {
            if (name.Length == 0 || name.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0) return null;
            if (Path.GetExtension(name).Length == 0) name += ".exe";
            foreach (string folder in Environment.GetEnvironmentVariable("PATH").Split(';'))
            {
                try { if (folder.Length > 0 && File.Exists(Path.Combine(folder, name))) return Path.Combine(folder, name); }
                catch (ArgumentException) { }
            }
            foreach (string root in new[] { "HKEY_CURRENT_USER", "HKEY_LOCAL_MACHINE" })
            {
                string known = Microsoft.Win32.Registry.GetValue(root + "\\Software\\Microsoft\\Windows\\CurrentVersion\\App Paths\\" + name, "", null) as string;
                if (known != null && File.Exists(known.Trim('"'))) return known.Trim('"');
            }
            return null;
        }

        // Relative names lie in the folder for the files of the widget.
        private static string Place(string home, string path)
        {
            path = Environment.ExpandEnvironmentVariables(path);
            if (path == "~" || path.StartsWith("~/") || path.StartsWith("~\\")) path = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile) + path.Substring(1);
            return Path.GetFullPath(Path.Combine(home, path));
        }

        private static object Read(string path, bool base64)
        {
            using (FileStream f = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
            {
                if (f.Length > MaxFile) throw new IOException("The file is larger than 32 MB. Let a helper read it.");
                using (MemoryStream all = new MemoryStream())
                {
                    f.CopyTo(all);
                    if (base64) return Convert.ToBase64String(all.ToArray());
                    all.Position = 0;
                    using (StreamReader r = new StreamReader(all, Encoding.UTF8, true)) return r.ReadToEnd();
                }
            }
        }

        private static object Write(string path, string text, bool base64, bool append)
        {
            byte[] bytes = base64 ? Convert.FromBase64String(text) : new UTF8Encoding(false).GetBytes(text);
            Directory.CreateDirectory(Path.GetDirectoryName(path));
            using (FileStream f = new FileStream(path, append ? FileMode.Append : FileMode.Create, FileAccess.Write, FileShare.Read)) f.Write(bytes, 0, bytes.Length);
            return path;
        }

        private static object List(string path)
        {
            List<object> found = new List<object>();
            foreach (FileSystemInfo i in new DirectoryInfo(path).EnumerateFileSystemInfos())
            {
                if (found.Count == MaxEntries) break;
                FileInfo file = i as FileInfo;
                found.Add(new Dictionary<string, object> { { "name", i.Name }, { "path", i.FullName }, { "folder", file == null }, { "size", file == null ? 0 : file.Length }, { "changed", i.LastWriteTimeUtc.ToString("o") } });
            }
            return found;
        }

        private void Run(OwnWidget w, string home, int call, Dictionary<string, object> m)
        {
            if (_running.ContainsKey(call)) throw new ArgumentException("This number is taken.");
            if (_running.Count >= MaxRunning) throw new InvalidOperationException("16 programs of this widget are running already. Stop one first.");
            string program = Environment.ExpandEnvironmentVariables(Get(m, "program")), folder = Get(m, "cwd");
            if (program.Trim().Length == 0) throw new ArgumentException("Name a program.");
            List<string> line = new List<string>();
            // A helper that came with the widget goes first, then what Windows finds under this name.
            if (!Path.IsPathRooted(program) && WallpaperStore.IsInside(w.Folder, program) && File.Exists(Path.Combine(w.Folder, program))) program = Path.GetFullPath(Path.Combine(w.Folder, program));
            string kind = Path.GetExtension(program).ToLowerInvariant();
            if (kind == ".ps1") line.AddRange(new[] { "powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File" });
            else if (kind == ".py") line.Add("python.exe");
            else if (kind == ".js" || kind == ".mjs") line.Add("node.exe");
            line.Add(program);
            object args;
            if (m.TryGetValue("args", out args) && args is IEnumerable && !(args is string)) foreach (object a in (IEnumerable)args) line.Add(Convert.ToString(a, System.Globalization.CultureInfo.InvariantCulture));
            UserProcess.AsUser(delegate { Directory.CreateDirectory(home); });

            int page = _page;
            // Waits until the page has it: a helper that writes without end is slowed down instead of filling the memory.
            Action<string, object> tell = delegate(string what, object value)
            {
                try { _ui.Send(delegate { if (page == _page) Answer(call, new Dictionary<string, object> { { what, value } }); }, null); }
                catch (InvalidOperationException) { }       // Arkuzo is closing
                catch (InvalidAsynchronousStateException) { }
            };
            UserProcess p = new UserProcess(line, folder.Length == 0 ? home : Place(home, folder), w.Folder);
            _running[call] = p;
            p.Follow(delegate(string text) { tell("out", text); }, delegate(string text) { tell("err", text); }, delegate(int code)
            {
                tell("code", code);
                _ui.Post(delegate { UserProcess now; if (_running.TryGetValue(call, out now) && now == p) _running.Remove(call); }, null);
            });
        }

        private void Fail(int call, Exception ex) { Answer(call, new Dictionary<string, object> { { "error", ex.Message } }); }

        private void Answer(int call, Dictionary<string, object> answer)
        {
            answer["call"] = call;
            Post(Json().Serialize(answer));
        }

        private void Post(string json)
        {
            try { _frame.PostWebMessageAsJson(json); }
            catch (Exception ex) { if (!(ex is InvalidOperationException) && !(ex is COMException)) throw; }      // the frame has just gone
        }

        private static JavaScriptSerializer Json() { return new JavaScriptSerializer { MaxJsonLength = int.MaxValue }; }
        private static string Get(Dictionary<string, object> m, string key) { object v; return m.TryGetValue(key, out v) && v != null ? Convert.ToString(v) : ""; }
        private static bool Is(Dictionary<string, object> m, string key) { object v; return m.TryGetValue(key, out v) && true.Equals(v); }
    }

    /// <summary>A program without a window that runs with the rights of the user, also while Arkuzo has those of an administrator. All it starts ends with it.</summary>
    internal sealed class UserProcess
    {
        private static readonly object StartLock = new object();
        private readonly AnonymousPipeServerStream _in, _out, _err;
        private readonly SafeWaitHandle _process;
        private IntPtr _job;
        private Task _written = Task.FromResult(0);

        public UserProcess(List<string> line, string folder, string widgetFolder)
        {
            StringBuilder command = new StringBuilder();
            foreach (string part in line) command.Append(command.Length > 0 ? " " : "").Append(Quote(part));
            if (command.Length > (Elevation.IsAdmin ? 1000 : 32000)) throw new ArgumentException("The command is too long. Send the text as input.");

            Startup s = new Startup { Size = Marshal.SizeOf(typeof(Startup)), Flags = 0x101 };      // the handles below, and hidden: with a token it gets a console of its own
            Info i;
            IntPtr token = Elevation.IsAdmin ? UserToken() : IntPtr.Zero, environment = Marshal.StringToHGlobalUni(EnvironmentFor(widgetFolder));
            // One at a time, or a program started meanwhile would get these handles too and keep them open.
            lock (StartLock)
            {
                _in = new AnonymousPipeServerStream(PipeDirection.Out, HandleInheritability.Inheritable);
                _out = new AnonymousPipeServerStream(PipeDirection.In, HandleInheritability.Inheritable);
                _err = new AnonymousPipeServerStream(PipeDirection.In, HandleInheritability.Inheritable);
                try
                {
                    s.In = _in.ClientSafePipeHandle.DangerousGetHandle();
                    s.Out = _out.ClientSafePipeHandle.DangerousGetHandle();
                    s.Err = _err.ClientSafePipeHandle.DangerousGetHandle();
                    const uint Flags = 0x4 | 0x400 | 0x08000000;        // suspended, Unicode environment, no window
                    bool started = token == IntPtr.Zero ? CreateProcess(null, command, IntPtr.Zero, IntPtr.Zero, true, Flags, environment, folder, ref s, out i)
                        : CreateProcessWithToken(token, 0, null, command, Flags, environment, folder, ref s, out i);
                    int error = Marshal.GetLastWin32Error();
                    if (!started)
                    {
                        _in.Dispose(); _out.Dispose(); _err.Dispose();
                        throw new IOException(line[0] + ": " + new Win32Exception(error).Message);
                    }
                }
                finally
                {
                    _in.DisposeLocalCopyOfClientHandle();
                    _out.DisposeLocalCopyOfClientHandle();
                    _err.DisposeLocalCopyOfClientHandle();
                    Marshal.FreeHGlobal(environment);
                    if (token != IntPtr.Zero) CloseHandle(token);
                }
            }
            _process = new SafeWaitHandle(i.Process, true);
            _job = CreateJobObject(IntPtr.Zero, null);
            JobLimits limits = new JobLimits { Flags = 0x2000 };        // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
            bool held = SetInformationJobObject(_job, 9, ref limits, Marshal.SizeOf(typeof(JobLimits))) && AssignProcessToJobObject(_job, i.Process);
            if (held) ResumeThread(i.Thread); else TerminateProcess(i.Process, 1);
            CloseHandle(i.Thread);
            if (!held) { Stop(); throw new IOException(line[0] + " could not be started safely."); }
        }

        /// <summary>Hands on what it writes and, last, its exit code. All of them come from threads of their own.</summary>
        public void Follow(Action<string> output, Action<string> error, Action<int> ended)
        {
            Thread a = Reader(_out, output), b = Reader(_err, error);
            Go(delegate
            {
                using (ManualResetEvent done = new ManualResetEvent(false)) { done.SafeWaitHandle = _process; done.WaitOne(); int code; GetExitCodeProcess(_process, out code); Stop(); a.Join(); b.Join(); ended(code); }
                lock (_in) { try { _in.Dispose(); } catch (IOException) { } }
            });
        }

        public void Write(string text, bool end)
        {
            byte[] bytes = new UTF8Encoding(false).GetBytes(text);
            _written = _written.ContinueWith(delegate       // one after another, and not here: a program that does not read would hold up the wallpaper
            {
                lock (_in)
                {
                    try { _in.Write(bytes, 0, bytes.Length); _in.Flush(); if (end) _in.Dispose(); }
                    catch (IOException) { }
                    catch (ObjectDisposedException) { }
                    catch (InvalidOperationException) { }
                }
            }, TaskScheduler.Default);
        }

        public void Stop()
        {
            IntPtr job = Interlocked.Exchange(ref _job, IntPtr.Zero);
            if (job != IntPtr.Zero) CloseHandle(job);
        }

        /// <summary>Does it with the rights of the user, so that a widget writes nowhere they could not.</summary>
        public static void AsUser(Action what)
        {
            if (!Elevation.IsAdmin) { what(); return; }
            IntPtr token = UserToken();
            try { using (WindowsIdentity.Impersonate(token)) what(); }
            finally { CloseHandle(token); }
        }

        private static Thread Reader(Stream from, Action<string> to)
        {
            return Go(delegate
            {
                // UTF-8, or what consoles of this Windows write when it is not.
                Decoder decoder = new UTF8Encoding(false, true).GetDecoder();
                byte[] bytes = new byte[16384];
                char[] chars = new char[16400];
                try
                {
                    for (int n; (n = from.Read(bytes, 0, bytes.Length)) > 0; )
                    {
                        int length;
                        try { length = decoder.GetChars(bytes, 0, n, chars, 0); }
                        catch (DecoderFallbackException)
                        {
                            decoder = Encoding.GetEncoding(GetOEMCP()).GetDecoder();
                            length = decoder.GetChars(bytes, 0, n, chars, 0);
                        }
                        if (length > 0) to(new string(chars, 0, length));
                    }
                }
                catch (IOException) { }
                from.Dispose();
            });
        }

        private static Thread Go(ThreadStart what)
        {
            Thread t = new Thread(delegate()
            {
                try { what(); }
                catch (Exception ex) { Log.Write("A helper of a widget", ex); }     // nothing a widget starts may end Arkuzo
            }) { IsBackground = true, Name = "Widget helper" };
            t.Start();
            return t;
        }

        // The way programs take a line apart again (CommandLineToArgvW).
        internal static string Quote(string part)
        {
            if (part.Length > 0 && part.IndexOfAny(new[] { ' ', '\t', '\n', '\v', '"' }) < 0) return part;
            return "\"" + Regex.Replace(Regex.Replace(part, "(\\\\*)\"", "$1$1\\\""), "(\\\\+)$", "$1$1") + "\"";
        }

        private static string EnvironmentFor(string widgetFolder)
        {
            SortedDictionary<string, string> all = new SortedDictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            foreach (DictionaryEntry e in Environment.GetEnvironmentVariables()) all[(string)e.Key] = (string)e.Value;
            all["ARKUZO_WIDGET"] = widgetFolder;
            all["PYTHONUTF8"] = "1";
            all["PYTHONUNBUFFERED"] = "1";
            all["PYTHONDONTWRITEBYTECODE"] = "1";       // a new file in its folder would load the widget again
            StringBuilder block = new StringBuilder();
            foreach (KeyValuePair<string, string> e in all) block.Append(e.Key).Append('=').Append(e.Value).Append('\0');
            return block.Append('\0').ToString();
        }

        // The desktop belongs to the user, not to the administrator.
        private static IntPtr UserToken()
        {
            uint id;
            GetWindowThreadProcessId(GetShellWindow(), out id);
            IntPtr shell = id == 0 ? IntPtr.Zero : OpenProcess(0x1000, false, id), token = IntPtr.Zero, copy = IntPtr.Zero;
            bool done = shell != IntPtr.Zero && OpenProcessToken(shell, 0xB, out token)      // assign, duplicate, query
                && DuplicateTokenEx(token, 0x2000000, IntPtr.Zero, 2, 1, out copy);          // all it may, impersonation, primary
            if (token != IntPtr.Zero) CloseHandle(token);
            if (shell != IntPtr.Zero) CloseHandle(shell);
            if (!done) throw new InvalidOperationException("The Windows desktop is not running, so there are no user rights to run with.");
            return copy;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct Startup
        {
            public int Size;
            public string Reserved, Desktop, Title;
            public int X, Y, Width, Height, Columns, Rows, Fill, Flags;
            public short Show, More;
            public IntPtr MoreData, In, Out, Err;
        }
        [StructLayout(LayoutKind.Sequential)]
        private struct Info { public IntPtr Process, Thread; public int ProcessId, ThreadId; }
        [StructLayout(LayoutKind.Sequential)]
        private struct JobLimits
        {
            public long ProcessTime, JobTime;
            public uint Flags;
            public UIntPtr Least, Most;
            public uint Active;
            public UIntPtr Affinity;
            public uint Priority, Scheduling;
            public ulong R1, R2, R3, R4, R5, R6;
            public UIntPtr ProcessMemory, JobMemory, PeakProcess, PeakJob;
        }

        [DllImport("kernel32.dll", EntryPoint = "CreateProcessW", SetLastError = true, CharSet = CharSet.Unicode)]
        private static extern bool CreateProcess(string app, StringBuilder line, IntPtr a, IntPtr b, bool inherit, uint flags, IntPtr environment, string folder, ref Startup s, out Info i);
        [DllImport("advapi32.dll", EntryPoint = "CreateProcessWithTokenW", SetLastError = true, CharSet = CharSet.Unicode)]
        private static extern bool CreateProcessWithToken(IntPtr token, uint logon, string app, StringBuilder line, uint flags, IntPtr environment, string folder, ref Startup s, out Info i);
        [DllImport("advapi32.dll", SetLastError = true)] private static extern bool OpenProcessToken(IntPtr process, uint access, out IntPtr token);
        [DllImport("advapi32.dll", SetLastError = true)] private static extern bool DuplicateTokenEx(IntPtr token, uint access, IntPtr a, int level, int type, out IntPtr copy);
        [DllImport("kernel32.dll", SetLastError = true)] private static extern IntPtr OpenProcess(uint access, bool inherit, uint id);
        [DllImport("kernel32.dll")] private static extern bool CloseHandle(IntPtr h);
        [DllImport("kernel32.dll")] private static extern uint ResumeThread(IntPtr thread);
        [DllImport("kernel32.dll")] private static extern bool TerminateProcess(IntPtr process, uint code);
        [DllImport("kernel32.dll")] private static extern bool GetExitCodeProcess(SafeWaitHandle process, out int code);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] private static extern IntPtr CreateJobObject(IntPtr a, string name);
        [DllImport("kernel32.dll")] private static extern bool SetInformationJobObject(IntPtr job, int kind, ref JobLimits limits, int size);
        [DllImport("kernel32.dll")] private static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
        [DllImport("kernel32.dll")] private static extern int GetOEMCP();
        [DllImport("user32.dll")] private static extern IntPtr GetShellWindow();
        [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr window, out uint id);
    }
}
