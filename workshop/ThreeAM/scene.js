/* 3 AM: a painted city, built up in space. Every tower is a body of its own with corner, faces and distance (city.json), the ground lies flat
   beneath, and a slow camera moves past them. One set of pictures shows three at night; a second one holds the light of every room that is lit
   only earlier, each with its own bedtime. They are put together once and again when lights go out. Fog and traffic are drawn live. */
(() => {
  const canvas = document.querySelector('canvas');
  const gl = canvas.getContext('webgl2', {alpha:false, antialias:false, depth:false, powerPreference:'default'});
  const cfg = {time:'Auto (Clock)', fog:100, traffic:true, fps:48};
  const PICK = {Evening:[1, .8], Midnight:[.45, .1], '3 AM':[0, 0]};      // how many of the early rooms are still lit, light left in the sky
  const BEACONS = /*beacons*/[[0.81771, 0.05123, 0, 1], [0.39618, 0.26049, 0.1, 0.0932], [0.19722, 0.29691, 0.3, 0.042], [0.5375, 0.32901, 0.3, 0.0368], [0.06354, 0.3321, 0.5, 0.0273], [0.45937, 0.4321, 0.1, 0.1265], [0.47187, 0.84383, 0.15, 0.3606]]/*beacons*/;                // red lamps: across, down, haze, depth
  const WAY = /*way*/[[0.58507, 0.94074], [0.58333, 0.91975], [0.58264, 0.90123], [0.58507, 0.8858], [0.59028, 0.8716], [0.59792, 0.85802], [0.60938, 0.83333], [0.62257, 0.7963], [0.62083, 0.78086], [0.61632, 0.76543], [0.61111, 0.75], [0.6059, 0.73457], [0.60347, 0.71914], [0.60486, 0.7037], [0.61007, 0.68827], [0.61875, 0.67654]]/*way*/;                            // the painted road, from near to far
  const REACH = [.125, .014, .045], PIVOT = .33;              // how far the camera moves aside, up and ahead; what stands at this depth stays in place
  const FULL = 2880, LAYERS = ['back', 'win', 'data', 'mask', 'fog'], EXACT = ['data', 'fog'], CARS = 22;
  const LOOK = 5;                                          // seconds between two looks at the clock
  let ready = false, paused = false, idle = false, time = 40, frame = 0, timer = 0, previous = 0, deadline = 0;
  let mix, show, bits, kept, target, city, body, wide = 0, epoch = 0, stale = true, checked = 0, turn = 0;
  let room = [1, 1];                                       // size of the sheet
  const layers = new Map();                                // file name -> {tex, loading, failed}
  const now = {lit:0, dusk:0}, goal = {...now};

  const head = `#version 300 es
    precision highp float;precision highp int;
    uniform float t;                // seconds, starting over after 10000
    uniform vec2 view,size;         // visible part of the layers, pixels
    uniform vec2 mid;               // its middle
    uniform vec4 state;             // share of the early rooms still lit, light in the sky, fog, traffic
    uniform vec4 cam;               // camera: aside, up, ahead, depth it turns around
    uniform sampler2D fog,noise;
    const float HOR=.6636;          // the horizon, from below
    float ground(float y){return max(HOR-y,0.)*.597;}               // depth of the streets
    // A spot of the picture at its depth (one over the distance), seen from where the camera is now
    vec4 eye(vec2 p,float d){
      vec2 o=vec2(.5,HOR);float w=1.-cam.z*d;
      return vec4(((p-o+vec2(cam.x,-cam.y)*d)+(o-vec2(cam.x*cam.w,0.)-mid)*w)/view*2.,0.,w);
    }
    // Before dark the sky is bluer and brighter; what the street lamps light stays as it is
    vec3 dusk(vec3 c,vec3 air,vec2 s){
      float warm=max(smoothstep(-.01,.17,air.r-air.b),smoothstep(.05,.22,c.g-c.b)),up=s.y-HOR;
      vec3 e=c*vec3(1.35,1.62,1.95)+vec3(.115,.062,.050)*exp(-abs(up)*7.)+vec3(.012,.030,.070)*smoothstep(-.2,.35,up);
      return mix(c,mix(e,c,warm*.8),state.y);
    }
    // Banks of fog over the roofs, seen in perspective: x moves with the wind, small far away and large in front
    vec2 bank(vec2 s){
      float y=max(HOR-s.y,0.)+.17;vec2 q=vec2((s.x-.5)/y,log(y)*1.5);
      vec2 a=texture(noise,q*vec2(.17,.30)+vec2(t*.0046,-t*.0008)).rg;
      float b=texture(noise,q*vec2(.40,.66)+vec2(t*.0102,a.g*.22+t*.0013)).b;
      return vec2(a.r*.62+b*.38,b);
    }
  `;
  const grain = `vec3 grey(vec3 c){return c+(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)/255.;}`;
  // City and rooms for this hour, on the sheet. a: opacity
  const mixV = head + `
    layout(location=0) in vec3 spot;layout(location=1) in vec3 look;out vec2 at,s;
    void main(){at=vec2(look.x,1.-look.y);s=vec2(spot.x,1.-spot.y);gl_Position=vec4(at*2.-1.,0,1);}`;
  const mixF = head + grain + `
    in vec2 at,s;out vec4 o;
    uniform sampler2D back,win,data,mask;
    void main(){
      vec2 m=texture(mask,at).rg;ivec2 n=textureSize(data,0);
      float rank=texelFetch(data,clamp(ivec2(at*vec2(n)),ivec2(0),n-1),0).r;
      vec3 raw=texture(back,at).rgb,c=mix(dusk(raw,texture(fog,s).rgb,s),raw*mix(vec3(1),vec3(1.12,1.22,1.42),state.y),m.g);
      o=vec4(grey(c+texture(win,at).rgb*step(rank,state.x)),m.r);
    }`;
  const GROUND = 0, TOWER = 1, NEAR = 2;
  const showV = head + `
    layout(location=0) in vec3 spot;layout(location=1) in vec3 look;out vec2 at,s;out float foot;
    void main(){at=vec2(look.x,1.-look.y);s=vec2(spot.x,1.-spot.y);foot=1.-look.z;gl_Position=eye(s,spot.z);}`;
  const showF = head + grain + `
    in vec2 at,s;in float foot;out vec4 o;
    uniform sampler2D kept;uniform int part;
    void main(){
      vec4 k=texture(kept,at);vec3 c=k.rgb;
      if(part!=${NEAR}){
        float thick=state.z,a=1.;vec2 e=gl_FragCoord.xy/size;e=(e-.5)*view+mid;
        vec3 raw=texture(fog,s).rgb,air=dusk(raw,raw,s);
        if(part==${GROUND}){
          float up=max(s.y-HOR,0.),down=smoothstep(HOR+.03,HOR-.10,s.y);          // each part only where it shows
          if(up>0.)c*=1.+(texture(noise,vec2((s.x-.5)*.55/(up+.30),.34/(up+.24))+vec2(t*.0022,0.)).r-.5)*.30*smoothstep(0.,.10,up);      // clouds
          if(s.y>.42)c*=1.+.9*(texture(noise,s*vec2(37.,23.)+t*vec2(.09,-.07)).a-.5)*smoothstep(.10,.30,c.g-air.g)*smoothstep(.42,.50,s.y);       // far lights shimmer
          if(down>0.){
            vec2 n=bank(s);
            c=mix(c,air*(1.02+.30*(n.y-.4)),smoothstep(.40,.86,n.x)*down*min(thick,1.5)*.60+max(thick-1.,0.)*.45*down);
            c*=1.-.16*smoothstep(.46,.16,n.x)*down*min(thick,1.);
          }
        }else{
          // The sea of fog rises and sinks along the walls
          float far=HOR-foot,wave=texture(noise,vec2(s.x*.30/(far+.1)+t*.007,foot*3.+t*.0031)).b*.7+texture(noise,vec2(s.x*.9/(far+.1)-t*.011,foot*5.)).r*.3;
          float top=foot+(.030+.20*far)*(1.7*wave-.55)*min(thick,1.5);
          a=k.a*smoothstep(-.012-.05*far,.012+.05*far,s.y-top);
        }
        // Wisps between the window and the city: nearer than the towers, so they pass faster
        if(e.y<HOR+.05){
          vec2 q=vec2(e.x-cam.x*.55,e.y);float v=texture(noise,q*vec2(.62,1.7)+vec2(t*.0085,t*.0011)).r*.6+texture(noise,q*vec2(1.5,3.4)+vec2(t*.013,-t*.002)).b*.4;
          c=mix(c,air*1.06,smoothstep(.50,.92,v)*smoothstep(HOR+.05,HOR-.22,e.y)*min(thick,1.5)*.42);
        }
        o=vec4(grey(c),a);
      }else o=vec4(grey(c),k.a);
    }`;
  // Red lamps on the masts, cars on the road.
  const LAMP = 0, CAR = 1;
  const bitV = head + `
    uniform int kind;uniform vec4 at[24];uniform vec2 way[64];uniform float ways;
    out vec2 c;out vec3 tone;flat out int what;
    float h(float n){return fract(sin(n*91.345+n*n*.0137)*47453.5453);}
    vec2 road(float k){                                                 // a smooth line through the points
      k=clamp(k,0.,ways-1.001);int i=int(k),m=int(ways)-1;float f=fract(k);
      vec2 a=way[max(i-1,0)],b=way[i],c=way[min(i+1,m)],d=way[min(i+2,m)];
      return b+.5*f*(c-a+f*(2.*a-5.*b+4.*c-d+f*(3.*(b-c)+d-a)));
    }
    void main(){
      float i=float(gl_InstanceID),unit=size.y/1080.;vec2 e=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.,p,px=vec2(1);float d;c=e;what=kind;tone=vec3(0);
      if(kind==${LAMP}){
        vec4 b=at[gl_InstanceID];p=vec2(b.x,1.-b.y);d=b.w;float beat=.5+.5*sin(t*6.2831853*round(3200.+500.*h(i))/10000.+i*2.1);
        px=vec2(mix(30.,9.,smoothstep(0.,.3,b.z)))*unit;tone=vec3(1.,.13,.12)*beat*beat*(1.-b.z*.75);
      }else{
        float dir=step(.5,h(i+.4))*2.-1.,k=fract(h(i)+dir*t*round(9.+12.*h(i+.7))*1e-3)*(ways-1.);
        p=road(k);p.y=1.-p.y;vec2 n=normalize((road(k+.1)-road(k-.1))*vec2(1.7778,-1.)+1e-6);float big=mix(1.,.38,smoothstep(0.,ways*.8,k));
        p+=vec2(-n.y/1.7778,n.x)*(-dir*(.0013+.0014*step(.5,h(i+.9))))*big;
        float open=smoothstep(0.,1.,k)*smoothstep(ways-1.,ways-3.,k);d=ground(p.y);
        px=vec2(2.6*big+.9)*unit;
        tone=(dir<0.?vec3(1.,.88,.66):vec3(1.,.24,.10)*.85)*open*(1.-.7*smoothstep(.40,.86,bank(p).x)*min(state.z,1.))*step(h(i+.2),state.w);
      }
      vec4 q=eye(p,d);gl_Position=vec4(q.xy+e*(px+.4)*2./size*q.w,0,q.w);
    }`;
  const bitF = `#version 300 es
    precision highp float;
    in vec2 c;in vec3 tone;flat in int what;out vec4 o;
    void main(){
      float r=length(c),g=1.-r;if(r>1.)discard;
      o=vec4(what==${LAMP}?tone*(.62*g*g*g+.8*smoothstep(.13,.05,r)):tone*g*g*1.25,0.);
    }`;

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
      const name = gl.getActiveUniform(id, i).name.replace('[0]', '');
      u[name] = gl.getUniformLocation(id, name);
    }
    gl.useProgram(id);
    for (const name in units) if (u[name]) gl.uniform1i(u[name], units[name]);
    return {id, u};
  }
  function texture(unit, wrap, filter) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    const id = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, id);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, filter || gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, wrap || gl.CLAMP_TO_EDGE);
    return id;
  }

  // Pictures at the size the screen needs. Distances and window numbers must not be blended, so 'data' stays as it is.
  function fetchLayer(name) {
    let layer = layers.get(name);
    if (!layer) layers.set(name, layer = {tex:null, size:0, loading:null, failed:0});
    const exact = EXACT.includes(name), size = exact ? Infinity : wide, tall = city.sheet[1] / city.sheet[0];     // after the screen grew, the smaller picture stays until the larger one is there
    if (layer.tex && layer.size >= size || layer.loading || performance.now() - layer.failed < 30000 && layer.failed) return layer.loading;
    const born = epoch, how = {colorSpaceConversion:'none', premultiplyAlpha:'none', imageOrientation:'flipY'};
    if (size < FULL) Object.assign(how, {resizeWidth:size, resizeHeight:Math.round(size * tall), resizeQuality:'high'});
    return layer.loading = fetch(name + '.webp', {cache:'no-cache'}).then(r => { if (!r.ok) throw Error(name + ' ' + r.status); return r.blob(); })
      .then(blob => createImageBitmap(blob, how)).then(image => {
        layer.loading = null;
        if (born !== epoch || gl.isContextLost() || layers.get(name) !== layer) return image.close();
        if (layer.tex) gl.deleteTexture(layer.tex);
        layer.tex = texture(15, 0, name === 'data' ? gl.NEAREST : 0); layer.size = size;
        const [inner, format] = name === 'data' ? [gl.R8, gl.RED] : name === 'mask' ? [gl.RG8, gl.RG] : [gl.RGB8, gl.RGB];
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texImage2D(gl.TEXTURE_2D, 0, inner, format, gl.UNSIGNED_BYTE, image);
        image.close(); stale = true;
      }).catch(error => { layer.loading = null; layer.failed = performance.now(); if (born === epoch) console.error(error); });
  }
  const load = () => Promise.all(LAYERS.map(n => fetchLayer(n)));
  const here = () => LAYERS.every(n => layers.get(n)?.tex);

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

  // Always an evening or a night. While the sun is up it stays at blue hour; from ten on people go to bed, before sunrise the first are up again.
  const BED = [[0, .45], [1.5, .2], [3, 0], [4.5, 0], [6.5, .4], [8, .9], [22, 1], [24, .45]];
  function plan() {
    if (PICK[cfg.time]) { [goal.lit, goal.dusk] = PICK[cfg.time]; return; }
    const d = new Date(), h = d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600, [rise, long] = daylight(d), since = (h - rise + 48) % 24;
    const i = BED.findIndex(b => b[0] > h), [a, x] = BED[i - 1], [b, y] = BED[i];
    goal.lit = x + (y - x) * (h - a) / (b - a);
    const dark = since < long ? 0 : Math.min(since - long, 24 - since);         // hours to the nearer end of the night
    goal.dusk = .85 * Math.max(0, 1 - dark / 1.5);
  }
  // Moves towards the hour; a new choice switches the windows one after the other.
  function follow(dt) {
    let moving = false;
    const speed = dt === Infinity ? 1 : 1 - Math.exp(-dt * 1.1);
    for (const k in goal) {
      const gap = goal[k] - now[k], next = Math.abs(gap) < .002 ? goal[k] : now[k] + gap * speed;
      if (next !== now[k]) { now[k] = next; moving = true; }
    }
    if (!moving && !stale) return;
    if (!here()) return;
    compose(); stale = false;
  }
  function bind(unit, tex) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); }
  // Way of the camera: whole rounds before the clock starts over
  const glide = i => REACH[i] * (.5 - .5 * Math.cos(time % 10000 / 10000 * [250, 130, 90][i] * 2 * Math.PI));
  // Left edge of the near building in pixels, and from below the height its roof reaches there; both a little inside the wall
  function behind() {
    const [w, h, m] = visible(), d = .42, f = 1 - glide(2) * d, x = (.6910 - .5 + glide(0) * d) / f + .5 - glide(0) * PIVOT, y = (.700 - .6636 - glide(1) * d) / f + .6636;
    const px = v => Math.max(0, Math.round(v));
    return {x: Math.min(canvas.width, px(((x - m) / w + .5) * canvas.width)), y: Math.min(canvas.height, px(((y - .5) / h + .5) * canvas.height))};
  }
  function visible() {
    const shape = canvas.width / canvas.height / (16 / 9), w = Math.min(1, shape);
    return [w, 1 / Math.max(1, shape), Math.max(w / 2, Math.min(1 - w / 2, .5 + .24 * (1 - w)))];      // narrow screens look at the road and the near building
  }
  function shared(p, rest) {
    gl.useProgram(p.id);
    const [w, h, m] = visible();
    gl.uniform1f(p.u.t, time % 10000);
    gl.uniform2f(p.u.view, w, h); gl.uniform2f(p.u.size, canvas.width, canvas.height);
    gl.uniform2f(p.u.mid, m, .5);
    gl.uniform4f(p.u.cam, glide(0), rest ? 0 : glide(1), rest ? 0 : glide(2), PIVOT);
    gl.uniform4f(p.u.state, now.lit, now.dusk, cfg.fog / 100, cfg.traffic ? .3 + .7 * now.lit : 0);
  }
  function compose() {
    LAYERS.forEach((n, i) => bind(i, layers.get(n).tex)); bind(8, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.viewport(0, 0, ...room);
    shared(mix); gl.bindVertexArray(body); faces(0, 2); faces(2, city.counts[3]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); bind(8, kept);
  }
  function faces(from, to) { gl.drawElements(gl.TRIANGLES, (to - from) * 6, gl.UNSIGNED_SHORT, from * 12); }
  function pass(kind, count) { shared(bits); gl.bindVertexArray(null); gl.blendFunc(gl.ONE, gl.ONE); gl.uniform1i(bits.u.kind, kind); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count); }
  function draw() {
    gl.viewport(0, 0, canvas.width, canvas.height);
    const [ground, towers, near, sill] = city.counts;
    const group = (part, from, to, rest) => { shared(show, rest); gl.bindVertexArray(body); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.uniform1i(show.u.part, part); faces(from, to); };
    gl.enable(gl.BLEND);
    // Nothing of the city has to be drawn behind the near building: left of its edge everything, beside it only what is above the roof
    const {x, y} = behind();
    gl.enable(gl.SCISSOR_TEST);
    for (const box of [[0, 0, x, canvas.height], [x, y, canvas.width - x, canvas.height - y]]) {
      if (box[2] <= 0 || box[3] <= 0) continue;
      gl.scissor(...box);
      group(GROUND, 0, ground);
      if (cfg.traffic) pass(CAR, CARS);
      group(TOWER, ground, towers);
    }
    gl.disable(gl.SCISSOR_TEST);
    group(NEAR, towers, near);
    pass(LAMP, Math.min(24, BEACONS.length));
    group(NEAR, near, sill, true);          // the window sill neither sinks nor comes closer
    gl.disable(gl.BLEND);
  }

  function stop() { clearTimeout(timer); cancelAnimationFrame(frame); timer = frame = previous = deadline = 0; }
  function schedule() { timer = 0; if (ready && !paused && !document.hidden) frame = requestAnimationFrame(animate); }
  function animate(at) {
    frame = 0;
    if (paused || document.hidden || !ready) return;
    const dt = previous ? Math.min(.1, (at - previous) / 1000) : 0;
    previous = at; time += dt;
    if (Math.abs(time - checked) > LOOK) { checked = time; plan(); }
    follow(dt); draw();
    deadline = Math.max(at, (deadline || at) + 1000 / (idle ? 24 : cfg.fps));
    timer = setTimeout(schedule, Math.max(0, deadline - performance.now() - 4));
  }
  function restart() { stop(); turn++; if (ready && !paused) plan(); schedule(); }
  // Paused or just started: show the result at once.
  function settle() {
    const mine = ++turn; plan();
    return Promise.resolve(load()).then(() => { if (mine === turn && ready && !gl.isContextLost() && here()) { stale = true; follow(Infinity); draw(); } });
  }
  function option({id, value}) {
    if (id === 'location') own = place(value);
    else if (!Object.hasOwn(cfg, id)) return;
    else if (id === 'time') cfg.time = Object.hasOwn(PICK, value) ? value : 'Auto (Clock)';
    else if (id === 'traffic') cfg.traffic = value === true || value === 'true' || value === 1;
    else if (value !== '' && value !== null && Number.isFinite(+value)) cfg[id] = Math.max(id === 'fps' ? 24 : 0, Math.min(id === 'fps' ? 120 : 150, +value));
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
    wide = Math.max(wide, Math.min(FULL, Math.ceil(Math.max(canvas.width, canvas.height * 16 / 9) * 1.2 / 64) * 64));     // a little finer: near walls stretch as the camera moves
    bind(8, kept);
    room = [wide, Math.round(wide * city.sheet[1] / city.sheet[0])];
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, ...room, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    stale = true;
  }
  async function init() {
    const born = ++epoch;
    try {
      layers.clear(); wide = 0;
      city = city || await fetch('city.json', {cache:'no-cache'}).then(r => { if (!r.ok) throw Error('city ' + r.status); return r.json(); });
      if (born !== epoch || gl.isContextLost()) return;
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      kept = texture(8, gl.MIRRORED_REPEAT); sizeCanvas();
      const frameOf = tex => { const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0); return f; };
      target = frameOf(kept); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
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
      texture(7, gl.REPEAT);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, Uint8Array.from(sum, v => Math.max(0, Math.min(255, (v - .47) * 330 + 128))));
      const units = {back:0, win:1, data:2, mask:3, fog:4, noise:7, kept:8};
      mix = program(mixV, mixF, units); show = program(showV, showF, units); bits = program(bitV, bitF, units);
      body = gl.createVertexArray(); gl.bindVertexArray(body);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(city.faces), gl.STATIC_DRAW);
      for (const i of [0, 1]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 24, i * 12); }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, Uint16Array.from({length:city.counts[3] * 6}, (_, i) => (i / 6 | 0) * 4 + [0, 1, 2, 2, 1, 3][i % 6]), gl.STATIC_DRAW);
      gl.uniform4fv(bits.u.at, BEACONS.slice(0, 24).flat()); gl.uniform2fv(bits.u.way, WAY.slice(0, 64).flat()); gl.uniform1f(bits.u.ways, Math.min(64, WAY.length));
      do {
        if (screen().join() !== canvas.width + ',' + canvas.height) sizeCanvas();
        await load();
      } while (born === epoch && !gl.isContextLost() && screen().join() !== canvas.width + ',' + canvas.height && !LAYERS.some(n => layers.get(n)?.failed));
      if (born !== epoch || gl.isContextLost()) return;
      if (!here()) throw Error('The layers could not be loaded');
      plan(); stale = true; follow(Infinity); draw(); ready = true;
      canvas.style.visibility = 'visible'; document.body.style.backgroundImage = 'none';
      restart();
    } catch (error) { if (born === epoch) { ready = false; fallback(); console.error(error); } }
  }
  addEventListener('resize', () => {
    if (!ready) return;
    sizeCanvas(); compose(); draw();        // at once, a resized canvas is empty
    if (paused) settle(); else load();
  });
  canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); epoch++; ready = false; stop(); fallback(); });
  canvas.addEventListener('webglcontextrestored', init);
  init();
})();
