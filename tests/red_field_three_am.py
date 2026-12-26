"""Red Field and 3 AM: the light follows clock, place and option, the picture stands still while paused, and a missing file or a lost graphics card falls back to the still image."""
import functools, http.server, io, sys, threading
from pathlib import Path
import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
bad = []
host = """
window.on = {}; window.draws = 0;
window.octos = {UserOptions: class { on(n, f) { on[n] = f; } }};
window.arkuzo = {onPause: f => on.pause = f, onIdle: f => on.idle = f};
for (const n of ['drawArrays', 'drawArraysInstanced', 'drawElements']) { const draw = WebGL2RenderingContext.prototype[n]; WebGL2RenderingContext.prototype[n] = function (...a) { draws++; return draw.apply(this, a); }; }
"""


def check(name, ok, info=''):
    print('ok  ' if ok else 'FAIL', name, info, flush=True)
    if not ok: bad.append(name)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(root)))
threading.Thread(target=server.serve_forever, daemon=True).start()
shown = "getComputedStyle(document.querySelector('canvas')).visibility"
still = "getComputedStyle(document.body).backgroundImage"
picture = lambda p: np.asarray(Image.open(io.BytesIO(p.screenshot())).convert('RGB'), float)
# theme: options of the light from bright to dark, a layer it cannot do without, an option without which it is emptier
THEMES = {'RedField': (['Morning', 'Evening', 'Night'], 'hero1', 'petals'), 'ThreeAM': (['Evening', 'Midnight', '3 AM'], 'data', 'fog')}

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='msedge', args=['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'])
    for theme in sys.argv[1:] or THEMES:
        looks, layer, extra = THEMES[theme]; url = f'http://127.0.0.1:{server.server_port}/workshop/{theme}/index.html'; print(theme)

        def page(size=(960, 540), block=None):
            p = browser.new_page(viewport=dict(width=size[0], height=size[1])); p.errors = []
            p.on('pageerror', lambda e: p.errors.append(str(e))); p.add_init_script(host)
            if block: p.route(block, lambda r: r.abort())
            p.goto(url); return p
        ready = lambda p: p.wait_for_function(shown + "==='visible'", timeout=20000)
        choose = lambda p, i, v: p.evaluate('([id, value]) => on.change({id, value})', [i, v])

        p = page(); ready(p); p.evaluate('on.pause(true)'); mean = []
        for name in looks: choose(p, 'time', name); p.wait_for_timeout(500); mean.append(picture(p).mean())
        check('every light is darker than the one before', mean == sorted(mean, reverse=True) and mean[0] > 1.25 * mean[-1], [round(float(m), 1) for m in mean])
        full = picture(p); before = p.evaluate('draws'); p.wait_for_timeout(700)
        check('nothing is drawn while paused', p.evaluate('draws') == before and (picture(p) == full).all())
        choose(p, extra, 0); p.wait_for_timeout(500); check(f'{extra} at 0 changes the picture', np.abs(picture(p) - full).max() > 25)
        choose(p, extra, 100); p.wait_for_timeout(500); check('  and it comes back the same', np.abs(picture(p) - full).max() < 3)
        p.evaluate("on.pause(false)"); choose(p, 'time', looks[0]); p.wait_for_timeout(5500); live = picture(p)
        check('running, the light moves over to the new choice', abs(live.mean() - mean[0]) < 5, (round(float(live.mean()), 1), round(float(mean[0]), 1)))
        p.wait_for_timeout(1000); check('the scene moves', np.abs(picture(p) - live).mean() > .15, round(float(np.abs(picture(p) - live).mean()), 2))
        p.evaluate("for (const [id, value] of [['fps', 'x'], ['fog', null], ['wind', null], ['petals', 1e9], ['rain', -5], ['time', 'nonsense'], ['constructor', 1], ['location', '{']]) on.change({id, value})"); p.wait_for_timeout(300)
        check('strange option values are harmless', not p.errors, p.errors); p.close()

        if theme == 'ThreeAM':                             # a camera that moves aside: far things go left, near ones right
            p = page(); ready(p); choose(p, 'time', '3 AM'); p.wait_for_timeout(300); a = picture(p).mean(2); p.wait_for_timeout(11000); b = picture(p).mean(2)
            def moved(y0, y1, x0, x1): return min(range(-55, 80), key=lambda d: np.abs(np.diff(a[y0:y1, x0:x1].mean(0)) - np.diff(b[y0:y1, x0 + d:x1 + d].mean(0))).mean())
            far, near = moved(130, 215, 350, 400), moved(180, 480, 775, 815)
            check('the city has depth', far < -8 and near > 25, (far, near)); p.close()

        p = page((640, 360)); ready(p); choose(p, 'time', looks[1]); p.wait_for_timeout(5000); small = picture(p).mean(); p.set_viewport_size(dict(width=1280, height=720)); p.wait_for_timeout(300)
        check('a larger screen never goes black', abs(picture(p).mean() - small) < 6, (round(float(picture(p).mean()), 1), round(float(small), 1)))
        p.evaluate("window.lost = document.querySelector('canvas').getContext('webgl2').getExtension('WEBGL_lose_context'); lost.loseContext()"); p.wait_for_timeout(300)
        check('a lost graphics card shows the still picture', p.evaluate(shown) == 'hidden' and 'image.webp' in p.evaluate(still))
        p.evaluate('lost.restoreContext()'); ready(p); p.wait_for_timeout(300); check('  and comes back', abs(picture(p).mean() - small) < 6 and not p.errors, p.errors); p.close()

        look = {}                                          # 17:00 in December: night in Berlin, day in Cape Town
        for name, lat, lon in (('Berlin', 52.5, 13.4), ('Cape Town', -33.9, 18.4)):
            c = browser.new_context(viewport=dict(width=960, height=540), timezone_id='Europe/Berlin'); p = c.new_page(); p.add_init_script(host)
            p.clock.install(time='2026-12-20T17:00:00+01:00'); p.goto(url); p.wait_for_function('!!window.on?.change'); p.evaluate('on.pause(true)')
            p.evaluate("v => on.change({id: 'location', value: JSON.stringify(v)})", dict(lat=lat, lon=lon))
            for _ in range(40): p.clock.run_for(100); p.wait_for_timeout(50)
            look[name] = round(float(picture(p).mean()), 1); c.close()
        check('sunset follows the location', look['Berlin'] < .9 * look['Cape Town'], look)
        for size in ((1720, 720), (540, 960)):
            p = page(size); ready(p); a = picture(p); check(f'fills {size[0]} x {size[1]}', a[:, [0, -1]].max() > 4 and a.std() > 8 and not p.errors); p.close()
        p = page(block=f'**/{layer}.webp'); p.wait_for_timeout(2500)
        check('without a layer the still picture stays', p.evaluate(shown) == 'hidden' and 'image.webp' in p.evaluate(still)); p.close()
    browser.close()
print('ALL PASSED' if not bad else f'{len(bad)} FAILED: {bad}'); sys.exit(bool(bad))
