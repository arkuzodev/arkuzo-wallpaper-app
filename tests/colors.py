"""Exercise the real inspector and wallpaper bridge in Edge without a desktop session."""
import json
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
bridge = (root / 'src/WallpaperHost.cs').read_text(encoding='utf8')
bridge = '(function(){' + bridge.split('return @"(function(){', 1)[1].split('})();";', 1)[0].replace('""', '"') + '})();'
mock = """
window.chrome = window.chrome || {};
chrome.webview = new EventTarget();
window.messages = [];
chrome.webview.postMessage = d => messages.push(d);
window.emit = data => chrome.webview.dispatchEvent(new MessageEvent('message', {data}));
"""


def theme(folder):
    manifest = json.loads((root / folder / 'octos.json').read_text(encoding='utf-8-sig'))
    options = [dict(o, id=k, choices=o.get('options', [])) for k, o in manifest['options'].items()]
    return dict(manifest, id=folder, options=options)


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='msedge')
    page = browser.new_page(viewport={'width': 1060, 'height': 655})
    page.set_default_timeout(4000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.add_init_script(mock)
    page.goto((root / 'ui/index.html').as_uri())
    rhythm = theme('workshop/Rhythm')

    def show(item, values):
        page.evaluate("d => emit({type:'state',data:d})", dict(
            wallpapers=[item], selectedId=item['id'], options=values, favorites=[]))

    show(rhythm, {})
    cycle = page.locator('#insp-options .color-cycle')
    assert cycle.count() == 5
    cycle.first.click()
    saved = page.evaluate('messages.at(-1).value')
    assert saved == {'arkuzoRainbow': '#29b8ff'}
    assert page.evaluate('messages.at(-2).value') == 'Custom RGB'
    cycle.nth(1).click()
    assert page.locator('#insp-options .color-cycle[aria-pressed=true]').count() == 2
    page.locator('#insp-options .select-btn').first.click()
    page.get_by_text('Solar Rift', exact=True).click()
    assert page.locator('#insp-options .color-cycle[aria-pressed=true]').count() == 0
    assert page.evaluate('messages.at(-1).value') == 'Solar Rift'
    show(rhythm, {'colorLeft': saved, 'theme': 'Custom RGB'})
    cycle.first.click()
    assert page.evaluate('messages.at(-1).value') == '#29b8ff'
    for name in ['wallpapers/ArkuzoSpace', 'workshop/EmberTide']:
        show(theme(name), {})
        assert cycle.count() == 1
    show(theme('workshop/LastTrain'), {})
    assert cycle.count() == 0
    show(dict(id='local', name='Local', options=[dict(id='sky', label='Sky', type='color-picker', value='#abcdef')]), {})
    page.locator('#insp-options .color-pill').click()
    fields = page.locator('#insp-options .color-fields input')
    fields.first.fill('2144fe')
    assert page.evaluate('messages.at(-1).value') == '#2144fe'
    fields.nth(1).fill('255')
    assert page.evaluate('messages.at(-1).value') == '#ff44fe'
    fields.first.fill('invalid')
    fields.first.press('Enter')
    assert fields.first.input_value() == '#FF44FE'
    pad = page.locator('#insp-options .color-pad').bounding_box()
    page.mouse.move(pad['x'] + 10, pad['y'] + 10)
    page.mouse.down()
    page.mouse.move(pad['x'] + 90, pad['y'] + 50, steps=6)
    page.wait_for_timeout(60)
    assert page.evaluate('messages.at(-1).type') == 'previewOption'
    page.mouse.up()
    assert page.evaluate('messages.at(-1).type') == 'setOption'
    page.locator('#insp-options').get_by_title('Reset to default').click()
    assert page.evaluate('messages.at(-1).value') == '#abcdef'
    page.keyboard.press('Escape')
    assert not page.locator('#insp-options .color-panel').is_visible()

    wall = browser.new_page()
    wall.on('pageerror', lambda e: errors.append(str(e)))
    wall.evaluate(mock + ';' + bridge)
    wall.evaluate("""() => {
      window.events = [];
      new octos.UserOptions().on('change', e => events.push(e));
      emit({type:'options', data:{sky:{value:{arkuzoRainbow:'#ff4400'}},fixed:{value:'#112233'}}});
    }""")
    wall.wait_for_function('events.length > 2')
    assert wall.evaluate("events.every(e => e.id==='sky' && /^#[0-9a-f]{6}$/.test(e.value))")
    wall.evaluate("emit({type:'pause',paused:false})")
    wall.wait_for_timeout(800)      # a page that has not drawn yet may finish first
    count = wall.evaluate("() => { emit({type:'pause',paused:true});return events.length; }")
    wall.wait_for_timeout(180)
    assert wall.evaluate('events.length') == count
    wall.evaluate("emit({type:'pause',paused:false})")
    wall.wait_for_function('n => events.length > n', arg=count)
    wall.evaluate("emit({type:'option',id:'sky',value:'#ff4400'})")
    wall.wait_for_timeout(150)
    assert wall.evaluate('arkuzo.getOptions().sky.value') == '#ff4400'
    assert not errors, errors
    browser.close()
    print('Color picker, palette switching, persistence and pause checks passed.')
