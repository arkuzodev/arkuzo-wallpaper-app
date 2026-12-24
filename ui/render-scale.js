// Quality presets: themes that size their canvas by devicePixelRatio draw fewer pixels.
// The page layout and the widgets keep the real ratio (arkuzo.pixelRatio()).
(function () {
  'use strict';
  var native = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
  if (!window.arkuzo || !native || !native.get) return;
  var real = native.get.bind(window);
  var scale = valid(new URLSearchParams(location.search).get('arkuzoScale'));
  var wanted = scale, used = false, paused = false, refused = false;

  function valid(v) { v = Number(v); return v > 0 && v < 1 ? v : 1; }

  window.arkuzo.pixelRatio = real;
  Object.defineProperty(window, 'devicePixelRatio', {
    configurable: true, enumerable: true, set: native.set,
    get: function () { used = true; return real() * scale; }
  });

  function apply(next) {
    if (scale === next) return;
    scale = next;
    if (used) window.dispatchEvent(new Event('resize'));
  }

  // A canvas without a CSS size is as large as its pixels, so a lower ratio would shrink the picture.
  function shrinks() {
    var ratio = real() * scale;
    return scale !== 1 && ratio !== 1 && [].some.call(document.querySelectorAll('canvas'), function (c) {
      return c.clientWidth === c.width && Math.abs(c.width - innerWidth * ratio) < 2;
    });
  }

  function update() {
    if (paused) return;         // resizing clears the still picture, so this waits until the theme runs again
    apply(refused ? 1 : wanted);
    if (shrinks()) { refused = true; apply(1); }
  }

  if (window.chrome && window.chrome.webview) {
    window.chrome.webview.addEventListener('message', function (ev) {
      var m = ev.data;
      if (!m) return;
      if (m.type === 'quality') { wanted = valid(m.scale); update(); }
      if (m.type === 'pause') { paused = !!m.paused; update(); }
    });
  }
})();
