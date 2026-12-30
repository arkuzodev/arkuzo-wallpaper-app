using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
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
        // Only from the catalog: null or 0 for a theme that is not in it.
        public string Category;
        public ArrayList Tags;
        public string Added;
        public string Updated;
        public long Size;
        public List<Dictionary<string, object>> Options = new List<Dictionary<string, object>>();   // id, label and choices, as the window gets those of the library

        public string FilmUrl { get { return "https://arkuzo.lol/app/loops/" + Uri.EscapeDataString(Id) + "-wide.mp4"; } }

        public WorkshopThemeInfo Clone() { return (WorkshopThemeInfo)MemberwiseClone(); }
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
        private static string _head;             // commit of main that _cachedThemes was read from
        private static DateTime _blockedUntil;   // GitHub's hourly limit was reached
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
                catch (Exception ex) { Log.Write("Reading the Workshop", ex); }

                try
                {
                    string etag;
                    List<WorkshopThemeInfo> cached;
                    lock (CacheLock)
                    {
                        if (forceRefresh) _dirEtag = null;
                        etag = _dirEtag;
                        cached = _cachedThemes;
                    }

                    // One small request that is not part of GitHub's hourly API limit tells whether anything was published.
                    string head = RepoFiles.ReadHead("main");
                    if (!forceRefresh && cached != null && (head == null || head == _head || DateTime.UtcNow < _blockedUntil))
                    {
                        result.Themes = Present(cached, workshopRoot);
                        return result;
                    }

                    List<WorkshopThemeInfo> catalog = ReadCatalog(head ?? "main");
                    if (catalog != null)
                    {
                        lock (CacheLock)
                        {
                            _head = head;
                            _cachedThemes = catalog;
                        }
                        result.Themes = Present(catalog, workshopRoot);
                        return result;
                    }

                    // No usable catalog: ask for the folders and then for every theme.
                    string url = string.Format(
                        "{0}/contents/{1}?ref=main",
                        RepoFiles.Api,
                        WorkshopFolder
                    );

                    bool notModified;
                    int statusCode;
                    string raw = HttpGetConditional(url, "application/vnd.github+json", ref etag, out notModified, out statusCode);

                    if (notModified && cached != null)
                    {
                        lock (CacheLock) { _head = head; }
                        result.Themes = Present(cached, workshopRoot);
                        return result;
                    }

                    if (statusCode == 404)
                    {
                        // workshop/ folder has not been pushed to GitHub yet; still include local workshop/ themes
                        result.Themes = Present(null, workshopRoot);
                        return result;
                    }

                    if (statusCode == 403)
                    {
                        result.Error = "GitHub rate limit reached. Try again in a few minutes.";
                        lock (CacheLock) { _blockedUntil = DateTime.UtcNow.AddMinutes(5); }
                        result.Themes = Present(cached, workshopRoot);
                        return result;
                    }

                    if (string.IsNullOrEmpty(raw))
                    {
                        result.Error = "Could not reach GitHub workshop catalog.";
                        result.Themes = Present(cached, workshopRoot);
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

                    lock (CacheLock)
                    {
                        _head = head;
                        _dirEtag = etag;
                        _cachedThemes = parsed;
                    }

                    result.Themes = Present(parsed, workshopRoot);
                }
                catch (Exception ex)
                {
                    result.Error = "Failed to load online themes: " + ex.Message;
                }
                return result;
            });
        }

        /// <summary>What the list that was read last says about a theme, or null. Copies installed before there were tags have none of their own.</summary>
        public static WorkshopThemeInfo Known(string id)
        {
            lock (CacheLock) return _cachedThemes == null ? null : _cachedThemes.Find(delegate(WorkshopThemeInfo t) { return string.Equals(t.Id, id, StringComparison.OrdinalIgnoreCase); });
        }

        /// <summary>The online themes plus the ones in the app's own workshop folder, as they are on disk right now.</summary>
        private static List<WorkshopThemeInfo> Present(List<WorkshopThemeInfo> online, string workshopRoot)
        {
            List<WorkshopThemeInfo> list = new List<WorkshopThemeInfo>();
            foreach (WorkshopThemeInfo theme in online ?? list) list.Add(theme.Clone());
            MergeLocalWorkshopThemes(list);
            foreach (WorkshopThemeInfo theme in list)
            {
                theme.Installed = IsThemeInstalled(workshopRoot, theme.Id);
                if (!theme.Installed) continue;
                theme.InstalledVersion = ReadInstalledVersion(workshopRoot, theme.Id);
                theme.HasUpdate = CompareVersions(theme.Version, theme.InstalledVersion) > 0;
            }
            return list;
        }

        /// <summary>All themes in one file that does not count towards GitHub's hourly limit, newest first. Null when it is missing or damaged.</summary>
        private static List<WorkshopThemeInfo> ReadCatalog(string commit)
        {
            try
            {
                string etag = null;
                bool notModified;
                int code;
                string raw = HttpGetConditional(RepoFiles.Raw + "/" + commit + "/" + WorkshopFolder + "/catalog.json", "application/json", ref etag, out notModified, out code);
                if (string.IsNullOrEmpty(raw)) return null;
                List<WorkshopThemeInfo> list = new List<WorkshopThemeInfo>();
                foreach (Dictionary<string, object> entry in (ArrayList)Json.Deserialize<Dictionary<string, object>>(raw)["themes"])
                {
                    string id = Text(entry, "id", "");
                    if (IsSafeThemeId(id)) list.Add(Online(id, entry));
                }
                return list.Count > 0 ? list : null;
            }
            catch (Exception ex)
            {
                Log.Write("Reading the Workshop catalog", ex);
                return null;
            }
        }

        private static string Text(Dictionary<string, object> from, string key, string otherwise)
        {
            object value;
            string text = from != null && from.TryGetValue(key, out value) ? Convert.ToString(value).Trim() : "";
            return text.Length > 0 ? text : otherwise;
        }

        /// <summary>A theme from its octos.json or its line in the catalog, which has the same fields and a few more.</summary>
        private static WorkshopThemeInfo Describe(string id, Dictionary<string, object> meta)
        {
            WorkshopThemeInfo info = new WorkshopThemeInfo();
            info.Id = id;
            info.Name = Text(meta, "name", id);
            info.Author = Text(meta, "author", "Arkuzo");
            info.Description = Text(meta, "description", "Optional online wallpaper theme");
            info.Version = Text(meta, "version", "1.0.0");
            info.Category = Text(meta, "category", null);
            object tags;
            if (meta != null && meta.TryGetValue("tags", out tags)) info.Tags = tags as ArrayList;
            info.Added = Text(meta, "added", null);
            info.Updated = Text(meta, "updated", null);
            long.TryParse(Text(meta, "size", "0"), out info.Size);
            object options;
            if (meta != null && meta.TryGetValue("options", out options) && options is Dictionary<string, object>)
            {
                foreach (KeyValuePair<string, object> pair in (Dictionary<string, object>)options)
                {
                    Dictionary<string, object> option = pair.Value as Dictionary<string, object>;
                    if (option == null) continue;
                    Dictionary<string, object> o = new Dictionary<string, object>();
                    o["id"] = pair.Key;
                    o["label"] = Text(option, "label", pair.Key);
                    object choices;
                    if (option.TryGetValue("options", out choices) && choices is ArrayList) o["choices"] = choices;
                    info.Options.Add(o);
                }
            }
            return info;
        }

        private static WorkshopThemeInfo Online(string id, Dictionary<string, object> meta)
        {
            WorkshopThemeInfo info = Describe(id, meta);
            info.ImageUrl = string.Format(
                "{0}/main/{1}/{2}/{3}?v={4}",
                RepoFiles.Raw,
                WorkshopFolder,
                Uri.EscapeDataString(id),
                Uri.EscapeDataString(Text(meta, "image", "image.png")),
                Uri.EscapeDataString(info.Version)
            );
            return info;
        }

        private static WorkshopThemeInfo FetchThemeMetadata(string id)
        {
            Dictionary<string, object> meta = null;
            try
            {
                string metaUrl = string.Format(
                    "{0}/contents/{1}/{2}/octos.json?ref=main",
                    RepoFiles.Api,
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
                        "{0}/main/{1}/{2}/octos.json",
                        RepoFiles.Raw,
                        WorkshopFolder,
                        Uri.EscapeDataString(id)
                    );
                    raw = HttpGetConditional(fallbackUrl, "application/json", ref unusedEtag, out nm, out code);
                }
                if (!string.IsNullOrEmpty(raw)) meta = Json.Deserialize<Dictionary<string, object>>(raw);
            }
            catch (Exception ex) { Log.Write("Reading a Workshop theme", ex); }
            return Online(id, meta);
        }

        /// <param name="onBytes">Bytes done and in total, from a worker thread. Both 0 when it has to be the whole archive, whose size GitHub does not tell.</param>
        public static Task<bool> InstallThemeAsync(string themeId, string workshopRoot, Action<long, long> onBytes = null)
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
                string stageDir = Path.Combine(tempRoot, WorkshopFolder, themeId);
                string targetDir = Path.Combine(workshopRoot, themeId);

                try
                {
                    string prefix = WorkshopFolder + "/" + themeId + "/";
                    Predicate<string> inTheme = delegate(string path) { return path.StartsWith(prefix, StringComparison.OrdinalIgnoreCase); };
                    int extracted;
                    try
                    {
                        extracted = RepoFiles.FetchChanged("main", inTheme, null, tempRoot, null, onBytes).Count;
                    }
                    catch (Exception)
                    {
                        if (onBytes != null) onBytes(0, 0);
                        // No file list, for example because GitHub's hourly limit is used up: take the theme out of the whole archive.
                        string zipPath = Path.Combine(tempRoot, "main.zip");
                        using (WebClient wc = new WebClient())
                        {
                            wc.Headers.Add("User-Agent", "Arkuzo-Workshop/" + AutoUpdater.CurrentVersion);
                            wc.DownloadFile(RepoFiles.GitHub + "/archive/refs/heads/main.zip", zipPath);
                        }
                        extracted = RepoFiles.Extract(zipPath, inTheme, tempRoot).Count;
                    }

                    // The list offers a theme from the app's own workshop folder when it is newer, so that one has to be installed.
                    string localRoot = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, WorkshopFolder);
                    bool hasLocal = Directory.Exists(Path.Combine(localRoot, themeId));
                    if (extracted == 0 && !hasLocal) return false;
                    if (extracted == 0 || (hasLocal && CompareVersions(ReadInstalledVersion(localRoot, themeId), ReadInstalledVersion(Path.GetDirectoryName(stageDir), themeId)) > 0))
                    {
                        stageDir = Path.Combine(localRoot, themeId);
                    }

                    Replace(stageDir, targetDir);
                    return true;
                }
                catch
                {
                    try
                    {
                        string localDir = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, WorkshopFolder, themeId);
                        if (Directory.Exists(localDir))
                        {
                            Replace(localDir, targetDir);
                            return true;
                        }
                    }
                    catch (Exception ex) { Log.Write("Installing a Workshop theme", ex); }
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

        // The old copy goes away only once the new one is complete, so a full disk or a file in use never leaves half a theme.
        private static void Replace(string source, string target)
        {
            string root = Path.GetDirectoryName(target);
            string fresh = Path.Combine(root, "." + Guid.NewGuid().ToString("N")), old = fresh + ".old";
            Directory.CreateDirectory(root);
            try
            {
                CopyDirectory(source, fresh);
                if (Directory.Exists(target)) Directory.Move(target, old);
                try { Directory.Move(fresh, target); }
                catch
                {
                    if (Directory.Exists(old)) Directory.Move(old, target);
                    throw;
                }
            }
            finally
            {
                foreach (string left in new string[] { fresh, old })
                {
                    try { if (Directory.Exists(left)) Directory.Delete(left, true); }
                    catch (Exception ex) { Log.Write("Removing the replaced theme", ex); }
                }
            }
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

                    Dictionary<string, object> meta = null;
                    string metaPath = Path.Combine(dir, "octos.json");
                    if (File.Exists(metaPath))
                    {
                        try { meta = Json.Deserialize<Dictionary<string, object>>(File.ReadAllText(metaPath, Encoding.UTF8)); }
                        catch (Exception ex) { Log.Write("Local Workshop themes", ex); }
                    }
                    WorkshopThemeInfo info = Describe(id, meta);

                    if (existing != null && CompareVersions(info.Version, existing.Version) <= 0)
                    {
                        continue;
                    }

                    string imgPath = Path.Combine(dir, Text(meta, "image", "image.png"));
                    if (File.Exists(imgPath)) info.ImageUrl = imgPath;   // ManagerForm turns the path into a link

                    if (existing != null)
                    {
                        info.ImageUrl = info.ImageUrl ?? existing.ImageUrl;
                        info.Added = existing.Added;
                        info.Size = existing.Size;
                        list[list.IndexOf(existing)] = info;
                    }
                    else
                    {
                        list.Insert(0, info);
                    }
                }
            }
            catch { }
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
            catch (Exception ex) { Log.Write("Updating Workshop themes", ex); }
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

        internal static void CopyDirectory(string sourceDir, string destDir)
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
