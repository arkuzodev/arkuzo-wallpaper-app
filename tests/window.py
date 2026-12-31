"""The Widgets page and the German window, on the real settings page with a simulated host."""
import json
import re
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
mock = """
window.chrome = window.chrome || {};
if (window === top) {
  chrome.webview = new EventTarget();
  window.messages = [];
  chrome.webview.postMessage = d => messages.push(d);
  window.emit = data => chrome.webview.dispatchEvent(new MessageEvent('message', {data}));
}
"""
# Shown the same in both languages: names, units and words German uses too.
SAME = set('''ARKUZO|Arkuzo|Widgets|Workshop|HEX|Default|Name|Online|Arkuzo Space|Ember Tide|Glasshouse|Last Train|Live Weather|Rhythm|
Singularity|Gargantua|Cryo Rift|Abyssal Violet|Solar Rift|Crimson Pulse|Emerald Nova|Astral Silver|Rainbow RGB|
Obsidian Glass|Dark Gothic|Kawaii Pastel|Soft Cloud|Cyberpunk HUD|CRT Terminal|Frutiger Aero|Y2K Chrome|Neo-Brutalist|Retro 95|
Celsius (°C)|Fahrenheit (°F)|Berlin, Germany'''.replace('\n', '').split('|'))


def themes():
    found = []
    for folder in sorted((root / 'wallpapers').iterdir()):
        manifest = folder / 'octos.json'
        if not manifest.exists():
            continue
        m = json.loads(manifest.read_text(encoding='utf-8-sig'))
        options = [dict(id=k, label=v.get('label', k), type=v.get('type', 'checkbox'), value=v.get('value'), min=v.get('min', 0),
                        max=v.get('max', 100), step=v.get('step', 1), choices=v.get('options', []))
                   for k, v in (m.get('options') or m.get('prefs') or {}).items()]
        found.append(dict(id=folder.name, name=m['name'], description=m.get('description', ''), isBuiltIn=True, options=options))
    return found


def display(n):
    return dict(device='D%d' % n, label='Display %d' % n, isPrimary=n == 1, width=1920, height=1080, x=0, y=0,
                enabled=True, paused=False, theme=wallpapers[0]['id'], ownTheme=False)


def serve(route):
    host, path = re.match(r'https://([^/]+)/([^?]*)', route.request.url).groups()
    f = root / ('wallpapers' if host == 'arkuzo.local' else 'ui') / path
    route.fulfill(path=f) if f.is_file() else route.fulfill(status=404)


wallpapers = themes()
overlay = dict(showClock=True, clockX=.05, clockY=.05, clockScale=1, showPc=False, showWeather=False, showGpu=False, showAgents=False,
               showMusic=False, weatherUnits='Celsius (°C)', weatherLocation='', glassOpacity=74, widgetScale=100, widgetStyle='Obsidian Glass')
state = dict(wallpapers=wallpapers, selectedId=wallpapers[0]['id'], favorites=[], ownOptions={}, overlay=overlay,
             options={o['id']: o['value'] for o in wallpapers[0]['options']}, monitors=[display(1), display(2)],
             version='1.0.0', updateChannel='main', installedChannel='main', resolution='1920×1080', language='en', languageSetting='auto',
             rotation=dict(mode='off', favorites=False, shuffle=False, minutes=60, dayTheme='', nightTheme='', dayAt='07:00', nightAt='19:00', problem=''),
             performance=dict(quality='original', batteryMode='same', hasBattery=True, fps=0, fpsBy=''))

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='msedge')
    page = browser.new_page(viewport={'width': 1180, 'height': 780})
    page.set_default_timeout(5000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.route(re.compile(r'https://[a-z.-]*arkuzo[a-z.-]*\.local/.*'), serve)
    page.add_init_script(mock)
    page.goto('https://ui.arkuzo.local/index.html')

    def show(**more):
        page.evaluate("d => emit({type:'state',data:d})", dict(state, **more))

    def sent(kind='setOverlay'):
        return page.evaluate("k => messages.filter(m => m.type === k)", kind)

    # ---------- Widgets page ----------
    show()
    page.locator('[data-tab=widgets]').click()
    cards = page.locator('.wg-card')
    assert cards.count() == 7
    assert page.locator('#wg-count').inner_text() == '1 of 7 on'
    clock = page.locator('.wg-box[aria-label=Clock]')
    clock.wait_for()
    # The clock's settings are longer than the window: the panel must scroll to its last entry.
    page.locator('#inspector-scroll').hover()
    page.mouse.wheel(0, 5000)
    page.wait_for_function("document.querySelector('.wg-card:last-of-type').getBoundingClientRect().bottom <= innerHeight && document.getElementById('inspector-scroll').scrollTop > 0")
    page.mouse.wheel(0, -5000)
    page.wait_for_function("document.getElementById('inspector-scroll').scrollTop === 0")

    # Switch a widget on: it is sent, counted, selected and appears in the preview.
    cards.nth(2).locator('.toggle').click()
    assert sent()[-1] == dict(type='setOverlay', id='showGpu', value=True)
    assert page.locator('#wg-count').inner_text() == '2 of 7 on'
    page.locator('.wg-box[aria-label="Graphics card"]').wait_for()
    assert cards.nth(2).locator('.toggle').get_attribute('aria-checked') == 'true'

    # Drag: the widget follows, and the last message holds the final place.
    box = clock.bounding_box()
    x, y = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 120, y + 90, steps=6)
    page.mouse.up()
    page.wait_for_timeout(300)
    after = clock.bounding_box()
    assert abs(after['x'] - box['x'] - 120) < 3 and abs(after['y'] - box['y'] - 90) < 3, (box, after)
    ids = [m['id'] for m in sent()]
    assert 'clockX' in ids and 'clockY' in ids, ids
    place = {m['id']: m['value'] for m in sent()}
    assert .05 < place['clockX'] < 1 and .05 < place['clockY'] < 1, place

    # Arrow keys move it too, and nothing leaves the screen.
    clock.focus()
    for _ in range(3):
        page.keyboard.press('ArrowRight')
    page.wait_for_timeout(200)
    assert clock.bounding_box()['x'] > after['x']
    page.mouse.move(x + 120, y + 90)
    box = clock.bounding_box()
    page.mouse.move(box['x'] + 5, box['y'] + 5)
    page.mouse.down()
    page.mouse.move(5, 5, steps=5)
    page.mouse.up()
    page.wait_for_timeout(200)
    stage, box = page.locator('#wg-stage').bounding_box(), clock.bounding_box()
    assert box['x'] >= stage['x'] - 2 and box['y'] >= stage['y'] - 2, 'stays on the screen'

    # Dragging catches the lines Arrange has: here the middle of the screen, then the edge of the graphics card widget.
    def drag_to(left, top):
        box = clock.bounding_box()
        page.mouse.move(box['x'] + 5, box['y'] + 5)
        page.mouse.down()
        page.mouse.move(left + 5, top + 5, steps=5)
        lines = page.locator('.wg-guide:visible').count()
        page.mouse.up()
        page.wait_for_timeout(200)
        assert page.locator('.wg-guide:visible').count() == 0
        return clock.bounding_box(), lines
    middle = stage['x'] + (stage['width'] - box['width']) / 2
    box, lines = drag_to(middle + 5, stage['y'] + stage['height'] * .7)
    assert abs(box['x'] - middle) < 1 and lines == 1, (box, middle, lines)
    gpu = page.locator('.wg-box[aria-label="Graphics card"]').bounding_box()
    box, lines = drag_to(gpu['x'] - 5, gpu['y'] + gpu['height'] + 5)
    assert abs(box['x'] - gpu['x']) < 1 and abs(box['y'] - gpu['y'] - gpu['height']) < 1 and lines == 2, (box, gpu, lines)
    box, lines = drag_to(middle + 40, stage['y'] + stage['height'] * .7)
    assert abs(box['x'] - middle - 40) < 1 and lines == 0, 'free between the lines'

    # Pulled at its edge the clock gets a shape of its own, at the corner another size, and a double-click undoes the shape.
    def pull(px, py, dx, dy):
        page.mouse.move(px, py)
        page.mouse.down()
        page.mouse.move(px + dx, py + dy, steps=6)
        page.mouse.up()
        page.wait_for_timeout(250)
        return clock.bounding_box()
    before, _ = drag_to(stage['x'] + 60, stage['y'] + stage['height'] * .55)
    wide = pull(before['x'] + before['width'] - 1, before['y'] + before['height'] / 2, 77, 0)
    assert abs(wide['width'] - before['width'] - 77) < 2 and abs(wide['height'] - before['height']) < 2 and abs(wide['x'] - before['x']) < 1, (before, wide)
    tall = pull(wide['x'] + wide['width'] / 2, wide['y'] + 1, 0, -40)
    assert abs(tall['height'] - wide['height'] - 40) < 2 and abs(tall['y'] - wide['y'] + 40) < 2 and abs(tall['width'] - wide['width']) < 1, (wide, tall)
    big = pull(tall['x'] + tall['width'] - 3, tall['y'] + tall['height'] - 3, 40, 40)
    assert big['width'] > tall['width'] + 20 and abs(big['width'] / big['height'] - tall['width'] / tall['height']) < .1, (tall, big)
    clock.focus()
    page.keyboard.press('Shift+ArrowRight')
    page.wait_for_timeout(200)
    assert clock.bounding_box()['width'] > big['width'] + 2
    shape = {m['id']: m['value'] for m in sent()}
    assert shape['clockW'] > 1 and shape['clockH'] > .3 and shape['clockScale'] > 1, shape
    page.get_by_role('button', name='Back to the usual shape').click()
    page.wait_for_timeout(250)
    assert {m['id']: m['value'] for m in sent()}['clockW'] == 0 and page.locator('.wg-form').count() == 0
    box = clock.bounding_box()
    box = pull(box['x'] + box['width'] - 1, box['y'] + box['height'] / 2, 50, 0)
    page.mouse.dblclick(box['x'] + box['width'] - 1, box['y'] + box['height'] / 2)
    page.wait_for_timeout(250)
    assert {m['id']: m['value'] for m in sent()}['clockW'] == 0

    # The profile switcher shows the saved profiles in the preview.
    cards.nth(6).locator('.toggle').click()
    page.evaluate("d => emit({type:'widgetProfiles',data:d})", [dict(name=n, widgets=['clock'], apps=[], current=n == 'Work') for n in ('Work', 'Play')])
    inside = page.frame_locator('#wg-stage iframe')
    inside.locator('.pf-row').nth(1).wait_for()
    assert inside.locator('.pf-row').all_inner_texts() == ['Work', 'Play'] and inside.locator('.pf-row.current').count() == 1
    cards.nth(6).locator('.toggle').click()

    # The other display shows only its own widgets.
    page.locator('#wg-screens button').nth(1).click()
    page.wait_for_timeout(300)
    assert not clock.is_visible()
    show(monitors=[display(1)])
    assert not page.locator('#wg-screens').is_visible()

    # ---------- German ----------
    page.locator('#btn-settings').click()
    page.locator('[data-language=de]').click()
    assert sent('setLanguage')[-1]['value'] == 'de'
    german = dict(language='de', languageSetting='de')
    for theme in wallpapers:
        show(selectedId=theme['id'], options={o['id']: o['value'] for o in theme['options']}, **german)
        page.wait_for_timeout(30)
    assert page.locator('[data-tab=library]').inner_text() == 'Bibliothek'
    for i in range(6):
        page.locator('[data-tab=widgets]').click()
        cards.nth(i).locator('.wg-pick').click()
        page.wait_for_timeout(30)
    assert page.locator('#wg-count').inner_text() == '1 von 7 an'
    page.wait_for_timeout(300)
    known = page.evaluate("Object.values(arkuzoGerman.text)")
    left = [t for t in page.evaluate("Object.keys(untranslated)") if t not in SAME and t not in known
            and not re.fullmatch(r'(Bildschirm \d|[\d×· ]+Position .*|#[0-9A-F]{6}.*|v?[\d.]+|\d von \d an|Aktiv · .*|Regenbogen für .*|.* % Helligkeit|.*#[0-9A-Fa-f]{6}.*)', t)]
    assert not left, 'without German text: ' + json.dumps(left, ensure_ascii=False)

    # Names chosen by people stay as they are, and nothing is wider than the window.
    show(wallpapers=[dict(wallpapers[0], name='Rain')] + wallpapers[1:], **german)
    assert page.locator('#insp-title').inner_text() == 'Rain' and page.locator('.wp-name').first.text_content() == 'Rain'
    page.set_viewport_size({'width': 900, 'height': 600})
    for tab in ['[data-tab=library]', '[data-tab=widgets]', '[data-tab=workshop]', '#btn-settings']:
        page.locator(tab).click()
        page.wait_for_timeout(100)
        wide = page.evaluate("""[...document.querySelectorAll('button, .opt-label, .settings-sub')].filter(e => e.offsetWidth && !e.closest('.wg-box, #wg-stage')
            && (e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).display !== 'inline' && getComputedStyle(e).textOverflow !== 'ellipsis' || e.getBoundingClientRect().right > innerWidth + 1)).map(e => e.outerHTML.slice(0, 120))""")
        assert not wide, (tab, wide)

    # Back to English reloads the page with English texts.
    with page.expect_navigation():
        show()
    show()
    assert page.locator('[data-tab=library]').inner_text() == 'Library'
    # Every icon that is used exists, and an open menu is above the rows that follow it.
    missing = page.evaluate("[...document.querySelectorAll('[data-icon]')].filter(e => !getComputedStyle(e).getPropertyValue('--icon')).map(e => e.dataset.icon)")
    assert not missing, missing
    page.locator('#btn-settings').click()
    page.locator('#btn-quality').click()
    page.wait_for_timeout(300)
    assert page.evaluate("[...document.querySelectorAll('#quality-wrap .select-item')].every(e => { const r = e.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === e; })")
    page.keyboard.press('Escape')

    # Quick clicks through the pages: the last one wins, and no motion is left running. Without animations the page is there at once.
    for motion in 'no-preference', 'reduce':
        page.emulate_media(reduced_motion=motion)
        turned = page.evaluate("()=>{for(const t of ['widgets','settings','library','workshop'])document.querySelector(`[data-tab=${t}]`).click();return document.querySelector('.app-shell').dataset.page}")
        assert (turned == 'workshop') == (motion == 'reduce'), turned
        page.wait_for_timeout(700)
        assert page.locator('[data-tab=workshop].active').count() == 1 and page.locator('#view-workshop').is_visible() and page.locator('#view-widgets').is_hidden()
        assert page.evaluate('document.getAnimations().length || document.documentElement.dataset.turn') in (0, None)
        page.locator('[data-tab=library]').click()
        page.wait_for_timeout(700)

    # A small widget behind a large one can still be picked, moved and resized.
    show(monitors=[display(1)], overlay=dict(overlay, showPc=True, pcX=.3, pcY=.2, pcScale=1.6, clockX=.36, clockY=.35))
    page.locator('[data-tab=widgets]').click()
    small, large = page.locator('.wg-box[aria-label=Clock]'), page.locator('.wg-box[aria-label="PC statistics"]')
    large.wait_for()
    page.wait_for_timeout(600)
    b, around = small.bounding_box(), large.bounding_box()
    assert around['x'] < b['x'] and around['x'] + around['width'] > b['x'] + b['width'] and around['height'] > b['height'], (b, around)
    page.mouse.click(around['x'] + around['width'] / 2, around['y'] + 6)
    assert 'selected' in large.get_attribute('class')
    page.evaluate('messages.length = 0')
    page.mouse.move(b['x'] + b['width'] - 1, b['y'] + b['height'] / 2)
    page.mouse.down()
    page.mouse.move(b['x'] + b['width'] + 30, b['y'] + b['height'] / 2, steps=3)
    page.mouse.up()
    assert 'selected' in small.get_attribute('class') and {m['id']: m['value'] for m in sent()}.get('clockW'), sent()[-3:]

    # An added widget: its options in every type, those that depend on others, and the look every one of them has.
    def option(id, type, value, **more):
        return dict(dict(id=id, label=id, type=type, value=value, min=0, max=10, step=1, choices=[], hint='', showIf='', unit=''), **more)
    own = dict(id='alarm', key='own_alarm', name='Alarm', description='', author='', version='1', sites=[], internet=False, width=200, height=100, frame=True, pc=False, interactive=True, saved='', url='about:blank', values={},
               options=[option('mode', 'select', 'Clock', choices=['Clock', 'Countdown']), option('part', 'heading', None, showIf='mode=Countdown'), option('day', 'date', '2027-01-31', showIf='mode=Countdown'), option('ring', 'checkbox', False),
                        option('at', 'time', '18:30', showIf='ring'), option('notes', 'textarea', 'a\nb', hint='One per line'), option('far', 'range', 3, unit='km')],
               look=[option('Opacity', 'range', 100, min=20, max=100, unit='%'), option('Colors', 'checkbox', False), option('Accent', 'color', '#7dd3fc', showIf='Colors')])
    show(ownWidgets=[own], overlay=dict(showOwn_alarm=True))
    page.locator('[data-tab=widgets]').click()
    page.locator('#wg-own-cards .wg-pick').first.click()
    form = page.locator('#wg-settings')
    rows = lambda: [t.strip().split('\n')[0] for t in form.locator('.opt-own, .opt-title').evaluate_all("a => a.filter(e => !e.hidden).map(e => e.innerText)")]
    assert rows() == ['mode', 'ring', 'notes', 'far', 'Look of this widget', 'Opacity', 'Colors'], rows()
    assert 'One per line' in form.inner_text() and '3 km' in form.inner_text()
    form.locator('.opt-own', has_text='ring').locator('.toggle').click()
    form.locator('.opt-own', has_text='Colors').locator('.toggle').click()
    form.locator('.opt-own', has_text='mode').locator('.select-btn').click()
    page.locator('.select-item:visible', has_text='Countdown').click()
    assert rows() == ['mode', 'part', 'day', 'ring', 'at', 'notes', 'far', 'Look of this widget', 'Opacity', 'Colors', 'Accent'], rows()
    form.locator('input[type=date]').fill('2027-02-03')
    form.locator('input[type=date]').press('Tab')
    form.locator('textarea').fill('x\ny')
    form.locator('textarea').press('Tab')
    stored = {m['id']: m['value'] for m in sent('setOverlay')}
    assert stored['own_alarm.day'] == '2027-02-03' and stored['own_alarm.notes'] == 'x\ny' and stored['own_alarm.mode'] == 'Countdown' and stored['own_alarmColors'] is True, stored

    # Ready-made widgets, and what a widget may use: programs and calendars.
    page.evaluate('messages.length = 0')
    page.locator('[data-ready=notes]').click()
    assert sent('readyOwnWidget') == [dict(type='readyOwnWidget', ready='notes')], sent()
    assert page.evaluate("[...document.querySelectorAll('.wg-ready img')].every(i => i.naturalWidth > 100)")
    icon = 'data:image/gif;base64,R0lGODlhAQABAAAAACw='
    own.update(options=[], apps=[dict(id='a1', name='Paint', icon=icon)], calendars=[dict(id='c1', name='Work', color='#7dd3fc', error='The calendar cannot be reached right now.')])
    show(ownWidgets=[own], overlay=dict(showOwn_alarm=True))
    page.evaluate('messages.length = 0')
    form.locator('.acc-row', has_text='Paint').locator('.acc-x').click()
    form.locator('input[type=search]').fill('no')
    assert sent('listOwnWidget'), sent()
    page.evaluate("emit({type:'programs',programs:[{name:'Casino <b>',target:'x'},{name:'Notepad',target:'shell:AppsFolder\\\\n'}]})")
    assert form.locator('.acc-pick').all_inner_texts() == ['Notepad', 'Casino <b>']
    form.locator('.acc-pick').first.click()
    assert [{k: v for k, v in m.items() if k != 'type'} for m in sent('appsOwnWidget')] == [dict(id='alarm', remove='a1'), dict(id='alarm', add='shell:AppsFolder\\n')], sent('appsOwnWidget')
    assert 'cannot be reached' in form.locator('.acc-row', has_text='Work').inner_text()
    secret = form.locator('.acc-form input')
    assert secret.get_attribute('type') == 'password'
    secret.fill('https://example.com/a.ics')
    secret.press('Enter')
    assert sent('calendarOwnWidget') == [dict(type='calendarOwnWidget', id='alarm', add='https://example.com/a.ics')]
    form.locator('.acc-help summary').click()
    assert not form.get_by_role('switch', name='Full access to this PC').count()
    own.update(full=False)
    show(ownWidgets=[own], overlay=dict(showOwn_alarm=True))
    form.get_by_role('switch', name='Full access to this PC').click()
    assert sent('setOwnWidgetFull') == [dict(type='setOwnWidgetFull', id='alarm', value=True)]
    if len(sys.argv) > 1: page.screenshot(path=sys.argv[1])

    # AI access: off shows only the switch; on, the address is chosen from a list and the key only leaves by copying.
    page.context.grant_permissions(['clipboard-read', 'clipboard-write'])
    mcp = dict(enabled=False, address='127.0.0.1', port=47800, key='secret-key', running=False, error='',
               addresses=[dict(address='192.168.1.20', network='WLAN')])
    show(mcp=mcp)
    page.locator('#btn-settings').click()
    card = page.locator('#mcp-card')
    assert card.locator('.settings-row:visible').count() == 1 and page.locator('#tog-mcp').get_attribute('aria-checked') == 'false'
    page.evaluate('messages.length = 0')
    page.locator('#tog-mcp').click()
    assert sent('setMcp') == [dict(type='setMcp', enabled=True)]
    mcp.update(enabled=True, running=True)
    page.evaluate("d => emit({type:'mcp',data:d})", mcp)
    assert card.locator('.settings-row:visible').count() == 6 and 'http://127.0.0.1:47800/mcp' in page.locator('#mcp-status').inner_text()
    assert 'secret-key' not in page.content()
    card.locator('.select-btn').click()
    assert card.locator('.select-item').all_inner_texts() == ['This PC only (127.0.0.1)', '192.168.1.20 (WLAN)']
    card.locator('.select-item').nth(1).click()
    assert sent('setMcp')[-1] == dict(type='setMcp', address='192.168.1.20')
    mcp.update(address='192.168.1.20')
    page.evaluate("d => emit({type:'mcp',data:d})", mcp)
    assert 'not encrypted' in page.locator('#mcp-reach').inner_text()
    page.locator('#mcp-prompt').click()
    page.wait_for_timeout(100)
    assert page.locator('#mcp-prompt').inner_text() == 'Copied'
    prompt = page.evaluate('navigator.clipboard.readText()').replace('\r', '')
    assert 'claude mcp add --scope user --transport http arkuzo http://192.168.1.20:47800/mcp --header "Authorization: Bearer secret-key"\n' in prompt, prompt
    assert json.loads(prompt[prompt.index('{'):prompt.rindex('}') + 1])['mcpServers']['arkuzo'] == dict(type='http', url='http://192.168.1.20:47800/mcp', headers=dict(Authorization='Bearer secret-key'))
    page.locator('#mcp-port').fill('80')
    page.locator('#mcp-port').press('Tab')
    assert page.locator('#mcp-port').input_value() == '47800' and 'port' not in sent('setMcp')[-1]
    page.locator('#mcp-port').fill('50123')
    page.locator('#mcp-port').press('Tab')
    assert sent('setMcp')[-1] == dict(type='setMcp', port=50123)
    page.locator('#mcp-key').click()
    assert 'newKey' not in sent('setMcp')[-1]
    page.locator('dialog button, [role=dialog] button, [role=alertdialog] button').filter(has_text='New key').click()
    assert sent('setMcp')[-1] == dict(type='setMcp', newKey=True)
    mcp.update(running=False, error='This PC does not have the address 192.168.1.20 right now.', addresses=[dict(address='192.168.1.20', network='')])
    page.evaluate("d => emit({type:'mcp',data:d})", mcp)
    assert 'does not have the address' in page.locator('#mcp-status').inner_text() and '(not connected)' in card.locator('.select-btn').inner_text()
    assert not errors, errors
    browser.close()
print('ALL PASSED')
