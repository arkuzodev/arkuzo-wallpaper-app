using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using Microsoft.Web.WebView2.Core;

namespace Arkuzo
{
    /// <summary>Turns the user's own videos and pictures into theme folders. The original file is only ever read.</summary>
    internal sealed class MediaImport
    {
        public const string Formats = "mp4, m4v, mov, webm and mkv videos, and jpg, png, webp, gif, avif and bmp pictures";
        private static readonly string[] Videos = { ".mp4", ".m4v", ".mov", ".webm", ".mkv" };
        private static readonly string[] Pictures = { ".jpg", ".jpeg", ".jfif", ".png", ".apng", ".webp", ".gif", ".avif", ".bmp" };

        // A folder with this file in it is half finished or half deleted, and is cleared away at the next start.
        private const string Marker = "unfinished.tmp";
        private const long SpareBytes = 200L * 1024 * 1024;
        internal static int CheckMs = 30000;   // a field, so the tests can wait longer on slow machines

        // Holds nothing from the user: the file name is only written to octos.json.
        private const string Page =
            "<!DOCTYPE html>\n<html lang=\"en\">\n<head>\n<meta charset=\"utf-8\">\n<title>Arkuzo</title>\n<style>\n" +
            "html, body { margin: 0; height: 100%; overflow: hidden; background: #000; }\n" +
            ".media { position: fixed; inset: 0; width: 100%; height: 100%; object-fit: cover; }\n" +
            ".media.zoom { inset: -4%; width: 108%; height: 108%; will-change: transform; }\n" +
            "</style>\n</head>\n<body>\n<img id=\"still\" class=\"media\" src=\"image.webp\" alt=\"\">\n" +
            "<script src=\"https://arkuzo-ui.local/media-player.js\" data-file=\"{0}\" data-kind=\"{1}\"></script>\n</body>\n</html>\n";

        private readonly string _importRoot;
        private readonly string _uiDir;
        private readonly JavaScriptSerializer _json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };   // pictures come back inside it
        private readonly CancellationTokenSource _stop = new CancellationTokenSource();
        private readonly SemaphoreSlim _one = new SemaphoreSlim(1, 1);
        private Task _build;

        public MediaImport(string importRoot, string uiDir)
        {
            _importRoot = importRoot;
            _uiDir = uiDir;
        }

        public static bool Handles(string file)
        {
            return IsOne(Videos, file) || IsOne(Pictures, file);
        }

        private static bool IsOne(string[] extensions, string file)
        {
            return Array.IndexOf(extensions, Path.GetExtension(file).ToLowerInvariant()) >= 0;
        }

        /// <summary>The pattern for a file dialog.</summary>
        public static string DialogFilter()
        {
            string all = "*" + string.Join(";*", Videos) + ";*" + string.Join(";*", Pictures);
            return Lang.T("Videos and pictures") + "|" + all + "|" + Lang.T("All files") + "|*.*";
        }

        /// <summary>Checks the file, copies it below the import folder and returns the new theme folder.</summary>
        public async Task<string> AddAsync(CoreWebView2Environment env, string file, IProgress<string> progress)
        {
            await _one.WaitAsync(_stop.Token);
            try
            {
                string name = Path.GetFileName(file);
                progress.Report("Checking " + name + "...");
                await Task.Run(delegate { using (Open(file)) { } });      // says plainly when it is missing or in use
                Dictionary<string, object> found = await CheckAsync(env, file);

                string folder = Path.Combine(_importRoot, "media-" + Guid.NewGuid().ToString("N"));
                Task build = Task.Run(delegate { Build(folder, file, found, progress); });
                _build = build;
                await build;
                File.Delete(Path.Combine(folder, Marker));
                return folder;
            }
            finally
            {
                _one.Release();
            }
        }

        /// <summary>For when the app closes: ends a running copy and waits until its folder is gone again.</summary>
        public void Stop()
        {
            _stop.Cancel();
            try { if (_build != null) _build.Wait(3000); } catch (AggregateException) { }
        }

        private static FileStream Open(string file)
        {
            return new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read, 4096, FileOptions.SequentialScan);
        }

        /// <summary>Loads the file in an unseen browser of its own: only what really plays there will play as a wallpaper.</summary>
        private async Task<Dictionary<string, object>> CheckAsync(CoreWebView2Environment env, string file)
        {
            CoreWebView2Controller controller = await env.CreateCoreWebView2ControllerAsync(new IntPtr(-3));   // HWND_MESSAGE
            try
            {
                CoreWebView2 web = controller.CoreWebView2;
                TaskCompletionSource<string> crashed = new TaskCompletionSource<string>();
                web.ProcessFailed += delegate { crashed.TrySetResult(null); };
                Task<string> check = CheckInPageAsync(web, file);
                Task first = await Task.WhenAny(check, crashed.Task, Task.Delay(CheckMs));
                if (first != check && first != crashed.Task) throw new InvalidDataException("it took too long to open.");

                Dictionary<string, object> found = null;
                if (first == check)
                {
                    Dictionary<string, object> reply = _json.Deserialize<Dictionary<string, object>>(await check);
                    Dictionary<string, object> result = reply["result"] as Dictionary<string, object>;
                    if (result != null && result.ContainsKey("value")) found = result["value"] as Dictionary<string, object>;
                }
                if (found == null || !found.ContainsKey("kind")) throw new InvalidDataException("the file is damaged or in a format that cannot be shown.");
                return found;
            }
            finally
            {
                try { controller.Close(); } catch { }
            }
        }

        private async Task<string> CheckInPageAsync(CoreWebView2 web, string file)
        {
            // Not .local: opening a page there first waits two seconds for the network.
            web.SetVirtualHostNameToFolderMapping("check.arkuzo.example", _uiDir, CoreWebView2HostResourceAccessKind.Allow);
            web.SetVirtualHostNameToFolderMapping("file.arkuzo.example", Path.GetDirectoryName(file), CoreWebView2HostResourceAccessKind.Allow);
            TaskCompletionSource<bool> loaded = new TaskCompletionSource<bool>();
            web.NavigationCompleted += delegate { loaded.TrySetResult(true); };
            web.Navigate("https://check.arkuzo.example/media-probe.html");
            await loaded.Task;

            string url = "https://file.arkuzo.example/" + Uri.EscapeDataString(Path.GetFileName(file));
            Dictionary<string, object> call = new Dictionary<string, object>();
            call["expression"] = "check(" + _json.Serialize(url) + "," + (IsOne(Videos, file) ? "true" : "false") + ")";
            call["awaitPromise"] = true;
            call["returnByValue"] = true;
            return await web.CallDevToolsProtocolMethodAsync("Runtime.evaluate", _json.Serialize(call));
        }

        private void Build(string folder, string file, Dictionary<string, object> found, IProgress<string> progress)
        {
            string kind = Convert.ToString(found["kind"]);
            string scaled = found.ContainsKey("scaled") ? found["scaled"] as string : null;
            string type = found.ContainsKey("type") ? "." + found["type"] : Path.GetExtension(file).ToLowerInvariant();
            string media = "media" + (scaled != null ? ".webp" : type);

            CheckSpace(_importRoot, scaled != null ? scaled.Length : new FileInfo(file).Length);
            try
            {
                Directory.CreateDirectory(folder);
                File.WriteAllText(Path.Combine(folder, Marker), "");
                if (scaled != null) SavePicture(Path.Combine(folder, media), scaled);
                else Copy(file, Path.Combine(folder, media), progress);
                SavePicture(Path.Combine(folder, "image.webp"), Convert.ToString(found["preview"]));
                File.WriteAllText(Path.Combine(folder, "index.html"), Page.Replace("{0}", media).Replace("{1}", kind));
                File.WriteAllText(Path.Combine(folder, "octos.json"), Manifest(Title(file, kind), kind, Convert.ToString(found["width"]), Convert.ToString(found["height"])), Encoding.UTF8);
            }
            catch
            {
                Discard(folder);
                throw;
            }
        }

        private static void SavePicture(string target, string dataUrl)
        {
            File.WriteAllBytes(target, Convert.FromBase64String(dataUrl.Substring(dataUrl.IndexOf(',') + 1)));
        }

        internal static void CheckSpace(string folder, long bytes)
        {
            long free;
            try { free = new DriveInfo(Path.GetPathRoot(folder)).AvailableFreeSpace; }
            catch (ArgumentException) { return; }        // a network path has no drive to ask
            if (bytes + SpareBytes <= free) return;
            throw new IOException(string.Format("there is not enough free space. It needs {0}, but drive {1} has {2} left.",
                Size(bytes + SpareBytes), Path.GetPathRoot(folder), Size(free)));
        }

        private static string Size(long bytes)
        {
            double mb = bytes / 1048576.0;
            return mb < 1000 ? Math.Ceiling(mb).ToString("0") + " MB" : (mb / 1024).ToString("0.0", System.Globalization.CultureInfo.InvariantCulture) + " GB";
        }

        private void Copy(string file, string target, IProgress<string> progress)
        {
            string name = Path.GetFileName(file);
            byte[] buffer = new byte[1024 * 1024];
            using (FileStream from = Open(file))
            using (FileStream to = new FileStream(target, FileMode.CreateNew, FileAccess.Write, FileShare.None, 4096))
            {
                long total = from.Length, done = 0;
                int read, reported = Environment.TickCount;
                while ((read = from.Read(buffer, 0, buffer.Length)) > 0)
                {
                    _stop.Token.ThrowIfCancellationRequested();
                    to.Write(buffer, 0, read);
                    done += read;
                    if (unchecked(Environment.TickCount - reported) < 200) continue;
                    reported = Environment.TickCount;
                    progress.Report("Copying " + name + ": " + done * 100 / Math.Max(1, total) + "%");
                }
            }
        }

        private static string Title(string file, string kind)
        {
            string name = Path.GetFileNameWithoutExtension(file).Trim();
            return name != "" ? name : kind == "video" ? "Video" : "Picture";
        }

        private static string Manifest(string title, string kind, string width, string height)
        {
            bool video = kind == "video";
            Dictionary<string, object> options = new Dictionary<string, object>();
            options["fit"] = Choice("Screen fit", "Fill", "Fit", "Stretch");
            options["background"] = Choice("Background for Fit", "Blurred", "Color");
            options["color"] = Option("color", "Background color", "#000000");
            if (video)
            {
                options["volume"] = Range("Volume", 0, 0, 100, 1);
                options["speed"] = Range("Speed", 1, 0.25, 2, 0.05);
            }
            if (kind == "picture") options["zoom"] = Option("checkbox", "Slow zoom", false);

            Dictionary<string, object> root = new Dictionary<string, object>();
            root["name"] = title;
            root["author"] = video ? "My video" : "My picture";
            root["description"] = (video ? "Video, " : kind == "animation" ? "Animated picture, " : "Picture, ") + width + " × " + height;
            root["entry"] = "index.html";
            root["image"] = "image.webp";
            root["options"] = options;
            return new JavaScriptSerializer().Serialize(root);
        }

        private static Dictionary<string, object> Option(string type, string label, object value)
        {
            Dictionary<string, object> d = new Dictionary<string, object>();
            d["type"] = type;
            d["label"] = label;
            d["value"] = value;
            return d;
        }

        private static Dictionary<string, object> Choice(string label, params string[] choices)
        {
            Dictionary<string, object> d = Option("select", label, choices[0]);
            d["options"] = choices;
            return d;
        }

        private static Dictionary<string, object> Range(string label, double value, double min, double max, double step)
        {
            Dictionary<string, object> d = Option("range", label, value);
            d["min"] = min;
            d["max"] = max;
            d["step"] = step;
            return d;
        }

        /// <summary>Deletes a folder below the import folder. A wallpaper that is still closing may hold its video open for a moment.</summary>
        public static void Discard(string folder)
        {
            try { File.WriteAllText(Path.Combine(folder, Marker), ""); } catch { }
            if (TryDelete(folder)) return;
            Task.Run(async delegate
            {
                for (int i = 0; i < 20 && !TryDelete(folder); i++) await Task.Delay(500);
            });
        }

        public static bool IsMedia(WallpaperItem item)
        {
            return item.Author == "My video" || item.Author == "My picture";
        }

        /// <summary>Clears away what an earlier run could not finish.</summary>
        public static void Sweep(string importRoot)
        {
            try
            {
                foreach (string folder in Directory.GetDirectories(importRoot))
                {
                    if (File.Exists(Path.Combine(folder, Marker))) TryDelete(folder);
                }
            }
            catch (IOException) { }                      // nothing was ever imported
            catch (UnauthorizedAccessException) { }
        }

        private static bool TryDelete(string folder)
        {
            try
            {
                if (!Directory.Exists(folder)) return true;
                // The marker goes last, so that an interrupted deletion is still recognised.
                foreach (string sub in Directory.GetDirectories(folder)) Directory.Delete(sub, true);
                foreach (string file in Directory.GetFiles(folder))
                {
                    if (Path.GetFileName(file) != Marker) File.Delete(file);
                }
                Directory.Delete(folder, true);
                return true;
            }
            catch (IOException) { return false; }
            catch (UnauthorizedAccessException) { return false; }
        }
    }
}
