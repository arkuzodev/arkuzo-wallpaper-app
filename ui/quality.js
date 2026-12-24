// Settings for the quality preset and battery mode, and the hint below a theme's FPS slider.
(function () {
  'use strict';
  var perf = {}, hint, slider;

  function choice(id, key) {
    var wrap = document.getElementById(id);
    var btn = wrap.querySelector('.select-btn');
    var menu = wrap.querySelector('.select-menu');
    function open(on) {
      menu.hidden = !on;
      wrap.classList.toggle('open', on);
      btn.setAttribute('aria-expanded', String(on));
    }
    btn.addEventListener('click', function () { open(menu.hidden); });
    wrap.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !menu.hidden) { open(false); btn.focus(); }
    });
    wrap.addEventListener('focusout', function (e) {
      if (e.relatedTarget && !wrap.contains(e.relatedTarget)) open(false);
    });
    menu.addEventListener('click', function (e) {
      var item = e.target.closest('.select-item');
      if (!item) return;
      open(false);
      btn.focus();
      if (item.dataset.value === perf[key]) return;
      perf[key] = item.dataset.value;
      render();
      window.chrome.webview.postMessage({ type: 'setPerformance', quality: perf.quality, batteryMode: perf.batteryMode });
    });
    return function () {
      menu.querySelectorAll('.select-item').forEach(function (x) {
        var on = x.dataset.value === perf[key];
        x.classList.toggle('active', on);
        x.setAttribute('aria-current', String(on));
        if (on) btn.querySelector('span').textContent = x.textContent;
      });
    };
  }

  var showQuality = choice('quality-wrap', 'quality');
  var showBattery = choice('battery-wrap', 'batteryMode');

  function render() {
    showQuality();
    showBattery();
    document.getElementById('battery-row').hidden = !perf.hasBattery;
    updateHint();
  }

  function updateHint() {
    if (!hint) return;
    hint.hidden = !(perf.fps && Number(slider.value) > perf.fps);
    hint.textContent = hint.hidden ? '' : 'Limited to ' + perf.fps + ' by ' + perf.fpsBy;
  }

  // The slider keeps the user's own value. This says when a lower limit applies.
  window.addFpsHint = function (block, input) {
    slider = input;
    hint = document.createElement('div');
    hint.id = 'fps-hint';
    hint.className = 'loc-hint';
    slider.setAttribute('aria-describedby', hint.id);
    slider.addEventListener('input', updateHint);
    block.appendChild(hint);
    updateHint();
  };

  if (window.chrome && window.chrome.webview) {
    window.chrome.webview.addEventListener('message', function (ev) {
      var m = ev.data;
      if (!m) return;
      if (m.type === 'performance') perf = m.data;
      else if (m.type === 'state' && m.data && m.data.performance) perf = m.data.performance;
      else return;
      render();
    });
  }
})();
