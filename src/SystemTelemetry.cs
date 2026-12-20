using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using System.Threading;
using System.Web.Script.Serialization;
using Microsoft.Win32;

namespace Arkuzo
{
    internal sealed class SystemTelemetry : IDisposable
    {
        [StructLayout(LayoutKind.Sequential)]
        private struct FILETIME
        {
            public uint dwLowDateTime;
            public uint dwHighDateTime;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct MEMORYSTATUSEX
        {
            public uint dwLength;
            public uint dwMemoryLoad;
            public ulong ullTotalPhys;
            public ulong ullAvailPhys;
            public ulong ullTotalPageFile;
            public ulong ullAvailPageFile;
            public ulong ullTotalVirtual;
            public ulong ullAvailVirtual;
            public ulong ullAvailExtendedVirtual;
        }

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool GetSystemTimes(out FILETIME lpIdleTime, out FILETIME lpKernelTime, out FILETIME lpUserTime);

        [DllImport("kernel32.dll", SetLastError = true)]
        private static extern bool GlobalMemoryStatusEx(ref MEMORYSTATUSEX lpBuffer);

        [DllImport("kernel32.dll")]
        private static extern ulong GetTickCount64();

        private readonly JavaScriptSerializer _json = new JavaScriptSerializer();
        private readonly System.Threading.Timer _timer;
        private readonly string _hostName;
        private readonly string _cpuName;
        private readonly string _nvidiaSmi;
        private readonly int _procCount;

        private ulong _prevIdle, _prevKernel, _prevUser;
        private long _prevRx, _prevTx;
        private DateTime _prevNetAt = DateTime.MinValue;
        private Dictionary<int, TimeSpan> _prevProcCpu = new Dictionary<int, TimeSpan>();
        private DateTime _prevProcAt = DateTime.MinValue;

        private int _tickCount;
        private Dictionary<string, object> _cachedGpu;
        private List<Dictionary<string, object>> _cachedDisks = new List<Dictionary<string, object>>();
        private List<Dictionary<string, object>> _cachedTop = new List<Dictionary<string, object>>();
        private List<Dictionary<string, object>> _cachedAgents = new List<Dictionary<string, object>>();
        private Dictionary<int, double> _lastProcCpuPct = new Dictionary<int, double>();
        private readonly AgentDetector _agents = new AgentDetector();
        private bool _agentsEnabled;
        private volatile bool _paused = true;
        private int _running;

        public event Action<string> TelemetryReady;

        public SystemTelemetry()
        {
            _hostName = Environment.MachineName;
            _cpuName = ReadCpuName();
            _procCount = Math.Max(1, Environment.ProcessorCount);
            string smi = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), "nvidia-smi.exe");
            _nvidiaSmi = File.Exists(smi) ? smi : null;

            ReadCpuPercent();
            ReadNetworkRates();

            _timer = new System.Threading.Timer(OnTick, null, Timeout.Infinite, Timeout.Infinite);
        }

        public void SetPaused(bool paused)
        {
            if (_paused == paused) return;
            _paused = paused;
            _timer.Change(paused ? Timeout.Infinite : 400, paused ? Timeout.Infinite : 2500);
        }

        public void SetAgentsEnabled(bool enabled)
        {
            if (_agentsEnabled == enabled) return;
            _agentsEnabled = enabled;
            if (!enabled)
            {
                _cachedAgents = new List<Dictionary<string, object>>();
            }
            else
            {
                _tickCount = 0;
            }
        }

        private void OnTick(object state)
        {
            if (_paused) return;
            if (Interlocked.Exchange(ref _running, 1) == 1) return;
            try
            {
                _tickCount++;
                double cpu = ReadCpuPercent();
                double memUsed, memTotal;
                ReadMemory(out memUsed, out memTotal);
                long[] net = ReadNetworkRates();

                if (_tickCount % 2 == 1)
                {
                    _cachedGpu = ReadGpu();
                    _cachedTop = ReadTopProcesses();
                    if (_agentsEnabled)
                    {
                        _cachedAgents = _agents.Scan(_lastProcCpuPct);
                    }
                    else if (_cachedAgents.Count > 0)
                    {
                        _cachedAgents = new List<Dictionary<string, object>>();
                    }
                }
                if (_tickCount % 12 == 1)
                {
                    _cachedDisks = ReadDisks();
                }

                Dictionary<string, object> payload = new Dictionary<string, object>();
                payload["host"] = _hostName;
                payload["cpuName"] = _cpuName;
                payload["cpu"] = Math.Round(cpu, 1);
                payload["memUsed"] = Math.Round(memUsed, 1);
                payload["memTotal"] = Math.Round(memTotal, 1);
                payload["gpu"] = _cachedGpu;
                payload["disks"] = _cachedDisks;
                payload["down"] = net[0];
                payload["up"] = net[1];
                payload["uptime"] = (long)(GetTickCount64() / 1000UL);
                payload["top"] = _cachedTop;
                payload["agents"] = _cachedAgents;

                string json = _json.Serialize(payload);
                if (!_paused && TelemetryReady != null) TelemetryReady(json);
            }
            catch { }
            finally
            {
                Interlocked.Exchange(ref _running, 0);
            }
        }

        private static string ReadCpuName()
        {
            try
            {
                using (RegistryKey k = Registry.LocalMachine.OpenSubKey(@"HARDWARE\DESCRIPTION\System\CentralProcessor\0"))
                {
                    if (k != null)
                    {
                        string s = Convert.ToString(k.GetValue("ProcessorNameString") ?? "");
                        return s.Replace("(R)", "").Replace("(TM)", "").Replace("CPU", "").Trim();
                    }
                }
            }
            catch { }
            return "CPU";
        }

        private static ulong ToUInt64(FILETIME ft)
        {
            return ((ulong)ft.dwHighDateTime << 32) | ft.dwLowDateTime;
        }

        private double ReadCpuPercent()
        {
            FILETIME idleFt, kernelFt, userFt;
            if (!GetSystemTimes(out idleFt, out kernelFt, out userFt)) return 0;
            ulong idle = ToUInt64(idleFt);
            ulong kernel = ToUInt64(kernelFt);
            ulong user = ToUInt64(userFt);

            ulong dIdle = idle - _prevIdle;
            ulong dKernel = kernel - _prevKernel;
            ulong dUser = user - _prevUser;
            _prevIdle = idle;
            _prevKernel = kernel;
            _prevUser = user;

            ulong total = dKernel + dUser;
            if (total == 0) return 0;
            double busy = (double)(total - dIdle) / total * 100.0;
            return Math.Max(0, Math.Min(100, busy));
        }

        private static void ReadMemory(out double usedGb, out double totalGb)
        {
            MEMORYSTATUSEX ms = new MEMORYSTATUSEX();
            ms.dwLength = (uint)Marshal.SizeOf(typeof(MEMORYSTATUSEX));
            if (GlobalMemoryStatusEx(ref ms))
            {
                totalGb = ms.ullTotalPhys / 1073741824.0;
                usedGb = (ms.ullTotalPhys - ms.ullAvailPhys) / 1073741824.0;
            }
            else
            {
                totalGb = 16;
                usedGb = 0;
            }
        }

        private long[] ReadNetworkRates()
        {
            long rx = 0, tx = 0;
            try
            {
                NetworkInterface[] nics = NetworkInterface.GetAllNetworkInterfaces();
                for (int i = 0; i < nics.Length; i++)
                {
                    NetworkInterface nic = nics[i];
                    if (nic.OperationalStatus != OperationalStatus.Up) continue;
                    if (nic.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;
                    IPInterfaceStatistics st = nic.GetIPStatistics();
                    rx += st.BytesReceived;
                    tx += st.BytesSent;
                }
            }
            catch { }

            DateTime now = DateTime.UtcNow;
            long downRate = 0, upRate = 0;
            if (_prevNetAt != DateTime.MinValue)
            {
                double secs = (now - _prevNetAt).TotalSeconds;
                if (secs > 0.2)
                {
                    downRate = Math.Max(0, (long)((rx - _prevRx) / secs));
                    upRate = Math.Max(0, (long)((tx - _prevTx) / secs));
                }
            }
            _prevRx = rx;
            _prevTx = tx;
            _prevNetAt = now;
            return new long[] { downRate, upRate };
        }

        private Dictionary<string, object> ReadGpu()
        {
            if (_nvidiaSmi == null) return null;
            try
            {
                ProcessStartInfo psi = new ProcessStartInfo();
                psi.FileName = _nvidiaSmi;
                psi.Arguments = "--query-gpu=name,utilization.gpu,temperature.gpu,memory.used,memory.total,power.draw --format=csv,noheader,nounits";
                psi.UseShellExecute = false;
                psi.RedirectStandardOutput = true;
                psi.CreateNoWindow = true;
                using (Process p = Process.Start(psi))
                {
                    string line = p.StandardOutput.ReadLine();
                    p.WaitForExit(1500);
                    if (string.IsNullOrEmpty(line)) return null;
                    string[] parts = line.Split(',');
                    if (parts.Length < 6) return null;

                    double load, temp, memU, memT, pwr;
                    double.TryParse(parts[1].Trim(), NumberStyles.Any, CultureInfo.InvariantCulture, out load);
                    double.TryParse(parts[2].Trim(), NumberStyles.Any, CultureInfo.InvariantCulture, out temp);
                    double.TryParse(parts[3].Trim(), NumberStyles.Any, CultureInfo.InvariantCulture, out memU);
                    double.TryParse(parts[4].Trim(), NumberStyles.Any, CultureInfo.InvariantCulture, out memT);
                    double.TryParse(parts[5].Trim(), NumberStyles.Any, CultureInfo.InvariantCulture, out pwr);

                    Dictionary<string, object> g = new Dictionary<string, object>();
                    g["name"] = parts[0].Trim();
                    g["load"] = load;
                    g["temp"] = temp;
                    g["memUsed"] = memU;
                    g["memTotal"] = memT;
                    g["power"] = pwr;
                    return g;
                }
            }
            catch { return null; }
        }

        private static List<Dictionary<string, object>> ReadDisks()
        {
            List<Dictionary<string, object>> list = new List<Dictionary<string, object>>();
            try
            {
                DriveInfo[] drives = DriveInfo.GetDrives();
                for (int i = 0; i < drives.Length; i++)
                {
                    DriveInfo d = drives[i];
                    if (!d.IsReady || d.DriveType != DriveType.Fixed) continue;
                    Dictionary<string, object> item = new Dictionary<string, object>();
                    item["name"] = d.Name.TrimEnd('\\');
                    item["total"] = Math.Round(d.TotalSize / 1073741824.0, 1);
                    item["free"] = Math.Round(d.AvailableFreeSpace / 1073741824.0, 1);
                    list.Add(item);
                }
            }
            catch { }
            return list;
        }

        private List<Dictionary<string, object>> ReadTopProcesses()
        {
            List<Dictionary<string, object>> list = new List<Dictionary<string, object>>();
            DateTime now = DateTime.UtcNow;
            double wallMs = _prevProcAt != DateTime.MinValue ? (now - _prevProcAt).TotalMilliseconds : 0;
            Dictionary<int, TimeSpan> nextMap = new Dictionary<int, TimeSpan>();
            Dictionary<int, double> nextPct = new Dictionary<int, double>();

            try
            {
                Process[] procs = Process.GetProcesses();
                for (int i = 0; i < procs.Length; i++)
                {
                    Process p = procs[i];
                    try
                    {
                        if (p.Id == 0) continue;
                        TimeSpan cpu = p.TotalProcessorTime;
                        nextMap[p.Id] = cpu;

                        double pct = 0;
                        TimeSpan prevCpu;
                        if (wallMs > 200 && _prevProcCpu.TryGetValue(p.Id, out prevCpu))
                        {
                            double deltaMs = (cpu - prevCpu).TotalMilliseconds;
                            pct = Math.Max(0, Math.Min(100, deltaMs / (wallMs * _procCount) * 100.0));
                        }
                        nextPct[p.Id] = pct;

                        long memMb = p.WorkingSet64 / 1048576L;
                        Dictionary<string, object> row = new Dictionary<string, object>();
                        row["name"] = p.ProcessName;
                        row["pct"] = Math.Round(pct, 1);
                        row["mem"] = memMb;
                        list.Add(row);
                    }
                    catch { }
                    finally { p.Dispose(); }
                }
            }
            catch { }

            _prevProcCpu = nextMap;
            _lastProcCpuPct = nextPct;
            _prevProcAt = now;

            list.Sort(delegate(Dictionary<string, object> a, Dictionary<string, object> b)
            {
                double pa = Convert.ToDouble(a["pct"]);
                double pb = Convert.ToDouble(b["pct"]);
                int cmp = pb.CompareTo(pa);
                if (cmp != 0) return cmp;
                return Convert.ToInt64(b["mem"]).CompareTo(Convert.ToInt64(a["mem"]));
            });

            if (list.Count > 5) list.RemoveRange(5, list.Count - 5);
            return list;
        }

        public void Dispose()
        {
            _paused = true;
            _timer.Dispose();
        }
    }
}
