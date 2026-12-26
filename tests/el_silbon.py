"""El Silbón: he comes closer stage by stage, the whistle grows faint as he does, it can be switched off, and it never sounds twice or while paused."""
import functools, http.server, io, re, sys, threading
from pathlib import Path
import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
bad = []
# window.fixed: the time of day the theme believes in. window.calls: every whistle with its loudness, tone and time.
host = """
window.on = {}; window.draws = 0; window.calls = []; window.stopped = 0; window.ears = []; window.moved = null;
window.octos = {UserOptions: class { on(n, f) { on[n] = f; } }};
window.arkuzo = {onPause: f => on.pause = f, onIdle: f => on.idle = f};
const real = Date.now, begin = performance.now(); Date.now = () => window.fixed ? fixed + (window.runs ? performance.now() - since : 0) : real();
window.at = (ms, runs) => { window.fixed = ms; window.runs = runs; window.since = performance.now(); };
for (const n of ['drawArrays', 'drawElementsInstanced']) { const draw = WebGL2RenderingContext.prototype[n]; WebGL2RenderingContext.prototype[n] = function (...a) { draws++; return draw.apply(this, a); }; }
// window.him: his place, distance, height (0: not there) as last drawn; window.looks: his face was turned to us; window.leg: angles of the leg in front
const find = WebGL2RenderingContext.prototype.getUniformLocation, four = WebGL2RenderingContext.prototype.uniform4f;
WebGL2RenderingContext.prototype.getUniformLocation = function (p, n) { const l = find.call(this, p, n); if (l) l.called = n; return l; };
WebGL2RenderingContext.prototype.uniform4f = function (l, ...v) { if (l?.called === 'him') window.him = v; if (l?.called === 'eyes' && v[0] >= 0) window.looks = true; if (l?.called === 'cell') window.cell = v[0] + v[1]; if (l?.called === 'bend' && Math.abs(cell - 1.42864) < 1e-4) window.leg = v; return four.call(this, l, ...v); };
const Ear = AudioContext; window.AudioContext = class extends Ear { constructor(...a) { super(...a); ears.push(this); } };
const play = AudioBufferSourceNode.prototype.start, stop = AudioBufferSourceNode.prototype.stop, link = AudioNode.prototype.connect; let last = null;
AudioNode.prototype.connect = function (to, ...a) { if (to instanceof AudioDestinationNode) last = this; return link.call(this, to, ...a); };
AudioBufferSourceNode.prototype.start = function (...a) { calls.push({loud: last.gain.value, seconds: this.buffer.duration}); return play.apply(this, a); };
AudioBufferSourceNode.prototype.stop = function (...a) { stopped++; return stop.apply(this, a); };
"""


def check(name, ok, info=''):
    print('ok  ' if ok else 'FAIL', name, info, flush=True)
    if not ok: bad.append(name)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(root)))
threading.Thread(target=server.serve_forever, daemon=True).start()
url = f'http://127.0.0.1:{server.server_port}/workshop/ElSilbon/index.html'
shown = "getComputedStyle(document.querySelector('canvas')).visibility"
still = "getComputedStyle(document.body).backgroundImage"
picture = lambda p: np.asarray(Image.open(io.BytesIO(p.screenshot())).convert('RGB'), float)
LONG, STAGES = 600, 8                                       # the default approach in seconds
START = 2000000 * LONG * 1000 + 8000                        # the theme starts with the first cloud moving away: his approach begins then
moment = lambda stage, part, side=0: ((2000000 + side) * LONG + (stage + part) * LONG / STAGES) * 1000

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='msedge', args=['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--mute-audio'])

    def page(size=(960, 540), block=None, context=None, start=None):
        p = (context or browser).new_page(**({} if context else dict(viewport=dict(width=size[0], height=size[1])))); p.errors = []
        p.on('pageerror', lambda e: p.errors.append(str(e))); p.add_init_script(host)
        if start is not None: p.add_init_script(f'at({start}, false)')
        if block: p.route(block, lambda r: r.abort())
        p.goto(url); return p
    ready = lambda p: p.wait_for_function(shown + "==='visible'", timeout=10000)
    choose = lambda p, i, v: p.evaluate('([id, value]) => on.change({id, value})', [i, v])

    p = page(start=START); ready(p)
    def look(stage, part, side=0): p.evaluate('ms => at(ms, false)', moment(stage, part, side)); p.wait_for_timeout(150); return picture(p)
    choose(p, 'fog', 0); choose(p, 'wind', 0)
    near = []
    for stage in range(STAGES): look(stage, .6); near.append(round(p.evaluate('him[2]'), 3))
    seen = [h for h in near if h]
    check('he is larger from stage to stage, and gone in between', seen == sorted(set(seen)) and len(seen) == 6 and seen[-1] > 5 * seen[0] and not near[0] and not near[3], near)
    way, legs = [], []                                      # he moves on step by step: never back, no jumps, his leg swings, and he stands still in the end
    for k in range(110): look(2, (18 + k * .2) / 75); way.append(p.evaluate('him[0]')); legs.append(p.evaluate('leg.slice(0, 3)'))
    step, swing = np.diff(way), np.ptp(legs, 0); check('he walks without jumps and never back', step.min() > -.002 and step.max() < .35 and way[-1] - way[0] > 5, (round(float(step.min()), 3), round(float(step.max()), 3), round(way[-1] - way[0], 1)))
    check('  thigh, knee and foot all move', swing[:2].min() > .4 and swing[2] > .25 and np.abs(np.diff(legs, axis=0)).max() < .6, swing.round(2))
    look(2, .55); a = p.evaluate('him[0]'); look(2, .65); check('  and then stands and watches', p.evaluate('him[0]') == a and p.evaluate('him[2]') > 0)
    look(2, .9); check('  and goes down between the plants', p.evaluate('him[2]') == 0)
    check('every other time he comes from the other side', np.abs(look(4, .6, 1) - look(4, .6))[:, 200:760].mean() > .8)
    dark, light = look(6, .999).mean(), look(6, .5).mean(); check('it is dark while he moves up', dark < .45 * light, (round(float(dark), 1), round(float(light), 1)))
    js = (root / 'workshop/ElSilbon/scene.js').read_text(encoding='utf-8'); stages = [[float(v) for v in c.split(',')] for c in re.findall(r'calls:\[([^\]]+)\]', js)]
    SONG, TAIL = 5.42 / .965, 3.3
    check('a whistle is over before the next begins', all(b - a > (SONG + TAIL) / 22.5 for c in stages for a, b in zip(c, c[1:])))
    odd = []                                                # with his mouth closed he cannot whistle; at the shortest, usual and longest approach
    for minutes in (3, 10, 60):
        p.evaluate('ms => at(ms, false)', 400000 * minutes * 60000 + 8000); choose(p, 'approach', 5); choose(p, 'approach', minutes); part = minutes * 60 / STAGES
        def looks(stage, second): p.evaluate('ms => { at(ms, false); }', (400000 * minutes * 60 + stage * part + second) * 1000); p.wait_for_timeout(120); p.evaluate('() => { looks = false; }'); p.wait_for_timeout(100); return p.evaluate('looks')
        for stage in (1, 2, 4):
            if any(looks(stage, c * part + s) for c in stages[stage] for s in (.1, SONG + .6)): odd.append((minutes, stage, 'too early'))
            if not looks(stage, stages[stage][-1] * part + 6.5 + 2.8): odd.append((minutes, stage, 'never'))
    check('he looks at you only after his last whistle', not odd, odd); p.evaluate('ms => at(ms, false)', START); choose(p, 'approach', 10)

    rates = []                                              # whoever watches does not touch the mouse: idle, but he still walks smoothly
    p.evaluate('on.idle(true)')
    for stage, second in ((0, 30), (4, 30)):
        p.evaluate('ms => at(ms, true)', START + (stage * 75 + second) * 1000); p.wait_for_timeout(300); p.evaluate("() => { window.seen = 0; const c = WebGL2RenderingContext.prototype.clear; if (!window.counts) { window.counts = true; WebGL2RenderingContext.prototype.clear = function (...a) { seen++; return c.apply(this, a); }; } }"); p.wait_for_timeout(2000); rates.append(p.evaluate('seen') / 2)
    p.evaluate('on.idle(false)'); p.evaluate('ms => at(ms, false)', START); check('idle: fewer pictures, but not while he walks', rates[0] < 27 and rates[1] > 38, rates)

    q = page(start=START + 5.3 * 75000); ready(q); q.wait_for_timeout(200); begins = q.evaluate('him[2]'); q.evaluate('ms => at(ms, false)', START + 6.6 * 75000); q.wait_for_timeout(200); check('whenever the theme starts, he starts far away', begins == 0 and 0 < q.evaluate('him[2]') < .1, (begins, q.evaluate('him[2]'))); q.close()

    # whoever closes a game must not find him suddenly in front of them
    look(2, .5); bright = picture(p).mean(); p.evaluate('on.pause(true)'); p.wait_for_timeout(150); p.evaluate('ms => at(ms, true)', moment(7, .5)); p.evaluate('on.pause(false)'); p.wait_for_timeout(150)
    seen, first = p.evaluate('him[2]'), picture(p).mean(); check('after a pause he is not suddenly there', seen == 0 and first < .45 * bright, (seen, round(float(first), 1), round(float(bright), 1)))
    look(7, .65); check('  he comes out of the dark', p.evaluate('him[2]') > 0 and picture(p).mean() > 2 * first)
    p.evaluate('on.pause(true)'); p.wait_for_timeout(150); p.evaluate('on.pause(false)'); p.wait_for_timeout(150); check('  a short pause changes nothing', p.evaluate('him[2]') > 0)
    choose(p, 'fog', 100); choose(p, 'wind', 100); look(6, .5); p.wait_for_timeout(200)

    p.evaluate('on.pause(true)'); p.wait_for_timeout(200); a = picture(p); n = p.evaluate('draws'); p.wait_for_timeout(700)
    check('nothing is drawn while paused', p.evaluate('draws') == n and (picture(p) == a).all())
    choose(p, 'fog', 0); p.wait_for_timeout(200); check('fog at 0 changes the picture', np.abs(picture(p) - a).max() > 8)
    choose(p, 'fog', 100); p.wait_for_timeout(200); check('  and it comes back the same', np.abs(picture(p) - a).max() < 3)
    p.evaluate('on.pause(false)'); p.evaluate('ms => at(ms, true)', moment(4, .28)); p.wait_for_timeout(200); a = picture(p); p.wait_for_timeout(1000)
    check('the scene moves', np.abs(picture(p) - a).mean() > .15, round(float(np.abs(picture(p) - a).mean()), 2))
    p.evaluate("for (const [id, value] of [['fps', 'x'], ['fog', null], ['wind', 1e9], ['volume', -5], ['approach', 0], ['approach', 'x'], ['whistle', 'maybe'], ['constructor', 1], ['nonsense', 1]]) on.change({id, value})"); p.wait_for_timeout(300)
    check('strange option values are harmless', not p.errors, p.errors); p.close()

    p = page(start=START); ready(p); p.wait_for_timeout(200)
    def whistles(stage, part, wait=500):
        p.evaluate('() => { calls.length = 0; }'); p.evaluate('ms => at(ms, true)', moment(stage, part) - 150); p.wait_for_timeout(wait); return p.evaluate('calls')
    def silence(): p.evaluate('on.pause(true)'); p.wait_for_timeout(260); p.evaluate('on.pause(false)'); p.wait_for_timeout(60)
    loud = []
    for i, c in enumerate(stages): got = whistles(i, c[0]); loud.append(round(got[0]['loud'], 4) if len(got) == 1 else -1); silence()
    check('each stage has its whistle', len(stages) == STAGES and min(loud) > 0, loud)
    check('the closer he is, the fainter it sounds', loud == sorted(loud, reverse=True) and loud[0] > 15 * loud[-1])
    check('no whistle between its moments', not whistles(3, .5))
    whistles(1, stages[1][0]); p.evaluate('stopped = 0; on.pause(true)'); p.wait_for_timeout(500)
    check('pausing ends the whistle and puts the sound to sleep', p.evaluate('stopped') == 1 and p.evaluate('ears[0].state') == 'suspended', p.evaluate('ears[0].state'))
    p.evaluate('on.pause(false)'); choose(p, 'whistle', False); check('switched off, he is silent', not whistles(2, stages[2][0]))
    choose(p, 'whistle', True); choose(p, 'volume', 0); check('  also with the volume at 0', not whistles(4, stages[4][0]))
    choose(p, 'volume', 100); more = whistles(5, stages[5][0]); check('  and comes back, louder with more volume', len(more) == 1 and more[0]['loud'] > 2 * loud[5], more)
    check('one sound output is enough', p.evaluate('ears.length') == 1 and not p.errors, p.errors); p.close()

    both = browser.new_context(viewport=dict(width=480, height=270)); pages = [page(context=both, start=START) for _ in range(2)]
    for q in pages: ready(q)
    pages[0].wait_for_timeout(2000)                         # loading the second page holds up the first for a second
    def together(stage):
        for q in pages: q.evaluate('() => { calls.length = 0; }')
        for q in pages: q.evaluate('ms => at(ms, true)', moment(stage, stages[stage][0]) - 200)
        pages[0].wait_for_timeout(600); return [len(q.evaluate('calls')) for q in pages]
    check('on two screens only one whistles', sorted(together(0)) == [0, 1]); first = 0 if pages[0].evaluate('calls.length') else 1
    pages[first].evaluate('on.pause(true)'); pages[0].wait_for_timeout(300); now = together(1); check('  and the other takes over when that one is covered', now[1 - first] == 1 and now[first] == 0, now)
    # a screen that is plugged in later takes over the approach, and he is not suddenly there either
    for q in pages: q.evaluate('ms => at(ms, false)', moment(6, .5))
    pages[0].wait_for_timeout(300); late = page(context=both, start=moment(6, .5)); ready(late); late.wait_for_timeout(200); hidden, dark = late.evaluate('him[2]'), picture(late).mean()
    late.evaluate('ms => at(ms, false)', moment(6, .62)); late.wait_for_timeout(200); shows = late.evaluate('him[2]'); check('a later screen joins the approach out of the dark', hidden == 0 and shows > .3 and dark < .5 * picture(late).mean(), (hidden, shows)); both.close()

    p = page((640, 360), start=START); ready(p); p.evaluate('ms => at(ms, false)', moment(6, .5)); p.wait_for_timeout(200); small = picture(p).mean(); p.set_viewport_size(dict(width=1280, height=720)); p.wait_for_timeout(300)
    check('a larger screen never goes black', abs(picture(p).mean() - small) < 6)
    p.evaluate("window.lost = document.querySelector('canvas').getContext('webgl2').getExtension('WEBGL_lose_context'); lost.loseContext()"); p.wait_for_timeout(300)
    check('a lost graphics card shows the still picture', p.evaluate(shown) == 'hidden' and 'image.webp' in p.evaluate(still))
    p.evaluate('lost.restoreContext()'); ready(p); p.wait_for_timeout(300); check('  and comes back', abs(picture(p).mean() - small) < 6 and not p.errors, p.errors); p.close()
    for size in ((1720, 720), (540, 960)):
        p = page(size, start=START); ready(p); p.evaluate('ms => at(ms, false)', moment(6, .5)); p.wait_for_timeout(200); a = picture(p); check(f'fills {size[0]} x {size[1]}', a[:, [0, -1]].max() > 4 and a.std() > 8 and not p.errors); p.close()
    for lacks in ('parts.webp', 'walk.bin'):
        p = page(block='**/' + lacks); p.wait_for_timeout(1500); check(f'without {lacks} the still picture stays', p.evaluate(shown) == 'hidden' and 'image.webp' in p.evaluate(still)); p.close()
    browser.close()
print('ALL PASSED' if not bad else f'{len(bad)} FAILED: {bad}'); sys.exit(bool(bad))
