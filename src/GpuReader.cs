using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

namespace Arkuzo
{
    /// <summary>
    /// Load, memory, temperature, fan and power of the main graphics card, read the way Task Manager does.
    /// Works for AMD, Intel and NVIDIA alike and starts no other program.
    /// </summary>
    internal sealed class GpuReader : IDisposable
    {
        [StructLayout(LayoutKind.Sequential)]
        private struct LUID { public uint Low; public int High; }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct AdapterDesc
        {
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string Description;
            public uint VendorId, DeviceId, SubSysId, Revision;
            public UIntPtr DedicatedVideoMemory, DedicatedSystemMemory, SharedSystemMemory;
            public LUID Luid;
            public uint Flags;
        }

        // Only the calls used here have real signatures; the others keep their place in the table.
        [ComImport, Guid("770aae78-f26f-4dba-a829-253c83d1b387"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IDXGIFactory1
        {
            void SetPrivateData(); void SetPrivateDataInterface(); void GetPrivateData(); void GetParent();
            void EnumAdapters(); void MakeWindowAssociation(); void GetWindowAssociation(); void CreateSwapChain(); void CreateSoftwareAdapter();
            [PreserveSig] int EnumAdapters1(uint index, out IDXGIAdapter1 adapter);
        }

        [ComImport, Guid("29038f61-3839-4626-91fd-086879011a05"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IDXGIAdapter1
        {
            void SetPrivateData(); void SetPrivateDataInterface(); void GetPrivateData(); void GetParent();
            void EnumOutputs(); void GetDesc(); void CheckInterfaceSupport();
            [PreserveSig] int GetDesc1(out AdapterDesc desc);
        }

        [DllImport("dxgi.dll")]
        private static extern int CreateDXGIFactory1([In] ref Guid riid, [MarshalAs(UnmanagedType.Interface)] out IDXGIFactory1 factory);

        [StructLayout(LayoutKind.Sequential)]
        private struct OpenByLuid { public LUID Luid; public uint Adapter; }

        [StructLayout(LayoutKind.Sequential)]
        private struct AdapterQuery { public uint Adapter; public int Type; public IntPtr Data; public uint Size; }

        [StructLayout(LayoutKind.Sequential)]
        private struct PerfData
        {
            public uint Index;
            public ulong MemoryFrequency, MaxMemoryFrequency, MaxMemoryFrequencyOC, MemoryBandwidth, PcieBandwidth;
            public uint FanRpm, Power, Temperature;   // power in 0.1 % of the card's limit, temperature in 0.1 °C
            public byte PowerStateOverride;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct NodePerfData
        {
            public uint Node, Index;
            public ulong Frequency, MaxFrequency, MaxFrequencyOC;
            public uint Voltage, VoltageMax, VoltageMaxOC;
            public ulong MaxTransitionLatency;
        }

        private const int NodePerf = 61, AdapterPerf = 62;

        [DllImport("gdi32.dll")] private static extern int D3DKMTOpenAdapterFromLuid(ref OpenByLuid open);
        [DllImport("gdi32.dll")] private static extern int D3DKMTQueryAdapterInfo(ref AdapterQuery query);
        [DllImport("gdi32.dll")] private static extern int D3DKMTCloseAdapter(ref uint adapter);

        [StructLayout(LayoutKind.Sequential)]
        private struct CounterItem { public IntPtr Name; public uint Status; private uint _pad; public double Value; }

        [DllImport("pdh.dll", CharSet = CharSet.Unicode)] private static extern uint PdhOpenQuery(string source, IntPtr user, out IntPtr query);
        [DllImport("pdh.dll", CharSet = CharSet.Unicode)] private static extern uint PdhAddEnglishCounter(IntPtr query, string path, IntPtr user, out IntPtr counter);
        [DllImport("pdh.dll")] private static extern uint PdhCollectQueryData(IntPtr query);
        [DllImport("pdh.dll", CharSet = CharSet.Unicode)]
        private static extern uint PdhGetFormattedCounterArray(IntPtr counter, uint format, ref uint size, out uint count, IntPtr items);
        [DllImport("pdh.dll")] private static extern uint PdhCloseQuery(IntPtr query);
        private const uint FormatDouble = 0x200, MoreData = 0x800007D2;

        private string _name, _luidText;
        private double _totalMb;
        private uint _adapter;
        private IntPtr _query, _load, _memory;
        private IntPtr _buffer = IntPtr.Zero;
        private uint _bufferSize;
        private bool _open, _none;

        /// <summary>The current readings, or null without a usable card. Missing sensors are left out.</summary>
        public Dictionary<string, object> Read()
        {
            if (_none) return null;
            if (!_open && !Open()) return null;
            if (PdhCollectQueryData(_query) != 0) { Close(); return null; }   // driver restart: open again next time

            // Every program has one entry per engine. Like Task Manager, the busiest engine counts.
            Dictionary<string, double> engines = new Dictionary<string, double>();
            ForEach(_load, delegate(string instance, double value)
            {
                int at = instance.IndexOf("_eng_", StringComparison.Ordinal);
                if (at < 0) return;
                string engine = instance.Substring(at);
                double sum;
                engines.TryGetValue(engine, out sum);
                engines[engine] = sum + value;
            });
            double load = 0, used = 0;
            foreach (double v in engines.Values) load = Math.Max(load, v);
            ForEach(_memory, delegate(string instance, double value) { used += value; });

            Dictionary<string, object> g = new Dictionary<string, object>();
            g["name"] = _name;
            g["load"] = Math.Round(Math.Min(100, load), 1);
            g["memUsed"] = Math.Round(used / 1048576.0);
            g["memTotal"] = _totalMb;

            PerfData perf = new PerfData();
            if (Query(AdapterPerf, ref perf))
            {
                if (perf.Temperature > 0) g["temp"] = Math.Round(perf.Temperature / 10.0);
                if (perf.Power > 0) g["power"] = Math.Round(perf.Power / 10.0);
                if (perf.FanRpm > 0) g["fan"] = perf.FanRpm;
            }
            NodePerfData node = new NodePerfData();
            if (Query(NodePerf, ref node) && node.Frequency > 0) g["clock"] = Math.Round(node.Frequency / 1000000.0);
            return g;
        }

        private bool Open()
        {
            if (!FindCard()) { _none = true; return false; }
            OpenByLuid open = new OpenByLuid();
            open.Luid = _luid;
            _adapter = D3DKMTOpenAdapterFromLuid(ref open) == 0 ? open.Adapter : 0;
            _luidText = string.Format("luid_0x{0:X8}_0x{1:X8}", _luid.High, _luid.Low);
            if (PdhOpenQuery(null, IntPtr.Zero, out _query) != 0 ||
                PdhAddEnglishCounter(_query, @"\GPU Engine(*)\Utilization Percentage", IntPtr.Zero, out _load) != 0 ||
                PdhAddEnglishCounter(_query, @"\GPU Adapter Memory(*)\Dedicated Usage", IntPtr.Zero, out _memory) != 0)
            {
                Close();
                _none = true;   // Windows older than 10 1709
                return false;
            }
            PdhCollectQueryData(_query);   // load is the difference between two readings
            _open = true;
            return true;
        }

        private LUID _luid;

        // shortcut: shows one card, the one with the most memory of its own; list them all if someone with two asks.
        private bool FindCard()
        {
            IDXGIFactory1 factory = null;
            double best = -1;
            try
            {
                Guid id = typeof(IDXGIFactory1).GUID;
                if (CreateDXGIFactory1(ref id, out factory) != 0) return false;
                IDXGIAdapter1 adapter;
                for (uint i = 0; factory.EnumAdapters1(i, out adapter) == 0; i++)
                {
                    AdapterDesc d;
                    if (adapter.GetDesc1(out d) == 0 && (d.Flags & 2) == 0)   // 2 = software renderer
                    {
                        double mb = d.DedicatedVideoMemory.ToUInt64() / 1048576.0;
                        if (mb > best)
                        {
                            best = mb;
                            _luid = d.Luid;
                            _name = d.Description.Trim();
                            _totalMb = Math.Round(mb);
                        }
                    }
                    Marshal.ReleaseComObject(adapter);
                }
            }
            catch (Exception ex) { Log.Write("gpu", ex); return false; }
            finally { if (factory != null) Marshal.ReleaseComObject(factory); }
            return best >= 0;
        }

        private bool Query<T>(int type, ref T data) where T : struct
        {
            if (_adapter == 0) return false;
            int size = Marshal.SizeOf(typeof(T));
            IntPtr p = Marshal.AllocHGlobal(size);
            try
            {
                Marshal.StructureToPtr(data, p, false);
                AdapterQuery q = new AdapterQuery();
                q.Adapter = _adapter;
                q.Type = type;
                q.Data = p;
                q.Size = (uint)size;
                if (D3DKMTQueryAdapterInfo(ref q) != 0) return false;
                data = (T)Marshal.PtrToStructure(p, typeof(T));
                return true;
            }
            finally { Marshal.FreeHGlobal(p); }
        }

        private void ForEach(IntPtr counter, Action<string, double> use)
        {
            uint size = _bufferSize, count;
            uint result = PdhGetFormattedCounterArray(counter, FormatDouble, ref size, out count, _buffer);
            if (result == MoreData)
            {
                if (_buffer != IntPtr.Zero) Marshal.FreeHGlobal(_buffer);
                _bufferSize = size + 16384;
                _buffer = Marshal.AllocHGlobal((int)_bufferSize);
                size = _bufferSize;
                result = PdhGetFormattedCounterArray(counter, FormatDouble, ref size, out count, _buffer);
            }
            if (result != 0) return;   // the first reading has no difference yet
            int step = Marshal.SizeOf(typeof(CounterItem));
            for (int i = 0; i < count; i++)
            {
                CounterItem item = (CounterItem)Marshal.PtrToStructure(new IntPtr(_buffer.ToInt64() + (long)i * step), typeof(CounterItem));
                if (item.Status > 1) continue;   // 0 and 1: valid, new
                string instance = Marshal.PtrToStringUni(item.Name);
                if (instance.IndexOf(_luidText, StringComparison.OrdinalIgnoreCase) >= 0) use(instance, item.Value);
            }
        }

        private void Close()
        {
            if (_query != IntPtr.Zero) PdhCloseQuery(_query);
            if (_adapter != 0) D3DKMTCloseAdapter(ref _adapter);
            _query = IntPtr.Zero;
            _adapter = 0;
            _open = false;
        }

        public void Dispose()
        {
            Close();
            _none = true;
            if (_buffer != IntPtr.Zero) Marshal.FreeHGlobal(_buffer);
            _buffer = IntPtr.Zero;
            _bufferSize = 0;
        }
    }
}
