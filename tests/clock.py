"""The clock styles on the desktop: size, place, language, hours, date and color, each at once and in every kind of look."""
from datetime import datetime
from pathlib import Path
import sys
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
shots = Path(sys.argv[1]) if len(sys.argv) > 1 else None

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='msedge')
    page = browser.new_page(viewport=dict(width=1920, height=1080))
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.route('https://arkuzo-ui.local/**', lambda r: r.fulfill(headers={'Access-Control-Allow-Origin': '*'}, path=root/'ui'/r.request.url.split('.local/')[1]))
    page.route('https://test.local/**', lambda r: r.fulfill(body='<meta charset=utf-8><body>', content_type='text/html'))
    page.clock.set_fixed_time(datetime(2026, 9, 24, 14, 8))      # a Thursday: the longest German date
    page.goto('https://test.local/')
    page.evaluate("""() => {
      window.chrome=window.chrome||{};
      chrome.webview=new EventTarget();
      chrome.webview.postMessage=d=>{if(d.type==='widgetBounds')window.bounds=d.bounds};
      window.arkuzo={onPause:()=>{},onOverlay:f=>window.config=f,onTelemetry:f=>window.tele=f};
      window.fetch=()=>new Promise(()=>{});
    }""")
    for f in ['clock-faces', 'overlay']:
        page.add_script_tag(path=str(root/f'ui/{f}.js'))
    page.wait_for_function("document.getElementById('arkuzo-global-overlay-host').shadowRoot.querySelector('link').sheet!==null")
    page.evaluate("window.sh=document.getElementById('arkuzo-global-overlay-host').shadowRoot")
    faces = [f[0] for f in page.evaluate('arkuzoClock.faces')]
    assert len(faces) == len(set(faces)) == 20, faces

    clock = lambda: page.evaluate("sh.querySelector('.ov-slot').innerText.replace(/\\s+/g,' ').trim()")
    def config(**c):
        page.evaluate('c=>config(c)', dict(dict(widgetStyle='Obsidian Glass', showClock=True, language='de', clockX=.5, clockY=.3, clockScale=1, clockHours='24', clockDate=True, clockColor=''), **c))

    for look in ['Obsidian Glass', 'Dark Gothic', 'Retro 95']:
        config(widgetStyle=look, clockFace='')
        page.wait_for_timeout(200)
        page.evaluate('document.fonts.ready')
        usual = page.evaluate('bounds.clock')
        for face in faces:
            config(widgetStyle=look, clockFace=face)
            page.evaluate('document.fonts.ready')
            sizes = []
            for scale in [.55, 1, 1.8]:
                for edge in [0, .5, 1]:
                    config(widgetStyle=look, clockFace=face, clockX=edge, clockY=edge, clockScale=scale)
                    b, over = page.evaluate("""() => {
                      const b=bounds.clock, box={l:b.x-1,t:b.y-1,r:b.x+b.w+1,b:b.y+b.h+1};
                      return [b, [...sh.querySelectorAll('.cf-d,.cf-t b,.cf svg')].filter(e=>{const r=e.getBoundingClientRect();
                        return r.width&&(r.left<box.l||r.top<box.t||r.right>box.r||r.bottom>box.b)}).length];
                    }""")
                    assert not over and b['x'] >= 0 and b['y'] >= 0 and b['x']+b['w'] <= 1920 and b['y']+b['h'] <= 1080, (look, face, scale, edge, b)
                sizes.append(b['w'])
            assert sizes[0] < sizes[1]*.62 and sizes[2] > sizes[1]*1.7, (look, face, sizes)
        config(widgetStyle=look, clockFace='Match the look')
        assert page.evaluate('bounds.clock') == usual, look      # back to exactly the usual clock

    # The same minute, but the hours, the date, the words and the color change at once.
    config(clockFace='Swiss')
    assert clock().replace(' ', '') == '14:08Donnerstag,24.Sept.', clock()
    config(clockFace='Swiss', clockHours='12', clockDate=False)
    assert clock().replace(' ', '') == '2:08', clock()
    config(clockFace='In words', clockDate=False)
    assert clock() == 'Vierzehn Uhr acht', clock()
    config(clockFace='In words', clockDate=False, language='en')
    assert clock() == 'Two oh eight', clock()
    config(clockFace='', clockHours='12', clockDate=False)
    assert clock().replace(' ', '') == '2:08', clock()
    for face in ['', 'Dial']:
        config(clockFace=face, clockColor='#ff0000')
        assert page.evaluate("getComputedStyle(sh.querySelector('.ov-clock-time,.cf')).color") == 'rgb(255, 0, 0)', face
    config(clockFace='Dial', clockColor='red"><b>')
    assert page.evaluate("getComputedStyle(sh.querySelector('.cf')).color") == 'rgb(255, 255, 255)'

    # In its usual place it leaves room for the PC statistics below, on a large and a small display.
    page.evaluate("tele({cpuName:'CPU',cpu:5,memUsed:8,memTotal:16,uptime:1,gpu:null,disks:[{name:'C:',total:9,free:4}],down:1,up:1,top:[],agents:[]})")
    for w, h in [(1920, 1080), (1366, 768)]:
        page.set_viewport_size(dict(width=w, height=h))
        for face in faces:
            config(clockFace=face, clockX=.82, clockY=.04, showPc=True, pcX=.8, pcY=.19)
            b = page.evaluate('bounds')
            c, p = b['clock'], b['pc']
            assert c['y']+c['h'] <= p['y'] or p['x']+p['w'] <= c['x'], (w, face, c, p)

    assert not errors, errors
    browser.close()

    # The picker of the Widgets page: a click sends the setting, white means the style's own color.
    page = pw.chromium.launch(channel='msedge').new_page(viewport=dict(width=1180, height=900))
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.route('https://ui.arkuzo.local/**', lambda r: r.fulfill(path=root/'ui'/r.request.url.split('.local/')[1].split('?')[0]))
    page.add_init_script("if(window===top){window.chrome=window.chrome||{};chrome.webview=new EventTarget();window.messages=[];chrome.webview.postMessage=d=>messages.push(d)}")
    page.goto('https://ui.arkuzo.local/index.html')
    page.evaluate("""d => chrome.webview.dispatchEvent(new MessageEvent('message',{data:{type:'state',data:d}}))""", dict(
        wallpapers=[dict(id='X', name='X', description='', isBuiltIn=True, options=[])], selectedId='X', favorites=[], ownOptions={}, options={},
        overlay=dict(showClock=True, clockX=.4, clockY=.3, clockScale=1, clockFace='', clockColor='', clockHours='24', clockDate=True, widgetStyle='Obsidian Glass'),
        monitors=[dict(device='D1', label='Display 1', isPrimary=True, width=1920, height=1080, x=0, y=0, enabled=True, paused=False, theme='X', ownTheme=False)],
        version='1.0.0', updateChannel='main', installedChannel='main', resolution='1920×1080', language='en', languageSetting='auto',
        rotation=dict(mode='off', favorites=False, shuffle=False, minutes=60, dayTheme='', nightTheme='', dayAt='07:00', nightAt='19:00', problem=''),
        performance=dict(quality='original', batteryMode='same', hasBattery=True, fps=0, fpsBy='')))
    page.get_by_role('tab', name='Widgets').or_(page.locator('.nav-tabs .seg-btn', has_text='Widgets')).first.click()
    tiles = page.locator('.clock-grid button')
    assert tiles.count() == 21
    assert page.locator('.clock-grid [aria-pressed=true]').get_attribute('aria-label') == 'Match the look'
    page.wait_for_timeout(900)
    cut = page.evaluate("""[...document.querySelectorAll('.clock-grid .cf')].filter(e=>{const a=e.getBoundingClientRect(),b=e.parentNode.getBoundingClientRect();
      return a.width<20||a.left<b.left||a.right>b.right||a.top<b.top||a.bottom>b.bottom}).map(e=>e.className)""")
    assert not cut, cut
    page.locator('.clock-grid [data-face=Dial]').click()
    page.get_by_role('switch', name='Show the date').click()
    sent = page.evaluate("messages.filter(m=>m.type==='setOverlay').map(m=>[m.id,m.value])")
    assert sent == [['clockFace', 'Dial'], ['clockDate', False]], sent
    assert page.locator('.clock-grid [aria-pressed=true]').get_attribute('aria-label') == 'Dial'
    if shots:
        page.wait_for_timeout(500)
        page.screenshot(path=shots/'picker.png')
    assert not errors, errors
print('clock ok')
