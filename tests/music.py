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
 p.evaluate("""() => {window.chrome=window.chrome||{};window.out=[];chrome.webview=new EventTarget();chrome.webview.postMessage=m=>out.push(m);window.arkuzo={onOverlay:f=>window.configure=f,onPause:f=>{(window.listeners??=[]).push(f);window.pause=v=>listeners.forEach(fn=>fn(v))}}; window.emit=data=>chrome.webview.dispatchEvent(new MessageEvent('message',{data}));window.fetch=async url=>({ok:true,json:async()=>url.includes('lrclib')?{syncedLyrics:'[00:00]first line\\n[00:22]second line\\n[00:28]last line'}:{results:[]}})}""")
 p.evaluate("""() => {
   const start = window.setInterval, stop = window.clearInterval;
   window.intervals = new Map();
   window.setInterval = (fn, ms, ...args) => {
     const id = start(fn, ms, ...args);
     intervals.set(id, ms);
     return id;
   };
   window.clearInterval = id => { intervals.delete(id); stop(id); };
   const later = window.setTimeout, cancel = window.clearTimeout;
   window.clocks = new Set();
   window.setTimeout = (fn, ms, ...args) => {
     const id = later(() => { clocks.delete(id); fn(...args); }, ms);
     if (fn.name === 'updateClock') clocks.add(id);
     return id;
   };
   window.clearTimeout = id => { clocks.delete(id); cancel(id); };
 }""")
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
 # The earlier toggle paused playback. Exercise both stopped and running progress timers.
 assert p.evaluate('intervals.size === 1')
 p.evaluate('emit(track);track.media.status="playing";emit(track)')
 p.evaluate('configure({showClock:true, showWeather:true, weatherLocation:"48.1,11.6"});')
 assert p.evaluate('clocks.size === 1 && intervals.size === 3')
 p.evaluate('pause(true);out=[]')
 assert p.evaluate('clocks.size === 0 && intervals.size === 0')
 p.wait_for_timeout(1100)
 assert p.evaluate('out.length') == 0
 p.evaluate('pause(false);pause(false)')
 assert p.evaluate('clocks.size === 1 && intervals.size === 3')
 p.evaluate('configure({showMusic:false,showWeather:false,showClock:false});out=[]')
 assert p.evaluate('clocks.size === 0 && intervals.size === 0')
 p.wait_for_timeout(1200)
 assert p.evaluate('out.length') == 0
 assert not errors, errors
 # Without music there is no player on the desktop, only while widgets are arranged and in the preview of the app.
 shown = lambda: p.evaluate("document.querySelector('#np') ? 1 : [...document.querySelectorAll('*')].some(e => e.shadowRoot?.querySelector('#np')?.offsetWidth > 0)")
 p.evaluate('track.media.status="paused";configure({showMusic:true});emit(track)')
 p.evaluate('track.media.status="playing";emit(track)'); assert shown()
 p.evaluate('track.media.status="paused";emit(track)'); p.wait_for_timeout(4000); assert shown(), 'a short pause keeps it'
 p.evaluate('track.media.status="playing";emit(track)'); p.wait_for_timeout(6000); assert shown(), 'music again keeps it'
 p.evaluate('track.media.status="paused";emit(track);out=[]'); p.wait_for_timeout(9200); assert not shown(), 'gone after a stop'
 assert p.evaluate("out.filter(m => m.type === 'widgetBounds').at(-1).bounds.music.visible") is False
 p.evaluate('emit({type:"arranging",on:true})'); assert shown(), 'there while arranging'
 p.evaluate('emit({type:"arranging",on:false})'); p.wait_for_timeout(9200); assert not shown()
 p.evaluate('emit(track);emit({type:"musicState",media:null})'); assert not shown(), 'paused music does not bring it back'
 p.evaluate('track.media.status="playing";emit(track)'); assert shown(), 'back with the music'
 p.evaluate('configure({showMusic:false})'); assert not shown()
 p.evaluate('emit({type:"musicState",media:null});configure({showMusic:true,musicAlways:true})'); assert shown(), 'the preview always has it'
 assert not errors, errors
 print("Galaxy Music passed")
 b.close()
