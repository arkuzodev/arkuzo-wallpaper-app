/* Drowned Village: a bell tower in a lake. Sky, mountains, tower and bell are cut-outs lit by one light; the lake is a calculated surface that mirrors them. */
(() => {
  const canvas = document.querySelector('canvas');
  const gl = canvas.getContext('webgl2', {alpha:false, antialias:false, depth:false, powerPreference:'default'});
  const cfg = {time:'Before Dawn', weather:'Auto (Live)', fog:100, lamps:true, bell:true, volume:40, fps:48};
  // Colors as seen on the screen. top, low: the sky; glow: light behind the right ridge; amb: light from everywhere; sun: light from the left (sun or moon); air: haze between the ridges; fog; much: its density
  const LOOK = {
    'Before Dawn':{top:[.235,.315,.450], low:[.430,.475,.560], glow:[.82,.60,.33], amb:[.300,.390,.500], sun:[.56,.47,.35], air:[.215,.285,.385], fog:[.330,.385,.475], much:1, stars:.10, moon:0, lamps:.30},
    'Morning':{top:[.42,.54,.68], low:[.80,.74,.68], glow:[.98,.74,.46], amb:[.50,.57,.66], sun:[1.22,.94,.66], air:[.50,.55,.62], fog:[.66,.64,.63], much:1.35, stars:0, moon:0, lamps:0},
    'Day':{top:[.47,.52,.57], low:[.66,.69,.71], glow:[.70,.71,.71], amb:[.60,.65,.70], sun:[.30,.30,.29], air:[.47,.52,.56], fog:[.60,.64,.67], much:1.1, stars:0, moon:0, lamps:0},
    'Dusk':{top:[.27,.27,.41], low:[.52,.43,.48], glow:[.86,.49,.33], amb:[.34,.35,.45], sun:[.24,.18,.20], air:[.28,.28,.38], fog:[.39,.37,.45], much:.9, stars:.05, moon:0, lamps:.5},
    'Night':{top:[.055,.085,.145], low:[.125,.175,.255], glow:[.17,.21,.28], amb:[.165,.225,.315], sun:[.40,.47,.57], air:[.105,.150,.220], fog:[.195,.245,.330], much:.9, stars:1, moon:1, lamps:1},
  };
  const RINGS = 14, TOWER = 13.25, TX = 5.86;                 // distance and side of the tower, in heights of the eye above the water
  let ready = false, paused = false, idle = false, time = 40, frame = 0, timer = 0, previous = 0, deadline = 0, epoch = 0, turn = 0, checked = 0;
  let main;
  const layers = new Map(), rings = new Float32Array(RINGS * 4).fill(-1e6);
  const flat = l => [...l.top, ...l.low, ...l.glow, ...l.amb, ...l.sun, ...l.air, ...l.fog, l.much, l.stars, l.moon, l.lamps];
  const now = flat(LOOK['Before Dawn']), goal = now.slice(), air = {wind:.35, rain:0, mist:1}, sky = {...air};

  const vert = `#version 300 es
    out vec2 uv;void main(){uv=vec2(gl_VertexID&1,gl_VertexID>>1)*2.;gl_Position=vec4(uv*2.-1.,0,1);}`;
  const frag = `#version 300 es
    precision highp float;precision highp int;
    in vec2 uv;out vec4 o;
    uniform float t;                       // seconds, starting over after 10000; every rate below fits a whole number of times
    uniform vec2 view,mid,size;
    uniform vec3 look[7];uniform vec4 more; // colors of LOOK; fog, stars, moon, lamps
    uniform vec3 live;                     // wind, rain, angle of the bell
    uniform vec4 rings[${RINGS}];          // middle, age, strength
    uniform sampler2D noise,back,sunny,tower,towerSun,bell,sunken;
    const float W=6.2831853e-4,HOR=.4860,SHORE=.4772,FAR=113.6,WIDE=16./9.,TZ=${TOWER},FOOT=.4105;
    vec3 lin(vec3 c){return c*c;}
    float h1(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}

    vec3 heaven(vec2 p,float blur){
      float up=clamp((p.y-.70)/.34,0.,1.6);vec3 c=mix(look[1],look[0],smoothstep(0.,1.,up));
      vec2 g=(p-vec2(1.01,.765))*vec2(1.9,4.6);c+=look[2]*exp(-dot(g,g)*1.25)*.62;
      float veil=texture(noise,vec2(p.x*.55+t*.0008,p.y*2.1)).r*.6+texture(noise,vec2(p.x*1.7+t*.0013,p.y*5.5)).g*.4;
      c*=.975+.07*smoothstep(.35,.8,veil);
      if(more.y>.01&&blur<1.){
        vec2 q=p*vec2(WIDE,1.)*95.,i=floor(q),f=fract(q)-.5;float r=h1(i);vec2 at=(vec2(h1(i+7.),h1(i+3.))-.5)*.7;
        float s=step(.86,r)*exp(-dot(f-at,f-at)*mix(260.,90.,fract(r*57.)))*(.35+.65*fract(r*91.));
        c+=vec3(.80,.88,1.)*s*more.y*(1.-.6*veil)*(.8+.2*sin(t*W*floor(2000.+9000.*r)));
      }
      if(more.z>.01){vec2 m=(p-vec2(.566,.950))*vec2(WIDE,1.);float r=length(m);
        c+=look[4]*(.62*exp(-r*7.5)+.8*exp(-r*42.))*more.z*(.8+.3*veil);
        float disc=smoothstep(.0168,.0156,r);c=mix(c,vec3(.93,.95,.98)*(.86+.22*texture(noise,m*9.+.3).b),disc*more.z);}
      return lin(max(c,0.));
    }
    // Sky and mountains. The alpha of the picture is nearness: 0 sky, 1 the near slope.
    vec3 land(vec2 p,float blur){
      vec3 s=heaven(p,blur);vec2 q=vec2(p.x,(p.y-SHORE)/(1.-SHORE));
      vec4 m=textureLod(back,vec2(q.x,min(q.y,.998)),blur);if(blur<.01)m=texture(back,vec2(q.x,min(q.y,.998)));
      vec4 n=blur<.01?texture(sunny,q):textureLod(sunny,q,blur);
      float on=n.a*(1.-smoothstep(1.,1.05,p.y));if(on<=.002)return s;
      float near=clamp((m.a-.12)/.88,0.,1.);
      vec3 l=lin(m.rgb)*lin(look[3])*mix(1.35,.62,near)+lin(n.rgb)*lin(look[4])*1.9*mix(1.,.6,near)*mix(.28,1.,smoothstep(.55,1.,look[4].r));      // before dawn only the tower catches the light
      l=mix(l,lin(look[5]),(1.-near)*(.70+.18*smoothstep(.8,.5,p.y))+.05);
      return mix(s,l,on);
    }
    // Fog lies in four sheets on the lake. 'from' is a point, 'dir' how side and height change with distance.
    vec4 mist(vec2 from,vec2 dir,float a,float b){
      vec4 sum=vec4(0);if(more.x<=0.)return sum;
      for(int i=0;i<4;i++){
        float Z=i==0?8.6:i==1?21.:i==2?52.:112.;if(Z<=a||Z>=b)continue;
        vec2 q=from+dir*(Z-a);if(q.y<-.02*Z)continue;
        float tall=i==0?.17:i==1?.62:i==2?2.1:6.4,f=float(i),x=q.x/Z,y=max(q.y,0.)/tall;
        float n=texture(noise,vec2(x*.62+t*(.0011+.0004*f)+f*.37,y*.17-t*.0006+f*.21)).r*.62+texture(noise,vec2(x*1.9+t*(.0021+.0006*f),y*.42+f*.4)).g*.38;
        float lift=texture(noise,vec2(x*.33-t*.0005+f*.13,f*.31)).b;                          // here and there it climbs
        float k=exp(-y*mix(2.6,.62,smoothstep(.40,.85,lift)))*smoothstep(.22,.80,n+.16*exp(-y*3.));
        k*=(i==0?.24:i==1?.44:i==2?.62:.88)*more.x*(i==3?1.:smoothstep(0.,i<2?.75:.10,y));k=min(k,.93);
        sum=sum+vec4(lin(look[6])*(.82+.36*n)*k,k)*(1.-sum.a);
      }
      return sum;
    }
    // The tower with its bell, at a place on its picture; premultiplied
    vec4 stone(vec2 p,float blur){
      vec2 q=vec2((p.x-.6885)/.1232,(p.y-FOOT)/.3990);if(q.x<0.||q.x>1.||q.y<0.||q.y>1.)return vec4(0);
      vec4 c=blur<.01?texture(tower,q):textureLod(tower,q,blur);
      vec3 s=blur<.01?texture(towerSun,q).rgb:textureLod(towerSun,q,blur).rgb;
      float wet=smoothstep(.075,.03,q.y);
      vec3 l=lin(c.rgb/max(c.a,.01))*lin(look[3])*1.02*mix(1.,.55,wet)*(.80+.35*q.y)+lin(s/max(c.a,.01))*lin(look[4])*1.35*mix(1.,.6,wet);
      vec4 r=vec4(l*c.a,c.a);
      if(r.a<.99&&q.y>.40&&q.y<.72){                                             // the bell hangs from the beam, behind the wall
        vec2 b=(q-vec2(.432,.6205))*vec2(.1232*WIDE,.3990);float a=live.z;b=mat2(cos(a),-sin(a),sin(a),cos(a))*b;
        b=b/vec2(.0545)+vec2(.5,.93);
        if(b.x>0.&&b.x<1.&&b.y>0.&&b.y<1.){vec4 e=blur<.01?texture(bell,b):textureLod(bell,b,max(0.,blur-1.));
          r+=vec4(lin(e.rgb/max(e.a,.01))*(lin(look[3])*1.25+lin(look[4])*.8*smoothstep(.75,.2,b.x))*e.a,e.a)*(1.-r.a);}
      }
      return r;
    }
    vec2 surface(vec2 P,float z,float px){
      float foot=z*z*px;                                                        // how much water one pixel covers in depth
      vec2 big=vec2(t*.0100,t*.0060);float patchy=texture(noise,P*vec2(.012,.020)+vec2(t*.0040,t*.0015)).r;
      float blow=live.x*smoothstep(.36,.78,patchy);
      vec2 g=(texture(noise,P*vec2(.085,.115)+big).rg-.5)*(.010+.030*blow)+(texture(noise,P*vec2(.31,.40)-big.yx*2.3).gb-.5)*(.004+.075*blow);
      g+=(texture(noise,P*vec2(1.1,1.5)+big*vec2(5.,-3.)).rb-.5)*(.002+.085*blow);
      for(int i=0;i<${RINGS};i++){
        vec4 k=rings[i];if(k.w<=0.||k.z<0.)continue;
        vec2 q=P-k.xy;float r=length(q),R=.78*k.z,w=.34+.055*k.z,e=(r-R)/w;if(abs(e)>2.6)continue;
        float K=7.4,a=k.w*exp(-e*e-k.z*.13)/sqrt(.6+r*.55)*exp(-pow(foot*K*.42,2.));
        g+=q/max(r,.05)*a*cos((r-R)*K);
      }
      if(live.y>.01&&z<34.){                                                    // rain: every cell of the grid gets its drop at its own moment
        for(int j=0;j<2;j++){
          float cell=j==0?.62:1.15;vec2 c=P/cell+float(j)*3.7,i=floor(c);float r=h1(i+float(j)*11.),beat=t*mix(.7,1.3,h1(i+5.))+r*9.,n=floor(beat),a=fract(beat);
          if(h1(i+n*.137)>live.y*.9)continue;
          vec2 q=(fract(c)-.5-(vec2(h1(i+n*.31),h1(i+n*.73))-.5)*.5)*cell;float d=length(q),R=a*.30*cell/.62,e=(d-R)/.040;
          g+=q/max(d,.01)*exp(-e*e)*sin((d-R)*62.)*.30*(1.-a)*(1.-a)*exp(-pow(foot*26.,2.));
        }
        g+=(vec2(h1(floor(P*vec2(9.,5.))+floor(t*9.)),h1(floor(P*vec2(9.,5.))+floor(t*9.)+3.))-.5)*.010*live.y;
      }
      return g;
    }
    void main(){
      vec2 s=(uv-.5)*view+mid;float dx=(s.x-.5)*WIDE,px=view.y/size.y;vec3 c;
      vec4 wall=stone(s,0.);
      if(wall.a>.996)c=wall.rgb;
      else if(s.y>=SHORE)c=land(s,0.);
      else{
        float d=HOR-s.y,z=1./d;vec2 P=vec2(dx*z,z),g=surface(P,z,px);
        float ry=max(d+2.*(g.y+dx*g.x),.004),rx=dx-2.*(d+g.y)*g.x,rough=clamp(log2(1.+(live.x*.25+live.y*.8)*3.*(1.-d)),0.,2.4);
        vec2 far=vec2(.5+(P.x+rx*(FAR-z))/FAR/WIDE,SHORE+ry*(1.-z/FAR));
        vec3 m=land(vec2(clamp(far.x,.001,.999),far.y),.6+rough);
        bool before=z<TZ;
        vec4 fogBack=mist(vec2(P.x,0.),vec2(rx,ry),max(z,before?TZ:z),1e3);
        m=m*(1.-fogBack.a)+fogBack.rgb;
        if(before){vec4 w=stone(vec2(.5+(P.x+rx*(TZ-z))/TZ/WIDE,FOOT+ry*(1.-z/TZ)),.8+rough);m=m*(1.-w.a)+w.rgb;}
        float cosine=clamp((d+g.y+dx*g.x)/sqrt(1.+dx*dx+d*d),0.,1.),F=mix(.40,1.,pow(1.-cosine,3.2));
        // Under the surface: the village, bent by the same waves
        vec2 q=(s+vec2(g.x,g.y)*.11+vec2(0.,.002*sin(t*W*900.+s.x*30.))-vec2(.262,-.075))/vec2(.52);
        vec3 deep=lin(look[3])*vec3(.010,.022,.030);
        if(q.x>0.&&q.x<1.&&q.y>0.&&q.y<1.){
          vec3 v=texture(sunken,q).rgb;deep+=lin(max(mix(v,vec3(dot(v,vec3(.3,.5,.2))),.35)-vec3(.0,.008,.022),0.))*(lin(look[3])*6.2+lin(look[4])*1.6)*smoothstep(.0,.16,q.x)*smoothstep(1.,.84,q.x);
          if(more.w>.01){                                                        // lamps in the drowned houses
            vec3 lamp=vec3(0);
            for(int i=0;i<3;i++){vec2 e=q-(i==0?vec2(.6265,.462):i==1?vec2(.378,.634):vec2(.246,.562)),b=i==0?vec2(.0275,.052):vec2(.017,.014);float f=float(i);
              float on=.72+.28*texture(noise,vec2(t*(.043+.011*f),f*.3)).r;vec2 w=smoothstep(b*1.12,b*.72,abs(e));
              lamp+=vec3(1.,.46,.13)*(w.x*w.y*(i==0?.60:.34)*exp(-dot(e-vec2(0.,-.4*b.y),e-vec2(0.,-.4*b.y))/dot(b,b)*1.5)*(i==0?1.-.72*max(smoothstep(.0042,.0018,abs(e.x)),smoothstep(.0042,.0018,abs(e.y-.008))):1.)+exp(-dot(e,e)*90.)*(i==0?.020:.010))*on;}
            deep+=lamp*more.w*.85;
          }
        }
        c=m*F+deep*(1.-F*.75);
        c=mix(c,lin(look[6])*.5,live.y*.10);
      }
      if(s.y<SHORE+.40){
        vec4 f=mist(vec2(0.,1.),vec2(dx,s.y-HOR),0.,s.y<SHORE?1./(HOR-s.y):1e3);
        vec4 front=mist(vec2(0.,1.),vec2(dx,s.y-HOR),0.,TZ);
        vec3 open=c*(1.-f.a)+f.rgb;                                              // the tower stands behind the first sheet only
        if(wall.a>.996)c=wall.rgb*(1.-front.a)+front.rgb;
        else c=open*(1.-wall.a)+(wall.rgb*(1.-front.a)+front.rgb*wall.a);
      }else c=c*(wall.a>.996?1.:1.-wall.a)+(wall.a>.996?vec3(0):wall.rgb);
      if(live.y>.01){                                                            // falling rain, three distances
        float r=0.;for(int j=0;j<3;j++){float f=float(j),k=44.+38.*f;vec2 q=vec2((s.x*WIDE+s.y*(.045+.05*live.x))*k+f*9.,s.y*(3.4+1.5*f)+t*(5.2-.7*f));vec2 i=vec2(floor(q.x),0.);q.y+=h1(i+f)*7.;i.y=floor(q.y);
          float on=step(h1(i+f*3.),live.y*.42),e=abs(fract(q.x)-.5),v=fract(q.y);r+=on*smoothstep(.085+.03*f,.0,e)*smoothstep(.12,.40,v)*smoothstep(.66,.42,v)*(.066-.012*f)*(.4+.6*h1(i+9.));}
        c+=lin(look[6])*r*1.1;
      }
      vec2 e=s-vec2(.60,.55);c*=1.-.42*dot(e,e);
      c=sqrt(max(c,0.));
      o=vec4(c+(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)/255.,1);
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
  function texture(unit, wrap) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    const id = gl.createTexture(), sharp = gl.getExtension('EXT_texture_filter_anisotropic');
    gl.bindTexture(gl.TEXTURE_2D, id);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (sharp && wrap) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, wrap || gl.CLAMP_TO_EDGE);
    return id;
  }
  const ALL = ['back', 'sunny', 'tower', 'towerSun', 'bell', 'sunken'];
  const UNITS = {noise:6}; ALL.forEach((n, i) => { UNITS[n] = i; });
  function load(name) {
    const born = epoch, straight = name === 'back' || name === 'sunny';    // nearness and outline, the others are cut-outs
    return fetch(name + '.webp', {cache:'no-cache'}).then(r => { if (!r.ok) throw Error(name + ' ' + r.status); return r.blob(); })
      .then(blob => createImageBitmap(blob, {colorSpaceConversion:'none', premultiplyAlpha:straight ? 'none' : 'premultiply', imageOrientation:'flipY'})).then(image => {
        if (born === epoch && !gl.isContextLost()) { texture(UNITS[name]); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, image); gl.generateMipmap(gl.TEXTURE_2D); layers.set(name, true); }
        image.close();
      });
  }

  // ---- light and weather
  function plan() {
    const d = new Date(), h = d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600, live = Sky.now(), w = cfg.weather === 'Auto (Live)' ? live : null;
    if (LOOK[cfg.time]) flat(LOOK[cfg.time]).forEach((v, i) => { goal[i] = v; });
    else {
      let rise = 7, long = 12;
      if (live && live.set > live.rise) { const r = new Date(live.rise); rise = r.getHours() + r.getMinutes() / 60; long = Math.max(2, Math.min(22, (live.set - live.rise) / 36e5)); }
      const L = LOOK, since = (h - rise + 49.6) % 24, stops = [[0, L.Night], [.7, L['Before Dawn']], [1.5, L['Before Dawn']], [2.3, L.Morning], [1.6 + Math.min(3, long * .35), L.Day], [1.6 + Math.max(long - 1.6, long * .65), L.Day], [1.6 + long, L.Dusk], [2.1 + long, L.Dusk], [Math.min(23.9, 2.9 + long), L.Night], [24, L.Night]];
      const i = Math.max(1, stops.findIndex(s => s[0] > since)), [a, x] = stops[i - 1], [b, y] = stops[i], k = (since - a) / (b - a), f = k * k * (3 - 2 * k), X = flat(x), Y = flat(y);
      for (let n = 0; n < goal.length; n++) goal[n] = X[n] + (Y[n] - X[n]) * f;
    }
    const s = w ? Sky.fromCode(w.code) : Sky.SKY[{Rain:'Rain', Fog:'Fog'}[cfg.weather] || 'Clear'];
    sky.rain = Math.min(1, s.rain); sky.mist = 1 + .9 * Math.max(0, s.fog - .10); sky.wind = w && Number.isFinite(w.wind) ? Math.max(.18, Math.min(1.1, w.wind / 32)) : .35 + .3 * s.rain;
  }
  function follow(dt) {
    const k = dt === Infinity ? 1 : 1 - Math.exp(-dt * .9);
    for (let i = 0; i < goal.length; i++) now[i] += (goal[i] - now[i]) * k;
    for (const n in sky) air[n] += (sky[n] - air[n]) * k;
  }

  // ---- the bell: strikes the hours; every strike sends a ring over the lake
  const SWING = 2.6;
  let toll = null, struck = null, small = 22, slot = 0;       // toll: {from, many, done}
  function ring(x, z, power) { rings.set([x, z, 0, power], slot * 4); slot = (slot + 1) % RINGS; }
  const angle = () => {
    if (!toll) return .012 * Math.sin(time * .9);
    const s = time - toll.from, end = toll.many * SWING, k = Math.min(1, s / 1.6) * (s > end ? Math.exp(-(s - end) * .42) : 1);
    return toll.power * k * Math.sin(s * 2 * Math.PI / (SWING * 2)) + .012 * Math.sin(time * .9);
  };
  function ringing(dt) {
    for (let i = 2; i < rings.length; i += 4) rings[i] += dt;
    const d = new Date(), late = d.getMinutes() * 60 + d.getSeconds(), hour = Math.floor(d / 36e5);
    if (late < 4 && struck !== hour) { struck = hour; toll = {from:time, many:d.getHours() % 12 || 12, done:0, power:.50, loud:true}; }
    if (toll) {
      const s = time - toll.from;
      if (toll.done < toll.many && s >= (toll.done + .5) * SWING) { toll.done++; ring(TX, TOWER + .75, toll.loud ? .30 : .20); if (toll.loud) strike(); }
      if (s > toll.many * SWING + 14) toll = null;
    } else if ((small -= dt) < 0) {                            // now and then something touches the surface
      small = 16 + Math.random() * 34; const z = 3.4 + Math.random() * 9; ring((Math.random() - .55) * z * 1.5, z, .07 + .06 * Math.random());
    }
  }

  // Only one page rings, however many screens show the theme, and only while it runs.
  let ear = null, note = null, room = null, casting = null, voices = 0, rest = 0, leader = false, letGo = null, wanted = false;
  function listen(on) {
    on = on && cfg.bell && cfg.volume > 0;
    if (on === wanted) return;
    wanted = on;
    if (!on) { leader = false; letGo?.(); letGo = null; ear?.suspend(); return; }
    casting ??= cast();
    if (!navigator.locks) { leader = true; return; }
    navigator.locks.request('arkuzo-drowned-village', () => wanted ? new Promise(done => { leader = true; letGo = done; }) : null).catch(() => { leader = wanted; });
  }
  const RATE = 48000;
  // The sound takes a moment to compute: done ahead of time in small steps, so that no stroke holds up the picture.
  async function cast() {
    const n = RATE * 7.5, m = RATE * 4.2, bell = new AudioBuffer({length:n, sampleRate:RATE}), hills = new AudioBuffer({length:m, sampleRate:RATE, numberOfChannels:2}), pause = () => new Promise(done => setTimeout(done, 30));
    const d = bell.getChannelData(0), F = 196;                 // hum, prime, tierce, quint, nominal and what lies above: the tones of a cast bell, each a close pair that beats
    for (const [k, much, fade] of [[.5, .52, .42], [1, .50, .70], [1.19, .46, .85], [1.5, .20, 1.2], [2, .46, 1.35], [2.51, .17, 2.2], [2.66, .13, 2.4], [3.01, .18, 2.7], [4.17, .11, 3.8], [5.43, .07, 5.4], [6.8, .045, 7.5]])
      for (const [off, half] of [[1, .6], [1 + .0011 / k, .4]]) {
        const w = 2 * Math.PI * F * k * off / RATE, fall = Math.exp(-fade / RATE), c = Math.cos(w) * fall, e = Math.sin(w) * fall; let x = much * half, y = 0;
        for (let i = 0; i < n; i++) { d[i] += y; const z = x * c - y * e; y = x * e + y * c; x = z; }
        await pause();
      }
    let soft = 0;
    for (let i = 0; i < n; i++) { const at = i / RATE; if (at < .05) { soft += ((Math.random() * 2 - 1) - soft) * .35; d[i] += soft * .5 * Math.exp(-at * 90); } d[i] *= Math.min(1, at / .0016) * Math.min(1, (7.5 - at) / .8) * .42; }
    for (let c = 0; c < 2; c++) {                              // slopes around a lake: a wash over the water and three late answers
      const r = hills.getChannelData(c); let low = 0;
      for (let i = 0; i < m; i++) {
        if (i % 24000 === 0) await pause();
        const at = i / RATE; low += ((Math.random() * 2 - 1) - low) * (.30 - .05 * at); let k = .016 * Math.min(1, at / .12) * Math.exp(-at * 1.25);
        for (const [when, much] of [[.74, .05], [1.31, .034], [2.05, .02]]) { const e = at - when - c * .03; if (e > 0) k += much * Math.exp(-e * 11); }
        r[i] = low * k;
      }
    }
    note = bell; room = hills;
  }
  function strike() {
    if (!leader || !note) return;
    ear ??= new AudioContext({latencyHint:'playback', sampleRate:RATE});
    const s = ear.createBufferSource(), out = ear.createGain(), tone = ear.createBiquadFilter(), echo = ear.createConvolver(), dry = ear.createGain(), side = ear.createStereoPanner();
    s.buffer = note; s.playbackRate.value = .997 + Math.random() * .006; echo.normalize = false; echo.buffer = room; tone.type = 'lowpass'; tone.frequency.value = 2600; side.pan.value = .3;
    out.gain.value = (cfg.volume / 100) ** 1.6 * .52; dry.gain.value = .75;
    s.connect(tone); tone.connect(dry).connect(side); tone.connect(echo).connect(side); side.connect(out).connect(ear.destination);
    voices++; clearTimeout(rest); if (wanted) ear.resume(); s.start();
    s.onended = () => { voices--; rest = setTimeout(() => { out.disconnect(); if (!voices) ear.suspend(); }, 4400); };
  }

  // ---- drawing
  function draw() {
    const u = main.u, shape = canvas.width / canvas.height / (16 / 9), w = Math.min(1, shape), h = 1 / Math.max(1, shape);
    gl.viewport(0, 0, canvas.width, canvas.height); gl.useProgram(main.id);
    gl.uniform1f(u.t, time % 10000); gl.uniform2f(u.view, w, h); gl.uniform2f(u.size, canvas.width, canvas.height);
    gl.uniform2f(u.mid, Math.max(w / 2, Math.min(1 - w / 2, .5 + .25 * Math.min(1, (1 - w) * 2.2))), .5 + .04 * (1 - h) * 2);      // narrow screens look at the tower
    gl.uniform3fv(u.look, now.slice(0, 21)); gl.uniform4f(u.more, now[21] * air.mist * cfg.fog / 100, now[22], now[23], cfg.lamps ? now[24] : 0);
    gl.uniform3f(u.live, air.wind, air.rain, angle()); gl.uniform4fv(u.rings, rings);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function stop() { clearTimeout(timer); cancelAnimationFrame(frame); timer = frame = previous = deadline = 0; }
  function schedule() { timer = 0; if (ready && !paused && !document.hidden) frame = requestAnimationFrame(animate); }
  function animate(at) {
    frame = 0;
    if (paused || document.hidden || !ready) return;
    const dt = previous ? Math.min(.1, (at - previous) / 1000) : 0;
    previous = at; time += dt;
    if (Math.abs(time - checked) > 5) { checked = time; plan(); }
    follow(dt); ringing(dt); draw();
    deadline = Math.max(at, (deadline || at) + 1000 / (idle ? 24 : cfg.fps));
    timer = setTimeout(schedule, Math.max(0, deadline - performance.now() - 4));
  }
  const asks = () => cfg.weather === 'Auto (Live)' || cfg.time === 'Auto (Clock)';
  function restart() {
    stop(); turn++; const on = ready && !paused && !document.hidden;
    if (ready && !paused) plan();
    Sky.run(on && asks()); listen(on); schedule();
  }
  // Paused: show the result at once.
  function settle() { plan(); if (ready && !gl.isContextLost()) { follow(Infinity); draw(); } }
  function option({id, value}) {
    if (id === 'location') Sky.place(value);
    else if (!Object.hasOwn(cfg, id)) return;
    else if (id === 'time') cfg.time = Object.hasOwn(LOOK, value) || value === 'Auto (Clock)' ? value : 'Before Dawn';
    else if (id === 'weather') cfg.weather = ['Clear', 'Rain', 'Fog'].includes(value) ? value : 'Auto (Live)';
    else if (id === 'bell' || id === 'lamps') cfg[id] = value === true || value === 'true';
    else if (value !== '' && value !== null && Number.isFinite(+value)) cfg[id] = Math.max(id === 'fps' ? 24 : 0, Math.min({fps:120, volume:100}[id] || 150, +value));
    if (!ready) return;
    if (paused) settle(); else { plan(); Sky.run(!document.hidden && asks()); listen(!document.hidden); }
  }
  if (window.octos?.UserOptions) {
    const settings = new octos.UserOptions();
    settings.on('load', option);
    settings.on('change', o => { option(o); if (ready && !paused && !toll && (o.id === 'bell' && cfg.bell || o.id === 'volume')) setTimeout(() => { if (!toll) toll = {from:time - SWING * .4, many:1, done:0, power:.42, loud:true}; }, 250); });    // hear what was chosen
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
      texture(6, gl.REPEAT);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, Uint8Array.from(sum, v => Math.max(0, Math.min(255, (v - .506) * 330 + 128)))); gl.generateMipmap(gl.TEXTURE_2D);
      main = program(vert, frag, UNITS);
      await Promise.all(ALL.map(load));
      if (born !== epoch || gl.isContextLost()) return;
      [canvas.width, canvas.height] = screen();
      toll ??= {from:time + 5, many:1, done:0, power:.10, loud:false};         // a first, silent ring soon after the start
      plan(); follow(Infinity); draw(); ready = true;
      canvas.style.visibility = 'visible'; document.body.style.backgroundImage = 'none';
      restart();
    } catch (error) { if (born === epoch) { ready = false; listen(false); fallback(); console.error(error); } }
  }
  addEventListener('resize', () => { if (ready) { [canvas.width, canvas.height] = screen(); draw(); } });     // at once, a resized canvas is empty
  canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); epoch++; ready = false; stop(); listen(false); Sky.run(false); fallback(); });
  canvas.addEventListener('webglcontextrestored', init);
  init();
})();
