/* The sound of Dead Air, all of it made here: footsteps you feel, a siren that is far too large, and the things it repeats. */
const Ear = (() => {
  const TAU = 6.283185, soft = (a, b, v) => { v = Math.max(0, Math.min(1, (v - a) / (b - a))); return v * v * (3 - 2 * v); }, noise = () => Math.random() * 2 - 1;
  // a valley: the sound comes back from the hills, late, dull and from the other side
  function valley(rate, much, dull) {
    const taps = [.61, .97, 1.43, 2.11].map((s, i) => ({b:new Float32Array(Math.round(s * rate)), i:0, l:0, g:[.50, .44, .38, .32][i]}));
    return x => { let l = 0, r = 0, feed = 0; for (const t of taps) feed += t.l * t.g; taps.forEach((t, k) => { const v = t.b[t.i]; t.l += (v - t.l) * dull; t.b[t.i] = x + feed * .52 * (k % 2 ? -1 : 1); t.i = (t.i + 1) % t.b.length; if (k % 2) l += t.l; else r += t.l; }); return [x + (l + r * .35) * much, x + (r + l * .35) * much]; };
  }
  // each maker gives one sample after the other: [left, right]
  const MAKE = {
    wind() { let a = 0, b = 0, c = 0, d = 0, e = 0, f = 0; return () => { a += (noise() - a) * .05; b += (a - b) * .22; c += (b - c) * .010; d += (noise() - d) * .05; e += (d - e) * .22; f += (e - f) * .010; return [b - c, e - f]; }; },
    rain(rate) { let a = 0, b = 0, k = [0, 0], y = [0, 0]; return () => { const p = noise(), q = noise(); a += (p - a) * .28; b += (q - b) * .28; for (let s = 0; s < 2; s++) { if (Math.random() < 260 / rate) k[s] = Math.random() ** 3; k[s] *= .986; y[s] += (noise() * k[s] - y[s]) * .42; } return [(p - a) * .30 + a * .16 + y[0] * 1.5, (q - b) * .30 + b * .16 + y[1] * 1.5]; }; },
    crickets(rate) { const c = Array.from({length:5}, () => ({f:3700 + 900 * Math.random(), p:.55 + .8 * Math.random(), o:Math.random(), s:Math.random(), g:.3 + .7 * Math.random()})); return i => { const t = i / rate; let l = 0, r = 0; for (const k of c) { const u = (t / k.p + k.o) % 1, v = u < .34 ? Math.max(0, Math.sin(u * TAU * 3 / .34 * .999)) ** 2 * Math.sin(TAU * k.f * t) * k.g : 0; l += v * (1 - k.s); r += v * k.s; } return [l, r]; }; },
    hum(rate) { let h = 0; return i => { const t = i / rate, w = 1 + .12 * Math.sin(TAU * t * .5); let v = 0; [[50, .5], [100, 1], [150, .45], [200, .30], [300, .22], [450, .10], [600, .07]].forEach(([f, g]) => { v += Math.sin(TAU * f * t + g * 9) * g; }); h += (noise() - h) * .5; v = v * w * .5 + h * .16 + (Math.random() < 1.5 / rate ? noise() * 3 : 0); return [v, v * .9]; }; },
    // a foot of a thousand tons: the blow, the ground that rolls on, wood that breaks under it
    step(rate) {
      const echo = valley(rate, .42, .10), cracks = Array.from({length:16}, () => ({t:.02 + .9 * Math.random() ** 2, g:Math.random() ** 2, f:.10 + .35 * Math.random()})); let a = 0, b = 0, c = 0, ph = 0, w = 0;
      return i => { const t = i / rate; ph += TAU * (27 + 62 * Math.exp(-t * 11)) / rate; const blow = Math.sin(ph) * Math.exp(-t * 2.6) * Math.min(1, t / .006), x = noise(); a += (x - a) * .035; b += (a - b) * .05; c += (x - c) * .22;
        let k = 0; for (const q of cracks) if (t > q.t) k += q.g * Math.exp(-(t - q.t) * 60) * q.f; w += (c * k - w) * .5;
        const v = Math.tanh(blow * 1.9 + (a - b * .4) * 7 * (Math.exp(-t * 5) + .30 * Math.exp(-t * 1.1)) * Math.min(1, t / .01) + b * 9 * Math.exp(-t * .8) * Math.min(1, t / .2)) * .8 + w * 1.1; return echo(t < 4.6 ? v : 0); };
    },
    // the old storm siren of a big city: a quick climb from 370 to 970 Hz, a long fall, and all the while the tone keeps dropping a minor third and coming back
    siren(rate) {
      const echo = valley(rate, .46, .22), LOW = 372, SPAN = Math.log(970 / LOW), CYCLE = 15.4, UP = 4.4;
      const horns = [[0, 1, -.12, 1], [.74, .997, .75, .26], [2.05, 1.004, -.9, .13]].map(([late, tune, side, much]) => ({late, tune, side, much, p:0, drop:1})); let wow = 0, gate = 1, lp = 1, breath = 0;
      return i => { const t = i / rate, end = 1 - soft(23, 31.5, t); wow += (noise() - wow) * .0004; breath += (noise() - breath) * .3; let mid = 0, wide = 0;
        for (const h of horns) { const u = t - h.late; if (u < 0) continue; const c = u % CYCLE, up = c < UP ? soft(0, UP, c) * .35 + c / UP * .65 : 1 - (c - UP) / (CYCLE - UP), k = soft(-.9, .9, u) * end;
          h.drop += ((Math.floor(u / .61) % 2 ? 1 : .845) - h.drop) * 70 / rate;
          const f = LOW * Math.exp(SPAN * up) * h.drop * (.16 + .84 * k) * (1 + wow * .8) * h.tune, a = h.p = (h.p + f / rate) % 1, s = n => Math.sin(TAU * a * n), dull = Math.min(1, 420 / f);      // the horn swallows the overtones of the high notes
          const x = Math.tanh((s(1) + .09 * s(2) * dull + .24 * s(3) * dull ** 1.6 + .045 * s(4) * dull + .03 * s(5) * dull + breath * .10) * 1.15) * soft(0, .5, u) * (1 - soft(26, 31.5, t)) * h.much; mid += x; wide += x * h.side; }
        if (i % 1400 === 0) gate = Math.random() < .04 && t > 8 ? .7 : 1; lp += (gate - lp) * .004;                      // the contact is bad
        const m = mid * .8 * lp, [l, r] = echo(m); wide *= .45 * lp; return [l - wide, r + wide]; };
    },
    // a weather report from another year, read by something that does not know the words
    voice(rate) {
      const echo = valley(rate, .55, .30), VOW = [[730, 1090], [270, 2290], [300, 870], [530, 1840], [570, 840], [440, 1020], [660, 1720]], b = [0, 0, 0, 0]; let ph = 0, f = VOW[0], g = VOW[1], next = 0, from = 0, len = .2, loud = 0, hiss = 0, tone = 92, env = 0, cons = 0, F1 = 700, F2 = 1100;
      return i => { const t = i / rate; if (t >= next && t < 13) { from = t; len = .11 + .17 * Math.random(); const stop = Math.random() < .17; next = t + len + (stop ? .30 + .5 * Math.random() : .02); f = VOW[Math.floor(Math.random() * VOW.length)]; loud = .55 + .45 * Math.random(); tone = stop ? 74 : 84 + 26 * Math.random(); cons = Math.random() < .5 ? .5 : 0; }
        const u = (t - from) / len, e = u < 1 && t < 13.4 ? Math.sin(Math.PI * Math.min(1, u)) ** .6 * loud : 0; env += (e - env) * .004; F1 += (f[0] - F1) * .0016; F2 += (f[1] - F2) * .0016; ph = (ph + (tone * (1 + .05 * Math.sin(TAU * t * 1.3))) / rate) % 1; const x = (ph < .12 ? 1 : -.13) * env + noise() * cons * env * (u < .25 ? .6 : .03);
        let v = 0; [F1, F2].forEach((fr, n) => { const w = 2 * Math.sin(Math.PI * Math.min(fr, rate / 7) / rate); b[n * 2] += w * b[n * 2 + 1]; b[n * 2 + 1] += w * (x - b[n * 2] - .16 * b[n * 2 + 1]); v += b[n * 2 + 1]; });
        hiss += (noise() - hiss) * .5; const on = soft(0, .4, t) * (1 - soft(13, 14.4, t)); return echo(Math.tanh(v * 1.3) * .8 + (noise() - hiss) * .05 * on + (Math.random() < 9 / rate ? noise() * .7 * on : 0)); };
    },
    thunder(rate) {
      const echo = valley(rate, .60, .07), blows = Array.from({length:13}, (_, i) => ({t:i ? .15 + 4.6 * Math.random() ** 1.5 : .02, g:i ? .25 + .6 * Math.random() : 1.2})); let a = 0, b = 0, c = 0;
      return i => { const t = i / rate, x = noise(); let e = 0; for (const q of blows) if (t > q.t) e += q.g * Math.exp(-(t - q.t) * 2.1) * Math.min(1, (t - q.t) / .03); a += (x - a) * (.012 + .10 * Math.exp(-t * 3)); b += (a - b) * .3; c += (x - c) * .35; return echo(Math.tanh(b * e * 4.2 * Math.exp(-t * .22)) + c * Math.exp(-t * 14) * .5 * Math.min(1, t / .004)); };
    }
  };
  const KIND = {wind:[11, 1, .5, 32000], rain:[8, 1, .5, 48000], crickets:[9, 1, .3, 32000], hum:[4, 1, .4, 32000], step:[7.5, 0, .95, 22050], siren:[38, 0, .85, 22050], voice:[18, 0, .7, 22050], thunder:[11, 0, .95, 22050]};      // seconds, does it loop, loudest sample, samples a second
  let ear = null, sounds = null, bed = null, wanted = false, leader = false, letGo = null, loud = .5, next = 0;
  const making = Object.keys(KIND);
  async function make() {                                                                  // a little at a time, so no picture is late
    const all = {};
    for (const name of making) {
      const [len, loop, top, rate] = KIND[name], n = Math.round(len * rate), over = loop ? rate : 0, b = ear.createBuffer(2, n, rate), w = [new Float32Array(n + over), new Float32Array(n + over)], f = MAKE[name](rate); let most = 1e-6, since = performance.now();
      for (let i = 0; i < n + over; i++) { if (i % 500 === 0 && performance.now() - since > 5) { await new Promise(go => setTimeout(go, 4)); since = performance.now(); } [w[0][i], w[1][i]] = f(i); }
      for (const c of [0, 1]) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) { const k = i / over; d[i] = i < over ? w[c][i] * Math.sqrt(k) + w[c][i + n] * Math.sqrt(1 - k) : w[c][i]; if (!loop) d[i] *= Math.min(1, (n - i) / rate / .8); most = Math.max(most, Math.abs(d[i])); } }      // the end runs into the beginning
      for (const c of [0, 1]) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) d[i] *= top / most; }
      all[name] = b;
    }
    return all;
  }
  function wake() {
    ear ||= new AudioContext({latencyHint:'playback'});
    if (!sounds) { sounds = make().then(v => { sounds = v; }, () => {}); return; }
    if (sounds.then) return;
    const out = ear.createGain(), guard = ear.createDynamicsCompressor(), loops = [], b = {out, loops, guard}; guard.threshold.value = -9; guard.ratio.value = 8; guard.attack.value = .004;
    for (const [name, from, type, hz] of [['wind', 'wind', 'lowpass', 400], ['rain', 'rain', 'lowpass', 7000], ['crickets', 'crickets', 'highpass', 2600], ['copy', 'crickets', 'bandpass', 2900], ['hum', 'hum', 'lowpass', 1600]]) {
      const l = ear.createBufferSource(), f = ear.createBiquadFilter(), g = ear.createGain(), p = ear.createStereoPanner(); l.buffer = sounds[from]; l.loop = true; f.type = type; f.frequency.value = hz; if (name === 'copy') { f.Q.value = 2.5; l.playbackRate.value = .87; } g.gain.value = 0;
      l.connect(f).connect(g).connect(p).connect(out); l.start(0, Math.random() * l.buffer.duration); loops.push(l); b[name] = {f:f.frequency, g:g.gain, p:p.pan, r:l.playbackRate};
    }
    const half = ear.createGain(), round = ear.createWaveShaper(); half.gain.value = .25; round.curve = Float32Array.from({length:1025}, (_, i) => Math.tanh((i / 512 - 1) * 4));      // a step and thunder at once bend, they never crackle
    out.connect(guard).connect(half).connect(round).connect(ear.destination); out.gain.value = 0; out.gain.setTargetAtTime(loud, ear.currentTime, .9); bed = b; ear.resume();
  }
  function hush() {
    if (!bed) { ear?.suspend(); return; }                                                  // perhaps still making the sounds
    const b = bed; bed = null; b.out.gain.cancelScheduledValues(0); b.out.gain.setTargetAtTime(0, ear.currentTime, .05);
    setTimeout(() => { b.loops.forEach(l => { try { l.stop(); } catch {} }); b.guard.disconnect(); if (!bed) ear.suspend(); }, 350);
  }
  function once(name, {much, hz, rate = 1, side = 0, late = 0}) {
    if (!bed || !leader) return;
    const b = bed, l = ear.createBufferSource(), f = ear.createBiquadFilter(), g = ear.createGain(), p = ear.createStereoPanner(); l.buffer = sounds[name]; l.playbackRate.value = rate; f.type = 'lowpass'; f.frequency.value = hz; g.gain.value = much; p.pan.value = Math.max(-.8, Math.min(.8, side));
    l.connect(f).connect(g).connect(p).connect(b.out); l.onended = () => { p.disconnect(); b.loops = b.loops.filter(v => v !== l); }; b.loops.push(l); l.start(ear.currentTime + late);
  }
  return {
    MAKE, KIND,
    listen(on, volume) {                                                                   // one screen is enough to be heard
      loud = (volume / 100) ** 1.6 * 1.7; on = on && volume > 0; if (bed) bed.out.gain.setTargetAtTime(loud, ear.currentTime, .1);
      if (on === wanted) return;
      wanted = on;
      if (!on) { leader = false; letGo?.(); letGo = null; hush(); return; }
      if (!navigator.locks) { leader = true; return; }
      navigator.locks.request('arkuzo-dead-air', () => wanted ? new Promise(done => { leader = true; letGo = done; }) : null).catch(() => { leader = wanted; });
    },
    follow({time, him, wet, storm, wind, veil}) {
      if (!leader) return;
      if (!bed) return wake();
      if (time < next && time > next - 1) return;
      next = time + .12; const at = ear.currentTime, set = (n, v, s = .5) => bed[n].g.setTargetAtTime(v, at, s), gust = .6 + .4 * Math.sin(time * .23 + 1) * Math.sin(time * .071), still = 1 - him.go;
      set('wind', (.16 + .40 * wind * gust + .16 * wet) * (him.z < 260 ? .7 : 1)); bed.wind.f.setTargetAtTime(200 + 480 * Math.min(1, wind + .4 * wet) * gust, at, .5);
      set('rain', .42 * wet * (.85 + .15 * gust) + .10 * storm); 
      set('crickets', .10 * (1 - wet) * soft(420, 700, him.z), 1.5);                         // the real ones stop when he is near
      const copy = him.z < 300 && him.z > 150 ? still * (1 - wet * .5) : 0; set('copy', .20 * copy * (.75 + .25 * Math.sin(time * 1.7)), 1.2); bed.copy.r.setTargetAtTime(.87 + .02 * Math.sin(time * .9), at, .2); bed.copy.p.setTargetAtTime(him.x / him.z * .9, at, .5);
      set('hum', him.z < 70 ? .34 * still * (1 - veil) : 0, 2.2);
    },
    step(far, side) { const k = Math.min(1, 62 / far); once('step', {much:1.25 * k ** .62, hz:Math.min(9000, 260 + 5200 * k * k + 900 * k), rate:.92 + .1 * Math.random(), side:side * .8, late:far / 343}); },
    wail(stage, far) {
      if (stage === 2) once('voice', {much:.42, hz:2600, rate:.94, side:.3, late:far / 343});
      else once('siren', {much:[.24, .37, 0, .76][stage], hz:[1100, 2000, 0, 6500][stage], rate:[1, 1, 1, .97][stage], side:[.5, .4, 0, .2][stage], late:far / 343});
    },
    thunder(far, side) { const k = Math.min(1, 700 / far); once('thunder', {much:.35 + .75 * k, hz:240 + 4200 * k * k, rate:.8 + .3 * Math.random(), side:side * .6, late:Math.min(12, far / 343)}); }
  };
})();
if (typeof module !== 'undefined') module.exports = Ear;
