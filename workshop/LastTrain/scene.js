// A mountain pass around the clock. The crossing runs along world X, rails at Y=0.
// The light of each hour: tint of everything the sky lights, sun on the snow, sun on the peaks, sky from the
// horizon to the top, cloud streaks, afterglow, sky and sun in the mist, far air, overcast sky.
const HOURS={
  evening:[1,1,1, .52,.35,.29, 1.02,.44,.27, 1,.616,.49, .306,.449,.774, .091,.165,.49, 1,.69,.55, 1,1,1, 1,1,1, 1,.52,.34, 1,1,1, .4,.45,.6],
  morning:[1.42,1.2,1, .86,.55,.36, 1.12,.68,.42, 1,.8,.6, .66,.72,.86, .26,.42,.72, 1,.84,.68, 1.05,.95,.9, 1.35,1.2,1.05, 1,.68,.44, 1.42,1.22,1.05, .62,.66,.73],
  midday:[1.95,1.58,1.14, .95,.86,.72, .95,.87,.76, .72,.84,.97, .36,.58,.9, .1,.27,.62, .95,.97,1, 0,0,0, 1.7,1.52,1.24, .7,.7,.66, 1.75,1.56,1.27, .8,.84,.89],
  night:[.31,.39,.54, .17,.23,.36, .2,.28,.44, .12,.18,.33, .05,.09,.21, .012,.028,.09, .15,.2,.34, 0,0,0, .27,.32,.43, .1,.15,.27, .26,.32,.45, .1,.125,.19]
};
const HOUR={Morning:'morning',Midday:'midday',Evening:'evening',Night:'night'};
// Clouds over the sky, snowfall, wind and mist. Rain would be snow up here.
const WEATHER={Clear:[0,0,.6,.8],'Light snow':[.12,.4,1,1],Cloudy:[.9,.12,1,1.1],Snowstorm:[1,1.7,4.2,1.9],Fog:[.75,.08,.5,3]};
function outside(){
  const now=window.Sky?.now();
  if(!now)return WEATHER['Light snow'];
  const w=Sky.fromCode(now.code),fall=Math.max(w.snow,w.rain);
  return [w.grey,fall+.1*w.grey,.4+w.wind*(fall>1?2.4:1),.8+.3*w.grey+2.2*w.fog+.6*Math.max(0,fall-.6)];
}
const scene={
  choices:{weather:['Light snow','Auto (Live)','Clear','Cloudy','Snowstorm','Fog'],time:['Auto (Clock)',...Object.keys(HOUR)]},
  skins:['alpine','bark','pier','crag'],
  flakes:40, // where the snowfall is in the look
  gust(cfg,look){return cfg.wind*.016*look[38];},
  // Three numbers per line, in the order of the LOOK names in the shader.
  plan(cfg){
    const live=window.Sky?.now(),hour=HOUR[cfg.time];
    const share=hour?{[hour]:1}:Sky.light(Date.now(),live?.rise,live?.set);
    const c=HOURS.night.map((_,i)=>Object.keys(HOURS).reduce((sum,h)=>sum+(share[h]||0)*HOURS[h][i],0));
    const [grey,fall,wind,mist]=cfg.weather==='Auto (Live)'?outside():WEATHER[cfg.weather];
    const snow=fall*cfg.snow/55,storm=Math.min(1,Math.max(0,snow-.55)*.9),cover=Math.max(grey,storm),over=c.slice(33);
    // An overcast sky is one even grey and takes the sun with it.
    for(const at of [3,6,21,27])for(let i=0;i<3;i++)c[at+i]*=1-(at===27?.75:.94)*cover;
    for(const [at,k] of [[9,1.04],[12,.98],[15,.84],[18,1.1]])for(let i=0;i<3;i++)c[at+i]+=(over[i]*k-c[at+i])*cover;
    const stars=((share.night||0)*1.7+(share.evening||0)+(share.morning||0)*.2)*(1-cover);
    return [...c,cover,storm,wind,mist*(1+storm*.5),Math.min(1.9,snow),stars];
  },
  defaults:{time:'Auto (Clock)',weather:'Light snow',train:true,speed:50,interval:18,snow:55,wind:35,mist:50,fps:48,zoom:0,camera:55,angle:50},
  range:.21,distance:190,height:10,target:[0,9,0],yaw:-.19,lift:6,focal:3.05,
  build({grid,box,tube,pt,tri,quad,random:r,noise,fbm,TAU,shadowStart,layer,prop,field}){
    const dark=0x172849, steel=0x384867, frost=0x93afe3;
    const bell=x=>Math.exp(-x*x);
    // Eroded high range. Its light, snow and hollows are baked into the top half of the model texture.
    field('range',0xffffff,1,(u,v,h)=>h-140*Math.max(0,1-v*13));
    function river(z){return 44+.11*z+7*Math.sin(z*.054)+3*Math.sin(z*.11);}
    function height(x,z){
      const slope=Math.abs(x-river(z));
      const cut=1-bell(slope/(29+Math.max(0,z)*.092));
      const rough=fbm(x*.026,z*.019)*22+fbm(x*.066,z*.067)*4;
      const ridges=19*bell((z-123-x*.44)/51)+17*bell((z-306+x*.56)/71)
        +6*bell((z+82+x*.3)/29);
      const rim=45+Math.max(0,z)*.065+53*fbm(x*.005,z*.008)+ridges;
      const valley=-55+cut*rim+61*bell((z-382-x*.24)/79)*bell((x-100)/115)+rough+Math.max(0,z-281)*.16-17*bell((z+102)/48)*cut+Math.max(0,Math.abs(x)-131)*.084;
      const y=Math.min(valley,-2+Math.max(0,Math.abs(z)-5)*1.32);
      // A levelled shelf carries the station.
      const pad=Math.max(0,1-Math.max(0,Math.hypot((x-101)/1.5,z-7)-11)/17),k=pad*pad*(3-2*pad);
      return y+(-1.1-y)*k;
    }
    layer();shadowStart();
    grid(286,216,(u,v,emit)=>{
      const x=(u-.5)*930,z=-244+v*805;
      emit(x,height(x,z),z,0x5979ad,2);
    });
    grid(36,124,(u,v,emit)=>{
      const z=v*470-193;
      emit(river(z)+(u-.5)*61,-49+.1*noise(u*12,v*40),z,0x6a93c4,3);
    });

    // Tapered needle sprays, with snow accumulating on the upper branches.
    function pine(x,y,z,h,lod){
      const width=h*(.14+r()*.092)*(lod===3?.92:1.);
      if(lod===0){
        // The camera only sways a little, so one picture that roughly faces it is enough.
        const a=(r()-.5)*.9+Math.atan2(x+36,-187-z)+Math.PI,seed=Math.floor(r()*255);
        grid(1,1,(u,v,emit)=>{
          const span=(2*u-1)*h*.21;
          emit(x+span*Math.cos(a),y+v*h,z+span*Math.sin(a),
            (u*255<<16)|(v*255<<8)|seed,8);
        });
        return;
      }
      tube([x,y-1,z],[x,y+h*.988,z],h*.024,h*.002,0x24304c,4,lod===3?8:4);
      const layers=lod===3?20:13, count=lod===3?9:7;
      for(let j=0;j<layers;j++){
        const s=j/layers;
        const cy=y+h*(1-s*.84);
        const len=width*(.21+Math.pow(s,.76))*(lod===3?1.12+.31*Math.sin(j*1.68):1);
        const start=r()*TAU;
        for(let k=0;k<count;k++){
          let a=start+TAU*(k+r()*.56)/count;
          // Boughs pointing straight at the camera only show smeared needles.
          if(lod===3)a+=.5*Math.sin(2*(a-Math.atan2(-187-z,-36-x)));
          const dx=Math.cos(a),dz=Math.sin(a),l=len*(.55+r()*.57);
          const drop=l*(-.09+.38*r())+h*.011;
          if(r()<(lod===3?.24:.1))continue;
          // Curved twig clusters follow each bough in 3D. Vary their roll,
          // length, snow load and how deeply they hang beneath the crown.
          const brightness=Math.floor(89+r()*142);
          const roll=(r()-.5)*1.41;
          const thick=l*(.43+.34*r());
          const sag=l*(.02+.18*r());
          grid(lod===3?5:2,2,(u,v,emit)=>{
            const cross=(v-.42)*thick;
            const lateral=cross*Math.sin(roll)+.083*l*Math.sin(3.14*u);
            const py=cy-drop*u-sag*u*(1-u)-cross*Math.cos(roll);
            emit(x+dx*l*u-dz*lateral,py,z+dz*l*u+dx*lateral,
              (Math.round(255*u)<<16)|(Math.round(255*v)<<8)|brightness,7);
          });
        }
      }
    }
    const clear=(x,z)=>Math.abs(x-101)<13&&z>-9&&z<16;
    for(let i=0;i<27500;i++){
      const x=(r()-.5)*820,z=r()*577-41,y=height(x,z);
      if(y< -48||Math.abs(z)<6||clear(x,z))continue;
      if(Math.abs(x)>196+z*.96)continue;
      pine(x,y-.8,z,4+r()*8,0);
    }
    // Fill the winding river banks with overlapping stands, leaving clearings.
    for(let i=0;i<3850;i++){
      const z=-113+r()*184,x=(r()-.5)*245,y=height(x,z);
      if(y< -47||Math.abs(z)<7||clear(x,z)||noise(x*.067,z*.053)<.24)continue;
      pine(x,y-1,z,4+10*r(),0);
    }
    layer();
    for(let i=0;i<765;i++){
      const z=-145+r()*154,x=(r()-.5)*329;
      if(Math.abs(x-37)<25||Math.abs(z)<7||z< -122||clear(x,z))continue;
      const y=height(x,z);
      if(y> -51)pine(x,y-1,z,6+10*r(),i%3===0?2:0);
    }
    for(const [x,z,h] of [[-53,-121,70],[-60,-129,70],[-57,-99,32],[-44,-103,26],[-73,-95,32],[65,-96,19]]){
      const y=height(x,z);
      pine(x,y-1,z,Math.max(h,(x< -51?48:-9)-y),3);
    }

    // Snowy crags break through the forest. The station waits beyond the bridge.
    for(const [x,z,size,yaw] of [[-52,118,17,.5],[-78,132,21,2.4],[118,134,19,-.5],[140,150,24,1.1]])
      prop('cliff',22,[x,Math.min(height(x,z),height(x-size*.8,z-size),height(x+size*.8,z-size))-1,z],size,yaw);
    prop('station',21,[101,-1.25,11.4],6.6,0);

    // Sparse rock outcrops along the banks break up the snowy waterline.
    for(let i=0;i<850;i++){
      const z=185*r()-72,x=river(z)+(r()-.5)*31;
      const y=height(x,z);
      if(y< -51||y> -43)continue;
      const size=.25+r()**2*1.47;
      grid(7,4,(u,v,emit)=>{
        const angle=TAU*u;
        const rad=size*Math.cos(v*1.57)*(1+.15*Math.sin(3*angle));
        emit(x+rad*Math.cos(angle),y+size*(Math.sin(v*1.57)-.22),
          z+rad*.7*Math.sin(angle),v>.49?frost:steel,2);
      });
    }
    // Shallow steel arch, spandrel posts and braced side spans.
    const supports=[-180,-148,-116,-84,-52,-20,8,68,96,124,152,180];
    for(const x of supports){
      box(x,-34,0,2.1,65,4.7,0x39476a,6);
      box(x,-2.16,0,3.8,1.52,5.6,steel,6);
      box(x,-1.59,0,4.6,.39,6.35,frost,5);
      for(const side of [-1,1])for(const z of [-2.25,2.25]){
        tube([x,-5,z],[x+side*4,-1.4,z],.41,.2,steel,5,5);
        box(x+side*.86,-34,z,.26,63,.32,0x273650,5);
      }
    }
    const arch=x=>-2.6-7.3*((x-38)/30)**2;
    for(const z of [-2.35,2.35]){
      for(let x=8;x<68;x++){
        tube([x,arch(x),z],[x+1,arch(x+1),z],.55,.55,steel,5,8);
        if((x-8)%4===0){
          box(x,(arch(x)-1.4)*.5,z,.24,-arch(x)-1.4,.33,steel,5);
          tube([x,arch(x),z],[x+4,-1.55,z],.09,.09,steel,5,4);
        }
      }
      for(let x=-180;x<180;x+=3)box(x,-1.52,z,.29,1.56,1.11,dark,5);
    }
    box(0,-1.21,0,360,1.17,6.1,0x475675,5);
    box(0,-.55,0,360,.32,7.15,frost,5);
    for(const sign of [-1,1]){
      box(0,-.18,sign*.91,360,.33,.15,steel,5);
      box(0,.62,sign*3.24,360,.067,.067,dark,5);
      for(let x=-170;x<170;x+=2.6)box(x,.11,sign*3.24,.065,1.12,.065,dark,5);
    }
    for(let x=-165;x<166;x+=33){
      box(x,3.62,2.76,.18,8.35,.18,dark,5);
      tube([x,7.3,2.76],[x,7.3,-1],.07,.07,steel,5,4);
      tube([x,6.1,2.76],[x,7.3,.25],.055,.055,steel,5,4);
      for(let j=0;j<8;j++){
        const at=k=>[x+33*k/8,7.24-.66*Math.sin(k*Math.PI/8),0];
        tube(at(j),at(j+1),.038,.038,dark,5,3);
      }
    }
    // Level contact wire under the sagging carrier, held by droppers.
    tube([-180,6.36,0],[180,6.36,0],.03,.03,dark,5,3);
    for(let x=-165;x<165;x+=33)for(let j=1;j<8;j++)
      tube([x+33*j/8,6.36,0],[x+33*j/8,7.24-.66*Math.sin(j*Math.PI/8),0],.017,.017,dark,5,3);

    // Two railcars, back to back. Ids 10 and 20 travel with the train.
    prop('railcar',20,[-7.14,-.02,0],7.55,0);prop('railcar',20,[7.14,-.02,0],7.55,Math.PI);
    box(0,.75,0,.9,.2,.3,0x232c3f,10);
  },
  common:`
    uniform float train,mist,wind;
    uniform highp sampler2DShadow shadowMap;
    #define TINT look[0]
    #define SUN look[1]
    #define PEAKS look[2]
    #define LOW look[3]
    #define MIDDLE look[4]
    #define HIGH look[5]
    #define CLOUD look[6]
    #define FLARE look[7]
    #define VEIL look[8]
    #define VEILSUN look[9]
    #define AIR look[10]
    #define OVERCAST look[11]
    #define COVER look[12].x
    #define STORM look[12].y
    #define GUST look[12].z
    #define MIST look[13].x
    #define STARS look[13].z
    #define THICK (.0008+.0011*STORM)
    // Lamps pale in daylight.
    float lamps(){return 1.-.72*smoothstep(1.1,1.8,TINT.r)+.7*(1.-smoothstep(.35,.9,TINT.r));}
    const float groundOffset=55.;
    const vec3 sun=vec3(-.669,.451,.59);
    vec3 movePoint(vec3 p,int id){
      if(id==10||id==20)p.x+=train>.5?trainX:800.;
      if(id==4 || id==7)p.x+=wind*GUST*.00082*sin(t*1.14+p.x*.39+p.z*.21)*sin(p.y*.35);
      return p;
    }
    vec4 lightClip(vec3 w){
      vec3 right=normalize(cross(sun,vec3(0,1,0)));
      return vec4(dot(right,w)/203.,dot(cross(right,sun),w)/142.,-dot(sun,w)/430.,1.);
    }

    vec3 halo(vec3 v,float d){
      if(train<.5||v.z<=.001)return vec3(0.);
      float z=-eye.z/v.z;
      vec2 q=eye.xy+v.xy*z-vec2(trainX,2.3);
      float away=length(vec2(max(abs(q.x)-14.,0.),q.y*1.15));
      vec3 c=vec3(1.,.47,.16)*(.2*exp(-away*.42)+.07*exp(-away*.11));
      // The headlight reaches into the snowy air ahead.
      float ahead=-14.6-q.x;
      if(ahead>0.)c+=vec3(1.,.78,.5)*.34*exp(-pow((q.y+.8+.03*ahead)/(.45+.085*ahead),2.)-ahead*.055)*(.3+.7*noise2(vec2(q.x*.6+t*1.3,q.y*1.4-t*.8)));
      return c*lamps()*(.5+mist*.01)*smoothstep(z-9.,z+6.,d);
    }
    float shadowAt(vec3 w){
      vec3 uv=lightClip(w).xyz*.5+.5;
      if(any(lessThan(uv,vec3(.001)))||any(greaterThan(uv,vec3(.999))))return 1.;
      uv.z-=.0003;
      return .25*(texture(shadowMap,uv+vec3(.00028,.00028,0.))+
        texture(shadowMap,uv+vec3(-.00028,.00028,0.))+
        texture(shadowMap,uv+vec3(.00028,-.00028,0.))+
        texture(shadowMap,uv+vec3(-.00028,-.00028,0.)));
    }
    // Clear evening air. It stays when the mist is switched off.
    vec3 distantAir(float d){return AIR*mix(vec3(.24,.33,.58),vec3(.4,.49,.74),smoothstep(170.,900.,d));}
    vec3 atmosphere(vec3 v){
      float y=max(.06,v.y);
      vec3 c=mix(LOW,MIDDLE,smoothstep(.067,.181,y));
      c=mix(c,HIGH,smoothstep(.19,.62,y));
      vec2 uv=vec2(4.*v.x,3.*v.y+v.x*.13+noise2(v.xy*5.)*.08);
      float n=fb(uv*vec2(.86,5.4)+vec2(.014*t,1.79));
      float cirrus=fb(uv*vec2(2.63,12.1)+.022*t);
      c=mix(c,CLOUD,smoothstep(.46,.71,n*.46+cirrus*.54)*.6*exp(-abs(y-.105)*14.));
      c*=1.+COVER*.55*(fb(uv*vec2(.7,2.2)+.01*t)-.5);
      c+=FLARE*vec3(.28,.11,.041)*exp(-length(vec2(v.x-.09,y-.115))*8.);
      float veil=fb(uv*vec2(4.,38.)+.008*t+cirrus*.78);
      c+=FLARE*vec3(.33,.145,.05)*smoothstep(.5,.71,veil)*exp(-abs(y-.129)*26.);
      vec2 field=vec2(atan(v.x,v.z),v.y)*92.,cell=floor(field);
      float star=noise2(cell+.5);
      vec2 spot=fract(field)-.5-.6*(vec2(noise2(cell+31.5),noise2(cell+77.5))-.5);
      float twinkle=.75+.25*sin(t*(.7+2.*star)+star*90.);
      c+=STARS*vec3(.86,.92,1.)*step(.86,star)*(star-.8)*5.2*twinkle*exp(-dot(spot,spot)*260.)*smoothstep(.17,.33,y)*(1.-.7*cirrus);
      if(STARS>1.){
        // A moon a little past half over the valley.
        vec3 m=normalize(vec3(.03,.215,1.)),q=v-m;
        float gone=length(q)/.0125,lit=smoothstep(-.25,.35,dot(q,normalize(vec3(-.7,.45,0.)))/.0125+.35);
        float moon=min(1.,(STARS-1.)*1.6);
        c=mix(c,vec3(.9,.93,1.)*(.62+.5*noise2(q.xy*330.+9.))*(.05+.95*lit),moon*smoothstep(1.,.88,gone)*(1.-.55*cirrus));
        c+=moon*vec3(.3,.38,.56)*(.42*exp(-gone*.35)+.17*exp(-gone*.07))*(.7+.6*cirrus);
      }
      return c;
    }
    // The mist is a camera-aligned volume. Each slice holds the light scattered towards the eye
    // and the share of the scene that still shines through, summed up from the eye to that depth.
    const float SLICES=32.;
    float sliceDepth(float k){return 60.+1340.*pow(max(k,0.)/SLICES,1.4);}
#ifdef FRAGMENT
    uniform sampler2DArray fogEven,fogOdd;
    vec4 fogSlice(vec2 uv,int k){
      if(k<0)return vec4(0.,0.,0.,1.);
      return (k&1)==0?textureLod(fogEven,vec3(uv,float(k>>1)),0.):textureLod(fogOdd,vec3(uv,float(k>>1)),0.);
    }
    vec3 throughMist(vec3 c,vec3 w){
      float depth=dot(basis[2],w-eye);
      float s=SLICES*pow(sat((depth-60.)/1340.),1./1.4)-1.;
      int k=int(floor(s));
      vec2 uv=gl_FragCoord.xy/resolution;
      vec4 fog=mix(fogSlice(uv,k),fogSlice(uv,min(k+1,int(SLICES)-1)),s-floor(s));
      return c*fog.a+fog.rgb;
    }
#endif

#ifdef FRAGMENT
    vec3 forest(vec3 w,float seed,float dust){
      float d=distance(w,eye);
      vec3 c=mix(vec3(.02,.042,.1),vec3(.43,.58,.9),smoothstep(.1,.85,dust))*TINT;
      c+=SUN*.3*smoothstep(.35,.9,dust);
      c*=.5+.5*seed;
      c=mix(c,distantAir(d),1.-exp(-d*THICK));
      return throughMist(c,w)+halo(normalize(w-eye),d);
    }

    vec3 needles(vec3 w,vec3 pigment,float strength){
      float exposure=shadowAt(w)*.5+.55;
      float sunlit=pow(sat(pigment.g),1.46);
      vec3 c=mix(vec3(.026,.06,.113),vec3(.56,.723,1.),sunlit);
      c=(c*TINT+SUN*.3*sunlit*(exposure-.55))*exposure*(.56+.73*strength);
      float depth=distance(eye,w);
      float haze=1.-exp(-depth*THICK);
      return throughMist(mix(c,AIR*vec3(.3,.39,.64),haze),w);
    }
    // Dusk around the train: pale snow below, darkening blue above.
    vec3 surroundings(vec3 r){
      vec3 c=mix(vec3(.34,.4,.6),vec3(.1,.16,.4),smoothstep(0.,.75,r.y));
      c=mix(vec3(.2,.245,.4),c,smoothstep(-.12,.06,r.y));
      return c*TINT+FLARE*vec3(.62,.3,.17)*exp(-abs(r.y-.1)*9.)*smoothstep(.1,.9,r.z);
    }
    // Railcars (20), station (21) and crags (22): baked colour, with lit windows and lamps in alpha.
    vec3 model(vec3 w,vec3 n,vec2 uv,int id,float sunlight){
      vec4 m=texture(modelMap,uv);
      if(id==22){
        // The scan is smooth up close. Its bare flanks get real fractured rock.
        float k=cover(w,n,3.,22.,1.3,distance(w,eye)).x;
        m.rgb=mix(vec3(.4,.41,.45)*(.2+1.5*k),m.rgb*(.86+.3*k),smoothstep(.25,.75,n.y+.35*(m.g-.5)));
        m.a=0.;
      }
      float lit=sat((m.a-.1)/.9),up=n.y*.5+.5;
      vec3 c=m.rgb*mix(vec3(.4,.47,.72),vec3(.98,1.07,1.3),up)*TINT+m.rgb*SUN*sunlight;
      if(id==20){
        c=mix(c,c*vec3(1.75,1.08,1.02),smoothstep(.08,.3,m.r-m.b));
        // Wet paint and glass mirror the dusk.
        vec3 view=normalize(w-eye);
        c+=surroundings(reflect(view,n))*(.05+.6*pow(1.-sat(dot(n,-view)),4.))*(1.-lit);
      }
      return mix(c,(m.rgb*.8+.24)*vec3(1.5,1.14,.68)*(.4+.6*lamps()),lit);
    }
    vec3 shade(vec3 w,vec3 n,vec3 albedo,int id){
      float d=distance(w,eye);
      float facing=max(0.,dot(n,sun));
      float vis=d<460.?shadowAt(w):1.;
      float tex=fb(w.xz*.7+w.yy*.39);
      vec3 c=albedo*(.46+.33*n.y+tex*.27)*TINT+albedo*SUN*facing*vis;
      if(id==1){
        // x: last sunlight, y: snow, z: open sky
        vec3 baked=texture(modelMap,vec2(w.x/2950.+.5,(w.z-340.)/2320.)).xyz;
        // Real cliffs and couloirs break up the baked snow.
        vec3 m=n;vec2 k=cover(w,m,0.,520.,1.5,d);
        baked.y=sat(baked.y+(k.x-.5)*1.25);
        baked.x*=sat(1.+2.2*dot(m-n,sun));
        c=mix(vec3(.05,.1,.21),vec3(.47,.63,.94),baked.y)*(.22+.92*baked.z)*(.68+.55*k.x)*TINT;
        c+=PEAKS*mix(vec3(.35,.34,.37),vec3(1.),baked.y)*baked.x*smoothstep(30.,190.,w.y);
      }else if(id==2){
        vec3 m=n;vec2 k=cover(w,m,3.,34.,1.5,d);
        float settled=smoothstep(.6,.84,n.y+.2*(k.x-.4)+.12*(tex-.5));
        vec3 bare=mix(vec3(.05,.075,.15),vec3(.43,.56,.86),smoothstep(.12,.8,k.x)),white=vec3(.37,.48,.77)*(.7+.5*tex);
        vec3 ground=mix(bare,white,settled);
        c=ground*((.24+.36*m.y)*TINT+SUN*max(0.,dot(m,sun))*vis*.8);
        // Light from the station falls onto the snow around it.
        float yard=length((w-vec3(101.,-1.,6.))*vec3(.8,1.5,1.));
        c=mix(c,vec3(.36,.46,.74)*TINT*(.45+.55*n.y)*(.75+.5*tex),smoothstep(34.,12.,yard)*.8);
        c+=vec3(1.,.55,.2)*lamps()*(.62*exp(-yard*.2)+(train>.5?.22*exp(-length(vec3(max(abs(w.x-trainX)-13.,0.),w.y,w.z))*.09):0.))*(.6+.8*tex);
      }else if(id==3){
        float across=w.x-44.-.11*w.z-7.*sin(w.z*.054)-3.*sin(w.z*.11);
        float current=fb(vec2(across*.5+.5*noise2(w.xz*.05),w.z*.045+t*.2));
        float ripple=fb(vec2(across*1.5,w.z*.16+t*.55));
        float lane=exp(-pow(across*.085+(current-.5)*1.9,2.));
        c=mix(vec3(.045,.085,.2),vec3(.15,.23,.46),.35+.45*current);
        c+=mix(vec3(.2,.25,.42),vec3(.72,.4,.3),smoothstep(-70.,190.,w.z))*lane*(.34+.4*smoothstep(.3,.75,ripple));
        c+=vec3(.3,.38,.52)*smoothstep(.6,.8,current)*smoothstep(.4,.7,ripple)*.4;
        c=mix(c*mix(vec3(1.),FLARE,.3),vec3(.6,.7,.93),smoothstep(12.5,16.5,abs(across)+3.*noise2(w.xz*.33))*.75)*TINT;
      }else if(id==4){
        vec3 m=n;vec2 k=cover(w,m,1.,2.6,2.,d);
        c=vec3(.125,.14,.19)*(.12+1.9*k.x)*(albedo.b<.25?.35:1.)*((.42+.3*m.y)*TINT+SUN*max(0.,dot(m,sun))*vis);
        // Snow the wind has pressed into the bark, thicker on top.
        c=mix(c,vec3(.36,.47,.74)*TINT,smoothstep(.5,.95,n.y+.55*tex+.5*(k.x-.4))*(albedo.b<.25?0.:.8));
      }else if(id==5||id==6){
        if(id==6){
          vec3 m=n;vec2 k=cover(w,m,2.,9.,1.8,d);
          c=vec3(.33,.36,.47)*(.18+1.5*k.x)*((.4+.35*m.y+.18*sat(-m.z))*TINT+SUN*max(0.,dot(m,sun))*vis*1.4);
        }else c*=.8+.35*tex;
        if(train>.5)c+=lamps()*vec3(.58,.235,.047)*(exp(-abs(w.x-trainX+15.)*.19-abs(w.y)*.61)
          +.55*exp(-max(abs(w.x-trainX)-13.5,0.)*.7-abs(w.y+.4)*.95));
      }else if(id>=20)c=model(w,n,albedo.xy,id,facing*vis);
      float distanceHaze=1.-exp(-d*THICK);
      c=mix(c,distantAir(d),distanceHaze*(id==1?.9:1.));
      c=throughMist(c,w);
      if(train>.5){
        vec3 ray=normalize(w-eye);
        vec3 toLamp=vec3(trainX-14.69,1.5,-1.)-eye;
        float nearLamp=length(cross(ray,toLamp));
        c+=lamps()*vec3(1.,.62,.26)*(exp(-nearLamp*1.6)+.25*exp(-nearLamp*.45))*smoothstep(length(toLamp)-3.,length(toLamp),d);
      }

      return c;
    }
#endif
  `,
  // Marches one slab of the volume and adds it to the slab in front.
  fog:`
    uniform sampler2DArray nearer;
    uniform mediump sampler3D billows;
    uniform float slice;
    in vec3 ray;
    out vec4 slab;
    // x: density, y: depth below the top of the mist
    vec2 vapour(vec3 p,bool fine){
      vec3 q=p*vec3(.0062,.0125,.0062)+vec3(t*.0021,0.,t*.0006);
      float broad=texture(billows,q).r;
      float bank=texture(billows,q*vec3(.41,.3,.41)+vec3(.37,.11,t*.0004)).r;
      float curl=fine?texture(billows,q*2.9+vec3(t*.004,-t*.0052,broad*.32)).g:.5;
      // The valley floor climbs away from the viewer and the mist climbs with it.
      float top=-21.+.125*max(p.z,-40.)+58.*(bank-.5)+24.*(broad-.5);
      float under=top-p.y;
      float body=smoothstep(-9.,17.,under+15.*(curl-.5));
      body*=.36+.64*smoothstep(.3,.62,broad*.62+curl*.38);
      // Shreds torn off the top, and thin sheets hanging between the ridges.
      float shred=smoothstep(.56,.76,broad*.52+curl*.48)*exp(-max(-under,0.)*.034)*.55;
      float sheet=52.+.052*p.z+26.*(bank-.5);
      sheet=exp(-pow((p.y-sheet)/8.5,2.))*smoothstep(.44,.66,bank*.45+broad*.4+curl*.15)*smoothstep(20.,260.,p.z)*.5;
      float haze=.05*exp(-max(p.y+42.,0.)*.021);
      return vec2((body+shred+sheet+haze)*(1.-.68*smoothstep(430.,880.,p.z)),under);
    }
    void main(){
      vec4 sum=slice<.5?vec4(0.,0.,0.,1.):texelFetch(nearer,ivec3(gl_FragCoord.xy,(int(slice)-1)>>1),0);
      vec3 v=normalize(ray);
      float from=slice<.5?20.:sliceDepth(slice),len=(sliceDepth(slice+1.)-from)/3.;
      // Light keeps its direction in mist, so it brightens towards the last of the sun.
      vec3 glow=normalize(vec3(.09,.12,1.));
      float c=dot(v,glow),g=.58;
      float phase=.3*(1.-g*g)/pow(1.+g*g-2.*g*c,1.5);
      for(int i=0;i<3;i++){
        vec3 p=eye+ray*(from+(float(i)+.5)*len);
        vec2 m=vapour(p,true);
        // Snow blows through in curtains.
        float gale=STORM>.01?STORM*(.0006+.0085*smoothstep(.46,.74,texture(billows,p*vec3(.0105,.0052,.0105)+vec3(blown*.018,t*.02,0.)).r)):0.;
        float sigma=m.x*mist*.00086*MIST+gale;
        if(sigma>.00001){
          // Two short probes shade the billows: one towards the sky, one towards the glow.
          float above=vapour(p+vec3(0.,11.,0.),false).x;
          float toward=vapour(p+glow*vec3(17.,60.,17.),false).x;
          float sky=exp(-above*1.15-max(m.y,0.)*.021);
          float sun=exp(-toward*1.7-above*.6);
          vec3 light=mix(vec3(.085,.125,.25),vec3(.46,.53,.74),sky)*VEIL;
          light=mix(light,OVERCAST*(.75+.3*sky),COVER*.7);
          light+=VEILSUN*phase*sun*smoothstep(60.,520.,p.z+60.)*.36;
          float keep=exp(-sigma*len*length(ray));
          sum.rgb+=sum.a*(1.-keep)*light;
          sum.a*=keep;
        }
      }
      slab=sum;
    }
  `
};
