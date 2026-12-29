/* The sound of Last Field, all of it made here: wind in dry grass and crickets close by; drums, voices and steel from the valley, very far away. */
const Ear = (() => {
  const MAKE = {
    grass(rate, d, n) { let a = 0, k = 0, to = 0; for (let i = 0; i < n; i++) { const x = Math.random() * 2 - 1; a += (x - a) * .34; if (i % 900 === 0) to = Math.random() ** 2.5; k += (to - k) * .0012; d[i] = (x - a) * (.25 + k); } },      // blades that rub on each other
    wind(rate, d, n) { let a = 0, b = 0, c = 0; for (let i = 0; i < n; i++) { const x = Math.random() * 2 - 1; a += (x - a) * .05; b += (a - b) * .22; c += (b - c) * .010; d[i] = b - c; } },
    crowd(rate, d, n) {                                                                    // hundreds of voices: formants that swell and break, washed out by the distance
      for (let v = 0; v < 46; v++) {
        const len = rate * (.35 + .7 * Math.random()) | 0, from = Math.random() * (n - len) | 0, f = 130 + 190 * Math.random(), up = .85 + .4 * Math.random(), form = 520 + 500 * Math.random(), loud = .3 + Math.random() ** 3; let p = 0, y = 0, z = 0; const r = .985, w = 2 * r * Math.cos(6.2832 * form / rate);
        for (let i = 0; i < len; i++) { const t = i / len; p += f * (1 + (up - 1) * Math.sin(t * 3.14)) / rate; const x = ((p % 1) - .5) * .6 + (Math.random() - .5) * .8, o = x * .03 + w * y - r * r * z; z = y; y = o; d[from + i] += o * loud * Math.sin(3.14 * t) ** 1.5; }
      }
      let a = 0, b = 0; for (let i = 0; i < n; i++) { const x = Math.random() * 2 - 1; a += (x - a) * .09; b += (a - b) * .02; d[i] += (a - b) * .35; }
      for (const s of [.031, .047, .071]) { const k = rate * s | 0; for (let i = k; i < n; i++) d[i] += d[i - k] * .45; }      // the hills answer
    },
    cricket(rate, d, n) { for (let c = 0; c < 3; c++) { const f = 3900 + 420 * c + 90 * Math.random(); let at = Math.random() * rate; while (at < n - rate) { const chirps = 3 + (Math.random() * 3 | 0); for (let k = 0; k < chirps; k++) { const s = at + k * rate * .047 | 0, m = rate * .026 | 0; for (let i = 0; i < m; i++) d[s + i] += Math.sin(6.2832 * f * i / rate) * Math.sin(3.14 * i / m) ** 2 * (.35 + .3 * c); } at += rate * (.45 + 1.3 * Math.random() ** 2); } } },
    drum(rate, d, n) { let a = 0, b = 0; for (let i = 0; i < n; i++) { const t = i / rate, x = Math.random() * 2 - 1; a += (x - a) * .02; b += (a - b) * .05; d[i] = (Math.sin(6.2832 * (58 * t + 1.6 * (1 - Math.exp(-t * 18)))) * Math.exp(-t * 3.4) + .35 * Math.sin(6.2832 * 97 * t) * Math.exp(-t * 7) + b * 5 * Math.exp(-t * 2.2)) * Math.min(1, t / .012) * Math.min(1, (n - i) / rate / .5); } const k = rate * .29 | 0; for (let i = k; i < n; i++) d[i] += d[i - k] * .22; },
    steel(rate, d, n) { for (const [f, a, q] of [[2130, 1, 16], [3370, .7, 20], [4810, .45, 27], [1490, .4, 12]]) for (let i = 0; i < n; i++) { const t = i / rate; d[i] += Math.sin(6.2832 * f * t) * a * Math.exp(-t * q) * Math.min(1, t / .002); } const k = rate * .21 | 0; for (let i = k; i < n; i++) d[i] += d[i - k] * .25; }
  };
  const KIND = {grass:[11, 2, .4], wind:[13, 2, .5], crowd:[17, 2, .5], cricket:[12, 2, .4], drum:[2.6, 1, .8], steel:[1.1, 1, .5]};        // seconds, channels, loudest sample
  let ear = null, sounds = null, bed = null, wanted = false, leader = false, letGo = null, loud = .5;
  async function make() {                                                                  // a little at a time, so no picture is late
    const rate = ear.sampleRate, all = {};
    for (const name in KIND) {
      const [len, sides, top] = KIND[name], n = Math.round(len * rate), over = name === 'drum' || name === 'steel' ? 0 : rate, b = ear.createBuffer(sides, n, rate);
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
    for (const name of ['grass', 'wind', 'crowd', 'cricket']) {
      const l = ear.createBufferSource(), f = ear.createBiquadFilter(), g = ear.createGain(); l.buffer = sounds[name]; l.loop = true; f.type = name === 'grass' || name === 'cricket' ? 'highpass' : 'lowpass'; f.frequency.value = {grass:2200, wind:420, crowd:700, cricket:2500}[name]; g.gain.value = 0;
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
  let next = 0, beats = [];
  function play(name, much, side, dull) {
    const l = ear.createBufferSource(), f = ear.createBiquadFilter(), g = ear.createGain(), p = ear.createStereoPanner(); l.buffer = sounds[name]; l.playbackRate.value = .94 + .12 * Math.random(); f.type = 'lowpass'; f.frequency.value = dull; g.gain.value = much; p.pan.value = side;
    l.connect(f).connect(g).connect(p).connect(bed.out); l.onended = () => p.disconnect(); l.start();
  }
  return {
    listen(on, volume) {                                                                   // one screen is enough to be heard
      loud = (volume / 100) ** 1.6 * 2.3; on = on && volume > 0; if (bed) bed.out.gain.setTargetAtTime(loud, ear.currentTime, .1);
      if (on === wanted) return;
      wanted = on;
      if (!on) { leader = false; letGo?.(); letGo = null; hush(); return; }
      if (!navigator.locks) { leader = true; return; }
      navigator.locks.request('arkuzo-last-field', () => wanted ? new Promise(done => { leader = true; letGo = done; }) : null).catch(() => { leader = wanted; });
    },
    follow(now, wind, battle) {
      if (!leader) return;
      if (!bed) return wake();
      if (now < next && now > next - 1) return;
      next = now + .15;
      const at = ear.currentTime, gust = .5 + .5 * Math.sin(now * .31) * Math.sin(now * .087 + 1), swell = .5 + .5 * Math.sin(now * .19 + 2) * Math.sin(now * .061);
      bed.grass.g.setTargetAtTime(wind * (.05 + .22 * gust), at, .5); bed.wind.g.setTargetAtTime(.05 + wind * (.12 + .26 * gust), at, .6); bed.wind.f.setTargetAtTime(240 + 420 * gust * wind, at, .6);
      bed.cricket.g.setTargetAtTime(.030 * (1 - .8 * gust * Math.min(1, wind)), at, .8); bed.crowd.g.setTargetAtTime(battle ? .07 + .13 * swell : 0, at, .9);
      if (!battle) { beats = []; return; }
      if (!beats.length || beats[0][0] > now + 8) { const from = now + 1.5 + 5 * Math.random(); beats = [0, 1.55, 3.1, 3.87, 4.65, 6.2].map((b, i) => [from + b, i > 2 && i < 5 ? .55 : 1]); }      // slow war drums, then nothing for a while
      if (now >= beats[0][0]) { const [when, much] = beats.shift(); if (now - when < 1) play('drum', .34 * much, -.35, 230); }
      if (Math.random() < .035) play('steel', .012 + .016 * Math.random(), Math.random() - .6, 3800);
    }
  };
})();
