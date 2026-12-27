"""Forlorn Hope: the war can be switched off and on again (also while paused), every light works, sound is off until asked for, and a missing picture leaves the still image."""
import functools, http.server, io, sys, threading
from pathlib import Path
import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
bad = []
host = """
window.on = {}; window.draws = 0; window.ears = [];
window.octos = {UserOptions: class { on(n, f) { on[n] = f; } }};
window.arkuzo = {onPause: f => on.pause = f, onIdle: f => on.idle = f};
const G = WebGL2RenderingContext.prototype;
for (const n of ['drawArrays', 'drawElements', 'drawArraysInstanced']) { const draw = G[n]; G[n] = function (...a) { draws++; return draw.apply(this, a); }; }
const Ear = AudioContext; window.AudioContext = class extends Ear { constructor(...a) { super(...a); ears.push(this); } };
const link = AudioNode.prototype.connect; AudioNode.prototype.connect = function (to, ...a) { if (to instanceof AudioDestinationNode) { window.meter = new AnalyserNode(this.context, {fftSize: 32768}); link.call(this, meter); } return link.call(this, to, ...a); };
window.booms = 0; const pan = AudioContext.prototype.createStereoPanner; AudioContext.prototype.createStereoPanner = function () { booms++; return pan.call(this); };
window.loud = () => { const d = new Float32Array(32768); meter.getFloatTimeDomainData(d); return Math.sqrt(d.reduce((s, v) => s + v * v, 0) / d.length); };
"""


def check(name, ok, info=''):
    print('ok  ' if ok else 'FAIL', name, info, flush=True)
    if not ok: bad.append(name)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


class Server(http.server.ThreadingHTTPServer): request_queue_size = 128             # a dozen files at once


server = Server(('127.0.0.1', 0), functools.partial(Quiet, directory=str(root)))
threading.Thread(target=server.serve_forever, daemon=True).start()
url = f'http://127.0.0.1:{server.server_port}/workshop/ForlornHope/index.html'
shown = "getComputedStyle(document.querySelector('canvas')).visibility"
picture = lambda p: np.asarray(Image.open(io.BytesIO(p.screenshot())).convert('RGB'), float)

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='msedge', args=['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--mute-audio'])

    def page(block=None):
        p = browser.new_page(viewport=dict(width=960, height=540)); p.errors = []
        p.on('pageerror', lambda e: p.errors.append(str(e))); p.on('console', lambda m: p.errors.append(m.text[:300]) if m.type == 'error' and 'Failed to load' not in m.text and not block else None); p.add_init_script(host)
        if block: p.route(block, lambda r: r.abort())
        p.goto(url); return p
    ready = lambda p: p.wait_for_function(shown + "==='visible'", timeout=20000)
    choose = lambda p, i, v: p.evaluate('([id, value]) => on.change({id, value})', [i, v])

    guns = [page(), page()]                                 # the first shot falls after nine seconds: they listen while the rest is checked
    for g, war in zip(guns, (True, False)): g.set_viewport_size(dict(width=320, height=180)); ready(g); choose(g, 'war', war); choose(g, 'sound', True)
    p = page(); ready(p); choose(p, 'camera', 0); choose(p, 'wind', 'Breeze'); p.wait_for_timeout(500)
    check('no sound without asking for it', p.evaluate('ears.length') == 0)
    p.evaluate('on.pause(true)'); p.wait_for_timeout(300); n = p.evaluate('draws'); p.wait_for_timeout(700); check('nothing is drawn while paused', p.evaluate('draws') == n)
    war = picture(p); choose(p, 'war', False); p.wait_for_timeout(1500); empty = picture(p); trench = np.s_[400:, 200:]; castle = np.s_[60:225, 200:350]
    check('without the war the trench is gone', abs(war[trench] - empty[trench]).mean() > 15 and empty[trench].std() < .6 * war[trench].std(), (round(war[trench].std(), 1), round(empty[trench].std(), 1)))
    check('  the castle stays as it was', abs(war[castle] - empty[castle]).mean() < 1.5, round(abs(war[castle] - empty[castle]).mean(), 2))
    choose(p, 'war', True); p.wait_for_timeout(1500); check('  and the war comes back', abs(war - picture(p)).mean() < 1.5)
    for v in (False, True, False, True): choose(p, 'war', v)
    p.wait_for_timeout(1500); check('fast clicks end with the last choice', abs(war - picture(p)).mean() < 1.5)
    light = {}
    for t in ('Day', 'Dusk', 'Night'): choose(p, 'time', t); p.wait_for_timeout(300); light[t] = picture(p).mean((0, 1))
    check('night is darker than dusk, dusk than day', light['Night'].mean() < light['Dusk'].mean() < light['Day'].mean() and light['Dusk'][0] > light['Dusk'][2] and light['Night'][2] > light['Night'][0], {k: v.round().tolist() for k, v in light.items()})
    p.evaluate("for (const [id, value] of [['fps', 'x'], ['waves', null], ['wind', 1e9], ['volume', -5], ['camera', 'x'], ['time', 'constructor'], ['war', 'maybe'], ['constructor', 1], ['nonsense', 1]]) on.change({id, value})"); p.evaluate('on.pause(false)'); p.wait_for_timeout(400)
    check('strange option values are harmless', not p.errors, p.errors)

    choose(p, 'volume', 50); choose(p, 'sound', True); p.wait_for_function('window.meter', timeout=15000); p.wait_for_timeout(4000); half = p.evaluate('loud()'); check('switched on, the sea is heard', half > .003, round(half, 4))
    p.evaluate('on.pause(true)'); p.wait_for_timeout(700); check('pausing puts the sound to sleep', p.evaluate('ears[0].state') == 'suspended')
    p.evaluate('on.pause(false)'); p.wait_for_timeout(1500); check('  and it comes back', p.evaluate('ears[0].state') == 'running')
    choose(p, 'sound', False); p.wait_for_timeout(700); check('switched off, it is silent', p.evaluate('ears[0].state') == 'suspended' and p.evaluate('ears.length') == 1 and not p.errors, p.errors); p.close()

    p = page(); ready(p); choose(p, 'sound', True); p.evaluate('on.pause(true)'); p.wait_for_timeout(1500); check('paused while the sounds are still being made, it sleeps too', p.evaluate("ears.every(e => e.state === 'suspended')")); p.close()
    guns[0].wait_for_function('booms > 0', timeout=30000); check('distant guns are heard, but not without the war', guns[1].evaluate("booms === 0 && ears[0].state === 'running'"))
    p = page('**/trench.webp*'); p.wait_for_timeout(4000); check('a missing picture leaves the still image', p.evaluate(shown) == 'hidden' and 'image.webp' in p.evaluate("getComputedStyle(document.body).backgroundImage")); p.close()
    browser.close()
sys.exit(f'{len(bad)} failed: {bad}' if bad else 0)
