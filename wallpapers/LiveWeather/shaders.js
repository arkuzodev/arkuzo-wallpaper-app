/* Live Weather: all GPU programs. World: metres, x right, y into the picture, z up. The camera floats above a sea of clouds. */
(() => {
  const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler3D;
const float EYE = 2050., SP = -.1478, CP = .98902, TX = .70021, TY = .39387;
uniform float uTime; uniform vec2 uWind, uRun, uSize; uniform vec4 uCrop;
vec3 ray(vec2 uv){ vec2 p=(uv*2.-1.)*vec2(TX,TY); return vec3(p.x, CP-p.y*SP, SP+p.y*CP); }            // forward part is 1
vec2 project(vec3 d){ float f=max(d.y*CP+d.z*SP,.001); return vec2(d.x/TX, (d.z*CP-d.y*SP)/TY)/f*.5+.5; }
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 hash2(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
float far(float a){ return 3.*exp2(a*12.4); }
const float MOON=.0150; const vec3 MILKC=vec3(.27387,.95510,.11320), MILKT=vec3(-.73523,.13203,.66483), MILKN=vec3(.62001,-.26531,.73836);      // the Milky Way: a point in it, along it, across it
`;
  const QUAD = `#version 300 es
out vec2 v; void main(){ v=vec2(gl_VertexID==1?2.:0.,gl_VertexID==2?2.:0.); gl_Position=vec4(v*2.-1.,0,1); }`;
  const NOISE3 = `#version 300 es
precision highp float; in vec2 v; out vec4 o; uniform float uZ;
vec3 h3(vec3 p,float n){ p=mod(p,n); p=vec3(dot(p,vec3(127.1,311.7,74.7)),dot(p,vec3(269.5,183.3,246.1)),dot(p,vec3(113.5,271.9,124.6))); return fract(sin(p)*43758.5453); }
float cell(vec3 p,float n){ p*=n; vec3 i=floor(p),f=p-i; float m=1.; for(int x=-1;x<2;x++)for(int y=-1;y<2;y++)for(int z=-1;z<2;z++){ vec3 g=vec3(x,y,z),q=g+h3(i+g,n)-f; m=min(m,dot(q,q)); } return 1.-sqrt(m); }
float grad(vec3 p,float n){ p*=n; vec3 i=floor(p),f=p-i,u=f*f*f*(f*(f*6.-15.)+10.); float r=0.; for(int k=0;k<8;k++){ vec3 g=vec3(k&1,(k>>1)&1,k>>2),w=mix(1.-u,u,g); r+=w.x*w.y*w.z*dot(h3(i+g,n)*2.-1.,f-g); } return r; }
void main(){ vec3 p=vec3(v,uZ); float s=0.,a=.5; for(float n=4.;n<33.;n*=2.){ s+=a*grad(p,n); a*=.52; } s=clamp(.5+s*1.15,0.,1.);
  float w=cell(p,4.)*.6+cell(p,8.)*.28+cell(p,16.)*.12; float shape=clamp((s-(w-1.)*-.62)/(1.-.62*(1.-w))*.55+w*.45,0.,1.);
  o=vec4(shape, cell(p,8.)*.55+cell(p,16.)*.3+cell(p,32.)*.15, 0,1); }`;
  const NOISE2 = `#version 300 es
precision highp float; in vec2 v; out vec4 o;
float h(vec2 p,float n,float s){ p=mod(p,n)+s; vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float n2(vec2 p,float n,float s){ p*=n; vec2 i=floor(p),f=p-i; f=f*f*f*(f*(f*6.-15.)+10.); return mix(mix(h(i,n,s),h(i+vec2(1,0),n,s),f.x),mix(h(i+vec2(0,1),n,s),h(i+1.,n,s),f.x),f.y); }
float fbm(vec2 p,float s){ float r=0.,a=.5; for(float n=4.;n<130.;n*=2.){ r+=a*n2(p,n,s); a*=.5; } return r; }
float wave(vec2 p){ float r=0.,a=1.; for(float n=6.;n<100.;n*=2.){ r+=a*(1.-abs(n2(p,n,31.)*2.-1.)); a*=.42; } return r; }
void main(){ float e=1./512.; o=vec4(fbm(v,3.),fbm(v,57.),.5+(wave(v+vec2(e,0))-wave(v-vec2(e,0)))*1.7,.5+(wave(v+vec2(0,e))-wave(v-vec2(0,e)))*1.7); }`;

  // ---- a sea of clouds with towers, and a dark layer above it. One pixel of every 4 x 4 block per frame.
  // data: r sun, g sky, b inner light, a what shines through.  depth: distance of the visible cloud in kilometres
  const CLOUD = HEAD + `layout(location=0) out vec4 o; layout(location=1) out vec4 z; uniform sampler3D uVol; uniform sampler2D uN; uniform vec2 uCell,uBig,uDrift; uniform vec3 uSunDir; uniform vec4 uSea; uniform vec3 uDeck; uniform float uMorph,uTurn;
float crest(vec2 p){ float a=texture(uN,p/26000.).r, b=texture(uN,p/11500.+.37).g; return uSea.y+(a-.47)*uSea.z*3.2+smoothstep(.50,.78,b)*uSea.w; }
// Billows push the surface itself in and out. They only take away, so the plain shape with "more" on top always holds the finished one.
float gap;                                  // set by dens: how far the next cloud is at least, in metres
float layer=1.;                             // how much of the closed upper layer counts
float soft=0.;                              // widens the edge for the long steps towards the sun: one look then stands for the whole step, hard edges would leave bands in the shadow
float dens(vec3 p,float H,bool fine,float more){
  float d=0.; gap=600.; vec3 q=vec3(p.xy,p.z*1.15);
  if(p.z<H+520.+soft*1000.){
    float h=(p.z-H)/620.; float s=texture(uVol,q/4300.+uMorph).r*.68+texture(uVol,q/1750.+.31-uMorph).r*.32+more-mix(.62,.18,uSea.x)-max(h,-.30)*.62;
    if(fine&&s>0.&&s<.62) s-=(1.-texture(uVol,q/1700.+.11).g)*.27+(1.-texture(uVol,q/610.-uMorph).g)*.15+(1.-texture(uVol,q/190.+.4).g)*.06;
    d=clamp((s+soft)/(.10+2.*soft),0.,1.)*smoothstep(120.,420.,p.z); gap=max(-s,0.)*420.;
  } else gap=(p.z-H-520.)*.55;
  if(uDeck.x>.02&&p.z<=uDeck.y) gap=min(gap,uDeck.y-p.z+20.);
  if(uDeck.x>.02&&p.z>uDeck.y){ float h=(p.z-uDeck.y)/uDeck.z; if(h<1.){ float s=texture(uVol,q/6900.+.5+uMorph).r*.7+texture(uVol,q/1900.).r*.3; float g=s-mix(.80,.16,uDeck.x)+h*.10, k=clamp((g+soft)/(.24+2.*soft),0.,1.)*smoothstep(0.,.16,h)*smoothstep(1.,.7,h); if(fine&&k>0.){ float e=texture(uVol,q/820.+.2).g*.6+texture(uVol,q/290.).g*.4; k=clamp((k-(1.-e)*mix(.55,.15,k))/.62,0.,1.); } d=max(d,k*.8*layer); gap=min(gap,max(-g,0.)*700.); } }
  return d;
}
void main(){
  vec2 px=floor(gl_FragCoord.xy)*4.+uCell+.5; vec3 d=normalize(ray(px/uBig)); float hi=uDeck.x>.02?uDeck.y+uDeck.z:uSea.y+uSea.z+uSea.w+700.;
  float t=20., end=27000.; if(d.z>0.) end=min(end,max(hi-EYE,0.)/d.z); else end=min(end,(EYE-100.)/-d.z);
  if(EYE>hi){ if(d.z>=0.){ o=vec4(0,0,0,1); z=vec4(60.); return; } t=max(t,(EYE-hi)/-d.z); }
  // the shape of the clouds says how far the ray may jump, short steps begin right before one
  float jit=fract(52.9829189*fract(dot(px,vec2(.06711056,.00583715)))+uTurn), T=1.,S=0.,A=0.,B=0.,dd=0.,dw=0.; t+=jit*max(42.,t*.021);
  for(int i=0;i<320&&t<end;i++){
    float dt=max(42.,t*.021); vec3 p=vec3(0,0,EYE)+d*t; p.xy-=uDrift; float H=crest(p.xy), k=dens(p,H,true,.21);
    if(k<=.006){ t+=clamp(gap,dt*.34,dt*3.); continue; }
    dt*=mix(.9,.32,T);
    if(k>.006){
      float ext=k*.0135, a=1.-exp(-ext*dt), od=0., s=55.; vec3 q=p; layer=uDeck.x>.02?smoothstep(uDeck.y-250.,uDeck.y+350.,p.z):1.;      // the shade of the closed layer is in the light already, only the layer itself counts it
      for(int j=0;j<5;j++){ q+=uSunDir*s; soft=s*.0003; od+=dens(q,crest(q.xy),j<1,j<1?.21:0.)*s; s*=1.9; } soft=0.; layer=1.;
      od*=.0105; float up=clamp((p.z-H+900.)/1300.,0.,1.); if(p.z>uDeck.y) up=.25+.5*(p.z-uDeck.y)/uDeck.z;
      S+=T*a*(exp(-od)*.62+exp(-od*.24)*.27+exp(-od*.05)*.11)*mix(1.,1.-exp(-(ext*270.+.10)*2.),.75); A+=T*a*mix(.16,1.,up*up*(3.-2.*up))*mix(1.,.62,k); B+=T*a*mix(1.,.45,k)*(1.-exp(-(ext*190.+.25)*2.)); dd+=T*a*t; dw+=T*a; T*=1.-a;
      if(T<.012){ T=0.; break; }
    }
    t+=dt;
  }
  o=vec4(S,A,B,T); z=vec4(dw>.001?dd/dw*.001:60.);
}`;
  // Puts this frame's pixels into the full picture and carries the others along with the wind.
  // Edges move with the nearest cloud beside them, and the old picture is read with a sharp filter: a soft one would blur it a little more every frame.
  const MERGE = HEAD + `in vec2 v; layout(location=0) out vec4 o; layout(location=1) out vec4 z; uniform sampler2D uNew,uNewZ,uOld,uOldZ; uniform vec2 uCell,uBig,uMoved; uniform float uReset;
vec4 sharp(vec2 u){
  vec2 x=u*uBig, c=floor(x-.5)+.5, f=x-c, w0=f*(-.5+f*(1.-.5*f)), w1=1.+f*f*(-2.5+1.5*f), w2=f*(.5+f*(2.-1.5*f)), w3=f*f*(-.5+.5*f), w=w1+w2, m=(c+w2/w)/uBig, l=(c-1.)/uBig, r=(c+2.)/uBig;
  vec4 q=texture(uOld,m); float k=w.x*w.y; vec4 t=q*k; float n=k;
  k=w.x*w0.y; t+=texture(uOld,vec2(m.x,l.y))*k; n+=k; k=w0.x*w.y; t+=texture(uOld,vec2(l.x,m.y))*k; n+=k; k=w3.x*w.y; t+=texture(uOld,vec2(r.x,m.y))*k; n+=k; k=w.x*w3.y; t+=texture(uOld,vec2(m.x,r.y))*k; n+=k;
  ivec2 i=ivec2(c), e=ivec2(uBig)-1; vec4 A=texelFetch(uOld,clamp(i,ivec2(0),e),0),B=texelFetch(uOld,clamp(i+ivec2(1,0),ivec2(0),e),0),C=texelFetch(uOld,clamp(i+ivec2(0,1),ivec2(0),e),0),E=texelFetch(uOld,clamp(i+1,ivec2(0),e),0);
  return clamp(t/n,min(min(A,B),min(C,E)),max(max(A,B),max(C,E))); }
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy), c=p/4; vec4 n=texelFetch(uNew,c,0), nz=texelFetch(uNewZ,c,0);
  if(uReset>.5){ o=n; z=nz; return; } bool fresh=p-c*4==ivec2(uCell);
  vec2 e=2./uBig; float D=min(texture(uOldZ,v).r,40.); for(int i=0;i<4;i++) D=min(D,texture(uOldZ,v+e*(vec2(i&1,i>>1)*2.-1.)).r); if(fresh) D=min(D,nz.r);
  vec3 P=normalize(ray(v))*D*1000.; P.xy-=uMoved; vec2 u=project(P);
  if(u.x<0.||u.x>1.||u.y<0.||u.y>1.){ o=texture(uNew,v); z=texture(uNewZ,v); return; }
  o=sharp(u); z=texelFetch(uOldZ,ivec2(u*uBig),0); if(fresh){ o=mix(o,n,.30); z=mix(z,nz,.30); }         // every fresh look is averaged with the last ones: smooth without more steps
}`;
  const LIGHT = `
uniform vec3 uZen,uHor,uGlow,uSun,uAmb,uSunDir,uFogCol,uFlash,uGround; uniform vec4 uStrike; uniform float uHaze,uGrey,uRain,uSnowy;
vec3 heaven(vec3 d){ float e=max(d.z,0.), mu=max(dot(d,uSunDir),0.); vec3 c=mix(uHor,uZen,1.-exp(-e*6.5)); c=mix(c,mix(uHor,uGround,.75),smoothstep(0.,-.22,d.z)); return c+uGlow*(pow(mu,6.)*.20+pow(mu,60.)*.55)*(1.-.8*uGrey); }`;
  // Light that breaks past the clouds, smeared away from the sun.
  const RAYS = HEAD + `in vec2 v; out vec4 o; uniform sampler2D uA; uniform vec3 uSunDir;
void main(){ vec2 s=project(uSunDir); float r=0.,w=1.,n=0.; vec2 st=(s-v)/26.*.92; vec2 p=v+st*fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
  for(int i=0;i<26;i++){ vec2 q=clamp(p,.001,.999); float h=normalize(ray(q)).z; r+=texture(uA,q).a*smoothstep(-.10,.02,h)*w; n+=w; w*=.965; p+=st; } o=vec4(r/n); }`;
  // The moon with its real seas and today's phase; the band of the Milky Way with its dust; thin ice clouds far above everything.
  const SKY = `uniform float uStars,uClearSky,uVeil,uPhase; uniform sampler2D uN;
float sea(vec2 q,vec2 c,vec2 r,float a){ q-=c; q=vec2(q.x*cos(a)+q.y*sin(a),q.y*cos(a)-q.x*sin(a))/r; return smoothstep(1.25,.55,length(q)); }
vec4 moon(vec3 d){
  vec3 e=normalize(vec3(uSunDir.y,-uSunDir.x,0.)), u=cross(e,uSunDir); vec2 q=vec2(dot(d,e),dot(d,u))/MOON; float r=length(q); if(r>1.06||d.y<0.) return vec4(0.);
  q=mat2(.940,-.342,.342,.940)*q; vec3 n=vec3(q,sqrt(max(0.,1.-r*r))); float a=6.28318*uPhase, lit=smoothstep(-.02,.22,dot(n,vec3(sin(a),0.,-cos(a))));
  vec2 w=q+(texture(uN,q*.21+.3).rg-.47)*.34; float m=0.;                                       // Imbrium, Serenitatis, Tranquillitatis, Crisium, Fecunditatis, Nectaris, Nubium, Humorum, Procellarum, Frigoris
  m=max(m,sea(w,vec2(-.26,.52),vec2(.33,.29),0.)); m=max(m,sea(w,vec2(.27,.44),vec2(.21,.19),0.)); m=max(m,sea(w,vec2(.44,.14),vec2(.27,.20),-.4)); m=max(m,sea(w,vec2(.80,.29),vec2(.10,.13),0.)); m=max(m,sea(w,vec2(.70,-.08),vec2(.13,.24),.2)); m=max(m,sea(w,vec2(.50,-.25),vec2(.11,.11),0.));
  m=max(m,sea(w,vec2(-.18,-.33),vec2(.25,.22),0.)); m=max(m,sea(w,vec2(-.58,-.40),vec2(.13,.13),0.)); m=max(m,sea(w,vec2(-.62,.12),vec2(.24,.50),.15)); m=max(m,.6*sea(w,vec2(0.,.84),vec2(.55,.07),0.));
  vec2 y=q-vec2(-.13,-.70); float ty=length(y), rays=exp(-ty*2.6)*(.5+.5*sin(atan(y.y,y.x)*9.+texture(uN,q*.3).r*9.));
  float al=.98-.74*m*(.8+.5*texture(uN,q*.55).g)+(texture(uN,q*.9+.1).r-.47)*.42*(1.-.5*m)+.16*rays+.25*smoothstep(.07,.03,ty);
  return vec4(vec3(1.,.965,.90)*al*(.86+.14*n.z)*(lit*1.15+.012),smoothstep(1.03,.97,r)); }
vec3 milky(vec3 d){
  float x=dot(d,MILKT), y=dot(d,MILKN); if(abs(y)>.34) return vec3(0.); float a=texture(uN,vec2(x,y)*.9+.13).r, b=texture(uN,vec2(x,y)*2.7+.41).g, c=texture(uN,vec2(x*4.4,y*7.6)+.77).r;
  float w=y+(a-.47)*.10, core=exp(-(x+.10)*(x+.10)*9.), g=exp(-w*w*(210.-95.*core))*(.45+.95*core)*(.45+1.15*b)+exp(-y*y*34.)*.20;
  float rift=exp(-pow((w-.012-(b-.47)*.085)*(30.-9.*core),2.))*smoothstep(.36,.60,a*.55+c*.45+.05*core); g*=1.-.86*rift; g*=.72+.6*c;
  return mix(vec3(.50,.67,1.),vec3(1.,.78,.54),core*.8)*g; }
float veil(vec3 d){
  vec2 p=d.xy/(max(d.z,0.)+.11); p=vec2(p.x*.80+p.y*.6,p.y*.80-p.x*.6)*.085+uRun*.00035; vec2 b=(texture(uN,p*1.3+.2).rg-.47);
  float s=texture(uN,p*.62+b*.10).r, f=texture(uN,vec2(p.x*1.5,p.y*4.6)+b*.55+.3).g, h=texture(uN,vec2(p.x*5.,p.y*13.)+b*1.3).r; return smoothstep(.40,.72,s)*smoothstep(.26,.78,f*.72+h*.28)*smoothstep(.0,.07,d.z); }
`;
  const MAIN = HEAD + LIGHT + `in vec2 v; out vec4 o; uniform sampler2D uA,uZ,uRays; uniform float uExpo,uDisc,uShafts;` + SKY + `
void main(){
  vec2 uv=uCrop.xy+v*uCrop.zw; vec3 d=normalize(ray(uv)); vec4 k=texture(uA,uv); float D=texture(uZ,uv).r*1000., mu=max(dot(d,uSunDir),0.); vec3 P=vec3(0,0,EYE)+d*D;
  vec3 sky=heaven(d);
  if(k.a>.01&&d.z>-.03){
    float day=1.-uStars, dsc=smoothstep(.99988,.99994,mu); sky+=uSun*uDisc*(dsc*20.+pow(mu,1800.)*2.2)*day;
    if(uStars>.01){
      sky+=milky(d)*.090*uStars*uClearSky*smoothstep(-.01,.13,d.z); sky+=vec3(.0042,.0082,.0056)*uStars*exp(-pow((d.z-.045)*17.,2.))*(.6+.8*texture(uN,vec2(d.x*.5,d.z*1.4)).r);      // faint green air glow above the horizon
      sky+=uSun*uDisc*uStars*(pow(mu,5200.)*.42+pow(mu,420.)*.13);
    }
    if(uVeil>.01){ float c=veil(d)*uVeil; sky=mix(sky,sky*.55+uSun*(.16+.10*day+.5*pow(mu,9.)+1.1*pow(mu,160.)*uStars)+uAmb*(.35+.35*day),c*.62); }
    if(uStars>.01){ vec4 m=moon(d); sky+=m.rgb*m.a*.60*uDisc*uStars; }                                    // the dark part is as bright as the sky in front of it
  }
  // silver edges towards the sun, soft bodies elsewhere
  float ph=.50+.42*pow(mu,3.)+1.9*pow(mu,22.)+.10*pow(max(-dot(d,uSunDir),0.),2.);
  vec3 cl=uSun*k.r*ph+uAmb*mix(k.g,k.g*k.g*(1.+.35*uGrey),.45+.45*uGrey);
  // lightning sits at a real place: clouds close to it glow from inside
  vec3 L=P-uStrike.xyz; float r=length(L*vec3(1,1,.8)); cl+=uFlash*k.b*(exp(-r/700.)*4.2+exp(-r/2600.)*1.1+.05)*uStrike.w;
  float a=1.-exp(-D*(.000030+.00016*uHaze)-pow(D*.000042,3.)); vec3 air=mix(uHor,uFogCol,.35+.5*uGrey)+uGlow*pow(mu,10.)*.28*(1.-uGrey);
  cl=mix(cl,air*(1.-k.a),a); sky=mix(sky,air,uGrey*smoothstep(.40,.12,d.z)); vec3 x=sky*k.a+cl;      // under a closed sky the gaps far away are full of haze too
  x=mix(x,air,smoothstep(.09,.0,abs(d.z+.006))*(.20+.45*uHaze)*smoothstep(7000.,20000.,D+k.a*20000.));
  // rain and snow hanging from the upper layer, sheet behind sheet, hidden by nearer towers
  float fall=max(uRain,uSnowy*.8); if(fall>.02) for(int i=2;i>=0;i--){ float R=i==0?2100.:i==1?3900.:6800., h=EYE+d.z/max(d.y,.1)*R, c0=d.x/max(d.y,.1)*R; float lean=(h-1500.)*uWind.x*.10; vec2 q=vec2((c0+lean-uRun.x*9.)/5200.+float(i)*.37,.17+float(i)*.31);
    float col=texture(uN,q).r, fine=texture(uN,vec2(q.x*9.,h*.00007+uTime*.004+float(i))).g; float m=smoothstep(.45,.66,col)*(.55+.9*fine)*smoothstep(700.,1700.,h)*smoothstep(2760.,2440.,h)*smoothstep(-300.,500.,mix(R*1.2,D,1.-k.a)-R);
    vec3 S=vec3(c0,R,h)-uStrike.xyz; x=mix(x,uFogCol*(.62+.18*float(i))+uFlash*exp(-length(S)/1700.)*.55*uStrike.w,min(m*fall*.62,.85)); }
  if(uShafts>.01){ float g=texture(uRays,uv).r; x+=uGlow*g*g*(.10+.75*pow(mu,5.))*uShafts*(1.-.5*k.a); }
  x+=uFlash*.012;
  x*=uExpo*(1.-.38*dot(v-.5,v-.5)); x=(x*(2.51*x+.03))/(x*(2.43*x+.59)+.14); x=pow(clamp(x,0.,1.),vec3(1./2.2)); x=mix(x,x*x*(3.-2.*x),.35); x=max(mix(vec3(dot(x,vec3(.3,.6,.1))),x,1.12),0.); o=vec4(x+(hash(gl_FragCoord.xy+fract(uTime)*61.)-.5)/255.,1.);
}`;
  // ---- stars: many faint ones, few bright ones, crowded along the Milky Way; the air makes them flicker and redden near the horizon. The last one is a falling star
  const STAR = HEAD + `uniform float uGain,uDisc; uniform vec3 uSunDir; uniform vec4 uFall; uniform sampler2D uA,uN; uniform int uCount; out vec2 k; out vec3 col; flat out float line;
void main(){
  float i=float(gl_InstanceID), u=hash(vec2(i,17.3)); vec2 q=vec2(gl_VertexID&1,gl_VertexID>>1), h=hash2(vec2(i,3.7)), g=hash2(vec2(i,51.3)); k=q*2.-1.; line=0.; gl_Position=vec4(2,2,2,1); col=vec3(0); vec3 d;
  if(gl_InstanceID==uCount){ if(uFall.w<=0.) return; line=1.; vec2 a=uFall.xy, b=a+vec2(.105,-.062)*uFall.z, c=mix(a,b,q.y), n=normalize((b-a)*vec2(uSize.x/uCrop.z,uSize.y/uCrop.w)); n=vec2(-n.y,n.x)*k.x*1.8*uSize.y/1080./uSize*uCrop.zw; col=vec3(1.5,1.6,1.7)*uFall.w*texture(uA,c).a*uGain; gl_Position=vec4(((c+n)*2.-1.-(uCrop.xy*2.+uCrop.zw-1.))/uCrop.zw,0,1); return; }
  if(h.x<.46){ float r=sqrt(-2.*log(max(g.x,1e-4)))*cos(6.28318*g.y); d=normalize(MILKC+MILKT*(h.y*2.-1.)*.62+MILKN*r*.062); } else { float a=(g.x*2.-1.)*.70, e=g.y*.27; d=normalize(vec3(sin(a),cos(a),e)); }
  vec2 p=project(d); if(d.z<.006||p.x<0.||p.x>1.||p.y>1.) return;
  float f=min(.36*pow(max(u,.0004),-.76),13.), low=1.-smoothstep(0.,.17,d.z), mu=dot(d,uSunDir); if(uDisc>.3&&length(d-uSunDir)<MOON) return;
  float c=texture(uA,p).a, t=hash(vec2(i,71.)), tw=1.+(.10+.38*low)*sin(uTime*(2.+5.*g.y)+i)*sin(uTime*(1.3+3.*g.x)+i*2.7);
  vec3 tint=t<.20?vec3(.70,.82,1.):t<.62?vec3(.90,.95,1.):t<.86?vec3(1.,.95,.84):vec3(1.,.80,.60); tint=mix(tint,tint*vec3(1.,.80,.60),low*.7);
  float big=pow(f,.42), s=uSize.y/1080./uCrop.w*(1.05+.62*big); col=tint*min(1.6,.20*pow(f,.80))*c*c*tw*(1.-.78*low)*(1.-.6*pow(max(mu,0.),60.)*uDisc)*uGain;
  gl_Position=vec4((p*2.-1.-(uCrop.xy*2.+uCrop.zw-1.))/uCrop.zw+k*s*2./uSize,0,1);
}`;
  const STARF = HEAD + `in vec2 k; in vec3 col; flat in float line; out vec4 o; void main(){ float r=dot(k,k), a=line>.5?exp(-k.x*k.x*5.)*pow(.5-.5*k.y,2.2):exp(-r*7.)+.10*exp(-r*2.2)*max(0.,1.-r); o=vec4(col*a,0.); }`;
  // A bolt inside the scene: nearer clouds cover it.
  const BOLT = HEAD + `layout(location=0) in vec4 p; out vec2 k; out vec2 u; void main(){ k=p.zw; u=p.xy; gl_Position=vec4((p.xy*2.-1.-(uCrop.xy*2.+uCrop.zw-1.))/uCrop.zw,0,1); }`;
  const BOLTF = HEAD + `in vec2 k; in vec2 u; out vec4 o; uniform vec3 uCol; uniform float uFar; uniform sampler2D uA,uZ; void main(){ float a=abs(k.x), hid=mix(texture(uA,u).a,1.,smoothstep(-900.,500.,texture(uZ,u).r*1000.-uFar)); o=vec4(uCol*(smoothstep(.20,.05,a)*2.6+exp(-a*a*9.)*.34*(1.-a))*k.y*hid,0.); }`;

  // ---- drops and flakes: real positions around the camera, lit by sky, sun and lightning
  const BIT = HEAD + `uniform int uKind; uniform float uAmount; uniform sampler2D uN; uniform vec3 uAmb,uFlash,uSun,uFogCol,uSunDir; uniform vec4 uStrike; out vec2 k; out vec4 col; flat out float soft;
void main(){
  float i=float(gl_InstanceID); vec2 q=vec2(gl_VertexID&1,gl_VertexID>>1), h=hash2(vec2(i,3.1)), g=hash2(vec2(i,77.7)); k=q*2.-1.; soft=0.; gl_Position=vec4(2,2,2,1); col=vec4(0); if(hash(vec2(i,9.))>uAmount) return;
  bool rain=uKind==0; float d=rain?3.2*pow(34.,pow(h.x,.75)):1.8*pow(46.,pow(h.x,.62)), H=d*TY*2.5+1.6, sp=rain?8.6+g.x*1.8:.7+.5*g.x, w0=h.y*H+uTime*sp, z=SP*d+H*.5-mod(w0,H), n=floor(w0/H); vec2 r=hash2(vec2(i,n*1.7+5.)), wd=uWind*(rain?2.2:1.7);
  vec3 P=vec3((r.x*2.-1.)*TX*d*1.18,d,z); float fall=SP*d+H*.5-z; P.x+=(fall-H*.5)*wd.x/sp;
  float sheet=texture(uN,vec2(P.x*.010+n*.13,d*.012)-uRun*.03).r;                          // gusts: drops come in waves, not evenly
  if(!rain){ float t=uTime+g.y*40.; P.x+=sin(t*.9+g.x*6.)*.18+sin(t*2.1)*.05+(texture(uN,vec2(d*.03-uTime*.02,z*.05+uTime*.012)).r-.5)*2.4*length(uWind); P.z+=cos(t*1.3)*.06+(texture(uN,vec2(P.x*.04,uTime*.015)).g-.5)*.8*length(uWind); }
  vec2 u=project(P); float px=TY*d/uSize.y, a; vec2 ax=vec2(1,0), sz;
  if(rain){ float w=max(.0022,px*1.05), len=.16+.15*g.y; a=(min(1.,.0022/w)*.62+.05)*(.4+.6*g.y)*smoothstep(3.,8.,d); w*=1.+1.6*smoothstep(8.,3.2,d); ax=normalize(vec2(wd.x/sp,-1.)); sz=vec2(w,len); a*=smoothstep(.36,.60,sheet)*1.5; }
  else { float s=mix(.0055,.011,g.y*g.y), w=max(s,px*1.5); a=min(1.,s*s/(w*w)*2.4)*.90; soft=smoothstep(4.,1.8,d); w*=1.+soft*.7; a*=1.-soft*.6; sz=vec2(w); a*=smoothstep(.30,.55,sheet)*1.25; }
  vec2 e=rain?vec2(-ax.y,ax.x)*k.x*sz.x+ax*k.y*sz.y:k*sz, c=u*2.-1.+e/(d*vec2(TX,TY)); a*=mix(1.,.30,smoothstep(20.,90.,d))*smoothstep(0.,.08,.5-abs(fall/H-.5));
  float mu=max(dot(normalize(P),uSunDir),0.); vec3 L=(rain?uAmb*.75+uFogCol*.55:uAmb*1.0+uFogCol*.45)+uSun*(.06+.55*pow(mu,6.))+uFlash*uStrike.w*(.05+.32*exp(-abs(P.x/P.y-uStrike.x/uStrike.y)*2.2));
  col=vec4(L,min(a,1.)); gl_Position=vec4((c-(uCrop.xy*2.+uCrop.zw-1.))/uCrop.zw,0,1);
}`;
  const BITF = `#version 300 es
precision highp float; precision highp int; in vec2 k; in vec4 col; flat in float soft; out vec4 o; uniform float uExpo; uniform int uKind;
void main(){ float a; if(uKind==0){ a=(1.-k.x*k.x)*smoothstep(1.,-.2,k.y)*smoothstep(-1.,-.5,k.y); } else if(uKind==1){ float r=length(k); a=mix(smoothstep(1.,.15,r),smoothstep(1.,.45,r)*.9,soft); }
  a*=col.a; vec3 x=col.rgb*uExpo; x=(x*(2.51*x+.03))/(x*(2.43*x+.59)+.14); x=pow(clamp(x,0.,1.),vec3(1./2.2)); float n=(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)/255.; o=vec4(x*a+n*step(.0005,a),a+n*step(.0005,a)); }`;
  window.GLSL = {QUAD, NOISE3, NOISE2, CLOUD, MERGE, RAYS, MAIN, STAR, STARF, BOLT, BOLTF, BIT, BITF};
})();
