using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

namespace Arkuzo
{
    // The network side of the AI access, spoken to byte by byte: who gets in, and what each protocol version is told.
    internal static class McpTest
    {
        private static int _failed, _calls, _port;
        private const string Key = "0123456789abcdef0123456789abcdef0123456789a";
        private const string Meta = "\"_meta\":{\"io.modelcontextprotocol/protocolVersion\":\"2026-07-28\",\"io.modelcontextprotocol/clientCapabilities\":{}}";

        private static void Check(bool ok, string what)
        {
            Console.WriteLine((ok ? "ok    " : "FAIL  ") + what);
            if (!ok) _failed++;
        }

        private static string Raw(byte[] request, int waitMs = 20000)
        {
            using (TcpClient c = new TcpClient())
            {
                c.Connect(IPAddress.Loopback, _port);
                c.ReceiveTimeout = waitMs;
                NetworkStream s = c.GetStream();
                s.Write(request, 0, request.Length);
                MemoryStream all = new MemoryStream();
                try { s.CopyTo(all); } catch (IOException) { }
                return Encoding.UTF8.GetString(all.ToArray());
            }
        }

        private static string Send(string body, string headers = "", string first = "POST /mcp HTTP/1.1", string host = null, string auth = "Bearer " + Key, string type = "application/json")
        {
            byte[] b = Encoding.UTF8.GetBytes(body);
            string head = first + "\r\nHost: " + (host ?? "127.0.0.1:" + _port) + "\r\n" + (auth == null ? "" : "Authorization: " + auth + "\r\n") + "Content-Type: " + type + "\r\nContent-Length: " + b.Length + "\r\n" + headers + "\r\n";
            byte[] h = Encoding.ASCII.GetBytes(head), all = new byte[h.Length + b.Length];
            h.CopyTo(all, 0);
            b.CopyTo(all, h.Length);
            return Raw(all);
        }

        private static int Status(string answer) { int n; return answer.Length > 12 && int.TryParse(answer.Substring(9, 3), out n) ? n : 0; }

        private static Dictionary<string, object> Body(string answer)
        {
            int i = answer.IndexOf("\r\n\r\n", StringComparison.Ordinal);
            return i < 0 || i + 4 >= answer.Length ? null : new JavaScriptSerializer { MaxJsonLength = int.MaxValue }.DeserializeObject(answer.Substring(i + 4)) as Dictionary<string, object>;
        }

        private static object At(object o, params string[] path)
        {
            foreach (string p in path)
            {
                object[] list = o as object[];
                Dictionary<string, object> d = o as Dictionary<string, object>;
                int n;
                if (list != null && int.TryParse(p, out n) && n < list.Length) o = list[n];
                else if (d == null || !d.TryGetValue(p, out o)) return null;
            }
            return o;
        }

        private static string Old(string method, string rest = "") { return "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"" + method + "\"" + rest + "}"; }
        private static string New(string method, string rest = "") { return Old(method, ",\"params\":{" + Meta + rest + "}"); }
        private static string Head(string method, string name = null) { return "MCP-Protocol-Version: 2026-07-28\r\nMcp-Method: " + method + "\r\n" + (name == null ? "" : "Mcp-Name: " + name + "\r\n"); }

        private static int Main(string[] args)
        {
            McpTool echo = new McpTool { Name = "echo", Title = "Echo", Description = "Says it back.", ReadOnly = true };
            echo.Schema = new Dictionary<string, object>
            {
                { "type", "object" }, { "additionalProperties", false }, { "required", new List<string> { "text" } },
                { "properties", new Dictionary<string, object>
                    {
                        { "text", new Dictionary<string, object> { { "type", "string" } } },
                        { "kind", new Dictionary<string, object> { { "type", "string" }, { "enum", new[] { "a", "b" } } } },
                        { "n", new Dictionary<string, object> { { "type", "number" }, { "minimum", 0 }, { "maximum", 1 } } }
                    } }
            };
            echo.Run = delegate(Dictionary<string, object> a) { Interlocked.Increment(ref _calls); return Task.FromResult<object>(a); };
            McpTool bad = new McpTool { Name = "bad", Title = "Bad", Description = "Fails.", Schema = new Dictionary<string, object> { { "type", "object" }, { "properties", new Dictionary<string, object>() } } };
            bad.Run = delegate { throw new McpError("Not today."); };
            McpTool shot = new McpTool { Name = "shot", Title = "Shot", Description = "A picture.", Schema = bad.Schema };
            shot.Run = delegate { return Task.FromResult<object>(new McpImage { Jpeg = new byte[3000000], Text = "here" }); };

            McpServer server = new McpServer(new List<McpTool> { echo, bad, shot }, "9.9.9", "Hello.");
            server.Start("127.0.0.1", 0, Key);
            _port = server.Port;

            // who gets in
            Check(Status(Send(Old("ping"))) == 200, "the key opens the door");
            string none = Send(Old("ping"), auth: null);
            Check(Status(none) == 401 && none.Contains("WWW-Authenticate"), "no key: 401");
            Check(Status(Send(Old("ping"), auth: "Bearer " + Key + "x")) == 401 && Status(Send(Old("ping"), auth: "Bearer ")) == 401 && Status(Send(Old("ping"), auth: "Bearer " + Key.Substring(1))) == 401, "wrong keys: 401");
            Check(Status(Send(Old("ping"), auth: null, first: "POST /mcp?key=" + Key + " HTTP/1.1")) == 401, "a key in the address does not count");
            Check(Status(Send(Old("ping"), "Origin: https://evil.example\r\n")) == 403 && Status(Send(Old("ping"), "Origin: null\r\n")) == 403, "web pages: 403, even with the key");
            Check(Status(Send(Old("ping"), host: "evil.example:" + _port)) == 403, "another name for this PC: 403");
            Check(Status(Send(Old("ping"), host: "localhost:" + _port)) == 200, "localhost is fine");
            Check(!Send(Old("ping")).Contains("Access-Control"), "no CORS header");
            Check(Status(Send("", first: "OPTIONS /mcp HTTP/1.1", auth: null)) == 401, "a preflight gets nothing");
            Check(Status(Send(Old("ping"), first: "POST /other HTTP/1.1")) == 404, "another path: 404");
            string get = Send("", first: "GET /mcp HTTP/1.1");
            Check(Status(get) == 405 && get.Contains("Allow: POST"), "GET: 405");
            Check(Status(Send(Old("ping"), type: "text/plain")) == 415, "not JSON: 415");
            Check(Status(Send(Old("ping"), "Host: evil.example\r\n")) == 400, "a header there twice: 400");
            Check(Status(Raw(Encoding.ASCII.GetBytes("POST /mcp HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer " + Key + "\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\n\r\n"))) == 411, "chunked: 411");
            Check(Status(Raw(Encoding.ASCII.GetBytes("POST /mcp HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer " + Key + "\r\nContent-Type: application/json\r\nContent-Length: 99999999\r\n\r\n"))) == 413, "too large: 413");
            Check(Status(Raw(Encoding.ASCII.GetBytes("POST /mcp HTTP/1.1\r\nX: " + new string('a', 17000)))) == 400, "endless headers: 400");
            Check(Status(Raw(Encoding.ASCII.GetBytes("hello\r\n\r\n"))) == 400, "no HTTP: 400");
            string expect = Send(Old("ping"), "Expect: 100-continue\r\n");
            Check(expect.StartsWith("HTTP/1.1 100 Continue\r\n\r\nHTTP/1.1 200", StringComparison.Ordinal), "Expect: 100-continue is answered");

            // the versions before 2026-07-28
            Dictionary<string, object> r = Body(Send(Old("initialize", ",\"params\":{\"protocolVersion\":\"2025-06-18\",\"capabilities\":{},\"clientInfo\":{\"name\":\"t\",\"version\":\"1\"}}")));
            Check((string)At(r, "result", "protocolVersion") == "2025-06-18" && (string)At(r, "result", "serverInfo", "name") == "arkuzo" && At(r, "result", "capabilities", "tools") != null, "initialize");
            r = Body(Send(Old("initialize", ",\"params\":{\"protocolVersion\":\"2099-01-01\"}")));
            Check((string)At(r, "result", "protocolVersion") == "2025-11-25", "initialize with an unknown version offers ours");
            string note = Send("{\"jsonrpc\":\"2.0\",\"method\":\"notifications/initialized\"}", "MCP-Protocol-Version: 2025-06-18\r\n");
            Check(Status(note) == 202 && note.EndsWith("\r\n\r\n", StringComparison.Ordinal), "a notification: 202 and nothing else");
            r = Body(Send(Old("tools/list"), "MCP-Protocol-Version: 2025-06-18\r\n"));
            Check((string)At(r, "result", "tools", "0", "name") == "echo" && true.Equals(At(r, "result", "tools", "0", "annotations", "readOnlyHint")) && At(r, "result", "resultType") == null, "tools/list");
            r = Body(Send(Old("tools/call", ",\"params\":{\"name\":\"echo\",\"arguments\":{\"text\":\"Grüße \\ud83c\\udf0a\"}}")));
            Check(((string)At(r, "result", "content", "0", "text")).Contains("Gr") && false.Equals(At(r, "result", "isError")), "tools/call");
            string unknown = Send(Old("nothing/here"));
            Check(Status(unknown) == 200 && (int)At(Body(unknown), "error", "code") == -32601, "an unknown method: -32601");

            // 2026-07-28
            r = Body(Send(New("server/discover"), Head("server/discover")));
            Check((string)At(r, "result", "resultType") == "complete" && (string)At(r, "result", "supportedVersions", "0") == "2026-07-28" && At(r, "result", "_meta", "io.modelcontextprotocol/serverInfo", "version") as string == "9.9.9", "server/discover");
            r = Body(Send(New("tools/list"), Head("tools/list")));
            Check((string)At(r, "result", "resultType") == "complete" && At(r, "result", "ttlMs") != null && (string)At(r, "result", "cacheScope") == "private" && ((object[])At(r, "result", "tools")).Length == 3, "tools/list, new");
            r = Body(Send(New("tools/call", ",\"name\":\"echo\",\"arguments\":{\"text\":\"x\"}"), Head("tools/call", "echo")));
            Check((string)At(r, "result", "resultType") == "complete" && At(r, "result", "content", "0", "text") as string == "{\"text\":\"x\"}", "tools/call, new");
            Check(Status(Send(New("tools/call", ",\"name\":\"echo\",\"arguments\":{\"text\":\"x\"}"), Head("tools/call", "=?base64?ZWNobw==?="))) == 200, "a name in base64");
            string wrong = Send(New("tools/call", ",\"name\":\"echo\",\"arguments\":{\"text\":\"x\"}"), Head("tools/call", "bad"));
            Check(Status(wrong) == 400 && (int)At(Body(wrong), "error", "code") == -32020, "header and message name different tools: -32020");
            wrong = Send(New("tools/list"), Head("tools/call"));
            Check(Status(wrong) == 400 && (int)At(Body(wrong), "error", "code") == -32020, "header and message name different methods: -32020");
            wrong = Send(New("tools/list"));
            Check(Status(wrong) == 400 && (int)At(Body(wrong), "error", "code") == -32020, "without the version header: -32020");
            wrong = Send(New("tools/list").Replace("2026-07-28", "2031-01-01"), Head("tools/list").Replace("2026-07-28", "2031-01-01"));
            Check(Status(wrong) == 400 && (int)At(Body(wrong), "error", "code") == -32022 && (string)At(Body(wrong), "error", "data", "supported", "0") == "2026-07-28", "a version we do not speak: -32022");
            wrong = Send(Old("tools/list", ",\"params\":{\"_meta\":{\"io.modelcontextprotocol/protocolVersion\":\"2026-07-28\"}}"), Head("tools/list"));
            Check(Status(wrong) == 400 && (int)At(Body(wrong), "error", "code") == -32602, "without the capabilities: -32602");
            wrong = Send(New("nothing"), Head("nothing"));
            Check(Status(wrong) == 404 && (int)At(Body(wrong), "error", "code") == -32601, "an unknown method, new: 404 and -32601");
            wrong = Send(New("initialize"), Head("initialize"));
            Check(Status(wrong) == 200, "initialize always works");

            // broken messages and arguments
            Check((int)At(Body(Send("{oops")), "error", "code") == -32700, "broken JSON: -32700");
            Check((int)At(Body(Send("[" + Old("ping") + "]")), "error", "code") == -32600, "a list of messages: -32600");
            Check((int)At(Body(Send(new string('[', 5000))), "error", "code") == -32700, "nested without end: -32700");
            int before = _calls;
            foreach (string a in new[] { "{}", "{\"text\":5}", "{\"text\":\"x\",\"kind\":\"c\"}", "{\"text\":\"x\",\"n\":2}", "{\"text\":\"x\",\"n\":\"1\"}", "{\"text\":\"x\",\"more\":1}" })
            {
                r = Body(Send(Old("tools/call", ",\"params\":{\"name\":\"echo\",\"arguments\":" + a + "}")));
                Check(true.Equals(At(r, "result", "isError")), "refused: " + a + " -> " + At(r, "result", "content", "0", "text"));
            }
            Check(_calls == before, "none of them reached the tool");
            r = Body(Send(Old("tools/call", ",\"params\":{\"name\":\"bad\"}")));
            Check(true.Equals(At(r, "result", "isError")) && (string)At(r, "result", "content", "0", "text") == "Not today.", "a tool that fails says why");
            Check((int)At(Body(Send(Old("tools/call", ",\"params\":{\"name\":\"none\"}"))), "error", "code") == -32602, "an unknown tool: -32602");
            r = Body(Send(Old("tools/call", ",\"params\":{\"name\":\"shot\"}")));
            Check((string)At(r, "result", "content", "0", "type") == "image" && ((string)At(r, "result", "content", "0", "data")).Length == 4000000, "a large picture arrives whole");

            // many at once, a silent one, and off
            Task<int>[] many = new Task<int>[12];
            for (int i = 0; i < many.Length; i++) many[i] = Task.Run(delegate { return Status(Send(Old("ping"))); });
            Task.WaitAll(many);
            Check(Array.TrueForAll(many, delegate(Task<int> t) { return t.Result == 200; }), "twelve at once");
            DateTime start = DateTime.UtcNow;
            Raw(Encoding.ASCII.GetBytes("POST /mcp HT"));
            double silent = (DateTime.UtcNow - start).TotalSeconds;
            Check(silent > 10 && silent < 18, "who says nothing more is cut off after " + (int)silent + " s");
            bool taken = false;
            try { new McpServer(new List<McpTool>(), "1", "").Start("127.0.0.1", _port, Key); } catch (SocketException) { taken = true; }
            Check(taken, "a taken port is an error, not a second server");
            // What Arkuzo starts, such as its next version after an update, must not hold the port.
            using (System.Diagnostics.Process child = System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo("ping.exe", "-n 30 127.0.0.1") { UseShellExecute = false, CreateNoWindow = true }))
            {
                server.Stop();
                McpServer next = new McpServer(new List<McpTool>(), "1", "");
                try { next.Start("127.0.0.1", _port, Key); } catch (SocketException) { }
                Check(next.Running, "a program it started does not keep the port");
                next.Dispose();
                TcpListener left = new TcpListener(IPAddress.Loopback, _port);
                left.Start();
                System.Diagnostics.Stopwatch w = System.Diagnostics.Stopwatch.StartNew();
                using (System.IO.Pipes.AnonymousPipeServerStream pipe = new System.IO.Pipes.AnonymousPipeServerStream(System.IO.Pipes.PipeDirection.Out, HandleInheritability.Inheritable))
                {
                    System.IO.Pipes.AnonymousPipeClientStream reader = new System.IO.Pipes.AnonymousPipeClientStream(System.IO.Pipes.PipeDirection.In, pipe.ClientSafePipeHandle);
                    System.Threading.Thread waits = new System.Threading.Thread(delegate() { reader.ReadByte(); }) { IsBackground = true };
                    waits.Start();
                    System.Threading.Thread.Sleep(200);
                    w.Restart();
                    Task look = Task.Run(delegate { McpServer.CloseInherited(); });
                    Check(look.Wait(5000), "a pipe somebody is reading from does not stop the search");
                    Console.WriteLine("      looking for inherited listeners: " + w.ElapsedMilliseconds + " ms");
                    pipe.WriteByte(1);
                    waits.Join(2000);
                }
                try { next.Start("127.0.0.1", _port, Key); } catch (SocketException) { }
                Check(next.Running, "a listener left by an older version is closed");
                next.Dispose();
                child.Kill();
            }
            bool closed = false;
            try { using (TcpClient c = new TcpClient()) c.Connect(IPAddress.Loopback, _port); } catch (SocketException) { closed = true; }
            Check(closed && !server.Running, "off: nothing listens");

            // the settings
            string dir = Path.Combine(Path.GetTempPath(), "arkuzo-mcp-" + Guid.NewGuid().ToString("N")), file = Path.Combine(dir, "ai-access.json");
            try
            {
                McpSettings s = McpSettings.Load(file);
                Check(!s.Enabled && s.Address == "127.0.0.1" && s.Port == McpSettings.DefaultPort && s.Key.Length == 43, "off and only this PC at first");
                s.Enabled = true;
                s.Address = "192.168.1.20";
                s.Save(file);
                McpSettings again = McpSettings.Load(file);
                Check(again.Enabled && again.Address == "192.168.1.20" && again.Key == s.Key, "settings are kept");
                File.WriteAllText(file, "{\"Enabled\":true,\"Address\":\"0.0.0.0x\",\"Port\":1,\"Key\":\"short\"}");
                again = McpSettings.Load(file);
                Check(!again.Enabled && again.Address == "127.0.0.1" && again.Port == McpSettings.DefaultPort && again.Key.Length == 43, "a broken key switches it off");
                File.WriteAllText(file, "no json");
                Check(!McpSettings.Load(file).Enabled, "a broken file switches it off");
            }
            finally { Directory.Delete(dir, true); }

            Console.WriteLine(_failed == 0 ? "ALL PASSED" : _failed + " FAILED");
            return _failed;
        }
    }
}
