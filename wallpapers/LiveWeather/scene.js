/* Live Weather: floating above a sea of clouds that is ray marched a sixteenth at a time and lit by the real sky. */
(() => {
  const G = window.GLSL, TX = .70021, TY = .39387, SP = -.1478, CP = .98902, EYE = 2050, DRIFT = 26;
  const ORDER = [0,10,2,8,5,15,7,13,1,11,3,9,4,14,6,12];     // neighbours are never drawn right after each other
  const MODES = {'Auto (Live)':1, 'Clear Day':['Clear','midday'], 'Golden Sunset':['Partly cloudy','evening'], 'Starry Night':['Clear','night'], 'Partly Cloudy':['Partly cloudy'],
    'Heavy Rain':['Rain'], 'Thunderstorm':['Thunderstorm'], 'Snowfall':['Snow'], 'Misty Fog':['Fog']};
  const TIMES = {'Automatic':1, 'Morning':'morning', 'Midday':'midday', 'Evening':'evening', 'Night':'night'}, PICK = {weatherMode:MODES, timeOfDay:TIMES};
  const cfg = {weatherMode:'Auto (Live)', timeOfDay:'Automatic', intensity:100, fps:60};
  const rad = Math.PI / 180, dir = (a, e) => [Math.sin(a * rad) * Math.cos(e * rad), Math.cos(a * rad) * Math.cos(e * rad), Math.sin(e * rad)];
  // zenith, horizon, glow around the sun, light on the clouds, light of the open sky, colour far below
  const LIGHTS = {
    morning: {zen:[.16,.34,.74], hor:[.95,.74,.62], glow:[1.7,.95,.55], sun:[2.5,1.65,1.02], amb:[.24,.31,.54], ground:[.34,.36,.48], stars:0, expo:.70, disc:1, rays:.7, at:dir(-21,8.5)},
    midday:  {zen:[.050,.190,.62], hor:[.44,.67,.96], glow:[.80,.82,.80], sun:[2.42,2.22,1.90], amb:[.135,.235,.47], ground:[.16,.30,.46], stars:0, expo:.60, disc:0, rays:.15, at:dir(-62,27)},
    evening: {zen:[.10,.14,.40], hor:[.92,.40,.24], glow:[2.0,.72,.24], sun:[2.7,1.02,.40], amb:[.20,.19,.38], ground:[.22,.14,.24], stars:0, expo:.80, disc:1, rays:1, at:dir(11,4.6)},
    night:   {zen:[.0022,.0038,.0098], hor:[.0098,.0168,.0300], glow:[.040,.054,.078], sun:[.27,.32,.42], amb:[.022,.033,.062], ground:[.007,.012,.022], stars:1, expo:1.45, disc:1, rays:.4, at:dir(-15,8.8)}};
  const VEC = ['zen','hor','glow','sun','amb','ground','at'], NUM = ['stars','expo','disc','rays'];
  const canvas = document.querySelector('canvas'), gl = canvas.getContext('webgl2', {alpha:false, antialias:false, depth:false, stencil:false, powerPreference:'default'});
  let ready = false, paused = false, idle = false, epoch = 0, timer = 0, frame = 0, previous = 0, deadline = 0, clock = 0, time = 0;
  let P = {}, noise2, noise3, few, seas = [], rays, crop = [0,0,1,1], cell = 0, turn = 0, moved = [0,0], boltBuf, boltVao, boltCount = 0;
  let goal = null, W = null, sun = null, run = [0,0], drift = [0,0], strikes = [], wait = 3, flash = 0, strike = [0,8000,1500,1], bolts = false, fall = 25, fallAt = .5;
  const STARS = 9000;

  const fallback = () => { canvas.style.display = 'none'; };
  function program(name, fragment, vertex = G.QUAD) {
    const p = gl.createProgram();
    for (const [type, text] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) { const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(p, s); gl.deleteShader(s); }
    gl.linkProgram(p); P[name] = {p, at:{}, name};
  }
  function check() {
    for (const k in P) if (!gl.getProgramParameter(P[k].p, gl.LINK_STATUS)) throw Error(k + ': ' + gl.getAttachedShaders(P[k].p).map(s => gl.getShaderInfoLog(s)).join(' ') + gl.getProgramInfoLog(P[k].p));
  }
  function use(name, values = {}, textures = {}) {
    const prog = P[name], loc = n => n in prog.at ? prog.at[n] : prog.at[n] = gl.getUniformLocation(prog.p, n);
    gl.useProgram(prog.p);
    for (const k in values) { const v = values[k], l = loc(k); if (l === null) continue; if (typeof v === 'number') gl.uniform1f(l, v); else if (v.length === 9) gl.uniform3fv(l, v); else gl['uniform' + v.length + 'fv'](l, v); }
    let unit = 0;
    for (const k in textures) { const l = loc(k); if (l === null) continue; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(textures[k].kind || gl.TEXTURE_2D, textures[k].id); gl.uniform1i(l, unit++); }
    return loc;
  }
  function texture(w, h, format, repeat, mip) {
    const id = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, id);
    gl.texStorage2D(gl.TEXTURE_2D, mip ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1, format, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    for (const s of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, s, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    return {id, w, h, mip};
  }
  function target(w, h, format, repeat, mip) {
    const t = texture(w, h, format, repeat, mip); t.fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.id, 0); return t;
  }
  function pair(w, h) {         // light and distance of the clouds
    const t = target(w, h, gl.RGBA16F); t.z = texture(w, h, gl.R16F); gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, t.z.id, 0); gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]); return t;
  }
  const into = t => { gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fb : null); gl.viewport(0, 0, t ? t.w : canvas.width, t ? t.h : canvas.height); };
  const quad = () => gl.drawArrays(gl.TRIANGLES, 0, 3);
  const free = t => { if (t) { gl.deleteTexture(t.id); if (t.fb) gl.deleteFramebuffer(t.fb); } };

  // ---- what the weather asks for
  function plan() {
    const live = Sky.now(), pick = MODES[cfg.weatherMode], k = cfg.intensity / 100;
    const base = pick === 1 ? (live ? Sky.fromCode(live.code) : Sky.SKY['Partly cloudy']) : Sky.SKY[pick[0]], w = {...base};
    if (pick === 1 && live) {
      if (Number.isFinite(live.cover) && !w.rain && !w.snow && w.fog < 1) { const c = Math.max(0, Math.min(1, live.cover / 100)); w.cover = .34 + .62 * c; w.deck = Math.max(0, c - .55) * 1.4; w.grey = Math.max(0, c - .6) * 1.6; }
      if (Number.isFinite(live.wind)) w.wind = Math.max(.25, Math.min(2.4, live.wind / 17));
    }
    w.rain = Math.min(1.5, w.rain * k); w.snow = Math.min(1.5, w.snow * k); w.fog = w.fog >= 1 ? Math.min(1.35, .35 + .65 * k) : w.fog * (.5 + .5 * k); w.storm = Math.min(1.5, w.storm * k);
    if (w.rain || w.storm) w.wind *= .6 + .4 * k;
    const fixed = TIMES[cfg.timeOfDay] !== 1 ? TIMES[cfg.timeOfDay] : pick !== 1 && pick[1];
    const share = fixed ? {[fixed]:1} : Sky.light(Date.now(), live && live.rise, live && live.set), l = {};
    for (const n of VEC) l[n] = [0,0,0]; for (const n of NUM) l[n] = 0;
    for (const t in share) { const s = share[t]; if (s) { for (const n of VEC) for (let i = 0; i < 3; i++) l[n][i] += LIGHTS[t][n][i] * s; for (const n of NUM) l[n] += LIGHTS[t][n] * s; } }
    goal = {w, l};
  }
  function blend(k) {
    if (!W || k >= 1) { W = {...goal.w}; sun = Object.fromEntries(Object.entries(goal.l).map(([n, v]) => [n, Array.isArray(v) ? [...v] : v])); return; }
    for (const n in W) W[n] += (goal.w[n] - W[n]) * k;
    for (const n of VEC) for (let i = 0; i < 3; i++) sun[n][i] += (goal.l[n][i] - sun[n][i]) * k;
    for (const n of NUM) sun[n] += (goal.l[n] - sun[n]) * k;
  }
  const norm = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); }, mixed = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k), times = (a, k) => a.map(v => v * k);

  // ---- clouds: one pixel of every 4 x 4 block per frame, the rest is carried along by the wind
  const wind = () => [.93, -.37];
  function clouds(reset) {
    if (!(cell = (cell + 1) % 16)) turn = (turn + .618034) % 1;      // once per round: every pixel then sees well spread offsets
    const i = ORDER[cell], uCell = [i % 4, i >> 2], [old, now] = seas, uBig = [now.w, now.h];
    gl.disable(gl.BLEND); into(few);
    use('cloud', {uCell, uBig, uDrift:drift, uSunDir:norm(sun.at), uSea:[W.cover, W.top, W.relief, W.tower], uDeck:[W.deck, 2520, 1300], uMorph:time * .00035 % 1, uTurn:turn}, {uVol:noise3, uN:noise2}); quad();
    into(now); use('merge', {uCell, uBig, uMoved:moved, uReset:reset ? 1 : 0}, {uNew:few, uNewZ:few.z, uOld:old, uOldZ:old.z}); quad();
    moved = [0,0]; seas.reverse();
  }
  function allClouds() { for (let i = 0; i < 65; i++) clouds(!i); }

  // ---- lightning
  function makeBolt(az, el, ground) {
    const out = [], asp = 16 / 9;
    const line = (a, b, width, power, depth) => {
      let pts = [a, b]; const len = Math.hypot((b[0] - a[0]) * asp, b[1] - a[1]);
      for (let n = 0, amp = len * .15; n < 6; n++, amp *= .55) { const q = [pts[0]]; for (let i = 1; i < pts.length; i++) { const p = pts[i - 1], r = pts[i], o = (Math.random() - .5) * 2 * amp, dx = (r[0] - p[0]) * asp, dy = r[1] - p[1], l = Math.hypot(dx, dy) || 1; q.push([(p[0] + r[0]) / 2 - dy / l * o / asp, (p[1] + r[1]) / 2 + dx / l * o], r); } pts = q; }
      const N = pts.length - 1;
      for (let i = 0; i < N; i++) {
        const p = pts[i], r = pts[i + 1], dx = (r[0] - p[0]) * asp, dy = r[1] - p[1], l = Math.hypot(dx, dy) || 1, f = i / N, w = Math.max(.0042, width * (1 - .4 * f)), b = power * (depth ? 1 - .8 * f : 1) * Math.min(1, (i + 1) / N * (depth ? 9 : 4)), nx = -dy / l * w / asp, ny = dx / l * w;
        const v = [[p[0] - nx, p[1] - ny, -1, b], [p[0] + nx, p[1] + ny, 1, b], [r[0] - nx, r[1] - ny, -1, b], [r[0] + nx, r[1] + ny, 1, b]]; for (const j of [0,1,2,2,1,3]) out.push(...v[j]);
        if (depth < 3 && Math.random() < (depth ? .025 : .08) && f > .1 && f < .85) { const s = (Math.random() < .5 ? -1 : 1) * (.25 + Math.random() * .6), left = len * (1 - f) * (.25 + Math.random() * .45), ca = Math.cos(s), sa = Math.sin(s), ux = dx / l, uy = dy / l; line(p, [p[0] + (ux * ca - uy * sa) * left / asp, p[1] + (ux * sa + uy * ca) * left], width * .62, power * .60, depth + 1); }
      }
    };
    line([.5 + Math.tan(az) / TX / 2, el], [.5 + Math.tan(az) / TX / 2 + (Math.random() - .5) * .14, ground], .0052, 1, 0);
    const data = new Float32Array(out); gl.bindBuffer(gl.ARRAY_BUFFER, boltBuf); gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW); boltCount = data.length / 4;
  }
  function thunder(dt) {
    if (W.storm > .3) { if ((wait -= dt * Math.min(1.4, W.storm)) <= 0) { strikeNow(Math.random() < .62); wait = 3.2 + Math.random() * 8; } }
    flash = 0; strikes = strikes.filter(s => time - s.t < 1.6);
    for (const s of strikes) if (time > s.t) flash += s.a * Math.min(1, (time - s.t) / .02) * (Math.exp(-(time - s.t) * 13) + .16 * Math.exp(-(time - s.t) * 2.6));
  }
  function strikeNow(visible) {
    const az = (Math.random() - .5) * 52 * rad, far = visible ? 6500 + Math.random() * 4500 : 3500 + Math.random() * 8000, power = visible ? .8 + Math.random() * .45 : .45 + Math.random() * .5;
    const x = Math.tan(az) * far, up = z => { const h = z - EYE, d = far * CP + h * SP; return .5 + (h * CP - far * SP) / (d * TY) / 2; };
    strike = [x, far, visible ? 1500 : 900 + Math.random() * 900, 1]; bolts = visible; if (visible) makeBolt(az, up(2750), up(900));
    let t = time + .01; for (let i = 0, n = 1 + Math.floor(Math.random() * 2.6); i < n; i++) { strikes.push({t, a:power * (i ? .45 + Math.random() * .5 : 1)}); t += .13 + Math.random() * .22; }   // never more than three pulses a second
  }

  function live(dt) {
    blend(1 - Math.exp(-dt / 2.5));
    const w = wind(); for (let i = 0; i < 2; i++) { const d = W.wind * w[i] * dt; run[i] += d; drift[i] += d * DRIFT; moved[i] += d * DRIFT; }
    thunder(dt); clouds();
    if (sun.stars > .9 && (fall -= dt) < -.8) { fall = 25 + Math.random() * 60; fallAt = .2 + .55 * Math.random(); }      // seconds to the next falling star
    if ((clock += dt) > 30) { clock = 0; plan(); }
  }

  function draw() {
    const g = W.grey, nightly = sun.stars, dark = 1 - (.26 * Math.min(1, W.storm) + .20 * Math.min(1, W.rain)) * (1 - .8 * nightly), lum = c => c[0] * .25 + c[1] * .6 + c[2] * .15, grey = (c, t, k) => mixed(c, times(t, lum(c) * k), g);
    const tint = mixed([.80,1,1.26], [.70,.97,1.55], nightly), amb = times(grey(sun.amb, tint, 1.15), dark), zen = times(grey(sun.zen, tint, 1.1), dark), hor = times(grey(sun.hor, tint, .72), dark), direct = (1 - .76 * g) * (1 - .25 * Math.min(1, W.storm));
    // the moon as it stands tonight, "Starry Night" always has a thin one. Without moonlight the stars take over.
    const phase = cfg.weatherMode === 'Starry Night' ? .115 : ((Date.now() / 864e5 - 10962.76) / 29.530588) % 1, full = .5 - .5 * Math.cos(2 * Math.PI * phase), moonlight = 1 - nightly * .48 * (1 - full);
    const fogCol = mixed(hor, times(amb, 1.1), .45 + .3 * g), F = times([.78,.88,1.18], flash * (1.6 - 1.05 * nightly)), sd = norm(sun.at), shafts = sun.rays * (1 - g) * (.6 + W.fog);
    const all = {uTime:time, uWind:times(wind(), W.wind), uRun:run, uSize:[canvas.width, canvas.height], uCrop:crop, uAmb:amb, uSun:times(sun.sun, direct * moonlight), uFlash:F, uFogCol:fogCol, uGlow:times(sun.glow, (1 - .8 * g) * (1 - nightly * .7 * (1 - full))), uSunDir:sd, uHaze:Math.min(1.2, W.fog), uGrey:g, uZen:zen, uHor:hor, uGround:times(grey(sun.ground, tint, .9), dark), uRain:Math.min(1.3, W.rain), uSnowy:Math.min(1.3, W.snow), uStars:nightly * (1 - g), uStrike:strike, uExpo:sun.expo * (1 + .55 * g * nightly) * (1 - .8 * Math.min(1, W.rain) * sd[2] * (1 - nightly)), uDisc:sun.disc * (1 - g), uShafts:shafts, uPhase:phase, uClearSky:1 - .62 * full, uVeil:Math.max(0, 1 - 1.5 * g) * (.55 - .33 * nightly), uGain:nightly * (1 - g) * (1.2 - .45 * full), uFall:[fallAt, .95, Math.min(1, -fall * 2.4), fall < 0 ? Math.max(0, 1 + fall * 1.3) : 0]};
    const sea = seas[0];
    gl.disable(gl.BLEND);
    if (shafts > .01) { into(rays); use('rays', all, {uA:sea}); quad(); }
    into(null); use('main', all, {uA:sea, uZ:sea.z, uN:noise2, uRays:rays}); quad();
    gl.enable(gl.BLEND);
    if (all.uGain > .02) { gl.blendFunc(gl.ONE, gl.ONE); const loc = use('star', all, {uA:sea, uN:noise2}); gl.uniform1i(loc('uCount'), STARS); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, STARS + 1); }
    if (bolts && flash > .02) { gl.blendFunc(gl.ONE, gl.ONE); use('bolt', {uCrop:crop, uCol:times([.86,.90,1.25], Math.min(1.5, flash)), uFar:strike[1]}, {uA:sea, uZ:sea.z}); gl.bindVertexArray(boltVao); gl.drawArrays(gl.TRIANGLES, 0, boltCount); gl.bindVertexArray(null); }
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const bits = (kind, count, amount) => { if (amount < .02) return; const loc = use('bit', {...all, uAmount:Math.min(1, amount)}, {uN:noise2}); gl.uniform1i(loc('uKind'), kind); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count); };
    bits(0, 7000, W.rain * .72); bits(1, 9000, W.snow * .85);
  }

  function stop() { clearTimeout(timer); cancelAnimationFrame(frame); timer = frame = previous = deadline = 0; }
  function schedule() { timer = 0; if (ready && !paused && !document.hidden) frame = requestAnimationFrame(animate); }
  function animate(now) {
    frame = 0;
    if (paused || document.hidden || !ready) return;
    const dt = previous ? Math.min(.1, (now - previous) / 1000) : 0;
    previous = now; time += dt; live(dt); draw();
    deadline = Math.max(now, (deadline || now) + 1000 / (idle ? 24 : cfg.fps));
    timer = setTimeout(schedule, Math.max(0, deadline - performance.now() - 4));
  }
  function online() { Sky.run(ready && !paused && !document.hidden && cfg.weatherMode === 'Auto (Live)'); }
  function restart() {
    stop(); online();
    if (paused && flash && ready) { strikes = []; flash = 0; draw(); }      // never freeze in the middle of a flash
    if (!paused && ready) plan();
    schedule();
  }
  // Paused or just started: show the finished weather at once instead of fading in.
  function settle() { plan(); blend(1); allClouds(); if (ready) draw(); }
  function option({id, value}) {
    if (id === 'location') return Sky.place(value);
    if (!Object.hasOwn(cfg, id)) return;
    if (typeof cfg[id] === 'string') cfg[id] = PICK[id][value] ? value : id === 'weatherMode' ? 'Auto (Live)' : 'Automatic';
    else if (value !== '' && Number.isFinite(+value)) cfg[id] = id === 'fps' ? Math.max(24, Math.min(120, +value)) : Math.max(30, Math.min(150, +value));
    online(); plan();
    if (ready && paused) settle();
  }
  Sky.listen(() => { plan(); if (ready && paused) settle(); });
  if (window.octos?.UserOptions) { const settings = new octos.UserOptions(); settings.on('load', option); settings.on('change', option); }
  window.arkuzo?.onPause(v => { paused = v; restart(); });
  window.arkuzo?.onIdle(v => { idle = v; });
  window.arkuzo?.onOverlay?.(o => { if (o && o.weatherLocation) Sky.place(o.weatherLocation, true); });
  document.addEventListener('visibilitychange', restart);
  if (!gl) return fallback();

  function sizeCanvas() {
    canvas.width = Math.max(2, Math.round(innerWidth * devicePixelRatio)); canvas.height = Math.max(2, Math.round(innerHeight * devicePixelRatio));
    const a = canvas.width / canvas.height, full = 16 / 9, w = a > full ? 1 : a / full, h = a > full ? full / a : 1; crop = [(1 - w) / 2, (1 - h) * .42, w, h];
    for (const t of [few, ...seas]) if (t) { free(t.z); free(t); } free(rays);
    const tall = Math.min(1080, Math.max(360, Math.round(Math.max(canvas.height, canvas.width * 9 / 16) * .75))) & ~3, long = Math.round(tall * 4 / 9) * 4;
    few = pair(long / 4, tall / 4); seas = [pair(long, tall), pair(long, tall)]; rays = target(480, 270, gl.RGBA8);
  }
  function init() {
    epoch++;
    try {
      if (!gl.getExtension('EXT_color_buffer_float')) throw Error('no float pictures'); P = {}; few = rays = null; seas = [];
      program('n2', G.NOISE2); program('n3', G.NOISE3); program('cloud', G.CLOUD); program('merge', G.MERGE); program('rays', G.RAYS); program('main', G.MAIN); program('star', G.STARF, G.STAR); program('bolt', G.BOLTF, G.BOLT); program('bit', G.BITF, G.BIT); check();
      gl.disable(gl.DITHER); sizeCanvas();
      noise2 = target(512, 512, gl.RGBA8, true, true); into(noise2); use('n2'); quad(); gl.bindTexture(gl.TEXTURE_2D, noise2.id); gl.generateMipmap(gl.TEXTURE_2D);
      const N = 80; noise3 = {id:gl.createTexture(), kind:gl.TEXTURE_3D}; gl.bindTexture(gl.TEXTURE_3D, noise3.id); gl.texStorage3D(gl.TEXTURE_3D, 1, gl.RG8, N, N, N);
      for (const [a, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.REPEAT], [gl.TEXTURE_WRAP_R, gl.REPEAT]]) gl.texParameteri(gl.TEXTURE_3D, a, v);
      const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, N, N); for (let z = 0; z < N; z++) { gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, noise3.id, 0, z); use('n3', {uZ:(z + .5) / N}); quad(); } gl.deleteFramebuffer(fb);
      boltBuf = gl.createBuffer(); boltVao = gl.createVertexArray(); gl.bindVertexArray(boltVao); gl.bindBuffer(gl.ARRAY_BUFFER, boltBuf); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null);
      W = sun = null; settle();
      ready = true; draw(); canvas.style.opacity = 1; restart();
    } catch (e) { console.error('Live Weather: ' + e.message); ready = false; fallback(); }
  }
  let sizing = 0;
  addEventListener('resize', () => { clearTimeout(sizing); sizing = setTimeout(() => { if (!ready) return; sizeCanvas(); allClouds(); draw(); }, 200); });
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); stop(); ready = false; epoch++; });
  canvas.addEventListener('webglcontextrestored', init);
  window.__weather = {jump(s) { for (let i = 0; i < s * 20; i++) { time += .05; live(.05); } draw(); }, bolt() { strikeNow(true); time += .035; thunder(0); draw(); }, set(k, v) { W[k] = v; draw(); }};
  init();
})();
