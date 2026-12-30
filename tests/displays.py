"""Theme per display and theme rotation on the real settings page, with a simulated host."""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
shots = Path(sys.argv[1]) if len(sys.argv) > 1 else None
mock = """
window.chrome = window.chrome || {};
chrome.webview = new EventTarget();
window.messages = [];
chrome.webview.postMessage = d => messages.push(d);
window.emit = data => chrome.webview.dispatchEvent(new MessageEvent('message', {data}));
"""
themes = [dict(id=i, name=n, isBuiltIn=True, options=[dict(id='speed', label='Speed', type='range', min=0, max=9, value=1)])
          for i, n in [('a', 'Alpha'), ('b', 'Beta'), ('c', 'Gamma')]]


def display(n, theme='a', own=False, enabled=True):
    return dict(device='D%d' % n, label='Display %d' % n, isPrimary=n == 1, width=1920, height=1080, x=0, y=0,
                enabled=enabled, paused=False, theme=theme, ownTheme=own)


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='msedge')
    page = browser.new_page(viewport={'width': 1040, 'height': 760})
    page.set_default_timeout(4000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.add_init_script(mock)
    page.goto((root / 'ui/index.html').as_uri())

    rotation = dict(mode='off', favorites=False, shuffle=False, minutes=60, dayTheme='', nightTheme='', dayAt='07:00', nightAt='19:00', problem='')

    def show(monitors, **more):
        page.evaluate("d => emit({type:'state',data:d})", dict(dict(
            wallpapers=themes, selectedId='a', favorites=[], options={'speed': 1}, ownOptions={'b': {'speed': 7}},
            monitors=monitors, rotation=rotation), **more))

    def last():
        return page.evaluate('messages.at(-1)')

    def badges():
        return page.locator('.active-badge').all_inner_texts()

    target = page.locator('#apply-target')
    card = page.locator('#rotation-card')

    # One display: as before.
    show([display(1)])
    assert not target.is_visible() and badges() == ['Active']
    page.locator('.wp-card').nth(1).click()
    assert last() == {'type': 'selectWallpaper', 'id': 'b'}
    count = page.evaluate('messages.length')
    page.locator('.wp-card').first.click()
    assert page.evaluate('messages.length') == count, 'the active theme is not applied again'
    show([display(1, 'b', True)])
    assert badges() == ['Active'] and page.locator('#insp-title').inner_text() == 'Beta', 'one display with a theme of its own'
    assert page.locator('#insp-options .val-pill').first.inner_text() == '7'

    # Two displays, with the keyboard.
    show([display(1), display(2)])
    assert badges() == ['Active'] and target.locator('.select-btn').inner_text() == 'All displays'
    target.locator('.select-btn').focus()
    page.keyboard.press('Enter')
    page.keyboard.press('Escape')
    assert not target.locator('.select-menu').is_visible()
    page.keyboard.press('Enter')
    page.wait_for_timeout(50)
    for _ in range(2):
        page.keyboard.press('ArrowDown')
    page.keyboard.press('Enter')
    assert target.locator('.select-btn').inner_text() == 'Display 2'
    page.locator('.wp-card').first.click()
    assert last() == {'type': 'selectWallpaper', 'id': 'a', 'device': 'D2'}, 'the default can be kept for one display'
    page.locator('.wp-card').nth(1).click()
    assert last() == {'type': 'selectWallpaper', 'id': 'b', 'device': 'D2'}
    show([display(1), display(2, 'b', True)])
    assert badges() == ['Display 1', 'Display 2'] and page.locator('#insp-title').inner_text() == 'Beta'
    page.locator('#insp-options .slider').fill('3')
    assert last() == {'type': 'setOption', 'id': 'speed', 'value': 3, 'theme': 'b'}
    target.get_by_text('Same as the others').click()
    assert last() == {'type': 'resetMonitorTheme', 'device': 'D2'}
    page.evaluate("emit({type:'workshopList',items:[{id:'b',name:'Beta',installed:true},{id:'c',name:'Gamma',installed:true}]})")
    page.locator('[data-tab=workshop]').click()
    assert page.locator('.ws-badge').all_inner_texts() == ['Display 2', 'Installed']
    pick = page.locator('.ws-row')
    assert page.locator('.ws-btn-apply').inner_text() == 'Active' and page.locator('.ws-btn-apply').is_disabled()
    pick.nth(1).click()
    assert page.locator('.ws-btn-apply').inner_text() == 'Apply to Display 2'
    show([display(1), display(2, 'b', True), display(3, 'c', True, enabled=False)])
    assert target.locator('.select-item').count() == 3, 'a display that is off is not a target'
    show([display(1)])
    assert not target.is_visible() and page.locator('.ws-btn-apply').inner_text() == 'Set as wallpaper', 'unplugged target'
    page.locator('[data-tab=library]').click()
    show([display(1), display(2)])
    target.locator('.select-btn').click()
    target.get_by_text('Display 1').click()
    show([display(1)])
    page.locator('.wp-card').nth(2).click()
    assert last() == {'type': 'selectWallpaper', 'id': 'c'}, 'the chosen display is the only one left'
    show([display(1, 'c', True), display(2, 'b', True)])
    assert target.locator('.select-btn').inner_text() == 'Default theme'

    # The screens above the themes choose the display as well.
    screens, lit = page.locator('#desk .screen'), lambda: page.locator('#desk .screen.lit').all_inner_texts()
    show([display(1), dict(display(2, 'b', True), x=1920), dict(display(3, enabled=False), x=3840)])
    assert screens.all_inner_texts() == ['Display 1', 'Display 2', 'Off'] and lit() == ['Display 1'] and screens.nth(2).is_disabled()
    boxes = [screens.nth(i).bounding_box() for i in range(3)]
    assert all(abs(b['width'] / b['height'] - 16 / 9) < .02 for b in boxes) and abs(boxes[1]['x'] - boxes[0]['x'] - boxes[0]['width']) < 1, 'as they stand on the desk'
    screens.nth(1).focus()
    page.keyboard.press('Enter')
    assert lit() == ['Display 2'] and page.locator('#insp-title').inner_text() == 'Beta' and target.locator('.select-btn').inner_text().startswith('Display 2')
    assert page.evaluate('document.activeElement.textContent') == 'Display 2'
    screens.nth(1).click()
    assert lit() == ['Display 1'] and page.locator('#insp-title').inner_text() == 'Alpha', 'once more: all the others again'
    show([display(1)])
    assert screens.count() == 1 and page.locator('#desk button').count() == 0
    show([display(1, 'c', True), display(2, 'b', True)])

    # Rotation.
    page.locator('#btn-settings').click()
    assert page.locator('.monitor-row .ver-btn').count() == 2 and 'Gamma' in page.locator('.mon-sub').first.inner_text()
    card.locator('[data-at=mode] .select-btn').click()
    card.get_by_text('Day and night').click()
    assert last() == {'type': 'setRotation', 'value': {'mode': 'daynight'}}
    rotation.update(mode='daynight', problem='Choose a theme for the day and one for the night.')
    show([display(1), display(2)])
    assert card.locator('#rot-note').inner_text() == rotation['problem'] and not card.locator('#rot-every').is_visible()
    card.locator('[data-at=dayTheme] .select-btn').click()
    if shots:
        page.wait_for_timeout(300)
        page.screenshot(path=str(shots / 'daynight.png'))
    card.locator('[data-at=dayTheme]').get_by_text('Beta').click()
    assert last()['value'] == {'dayTheme': 'b'}
    page.locator('#rot-night').fill('21:30')
    assert last()['value'] == {'nightAt': '21:30'}
    # Day and night by the sun.
    assert not card.locator('.rot-city').is_visible()
    page.locator('#rot-sun').click()
    assert last()['value'] == {'sun': True}
    page.evaluate("d => emit({type:'rotation',data:d})", dict(rotation, sun=True, sunToday=None, problem='Choose your city. Until then the times above count.'))
    city = card.locator('.loc-input')
    assert city.is_visible() and page.locator('#rot-day').is_enabled() and 'city' in card.locator('#rot-note').inner_text()
    city.fill('Berl')
    page.wait_for_function("messages.at(-1).type === 'searchLocation'")
    assert last() == {'type': 'searchLocation', 'optionId': 'rotation', 'query': 'Berl'}
    page.evaluate("emit({type:'locationResults',optionId:'rotation',results:[{name:'Berlin',country:'Germany',lat:52.52,lon:13.4}]})")
    card.locator('.loc-item').click()
    assert last()['id'] == 'weatherLocation' and '52.52' in last()['value']
    page.evaluate("d => emit({type:'rotation',data:d})", dict(rotation, sun=True, sunToday=['08:17', '15:57'], problem=''))
    assert page.locator('#rot-day').input_value() == '08:17' and page.locator('#rot-night').is_disabled() and city.input_value() == 'Berlin, Germany'
    if shots:
        page.wait_for_timeout(300)
        page.screenshot(path=str(shots / 'sun.png'))

    # Backup.
    page.locator('#btn-backup').click()
    assert last() == {'type': 'saveBackup'}
    page.evaluate("emit({type:'backup',text:'Saving the backup...',busy:true})")
    assert page.locator('#btn-restore').is_disabled() and page.locator('#backup-note').inner_text() == 'Saving the backup...'
    page.evaluate("emit({type:'backup',text:'Backup saved.',busy:false})")
    if shots:
        page.locator('#btn-backup').scroll_into_view_if_needed()
        page.wait_for_timeout(300)
        page.screenshot(path=str(shots / 'backup.png'))
    page.locator('#btn-restore').click()
    assert last() == {'type': 'restoreBackup'}
    page.evaluate("emit({type:'backup',text:'',busy:false})")

    rotation.update(mode='interval', problem='', minutes=90)
    show([display(1), display(2)])
    every = page.locator('#rot-every')
    assert every.input_value() == '90' and card.locator('[data-at=unit] .select-btn').inner_text() == 'minutes'
    every.fill('60')
    every.press('Enter')
    assert last()['value'] == {'minutes': 60}
    rotation.update(minutes=60)
    show([display(1), display(2)])
    assert every.input_value() == '60', '60 minutes do not turn into 1 hour while typing'
    assert page.evaluate("document.activeElement.id") == 'rot-every', 'a new state keeps the focus'
    every.fill('')
    every.press('Tab')
    assert every.input_value() == '1' and last()['value'] == {'minutes': 60}, 'an empty field goes back'
    page.locator('#rot-shuffle').click()
    assert last()['value'] == {'shuffle': True}
    show([display(1, 'b', True), display(2, 'c', True)])
    assert 'nothing changes' in card.locator('#rot-note').inner_text()
    # A place that is found late still goes to the theme it was asked for.
    for t in themes:
        t['options'] = [dict(id='city', label='City', type='location', value='')]
    page.locator('[data-tab=library]').click()
    show([display(1)])
    page.locator('#insp-options .loc-btn').click()
    asked = last()
    show([display(1, 'b')], selectedId='b')
    page.evaluate("m => emit(m)", dict(type='locationDetected', optionId=asked['optionId'], ok=True, name='Bonn', lat=50.7, lon=7.1, source='ip'))
    assert asked['type'] == 'detectLocation' and (last()['type'], last()['theme'], last()['id']) == ('setOption', 'a', 'city'), (asked, last())
    assert page.locator('#insp-options .loc-input').input_value() == '', 'the other theme keeps its own place'
    assert not errors, errors
    browser.close()
print('displays: ok')
