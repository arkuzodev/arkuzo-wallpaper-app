"""The Workshop tab with its real catalog and a simulated host: python tests/workshop.py [folder for pictures]"""
import json
import sys
from datetime import date, timedelta
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
shots = Path(sys.argv[1]) if len(sys.argv) > 1 else None
films = root.parent / 'arkuzo-site/app/loops'      # only for the pictures, the checks work without
mock = """
window.chrome = window.chrome || {}; chrome.webview = new EventTarget(); window.messages = [];
chrome.webview.postMessage = d => messages.push(d);
window.emit = data => chrome.webview.dispatchEvent(new MessageEvent('message', {data}));
"""
catalog = json.loads((root / 'workshop/catalog.json').read_text(encoding='utf-8'))['themes']
ids = [t['id'] for t in catalog]


def items(installed=(), updates=(), **change):
    out = []
    for t in catalog:
        out.append(dict({k: t[k] for k in ('id', 'name', 'author', 'version', 'description', 'category', 'tags', 'added', 'updated', 'size')},
                        added=str(date.today() - timedelta(90 if t['id'] == ids[1] else 3)), imageUrl=(root / 'workshop' / t['id'] / t['image']).as_uri(),
                        film='https://arkuzo.lol/app/loops/%s-wide.mp4' % t['id'], installed=t['id'] in installed, hasUpdate=t['id'] in updates,
                        options=[dict(id=k, label=o['label'], choices=o.get('options', [])) for k, o in t['options'].items()], **change.get(t['id'], {})))
    return out


def film(route):
    f = films / route.request.url.rsplit('/', 1)[1]
    route.fulfill(path=f, content_type='video/mp4') if f.exists() else route.fulfill(status=404)


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='msedge')
    errors = []

    def window(width, height, language='en', **more):
        page = browser.new_page(viewport={'width': width, 'height': height}, **more)
        page.set_default_timeout(5000)
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.add_init_script(mock)
        page.route('https://arkuzo.lol/**', film)
        page.goto((root / 'ui/index.html').as_uri())
        page.evaluate("d => emit({type:'state',data:d})", dict(
            wallpapers=[dict(id='LiveWeather', name='Live Weather', isBuiltIn=True, options=[], imageUrl=(root / 'wallpapers/LiveWeather/image.webp').as_uri()),
                        dict(id='mine', name='My video', folderPath='C:/mine', options=[])],
            selectedId='LiveWeather', favorites=[], options={}, language=language, languageSetting=language,
            monitors=[dict(device='D1', label='Display 1', isPrimary=True, width=1920, height=1080, x=0, y=0, enabled=True, theme='LiveWeather')]))
        page.locator('[data-tab=workshop]').click()
        page.wait_for_function("messages.some(m => m.type === 'fetchWorkshop') && !document.documentElement.dataset.turn")
        return page

    def shot(page, name):
        if not shots: return
        page.wait_for_timeout(1300)
        page.screenshot(path=shots / (name + '.png'))

    page = window(1180, 768)
    emit = lambda **m: page.evaluate('m => emit(m)', m)
    sent = lambda kind: page.evaluate('k => messages.filter(m => m.type === k)', kind)
    text = lambda css: page.locator(css).inner_text()
    chips = lambda: page.locator('#ws-filters button').evaluate_all('l => l.map(b => b.textContent + b.dataset.count)')
    detail, stage = page.locator('#ws-detail'), page.locator('#ws-stage video')

    # Loading, a failure, and another try.
    assert sent('fetchWorkshop') == [{'type': 'fetchWorkshop', 'force': False}] and 'Checking' in text('#ws-status')
    assert not page.locator('#btn-ws-retry').is_visible() and not page.locator('#ws-stage').is_visible()
    emit(type='workshopList', items=[], error='Could not reach GitHub workshop catalog.')
    assert 'Could not reach' in text('#ws-status')
    shot(page, 'offline')
    page.locator('#btn-ws-retry').click()
    assert sent('fetchWorkshop')[-1]['force'] is True

    # The newest theme is on the stage, the others follow in the order of the catalog.
    emit(type='workshopList', items=items())
    assert not page.locator('#ws-status').is_visible() and page.locator('.ws-row').count() == len(ids)
    assert text('#ws-stage h1') == catalog[0]['name'] == text('#ws-detail h2') and page.locator('.ws-badge:visible').all_inner_texts() == ['New', 'New'], 'two of the newest three are young enough'
    assert chips() == ['All19', 'Sound10', 'Weather10', '3D models6', 'Interactive3', 'Audio reactive2'], chips()
    assert stage.get_attribute('src').endswith(ids[0] + '-wide.mp4')

    shot(page, 'first')

    # Choosing one shows what it is; the film changes with it.
    air = page.locator('.ws-row', has=page.get_by_label('Dead Air'))
    air.click()
    assert stage.get_attribute('src').endswith('DeadAir-wide.mp4') and 'pylon too many' in detail.inner_text() and 'Yes, can be turned off' in detail.inner_text()
    assert detail.locator('.ws-set span').count() == 7 and detail.locator('.ws-btn-install').inner_text() == 'Install, 4.2 MB' and 'Version 1.0.0' in detail.inner_text()
    assert air.inner_text().split('\n')[:2] == ['Dead Air', '1.0.0'] and air.locator('.tag').all_inner_texts() == ['Sound', 'Weather', 'Interactive', '3D models', 'WebGL 2', '120 FPS'], air.locator('.tag').all_inner_texts()
    shot(page, 'theme')

    # The mouse still rests on the theme that was clicked: its film plays above, not in the list.
    page.wait_for_timeout(350)
    assert page.locator('.ws-film').count() == 0 and stage.get_attribute('src').endswith('DeadAir-wide.mp4')

    # A film below the mouse, after a moment, and only that one.
    page.locator('.ws-row').nth(1).hover()
    page.wait_for_timeout(120)
    assert page.locator('.ws-film').count() == 0
    page.wait_for_timeout(300)
    assert page.locator('.ws-row .ws-film').get_attribute('src').endswith(ids[1] + '-wide.mp4') and stage.evaluate('v => v.paused')
    page.mouse.move(5, 300)
    page.wait_for_timeout(100)
    assert page.locator('.ws-film').count() == 0

    # Installing, with the keyboard: bytes, then the buttons of an installed theme. The pictures are not made again.
    page.evaluate("window.pictures = [...document.querySelectorAll('.ws-row img')]")
    detail.locator('.ws-btn-install').focus()
    page.keyboard.press('Enter')
    assert sent('installWorkshopTheme') == [{'type': 'installWorkshopTheme', 'id': 'DeadAir'}] and detail.locator('.ws-prog.unknown').count() == 1
    emit(type='workshopProgress', id='DeadAir', done=2831155, total=4402771)
    assert text('.ws-prog-text').split('\n') == ['Downloading', '2.7 of 4.2 MB'] and detail.locator('.ws-prog').get_attribute('aria-valuenow') == '64'
    assert air.locator('.ws-badge').inner_text() == 'Downloading'
    shot(page, 'downloading')
    emit(type='workshopProgress', id='DeadAir', done=4402771, total=4402771)
    assert text('.ws-prog-text').strip().startswith('Installing...')
    emit(type='workshopInstallResult', id='DeadAir', ok=True)
    assert detail.locator('button').all_inner_texts() == ['Set as wallpaper', 'Uninstall'] + detail.locator('.tag').all_inner_texts(), detail.locator('button').all_inner_texts()
    assert page.evaluate("document.activeElement.textContent") == 'Set as wallpaper', 'the keyboard stays there'
    emit(type='workshopList', items=items(installed=['DeadAir']))
    assert 'Installed1' in chips() and air.locator('.ws-badge').inner_text() == 'Installed'
    page.keyboard.press('Enter')
    assert sent('selectWallpaper') == [{'type': 'selectWallpaper', 'id': 'DeadAir'}]
    assert page.evaluate("[...document.querySelectorAll('.ws-row img')].every((x, i) => x === pictures[i])")
    shot(page, 'installed')

    # A failed one says so and can be tried again.
    page.locator('.ws-row', has=page.get_by_label('Storm Watch')).click()
    detail.locator('.ws-btn-install').click()
    emit(type='workshopInstallResult', id='StormWatch', ok=False)
    assert 'could not be installed' in text('.ws-failed') and detail.locator('.ws-btn-install').is_visible()
    shot(page, 'failed')

    # The button in the list installs and applies as well, without choosing the theme.
    oak = page.locator('.ws-row', has=page.get_by_label('Dead Oak', exact=True))
    oak.locator('.ws-act').click()
    assert sent('installWorkshopTheme')[-1]['id'] == 'DeadOak' and text('#ws-stage h1') == 'Storm Watch'
    emit(type='workshopProgress', id='DeadOak', done=50, total=200)
    assert oak.locator('.ws-act').inner_text() == '25 %' and oak.locator('.ws-act').is_disabled()
    emit(type='workshopInstallResult', id='DeadOak', ok=True)
    oak.locator('.ws-act').click()
    assert sent('selectWallpaper')[-1]['id'] == 'DeadOak'

    # Updates, one at a time or all.
    emit(type='workshopList', items=items(installed=['DeadAir', 'Rhythm', 'ColdCan'], updates=['Rhythm', 'ColdCan']))
    assert text('#btn-ws-update') == 'Update 2 themes'
    page.locator('.ws-row', has=page.get_by_label('Rhythm')).click()
    assert detail.locator('button').all_inner_texts() == ['Update, 0.4 MB', 'Set as wallpaper', 'Uninstall'] + detail.locator('.tag').all_inner_texts()
    shot(page, 'update')
    page.locator('#btn-ws-update').click()
    assert [m['id'] for m in sent('installWorkshopTheme')[-2:]] == ['ColdCan', 'Rhythm'] and not page.locator('#btn-ws-update').is_visible()

    # Tags narrow the list down, wherever they are clicked. The film follows when its theme is not in the list any more.
    tag = lambda name: page.locator('#ws-filters button', has_text=name)
    names = lambda: page.locator('.ws-row .wp-name').all_inner_texts()
    tag('Interactive').click()
    assert names() == ['Dead Air', 'Dead Oak', 'El Silbón'] and text('#ws-stage h1') == 'Dead Air'
    page.locator('.ws-row').nth(0).locator('.tag', has_text='Weather').click()
    assert names() == ['Dead Air'] and tag('Audio reactive').is_disabled(), names()
    tag('Weather').click()
    tag('Interactive').click()
    tag('Installed').click()
    assert page.locator('.ws-row').count() == 3 and text('#ws-stage h1') == 'Dead Air'
    emit(type='workshopList', items=items())
    assert page.locator('.ws-row').count() == 19 and page.locator('#ws-filters .on').inner_text() == 'All', 'nothing is installed any more'

    # Search and order.
    page.locator('#ws-search').fill('horror')
    assert names() == ['Dead Air', 'Dead Oak', 'El Silbón'], 'the kind of theme is found as well'
    page.locator('#ws-search').fill('nothing like that')
    assert not names() and page.locator('#ws-none').is_visible()
    page.locator('#btn-ws-clear').click()
    page.locator('#ws-sort').click()
    page.locator('#ws-sort-menu button', has_text='Name').click()
    assert names() == sorted(names(), key=str.lower) and len(names()) == 19 and text('#ws-sort') == 'Name'
    page.locator('#ws-sort').click()
    page.locator('#ws-sort-menu button', has_text='Newest first').click()
    assert names()[0] == catalog[0]['name']

    # Own files.
    page.locator('#btn-ws-own').click()
    assert page.locator('#btn-add-media').is_visible() and page.locator('.custom-row').count() == 1 and not detail.is_visible()
    shot(page, 'own')
    page.locator('.ws-row').nth(2).click()
    assert detail.is_visible() and not page.locator('#btn-add-media').is_visible()

    # Nothing plays or stays loaded outside the tab, and nothing without focus.
    page.evaluate("document.hasFocus = () => false; dispatchEvent(new Event('blur'))")
    assert stage.evaluate('v => v.paused') and stage.get_attribute('src')
    page.locator('[data-tab=library]').click()
    page.wait_for_timeout(500)
    assert stage.get_attribute('src') is None and page.evaluate("document.querySelectorAll('.wp-card').length") == 2
    page.close()

    page = window(1180, 768, reduced_motion='reduce')
    emit(type='workshopList', items=items())
    assert page.locator('#ws-stage video').get_attribute('src') is None, 'no film with reduced motion'
    # Only what older hosts send: no size, date, category, options or film.
    emit(type='workshopList', items=[dict(id='a', name='Alpha', installed=False), dict(id='b', name='Beta', installed=True)])
    assert page.locator('#ws-detail button').inner_text() == 'Install' and page.locator('.ws-act').all_inner_texts() == ['Install', 'Apply'] and chips() == ['All2', 'Installed1'] and 'What you can change' not in text('#ws-detail')
    page.close()

    for width, height, language in [(880, 560, 'de'), (880, 560, 'en'), (1180, 768, 'de'), (1920, 1080, 'de'), (1920, 1080, 'en')]:
        page = window(width, height, language)
        emit(type='workshopList', items=items(installed=['DeadOak', 'LastTrain', 'StormWatch'], updates=['StormWatch']))
        page.locator('.ws-row').nth(1).click()
        page.wait_for_timeout(150)
        columns = page.locator('.ws-row').evaluate_all('l => new Set(l.map(r => r.offsetLeft)).size')
        assert columns == (1 if width == 880 else 2), (width, columns)
        for box in ['.main-pane', '.inspector-scroll']:
            assert page.locator(box).evaluate('e => e.scrollWidth <= e.clientWidth'), (width, language, box)
        wide = page.locator('#view-workshop button, #ws-detail button').evaluate_all('l => l.filter(b => b.offsetParent && b.scrollWidth > b.clientWidth + 1).map(b => b.textContent)')
        assert not wide, (width, language, wide)
        shot(page, f'{width}-{language}')
        page.close()
    page = window(1180, 768, 'de')
    page.evaluate('window.before = Object.keys(untranslated)')
    emit(type='workshopList', items=items(installed=['Rhythm', 'LastTrain'], updates=['Rhythm']))
    for i in range(19):
        page.locator('.ws-row').nth(i).click()
    detail = page.locator('#ws-detail')
    detail.locator('.ws-btn-install').click()
    emit(type='workshopProgress', id='Rhythm', done=200000, total=392783)
    page.wait_for_timeout(50)
    assert '0,2 von 0,4 MB' in detail.inner_text(), detail.inner_text()
    emit(type='workshopInstallResult', id='Rhythm', ok=False)
    page.wait_for_timeout(100)
    names = [t['name'] for t in catalog]     # they stay as they are
    left = [t for t in page.evaluate("Object.keys(untranslated).filter(t => !before.includes(t) && !Object.values(arkuzoGerman.text).includes(t))") if t not in names]
    assert not left, 'without German text: ' + json.dumps(left)
    assert not errors, errors
    browser.close()
print('workshop: ok')
