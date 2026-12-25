"""Glasshouse: draws, pause, fountain, live weather (faked answers), offline, option changes, texture memory, context loss."""
import http.server, threading, functools, hashlib, io, sys, time
from pathlib import Path
from PIL import Image, ImageChops
from playwright.sync_api import sync_playwright
class Q(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Q, directory=str(Path(__file__).resolve().parent.parent / 'wallpapers')))
threading.Thread(target=srv.serve_forever, daemon=True).start()
HOOK = """window.__d=0;window.__tex=0;const P=WebGL2RenderingContext.prototype;for(const n of ['drawArrays','drawArraysInstanced']){const A=P[n];P[n]=function(...a){__d++;window.__gl=this;return A.apply(this,a)}}
const T=P.texImage2D;P.texImage2D=function(...a){if(a[6]&&a[6].width>1400){__tex++;window.__w=a[6].width}if(a[5]&&a[5].width>1400){__tex++;window.__w=a[5].width}return T.apply(this,a)};const D=P.deleteTexture;P.deleteTexture=function(x){__tex--;return D.call(this,x)};
window.arkuzo={onPause:f=>{window.__pause=f;f(false)},onIdle:f=>window.__idle=f,onOverlay:f=>window.__over=f};window.octos={UserOptions:function(){this.on=(n,f)=>{window.__opt=f}}};"""
RULES = """()=>{const bad=[],A=(ok,why)=>ok||bad.push(why),H=36e5,m=new Date().setHours(0,0,0,0),at=(h,r,s)=>Sky.light(m+h*H,r&&m+r*H,s&&m+s*H);
for(const [r,s] of [[],[8.2,16.2],[4.8,21.6]]){let p=null;for(let h=0;h<24;h+=.02){const q=at(h,r,s);A(Math.abs(Object.values(q).reduce((a,b)=>a+b)-1)<1e-9,'sum '+h);if(p)for(const k in q)A(Math.abs(q[k]-p[k])<.05,'jump '+h);p=q}}
A(at(3).night===1&&at(13).midday===1&&at(23.5).night===1,'default day');A(at(12,8,16).midday===1&&at(17.5,8,16).night===1,'winter day');
A(JSON.stringify(Sky.light(m+13*H,m-72*H+8*H,m-72*H+16*H))===JSON.stringify(at(13,8,16)),'old answer');
for(let c=0;c<100;c++)A(Object.values(Sky.fromCode(c)).every(Number.isFinite),'code '+c);
A(!Sky.fromCode(0).grey&&Sky.fromCode(65).rain>Sky.fromCode(61).rain&&Sky.fromCode(75).snow>1&&Sky.fromCode(96).storm===1&&Sky.fromCode(48).fog===1,'codes');return bad.slice(0,5)}"""
calls = []; answer = {'code': 63, 'ok': True}
def api(route):
    u = route.request.url; calls.append(u)
    if not answer['ok']: return route.abort()
    if 'open-meteo' in u:
        m = int(time.time()) // 86400 * 86400
        return route.fulfill(json={'current': {'weather_code': answer['code']}, 'daily': {'sunrise': [m + 7 * 3600], 'sunset': [m + 16 * 3600]}}, headers={'access-control-allow-origin': '*'})
    if 'ipwho' in u: return route.fulfill(json={'success': False}, headers={'access-control-allow-origin': '*'})  # refused: the second service answers
    return route.fulfill(json={'latitude': 50.1, 'longitude': 8.7}, headers={'access-control-allow-origin': '*'})
bad = []
def check(name, ok, info=''): print('ok  ' if ok else 'FAIL', name, info); bad.append(name) if not ok else None
with sync_playwright() as pw:
    b = pw.chromium.launch(channel='msedge', args=['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'])
    cx = b.new_context(viewport={'width': 1920, 'height': 1080}); cx.route(lambda u: '127.0.0.1' not in u, api)
    p = cx.new_page(); errs = []
    missing = []; p.on('response', lambda r: missing.append(r.url) if r.status >= 400 else None)
    p.on('pageerror', lambda e: errs.append(str(e))); p.on('console', lambda m: errs.append(m.text) if m.type in ('error', 'warning') else None)
    p.add_init_script(HOOK); url = f'http://127.0.0.1:{srv.server_port}/Glasshouse/index.html'; p.goto(url)
    vis = lambda: p.evaluate("document.querySelector('canvas').style.visibility")
    wait = lambda: p.wait_for_function("document.querySelector('canvas').style.visibility==='visible'", timeout=15000)
    n = lambda ms: (p.evaluate('__d=0'), p.wait_for_timeout(ms), p.evaluate('__d'))[2]
    shot = lambda: hashlib.md5(p.screenshot()).hexdigest()
    opt = lambda k, v: p.evaluate('([id,value])=>__opt({id,value})', [k, v])
    wait(); r = p.evaluate(RULES); check('time and weather rules', not r, r); check('starts', True, f"{round(p.evaluate('performance.now()'))} ms, layer width {p.evaluate('window.__w')}")
    p.wait_for_timeout(800); check('auto weather asks once', sum('open-meteo' in c for c in calls) == 1, calls[:2]); check('refused location service skipped', any('geojs' in c for c in calls), calls); check('live answer used', p.evaluate("Sky.now()&&Sky.now().code") == 63)
    p.wait_for_timeout(7000); check('only used layers stay loaded', p.evaluate('__tex') <= 3, p.evaluate('__tex'))
    k = n(1000); check('draws', k > 100, k); p.evaluate('__idle(true)'); i = n(1000); check('idle slower', i < k * .7, i); p.evaluate('__idle(false);__pause(true)')
    p.wait_for_timeout(300); check('no draws while paused', n(1500) == 0); x = shot(); c0 = len(calls)
    opt('time', 'Night'); opt('weather', 'Clear'); p.wait_for_timeout(1500); check('change while paused shows', shot() != x); check('still paused', n(700) == 0); check('no request while paused', len(calls) == c0)
    for a in (('weather', 'nope'), ('fps', 'x'), ('fps', ''), ('camera', None), ('other', 1), ('location', '{bad'), ('location', '')): opt(*a)
    opt('weather', 'Clear')
    p.evaluate('__pause(false)'); check('resumes', n(1000) > 100)
    c0 = len(calls); opt('location', '{"lat":59.9,"lon":10.7,"name":"Oslo"}'); p.wait_for_timeout(300); check('fixed weather sends nothing', len(calls) == c0)
    answer['code'] = 95; opt('weather', 'Auto (Live)'); p.wait_for_timeout(800); check('new place asked', len(calls) == c0 + 1 and '59.9' in calls[-1]); check('storm arrives', p.evaluate('Sky.now().code') == 95)
    for w in ('Snow', 'Fog', 'Cloudy', 'Clear', 'Thunderstorm', 'Rain'):
        for t in ('Morning', 'Midday', 'Evening', 'Night'): opt('weather', w); opt('time', t); p.wait_for_timeout(60)
    opt('time', 'Midday'); p.wait_for_timeout(8000); check('no layer leak after 24 quick changes', p.evaluate('__tex') <= 2, p.evaluate('__tex'))
    # Fountain: off takes the stone, its water and its reflection away, on brings back exactly the same picture, also while paused.
    seen = lambda: Image.open(io.BytesIO(p.screenshot())).convert('RGB')
    apart = lambda a, b: max(high for _, high in ImageChops.difference(a, b).getextrema())     # the browser may round a color differently
    draws = lambda: (p.evaluate('__d=0'), p.evaluate("dispatchEvent(new Event('resize'))"), p.wait_for_timeout(400), p.evaluate('__d'))[3] // 2
    opt('weather', 'Clear'); p.evaluate('__pause(true)'); opt('weather', 'Clear'); p.wait_for_timeout(1500); w = draws(); x = seen()
    opt('fountain', False); p.wait_for_timeout(1500); y = seen(); check('fountain off while paused', apart(x, y) > 60 and draws() == w - 3, (w, draws())); check('no layer leak without fountain', p.evaluate('__tex') <= 2, p.evaluate('__tex'))
    for v in (True, False, True, False, True): opt('fountain', v)
    p.wait_for_timeout(2500); y = seen(); check('fountain back on', apart(x, y) < 5 and draws() == w, (apart(x, y), draws()))
    p.evaluate('__pause(false)'); opt('fountain', False); opt('time', 'Night'); p.wait_for_timeout(6000); check('fountain off while running', p.evaluate('__tex') <= 2 and n(500) > 40, p.evaluate('__tex'))
    p.set_viewport_size({'width': 1280, 'height': 1600}); p.wait_for_timeout(700); check('portrait resize', n(500) > 40, p.evaluate('window.__w')); p.set_viewport_size({'width': 1920, 'height': 1080}); p.wait_for_timeout(500)
    p.evaluate("window.__x=__gl.getExtension('WEBGL_lose_context');__x.loseContext()"); p.wait_for_timeout(300); check('context lost shows still', vis() == 'hidden' and n(300) == 0)
    p.evaluate('__x.restoreContext()'); wait(); check('context restored', n(1000) > 100 and p.evaluate('__gl.getError()') == 0); check('no errors', not errs, (errs[:3], missing))
    p.close(); answer['ok'] = False; cx.clear_cookies(); p = cx.new_page(); p.add_init_script('localStorage.clear();' + HOOK); p.goto(url); wait(); p.wait_for_timeout(500)
    check('offline still runs', n(800) > 80 and p.evaluate('Sky.now()') is None); b.close()
print('FAILED ' + str(bad) if bad else 'Glasshouse checks passed.'); sys.exit(bool(bad))
