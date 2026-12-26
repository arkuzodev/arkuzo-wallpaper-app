/* Red Field: spider lilies in the mist. Every flower is a cut-out bent by the same wind; trees, mist and light are drawn from one background. */
(() => {
  const canvas = document.querySelector('canvas');
  const gl = canvas.getContext('webgl2', {alpha:false, antialias:false, depth:false, powerPreference:'default'});
  const cfg = {time:'Auto (Clock)', wind:100, mist:100, petals:100, fps:48};
  // day: how much of the painted night gives way to daylight; mist: its color; much: its density; bright: light on the flowers
  const LOOK = {
    Night:{day:0, r:.17, g:.19, b:.215, much:1, bright:.82},
    Morning:{day:.92, r:.60, g:.65, b:.70, much:1.5, bright:1.22},
    Day:{day:1, r:.47, g:.50, b:.535, much:.85, bright:1.30},
    Evening:{day:.62, r:.33, g:.255, b:.285, much:1.1, bright:.98},
  };
  const FIELD = 520, PETALS = 14;
  const EVERY = 5;                                         // seconds between two looks at the clock
  let ready = false, paused = false, idle = false, time = 40, frame = 0, timer = 0, previous = 0, deadline = 0;
  let back, sprite, veil, epoch = 0, checked = 0, turn = 0;
  const layers = new Map();                                // file name -> {tex, loading, failed}
  const now = {...LOOK.Night}, goal = {...now};

  const head = `#version 300 es
    precision highp float;precision highp int;
    uniform float t;                // seconds, starting over after 10000; every rate below fits a whole number of times
    uniform vec2 view,mid,size;     // visible part of the scene, its middle, pixels
    uniform vec4 mist;              // color, density
    uniform vec3 light;             // daylight, light on the flowers, wind
    uniform sampler2D noise;
    const float W=6.2831853e-4,HOR=.300;                                  // horizon, from the bottom
    float turns(float n,float p){return sin(t*W*n+p);}
    // One wind for everything: gusts run across the field from the right
    float gust(vec2 p){float g=texture(noise,vec2(p.x*.22+t*.0220,p.y*.35+t*.0015)).r;return smoothstep(.25,.85,g)*light.z;}
    float glow(vec2 s){vec2 d=(s-vec2(.50,.335))*vec2(1.5,3.4);return exp(-dot(d,d)*3.2);}    // the cold light low in the mist
  `;
  const vert = head + `
    out vec2 uv;void main(){uv=vec2(gl_VertexID&1,gl_VertexID>>1)*2.;gl_Position=vec4(uv*2.-1.,0,1);}`;
  const grain = 'float grain(){return (fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)/255.;}';
  const backF = head + grain + `
    in vec2 uv;out vec4 o;uniform sampler2D pic;
    void main(){
      vec2 s=(uv-.5)*view+mid,q=s;float low=smoothstep(HOR,HOR-.06,s.y);
      if(low>0.){float near=(HOR-s.y)/HOR;q.x+=(texture(noise,vec2(s.x*3./(.12+near)+t*.03,near*2.)).g-.5)*.010*near*light.z;}
      vec4 p=texture(pic,q);
      float a=texture(noise,vec2(s.x*.55+t*.0040,s.y*1.15-t*.0006)).r,b=texture(noise,vec2(s.x*1.5+t*.0085,s.y*2.9+a*.35)).g,drift=a*.62+b*.38;
      float bank=exp(-pow((s.y-.33)*3.1,2.));                              // the mist lies low between the trunks
      vec3 night=p.rgb*(.72+.60*drift)+mist.rgb*(.10+.34*glow(s))*bank*(drift-.28)*mist.a;
      vec3 pale=mist.rgb*(.66+.34*smoothstep(1.05,.30,s.y)+.30*glow(s)+.26*(drift-.5));
      float through=pow(p.a,.85);through=mix(through,1.,clamp((.16+.75*bank*(.5+.9*drift))*min(mist.a,1.4)*.72,0.,.93));
      vec3 day=pale*through;
      vec3 field=mix(p.rgb*3.4+vec3(.16,.022,.032),pale*.92,clamp(exp((s.y-HOR)*17.)*mist.a*.95,0.,1.));day=mix(day,field,low);
      vec3 c=mix(night,day,light.x);
      vec2 e=s-vec2(.45,.42);c*=1.-.34*dot(e,e)*light.x;
      o=vec4(c+grain(),1);
    }`;
  // Cut-outs. A grid of 'cells' squares per picture, so tall ones can bend; no buffers, everything comes from the numbers of corner and flower.
  const HERO = 0, ROW = 1, PETAL = 2, CLUMP = 3;
  const spriteV = head + `
    uniform int kind,cells;uniform vec4 place,root;                        // left, bottom, width, height; foot and heart of the flower in the picture
    out vec2 c;out vec4 tint;out vec3 haze;out float soft;out float foot;
    float h(float n){return fract(sin(n*91.345+n*n*.0137)*47453.5453);}
    void main(){
      int v=gl_VertexID%6,n=gl_VertexID/6;vec2 e=vec2(v==1||v==2||v==4,v==2||v==4||v==5);
      e=(vec2(n%cells,n/cells)+e)/float(cells);
      float i=float(gl_InstanceID),wide=16./9.;vec2 p;tint=vec4(1);haze=vec3(0);soft=0.;foot=1.;c=e;
      if(kind==${HERO}||kind==${CLUMP}){
        vec2 q=vec2(e.x-root.x,e.y);float g=gust(place.xy+vec2(.2,.3)),ph=root.z*9.+place.x*7.;
        float bend=(.010+.050*g+.010*turns(1100.,ph)*(.35+g)+.006*turns(2310.,ph*2.))*light.z*root.w;
        float up=q.y*q.y;p=q*place.zw;p.x*=wide;                            // now in units of the height
        vec2 off=vec2(-bend*up,-bend*bend*.5*up)*place.w*2.2;
        vec2 d=(e-vec2(root.y,root.z))*vec2(place.z*wide,place.w)/place.w;float far=dot(d,d);
        float nod=bend*.55*smoothstep(.15,.7,q.y);off+=nod*vec2(-d.y,d.x)*place.w;                 // the head nods
        float a=atan(d.y,d.x);
        off+=vec2(-d.y,d.x)*place.w*min(far,.5)*(.050*turns(3600.,a*2.-far*5.+ph)+.028*turns(6100.,a*5.-far*8.))*(.25+g)*light.z*root.w;   // stamens and tips lag behind
        p+=off;p.x/=wide;p+=vec2(place.x+root.x*place.z,place.y);
        float low=smoothstep(.30,-.02,p.y);tint=vec4(vec3(light.y*mix(1.,.62,low)*mix(.74,1.06,smoothstep(-.35,.45,dot(d,vec2(.6,.8))))),1.);haze=mist.rgb*.10*low*mist.a;
        if(kind==${CLUMP}){tint.rgb*=mix(.62,.85,light.x);haze*=.6;}
      }else if(kind==${ROW}){
        float q=(i+h(i))/${FIELD}.,z=sqrt(mix(92.,1.45,q)),r=h(i+.37),pic=floor(h(i+.71)*5.999),flip=step(.5,h(i+.13));
        vec2 at=vec2(fract(i*.61803399+.13*h(i+.5))*1.16-.08,HOR-.345/z);float tall=.46/z*(.78+.44*r);
        float g=gust(at+vec2(0.,z*.21)),lean=(.03+.22*g+.05*turns(1500.+floor(r*600.),i*2.1)*(.3+g))*light.z*.8;
        vec2 w=e-vec2(.5,.13);p=vec2(w.x*tall/wide,w.y*tall);p.x-=lean*w.y*tall*(.4+w.y)/wide;p+=at+vec2(0.,-.62*tall);
        c=(vec2(mod(pic,3.)+mix(e.x,1.-e.x,flip),1.-floor(pic/3.)+e.y)+0.)/vec2(3.,2.);
        float clear=exp(-(z-1.2)/mix(4.6,5.2,light.x)*mix(1.,mist.a,.7));
        float shine=(.30+.62*r)*(.62+1.0*glow(vec2(at.x,.30)))*light.y;
        vec3 air=mix(mist.rgb*vec3(.62,.30,.32)*(.10+.62*glow(vec2(at.x,.32))),mist.rgb*.92,light.x);
        tint=vec4(vec3(shine*clear),1.);haze=air*(1.-clear);soft=mix(1.2,0.,smoothstep(1.2,2.4,z));foot=(e.y-.12)*4.;
      }else{
        float r=h(i+.2),near=h(i+.6);near*=near;float pace=round(90.+170.*r+120.*near)*1e-4,k=fract(h(i)+t*pace*1.0),pic=floor(h(i+.9)*5.999);
        p=vec2(1.22-1.5*k,mix(1.12,.02,k)*mix(.85,1.1,h(i+.4))+.10*h(i+.8)+.030*turns(1900.+floor(700.*r),i)+.018*turns(3700.,i*3.));
        float roll=t*W*round(900.+1260.*r)+i*2.,flipA=t*W*round(2600.+1900.*near)+i;float s=mix(.050,.200,near);
        vec2 w=(e-.5)*s;w.x*=.35+.65*abs(cos(flipA));float a=roll*(step(.5,r)*2.-1.);w=mat2(cos(a),sin(a),-sin(a),cos(a))*w;p+=w/vec2(wide,1.);
        c=(vec2(mod(pic,3.),1.-floor(pic/3.))+e)/vec2(3.,2.);
        float clear=mix(.35,1.,smoothstep(.04,.12,s));tint=vec4(vec3(light.y*(.55+.55*abs(sin(flipA)))*clear),1.)*smoothstep(0.,.06,k)*smoothstep(1.,.9,k);haze=mist.rgb*.5*(1.-clear)*tint.a;soft=smoothstep(.10,.15,s)*2.2;
      }
      gl_Position=vec4((p-mid)/view*2.,0,1);
    }`;
  const spriteF = `#version 300 es
    precision highp float;
    in vec2 c;in vec4 tint;in vec3 haze;in float soft;in float foot;out vec4 o;uniform sampler2D pic;${grain}
    void main(){vec4 p=texture(pic,c,soft)*clamp(foot,0.,1.);if(p.a<.004)discard;float top=max(p.r/p.a,.001);p.rgb*=mix(.70,1.08,smoothstep(.12,.72,top));o=vec4((p.rgb*tint.rgb+haze*p.a),p.a*tint.a);o.rgb+=grain()*o.a;}`;
  // A thin veil that drifts in front of the field and behind the large flowers
  const veilF = head + grain + `
    in vec2 uv;out vec4 o;
    void main(){
      vec2 s=(uv-.5)*view+mid;float y=(s.y-.265)*7.2,a=exp(-y*y);if(a<.01)discard;
      float n=texture(noise,vec2(s.x*.75+t*.0110,s.y*2.3)).b*.6+texture(noise,vec2(s.x*2.1+t*.0170,s.y*5.+.4)).r*.4;
      a*=smoothstep(.30,.80,n)*.50*mist.a;a=min(a*(.55+.6*glow(s)),.8);
      vec3 c=mist.rgb*mix(.30+.75*glow(s),.96,light.x);o=vec4(c*a+grain(),a);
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
  function texture(unit, wrap, mips) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    const id = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, id);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, wrap || gl.CLAMP_TO_EDGE);
    return id;
  }
  function fetchLayer(name) {
    let layer = layers.get(name);
    if (!layer) layers.set(name, layer = {tex:null, loading:null});
    if (layer.tex || layer.loading) return layer.loading;
    const born = epoch, flat = name === 'back';            // its alpha is a mask, the others are cut-outs
    return layer.loading = fetch(name + '.webp', {cache:'no-cache'}).then(r => { if (!r.ok) throw Error(name + ' ' + r.status); return r.blob(); })
      .then(blob => createImageBitmap(blob, {colorSpaceConversion:'none', premultiplyAlpha:flat ? 'none' : 'premultiply', imageOrientation:'flipY'})).then(image => {
        layer.loading = null;
        if (born !== epoch || gl.isContextLost()) return image.close();
        layer.tex = texture(15, 0, !flat);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
        if (!flat) gl.generateMipmap(gl.TEXTURE_2D);
        image.close();
      }).catch(error => { layer.loading = null; if (born === epoch) console.error(error); });
  }
  const ALL = ['back', 'field', 'hero1', 'hero2', 'clump', 'petals'];
  const load = () => Promise.all(ALL.map(n => fetchLayer(n)));
  const here = () => ALL.every(n => layers.get(n)?.tex);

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

  // Night, a pale morning, an overcast day, a dim evening, each running into the next.
  function plan() {
    if (LOOK[cfg.time]) { Object.assign(goal, LOOK[cfg.time]); return; }
    const d = new Date(), h = d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600, [rise, long] = daylight(d), since = (h - rise + 48) % 24;
    const L = LOOK, stops = [[0, L.Morning], [Math.min(2.2, long * .35), L.Day], [Math.max(long - 1.8, long * .65), L.Day], [long, L.Evening], [long + 1.1, L.Night], [22.9, L.Night], [24, L.Morning]];
    const i = stops.findIndex(s => s[0] > since), [a, x] = stops[i - 1], [b, y] = stops[i], k = (since - a) / (b - a), f = k * k * (3 - 2 * k);
    for (const n in goal) goal[n] = x[n] + (y[n] - x[n]) * f;
  }
  function follow(dt) {
    const speed = dt === Infinity ? 1 : 1 - Math.exp(-dt * 1.4);
    for (const k in goal) { const gap = goal[k] - now[k]; now[k] = Math.abs(gap) < .001 ? goal[k] : now[k] + gap * speed; }
  }
  function bind(unit, tex) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); }
  function shared(p) {
    gl.useProgram(p.id);
    const shape = canvas.width / canvas.height / (16 / 9), w = Math.min(1, shape), h = 1 / Math.max(1, shape);
    gl.uniform1f(p.u.t, time % 10000);
    gl.uniform2f(p.u.view, w, h); if (p.u.size) gl.uniform2f(p.u.size, canvas.width, canvas.height);
    gl.uniform2f(p.u.mid, Math.max(w / 2, Math.min(1 - w / 2, .5 - .27 * (1 - w))), .5 - .10 * (1 - h));     // narrow screens look at the large flower
    if (p.u.mist) gl.uniform4f(p.u.mist, now.r, now.g, now.b, now.much * cfg.mist / 100);
    if (p.u.light) gl.uniform3f(p.u.light, now.day, now.bright, cfg.wind / 100);
  }
  function put(kind, name, cells, count, place, root) {
    bind(0, layers.get(name).tex);
    gl.uniform1i(sprite.u.kind, kind); gl.uniform1i(sprite.u.cells, cells);
    if (place) { gl.uniform4f(sprite.u.place, ...place); gl.uniform4f(sprite.u.root, ...root); }
    gl.drawArraysInstanced(gl.TRIANGLES, 0, cells * cells * 6, count);
  }
  function draw() {
    gl.viewport(0, 0, canvas.width, canvas.height);
    bind(0, layers.get('back').tex); shared(back); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    shared(sprite); put(ROW, 'field', 1, FIELD);
    if (cfg.mist) { shared(veil); gl.drawArrays(gl.TRIANGLES, 0, 3); }
    shared(sprite);
    put(HERO, 'hero2', 28, 1, [.262, -.150, .330, .5407], [.0989, .29, .52, 1.1]);
    put(HERO, 'hero1', 36, 1, [-.020, -.020, .530, .8906], [.2379, .47, .52, .8]);
    if (cfg.petals) put(PETAL, 'petals', 1, Math.round(PETALS * cfg.petals / 100));
    put(CLUMP, 'clump', 16, 1, [-.110, -.270, .430, .5004], [.35, .45, .5, 1.25]);
    gl.disable(gl.BLEND);
  }

  function stop() { clearTimeout(timer); cancelAnimationFrame(frame); timer = frame = previous = deadline = 0; }
  function schedule() { timer = 0; if (ready && !paused && !document.hidden) frame = requestAnimationFrame(animate); }
  function animate(at) {
    frame = 0;
    if (paused || document.hidden || !ready) return;
    const dt = previous ? Math.min(.1, (at - previous) / 1000) : 0;
    previous = at; time += dt;
    if (Math.abs(time - checked) > EVERY) { checked = time; plan(); }
    follow(dt); draw();
    deadline = Math.max(at, (deadline || at) + 1000 / (idle ? 24 : cfg.fps));
    timer = setTimeout(schedule, Math.max(0, deadline - performance.now() - 4));
  }
  function restart() { stop(); turn++; if (ready && !paused) plan(); schedule(); }
  // Paused or just started: show the result at once.
  function settle() {
    const mine = ++turn; plan();
    return Promise.resolve(load()).then(() => { if (mine === turn && ready && !gl.isContextLost() && here()) { follow(Infinity); draw(); } });
  }
  function option({id, value}) {
    if (id === 'location') own = place(value);
    else if (!Object.hasOwn(cfg, id)) return;
    else if (id === 'time') cfg.time = Object.hasOwn(LOOK, value) ? value : 'Auto (Clock)';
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
  async function init() {
    const born = ++epoch;
    try {
      layers.clear(); [canvas.width, canvas.height] = screen();
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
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
      const units = {pic:0, noise:6};
      back = program(vert, backF, units); sprite = program(spriteV, spriteF, units); veil = program(vert, veilF, units);
      await load();
      if (born !== epoch || gl.isContextLost()) return;
      if (!here()) throw Error('The layers could not be loaded');
      [canvas.width, canvas.height] = screen();
      plan(); follow(Infinity); draw(); ready = true;
      canvas.style.visibility = 'visible'; document.body.style.backgroundImage = 'none';
      restart();
    } catch (error) { if (born === epoch) { ready = false; fallback(); console.error(error); } }
  }
  addEventListener('resize', () => {
    if (!ready) return;
    [canvas.width, canvas.height] = screen(); draw();        // at once, a resized canvas is empty
  });
  canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); epoch++; ready = false; stop(); fallback(); });
  canvas.addEventListener('webglcontextrestored', init);
  init();
})();
