"""Fjord: the northern lights, the weather and the time can be changed (also while paused), sound is off until asked for, nothing is drawn while paused, no flash stays on the screen, and a missing picture leaves the still image."""
import functools, http.server, io, json, sys, threading, time
from pathlib import Path
import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1] / 'workshop/Fjord'
bad = []
host = """
window.on = {}; window.draws = 0; window.ears = []; window.strike = 0;
window.octos = {UserOptions: class { on(n, f) { on[n] = f; } }};
window.arkuzo = {onPause: f => on.pause = f, onIdle: f => on.idle = f};
const G = WebGL2RenderingContext.prototype, draw = G.drawArrays, where = G.getUniformLocation, four = G.uniform4f;
G.drawArrays = function (...a) { draws++; return draw.apply(this, a); };
G.getUniformLocation = function (p, n) { const l = where.call(this, p, n); if (l) l.n = n; return l; };
G.uniform4f = function (l, ...a) { if (l && l.n === 'bolt') { strike = a[3]; window.peak = Math.max(window.peak || 0, a[3]); } return four.call(this, l, ...a); };
const Ear0 = AudioContext; window.AudioContext = class extends Ear0 { constructor(...a) { super(...a); ears.push(this); } };
const link = AudioNode.prototype.connect; AudioNode.prototype.connect = function (to, ...a) { if (to instanceof AudioDestinationNode) { window.meter = new AnalyserNode(this.context, {fftSize: 32768}); link.call(this, meter); } return link.call(this, to, ...a); };
window.loud = () => { const d = new Float32Array(32768); meter.getFloatTimeDomainData(d); return Math.sqrt(d.reduce((s, v) => s + v * v, 0) / d.length); };
"""


def check(name, ok, info=''):
    print('ok  ' if ok else 'FAIL', name, info, flush=True)
    if not ok: bad.append(name)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


class Server(http.server.ThreadingHTTPServer): request_queue_size = 128


server = Server(('127.0.0.1', 0), functools.partial(Quiet, directory=str(root)))
threading.Thread(target=server.serve_forever, daemon=True).start()
url = f'http://127.0.0.1:{server.server_port}/index.html'
shown = "getComputedStyle(document.querySelector('canvas')).visibility"
picture = lambda p: np.asarray(Image.open(io.BytesIO(p.screenshot())).convert('RGB'), float)
green = lambda m: float((m[..., 1] - np.maximum(m[..., 0], m[..., 2])).clip(0).mean())

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='msedge', args=['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--mute-audio'])

    def page(block=None, sky=None, start=None):
        p = browser.new_page(viewport=dict(width=960, height=540)); p.errors = []; p.asked = []
        def answer(route):                                                            # never the real services
            u = route.request.url; p.asked.append(u)
            if sky is None: route.abort()
            elif 'open-meteo' in u: route.fulfill(json=dict(current=dict(weather_code=sky[0], cloud_cover=50, wind_speed_10m=8), daily=dict(sunrise=[sky[1]], sunset=[sky[2]])))
            else: route.fulfill(json=dict(latitude=60.1, longitude=6.5))
        p.route(lambda u: '127.0.0.1' not in u, answer)
        if start: p.route('**/scene.js*', lambda q: q.fulfill(content_type='text/javascript', body=(root / 'scene.js').read_text(encoding='utf-8').replace('time = 40', f'time = {start}')))
        p.on('pageerror', lambda e: p.errors.append(str(e))); p.on('console', lambda m: p.errors.append(m.text[:300]) if m.type == 'error' and 'Failed to load' not in m.text and not block else None); p.add_init_script(host)
        if block: p.route(block, lambda r: r.abort())
        p.goto(url); return p
    choose = lambda p, i, v: p.evaluate('([id, value]) => on.change({id, value})', [i, v])

    def look(p, **o):
        for k, v in o.items(): choose(p, k, v)
        p.wait_for_timeout(150); return picture(p)

    p = page(); p.wait_for_function(shown + "==='visible'", timeout=20000); choose(p, 'time', 'Night'); choose(p, 'weather', 'Clear'); p.wait_for_timeout(400)
    check('no sound without asking for it', p.evaluate('ears.length') == 0)
    p.evaluate('on.pause(true)'); p.wait_for_timeout(300); n = p.evaluate('draws'); p.wait_for_timeout(700); check('nothing is drawn while paused', p.evaluate('draws') == n)
    # everything below is changed while paused
    sky, lake, snow = np.s_[0:190, 180:860], np.s_[330:470, 330:800], np.s_[500:535, 40:140]
    on = look(p, aurora=True); off = look(p, aurora=False)
    for name, part in (('sky', sky), ('water', lake)): check(f'northern lights leave the {name} when switched off', float((on[part] - off[part])[..., 1].mean()) > 2 and green(off[part]) < .15, (round(green(on[part]), 2), round(green(off[part]), 2)))
    check('  the land keeps its place', abs(on[snow] - off[snow]).mean() < 8, round(abs(on[snow] - off[snow]).mean(), 2))
    weak, strong = look(p, aurora=True, strength=40), look(p, strength=150); check('their strength can be set', green(weak[sky]) * 1.8 < green(strong[sky]), (round(green(weak[sky]), 2), round(green(strong[sky]), 2))); choose(p, 'strength', 100)
    for w in ('Partly Cloudy', 'Cloudy', 'Rain', 'Snowfall', 'Thunderstorm'):
        a, b = look(p, weather=w, aurora=True), look(p, aurora=False); more = float((a - b)[sky][..., 1].mean()); check(f'  still there: {w}', more > 1.5, round(more, 2))
    choose(p, 'aurora', True)
    day = look(p, time='Midday', weather='Clear'); check('none by day', green(day[sky]) < .15, round(green(day[sky]), 2))
    times = [look(p, time=t) for t in ('Morning', 'Midday', 'Evening', 'Night')]; least = min(abs(a - b).mean() for i, a in enumerate(times) for b in times[:i]); check('four different times of day', least > 5, round(least, 1))
    kinds = [look(p, time='Midday', weather=w) for w in ('Clear', 'Partly Cloudy', 'Cloudy', 'Rain', 'Thunderstorm', 'Snowfall', 'Fog')]; least = min(abs(a - b).mean() for i, a in enumerate(kinds) for b in kinds[:i]); check('seven different weathers', least > 2, round(least, 1))
    p.evaluate("for (const [id, value] of [['fps', 'x'], ['weather', 'Frogs'], ['time', 7], ['weather', 'constructor'], ['intensity', null], ['strength', 1e9], ['volume', -5], ['aurora', 'maybe'], ['constructor', 1], ['location', {}], ['nonsense', 1]]) on.change({id, value})"); p.evaluate('on.pause(false)'); p.wait_for_timeout(400)
    check('strange option values are harmless', not p.errors, p.errors)
    choose(p, 'weather', 'Thunderstorm'); choose(p, 'time', 'Night'); choose(p, 'volume', 50); choose(p, 'sound', True); p.evaluate('peak = 0'); p.wait_for_function('strike > .3', timeout=30000, polling=20); p.evaluate('on.pause(true)'); p.wait_for_timeout(200)
    check('pausing in a flash of lightning ends it', p.evaluate('strike') == 0)
    p.evaluate('on.pause(false)'); p.wait_for_function('window.meter', timeout=15000); p.wait_for_timeout(2500); half = p.evaluate('loud()'); check('switched on, it is heard', half > .003, round(half, 4))
    p.evaluate('on.pause(true)'); p.wait_for_timeout(900); check('pausing puts the sound to sleep', p.evaluate('ears[0].state') == 'suspended')
    p.evaluate('on.pause(false)'); p.wait_for_timeout(1500); check('  and it comes back', p.evaluate('ears[0].state') == 'running')
    choose(p, 'sound', False); p.wait_for_timeout(900); check('switched off, it is silent', p.evaluate('ears[0].state') == 'suspended' and not p.errors, p.errors); p.close()
    # changed while running: at once; and a pause finishes what has begun
    p = page(); p.wait_for_function(shown + "==='visible'", timeout=20000); choose(p, 'time', 'Night'); choose(p, 'weather', 'Clear'); p.wait_for_timeout(1500)
    lit = green(picture(p)[sky]); choose(p, 'aurora', False); p.wait_for_timeout(450); check('the switch works at once', lit > 1 and green(picture(p)[sky]) < .15, (round(lit, 2), round(green(picture(p)[sky]), 2)))
    choose(p, 'aurora', True); p.wait_for_timeout(1200); choose(p, 'aurora', False); p.evaluate('on.pause(true)'); p.wait_for_timeout(200); check('pausing finishes a change', green(picture(p)[sky]) < .15); p.close()
    # Auto (Live) and Automatic, as it is when nobody has touched a setting
    now = time.time(); day, night = (now - 4 * 3600, now + 4 * 3600), (now - 12 * 3600, now - 4 * 3600)
    ready = lambda p: (p.wait_for_function(shown + "==='visible'", timeout=20000), p.wait_for_timeout(1200), p.evaluate('on.pause(true)'), p.wait_for_timeout(200))
    p = page(); ready(p); names = ('Clear', 'Partly Cloudy', 'Cloudy', 'Rain', 'Thunderstorm', 'Snowfall', 'Fog'); by_hand = {(w, k): look(p, time=k, weather=w) for w in names for k in ('Midday', 'Night')}; check('without an answer it still shows a picture', not p.errors and picture(p).std() > 10, p.errors); p.close()
    for code, want in ((0, 'Clear'), (2, 'Partly Cloudy'), (3, 'Cloudy'), (63, 'Rain'), (95, 'Thunderstorm'), (73, 'Snowfall'), (45, 'Fog')):
        for part, (rise, down) in (('Midday', day), ('Night', night)):
            p = page(sky=(code, rise, down)); ready(p); m = picture(p); best = min(by_hand, key=lambda k: abs(by_hand[k] - m).mean()); check(f'automatic: weather code {code} by {part.lower()}', best == (want, part) and not p.errors, best); p.close()
    p = page(sky=(0, *night)); p.wait_for_function(shown + "==='visible'"); p.evaluate("on.change({id:'location', value:JSON.stringify({lat:59.9, lon:10.7})})"); p.wait_for_timeout(600); check('a chosen place is asked for', any('latitude=59.9&longitude=10.7' in u for u in p.asked), p.asked[-1:]); p.close()
    # after hours: flakes and drops must not fall into rows
    rows = {}
    for w in ('Snowfall', 'Rain'):
        for start in (None, 9000):
            p = page(start=start); p.wait_for_function(shown + "==='visible'"); p.evaluate('on.pause(true)'); a = look(p, time='Midday', weather=w)[10:200, 200:800].mean(-1); a = a - a.mean(0).mean(); c = a.mean(0); c = c - np.convolve(c, np.ones(31) / 31, 'same'); rows[w, start] = float(c[20:-20].std()); p.close()
        check(f'{w} after hours is as loose as at the start', rows[w, 9000] < 1.5 * rows[w, None], (round(rows[w, None], 2), round(rows[w, 9000], 2)))
    p = page('**/night.webp*'); p.wait_for_timeout(2500); check('a missing picture leaves the still image', p.evaluate(shown) == 'hidden' and 'image.webp' in p.evaluate("getComputedStyle(document.body).backgroundImage")); p.close()
    browser.close()
sys.exit(f'{len(bad)} failed: {bad}' if bad else 0)
