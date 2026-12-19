using System;

namespace Arkuzo
{
    internal static class UpdateChannelTest
    {
        private static int _failed;

        private static void Check(string name, object expected, object actual)
        {
            bool ok = Equals(expected, actual);
            if (!ok) _failed++;
            Console.WriteLine((ok ? "ok    " : "FAIL  ") + name + (ok ? "" : "  expected " + expected + ", got " + actual));
        }

        private static int Main()
        {
            Check("unknown channel means main", "main", AutoUpdater.NormalizeChannel("nightly"));
            Check("missing channel means main", "main", AutoUpdater.NormalizeChannel(null));
            Check("beta is recognised", "beta", AutoUpdater.NormalizeChannel("Beta"));

            Check("newer main is offered", true, AutoUpdater.ShouldOffer("1.6.0", "1.5.1", "main", "main"));
            Check("older main is not offered", false, AutoUpdater.ShouldOffer("1.5.0", "1.5.1", "main", "main"));
            Check("newer beta is offered", true, AutoUpdater.ShouldOffer("1.6.0", "1.5.1", "beta", "main"));
            Check("outdated beta is not offered", false, AutoUpdater.ShouldOffer("1.5.0", "1.5.1", "beta", "main"));
            Check("leaving beta offers the older main", true, AutoUpdater.ShouldOffer("1.5.1", "1.6.0", "main", "beta"));
            Check("leaving beta with equal versions needs nothing", false, AutoUpdater.ShouldOffer("1.6.0", "1.6.0", "main", "beta"));

            string json = "{\"version\":\"1.6.0\",\"downloadUrl\":\"https://github.com/arkuzodev/arkuzo-wallpaper-app/archive/refs/heads/main.zip\"}";
            UpdateInfo beta = AutoUpdater.ParseVersionJson(json, "beta");
            Check("beta downloads the beta branch", "https://github.com/arkuzodev/arkuzo-wallpaper-app/archive/refs/heads/beta.zip", beta.DownloadUrl);
            Check("main keeps its own link", true, AutoUpdater.ParseVersionJson(json, "main").DownloadUrl.EndsWith("/main.zip"));

            Console.WriteLine(_failed == 0 ? "ALL PASSED" : _failed + " FAILED");
            return _failed;
        }
    }
}
