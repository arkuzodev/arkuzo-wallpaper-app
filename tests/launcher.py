"""The launcher at every size: no icon and no name may be cut off. Needs playwright: python tests/launcher.py [folder for a picture]"""
import json
import re
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
FRAME = re.search(r"':where\(html\).*?;$", (ROOT / 'ui/widget-frame.js').read_text('utf-8'), re.S | re.M).group(0)
BASE = ''.join(re.findall(r"'([^']*)'", FRAME)).replace(':where(html){', ':where(html){--text:#f3f7ff;--muted:#9fb0c4;--accent:#7dd3fc;--font:Segoe UI;', 1)
ICON = "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 9 9'><rect width='9' height='9' rx='2' fill='%237dd3fc'/></svg>"
STUB = """
  const given = %s;
  window.octos = { UserOptions: function () { this.on = (type, fn) => { if (type === 'load') setTimeout(() => { fn({ id: 'size', value: given.size }); fn({ id: 'names', value: given.names }); }); }; } };
  window.arkuzo = { save() {}, open() {}, onSaved: fn => setTimeout(() => fn(null)), onLook: fn => setTimeout(() => fn({ language: 'en' })),
    onApps: fn => setTimeout(() => fn([...Array(given.count)].map((_, i) => ({ id: 'a' + i, name: ['Arkuzo', 'Visual Studio Code', 'Steam'][i %% 3], icon: given.icon })))) };
"""
LOOK = """() => {
  const seen = grid.getBoundingClientRect(), cut = [], shown = [];
  for (const app of grid.children) {
    const icon = app.querySelector('.icon').getBoundingClientRect(), name = app.querySelector('span').getBoundingClientRect(), low = name.height ? name.bottom : icon.bottom;
    if (icon.top >= seen.bottom - .5) continue;
    shown.push(icon.width);
    if (icon.top < -.5 || low > innerHeight + .5 || low > seen.bottom + .5 || icon.left < -.5 || icon.right > innerWidth + .5) cut.push(app.title);
  }
  return { cut, shown: shown.length, icon: Math.min(...shown), names: !!grid.querySelector('span').offsetHeight, scrolls: grid.scrollHeight > grid.clientHeight + 2, mask: getComputedStyle(grid).maskImage };
}"""

page_text = (ROOT / 'ui/widget-ready/launcher/index.html').read_text('utf-8')
failed = checks = 0


def check(name, good, seen=''):
    global failed, checks
    checks += 1
    if not good:
        failed += 1
        print('FAIL ', name, seen)


with sync_playwright() as p:
    browser = p.chromium.launch(channel='msedge')
    page = browser.new_page()
    page.on('pageerror', lambda e: check('no error in the page', False, e))
    html = ['']
    page.route('http://launcher.test/', lambda r: r.fulfill(body=html[0], content_type='text/html; charset=utf-8'))

    def show(width, height, count, size=48, names=True, neo=False):
        page.set_viewport_size({'width': width, 'height': height})
        html[0] = ('<!DOCTYPE html>' + ('<html data-style="neo-brutalist">' if neo else '<html>') + '<style>' + BASE + '</style><script>' + STUB % json.dumps({'size': size, 'names': names, 'count': count, 'icon': ICON}) + '</script>'
                         + page_text.replace('<!DOCTYPE html>', ''))
        page.goto('http://launcher.test/')
        page.wait_for_function('!!document.querySelector(".app")', timeout=5000)
        page.wait_for_timeout(30)
        return page.evaluate(LOOK)

    for height in (26, 40, 57, 70, 80, 100, 116, 150, 190, 260):
        for width in (60, 140, 388):
            for count in (1, 9):
                for size in (28, 48, 96):
                    for neo in (False, True):
                        s = show(width, height, count, size, True, neo)
                        check(f'{width}x{height}, {count} programs, icons {size}, neo {neo}', not s['cut'] and s['shown'] and s['mask'] == 'none', s)
    s = show(308, 190, 3)
    check('the normal size keeps its icons and names', s['icon'] == 48 and s['names'], s)
    s = show(308, 190, 3, names=False)
    check('names can be switched off', s['icon'] == 48 and not s['names'], s)
    s = show(388, 57, 9)
    check('a flat one has icons only, and all programs can be reached', not s['names'] and s['icon'] >= 40 and s['scrolls'], s)
    page.evaluate('grid.scrollTop = 1e6')
    page.wait_for_timeout(200)
    s = page.evaluate("() => { const l = grid.lastChild.querySelector('.icon').getBoundingClientRect(); return [l.top, l.bottom, innerHeight, document.getElementById('bar').getBoundingClientRect().bottom]; }")
    check('the last row is whole as well', s[0] >= 0 and s[1] <= s[2] and s[3] <= s[2] + 1, s)

    if len(sys.argv) > 1:
        sizes = [(388, 114, 1, True), (388, 57, 1, True), (388, 57, 12, True), (388, 80, 5, True), (388, 114, 5, False), (388, 190, 12, True), (90, 190, 4, True), (60, 57, 1, True)]
        from PIL import Image
        import io
        sheet, y, x = Image.new('RGB', (900, 760), '#6b4b4b'), 20, 20
        for i, (w, h, count, names) in enumerate(sizes):
            show(w, h, count, names=names)
            page.add_style_tag(content='html{background:#4a332f!important}')
            sheet.paste(Image.open(io.BytesIO(page.screenshot())), (20 + 440 * (i % 2), 20 + 200 * (i // 2)))
        sheet.save(Path(sys.argv[1]) / 'launcher.png')
    browser.close()

print(f'{checks} checks')
print('ALL PASSED' if not failed else f'{failed} failed')
sys.exit(failed > 0)
