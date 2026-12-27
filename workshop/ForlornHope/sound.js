/* The sound of Forlorn Hope, all of it made here: surf that follows the waves on the screen, wind, and guns too far away to see. */
const Ear = (() => {
  const MAKE = {
    surf(rate, d, n) { let a = 0, b = 0; for (let i = 0; i < n; i++) { const x = Math.random() * 2 - 1; a += (x - a) * .10; b += (x - b) * .008; d[i] = (a - b) + x * .06; } },             // water that tumbles
    hiss(rate, d, n) { let a = 0, k = 1; for (let i = 0; i < n; i++) { const x = Math.random() * 2 - 1; a += (x - a) * .30; if (i % 64 === 0) k = .6 + .8 * Math.random() ** 3; d[i] = (x - a) * k; } },      // foam that runs up the sand
    wind(rate, d, n) { let a = 0, b = 0, c = 0; for (let i = 0; i < n; i++) { const x = Math.random() * 2 - 1; a += (x - a) * .05; b += (a - b) * .22; c += (b - c) * .010; d[i] = b - c; } },
    boom(rate, d, n) {                                                                     // a gun kilometres away: a soft blow and a long roll
      let a = 0, b = 0; for (let i = 0; i < n; i++) { const t = i / rate, x = Math.random() * 2 - 1; a += (x - a) * (.022 * Math.exp(-t * 1.3) + .004); b += (a - b) * .06;
        d[i] = (Math.sin(6.2832 * (44 * t - 6 * t * t)) * .10 * Math.exp(-t * 6) + b * (Math.exp(-t * 1.05) + .55 * Math.exp(-((t - 1.3) ** 2) * 5) + .3 * Math.exp(-((t - 2.5) ** 2) * 4))) * Math.min(1, t / .05) * Math.min(1, (n - i) / rate / .6); }
    }
  };
  const KIND = {surf:[9, 2, .5], hiss:[7, 2, .4], wind:[11, 2, .5], boom:[4.5, 1, .8]};        // seconds, channels, loudest sample
  let ear = null, sounds = null, bed = null, wanted = false, leader = false, letGo = null, loud = .5;
  async function make() {                                                                  // a little at a time, so no picture is late
    const rate = ear.sampleRate, all = {};
    for (const name in KIND) {
      const [len, sides, top] = KIND[name], n = Math.round(len * rate), over = name === 'boom' ? 0 : rate, b = ear.createBuffer(sides, n, rate);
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
    for (const name of ['surf', 'hiss', 'wind']) {
      const l = ear.createBufferSource(), f = ear.createBiquadFilter(), g = ear.createGain(); l.buffer = sounds[name]; l.loop = true; f.type = name === 'hiss' ? 'highpass' : 'lowpass'; f.frequency.value = name === 'hiss' ? 1400 : 600; g.gain.value = 0;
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
  let next = 0;
  return {
    listen(on, volume) {                                                                   // one screen is enough to be heard
      loud = (volume / 100) ** 1.6 * 1.5; on = on && volume > 0; if (bed) bed.out.gain.setTargetAtTime(loud, ear.currentTime, .1);
      if (on === wanted) return;
      wanted = on;
      if (!on) { leader = false; letGo?.(); letGo = null; hush(); return; }
      if (!navigator.locks) { leader = true; return; }
      navigator.locks.request('arkuzo-forlorn-hope', () => wanted ? new Promise(done => { leader = true; letGo = done; }) : null).catch(() => { leader = wanted; });
    },
    // phase: 0..1 between two waves on the beach, the moment the sheet starts to climb is 0
    follow(now, phase, waves, wind) {
      if (!leader) return;
      if (!bed) return wake();
      if (now < next && now > next - 1) return;
      next = now + .12;
      const at = ear.currentTime, fall = Math.exp(-(((phase + .13) % 1) ** 2) * 28), climb = Math.min(1, phase / .16) * Math.exp(-Math.max(0, phase - .16) * 4.2), far = .5 + .5 * Math.sin(now * .37) * Math.sin(now * .113);
      bed.surf.g.setTargetAtTime((.20 + .13 * far + .62 * fall) * waves, at, .16); bed.surf.f.setTargetAtTime(380 + 1500 * fall + 260 * far, at, .18);
      bed.hiss.g.setTargetAtTime((.018 + .20 * climb) * waves, at, .20); bed.hiss.f.setTargetAtTime(1300 + 2600 * phase, at, .2);
      bed.wind.g.setTargetAtTime(.10 + .42 * wind * (.6 + .4 * Math.sin(now * .23 + 1) * Math.sin(now * .071)), at, .5); bed.wind.f.setTargetAtTime(230 + 520 * wind, at, .5);
    },
    boom(much, side) {
      if (!bed) return;
      const l = ear.createBufferSource(), g = ear.createGain(), p = ear.createStereoPanner(); l.buffer = sounds.boom; l.playbackRate.value = .85 + .25 * Math.random(); g.gain.value = much; p.pan.value = side;
      l.connect(g).connect(p).connect(bed.out); l.onended = () => p.disconnect(); l.start();
    }
  };
})();
