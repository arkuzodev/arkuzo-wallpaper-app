// Shows an imported video, picture or animated picture. MediaImport.cs writes the small page that loads this.
(function () {
  'use strict';
  var FIT = { Fill: 'cover', Fit: 'contain', Stretch: 'fill' };
  var file = document.currentScript.dataset.file, kind = document.currentScript.dataset.kind;
  var still = document.getElementById('still');   // the preview: visible until the first frame, and when the file fails
  var opts = { fit: 'Fill', background: 'Blurred', color: '#000000', volume: 0, speed: 1, zoom: false };
  var view = document.createElement(kind === 'video' ? 'video' : kind === 'animation' ? 'canvas' : 'img');
  var paused = true;

  view.className = 'media';
  view.hidden = true;
  still.after(view);

  function shown() {
    if (!view.hidden) return;
    view.hidden = false;
    still.hidden = true;
    requestAnimationFrame(function () {});        // the host repaints the desktop after the page's first frames
  }
  function failed() {
    view.hidden = true;
    still.hidden = false;
  }

  // ---------- Video ----------
  var hasSound = false, giveUpSound = null;

  // Several monitors may show the same video. Only one page at a time holds the lock and is heard.
  function claimSound() {
    if (giveUpSound) return;
    var waiting = new AbortController(), letGo = null;
    giveUpSound = function () {
      giveUpSound = null;
      hasSound = false;
      waiting.abort();
      if (letGo) letGo();
    };
    navigator.locks.request('sound', { signal: waiting.signal }, function () {
      if (waiting.signal.aborted) return;
      hasSound = true;
      applySound();
      return new Promise(function (resolve) { letGo = resolve; });
    }).catch(function () {});
  }
  function applySound() {
    var volume = Math.min(100, Math.max(0, Number(opts.volume) || 0)) / 100;
    view.volume = volume;
    view.muted = !hasSound || !volume;
  }

  function runVideo() {
    if (paused) {
      view.pause();
      if (giveUpSound) giveUpSound();
      applySound();
      return;
    }
    if (!view.getAttribute('src')) {
      view.src = file;
      view.requestVideoFrameCallback(shown);
    }
    claimSound();
    applySound();
    view.play().catch(function () {});            // a pause or the error event below follows
  }
  if (kind === 'video') {
    view.loop = view.muted = view.playsInline = view.disablePictureInPicture = true;
    view.preload = 'auto';
    // Lets go of the broken stream. The next resume tries again.
    view.addEventListener('error', function () {
      if (!view.getAttribute('src')) return;
      failed();
      view.removeAttribute('src');
      view.load();
    });
  }

  // ---------- Animated picture ----------
  // Browsers cannot pause an animated <img>, so the frames are drawn here one by one.
  var decoder = null, frames = 0, index = 0, due = 0, frameTimer = 0, decoding = false;

  function runAnimation() {
    clearTimeout(frameTimer);
    if (paused) return;
    if (frames) return nextFrame();
    if (decoder) return;
    fetch(file).then(function (r) { return r.arrayBuffer(); }).then(function (data) {
      decoder = new ImageDecoder({ data: data, type: 'image/' + file.split('.').pop() });
      return Promise.all([decoder.tracks.ready, decoder.completed]);
    }).then(function () {
      frames = decoder.tracks.selectedTrack.frameCount;
      nextFrame();
    }).catch(failed);
  }
  function nextFrame() {
    if (paused || decoding) return;
    decoding = true;
    decoder.decode({ frameIndex: index }).then(function (result) {
      var frame = result.image, ms = (frame.duration || 0) / 1000;
      if (view.width !== frame.displayWidth || view.height !== frame.displayHeight) {
        view.width = frame.displayWidth;
        view.height = frame.displayHeight;
      }
      var g = view.getContext('2d');
      g.clearRect(0, 0, view.width, view.height);
      g.drawImage(frame, 0, 0);
      frame.close();
      shown();
      index = (index + 1) % frames;
      decoding = false;
      var now = performance.now();
      due = Math.max(now, due + (ms < 20 ? 100 : ms));   // like browsers, which slow down frames without a usable time
      if (!paused) frameTimer = setTimeout(nextFrame, due - now);
    }).catch(failed);
  }

  // ---------- Picture ----------
  var zoomTimer = 0, zoomFrame = 0, zoomed = 0, last = 0;

  function runPicture() {
    clearTimeout(zoomTimer);
    cancelAnimationFrame(zoomFrame);
    last = 0;
    if (!view.getAttribute('src')) {
      view.addEventListener('load', shown, { once: true });
      view.src = file;
    }
    // Drawn 8 % larger and scaled down from there, so it stays sharp at every step.
    view.classList.toggle('zoom', !!opts.zoom);
    if (!opts.zoom) view.style.transform = '';
    else if (paused) zoomTo();
    else zoomStep(0);
  }
  function zoomTo() {
    view.style.transform = 'scale(' + (1 - 0.037 * (1 + Math.cos(zoomed * Math.PI / 30))).toFixed(5) + ')';
  }
  function zoomStep(now) {
    if (last) zoomed = (zoomed + Math.min(0.2, (now - last) / 1000)) % 60;
    last = now;
    zoomTo();
    // 24 steps a second are plenty for a movement this slow.
    zoomTimer = setTimeout(function () { zoomFrame = requestAnimationFrame(zoomStep); }, 34);
  }

  // ---------- Options ----------
  var back = null, backSize = '';

  function canvas(w, h) {
    var c = document.createElement('canvas');
    c.width = w;
    c.height = Math.max(1, Math.round(h));
    return c;
  }
  // Too faint to see, but without it the soft gradients show steps.
  function grain() {
    var c = canvas(128, 128), g = c.getContext('2d'), data = g.createImageData(128, 128);
    for (var i = 0; i < data.data.length; i += 4) {
      data.data[i] = data.data[i + 1] = data.data[i + 2] = Math.random() < 0.5 ? 0 : 255;
      data.data[i + 3] = Math.random() * 5;
    }
    g.putImageData(data, 0, 0);
    return c;
  }
  // Blurred once into a small picture that the screen stretches. Nothing is left to compute afterwards.
  function drawBack() {
    var size = innerWidth + 'x' + innerHeight;
    if (back && backSize === size || !still.naturalWidth) return;
    if (!back) {
      back = document.createElement('div');
      back.className = 'media back';
      still.before(back);
    }
    backSize = size;
    var c = canvas(320, 320 * innerHeight / innerWidth), g = c.getContext('2d');
    var k = 1.2 * Math.max(c.width / still.naturalWidth, c.height / still.naturalHeight);
    var w = still.naturalWidth * k, h = still.naturalHeight * k;
    g.filter = 'blur(12px) brightness(0.7)';
    g.drawImage(still, (c.width - w) / 2, (c.height - h) / 2, w, h);
    back.style.background = 'url(' + grain().toDataURL() + '), url(' + c.toDataURL() + ') 0 0 / 100% 100%';
  }

  function layout() {
    still.style.objectFit = view.style.objectFit = FIT[opts.fit] || 'cover';
    document.body.style.backgroundColor = opts.background === 'Color' ? String(opts.color) : '';
    if (opts.fit === 'Fit' && opts.background === 'Blurred') drawBack();
    else if (back) {
      back.remove();
      back = null;
    }
    if (kind === 'video') {
      view.playbackRate = view.defaultPlaybackRate = Math.min(4, Math.max(0.25, Number(opts.speed) || 1));
      applySound();
    }
  }

  function run() {
    if (kind === 'video') runVideo();
    else if (kind === 'animation') runAnimation();
    else runPicture();
  }

  var waiting = false;
  function changed(option) {
    var zoomBefore = opts.zoom;
    opts[option.id] = option.value;
    if (zoomBefore !== opts.zoom && kind === 'picture') run();
    if (waiting) return;
    waiting = true;                               // all options arrive in one go
    Promise.resolve().then(function () { waiting = false; layout(); });
  }

  still.addEventListener('load', layout);
  window.addEventListener('resize', layout);
  if (window.arkuzo && window.octos) {
    var options = new window.octos.UserOptions(), told = false;
    options.on('load', changed);
    options.on('change', changed);
    // The first call only repeats a default. The host says after loading whether to play.
    window.arkuzo.onPause(function (p) {
      if (told) {
        paused = p;
        run();
      }
      told = true;
    });
    if (kind === 'picture') run();                // drawing it once costs nothing later, so do not wait
  } else {
    paused = false;
    run();
  }
  layout();
})();
