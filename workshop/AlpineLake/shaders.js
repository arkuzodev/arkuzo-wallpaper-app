/* Alpine Lake: all GPU programs. World: metres, x right, y into the picture, z up, lake surface at z = 0. */
(() => {
  const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler3D;
const float EYE = 2.89, SP = .06279, CP = .99803, TX = .64941, TY = .36529;
uniform float uTime; uniform vec2 uWind, uRun, uSize; uniform vec4 uCrop;
vec3 ray(vec2 uv){ vec2 p=(uv*2.-1.)*vec2(TX,TY); return vec3(p.x, CP-p.y*SP, SP+p.y*CP); }            // forward part is 1
vec2 project(vec3 d){ float f=max(d.y*CP+d.z*SP,.001); return vec2(d.x/TX, (d.z*CP-d.y*SP)/TY)/f*.5+.5; }
float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec2 hash2(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
float far(float a){ return 3.*exp2(a*12.4); }
`;
  const QUAD = `#version 300 es
out vec2 v; void main(){ v=vec2(gl_VertexID==1?2.:0.,gl_VertexID==2?2.:0.); gl_Position=vec4(v*2.-1.,0,1); }`;
  // Four grey pictures become one texture.
  const PACK = `#version 300 es
precision highp float; in vec2 v; out vec4 o; uniform sampler2D a,b,c,d; uniform int uKind;
void main(){ vec2 p=v; o= uKind==0 ? vec4(texture(a,p).r,texture(b,p).r,texture(c,p).r,texture(d,p).r) : vec4(texture(a,p).rgb,texture(b,p).r); }`;
  // Tileable 3D noise: x = billowy cloud shape, y = fine erosion.
  const NOISE3 = `#version 300 es
precision highp float; in vec2 v; out vec4 o; uniform float uZ;
vec3 h3(vec3 p,float n){ p=mod(p,n); p=vec3(dot(p,vec3(127.1,311.7,74.7)),dot(p,vec3(269.5,183.3,246.1)),dot(p,vec3(113.5,271.9,124.6))); return fract(sin(p)*43758.5453); }
float cell(vec3 p,float n){ p*=n; vec3 i=floor(p),f=p-i; float m=1.; for(int x=-1;x<2;x++)for(int y=-1;y<2;y++)for(int z=-1;z<2;z++){ vec3 g=vec3(x,y,z),q=g+h3(i+g,n)-f; m=min(m,dot(q,q)); } return 1.-sqrt(m); }
float grad(vec3 p,float n){ p*=n; vec3 i=floor(p),f=p-i,u=f*f*f*(f*(f*6.-15.)+10.); float r=0.; for(int k=0;k<8;k++){ vec3 g=vec3(k&1,(k>>1)&1,k>>2),w=mix(1.-u,u,g); r+=w.x*w.y*w.z*dot(h3(i+g,n)*2.-1.,f-g); } return r; }
void main(){ vec3 p=vec3(v,uZ); float s=0.,a=.5; for(float n=4.;n<33.;n*=2.){ s+=a*grad(p,n); a*=.52; } s=clamp(.5+s*1.15,0.,1.);
  float w=cell(p,4.)*.6+cell(p,8.)*.28+cell(p,16.)*.12; float shape=clamp((s-(w-1.)*-.62)/(1.-.62*(1.-w))*.55+w*.45,0.,1.);
  o=vec4(shape, cell(p,8.)*.55+cell(p,16.)*.3+cell(p,32.)*.15, 0,1); }`;
  // Tileable 2D noise: r,g = soft noise, b,a = slope of water ripples.
  const NOISE2 = `#version 300 es
precision highp float; in vec2 v; out vec4 o;
float h(vec2 p,float n,float s){ p=mod(p,n)+s; vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float n2(vec2 p,float n,float s){ p*=n; vec2 i=floor(p),f=p-i; f=f*f*f*(f*(f*6.-15.)+10.); return mix(mix(h(i,n,s),h(i+vec2(1,0),n,s),f.x),mix(h(i+vec2(0,1),n,s),h(i+1.,n,s),f.x),f.y); }
float fbm(vec2 p,float s){ float r=0.,a=.5; for(float n=4.;n<130.;n*=2.){ r+=a*n2(p,n,s); a*=.5; } return r; }
float wave(vec2 p){ float r=0.,a=1.; for(float n=6.;n<100.;n*=2.){ r+=a*(1.-abs(n2(p,n,31.)*2.-1.)); a*=.42; } return r; }
void main(){ float e=1./512.; o=vec4(fbm(v,3.),fbm(v,57.),.5+(wave(v+vec2(e,0))-wave(v-vec2(e,0)))*1.7,.5+(wave(v+vec2(0,e))-wave(v-vec2(0,e)))*1.7); }`;

  // ---- clouds: marched into a snapshot a few rows per frame, lit later. r sun, g sky, b inner light, a what shines through
  const CLOUD = HEAD + `in vec2 v; out vec4 o; uniform sampler3D uVol; uniform float uCover,uThick,uSeed; uniform vec3 uSunDir; uniform vec2 uDrift;
const float LO=850., HI=2350.;
float dens(vec3 p,bool fine){
  float h=(p.z-LO)/(HI-LO); if(h<0.||h>1.) return 0.;
  vec3 q=vec3(p.xy-uDrift,p.z*1.25); float big=texture(uVol,q/12500.+uSeed).r, s=texture(uVol,q/3700.+.37).r; s=mix(s,big,.42);
  float top=mix(.42,1.,uCover), prof=smoothstep(0.,.09,h)*smoothstep(top,top*.35,h);
  float d=clamp((s-.63+.50*uCover+(big-.38)*.55)/.15+smoothstep(.84,.96,uCover)*(.10+big*.62),0.,1.)*prof; if(d<=0.) return 0.;
  if(fine){ float e=texture(uVol,q/1150.+.11).g*.50+texture(uVol,q/430.).g*.32+texture(uVol,q/170.+.6).g*.18; d=clamp((d-(1.-e)*.78*(1.-d*.5))/.40,0.,1.); }
  return d;
}
void main(){
  vec3 d=normalize(ray(v)); float up=max(d.z,.004), t0=(LO-EYE)/up, t1=min((HI-EYE)/up,t0+5400.);
  if(d.z<.012||t0>34000.){ o=vec4(0,0,0,1); return; }
  // long steps through clear air, short ones from just before the first cloud on
  const int N=170; float dt=(t1-t0)/56., st=dt*.26, j0=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))), t=t0+dt*j0, T=1., S=0.,A=0.,B=0.; bool near=false; int clear=0;
  for(int i=0;i<N;i++){
    if(t>t1) break;
    vec3 p=vec3(0,0,EYE)+d*t;
    if(!near){ if(dens(p,false)>0.){ near=true; clear=0; t=max(t-dt,t0)+st*j0; } else t+=dt; continue; }
    float k=dens(p,true);
    if(k>.004){
      float ext=k*uThick*.013, a=1.-exp(-ext*st), od=0., s=45.; vec3 q=p; clear=0;
      for(int j=0;j<5;j++){ q+=uSunDir*s; od+=dens(q,j<3)*s; s*=1.85; }
      od*=uThick*.0062; float h=(p.z-LO)/(HI-LO);
      S+=T*a*(exp(-od)*.72+exp(-od*.20)*.28)*(1.-.75*exp(-ext*150.)); A+=T*a*mix(.34,1.,smoothstep(0.,.75,h)); B+=T*a*exp(-k*1.6); T*=1.-a;
      if(T<.015) break;
    } else if(++clear>9) near=false;
    t+=st;
  }
  float hz=smoothstep(34000.,11000.,t0); o=vec4(vec3(S,A,B)*hz,mix(1.,T,hz));
}`;

  // ---- sky with relit clouds. alpha: what the sun and stars still shine through
  const SKY = HEAD + `in vec2 v; out vec4 o; uniform sampler2D uA,uB,uN; uniform vec4 uBlend; uniform vec3 uZen,uHor,uGlow,uSun,uAmb,uSunDir,uFogCol,uFlash; uniform vec4 uStrike; uniform float uHaze,uGrey,uRain;
vec4 snap(sampler2D s,vec3 d,float age){ float z=max(d.z,.02); vec3 p=vec3(d.xy/z*1350.-uWind*age*11.,1350.); return texture(s,project(p)); }
void main(){
  vec3 d=normalize(ray(v)); float e=max(d.z,0.), mu=max(dot(d,uSunDir),0.);
  vec3 c=mix(uHor,uZen,1.-exp(-e*4.6)); c+=uGlow*(pow(mu,5.)*.16+pow(mu,48.)*.42)*(1.-.75*uGrey);
  vec4 k=mix(snap(uA,d,uBlend.x),snap(uB,d,uBlend.y),uBlend.z);
  float ph=.42+.75*pow(mu,4.)+2.1*pow(mu,36.);
  float az=d.x/max(d.y,.1)-uStrike.x, el=d.z-uStrike.y, near=exp(-(az*az*uStrike.z+el*el*uStrike.z*1.6));
  vec3 cl=uSun*k.r*ph+uAmb*mix(k.g,k.g*k.g*1.35,uGrey*.75)*1.05+uFlash*(k.b*.25+k.b*k.b*.75)*(near*1.5+.07);
  c=c*k.a+cl; c+=uFlash*near*.05;
  // rain hanging from the clouds, drifting with the wind
  float col=texture(uN,vec2(d.x/d.y*.55-uRun.x*.0016,.31+e*.12)).r, sh=smoothstep(.42,.68,col)*uRain;
  c=mix(c,uFogCol*.80,sh*smoothstep(.34,.02,e)*.55);
  float hz=clamp(exp(-e*mix(13.,1.1,min(uHaze,1.)))*(.45+.55*uHaze),0.,1.); c=mix(c,uFogCol+uGlow*pow(mu,14.)*.32*(1.-uGrey),hz);
  o=vec4(max(c,0.),k.a*(1.-hz*uHaze)*(1.-sh*.7));
}`;
  const BOLT = HEAD + `layout(location=0) in vec4 p; out vec2 k; uniform float uAspect;
uniform float uSharp; out vec2 at;
void main(){ k=p.zw; at=p.xy; vec2 q=uSharp>.5?(p.xy-uCrop.xy)/uCrop.zw:p.xy; gl_Position=vec4(q*2.-1.,0,1); }`;
  const BOLTF = `#version 300 es
precision highp float; in vec2 k, at; out vec4 o; uniform vec3 uCol; uniform float uSharp,uCover,uPx; uniform sampler2D uC0,uC1;
void main(){ float a=abs(k.x); if(uSharp<.5){ o=vec4(uCol*exp(-a*a*4.)*(1.-a)*(1.-a)*.055*k.y,0.); return; }
  float land=mix(texture(uC0,at).a,texture(uC1,at).a,step(.5,uCover)); if(land>.99) discard;
  float w=(.55+1.25*k.y)*uPx, e=max(fwidth(k.x),1e-4), core=(1.-smoothstep(w-e*.8,w+e*.8,a))*min(1.,k.y*1.6), b=max(core,exp(-a*a*6.)*(1.-a)*.55*k.y)*min(1.,uCol.b*.32)*(1.-land);
  o=vec4(mix(vec3(.66,.73,1.),vec3(.97,.98,1.),core)*b,b); }`;

  // ---- shared light on the baked landscape
  const LIGHT = `
uniform vec3 uAmb,uNoon,uMorn,uEve,uFlash,uFogCol,uGlow,uSunDir; uniform float uLamp,uHaze,uMist,uGrey,uCloudy;
vec3 lit(vec3 alb,vec4 L,vec3 lamp,float sun){ L=L*L*1.25; return alb*(uAmb*L.x+(uNoon*L.y+uMorn*L.z+uEve*L.w)*sun+uFlash*(L.x*.20+L.w*.42))+lamp*lamp*4.*uLamp; }
float shade(sampler2D n,vec2 p){ float c=texture(n,(p-uRun*11.)/5200.).r*.62+texture(n,(p-uRun*11.)/1700.).g*.38; return mix(1.,mix(.30,1.12,smoothstep(.60,.44,c)),uCloudy); }
vec3 mist(sampler2D n,vec3 c,vec3 d,float dist,vec3 P){
  vec2 m=vec2(d.x/d.y*1.15,d.z/d.y*1.5+log2(max(dist,3.))*.055);            // log of the distance: the depth picture has only 256 steps
  float drift=texture(n,m*vec2(1.,1.5)-uRun*vec2(.0042,.0008)).r*.62+texture(n,m*vec2(2.9,4.3)-uRun*vec2(.0105,.0016)).g*.38;
  float air=dist*(.000022+.00042*uHaze*uHaze), low=min(dist,2600.)*uMist*.00125*exp(-max(P.z,0.)/mix(60.,300.,uMist*.5))*smoothstep(.30,.72,drift)*2.;
  float a=1.-exp(-air-low), mu=max(dot(normalize(d),uSunDir),0.);
  return mix(c,uFogCol*(.82+.36*drift)+uGlow*pow(mu,14.)*.32*(1.-uGrey)+uFlash*.10,a);
}`;
  const REFL = HEAD + LIGHT + `in vec2 v; out vec4 o; uniform sampler2D uC0,uL0,uD0,uC1,uL1,uD1,uN; uniform float uCover;
void main(){ vec4 c=texture(uC0,v),L=texture(uL0,v),D=texture(uD0,v); if(uCover>0.){ float k=smoothstep(.15,.85,uCover); c=mix(c,texture(uC1,v),k); L=mix(L,texture(uL1,v),k); D=mix(D,texture(uD1,v),k); }
  vec3 r=ray(v); r.z=-r.z; float d=far(D.a); vec3 P=vec3(0,0,-EYE)+vec3(r.x,r.y,r.z)*d; vec3 q=mist(uN,lit(c.rgb*c.rgb,L,D.rgb,shade(uN,P.xy)),r,d,P); o=vec4(q*c.a,c.a); }`;

  const MAIN = HEAD + LIGHT + `in vec2 v; out vec4 o;
uniform sampler2D uC0,uL0,uD0,uM0,uC1,uL1,uD1,uM1,uN,uSky,uRefl; uniform float uCover,uWet,uRain,uStars,uExpo,uDisc; uniform vec3 uSun; uniform vec3 uGust;
vec2 rings(vec2 p,float amount){            // slope of the rings that drops leave on water
  vec2 s=vec2(0); for(int i=0;i<2;i++){ vec2 q=p*(i==0?2.6:4.3)+float(i)*17.3, c=floor(q); for(int x=0;x<4;x++){ vec2 b=c+vec2(x&1,x>>1)-vec2(.0); vec2 h=hash2(b); float t=uTime*(1.1+h.x*.6)+h.y*9., n=floor(t); if(hash(b+n*3.7)>amount) continue;
    vec2 e=q-b-hash2(b+n)*.9; float r=length(e), f=t-n, w=r-f*.95; s+=e/max(r,.02)*sin(w*30.)*exp(-w*w*95.)*(1.-f)*(1.-f); } } return s; }
vec3 skyAt(vec3 r){ return texture(uSky,clamp(project(r),.002,.998)).rgb; }
vec3 mirror(vec3 d,vec3 n,float soft){       // what a wet level surface shows: land first, sky behind it
  vec3 r=reflect(d,n); r.z=abs(r.z)+.002; vec2 p=project(vec3(r.x,r.y,-r.z)); const float SHORE=.4015; p.y=min(p.y,SHORE); vec4 a=mix(texture(uRefl,p),texture(uRefl,vec2(p.x,min(p.y+soft,SHORE))),.5);
  return skyAt(r)*(1.-a.a)+a.rgb; }
void main(){
  vec2 uv=uCrop.xy+v*uCrop.zw; vec3 r=ray(uv), dn=normalize(r); bool snow=uCover>0.;
  vec4 M=texture(uM0,uv); float dc=far(textureLod(uD0,uv,3.).a);
  // wind: travelling gusts bend grass, reeds and leaves. Coarse noise only, fine noise would wrinkle them
  vec2 w=vec2(0); if(M.r>.02&&dc<300.){ vec2 g=vec2(uv.x*dc*TX*2.,dc); float gust=textureLod(uN,g*.021-uRun*.045,3.).r-.42, fl=textureLod(uN,g*.12+vec2(uTime*.085,uTime*.05),4.5).g-.5; vec2 e=smoothstep(vec2(0),vec2(.05,.09),uv)*smoothstep(vec2(1),vec2(.95,.93),uv); w=vec2(gust*1.25*uGust.x+fl*uGust.y*.8,fl*uGust.y*.22)*M.r*M.r*(1.-.55*uCover)/(dc*1.3)*.125*e.x*e.y; }
  vec2 u=uv+w; vec4 c=texture(uC0,u), L=texture(uL0,u), D=texture(uD0,u); float k=0.;
  float dist=far(D.a); vec3 P=vec3(0,0,EYE)+r*dist;
  if(snow){ float th=texture(uN,uv*vec2(5.3,3.)).r*.55+texture(uN,uv*vec2(23.,13.)).g*.25+(1.-M.b)*.38; k=smoothstep(th-.10,th+.16,uCover*1.42-.10);
    if(k>0.){ vec4 c1=texture(uC1,u), M1=texture(uM1,uv); c=mix(c,c1,k); L=mix(L,texture(uL1,u),k); D=mix(D,texture(uD1,u),k); M=vec4(mix(M.rgb,M1.rgb,k),M.a); } }
  vec3 alb=c.rgb*c.rgb/max(c.a,.02); float cl=shade(uN,P.xy);
  float water=M.a*step(.004,-r.z), wet=uWet*(1.-k)*smoothstep(400.,60.,dist)*(1.-water);
  float lum=dot(alb,vec3(.3,.6,.1)); alb=mix(alb,alb*alb*1.15+alb*.30,wet*(.45+.35*M.b)*step(.0,1.-M.r*.4));
  vec3 q=lit(alb,L,D.rgb,cl); q=mix(q,vec3(dot(q,vec3(.3,.6,.1))),.20*uGrey+.30*min(1.,uFlash.b)*uStars);
  if(M.r>.3&&dist<60.) q*=1.+(texture(uN,P.xy*.055-uRun*.05).r-.45)*.45*uGust.x*(1.-k);   // gusts brighten the grass they lay flat
  float F0=pow(1.-clamp(-dn.z,0.,1.),5.);
  if(wet>.01&&r.z<-.02){ vec2 G=r.xy*((EYE-.95)/-r.z);                                        // sheen on wet ground, pools on the path
    float pool=smoothstep(.80-.42*uWet,.92-.38*uWet,M.g+(texture(uN,G*.21).r-.47)*1.1)*step(.02,M.g)*wet; vec2 g=vec2(0); if(pool>.01&&uRain>.01) g=rings(G,uRain*.75)*.16;
    vec3 n=normalize(vec3(g+(texture(uN,G*.21+uTime*.02).ba-.5)*.012,1.)); vec3 m=mirror(dn,n,.004);
    q=mix(q,q*.45+m*(.10+.90*F0)*1.1,pool); q+=m*wet*M.b*M.b*(1.-pool)*(1.-M.r)*(.035+.30*F0); }
  if(water>.01){
    float t=EYE/max(-r.z,.0005); vec2 W=r.xy*t; float dd=t; vec2 a=uRun; float am=uGust.z;
    vec2 s=(texture(uN,W*.011-a*.0045).ba-.5)*.9+(texture(uN,W*.043+vec2(a.y,-a.x)*.010-a*.012).ba-.5)*.75+(texture(uN,W*.17-a*.05+uTime*.006).ba-.5)*.5*smoothstep(160.,20.,dd);
    float lull=.35+1.1*texture(uN,W*.0021-a*.0011).r; s*=am*lull; if(uRain>.01&&dd<70.) s+=rings(W,uRain)*.12*smoothstep(70.,14.,dd);
    float rough=uRain*.035; vec3 n=normalize(vec3(s*(.55+.45*smoothstep(900.,60.,dd)),1.)); float f=.02+.98*pow(1.-clamp(dot(-dn,n),0.,1.),5.); f*=mix(1.,.80,uRain);
    vec3 m=mirror(dn,n,.006+rough); vec3 rr=reflect(dn,n); rr.z=abs(rr.z); float g=max(dot(rr,uSunDir),0.); m+=uSun*(pow(g,900.)*14.+pow(g,90.)*.55)*uDisc*(1.-.0*cl);
    m=mix(m,uFogCol*.9,rough*2.2);                                                           // drops roughen the far water to a grey sheet
    vec3 deep=q*1.1+uAmb*vec3(.004,.016,.018); vec3 wq=mix(deep,m,f); q=mix(q,mist(uN,wq,r,dd,vec3(W,0)),water);
    if(water>.99) dist=0.;
  }
  if(dist>0.) q=mist(uN,q,r,dist,P);
  vec4 s=texture(uSky,uv); vec3 sky=s.rgb; float a=c.a;
  if(a<.995&&r.z>0.){
    float mu=dot(dn,uSunDir), dsc=smoothstep(.99992,.99996,mu); sky+=uSun*uDisc*(dsc*22.+pow(max(mu,0.),2600.)*2.4)*s.a;
    if(uStars>.01){ vec2 g=vec2(atan(dn.x,dn.y),dn.z)*150., i=floor(g), h=hash2(i); float b=hash(i+7.), d=length(g-i-.2-.6*h); sky+=mix(vec3(.75,.85,1.),vec3(1.,.88,.75),h.x)*smoothstep(.085+.09*b*b*b,.0,d)*pow(b,11.)*3.*(.75+.25*sin(uTime*(1.+3.*h.y)+b*40.))*uStars*s.a*s.a*(1.-dsc); }
  }
  vec3 x=mix(sky,q,a);
  vec3 halo=textureLod(uD0,uv,4.).rgb+textureLod(uD0,uv,5.5).rgb*1.2+textureLod(uD0,uv,7.).rgb*1.6*(.4+uHaze); x+=halo*halo*(.16+.55*uHaze+.25*uRain)*uLamp;     // lamps glow in damp air
  x*=uExpo*(1.-.20*dot(v-.5,v-.5)*2.); x=(x*(2.51*x+.03))/(x*(2.43*x+.59)+.14); x=pow(clamp(x,0.,1.),vec3(1./2.2)); o=vec4(x+(hash(gl_FragCoord.xy+fract(uTime)*61.)-.5)/255.,1.);
}`;

  // ---- drops, flakes, splashes and smoke: real positions in the scene, hidden by it and lit by it
  const BIT = HEAD + `uniform int uKind; uniform float uAmount; uniform sampler2D uD0,uM0,uN; uniform vec3 uAmb,uFlash,uSun,uFogCol; uniform float uLamp,uExpo,uHaze; uniform vec3 uLamps[3]; uniform vec3 uSmoke;
out vec2 k; out vec4 col; flat out float soft;
void main(){
  float i=float(gl_InstanceID); vec2 q=vec2(gl_VertexID&1,gl_VertexID>>1), h=hash2(vec2(i,3.1)), g=hash2(vec2(i,77.7)); vec3 P; vec2 ax=vec2(1,0), sz; float a=1., aspect=uSize.x/uSize.y; k=q*2.-1.; soft=0.; gl_Position=vec4(2,2,2,1); col=vec4(0);
  if(uKind<2){
    bool rain=uKind==0; float d=rain?3.4*pow(26.,pow(h.x,.8)):2.*pow(30.,pow(h.x,.62)), H=d*TY*2.5+1.6, sp=rain?8.6+g.x*1.8:.75+.55*g.x, n;
    float z=EYE+SP*d+H*.5-mod(h.y*H+uTime*sp,H); n=floor((h.y*H+uTime*sp)/H); vec2 r=hash2(vec2(i,n*1.7+5.));
    P=vec3((r.x*2.-1.)*TX*d*1.18,d,z); vec2 wd=uWind*(rain?1.9:1.25); float fall=EYE+SP*d+H*.5-z; P.x+=(fall-H*.5)*wd.x/sp;
    if(!rain){ float t=uTime+g.y*40.; P.x+=(sin(t*.9+g.x*6.)*.16+sin(t*2.1)*.05+(texture(uN,vec2(d*.03-uTime*.02,z*.05+uTime*.012)).r-.5)*1.7*length(uWind)); P.z+=cos(t*1.3)*.05; }
    vec2 u=project(P-vec3(0,0,EYE)); float f=P.y*CP; if(far(textureLod(uD0,u,0.).a)<d||P.z<.0) return;
    float px=1./(uSize.y*TY*2.)*2.*TY*d;               // one pixel in metres at this distance
    if(rain){ float w=max(.0021,px*.55), len=.15+.13*g.y; a=(min(1.,.0021/w)*.62+.045)*(.45+.55*g.y)*smoothstep(3.,8.,d); w*=1.+1.4*smoothstep(8.,3.4,d); vec2 dir=normalize(vec2(wd.x/sp,-1.)); ax=dir; sz=vec2(w,len); }
    else { float s=mix(.0065,.013,g.y*g.y), w=max(s,px*.95); a=min(1.,s*s/(w*w)*2.4)*.92; soft=smoothstep(5.,2.,d); w*=1.+soft*1.1; a*=1.-soft*.62; sz=vec2(w); }
    vec2 e=rain?vec2(-ax.y,ax.x)*k.x*sz.x+ax*k.y*sz.y:k*sz; vec2 c=u*2.-1.+e/(d*vec2(TX,TY));
    float edge=smoothstep(0.,.08,.5-abs(fall/H-.5)); a*=mix(1.,.35,smoothstep(15.,70.,d))*edge;
    vec3 L=(rain?uAmb*.80+uFogCol*.50:uAmb*1.10+uFogCol*.35)+uFlash*(rain?.5:.26)+uSun*.10; for(int j=0;j<3;j++){ vec3 s=uLamps[j]-P; L+=vec3(1.,.56,.24)*uLamp*(rain?1.5:1.1)/(dot(s,s)+.12); }
    col=vec4(L,a*step(h.x*0.+hash(vec2(i,9.)),uAmount)); gl_Position=vec4((c-(uCrop.xy*2.+uCrop.zw-1.))/uCrop.zw,0,1); return;
  }
  if(uKind==2){                                        // splashes where drops meet the ground
    float t=uTime*4.6+h.x*7., n=floor(t), f=t-n; vec2 u=hash2(vec2(i,n)); u=vec2(u.x,u.y*.36); vec4 m=textureLod(uM0,u,0.); float d=far(textureLod(uD0,u,0.).a); if(m.b<.45||m.a>.4||d>42.||m.r>.75&&g.x>.25||hash(vec2(i,n+.5))>uAmount) return;
    float s=.028+.035*g.x; vec2 c=u*2.-1.+(vec2(k.x,k.y*.8+.8)*s*(.45+f*.75)/d/vec2(TX,TY)); a=(1.-f)*.55*min(1.,s/d*uSize.y*.35); vec3 L=uAmb*1.1+uFogCol*.6+uFlash*.5; vec3 P2=vec3(0,0,EYE)+ray(u)*d; for(int j=0;j<3;j++){ vec3 q2=uLamps[j]-P2; L+=vec3(1.,.56,.24)*uLamp*1.4/(dot(q2,q2)+.4); }
    soft=2.+f; col=vec4(L,a); gl_Position=vec4((c-(uCrop.xy*2.+uCrop.zw-1.))/uCrop.zw,0,1); return;
  }
  float f=fract(uTime*.035+i/26.), age=f*26.;          // chimney smoke
  P=uSmoke+vec3(uWind.x*age*(.35+f*.5),uWind.y*age*.3,age*.42*(1.-.45*f)/(1.+length(uWind)*.35))+vec3((texture(uN,vec2(i*.13,uTime*.01)).r-.5)*age*.22,0,0); float d=P.y; vec2 u=project(P-vec3(0,0,EYE)), c=u*2.-1.+k*(.32+age*.115)/d/vec2(TX,TY); if(far(textureLod(uD0,u,0.).a)<d-3.) return;
  soft=4.+h.x; col=vec4(uAmb*.62+uFogCol*.30+uSun*.16+uFlash*.3,smoothstep(0.,.08,f)*(1.-f)*(1.-f)*.34*uAmount); gl_Position=vec4((c-(uCrop.xy*2.+uCrop.zw-1.))/uCrop.zw,0,1);
}`;
  const BITF = `#version 300 es
precision highp float; precision highp int; in vec2 k; in vec4 col; flat in float soft; out vec4 o; uniform float uExpo; uniform int uKind; uniform sampler2D uN;
void main(){ float a; if(uKind==0){ a=(1.-k.x*k.x)*smoothstep(1.,-.2,k.y)*smoothstep(-1.,-.5,k.y); } else if(uKind==1){ float r=length(k); a=mix(smoothstep(1.,.15,r),smoothstep(1.,.45,r)*.9,soft); }
  else if(uKind==2){ float f=soft-2.; vec2 p=vec2(k.x,k.y*.5+.5); float arc=abs(p.x)*.9, y=(1.-pow(abs(arc*2.-.9),2.))*(.35+.6*f*(1.-f)*3.); a=smoothstep(.16,.0,abs(p.y-y*.75))*smoothstep(1.,.6,abs(k.x))*.8+smoothstep(.13,.02,length(p-vec2(.45,.35+f*.4)))+smoothstep(.11,.02,length(p-vec2(-.55,.25+f*.5)))+smoothstep(.10,.02,length(p-vec2(-.05,.45+f*.45))); a=min(a,1.); }
  else { float r=length(k); a=smoothstep(1.,.1,r)*smoothstep(.25,.62,texture(uN,k*.055+fract(soft)*3.).r); }
  a*=col.a; vec3 x=col.rgb*uExpo; x=(x*(2.51*x+.03))/(x*(2.43*x+.59)+.14); x=pow(clamp(x,0.,1.),vec3(1./2.2)); float n=(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)/255.; o=vec4(x*a+n*step(.0005,a),a+n*step(.0005,a)); }`;
  window.GLSL = {QUAD, PACK, NOISE3, NOISE2, CLOUD, SKY, BOLT, BOLTF, REFL, MAIN, BIT, BITF};
})();
