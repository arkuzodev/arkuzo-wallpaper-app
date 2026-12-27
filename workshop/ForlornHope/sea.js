/* The sea of Forlorn Hope: a net of points over the water, in metres. Breakers are born far out, steepen, break where the ground gets
   shallow, run up the sand as a thin sheet and drain away again. Everything is measured from the painted waterline. */
const SEA = (() => {
  // The waterline in the picture (pixels of 2576 x 1449), near to far
  const LINE = [[-420, 1085], [-200, 1046], [0, 1008], [200, 984], [400, 960], [600, 934], [800, 906], [1000, 879], [1200, 850], [1350, 825], [1500, 800], [1650, 782], [1780, 766], [1900, 748], [2000, 725], [2046, 700], [2058, 680], [2030, 662], [1990, 648], [1960, 640], [1925, 634], [1890, 631]];
  const F = 2022, HOR = 629, W = 2576, H = 1449, EYE = 3, ROWS = 512;
  const share = `
    const float F=${F}.,HOR=${(1 - HOR / H).toFixed(6)},EYE=${EYE}.;const vec2 PIC=vec2(${W}.,${H}.);
    uniform vec4 cam;                       // metres aside, up, ahead; the depth (one over metres) that stays in place
    // A point of the picture at a depth, seen from where the camera is now
    vec2 seen(vec2 p,float k){vec2 o=vec2(.5,HOR),s=F/PIC;return o+(p-o-cam.xy*s*k)/(1.-cam.z*k)+vec2(cam.x*cam.w*s.x,cam.y*cam.w*s.y);}
  `;
  const water = `
    uniform sampler2D shore;
    uniform vec4 sea;                       // height of the waves, wind, period, how far the water runs up
    // Along and away from the waterline, in metres: x seaward, y along, z how steeply the shore turns away
    vec3 coast(vec2 q){vec4 e=texture(shore,vec2(EYE*F/q.y/${H - HOR}.,.5));return vec3((e.x*q.y-q.x)*e.y,e.z*q.y,e.y);}
    float n1(vec2 p){return texture(noise,p).r;}
    const float LAM=9.;
    float gait(float d){return log(1.+.022*max(d,-20.))/(.022*LAM);}         // waves crowd together in shallow water
    struct Wave{float h,a,near,broken,id,tall,d,s,n;};
    Wave wave(vec2 q){
      Wave w;vec3 c=coast(q);w.d=c.x;w.s=c.y;w.n=c.z;
      float bend=.75*(textureLod(noise,vec2(w.s*.0031,.13),0.).r-.5)+.16*(textureLod(noise,vec2(w.s*.017,.41),0.).g-.5);
      float f=gait(w.d)+t/sea.z+bend;w.id=floor(f);
      float lam=LAM+.198*max(w.d,0.);w.a=(f-w.id-.5)*lam;w.near=max(w.d-w.a,0.);
      vec4 r=textureLod(noise,vec2(w.s*.0105+w.id*.371,w.id*.173+.2),0.),r2=textureLod(noise,vec2(w.s*.034+w.id*.61,w.id*.29+.7),0.);
      float gain=.42+.95*smoothstep(.25,.78,r.g)*(.8+.4*r2.r);
      w.broken=smoothstep(-4.,4.,17.+46.*(r.b-.42)+9.*(r2.g-.5)-w.near);
      w.tall=sea.x*gain*smoothstep(105.,30.,w.near)*mix(1.,.46,smoothstep(27.,8.,w.near))*smoothstep(-.5,5.,w.near)*smoothstep(520.,170.,q.y);
      float steep=mix(3.4,.85,smoothstep(75.,30.,w.near)),back=mix(5.,3.,smoothstep(30.,6.,w.near));
      float e=w.a<0.?exp(-w.a*w.a/(steep*steep)):1./pow(1.+w.a*w.a/(back*back),1.4);
      w.h=w.tall*e;
      return w;
    }
    // The open sea behind the breakers: short crossing waves that fade towards the shore
    float swell(vec2 q,float d){
      float g=smoothstep(4.,60.,d);vec2 u=q*mat2(.82,-.57,.57,.82);
      float a=textureLod(noise,vec2(u.x*.021,u.y*.052+t*.020)+.3,0.).r-.5,b=textureLod(noise,vec2(q.x*.050-t*.013,q.y*.098+t*.031),0.).g-.5;
      return sea.x*g*(.95*a+.50*b);
    }
    // The thin sheet that runs up the sand: how far up its edge is (metres), and how old it is (0..1)
    vec2 wash(float s,float far){
      float f=t/sea.z+.75*(textureLod(noise,vec2(s*.0031,.13),0.).r-.5)+.16*(textureLod(noise,vec2(s*.017,.41),0.).g-.5)+.48,id=floor(f),a=f-id;
      float r=mix(textureLod(noise,vec2(s*.030+id*.37,id*.21),0.).b,.45,far),r2=textureLod(noise,vec2(s*.11+id*.77,id*.13),0.).r;
      float go=(1.-pow(1.-min(a/.34,1.),2.2))*(1.-smoothstep(.36,1.02,a));
      return vec2(sea.w*go*(.35+1.05*r+.35*(r2-.5)*(1.-far)),a);
    }
  `;
  // Rows of the picture below the horizon: where the waterline is, how it is turned, how far along it we are
  function shore() {
    const at = y => { let i = LINE.findIndex(p => p[1] <= y); if (i < 0) i = LINE.length - 1; if (i === 0) i = 1; const [bx, by] = LINE[i], [ax, ay] = LINE[i - 1], k = (y - by) / (ay - by); return bx + (ax - bx) * Math.max(-.5, Math.min(1.5, k)); };
    const smooth = y => { let s = 0, n = 0, r = Math.min(26, (y - HOR) * .3); for (let i = -4; i <= 4; i++) { const g = Math.exp(-i * i / 6); s += at(y + i * r / 4) * g; n += g; } return s / n; };
    const data = new Float32Array(ROWS * 4), X = [], Z = [];
    for (let i = 0; i < ROWS; i++) { const y = HOR + (i + .5) / ROWS * (H - HOR), z = EYE * F / (y - HOR); X.push((smooth(y) - W / 2) / F * z); Z.push(z); }
    let along = 0;
    for (let i = ROWS - 1; i >= 0; i--) {
      const a = Math.max(0, i - 3), b = Math.min(ROWS - 1, i + 3), dx = X[a] - X[b], dz = Z[a] - Z[b], l = Math.hypot(dx, dz) || 1;
      if (i < ROWS - 1) along += Math.hypot(X[i] - X[i + 1], Z[i] - Z[i + 1]);
      data.set([X[i] / Z[i], dz / l, along / Z[i], 1], i * 4);
    }
    return data;
  }
  const vert = `
    layout(location=0) in vec2 g;out vec3 at;out vec2 pic;
    void main(){
      float y=${HOR + 1.5}+g.y*${1100 - HOR - 1.5},z=EYE*F/(y-${HOR}.),x=((g.x*1.16-.08)*PIC.x-PIC.x*.5)/F*z;vec2 q=vec2(x,z);
      Wave w=wave(q);float h=w.h+swell(q,w.d);
      h+=w.broken*w.tall*.42*(textureLod(noise,vec2(w.s*.13+w.id*.3,w.a*.16+t*.11),0.).r-.45)*exp(-w.a*w.a/3.);
      at=vec3(x,h,z);pic=vec2(.5+F*x/z/PIC.x,HOR-F*(EYE-h)/z/PIC.y);
      gl_Position=vec4((seen(pic,1./z)-mid)/view*2.,0,1);
    }`;
  const frag = `
    in vec3 at;in vec2 pic;out vec4 o;
    uniform sampler2D foam,sky,beach;uniform vec4 feet[6];
    vec3 above(vec3 r){float k=F/max(r.z,.08);vec2 p=vec2(.5+k*r.x/PIC.x*.55,HOR+k*max(r.y,0.)/PIC.y);p.y=min(p.y,.95+.03*sin(p.x*3.));return lin(textureLod(sky,vec2(p.x,(p.y-SKY)/(1.-SKY)),5.).rgb);}
    // churning white water: two layers that take turns, so it boils instead of sliding
    float boiling(vec2 p,float speed){float f=t*speed,a=fract(f),k=abs(2.*a-1.);return mix(texture(foam,p+vec2(.31*floor(f),-.10*a)).g,texture(foam,p+vec2(.31*floor(f+.5)+.47,.33-.10*fract(f+.5))).g,k);}
    void main(){
      vec2 q=at.xz;float z=q.y;Wave w=wave(q);
      vec2 up=wash(w.s,smoothstep(25.,110.,z));float edge=w.d+up.x;                                    // metres inside the water
      if(edge<-.3)discard;
      float px=z/F*(PIC.y*view.y/size.y),deep_=px*z/EYE;                         // metres a pixel covers, across and into the distance
      vec2 e=vec2(max(.10,px*1.5),max(.14,min(deep_*.7,6.)));
      float h0=w.h+swell(q,w.d),hx=wave(q+vec2(e.x,0)).h+swell(q+vec2(e.x,0),w.d),hz=wave(q+vec2(0,e.y)).h+swell(q+vec2(0,e.y),w.d);
      vec2 slope=vec2(hx-h0,hz-h0)/e;
      // ripples: photographed close by, soft noise further out
      float calm=smoothstep(-1.,9.,w.d),far=smoothstep(35.,220.,z);vec2 wind=vec2(.35,-.62)*t*(.5+.5*sea.y);
      vec2 a1=(q+wind)*.17,a2=(q*mat2(.80,.60,-.60,.80)+wind*1.3)*.074;float d1=.012,r0=texture(foam,a1).b,s0=texture(foam,a2).b;
      vec2 rip=vec2(texture(foam,a1+vec2(d1,0)).b-r0,texture(foam,a1+vec2(0,d1)).b-r0)*.55*smoothstep(.55,.08,deep_)+vec2(texture(foam,a2+vec2(d1,0)).b-s0,texture(foam,a2+vec2(0,d1)).b-s0)*.80*smoothstep(1.6,.3,deep_);
      vec4 b1=texture(noise,vec2(q.x*.020-t*.006,q.y*.031+t*.013)),b2=texture(noise,vec2(q.x*.0061+t*.0021,q.y*.0115+t*.0042));
      rip+=((b1.rg-.5)*.16+(b2.gb-.5)*.18)*smoothstep(8.,60.,z);
      rip*=(.35+.55*sea.y)*(.30+.70*calm);
      vec3 n=normalize(vec3(-slope.x-rip.x,1.,-slope.y-rip.y)),v=normalize(vec3(-at.x,EYE-at.y,-z));
      float raw=dot(n,v),nv=.5*(raw+sqrt(raw*raw+.045));n=normalize(n+v*(nv-raw));
      float fres=.02+.98*pow(1.-min(nv,1.),5.);fres=mix(fres,fres*.52,far);
      vec3 r=reflect(-v,n);r.y=abs(r.y)+.06+.20*far;
      vec3 mirror=above(normalize(r));
      // the body of the water: dark slate, green where a crest is thin and light comes through
      float thin=w.a<1.2?smoothstep(.25,1.,h0/max(w.tall,.05))*smoothstep(.12,.7,w.tall):0.;
      vec3 deep=mix(vec3(.024,.056,.066),vec3(.072,.104,.108),smoothstep(26.,2.,w.d));
      deep+=vec3(.022,.046,.040)*thin*(1.-w.broken)+vec3(.030,.040,.042)*(s0-.32+.7*(b1.r-.5))*calm;
      vec3 c=mix(deep*light(pic),mirror*vec3(.74,.80,.82),fres);
      // foam: what the broken front carries, what it leaves behind, and lace from the waves before
      vec2 lead=vec2(q.x,q.y*.42)+vec2(-w.n,.42)*.55*sin(6.2831853*t/sea.z+w.d*.1),bend=.035*(texture(noise,lead*.05+t*.004).rg-.5);
      float lace=max(texture(foam,lead*.105+bend).r,.75*texture(foam,lead.yx*.066+bend+.37).r);
      float on=w.broken*smoothstep(.06,.30,w.tall),lift=h0/max(w.tall,.05);
      vec2 roll=vec2((q.x+w.n*w.near)*.17+w.id*.37,(h0*1.05+w.a*(w.a<0.?.10:.22))*.21);
      float boil=boiling(roll,.55),lump=boiling(roll*.47+.2,.31);
      float ragged=(boil-.5)*1.5+(lump-.5)*2.2;
      float bore=on*smoothstep(-2.0,-1.3,w.a+ragged*.9)*(1.-smoothstep(-.1,2.4,w.a+ragged*1.5));
      float tail=on*smoothstep(-.6,.6,w.a)*exp(-max(w.a,0.)/mix(7.5,4.,smoothstep(8.,28.,w.near)));
      float patchy=texture(noise,vec2(w.s*.019,w.d*.026+t*.004)).b;
      float old=(.50*smoothstep(31.,6.,w.d)+.16*smoothstep(60.,20.,w.d))*(.30+1.3*patchy);
      float rim=smoothstep(.75,.0,abs(edge-.30+.45*(lump-.5))-.12)*(1.-.72*up.y)*smoothstep(110.,50.,z);
      float dens=clamp(max(max(tail*1.08,old),rim*.85),0.,1.);
      lace=mix(lace,.40,smoothstep(.10,.9,deep_*.10));
      float bits=texture(foam,lead*.22-bend).g;                         // clumps and shadows in the drifting foam
      float white=min(1.,dens*1.35)*smoothstep(.40-.42*dens,1.12-.40*dens,lace*(.72+.56*bits))*(.62+.38*smoothstep(.2,.7,bits));
      white=max(white,bore);
      float lip=smoothstep(.62,.98,lift)*smoothstep(.62,.92,w.tall/max(sea.x,.01))*(1.-w.broken)*smoothstep(58.,34.,w.near)*smoothstep(-1.5,-1.,w.a)*smoothstep(1.,.4,w.a);
      white=max(white,lip*smoothstep(.45,.72,boil*.6+lump*.5));                  // the first white on a crest about to go
      float cap=smoothstep(.70,.80,b2.a+.45*(b1.a-.5)+.08*(sea.y*sea.x-.7))*smoothstep(40.,75.,w.d)*smoothstep(500.,120.,z);
      white=max(white,cap*.55*smoothstep(.45,.8,b1.g));
      float lit=.66+.72*(boil-.5)+.34*(lump-.5);                             // light and shadow in the foam itself
      float body=mix(.93,lit*mix(.62,1.12,smoothstep(.0,.85,lift+.25*(boil-.5))),bore);body*=mix(1.,.84+.3*lace,1.-bore);
      vec3 foamy=mix(vec3(.50,.55,.565),vec3(.70,.745,.75),bore)*body*light(pic);
      c=mix(c,foamy,clamp(white,0.,1.)*.95);
      // whatever lies in the water: white around it, dark at its foot
      for(int i=0;i<6;i++){vec4 f=feet[i];if(f.y<1.)break;vec2 b=f.zw-f.xy,h=q-f.xy;float d=length((h-b*clamp(dot(h,b)/dot(b,b),0.,1.))*vec2(1.,.62));if(d>2.)continue;
        c*=1.-.55*exp(-d*d*9.);c=mix(c,vec3(.62,.67,.68)*light(pic)*(.55+.7*bits),smoothstep(.75,.12,d+.5*(boil-.5)-.10*sin(t*1.9+q.x*2.))*smoothstep(.10,.32,d+.25*(bits-.5))*.85*smoothstep(0.,.5,edge));}
      // the light under the gap in the clouds
      float path=exp(-pow((pic.x-sun.x)*3.6,2.))*smoothstep(-.002,.004,HOR-pic.y)*smoothstep(.24,.0,HOR-pic.y);
      c+=vec3(.60,.64,.63)*sun.z*path*(.16+.95*pow(max(b1.r*.6+b2.g*.4+rip.y*.7-.34,0.),1.5))*(1.-white*.7);
      c=mix(c,lin(vec3(.50,.56,.585))*light(pic),(1.-exp(-max(z-35.,0.)/1500.))*.8);
      // near its edge the sheet is so thin that the sand shows through
      vec3 sand=mix(lin(texture(beach,vec2(pic.x,pic.y/LAND)).rgb),vec3(.150,.152,.150),smoothstep(-1.2,.2,w.d))*light(pic)*.70,sheet=mix(sand,mirror*.80,clamp(fres*1.2,0.,.75));
      c=mix(sheet,c,max(smoothstep(.0,3.2,edge)*.9+.1*smoothstep(3.,9.,edge),white));
      o=vec4(sqrt(max(grade(c),0.))+grain(),1.)*smoothstep(-.5,.5,edge/max(fwidth(edge),.05));
    }`;
  function net(columns, rows) {
    const p = new Float32Array((columns + 1) * (rows + 1) * 2), x = new Uint32Array(columns * rows * 6);
    for (let j = 0, i = 0; j <= rows; j++) for (let k = 0; k <= columns; k++) { p[i++] = k / columns; p[i++] = j / rows; }
    for (let j = 0, i = 0; j < rows; j++) for (let k = 0; k < columns; k++) { const a = j * (columns + 1) + k, b = a + columns + 1; x.set([a, b, a + 1, a + 1, b, b + 1], i); i += 6; }
    return {p, x};
  }
  return {F, HOR, W, H, EYE, ROWS, share, water, vert, frag, shore, net};
})();
