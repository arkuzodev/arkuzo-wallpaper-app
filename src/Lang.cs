using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

namespace Arkuzo
{
    // Texts are written in English. German comes from ui/lang/de.js, the same list the window uses.
    internal static class Lang
    {
        private static Dictionary<string, object> _text;
        private static readonly List<KeyValuePair<Regex, string>> Patterns = new List<KeyValuePair<Regex, string>>();

        public static string Current { get; private set; }

        static Lang() { Current = "en"; }

        public static string Normalize(string setting)
        {
            return setting == "de" || setting == "en" ? setting : "auto";
        }

        public static void Use(string setting, string appDir)
        {
            string wanted = Normalize(setting);
            if (wanted == "auto") wanted = CultureInfo.CurrentUICulture.TwoLetterISOLanguageName == "de" ? "de" : "en";
            Current = wanted;
            if (wanted != "de" || _text != null) return;
            try
            {
                string js = File.ReadAllText(Path.Combine(appDir, "ui", "lang", "de.js"), Encoding.UTF8);
                int start = js.IndexOf('{');
                Dictionary<string, object> all = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(js.Substring(start, js.LastIndexOf('}') - start + 1));
                foreach (ArrayList p in (ArrayList)all["patterns"])
                    Patterns.Add(new KeyValuePair<Regex, string>(new Regex((string)p[0], RegexOptions.CultureInvariant), (string)p[1]));
                _text = (Dictionary<string, object>)all["text"];
            }
            catch (Exception ex) { Log.Write("German texts", ex); }
        }

        public static string T(string text)
        {
            if (Current != "de" || _text == null || string.IsNullOrEmpty(text)) return text;
            if (text.Contains("\n\n")) return string.Join("\n\n", Array.ConvertAll(text.Split(new string[] { "\n\n" }, StringSplitOptions.None), T));
            object found;
            if (_text.TryGetValue(text, out found)) return (string)found;
            foreach (KeyValuePair<Regex, string> p in Patterns)
            {
                Match m = p.Key.Match(text);
                if (m.Success) return Regex.Replace(p.Value, @"\$(\d)", delegate(Match n) { return T(m.Groups[int.Parse(n.Groups[1].Value)].Value); });
            }
            return text;
        }
    }
}
