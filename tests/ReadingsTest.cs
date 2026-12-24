using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Threading;

namespace Arkuzo
{
    // Real readings from this PC: sensible values, and cheap enough to repeat every few seconds.
    internal static class ReadingsTest
    {
        private static void Main()
        {
            using (GpuReader gpu = new GpuReader())
            {
                Dictionary<string, object> g = gpu.Read();
                if (g == null) Console.WriteLine("no graphics card readings on this PC, skipped");
                else
                {
                    Thread.Sleep(1000);
                    Stopwatch t = Stopwatch.StartNew();
                    TimeSpan cpu = Process.GetCurrentProcess().TotalProcessorTime;
                    for (int i = 0; i < 5; i++) { g = gpu.Read(); Thread.Sleep(20); }
                    double ms = (Process.GetCurrentProcess().TotalProcessorTime - cpu).TotalMilliseconds / 5;
                    foreach (KeyValuePair<string, object> kv in g) Console.Write(kv.Key + "=" + kv.Value + " ");
                    Console.WriteLine("| " + ms.ToString("0.0") + " ms cpu per reading");
                    double load = Convert.ToDouble(g["load"]), used = Convert.ToDouble(g["memUsed"]), total = Convert.ToDouble(g["memTotal"]);
                    Check(load >= 0 && load <= 100, "load");
                    Check(used >= 0 && (total == 0 || used <= total * 1.1), "memory " + used + " of " + total);  // 0 on GitHub's virtual card
                    Check(!g.ContainsKey("temp") || (Convert.ToDouble(g["temp"]) > 5 && Convert.ToDouble(g["temp"]) < 120), "temperature");
                    Check(ms < 40, "too slow");
                }
            }

            AgentDetector agents = new AgentDetector();
            Stopwatch first = Stopwatch.StartNew();
            int found = agents.Scan(null, null).Count;
            first.Stop();
            Stopwatch again = Stopwatch.StartNew();
            for (int i = 0; i < 5; i++) agents.Scan(null, null);
            Console.WriteLine("agents: " + found + ", first scan " + first.ElapsedMilliseconds + " ms, then " + again.ElapsedMilliseconds / 5 + " ms");
            Check(again.ElapsedMilliseconds / 5 < 200, "agent scan too slow");
            Console.WriteLine("ReadingsTest passed");
        }

        private static void Check(bool ok, string what) { if (!ok) throw new Exception("ReadingsTest failed: " + what); }
    }
}
