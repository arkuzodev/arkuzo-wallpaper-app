// Dead Oak: a clearing at night, one storm lantern on a dead oak, and Slender Man, who stands somewhere else each time you look.
// World: metres, x to the right, y away from you, z up. Picture: units of its height, y downwards; at 16:9 it is 1.778 wide.
(() => {
  const canvas = document.querySelector('canvas');
  const gl = canvas.getContext('webgl2', {alpha:false, antialias:true, powerPreference:'default'});
  const RANGE = {volume:[0, 100], approach:[3, 60], wind:[0, 100], fog:[0, 100], fps:[24, 120]};
  const cfg = {sound:true, volume:50, approach:10, wind:45, fog:40, fps:48};
  const F = 1.2, HOR = .60, EYE = 1.6, MX = .889, WIDE = 16 / 9, WALL = 18, NEAR = 15.5;
  const HOOK = [-.79, 7.585, 3.235], WIRE = .36, FLAME = .335;                             // on the broken stub; the flame sits that far below the lantern's ring
  const REACH = 14, SHADOW = 1024, GRASS = 2600;
  // One approach: he stands somewhere else each time the flame has been down. near: 0 far away, 1 beside you; pages: drawings on the trunk; slim: his place on an upright screen;
  // pose: 0 stands, 1 looks out from behind a trunk, 2 leans on one, 3 bends down to you; out: he comes out so slowly that you only notice later
  const STAGES = [
    {near:0, pages:1},
    {x:1.390, slim:.985, y:16.8, near:.12, pages:1, seen:1.5, pose:1, out:1},
    {x:.985, slim:.90, y:17.2, near:.30, pages:2, seen:1, pose:0},
    {x:.352, slim:1.0, y:15.2, near:.45, pages:2, seen:2.4, pose:2},
    {x:1.235, slim:.92, y:13.2, near:.62, pages:3, seen:.5, pose:0, side:-1},
    {x:.548, slim:.79, y:9.6, near:.80, pages:3, seen:1.6, pose:1, out:1},
    {x:1.36, slim:.92, y:4.35, near:1, pages:4, seen:1, pose:3},
  ];
  // He, in metres: width, height, how deep he stands in the grass; neck, reach of the head, where the breath ends
  const BODY = {box:[2.51, 3.92, -.14, 0], neck:[[.487, .161], [.374, .173], [.392, .169], [.494, .201]]};
  const SPOT = [[[-1.50, 7.60, 2.10], [.50, -.86], .02], [[-2.13, 7.54, 2.78], [-.06, -1], -.05], [[-2.34, 7.38, 1.42], [-.05, -1], .10], [[-1.45, 7.43, 1.22], [.42, -.90], -.07]];
  let origin = null, ready = false, paused = false, idle = false, time = 0, frame = 0, timer = 0, deadline = 0, epoch = 0;
  let back, oak, cast, iron, wire, page, man, glass, flame, blade, sheet, depth, target, mesh = {}, bare, tufts;
  let ear = null, bed = null, sounds = null, leader = false, letGo = null, wanted = false, heard = '', woke = -99, rested = true, joined = false;

  const head = `#version 300 es
    precision highp float;precision highp int;precision highp sampler2DShadow;
    uniform vec2 view,mid;          // visible part of the picture, its middle
    uniform vec3 eye;               // where you are; you sway a little
    uniform vec4 lamp;              // the flame: where, how bright
    uniform mat3 turn;              // how the lantern hangs
    uniform vec4 air;               // drift of the mist x, y; wind; fog
    uniform float t;
    uniform sampler2D noise;uniform sampler2DShadow dark;
    const float F=${F},HOR=${HOR},MX=${MX};
    vec4 onto(vec3 p){vec3 q=p-eye;return vec4(((MX-mid.x)*q.y+F*q.x)/view.x*2.,((mid.y-HOR)*q.y+F*q.z)/view.y*2.,(q.y*40.5-40.)/39.5,q.y);}   // near .5, far 40
    vec2 drawn(vec3 p){return vec2(MX+F*p.x/p.y,HOR-F*(p.z-${EYE})/p.y);}                    // where the painted picture shows this place
    const vec3 AXIS=normalize(vec3(-.80,.42,-.42)),SIDE=normalize(cross(AXIS,vec3(0,0,1))),TOP=cross(SIDE,AXIS);
    vec3 seen(vec3 v){float d=length(v);v/=d;float c=dot(v,AXIS);return vec3(vec2(dot(v,SIDE),dot(v,TOP))/(1.+max(c,-.9))/1.363,c<-.32?-1.:d/${REACH}.);}
  `;
  const speck = 'float speck(){return fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));}';
  const light = speck + `
    const vec3 GLOW=vec3(1.,.40,.105),NIGHT=vec3(.0030,.0039,.0054);
    // The frame of the lantern stands in its own light: two pipes, the foot, the roof
    float cage(vec3 v){vec3 l=normalize(v*turn);float a=abs(atan(l.y,l.x));a=min(a,3.14159-a);
      return smoothstep(.05,.26,a)*.86+.14-.13*smoothstep(.10,.0,abs(a-1.571-l.z*.55*sign(l.y)))*smoothstep(.6,.2,abs(l.z));}
    float bands(vec3 v){float z=normalize(v*turn).z;return mix(.30,1.,smoothstep(-.95,-.66,z))*mix(.05,1.,smoothstep(.66,.36,z));}
    float shade(vec3 p,float soft){
      vec3 s=seen(p-lamp.xyz);if(s.z<0.||max(abs(s.x),abs(s.y))>.985)return 1.;
      float a=speck()*6.2832;vec2 r=vec2(cos(a),sin(a))*soft*(.4+s.z*5.);vec3 q=vec3(s.xy*.5+.5,s.z-.0042);
      return .25*(texture(dark,q+vec3(r,0.))+texture(dark,q-vec3(r,0.))+texture(dark,q+vec3(-r.y,r.x,0.)*.55)+texture(dark,q-vec3(-r.y,r.x,0.)*.55));}
    vec3 warm(vec3 p){vec3 v=p-lamp.xyz;return GLOW*(lamp.w*1.35*cage(v)*bands(v)/(dot(v,v)*(1.+.045*dot(v,v))+.55));}
    // Light caught by the mist between you and p, brightest where the ray passes the flame
    vec3 misty(vec3 c,vec3 p){
      vec3 d=p-eye;float T=length(d);d/=T;vec3 o=lamp.xyz-eye;float b=dot(o,d),D=length(o-d*b),m=T;
      float I=(atan((T-b)/D)+atan(b/D))/D;vec2 w=vec2(d.x/d.y*5.,d.z*6.);
      float n=texture(noise,w*.11+air.xy).r*.6+texture(noise,w*.27-air.xy*1.7).g*.4;
      float low=exp(-max(p.z,0.)*1.1)*smoothstep(3.,15.,p.y);
      float much=air.w*(.0001+.0008*n);
      c*=exp(-air.w*(.012*T+.05*low*n*T));
      c+=GLOW*lamp.w*I*much;
      return c+vec3(.0004,.00055,.00075)*air.w*(low*(.25+1.5*n*n)*1.6+.05*T/18.);}
    vec4 done(vec3 c){c=1.-exp(-c*1.55);return vec4(sqrt(max(c,0.))+(speck()-.5)/255.,1.);}
  `;
  const vert = head + `out vec2 uv;void main(){uv=vec2(gl_VertexID&1,gl_VertexID>>1)*2.;gl_Position=vec4(uv*2.-1.,1.,1.);}`;
  const backF = head + light + `
    in vec2 uv;out vec4 o;uniform sampler2D wood,woodLit,floorT;
    void main(){
      vec2 s=vec2(uv.x-.5,.5-uv.y)*view+mid;float low=s.y-HOR;vec3 d=vec3((s.x-MX)/F,1.,-low/F),p;
      float far=${WALL}.,g=low>.0005?eye.z/-d.z:99.;bool ground=g<far;p=eye+d*min(g,far);
      vec2 q=drawn(p);
      if(!ground){float k=smoothstep(.0,.35,.56-s.y+abs(s.x-MX)*.5);vec2 w=vec2(texture(noise,q*vec2(.9,.5)+vec2(t*.021,0.)).r,texture(noise,q*vec2(1.3,.8)+vec2(t*.029,.4)).g)-.5;q+=w*vec2(.010,.004)*k*air.z;}
      q.x/=${WIDE};vec4 b=texture(wood,q);vec3 a=b.rgb*b.rgb,l=texture(woodLit,q).rgb;l*=l;
      if(b.a>.5)p=eye+d*min(g,${NEAR});
      vec3 v=p-lamp.xyz;float r=dot(v,v),sh=shade(p+vec3(0,0,.02),.0032),c=cage(v);
      vec3 col=a*NIGHT*(ground?1.6:.62);
      if(ground){
        vec2 f=p.xy*.42;vec3 e=texture(floorT,f).rgb;float near=smoothstep(11.,5.,p.y);e*=e;
        a=mix(a,e*1.25,near*.72);col=a*NIGHT*2.2;
        vec3 n=vec3((e.g-texture(floorT,f+vec2(.004,0.)).g)*5.*near,(e.g-texture(floorT,f+vec2(0.,.004)).g)*5.*near,1.);
        float lit=max(dot(normalize(n),-v)/sqrt(r),0.);
        col+=a*GLOW*lamp.w*1.05*c*bands(v)*sh*(lit*1.9+.30)/(r+.55);
        vec2 u=(p.xy-vec2(-1.95,8.25))/vec2(1.75,1.25);col*=1.-.72*exp(-dot(u,u)*1.3);                 // under the roots
      }else col+=l*GLOW*vec3(1.,1.5,2.3)*lamp.w*c*sh*.19/(1.+r*.030)*mix(.12,1.,smoothstep(.712,.615,s.y));
      float up=.60-s.y;if(!ground)col+=vec3(.0011,.0014,.0019)*smoothstep(.55,.95,a.b/(a.g+.02))*smoothstep(.0,.4,up)*step(.30,a.b);
      o=done(misty(col,p));
    }`;
  const oakV = head + `layout(location=0) in vec3 a;out vec3 p;void main(){p=a*32767./2000.;gl_Position=onto(p);}`;
  const oakF = head + light + `
    in vec3 p;out vec4 o;uniform sampler2D bark,shape;
    void main(){
      vec2 q=(drawn(p)-vec2(.08,-.04))/vec2(1.24,1.);vec3 a=texture(bark,q).rgb,s=texture(shape,q).rgb;a*=a;
      vec3 n=vec3(s.r*2.-1.,0.,s.g*2.-1.);n.y=-sqrt(max(.02,1.-dot(n.xz,n.xz)));n=normalize(n);
      vec3 v=lamp.xyz-p;float d=length(v);v/=d;float k=dot(n,v),ao=s.b,sh=shade(p+n*.05,.0024);
      vec3 h=normalize(v+normalize(eye-p)),w=warm(p);
      vec3 c=a*NIGHT*(1.1+.9*n.z)*ao*ao*2.1;
      c+=w*sh*ao*(a*(max(k,0.)*1.25+.10)+.030*pow(max(dot(n,h),0.),22.)*step(0.,k));
      c+=a*GLOW*lamp.w*.020*ao/(1.+d*d*.3);                                                            // what the ground throws back
      o=done(misty(c,p));
    }`;
  const castV = head + `layout(location=0) in vec3 a;void main(){vec3 s=seen(a*32767./2000.-lamp.xyz);gl_Position=s.z<0.?vec4(3.,3.,3.,1.):vec4(s.xy,s.z*2.-1.,1.);}`;
  const castF = `#version 300 es
    void main(){}`;
  const ironV = head + `layout(location=0) in vec3 a;layout(location=1) in vec3 b;layout(location=2) in vec2 c;uniform vec3 hook;out vec3 p,n,l;out vec2 uv;
    void main(){l=a*32767./40000.;p=hook+turn*(l-vec3(0.,0.,${WIRE}));n=turn*b;uv=c;gl_Position=onto(p);}`;
  const ironF = head + light + `
    in vec3 p,n,l;in vec2 uv;out vec4 o;uniform sampler2D iron;
    void main(){
      vec2 q=vec2(uv.x*.5,1.-uv.y);vec3 a=texture(iron,q).rgb;a*=a;vec3 m=texture(iron,q+vec2(.5,0.)).rgb*2.-1.;
      vec3 N=normalize(n),px=dFdx(p),py=dFdy(p);vec2 ux=dFdx(uv),uy=dFdy(uv);vec3 A=cross(py,N),B=cross(N,px),T=A*ux.x+B*uy.x,U=A*ux.y+B*uy.y;float k=inversesqrt(max(max(dot(T,T),dot(U,U)),1e-20));
      N=normalize(mat3(T*k,U*k,N)*m);
      vec3 v=lamp.xyz-p;float d=length(v);v/=d;vec3 e=normalize(eye-p),h=normalize(v+e);
      float open=smoothstep(-.44,-.36,l.z)*smoothstep(-.17,-.24,l.z)+smoothstep(-.36,-.46,l.z)*smoothstep(.02,.09,length(l.xy));
      vec3 c=a*NIGHT*(2.2+1.4*N.z);
      c+=GLOW*lamp.w*open*(a*max(dot(N,v),0.)*.055+.012*pow(max(dot(N,h),0.),18.))/(d*d+.004);
      vec3 bounce=normalize(vec3(-.75,.35,-.2));c+=a*GLOW*lamp.w*(.05+.17*max(dot(N,bounce),0.)+.05*max(-N.z,0.));                  // from trunk and grass
      c+=GLOW*lamp.w*.05*pow(1.-max(dot(N,e),0.),4.);
      o=done(misty(c,p));
    }`;
  // Chimney of glass: a turned shape, seen by its edge, its soot and the flame in it
  const glassV = head + `uniform vec3 hook;out vec3 p,n;out float up;
    void main(){int i=gl_VertexID/6,c=gl_VertexID%6,row=i/28;float a=float(i%28+(c==1||c==2||c==4?1:0))/28.*6.2832;up=float(row+(c==2||c==4||c==5?1:0))/10.;
      float r=.064+.024*sin(up*3.1416*.92+.12)-.006*up;vec3 l=vec3(cos(a)*r,sin(a)*r,-.41+up*.205);p=hook+turn*(l-vec3(0.,0.,${WIRE}));n=turn*vec3(cos(a),sin(a),.1);gl_Position=onto(p);}`;
  const glassF = head + light + `in vec3 p,n;in float up;out vec4 o;
    void main(){vec3 e=normalize(eye-p);float f=1.-abs(dot(normalize(n),e)),soot=smoothstep(.55,1.,up)*.5+.08*texture(noise,p.xz*6.).r;
      vec3 c=GLOW*lamp.w*(.16+.9*f*f*f+.12*soot);float a=clamp(.05+.5*f*f*f+soot*.55,0.,.85);o=vec4(sqrt(1.-exp(-c*1.4))*a,a);}`;
  const flameV = head + `uniform vec3 hook,lean;out vec2 g;void main(){g=vec2(gl_VertexID&1,gl_VertexID>>1);vec3 p=hook+turn*vec3(0.,0.,-${WIRE}-.372);
      vec2 b=vec2(g.x-.5,g.y);p+=vec3(b.x*.095,-.012,b.y*.140*lean.z)+vec3(lean.x,0.,0.)*b.y*b.y*.06;gl_Position=onto(p);}`;
  const flameF = head + `in vec2 g;out vec4 o;
    void main(){float y=g.y,x=(g.x-.5)*2.;x+=(texture(noise,vec2(y*.22-t*.55,t*.05)).r-.5)*.34*y;
      float w=.40*sqrt(max(y,0.)*3.2)*pow(max(1.-y,0.),.85)*1.25+.001,k=abs(x)/w;float body=smoothstep(1.,.35,k)*smoothstep(0.,.05,y)*smoothstep(1.,.86,y);
      vec3 c=mix(vec3(1.,.42,.08),vec3(1.,.86,.52),smoothstep(.95,.1,k)*smoothstep(1.05,.35,y));c=mix(vec3(.20,.24,.75),c,smoothstep(.02,.20,y));
      float on=min(1.,lamp.w*1.7+.10);o=vec4(c*body*on,body*on*.9);}`;
  const wireV = head + `uniform vec3 hook;out vec3 p;out float side;
    void main(){int k=gl_VertexID%6,i=gl_VertexID/6;float s=i<24?-1.:1.,y=(float(i%24)+(k==2||k==4||k==5?1.:0.))/24.;side=(k==1||k==2||k==4?1.:-1.);
      vec3 low=hook+turn*vec3(s*.004,0.,-${WIRE}-.006);float a=clamp((y-.72)/.28,0.,1.)*3.1416;vec3 stub=hook+vec3(0.,s*(.055*cos(a*.5)),.10*sin(a*.5));
      p=y<.72?mix(low,hook+vec3(0.,s*.055,0.),y/.72):stub;p.x+=side*.0042;gl_Position=onto(p);gl_Position.z-=.0004*gl_Position.w;}`;
  const wireF = head + light + `in vec3 p;in float side;out vec4 o;void main(){vec3 v=lamp.xyz-p;o=done(misty(vec3(.10,.07,.05)*(NIGHT*2.+warm(p)*.5*(1.-.6*side*side)),p));}`;
  // The drawings: nailed at the top, the wind lifts the lower corners
  const pageV = head + `uniform vec4 place[4];uniform vec3 set[4];out vec3 p;out vec2 uv;flat out int who;
    void main(){int k=gl_VertexID%6,c=gl_VertexID/6;vec2 g=vec2(float(c%8+(k==1||k==2||k==4?1:0))/8.,float(c/8+(k==2||k==4||k==5?1:0))/10.);who=gl_InstanceID;
      vec4 a=place[who];vec3 b=set[who];vec3 n=vec3(b.x,b.y,.05),r=normalize(vec3(-b.y,b.x,0.)),u=cross(r,n);u*=sign(u.z);vec2 q=(g-vec2(.5,.06))*vec2(.50,-.70);
      float ca=cos(b.z),sa=sin(b.z);q=vec2(ca*q.x-sa*q.y,sa*q.x+ca*q.y);
      float side=who%2==0?g.x:1.-g.x,free=g.y*g.y*(.35+.9*side*side),w=texture(noise,vec2(float(who)*.31+t*.11,.2)).r,f=texture(noise,vec2(float(who)*.17+t*.63,g.x*.2+g.y*.3)).g-.5;
      float up=free*(.055+air.z*(.26*w*w+.20*f*w))+.022*sin(g.x*6.+float(who))*g.y;
      p=a.xyz+r*(q.x-up*.35*(side-.5)*(who%2==0?1.:-1.))+u*(q.y+up*up*.6)+n*(up+.045);uv=vec2((g.x+float(who))/4.,g.y);if(a.w<.5)gl_Position=vec4(3.,3.,3.,1.);else gl_Position=onto(p);}`;
  const pageF = head + light + `in vec3 p;in vec2 uv;flat in int who;out vec4 o;uniform sampler2D sheet;
    void main(){vec4 a=texture(sheet,uv);float k=clamp((a.a-.5)/max(fwidth(a.a),.02)+.5,0.,1.);if(k<.06)discard;vec3 c=a.rgb*a.rgb;
      vec3 n=normalize(cross(dFdx(p),dFdy(p)));vec3 e=normalize(eye-p);if(dot(n,e)<0.)n=-n;vec3 v=lamp.xyz-p;float d=length(v);v/=d;float l=dot(n,v);
      vec3 w=c*NIGHT*2.2+c*warm(p)*shade(p+n*.05,.0024)*(max(l,0.)*.95+.16+.35*max(-l,0.));
      o=vec4(done(misty(w,p)).rgb,k);}`;
  // Him. He never walks while there is light; but he breathes, his head sinks to one side, his fingers and his rags move.
  const manV = head + `uniform vec4 spot;uniform vec4 box;out vec3 at;out vec2 uv;void main(){vec3 p;vec2 g=vec2(gl_VertexID&1,gl_VertexID>>1);p=spot.xyz+vec3((g.x-.5)*box.x*spot.w,0.,g.y*box.y+box.z);uv=vec2(g.x,1.-g.y);at=p;gl_Position=onto(p);}`;
  const manF = head + light + `in vec3 at;in vec2 uv;out vec4 o;uniform sampler2D him,himLit,wood;uniform vec4 spot;uniform vec4 joint;uniform vec4 pose;uniform vec2 px;uniform vec3 cell;   // joint: neck u v, reach, hem; pose: tilt, breath, seen, far
    void main(){
      vec3 p=at;vec2 q=uv,a=q-joint.xy;a.x*=px.x;float k=smoothstep(joint.z*.32,-joint.z*.20,a.y)*smoothstep(.20,.13,abs(a.x)),c=cos(pose.x*k),s=sin(pose.x*k);a=vec2(c*a.x-s*a.y,s*a.x+c*a.y);a.x/=px.x;q=a+joint.xy;
      q.y+=pose.y*.0035*smoothstep(joint.w,joint.y,uv.y);
      if(min(q.x,q.y)<.002||max(q.x,q.y)>.998)discard;
      vec4 z=texture(himLit,vec2((q.x+cell.x)/cell.y,q.y)),b=texture(him,vec2((q.x+cell.x)/cell.y,q.y));bool over=z.a>.75;if(over)p=eye+(p-eye)*(cell.z-eye.y)/(p.y-eye.y);float al=clamp((b.a-.5)/max(fwidth(b.a),.02)+.5,0.,1.);
      if(pose.w>.5&&!over){vec2 w=drawn(p);w.x/=${WIDE};al*=1.-smoothstep(.35,.65,texture(wood,w).a);}
      al*=px.y;if(al<.04)discard;
      vec3 d=b.rgb*b.rgb,n=vec3(z.r*2.-1.,0.,z.g*2.-1.);n.y=-sqrt(max(.03,1.-dot(n.xz,n.xz)));n=normalize(n);
      vec3 v=lamp.xyz-p;float r=length(v);v/=r;vec3 e=normalize(eye-p);float l=dot(n,v);
      vec3 w=d*NIGHT*(1.5+pose.z)*1.1*(.2+.8*min(lamp.w,1.))*(1.+.8*n.z)*z.b*1.6+warm(p)*mix(shade(p+n*.06,.004),1.,.10)*z.b*(1.4+pose.z)*(d*(max(l,0.)*1.5+.05)+.03*pow(max(dot(n,normalize(v+e)),0.),14.)+d*.55*pow(1.-max(dot(n,e),0.),3.)*step(0.,l+.3));
      gl_FragDepth=over?.5+.5*((cell.z-.4)*40.5-40.)/39.5/(cell.z-.4):gl_FragCoord.z;                                    // his fingers lie on the bark in front
      o=vec4(done(misty(w,p)).rgb,al);}`;
  const haloF = head + speck + `in vec2 uv;out vec4 o;void main(){vec2 s=vec2(uv.x-.5,.5-uv.y)*view+mid;vec3 q=lamp.xyz-eye;vec2 at=vec2(MX+F*q.x/q.y,HOR-F*q.z/q.y);float d=length(s-at);
      float h=.16*exp(-d*d*1500.)+.050*exp(-d*30.)+.006*exp(-d*7.);o=vec4(vec3(1.,.50,.17)*h*lamp.w+(speck()-.5)/510.,0.);}`;
  const bladeV = head + `layout(location=0) in vec4 a;layout(location=1) in vec4 b;out vec3 p;out vec2 uv;out float h;
    void main(){int k=gl_VertexID%6,r=gl_VertexID/6;float y=(float(r)+(k==2||k==4||k==5?1.:0.))/3.,x=(k==1||k==2||k==4?1.:0.);
      float tall=a.z;vec2 w=texture(noise,a.xy*.075+vec2(-t*.055,t*.008)).rg-.5;vec2 q=texture(noise,a.xy*.31+vec2(-t*.17,b.x)).ba-.5;
      vec2 lean=(w*1.5*vec2(1.,.4)+vec2(.18,0.)+q*.45)*air.z*tall*y*y;
      p=vec3(a.xy+vec2((x-.5)*a.w*tall*2.,0.)+lean,(y*tall-.045*tall/.2)-dot(lean,lean)*.5);h=y;float cell=b.y;uv=vec2((cell-3.*floor(cell/3.)+(b.z>0.?x:1.-x)*.98+.01)/3.,(floor(cell/3.)+1.-y*.98)/2.);
      gl_Position=onto(p);}`;
  const bladeF = head + light + `in vec3 p;in vec2 uv;in float h;out vec4 o;uniform sampler2D grass;
    void main(){vec4 a=texture(grass,uv);a.rgb*=vec3(1.30,1.22,1.05);float k=a.a*smoothstep(.0,.20,h+.10*texture(noise,p.xy*3.).r-.04);k=clamp((k-.42)/max(fwidth(k),.02)+.5,0.,1.);if(k<.06)discard;vec3 c=a.rgb*a.rgb;vec3 v=lamp.xyz-p;float d=length(v);
      float sh=shade(p,.0036),thru=.75+.25*smoothstep(-.6,.9,dot(v/d,vec3(0.,-1.,.25)))+.5*h;
      vec3 l=c*NIGHT*(1.2+2.2*h)+c*warm(p)*sh*thru*1.5*(.45+.55*h)+warm(p)*sh*.05*smoothstep(.55,.9,dot(a.rgb,vec3(.4)))*h;o=vec4(done(misty(l,p)).rgb,k);}`;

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
  function texture(unit, wrap, fine) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    const id = gl.createTexture(), sharp = gl.getExtension('EXT_texture_filter_anisotropic');
    gl.bindTexture(gl.TEXTURE_2D, id);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (sharp && fine) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, wrap || gl.CLAMP_TO_EDGE);
    return id;
  }
  const UNITS = {wood:0, woodLit:1, floorT:2, bark:3, shape:4, iron:5, grass:6, sheet:7, noise:8, dark:9, him:10, himLit:11};
  const FILES = {forest:0, 'forest-lit':1, ground:2, oak:3, 'oak-shape':4, lantern:5, grass:6, pages:7, man:10, 'man-shape':11, near:12, 'near-shape':13};
  // The size of the monitor, not of the picture: a small preview or a lower quality can grow later
  const sharp = () => Math.max(canvas.height, Math.max(window.screen.height, window.screen.width / WIDE) * (window.arkuzo?.pixelRatio?.() || devicePixelRatio));
  function load(name) {
    const born = epoch, unit = FILES[name];
    return fetch(name + '.webp', {cache:'no-cache'}).then(r => { if (!r.ok) throw Error(name + ' ' + r.status); return r.blob(); })
      .then(async blob => {
        const raw = {colorSpaceConversion:'none', premultiplyAlpha:'none'}, image = await createImageBitmap(blob, raw), k = unit === 3 || unit === 4 ? sharp() / 1500 : 1;
        if (k >= .95) return image;
        const less = await createImageBitmap(image, {...raw, resizeWidth:Math.round(image.width * k), resizeHeight:Math.round(image.height * k), resizeQuality:'high'}); image.close(); return less;   // the oak is painted for 4K
      }).then(image => {
        if (born === epoch && !gl.isContextLost()) { texture(unit, unit === 2 ? gl.REPEAT : 0, unit === 2); gl.texStorage2D(gl.TEXTURE_2D, 1 + Math.floor(Math.log2(Math.max(image.width, image.height))), gl.RGBA8, image.width, image.height); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, image); gl.generateMipmap(gl.TEXTURE_2D); }
        image.close();
      });
  }
  function solid(data, tris, stride, parts) {
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    parts.forEach(([n, type, at], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, type, true, stride, at); });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, tris, gl.STATIC_DRAW); gl.bindVertexArray(null);
    return {vao, n:tris.length};
  }
  async function models() {
    const r = await fetch('model.bin', {cache:'no-cache'}); if (!r.ok) throw Error('model ' + r.status);
    const b = await r.arrayBuffer(), [ov, ot, cv, ct, lv, lt] = new Uint32Array(b, 0, 8); let at = 32;
    if (gl.isContextLost()) return;
    const take = n => { const part = new Uint8Array(b, at, n); at += n; return part; }, tri = n => { const part = new Uint16Array(b, at, n * 3); at += n * 6 + 3 & ~3; return part; };
    mesh.oak = solid(take(ov * 8), tri(ot), 8, [[3, gl.SHORT, 0]]);
    mesh.coarse = solid(take(cv * 8), tri(ct), 8, [[3, gl.SHORT, 0]]);
    const p = take(lv * 8), n = take(lv * 4), c = take(lv * 4), all = new Uint8Array(lv * 16);
    for (let i = 0; i < lv; i++) { all.set(p.subarray(i * 8, i * 8 + 8), i * 16); all.set(n.subarray(i * 4, i * 4 + 4), i * 16 + 8); all.set(c.subarray(i * 4, i * 4 + 4), i * 16 + 12); }
    mesh.iron = solid(all, tri(lt), 16, [[3, gl.SHORT, 0], [3, gl.BYTE, 8], [2, gl.UNSIGNED_SHORT, 12]]);
  }
  function sow() {                                                                                 // grass: thick at the edges, thin on the trodden ground by the trunk
    let seed = 5; const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647, data = [];
    while (data.length < GRASS) {
      const y = 3.3 + 11 * random() ** 1.25, x = (random() - .5) * 1.95 * y / F, trunk = Math.hypot((x + 1.95) / 1.55, (y - 8.25) / 1.0), bare = Math.hypot((x + .7) / 1.5, (y - 6.3) / 1.1);
      if (trunk < 1 || bare < .8 && random() < .75) continue;
      data.push([x, y, (.13 + .19 * random() ** 3) * (y < 4.6 ? .85 : 1), .75 + .3 * random(), random() * 9, Math.floor(random() * 6), random() < .5 ? -1 : 1, 0]);
    }
    data.sort((a, b) => a[1] - b[1]);
    tufts = gl.createVertexArray(); gl.bindVertexArray(tufts); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data.flat()), gl.STATIC_DRAW);
    for (const i of [0, 1]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, i * 16); gl.vertexAttribDivisor(i, 1); }
    gl.bindVertexArray(null);
  }

  // ---- what happens at this second
  const smooth = (a, b, x) => { x = Math.max(0, Math.min(1, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
  const hum = (x, ...f) => f.reduce((s, k, i) => s + Math.sin(x * k + i * 2.1 + k), 0) / f.length;
  function story(now) {
    const long = cfg.approach * 60, part = long / STAGES.length, round = Math.floor((now - origin) / long), at = now - origin - round * long, i = Math.min(STAGES.length - 1, Math.floor(at / part)), since = at - i * part;
    const change = since < part / 2 ? since : since - part, S = STAGES[i];
    const s = {...S, i, round, since, part, change};
    let on = change < 0 ? smooth(-.35, -2.6, change) : smooth(1.7, 5.5, change);
    for (const k of [.36, .73]) { const d = since - part * k; on *= 1 - .45 * smooth(-1.2, 0, d) * smooth(3, .4, d); }                          // now and then only the wind was in it
    on *= smooth(.3, 5, now - woke);                                                             // after a pause you come back to a dark forest
    s.there = change < 0 ? smooth(-.3, -1.3, change) : smooth(1.2, 2.6, change); s.there *= smooth(1, 3, now - woke); s.on = .035 + .965 * on; s.gust = .35 + .65 * Math.max(smooth(-6, -2, change) * smooth(6, 1, change), .5 + .5 * hum(now, .21, .37, .093));
    return s;
  }
  function hang(now, s) {
    const w = cfg.wind / 100, a = (.012 + .115 * w * s.gust) * Math.sin(now * 3.05 + .6 * Math.sin(now * .31)) + .05 * w * s.gust, b = (.008 + .06 * w * s.gust) * Math.sin(now * 2.93 + 1.1 + .8 * Math.sin(now * .23)), c = .72 + (.10 + .55 * w) * hum(now, .33, .71, .19);
    const [sa, ca, sb, cb, sc, cc] = [Math.sin(a), Math.cos(a), Math.sin(b), Math.cos(b), Math.sin(c), Math.cos(c)];
    // columns: Ry(-a) Rx(b) Rz(c)
    const m = [ca * cc - sa * sb * sc, cb * sc, sa * cc + ca * sb * sc, -ca * sc - sa * sb * cc, cb * cc, -sa * sc + ca * sb * cc, -sa * cb, -sb, ca * cb];
    return {m, lean:-Math.cos(now * 3.05) * (.02 + .9 * w * s.gust), at:[0, 1, 2].map(k => HOOK[k] - m[6 + k] * (WIRE + FLAME))};
  }

  // ---- sound, all of it made here: wind in the spruces, wood, wire, an owl, paper. The closer he is, the less of it is left.
  const dice = (a, b) => { const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return v - Math.floor(v); };
  const MAKE = {
    air(rate, out, n) {                                                                            // 11 s that run into themselves: dark wind left and right
      const over = rate, w = new Float32Array(n + over); let a = 0, b = 0, c = 0;
      for (let i = 0; i < n + over; i++) { const x = Math.random() * 2 - 1; a += (x - a) * .06; b += (a - b) * .25; c += (b - c) * .010; w[i] = (b - c) * 2.6 + x * .035; }
      for (let i = 0; i < n; i++) { const k = i / over; out[i] = i < over ? w[i] * Math.sqrt(k) + w[i + n] * Math.sqrt(1 - k) : w[i]; }
    },
    hum(rate, out, n) {                                                                            // what is there when the forest is silent: two deep tones and a crackle like a bad line
      let a = 0; const T = n / rate; for (let i = 0; i < n; i++) { const t = i / n * 6.28318530718, x = Math.random() * 2 - 1, g = Math.max(0, Math.sin(t * 5) * Math.sin(t * 13 + 1)) ** 3; a += (x - a) * .35; out[i] = .30 * Math.sin(t * Math.round(43 * T)) + .24 * Math.sin(t * Math.round(45.4 * T)) + .13 * Math.sin(t * Math.round(87.5 * T)) + (x - a) * .055 * g; }
    },
    ring(rate, out, n, tones, hit) {                                                               // knocks on something that rings: wood low, iron high
      const s = tones.map(([f, len, g]) => ({c:2 * Math.cos(6.2832 * f / rate) * Math.exp(-1 / (len * rate)), d:-Math.exp(-2 / (len * rate)), g:g * Math.sin(6.2832 * f / rate), x:0, y:0}));
      let was = 0; for (let i = 0; i < n; i++) { const h = hit(i / rate, i), v = h - was; was = h; let sum = 0; for (const q of s) { const z = v * q.g + q.c * q.x + q.d * q.y; q.y = q.x; q.x = z; sum += z; } out[i] = sum * Math.min(1, (n - i) / rate / .08); }
    },
    creak(rate, out, n) { let next = 0; MAKE.ring(rate, out, n, [[310, .018, 1], [545, .012, .7], [1130, .006, .5]], t => { if (t < next || t > 1.55) return 0; const k = t / 1.55; next = t + (.021 - .012 * Math.sin(k * 3.1) + .004 * Math.random()); return Math.sin(k * 3.1415) ** 1.5 * (.5 + .5 * Math.random()); }); },
    wire(rate, out, n) { let next = 0; MAKE.ring(rate, out, n, [[1720, .030, .8], [2590, .022, .6], [4130, .012, .3]], t => { if (t < next || t > .5) return 0; const k = t / .5; next = t + .0062 - .0022 * k + .0008 * Math.random(); return Math.sin(k * 3.1415) ** 2 * (.6 + .4 * Math.random()); }); },
    twig(rate, out, n) { const at = [[0, 1], [.045, .5], [.19, .3]]; MAKE.ring(rate, out, n, [[720, .010, 1], [1480, .007, .8], [2900, .004, .6]], t => at.reduce((v, [b, g]) => v + (t >= b && t < b + .012 ? (Math.random() * 2 - 1) * g * (1 - (t - b) / .012) : 0), 0)); },
    paper(rate, out, n) { let a = 0, b = 0; for (let i = 0; i < n; i++) { const t = i / rate, x = Math.random() * 2 - 1; a += (x - a) * .5; b += (a - b) * .12; out[i] = (a - b) * Math.sin(Math.min(1, t / 1.3) * 3.1415) ** 1.4 * (.25 + .75 * Math.max(0, Math.sin(6.2832 * (9 * t + 3.5 * t * t))) ** 3); } },
    owl(rate, out, n) {
      let turn = 0, a = 0; const calls = [[0, .62, 1], [2.1, .16, .55], [2.42, 1.15, 1]];
      for (let i = 0; i < n; i++) { const t = i / rate; let v = 0; for (const [b, len, g] of calls) { const k = (t - b) / len; if (k > 0 && k < 1) { const shake = len > 1 ? Math.sin(6.2832 * 6.8 * t) : 0; turn += 6.2832 * (395 + 34 * Math.sin(k * 3.1) - 22 * k + 7 * shake) / rate; a += ((Math.random() * 2 - 1) - a) * .08; v = g * Math.sin(k * 3.1415) ** .7 * (1 + .30 * shake) * (Math.sin(turn) + .10 * Math.sin(2 * turn) + .10 * a); } } out[i] = v; }
    },
  };
  // length in seconds, loudest sample, distance in the room
  const KIND = {air:[11, .5, 0], hum:[8, .5, 0], creak:[1.7, .32, .5], wire:[.7, .10, .35], twig:[.4, .42, .9], paper:[1.4, .10, .2], owl:[3.7, .16, 1.6]};
  function listen(on) {                                                                            // one screen is enough to be heard
    on = on && cfg.sound && cfg.volume > 0;
    if (on === wanted) return;
    wanted = on;
    if (!on) { leader = false; letGo?.(); letGo = null; hush(); return; }
    if (!navigator.locks) { leader = true; return; }
    navigator.locks.request('arkuzo-dead-oak', () => wanted ? new Promise(done => { leader = true; letGo = done; }) : null).catch(() => { leader = wanted; });
  }
  function hush() {
    if (!bed) return;
    const b = bed; bed = null;
    b.out.gain.cancelScheduledValues(0); b.out.gain.setTargetAtTime(0, ear.currentTime, .05);
    setTimeout(() => { b.loops.forEach(l => l.stop()); b.out.disconnect(); if (!bed) ear.suspend(); }, 350);
  }
  async function make() {                                                                          // a little at a time, so no picture is late
    const rate = ear.sampleRate, done = {};
    for (const name in KIND) {
      const [len, top] = KIND[name], n = Math.round(len * rate), b = ear.createBuffer(name === 'air' ? 2 : 1, n, rate);
      for (let c = 0; c < b.numberOfChannels; c++) {
        await new Promise(go => setTimeout(go, 30));
        const d = b.getChannelData(c); MAKE[name](rate, d, n); let most = 1e-6; for (let i = 0; i < n; i++) most = Math.max(most, Math.abs(d[i])); for (let i = 0; i < n; i++) d[i] *= top / most;
      }
      done[name] = b;
    }
    const n = Math.round(rate * 1.9), b = done.room = ear.createBuffer(2, n, rate);
    for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); let soft = 0; for (let i = 0; i < n; i++) { const t = i / rate; soft += ((Math.random() * 2 - 1) - soft) * (.38 - .14 * t); d[i] = soft * .030 * Math.min(1, t / .02) * Math.exp(-t * 3.2); } }
    return done;
  }
  function wake() {
    ear ||= new AudioContext({latencyHint:'playback'});
    if (!sounds) { sounds = make().then(v => { sounds = v; }, () => {}); return; }
    if (sounds.then) return;
    const out = ear.createGain(), wind = ear.createGain(), tone = ear.createBiquadFilter(), hum = ear.createGain(), room = ear.createConvolver(), loops = [];
    const loop = (b, to) => { const l = ear.createBufferSource(); l.buffer = b; l.loop = true; l.connect(to); l.start(0, Math.random() * b.duration); loops.push(l); };
    tone.type = 'lowpass'; tone.frequency.value = 500; wind.gain.value = hum.gain.value = 0; room.normalize = false; room.buffer = sounds.room;
    loop(sounds.air, tone); loop(sounds.hum, hum); tone.connect(wind).connect(out); hum.connect(out); out.connect(ear.destination);
    out.gain.value = 0; out.gain.setTargetAtTime((cfg.volume / 100) ** 1.6 * 1.6, ear.currentTime, .8);
    bed = {out, wind, tone, hum, room, loops, next:0}; ear.resume();
  }
  function play(name, much, pan) {
    const l = ear.createBufferSource(), g = ear.createGain(), side = ear.createStereoPanner(), far = ear.createGain();
    l.buffer = sounds[name]; l.playbackRate.value = .92 + .16 * Math.random(); g.gain.value = much; far.gain.value = KIND[name][2]; side.pan.value = Math.max(-.8, Math.min(.8, pan));
    l.connect(g).connect(side).connect(bed.out); side.connect(far).connect(bed.room); l.start();
    const b = bed, n = b.ring = (b.ring || 0) + 1; b.room.connect(b.out);                              // the echo only works while there is something to echo
    l.onended = () => { side.disconnect(); far.disconnect(); setTimeout(() => { if (b.ring === n) b.room.disconnect(); }, 2200); };
  }
  function noises(s, now) {
    if (!leader) return;
    if (!bed) return wake();
    const left = 1 - .93 * smooth(.25, 1, s.near), w = cfg.wind / 100, at = ear.currentTime;
    if (now > bed.next || now < bed.next - 1) {
      bed.next = now + .25; bed.wind.gain.setTargetAtTime((.10 + .62 * w * s.gust) * left, at, .5); bed.tone.frequency.setTargetAtTime(260 + 1500 * w * s.gust * left, at, .5);
      bed.hum.gain.setTargetAtTime(.06 * smooth(.4, 1, s.near) * s.there, at, .7);
    }
    const slot = Math.floor((now - origin) / 13), late = (now - origin) - slot * 13 - 9 * dice(slot, 3), what = dice(slot, 1), name = slot + '';
    if (s.y && s.change > .5 && s.change < 1.1 && heard !== 'step' + s.i) { heard = 'step' + s.i; play('twig', .35 + .5 * s.near, (s.x - mx) / vw * 1.4); }
    else if (late > 0 && late < .6 && heard !== name && s.change > 2) {
      heard = name; const much = (.35 + .65 * dice(slot, 5)) * Math.max(.12, left);
      if (what < .36) play('creak', much * (.4 + .6 * w), -.25); else if (what < .60) play('wire', much * (.3 + .7 * w), -.1); else if (what < .72) play('paper', much * (.3 + .7 * w), -.3); else if (what < .86 && s.near < .4) play('owl', much, .65);
    }
  }

  let vw = WIDE, vh = 1, mx = MX, my = .5, eye = [0, 0, EYE], swing = null, power = 1;
  function use(p, now) {
    const u = p.u; gl.useProgram(p.id);
    gl.uniform2f(u.view, vw, vh); gl.uniform2f(u.mid, mx, my); gl.uniform3f(u.eye, ...eye); gl.uniform4f(u.lamp, ...swing.at, power);
    if (u.turn) gl.uniformMatrix3fv(u.turn, false, swing.m); if (u.hook) gl.uniform3f(u.hook, ...HOOK); if (u.t) gl.uniform1f(u.t, now % 4096);
    if (u.air) gl.uniform4f(u.air, now * .0061 % 1, now * .0023 % 1, .25 + cfg.wind / 100 * 1.2, cfg.fog / 40);
    return u;
  }
  function draw() {
    const shape = canvas.width / canvas.height, now = time, clock = now - Math.floor(now / 4096) * 4096;
    vw = Math.min(WIDE, shape); vh = Math.min(1, WIDE / shape); mx = Math.max(vw / 2, Math.min(WIDE - vw / 2, MX - .10 * Math.min(1, (WIDE - vw) * 2))); my = .5 + (1 - vh) * .06;
    const s = story(now); swing = hang(clock, s); eye = [.045 * hum(clock, .17, .29), 0, EYE + .012 * hum(clock, .23, .41)];
    power = s.on * (1 + .055 * hum(clock, 5.3, 8.1, 13.7) + .05 * hum(clock, 1.1, 2.3));
    gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthMask(true);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.viewport(0, 0, SHADOW, SHADOW); gl.clear(gl.DEPTH_BUFFER_BIT); use(cast, now); gl.bindVertexArray(mesh.coarse.vao); gl.drawElements(gl.TRIANGLES, mesh.coarse.n, gl.UNSIGNED_SHORT, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, canvas.width, canvas.height); gl.clear(gl.DEPTH_BUFFER_BIT);
    use(iron, now); gl.bindVertexArray(mesh.iron.vao); gl.drawElements(gl.TRIANGLES, mesh.iron.n, gl.UNSIGNED_SHORT, 0);
    gl.bindVertexArray(bare); use(wire, now); gl.drawArrays(gl.TRIANGLES, 0, 288);
    use(oak, now); gl.bindVertexArray(mesh.oak.vao); gl.drawElements(gl.TRIANGLES, mesh.oak.n, gl.UNSIGNED_SHORT, 0);
    gl.bindVertexArray(bare); gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    let u = use(page, now); gl.uniform4fv(u.place, SPOT.flatMap(([a], k) => [...a, k < s.pages ? 1 : 0])); gl.uniform3fv(u.set, SPOT.flatMap(([, b, c]) => [...b, c])); gl.drawArraysInstanced(gl.TRIANGLES, 0, 480, 4);
    if (s.y) {
      const M = BODY, slim = vw < 1.4, pose = slim && s.pose < 3 ? 0 : s.pose, calm = s.since / s.part, side = s.side || 1, x = ((slim ? s.slim : s.x) - MX) * s.y / F + (pose === 1 ? .56 * (1 - smooth(.06, .60, calm)) : 0); u = use(man, now);
      gl.uniform4f(u.spot, x, s.y, 0, side); gl.uniform4f(u.box, ...M.box); gl.uniform4f(u.joint, ...M.neck[pose], .10, .60); gl.uniform1i(u.him, pose === 3 ? 12 : 10); gl.uniform1i(u.himLit, pose === 3 ? 13 : 11); gl.uniform3f(u.cell, pose % 3, pose === 3 ? 1 : 3, s.y > NEAR ? 15.3 : 7.3); gl.uniform2f(u.px, M.box[0] / M.box[1], s.there);
      gl.uniform4f(u.pose, .012 * hum(clock, .13, .31) + .10 * smooth(.3, .95, calm) * (pose === 1 || pose === 2 ? 1 : -1), Math.sin(clock * .9), s.seen, s.y > NEAR ? 1 : 0); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    use(blade, now); gl.bindVertexArray(tufts); gl.drawArraysInstanced(gl.TRIANGLES, 0, 18, GRASS); gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    gl.bindVertexArray(bare); gl.depthFunc(gl.LEQUAL); use(back, now); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.depthMask(false); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    u = use(flame, now); gl.uniform3f(u.lean, swing.lean, 0, .35 + .65 * Math.min(1, s.on)); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    use(glass, now); gl.drawArrays(gl.TRIANGLES, 0, 28 * 10 * 6);
    gl.disable(gl.DEPTH_TEST); gl.blendFunc(gl.ONE, gl.ONE); use(depth, now); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND); return s;
  }

  function stop() { clearTimeout(timer); cancelAnimationFrame(frame); timer = frame = deadline = 0; }
  function schedule() { timer = 0; if (ready && !paused && !document.hidden) frame = requestAnimationFrame(animate); }
  function animate(at) {
    frame = 0;
    if (paused || document.hidden || !ready) return;
    const before = time; time = Date.now() / 1000;
    if (rested && before) { const a = story(before), b = story(time); if (a.i !== b.i || a.round !== b.round) woke = time; }
    rested = false; noises(draw(), time);
    deadline = Math.max(at, (deadline || at) + 1000 / (idle ? Math.min(24, cfg.fps) : cfg.fps));
    timer = setTimeout(schedule, Math.max(0, deadline - performance.now() - 4));
  }
  function restart() { stop(); rested = true; listen(ready && !paused && !document.hidden); schedule(); }
  function option({id, value}) {
    if (id === 'sound') cfg.sound = value === true || value === 'true' || value === 1;
    else if (Object.hasOwn(RANGE, id) && value !== '' && value !== null && Number.isFinite(+value)) cfg[id] = Math.max(RANGE[id][0], Math.min(RANGE[id][1], +value));
    else return;
    listen(ready && !paused && !document.hidden); if (bed && id === 'volume') bed.out.gain.setTargetAtTime((cfg.volume / 100) ** 1.6 * 1.6, ear.currentTime, .1);
    if (ready && paused && !gl.isContextLost()) draw();
  }
  if (window.octos?.UserOptions) {
    const settings = new octos.UserOptions();
    settings.on('load', option); settings.on('change', o => { const was = cfg.approach; option(o); if (cfg.approach !== was) origin = Date.now() / 1000 - 6; });
  }
  window.arkuzo?.onPause(v => { paused = v; restart(); });
  window.arkuzo?.onIdle(v => { idle = v; });
  document.addEventListener('visibilitychange', restart);
  // All screens share one approach. A page that starts later takes it over out of the dark.
  const mates = new BroadcastChannel('arkuzo-dead-oak');
  mates.onmessage = ({data}) => {
    if (data === 'when') { if (origin !== null) mates.postMessage(origin); }
    else if (origin === null) { origin = data; joined = true; }
    else if (data < origin) { if (origin - data > 1) woke = Date.now() / 1000; origin = data; }
  };
  mates.postMessage('when');
  if (!gl) return fallback();

  const screen = () => [innerWidth, innerHeight].map(v => Math.max(2, Math.round(v * devicePixelRatio)));
  async function init() {
    const born = ++epoch;
    try {
      [canvas.width, canvas.height] = screen(); mesh = {};
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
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
      const map = texture(9); gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT16, SHADOW, SHADOW, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_SHORT, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
      target = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, map, 0); gl.drawBuffers([gl.NONE]); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      back = program(vert, backF, UNITS); oak = program(oakV, oakF, UNITS); cast = program(castV, castF, UNITS); iron = program(ironV, ironF, UNITS); glass = program(glassV, glassF, UNITS);
      flame = program(flameV, flameF, UNITS); depth = program(vert, haloF, UNITS); blade = program(bladeV, bladeF, UNITS); wire = program(wireV, wireF, UNITS); page = program(pageV, pageF, UNITS); man = program(manV, manF, UNITS);
      bare = gl.createVertexArray(); sow();
      await models(); for (const name in FILES) { if (born !== epoch) return; await load(name); }                                 // one after the other: less memory at once
      if (born !== epoch || gl.isContextLost()) return;
      [canvas.width, canvas.height] = screen();
      time = Date.now() / 1000; if (origin === null) { origin = time - 6; mates.postMessage(origin); } else if (joined) woke = time;
      joined = false;
      draw(); ready = true;
      canvas.style.visibility = 'visible'; document.body.style.backgroundImage = 'none';
      restart();
    } catch (error) { if (born === epoch) { ready = false; fallback(); console.error(error); } }
  }
  addEventListener('resize', () => { if (ready) { [canvas.width, canvas.height] = screen(); draw(); } });
  canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); epoch++; ready = false; stop(); listen(false); fallback(); });
  canvas.addEventListener('webglcontextrestored', init);
  init();
})();
