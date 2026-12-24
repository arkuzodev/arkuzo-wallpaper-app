/* Live Weather: what the sky is doing. Pure rules first, then the Open-Meteo lookup used by Live Weather. */
(() => {
  const DAY = 864e5, HOUR = 36e5, REFRESH = 30 * 6e4, RETRY = 5 * 6e4, KEY = 'arkuzo_live_weather_v3';
  // cover: how closed the sea of clouds is. top, relief, tower: its height in metres. deck: the dark layer above.
  // grey: how far cloud takes the direct sun. The rest are strengths of the live effects.
  const SKY = {
    'Clear': {cover:.40, top:620, relief:620, tower:500, deck:0, grey:0, rain:0, snow:0, fog:.04, storm:0, wind:.5},
    'Partly cloudy': {cover:.62, top:760, relief:800, tower:1300, deck:.12, grey:.08, rain:0, snow:0, fog:.08, storm:0, wind:.8},
    'Cloudy': {cover:.95, top:1050, relief:760, tower:900, deck:.62, grey:.62, rain:0, snow:0, fog:.16, storm:0, wind:.8},
    'Rain': {cover:.98, top:760, relief:900, tower:1100, deck:.95, grey:.90, rain:.85, snow:0, fog:.32, storm:0, wind:1.05},
    'Thunderstorm': {cover:.94, top:640, relief:1050, tower:2100, deck:.86, grey:.94, rain:1.1, snow:0, fog:.24, storm:1, wind:1.8},
    'Snow': {cover:1, top:1120, relief:720, tower:700, deck:.72, grey:.72, rain:0, snow:.85, fog:.34, storm:0, wind:.6},
    'Fog': {cover:1, top:1600, relief:560, tower:420, deck:.30, grey:.72, rain:0, snow:0, fog:1, storm:0, wind:.35}
  };
  function fromCode(code) {
    const amount = (name, k) => ({...SKY[name], [name.toLowerCase()]: k});
    if (code >= 95) return SKY.Thunderstorm;
    if (code === 85 || code === 86) return amount('Snow', code === 85 ? .6 : 1.1);
    if (code >= 80) return amount('Rain', [.55, .85, 1.2][Math.min(2, code - 80)]);
    if (code >= 71) return amount('Snow', code >= 75 && code < 77 ? 1.1 : code === 73 ? .8 : .5);
    if (code >= 61) return amount('Rain', code >= 65 && code < 66 ? 1.15 : code === 63 ? .8 : .55);
    if (code >= 51) return amount('Rain', .32);
    if (code === 45 || code === 48) return SKY.Fog;
    return code >= 3 ? SKY.Cloudy : code >= 1 ? SKY['Partly cloudy'] : SKY.Clear;
  }
  // Share of each light at this moment; follows the real sunrise and sunset when they are known.
  function light(now, rise, set) {
    const out = {morning:0, midday:0, evening:0, night:0}, midnight = new Date(now).setHours(0, 0, 0, 0);
    if (!(set > rise)) { rise = midnight + 7 * HOUR; set = midnight + 19 * HOUR; }
    // Yesterday's answer is still good enough: keep the time of day, move it to today.
    const today = v => midnight + (((v - midnight) % DAY) + DAY) % DAY;
    rise = today(rise); set = today(set);
    if (set <= rise) set += DAY;
    if (now < rise - 12 * HOUR) now += DAY;
    const d = set - rise;
    const keys = [[rise - .8 * HOUR, 'night'], [rise + .15 * HOUR, 'morning'], [rise + d * .24, 'morning'], [rise + d * .42, 'midday'],
      [set - d * .30, 'midday'], [set - d * .10, 'evening'], [set + .1 * HOUR, 'evening'], [set + .9 * HOUR, 'night']];
    if (now <= keys[0][0] || now >= keys[7][0]) { out.night = 1; return out; }
    const i = keys.findIndex(k => now < k[0]), [a, from] = keys[i - 1], [b, to] = keys[i], k = (now - a) / (b - a);
    out[from] += 1 - k; out[to] += k;
    return out;
  }
  window.Sky = {SKY, fromCode, light};

  let place = '', shared = '', data = null, timer = 0, active = false, busy = null, onChange = () => {};
  const valid = d => d && Number.isFinite(d.code) && Number.isFinite(d.ts);
  function chosen() {
    for (const raw of [place, shared]) try {
      const o = JSON.parse(raw);
      if (Number.isFinite(o.lat) && Number.isFinite(o.lon)) return {lat:o.lat, lon:o.lon};
    } catch (e) {}
    return null;
  }
  const near = (d, spot) => !spot || Math.abs(d.lat - spot.lat) < .05 && Math.abs(d.lon - spot.lon) < .05;
  try { const old = JSON.parse(localStorage.getItem(KEY)); if (valid(old)) data = old; } catch (e) {}

  async function json(url, signal) {
    const r = await fetch(url, {signal});
    if (!r.ok) throw Error(r.status);
    return r.json();
  }
  // No place saved yet: a rough one from the connection, as in Live Weather.
  async function guess(signal) {
    for (const url of ['https://ipwho.is/', 'https://get.geojs.io/v1/ip/geo.json']) try {
      const o = await json(url, signal), lat = Number(o.latitude), lon = Number(o.longitude);
      if (o.latitude != null && Number.isFinite(lat) && Number.isFinite(lon)) return {lat, lon};
    } catch (e) { if (signal.aborted) throw e; }
    throw Error('No location');
  }
  async function update() {
    clearTimeout(timer); timer = 0;
    if (busy) busy.abort();
    if (!active) return;
    const spot = chosen(), age = data && near(data, spot) ? Date.now() - data.ts : Infinity;
    if (age >= 0 && age < REFRESH) { timer = setTimeout(update, REFRESH - age); return; }
    const job = busy = new AbortController(), limit = setTimeout(() => job.abort(), 15000);
    let wait = REFRESH;
    try {
      const at = spot || await guess(job.signal);
      const d = await json(`https://api.open-meteo.com/v1/forecast?latitude=${at.lat}&longitude=${at.lon}&current=weather_code,cloud_cover,wind_speed_10m&daily=sunrise,sunset&timezone=auto&timeformat=unixtime`, job.signal);
      const next = {ts:Date.now(), lat:at.lat, lon:at.lon, code:d.current.weather_code, cover:d.current.cloud_cover, wind:d.current.wind_speed_10m, rise:d.daily.sunrise[0] * 1000, set:d.daily.sunset[0] * 1000};
      if (!valid(next)) throw Error('Unexpected weather answer');
      data = next;
      try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) {}
      onChange();
    } catch (e) { wait = RETRY; }
    clearTimeout(limit);
    if (busy !== job) return;           // a newer request took over
    busy = null;
    if (active) timer = setTimeout(update, wait);
  }
  Object.assign(Sky, {
    now: () => data && near(data, chosen()) ? data : null,
    listen(fn) { onChange = fn; },
    place(raw, fromApp) { raw = String(raw || ''); if ((fromApp ? shared : place) === raw) return; if (fromApp) shared = raw; else place = raw; onChange(); update(); },
    run(on) { if (on === active) return; active = on; update(); }
  });
})();
