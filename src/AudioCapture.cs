using System;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace Arkuzo
{
    /// <summary>
    /// Captures Windows system loopback audio via WASAPI COM interop (zero external dependencies)
    /// and emits 256-point FFT frequency bands, beat impulses, and waveform snapshots as JSON.
    /// </summary>
    internal sealed class AudioCapture : IDisposable
    {
        private const int AUDCLNT_SHAREMODE_SHARED = 0;
        private const int AUDCLNT_STREAMFLAGS_LOOPBACK = 0x00020000;
        private const int AUDCLNT_BUFFERFLAGS_SILENT = 0x2;
        private static readonly Guid IID_IAudioClient = new Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2");
        private static readonly Guid IID_IAudioCaptureClient = new Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317");
        private static readonly Guid KSDATAFORMAT_SUBTYPE_IEEE_FLOAT = new Guid("00000003-0000-0010-8000-00AA00389B71");

        [ComImport]
        [Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
        private class MMDeviceEnumerator
        {
        }

        [ComImport]
        [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6")]
        [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IMMDeviceEnumerator
        {
            int EnumAudioEndpoints(int dataFlow, int dwStateMask, out IntPtr ppDevices);
            int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppEndpoint);
        }

        [ComImport]
        [Guid("D666063F-1587-4E43-81F1-B948E807363F")]
        [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IMMDevice
        {
            int Activate(ref Guid iid, int dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
        }

        [ComImport]
        [Guid("1CB9AD4C-DBFA-4c32-B178-C2F568A703B2")]
        [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IAudioClient
        {
            int Initialize(int ShareMode, int StreamFlags, long hnsBufferDuration, long hnsPeriodicity, IntPtr pFormat, IntPtr AudioSessionGuid);
            int GetBufferSize(out uint pNumBufferFrames);
            int GetStreamLatency(out long phnsLatency);
            int GetCurrentPadding(out uint pNumPaddingFrames);
            int IsFormatSupported(int ShareMode, IntPtr pFormat, out IntPtr ppClosestMatch);
            int GetMixFormat(out IntPtr ppDeviceFormat);
            int GetDevicePeriod(out long phnsDefaultDevicePeriod, out long phnsMinimumDevicePeriod);
            int Start();
            int Stop();
            int Reset();
            int SetEventHandle(IntPtr eventHandle);
            int GetService(ref Guid riid, [MarshalAs(UnmanagedType.IUnknown)] out object ppv);
        }

        [ComImport]
        [Guid("C8ADBD64-E71E-48a0-A4DE-185C395CD317")]
        [InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IAudioCaptureClient
        {
            int GetBuffer(out IntPtr ppData, out uint pNumFramesToRead, out int pdwFlags, out ulong pu64DevicePosition, out ulong pu64QPCPosition);
            int ReleaseBuffer(uint NumFramesRead);
            int GetNextPacketSize(out uint pNumFramesInNextPacket);
        }

        private const int FftSize = 256;
        private const int WavePoints = 48;
        private const int BandCount = 16;

        private readonly object _sync = new object();
        private Thread _thread;
        private volatile bool _running;
        private volatile bool _active;
        private volatile bool _disposed;

        public event Action<string> AudioReady;

        public void SetActive(bool enabled)
        {
            lock (_sync)
            {
                if (_disposed) return;
                _active = enabled;
                if (!enabled) return;
                if (_running)
                {
                    Monitor.Pulse(_sync);
                    return;
                }
                _running = true;
                _thread = new Thread(CaptureLoop);
                _thread.IsBackground = true;
                _thread.Priority = ThreadPriority.BelowNormal;
                _thread.SetApartmentState(ApartmentState.MTA);
                _thread.Start();
            }
        }

        private void CaptureLoop()
        {
            float[] ring = new float[FftSize];
            int ringPos = 0;
            float[] real = new float[FftSize];
            float[] imag = new float[FftSize];
            float[] window = new float[FftSize];
            for (int i = 0; i < FftSize; i++)
            {
                window[i] = 0.5f * (1f - (float)Math.Cos((2.0 * Math.PI * i) / (FftSize - 1)));
            }

            while (_running && !_disposed)
            {
                lock (_sync)
                {
                    while (!_active && !_disposed) Monitor.Wait(_sync);
                    if (_disposed) return;
                }

                IMMDeviceEnumerator enumerator = null;
                IMMDevice device = null;
                IAudioClient audioClient = null;
                IAudioCaptureClient captureClient = null;
                IntPtr pFormat = IntPtr.Zero;

                try
                {
                    enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumerator());
                    int hr = enumerator.GetDefaultAudioEndpoint(0, 0, out device);
                    if (hr < 0 || device == null)
                    {
                        Thread.Sleep(1000);
                        continue;
                    }

                    Guid iidClient = IID_IAudioClient;
                    object clientObj;
                    hr = device.Activate(ref iidClient, 23, IntPtr.Zero, out clientObj);
                    if (hr < 0 || clientObj == null)
                    {
                        Thread.Sleep(1000);
                        continue;
                    }
                    audioClient = (IAudioClient)clientObj;

                    hr = audioClient.GetMixFormat(out pFormat);
                    if (hr < 0 || pFormat == IntPtr.Zero)
                    {
                        Thread.Sleep(1000);
                        continue;
                    }

                    ushort formatTag = (ushort)Marshal.ReadInt16(pFormat, 0);
                    ushort channels = (ushort)Marshal.ReadInt16(pFormat, 2);
                    int sampleRate = Marshal.ReadInt32(pFormat, 4);
                    ushort bitsPerSample = (ushort)Marshal.ReadInt16(pFormat, 14);
                    bool isFloat = (formatTag == 3);
                    if (formatTag == 0xFFFE)
                    {
                        byte[] guidBytes = new byte[16];
                        Marshal.Copy(new IntPtr(pFormat.ToInt64() + 24), guidBytes, 0, 16);
                        Guid sub = new Guid(guidBytes);
                        isFloat = (sub == KSDATAFORMAT_SUBTYPE_IEEE_FLOAT);
                    }

                    if (channels == 0) channels = 2;
                    if (sampleRate <= 0) sampleRate = 48000;

                    hr = audioClient.Initialize(AUDCLNT_SHAREMODE_SHARED, AUDCLNT_STREAMFLAGS_LOOPBACK, 1000000, 0, pFormat, IntPtr.Zero);
                    Marshal.FreeCoTaskMem(pFormat);
                    pFormat = IntPtr.Zero;
                    if (hr < 0)
                    {
                        Thread.Sleep(1000);
                        continue;
                    }

                    Guid iidCap = IID_IAudioCaptureClient;
                    object capObj;
                    hr = audioClient.GetService(ref iidCap, out capObj);
                    if (hr < 0 || capObj == null)
                    {
                        Thread.Sleep(1000);
                        continue;
                    }
                    captureClient = (IAudioCaptureClient)capObj;

                    hr = audioClient.Start();
                    if (hr < 0)
                    {
                        Thread.Sleep(1000);
                        continue;
                    }

                    float avgBass = 0.02f;
                    int lastBeatTick = 0;
                    int lastEmitTick = Environment.TickCount;
                    int lastNonSilentTick = Environment.TickCount;
                    bool sentIdle = false;
                    byte[] pcmScratch = new byte[16384];
                    float[] bands = new float[BandCount];
                    float[] wave = new float[WavePoints];

                    while (_running && !_disposed && _active)
                    {
                        uint packetFrames = 0;
                        hr = captureClient.GetNextPacketSize(out packetFrames);
                        if (hr < 0) break;

                        bool gotAudio = false;
                        while (packetFrames > 0)
                        {
                            IntPtr dataPtr;
                            uint numFrames;
                            int flags;
                            ulong devPos;
                            ulong qpcPos;
                            hr = captureClient.GetBuffer(out dataPtr, out numFrames, out flags, out devPos, out qpcPos);
                            if (hr < 0)
                            {
                                packetFrames = 0;
                                break;
                            }

                            try
                            {
                                int frameCount = (int)numFrames;
                                if ((flags & AUDCLNT_BUFFERFLAGS_SILENT) != 0 || dataPtr == IntPtr.Zero)
                                {
                                    for (int f = 0; f < frameCount; f++)
                                    {
                                        ring[ringPos] = 0f;
                                        ringPos = (ringPos + 1) & (FftSize - 1);
                                    }
                                }
                                else
                                {
                                    int bytesPerSample = bitsPerSample / 8;
                                    int bytesPerFrame = channels * bytesPerSample;
                                    int totalBytes = frameCount * bytesPerFrame;
                                    if (totalBytes > pcmScratch.Length)
                                    {
                                        pcmScratch = new byte[totalBytes];
                                    }
                                    Marshal.Copy(dataPtr, pcmScratch, 0, totalBytes);

                                    for (int f = 0; f < frameCount; f++)
                                    {
                                        float sum = 0f;
                                        int baseIdx = f * bytesPerFrame;
                                        for (int c = 0; c < channels; c++)
                                        {
                                            int off = baseIdx + c * bytesPerSample;
                                            if (isFloat && bytesPerSample == 4)
                                            {
                                                sum += BitConverter.ToSingle(pcmScratch, off);
                                            }
                                            else if (bytesPerSample == 2)
                                            {
                                                sum += BitConverter.ToInt16(pcmScratch, off) / 32768f;
                                            }
                                        }
                                        float mono = sum / channels;
                                        if (mono > 1f) mono = 1f;
                                        else if (mono < -1f) mono = -1f;
                                        ring[ringPos] = mono;
                                        ringPos = (ringPos + 1) & (FftSize - 1);
                                    }
                                    gotAudio = true;
                                }
                            }
                            finally
                            {
                                captureClient.ReleaseBuffer(numFrames);
                            }

                            hr = captureClient.GetNextPacketSize(out packetFrames);
                            if (hr < 0) break;
                        }

                        int now = Environment.TickCount;
                        if (unchecked(now - lastEmitTick) >= 28)
                        {
                            lastEmitTick = now;
                            float sumSq = 0f;
                            for (int i = 0; i < FftSize; i++)
                            {
                                int idx = (ringPos + i) & (FftSize - 1);
                                float s = ring[idx];
                                sumSq += s * s;
                                real[i] = s * window[i];
                                imag[i] = 0f;
                            }
                            float rms = (float)Math.Sqrt(sumSq / FftSize);

                            if (gotAudio && rms > 0.0012f)
                            {
                                lastNonSilentTick = now;
                                sentIdle = false;

                                Fft256(real, imag);

                                float hzPerBin = (float)sampleRate / FftSize;
                                float bass = BandEnergy(real, imag, hzPerBin, 20f, 160f) * 3.8f;
                                float mid = BandEnergy(real, imag, hzPerBin, 160f, 1600f) * 4.4f;
                                float treble = BandEnergy(real, imag, hzPerBin, 1600f, 12000f) * 5.2f;
                                float level = Clamp01(rms * 4.2f);
                                bass = Clamp01(bass);
                                mid = Clamp01(mid);
                                treble = Clamp01(treble);

                                avgBass = avgBass * 0.90f + bass * 0.10f;
                                float beat = 0f;
                                if (bass > avgBass * 1.35f && bass > 0.14f && unchecked(now - lastBeatTick) > 140)
                                {
                                    lastBeatTick = now;
                                    beat = Clamp01((bass - avgBass) * 3.4f + 0.35f);
                                }

                                ComputeLogBands(real, imag, bands);
                                DownsampleWave(ring, ringPos, wave);
                                EmitPacket(true, level, bass, mid, treble, beat, bands, wave);
                            }
                            else if (!sentIdle && unchecked(now - lastNonSilentTick) > 180)
                            {
                                sentIdle = true;
                                Array.Clear(bands, 0, bands.Length);
                                Array.Clear(wave, 0, wave.Length);
                                EmitPacket(false, 0f, 0f, 0f, 0f, 0f, bands, wave);
                            }
                        }

                        Thread.Sleep(sentIdle ? 25 : 10);
                    }

                    try { audioClient.Stop(); } catch { }
                }
                catch
                {
                    Thread.Sleep(1000);
                }
                finally
                {
                    if (pFormat != IntPtr.Zero) Marshal.FreeCoTaskMem(pFormat);
                    if (captureClient != null) Marshal.ReleaseComObject(captureClient);
                    if (audioClient != null) Marshal.ReleaseComObject(audioClient);
                    if (device != null) Marshal.ReleaseComObject(device);
                    if (enumerator != null) Marshal.ReleaseComObject(enumerator);
                }
            }
        }

        private void EmitPacket(bool active, float level, float bass, float mid, float treble, float beat, float[] bands, float[] wave)
        {
            Action<string> handler = AudioReady;
            if (handler == null) return;

            CultureInfo inv = CultureInfo.InvariantCulture;
            StringBuilder sb = new StringBuilder(512);
            sb.Append("{\"active\":");
            sb.Append(active ? "true" : "false");
            sb.Append(",\"level\":");
            sb.Append(level.ToString("0.###", inv));
            sb.Append(",\"bass\":");
            sb.Append(bass.ToString("0.###", inv));
            sb.Append(",\"mid\":");
            sb.Append(mid.ToString("0.###", inv));
            sb.Append(",\"treble\":");
            sb.Append(treble.ToString("0.###", inv));
            sb.Append(",\"beat\":");
            sb.Append(beat.ToString("0.###", inv));

            sb.Append(",\"bands\":[");
            for (int i = 0; i < bands.Length; i++)
            {
                if (i > 0) sb.Append(',');
                sb.Append(bands[i].ToString("0.##", inv));
            }
            sb.Append("],\"wave\":[");
            for (int i = 0; i < wave.Length; i++)
            {
                if (i > 0) sb.Append(',');
                sb.Append(wave[i].ToString("0.###", inv));
            }
            sb.Append("]}");

            handler(sb.ToString());
        }

        private static void DownsampleWave(float[] ring, int ringPos, float[] wave)
        {
            int step = FftSize / wave.Length;
            for (int i = 0; i < wave.Length; i++)
            {
                int idx = (ringPos + i * step) & (FftSize - 1);
                wave[i] = ring[idx];
            }
        }

        private static void ComputeLogBands(float[] real, float[] imag, float[] bands)
        {
            int half = FftSize / 2;
            for (int b = 0; b < bands.Length; b++)
            {
                double t0 = (double)b / bands.Length;
                double t1 = (double)(b + 1) / bands.Length;
                int bin0 = Math.Max(1, (int)(Math.Pow(half, t0)));
                int bin1 = Math.Min(half - 1, Math.Max(bin0, (int)(Math.Pow(half, t1))));
                float peak = 0f;
                for (int k = bin0; k <= bin1; k++)
                {
                    float mag = (float)Math.Sqrt(real[k] * real[k] + imag[k] * imag[k]) / (FftSize * 0.5f);
                    if (mag > peak) peak = mag;
                }
                bands[b] = Clamp01((float)Math.Pow(peak * 6.5f, 0.72));
            }
        }

        private static float BandEnergy(float[] real, float[] imag, float hzPerBin, float minHz, float maxHz)
        {
            int bin0 = Math.Max(1, (int)(minHz / hzPerBin));
            int bin1 = Math.Min((FftSize / 2) - 1, (int)(maxHz / hzPerBin));
            if (bin1 < bin0) bin1 = bin0;
            float sum = 0f;
            int count = 0;
            for (int k = bin0; k <= bin1; k++)
            {
                float mag = (float)Math.Sqrt(real[k] * real[k] + imag[k] * imag[k]) / (FftSize * 0.5f);
                sum += mag;
                count++;
            }
            return count > 0 ? sum / count : 0f;
        }

        private static void Fft256(float[] real, float[] imag)
        {
            int n = FftSize;
            int j = 0;
            for (int i = 0; i < n; i++)
            {
                if (i < j)
                {
                    float tr = real[i]; real[i] = real[j]; real[j] = tr;
                    float ti = imag[i]; imag[i] = imag[j]; imag[j] = ti;
                }
                int m = n >> 1;
                while (m >= 1 && j >= m)
                {
                    j -= m;
                    m >>= 1;
                }
                j += m;
            }

            for (int len = 2; len <= n; len <<= 1)
            {
                double ang = -2.0 * Math.PI / len;
                float wlenR = (float)Math.Cos(ang);
                float wlenI = (float)Math.Sin(ang);
                int half = len >> 1;

                for (int i = 0; i < n; i += len)
                {
                    float wR = 1f;
                    float wI = 0f;
                    for (int k = 0; k < half; k++)
                    {
                        int uIdx = i + k;
                        int vIdx = uIdx + half;
                        float tR = real[vIdx] * wR - imag[vIdx] * wI;
                        float tI = real[vIdx] * wI + imag[vIdx] * wR;
                        real[vIdx] = real[uIdx] - tR;
                        imag[vIdx] = imag[uIdx] - tI;
                        real[uIdx] += tR;
                        imag[uIdx] += tI;

                        float nextR = wR * wlenR - wI * wlenI;
                        wI = wR * wlenI + wI * wlenR;
                        wR = nextR;
                    }
                }
            }
        }

        private static float Clamp01(float v)
        {
            if (v < 0f) return 0f;
            if (v > 1f) return 1f;
            return v;
        }

        public void Dispose()
        {
            lock (_sync)
            {
                _disposed = true;
                _active = false;
                _running = false;
                Monitor.PulseAll(_sync);
            }
        }
    }
}
