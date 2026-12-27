"""Exercise the same style, scale and normalized position messages as Adjust Mode."""
from pathlib import Path
import re
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
styles = re.findall(r"    '([^']+)': '([a-z0-9-]+)'", (root/'ui/overlay.js').read_text(encoding='utf8').split('function widgetAssetUrl')[0])
assert len(styles) == 10
FULL = dict(cpuName='AMD Ryzen Threadripper PRO 7995WX 96-Cores', cpu=100, memUsed=127.4, memTotal=128, down=987_000_000, up=99_000_000, uptime=8_640_000,
            gpu=dict(name='NVIDIA GeForce RTX 4090 Laptop GPU', load=100, temp=101, memUsed=24100, memTotal=24564, power=100, fan=3200, clock=2800),
            disks=[dict(name=n, total=8000, free=7999) for n in ('C:', 'D:', 'E:')],
            top=[dict(name='A very long process name.exe', pct=99.9, mem=32000)]*4,
            agents=[dict(name='Claude Code with a long name', key='c', status='Working', cpu=100, mem=12000, subprocs=12, uptime=864000)]*6)
EMPTY = dict(cpu=0, memUsed=0, memTotal=0, down=0, up=0, uptime=0, gpu=None, disks=[], top=[], agents=[])

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='msedge')
    page = browser.new_page(viewport=dict(width=1920,height=1080))
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.route('https://arkuzo-ui.local/**', lambda r: r.fulfill(headers={'Access-Control-Allow-Origin':'*'},path=root/'ui'/r.request.url.split('.local/')[1]))
    page.route('https://test.local/**', lambda r: r.fulfill(body='<meta charset=utf-8><body>',content_type='text/html'))
    page.goto('https://test.local/?previewOverlay=1')
    page.evaluate("""() => {
      window.chrome=window.chrome||{};
      chrome.webview=new EventTarget();
      window.reports=0;
      chrome.webview.postMessage=d=>{if(d.type==='widgetBounds'){window.bounds=d.bounds;reports++}};
      window.arkuzo={onPause:()=>{},onOverlay:f=>window.config=f,onTelemetry:f=>window.tele=f};
      window.fetch=()=>new Promise(()=>{});
    }""")
    for f in ['music','overlay']:
        page.add_script_tag(path=str(root/f'ui/{f}.js'))
    page.wait_for_function("document.getElementById('arkuzo-global-overlay-host').shadowRoot.querySelector('link').sheet!==null",timeout=3000)
    page.evaluate("""() => {
      window.sh=document.getElementById('arkuzo-global-overlay-host').shadowRoot;
      window.keys=['clock','pc','weather','agents','gpu','music','profiles'];
      window.check=(name,scale,edge,global)=>{
        const cfg={widgetStyle:name,showMusic:true,musicAlways:true,showGpu:true,showProfiles:true,profiles:tele.empty?[]:[{name:'Work',current:true},{name:'A profile name of forty characters, wow',current:false},{name:'Play',current:false}],widgetScale:global};
        for(const k of keys) {
          cfg[k+'X']=edge; cfg[k+'Y']=edge; cfg[k+'Scale']=scale;
        }
        config(cfg);
        const sizes=[];
        [...sh.querySelectorAll('.ov-slot')].forEach((slot,i)=>{
          const r=slot.getBoundingClientRect(), b=bounds[keys[i]];
          if(!b.visible || Math.abs(b.w-r.width)>1 || Math.abs(b.h-r.height)>1 ||
              Math.abs(b.x-r.left)>1 || Math.abs(b.y-r.top)>1 ||
              r.left<0 || r.top<0 || r.right>innerWidth || r.bottom>innerHeight)
            throw Error([name,keys[i],scale,edge,JSON.stringify(b),JSON.stringify(r)].join(' '));
          if(edge===0 && (r.left>25 || r.top>25)) throw Error('drag start');
          if(edge===1 && (innerWidth-r.right>26 || innerHeight-r.bottom>26)) throw Error('drag end');
          const face=slot.querySelector('.ov-card-surface');
          if(face && (face.scrollWidth-face.clientWidth>2 || face.scrollHeight-face.clientHeight>2))
            throw Error([name,keys[i],'overflow',face.scrollWidth,face.clientWidth,face.scrollHeight,face.clientHeight,scale].join(' '));
          // Values are the longest text that must never be cut off or leave its widget.
          for(const e of slot.querySelectorAll('.val,.gpu-dial b,.w-temp,.w-stat b,.ov-clock-time,.pc-title,.ag-title,.gpu-title')) {
            const t=document.createRange(); t.selectNodeContents(e); const q=t.getBoundingClientRect();
            if(q.width && (q.left<r.left || q.right>r.right+1 || q.top<r.top-r.height*.05 || q.bottom>r.bottom+r.height*.05)) throw Error([name,keys[i],e.className,'leaves the widget',scale].join(' '));
          }
          sizes.push(b.w);
        });
        return sizes;
      };
    }""")
    # Boxes pulled wide, flat, tall, small and large: kept to the pixel, and nothing leaves them.
    for name,_ in styles:
        for data in FULL, EMPTY:
            page.evaluate("d=>{tele(d);tele.empty=!d.agents.length}", data)
            for w,h in [(1.9,.75),(2.8,.55),(.72,2),(1.4,1.2),(.8,.5),(1.3,.32),(1,1)]:
                page.evaluate("""([name,w,h])=>{
                  const cfg={};for(const k of keys){cfg[k+'W']=w;cfg[k+'H']=h}
                  config(cfg); check(name,1,.5,100);
                  for(const k of keys) {
                    const b=bounds[k], smallest=parseFloat(sh.querySelectorAll('.ov-slot')[keys.indexOf(k)].style.getPropertyValue('--s'))<.51;
                    if(Math.abs(b.w/b.unit-w)>.03*w || (b.h/b.unit<h*.97) || (b.h/b.unit>h*1.03 && !smallest)) throw Error([name,k,'is not',w,h,JSON.stringify(b)].join(' '));
                  }
                }""",[name,w,h])
    page.evaluate("()=>{const cfg={};for(const k of keys){cfg[k+'W']=0;cfg[k+'H']=0}config(cfg)}")
    for width,height,language in [(1920,1080,'en'),(1920,1080,'de'),(1280,720,'en'),(768,1024,'de'),(800,480,'en'),(800,480,'de'),(3840,2160,'de')]:
        page.set_viewport_size(dict(width=width,height=height))
        page.evaluate('l=>config({language:l})', language)
        for name,slug in styles:
            assert (root/'ui/widgets'/f'{slug}.png').is_file()
            for data in FULL, EMPTY:
              page.evaluate("d=>{tele(d);tele.empty=!d.agents.length}", data)
              page.evaluate("""name=>{
              const a=check(name,.55,0,75),b=check(name,1,1,100),c=check(name,1.8,1,125);
              // A small screen caps the size, so there the step may be missing.
              const big=innerHeight>=1080;
              if(a.some((v,i)=>big ? v>=b[i] || b[i]>=c[i] : v>b[i]+1 || b[i]>c[i]+1))throw Error(name+' scale '+[a,b,c]);
              check(name,1,0,100);
            }""",name)
        print(width,height,language,'passed')
    page.evaluate('config({showMusic:false,clockX:.82,clockY:.04,pcX:.8,pcY:.19})')
    for name,_ in styles:
        assert page.evaluate("""name=>{
          config({widgetStyle:name});
          return bounds.clock.y+bounds.clock.h<=bounds.pc.y;
        }""",name)
    page.wait_for_timeout(150)
    count=page.evaluate('reports')
    page.wait_for_timeout(200)
    assert count==page.evaluate('reports')
    # Without a network at the start the weather is asked for again after a minute, not after half an hour.
    late = browser.new_page()
    late.clock.install()
    late.route('https://test.local/**', lambda r: r.fulfill(body='<body>',content_type='text/html'))
    late.goto('https://test.local/')
    late.evaluate("""() => {
      window.arkuzo={onPause:()=>{},onOverlay:f=>window.config=f,onTelemetry:()=>{}};
      window.asked=0;
      window.fetch=()=>{asked++;return Promise.reject(Error('offline'))};
    }""")
    late.add_script_tag(path=str(root/'ui/overlay.js'))
    late.evaluate("config({showWeather:true})")
    late.clock.run_for(1000)
    first = late.evaluate('asked')
    late.clock.run_for(58000)
    assert first and late.evaluate('asked')==first
    late.clock.run_for(2000)
    assert late.evaluate('asked')==2*first,(first,late.evaluate('asked'))
    late.close()
    # Forecast: every second hour of the preview's sample day, rain only from 10 %.
    page.goto('https://test.local/')
    page.evaluate("()=>new Promise(r=>{const f=document.createElement('iframe');f.onload=r;f.src='https://arkuzo-ui.local/widget-preview.html';document.body.append(f)})")
    page.evaluate("frames[0].postMessage({type:'config',data:{widgetStyle:'Retro 95',language:'en',showWeather:true,weatherUnits:'Celsius (°C)'}},'*')")
    hours=page.frames[1].wait_for_function("""()=>{const h=[...document.getElementById('arkuzo-global-overlay-host').shadowRoot.querySelectorAll('.w-hour')].map(x=>[...x.children].map(c=>c.textContent).join('|').replace('||','|'));return h.length&&h}""").json_value()
    assert hours==['15|22°|','17|24°|10%','19|20°|45%','21|17°|30%','23|15°|'],hours
    assert not errors,errors
    browser.close()
