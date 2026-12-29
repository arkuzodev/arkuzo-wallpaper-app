/* Pine Hollow: what is special about this place. The light, the sky and the weather come from the engine. */
let owl = 0;
Engine({
  name:'Pine Hollow', options:{lamps:true, smoke:true}, hor:.440, low:.66931, sky:381, stars:1, snow:true, extra:'lamps', haze:[0, .08, .30, .10], crust:.33,
  mid:(w, h) => [Math.max(w / 2, Math.min(1 - w / 2, .5 + .12 * Math.min(1, (1 - w) * 2))), Math.max(h / 2, Math.min(1 - h / 2, .56))],      // every shape keeps the cabin
  own:(s, cfg) => [cfg.lamps ? Math.min(1, s.night + .8 * s.evening + .55 * s.morning + s.midday * Math.max(0, s.grey - .9) * 6 * Math.min(1, .3 + s.fog + s.rain)) : 0, cfg.smoke ? 1 : 0, 0, 0],
  sound:{loops:[['wind', 'lowpass', 400], ['rustle', 'highpass', 900], ['rain', 'highpass', 500], ['crickets', 'highpass', 2000]], once:['owl'], mix({now, s, gust, hush, play, set}) {
    set('wind', .06 + s.wind * (.18 + .36 * gust), 260 + 560 * gust * s.wind); set('rustle', .10 * s.wind * gust * hush); set('rain', .28 * Math.min(1.3, s.rain)); set('crickets', .05 * s.night * Math.max(0, 1 - s.rain * 3 - s.cover - s.wind * 1.1));
    if (now < owl - 120) owl = now; if (now >= owl) { if (owl && s.night > .7 && s.rain < .1) play('owl', .05 + .06 * Math.random(), Math.random() * 1.6 - .8, 900 + 700 * Math.random()); owl = now + 30 + 80 * Math.random(); }
  }},
  glsl:{
    slit:'vec2(.42,.690),vec2(2.6,8.)',
    // the two near spruces: the whole tree leans a little, every branch nods for itself; the meadow trembles
    bend:`vec2 bend(vec2 p){
  vec4 m=textureLod(mask,p,4.5);float go=t*.0100+blown.x*.0600,k=.35+1.1*min(live.x,1.1);vec2 o=vec2(0);
  if(m.g>.01){float up=smoothstep(.15,1.,p.y),side=p.x<.5?0.:.37;float lean=textureLod(noise,vec2(go*.55+side,.21),0.).r-.5;
    vec2 n=textureLod(noise,vec2(p.x*.80-go*1.5+side,p.y*1.5+.3),0.).rg-.5,f=textureLod(noise,vec2(p.x*3.3-go*4.,p.y*4.6+go),0.).ba-.5;
    o+=(vec2(lean*.0130*up*up,0.)+vec2(n.x*.0052,n.y*.0090)+f*vec2(.0016,.0026))*m.g;}
  if(m.b>.01){float d=max(.44-p.y,0.);vec2 P=vec2((p.x-.5)*WIDE,1.)/(d+.06);float n=textureLod(noise,vec2(P.x*.16-go*2.,P.y*.24),0.).r*.6+textureLod(noise,vec2(P.x*.70-go*5.,P.y*1.1),0.).g*.4;o+=vec2(1.,-.4)*(n-.5)*.0170*smoothstep(.0,.42,d)*m.b;}
  return p-o*k;
}`,
    earth:`vec3 earth(vec2 p,vec4 m,float blur){
  vec3 c=lin(blur<.01?texture(land,p).rgb:textureLod(land,p,blur).rgb);
  if(own.x>.003)c+=lin(texture(extra,p).rgb)*own.x*(1.6+.22*(texture(noise,vec2(t*.0900,.4)).r-.5)+.14*(texture(noise,vec2(t*.4100,.8)).g-.5))*mix(vec3(1.),vec3(1.5,1.35,1.2),cover);
  return c;
}`,
    whole:`vec3 whole(vec2 s,vec4 m,float px){
  vec3 c=scene(s,0.);float h=s.y-.4905;
  if(own.y>.003&&h>-.004&&h<.40){                                              // smoke: thin and quick over the chimney, wide and slow above
    float go=t*.0100+blown.x*.0300,x=(s.x-.5795)*WIDE-(live.x*.95*pow(max(h,0.),1.22)+(texture(noise,vec2(h*1.1-t*.0350,.55)).r-.5)*.17*min(h*5.,1.)*h*2.6),w=.0075+.120*pow(max(h,0.),.86);
    float e=x/w;if(abs(e)<2.6){
      float n=texture(noise,vec2(x*2.2+.2,h*2.0-t*.0560)).r*.55+texture(noise,vec2(x*5.5+.7,h*4.6-t*.1050)).g*.45,a=exp(-e*e*1.25)*smoothstep(.24,.72,n+.16*exp(-h*14.))*exp(-h*7.5)*smoothstep(-.004,.006,h)*(1.-m.g)*(.72+.16*lights.y)*own.y;
      vec3 lit=fogCol*1.15+cloudCol*.10+fogCol*.9*lights.y+vec3(.10,.050,.018)*own.x*exp(-h*26.);c=mix(c,lit,a);}
  }
  return c;
}`
  }
});
