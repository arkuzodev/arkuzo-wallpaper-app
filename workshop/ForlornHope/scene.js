/* Forlorn Hope: a trench above a beach, and a castle nobody reaches. One painting, taken apart: every layer stands at its own distance in
   metres, a slow camera looks past them, and sea, clouds, light, fire and smoke are made here. */
(() => {
  const canvas = document.querySelector('canvas');
  const gl = canvas.getContext('webgl2', {alpha:false, antialias:true, depth:false, powerPreference:'default'});
  const cfg = {time:'Day', wind:'Auto (Live)', war:true, waves:100, camera:100, sound:false, volume:50, fps:48};
  const WIND = {Breeze:.4, Strong:.8, Storm:1.25}, NIGHT = {Day:[0, 0], Dusk:[0, 1], Night:[1, 0]};
  const {F, HOR, W, H, EYE} = SEA, SKY = 704, LAND = 545, TRENCH = 660, PERIOD = 6.8;
  // what lies about: place in the painting, place on the sheet; the row where it touches the ground
  const THINGS = {
    boat2:[1650, 712, 200, 54, 0, 176, 757], wreck:[730, 680, 306, 168, 872, 0, 836], spar:[986, 810, 214, 32, 204, 176, 829],
    boat:[336, 780, 540, 172, 0, 0, 908], piles:[1940, 630, 636, 126, 424, 176, 716], cannon:[1296, 742, 324, 160, 544, 0, 888]
  };
  const FEET = [[372, 866, 520, 930], [520, 930, 772, 926], [776, 838, 880, 828], [905, 826, 925, 826], [1040, 829, 1185, 829], [1672, 752, 1815, 758]];
  const FIRES = [[2163, 716, 128, 1], [1966, 640, 62, .9], [1764, 633, 34, .7]];
  let ready = false, paused = false, idle = false, time = 40, blown = 40, frame = 0, timer = 0, previous = 0, deadline = 0, epoch = 0, checked = 0;
  let sky, land, sea, island, card, fire, trench, plain, water, ground, dig, war = true;
  const layers = new Map(), now = {night:0, dusk:0, wind:.7}, goal = {...now};
  const world = ([x, y]) => { const z = EYE * F / (y - HOR); return [(x - W / 2) / F * z, z]; };

  const head = `#version 300 es
    precision highp float;precision highp int;
    uniform float t;                        // seconds
    uniform vec2 view,mid,size;             // visible part of the painting, pixels
    uniform vec4 mood;                      // night, wind, dusk, seconds of wind
    uniform vec4 sun;                       // the gap in the clouds: across, up, strength; a gun beyond the horizon
    uniform sampler2D noise;
    const float SKY=${(1 - SKY / H).toFixed(6)},LAND=${(1 - LAND / H).toFixed(6)},WIDE=16./9.;
    ${SEA.share}
    vec3 lin(vec3 c){return c*c;}
    // Shadows of clouds wander over everything
    vec3 light(vec2 p){float a=texture(noise,vec2(p.x*.42-mood.w*.0042,p.y*.55+mood.w*.0009)).r,b=texture(noise,vec2(p.x*.9-mood.w*.0071,p.y*1.2)+.4).b;return vec3(1.02,1.01,1.)*(1.+.42*(a*.65+b*.35-.5));}
    // Evening and night are other light on the same things
    vec3 grade(vec3 c){
      float l=dot(c,vec3(.3,.55,.15));
      vec3 n=l*vec3(.062,.165,.30)*1.12+l*l*vec3(.18,.25,.32),e=c*vec3(.60,.44,.40)+l*l*vec3(.62,.24,.05);
      return mix(mix(c,e,mood.z),n,mood.x);
    }
  `;
  const grain = 'float grain(){return (fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)/255.;}';
  const fullV = head + 'out vec2 uv;void main(){uv=vec2(gl_VertexID&1,gl_VertexID>>1)*2.;gl_Position=vec4(uv*2.-1.,0,1);}';
  const skyF = head + grain + `
    in vec2 uv;out vec4 o;uniform sampler2D sky;
    vec3 cloud(vec2 p){return lin(texture(sky,vec2(p.x,(p.y-SKY)/(1.-SKY))).rgb);}
    void main(){
      vec2 s=(uv-.5)*view+mid,p=s-cam.xy*cam.w*F/PIC;float v=max(p.y-HOR,0.)/(1.-HOR);
      // two copies of the clouds drift and take turns; the higher, the nearer, the faster
      float n=texture(noise,p*vec2(.35,.5)+.13).b,f=mood.w*.019+n*.5,a=fract(f),b=fract(f+.5),k=1.-abs(2.*a-1.);k=k*k*(3.-2.*k);
      vec2 go=vec2(-.034,-.004)*(.16+v)*smoothstep(0.,.12,v),curl=(vec2(texture(noise,p*vec2(2.3,3.4)-mood.w*.0021).r,texture(noise,p*vec2(2.3,3.4)+.5+mood.w*.0017).g)-.5)*.0075*smoothstep(.05,.4,v);
      vec3 c=mix(cloud(p+go*(b-.5)+curl),cloud(p+go*(a-.5)+curl),k);
      c*=1.+.34*(texture(noise,vec2(p.x*.55-mood.w*.0052,p.y*.9)).r-.5)*smoothstep(0.,.3,v);
      vec2 d=(p-sun.xy)*vec2(WIDE,1.);float r=length(d);
      c*=1.+(sun.z-1.)*.55*exp(-r*r*38.);c+=vec3(.95,1.,.96)*.10*sun.z*exp(-r*r*120.);
      // light falls through the gap in shafts that open and close
      vec2 h=(p-sun.xy-vec2(.012,.030))*vec2(WIDE,1.);float w=atan(h.x,-h.y),soft=mix(1.,.45,smoothstep(.1,.5,r));
      float open=.74*exp(-pow((w+.80)/.125,2.))+.56*exp(-pow((w+.50)/.085,2.))+.20*exp(-pow((w+.24)/.10,2.))+.18*exp(-pow((w+1.08)/.09,2.));      // the shafts of the painting
      float shaft=open*(.35+1.15*texture(noise,vec2(w*.42+mood.w*.0013,.31+mood.w*.0011)).r)+.18*(texture(noise,vec2(w*1.1-mood.w*.0017,.77)).g-.45)*smoothstep(-1.3,-.9,w)*smoothstep(.10,-.25,w);
      c+=vec3(.86,.90,.86)*max(shaft,0.)*(.30+.70*max(sun.z-.3,0.))*.62*smoothstep(.03,.16,r)*exp(-r*1.75)*smoothstep(-.01,.12,p.y-HOR)*(.82+.36*texture(noise,p*vec2(2.1,3.)-mood.w*.002).b);
      c=grade(c);
      vec2 g=(p-vec2(sun.w>0.?.665:.30,HOR+.004))*vec2(3.2,7.5);float hit=abs(sun.w);if(hit>.002)c+=vec3(1.,.72,.42)*hit*(.30*exp(-dot(g,g)*2.)+.045*exp(-dot(g,g)*.22))*(.45+.9*texture(noise,p*vec2(3.,5.)).r);
      vec2 q=s-.5;c*=1.-.16*dot(q,q)*2.;
      o=vec4(sqrt(max(c,0.))+grain(),1);
    }`;
  // The ground, lying flat, and the dunes behind it
  const landV = head + `
    layout(location=0) in vec2 g;out vec2 p;
    void main(){p=vec2(g.x*1.1-.05,mix(LAND,-.05,g.y));gl_Position=vec4((seen(p,max(HOR-p.y,0.)*PIC.y/(EYE*F))-mid)/view*2.,0,1);}`;
  const landF = head + grain + `
    in vec2 p;out vec4 o;uniform sampler2D beach;uniform vec3 glow[3];
    void main(){
      float grass=smoothstep(.80,.90,p.x)*smoothstep(HOR-.035,HOR,p.y);                  // the wind goes through the grass on the dunes
      vec2 q=p;q.x+=grass*.0011*mood.y*(sin(t*3.1+p.x*160.+p.y*90.)+sin(t*1.7+p.x*60.))*texture(noise,vec2(p.x*2.-mood.w*.06,p.y*3.)).r;
      vec4 c=texture(beach,vec2(q.x,q.y/LAND));vec3 l=lin(c.rgb)*light(p);
      l=mix(l,vec3(.36,.41,.425),.16*smoothstep(HOR-.05,HOR,p.y));l=grade(l);
      for(int i=0;i<3;i++){if(glow[i].z<=0.)break;vec2 d=(p-glow[i].xy)*vec2(WIDE,3.6)/glow[i].z;l+=lin(c.rgb)*vec3(1.,.36,.08)*exp(-dot(d,d)*1.6)*(.42+.5*mood.x)*(.8+.3*sin(t*9.+float(i)*2.)*sin(t*5.3));}
      o=vec4(sqrt(max(l,0.))+grain(),1.)*c.a;
    }`;
  // One flat thing at its distance. what: 0 lies still, 1 ropes in the wind, 2 floats, 3 aground, 4 the island
  const cardV = head + SEA.water + `
    uniform vec4 place,cell;uniform float foot;uniform int what;out vec2 c,p;
    void main(){
      vec2 e=vec2(gl_VertexID&1,gl_VertexID>>1);c=(cell.xy+vec2(e.x,1.-e.y)*cell.zw);p=vec2(place.x+e.x*place.z,PIC.y-place.y-(1.-e.y)*place.w);
      float k=(foot-(1.-HOR)*PIC.y)/(EYE*F);
      if(what==2||what==3){vec2 m=vec2(place.x+place.z*.5,PIC.y-foot),q=vec2((m.x-PIC.x*.5)/F/k,1./k);Wave w=wave(q);float h=(w.h+swell(q,w.d))*(what==2?.75:.05),a=(what==2?.05*sin(t*.9)+.03*sin(t*1.7+1.):.0045*sin(t*.92)*sea.x);
        p=m+mat2(cos(a),sin(a),-sin(a),cos(a))*(p-m);p.y+=h*F*k;}
      p/=PIC;gl_Position=vec4((seen(p,k)-mid)/view*2.,0,1);
    }`;
  const cardF = head + grain + `
    in vec2 c,p;out vec4 o;uniform sampler2D pic,lamps;uniform vec4 cell;uniform vec2 sheet;uniform int what;
    void main(){
      vec2 q=c;
      if(what==1){vec2 e=(c-cell.xy)/cell.zw;float w=smoothstep(.60,.64,e.x)*smoothstep(.18,.85,e.y);w*=step(.12,e.y-(.62-e.x)*.0);q.x+=w*mood.y*(5.5*sin(t*1.45+e.y*2.2)+2.6*sin(t*2.6+e.x*9.));float net=smoothstep(.10,.16,e.x)*smoothstep(.36,.30,e.x)*smoothstep(.60,.85,e.y);q.x+=net*mood.y*1.4*sin(t*2.1+e.y*6.);}
      vec4 k=texture(pic,vec2(q.x,sheet.y-q.y)/sheet);if(k.a<.004)discard;
      vec3 l=lin(k.rgb)*light(p);
      if(what==4){
        // a patch of light climbs over the castle; now and then a cloud takes it away
        vec2 e=(c-cell.xy)/cell.zw;
        float beam=smoothstep(.46,.80,texture(noise,vec2(p.x*.9-mood.w*.0060,p.y*.7+.2)).g*.7+texture(noise,vec2(p.x*2.6-mood.w*.0085,p.y*1.6)).r*.3);
        l*=.93+vec3(.62,.58,.47)*beam*sun.z;
        float bank=texture(noise,vec2(p.x*1.6-mood.w*.0065,p.y*2.6-mood.w*.0012)).r*.6+texture(noise,vec2(p.x*4.1-mood.w*.0105,p.y*6.)).b*.4,thick=smoothstep(.35,.85,texture(noise,vec2(mood.w*.00171,.63)).a);
        float veil=smoothstep(.62-.42*thick,1.02-.38*thick,bank+.10*smoothstep(.55,.0,e.y)*(.4+thick))*(.35+.6*thick)+.10*smoothstep(.75,1.,e.y);
        l=mix(l,vec3(.330,.385,.405),min(veil,.76));
        float beat=texture(noise,vec2(p.x*7.+t*.011,t*.041)).r*.65+texture(noise,vec2(p.x*31.-t*.02,e.y*9.-t*.09)).g*.35,reach=.0085*smoothstep(.40,.75,beat);      // surf climbs the rocks
        l=mix(l,vec3(.60,.65,.66)*(.75+.5*beat),smoothstep(reach,reach*.35,.9745-e.y+.004*(beat-.5))*smoothstep(.36,.52,beat)*.9);
        l=grade(l);
        float on=texture(lamps,vec2(e.x,1.-e.y)).r,own=texture(noise,floor(e*vec2(90.,60.))*.0371).r;l+=vec3(1.,.56,.20)*on*(mood.x*.95+mood.z*.45)*(.75+.25*sin(t*(1.+3.*own)+own*40.))*(1.-min(veil,.8));
      }else l=grade(l);
      o=vec4(sqrt(max(l,0.))+grain(),1.)*k.a;
    }`;
  // Fire and what the wind makes of its smoke
  const fireV = head + `
    uniform vec4 fires[3];out vec2 c;flat out vec4 it;flat out float id;
    void main(){it=fires[gl_InstanceID];id=float(gl_InstanceID);vec2 e=vec2(gl_VertexID&1,gl_VertexID>>1);c=mix(vec2(-1.1,-.55),vec2(6.6,4.6),e);
      vec2 p=vec2(it.x+c.x*it.z,PIC.y-it.y+c.y*it.z)/PIC;gl_Position=vec4((seen(p,(it.y-(1.-HOR)*PIC.y)/(EYE*F))-mid)/view*2.,0,1);}`;
  const fireF = head + `
    in vec2 c;flat in vec4 it;flat in float id;out vec4 o;uniform sampler2D foam;
    void main(){
      float l=length(c),lean=min(1.35,.55+.75*mood.y),a=atan(c.y,c.x),mid_=mix(1.42,.80/lean,smoothstep(0.,2.6,l))+.10*sin(l*1.7-mood.w*.55+id)*smoothstep(.4,2.,l);
      float wide=.10+.21*l,x=(a-mid_)*l/wide,u=log(l+.30),way=mood.w*.115;
      vec2 q=vec2(u*.42-way,x*.115+id*.37);
      float big=texture(noise,vec2(u*.62-way*1.45,x*.17+id*.23)).r,mid2=texture(noise,vec2(u*1.5-way*2.7,x*.40+id*.61)).g,fine=texture(foam,q*1.25,.6).g;
      float n=big*.52+mid2*.30+fine*.20,edge=(1.-x*x*.62)*.86+(n-.50)*1.55-.055*l;
      float body=smoothstep(.10,.92,edge)*smoothstep(.10,.34,l)*exp(-l*.20)*smoothstep(5.4,2.4,c.x)*smoothstep(4.5,2.8,c.y)*it.w;
      float top=clamp(.5+2.2*(n-texture(noise,vec2(u*.62-way*1.45-.03,x*.17+id*.23+.035)).r*.52-texture(noise,vec2(u*1.5-way*2.7-.05,x*.40+id*.61+.06)).g*.30-fine*.20)+.35*x*-1.,0.,1.);
      vec3 s=mix(vec3(.017,.016,.017),vec3(.150,.163,.172),smoothstep(.2,4.8,l))*(.55+.95*top+.30*(fine-.5))*light(it.xy/PIC);
      s=grade(s);s+=vec3(1.,.30,.06)*.035*exp(-l*3.4)*(.4+n);
      // flames
      vec2 z=c*(id>.5?1.5:1.);float y=z.y+.08,bx=z.x-.10*y-.03*sin(t*2.3+id),part=texture(noise,vec2(bx*.62+id*.3+.04*sin(t*.9),t*.085)).r,h=(.05+.27*smoothstep(.25,.80,part))*(1.-pow(min(abs(bx)/.32,1.),2.)),core=(.225+.035*sin(t*1.9+id*2.)*sin(t*.83))*exp(-bx*bx*70.);h=max(h,core);      // one tongue always stands

      float lick=texture(noise,vec2(bx*1.5+.05*sin(t*2.7+y*8.),y*.80-t*.52+id*.4)).g*.62+texture(noise,vec2(bx*3.6+y*.6,y*1.9-t*1.05)).b*.38;
      float f=smoothstep(.0,.17,h-y*(.25+1.7*lick))*smoothstep(-.07,.03,y+.04*(part-.5))*smoothstep(.34,.24,abs(bx))*smoothstep(.30,.58,lick+1.1*(h-y)+.9*core);
      vec3 flame=mix(vec3(.80,.10,.008),vec3(1.,.56,.17),smoothstep(.15,.9,f*(1.25-y*3.)))*f*(1.+.25*mood.x);
      float halo=dot(c-vec2(.02,.10),c-vec2(.02,.10));flame+=vec3(1.,.32,.07)*(.016+.060*mood.x)*exp(-halo*4.5)*smoothstep(-.5,-.2,c.y)*(.85+.25*sin(t*8.+id)*sin(t*5.1));
      float A=body*.95*(1.-.85*f);o=vec4(sqrt(max(s,0.))*A+sqrt(flame*it.w)*smoothstep(0.,.02,dot(flame,vec3(1.))),A);
    }`;
  // The trench: a net pulled over the painted depth, so mounds, baskets and muskets pass each other
  const digV = head + `
    layout(location=0) in vec2 g;out vec2 c,p;uniform sampler2D deep;
    void main(){vec2 e=vec2(g.x*1.08-.04,g.y*1.05);c=vec2(e.x,1.-e.y);p=vec2(e.x,1.-(${TRENCH}.+e.y*${H - TRENCH}.)/PIC.y);
      float d=textureLod(deep,clamp(c,.002,.998),0.).r;gl_Position=vec4((seen(p,.50*pow(max(d,.12),1.75))-mid)/view*2.,0,1);}`;
  const digF = head + grain + `
    in vec2 c,p;out vec4 o;uniform sampler2D pic;
    void main(){
      vec4 k=texture(pic,c);if(k.a<.004)discard;vec3 l=lin(k.rgb)*light(p);
      // dry sand runs along the ground in gusts
      float gust=smoothstep(.52,.86,texture(noise,vec2(p.x*.55-mood.w*.040,p.y*.8+.3)).g),dust=texture(noise,vec2(p.x*1.6-mood.w*.13,p.y*3.4+p.x*1.2)).r*.6+texture(noise,vec2(p.x*3.4-mood.w*.24,p.y*7.+p.x*2.6)).b*.4;
      l=mix(l,vec3(.27,.245,.21),gust*smoothstep(.48,.80,dust)*.17*min(mood.y,1.2)*smoothstep(.02,.10,k.r-k.b));
      vec2 q=p-.5;l*=1.-.30*dot(q,q);o=vec4(sqrt(max(grade(l),0.))+grain(),1.)*k.a;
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
    for (let i = gl.getProgramParameter(id, gl.ACTIVE_UNIFORMS); i--;) { const name = gl.getActiveUniform(id, i).name.replace('[0]', ''); u[name] = gl.getUniformLocation(id, name); }
    gl.useProgram(id);
    for (const name in units) if (u[name]) gl.uniform1i(u[name], units[name]);
    return {id, u};
  }
  function texture(unit, wrap) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    const id = gl.createTexture(), sharp = gl.getExtension('EXT_texture_filter_anisotropic');
    gl.bindTexture(gl.TEXTURE_2D, id);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (sharp && wrap) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, wrap || gl.CLAMP_TO_EDGE);
    return id;
  }
  // sky, ground and foam stay on their units; the rest takes turns on number 10
  const UNITS = {sky:0, beach:1, foam:2, lamps:3, deep:4, noise:8, shore:9, pic:10};
  function load(name, unit, kind) {
    const born = epoch, was = layers.get(name); if (was) return Promise.resolve();
    return fetch(name + '.webp', {cache:'no-cache'}).then(r => { if (!r.ok) throw Error(name + ' ' + r.status); return r.blob(); })
      .then(blob => createImageBitmap(blob, {colorSpaceConversion:'none', premultiplyAlpha:'none', imageOrientation:'flipY'})).then(image => {
        if (born === epoch && !gl.isContextLost()) {
          const id = texture(unit, kind === 'tile' && gl.REPEAT), one = kind === 'one';
          gl.texImage2D(gl.TEXTURE_2D, 0, one ? gl.R8 : kind === 'tile' || kind === 'solid' ? gl.RGB8 : gl.RGBA8, one ? gl.RED : kind === 'tile' || kind === 'solid' ? gl.RGB : gl.RGBA, gl.UNSIGNED_BYTE, image);
          gl.generateMipmap(gl.TEXTURE_2D); layers.set(name, {id, w:image.width, h:image.height});
        }
        image.close();
      });
  }
  // With the war gone the beach is empty, and its pictures leave the memory
  // One change after the other: fast clicks would load and drop the same picture at once
  let change = Promise.resolve();
  const furnish = () => change = change.catch(() => {}).then(refit);
  async function refit() {
    const want = cfg.war, born = epoch, drop = n => { const l = layers.get(n); if (l) { gl.deleteTexture(l.id); layers.delete(n); } };
    await Promise.all(want ? [load('land', 1), load('things', 10), load('trench', 10), load('depth', 4, 'one')] : [load('calm', 1)]);
    if (born !== epoch || gl.isContextLost()) return;
    war = want; (want ? ['calm'] : ['land', 'things', 'trench', 'depth']).forEach(drop);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, layers.get(want ? 'land' : 'calm').id);
  }

  // ---- light and wind
  function plan() {
    const live = cfg.wind === 'Auto (Live)', w = live || cfg.time === 'Auto (Clock)' ? Sky.now() : null;
    goal.wind = live ? w && Number.isFinite(w.wind) ? Math.max(.40, Math.min(1.35, .30 + w.wind / 42)) : .7 : WIND[cfg.wind];       // never quite still by the sea
    if (cfg.time !== 'Auto (Clock)') [goal.night, goal.dusk] = NIGHT[cfg.time];
    else {
      const at = Date.now(), day = new Date(at), clock = day.getHours() + day.getMinutes() / 60, hours = ms => { const d = new Date(ms); return d.getHours() + d.getMinutes() / 60; };
      const rise = w && w.set > w.rise ? hours(w.rise) : 7, set = w && w.set > w.rise ? hours(w.set) : 19, soft = (a, b, v) => { v = Math.max(0, Math.min(1, (v - a) / (b - a))); return v * v * (3 - 2 * v); };
      goal.night = 1 - soft(rise - 1, rise - .1, clock) * (1 - soft(set + .1, set + 1.1, clock));
      goal.dusk = Math.max(soft(rise - 1, rise - .1, clock) * (1 - soft(rise + .3, rise + 1.4, clock)), soft(set - 1.4, set - .3, clock) * (1 - soft(set + .4, set + 1.4, clock)));
    }
  }
  function follow(dt) { const k = dt === Infinity ? 1 : 1 - Math.exp(-dt * .8); for (const n in goal) now[n] += (goal[n] - now[n]) * k; }

  // ---- guns beyond the horizon: one dull flash, now and then a second
  let shots = [], wait = 9, gun = 0;
  function guns(dt) {
    gun = 0; if (!war) { shots = []; return; }
    if ((wait -= dt) <= 0) { const side = Math.random() < .7 ? 1 : -1, n = Math.random() < .4 ? 2 : 1; for (let i = 0; i < n; i++) shots.push({at:time + i * (.7 + .5 * Math.random()), side, a:.55 + .45 * Math.random(), heard:false}); wait = 14 + 34 * Math.random(); }
    shots = shots.filter(s => Math.abs(time - s.at) < 6);
    for (const s of shots) { const d = time - s.at; if (d < 0) continue; if (!s.heard && d > 3.1) { s.heard = true; Ear.boom(.5 + .5 * s.a, s.side * .45); } const f = s.a * Math.min(1, d / .04) * Math.exp(-d * 5.5); if (f > Math.abs(gun)) gun = f * s.side; }
  }

  // ---- drawing
  let aside = 1, high = 1, mx = .5, my = .5;
  const cam = [0, 0, 0, .03], light = [.583, .862, 1, 0];
  function use(p) {
    gl.useProgram(p.id); const u = p.u;
    if (u.t) gl.uniform1f(u.t, time); gl.uniform2f(u.view, aside, high); gl.uniform2f(u.mid, mx, my); if (u.size) gl.uniform2f(u.size, canvas.width, canvas.height);
    if (u.cam) gl.uniform4f(u.cam, ...cam); if (u.mood) gl.uniform4f(u.mood, now.night, now.wind, now.dusk, blown); if (u.sun) gl.uniform4f(u.sun, ...light);
    if (u.sea) gl.uniform4f(u.sea, (.50 + .34 * now.wind) * cfg.waves / 100, now.wind, PERIOD, 2.4 + 1.1 * now.wind);
    return u;
  }
  let done = 0;
  function swim(row) {                                                               // the sea up to this row of the painting; the rest comes in front of what stands there
    const u = use(sea), to = row >= 1100 ? water.rows : Math.round((row - HOR - 1.5) / (1100 - HOR - 1.5) * water.rows);
    if (to <= done) return;
    gl.uniform4fv(u.feet, war ? feet : none); gl.bindVertexArray(water.vao); gl.drawElements(gl.TRIANGLES, (to - done) * water.wide * 6, gl.UNSIGNED_INT, done * water.wide * 24); gl.bindVertexArray(plain); done = to;
  }
  const feet = new Float32Array(FEET.flatMap(([a, b, c, d]) => [...world([a, b]), ...world([c, d])])), none = new Float32Array(24), glow = new Float32Array(FIRES.flatMap(([x, y, s]) => [x / W, 1 - y / H, s / 128 * .11]));
  function put(name, what) {
    const [x, y, w, h, a, b, foot] = name === 'island' ? [400, 140, 800, 520, 0, 0, 647] : THINGS[name], l = layers.get(name === 'island' ? name : 'things'), u = use(card);
    gl.activeTexture(gl.TEXTURE10); gl.bindTexture(gl.TEXTURE_2D, l.id); gl.uniform2f(u.sheet, l.w, l.h);
    gl.uniform4f(u.place, x, y, w, h); gl.uniform4f(u.cell, a, b, w, h); gl.uniform1f(u.foot, foot); gl.uniform1i(u.what, what); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  function mesh(p, m) { use(p); gl.bindVertexArray(m.vao); gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_INT, 0); gl.bindVertexArray(plain); }
  function draw() {
    const shape = canvas.width / canvas.height / (16 / 9), CROP = .955; aside = CROP * Math.min(1, shape); high = CROP / Math.max(1, shape);
    mx = Math.max(aside / 2 + .0225, Math.min(1 - aside / 2 - .0225, .5 - .13 * Math.min(1, (CROP - aside) * 2.2))); my = .5 + (CROP - high) * .38;             // narrow screens look at the castle
    const c = cfg.camera / 100, s = Math.sin;
    cam[0] = c * .040 * (s(time * .105) + .45 * s(time * .043 + 1)) / 1.2; cam[1] = c * (.0032 * s(time * 1.25) * (.7 + .3 * s(time * .21)) + .011 * s(time * .071 + 2)); cam[2] = c * .055 * s(time * .058 + .6);
    light[2] = 1 + .34 * s(blown * .047) + .22 * s(blown * .083 + 1.7); light[3] = gun;
    gl.viewport(0, 0, canvas.width, canvas.height); gl.bindVertexArray(plain); gl.disable(gl.BLEND); done = 0;
    use(sky); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform3fv(use(land).glow, war ? glow : none.subarray(0, 9)); mesh(land, ground);
    swim(647); put('island', 4);
    if (war) { swim(764); put('boat2', 3); swim(829); put('spar', 2); swim(836); put('wreck', 1); swim(934); put('boat', 3); }
    swim(1100);
    if (war) {
      put('piles', 0); put('cannon', 0);
      gl.uniform4fv(use(fire).fires, FIRES.flat()); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 3);
      gl.activeTexture(gl.TEXTURE10); gl.bindTexture(gl.TEXTURE_2D, layers.get('trench').id); mesh(trench, dig);
    }
    gl.disable(gl.BLEND);
  }
  function stop() { clearTimeout(timer); cancelAnimationFrame(frame); timer = frame = previous = deadline = 0; }
  function schedule() { timer = 0; if (ready && !paused && !document.hidden) frame = requestAnimationFrame(animate); }
  function step(dt) { time += dt; blown += dt * (.45 + .75 * now.wind); if (time > 40000) time = blown = 40; }      // long numbers get coarse
  function animate(at) {
    frame = 0;
    if (paused || document.hidden || !ready) return;
    const dt = previous ? Math.min(.1, (at - previous) / 1000) : 0;
    previous = at; step(dt);
    if (Math.abs(time - checked) > 5) { checked = time; plan(); }
    follow(dt); guns(dt); if (cfg.sound) Ear.follow(time, (time / PERIOD + .48) % 1, cfg.waves / 100, now.wind); draw();
    deadline = Math.max(at, (deadline || at) + 1000 / (idle ? 24 : cfg.fps));
    timer = setTimeout(schedule, Math.max(0, deadline - performance.now() - 4));
  }
  const asks = () => cfg.wind === 'Auto (Live)' || cfg.time === 'Auto (Clock)';
  function restart() {
    stop(); const on = ready && !paused && !document.hidden;
    if (on && time > 7200) time = blown = 40;                                        // unseen, after a pause
    if (ready && !paused) plan();
    Sky.run(on && asks()); Ear.listen(on && cfg.sound, cfg.volume); schedule();
  }
  // Paused: show the result at once.
  function settle() { plan(); if (ready && !gl.isContextLost()) { follow(Infinity); draw(); } }
  function option({id, value}) {
    if (id === 'location') Sky.place(value);
    else if (!Object.hasOwn(cfg, id)) return;
    else if (id === 'time') cfg.time = Object.hasOwn(NIGHT, value) || value === 'Auto (Clock)' ? value : 'Day';
    else if (id === 'wind') cfg.wind = Object.hasOwn(WIND, value) ? value : 'Auto (Live)';
    else if (id === 'war' || id === 'sound') cfg[id] = value === true || value === 'true';
    else if (value !== '' && value !== null && Number.isFinite(+value)) cfg[id] = Math.max(id === 'fps' ? 24 : 0, Math.min(id === 'fps' ? 120 : 150, +value));
    if (!ready) return;
    if (id === 'war') furnish().then(() => { if (paused) settle(); }, console.error);
    if (paused) settle(); else { plan(); Sky.run(!document.hidden && asks()); Ear.listen(!document.hidden && cfg.sound, cfg.volume); }
  }
  if (window.octos?.UserOptions) { const settings = new octos.UserOptions(); settings.on('load', option); settings.on('change', option); }
  window.arkuzo?.onPause(v => { paused = v; restart(); });
  window.arkuzo?.onIdle(v => { idle = v; });
  window.arkuzo?.onOverlay?.(o => { if (o && o.weatherLocation) Sky.place(o.weatherLocation, true); });
  Sky.listen(() => { plan(); if (ready && paused) settle(); });
  document.addEventListener('visibilitychange', restart);
  if (!gl) return fallback();

  const screen = () => [innerWidth, innerHeight].map(v => Math.max(2, Math.round(v * devicePixelRatio)));
  function net(wide, rows) {
    const {p, x} = SEA.net(wide, rows), vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, p, gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, x, gl.STATIC_DRAW); gl.bindVertexArray(plain);
    return {vao, count:x.length, wide, rows};
  }
  async function init() {
    const born = ++epoch;
    try {
      layers.clear(); [canvas.width, canvas.height] = screen(); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      let seed = 7;
      const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647, N = 256, sum = new Float32Array(N * N * 4), ease = v => v * v * (3 - 2 * v);
      for (let cells = 8, gain = .54; cells <= 64; cells *= 2, gain *= .5) {   // tileable soft noise
        const grid = Float32Array.from({length:cells * cells * 4}, random), step = N / cells;
        for (let y = 0, i = 0; y < N; y++) for (let x = 0; x < N; x++) {
          const a = Math.floor(x / step), b = Math.floor(y / step), u = ease(x / step - a), v = ease(y / step - b), a1 = (a + 1) % cells, b1 = (b + 1) % cells;
          for (let c = 0; c < 4; c++, i++) { const g = (p, q) => grid[(q * cells + p) * 4 + c]; sum[i] += gain * ((g(a, b) * (1 - u) + g(a1, b) * u) * (1 - v) + (g(a, b1) * (1 - u) + g(a1, b1) * u) * v); }
        }
      }
      texture(8, gl.REPEAT); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, Uint8Array.from(sum, v => Math.max(0, Math.min(255, (v - .506) * 330 + 128)))); gl.generateMipmap(gl.TEXTURE_2D);
      texture(9); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, SEA.ROWS, 1, 0, gl.RGBA, gl.FLOAT, SEA.shore()); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      sky = program(fullV, skyF, UNITS); land = program(landV, landF, UNITS); sea = program(head + SEA.water + SEA.vert, head + grain + SEA.water + SEA.frag, UNITS);
      island = card = program(cardV, cardF, UNITS); fire = program(fireV, fireF, UNITS); trench = program(digV, digF, UNITS);
      plain = gl.createVertexArray(); water = net(260, 420); ground = net(1, 90); dig = net(320, 110);
      await Promise.all([load('sky', 0, 'solid'), load('foam', 2, 'tile'), load('windows', 3, 'one'), load('island', 10), furnish()]);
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
