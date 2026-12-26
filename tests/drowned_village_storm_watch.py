"""Drowned Village and Storm Watch: light and options, the bell on the hour, never more than three flashes a second, pause, a missing file and a lost graphics card.

Pass theme names to test only those."""
import functools, http.server, io, json, sys, threading
from pathlib import Path
import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
bad = []
host = """
window.on = {}; window.draws = 0; window.struck = 0; window.level = [];
window.octos = {UserOptions: class { on(n, f) { on[n] = f; } }};
window.arkuzo = {onPause: f => on.pause = f, onIdle: f => on.idle = f, onOverlay: f => on.overlay = f};
for (const n of ['drawArrays', 'drawArraysInstanced']) { const draw = WebGL2RenderingContext.prototype[n]; WebGL2RenderingContext.prototype[n] = function (...a) { draws++; return draw.apply(this, a); }; }
{ const start = AudioBufferSourceNode.prototype.start; AudioBufferSourceNode.prototype.start = function (...a) { struck++; return start.apply(this, a); }; }
{ const set = WebGL2RenderingContext.prototype.uniform4fv; WebGL2RenderingContext.prototype.uniform4fv = function (at, v, ...a) { if (v.length === 16) level.push([performance.now(), v[3] + v[7] + v[11] + v[15]]); return set.call(this, at, v, ...a); }; }
"""


def check(name, ok, info=''):
    print('ok  ' if ok else 'FAIL', name, info, flush=True)
    if not ok: bad.append(name)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


http.server.ThreadingHTTPServer.request_queue_size = 128            # a theme asks for more files at once than the usual five
server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(root)))
threading.Thread(target=server.serve_forever, daemon=True).start()
shown = "getComputedStyle(document.querySelector('canvas')).visibility"
still = "getComputedStyle(document.body).backgroundImage"
picture = lambda p: np.asarray(Image.open(io.BytesIO(p.screenshot())).convert('RGB'), float)
# theme: lights from bright to dark, a layer it cannot do without, options that must change the picture
THEMES = {'DrownedVillage': (['Morning', 'Dusk', 'Night'], 'tower', {'fog': 0, 'lamps': False, 'weather': 'Rain'}),
          'StormWatch': (['Dusk', 'Night'], 'lit', {})}

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='msedge', args=['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'])
    for theme in sys.argv[1:] or THEMES:
        looks, layer, extras = THEMES[theme]; url = f'http://127.0.0.1:{server.server_port}/workshop/{theme}/index.html'; print(theme)
        options = json.loads((root / 'workshop' / theme / 'octos.json').read_text(encoding='utf-8'))['options']

        def page(size=(960, 540), block=None, clock=None):
            p = browser.new_page(viewport=dict(width=size[0], height=size[1])); p.errors = []
            p.on('pageerror', lambda e: p.errors.append(str(e))); p.route('**/*open-meteo*/**', lambda r: r.abort()); p.add_init_script(host)
            if block: p.route(block, lambda r: r.abort())
            if clock: p.clock.install(time=clock)
            p.goto(url); return p
        ready = lambda p: p.wait_for_function(shown + "==='visible'", timeout=20000, polling=100)
        choose = lambda p, i, v: p.evaluate('([id, value]) => on.change({id, value})', [i, v])
        def run(p, seconds, step=100):
            for _ in range(int(seconds * 1000 / step)): p.clock.run_for(step)

        p = page(); ready(p); p.evaluate('on.pause(true)'); choose(p, 'time', looks[0]); mean = []
        if theme == 'DrownedVillage': choose(p, 'weather', 'Clear')
        for name in looks: choose(p, 'time', name); p.wait_for_timeout(500); mean.append(picture(p).mean())
        check('every light is darker than the one before', mean == sorted(mean, reverse=True) and mean[0] > 1.15 * mean[-1], [round(float(m), 1) for m in mean])
        full = picture(p); before = p.evaluate('draws'); p.wait_for_timeout(700)
        check('nothing is drawn while paused', p.evaluate('draws') == before and (picture(p) == full).all())
        for extra, value in extras.items():
            back = 'Clear' if extra == 'weather' else options[extra]['value']
            choose(p, extra, value); p.wait_for_timeout(400); other = np.abs(picture(p) - full).max(); choose(p, extra, back); p.wait_for_timeout(400)
            check(f'{extra} changes the picture and comes back the same', other > 8 and np.abs(picture(p) - full).max() < 3, other)
        p.evaluate('on.pause(false)'); p.wait_for_timeout(500); live = picture(p); p.wait_for_timeout(1000)
        check('the scene moves', np.abs(picture(p) - live).mean() > .10, round(float(np.abs(picture(p) - live).mean()), 2))
        p.evaluate("for (const [id, value] of [['fps', 'x'], ['fog', null], ['wind', null], ['rain', 1e9], ['lightning', -5], ['rotation', 'x'], ['volume', {}], ['time', 'nonsense'], ['weather', 7], ['constructor', 1], ['location', '{']]) on.change({id, value})"); p.wait_for_timeout(300)
        check('strange option values are harmless', not p.errors, p.errors); p.close()

        p = page((640, 360)); ready(p); choose(p, 'time', looks[-1]); choose(p, 'lightning', 0); p.wait_for_timeout(5000); small = picture(p).mean(); p.set_viewport_size(dict(width=1280, height=720)); p.wait_for_timeout(300)
        check('a larger screen never goes black', abs(picture(p).mean() - small) < 6, (round(float(picture(p).mean()), 1), round(float(small), 1)))
        p.evaluate("window.lost = document.querySelector('canvas').getContext('webgl2').getExtension('WEBGL_lose_context'); lost.loseContext()"); p.wait_for_timeout(300)
        check('a lost graphics card shows the still picture', p.evaluate(shown) == 'hidden' and 'image.webp' in p.evaluate(still))
        p.evaluate('lost.restoreContext()'); ready(p); p.wait_for_timeout(300); check('  and comes back', abs(picture(p).mean() - small) < 6 and not p.errors, p.errors); p.close()
        for size in ((1720, 720), (540, 960)):
            p = page(size); ready(p); a = picture(p); check(f'fills {size[0]} x {size[1]}', a[:, [0, -1]].max() > 4 and a.std() > 8 and not p.errors); p.close()
        p = page(block=f'**/{layer}.webp'); p.wait_for_timeout(2500)
        check('without a layer the still picture stays', p.evaluate(shown) == 'hidden' and 'image.webp' in p.evaluate(still)); p.close()

        def sky(at, code=0, wind=10, lat=52.5, lon=13.4, sun=(8.25, 15.9), **choice):         # what the theme shows for a real answer of the weather service
            c = browser.new_context(viewport=dict(width=960, height=540), timezone_id='Europe/Berlin'); p = c.new_page(); p.errors = []; p.on('pageerror', lambda e: p.errors.append(str(e))); p.add_init_script(host)
            day = 1797721200                                                                   # 2026-12-20, midnight in Berlin
            p.route('**/*open-meteo*/**', lambda r: r.fulfill(json=dict(current=dict(weather_code=code, cloud_cover=50, wind_speed_10m=wind), daily=dict(sunrise=[int(day + sun[0] * 3600)], sunset=[int(day + sun[1] * 3600)]))))
            p.clock.install(time=f'2026-12-20T{at}:00+01:00'); p.goto(url); p.wait_for_function('!!window.on?.change', polling=100)
            for i, v in choice.items(): choose(p, i, v)
            choose(p, 'location', json.dumps(dict(lat=lat, lon=lon)))
            for _ in range(60): p.clock.run_for(100); p.wait_for_timeout(20)
            p.evaluate('on.pause(true)'); p.wait_for_timeout(100); a = picture(p); check('  weather answer used without errors', not p.errors and p.evaluate(shown) == 'visible', p.errors); c.close(); return a
        early = sky('16:40', time='Auto (Clock)', wind=10); late = sky('16:40', time='Auto (Clock)', wind=10, lat=-33.9, lon=18.4, sun=(4.5, 19))
        check('sunset follows the location', early.mean() < .93 * late.mean(), (round(float(early.mean()), 1), round(float(late.mean()), 1)))
        if theme == 'DrownedVillage':
            a, b = sky('12:00', code=0, time='Day'), sky('12:00', code=65, time='Day'); check('real rain changes the picture', np.abs(a - b).mean() > 4, round(float(np.abs(a - b).mean()), 1))
            fixed = sky('16:40', time='Auto (Clock)', weather='Clear', lat=-33.9, lon=18.4, sun=(4.5, 19)); check('  and the clock follows the location with fixed weather too', fixed.mean() > 1.07 * early.mean(), round(float(fixed.mean()), 1))
        else:
            a, b = sky('12:00', wind=2, lightning=0), sky('12:00', wind=45, lightning=0); d = np.abs(a - b).mean(2); check('real wind bends the grass', d[470:].mean() > 4, round(float(d[470:].mean()), 1))

        if theme == 'DrownedVillage':
            def hour(at, seconds, **choice):
                p = page((320, 180), clock=at); p.wait_for_function('!!window.on?.change', polling=100)
                for _ in range(40):
                    p.clock.run_for(50); p.wait_for_timeout(25)
                    if p.evaluate(shown) == 'visible': break
                for i, v in choice.items(): choose(p, i, v)
                return p, lambda: (run(p, seconds), p.evaluate('struck'))[1]
            p, count = hour('2026-12-26T02:59:50', 40); n = count(); check('three strokes at three', n == 3, n); p.close()
            p, count = hour('2026-12-26T02:59:50', 40, bell=False); p.evaluate('window.struck = 0'); n = count(); check('  none with the bell off', n == 0, n); p.close()
            p, count = hour('2026-12-26T02:59:50', 20); p.evaluate('on.pause(true)'); run(p, 30); p.evaluate('window.struck = 0; on.pause(false)'); n = count(); check('  and never late, after a pause', n == 0, n); p.close()
        else:
            p = page((320, 180)); ready(p); p.wait_for_timeout(200); p.evaluate('window.level = []'); choose(p, 'lightning', 150); p.wait_for_timeout(25000); level = p.evaluate('level')
            up = []
            for (_, a), (t, b) in zip(level, level[1:]):
                if b > a + .1 and (not up or t - up[-1] > 150): up.append(t)       # a flash takes one or two pictures to rise
            check('lightning, at most three flashes a second', len(up) > 2 and all(sum(a <= b < a + 1000 for b in up) <= 3 for a in up), len(up))
            choose(p, 'lightning', 0); p.wait_for_timeout(1700); p.evaluate('window.level = []'); p.wait_for_timeout(5000); check('  and none at 0', max(x[1] for x in p.evaluate('level')) < .01); p.close()
            p = page(); ready(p); p.evaluate('on.pause(true)'); a = picture(p); choose(p, 'wind', 'Storm'); p.wait_for_timeout(400); d = np.abs(picture(p) - a).mean(2); check('a storm bends the grass', d[470:].mean() > 1 and d[:440].mean() < .2, (round(float(d[470:].mean()), 1), round(float(d[:440].mean()), 2))); p.close()
    browser.close()
print('ALL PASSED' if not bad else f'{len(bad)} FAILED: {bad}'); sys.exit(bool(bad))
