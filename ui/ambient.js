/* The window takes its colors from the wallpaper: the most colorful hue of the picture tints the greys and becomes the accent.
   Only hue and strength come from the picture. Lightness is fixed in style.css, so text stays readable with every picture. */
window.pictureTint = function (data) {
  'use strict';
  var bins = [], seen = 0, vivid = 0, weights = 0, i;
  for (i = 0; i < 24; i++) bins.push([0, 0, 0]);
  function linear(v) { v /= 255; return v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }
  for (i = 0; i < data.length; i += 4) {
    var r = linear(data[i]), g = linear(data[i + 1]), b = linear(data[i + 2]);
    var l = Math.cbrt(.4122 * r + .5363 * g + .0514 * b), m = Math.cbrt(.2119 * r + .6807 * g + .1074 * b), s = Math.cbrt(.0883 * r + .2817 * g + .63 * b);
    var L = .2105 * l + .7936 * m - .0041 * s, A = 1.978 * l - 2.4286 * m + .4506 * s, B = .0259 * l + .7828 * m - .8087 * s;
    var chroma = Math.hypot(A, B), weight = chroma * chroma * Math.min(1, L * 2);     // near black has no visible color
    var bin = bins[Math.floor((Math.atan2(B, A) / Math.PI + 1) * 12) % 24];
    bin[0] += weight; bin[1] += A * weight; bin[2] += B * weight;
    seen += chroma * Math.min(1, L * 2);
    vivid += chroma * weight;
    weights += weight;
  }
  function around(n) { return bins[n][0] + .6 * (bins[(n + 1) % 24][0] + bins[(n + 23) % 24][0]); }
  var best = 0;
  for (i = 1; i < 24; i++) if (around(i) > around(best)) best = i;
  // As strong as the colorful parts of the picture, unless hardly any of it has a color.
  var strength = seen / (data.length / 4) < .008 ? 0 : Math.min(1, vivid / weights / .13);
  return { hue: Math.round((Math.atan2(bins[best][2], bins[best][1]) * 180 / Math.PI + 360) % 360), strength: Math.round(strength * 100) / 100 };
};

window.createAmbient = function (root) {
  'use strict';
  var known = {}, wanted = '';

  function use(tint) {
    root.style.setProperty('--hue', tint.hue);
    root.style.setProperty('--tint', tint.strength);
  }

  return function (url) {
    if (url === wanted) return;
    wanted = url;
    if (!url) return use({ hue: 250, strength: 0 });
    if (known[url]) return use(known[url]);
    var img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = function () {
      var c = document.createElement('canvas'), at = c.getContext('2d', { willReadFrequently: true });
      c.width = 48; c.height = 27;
      at.drawImage(img, 0, 0, 48, 27);
      try { known[url] = window.pictureTint(at.getImageData(0, 0, 48, 27).data); } catch (e) { return img.onerror(); }
      if (url === wanted) use(known[url]);
    };
    img.onerror = function () { if (url === wanted) use({ hue: 250, strength: 0 }); };     // a picture that may not be read
    img.src = url + (url.indexOf('?') < 0 ? '?' : '&') + 'tint';     // not the cached answer to the plain <img>
  };
};
