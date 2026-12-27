// One can, turned on a lathe in code, lit by a studio that only exists in env() below.
(() => {
  'use strict';
  const canvas = document.querySelector('canvas');
  const gl = canvas.getContext('webgl2', {alpha:false, antialias:true, powerPreference:'default'});
  const CANS = {'Kong Strong':'kong-classic', 'Kong Strong Sugar Free':'kong-sugar-free', 'Red Bull':'red-bull', 'Red Bull White Edition':'red-bull-white'};
  const S = window.SHADERS, STYLES = ['Studio', 'Plain Color', 'Gradient', 'Glow', 'Match the Can'], RANGE = {shadow:[0, 100], turn:[0, 100], drops:[0, 100], fps:[24, 120]};
  const cfg = {can:'Kong Strong', style:'Studio', background:'#d9d8d5', background2:'#8f979e', shadow:100, turn:35, drops:60, fps:48, effects:true};
  // back: middle and edge of the background that matches the can
  // tint: how fast the drink swallows red, green and blue. pieces: model, x, y, z, size
  const DRINK = {
    'Kong Strong':{back:['#f4d9d2', '#c4574a'], tint:[.10, 2.6, 2.3], pieces:[['rock-1', -2.05, .75, .5, .62], ['rock-2', 1.95, -1.15, .9, .74], ['rock-2', -1.75, -1.75, 1.1, .40], ['rock-1', 2.35, 1.05, -.8, .42], ['rock-1', 1.65, 2.05, -.5, .24], ['rock-2', -2.75, 1.75, -.6, .27], ['rock-2', -2.75, -.55, -.9, .24], ['rock-1', 2.95, -.25, .2, .19], ['rock-1', -1.62, 1.75, .8, .16], ['rock-2', 3.55, -1.95, .6, .34], ['rock-1', -3.75, .35, -1, .30]]},
    'Kong Strong Sugar Free':{back:['#def0fb', '#5c9fcf'], tint:[1.5, .38, .06], pieces:[['ice', -2.10, .65, .5, .78], ['ice', 1.98, -1.35, .9, .86], ['ice', 2.25, 1.05, -.7, .60], ['ice', -1.95, -1.95, 1.1, .50], ['ice', -2.70, 1.95, -.6, .36], ['ice', 1.70, 2.15, .4, .30], ['ice', 3.55, -.35, -2.5, .56]]},
    'Red Bull':{back:['#e3e9f8', '#6079bd'], tint:[.10, .62, 2.5], pieces:[['ice', 2.08, .45, .4, .80], ['ice', -2.12, -1.75, .9, .74], ['ice', -2.02, 1.10, -.4, .60], ['ice', 1.75, -2.05, 1.1, .46], ['ice', 2.55, 1.85, -.6, .38], ['ice', -2.80, -.25, .2, .30], ['ice', -3.60, 1.95, -2.5, .56]]},
    'Red Bull White Edition':{back:['#e4e9f5', '#8495c6'], tint:[0, 0, 0], milk:1, pieces:[['coconut', 2.02, .55, .3, .95], ['coconut', -2.10, -1.85, .9, .78], ['berry', -1.85, .95, .6, .62], ['berry', 1.85, -1.75, 1.2, .66], ['berry', -2.55, 1.65, -.5, .52], ['berry', 2.62, -.85, -.3, .46], ['berry', 2.35, 2.05, .2, .40], ['berry', -2.75, -.55, .3, .38], ['coconut', -3.75, 2.05, -2, .62], ['berry', 3.75, -1.85, 2, .56]]}
  };
  const LENS = 17 * Math.PI / 180, FAR = 4.86 / .70 / (2 * Math.tan(LENS / 2));     // the can fills two thirds of the height
  let can, wall, liquid, stone, ice, body, kit, behind, label, shown = '', wanted = 0, swap = null, phase = 0, epoch = 0, tones = null, toned = 0;
  let ready = false, paused = false, idle = false, timer = 0, frame = 0, deadline = 0;

  function fallback() { canvas.style.visibility = 'hidden'; document.body.style.backgroundImage = ''; }
  function program(v, f) {
    const id = gl.createProgram();
    for (const [type, text] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(id, s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
    }
    gl.linkProgram(id);
    if (!gl.getProgramParameter(id, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(id));
    const at = {id};
    for (let i = 0; i < gl.getProgramParameter(id, gl.ACTIVE_UNIFORMS); i++) { const {name} = gl.getActiveUniform(id, i); at[name] = gl.getUniformLocation(id, name); }
    return at;
  }
  function texture(unit, wrapY) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    const id = gl.createTexture(), sharp = gl.getExtension('EXT_texture_filter_anisotropic');
    gl.bindTexture(gl.TEXTURE_2D, id);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrapY || gl.REPEAT);
    return id;
  }

  // ---------- files ----------
  async function file(name) { const reply = await fetch(name); if (!reply.ok) throw Error(name); return reply; }
  const bitmap = async name => createImageBitmap(await (await file(name)).blob(), {premultiplyAlpha:'none', colorSpaceConversion:'none'});
  // Two counts, then 16 bytes a point: place, part and openness, normal.
  function mesh(data) {
    const [points, count] = new Uint32Array(data, 0, 2), vao = gl.createVertexArray(), own = [gl.createBuffer(), gl.createBuffer()];
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, own[0]); gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(data, 8, points * 16), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, own[1]); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(data, 8 + points * 16, count), gl.STATIC_DRAW);
    [[3, gl.SHORT, 0], [2, gl.UNSIGNED_BYTE, 6], [3, gl.SHORT, 8]].forEach(([n, type, from], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, type, true, 16, from); });
    gl.bindVertexArray(null);
    return {vao, count, free() { gl.deleteVertexArray(vao); own.forEach(b => gl.deleteBuffer(b)); }};
  }
  function image(unit, bits, edge) { texture(unit, edge); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bits); gl.generateMipmap(gl.TEXTURE_2D); bits.close(); }
  function room() {                                                        // the copy the liquid looks at, as large as the canvas
    if (!behind) behind = texture(4, gl.CLAMP_TO_EDGE); gl.activeTexture(gl.TEXTURE4); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, canvas.width, canvas.height, 0, gl.RGB, gl.UNSIGNED_BYTE, null);
  }
  function brushed() {                                                     // long streaks around the can
    let seed = 11; const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647, G = 512, lines = new Uint8Array(G * G);
    for (let y = 0; y < G; y++) { let v = random(); for (let x = -80; x < G; x++) { v += (random() - v) * .035 + (random() - .5) * .05; if (x >= 0) { const e = Math.min(1, (G - x) / 60); lines[y * G + x] = 255 * Math.max(0, Math.min(1, v * e + lines[y * G] / 255 * (1 - e))); } } }
    texture(2); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, G, G, 0, gl.RED, gl.UNSIGNED_BYTE, lines); gl.generateMipmap(gl.TEXTURE_2D);
  }

  async function print(name) {                                              // a label and everything that flies around its can
    const names = ['splash', ...new Set(DRINK[name].pieces.map(p => p[0]))], file_ = n => n === 'splash' ? CANS[name] + '-splash' : n;
    const [bits, ...data] = await Promise.all([bitmap(CANS[name] + '.webp'), ...names.map(async n => (await file(file_(n) + '.bin')).arrayBuffer())]);
    return {bits, data, names, close() { bits.close(); }};
  }
  function wrap(name, {bits, data, names}) {                                           // one label in memory at a time, always the same size
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, label);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, bits); gl.generateMipmap(gl.TEXTURE_2D); bits.close(); shown = name;
    for (const id in kit) kit[id].free();
    kit = Object.fromEntries(names.map((n, i) => [n, mesh(data[i])]));
  }
  // The old can floats up and away, the new one comes in from below.
  async function change() {
    const mine = ++wanted, name = cfg.can, born = epoch;
    if (!ready || name === shown && !swap) return;
    try {
      const picture = await print(name);
      if (mine !== wanted || born !== epoch) return picture.close();
      if (paused || document.hidden) { wrap(name, picture); swap = null; if (!gl.isContextLost()) draw(); return; }
      swap?.picture?.close(); swap = {name, picture, from:swap && !swap.picture ? performance.now() - 500 : swap?.from ?? performance.now()};
    } catch (e) { console.error(e); }
  }

  // ---------- picture ----------
  const speed = () => cfg.turn / 100 * .62;                                // radians a second
  const linear = hex => [1, 3, 5].map(i => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2.2);
  // Two colours that glide over to new ones; paper is what the metal and the liquid see of them.
  function colors(jump) {
    const match = cfg.style === 'Match the Can', want = (match ? DRINK[shown].back : [cfg.background, cfg.background2]).flatMap(linear), now = performance.now();
    const step = jump || !tones ? 1 : Math.min(1, (now - toned) / 260); toned = now;
    tones = want.map((v, i) => tones ? tones[i] + (v - tones[i]) * step : v);
    const style = match ? 3 : STYLES.indexOf(cfg.style), one = tones.slice(0, 3), two = tones.slice(3);
    return {style, one, two, paper:one.map((v, i) => style < 2 ? v : style === 2 ? (v + two[i]) / 2 : v * .7 + two[i] * .3)};
  }
  function pose(lean, nod, spin) {                                         // lean * nod * spin, by columns
    const [a, b, c, d, e, f] = [Math.cos(lean), Math.sin(lean), Math.cos(nod), Math.sin(nod), Math.cos(spin), Math.sin(spin)];
    return [a * e - b * d * f, b * e + a * d * f, -c * f, -b * c, a * c, d, a * f + b * d * e, b * f - a * d * e, c * e];
  }
  function pieces(look, now, away, w, h, k, paper) {
    let bound = false;
    DRINK[shown].pieces.forEach(([id, x, y, z, size], i) => {
      if ((id === 'ice') !== (look === ice)) return;
      if (!bound) {
        bound = true; gl.useProgram(look.id); gl.uniform3fv(look.paper, paper); gl.uniform2f(look.size, w, h); gl.uniform3f(look.view, k * h / w, k, FAR);
        if (look === ice) { gl.uniform1i(look.behind, 4); gl.uniform3fv(look.tint, [.16, .045, .02]); }
      }
      const q = i * 2.399, slow = .5 + .5 * Math.sin(q * 5);                 // every piece has its own pace
      gl.uniform4f(look.place, x + .07 * Math.sin(now * (.23 + .1 * slow) + q), y + .10 * Math.sin(now * (.37 + .13 * slow) + q * 2) + away * (.85 + .4 * slow), z, size);
      gl.uniformMatrix3fv(look.turn, false, pose((id === 'ice' ? .5 * Math.sin(q * 3) : q) + now * .043 * (id === 'ice' ? 0 : slow + .4), id === 'ice' ? (i % 2 ? .62 : -.66) + .16 * Math.sin(now * .11 + q) : q * 1.7 + .35 * Math.sin(now * .11 + q), q * 3 + now * (i % 2 ? .07 : -.055)));
      gl.bindVertexArray(kit[id].vao); gl.drawElements(gl.TRIANGLES, kit[id].count, gl.UNSIGNED_INT, 0);
    });
  }
  function draw() {
    const now = Date.now() / 1000 % 1e6, w = canvas.width, h = canvas.height;
    let away = 0;
    if (swap) {
      const t = (performance.now() - swap.from) / 1000;
      if (t < .5) away = (t / .5) ** 3 * 7.5;
      else { if (swap.picture) { wrap(swap.name, swap.picture); swap.picture = null; } const e = Math.min(1, (t - .5) / 1.1); away = -((1 - e) ** 3) * 7.5; if (e === 1) swap = null; }
    }
    const lean = -.15 + .03 * Math.sin(now * .41), nod = .34 + .035 * Math.sin(now * .53 + 1), spin = (phase + now * speed()) % (Math.PI * 2), x = .05 * Math.sin(now * .37), y = .075 * Math.sin(now * .8) + away;
    const back = colors(paused || document.hidden), turn = pose(lean, nod, spin);
    const k = 1 / Math.tan(LENS / 2);
    gl.viewport(0, 0, w, h); gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.useProgram(can.id); gl.bindVertexArray(body.vao);
    gl.uniform3fv(can.paper, back.paper); gl.uniform4f(can.pose, x, y, lean, 0); gl.uniform1i(can.lid, 3); gl.uniformMatrix3fv(can.turn, false, turn); gl.uniform3f(can.view, k * h / w, k, FAR);
    gl.uniform1i(can.print, 0); gl.uniform1i(can.water, 1); gl.uniform1i(can.grain, 2); gl.uniform1f(can.wet, cfg.drops / 100); gl.uniform1f(can.time, now % 20000);
    gl.drawElements(gl.TRIANGLES, body.count, gl.UNSIGNED_INT, 0);
    if (cfg.effects) pieces(stone, now, away, w, h, k, back.paper);
    gl.useProgram(wall.id); gl.bindVertexArray(null); gl.depthFunc(gl.LEQUAL);
    // the liquid goes last, looking at a copy of everything else
    gl.uniform3fv(wall.tone, back.one); gl.uniform3fv(wall.tone2, back.two); gl.uniform1f(wall.style, back.style); gl.uniform1f(wall.shadow, cfg.shadow / 100); gl.uniform4f(wall.pose, x, y, lean, Math.max(0, y + .1) * 1.5); gl.uniform2f(wall.size, w, h); gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (!cfg.effects) return;
    gl.activeTexture(gl.TEXTURE4); gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, w, h);
    const m = pose(lean * .8, nod * .55, .30 * Math.sin(now * .13) + .1), L = DRINK[shown];
    gl.useProgram(liquid.id); gl.bindVertexArray(kit.splash.vao); gl.depthFunc(gl.LESS);
    gl.uniform3fv(liquid.paper, back.paper); gl.uniform4f(liquid.pose, x * .6, y * .8 + .06 * Math.sin(now * .62), lean, 0); gl.uniform2f(liquid.size, w, h); gl.uniformMatrix3fv(liquid.turn, false, m); gl.uniform3f(liquid.view, k * h / w, k, FAR);
    gl.uniform1i(liquid.behind, 4); gl.uniform1f(liquid.time, now % 20000); gl.uniform3fv(liquid.tint, L.tint); gl.uniform1f(liquid.milk, L.milk || 0);
    gl.drawElements(gl.TRIANGLES, kit.splash.count, gl.UNSIGNED_INT, 0);
    pieces(ice, now, away, w, h, k, back.paper);
  }

  function stop() { clearTimeout(timer); cancelAnimationFrame(frame); timer = frame = deadline = 0; }
  function schedule() { timer = 0; if (ready && !paused && !document.hidden) frame = requestAnimationFrame(animate); }
  function animate(at) {
    frame = 0;
    if (paused || document.hidden || !ready) return;
    draw();
    deadline = Math.max(at, (deadline || at) + 1000 / (idle ? Math.min(24, cfg.fps) : cfg.fps));
    timer = setTimeout(schedule, Math.max(0, deadline - performance.now() - 4));
  }
  function restart() { stop(); schedule(); }
  function option({id, value}) {
    if (id === 'can') { if (!Object.hasOwn(CANS, value) || value === cfg.can) return; cfg.can = value; change(); return; }
    if (id === 'effects') cfg.effects = value !== false && value !== 'false';
    else if (id === 'background' || id === 'background2') { if (!/^#[0-9a-f]{6}$/i.test(value)) return; cfg[id] = value; }
    else if (id === 'style') { if (!STYLES.includes(value)) return; cfg.style = value; }
    else if (Object.hasOwn(RANGE, id) && value !== '' && value !== null && Number.isFinite(+value)) {
      const was = speed(); cfg[id] = Math.max(RANGE[id][0], Math.min(RANGE[id][1], +value)); phase += Date.now() / 1000 % 1e6 * (was - speed());
    } else return;
    if (ready && paused && !gl.isContextLost()) draw();
  }
  if (window.octos?.UserOptions) { const settings = new octos.UserOptions(); settings.on('load', option); settings.on('change', option); }
  function hold() {                                                        // never freeze halfway through a change of cans
    if (!swap || !ready || gl.isContextLost()) return;
    if (swap.picture) wrap(swap.name, swap.picture); swap = null; draw();
  }
  window.arkuzo?.onPause(v => { paused = v; if (v) hold(); restart(); });
  window.arkuzo?.onIdle(v => { idle = v; });
  document.addEventListener('visibilitychange', restart);
  if (!gl) return fallback();

  const screen = () => [innerWidth, innerHeight].map(v => Math.max(2, Math.round(v * devicePixelRatio)));
  async function init() {
    const born = ++epoch;
    try {
      [canvas.width, canvas.height] = screen(); swap = null;
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      can = program(S.canV, S.canF); wall = program(S.wallV, S.wallF); liquid = program(S.liquidV, S.liquidF); stone = program(S.pieceV, S.pieceF); ice = program(S.pieceV, S.iceF); brushed();
      const [data, lid, water] = await Promise.all([file('can.bin').then(v => v.arrayBuffer()), bitmap('lid.webp'), bitmap('water.webp')]);
      if (born !== epoch) { lid.close(); water.close(); return; }
      body = mesh(data); room(); kit = null; image(1, water); image(3, lid, gl.CLAMP_TO_EDGE);
      label = texture(0, gl.CLAMP_TO_EDGE); gl.texStorage2D(gl.TEXTURE_2D, 12, gl.RGBA8, 1280, 2048);
      const name = cfg.can, picture = await print(name);
      if (born !== epoch) return picture.close();
      wrap(name, picture); draw(); ready = true;
      canvas.style.visibility = 'visible'; document.body.style.backgroundImage = 'none'; restart();
      if (cfg.can !== name) change();
    } catch (e) { console.error(e); fallback(); }
  }
  addEventListener('resize', () => { const [w, h] = screen(); if (!ready || w === canvas.width && h === canvas.height) return; canvas.width = w; canvas.height = h; room(); draw(); });
  canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); epoch++; ready = false; behind = null; stop(); fallback(); });
  canvas.addEventListener('webglcontextrestored', init);
  init();
})();
