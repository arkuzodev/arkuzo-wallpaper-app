"""Deleting themes and widget profiles, on the real settings page with a simulated host."""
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


def serve(route):
    host, path = re.match(r'https://([^/]+)/([^?]*)', route.request.url).groups()
    f = root / ('wallpapers' if host == 'arkuzo.local' else 'ui') / path
    route.fulfill(path=f) if f.is_file() else route.fulfill(status=404)


def theme(id, name, **more):
    return dict(dict(id=id, name=name, folderPath='C:/' + id, isBuiltIn=False, isWorkshop=False, ownCopy=False, options=[],
                     imageUrl='https://arkuzo.local/Glasshouse/image.webp'), **more)


themes = [theme('A', 'Built in', isBuiltIn=True), theme('B', 'Online', isWorkshop=True), theme('C', 'My video', ownCopy=True), theme('D', 'Rain')]
profiles = [dict(name='Work', widgets=['clock', 'pc'], apps=['notes'], current=True), dict(name='Play', widgets=['music'], apps=[], current=False)]
state = dict(wallpapers=themes, selectedId='A', favorites=['B'], ownOptions={}, options={}, hiddenThemes=0, widgetProfiles=profiles, resolution='1920×1080',
             overlay=dict(showClock=True, clockX=.05, clockY=.05, clockScale=1, glassOpacity=74, widgetScale=100, widgetStyle='Obsidian Glass'),
             monitors=[dict(device='D1', label='Display 1', isPrimary=True, width=1920, height=1080, x=0, y=0, enabled=True, paused=False, theme='A', ownTheme=False)],
             appVersion='1.0.0', updateChannel='main', installedChannel='main', language='en', languageSetting='auto',
             rotation=dict(mode='off', favorites=False, shuffle=False, minutes=60, dayTheme='', nightTheme='', dayAt='07:00', nightAt='19:00', problem=''),
             performance=dict(quality='original', batteryMode='same', hasBattery=False, fps=0, fpsBy=''))

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='msedge')
    page = browser.new_page(viewport={'width': 1180, 'height': 780})
    page.set_default_timeout(5000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.route(re.compile(r'https://[a-z.-]*arkuzo[a-z.-]*\.local/.*'), serve)
    page.add_init_script(mock)
    page.goto('https://ui.arkuzo.local/index.html')
    show = lambda **more: page.evaluate("d => emit({type:'state',data:d})", dict(state, **more))
    sent = lambda kind: page.evaluate("k => messages.filter(m => m.type === k)", kind)
    shot = lambda name: page.screenshot(path=Path(sys.argv[1]) / (name + '.png'), animations='disabled') if len(sys.argv) > 1 else None
    cards, ask, manage = page.locator('.wp-card'), page.locator('dialog.ask[open]'), page.locator('#btn-manage')

    # One theme: ask first, name it, and do nothing on Cancel or Esc.
    show()
    cards.nth(3).hover()
    cards.nth(3).locator('.del-btn').click()
    assert ask.locator('b').inner_text() == 'Rain' and 'Their files stay' in ask.inner_text()
    ask.get_by_text('Cancel').click()
    cards.nth(2).hover()
    cards.nth(2).locator('.del-btn').click()
    assert 'for good' in ask.inner_text() and 'normal Windows background' not in ask.inner_text()
    page.keyboard.press('Escape')
    ask.wait_for(state='detached')
    assert ask.count() == 0 and not sent('deleteThemes') and not sent('selectWallpaper')
    cards.nth(3).hover()
    cards.nth(3).locator('.del-btn').click()
    ask.locator('.danger-btn').click()
    assert sent('deleteThemes') == [dict(type='deleteThemes', ids=['D'])]

    # Themes can be used with the keyboard, and a refresh from the host keeps the focus.
    assert cards.evaluate_all('l => l.map(c => c.dataset.theme)')[:2] == ['B', 'A'], 'favorites stand in front'
    cards.nth(0).locator('.wp-use').focus()
    show()
    assert page.evaluate("document.activeElement.closest('.wp-card').dataset.theme") == 'B'
    page.keyboard.press('Enter')
    assert sent('selectWallpaper') == [dict(type='selectWallpaper', id='B')]
    page.evaluate("messages = messages.filter(function (m) { return m.type !== 'selectWallpaper'; })")

    # Several: a click chooses instead of showing the theme, also with the keyboard.
    manage.click()
    assert page.locator('#mg-delete').is_disabled()
    cards.nth(1).click()
    cards.nth(0).focus()
    page.keyboard.press('Space')
    page.keyboard.press('Space')
    page.keyboard.press('Space')
    assert page.locator('#mg-count').inner_text() == '2 selected' and not sent('selectWallpaper')
    shot('manage')
    page.locator('#mg-delete').click()
    assert ask.locator('h3').inner_text() == 'Delete 2 themes?' and 'restored' in ask.inner_text() and 'installed again' in ask.inner_text()
    ask.locator('.danger-btn').click()
    assert sent('deleteThemes')[-1]['ids'] == ['A', 'B'] and manage.inner_text() == 'Manage'

    # All.
    manage.click()
    page.locator('#mg-all').click()
    assert page.locator('#mg-count').inner_text() == '4 selected' and page.locator('#mg-all').inner_text() == 'Select none'
    page.locator('#mg-delete').click()
    assert ask.locator('h3').inner_text() == 'Delete all themes?' and 'normal Windows background' in ask.inner_text()
    page.wait_for_timeout(250)
    shot('delete_all')
    ask.locator('.danger-btn').click()
    assert sent('deleteThemes')[-1]['ids'] == ['A', 'B', 'C', 'D']

    # "Select all" stays within the filter, and a theme that is no longer shown is not deleted.
    manage.click()
    page.locator('#mg-all').click()
    page.locator('[data-filter=favorites]').click()
    assert page.locator('#mg-count').inner_text() == '1 selected'
    page.locator('#mg-all').click()
    assert page.locator('#mg-count').inner_text() == '0 selected' and not page.locator('.wp-card .fav-btn').count()
    page.locator('#mg-all').click()
    assert page.locator('#mg-count').inner_text() == '1 selected'
    manage.click()
    page.locator('[data-filter=all]').click()

    # Nothing left.
    show(wallpapers=[], selectedId='', hiddenThemes=2)
    page.wait_for_timeout(250)
    shot('empty')
    assert page.locator('#insp-title').inner_text() == ''
    page.locator('#card-grid .lib-empty button').click()
    assert len(sent('restoreThemes')) == 1
    show(hiddenThemes=1)
    manage.click()
    page.locator('#mg-restore').click()
    assert len(sent('restoreThemes')) == 2
    manage.click()
    page.evaluate("emit({type:'themesDeleted',count:0,failed:['Rain']})")
    assert 'Could not delete Rain' in page.locator('#lib-status').inner_text()

    # Profiles.
    page.locator('[data-tab=widgets]').click()
    chips = page.locator('.wg-prof')
    assert chips.count() == 2 and chips.nth(0).locator('.wg-prof-use').get_attribute('aria-pressed') == 'true'
    def change(i, what):
        chips.nth(i).locator('.wg-prof-more').click()
        chips.nth(i).locator('.select-menu').get_by_text(what).click()
        assert not chips.nth(i).locator('.select-menu').is_visible() if chips.count() > i else True
    chips.nth(0).locator('.wg-prof-more').click()
    assert '2 widgets' in chips.nth(0).inner_text() and '1 app window' in chips.nth(0).inner_text()
    page.wait_for_timeout(50)
    page.keyboard.press('ArrowDown')
    assert page.evaluate("document.activeElement.textContent") == 'Save as a file to share'
    page.keyboard.press('Escape')
    page.wait_for_timeout(50)
    assert not chips.nth(0).locator('.select-menu').is_visible() and page.evaluate("document.activeElement.getAttribute('aria-expanded')") == 'false'
    page.locator('#wg-settings .slider').focus()
    show()
    assert page.evaluate("document.activeElement.type") == 'range', 'a refresh keeps the keyboard where it was'
    page.wait_for_timeout(600)
    shot('profiles')
    chips.nth(1).locator('.wg-prof-use').click()
    assert sent('useWidgetProfile') == [dict(type='useWidgetProfile', name='Play')]
    page.locator('.wg-prof-add').first.click()
    page.keyboard.type('  Movie night ')
    show()                                          # a refresh from the host keeps what was typed
    page.keyboard.press('Enter')
    assert sent('saveWidgetProfile') == [dict(type='saveWidgetProfile', name='Movie night')]
    page.locator('.wg-prof-add').first.click()
    page.keyboard.type('play')
    page.keyboard.press('Enter')
    assert ask.locator('h3').inner_text() == 'Replace this profile?'
    ask.locator('.danger-btn').click()
    assert sent('saveWidgetProfile')[-1]['name'] == 'Play'
    change(0, 'Rename profile')
    page.keyboard.type('Play')
    page.keyboard.press('Enter')
    assert not sent('renameWidgetProfile'), 'the name is taken'
    page.locator('.wg-prof input').fill('Office')
    page.keyboard.press('Enter')
    assert sent('renameWidgetProfile') == [dict(type='renameWidgetProfile', name='Work', to='Office')]
    change(1, 'Delete profile')
    ask.locator('.danger-btn').click()
    assert sent('deleteWidgetProfile') == [dict(type='deleteWidgetProfile', name='Play')]
    change(0, 'Save as a file to share')
    page.get_by_text('Import', exact=True).click()
    assert sent('exportWidgetProfile') == [dict(type='exportWidgetProfile', name='Work')] and len(sent('importWidgetProfile')) == 1
    page.locator('#btn-settings').click()
    page.locator('#btn-report').click()
    page.locator('#btn-report-page').click()
    assert len(sent('saveReport')) == 1 and sent('openExternal')[-1]['url'].startswith('https://github.com/arkuzodev/')
    page.locator('[data-tab=widgets]').click()
    page.evaluate("emit({type:'widgetProfiles',data:[]})")
    assert chips.count() == 0

    # German, and names chosen by people are left alone.
    show(language='de', languageSetting='de', hiddenThemes=1)
    page.locator('[data-tab=library]').click()
    cards.nth(3).hover()
    cards.nth(3).locator('.del-btn').click()
    assert ask.locator('b').inner_text() == 'Rain' and 'Dieses Theme' in ask.inner_text()
    ask.locator('.ghost-btn').click()
    manage.click()
    page.locator('#mg-all').click()
    page.locator('#mg-delete').click()
    ask.locator('.ghost-btn').click()
    page.locator('[data-tab=widgets]').click()
    change(1, 'Profil löschen')
    ask.locator('.ghost-btn').click()
    change(1, 'ersetzen')
    ask.locator('.ghost-btn').click()
    page.locator('.wg-prof-add').first.click()
    show(wallpapers=[], selectedId='', hiddenThemes=2, language='de', languageSetting='de')
    page.wait_for_timeout(100)
    known = page.evaluate("Object.values(arkuzoGerman.text)")
    left = [t for t in page.evaluate("Object.keys(untranslated)") if t not in known and re.search(r'theme|profile|select|delet|replace|widget|video|folder|Windows', t, re.I)
            and not re.fullmatch(r'Widgets|Workshop|arkuzodev.*|\d von \d an|.*(löschen|ausgewählt|Widgets?|App-Fenster)\??', t)]
    assert not left, left
    assert not errors, errors
    browser.close()
print('Theme manager and widget profile checks passed.')
