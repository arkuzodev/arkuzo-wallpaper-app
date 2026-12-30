using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Net.Cache;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

namespace Arkuzo
{
    /// <summary>
    /// Fetches single files from the GitHub repository, so an update or a theme does not need the zip of a whole branch.
    /// Everything of one call comes from one commit and is checked against the hash git stores for it.
    /// </summary>
    internal static class RepoFiles
    {
        private const string Repo = AutoUpdater.RepoOwner + "/" + AutoUpdater.RepoName;

        // Fields rather than constants: the tests point them to a local server.
        internal static string GitHub = "https://github.com/" + Repo;
        internal static string Api = "https://api.github.com/repos/" + Repo;
        internal static string Raw = "https://raw.githubusercontent.com/" + Repo;

        private sealed class Blob
        {
            public string Path;
            public string Sha;
            public long Size;
        }

        /// <summary>The newest commit of a branch, or null. Does not count towards GitHub's hourly API limit.</summary>
        internal static string ReadHead(string branch)
        {
            try
            {
                string refs = GetText(GitHub + ".git/info/refs?service=git-upload-pack");
                Match m = Regex.Match(refs, "([0-9a-f]{40}) refs/heads/" + Regex.Escape(branch) + "\n");
                return m.Success ? m.Groups[1].Value : null;
            }
            catch (WebException)
            {
                return null;
            }
        }

        /// <summary>
        /// Downloads the wanted files of a branch into stageDir, leaving out those that currentDir (may be null) already has.
        /// Returns the paths of all wanted files. Throws when GitHub's file list is not available or a file does not match it.
        /// </summary>
        internal static List<string> FetchChanged(string branch, Predicate<string> wanted, string currentDir, string stageDir, Action<int, string> onProgress, Action<long, long> onBytes = null)
        {
            string commit = ReadHead(branch);
            if (commit == null) throw new WebException("GitHub could not be reached.");

            List<string> paths = new List<string>();
            List<Blob> changed = new List<Blob>();
            long total = 0;
            foreach (Blob blob in ReadTree(commit))
            {
                if (!wanted(blob.Path)) continue;
                paths.Add(blob.Path);
                if (currentDir != null && IsSame(SafeJoin(currentDir, blob.Path), blob)) continue;
                changed.Add(blob);
                total += blob.Size;
            }

            long done = 0;
            for (int i = 0; i < changed.Count; i++)
            {
                if (onProgress != null)
                {
                    onProgress(total > 0 ? (int)(done * 100 / total) : 0,
                        string.Format("file {0} of {1}, {2:0.0} MB in total", i + 1, changed.Count, total / 1048576.0));
                }
                string file = SafeJoin(stageDir, changed[i].Path);
                Directory.CreateDirectory(Path.GetDirectoryName(file));
                string[] parts = changed[i].Path.Split('/');
                for (int p = 0; p < parts.Length; p++) parts[p] = Uri.EscapeDataString(parts[p]);
                string url = Raw + "/" + commit + "/" + string.Join("/", parts);
                long before = done;
                Action<long> onRead = onBytes == null ? (Action<long>)null : delegate(long read) { onBytes(before + read, total); };
                try
                {
                    DownloadBlob(url, file, changed[i], onRead);
                }
                catch (Exception)
                {
                    DownloadBlob(url, file, changed[i], onRead);    // one hiccup should not cost the whole zip
                }
                done += changed[i].Size;
            }
            return paths;
        }

        /// <summary>Unpacks the wanted files of a branch archive or a release zip and returns their paths.</summary>
        internal static List<string> Extract(string zipPath, Predicate<string> wanted, string stageDir)
        {
            List<string> paths = new List<string>();
            using (ZipArchive archive = Open(zipPath))
            {
                string top = TopFolder(archive);
                foreach (ZipArchiveEntry entry in archive.Entries)
                {
                    if (string.IsNullOrEmpty(entry.Name)) continue;
                    string path = entry.FullName.Replace('\\', '/').Substring(top.Length);
                    if (!wanted(path)) continue;

                    string file = SafeJoin(stageDir, path);
                    Directory.CreateDirectory(Path.GetDirectoryName(file));
                    entry.ExtractToFile(file, true);
                    if (new FileInfo(file).Length != entry.Length) throw new InvalidDataException("The download is damaged: " + path);
                    paths.Add(path);
                }
            }
            return paths;
        }

        /// <summary>The path below root. Throws when a name from a zip or a file list would lead out of it.</summary>
        internal static string SafeJoin(string root, string relative)
        {
            string full = Path.GetFullPath(Path.Combine(root, relative.Replace('/', '\\')));
            if (!full.StartsWith(Path.GetFullPath(root).TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase))
            {
                throw new InvalidDataException("The download contains a forbidden path: " + relative);
            }
            return full;
        }

        /// <summary>The hash git gives a file: SHA-1 over "blob", its length and its bytes.</summary>
        internal static string BlobSha(string file)
        {
            using (SHA1CryptoServiceProvider sha = new SHA1CryptoServiceProvider())
            using (FileStream input = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
            {
                byte[] buffer = Encoding.ASCII.GetBytes("blob " + input.Length + "\0");
                sha.TransformBlock(buffer, 0, buffer.Length, null, 0);
                buffer = new byte[65536];
                int read;
                while ((read = input.Read(buffer, 0, buffer.Length)) > 0) sha.TransformBlock(buffer, 0, read, null, 0);
                sha.TransformFinalBlock(buffer, 0, 0);
                return BitConverter.ToString(sha.Hash).Replace("-", "").ToLowerInvariant();
            }
        }

        private static ZipArchive Open(string zipPath)
        {
            try { return ZipFile.OpenRead(zipPath); }
            catch (InvalidDataException) { throw new InvalidDataException("The download is damaged or incomplete."); }
        }

        // GitHub puts everything into one folder, a release zip does not.
        private static string TopFolder(ZipArchive archive)
        {
            string top = null;
            foreach (ZipArchiveEntry entry in archive.Entries)
            {
                string path = entry.FullName.Replace('\\', '/');
                string first = path.Substring(0, path.IndexOf('/') + 1);
                if (first.Length == 0 || (top != null && top != first)) return "";
                top = first;
            }
            return top ?? "";
        }

        private static List<Blob> ReadTree(string commit)
        {
            string raw = GetText(Api + "/git/trees/" + commit + "?recursive=1");
            JavaScriptSerializer json = new JavaScriptSerializer();
            json.MaxJsonLength = int.MaxValue;
            Dictionary<string, object> root = json.Deserialize<Dictionary<string, object>>(raw);
            if (Convert.ToBoolean(root["truncated"])) throw new InvalidDataException("GitHub's file list is incomplete.");

            List<Blob> list = new List<Blob>();
            foreach (Dictionary<string, object> entry in (ArrayList)root["tree"])
            {
                if (!Convert.ToString(entry["mode"]).StartsWith("100")) continue; // folders, links and submodules
                Blob blob = new Blob();
                blob.Path = Convert.ToString(entry["path"]);
                blob.Sha = Convert.ToString(entry["sha"]);
                blob.Size = Convert.ToInt64(entry["size"]);
                list.Add(blob);
            }
            return list;
        }

        private static bool IsSame(string file, Blob blob)
        {
            return File.Exists(file) && new FileInfo(file).Length == blob.Size && BlobSha(file) == blob.Sha;
        }

        private static void DownloadBlob(string url, string file, Blob blob, Action<long> onRead)
        {
            using (WebResponse resp = Request(url).GetResponse())
            using (Stream input = resp.GetResponseStream())
            using (FileStream output = File.Create(file))
            {
                byte[] buffer = new byte[81920];
                int read;
                while ((read = input.Read(buffer, 0, buffer.Length)) > 0)
                {
                    output.Write(buffer, 0, read);
                    if (onRead != null) onRead(output.Length);
                }
            }
            if (!IsSame(file, blob)) throw new InvalidDataException("The download is damaged: " + blob.Path);
        }

        private static string GetText(string url)
        {
            using (WebResponse resp = Request(url).GetResponse())
            using (StreamReader reader = new StreamReader(resp.GetResponseStream(), Encoding.UTF8))
            {
                return reader.ReadToEnd();
            }
        }

        private static HttpWebRequest Request(string url)
        {
            HttpWebRequest req = (HttpWebRequest)WebRequest.Create(url);
            req.UserAgent = "Arkuzo-Updater/" + AutoUpdater.CurrentVersion;
            req.Timeout = 15000;
            req.ReadWriteTimeout = 30000;
            req.CachePolicy = new RequestCachePolicy(RequestCacheLevel.NoCacheNoStore);
            return req;
        }
    }
}
