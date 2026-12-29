/* Long Grass: what is special about this place. The light, the sky and the weather come from the engine. */
Engine({
  name:'Long Grass', options:{breeze:100}, hor:.6865, low:.62963, sky:427, stars:1, snow:true,
  mid:(w, h) => [Math.max(w / 2, Math.min(1 - w / 2, .56)), Math.max(h / 2, Math.min(1 - h / 2, .585))],
  own:(s, cfg) => [cfg.breeze / 100, s.evening, 0, 0],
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
  if(p.y>HOR+.012)return p;vec3 w=wave(p);float k=w.z*force(),plume=textureLod(mask,p,2.5).g,much=(w.x-.5)*(.050+.030*plume)+(w.y-.5)*.0046*(.4+w.x);
  return p-vec2(1.,-.34)*much*k;
}`,
    // where a wave passes the plumes turn their silver side up; behind it the field lies in its own shade
    earth:`vec3 earth(vec2 p,vec4 m,float blur){
  vec3 c=lin(blur<.01?texture(land,p).rgb:textureLod(land,p,blur).rgb);if(p.y>HOR+.012)return c;
  vec3 w=wave(p);float lie=smoothstep(.34,.74,w.x),k=min(1.3,force())*m.b*smoothstep(.0,.03,HOR-p.y),l=dot(c,vec3(.3,.55,.15));
  return c*mix(1.,mix(.70,1.42,lie),k)+(vec3(l)*.9-c*.35)*lie*k*.35*m.g;
}`
  }
});
