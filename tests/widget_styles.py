"""Exercise the same style, scale and normalized position messages as Adjust Mode."""
from pathlib import Path
import re
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
styles = re.findall(r"    '([^']+)': '([a-z0-9-]+)'", (root/'ui/overlay.js').read_text(encoding='utf8').split('function widgetAssetUrl')[0])
assert len(styles) == 10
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
      window.arkuzo={onPause:()=>{},onOverlay:f=>window.config=f};
      window.fetch=()=>new Promise(()=>{});
    }""")
    for f in ['music','overlay']:
        page.add_script_tag(path=str(root/f'ui/{f}.js'))
    page.wait_for_function("document.getElementById('arkuzo-global-overlay-host').shadowRoot.querySelector('link').sheet!==null",timeout=3000)
    page.evaluate("""() => {
      window.sh=document.getElementById('arkuzo-global-overlay-host').shadowRoot;
      window.keys=['clock','pc','weather','agents','music'];
      window.check=(name,scale,edge,global)=>{
        const cfg={widgetStyle:name,showMusic:true,widgetScale:global};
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
          sizes.push(b.w);
        });
        return sizes;
      };
    }""")
    for width,height in [(1920,1080),(1280,720),(768,1024),(800,480),(3840,2160)]:
        page.set_viewport_size(dict(width=width,height=height))
        for name,slug in styles:
            assert (root/'ui/widgets'/f'{slug}.png').is_file()
            page.evaluate("""name=>{
              const a=check(name,.55,0,75),b=check(name,1,1,100),c=check(name,1.8,1,125);
              if(a.some((v,i)=>v>=b[i] || b[i]>=c[i]))throw Error(name+' scale '+[a,b,c]);
              check(name,1,0,100);
            }""",name)
        print(width,height,'passed')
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
    assert not errors,errors
    browser.close()
