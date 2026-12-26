// North Atlantic tidal pool. The ocean lies on Y=0, with a second mirrored
// perspective camera below sea level for view-dependent planar reflections.
// Sculpted rocks: model, position, size, turn. The shader turns the baked surface directions the same way.
const rocks=[
  ['group',[9.1,-.72,1.3],5.4,.35],['group',[-3.9,-.62,-.2],2.75,2.75],['group',[6.9,-.62,-4.9],2.1,-1.9],
  ['boulder',[2.9,-.7,-9.7],.74,.5],
  ['boulder',[4.5,-.72,-7.2],.92,2.4],['boulder',[5.6,-.3,-7.9],.42,5.],['boulder',[-2.75,-.36,-7.7],.46,4.1],
  ['stack',[11.2,-1.6,62],6.6,.4],['stack',[6.2,-1.2,58],2.6,2.3],['stack',[-5.4,-1.4,55],3.7,4.2],
  ['stack',[-8.8,-1.,58],2.2,1.1],['stack',[23,-1.,53],2.5,3.1],['stack',[33.5,-1.,69],2.7,5.2]];
// Low reefs where the breakers trip: x, z, width, depth, height.
const reefs=[[10.4,20,2.7,1.5,.8],[-4.6,25,2.1,1.4,.75],[17,30,3.2,1.7,1.],[2.4,37,2.6,1.6,.9]];
// Spray sites: x, z, strength, height above the sea.
const spray=[...rocks.filter(q=>q[1][2]>20).map(([,[x,,z],s])=>[x,z-s*.45,.9+s*.4,.3]),...reefs.map(([x,z,w,d,h])=>[x,z-d,.8+w*.35,h*.3]),[-10.5,12,1.1,.2],[-13.5,17,1.3,.2]];
// Waterfalls run over the columns in upright planes through the camera's resting place: slope of the plane, distance and height of the foot, width.
const falls=[[-.4115,38,2.3,.19],[-.334,46,1.8,.15],[-.535,34,2.6,.13]],shorefall=falls.map(([k,z])=>[k*(z+15.6)+.3,z-1.5]);
const vec=(n,a)=>`vec${n}[](${a.map(q=>`vec${n}(${q.map(v=>v.toFixed(3))})`)})`;
// Light of each mood: sky, glow at the horizon, light on rock and water, haze, then moon and how far the clouds open.
const MOODS={
  Storm:[1,1,1, 0,0,0, 1,1,1, 1,1,1, 0,0],
  Dawn:[.94,.95,1.12, 1.05,.5,.2, 1.12,.98,.98, 1.28,1,.92, 0,.45],
  Moonlight:[.36,.47,.74, .03,.05,.09, .5,.64,.95, .4,.52,.8, 1,.6]
};
const scene={
  choices:{light:Object.keys(MOODS)},
  skins:['basalt','columns','sand','foam'],
  plan:cfg=>[...MOODS[cfg.light],0],
  defaults:{light:'Storm',pulse:false,ring:true,ringColor:"#ff490e",glow:75,embers:40,rain:45,waves:55,mist:45,lightning:true,fps:48,zoom:0,camera:55,angle:50},
  burst:spray.length*34,puffs:spray.length*34+falls.length*10,steam:28,
  range:.34,distance:15.6,height:1.55,target:[0,1.93,0],yaw:0,lift:.82,focal:2.99,
  build({grid,pt,tri,quad,random:r,fbm,noise,TAU,layer,prop,field}){
    // Angular cross sections, longitudinal fractures and blocky basalt shelves.
    function basalt(x,z,rx,rz,h,detail=14,lean=0) {
      const phase=r()*21, twist=r()*.29-.145;
      const taper=h/rx>1.01&&z>4&&rx>2;
      if(h>.35&&z<5) detail=Math.floor(detail*1.78);
      grid(detail,Math.ceil(detail*.59),(u,v,emit)=>{
        const angle=u*TAU+phase+twist*v;
        const dx=Math.cos(angle),dz=Math.sin(angle);
        const s=Math.sin(v*Math.PI*.5);
        const fissure=fbm(dx*2.7+phase,dz*2.7+.29*v,4);
        const cut=fbm(dx*3+phase+v*1.35,dz*3.4+v*2.15,4);
        const radius=(taper?Math.pow(1-v,.92):Math.pow(1-v**1.5,.57))*(1+.83*fissure+.55*cut);
        const jagged=fbm(phase+dx*4*(1-v),dz*5+v*11,5);
        const y=h*((taper?v:s)*(1.16+.43*cut*(1-v))-.16+.13*jagged*(1-v));
        const spur=taper?.29*fbm(phase,v*5)+.095*jagged:.062*jagged;
        emit(x+rx*(radius*dx+lean*s+spur),y,z+rz*(radius*dz+spur),0x26303b,1);
      });
    }
    // Distant sea stacks, with low wave-cut shelves around their feet.
    rocks.forEach(([name,at,size,yaw],i)=>at[2]>20&&prop(name,20+i,at,size,yaw,-1.3));
    for(const [x,z,w,d,h] of reefs)basalt(x,z,w,d,h,34);
    for(const a of [[13.3,64,4,5,2.3,50,-.4],[-4,56,4.7,4.3,1.4,32,-.38],[25,54,2.5,4,1.1,34,-.32]])basalt(...a);
    for(let i=0;i<55;i++){
      const x=r()*84-42;
      basalt(x,27+r()*47,.3+r()*3,.8+r()*4,r()*.98,13);
    }
    layer();
    // The headland is a stack of colonnades. Only the part of a hexagonal column that rises above its neighbours is built.
    const land=field('shore',0,0,null),step=2.3;
    const ledge=(x,z)=>{
      const h=land(x,z),q=h/step+1.3*fbm(x*.09+5,z*.09,3),f=q-Math.floor(q);
      return h<.1?h:Math.max(.12,h+step*(.5-f)*.75+3.6*fbm(x*.23,z*.23+9,4));
    };
    const crown=(x,z)=>{
      const n=noise(x*9.7+3.1,z*8.3),h=ledge(x,z);
      return h+(h>.1?(n-.5)*.75-(n>.8?4*(n-.8)*step:0):0);
    };
    for(let z=7.2,j=0;z<148;j++){
      const wide=.2+(z-7)*.0048,dx=wide*Math.sqrt(3),dz=wide*1.5;
      for(let x=-8.2-(j&1)*dx/2;x>-133;x-=dx){
        const top=crown(x,z);
        const foot=Math.max(-.7,z-dz<7?-.7:Math.min(crown(x+dx,z),crown(x+dx/2,z-dz),crown(x-dx/2,z-dz))-.6);
        if(top<.05||top-foot<.05)continue;
        const n=noise(x*5.1,z*6.7+40),shade=(.62+.62*n)*(n>.8?1.3:1),low=foot<0?.5:.62;
        const tone=k=>[0x29,0x31,0x3a].reduce((c,q)=>c<<8|Math.min(255,q*shade*k),0);
        const dark=tone(low),light=tone(1.12),tilt=(n-.5)*.16,ring=[];
        const wx=x+.9*fbm(x*.35,z*.35,2),wz=z+.7*fbm(x*.35+30,z*.35,2);
        const corner=k=>ring[k%6]??=[0,1].map(up=>{
          const a=(k+.5)*TAU/6;
          return pt(wx+wide*Math.cos(a),up?top+tilt*Math.cos(a+n*9):foot,wz+wide*Math.sin(a),up?light:dark,6);
        });
        for(let k=0;k<6;k++){
          // Skip faces that no camera position can see.
          const a=(k+1)*TAU/6,nx=Math.cos(a),nz=Math.sin(a);
          if((nx>0?7.3-x:-7.3-x)*nx-(nz<0?17.2+z:13.5+z)*nz<=0)continue;
          const [p,t]=corner(k),[q,s]=corner(k+1);
          quad(p,q,s,t);
        }
        if(top<2.6){const c=pt(wx,top,wz,light,6);for(let k=0;k<6;k++)tri(corner(k)[1],corner(k+1)[1],c);}
      }
      z+=dz;
    }
    layer();
    // Near shore has a deliberately open central pool for the reflection.
    rocks.forEach(([name,at,size,yaw],i)=>at[2]<20&&prop(name,20+i,at,size,yaw,-.09));
    basalt(-11,-3.7,2.1,2,.48,34);
    // Fallen blocks along the foot of the cliff.
    for(let i=0;i<46;i++){
      const x=-6.9-r()*13,rad=.16+.62*r()**2.2;
      basalt(x,5.9-r()*2.6*(1-rad)+.5,rad*1.25,rad,rad*(.7+.8*r()),13);
    }
    for(let i=0;i<220;i++){
      const dir=r()>.5?1:-1,z=r()*23-11.8;
      const x=dir*((dir<0?6.6:4.41)+r()*6.8+z*.133);
      const rad=.033+Math.pow(r(),3)*.33;
      basalt(x,z,rad*1.27,rad,rad*(.21+r()*.65),10);
    }
    for(let i=0;i<900;i++){
      const z=-11+r()*8;
      const x=-4.9-z*.5-r()**.7*3.1;
      const h=.012+.09*r()**7;
      basalt(x,z,h*1.52,h,h*(.53+.39*r()),5);
    }
    grid(142,110,(u,v,emit)=>{
      const x=-22+u*36,z=-18+v*29;
      const h=Math.max(-x-5.1-z*.5,x-7.-z*.14,-z-11.1);
      emit(x,h*.076+.087*fbm(x*1.2,z*1.6),z,0x22252b,2);
    });
    // Driftwood: a stranded trunk with broken limbs, and loose branches along the tide line.
    function wood(x,y,z,length,girth,yaw,rise=0,bend=.02,taper=.45){
      const seed=r()*50,co=Math.cos(yaw),si=Math.sin(yaw);
      grid(14,Math.ceil(9+length*12),(u,v,emit)=>{
        const a=u*TAU,knot=1+.75*fbm(Math.cos(a)*1.3+seed,Math.sin(a)*1.3+v*length*1.7,4),end=Math.min(1,Math.sqrt((1-v)*22))*Math.min(1,Math.sqrt(v*22));
        const w=girth*(1-taper*v)*knot*end,side=bend*length*Math.sin(v*2.6+seed)+.3*length*fbm(v*2.3+seed,seed+9,3)+w*Math.cos(a),s=(v-.5)*length;
        emit(x+s*co-side*si,y+rise*v+w*Math.sin(a)+.12*length*fbm(v*3+seed,seed,3),z+s*si+side*co,Math.round(u*255)<<16|Math.round(v*255)<<8|Math.round(Math.min(255,length*60)),8);
      });
    }
    wood(-4.4,.2,-6.35,2.1,.15,.3,.02);
    // Its torn root plate and two broken limbs.
    for(let i=0;i<7;i++){const a=i*.9+r()*.5;wood(-5.42+.1*r(),.24+.14*Math.sin(a),-6.67+.17*Math.cos(a),.34+.24*r(),.055,2.9+.5*Math.cos(a),.17*Math.sin(a)+.05,.05,.7);}
    wood(-4.05,.3,-6.33,.36,.05,.9,.2,.03,.5);wood(-3.75,.26,-6.05,.3,.038,-.7,.13,.03,.5);
    wood(-3.0,.07,-8.05,.7,.032,-.45,.02,.04);wood(-5.6,.17,-4.5,1.1,.05,.75,.02,.04);
    wood(-2.45,.06,-8.8,.34,.018,.3,.01,.05);wood(-4.75,.15,-5.3,.5,.022,-.2,.02,.05);
    layer();
    grid(512,12,(u,v,emit)=>{
      const a=u*TAU,b=v*TAU,w=.024+.013*fbm(Math.cos(a)*9+20,Math.sin(a)*9,3),R=3.09+w*Math.cos(b);
      emit(1.09+R*Math.cos(a),2.39+R*Math.sin(a),w*Math.sin(b),0xffad43,3);
    });
  },
  water({grid}){
    // Concentrate vertices in the near field. The mesh remains fixed in
    // world space, avoiding phase shifts as the camera travels.
    grid(250,300,(u,v,emit)=>{
      const z=-19+174*Math.pow(v,2.5);
      emit((u-.5)*(45+Math.max(0,z)*2.9),0,z,0x324150,4);
    });
  },
  common:`
    uniform sampler2D mirror,shoreHeight;
    uniform float beat,waves,ring,glow,rain,lightning,mist;
    #define SKY look[0]
    #define GLOW look[1]
    #define LIGHT look[2]
    #define HAZE look[3]
    #define MOON look[4].x
    #define OPEN look[4].y
    const vec3 moonAt=normalize(vec3(-.012,.168,1.));
    const float groundOffset=0.;
    const vec2 center=vec2(1.09,2.39);
    uniform vec3 ringColor;
    float ringPower(){return ring*glow/75.*(1.+.026*sin(1.37*t)+.014*sin(2.9*t)+beat);}
    // Slow heat travels around the ring. Its light, glow and reflection all follow the same pattern.
    float heat(vec2 d){
      float a=atan(d.y,d.x);
      return .86+.3*sin(a*2.-t*.17)*sin(a*3.+t*.11+1.)+.2*sin(a*5.+t*.31)+.11*sin(a*11.-t*.53+2.*sin(a*3.));
    }
    // One soft double flash about every fifty seconds, each time from another part of the sky.
    float storm(){
      float q=mod(t+30.,53.);
      return lightning*.85*(smoothstep(0.,.07,q)*exp(-q*3.4)+.7*smoothstep(.42,.5,q)*exp(-max(0.,q-.5)*2.6));
    }
    float strike(){return .9*fract(floor((t+30.)/53.)*.618+.2)-.5;}
    // Rows of breakers roll towards the beach. x: phase behind the front, y: height.
    float row(vec2 q){return (q.y+2.6*sin(q.x*.11+1.3)+1.1*sin(q.x*.27))/13.+t*.21;}
    float crest(float x,float id){return smoothstep(.36,.7,noise2(vec2(x*.075+id*5.3,id*1.7)))*(.75+.45*noise2(vec2(x*.33+id*3.1,id*2.3)));}
    // Breaker height in metres. It levels off, so a wild sea does not turn into hills.
    float surge(){return .0175*(min(waves,55.)+.12*max(0.,waves-55.));}
    vec2 breaker(vec2 q){
      float w=row(q),id=floor(w),s=w-id;
      float reach=smoothstep(5.,14.,q.y)*smoothstep(-14.,-7.,q.x+.12*max(0.,q.y-14.))*(1.-smoothstep(50.,95.,q.y))*(1.-.45*smoothstep(18.,46.,q.y));
      float shape=smoothstep(.02,.2,s)*exp(-max(0.,s-.2)*4.6)*(1.-smoothstep(.75,1.,s));
      return vec2(s,reach*shape*crest(q.x,id));
    }
    // Thin sheets of water run up the sand and drain back. x: how high, y: age of the sheet.
    vec2 wash(vec2 q){
      float s=dot(q,vec2(-.447,.894));
      float w=t*.105+.45*noise2(vec2(s*.23,7.3)),age=fract(w);
      float rise=smoothstep(0.,.27,age)*(1.-smoothstep(.33,1.,age));
      return vec2(waves*.01*rise*(.045+.13*noise2(vec2(s*.62,floor(w)*3.7+.5))),age);
    }
    vec4 lightClip(vec3 p){return vec4(p,1.);}
    float swell(vec2 p){
      return sin(p.y*1.56+p.x*.42+t*1.49+.32*sin(p.x*1.3))+
        .44*sin(2.74*p.y-.61*p.x+2.21*t)+.18*sin(5.3*p.y+p.x*.84+t*3.6);
    }
    vec3 movePoint(vec3 p,int id){
      if(id==3 && (ring<.5||pass>.5))return vec3(0.,-50.,0.);
      if(id==4){
        float openSea=smoothstep(2.,16.,p.z);
        vec2 q=p.xz;
        p.y=waves*.01*((.014+.3*openSea)*swell(q)+.004*sin(q.x*8.+q.y*10.+2.*t))+(q.y>5.?surge()*breaker(q).y:0.);
        p.z+=waves*.002*openSea*cos(q.y*1.56+t*1.49);
      }
      return p;
    }
    vec3 emission(float d,float h){
      return sqrt(ringColor)*exp(-d*60.)*h*h+ringColor*h*(.79*exp(-d*12.)+.22*exp(-d*2.87));
    }
    const vec3 gap=normalize(vec3(.165,.17,1.));
    vec3 horizon(vec3 v){
      float light=pow(max(0.,dot(v,gap)),24.);
      return vec3(.315,.349,.385)*HAZE*(.73+.16*light)+GLOW*.34*exp(-pow((v.x-gap.x)*1.9,2.));
    }
    // March a wind-advected cloud bank from its dark base to a sunlit top.
    vec3 atmosphere(vec3 v){
      float y=max(.056,v.y);
      vec3 dir=vec3(v.x,y,v.z);
      float light=pow(max(0.,dot(v,gap)),24.);
      vec3 sky=mix(vec3(.48,.52,.56),vec3(.11,.14,.18),smoothstep(.0,.37,y));
      vec3 col=vec3(0.);
      float through=1.;
      vec3 p=dir*(.67/(y+.086));
      p.x+=t*.012; p.y+=fb(v.xz*4.2+t*.014)*.59;
      float detail=fb(vec2(v.x*8.,v.y*19.)+t*.031);
      vec2 uv=vec2(atan(v.x,v.z)*.72+.48,-v.y*.93+.54);
      uv+=vec2(.0024*t,.0021*sin(t*.09))+.032*(detail-.5);
      float mass=textureLod(detailMap,uv,.12).g;
      float wisp=textureLod(detailMap,uv*vec2(1.93,2.1)-vec2(.005*t,0.),.65).g;
      p.y+=.21*(mass-.52);
      p.y+=.21*(detail-.5);
      vec3 delta=dir*.103;
      for(int i=0;i<11;i++){
        float f=noise3(p*1.9)+.49*noise3(p*4.9)+.21*noise3(p*12.7);
        float density=smoothstep(.57,1.15,f-.3*light-.16*OPEN)*.55;
        float scatter=.083+.012*float(i)+(.27+.27*light)*max(0.,.99-f);
        col+=through*density*vec3(.91,.97,1.06)*scatter;
        through*=1.-density;
        p+=delta;
        if(through<.02)break;
      }
      col+=through*(sky+vec3(.4,.41,.42)*light);
      col*=.68+.26*detail;
      col+=vec3(.87,.94,1.)*(1.-through*.7)*(.29*mass+.086*wisp-.049);
      col=mix(vec3(.315,.349,.385),col,smoothstep(.044,.22,y));
      col+=vec3(.95,.97,1.)*(mass-.32)*.19*smoothstep(.01,.17,v.y);
      float bolt=storm();
      if(bolt>.002)col+=vec3(.7,.82,1.)*bolt*(.05+(.2+1.1*mass)*exp(-pow((v.x-strike())*3.2,2.)-v.y*2.4));
      col*=(.73+.22*light)*SKY;
      if(GLOW.r>.04){
        // First light under the clouds: it runs along the horizon and catches their lower edges.
        float side=exp(-pow((v.x-gap.x)*1.7,2.));
        col+=GLOW*(.62*exp(-max(v.y,0.)*11.)*side+(.75*mass+.35*wisp)*(.25+.75*through)*exp(-max(v.y,0.)*4.2)*(.35+.65*side));
      }
      if(MOON>.01){
        vec3 q=v-moonAt;float gone=length(q);
        float veil=.25+.75*through*(1.-.5*mass);
        float seas=fb(q.xy*78.+4.);
        col+=MOON*veil*(vec3(.78,.84,.92)*(.62+.45*smoothstep(.25,.7,seas))*smoothstep(.0185,.0172,gone)
          +vec3(.42,.55,.82)*(.34*exp(-gone*34.)+.3*exp(-gone*9.)*(.5+mass)));
      }
      return col;
    }
    vec2 impact(vec2 p,float rate){
      vec2 cell=floor(p);
      float n=noise2(cell+.174);
      float age=fract(t*rate+n*17.);
      vec2 delta=fract(p)-.5+.23*(vec2(n,fract(n*61.))-.5);
      float d=length(delta);
      float crest=d-.39*sqrt(age);
      return delta/max(d,.001)*sin(crest*113.)*exp(-abs(crest)*31.)*(1.-age)*smoothstep(.0,.078,age);
    }
    float ground(vec2 pos,float lod) {
      return 3.*textureLod(shoreHeight,pos/24.+.5,lod).r;
    }
    float bubbles(vec2 q,float far){
      return textureLod(skins,vec3(q,3.),log2(max(far*1270./(lens.y*resolution.y),.7))).r;
    }
    vec3 ocean(vec3 p,vec3 ray) {
      vec2 q=p.xz;
      float farSea=smoothstep(2.,17.,p.z);
      float amp=waves*.01;
      float broad=noise2(q*vec2(3.2,7.)+vec2(.26*t,-.55*t))-.5;
      float chop=noise2(q*vec2(9.,19.)+vec2(-.83*t,1.32*t))-.5;
      float detail=noise2(q*vec2(22.,44.)+vec2(.97*t,-1.61*t))-.5;
      vec2 drop=vec2(0.);
      if(rain>0. && p.z<4.){
        float near=1.-smoothstep(-7.,4.,p.z);
        drop=(impact(q*2.17,1.52)+impact(q*3.9+5.1,2.1)*.52)*rain*.01*near;
      }
      float slope=(swell(q+vec2(0.,.04))-swell(q-vec2(0.,.04)))*12.5;
      vec2 surf=vec2(0.);float face=0.;
      if(q.y>5.){
        surf=breaker(q);
        face=surge()*(breaker(q+vec2(0.,.35)).y-surf.y)/.35;
      }
      vec3 normal=normalize(vec3(amp*(broad*.21+chop*.124+detail*.048)+drop.x*.094,1.,
          -amp*(slope*(.011+.32*farSea)+broad*.042+chop*.028+detail*.012)-face-drop.y*.069));
      vec3 reflected=reflect(ray,normal);
      float fresnel=.16+.84*pow(1.-sat(dot(-ray,normal)),4.);
      vec4 clip=project(p); vec2 uv=clip.xy/clip.w*.5+.5;
      vec2 offset=normal.xz*vec2(.32,.23);
      vec3 image=.5*(texture(mirror,clamp(uv+offset*.85,vec2(.002),vec2(.998))).rgb+
        texture(mirror,clamp(uv+offset*1.2,vec2(.002),vec2(.998))).rgb);
      vec3 col=mix(vec3(.066,.094,.116)*LIGHT,image,.25+.69*fresnel);
      float away=distance(p,eye);
      float lace=bubbles(q*.62+vec2(.03*t,.05*t)+drop,away);
      float froth=fb(q*vec2(4.,12.)+vec2(.17*t,1.22*t));
      float foam=smoothstep(.24,.54,(p.y-surge()*surf.y)*min(1.,.55/max(amp,.01))+.243*froth)*farSea*(.15+.97*froth)*exp(-max(0.,away-24.)*.021);
      if(surf.y>.004){
        // A dark, glassy front under a torn white lip, with lace drifting behind it.
        float front=sat(face*1.6),tear=fb(q*vec2(1.7,3.1)+vec2(.2*t,.9*t))+.35*(noise2(q*vec2(7.,13.)+vec2(0.,2.6*t))-.5);
        col=mix(col,vec3(.05,.082,.09)+vec3(.05,.1,.095)*surf.y*amp,front*.75);
        float lip=smoothstep(.13,.19,surf.x)*(1.-smoothstep(.2,.24+.22*tear,surf.x));
        float trail=smoothstep(.2,.26,surf.x)*(1.-smoothstep(.3,.85,surf.x))*smoothstep(.4,.66,tear)*(.35+1.5*bubbles(q*.4+vec2(0.,.05*t),away));
        foam+=smoothstep(.12,.42,surf.y)*min(1.,amp*2.4)*(lip*smoothstep(.3,.62,tear+.2*surf.y)*(.35+.9*tear)+.5*trail);
      }
      col+=vec3(.53,.58,.61)*LIGHT*min(foam,1.15);
      if(max(abs(q.x),abs(q.y))<11.6){
        float shore=ground(q,3.6)-.035-.03*sin(t*.55+q.x*.7+q.y*.4)*amp;
        float rim=smoothstep(.0,.05,shore)*(1.-smoothstep(.1,.42,shore));
        // Real foam: closed at the edge, torn into a web further out.
        col+=vec3(.42,.45,.48)*LIGHT*rim*smoothstep(.62-.4*rim,1.05-.4*rim,lace+.12*noise2(q*2.3+t*.1));
      }
      col+=.17*length(drop)+.055*chop*amp;
      col+=vec3(.05,.064,.071)*LIGHT*broad;
      // The low sun or the moon breaks up into a glittering path.
      if(MOON>.01){float hit=sat(dot(reflected,moonAt));col+=MOON*vec3(.62,.78,1.)*(.28*pow(hit,60.)+1.5*pow(hit,700.))*(.4+.6*smoothstep(.4,.7,froth));}
      if(GLOW.r>.04)col+=GLOW*(.2*pow(sat(dot(reflected,normalize(vec3(gap.x,.06,1.)))),42.)+.1*fresnel);
      if(ring>.5 && p.z<.0 && reflected.z>.001){
        vec3 light=vec3(0.);
        for(int i=-1;i<=1;i++){
          vec2 facet=reflected.xy+float(i)*vec2(.021,.055)*1.7*amp;
          vec2 hit=p.xy-facet*p.z/reflected.z;
          light+=emission(abs(length(hit-center)-3.09)/(1.-p.z*.068),heat(hit-center))*(i==0?.5:.25);
        }
        col+=ringPower()*light*(.41+2.25*fresnel);
      }
      if(ring>.5&&abs(p.z)<2.){
        // The water seethes where the hot metal enters it.
        float boil=exp(-3.2*min(length(q-vec2(-.87,0.)),length(q-vec2(3.05,0.))));
        if(boil>.02)col+=boil*(.2*vec3(.8,.85,.9)+.9*ringColor)*ringPower()*smoothstep(.42,.75,noise2(q*17.+vec2(t*1.1,-t*2.3))+.35*boil);
      }
      col=mix(col,horizon(ray),smoothstep(38.,125.,away)*.93);
      return col;
    }
    float contact(vec3 p){
      if(max(abs(p.x),abs(p.z))>11.8)return 1.;
      float nearby=ground(p.xz,3.8)*.72+ground(p.xz,5.)*.28;
      return .4+.6*exp(-5.*max(.0,nearby-p.y+.026));
    }
    float visibility(vec3 p,vec3 light){
      float a=1.;
      for(int i=1;i<=5;i++){
        vec3 q=mix(p,light,float(i)*.146);
        a*=1.-.84*smoothstep(.018,.21,ground(q.xz,1.)-q.y);
      }
      return a;
    }
    const vec2 turn[${rocks.length}]=vec2[](${rocks.map(r=>`vec2(${Math.cos(r[3]).toFixed(4)},${Math.sin(r[3]).toFixed(4)})`)});
    const vec4 lips[${falls.length}]=${vec(4,falls)};
    float airAt(vec3 p,int id){
      float vapor=0.;
      if(mist<=0.)return vapor;
      vec3 stepDir=(p-eye)/3.;
      vec3 q=eye+stepDir*.5;
      for(int i=0;i<3;i++,q+=stepDir)
        vapor+=exp(-abs(q.y-.87)*.41)*noise3(q*vec3(.133,.41,.13)+vec3(t*.063,0.,0.));
      return 2.*vapor;
    }
    vec3 shade(vec3 p,vec3 n,vec3 albedo,int id){
      float baked=-1.;
      if(id>=20){
        vec4 m=texture(modelMap,albedo.xy);
        vec3 k=m.xyz*2.-1.;vec2 c=turn[id-20];
        n=normalize(vec3(k.x*c.x+k.z*c.y,k.y,k.z*c.x-k.x*c.y));
        baked=(m.a-.1)/.9;albedo=vec3(.149,.188,.231);
      }
      vec3 view=normalize(p-eye);
      float d=distance(eye,p);
      if(id==3){
        vec3 axis=vec3(center+normalize(p.xy-center)*3.09,0.);
        float edge=abs(dot(view,normalize(p-axis)));
        // Cooler, crusted stretches between white-hot ones.
        vec2 dir=normalize(p.xy-center);
        float h=heat(dir),crust=noise3(vec3(dir*17.,p.z*30.+t*.07))*.6+noise3(vec3(dir*46.,p.z*60.))*.4;
        h*=.62+.76*smoothstep(.25,.62,crust+.3*(h-.8));
        return (ringColor*1.5*h+sqrt(ringColor)*(.2+.85*edge)*h*h)*ringPower();
      }
      vec3 col;
      if(id==4)col=ocean(p,view);
      else {
        // Rock, basalt columns or black sand, with a finer layer close to the camera.
        vec3 normal=n;
        float relief=id==6?cover(p,normal,1.,7.5,2.2,d).x:id==2?cover(p,normal,2.,1.9,1.1,d).x:cover(p,normal,0.,2.9,2.4,d).x;
        float micro=relief;
        if(d<22.&&id!=2)micro=mix(cover(p+7.3,normal,0.,.83,1.5*smoothstep(22.,9.,d),d).x,relief,smoothstep(9.,22.,d));
        float value=relief*.68+micro*.32;
        if(baked>=0.)value=baked*(.25+.95*value);
        vec3 bounce=reflect(view,normal);
        float diff=sat(dot(normal,normalize(vec3(.54,.56,.63))));
        float rim=pow(1.-sat(dot(-view,normal)),3.);
        float ambient=.12+.4*sat(normal.y)+.59*diff;
        float wet=pow(sat(bounce.y+.28),4.)*(.018+.52*value)*exp(-d*.042);
        col=albedo*(.17+2.32*value)*ambient;
        col+=vec3(.64,.75,.9)*(id==6?.4*wet:wet+.21*rim*value);
        col*=.67+smoothstep(.0,.68,value)*.81;
        if(id==6){
          // Seaward faces catch the sky, joints cross the columns, and thin waterfalls run down the ledges.
          float joint=noise2(vec2(floor(p.x*1.7)+floor(p.z*1.7)*7.,p.y*1.35));
          col*=(.42+1.5*sat(n.x)+.9*sat(n.y))*(.72+.56*joint)*(.7+.05*min(p.y,14.));
          for(int i=0;i<${falls.length};i++){
            vec4 f=lips[i];
            float off=(p.x-f.x*(p.z+15.6))*.93+.45*(noise2(vec2(p.y*.31,float(i)*9.))-.5);
            float width=f.w*(1.+.05*max(0.,13.-p.y))+.0022*d;
            if(p.z<f.y-1.||p.y<f.z||abs(off)>width*2.)continue;
            float veil=noise2(vec2(off*7./width*.3+3.,p.y*.8+t*2.1))*.6+noise2(vec2(off*21./width*.3,p.y*2.1+t*3.7))*.4;
            float water=sat((1.-abs(off)/(width*2.))*1.7-.45+.9*(veil-.5));
            col=mix(col,vec3(.4,.45,.5)*(.55+.75*veil),water*.8*smoothstep(f.z,f.z+1.6,p.y));
          }
        }
        if(id==8){
          float grain=noise2(vec2(albedo.g*albedo.b*21.,albedo.r*34.))*.6+noise2(vec2(albedo.g*albedo.b*70.,albedo.r*60.))*.4;
          col=vec3(.2,.185,.17)*(.25+1.15*grain)*ambient*1.5+.5*wet*vec3(.64,.75,.9);
          value=.25+.3*grain;
        }
        float sheen=0.;
        if(id==2){
          float damp=noise2(p.xz*vec2(1.3,2.1)+3.);
          vec2 sheet=wash(p.xz);
          float depth=sheet.x-p.y+.012*(damp-.5);
          float film=smoothstep(-.003,.012,depth);
          // Hollows keep standing water, and the reach of the last waves stays dark and wet.
          float pool=smoothstep(.55,.66,noise2(p.xz*vec2(1.05,1.7)+vec2(8.6,2.2))+.16*(damp-.5))*(1.-smoothstep(.12,.34,p.y));
          float wetness=max(1.-smoothstep(.03,.2+.1*damp,p.y),pool);
          float smoothed=max(film,pool);
          vec2 drop=vec2(0.);
          if(rain>0.&&smoothed>.1)drop=impact(p.xz*3.1,1.7)*rain*.006*smoothed;
          // Wind and backwash leave ripples across the slope.
          float ripple=2.*noise2(vec2(p.x*1.7+p.z*.8,p.z*9.+p.x*2.2))+.9*noise2(vec2(p.x*3.9,p.z*21.+p.x*5.))-1.45;
          vec2 dent=vec2(noise2(p.xz*vec2(5.,11.))-.5,noise2(p.xz*vec2(4.,13.)+7.)-.5);
          normal=normalize(mix(normal,vec3(0.,1.,0.),.35+.6*smoothed)+vec3(.15,0.,1.)*ripple*.15*(1.-smoothed)
            +vec3(dent.x*.1,0.,dent.y*.14)*(1.-.8*pool)+vec3(drop.x,0.,drop.y)*.4);
          bounce=reflect(view,normal);
          col=vec3(.075,.074,.078)*(.12+4.6*relief)*(1.+.2*ripple*(1.-smoothed));
          col*=1.-.42*wetness;
          sheen=mix(.12,1.,smoothed)*wetness;
          float gloss=.1+.9*pow(1.-sat(dot(-view,normal)),3.6);
          vec3 above=mix(vec3(.33,.365,.4),vec3(.13,.155,.185),smoothstep(.02,.42,bounce.y));
          above*=.72+.6*textureLod(detailMap,bounce.xz/(bounce.y+.35)*.3+vec2(.002*t,0.),1.5).g;
          col=mix(col,above,sheen*gloss*.85);
          float lace=bubbles(p.xz*.75+vec2(.02*t,0.),d);
          float hem=smoothstep(-.004,.003,depth)*(1.-smoothstep(.004,.02+.03*lace,depth));
          float web=film*smoothstep(.35,.8,lace)*(1.-smoothstep(.35,.95,sheet.y));
          col+=vec3(.46,.49,.52)*(hem*smoothstep(.1,.5,lace)*(1.-.75*smoothstep(.45,1.,sheet.y))+.35*web);
          sheen*=.25+gloss;
        }
        col=col*LIGHT+GLOW*(.1+1.1*value)*(.5*sat(dot(normal,normalize(vec3(.25,.22,1.))))+.45*rim)*(id==2?.35:1.);
        if(ring>.5 && d<75.){
          vec3 nearPoint=vec3(center+normalize(p.xy-center)*3.09,0.);
          nearPoint.y=max(nearPoint.y,.08);
          vec3 l=nearPoint-p;
          float gone=length(l);l/=gone;
          float illum=sat(dot(normal,l));
          float spec=pow(sat(dot(l,bounce)),12.);
          float edge=pow(sat(dot(normalize(l*gone+vec3(0.,.61,0.)),bounce)),6.);
          float grazing=pow(1.-sat(dot(-view,normal)),2.)*sat(.35+dot(n,l));
          float lit=(1.12*illum+2.7*spec+1.76*edge+1.5*grazing)*(.16+3.1*value);
          lit*=.92*exp(-gone*.55)+(id==2?.09:id==6?.12:.17)/(1.+.045*gone*gone);
          if(max(abs(p.x),abs(p.z))<11.8)lit*=visibility(p+.02*normal,nearPoint);
          col+=ringColor*ringPower()*heat(nearPoint.xy-center)*lit;
          // Wet sand smears the ring's reflection.
          if(sheen>.01&&p.z<0.&&bounce.z>.02){
            vec2 hit=p.xy-bounce.xy*p.z/bounce.z-center;
            col+=ringPower()*sheen*1.5*emission(abs(length(hit)-3.09)*.45,heat(hit));
          }
        }
        col+=vec3(.68,.77,.94)*storm()*(.02+.18*sat(n.y)+.1*rim);
      }
      col*=contact(p);
      float fog=1.-exp(-max(0.,d-7.)*(.003+softAir*mist*.000074));
      fog+=.19*smoothstep(42.,113.,d)*smoothstep(0.,.9,softAir);
      col=mix(col,mix(vec3(.346,.38,.42)*HAZE,horizon(view),smoothstep(36.,95.,d)),sat(fog+smoothstep(70.,135.,d)));
      col+=vec3(.14,.15,.16)*HAZE*exp(-abs(p.y)*.68)*smoothstep(14.,55.,d)*(1.-smoothstep(58.,110.,d))*(mist*.013);
      return col;
    }
    vec3 halo(vec3 v,float dist){
      if(ring<.5||pass>.5||v.z<=.001)return vec3(0.);
      float z=-eye.z/v.z;
      vec2 q=eye.xy+v.xy*z;
      float d=abs(length(q-center)-3.09);
      float h=heat(q-center);
      vec3 col=emission(d,h)*smoothstep(z-.21,z+.085,dist);
      // Mist and rain around the ring glow with it, also a little in front of things close behind.
      float air=noise2(q*.9+vec2(t*.05,-t*.04))*.6+noise2(q*2.3+vec2(t*.09,-t*.07))*.4;
      col+=ringColor*h*(.03+mist*.0021+rain*.0006)*exp(-d*.8)*(.45+1.1*air)*smoothstep(z-3.,z+2.,dist);
      return ringPower()*col*smoothstep(-.12,-.03,q.y);
    }
    // Soft clouds: bursts of spray in step with the breakers, mist under the waterfalls, steam at the ring's feet.
    const vec4 sites[${spray.length}]=${vec(4,spray)};
    const vec2 feet[${falls.length}]=${vec(2,shorefall)};
    vec4 cloudlet(int k,vec4 r,out vec3 tint,out float opacity){
      vec3 p;float size;
      tint=vec3(.6,.65,.69);
      if(k<${spray.length}*34){
        vec4 at=sites[k%${spray.length}];
        float w=row(at.xy),s=fract(w),age=(s-.13-.05*r.x)/.21;
        float force=at.z*(.35+.65*crest(at.x,floor(w)))*min(1.,waves*.01327);
        p=vec3(at.x+(r.x-.5)*at.z*2.1+((r.y-.5)*2.4-.7)*age*force,at.w+(1.8+4.4*r.z*r.z)*pow(force,.6)*age-2.3*age*age,at.y-.4-r.w*.9*age);
        size=force*(.16+.2*r.w+.3*max(age,0.));
        opacity=step(0.,age)*step(.5,waves)*smoothstep(0.,.12,age)*exp(-max(age,0.)*1.05)*(.45+.55*r.y)*(1.-smoothstep(1.7,2.6,age))*smoothstep(.25,.8,force);
        opacity*=smoothstep(-.25*size,.5*size,p.y);
      }else if(k<${spray.length*34+falls.length*10}){
        vec2 at=feet[(k-${spray.length}*34)%${falls.length}];
        float life=fract(r.x+t*(.05+.05*r.y));
        p=vec3(at.x+(r.z-.4)*5.-1.8*life,1.1+3.2*life*r.w,at.y-r.y*2.);
        size=1.+2.2*life;
        opacity=.42*smoothstep(0.,.2,life)*(1.-life);
      }else{
        float life=fract(r.x+t*(.07+.06*r.y)),side=float(k&1);
        p=vec3(mix(-.87,3.05,side)+(r.z-.5)*.24-.75*life*life+.1*sin(t*.7+r.w*6.)*life,.05+1.75*life*(.6+.6*r.w),(r.w-.5)*.3-.1);
        size=.07+.42*life;
        float h=heat(vec2(side*3.92-1.96,-2.39));
        opacity=.55*smoothstep(0.,.1,life)*pow(1.-life,1.5)*min(1.,ringPower()*h);
        tint=mix(vec3(.42,.45,.48),ringColor*1.1+.12,.75*exp(-life*2.4));
      }
      float d=distance(p,eye);
      tint=mix(k<${spray.length*34+falls.length*10}?tint*LIGHT:tint,vec3(.34,.375,.41)*HAZE,sat(d*.011));
      tint+=vec3(.5,.6,.8)*storm()*.5;
      return vec4(p,size);
    }
  `
};
