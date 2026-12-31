using System;
using Microsoft.Web.WebView2.Core;

namespace Arkuzo
{
    // Imported themes are code from strangers, and they receive the PC readings, the sound and the song title.
    // Unless the user allows it, they may load libraries and fonts but cannot send anything to a site of their own.
    // shortcut: a background worker could still open a WebSocket, needs a page policy once WebView2 supports one for mapped folders
    internal static class ThemeAccess
    {
        private static readonly string[] Allowed = new string[]
        {
            // used by the widgets inside the page
            "api.open-meteo.com", "geocoding-api.open-meteo.com", "ipwho.is", "get.geojs.io", "itunes.apple.com",
            ".itunes.apple.com", ".mzstatic.com", "lrclib.net", "i.scdn.co",
            // libraries and fonts
            "cdn.jsdelivr.net", "cdnjs.cloudflare.com", "unpkg.com", "esm.sh", "ajax.googleapis.com", "code.jquery.com",
            "fonts.googleapis.com", "fonts.gstatic.com"
        };

        // Requests cannot be filtered for these, so limited pages (host "wp-") do not get them at all. Nor do the frames inside them:
        // the outermost page decides, and a frame that cannot tell which one that is counts as limited.
        public const string Script = "if(location.hostname==='widgets.arkuzo.local'||!/^https:\\/\\/(web-[0-9a-f]+\\.)?arkuzo\\.local$/.test([].slice.call(location.ancestorOrigins).pop()||self.origin)){['WebTransport','RTCPeerConnection','webkitRTCPeerConnection'].concat(location.hostname==='widgets.arkuzo.local'?[]:'WebSocket')" +       // the policy of a widget (OwnWidgetPages) covers sockets
            ".forEach(function(n){try{Object.defineProperty(window,n,{value:undefined})}catch(e){}})}";

        public static bool IsImported(WallpaperItem item)
        {
            return item != null && !item.IsBuiltIn && !item.IsWorkshop;
        }

        public static bool MayLoad(string method, string url)
        {
            Uri uri;
            if (!Uri.TryCreate(url, UriKind.Absolute, out uri)) return false;
            if (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps) return true;     // data:, blob:
            string host = uri.Host.ToLowerInvariant();
            if (IsOwn(host)) return true;
            if (method != "GET" && method != "HEAD" && method != "OPTIONS") return false;
            foreach (string a in Allowed)
            {
                if (a[0] == '.' ? host.EndsWith(a, StringComparison.Ordinal) : host == a) return true;
            }
            return false;
        }

        public static bool IsOwn(string host)
        {
            return host == "arkuzo.local" || host == "arkuzo-ui.local" || host.EndsWith(".arkuzo.local", StringComparison.Ordinal);
        }
    }

    internal sealed partial class WallpaperHost
    {
        private void GuardPage(MonitorSurface s)
        {
            s.WebView.NavigationStarting += delegate(object sender, CoreWebView2NavigationStartingEventArgs e)
            {
                Uri uri;
                if (!Uri.TryCreate(e.Uri, UriKind.Absolute, out uri) || (uri.Scheme.StartsWith("http") && !ThemeAccess.IsOwn(uri.Host))) e.Cancel = true;
            };
            s.WebView.NewWindowRequested += delegate(object sender, CoreWebView2NewWindowRequestedEventArgs e) { e.Handled = true; };
            s.WebView.WebResourceRequested += delegate(object sender, CoreWebView2WebResourceRequestedEventArgs e)
            {
                if (!s.Limited || ThemeAccess.MayLoad(e.Request.Method, e.Request.Uri)) return;
                e.Response = _env.CreateWebResourceResponse(null, 403, "Blocked by Arkuzo", "");
                Log.Write("Own theme", "Blocked a request to " + new Uri(e.Request.Uri).Host);
            };
        }

        // The filter costs a round trip per outside request, so it is only there while it is needed.
        private void LimitPage(MonitorSurface s, bool limited)
        {
            if (s.Limited == limited) return;
            s.Limited = limited;
            if (limited) s.WebView.AddWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All);
            else s.WebView.RemoveWebResourceRequestedFilter("*", CoreWebView2WebResourceContext.All);
        }
    }
}
