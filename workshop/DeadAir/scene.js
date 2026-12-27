/* Dead Air: a valley of pylons at night, and one of them walks. */
(() => {
  const canvas = document.querySelector('canvas'), gl = canvas.getContext('webgl2', {alpha:false, antialias:true, depth:true, powerPreference:'default'});
  const cfg = {weather:'Normal', approach:10, sound:true, volume:50, wind:45, fog:45, fps:48};
  const WEATHER = {Normal:0, 'Heavy Rain':1, 'Heavy Thunderstorm':2};
  const W = 2688, H = 1512, {F, CX, HOR} = Giant;
  const LINE = [[590, 190, 78], [1413, 112, 154], [1829, 72, 250], [2047, 52, 378], [2188, 42, 518], [2272, 36, 820], [2329, 22, 1050]];      // pylons: x, half their arms, metres away
  let paused = false, idle = false, ready = false, epoch = 0, time = 0, blown = 0, frame = 0, timer = 0, previous = 0, deadline = 0, tale = null, origin = 0, round = 0, wet = 0, storm = 0, back, body, rain, plain, model, count, part, shakeAt = [], bolts = [], nextBolt = 6, flash = [0, 0, 0, 0], heard = 0;

  const COMMON = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D backT, thinT, mapT, spanT, noiseT;
uniform vec4 view;                       // left, top, width, height of the window on the painting, 0..1
uniform float time, blown, wind, fog, wet, storm, roll, veil, breathe, dim;
uniform vec4 quake;                      // cables, trees, puddles; phase
uniform vec4 bolt;                       // where in the sky, how bright, seed
uniform vec4 puff[2]; uniform vec4 press[2];
const vec2 SIZE = vec2(2688., 1512.);
vec4 n4(vec2 p) { return texture(noiseT, p); }
float level(float z) { return clamp(log2(2048. / z) / 7., 0., 1.); }
float metres(float l) { return l < .02 ? 6000. : 2048. / exp2(l * 7.); }
vec3 haze(vec2 uv) { vec3 c = textureLod(backT, vec2(uv.x, min(uv.y, .53)), 6.2).rgb; float g = dot(c, vec3(.3, .5, .2)); return mix(c, vec3(g) * vec3(.84, 1., 1.1), .35) * mix(1.04, .92, storm); }
float lit(vec2 uv) { vec2 d = (uv - bolt.xy) * vec2(1.78, 1.); return bolt.z * (exp(-dot(d, d) * 5.) * .8 + exp(-dot(d, d) * 40.) * .5 + .22); }
// fog banks that drift through the valley, each at its own distance
float bank(vec2 px, float z, float base, float up, float speed, float seed) {
  vec2 w = vec2((px.x - 1344.) / 1826. * z, (px.y - base) / 1826. * z) / (z * .62);
  float n = n4(vec2(w.x * .55 + blown * speed + seed, w.y * 1.1 + seed * .37 + time * .0011)).r * .62 + n4(vec2(w.x * 1.7 + blown * speed * 1.7, w.y * 2.9 - time * .0019 + seed)).g * .38;
  float edge = (px.y - base) / up + (n - .5) * 1.5, prof = smoothstep(-1., -.05, edge) * (1. - smoothstep(.2, 1.1, (px.y - base) / (up * .9)));
  return prof * smoothstep(.30, .74, n);
}
vec3 air(vec3 c, float z, vec2 uv) {
  vec2 px = uv * SIZE; vec3 h = haze(uv) * breathe + vec3(.55, .66, .80) * lit(uv) * .55; float k = fog * (1. + wet * .5);
  c = mix(c, h, smoothstep(760., 1050., z) * bank(px, 900., 838., 60., .008, .1) * .75 * k);
  c = mix(c, h, smoothstep(255., 420., z) * bank(px, 330., 915., 95. + 50. * roll, .013, .43) * (.50 + .5 * roll) * k);
  c = mix(c, h * .93, smoothstep(118., 215., z) * bank(px, 170., 985., 105. + 150. * roll, .020, .77) * (.32 + .68 * roll) * k);
  c = mix(c, h * .82, smoothstep(52., 80., z) * bank(px, 70., 1120., 90. + 120. * roll, .032, .21) * (.10 + .25 * roll) * k);
  for (int i = 0; i < 2; i++) { vec2 d = (px - puff[i].xy) / (puff[i].z * vec2(1.7, .55)); c = mix(c, h * .95, puff[i].w * exp(-dot(d, d)) * (.45 + .9 * n4(px / puff[i].z * .11 + time * .01).b)); }
  return c;
}
vec2 lean(vec2 uv, float tree) { float g = n4(vec2(uv.x * .9 - blown * .05, uv.y * .3 + time * .01)).b - .5; return vec2(tree * tree * (g * .0042 * wind + .0009 * quake.y * sin(quake.w * 9. + uv.x * 90.)), 0.); }
float sky(vec2 uv, float l) { return (1. - smoothstep(.40, .50, uv.y)) * (1. - smoothstep(.0, .06, l)); }
vec3 behind(vec2 uv, out float z, out float lv) {        // the valley without the pylons
  float tree = texture(mapT, uv).b; vec2 u = uv + lean(uv, tree); lv = textureLod(mapT, u, 0.).r; float y = uv.y * SIZE.y, near = smoothstep(.1, .9, texture(mapT, u).g); z = mix(y < 960. ? mix(1300., 230., smoothstep(815., 960., y)) : mix(230., 60., smoothstep(960., 1200., y)), 40., near); z = y < 700. ? mix(6000., z, near) : z;
  float road = step(.55, lv) * smoothstep(.815, .83, uv.y);
  if (road > 0.) { float r = n4(uv * vec2(9., 26.) + vec2(0., -time * .09)).g - .5; u.y += road * (r * .0022 * wet + quake.z * .0012 * sin(uv.y * 900. - quake.w * 24.)); }
  vec3 c = texture(backT, u).rgb; float s = sky(uv, lv);
  if (s > .01) {                                          // clouds: two copies slide and take turns
    vec2 v = vec2(.030, -.004) * (.6 + .8 * wind); float a = fract(blown * .011), b = fract(a + .5);
    vec2 bend = (n4(uv * vec2(.8, 1.3) + blown * .0016).rg - .5) * .012;
    c = mix(c, mix(texture(backT, uv - v * (a - .5) + bend).rgb, texture(backT, uv - v * (b - .5) - bend).rgb, abs(a * 2. - 1.)), s);
  }
  float up = 1. - smoothstep(.50, .62, uv.y);
  c *= mix(1., breathe, .35 + .65 * up);
  if (wet > 0.) { float g = dot(c, vec3(.3, .5, .2)); c = mix(c, vec3(g) * vec3(.82, 1., 1.12), .45 * wet); c = mix(c, c * mix(.92, .66, storm) , wet); c = mix(c, haze(uv) * breathe * .9, wet * .34 * smoothstep(60., 900., z) * (1. - .55 * s)); }
  if (bolt.z > .001) { float cl = dot(c, vec3(.34)); c += s * vec3(.62, .72, .95) * lit(uv) * (.25 + 2.6 * cl); c += (1. - s) * c * vec3(1.5, 1.8, 2.2) * bolt.z * 1.5 + road * cl * vec3(.5, .6, .8) * bolt.z; }
  float floor_ = smoothstep(.795, .83, uv.y); if (floor_ > 0.) for (int i = 0; i < 2; i++) { vec2 d = (uv * SIZE - press[i].xy) / (press[i].z * vec2(1., .30)); c *= 1. - floor_ * press[i].w * exp(-dot(d, d)); }
  // the lamp by the farm, the window, and what they do to the wet air
  vec2 p = uv * SIZE, l = p - vec2(1749., 1128.); float lamp = dim * (.94 + .06 * n4(vec2(time * .9, .3)).r);
  c *= mix(1., lamp, exp(-dot(l, l) / 9000.)); c += vec3(1., .50, .16) * lamp * (.10 * exp(-dot(l, l) / 5200.) * (1. + 1.4 * wet) + .25 * exp(-dot(l, l) / 160.));
  return c;
}
vec4 thin(vec2 uv, out float z) {                         // pylons and cables: colour, cover and how far
  vec2 s = texture(spanT, vec2(uv.x, .5)).rg; z = metres(s.r); float w = s.g, low = uv.y * SIZE.y; z = max(z, mix(z, mix(1300., 230., smoothstep(815., 960., low)), smoothstep(770., 900., low)));   // its feet stand in the same fog as the forest
 
  float y = w * (.0011 * wind * sin(time * .8 + uv.x * 31.) + .0016 * quake.x * sin(quake.w * 13. + uv.x * 24.));
  vec4 t = texture(thinT, uv + vec2(0., y)); t.rgb *= 1. + 1.4 * bolt.z; if (wet > 0.) { vec3 h = haze(uv) * breathe * .9; t.rgb = mix(t.rgb, h, wet * .5 * smoothstep(60., 900., z)); } return t;
}
vec3 finish(vec3 c, vec2 uv) {
  vec3 h = haze(vec2(uv.x, .5)) * breathe; c = mix(c, h * (1. + bolt.z * 1.5), veil * (.86 + .14 * n4(uv * vec2(.7, .5) + blown * .004).r));
  vec2 v = uv - .5; c *= 1. - .35 * dot(v, v); return c + (n4(gl_FragCoord.xy / 256.).a - .5) / 255. * 1.5;
}`;
  const backV = `#version 300 es
uniform vec4 view; out vec2 uv; void main() { vec2 p = vec2(gl_VertexID & 1, gl_VertexID >> 1); uv = view.xy + p * view.zw; gl_Position = vec4(p.x * 2. - 1., 1. - p.y * 2., .99999, 1.); }`;
  const backF = COMMON + `
in vec2 uv; out vec4 o;
void main() { float z, l, tz; vec3 c = air(behind(uv, z, l), z, uv); vec4 t = thin(uv, tz); if (t.a > .004) c = mix(c, air(t.rgb, tz, uv), t.a); o = vec4(finish(c, uv), 1.); }`;
  const bodyV = `#version 300 es
precision highp float;
layout(location=0) in vec4 pos; layout(location=1) in vec4 nor; layout(location=2) in vec2 tex; layout(location=3) in uvec4 who; layout(location=4) in vec4 much;
uniform vec4 bone[63]; uniform vec4 view; uniform vec4 mirror; out vec3 w, n; out vec2 t;
void main() {
  vec4 p = vec4(pos.xyz * 32767. / 32000., 1.), a = vec4(0.), b = vec4(0.), c = vec4(0.);
  for (int i = 0; i < 4; i++) { int k = int(who[i]) * 3; a += bone[k] * much[i]; b += bone[k + 1] * much[i]; c += bone[k + 2] * much[i]; }
  w = vec3(dot(a, p), dot(b, p), dot(c, p)); n = vec3(dot(a.xyz, nor.xyz), dot(b.xyz, nor.xyz), dot(c.xyz, nor.xyz)); t = vec2(tex.x, 1. - tex.y);
  float y = mix(w.y, 2. * (mirror.x + mirror.z * (w.z - mirror.w)) - w.y, mirror.y); float z = max(w.z, .5);
  vec2 q = (vec2(${CX}., ${HOR}.) + ${F}. * vec2(w.x, -y) / z) / vec2(${W}., ${H}.); q = (q - view.xy) / view.zw;
  gl_Position = vec4(vec2(q.x * 2. - 1., 1. - q.y * 2.) * z, (1. - 2. * 4. / z) * z, z);
}`;
  const bodyF = COMMON + `
uniform sampler2D skinT, bumpT; uniform vec4 port, mirror;
in vec3 w, n; in vec2 t; out vec4 o;
void main() {
  vec2 uv = view.xy + vec2(gl_FragCoord.x, port.y - gl_FragCoord.y) / port.xy * view.zw; float z = w.z;
  vec3 N = normalize(n), V = normalize(-w); vec3 dx = dFdx(w), dy = dFdy(w); vec2 tx = dFdx(t), ty = dFdy(t);
  vec3 bump = texture(bumpT, t).rgb; vec2 m = bump.rg * 2. - 1.; float ao = pow(bump.b, 1.7);
  vec3 A = cross(dy, N), B = cross(N, dx), T = A * tx.x + B * ty.x, U = A * tx.y + B * ty.y; float s = inversesqrt(max(dot(T, T), dot(U, U)) + 1e-20) * sign(dot(cross(dx, dy), N));
  N = normalize(N * sqrt(max(.05, 1. - dot(m, m))) + (T * m.x - U * m.y) * s * 1.15);
  vec3 skin = pow(texture(skinT, t).rgb, vec3(2.2)); skin *= vec3(1.08, .96, .84) * mix(.80, .46, wet);
  vec3 up = pow(textureLod(backT, vec2(uv.x, .16), 6.).rgb, vec3(2.2)), rim = pow(textureLod(backT, vec2(uv.x, .40), 5.).rgb, vec3(2.2)); up *= breathe * breathe; rim *= breathe * breathe * mix(.22, 1., smoothstep(3., 45., w.y - mirror.x));       // down at the road the hills hide the bright sky
  // the bright gap in the clouds hangs behind him; the sky lights his shoulders, the front of him only gets what the valley throws back
  vec3 gap = normalize(vec3(.12 - w.x / 2600., .42, 1.)); float nv = max(dot(N, V), 0.), sky = .5 + .5 * N.y, edge = pow(1. - nv, 2.6);
  vec3 c = skin * ao * (up * (1.1 + 3.4 * sky * sky) + rim * (.35 + .9 * max(0., dot(N, gap) + .25)));
  c += rim * edge * mix(ao, 1., .3) * (.16 + .62 * smoothstep(-.2, .7, dot(N, gap))) ;
  vec3 R = reflect(-V, N); float shine = pow(max(dot(R, gap), 0.), mix(9., 40., wet)); c += rim * shine * ao * mix(.35, 2.6, wet);
  // the lamp by the farm
  vec3 L = vec3((1749. - 1344.) / 1826. * 112., (814. - 1128.) / 1826. * 112., 112.) - w; float d = dot(L, L); L *= inversesqrt(d); c += (skin + .012) * ao * vec3(1., .40, .10) * dim * max(0., dot(N, L) * .8 + .2) * 260. / (d + 160.);
  if (bolt.z > .001) { vec3 K = normalize(vec3((bolt.x - uv.x) * 1.4, .55, bolt.w)); float f = max(0., dot(N, K) * .85 + .15); c += (skin * 1.6 + .02) * ao * f * vec3(.55, .68, 1.) * bolt.z * .9 + vec3(.5, .65, 1.) * pow(1. - nv, 5.) * bolt.z * .22 * ao; }
  vec3 g = pow(max(c, 0.), vec3(1. / 2.2)); vec3 h = haze(uv) * breathe + vec3(.55, .66, .80) * lit(uv) * .55;
  float height = w.y - mirror.x, thick = z * (.00034 + .00030 * fog + .00050 * wet) * (1. + 2.6 * smoothstep(55., 160., z) * exp(-max(0., height) / 20.));
  g = mix(g, h, 1. - exp(-thick));
  if (mirror.y > .5) { vec2 px = uv * SIZE; float in_ = smoothstep(1236., 1262., px.y) * smoothstep(0., 60., px.x - (1180. - (px.y - 1236.) * 3.9)) * smoothstep(0., 60., 1720. + (px.y - 1236.) * .9 - px.x); float r = dot(texture(backT, uv).rgb, vec3(.33)); o = vec4(g * .5, 1.) * in_ * smoothstep(.10, .24, r) * mix(.75, .9, wet) * (1. - veil); return; }
  g = air(g, z, uv);
  float bz, lv, tz, me = level(z); vec3 land = behind(uv, bz, lv); float front = z < 62. ? 0. : smoothstep(me - .004, me + .030, lv); front = max(front, (1. - smoothstep(3., 17., height)) * smoothstep(120., 190., z)); if (front > .002) g = mix(g, air(land, bz, uv), front);
  vec4 th = thin(uv, tz); if (tz < z && th.a > .004) g = mix(g, air(th.rgb, tz, uv), th.a);
  o = vec4(finish(g, uv), 1.);
}`;
  // rain: sheets near and far, all from one tile of streaks
  const rainF = COMMON + `
uniform sampler2D dropT; uniform vec4 port; in vec2 uv; out vec4 o;
float fall(float size, float speed, float slant, float seed) { vec2 p = vec2(gl_FragCoord.x, port.y - gl_FragCoord.y) / port.y; p.x -= p.y * slant; return texture(dropT, p / size + vec2(seed, -time * speed / size)).r; }
void main() {
  float s = .10 + .22 * wind, gust = .72 + .56 * n4(vec2(uv.x * .35 - blown * .05, time * .05)).r;
  float far = fall(.55, 1.5, s, .1), mid = fall(1.05, 2.3, s * 1.06, .47), near = fall(2.3, 3.7, s * 1.12, .81);
  vec3 h = haze(uv); float back = .35 + 1.5 * dot(textureLod(backT, uv, 4.).rgb, vec3(.33));
  float k = (far * .30 * (1. - smoothstep(.75, .95, uv.y)) + mid * .30 + near * .34) * gust * back * wet;
  vec2 px = uv * SIZE; float road = smoothstep(1236., 1300., px.y), hit = 0.;                                                  // rings and splashes on the road
  if (road > 0.) { float dep = (px.y - 1180.) / 332.; vec2 q = vec2((px.x - 1400.) / (dep * 62.), 34. / dep); for (int i = 0; i < 2; i++) { vec2 r = q + float(i) * 13.7, c = floor(r); vec4 a = n4((c + .5) / 256. * 7.3 + float(i) * .31); float ph = fract(time * (1.7 + a.x) + a.y * 9.), d = length((fract(r) - .5 - (a.zw - .5) * .5) * vec2(1., 1.)); hit += (1. - ph) * smoothstep(.07, .0, abs(d - ph * .34)) * step(.42, a.x); } }
  k += hit * road * .16 * wet * smoothstep(.06, .30, dot(texture(backT, uv).rgb, vec3(.33)) + .10);
  o = vec4((h * 1.25 + vec3(.06, .07, .08) + bolt.z * vec3(.7, .85, 1.1)) * k, k * .5) * (1. - veil * .6);
}`;
  // a bolt: a crooked line that branches, drawn as thin bright strips
  const boltV = `#version 300 es
precision highp float; layout(location=0) in vec4 p; uniform vec4 view; out vec2 e; void main() { e = p.zw; vec2 q = (p.xy - view.xy) / view.zw; gl_Position = vec4(q.x * 2. - 1., 1. - q.y * 2., .9999, 1.); }`;
  const boltF = `#version 300 es
precision highp float; in vec2 e; out vec4 o; uniform float glow; void main() { float d = abs(e.x), c = smoothstep(.16, .05, d) + .16 * exp(-d * d * 9.); o = vec4(vec3(.80, .88, 1.) * c * e.y * glow, 0.); }`;

  const known = new Map(), shapes = {};
  function program(vs, fs) {
    const id = gl.createProgram(); for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw Error(gl.getShaderInfoLog(s)); gl.attachShader(id, s); }
    gl.linkProgram(id); if (!gl.getProgramParameter(id, gl.LINK_STATUS) && !gl.isContextLost()) throw Error(gl.getProgramInfoLog(id));
    const at = {id}; for (let i = 0; i < gl.getProgramParameter(id, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(id, i).name.replace('[0]', ''); at[n] = gl.getUniformLocation(id, n); }
    gl.useProgram(id); ['backT', 'thinT', 'mapT', 'spanT', 'noiseT', 'dropT'].forEach((n, i) => at[n] && gl.uniform1i(at[n], i)); at.skinT && gl.uniform1i(at.skinT, 6); at.bumpT && gl.uniform1i(at.bumpT, 7); return at;
  }
  function texture(unit, wrap = gl.CLAMP_TO_EDGE) { const id = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, id); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); return id; }
  async function picture(name, unit, mips, format = gl.RGBA8) {
    const r = await fetch(name + '.webp?v=1.0.0'); if (!r.ok) throw Error(name); const image = await createImageBitmap(await r.blob(), {premultiplyAlpha:'none', colorSpaceConversion:'none'});
    const id = texture(unit); gl.texImage2D(gl.TEXTURE_2D, 0, format, gl.RGBA, gl.UNSIGNED_BYTE, image); image.close();
    if (mips) { gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); const x = gl.getExtension('EXT_texture_filter_anisotropic'); if (x && unit > 5) gl.texParameteri(gl.TEXTURE_2D, x.TEXTURE_MAX_ANISOTROPY_EXT, 4); }
    return id;
  }
  // ---- the story
  const soft = (a, b, v) => { v = Math.max(0, Math.min(1, (v - a) / (b - a))); return v * v * (3 - 2 * v); };
  const now = () => (time - origin) % tale.long;
  function begin(at = 0) { if (tale?.long !== cfg.approach * 60) tale = Giant.plan(cfg.approach * 60); origin = time - at; round = 0; heard = at; shakeAt = []; }
  function step(dt) {
    time += dt; blown += dt * (.35 + 1.1 * cfg.wind / 100 + .7 * wet); const goal = WEATHER[cfg.weather], ease = v => 1 - Math.exp(-dt / v);
    wet += ((goal > 0 ? 1 : 0) - wet) * ease(3.5); storm += ((goal > 1 ? 1 : 0) - storm) * ease(3.5); if (wet < .002 && !goal) wet = 0; if (storm < .002 && goal < 2) storm = 0;
    const t = now(); if (t < heard) heard = 0;
    for (const f of tale.falls) if (f.t > heard && f.t <= t) { const far = Math.hypot(f.x, f.z), a = Math.min(1.25, (62 / far) ** .75); shakeAt.push({at:time, a, f}); if (shakeAt.length > 5) shakeAt.shift(); if (cfg.sound) Ear.step(far, f.x / f.z); }
    if (cfg.sound) for (const w of tale.wails) if (w > heard && w <= t) { const i = tale.wails.indexOf(w); Ear.wail(i, tale.rests[i].z); }
    heard = t;
    if (storm > .5 && time > nextBolt) { const near = Math.random() < .45; bolts.push({at:time, x:.10 + .8 * Math.random(), y:.05 + .22 * Math.random(), a:near ? .95 : .38 + .34 * Math.random(), line:near, back:Math.random() < .7 ? 1 : -.6, far:near ? 500 + 1100 * Math.random() : 2500 + 3500 * Math.random(), beat:[0, .09 + .08 * Math.random(), .24 + .2 * Math.random()]}); if (near) strike(bolts.at(-1)); nextBolt = time + 2.2 + 6 * Math.random(); if (cfg.sound) Ear.thunder(bolts.at(-1).far, bolts.at(-1).x * 2 - 1); }
    bolts = bolts.filter(b => time - b.at < 1.4 && time >= b.at);
  }
  const blowing = t => { let v = 0; for (const w of tale.wails) v = Math.max(v, soft(w, w + 7, t) * (1 - soft(w + 21, w + 31, t))); return v; };
  function light() { let b = null, k = 0; for (const s of bolts) { let v = 0; s.beat.forEach((d, i) => { const e = time - s.at - d; if (e >= 0) v += [1, .75, .5][i] * Math.exp(-e * (i === 2 ? 5 : 13)); }); v *= s.a; if (v > k) { k = v; b = s; } } flash = b ? [b.x, b.y, Math.min(1.3, k), b.back] : [0, 0, 0, 1]; return b; }
  function strike(b) {                                                                        // from the cloud to the hills
    const v = [], run = (x, y, X, Y, w, bright, depth) => { const n = 26, p = []; let off = 0; for (let i = 0; i <= n; i++) { off += (Math.random() - .5) * .011 * (1 + depth); const k = i / n; p.push([x + (X - x) * k + off * Math.sin(Math.min(1, k * 1.4) * 1.57), y + (Y - y) * k]); if (depth < 2 && i > 3 && i < n - 4 && Math.random() < .16) run(...p[i], p[i][0] + (Math.random() - .5) * .13, p[i][1] + .05 + .10 * Math.random(), w * .55, bright * .45, depth + 1); }
      for (let i = 0; i < n; i++) { const [a, c] = [p[i], p[i + 1]], dx = c[0] - a[0], dy = (c[1] - a[1]) / 1.778, l = Math.hypot(dx, dy) || 1, ox = -dy / l * w, oy = dx / l * w * 1.778, f = k => bright * (depth ? 1 - k / n : 1), q = (o, s, k) => [o[0] + ox * s, o[1] + oy * s, s, f(k)]; v.push(...q(a, -1, i), ...q(a, 1, i), ...q(c, -1, i + 1), ...q(c, -1, i + 1), ...q(a, 1, i), ...q(c, 1, i + 1)); } };
    run(b.x, b.y, b.x + (Math.random() - .5) * .10, .545, .0062, 1, 0); b.n = v.length / 4;
    gl.bindVertexArray(shapes.bolt); gl.bindBuffer(gl.ARRAY_BUFFER, shapes.boltData); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.DYNAMIC_DRAW); gl.bindVertexArray(plain);
  }
  // ---- the picture
  function draw() {
    const w = canvas.width, h = canvas.height, t = now(), blow = blowing(t), him = Giant.pose(tale, t, blow), b = light();
    let shake = 0, phase = 0, near = 0; for (const s of shakeAt) { const d = time - s.at; if (d >= 0 && d < 6) { shake += s.a * Math.exp(-d * 1.5); near += s.a * Math.exp(-d * .75); phase = d; } }
    const big = Math.max(w / W, h / H) * 1.012, vw = w / big / W, vh = h / big / H, cx = w / h < 1.5 ? .5 + .11 * Math.min(1, (1.5 - w / h) * 1.6) : .5, my = vh < .985 ? .5 + (.62 * (1 - soft(60, 210, him.z)) - .30) * (1 - vh) : .5;                       // wide screens: first his head, at the end his feet
    const jx = Math.sin(time * 21) * shake * .00045, jy = Math.sin(time * 27 + 1) * shake * .0011, view = [Math.max(0, Math.min(1 - vw, cx - vw / 2)) + jx, Math.max(0, Math.min(1 - vh, my - vh / 2)) + jy, vw, vh];
    const end = tale.long, veil = round || t > end / 2 ? Math.max(soft(end - 22, end - 7, t), round ? 1 - soft(3, 20, t) : 0) : 0, roll = Math.max(him.go * .8, veil), breathe = (1 + .10 * Math.sin(time * .11) * Math.sin(time * .047 + 1) + .05 * Math.sin(time * .31)) * (1 - .10 * storm);
    const gone = veil > .985, spot = (x, y, z) => [CX + F * x / z, HOR - F * y / z], puffs = [], press = [];
    for (const s of shakeAt.slice(-2)) { const d = time - s.at, [x, y] = spot(s.f.x, s.f.y, s.f.z), size = F / s.f.z; puffs.push(x, y - size * 2, size * (9 + 9 * (1 - Math.exp(-d * .9))), d >= 0 ? .75 * Math.min(1, d * 5) * Math.exp(-d * .55) : 0); } while (puffs.length < 8) puffs.push(0, 0, 1, 0);
    for (const f of him.feet) { const y = Giant.ground(f.z), [x, py] = spot(f.x, y, f.z - 3); press.push(x, py, F / f.z * 11, f.z < 95 ? .58 * Math.exp(-f.up / 9) * (1 - veil) : 0); }
    const dim = 1 - .55 * Math.min(1, near * .8) * (Math.sin(time * 43) * Math.sin(time * 17) > .1 ? 1 : .2) * (him.z < 420 ? 1 : 0);
    const share = p => { gl.useProgram(p.id); const f = (n, v) => p[n] && gl.uniform1f(p[n], v); gl.uniform4fv(p.view, view); f('time', time); f('blown', blown); f('wind', Math.min(1.5, cfg.wind / 100 + .5 * wet)); f('fog', cfg.fog / 50); f('wet', wet); f('storm', storm); f('roll', roll); f('veil', veil); f('breathe', breathe); f('dim', dim); p.quake && gl.uniform4f(p.quake, near, near, shake, phase); p.bolt && gl.uniform4fv(p.bolt, flash); p.puff && gl.uniform4fv(p.puff, puffs); p.press && gl.uniform4fv(p.press, press); p.port && gl.uniform4f(p.port, w, h, 0, 0); return p; };
    gl.viewport(0, 0, w, h); gl.clear(gl.DEPTH_BUFFER_BIT); gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.bindVertexArray(plain);
    share(back); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (b && b.line && b.n && flash[2] > .02) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.useProgram(shapes.p.id); gl.uniform4fv(shapes.p.view, view); gl.uniform1f(shapes.p.glow, Math.min(1.2, flash[2] * 1.3) * (1 - veil)); gl.bindVertexArray(shapes.bolt); gl.drawArrays(gl.TRIANGLES, 0, b.n); gl.disable(gl.BLEND); }
    if (!gone) {
      share(body); gl.uniform4fv(body.bone, him.bones); gl.bindVertexArray(model);
      const both = () => { for (const [i, from, n] of [[0, 0, part], [1, part, count - part]]) { gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, skins[i][0]); gl.activeTexture(gl.TEXTURE7); gl.bindTexture(gl.TEXTURE_2D, skins[i][1]); gl.drawElements(gl.TRIANGLES, n, gl.UNSIGNED_SHORT, from * 2); } };
      const near1 = him.feet.reduce((a, f) => f.z < a.z ? f : a), far1 = him.feet.find(f => f !== near1), floor = Giant.ground(near1.z);
      gl.enable(gl.DEPTH_TEST); gl.uniform4f(body.mirror, him.floor, 0, 0, 0); both();
      if (near1.z < 110) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.uniform4f(body.mirror, floor, 1, (Giant.ground(far1.z) - floor) / Math.max(1, far1.z - near1.z), near1.z); both(); gl.disable(gl.BLEND); }
      gl.disable(gl.DEPTH_TEST);
    }
    if (wet > .01) { gl.bindVertexArray(plain); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); share(rain); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.disable(gl.BLEND); }
    if (cfg.sound) Ear.follow({time, t, tale, him, blow, wet, storm, wind:cfg.wind / 100, veil});
  }
  let skins = [];
  function stop() { clearTimeout(timer); cancelAnimationFrame(frame); timer = frame = previous = deadline = 0; }
  function schedule() { timer = 0; if (ready && !paused && !document.hidden) frame = requestAnimationFrame(animate); }
  function animate(at) {
    frame = 0; if (paused || document.hidden || !ready) return;
    const dt = previous ? Math.min(.1, (at - previous) / 1000) : 0; previous = at; step(dt);
    if (time - origin >= tale.long) { origin += tale.long; round++; heard = 0; if (time > 7200) { const o = time - 40; time -= o; origin -= o; blown = blown % 1000; nextBolt -= o; shakeAt = []; bolts = []; } }      // long numbers get coarse
    draw(); deadline = Math.max(at, (deadline || at) + 1000 / (idle ? 24 : cfg.fps)); timer = setTimeout(schedule, Math.max(0, deadline - performance.now() - 4));
  }
  function restart() { stop(); const on = ready && !paused && !document.hidden; Ear.listen(on && cfg.sound, cfg.volume); schedule(); }
  function settle() { wet = WEATHER[cfg.weather] > 0 ? 1 : 0; storm = WEATHER[cfg.weather] > 1 ? 1 : 0; if (ready && !gl.isContextLost()) draw(); }
  function option({id, value}) {
    if (!Object.hasOwn(cfg, id)) return;
    if (id === 'weather') { if (!Object.hasOwn(WEATHER, value)) return; cfg.weather = value; nextBolt = time + 5; }
    else if (id === 'sound') cfg.sound = value === true || value === 'true';
    else if (value !== '' && value !== null && Number.isFinite(+value)) { const [lo, hi] = {fps:[24, 120], approach:[6, 60]}[id] || [0, 100], v = Math.max(lo, Math.min(hi, +value)); if (cfg[id] === v) return; cfg[id] = v; if (id === 'approach' && tale) begin(); }
    else return;
    if (!ready) return;
    if (paused) settle(); else Ear.listen(!document.hidden && cfg.sound, cfg.volume);
  }
  function fallback() { canvas.style.visibility = 'hidden'; document.body.style.backgroundImage = ''; }
  if (window.octos?.UserOptions) { const s = new octos.UserOptions(); s.on('load', option); s.on('change', option); }
  // After a pause he is far away again: nobody comes back to something standing at the window.
  function away() { if (ready && !gl.isContextLost()) { begin(); bolts = []; nextBolt = time + 6; settle(); } }
  window.arkuzo?.onPause(v => { if (v === paused) return; paused = v; if (!v) away(); restart(); });
  window.arkuzo?.onIdle(v => { idle = v; });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) away(); restart(); });
  if (!gl) return fallback();

  const screen = () => [innerWidth, innerHeight].map(v => Math.max(2, Math.round(v * devicePixelRatio)));
  function noises() {
    let seed = 7; const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647, N = 256, sum = new Float32Array(N * N * 4), ease = v => v * v * (3 - 2 * v);
    for (let cells = 8, gain = .54; cells <= 64; cells *= 2, gain *= .5) {
      const grid = Float32Array.from({length:cells * cells * 4}, random), step = N / cells;
      for (let y = 0, i = 0; y < N; y++) for (let x = 0; x < N; x++) { const a = Math.floor(x / step), b = Math.floor(y / step), u = ease(x / step - a), v = ease(y / step - b), a1 = (a + 1) % cells, b1 = (b + 1) % cells; for (let c = 0; c < 4; c++, i++) { const g = (p, q) => grid[(q * cells + p) * 4 + c]; sum[i] += gain * ((g(a, b) * (1 - u) + g(a1, b) * u) * (1 - v) + (g(a, b1) * (1 - u) + g(a1, b1) * u) * v); } }
    }
    const px = Uint8Array.from(sum, v => Math.max(0, Math.min(255, (v - .506) * 330 + 128))); for (let i = 3; i < px.length; i += 4) px[i] = random() * 255;
    texture(4, gl.REPEAT); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.generateMipmap(gl.TEXTURE_2D);
    // how far the cables are, and how much they swing
    const line = new Uint8Array(1024 * 4), lv = z => Math.log2(2048 / z) / 7;
    for (let i = 0; i < 1024; i++) { const x = i / 1023 * W; let k = 0; while (k < 6 && x > LINE[k][0]) k++; const a = LINE[k - 1] || [-560, -160, 52], b = LINE[k], l = a[0] + a[1], r = b[0] - b[1], f = Math.max(0, Math.min(1, (x - l) / (r - l))), z = 1 / (1 / a[2] + (1 / b[2] - 1 / a[2]) * Math.max(0, Math.min(1, (x - a[0]) / (b[0] - a[0])))); line[i * 4] = lv(z) * 255; line[i * 4 + 1] = x > LINE[6][0] ? 0 : 4 * f * (1 - f) * Math.min(1, (r - l) / 560) * 255; }
    texture(3); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1024, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, line);
    // one tile of rain
    const R = 512, drops = new Float32Array(R * R); for (let i = 0; i < 520; i++) { const x = Math.floor(random() * R), y = Math.floor(random() * R), l = 26 + random() * 60, a = .25 + .75 * random() ** 2; for (let j = 0; j < l; j++) { const v = a * Math.sin(j / l * 3.14) ** .7, o = (y + j) % R * R; drops[o + x] = Math.max(drops[o + x], v); drops[o + (x + 1) % R] = Math.max(drops[o + (x + 1) % R], v * .45); } }
    texture(5, gl.REPEAT); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, R, R, 0, gl.RED, gl.UNSIGNED_BYTE, Uint8Array.from(drops, v => v * 255)); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  }
  async function body3d() {
    const r = await fetch('giant.bin?v=1.0.0'); if (!r.ok) throw Error('giant'); const b = await r.arrayBuffer(), [n, i, split] = new Uint32Array(b, 0, 4); count = i; part = split;
    model = gl.createVertexArray(); gl.bindVertexArray(model); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(b, 16, n * 24), gl.STATIC_DRAW);
    [[4, gl.SHORT, true, 0], [4, gl.BYTE, true, 8], [2, gl.UNSIGNED_SHORT, true, 12], [4, gl.UNSIGNED_BYTE, null, 16], [4, gl.UNSIGNED_BYTE, true, 20]].forEach(([s, type, norm, at], k) => { gl.enableVertexAttribArray(k); if (norm === null) gl.vertexAttribIPointer(k, s, type, 24, at); else gl.vertexAttribPointer(k, s, type, norm, 24, at); });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint8Array(b, 16 + n * 24, i * 2), gl.STATIC_DRAW); gl.bindVertexArray(plain);
  }
  async function init() {
    const born = ++epoch;
    try {
      [canvas.width, canvas.height] = screen(); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); plain = gl.createVertexArray(); noises();
      back = program(backV, backF); body = program(bodyV, bodyF); rain = program(backV, rainF); shapes.p = program(boltV, boltF); shapes.bolt = gl.createVertexArray(); shapes.boltData = gl.createBuffer(); gl.bindVertexArray(shapes.bolt); gl.bindBuffer(gl.ARRAY_BUFFER, shapes.boltData); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0); gl.bindVertexArray(plain);
      const [, , , , a, b, c, d] = await Promise.all([body3d(), picture('back', 0, true), picture('thin', 1, true), picture('map', 2, true), picture('body', 6, true), picture('body-n', 7, true), picture('feet', 6, true), picture('feet-n', 7, true)]);
      if (born !== epoch || gl.isContextLost()) return;
      skins = [[a, b], [c, d]]; [canvas.width, canvas.height] = screen(); begin(); time += 30; origin += 30; ready = true; settle();
      canvas.style.visibility = 'visible'; document.body.style.backgroundImage = 'none'; restart();
    } catch (error) { if (born === epoch) { ready = false; fallback(); console.error(error); } }
  }
  addEventListener('resize', () => { if (ready) { [canvas.width, canvas.height] = screen(); draw(); } });
  canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); epoch++; ready = false; stop(); Ear.listen(false, 0); fallback(); });
  canvas.addEventListener('webglcontextrestored', init);
  init();
})();
