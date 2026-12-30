/* Arkuzo weather engine: one painted place, any light, any weather. Every theme has its own copy of these four files (weather, sound, shaders, engine);
   its place.js says what is special about it and calls Engine(place). Change it in WeatherEngine and copy it with tools/share.py. */
function Engine(place) {
  const canvas = document.querySelector('canvas');
  const gl = canvas.getContext('webgl2', {alpha:false, antialias:false, depth:false, powerPreference:'default'});
  const cfg = {weather:'Auto (Live)', intensity:100, time:'Automatic', sound:false, volume:50, fps:48, ...place.options}, RANGE = {fps:[24, 120], volume:[0, 100]};
  // cloud: how closed; grey: how far cloud takes the sun; dark: light left under the clouds
  const WEATHER = {
    'Clear':{cloud:0, grey:0, dark:1, rain:0, snow:0, fog:.05, wind:.14, storm:0},
    'Partly Cloudy':{cloud:.46, grey:.14, dark:1, rain:0, snow:0, fog:.07, wind:.28, storm:0},
    'Cloudy':{cloud:1, grey:.94, dark:.92, rain:0, snow:0, fog:.13, wind:.34, storm:0},
    'Rain':{cloud:1, grey:1, dark:.70, rain:.85, snow:0, fog:.33, wind:.46, storm:0},
    'Thunderstorm':{cloud:1, grey:1, dark:.46, rain:1.05, snow:0, fog:.27, wind:.95, storm:1},
    'Snowfall':{cloud:1, grey:1, dark:.98, rain:0, snow:.85, fog:.42, wind:.30, storm:0},
    'Fog':{cloud:.96, grey:.96, dark:.95, rain:0, snow:0, fog:1, wind:.08, storm:0}
  };
  const TIMES = {Morning:'morning', Midday:'midday', Evening:'evening', Night:'night'}, HOURS = ['midday', 'evening', 'morning', 'night'];
  // Light on the clouds and colour of the mist, for midday, evening, morning, night: under a clear sky and under cloud (linear light)
  const CLOUD = place.cloud || [[[2.15, 2.2, 2.25], [1.30, .86, .80], [1.15, .95, 1.00], [.085, .125, .200]], [[1.0, 1.0, 1.0], [.50, .47, .52], [.50, .52, .60], [.095, .130, .192]]];
  const FOG = place.fog || [[[.46, .56, .68], [.42, .32, .29], [.42, .42, .46], [.026, .050, .092]], [[.41, .45, .49], [.225, .220, .240], [.225, .245, .275], [.0260, .0385, .0590]]];
  const GLOW = place.glow || [[.05, .05, .045], [.95, .43, .16], [.52, .30, .26], [.004, .010, .018]];      // light that comes in under a closed sky
  const LAND = {W:2688, H:1512}, SKY = {W:2048, H:place.sky || 585}, LIGHTS = {W:896, H:384}, WATER = {W:1280, H:640}, always = place.snow === 'always';
  const state = {midday:0, evening:0, morning:0, night:1, cloud:0, grey:0, dark:1, rain:0, snow:0, cover:always ? 1 : 0, fog:0, wind:.2, aurora:place.aurora ? 1 : 0}, goal = {...state};
  let ready = false, paused = false, idle = false, time = 40, frame = 0, timer = 0, previous = 0, deadline = 0, epoch = 0, checked = 0, storm = 0, turn = 0, hurry = 0, blown = 0, gale = 0, mixed = '';
  let bolt = {x:.5, seed:0, age:99, power:0}, nextBolt = 3;
  let P = {}, T = {}, F = {};
  Ear.place(place.name.toLowerCase().replaceAll(' ', '-'), place.sound);

  function fallback() { canvas.style.visibility = 'hidden'; document.body.style.backgroundImage = ''; }
  function program(f, units, v = VERT) {
    const id = gl.createProgram();
    for (const [type, text] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(id, s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
    }
    gl.linkProgram(id);
    if (!gl.getProgramParameter(id, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(id));
    const u = {};
    for (let i = gl.getProgramParameter(id, gl.ACTIVE_UNIFORMS); i--;) { const name = gl.getActiveUniform(id, i).name; u[name] = gl.getUniformLocation(id, name); }
    gl.useProgram(id);
    for (const name in units) if (u[name]) gl.uniform1i(u[name], units[name]);
    return {id, u};
  }
  function texture(unit, wrap, plain) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    const id = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, id);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, plain ? gl.LINEAR : gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, wrap || gl.CLAMP_TO_EDGE);
    return id;
  }
  function target(unit, size, format) {
    const id = texture(unit), f = gl.createFramebuffer(); gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(size.W)) + 1, format, size.W, size.H);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, id, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw Error('No buffer');
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); return {f, id, unit, ...size};
  }
  const UNITS = {noise:0, land:1, mask:2, clear:3, cloud:4, aurora:5, mirror:13, extra:15}, MIXING = {day:6, sunset:7, grey:8, night:9, snow:14}, ABOVE = {day:10, sunset:11, grey:12, night:12};
  const FILES = {mask:2, 'sky-grey':4, day:6, sunset:7, grey:8, night:9, 'sky-day':10, 'sky-sunset':11, 'sky-night':12, ...(place.snow === true && {snow:14}), ...(place.extra && {[place.extra]:15})};
  function load(name) {
    const born = epoch;
    return fetch(name + '.webp', {cache:'no-cache'}).then(r => { if (!r.ok) throw Error(name + ' ' + r.status); return r.blob(); })
      .then(blob => createImageBitmap(blob, {colorSpaceConversion:'none', premultiplyAlpha:'none', imageOrientation:'flipY'})).then(image => {
        if (born === epoch && !gl.isContextLost()) {
          const front = place.front && name === place.extra, plain = FILES[name] > 4 && !front, rgba = front || name === 'mask'; T[name] = texture(FILES[name], 0, plain);
          gl.texImage2D(gl.TEXTURE_2D, 0, rgba ? gl.RGBA8 : gl.RGB8, rgba ? gl.RGBA : gl.RGB, gl.UNSIGNED_BYTE, image); if (!plain) gl.generateMipmap(gl.TEXTURE_2D);
        }
        image.close();
      });
  }

  // ---- what the light and the weather should be
  function kind(sky) { return sky.storm ? 'Thunderstorm' : sky.rain ? 'Rain' : sky.snow ? 'Snowfall' : sky.fog >= 1 ? 'Fog' : sky.grey > .5 ? 'Cloudy' : sky.grey > .05 ? 'Partly Cloudy' : 'Clear'; }
  function plan() {
    const live = Sky.now(), auto = cfg.weather === 'Auto (Live)', sky = auto && live ? Sky.fromCode(live.code) : null, name = auto ? sky ? kind(sky) : 'Clear' : cfg.weather, w = WEATHER[name], much = cfg.intensity / 100;
    const l = cfg.time === 'Automatic' ? Sky.light(Date.now(), live?.rise, live?.set) : {morning:0, midday:0, evening:0, night:0, [TIMES[cfg.time]]:1};
    for (const h of HOURS) goal[h] = l[h];
    Object.assign(goal, {cloud:w.cloud, grey:w.grey, dark:w.dark, rain:w.rain && Math.min(1.5, (sky ? sky.rain : w.rain) * much), snow:w.snow > .1 ? Math.min(1.3, (sky ? sky.snow : w.snow) * much) : w.snow, cover:always || place.snow && w.snow ? 1 : 0, fog:Math.max(Math.min(1, w.fog * (w.fog > .2 ? .35 + .65 * much : 1)), HOURS.reduce((v, h, n) => v + l[h] * (place.haze?.[n] || 0), 0)), aurora:cfg.aurora ? cfg.strength / 100 : 0,
      wind:Math.min(1.2, (sky && Number.isFinite(live.wind) ? Math.max(.08, live.wind / 45) : w.wind) * (w.storm ? Math.max(1, much) : 1))});
    storm = w.storm * much;
  }
  // The real weather changes slowly, a switch in the app at once
  function follow(dt) { for (const n in goal) { const k = dt === Infinity ? 1 : 1 - Math.exp(-dt * (hurry > 0 ? 10 : 1.1)), d = goal[n] - state[n]; state[n] = Math.abs(d) < .0008 ? goal[n] : state[n] + d * k; } }
  // Lightning: a strike, once more right after it, then a rest
  function thunder(dt) {
    bolt.age += dt;
    if (storm <= 0) { nextBolt = 2 + Math.random() * 3; }
    else if ((nextBolt -= dt) < 0) { bolt = {x:.30 + .42 * Math.random(), seed:Math.random(), age:0, power:.55 + .45 * Math.random()}; nextBolt = (4 + 13 * Math.random()) / Math.max(.4, storm); Ear.thunder(.5 + 2.5 * Math.random(), bolt.power, (bolt.x - .5) * 1.6); }
    const a = bolt.age, one = Math.exp(-a * 9), two = a > .16 ? Math.exp(-(a - .16) * 6) * .8 : 0;
    return a > 2.5 ? [0, 0] : [bolt.power * Math.max(one, two) * (a < .5 ? 1 : 0), bolt.power * Math.max(one, two, .16 * Math.exp(-a * 2.2))];
  }

  // ---- drawing
  function pass(p, to) { gl.useProgram(p.id); gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.f : null); gl.viewport(0, 0, to ? to.W : canvas.width, to ? to.H : canvas.height); gl.drawArrays(gl.TRIANGLES, 0, 3); if (to) { gl.activeTexture(gl.TEXTURE0 + to.unit); gl.generateMipmap(gl.TEXTURE_2D); } }
  const blend = (table, s) => [0, 1, 2].map(i => { let v = 0; HOURS.forEach((h, n) => { v += s[h] * (table[0][n][i] * (1 - s.grey) + table[1][n][i] * s.grey * s.dark); }); return v; });
  function draw(flash) {
    const s = state, key = [...HOURS.map(h => s[h]), s.grey, s.dark, s.cover].map(v => Math.round(v * 400)).join();
    if (key !== mixed) {
      mixed = key;
      for (const [p, to, above] of [[P.mix, F.land, 0], [P.above, F.clear, 1]]) {
        gl.useProgram(p.id); gl.uniform4f(p.u.part, s.midday, s.evening, s.morning, s.night); gl.uniform3f(p.u.dull, s.grey, s.dark, .54 + .32 * s.dark); gl.uniform1f(p.u.cover, s.cover); gl.uniform1i(p.u.above, above); pass(p, to);
      }
    }
    const power = s.aurora * s.night, all = paused || !ready || idle || ++turn % 2;      // lights and reflections move slowly: every second picture is enough
    if (P.aurora && power > .002 && all) { gl.useProgram(P.aurora.id); gl.uniform1f(P.aurora.u.t, time % 10000); pass(P.aurora, F.aurora); }
    const shape = canvas.width / canvas.height / (16 / 9), w = Math.min(1, shape), h = 1 / Math.max(1, shape), low = 1 - h, cloud = blend(CLOUD, s), fog = blend(FOG, s), glow = blend([[[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]], GLOW], s).map(v => v * (1 - .5 * s.fog)), air = s.snow > .1 ? 2.1 : 1.8;
    for (const [p, to] of [...(P.mirror && all ? [[P.mirror, F.mirror]] : []), [P.main], ...(P.front ? [[P.front], ...(s.rain > .01 || s.snow > .005 ? [[P.falling]] : [])] : [])]) {
      const u = p.u;
      gl.useProgram(p.id); gl.uniform1f(u.t, time % 10000); gl.uniform2f(u.blown, blown, gale); gl.uniform2f(u.view, w, h); gl.uniform2f(u.size, canvas.width, canvas.height);
      gl.uniform2f(u.mid, ...place.mid(w, h, low));                              // what stays in view on narrow and on very wide screens
      gl.uniform4f(u.lights, power, s.night, s.cloud, 1 - s.grey); gl.uniform3fv(u.cloudCol, cloud); gl.uniform3fv(u.glow, glow); gl.uniform3fv(u.fogCol, fog); gl.uniform3fv(u.fall, fog.map(v => v * air + .055));
      gl.uniform4f(u.live, s.wind, s.rain, s.snow, s.fog); gl.uniform4f(u.bolt, bolt.x, bolt.seed, flash[0], flash[1]); gl.uniform1f(u.cover, s.cover);
      if (u.own) gl.uniform4f(u.own, ...place.own(s, cfg));
      if (p !== P.front && p !== P.falling) { pass(p, to); continue; }
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      if (p === P.falling) pass(p); else { gl.bindVertexArray(p.list); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, place.front.corners, p.count); gl.bindVertexArray(null); }
      gl.disable(gl.BLEND);
    }
  }
  // Things that stand in front of the picture, back to front: eight numbers each, from place.front.list(random)
  function front(random) {
    const p = program(MAIN(place, 'fragment'), UNITS, MAIN(place, 'vertex')), data = Float32Array.from(place.front.list(random)); p.count = data.length / 8; p.list = gl.createVertexArray();
    gl.bindVertexArray(p.list); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    for (const i of [0, 1]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, i * 16); gl.vertexAttribDivisor(i, 1); }
    gl.bindVertexArray(null); return p;
  }
  function stop() { clearTimeout(timer); cancelAnimationFrame(frame); timer = frame = previous = deadline = 0; }
  function schedule() { timer = 0; if (ready && !paused && !document.hidden) frame = requestAnimationFrame(animate); }
  function animate(at) {
    frame = 0;
    if (paused || document.hidden || !ready) return;
    const dt = previous ? Math.min(.1, (at - previous) / 1000) : 0;
    previous = at; time += dt; hurry -= dt; blown = (blown + state.wind * dt) % 10000; gale = (gale + state.wind * state.wind * dt) % 10000;
    if (Math.abs(time - checked) > 5) { checked = time; plan(); }
    follow(dt); draw(thunder(dt)); Ear.follow(time, state);
    deadline = Math.max(at, (deadline || at) + 1000 / (idle ? 24 : cfg.fps));
    timer = setTimeout(schedule, Math.max(0, deadline - performance.now() - 4));
  }
  const asks = () => cfg.weather === 'Auto (Live)' || cfg.time === 'Automatic';
  // Paused: show the result at once, and never keep a flash on the screen.
  function settle() { plan(); if (ready && !gl.isContextLost()) { follow(Infinity); bolt.age = 99; draw([0, 0]); } }
  function restart() {
    stop(); const on = ready && !paused && !document.hidden;
    if (on) plan(); else if (ready) settle();      // a change half done is finished
    Sky.run(on && asks()); Ear.listen(on && cfg.sound, cfg.volume); schedule();
  }
  function option({id, value}) {
    if (id === 'location') Sky.place(value);
    else if (!Object.hasOwn(cfg, id)) return;
    else if (id === 'weather') cfg.weather = Object.hasOwn(WEATHER, value) ? value : 'Auto (Live)';
    else if (id === 'time') cfg.time = Object.hasOwn(TIMES, value) ? value : 'Automatic';
    else if (typeof cfg[id] === 'boolean') cfg[id] = value === true || value === 'true';
    else if (value !== '' && value !== null && Number.isFinite(+value)) { const [a, b] = RANGE[id] || [30, 150]; cfg[id] = Math.max(a, Math.min(b, +value)); }
    if (!ready) return;
    if (paused) settle(); else { hurry = 1; plan(); Sky.run(!document.hidden && asks()); Ear.listen(!document.hidden && cfg.sound, cfg.volume); }
  }
  if (window.octos?.UserOptions) { const settings = new octos.UserOptions(); settings.on('load', option); settings.on('change', option); }
  window.arkuzo?.onPause(v => { paused = v; restart(); });
  window.arkuzo?.onIdle(v => { idle = v; });
  window.arkuzo?.onOverlay?.(o => { if (o && o.weatherLocation) Sky.place(o.weatherLocation, true); });
  Sky.listen(() => { plan(); if (ready && paused) settle(); });
  document.addEventListener('visibilitychange', restart);
  if (!gl) return fallback();

  const screen = () => [innerWidth, innerHeight].map(v => Math.max(2, Math.round(v * devicePixelRatio)));
  async function init() {
    const born = ++epoch;
    try {
      T = {}; mixed = ''; [canvas.width, canvas.height] = screen();
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      let seed = 7;
      const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647, N = 256, sum = new Float32Array(N * N * 4), ease = v => v * v * (3 - 2 * v);
      for (let cells = 8, gain = .54; cells <= 64; cells *= 2, gain *= .5) {   // tileable soft noise
        const grid = Float32Array.from({length:cells * cells * 4}, random), step = N / cells;
        for (let y = 0, i = 0; y < N; y++) for (let x = 0; x < N; x++) {
          const a = Math.floor(x / step), b = Math.floor(y / step), u = ease(x / step - a), v = ease(y / step - b), a1 = (a + 1) % cells, b1 = (b + 1) % cells;
          for (let c = 0; c < 4; c++, i++) {
            const g = (p, q) => grid[(q * cells + p) * 4 + c];
            sum[i] += gain * ((g(a, b) * (1 - u) + g(a1, b) * u) * (1 - v) + (g(a, b1) * (1 - u) + g(a1, b1) * u) * v);
          }
        }
      }
      texture(0, gl.REPEAT); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, Uint8Array.from(sum, v => Math.max(0, Math.min(255, (v - .506) * 330 + 128)))); gl.generateMipmap(gl.TEXTURE_2D);
      const light = gl.getExtension('EXT_color_buffer_float') && gl.getExtension('OES_texture_float_linear') !== undefined ? gl.R11F_G11F_B10F : gl.RGBA8, main = MAIN(place);
      F = {land:target(1, LAND, gl.RGBA8), clear:target(3, SKY, gl.RGBA8), ...(place.aurora && {aurora:target(5, LIGHTS, light)}), ...(place.lake && {mirror:target(13, WATER, light)})};
      P = {mix:program(place.snow === true ? MIX.replace('\n', '\n#define SNOW\n') : MIX, MIXING), above:program(MIX, ABOVE), ...(place.aurora && {aurora:program(AURORA, UNITS)}), ...(place.lake && {mirror:program(main.replace('\n', '\n#define MIRROR\n'), UNITS)}), main:program(place.front ? main.replace('\n', '\n#define DRY\n') : main, UNITS), ...(place.front && {front:front(random), falling:program(main.replace('\n', '\n#define FALLING\n'), UNITS)})};
      await Promise.all(Object.keys(FILES).map(load));
      if (born !== epoch || gl.isContextLost()) return;
      [canvas.width, canvas.height] = screen();
      plan(); follow(Infinity); draw([0, 0]); ready = true;
      canvas.style.visibility = 'visible'; document.body.style.backgroundImage = 'none';
      restart();
    } catch (error) { if (born === epoch) { ready = false; Ear.listen(false, 0); fallback(); console.error(error); } }
  }
  addEventListener('resize', () => { if (ready) { [canvas.width, canvas.height] = screen(); draw([0, 0]); } });     // at once, a resized canvas is empty
  canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); epoch++; ready = false; stop(); Ear.listen(false, 0); Sky.run(false); fallback(); });
  canvas.addEventListener('webglcontextrestored', init);
  init();
}
