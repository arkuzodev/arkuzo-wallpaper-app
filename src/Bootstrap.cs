using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Threading;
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
        private const string RepoArchiveUrl = "https://github.com/arkuzodev/arkuzo-wallpaper-app/archive/refs/heads/main.zip";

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

            try
            {
                ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072 | SecurityProtocolType.Tls11 | SecurityProtocolType.Tls;
            }
            catch
            {
            }

            using (BootstrapForm form = new BootstrapForm(appDir))
            {
                Application.Run(form);
                return form.Succeeded;
            }
        }

        internal static void DownloadAndExtract(string appDir, Action<string, int> reportProgress)
        {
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
                    reportProgress("Downloading WebView2 runtime libraries...", 10);
                    string nupkgPath = Path.Combine(tempRoot, "webview2.nupkg");
                    DownloadFile(WebView2NuGetUrl, nupkgPath, delegate(int pct)
                    {
                        int scaled = 10 + (pct * 30) / 100;
                        reportProgress(string.Format("Downloading WebView2 runtime libraries... {0}%", pct), scaled);
                    });

                    reportProgress("Extracting WebView2 libraries...", 42);
                    using (ZipArchive archive = ZipFile.OpenRead(nupkgPath))
                    {
                        ExtractEntryTo(archive, "lib/net462/Microsoft.Web.WebView2.Core.dll", Path.Combine(appDir, "Microsoft.Web.WebView2.Core.dll"));
                        ExtractEntryTo(archive, "runtimes/win-x64/native/WebView2Loader.dll", Path.Combine(appDir, "WebView2Loader.dll"));
                    }
                }

                if (needRepoAssets)
                {
                    int basePct = needWebView2 ? 48 : 10;
                    reportProgress("Downloading Arkuzo assets and wallpapers...", basePct);
                    string repoZipPath = Path.Combine(tempRoot, "main.zip");
                    DownloadFile(RepoArchiveUrl, repoZipPath, delegate(int pct)
                    {
                        int span = needWebView2 ? 42 : 75;
                        int scaled = basePct + (pct * span) / 100;
                        reportProgress(string.Format("Downloading Arkuzo assets and wallpapers... {0}%", pct), scaled);
                    });

                    reportProgress("Installing UI, wallpapers, and icons...", 92);
                    using (ZipArchive archive = ZipFile.OpenRead(repoZipPath))
                    {
                        foreach (ZipArchiveEntry entry in archive.Entries)
                        {
                            if (string.IsNullOrEmpty(entry.Name))
                            {
                                continue;
                            }

                            string fullName = entry.FullName.Replace('\\', '/');
                            int firstSlash = fullName.IndexOf('/');
                            if (firstSlash < 0 || firstSlash + 1 >= fullName.Length)
                            {
                                continue;
                            }

                            string relPath = fullName.Substring(firstSlash + 1);
                            if (!ShouldCopyRepoFile(relPath))
                            {
                                continue;
                            }

                            string destPath = Path.Combine(appDir, relPath.Replace('/', Path.DirectorySeparatorChar));
                            string destDir = Path.GetDirectoryName(destPath);
                            if (!string.IsNullOrEmpty(destDir) && !Directory.Exists(destDir))
                            {
                                Directory.CreateDirectory(destDir);
                            }

                            entry.ExtractToFile(destPath, true);
                        }
                    }
                }

                reportProgress("Ready! Launching Arkuzo...", 100);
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

        private static bool ShouldCopyRepoFile(string relPath)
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

        private sealed class BootstrapForm : Form
        {
            private readonly string _appDir;
            private readonly Label _statusLabel;
            private readonly Panel _progressFill;
            private readonly Panel _progressTrack;
            private int _percent;

            public bool Succeeded { get; private set; }

            public BootstrapForm(string appDir)
            {
                _appDir = appDir;
                FormBorderStyle = FormBorderStyle.None;
                StartPosition = FormStartPosition.CenterScreen;
                Size = new Size(440, 172);
                BackColor = Color.FromArgb(14, 17, 23);
                ForeColor = Color.FromArgb(240, 244, 248);
                ShowInTaskbar = true;
                Text = "Arkuzo Setup";
                DoubleBuffered = true;

                Label titleLabel = new Label();
                titleLabel.Text = "ARKUZO";
                titleLabel.Font = new Font("Segoe UI", 14f, FontStyle.Bold);
                titleLabel.ForeColor = Color.FromArgb(240, 244, 248);
                titleLabel.Location = new Point(26, 24);
                titleLabel.AutoSize = true;

                Label subLabel = new Label();
                subLabel.Text = "First-launch setup";
                subLabel.Font = new Font("Segoe UI", 9.5f, FontStyle.Regular);
                subLabel.ForeColor = Color.FromArgb(139, 152, 169);
                subLabel.Location = new Point(28, 54);
                subLabel.AutoSize = true;

                _statusLabel = new Label();
                _statusLabel.Text = "Preparing runtime environment...";
                _statusLabel.Font = new Font("Segoe UI", 9.5f, FontStyle.Regular);
                _statusLabel.ForeColor = Color.FromArgb(203, 213, 225);
                _statusLabel.Location = new Point(28, 92);
                _statusLabel.Size = new Size(384, 22);

                _progressTrack = new Panel();
                _progressTrack.Location = new Point(28, 122);
                _progressTrack.Size = new Size(384, 8);
                _progressTrack.BackColor = Color.FromArgb(30, 38, 50);

                _progressFill = new Panel();
                _progressFill.Location = new Point(0, 0);
                _progressFill.Size = new Size(0, 8);
                _progressFill.BackColor = Color.FromArgb(56, 189, 248);
                _progressTrack.Controls.Add(_progressFill);

                Controls.Add(titleLabel);
                Controls.Add(subLabel);
                Controls.Add(_statusLabel);
                Controls.Add(_progressTrack);
            }

            protected override void OnPaint(PaintEventArgs e)
            {
                base.OnPaint(e);
                using (Pen pen = new Pen(Color.FromArgb(46, 56, 72), 1f))
                {
                    e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
                    e.Graphics.DrawRectangle(pen, 0, 0, Width - 1, Height - 1);
                }
            }

            protected override void OnShown(EventArgs e)
            {
                base.OnShown(e);
                ThreadPool.QueueUserWorkItem(delegate
                {
                    try
                    {
                        DownloadAndExtract(_appDir, UpdateProgress);
                        Succeeded = true;
                        BeginInvoke((Action)delegate
                        {
                            Close();
                        });
                    }
                    catch (Exception ex)
                    {
                        BeginInvoke((Action)delegate
                        {
                            MessageBox.Show(
                                this,
                                "Arkuzo could not download its required runtime files.\n\n" + ex.Message,
                                "Arkuzo Setup Failed",
                                MessageBoxButtons.OK,
                                MessageBoxIcon.Error
                            );
                            Succeeded = false;
                            Close();
                        });
                    }
                });
            }

            private void UpdateProgress(string status, int pct)
            {
                if (IsDisposed)
                {
                    return;
                }

                try
                {
                    BeginInvoke((Action)delegate
                    {
                        if (IsDisposed)
                        {
                            return;
                        }
                        _statusLabel.Text = status;
                        _percent = Math.Max(0, Math.Min(100, pct));
                        _progressFill.Width = (_progressTrack.Width * _percent) / 100;
                    });
                }
                catch
                {
                }
            }
        }
    }
}
