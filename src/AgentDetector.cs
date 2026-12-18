using System;
using System.Collections.Generic;
using System.Management;

namespace Arkuzo
{
    internal sealed class AgentDetector
    {
        private sealed class ProcNode
        {
            public int Pid;
            public int Ppid;
            public string Name;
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

        public List<Dictionary<string, object>> Scan(Dictionary<int, double> procCpuPct)
        {
            List<Dictionary<string, object>> result = new List<Dictionary<string, object>>();
            Dictionary<int, ProcNode> byPid = new Dictionary<int, ProcNode>();
            Dictionary<int, List<int>> childrenByPid = new Dictionary<int, List<int>>();
            DateTime nowUtc = DateTime.UtcNow;

            try
            {
                using (ManagementObjectSearcher searcher = new ManagementObjectSearcher(
                    "SELECT ProcessId, ParentProcessId, Name, CommandLine, WorkingSetSize, CreationDate FROM Win32_Process"))
                {
                    using (ManagementObjectCollection moc = searcher.Get())
                    {
                        foreach (ManagementBaseObject obj in moc)
                        {
                            try
                            {
                                int pid = Convert.ToInt32(obj["ProcessId"]);
                                if (pid <= 0) continue;
                                int ppid = obj["ParentProcessId"] != null ? Convert.ToInt32(obj["ParentProcessId"]) : 0;
                                string name = Convert.ToString(obj["Name"] ?? "");
                                string cmd = Convert.ToString(obj["CommandLine"] ?? "");
                                long ws = obj["WorkingSetSize"] != null ? Convert.ToInt64(obj["WorkingSetSize"]) : 0L;

                                long uptime = 0;
                                object cdate = obj["CreationDate"];
                                if (cdate != null)
                                {
                                    try
                                    {
                                        DateTime dt = ManagementDateTimeConverter.ToDateTime(Convert.ToString(cdate)).ToUniversalTime();
                                        uptime = Math.Max(0L, (long)(nowUtc - dt).TotalSeconds);
                                    }
                                    catch { }
                                }

                                ProcNode node = new ProcNode();
                                node.Pid = pid;
                                node.Ppid = ppid;
                                node.Name = name;
                                node.NameLower = name.ToLowerInvariant();
                                node.CmdLower = cmd.ToLowerInvariant();
                                node.MemMb = ws / 1048576L;
                                node.UptimeSec = uptime;

                                string fKey, fName;
                                if (TryClassify(node.NameLower, node.CmdLower, out fKey, out fName))
                                {
                                    node.FamilyKey = fKey;
                                    node.FamilyName = fName;
                                }

                                byPid[pid] = node;
                                List<int> list;
                                if (!childrenByPid.TryGetValue(ppid, out list))
                                {
                                    list = new List<int>();
                                    childrenByPid[ppid] = list;
                                }
                                list.Add(pid);
                            }
                            catch { }
                            finally
                            {
                                IDisposable disp = obj as IDisposable;
                                if (disp != null) disp.Dispose();
                            }
                        }
                    }
                }
            }
            catch
            {
                return result;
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
