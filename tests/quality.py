"""Quality presets: what Balanced and Low change in every bundled theme, and that widgets, layout and High stay as they are.

Pass a folder to also save 1080p screenshots there."""
import base64, functools, http.server, json, sys, threading
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
shots = Path(sys.argv[1]) if len(sys.argv) > 1 else None
read = lambda p: (root / p).read_text(encoding='utf-8-sig')
bridge = '(function(){' + read('src/WallpaperHost.cs').split('return @"(function(){', 1)[1].split('})();";', 1)[0].replace('""', '"') + '})();'
widgets = '\n'.join(read(f'ui/{f}.js') for f in ('music', 'overlay'))
scaler = read('ui/render-scale.js')
mock = """
window.chrome = window.chrome || {};
chrome.webview = new EventTarget();
window.messages = [];
chrome.webview.postMessage = d => messages.push(d);
window.emit = data => chrome.webview.dispatchEvent(new MessageEvent('message', {data}));
"""
# Counts screen frames with at least one draw call, and resize events.
count = """
window.frames_ = 0; window.resizes = 0; let last;
addEventListener('resize', () => resizes++);
for (const c of [WebGLRenderingContext, WebGL2RenderingContext]) for (const n of ['drawArrays', 'drawArraysInstanced', 'drawElements', 'drawElementsInstanced']) {
  const draw = c.prototype[n];
  if (draw) c.prototype[n] = function (...a) { const t = document.timeline.currentTime; if (t !== last) { last = t; frames_++; } return draw.apply(this, a); };
}
"""
PRESETS = {'high': (1, 0), 'balanced': (.75, 30), 'low': (.5, 24)}
# theme: (render resolution follows the preset, frame rate follows the preset)
THEMES = {
    'wallpapers/ArkuzoSpace': (False, True), 'workshop/EmberTide': (True, True), 'workshop/LastTrain': (True, True),
    'wallpapers/Glasshouse': (True, True), 'workshop/Rhythm': (True, True), 'wallpapers/LiveWeather': (True, True), 'workshop/AlpineLake': (True, True), 'workshop/SlotCanyon': (True, True), 'workshop/RedField': (True, True), 'workshop/ThreeAM': (True, True), 'workshop/ElSilbon': (True, True),
    'workshop/DrownedVillage': (True, True), 'workshop/StormWatch': (True, True), 'workshop/DeadOak': (True, True), 'workshop/ForlornHope': (True, True), 'workshop/DeadAir': (True, True), 'workshop/ColdCan': (True, True), 'workshop/LastField': (True, True), 'workshop/Fjord': (True, True), 'workshop/LongGrass': (True, True), 'workshop/BlackFalls': (True, True), 'workshop/PineHollow': (True, True)}
OVERLAY = dict(showClock=True, clockX=.82, clockY=.04, showPc=True, pcX=.8, pcY=.19, showWeather=True, weatherX=.03, weatherY=.74,
               showAgents=True, agentsX=.03, agentsY=.04, showMusic=True, musicAlways=True, musicX=.39, musicY=.87)
bad = []


def check(name, ok, info=''):
    print('ok  ' if ok else 'FAIL', name, info)
    if not ok: bad.append(name)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


http.server.ThreadingHTTPServer.request_queue_size = 128            # a theme asks for more files at once than the usual five
server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(root)))
threading.Thread(target=server.serve_forever, daemon=True).start()
base = f'http://127.0.0.1:{server.server_port}/'


def manager(browser):
    page = browser.new_page(viewport={'width': 1060, 'height': 655}, reduced_motion='reduce')     # the pages slide otherwise
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.add_init_script(mock)
    page.goto((root / 'ui/index.html').as_uri())
    manifest = json.loads(read('workshop/EmberTide/octos.json'))
    item = dict(manifest, id='E', options=[dict(o, id=k, choices=o.get('options', [])) for k, o in manifest['options'].items()])
    perf = lambda **k: dict(dict(quality='high', batteryMode='run', hasBattery=False, fps=0, fpsBy=''), **k)
    page.evaluate("d => emit({type:'state',data:d})", dict(wallpapers=[item], selectedId='E', options={'fps': 60}, favorites=[], performance=perf()))
    hint = page.locator('#fps-hint')
    check('High shows no limit', not hint.is_visible())
    page.locator('#btn-settings').click()
    check('no battery, no battery setting', not page.locator('#battery-row').is_visible() and page.locator('#btn-quality').is_visible())
    page.locator('#btn-quality').focus()
    page.keyboard.press('Enter'); page.wait_for_function("document.activeElement.matches('.select-item')"); page.keyboard.press('ArrowDown'); page.keyboard.press('Enter')
    check('preset can be chosen with the keyboard', page.evaluate('messages.at(-1)') == dict(type='setPerformance', quality='balanced', batteryMode='run'))
    page.evaluate("d => emit({type:'performance',data:d})", perf(quality='balanced', fps=30, fpsBy='Balanced', hasBattery=True))
    page.locator('[data-tab=library]').click()
    check('limit is explained', hint.inner_text() == 'Limited to 30 by Balanced', hint.inner_text())
    slider = page.locator('input[aria-describedby=fps-hint]')
    check('the slider keeps the own value', slider.input_value() == '60')
    slider.fill('30')
    check('no hint at or below the limit', not hint.is_visible() and page.evaluate('messages.at(-1)') == dict(type='setOption', id='fps', value=30, theme='E'))
    slider.fill('48')
    page.locator('#btn-settings').click()
    check('settings show the version at the side', page.locator('#btn-check-update').is_visible())
    page.locator('#btn-battery').click()
    box = page.locator('#battery-wrap .select-menu').bounding_box()
    check('the battery menu fits the window', page.locator('#battery-row').is_visible() and box['y'] + box['height'] < 655, box)
    if shots: page.wait_for_timeout(400); page.screenshot(path=shots / 'settings.png')
    page.keyboard.press('Escape')
    check('Escape closes the menu', not page.locator('#battery-wrap .select-menu').is_visible())
    page.locator('#btn-battery').click(); page.get_by_text('Pause', exact=True).click()
    check('battery mode is sent with the preset', page.evaluate('messages.at(-1)') == dict(type='setPerformance', quality='balanced', batteryMode='pause'))
    page.evaluate("emit({type:'status',paused:true,pausedOnBattery:true})")
    check('the reason for the pause is shown', page.locator('#status-text').inner_text() == 'Paused on battery')
    check('manager has no errors', not errors, errors)
    page.close()


def limits(name, preset):
    manifest = json.loads(read(f'{name}/octos.json'))
    options = {k: {'value': o.get('value')} for k, o in manifest.get('options', {}).items()}
    if 'fps' in options:
        options['fps']['value'] = min(60, PRESETS[preset][1] or 60)
    return options


def start(ctx, name, preset='high', paused=False, plain=False):
    page = ctx.new_page()
    page.errors = []
    page.on('pageerror', lambda e: page.errors.append(str(e)))
    page.clock.set_fixed_time('2026-12-26T12:22:00')      # a new minute changes the width of the clock
    page.add_init_script(mock + '{' + count + '}\n' + bridge + '\n' + ('' if plain else scaler) + '\n' + widgets)
    scale = PRESETS[preset][0]
    page.goto(f'{base}{name}/index.html?v=1' + ('' if scale == 1 else f'&arkuzoScale={scale}'))
    if not plain: page.evaluate("s => emit({type:'quality',scale:s})", scale)
    page.evaluate("d => emit({type:'options',data:d})", limits(name, preset))
    page.evaluate("d => emit({type:'overlay',data:d})", OVERLAY)
    page.evaluate("p => emit({type:'pause',paused:p})", paused)
    page.wait_for_timeout(2500)
    return page


def choose(page, name, preset):
    page.evaluate("s => emit({type:'quality',scale:s})", PRESETS[preset][0])
    options = limits(name, preset)
    if 'fps' in options: page.evaluate("v => emit({type:'option',id:'fps',value:v})", options['fps']['value'])


def fps(page):
    page.wait_for_timeout(300)
    return round(page.evaluate("async () => { const f = frames_, t = performance.now(); await new Promise(r => setTimeout(r, 1500)); return (frames_ - f) * 1000 / (performance.now() - t); }"))


def state(page):
    """Everything that must not move, and the canvas pixels."""
    page.evaluate("messages.length = 0; emit({type:'requestBounds'})")
    page.wait_for_timeout(1100)       # the music widget reports its place once a second
    return page.evaluate("""() => {
      const b = messages.findLast(m => m.type === 'widgetBounds'), p = messages.findLast(m => m.type === 'musicPoll'), box = e => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; };
      const canvases = [...document.querySelectorAll('canvas')];
      return {fixed: JSON.stringify([b, canvases.map(box), innerWidth, innerHeight]), card: p && JSON.stringify([p.x, p.y, p.w, p.h]), widgets: Object.values(b.bounds).filter(x => x.visible).length, dpr: b.dpr, size: canvases.map(c => [c.width, c.height])};
    }""")


def blank(page):
    """True if the picture behind the widgets is one flat colour."""
    png = page.screenshot(clip={'x': 500, 'y': 200, 'width': 700, 'height': 500})
    return len(png) < 6000


def snapshot(page):
    """How far the still for the Widgets page is from the screen (0-255), or None if there is none."""
    url = page.evaluate("new Promise(r => arkuzo.picture(r))")
    if not url: return None
    page.evaluate("document.getElementById('arkuzo-global-overlay-host').style.visibility = 'hidden'")
    screen = 'data:image/png;base64,' + base64.b64encode(page.screenshot()).decode()
    page.evaluate("document.getElementById('arkuzo-global-overlay-host').style.visibility = ''")
    return round(page.evaluate("""async urls => {
      const [a, b] = await Promise.all(urls.map(async u => { const i = Object.assign(new Image, {src: u}); await i.decode(); const c = new OffscreenCanvas(32, 18).getContext('2d'); c.imageSmoothingQuality = 'high'; c.drawImage(i, 0, 0, 32, 18); return c.getImageData(0, 0, 32, 18).data; }));
      return a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0) / a.length;
    }""", [url, screen]), 1)


def theme(browser, name, resolution, rate, factor):
    label = f'{name.split("/")[1]} at {round(factor * 100)}%'
    ctx = browser.new_context(viewport={'width': 1920, 'height': 1080}, device_scale_factor=factor)
    ctx.route(lambda u: '127.0.0.1' not in u, lambda r: r.abort())
    old = start(ctx, name, plain=True)
    before = state(old); old.close()
    page = start(ctx, name)
    high = state(page); high_fps = fps(page)
    check(f'{label}: High is as before', high == before, (high['size'], f'{high_fps} FPS'))
    check(f'{label}: all widgets are shown', high['widgets'] == 5 and high['card'] and high['dpr'] == factor, high['widgets'])
    off = snapshot(page)
    check(f'{label}: the still is the wallpaper', off is not None and off < 12, off)
    page.evaluate("emit({type:'pause',paused:true})"); page.wait_for_timeout(300)
    page.evaluate("window.got = null; arkuzo.picture(u => got = u); setTimeout(() => emit({type:'pause',paused:false}), 100)"); page.wait_for_timeout(1700)
    check(f'{label}: a covered wallpaper gives one too', page.evaluate('got && got.length') )
    folder = shots if factor == 1 else None
    if folder: page.screenshot(path=folder / f'{name.split("/")[1]}-high.png')
    sizes = {}
    for preset in ('balanced', 'low', 'high'):
        choose(page, name, preset)
        page.wait_for_timeout(500)
        now, speed = state(page), fps(page)
        sizes[preset] = now['size']
        check(f'{label}: {preset} keeps widgets and layout', (now['fixed'], now['card']) == (high['fixed'], high['card']))
        scale, cap = PRESETS[preset]
        if name.endswith('Rhythm'):         # draws at most 1920 pixels wide and at 1.25 of the page size
            want = [[min(1920, round(1920 * min(1.25, factor * scale))), min(1080, round(1080 * min(1.25, factor * scale)))]]
        else:
            want = [[round(w * scale), round(h * scale)] for w, h in high['size']] if resolution else high['size']
        check(f'{label}: {preset} resolution', now['size'] == want, now['size'])
        limit = cap if rate and cap else 60
        check(f'{label}: {preset} frame rate', limit * .75 <= speed <= limit + 3, f'{speed} FPS')
        if folder and preset != 'high': page.screenshot(path=folder / f'{name.split("/")[1]}-{preset}.png')
    check(f'{label}: resized only if it helps', page.evaluate('resizes') == (3 if resolution else 0), page.evaluate('resizes'))
    if factor == 1:
        page.evaluate("emit({type:'pause',paused:true})"); page.wait_for_timeout(300)
        still = page.locator('canvas').first.evaluate('c => c.width'); n = page.evaluate('frames_')
        choose(page, name, 'low'); page.wait_for_timeout(400)
        check(f'{label}: still picture stays while paused', not blank(page) and page.locator('canvas').first.evaluate('c => c.width') == still, page.evaluate('frames_') - n)
        page.evaluate("emit({type:'pause',paused:false})"); page.wait_for_timeout(700)
        check(f'{label}: new preset applies on resume', state(page)['size'] == sizes['low'] and not blank(page))
    if factor == 1:                     # battery mode goes from Save power to Pause: the limit ends as the pause begins
        page.evaluate("emit({type:'pause',paused:true}); emit({type:'quality',scale:1})"); page.wait_for_timeout(400)
        check(f'{label}: pausing keeps the picture when the limit ends', not blank(page) and state(page)['size'] == sizes['low'])
        page.evaluate("emit({type:'pause',paused:false})"); page.wait_for_timeout(400)
        check(f'{label}: full resolution returns with the theme', state(page)['size'] == high['size'])
        choose(page, name, 'low')
    check(f'{label}: the theme sees the real ratio at High only', page.evaluate('devicePixelRatio') == factor * (.5 if factor == 1 else 1))
    check(f'{label}: no errors', not page.errors, page.errors)
    page.close()
    if factor == 1:
        for preset in ('high', 'low'):
            page = start(ctx, name, preset, paused=True)
            now = state(page)
            check(f'{label}: starts paused at {preset} with a picture', not blank(page) and now['size'] == sizes[preset] and now['fixed'] == high['fixed'], now['size'])
            page.close()
    ctx.close()


def imported(browser):
    page = browser.new_page(viewport={'width': 1920, 'height': 1080})
    page.add_init_script(mock + bridge + '\n' + scaler)
    page.route('**/plain.html*', lambda r: r.fulfill(content_type='text/html', body="""<body style="margin:0"><canvas></canvas><script>
      const c = document.querySelector('canvas'), size = () => { c.width = innerWidth * devicePixelRatio; c.height = innerHeight * devicePixelRatio; }; size(); addEventListener('resize', size);</script>"""))
    page.goto(base + 'plain.html?v=1&arkuzoScale=0.5')
    page.evaluate("emit({type:'quality',scale:.5})")
    width = "document.querySelector('canvas').clientWidth"
    check('a canvas without a CSS size still fills the screen', page.evaluate(width) == 1920)
    page.evaluate("emit({type:'quality',scale:.75})")
    check('also after a live change', page.evaluate(width) == 1920)
    page.close()


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='msedge', args=['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'])
    only = sys.argv[2:]
    if not only or 'settings' in only: manager(browser); imported(browser)
    for name, (resolution, rate) in THEMES.items():
        if only and name.split('/')[1] not in only: continue
        for factor in (1, 1.5): theme(browser, name, resolution, rate, factor)
    browser.close()
print('FAILED ' + str(bad) if bad else 'Quality preset checks passed.')
sys.exit(bool(bad))
