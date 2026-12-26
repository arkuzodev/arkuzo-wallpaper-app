using System;
using System.IO;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;

namespace Arkuzo
{
    // A theme whose files were replaced must run its new script, not the one the browser remembers.
    internal static class ThemeCacheTest
    {
        private static int _failed;
        private static string _root;

        private static void Check(string name, bool ok) { Console.WriteLine((ok ? "ok   " : "FAIL ") + name); if (!ok) _failed++; }

        private static async Task<string> Show(CoreWebView2 web, int visit)
        {
            TaskCompletionSource<bool> done = new TaskCompletionSource<bool>();
            EventHandler<CoreWebView2NavigationCompletedEventArgs> on = (s, e) => done.TrySetResult(e.IsSuccess);
            web.NavigationCompleted += on;
            web.Navigate("https://theme.arkuzo.example/index.html?v=" + visit);
            await done.Task;
            web.NavigationCompleted -= on;
            return await web.ExecuteScriptAsync("window.script");
        }

        private static void Write(int version)
        {
            string file = Path.Combine(_root, "theme", "scene.js");
            File.WriteAllText(file, "window.script = " + version + ";");
            File.SetLastWriteTimeUtc(file, DateTime.UtcNow.AddDays(version - 10));      // like a copied theme: older than today
        }

        private static async Task Run()
        {
            Directory.CreateDirectory(Path.Combine(_root, "theme"));
            File.WriteAllText(Path.Combine(_root, "theme", "index.html"), "<!doctype html><script src=\"scene.js\"></script>");
            CoreWebView2Environment env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(_root, "webview"));
            CoreWebView2Controller controller = await env.CreateCoreWebView2ControllerAsync(new IntPtr(-3));
            CoreWebView2 web = controller.CoreWebView2;
            web.Settings.AreDevToolsEnabled = false;                                    // as in the app
            web.SetVirtualHostNameToFolderMapping("theme.arkuzo.example", Path.Combine(_root, "theme"), CoreWebView2HostResourceAccessKind.Allow);
            Write(1);
            Check("the theme runs", await Show(web, 1) == "1");
            Write(2);
            Console.WriteLine("     without emptying the cache the script is number " + await Show(web, 2));
            await WallpaperHost.ForgetFiles(web);
            Check("a replaced theme runs its new script", await Show(web, 3) == "2");
            Write(3);
            await WallpaperHost.ForgetFiles(web);
            Check("  every time", await Show(web, 4) == "3");
            controller.Close();
        }

        [STAThread]
        private static int Main()
        {
            _root = Path.Combine(Path.GetTempPath(), "atc-" + Guid.NewGuid().ToString("N").Substring(0, 6));
            Form form = new Form { ShowInTaskbar = false, Opacity = 0 };
            form.Load += async delegate
            {
                try { await Run(); } catch (Exception ex) { Console.WriteLine("FAIL " + ex); _failed++; }
                form.Close();
            };
            Application.Run(form);
            for (int i = 0; i < 20; i++) { try { Directory.Delete(_root, true); break; } catch { System.Threading.Thread.Sleep(200); } }
            Console.WriteLine(_failed == 0 ? "ALL PASSED" : _failed + " FAILED");
            return _failed == 0 ? 0 : 1;
        }
    }
}
