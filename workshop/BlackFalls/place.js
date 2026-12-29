/* Black Falls: what is special about this place. The light, the sky and the weather come from the engine. */
Engine({
  name:'Black Falls', options:{aurora:true, strength:100}, hor:.330, above:.655, low:.70899, sky:335, stars:.8, snow:true, aurora:true, crust:.28,
  mid:(w, h) => [Math.max(w / 2, Math.min(1 - w / 2, .5 - .14 * Math.min(1, (1 - w) * 2))), Math.max(h / 2, Math.min(1 - h / 2, .60))],      // every shape keeps the great fall
  own:s => [s.midday, s.evening, 0, 0],
  sound:{loops:[['fall', 'lowpass', 1700], ['brook', 'highpass', 250], ['wind', 'lowpass', 400], ['rain', 'highpass', 500]], once:[], mix({s, gust, hush, set}) {
    set('fall', .34 * (.88 + .12 * gust) * hush, 1500 + 500 * gust); set('brook', .20 * hush); set('wind', s.wind * (.10 + .28 * gust), 230 + 520 * gust * s.wind); set('rain', .26 * Math.min(1.3, s.rain));
  }},
  glsl:{
    slit:'vec2(.76,.735),vec2(1.7,9.)',
    // Falling water: two copies of the picture slide down and take turns, every strand in its own time; the river slides towards the viewer the same way
    earth:`vec3 slide(vec2 p,vec2 way,float beat){float a=fract(beat),b=fract(beat+.5);return mix(lin(textureGrad(land,p-way*a,dFdx(p),dFdy(p)).rgb),lin(textureGrad(land,p-way*b,dFdx(p),dFdy(p)).rgb),abs(a*2.-1.));}
vec3 earth(vec2 p,vec4 m,float blur){
  vec3 c=lin(blur<.01?texture(land,p).rgb:textureLod(land,p,blur).rgb);if(blur>.01)return c;
  if(m.g>.01){
    float u=clamp((.7030-p.y)/.40,0.,1.),strand=texture(noise,vec2(p.x*3.1,.13)).r*.8+texture(noise,vec2(p.x*9.,.61)).g*.25;
    vec3 f=slide(p,vec2(0.,-.060)*smoothstep(0.,.22,u)*(.6+.6*u),t*1.7+strand);
    float fine=texture(noise,vec2(p.x*7.,p.y*.80+t*.3000-.30*u*u)).b,lump=texture(noise,vec2(p.x*2.6+.4,p.y*1.60+t*.5200-.35*u*u)).r;
    f*=mix(1.,.52+.62*fine+.42*lump,smoothstep(.0,.10,u));c=mix(c,f,m.g);
  }
  if(m.b>.01){
    float near=smoothstep(.32,.02,p.y);vec2 q=vec2((p.x-.42)/(.36-p.y+.05),1./(.36-p.y+.05));
    vec2 r=(texture(noise,vec2(q.x*.90,q.y*.42+t*.0700)).rg-.5)+(texture(noise,vec2(q.x*2.3+.3,q.y*1.1+t*.1500)).ba-.5)*.6;
    vec2 way=vec2(.30+.5*(p.x-.4),-1.)*mix(.008,.020,near);vec3 w=slide(p+r*vec2(.0050,.0085)*(.35+near),way,t*.6000+texture(noise,q*.31).r*2.);
    float l=dot(w,vec3(.33));w*=1.+(r.x+r.y)*.9;w+=(fogCol*.55+vec3(l)*.4)*smoothstep(.36,.75,r.x+r.y)*.35;c=mix(c,w,m.b);
  }
  return c;
}`,
    // spray that rises from the foot of the falls and drifts off; with the sun on it a piece of a rainbow
    whole:`float spray(vec2 s,vec2 foot,vec2 wide,float go){
  vec2 e=(s-foot)*wide;float in_=exp(-dot(e,e));if(in_<.01)return 0.;vec2 q=vec2((s.x-foot.x)*WIDE,s.y);
  float n=texture(noise,vec2(q.x*.95-go,q.y*1.10-t*.0320)).r*.55+texture(noise,vec2(q.x*2.4-go*2.,q.y*2.70-t*.0750+.3)).g*.30+texture(noise,vec2(q.x*5.6-go*3.,q.y*6.0-t*.1500)).b*.15;
  return in_*smoothstep(.30,.80,n+in_*.22);
}
vec3 whole(vec2 s,vec4 m,float px){
  vec3 c=scene(s,0.);float lean=.05*live.x*smoothstep(.30,.55,s.y),go=t*.0070+blown.x*.0400,a=spray(s-vec2(lean,0.),vec2(.372,.335),vec2(8.0,9.5),go)*.58+spray(s,vec2(.722,.410),vec2(22.,26.),go)*.12;
  if(a>.003){vec3 lit=mix(vec3(dot(fogCol,vec3(.33))),fogCol,.6)*1.25+cloudCol*.10+slit(s)*.12;c=mix(c,max(lit,c*.9),min(a,.88));
    float sun=lights.w*own.x*smoothstep(.02,.35,a);
    if(sun>.01){float r=(length((s-vec2(.335,.205))*vec2(WIDE,1.))-.250)/.030;vec3 b=vec3(exp(-pow(r-.62,2.)*7.),exp(-pow(r-.18,2.)*8.),exp(-pow(r+.30,2.)*7.))+vec3(.35,0.,.45)*exp(-pow(r+.72,2.)*12.);c+=b*sun*.085*smoothstep(.36,.45,s.x);}
  }
  return c;
}`
  }
});
