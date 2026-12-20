// North Atlantic tidal pool. The ocean lies on Y=0, with a second mirrored
// perspective camera below sea level for view-dependent planar reflections.
const scene={
  defaults:{ring:true,glow:75,rain:45,waves:55,mist:45,lightning:false,fps:48,zoom:0,camera:55,angle:50},
  range:.34,distance:15.6,height:1.55,target:[0,1.93,0],yaw:0,lift:.82,focal:2.99,
  build({grid,random:r,fbm,noise,TAU}){
    // Angular cross sections, longitudinal fractures and blocky basalt shelves.
    function basalt(x,z,rx,rz,h,detail=14,lean=0) {
      const phase=r()*21, twist=r()*.29-.145;
      const taper=h/rx>1.01&&z>4;
      if(h>.35&&z<5) detail=Math.floor(detail*1.78);
      grid(detail,Math.ceil(detail*.59),(u,v,emit)=>{
        const angle=u*TAU+phase+twist*v;
        const dx=Math.cos(angle),dz=Math.sin(angle);
        const s=Math.sin(v*Math.PI*.5);
        const fissure=fbm(dx*2.7+phase,dz*2.7+.29*v,4);
        const cut=fbm(dx*3+phase+v*1.35,dz*3.4+v*2.15,4);
        const radius=(taper?Math.pow(1-v,.69):Math.pow(1-v**1.5,.57))*(1+.83*fissure+.55*cut);
        const jagged=fbm(phase+dx*4*(1-v),dz*5+v*11,5);
        const y=h*((taper?v:s)*(1.16+.43*cut*(1-v))-.16+.091*jagged*(1-v));
        const spur=taper?.29*fbm(phase,v*5)+.095*jagged:.062*jagged;
        emit(x+rx*(radius*dx+lean*s+spur),y,z+rz*(radius*dz+spur),0x26303b,1);
      });
    }
    // Distant headland and isolated sea stacks.
    grid(161,110,(u,v,emit)=>{
      const x=-131+u*110,z=11+v*137;
      const face=1-Math.pow(u,4);
      const h=(25+fbm(x*.042,z*.039)*38)*face*(1-v*.69);
      emit(x+9*fbm(x*.056,z*.048),h-2,z,0x242931,1);
    });
    for(let i=0;i<48;i++){
      const z=4+r()*74;
      basalt(-15-z*.2-r()*7,z,2+4*r(),3+6*r(),2+r()*6,20,.17);
    }
    for(const a of [[11,62,8.6,5.1,12.7,66,-.41],[13.3,63,5,5,8.6,40,-.4],
       [6.9,62,3.8,3.6,7.3,36,.12],[-4,53,4.7,4.3,4.4,32,-.38],
       [-8.4,53,2,2,6.3,30,.27],[23,53,3.8,4,6.4,34,-.32],
       [33,69,2.1,1.7,3.3,23,.02],[-19,38,7,9,5.7,38,.51]])basalt(...a);
    for(let i=0;i<55;i++){
      const x=r()*84-42;
      basalt(x,27+r()*47,.3+r()*3,.8+r()*4,r()*.98,13);
    }
    // Tilted volcanic columns form irregular shoulders around the larger stacks.
    for(const [x,z,radius,peak] of [[10,62,7.2,12.7],[-5,54,4.2,5.9],[23,53,3.8,6.45],[-19,38,7.4,6.12]]){
      for(let i=0;i<34;i++){
        const dx=r()*2-1;
        const h=peak*(1-.74*Math.abs(dx))*(.51+.42*r());
        basalt(x+dx*radius,z-6*r(),radius*(.07+r()*.28),1+r()*2,h,17,r()*.71-.55);
      }
    }
    basalt(-21,18,8,7,10.5,53,-.42);
    basalt(-27,37,8.4,9,10.8,52,-.65);
    // Near shore has a deliberately open central pool for the reflection.
    for(const a of [[-4.5,-1.7,2.9,1.52,.82,56],[-2.65,-1.2,1.24,.84,.43,34],
       [7.7,.3,3.2,2.5,1.73,49],[5.32,-1.4,1.5,.9,.71,39],
       [4.18,-6.8,1.32,1.1,.64,38],[1.49,-9.6,.73,.61,.32,37],
       [-2.84,-7.7,.64,.59,.22,29],[-8,-5.7,3.7,4,.93,34]])basalt(...a);
    for(let i=0;i<220;i++){
      const dir=r()>.5?1:-1,z=r()*23-11.8;
      const x=dir*(4.41+r()*6.8+z*.133);
      const rad=.033+Math.pow(r(),3)*.33;
      basalt(x,z,rad*1.27,rad,rad*(.21+r()*.65),10);
    }
    for(const [x,z,rx,rz,h] of [[-4.5,-1.7,2.9,1.52,.82],[7.7,.3,3.2,2.5,1.73],
      [5.32,-1.4,1.5,.9,.71],[4.18,-6.8,1.32,1.1,.64],[1.49,-9.6,.73,.61,.32]]){
      for(let i=0;i<49;i++){
        const a=r()*TAU,d=.5+.68*r(),scale=(.065+.18*r());
        basalt(x+Math.sin(a)*rx*d,z+Math.cos(a)*rz*d,rx*scale,rz*scale,h*(1.34-d)*(.48+r()*.77),10,r()-.5);
      }
    }
    for(let i=0;i<750;i++){
      const z=-11+r()*8;
      const x=-3.95-z*.22-r()*2.2;
      const h=.026+.153*r()**3;
      basalt(x,z,h*1.52,h,h*(.53+.39*r()),7);
    }
    grid(142,110,(u,v,emit)=>{
      const x=-22+u*36,z=-18+v*29;
      const h=Math.max(-x-3.95-z*.22,x-7.-z*.14,-z-11.1);
      emit(x,h*.097+.23*fbm(x*1.2,z*1.6),z,0x22252b,2);
    });
    grid(512,12,(u,v,emit)=>{
      const a=u*TAU,b=v*TAU,R=3.09+.018*Math.cos(b);
      emit(1.09+R*Math.cos(a),2.39+R*Math.sin(a),.018*Math.sin(b),0xffad43,3);
    });
  },
  water({grid}){
    // Concentrate vertices in the near field. The mesh remains fixed in
    // world space, avoiding phase shifts as the camera travels.
    grid(348,247,(u,v,emit)=>{
      const z=-19+174*Math.pow(v,2.65);
      emit((u-.5)*(45+Math.max(0,z)*2.9),0,z,0x324150,4);
    });
  },
  common:`
    uniform vec2 resolution;
    uniform sampler2D mirror,shoreHeight;
    uniform float waves,ring,glow,rain,lightning,mist;
    const float groundOffset=0.;
    const vec2 center=vec2(1.09,2.39);
    const vec3 orange=vec3(1.,.255,.039);
    float ringPower(){return ring*glow/75.*(1.+.026*sin(1.37*t)+.014*sin(2.9*t));}
    float storm(){
      float q=mod(t+19.,28.);
      return lightning*(exp(-q*6.)+.62*exp(-abs(q-.24)*22.));
    }
    vec4 lightClip(vec3 p){return vec4(p,1.);}
    float swell(vec2 p){
      return sin(p.y*1.56+p.x*.18+t*1.49+.32*sin(p.x*1.3))+
        .44*sin(2.74*p.y-.61*p.x+2.21*t)+.18*sin(5.3*p.y+p.x*.84+t*3.6);
    }
    vec3 movePoint(vec3 p,int id){
      if(id==3 && (ring<.5||pass>.5))return vec3(0.,-50.,0.);
      if(id==4){
        float openSea=smoothstep(2.,16.,p.z);
        vec2 q=p.xz;
        p.y=waves*.01*((.012+.46*openSea)*swell(q)+.004*sin(q.x*8.+q.y*10.+2.*t));
        p.z+=waves*.002*openSea*cos(q.y*1.56+t*1.49);
      }
      return p;
    }
    vec3 emission(float d){
      return vec3(1.,.71,.23)*exp(-d*59.)+orange*(.85*exp(-d*11.)+.28*exp(-d*2.8));
    }
    // March a wind-advected cloud bank from its dark base to a sunlit top.
    vec3 atmosphere(vec3 v){
      float y=max(.056,v.y);
      vec3 dir=vec3(v.x,y,v.z);
      float light=pow(max(0.,dot(v,normalize(vec3(.39,.26,1.)))),15.);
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
        float density=smoothstep(.57,1.15,f-.14*light)*.55;
        float scatter=.083+.012*float(i)+(.27+.27*light)*max(0.,.99-f);
        col+=through*density*vec3(.91,.97,1.06)*scatter;
        through*=1.-density;
        p+=delta;
        if(through<.02)break;
      }
      col+=through*(sky+vec3(.29)*light);
      col*=.68+.26*detail;
      col+=vec3(.87,.94,1.)*(1.-through*.7)*(.29*mass+.086*wisp-.049);
      col=mix(vec3(.348,.375,.402),col,smoothstep(.044,.22,y));
      col+=vec3(.95,.97,1.)*(mass-.32)*.19*smoothstep(.01,.17,v.y);
      col+=vec3(.7,.82,1.)*storm()*(.13+light);
      return col;
    }
    float impact(vec2 p){
      vec2 cell=floor(p);
      float n=noise2(cell+.174);
      float age=fract(t*.925+n*17.);
      float d=length(fract(p)-.5+.23*(vec2(n,fract(n*61.))-.5));
      float crest=d-.39*sqrt(age);
      return sin(crest*113.)*exp(-abs(crest)*31.)*(1.-age)*smoothstep(.0,.078,age);
    }
    vec3 ocean(vec3 p,vec3 ray) {
      vec2 q=p.xz;
      float farSea=smoothstep(2.,17.,p.z);
      float amp=waves*.01;
      float broad=noise2(q*vec2(3.2,7.)+vec2(.26*t,-.55*t))-.5;
      float chop=noise2(q*vec2(9.,19.)+vec2(-.83*t,1.32*t))-.5;
      float detail=noise2(q*vec2(22.,44.)+vec2(.97*t,-1.61*t))-.5;
      float drop=rain>.0?impact(q*1.85)*rain*.01:0.;
      float slope=(swell(q+vec2(0.,.04))-swell(q-vec2(0.,.04)))*12.5;
      vec3 normal=normalize(vec3(amp*(broad*.16+chop*.094+detail*.048)+drop*.049,1.,
          -amp*(slope*(.011+.37*farSea)+broad*.042+chop*.028+detail*.012)-drop*.022));
      vec3 reflected=reflect(ray,normal);
      float fresnel=.16+.84*pow(1.-sat(dot(-ray,normal)),4.);
      vec4 clip=project(p); vec2 uv=clip.xy/clip.w*.5+.5;
      vec2 offset=normal.xz*vec2(.32,.23);
      vec3 image=texture(mirror,clamp(uv+offset,vec2(.002),vec2(.998))).rgb;
      vec3 col=mix(vec3(.066,.094,.116),image,.25+.69*fresnel);
      float foam=smoothstep(.24,.54,p.y+.166*fb(q*5.+t*.29))*farSea;
      col+=vec3(.53,.58,.61)*foam;
      col+=.13*drop+.042*chop*amp;
      if(ring>.5 && p.z<.0 && reflected.z>.001){
        vec2 hit=p.xy-reflected.xy*p.z/reflected.z;
        float radial=abs(length(hit-center)-3.09);
        col+=ringPower()*emission(radial/(1.-p.z*.068))*(.2+1.57*fresnel);
      }
      return col;
    }
    float ground(vec2 pos,float lod) {
      return 3.*textureLod(shoreHeight,pos/24.+.5,lod).r;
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
    // Triplanar material sampling gives continuous veins across cliff seams.
    float stone(vec3 p,vec3 n,float lod){
      vec3 w=n*n;w*=w;
      w/=max(.001,w.x+w.y+w.z);
      vec3 s=vec3(textureLod(surfaceMap,p.zy*vec2(1.,-1.),lod).g,
                  textureLod(surfaceMap,p.xz,lod).g,
                  textureLod(surfaceMap,p.xy*vec2(1.,-1.),lod).g);
      return dot(s,w);
    }
    vec3 shade(vec3 p,vec3 n,vec3 albedo,int id){
      vec3 view=normalize(p-eye);
      float d=distance(eye,p);
      if(id==3){
        vec3 axis=vec3(center+normalize(p.xy-center)*3.09,0.);
        float edge=abs(dot(view,normalize(p-axis)));
        return vec3(2.,.57+.56*edge,.065+.49*edge)*ringPower();
      }
      vec3 col;
      if(id==4)col=ocean(p,view);
      else {
        float lod=clamp(log2(d*.16),.0,6.);
        vec3 q=p*.344;
        float relief=stone(q,n,lod);
        float micro=stone(p*1.14,n,lod+1.25);
        float value=(relief*.72+micro*.28);

        float stepSize=.0013*exp2(lod);
        vec3 gradient=vec3(stone(q+vec3(stepSize,0.,0.),n,lod),
                           stone(q+vec3(0.,stepSize,0.),n,lod),
                           stone(q+vec3(0.,0.,stepSize),n,lod))-relief;
        vec3 normal=normalize(n-(gradient-dot(gradient,n)*n)*1.91);
        vec3 bounce=reflect(view,normal);
        float diff=sat(dot(normal,normalize(vec3(.54,.56,.63))));
        float rim=pow(1.-sat(dot(-view,normal)),3.);
        float ambient=.12+.4*sat(normal.y)+.59*diff;
        float wet=pow(sat(bounce.y+.28),4.)*(.018+.52*value)*exp(-d*.042);
        col=albedo*(.17+2.32*value)*ambient;
        col+=vec3(.64,.75,.9)*(wet+.21*rim*value);
        col*=.67+smoothstep(.0,.68,value)*.81;
        if(id==2)col*=.67;
        if(ring>.5 && d<35.){
          vec3 nearPoint=vec3(center+normalize(p.xy-center)*3.09,0.);
          nearPoint.y=max(nearPoint.y,.08);
          vec3 l=nearPoint-p;
          float illum=sat(dot(normal,normalize(l)));
          float spec=pow(sat(dot(normalize(l),bounce)),12.);
          float edge=pow(sat(dot(normalize(l+vec3(0.,.61,0.)),bounce)),6.);
          float occlusion=visibility(p+.02*normal,nearPoint);
          col+=orange*ringPower()*(1.12*illum+2.7*spec+1.76*edge)*(.16+3.1*value)*exp(-length(l)*.66)*occlusion;
        }
        col+=vec3(.68,.77,.94)*storm()*(.02+.18*sat(n.y));
      }
      col*=contact(p);
      float vapor=0.;
      if(mist>.0){
        vec3 stepDir=(p-eye)/6.;
        vec3 q=eye+stepDir*.5;
        for(int i=0;i<6;i++,q+=stepDir){
          vapor+=exp(-abs(q.y-.87)*.41)*noise3(q*vec3(.133,.41,.13)+vec3(t*.063,0.,0.));
        }
      }
      float fog=1.-exp(-max(0.,d-7.)*(.007+vapor*mist*.000092));
      col=mix(col,vec3(.385,.418,.452),fog);
      col+=vec3(.21,.22,.23)*exp(-abs(p.y)*.68)*smoothstep(14.,55.,d)*(mist*.013);
      return col;
    }
    vec3 halo(vec3 v,float dist){
      if(ring<.5||pass>.5||v.z<=.001)return vec3(0.);
      float z=-eye.z/v.z;
      vec2 q=eye.xy+v.xy*z;
      float d=abs(length(q-center)-3.09);
      return ringPower()*emission(d)*smoothstep(-.035,.04,q.y)*smoothstep(z-.21,z+.085,dist);
    }
  `
};
