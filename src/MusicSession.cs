using System;
using System.IO;
using System.Collections.Generic;
using System.Text;
using System.Web.Script.Serialization;
using System.Threading.Tasks;
using Windows.Media;
using Windows.Media.Control;
using Windows.Storage.Streams;

namespace Arkuzo
{
    internal sealed class MusicSession
    {
        private GlobalSystemMediaTransportControlsSessionManager manager;
        private GlobalSystemMediaTransportControlsSession current;
        private string coverKey, cover;
        private int coverVersion;
        public int KnownCover { get; set; }

        private static Task<T> Run<T>(Windows.Foundation.IAsyncOperation<T> operation)
        {
            var result = new TaskCompletionSource<T>();
            operation.Completed = (op, status) =>
            {
                try { result.SetResult(op.GetResults()); }
                catch (Exception ex) { result.TrySetException(ex); }
            };
            return result.Task;
        }

        private static readonly string Galaxy = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "Arkuzo-Galaxy", "web");
        private readonly JavaScriptSerializer json = new JavaScriptSerializer();
        private string lyricsPath;
        private DateTime lyricsTime;
        public string SongKey { get; private set; }

        // Galaxy's optional Spotify integration already handles authorization and device discovery.
        // Consume only its media record. No scripts or credentials are loaded by the WebView.
        private Dictionary<string, object> Spotify()
        {
            try
            {
                string file = Path.Combine(Galaxy, "live.js");
                if (DateTime.UtcNow - File.GetLastWriteTimeUtc(file) > TimeSpan.FromSeconds(45)) return null;
                string snapshot = File.ReadAllText(file);
                if (!snapshot.Contains("\"spotify\":")) return null;
                int start = snapshot.IndexOf('{');
                var state = json.Deserialize<Dictionary<string, object>>(snapshot.Substring(start, snapshot.LastIndexOf('}') - start + 1));
                var media = state["media"] as Dictionary<string, object>;
                if (media != null && media.ContainsKey("spotify")) return media;
            }
            catch (Exception) { } // Galaxy may be offline or writing its snapshot.
            return null;
        }

        public object ReadLyrics(bool force)
        {
            if (String.IsNullOrEmpty(SongKey)) return null;
            uint hash = 2166136261;
            foreach (byte value in Encoding.UTF8.GetBytes(SongKey)) hash = unchecked((hash ^ value) * 16777619);
            string file = Path.Combine(Galaxy, "live-lyrics", hash.ToString("x8") + ".json");
            try
            {
                var stamp = File.GetLastWriteTimeUtc(file);
                if (!force && lyricsPath == file && stamp == lyricsTime) return null;
                if (!File.Exists(file)) return null;
                var song = json.Deserialize<Dictionary<string,object>>(File.ReadAllText(file));
                if (Convert.ToString(song["key"]) != SongKey) return null;
                lyricsPath = file;
                lyricsTime = stamp;
                return song["lines"];
            }
            catch (Exception) { return null; }
        }

        public async Task<object> Read()
        {
            if (manager == null) manager = await Run(GlobalSystemMediaTransportControlsSessionManager.RequestAsync());
            var session = manager.GetCurrentSession();
            foreach (var candidate in manager.GetSessions())
                if (candidate.GetPlaybackInfo().PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing)
                {
                    if (session == null || session.GetPlaybackInfo().PlaybackStatus != GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing)
                        session = candidate;
                    break;
                }
            current = session;
            var galaxy = Spotify();
            SongKey = null;
            if (session == null)
            {
                if (galaxy == null || !((Dictionary<string,object>)galaxy["spotify"]).ContainsKey("elsewhere")) return null;
                SongKey = galaxy["artist"] + "|" + galaxy["title"];
                return galaxy;
            }
            var info = await Run(session.TryGetMediaPropertiesAsync());
            if (info == null || String.IsNullOrEmpty(info.Title)) return null;
            string app = session.SourceAppUserModelId;
            if (app.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)) app = Path.GetFileNameWithoutExtension(app);
            if (app.Contains("ZuneMusic")) app = "Media Player";
            foreach (string name in new [] { "Spotify", "Chrome", "Edge", "Firefox", "Comet", "VLC", "Discord", "Media Player" })
                if (app.IndexOf(name, StringComparison.OrdinalIgnoreCase) >= 0) app = name;
            string key = app + "|" + info.Artist + "|" + info.Title + "|" + info.AlbumTitle;
            if (key != coverKey)
            {
                cover = null;
                if (info.Thumbnail != null)
                {
                    try
                    {
                        using (var stream = await Run(info.Thumbnail.OpenReadAsync()))
                        using (var reader = new DataReader(stream.GetInputStreamAt(0)))
                        {
                            if (stream.Size > 0 && stream.Size < 1400000)
                            {
                                byte[] data = new byte[await Run(reader.LoadAsync((uint)stream.Size))];
                                reader.ReadBytes(data);
                                cover = "data:image/" + (data[0] == 137 ? "png" : "jpeg") + ";base64," + Convert.ToBase64String(data);
                            }
                        }
                    }
                    catch (Exception) { } // Artwork is optional.
                    coverKey = key;
                    coverVersion++;
                }
            }
            var p = session.GetPlaybackInfo();
            var c = p.Controls;
            var t = session.GetTimelineProperties();
            string status = p.PlaybackStatus.ToString().ToLowerInvariant();
            if (status != "playing" && status != "paused") return null;
            SongKey = info.Artist + "|" + info.Title;
            bool match = galaxy != null && Convert.ToString(galaxy["title"]) == info.Title && Convert.ToString(galaxy["artist"]) == info.Artist;
            string image = match ? Convert.ToString(galaxy["cover"]) : "";
            return new {
                app, title = info.Title, artist = info.Artist, album = match ? galaxy["album"] : info.AlbumTitle, status,
                cover = image.StartsWith("https://") ? image : (KnownCover == coverVersion ? null : cover),
                coverVersion = image.StartsWith("https://") || cover == null ? 0 : coverVersion,
                spotify = match ? galaxy["spotify"] : null,
                position = t.Position.TotalSeconds, duration = match ? galaxy["duration"] : (t.EndTime - t.StartTime).TotalSeconds,
                at = t.LastUpdatedTime.UtcDateTime.ToString("o"), rate = p.PlaybackRate ?? 1,
                canPrev = c.IsPreviousEnabled, canNext = c.IsNextEnabled, canToggle = c.IsPlayPauseToggleEnabled || (status == "playing" ? c.IsPauseEnabled : c.IsPlayEnabled),
                canSeek = c.IsPlaybackPositionEnabled, canShuffle = c.IsShuffleEnabled, canRepeat = c.IsRepeatEnabled,
                shuffle = p.IsShuffleActive, repeat = p.AutoRepeatMode.ToString().ToLowerInvariant()
            };
        }

        public async Task Command(string action, double seconds)
        {
            var s = current;
            if (s == null) return;
            var p = s.GetPlaybackInfo();
            switch (action)
            {
                case "toggle":
                    if (p.Controls.IsPlayPauseToggleEnabled) await Run(s.TryTogglePlayPauseAsync());
                    else if (p.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing) await Run(s.TryPauseAsync());
                    else await Run(s.TryPlayAsync());
                    break;
                case "prev": await Run(s.TrySkipPreviousAsync()); break;
                case "next": await Run(s.TrySkipNextAsync()); break;
                case "shuffle": await Run(s.TryChangeShuffleActiveAsync(p.IsShuffleActive != true)); break;
                case "repeat":
                    var mode = p.AutoRepeatMode;
                    await Run(s.TryChangeAutoRepeatModeAsync(mode == MediaPlaybackAutoRepeatMode.List ? MediaPlaybackAutoRepeatMode.Track :
                        mode == MediaPlaybackAutoRepeatMode.Track ? MediaPlaybackAutoRepeatMode.None : MediaPlaybackAutoRepeatMode.List));
                    break;
                case "seek":
                    if (seconds >= 0 && seconds <= s.GetTimelineProperties().EndTime.TotalSeconds + 1)
                        await Run(s.TryChangePlaybackPositionAsync(TimeSpan.FromSeconds(seconds).Ticks));
                    break;
            }
        }
    }
}
