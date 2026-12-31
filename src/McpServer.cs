using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

namespace Arkuzo
{
    /// <summary>Whether AIs may control Arkuzo, and where they reach it. In a file of its own, so it is in no backup and no report.</summary>
    internal sealed class McpSettings
    {
        public const int DefaultPort = 47800;
        public bool Enabled;
        public string Address = "127.0.0.1";
        public int Port = DefaultPort;
        public string Key = "";
        public bool WidgetsMayDoAll;    // an AI may let widgets do anything. Until 1.17 this was WidgetRights and meant less, so that yes does not count any more

        public static McpSettings Load(string file)
        {
            McpSettings s = new McpSettings();
            try
            {
                if (File.Exists(file)) s = new JavaScriptSerializer().Deserialize<McpSettings>(File.ReadAllText(file, Encoding.UTF8)) ?? s;
            }
            catch (Exception ex) { Log.Write("Reading the settings for AI access", ex); s = new McpSettings(); }
            IPAddress a;
            if (!IPAddress.TryParse(s.Address, out a) || a.AddressFamily != AddressFamily.InterNetwork) s.Address = "127.0.0.1";
            if (s.Port < 1024 || s.Port > 65535) s.Port = DefaultPort;
            if (s.Key == null || s.Key.Length < 32) { s.Key = NewKey(); s.Enabled = false; }
            return s;
        }

        public void Save(string file)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(file));
            File.WriteAllText(file, new JavaScriptSerializer().Serialize(this), new UTF8Encoding(false));
        }

        public static string NewKey()
        {
            byte[] b = new byte[32];
            using (RandomNumberGenerator r = RandomNumberGenerator.Create()) r.GetBytes(b);
            return Convert.ToBase64String(b).TrimEnd('=').Replace('+', '-').Replace('/', '_');
        }

        /// <summary>The addresses of this PC other devices can reach: address and the name of the connection.</summary>
        public static List<KeyValuePair<string, string>> LanAddresses()
        {
            List<KeyValuePair<string, string>> list = new List<KeyValuePair<string, string>>();
            foreach (NetworkInterface n in NetworkInterface.GetAllNetworkInterfaces())
            {
                if (n.OperationalStatus != OperationalStatus.Up || n.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;
                foreach (UnicastIPAddressInformation a in n.GetIPProperties().UnicastAddresses)
                {
                    if (a.Address.AddressFamily != AddressFamily.InterNetwork) continue;
                    byte[] b = a.Address.GetAddressBytes();
                    if (b[0] == 169 && b[1] == 254) continue;       // no network behind it
                    list.Add(new KeyValuePair<string, string>(a.Address.ToString(), n.Name));
                }
            }
            return list;
        }
    }

    internal sealed class McpTool
    {
        public string Name, Title, Description;
        public Dictionary<string, object> Schema;       // of the arguments
        public bool ReadOnly, Destructive, OpenWorld;
        public Func<Dictionary<string, object>, Task<object>> Run;     // the answer: an object for JSON, or an McpImage
    }

    internal sealed class McpImage
    {
        public byte[] Jpeg;
        public string Text;
    }

    /// <summary>What went wrong in words for the AI, without a stack.</summary>
    internal sealed class McpError : Exception
    {
        public McpError(string message) : base(message) { }
    }

    // The Model Context Protocol over HTTP, for one app on one address: a request per connection, no sessions, no streams.
    // Speaks the version of 2026-07-28 and the ones before it, which start with "initialize". While it is off there is no socket and no thread.
    internal sealed class McpServer : IDisposable
    {
        private const string Modern = "2026-07-28", ServerInfo = "io.modelcontextprotocol/serverInfo";
        private const string MetaVersion = "io.modelcontextprotocol/protocolVersion", MetaCapabilities = "io.modelcontextprotocol/clientCapabilities";
        private static readonly string[] Legacy = { "2025-11-25", "2025-06-18", "2025-03-26" };
        private const int MaxHead = 16 * 1024, MaxBody = 8 * 1024 * 1024, MaxClients = 16, ReadMs = 15000, ToolMs = 180000;

        private readonly List<McpTool> _tools;
        private readonly string _version, _instructions;
        private TcpListener _listener;
        private string _address, _key;
        private int _port, _clients;

        public McpServer(List<McpTool> tools, string version, string instructions)
        {
            _tools = tools;
            _version = version;
            _instructions = instructions;
        }

        public bool Running { get { return _listener != null; } }

        /// <summary>Throws when the address is not there any more or the port is taken.</summary>
        public void Start(string address, int port, string key)
        {
            Stop();
            if (string.IsNullOrEmpty(key)) throw new ArgumentException("key");
            TcpListener l = new TcpListener(IPAddress.Parse(address), port);
            l.ExclusiveAddressUse = true;       // no other program may listen in on the same port
            l.Start();
            SetHandleInformation(l.Server.Handle, 1, 0);      // or every program Arkuzo starts, also its own next version, would hold the port
            _address = address;
            _port = ((IPEndPoint)l.LocalEndpoint).Port;
            _key = key;
            _listener = l;
            Accept(l);
        }

        /// <summary>
        /// Closes the listeners this process got from the one that started it. Before 1.18.1 an update left its port to the new version that way,
        /// which then found it taken by itself. For the very start: nothing of our own listens yet.
        /// </summary>
        public static void CloseInherited()
        {
            if (!Socket.OSSupportsIPv4) return;       // also gets the sockets of Windows ready
            const int End = 0x20000;
            int next = 0;
            ThreadStart look = delegate
            {
                for (int h; (h = Interlocked.Add(ref next, 4)) < End; )
                {
                    int flags, listens = 0, size = 4;
                    if (!GetHandleInformation((IntPtr)h, out flags) || (flags & 1) == 0) continue;      // not handed down
                    if (getsockopt((IntPtr)h, 0xFFFF, 2, ref listens, ref size) == 0 && listens != 0) closesocket((IntPtr)h);      // SOL_SOCKET, SO_ACCEPTCONN
                }
            };
            // Asking a pipe that somebody is reading from never returns. Then the next thread goes on behind it.
            // shortcut: gives up after 8 such pipes, the AI access then says that its port is taken.
            for (int i = 0; i < 8; i++)
            {
                Thread t = new Thread(look) { IsBackground = true };
                t.Start();
                if (t.Join(250)) return;
            }
            Interlocked.Exchange(ref next, End);      // whoever wakes up later must not touch the sockets opened since
        }

        [DllImport("kernel32.dll")] private static extern bool GetHandleInformation(IntPtr handle, out int flags);
        [DllImport("kernel32.dll")] private static extern bool SetHandleInformation(IntPtr handle, int mask, int flags);
        [DllImport("ws2_32.dll")] private static extern int getsockopt(IntPtr socket, int level, int name, ref int value, ref int size);
        [DllImport("ws2_32.dll")] private static extern int closesocket(IntPtr socket);

        public int Port { get { return _port; } }

        public void Stop()
        {
            TcpListener l = _listener;
            _listener = null;
            if (l != null) l.Stop();
        }

        public void Dispose() { Stop(); }

        private async void Accept(TcpListener l)
        {
            while (_listener == l)
            {
                TcpClient c = null;
                try { c = await l.AcceptTcpClientAsync().ConfigureAwait(false); }
                catch (ObjectDisposedException) { return; }
                catch (Exception ex)
                {
                    if (_listener != l) return;
                    Log.Write("AI access: accepting", ex);
                }
                if (c == null) { await Task.Delay(500).ConfigureAwait(false); continue; }
                SetHandleInformation(c.Client.Handle, 1, 0);
                if (Interlocked.Increment(ref _clients) > MaxClients) { Interlocked.Decrement(ref _clients); c.Close(); continue; }
                Task ignored = Task.Run(delegate { return Serve(l, c); });
            }
        }

        private async Task Serve(TcpListener l, TcpClient c)
        {
            try
            {
                using (c)
                using (NetworkStream s = c.GetStream())
                {
                    c.NoDelay = true;
                    Request r = new Request();
                    Task<Reply> read = Read(s, r);
                    if (await Task.WhenAny(read, Task.Delay(ReadMs)).ConfigureAwait(false) != read) return;     // closing ends the read
                    Reply reply = await read.ConfigureAwait(false);
                    if (reply == null) reply = await Answer(r).ConfigureAwait(false);
                    if (_listener != l) return;     // switched off meanwhile
                    byte[] body = reply.Body == null ? new byte[0] : Encoding.UTF8.GetBytes(reply.Body);
                    string head = "HTTP/1.1 " + reply.Status + " " + Reason(reply.Status) + "\r\nConnection: close\r\nCache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\nContent-Length: " + body.Length + "\r\n"
                        + (body.Length > 0 ? "Content-Type: application/json\r\n" : "") + reply.Extra + "\r\n";
                    byte[] first = Encoding.ASCII.GetBytes(head);
                    await s.WriteAsync(first, 0, first.Length).ConfigureAwait(false);
                    await s.WriteAsync(body, 0, body.Length).ConfigureAwait(false);
                    c.Client.Shutdown(SocketShutdown.Send);
                    // Closing with something unread would throw the answer away.
                    byte[] rest = new byte[4096];
                    Task<int> drained = s.ReadAsync(rest, 0, rest.Length);
                    await Task.WhenAny(drained, Task.Delay(500)).ConfigureAwait(false);
                }
            }
            catch (IOException) { }                 // the other side is gone
            catch (SocketException) { }
            catch (ObjectDisposedException) { }
            catch (Exception ex) { Log.Write("AI access", ex); }
            finally { Interlocked.Decrement(ref _clients); }
        }

        // ---------- HTTP ----------
        private sealed class Request
        {
            public string Method, Path;
            public readonly Dictionary<string, string> Headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            public byte[] Body = new byte[0];
            public string Header(string name) { string v; return Headers.TryGetValue(name, out v) ? v : null; }
        }

        private sealed class Reply
        {
            public int Status;
            public string Body, Extra = "";
        }

        private static string Reason(int status)
        {
            switch (status)
            {
                case 200: return "OK";
                case 202: return "Accepted";
                case 400: return "Bad Request";
                case 401: return "Unauthorized";
                case 403: return "Forbidden";
                case 404: return "Not Found";
                case 405: return "Method Not Allowed";
                case 411: return "Length Required";
                case 413: return "Payload Too Large";
                case 415: return "Unsupported Media Type";
                default: return "Error";
            }
        }

        private static Reply Refuse(int status, string why, string extra = "")
        {
            return new Reply { Status = status, Extra = extra, Body = Json(new Dictionary<string, object> { { "error", why } }) };
        }

        /// <summary>Reads a request. Whoever may not come in is told so before the body is read.</summary>
        private async Task<Reply> Read(NetworkStream s, Request r)
        {
            byte[] buffer = new byte[MaxHead];
            int have = 0, end = -1;
            while (end < 0)
            {
                if (have == buffer.Length) return Refuse(400, "The request headers are too long.");
                int n = await s.ReadAsync(buffer, have, buffer.Length - have).ConfigureAwait(false);
                if (n == 0) throw new IOException();
                int from = Math.Max(0, have - 3);
                have += n;
                for (int i = from; i + 3 < have; i++)
                {
                    if (buffer[i] == 13 && buffer[i + 1] == 10 && buffer[i + 2] == 13 && buffer[i + 3] == 10) { end = i; break; }
                }
            }
            string[] lines = Encoding.ASCII.GetString(buffer, 0, end).Split(new[] { "\r\n" }, StringSplitOptions.None);
            string[] first = lines[0].Split(' ');
            if (first.Length != 3 || !first[2].StartsWith("HTTP/1.", StringComparison.Ordinal)) return Refuse(400, "This is not an HTTP request.");
            r.Method = first[0];
            r.Path = first[1].Split('?')[0];
            for (int i = 1; i < lines.Length; i++)
            {
                int colon = lines[i].IndexOf(':');
                string name = colon > 0 ? lines[i].Substring(0, colon) : "";
                // Two different readings of one request are how proxies get tricked.
                if (name.Length == 0 || name.Trim() != name || r.Headers.ContainsKey(name)) return Refuse(400, "A request header is broken or there twice.");
                r.Headers[name] = lines[i].Substring(colon + 1).Trim();
            }
            Reply no = Gate(r);
            if (no != null) return no;
            if (r.Header("Transfer-Encoding") != null) return Refuse(411, "Send the request with a Content-Length.");
            int length;
            if (!int.TryParse(r.Header("Content-Length"), NumberStyles.None, CultureInfo.InvariantCulture, out length)) return Refuse(411, "Content-Length is missing.");
            if (length > MaxBody) return Refuse(413, "The request is too large.");
            if ("100-continue".Equals(r.Header("Expect"), StringComparison.OrdinalIgnoreCase))
            {
                byte[] go = Encoding.ASCII.GetBytes("HTTP/1.1 100 Continue\r\n\r\n");
                await s.WriteAsync(go, 0, go.Length).ConfigureAwait(false);
            }
            r.Body = new byte[length];
            int got = Math.Min(length, have - end - 4);
            Buffer.BlockCopy(buffer, end + 4, r.Body, 0, got);
            while (got < length)
            {
                int n = await s.ReadAsync(r.Body, got, length - got).ConfigureAwait(false);
                if (n == 0) throw new IOException();
                got += n;
            }
            return null;
        }

        private Reply Gate(Request r)
        {
            // A web page in the browser can send requests here too. It cannot leave out its origin, and a name it points at this PC is not ours.
            if (r.Header("Origin") != null) return Refuse(403, "Web pages have no access.");
            string host = r.Header("Host") ?? "";
            int colon = host.LastIndexOf(':');
            if (colon >= 0) host = host.Substring(0, colon);
            if (host != _address && !(_address == "127.0.0.1" && host.Equals("localhost", StringComparison.OrdinalIgnoreCase))) return Refuse(403, "Use the address shown in Arkuzo.");
            if (r.Path != "/mcp") return Refuse(404, "Arkuzo answers at /mcp.");
            string auth = r.Header("Authorization") ?? "";
            if (!auth.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase) || !SameKey(auth.Substring(7).Trim(), _key))
                return Refuse(401, "The key is missing or wrong. It is in Arkuzo under Settings, AI access.", "WWW-Authenticate: Bearer\r\n");
            if (r.Method != "POST") return Refuse(405, "Send a POST request.", "Allow: POST\r\n");
            if (!(r.Header("Content-Type") ?? "").StartsWith("application/json", StringComparison.OrdinalIgnoreCase)) return Refuse(415, "Send application/json.");
            return null;
        }

        private static bool SameKey(string a, string b)
        {
            // Takes equally long, however much of the key is right.
            int diff = a.Length ^ b.Length;
            for (int i = 0; i < a.Length; i++) diff |= a[i] ^ b[i % b.Length];
            return diff == 0;
        }

        // ---------- MCP ----------
        private static string Json(object o)
        {
            return new JavaScriptSerializer { MaxJsonLength = int.MaxValue }.Serialize(o);
        }

        private static Reply Fail(int status, object id, int code, string message, object data = null)
        {
            Dictionary<string, object> error = new Dictionary<string, object> { { "code", code }, { "message", message } };
            if (data != null) error["data"] = data;
            return new Reply { Status = status, Body = Json(new Dictionary<string, object> { { "jsonrpc", "2.0" }, { "id", id }, { "error", error } }) };
        }

        private static Reply Result(object id, object result)
        {
            return new Reply { Status = 200, Body = Json(new Dictionary<string, object> { { "jsonrpc", "2.0" }, { "id", id }, { "result", result } }) };
        }

        private static Dictionary<string, object> Map(Dictionary<string, object> d, string key)
        {
            object v;
            return d != null && d.TryGetValue(key, out v) ? v as Dictionary<string, object> : null;
        }

        private static string Text(Dictionary<string, object> d, string key)
        {
            object v;
            return d != null && d.TryGetValue(key, out v) ? v as string : null;
        }

        private async Task<Reply> Answer(Request r)
        {
            Dictionary<string, object> msg;
            try { msg = new JavaScriptSerializer { MaxJsonLength = MaxBody, RecursionLimit = 64 }.DeserializeObject(new UTF8Encoding(false, true).GetString(r.Body)) as Dictionary<string, object>; }
            catch (ArgumentException) { return Fail(400, null, -32700, "This is not valid JSON."); }        // also a broken UTF-8 text
            catch (InvalidOperationException) { return Fail(400, null, -32700, "This is not valid JSON."); }
            string method = Text(msg, "method");
            object id;
            bool wantsAnswer = msg != null && msg.TryGetValue("id", out id) && id != null;
            id = wantsAnswer ? msg["id"] : null;
            if (msg == null || Text(msg, "jsonrpc") != "2.0" || (wantsAnswer && !(id is string || id is int || id is long || id is decimal))) return Fail(400, null, -32600, "Send one JSON-RPC 2.0 message.");
            if (method == null || !wantsAnswer) return new Reply { Status = 202 };      // a notification, or an answer nobody asked for

            Dictionary<string, object> args = Map(msg, "params") ?? new Dictionary<string, object>();
            Dictionary<string, object> meta = Map(args, "_meta");
            string header = r.Header("MCP-Protocol-Version"), version = Text(meta, MetaVersion);
            bool old = method == "initialize" || (version == null && (header == null || Array.IndexOf(Legacy, header) >= 0));
            if (!old)
            {
                Reply no = CheckModern(r, id, method, args, meta, header, version);
                if (no != null) return no;
            }

            if (method == "initialize" && old)
            {
                string asked = Text(args, "protocolVersion");
                return Result(id, new Dictionary<string, object>
                {
                    { "protocolVersion", Array.IndexOf(Legacy, asked) >= 0 ? asked : Legacy[0] }, { "capabilities", Capabilities() }, { "serverInfo", Info() }, { "instructions", _instructions }
                });
            }
            if (method == "ping" && old) return Result(id, new Dictionary<string, object>());
            if (method == "server/discover" && !old)
            {
                List<string> all = new List<string> { Modern };
                all.AddRange(Legacy);
                return Result(id, new Dictionary<string, object>
                {
                    { "resultType", "complete" }, { "supportedVersions", all }, { "capabilities", Capabilities() }, { "instructions", _instructions }, { "ttlMs", 60000 }, { "cacheScope", "private" },
                    { "_meta", new Dictionary<string, object> { { ServerInfo, Info() } } }
                });
            }
            if (method == "tools/list")
            {
                Dictionary<string, object> list = new Dictionary<string, object> { { "tools", _tools.ConvertAll<object>(Describe) } };
                if (!old) { list["resultType"] = "complete"; list["ttlMs"] = 60000; list["cacheScope"] = "private"; }
                return Result(id, list);
            }
            if (method == "tools/call")
            {
                string name = Text(args, "name");
                McpTool tool = _tools.Find(delegate(McpTool t) { return t.Name == name; });
                if (tool == null) return Fail(old ? 200 : 400, id, -32602, "There is no tool called " + name + ".");
                Dictionary<string, object> result = await Call(tool, Map(args, "arguments") ?? new Dictionary<string, object>()).ConfigureAwait(false);
                if (!old) result["resultType"] = "complete";
                return Result(id, result);
            }
            return Fail(old ? 200 : 404, id, -32601, "Arkuzo does not know the method " + method + ".");
        }

        private static Reply CheckModern(Request r, object id, string method, Dictionary<string, object> args, Dictionary<string, object> meta, string header, string version)
        {
            if (version == null) return Fail(400, id, -32602, "_meta is missing " + MetaVersion + ".");
            if (header != version) return Fail(400, id, -32020, "The header MCP-Protocol-Version does not match the message.");
            if (version != Modern)
            {
                List<string> all = new List<string> { Modern };
                all.AddRange(Legacy);
                return Fail(400, id, -32022, "Arkuzo does not speak this protocol version.", new Dictionary<string, object> { { "supported", all }, { "requested", version } });
            }
            if (Map(meta, MetaCapabilities) == null) return Fail(400, id, -32602, "_meta is missing " + MetaCapabilities + ".");
            if (r.Header("Mcp-Method") != method) return Fail(400, id, -32020, "The header Mcp-Method does not match the message.");
            if (method == "tools/call" && Plain(r.Header("Mcp-Name")) != Text(args, "name")) return Fail(400, id, -32020, "The header Mcp-Name does not match the message.");
            return null;
        }

        private static string Plain(string header)
        {
            if (header == null || !header.StartsWith("=?base64?", StringComparison.OrdinalIgnoreCase) || !header.EndsWith("?=", StringComparison.Ordinal) || header.Length < 11) return header;
            try { return Encoding.UTF8.GetString(Convert.FromBase64String(header.Substring(9, header.Length - 11))); }
            catch (FormatException) { return null; }
        }

        private static Dictionary<string, object> Capabilities()
        {
            return new Dictionary<string, object> { { "tools", new Dictionary<string, object>() } };
        }

        private Dictionary<string, object> Info()
        {
            return new Dictionary<string, object> { { "name", "arkuzo" }, { "title", "Arkuzo" }, { "version", _version } };
        }

        private static object Describe(McpTool t)
        {
            Dictionary<string, object> notes = new Dictionary<string, object> { { "readOnlyHint", t.ReadOnly }, { "openWorldHint", t.OpenWorld } };
            if (!t.ReadOnly) notes["destructiveHint"] = t.Destructive;
            return new Dictionary<string, object> { { "name", t.Name }, { "title", t.Title }, { "description", t.Description }, { "inputSchema", t.Schema }, { "annotations", notes } };
        }

        private static async Task<Dictionary<string, object>> Call(McpTool tool, Dictionary<string, object> args)
        {
            string problem = Check(tool.Schema, args, "");
            try
            {
                if (problem != null) throw new McpError(problem);
                Task<object> run = tool.Run(args);
                if (await Task.WhenAny(run, Task.Delay(ToolMs)).ConfigureAwait(false) != run) throw new McpError("This took too long. Arkuzo may still be working on it.");
                object result = await run.ConfigureAwait(false);
                McpImage picture = result as McpImage;
                List<object> content = new List<object>();
                if (picture != null) content.Add(new Dictionary<string, object> { { "type", "image" }, { "data", Convert.ToBase64String(picture.Jpeg) }, { "mimeType", "image/jpeg" } });
                content.Add(new Dictionary<string, object> { { "type", "text" }, { "text", picture != null ? picture.Text : result as string ?? Json(result) } });
                return new Dictionary<string, object> { { "content", content }, { "isError", false } };
            }
            catch (Exception ex)
            {
                if (!(ex is McpError)) Log.Write("AI access, " + tool.Name, ex);
                return new Dictionary<string, object> { { "content", new List<object> { new Dictionary<string, object> { { "type", "text" }, { "text", ex.Message } } } }, { "isError", true } };
            }
        }

        /// <summary>Checks arguments against the part of JSON Schema the tools use. Null when they fit.</summary>
        internal static string Check(Dictionary<string, object> schema, object value, string where)
        {
            string type = Text(schema, "type"), at = where.Length == 0 ? "The arguments" : where;
            object v;
            if (type == "object")
            {
                Dictionary<string, object> d = value as Dictionary<string, object>;
                if (d == null) return at + " must be an object.";
                Dictionary<string, object> known = Map(schema, "properties");
                if (schema.TryGetValue("required", out v)) foreach (string key in (IEnumerable)v) if (!d.ContainsKey(key)) return "\"" + key + "\" is missing.";
                foreach (KeyValuePair<string, object> kv in d)
                {
                    Dictionary<string, object> part = Map(known, kv.Key) ?? Map(schema, "additionalProperties");
                    if (part == null)
                    {
                        if (known == null) continue;
                        return "There is no \"" + kv.Key + "\". Possible: " + string.Join(", ", known.Keys) + ".";
                    }
                    string wrong = Check(part, kv.Value, "\"" + kv.Key + "\"");
                    if (wrong != null) return wrong;
                }
                return null;
            }
            if (type == "array")
            {
                IEnumerable list = value as IEnumerable;
                if (list == null || value is string || value is Dictionary<string, object>) return at + " must be a list.";
                foreach (object o in list) { string wrong = Check(Map(schema, "items"), o, at); if (wrong != null) return wrong; }
                return null;
            }
            if (type == "string")
            {
                if (!(value is string)) return at + " must be a text.";
                if (schema.TryGetValue("enum", out v) && Array.IndexOf((string[])v, (string)value) < 0) return at + " must be one of: " + string.Join(", ", (string[])v) + ".";
                return null;
            }
            if (type == "boolean") return value is bool ? null : at + " must be true or false.";
            if (type == "number" || type == "integer")
            {
                if (!(value is int || value is long || value is decimal || value is double) || (type == "integer" && !(value is int))) return at + " must be a number.";
                double n = Convert.ToDouble(value, CultureInfo.InvariantCulture);
                if (schema.TryGetValue("minimum", out v) && n < Convert.ToDouble(v, CultureInfo.InvariantCulture) || schema.TryGetValue("maximum", out v) && n > Convert.ToDouble(v, CultureInfo.InvariantCulture))
                    return at + " must be from " + Convert.ToString(schema["minimum"], CultureInfo.InvariantCulture) + " to " + Convert.ToString(schema["maximum"], CultureInfo.InvariantCulture) + ".";
            }
            return null;
        }
    }
}
