"""Dead Air: he always starts far away, comes nearer on feet that do not slide, the three kinds of weather differ, and the valley can be silenced."""
import functools, http.server, io, sys, threading
from pathlib import Path
import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
bad = []
parts = sys.argv[1:] or ['story', 'weather', 'sound']      # python tests/dead_air.py story | weather | sound
# window.him: how he was last drawn; window.last: the numbers the shaders got; window.draws: draw calls
host = """
window.on = {}; window.draws = 0; window.ears = []; window.last = {}; window.most = 0; window.veil = 0;
window.octos = {UserOptions: class { on(n, f) { on[n] = f; } }};
window.arkuzo = {onPause: f => on.pause = f, onIdle: f => on.idle = f};
const G = window.G = WebGL2RenderingContext.prototype;
for (const n of ['drawArrays', 'drawElements']) { const draw = G[n]; G[n] = function (...a) { draws++; return draw.apply(this, a); }; }
const find = G.getUniformLocation; G.getUniformLocation = function (p, n) { const l = find.call(this, p, n); if (l) l.called = n; return l; };
const one = G.uniform1f; G.uniform1f = function (l, v) { if (l) last[l.called] = v; return one.call(this, l, v); };
const four = G.uniform4fv; G.uniform4fv = function (l, v) { if (l?.called === 'bolt') most = Math.max(most, v[2]); return four.call(this, l, v); };
window.spy = () => { const pose = Giant.pose; Giant.pose = (...a) => window.him = pose(...a); };
const Ear = AudioContext; window.AudioContext = class extends Ear { constructor(...a) { super(...a); ears.push(this); } };
const link = AudioNode.prototype.connect; AudioNode.prototype.connect = function (to, ...a) { if (to instanceof AudioDestinationNode) { window.meter = new AnalyserNode(this.context, {fftSize: 32768}); link.call(this, meter); } return link.call(this, to, ...a); };
window.loud = () => { if (!window.meter || ears[0].state !== 'running') return 0; const d = new Float32Array(32768); meter.getFloatTimeDomainData(d); return Math.sqrt(d.reduce((s, v) => s + v * v, 0) / d.length); };
"""


def check(name, ok, info=''):
    print('ok  ' if ok else 'FAIL', name, info, flush=True)
    if not ok: bad.append(name)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


class Server(http.server.ThreadingHTTPServer): request_queue_size = 128             # a dozen files at once


server = Server(('127.0.0.1', 0), functools.partial(Quiet, directory=str(root)))
threading.Thread(target=server.serve_forever, daemon=True).start()
url = f'http://127.0.0.1:{server.server_port}/workshop/DeadAir/index.html'
shown = "getComputedStyle(document.querySelector('canvas')).visibility"
picture = lambda p: np.asarray(Image.open(io.BytesIO(p.screenshot())).convert('RGB'), float)
scene = (root / 'workshop/DeadAir/scene.js').read_text(encoding='utf-8')
START = 'begin(); time += 30;'                              # the test begins the story elsewhere
BESIDE = 560

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='msedge', args=['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--mute-audio'])

    def page(at=0, size=(960, 540), block=None, context=None):
        p = (context or browser).new_page(**({} if context else dict(viewport=dict(width=size[0], height=size[1]), screen=dict(width=1920, height=1080)))); p.errors = []
        p.on('pageerror', lambda e: p.errors.append(str(e))); p.on('console', lambda m: print('    ', m.text[:300]) if m.type == 'error' and 'Failed to load' not in m.text else None); p.add_init_script(host)
        if at: p.route('**/scene.js*', lambda r: r.fulfill(body=scene.replace(START, f'begin({at}); time += 30;'), content_type='text/javascript'))
        if block: p.route(block, lambda r: r.abort())
        p.goto(url); p.evaluate('spy()'); return p
    ready = lambda p: (p.wait_for_function(shown + "==='visible'", timeout=20000), p.wait_for_function('window.him', timeout=5000))
    choose = lambda p, i, v: p.evaluate('([id, value]) => on.change({id, value})', [i, v])
    far = lambda p: round(p.evaluate('him.z'))
    check('the hook for test pictures is gone', START in scene and 'window.AT' not in scene)

    if 'story' in parts:
        p = page(); ready(p); choose(p, 'sound', False); check('he starts far away', far(p) > 1200, far(p))
        plan = p.evaluate("""() => { const p = Giant.plan(600), at = t => { const q = Giant.pose(p, t, 0); return {z:q.z, head:q.head[1], miss:Math.max(...q.miss), feet:q.feet.map(f => [f.x, f.z, f.up])}; };
            let slip = 0, miss = 0, jerk = 0, a = null, b = null; for (let t = 60; t < 560; t += 1 / 60) { const c = at(t); miss = Math.max(miss, c.miss); if (b) c.feet.forEach((f, i) => { if (!f[2] && !b.feet[i][2]) slip = Math.max(slip, Math.hypot(f[0] - b.feet[i][0], f[1] - b.feet[i][1])); }); if (a) jerk = Math.max(jerk, Math.abs(c.head - 2 * b.head + a.head)); a = b; b = c; }
            return {z:[0, 240, 350, 450, 560].map(t => Math.round(at(t).z)), slip, miss, jerk, falls:p.falls.length, here:p.here}; }""")
        check('stage by stage he comes nearer, at the end beside you', plan['z'] == sorted(plan['z'], reverse=True) and plan['z'][-1] < 70, plan['z'])
        check('a foot on the ground stays there, the legs reach it, the head never jumps', plan['slip'] < .01 and plan['miss'] < .01 and plan['jerk'] < .05, plan)
        a = picture(p); p.wait_for_timeout(700); check('the valley moves', np.abs(picture(p) - a).mean() > .1, round(float(np.abs(picture(p) - a).mean()), 2))
        rate = lambda: p.evaluate("() => new Promise(done => { let n = 0; const c = G.viewport; G.viewport = function (...a) { n++; return c.apply(this, a); }; setTimeout(() => { G.viewport = c; done(n / 2); }, 2000); })")
        full = rate(); p.evaluate('on.idle(true)'); less = rate(); p.evaluate('on.idle(false)'); check('48 pictures a second, 24 when idle', 40 < full < 51 and less < 26, (full, less))
        p.evaluate("for (const [id, value] of [['fps', 'x'], ['fog', null], ['wind', 1e9], ['volume', -5], ['approach', 0], ['approach', 'x'], ['sound', 'maybe'], ['weather', 'constructor'], ['weather', null], ['constructor', 1], ['nonsense', 1]]) on.change({id, value})"); p.wait_for_timeout(300)
        check('strange option values are harmless', not p.errors and p.evaluate('last.wet') == 0, p.errors)
        p.evaluate("window.cut = document.querySelector('canvas').getContext('webgl2').getExtension('WEBGL_lose_context'); cut.loseContext()"); p.wait_for_timeout(300); hidden = p.evaluate(shown); p.evaluate('him = null; cut.restoreContext()')
        try: ready(p); back = True
        except Exception: back = False
        check('a lost graphics card shows the still picture and comes back', hidden == 'hidden' and back, hidden); p.close()

        p = page(BESIDE); ready(p); choose(p, 'sound', False); near = far(p); p.evaluate('on.pause(true)'); p.wait_for_timeout(200); n = p.evaluate('draws'); p.wait_for_timeout(800)
        check('nothing is drawn while paused', p.evaluate('draws') == n); p.evaluate('on.pause(false)'); p.wait_for_timeout(300); check('after a pause he is far away again', near < 70 and far(p) > 1200, (near, far(p))); p.close()
        p = page(180); ready(p); p.evaluate('on.pause(true)'); p.evaluate('on.pause(false)'); p.wait_for_timeout(300); check('  also when he was just taking a step', far(p) > 1200 and not p.errors, p.errors); p.close()
        p = page(594); ready(p); choose(p, 'sound', False); p.evaluate("window.fog = 0; const t = setInterval(() => { if (him.z < 70) fog = last.veil; else clearInterval(t); }, 5)"); p.wait_for_function('him.z > 1200', timeout=12000)
        check('at the end the fog closes before he is gone', p.evaluate('fog') > .98, p.evaluate('fog')); p.close()
        p = page(); p.evaluate('on.pause(true)'); ready(p); p.wait_for_timeout(500); check('started while paused it still shows the valley', picture(p).std() > 8); p.close()
        p = page(block='**/giant.bin*'); p.wait_for_timeout(2500); check('without a file, and while loading, the still picture without him near stays', p.evaluate(shown) == 'hidden' and 'start.webp' in p.evaluate('getComputedStyle(document.body).backgroundImage')); p.close()

    if 'weather' in parts:
        p = page(440); ready(p); choose(p, 'sound', False); dry = picture(p); check('normal weather is dry', p.evaluate('last.wet') == 0 and p.evaluate('most') == 0)
        choose(p, 'weather', 'Heavy Rain'); p.wait_for_timeout(9000); wet = picture(p); v = p.evaluate('[last.wet, last.storm, most]'); check('heavy rain falls, without lightning', v[0] > .85 and v[1] == 0 and v[2] == 0 and np.abs(wet - dry).mean() > 2, v)
        choose(p, 'weather', 'Heavy Thunderstorm'); p.wait_for_function('most > .3', timeout=40000); check('the thunderstorm brings lightning', p.evaluate('last.wet') > .9, round(p.evaluate('most'), 2))
        p.evaluate("on.pause(true)"); choose(p, 'weather', 'Normal'); p.wait_for_timeout(200); check('changed while paused, the still picture follows', p.evaluate('last.wet') == 0 and not p.errors, p.errors); p.close()

    if 'sound' in parts:
        p = page(size=(640, 360)); ready(p); p.wait_for_function('window.meter', timeout=15000); p.wait_for_timeout(4000); calm = p.evaluate('loud()'); check('the valley can be heard', calm > .0005, round(calm, 4))
        choose(p, 'weather', 'Heavy Rain'); p.wait_for_timeout(9000); rain = p.evaluate('loud()'); check('the rain can be heard', rain > 1.5 * calm, round(rain, 4))
        p.evaluate('on.pause(true)'); p.wait_for_timeout(700); check('pausing puts the sound to sleep', p.evaluate('ears[0].state') == 'suspended')
        p.evaluate('on.pause(false)'); p.wait_for_timeout(300); choose(p, 'sound', False); p.wait_for_timeout(700); check('switched off, the valley is silent', p.evaluate('ears[0].state') == 'suspended')
        choose(p, 'sound', True); choose(p, 'volume', 0); p.wait_for_timeout(700); check('  also with the volume at 0', p.evaluate('ears[0].state') == 'suspended')
        choose(p, 'volume', 100); p.wait_for_timeout(4000); again = p.evaluate('loud()'); check('  and comes back, louder with more volume', again > 1.5 * rain, round(again, 4)); check('one sound output is enough', p.evaluate('ears.length') == 1 and not p.errors, p.errors); p.close()
        most = "() => new Promise(done => { let m = 0, n = 0; const t = setInterval(() => { m = Math.max(m, loud()); if (++n > 45) { clearInterval(t); done(m); } }, 200); })"
        steps = []
        for at in (95, 500): q = page(at, (640, 360)); ready(q); q.wait_for_function('window.meter', timeout=15000); q.wait_for_timeout(1500); steps.append(round(q.evaluate(most), 4)); q.close()
        check('his steps grow louder as he comes nearer', steps[1] > 2.5 * steps[0] > 0, steps)

        both = browser.new_context(viewport=dict(width=480, height=270)); pages = [page(context=both) for _ in range(2)]
        for q in pages: ready(q)
        awake = lambda: [q.evaluate("ears[0]?.state === 'running'") for q in pages]
        pages[0].wait_for_timeout(4000); now = awake(); check('on two screens only one is heard', sorted(now) == [False, True], now)
        if sorted(now) == [False, True]: pages.pop(now.index(True)).close(); pages[0].wait_for_timeout(4000); check('  and the other takes over', awake() == [True])
        both.close()
    browser.close()
sys.exit(f'{len(bad)} failed: {bad}' if bad else None)
