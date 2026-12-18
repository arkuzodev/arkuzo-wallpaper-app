using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Net.Cache;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

namespace Arkuzo
{
    internal sealed class WorkshopThemeInfo
    {
        public string Id;
        public string Name;
        public string Author;
        public string Description;
        public string ImageUrl;
        public string Version;
        public string InstalledVersion;
        public bool Installed;
        public bool HasUpdate;
    }

    internal sealed class WorkshopFetchResult
    {
        public List<WorkshopThemeInfo> Themes = new List<WorkshopThemeInfo>();
        public string Error;
    }

    internal static class WorkshopService
    {
        private const string WorkshopFolder = "workshop";
        private static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
        private static readonly object CacheLock = new object();

        private static string _dirEtag;
        private static List<WorkshopThemeInfo> _cachedThemes;

        public static Task<WorkshopFetchResult> FetchThemesAsync(string workshopRoot, bool forceRefresh)
        {
            return Task.Run(delegate
            {
                WorkshopFetchResult result = new WorkshopFetchResult();
                try
                {
                    ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072; // TLS 1.2
                }
                catch { }

                try
                {
                    string etag;
                    List<WorkshopThemeInfo> cached;
                    lock (CacheLock)
                    {
                        if (forceRefresh)
                        {
                            _dirEtag = null;
                            _cachedThemes = null;
                        }
                        etag = _dirEtag;
                        cached = _cachedThemes;
                    }

                    string url = string.Format(
                        "https://api.github.com/repos/{0}/{1}/contents/{2}?ref=main",
                        AutoUpdater.RepoOwner,
                        AutoUpdater.RepoName,
                        WorkshopFolder
                    );

                    bool notModified;
                    int statusCode;
                    string raw = HttpGetConditional(url, "application/vnd.github+json", ref etag, out notModified, out statusCode);

                    if (notModified && cached != null)
                    {
                        result.Themes = CloneWithInstallState(cached, workshopRoot);
                        return result;
                    }

                    if (statusCode == 404)
                    {
                        // workshop/ folder has not been pushed to GitHub yet; still include local workshop/ themes
                        List<WorkshopThemeInfo> localOnly = new List<WorkshopThemeInfo>();
                        MergeLocalWorkshopThemes(localOnly);
                        result.Themes = CloneWithInstallState(localOnly, workshopRoot);
                        return result;
                    }

                    if (statusCode == 403)
                    {
                        result.Error = "GitHub rate limit reached. Try again in a few minutes.";
                        List<WorkshopThemeInfo> fallback = cached != null ? new List<WorkshopThemeInfo>(cached) : new List<WorkshopThemeInfo>();
                        MergeLocalWorkshopThemes(fallback);
                        result.Themes = CloneWithInstallState(fallback, workshopRoot);
                        return result;
                    }

                    if (string.IsNullOrEmpty(raw))
                    {
                        result.Error = "Could not reach GitHub workshop catalog.";
                        List<WorkshopThemeInfo> fallback = cached != null ? new List<WorkshopThemeInfo>(cached) : new List<WorkshopThemeInfo>();
                        MergeLocalWorkshopThemes(fallback);
                        result.Themes = CloneWithInstallState(fallback, workshopRoot);
                        return result;
                    }

                    ArrayList entries = Json.Deserialize<ArrayList>(raw);
                    List<WorkshopThemeInfo> parsed = new List<WorkshopThemeInfo>();
                    if (entries != null)
                    {
                        foreach (object obj in entries)
                        {
                            Dictionary<string, object> entry = obj as Dictionary<string, object>;
                            if (entry == null) continue;
                            string type = entry.ContainsKey("type") ? Convert.ToString(entry["type"] ?? "") : "";
                            if (!string.Equals(type, "dir", StringComparison.OrdinalIgnoreCase)) continue;

                            string id = entry.ContainsKey("name") ? Convert.ToString(entry["name"] ?? "").Trim() : "";
                            if (!IsSafeThemeId(id)) continue;

                            WorkshopThemeInfo info = FetchThemeMetadata(id);
                            parsed.Add(info);
                        }
                    }

                    MergeLocalWorkshopThemes(parsed);
                    parsed.Sort(delegate(WorkshopThemeInfo a, WorkshopThemeInfo b)
                    {
                        return string.Compare(a.Name, b.Name, StringComparison.OrdinalIgnoreCase);
                    });

                    lock (CacheLock)
                    {
                        _dirEtag = etag;
                        _cachedThemes = parsed;
                    }

                    result.Themes = CloneWithInstallState(parsed, workshopRoot);
                }
                catch (Exception ex)
                {
                    result.Error = "Failed to load online themes: " + ex.Message;
                }
                return result;
            });
        }

        private static WorkshopThemeInfo FetchThemeMetadata(string id)
        {
            WorkshopThemeInfo info = new WorkshopThemeInfo();
            info.Id = id;
            info.Name = id;
            info.Author = "Arkuzo";
            info.Description = "Optional online wallpaper theme";
            info.Version = "1.0.0";
            string imageFile = "image.png";

            try
            {
                string metaUrl = string.Format(
                    "https://api.github.com/repos/{0}/{1}/contents/{2}/{3}/octos.json?ref=main",
                    AutoUpdater.RepoOwner,
                    AutoUpdater.RepoName,
                    WorkshopFolder,
                    Uri.EscapeDataString(id)
                );
                string unusedEtag = null;
                bool nm;
                int code;
                string raw = HttpGetConditional(metaUrl, "application/vnd.github.raw+json", ref unusedEtag, out nm, out code);
                if (string.IsNullOrEmpty(raw))
                {
                    string fallbackUrl = string.Format(
                        "https://raw.githubusercontent.com/{0}/{1}/main/{2}/{3}/octos.json",
                        AutoUpdater.RepoOwner,
                        AutoUpdater.RepoName,
                        WorkshopFolder,
                        Uri.EscapeDataString(id)
                    );
                    raw = HttpGetConditional(fallbackUrl, "application/json", ref unusedEtag, out nm, out code);
                }

                if (!string.IsNullOrEmpty(raw))
                {
                    Dictionary<string, object> root = Json.Deserialize<Dictionary<string, object>>(raw);
                    if (root != null)
                    {
                        if (root.ContainsKey("name") && root["name"] != null) info.Name = Convert.ToString(root["name"]);
                        if (root.ContainsKey("author") && root["author"] != null) info.Author = Convert.ToString(root["author"]);
                        if (root.ContainsKey("description") && root["description"] != null) info.Description = Convert.ToString(root["description"]);
                        if (root.ContainsKey("version") && root["version"] != null)
                        {
                            string ver = Convert.ToString(root["version"]).Trim();
                            if (!string.IsNullOrEmpty(ver)) info.Version = ver;
                        }
                        if (root.ContainsKey("image") && root["image"] != null)
                        {
                            string im = Convert.ToString(root["image"]).Trim();
                            if (!string.IsNullOrEmpty(im)) imageFile = im;
                        }
                    }
                }
            }
            catch { }

            info.ImageUrl = string.Format(
                "https://raw.githubusercontent.com/{0}/{1}/main/{2}/{3}/{4}?v={5}",
                AutoUpdater.RepoOwner,
                AutoUpdater.RepoName,
                WorkshopFolder,
                Uri.EscapeDataString(id),
                Uri.EscapeDataString(imageFile),
                Uri.EscapeDataString(info.Version ?? "1.0.0")
            );
            return info;
        }

        public static Task<bool> InstallThemeAsync(string themeId, string workshopRoot)
        {
            return Task.Run(delegate
            {
                if (!IsSafeThemeId(themeId) || string.IsNullOrEmpty(workshopRoot)) return false;

                try
                {
                    ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072;
                }
                catch { }

                string tempRoot = Path.Combine(Path.GetTempPath(), "ArkuzoWorkshop_" + Guid.NewGuid().ToString("N"));
                Directory.CreateDirectory(tempRoot);
                string zipPath = Path.Combine(tempRoot, "main.zip");
                string targetDir = Path.Combine(workshopRoot, themeId);

                try
                {
                    string archiveUrl = string.Format(
                        "https://github.com/{0}/{1}/archive/refs/heads/main.zip",
                        AutoUpdater.RepoOwner,
                        AutoUpdater.RepoName
                    );

                    using (WebClient wc = new WebClient())
                    {
                        wc.Headers.Add("User-Agent", "Arkuzo-Workshop/" + AutoUpdater.CurrentVersion);
                        wc.DownloadFile(archiveUrl, zipPath);
                    }

                    string prefix = WorkshopFolder + "/" + themeId + "/";
                    int extracted = 0;

                    string stageDir = Path.Combine(tempRoot, "stage");
                    Directory.CreateDirectory(stageDir);

                    using (ZipArchive archive = ZipFile.OpenRead(zipPath))
                    {
                        foreach (ZipArchiveEntry entry in archive.Entries)
                        {
                            if (string.IsNullOrEmpty(entry.Name)) continue;

                            string full = entry.FullName.Replace('\\', '/');
                            int firstSlash = full.IndexOf('/');
                            if (firstSlash < 0 || firstSlash + 1 >= full.Length) continue;

                            string relFromRepo = full.Substring(firstSlash + 1);
                            if (!relFromRepo.StartsWith(prefix, StringComparison.OrdinalIgnoreCase)) continue;

                            string relInTheme = relFromRepo.Substring(prefix.Length);
                            if (string.IsNullOrEmpty(relInTheme)) continue;

                            string destPath = Path.Combine(stageDir, relInTheme.Replace('/', Path.DirectorySeparatorChar));
                            string fullDest = Path.GetFullPath(destPath);
                            if (!fullDest.StartsWith(Path.GetFullPath(stageDir), StringComparison.OrdinalIgnoreCase)) continue;

                            string destDir = Path.GetDirectoryName(fullDest);
                            if (!string.IsNullOrEmpty(destDir) && !Directory.Exists(destDir))
                            {
                                Directory.CreateDirectory(destDir);
                            }

                            entry.ExtractToFile(fullDest, true);
                            extracted++;
                        }
                    }

                    if (extracted == 0)
                    {
                        string localDir = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, WorkshopFolder, themeId);
                        if (!Directory.Exists(localDir)) return false;
                        CopyDirectory(localDir, stageDir);
                    }

                    Directory.CreateDirectory(workshopRoot);
                    if (Directory.Exists(targetDir))
                    {
                        Directory.Delete(targetDir, true);
                    }
                    CopyDirectory(stageDir, targetDir);
                    return true;
                }
                catch
                {
                    try
                    {
                        string localDir = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, WorkshopFolder, themeId);
                        if (Directory.Exists(localDir))
                        {
                            Directory.CreateDirectory(workshopRoot);
                            if (Directory.Exists(targetDir)) Directory.Delete(targetDir, true);
                            CopyDirectory(localDir, targetDir);
                            return true;
                        }
                    }
                    catch { }
                    return false;
                }
                finally
                {
                    try
                    {
                        if (Directory.Exists(tempRoot)) Directory.Delete(tempRoot, true);
                    }
                    catch { }
                }
            });
        }

        public static bool UninstallTheme(string themeId, string workshopRoot)
        {
            if (!IsSafeThemeId(themeId) || string.IsNullOrEmpty(workshopRoot)) return false;
            try
            {
                string targetDir = Path.Combine(workshopRoot, themeId);
                if (Directory.Exists(targetDir))
                {
                    Directory.Delete(targetDir, true);
                    return true;
                }
            }
            catch { }
            return false;
        }

        private static void MergeLocalWorkshopThemes(List<WorkshopThemeInfo> list)
        {
            try
            {
                string localRoot = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, WorkshopFolder);
                if (!Directory.Exists(localRoot)) return;
                string[] dirs = Directory.GetDirectories(localRoot);
                for (int i = 0; i < dirs.Length; i++)
                {
                    string dir = dirs[i];
                    string id = Path.GetFileName(dir);
                    if (!IsSafeThemeId(id)) continue;
                    if (!File.Exists(Path.Combine(dir, "index.html")) && !File.Exists(Path.Combine(dir, "octos.json"))) continue;

                    WorkshopThemeInfo existing = null;
                    for (int k = 0; k < list.Count; k++)
                    {
                        if (string.Equals(list[k].Id, id, StringComparison.OrdinalIgnoreCase))
                        {
                            existing = list[k];
                            break;
                        }
                    }

                    WorkshopThemeInfo info = new WorkshopThemeInfo();
                    info.Id = id;
                    info.Name = id;
                    info.Author = "Arkuzo";
                    info.Description = "Optional online wallpaper theme";
                    info.Version = "1.0.0";
                    string imageFile = "image.png";

                    string metaPath = Path.Combine(dir, "octos.json");
                    if (File.Exists(metaPath))
                    {
                        try
                        {
                            string raw = File.ReadAllText(metaPath, Encoding.UTF8);
                            Dictionary<string, object> root = Json.Deserialize<Dictionary<string, object>>(raw);
                            if (root != null)
                            {
                                if (root.ContainsKey("name") && root["name"] != null) info.Name = Convert.ToString(root["name"]);
                                if (root.ContainsKey("author") && root["author"] != null) info.Author = Convert.ToString(root["author"]);
                                if (root.ContainsKey("description") && root["description"] != null) info.Description = Convert.ToString(root["description"]);
                                if (root.ContainsKey("version") && root["version"] != null)
                                {
                                    string ver = Convert.ToString(root["version"]).Trim();
                                    if (!string.IsNullOrEmpty(ver)) info.Version = ver;
                                }
                                if (root.ContainsKey("image") && root["image"] != null)
                                {
                                    string im = Convert.ToString(root["image"]).Trim();
                                    if (!string.IsNullOrEmpty(im)) imageFile = im;
                                }
                            }
                        }
                        catch { }
                    }

                    if (existing != null && CompareVersions(info.Version, existing.Version) <= 0)
                    {
                        continue;
                    }

                    string imgPath = Path.Combine(dir, imageFile);
                    if (File.Exists(imgPath))
                    {
                        try
                        {
                            byte[] bytes = File.ReadAllBytes(imgPath);
                            info.ImageUrl = "data:image/png;base64," + Convert.ToBase64String(bytes);
                        }
                        catch { }
                    }

                    if (existing != null)
                    {
                        existing.Name = info.Name;
                        existing.Author = info.Author;
                        existing.Description = info.Description;
                        existing.Version = info.Version;
                        if (!string.IsNullOrEmpty(info.ImageUrl)) existing.ImageUrl = info.ImageUrl;
                    }
                    else
                    {
                        list.Add(info);
                    }
                }
            }
            catch { }
        }

        private static List<WorkshopThemeInfo> CloneWithInstallState(List<WorkshopThemeInfo> list, string workshopRoot)
        {
            List<WorkshopThemeInfo> copy = new List<WorkshopThemeInfo>();
            for (int i = 0; i < list.Count; i++)
            {
                WorkshopThemeInfo src = list[i];
                WorkshopThemeInfo dst = new WorkshopThemeInfo();
                dst.Id = src.Id;
                dst.Name = src.Name;
                dst.Author = src.Author;
                dst.Description = src.Description;
                dst.ImageUrl = src.ImageUrl;
                dst.Version = src.Version ?? "1.0.0";
                dst.Installed = IsThemeInstalled(workshopRoot, src.Id);
                if (dst.Installed)
                {
                    dst.InstalledVersion = ReadInstalledVersion(workshopRoot, src.Id);
                    dst.HasUpdate = CompareVersions(dst.Version, dst.InstalledVersion) > 0;
                }
                copy.Add(dst);
            }
            return copy;
        }

        private static string ReadInstalledVersion(string workshopRoot, string id)
        {
            try
            {
                string metaPath = Path.Combine(workshopRoot, id, "octos.json");
                if (File.Exists(metaPath))
                {
                    string raw = File.ReadAllText(metaPath, Encoding.UTF8);
                    Dictionary<string, object> root = Json.Deserialize<Dictionary<string, object>>(raw);
                    if (root != null && root.ContainsKey("version") && root["version"] != null)
                    {
                        string v = Convert.ToString(root["version"]).Trim();
                        if (!string.IsNullOrEmpty(v)) return v;
                    }
                }
            }
            catch { }
            return "1.0.0";
        }

        private static int CompareVersions(string a, string b)
        {
            string[] pa = (a ?? "0").TrimStart('v', 'V').Split('.');
            string[] pb = (b ?? "0").TrimStart('v', 'V').Split('.');
            int n = Math.Max(pa.Length, pb.Length);
            for (int i = 0; i < n; i++)
            {
                int va = 0, vb = 0;
                if (i < pa.Length) int.TryParse(pa[i], out va);
                if (i < pb.Length) int.TryParse(pb[i], out vb);
                if (va != vb) return va > vb ? 1 : -1;
            }
            return 0;
        }

        public static async Task<List<string>> AutoUpdateInstalledThemesAsync(string workshopRoot)
        {
            List<string> updated = new List<string>();
            if (string.IsNullOrEmpty(workshopRoot)) return updated;
            try
            {
                WorkshopFetchResult fetch = await FetchThemesAsync(workshopRoot, false);
                if (fetch == null || !string.IsNullOrEmpty(fetch.Error) || fetch.Themes == null) return updated;

                for (int i = 0; i < fetch.Themes.Count; i++)
                {
                    WorkshopThemeInfo t = fetch.Themes[i];
                    if (t != null && t.Installed && t.HasUpdate)
                    {
                        bool ok = await InstallThemeAsync(t.Id, workshopRoot);
                        if (ok) updated.Add(t.Id);
                    }
                }
            }
            catch { }
            return updated;
        }

        private static bool IsThemeInstalled(string workshopRoot, string id)
        {
            if (string.IsNullOrEmpty(workshopRoot) || !IsSafeThemeId(id)) return false;
            string dir = Path.Combine(workshopRoot, id);
            return Directory.Exists(dir) && (File.Exists(Path.Combine(dir, "index.html")) || File.Exists(Path.Combine(dir, "octos.json")));
        }

        private static bool IsSafeThemeId(string id)
        {
            if (string.IsNullOrEmpty(id)) return false;
            if (id.IndexOf("..", StringComparison.Ordinal) >= 0) return false;
            if (id.IndexOf('/') >= 0 || id.IndexOf('\\') >= 0) return false;
            return true;
        }

        private static void CopyDirectory(string sourceDir, string destDir)
        {
            Directory.CreateDirectory(destDir);
            string[] files = Directory.GetFiles(sourceDir);
            for (int i = 0; i < files.Length; i++)
            {
                string name = Path.GetFileName(files[i]);
                File.Copy(files[i], Path.Combine(destDir, name), true);
            }
            string[] dirs = Directory.GetDirectories(sourceDir);
            for (int i = 0; i < dirs.Length; i++)
            {
                string name = Path.GetFileName(dirs[i]);
                CopyDirectory(dirs[i], Path.Combine(destDir, name));
            }
        }

        private static string HttpGetConditional(string url, string accept, ref string etag, out bool notModified, out int statusCode)
        {
            notModified = false;
            statusCode = 0;

            HttpWebRequest req = (HttpWebRequest)WebRequest.Create(url);
            req.UserAgent = "Arkuzo-Workshop/" + AutoUpdater.CurrentVersion;
            req.Accept = accept;
            req.Timeout = 7000;
            req.ReadWriteTimeout = 7000;
            req.CachePolicy = new RequestCachePolicy(RequestCacheLevel.NoCacheNoStore);
            if (!string.IsNullOrEmpty(etag))
            {
                req.Headers["If-None-Match"] = etag;
            }

            try
            {
                using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
                {
                    statusCode = (int)resp.StatusCode;
                    string newEtag = resp.Headers["ETag"];
                    if (!string.IsNullOrEmpty(newEtag))
                    {
                        etag = newEtag;
                    }
                    using (Stream st = resp.GetResponseStream())
                    using (StreamReader sr = new StreamReader(st, Encoding.UTF8))
                    {
                        return sr.ReadToEnd();
                    }
                }
            }
            catch (WebException ex)
            {
                HttpWebResponse httpResp = ex.Response as HttpWebResponse;
                if (httpResp != null)
                {
                    statusCode = (int)httpResp.StatusCode;
                    if (httpResp.StatusCode == HttpStatusCode.NotModified)
                    {
                        notModified = true;
                    }
                }
                return null;
            }
        }
    }
}
