/* Live Weather: Near-Realistic Volumetric 3D Clouds (Vanta-oriented LOD Raymarcher)
   + Crepuscular Sunbeams, Wind-Angled Rain, Depth Snow, Mist & Stylized SVG Weather HUD */
(function () {
  'use strict';

  var glCanvas = document.getElementById('sky-gl');
  var fxCanvas = document.getElementById('fx-canvas');
  var clockEl = document.getElementById('weather-clock');
  var clockTimeEl = document.getElementById('clock-time');
  var clockDateEl = document.getElementById('clock-date');
  var hudEl = document.getElementById('weather-hud');
  var hudIconEl = document.getElementById('hud-icon');
  var hudTempEl = document.getElementById('hud-temp');
  var hudCondEl = document.getElementById('hud-cond');
  var hudLocEl = document.getElementById('hud-loc');
  var hudFeelsEl = document.getElementById('hud-feels');
  var hudWindEl = document.getElementById('hud-wind');
  var hudHumEl = document.getElementById('hud-hum');

  if (!glCanvas || !fxCanvas) return;
  var fxCtx = fxCanvas.getContext('2d');

  // ---------- Stylized Crisp SVG Icons ----------
  var SVG_ICONS = {
    'clear-day': '<svg viewBox="0 0 48 48" fill="none"><circle cx="24" cy="24" r="9.5" fill="#FDE047"/><g stroke="#FDE047" stroke-width="2.4" stroke-linecap="round"><path d="M24 6v4.5M24 37.5V42M6 24h4.5M37.5 24H42M11.3 11.3l3.2 3.2M33.5 33.5l3.2 3.2M36.7 11.3l-3.2 3.2M14.5 33.5l-3.2 3.2"/></g></svg>',
    'clear-night': '<svg viewBox="0 0 48 48" fill="none"><path d="M31.5 30.8A13.5 13.5 0 0 1 17.2 16.5a13.6 13.6 0 0 1 1.6-6.4 14 14 0 1 0 19.1 19.1 13.6 13.6 0 0 1-6.4 1.6Z" fill="#E2E8F0"/><circle cx="34" cy="12" r="1.8" fill="#BAE6FD"/><circle cx="38" cy="18" r="1.2" fill="#BAE6FD"/></svg>',
    'partly-cloudy': '<svg viewBox="0 0 48 48" fill="none"><circle cx="19" cy="18" r="7.5" fill="#FCD34D"/><path d="M16 36h17.5a6.5 6.5 0 0 0 .9-12.9A9.5 9.5 0 0 0 16.2 21a7.5 7.5 0 0 0-.2 15Z" fill="#F1F5F9"/></svg>',
    'cloudy': '<svg viewBox="0 0 48 48" fill="none"><path d="M13 35h21a7 7 0 0 0 .8-13.9A10.5 10.5 0 0 0 14.5 19a8 8 0 0 0-1.5 16Z" fill="#CBD5E1"/></svg>',
    'rain': '<svg viewBox="0 0 48 48" fill="none"><path d="M13 29h21a6.5 6.5 0 0 0 .8-12.9A10 10 0 0 0 15 14.2 7.5 7.5 0 0 0 13 29Z" fill="#94A3B8"/><g stroke="#38BDF8" stroke-width="2.4" stroke-linecap="round"><path d="M18 33l-2.5 6M25 33l-2.5 6M32 33l-2.5 6"/></g></svg>',
    'storm': '<svg viewBox="0 0 48 48" fill="none"><path d="M13 28h21a6.5 6.5 0 0 0 .8-12.9A10 10 0 0 0 15 13.2 7.5 7.5 0 0 0 13 28Z" fill="#64748B"/><path d="M25 28l-5 8h5l-2 7 8-10h-5l3-5Z" fill="#FACC15"/></svg>',
    'snow': '<svg viewBox="0 0 48 48" fill="none"><path d="M13 28h21a6.5 6.5 0 0 0 .8-12.9A10 10 0 0 0 15 13.2 7.5 7.5 0 0 0 13 28Z" fill="#E2E8F0"/><g fill="#BAE6FD"><circle cx="17" cy="34" r="2"/><circle cx="24" cy="37" r="2"/><circle cx="31" cy="34" r="2"/><circle cx="20.5" cy="40" r="1.5"/><circle cx="28.5" cy="40" r="1.5"/></g></svg>',
    'fog': '<svg viewBox="0 0 48 48" fill="none"><path d="M13 25h21a6 6 0 0 0 .8-11.9A9.5 9.5 0 0 0 15 11.5 7 7 0 0 0 13 25Z" fill="#CBD5E1"/><g stroke="#94A3B8" stroke-width="2.5" stroke-linecap="round"><path d="M11 31h26M14 36h20"/></g></svg>'
  };

  // ---------- Atmospheric Presets (Vanta Clouds-Inspired) ----------
  var PRESETS = {
    'Clear Day': {
      skyTop: [0.16, 0.44, 0.78],
      skyHorizon: [0.56, 0.77, 0.94],
      cloudColor: [0.85, 0.90, 0.97],
      cloudShadow: [0.22, 0.34, 0.50],
      sunColor: [1.0, 0.88, 0.68],
      sunlightColor: [1.0, 0.84, 0.62],
      sunGlare: [1.0, 0.72, 0.42],
      sunDir: [-0.62, 0.32, -0.72],
      coverage: 0.42,
      wind: 0.70,
      night: 0.0,
      fog: 0.08,
      beams: 0.55,
      rain: 0.0,
      snow: 0.0,
      storm: 0.0,
      icon: 'clear-day'
    },
    'Golden Sunset': {
      skyTop: [0.14, 0.18, 0.36],
      skyHorizon: [0.88, 0.46, 0.28],
      cloudColor: [0.92, 0.72, 0.64],
      cloudShadow: [0.20, 0.16, 0.28],
      sunColor: [1.0, 0.62, 0.22],
      sunlightColor: [1.0, 0.56, 0.24],
      sunGlare: [1.0, 0.42, 0.18],
      sunDir: [-0.68, 0.14, -0.72],
      coverage: 0.52,
      wind: 0.85,
      night: 0.0,
      fog: 0.14,
      beams: 0.92,
      rain: 0.0,
      snow: 0.0,
      storm: 0.0,
      icon: 'partly-cloudy'
    },
    'Starry Night': {
      skyTop: [0.02, 0.04, 0.10],
      skyHorizon: [0.07, 0.12, 0.22],
      cloudColor: [0.20, 0.26, 0.38],
      cloudShadow: [0.03, 0.05, 0.10],
      sunColor: [0.76, 0.86, 1.0],
      sunlightColor: [0.46, 0.58, 0.82],
      sunGlare: [0.60, 0.74, 0.96],
      sunDir: [0.52, 0.36, -0.77],
      coverage: 0.36,
      wind: 0.55,
      night: 1.0,
      fog: 0.06,
      beams: 0.10,
      rain: 0.0,
      snow: 0.0,
      storm: 0.0,
      icon: 'clear-night'
    },
    'Partly Cloudy': {
      skyTop: [0.22, 0.48, 0.74],
      skyHorizon: [0.58, 0.76, 0.88],
      cloudColor: [0.76, 0.82, 0.90],
      cloudShadow: [0.14, 0.24, 0.36],
      sunColor: [1.0, 0.72, 0.32],
      sunlightColor: [1.0, 0.68, 0.34],
      sunGlare: [1.0, 0.52, 0.26],
      sunDir: [-0.66, 0.20, -0.72],
      coverage: 0.58,
      wind: 0.95,
      night: 0.0,
      fog: 0.10,
      beams: 0.45,
      rain: 0.0,
      snow: 0.0,
      storm: 0.0,
      icon: 'partly-cloudy'
    },
    'Heavy Rain': {
      skyTop: [0.08, 0.12, 0.19],
      skyHorizon: [0.18, 0.25, 0.34],
      cloudColor: [0.28, 0.35, 0.44],
      cloudShadow: [0.04, 0.07, 0.12],
      sunColor: [0.46, 0.58, 0.72],
      sunlightColor: [0.36, 0.46, 0.58],
      sunGlare: [0.35, 0.45, 0.58],
      sunDir: [-0.40, 0.42, -0.81],
      coverage: 0.90,
      wind: 1.45,
      night: 0.0,
      fog: 0.30,
      beams: 0.0,
      rain: 1.05,
      snow: 0.0,
      storm: 0.0,
      icon: 'rain'
    },
    'Thunderstorm': {
      skyTop: [0.03, 0.05, 0.10],
      skyHorizon: [0.09, 0.13, 0.22],
      cloudColor: [0.18, 0.21, 0.30],
      cloudShadow: [0.015, 0.025, 0.055],
      sunColor: [0.36, 0.48, 0.68],
      sunlightColor: [0.28, 0.38, 0.56],
      sunGlare: [0.55, 0.72, 1.00],
      sunDir: [-0.35, 0.45, -0.82],
      coverage: 0.97,
      wind: 1.85,
      night: 0.28,
      fog: 0.34,
      beams: 0.0,
      rain: 1.20,
      snow: 0.0,
      storm: 1.0,
      icon: 'storm'
    },
    'Snowfall': {
      skyTop: [0.22, 0.30, 0.42],
      skyHorizon: [0.54, 0.62, 0.72],
      cloudColor: [0.76, 0.82, 0.90],
      cloudShadow: [0.26, 0.34, 0.44],
      sunColor: [0.90, 0.95, 1.0],
      sunlightColor: [0.80, 0.88, 0.98],
      sunGlare: [0.82, 0.90, 1.0],
      sunDir: [-0.50, 0.34, -0.80],
      coverage: 0.78,
      wind: 0.70,
      night: 0.0,
      fog: 0.36,
      beams: 0.12,
      rain: 0.0,
      snow: 1.0,
      storm: 0.0,
      icon: 'snow'
    },
    'Misty Fog': {
      skyTop: [0.26, 0.33, 0.40],
      skyHorizon: [0.56, 0.62, 0.68],
      cloudColor: [0.68, 0.73, 0.78],
      cloudShadow: [0.24, 0.29, 0.35],
      sunColor: [0.92, 0.90, 0.84],
      sunlightColor: [0.78, 0.80, 0.82],
      sunGlare: [0.85, 0.86, 0.88],
      sunDir: [-0.55, 0.26, -0.79],
      coverage: 0.72,
      wind: 0.40,
      night: 0.0,
      fog: 0.82,
      beams: 0.18,
      rain: 0.0,
      snow: 0.0,
      storm: 0.0,
      icon: 'fog'
    }
  };

  var cfg = {
    locationRaw: '',
    weatherMode: 'Auto (Live)',
    units: 'Celsius (°C)',
    intensity: 100,
    showHud: true,
    showClock: true,
    hudOpacity: 72
  };

  var activePreset = clonePreset(PRESETS['Partly Cloudy']);
  var targetPreset = PRESETS['Partly Cloudy'];
  var liveWeather = null;
  var isPaused = false;
  var isIdle = false;

  function clonePreset(p) {
    return JSON.parse(JSON.stringify(p));
  }

  // ---------- Clock ----------
  var lastTimeStr = '';
  var lastDateStr = '';
  function tickClock() {
    if (!cfg.showClock || !clockEl) return;
    var d = new Date();
    var t = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    if (t !== lastTimeStr) {
      lastTimeStr = t;
      clockTimeEl.textContent = t;
    }
    var ds = d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
    if (ds !== lastDateStr) {
      lastDateStr = ds;
      clockDateEl.textContent = ds;
    }
  }
  var clockTimer, weatherTimer, refreshPending = false;
  function syncClock() {
    clearTimeout(clockTimer);
    if (isPaused || document.hidden || !cfg.showClock || !clockEl || clockEl.hidden) return;
    tickClock();
    clockTimer = setTimeout(syncClock, 60000 - Date.now() % 60000);
  }

  function syncTimers() {
    syncClock();
    if (previewMatch) return;
    if (isPaused || document.hidden) {
      clearInterval(weatherTimer);
      weatherTimer = null;
    } else if (!weatherTimer) {
      refreshWeather(refreshPending);
      refreshPending = false;
      weatherTimer = setInterval(function () { refreshWeather(true); }, CACHE_TTL_MS);
    }
  }

  // ---------- WebGL Volumetric 3D Cloud Shader (Oriented on Vanta Clouds) ----------
  var gl = null;
  var glProg = null;
  var glReady = false;
  var quadBuf = null;
  var noiseTex = null;
  var uLoc = {};

  var VS_SRC = [
    'attribute vec2 aPos;',
    'varying vec2 vUv;',
    'void main() {',
    '  vUv = aPos * 0.5 + 0.5;',
    '  gl_Position = vec4(aPos, 0.0, 1.0);',
    '}'
  ].join('\n');

  var FS_SRC = [
    'precision highp float;',
    'varying vec2 vUv;',
    'uniform vec2 uRes;',
    'uniform vec2 uMouse;',
    'uniform float uTime;',
    'uniform float uWind;',
    'uniform float uCoverage;',
    'uniform float uNight;',
    'uniform float uFog;',
    'uniform float uLightning;',
    'uniform float uSheetFlash;',
    'uniform float uRain;',
    'uniform vec2 uBoltPos;',
    'uniform vec3 uCloudShift;',
    'uniform float uCloudBias;',
    'uniform sampler2D uNoise;',
    'uniform vec3 uSkyTop;',
    'uniform vec3 uSkyHorizon;',
    'uniform vec3 uCloudColor;',
    'uniform vec3 uCloudShadow;',
    'uniform vec3 uSunColor;',
    'uniform vec3 uSunlight;',
    'uniform vec3 uSunGlare;',
    'uniform vec3 uSunDir;',
    '',
    'float hash21(vec2 p) {',
    '  p = fract(p * vec2(123.34, 456.21));',
    '  p += dot(p, p + 45.32);',
    '  return fract(p.x * p.y);',
    '}',
    '',
    'float noise(vec3 x) {',
    '  vec3 p = floor(x);',
    '  vec3 f = fract(x);',
    '  f = f * f * (3.0 - 2.0 * f);',
    '  vec2 uv = (p.xy + vec2(37.0, 17.0) * p.z) + f.xy;',
    '  vec2 rg = texture2D(uNoise, (uv + 0.5) / 256.0).rg;',
    '  return mix(rg.x, rg.y, f.z);',
    '}',
    '',
    'float map5(vec3 p) {',
    '  vec3 q = p - uCloudShift;',
    '  float f = 0.50000 * noise(q); q *= 2.02;',
    '  f += 0.25000 * noise(q); q *= 2.03;',
    '  f += 0.12500 * noise(q); q *= 2.01;',
    '  f += 0.06250 * noise(q); q *= 2.02;',
    '  f += 0.03125 * noise(q);',
    '  return clamp(uCloudBias - p.y + 1.75 * f, 0.0, 1.0);',
    '}',
    'float map4(vec3 p) {',
    '  vec3 q = p - uCloudShift;',
    '  float f = 0.50000 * noise(q); q *= 2.02;',
    '  f += 0.25000 * noise(q); q *= 2.03;',
    '  f += 0.12500 * noise(q); q *= 2.01;',
    '  f += 0.06250 * noise(q);',
    '  return clamp(uCloudBias - p.y + 1.75 * f, 0.0, 1.0);',
    '}',
    'float map3(vec3 p) {',
    '  vec3 q = p - uCloudShift;',
    '  float f = 0.50000 * noise(q); q *= 2.02;',
    '  f += 0.25000 * noise(q); q *= 2.03;',
    '  f += 0.12500 * noise(q);',
    '  return clamp(uCloudBias - p.y + 1.75 * f, 0.0, 1.0);',
    '}',
    'float map2(vec3 p) {',
    '  vec3 q = p - uCloudShift;',
    '  float f = 0.50000 * noise(q); q *= 2.02;',
    '  f += 0.25000 * noise(q);',
    '  return clamp(uCloudBias - p.y + 1.75 * f, 0.0, 1.0);',
    '}',
    '',
    'vec4 integrate(vec4 sum, float dif, float den, vec3 bgcol, float t, vec3 baseLin) {',
    '  vec3 lin = baseLin + uSunlight * dif;',
    '  vec4 col = vec4(mix(vec3(1.0, 0.96, 0.88), uCloudShadow, den), den);',
    '  col.xyz *= lin;',
    '  col.xyz = mix(col.xyz, bgcol, 1.0 - exp(-0.003 * t * t));',
    '  col.a *= 0.40;',
    '  col.rgb *= col.a;',
    '  return sum + col * (1.0 - sum.a);',
    '}',
    '',
    '#define MARCH(STEPS, MAPLOD) for (int i = 0; i < STEPS; i++) { vec3 pos = ro + t * rd; if (pos.y < -3.0 || pos.y > 2.0 || sum.a > 0.99) break; float den = MAPLOD(pos); if (den > 0.01) { float dif = clamp((den - MAPLOD(pos + sunStep)) / 0.6, 0.0, 1.0); sum = integrate(sum, dif, den, bgcol, t, baseLin); } t += max(0.075, 0.02 * t); }',
    '',
    'vec4 raymarch(vec3 ro, vec3 rd, vec3 bgcol, vec3 sundir, float boltProx) {',
    '  vec4 sum = vec4(0.0);',
    '  float t = 0.0;',
    '  vec3 sunStep = 0.3 * sundir;',
    '  vec3 boltLight = vec3(0.70, 0.85, 1.0) * (uLightning * (0.45 + 2.4 * boltProx))',
    '                 + vec3(0.62, 0.78, 1.0) * (uSheetFlash * (0.25 + 1.8 * boltProx));',
    '  vec3 baseLin = uCloudColor * 1.35 + boltLight;',
    '  MARCH(16, map5);',
    '  MARCH(20, map4);',
    '  MARCH(24, map3);',
    '  MARCH(28, map2);',
    '  return clamp(sum, 0.0, 1.0);',
    '}',
    '',
    'mat3 setCamera(vec3 ro, vec3 ta, float cr) {',
    '  vec3 cw = normalize(ta - ro);',
    '  vec3 cp = vec3(sin(cr), cos(cr), 0.0);',
    '  vec3 cu = normalize(cross(cw, cp));',
    '  vec3 cv = normalize(cross(cu, cw));',
    '  return mat3(cu, cv, cw);',
    '}',
    '',
    'void main() {',
    '  vec2 p = (-uRes.xy + 2.0 * gl_FragCoord.xy) / uRes.y;',
    '  float mx = uMouse.x * 0.14 + sin(uTime * 0.08 + 3.1415) * 0.18 + 0.25;',
    '  float my = (0.5 - uMouse.y * 0.35) * 0.33 + 0.34;',
    '  vec3 ro = 4.0 * normalize(vec3(sin(3.0 * mx), 0.42 * my, cos(3.0 * mx)));',
    '  vec3 ta = vec3(0.0, -0.85, 0.0);',
    '  mat3 ca = setCamera(ro, ta, 0.0);',
    '  vec3 rd = ca * normalize(vec3(p.xy, 1.5));',
    '',
    '  vec3 sundir = normalize(uSunDir);',
    '  float sun = clamp(dot(sundir, rd), 0.0, 1.0);',
    '  float horizon = pow(1.0 - clamp(abs(rd.y), 0.0, 1.0), 2.4);',
    '  vec3 col = mix(uSkyTop, uSkyHorizon, horizon);',
    '  col += 0.26 * uSunColor * pow(sun, 8.0) * (1.0 - uNight * 0.5);',
    '',
    '  if (uNight > 0.05) {',
    '    vec2 sp = rd.xy / max(0.25, abs(rd.z) + 0.5) * 140.0;',
    '    vec2 cell = floor(sp);',
    '    vec2 f = fract(sp) - 0.5;',
    '    float h = hash21(cell);',
    '    if (h > 0.985) {',
    '      float d = length(f);',
    '      float tw = 0.72 + 0.28 * sin(uTime * (1.5 + h * 4.0) + h * 40.0);',
    '      col += vec3(0.85, 0.92, 1.0) * smoothstep(0.18, 0.0, d) * tw * uNight * (1.0 - uCoverage * 0.65);',
    '    }',
    '    float moonDisc = smoothstep(0.9986, 0.9992, dot(rd, sundir));',
    '    col += vec3(0.95, 0.97, 1.0) * moonDisc * uNight * 0.9;',
    '  }',
    '',
    '  float boltGlow = exp(-length(vUv - uBoltPos) * 2.8);',
    '  vec4 res = raymarch(ro, rd, col, sundir, boltGlow);',
    '  col = col * (1.0 - res.w) + res.xyz;',
    '  col += 0.24 * uSunGlare * pow(sun, 4.0) * (1.0 - uNight * 0.6);',
    '  col = mix(col, uSkyHorizon * 1.05, (uFog * 0.45 + uRain * 0.24) * horizon);',
    '  col += vec3(0.68, 0.84, 1.0) * (uLightning * (0.12 + 0.36 * boltGlow) + uSheetFlash * (0.06 + 0.26 * boltGlow));',
    '',
    '  // Subtle filmic tone curve',
    '  col = col / (1.0 + col * 0.16);',
    '  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);',
    '}'
  ].join('\n');

  function compileShader(type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) return null;
    return s;
  }

  function initWebGL() {
    try {
      gl = glCanvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'default' }) ||
           glCanvas.getContext('experimental-webgl', { alpha: false, antialias: false, depth: false, stencil: false });
      if (!gl) return false;

      var vs = compileShader(gl.VERTEX_SHADER, VS_SRC);
      var fs = compileShader(gl.FRAGMENT_SHADER, FS_SRC);
      if (!vs || !fs) return false;

      glProg = gl.createProgram();
      gl.attachShader(glProg, vs);
      gl.attachShader(glProg, fs);
      gl.linkProgram(glProg);
      if (!gl.getProgramParameter(glProg, gl.LINK_STATUS)) return false;

      quadBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

      var names = ['uRes', 'uMouse', 'uTime', 'uWind', 'uCoverage', 'uNight', 'uFog', 'uLightning', 'uSheetFlash', 'uRain', 'uBoltPos',
        'uCloudShift', 'uCloudBias', 'uNoise',
        'uSkyTop', 'uSkyHorizon', 'uCloudColor', 'uCloudShadow', 'uSunColor', 'uSunlight', 'uSunGlare', 'uSunDir'];
      for (var i = 0; i < names.length; i++) {
        uLoc[names[i]] = gl.getUniformLocation(glProg, names[i]);
      }
      uLoc.aPos = gl.getAttribLocation(glProg, 'aPos');

      var base = new Uint8Array(256 * 256);
      var s = 0x51a7b3c9;
      for (var bi = 0; bi < base.length; bi++) {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        base[bi] = (s >>> 24) & 255;
      }
      var nData = new Uint8Array(256 * 256 * 4);
      for (var y = 0; y < 256; y++) {
        var y2 = (y + 17) & 255;
        for (var x = 0; x < 256; x++) {
          var idx = (y * 256 + x) * 4;
          nData[idx] = base[y * 256 + x];
          nData[idx + 1] = base[y2 * 256 + ((x + 37) & 255)];
          nData[idx + 2] = 0;
          nData[idx + 3] = 255;
        }
      }
      noiseTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, noiseTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, nData);
      return true;
    } catch (e) {
      return false;
    }
  }

  glReady = initWebGL();

  // ---------- Mouse Parallax ----------
  var mouseX = 0, mouseY = 0, camX = 0, camY = 0;
  window.addEventListener('pointermove', function (e) {
    if (window.innerWidth > 0 && window.innerHeight > 0) {
      mouseX = (e.clientX / window.innerWidth - 0.5) * 2;
      mouseY = (e.clientY / window.innerHeight - 0.5) * 2;
    }
  }, { passive: true });

  // ---------- Foreground Particle Pools (Rain, Snow, Mist, Lightning) ----------
  var width = 1920, height = 1080;
  var raindrops = [];
  var rainCurtains = [];
  var lensDrops = [];
  var splashMist = [];
  var snowflakes = [];
  var mistBands = [];
  var bolts = [];
  var lightningFlash = 0;
  var sheetFlash = 0;
  var boltUvX = 0.5;
  var boltUvY = 0.8;
  var nextBoltAt = 2.2;
  var nextSheetAt = 1.4;

  // Pre-baked snowflake glow sprites (sharp + soft bokeh)
  var snowSprite = document.createElement('canvas');
  snowSprite.width = 24;
  snowSprite.height = 24;
  (function () {
    var sctx = snowSprite.getContext('2d');
    var g = sctx.createRadialGradient(12, 12, 0, 12, 12, 12);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.45, 'rgba(230,242,255,0.55)');
    g.addColorStop(1, 'rgba(230,242,255,0)');
    sctx.fillStyle = g;
    sctx.fillRect(0, 0, 24, 24);
  })();

  var snowBokehSprite = document.createElement('canvas');
  snowBokehSprite.width = 32;
  snowBokehSprite.height = 32;
  (function () {
    var bctx = snowBokehSprite.getContext('2d');
    var g = bctx.createRadialGradient(16, 16, 2, 16, 16, 16);
    g.addColorStop(0, 'rgba(255,255,255,0.75)');
    g.addColorStop(0.55, 'rgba(220,238,255,0.35)');
    g.addColorStop(1, 'rgba(220,238,255,0)');
    bctx.fillStyle = g;
    bctx.fillRect(0, 0, 32, 32);
  })();

  // Pre-baked tapered rain sprites (far, mid, near)
  function makeRainSprite(w, h, alphaHead) {
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    var rctx = c.getContext('2d');
    var g = rctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(210,232,255,0)');
    g.addColorStop(0.65, 'rgba(210,232,255,' + (alphaHead * 0.48).toFixed(3) + ')');
    g.addColorStop(0.92, 'rgba(235,247,255,' + alphaHead.toFixed(3) + ')');
    g.addColorStop(1, 'rgba(235,247,255,0)');
    rctx.fillStyle = g;
    rctx.fillRect(0, 0, w, h);
    return c;
  }
  var rainSprites = [
    makeRainSprite(2, 26, 0.45),
    makeRainSprite(3, 44, 0.72),
    makeRainSprite(4, 68, 0.88)
  ];

  var sunHaloSprite = document.createElement('canvas');
  sunHaloSprite.width = 128;
  sunHaloSprite.height = 128;
  (function () {
    var hctx = sunHaloSprite.getContext('2d');
    var g = hctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,244,214,1)');
    g.addColorStop(0.35, 'rgba(255,228,185,0.36)');
    g.addColorStop(1, 'rgba(255,228,185,0)');
    hctx.fillStyle = g;
    hctx.fillRect(0, 0, 128, 128);
  })();

  var mistSprite = document.createElement('canvas');
  mistSprite.width = 128;
  mistSprite.height = 64;
  (function () {
    var mctx = mistSprite.getContext('2d');
    var g = mctx.createRadialGradient(64, 32, 0, 64, 32, 64);
    g.addColorStop(0, 'rgba(220,232,245,1)');
    g.addColorStop(1, 'rgba(220,232,245,0)');
    mctx.fillStyle = g;
    mctx.fillRect(0, 0, 128, 64);
  })();

  var rainCurtainSprite = document.createElement('canvas');
  rainCurtainSprite.width = 64;
  rainCurtainSprite.height = 1;
  (function () {
    var cctx = rainCurtainSprite.getContext('2d');
    var g = cctx.createLinearGradient(0, 0, 64, 0);
    g.addColorStop(0, 'rgba(185,205,228,0)');
    g.addColorStop(0.5, 'rgba(185,205,228,1)');
    g.addColorStop(1, 'rgba(185,205,228,0)');
    cctx.fillStyle = g;
    cctx.fillRect(0, 0, 64, 1);
  })();

  var fxHasContent = true;

  function initParticles() {
    raindrops = [];
    for (var i = 0; i < 360; i++) {
      var tier = i < 160 ? 0 : (i < 295 ? 1 : 2);
      var depth = tier === 0 ? (0.2 + Math.random() * 0.25) : (tier === 1 ? (0.45 + Math.random() * 0.30) : (0.75 + Math.random() * 0.25));
      raindrops.push({
        tier: tier,
        x: Math.random() * (width + 300) - 100,
        y: Math.random() * height,
        w: tier === 0 ? 1.2 : (tier === 1 ? 1.8 : 2.6),
        len: 20 + depth * 46,
        vy: 680 + depth * 820,
        alpha: tier === 0 ? (0.14 + Math.random() * 0.14) : (tier === 1 ? (0.26 + Math.random() * 0.20) : (0.34 + Math.random() * 0.24))
      });
    }

    rainCurtains = [];
    for (var rc = 0; rc < 5; rc++) {
      rainCurtains.push({
        x: (rc / 5) * width + Math.random() * 140,
        w: width * (0.22 + Math.random() * 0.16),
        vx: -110 - Math.random() * 90,
        alpha: 0.04 + Math.random() * 0.045,
        phase: Math.random() * Math.PI * 2
      });
    }

    lensDrops = [];
    for (var ld = 0; ld < 32; ld++) {
      var edgeSide = Math.random();
      var lx = edgeSide < 0.42 ? (Math.random() * width * 0.22) : (edgeSide < 0.84 ? (width * (0.78 + Math.random() * 0.22)) : (Math.random() * width));
      var ly = edgeSide >= 0.84 ? (Math.random() * height * 0.24) : (Math.random() * height);
      var trickling = Math.random() > 0.78;
      lensDrops.push({
        x: lx,
        y: ly,
        r: 2.2 + Math.random() * 4.8,
        vy: trickling ? (16 + Math.random() * 28) : (0.8 + Math.random() * 2.2),
        trickling: trickling,
        trailLen: trickling ? (22 + Math.random() * 42) : 0,
        alpha: 0.18 + Math.random() * 0.22,
        phase: Math.random() * Math.PI * 2
      });
    }

    splashMist = [];
    for (var sm = 0; sm < 28; sm++) {
      splashMist.push({
        x: Math.random() * width,
        y: height - 4 - Math.random() * 18,
        r: 3 + Math.random() * 9,
        life: Math.random(),
        speed: 1.6 + Math.random() * 2.0
      });
    }

    snowflakes = [];
    for (var j = 0; j < 220; j++) {
      var sTier = j < 110 ? 0 : (j < 185 ? 1 : 2);
      var sd = sTier === 0 ? (0.15 + Math.random() * 0.25) : (sTier === 1 ? (0.4 + Math.random() * 0.35) : (0.75 + Math.random() * 0.25));
      snowflakes.push({
        tier: sTier,
        x: Math.random() * width,
        y: Math.random() * height,
        r: sTier === 0 ? (1.4 + sd * 2.2) : (sTier === 1 ? (2.6 + sd * 3.6) : (5.5 + sd * 5.0)),
        vy: 30 + sd * 68,
        phase: Math.random() * Math.PI * 2,
        sway: 14 + Math.random() * 26,
        alpha: sTier === 2 ? (0.24 + sd * 0.30) : (0.34 + sd * 0.50)
      });
    }

    mistBands = [];
    for (var m = 0; m < 6; m++) {
      mistBands.push({
        x: Math.random() * width,
        y: height * (0.58 + m * 0.07),
        w: width * (0.55 + Math.random() * 0.45),
        h: height * (0.14 + Math.random() * 0.10),
        vx: (12 + Math.random() * 18) * (m % 2 === 0 ? 1 : -1),
        alpha: 0.05 + Math.random() * 0.06
      });
    }
  }

  function resize() {
    width = window.innerWidth || 1920;
    height = window.innerHeight || 1080;
    fxCanvas.width = width;
    fxCanvas.height = height;

    if (glReady) {
      // Scale ~0.42 just like Vanta Clouds' scale=3 for silky volumetric rendering at <3% GPU
      var scale = 0.42;
      glCanvas.width = Math.max(320, Math.round(width * scale));
      glCanvas.height = Math.max(180, Math.round(height * scale));
    }
    initParticles();
  }
  resize();
  window.addEventListener('resize', resize);

  function buildFractalPath(x0, y0, x1, y1, displace, depth) {
    var pts = [{ x: x0, y: y0 }, { x: x1, y: y1 }];
    var d = displace;
    for (var iter = 0; iter < depth; iter++) {
      var next = [pts[0]];
      for (var i = 0; i < pts.length - 1; i++) {
        var a = pts[i];
        var b = pts[i + 1];
        var mx = (a.x + b.x) * 0.5;
        var my = (a.y + b.y) * 0.5;
        var dx = b.x - a.x;
        var dy = b.y - a.y;
        var len = Math.hypot(dx, dy) || 1;
        var nx = -dy / len;
        var ny = dx / len;
        var off = (Math.random() - 0.5) * d;
        next.push({ x: mx + nx * off, y: my + ny * off });
        next.push(b);
      }
      pts = next;
      d *= 0.54;
    }
    return pts;
  }

  function spawnLightningBolt(initialAge) {
    var spider = Math.random() < 0.35;
    var x0 = width * (0.16 + Math.random() * 0.68);
    var y0 = spider ? height * (0.04 + Math.random() * 0.16) : 0;
    var x1 = spider
      ? Math.max(40, Math.min(width - 40, x0 + (Math.random() < 0.5 ? -1 : 1) * width * (0.22 + Math.random() * 0.28)))
      : x0 + (Math.random() - 0.5) * 180;
    var y1 = spider ? (y0 + height * (0.06 + Math.random() * 0.16)) : height * (0.48 + Math.random() * 0.34);

    var mainPts = buildFractalPath(x0, y0, x1, y1, spider ? 95 : 120, 4);
    var branches = [];
    var forkCount = spider ? (3 + Math.floor(Math.random() * 3)) : (3 + Math.floor(Math.random() * 4));

    for (var f = 0; f < forkCount; f++) {
      var idx = Math.max(2, Math.min(mainPts.length - 3, Math.floor((0.18 + (f / forkCount) * 0.64) * mainPts.length)));
      var origin = mainPts[idx];
      var baseAng = Math.atan2(y1 - y0, x1 - x0);
      var side = (f % 2 === 0 ? 1 : -1) * (0.38 + Math.random() * 0.46);
      var fLen = Math.hypot(x1 - x0, y1 - y0) * (0.24 + Math.random() * 0.28);
      var fx1 = origin.x + Math.cos(baseAng + side) * fLen;
      var fy1 = origin.y + Math.sin(baseAng + side) * fLen;
      var fPts = buildFractalPath(origin.x, origin.y, fx1, fy1, 46, 3);
      branches.push({ pts: fPts, scale: 0.62 });

      if (fLen > 120) {
        var sOrigin = fPts[Math.floor(fPts.length * (0.35 + Math.random() * 0.35))];
        var sSide = side + (Math.random() - 0.5) * 0.85;
        var sLen = fLen * (0.42 + Math.random() * 0.25);
        var sPts = buildFractalPath(sOrigin.x, sOrigin.y, sOrigin.x + Math.cos(baseAng + sSide) * sLen, sOrigin.y + Math.sin(baseAng + sSide) * sLen, 22, 2);
        branches.push({ pts: sPts, scale: 0.36 });
      }
    }

    bolts.push({
      main: mainPts,
      branches: branches,
      ox: x0,
      oy: y0,
      age: initialAge || 0,
      duration: 0.36 + Math.random() * 0.16,
      flickerSeed: Math.random() * 10.0
    });
    boltUvX = Math.max(0.05, Math.min(0.95, x0 / Math.max(width, 1)));
    boltUvY = Math.max(0.55, Math.min(0.95, 1.0 - y0 / Math.max(height, 1)));
    lightningFlash = 1.0;
  }

  function strokePolyline(pts) {
    if (!pts || pts.length < 2) return;
    fxCtx.beginPath();
    fxCtx.moveTo(pts[0].x, pts[0].y);
    for (var i = 1; i < pts.length; i++) fxCtx.lineTo(pts[i].x, pts[i].y);
    fxCtx.stroke();
  }

  function drawBoltPass(pts, widthPx, color) {
    fxCtx.strokeStyle = color;
    fxCtx.lineWidth = widthPx;
    strokePolyline(pts);
  }

  function drawFX(t, dt) {
    if (activePreset.beams <= 0.04 && activePreset.fog <= 0.18 && activePreset.rain <= 0.05 && activePreset.snow <= 0.05 && activePreset.storm <= 0.2 && bolts.length === 0) {
      if (fxHasContent) {
        fxCtx.clearRect(0, 0, width, height);
        fxHasContent = false;
      }
      return;
    }
    fxHasContent = true;
    fxCtx.clearRect(0, 0, width, height);
    var inten = cfg.intensity / 100;

    // 1. Volumetric Crepuscular Sun Glow & God-Ray Shafts
    if (activePreset.beams > 0.04) {
      fxCtx.save();
      fxCtx.globalCompositeOperation = 'lighter';
      var sunX = width * (0.5 + activePreset.sunDir[0] * 0.40);
      var sunY = height * (0.34 - activePreset.sunDir[1] * 0.48);
      var haloR = Math.max(width, height) * 0.58;
      var ha = activePreset.beams * 0.16 * inten;
      fxCtx.globalAlpha = Math.min(1, ha);
      fxCtx.drawImage(sunHaloSprite, sunX - haloR, sunY - haloR, haloR * 2, haloR * 2);
      fxCtx.globalAlpha = 1;

      for (var rIdx = 0; rIdx < 6; rIdx++) {
        var ang = 0.52 + rIdx * 0.24 + Math.sin(t * 0.18 + rIdx) * 0.04;
        var rayLen = Math.max(width, height) * 0.95;
        var rx = sunX + Math.cos(ang) * rayLen;
        var ry = sunY + Math.sin(ang) * rayLen;
        var rayW = 85 + rIdx * 20;
        var nx = -Math.sin(ang) * rayW;
        var ny = Math.cos(ang) * rayW;
        var rg = fxCtx.createLinearGradient(sunX, sunY, rx, ry);
        var ra = activePreset.beams * (0.048 + 0.015 * Math.sin(t * 0.4 + rIdx * 1.7)) * inten;
        rg.addColorStop(0, 'rgba(255,238,200,0)');
        rg.addColorStop(0.18, 'rgba(255,238,200,' + ra.toFixed(3) + ')');
        rg.addColorStop(0.60, 'rgba(255,226,178,' + (ra * 0.35).toFixed(3) + ')');
        rg.addColorStop(1, 'rgba(255,226,178,0)');
        fxCtx.fillStyle = rg;
        fxCtx.beginPath();
        fxCtx.moveTo(sunX - nx * 0.18, sunY - ny * 0.18);
        fxCtx.lineTo(rx - nx, ry - ny);
        fxCtx.lineTo(rx + nx, ry + ny);
        fxCtx.lineTo(sunX + nx * 0.18, sunY + ny * 0.18);
        fxCtx.closePath();
        fxCtx.fill();
      }
      fxCtx.restore();
    }

    // 2. Mist / Fog Ribbons
    if (activePreset.fog > 0.18) {
      for (var m = 0; m < mistBands.length; m++) {
        var mb = mistBands[m];
        mb.x += mb.vx * dt;
        if (mb.x > width + mb.w * 0.5) mb.x = -mb.w * 0.5;
        if (mb.x < -mb.w * 0.6) mb.x = width + mb.w * 0.4;
        var ma = mb.alpha * activePreset.fog * inten;
        fxCtx.globalAlpha = Math.min(1, ma);
        fxCtx.drawImage(mistSprite, mb.x - mb.w * 0.5, mb.y - mb.h, mb.w, mb.h * 2);
      }
      fxCtx.globalAlpha = 1;
    }

    // 3. Cinematic 4-Layer Rain + Lightning + Glass Droplets
    var gust = 1.0 + 0.34 * Math.sin(t * 0.52) + 0.18 * Math.sin(t * 1.38) + 0.10 * Math.cos(t * 2.3);
    if (activePreset.rain > 0.05) {
      var rainAmt = activePreset.rain * inten;
      var windVx = -165 * activePreset.wind * gust;

      // Layer 1: Distant sweeping rain curtains (smooth rotated gradient, zero hard edges)
      var tiltAng = Math.atan2(-windVx * 0.38, height);
      var tCos = Math.cos(tiltAng);
      var tSin = Math.sin(tiltAng);
      for (var rc = 0; rc < rainCurtains.length; rc++) {
        var c = rainCurtains[rc];
        c.x += (c.vx * gust) * dt;
        if (c.x < -c.w * 1.2) c.x = width + c.w * 0.8;
        var halfW = c.w * 0.65;
        var ca = c.alpha * Math.min(1.2, rainAmt) * (1.0 + lightningFlash * 0.85);
        fxCtx.setTransform(tCos, tSin, -tSin, tCos, c.x, height * 0.5);
        fxCtx.globalAlpha = Math.min(1, ca);
        fxCtx.drawImage(rainCurtainSprite, -halfW, -height * 0.75, halfW * 2, height * 1.5);
      }
      fxCtx.setTransform(1, 0, 0, 1, 0, 0);
      fxCtx.globalAlpha = 1;

      // Layer 2 & 3: Multi-depth tapered raindrops catching lightning flash
      var count = Math.min(raindrops.length, Math.round(raindrops.length * Math.min(1.25, rainAmt)));
      var flashBoost = 1.0 + lightningFlash * 1.45;
      for (var i = 0; i < count; i++) {
        var d = raindrops[i];
        var layerWind = windVx * (d.tier === 0 ? 0.65 : (d.tier === 1 ? 1.0 : 1.32));
        d.x += layerWind * dt;
        d.y += d.vy * dt;
        if (d.y > height + 60) {
          d.y = -50 - Math.random() * 40;
          d.x = Math.random() * (width + 320) - 80;
        }
        if (d.x < -80) d.x = width + 80;
        if (d.x > width + 140) d.x = -60;

        var ang = Math.atan2(-layerWind, d.vy);
        var dCos = Math.cos(ang);
        var dSin = Math.sin(ang);
        fxCtx.setTransform(dCos, dSin, -dSin, dCos, d.x, d.y);
        fxCtx.globalAlpha = Math.min(0.92, d.alpha * flashBoost);
        fxCtx.drawImage(rainSprites[d.tier], -d.w * 0.5, -d.len, d.w, d.len);
      }
      fxCtx.setTransform(1, 0, 0, 1, 0, 0);
      fxCtx.globalAlpha = 1;

      // Bottom-edge micro-splash mist
      var splashCount = Math.min(splashMist.length, Math.round(splashMist.length * Math.min(1.2, rainAmt)));
      for (var sm = 0; sm < splashCount; sm++) {
        var sp = splashMist[sm];
        sp.life += dt * sp.speed;
        if (sp.life >= 1.0) {
          sp.life = 0;
          sp.x = Math.random() * width;
          sp.y = height - 3 - Math.random() * 14;
        }
        var sa = Math.sin(sp.life * Math.PI) * 0.16 * Math.min(1.2, rainAmt) * (1.0 + lightningFlash * 0.9);
        var sr = sp.r * (0.4 + 0.8 * sp.life);
        fxCtx.fillStyle = 'rgba(215,234,252,' + sa.toFixed(3) + ')';
        fxCtx.beginPath();
        fxCtx.ellipse(sp.x, sp.y, sr, sr * 0.32, 0, 0, Math.PI * 2);
        fxCtx.fill();
      }

      // Layer 4: Subtle foreground glass / lens raindrops near edges
      var lensCount = Math.min(lensDrops.length, Math.round(lensDrops.length * Math.min(1.0, rainAmt * 0.85)));
      for (var ld = 0; ld < lensCount; ld++) {
        var gd = lensDrops[ld];
        gd.y += gd.vy * dt;
        if (gd.trickling) {
          gd.x += Math.sin(t * 2.2 + gd.phase) * 4.5 * dt;
        }
        if (gd.y > height + 30) {
          gd.y = -20 - Math.random() * 40;
          var es = Math.random();
          gd.x = es < 0.42 ? (Math.random() * width * 0.22) : (es < 0.84 ? (width * (0.78 + Math.random() * 0.22)) : (Math.random() * width));
        }

        if (gd.trickling && rainAmt > 0.55) {
          var tg = fxCtx.createLinearGradient(gd.x, gd.y - gd.trailLen, gd.x, gd.y);
          tg.addColorStop(0, 'rgba(210,232,255,0)');
          tg.addColorStop(1, 'rgba(215,236,255,' + (gd.alpha * 0.35).toFixed(3) + ')');
          fxCtx.strokeStyle = tg;
          fxCtx.lineWidth = gd.r * 0.55;
          fxCtx.beginPath();
          fxCtx.moveTo(gd.x, gd.y - gd.trailLen);
          fxCtx.lineTo(gd.x, gd.y);
          fxCtx.stroke();
        }

        fxCtx.fillStyle = 'rgba(24,38,58,' + (gd.alpha * 0.42).toFixed(3) + ')';
        fxCtx.beginPath();
        fxCtx.arc(gd.x, gd.y, gd.r, 0, Math.PI * 2);
        fxCtx.fill();

        fxCtx.strokeStyle = 'rgba(235,246,255,' + (gd.alpha * (0.95 + lightningFlash * 0.6)).toFixed(3) + ')';
        fxCtx.lineWidth = Math.max(0.8, gd.r * 0.24);
        fxCtx.beginPath();
        fxCtx.arc(gd.x, gd.y, gd.r * 0.78, Math.PI * 1.15, Math.PI * 1.78);
        fxCtx.stroke();
      }
    }

    if (activePreset.storm > 0.2) {
      if (t >= nextBoltAt) {
        spawnLightningBolt(0);
        nextBoltAt = t + (2.6 + Math.random() * 4.8) / Math.max(0.5, inten);
      }
      if (t >= nextSheetAt) {
        sheetFlash = 0.55 + Math.random() * 0.45;
        boltUvX = 0.15 + Math.random() * 0.70;
        boltUvY = 0.65 + Math.random() * 0.27;
        nextSheetAt = t + (1.4 + Math.random() * 3.0) / Math.max(0.5, inten);
      }

      if (bolts.length > 0) {
        fxCtx.save();
        fxCtx.globalCompositeOperation = 'lighter';
        fxCtx.lineCap = 'round';
        fxCtx.lineJoin = 'round';
        for (var b = bolts.length - 1; b >= 0; b--) {
          var bt = bolts[b];
          bt.age += dt;
          if (bt.age >= bt.duration) {
            bolts.splice(b, 1);
            continue;
          }
          var p = bt.age / bt.duration;
          // Multi-return-stroke realistic flicker envelope
          var pulse1 = Math.exp(-p * 9.0);
          var pulse2 = 0.88 * Math.exp(-Math.pow((p - 0.26) * 14.0, 2.0));
          var pulse3 = 0.52 * Math.exp(-Math.pow((p - 0.52) * 12.0, 2.0));
          var env = Math.max(pulse1, pulse2, pulse3) * (1.0 - Math.pow(p, 3.0));
          lightningFlash = Math.max(lightningFlash, env * 0.95);

          // Cloud-entry bloom halo
          var bloomR = 140 + 90 * env;
          var bg = fxCtx.createRadialGradient(bt.ox, bt.oy, 0, bt.ox, bt.oy, bloomR);
          bg.addColorStop(0, 'rgba(210,232,255,' + (0.48 * env).toFixed(3) + ')');
          bg.addColorStop(0.45, 'rgba(130,175,255,' + (0.20 * env).toFixed(3) + ')');
          bg.addColorStop(1, 'rgba(130,175,255,0)');
          fxCtx.fillStyle = bg;
          fxCtx.fillRect(bt.ox - bloomR, bt.oy - bloomR, bloomR * 2, bloomR * 2);

          // 3-pass additive plasma glow on main trunk
          drawBoltPass(bt.main, 20.0, 'rgba(110,160,255,' + (0.22 * env).toFixed(3) + ')');
          drawBoltPass(bt.main, 7.2, 'rgba(170,220,255,' + (0.55 * env).toFixed(3) + ')');
          drawBoltPass(bt.main, 2.1, 'rgba(255,255,255,' + Math.min(1, env * 1.1).toFixed(3) + ')');

          // Forked branches
          for (var br = 0; br < bt.branches.length; br++) {
            var fb = bt.branches[br];
            var bs = fb.scale;
            drawBoltPass(fb.pts, 12.0 * bs, 'rgba(110,160,255,' + (0.18 * env * bs).toFixed(3) + ')');
            drawBoltPass(fb.pts, 4.5 * bs, 'rgba(170,220,255,' + (0.48 * env).toFixed(3) + ')');
            drawBoltPass(fb.pts, 1.5 * bs, 'rgba(255,255,255,' + (0.92 * env).toFixed(3) + ')');
          }
        }
        fxCtx.restore();
      }
    }

    // 4. Multi-Depth Snowfall
    if (activePreset.snow > 0.05) {
      var sCount = Math.min(snowflakes.length, Math.round(snowflakes.length * Math.min(1.2, activePreset.snow * inten)));
      for (var j = 0; j < sCount; j++) {
        var f = snowflakes[j];
        f.y += f.vy * dt;
        f.x += (Math.sin(t * 1.15 + f.phase) * f.sway + 22 * activePreset.wind * gust) * dt;
        if (f.y > height + 20) { f.y = -20; f.x = Math.random() * width; }
        if (f.x > width + 20) f.x = -20;
        if (f.x < -20) f.x = width + 20;
        fxCtx.globalAlpha = f.alpha;
        var spr = f.tier === 2 ? snowBokehSprite : snowSprite;
        fxCtx.drawImage(spr, f.x - f.r, f.y - f.r, f.r * 2, f.r * 2);
      }
      fxCtx.globalAlpha = 1;
    }
  }

  function lerpVal(a, b, t) { return a + (b - a) * t; }
  function lerpVec(a, b, t) {
    a[0] = lerpVal(a[0], b[0], t);
    a[1] = lerpVal(a[1], b[1], t);
    a[2] = lerpVal(a[2], b[2], t);
  }

  function stepPreset(dt) {
    var k = Math.min(1, dt * 1.8);
    lerpVec(activePreset.skyTop, targetPreset.skyTop, k);
    lerpVec(activePreset.skyHorizon, targetPreset.skyHorizon, k);
    lerpVec(activePreset.cloudColor, targetPreset.cloudColor, k);
    lerpVec(activePreset.cloudShadow, targetPreset.cloudShadow, k);
    lerpVec(activePreset.sunColor, targetPreset.sunColor, k);
    lerpVec(activePreset.sunlightColor, targetPreset.sunlightColor, k);
    lerpVec(activePreset.sunGlare, targetPreset.sunGlare, k);
    lerpVec(activePreset.sunDir, targetPreset.sunDir, k);
    activePreset.coverage = lerpVal(activePreset.coverage, targetPreset.coverage, k);
    activePreset.wind = lerpVal(activePreset.wind, targetPreset.wind, k);
    activePreset.night = lerpVal(activePreset.night, targetPreset.night, k);
    activePreset.fog = lerpVal(activePreset.fog, targetPreset.fog, k);
    activePreset.beams = lerpVal(activePreset.beams, targetPreset.beams, k);
    activePreset.rain = lerpVal(activePreset.rain, targetPreset.rain, k);
    activePreset.snow = lerpVal(activePreset.snow, targetPreset.snow, k);
    activePreset.storm = lerpVal(activePreset.storm, targetPreset.storm, k);
  }

  function drawGL(t) {
    if (!glReady) return;
    gl.viewport(0, 0, glCanvas.width, glCanvas.height);
    gl.useProgram(glProg);
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.enableVertexAttribArray(uLoc.aPos);
    gl.vertexAttribPointer(uLoc.aPos, 2, gl.FLOAT, false, 0, 0);

    gl.uniform2f(uLoc.uRes, glCanvas.width, glCanvas.height);
    gl.uniform2f(uLoc.uMouse, camX, camY);
    gl.uniform1f(uLoc.uTime, t);
    gl.uniform1f(uLoc.uWind, activePreset.wind);
    gl.uniform1f(uLoc.uCoverage, activePreset.coverage);
    gl.uniform1f(uLoc.uNight, activePreset.night);
    gl.uniform1f(uLoc.uFog, activePreset.fog);
    gl.uniform1f(uLoc.uLightning, lightningFlash);
    gl.uniform1f(uLoc.uSheetFlash, sheetFlash);
    gl.uniform1f(uLoc.uRain, activePreset.rain);
    gl.uniform2f(uLoc.uBoltPos, boltUvX, boltUvY);
    var shift = 0.45 * activePreset.wind * t + 120.0;
    gl.uniform3f(uLoc.uCloudShift, 0.5 * shift, 0.01 * shift, 1.0 * shift);
    gl.uniform1f(uLoc.uCloudBias, -0.95 + 0.80 * activePreset.coverage);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, noiseTex);
    gl.uniform1i(uLoc.uNoise, 0);
    gl.uniform3fv(uLoc.uSkyTop, activePreset.skyTop);
    gl.uniform3fv(uLoc.uSkyHorizon, activePreset.skyHorizon);
    gl.uniform3fv(uLoc.uCloudColor, activePreset.cloudColor);
    gl.uniform3fv(uLoc.uCloudShadow, activePreset.cloudShadow);
    gl.uniform3fv(uLoc.uSunColor, activePreset.sunColor);
    gl.uniform3fv(uLoc.uSunlight, activePreset.sunlightColor);
    gl.uniform3fv(uLoc.uSunGlare, activePreset.sunGlare);
    gl.uniform3fv(uLoc.uSunDir, activePreset.sunDir);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  // ---------- Weather API + 30-Minute Cache ----------
  var CACHE_KEY = 'arkuzo_live_weather_v1';
  var CACHE_TTL_MS = 30 * 60 * 1000;

  function parseLocationOpt() {
    if (!cfg.locationRaw) return null;
    try {
      var o = JSON.parse(cfg.locationRaw);
      if (o && typeof o.lat === 'number' && typeof o.lon === 'number') return o;
    } catch (e) {}
    return null;
  }

  function mapWmoToPreset(code, isDay, sunriseIso, sunsetIso) {
    // Golden hour check within +-55 mins of sunrise/sunset
    var nowMs = Date.now();
    var isGolden = false;
    try {
      if (sunriseIso && sunsetIso) {
        var sr = Date.parse(sunriseIso);
        var ss = Date.parse(sunsetIso);
        if (Math.abs(nowMs - sr) < 55 * 60 * 1000 || Math.abs(nowMs - ss) < 55 * 60 * 1000) {
          isGolden = true;
        }
      }
    } catch (e) {}

    if (code >= 95) return { key: 'Thunderstorm', label: 'Thunderstorm' };
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { key: 'Snowfall', label: 'Snowfall' };
    if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return { key: 'Heavy Rain', label: 'Rain' };
    if (code === 45 || code === 48) return { key: 'Misty Fog', label: 'Foggy' };
    if (code === 0) {
      if (!isDay) return { key: 'Starry Night', label: 'Clear Night' };
      return isGolden ? { key: 'Golden Sunset', label: 'Golden Hour' } : { key: 'Clear Day', label: 'Clear Sky' };
    }
    if (!isDay) return { key: 'Starry Night', label: 'Cloudy Night' };
    if (isGolden) return { key: 'Golden Sunset', label: 'Golden Clouds' };
    return { key: 'Partly Cloudy', label: code >= 3 ? 'Overcast' : 'Partly Cloudy' };
  }

  function formatTemp(c) {
    if (c == null || isNaN(c)) return '--°';
    if (cfg.units.indexOf('Fahrenheit') !== -1) {
      return Math.round(c * 9 / 5 + 32) + '°F';
    }
    return Math.round(c) + '°C';
  }

  function updateHudAndPreset() {
    var mode = cfg.weatherMode;
    var presetKey = mode;
    var condText = mode;
    var iconKey = (PRESETS[mode] && PRESETS[mode].icon) || 'partly-cloudy';

    if (mode === 'Auto (Live)') {
      if (liveWeather) {
        var mapped = mapWmoToPreset(liveWeather.code, liveWeather.isDay, liveWeather.sunrise, liveWeather.sunset);
        presetKey = mapped.key;
        condText = mapped.label;
        iconKey = PRESETS[presetKey].icon;
      } else {
        presetKey = 'Partly Cloudy';
        condText = 'Fetching weather...';
      }
    }

    targetPreset = PRESETS[presetKey] || PRESETS['Partly Cloudy'];
    if (hudIconEl) hudIconEl.innerHTML = SVG_ICONS[iconKey] || SVG_ICONS['partly-cloudy'];
    if (hudCondEl) hudCondEl.textContent = condText;

    if (liveWeather) {
      hudTempEl.textContent = formatTemp(liveWeather.tempC);
      hudFeelsEl.textContent = formatTemp(liveWeather.feelsC);
      hudWindEl.textContent = Math.round(liveWeather.windKmh) + ' km/h';
      hudHumEl.textContent = Math.round(liveWeather.humidity) + '%';
      hudLocEl.textContent = liveWeather.locName || 'Local Weather';
    } else {
      hudTempEl.textContent = mode === 'Auto (Live)' ? '--°' : (presetKey === 'Snowfall' ? '-2°C' : (presetKey === 'Clear Day' ? '22°C' : '16°C'));
      hudFeelsEl.textContent = '--°';
      hudWindEl.textContent = Math.round(targetPreset.wind * 14) + ' km/h';
      hudHumEl.textContent = presetKey === 'Heavy Rain' ? '88%' : '54%';
      hudLocEl.textContent = mode === 'Auto (Live)' ? 'Locating...' : 'Preview · ' + mode;
    }
  }

  function fetchWeatherFor(loc, forceRefresh) {
    try {
      if (!forceRefresh) {
        var cachedRaw = localStorage.getItem(CACHE_KEY);
        if (cachedRaw) {
          var cached = JSON.parse(cachedRaw);
          if (cached && cached.ts && (Date.now() - cached.ts) < CACHE_TTL_MS &&
              Math.abs(cached.lat - loc.lat) < 0.05 && Math.abs(cached.lon - loc.lon) < 0.05) {
            liveWeather = cached.data;
            updateHudAndPreset();
            return;
          }
        }
      }
    } catch (e) {}

    var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + loc.lat + '&longitude=' + loc.lon +
      '&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day&daily=sunrise,sunset&timezone=auto';

    fetch(url).then(function (r) { return r.json(); }).then(function (d) {
      if (!d || !d.current) return;
      var cur = d.current;
      var daily = d.daily || {};
      liveWeather = {
        tempC: cur.temperature_2m,
        feelsC: cur.apparent_temperature,
        humidity: cur.relative_humidity_2m,
        code: cur.weather_code,
        windKmh: cur.wind_speed_10m,
        isDay: cur.is_day === 1,
        sunrise: (daily.sunrise && daily.sunrise[0]) || null,
        sunset: (daily.sunset && daily.sunset[0]) || null,
        locName: loc.name || 'Local Weather'
      };
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify({ ts: Date.now(), lat: loc.lat, lon: loc.lon, data: liveWeather }));
      } catch (e) {}
      updateHudAndPreset();
    }).catch(function () {});
  }

  function refreshWeather(forceRefresh) {
    if (isPaused || document.hidden) {
      refreshPending = refreshPending || forceRefresh;
      return;
    }
    var manualLoc = parseLocationOpt();
    if (manualLoc) {
      fetchWeatherFor(manualLoc, forceRefresh);
      return;
    }

    // Auto IP fallback when no location saved yet
    try {
      var cachedRaw = localStorage.getItem(CACHE_KEY);
      if (!forceRefresh && cachedRaw) {
        var cached = JSON.parse(cachedRaw);
        if (cached && cached.ts && (Date.now() - cached.ts) < CACHE_TTL_MS && cached.data) {
          liveWeather = cached.data;
          updateHudAndPreset();
          return;
        }
      }
    } catch (e) {}

    fetch('https://ipwho.is/').then(function (r) { return r.json(); }).then(function (ip) {
      if (ip && ip.latitude && ip.longitude) {
        fetchWeatherFor({
          lat: Number(ip.latitude),
          lon: Number(ip.longitude),
          name: ip.city ? (ip.city + (ip.country ? ', ' + ip.country : '')) : 'Local Weather'
        }, true);
      }
    }).catch(function () {
      fetch('https://get.geojs.io/v1/ip/geo.json').then(function (r) { return r.json(); }).then(function (g) {
        if (g && g.latitude && g.longitude) {
          fetchWeatherFor({
            lat: Number(g.latitude),
            lon: Number(g.longitude),
            name: g.city ? (g.city + (g.country ? ', ' + g.country : '')) : 'Local Weather'
          }, true);
        }
      }).catch(function () {});
    });
  }

  // ---------- Preview Mode (?preview=day|sunset|rain|storm|snow|night) ----------
  var previewMatch = window.location.search.match(/[?&]preview=([a-z]+)/i);
  var noHudMatch = window.location.search.indexOf('nohud=1') !== -1;
  if (previewMatch) {
    if (clockEl) clockEl.hidden = noHudMatch;
    if (hudEl) hudEl.hidden = noHudMatch;
    var pm = previewMatch[1].toLowerCase();
    var map = {
      day: { mode: 'Clear Day', temp: 22, feels: 21, wind: 11, hum: 46, cond: 'Clear Sky', loc: 'Berlin, Germany' },
      sunset: { mode: 'Golden Sunset', temp: 19, feels: 18, wind: 14, hum: 58, cond: 'Golden Hour', loc: 'Zurich, Switzerland' },
      rain: { mode: 'Heavy Rain', temp: 12, feels: 10, wind: 24, hum: 89, cond: 'Heavy Rain', loc: 'London, UK' },
      storm: { mode: 'Thunderstorm', temp: 14, feels: 12, wind: 42, hum: 94, cond: 'Thunderstorm', loc: 'Hamburg, Germany' },
      snow: { mode: 'Snowfall', temp: -3, feels: -7, wind: 12, hum: 84, cond: 'Snowfall', loc: 'Oslo, Norway' },
      night: { mode: 'Starry Night', temp: 9, feels: 8, wind: 8, hum: 62, cond: 'Clear Night', loc: 'Vienna, Austria' }
    };
    var pv = map[pm] || map.day;
    cfg.weatherMode = pv.mode;
    liveWeather = { tempC: pv.temp, feelsC: pv.feels, windKmh: pv.wind, humidity: pv.hum, locName: pv.loc, code: 0, isDay: pm !== 'night' };
    targetPreset = PRESETS[pv.mode];
    activePreset = clonePreset(targetPreset);
    updateHudAndPreset();
    if (hudCondEl) hudCondEl.textContent = pv.cond;
    if (pm === 'storm') {
      spawnLightningBolt(0.0);
      bolts[0].duration = 3.2;
      nextBoltAt = 4.2;
    }
  }
  document.addEventListener('DOMContentLoaded', syncClock);
  syncTimers();

  // ---------- Render Loop ----------
  var simTime = 0;
  var lastNow = 0;
  var rafId = 0;
  var timerId = 0;

  function scheduleNext(now, minStep) {
    if (isPaused || document.hidden) return;
    if (minStep <= 10) {
      rafId = requestAnimationFrame(frame);
      return;
    }
    var wait = minStep - (now - lastNow) - 4;
    if (wait > 5) {
      timerId = setTimeout(function () {
        timerId = 0;
        if (!isPaused && !document.hidden && !rafId) {
          rafId = requestAnimationFrame(frame);
        }
      }, Math.floor(wait));
    } else {
      rafId = requestAnimationFrame(frame);
    }
  }

  function frame(now) {
    rafId = 0;
    if (isPaused || document.hidden) return;
    var targetFps = isIdle ? 24 : 60;
    var minStep = 1000 / targetFps;

    if (!lastNow || now - lastNow >= minStep - 1.5) {
      var dt = lastNow ? Math.min(0.1, (now - lastNow) / 1000) : 0.016;
      lastNow = now;
      simTime += dt;

      var ease = 1 - Math.exp(-dt * 3.0);
      camX += (mouseX - camX) * ease;
      camY += (mouseY - camY) * ease;
      lightningFlash = Math.max(0, lightningFlash - dt * 4.0);
      sheetFlash = Math.max(0, sheetFlash - dt * 3.0);

      stepPreset(dt);
      drawGL(simTime);
      drawFX(simTime, dt);
    }
    scheduleNext(now, minStep);
  }

  function startLoop() {
    if (timerId) {
      clearTimeout(timerId);
      timerId = 0;
    }
    if (!rafId && !isPaused && !document.hidden) {
      lastNow = 0;
      rafId = requestAnimationFrame(frame);
    }
  }

  document.addEventListener('visibilitychange', function () {
    syncTimers();
    if (document.hidden) {
      if (timerId) { clearTimeout(timerId); timerId = 0; }
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    } else if (!isPaused) {
      startLoop();
    }
  });

  if (window.arkuzo) {
    if (window.arkuzo.onPause) {
      window.arkuzo.onPause(function (paused) {
        isPaused = !!paused;
        syncTimers();
        if (isPaused) {
          if (timerId) { clearTimeout(timerId); timerId = 0; }
          if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
        } else {
          startLoop();
        }
      });
    }
    if (window.arkuzo.onIdle) {
      window.arkuzo.onIdle(function (idle) { isIdle = !!idle; });
    }
    if (window.arkuzo.onOverlay) {
      window.arkuzo.onOverlay(function (ov) {
        if (!ov || previewMatch) return;
        if (!cfg.locationRaw && ov.weatherLocation) {
          cfg.locationRaw = String(ov.weatherLocation || '');
          refreshWeather(false);
        }
      });
    }
  }

  function applyOption(id, val) {
    if (id === 'location') {
      cfg.locationRaw = String(val || '');
      if (!previewMatch) refreshWeather(true);
    } else if (id === 'weatherMode') {
      cfg.weatherMode = String(val || 'Auto (Live)');
      updateHudAndPreset();
    } else if (id === 'units') {
      cfg.units = String(val || 'Celsius (°C)');
      updateHudAndPreset();
    } else if (id === 'intensity') {
      cfg.intensity = Math.max(30, Math.min(150, Number(val) || 100));
    } else if (previewMatch && id === 'showHud') {
      cfg.showHud = val === true || String(val).toLowerCase() === 'true';
      if (hudEl) hudEl.hidden = !cfg.showHud;
    } else if (previewMatch && id === 'showClock') {
      cfg.showClock = val === true || String(val).toLowerCase() === 'true';
      if (clockEl) clockEl.hidden = !cfg.showClock;
      syncClock();
    } else if (previewMatch && id === 'hudOpacity') {
      cfg.hudOpacity = Math.max(20, Math.min(100, Number(val) || 72));
      if (hudEl) hudEl.style.setProperty('--hud-alpha', (cfg.hudOpacity / 100).toFixed(2));
    }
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

  if (previewMatch) {
    drawGL(2.0);
    drawFX(2.0, 0.016);
  }
  startLoop();
})();
