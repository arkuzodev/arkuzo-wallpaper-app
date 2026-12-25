using System;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Windows.Forms;

namespace Arkuzo
{
    /// <summary>
    /// Ensures WebView2 runtime DLLs and Arkuzo UI/wallpaper assets exist beside Arkuzo.exe.
    /// Intentionally has zero references to Microsoft.Web.WebView2 so it can run before those DLLs exist.
    /// </summary>
    internal static class Bootstrap
    {
        private const string WebView2NuGetUrl = "https://www.nuget.org/api/v2/package/Microsoft.Web.WebView2/1.0.2903.40";

        private static readonly string[] RequiredFiles = new string[]
        {
            "Microsoft.Web.WebView2.Core.dll",
            "WebView2Loader.dll",
            "ui\\index.html",
            "wallpapers\\ArkuzoSpace\\index.html",
            "assets\\logo.png"
        };

        public static bool NeedsBootstrap(string appDir)
        {
            for (int i = 0; i < RequiredFiles.Length; i++)
            {
                if (!File.Exists(Path.Combine(appDir, RequiredFiles[i])))
                {
                    return true;
                }
            }
            return false;
        }

        public static bool EnsureWebView2Only(string appDir)
        {
            if (File.Exists(Path.Combine(appDir, "Microsoft.Web.WebView2.Core.dll"))
                && File.Exists(Path.Combine(appDir, "WebView2Loader.dll")))
            {
                return true;
            }
            return EnsureRuntimeFiles(appDir);
        }

        public static bool EnsureRuntimeFiles(string appDir)
        {
            if (!NeedsBootstrap(appDir))
            {
                return true;
            }

            using (SetupForm form = SetupForm.ForRepair(appDir))
            {
                Application.Run(form);
                return form.Succeeded;
            }
        }

        /// <summary>
        /// A program without anything beside it is a fresh download: asks where Arkuzo should go, or finds the one that is already installed.
        /// Returns the Arkuzo.exe to start instead of this one, or null.
        /// </summary>
        public static string SetUp(string exe)
        {
            using (SetupForm form = SetupForm.ForNew(Setup.Find(Autostart.Command()), exe))
            {
                Application.Run(form);
                return form.Exe;
            }
        }

        internal static void DownloadAndExtract(string appDir, Action<string, int> reportProgress)
        {
            try
            {
                ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072 | SecurityProtocolType.Tls11 | SecurityProtocolType.Tls;
            }
            catch
            {
            }

            bool needWebView2 = !File.Exists(Path.Combine(appDir, "Microsoft.Web.WebView2.Core.dll"))
                || !File.Exists(Path.Combine(appDir, "WebView2Loader.dll"));

            bool needRepoAssets = !File.Exists(Path.Combine(appDir, "ui\\index.html"))
                || !File.Exists(Path.Combine(appDir, "wallpapers\\ArkuzoSpace\\index.html"))
                || !File.Exists(Path.Combine(appDir, "assets\\logo.png"));

            string tempRoot = Path.Combine(Path.GetTempPath(), "ArkuzoBootstrap_" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(tempRoot);

            try
            {
                if (needWebView2)
                {
                    string part = Setup.T("Downloading the browser parts", "Browser-Teile werden geladen");
                    reportProgress(part, 10);
                    string nupkgPath = Path.Combine(tempRoot, "webview2.nupkg");
                    DownloadFile(WebView2NuGetUrl, nupkgPath, delegate(int pct)
                    {
                        int scaled = 10 + (pct * 30) / 100;
                        reportProgress(part, scaled);
                    });

                    using (ZipArchive archive = ZipFile.OpenRead(nupkgPath))
                    {
                        ExtractEntryTo(archive, "lib/net462/Microsoft.Web.WebView2.Core.dll", Path.Combine(appDir, "Microsoft.Web.WebView2.Core.dll"));
                        ExtractEntryTo(archive, "runtimes/win-x64/native/WebView2Loader.dll", Path.Combine(appDir, "WebView2Loader.dll"));
                    }
                }

                if (needRepoAssets)
                {
                    int basePct = needWebView2 ? 48 : 10;
                    string part = Setup.T("Downloading Arkuzo and its wallpapers", "Arkuzo und seine Hintergründe werden geladen");
                    reportProgress(part, basePct);
                    int span = needWebView2 ? 42 : 75;
                    string stageDir = Path.Combine(tempRoot, "new");
                    try
                    {
                        RepoFiles.FetchChanged("main", ShouldCopyRepoFile, appDir, stageDir, delegate(int pct, string detail)
                        {
                            reportProgress(part, basePct + (pct * span) / 100);
                        });
                    }
                    catch (Exception)
                    {
                        // No single files, for example because GitHub's hourly limit is used up: take the whole archive.
                        if (Directory.Exists(stageDir)) Directory.Delete(stageDir, true);
                        string repoZipPath = Path.Combine(tempRoot, "main.zip");
                        DownloadFile(RepoFiles.GitHub + "/archive/refs/heads/main.zip", repoZipPath, delegate(int pct)
                        {
                            reportProgress(part, basePct + (pct * span) / 100);
                        });
                        RepoFiles.Extract(repoZipPath, ShouldCopyRepoFile, stageDir);
                    }

                    reportProgress(Setup.T("Putting everything in place", "Alles wird eingesetzt"), 92);
                    WorkshopService.CopyDirectory(stageDir, appDir);
                }

                reportProgress(Setup.T("Done, Arkuzo starts now", "Fertig, Arkuzo startet"), 100);
            }
            finally
            {
                try
                {
                    if (Directory.Exists(tempRoot))
                    {
                        Directory.Delete(tempRoot, true);
                    }
                }
                catch
                {
                }
            }
        }

        internal static bool ShouldCopyRepoFile(string relPath)
        {
            if (relPath.StartsWith("assets/", StringComparison.OrdinalIgnoreCase)
                || relPath.StartsWith("ui/", StringComparison.OrdinalIgnoreCase)
                || relPath.StartsWith("wallpapers/", StringComparison.OrdinalIgnoreCase))
            {
                return true;
            }

            return string.Equals(relPath, "VERSION", StringComparison.OrdinalIgnoreCase)
                || string.Equals(relPath, "version.json", StringComparison.OrdinalIgnoreCase);
        }

        private static void ExtractEntryTo(ZipArchive archive, string entryPath, string destinationPath)
        {
            foreach (ZipArchiveEntry entry in archive.Entries)
            {
                string normalized = entry.FullName.Replace('\\', '/');
                if (string.Equals(normalized, entryPath, StringComparison.OrdinalIgnoreCase))
                {
                    entry.ExtractToFile(destinationPath, true);
                    return;
                }
            }
            throw new FileNotFoundException("Required entry not found in package: " + entryPath);
        }

        private static void DownloadFile(string url, string destinationPath, Action<int> onPercent)
        {
            HttpWebRequest req = (HttpWebRequest)WebRequest.Create(url);
            req.UserAgent = "Arkuzo-Bootstrap/1.0";
            req.AllowAutoRedirect = true;
            req.Timeout = 60000;

            using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
            using (Stream input = resp.GetResponseStream())
            using (FileStream output = new FileStream(destinationPath, FileMode.Create, FileAccess.Write, FileShare.None))
            {
                long total = resp.ContentLength;
                byte[] buffer = new byte[65536];
                long readTotal = 0;
                int lastPct = -1;
                int read;

                while ((read = input.Read(buffer, 0, buffer.Length)) > 0)
                {
                    output.Write(buffer, 0, read);
                    readTotal += read;
                    if (total > 0)
                    {
                        int pct = (int)Math.Min(100, (readTotal * 100L) / total);
                        if (pct != lastPct)
                        {
                            lastPct = pct;
                            onPercent(pct);
                        }
                    }
                }
            }
        }
    }
}
