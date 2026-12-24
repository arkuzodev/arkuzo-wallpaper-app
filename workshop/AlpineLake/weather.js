/* Alpine Lake: what the sky is doing. Pure rules first, then the Open-Meteo lookup used by Alpine Lake. */
(() => {
  const DAY = 864e5, HOUR = 36e5, REFRESH = 30 * 6e4, RETRY = 5 * 6e4, KEY = 'arkuzo_alpine_lake_v1';
  // cover: share of sky under cloud. grey: how far cloud takes the direct sun. The rest are strengths of the live effects.
  const SKY = {
    'Clear': {cover:.30, grey:0, rain:0, snow:0, fog:.05, storm:0, wind:.45},
    'Partly cloudy': {cover:.50, grey:.16, rain:0, snow:0, fog:.05, storm:0, wind:.75},
    'Cloudy': {cover:.86, grey:.88, rain:0, snow:0, fog:.16, storm:0, wind:.8},
    'Rain': {cover:.97, grey:1, rain:.85, snow:0, fog:.34, storm:0, wind:1.05},
    'Thunderstorm': {cover:.96, grey:1, rain:1.15, snow:0, fog:.26, storm:1, wind:1.9},
    'Snow': {cover:.93, grey:1, rain:0, snow:.85, fog:.36, storm:0, wind:.6},
    'Fog': {cover:.80, grey:.96, rain:0, snow:0, fog:1, storm:0, wind:.3}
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
  // No place saved yet: a rough one from the connection, as in Alpine Lake.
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
