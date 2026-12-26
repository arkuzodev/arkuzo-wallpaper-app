/* El Silbón: the Whistler walks a maize field at night. Sky, moon and the nearest maize are painted; the field between them is made of
   real plants with depth, and he stands among them. He is a painted, jointed puppet; walk.bin holds his limp, joint by joint: a long step,
   then the stiff leg drags after. The clock alone tells where he is, counted from the start of the theme, so he keeps coming while nobody looks. */
(() => {
  const canvas = document.querySelector('canvas');
  const gl = canvas.getContext('webgl2', {alpha:false, antialias:true, depth:true, powerPreference:'default'});
  const cfg = {whistle:true, volume:50, approach:10, wind:100, fog:100, fps:48};
  const RANGE = {volume:[0, 100], approach:[3, 60], wind:[0, 150], fog:[0, 150], fps:[24, 120]};
  // On the picture lengths are parts of its height, 0 is the bottom. HOR: horizon; MID: middle of the path; MOON: where the moon stands.
  // In the field they are metres: x to the right, y up, z away. EYE: how high you look from, ZOOM: the lens, TALL: his height.
  const WIDE = 16 / 9, HOR = .4415, MID = .8925, MOON = [1.171, .665], DRIFT = .055, EYE = 2.32, ZOOM = 1.35, TALL = 4.3;
  // One approach. Each stage begins and ends while a cloud covers the moon. h: his height in the picture, stop: where he halts,
  // way: -1 to the left, near: 0 far away, 1 beside you; calls: when he whistles, in parts of the stage.
  const STAGES = [
    {near:0, calls:[.22, .66]},
    {pose:'walk', h:.085, stop:.76, way:-1, near:.10, calls:[.10, .55]},
    {pose:'walk', h:.140, stop:1.13, way:1, near:.25, calls:[.11, .55]},
    {near:.42, calls:[.30, .70]},
    {pose:'walk', h:.27, stop:.62, way:-1, near:.55, calls:[.10, .55]},
    {pose:'stand', h:.36, stop:MID, way:1, near:.70, calls:[.20, .62]},
    {pose:'stand', h:.58, stop:.58, way:1, near:.85, calls:[.20, .60]},
    {pose:'near', h:1, near:1, calls:[.16]},
  ];
  let origin = null;                                       // the second his approach began: far away, when the theme starts
  let ready = false, paused = false, idle = false, time = 0, frame = 0, timer = 0, deadline = 0, epoch = 0, turn = 0;
  let plate, figure, plant, veil, maize, field = [], bare, steps;
  const layers = new Map();                                // file name -> {tex, loading}

  const head = `#version 300 es
    precision highp float;precision highp int;
    uniform float t;                // seconds, starting over after 10000; every rate below fits a whole number of times
    uniform vec2 view,mid,air;      // visible part, its middle; wind, fog
    uniform vec2 bank;              // the cloud in front of the moon: where it is, how light the field is
    uniform vec4 him;               // x and z in the field, his height in the picture, how much the maize moves around him
    uniform vec2 cam;               // you sway a little: where your eyes are, x and y
    uniform sampler2D noise,rough;
    const float W=6.2831853e-4,HOR=${HOR},MID=${MID},ZOOM=${ZOOM};const vec2 MOON=vec2(${MOON});
    float turns(float n,float p){return sin(t*W*n+p);}
    float gust(vec2 p){return smoothstep(.22,.85,texture(noise,vec2(p.x*.16+t*.0190,p.y*.35+t*.0013)).r)*air.x;}
    float cover(float x){float d=(x-bank.x)/.265;d*=d;return exp(-d*d);}
    float lit(float x){return 1.-.94*cover(MOON.x+(x-MOON.x)*.10);}
    const vec3 DARK=vec3(.085,.105,.140),MIST=vec3(.105,.150,.186);                       // what is left of the light then; far fog
    float bankOf(vec2 p){return textureLod(rough,p*.0100+vec2(t*.0021,t*.0009),0.).b*.6+textureLod(rough,p*.027-vec2(t*.0034,0.),0.).r*.4;}
    float mist(vec3 p){float d=p.z;return 1.-exp(-max(d-5.,0.)*(.0125+air.y*(.006+.060*smoothstep(.42,.78,bankOf(p.xz))*exp(-max(p.y-1.1,0.)*.7))));}
    vec3 veiled(vec3 c,float much,float x){return mix(c,MIST*(.62+.75*exp(-abs(x-MOON.x)*2.4))*mix(DARK*1.6,vec3(1),lit(x)),much);}
    vec3 fogged(vec3 c,vec3 p,float x){return veiled(c,mist(p)*.92,x);}
    vec4 onto(vec3 p){vec2 s=vec2(MID,HOR)*p.z+ZOOM*(p.xy-cam);return vec4((s-mid*p.z)/view*2.,p.z*1.004-.8016,p.z);}
  `;
  const grain = 'float grain(){return (fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)/255.;}';
  const vert = head + `
    out vec2 uv;void main(){uv=vec2(gl_VertexID&1,gl_VertexID>>1)*2.;gl_Position=vec4(uv*2.-1.,0,1);}`;
  const plateF = head + grain + `
    in vec2 uv;out vec4 o;uniform sampler2D pic,clouds,moon;uniform float hut;
    void main(){
      vec2 s=(uv-.5)*view+mid,q=s;float low=HOR-s.y;vec3 c,g=vec3(0.);
      if(low>.003){g.z=ZOOM*cam.y/low;g.x=(s.x-MID)*g.z/ZOOM+cam.x;q=vec2(MID+ZOOM*g.x/g.z,HOR-ZOOM*${EYE - .06}/g.z);}      // the ground, seen from where you are
      vec3 p=texture(pic,q/vec2(${WIDE},1.)).rgb;
      if(low<.045){
        float up=(s.y-HOR)/(1.-HOR),n=texture(noise,vec2(s.x*.5+t*.0020,up*.9)).b;
        float x=s.x/${WIDE},a=texture(clouds,vec2(x*.86+t*.0011,up*.96+.02)).r,b=texture(clouds,vec2(x*.60+.37-t*.0004,up*.90+.06)).r;
        float d=clamp(a*1.25+b*.55*(.35+n)+a*b*2.,0.,1.)*smoothstep(.02,.22,up);
        float thick=cover(s.x+(n-.5)*.22+(a-.2)*.10-(up-.4)*.12)*smoothstep(-.05,.35,up);
        vec2 m=(s-MOON)/.112;float r=length(s-MOON),out1=exp(-3.2*d-6.*thick);
        float disc=texture(moon,m+.5).r*step(max(abs(m.x),abs(m.y)),.5);
        float shine=mix(.10,1.,bank.y),rim=thick*(1.-thick)*4.;
        vec3 sky=p*mix(vec3(.30,.33,.40),vec3(1),bank.y)*(1.-.55*thick);
        sky+=vec3(.50,.66,.80)*(.30*exp(-r*13.)+.115*exp(-r*3.6))*shine*(1.-.8*thick);
        sky+=d*(vec3(.050,.072,.092)+vec3(.62,.76,.86)*(.55*exp(-r*6.)+.10*exp(-r*2.)))*shine*(1.-.75*thick);
        sky+=rim*vec3(.30,.38,.44)*exp(-r*5.5)*.34*(.4+a*1.6);
        sky+=disc*vec3(.90,.96,1.)*1.12*out1;
        c=mix(p*mix(DARK,vec3(1),lit(s.x)),sky,smoothstep(.0,.004,-low)*(1.-smoothstep(.030,.010,max(p.b,p.r)-.02)*step(s.y,HOR+.07)));
      }
      if(low>=0.){c=p*mix(DARK,vec3(1),lit(s.x+low*.5));if(g.z>0.)c=fogged(c*mix(1.,.20,smoothstep(1.0,1.9,abs(g.x))*smoothstep(110.,60.,g.z)),g,s.x);}
      vec2 w=(s-vec2(.4145,HOR-.0035))/vec2(.0060,.0052);float win=exp(-dot(w,w));                 // the lamp in the hut
      c=mix(c,vec3(1.,.52,.16)*.80*hut*(.93+.07*turns(4300.,0.)*turns(9700.,1.)),win*step(.06,hut));c*=1.-.6*win*(1.-step(.06,hut));
      vec2 h=(s-vec2(.4145,HOR-.006))*vec2(20.,55.);c+=vec3(.16,.07,.02)*exp(-dot(h,h))*hut;
      float f=texture(noise,vec2(s.x*.42+t*.0050,s.y*1.9)).r*.6+texture(noise,vec2(s.x*1.2-t*.0030,s.y*4.6)).b*.4;
      float haze=exp(-pow((s.y-HOR+.012)*17.,2.))*(.20+1.1*max(f-.30,0.))*air.y;                    // far fog lies on the horizon
      c=mix(c,vec3(.120,.168,.205)*mix(DARK*1.6,vec3(1),lit(s.x))*(1.+1.1*exp(-abs(s.x-MOON.x)*2.4)),clamp(haze,0.,.88));
      vec2 h2=(g.xz-him.xy)*vec2(1.,.8);if(g.z>0.&&him.z>0.)c*=1.-.6*exp(-dot(h2,h2)*1.6);                // he darkens the ground he stands on
      vec2 e=(uv-.5)*vec2(1.,.9);c*=1.-.55*dot(e,e);
      o=vec4(c+grain(),1);
    }`;
  // The maize: every plant is real, bent by the wind and pushed aside by him. The moon stands behind it and shines through the leaves.
  const maizeV = head + `
    layout(location=0) in vec3 at;layout(location=1) in vec3 nor;layout(location=2) in vec4 leaf;layout(location=3) in float beat;layout(location=4) in vec4 where;uniform float kind;
    out vec3 p,n;out vec4 c;out vec3 k;
    void main(){
      float a=where.z,ca=cos(a),sa=sin(a),s=where.w;vec3 q=at*s;q.xz=mat2(ca,sa,-sa,ca)*q.xz;n=nor;n.xz=mat2(ca,sa,-sa,ca)*n.xz;
      float g=gust(where.xy*vec2(.16,.10)),ph=a*7.+beat*6.283,b=leaf.w,sway=(.030+.17*g)*(.62+.38*turns(2000.+floor(kind*3.)*500.,ph*.12+where.x*.7))+.020*air.x*turns(1000.,a*3.);
      vec3 w=vec3(-1.,0.,.28);q+=w*sway*b*b*1.4;q.y-=sway*sway*b*b*.5;
      if(leaf.z>.5&&leaf.z<1.5){float f=leaf.x*leaf.x,h=(.012+.085*g);q+=n*turns(5000.+floor(beat*5.)*1000.,ph+leaf.x*3.2)*f*h*air.x;q.x-=f*g*.10*air.x;q.y+=f*g*.045*turns(7500.,ph);}
      if(leaf.z>1.5&&leaf.z<2.5)q.x-=leaf.x*.03*air.x*turns(6700.,ph)*(.3+g);
      vec2 d=where.xy-him.xy;float r=length(d*vec2(1.,.8)),near=smoothstep(1.25,.25,r)*(him.z>0.?1.:max(him.w,0.)),shake=smoothstep(3.2,.5,r)*max(him.w,0.);vec2 o=d/max(r,.05);
      q.xz+=o*.42*near*b*b*(.8+.2*turns(11000.,ph));q.y-=near*b*b*.22;q.xz+=vec2(turns(17500.,ph),turns(14800.,ph))*shake*.034*b;
      p=vec3(where.x,0.,where.y)+q;p.y+=smoothstep(12.,45.,where.y)*((textureLod(rough,where.xy*.0061,0.).g-.5)*1.2-.75*exp(-pow((where.x/where.y+.478/ZOOM)*14.,2.)));c=leaf;c.w=beat;k=vec3(kind,at.y*s,mist(p)*.92);gl_Position=onto(p);
    }`;
  const maizeF = head + grain + `
    in vec3 p,n;in vec4 c;in vec3 k;out vec4 o;const vec3 L=normalize(vec3((${MOON[0]}-MID)/ZOOM,(${MOON[1]}-HOR)/ZOOM+.10,1.));
    void main(){
      vec3 V=normalize(vec3(cam,0.)-p),m=normalize(n);float nl=dot(m,L),nv=dot(m,V),through=step(nl*nv,0.),x=MID+ZOOM*(p.x-cam.x)/p.z;
      vec4 q=texture(rough,vec2(c.x*.9+c.w*3.1,c.y*.13+k.x*1.7)),q2=texture(rough,vec2(c.x*.17+k.x,c.w*2.3));float leafy=step(.5,c.z)*step(c.z,1.5),u=abs(c.y);
      float veins=.5+.5*sin(c.y*46.+q.r*3.),rib=leafy*smoothstep(.13,.03,u);veins=mix(.5,veins,smoothstep(.55,.15,fwidth(c.y*7.)));
      vec3 base=mix(vec3(.62,.54,.42),vec3(.33,.27,.20),smoothstep(.35,.65,q.g*.6+q2.r*.4));base*=1.+.25*rib-.34*veins*leafy;base*=mix(1.,.45,leafy*smoothstep(.70,1.,c.x)*step(.45,q2.g));base*=.75+.5*q.b;
      if(c.z<.5)base=vec3(.52,.45,.33)*(.55+.8*q.r);if(c.z>1.5&&c.z<2.5)base*=.8;
      float deep=2.05-p.y,occ=exp(-max(deep,0.)*1.75),dapple=smoothstep(.30,.66,texture(rough,p.xz*.19+vec2(p.y*.31,0.)).r+occ*.34),moon=mix(occ,1.,.04)*dapple;
      vec3 lit_=base*(through*pow(abs(nl),.8)*vec3(.56,.62,.66)*mix(.4,1.,leafy)*(1.-.6*rib)+(1.-through)*abs(nl)*vec3(.46,.60,.74))*moon*2.1;
      lit_+=pow(1.-abs(nv),4.)*vec3(.42,.58,.74)*moon*leafy*(.35+.65*q.b);lit_+=base*vec3(.13,.175,.23)*(.5+.5*m.y)*mix(.10,1.,occ);
      lit_=lit_/(1.+.35*lit_);o=vec4(veiled(lit_*mix(DARK,vec3(1),lit(x)),k.z,x)+grain(),1);
    }`;

  // A piece of him. It hangs at 'at' by the first joint, turned by bend.x; from each further joint on it is bent more.
  const figureV = head + `
    uniform vec4 cell,joint,bend,loose;uniform vec2 size,at,third,warp[8];uniform float flip,soft,breath,drop;uniform int whole;
    out vec2 c,p,q;out float ground;
    mat2 rot(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
    vec2 spin(vec2 g,vec2 o,float a,float w){return o+rot(a*w)*(g-o);}
    void main(){
      int v=gl_VertexID%6,n=gl_VertexID/6;vec2 e=vec2(v==1||v==2||v==4,v==2||v==4||v==5);e=(vec2(n%28,n/28)+e)/28.;
      c=cell.xy+e*cell.zw;q=e;vec2 g=e*size,j=joint.xy,k=joint.zw,d1=normalize(k-j+1e-5),d2=normalize(third-k+1e-5);
      if(whole==0){
        g=spin(g,third,bend.z,smoothstep(-soft*.6,soft*.6,dot(g-third,d2)));
        g=spin(g,k,bend.y,smoothstep(-soft,soft,dot(g-k,d1)));
        g=spin(g,vec2(loose.x,loose.y),loose.z,smoothstep(0.,.10,g.x-loose.x)*step(.001,loose.x));                  // the sack hangs on its own
        g.x+=loose.w*pow(max(j.y+.10-g.y,0.),1.5);                                                                  // so does the hair
        g=rot(bend.x)*(g-j)+at;
      }else{ // seen from the front, one picture. warp: hips aside and up, tilt of shoulders and head, feet up, feet ahead, arms, nod and turn of the head
        float x=g.x-j.x,y=g.y,s=smoothstep(-.012,.012,x),leg=1.-smoothstep(.02,k.x,y),up=smoothstep(0.,k.x,y);
        float lift=mix(warp[2].x,warp[2].y,s),far=mix(warp[3].x,warp[3].y,s),foot=1.-smoothstep(.05,.34,y),mitte=mix(-.052,.052,s);
        g.y+=lift*leg;g.x+=(x-mitte)*far*foot;g.y-=far*.10*foot*step(0.,far)*(1.-y*2.);
        float arm=smoothstep(k.y-.008,k.y+.012,abs(x))*smoothstep(.80,.70,y)*(1.-smoothstep(.0,.02,x-loose.x));vec2 sh=vec2(j.x+sign(x)*k.y,.79);
        float a=x<0.?warp[4].x:warp[4].y,l=x<0.?warp[5].x:warp[5].y;g=spin(g,sh,a,arm);g.y=mix(g.y,sh.y+(g.y-sh.y)*(1.+l),arm);
        g=spin(g,vec2(loose.x-.02,.80),loose.z,smoothstep(0.,.03,x-loose.x)*smoothstep(.86,.78,y));
        g=spin(g,vec2(j.x,k.x),warp[1].x,smoothstep(k.x-.10,j.y,y));
        g.x+=(g.x-j.x)*breath*exp(-pow((y-j.y+.10)*8.,2.))*.05;g.y+=breath*.0045*smoothstep(j.y-.18,j.y,y);
        float h=smoothstep(j.y-.02,j.y+.055,y);g=spin(g,vec2(j.x,j.y),warp[1].y,h);g.y-=warp[6].x*h;g.x+=warp[6].y*h*(1.-pow(abs(x)*2.4,2.));
        g.x+=loose.w*pow(max(j.y+.02-y,0.),1.4)*exp(-x*x*260.)*smoothstep(j.y-.20,j.y-.10,y);
        g+=warp[0]*vec2(up,smoothstep(0.,k.x,y));g-=vec2(j.x,0.);
      }
      g.x*=flip;ground=g.y;g.y-=drop;
      float z=him.y;p=vec2(MID+ZOOM*(him.x-cam.x)/z,HOR-ZOOM*cam.y/z)+g*him.z;if(z<=0.)p=vec2(him.x,HOR-.385*him.z)+g*him.z;
      vec4 o=onto(vec3(0.,0.,max(z,1.)));gl_Position=vec4((p-mid)/view*2.,z>0.?o.z/o.w:0.,1);
    }`;
  const figureF = head + grain + `
    in vec2 c,p,q;in float ground;out vec4 o;uniform sampler2D pic;uniform vec4 cell,wave,eyes;uniform vec2 grade,size;uniform float alpha;
    void main(){
      // straw, hair and rags are marked in a small second picture; the wind plays with them
      float loose=textureLod(pic,vec2(c.x,c.y*wave.x+wave.y),0.).r,g=.30+gust(p);
      vec2 d=c+cell.zw*loose*g*(wave.z*vec2(turns(2700.,q.y*17.+q.x*5.),.35*turns(3300.,q.x*23.))+wave.w*vec2(turns(700.,q.y*5.)+.6*gust(p*1.7),0.));
      vec4 s=texture(pic,clamp(d,cell.xy+.001,cell.xy+cell.zw-.001));if(s.a<.004)discard;
      if(him.y>0.&&p.y<HOR-ZOOM*cam.y/him.y-.012*him.z)discard;                              // sunk between the plants
      float L=lit(p.x);vec3 rgb=s.rgb/max(s.a,.004);
      rgb=pow(rgb,vec3(1.12))*vec3(.86,.97,1.08)*grade.x*mix(DARK*.9,vec3(1),L);
      float z=him.y,tall=(p.y-HOR)/him.z;
      if(z>0.){rgb*=mix(.30,1.,smoothstep(-.35,.15,tall));rgb=mix(rgb,fogged(rgb,vec3(him.x,2.5+tall*4.3,z),p.x),.8);}         // dark between the plants, fog before him
      vec2 sq=vec2(1.,size.y/size.x),a=(d-eyes.xy)/cell.zw*sq,b=(d-eyes.zw)/cell.zw*sq;                 // two dull points, last to go when it gets dark
      if(eyes.x>0.)rgb+=vec3(.55,.62,.66)*(.35+.65*(1.-L))*(exp(-dot(a,a)*9e4)+exp(-dot(b,b)*9e4));
      s.a*=alpha;o=vec4(rgb*s.a+grain()*s.a,s.a);
    }`;
  // Maize close to the viewer, bent by the wind
  const plantV = head + `
    uniform vec4 place;uniform vec2 root,bright;out vec2 c,p;
    void main(){
      int v=gl_VertexID%6,n=gl_VertexID/6;c=(vec2(n%20,n/20)+vec2(v==1||v==2||v==4,v==2||v==4||v==5))/20.;
      vec2 e=c-vec2(root.x,0.);float g=gust(place.xy+vec2(.3)),up=c.y*c.y;
      p=place.xy+c*place.zw;
      p.x-=(.010+.030*g+.0045*turns(1700.,root.y)*(.4+g))*air.x*up*place.w;
      p+=vec2(turns(3100.,c.x*9.+c.y*5.+root.y),.6*turns(2300.,c.x*7.-c.y*6.))*.0035*(.3+g)*min(abs(e.x)*3.,1.)*up;
      if(bright.y>0.)p.y-=.46*(1.-smoothstep(0.,bright.y,min(c.x,1.-c.x)));
      gl_Position=vec4((p-mid)/view*2.,0,1);
    }`;
  const plantF = head + grain + `
    in vec2 c,p;out vec4 o;uniform sampler2D pic;uniform vec2 bright;                 // light; how far in the clump sinks towards its ends
    void main(){vec4 s=texture(pic,c);if(s.a<.004)discard;
      s.rgb*=mix(DARK,vec3(1),bank.y)*vec3(.90,.98,1.06)*bright.x*mix(.55,1.,smoothstep(-.05,.45,p.y));o=vec4(s.rgb+grain()*s.a,s.a);}`;
  // Fog that crawls through the rows in front of his legs
  const veilF = head + grain + `
    in vec2 uv;out vec4 o;
    void main(){
      vec2 s=(uv-.5)*view+mid;float y=(s.y-HOR+.075)*(s.y>HOR-.075?11.:5.2),a=exp(-y*y);if(a<.01)discard;
      float n=texture(noise,vec2(s.x*.55+t*.0070,s.y*2.6-t*.0010)).b*.6+texture(noise,vec2(s.x*1.6+t*.0110,s.y*5.5+.4)).r*.4;
      a*=smoothstep(.34,.86,n)*.34*air.y;a=min(a,.8);
      vec3 c=vec3(.120,.168,.205)*(.85+.8*exp(-abs(s.x-MOON.x)*2.2))*mix(DARK*1.6,vec3(1),lit(s.x));o=vec4(c*a+grain()*a,a);
    }`;
  // The puppet, in parts of his own height: the feet are at 0, the hips are the middle. He is painted walking to the left.
  const PART = {torso: [0.44531, 0.7125, 0.3375, 0.27917, 0.3757, 0.4078], headS: [0.01094, 0.69405, 0.4125, 0.29762, 0.4591, 0.4348], headT: [0.01094, 0.37976, 0.41172, 0.29881, 0.4583, 0.4365], legN: [0.82031, 0.60833, 0.175, 0.38333, 0.1948, 0.56], legF: [0.82031, 0.2119, 0.16797, 0.38333, 0.187, 0.56], armN: [0.44531, 0.34821, 0.07734, 0.34226, 0.0861, 0.5], armF: [0.5625, 0.34821, 0.07344, 0.34226, 0.0817, 0.5], stand: [0, 0.2, 1, 0.8, 0.4438, 1.0105], standEyes: [0.4563, 0.93806, 0.52296, 0.93806], near: [0, 0.2, 1, 0.8, 1.0057, 1.013], nearEyes: [0.50805, 0.87146, 0.57649, 0.85739], headTEyes: [0.18032, 0.60315, 0.21737, 0.60459]}, LEFT = 0.5192, RIGHT = 0.6667;      // cell in the picture, width, height
  const HIP = .387, ANKLE = .053, THIGH = .185, SHIN = .302, CH = 22;
  // His limp at picture f, 30 a second; it goes round. A curve through four pictures, so no joint ever changes its speed with a jerk
  const now_ = new Float32Array(CH), then_ = new Float32Array(CH);
  function pose(f, out) {
    const n = steps.length / CH, round = Math.floor(f / n), a = f - round * n, i = Math.floor(a), k = a - i, long = steps.way;
    for (let c = 0; c < CH; c++) {
      const at = j => steps[(j + n) % n * CH + c] / 8192 + (c === 1 ? Math.floor(j / n) * long : 0), p = at(i - 1), q = at(i), r = at(i + 1), s = at(i + 2);
      out[c] = q + k / 2 * (r - p + k * (2 * p - 5 * q + 4 * r - s + k * (3 * (q - r) + s - p)));
    }
    out[1] += round * long; return out;
  }
  function piece(s, name, joint, at, bend, o = {}) {
    const c = PART[name], u = figure.u;
    gl.uniform4f(u.cell, c[0], c[1], c[2], c[3]); gl.uniform2f(u.size, c[4], c[5]);
    gl.uniform4f(u.joint, ...joint); gl.uniform2f(u.third, ...(o.third || [joint[2], joint[3] - .1])); gl.uniform2f(u.at, ...at); gl.uniform4f(u.bend, bend[0], bend[1], bend[2] || 0, 0); gl.uniform1f(u.soft, o.soft || .03);
    gl.uniform4f(u.loose, ...(o.loose || [0, 0, 0, 0])); gl.uniform1i(u.whole, o.warp ? 1 : 0); if (o.warp) gl.uniform2fv(u['warp[0]'], o.warp);
    gl.uniform1f(u.breath, o.breath || 0); gl.uniform1f(u.alpha, s.there * (o.alpha ?? 1)); gl.uniform4f(u.eyes, ...(o.eyes || [-1, 0, 0, 0]));
    gl.uniform2f(u.grade, (.50 + .26 * smooth(.1, .7, s.h)) * (o.dark || 1), 0);
    gl.drawArrays(gl.TRIANGLES, 0, 28 * 28 * 6);
  }
  function puppet(s) {
    shared(figure, s); gl.uniform1f(figure.u.flip, s.flip); gl.uniform4f(figure.u.wave, .25, -.05, .012, -.030); gl.uniform1f(figure.u.drop, s.sink * .60);
    const slow = time % 10000 * Math.PI * 2 / 10000, wave = (n, p = 0) => Math.sin(slow * n + p), sigh = wave(2100), g = s.gait, live = 1 - g;
    const P = pose(s.step, now_), B = pose(s.step - 9, then_), late = c => (B[c] - P[c]) * g;           // hair, hat and sack follow a quarter of a second behind
    const sway = .012 * wave(500) + .006 * wave(1300, 1);
    if (s.pose === 'stand') {
      bind(0, 'stand'); gl.uniform4f(figure.u.wave, .25, -.05, .007, -.016);
      const c = PART.stand, w = [P[15] * .6 * g + live * .010 * wave(420), (P[0] - .506) * g * .5, P[16] * .35 * g + live * .012 * wave(300), -P[16] * .25 * g + s.tilt + .020 * wave(700, 2), P[18] * 2.2 * g, P[19] * 2.2 * g, P[20] * 2.4 * g, P[21] * 2.4 * g,
        .10 * g * (P[11] - .28) - .02 * live * wave(800), -.10 * g * (P[13] - .32) + .02 * live * wave(700, 1), P[21] * .25 * g, P[20] * .25 * g, .012 * s.nod + .004 * g * (P[0] - .5) * 20, 0, 0, 0];
      piece(s, 'stand', [c[4] * .47, .835, .62, .112], [0, 0], [0, 0], {warp:w, breath:sigh, eyes:PART.standEyes, loose:[.105, .8, late(15) * .9 + .02 * wave(900), late(15) * 2.2 + .10 * wave(1100)]});
    } else if (s.pose === 'near') {
      bind(0, 'near'); gl.uniform4f(figure.u.wave, .25, -.05, .006, -.012);
      const c = PART.near, tall = (my - vh / 2 - HOR) / s.h - .12 + .385, w = [.006 * wave(300), 0, .010 * wave(260), s.tilt + .012 * wave(600), 0, 0, 0, 0, 0, 0, 0, 0, .012 * s.nod, .010 * wave(350), 0, 0];
      gl.uniform1f(figure.u.drop, -tall);
      piece(s, 'near', [c[4] * .5, .60, .30, .60], [0, 0], [0, 0], {warp:w, breath:sigh * 1.5, eyes:PART.nearEyes, dark:.66, loose:[.9, .8, 0, .05 * wave(900)]});
    } else {
      bind(0, 'parts');
      const hip = P[0] + .004 * sigh * live, lean = P[8] * .85 + .010 * sigh + sway * .5 * live, chest = P[9] * .7 - .012 * sigh, T = PART.torso, S = PART.headS, turned = smooth(0, 1.6, s.look);
      const on = (x, y) => { const X = x - HIP, Y = y - .516, bent = lean + chest * smooth(.60, .72, y), c = Math.cos(bent), n = Math.sin(bent); return [X * c - Y * n, hip + X * n + Y * c]; };   // a point of the trunk
      const arm = (name, x, a, b, h, dark) => { const c = PART[name]; piece(s, name, [c[4] * .52, c[5] * .945, c[4] * .55, c[5] * .60], on(...x), [a, b, h], {soft:.045, dark, third:[c[4] * .5, c[5] * .30]}); };
      const limb = (name, o, dark) => { const c = PART[name], X = c[4] * .70; piece(s, name, [X, c[5] * .965, X + .003, c[5] * .635], [0, hip], [P[o], P[o + 1], P[o + 2]], {soft:.030, dark, third:[X, ANKLE]}); };
      arm('armF', [.318, .770], P[13] - .10, P[14] * .8, .15 + late(13) * .6, .62);
      limb('legF', 5, .66); limb('legN', 2, .95);
      piece(s, 'torso', [HIP - .278, .516 - .446, HIP - .278, .185], [0, hip], [lean, chest], {soft:.07, loose:[.150, .33, late(8) * 1.6 + (B[0] - P[0]) * 2.5 * g + .012 * wave(900), 0]});
      const neck = [.338, .775], hang = [neck[0] + .005, neck[1] - .565, neck[0], .2], tilt = P[10] * .8 * (1 - turned) + s.tilt + .05 * sway, hair = [0, 0, 0, late(10) * 1.8 + late(8) * 2.2 + .14 * wave(1100) * (.4 + g)];
      if (turned < 1) piece(s, 'headS', hang, on(...neck), [tilt, 0], {loose:hair});
      if (turned > 0) piece(s, 'headT', hang, on(...neck), [tilt, 0], {alpha:turned, eyes:PART.headTEyes, loose:hair});
      arm('armN', [.402, .778], P[11] * .9 - .06, P[12] * .8, .10 + late(11) * .6, 1);
    }
  }

  // The whistle, made here: do re mi fa sol la si, and the last do never comes.
  function tune(rate) {
    const NOTES = [0, 2, 4, 5, 7, 9, 11], LONG = [.52, .46, .46, .50, .54, .62, 1.9], DO = 698;   // semitones, seconds
    const starts = []; let end = .12; for (const l of LONG) { starts.push(end); end += l; }
    const out = new Float32Array(Math.ceil((end + .3) * rate));
    let phase = 0, seed = 11, y1 = 0, y2 = 0, air = 0, k = 0, pitch = NOTES[0] - 1.2;
    for (let i = 0; i < out.length; i++) {
      const t = i / rate; while (k < 6 && t >= starts[k + 1]) k++;
      const into = t - starts[k], left = starts[k] + LONG[k] - t, last = k === 6;
      let goal = NOTES[k] + [.06, -.05, .03, .10, -.04, .02, -.06][k];                              // a mouth, not a flute
      if (last && into > .9) goal -= .9 * (into - .9) ** 2;                                        // he runs out of breath
      pitch += (goal - pitch) * (1 - Math.exp(-1 / (rate * (k ? .034 : .055))));
      const trill = Math.min(1, Math.max(0, into - .22) * 3) * (last ? .20 : .07) * Math.sin(2 * Math.PI * 5.3 * t);
      const f = DO * 2 ** ((pitch + trill) / 12), w = 2 * Math.PI * f / rate;
      phase += w;
      let loud = Math.min(1, Math.max(0, into) / .07) * Math.min(1, Math.max(0, left) / (last ? 1.1 : .06));
      loud = (k && !last || last && into < .3 ? .42 + .58 * loud : loud) * (.72 + .045 * k); if (t < starts[0]) loud = 0; if (t > end) loud = 0;
      seed = (seed * 16807) % 2147483647;
      const r = .985, noise = seed / 1073741824 - 1; const y = noise * (1 - r) + 2 * r * Math.cos(w) * y1 - r * r * y2; y2 = y1; y1 = y;   // breath, tuned like the lips
      air += (noise - air) * .35;
      out[i] = loud * (.62 * Math.sin(phase) + .030 * Math.sin(2 * phase + .4) + .010 * Math.sin(3 * phase) + .32 * y + .010 * air);
    }
    return out;
  }

  // Where everything is at this second
  const smooth = (a, b, x) => { x = Math.max(0, Math.min(1, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
  let woke = Infinity, rested = false;
  function story(now) {
    const long = cfg.approach * 60, part = long / STAGES.length, round = Math.floor((now - origin) / long), at = now - origin - round * long;
    const i = Math.min(STAGES.length - 1, Math.floor(at / part)), since = at - i * part, again = now - woke;
    let change = since < part / 2 ? since : since - part;
    if (again >= 0 && again < Math.abs(change)) change = again;                           // he moved on while nobody could see it: the cloud is over the moon once more
    const S = STAGES[i], side = round % 2 ? -1 : 1;                                    // every other time from the other side
    const cloud = MOON[0] - change * DRIFT, away = (MOON[0] - cloud) / .265, light = 1 - .94 * Math.exp(-(away ** 4));
    const s = {i, round, since, part, near:S.near, calls:S.calls, pose:S.pose, cloud, light, h:S.h || .3, x:0, z:-9, flip:1, there:0, gait:0, step:0, look:-99, sink:0, tilt:0, nod:0, hut:i < 4 ? 1 : i === 4 ? 1 - smooth(part * .62, part * .62 + .25, since) : 0};
    if (!S.pose) { // nobody to be seen, but something goes through the maize
      const k = since / part, from = S.near < .2 ? 34 : 17; s.wake = smooth(.12, .2, k) * smooth(.95, .85, k) * smooth(-.3, .3, Math.sin(k * 21)); s.z = from - k * from * .32; s.x = side * (S.near < .2 ? 7 - 11 * k : -6 + 3.4 * k) + .6 * Math.sin(k * 25); return s;
    }
    s.there = smooth(.3, 1.5, Math.abs(change)); s.side = side; s.flip = -S.way * side || 1;
    if (S.pose === 'near') { s.look = since - 8; s.tilt = -.10 * smooth(0, part * .6, since); s.nod = smooth(part * .3, part * .7, since); return s; }
    // He comes out of the maize, walks, halts for his last whistle, looks at you, and goes down between the plants again
    const last = S.calls[S.calls.length - 1] * part, walk = Math.min(24, last * .72), begin = last - walk, left = last - 1 - since, up = Math.max(0, since - begin), ramp = x => x > 2.4 ? x - 1.2 : x ** 3 * (1 - x / 4.8) / 5.76;      // he starts and stops softly
    const gap = left < 2.4 ? ramp(Math.max(0, left)) : walk - 3.4 - ramp(up);
    s.step = steps.rest - gap * 30; s.gait = smooth(-.3, 1.8, left) * smooth(begin - 1.5, begin, since); s.look = since - last - 6.5;
    s.gone = last + 6.5 + 9; s.tilt = -.16 * smooth(2.5, 7, s.look); s.nod = smooth(1, 5, s.look);
    const come = Math.min(5, begin * .8), way = (pose(s.step, now_)[1] - pose(steps.rest, now_)[1]) * TALL;
    const off = Math.sign(S.stop - MID) * Math.min(Math.abs(S.stop - MID), Math.max(.19, vw / 2 - .17));      // on a narrow screen he stays in the picture
    if (S.pose === 'walk') { s.z = ZOOM * TALL / S.h; s.x = off * side * s.z / ZOOM + S.way * side * way; s.sink = Math.max(1 - smooth(begin - 1, begin + come, since), smooth(s.gone, s.gone + 6, since)); }
    else { s.z = ZOOM * TALL / S.h - way * .55; s.h = ZOOM * TALL / s.z; s.x = off * side * (ZOOM * TALL / S.h) / ZOOM; s.flip = side; s.there *= smooth(begin - come, begin + 3, since); if (S.stop !== MID) s.sink = smooth(s.gone, s.gone + 7, since); }
    if (s.sink >= 1) s.there = 0;
    return s;
  }

  function fallback() { canvas.style.visibility = 'hidden'; document.body.style.backgroundImage = ''; }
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
    for (let i = gl.getProgramParameter(id, gl.ACTIVE_UNIFORMS); i--;) { const name = gl.getActiveUniform(id, i).name; u[name] = gl.getUniformLocation(id, name); }
    gl.useProgram(id);
    for (const name in units) if (u[name]) gl.uniform1i(u[name], units[name]);
    return {id, u};
  }
  function texture(unit, wrapX, wrapY, mips) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    const id = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, id);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapX); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrapY);
    return id;
  }
  const FLAT = ['plate', 'clouds', 'moon'], GREY = ['clouds', 'moon'], ALL = [...FLAT, 'rows', 'left', 'right', 'parts', 'stand', 'near'];
  function fetchLayer(name) {
    let layer = layers.get(name);
    if (!layer) layers.set(name, layer = {tex:null, loading:null});
    if (layer.tex || layer.loading) return layer.loading;
    const born = epoch, flat = FLAT.includes(name), grey = GREY.includes(name);
    return layer.loading = fetch(name + '.webp', {cache:'no-cache'}).then(r => { if (!r.ok) throw Error(name + ' ' + r.status); return r.blob(); })
      .then(blob => createImageBitmap(blob, {colorSpaceConversion:'none', premultiplyAlpha:'premultiply', imageOrientation:'flipY'})).then(image => {
        layer.loading = null;
        if (born !== epoch || gl.isContextLost()) return image.close();
        layer.tex = texture(15, name === 'clouds' ? gl.REPEAT : name === 'rows' ? gl.MIRRORED_REPEAT : gl.CLAMP_TO_EDGE, gl.CLAMP_TO_EDGE, name !== 'plate');
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        if (grey) gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, image); else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
        if (name !== 'plate') gl.generateMipmap(gl.TEXTURE_2D);
        image.close();
      }).catch(error => { layer.loading = null; if (born === epoch) console.error(error); });
  }
  // The recording: numbers for every joint; way: how far one round takes him, rest: the picture in which he can stand
  const limp = () => fetch('walk.bin', {cache:'no-cache'}).then(r => { if (!r.ok) throw Error('walk ' + r.status); return r.arrayBuffer(); }).then(b => {
    const a = new Int16Array(b), n = a.length / CH; let best = 9e9; a.way = (2 * a[(n - 1) * CH + 1] - a[(n - 2) * CH + 1]) / 8192;
    for (let i = 60; i < n; i++) { const k = i * CH, bad = Math.abs(a[k + 20] - a[k + 21]) + 3 * (a[k + 18] + a[k + 19]); if (bad < best) { best = bad; a.rest = i; } }
    a.rest += n * 4; return a; });
  const load = () => Promise.all(ALL.map(n => fetchLayer(n)));
  const here = () => ALL.every(n => layers.get(n)?.tex);
  function bind(unit, name) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, layers.get(name).tex); }
  let vw, vh, mx, my;
  function shared(p, s) {
    gl.useProgram(p.id);
    gl.uniform1f(p.u.t, time % 10000);
    gl.uniform2f(p.u.view, vw, vh); gl.uniform2f(p.u.mid, mx, my);
    if (p.u.air) gl.uniform2f(p.u.air, cfg.wind / 100, cfg.fog / 100);
    if (p.u.bank) gl.uniform2f(p.u.bank, s.cloud, s.light);
    if (p.u.cam) gl.uniform2f(p.u.cam, s.eye[0], s.eye[1]);
    if (p.u.him) gl.uniform4f(p.u.him, s.x, s.there > 0 || s.wake > 0 ? s.z : -9, s.there > 0 ? s.h : 0, s.there > 0 && s.z > 0 ? Math.max(s.gait, s.sink > 0 ? .7 : 0) : s.wake > 0 ? s.wake : -1);
  }
  function draw() {
    const shape = canvas.width / canvas.height; vw = Math.min(WIDE, shape); vh = vw / shape;
    const s = story(time), slow = time % 10000 * Math.PI * 2 / 10000;
    s.eye = [.26 * Math.sin(slow * 70) + .10 * Math.sin(slow * 170 + 1), EYE + .035 * Math.sin(slow * 230)];                 // the near plants glide past the far ones
    mx = Math.max(vw / 2, Math.min(WIDE - vw / 2, MID)); my = Math.min(1 - vh / 2, .5 + .24 * (1 - vh));
    if (s.pose === 'near') { s.h = vh; s.x = mx + s.side * Math.max(.02, vw / 2 - (s.side > 0 ? .33 : .22) * vh); }
    gl.viewport(0, 0, canvas.width, canvas.height); gl.clear(gl.DEPTH_BUFFER_BIT); gl.disable(gl.DEPTH_TEST);
    shared(plate, s); gl.uniform1f(plate.u.hut, s.hut); bind(0, 'plate'); bind(1, 'clouds'); bind(2, 'moon'); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST); shared(maize, s);
    for (const f of field) { gl.bindVertexArray(f.vao); gl.uniform1f(maize.u.kind, f.kind); gl.drawElementsInstanced(gl.TRIANGLES, f.n, gl.UNSIGNED_SHORT, 0, f.many); }
    gl.bindVertexArray(bare); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
    if (s.there > 0 && s.pose !== 'near') puppet(s);                                     // the plants before him are there already and cover him
    gl.depthMask(true); gl.disable(gl.DEPTH_TEST);
    if (cfg.fog) { shared(veil, s); gl.drawArrays(gl.TRIANGLES, 0, 3); }
    if (s.there > 0 && s.pose === 'near') puppet(s);
    shared(plant, s);
    const hang = w => mx - vw / 2 - w + Math.min(w - .035, vw * .375), sprite = (name, x, y, w, h, root, bright, fade = 0) => { bind(0, name); gl.uniform4f(plant.u.place, x - s.eye[0] * .085, y, w, h); gl.uniform2f(plant.u.root, root, x * 7); gl.uniform2f(plant.u.bright, bright, fade); gl.drawArrays(gl.TRIANGLES, 0, 2400); };
    if (s.pose === 'near') sprite('rows', s.x - .66 + .16 * s.side, my - vh / 2 - .10, 1.32, .52, .5, .62, .30);
    sprite('left', hang(LEFT * 1.05), my - vh / 2 - .03, LEFT * 1.05, 1.05, .15, .86);
    sprite('right', 2 * mx - hang(RIGHT * 1.05) - RIGHT * 1.05, my - vh / 2 - .03, RIGHT * 1.05, 1.05, .85, .86);
    gl.disable(gl.BLEND);
    return s;
  }
  // Thousands of plants in rows: fine ones close to you, plainer ones further away
  function Plants(seed) {
    let s = seed; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647, r = (a, b) => a + (b - a) * rnd();
    // One plant as a list of corners: place 3, normal 3, along the leaf, across it, kind (0 stalk, 1 leaf, 2 tassel, 3 husk), how much it bends, its own beat
    return function plant(detail) {
      const v = [], idx = [], H = r(1.95, 2.35), lean = r(-.05, .05), leanz = r(-.05, .05);
      const stalk = h => { const k = h / H; return [lean * k * k * H, h, leanz * k * k * H]; };
      const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = a => { const l = Math.hypot(...a) || 1; return a.map(q => q / l); };
      function strip(path, width, kind, beat, fold, across, ruffle = 0) {
        const base = v.length / 11, n = path.length, up = [0, 1, 0];
        for (let i = 0; i < n; i++) {
          const a = path[Math.max(0, i - 1)], b = path[Math.min(n - 1, i + 1)], d = unit(sub(b, a)); let side = cross(d, up); if (Math.hypot(...side) < .15) side = path.side || [1, 0, 0]; side = unit(side); if (path.last && side[0] * path.last[0] + side[1] * path.last[1] + side[2] * path.last[2] < 0) side = side.map(q => -q); path.last = side;
          const nor = unit(cross(side, d)), k = i / (n - 1), w = width(k);
          for (let j = 0; j < across; j++) {
            const u = across === 1 ? 0 : j / (across - 1) * 2 - 1, lift = fold * w * Math.abs(u) + (ruffle && Math.abs(u) > .5 ? ruffle * w * Math.sin(k * 23 + beat * 9 + u * 2) : 0);
            const nn = unit([0, 1, 2].map(q => nor[q] - side[q] * u * fold * 1.1)); v.push(...[0, 1, 2].map(q => path[i][q] + side[q] * u * w + nor[q] * lift), ...nn, k, u, kind, Math.min(1.3, path[i][1] / 2.2), beat);
          }
          if (i) for (let j = 0; j < across - 1; j++) { const p = base + (i - 1) * across + j, q = p + across; idx.push(p, q, p + 1, p + 1, q, q + 1); }
        }
      }
      const segs = [8, 4, 3][detail], sides = [6, 3, 2][detail];
      { // the stalk, a little thicker at every joint
        const base = v.length / 11, n = [11, 3, 2][detail];
        for (let i = 0; i < n; i++) for (let j = 0; j < sides; j++) { const k = i / (n - 1), a = j / sides * 6.283, c = stalk(k * H * .97), w = (.0125 - .0085 * k) * (detail ? 1.2 : 1 + .18 * (i % 2)); v.push(c[0] + Math.cos(a) * w, c[1], c[2] + Math.sin(a) * w, Math.cos(a), 0, Math.sin(a), k * H, j / sides, 0, c[1] / 2.2, 0); if (i) { const p = base + (i - 1) * sides + j, q = base + (i - 1) * sides + (j + 1) % sides; idx.push(p, p + sides, q, q, p + sides, q + sides); } }
      }
      const leaves = [12, 8, 4][detail], turn = r(0, 6.28);
      for (let i = 0; i < leaves; i++) {
        const k = detail === 2 ? .5 + .5 * (i + .5) / leaves : (i + .6) / leaves, h = H * (.10 + .80 * k), a = turn + i * Math.PI + r(-.45, .45), L = r(.50, .82) * (1.05 - .45 * Math.abs(k - .55)) * (detail === 2 ? 1.12 : 1), w = r(.026, .040) * [1, 1.15, 1.5][detail], dead = rnd() < .55 - .35 * k, broken = rnd() < .38 ? r(.25, .7) : 9, twist = r(-.8, .8);
        let el = dead ? r(-.1, .5) : r(.75, 1.15), p = stalk(h), az = a; const path = [p], step = L / segs; path.side = [-Math.sin(a), 0, Math.cos(a)];
        for (let q = 1; q <= segs; q++) { const f = q / segs; el -= (dead ? 1.7 : 2.0) / segs * (.45 + f * 1.1) + (f >= broken && (q - 1) / segs < broken ? 1.25 : 0); el = Math.max(el, -1.50 + .1 * Math.sin(i + q)); az += twist * .5 / segs + Math.sin(q * 1.9 + i) * .07; p = [p[0] + Math.cos(el) * Math.cos(az) * step, p[1] + Math.sin(el) * step, p[2] + Math.cos(el) * Math.sin(az) * step]; if (p[1] < .03) p[1] = .03; path.push(p); }
        strip(path, f => w * Math.min(1, f * 6 + .35) * Math.pow(Math.max(0, 1 - f), .62) + .0012, 1, r(0, 1), dead ? .75 : .38, detail === 2 ? 2 : 3, detail ? 0 : .32);
      }
      const twigs = [9, 4, 2][detail];
      for (let i = 0; i < twigs; i++) { const top = stalk(H * .955), a = r(0, 6.28), L = i ? r(.14, .27) : .30, out = i ? r(.25, .95) : .06, path = [], n = [4, 3, 2][detail]; let el = 1.57 - out, p = [top[0], top[1] + (i ? r(-.02, .07) : 0), top[2]]; for (let q = 0; q < n; q++) { path.push(p); const st = L / (n - 1); p = [p[0] + Math.cos(el) * Math.cos(a) * st, p[1] + Math.sin(el) * st, p[2] + Math.cos(el) * Math.sin(a) * st]; el -= out * .75 / n * 2; } path.side = [1, 0, 0]; strip(path, f => [.0021, .0036, .0075][detail] * (1 - .45 * f), 2, r(0, 1), 0, 2); if (detail < 2) { path.last = null; path.side = [0, 0, 1]; } }
      if (!detail && rnd() < .8) { // the ear in its dry husk
        const h = H * r(.42, .55), a = r(0, 6.28), at = stalk(h), n = detail ? 4 : 7, m = detail ? 5 : 8, base = v.length / 11, tilt = r(.35, .9), L = r(.19, .25), dir = [Math.sin(tilt) * Math.cos(a), Math.cos(tilt), Math.sin(tilt) * Math.sin(a)], s1 = unit(cross(dir, [0, 1, 0])), s2 = cross(dir, s1);
        for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { const k = i / (n - 1), w = .031 * Math.pow(Math.sin(Math.min(1, k * .93 + .07) * 3.0), .6) * (1 + .10 * Math.sin(j * 2.1 + i)), c = j / m * 6.283, nn = [0, 1, 2].map(q => s1[q] * Math.cos(c) + s2[q] * Math.sin(c)); v.push(...[0, 1, 2].map(q => at[q] + dir[q] * k * L + nn[q] * w), ...nn, k, j / m * 2 - 1, 3, at[1] / 2.2, .5); if (i) { const p = base + (i - 1) * m + j, q = base + (i - 1) * m + (j + 1) % m; idx.push(p, p + m, q, q, p + m, q + m); } }
      }
      return {v: new Float32Array(v), i: new Uint16Array(idx)};
    };
  }
  function sow() {
    const make = Plants(20917), rnd = (s => () => (s = (s * 16807) % 2147483647) / 2147483647)(4711), kinds = [[0, 5], [1, 5], [2, 4]], spots = [[], [], []]; field = [];
    for (let z = 3.1; z < 82; z += z < 20 ? .28 : .28 * (z / 20) ** 1.35) { const wide = z * .95 / ZOOM + 1.4; for (let row = Math.floor(-wide / .78); row <= wide / .78; row++) {
      const x = (row + .5) * .78 + (rnd() - .5) * .16, at = z + (rnd() - .5) * .2; if (Math.abs(x) < 1.10 + .12 * rnd() || rnd() < .05) continue; const d = at < 9 ? 0 : at < 24 ? 1 : 2; spots[d].push([x, at, rnd() * 6.283, (.84 + .30 * rnd() * rnd() + .08 * rnd()) * (rnd() < .04 ? .7 : 1)]); } }
    kinds.forEach(([detail, many]) => { const own = Array.from({length:many}, () => []); spots[detail].forEach(q => own[Math.floor(rnd() * many)].push(q)); own.forEach((list, i) => {
      const m = make(detail), vao = gl.createVertexArray(), fill = (kind, data) => { gl.bindBuffer(kind, gl.createBuffer()); gl.bufferData(kind, data, gl.STATIC_DRAW); }; gl.bindVertexArray(vao); fill(gl.ARRAY_BUFFER, m.v);
      [[0, 3, 0], [1, 3, 12], [2, 4, 24], [3, 1, 40]].forEach(([l, n, o]) => { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 44, o); });
      fill(gl.ELEMENT_ARRAY_BUFFER, m.i); list.sort((a, b) => a[1] - b[1]); fill(gl.ARRAY_BUFFER, new Float32Array(list.flat()));
      gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(4, 1); field.push({vao, n:m.i.length, many:list.length, kind:i * .37 + detail}); }); });
    gl.bindVertexArray(bare);
  }

  // Only one page whistles, however many screens show the theme, and only while it runs.
  let ear = null, song = null, room = null, voice = null, leader = false, letGo = null, wanted = false, heard = '';
  function listen(on) {
    on = on && cfg.whistle && cfg.volume > 0;
    if (on === wanted) return;
    wanted = on;
    if (!on) { leader = false; letGo?.(); letGo = null; hush(); return; }
    if (!navigator.locks) { leader = true; return; }
    navigator.locks.request('arkuzo-el-silbon', () => wanted ? new Promise(done => { leader = true; letGo = done; }) : null).catch(() => { leader = wanted; });
  }
  function hush() {
    if (!voice) return;
    const v = voice; voice = null;
    v.out.gain.cancelScheduledValues(0); v.out.gain.setTargetAtTime(0, ear.currentTime, .03);
    setTimeout(() => { v.source.onended = null; v.source.stop(); v.out.disconnect(); if (!voice) ear.suspend(); }, 200);
  }
  function call(near, pan) {
    if (!leader || voice) return;
    if (!ear) {
      ear = new AudioContext({latencyHint:'playback'}); const rate = ear.sampleRate, dry = tune(rate), n = Math.round(rate * 3.2);
      song = ear.createBuffer(1, dry.length, rate); song.copyToChannel(dry, 0);
      room = ear.createBuffer(2, n, rate);                                                  // an empty plain at night: a few late echoes, then a long soft tail
      for (let c = 0; c < 2; c++) {
        const d = room.getChannelData(c); let soft = 0;
        for (let i = 0; i < n; i++) { const at = i / rate; soft += ((Math.random() * 2 - 1) - soft) * (.42 - .10 * at); d[i] = soft * .020 * Math.min(1, at / .08) * Math.exp(-at * 1.9); }
        for (const [at, much] of [[.31, .20], [.58, .13], [.93, .07]]) for (let i = 0; i < 90; i++) d[Math.round((at + c * .011) * rate) + i] += much * Math.exp(-i / 22) / 14 * (1 - i / 90);
      }
    }
    // The legend turns distance around: far away it is loud and clear, beside you it is only a breath.
    const source = ear.createBufferSource(), out = ear.createGain(), clear = ear.createGain(), echo = ear.createConvolver(), wet = ear.createGain(), tone = ear.createBiquadFilter(), side = ear.createStereoPanner();
    source.buffer = song; source.playbackRate.value = 1 - .035 * near; echo.normalize = false; echo.buffer = room;
    tone.type = 'lowpass'; tone.frequency.value = 7000 * (1 - near) + 1500 * near; side.pan.value = Math.max(-.8, Math.min(.8, pan));
    out.gain.value = (cfg.volume / 100) ** 1.6 * .85 * 10 ** (-1.35 * near); clear.gain.value = 1 - .55 * near; wet.gain.value = .9 + .5 * near;
    source.connect(tone); tone.connect(clear).connect(side); tone.connect(echo).connect(wet).connect(side); side.connect(out).connect(ear.destination);
    voice = {source, out}; ear.resume(); source.start();
    source.onended = () => setTimeout(() => { if (voice?.source === source) { voice = null; out.disconnect(); ear.suspend(); } }, 3300);
  }
  // Each whistle has its second in the approach; whoever comes later than that waits for the next one.
  function whistle(s) {
    for (let k = 0; k < s.calls.length; k++) {
      const late = s.since - s.calls[k] * s.part, name = s.round + '.' + s.i + '.' + k;
      if (late >= 0 && late < .6 && heard !== name) { heard = name; call(s.near, s.pose ? ((s.z > 0 ? MID + ZOOM * s.x / s.z : s.x) - mx) / vw * 1.5 : (s.round * 7 + s.i * 3 + k * 5) % 11 / 7.5 - .7); }
    }
  }

  function stop() { clearTimeout(timer); cancelAnimationFrame(frame); timer = frame = deadline = 0; }
  function schedule() { timer = 0; if (ready && !paused && !document.hidden) frame = requestAnimationFrame(animate); }
  function animate(at) {
    frame = 0;
    if (paused || document.hidden || !ready) return;
    const before = time; time = Date.now() / 1000;
    if (rested && before) { const a = story(before), b = story(time); if (a.i !== b.i || a.round !== b.round) woke = time; }
    rested = false;
    const s = draw(), walks = s.there > 0 && s.gait > 0; whistle(s);
    // Whoever sits there watching does not touch the mouse: his steps stay smooth even then
    deadline = Math.max(at, (deadline || at) + 1000 / (idle && !walks ? Math.min(24, cfg.fps) : cfg.fps));
    timer = setTimeout(schedule, Math.max(0, deadline - performance.now() - 4));
  }
  function restart() { stop(); turn++; rested = true; listen(ready && !paused && !document.hidden); schedule(); }
  function option({id, value}) {
    if (id === 'whistle') cfg.whistle = value === true || value === 'true' || value === 1;
    else if (Object.hasOwn(RANGE, id) && value !== '' && value !== null && Number.isFinite(+value)) cfg[id] = Math.max(RANGE[id][0], Math.min(RANGE[id][1], +value));
    else return;
    listen(ready && !paused && !document.hidden);
    if (voice && id === 'volume') hush();
    if (ready && paused && !gl.isContextLost()) draw();
  }
  if (window.octos?.UserOptions) {
    const settings = new octos.UserOptions();
    settings.on('load', option); settings.on('change', o => { const was = cfg.approach; option(o); if (cfg.approach !== was) origin = Date.now() / 1000 - 8; });
  }
  window.arkuzo?.onPause(v => { paused = v; restart(); });
  window.arkuzo?.onIdle(v => { idle = v; });
  document.addEventListener('visibilitychange', restart);
  // All screens share one approach. A page that starts later takes it over, and he comes to it out of the dark.
  const mates = new BroadcastChannel('arkuzo-el-silbon'); let joined = false;
  mates.onmessage = ({data}) => {
    if (data === 'when') { if (origin !== null) mates.postMessage(origin); }
    else if (origin === null) { origin = data; joined = true; }
    else if (data < origin) { if (origin - data > 1) woke = Date.now() / 1000; origin = data; }
  };
  mates.postMessage('when');
  if (!gl) return fallback();

  const screen = () => [innerWidth, innerHeight].map(v => Math.max(2, Math.round(v * devicePixelRatio)));
  async function init() {
    const born = ++epoch;
    try {
      layers.clear(); [canvas.width, canvas.height] = screen();
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      let seed = 7;
      const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647, ease = v => v * v * (3 - 2 * v);
      function soft(N, last, gain, less) {                                                       // tileable soft noise
        const sum = new Float32Array(N * N * 4);
        for (let cells = 8; cells <= last; cells *= 2, gain *= less) {
          const grid = Float32Array.from({length:cells * cells * 4}, random), step = N / cells;
          for (let y = 0, i = 0; y < N; y++) for (let x = 0; x < N; x++) {
            const a = Math.floor(x / step), b = Math.floor(y / step), u = ease(x / step - a), v = ease(y / step - b), a1 = (a + 1) % cells, b1 = (b + 1) % cells;
            for (let c = 0; c < 4; c++, i++) {
              const g = (p, q) => grid[(q * cells + p) * 4 + c];
              sum[i] += gain * ((g(a, b) * (1 - u) + g(a1, b) * u) * (1 - v) + (g(a, b1) * (1 - u) + g(a1, b1) * u) * v);
            }
          }
        }
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, Uint8Array.from(sum, v => Math.max(0, Math.min(255, (v - .47) * (N > 128 ? 280 : 330) + 128))));
      }
      texture(6, gl.REPEAT, gl.REPEAT); soft(128, 32, .54, .5);
      texture(5, gl.REPEAT, gl.REPEAT, true); soft(256, 128, .50, .52); gl.generateMipmap(gl.TEXTURE_2D);
      bare = gl.createVertexArray(); sow();
      const units = {pic:0, clouds:1, moon:2, noise:6, rough:5};
      plate = program(vert, plateF, units); maize = program(maizeV, maizeF, units); figure = program(figureV, figureF, units); plant = program(plantV, plantF, units); veil = program(vert, veilF, units);
      await load(); steps = await limp();
      if (born !== epoch || gl.isContextLost()) return;
      if (!here()) throw Error('The layers could not be loaded');
      [canvas.width, canvas.height] = screen();
      time = Date.now() / 1000; if (origin === null) { origin = time - 8; mates.postMessage(origin); } else if (joined) woke = time;   // the first cloud is just moving away
      joined = false;
      draw(); ready = true;
      canvas.style.visibility = 'visible'; document.body.style.backgroundImage = 'none';
      restart();
    } catch (error) { if (born === epoch) { ready = false; fallback(); console.error(error); } }
  }
  addEventListener('resize', () => {
    if (!ready) return;
    [canvas.width, canvas.height] = screen(); draw();        // at once, a resized canvas is empty
  });
  canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); epoch++; ready = false; stop(); listen(false); fallback(); });
  canvas.addEventListener('webglcontextrestored', init);
  init();
})();