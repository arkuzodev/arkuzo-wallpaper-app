// Blue hour in a mountain pass. The crossing runs along world X, rails at Y=0.
const scene={
  defaults:{train:true,speed:50,interval:18,snow:55,wind:35,mist:50,fps:48,zoom:0,camera:55,angle:50},
  range:.21,distance:190,height:10,target:[0,5,0],yaw:-.19,lift:6,focal:2.86,
  build({grid,box,tube,pt,tri,quad,random:r,noise,fbm,TAU,shadowStart,nearStart}){
    const dark=0x172849, steel=0x384867, frost=0x93afe3;
    const bell=x=>Math.exp(-x*x);
    // Snow-covered high range, ridged erosion and smaller foothills.
    grid(400,136,(u,v,emit)=>{
      const x=(u-.5)*2950,z=340+v*1160;
      const ridge=123+44*Math.sin(x*.006+1.6)+57*Math.cos(x*.014-2)+86*fbm(x*.003,7);
      const h=bell((z-960-x*.08)/380)*(ridge+315*fbm(.0036*x,.0032*z)
        -105*Math.abs(fbm(x*.013,z*.01))+54*fbm(.036*x,.021*z));
      emit(x,h-22,z,0xaac6f5,1);
    });
    function height(x,z){
      const river=26*Math.sin(z*.019)+14;
      const slope=Math.abs(x-river);
      const cut=1-bell(slope/(76+Math.max(0,z)*.12));
      const bank=23*bell((z+154)/54)*(1-bell((x-3)/46));
      const rough=fbm(x*.018,z*.017)*28+fbm(x*.066,z*.067)*3;
      const rim=49+Math.max(0,z)*.064+47*fbm(x*.005,z*.008);
      return -55+cut*rim+rough+bank+Math.max(z-95,0)*.112+Math.max(0,Math.abs(x)-110)*.097;
    }
    shadowStart();
    grid(286,216,(u,v,emit)=>{
      const x=(u-.5)*930,z=-244+v*805;
      emit(x,height(x,z),z,0x5979ad,2);
    });
    grid(36,124,(u,v,emit)=>{
      const z=v*470-193;
      emit(26*Math.sin(z*.019)+14+(u-.5)*98,-49+.1*noise(u*12,v*40),z,0x6a93c4,3);
    });

    // Tapered needle sprays, with snow accumulating on the upper branches.
    function pine(x,y,z,h,lod){
      const width=h*(.12+r()*.083)*(lod===3?.92:1.);
      if(lod===0){
        // Crossed crowns retain a full silhouette on the far hillside.
        const phase=r()*TAU,seed=Math.floor(r()*255);
        for(let j=0;j<3;j++){
          const a=phase+j*TAU/6;
          grid(1,1,(u,v,emit)=>{
            const span=(2*u-1)*width;
            emit(x+span*Math.cos(a),y+v*h,z+span*Math.sin(a),
              (u*255<<16)|(v*255<<8)|seed,8);
          });
        }
        return;
      }
      tube([x,y-1,z],[x,y+h*.988,z],h*.024,h*.002,0x24304c,4,lod===3?8:4);
      const layers=lod===3?20:13, count=lod===3?9:7;
      for(let j=0;j<layers;j++){
        const s=j/layers;
        const cy=y+h*(1-s*.84);
        const len=width*(.19+Math.pow(s,.76));
        const start=r()*TAU;
        for(let k=0;k<count;k++){
          const a=start+TAU*(k+r()*.56)/count;
          const dx=Math.cos(a),dz=Math.sin(a),l=len*(.55+r()*.57);
          const drop=l*(-.09+.38*r())+h*.011;
          if(r()<.1)continue;
          tube([x,cy,z],[x+dx*l*.82,cy-drop*.7,z+dz*l*.82],l*.018,.008,0x151d31,4,4);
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
    for(let i=0;i<17500;i++){
      const x=(r()-.5)*820,z=r()*577-41,y=height(x,z);
      if(y< -48||Math.abs(z)<6)continue;
      if(Math.abs(x)>196+z*.96)continue;
      pine(x,y-.8,z,3+r()*7,0);
    }
    nearStart();
    for(let i=0;i<470;i++){
      const z=-145+r()*154,x=(r()-.5)*329;
      if(Math.abs(x)<46||Math.abs(z)<7||z< -104)continue;
      const y=height(x,z);
      if(y> -51)pine(x,y-1,z,6+12*r(),2);
    }
    for(const [x,z,h] of [[-53,-121,56],[-69,-119,42],[-57,-99,32],[-44,-103,41],[-73,-95,32],[56,-88,19],[65,-96,26]]){
      const y=height(x,z);
      pine(x,y-1,z,Math.max(h,(x< -51?48:-9)-y),3);
    }

    // Masonry viaduct with extruded arches, cutwaters and an open railing.
    for(let i=-5;i<5;i++){
      const x=i*36;
      box(x,-32,0,3.8,60,6.6,0x506084,5);
      box(x,-48,0,5.4,4.4,8.3,0x354971,5);
      box(x,-45.9,0,5.8,.4,8.7,0x97b1de,5);
      box(x,-5,0,5.1,2.1,7.2,0x546a94,5);
      box(x,-3.6,0,6.7,.74,7.5,0x7d91b4,5);
      for(const side of [-1,1]){
        grid(44,1,(u,v,emit)=>{
          const a=u*Math.PI;
          emit(x+18-16.5*Math.cos(a),-2-v*(16-14*Math.sin(a)),side*3,0x62789e,5);
        });
        grid(44,1,(u,v,emit)=>{
          const a=u*Math.PI;
          emit(x+18-(16.5-v)*Math.cos(a),-18+(14+v)*Math.sin(a),side*3.1,0x41557a,5);
        });
      }
      grid(44,1,(u,v,emit)=>{
        const a=u*Math.PI;
        emit(x+18-16.5*Math.cos(a),-18+14*Math.sin(a),v*6-3,0x243858,5);
      });
    }
    box(0,-1.69,0,360,2.03,6.58,0x667ea1,5);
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
    // Moving rolling stock. Open window bays reveal seats, warm ceiling and passengers.
    for(const cx of [-9.28,9.28]){
      const red=0xc03524, redDark=0x892024, trim=0xf59a53;
      box(cx,.69,0,17.92,.48,2.56,dark,10);
      box(cx,1.4,0,18,1.14,3,red,10);
      box(cx,3.36,0,18,.45,3,red,10);
      box(cx,3.68,0,18.05,.24,3.12,steel,10);
      box(cx,3.84,0,17.86,.13,2.75,0xc0cce0,10);
      box(cx,3.02,0,17.8,.12,2.83,0xffcf79,11);
      box(cx,2.5,1.32,17.7,1.45,.09,0xffb452,11);
      for(const sign of [-1,1]){
        box(cx,1.82,sign*1.505,17.95,.072,.04,trim,10);
        box(cx+sign*8.95,2.1,0,.1,2.63,2.98,redDark,10);
        box(cx+sign*9.02,2.61,0,.05,.97,2.35,0x584859,10);
        box(cx+sign*5,4.03,0,3.2,.29,1.65,steel,10);
        for(let j=0;j<=12;j++){
          const x=cx-8.67+j*1.445;
          box(x,2.51,sign*1.43,j%6===0?.62:.18,1.27,.14,red,10);
          if(j%6===0)box(x,1.41,sign*1.52,.045,1.07,.04,redDark,10);
          if(j<12){
            box(x+.74,2.37,sign*1.461,.04,1.07,.07,0x593735,10);
            box(x+.64,1.88,sign*.79,.35,.72,.76,0xb46034,10);
            if(r()>.64)tube([x+.76,2,sign*.68],[x+.76,2.5,sign*.68],.22,.13,0x613632,10);
          }
        }
        box(cx+sign*5.96,.61,0,3.48,.61,2.44,0x14203a,10);
        for(const j of [-1,1]){
          const x=cx+sign*5.96+j*1.11;
          tube([x,.45,-1.26],[x,.45,1.26],.48,.48,0x0d1526,10,14);
        }
      }
    }
    box(0,1.8,0,.66,2.3,2.24,0x292739,10);
    for(const side of [-1,1])box(-18.34,1.44,.95*side,.15,.34,.33,0xffedb5,11);
  },
  common:`
    uniform vec2 resolution;
    uniform float train,mist,wind;
    uniform highp sampler2DShadow shadowMap;
    const float groundOffset=55.;
    const vec3 sun=vec3(-.669,.451,.59);
    vec3 movePoint(vec3 p,int id){
      if(id>=10)p.x+=train>.5?trainX:800.;
      if(id==4 || id==7)p.x+=wind*.00082*sin(t*1.14+p.x*.39+p.z*.21)*sin(p.y*.35);
      return p;
    }
    vec4 lightClip(vec3 w){
      vec3 right=normalize(cross(sun,vec3(0,1,0)));
      return vec4(dot(right,w)/203.,dot(cross(right,sun),w)/142.,-dot(sun,w)/430.,1.);
    }

    vec3 halo(vec3 v,float d){return vec3(0.);}
    float shadowAt(vec3 w){
      vec3 uv=lightClip(w).xyz*.5+.5;
      if(any(lessThan(uv,vec3(.001)))||any(greaterThan(uv,vec3(.999))))return 1.;
      uv.z-=.0003;
      return .25*(texture(shadowMap,uv+vec3(.00028,.00028,0.))+
        texture(shadowMap,uv+vec3(-.00028,.00028,0.))+
        texture(shadowMap,uv+vec3(.00028,-.00028,0.))+
        texture(shadowMap,uv+vec3(-.00028,-.00028,0.)));
    }
    vec3 atmosphere(vec3 v){
      float y=max(.06,v.y);
      vec3 c=mix(vec3(1.,.616,.49),vec3(.315,.462,.814),smoothstep(.052,.185,y));
      c=mix(c,vec3(.072,.148,.41),smoothstep(.19,.62,y));
      vec2 uv=vec2(4.*v.x,3.*v.y+v.x*.13+noise2(v.xy*5.)*.08);
      float n=fb(uv*vec2(.86,5.4)+vec2(.014*t,1.79));
      float cirrus=fb(uv*vec2(2.63,12.1)+.022*t);
      c=mix(c,vec3(.99,.74,.72),smoothstep(.47,.78,n*.6+cirrus*.4)*.51);
      c+=vec3(.26,.115,.045)*exp(-length(vec2(v.x+.025,y-.137))*7.);
      float stars=noise2(uv*169.);
      c+=smoothstep(.951,.998,stars)*smoothstep(.19,.34,y)*.72;
      return c;
    }
    float valleyMist(vec3 w,float dist){
      if(mist<=0.)return 0.;
      vec3 stepDir=(w-eye)/7.;
      vec3 p=eye+stepDir*.5;
      float sum=0.;
      for(int i=0;i<7;i++,p+=stepDir){
        float layer=exp(-abs(p.y+16.-p.z*.066)*.05);
        float n=noise3(p*vec3(.021,.065,.022)+vec3(t*.038,0,0));
        sum+=layer*smoothstep(.35,.76,n);
      }
      return 1.-exp(-sum*min(dist,715.)*.000085*mist);
    }

    vec3 needles(vec3 w,vec3 pigment,float strength){
      float exposure=shadowAt(w)*.5+.55;
      float sunlit=pow(sat(pigment.g),1.46);
      vec3 c=mix(vec3(.026,.06,.113),vec3(.46,.656,.98),sunlit);
      c*=exposure*(.56+.73*strength);
      float depth=distance(eye,w);
      float haze=1.-exp(-depth*.00114);
      haze+=.58*smoothstep(86.,150.,depth)*smoothstep(1.,27.,-w.y);
      return mix(c,vec3(.42,.54,.79),haze);
    }
    vec3 shade(vec3 w,vec3 n,vec3 albedo,int id){
      float d=distance(w,eye);
      float facing=max(0.,dot(n,sun));
      float vis=d<460.?shadowAt(w):1.;
      float tex=fb(w.xz*.7+w.yy*.39);
      vec3 c=albedo*(.46+.33*n.y+tex*.27)+albedo*vec3(.52,.35,.29)*facing*vis;
      if(id==1){
        vec2 mountainUV=vec2(w.x+.12*w.z,-w.y+.087*w.z)*.00241;
        float strata=textureLod(detailMap,mountainUV,1.34).g;
        float snowline=smoothstep(.16,.86,.27*abs(n.y)+strata*.85+(tex-.5)*.38);
        c=mix(vec3(.043,.106,.23),vec3(.46,.63,.94),snowline)*(.67+.34*tex);
        float lastLight=smoothstep(76.,127.,w.y+tex*25.);
        c+=vec3(1.48,.57,.225)*lastLight*pow(facing,1.4)*(.31+strata);
      }else if(id==2){
        c*=.36+tex*.39;
      }else if(id==3){
        c+=vec3(.08,.095,.135)*noise2(w.xz*vec2(.45,3.)+t*.86);
        c*=.56+.23*noise2(w.xz*vec2(.06,.27)+t*.13);
      }else if(id==4){
        c*=.36+.56*tex;
        float cap=smoothstep(.43,.88,n.y+.26*tex);
        float needle=noise2(w.xz*12.+w.yy*17.);
        c+=vec3(.142,.176,.238)*cap*(.41+.59*vis)*(.58+.62*needle);
        c*=.77+.39*needle;
      }else if(id==8){
        float dust=smoothstep(.57,.98,noise2(w.xz*1.6+w.yy*4.))*(.2+.8*vis);
        c=mix(vec3(.016,.039,.096),vec3(.29,.42,.67),dust*.62);
        c*=.53+.44*albedo.b+.33*tex;
      }else if(id==5){
        vec2 stones=w.xy*vec2(.85,2.1);
        stones.x+=.5*mod(floor(stones.y),2.);
        vec2 mortar=smoothstep(vec2(.0),vec2(.095),fract(stones));
        c*=.72+.21*noise2(w.xy*3.)+.09*noise2(floor(stones))+.09*mortar.x*mortar.y;
        if(train>.5)c+=vec3(.58,.235,.047)*exp(-abs(w.x-trainX+19.)*.24-abs(w.y)*.65);
      }else if(id==10)c=albedo*(.79+.2*n.y+.3*facing*vis);
      else if(id==11)c=albedo*1.38;
      float distanceHaze=1.-exp(-d*.00112);
      vec3 air=mix(vec3(.265,.385,.68),vec3(.42,.55,.84),smoothstep(170.,780.,d));
      c=mix(c,air,distanceHaze*(id==1?.74:id>=10?.46:1.));
      float fog=valleyMist(w,d);
      c=mix(c,vec3(.50,.625,.919),fog*(id>=10?.16:id==5?.43:id==1?.44:.64));
      if(w.y< -6.) {
        float belt=smoothstep(6.,45.,-w.y);
        float eddy=fb((w.xz+w.yy)*.039+vec2(.038*t,0.));
        c=mix(c,vec3(.55,.665,.919),sat(mist*.019*belt*eddy));
      }
      if(train>.5){
        vec3 ray=normalize(w-eye);
        vec3 toLamp=vec3(trainX-18.36,1.5,-1.)-eye;
        float nearLamp=length(cross(ray,toLamp));
        c+=vec3(1.,.49,.12)*exp(-nearLamp*.89)*smoothstep(length(toLamp)-3.,length(toLamp),d);
      }

      return c;
    }

  `
};
