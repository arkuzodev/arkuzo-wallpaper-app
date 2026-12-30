"""The landscapes that share the weather engine: every option works (also while paused), live weather is followed, sound is off until asked for, nothing is drawn while paused, no flash stays on the screen, the clock may run over, and a missing picture leaves the still image.
python tests/landscapes.py [theme ...]; needs Edge and playwright"""
import functools, http.server, io, json, sys, threading, time
from pathlib import Path
import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parents[1]
ROOT = HERE / 'workshop' if (HERE / 'workshop').exists() else HERE.parent
FOLDER = lambda n: ROOT / n if ROOT.name == 'workshop' else ROOT / n / 'theme'
THEMES = ('Fjord', 'LongGrass', 'BlackFalls', 'PineHollow')
SKY = {'Fjord': np.s_[0:190, 180:860], 'BlackFalls': np.s_[0:130, 260:860]}      # where the northern lights are, at 960 x 540
bad = []
host = """
window.on = {}; window.draws = 0; window.ears = []; window.strike = 0;
window.octos = {UserOptions: class { on(n, f) { on[n] = f; } }};
window.arkuzo = {onPause: f => on.pause = f, onIdle: f => on.idle = f};
const G = WebGL2RenderingContext.prototype, draw = G.drawArrays, where = G.getUniformLocation, four = G.uniform4f;
G.drawArrays = function (...a) { draws++; return draw.apply(this, a); };
G.getUniformLocation = function (p, n) { const l = where.call(this, p, n); if (l) l.n = n; return l; };
G.uniform4f = function (l, ...a) { if (l && l.n === 'bolt') strike = a[3]; return four.call(this, l, ...a); };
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


server = Server(('127.0.0.1', 0), functools.partial(Quiet, directory=str(ROOT)))
threading.Thread(target=server.serve_forever, daemon=True).start()
shown = "getComputedStyle(document.querySelector('canvas')).visibility"
picture = lambda p: np.asarray(Image.open(io.BytesIO(p.screenshot())).convert('RGB'), float)
green = lambda m: float((m[..., 1] - np.maximum(m[..., 0], m[..., 2])).clip(0).mean())
choose = lambda p, i, v: p.evaluate('([id, value]) => on.change({id, value})', [i, v])


def look(p, **o):
    for k, v in o.items(): choose(p, k, v)
    p.wait_for_timeout(150); return picture(p)


def test(browser, name):
    print('---', name); root = FOLDER(name); options = json.loads((root / 'octos.json').read_text(encoding='utf-8'))['options']; url = f'http://127.0.0.1:{server.server_port}/{root.relative_to(ROOT).as_posix()}/index.html'

    def page(block=None, sky=None, clock=False):
        p = browser.new_page(viewport=dict(width=960, height=540)); p.errors = []; p.asked = []
        def answer(route):                                                            # never the real services
            u = route.request.url; p.asked.append(u)
            if sky is None: route.abort()
            elif 'open-meteo' in u: route.fulfill(json=dict(current=dict(weather_code=sky[0], cloud_cover=50, wind_speed_10m=8), daily=dict(sunrise=[sky[1]], sunset=[sky[2]])))
            else: route.fulfill(json=dict(latitude=60.1, longitude=6.5))
        p.route(lambda u: '127.0.0.1' not in u, answer)
        if clock: p.route('**/engine.js*', lambda q: q.fulfill(content_type='text/javascript', body=(root / 'engine.js').read_text(encoding='utf-8').replace('let ready = false', 'window.clock = v => { time = v; }; let ready = false', 1)))
        p.on('pageerror', lambda e: p.errors.append(str(e))); p.on('console', lambda m: p.errors.append(m.text[:300]) if m.type == 'error' and 'Failed to load' not in m.text and not block else None); p.add_init_script(host)
        if block: p.route(block, lambda r: r.abort())
        p.goto(url, wait_until='domcontentloaded'); return p

    p = page(); p.wait_for_function(shown + "==='visible'", timeout=20000); choose(p, 'time', 'Night'); choose(p, 'weather', 'Clear'); p.wait_for_timeout(400)
    check('no sound without asking for it', p.evaluate('ears.length') == 0)
    p.evaluate('on.pause(true)'); p.wait_for_timeout(300); n = p.evaluate('draws'); p.wait_for_timeout(700); check('nothing is drawn while paused', p.evaluate('draws') == n)
    # everything below is changed while paused
    if name in SKY:
        sky = SKY[name]; on, off = look(p, aurora=True), look(p, aurora=False); check('northern lights leave the sky when switched off', float((on[sky] - off[sky])[..., 1].mean()) > 2 and green(off[sky]) < .25, (round(green(on[sky]), 2), round(green(off[sky]), 2)))
        weak, strong = look(p, aurora=True, strength=40), look(p, strength=150); check('their strength can be set', green(weak[sky]) * 1.8 < green(strong[sky])); choose(p, 'strength', 100)
        for w in ('Partly Cloudy', 'Cloudy', 'Rain', 'Snowfall', 'Thunderstorm'): a, b = look(p, weather=w, aurora=True), look(p, aurora=False); check(f'  still there: {w}', float((a - b)[sky][..., 1].mean()) > 1.2, round(float((a - b)[sky][..., 1].mean()), 2))
        day = [look(p, time='Midday', weather='Clear', aurora=v) for v in (False, True)]; check('none by day', abs(day[0] - day[1]).mean() < .3); choose(p, 'time', 'Night')
    for o in ('lamps', 'smoke'):
        if o in options: a, b = look(p, **{o: False}), look(p, **{o: True}); d = abs(a - b).max(2); y, x = np.where(d > 12); check(f'the switch "{o}" changes the cabin and its yard only', len(x) > 40 and x.min() > 420 and x.max() < 830 and y.min() > 90, (len(x), x.min(), x.max(), y.min()))
    if 'breeze' in options: a, b = look(p, breeze=30, weather='Partly Cloudy', time='Midday'), look(p, breeze=150); check('the wind in the grass can be set', abs(a - b)[230:].mean() > 3 and abs(a - b)[:150].mean() < .5); choose(p, 'breeze', 100)
    times = [look(p, time=t, weather='Clear') for t in ('Morning', 'Midday', 'Evening', 'Night')]; least = min(abs(a - b).mean() for i, a in enumerate(times) for b in times[:i]); check('four different times of day', least > 5, round(least, 1))
    kinds = [look(p, time='Midday', weather=w) for w in ('Clear', 'Partly Cloudy', 'Cloudy', 'Rain', 'Thunderstorm', 'Snowfall', 'Fog')]; least = min(abs(a - b).mean() for i, a in enumerate(kinds) for b in kinds[:i]); check('seven different weathers', least > 2, round(least, 1))
    p.evaluate("for (const [id, value] of [['fps', 'x'], ['weather', 'Frogs'], ['time', 7], ['weather', 'constructor'], ['intensity', null], ['strength', 1e9], ['breeze', -1e9], ['volume', -5], ['aurora', 'maybe'], ['lamps', {}], ['constructor', 1], ['location', {}], ['nonsense', 1]]) on.change({id, value})"); p.evaluate('on.pause(false)'); p.wait_for_timeout(400)
    check('strange option values are harmless', not p.errors, p.errors)
    choose(p, 'weather', 'Thunderstorm'); choose(p, 'time', 'Night'); choose(p, 'volume', 50); choose(p, 'sound', True); p.wait_for_function('strike > .3', timeout=30000, polling=20); p.evaluate('on.pause(true)'); p.wait_for_timeout(200)
    check('pausing in a flash of lightning ends it', p.evaluate('strike') == 0)
    p.evaluate('on.pause(false)'); p.wait_for_function('window.meter', timeout=20000); p.wait_for_timeout(2500); half = p.evaluate('loud()'); check('switched on, it is heard', .003 < half < .5, round(half, 4))
    p.evaluate('on.pause(true)'); p.wait_for_timeout(900); check('pausing puts the sound to sleep', p.evaluate('ears[0].state') == 'suspended')
    p.evaluate('on.pause(false)'); p.wait_for_timeout(1500); check('  and it comes back', p.evaluate('ears[0].state') == 'running')
    choose(p, 'weather', 'Clear'); p.wait_for_timeout(2500); soft = p.evaluate('loud()'); check('a quiet clear night is still heard', soft > .0008, round(soft, 4))
    choose(p, 'sound', False); p.wait_for_timeout(900); check('switched off, it is silent', p.evaluate('ears[0].state') == 'suspended' and not p.errors, p.errors)
    # changed while running: at once; and a pause finishes what has begun
    choose(p, 'time', 'Midday'); p.wait_for_timeout(700); day = picture(p); choose(p, 'time', 'Night'); p.wait_for_timeout(450); night = picture(p); check('a switch works at once', abs(day - night).mean() > 15)
    choose(p, 'time', 'Midday'); p.evaluate('on.pause(true)'); p.wait_for_timeout(200); check('pausing finishes a change', abs(picture(p) - day).mean() < 9, round(abs(picture(p) - day).mean(), 1)); p.close()
    # Auto (Live) and Automatic, as it is when nobody has touched a setting
    now = time.time(); day, night = (now - 4 * 3600, now + 4 * 3600), (now - 12 * 3600, now - 4 * 3600)
    ready = lambda p: (p.wait_for_function(shown + "==='visible'", timeout=20000), p.wait_for_timeout(700), p.evaluate('on.pause(true)'), p.wait_for_timeout(200))
    p = page(); ready(p); names = ('Clear', 'Partly Cloudy', 'Cloudy', 'Rain', 'Thunderstorm', 'Snowfall', 'Fog'); by_hand = {(w, k): look(p, time=k, weather=w) for w in names for k in ('Midday', 'Night')}; check('without an answer it still shows a picture', not p.errors and picture(p).std() > 10, p.errors); p.close()
    for code, want, part in ((0, 'Clear', 'Midday'), (2, 'Partly Cloudy', 'Night'), (3, 'Cloudy', 'Midday'), (63, 'Rain', 'Night'), (95, 'Thunderstorm', 'Midday'), (73, 'Snowfall', 'Night'), (45, 'Fog', 'Midday')):
        p = page(sky=(code, *(day if part == 'Midday' else night))); ready(p); m = picture(p); best = min(by_hand, key=lambda k: abs(by_hand[k] - m).mean()); check(f'automatic: weather code {code} at {part.lower()}', best == (want, part) and not p.errors, best); p.close()
    p = page(sky=(0, *night)); p.wait_for_function(shown + "==='visible'"); p.evaluate("on.change({id:'location', value:JSON.stringify({lat:59.9, lon:10.7})})"); p.wait_for_timeout(600); check('a chosen place is asked for', any('latitude=59.9&longitude=10.7' in u for u in p.asked)); p.close()
    # after hours: the clock starts over without a jump, flakes and drops do not fall into rows
    still = {}
    p = page(clock=True); p.wait_for_function(shown + "==='visible'"); p.evaluate('on.pause(true)')
    for start in (40, 40.02, 9000, 9999.99, 10000.01):
        p.evaluate(f'clock({start})')
        for w in ('Snowfall', 'Rain', 'Clear'): still[start, w] = look(p, time='Midday', weather=w)
        still[start, 'Clear night'] = look(p, time='Night')
    if name == 'PineHollow':                                                          # the wind moves needles and grass, never wood, stones or the path
        choose(p, 'time', 'Midday'); choose(p, 'smoke', False); wind = []
        for at in (40, 44, 49, 57): p.evaluate(f'clock({at})'); wind.append(look(p, weather='Clear'))
        change = lambda y, x: round(float(np.ptp(np.array(wind), 0)[y, x].mean()), 2); fixed = [change(*b) for b in np.array([np.s_[70:290, 64:108], np.s_[70:330, 858:902], np.s_[460:530, 290:318], np.s_[466:526, 580:594], np.s_[300:350, 600:700]], object)]; free = [change(*b) for b in np.array([np.s_[70:270, 140:200], np.s_[455:520, 640:900]], object)]
        check('the wind moves needles and grass only', max(fixed) < 1.2 and min(free) > 3, ('trunks, path, fence, cabin', fixed, 'needles, grass', free))
    p.close()
    for w in ('Snowfall', 'Rain', 'Clear', 'Clear night'): a, b = abs(still[40, w] - still[40.02, w]).mean(), abs(still[9999.99, w] - still[10000.01, w]).mean(); check(f'{w}: the clock starts over without a jump', b < 1.15 * a + .1, (round(a, 2), round(b, 2)))
    def rows(m): a = m[10:120, 260:700].mean(-1); a = a - a.mean(); c = a.mean(0); c = c - np.convolve(c, np.ones(31) / 31, 'same'); return float(c[20:-20].std())
    for w in ('Snowfall', 'Rain'): check(f'{w} after hours is as loose as at the start', rows(still[9000, w]) < 1.5 * rows(still[40, w]) + .3, (round(rows(still[40, w]), 2), round(rows(still[9000, w]), 2)))
    p = page('**/night.webp*'); p.wait_for_timeout(2500); check('a missing picture leaves the still image', p.evaluate(shown) == 'hidden' and 'image.webp' in p.evaluate("getComputedStyle(document.body).backgroundImage")); p.close()


for f in ('weather.js', 'shaders.js', 'sound.js', 'engine.js'): check(f'one engine for all: {f}', len({(FOLDER(t) / f).read_bytes() for t in THEMES}) == 1)
with sync_playwright() as pw:
    for t in sys.argv[1:] or THEMES:
        browser = pw.chromium.launch(channel='msedge', args=['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--mute-audio']); test(browser, t); browser.close()
sys.exit(f'{len(bad)} failed: {bad}' if bad else 0)
