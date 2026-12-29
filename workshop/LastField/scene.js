/* Last Field: a quiet hill at night, blood on the flowers, and far below an army that is losing. The hill and the valley are painted, the
   fighters are real 3D motion baked into a sheet; wind, clouds, mist, fire, smoke and cloth are made here. Places are pixels of the painting. */
(() => {
  const canvas = document.querySelector('canvas');
  const gl = canvas.getContext('webgl2', {alpha:false, antialias:true, depth:false, powerPreference:'default'});
  const cfg = {battle:true, blood:100, wind:80, petals:60, camera:100, sound:false, volume:50, fps:48};
  const W = 1376, H = 768, TOP = 240, FAR = 322, NEAR = 388;                        // the painting; where the field picture begins; valley: vanishing row, front row
  // place of the foot, size: the castle burns, fires stand among the men
  const FIRES = [[318, 279, 11], [412, 281, 7], [352, 280, 6], [836, 348, 5], [612, 341, 3.6], [958, 343, 3.6], [506, 352, 5], [742, 336, 4], [896, 334, 3.4], [668, 333, 3]];
  const CLIPS = {duel:[0, 60], clash:[60, 72], kill:[132, 60], fall:[192, 60], duel2:[252, 60], clash2:[312, 72], march:[384, 13], march2:[397, 13], guard:[410, 20]};
  let ready = false, paused = false, idle = false, time = 40, blown = 40, frame = 0, timer = 0, previous = 0, deadline = 0, epoch = 0;
  let back, army, fire, field, prop, cloth, petal, plain, crowd, split = 0, men = 0;
  const layers = new Map(), ground = y => .34 + .66 * Math.max(0, Math.min(1, (y - 390) / 378));      // how much the hill moves with the head, by row

  const head = `#version 300 es
    precision highp float;precision highp int;
    uniform float t;                        // seconds
    uniform vec4 view;                      // middle and size of the visible part
    uniform vec4 air;                       // wind, seconds of wind, battle, blood
    uniform vec2 cam;                       // the head moves a little
    uniform vec3 fires[${FIRES.length}];
    uniform sampler2D noise,back;
    const vec2 PIC=vec2(${W}.,${H}.);const float HILL=${NEAR}.,FAR=${FAR}.;
    vec3 lin(vec3 c){return c*c;}
    vec4 seat(vec2 p,float near){vec2 q=(p+cam*near-view.xy)/view.zw*2.;return vec4(q.x,-q.y,0,1);}
    float gust(vec2 p){p/=PIC.y;return texture(noise,vec2(p.x*.42-air.y*.050,p.y*.50+.2)).r*.65+texture(noise,vec2(p.x*1.1-air.y*.115,p.y*1.3)).g*.35;}
    float burn(float i){return .80+.20*sin(t*7.3+i*4.)*sin(t*4.7+i*9.)+.10*sin(t*13.+i);}
    vec3 haze(vec2 p){return lin(textureLod(back,p/PIC,5.).rgb);}
    float stain(vec3 l){return smoothstep(.34,.58,(l.r-max(l.g,l.b)*1.2)/max(l.r,.0005))*smoothstep(.0004,.0022,l.r);}
    float edge(vec2 p){vec2 q=(p-view.xy)/view.zw;return 1.-.62*pow(dot(q,q),1.25);}
  `;
  const grain = 'float grain(){return (fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))-.5)/255.;}';
  // ---- sky, hills and valley
  const backV = head + 'out vec2 p;void main(){vec2 e=vec2(gl_VertexID&1,gl_VertexID>>1)*2.;p=view.xy+(e-.5)*view.zw-cam*.06;gl_Position=vec4(e.x*2.-1.,1.-e.y*2.,0,1);}';
  const backF = head + grain + `
    in vec2 p;out vec4 o;uniform sampler2D moon;
    vec3 pic(vec2 q){return lin(texture(back,q/PIC).rgb);}
    void main(){
      // two copies of the clouds drift and take turns, so they change shape while they move
      float high=smoothstep(216.,130.,p.y),n=texture(noise,p/PIC*vec2(.5,.7)).b,f=air.y*.011+n*.35,a=fract(f),b=fract(f+.5),k=1.-abs(2.*a-1.);k=k*k*(3.-2.*k);
      vec2 go=vec2(-46.,2.)*high,curl=(vec2(texture(noise,p/PIC*vec2(2.6,2.4)-air.y*.0021).r,texture(noise,p/PIC*vec2(2.6,2.4)+.5+air.y*.0017).g)-.5)*9.*high;
      vec3 c=high>.002?mix(pic(p+go*(b-.5)+curl),pic(p+go*(a-.5)+curl),k):pic(p);
      // the moon stands behind the clouds and lights their edges
      vec2 m=p-vec2(811.,100.);float r=length(m),veil=smoothstep(.030,.125,c.g);
      c*=1.+.75*exp(-r*r/26000.)*high+.25*(texture(noise,vec2(p.x/1500.-air.y*.004,p.y/900.)).r-.5)*high;
      vec4 d=texture(moon,m/43.+.5);float disc=smoothstep(20.2,19.2,r);
      c=mix(c,pow(d.rgb,vec3(1.5))*vec3(1.22,1.27,1.31)+c*.25,disc*(1.-.45*veil));
      c+=vec3(.50,.62,.74)*(.115*exp(-max(r-19.,0.)*.055)+.050*exp(-r*.012))*(1.-disc)*(.75+.5*veil);
      // mist wanders through the valley
      float low=smoothstep(262.,318.,p.y)*smoothstep(470.,372.,p.y),bank=texture(noise,vec2(p.x/1100.-air.y*.0042,p.y/330.)).r*.6+texture(noise,vec2(p.x/420.-air.y*.0075,p.y/150.+.4)).b*.4;
      c=mix(c,vec3(.034,.052,.064),low*smoothstep(.40,.82,bank)*.62);
      float warm=max(c.r-c.b*1.15,0.);c+=vec3(1.,.45,.12)*warm*(.5*burn(3.)-.2);
      if(air.z>.5)for(int i=0;i<${FIRES.length};i++){vec2 q=(p-fires[i].xy+vec2(0.,fires[i].z*.8))/fires[i].z;c+=vec3(1.,.34,.075)*burn(float(i))*(.085*exp(-dot(q*vec2(.34,.55),q*vec2(.34,.55)))+.020*exp(-dot(q*vec2(.10,.19),q*vec2(.10,.19))));}
      o=vec4(sqrt(max(c*edge(p),0.))+grain(),1.);
    }`;
  // ---- the battle: one instance is a pair, a man, a banner or a torch; everything is a function of time, nothing is sent per picture
  const armyV = head + `
    layout(location=0) in vec4 a;           // foot x, foot y, height of a man, kind
    layout(location=1) in vec4 b;           // first picture, how many, phase, mirrored
    out vec2 e,at;out float show;flat out vec4 it,cut;flat out float mixed,deep;
    void main(){
      e=vec2(gl_VertexID&1,gl_VertexID>>1);it=a;show=1.;float h=a.z,cell=h*2.07;vec2 foot=a.xy;float n=b.x,m=b.x,s=t*12.+b.z*b.y;deep=(a.y-FAR)/(HILL-FAR);
      if(a.w<.5){n=mod(floor(s),b.y);m=mod(n+1.,b.y);}
      else if(a.w<1.5){float len=11.+4.*b.z,u=mod(t+b.z*37.,len),turn=floor((t+b.z*37.)/len);n=min(floor(u*12.),b.y-1.);m=min(n+1.,b.y-1.);s=u*12.;foot.x+=(fract(sin(turn*12.9+b.z*78.)*437.)-.5)*h*2.4;show=smoothstep(0.,1.1,u)*smoothstep(len,len-1.6,u);}
      else if(a.w<2.5){n=mod(floor(s),b.y);m=mod(n+1.,b.y);float w=mod(foot.x-430.+t*h*.62*b.w,600.);foot.x=430.+w;show=smoothstep(0.,40.,w)*smoothstep(600.,560.,w);}
      mixed=smoothstep(.30,.70,fract(s));      // a fast blade must not be seen twice
      cut=vec4(mod(b.x+n,16.),floor((b.x+n)/16.),mod(b.x+m,16.),floor((b.x+m)/16.));
      vec2 q=vec2((e.x-.5)*b.w,e.y-.90)*cell;
      if(a.w>3.5)q=(e-vec2(.5))*h*1.5-vec2(0.,h*1.15);
      else if(a.w>2.5)q=vec2((e.x-.12)*h*1.05,(e.y-1.)*h*2.7)*(.60+.42*b.x)+vec2((1.-e.y)*h*(b.y-.5)*.75,0.);
      at=foot+q;gl_Position=seat(at,.10+.22*deep);
      if(a.w>2.5&&a.w<3.5)cut=b;
    }`;
  const armyF = head + `
    in vec2 e,at;in float show;flat in vec4 it,cut;flat in float mixed,deep;out vec4 o;uniform sampler2D sheet;
    vec4 cell(vec2 c){return textureGrad(sheet,(c+clamp(e,.012,.988))/vec2(16.,27.),dFdx(e)/vec2(16.,27.),dFdy(e)/vec2(16.,27.));}
    void main(){
      if(it.w>3.5){float d=length(e-.5)*2.,f=burn(it.x);o=vec4(sqrt(vec3(1.,.40,.10)*f*(.9*exp(-d*d*130.)+.035*exp(-d*d*9.))*smoothstep(1.,.6,d)),0.);return;}
      float near=0.;for(int i=3;i<${FIRES.length};i++){vec2 q=(at-fires[i].xy)/vec2(34.,15.);near+=exp(-dot(q,q))*burn(float(i));}
      near=min(near,1.);vec3 l;float A;
      if(it.w>2.5){                         // a tall war banner on its pole
        float y=e.y*2.7,sway=sin(y*2.4-air.y*2.6+cut.z*30.)*.050*e.x+sin(y*5.+e.x*4.-air.y*4.1+cut.z*9.)*.022*e.x,x=e.x*1.05-.126+sway*2.,w=fwidth(e.x)*1.2+.01;
        float pole=smoothstep(.022+w,.022,abs(e.x*1.05-.126)),flag=smoothstep(0.,w,x)*smoothstep(.50+w,.50,x)*smoothstep(.06,.09,y)*smoothstep(1.72,1.69,y);
        float ring=length(vec2(x-.25,y-.46)),mon=smoothstep(.17+w,.17,ring)*smoothstep(.115-w,.115,ring)+smoothstep(.07+w,.07,ring),fold=.75+7.*sway*(1.-x);
        vec3 dye=cut.w>0.?mix(vec3(.050,.007,.007),vec3(.10,.10,.095),mon):mix(vec3(.085,.092,.10),vec3(.008,.010,.014),mon);
        A=max(pole,flag);l=mix(vec3(.010),dye*fold*(.6+.9*near),flag);
      }else{
        vec4 k=mix(cell(cut.xy),cell(cut.zw),mixed);if(k.a<.01)discard;A=k.a;vec3 v=lin(k.rgb/k.a);
        l=v.r*vec3(.42,.55,.72)*.80+v.b*vec3(.010,.016,.022)+v.g*vec3(1.,.36,.09)*(.004+.20*near);
      }
      // the air between: the further, the paler; mist lies around the feet
      float up=(it.y-at.y)/it.z,bank=texture(noise,vec2(at.x/260.-air.y*.0090,it.y/90.)).r;
      float f=mix(.74,.16,pow(clamp(deep,0.,1.),.7))+.36*smoothstep(.55,-.05,up)*smoothstep(.30,.75,bank);
      l=mix(l,haze(vec2(at.x,min(at.y,365.)))*1.06+vec3(1.,.34,.08)*near*.016,clamp(f,0.,.92));
      o=vec4(sqrt(max(l*edge(at),0.)),1.)*A*show;
    }`;
  // ---- fire, and what the wind makes of its smoke
  const fireV = head + `
    out vec2 c;flat out vec3 it;flat out float id;
    void main(){it=fires[gl_InstanceID];id=float(gl_InstanceID);vec2 e=vec2(gl_VertexID&1,gl_VertexID>>1);c=mix(vec2(-1.6,-.5),vec2(9.,13.),e);gl_Position=seat(it.xy+vec2(c.x,-c.y)*it.z,id<2.5?.07:.18);}`;
  const fireF = head + `
    in vec2 c;flat in vec3 it;flat in float id;out vec4 o;
    void main(){
      float l=length(c),lean=.22+.42*air.x,a=atan(c.x,c.y),way=mix(.10,lean,smoothstep(0.,4.,l))+.09*sin(l*.9-air.y*.55+id)*smoothstep(.6,3.,l),wide=.13+.115*l,x=(a-way)*l/wide,u=log(l+.5),go=air.y*.075;
      float n=texture(noise,vec2(u*.62-go*1.45,x*.14+id*.23)).r*.50+texture(noise,vec2(u*1.6-go*2.9,x*.36+id*.61)).g*.30+texture(noise,vec2(u*4.4-go*6.,x*.95+id*.17)).b*.20;
      float body=smoothstep(.12,1.,(1.-x*x*.62)*.88+(n-.5)*2.3-.030*l)*smoothstep(.15,.7,l)*exp(-l*.115)*smoothstep(12.8,7.,c.y)*smoothstep(8.8,5.5,c.x)*smoothstep(-1.55,-.9,c.x);
      float side=clamp(.5+.55*x+1.4*(n-.5),0.,1.);
      vec3 s=mix(vec3(.006,.006,.007),vec3(.030,.041,.052),smoothstep(.5,8.,l))*(.55+.9*side)+vec3(1.,.27,.05)*(.10*exp(-l*.75)+.016*exp(-l*.25))*(.3+n)*burn(id);
      vec2 z=c*.8;float y=z.y+.05,bx=z.x-.30*y*air.x-.10*sin(y*5.-t*3.1+id*3.)*y,tongue=texture(noise,vec2(bx*.55+id*.3,t*.11+id)).g*.6+texture(noise,vec2(bx*1.5-id*.4,t*.21)).b*.4,h=(.10+1.25*smoothstep(.34,.80,tongue))*sqrt(max(1.-bx*bx*1.15,0.));
      float lick=texture(noise,vec2(bx*1.1+id*.2,y*.50-t*.42)).g*.6+texture(noise,vec2(bx*2.6+y*.4,y*1.1-t*.85)).b*.4;
      float f=smoothstep(0.,.55,h*(.55+.9*lick)-y)*smoothstep(-.10,.10,y+.10*lick)*smoothstep(.25,.62,lick+.45*(h-y));f*=.85;
      vec3 flame=mix(vec3(.62,.075,.006),vec3(1.,.46,.12),smoothstep(.10,.85,f*(1.1-y)))*f*burn(id);
      float A=body*.90*(1.-.8*f);o=vec4(sqrt(max(s,0.))*A+sqrt(flame)*smoothstep(0.,.02,flame.r),A);
    }`;
  // ---- the hill: wind runs through the painted grass in waves
  const fieldV = head + `
    out vec2 p;out float near;
    void main(){vec2 e=vec2(gl_VertexID&1,float(gl_VertexID>>1)/24.);p=vec2(mix(-30.,${W}.+30.,e.x),mix(${TOP}.,${H}.+14.,e.y));near=mix(.34,1.,clamp((p.y-390.)/378.,0.,1.));      // the same as ground()
      gl_Position=seat(p,near);}`;
  const fieldF = head + grain + `
    in vec2 p;in float near;out vec4 o;uniform sampler2D pic;
    void main(){
      float g=gust(p)-.5,fine=texture(noise,vec2(p.x/150.-air.y*.23,p.y/210.)).b-.5,fast=texture(noise,vec2(p.x/52.-air.y*.41,p.y/90.)).a-.5,tall=1.+1.1*smoothstep(470.,330.,p.y);
      vec2 q=p-vec2(1.,-.22*sign(g+.2))*(g*8.*tall+fine*3.2*tall+fast*1.3)*air.x*(.55+.6*near);
      vec2 uv=vec2(clamp(q.x,1.,${W - 1}.)/PIC.x,min((q.y-${TOP}.)/${H - TOP}.,.998));if(uv.y<0.)discard;
      vec4 k=texture(pic,uv);if(k.a<.004)discard;vec3 l=lin(k.rgb/k.a);
      // the painted blood can fade
      float red=stain(l),lum=dot(l,vec3(.35,.5,.15)),B=air.w;
      l=mix(mix(l,vec3(.80,1.,.66)*max(max(l.g,l.b)*1.4,l.r*.50),red),l,B);
      l+=vec3(.50,.60,.72)*red*B*smoothstep(.02,.16,l.r)*.10*smoothstep(.55,.8,texture(noise,q/38.+vec2(air.y*.05,0.)).r);      // wet
      l*=1.+(.95*g+.30*fine)*air.x*smoothstep(1.4,.2,near)*.9;                            // bent grass turns its pale side up
      l=mix(l,haze(vec2(p.x,372.)),.30*smoothstep(455.,365.,p.y));
      o=vec4(sqrt(max(l*edge(p),0.))+grain(),1.)*k.a;
    }`;
  // ---- single things: sword, arrows, near flowers and grass
  const propV = head + `
    uniform vec4 at,cell,pose;out vec2 uv,p;out float foot;   // foot and size; part of the sheet; lean, bend, nearness, seed
    void main(){
      vec2 e=vec2(gl_VertexID&1,float(gl_VertexID>>1)/12.);float k=1.-e.y;foot=k;uv=cell.xy+e*cell.zw;
      float g=(gust(at.xy)-.42)*1.5+.35*(textureLod(noise,vec2(pose.w*.37-air.y*.16,pose.w),0.).b-.5)+.10*sin(air.y*3.1+pose.w*40.);
      vec2 q=vec2((e.x-.5)*at.z,-k*at.w);float w=pose.y*g*air.x*k*k;q+=vec2(w,abs(w)*.32*k)*at.w;
      float c=cos(pose.x),s=sin(pose.x);p=at.xy+mat2(c,s,-s,c)*q;gl_Position=seat(p,pose.z);
    }`;
  const propF = head + grain + `
    in vec2 uv,p;in float foot;out vec4 o;uniform sampler2D pic;uniform vec4 lit;uniform vec4 pose;
    void main(){
      vec4 k=texture(pic,uv);if(k.a<.004)discard;vec3 l=lin(k.rgb/k.a);
      float red=stain(l);l=mix(l,vec3(.94,1.,1.02)*mix(.62,max(max(l.g,l.b)*1.6,l.r*.6),lit.w),red*(1.-air.w));
      l*=lit.rgb*(.72+.6*texture(noise,p/170.-vec2(air.y*.05,0.)).r);l*=mix(1.,.40+.60*smoothstep(${H}.,${H - 130}.,p.y),step(.75,pose.z));
      o=vec4(sqrt(max(l*edge(p),0.))+grain(),1.)*k.a*(lit.w>.5&&pose.y>.2?smoothstep(.0,.30,foot):pose.y>.008&&pose.y<.05?smoothstep(.03,.15,foot+.16*(texture(noise,p/vec2(9.,60.)).b-.5)):1.);
    }`;
  const clothV = head + `
    uniform vec4 at,cell;out vec2 uv,p;out float turn;
    void main(){
      float s=float(gl_VertexID>>1)/30.,side=float(gl_VertexID&1)-.5,id=at.w;uv=vec2(cell.x+(side+.5)*cell.z,cell.y+s*cell.w);
      float g=gust(at.xy)*.8+.35,w=air.x*g,hang=mix(1.45,.16,smoothstep(.05,.9,w)),go=air.y*(4.2+id)+id*2.;
      vec2 q=vec2(0.),d=vec2(0.);for(int i=0;i<8;i++){float a=s*(float(i)+.5)/8.,r=hang+.30*a*(1.-w)+sin(a*(6.5+id)-go)*(.12+.52*a)*min(w*1.3,1.)+.16*sin(a*13.-go*1.7);d=vec2(cos(r),sin(r));q+=d*s/8.;}
      turn=dot(d,vec2(-.35,.94));p=at.xy+q*at.z+vec2(-d.y,d.x)*side*at.z*.115*mix(.55,1.,smoothstep(0.,.35,s));gl_Position=seat(p,${ground(676).toFixed(4)});
    }`;
  const clothF = head + grain + `
    in vec2 uv,p;in float turn;out vec4 o;uniform sampler2D pic;
    void main(){vec4 k=texture(pic,uv);if(k.a<.01)discard;vec3 l=lin(k.rgb/k.a)*(.55+1.5*smoothstep(.5,-.6,turn))+vec3(.010,.013,.017)*smoothstep(.2,-.6,turn);o=vec4(sqrt(max(l*edge(p),0.))+grain(),1.)*k.a;}`;
  // loose petals ride on the wind
  const petalV = head + `
    out vec2 uv,p;out float bright;
    float r(float i,float n){return fract(sin(i*12.9898+n*78.233)*43758.5453);}
    void main(){
      float i=float(gl_InstanceID),near=.35+.65*r(i,1.),go=(.55+.6*r(i,2.))*(.4+near),life=air.y*.030*go+r(i,3.),turn=floor(life),u=fract(life);
      vec2 e=vec2(gl_VertexID&1,gl_VertexID>>1)-.5;float a=air.y*(.7+r(i,4.))+i,b=air.y*(1.1+r(i,5.))*1.3+i*2.;
      p=vec2(-60.+u*1500.,mix(330.,640.,r(i+turn*17.,6.))+90.*u*u*near+16.*sin(air.y*.9*go+i*3.)+8.*sin(air.y*2.1+i));
      float size=mix(7.,21.,near*near);vec2 q=e*size*vec2(1.,.30+.70*abs(cos(b)));q=mat2(cos(a),sin(a),-sin(a),cos(a))*q;p+=q;
      float n=floor(r(i,7.)*5.99);uv=(vec2(mod(n,3.),floor(n/3.))+e*.96+.5)/vec2(3.,2.);bright=(.30+.30*abs(sin(b)))*smoothstep(0.,.05,u)*smoothstep(1.,.95,u);gl_Position=seat(p,near);
    }`;
  const petalF = head + `
    in vec2 uv,p;in float bright;out vec4 o;uniform sampler2D pic;
    void main(){vec4 k=texture(pic,uv);vec3 l=lin(k.rgb/max(k.a,.01));float red=smoothstep(.02,.1,l.r-l.g*1.5);l=mix(l,vec3(.6),red*(1.-air.w))*bright;o=vec4(sqrt(l*edge(p)),1.)*k.a;}`;

  function fallback() { canvas.style.visibility = 'hidden'; document.body.style.backgroundImage = ''; }
  function program(v, f) {
    const id = gl.createProgram();
    for (const [type, text] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s, text); gl.compileShader(s); gl.attachShader(id, s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
    }
    gl.linkProgram(id);
    if (!gl.getProgramParameter(id, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(id));
    const u = {};
    for (let i = gl.getProgramParameter(id, gl.ACTIVE_UNIFORMS); i--;) { const name = gl.getActiveUniform(id, i).name.replace('[0]', ''); u[name] = gl.getUniformLocation(id, name); }
    gl.useProgram(id); for (const [name, unit] of [['back', 0], ['noise', 1], ['sheet', 2], ['moon', 3], ['pic', 4]]) if (u[name]) gl.uniform1i(u[name], unit);
    if (u.fires) gl.uniform3fv(u.fires, FIRES.flat());
    return {id, u};
  }
  function texture(unit, wrap = gl.CLAMP_TO_EDGE) {
    const id = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, id);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    return id;
  }
  function load(name, unit, solid) {
    const born = epoch;
    return fetch(name + '.webp', {cache:'no-cache'}).then(r => { if (!r.ok) throw Error(name + ' ' + r.status); return r.blob(); })
      .then(blob => createImageBitmap(blob, {colorSpaceConversion:'none', premultiplyAlpha:'premultiply'})).then(image => {
        if (born === epoch && !gl.isContextLost()) {
          const id = texture(unit);
          gl.texImage2D(gl.TEXTURE_2D, 0, solid ? gl.RGB8 : gl.RGBA8, solid ? gl.RGB : gl.RGBA, gl.UNSIGNED_BYTE, image);
          if (name === 'army') gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 3);
          gl.generateMipmap(gl.TEXTURE_2D); layers.set(name, {id, w:image.width, h:image.height});
        }
        image.close();
      });
  }

  // ---- who stands where in the valley
  function muster() {
    let seed = 41; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647, all = [];
    const add = (x, y, kind, clip = [0, 1], mirror = r() < .5 ? -1 : 1) => all.push([x, y, 33 * (y - FAR) / (NEAR - FAR), kind, ...clip, r(), mirror]);
    const fights = [['duel', 0], ['clash', 0], ['kill', 1], ['duel2', 0], ['fall', 1], ['clash2', 0]];
    let n = 0; const fight = (x, y, front) => { let [c, k] = fights[n++ % 6]; if (front) [c, k] = [['duel', 'clash', 'duel2', 'clash2'][n % 4], 0]; add(x, y, k, CLIPS[c]); };
    for (const [x, y] of [[566, 384], [655, 377], [742, 386], [812, 376], [905, 382], [493, 377], [985, 374]]) fight(x + 14 * (r() - .5), y, true);      // the front
    for (let i = 0; i < 24; i++) fight(452 + i * 25 + 18 * (r() - .5), 355 + 15 * r());
    for (let i = 0; i < 46; i++) fight(445 + i * 13.4 + 10 * (r() - .5), 341 + 13 * r());
    for (let i = 0; i < 230; i++) { const y = 328 + 14 * r() ** 1.3, c = r(); if (c < .55) add(440 + 610 * r(), y, 2, CLIPS[r() < .4 ? 'march2' : 'march']); else add(440 + 610 * r(), y, 0, CLIPS.guard); }      // more come
    for (let i = 0; i < 38; i++) { const x = 446 + i * 16 + 26 * (r() - .5); add(x, 330 + 24 * r() ** 2.4, 3, [r(), r()], x + 160 * (r() - .5) < 740 ? 1 : -1); }
    for (let i = 0; i < 60; i++) add(440 + 610 * r(), 328 + 26 * r() ** 2, 4);
    all.sort((a, b) => a[1] - b[1]); men = all.length; split = all.findIndex(m => m[1] > 349);
    crowd = gl.createVertexArray(); gl.bindVertexArray(crowd); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(all.flat()), gl.STATIC_DRAW);
    for (const i of [0, 1]) { gl.enableVertexAttribArray(i); gl.vertexAttribDivisor(i, 1); }
    gl.bindVertexArray(plain);
  }
  function fighters(from, count) {
    use(army); gl.bindVertexArray(crowd); for (const i of [0, 1]) gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, from * 32 + i * 16);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count); gl.bindVertexArray(plain);
  }

  // ---- things: picture, part of it in pixels, foot, size, lean, bend, light, 1 = no petals
  const FLOWER = n => [n % 4 * 512, (n >> 2) * 512, 512, 512], TUFT = [[0, 0, 470, 588], [484, 0, 500, 588], [990, 0, 386, 588]];
  const STEEL = [.78, .86, .94], PALE = [.44, .49, .52], DARK = [.50, .56, .56], GREEN = [.80, .72, .42];
  const THINGS = [
    ['arrows', [40, 40, 190, 950], 372, 612, 32, 160, -.10, .02, DARK, 1], ['arrows', [300, 60, 230, 950], 1172, 640, 36, 158, .22, .02, DARK, 1], ['arrows', [238, 370, 88, 510], 806, 560, 12.5, 70, .05, .01, DARK, 1],
    ['sword', [0, 0, 135, 1245], 862, 676, 47, 434, .196, .004, STEEL, 1], ['grass', TUFT[1], 866, 700, 128, 96, 0, .30, GREEN, 1],
    ['flowers', FLOWER(5), 1262, 700, 96, 96, .08, .22, PALE], ['flowers', FLOWER(0), 1118, 742, 122, 122, -.06, .20, PALE], ['flowers', FLOWER(6), 560, 742, 104, 104, .10, .22, PALE],
    ['flowers', FLOWER(1), 118, 726, 112, 112, -.10, .20, PALE], ['flowers', FLOWER(7), 706, 768, 132, 132, .05, .18, PALE], ['flowers', FLOWER(3), 980, 770, 104, 104, .12, .20, PALE], ['flowers', FLOWER(5), 44, 786, 124, 124, -.08, .20, PALE], ['flowers', FLOWER(2), 1322, 780, 140, 140, -.10, .18, PALE],
    ['grass', TUFT[0], 250, 822, 260, 170, 0, .26, GREEN, 1], ['grass', TUFT[1], 610, 830, 250, 160, 0, .26, GREEN, 1], ['grass', TUFT[2], 1080, 826, 170, 150, 0, .26, GREEN, 1], ['grass', TUFT[0], 1250, 826, 250, 150, 0, .26, GREEN, 1], ['grass', TUFT[2], 10, 812, 180, 200, 0, .26, GREEN, 1]
  ];
  const cut = (l, [x, y, w, h]) => [x / l.w, y / l.h, w / l.w, h / l.h];
  const show = name => { gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, layers.get(name).id); };

  // ---- drawing
  const cam = [0, 0], view = [0, 0, 1, 1];
  function use(p) {
    gl.useProgram(p.id); const u = p.u;
    if (u.t) gl.uniform1f(u.t, time); if (u.view) gl.uniform4f(u.view, ...view); if (u.cam) gl.uniform2f(u.cam, ...cam); if (u.air) gl.uniform4f(u.air, cfg.wind / 100, blown, cfg.battle ? 1 : 0, cfg.blood / 100);
    return u;
  }
  function draw() {
    const shape = canvas.width / canvas.height / (W / H), CROP = .962, s = Math.sin, c = cfg.camera / 100;
    view[2] = W * CROP * Math.min(1, shape); view[3] = H * CROP / Math.max(1, shape);
    view[0] = Math.max(view[2] / 2 + 14, Math.min(W - view[2] / 2 - 14, W / 2 + 134 * Math.min(1, (1 - Math.min(1, shape)) * 2.6)));      // narrow screens look at sword, moon and battle
    view[1] = H / 2 - (H * CROP - view[3]) * .22;
    cam[0] = c * 11 * (s(time * .105) + .45 * s(time * .043 + 1)) / 1.45; cam[1] = c * (1.5 * s(time * .9) * (.7 + .3 * s(time * .21)) + 3 * s(time * .071 + 2));
    gl.viewport(0, 0, canvas.width, canvas.height); gl.bindVertexArray(plain); gl.disable(gl.BLEND);
    use(back); gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (cfg.battle) { fighters(0, split); use(fire); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, FIRES.length); fighters(split, men - split); }
    show('field'); use(field); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 50);
    let had = '';
    for (const [name, part, x, y, w, h, lean, bend, light, plainOne] of THINGS) {
      if (name !== had) { show(name); had = name; }
      const u = use(prop); gl.uniform4f(u.at, x, y, w, h); gl.uniform4f(u.cell, ...cut(layers.get(name), name === 'flowers' && !cfg.blood ? FLOWER(2 + x % 4 / 2 | 0) : part)); gl.uniform4f(u.pose, lean, bend, ground(y), x * .013); gl.uniform4f(u.lit, ...light, plainOne ? 1 : 0); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 26);
      if (name === 'sword') { show(had = 'arrows'); const v = use(cloth); for (const [i, part] of [[0, [815, 0, 118, 1000]], [1, [618, 0, 118, 900]]]) { gl.uniform4f(v.at, 938 + i * 2, 281 + i * 5, 128 - i * 26, i); gl.uniform4f(v.cell, ...cut(layers.get('arrows'), part)); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 62); } }
    }
    const many = Math.round(cfg.petals * .4); if (many) { show('petals'); use(petal); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, many); }
  }
  function stop() { clearTimeout(timer); cancelAnimationFrame(frame); timer = frame = previous = deadline = 0; }
  function schedule() { timer = 0; if (ready && !paused && !document.hidden) frame = requestAnimationFrame(animate); }
  function animate(at) {
    frame = 0;
    if (paused || document.hidden || !ready) return;
    const dt = previous ? Math.min(.1, (at - previous) / 1000) : 0;
    previous = at; time += dt; blown += dt * (.35 + .75 * cfg.wind / 100); if (time > 40000) time = blown = 40;      // long numbers get coarse
    if (cfg.sound) Ear.follow(time, cfg.wind / 100, cfg.battle); draw();
    deadline = Math.max(at, (deadline || at) + 1000 / (idle ? 24 : cfg.fps));
    timer = setTimeout(schedule, Math.max(0, deadline - performance.now() - 4));
  }
  function restart() {
    stop(); const on = ready && !paused && !document.hidden;
    if (on && time > 7200) time = blown = 40;                                        // unseen, after a pause
    Ear.listen(on && cfg.sound, cfg.volume); schedule();
  }
  function option({id, value}) {
    if (!Object.hasOwn(cfg, id)) return;
    if (typeof cfg[id] === 'boolean') cfg[id] = value === true || value === 'true';
    else if (value !== '' && value !== null && Number.isFinite(+value)) cfg[id] = Math.max(id === 'fps' ? 24 : 0, Math.min(id === 'fps' ? 120 : 150, +value));
    if (!ready) return;
    Ear.listen(!paused && !document.hidden && cfg.sound, cfg.volume);
    if (paused && !gl.isContextLost()) draw();                                       // paused: show the result at once
  }
  if (window.octos?.UserOptions) { const settings = new octos.UserOptions(); settings.on('load', option); settings.on('change', option); }
  window.arkuzo?.onPause(v => { paused = v; restart(); });
  window.arkuzo?.onIdle(v => { idle = v; });
  document.addEventListener('visibilitychange', restart);
  if (!gl) return fallback();

  const screen = () => [innerWidth, innerHeight].map(v => Math.max(2, Math.round(v * devicePixelRatio)));
  async function init() {
    const born = ++epoch;
    try {
      layers.clear(); [canvas.width, canvas.height] = screen(); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      let seed = 7;
      const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647, N = 256, sum = new Float32Array(N * N * 4), ease = v => v * v * (3 - 2 * v);
      for (let cells = 8, gain = .54; cells <= 64; cells *= 2, gain *= .5) {   // tileable soft noise
        const grid = Float32Array.from({length:cells * cells * 4}, random), step = N / cells;
        for (let y = 0, i = 0; y < N; y++) for (let x = 0; x < N; x++) {
          const a = Math.floor(x / step), b = Math.floor(y / step), u = ease(x / step - a), v = ease(y / step - b), a1 = (a + 1) % cells, b1 = (b + 1) % cells;
          for (let c = 0; c < 4; c++, i++) { const g = (p, q) => grid[(q * cells + p) * 4 + c]; sum[i] += gain * ((g(a, b) * (1 - u) + g(a1, b) * u) * (1 - v) + (g(a, b1) * (1 - u) + g(a1, b1) * u) * v); }
        }
      }
      texture(1, gl.REPEAT); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, Uint8Array.from(sum, v => Math.max(0, Math.min(255, (v - .506) * 330 + 128)))); gl.generateMipmap(gl.TEXTURE_2D);
      back = program(backV, backF); army = program(armyV, armyF); fire = program(fireV, fireF); field = program(fieldV, fieldF); prop = program(propV, propF); cloth = program(clothV, clothF); petal = program(petalV, petalF);
      plain = gl.createVertexArray(); muster();
      await Promise.all([load('back', 0, true), load('army', 2), load('moon', 3, true), ...['field', 'flowers', 'sword', 'grass', 'arrows', 'petals'].map(n => load(n, 4))]);
      if (born !== epoch || gl.isContextLost()) return;
      [canvas.width, canvas.height] = screen();
      draw(); ready = true;
      canvas.style.visibility = 'visible'; document.body.style.backgroundImage = 'none';
      restart();
    } catch (error) { if (born === epoch) { ready = false; fallback(); console.error(error); } }
  }
  addEventListener('resize', () => { if (ready) { [canvas.width, canvas.height] = screen(); draw(); } });     // at once, a resized canvas is empty
  canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); epoch++; ready = false; stop(); fallback(); });
  canvas.addEventListener('webglcontextrestored', init);
  init();
})();
