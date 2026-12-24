"""A failed update must not lock the update window."""
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
mock = """
window.chrome = window.chrome || {};
chrome.webview = new EventTarget();
chrome.webview.postMessage = () => {};
window.emit = data => chrome.webview.dispatchEvent(new MessageEvent('message', {data}));
"""

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='msedge')
    page = browser.new_page()
    page.set_default_timeout(4000)
    page.add_init_script(mock)
    page.goto((root / 'ui/index.html').as_uri())
    page.evaluate("emit({type:'updateAvailable',data:{currentVersion:'1.0.0',latestVersion:'2.0.0'}})")
    install, later = page.locator('#btn-upd-install'), page.locator('#btn-upd-later')
    install.click()
    page.evaluate("emit({type:'updateProgress',percent:40,status:'Downloading update...'})")
    assert install.is_disabled() and later.is_disabled()
    page.evaluate("emit({type:'updateProgress',percent:0,status:'Update failed: no connection'})")
    assert page.get_by_text('Update failed: no connection').is_visible()
    assert install.is_enabled()
    later.click()
    assert not page.locator('#update-modal').is_visible()
    browser.close()
print('ALL PASSED')
