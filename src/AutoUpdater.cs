using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Cache;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

namespace Arkuzo
{
    internal sealed class UpdateInfo
    {
        public string Channel;
        public string CurrentVersion;
        public string LatestVersion;
        public string Title;
        public string ReleaseUrl;
        public string DownloadUrl;
        public string PublishedAt;
        public List<string> Notes = new List<string>();
    }

    internal static class AutoUpdater
    {
        public const string CurrentVersion = "1.8.0";
        public const string RepoOwner = "arkuzodev";
        public const string RepoName = "arkuzo-wallpaper-app";

        // Update channels are named after the GitHub branch they download from.
        public const string MainChannel = "main";
        public const string BetaChannel = "beta";

        private const string BranchArchive = "/archive/refs/heads/";

        private static readonly JavaScriptSerializer Json = new JavaScriptSerializer();
        private static readonly object CacheLock = new object();
        private static string _contentsEtag;
        private static UpdateInfo _cachedContentsInfo;
        private static string _versionHead;       // commit _versionInfo was read from
        private static UpdateInfo _versionInfo;
        private static string _rawEtag;
        private static UpdateInfo _cachedRawInfo;
        private static string _releasesEtag;
        private static UpdateInfo _cachedReleaseInfo;
        private static DateTime _lastReleasesMissUtc = DateTime.MinValue;
        private static string _changelogEtag;
        private static string _cachedChangelogMd;
        private static DateTime _lastChangelogMissUtc = DateTime.MinValue;

        public static string GetEffectiveLocalVersion()
        {
            string best = CurrentVersion;
            try
            {
                string appDir = AppDomain.CurrentDomain.BaseDirectory;
                string verFile = Path.Combine(appDir, "VERSION");
                if (File.Exists(verFile))
                {
                    string v = (File.ReadAllText(verFile, Encoding.UTF8) ?? "").Trim();
                    if (v.StartsWith("v") || v.StartsWith("V")) v = v.Substring(1);
                    if (!string.IsNullOrEmpty(v) && IsNewer(v, best))
                    {
                        best = v;
                    }
                }

                string jsonFile = Path.Combine(appDir, "version.json");
                if (File.Exists(jsonFile))
                {
                    string raw = File.ReadAllText(jsonFile, Encoding.UTF8);
                    Dictionary<string, object> root = Json.Deserialize<Dictionary<string, object>>(raw);
                    if (root != null && root.ContainsKey("version") && root["version"] != null)
                    {
                        string jv = Convert.ToString(root["version"]).Trim();
                        if (jv.StartsWith("v") || jv.StartsWith("V")) jv = jv.Substring(1);
                        if (!string.IsNullOrEmpty(jv) && IsNewer(jv, best))
                        {
                            best = jv;
                        }
                    }
                }
            }
            catch { }
            return best;
        }

        public static string NormalizeChannel(string channel)
        {
            return string.Equals(channel, BetaChannel, StringComparison.OrdinalIgnoreCase) ? BetaChannel : MainChannel;
        }

        private static string ArchiveUrl(string channel)
        {
            return RepoFiles.GitHub + BranchArchive + channel + ".zip";
        }

        // Leaving beta has to offer main even though its version is usually lower.
        internal static bool ShouldOffer(string latest, string local, string channel, string installedChannel)
        {
            bool leavingBeta = channel == MainChannel && installedChannel == BetaChannel;
            return IsNewer(latest, local) || (leavingBeta && IsNewer(local, latest));
        }

        public static Task<UpdateInfo> CheckForUpdatesAsync(bool forceRefresh, string channel, string installedChannel)
        {
            return Task.Run(delegate
            {
                try
                {
                    ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072; // TLS 1.2
                }
                catch (Exception ex) { Log.Write("Checking for updates", ex); }

                if (forceRefresh)
                {
                    lock (CacheLock)
                    {
                        _versionHead = null;
                        _contentsEtag = null;
                        _rawEtag = null;
                        _releasesEtag = null;
                        _lastReleasesMissUtc = DateTime.MinValue;
                        _changelogEtag = null;
                        _lastChangelogMissUtc = DateTime.MinValue;
                    }
                }

                UpdateInfo versionInfo = TryCheckVersionJson(channel);
                // GitHub's "latest release" never includes pre-releases, so it only speaks for main.
                UpdateInfo releaseInfo = channel == MainChannel ? TryCheckReleasesApi(forceRefresh) : null;
                UpdateInfo info = null;

                if (versionInfo != null && releaseInfo != null)
                {
                    info = IsNewer(releaseInfo.LatestVersion, versionInfo.LatestVersion) ? releaseInfo : versionInfo;
                }
                else
                {
                    info = versionInfo ?? releaseInfo;
                }

                string localVer = GetEffectiveLocalVersion();
                // A version that had to be rolled back is only offered again when the user asks.
                if (info != null && !forceRefresh && info.LatestVersion == UpdateInstaller.FailedVersion(AppDomain.CurrentDomain.BaseDirectory)) return null;
                if (info != null && ShouldOffer(info.LatestVersion, localVer, channel, installedChannel))
                {
                    info.CurrentVersion = localVer;
                    if (info.Notes == null || info.Notes.Count == 0)
                    {
                        List<string> changelogNotes = TryFetchChangelogNotes(info.LatestVersion, forceRefresh, channel);
                        if (changelogNotes != null && changelogNotes.Count > 0)
                        {
                            info.Notes = changelogNotes;
                        }
                    }
                    return info;
                }
                return null;
            });
        }

        private static List<string> TryFetchChangelogNotes(string targetVersion, bool forceRefresh, string channel)
        {
            try
            {
                string etag;
                string cachedMd;
                lock (CacheLock)
                {
                    if (!forceRefresh && (DateTime.UtcNow - _lastChangelogMissUtc).TotalMinutes < 10.0)
                    {
                        return ParseChangelogSection(_cachedChangelogMd, targetVersion);
                    }
                    etag = _changelogEtag;
                    cachedMd = _cachedChangelogMd;
                }

                string url = RepoFiles.Api + "/contents/CHANGELOG.md?ref=" + channel;
                bool notModified;
                int statusCode;
                string md = HttpGetConditional(url, "application/vnd.github.raw+json", ref etag, out notModified, out statusCode);
                if (notModified)
                {
                    return ParseChangelogSection(cachedMd, targetVersion);
                }

                if (statusCode == 404 || statusCode == 403 || string.IsNullOrEmpty(md))
                {
                    lock (CacheLock)
                    {
                        _lastChangelogMissUtc = DateTime.UtcNow;
                    }
                    return null;
                }

                lock (CacheLock)
                {
                    _changelogEtag = etag;
                    _cachedChangelogMd = md;
                    _lastChangelogMissUtc = DateTime.MinValue;
                }
                return ParseChangelogSection(md, targetVersion);
            }
            catch
            {
                return null;
            }
        }

        private static List<string> ParseChangelogSection(string md, string targetVersion)
        {
            List<string> notes = new List<string>();
            if (string.IsNullOrEmpty(md)) return notes;

            string[] lines = md.Replace("\r\n", "\n").Split('\n');
            bool inTargetSection = false;
            bool capturedAnyHeader = false;
            string verNeedle = (targetVersion ?? "").Trim();

            for (int i = 0; i < lines.Length; i++)
            {
                string rawLine = lines[i].Trim();
                if (rawLine.StartsWith("## "))
                {
                    if (inTargetSection) break;
                    if (!string.IsNullOrEmpty(verNeedle) && rawLine.IndexOf(verNeedle, StringComparison.OrdinalIgnoreCase) >= 0)
                    {
                        inTargetSection = true;
                        capturedAnyHeader = true;
                        continue;
                    }
                    if (string.IsNullOrEmpty(verNeedle) && !capturedAnyHeader)
                    {
                        inTargetSection = true;
                        capturedAnyHeader = true;
                        continue;
                    }
                    continue;
                }

                if (!inTargetSection) continue;
                if (rawLine.StartsWith("#")) continue;
                if (rawLine.StartsWith("- ") || rawLine.StartsWith("* ") || rawLine.StartsWith("• "))
                {
                    string item = rawLine.Substring(2).Trim();
                    if (!string.IsNullOrEmpty(item)) notes.Add(item);
                }
            }

            // Fallback: if no exact version header matched, take the first ## section
            if (notes.Count == 0 && !capturedAnyHeader)
            {
                bool inFirst = false;
                for (int i = 0; i < lines.Length; i++)
                {
                    string rawLine = lines[i].Trim();
                    if (rawLine.StartsWith("## "))
                    {
                        if (inFirst) break;
                        inFirst = true;
                        continue;
                    }
                    if (!inFirst) continue;
                    if (rawLine.StartsWith("- ") || rawLine.StartsWith("* ") || rawLine.StartsWith("• "))
                    {
                        string item = rawLine.Substring(2).Trim();
                        if (!string.IsNullOrEmpty(item)) notes.Add(item);
                    }
                }
            }
            return notes;
        }

        private static UpdateInfo TryCheckReleasesApi(bool forceRefresh)
        {
            try
            {
                string cachedEtag;
                UpdateInfo cachedInfo;
                lock (CacheLock)
                {
                    if (!forceRefresh && (DateTime.UtcNow - _lastReleasesMissUtc).TotalMinutes < 10.0)
                    {
                        return _cachedReleaseInfo;
                    }
                    cachedEtag = _releasesEtag;
                    cachedInfo = _cachedReleaseInfo;
                }

                string url = RepoFiles.Api + "/releases/latest";
                bool notModified;
                int statusCode;
                string raw = HttpGetConditional(url, "application/vnd.github+json", ref cachedEtag, out notModified, out statusCode);
                if (notModified)
                {
                    return cachedInfo;
                }

                if (statusCode == 404 || statusCode == 403 || string.IsNullOrEmpty(raw))
                {
                    lock (CacheLock)
                    {
                        _lastReleasesMissUtc = DateTime.UtcNow;
                        _cachedReleaseInfo = null;
                    }
                    return null;
                }

                Dictionary<string, object> root = Json.Deserialize<Dictionary<string, object>>(raw);
                if (root == null || !root.ContainsKey("tag_name")) return null;

                string tag = Convert.ToString(root["tag_name"] ?? "").Trim();
                if (tag.StartsWith("v") || tag.StartsWith("V")) tag = tag.Substring(1);
                if (string.IsNullOrEmpty(tag)) return null;

                UpdateInfo info = new UpdateInfo();
                info.Channel = MainChannel;
                info.CurrentVersion = CurrentVersion;
                info.LatestVersion = tag;
                info.Title = root.ContainsKey("name") && root["name"] != null ? Convert.ToString(root["name"]) : ("Arkuzo v" + tag);
                info.ReleaseUrl = root.ContainsKey("html_url") ? Convert.ToString(root["html_url"]) : ("https://github.com/" + RepoOwner + "/" + RepoName + "/releases/latest");
                info.PublishedAt = root.ContainsKey("published_at") ? Convert.ToString(root["published_at"]) : "";
                info.Notes = ParseNotes(root.ContainsKey("body") ? Convert.ToString(root["body"] ?? "") : "");

                if (root.ContainsKey("assets") && root["assets"] is ArrayList)
                {
                    foreach (object aObj in (ArrayList)root["assets"])
                    {
                        Dictionary<string, object> asset = aObj as Dictionary<string, object>;
                        if (asset == null || !asset.ContainsKey("browser_download_url")) continue;
                        string dl = Convert.ToString(asset["browser_download_url"] ?? "");
                        if (dl.EndsWith(".zip", StringComparison.OrdinalIgnoreCase) || dl.EndsWith(".exe", StringComparison.OrdinalIgnoreCase))
                        {
                            info.DownloadUrl = dl;
                            break;
                        }
                    }
                }
                if (string.IsNullOrEmpty(info.DownloadUrl))
                {
                    info.DownloadUrl = ArchiveUrl(MainChannel);
                }

                lock (CacheLock)
                {
                    _releasesEtag = cachedEtag;
                    _cachedReleaseInfo = info;
                    _lastReleasesMissUtc = DateTime.MinValue;
                }
                return info;
            }
            catch
            {
                return null;
            }
        }

        private static UpdateInfo TryCheckVersionJson(string channel)
        {
            try
            {
                // Asking for the commit is free. The API is not: 60 calls an hour, and an update needs one for its file list.
                string head = RepoFiles.ReadHead(channel);
                string contentsEtag;
                UpdateInfo cachedContents;
                string rawEtag;
                UpdateInfo cachedRaw;
                lock (CacheLock)
                {
                    if (head != null && head == _versionHead && _versionInfo.Channel == channel) return _versionInfo;
                    contentsEtag = _contentsEtag;
                    cachedContents = _cachedContentsInfo;
                    rawEtag = _rawEtag;
                    cachedRaw = _cachedRawInfo;
                }
                // An ETag from the other channel must not turn into a "not modified" hit for this one.
                if (cachedContents == null || cachedContents.Channel != channel) contentsEtag = null;
                if (cachedRaw == null || cachedRaw.Channel != channel) rawEtag = null;

                string apiUrl = RepoFiles.Api + "/contents/version.json?ref=" + (head ?? channel);
                bool notModified;
                int statusCode;
                string raw = HttpGetConditional(apiUrl, "application/vnd.github.raw+json", ref contentsEtag, out notModified, out statusCode);
                if (notModified)
                {
                    return RememberVersion(head, cachedContents);
                }
                if (!string.IsNullOrEmpty(raw))
                {
                    UpdateInfo parsed = ParseVersionJson(raw, channel);
                    if (parsed != null)
                    {
                        lock (CacheLock)
                        {
                            _contentsEtag = contentsEtag;
                            _cachedContentsInfo = parsed;
                        }
                        return RememberVersion(head, parsed);
                    }
                }

                string rawUrl = RepoFiles.Raw + "/" + (head ?? channel) + "/version.json";
                bool rawNotModified;
                int rawStatus;
                string rawBody = HttpGetConditional(rawUrl, "application/json", ref rawEtag, out rawNotModified, out rawStatus);
                if (rawNotModified)
                {
                    return RememberVersion(head, cachedRaw);
                }
                if (!string.IsNullOrEmpty(rawBody))
                {
                    UpdateInfo parsedRaw = ParseVersionJson(rawBody, channel);
                    if (parsedRaw != null)
                    {
                        lock (CacheLock)
                        {
                            _rawEtag = rawEtag;
                            _cachedRawInfo = parsedRaw;
                        }
                        return RememberVersion(head, parsedRaw);
                    }
                }
                return null;
            }
            catch
            {
                return null;
            }
        }

        private static UpdateInfo RememberVersion(string head, UpdateInfo info)
        {
            lock (CacheLock)
            {
                _versionHead = head;
                _versionInfo = info;
            }
            return info;
        }

        internal static UpdateInfo ParseVersionJson(string raw, string channel)
        {
            Dictionary<string, object> root = Json.Deserialize<Dictionary<string, object>>(raw);
            if (root == null || !root.ContainsKey("version")) return null;

            string ver = Convert.ToString(root["version"] ?? "").Trim();
            if (ver.StartsWith("v") || ver.StartsWith("V")) ver = ver.Substring(1);
            if (string.IsNullOrEmpty(ver)) return null;

            UpdateInfo info = new UpdateInfo();
            info.Channel = channel;
            info.CurrentVersion = CurrentVersion;
            info.LatestVersion = ver;
            info.Title = "Arkuzo v" + ver;
            info.PublishedAt = root.ContainsKey("date") ? Convert.ToString(root["date"] ?? "") : "";
            info.ReleaseUrl = root.ContainsKey("releaseUrl") ? Convert.ToString(root["releaseUrl"]) : ("https://github.com/" + RepoOwner + "/" + RepoName + "/releases/latest");
            // A merge between the branches can carry the other branch's archive link along.
            string link = root.ContainsKey("downloadUrl") ? Convert.ToString(root["downloadUrl"]) : "";
            info.DownloadUrl = channel == MainChannel && link.Length > 0 && link.IndexOf(BranchArchive, StringComparison.Ordinal) < 0 ? link : ArchiveUrl(channel);

            if (root.ContainsKey("notes") && root["notes"] is ArrayList)
            {
                foreach (object n in (ArrayList)root["notes"])
                {
                    string s = Convert.ToString(n ?? "").Trim();
                    if (!string.IsNullOrEmpty(s)) info.Notes.Add(s);
                }
            }
            return info;
        }

        private static string HttpGetConditional(string url, string accept, ref string etag, out bool notModified, out int statusCode)
        {
            notModified = false;
            statusCode = 0;

            HttpWebRequest req = (HttpWebRequest)WebRequest.Create(url);
            req.UserAgent = "Arkuzo-Updater/" + CurrentVersion;
            req.Accept = accept;
            req.Timeout = 6000;
            req.ReadWriteTimeout = 6000;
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

        private static List<string> ParseNotes(string body)
        {
            List<string> list = new List<string>();
            if (string.IsNullOrEmpty(body)) return list;
            string[] lines = body.Replace("\r\n", "\n").Split('\n');
            for (int i = 0; i < lines.Length; i++)
            {
                string l = lines[i].Trim();
                if (string.IsNullOrEmpty(l)) continue;
                if (l.StartsWith("#")) continue;
                if (l.StartsWith("- ") || l.StartsWith("* ") || l.StartsWith("• "))
                {
                    l = l.Substring(2).Trim();
                }
                if (!string.IsNullOrEmpty(l)) list.Add(l);
            }
            return list;
        }

        public static bool IsNewer(string latest, string current)
        {
            try
            {
                Version vLatest = new Version(NormalizeVer(latest));
                Version vCurrent = new Version(NormalizeVer(current));
                return vLatest > vCurrent;
            }
            catch
            {
                return !string.Equals(latest, current, StringComparison.OrdinalIgnoreCase);
            }
        }

        private static string NormalizeVer(string v)
        {
            if (string.IsNullOrEmpty(v)) return "0.0.0";
            int dash = v.IndexOf('-');
            if (dash > 0) v = v.Substring(0, dash);
            string[] parts = v.Split('.');
            if (parts.Length == 2) return parts[0] + "." + parts[1] + ".0";
            return v;
        }

        private static int _installing;

        public static Task<bool> DownloadAndInstallAsync(UpdateInfo info, string appDir, string installedChannel, Action<int, string> onProgress)
        {
            return Task.Run(delegate
            {
                if (Interlocked.Exchange(ref _installing, 1) == 1) return false;
                string jobDir = null;
                try
                {
                    ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072;
                    UpdateInstaller.RequireWritable(appDir);

                    string tempRoot = Path.Combine(Path.GetTempPath(), "ArkuzoUpdate");
                    DeleteFolder(tempRoot);
                    jobDir = Path.Combine(tempRoot, Guid.NewGuid().ToString("N"));
                    string newDir = Path.Combine(jobDir, "new");
                    Directory.CreateDirectory(newDir);
                    if (onProgress != null) onProgress(5, "Downloading update...");

                    bool confirmsStart;
                    string version = DownloadChangedFiles(info, appDir, newDir, onProgress, out confirmsStart)
                        ?? DownloadZip(info, appDir, jobDir, newDir, onProgress, out confirmsStart);

                    if (onProgress != null) onProgress(98, "Installing & restarting...");
                    UpdateInstaller.Launch(jobDir, appDir, version, confirmsStart, installedChannel);
                    return true;
                }
                catch (Exception ex)
                {
                    if (jobDir != null) DeleteFolder(jobDir);
                    if (onProgress != null) onProgress(0, "Update failed: " + ex.Message);
                    return false;
                }
                finally
                {
                    _installing = 0;
                }
            });
        }

        // What an installation needs. Sources, docs, tests and the Workshop themes (fetched one by one from the Workshop tab) stay on GitHub.
        private static bool IsAppFile(string path)
        {
            return Bootstrap.ShouldCopyRepoFile(path)
                || string.Equals(path, "Arkuzo.exe", StringComparison.OrdinalIgnoreCase)
                || (path.IndexOf('/') < 0 && path.EndsWith(".dll", StringComparison.OrdinalIgnoreCase));
        }

        // Null when single files are not available, for example because GitHub's hourly limit is used up: then the zip has to do.
        private static string DownloadChangedFiles(UpdateInfo info, string appDir, string newDir, Action<int, string> onProgress, out bool confirmsStart)
        {
            confirmsStart = false;
            try
            {
                List<string> files = RepoFiles.FetchChanged(info.Channel, IsAppFile, appDir, newDir, delegate(int pct, string detail)
                {
                    if (onProgress != null) onProgress(5 + pct * 9 / 10, "Downloading update... " + detail);
                });
                return CheckPackage(info, files, appDir, newDir, out confirmsStart);
            }
            catch (Exception)
            {
                DeleteFolder(newDir);
                return null;
            }
        }

        private static string DownloadZip(UpdateInfo info, string appDir, string jobDir, string newDir, Action<int, string> onProgress, out bool confirmsStart)
        {
            string branchUrl = ArchiveUrl(info.Channel);
            string firstUrl = (info.DownloadUrl ?? "").EndsWith(".zip", StringComparison.OrdinalIgnoreCase) ? info.DownloadUrl : branchUrl;
            string zipPath = Path.Combine(jobDir, "update.zip");
            for (string url = firstUrl; ; url = branchUrl)
            {
                try
                {
                    DownloadPackage(url, zipPath, onProgress);
                    if (onProgress != null) onProgress(93, "Extracting package...");
                    return CheckPackage(info, RepoFiles.Extract(zipPath, IsAppFile, newDir), appDir, newDir, out confirmsStart);
                }
                catch (Exception)
                {
                    DeleteFolder(newDir);
                    if (url == branchUrl) throw;
                }
            }
        }

        // Returns the version of the new Arkuzo.exe. Throws unless the files make a complete Arkuzo of at least the announced version.
        private static string CheckPackage(UpdateInfo info, List<string> files, string appDir, string newDir, out bool confirmsStart)
        {
            foreach (string name in new string[] { "Arkuzo.exe", "ui/index.html", "Microsoft.Web.WebView2.Core.dll", "WebView2Loader.dll" })
            {
                bool included = files.Exists(delegate(string f) { return string.Equals(f, name, StringComparison.OrdinalIgnoreCase); });
                bool kept = name.EndsWith(".dll") && File.Exists(Path.Combine(appDir, name));
                if (!included && !kept) throw new InvalidDataException("The download is incomplete: " + name + " is missing.");
            }

            string exe = Path.Combine(newDir, "Arkuzo.exe");
            if (!File.Exists(exe)) exe = Path.Combine(appDir, "Arkuzo.exe");    // unchanged, so not downloaded
            string version = UpdateInstaller.ReadExeVersion(exe, out confirmsStart);
            if (IsNewer(info.LatestVersion, version)) throw new InvalidDataException("The download contains version " + version + " instead of " + info.LatestVersion + ".");
            return version;
        }

        private static void DeleteFolder(string dir)
        {
            try
            {
                if (Directory.Exists(dir)) Directory.Delete(dir, true);
            }
            catch (IOException) { }                  // the helper of an earlier update may still be running
            catch (UnauthorizedAccessException) { }
        }

        private static void DownloadPackage(string url, string destinationPath, Action<int, string> onProgress)
        {
            using (WebClient wc = new WebClient())
            {
                wc.Headers.Add("User-Agent", "Arkuzo-Updater/" + CurrentVersion);
                int lastPct = 0;
                wc.DownloadProgressChanged += delegate(object s, DownloadProgressChangedEventArgs ev)
                {
                    int rawPct = ev.ProgressPercentage >= 0 ? ev.ProgressPercentage : 0;
                    int pct = Math.Max(5, Math.Min(90, (int)(rawPct * 0.85) + 5));
                    if (pct != lastPct)
                    {
                        lastPct = pct;
                        if (onProgress != null)
                        {
                            string msg = ev.ProgressPercentage >= 0
                                ? string.Format("Downloading update... {0}%", ev.ProgressPercentage)
                                : string.Format("Downloading update... ({0} KB)", ev.BytesReceived / 1024);
                            onProgress(pct, msg);
                        }
                    }
                };
                Task dlTask = wc.DownloadFileTaskAsync(new Uri(url), destinationPath);
                dlTask.Wait();
            }
        }
    }
}
