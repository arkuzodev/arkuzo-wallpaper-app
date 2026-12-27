// The studio and everything it lights.
window.SHADERS = (() => {
  'use strict';
  const common = `#version 300 es
  precision highp float;
  uniform vec3 paper; uniform vec4 pose; uniform vec2 size;                // pose: x, y, lean, height above the floor
  float hash(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
  vec3 finish(vec3 c){                                                     // straight up to .6, then film-like shoulders; dithered
    c=mix(c,.6+.4*(1.-exp((.6-c)/.4)),step(.6,c)); c=pow(max(c,0.),vec3(1./2.2));
    return c+(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)/255.;
  }`;
  // Lamps are rectangles with a place in the room, so a reflection starts, ends and slides like a real one.
  const studio = `
  float lamp(vec3 P,vec3 d,vec3 C,vec3 X,vec3 Y,vec2 h,vec2 soft){
    vec3 n=cross(X,Y); float t=dot(C-P,n)/dot(d,n); if(!(t>0.)) return 0.;
    vec3 q=P+d*t-C; vec2 u=vec2(dot(q,X),dot(q,Y)), b=soft*t+.05, e=smoothstep(h+b,h-b,abs(u))*min(vec2(1),(h+.3*b)/b);
    return e.x*e.y*(1.12-.5*dot(u/h,u/h)*step(b.y,h.y)*.5);
  }
  vec3 env(vec3 P,vec3 d,vec2 soft){                                       // soft: blur across and along the can
    float r=max(soft.x,soft.y*.4), side=smoothstep(-.25-r,.55+r,-d.z);
    vec3 room=mix(vec3(.085,.088,.094),vec3(.02),smoothstep(.2,-.6,d.y)*.6)+vec3(.10,.102,.106)*smoothstep(-.2,1.,d.y);
    vec3 c=mix(room,paper*(.80+.28*d.y),smoothstep(.42-r,.74+r,-d.z));     // the paper behind the can
    c+=vec3(1.0,.985,.96)*5.6*lamp(P,d,vec3(-4.3,.9,.9),normalize(vec3(.25,0,1)),vec3(0,1,0),vec2(1.05,2.9),soft);
    c+=vec3(.94,.97,1.0)*3.3*lamp(P,d,vec3(4.4,.5,-.35),normalize(vec3(.12,0,-1)),vec3(0,1,0),vec2(.55,2.7),soft);
    c+=vec3(1)*(1.42-.14*d.y)*lamp(P,d,vec3(.5,.7,7.),vec3(1,0,0),vec3(0,1,0),vec2(3.6,3.6),soft*vec2(1.5,1.)+vec2(.10,0));
    c+=vec3(1.0,.99,.97)*3.6*lamp(P,d,vec3(-.5,6.6,-1.2),vec3(1,0,0),normalize(vec3(0,.28,1)),vec2(2.7,1.7),soft);
    return c;
  }
  vec3 day(vec3 n){                                                        // the same lamps, on something matt
    vec3 c=vec3(.17,.172,.178)+.09*n.y+paper*.16*max(-n.z,0.);
    c+=vec3(1.0,.985,.96)*.80*pow(max(dot(n,normalize(vec3(-.86,.24,.46)))*.8+.2,0.),1.6);
    c+=vec3(.94,.97,1.0)*.40*pow(max(dot(n,normalize(vec3(.93,.12,.10)))*.85+.15,0.),2.);
    return c+.34*pow(max(dot(n,normalize(vec3(-.2,.45,.87))),0.),1.3);
  }`;
  const wallV = `#version 300 es
  void main(){ vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.); gl_Position=vec4(p,.9999,1); }`;
  const wallF = common + `
  uniform vec3 tone, tone2; uniform float style, shadow; out vec4 o;       // style: 0 studio, 1 plain, 2 gradient, 3 glow
  void main(){
    vec2 g=(gl_FragCoord.xy*2.-size)/size.y; float a=length((g-vec2(-.25,.30))*vec2(.62,.9)); vec3 c=tone;
    if(style<.5) c*=1.09-.17*a*a-.05*a;
    else if(style>2.5) c=mix(tone,tone2,smoothstep(.15,2.,length(g*vec2(.86,1.)-vec2(-.05,.08))));
    else if(style>1.5) c=mix(tone,tone2,smoothstep(1.,-1.,g.y));
    vec2 f=(g*3.47-vec2(pose.x+.25,-3.16))/vec2(1.75+.5*pose.w,.20+.06*pose.w);
    c*=1.-shadow*(.34*exp(-dot(f,f)*1.6)+.16*exp(-dot(f*vec2(.5,.36),f*vec2(.5,.36))))/(1.+1.4*pose.w);
    o=vec4(pow(max(c,0.),vec3(1./2.2))+(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)/255.,1);
  }`;
  const canV = `#version 300 es
  layout(location=0) in vec3 at; layout(location=1) in vec2 kind; layout(location=2) in vec3 normal;
  uniform mat3 turn; uniform vec4 pose; uniform vec3 view;                 // view: scale x, scale y, distance
  out vec3 world, n, own; out float open_; flat out float part;
  void main(){
    own=at*3.2767; part=floor(kind.x*255.+.5); open_=kind.y; n=turn*normal; world=turn*own+vec3(pose.xy,0);
    gl_Position=vec4(world.xy*view.xy,(view.z-world.z)*1.02-1.2,view.z-world.z);
  }`;
  const canF = common + studio + `
  in vec3 world, n, own; in float open_; flat in float part; out vec4 o;
  uniform mat3 turn; uniform vec3 view; uniform sampler2D print, water, grain, lid; uniform float wet, time;
  void main(){
    vec3 N=normalize(n), V=normalize(vec3(0,0,view.z)-world), up=turn*vec3(0,1,0), c;
    if(part<1.5){                                                          // everything outside: label, bare neck and foot
      float u=atan(own.x,own.z)/3.14159265, y01=(2.43-own.y)/4.86, r0=length(own.xz); vec3 side=normalize(cross(up,N));
      vec2 du=vec2(dFdx(u),dFdy(u)), dy=vec2(dFdx(own.y),dFdy(own.y)); du-=2.*round(du*.5);   // no seam at the back
      vec2 uv=vec2(u+.5,y01), gx=vec2(du.x,-dy.x/4.86), gy=vec2(du.y,-dy.y/4.86);
      vec2 cell=vec2(u*1.5,-own.y/2.0944), cx=vec2(du.x*1.5,-dy.x/2.0944), cy=vec2(du.y*1.5,-dy.y/2.0944);
      float dome=step(.78,r0);
      vec4 w=textureGrad(water,cell,cx,cy); float have=wet*1.05, some=smoothstep(have+.03,have-.03,w.a)*dome;
      float drop=smoothstep(.1,.75,w.b)*some; vec2 tilt=vec2(w.x*2.-1.,1.-w.y*2.)*some/max(w.b,.3);  // out of the drop, up is +
      float dark=textureGrad(water,cell+vec2(-.0045,-.0085),cx,cy).b*some*(1.-drop);         // its shadow, away from the lamp
      // a few drops run down and wipe a track
      float lane=u*9., id=floor(lane), h=hash(vec2(id+20.,3.)), life=time*(.008+.012*hash(vec2(id+20.,9.)))+h*7., round_=floor(life);
      float go=fract(life), h2=hash(vec2(id+20.,round_+40.)), slip=go*1.25-.08+.010*sin(go*70.+h*9.);
      float x=(fract(lane)-.5-(h2-.5)*.5-.035*sin(y01*23.+h*20.))*.349, on=step(h2,wet*.6)*dome;
      vec2 f=vec2(x,(slip-y01)*4.86); float R=.036+.022*h, q=length(f*vec2(1.,f.y>0.?.52:1.)*vec2(1.+max(f.y,0.)*5.,1.))/R, run=smoothstep(1.03,.93,q)*on;
      float track=smoothstep(R*.95,R*.5,abs(x))*step(0.,f.y)*smoothstep(1.5,.1,f.y)*on;
      drop*=1.-track; dark*=1.-track; tilt*=1.-track;
      tilt=mix(tilt,f*vec2(1.,f.y>0.?.52:1.)/R*(.35+.6*q*q),run); drop=max(drop,run);

      vec3 wavy=normalize(N+side*(.006*sin(own.y*3.1+u*7.)+.004*sin(own.y*7.7-u*19.))+up*.004*sin(u*23.+own.y*2.));
      vec4 t=vec4(.86,.865,.875,1.); float label=step(part,.5);
      if(label>.5) t=textureGrad(print,uv-tilt*vec2(.0095,-.0062)*drop,gx,gy);
      vec3 ink=pow(t.rgb,vec3(2.2)); float bare=t.a;
      vec2 lines=vec2(u*1.5,own.y*2.2); float brush=textureGrad(grain,lines,vec2(du.x*1.5,dy.x*2.2),vec2(du.y*1.5,dy.y*2.2)).r-.5, blotch=texture(grain,lines*vec2(.6,.11)).r-.5;
      vec3 r=reflect(-V,wavy); float facing=max(dot(N,V),0.), graze=pow(1.-facing,5.);
      vec3 metal=env(world,normalize(r+up*(brush*.16+blotch*.10)),vec2(.17,.55))*(1.+brush*.55+blotch*.16)*1.30+.13*day(N); metal/=1.+.22*metal;
      vec3 foil=min(ink*1.25,vec3(1)), color=ink*day(wavy)*1.12; metal*=mix(vec3(1),vec3(.96,.99,1.03),bare);
      float white=smoothstep(.45,.80,min(ink.r,min(ink.g,ink.b)))*(1.-bare);
      float through=mix(mix(.40,.10,white),1.,bare); color*=1.+.22*white;  // ink is thin: the metal shines through it, but white covers
      c=mix(color,foil*metal,through);
      vec3 coat=env(world,r,vec2(.035,.05)); c+=coat*(vec3(1))*(.020+.55*graze)*label*(1.-.5*bare);
      float under=label>.5?smoothstep(2.43,2.27,own.y):1.; c*=mix(.34,1.,under)*mix(1.,.62,smoothstep(-2.30,-2.60,own.y));
      if(r0<.80&&own.y<-2.) c*=.35;
      c*=1.-.42*dark;
      if(drop>.003){                                                       // a drop is a lens: dark towards the lamp, bright on the far side
        vec3 M=normalize(N+(side*tilt.x+up*tilt.y)*1.25), q2=reflect(-V,M); float e=dot(tilt,tilt), to=dot(tilt,vec2(-.50,.86));
        float lens=1.-.72*smoothstep(-.05,.75,to)+1.15*smoothstep(.12,.95,-to)*(1.-.5*smoothstep(.85,1.1,e));
        vec3 inside=c*lens*(1.-.35*smoothstep(.7,1.,e))+ink*.10*smoothstep(.2,.9,-to)+.05*smoothstep(.2,.9,-to);
        vec3 shine=env(world,q2,vec2(.012))*(.028+.45*pow(1.-max(dot(M,V),0.),4.));
        float spark=smoothstep(.985,.996,dot(M,normalize(V+normalize(vec3(-.62,.70,.62)))));
        c=mix(c,inside+shine+spark*1.3*smoothstep(.2,.9,w.b),drop);
      }
    } else {                                                               // lid and tab
      float shut=open_; vec3 m=N; float rough=.13;
      if(part>2.5){ vec4 p=texture(lid,own.xz/1.6+.5); vec2 g=(p.xy*255.-128.)/127.; m=normalize(turn*vec3(g.x,1.,g.y)); shut=p.b; rough=.16; }
      vec3 own_=vec3(own.x,0,own.z); float line=part>2.5?texture(grain,vec2(own.x*.35,own.z*2.)).r-.5:0.;
      vec3 r=reflect(-V,normalize(m+turn*vec3(0,0,1)*line*.05)); float sky=clamp(dot(r,up)*3.+.45,0.,1.);
      vec3 low=mix(vec3(.20),env(world,normalize(r+up*1.1),vec2(.35)),.55)*.62;                // rays that hit the lid again
      c=vec3(.90,.905,.915)*(mix(low,env(world,r,vec2(rough)),sky)*mix(.25,1.,shut*shut)*1.02+.16*day(m)*shut)*(1.+line*.16);
    }
    o=vec4(finish(c),1);
  }`;
  // The drink itself, in the air. Clear drinks bend what is behind them and get darker with depth; milk scatters.
  const liquidV = `#version 300 es
  precision highp float;
  layout(location=0) in vec3 at; layout(location=1) in vec2 kind; layout(location=2) in vec3 normal;
  uniform mat3 turn; uniform vec4 pose; uniform vec3 view; uniform float time;
  out vec3 world, n; out float deep;
  void main(){                                                             // slow ripples run along the liquid
    vec3 p=at*3.2767; vec3 k1=vec3(3.1,2.3,-2.7), k2=vec3(-4.3,5.1,3.7);
    float a=dot(p,k1)+time*.9, b=dot(p,k2)-time*1.3; vec3 up_=vec3(.012*sin(a)+.007*sin(b));
    vec3 g=k1*.012*cos(a)+k2*.007*cos(b); vec3 m=normalize(normal-(g-normal*dot(g,normal)));
    deep=kind.y*.45; n=turn*m; world=turn*(p+normal*up_)+vec3(pose.xy,0);
    gl_Position=vec4(world.xy*view.xy,(view.z-world.z)*1.02-1.2,view.z-world.z);
  }`;
  const liquidF = common + studio + `
  in vec3 world, n; in float deep; out vec4 o;
  uniform vec3 view, tint; uniform float milk; uniform sampler2D behind;
  vec3 unfinish(vec3 c){ c=pow(c,vec3(2.2)); return mix(c,.6-.4*log(max(1.-(c-.6)/.4,.02)),step(.6,c)); }
  void main(){
    vec3 N=normalize(n), V=normalize(vec3(0,0,view.z)-world); float facing=max(dot(N,V),0.), fres=.02+.98*pow(1.-facing,5.);
    vec3 r=reflect(-V,N), shine=env(world,r,vec2(.012)), c;
    if(milk>.5){
      float thin=exp(-deep*16.); vec3 base=vec3(.965,.955,.93);
      c=base*(day(N)*.78+day(-N)*.20*thin+.13+.10*paper)*mix(.86,1.,facing); c=c/(1.+.12*c)+shine*(fres*.55+.02);
    } else {
      vec3 d=refract(-V,N,1./1.34); float bend=length(d.xy), far_=deep/max(-d.z,.25);
      vec2 px=(gl_FragCoord.xy-N.xy*(.10+min(deep,.3)*1.5)*size.y*.16)/size;
      vec3 seen=unfinish(texture(behind,clamp(px,.002,.998)).rgb);
      vec3 through=refract(d,normalize(vec3(-N.xy*.55,1.)),1.34); if(dot(through,through)<.1) through=reflect(d,normalize(vec3(-N.xy*.55,1.)));
      seen=mix(seen,env(world,through,vec2(.03)),smoothstep(.42,.72,bend));
      vec3 soak=exp(-tint*(far_*13.+.10)); float glow=pow(max(dot(normalize(vec3(-N.x,-N.y,-.35)),normalize(vec3(-.86,.35,.3))),0.),2.5);
      c=seen*soak*(1.-fres)*mix(1.,.88,smoothstep(.45,.15,facing))+soak*exp(-tint*.7)*glow*.62*smoothstep(0.,.12,deep)+exp(-tint*.8)*day(N)*.11*(1.-exp(-deep*9.))+shine*fres;
    }
    o=vec4(finish(c),1);
  }`;
  // Rock, berries, coconut and ice. "own" is the place on the piece itself, so the pattern turns with it.
  const pieceV = `#version 300 es
  precision highp float;
  layout(location=0) in vec3 at; layout(location=1) in vec2 kind; layout(location=2) in vec3 normal;
  uniform mat3 turn; uniform vec4 place; uniform vec3 view;                // place: middle and size
  out vec3 world, n, own; out float open_; flat out float part;
  void main(){
    own=at*3.2767; part=floor(kind.x*255.+.5); open_=kind.y; n=turn*normal; world=turn*own*place.w+place.xyz;
    gl_Position=vec4(world.xy*view.xy,(view.z-world.z)*1.02-1.2,view.z-world.z);
  }`;
  const solid = common + studio + `
  in vec3 world, n, own; in float open_; flat in float part; out vec4 o;
  uniform mat3 turn; uniform vec3 view;
  float h3(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
  float vn(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); vec2 e=vec2(0,1);
    return mix(mix(mix(h3(i),h3(i+e.yxx),f.x),mix(h3(i+e.xyx),h3(i+e.yyx),f.x),f.y),mix(mix(h3(i+e.xxy),h3(i+e.yxy),f.x),mix(h3(i+e.xyy),h3(i+1.),f.x),f.y),f.z); }
  float fbm(vec3 p){ return vn(p)*.5+vn(p*2.1+7.)*.27+vn(p*4.3+3.)*.15+vn(p*8.9)*.08; }`;
  const pieceF = solid + `
  float skin(vec3 p){                                                      // how high the surface stands, for each material
    if(part<1.5) return fbm(p*9.)*.055+vn(p*41.)*.0035;
    if(part<2.5) return vn(p*50.)*.0016;
    if(part<3.5) return fbm(p*vec3(6.,6.,14.))*.014+vn(p*40.)*.002;
    return vn(p*vec3(9.,60.,60.))*.0075+vn(p*vec3(18.,120.,120.))*.004;
  }
  void main(){
    vec3 N=normalize(n), V=normalize(vec3(0,0,view.z)-world), base, c; float gloss=.02, blur=.3, ao=mix(.35,1.,open_);
    { vec2 e=vec2(max(.004,length(fwidth(own))*.7),0); float f0=skin(own); vec3 g=vec3(skin(own+e.xyy),skin(own+e.yxy),skin(own+e.yyx))-f0; g=turn*(g/e.x); N=normalize(N-(g-N*dot(g,N))); }
    if(part<1.5){                                                          // basalt: black, rough, a little wet
      float f=fbm(own*9.), g=vn(own*46.); base=mix(vec3(.016,.015,.016),vec3(.066,.062,.062),smoothstep(.35,.75,f))*(.88+.24*g); gloss=.045; blur=.16+.2*f;
    } else if(part<2.5){                                                   // blueberry: waxy bloom, rubbed off in places
      float f=fbm(own*vec3(5.,8.,5.)), rub=smoothstep(.30,.66,f+.14*vn(own*17.)); vec3 skin=vec3(.012,.014,.036); float cup=smoothstep(.20,.12,length(own.xz))*step(0.,own.y);
      base=mix(mix(skin,vec3(.105,.135,.235),rub*.80)*(.86+.28*vn(own*34.)),vec3(.035,.022,.045),cup); gloss=mix(.045,.012,rub); blur=mix(.07,.35,rub);
    } else if(part<3.5){                                                   // coconut flesh: wet and white, fibres where it broke
      float f=fbm(own*vec3(6.,6.,14.)); base=mix(vec3(.90,.885,.84),vec3(.97,.965,.94),f); gloss=.035; blur=.12; ao=mix(.6,1.,open_);
    } else {                                                               // husk: brown fibres
      float f=vn(own*vec3(9.,60.,60.))*.6+vn(own*vec3(18.,120.,120.))*.4; base=mix(vec3(.055,.026,.012),vec3(.26,.145,.070),f*f*1.5); gloss=.015; blur=.4;
    }
    float graze=pow(1.-max(dot(N,V),0.),5.); vec3 r=reflect(-V,N);
    c=base*day(N)*1.08*ao+(part>2.5&&part<3.5?base*.16:vec3(0))+env(world,r,vec2(blur))*(gloss+.35*graze*(1.-blur))*ao;
    o=vec4(finish(c),1);
  }`;
  const iceF = solid + `
  uniform sampler2D behind; uniform vec4 place; uniform vec3 tint;
  vec3 unfinish(vec3 c){ c=pow(c,vec3(2.2)); return mix(c,.6-.4*log(max(1.-(c-.6)/.4,.02)),step(.6,c)); }
  const vec3 HALF=vec3(.43,.39,.44);
  vec3 leave(inout vec3 p,vec3 d){                                         // on to the far side of the cube, whose faces are uneven too
    vec3 t=(sign(d)*HALF-p)/(d+sign(d)*1e-4); float m=max(min(t.x,min(t.y,t.z)),.02); p+=d*m;
    vec3 a=abs(p)/HALF, k=pow(a,vec3(9.))*sign(p); vec3 w=vec3(vn(p*4.+3.),vn(p*4.+17.),vn(p*4.+31.))-.5;
    return normalize(k+w*.34);
  }
  vec3 look(vec3 d,float s){                                               // what a ray sees once it is out again
    vec3 w=normalize(turn*d); vec2 px=(gl_FragCoord.xy+w.xy/max(-w.z,.25)*size.y*.085*place.w)/size;
    return mix(env(world,w,vec2(s)),unfinish(texture(behind,clamp(px,.002,.998)).rgb),smoothstep(.45,.80,-w.z));
  }
  void main(){
    vec3 N=normalize(n), V=normalize(vec3(0,0,view.z)-world); vec3 g=vec3(vn(own*5.),vn(own*5.+11.),vn(own*5.+23.))-.5; vec3 M=normalize(N+turn*g*.16);
    float facing=max(dot(M,V),0.), fres=.018+.982*pow(1.-facing,5.);
    vec3 d=normalize(refract(-V,M,1./1.31)*turn), p=own, q0=own; vec3 e=leave(p,d); float len=distance(p,own);
    vec3 out1=refract(d,-e,1.31), seen; if(dot(out1,out1)>.1) seen=look(out1,.04);
    else { vec3 d2=reflect(d,-e), p2=p; vec3 e2=leave(p2,d2); len+=distance(p,p2); vec3 o2=refract(d2,-e2,1.31); if(dot(o2,o2)<.1) o2=reflect(d2,-e2); seen=look(o2,.05)*.92; }
    float cloud=0., crack=0., j=.5, run=distance(p,own);
    for(int i=0;i<7;i++){                                                  // look into the ice: a small white core with streaks of air, and a few fractures
      vec3 q=own+d*run*(float(i)+j)/7.; float core=smoothstep(.36,.04,length(q*vec3(1.,.72,1.)));
      if(core>0.) cloud+=core*smoothstep(.46,.74,vn(q*vec3(16.,3.5,16.)+2.)*.7+vn(q*5.)*.3)*run;
      float s=dot(q,vec3(.62,.35,-.70)), t=dot(q,vec3(-.45,.75,.48))-.12; if(min(abs(s+.05),abs(t+.05))>.08) continue;
      float w=vn(q*5.)*.10, a=abs(s+w), b=abs(t+w);
      crack+=smoothstep(.026,.0,a)*smoothstep(.46,.66,vn(q*3.6+9.))+smoothstep(.020,.0,b)*smoothstep(.5,.64,vn(q*4.4));
    }
    vec3 white=vec3(.93,.965,1.)*(day(N)*.60+day(-N)*.40+.14);
    vec3 c=seen*exp(-tint*len)*(1.-fres);
    c=mix(c,white,clamp(1.-exp(-cloud*2.6),0.,.75)); c=mix(c,white*1.3,clamp(crack*.42,0.,.55));
    c+=env(world,reflect(-V,M),vec2(.012))*fres*1.15;
    o=vec4(finish(c),1);
  }`;
  return {pieceV, pieceF, iceF, common, liquidV, liquidF, studio, wallV, wallF, canV, canF};
})();
