/* Alpine Lake: a lake valley baked with separate lights, relit every frame by the weather above it. */
(() => {
  const FULL = 2560, BOLT = .0055, GLOW = .16, SNAP = 7, ROWS = 26, SNOW_TIME = 70, G = window.GLSL;
  const MODES = {'Auto (Live)':1, 'Clear Day':['Clear','midday'], 'Golden Sunset':['Partly cloudy','evening'], 'Starry Night':['Clear','night'], 'Partly Cloudy':['Partly cloudy'],
    'Heavy Rain':['Rain'], 'Thunderstorm':['Thunderstorm'], 'Snowfall':['Snow'], 'Misty Fog':['Fog']};
  const TIMES = {'Automatic':1, 'Morning':'morning', 'Midday':'midday', 'Evening':'evening', 'Night':'night'}, PICK = {weatherMode:MODES, timeOfDay:TIMES};
  const cfg = {weatherMode:'Auto (Live)', timeOfDay:'Automatic', intensity:100, fps:60};
  const rad = Math.PI / 180, dir = (a, e) => [Math.sin(a * rad) * Math.cos(e * rad), Math.cos(a * rad) * Math.cos(e * rad), Math.sin(e * rad)];
  // zenith, horizon, glow around the sun, light on the clouds, light of the open sky, strength of the baked suns [noon, morning, evening]
  const LIGHTS = {
    morning: {zen:[.20,.40,.78], hor:[.98,.80,.66], glow:[1.5,.92,.50], sun:[1.75,1.22,.78], amb:[.52,.62,.86], map:[0,1,0], lamp:.18, stars:0, expo:.98, disc:0, mist:.30, at:dir(58,15)},
    midday:  {zen:[.13,.34,.80], hor:[.62,.80,1.0], glow:[.80,.82,.80], sun:[1.85,1.72,1.50], amb:[.56,.70,.98], map:[1,0,0], lamp:0, stars:0, expo:.92, disc:0, mist:0, at:dir(-60,44)},
    evening: {zen:[.17,.24,.54], hor:[1.15,.66,.40], glow:[2.6,1.15,.42], sun:[2.5,1.18,.50], amb:[.48,.46,.70], map:[0,0,1], lamp:.62, stars:0, expo:1.0, disc:1, mist:.12, at:dir(3.8,6.6)},
    night:   {zen:[.007,.014,.040], hor:[.030,.055,.105], glow:[.075,.105,.17], sun:[.17,.24,.38], amb:[.050,.078,.150], map:[0,0,1], lamp:1.0, stars:1, expo:1.45, disc:1, mist:.18, at:dir(-9,17)}};
  const VEC = ['zen','hor','glow','sun','amb','map','at'], NUM = ['lamp','stars','expo','disc','mist'];
  const canvas = document.querySelector('canvas'), gl = canvas.getContext('webgl2', {alpha:false, antialias:false, depth:false, stencil:false, powerPreference:'default'});
  let ready = false, paused = false, idle = false, epoch = 0, timer = 0, frame = 0, previous = 0, deadline = 0, clock = 0, time = 0, lamps = 1;
  let P = {}, noise2, noise3, sky, mirror, sets = {}, snaps = [], crop = [0,0,1,1], wide = FULL, boltBuf, boltCount = 0, boltSoft = 0, half = false;
  let goal = null, W = null, sun = null, snowCover = 0, wet = 0, run = [0,0], drift = [0,0], strikes = [], wait = 3, flash = 0, strike = [0,.2,14,0], bolts = false;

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
  const into = t => { gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fb : null); gl.viewport(0, 0, t ? t.w : canvas.width, t ? t.h : canvas.height); };
  const quad = () => gl.drawArrays(gl.TRIANGLES, 0, 3);
  const free = t => { if (t) { gl.deleteTexture(t.id); if (t.fb) gl.deleteFramebuffer(t.fb); } };

  async function picture(name, w) {
    const r = await fetch('art/' + name + '.webp?v=1.1.0'); if (!r.ok) throw Error(name);
    return createImageBitmap(await r.blob(), {imageOrientation:'flipY', premultiplyAlpha:'none', colorSpaceConversion:'none', ...(w ? {resizeWidth:w, resizeHeight:Math.round(w * 9 / 16), resizeQuality:'high'} : {})});
  }
  function upload(image, format = gl.RGBA8, layout = gl.RGBA) {
    const t = texture(image.width, image.height, format); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, layout, gl.UNSIGNED_BYTE, image); image.close(); return t;
  }
  function pack(kind, images, mip) {
    const parts = images.map(i => upload(i, gl.RGB8, gl.RGB)), t = target(parts[0].w, parts[0].h, gl.RGBA8, false, mip);
    into(t); gl.disable(gl.BLEND); const loc = use('pack', {}, {a:parts[0], b:parts[1], c:parts[2] || parts[0], d:parts[3] || parts[0]}); gl.uniform1i(loc('uKind'), kind); quad(); parts.forEach(free);
    if (mip) { gl.bindTexture(gl.TEXTURE_2D, t.id); gl.generateMipmap(gl.TEXTURE_2D); }
    return t;
  }
  // One season: the landscape and its mirror image, each as colour, four lights, lamps with depth.
  function season(name) {
    if (sets[name]) return sets[name].loading;
    const born = epoch, set = sets[name] = {ok:false}, list = [];
    for (const v of ['main','refl']) for (const p of ['color','sky','noon','morning','evening','lamps','depth']) list.push(picture(`${v}_${name}_${p}`, v === 'main' && wide < FULL ? wide : 0));
    return set.loading = Promise.all([...list, picture(name + '_masks'), picture('water')]).then(a => {
      if (born !== epoch || sets[name] !== set || gl.isContextLost()) { a.forEach(i => i.close()); return; }
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      [set.color, set.light, set.lamp] = [upload(a[0]), pack(0, a.slice(1, 5)), pack(1, a.slice(5, 7), true)];
      [set.rcolor, set.rlight, set.rlamp] = [upload(a[7]), pack(0, a.slice(8, 12)), pack(1, a.slice(12, 14))];
      const w = a[15]; set.mask = (() => { const m = upload(a[14], gl.RGB8, gl.RGB), q = upload(w, gl.RGB8, gl.RGB), t = target(q.w, q.h, gl.RGBA8); into(t); gl.uniform1i(use('pack', {}, {a:m, b:q, c:m, d:m})('uKind'), 1); quad(); free(m); free(q); return t; })();
      set.ok = true;
    }).catch(e => { delete sets[name]; if (name === 'green') throw e; });
  }
  function drop(name) { const s = sets[name]; if (!s || !s.ok) return; for (const k of ['color','light','lamp','rcolor','rlight','rlamp','mask']) free(s[k]); delete sets[name]; }

  // ---- what the weather asks for
  function plan() {
    const live = Sky.now(), pick = MODES[cfg.weatherMode], k = cfg.intensity / 100;
    const base = pick === 1 ? (live ? Sky.fromCode(live.code) : Sky.SKY['Partly cloudy']) : Sky.SKY[pick[0]], w = {...base};
    if (pick === 1 && live) {
      if (Number.isFinite(live.cover) && !w.rain && !w.snow && w.fog < 1) { w.cover = Math.max(.12, Math.min(.95, live.cover / 100 * .95)); w.grey = Math.max(0, Math.min(1, (w.cover - .55) / .35)) * .9; }
      if (Number.isFinite(live.wind)) w.wind = Math.max(.25, Math.min(2.4, live.wind / 17));
    }
    if (cfg.weatherMode === 'Golden Sunset') w.cover = .44;
    w.rain = Math.min(1.5, w.rain * k); w.snow = Math.min(1.5, w.snow * k); w.fog = w.fog >= 1 ? Math.min(1.35, .35 + .65 * k) : w.fog * (.5 + .5 * k); w.storm = Math.min(1.5, w.storm * k);
    if (w.rain || w.storm) w.wind *= .6 + .4 * k;
    const fixed = TIMES[cfg.timeOfDay] !== 1 ? TIMES[cfg.timeOfDay] : pick !== 1 && pick[1];
    const share = fixed ? {[fixed]:1} : Sky.light(Date.now(), live && live.rise, live && live.set), l = {};
    for (const n of VEC) l[n] = [0,0,0]; for (const n of NUM) l[n] = 0;
    for (const t in share) { const s = share[t]; if (s) { for (const n of VEC) for (let i = 0; i < 3; i++) l[n][i] += LIGHTS[t][n][i] * s; for (const n of NUM) l[n] += LIGHTS[t][n] * s; } }
    goal = {w, l};
    if (w.snow > 0) season('snow');
  }
  function blend(k) {
    if (!W || k >= 1) { W = {...goal.w}; sun = Object.fromEntries(Object.entries(goal.l).map(([n, v]) => [n, Array.isArray(v) ? [...v] : v])); return; }
    for (const n in W) W[n] += (goal.w[n] - W[n]) * k;
    for (const n of VEC) for (let i = 0; i < 3; i++) sun[n][i] += (goal.l[n][i] - sun[n][i]) * k;
    for (const n of NUM) sun[n] += (goal.l[n] - sun[n]) * k;
  }
  const norm = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); }, mixed = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k), times = (a, k) => a.map(v => v * k);

  // ---- clouds: three snapshots; two are shown cross-faded, the third is drawn a few rows per frame
  function startSnap(s, at) { s.at = at; s.row = 0; s.drift = [drift[0] + W.wind * 11 * wind()[0] * (at - time), drift[1] + W.wind * 11 * wind()[1] * (at - time)]; s.cover = W.cover; s.thick = .62 + .5 * W.grey + .75 * W.storm; s.sun = norm(sun.at); }
  const wind = () => [.90, .28];
  function march(s, rows) {
    const from = Math.floor(s.h * .40); if (s.row >= s.h - from) return true;
    into(s); gl.disable(gl.BLEND); gl.enable(gl.SCISSOR_TEST); gl.scissor(0, from + s.row, s.w, rows); s.row += rows;
    use('cloud', {uTime:0, uCover:s.cover, uThick:s.thick, uSeed:(s.at * .00022) % 1, uSunDir:s.sun, uDrift:s.drift}, {uVol:noise3}); quad(); gl.disable(gl.SCISSOR_TEST); return s.row >= s.h - from;
  }
  function allSnaps() { snaps.forEach((s, i) => { startSnap(s, time + i * SNAP); if (i < 2) march(s, s.h); }); }
  function clouds() {
    if (time >= snaps[1].at) { march(snaps[2], snaps[2].h); snaps.push(snaps.shift()); startSnap(snaps[2], snaps[1].at + SNAP); }
    march(snaps[2], Math.ceil(snaps[2].h * .6 / (SNAP * 24 * .8)));
  }

  // ---- lightning
  function makeBolt(az, el, ground) {
    const out = [], soft = [], asp = 16 / 9;
    const strip = (pts, half, power, depth, to) => {      // a band around the line, joined at the corners
      const N = pts.length - 1, reach = half === BOLT ? 2 : 1, side = pts.map((p, i) => {
        const a = pts[Math.max(0, i - reach)], c = pts[Math.min(N, i + reach)], dx = (c[0] - a[0]) * asp, dy = c[1] - a[1], l = Math.hypot(dx, dy) || 1, f = i / N;
        const b = power * (depth ? 1 - .9 * f : Math.min(1, f * 4) * (1 - .15 * f)), nx = -dy / l * half / asp, ny = dx / l * half;
        return [[p[0] - nx, p[1] - ny, -1, b], [p[0] + nx, p[1] + ny, 1, b]];
      });
      for (let i = 0; i < N; i++) { const v = [...side[i], ...side[i + 1]]; for (const j of [0,1,2,2,1,3]) to.push(...v[j]); }
    };
    const line = (a, b, power, depth) => {
      let pts = [a, b]; const len = Math.hypot((b[0] - a[0]) * asp, b[1] - a[1]);
      for (let n = 0, amp = len * .13; n < (depth ? 5 : 7); n++, amp *= .54) { const q = [pts[0]]; for (let i = 1; i < pts.length; i++) { const p = pts[i - 1], r = pts[i], o = (Math.random() - .5) * 2 * amp, dx = (r[0] - p[0]) * asp, dy = r[1] - p[1], l = Math.hypot(dx, dy) || 1; q.push([(p[0] + r[0]) / 2 - dy / l * o / asp, (p[1] + r[1]) / 2 + dx / l * o], r); } pts = q; }
      strip(pts, BOLT, power, depth, out); if (!depth) strip(pts.filter((p, i) => i % 16 === 0), GLOW, power, 0, soft);
      const N = pts.length - 1;
      for (let i = 0; i < N; i++) {
        const p = pts[i], dx = (b[0] - a[0]) * asp, dy = b[1] - a[1], l = len || 1, f = i / N;
        if (depth < 3 && Math.random() < (depth ? .035 : .075) && f > .15 && f < .8) { const s = (Math.random() < .5 ? -1 : 1) * (.3 + Math.random() * .45), left = len * (1 - f) * (.25 + Math.random() * .5), ca = Math.cos(s), sa = Math.sin(s), ux = dx / l, uy = dy / l; line(p, [p[0] + (ux * ca - uy * sa) * left / asp, p[1] + (ux * sa + uy * ca) * left], power * .5, depth + 1); }
      }
    };
    const x = .5 + Math.tan(az) / .64941 / 2, y = .5 + (Math.tan(el) - .0629) / .36529 / 2; line([x, y], [x + (Math.random() - .5) * .12, ground], 1, 0);
    const data = new Float32Array([...soft, ...out]); boltSoft = soft.length / 4; gl.bindBuffer(gl.ARRAY_BUFFER, boltBuf); gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW); boltCount = data.length / 4;
  }
  function thunder(dt) {
    if (W.storm > .3) { if ((wait -= dt * Math.min(1.4, W.storm)) <= 0) { strikeNow(Math.random() < .62); wait = 3.2 + Math.random() * 8; } }
    flash = 0; strikes = strikes.filter(s => time - s.t < 1.6);
    for (const s of strikes) if (time > s.t) flash += s.a * Math.min(1, (time - s.t) / .02) * (Math.exp(-(time - s.t) * 13) + .16 * Math.exp(-(time - s.t) * 2.6));
  }
  function strikeNow(visible) {
    const gap = Math.random() < .55, az = (gap ? 3.8 + (Math.random() - .5) * 9 : (Math.random() - .5) * 44) * rad, el = (18 + Math.random() * 6) * rad, power = visible ? .75 + Math.random() * .45 : .3 + Math.random() * .35;
    strike = [Math.tan(az), Math.sin(el), visible ? 13 : 7 + Math.random() * 14, 0]; bolts = visible; if (visible) makeBolt(az, el, .405);
    let t = time + .01; for (let i = 0, n = 1 + Math.floor(Math.random() * 2.6); i < n; i++) { strikes.push({t, a:power * (i ? .45 + Math.random() * .5 : 1)}); t += .13 + Math.random() * .22; }   // never more than three pulses a second
  }

  function live(dt) {
    blend(1 - Math.exp(-dt / 2.2));
    const w = wind(); for (let i = 0; i < 2; i++) { run[i] += W.wind * w[i] * dt; drift[i] += W.wind * 11 * w[i] * dt; }
    wet += Math.max(-dt / 90, Math.min(dt / 14, Math.min(1, W.rain * 1.6) - wet)); snowTo(dt);
    thunder(dt); clouds(); lamps = 1 - Math.min(.5, flash * .35) * Math.max(0, Math.sin(time * 47));
    if ((clock += dt) > 30) { clock = 0; plan(); if (snowCover <= 0 && !goal.w.snow && sets.snow) drop('snow'); }
  }
  function snowTo(dt) {
    const want = sets.snow && sets.snow.ok && goal.w.snow > 0 ? 1 : 0;      // settles while it snows, melts away afterwards
    snowCover = Math.max(0, Math.min(1, snowCover + (want ? dt / SNOW_TIME : -dt / 25)));
  }

  function draw() {
    const g = W.grey, dark = 1 - .52 * Math.min(1, W.storm) - .12 * Math.min(1, W.rain), lum = c => c[0] * .25 + c[1] * .6 + c[2] * .15, grey = (c, t, k) => mixed(c, times(t, lum(c) * k), g);
    const nightly = sun.stars, tint = mixed([.92,1,1.07], [.70,.97,1.55], nightly), amb = times(grey(sun.amb, tint, 1.02 + .16 * (1 - nightly)), dark), zen = times(grey(sun.zen, tint, 1.25), dark), hor = times(grey(sun.hor, tint, .86), dark), direct = (1 - g) * (1 - .9 * Math.min(1, W.storm));
    const light = times(sun.sun, .10 + .90 * direct), cast = n => times(sun.sun, sun.map[n] * direct * (n === 2 && nightly > .5 ? .9 : 1)), glow = times(sun.glow, 1 - .8 * g);
    const fogCol = mixed(hor, times(amb, .86), .45 + .3 * g), F = times([.80,.88,1.12], flash * (1.05 - .25 * nightly)), sd = norm(sun.at), w = times(wind(), W.wind), haze = Math.min(1.2, W.fog), mist = Math.min(1.6, sun.mist * (1 - .5 * g) + Math.pow(W.fog, 1.4) * 1.25);
    const all = {uTime:time, uWind:w, uRun:run, uSize:[canvas.width, canvas.height], uCrop:crop, uAmb:amb, uNoon:cast(0), uMorn:cast(1), uEve:cast(2), uFlash:F, uFogCol:fogCol, uGlow:glow, uSunDir:sd, uLamp:Math.max(sun.lamp, (g * .30 + W.storm * .25) * (1 - sun.lamp)) * lamps, uHaze:haze, uMist:mist, uGrey:g, uCloudy:Math.max(0, 1 - Math.abs(W.cover - .5) / .42) * direct, uExpo:sun.expo, uSun:light, uDisc:sun.disc * direct, uZen:zen, uHor:hor, uRain:Math.min(1.3, W.rain), uCover:0, uWet:wet, uStars:nightly * (1 - g), uStrike:strike, uAspect:canvas.width / canvas.height, uGust:[.55 + W.wind * .75, .35 + W.wind * .85, .10 + .16 * W.wind]};
    const green = sets.green, snow = sets.snow && sets.snow.ok && snowCover > 0 ? sets.snow : green; if (snow !== green) all.uCover = snowCover;
    const [A, B] = snaps, k = Math.max(0, Math.min(1, (time - A.at) / (B.at - A.at)));
    gl.disable(gl.BLEND); into(sky); use('sky', {...all, uBlend:[time - A.at, time - B.at, k * k * (3 - 2 * k), 0]}, {uA:A, uB:B, uN:noise2}); quad();
    const lightning = sharp => {
      if (!bolts || flash <= .02) return;
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, sharp ? gl.ONE_MINUS_SRC_ALPHA : gl.ONE); use('bolt', {...all, uSharp:sharp, uPx:1 / (BOLT * canvas.height / crop[3]) * Math.max(1, canvas.height / 1080), uCol:times([.86,.90,1.25], Math.min(1.5, flash) * 5)}, {uC0:green.color, uC1:snow.color});
      gl.bindVertexArray(boltVao); gl.drawArrays(gl.TRIANGLES, sharp ? boltSoft : 0, sharp ? boltCount - boltSoft : boltSoft); gl.bindVertexArray(null); gl.disable(gl.BLEND);
    };
    lightning(0);
    into(mirror); gl.enable(gl.SCISSOR_TEST); gl.scissor(0, 0, mirror.w, Math.ceil(mirror.h * .44)); use('refl', all, {uC0:green.rcolor, uL0:green.rlight, uD0:green.rlamp, uC1:snow.rcolor, uL1:snow.rlight, uD1:snow.rlamp, uN:noise2}); quad(); gl.disable(gl.SCISSOR_TEST);
    into(null); use('main', all, {uC0:green.color, uL0:green.light, uD0:green.lamp, uM0:green.mask, uC1:snow.color, uL1:snow.light, uD1:snow.lamp, uM1:snow.mask, uN:noise2, uSky:sky, uRefl:mirror}); quad(); lightning(1);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const bits = (kind, count, amount) => { if (amount < .02) return; const s = snowCover > .5 ? snow : green, loc = use('bit', {...all, uAmount:Math.min(1, amount), uLamps:SPOTS, uSmoke:[-13.92,42.23,9.5]}, {uD0:s.lamp, uM0:s.mask, uN:noise2}); gl.uniform1i(loc('uKind'), kind); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count); };
    bits(3, 26, 1); bits(2, 900, W.rain * .75); bits(0, 7000, W.rain * .72); bits(1, 6000, W.snow * .8);
  }
  const SPOTS = [5.04,28.88,2.44, -13.96,34.22,2.86, -11.4,35.36,2.86]; let boltVao;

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
  function settle() {
    const born = epoch; plan();
    return Promise.resolve(goal.w.snow > 0 ? season('snow') : 0).then(() => { if (born !== epoch || !sets.green || !sets.green.ok) return; blend(1); wet = Math.min(1, W.rain * 1.6); snowCover = goal.w.snow > 0 && sets.snow ? 1 : 0; allSnaps(); if (ready) draw(); });
  }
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
    wide = Math.min(FULL, Math.ceil(Math.max(canvas.width, canvas.height * full) / 64) * 64);
    free(sky); free(mirror); const s = Math.min(1600, Math.round(wide * .5)), k = Math.min(1920, Math.round(wide * .75)); sky = target(k, Math.round(k * 9 / 16), half ? gl.RGBA16F : gl.RGBA8); mirror = target(s, Math.round(s * 9 / 16), half ? gl.RGBA16F : gl.RGBA8);
  }
  async function init() {
    const born = ++epoch;
    try {
      half = !!gl.getExtension('EXT_color_buffer_float'); sets = {}; P = {}; sky = mirror = null;
      program('pack', G.PACK); program('n2', G.NOISE2); program('n3', G.NOISE3); program('cloud', G.CLOUD); program('sky', G.SKY); program('bolt', G.BOLTF, G.BOLT); program('refl', G.REFL); program('main', G.MAIN); program('bit', G.BITF, G.BIT); check();
      gl.disable(gl.DITHER); sizeCanvas();
      // half floats: 256 steps are too coarse for the slope of calm water
      noise2 = target(512, 512, half ? gl.RGBA16F : gl.RGBA8, true, true); into(noise2); use('n2'); quad(); gl.bindTexture(gl.TEXTURE_2D, noise2.id); gl.generateMipmap(gl.TEXTURE_2D);
      const N = 80; noise3 = {id:gl.createTexture(), kind:gl.TEXTURE_3D}; gl.bindTexture(gl.TEXTURE_3D, noise3.id); gl.texStorage3D(gl.TEXTURE_3D, 1, gl.RG8, N, N, N);
      for (const [a, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.REPEAT], [gl.TEXTURE_WRAP_R, gl.REPEAT]]) gl.texParameteri(gl.TEXTURE_3D, a, v);
      const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, N, N); for (let z = 0; z < N; z++) { gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, noise3.id, 0, z); use('n3', {uZ:(z + .5) / N}); quad(); } gl.deleteFramebuffer(fb);
      snaps = [0,1,2].map(() => target(1600, 900, gl.RGBA8));
      boltBuf = gl.createBuffer(); boltVao = gl.createVertexArray(); gl.bindVertexArray(boltVao); gl.bindBuffer(gl.ARRAY_BUFFER, boltBuf); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0); gl.bindVertexArray(null);
      await season('green'); if (born !== epoch || gl.isContextLost()) return;
      W = sun = null; await settle(); if (born !== epoch) return;
      ready = true; draw(); canvas.style.opacity = 1; restart();
    } catch (e) { if (born === epoch) { console.error('Alpine Lake: ' + e.message); ready = false; fallback(); } }
  }
  let sizing = 0;
  addEventListener('resize', () => { clearTimeout(sizing); sizing = setTimeout(() => { if (!ready) return; const old = wide; sizeCanvas(); if (wide > old) { ready = false; epoch++; for (const n of Object.keys(sets)) drop(n); sets = {}; const born = epoch; season('green').then(settle).then(() => { if (born === epoch) { ready = true; draw(); restart(); } }).catch(fallback); } else draw(); }, 200); });
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); stop(); ready = false; epoch++; });
  canvas.addEventListener('webglcontextrestored', init);
  window.__weather = {jump(s) { for (let i = 0; i < s * 20; i++) { time += .05; live(.05); } draw(); }, bolt() { strikeNow(true); time += .035; thunder(0); draw(); }, set(k, v) { if (k === 'snow') snowCover = v; draw(); }};
  init();
})();
