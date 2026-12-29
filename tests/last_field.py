"""Last Field: battle, blood and petals can be switched off (also while paused), sound is off until asked for, nothing is drawn while paused, and a missing picture leaves the still image."""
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
url = f'http://127.0.0.1:{server.server_port}/workshop/LastField/index.html'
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

    p = page(); ready(p); choose(p, 'camera', 0); choose(p, 'wind', 0); choose(p, 'petals', 0); p.wait_for_timeout(500)
    check('no sound without asking for it', p.evaluate('ears.length') == 0)
    p.evaluate('on.pause(true)'); p.wait_for_timeout(300); n = p.evaluate('draws'); p.wait_for_timeout(700); check('nothing is drawn while paused', p.evaluate('draws') == n)
    valley, meadow, sky = np.s_[215:265, 300:600], np.s_[420:520, 100:560], np.s_[20:150, 100:480]
    war = picture(p); choose(p, 'battle', False); p.wait_for_timeout(500); calm = picture(p)
    torches = lambda m: int((m[valley][..., 0] > m[valley][..., 2] + 40).sum()); moved = abs(war[valley] - calm[valley]).mean()
    check('without the battle the valley is empty', torches(war) > 40 and torches(calm) == 0 and moved > 20 * abs(war[sky] - calm[sky]).mean(), (torches(war), torches(calm), round(moved, 1)))
    check('  the sky stays as it was', abs(war[sky] - calm[sky]).mean() < 1, round(abs(war[sky] - calm[sky]).mean(), 2))
    choose(p, 'battle', True); p.wait_for_timeout(500); check('  and the battle comes back', abs(war - picture(p)).mean() < 1)
    red = lambda m: float((m[meadow][..., 0] > m[meadow][..., 1:].max(-1) * 1.8).mean())
    choose(p, 'blood', 0); p.wait_for_timeout(500); clean = picture(p); check('the blood can be switched off', red(war) > .004 and red(clean) < .1 * red(war), (round(red(war), 4), round(red(clean), 4)))
    p.evaluate("for (const [id, value] of [['fps', 'x'], ['blood', null], ['wind', 1e9], ['volume', -5], ['camera', 'x'], ['battle', 'maybe'], ['constructor', 1], ['nonsense', 1]]) on.change({id, value})"); p.evaluate('on.pause(false)'); p.wait_for_timeout(400)
    check('strange option values are harmless', not p.errors, p.errors)
    choose(p, 'volume', 50); choose(p, 'wind', 80); choose(p, 'sound', True); p.wait_for_function('window.meter', timeout=15000); p.wait_for_timeout(3000); half = p.evaluate('loud()'); check('switched on, it is heard', half > .003, round(half, 4))
    p.evaluate('on.pause(true)'); p.wait_for_timeout(900); check('pausing puts the sound to sleep', p.evaluate('ears[0].state') == 'suspended')
    p.evaluate('on.pause(false)'); p.wait_for_timeout(1500); check('  and it comes back', p.evaluate('ears[0].state') == 'running')
    choose(p, 'sound', False); p.wait_for_timeout(900); check('switched off, it is silent', p.evaluate('ears[0].state') == 'suspended' and not p.errors, p.errors); p.close()
    p = page('**/field.webp*'); p.wait_for_timeout(3000); check('a missing picture leaves the still image', p.evaluate(shown) == 'hidden' and 'image.webp' in p.evaluate("getComputedStyle(document.body).backgroundImage")); p.close()
    browser.close()
sys.exit(f'{len(bad)} failed: {bad}' if bad else 0)
