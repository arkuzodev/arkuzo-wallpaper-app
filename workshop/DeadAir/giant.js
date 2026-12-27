/* How he stands, walks and breathes. Metres; x to the right, y up, z away from the eye. Everything is a function of time, so his feet never slide.
   In the model x is his left, y his back, z up. 110 m from the soles to the pipe. */
const Giant = (() => {
  const S = 57.8, SOLE = -.952, STEP = 4.2, SWING = 2.5, HZ = 30;
  // where he waits: x and sole on the painting (2688 x 1512), metres away
  const F = 1826, CX = 1344, HOR = 814;
  const STAGES = [[2333, 862, 1300], [2130, 908, 620], [1962, 940, 400], [1640, 1022, 240], [1530, 1282, 50]].map(([x, y, z]) => ({x:(x - CX) / F * z, y:(HOR - y) / F * z, z}));
  const ground = z => { let i = 1; while (i < STAGES.length - 1 && z < STAGES[i].z) i++; const a = STAGES[i - 1], b = STAGES[i], t = (z - a.z) / (b.z - a.z); return a.y + (b.y - a.y) * Math.max(-1, Math.min(1.25, t)); };
  const J = [[0,.06,.06], [0,.07,.14], [0,.08,.26], [0,.07,.53], [0,.045,.68],
    [.18,.055,.475], [.24,.085,.102], [.305,-.03,-.257], [.312,-.075,-.35], [-.18,.055,.475], [-.24,.085,.102], [-.305,-.03,-.257], [-.312,-.075,-.35],
    [.085,.05,.02], [.12,.045,-.385], [.135,.075,-.88], [.137,-.025,-.935], [-.085,.05,.02], [-.12,.045,-.385], [-.135,.075,-.88], [-.137,-.025,-.935]];
  const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = a => Math.hypot(...a), unit = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const mul = (A, B) => { const m = []; for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) m.push(A[r * 3] * B[c] + A[r * 3 + 1] * B[c + 3] + A[r * 3 + 2] * B[c + 6]); return m; }, app = (A, v) => [dot(A.slice(0, 3), v), dot(A.slice(3, 6), v), dot(A.slice(6, 9), v)];
  const rx = a => { const c = Math.cos(a), s = Math.sin(a); return [1,0,0, 0,c,-s, 0,s,c]; }, ry = a => { const c = Math.cos(a), s = Math.sin(a); return [c,0,s, 0,1,0, -s,0,c]; }, rz = a => { const c = Math.cos(a), s = Math.sin(a); return [c,-s,0, s,c,0, 0,0,1]; };
  const facing = yaw => { const c = Math.cos(yaw), s = Math.sin(yaw); return [c, s, 0, 0, 0, 1, -s, c, 0]; };      // yaw 0: he looks at you; model axes to world axes
  const soft = v => { v = Math.max(0, Math.min(1, v)); return v * v * (3 - 2 * v); }, ramp = (a, b, v) => soft((v - a) / (b - a)), wave = (t, p, o = 0) => Math.sin(t * 6.28318 / p + o);
  const smooth = (a, sec) => { const r = Math.ceil(sec * HZ * 2.6), k = []; let sum = 0; for (let i = -r; i <= r; i++) { const w = Math.exp(-.5 * (i / HZ / sec) ** 2); k.push(w); sum += w; } return a.map((_, i) => { let s = 0; for (let j = -r; j <= r; j++) s += k[j + r] * a[Math.max(0, Math.min(a.length - 1, i + j))]; return s / sum; }); };
  // two frames that must fall together: a bone's direction and the way its front looks
  function along(d0, d1, front) {
    const base = d => { const a = unit(d); return a; }, a = base(d0), b = base(d1), f0 = unit(add([0,-1,0], a, a[1])), f1 = unit(add(front, b, -dot(front, b)));
    const cr = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], s0 = cr(a, f0), s1 = cr(b, f1).map(v => -v), m = [];      // the world is the mirror of the model's axes
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) m.push(b[r] * a[c] + f1[r] * f0[c] + s1[r] * s0[c]);
    return m;
  }
  function plan(long) {
    const walks = [], steps = [], falls = [], rests = [], wails = [], start = STAGES[0], yawOf = (a, b) => Math.atan2(b.x - a.x, a.z - b.z);
    const paths = STAGES.slice(1).map((b, i) => { const a = STAGES[i], d = Math.hypot(b.x - a.x, b.z - a.z); return {a, b, d, n:Math.round(d / 29) + 1, yaw:yawOf(a, b)}; });
    const busy = paths.reduce((s, p) => s + p.n * STEP + 4, 0), free = Math.max(60, long - busy), share = [.22, .19, .19, .20, .20]; let t = 0, first = 1;
    const put = (p, s, side, yaw) => ({x:p.x + Math.sin(yaw) * s + side * Math.cos(yaw) * 6.6, z:p.z - Math.cos(yaw) * s + side * Math.sin(yaw) * 6.6, yaw:yaw + side * .10});
    let feet = {1:put(start, 1, 1, paths[0].yaw), [-1]:put(start, -1, -1, paths[0].yaw)};
    paths.forEach((p, w) => {
      const still = free * share[w]; rests.push({at:t, to:t + still, z:p.a.z, i:w}); wails.push(t + Math.min(still * .42, 60)); t += still;
      const t0 = t, one = p.d / (p.n - 1.5), n = Math.ceil((p.n * STEP + 44) * HZ), raw = {s:[], side:[], a:[]}, mine = [];
      for (let k = 0; k < p.n; k++) {
        const side = k % 2 ? -first : first, to = put(p.a, Math.min(p.d, (k + .5) * one), side, p.yaw), at = t0 + 2.6 + k * STEP;
        const q = {side, t0:at, t1:at + SWING, from:feet[side], to, k}; mine.push(q); steps.push(q); falls.push({t:at + SWING, x:to.x, z:to.z, y:ground(to.z), side}); feet = {...feet, [side]:to};
      }
      if (p.n % 2) first = -first;
      const along1 = f => (f.x - p.a.x) * Math.sin(p.yaw) - (f.z - p.a.z) * Math.cos(p.yaw);
      for (let i = 0; i < n; i++) {                                                            // targets: between his feet, over the foot that carries him
        const now = t0 + i / HZ, l = foot(mine, 1, now), r = foot(mine, -1, now), ls = l ? along1(l) : 0, rs = r ? along1(r) : 0;
        raw.s.push((ls + rs) / 2); raw.a.push((ls - rs) / one * ramp(1, 2.6, i / HZ)); const up = mine.find(q => now > q.t0 - .75 && now < q.t1 - .55); raw.side.push(up ? -up.side * 3.6 : 0);
      }
      const c = {s:smooth(raw.s, .85), side:smooth(raw.side, .55), a:smooth(raw.a, .40)};
      // arms, hands and the pipe hang on him and follow late
      const swing = (drive, period, damp) => { let v = 0, x = drive[0]; const o = 6.283 / period; return drive.map(d => { for (let i = 0; i < 2; i++) { v += (o * o * (d - x) - 2 * damp * o * v) / HZ / 2; x += v / HZ / 2; } return x; }); };
      c.arm = swing(c.a, 6.2, .30); c.fore = swing(c.arm, 3.4, .30); c.hand = swing(c.fore, 2.4, .35).map(v => v / 2.2); c.fore = c.fore.map(v => v / 2.05); c.arm = c.arm.map(v => v / 1.75); c.h = c.s.map(() => 0);
      const hit = Array.from({length:n}, (_, i) => { let v = 0; for (const q of mine) { const d = t0 + i / HZ - q.t1; if (d > 0 && d < 6) v += Math.exp(-d * 1.7) * Math.sin(Math.min(1, d / .28) * 1.57); } return v; });
      c.dip = smooth(hit, .06); c.nod = swing(hit, 1.9, .16); c.tip = swing(c.side.map(v => v / 3.6), 4.6, .28);
      c.go = smooth(Array.from({length:n}, (_, i) => +(i / HZ > 3 && i / HZ < p.n * STEP + .5)), .9);
      t += p.n * STEP + 4; walks.push({...p, t0, t1:t, c, n});
    });
    rests.push({at:t, to:long, z:STAGES.at(-1).z, i:4});
    const p = {long, walks, steps, falls, rests, wails, here:t};
    for (const w of walks) {                                                                   // the hips as high as the longer leg allows
      const every = 3, h = []; for (let i = 0; i < w.n; i += every) h.push(Math.min(...pose(p, Math.min(w.t0 + i / HZ, w.t1 + 6), 0).room));
      const r = Math.round(.45 * HZ / every), low = h.map((_, i) => Math.min(...h.slice(Math.max(0, i - r), i + r + 1))), fine = Array.from({length:w.n}, (_, i) => low[Math.min(low.length - 1, Math.round(i / every))]);
      w.c.h = smooth(fine, .30);
    }
    return p;
  }
  function foot(list, side, t) {
    let q = null; for (const s of list) if (s.side === side && s.t0 <= t) q = s;
    if (!q) { const s = list.find(v => v.side === side); return s ? {...s.from, up:0, u:1, roll:0} : null; }
    const u = Math.min(1, (t - q.t0) / (q.t1 - q.t0)), e = soft(Math.min(1, u * 1.06)), k = u >= 1 ? 1 : e;
    return {x:q.from.x + (q.to.x - q.from.x) * k, z:q.from.z + (q.to.z - q.from.z) * k, yaw:q.from.yaw + (q.to.yaw - q.from.yaw) * k, up:u >= 1 ? 0 : 11 * Math.pow(Math.sin(Math.PI * Math.pow(u, .82)), 1.15) * ramp(0, .3, u), u, since:t - q.t1};
  }
  const read = (c, name, i) => { const a = c[name], j = Math.max(0, Math.min(a.length - 1.001, i)), k = Math.floor(j); return a[k] + (a[k + 1] - a[k]) * (j - k); };
  const out = new Float32Array(21 * 12);
  function pose(p, t, blow) {
    let w = p.walks[0], i = 0; for (const v of p.walks) if (t >= v.t0) w = v; i = (t - w.t0) * HZ;
    const c = w.c, g = n => t < w.t0 ? (n === 's' || n === 'h' ? read(c, n, 0) : 0) : read(c, n, i), go = g('go'), rest = 1 - go, next = p.walks[p.walks.indexOf(w) + 1];
    const h = g('h') + (next ? (next.c.h[0] - g('h')) * ramp(next.t0 - 6, next.t0 - .1, t) : 0);                 // already as high as the next walk begins
    const mine = p.steps, L = foot(mine, 1, t), R = foot(mine, -1, t), yaw = w.yaw + (next ? (next.yaw - w.yaw) * ramp(next.t0 - 7, next.t0 - .2, t) : 0);
    const down = ramp(p.here + 9, p.here + 26, t), s = g('s'), sway = g('side') + rest * 1.0 * wave(t, 17), breath = wave(t, 8.5) * (.6 + .4 * rest);
    const root = {x:w.a.x + Math.sin(w.yaw) * s + Math.cos(yaw) * sway, z:w.a.z - Math.cos(w.yaw) * s + Math.sin(yaw) * sway}, floor = (ground(L.z) + ground(R.z)) / 2;
    const room = [], miss = [], M = [], at = [], base = facing(yaw), a = g('a'), arm = g('arm'), tip = g('tip');
    const set = (b, rot, pos) => { M[b] = rot; at[b] = pos; }, tie = (b, par, local) => { const rot = mul(M[par], local); set(b, rot, add(at[par], app(M[par], add(J[b], J[par], -1)), S)); };
    const hips = [root.x, floor + .9715 * S + h - g('dip') * 1.5 - .15 + breath * .10 - down * 8.5, root.z];
    set(0, mul(base, mul(rz(-a * .10), mul(ry(-tip * .045), rx(.05 * go + .20 * down)))), hips);
    tie(1, 0, mul(rx(.05 + .05 * go + .16 * down + g('dip') * .018), mul(ry(tip * .05), rz(a * .06))));
    tie(2, 1, mul(rx(.03 + .02 * go + .16 * down - breath * .012 - blow * .07), mul(ry(tip * .035), rz(a * .09))));
    const look = rest * (.22 * wave(t, 47) + .13 * wave(t, 29, 2)) + go * tip * .05, shiver = blow * (wave(t, .23) * .0035 + wave(t, .151) * .0025);
    tie(3, 2, mul(rx(-.05 - .04 * go - .10 * down - .11 * blow + g('nod') * .020), mul(rz(look * .5), ry(-tip * .05 + .03 * wave(t, 21)))));
    tie(4, 3, mul(rx(-.03 + g('nod') * .036 - .07 * blow + shiver), mul(rz(look * .8 - yaw * .55), ry(-tip * .04 + .06 * rest * wave(t, 33, 1) + shiver))));
    for (const [b, d] of [[5, 1], [9, -1]]) {
      const f = -d * arm, reach = down * (d > 0 ? 1 : .3), loose = rest * wave(t, 13, d) * .02;
      tie(b, 2, mul(ry(d * (.10 - .02 * go)), rx(-f * .20 - .05 - reach * .62 + loose - .12 * down)));                                   // shoulder
      tie(b + 1, b, mul(rx(-.10 - .10 * go - Math.max(0, -d * g('fore')) * .20 + reach * .22 - loose), ry(d * .05)));
      tie(b + 2, b + 1, mul(rx(d * g('hand') * .10 + .05 + reach * .10), ry(-d * .06)));
      tie(b + 3, b + 2, rx(-.16 - .10 * wave(t, 11, d * 2) * (.4 + reach) - reach * .10));
    }
    for (const [b, f] of [[13, L], [17, R]]) {
      const F0 = facing(f.yaw), u = f.u, off = u < 1 ? ramp(0, .10, u) * (1 - ramp(.22, .62, u)) * .62 - ramp(.5, .8, u) * (1 - ramp(.86, 1, u)) * .16 : 0;      // heel up behind him, toes up before he puts it down
      const sole = [f.x, ground(f.z) + f.up, f.z], ball = [J[b + 3][0], J[b + 3][1], SOLE], rot = mul(F0, rx(off)), ankle0 = J[b + 2];
      const pivot = add(sole, app(F0, [0, ball[1], 0]), S), ankle = add(pivot, app(rot, add(ankle0, ball, -1)), S);
      const hip = add(at[0], app(M[0], add(J[b], J[0], -1)), S), d0 = add(J[b + 1], J[b], -1), d1 = add(J[b + 2], J[b + 1], -1), l0 = len(d0) * S, l1 = len(d1) * S, way = add(ankle, hip, -1), D = Math.min(len(way), (l0 + l1) * .9995), n = unit(way);
      const front = unit(add(app(facing((yaw + f.yaw) / 2), [0,-1,0]), n, 0)), pole = unit(add(front, n, -dot(front, n))), ca = Math.max(-1, Math.min(1, (l0 * l0 + D * D - l1 * l1) / (2 * l0 * D))), sa = Math.sqrt(1 - ca * ca);
      const v0 = add(n.map(v => v * ca), pole, sa), knee = add(hip, v0, l0), v1 = unit(add(ankle, knee, -1));
      miss.push(Math.max(0, len(way) - l0 - l1)); room.push(Math.sqrt(Math.max(1, (.990 * (l0 + l1)) ** 2 - way[0] ** 2 - way[2] ** 2)) + way[1]); set(b, along(d0, v0, front), hip); set(b + 1, along(d1, v1, front), knee); set(b + 2, rot, add(knee, v1, l1)); 
      M[b + 3] = mul(rot, rx(-Math.max(0, off) * .85)); at[b + 3] = add(at[b + 2], app(rot, add(J[b + 3], J[b + 2], -1)), S);
    }
    for (let b = 0; b < 21; b++) for (let r = 0; r < 3; r++) { const m = M[b], o = b * 12 + r * 4; out[o] = m[r * 3] * S; out[o + 1] = m[r * 3 + 1] * S; out[o + 2] = m[r * 3 + 2] * S; out[o + 3] = at[b][r] - S * (m[r * 3] * J[b][0] + m[r * 3 + 1] * J[b][1] + m[r * 3 + 2] * J[b][2]); }
    return {room, miss, bones:out, feet:[L, R], z:root.z, x:root.x, head:at[4], go, floor, down};
  }
  return {plan, pose, ground, STAGES, F, CX, HOR, J, S};
})();
if (typeof module !== 'undefined') module.exports = Giant;
