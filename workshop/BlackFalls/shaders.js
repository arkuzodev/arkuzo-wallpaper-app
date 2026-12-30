/* Arkuzo weather engine: the shaders. Places are given as x and y of the picture, 0 to 1, y upwards. */
const VERT = `#version 300 es
out vec2 uv;void main(){uv=vec2(gl_VertexID&1,gl_VertexID>>1)*2.;gl_Position=vec4(uv*2.-1.,0,1);}`;

/* 1. The same place painted in four lights, mixed for this hour and this weather. Runs only when the light changes. */
const MIX = `#version 300 es
precision highp float;in vec2 uv;out vec4 o;
uniform sampler2D day,sunset,grey,night;uniform vec4 part;uniform vec3 dull;   // midday, evening, morning, night; how grey, light under cloud by day, by night
uniform bool above;uniform sampler2D snow;uniform float cover;
vec3 L(sampler2D s){vec3 c=texture(s,uv).rgb;return c*c;}
void main(){
  vec3 d=vec3(0),s=vec3(0),n=L(night),c=n*part.w;
  if(part.x>.001)c+=L(day)*part.x;
  if(part.y+part.z>.001){s=L(sunset);float g=dot(s,vec3(.3,.55,.15));c+=s*part.y*vec3(1.,.95,.93)*.92+(mix(vec3(g),s,.80)*vec3(.72,.80,1.10)*.68+n*.42)*part.z;}
  if(!above&&dull.x>.001){vec3 w=L(grey)*(part.x+part.y*vec3(.60,.53,.54)+part.z*vec3(.55,.57,.66))*dull.y;
    float g=dot(n,vec3(.3,.55,.15));w+=mix(vec3(g),n,.80)*dull.z*part.w;c=mix(c,w,dull.x);}
#ifdef SNOW
  if(!above&&cover>.001){vec3 v=L(snow);float g=dot(v,vec3(.3,.55,.15));                                  // the same place with snow on it, always under cloud
    c=mix(c,v*(part.x+part.y*vec3(.60,.53,.54)+part.z*vec3(.55,.57,.66))*dull.y+mix(vec3(g),v,.6)*vec3(.092,.128,.182)*2.5*dull.z*part.w,cover);}
#endif
  o=vec4(sqrt(clamp(c,0.,1.))+(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)/255.,1);
}`;

/* 2. Northern lights: curtains that stand on two lines above the valley, 1 to 2.6 heights up, seen from the shore. A small picture, used for the sky, the water and the glow on the snow. */
const AURORA = `#version 300 es
precision highp float;in vec2 uv;out vec4 o;uniform sampler2D noise;uniform float t;
const float W=6.2831853e-4;
float n1(float x,float y){return textureLod(noise,vec2(x,y),0.).r;}
// across: distance from the curtain; along: place on it
vec2 curtain(vec2 P,int k){
  float across,along;
  if(k==0){along=P.y;across=P.x-(-1.95+.32*P.y-.017*P.y*P.y);}
  else if(k==1){along=(P.x*1.-P.y*.9)*.74+3.;across=(P.y+1.1*P.x-4.)*.67;}
  else{along=P.x*.8+8.;across=(P.y-7.6-.5*P.x)*.5;}
  if(abs(across)>1.35)return vec2(9.,0.);      // too far for any fold to reach
  float f=float(k)*.31;
  across+=.95*(n1(along*.040+t*.0007+f,.13+f+t*.0002)-.5)+.42*(n1(along*.12-t*.0016,.57+f)-.5)+.10*(n1(along*.36+t*.0023,.21+f)-.5);
  return vec2(across,along);
}
void main(){
  vec2 s=vec2((uv.x*1.2-.6)*1.7777778,max(uv.y*.52,.012));vec3 sum=vec3(0);
  float j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
  const int N=96;
  for(int i=0;i<N;i++){
    float k=(float(i)+.25+.5*j)/float(N),h=1.+1.75*k*k,dh=3.5*k/float(N)+.004;vec2 P=vec2(s.x,1.)*h/s.y;if(P.y>16.)continue;
    for(int c=0;c<3;c++){
      vec2 q=curtain(P,c);float wide=c==2?.18:.060+.075*(h-1.);float d=abs(q.x);if(d>wide*2.6)continue;
      float f=float(c)*.37,ray=n1(q.y*.62+t*.0021+f,.31+t*.0004),fine=n1(q.y*2.1-t*.0036+f,.71)*.62+n1(q.y*5.3+t*.0052+f,.43)*.38,wave=smoothstep(.52,.80,n1(q.y*.16-t*.0085+f*2.3,.87)),patchy=smoothstep(.22,.74,n1(q.y*.085+t*.0011+f*1.7,.05+t*.0005+f));
      float up=h-1.,tall=mix(5.6,2.2,smoothstep(.30,.85,ray*.7+fine*.3));
      float e=exp(-d*d/(wide*wide))*(.20+1.05*ray*ray+1.75*fine*fine*fine)*(.20+.80*patchy)*(1.+.9*wave)*smoothstep(0.,.05,up)*exp(-up*tall);
      if(c==1)e*=smoothstep(-.62,-.22,P.x);
      if(c==0)e*=smoothstep(8.6,5.4,P.y);
      if(c==2)e*=.16;
      vec3 col=mix(vec3(.11,.62,.31),vec3(.33,.17,.44),smoothstep(.28,.95,up+.15*(fine-.5)));
      col+=vec3(.13,.0,.09)*smoothstep(.07,.01,up)*smoothstep(.35,.8,ray*.6+fine*.5);
      sum+=col*e*dh/(s.y*wide+.02);
    }
  }
  float l=sum.g;sum=sum*(.55+.45*smoothstep(0.,1.6,l))+vec3(.16,.10,-.05)*smoothstep(.5,2.6,l);sum=max(sum,0.)*smoothstep(.01,.12,uv.y)*.50;o=vec4(1.-exp(-sum),1);
}`;

/* 3. The picture on the screen. A place can bring its own text for: line, slit, bend (what the wind moves), earth, air, whole. */
const LAKE = `vec3 above(vec2 p,float blur){return lin(textureLod(mirror,vec2(1.-abs(1.-abs(p.x)),(min(p.y,1.)-.49)/.51),max(blur,0.)).rgb);}
vec2 surface(vec2 P,float z,float px){
  float foot=z*z*px;vec2 big=vec2(t*.0100,t*.0060);float patchy=texture(noise,P*vec2(.012,.020)+vec2(t*.0040,t*.0015)).r;
  float blow=(.25+live.x)*smoothstep(.30,.80,patchy);
  vec2 g=(texture(noise,P*vec2(.085,.115)+big).rg-.5)*(.012+.030*blow)+(texture(noise,P*vec2(.31,.62)-big.yx*2.3).gb-.5)*(.026+.080*blow);
  g+=(texture(noise,P*vec2(.75,2.3)+big*vec2(5.,-3.)).rb-.5)*(.052+.095*blow)*exp(-foot*.5)+(texture(noise,P*vec2(1.9,5.6)-big*vec2(9.,7.)).ga-.5)*(.046+.11*blow)*exp(-foot*2.2);
  if(live.y>.01&&z<34.)for(int j=0;j<2;j++){                                  // drops: every cell of the grid gets its own moment
    float cell=j==0?.62:1.15;vec2 c=P/cell+float(j)*3.7,i=floor(c);float r=h1(i+float(j)*11.),many=floor(mix(7000.,13000.,h1(i+5.))),beat=t*many*.0001+r*9.,n=mod(floor(beat),many),a=fract(beat);
    if(h1(i+n*.137)>live.y*.9)continue;
    vec2 q=(fract(c)-.5-(vec2(h1(i+n*.31),h1(i+n*.73))-.5)*.5)*cell;float d=length(q),R=a*.30*cell/.62,e=(d-R)/.040;
    g+=q/max(d,.01)*exp(-e*e)*sin((d-R)*62.)*.30*(1.-a)*(1.-a)*exp(-pow(foot*26.,2.));
  }
  return g;
}
vec3 lake(vec2 s,float px){
  float d=max(HOR-s.y,.0008),z=1./d,dx=(s.x-.5)*WIDE;vec2 P=vec2(dx*z,z),g=surface(P,z,px);
  float edge=line(s.x),ry=max(edge-s.y+2.*(g.y+dx*g.x),.002),rx=dx-2.*(d+g.y)*g.x,rough=clamp(.6+live.x*.9+live.y*1.2,0.,2.6)+.8*smoothstep(.0,.3,d);
  float far=.004+.022*sqrt(d)*(1.+live.x);vec3 m=vec3(0);
  for(int i=0;i<3;i++){float f=float(i)-1.;m+=above(vec2(.5+rx/WIDE,line(.5+rx/WIDE)+max(ry+f*far,.001)),rough-.55)*(i==1?.44:.28);}      // small waves draw reflections out downwards
  float cosine=clamp((d+g.y+dx*g.x)/sqrt(1.+dx*dx+d*d),0.,1.),F=mix(.13,1.,pow(1.-cosine,2.9));
  float close=1.-smoothstep(.2,1.,textureLod(mask,s,5.).g);                    // stones and ice shade the water next to them
  vec3 deep=vec3(.030,.062,.075)*(cloudCol*.10+fogCol*.55);
  vec3 c=m*F*(1.-.38*close)+deep*(1.-F);
  vec4 f=mist(min(.0022/d,5.),0.,s.x);return mix(c,f.rgb,f.a);
}
`;
// part: nothing for the picture itself, 'vertex' or 'fragment' for things that stand in front of it (place.front)
const MAIN = (place, part) => { const own = {line:'return HOR;', bend:'vec2 bend(vec2 p){return p;}', slit:'vec2(.5,HOR+.07),vec2(2.6,7.5)', earth:'vec3 earth(vec2 p,vec4 m,float blur){return lin(blur<.01?texture(land,p).rgb:textureLod(land,p,blur).rgb);}', air:'vec3 air(vec2 p,float blur){return vec3(0);}', whole:'vec3 whole(vec2 s,vec4 m,float px){return scene(s,0.);}', ...place.glsl}, n = v => v.toFixed(5), text = `#version 300 es
precision highp float;precision highp int;
${part ? '' : 'in vec2 uv;out vec4 o;'}
uniform float t;uniform vec2 view,mid,size;
uniform vec2 blown;                         // how far the wind has carried things so far, so a change of wind never makes them jump
uniform sampler2D noise,land,mask,clear,cloud,aurora,mirror;
uniform vec4 lights;                        // aurora, stars, clouds, how much the sun gets through
uniform vec3 glow;                          // light that comes in under the clouds at the end of the valley
uniform vec3 cloudCol,fogCol,fall;          // light on the clouds, colour of the mist, colour of rain and snow
uniform vec4 live;                          // wind, rain, snow, fog
uniform float cover;                        // snow on the ground
uniform sampler2D extra;uniform vec4 own;    // a picture and four numbers only this place has
uniform vec4 bolt;                          // place, seed, power now, afterglow
const float HOR=${n(place.hor)},WIDE=16./9.,LOW=${n(place.low)},ABOVE=${n(place.above ?? place.hor)},CRUST=${n(place.crust ?? place.hor - .014)},LAYERS=${place.layers ? '1.' : '0.'},W=6.2831853e-4;
${place.layers ? '' : '#define HEAPS'}
${place.stars ? '#define STARS ' + n(place.stars) : ''}
vec3 lin(vec3 c){return c*c;}
float h1(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float line(float x){${own.line}}      // where the ground begins

// The painted sky moves towards the viewer: two copies of the picture take turns, so nothing ever jumps back
vec3 drift(sampler2D s,vec2 q,float speed,float blur){
  vec2 v=(q-vec2(.50,-.30))*vec2(.9,.62)+vec2(.10,0.);float a=fract(t*.01),b=fract(t*.01+.5),k=abs(a*2.-1.);
  vec2 A=q-v*speed*(a-.5),B=q-v*speed*(b-.5);
  vec3 x=blur<.01?texture(s,A).rgb:textureLod(s,A,blur).rgb,y=blur<.01?texture(s,B).rgb:textureLod(s,B,blur).rgb;return lin(mix(x,y,k));
}
vec3 shine(vec2 p,float blur){return textureLod(aurora,vec2((p.x+.1)/1.2,(p.y-ABOVE)/.52),max(blur,1.25)).rgb*lights.x;}
float strike(vec2 p){                       // a crooked line down from the clouds with two arms
  float y=1.-p.y,x=(p.x-bolt.x)*WIDE,s=bolt.y,g=0.;
  float way=(texture(noise,vec2(s,y*.55)).r-.5)*.16+(texture(noise,vec2(s+.3,y*2.3)).g-.5)*.050+(texture(noise,vec2(s+.6,y*9.)).b-.5)*.016;
  float d=abs(x-way);g+=.0011/(d+.0009)*smoothstep(.0,.05,p.y-HOR);
  for(int i=0;i<2;i++){float f=float(i),from=.10+.13*f+.08*fract(s*7.),lean=(i==0?.55:-.42)*(y-from);if(y<from||y>from+.15)continue;
    float w=way+lean+(texture(noise,vec2(s+.17+f*.2,y*3.1)).r-.5)*.07*(y-from)*9.+(texture(noise,vec2(s+.5,y*11.)).g-.5)*.012;g+=.0005/(abs(x-w)+.0008)*smoothstep(from+.15,from,y);}
  return g;
}
vec3 bump(vec2 p,vec2 at,vec2 wide){vec2 e=(p-at)*wide;return glow*exp(-dot(e,e));}
vec3 slit(vec2 p){return bump(p,${own.slit});}
float heap(vec2 P){vec2 w=vec2(t*.0004,-t*.0012);return texture(noise,P*.105+w).r*.50+texture(noise,P*.27+w*2.).g*.25+texture(noise,P*.68+w*3.).b*.15+texture(noise,P*1.9+w*4.).a*.10;}
vec3 heaven(vec2 p,float blur){
  vec2 q=vec2(p.x,(p.y-LOW)/(1.-LOW));vec3 c=drift(clear,q,.05,blur);float open=1.;
  // clouds lie on a plane overhead; fewer of them leave gaps
  if(lights.z>.01){
    vec3 g=drift(cloud,q,.16+.12*live.x,blur);float l=dot(g,vec3(.33));
    float on=1.;
#ifdef HEAPS
    if(lights.z<.99){                                                            // single clouds with a sunny and a dark side
      float up=max(p.y-HOR+.10,.05),thin=mix(.80,.20,lights.z);vec2 P=vec2((p.x-.5)*WIDE,.62)/up;float n=heap(P),s=heap(P+vec2(-.16,.20)),thick=smoothstep(thin,thin+.34,n);
      on=smoothstep(thin,thin+.15,n);g=mix(g*.9,vec3(mix(.17,.50,clamp(.45+(n-s)*3.4,0.,1.))*mix(1.25,.78,thick)),smoothstep(1.,.80,lights.z));}
#else
    if(lights.z<.99){float up=max(p.y-HOR+.05,.02);vec2 P=vec2((p.x-.5)*WIDE,.55)/up;
      float n=texture(noise,P*.085+vec2(t*.0006,-t*.0014)).r*.52+texture(noise,P*.21+vec2(t*.0009,-t*.0021)).g*.29+texture(noise,P*.56+vec2(0.,-t*.0036)).b*.19;
      float thin=mix(.80,.12,lights.z);on=smoothstep(thin,thin+.24,n+.10*(l-.2));g=mix(vec3(.24),g+.04,.5)*(.62+.95*smoothstep(thin+.40,thin+.04,n));}
#endif
    c=mix(c,g*cloudCol,on);open=1.-on*mix(1.,.55,smoothstep(.16,.40,l));
    c+=slit(p)*on*(.55+.9*l);
    if(bolt.w>.001){vec2 e=(p-vec2(bolt.x,.98))*vec2(WIDE,1.7);c+=vec3(.70,.78,1.)*bolt.w*(.16+l*2.2)*(exp(-dot(e,e)*5.)*1.5+.14)*on;}
  }
  if(lights.y>.01&&blur<.5){
    vec2 r=p*vec2(WIDE,1.)*96.,i=floor(r),f=fract(r)-.5;float k=h1(i);vec2 at=(vec2(h1(i+7.),h1(i+3.))-.5)*.7;
    float big=pow(fract(k*57.),5.);float s=step(.74,k)*exp(-dot(f-at,f-at)*mix(430.,170.,big))*(.07+.9*big);
    c+=mix(vec3(.70,.82,1.),vec3(1.,.88,.74),fract(k*31.)*.6)*s*lights.y*open*open*open*open*(.78+.22*sin(t*W*floor(3000.+12000.*k)))*smoothstep(.02,.22,p.y-HOR);
  }
#ifdef STARS
  if(lights.y>.01&&blur<.5&&open>.02){                                           // far from any town: thousands of faint stars and the Milky Way
    vec2 q=vec2((p.x-.5)*WIDE,p.y-.60);float a=dot(q,vec2(.53,-.85)),l=dot(q,vec2(.85,.53)),wob=(texture(noise,vec2(l*.33,.2)).r-.5)*.17,band=exp(-pow((a+wob+.06)/.125,2.));
    float n=texture(noise,vec2(l,a)*.62+.3).g*.40+texture(noise,vec2(l,a)*1.7).b*.32+texture(noise,vec2(l,a)*4.3).r*.28,rift=exp(-pow((a+wob+.055)/.030,2.)),dust=smoothstep(.36,.62,n+.10*rift)*exp(-pow((a+wob+.05)/.062,2.)),near=smoothstep(.0,.20,p.y-HOR);
    float core=exp(-pow((a+wob+.06)/.055,2.)),cloudy=.20+1.9*n*n;
    vec3 f=(mix(vec3(.62,.72,1.),vec3(1.,.93,.86),core)*(band*.046+core*.092)*cloudy+vec3(.10,.03,.05)*core*smoothstep(.55,.75,texture(noise,vec2(l,a)*2.9+.6).g)*.25)*(1.-.90*dust);
    for(int i=0;i<2;i++){vec2 r=p*vec2(WIDE,1.)*(i==0?250.:430.),c0=floor(r),e=fract(r)-.5;float k=h1(c0+float(i)*17.);vec2 at=(vec2(h1(c0+7.),h1(c0+3.))-.5)*.6;
      f+=mix(vec3(.72,.84,1.),vec3(1.,.90,.78),fract(k*31.))*step(1.-(.16+.52*band)*(i==0?.55:.8),k)*exp(-dot(e-at,e-at)*(i==0?34.:22.))*(.035+.21*pow(fract(k*57.),6.))*(1.-.7*dust);}
    c+=f*lights.y*open*open*near*STARS;
  }
#endif
  if(lights.y>.5&&blur<.5){                                                      // now and then a shooting star
    float n=floor(t/19.),a=fract(t/19.)*19./.75,k=h1(vec2(n,3.7));
    if(a<1.&&k>.45){vec2 from=vec2(.18+.62*h1(vec2(n,9.1)),.80+.17*h1(vec2(n,5.3))),way=vec2(k>.72?.17:-.17,-.075)*WIDE*.6,e=(p-from)*vec2(WIDE,1.),dir=normalize(way);float len=length(way),head=a*len*1.25,s=dot(e,dir),d=abs(dot(e,vec2(-dir.y,dir.x)));
      c+=vec3(.80,.90,1.)*exp(-d*d*9e5)*smoothstep(head-.13,head,s)*step(s,head)*sin(3.14*a)*open*open*lights.y;}
  }
  if(lights.x>.001)c+=shine(p,blur*.7)*mix(.26,1.,open)*(1.+.5*live.z);
  if(bolt.z>.001)c+=vec3(.80,.86,1.)*strike(p)*bolt.z;
  return c;
}
// Mist: more of it the farther away, thickest just above the water, in banks that drift past
vec4 mist(float km,float up,float x){
  float f=live.w;if(f<.003)return vec4(0);
  float k=mix(1.6,km,LAYERS);                                                    // the pattern may only jump where the depth does
  float n=texture(noise,vec2(x*.42/(.35+k*.25)+(t+blown.x)*.0011,up*1.3-t*.0003+k*.21)).r*.6+texture(noise,vec2(x*1.25/(.35+k*.25)+(t+blown.x)*.0023,up*3.1+k*.4)).g*.4;
  float bank=exp(-max(up,0.)*mix(15.,2.2,min(1.,f)))*smoothstep(.20,.78,n);
  float veil=smoothstep(.085,.0,abs(up-.075-.10*(texture(noise,vec2(x*.23+t*.0002+k*.37,.4)).b-.3)))*smoothstep(.42,.72,n)*min(1.,f*3.)*smoothstep(.6,1.6,km)*step(km,7.5);
  float a=1.-exp(-km*(f*f*.62+f*.10+bank*f*1.5)-veil*1.1);
  return vec4(fogCol*(.80+.40*n+.22*veil)+slit(vec2(x,HOR+up))*.55*min(1.,f*2.5),min(a,.985));
}
${own.bend}
// shadows of the clouds, where there are gaps between them
vec3 shadows(vec2 p,float km){
  float gaps=lights.z*(1.-lights.z)*4.*(1.-lights.y);if(gaps<=.02)return vec3(1);
  vec2 P=vec2((p.x-.5)*(.7+km),km*.8+(p.y-HOR)*3.)*.115;return mix(vec3(1.),vec3(.50,.54,.62),smoothstep(.40,.62,texture(noise,P+vec2(t*.0014,t*.0004)).r)*gaps*.85);
}
//END-OF-SHARED
${own.earth}
${own.air}
vec3 ground(vec2 p,float blur,out float solid,out float km){
  vec2 rim=smoothstep(0.,.03,p)*smoothstep(0.,.03,1.-p);p=mix(p,bend(p),rim.x*rim.y);      // nothing may be fetched from beyond the picture
  vec4 m=blur<.01?texture(mask,p):textureLod(mask,p,blur);solid=m.r;km=m.a*m.a*8.;
  vec3 c=earth(p,m,blur);
  if(lights.x>.001)c+=c*textureLod(aurora,vec2(p.x*.5+.25,.55),6.).rgb*lights.x*(p.y>HOR?.9:1.3);
  c*=shadows(p,km);
  if(blur<.01&&cover>.5&&p.y<CRUST&&live.y<.1){                                              // the crust of the snow glitters
    vec2 r=p*vec2(WIDE,1.)*430.,i=floor(r),e=fract(r)-.5;float k=h1(i),l=dot(c,vec3(.33));
    if(k>.965)c+=(l*2.2+.05)*smoothstep(.10,.34,l/(lights.w*(1.-lights.y)*1.2+.25))*exp(-dot(e,e)*26.)*pow(max(sin(t*W*floor(500.+1700.*fract(k*91.))+k*400.),0.),14.)*mix(.5,1.6,lights.w);
  }
  return c*(1.+bolt.w*2.4*vec3(.8,.9,1.1));
}
vec3 scene(vec2 p,float blur){
  p.x=1.-abs(1.-abs(p.x));vec3 c=vec3(0);float solid=0.,km=0.;vec3 g=ground(p,blur,solid,km);
  float up=max(p.y-line(p.x),LAYERS-1.);
  if(solid<.997){c=heaven(vec2(p.x,min(p.y,1.)),blur);vec4 f=mist(8.,up,p.x);c=mix(c,f.rgb,f.a*smoothstep(.75,.0,up-.25*live.w));
    c+=air(p,blur);}
  if(solid>.003){vec4 f=mist(km,up,p.x);c=mix(c,mix(g,f.rgb,f.a),solid);}
  return c;
}
${place.lake ? LAKE : ''}${own.whole}
float turns(float v){return floor(v*39.0625+.5)/39.0625;}                       // cells per second, so that the 256 cells come round exactly when the clock starts over
float drops(vec2 s){                                                            // rain, three distances
    float r=0.;for(int j=0;j<3;j++){float f=float(j),k=44.+38.*f;vec2 q=vec2((s.x*WIDE+s.y*(.045+.10*live.x))*k+f*9.,s.y*(3.4+1.5*f)+t*turns(5.2-.7*f));vec2 i=vec2(floor(q.x),0.);q.y+=h1(i+f)*7.;i.y=mod(floor(q.y),256.);
      float on=step(h1(i+f*3.),live.y*.42),e=abs(fract(q.x)-.5),v=fract(q.y);r+=on*smoothstep(.085+.03*f,.0,e)*smoothstep(.12,.40,v)*smoothstep(.66,.42,v)*(.066-.012*f)*(.4+.6*h1(i+9.));}
    return r;
}
float flakes(vec2 s){                                                           // snow: far flakes small and slow, near ones large and out of focus
    float a=0.;for(int j=0;j<7;j++){
      float f=float(j),k=j<5?118.-22.*f:j==5?13.:6.;
      vec2 q=vec2(s.x*WIDE,s.y);q.x+=.012*sin(t*W*floor(700.+130.*f)+s.y*(5.+f));
      float side=(1.+.16*f)*k,down=(j<5?.034+.013*f:.13+.05*(f-5.))*k;
      q=q*k+f*17.3+vec2(t*turns(.010*side)+blown.y*turns(.10*side),t*turns(down)+blown.x*turns(.3*down));vec2 i=mod(floor(q),256.),b=fract(q)-.5;float r=h1(i+f*5.);if(r>min(.95,live.z*(j<5?.60-.06*f:.22)))continue;
      vec2 at=(vec2(h1(i+1.7),h1(i+8.1))-.5)*.62;at.x+=.10*sin(t*W*floor(2000.+3000.*r)+r*40.);
      float r4=h1(i+4.4),big=j<5?mix(.07,.185,r4*r4):mix(.10,.17,r4),e=length((b-at)*vec2(1.,.86+.2*r));
      a+=smoothstep(big,big*(j<5?.10:.0),e)*(j<5?.40+.09*f:.15)*(.35+.65*h1(i+2.2));
    }
    return min(a,.9);
}
#ifdef MIRROR
void main(){o=vec4(sqrt(max(scene(vec2(uv.x,.49+.51*uv.y),1.05),0.)),1);}      // what the water sees, drawn once and small
#else
#ifdef FALLING
void main(){                                                                    // rain and snow alone, for places with things in front of the picture
  vec2 s=(uv-.5)*view+mid;float a=0.;vec3 c=vec3(0);
  if(live.y>.01){a=min(1.,drops(s)*2.);c=sqrt(fall*1.5*(1.+3.*bolt.w)+.08)*a;}
  if(live.z>.005){float k=flakes(s);c=mix(c,sqrt(fall*(1.+2.*bolt.w)),k);a+=k*(1.-a);}
  o=vec4(c,a);
}
#else
void main(){
  vec2 s=(uv-.5)*view+mid;vec3 c=whole(s,texture(mask,s),view.y/size.y);
#ifndef DRY
  if(live.y>.01)c+=fall*drops(s)*1.5*(1.+3.*bolt.w);
  if(live.z>.005){vec3 lit=fall*(1.+2.*bolt.w);c=mix(c,max(lit,c+lit*.35),flakes(s));}
#endif
  c=sqrt(max(c,0.));
  o=vec4(c+(h1(gl_FragCoord.xy*.0137+fract(t))-.5)/200.,1);
}
#endif
#endif`; return part ? text.split('//END-OF-SHARED')[0] + place.front[part] : text; };
