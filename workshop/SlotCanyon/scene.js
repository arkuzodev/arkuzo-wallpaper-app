/* Slot Canyon: path-traced light. Sky light, bounced sun and direct sun are separate pictures, put together for the time of day.
   The result is kept and only made again when the sun has moved; dust, beam and sand are drawn live on top. */
(() => {
  const canvas = document.querySelector('canvas');
  const gl = canvas.getContext('webgl2', {alpha:false, antialias:false, depth:false, powerPreference:'default'});
  const cfg = {time:'Auto (Clock)', beam:100, dust:100, sand:true, fps:48};
  const PICK = {Morning:[true, .19], Noon:[true, .46], Evening:[true, .77], Night:[false, .46]};   // by day or night, and how far through it
  const SCALE = /*scale*/{"sky": 0.1735, "bounce": 1.2344, "means": [0.0767, 0.0603, 0.0448, 0.0338, 0.0245, 0.0165], "direct": 40.625, "shaft": 0.7733, "shafts": [8, 6, 48]}/*scale*/, BOUNCES = 6, FULL = 2560;
  const FALL = /*fall*/[.52, .403, .5224, .867]/*fall*/;    // where the sand leaves the ledge and where it lands, from the top left
  const MOVED = 12;                                        // seconds between two looks at the sun
  let ready = false, paused = false, idle = false, time = 40, frame = 0, timer = 0, previous = 0, deadline = 0;
  let mix, show, bits, kept, target, wide = 0, epoch = 0, stale = true, checked = 0, turn = 0;
  const layers = new Map();                                // file name -> {tex, loading, failed}
  const now = {t:.5, sun:1, moon:0, sky:1, dusk:0}, goal = {...now};

  const vert = `#version 300 es
    out vec2 uv;
    void main(){uv=vec2(gl_VertexID&1,gl_VertexID>>1)*2.;gl_Position=vec4(uv*2.-1.,0,1);}`;
  const head = `#version 300 es
    precision highp float;precision highp int;
    uniform float t,fast;           // seconds, starting over after 10000 and 600; every rate below fits a whole number of times
    uniform vec2 view,size;         // visible part of the layers, pixels
    uniform vec4 lamp;              // place on the path, strength of the beam in the air, night, dusk
    uniform vec3 glow;              // color of sun or moon
    uniform sampler2D shafts,noise;
    const vec3 TILES=vec3(${SCALE.shafts.join('.,')}.);
    float tile(vec2 s,float i){
      vec2 px=vec2(textureSize(shafts,0))/TILES.xy;s=clamp(vec2(s.x,1.-s.y)*px,vec2(.5),px-.5)/px;
      vec2 at=(vec2(mod(i,TILES.x),floor(i/TILES.x))+s)/TILES.xy;
      float v=texture(shafts,vec2(at.x,1.-at.y)).r;return v*v;
    }
    float shaft(vec2 s){float i=clamp(lamp.x,0.,1.)*(TILES.z-1.),k=floor(i);return mix(tile(s,k),tile(s,min(k+1.,TILES.z-1.)),i-k);}
  `;
  const mixF = head + `
    in vec2 uv;out vec4 o;
    uniform sampler2D sky,b0,b1,lit,times;
    uniform vec3 air;               // tint and strength of the sky light
    uniform float between;
    uniform mediump sampler3D lut;  // Blender's own AgX, so that the live picture has the colors of the render
    vec3 film(vec3 c){return texture(lut,clamp(log(c*50.+1.)/log(3001.),0.,1.)*(31./32.)+.5/32.).rgb;}
    uniform float gain;
    float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
    void main(){
      vec2 s=(uv-.5)*view+.5;
      vec3 a=texture(sky,s).rgb,x=texture(b0,s).rgb,y=texture(b1,s).rgb,d=texture(lit,s).rgb,m=texture(times,s).rgb;
      vec3 c=a*a*${SCALE.sky.toFixed(5)}*air+mix(x*x,y*y,between)*${SCALE.bounce.toFixed(5)}*glow;
      vec2 e=m.rg*1.12-.06;
      float on=clamp((lamp.x-e.x)*20.+.5,0.,1.)*clamp((e.y-lamp.x)*20.+.5,0.,1.);
      c+=d*d*${SCALE.direct.toFixed(5)}*mix(.026,.008,lamp.z)*vec3(1.,.90,.70)*glow*on;
      float l=dot(c,vec3(.34,.50,.16));c=mix(c,l*vec3(.42,.72,1.45),lamp.z*.82);                // the eye sees moonlight almost without color
      c+=lamp.z*(.0040+a*a*.04)*vec3(.45,.60,1.35);                                              // and never quite black
      c=film(c*gain);
      if(m.b>.004){                 // the gap: hazy blue by day, stars at night
        vec3 k=mix(mix(vec3(.74,.87,.97),vec3(.98,.80,.62),lamp.w),vec3(.030,.052,.115),lamp.z);
        vec2 cell=s*vec2(230.,130.),id=floor(cell),q=fract(cell)-.5-(vec2(hash(id),hash(id+7.3))-.5)*.6;
        k+=lamp.z*vec3(.85,.92,1.)*step(.72,hash(id+3.1))*exp(-dot(q,q)*70.)*(.4+.9*hash(id+9.7));
        c=mix(c,k,smoothstep(.15,.85,m.b));
      }
      o=vec4(c+(hash(gl_FragCoord.xy)-.5)/255.,1);
    }`;
  const showF = head + `
    in vec2 uv;out vec4 o;
    uniform sampler2D kept;
    void main(){
      vec2 s=(uv-.5)*view+.5;vec3 c=texture(kept,uv).rgb;
      float b=shaft(s)*lamp.y;
      if(b>.002){                   // slow veils of dust in the beam
        vec2 k=s*vec2(3.6,2.);
        float veil=.75+.50*texture(noise,k*.7+vec2(t*.0050,-t*.0068)).r*(.45+1.1*texture(noise,k*2.3+vec2(-t*.007,-t*.0110)).g);
        vec3 g=1.-exp(-glow*vec3(1.,.94,.82)*b*veil*2.);
        c=1.-(1.-c)*(1.-g*.86);
      }
      o=vec4(c+(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)/255.,1);
    }`;
  // Dust in the beam, grains running off the ledge, and grains that jump where they land.
  const DUST = 0, SAND = 1, HOP = 2;
  const bitV = head + `
    uniform int kind;uniform vec4 fall;uniform float amount;
    out vec2 c;out vec4 tone;
    float h(float n){return fract(sin(n*91.345+n*n*.0137)*47453.5453);}
    const float W=6.2831853e-4;
    void main(){
      float i=float(gl_InstanceID);vec2 e=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.,p,px=vec2(1);c=e;
      float unit=size.y/1080.;
      vec3 day=mix(vec3(.96,.62,.36),vec3(.30,.40,.62),lamp.z);
      if(kind==${DUST}){
        float near=h(i+.7),sink=round(16.+30.*near)*1e-4;
        p=vec2(fract(h(i)+t*round(12.*(h(i+3.)-.3))*1e-4),1.-fract(h(i+.3)+t*sink))+vec2(sin(t*207.*W+i),cos(t*175.*W+i*2.))*.006;
        float b=min(shaft(p)*lamp.y*1.7,1.);
        px=vec2(.75+2.1*near*near*near)*unit;
        tone=vec4(glow*vec3(1.,.90,.72)*b*(.35+.65*pow(.5+.5*sin(t*round(637.+1592.*h(i+5.))*W+i*3.),2.))*amount*mix(1.,.6,near),0.);
      }else{
        vec2 top=vec2(fall.x,1.-fall.y),foot=vec2(fall.z,1.-fall.w);float r=h(i+.2);
        if(kind==${SAND}){
          float k=fract(fast*.92+h(i)+.13*sin(i)),g=k*k,wide=(h(i+.4)+h(i+.6)-1.);
          p=mix(top,foot,g)+vec2(wide*(.0007+.0036*g),0.);
          px=vec2(.70+.6*r,(.7+8.*k)*(.6+.5*r))*unit;
          float gust=.35+.9*texture(noise,vec2(.3,(fast*.92-k)*(127./552.))).r;     // the trickle swells and thins
          tone=vec4(day,(.22+.42*r)*gust*smoothstep(0.,.06,k)*(1.-.45*k));
        }else{
          float life=.30+.25*r,beat=fast*61.*round(600./(61.*life))/600.+h(i),n=floor(beat),k=fract(beat),a=(h(i+mod(n,61.)*3.1)-.5)*2.;
          p=foot+vec2(a*(.004+.017*r)*k,(.030*h(i+.8)*k-.030*k*k)+.001-.004*abs(a)*k);
          px=vec2(.6+.45*r)*unit;tone=vec4(day,.55*(1.-k));
        }
        tone.rgb*=mix(.62,1.,1.-lamp.w)*mix(1.,.34,lamp.z);tone.rgb+=.42*glow*vec3(1.,.8,.55)*min(shaft(p)*lamp.y*1.6,1.)*(1.-lamp.z);tone.rgb*=tone.a;
      }
      vec2 q=(p-.5)/view*2.;
      gl_Position=vec4(q+e*(px+.4)*2./size,0,1);
    }`;
  const bitF = `#version 300 es
    precision mediump float;
    in vec2 c;in vec4 tone;out vec4 o;
    void main(){float a=1.-smoothstep(.25,1.,length(c));o=vec4(tone.rgb*a,tone.a*a);}`;

  function fallback() { canvas.style.visibility = 'hidden'; document.body.style.backgroundImage = ''; }
  function program(v, f, units) {
    const id = gl.createProgram();
    for (const [type, text] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(id, s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
    }
    gl.linkProgram(id);
    if (!gl.getProgramParameter(id, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(id));
    const u = {};
    for (let i = gl.getProgramParameter(id, gl.ACTIVE_UNIFORMS); i--;) {
      const {name} = gl.getActiveUniform(id, i);
      u[name] = gl.getUniformLocation(id, name);
    }
    gl.useProgram(id);
    for (const name in units) if (u[name]) gl.uniform1i(u[name], units[name]);
    return {id, u};
  }
  function texture(unit, wrap) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    const id = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, id);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, wrap || gl.CLAMP_TO_EDGE);
    return id;
  }

  // Only the pictures in use stay in graphics memory, at the size the screen needs.
  function fetchLayer(name, whole) {
    let layer = layers.get(name);
    if (!layer) layers.set(name, layer = {tex:null, size:0, loading:null, failed:0});
    const size = whole ? Infinity : wide;     // after the screen grew, the smaller picture stays until the larger one is there
    if (layer.tex && layer.size >= size || layer.loading || performance.now() - layer.failed < 30000 && layer.failed) return layer.loading;
    const born = epoch, how = {colorSpaceConversion:'none', premultiplyAlpha:'none', imageOrientation:'flipY'};
    if (size < FULL) Object.assign(how, {resizeWidth:size, resizeHeight:Math.round(size * 9 / 16), resizeQuality:'high'});
    return layer.loading = fetch(name + '.webp', {cache:'no-cache'}).then(r => { if (!r.ok) throw Error(name + ' ' + r.status); return r.blob(); })
      .then(blob => createImageBitmap(blob, how)).then(image => {
        layer.loading = null;
        if (born !== epoch || gl.isContextLost() || layers.get(name) !== layer) return image.close();
        if (layer.tex) gl.deleteTexture(layer.tex);
        layer.tex = texture(15); layer.size = size;
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, image);
        image.close(); stale = true;
      }).catch(error => { layer.loading = null; layer.failed = performance.now(); if (born === epoch) console.error(error); });
  }
  const pair = t => { const i = Math.min(BOUNCES - 1.001, Math.max(0, t) * (BOUNCES - 1)), k = Math.floor(i); return [k, i - k]; };
  function need(t) {
    const [k] = pair(t);
    return ['sky', 'lit', 'bounce' + k, 'bounce' + (k + 1)];
  }
  const load = t => Promise.all([...need(t).map(n => fetchLayer(n)), fetchLayer('sun', true), fetchLayer('shaft', true)]);
  const here = t => need(t).every(n => layers.get(n)?.tex);

  // Sunrise by the local clock and hours of daylight, from the place alone. Without a place: 7 to 19.
  let own = null, common = null;
  function place(raw) {
    try { const o = JSON.parse(raw); if (Number.isFinite(o.lat) && Number.isFinite(o.lon) && Math.abs(o.lat) <= 90) return {lat:o.lat, lon:o.lon}; } catch (e) {}
    return null;
  }
  function daylight(d) {
    const at = own || common;
    if (!at) return [7, 12];
    const rad = Math.PI / 180, n = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(d.getFullYear(), 0, 1)) / 864e5), b = 2 * Math.PI * (n - 80) / 365;
    const tilt = -23.44 * rad * Math.cos(2 * Math.PI * (n + 11) / 365), late = 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b);
    const c = (Math.sin(-.833 * rad) - Math.sin(at.lat * rad) * Math.sin(tilt)) / (Math.cos(at.lat * rad) * Math.cos(tilt));
    const half = Math.max(1, Math.min(11, Math.acos(Math.max(-1, Math.min(1, c))) / rad / 15));   // near the poles there is always a little of both
    return [12 - at.lon / 15 - late / 60 - d.getTimezoneOffset() / 60 - half, 2 * half];
  }

  // Sun and moon take the same way across the gap, one after the other.
  function plan() {
    const d = new Date(), [rise, long] = daylight(d), since = (d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600 - rise + 48) % 24;
    const [day, k] = PICK[cfg.time] || (since < long ? [true, since / long] : [false, (since - long) / (24 - long)]);
    const up = Math.min(1, Math.min(k, 1 - k) / .07), soft = up * up * (3 - 2 * up);
    Object.assign(goal, day ? {t:k, sun:soft, moon:0, sky:.16 + .84 * soft, dusk:Math.max(0, 1 - Math.min(k, 1 - k) / .22)}
      : {t:k, sun:0, moon:soft, sky:.16 - .125 * soft, dusk:1 - soft});
  }
  // Moves the light towards the time of day; a new choice sweeps the sun across. Waits for pictures, so nothing goes black.
  function follow(dt) {
    let moving = false;
    const speed = dt === Infinity ? 1 : 1 - Math.exp(-dt * 1.6), next = {};
    for (const k in goal) {
      const gap = goal[k] - now[k];
      next[k] = Math.abs(gap) < .0004 ? goal[k] : now[k] + gap * speed;
      if (next[k] !== now[k]) moving = true;
    }
    if (now.t > .9 && goal.t < .1 && now.sun + now.moon < .05) next.t = goal.t;     // the other light starts over, it does not go back
    if (!moving && !stale) return;
    if (!here(next.t)) { for (const n of need(next.t)) fetchLayer(n); return; }
    Object.assign(now, next); compose(); stale = false;
    if (now.t === goal.t) for (const [name, layer] of layers) if (/^bounce/.test(name) && !need(now.t).includes(name) && layer.tex) { gl.deleteTexture(layer.tex); layers.delete(name); }
  }
  function shared(p) {
    gl.useProgram(p.id);
    const shape = canvas.width / canvas.height / (16 / 9), warm = Math.abs(2 * now.t - 1) ** 1.5, s = now.sun * (1 - .30 * warm), m = now.moon * .20;
    gl.uniform1f(p.u.t, time % 10000); gl.uniform1f(p.u.fast, time % 600);
    gl.uniform2f(p.u.view, Math.min(1, shape), 1 / Math.max(1, shape)); gl.uniform2f(p.u.size, canvas.width, canvas.height);
    gl.uniform4f(p.u.lamp, now.t, cfg.beam / 100 * (now.sun * 1.5 + now.moon * 2.), now.moon, now.dusk);
    gl.uniform3f(p.u.glow, s + m * .42, s * (.92 - .20 * warm) + m * .62, s * (.80 - .36 * warm) + m * 1.15);
  }
  function bind(unit, tex) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); }
  function compose() {
    const names = need(now.t);
    names.forEach((n, i) => bind(i, layers.get(n).tex));
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.viewport(0, 0, canvas.width, canvas.height);
    shared(mix);
    const [k, f] = pair(now.t), mean = SCALE.means[k] * (1 - f) + SCALE.means[k + 1] * f;
    gl.uniform1f(mix.u.between, f);
    const lit = Math.min(1, (now.sun + now.moon) * 5);
    gl.uniform1f(mix.u.gain, 1.15 * (1 - lit + lit * (SCALE.means[2] / mean) ** .45));   // the eye adapts, though not completely
    const dusk = now.dusk * (1 - now.moon);
    gl.uniform3f(mix.u.air, now.sky * (1 + .55 * dusk), now.sky * (1 - .10 * dusk), now.sky * (1 + .10 * dusk));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  function pass(kind, count) { gl.uniform1i(bits.u.kind, kind); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count); }
  function draw() {
    gl.viewport(0, 0, canvas.width, canvas.height);
    shared(show); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    shared(bits); gl.uniform4f(bits.u.fall, ...FALL); gl.uniform1f(bits.u.amount, Math.min(1, cfg.dust / 100));
    if (cfg.dust) pass(DUST, Math.round(cfg.dust * 14));
    if (cfg.sand) { pass(SAND, 260); pass(HOP, 60); }
    gl.disable(gl.BLEND);
  }

  function stop() { clearTimeout(timer); cancelAnimationFrame(frame); timer = frame = previous = deadline = 0; }
  function schedule() { timer = 0; if (ready && !paused && !document.hidden) frame = requestAnimationFrame(animate); }
  function animate(at) {
    frame = 0;
    if (paused || document.hidden || !ready) return;
    const dt = previous ? Math.min(.1, (at - previous) / 1000) : 0;
    previous = at; time += dt;
    if (time - checked > MOVED) { checked = time; plan(); }
    follow(dt); draw();
    deadline = Math.max(at, (deadline || at) + 1000 / (idle ? 24 : cfg.fps));
    timer = setTimeout(schedule, Math.max(0, deadline - performance.now() - 4));
  }
  function restart() { stop(); turn++; if (ready && !paused) plan(); schedule(); }
  // Paused or just started: show the result at once instead of sweeping there.
  function settle() {
    const mine = ++turn; plan();
    return load(goal.t).then(() => { if (mine === turn && ready && !gl.isContextLost() && here(goal.t)) { stale = true; follow(Infinity); draw(); } });
  }
  function option({id, value}) {
    if (id === 'location') own = place(value);
    else if (!Object.hasOwn(cfg, id)) return;
    else if (id === 'time') cfg.time = Object.hasOwn(PICK, value) ? value : 'Auto (Clock)';
    else if (id === 'sand') cfg.sand = value === true || value === 'true' || value === 1;
    else if (value !== '' && Number.isFinite(+value)) cfg[id] = Math.max(id === 'fps' ? 24 : 0, Math.min(id === 'fps' ? 120 : 150, +value));
    plan();
    if (ready && paused) settle();
  }
  if (window.octos?.UserOptions) {
    const settings = new octos.UserOptions();
    settings.on('load', option); settings.on('change', option);
  }
  window.arkuzo?.onPause(v => { paused = v; restart(); });
  window.arkuzo?.onIdle(v => { idle = v; });
  window.arkuzo?.onOverlay?.(o => {
    if (!o || !o.weatherLocation) return;
    common = place(o.weatherLocation); plan();
    if (ready && paused) settle();
  });
  document.addEventListener('visibilitychange', restart);
  if (!gl) return fallback();

  const screen = () => [innerWidth, innerHeight].map(v => Math.max(2, Math.round(v * devicePixelRatio)));
  function sizeCanvas() {
    [canvas.width, canvas.height] = screen();
    const need = Math.min(FULL, Math.ceil(Math.max(canvas.width, canvas.height * 16 / 9) / 64) * 64);
    wide = Math.max(wide, need);
    bind(7, kept);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, canvas.width, canvas.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    stale = true;
  }
  async function init() {
    const born = ++epoch;
    try {
      layers.clear(); wide = 0;
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      kept = texture(7); sizeCanvas();
      target = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, kept, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      let seed = 7;
      const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647, N = 128, sum = new Float32Array(N * N * 4), ease = v => v * v * (3 - 2 * v);
      for (let cells = 8, gain = .54; cells <= 32; cells *= 2, gain *= .5) {   // tileable soft noise
        const grid = Float32Array.from({length:cells * cells * 4}, random), step = N / cells;
        for (let y = 0, i = 0; y < N; y++) for (let x = 0; x < N; x++) {
          const a = Math.floor(x / step), b = Math.floor(y / step), u = ease(x / step - a), v = ease(y / step - b), a1 = (a + 1) % cells, b1 = (b + 1) % cells;
          for (let c = 0; c < 4; c++, i++) {
            const g = (p, q) => grid[(q * cells + p) * 4 + c];
            sum[i] += gain * ((g(a, b) * (1 - u) + g(a1, b) * u) * (1 - v) + (g(a, b1) * (1 - u) + g(a1, b1) * u) * v);
          }
        }
      }
      texture(6, gl.REPEAT);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, Uint8Array.from(sum, v => Math.max(0, Math.min(255, (v - .47) * 330 + 128))));
      const table = await createImageBitmap(await (await fetch('lut.webp', {cache:'no-cache'})).blob(), {colorSpaceConversion:'none', premultiplyAlpha:'none'});
      if (born !== epoch || gl.isContextLost()) return table.close();
      const pen = new OffscreenCanvas(1024, 32).getContext('2d'); pen.drawImage(table, 0, 0); table.close();
      const dots = pen.getImageData(0, 0, 1024, 32).data, cube = new Uint8Array(32 * 32 * 32 * 4);
      for (let b = 0; b < 32; b++) for (let g = 0; g < 32; g++) for (let r = 0; r < 32; r++) for (let c = 0; c < 4; c++) cube[((b * 32 + g) * 32 + r) * 4 + c] = dots[((31 - g) * 1024 + b * 32 + r) * 4 + c];
      gl.activeTexture(gl.TEXTURE8); gl.bindTexture(gl.TEXTURE_3D, gl.createTexture());
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, k, gl.LINEAR);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, k, gl.CLAMP_TO_EDGE);
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, 32, 32, 32, 0, gl.RGBA, gl.UNSIGNED_BYTE, cube);
      const units = {sky:0, lit:1, b0:2, b1:3, times:4, shafts:5, noise:6, kept:7, lut:8};
      mix = program(vert, mixF, units); show = program(vert, showF, units); bits = program(bitV, bitF, units);
      do {
        if (screen().join() !== canvas.width + ',' + canvas.height) sizeCanvas();
        plan(); await load(goal.t);
      } while (born === epoch && !gl.isContextLost() && (!here(goal.t) || screen().join() !== canvas.width + ',' + canvas.height) && ![...need(goal.t), 'sun', 'shaft'].some(n => layers.get(n)?.failed));
      if (born !== epoch || gl.isContextLost()) return;
      if (!here(goal.t) || !layers.get('sun').tex || !layers.get('shaft').tex) throw Error('The light layers could not be loaded');
      bind(4, layers.get('sun').tex); bind(5, layers.get('shaft').tex);
      stale = true; follow(Infinity); draw(); ready = true;
      canvas.style.visibility = 'visible'; document.body.style.backgroundImage = 'none';
      restart();
    } catch (error) { if (born === epoch) { ready = false; fallback(); console.error(error); } }
  }
  addEventListener('resize', () => {
    if (!ready) return;
    sizeCanvas(); compose(); draw();      // at once, a resized canvas is empty
    if (paused) settle(); else for (const n of need(now.t)) fetchLayer(n);
  });
  canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); epoch++; ready = false; stop(); fallback(); });
  canvas.addEventListener('webglcontextrestored', init);
  init();
})();
