using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using Microsoft.Web.WebView2.Core;

namespace Arkuzo
{
    // Brings the wallpaper back after a page, the browser behind it or the Windows desktop was restarted.
    internal sealed partial class WallpaperHost
    {
        private readonly List<DateTime> _failures = new List<DateTime>();
        private bool _rebuilding, _rebuildAgain, _rebuildBrowser;

        public event Action BrowserLost;

        private void WatchBrowser(CoreWebView2Environment env)
        {
            env.BrowserProcessExited += delegate(object sender, CoreWebView2BrowserProcessExitedEventArgs e)
            {
                if (_disposed || env != _env || e.BrowserProcessExitKind != CoreWebView2BrowserProcessExitKind.Failed) return;
                Log.Write("Browser", "The browser process ended unexpectedly. Starting it again.");
                Rebuild(true);
            };
        }

        private void OnPageFailed(MonitorSurface s, CoreWebView2ProcessFailedEventArgs e)
        {
            // Everything else either recovers by itself or ends the whole browser, see WatchBrowser.
            if (e.ProcessFailedKind != CoreWebView2ProcessFailedKind.RenderProcessExited) return;
            Log.Write(ThemeAccess.IsImported(s.Item) ? "Own theme" : "Theme " + (s.Item != null ? s.Item.Id : ""), "The page ended unexpectedly (" + e.Reason + "). Loading it again.");
            ReloadPage(s);
        }

        private async void ReloadPage(MonitorSurface s)
        {
            await Task.Delay(RetryDelay());
            if (!_disposed && !s.Disposed) NavigateSurface(s, s.Item, "?v=" + unchecked((uint)Environment.TickCount));
        }

        /// <summary>Explorer took the desktop window, and our windows inside it, down with it.</summary>
        public void OnExplorerRestarted()
        {
            if (_env == null) return;       // still starting: the normal start finds the new desktop
            Log.Write("Desktop", "Explorer was restarted. Showing the wallpaper again.");
            Rebuild(false);
        }

        // A theme that crashes over and over must not keep the computer busy.
        private int RetryDelay()
        {
            DateTime now = DateTime.UtcNow;
            _failures.RemoveAll(delegate(DateTime t) { return (now - t).TotalMinutes > 5; });
            _failures.Add(now);
            return _failures.Count <= 3 ? 1500 : 60000;
        }

        private async void Rebuild(bool browser)
        {
            _rebuildBrowser |= browser;
            _rebuildAgain = true;
            if (_rebuilding) return;
            _rebuilding = true;
            while (_rebuildAgain && !_disposed)
            {
                await Task.Delay(RetryDelay());
                while (_syncingMonitors) await Task.Delay(100);
                if (_disposed) return;
                _rebuildAgain = false;
                browser = _rebuildBrowser;
                _rebuildBrowser = false;
                try
                {
                    foreach (MonitorSurface s in new List<MonitorSurface>(_surfaces.Values)) DisposeSurface(s);
                    _surfaces.Clear();
                    _workerW = FindDesktop();
                    if (browser)
                    {
                        if (BrowserLost != null) BrowserLost();
                        _env = await CreateEnvironment();
                        WatchBrowser(_env);
                    }
                    if (browser) await SyncAndAnnounceAsync();
                    else await SyncMonitorsAsync();
                }
                catch (Exception ex)
                {
                    Log.Write("Restoring the wallpaper", ex);
                    _rebuildAgain = true;
                    _rebuildBrowser |= browser;
                }
            }
            _rebuilding = false;
        }
    }
}
