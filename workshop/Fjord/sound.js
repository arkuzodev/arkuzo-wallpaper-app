/* The sound of the fjord, all of it made here: wind, small waves at the edge of the ice, rain; now and then the ice cracks and sings; thunder follows its lightning. */
const Ear = (() => {
  const TAU = 6.2832, noise = () => Math.random() * 2 - 1;
  const echo = (rate, d, n, list) => { for (const [s, much] of list) { const k = rate * s | 0; for (let i = k; i < n; i++) d[i] += d[i - k] * much; } };
  const MAKE = {
    wind(rate, d, n) { let a = 0, b = 0, c = 0; for (let i = 0; i < n; i++) { a += (noise() - a) * .05; b += (a - b) * .22; c += (b - c) * .010; d[i] = b - c; } },
    water(rate, d, n) {                                                                    // small waves: each one a short breath of noise and a few bubbles
      for (let at = 0; at < n - rate * 1.6; at += rate * (.25 + .8 * Math.random()) | 0) {
        const len = rate * (.5 + 1.0 * Math.random()) | 0, much = .3 + .7 * Math.random() ** 2, k = .06 + .09 * Math.random(); let a = 0, b = 0;
        for (let i = 0; i < len; i++) { const t = i / len; a += (noise() - a) * k; b += (a - b) * .03; d[at + i] += (a - b) * much * Math.sin(3.1416 * t ** .55) ** 2; }
        for (let m = Math.random() * 7 | 0; m--;) { const s = at + len * (.2 + .6 * Math.random()) | 0, f = 420 + 900 * Math.random(), q = rate * (.02 + .04 * Math.random()) | 0; for (let i = 0; i < q; i++) d[s + i] += Math.sin(TAU * f * (1 + .5 * i / q) * i / rate) * Math.sin(3.1416 * i / q) ** 2 * .05 * much * Math.random(); }
      }
    },
    rain(rate, d, n) { let a = 0, b = 0; for (let i = 0; i < n; i++) { const x = noise(); a += (x - a) * .30; b += (a - b) * .035; d[i] = (a - b) * .5 + (Math.random() < .0011 ? x * 1.6 : 0); } for (let i = 1; i < n; i++) d[i] = d[i] * .55 + d[i - 1] * .45; },
    ice(rate, d, n) {                                                                      // high notes run through a sheet of ice faster than low ones
      for (const [from, much] of [[0, 1], [.16 + .2 * Math.random(), .45], [.6 + .5 * Math.random(), .3]]) { let p = 0; const s = from * rate | 0; for (let i = s; i < n; i++) { const t = (i - s) / rate; p += (165 + 2700 * Math.exp(-t * 15) + 420 * Math.exp(-t * 3.2)) / rate; d[i] += (Math.sin(TAU * p) + .3 * Math.sin(TAU * p * 2.02)) * much * Math.exp(-t * 3.6) * Math.min(1, t / .003); } }
      echo(rate, d, n, [[.23, .3], [.41, .25], [.77, .2]]); for (let i = 0, m = rate * .4 | 0; i < m; i++) d[n - 1 - i] *= i / m;
    },
    thunder(rate, d, n) {                                                                  // a crack, then the roll along the walls of the fjord
      const hits = Array.from({length:16}, (_, i) => [i ? 4.6 * Math.random() ** 1.5 : 0, i ? .3 + .6 * Math.random() : 1]); let a = 0, b = 0, c = 0;
      for (let i = 0; i < n; i++) { const t = i / rate; let e = 0; for (const [at, much] of hits) if (t > at) e += much * Math.exp(-(t - at) * 1.5) * Math.min(1, (t - at) / .03); a += (noise() - a) * (.02 + .30 * Math.exp(-t * 4)); b += (a - b) * .16; c += (b - c) * .002; d[i] = (b - c) * e * Math.min(1, (n - i) / rate / 1.5); }
      echo(rate, d, n, [[.31, .3], [.57, .25]]);
    }
  };
  const KIND = {wind:[13, 2, .5], water:[17, 2, .5], rain:[7, 2, .4], ice:[3.4, 2, .6], thunder:[8.5, 2, .9]};      // seconds, channels, loudest sample
  let ear = null, sounds = null, bed = null, wanted = false, leader = false, letGo = null, loud = .5, next = 0, crack = 0;
  async function make() {                                                                  // a little at a time, so no picture is late
    const rate = ear.sampleRate, all = {};
    for (const name in KIND) {
      const [len, sides, top] = KIND[name], n = Math.round(len * rate), over = name === 'ice' || name === 'thunder' ? 0 : rate, b = ear.createBuffer(sides, n, rate);
      for (let c = 0; c < sides; c++) {
        await new Promise(go => setTimeout(go, 30));
        const w = new Float32Array(n + over), d = b.getChannelData(c); MAKE[name](rate, w, n + over); let most = 1e-6;
        for (let i = 0; i < n; i++) { const k = i / over; d[i] = i < over ? w[i] * Math.sqrt(k) + w[i + n] * Math.sqrt(1 - k) : w[i]; most = Math.max(most, Math.abs(d[i])); }      // the end runs into the beginning
        for (let i = 0; i < n; i++) d[i] *= top / most;
      }
      all[name] = b;
    }
    return all;
  }
  function wake() {
    ear ||= new AudioContext({latencyHint:'playback'});
    if (!sounds) { sounds = make().then(v => { sounds = v; }, () => {}); return; }
    if (sounds.then) return;
    const out = ear.createGain(), loops = [], b = {out, loops};
    for (const [name, type, hz] of [['wind', 'lowpass', 400], ['water', 'lowpass', 2600], ['rain', 'highpass', 500]]) {
      const l = ear.createBufferSource(), f = ear.createBiquadFilter(), g = ear.createGain(); l.buffer = sounds[name]; l.loop = true; f.type = type; f.frequency.value = hz; g.gain.value = 0;
      l.connect(f).connect(g).connect(out); l.start(0, Math.random() * l.buffer.duration); loops.push(l); b[name] = {f:f.frequency, g:g.gain};
    }
    out.connect(ear.destination); out.gain.value = 0; out.gain.setTargetAtTime(loud, ear.currentTime, .9); bed = b; ear.resume();
  }
  function hush() {
    if (!bed) { ear?.suspend(); return; }                                                  // perhaps still making the sounds
    const b = bed; bed = null;
    b.out.gain.cancelScheduledValues(0); b.out.gain.setTargetAtTime(0, ear.currentTime, .05);
    setTimeout(() => { b.loops.forEach(l => l.stop()); b.out.disconnect(); if (!bed) ear.suspend(); }, 350);
  }
  function play(name, much, side, dull, wait = 0) {
    const l = ear.createBufferSource(), f = ear.createBiquadFilter(), g = ear.createGain(), p = ear.createStereoPanner(); l.buffer = sounds[name]; l.playbackRate.value = .82 + .36 * Math.random(); f.type = 'lowpass'; f.frequency.value = dull; g.gain.value = much; p.pan.value = Math.max(-1, Math.min(1, side));
    l.connect(f).connect(g).connect(p).connect(bed.out); l.onended = () => p.disconnect(); l.start(ear.currentTime + wait);
  }
  return {
    listen(on, volume) {                                                                   // one screen is enough to be heard
      loud = (volume / 100) ** 1.6 * 2.3; on = on && volume > 0; if (bed) bed.out.gain.setTargetAtTime(loud, ear.currentTime, .1);
      if (on === wanted) return;
      wanted = on;
      if (!on) { leader = false; letGo?.(); letGo = null; hush(); return; }
      if (!navigator.locks) { leader = true; return; }
      navigator.locks.request('arkuzo-fjord', () => wanted ? new Promise(done => { leader = true; letGo = done; }) : null).catch(() => { leader = wanted; });
    },
    follow(now, s) {
      if (!leader) return;
      if (!bed) return wake();
      if (now < next && now > next - 1) return;
      next = now + .15;
      const at = ear.currentTime, gust = .5 + .5 * Math.sin(now * .31) * Math.sin(now * .087 + 1), hush = 1 - .45 * Math.min(1, s.snow);      // falling snow swallows sound
      bed.wind.g.setTargetAtTime(.05 + s.wind * (.16 + .34 * gust), at, .6); bed.wind.f.setTargetAtTime(230 + 520 * gust * s.wind, at, .6);
      bed.water.g.setTargetAtTime((.10 + .20 * s.wind) * hush, at, .8); bed.rain.g.setTargetAtTime(.30 * Math.min(1.3, s.rain), at, .8);
      if (now < crack - 90) crack = now; if (now >= crack) { if (crack) play('ice', (.035 + .06 * Math.random()) * hush, Math.random() * 1.4 - .5, 900 + 2200 * Math.random()); crack = now + 14 + 45 * Math.random(); }
    },
    thunder(wait, power, side) { if (leader && bed) play('thunder', .35 + .5 * power, side, 2600 - 700 * wait, wait); }
  };
})();
