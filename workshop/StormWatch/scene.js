/* Storm Watch: a rotating thunderstorm over the prairie. The painted cloud is walked along its own bands, so it turns; a second painting, lit from inside, shows only where lightning is. */
(() => {
  const canvas = document.querySelector('canvas');
  const gl = canvas.getContext('webgl2', {alpha:false, antialias:false, depth:false, powerPreference:'default'});
  const cfg = {time:'Dusk', wind:'Auto (Live)', lightning:100, rotation:100, fps:48};
  const WIND = {Breeze:.45, Strong:.8, Storm:1.2};
  const GRASS = 5400, SPOTS = 4, LINES = 220;
  let ready = false, paused = false, idle = false, time = 40, blown = 40, turned = 0, wheel = 0, frame = 0, timer = 0, previous = 0, deadline = 0, epoch = 0, checked = 0;
  let sky, cut, blade, bolt, line, plain, many = 0;
  const layers = new Map(), now = {night:0, wind:.7, active:1}, goal = {...now};

  const head = `#version 300 es
    precision highp float;precision highp int;
    uniform float t,blow;                  // seconds; seconds of wind (faster in a gale). Both start over after 10000, and the rates below fit
    uniform vec2 view,mid;
    uniform vec4 spots[${SPOTS}];          // lightning: middle, reach, strength
    uniform vec3 mood;                     // night, wind, light of all lightning on the ground
    uniform sampler2D noise;
    const float W=6.2831853e-4,HOR=.150,WIDE=16./9.;
    vec3 lin(vec3 c){return c*c;}
    float turns(float n,float p){return sin(blow*W*n+p);}
    float gust(vec2 p){float g=texture(noise,vec2(p.x*.42-blow*.0420,p.y*.8+blow*.0030)).r*.7+texture(noise,vec2(p.x*1.3-blow*.0910,p.y*2.1)).g*.3;return smoothstep(.28,.80,g);}
    float flash(vec2 p){float f=0.;for(int i=0;i<${SPOTS};i++){vec2 d=(p-spots[i].xy)*vec2(1.5,1.);f+=spots[i].w*(exp(-dot(d,d)/(spots[i].z*spots[i].z))+.045);}return f;}
    const vec3 VIOLET=vec3(.80,.74,1.);
    // Light on everything that stands on the prairie: what is left of the day, the bright strip in the west, lightning
    vec3 shine(vec2 p,float west){return mix(vec3(.150,.148,.150)+vec3(.23,.175,.060)*west*smoothstep(.95,.0,p.x),vec3(.030,.038,.058),mood.x)+VIOLET*mood.z*(.35+.65*exp(-pow((p.x-spots[0].x)*1.8,2.)));}
  `;
  const vert = head + `
    out vec2 uv;void main(){uv=vec2(gl_VertexID&1,gl_VertexID>>1)*2.;gl_Position=vec4(uv*2.-1.,0,1);}`;
  const grain = 'float grain(){return (fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)/255.;}';
  const skyF = head + grain + `
    in vec2 uv;out vec4 o;uniform sampler2D dark,base,lit,ground,flow;uniform vec3 turn;
    vec2 walk(vec2 p,float d){for(int i=0;i<3;i++)p-=texture(flow,p).rg*d/3.;return p;}
    void main(){
      vec2 s=(uv-.5)*view+mid;vec3 c;
      if(s.y>=HOR){
        vec2 p=vec2(s.x,(s.y-HOR)/(1.-HOR));
        float n=texture(noise,p*vec2(.55,.32)+.13).b,a=fract(turn.x+n*.9),b=fract(a+.5),k=1.-abs(2.*a-1.);k=k*k*(3.-2.*k);
        vec2 curl=(vec2(texture(noise,p*vec2(3.1,2.2)-turn.y*.21).r,texture(noise,p*vec2(3.1,2.2)+.5+turn.y*.17).g)-.5)*.0062*smoothstep(.10,.32,p.y);
        vec2 A=walk(p,(a-.5)*turn.z)+curl,B=walk(p,(b-.5)*turn.z)+curl;
        vec3 d=lin(mix(texture(dark,B).rgb,texture(dark,A).rgb,k)),m=lin(mix(texture(base,B).rgb,texture(base,A).rgb,k)),l=d;
        // between two flashes the storm still glimmers, slowly, at changing places
        float ember=.50+.62*smoothstep(.25,.78,texture(noise,vec2(t*.0110,p.x*.5+.2)).g)+.30*smoothstep(.45,.8,texture(noise,vec2(t*.0370,.7)).r);
        float strip=smoothstep(.17,.05,p.y)*smoothstep(.62,.40,p.x);
        d=mix(d,mix(d*vec3(.40,.46,.62),vec3(dot(d,vec3(.3,.5,.2)))*vec3(.13,.17,.28),strip),mood.x);m=mix(m,mix(m*vec3(.55,.55,.68),vec3(dot(m,vec3(.3,.5,.2)))*vec3(.13,.17,.28),strip),mood.x);
        float f=flash(s);if(f>.002)l=lin(mix(textureLod(lit,B,0.).rgb,textureLod(lit,A,0.).rgb,k));
        c=d+max(m-d,0.)*ember+max(l-d,0.)*f*1.25*(1.-strip*.7);
        c=mix(c,m,strip*(1.-mood.x));
        float side=smoothstep(.66,.95,p.x)*smoothstep(.66,.30,p.y);                 // the rain that falls out of it
        if(side>0.){
          float x=p.x+p.y*.16,w=texture(noise,vec2(x*1.7-t*.0040,p.y*.22+t*.0060)).b,r=texture(noise,vec2(x*4.6+t*.0030,p.y*.55+t*.0410)).r,fine=texture(noise,vec2(x*31.,p.y*1.10+t*.1530)).g*.6+texture(noise,vec2(x*17.,p.y*.70+t*.1170)).r*.4;
          float rain=side*(.30+.70*smoothstep(.30,.74,w*.55+r*.45))*(.78+.44*fine);c=mix(c,c*.58+(vec3(.036,.039,.052)*(1.-.7*mood.x)+VIOLET*f*.10)*1.1,min(rain*.80,.9));
        }
        c+=lin(vec3(.10,.10,.13))*.22*exp(-(s.y-HOR)*60.)*(1.-mood.x);
      }else{
        float q=(HOR-s.y)/HOR,g=texture(noise,vec2(s.x*2./(.1+q)+3.,1./(.12+q))).g;
        vec3 e=lin(texture(ground,vec2(s.x,1.-min(q,.998))).rgb);
        c=e*shine(s,.7)*mix(7.5,4.2,q)*(.72+.42*gust(vec2(s.x,q))*.8+.2*g);
        c=mix(c,mix(vec3(.022,.021,.016),vec3(.004,.005,.009),mood.x)+VIOLET*mood.z*.02,exp(-q*16.)*.75);
        vec2 w=(s-vec2(.128,.132))*vec2(WIDE,3.4);c+=vec3(1.,.50,.14)*.020*exp(-dot(w,w)*700.);
      }
      vec2 e=s-vec2(.52,.50);c*=1.-.50*dot(e,e);
      o=vec4(sqrt(max(c,0.))+grain(),1);
    }`;
  // House, tower, wheel and vane: one square each
  const cutV = head + `
    uniform vec4 place;uniform vec3 pose;out vec2 c;out vec2 at;            // middle, size; angle, how far it is turned away, layer
    void main(){int v=gl_VertexID;c=vec2(v&1,v>>1);vec2 e=c-.5;
      vec2 p=e*place.zw*vec2(WIDE,1.);if(pose.z>.5&&pose.z<1.5){float a=pose.x;p=mat2(cos(a),sin(a),-sin(a),cos(a))*p;}p.x*=pose.y;
      at=place.xy+p/vec2(WIDE,1.);gl_Position=vec4((at-mid)/view*2.,0,1);}`;
  const cutF = head + grain + `
    in vec2 c;in vec2 at;out vec4 o;uniform sampler2D pic;uniform vec3 pose;uniform float lamp;
    void main(){
      vec4 p;if(pose.z>.5&&pose.z<1.5){p=vec4(0);vec2 e=c-.5;for(int i=0;i<4;i++){float a=(float(i)-1.5)*.045*min(1.5,mood.y);p+=texture(pic,mat2(cos(a),sin(a),-sin(a),cos(a))*e+.5)*.25;}}else p=texture(pic,c);
      if(p.a<.004)discard;vec3 l=lin(p.rgb/p.a)*shine(at,1.4)*(pose.z<.5?1.35:1.6);
      if(pose.z<.5){                                                               // lamp light in three windows
        vec2 q=c*vec2(2050.,666.);vec3 g=vec3(0);
        for(int i=0;i<3;i++){vec2 m=i==0?vec2(941.,142.):i==1?vec2(633.,140.):vec2(990.,335.),h=i==0?vec2(38.,58.):i==1?vec2(13.,48.):vec2(30.,37.),d=abs(q-m);
          float in_=smoothstep(h.x+3.,h.x-3.,d.x)*smoothstep(h.y+3.,h.y-3.,d.y),bars=1.-.82*max(smoothstep(6.,2.5,d.x)*step(20.,h.x),smoothstep(6.,2.5,abs(q.y-m.y)));
          g+=vec3(1.,.55,.17)*(in_*bars*(i==0?1.25:i==1?.5:.22)*(.75+.35*smoothstep(h.y,-h.y,q.y-m.y))+.055*exp(-dot(d,d)/9000.)*(i==0?1.:.3));}
        l+=g*lamp;
      }
      o=vec4(sqrt(l)*p.a,p.a);
    }`;
  // Grass: painted clumps in rows, each bent in four steps by the same gusts
  const bladeV = head + `
    const float L[5]=float[5](0.209,0.101,0.059,0.291,0.488),R[5]=float[5](0.585,0.881,0.902,0.883,0.516);                // the painted blades fit between these edges
    out vec2 c;out vec4 tint;out float soft;
    float h(float n){return fract(sin(n*91.345+n*n*.0137)*47453.5453);}
    void main(){
      int v=gl_VertexID%6,seg=gl_VertexID/6;vec2 e=vec2(v==1||v==2||v==4,v==2||v==4||v==5);int row=seg+int(e.y);e=vec2(mix(L[row],R[row],e.x),float(row)*.25);
      float i=float(gl_InstanceID),q=(i+h(i))/float(${GRASS}),z=1./mix(.014,.93,pow(q,1.62)),r=h(i+.37),pic=floor(h(i+.71)*5.999);
      float y=.170/z,k=y/HOR;vec2 at=vec2(fract(i*.61803399+.13*h(i+.5))*1.14-.07,HOR-y);
      float road=.028+.165*pow(min(k,1.),.60),wide=.008+.088*k,off=abs(at.x-road)/wide;
      float sea=texture(noise,vec2(at.x*2.3+z*.11,z*.23)).b,tall=.168/z*(.55+.55*r+.50*sea)*smoothstep(.95,1.7,off+(r-.5)*.4);
      tall*=smoothstep(46.,24.,z);
      if(q>.996){tall*=1.7;at.y-=.045;}at.y-=tall*.20;
      float g=gust(at+vec2(0.,z*.13)),lean=(.10+.42*g)*mood.y+(.030+.060*g)*mood.y*turns(5100.+floor(1700.*r),i*2.1);
      vec2 w=vec2((e.x-.40)*(1.05+.5*r)*(h(i+.91)<.5?1.:.82),e.y);float up=e.y;vec2 p=w*tall;
      p.x+=lean*up*up*tall*.92;p.y-=lean*lean*up*up*tall*.40;p.x+=.016*tall*up*up*turns(14300.+floor(3000.*r),i+up*4.)*mood.y;
      at+=vec2(p.x/WIDE,p.y);c=(vec2(mod(pic,3.),1.-floor(pic/3.))+clamp(e,.012,.988))/vec2(3.,2.);
      float haze=exp(-(z-1.)/8.);tint=vec4(shine(at,1.)*mix(.80,1.25,haze)*(.40+.50*r+.55*sea)*(.42+1.35*g*up)*mix(vec3(.86,1.,.66),vec3(1.12,.98,.68),smoothstep(.1,.9,r*.6+sea*.4)),mix(up,max(up,.62),smoothstep(9.,20.,z)));
      soft=q>.996?2.4:0.;gl_Position=vec4((at-mid)/view*2.,0,1);
    }`;
  const bladeF = `#version 300 es
    precision highp float;in vec2 c;in vec4 tint;in float soft;out vec4 o;uniform sampler2D pic;
    void main(){vec4 p=texture(pic,c,soft-.9);if(p.a<.03)discard;vec3 l=p.rgb/p.a;l=l*l*tint.rgb*mix(.16,1.30,smoothstep(.12,.80,tint.a));o=vec4(sqrt(l)*p.a,p.a);}`;
  const boltV = head + `
    layout(location=0) in vec4 p;out vec2 k;out vec2 at;void main(){k=p.zw;at=p.xy;gl_Position=vec4((p.xy-mid)/view*2.,0,1);}`;
  const boltF = head + `
    in vec2 k;in vec2 at;out vec4 o;uniform sampler2D lit;uniform float power,inside;
    void main(){float a=abs(k.x),h=1.;if(inside>.5)h=smoothstep(.15,.75,dot(texture(lit,vec2(at.x,(at.y-HOR)/(1.-HOR))).rgb,vec3(.4)));
      o=vec4((vec3(1.,.96,1.)*smoothstep(.22,.06,a)*1.5+vec3(.62,.45,1.)*exp(-a*a*7.)*.42*(1.-a))*k.y*power*h*smoothstep(HOR-.001,HOR+.004,at.y),0.);}`;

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
  function texture(unit, wrap, fine) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    const id = gl.createTexture(), sharp = gl.getExtension('EXT_texture_filter_anisotropic');
    gl.bindTexture(gl.TEXTURE_2D, id);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (sharp && (wrap || fine)) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, wrap || gl.CLAMP_TO_EDGE);
    return id;
  }
  const ALL = ['dark', 'sky', 'lit', 'ground', 'farm', 'wheel', 'vane', 'grass'];
  const UNITS = {dark:0, base:1, lit:2, ground:3, noise:8, flow:9, pic:10};
  function load(name, i) {
    const born = epoch, solid = i < 4;
    return fetch(name + '.webp', {cache:'no-cache'}).then(r => { if (!r.ok) throw Error(name + ' ' + r.status); return r.blob(); })
      .then(blob => createImageBitmap(blob, {colorSpaceConversion:'none', premultiplyAlpha:'premultiply', imageOrientation:'flipY'})).then(image => {
        if (born === epoch && !gl.isContextLost()) {
          const id = texture(solid ? i : 10, 0, !solid); gl.texImage2D(gl.TEXTURE_2D, 0, solid ? gl.RGB8 : gl.RGBA8, solid ? gl.RGB : gl.RGBA, gl.UNSIGNED_BYTE, image); gl.generateMipmap(gl.TEXTURE_2D);
          if (!solid) gl.texParameterf(gl.TEXTURE_2D, gl.TEXTURE_MAX_LOD, 5);
          layers.set(name, id);
        }
        image.close();
      });
  }

  // ---- light and wind
  function plan() {
    const live = cfg.wind === 'Auto (Live)', w = live || cfg.time === 'Auto (Clock)' ? Sky.now() : null;
    goal.wind = live ? w && Number.isFinite(w.wind) ? Math.max(.42, Math.min(1.35, .30 + w.wind / 42)) : .7 : WIND[cfg.wind];      // the prairie is never quite still
    goal.active = live && w && w.code >= 95 ? 1.7 : 1;                              // a real thunderstorm outside
    if (cfg.time !== 'Auto (Clock)') goal.night = cfg.time === 'Night' ? 1 : 0;
    else {
      const at = Date.now(), day = new Date(at), clock = day.getHours() + day.getMinutes() / 60, hours = ms => { const d = new Date(ms); return d.getHours() + d.getMinutes() / 60; };
      const rise = w && w.set > w.rise ? hours(w.rise) : 7, set = w && w.set > w.rise ? hours(w.set) : 19, soft = (a, b, v) => { v = Math.max(0, Math.min(1, (v - a) / (b - a))); return v * v * (3 - 2 * v); };
      goal.night = 1 - soft(rise - .8, rise + .3, clock) * (1 - soft(set + .1, set + 1.2, clock));
    }
  }
  function follow(dt) { const k = dt === Infinity ? 1 : 1 - Math.exp(-dt * .8); for (const n in goal) now[n] += (goal[n] - now[n]) * k; }

  // ---- lightning: never more than three pulses a second
  const spots = new Float32Array(SPOTS * 4), mesh = new Float32Array(LINES * 6 * 4);
  let pulses = [], wait = 2.2, power = 0, inside = 0, lamp = 1, ground = 0;
  const any = (a, b) => a + Math.random() * (b - a);
  function path(x0, y0, x1, y1, rough, parts) {
    let p = [[x0, y0], [x1, y1]];
    for (let bend = rough; p.length <= parts; bend *= .54) p = p.flatMap((a, i) => { const b = p[i + 1]; if (!b) return [a]; const dx = (b[0] - a[0]) * 16 / 9, dy = b[1] - a[1], k = any(-bend, bend), m = any(.4, .6); return [a, [a[0] + (b[0] - a[0]) * m - dy * k * 9 / 16, a[1] + dy * m + dx * k]]; });
    return p;
  }
  function trace(p, wide, from, to) {
    for (let i = 0; i + 1 < p.length && many < LINES; i++) {
      const [ax, ay] = p[i], [bx, by] = p[i + 1], dx = (bx - ax) * 16 / 9, dy = by - ay, l = Math.hypot(dx, dy) || 1, nx = -dy / l * wide * 9 / 16, ny = dx / l * wide, ex = dx / l * wide * .12 * 9 / 16, ey = dy / l * wide * .12;
      const far = v => Math.max(0, Math.min(1, v)), ka = far(from + (to - from) * i / p.length), kb = far(from + (to - from) * (i + 1) / p.length), a = [ax - nx - ex, ay - ny - ey, -1, ka], b = [ax + nx - ex, ay + ny - ey, 1, ka], c = [bx - nx + ex, by - ny + ey, -1, kb], d = [bx + nx + ex, by + ny + ey, 1, kb];
      mesh.set([...a, ...b, ...c, ...b, ...d, ...c], many++ * 24);
    }
  }
  function strike() {
    const kind = Math.random(), hit = kind < .42, crawl = !hit && kind < .62; let x, y, reach; many = 0; inside = crawl ? 1 : 0;
    if (hit) {                                                                       // from the base of the cloud to the ground, now and then out of the rain
      x = Math.random() < .75 ? any(.50, .72) : any(.76, .93); y = any(.30, .34) + (x > .75 ? .10 : 0); reach = any(.20, .30);
      const foot = x + any(-.022, .022), main = path(x, y, foot, .1515, .20, 32); trace(main, .0060, 0, 5);
      for (let n = 3 + Math.floor(any(0, 3)); n--;) { const i = 8 + Math.floor(any(0, main.length * .5)), [a, b] = main[i], side = Math.random() < .5 ? -1 : 1; trace(path(a, b, a + side * any(.010, .036), Math.max(.165, b - any(.02, .06)), .24, 8), .0034, .5, .02); }
      y += .13;
    } else if (crawl) {                                                              // or sideways through the upper cloud
      x = any(.62, .90); y = any(.62, .84); reach = any(.22, .32); let at = [x, y]; const dir = x > .75 ? -1 : 1;
      const main = path(...at, x + dir * any(.16, .26), y + any(-.12, .06), .26, 32); trace(main, .0042, .9, .1);
      for (let n = 5; n--;) { const i = 2 + Math.floor(any(0, main.length * .8)), [a, b] = main[i]; trace(path(a, b, a + dir * any(.03, .09), b + any(-.07, .07), .30, 12), .0028, .5, .02); }
    } else { x = any(.38, .92); y = any(.36, .86); reach = any(.12, .27); }          // most of it stays inside
    const loud = hit ? any(.85, 1.25) : any(.55, 1.05); let at = time + .01;
    for (let n = 1 + Math.floor(any(0, 2.7)), i = 0; i < n; i++) { pulses.push({at, x:x + (i ? any(-.05, .05) : 0), y:y + (i ? any(-.03, .05) : 0), reach, a:loud * (i ? any(.4, .95) : 1), hit:hit || crawl, land:hit ? 1 : .35}); at += any(.34, .52); }
    if (many) { gl.bindBuffer(gl.ARRAY_BUFFER, line); gl.bufferSubData(gl.ARRAY_BUFFER, 0, mesh, 0, many * 24); }
  }
  function thunder(dt) {
    const often = cfg.lightning / 100 * now.active;
    if (often > 0 && (wait -= dt * often) <= 0) { strike(); wait = any(2.6, 9.5); }
    pulses = pulses.filter(p => time - p.at < 1.5); spots.fill(0); power = ground = 0; let dip = 0;
    pulses.slice(-SPOTS).forEach((p, i) => {
      const s = time - p.at; if (s < 0) return;
      const f = p.a * Math.min(1, s / .025) * (Math.exp(-s * 11) + .20 * Math.exp(-s * 2.8));
      spots.set([p.x, p.y, p.reach, f], i * 4); ground += f * p.land; if (p.hit) power += p.a * Math.exp(-s * 7) * Math.min(1, s / .02); if (p.land === 1) dip = Math.max(dip, Math.exp(-s * 3.5));
    });
    lamp += ((1 - .75 * dip) * (.94 + .06 * Math.sin(time * 7.3) * Math.sin(time * 2.1)) - lamp) * Math.min(1, dt * 14);     // the lights in the house feel it
  }

  // ---- drawing
  let aside = 0, high = 0, mw = .5, mh = .5;
  function use(p) {
    gl.useProgram(p.id); const u = p.u;
    if (u.t) gl.uniform1f(u.t, time % 10000); if (u.blow) gl.uniform1f(u.blow, blown % 10000);
    gl.uniform2f(u.view, aside, high); gl.uniform2f(u.mid, mw, mh);
    if (u.spots) gl.uniform4fv(u.spots, spots); if (u.mood) gl.uniform3f(u.mood, now.night, now.wind, Math.min(1.1, ground * .42));
    return u;
  }
  function put(name, place, pose) {
    gl.activeTexture(gl.TEXTURE10); gl.bindTexture(gl.TEXTURE_2D, layers.get(name)); gl.uniform4f(cut.u.place, ...place); gl.uniform3f(cut.u.pose, ...pose); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  function draw() {
    const shape = canvas.width / canvas.height / (16 / 9); aside = Math.min(1, shape); high = 1 / Math.max(1, shape);
    mw = Math.max(aside / 2, Math.min(1 - aside / 2, .5 + .10 * Math.min(1, (1 - aside) * 2.5))); mh = high / 2 + (1 - high) * .10;            // narrow screens look at the storm, wide ones keep the ground
    gl.viewport(0, 0, canvas.width, canvas.height); gl.bindVertexArray(plain);
    const u = use(sky); gl.uniform3f(u.turn, turned % 1000, time % 10000 * .01, .085); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.BLEND);
    if (many && power > .004) { gl.blendFunc(gl.ONE, gl.ONE); const b = use(bolt); gl.uniform1f(b.power, Math.min(1.4, power)); gl.uniform1f(b.inside, inside); gl.bindVertexArray(line.vao); gl.drawArrays(gl.TRIANGLES, 0, many * 6); gl.bindVertexArray(plain); }
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    use(cut); gl.uniform1f(cut.u.lamp, lamp);
    const wide = .196, tall = wide * 16 / 9 * 666 / 2050, left = .020, foot = .1475, px = left + wide * 1501 / 2050, py = foot + tall * (1 - 30 / 666), sway = .05 * Math.sin(time * .37) + .03 * Math.sin(time * .91);
    put('farm', [left + wide / 2, foot + tall / 2, wide, tall], [0, 1, 0]);
    put('vane', [px + .0135 * (.8 + sway), py, .026, .026 * 16 / 9 * 102 / 384], [0, .8 + sway, 2]);
    put('wheel', [px, py, .0275, .0275 * 16 / 9], [-wheel, .80 - sway, 1]);
    use(blade); gl.activeTexture(gl.TEXTURE10); gl.bindTexture(gl.TEXTURE_2D, layers.get('grass')); gl.drawArraysInstanced(gl.TRIANGLES, 0, 24, GRASS);
    gl.disable(gl.BLEND);
  }
  function stop() { clearTimeout(timer); cancelAnimationFrame(frame); timer = frame = previous = deadline = 0; }
  function schedule() { timer = 0; if (ready && !paused && !document.hidden) frame = requestAnimationFrame(animate); }
  function step(dt) { time += dt; blown += dt * (.45 + .75 * now.wind); turned += dt / 17 * cfg.rotation / 100; wheel += dt * (.7 + 2.6 * now.wind); }
  function animate(at) {
    frame = 0;
    if (paused || document.hidden || !ready) return;
    const dt = previous ? Math.min(.1, (at - previous) / 1000) : 0;
    previous = at; step(dt);
    if (Math.abs(time - checked) > 5) { checked = time; plan(); }
    follow(dt); thunder(dt); draw();
    deadline = Math.max(at, (deadline || at) + 1000 / (idle ? 24 : cfg.fps));
    timer = setTimeout(schedule, Math.max(0, deadline - performance.now() - 4));
  }
  const asks = () => cfg.wind === 'Auto (Live)' || cfg.time === 'Auto (Clock)';
  function restart() {
    stop(); const on = ready && !paused && !document.hidden;
    if (ready && !paused) plan();
    Sky.run(on && asks()); schedule();
  }
  // Paused: show the result at once.
  function settle() { plan(); if (ready && !gl.isContextLost()) { follow(Infinity); draw(); } }
  function option({id, value}) {
    if (id === 'location') Sky.place(value);
    else if (!Object.hasOwn(cfg, id)) return;
    else if (id === 'time') cfg.time = ['Night', 'Auto (Clock)'].includes(value) ? value : 'Dusk';
    else if (id === 'wind') cfg.wind = Object.hasOwn(WIND, value) ? value : 'Auto (Live)';
    else if (value !== '' && value !== null && Number.isFinite(+value)) cfg[id] = Math.max(id === 'fps' ? 24 : 0, Math.min(id === 'fps' ? 120 : 150, +value));
    if (!ready) return;
    if (paused) settle(); else { plan(); Sky.run(!document.hidden && asks()); }
  }
  if (window.octos?.UserOptions) {
    const settings = new octos.UserOptions();
    settings.on('load', option);
    settings.on('change', option);
  }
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
      layers.clear(); [canvas.width, canvas.height] = screen();
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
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
      texture(8, gl.REPEAT);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, Uint8Array.from(sum, v => Math.max(0, Math.min(255, (v - .506) * 330 + 128)))); gl.generateMipmap(gl.TEXTURE_2D);
      // Which way the cloud moves: along its bands, fastest at the front of its round body, slow at its edges and above.
      const X = 128, Y = 72, F = new Float32Array(X * Y * 2), at = (v, xs, ys) => { let i = 1; while (i < xs.length - 1 && v > xs[i]) i++; const k = Math.max(0, Math.min(1, (v - xs[i - 1]) / (xs[i] - xs[i - 1]))); return ys[i - 1] + (ys[i] - ys[i - 1]) * k; };
      for (let j = 0; j < Y; j++) for (let i = 0; i < X; i++) {
        const u = (i + .5) / X, v = (1 - (j + .5) / Y) * .85, k = at(v, [0, .36, .50, .62, .70, .78], [.55, .95, .80, .10, -.55, -.40]), R = at(v, [0, .30, .45, .62, .72, .80], [.75, .42, .32, .29, .24, .22]), d = (u - .555) / R;
        const go = at(v, [0, .25, .45, .70, .79, .82], [.18, .45, .95, 1, .30, 0]) * (Math.sqrt(Math.max(0, 1 - d * d)) * .9 + .10 * Math.exp(-2 * Math.max(0, Math.abs(d) - 1)) + .05), n = (j * X + i) * 2;
        F[n] = go; F[n + 1] = -go * 2 * k * (u - .555) / .85;
      }
      texture(9); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, X, Y, 0, gl.RG, gl.FLOAT, F); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      sky = program(vert, skyF, UNITS); cut = program(cutV, cutF, UNITS); blade = program(bladeV, bladeF, UNITS); bolt = program(boltV, boltF, UNITS);
      plain = gl.createVertexArray(); line = gl.createBuffer(); line.vao = gl.createVertexArray(); gl.bindVertexArray(line.vao); gl.bindBuffer(gl.ARRAY_BUFFER, line); gl.bufferData(gl.ARRAY_BUFFER, mesh.byteLength, gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0); gl.bindVertexArray(plain); many = 0;
      await Promise.all(ALL.map(load));
      if (born !== epoch || gl.isContextLost()) return;
      [canvas.width, canvas.height] = screen();
      plan(); follow(Infinity); draw(); ready = true;
      canvas.style.visibility = 'visible'; document.body.style.backgroundImage = 'none';
      restart();
    } catch (error) { if (born === epoch) { ready = false; fallback(); console.error(error); } }
  }
  addEventListener('resize', () => { if (ready) { [canvas.width, canvas.height] = screen(); draw(); } });     // at once, a resized canvas is empty
  canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); epoch++; ready = false; stop(); Sky.run(false); fallback(); });
  canvas.addEventListener('webglcontextrestored', init);
  init();
})();
