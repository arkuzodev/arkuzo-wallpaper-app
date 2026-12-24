// Shared by all color controls in the wallpaper inspector.
(function () {
  'use strict';
  const clamp = (x, max = 1) => Math.min(max, Math.max(0, x));
  const valid = x => /^#[0-9a-f]{6}$/i.test(x);
  const bytes = hex => hex.slice(1).match(/../g).map(x => parseInt(x, 16));
  const encode = channels => '#' + channels.map(n => Math.round(n).toString(16).padStart(2, '0')).join('');

  function hsv(hex, previousHue) {
    const [r, g, b] = bytes(hex);
    const v = Math.max(r,g,b), d = v - Math.min(r,g,b);
    let h = previousHue;
    if (d) {
      const sector = v === r ? (g-b)/d : v === g ? 2+(b-r)/d : 4+(r-g)/d;
      h = (sector * 60 + 360) % 360;
    }
    return [h, v ? d/v : 0, v/255];
  }

  function fromHSV(h, s, v) {
    return encode([5,3,1].map(n => {
      const k = (n + h/60) % 6;
      return 255 * v * (1 - s * clamp(Math.min(k, 4-k)));
    }));
  }

  window.createColorPicker = function (opt, saved, change) {
    const fallback = valid(opt.value) ? opt.value : '#ffffff';
    let cycling = !!(saved && valid(saved.arkuzoRainbow));
    let hex = cycling ? saved.arkuzoRainbow : valid(saved) ? saved : fallback;
    let [h,s,v] = hsv(hex, 0);
    const row = document.createElement('div');
    row.className = 'color-row';
    row.innerHTML = `
      <span class="opt-label"></span>
      <button type="button" class="color-pill" aria-haspopup="dialog" aria-expanded="false">
        <i></i><span></span><svg width="12" height="12" viewBox="0 0 12 12"><path d="M2.5 4.5 6 8l3.5-3.5"/></svg>
      </button>
      <button type="button" class="color-cycle" aria-pressed="false">
        <svg width="14" height="14" viewBox="0 0 16 16"><path d="M13.5 6A5.7 5.7 0 0 0 3 5L2 7m0-4v4h4m-3.5 3A5.7 5.7 0 0 0 13 11l1-2m0 4V9h-4"/></svg>
      </button>
      <div class="color-panel" popover="auto" role="dialog">
        <header><i></i><strong></strong><button type="button" title="Reset to default" aria-label="Reset to default">
          <svg width="16" height="16" viewBox="0 0 16 16"><path d="M2 3v4h4M2.2 7A5.8 5.8 0 1 1 3 11"/></svg>
        </button></header>
        <div class="color-pad" tabindex="0" role="group" aria-label="Saturation and brightness. Use arrow keys to adjust."><i></i></div>
        <input type="range" class="color-hue" min="0" max="360" aria-label="Hue">
        <div class="color-fields">
          <label>HEX<input type="text" spellcheck="false" maxlength="7" autocomplete="off"></label>
          <label>R<input inputmode="numeric" maxlength="3"></label>
          <label>G<input inputmode="numeric" maxlength="3"></label>
          <label>B<input inputmode="numeric" maxlength="3"></label>
        </div>
        <div class="color-presets"></div>
      </div>`;
    const el = selector => row.querySelector(selector);
    const pill = el('.color-pill'), cycle = el('.color-cycle'), panel = el('.color-panel');
    const pad = el('.color-pad'), hue = el('.color-hue');
    const [code,...rgb] = row.querySelectorAll('.color-fields input');
    el('.opt-label').textContent = el('strong').textContent = opt.label;
    panel.setAttribute('aria-label', opt.label);
    cycle.setAttribute('aria-label', 'Rainbow for ' + opt.label);
    pill.popoverTargetElement = panel;

    function paint() {
      row.style.setProperty('--picked', hex);
      el('.color-pill span').textContent = hex.toUpperCase();
      pill.setAttribute('aria-label', opt.label + ' ' + hex);
      cycle.setAttribute('aria-pressed', String(cycling));
      cycle.title = cycling ? 'Stop rainbow and restore ' + hex.toUpperCase() : 'Cycle through the rainbow';
      pad.style.backgroundColor = 'hsl(' + h + ' 100% 50%)';
      pad.firstElementChild.style.left = s*100 + '%';
      pad.firstElementChild.style.top = (1-v)*100 + '%';
      pad.title = Math.round(s*100) + '% saturation, ' + Math.round(v*100) + '% brightness';
      hue.value = h;
      hue.style.setProperty('--hue', h);
      if (document.activeElement !== code) code.value = hex.toUpperCase();
      bytes(hex).forEach((n,i) => { if (document.activeElement !== rgb[i]) rgb[i].value = n; });
      for (const btn of el('.color-presets').children) {
        btn.setAttribute('aria-pressed', String(btn.title === hex.toUpperCase()));
      }
    }

    function solid(value) {
      hex = value.toLowerCase();
      [h,s,v] = hsv(hex,h);
      cycling = false;
      paint();
      change(hex);
    }
    function adjust(preview) {
      hex = fromHSV(h,s,v);
      cycling = false;
      paint();
      change(hex, preview);
    }
    function place() {
      const rect = row.getBoundingClientRect();
      const beside = rect.top < panel.offsetHeight+16 && rect.bottom+panel.offsetHeight+16 > innerHeight
        && rect.left > panel.offsetWidth+28;
      const left = beside ? rect.left-panel.offsetWidth-28 : rect.right-panel.offsetWidth;
      const below = rect.bottom+8;
      panel.style.left = Math.max(8,Math.min(innerWidth-panel.offsetWidth-8,left)) + 'px';
      panel.style.top = clamp(beside ? rect.top-panel.offsetHeight/2 : below+panel.offsetHeight <= innerHeight-8 ? below :
        rect.top-panel.offsetHeight-8,innerHeight-panel.offsetHeight-8) + 'px';
    }
    panel.addEventListener('toggle', () => {
      const open = panel.matches(':popover-open');
      pill.setAttribute('aria-expanded',String(open));
      if (open) place();
    });
    const pane = document.getElementById('inspector-scroll');
    if (pane) {
      // Only observe the scroll container while the popover is visible.
      let watch;
      panel.addEventListener('beforetoggle', event => {
        if (watch) watch.abort();
        if (event.newState === 'open') {
          watch = new AbortController();
          pane.addEventListener('scroll', place, {signal:watch.signal});
          window.addEventListener('resize', place, {signal:watch.signal});
        }
      });
    }
    cycle.onclick = () => {
      cycling = !cycling;
      paint();
      change(cycling ? {arkuzoRainbow:hex} : hex);
    };
    el('header button').onclick = () => solid(fallback);
    function point(e) {
      const box = pad.getBoundingClientRect();
      s = clamp((e.clientX-box.left)/box.width);
      v = 1-clamp((e.clientY-box.top)/box.height);
      adjust(true);
    }
    pad.onpointerdown = e => {
      if (e.button !== 0 || !e.isPrimary) return;
      pad.setPointerCapture(e.pointerId);
      point(e);
    };
    pad.onpointermove = e => { if (pad.hasPointerCapture(e.pointerId)) point(e); };
    pad.onlostpointercapture = () => adjust(false);
    pad.onkeydown = e => {
      const step = e.shiftKey ? .1 : .01;
      if (e.key === 'ArrowUp') v = clamp(v+step);
      else if (e.key === 'ArrowDown') v = clamp(v-step);
      else if (e.key === 'ArrowLeft') s = clamp(s-step);
      else if (e.key === 'ArrowRight') s = clamp(s+step);
      else return;
      e.preventDefault();
      adjust(false);
    };
    hue.oninput = () => { h = +hue.value; adjust(true); };
    hue.onchange = () => adjust(false);
    for (const field of [code,...rgb]) {
      field.onfocus = () => field.select();
      field.onkeydown = e => { if (e.key === 'Enter') field.blur(); };
      field.oninput = () => {
        if (field === code) {
          const value = '#' + code.value.replace(/^#/,'');
          if (valid(value)) solid(value);
        } else if (rgb.every(x => /^\d{1,3}$/.test(x.value))) {
          solid(encode(rgb.map(x => clamp(+x.value,255))));
        }
      };
      field.onblur = paint;
    }
    for (const color of ['#FFFFFF','#FF526B','#FF821F','#FFD34B','#51E298','#29C8FF','#527BFF','#AA78FF','#FA65CA','#111827']) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.style.background = btn.title = color;
      btn.setAttribute('aria-label','Use ' + color);
      btn.onclick = () => solid(color);
      el('.color-presets').append(btn);
    }
    paint();
    return row;
  };
})();
