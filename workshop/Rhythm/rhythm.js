/* Rhythm: Audio-Reactive Center Heartbeat Wave on Pure Obsidian Black */
(function () {
  'use strict';

  var canvas = document.getElementById('rhythm-canvas');
  if (!canvas) return;
  var ctx = canvas.getContext('2d', { alpha: false });

  var clockEl = document.getElementById('rhythm-clock');
  var clockTimeEl = document.getElementById('clock-time');
  var clockDateEl = document.getElementById('clock-date');

  var PALETTES = {
    'Pulse White': {
      core: '255, 255, 255',
      mid: '186, 226, 255',
      glow: '125, 211, 252',
      aura: '88, 166, 255'
    },
    'Crimson Heartbeat': {
      core: '255, 232, 236',
      mid: '255, 82, 110',
      glow: '239, 35, 78',
      aura: '190, 18, 60'
    },
    'Cyber Cyan': {
      core: '235, 253, 255',
      mid: '56, 189, 248',
      glow: '14, 165, 233',
      aura: '6, 182, 212'
    },
    'Ultraviolet': {
      core: '248, 240, 255',
      mid: '192, 132, 252',
      glow: '147, 51, 234',
      aura: '126, 34, 206'
    },
    'Emerald Vital': {
      core: '236, 255, 246',
      mid: '52, 211, 153',
      glow: '16, 185, 129',
      aura: '5, 150, 105'
    }
  };

  var cfg = {
    theme: 'Pulse White',
    waveStyle: 'Heartbeat Silk',
    sensitivity: 115,
    glow: 75,
    echoLayers: 4,
    idlePulse: true,
    showMirrorBars: false,
    showClock: false
  };

  var isPaused = false;
  var isIdleHost = false;
  var isPreview = window.location.search.indexOf('preview=1') !== -1;

  var width = 1920;
  var height = 1080;

  function resize() {
    width = window.innerWidth || 1920;
    height = window.innerHeight || 1080;
    canvas.width = width;
    canvas.height = height;
  }
  resize();
  window.addEventListener('resize', resize);

  // ---------- Clock ----------
  var lastTimeStr = '';
  var lastDateStr = '';
  function updateClock() {
    if (!cfg.showClock || !clockEl) return;
    var d = new Date();
    var t = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    if (t !== lastTimeStr) {
      lastTimeStr = t;
      clockTimeEl.textContent = t;
    }
    var ds = d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
    if (ds !== lastDateStr) {
      lastDateStr = ds;
      clockDateEl.textContent = ds;
    }
  }
  setInterval(updateClock, 1000);

  // ---------- Audio State ----------
  var WAVE_LEN = 48;
  var BAND_LEN = 16;
  var audioActive = isPreview;
  var levelSmooth = isPreview ? 0.55 : 0;
  var bassSmooth = isPreview ? 0.72 : 0;
  var midSmooth = isPreview ? 0.44 : 0;
  var trebleSmooth = isPreview ? 0.38 : 0;
  var beatPulse = isPreview ? 0.75 : 0;

  var rawWave = new Float32Array(WAVE_LEN);
  var smoothWave = new Float32Array(WAVE_LEN);
  var smoothBands = new Float32Array(BAND_LEN);
  var historyWaves = [];
  var ripples = [];

  var targetLevel = 0;
  var targetBass = 0;
  var targetMid = 0;
  var targetTreble = 0;
  var lastAudioAt = 0;

  if (window.arkuzo && window.arkuzo.onAudio) {
    window.arkuzo.onAudio(function (a) {
      if (!a) return;
      lastAudioAt = performance.now();
      audioActive = !!a.active;
      targetLevel = a.level || 0;
      targetBass = a.bass || 0;
      targetMid = a.mid || 0;
      targetTreble = a.treble || 0;

      if (a.beat && a.beat > beatPulse) {
        beatPulse = Math.min(1.25, a.beat);
        if (a.beat > 0.35) {
          ripples.push({ r: 0, alpha: Math.min(0.65, a.beat * 0.65), speed: 420 + a.beat * 340 });
          if (ripples.length > 6) ripples.shift();
        }
      }

      if (a.wave && a.wave.length) {
        var n = Math.min(WAVE_LEN, a.wave.length);
        for (var i = 0; i < n; i++) rawWave[i] = a.wave[i];
      }
      if (a.bands && a.bands.length) {
        var bCount = Math.min(BAND_LEN, a.bands.length);
        for (var b = 0; b < bCount; b++) {
          smoothBands[b] += (a.bands[b] - smoothBands[b]) * 0.45;
        }
      }
    });
  }

  // ---------- Mathematical Cardiac QRS Complex ----------
  function qrsShape(u) {
    // u in [-1, 1] centered at 0
    var pWave = 0.14 * Math.exp(-Math.pow((u + 0.24) / 0.065, 2));
    var qDip = -0.22 * Math.exp(-Math.pow((u + 0.075) / 0.024, 2));
    var rPeak = 1.00 * Math.exp(-Math.pow(u / 0.028, 2));
    var sDip = -0.34 * Math.exp(-Math.pow((u - 0.075) / 0.026, 2));
    var tWave = 0.22 * Math.exp(-Math.pow((u - 0.26) / 0.085, 2));
    return pWave + qDip + rPeak + sDip + tWave;
  }

  function injectPreviewAudio(t) {
    var beatPhase = (t * 1.45) % 1;
    var kick = Math.exp(-beatPhase * 6.5);
    targetLevel = 0.45 + kick * 0.40;
    targetBass = 0.48 + kick * 0.52;
    targetMid = 0.36 + 0.18 * Math.sin(t * 2.7);
    targetTreble = 0.30 + 0.20 * Math.cos(t * 5.3);
    beatPulse = Math.max(beatPulse, kick * 0.92);

    for (var i = 0; i < WAVE_LEN; i++) {
      var x = (i / (WAVE_LEN - 1)) * 2 - 1;
      rawWave[i] =
        Math.sin(x * 7.5 + t * 8.0) * (0.28 + 0.32 * kick) +
        Math.sin(x * 16.0 - t * 13.0) * 0.16 +
        Math.cos(x * 27.0 + t * 19.0) * 0.08;
    }
    for (var b = 0; b < BAND_LEN; b++) {
      var f = b / (BAND_LEN - 1);
      smoothBands[b] = Math.max(0.06, (1 - f * 0.65) * (0.32 + 0.58 * kick * Math.cos(b * 0.5 + t * 3.1) * 0.5 + 0.25));
    }
  }

  var POINT_COUNT = 150;
  var ptsX = new Float32Array(POINT_COUNT);
  var ptsY = new Float32Array(POINT_COUNT);

  function computeWavePoints(t, idleHeartbeat) {
    var midY = height * 0.50;
    var sens = cfg.sensitivity / 100;
    var maxAmp = height * 0.24 * sens;
    var spanW = width * 0.86;
    var leftX = (width - spanW) * 0.5;

    for (var i = 0; i < POINT_COUNT; i++) {
      var norm = i / (POINT_COUNT - 1); // 0..1
      var x = leftX + norm * spanW;
      var centered = (norm - 0.5) * 2; // -1..1
      var env = Math.sin(norm * Math.PI);
      env = env * env; // smooth zero-taper at edges

      // Interpolate live 48-point waveform
      var wPos = norm * (WAVE_LEN - 1);
      var wIdx = Math.floor(wPos);
      var wFrac = wPos - wIdx;
      var w0 = smoothWave[wIdx];
      var w1 = smoothWave[Math.min(WAVE_LEN - 1, wIdx + 1)];
      var liveSample = w0 + (w1 - w0) * wFrac;

      var yOff = 0;
      if (cfg.waveStyle === 'EKG Monitor') {
        var qrsAmp = (0.08 * idleHeartbeat + beatPulse * 0.72 + bassSmooth * 0.35) * maxAmp;
        var micro = liveSample * (0.14 + 0.16 * trebleSmooth) * maxAmp * env;
        yOff = -qrsShape(centered * 1.45) * qrsAmp * env + micro;
      } else if (cfg.waveStyle === 'Pure Oscilloscope') {
        var osc = liveSample * (0.55 + 0.65 * levelSmooth) * maxAmp;
        var subHarm = Math.sin(centered * 9.0 + t * 4.5) * bassSmooth * maxAmp * 0.18;
        yOff = (osc + subHarm) * env;
      } else {
        // Heartbeat Silk (auto-improved signature style)
        var carrier =
          Math.sin(centered * 6.5 - t * 3.8) * (0.18 * bassSmooth) +
          Math.sin(centered * 13.0 + t * 6.2) * (0.11 * midSmooth) +
          Math.sin(centered * 22.0 - t * 9.5) * (0.06 * trebleSmooth);
        var qrs = qrsShape(centered * 1.65) * (0.16 * idleHeartbeat + beatPulse * 0.68 + bassSmooth * 0.24);
        var liveTerm = liveSample * (0.42 + 0.45 * levelSmooth);
        yOff = (-qrs + liveTerm + carrier) * maxAmp * env;
      }

      ptsX[i] = x;
      ptsY[i] = midY + yOff;
    }
  }

  function strokeSmoothCurve(xs, ys, yScale, yOffset, lineWidth, strokeStyle) {
    var midY = height * 0.50;
    ctx.beginPath();
    ctx.lineWidth = lineWidth;
    ctx.strokeStyle = strokeStyle;
    ctx.moveTo(0, midY);
    ctx.lineTo(xs[0], midY + (ys[0] - midY) * yScale + yOffset);
    for (var i = 1; i < POINT_COUNT - 1; i++) {
      var xc = (xs[i] + xs[i + 1]) * 0.5;
      var yc = midY + (((ys[i] + ys[i + 1]) * 0.5) - midY) * yScale + yOffset;
      var yPrev = midY + (ys[i] - midY) * yScale + yOffset;
      ctx.quadraticCurveTo(xs[i], yPrev, xc, yc);
    }
    var last = POINT_COUNT - 1;
    ctx.lineTo(xs[last], midY + (ys[last] - midY) * yScale + yOffset);
    ctx.lineTo(width, midY);
    ctx.stroke();
  }

  function drawFrame(t, dt) {
    var pal = PALETTES[cfg.theme] || PALETTES['Pulse White'];
    var glowGain = cfg.glow / 100;
    var midY = height * 0.50;

    // Pitch-black background
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, width, height);

    // Subtle central bass radial aura (fades cleanly to 0 in silence)
    var auraStrength = Math.min(0.42, (bassSmooth * 0.34 + beatPulse * 0.28) * (0.3 + 0.7 * glowGain));
    if (auraStrength > 0.008) {
      var rx = width * 0.36;
      var grad = ctx.createRadialGradient(width * 0.5, midY, 0, width * 0.5, midY, rx);
      grad.addColorStop(0, 'rgba(' + pal.aura + ',' + auraStrength.toFixed(3) + ')');
      grad.addColorStop(0.45, 'rgba(' + pal.glow + ',' + (auraStrength * 0.28).toFixed(3) + ')');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, midY - rx, width, rx * 2);
    }

    // Optional Spectrum Horizon (mirrored hairline FFT bars)
    if (cfg.showMirrorBars && (audioActive || levelSmooth > 0.01)) {
      ctx.globalCompositeOperation = 'lighter';
      var barSpan = width * 0.62;
      var barStart = (width - barSpan) * 0.5;
      var step = barSpan / BAND_LEN;
      for (var b = 0; b < BAND_LEN; b++) {
        var mag = smoothBands[b] * height * 0.14 * (cfg.sensitivity / 100);
        if (mag < 1) continue;
        var bx = barStart + (b + 0.5) * step;
        ctx.fillStyle = 'rgba(' + pal.mid + ',' + (0.14 + smoothBands[b] * 0.32).toFixed(3) + ')';
        ctx.fillRect(bx - 1.5, midY - mag, 3, mag * 2);
      }
    }

    // Gentle resting heartbeat pulse when silent & idlePulse enabled
    var idleHeartbeat = 0;
    if (!audioActive && cfg.idlePulse) {
      var cycle = (t * 0.32) % 1;
      if (cycle < 0.28) {
        idleHeartbeat = Math.sin((cycle / 0.28) * Math.PI);
      }
    }

    computeWavePoints(t, idleHeartbeat);

    // Push snapshot into short echo history
    if (historyWaves.length === 0 || (audioActive || idleHeartbeat > 0.01)) {
      var snap = new Float32Array(POINT_COUNT);
      snap.set(ptsY);
      historyWaves.unshift(snap);
      var maxHist = Math.max(1, Math.min(5, cfg.echoLayers));
      if (historyWaves.length > maxHist * 3) historyWaves.length = maxHist * 3;
    }

    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // Beat shockwave rings along the center horizon
    for (var r = ripples.length - 1; r >= 0; r--) {
      var rp = ripples[r];
      rp.r += rp.speed * dt;
      rp.alpha -= dt * 0.85;
      if (rp.alpha <= 0.01) {
        ripples.splice(r, 1);
        continue;
      }
      ctx.beginPath();
      ctx.strokeStyle = 'rgba(' + pal.glow + ',' + rp.alpha.toFixed(3) + ')';
      ctx.lineWidth = 1.2;
      ctx.ellipse(width * 0.5, midY, rp.r, rp.r * 0.22, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Harmonic echo ribbons
    var layers = Math.max(1, Math.min(5, cfg.echoLayers));
    for (var l = layers - 1; l >= 1; l--) {
      var histIdx = Math.min(historyWaves.length - 1, l * 2);
      var hy = historyWaves[histIdx] || ptsY;
      var echoAlpha = (0.14 / l) * (0.45 + levelSmooth * 0.9 + idleHeartbeat * 0.35);
      strokeSmoothCurve(ptsX, hy, 1.0 - l * 0.10, 0, 1.6, 'rgba(' + pal.mid + ',' + echoAlpha.toFixed(3) + ')');
    }

    // Mirrored subtle lower silk reflection
    var mirrorAlpha = 0.10 + levelSmooth * 0.24;
    strokeSmoothCurve(ptsX, ptsY, -0.42, 0, 1.4, 'rgba(' + pal.glow + ',' + mirrorAlpha.toFixed(3) + ')');

    // Primary wave with multi-pass glow (zero shadowBlur cost)
    if (glowGain > 0.05) {
      var gAlphaOuter = (0.07 + 0.11 * beatPulse) * glowGain;
      var gAlphaMid = (0.18 + 0.18 * beatPulse) * glowGain;
      strokeSmoothCurve(ptsX, ptsY, 1.0, 0, 14.0, 'rgba(' + pal.glow + ',' + gAlphaOuter.toFixed(3) + ')');
      strokeSmoothCurve(ptsX, ptsY, 1.0, 0, 6.0, 'rgba(' + pal.mid + ',' + gAlphaMid.toFixed(3) + ')');
    }
    strokeSmoothCurve(ptsX, ptsY, 1.0, 0, 2.5, 'rgba(' + pal.mid + ',0.72)');
    strokeSmoothCurve(ptsX, ptsY, 1.0, 0, 1.35, 'rgba(' + pal.core + ',0.98)');

    // Center luminous heartbeat node
    var nodeR = 2.2 + beatPulse * 4.2 + idleHeartbeat * 1.4;
    var nodeGrad = ctx.createRadialGradient(width * 0.5, ptsY[POINT_COUNT >> 1], 0, width * 0.5, ptsY[POINT_COUNT >> 1], nodeR * 4);
    nodeGrad.addColorStop(0, 'rgba(' + pal.core + ',0.95)');
    nodeGrad.addColorStop(0.35, 'rgba(' + pal.mid + ',0.45)');
    nodeGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = nodeGrad;
    ctx.beginPath();
    ctx.arc(width * 0.5, ptsY[POINT_COUNT >> 1], nodeR * 4, 0, Math.PI * 2);
    ctx.fill();
  }

  // ---------- Render Loop (60 FPS when active, 20 FPS when silent/idle) ----------
  var simTime = 0;
  var lastNow = 0;
  var rafId = 0;

  function frame(now) {
    rafId = 0;
    if (isPaused || document.hidden) return;

    if (!isPreview && audioActive && lastAudioAt > 0 && now - lastAudioAt > 400) {
      audioActive = false;
      targetLevel = 0;
      targetBass = 0;
      targetMid = 0;
      targetTreble = 0;
    }

    var targetFps = (audioActive || ripples.length > 0 || beatPulse > 0.03) ? (isIdleHost ? 30 : 60) : 20;
    var minStep = 1000 / targetFps;
    if (!lastNow || now - lastNow >= minStep - 1.5) {
      var dt = lastNow ? Math.min(0.1, (now - lastNow) / 1000) : 0.016;
      lastNow = now;
      simTime += dt;

      if (isPreview) {
        injectPreviewAudio(simTime + 0.15);
      }

      var attack = 1 - Math.exp(-dt * 18);
      var release = 1 - Math.exp(-dt * 7);
      levelSmooth += (targetLevel - levelSmooth) * (targetLevel > levelSmooth ? attack : release);
      bassSmooth += (targetBass - bassSmooth) * (targetBass > bassSmooth ? attack : release);
      midSmooth += (targetMid - midSmooth) * (targetMid > midSmooth ? attack : release);
      trebleSmooth += (targetTreble - trebleSmooth) * (targetTreble > trebleSmooth ? attack : release);
      beatPulse = Math.max(0, beatPulse - dt * 2.8);

      for (var i = 0; i < WAVE_LEN; i++) {
        var targetW = audioActive ? rawWave[i] : 0;
        smoothWave[i] += (targetW - smoothWave[i]) * (audioActive ? 0.50 : 0.14);
        if (!audioActive && Math.abs(smoothWave[i]) < 0.0005) smoothWave[i] = 0;
      }

      if (!audioActive) {
        for (var b = 0; b < BAND_LEN; b++) {
          smoothBands[b] *= Math.max(0, 1 - dt * 6);
        }
      }

      drawFrame(simTime, dt);
    }

    rafId = requestAnimationFrame(frame);
  }

  function startLoop() {
    if (!rafId && !isPaused && !document.hidden) {
      lastNow = 0;
      rafId = requestAnimationFrame(frame);
    }
  }

  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && !isPaused) startLoop();
  });

  if (window.arkuzo) {
    if (window.arkuzo.onPause) {
      window.arkuzo.onPause(function (paused) {
        isPaused = !!paused;
        if (isPaused) {
          if (rafId) {
            cancelAnimationFrame(rafId);
            rafId = 0;
          }
        } else {
          startLoop();
        }
      });
    }
    if (window.arkuzo.onIdle) {
      window.arkuzo.onIdle(function (idle) {
        isIdleHost = !!idle;
      });
    }
  }

  function applyOption(id, val) {
    if (id === 'theme' && PALETTES[val]) cfg.theme = val;
    else if (id === 'waveStyle') cfg.waveStyle = String(val || 'Heartbeat Silk');
    else if (id === 'sensitivity') cfg.sensitivity = Math.max(40, Math.min(200, Number(val) || 115));
    else if (id === 'glow') cfg.glow = Math.max(0, Math.min(100, Number(val)));
    else if (id === 'echoLayers') cfg.echoLayers = Math.max(1, Math.min(5, Number(val) || 4));
    else if (id === 'idlePulse') cfg.idlePulse = val === true || String(val).toLowerCase() === 'true';
    else if (id === 'showMirrorBars') cfg.showMirrorBars = val === true || String(val).toLowerCase() === 'true';
    else if (id === 'showClock') {
      cfg.showClock = val === true || String(val).toLowerCase() === 'true';
      if (clockEl) clockEl.hidden = !cfg.showClock;
      if (cfg.showClock) updateClock();
    }
    if (!isPaused) drawFrame(simTime, 0.016);
  }

  if (window.octos && octos.UserOptions) {
    try {
      var uo = new octos.UserOptions();
      var onOpt = function (ev) { if (ev && ev.id) applyOption(ev.id, ev.value); };
      uo.on('load', onOpt);
      uo.on('change', onOpt);
      uo.requestOptions().then(function (all) {
        for (var k in all) {
          if (Object.prototype.hasOwnProperty.call(all, k)) applyOption(k, all[k].value);
        }
      }).catch(function () {});
    } catch (e) {}
  }

  if (isPreview) {
    injectPreviewAudio(0.4);
    drawFrame(0.4, 0.016);
  }
  startLoop();
})();
