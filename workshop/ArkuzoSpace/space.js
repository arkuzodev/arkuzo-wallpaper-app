/* Arkuzo Space: Cinema-Grade Analytical Gravitational-Lensing Black Hole
   6-Octave Double-Warped Turbulent Plasma + Directional Backlit Nebula Cliffs
   + Gravitationally Lensed Multi-Magnitude Stars + Multi-Pass GPU Bloom */
(function () {
  'use strict';

  var glCanvas = document.getElementById('space-gl');
  var starCanvas = document.getElementById('space-stars');
  var fallbackEl = document.getElementById('space-fallback');
  if (!glCanvas || !starCanvas) return;

  var starCtx = starCanvas.getContext('2d');
  var TAU = Math.PI * 2;

  var THEMES = {
    'Singularity': {
      view: [0.40, 0.51, 0.21, 0.205], inc: 0.33,                // centre x and y, tilt, size; how far the disk is opened
      sky: 'milkyway', drift: [0.02, -0.06, 0.55, 0.42],          // photograph, shift, turn and brightness
      tintCore: [1.0, 1.0, 1.0],
      tintMid: [0.89, 0.92, 0.96],
      tintNeb: [0.84, 0.88, 0.94],
      fallback: 'radial-gradient(circle at 40% 51%, #000 0%, #000 18%, rgba(255,255,255,0.55) 19.5%, rgba(160,175,200,0.12) 32%, #000 58%)'
    },
    'Gargantua': {
      view: [0.50, 0.47, 0.055, 0.262], inc: 0.17,                // centre x and y, tilt, size; how far the disk is opened
      sky: 'milkyway', drift: [-0.10, 0.10, -0.45, 0.34],          // photograph, shift, turn and brightness
      tintCore: [1.0, 0.96, 0.88],
      tintMid: [1.0, 0.75, 0.44],
      tintNeb: [0.76, 0.62, 0.50],
      fallback: 'radial-gradient(circle at 40% 51%, #000 0%, #000 18%, rgba(255,210,150,0.55) 19.5%, rgba(180,110,60,0.12) 32%, #000 58%)'
    },
    'Cryo Rift': {
      view: [0.62, 0.55, -0.34, 0.165], inc: 0.46,                // centre x and y, tilt, size; how far the disk is opened
      sky: 'nebula', drift: [-0.10, 0.04, 0.0, 1.5],          // photograph, shift, turn and brightness
      tintCore: [0.95, 0.99, 1.0],
      tintMid: [0.58, 0.86, 1.0],
      tintNeb: [0.46, 0.72, 0.92],
      fallback: 'radial-gradient(circle at 40% 51%, #000 0%, #000 18%, rgba(150,220,255,0.55) 19.5%, rgba(60,120,180,0.12) 32%, #000 58%)'
    },
    'Abyssal Violet': {
      view: [0.45, 0.46, 0.46, 0.185], inc: 0.60,                // centre x and y, tilt, size; how far the disk is opened
      sky: 'nebula', drift: [0.12, 0.02, 2.7, 1.7],          // photograph, shift, turn and brightness
      tintCore: [0.98, 0.96, 1.0],
      tintMid: [0.80, 0.68, 1.0],
      tintNeb: [0.64, 0.52, 0.88],
      fallback: 'radial-gradient(circle at 40% 51%, #000 0%, #000 18%, rgba(205,175,255,0.55) 19.5%, rgba(110,75,180,0.12) 32%, #000 58%)'
    }
  };

  var diskTint = [1,1,1];
  var cfg = {
    theme: 'Singularity',
    stars: 75,
    nebula: 70,
    bloom: 72,
    turbulence: 75,
    speed: 50,
    fps: 60
  };
  var isPaused = false;
  var isIdle = false;
  var lastInteractionAt = performance.now();

  var activityTarget = 0;
  var activitySmooth = 0;
  var actRgbTarget = [1.0, 1.0, 1.0];
  var actRgbSmooth = [1.0, 1.0, 1.0];

  var mouseX = 0;
  var mouseY = 0;
  var camX = 0;
  var camY = 0;

  window.addEventListener('pointermove', function (e) {
    lastInteractionAt = performance.now();
    if (window.innerWidth > 0 && window.innerHeight > 0) {
      mouseX = (e.clientX / window.innerWidth - 0.5) * 2;
      mouseY = (e.clientY / window.innerHeight - 0.5) * 2;
    }
  }, { passive: true });

  // ---------- WebGL1 Multi-Pass Pipeline ----------
  var gl = null;
  var glReady = false;
  var quadBuf = null;
  var starBuf = null;
  var starCountGL = 0;
  var meteorBuf = null;
  var meteorVerts = new Float32Array(12 * 6 * 3);
  var noiseTex = null;
  var progs = {};
  var fbos = {};

  var QUAD_VS = [
    'attribute vec2 aPos;',
    'varying vec2 vUv;',
    'void main() {',
    '  vUv = aPos * 0.5 + 0.5;',
    '  gl_Position = vec4(aPos, 0.0, 1.0);',
    '}'
  ].join('\n');

  var SCENE_FS = [
    'precision highp float;',
    'varying vec2 vUv;',
    'uniform vec2 uRes;',
    'uniform float uTime;',
    'uniform float uNebula;',
    'uniform float uTurb;',
    'uniform float uStars;',
    'uniform float uAct;',
    'uniform vec2 uParallax;',
    'uniform vec3 uTintCore;',
    'uniform vec3 uTintMid;',
    'uniform vec3 uTintNeb;',
    'uniform vec3 uActCol;',
    'uniform sampler2D uNoise;',
    'uniform sampler2D uSky;',
    'uniform sampler2D uPlasma;',
    'uniform vec4 uView;',
    'uniform float uInc;',
    'uniform vec4 uDrift;',
    '',
    'float noise2(vec2 p) {',
    '  vec2 i = floor(p);',
    '  vec2 f = fract(p);',
    '  f = f * f * (3.0 - 2.0 * f);',
    '  return texture2D(uNoise, (i + f + 0.5) / 256.0).r;',
    '}',
    '',
    'vec2 noise2_rg(vec2 p) {',
    '  vec2 i = floor(p);',
    '  vec2 f = fract(p);',
    '  f = f * f * (3.0 - 2.0 * f);',
    '  return texture2D(uNoise, (i + f + 0.5) / 256.0).rg;',
    '}',
    '',
    'vec2 fbm3_2(vec2 p) {',
    '  vec2 v = vec2(0.0);',
    '  float a = 0.5;',
    '  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);',
    '  for (int i = 0; i < 3; i++) {',
    '    v += a * noise2_rg(p);',
    '    p = rot * p * 2.04 + vec2(17.3, 31.7);',
    '    a *= 0.5;',
    '  }',
    '  return v;',
    '}',
    '',
    'vec2 fbm4_2(vec2 p) {',
    '  vec2 v = vec2(0.0);',
    '  float a = 0.5;',
    '  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);',
    '  for (int i = 0; i < 4; i++) {',
    '    v += a * noise2_rg(p);',
    '    p = rot * p * 2.04 + vec2(17.3, 31.7);',
    '    a *= 0.5;',
    '  }',
    '  return v;',
    '}',
    '',
    'float fbm3(vec2 p) {',
    '  float v = 0.0;',
    '  float a = 0.5;',
    '  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);',
    '  for (int i = 0; i < 3; i++) {',
    '    v += a * noise2(p);',
    '    p = rot * p * 2.04 + vec2(17.3, 31.7);',
    '    a *= 0.5;',
    '  }',
    '  return v;',
    '}',
    '',
    'float hash21(vec2 p) {',
    '  p = fract(p * vec2(123.34, 456.21));',
    '  p += dot(p, p + 45.32);',
    '  return fract(p.x * p.y);',
    '}',
    '',
    'float fbm4(vec2 p) {',
    '  float v = 0.0;',
    '  float a = 0.5;',
    '  mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);',
    '  for (int i = 0; i < 4; i++) {',
    '    v += a * noise2(p);',
    '    p = rot * p * 2.04 + vec2(17.3, 31.7);',
    '    a *= 0.5;',
    '  }',
    '  return v;',
    '}',
    '',
    '// w = noise cells per pixel. Octaves finer than a pixel fade to their mean, or they draw line patterns.',
    'float ridged4(vec2 p, float w) {',
    '  float v = 0.0;',
    '  float a = 0.5;',
    '  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);',
    '  for (int i = 0; i < 4; i++) {',
    '    float n = 1.0 - abs(noise2(p) * 2.0 - 1.0);',
    '    v += a * mix(n * n, 0.40, smoothstep(0.22, 0.60, w));',
    '    p = rot * p * 2.10 + vec2(23.1, 11.9);',
    '    w *= 2.10;',
    '    a *= 0.5;',
    '  }',
    '  return v;',
    '}',
    '',
    'float starGrid(vec2 sp, float scale, float density, float size) {',
    '  vec2 cell = floor(sp * scale);',
    '  vec2 f = fract(sp * scale) - 0.5;',
    '  float h = hash21(cell);',
    '  if (h < 1.0 - density) return 0.0;',
    '  vec2 off = vec2(hash21(cell + 1.3), hash21(cell + 2.7)) - 0.5;',
    '  float d = length(f - off * 0.62);',
    '  float b = smoothstep(size, 0.0, d);',
    '  float tw = 0.82 + 0.18 * sin(uTime * (1.4 + h * 3.6) + h * 55.0);',
    '  return b * b * (0.75 + 1.7 * fract(h * 91.7)) * tw;',
    '}',
    '',
    'void main() {',
    '  float aspect = uRes.x / max(uRes.y, 1.0);',
    '  vec2 raw = vUv - uView.xy + uParallax * 0.010;',
    '  raw.x *= aspect;',
    '',
    '  float roll = uView.z;',
    '  float cr = cos(roll), sr = sin(roll);',
    '  vec2 p = vec2(cr * raw.x + sr * raw.y, -sr * raw.x + cr * raw.y);',
    '',
    '  float RS = uView.w;',
    '  float r2 = dot(p, p);',
    '  float r = sqrt(r2);',
    '  float px = 1.4 / max(uRes.y, 1.0);',
    '  float outside = smoothstep(RS - px * 1.2, RS + px * 1.2, r);',
    '',
    '  // =========================================================================',
    '  // LAYER 1: Pitch-black space + directional backlit nebula cliffs + lensed stars',
    '  // =========================================================================',
    '  vec3 col = vec3(0.0);',
    '',
    '  if (uNebula > 0.01 && outside > 0.001) {',
    '    // A photographed sky, bent around the hole and wrapped into a bright ring close to it',
    '    vec2 bent = raw * (1.0 - (RS * RS * 0.92) / (r2 + 0.012));',
    '    float cs = cos(uDrift.z), sn = sin(uDrift.z);',
    '    bent = vec2(cs * bent.x + sn * bent.y, -sn * bent.x + cs * bent.y) * vec2(0.50, 0.75) + 0.5 + uDrift.xy;',
    '    vec3 sky = texture2D(uSky, bent + uParallax * 0.004).rgb;',
    '    sky *= sky;',
    '    float edge = smoothstep(0.0, 0.10, bent.x) * smoothstep(1.0, 0.90, bent.x) * smoothstep(0.0, 0.10, bent.y) * smoothstep(1.0, 0.90, bent.y);',
    '    col += mix(sky, dot(sky, vec3(0.45, 0.35, 0.20)) * uTintNeb * 1.6, 0.62) * uNebula * edge * 1.9 * uDrift.w;',
    '  }',
    '',
    '  if (uStars > 0.01 && outside > 0.001) {',
    '    // Gravitationally lensed sky coordinates bending around the event horizon',
    '    vec2 starP = raw * (1.0 - (RS * RS * 0.92) / (r2 + 0.02));',
    '    float sFine = starGrid(starP, 195.0, 0.022 * uStars, 0.14);',
    '    float sBright = starGrid(starP + 0.37, 88.0, 0.010 * uStars, 0.16);',
    '    col += mix(uTintNeb, vec3(1.0), 0.78) * (sFine * 0.75 + sBright * 1.45);',
    '  }',
    '',
    '  // =========================================================================',
    '  // LAYER 2: Upper Gravitationally-Lensed Arch (6-Octave Double-Warped Flow)',
    '  // =========================================================================',
    '  if (outside > 0.001) {',
    '    float rs2 = RS * RS;',
    '    float uFlow = p.x * (1.0 + rs2 / max(r2, 1e-4));',
    '    float vFlow = p.y * (1.0 - rs2 / max(r2, 1e-4));',
    '',
    '    float archMask = smoothstep(-0.07, 0.02, vFlow);',
    '    float vPos = max(0.0, vFlow + 0.014);',
    '    float archWidth = 0.165 + 0.09 * smoothstep(0.16, 0.68, abs(uFlow));',
    '    float archEnv = exp(-pow(vPos / archWidth, 1.55)) * exp(-pow(abs(uFlow) / 1.18, 2.2));',
    '',
    '    if (archMask * archEnv > 0.002) {',
    '      float tFlow = uTime * 0.55;',
    '      vec2 wIn = vec2(uFlow * 2.1 - tFlow * 0.55, vPos * 10.0 + uTime * 0.16);',
    '      vec2 w1 = fbm4_2(wIn);',
    '      vec2 warp = w1 * (0.40 + 0.85 * uTurb);',
    '',
    '      float th1 = ridged4(vec2(vPos * 34.0 + warp.y * 1.35, uFlow * 1.35 - tFlow), 34.0 * px);',
    '      float th2 = ridged4(vec2(vPos * 74.0 + warp.y * 2.15, uFlow * 2.25 - tFlow * 1.35), 74.0 * px);',
    '      float eddy = fbm4(vec2(uFlow * 3.4 - tFlow * 0.85 + warp.x * 0.9, vPos * 14.5 + warp.y));',
    '',
    '      float threads = pow(clamp(th1 * 0.50 + th2 * 0.38 + eddy * 0.24, 0.0, 1.35), 1.95);',
    '      // Razor-crisp photon-sphere edge hugging r = RS directly',
    '      float rimHug = exp(-pow(vPos / 0.018, 2.0)) * smoothstep(0.68, 0.12, abs(uFlow) * 0.65);',
    '      // Away from the hole the bright edge breaks up into gas instead of a white bar',
    '      rimHug *= mix(0.10 + 0.85 * threads, 1.0, smoothstep(1.75 * RS, 1.02 * RS, r));',
    '      float archDust = smoothstep(0.42, 0.80, fbm4(vec2(vPos * 19.0 + warp.y, uFlow * 2.1 - tFlow * 0.5)));',
    '',
    '      float archLum = (threads * 1.22 * (1.0 - archDust * 0.60) + rimHug * (1.45 + 0.65 * threads)) * archMask * archEnv;',
    '      col += mix(uTintMid, uTintCore, clamp(rimHug + threads * 0.65, 0.0, 1.0)) * archLum * (1.0 + 0.15 * uAct);',
    '    }',
    '  }',
    '',
    '  // =========================================================================',
    '  // LAYER 3: Pure Pitch-Black Event Horizon Sphere (NO inner circle)',
    '  // =========================================================================',
    '  col *= outside;',
    '',
    '  // =========================================================================',
    '  // LAYER 4: Seamless Sweeping Foreground Spiral Disk (Guarded 144Hz Fast Path)',
    '  // =========================================================================',
    '  float inc = uInc;',
    '  vec2 dp = vec2(p.x, (p.y + 0.14 * RS) / inc);',
    '  float rd = length(dp);',
    '  float dThreads = 0.5;',
    '',
    '  float frontMask = smoothstep(0.30 * RS, -0.18 * RS, dp.y);',
    '  float outerFade = exp(-pow(max(0.0, rd - RS * 1.15) / (RS * 2.20), 1.48));',
    '',
    '  if (frontMask * outerFade > 0.002 && rd > RS * 0.78) {',
    '    float phi = atan(dp.y, dp.x);',
    '    float omega = 0.78 * pow(RS / max(rd, RS), 1.25);',
    '    float wind = 5.2 * log(max(rd / RS, 0.2));',
    '    float sp = phi - uTime * 0.40 + wind;            // the wide spiral turns as one, or it would be wound up to noise within minutes',
    '    float wpx = px * (abs(dp.y) / inc + abs(dp.x)) / max(rd, 0.001);',
    '    vec2 sc = vec2(cos(sp), sin(sp));',
    '    vec2 sc2 = vec2(cos(sp * 2.0 - 0.8), sin(sp * 2.0 - 0.8));',
    '',
    '    vec2 wIn = sc * (1.25 + rd * 2.6) + vec2(rd * 4.5, -uTime * 0.16);',
    '    vec2 dWarp = fbm4_2(wIn) * (0.48 + 0.98 * uTurb);',
    '',
    '    float f1 = ridged4(vec2(rd * 26.0 + dWarp.x * 1.25, sc.x * 1.8 + sc.y * 1.8 + dWarp.y * 0.75), 26.0 * wpx);',
    '    float f2 = ridged4(vec2(rd * 62.0 + dWarp.y * 1.9, sc2.x * 2.2 - sc2.y * 2.2 + dWarp.x * 0.95), 62.0 * wpx);',
    '    float f3 = fbm4(sc * (2.5 + rd * 3.4) + dWarp * 1.4);',
    '    dThreads = pow(clamp(f1 * 0.48 + f2 * 0.38 + f3 * 0.24, 0.0, 1.35), 2.05);',
    '',
    '    // Glowing plasma sheared by the true orbital speed: two copies take turns, so it never winds up',
    '    float plasma = 0.0;',
    '    for (int i = 0; i < 2; i++) {',
    '      float k = fract(uTime * 0.055 + float(i) * 0.5);',
    '      float a = phi - (k - 0.5) * 18.0 * omega + wind * 0.62 + float(i) * 2.4;',
    '      vec2 at = vec2(cos(a), sin(a)) * rd * 2.3 + dWarp * 0.045;',
    '      plasma += texture2D(uPlasma, at).r * (1.0 - abs(2.0 * k - 1.0));',
    '    }',
    '    dThreads *= 0.62 + 1.15 * plasma;',
    '',
    '    float innerCut = smoothstep(RS * 0.96, RS * 1.48, rd + (f3 - 0.5) * 0.18 * RS);',
    '    float diskEnv = frontMask * innerCut * outerFade;',
    '',
    '    if (diskEnv > 0.002) {',
    '      float dustN = fbm4(vec2(rd * 16.0 - dWarp.x * 1.15, sc.x * 1.8 + dWarp.y * 1.25));',
    '      float dustLane = smoothstep(0.36, 0.76, dustN);',
    '      float occ = clamp((dustLane * 0.90 + dThreads * 0.68) * diskEnv * 1.38, 0.0, 0.98);',
    '',
    '      float innerRim = exp(-pow((rd - RS * 1.16) / (RS * 0.28), 2.0));',
    '      float tangentBeam = 1.0 + 0.45 * exp(-pow((abs(p.x) - RS * 1.04) / (RS * 0.30), 2.0)) * smoothstep(0.15 * RS, -0.35 * RS, p.y);',
    '      float lum = (dThreads * (0.95 + 0.95 * innerRim) * tangentBeam + innerRim * (0.10 + 0.55 * plasma) * (0.3 + 0.7 * dThreads)) * diskEnv * (1.0 - dustLane * 0.65);',
    '      vec3 diskCol = mix(uTintMid, uTintCore, clamp(innerRim * 0.85 + dThreads * 0.70, 0.0, 1.0)) * lum * 1.32;',
    '',
    '      col = col * (1.0 - occ) + diskCol;',
    '    }',
    '  }',
    '',
    '  // =========================================================================',
    '  // LAYER 5: Tight Sculpted Upper Corona & Subtle Anamorphic Equator Glint',
    '  // =========================================================================',
    '  if (outside > 0.001) {',
    '    // Upper rim corona only (no double glowing ring beneath foreground disk)',
    '    float rimGlow = exp(-pow((r - RS) / (0.028 * RS), 2.0)) * smoothstep(-0.18 * RS, 0.25 * RS, p.y);',
    '    // Filament-modulated shoulder intensity along the tight inner tangent',
    '    float shoulderL = exp(-dot((p - vec2(-1.04 * RS, -0.05 * RS)) * vec2(1.1, 0.8), (p - vec2(-1.04 * RS, -0.05 * RS)) * vec2(1.1, 0.8)) / (0.045 * RS * RS));',
    '    float shoulderR = exp(-dot((p - vec2(1.03 * RS, -0.20 * RS)) * vec2(1.1, 0.8), (p - vec2(1.03 * RS, -0.20 * RS)) * vec2(1.1, 0.8)) / (0.060 * RS * RS));',
    '    float texMod = 0.25 + 0.95 * dThreads;',
    '    // Whisper-subtle horizontal anamorphic glint along tilted disk equator',
    '    float anamorphic = exp(-abs(p.y) * 28.0) * exp(-abs(p.x) * 2.8) * 0.16;',
    '    float flares = (rimGlow * 0.72 + (shoulderL * 0.34 + shoulderR * 0.46) * texMod + anamorphic) * outside * (1.0 + 0.20 * uAct);',
    '    col += mix(uTintCore, uActCol, 0.10 * uAct) * flares;',
    '  }',
    '',
    '  vec3 hdr = col / (1.0 + col * 0.24);',
    '  gl_FragColor = vec4(clamp(hdr, 0.0, 1.0), 1.0);',
    '}'
  ].join('\n');

  var BRIGHT_FS = [
    'precision mediump float;',
    'varying vec2 vUv;',
    'uniform sampler2D uTex;',
    'void main() {',
    '  vec3 c = texture2D(uTex, vUv).rgb;',
    '  float lum = dot(c, vec3(0.299, 0.587, 0.114));',
    '  float knee = smoothstep(0.45, 0.98, lum);',
    '  gl_FragColor = vec4(c * knee, 1.0);',
    '}'
  ].join('\n');

  var BLUR_FS = [
    'precision mediump float;',
    'varying vec2 vUv;',
    'uniform sampler2D uTex;',
    'uniform vec2 uDir;',
    'void main() {',
    '  vec3 sum = texture2D(uTex, vUv).rgb * 0.227027;',
    '  sum += texture2D(uTex, vUv + uDir * 1.384615).rgb * 0.316216;',
    '  sum += texture2D(uTex, vUv - uDir * 1.384615).rgb * 0.316216;',
    '  sum += texture2D(uTex, vUv + uDir * 3.230769).rgb * 0.070270;',
    '  sum += texture2D(uTex, vUv - uDir * 3.230769).rgb * 0.070270;',
    '  gl_FragColor = vec4(sum, 1.0);',
    '}'
  ].join('\n');

  var COMP_FS = [
    'precision mediump float;',
    'varying vec2 vUv;',
    'uniform sampler2D uScene;',
    'uniform sampler2D uBloom1;',
    'uniform sampler2D uBloom2;',
    'uniform float uBloom;',
    'uniform float uTime;',
    '',
    'float hash21(vec2 p) {',
    '  p = fract(p * vec2(123.34, 456.21));',
    '  p += dot(p, p + 45.32);',
    '  return fract(p.x * p.y);',
    '}',
    '',
    'vec3 aces(vec3 x) {',
    '  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);',
    '}',
    '',
    'void main() {',
    '  vec3 base = texture2D(uScene, vUv).rgb;',
    '  base = base / max(vec3(0.08), 1.0 - base * 0.24);',
    '  vec3 b1 = texture2D(uBloom1, vUv).rgb;',
    '  vec3 b2 = texture2D(uBloom2, vUv).rgb;',
    '  vec3 col = base + (b1 * 0.68 + b2 * 0.85) * (uBloom * 1.05);',
    '',
    '  col = aces(col * 1.12);',
    '  col = pow(col, vec3(1.08));',
    '',
    '  vec2 d = vUv - 0.5;',
    '  float vig = smoothstep(0.92, 0.22, length(d));',
    '  col *= mix(0.78, 1.0, vig);',
    '',
    '  float dither = (hash21(gl_FragCoord.xy + fract(uTime) * 19.0) - 0.5) / 255.0;',
    '  gl_FragColor = vec4(clamp(col + dither, 0.0, 1.0), 1.0);',
    '}'
  ].join('\n');

  var STAR_VS = [
    'attribute vec2 aStarPos;',
    'attribute vec4 aStarMeta;',
    'attribute float aBright;',
    'uniform vec2 uRes;',
    'uniform vec2 uParallax;',
    'uniform float uTime;',
    'uniform vec3 uHole;',
    'varying float vAlpha;',
    'varying float vBright;',
    'varying float vSizePx;',
    'void main() {',
    '  float sx = aStarPos.x * uRes.x + uParallax.x * 4.0;',
    '  float sy = aStarPos.y * uRes.y - uParallax.y * 4.0;',
    '  float bhX = uRes.x * uHole.x;',
    '  float bhY = uRes.y * uHole.y;',
    '  float maskR = uRes.y * uHole.z;',
    '  float distBH = length(vec2(sx - bhX, sy - bhY));',
    '  float edgeFade = clamp((distBH - maskR) / (maskR * 0.45), 0.0, 1.0);',
    '  float tw = 0.72 + 0.28 * sin(uTime * aStarMeta.w + aStarMeta.z);',
    '  vAlpha = (distBH < maskR) ? 0.0 : (aStarMeta.y * tw * edgeFade);',
    '  vBright = aBright;',
    '  float pt = aBright > 0.5 ? (aStarMeta.x * 8.4) : (aStarMeta.x * 2.6 + 1.5);',
    '  vSizePx = pt;',
    '  gl_PointSize = pt;',
    '  gl_Position = vec4((sx / uRes.x) * 2.0 - 1.0, 1.0 - (sy / uRes.y) * 2.0, 0.0, 1.0);',
    '}'
  ].join('\n');

  var STAR_FS = [
    'precision mediump float;',
    'varying float vAlpha;',
    'varying float vBright;',
    'varying float vSizePx;',
    'void main() {',
    '  if (vAlpha < 0.02) discard;',
    '  float d = length(gl_PointCoord - 0.5) * vSizePx;',
    '  float r = vBright > 0.5 ? (vSizePx / 8.4) : ((vSizePx - 1.5) / 2.6);',
    '  float core = smoothstep(r + 0.55, max(0.0, r - 0.35), d);',
    '  float halo = vBright > 0.5 ? (exp(-pow(d / max(r * 2.2, 1.0), 2.0)) * 0.32) : 0.0;',
    '  float a = clamp(core + halo, 0.0, 1.0) * vAlpha;',
    '  gl_FragColor = vec4(0.96, 0.97, 1.0, a);',
    '}'
  ].join('\n');

  var METEOR_VS = [
    'attribute vec2 aPos;',
    'attribute float aAlong;',
    'uniform vec2 uRes;',
    'varying float vAlong;',
    'void main() {',
    '  vAlong = aAlong;',
    '  gl_Position = vec4((aPos.x / uRes.x) * 2.0 - 1.0, 1.0 - (aPos.y / uRes.y) * 2.0, 0.0, 1.0);',
    '}'
  ].join('\n');

  var METEOR_FS = [
    'precision mediump float;',
    'varying float vAlong;',
    'void main() {',
    '  gl_FragColor = vec4(1.0, 1.0, 1.0, clamp(vAlong, 0.0, 1.0));',
    '}'
  ].join('\n');

  function createNoiseTexture() {
    var data = new Uint8Array(256 * 256 * 4);
    var s = 0x12345678;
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
  }

  // A photograph on the active texture unit; black until it has arrived.
  function picture(name, wrap) {
    var tex = gl.createTexture();
    var unit = gl.getParameter(gl.ACTIVE_TEXTURE);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array(3));
    var image = new Image();
    image.onload = function () {
      if (!gl.isTexture(tex)) return;                 // another scene was picked meanwhile
      gl.activeTexture(unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
      if (isPaused) drawGL(simTime);
    };
    image.src = name + '.webp';
    return tex;
  }
  var skyTex = null;
  var skyName = '';
  function showSky(name) {
    gl.activeTexture(gl.TEXTURE4);
    if (name !== skyName) {
      if (skyTex) gl.deleteTexture(skyTex);
      skyTex = picture(name, gl.CLAMP_TO_EDGE);
      skyName = name;
    }
  }

  function compileShader(type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      gl.deleteShader(s);
      return null;
    }
    return s;
  }

  function linkProgram(vsSrc, fsSrc, uniformNames) {
    var vs = compileShader(gl.VERTEX_SHADER, vsSrc);
    var fs = compileShader(gl.FRAGMENT_SHADER, fsSrc);
    if (!vs || !fs) return null;
    var p = gl.createProgram();
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return null;
    var loc = gl.getAttribLocation(p, 'aPos');
    var uni = {};
    uniformNames.forEach(function (n) { uni[n] = gl.getUniformLocation(p, n); });
    return { prog: p, aPos: loc, u: uni };
  }

  function createFBO(w, h) {
    var tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);

    var fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    var ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!ok) return null;
    return { fb: fb, tex: tex, w: w, h: h };
  }

  function resizeFBO(fbo, w, h) {
    if (!fbo || (fbo.w === w && fbo.h === h)) return;
    fbo.w = w;
    fbo.h = h;
    gl.bindTexture(gl.TEXTURE_2D, fbo.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  }

  function initWebGL() {
    try {
      gl = glCanvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'default' }) ||
           glCanvas.getContext('experimental-webgl', { alpha: false, antialias: false, depth: false, stencil: false });
      if (!gl) return false;

      quadBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

      progs.scene = linkProgram(QUAD_VS, SCENE_FS, ['uRes', 'uTime', 'uNebula', 'uTurb', 'uStars', 'uAct', 'uParallax', 'uTintCore', 'uTintMid', 'uTintNeb', 'uActCol', 'uNoise', 'uSky', 'uPlasma', 'uView', 'uInc', 'uDrift']);
      progs.bright = linkProgram(QUAD_VS, BRIGHT_FS, ['uTex']);
      progs.blur = linkProgram(QUAD_VS, BLUR_FS, ['uTex', 'uDir']);
      progs.comp = linkProgram(QUAD_VS, COMP_FS, ['uScene', 'uBloom1', 'uBloom2', 'uBloom', 'uTime']);
      progs.stars = linkProgram(STAR_VS, STAR_FS, ['uRes', 'uParallax', 'uTime', 'uHole']);
      progs.meteor = linkProgram(METEOR_VS, METEOR_FS, ['uRes']);
      if (!progs.scene || !progs.bright || !progs.blur || !progs.comp || !progs.stars || !progs.meteor) return false;

      progs.stars.aStarPos = gl.getAttribLocation(progs.stars.prog, 'aStarPos');
      progs.stars.aStarMeta = gl.getAttribLocation(progs.stars.prog, 'aStarMeta');
      progs.stars.aBright = gl.getAttribLocation(progs.stars.prog, 'aBright');
      progs.meteor.aAlong = gl.getAttribLocation(progs.meteor.prog, 'aAlong');

      noiseTex = createNoiseTexture();
      gl.activeTexture(gl.TEXTURE5); picture('plasma', gl.REPEAT);
      gl.activeTexture(gl.TEXTURE0);
      starBuf = gl.createBuffer();
      meteorBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, meteorBuf);
      gl.bufferData(gl.ARRAY_BUFFER, meteorVerts.byteLength, gl.DYNAMIC_DRAW);

      fbos.scene = createFBO(640, 360);
      fbos.halfA = createFBO(320, 180);
      fbos.halfB = createFBO(320, 180);
      fbos.qtrA = createFBO(160, 90);
      fbos.qtrB = createFBO(160, 90);
      if (!fbos.scene || !fbos.halfA || !fbos.halfB || !fbos.qtrA || !fbos.qtrB) return false;

      return true;
    } catch (e) {
      return false;
    }
  }

  glReady = initWebGL();
  glCanvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); isPaused = true; });
  glCanvas.addEventListener('webglcontextrestored', function () { location.reload(); });
  if (glReady) {
    glCanvas.style.display = 'block';
    if (fallbackEl) fallbackEl.style.display = 'none';
  } else {
    glCanvas.style.display = 'none';
    if (fallbackEl) fallbackEl.style.display = 'block';
  }

  // ---------- 2D Crisp Pinpoint Micro-Stars & Occasional Shooting Stars ----------
  var stars = [];
  var meteors = [];
  var nextMeteorAt = 9 + Math.random() * 12;

  function buildStars() {
    var count = Math.round(140 + (cfg.stars / 100) * 280);
    stars = [];
    for (var i = 0; i < count; i++) {
      var bright = i < 22;
      stars.push({
        x: Math.random(),
        y: Math.random(),
        r: bright ? 1.15 + Math.random() * 0.65 : 0.45 + Math.random() * 0.55,
        bright: bright,
        alpha: bright ? 0.90 : 0.30 + Math.random() * 0.50,
        phase: Math.random() * TAU,
        twinkle: 0.8 + Math.random() * 1.8
      });
    }
    if (glReady && starBuf) {
      var arr = new Float32Array(stars.length * 7);
      var ptr = 0;
      for (var k = 0; k < stars.length; k++) {
        var st = stars[k];
        arr[ptr++] = st.x;
        arr[ptr++] = st.y;
        arr[ptr++] = st.r;
        arr[ptr++] = st.alpha;
        arr[ptr++] = st.phase;
        arr[ptr++] = st.twinkle;
        arr[ptr++] = st.bright ? 1.0 : 0.0;
      }
      starCountGL = stars.length;
      gl.bindBuffer(gl.ARRAY_BUFFER, starBuf);
      gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
    }
  }
  buildStars();

  var width = 0;
  var height = 0;

  // Pre-baked 32x32 glow sprite so drawStars never allocates radial gradients per frame
  var glowSprite = document.createElement('canvas');
  glowSprite.width = 32;
  glowSprite.height = 32;
  (function () {
    var gctx = glowSprite.getContext('2d');
    var g = gctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.32, 'rgba(220,232,255,0.28)');
    g.addColorStop(1, 'rgba(220,232,255,0)');
    gctx.fillStyle = g;
    gctx.fillRect(0, 0, 32, 32);
  })();

  function resize() {
    width = window.innerWidth || 1920;
    height = window.innerHeight || 1080;

    if (glReady) {
      starCanvas.width = 1;
      starCanvas.height = 1;
      starCanvas.style.display = 'none';

      var glDpr = 1.0;
      var gw = Math.max(320, Math.round(width * glDpr));
      var gh = Math.max(180, Math.round(height * glDpr));
      glCanvas.width = gw;
      glCanvas.height = gh;

      var sceneScale = 0.72;
      var sw = Math.max(320, Math.round(gw * sceneScale));
      var sh = Math.max(180, Math.round(gh * sceneScale));
      resizeFBO(fbos.scene, sw, sh);
      resizeFBO(fbos.halfA, Math.max(160, sw >> 1), Math.max(90, sh >> 1));
      resizeFBO(fbos.halfB, Math.max(160, sw >> 1), Math.max(90, sh >> 1));
      resizeFBO(fbos.qtrA, Math.max(80, sw >> 2), Math.max(45, sh >> 2));
      resizeFBO(fbos.qtrB, Math.max(80, sw >> 2), Math.max(45, sh >> 2));
    } else {
      starCanvas.style.display = 'block';
      starCanvas.width = Math.round(width);
      starCanvas.height = Math.round(height);
      starCtx.setTransform(1, 0, 0, 1, 0, 0);
    }
  }
  resize();
  window.addEventListener('resize', resize);

  function spawnMeteor() {
    var fromRight = Math.random() > 0.4;
    var sx = (fromRight ? 0.55 + Math.random() * 0.4 : 0.05 + Math.random() * 0.35) * width;
    var sy = (0.04 + Math.random() * 0.32) * height;
    var angle = (fromRight ? Math.PI * 0.78 : Math.PI * 0.22) + (Math.random() - 0.5) * 0.16;
    var speed = 820 + Math.random() * 380;
    meteors.push({
      x: sx, y: sy,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: 0,
      maxLife: 0.55 + Math.random() * 0.35,
      len: 85 + Math.random() * 65
    });
  }

  function drawStars(simTime, dt) {
    starCtx.clearRect(0, 0, width, height);
    var bhX = width * 0.40;
    var bhY = height * 0.49;
    var maskR = height * 0.215;

    for (var i = 0; i < stars.length; i++) {
      var s = stars[i];
      var sx = s.x * width + camX * 4;
      var sy = s.y * height + camY * 4;
      var distBH = Math.hypot(sx - bhX, sy - bhY);
      if (distBH < maskR) continue;
      var edgeFade = Math.min(1, (distBH - maskR) / (maskR * 0.45));

      var tw = 0.72 + 0.28 * Math.sin(simTime * s.twinkle + s.phase);
      var a = s.alpha * tw * edgeFade;
      if (a < 0.02) continue;

      if (s.bright) {
        var gr = s.r * 4.2;
        starCtx.globalAlpha = a;
        starCtx.drawImage(glowSprite, sx - gr, sy - gr, gr * 2, gr * 2);
        starCtx.globalAlpha = 1;
      }

      starCtx.fillStyle = 'rgba(245,248,255,' + a + ')';
      starCtx.beginPath();
      starCtx.arc(sx, sy, s.r, 0, TAU);
      starCtx.fill();
    }

    if (simTime >= nextMeteorAt && cfg.speed > 0) {
      spawnMeteor();
      nextMeteorAt = simTime + 8 + Math.random() * 10;
    }

    for (var j = meteors.length - 1; j >= 0; j--) {
      var m = meteors[j];
      m.life += dt;
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      var p = m.life / m.maxLife;
      if (p >= 1) { meteors.splice(j, 1); continue; }
      var fade = Math.sin(p * Math.PI);
      var mag = Math.hypot(m.vx, m.vy) || 1;
      var tx = m.x - (m.vx / mag) * m.len * (0.5 + 0.5 * fade);
      var ty = m.y - (m.vy / mag) * m.len * (0.5 + 0.5 * fade);
      var grad = starCtx.createLinearGradient(m.x, m.y, tx, ty);
      grad.addColorStop(0, 'rgba(255,255,255,' + (0.85 * fade) + ')');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      starCtx.strokeStyle = grad;
      starCtx.lineWidth = 1.3;
      starCtx.beginPath();
      starCtx.moveTo(m.x, m.y);
      starCtx.lineTo(tx, ty);
      starCtx.stroke();
    }
  }

  function bindQuad(progObj) {
    gl.useProgram(progObj.prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.enableVertexAttribArray(progObj.aPos);
    gl.vertexAttribPointer(progObj.aPos, 2, gl.FLOAT, false, 0, 0);
  }

  function stepMeteors(simTime, dt) {
    if (simTime >= nextMeteorAt && cfg.speed > 0 && meteors.length < 12) {
      spawnMeteor();
      nextMeteorAt = simTime + 8 + Math.random() * 10;
    }
    for (var j = meteors.length - 1; j >= 0; j--) {
      var m = meteors[j];
      m.life += dt;
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      if (m.life >= m.maxLife) { meteors.splice(j, 1); }
    }
  }

  function drawGL(simTime) {
    if (!glReady) return;
    var pal = THEMES[cfg.theme] || THEMES['Singularity'];
    var bloomAmt = Math.max(0, Math.min(1, cfg.bloom / 100));

    gl.bindFramebuffer(gl.FRAMEBUFFER, fbos.scene.fb);
    gl.viewport(0, 0, fbos.scene.w, fbos.scene.h);
    bindQuad(progs.scene);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, noiseTex);
    gl.uniform1i(progs.scene.u.uNoise, 3);
    showSky(pal.sky);
    gl.uniform1i(progs.scene.u.uSky, 4);
    gl.uniform1i(progs.scene.u.uPlasma, 5);
    gl.uniform4fv(progs.scene.u.uView, pal.view);
    gl.uniform1f(progs.scene.u.uInc, pal.inc);
    gl.uniform4fv(progs.scene.u.uDrift, pal.drift);
    gl.uniform2f(progs.scene.u.uRes, fbos.scene.w, fbos.scene.h);
    gl.uniform1f(progs.scene.u.uTime, simTime);
    gl.uniform1f(progs.scene.u.uNebula, Math.max(0, Math.min(1, cfg.nebula / 100)));
    gl.uniform1f(progs.scene.u.uTurb, Math.max(0, Math.min(1, cfg.turbulence / 100)));
    gl.uniform1f(progs.scene.u.uStars, Math.max(0, Math.min(1, cfg.stars / 100)));
    gl.uniform1f(progs.scene.u.uAct, activitySmooth);
    gl.uniform2f(progs.scene.u.uParallax, camX, -camY);
    gl.uniform3fv(progs.scene.u.uTintCore, pal.tintCore);
    gl.uniform3f(progs.scene.u.uTintMid, pal.tintMid[0] * diskTint[0],
      pal.tintMid[1] * diskTint[1], pal.tintMid[2] * diskTint[2]);
    gl.uniform3fv(progs.scene.u.uTintNeb, pal.tintNeb);
    gl.uniform3fv(progs.scene.u.uActCol, actRgbSmooth);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    if (bloomAmt > 0.005) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbos.halfA.fb);
      gl.viewport(0, 0, fbos.halfA.w, fbos.halfA.h);
      bindQuad(progs.bright);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, fbos.scene.tex);
      gl.uniform1i(progs.bright.u.uTex, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      bindQuad(progs.blur);
      gl.uniform1i(progs.blur.u.uTex, 0);

      gl.bindFramebuffer(gl.FRAMEBUFFER, fbos.halfB.fb);
      gl.bindTexture(gl.TEXTURE_2D, fbos.halfA.tex);
      gl.uniform2f(progs.blur.u.uDir, 1.35 / fbos.halfA.w, 0.0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.bindFramebuffer(gl.FRAMEBUFFER, fbos.halfA.fb);
      gl.bindTexture(gl.TEXTURE_2D, fbos.halfB.tex);
      gl.uniform2f(progs.blur.u.uDir, 0.0, 1.35 / fbos.halfA.h);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.viewport(0, 0, fbos.qtrA.w, fbos.qtrA.h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbos.qtrB.fb);
      gl.bindTexture(gl.TEXTURE_2D, fbos.halfA.tex);
      gl.uniform2f(progs.blur.u.uDir, 1.85 / fbos.qtrA.w, 0.0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      gl.bindFramebuffer(gl.FRAMEBUFFER, fbos.qtrA.fb);
      gl.bindTexture(gl.TEXTURE_2D, fbos.qtrB.tex);
      gl.uniform2f(progs.blur.u.uDir, 0.0, 1.85 / fbos.qtrA.h);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, glCanvas.width, glCanvas.height);
    bindQuad(progs.comp);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, fbos.scene.tex);
    gl.uniform1i(progs.comp.u.uScene, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, fbos.halfA.tex);
    gl.uniform1i(progs.comp.u.uBloom1, 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, fbos.qtrA.tex);
    gl.uniform1i(progs.comp.u.uBloom2, 2);

    gl.uniform1f(progs.comp.u.uBloom, bloomAmt);
    gl.uniform1f(progs.comp.u.uTime, simTime);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    if (starCountGL > 0 && starBuf) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.useProgram(progs.stars.prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, starBuf);
      gl.enableVertexAttribArray(progs.stars.aStarPos);
      gl.vertexAttribPointer(progs.stars.aStarPos, 2, gl.FLOAT, false, 28, 0);
      gl.enableVertexAttribArray(progs.stars.aStarMeta);
      gl.vertexAttribPointer(progs.stars.aStarMeta, 4, gl.FLOAT, false, 28, 8);
      gl.enableVertexAttribArray(progs.stars.aBright);
      gl.vertexAttribPointer(progs.stars.aBright, 1, gl.FLOAT, false, 28, 24);
      gl.uniform2f(progs.stars.u.uRes, glCanvas.width, glCanvas.height);
      gl.uniform2f(progs.stars.u.uParallax, camX, -camY);
      gl.uniform3f(progs.stars.u.uHole, pal.view[0], 1 - pal.view[1], pal.view[3] * 1.05);
      gl.uniform1f(progs.stars.u.uTime, simTime);
      gl.drawArrays(gl.POINTS, 0, starCountGL);
      gl.disableVertexAttribArray(progs.stars.aStarPos);
      gl.disableVertexAttribArray(progs.stars.aStarMeta);
      gl.disableVertexAttribArray(progs.stars.aBright);

      if (meteors.length > 0 && meteorBuf) {
        var mPtr = 0;
        var mCount = 0;
        for (var j = 0; j < meteors.length && mCount < 12; j++) {
          var m = meteors[j];
          var p = m.life / m.maxLife;
          if (p >= 1) continue;
          var fade = Math.sin(p * Math.PI) * 0.85;
          var mag = Math.hypot(m.vx, m.vy) || 1;
          var dx = m.vx / mag;
          var dy = m.vy / mag;
          var tx = m.x - dx * m.len * (0.5 + 0.5 * (fade / 0.85));
          var ty = m.y - dy * m.len * (0.5 + 0.5 * (fade / 0.85));
          var nx = -dy * 0.75;
          var ny = dx * 0.75;
          meteorVerts[mPtr++] = tx - nx; meteorVerts[mPtr++] = ty - ny; meteorVerts[mPtr++] = 0;
          meteorVerts[mPtr++] = m.x - nx; meteorVerts[mPtr++] = m.y - ny; meteorVerts[mPtr++] = fade;
          meteorVerts[mPtr++] = m.x + nx; meteorVerts[mPtr++] = m.y + ny; meteorVerts[mPtr++] = fade;
          meteorVerts[mPtr++] = tx - nx; meteorVerts[mPtr++] = ty - ny; meteorVerts[mPtr++] = 0;
          meteorVerts[mPtr++] = m.x + nx; meteorVerts[mPtr++] = m.y + ny; meteorVerts[mPtr++] = fade;
          meteorVerts[mPtr++] = tx + nx; meteorVerts[mPtr++] = ty + ny; meteorVerts[mPtr++] = 0;
          mCount++;
        }
        if (mCount > 0) {
          gl.useProgram(progs.meteor.prog);
          gl.bindBuffer(gl.ARRAY_BUFFER, meteorBuf);
          gl.bufferSubData(gl.ARRAY_BUFFER, 0, meteorVerts.subarray(0, mPtr));
          gl.enableVertexAttribArray(progs.meteor.aPos);
          gl.vertexAttribPointer(progs.meteor.aPos, 2, gl.FLOAT, false, 12, 0);
          gl.enableVertexAttribArray(progs.meteor.aAlong);
          gl.vertexAttribPointer(progs.meteor.aAlong, 1, gl.FLOAT, false, 12, 8);
          gl.uniform2f(progs.meteor.u.uRes, glCanvas.width, glCanvas.height);
          gl.drawArrays(gl.TRIANGLES, 0, mCount * 6);
          gl.disableVertexAttribArray(progs.meteor.aAlong);
        }
      }
      gl.disable(gl.BLEND);
    }
  }

  var simTime = 0;
  var lastFrame = 0;
  var lastStarFrame = 0;
  var rafId = 0;
  var timerId = 0;

  var deadline = 0;
  function scheduleNext(now, minStep) {
    if (isPaused || document.hidden) return;
    deadline = Math.max(now, (deadline || now) + minStep);
    timerId = setTimeout(function () {
      timerId = 0;
      if (!isPaused && !document.hidden && !rafId) rafId = requestAnimationFrame(frame);
    }, Math.max(0, deadline - performance.now() - 4));
  }

  function frame(now) {
    rafId = 0;
    if (isPaused || document.hidden) return;
    var targetFps = Math.max(15, Math.min(240, cfg.fps || 60));
    var effectiveFps = (isIdle || (now - lastInteractionAt > 20000)) ? Math.min(targetFps, 24) : targetFps;
    var minStep = 1000 / effectiveFps;
    var dt = lastFrame ? Math.min(0.1, (now - lastFrame) / 1000) : 0.016;
    lastFrame = now;
    simTime += dt * (cfg.speed / 35);
    if (simTime > 20000) { simTime -= 20000; nextMeteorAt -= 20000; }   // shader numbers stay exact after days

    var ease = 1 - Math.exp(-dt * 3.5);
    camX += (mouseX - camX) * ease;
    camY += (mouseY - camY) * ease;
    activitySmooth += (activityTarget - activitySmooth) * ease;
    for (var k = 0; k < 3; k++) {
      actRgbSmooth[k] += (actRgbTarget[k] - actRgbSmooth[k]) * ease;
    }

    if (glReady) {
      stepMeteors(simTime, dt);
      drawGL(simTime);
    } else if (meteors.length > 0 || !lastStarFrame || now - lastStarFrame >= 50) {
      var starDt = lastStarFrame ? Math.min(0.2, (now - lastStarFrame) / 1000) : dt;
      lastStarFrame = now;
      drawStars(simTime, starDt);
    }
    scheduleNext(now, minStep);
  }

  function startLoop() {
    if (timerId) {
      clearTimeout(timerId);
      timerId = 0;
    }
    if (!rafId && !isPaused && !document.hidden) {
      lastFrame = 0;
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

  if (window.arkuzo && window.arkuzo.onIdle) {
    window.arkuzo.onIdle(function (idle) {
      isIdle = !!idle;
    });
  }

  drawGL(0);
  if (!glReady) drawStars(0, 0);
  startLoop();

  window.SpaceBG = {
    setPaused: function (paused) {
      isPaused = !!paused;
      if (isPaused) {
        if (timerId) { clearTimeout(timerId); timerId = 0; }
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else {
        lastInteractionAt = performance.now();
        drawGL(simTime);
        if (!glReady) drawStars(simTime, 0);
        startLoop();
      }
    },
    setIdle: function (idle) {
      isIdle = !!idle;
    },
    setOptions: function (opts) {
      if (!opts) return;
      if (/^#[0-9a-f]{6}$/i.test(opts.diskTint)) {
        var tint = parseInt(opts.diskTint.slice(1), 16);
        diskTint[0] = (tint >> 16) / 255;
        diskTint[1] = ((tint >> 8) & 255) / 255;
        diskTint[2] = (tint & 255) / 255;
        if (Object.keys(opts).length === 1) {
          if (isPaused) drawGL(simTime);
          return;
        }
      }
      lastInteractionAt = performance.now();
      var rebuild = false;
      if (opts.theme && THEMES[opts.theme]) {
        cfg.theme = opts.theme;
        if (fallbackEl) fallbackEl.style.background = THEMES[cfg.theme].fallback;
      }
      if (opts.stars !== undefined) {
        var nextStars = Math.max(10, Math.min(100, Number(opts.stars) || 75));
        if (nextStars !== cfg.stars) { cfg.stars = nextStars; rebuild = true; }
      }
      if (opts.nebula !== undefined) cfg.nebula = Math.max(0, Math.min(100, Number(opts.nebula)));
      if (opts.bloom !== undefined) cfg.bloom = Math.max(0, Math.min(100, Number(opts.bloom)));
      if (opts.turbulence !== undefined) cfg.turbulence = Math.max(0, Math.min(100, Number(opts.turbulence)));
      if (opts.speed !== undefined) cfg.speed = Math.max(0, Math.min(100, Number(opts.speed)));
      if (opts.fps !== undefined) cfg.fps = Math.max(15, Math.min(240, Number(opts.fps) || 144));
      if (rebuild) buildStars();
      drawGL(simTime);
      if (!glReady) drawStars(simTime, 0);
      if (!isPaused) startLoop();
    },
    setActivity: function (activeCount, rgbTuple) {
      activityTarget = Math.max(0, Math.min(1, (activeCount || 0) / 4));
      if (rgbTuple && rgbTuple.length === 3) {
        actRgbTarget = [rgbTuple[0] / 255, rgbTuple[1] / 255, rgbTuple[2] / 255];
      }
    }
  };
})();
