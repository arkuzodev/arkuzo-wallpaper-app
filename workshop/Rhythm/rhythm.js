/* Rhythm v2: Multi-Pass WebGL Audio-Reactive Dual-Spectrum Plasma Portal */
(function () {
  'use strict';

  var canvas = document.getElementById('rhythm-canvas');
  if (!canvas) return;

  var gl = canvas.getContext('webgl', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: 'default'
  });
  if (!gl) return;

  var PALETTES = {
    'Aether (Cyan & Violet)': {
      left: [0.16, 0.72, 1.00],
      right: [0.66, 0.34, 1.00],
      core: [0.88, 0.96, 1.00],
      ember: [1.00, 0.64, 0.36],
      bg: [0.014, 0.026, 0.062]
    },
    'Solar Rift': {
      left: [1.00, 0.56, 0.16],
      right: [0.96, 0.22, 0.46],
      core: [1.00, 0.94, 0.82],
      ember: [1.00, 0.86, 0.44],
      bg: [0.045, 0.016, 0.012]
    },
    'Crimson Pulse': {
      left: [1.00, 0.20, 0.34],
      right: [0.62, 0.14, 0.92],
      core: [1.00, 0.88, 0.92],
      ember: [1.00, 0.55, 0.30],
      bg: [0.042, 0.010, 0.028]
    },
    'Emerald Nova': {
      left: [0.10, 0.92, 0.68],
      right: [0.18, 0.62, 1.00],
      core: [0.88, 1.00, 0.96],
      ember: [0.76, 1.00, 0.54],
      bg: [0.008, 0.032, 0.030]
    },
    'Astral Silver': {
      left: [0.58, 0.78, 0.98],
      right: [0.82, 0.76, 1.00],
      core: [0.96, 0.98, 1.00],
      ember: [1.00, 0.84, 0.66],
      bg: [0.018, 0.022, 0.036]
    }
  };

  var cfg = {
    theme: 'Aether (Cyan & Violet)',
    colorLeft: '#29b8ff',
    colorRight: '#a857ff',
    colorCore: '#e0f5ff',
    colorEmber: '#ffa35c',
    colorBg: '#050a18',
    rainbow: false,
    sensitivity: 120,
    bloom: 85,
    turbulence: 80,
    sparks: 75,
    solarWind: true,
    windAngle: 25,
    windSpeed: 80,
    fps: 60,
    layout: 'Ring'
  };

  var COLOR_KEYS = {
    colorLeft: true,
    colorRight: true,
    colorCore: true,
    colorEmber: true,
    colorBg: true
  };
  var customColorOverride = false;

  function hexToRgb01(hex, fallback) {
    if (typeof hex !== 'string') return fallback;
    var m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
    if (!m) return fallback;
    var n = parseInt(m[1], 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  function hslToRgb01(h, s, l) {
    h = ((h % 1) + 1) % 1;
    var q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    var p = 2 * l - q;
    function hue2rgb(t) {
      t = ((t % 1) + 1) % 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    }
    return [hue2rgb(h + 1 / 3), hue2rgb(h), hue2rgb(h - 1 / 3)];
  }

  var rainbowHue = 0.55;
  var palSmooth = null;

  function resolvePalette() {
    if (cfg.rainbow || cfg.theme === 'Rainbow RGB') {
      return {
        left: hslToRgb01(rainbowHue, 0.94, 0.56),
        right: hslToRgb01(rainbowHue + 0.30, 0.92, 0.58),
        core: hslToRgb01(rainbowHue + 0.15, 0.58, 0.92),
        ember: hslToRgb01(rainbowHue + 0.58, 0.96, 0.64),
        bg: hslToRgb01(rainbowHue + 0.15, 0.52, 0.04)
      };
    }
    if (cfg.theme === 'Custom RGB' || customColorOverride) {
      return {
        left: hexToRgb01(cfg.colorLeft, [0.16, 0.72, 1.00]),
        right: hexToRgb01(cfg.colorRight, [0.66, 0.34, 1.00]),
        core: hexToRgb01(cfg.colorCore, [0.88, 0.96, 1.00]),
        ember: hexToRgb01(cfg.colorEmber, [1.00, 0.64, 0.36]),
        bg: hexToRgb01(cfg.colorBg, [0.02, 0.04, 0.09])
      };
    }
    return PALETTES[cfg.theme] || PALETTES['Aether (Cyan & Violet)'];
  }

  function stepSmoothPalette(dt) {
    var target = resolvePalette();
    if (!palSmooth) {
      palSmooth = {
        left: target.left.slice(),
        right: target.right.slice(),
        core: target.core.slice(),
        ember: target.ember.slice(),
        bg: target.bg.slice()
      };
      return palSmooth;
    }
    var k = 1 - Math.exp(-dt * 5.0);
    var keys = ['left', 'right', 'core', 'ember', 'bg'];
    for (var i = 0; i < keys.length; i++) {
      var arr = palSmooth[keys[i]];
      var tgt = target[keys[i]];
      arr[0] += (tgt[0] - arr[0]) * k;
      arr[1] += (tgt[1] - arr[1]) * k;
      arr[2] += (tgt[2] - arr[2]) * k;
    }
    return palSmooth;
  }

  var isPaused = false;
  var isIdleHost = false;
  var isPreview = window.location.search.indexOf('preview=1') !== -1;
  var previewOverrides = {};

  if (isPreview && window.location.search) {
    try {
      var sp = new URLSearchParams(window.location.search);
      if (sp.has('theme')) { cfg.theme = sp.get('theme'); previewOverrides.theme = true; }
      ['colorLeft', 'colorRight', 'colorCore', 'colorEmber', 'colorBg'].forEach(function (k) {
        if (sp.has(k)) {
          cfg[k] = sp.get(k);
          previewOverrides[k] = true;
          customColorOverride = true;
        }
      });
      if (sp.has('windAngle')) { cfg.windAngle = Number(sp.get('windAngle')); previewOverrides.windAngle = true; }
      if (sp.has('windSpeed')) { cfg.windSpeed = Number(sp.get('windSpeed')); previewOverrides.windSpeed = true; }
      if (sp.has('solarWind')) { cfg.solarWind = sp.get('solarWind') !== '0' && sp.get('solarWind') !== 'false'; previewOverrides.solarWind = true; }
      if (sp.has('rainbow')) { cfg.rainbow = sp.get('rainbow') !== '0' && sp.get('rainbow') !== 'false'; previewOverrides.rainbow = true; }
    } catch (e) {}
  }

  // ---------- Audio State ----------
  var BAND_LEN = 16;
  var audioActive = isPreview;
  var targetLevel = isPreview ? 0.62 : 0;
  var targetBass = isPreview ? 0.78 : 0;
  var targetMid = isPreview ? 0.52 : 0;
  var targetTreble = isPreview ? 0.44 : 0;
  var beatPulse = isPreview ? 0.85 : 0;
  var levelSmooth = targetLevel;
  var bassSmooth = targetBass;
  var midSmooth = targetMid;
  var trebleSmooth = targetTreble;
  var smoothBands = new Float32Array(BAND_LEN);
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
        beatPulse = Math.min(1.3, a.beat);
      }
      if (a.bands && a.bands.length) {
        var n = a.bands.length / BAND_LEN;              // the whole spectrum, not only its first bands
        for (var i = 0; i < BAND_LEN; i++) {
          var peak = 0;
          for (var j = Math.floor(i * n); j < Math.max(i + 1, (i + 1) * n) && j < a.bands.length; j++) peak = Math.max(peak, a.bands[j]);
          smoothBands[i] += (peak - smoothBands[i]) * (peak > smoothBands[i] ? 0.55 : 0.22);
        }
      }
    });
  }

  function injectPreviewAudio(t) {
    var kick = Math.exp(-((t * 1.35) % 1) * 5.2);
    targetLevel = 0.52 + kick * 0.36;
    targetBass = 0.58 + kick * 0.42;
    targetMid = 0.44 + 0.18 * Math.sin(t * 2.4);
    targetTreble = 0.36 + 0.18 * Math.cos(t * 4.7);
    beatPulse = Math.max(beatPulse, kick * 0.88);
    for (var b = 0; b < BAND_LEN; b++) {
      var f = b / (BAND_LEN - 1);
      smoothBands[b] = Math.max(
        0.12,
        (1.0 - f * 0.45) * (0.38 + 0.52 * kick * (0.55 + 0.45 * Math.sin(b * 0.85 + t * 2.6)))
      );
    }
  }

  // ---------- Options & Lifecycle ----------
  if (window.octos && window.octos.UserOptions) {
    var uo = new window.octos.UserOptions();
    function applyOpt(id, val, isUserChange) {
      if (!isUserChange && previewOverrides[id]) return;
      if (id in cfg && val !== undefined && val !== null) {
        cfg[id] = val;
        if (isUserChange) {
          if (COLOR_KEYS[id]) customColorOverride = true;
          else if (id === 'theme') customColorOverride = (val === 'Custom RGB');
        }
      }
    }
    uo.on('load', function (d) { applyOpt(d.id, d.value, false); });
    uo.on('change', function (d) { applyOpt(d.id, d.value, true); });
  }
  if (window.arkuzo) {
    if (window.arkuzo.onPause) window.arkuzo.onPause(function (p) {
      isPaused = !!p;
      if (isPaused) {
        if (timerId) { clearTimeout(timerId); timerId = 0; }
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
      } else {
        startLoop();
      }
    });
    if (window.arkuzo.onIdle) window.arkuzo.onIdle(function (idle) { isIdleHost = !!idle; });
  }

  // ---------- WebGL Helpers ----------
  var VERT = 'attribute vec2 aPos; varying vec2 vUv; void main(){ vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }';

  var FRAG_MAIN = [
    'precision highp float;',
    'varying vec2 vUv;',
    'uniform vec2 uRes;',
    'uniform float uTime;',
    'uniform float uAudioTime;',
    'uniform float uLevel;',
    'uniform float uBass;',
    'uniform float uMid;',
    'uniform float uTreble;',
    'uniform float uBeat;',
    'uniform float uTurb;',
    'uniform sampler2D uNoise;',
    'uniform sampler2D uBandTex;',
    'uniform sampler2D uPlasma;',
    'uniform vec3 uLeft;',
    'uniform vec3 uRight;',
    'uniform vec3 uCore;',
    'uniform vec3 uEmber;',
    'uniform vec3 uBg;',
    '',
    'float noise(vec2 p) {',
    '  vec2 i = floor(p);',
    '  vec2 f = fract(p);',
    '  f = f * f * (3.0 - 2.0 * f);',
    '  return texture2D(uNoise, (i + f + 0.5) / 256.0).r;',
    '}',
    '',
    'vec2 noise_rg(vec2 p) {',
    '  vec2 i = floor(p);',
    '  vec2 f = fract(p);',
    '  f = f * f * (3.0 - 2.0 * f);',
    '  return texture2D(uNoise, (i + f + 0.5) / 256.0).rg;',
    '}',
    '',
    'float fbm(vec2 p) {',
    '  float v = 0.0;',
    '  float a = 0.5;',
    '  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);',
    '  for (int i = 0; i < 5; i++) {',
    '    v += a * noise(p);',
    '    p = rot * p * 2.05;',
    '    a *= 0.5;',
    '  }',
    '  return v;',
    '}',
    '',
    'vec2 fbm2(vec2 p) {',
    '  vec2 v = vec2(0.0);',
    '  float a = 0.5;',
    '  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);',
    '  for (int i = 0; i < 5; i++) {',
    '    v += a * noise_rg(p);',
    '    p = rot * p * 2.05;',
    '    a *= 0.5;',
    '  }',
    '  return v;',
    '}',
    '',
    'float sampleBand(float f) {               // 0 = deepest bass, 1 = highest treble',
    '  return texture2D(uBandTex, vec2(clamp(f, 0.0, 1.0) * (15.0 / 16.0) + 0.5 / 16.0, 0.5)).r;',
    '}',
    '',
    'void main() {',
    '  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;',
    '  float r = length(uv);',
    '  float theta = atan(uv.y, uv.x);',
    '  vec2 dir = uv / max(r, 0.0001);',
    '#ifndef HORIZON',
    '',
    '  // Dual-spectrum color gradient (cyan left -> violet right)',
    '  float sideMix = smoothstep(-0.24, 0.24, uv.x + 0.06 * sin(uv.y * 3.5 + uTime * 0.25));',
    '  vec3 specCol = mix(uLeft, uRight, sideMix);',
    '',
    '  // Deep cosmic backdrop + subtle nebula aura',
    '  vec3 col = mix(uBg, uBg * 0.42, smoothstep(0.0, 0.95, r));',
    '  float haloGlow = exp(-r * 2.15) * (0.13 + 0.11 * uLevel);',
    '  col += specCol * haloGlow * 0.52;',
    '',
    '  // Domain-warped organic plasma flow (no radial pinch)',
    '  vec2 tang = vec2(-dir.y, dir.x);',
    '  vec2 flowUv = uv * (2.5 + 0.7 * uTurb);',
    '  vec2 q = fbm2(flowUv + vec2(uTime * 0.11, -uTime * 0.09));',
    '  float smoke = fbm(flowUv * 1.45 + (q - 0.5) * 2.3 * uTurb + vec2(uTime * 0.04, -uTime * 0.05));',
    '  float fineSmoke = fbm(uv * 5.8 + (q - 0.5) * 2.8 + tang * (uAudioTime * 0.14));',
    '',
    '  // Smooth breathing 3D energy sphere core (no polygonal distortion)',
    '  // Bass sits at the bottom of the ring, treble at the top, the same on both sides',
    '  float pitch = abs(atan(uv.x, -uv.y)) / 3.14159265;',
    '  float band = sampleBand(pitch);',
    '  float coreR = 0.195 + 0.020 * uBass + 0.014 * uBeat + 0.020 * (band - 0.35);',
    '  float rNorm = r / coreR;',
    '',
    '  // 1. Volumetric 3D sphere interior (Fresnel limb, front + back hemisphere parallax, 3D specular)',
    '  float inside = 1.0 - smoothstep(0.985, 1.015, rNorm);',
    '  col *= mix(0.10, 1.0, smoothstep(0.0, 0.94, rNorm));',
    '  if (inside > 0.001) {',
    '    float z = sqrt(max(0.0, 1.0 - min(rNorm * rNorm, 1.0)));',
    '    vec3 N = vec3(uv / coreR, z);',
    '    float fresnel = pow(1.0 - z, 2.35);',
    '    float rimSheen = pow(1.0 - z, 4.8);',
    '',
    '    vec2 sphFront = N.xy / (0.52 + 0.68 * z);',
    '    float frontN = texture2D(uPlasma, sphFront * 0.42 + (q - 0.5) * 0.16 * uTurb + vec2(uAudioTime * 0.020, -uTime * 0.009)).r;',
    '    float frontSilk = frontN * frontN * 2.6;',
    '',
    '    vec2 sphBack = -N.xy / (0.60 + 0.65 * z);',
    '    float backN = texture2D(uPlasma, sphBack * 0.33 + (q.yx - 0.5) * 0.12 * uTurb + vec2(-uAudioTime * 0.014, uTime * 0.008) + 0.37).r;',
    '    float backSilk = backN * backN * 2.0;',
    '',
    '    vec3 keyDir = normalize(vec3(-0.46, 0.58, 0.67));',
    '    vec3 rimDir = normalize(vec3(0.55, -0.35, 0.45));',
    '    float spec3d = pow(max(dot(N, keyDir), 0.0), 12.0) * (0.14 + 0.22 * frontN);',
    '    float rimCatch = pow(max(dot(N, rimDir), 0.0), 6.0) * fresnel * 0.26;',
    '',
    '    vec3 orbCol = vec3(0.0);',
    '    orbCol += specCol * backSilk * (0.14 + 0.42 * fresnel) * (0.50 + 0.45 * uMid);',
    '    orbCol += mix(specCol, uCore, 0.32 * fresnel) * frontSilk * (0.14 + 0.92 * fresnel) * (0.55 + 0.60 * band + 0.35 * uBass);',
    '    orbCol += specCol * fresnel * (0.32 + 0.34 * band + 0.24 * uLevel);',
    '    orbCol += mix(specCol, uCore, 0.62) * rimSheen * (0.42 + 0.48 * band + 0.32 * uBeat);',
    '    orbCol += mix(specCol, uCore, 0.72) * (spec3d + rimCatch);',
    '    col += orbCol * inside;',
    '  }',
    '',
    '  // 2. Smoothly circular 3D limb ring & delicate orbiting filaments',
    '  float dRim = abs(r - coreR);',
    '  float rimEnergy = 0.72 + 0.68 * band + 0.42 * uBeat;',
    '  float arcVar = 0.76 + 0.38 * noise(vec2(cos(theta) * 3.2 + uTime * 0.35, sin(theta) * 3.2));',
    '  float rimCore = exp(-dRim * 245.0) * (0.76 + 0.44 * uBeat) * rimEnergy * arcVar;',
    '  float dOrb1 = abs(r - (coreR + sin(theta * 2.0 + uTime * 0.65) * 0.0035 + (fineSmoke - 0.5) * 0.0075 * uTurb));',
    '  float dOrb2 = abs(r - (coreR + cos(theta * 3.0 - uTime * 0.55) * 0.0035 - (fineSmoke - 0.5) * 0.0070 * uTurb));',
    '  float orbRibbons = (exp(-dOrb1 * 115.0) * 0.42 + exp(-dOrb2 * 115.0) * 0.36 + exp(-dRim * 36.0) * 0.32) * (0.68 + 0.50 * band);',
    '  float softAura = exp(-dRim * 18.0) * (0.28 + 0.26 * band + 0.22 * uLevel);',
    '  col += mix(specCol, uCore, 0.66) * rimCore;',
    '  col += mix(specCol, uCore, 0.28) * orbRibbons;',
    '  col += specCol * softAura;',
    '',
    '  // 3. Airier ethereal audio-reactive harmonic ripple shells',
    '  if (r > coreR * 0.85 && r < coreR * 2.65) {',
    '    float energyBoost = 0.36 + 0.58 * uLevel + 0.30 * uBass;',
    '    float edge = smoothstep(2.62, 1.75, rNorm);        // fades out instead of ending in a circle',
    '    for (int i = 0; i < 4; i++) {',
    '      float fi = float(i);',
    '      float baseR = coreR * (1.20 + fi * 0.26);',
    '      float lobes = 12.0 + fi * 2.0;',
    '      float phase = uTime * (0.32 - fi * 0.06) * (mod(fi, 2.0) < 0.5 ? 1.0 : -1.0);',
    '      float thWarp = theta + (q.x - 0.5) * 0.85 + (smoke - 0.5) * 0.65;',
    '      float harmonic = sin(thWarp * lobes + phase)',
    '                     + 0.42 * cos(thWarp * (lobes - 3.0) - phase * 1.25);',
    '      float amp = (0.015 + 0.007 * fi) * (0.50 + 0.85 * band + 0.45 * uBass);',
    '      float shellR = baseR + harmonic * amp + (smoke - 0.5) * (0.048 + 0.022 * fi) * uTurb;',
    '      float dShell = abs(r - shellR);',
    '      float falloff = exp(-fi * 0.55);',
    '      float wispMask = smoothstep(0.24, 0.72, smoke * 0.65 + fineSmoke * 0.45);',
    '      float crest = exp(-dShell * (92.0 - fi * 12.0)) * (0.28 + 0.56 * fineSmoke);',
    '      float haze = exp(-dShell * (20.0 - fi * 2.5)) * (0.12 + 0.30 * smoke);',
    '      col += mix(specCol, uCore, 0.14 * falloff) * (crest + haze) * wispMask * falloff * energyBoost * edge * 0.54;',
    '    }',
    '  }',
    '',
    '  // The spectrum itself: a corona of rays, as tall as each tone is loud',
    '  if (r > coreR * 0.97 && r < 0.62) {',
    '    float out1 = r - coreR;',
    '    float tall = 0.012 + 0.185 * band * band + 0.030 * uBeat * (1.0 - pitch);',
    '    float rays = noise(dir * 34.0 + vec2(uTime * 0.22, -uTime * 0.17)) * 0.6 + noise(dir * 78.0 - vec2(uTime * 0.6, uTime * 0.5)) * 0.4;',
    '    float gas = texture2D(uPlasma, uv * 1.15 - dir * uAudioTime * 0.045 + (q - 0.5) * 0.10).r;',
    '    float fine = noise(dir * 150.0 + uTime * 1.7);',
    '    float flame = exp(-max(out1, 0.0) / tall) * smoothstep(-0.004, 0.006, out1) * smoothstep(0.62, 0.42, r);',
    '    col += mix(specCol, uCore, 0.45 * flame) * flame * (0.16 + 1.15 * rays * rays + 0.85 * gas) * (0.30 + 1.10 * band);',
    '    col += uCore * flame * fine * fine * fine * smoothstep(0.45, 1.0, pitch) * uTreble * 0.75;',
    '    // Mids drive slow filaments further out',
    '    col += specCol * gas * gas * exp(-max(out1, 0.0) * 6.5) * smoothstep(0.0, 0.03, out1) * smoothstep(0.62, 0.36, r) * (0.10 + 0.75 * uMid) * uTurb;',
    '  }',
    '',
    '  // 4. Horizontal Ethereal Left & Right Nebula Wings (16:9 widescreen silhouette)',
    '  if (abs(uv.x) > coreR * 0.88) {',
    '    float horizMask = smoothstep(coreR * 0.90, coreR * 2.4, abs(uv.x));',
    '    float vertEnv = exp(-abs(uv.y + (q.y - 0.5) * 0.18) * (4.4 - 1.0 * uLevel));',
    '    float wingSmoke = pow(max(0.0, smoke * 0.75 + fineSmoke * 0.40 - 0.22), 1.7);',
    '    float wingFade = smoothstep(0.96, 0.22, abs(uv.x));',
    '    col += specCol * horizMask * vertEnv * wingSmoke * wingFade * (0.48 + 0.42 * uLevel);',
    '  }',
    '',
    '#else',
    '  // Horizon: a dark world below, the spectrum standing on its edge as curtains of light. Bass in the middle, treble outside.',
    '  float half_ = 0.5 * uRes.x / uRes.y;',
    '  float pitch = abs(uv.x) / half_;',
    '  float side = smoothstep(-0.55, 0.55, uv.x + 0.10 * sin(uTime * 0.17));',
    '  vec3 specCol = mix(uLeft, uRight, side);',
    '  float R = 2.35;',
    '  vec2 c = vec2(0.0, -R - 0.235 + 0.006 * uBass);',
    '  float h = length(uv - c) - R;                       // height above the ground',
    '  float x = atan(uv.x, uv.y - c.y) * R;',
    '  vec2 q = fbm2(vec2(x * 2.2 + uTime * 0.05, uTime * 0.07 + h * 1.2));',
    '  float band = sampleBand(pitch + (q.x - 0.5) * 0.06);',
    '  vec3 col = uBg * mix(1.0, 0.25, smoothstep(-0.2, 0.55, uv.y)) + specCol * exp(-max(h, 0.0) * 3.4) * (0.07 + 0.10 * uLevel);',
    '  if (h > 0.0) {',
    '    vec2 at = vec2(x * 0.62 + (q.x - 0.5) * 0.22 * uTurb, h * 0.40 - uTime * 0.006);',
    '    float gas = texture2D(uPlasma, at + vec2(uAudioTime * 0.006, 0.0)).r;',
    '    float veil = 0.0;',
    '    for (int i = 0; i < 3; i++) {                      // three curtains, one behind the other',
    '      float fi = float(i);',
    '      float w = x * (1.0 + fi * 0.35) + (q.y - 0.5) * (0.30 + 0.16 * fi) * uTurb + sin(x * (2.1 + fi) + uTime * (0.13 + 0.05 * fi)) * 0.07;',
    '      float fold = noise(vec2(w * 7.0 + fi * 13.0, uTime * 0.10 + fi));',
    '      float rays = noise(vec2(w * 46.0 + fi * 31.0, uTime * 0.35)) * 0.6 + noise(vec2(w * 120.0, uTime * 0.8 + fi * 5.0)) * 0.4;',
    '      float tall = (0.020 + 0.330 * band * (0.55 + 0.9 * fold)) * (1.0 - 0.18 * fi);',
    '      float foot = 0.004 + 0.022 * fi * fold;',
    '      veil += exp(-max(h - foot, 0.0) / tall) * smoothstep(0.0, 0.012 + foot, h) * (0.10 + 1.10 * rays * rays) * (0.35 + 0.95 * fold) * (1.0 - 0.22 * fi);',
    '    }',
    '    float top = smoothstep(0.05, 0.40, h);',
    '    vec3 tone = mix(mix(uCore, specCol, smoothstep(0.0, 0.028, h)), mix(uRight, uLeft, side), top * 0.55);',
    '    col += tone * veil * (0.34 + 0.95 * band + 0.25 * uBeat);',
    '    col += specCol * gas * gas * exp(-h * 3.6) * (0.10 + 0.80 * uMid) * uTurb;',
    '    float star = noise(gl_FragCoord.xy * 0.5);',
    '    col += uCore * smoothstep(0.985, 1.0, star) * 0.35 * smoothstep(0.08, 0.35, h);',
    '  } else {',
    '    // Ground: glossy, so the light above lies on it in long streaks',
    '    float d = -h;',
    '    float wave = noise(vec2(x * 9.0, 14.0 * log(d + 0.02) + uTime * 0.25)) - 0.5;',
    '    float mirror = sampleBand(pitch + wave * 0.10);',
    '    float streak = 0.45 + 0.9 * noise(vec2((x + wave * 0.05) * 46.0 / (1.0 + d * 5.0), uTime * 0.35));',
    '    float vein = texture2D(uPlasma, vec2(x / (0.55 + d * 3.0), log(d + 0.05) * 0.42 + uTime * 0.012)).r;',
    '    col *= 0.35;',
    '    col += specCol * exp(-d / (0.03 + 0.17 * mirror)) * streak * (0.10 + 0.50 * mirror);',
    '    col += specCol * vein * vein * vein * exp(-d * 5.0) * (0.12 + 1.10 * uBass);',
    '  }',
    '  // The bright edge itself',
    '  float line = exp(-abs(h) * 420.0) * 1.15 + exp(-abs(h) * 60.0) * 0.34;',
    '  col += mix(specCol, uCore, 0.70) * line * (0.42 + 0.85 * band + 0.45 * uBeat) * smoothstep(1.25, 0.55, pitch);',
    '#endif',
    '',
    '  // Soft HDR encode for WebGL1 RGBA8 bloom pass',
    '  col = max(col, vec3(0.0));',
    '  gl_FragColor = vec4(col / (1.0 + col * 0.45), 1.0);',
    '}'
  ].join('\n');

  var FRAG_BLUR = [
    'precision mediump float;',
    'varying vec2 vUv;',
    'uniform sampler2D uTex;',
    'uniform vec2 uDir;',
    'uniform float uThreshold;',
    'void main() {',
    '  vec3 c0 = texture2D(uTex, vUv).rgb;',
    '  vec3 a1 = texture2D(uTex, vUv + uDir * 1.384615).rgb;',
    '  vec3 b1 = texture2D(uTex, vUv - uDir * 1.384615).rgb;',
    '  vec3 a2 = texture2D(uTex, vUv + uDir * 3.230769).rgb;',
    '  vec3 b2 = texture2D(uTex, vUv - uDir * 3.230769).rgb;',
    '  if (uThreshold > 0.0) {',
    '    c0 = max(vec3(0.0), c0 - uThreshold);',
    '    a1 = max(vec3(0.0), a1 - uThreshold);',
    '    b1 = max(vec3(0.0), b1 - uThreshold);',
    '    a2 = max(vec3(0.0), a2 - uThreshold);',
    '    b2 = max(vec3(0.0), b2 - uThreshold);',
    '  }',
    '  vec3 sum = c0 * 0.227027 + (a1 + b1) * 0.316216 + (a2 + b2) * 0.070270;',
    '  gl_FragColor = vec4(sum, 1.0);',
    '}'
  ].join('\n');

  var FRAG_COMP = [
    'precision mediump float;',
    'varying vec2 vUv;',
    'uniform sampler2D uScene;',
    'uniform sampler2D uBloom;',
    'uniform float uBloomGain;',
    'vec3 aces(vec3 x) {',
    '  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);',
    '}',
    'void main() {',
    '  vec3 base = texture2D(uScene, vUv).rgb;',
    '  vec3 glow = texture2D(uBloom, vUv).rgb * uBloomGain;',
    '  vec3 col = aces(base * 1.18 + glow);',
    '  float vig = 1.0 - dot(vUv - 0.5, vUv - 0.5) * 0.45;',
    '  col *= clamp(vig, 0.65, 1.0);',
    '  gl_FragColor = vec4(pow(col, vec3(0.96)), 1.0);',
    '}'
  ].join('\n');

  var VERT_PART = [
    'attribute vec2 aPos;',
    'attribute vec2 aLocal;',
    'attribute vec3 aMeta;',
    'uniform vec2 uRes;',
    'varying vec2 vLocal;',
    'varying vec3 vMeta;',
    'varying float vUvX;',
    'void main() {',
    '  float aspect = uRes.x / max(uRes.y, 1.0);',
    '  gl_Position = vec4(aPos.x * 2.0 / aspect, aPos.y * 2.0, 0.0, 1.0);',
    '  vLocal = aLocal;',
    '  vMeta = aMeta;',
    '  vUvX = aPos.x;',
    '}'
  ].join('\n');

  var FRAG_PART = [
    'precision mediump float;',
    'varying vec2 vLocal;',
    'varying vec3 vMeta;',
    'varying float vUvX;',
    'uniform vec3 uLeft;',
    'uniform vec3 uRight;',
    'uniform vec3 uCore;',
    'uniform vec3 uEmber;',
    'void main() {',
    '  float tailAmt = vMeta.z;',
    '  float headX = 0.42 * tailAmt;',
    '  vec2 headD = vec2((vLocal.x - headX) * (1.0 + 1.15 * tailAmt), vLocal.y);',
    '  float d2 = dot(headD, headD);',
    '  float corePt = exp(-d2 * 38.0) * 1.15;',
    '  float halo = exp(-d2 * 8.5) * 0.42;',
    '  float tailAlong = pow(smoothstep(-1.0, headX, vLocal.x), 1.9) * (1.0 - smoothstep(headX, headX + 0.22, vLocal.x));',
    '  float tailCross = exp(-vLocal.y * vLocal.y * 44.0);',
    '  float tail = tailAlong * tailCross * tailAmt * 0.56;',
    '  float glow = (corePt + halo + tail) * vMeta.x;',
    '  if (glow < 0.002) discard;',
    '  float sideMix = smoothstep(-0.38, 0.38, vUvX);',
    '  vec3 specCol = mix(uLeft, uRight, sideMix);',
    '  vec3 baseCol = mix(mix(specCol, uCore, 0.40), uEmber, vMeta.y);',
    '  vec3 rgb = mix(baseCol, mix(baseCol, vec3(1.0), 0.64), clamp(corePt * 1.15, 0.0, 1.0));',
    '  gl_FragColor = vec4(rgb * glow * 0.92, 1.0);',
    '}'
  ].join('\n');

  function compileShader(type, src) {
    var sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.error('Shader error:', gl.getShaderInfoLog(sh));
    }
    return sh;
  }

  function makeProgram(fragSrc, vertSrc) {
    var p = gl.createProgram();
    gl.attachShader(p, compileShader(gl.VERTEX_SHADER, vertSrc || VERT));
    gl.attachShader(p, compileShader(gl.FRAGMENT_SHADER, fragSrc));
    gl.linkProgram(p);
    return p;
  }

  var progMain = null;
  var progBlur = makeProgram(FRAG_BLUR);
  var progComp = makeProgram(FRAG_COMP);
  var progPart = makeProgram(FRAG_PART, VERT_PART);

  var quadBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

  function bindQuad(prog) {
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    var loc = gl.getAttribLocation(prog, 'aPos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  }

  var MAX_PARTICLES = 420;
  var partBuf = gl.createBuffer();
  var partVerts = new Float32Array(MAX_PARTICLES * 6 * 7);
  gl.bindBuffer(gl.ARRAY_BUFFER, partBuf);
  gl.bufferData(gl.ARRAY_BUFFER, partVerts.byteLength, gl.DYNAMIC_DRAW);

  var noiseTex = (function () {
    var data = new Uint8Array(256 * 256 * 4);
    var s = 0x2468ace1;
    for (var i = 0; i < data.length; i += 4) {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      data[i] = (s >>> 24) & 255;
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      data[i + 1] = (s >>> 24) & 255;
      data[i + 2] = 0;
      data[i + 3] = 255;
    }
    var tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    return tex;
  })();

  // Photographed plasma filaments; black until the picture has arrived.
  var plasmaTex = (function () {
    var tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array(3));
    var image = new Image();
    image.onload = function () {
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
    };
    image.src = 'plasma.webp';
    return tex;
  })();

  var bandBytes = new Uint8Array(16 * 4);
  var bandTex = (function () {
    var tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 16, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, bandBytes);
    return tex;
  })();
  var aPart = {
    pos: gl.getAttribLocation(progPart, 'aPos'),
    local: gl.getAttribLocation(progPart, 'aLocal'),
    meta: gl.getAttribLocation(progPart, 'aMeta')
  };
  var uPart = {
    res: gl.getUniformLocation(progPart, 'uRes'),
    left: gl.getUniformLocation(progPart, 'uLeft'),
    right: gl.getUniformLocation(progPart, 'uRight'),
    core: gl.getUniformLocation(progPart, 'uCore'),
    ember: gl.getUniformLocation(progPart, 'uEmber')
  };

  function createTarget(w, h) {
    var tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    var fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex: tex, fbo: fbo, w: w, h: h };
  }

  function resizeTarget(rt, w, h) {
    if (!rt) return createTarget(w, h);
    if (rt.w === w && rt.h === h) return rt;
    rt.w = w;
    rt.h = h;
    gl.bindTexture(gl.TEXTURE_2D, rt.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    return rt;
  }

  var rtMain = null, rtBloomA = null, rtBloomB = null;
  var cw = 1280, ch = 720;

  function resize() {
    var dpr = Math.min(window.devicePixelRatio || 1, 1.25);
    var w = Math.max(320, Math.round((window.innerWidth || 1920) * dpr));
    var h = Math.max(180, Math.round((window.innerHeight || 1080) * dpr));
    if (w > 1920) { h = Math.round(h * 1920 / w); w = 1920; }
    cw = w; ch = h;
    canvas.width = w;
    canvas.height = h;
    var bw = Math.max(160, Math.round(w * 0.35));
    var bh = Math.max(90, Math.round(h * 0.35));
    rtMain = resizeTarget(rtMain, w, h);
    rtBloomA = resizeTarget(rtBloomA, bw, bh);
    rtBloomB = resizeTarget(rtBloomB, bw, bh);
  }
  resize();
  window.addEventListener('resize', resize);

  var MAIN_UNIFORMS = {
    res: 'uRes',
    time: 'uTime',
    audioTime: 'uAudioTime',
    level: 'uLevel',
    bass: 'uBass',
    mid: 'uMid',
    treble: 'uTreble',
    beat: 'uBeat',
    turb: 'uTurb',
    noise: 'uNoise',
    bandTex: 'uBandTex',
    left: 'uLeft',
    right: 'uRight',
    core: 'uCore',
    ember: 'uEmber',
    bg: 'uBg',
    plasma: 'uPlasma'
  };
  var uMain = {};
  var layoutNow = '';
  function useLayout() {
    if (cfg.layout === layoutNow) return;
    layoutNow = cfg.layout;
    if (progMain) gl.deleteProgram(progMain);
    progMain = makeProgram((layoutNow === 'Horizon' ? '#define HORIZON\n' : '') + FRAG_MAIN);
    for (var k in MAIN_UNIFORMS) uMain[k] = gl.getUniformLocation(progMain, MAIN_UNIFORMS[k]);
  }
  useLayout();

  var uBlur = {
    tex: gl.getUniformLocation(progBlur, 'uTex'),
    dir: gl.getUniformLocation(progBlur, 'uDir'),
    threshold: gl.getUniformLocation(progBlur, 'uThreshold')
  };

  var uComp = {
    scene: gl.getUniformLocation(progComp, 'uScene'),
    bloom: gl.getUniformLocation(progComp, 'uBloom'),
    bloomGain: gl.getUniformLocation(progComp, 'uBloomGain')
  };

  var simTime = 0;
  var audioTime = 0;
  var lastFrameMs = 0;
  var lastTickMs = performance.now();
  var renderedCount = 0;

  // ---------- Fluent Stateful Particle System ----------
  var initRad = ((Number(cfg.windAngle) || 0) * Math.PI) / 180;
  var windStrengthSmooth = cfg.solarWind ? 1.0 : 0.0;
  var windSpeedSmooth = Math.max(0.1, Math.min(2.0, (cfg.windSpeed != null ? cfg.windSpeed : 80) / 100));
  var windDirX = Math.cos(initRad);
  var windDirY = Math.sin(initRad);
  var particles = [];

  function smoothstep(e0, e1, x) {
    var t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
  }

  function getScreenBounds() {
    var halfW = (cw / Math.max(ch, 1)) * 0.5;
    var pad = 0.10;
    return { x: halfW + pad, y: 0.5 + pad };
  }

  function spawnParticle(p, initialSpread, coreR) {
    var b = getScreenBounds();
    p.x = (Math.random() * 2 - 1) * b.x;
    p.y = (Math.random() * 2 - 1) * b.y;
    var r = Math.hypot(p.x, p.y);
    if (r < coreR * 1.08) {
      var ang = Math.random() * Math.PI * 2;
      r = coreR * (1.08 + Math.random() * 0.65);
      p.x = Math.cos(ang) * r;
      p.y = Math.sin(ang) * r;
    }
    var rx = p.x / Math.max(r, 0.0001);
    var ry = p.y / Math.max(r, 0.0001);
    var orbWeight = 1.0 - smoothstep(coreR * 1.2, 0.75, r);
    var ambVx = (rx * 0.016 + (-ry) * 0.024 * p.orbitSign * orbWeight) * p.speedMul;
    var ambVy = (ry * 0.016 + rx * 0.024 * p.orbitSign * orbWeight) * p.speedMul;
    var windBase = (0.045 + 0.165 * windSpeedSmooth) * p.speedMul;
    var windVx = windDirX * windBase;
    var windVy = windDirY * windBase;
    p.vx = ambVx + (windVx - ambVx) * windStrengthSmooth;
    p.vy = ambVy + (windVy - ambVy) * windStrengthSmooth;
    p.maxLife = 5.0 + Math.random() * 5.0;
    p.life = initialSpread ? Math.random() * p.maxLife : 0;
  }

  for (var pi = 0; pi < MAX_PARTICLES; pi++) {
    var sTier = Math.pow(Math.random(), 2.4);
    var pObj = {
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      sz: 0.0036 + sTier * 0.0082,
      isEmber: Math.random() > 0.74 ? 1.0 : 0.0,
      phase: Math.random() * Math.PI * 2,
      twinkleSpeed: 2.4 + Math.random() * 2.8,
      speedMul: 0.72 + Math.random() * 0.58,
      orbitSign: Math.random() < 0.5 ? -1 : 1,
      curlSeed: Math.random() * 6.283,
      bright: 0.68 + 0.55 * Math.pow(Math.random(), 1.2),
      life: 0,
      maxLife: 6,
      rank: pi / MAX_PARTICLES,
      vis: 1.0
    };
    spawnParticle(pObj, true, 0.195);
    particles.push(pObj);
  }

  function updateParticles(dt, coreR) {
    var targetWind = cfg.solarWind ? 1.0 : 0.0;
    windStrengthSmooth += (targetWind - windStrengthSmooth) * (1 - Math.exp(-dt * 2.2));

    var targetSpeed = Math.max(0.1, Math.min(2.0, (cfg.windSpeed != null ? cfg.windSpeed : 80) / 100));
    windSpeedSmooth += (targetSpeed - windSpeedSmooth) * (1 - Math.exp(-dt * 3.5));

    var targetRad = ((Number(cfg.windAngle) || 0) * Math.PI) / 180;
    var tx = Math.cos(targetRad);
    var ty = Math.sin(targetRad);
    var dirEase = 1 - Math.exp(-dt * 3.8);
    windDirX += (tx - windDirX) * dirEase;
    windDirY += (ty - windDirY) * dirEase;
    var dLen = Math.hypot(windDirX, windDirY) || 1;
    windDirX /= dLen;
    windDirY /= dLen;

    var sparksOpt = (cfg.sparks != null ? cfg.sparks : 75) / 100;
    var targetDensity = Math.max(sparksOpt, cfg.solarWind ? 0.35 : 0.0);
    var audioSpeed = 0.75 + 0.95 * levelSmooth + 0.45 * beatPulse;
    var easeV = 1 - Math.exp(-dt * 2.8);
    var visEase = 1 - Math.exp(-dt * 4.0);
    var b = getScreenBounds();

    for (var i = 0; i < MAX_PARTICLES; i++) {
      var p = particles[i];
      var wantVis = p.rank < targetDensity ? 1.0 : 0.0;
      p.vis += (wantVis - p.vis) * visEase;

      var r = Math.hypot(p.x, p.y);
      var rx = p.x / Math.max(r, 0.0001);
      var ry = p.y / Math.max(r, 0.0001);

      var curlX = Math.sin(p.y * 5.0 + simTime * 0.85 + p.curlSeed) * 0.016;
      var curlY = Math.cos(p.x * 5.0 - simTime * 0.78 + p.curlSeed) * 0.016;

      var orbWeight = 1.0 - smoothstep(coreR * 1.2, 0.75, r);
      var ambVx = (rx * 0.016 + (-ry) * 0.024 * p.orbitSign * orbWeight) * p.speedMul * audioSpeed + curlX;
      var ambVy = (ry * 0.016 + rx * 0.024 * p.orbitSign * orbWeight) * p.speedMul * audioSpeed + curlY;

      var windBase = (0.045 + 0.165 * windSpeedSmooth) * (0.72 + 0.55 * levelSmooth + 0.35 * beatPulse) * p.speedMul;
      var windVx = windDirX * windBase + curlX * (0.75 + 0.45 * windSpeedSmooth);
      var windVy = windDirY * windBase + curlY * (0.75 + 0.45 * windSpeedSmooth);

      if (r < coreR * 1.38) {
        var dotR = windVx * rx + windVy * ry;
        if (dotR < 0) {
          var deflect = 1.0 - smoothstep(coreR * 1.02, coreR * 1.38, r);
          windVx -= rx * dotR * deflect * 0.75;
          windVy -= ry * dotR * deflect * 0.75;
        }
      }

      var targetVx = ambVx + (windVx - ambVx) * windStrengthSmooth;
      var targetVy = ambVy + (windVy - ambVy) * windStrengthSmooth;
      p.vx += (targetVx - p.vx) * easeV;
      p.vy += (targetVy - p.vy) * easeV;
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      var wrapped = false;
      if (p.x > b.x) { p.x -= b.x * 2; p.y = Math.max(-b.y, Math.min(b.y, p.y + (Math.random() - 0.5) * 0.08)); wrapped = true; }
      else if (p.x < -b.x) { p.x += b.x * 2; p.y = Math.max(-b.y, Math.min(b.y, p.y + (Math.random() - 0.5) * 0.08)); wrapped = true; }
      if (p.y > b.y) { p.y -= b.y * 2; p.x = Math.max(-b.x, Math.min(b.x, p.x + (Math.random() - 0.5) * 0.08)); wrapped = true; }
      else if (p.y < -b.y) { p.y += b.y * 2; p.x = Math.max(-b.x, Math.min(b.x, p.x + (Math.random() - 0.5) * 0.08)); wrapped = true; }
      if (wrapped) p.life = 0;

      r = Math.hypot(p.x, p.y);
      if (r < coreR * 1.02) {
        var push = (coreR * 1.02) / Math.max(r, 0.0001);
        p.x *= push;
        p.y *= push;
        r = coreR * 1.02;
      }

      p.life += dt;
      if (p.life >= p.maxLife) {
        spawnParticle(p, false, coreR);
      }
    }
  }

  function drawParticles(pal, coreR) {
    var count = 0;
    var ptr = 0;
    for (var i = 0; i < MAX_PARTICLES; i++) {
      var p = particles[i];
      if (p.vis < 0.015) continue;

      var r = Math.hypot(p.x, p.y);
      var lifeIn = smoothstep(0.0, 0.7, p.life);
      var lifeOut = 1.0 - smoothstep(p.maxLife - 0.9, p.maxLife, p.life);
      var orbClear = smoothstep(coreR * 1.01, coreR * 1.12, r);
      var depthGlow = 0.68 + 0.32 * (1.0 - smoothstep(0.28, 1.05, r));
      var twinkle = 0.62 + 0.38 * Math.sin(simTime * p.twinkleSpeed + p.phase);
      var boost = p.isEmber > 0.5 ? (0.85 + 0.75 * midSmooth) : (0.80 + 0.85 * trebleSmooth);
      var alpha = p.vis * p.bright * lifeIn * lifeOut * orbClear * depthGlow * twinkle * boost;
      if (alpha < 0.008) continue;

      var spd = Math.hypot(p.vx, p.vy);
      var fx = spd > 0.0005 ? p.vx / spd : windDirX;
      var fy = spd > 0.0005 ? p.vy / spd : windDirY;
      var px = -fy;
      var py = fx;

      var windTail = windStrengthSmooth * Math.min(1.0, Math.max(0.0, (spd - 0.05) * 4.2));
      var lenHalf = p.sz * (1.0 + 2.35 * windTail);
      var widHalf = p.sz * (1.0 - 0.12 * windTail);

      var cx = p.x;
      var cy = p.y;
      var x0 = cx - fx * lenHalf - px * widHalf;
      var y0 = cy - fy * lenHalf - py * widHalf;
      var x1 = cx + fx * lenHalf - px * widHalf;
      var y1 = cy + fy * lenHalf - py * widHalf;
      var x2 = cx + fx * lenHalf + px * widHalf;
      var y2 = cy + fy * lenHalf + py * widHalf;
      var x3 = cx - fx * lenHalf + px * widHalf;
      var y3 = cy - fy * lenHalf + py * widHalf;

      // Triangle 1: 0, 1, 2
      partVerts[ptr++] = x0; partVerts[ptr++] = y0; partVerts[ptr++] = -1; partVerts[ptr++] = -1; partVerts[ptr++] = alpha; partVerts[ptr++] = p.isEmber; partVerts[ptr++] = windTail;
      partVerts[ptr++] = x1; partVerts[ptr++] = y1; partVerts[ptr++] =  1; partVerts[ptr++] = -1; partVerts[ptr++] = alpha; partVerts[ptr++] = p.isEmber; partVerts[ptr++] = windTail;
      partVerts[ptr++] = x2; partVerts[ptr++] = y2; partVerts[ptr++] =  1; partVerts[ptr++] =  1; partVerts[ptr++] = alpha; partVerts[ptr++] = p.isEmber; partVerts[ptr++] = windTail;
      // Triangle 2: 0, 2, 3
      partVerts[ptr++] = x0; partVerts[ptr++] = y0; partVerts[ptr++] = -1; partVerts[ptr++] = -1; partVerts[ptr++] = alpha; partVerts[ptr++] = p.isEmber; partVerts[ptr++] = windTail;
      partVerts[ptr++] = x2; partVerts[ptr++] = y2; partVerts[ptr++] =  1; partVerts[ptr++] =  1; partVerts[ptr++] = alpha; partVerts[ptr++] = p.isEmber; partVerts[ptr++] = windTail;
      partVerts[ptr++] = x3; partVerts[ptr++] = y3; partVerts[ptr++] = -1; partVerts[ptr++] =  1; partVerts[ptr++] = alpha; partVerts[ptr++] = p.isEmber; partVerts[ptr++] = windTail;
      count++;
    }
    if (count === 0) return;

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(progPart);
    gl.bindBuffer(gl.ARRAY_BUFFER, partBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, partVerts.subarray(0, ptr));

    var stride = 28;
    gl.enableVertexAttribArray(aPart.pos);
    gl.vertexAttribPointer(aPart.pos, 2, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(aPart.local);
    gl.vertexAttribPointer(aPart.local, 2, gl.FLOAT, false, stride, 8);
    gl.enableVertexAttribArray(aPart.meta);
    gl.vertexAttribPointer(aPart.meta, 3, gl.FLOAT, false, stride, 16);

    gl.uniform2f(uPart.res, rtMain.w, rtMain.h);
    gl.uniform3fv(uPart.left, pal.left);
    gl.uniform3fv(uPart.right, pal.right);
    gl.uniform3fv(uPart.core, pal.core);
    gl.uniform3fv(uPart.ember, pal.ember);

    gl.drawArrays(gl.TRIANGLES, 0, count * 6);
    gl.disableVertexAttribArray(aPart.local);
    gl.disableVertexAttribArray(aPart.meta);
    gl.disable(gl.BLEND);
  }

  if (isPreview) {
    for (var pre = 0; pre < 45; pre++) {
      simTime += 0.04;
      updateParticles(0.04, 0.195 + 0.020 * bassSmooth + 0.014 * beatPulse);
    }
  }

  var rafId = 0;
  var timerId = 0;

  var deadline = 0;
  function scheduleNext(now, minInterval) {
    if (isPaused || document.hidden) return;
    deadline = Math.max(now, (deadline || now) + minInterval);
    timerId = setTimeout(function () {
      timerId = 0;
      if (!isPaused && !document.hidden && !rafId) rafId = requestAnimationFrame(frame);
    }, Math.max(0, deadline - performance.now() - 4));
  }

  function startLoop() {
    if (timerId) {
      clearTimeout(timerId);
      timerId = 0;
    }
    if (!rafId && !isPaused && !document.hidden) {
      lastFrameMs = 0;
      rafId = requestAnimationFrame(frame);
    }
  }

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      if (timerId) { clearTimeout(timerId); timerId = 0; }
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    } else if (!isPaused) {
      startLoop();
    }
  });

  function frame(now) {
    rafId = 0;
    if ((isPaused && renderedCount >= 2) || document.hidden) { lastTickMs = now; return; }

    var idleAudio = !audioActive || (now - lastAudioAt) > 1800;
    var targetFps = Math.max(15, Math.min(144, cfg.fps || 60));
    var effectiveFps = (isIdleHost && idleAudio) ? Math.min(targetFps, 24) : targetFps;
    var minInterval = 1000 / effectiveFps;
    lastFrameMs = now;

    var dt = Math.min(0.05, Math.max(0.001, (now - lastTickMs) / 1000));
    lastTickMs = now;
    simTime += dt;

    if (isPreview) {
      injectPreviewAudio(simTime);
    } else if (idleAudio) {
      // Gentle living breathing idle state when no music is playing
      var idleWave = 0.5 + 0.5 * Math.sin(simTime * 1.15);
      targetLevel = 0.14 + 0.08 * idleWave;
      targetBass = 0.16 + 0.10 * idleWave;
      targetMid = 0.12 + 0.06 * Math.cos(simTime * 0.8);
      targetTreble = 0.10;
      for (var b = 0; b < BAND_LEN; b++) {
        smoothBands[b] += ((0.12 + 0.08 * Math.sin(simTime * 1.3 + b * 0.5)) - smoothBands[b]) * 0.08;
      }
    }

    var sens = Math.max(0.35, Math.min(2.2, (cfg.sensitivity || 120) / 100));
    levelSmooth += (Math.min(1.3, targetLevel * sens) - levelSmooth) * 0.18;
    bassSmooth += (Math.min(1.4, targetBass * sens) - bassSmooth) * 0.22;
    midSmooth += (Math.min(1.3, targetMid * sens) - midSmooth) * 0.18;
    trebleSmooth += (Math.min(1.3, targetTreble * sens) - trebleSmooth) * 0.20;
    beatPulse *= Math.pow(0.05, dt);
    audioTime += dt * (0.45 + 1.15 * levelSmooth + 0.5 * beatPulse);
    if (cfg.rainbow || cfg.theme === 'Rainbow RGB') {
      rainbowHue = (rainbowHue + dt * (0.055 + 0.045 * levelSmooth)) % 1.0;
    }

    useLayout();
    var pal = stepSmoothPalette(dt);
    var turb = (cfg.turbulence || 80) / 100;
    var bloomGain = ((cfg.bloom || 85) / 100) * 0.68;
    var coreR = layoutNow === 'Horizon' ? 0.001 : 0.195 + 0.020 * bassSmooth + 0.014 * beatPulse;
    updateParticles(dt, coreR);

    for (var bi = 0; bi < BAND_LEN; bi++) {
      bandBytes[bi * 4] = Math.max(0, Math.min(255, Math.round(smoothBands[bi] * 255)));
    }
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, bandTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 16, 1, gl.RGBA, gl.UNSIGNED_BYTE, bandBytes);

    // Pass 1: Main HDR Plasma Scene
    gl.bindFramebuffer(gl.FRAMEBUFFER, rtMain.fbo);
    gl.viewport(0, 0, rtMain.w, rtMain.h);
    gl.useProgram(progMain);
    bindQuad(progMain);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, noiseTex);
    gl.uniform1i(uMain.noise, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, bandTex);
    gl.uniform1i(uMain.bandTex, 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, plasmaTex);
    gl.uniform1i(uMain.plasma, 2);
    gl.uniform2f(uMain.res, rtMain.w, rtMain.h);
    gl.uniform1f(uMain.time, simTime);
    gl.uniform1f(uMain.audioTime, audioTime);
    gl.uniform1f(uMain.level, levelSmooth);
    gl.uniform1f(uMain.bass, bassSmooth);
    gl.uniform1f(uMain.mid, midSmooth);
    gl.uniform1f(uMain.treble, trebleSmooth);
    gl.uniform1f(uMain.beat, beatPulse);
    gl.uniform1f(uMain.turb, turb);
    gl.uniform3fv(uMain.left, pal.left);
    gl.uniform3fv(uMain.right, pal.right);
    gl.uniform3fv(uMain.core, pal.core);
    gl.uniform3fv(uMain.ember, pal.ember);
    gl.uniform3fv(uMain.bg, pal.bg);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // Pass 1b: Fluent Stateful Particles (additive into rtMain before bloom)
    drawParticles(pal, coreR);

    // Pass 2: Horizontal Bloom
    gl.bindFramebuffer(gl.FRAMEBUFFER, rtBloomA.fbo);
    gl.viewport(0, 0, rtBloomA.w, rtBloomA.h);
    gl.useProgram(progBlur);
    bindQuad(progBlur);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, rtMain.tex);
    gl.uniform1i(uBlur.tex, 0);
    gl.uniform2f(uBlur.dir, 1.8 / rtBloomA.w, 0.0);
    gl.uniform1f(uBlur.threshold, 0.33);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // Pass 3: Vertical Bloom
    gl.bindFramebuffer(gl.FRAMEBUFFER, rtBloomB.fbo);
    gl.viewport(0, 0, rtBloomB.w, rtBloomB.h);
    gl.bindTexture(gl.TEXTURE_2D, rtBloomA.tex);
    gl.uniform2f(uBlur.dir, 0.0, 1.8 / rtBloomB.h);
    gl.uniform1f(uBlur.threshold, 0.0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    // Pass 4: Composite to Screen
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, cw, ch);
    gl.useProgram(progComp);
    bindQuad(progComp);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, rtMain.tex);
    gl.uniform1i(uComp.scene, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, rtBloomB.tex);
    gl.uniform1i(uComp.bloom, 1);
    gl.uniform1f(uComp.bloomGain, bloomGain);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    renderedCount++;
    scheduleNext(now, minInterval);
  }

  startLoop();
})();
