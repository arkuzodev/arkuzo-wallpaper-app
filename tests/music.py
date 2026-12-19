"""Run with Python Playwright and installed Microsoft Edge. Uses simulated media only."""
from playwright.sync_api import sync_playwright
from pathlib import Path

root = Path(__file__).resolve().parents[1]
with sync_playwright() as pw:
 b=pw.chromium.launch(channel='msedge')
 p=b.new_page(viewport={'width':1920,'height':1080})
 errors = []
 p.on('pageerror', lambda error: errors.append(error))
 p.set_content("""<body style="background:linear-gradient(120deg,#091536,#59336c)">""")
 p.evaluate("""() => {window.chrome=window.chrome||{};window.out=[];chrome.webview=new EventTarget();chrome.webview.postMessage=m=>out.push(m);window.arkuzo={onOverlay:f=>window.configure=f,onPause:f=>window.pause=f}; window.emit=data=>chrome.webview.dispatchEvent(new MessageEvent('message',{data}));window.fetch=async url=>({ok:true,json:async()=>url.includes('lrclib')?{syncedLyrics:'[00:00]first line\\n[00:22]second line\\n[00:28]last line'}:{results:[]}})}""")
 for f in ['music','overlay']:p.add_script_tag(path=str(root/f'ui/{f}.js'))
 p.evaluate("""() => {configure({showMusic:true,showClock:false,showWeather:false,showPc:false,showAgents:false,musicX:.39,musicY:.86});window.track={type:'musicState',media:{status:'playing',title:'Night Drive',artist:'Test Artist',album:'Starfall',app:'Spotify',duration:185,position:23,canNext:true,canPrev:true,canToggle:true,canShuffle:true,canRepeat:true,canSeek:true}};emit(track)}""")
 def click(selector):
  r=p.locator(selector).first.bounding_box(timeout=1800)
  for phase in ['down','up']:p.evaluate("m=>emit(m)",dict(type='musicPointer',phase=phase,x=r['x']+r['width']/2,y=r['y']+r['height']/2))
  p.wait_for_timeout(380)
 click('#np [data-mc=prev]')
 click('#np [data-mc=toggle]')
 click('#np [data-mc=next]')
 click('.np-t')
 click('[data-lyr]')
 assert p.locator('.bx-lines p.cur').inner_text() == 'second line'
 click('[data-lyroff="0.5"]')
 click('.bx-lines p.cur')
 click('[data-mc=shuffle]')
 click('[data-seek]')
 click('[data-full]')
 assert p.locator('#npf').is_visible()
 click('#npf [data-mc=repeat]')
 click('[data-nfclose]')
 commands = p.evaluate("out.filter(x=>x.type==='musicCommand')")
 assert [m['action'] for m in commands] == ['prev','toggle','next','seek','shuffle','seek','repeat']
 assert commands[3]['seconds'] == 21.8 and commands[5]['seconds'] == 93
 assert not errors, errors
 p.evaluate('pause(true);out=[]')
 p.wait_for_timeout(1100)
 assert p.evaluate('out.length') == 0
 p.evaluate('pause(false);configure({showMusic:false});out=[]')
 p.wait_for_timeout(1200)
 assert p.evaluate('out.length') == 0
 assert not errors, errors
 print("Galaxy Music passed")
 b.close()
