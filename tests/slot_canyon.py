"""Slot Canyon: the light follows the clock and the option, the picture stands still while paused, and a missing file falls back to the still image."""
import functools, http.server, io, threading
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
const draw = WebGL2RenderingContext.prototype.drawArrays;
WebGL2RenderingContext.prototype.drawArrays = function (...a) { draws++; return draw.apply(this, a); };
"""


def check(name, ok, info=''):
    print('ok  ' if ok else 'FAIL', name, info)
    if not ok: bad.append(name)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(root)))
threading.Thread(target=server.serve_forever, daemon=True).start()
url = f'http://127.0.0.1:{server.server_port}/workshop/SlotCanyon/index.html'
shown = "getComputedStyle(document.querySelector('canvas')).visibility"

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='msedge', args=['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'])

    def page(size=(960, 540), block=None):
        p = browser.new_page(viewport=dict(width=size[0], height=size[1])); p.errors = []
        p.on('pageerror', lambda e: p.errors.append(str(e))); p.add_init_script(host)
        if block: p.route(block, lambda r: r.abort())
        p.goto(url); return p

    picture = lambda p: np.asarray(Image.open(io.BytesIO(p.screenshot())).convert('RGB'), float)
    p = page(); p.wait_for_function(shown + "==='visible'", timeout=20000)
    p.evaluate('on.pause(true)'); views = {}
    for name in ('Morning', 'Noon', 'Evening', 'Night'):
        p.evaluate("v => on.change({id: 'time', value: v})", name); p.wait_for_timeout(900); views[name] = picture(p)
    mean = {k: v.mean((0, 1)) for k, v in views.items()}
    check('daylight is warm', all(mean[k][0] > 2 * mean[k][2] for k in ('Morning', 'Noon', 'Evening')), {k: v.round() .tolist() for k, v in mean.items()})
    check('night is dark and blue', mean['Night'].sum() < .5 * mean['Noon'].sum() and mean['Night'][2] > mean['Night'][0])
    check('the sun patch moves', all(np.abs(views[a] - views[b]).max() > 100 for a, b in (('Morning', 'Noon'), ('Noon', 'Evening'))))
    before = p.evaluate('draws'); p.wait_for_timeout(700)
    check('nothing is drawn while paused', p.evaluate('draws') == before)
    p.evaluate("on.pause(false); on.change({id: 'time', value: 'Noon'})"); p.wait_for_timeout(6000); live = picture(p)
    check('running, the light sweeps to the new choice', abs(live.mean() - views['Noon'].mean()) < 4, (live.mean().round(1), views['Noon'].mean().round(1)))
    p.evaluate("for (const [id, value] of [['fps', 'x'], ['beam', null], ['dust', 1e9], ['time', 'nonsense'], ['constructor', 1]]) on.change({id, value})"); p.wait_for_timeout(300)
    check('strange option values are harmless', not p.errors, p.errors); p.close()
    # Growing needs larger pictures. The smaller ones have to fill the time until they are there.
    slow = []
    p = page((640, 360)); p.wait_for_function(shown + "==='visible'", timeout=20000); small = picture(p).mean()
    p.route('**/*.webp', lambda r: slow.append(r)); p.set_viewport_size(dict(width=1280, height=720)); p.wait_for_timeout(500)
    check('a larger screen never goes black', slow and abs(picture(p).mean() - small) < 6, (len(slow), round(picture(p).mean(), 1), round(small, 1)))
    [r.continue_() for r in slow]; p.unroute('**/*.webp'); p.wait_for_timeout(1500)
    check('  and keeps its picture afterwards', abs(picture(p).mean() - small) < 6)
    p.evaluate("window.lost = document.querySelector('canvas').getContext('webgl2').getExtension('WEBGL_lose_context'); lost.loseContext()"); p.wait_for_timeout(300)
    check('a lost graphics card shows the still picture', p.evaluate(shown) == 'hidden' and 'image.webp' in p.evaluate('getComputedStyle(document.body).backgroundImage'))
    p.evaluate('lost.restoreContext()'); p.wait_for_function(shown + "==='visible'", timeout=20000); p.wait_for_timeout(300)
    check('  and comes back', abs(picture(p).mean() - small) < 6 and not p.errors, p.errors); p.close()

    # The sun sets by the place: at 17:00 in December it is night in Berlin, day in Cape Town. Between them, no jump back through the day.
    look = {}
    for name, lat, lon in (('Berlin', 52.5, 13.4), ('Cape Town', -33.9, 18.4)):
        c = browser.new_context(viewport=dict(width=960, height=540), timezone_id='Europe/Berlin'); p = c.new_page(); p.add_init_script(host)
        p.clock.install(time='2026-12-20T17:00:00+01:00'); p.goto(url); p.wait_for_function('!!window.on?.change'); p.evaluate('on.pause(true)')
        p.evaluate("v => on.change({id: 'location', value: JSON.stringify(v)})", dict(lat=lat, lon=lon))
        for _ in range(40):
            p.clock.run_for(100); p.wait_for_timeout(50)
        look[name] = picture(p).mean((0, 1)); c.close()
    check('sunset follows the location', look['Berlin'][2] > look['Berlin'][0] and look['Cape Town'][0] > 2 * look['Cape Town'][2], {k: v.round().tolist() for k, v in look.items()})
    for size in ((1720, 720), (540, 960)):
        p = page(size); p.wait_for_function(shown + "==='visible'", timeout=20000); check(f'fills {size[0]} x {size[1]}', picture(p)[:, [0, -1]].max() > 4 and not p.errors); p.close()
    p = page(block='**/bounce*.webp'); p.wait_for_timeout(2500)
    check('without a layer the still picture stays', p.evaluate(shown) == 'hidden' and 'image.webp' in p.evaluate('getComputedStyle(document.body).backgroundImage')); p.close()
    browser.close()
print('FAILED: ' + ', '.join(bad) if bad else 'ALL PASSED')
raise SystemExit(bool(bad))
