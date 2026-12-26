"""Dead Oak: he comes nearer stage by stage, changes his place only while the flame is down, never stands there suddenly after a pause, and the forest can be silenced."""
import functools, http.server, io, sys, threading
from pathlib import Path
import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
bad = []
parts = sys.argv[1:] or ['story', 'sound']                 # python tests/dead_oak.py story | sound
# window.at: the time of day the theme believes in. window.him: place, distance and side as last drawn; there: how much of him is seen; flame: its light; sheets: drawings on the trunk
host = """
window.on = {}; window.draws = 0; window.ears = []; window.last = {};
window.octos = {UserOptions: class { on(n, f) { on[n] = f; } }};
window.arkuzo = {onPause: f => on.pause = f, onIdle: f => on.idle = f};
const real = Date.now; Date.now = () => window.fixed ? fixed + (window.runs ? performance.now() - since : 0) : real();
window.at = (ms, runs) => { window.fixed = ms; window.runs = runs; window.since = performance.now(); };
const G = window.G = WebGL2RenderingContext.prototype;
for (const n of ['drawArrays', 'drawElements', 'drawArraysInstanced']) { const draw = G[n]; G[n] = function (...a) { draws++; return draw.apply(this, a); }; }
const find = G.getUniformLocation; G.getUniformLocation = function (p, n) { const l = find.call(this, p, n); if (l) l.called = n; return l; };
for (const n of ['uniform2f', 'uniform3f', 'uniform4f']) { const set = G[n]; G[n] = function (l, ...v) { if (l?.called === 'view') last.fresh = true; if (l) last[l.called] = v; return set.call(this, l, ...v); }; }
const many = G.uniform4fv; G.uniform4fv = function (l, v) { if (l?.called.startsWith('place')) last.sheets = [3, 7, 11, 15].filter(k => v[k]).length; return many.call(this, l, v); };
window.look = () => ({spot: last.spot, there: last.px?.[1] ?? 0, pose: last.cell?.[1] === 1 ? 3 : last.cell?.[0], flame: last.lamp[3], sheets: last.sheets});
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
url = f'http://127.0.0.1:{server.server_port}/workshop/DeadOak/index.html'
shown = "getComputedStyle(document.querySelector('canvas')).visibility"
still = "getComputedStyle(document.body).backgroundImage"
picture = lambda p: np.asarray(Image.open(io.BytesIO(p.screenshot())).convert('RGB'), float)
LONG, STAGES = 600, 7                                       # the default approach in seconds
START = 1700000000000; PART = LONG / STAGES
moment = lambda stage, second: START - 6000 + (stage * PART + second) * 1000

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='msedge', args=['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--mute-audio'])

    def page(size=(960, 540), block=None, context=None, start=START):
        p = (context or browser).new_page(**({} if context else dict(viewport=dict(width=size[0], height=size[1]), screen=dict(width=1920, height=1080)))); p.errors = []
        p.on('pageerror', lambda e: p.errors.append(str(e))); p.on('console', lambda m: print('    ', m.text[:300]) if m.type == 'error' and 'Failed to load' not in m.text else None); p.add_init_script(host); p.add_init_script(f'at({start}, false)')
        if block: p.route(block, lambda r: r.abort())
        p.goto(url); return p
    ready = lambda p: p.wait_for_function(shown + "==='visible'", timeout=20000)
    choose = lambda p, i, v: p.evaluate('([id, value]) => on.change({id, value})', [i, v])

    def look(p, stage, second, wait=90):
        p.evaluate('ms => { last.spot = null; last.px = null; at(ms, false); last.fresh = false; }', moment(stage, second)); p.wait_for_function('last.fresh', timeout=5000); p.wait_for_timeout(wait); return p.evaluate('look()')

    if 'story' in parts:
        p = page(); ready(p); choose(p, 'sound', False)
        seen = [look(p, k, PART * .7) for k in range(STAGES)]; far = [s['spot'][1] if s['spot'] else None for s in seen]
        check('nobody is there at first, then he comes nearer', far[0] is None and far[-1] < 5 and far[1] > 16 and all(s['there'] == 1 for s in seen[1:]) and far[2:] == sorted(far[2:], reverse=True), far)
        check('he looks out, stands, leans and bends down', [s['pose'] for s in seen[1:]] == [1, 0, 2, 0, 1, 3], [s['pose'] for s in seen])
        check('another drawing with time, never all at once', [s['sheets'] for s in seen] == [1, 1, 2, 2, 3, 3, 4], [s['sheets'] for s in seen])
        odd = []                                                # around each change: whoever is seen has not moved, and it is dark when he does
        for k in range(1, STAGES + 1):
            old = None
            for s in np.arange(-2.6, 3.2, .2):
                now = look(p, k, float(s), 0); him = (now['spot'], now['pose']) if now['spot'] and now['there'] > 0 else None
                if him and old and him[1] == old[1] and np.abs(np.subtract(him[0], old[0])).max() > .02 or him and old and him[1] != old[1]: odd.append((k, round(float(s), 1), 'moved in sight'))
                if s > -2.5 and (old is None) != (him is None) and now['flame'] > .3: odd.append((k, round(float(s), 1), 'came or went in the light', now['flame']))
                old = him
        check('he changes his place only while the flame is down', not odd, odd[:3])
        way = [look(p, 5, float(s), 0)['spot'][0] for s in np.arange(4, 75, 1.)]; step = np.diff(way)
        check('he looks out so slowly that nobody sees him move', way[0] - way[-1] > .4 and step.max() < .001 and step.min() > -.05, (round(way[0] - way[-1], 2), round(float(step.min()), 3)))
        p.evaluate('ms => at(ms, true)', moment(4, -4)); flame = p.evaluate("() => new Promise(done => { const v = [], go = () => { v.push([performance.now(), last.lamp[3]]); v.at(-1)[0] - v[0][0] < 10000 ? requestAnimationFrame(go) : done(v); }; go(); })")
        v = np.array(flame); turns, ref, up = 0, v[0, 1], None
        for x in v[:, 1]:
            if up is None or (x > ref) == up: ref = x if up is None or (x - ref) * (1 if up else -1) > 0 else ref; up = x > ref if up is None else up
            elif abs(x - ref) > .1: turns += 1; ref = x; up = not up
        check('the flame ducks and comes back, but never flashes', turns and turns / 2 / ((v[-1, 0] - v[0, 0]) / 1000) < 2, round(turns / 2 / ((v[-1, 0] - v[0, 0]) / 1000), 2))

        q = page(start=START + int(5.6 * PART * 1000)); ready(q); q.wait_for_timeout(200); first = q.evaluate('look()'); check('whenever the theme starts, he is not there yet', not first['spot'], first); q.close()
        # whoever closes a game must not find him suddenly in front of them
        look(p, 2, 50); light = p.evaluate('look()')['flame']; p.evaluate('on.pause(true)'); p.wait_for_timeout(150); p.evaluate('ms => at(ms, true)', moment(6, 40)); p.evaluate('on.pause(false)'); p.wait_for_timeout(200); now = p.evaluate('look()')
        check('after a pause he is not suddenly there', now['there'] == 0 and now['flame'] < .15 * light, now); p.evaluate('ms => at(ms, false)', moment(6, 47)); p.wait_for_timeout(200); now = p.evaluate('look()'); check('  he comes out of the dark', now['there'] == 1 and now['flame'] > .6, now)
        p.evaluate('on.pause(true)'); p.wait_for_timeout(150); p.evaluate('on.pause(false)'); p.wait_for_timeout(150); check('  a short pause changes nothing', p.evaluate('look()')['there'] == 1)

        a = look(p, 5, 60); p.evaluate('on.pause(true)'); p.wait_for_timeout(200); a = picture(p); n = p.evaluate('draws'); p.wait_for_timeout(700)
        check('nothing is drawn while paused', p.evaluate('draws') == n and (picture(p) == a).all())
        choose(p, 'fog', 100); p.wait_for_timeout(200); check('fog at 100 changes the picture', np.abs(picture(p) - a).max() > 6)
        choose(p, 'fog', 40); p.wait_for_timeout(200); check('  and it comes back the same', np.abs(picture(p) - a).max() < 3); p.evaluate('on.pause(false)')
        p.evaluate('ms => at(ms, true)', moment(2, 30)); p.wait_for_timeout(200); a = picture(p); p.wait_for_timeout(700); check('the lantern swings', np.abs(picture(p) - a).mean() > .15, round(float(np.abs(picture(p) - a).mean()), 2))
        rate = lambda: p.evaluate("() => new Promise(done => { let n = 0; const c = G.clear; G.clear = function (...a) { n++; return c.apply(this, a); }; setTimeout(() => { G.clear = c; done(n / 4); }, 2000); })")   # two clears a picture
        full = rate(); p.evaluate('on.idle(true)'); less = rate(); p.evaluate('on.idle(false)'); check('48 pictures a second, 24 when idle', 40 < full < 51 and less < 26, (full, less))
        p.evaluate("for (const [id, value] of [['fps', 'x'], ['fog', null], ['wind', 1e9], ['volume', -5], ['approach', 0], ['approach', 'x'], ['sound', 'maybe'], ['constructor', 1], ['nonsense', 1]]) on.change({id, value})"); p.wait_for_timeout(300)
        check('strange option values are harmless', not p.errors and not p.evaluate("ears.some(e => e.state === 'running')"), p.errors); p.close()

    if 'sound' in parts:
        p = page((640, 360)); ready(p)
        def hears(stage, second, wait=4200): p.evaluate('ms => at(ms, true)', moment(stage, second)); p.wait_for_timeout(wait); return round(p.evaluate('loud()'), 4)
        p.wait_for_function('window.meter', timeout=9000); loud = hears(1, 30), hears(6, 30); check('the closer he is, the quieter the forest', loud[0] > 1.5 * loud[1] > 0, loud)
        p.evaluate('on.pause(true)'); p.wait_for_timeout(700); check('pausing puts the sound to sleep', p.evaluate('ears[0].state') == 'suspended')
        p.evaluate('on.pause(false)'); p.wait_for_timeout(300); choose(p, 'sound', False); p.wait_for_timeout(700); check('switched off, the forest is silent', p.evaluate('ears[0].state') == 'suspended')
        choose(p, 'sound', True); choose(p, 'volume', 0); p.wait_for_timeout(700); check('  also with the volume at 0', p.evaluate('ears[0].state') == 'suspended')
        choose(p, 'volume', 100); again = hears(1, 30); check('  and comes back, louder with more volume', again > 1.5 * loud[0], again); check('one sound output is enough', p.evaluate('ears.length') == 1 and not p.errors, p.errors); p.close()

        both = browser.new_context(viewport=dict(width=480, height=270)); pages = [page(context=both) for _ in range(2)]
        for q in pages: ready(q)
        pages[0].wait_for_timeout(4000); awake = lambda: [q.evaluate("ears[0]?.state === 'running'") for q in pages]
        now = awake(); check('on two screens only one is heard', sorted(now) == [False, True], now); first = now.index(True)
        pages[first].evaluate('on.pause(true)'); pages[0].wait_for_timeout(3000); now = awake(); check('  and the other takes over when that one is covered', now[1 - first] and not now[first], now)
        late = page(context=both, start=int(moment(6, 40))); ready(late); late.wait_for_timeout(200); hidden = late.evaluate('look()'); late.evaluate('ms => at(ms, false)', moment(6, 48)); late.wait_for_timeout(200); shows = late.evaluate('look()')
        check('a later screen joins the approach out of the dark', hidden['there'] == 0 and shows['there'] == 1 and shows['pose'] == 3, (hidden, shows)); both.close()

        p = page((640, 360)); ready(p); look(p, 3, 50); small = picture(p).mean(); p.set_viewport_size(dict(width=1280, height=720)); p.wait_for_timeout(300)
        check('a larger screen never goes black', abs(picture(p).mean() - small) < 6)
        fine = lambda q: float(np.abs(np.diff(picture(q)[400:900, 620:760].mean(2), axis=1)).mean()); p.set_viewport_size(dict(width=1920, height=1080)); look(p, 3, 50, 300); grown = fine(p); q = page((1920, 1080)); ready(q); look(q, 3, 50, 300); fresh = fine(q); q.close()
        check('  and the oak is as sharp as if it had started large', abs(grown / fresh - 1) < .03, (round(grown, 2), round(fresh, 2)))
        p.evaluate("window.lost = document.querySelector('canvas').getContext('webgl2').getExtension('WEBGL_lose_context'); lost.loseContext()"); p.wait_for_timeout(300)
        check('a lost graphics card shows the still picture', p.evaluate(shown) == 'hidden' and 'image.webp' in p.evaluate(still))
        p.evaluate('lost.restoreContext()'); ready(p); p.wait_for_timeout(300); check('  and comes back', abs(picture(p).mean() - small) < 6 and not p.errors, p.errors); p.close()
        for size in ((1720, 720), (540, 960)):
            p = page(size); ready(p); wide = [look(p, k, 60) for k in range(1, STAGES)]; W, H = size; shape = W / H; vw = min(16 / 9, shape); mx = max(vw / 2, min(16 / 9 - vw / 2, .889 - .10 * min(1, (16 / 9 - vw) * 2)))
            out = [round((.889 + 1.2 * s['spot'][0] / s['spot'][1] - mx) / vw + .5, 2) for s in wide]; a = picture(p); check(f'fills {W} x {H}, and he is always on the screen', a[:, [0, -1]].max() > 4 and a.std() > 6 and min(out) > .04 and max(out) < .96 and not p.errors, out); p.close()
        for lacks in ('near.webp', 'model.bin'):
            p = page(block='**/' + lacks); p.wait_for_timeout(1500); check(f'without {lacks} the still picture stays', p.evaluate(shown) == 'hidden' and 'image.webp' in p.evaluate(still)); p.close()
    browser.close()
print('ALL PASSED' if not bad else f'{len(bad)} FAILED: {bad}'); sys.exit(bool(bad))
