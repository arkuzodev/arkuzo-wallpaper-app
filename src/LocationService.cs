using System;
using System.Collections;
using System.Collections.Generic;
using System.Device.Location;
using System.Globalization;
using System.IO;
using System.Net;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

namespace Arkuzo
{
    internal sealed class LocationResult
    {
        public bool Ok;
        public string Name;
        public double Lat;
        public double Lon;
        public string Source;
        public string Error;
    }

    internal static class LocationService
    {
        private static readonly JavaScriptSerializer Json = new JavaScriptSerializer();

        public static Task<LocationResult> DetectDeviceLocationAsync()
        {
            return Task.Run(delegate
            {
                try
                {
                    ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072; // TLS 1.2
                }
                catch { }

                LocationResult deviceRes = TryWindowsLocation();
                if (deviceRes != null && deviceRes.Ok)
                {
                    return deviceRes;
                }

                LocationResult ipRes = TryIpGeolocation();
                if (ipRes != null && ipRes.Ok)
                {
                    return ipRes;
                }

                LocationResult fail = new LocationResult();
                fail.Ok = false;
                fail.Error = "Could not detect device or IP location.";
                return fail;
            });
        }

        private static LocationResult TryWindowsLocation()
        {
            GeoCoordinateWatcher watcher = null;
            try
            {
                watcher = new GeoCoordinateWatcher(GeoPositionAccuracy.Default);
                ManualResetEventSlim readyEvent = new ManualResetEventSlim(false);
                bool denied = false;

                watcher.StatusChanged += delegate(object s, GeoPositionStatusChangedEventArgs e)
                {
                    if (e.Status == GeoPositionStatus.Ready || e.Status == GeoPositionStatus.Disabled)
                    {
                        readyEvent.Set();
                    }
                };
                watcher.PositionChanged += delegate(object s, GeoPositionChangedEventArgs<GeoCoordinate> e)
                {
                    if (e.Position != null && e.Position.Location != null && !e.Position.Location.IsUnknown)
                    {
                        readyEvent.Set();
                    }
                };

                watcher.Start(false);
                if (watcher.Permission == GeoPositionPermission.Denied)
                {
                    denied = true;
                }

                if (!denied)
                {
                    readyEvent.Wait(3500);
                }

                GeoPosition<GeoCoordinate> pos = watcher.Position;
                if (!denied && pos != null && pos.Location != null && !pos.Location.IsUnknown)
                {
                    double lat = pos.Location.Latitude;
                    double lon = pos.Location.Longitude;
                    LocationResult res = new LocationResult();
                    res.Ok = true;
                    res.Lat = lat;
                    res.Lon = lon;
                    res.Source = "device";
                    res.Name = ReverseGeocodeName(lat, lon);
                    return res;
                }
            }
            catch { }
            finally
            {
                if (watcher != null)
                {
                    try { watcher.Stop(); } catch { }
                    try { watcher.Dispose(); } catch { }
                }
            }
            return null;
        }

        private static string ReverseGeocodeName(double lat, double lon)
        {
            CultureInfo inv = CultureInfo.InvariantCulture;
            try
            {
                string url = string.Format(
                    inv,
                    "https://api.bigdatacloud.net/data/reverse-geocode-client?latitude={0:0.####}&longitude={1:0.####}&localityLanguage=en",
                    lat,
                    lon
                );
                string raw = HttpGet(url);
                if (!string.IsNullOrEmpty(raw))
                {
                    Dictionary<string, object> root = Json.Deserialize<Dictionary<string, object>>(raw);
                    if (root != null)
                    {
                        string city = root.ContainsKey("city") ? Convert.ToString(root["city"] ?? "").Trim() : "";
                        if (string.IsNullOrEmpty(city) && root.ContainsKey("locality"))
                        {
                            city = Convert.ToString(root["locality"] ?? "").Trim();
                        }
                        string country = root.ContainsKey("countryName") ? Convert.ToString(root["countryName"] ?? "").Trim() : "";
                        if (!string.IsNullOrEmpty(city) && !string.IsNullOrEmpty(country))
                        {
                            return city + ", " + country;
                        }
                        if (!string.IsNullOrEmpty(city))
                        {
                            return city;
                        }
                    }
                }
            }
            catch { }
            return string.Format(inv, "{0:0.##}, {1:0.##}", lat, lon);
        }

        private static LocationResult TryIpGeolocation()
        {
            try
            {
                string raw = HttpGet("https://ipwho.is/");
                if (!string.IsNullOrEmpty(raw))
                {
                    Dictionary<string, object> root = Json.Deserialize<Dictionary<string, object>>(raw);
                    if (root != null && root.ContainsKey("latitude") && root.ContainsKey("longitude"))
                    {
                        bool success = !root.ContainsKey("success") || Convert.ToBoolean(root["success"]);
                        if (success)
                        {
                            LocationResult res = new LocationResult();
                            res.Ok = true;
                            res.Lat = Convert.ToDouble(root["latitude"], CultureInfo.InvariantCulture);
                            res.Lon = Convert.ToDouble(root["longitude"], CultureInfo.InvariantCulture);
                            string city = root.ContainsKey("city") ? Convert.ToString(root["city"] ?? "").Trim() : "";
                            string country = root.ContainsKey("country") ? Convert.ToString(root["country"] ?? "").Trim() : "";
                            res.Name = (!string.IsNullOrEmpty(city) && !string.IsNullOrEmpty(country)) ? (city + ", " + country) : (!string.IsNullOrEmpty(city) ? city : "Local IP");
                            res.Source = "ip";
                            return res;
                        }
                    }
                }
            }
            catch { }

            try
            {
                string raw2 = HttpGet("https://get.geojs.io/v1/ip/geo.json");
                if (!string.IsNullOrEmpty(raw2))
                {
                    Dictionary<string, object> root = Json.Deserialize<Dictionary<string, object>>(raw2);
                    if (root != null && root.ContainsKey("latitude") && root.ContainsKey("longitude"))
                    {
                        LocationResult res = new LocationResult();
                        res.Ok = true;
                        res.Lat = Convert.ToDouble(root["latitude"], CultureInfo.InvariantCulture);
                        res.Lon = Convert.ToDouble(root["longitude"], CultureInfo.InvariantCulture);
                        string city = root.ContainsKey("city") ? Convert.ToString(root["city"] ?? "").Trim() : "";
                        string country = root.ContainsKey("country") ? Convert.ToString(root["country"] ?? "").Trim() : "";
                        res.Name = (!string.IsNullOrEmpty(city) && !string.IsNullOrEmpty(country)) ? (city + ", " + country) : (!string.IsNullOrEmpty(city) ? city : "Local IP");
                        res.Source = "ip";
                        return res;
                    }
                }
            }
            catch { }

            return null;
        }

        public static Task<List<Dictionary<string, object>>> SearchCitiesAsync(string query)
        {
            return Task.Run(delegate
            {
                List<Dictionary<string, object>> results = new List<Dictionary<string, object>>();
                if (string.IsNullOrEmpty(query) || query.Trim().Length < 2)
                {
                    return results;
                }

                try
                {
                    ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072;
                    string url = "https://geocoding-api.open-meteo.com/v1/search?name=" + Uri.EscapeDataString(query.Trim()) + "&count=5&language=en&format=json";
                    string raw = HttpGet(url);
                    if (string.IsNullOrEmpty(raw)) return results;

                    Dictionary<string, object> root = Json.Deserialize<Dictionary<string, object>>(raw);
                    if (root == null || !root.ContainsKey("results")) return results;

                    ArrayList arr = root["results"] as ArrayList;
                    if (arr == null) return results;

                    foreach (object itemObj in arr)
                    {
                        Dictionary<string, object> item = itemObj as Dictionary<string, object>;
                        if (item == null || !item.ContainsKey("latitude") || !item.ContainsKey("longitude")) continue;

                        string name = item.ContainsKey("name") ? Convert.ToString(item["name"] ?? "") : "";
                        string admin1 = item.ContainsKey("admin1") ? Convert.ToString(item["admin1"] ?? "") : "";
                        string country = item.ContainsKey("country") ? Convert.ToString(item["country"] ?? "") : "";

                        Dictionary<string, object> entry = new Dictionary<string, object>();
                        entry["name"] = name;
                        entry["admin1"] = admin1;
                        entry["country"] = country;
                        entry["lat"] = Convert.ToDouble(item["latitude"], CultureInfo.InvariantCulture);
                        entry["lon"] = Convert.ToDouble(item["longitude"], CultureInfo.InvariantCulture);
                        results.Add(entry);
                    }
                }
                catch { }

                return results;
            });
        }

        private static string HttpGet(string url)
        {
            HttpWebRequest req = (HttpWebRequest)WebRequest.Create(url);
            req.UserAgent = "Arkuzo/" + AutoUpdater.CurrentVersion;
            req.Timeout = 5000;
            req.ReadWriteTimeout = 5000;
            using (HttpWebResponse resp = (HttpWebResponse)req.GetResponse())
            using (Stream st = resp.GetResponseStream())
            using (StreamReader sr = new StreamReader(st, Encoding.UTF8))
            {
                return sr.ReadToEnd();
            }
        }
    }
}
