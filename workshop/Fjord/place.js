/* Fjord: what is special about this place. The light, the sky and the weather come from the engine. */
let crack = 0;
Engine({
  name:'Fjord', options:{aurora:true, strength:100}, hor:.5040, low:.49206, crust:.49, aurora:true, lake:true, layers:true, snow:'always',
  fog:[[[.46, .56, .68], [.42, .29, .29], [.42, .38, .45], [.026, .050, .092]], [[.41, .45, .49], [.215, .215, .250], [.225, .245, .285], [.0260, .0385, .0590]]],
  // every shape keeps axe and shield, the very widest the horizon
  mid:(w, h, low) => [Math.max(w / 2, Math.min(1 - w / 2, .5 - .20 * Math.min(1, (1 - w) * 2))), .5 - Math.min(low / 2 - Math.min(low, .03), Math.max(0, (.5 - low) * .44))],
  sound:{loops:[['wind', 'lowpass', 400], ['water', 'lowpass', 2600], ['rain', 'highpass', 500]], once:['ice'], mix({now, s, gust, hush, play, set}) {      // small waves at the edge of the ice; now and then the ice cracks and sings
    set('wind', .05 + s.wind * (.16 + .34 * gust), 230 + 520 * gust * s.wind); set('water', (.10 + .20 * s.wind) * hush); set('rain', .30 * Math.min(1.3, s.rain));
    if (now < crack - 90) crack = now; if (now >= crack) { if (crack) play('ice', (.035 + .06 * Math.random()) * hush, Math.random() * 1.4 - .5, 900 + 2200 * Math.random()); crack = now + 14 + 45 * Math.random(); }
  }},
  glsl:{
    line:'return .5026-.0079*smoothstep(.36,.23,x)-.0062*smoothstep(.60,1.,x);', slit:'vec2(.485,.575),vec2(2.6,7.5)',
    air:`vec3 air(vec2 p,float blur){                // snow blown off the ridges
  if(live.y>=.05||blur>.01)return vec3(0);float r=textureLod(mask,p-vec2(.011,.010),4.2).r;if(r<.01)return vec3(0);
  float n=texture(noise,vec2(p.x*1.1-p.y*.5-(t+blown.x*3.)*.0060,p.y*3.4+p.x*1.2)).g*.6+texture(noise,vec2(p.x*3.2-(t+blown.x*3.)*.0130,p.y*8.+p.x*3.)).r*.4;
  return (fogCol*.75+cloudCol*.10)*r*smoothstep(.44,.78,n)*min(1.,.25+live.x*1.6)*.75;
}`,
    whole:`vec3 whole(vec2 s,vec4 m,float px){
  vec3 c;
  if(m.g>.996)c=lake(s,px);
  else{
    c=scene(s,0.);
    if(m.b>.01){vec2 r=vec2(s.x,2.*HOR-s.y);vec3 up=shine(r,2.5);c+=up*m.b*.13;}   // ice takes a little of the light above it
    if(m.g>.004)c=mix(c,lake(s,px),m.g);
  }
  return c;
}`
  }
});
