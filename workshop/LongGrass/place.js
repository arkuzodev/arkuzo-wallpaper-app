/* Long Grass: what is special about this place. The light, the sky and the weather come from the engine. */
Engine({
  name:'Long Grass', options:{breeze:100}, hor:.6865, low:.62963, sky:427, stars:1, snow:true, extra:'tufts',
  mid:(w, h) => [Math.max(w / 2, Math.min(1 - w / 2, .56)), Math.max(h / 2, Math.min(1 - h / 2, .585))],
  own:(s, cfg) => [cfg.breeze / 100, s.evening, s.morning, s.night],
  sound:{loops:[['wind', 'lowpass', 400], ['rustle', 'highpass', 700], ['rain', 'highpass', 500], ['crickets', 'highpass', 2000]], once:[], mix({s, gust, hush, set}) {
    set('wind', .04 + s.wind * (.12 + .30 * gust), 210 + 480 * gust * s.wind); set('rustle', (.05 + .34 * Math.min(1, s.wind) * (.35 + .65 * gust)) * hush); set('rain', .26 * Math.min(1.3, s.rain));
    set('crickets', .10 * (s.night + .4 * s.evening) * Math.max(0, 1 - s.rain * 3 - s.cover - s.wind * 1.1));
  }},
  glsl:{
    slit:'vec2(.598,.690),vec2(2.4,9.)',
    // Waves of wind on the plain, seen in perspective: x how far the grass lies over here, y the small trembling, z how close
    bend:`vec3 wave(vec2 p){
  float d=max(HOR+.012-p.y,0.),z=1./(d+.016);vec2 P=vec2((p.x-.5)*WIDE*z,z);float go=t*.0060+blown.x*.0700;
  float big=textureLod(noise,vec2(P.x*.042-go,P.y*.070+go*.20),0.).r,mean=textureLod(noise,vec2(P.x*.115-go*2.,P.y*.200+go*.5+.37),0.).g,small=textureLod(noise,vec2(P.x*.330-go*4.,P.y*.550+.71),0.).b;
  float tremble=textureLod(noise,vec2(P.x*.70-go*8.,P.y*1.3+go*3.),0.).a;
  return vec3(big*.52+mean*.32+small*.16,tremble,smoothstep(.004,.62,d));
}
float force(){return own.x*(.55+.75*min(live.x,1.));}
vec2 bend(vec2 p){
  if(p.y>HOR+.012)return p;vec3 w=wave(p);float k=w.z*force()*(1.-.8*smoothstep(.05,.22,HOR-p.y)),plume=textureLod(mask,p,2.5).g,much=(w.x-.5)*(.050+.030*plume)+(w.y-.5)*.0046*(.4+w.x);
  return p-vec2(1.,-.34)*much*k;
}`,
    // where a wave passes the plumes turn their silver side up; behind it the field lies in its own shade
    earth:`vec3 earth(vec2 p,vec4 m,float blur){
  vec3 c=lin(blur<.01?texture(land,p).rgb:textureLod(land,p,blur).rgb);if(p.y>HOR+.012)return c;
  vec3 w=wave(p);float lie=smoothstep(.34,.74,w.x),k=min(1.3,force())*m.b*smoothstep(.0,.03,HOR-p.y),l=dot(c,vec3(.3,.55,.15));
  return c*mix(1.,mix(.70,1.42,lie),k)+(vec3(l)*.9-c*.35)*lie*k*.35*m.g;
}`
  },
  // The field in front: clumps of feather grass, the far ones first. x, how far below the horizon it stands, size, which clump; three times chance, mirrored or not
  front:{corners:16, list(random) {
    const all = [], near = 1.16, add = (x, d, size, clump) => all.push([x, d, size, clump, random(), random(), random(), random() < .16 ? -1 : 1]);
    for (let d = .028; d < 1.45; d *= near) {
      const step = (d > .45 ? .25 : .34) * d;
      for (let x = -.10 - random() * step; x < 1.10; x += step * (.6 + .8 * random())) {
        const e = d * near ** (random() * 1.3 - .15), X = (x - .5) * 1.78 / e, Z = 1 / e;           // on the plain: here the feathers stand together, there it is all soft leaves
        const patch = Math.sin(X * 1.9 + Math.sin(Z * 2.3)) + Math.sin(Z * 2.9 + X * .7 + 1.3) + (random() - .5) * 1.9;
        add(x, e, (.84 + .10 * Math.sin(X * 1.1 + Z * 1.7) + .30 * random()), patch > .45 ? [0, 1, 3, 4][Math.floor(random() * 4)] : random() < .5 ? 2 : 5);
      }
    }
    for (const [x, d, size, clump] of [[-.035, 1.30, 1.50, 1], [.075, 1.42, 1.22, 5], [.955, 1.36, 1.34, 4], [1.03, 1.24, 1.55, 0]]) add(x, d, size, clump);      // close to the eye on both sides
    return all.sort((a, b) => a[1] - b[1]).flat();
  }, vertex:`layout(location=0) in vec4 A;layout(location=1) in vec4 B;
const float TOP[6]=float[6](.631,.664,.724,.708,.717,.633);
out vec2 q;out float high;out vec3 light;flat out vec3 body,plume;out vec4 veil;flat out vec4 how;
void main(){
  int clump=int(A.w);float h=float(gl_VertexID>>1)/7.*TOP[clump],side=float(gl_VertexID&1)-.5,d=A.y;vec2 root=vec2(A.x,HOR-d);
  vec3 w=wave(root);float k=force(),tall=.72*A.z*d,go=t*.0100+blown.x*.0600;
  // the wave lays the clump down from its root, on top of that every clump swings for itself
  float self=textureLod(noise,vec2(B.x+go*2.6,B.y),0.).r-.5,quick=textureLod(noise,vec2(B.z+go*8.,B.x),0.).g-.5;
  float a=(w.x-.40)*1.55*k+self*.50*(.35+k*.65)+quick*.14*k+.05+(B.z-.5)*.16;a=clamp(a,-.55,1.15);
  float s=abs(a)<.02?.02:a;vec2 off=vec2(1.-cos(s*h),sin(s*h))/s+vec2(cos(s*h),-sin(s*h))*side*.90;
  vec2 p=root+vec2(off.x/WIDE,off.y)*tall;gl_Position=vec4(((p-mid)/view+.5)*2.-1.,0.,1.);
  q=vec2((mod(A.w,3.)+.5+side*B.w)/3.,(1.-floor(A.w/3.)+h)*.5);high=h;
  // light: what the picture has around this spot, so it fits every hour and weather; waves and shadows run through the clumps
  vec2 here=vec2(p.x,root.y+h*tall*.35);float far=smoothstep(.035,.16,d+(textureLod(noise,vec2(A.x*1.7,.3),0.).r-.5)*.05);
  vec2 at=vec2(clamp(A.x,.06,.94),clamp(root.y,.23,HOR-.04));vec3 c=lin(textureLod(land,at,mix(3.5,7.,far)).rgb);float l=dot(c,vec3(.3,.55,.15)),lie=smoothstep(.32,.76,wave(vec2(here.x,min(here.y,HOR-.02))).x);
  float kmHere=textureLod(mask,at,3.).a;kmHere*=kmHere*8.;
  light=mix(1.,mix(.72,1.26,lie),min(1.2,k))*shadows(vec2(here.x,at.y),kmHere)*(1.+bolt.w*2.4*vec3(.8,.9,1.1))*(.92+.16*B.z);
  vec3 dawn=mix(mix(mix(vec3(1.05,1.,.88),vec3(1.34,.94,.62),own.y*lights.w),vec3(1.10,.96,.98),own.z*lights.w),vec3(.84,.98,1.24),own.w);
  body=mix(c,c*mix(vec3(.86,.91,.66),vec3(.84,.90,.90),max(own.w,cover*.8)),far);plume=mix(c,mix(vec3(l)*vec3(1.03,1.,.93),c,.25)*dawn*mix(1.65,2.0,smoothstep(.45,1.2,d))*(1.+.30*own.y*lights.w)*(1.-.22*cover),far);
  body=mix(body,vec3(l)*vec3(1.02,1.03,1.06),cover*.35);
  veil=mist(kmHere,max(here.y-line(p.x),-1.),p.x);
  how=vec4(lights.w*(1.-.75*own.w),smoothstep(1.12,1.45,d)*2.6,far,B.x);
}`, fragment:`in vec2 q;in float high;in vec3 light;flat in vec3 body,plume;in vec4 veil;flat in vec4 how;out vec4 o;
void main(){
  vec2 r=q;r.x+=(texture(noise,vec2(how.w+high*.35+t*.0400+blown.x*.1500,how.w*7.)).b-.5)*.020*high*high*(.4+live.x);      // single blades never keep quite still
  vec4 g=texture(extra,r,how.y);float a=min(1.,g.a*1.15);if(a<.01)discard;
  vec2 leaf=g.rg*g.rg/vec2(.326,.130),silk=g.rg*g.rg/vec2(.697,.476);                                                       // both lights measured so that a clump is 1 on average
  float deep=mix(.66,1.12,smoothstep(.05,.50,high));
  silk=max(silk*1.12,.40+.40*silk);
  vec3 c=mix(body*mix(leaf.x,dot(leaf,vec2(.5)),how.x)*mix(1.,deep,how.z),plume*mix(silk.x,dot(silk*mix(vec2(.8),silk,.35),vec2(.45,.60)),how.x*.8),g.b)*light;
  c+=cover*.30*smoothstep(.35,.9,high)*fogCol*(1.-own.w*.3)*(1.-g.b);
  a*=smoothstep(.02,.30,high)*how.z;c=mix(c,veil.rgb,veil.a);o=vec4(sqrt(max(c,0.)),1.)*a;
}`}
});
