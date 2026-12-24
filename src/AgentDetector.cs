using System;
using System.Collections.Generic;
using System.Management;
using System.Runtime.InteropServices;

namespace Arkuzo
{
    internal sealed class AgentDetector
    {
        private sealed class ProcNode
        {
            public int Pid;
            public int Ppid;
            public string NameLower;
            public string CmdLower;
            public long MemMb;
            public long UptimeSec;
            public string FamilyKey;
            public string FamilyName;
        }

        private static readonly HashSet<string> ToolNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "powershell.exe", "pwsh.exe", "cmd.exe", "git.exe", "rg.exe",
            "node.exe", "python.exe", "python3.exe", "csc.exe", "cargo.exe",
            "npm.exe", "npx.exe", "bun.exe", "dotnet.exe", "rustc.exe"
        };

        private sealed class KnownProcess
        {
            public int Ppid;
            public string Name, Command;
            public DateTime StartedUtc;
        }

        private readonly Dictionary<int, KnownProcess> _known = new Dictionary<int, KnownProcess>();

        // Must name every program TryClassify can recognise.
        private static readonly HashSet<string> Candidates = new HashSet<string>
        {
            "node.exe", "bun.exe", "python.exe", "python3.exe", "claude.exe", "antigravity.exe", "cursor.exe",
            "windsurf.exe", "gemini.exe", "opencode.exe", "aider.exe", "copilot.exe", "ollama.exe"
        };

        private static bool MayBeAgent(string name)
        {
            return Candidates.Contains(name) || name.StartsWith("codex", StringComparison.Ordinal);
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct ProcessEntry
        {
            public uint Size, Usage, Pid;
            public IntPtr Heap;
            public uint Module, Threads, Ppid;
            public int Priority;
            public uint Flags;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string Name;
        }

        [DllImport("kernel32.dll", SetLastError = true)] private static extern IntPtr CreateToolhelp32Snapshot(uint flags, uint pid);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] private static extern bool Process32FirstW(IntPtr snapshot, ref ProcessEntry entry);
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] private static extern bool Process32NextW(IntPtr snapshot, ref ProcessEntry entry);
        [DllImport("kernel32.dll")] private static extern bool CloseHandle(IntPtr handle);

        private static List<ProcNode> Snapshot()
        {
            List<ProcNode> list = new List<ProcNode>();
            IntPtr snap = CreateToolhelp32Snapshot(2, 0);
            if (snap == new IntPtr(-1)) return list;
            try
            {
                ProcessEntry e = new ProcessEntry();
                e.Size = (uint)Marshal.SizeOf(typeof(ProcessEntry));
                for (bool more = Process32FirstW(snap, ref e); more; more = Process32NextW(snap, ref e))
                {
                    if (e.Pid == 0) continue;
                    ProcNode node = new ProcNode();
                    node.Pid = (int)e.Pid;
                    node.Ppid = (int)e.Ppid;
                    node.NameLower = e.Name.ToLowerInvariant();
                    node.CmdLower = "";
                    list.Add(node);
                }
            }
            finally { CloseHandle(snap); }
            return list;
        }

        private void ReadCommandLines()
        {
            string where = "Name LIKE 'codex%'";
            foreach (string name in Candidates) where += " OR Name='" + name + "'";
            try
            {
                using (ManagementObjectSearcher searcher = new ManagementObjectSearcher(
                    "SELECT ProcessId, ParentProcessId, Name, CommandLine, CreationDate FROM Win32_Process WHERE " + where))
                using (ManagementObjectCollection found = searcher.Get())
                {
                    foreach (ManagementBaseObject obj in found)
                    {
                        using (obj)
                        {
                            KnownProcess known = new KnownProcess();
                            known.Ppid = Convert.ToInt32(obj["ParentProcessId"] ?? 0);
                            known.Name = Convert.ToString(obj["Name"] ?? "").ToLowerInvariant();
                            known.Command = Convert.ToString(obj["CommandLine"] ?? "").ToLowerInvariant();
                            known.StartedUtc = obj["CreationDate"] == null ? DateTime.UtcNow
                                : ManagementDateTimeConverter.ToDateTime(Convert.ToString(obj["CreationDate"])).ToUniversalTime();
                            _known[Convert.ToInt32(obj["ProcessId"])] = known;
                        }
                    }
                }
            }
            catch (Exception ex) { Log.Write("agents", ex); }
        }

        public List<Dictionary<string, object>> Scan(Dictionary<int, double> procCpuPct, Dictionary<int, long> procMemMb)
        {
            List<Dictionary<string, object>> result = new List<Dictionary<string, object>>();
            Dictionary<int, ProcNode> byPid = new Dictionary<int, ProcNode>();
            Dictionary<int, List<int>> childrenByPid = new Dictionary<int, List<int>>();
            DateTime nowUtc = DateTime.UtcNow;

            // The process list itself is cheap. Command lines are not, and they never change: each is asked for once.
            bool unknown = false;
            foreach (ProcNode node in Snapshot())
            {
                byPid[node.Pid] = node;
                KnownProcess known;
                if (MayBeAgent(node.NameLower) && (!_known.TryGetValue(node.Pid, out known) || known.Ppid != node.Ppid || known.Name != node.NameLower)) unknown = true;
                long mem;
                if (procMemMb != null && procMemMb.TryGetValue(node.Pid, out mem)) node.MemMb = mem;
                List<int> list;
                if (!childrenByPid.TryGetValue(node.Ppid, out list)) childrenByPid[node.Ppid] = list = new List<int>();
                list.Add(node.Pid);
            }
            if (unknown) ReadCommandLines();
            foreach (int pid in new List<int>(_known.Keys))
            {
                ProcNode node;
                KnownProcess known = _known[pid];
                if (!byPid.TryGetValue(pid, out node) || node.NameLower != known.Name || node.Ppid != known.Ppid) { _known.Remove(pid); continue; }
                node.CmdLower = known.Command;
                node.UptimeSec = Math.Max(0L, (long)(nowUtc - known.StartedUtc).TotalSeconds);
                string fKey, fName;
                if (TryClassify(node.NameLower, node.CmdLower, out fKey, out fName))
                {
                    node.FamilyKey = fKey;
                    node.FamilyName = fName;
                }
            }

            // Collect candidate roots and collapse any descendant that shares an ancestor of the same agent family
            List<ProcNode> roots = new List<ProcNode>();
            foreach (KeyValuePair<int, ProcNode> kv in byPid)
            {
                ProcNode cand = kv.Value;
                if (string.IsNullOrEmpty(cand.FamilyKey)) continue;
                if (HasSameFamilyAncestor(cand, byPid)) continue;
                roots.Add(cand);
            }

            // Roll up CPU, memory, and subprocess count across each root's descendant tree
            for (int i = 0; i < roots.Count; i++)
            {
                ProcNode root = roots[i];
                double totalCpu = 0;
                long totalMem = 0;
                int subprocs = 0;
                bool activeTools = false;

                HashSet<int> visited = new HashSet<int>();
                Queue<int> queue = new Queue<int>();
                queue.Enqueue(root.Pid);
                visited.Add(root.Pid);

                while (queue.Count > 0)
                {
                    int curPid = queue.Dequeue();
                    ProcNode cur;
                    if (byPid.TryGetValue(curPid, out cur))
                    {
                        totalMem += cur.MemMb;
                        double pCpu = 0;
                        if (procCpuPct != null && procCpuPct.TryGetValue(curPid, out pCpu))
                        {
                            totalCpu += pCpu;
                        }
                        if (curPid != root.Pid)
                        {
                            subprocs++;
                            if (ToolNames.Contains(cur.NameLower) && pCpu > 0.05)
                            {
                                activeTools = true;
                            }
                        }
                    }

                    List<int> kids;
                    if (childrenByPid.TryGetValue(curPid, out kids))
                    {
                        for (int k = 0; k < kids.Count; k++)
                        {
                            int kidPid = kids[k];
                            if (!visited.Contains(kidPid))
                            {
                                visited.Add(kidPid);
                                queue.Enqueue(kidPid);
                            }
                        }
                    }
                }

                string status = (totalCpu >= 1.5 || activeTools) ? "Working" : "Running";
                Dictionary<string, object> row = new Dictionary<string, object>();
                row["key"] = root.FamilyKey;
                row["name"] = root.FamilyName;
                row["pid"] = root.Pid;
                row["status"] = status;
                row["cpu"] = Math.Round(totalCpu, 1);
                row["mem"] = totalMem;
                row["subprocs"] = subprocs;
                row["uptime"] = root.UptimeSec;
                result.Add(row);
            }

            result.Sort(delegate(Dictionary<string, object> a, Dictionary<string, object> b)
            {
                bool wa = string.Equals(Convert.ToString(a["status"]), "Working", StringComparison.Ordinal);
                bool wb = string.Equals(Convert.ToString(b["status"]), "Working", StringComparison.Ordinal);
                if (wa != wb) return wb.CompareTo(wa);
                int cmpCpu = Convert.ToDouble(b["cpu"]).CompareTo(Convert.ToDouble(a["cpu"]));
                if (cmpCpu != 0) return cmpCpu;
                return Convert.ToInt64(b["mem"]).CompareTo(Convert.ToInt64(a["mem"]));
            });

            if (result.Count > 8) result.RemoveRange(8, result.Count - 8);
            return result;
        }

        private static bool HasSameFamilyAncestor(ProcNode node, Dictionary<int, ProcNode> byPid)
        {
            HashSet<int> seen = new HashSet<int>();
            seen.Add(node.Pid);
            int curPpid = node.Ppid;
            for (int hop = 0; hop < 12; hop++)
            {
                if (curPpid <= 0 || seen.Contains(curPpid)) break;
                seen.Add(curPpid);
                ProcNode anc;
                if (!byPid.TryGetValue(curPpid, out anc)) break;
                if (string.Equals(anc.FamilyKey, node.FamilyKey, StringComparison.Ordinal))
                {
                    return true;
                }
                curPpid = anc.Ppid;
            }
            return false;
        }

        private static bool TryClassify(string exe, string cmd, out string key, out string displayName)
        {
            key = null;
            displayName = null;

            if (string.IsNullOrEmpty(exe)) return false;

            // Never classify shells, system utilities, Arkuzo itself, or MCP/language servers
            if (exe == "cmd.exe" || exe == "powershell.exe" || exe == "pwsh.exe" || exe == "conhost.exe" ||
                exe == "wt.exe" || exe == "rg.exe" || exe == "git.exe" || exe == "crashpad_handler.exe" ||
                exe == "arkuzo.exe" || exe == "ollama_llama_server.exe")
            {
                return false;
            }
            if (cmd.IndexOf("mcp-server", StringComparison.Ordinal) >= 0 ||
                cmd.IndexOf("sidecar_sdk", StringComparison.Ordinal) >= 0 ||
                cmd.IndexOf("language_server", StringComparison.Ordinal) >= 0 ||
                cmd.IndexOf("--type=", StringComparison.Ordinal) >= 0)
            {
                return false;
            }

            bool isJsRuntime = (exe == "node.exe" || exe == "bun.exe");
            bool isPyRuntime = (exe == "python.exe" || exe == "python3.exe");

            // Codex
            if (exe == "codex.exe" || exe.StartsWith("codex-", StringComparison.Ordinal) || exe.StartsWith("codex_", StringComparison.Ordinal) ||
                (isJsRuntime && cmd.IndexOf("codex-exec", StringComparison.Ordinal) < 0 &&
                 (cmd.IndexOf("@openai/codex", StringComparison.Ordinal) >= 0 ||
                  cmd.IndexOf("@openai\\codex", StringComparison.Ordinal) >= 0 ||
                  cmd.IndexOf("\\codex\\bin", StringComparison.Ordinal) >= 0 ||
                  cmd.IndexOf("codex.js", StringComparison.Ordinal) >= 0 ||
                  cmd.IndexOf("codex.mjs", StringComparison.Ordinal) >= 0 ||
                  cmd.IndexOf("\\.bin\\codex", StringComparison.Ordinal) >= 0)))
            {
                key = "codex";
                displayName = "Codex";
                return true;
            }

            // Claude Code
            if (exe == "claude.exe" ||
                (isJsRuntime &&
                 (cmd.IndexOf("@anthropic-ai/claude-code", StringComparison.Ordinal) >= 0 ||
                  cmd.IndexOf("@anthropic-ai\\claude-code", StringComparison.Ordinal) >= 0 ||
                  cmd.IndexOf("\\claude-code\\", StringComparison.Ordinal) >= 0 ||
                  cmd.IndexOf("\\claude\\cli.js", StringComparison.Ordinal) >= 0)))
            {
                key = "claude";
                displayName = "Claude Code";
                return true;
            }

            // Antigravity
            if (exe == "antigravity.exe")
            {
                key = "antigravity";
                displayName = "Antigravity";
                return true;
            }

            // Cursor
            if (exe == "cursor.exe")
            {
                key = "cursor";
                displayName = "Cursor";
                return true;
            }

            // Windsurf
            if (exe == "windsurf.exe")
            {
                key = "windsurf";
                displayName = "Windsurf";
                return true;
            }

            // Gemini CLI
            if (exe == "gemini.exe" ||
                (exe == "node.exe" &&
                 (cmd.IndexOf("@google/gemini-cli", StringComparison.Ordinal) >= 0 ||
                  cmd.IndexOf("@google\\gemini-cli", StringComparison.Ordinal) >= 0 ||
                  cmd.IndexOf("gemini-cli", StringComparison.Ordinal) >= 0)))
            {
                key = "gemini";
                displayName = "Gemini CLI";
                return true;
            }

            // OpenCode
            if (exe == "opencode.exe" ||
                (isJsRuntime && cmd.IndexOf("opencode", StringComparison.Ordinal) >= 0 && cmd.IndexOf("mcp", StringComparison.Ordinal) < 0))
            {
                key = "opencode";
                displayName = "OpenCode";
                return true;
            }

            // Aider
            if (exe == "aider.exe" ||
                (isPyRuntime && (cmd.IndexOf("-m aider", StringComparison.Ordinal) >= 0 || cmd.IndexOf("\\aider", StringComparison.Ordinal) >= 0)))
            {
                key = "aider";
                displayName = "Aider";
                return true;
            }

            // Copilot CLI
            if (exe == "copilot.exe" ||
                (exe == "node.exe" && (cmd.IndexOf("@github/copilot", StringComparison.Ordinal) >= 0 || cmd.IndexOf("copilot-cli", StringComparison.Ordinal) >= 0)))
            {
                key = "copilot";
                displayName = "Copilot CLI";
                return true;
            }

            // Ollama
            if (exe == "ollama.exe" && (cmd.IndexOf("serve", StringComparison.Ordinal) >= 0 || cmd.Trim() == "ollama" || cmd.Trim().EndsWith("ollama.exe\"", StringComparison.Ordinal)))
            {
                key = "ollama";
                displayName = "Ollama";
                return true;
            }

            return false;
        }
    }
}
