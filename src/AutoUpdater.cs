using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Text;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

namespace Arkuzo
{
    internal sealed class UpdateInfo
    {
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
        public const string CurrentVersion = "1.0.0";
        public const string RepoOwner = "arkuzodev";
        public const string RepoName = "arkuzo-wallpaper-app";

        private static readonly JavaScriptSerializer Json = new JavaScriptSerializer();

        public static Task<UpdateInfo> CheckForUpdatesAsync()
        {
            return Task.Run(delegate
            {
                try
                {
                    ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072; // TLS 1.2
                }
                catch { }

                UpdateInfo info = TryCheckReleasesApi();
                if (info == null)
                {
                    info = TryCheckVersionJson();
                }

                if (info != null && IsNewer(info.LatestVersion, CurrentVersion))
                {
                    return info;
                }
                return null;
            });
        }

        private static UpdateInfo TryCheckReleasesApi()
        {
            try
            {
                string url = string.Format("https://api.github.com/repos/{0}/{1}/releases/latest", RepoOwner, RepoName);
                string raw = HttpGet(url);
                if (string.IsNullOrEmpty(raw)) return null;

                Dictionary<string, object> root = Json.Deserialize<Dictionary<string, object>>(raw);
                if (root == null || !root.ContainsKey("tag_name")) return null;

                string tag = Convert.ToString(root["tag_name"] ?? "").Trim();
                if (tag.StartsWith("v") || tag.StartsWith("V")) tag = tag.Substring(1);
                if (string.IsNullOrEmpty(tag)) return null;

                UpdateInfo info = new UpdateInfo();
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
                    info.DownloadUrl = string.Format("https://github.com/{0}/{1}/archive/refs/heads/main.zip", RepoOwner, RepoName);
                }
                return info;
            }
            catch
            {
                return null;
            }
        }

        private static UpdateInfo TryCheckVersionJson()
        {
            try
            {
                string url = string.Format("https://raw.githubusercontent.com/{0}/{1}/main/version.json", RepoOwner, RepoName);
                string raw = HttpGet(url);
                if (string.IsNullOrEmpty(raw)) return null;

                Dictionary<string, object> root = Json.Deserialize<Dictionary<string, object>>(raw);
                if (root == null || !root.ContainsKey("version")) return null;

                string ver = Convert.ToString(root["version"] ?? "").Trim();
                if (ver.StartsWith("v") || ver.StartsWith("V")) ver = ver.Substring(1);
                if (string.IsNullOrEmpty(ver)) return null;

                UpdateInfo info = new UpdateInfo();
                info.CurrentVersion = CurrentVersion;
                info.LatestVersion = ver;
                info.Title = "Arkuzo v" + ver;
                info.PublishedAt = root.ContainsKey("date") ? Convert.ToString(root["date"] ?? "") : "";
                info.ReleaseUrl = root.ContainsKey("releaseUrl") ? Convert.ToString(root["releaseUrl"]) : ("https://github.com/" + RepoOwner + "/" + RepoName + "/releases/latest");
                info.DownloadUrl = root.ContainsKey("downloadUrl") ? Convert.ToString(root["downloadUrl"]) : string.Format("https://github.com/{0}/{1}/archive/refs/heads/main.zip", RepoOwner, RepoName);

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
            catch
            {
                return null;
            }
        }

        private static string HttpGet(string url)
        {
            HttpWebRequest req = (HttpWebRequest)WebRequest.Create(url);
            req.UserAgent = "Arkuzo-Updater/" + CurrentVersion;
            req.Accept = "application/vnd.github+json";
            req.Timeout = 6000;
            req.ReadWriteTimeout = 6000;
            using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
            using (Stream st = resp.GetResponseStream())
            using (StreamReader sr = new StreamReader(st, Encoding.UTF8))
            {
                return sr.ReadToEnd();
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

        public static Task<bool> DownloadAndInstallAsync(UpdateInfo info, string appDir, Action<int, string> onProgress)
        {
            return Task.Run(delegate
            {
                try
                {
                    ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072;
                    string tempRoot = Path.Combine(Path.GetTempPath(), "ArkuzoUpdate");
                    if (Directory.Exists(tempRoot)) Directory.Delete(tempRoot, true);
                    Directory.CreateDirectory(tempRoot);

                    string repoArchiveUrl = string.Format("https://github.com/{0}/{1}/archive/refs/heads/main.zip", RepoOwner, RepoName);
                    string targetUrl = string.IsNullOrEmpty(info.DownloadUrl) ? repoArchiveUrl : info.DownloadUrl;
                    bool isZip = targetUrl.EndsWith(".zip", StringComparison.OrdinalIgnoreCase);
                    string pkgPath = Path.Combine(tempRoot, isZip ? "update.zip" : "Arkuzo.exe");

                    if (onProgress != null) onProgress(5, "Downloading update...");

                    try
                    {
                        DownloadPackage(targetUrl, pkgPath, onProgress);
                    }
                    catch
                    {
                        if (string.Equals(targetUrl, repoArchiveUrl, StringComparison.OrdinalIgnoreCase))
                        {
                            throw;
                        }
                        isZip = true;
                        pkgPath = Path.Combine(tempRoot, "update.zip");
                        if (onProgress != null) onProgress(5, "Downloading latest files from main...");
                        DownloadPackage(repoArchiveUrl, pkgPath, onProgress);
                    }

                    string srcDir = tempRoot;
                    if (isZip)
                    {
                        if (onProgress != null) onProgress(93, "Extracting package...");
                        string extractDir = Path.Combine(tempRoot, "extracted");
                        ZipFile.ExtractToDirectory(pkgPath, extractDir);
                        srcDir = extractDir;
                        // If zip contains a single top-level folder, use it
                        string[] subDirs = Directory.GetDirectories(extractDir);
                        if (subDirs.Length == 1 && Directory.GetFiles(extractDir).Length == 0)
                        {
                            srcDir = subDirs[0];
                        }
                    }

                    if (onProgress != null) onProgress(98, "Installing & restarting...");

                    int pid = Process.GetCurrentProcess().Id;
                    string exePath = Path.Combine(appDir, "Arkuzo.exe");
                    string cmdPath = Path.Combine(tempRoot, "apply-update.cmd");

                    StringBuilder sb = new StringBuilder();
                    sb.AppendLine("@echo off");
                    sb.AppendLine(":waitloop");
                    sb.AppendLine(string.Format("tasklist /FI \"PID eq {0}\" 2>NUL | find /I \"{0}\" >NUL", pid));
                    sb.AppendLine("if \"%ERRORLEVEL%\"==\"0\" (");
                    sb.AppendLine("  timeout /t 1 /nobreak >NUL");
                    sb.AppendLine("  goto waitloop");
                    sb.AppendLine(")");
                    if (isZip)
                    {
                        sb.AppendLine(string.Format("xcopy /E /I /Y \"{0}\\*\" \"{1}\\\" >NUL", srcDir, appDir));
                    }
                    else
                    {
                        sb.AppendLine(string.Format("copy /Y \"{0}\" \"{1}\" >NUL", pkgPath, exePath));
                    }
                    sb.AppendLine(string.Format("start \"\" \"{0}\"", exePath));
                    sb.AppendLine(string.Format("rd /s /q \"{0}\" 2>NUL", tempRoot));

                    File.WriteAllText(cmdPath, sb.ToString(), Encoding.ASCII);

                    ProcessStartInfo psi = new ProcessStartInfo();
                    psi.FileName = "cmd.exe";
                    psi.Arguments = "/c \"" + cmdPath + "\"";
                    psi.CreateNoWindow = true;
                    psi.UseShellExecute = false;
                    psi.WindowStyle = ProcessWindowStyle.Hidden;
                    Process.Start(psi);

                    return true;
                }
                catch (Exception ex)
                {
                    if (onProgress != null) onProgress(0, "Update failed: " + ex.Message);
                    return false;
                }
            });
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
