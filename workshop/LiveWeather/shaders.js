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
float dens(vec3 p,float H,bool fine){
  float d=0.; vec3 q=vec3(p.xy,p.z*1.15);
  if(p.z<H+520.){
    float h=(p.z-H)/620.; float s=texture(uVol,q/4300.+uMorph).r*.68+texture(uVol,q/1750.+.31-uMorph).r*.32;
    d=clamp((s-mix(.62,.18,uSea.x)-max(h,-.30)*.62)/.17,0.,1.)*smoothstep(120.,420.,p.z);
    if(fine&&d>0.){ float e=texture(uVol,q/760.+.11).g*.6+texture(uVol,q/265.-uMorph*3.).g*.4; d=clamp((d-(1.-e)*mix(.60,.24,d))/.72,0.,1.); }
  }
  if(uDeck.x>.02&&p.z>uDeck.y){ float h=(p.z-uDeck.y)/uDeck.z; if(h<1.){ float s=texture(uVol,q/6900.+.5+uMorph).r*.7+texture(uVol,q/1900.).r*.3; d=max(d,clamp((s-mix(.80,.16,uDeck.x)+h*.10)/.24,0.,1.)*smoothstep(0.,.16,h)*smoothstep(1.,.7,h)*.8); } }
  return d;
}
void main(){
  vec2 px=floor(gl_FragCoord.xy)*4.+uCell+.5; vec3 d=normalize(ray(px/uBig)); float hi=uDeck.x>.02?uDeck.y+uDeck.z:uSea.y+uSea.z+uSea.w+700.;
  float t=20., end=27000.; if(d.z>0.) end=min(end,max(hi-EYE,0.)/d.z); else end=min(end,(EYE-100.)/-d.z);
  if(EYE>hi){ if(d.z>=0.){ o=vec4(0,0,0,1); z=vec4(60.); return; } t=max(t,(EYE-hi)/-d.z); }
  float jit=fract(52.9829189*fract(dot(px,vec2(.06711056,.00583715)))+uTurn), T=1.,S=0.,A=0.,B=0.,dd=0.,dw=0.; bool in_=false; t+=jit*max(42.,t*.021);
  for(int i=0;i<132&&t<end;i++){
    float dt=max(42.,t*.021); vec3 p=vec3(0,0,EYE)+d*t; p.xy-=uDrift; float H=crest(p.xy);
    if(p.z>H+540.&&(uDeck.x<.02||p.z<uDeck.y)){ t+=max(dt*1.5,min((p.z-H-500.)*.55,dt*3.)); continue; }        // clear air: longer steps
    float k=dens(p,H,t<15000.);
    if(k>.006){
      float ext=k*.0088, a=1.-exp(-ext*dt), od=0., s=55.; vec3 q=p;
      for(int j=0;j<5;j++){ q+=uSunDir*s; od+=dens(q,crest(q.xy),j<1)*s; s*=1.9; }
      od*=.0088; float up=clamp((p.z-H+900.)/1300.,0.,1.); if(p.z>uDeck.y) up=.25+.5*(p.z-uDeck.y)/uDeck.z;
      S+=T*a*(exp(-od)*.62+exp(-od*.24)*.27+exp(-od*.05)*.11)*mix(1.,1.-exp(-(ext*420.+.10)*2.),.75); A+=T*a*mix(.16,1.,up*up*(3.-2.*up))*mix(1.,.62,k); B+=T*a*mix(1.,.35,k); dd+=T*a*t; dw+=T*a; T*=1.-a;
      if(T<.012){ T=0.; break; }
    }
    t+=dt;
  }
  o=vec4(S,A,B,T); z=vec4(dw>.001?dd/dw*.001:60.);
}`;
  // Puts this frame's pixels into the full picture and carries the others along with the wind.
  const MERGE = HEAD + `in vec2 v; layout(location=0) out vec4 o; layout(location=1) out vec4 z; uniform sampler2D uNew,uNewZ,uOld,uOldZ; uniform vec2 uCell,uBig,uMoved; uniform float uReset;
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy), c=p/4; vec4 n=texelFetch(uNew,c,0), nz=texelFetch(uNewZ,c,0);
  if(uReset>.5){ o=n; z=nz; return; } bool fresh=p-c*4==ivec2(uCell);
  float D=min(texture(uOldZ,v).r,40.); vec3 P=normalize(ray(v))*D*1000.; P.xy-=uMoved; vec2 u=project(P);
  if(fresh){ P=normalize(ray(v))*min(nz.r,40.)*1000.; P.xy-=uMoved; u=project(P); }
  if(u.x<0.||u.x>1.||u.y<0.||u.y>1.){ o=texture(uNew,v); z=texture(uNewZ,v); return; }
  o=texture(uOld,u); z=texture(uOldZ,u); if(fresh){ o=mix(o,n,.30); z=mix(z,nz,.30); }         // every fresh look is averaged with the last ones: smooth without more steps
}`;
  const LIGHT = `
uniform vec3 uZen,uHor,uGlow,uSun,uAmb,uSunDir,uFogCol,uFlash,uGround; uniform vec4 uStrike; uniform float uHaze,uGrey,uRain,uSnowy;
vec3 heaven(vec3 d){ float e=max(d.z,0.), mu=max(dot(d,uSunDir),0.); vec3 c=mix(uHor,uZen,1.-exp(-e*6.5)); c=mix(c,mix(uHor,uGround,.75),smoothstep(0.,-.22,d.z)); return c+uGlow*(pow(mu,6.)*.20+pow(mu,60.)*.55)*(1.-.8*uGrey); }`;
  // Light that breaks past the clouds, smeared away from the sun.
  const RAYS = HEAD + `in vec2 v; out vec4 o; uniform sampler2D uA; uniform vec3 uSunDir;
void main(){ vec2 s=project(uSunDir); float r=0.,w=1.,n=0.; vec2 st=(s-v)/26.*.92; vec2 p=v+st*fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
  for(int i=0;i<26;i++){ vec2 q=clamp(p,.001,.999); float h=normalize(ray(q)).z; r+=texture(uA,q).a*smoothstep(-.10,.02,h)*w; n+=w; w*=.965; p+=st; } o=vec4(r/n); }`;
  const MAIN = HEAD + LIGHT + `in vec2 v; out vec4 o; uniform sampler2D uA,uZ,uN,uRays; uniform float uStars,uExpo,uDisc,uShafts;
void main(){
  vec2 uv=uCrop.xy+v*uCrop.zw; vec3 d=normalize(ray(uv)); vec4 k=texture(uA,uv); float D=texture(uZ,uv).r*1000., mu=max(dot(d,uSunDir),0.); vec3 P=vec3(0,0,EYE)+d*D;
  vec3 sky=heaven(d);
  if(k.a>.01&&d.z>-.03){
    float dsc=smoothstep(.99988,.99994,mu); sky+=uSun*uDisc*(dsc*20.+pow(mu,1800.)*2.2);
    if(uStars>.01){ vec2 g=vec2(atan(d.x,d.y),d.z)*150., i=floor(g), h=hash2(i); float b=hash(i+7.), l=length(g-i-.2-.6*h); sky+=mix(vec3(.75,.85,1.),vec3(1.,.88,.75),h.x)*smoothstep(.055+.08*b*b*b,.0,l)*pow(b,22.)*3.6*(.75+.25*sin(uTime*(1.+3.*h.y)+b*40.))*uStars*(1.-dsc)*smoothstep(0.,.05,d.z); }
  }
  // silver edges towards the sun, soft bodies elsewhere
  float ph=.50+.42*pow(mu,3.)+1.9*pow(mu,22.)+.10*pow(max(-dot(d,uSunDir),0.),2.);
  vec3 cl=uSun*k.r*ph+uAmb*k.g;
  // lightning sits at a real place: clouds close to it glow from inside
  vec3 L=P-uStrike.xyz; float r=length(L*vec3(1,1,.8)); cl+=uFlash*k.b*(exp(-r/700.)*4.2+exp(-r/2600.)*1.1+.09)*uStrike.w;
  float a=1.-exp(-D*(.000030+.00016*uHaze)-pow(D*.000042,3.)); vec3 air=mix(uHor,uFogCol,.35+.5*uGrey)+uGlow*pow(mu,10.)*.28*(1.-uGrey);
  cl=mix(cl,air*(1.-k.a),a); vec3 x=sky*k.a+cl;
  x=mix(x,air,smoothstep(.09,.0,abs(d.z+.006))*(.20+.45*uHaze)*smoothstep(7000.,20000.,D+k.a*20000.));
  // rain and snow hanging from the upper layer, sheet behind sheet, hidden by nearer towers
  float fall=max(uRain,uSnowy*.8); if(fall>.02) for(int i=2;i>=0;i--){ float R=i==0?2100.:i==1?3900.:6800., h=EYE+d.z/max(d.y,.1)*R, c0=d.x/max(d.y,.1)*R; float lean=(h-1500.)*uWind.x*.10; vec2 q=vec2((c0+lean-uRun.x*9.)/5200.+float(i)*.37,.17+float(i)*.31);
    float col=texture(uN,q).r, fine=texture(uN,vec2(q.x*9.,h*.00007+uTime*.004+float(i))).g; float m=smoothstep(.45,.66,col)*(.55+.9*fine)*smoothstep(700.,1700.,h)*smoothstep(2760.,2440.,h)*smoothstep(-300.,500.,mix(R*1.2,D,1.-k.a)-R);
    vec3 S=vec3(c0,R,h)-uStrike.xyz; x=mix(x,uFogCol*(.62+.18*float(i))+uFlash*exp(-length(S)/1700.)*.55*uStrike.w,min(m*fall*.62,.85)); }
  if(uShafts>.01){ float g=texture(uRays,uv).r; x+=uGlow*g*g*(.10+.75*pow(mu,5.))*uShafts*(1.-.5*k.a); }
  x+=uFlash*.012;
  x*=uExpo*(1.-.38*dot(v-.5,v-.5)); x=(x*(2.51*x+.03))/(x*(2.43*x+.59)+.14); x=pow(clamp(x,0.,1.),vec3(1./2.2)); x=mix(x,x*x*(3.-2.*x),.35); x=max(mix(vec3(dot(x,vec3(.3,.6,.1))),x,1.12),0.); o=vec4(x+(hash(gl_FragCoord.xy+fract(uTime)*61.)-.5)/255.,1.);
}`;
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
  window.GLSL = {QUAD, NOISE3, NOISE2, CLOUD, MERGE, RAYS, MAIN, BOLT, BOLTF, BIT, BITF};
})();
