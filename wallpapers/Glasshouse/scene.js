/* Glasshouse: path-traced light layers, blended by time and weather. Water, leaves, beams, rain and snow are drawn live. */
(() => {
  const canvas = document.querySelector('canvas');
  const gl = canvas.getContext('webgl2', {alpha:false, antialias:false, depth:false, powerPreference:'default'});
  const cfg = {weather:'Auto (Live)', time:'Auto (Clock)', intensity:100, mist:35, fountain:true, fireflies:true, lightning:true, camera:45, fps:48};
  const LOOKS = ['morning', 'midday', 'evening', 'night', 'grey', 'snowy', 'storm'], FULL = 2560, SLOTS = 4, STORM = 6;
  const PICK = {weather:{Clear:'Clear', Cloudy:'Cloudy', Rain:'Rain', Thunderstorm:'Thunderstorm', Snow:'Snow', Fog:'Fog'}, time:{Morning:'morning', Midday:'midday', Evening:'evening', Night:'night'}};
  const MAPS = ['maps', 'beams', 'extra'], PATCH = [360, 728];   // where the bare- pictures belong in the full layers
  const RINGS = 8, FALLING = 3000;
  let ready = false, paused = false, idle = false, time = 40, frame = 0, timer = 0, previous = 0, deadline = 0, clock = 0;
  let scene, bits, openings, plain, wide = 0, epoch = 0;
  let bare = false, swapping = null;                     // bare: the pictures on screen show no fountain
  let flash = 0, nextFlash = 3, strikes = 0, nextDrip = 0, drip = 0, showers = 0;
  const looks = LOOKS.map(name => ({name, tex:null, width:0, loading:false, now:0, goal:0}));
  const sky = {grey:0, rain:0, snow:0, fog:0, storm:0, wind:.5}, goal = {...sky};
  const rings = new Float32Array(RINGS * 4).fill(-99), share = new Float32Array(SLOTS), order = [0, 1, 2, 3, 4, 5];

  const vert = `#version 300 es
    out vec2 uv;
    void main(){uv=vec2(gl_VertexID&1,gl_VertexID>>1)*2.;gl_Position=vec4(uv*2.-1.,0,1);}`;
  const head = `#version 300 es
    precision highp float;precision highp int;
    uniform float t,fast;   // seconds; the wrapped one keeps quick movement smooth after days of running
    uniform vec4 view;      // half size of the visible part of the layers, camera offset in metres
    uniform vec4 air;       // rain, snow, fog, storm
    uniform vec4 day;       // share of morning, midday, evening, night
    uniform vec4 mood;      // grey sky, wind, low mist, lightning
    uniform sampler2D maps,beams,extra,noise;
    const vec3 EYE=vec3(-.55,-3.6,1.62);
    const vec3 R=vec3(.99895,-.04587,0),U=vec3(-.00723,-.15737,.98751),F=vec3(.0453,.98647,.15753);
    const vec2 LENS=vec2(.72,.405);
    float far(float v){return pow(100.,v);}
    float beam(vec2 s){
      vec3 b=texture(beams,s).rgb;float m=texture(extra,s).r;
      vec4 k=vec4(b.r,m,b.g,b.b);
      return dot(k*k,day);
    }
    float shine(){return (1.-mood.x)*(.72+.56*texture(noise,vec2(t*.006,.31)).r);}   // thin clouds drift past the sun
    vec3 sun(){return day.x*vec3(1.,.70,.36)+day.y*vec3(.74,.69,.56)+day.z*vec3(1.,.47,.18)+day.w*vec3(.15,.24,.42);}
    vec2 hash(vec2 p){vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return fract((q.xx+q.yz)*q.zy);}
    vec3 lit(){                                          // the light that moving water catches, graded like the picture behind it
      vec3 c=mix(day.x*vec3(.80,.76,.66)+day.y*vec3(.90,.94,.93)+day.z*vec3(.84,.60,.45)+day.w*vec3(.40,.54,.74),mix(vec3(.70,.78,.84),vec3(.36,.47,.62),day.w),mood.x);
      c*=mix(vec3(1),vec3(.60,.66,.74),air.w*(1.-.5*day.w))*mix(vec3(1),vec3(.92,.79,.72),day.z*mood.x);
      return c+mood.w*vec3(.55,.60,.66);
    }
  `;
  const sceneF = head + `
    in vec2 uv; out vec4 o;
    uniform sampler2D l0,l1,l2,l3,bolt;
    uniform vec4 share;
    uniform float spout;                                 // 0 without the fountain
    uniform vec4 rings[${RINGS}];
    vec3 look(vec2 s){
      vec3 c=texture(l0,s).rgb*share.x;
      if(share.y>0.)c+=texture(l1,s).rgb*share.y;
      if(share.z>0.)c+=texture(l2,s).rgb*share.z;
      if(share.w>0.)c+=texture(l3,s).rgb*share.w;
      return c;
    }
    vec2 ring(vec2 d,float age,float size){             // slope of one ring running outwards
      float r=length(d)+1e-4,x=(r-age*size)/(size*.16);
      return d/r*sin(x*3.2)*exp(-x*x)*exp(-age*2.2);
    }
    float open(vec2 p){                                  // where the roof is missing above the water
      return clamp(1.25-length((p-vec2(-.4,25.))/vec2(3.6,11.)),.0,1.)+.6*smoothstep(1.2,.2,abs(p.x+2.6))*smoothstep(4.,1.,abs(p.y-9.5))+.10;
    }
    vec2 slope(vec2 p,float d){
      vec2 a=texture(noise,p*.11+vec2(t*.011,t*.007)).rg-.5,b=texture(noise,p*.29-vec2(t*.017,-t*.013)).ba-.5;
      vec2 n=a*.30+b*.26*(.6+.6*mood.y);
      vec2 f=p-vec2(.55,13.);float r=length(f);            // the fountain keeps the pool moving
      n+=f/r*sin(r*13.-t*5.)*.10*exp(-(r-1.3)*.85)*step(1.3,r)*spout;
      for(int i=0;i<${RINGS};i++){float age=t-rings[i].z;vec2 e=p-rings[i].xy;if(age<2.4&&dot(e,e)<3.6)n+=ring(e,age,.62)*rings[i].w;}
      if(air.x>.01&&d<26.){
        float fade=smoothstep(26.,12.,d),lets=open(p)*.85;
        for(int k=0;k<2;k++){
          float cell=k==0?.34:.21;
          vec2 q=p/cell+float(k)*17.3,id=floor(q);
          float beat=t*(1.1+.5*float(k))+hash(id).x*7.;
          vec2 h=hash(id+floor(beat)*vec2(3.7,9.1));
          if(h.x<air.x*lets)n+=ring((q-id-.5-(h-.5)*.4)*cell,fract(beat)*1.1,cell*.42)*fade*1.1;
        }
      }
      return n;
    }
    void main(){
      vec2 q=(uv*2.-1.)*view.xy,s=q*.5+.5;
      float blur=far(textureLod(maps,s,4.).r);
      s+=view.zw/(blur*LENS*2.);
      q=s*2.-1.;
      vec3 m=texture(maps,s).rgb;
      vec3 ray=normalize(F+R*q.x*LENS.x+U*q.y*LENS.y);
      float d=far(m.r);
      vec3 p=EYE+ray*d,soft=EYE+ray*(1./(.055+.6*max(-ray.z,0.)));   // exact point, and one that never jumps, for drifting mist
      vec2 at=s;float glint=0.;
      if(m.g>.02){                                       // water: the slope bends what it mirrors
        vec2 n=slope(p.xy,d);
        vec2 off=vec2(n.x*.030,n.y*.050)/(1.+.05*d);
        off*=texture(maps,s+off).g*m.g;
        at+=off;
        glint=(n.y*1.3+n.x*.5)*m.g/(1.+.05*d);
      }else if(m.b>.02){                                 // leaves move with the air, near ones more on screen
        vec2 w=texture(noise,q*vec2(.9,.5)+vec2(t*.021,-t*.013)).rg-.5+.45*(texture(noise,q*vec2(3.2,1.8)+t*.045).ba-.5);
        vec2 off=w*(.010+.016*mood.y)/max(blur*.34,1.1);
        at+=off*texture(maps,s+off).b*m.b;
      }
      vec3 c=look(at);
      vec4 g=vec4(texture(extra,at).rgb,0);
      if(air.x>.01&&g.b>.1){                             // rivulets winding down the panes, a heavy drop leading each
        float wet=0.,bend=0.;
        for(int k=0;k<2;k++){
          float n=k==0?70.:121.,x=at.x*n+(texture(noise,vec2(at.x*1.3,at.y*(k==0?.9:1.4))).r-.5)*5.,id=floor(x);
          vec2 h=hash(vec2(id,float(k)*7.+3.));
          float f=(fract(x)-.5-(h.x-.5)*.4)*3.4,run=fract(at.y*(1.1+h.y)+fast*(.05+.10*h.x)+h.y*9.);
          float on=smoothstep(1.,.0,abs(f))*step(h.y,.62*min(air.x,1.))*(.22+.78*smoothstep(.75,.0,run)*smoothstep(.0,.02,run));
          wet=max(wet,on);bend+=f*on;
        }
        wet*=smoothstep(.1,.6,g.b);
        c=mix(c,look(at+vec2(bend*.0035,.006*wet)),wet)*(1.-wet*.13+.30*wet*smoothstep(.1,.6,-bend));
      }
      c*=c;                                              // light adds up in linear space (gamma 2 is close enough)
      c*=1.+glint*2.2;
      float night=day.w,dark=1.-night*.93;
      // Weather grades the shared grey layer: blue snow light, heavy storm light, warm dusk.
      float dusk=day.z*mood.x,l=dot(c,vec3(.3,.55,.15));
      c=mix(c,vec3(l)*vec3(.90,1.,1.12),.10*air.y+.45*air.y*night+.30*air.w);
      c*=mix(vec3(1),vec3(.36,.43,.55),air.w*(1.-.5*night));
      c*=mix(vec3(1),vec3(.84,.62,.52),dusk*(1.-air.w)*(1.-air.y*.6));
      c*=1.-mood.x*night*.28;
      c*=mix(vec3(1),vec3(.42,.64,1.06)*(.45+2.6*l),min(1.,air.y*1.3)*night);                // moonlit snow: blue, with dark hollows
      if(mood.w>.004){vec3 b=texture(bolt,at).rgb;c=mix(c,b*b*vec3(.95,1.,1.12),mood.w);}
      // Mushrooms breathe; brightest at night.
      float pulse=.75+.25*sin(t*.55+p.y*1.7+p.x*2.);
      c+=vec3(.02,.62,.54)*g.g*pulse*(night*.35+day.z*.10+air.w*.30);
      // Air: real distance, drifting banks low over the water, and fog when the weather brings it.
      vec2 w=soft.xy*.045+vec2(t*.010,-t*.006);
      float bank=texture(noise,w).r*.62+texture(noise,w*2.7+soft.z*.09-t*.004).g*.38;
      float low=exp(-max(p.z,0.)*1.15)*smoothstep(3.,16.,d)*smoothstep(8.6,6.,abs(p.x));
      float veil=1.-exp(-(mood.z*mix(.5,1.,mood.x)*low*smoothstep(.34,.72,bank)*(1.5+.7*air.x)+air.z*(.030+.055*bank)*(max(d,7.)-2.)*(.55+.45*exp(-max(p.z,0.)*.16))));
      vec3 haze=mix(vec3(.47,.50,.49),vec3(.60,.68,.78),air.y)*dark*(1.-air.w*.80)+vec3(.010,.026,.050)*night;
      haze=mix(haze,sun()*(day.x*.62+day.y*.60+day.z*.55+day.w*.10),(1.-mood.x)*.75);
      haze*=mix(vec3(1),vec3(.62,.45,.36),dusk);
      haze+=vec3(.55,.24,.07)*dusk*(1.-air.w)*pow(max(dot(ray,vec3(.368,.879,.306)),0.),9.);
      c=mix(c,haze+mood.w*vec3(.35,.42,.5),veil*.92);
      if(air.x>.01&&d>9.){                               // far rain: fine falling lines in curtains that the wind pushes along
        float tilt=(.05+.10*air.w)*mood.y,x=q.x+q.y*tilt;
        float sheet=smoothstep(.30,.78,texture(noise,vec2(x*.42-t*.022,t*.011)).r*.7+texture(noise,vec2(x*1.3-t*.05,.4)).g*.3);
        float line=smoothstep(.50,.92,texture(noise,vec2(x*2.6,q.y*.16+fast*.21)).r)+.8*smoothstep(.52,.95,texture(noise,vec2(x*4.4+.37,q.y*.25+fast*.27)).g);
        float much=min(air.x,1.5)*smoothstep(9.,42.,d)*(.35+.65*sheet);
        c=mix(c,(haze*1.15+mood.w*vec3(.6,.7,.8)),min(much*(.10+.34*line),.8));
      }
      // Sunbeams with slow dust in them.
      float ray1=mood.x<.97?beam(s):0.;
      if(ray1>.002){
        vec2 k=s*vec2(3.2,1.9);
        float dust=.62+.76*texture(noise,k*.8+vec2(t*.006,t*.004)).g*texture(noise,k*2.6-vec2(t*.009,-t*.005)).r*2.;
        vec3 b=min(sun()*ray1*dust*shine()*1.25,.92);
        c=1.-(1.-min(c,1.))*(1.-b);
      }
      c=sqrt(clamp(c,0.,1.));
      c=mix(c,c*c*(3.-2.*c),(.42+.40*air.w)*mood.x*(1.-air.z*.6)*(1.-night)*(1.-air.y*.7));   // grey light is flat; give it back some depth
      c*=1.-.20*smoothstep(.40,.02,uv.x)*(1.-night*.5);  // quieter where the desktop icons are
      float grain=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));
      o=vec4(c+(grain-.5)/255.*1.4,1);
    }`;

  // Everything small that moves through the hall. One quad each, hidden behind whatever stands in front.
  const RAIN = 0, SNOW = 1, FLIES = 2, DUST = 3, FALLS = 4, PETALS = 5, SPRAY = 6, MIST = 7, NEAR = 8, RUNOFF = 9, SPLASH = 10;
  const STRIPS = 40, STEPS = 9;                          // the falls: strips round each lip, steps from lip to basin
  const bitV = head + `
    layout(location=0) in vec4 from;                     // an opening in the roof and a random number
    uniform int kind; uniform vec2 size;
    out vec2 c; out vec4 tone; flat out float dist; flat out float tier;
    const vec2 MID=vec2(.55,13.);                        // the fountain
    float h(float n){return fract(sin(n*91.345+n*n*.0137)*47453.5453);}
    vec3 put(vec3 p){vec3 v=p-EYE;float z=max(dot(v,F),.05);return vec3((vec2(dot(v,R)-view.z,dot(v,U)-view.w)/(z*LENS))/view.xy,z);}
    float clear(float d){return exp(-air.z*.055*max(d-5.,0.));}      // fog swallows what is far
    float lean(){return (.05+.09*air.w)*mood.y;}
    vec3 shower(float i,out float v,out float top){      // where drop i is now; some fall close by, where the roof has no holes
      vec3 s=from.xyz;float r=from.w;
      if(h(i+.9)<.34)s=vec3(h(i+.13)*8.6-4.3,1.2+13.*h(i+.31),9.);
      v=9.+2.5*r;top=s.z;float z=s.z*(1.-fract(fast*v/s.z+r*13.));
      return vec3(s.x+(h(i)-.5)*.6-(s.z-z)*lean(),s.y+(h(i+.5)-.5)*.6,z);
    }
    void fall(){                                         // one strip of the curtain round a bowl
      bool low=gl_InstanceID<${STRIPS};
      float a=(float(gl_InstanceID%${STRIPS})+float(gl_VertexID&1))/${STRIPS}.,k=float(gl_VertexID>>1)/${STEPS}.;
      vec2 n=vec2(cos(a*6.28318),sin(a*6.28318));
      vec3 p=vec3(MID+n*((low?.885:.575)+(low?.15:.10)*k),mix(low?2.05:2.77,low?.46:1.93,k*k));
      float face=abs(dot(n,normalize(p.xy-EYE.xy)));
      vec3 q=put(p);
      c=vec2(a,k);tier=low?0.:1.;dist=length(p-EYE);
      tone=vec4(lit(),min(.55/max(face,.22),1.7)*clear(dist)*(dot(n,p.xy-EYE.xy)>0.?.6:1.));
      gl_Position=vec4(q.xy,0,1);
    }
    void main(){
      if(kind==${FALLS}){fall();return;}
      tier=0.;
      float i=float(gl_InstanceID),r=from.w;
      vec2 e=vec2(gl_VertexID&1,gl_VertexID>>1);
      c=e*2.-1.;
      vec3 p,p2;float wide,least=1.;
      float light=dot(day,vec4(1.,1.05,.62,.20));
      if(kind==${RAIN}){
        float v,top;p=shower(i,v,top);
        p2=p+vec3(lean(),0,1.)*(.24+.46*r);wide=.0052;
        float gust=.35+1.05*smoothstep(.35,.70,texture(noise,p.xy*vec2(.05,.03)+vec2(t*.05,t*.02)).b);
        tone=vec4(lit()*1.15+mood.w*.5,(.22+.55*pow(h(i+.7),1.6))*gust*clear(length(p-EYE)));
      }else if(kind==${SNOW}){
        float v=.75+.5*r,z=from.z*(1.-fract(t*v/from.z+r*13.)),f=from.z-z;
        p=vec3(from.x+(h(i)-.5)*(.6+.24*f)+sin(t*.8+i)*.16-f*.07*mood.y,from.y+(h(i+.5)-.5)*(.6+.24*f)+cos(t*.6+i*1.7)*.16,z);
        p2=p;wide=.022+.034*h(i+.2);
        tone=vec4(mix(vec3(.90,.95,1.)*(.30+.70*light),vec3(.46,.60,.86),day.w),.92*smoothstep(0.,.25,z));
      }else if(kind==${FLIES}){
        vec3 b=vec3(-4.4+9.*h(i),1.5+28.*pow(h(i+.3),1.5),.3+3.*pow(h(i+.6),1.7));
        p=b+vec3(sin(t*(.23+.2*h(i+1.))+i),cos(t*(.19+.2*h(i+2.))+i*2.),.5*sin(t*(.31+.2*h(i+3.))+i*3.))*.55;
        p2=p;wide=.075+.0035*b.y;least=5.;
        float on=smoothstep(-.15,.55,sin(t*(.5+.7*h(i+4.))+i*2.4));
        tone=vec4(vec3(1.7,1.25,.28),on*(day.w+.8*day.z)*(1.-.85*mood.x));
      }else if(kind==${DUST}){
        vec3 b=vec3(h(i)*7.-4.,4.+20.*h(i+.3),h(i+.6)*9.);
        p=b+vec3(sin(t*.11+i)*.5,cos(t*.09+i*2.)*.5,-mod(t*.05+h(i+5.)*3.,1.5));
        p2=p;wide=.007;least=1.2;
        vec3 n=put(p);float k=beam(n.xy*view.xy*.5+.5)*shine();
        tone=vec4(sun()+.25,min(k*2.4,.75)*(.5+.5*sin(t*.7+i*3.)));
      }else if(kind==${SPRAY}){                          // drops thrown up by the spout and where the falls land
        float g=mod(i,9.),j=h(i+.7),up,out1,ground;vec3 s;
        if(g<3.){up=2.15+.55*j;out1=.22+.42*h(i+.2);s=vec3(0,0,3.36);ground=2.74;}
        else if(g<5.){up=.7+.9*j;out1=(h(i+.2)-.55)*.8;s=vec3(.66,0,1.92);ground=1.92;}
        else{up=.8+1.7*j*j;out1=(h(i+.2)-.5)*1.1;s=vec3(1.03,0,.46);ground=.46;}
        float life=(up+sqrt(up*up+19.6*(s.z-ground)))/9.8,beat=fast/life+h(i),n=floor(beat),k=fract(beat)*life,a=6.28318*h(i+mod(n,61.)*3.1);
        float k2=k+.022;vec2 d=vec2(cos(a),sin(a));
        p=vec3(MID+d*(s.x+out1*k),s.z+up*k-4.9*k*k);p2=vec3(MID+d*(s.x+out1*k2),s.z+up*k2-4.9*k2*k2);
        wide=g<3.?.0075:.0060;
        float b=beam(put(p).xy*view.xy*.5+.5)*shine();
        tone=vec4(lit()*1.1+sun()*b*.8,(g<3.?.75:.62)*smoothstep(1.,.75,k/life)*clear(length(p-EYE)));
      }else if(kind==${MIST}){                           // fine spray hanging round the basin
        bool low=i<20.;float k=fract(t*(.16+.10*h(i+.3))+h(i)),a=6.28318*h(i+.6)+sin(t*.13+i)*.5;
        p=vec3(MID+vec2(cos(a),sin(a))*((low?.95:.60)+.35*k)+vec2(.35*k*(mood.y-.2),0),(low?.52:1.98)+(low?.55:.24)*k);p2=p;
        wide=(low?.20:.11)+(low?.34:.16)*k;tier=h(i+.8);
        float b=beam(put(p).xy*view.xy*.5+.5)*shine();
        tone=vec4(lit()+sun()*b*.9,(.27+.16*b)*smoothstep(0.,.2,k)*smoothstep(1.,.35,k)*clear(length(p-EYE)));
      }else if(kind==${NEAR}){                           // a few drops right in front of the lens, out of focus
        float d=1.3+2.6*h(i),fallen=fast*9./(1.9*d+1.)+h(i+.4),n=mod(floor(fallen),97.),x=h(i+n*1.7+.2)*2.-1.;
        p=EYE+F*d+R*x*d*.76+vec3(0,0,(.95-1.9*fract(fallen))*d*.55+.4*d*.16);p2=p+vec3(lean(),0,1.)*.30;
        wide=.0042+.0030*h(i+.6);
        tone=vec4(lit()*1.1+mood.w*.4,.26*step(h(i+n*2.3+.5),.75)*(.5+.5*h(i+.8)));
      }else if(kind==${RUNOFF}){                         // water running off the gallery edge
        float s=floor(i/6.),k=fract(i/6.),y=9.1+24.*pow(h(s+.2),1.4),drop=h(s+.5);
        float tau=fract(fast*(.95+.1*drop)+k+drop*7.+.05*h(i))*.93;
        vec2 e1=h(s+.9)<.22?vec2((h(s+.1)<.5?-1.:1.)*(4.8+3.*h(s+.2)),8.93):vec2(h(s+.1)<.5?-4.62:4.62,y);
        p=vec3(e1,4.12-4.9*tau*tau);p2=p+vec3(0,0,.03+min(tau*9.8*.045,.40));wide=.0075;
        tone=vec4(lit()*1.15+mood.w*.5,(.45+.45*drop)*clear(length(p-EYE)));
      }else if(kind==${SPLASH}){                         // the crown each drop leaves where it landed
        float v,top;p=shower(i,v,top);
        float age=(top-p.z)/v;p.x=p.x+(top-p.z)*lean()-top*lean();p.z=.02;
        float k=age/.24,big=.045+.055*from.w;
        p.z+=big*.86;p2=p;wide=big;tier=floor(h(i)*200.)+min(k,.999);
        tone=vec4(lit()*1.15+mood.w*.5,k<1.?(1.-k*k)*.8*clear(length(p-EYE)):0.);
      }else{
        float k=fract(t*.045+h(i)),f=k*4.6;
        p=vec3(mix(-3.6,4.1,h(i+.4)),6.+16.*h(i+.2),4.6-f)+vec3(sin(t*.9+i)*.34,cos(t*.7+i*2.)*.3,0);
        p2=p;wide=.022;
        tone=vec4(vec3(.92,.40,.56)*(.16+.62*light),smoothstep(0.,.06,k)*smoothstep(0.,.1,1.-k));
      }
      vec3 a=put(p),b=put(p2);
      dist=length(p-EYE);
      vec2 along=(b.xy-a.xy)*size,dir=length(along)>.01?normalize(along):vec2(0,1),side=vec2(dir.y,-dir.x);
      float px=wide/a.z/LENS.y/view.y*size.y*.5,real=px;px=max(px,least*size.y/2160.+(kind==${SPLASH}?1.6:.35));
      tone.a*=min(1.,kind==1||kind==${FLIES}||kind==${MIST}?1.:mix(real/px,1.,.35));
      if(kind==${PETALS}){float s1=t*(1.+h(i))+i;dir=vec2(cos(s1),sin(s1));side=vec2(-dir.y,dir.x)*(.35+.65*abs(sin(s1*1.7)));}
      vec2 n=mix(a.xy,b.xy,e.y)+(side*c.x+dir*c.y)*px*2./size;
      vec2 mid=(a.xy+b.xy)*.5;bool gone=any(greaterThan(abs(mid),vec2(1.05)));
      if(gone&&kind==${NEAR})gone=any(greaterThan(abs(mid),vec2(1.05)+abs(b.xy-a.xy)*.5+px*2./size));
      if(!gone&&kind!=${FLIES}&&kind!=${MIST}&&kind!=${NEAR}){vec2 ms=mid*view.xy*.5+.5;gone=far(textureLod(maps,ms,3.).r)*1.6<dist;}
      gl_Position=gone||a.z<.6||tone.a<.004?vec4(9,9,9,1):vec4(n,0,1);
    }`;
  const bitF = head + `
    uniform int kind; uniform vec2 size;
    in vec2 c; in vec4 tone; flat in float dist; flat in float tier; out vec4 o;
    void main(){
      vec2 s=(gl_FragCoord.xy/size*2.-1.)*view.xy*.5+.5;
      s+=view.zw/(far(textureLod(maps,s,4.).r)*LENS*2.);
      float gap=far(texture(maps,s).r)*1.02-dist,a;
      if(kind==${FALLS}){                                // a clear sheet at the lip that tears into strands as it speeds up
        float fallen=c.y*(tier>.5?.41:.57)-fast,n=tier>.5?11.:17.,x=c.x;
        float wide=texture(noise,vec2(x*2.,fallen*.45)).r,fine=texture(noise,vec2(x*6.,fallen*1.15+.3)).g,thin=texture(noise,vec2(x*3.,fallen*2.1+.7)).b;
        float lip=.5+.5*cos(x*6.28318*n+2.2*(texture(noise,vec2(x*2.,.13)).a-.5));   // it leaves by the flutes of the bowl
        float body=smoothstep(mix(.02,.50,sqrt(c.y)),mix(.42,.86,sqrt(c.y)),lip*.62+wide*.46);
        float tear=mix(1.,smoothstep(.34,.62,thin),smoothstep(.45,1.,c.y)*.75);
        a=body*tear*(.34+.80*smoothstep(.40,.80,fine))*tone.a;
        float glint=smoothstep(.62,.86,fine)*body+smoothstep(.05,.0,c.y)*.5;
        vec3 w=tone.rgb*(.74+.50*glint)+sun()*beam(s)*shine()*.5;
        a=min(a*smoothstep(-.02,.05,gap),.94);o=vec4(w*a,a*.80);return;
      }
      if(kind==${MIST}){                                 // soft against whatever stands in it
        float r=length(c);a=exp(-r*r*3.2)*smoothstep(1.,.6,r)*(.35+1.1*texture(noise,c*.16+vec2(tier*7.,tier*3.-t*.03)).r);
        a*=tone.a*smoothstep(-1.1,.7,gap);o=vec4(tone.rgb*a,a*.85);return;
      }
      if(kind==${SPLASH}){                               // a few beads jump up and fall back
        float age=fract(tier);a=.55*exp(-pow((c.y+.86)*9.,2.)-pow(c.x/(.12+.5*age)*1.2,2.));
        for(float j=0.;j<5.;j++){
          vec2 u=hash(vec2(floor(tier)+j*3.7,j*1.9+2.)),e=c-vec2((u.x*2.-1.)*age*1.05,-.86+(2.3+2.6*u.y)*age-(4.4)*age*age);
          e.x+=e.y*(u.x-.5)*.6;a+=exp(-e.x*e.x*190.-e.y*e.y*42.)*(.5+.6*u.y);
        }
        a*=tone.a*smoothstep(-.02,.05,gap);o=vec4(tone.rgb*a,a*.6);return;
      }
      bool streak=kind==${RAIN}||kind==${SPRAY}||kind==${RUNOFF}||kind==${NEAR};
      a=streak?(1.-c.x*c.x)*(1.-c.y*c.y*.6):1.-smoothstep(.35,1.,length(c));
      if(kind==${NEAR})a=exp(-c.x*c.x*3.)*(1.-c.x*c.x)*smoothstep(1.,.3,abs(c.y));
      if(kind==${FLIES}){float r=length(c);a=exp(-r*r*46.)+.20*exp(-r*r*7.)*(1.-r);}
      a*=smoothstep(-.02,.05,gap);
      o=vec4(tone.rgb*tone.a*a,kind==${FLIES}||kind==${DUST}?0.:tone.a*a*(streak?.62:1.));   // premultiplied; zero alpha adds light
    }`;

  function fallback() { canvas.style.visibility = 'hidden'; }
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
    for (let i = gl.getProgramParameter(id, gl.ACTIVE_UNIFORMS); i--;) {
      const {name} = gl.getActiveUniform(id, i);
      u[name] = gl.getUniformLocation(id, name);
    }
    gl.useProgram(id);
    for (const name in units) if (u[name]) gl.uniform1i(u[name], units[name]);
    return {id, u};
  }
  function texture(unit, filter, wrap) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    const id = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, id);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    for (const axis of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, axis, wrap || gl.CLAMP_TO_EDGE);
    return id;
  }
  async function bytes(name) {
    const r = await fetch(name, {cache:'no-cache'});  // an update must never mix old pictures with new maps
    if (!r.ok) throw Error(name + ' ' + r.status);
    return r;
  }
  async function picture(name, width, dry = bare) {
    const read = async file => (await bytes(file + '.webp')).blob(), raw = {colorSpaceConversion:'none', premultiplyAlpha:'none'}, how = {...raw, imageOrientation:'flipY'};
    let source = await read(name);
    if (dry) {                                           // the bare- file covers the part of the picture that the fountain changes
      const part = await createImageBitmap(await read('bare-' + name), raw), all = await createImageBitmap(source, raw), k = all.width / FULL;
      source = new OffscreenCanvas(all.width, all.height);
      const pen = source.getContext('2d', {alpha:false, willReadFrequently:true});   // kept out of graphics memory
      pen.drawImage(all, 0, 0); pen.drawImage(part, PATCH[0] * k, PATCH[1] * k);
      all.close(); part.close();
    }
    const image = await createImageBitmap(source, width && width < FULL ? {...how, resizeWidth:width, resizeHeight:Math.round(width * 9 / 16), resizeQuality:'high'} : how);
    if (dry) source.width = source.height = 0;
    return image;
  }

  // Only the light layers in use stay in graphics memory, at the size the screen needs.
  function fetchLook(look) {
    if (look.loading || look.width === wide) return look.loading || null;
    const width = wide, born = epoch, dry = bare;
    return look.loading = picture(look.name, width).then(image => {
      look.loading = null;
      if (born !== epoch || gl.isContextLost()) { image.close(); return; }
      if (!look.goal && !look.now) { image.close(); return; }
      if (dry !== bare) { image.close(); return fetchLook(look); }
      keep(look, image);
      return wide === width ? null : fetchLook(look);
    }).catch(error => { look.loading = null; if (born === epoch) { look.failed = performance.now(); console.error(error); } });
  }
  function keep(look, image) {
    if (look.tex) gl.deleteTexture(look.tex);
    look.tex = texture(15, gl.LINEAR); look.width = image.width;
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, image);
    image.close();
  }
  function keepMaps(images) {
    images.forEach((image, i) => {
      gl.activeTexture(gl.TEXTURE5 + i);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, image);
      if (!i) gl.generateMipmap(gl.TEXTURE_2D);
      image.close();
    });
  }
  // Fountain switched on or off: everything loads first, then the whole picture changes in one frame.
  async function swap() {
    while (bare === cfg.fountain) {
      const born = epoch, dry = !cfg.fountain, got = new Map(), used = () => looks.filter(l => (l.tex || l.goal > .004) && !got.has(l));
      let maps = [];
      try {
        maps = await Promise.all(MAPS.map(name => picture(name, 0, dry)));
        for (let need; (need = used()).length;) await Promise.all(need.map(async l => got.set(l, await picture(l.name, wide, dry))));
      } catch (error) { console.error(error); }          // plan() asks again within half a minute
      const whole = maps.length && !used().length, current = born === epoch && !gl.isContextLost();
      if (!whole || !current || dry === cfg.fountain) {
        for (const image of [...maps, ...got.values()]) image.close();
        if (whole && current) continue;
        return;
      }
      bare = dry; keepMaps(maps);
      for (const [look, image] of got) keep(look, image);
      if (ready) draw();
    }
  }
  function drop(look) { if (look.tex) gl.deleteTexture(look.tex); look.tex = null; look.width = 0; }

  function plan() {
    const live = Sky.now(), pick = PICK.weather[cfg.weather], hour = PICK.time[cfg.time];
    const now = pick ? Sky.SKY[pick] : live ? Sky.fromCode(live.code) : Sky.SKY.Clear;
    const force = cfg.intensity / 100;
    for (const k in goal) goal[k] = now[k] * (k === 'grey' || k === 'storm' ? 1 : force);
    const light = hour ? {morning:0, midday:0, evening:0, night:0, [hour]:1} : Sky.light(Date.now(), live && live.rise, live && live.set);
    const grey = goal.grey * (1 - light.night), lying = Math.min(1, goal.snow * 1.6), pale = .6 * light.night * lying;   // at night the snow layer only lends its glow
    for (const look of looks) look.goal = look.name === 'grey' ? grey * (1 - lying) : look.name === 'snowy' ? grey * lying + pale : look.name === 'storm' ? (goal.storm && cfg.lightning ? 1 : 0) : light[look.name] * (1 - grey) * (look.name === 'night' ? 1 - pale : 1);
    dayGoal = [light.morning, light.midday, light.evening, light.night];
    if (ready) wanted();
  }
  let dayGoal = [1, 0, 0, 0];
  const dayNow = new Float32Array([1, 0, 0, 0]);
  function wanted() {
    if (bare === cfg.fountain && !swapping) swapping = swap().finally(() => swapping = null);
    return Promise.all([swapping, ...looks.filter(l => l.goal > .004 && !(l.failed && performance.now() - l.failed < 30000)).map(fetchLook)]);
  }
  // Moves everything towards its goal. A layer waits until its picture is there, so nothing goes black.
  function blend(k) {
    if (looks.some(l => l.goal > .004 && !l.tex)) {
      if (time - blend.asked > 2) { blend.asked = time; wanted(); }
      if (looks.some(l => l.tex && l.now)) return;
    }
    for (const look of looks) {
      if (!look.tex) continue;
      look.now += (look.goal - look.now) * k;
      if (Math.abs(look.goal - look.now) < .004) look.now = look.goal;
      if (!look.goal && !look.now && !look.loading) drop(look);
    }
    for (const n in sky) { sky[n] += (goal[n] - sky[n]) * k; if (Math.abs(goal[n] - sky[n]) < .002) sky[n] = goal[n]; }
    for (let i = 0; i < 4; i++) dayNow[i] += (dayGoal[i] - dayNow[i]) * k;
  }
  blend.asked = 0;

  function shared(p) {
    gl.useProgram(p.id);
    const shape = canvas.width / canvas.height / (16 / 9), m = 1 / 1.05, k = cfg.camera / 100;
    gl.uniform1f(p.u.t, time);
    gl.uniform1f(p.u.fast, time % 600);
    gl.uniform4f(p.u.view, m * Math.min(1, shape), m / Math.max(1, shape),
      k * (.075 * Math.sin(time * .071) + .02 * Math.sin(time * .163)), k * .035 * Math.sin(time * .093 + 1));
    gl.uniform4f(p.u.air, sky.rain, sky.snow, sky.fog, sky.storm);
    gl.uniform4fv(p.u.day, dayNow);
    gl.uniform4f(p.u.mood, sky.grey, sky.wind, cfg.mist / 100, flash);
    if (p.u.size) gl.uniform2f(p.u.size, canvas.width, canvas.height);
  }
  function pass(kind, count, corners = 4) {
    if (count < 1) return;
    gl.uniform1i(bits.u.kind, kind);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, corners, Math.round(count));
  }
  function draw() {
    order.sort((a, b) => looks[b].now - looks[a].now);
    let sum = 0;
    for (let i = 0; i < SLOTS; i++) { const l = looks[order[i]]; share[i] = l.tex ? l.now : 0; sum += share[i]; }
    if (!sum) return false;
    for (let i = 0; i < SLOTS; i++) {
      share[i] /= sum;
      gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, looks[order[i]].tex || plain);
    }
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, looks[STORM].tex || plain);
    if (!looks[STORM].tex) flash = 0;
    gl.viewport(0, 0, canvas.width, canvas.height);
    shared(scene);
    gl.uniform4fv(scene.u.share, share);
    gl.uniform4fv(scene.u['rings[0]'], rings);
    gl.uniform1f(scene.u.spout, bare ? 0 : 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    shared(bits);
    if (!bare) { pass(FALLS, STRIPS * 2, STEPS * 2 + 2); pass(SPRAY, 540); pass(MIST, 28); }
    pass(SPLASH, Math.min(FALLING, sky.rain * 2000));
    pass(RAIN, Math.min(FALLING, sky.rain * 2000));
    pass(RUNOFF, Math.min(1, sky.rain) * 300);
    pass(NEAR, Math.min(1.5, sky.rain) * 34);
    pass(SNOW, Math.min(FALLING, sky.snow * 3000));
    if (sky.grey < .8) pass(DUST, 260);
    pass(PETALS, 12);
    if (cfg.fireflies && sky.snow < .1 && dayNow[2] + dayNow[3] > .02) pass(FLIES, 40 + 70 * dayNow[3]);
    gl.disable(gl.BLEND);
    return true;
  }

  function live(dt) {
    blend(1 - Math.exp(-dt * .9));
    nextDrip -= dt;
    if (nextDrip < 0) {                                  // a leaking roof even on dry days
      nextDrip = .5 + Math.random() * 1.6;
      rings.set([Math.random() * 5.2 - 2.6, 2.6 + Math.random() ** 1.6 * 12, time, .8 + Math.random() * .7], drip * 4);
      drip = (drip + 1) % RINGS;
    }
    flash = flash < .01 ? 0 : flash * Math.exp(-dt * 5);
    if (sky.storm > .5 && cfg.lightning) {
      nextFlash -= dt;
      if (nextFlash < 0) {                               // a strike flickers two or three times
        flash = strikes ? .45 + Math.random() * .3 : .95;
        strikes = strikes ? strikes - 1 : 1 + Math.floor(Math.random() * 2);
        nextFlash = strikes ? .12 + Math.random() * .14 : 7 + Math.random() * 15;
      }
    }
    if ((clock += dt) > 30) { clock = 0; plan(); }
  }
  function stop() { clearTimeout(timer); cancelAnimationFrame(frame); timer = frame = previous = deadline = 0; }
  function schedule() { timer = 0; if (ready && !paused && !document.hidden) frame = requestAnimationFrame(animate); }
  function animate(now) {
    frame = 0;
    if (paused || document.hidden || !ready) return;
    const dt = previous ? Math.min(.1, (now - previous) / 1000) : 0;
    previous = now; time += dt;
    live(dt); draw();
    deadline = Math.max(now, (deadline || now) + 1000 / (idle ? 24 : cfg.fps));
    timer = setTimeout(schedule, Math.max(0, deadline - performance.now() - 4));
  }
  function online() { Sky.run(ready && !paused && !document.hidden && cfg.weather === 'Auto (Live)'); }
  function restart() {
    stop(); online();
    if (paused && flash && ready) { flash = 0; draw(); }  // never freeze in the middle of a flash
    if (!paused && ready) plan();
    schedule();
  }
  // Paused or just started: show the result at once instead of fading.
  function settle() {
    const born = epoch;
    return Promise.resolve(wanted()).then(() => { if (ready && born === epoch) { blend(1); draw(); } });
  }
  function option({id, value}) {
    if (id === 'location') return Sky.place(value);
    if (!Object.hasOwn(cfg, id)) return;
    if (typeof cfg[id] === 'boolean') cfg[id] = value === true || value === 'true' || value === 1;
    else if (typeof cfg[id] === 'string') cfg[id] = PICK[id][value] ? value : id === 'weather' ? 'Auto (Live)' : 'Auto (Clock)';
    else if (value !== '' && Number.isFinite(+value)) cfg[id] = Math.max(id === 'fps' ? 24 : 0, Math.min(id === 'fps' ? 120 : 150, +value));
    online(); plan();
    if (ready && paused) settle();
  }
  Sky.listen(() => { plan(); if (ready && paused) settle(); });
  if (window.octos?.UserOptions) {
    const settings = new octos.UserOptions();
    settings.on('load', option); settings.on('change', option);
  }
  window.arkuzo?.onPause(v => { paused = v; restart(); });
  window.arkuzo?.onIdle(v => { idle = v; });
  window.arkuzo?.onOverlay?.(o => { if (o && o.weatherLocation) Sky.place(o.weatherLocation, true); });
  document.addEventListener('visibilitychange', restart);
  if (!gl) return fallback();

  function sizeCanvas() {
    canvas.width = Math.max(2, Math.round(innerWidth * devicePixelRatio));
    canvas.height = Math.max(2, Math.round(innerHeight * devicePixelRatio));
    wide = Math.min(FULL, Math.ceil(Math.max(canvas.width, canvas.height * 16 / 9) * 1.05 / 64) * 64);
  }
  async function init() {
    const born = ++epoch;
    try {
      sizeCanvas(); bare = !cfg.fountain;
      for (const look of looks) Object.assign(look, {tex:null, width:0, loading:null, failed:0});
      const [holes, ...maps] = await Promise.all([bytes('openings.bin').then(r => r.arrayBuffer()), ...MAPS.map(name => picture(name))]);
      if (born !== epoch || gl.isContextLost()) return;
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      maps.forEach((_, i) => texture(5 + i, i ? gl.LINEAR : gl.LINEAR_MIPMAP_LINEAR));
      keepMaps(maps);
      let seed = 7;
      const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647, N = 256;
      const sum = new Float32Array(N * N * 4), ease = v => v * v * (3 - 2 * v);
      for (let cells = 8, gain = .54; cells <= 64; cells *= 2, gain *= .5) {   // tileable soft noise, four at once
        const grid = Float32Array.from({length:cells * cells * 4}, random), step = N / cells;
        for (let y = 0, i = 0; y < N; y++) for (let x = 0; x < N; x++) {
          const a = Math.floor(x / step), b = Math.floor(y / step), u = ease(x / step - a), v = ease(y / step - b);
          const a1 = (a + 1) % cells, b1 = (b + 1) % cells;
          for (let c = 0; c < 4; c++, i++) {
            const g = (p, q) => grid[(q * cells + p) * 4 + c];
            sum[i] += gain * ((g(a, b) * (1 - u) + g(a1, b) * u) * (1 - v) + (g(a, b1) * (1 - u) + g(a1, b1) * u) * v);
          }
        }
      }
      const dots = Uint8Array.from(sum, v => Math.max(0, Math.min(255, (v - .5) * 330 + 128)));
      texture(8, gl.LINEAR, gl.REPEAT);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, dots);
      plain = texture(15, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
      const cm = new Int16Array(holes), start = new Float32Array(FALLING * 4);
      for (let i = 0; i < FALLING; i++) {
        const k = Math.floor(random() * (cm.length / 3)) * 3;
        start.set([cm[k] / 100, cm[k + 1] / 100, cm[k + 2] / 100, random()], i * 4);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, openings = gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, start, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(0, 1);
      const units = {l0:0, l1:1, l2:2, l3:3, bolt:4, maps:5, beams:6, extra:7, noise:8};
      scene = program(vert, sceneF, units);
      bits = program(bitV, bitF, units);
      plan();
      // Settings that arrive while a picture loads can call for another one.
      do await wanted(); while (born === epoch && !gl.isContextLost() && looks.some(l => l.goal > .004 && !l.tex && !l.failed));
      if (born !== epoch || gl.isContextLost()) return;
      blend(1);
      ready = true;
      if (!draw()) throw Error('No light layer could be loaded');
      canvas.style.visibility = 'visible'; document.body.style.backgroundImage = 'none';
      restart();
    } catch (error) { if (born === epoch) { ready = false; fallback(); console.error(error); } }
  }
  addEventListener('resize', () => { if (ready) { sizeCanvas(); draw(); settle(); } });
  canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); epoch++; ready = false; stop(); online(); fallback(); });
  canvas.addEventListener('webglcontextrestored', init);
  init();
})();
