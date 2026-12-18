/* Arkuzo Universal Desktop Widgets Overlay (Shadow DOM)
   Provides optional Clock, PC Statistics, and Weather Statistics on ALL wallpapers
   with free mouse-drag positioning, automatic resolution autofit, and bounds reporting. */
(function () {
  'use strict';
  if (window.__arkuzoOverlayMounted) return;
  window.__arkuzoOverlayMounted = true;

  var OVERLAY_CSS = [
    ':host { all: initial; position: fixed; inset: 0; pointer-events: none; z-index: 2147483647; font-family: "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif; color: #f3f7ff; }',
    '* { box-sizing: border-box; }',
    '[hidden] { display: none !important; }',
    '.ov-slot { position: fixed; top: 0; left: 0; transform-origin: top left; pointer-events: none; will-change: transform; }',

    /* Clock */
    '.ov-clock { padding: 4px 6px; text-shadow: 0 4px 26px rgba(0, 0, 0, 0.58); white-space: nowrap; }',
    '.ov-clock-time { font-size: 62px; font-weight: 200; letter-spacing: -0.02em; line-height: 0.98; font-variant-numeric: tabular-nums; color: rgba(255, 255, 255, 0.96); }',
    '.ov-clock-date { margin-top: 6px; font-size: 13px; font-weight: 400; letter-spacing: 0.11em; text-transform: uppercase; color: rgba(218, 230, 248, 0.78); }',

    /* Shared Obsidian Glass Card */
    '.ov-card { border-radius: 16px; background: rgba(11, 15, 24, var(--glass-a, 0.74)); border: 1px solid rgba(255, 255, 255, 0.13); backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px); box-shadow: 0 18px 46px rgba(0, 0, 0, 0.45); color: #f3f7ff; }',

    /* PC Statistics Card */
    '.ov-pc { width: 316px; padding: 15px 16px; }',
    '.pc-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 11px; }',
    '.pc-title-wrap { min-width: 0; }',
    '.pc-title { font-size: 13px; font-weight: 600; color: #f8fbff; letter-spacing: 0.01em; }',
    '.pc-sub { font-size: 11px; color: rgba(176, 192, 218, 0.75); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 1px; }',
    '.pc-pill { display: inline-flex; align-items: center; gap: 6px; padding: 3px 9px; border-radius: 999px; background: rgba(56, 189, 248, 0.13); border: 1px solid rgba(56, 189, 248, 0.28); font-size: 11px; font-weight: 600; font-variant-numeric: tabular-nums; color: #bae6fd; flex: none; }',
    '.pc-dot { width: 6px; height: 6px; border-radius: 50%; background: #38bdf8; box-shadow: 0 0 8px #38bdf8; }',

    '.kpis { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }',
    '.kpi { padding: 9px 10px; border-radius: 11px; background: rgba(255, 255, 255, 0.035); border: 1px solid rgba(255, 255, 255, 0.06); }',
    '.lbl { display: flex; align-items: center; gap: 5px; font-size: 10px; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; color: rgba(182, 198, 224, 0.72); }',
    '.dot { width: 5px; height: 5px; border-radius: 50%; background: var(--c, #38bdf8); }',
    '.val { margin-top: 3px; font-size: 18px; font-weight: 600; font-variant-numeric: tabular-nums; line-height: 1.15; color: #f8fbff; }',
    '.val small { font-size: 11px; font-weight: 500; color: rgba(200, 215, 235, 0.72); margin-left: 1px; }',
    '.sub { margin-top: 2px; font-size: 10.5px; color: rgba(168, 184, 208, 0.72); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
    '.spark { display: block; width: 100%; height: 18px; margin-top: 5px; }',
    '.meter { height: 4px; border-radius: 999px; background: rgba(255, 255, 255, 0.08); overflow: hidden; margin-top: 7px; }',
    '.meter > i { display: block; height: 100%; border-radius: 999px; background: var(--c, #38bdf8); }',

    '.disks { margin-top: 10px; padding-top: 9px; border-top: 1px solid rgba(255, 255, 255, 0.08); display: grid; gap: 6px; }',
    '.disk-row { display: grid; grid-template-columns: 26px 1fr auto; align-items: center; gap: 8px; font-size: 10.5px; color: rgba(198, 212, 232, 0.85); font-variant-numeric: tabular-nums; }',
    '.disk-row .meter { margin-top: 0; }',

    '.procs { margin-top: 10px; padding-top: 9px; border-top: 1px solid rgba(255, 255, 255, 0.08); display: grid; gap: 4px; }',
    '.procs-hdr { font-size: 10px; font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; color: rgba(168, 184, 208, 0.65); margin-bottom: 1px; }',
    '.proc-row { display: grid; grid-template-columns: 1fr auto auto; gap: 10px; font-size: 11px; color: rgba(214, 226, 245, 0.86); font-variant-numeric: tabular-nums; }',
    '.proc-name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
    '.proc-mem { color: rgba(168, 184, 208, 0.72); }',

    /* Weather Statistics Card */
    '.ov-weather { width: 274px; padding: 15px 17px; }',
    '.w-top { display: flex; align-items: center; gap: 13px; }',
    '.w-icon { width: 44px; height: 44px; flex: none; display: grid; place-items: center; }',
    '.w-icon svg { width: 42px; height: 42px; filter: drop-shadow(0 3px 10px rgba(0, 0, 0, 0.35)); }',
    '.w-temp { font-size: 30px; font-weight: 600; line-height: 1; font-variant-numeric: tabular-nums; letter-spacing: -0.02em; }',
    '.w-cond { margin-top: 3px; font-size: 12px; color: rgba(216, 228, 248, 0.85); }',
    '.w-loc { margin-top: 10px; padding-bottom: 10px; border-bottom: 1px solid rgba(255, 255, 255, 0.09); font-size: 11.5px; font-weight: 500; color: rgba(203, 218, 240, 0.82); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
    '.w-stats { margin-top: 10px; display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }',
    '.w-stat span { display: block; font-size: 10px; text-transform: uppercase; letter-spacing: 0.06em; color: rgba(168, 184, 208, 0.70); }',
    '.w-stat b { display: block; margin-top: 2px; font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums; }'
  ].join('\n');

  var SVG_ICONS = {
    'clear-day': '<svg viewBox="0 0 48 48" fill="none"><circle cx="24" cy="24" r="9.5" fill="#FDE047"/><g stroke="#FDE047" stroke-width="2.4" stroke-linecap="round"><path d="M24 6v4.5M24 37.5V42M6 24h4.5M37.5 24H42M11.3 11.3l3.2 3.2M33.5 33.5l3.2 3.2M36.7 11.3l-3.2 3.2M14.5 33.5l-3.2 3.2"/></g></svg>',
    'clear-night': '<svg viewBox="0 0 48 48" fill="none"><path d="M31.5 30.8A13.5 13.5 0 0 1 17.2 16.5a13.6 13.6 0 0 1 1.6-6.4 14 14 0 1 0 19.1 19.1 13.6 13.6 0 0 1-6.4 1.6Z" fill="#E2E8F0"/><circle cx="34" cy="12" r="1.8" fill="#BAE6FD"/><circle cx="38" cy="18" r="1.2" fill="#BAE6FD"/></svg>',
    'partly-cloudy': '<svg viewBox="0 0 48 48" fill="none"><circle cx="19" cy="18" r="7.5" fill="#FCD34D"/><path d="M16 36h17.5a6.5 6.5 0 0 0 .9-12.9A9.5 9.5 0 0 0 16.2 21a7.5 7.5 0 0 0-.2 15Z" fill="#F1F5F9"/></svg>',
    'cloudy': '<svg viewBox="0 0 48 48" fill="none"><path d="M13 35h21a7 7 0 0 0 .8-13.9A10.5 10.5 0 0 0 14.5 19a8 8 0 0 0-1.5 16Z" fill="#CBD5E1"/></svg>',
    'rain': '<svg viewBox="0 0 48 48" fill="none"><path d="M13 29h21a6.5 6.5 0 0 0 .8-12.9A10 10 0 0 0 15 14.2 7.5 7.5 0 0 0 13 29Z" fill="#94A3B8"/><g stroke="#38BDF8" stroke-width="2.4" stroke-linecap="round"><path d="M18 33l-2.5 6M25 33l-2.5 6M32 33l-2.5 6"/></g></svg>',
    'storm': '<svg viewBox="0 0 48 48" fill="none"><path d="M13 28h21a6.5 6.5 0 0 0 .8-12.9A10 10 0 0 0 15 13.2 7.5 7.5 0 0 0 13 28Z" fill="#64748B"/><path d="M25 28l-5 8h5l-2 7 8-10h-5l3-5Z" fill="#FACC15"/></svg>',
    'snow': '<svg viewBox="0 0 48 48" fill="none"><path d="M13 28h21a6.5 6.5 0 0 0 .8-12.9A10 10 0 0 0 15 13.2 7.5 7.5 0 0 0 13 28Z" fill="#E2E8F0"/><g fill="#BAE6FD"><circle cx="17" cy="34" r="2"/><circle cx="24" cy="37" r="2"/><circle cx="31" cy="34" r="2"/><circle cx="20.5" cy="40" r="1.5"/><circle cx="28.5" cy="40" r="1.5"/></g></svg>',
    'fog': '<svg viewBox="0 0 48 48" fill="none"><path d="M13 25h21a6 6 0 0 0 .8-11.9A9.5 9.5 0 0 0 15 11.5 7 7 0 0 0 13 25Z" fill="#CBD5E1"/><g stroke="#94A3B8" stroke-width="2.5" stroke-linecap="round"><path d="M11 31h26M14 36h20"/></g></svg>'
  };

  var ovCfg = {
    showClock: true,
    clockX: 0.82,
    clockY: 0.04,
    clockScale: 1.0,
    showPc: true,
    showProcesses: true,
    pcX: 0.80,
    pcY: 0.19,
    pcScale: 1.0,
    showWeather: false,
    weatherX: 0.03,
    weatherY: 0.74,
    weatherScale: 1.0,
    weatherLocation: '',
    weatherUnits: 'Celsius (°C)',
    glassOpacity: 74,
    widgetScale: 100
  };

  var hostEl = null;
  var shadow = null;
  var clockSlot = null, pcSlot = null, weatherSlot = null;
  var clockEl = null, clockTimeEl = null, clockDateEl = null;
  var pcEl = null, pcSubEl = null, pcBadgeEl = null, pcBodyEl = null;
  var weatherEl = null, wIconEl = null, wTempEl = null, wCondEl = null, wLocEl = null, wFeelsEl = null, wWindEl = null, wHumEl = null;
  var mounted = false;

  var pcHist = { cpu: [], net: [] };
  var lastPcData = null;
  var weatherData = null;
  var lastWeatherFetchKey = '';
  var weatherTimer = null;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function bytes(bps) {
    bps = bps || 0;
    if (bps < 1024) return Math.round(bps) + ' B/s';
    if (bps < 1048576) return Math.round(bps / 1024) + ' KB/s';
    return (bps / 1048576).toFixed(1) + ' MB/s';
  }

  function uptime(s) {
    var d = Math.floor(s / 86400);
    var h = Math.floor((s % 86400) / 3600);
    var m = Math.floor((s % 3600) / 60);
    return (d ? d + 'd ' : '') + h + 'h ' + m + 'm';
  }

  function meterHtml(pct, c) {
    var w = Math.max(0, Math.min(100, pct || 0)).toFixed(0);
    return '<div class="meter" style="--c:' + c + '"><i style="width:' + w + '%"></i></div>';
  }

  function sparkHtml(key, color, max) {
    var h = pcHist[key];
    var n = h.length;
    if (n < 2) return '<svg class="spark" viewBox="0 0 100 20" preserveAspectRatio="none"></svg>';
    var pts = h.map(function (v, i) {
      var x = (100 - ((n - 1 - i) * 100) / 49).toFixed(1);
      var y = (19 - Math.min(1, (v || 0) / max) * 17).toFixed(1);
      return x + ',' + y;
    }).join(' ');
    var x0 = (100 - ((n - 1) * 100) / 49).toFixed(1);
    return '<svg class="spark" viewBox="0 0 100 20" preserveAspectRatio="none">' +
      '<polygon fill="' + color + '" fill-opacity="0.16" points="' + x0 + ',20 ' + pts + ' 100,20"/>' +
      '<polyline fill="none" stroke="' + color + '" stroke-width="1.5" vector-effect="non-scaling-stroke" points="' + pts + '"/>' +
      '</svg>';
  }

  function hideLegacyWallpaperHuds() {
    if (window.location.search.indexOf('preview=') !== -1) return;
    var ids = ['weather-clock', 'weather-hud', 'rhythm-clock', 'hud'];
    for (var i = 0; i < ids.length; i++) {
      var el = document.getElementById(ids[i]);
      if (el) {
        el.hidden = true;
        el.style.display = 'none';
      }
    }
  }

  function ensureMounted() {
    if (mounted) return true;
    var root = document.documentElement || document.body;
    if (!root) return false;

    hideLegacyWallpaperHuds();

    hostEl = document.createElement('div');
    hostEl.id = 'arkuzo-global-overlay-host';
    shadow = hostEl.attachShadow({ mode: 'open' });

    var st = document.createElement('style');
    st.textContent = OVERLAY_CSS;
    shadow.appendChild(st);

    // 3 independent free-coordinate slots
    clockSlot = document.createElement('div');
    clockSlot.className = 'ov-slot';
    clockEl = document.createElement('div');
    clockEl.className = 'ov-clock';
    clockEl.innerHTML = '<div class="ov-clock-time">00:00</div><div class="ov-clock-date"></div>';
    clockTimeEl = clockEl.querySelector('.ov-clock-time');
    clockDateEl = clockEl.querySelector('.ov-clock-date');
    clockSlot.appendChild(clockEl);
    shadow.appendChild(clockSlot);

    pcSlot = document.createElement('div');
    pcSlot.className = 'ov-slot';
    pcEl = document.createElement('div');
    pcEl.className = 'ov-card ov-pc';
    pcEl.innerHTML =
      '<div class="pc-head">' +
        '<div class="pc-title-wrap"><div class="pc-title">System</div><div class="pc-sub">Waiting for telemetry...</div></div>' +
        '<div class="pc-pill"><i class="pc-dot"></i><span>--%</span></div>' +
      '</div>' +
      '<div class="pc-body"></div>';
    pcSubEl = pcEl.querySelector('.pc-sub');
    pcBadgeEl = pcEl.querySelector('.pc-pill span');
    pcBodyEl = pcEl.querySelector('.pc-body');
    pcSlot.appendChild(pcEl);
    shadow.appendChild(pcSlot);

    weatherSlot = document.createElement('div');
    weatherSlot.className = 'ov-slot';
    weatherEl = document.createElement('div');
    weatherEl.className = 'ov-card ov-weather';
    weatherEl.innerHTML =
      '<div class="w-top">' +
        '<div class="w-icon"></div>' +
        '<div><div class="w-temp">--°</div><div class="w-cond">Loading weather...</div></div>' +
      '</div>' +
      '<div class="w-loc">Detecting location...</div>' +
      '<div class="w-stats">' +
        '<div class="w-stat"><span>Feels</span><b>--°</b></div>' +
        '<div class="w-stat"><span>Wind</span><b>-- km/h</b></div>' +
        '<div class="w-stat"><span>Humidity</span><b>--%</b></div>' +
      '</div>';
    wIconEl = weatherEl.querySelector('.w-icon');
    wTempEl = weatherEl.querySelector('.w-temp');
    wCondEl = weatherEl.querySelector('.w-cond');
    wLocEl = weatherEl.querySelector('.w-loc');
    var wStatVals = weatherEl.querySelectorAll('.w-stat b');
    wFeelsEl = wStatVals[0];
    wWindEl = wStatVals[1];
    wHumEl = wStatVals[2];
    weatherSlot.appendChild(weatherEl);
    shadow.appendChild(weatherSlot);

    root.appendChild(hostEl);
    mounted = true;
    applyLayout();
    tickClock();
    setInterval(tickClock, 1000);
    return true;
  }

  var lastTimeStr = '', lastDateStr = '';
  function tickClock() {
    if (!mounted || !ovCfg.showClock) return;
    var d = new Date();
    var t = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    if (t !== lastTimeStr) {
      lastTimeStr = t;
      clockTimeEl.textContent = t;
    }
    var ds = d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
    if (ds !== lastDateStr) {
      lastDateStr = ds;
      clockDateEl.textContent = ds;
    }
  }

  function clampNum(v, lo, hi, fallback) {
    var n = Number(v);
    if (!isFinite(n)) return fallback;
    return Math.max(lo, Math.min(hi, n));
  }

  function positionSlot(slot, normX, normY, itemScale, baseScale, vw, vh) {
    if (slot.hidden) return;
    slot.style.transform = 'translate3d(0px,0px,0) scale(1)';
    var natW = slot.offsetWidth || 1;
    var natH = slot.offsetHeight || 1;
    var desiredScale = baseScale * clampNum(itemScale, 0.55, 1.80, 1.0);
    var fitScale = Math.min(desiredScale, (vh - 36) / natH, (vw * 0.65) / natW);
    fitScale = Math.max(0.45, fitScale);

    var scaledW = natW * fitScale;
    var scaledH = natH * fitScale;
    var px = Math.round(clampNum(normX, 0, 1, 0.03) * vw);
    var py = Math.round(clampNum(normY, 0, 1, 0.04) * vh);
    px = Math.max(14, Math.min(Math.max(14, vw - scaledW - 14), px));
    py = Math.max(14, Math.min(Math.max(14, vh - scaledH - 14), py));

    slot.style.transform = 'translate3d(' + px + 'px, ' + py + 'px, 0) scale(' + fitScale.toFixed(3) + ')';
  }

  function applyLayout() {
    if (!ensureMounted()) return;
    hideLegacyWallpaperHuds();

    var alpha = Math.max(0.18, Math.min(1, (Number(ovCfg.glassOpacity) || 74) / 100)).toFixed(2);
    hostEl.style.setProperty('--glass-a', alpha);

    clockSlot.hidden = !ovCfg.showClock;
    pcSlot.hidden = !ovCfg.showPc;
    weatherSlot.hidden = !ovCfg.showWeather;

    var cx = clampNum(ovCfg.clockX, 0, 1, 0.82);
    clockEl.style.textAlign = cx > 0.58 ? 'right' : (cx > 0.36 ? 'center' : 'left');

    autoFitWidgets();
  }

  function autoFitWidgets() {
    if (!mounted) return;
    var vw = window.innerWidth || 1920;
    var vh = window.innerHeight || 1080;
    var userScale = Math.max(0.75, Math.min(1.25, (Number(ovCfg.widgetScale) || 100) / 100));
    var baseScale = Math.min(1.12, Math.max(0.76, vh / 1080)) * userScale;

    positionSlot(clockSlot, ovCfg.clockX, ovCfg.clockY, ovCfg.clockScale, baseScale, vw, vh);
    positionSlot(pcSlot, ovCfg.pcX, ovCfg.pcY, ovCfg.pcScale, baseScale, vw, vh);
    positionSlot(weatherSlot, ovCfg.weatherX, ovCfg.weatherY, ovCfg.weatherScale, baseScale, vw, vh);

    reportWidgetBounds();
  }

  function reportWidgetBounds() {
    if (!mounted || !window.chrome || !window.chrome.webview) return;
    try {
      var res = {};
      var map = { clock: clockSlot, pc: pcSlot, weather: weatherSlot };
      for (var k in map) {
        var el = map[k];
        if (!el || el.hidden) {
          res[k] = { visible: false };
        } else {
          var rc = el.getBoundingClientRect();
          res[k] = {
            visible: rc.width > 4 && rc.height > 4,
            x: Math.round(rc.left),
            y: Math.round(rc.top),
            w: Math.round(rc.width),
            h: Math.round(rc.height)
          };
        }
      }
      window.chrome.webview.postMessage({ type: 'widgetBounds', bounds: res });
    } catch (e) {}
  }

  window.addEventListener('resize', autoFitWidgets);

  function renderPc(pc) {
    lastPcData = pc;
    if (!ensureMounted() || !pc) return;
    pcHist.cpu.push(pc.cpu || 0);
    pcHist.net.push(pc.down || 0);
    if (pcHist.cpu.length > 50) pcHist.cpu.shift();
    if (pcHist.net.length > 50) pcHist.net.shift();

    var g = pc.gpu;
    var memPct = pc.memTotal ? (pc.memUsed / pc.memTotal) * 100 : 0;

    pcSubEl.textContent = (pc.host || 'PC') + ' · up ' + uptime(pc.uptime || 0);
    pcBadgeEl.textContent = Math.round(pc.cpu || 0) + '%' + (g && isFinite(g.temp) ? ' · ' + Math.round(g.temp) + '°C' : '');

    var h = '<div class="kpis">';
    h += '<div class="kpi" style="--c:#38bdf8"><div class="lbl"><i class="dot"></i>CPU</div>' +
      '<div class="val">' + Math.round(pc.cpu || 0) + '<small>%</small></div>' +
      '<div class="sub">' + esc(pc.cpuName || '') + '</div>' +
      sparkHtml('cpu', '#38bdf8', 100) + '</div>';

    h += '<div class="kpi" style="--c:#a78bfa"><div class="lbl"><i class="dot"></i>RAM</div>' +
      '<div class="val">' + (pc.memUsed || 0).toFixed(1) + '<small>/' + (pc.memTotal || 0).toFixed(0) + ' GB</small></div>' +
      '<div class="sub">' + Math.round(memPct) + '% used</div>' +
      meterHtml(memPct, '#a78bfa') + '</div>';

    if (g) {
      h += '<div class="kpi" style="--c:#34d399"><div class="lbl"><i class="dot"></i>GPU</div>' +
        '<div class="val">' + (isFinite(g.load) ? Math.round(g.load) : 0) + '<small>%</small></div>' +
        '<div class="sub">' + Math.round(g.temp || 0) + '°C · ' + ((g.memUsed || 0) / 1024).toFixed(1) + 'G</div>' +
        meterHtml(g.load || 0, '#34d399') + '</div>';
    } else {
      h += '<div class="kpi" style="--c:#34d399"><div class="lbl"><i class="dot"></i>GPU</div>' +
        '<div class="val">--</div><div class="sub">No telemetry</div></div>';
    }

    var netMax = Math.max(65536, Math.max.apply(null, pcHist.net.length ? pcHist.net : [65536]));
    h += '<div class="kpi" style="--c:#fbbf24"><div class="lbl"><i class="dot"></i>Net</div>' +
      '<div class="val">' + esc(bytes(pc.down || 0)) + '</div>' +
      '<div class="sub">↑ ' + esc(bytes(pc.up || 0)) + '</div>' +
      sparkHtml('net', '#fbbf24', netMax) + '</div>';
    h += '</div>';

    if (pc.disks && pc.disks.length) {
      h += '<div class="disks">';
      for (var i = 0; i < Math.min(3, pc.disks.length); i++) {
        var d = pc.disks[i];
        var used = Math.max(0, (d.total || 0) - (d.free || 0));
        var dp = d.total ? (used / d.total) * 100 : 0;
        h += '<div class="disk-row"><span>' + esc(d.name) + '</span>' + meterHtml(dp, '#60a5fa') +
          '<span>' + Math.round(d.free || 0) + ' GB free</span></div>';
      }
      h += '</div>';
    }

    if (ovCfg.showProcesses && pc.top && pc.top.length) {
      h += '<div class="procs"><div class="procs-hdr">Top Processes</div>';
      for (var p = 0; p < Math.min(4, pc.top.length); p++) {
        var pr = pc.top[p];
        h += '<div class="proc-row"><span class="proc-name">' + esc(pr.name) + '</span>' +
          '<span>' + (pr.pct || 0).toFixed(1) + '%</span>' +
          '<span class="proc-mem">' + Math.round(pr.mem || 0) + 'M</span></div>';
      }
      h += '</div>';
    }

    pcBodyEl.innerHTML = h;
    autoFitWidgets();
  }

  // ---------- Weather Fetching (30-Min Cache) ----------
  var W_CACHE_KEY = 'arkuzo_overlay_weather_v1';
  var W_TTL_MS = 30 * 60 * 1000;

  function parseLoc(raw) {
    if (!raw) return null;
    try {
      var o = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (o && typeof o.lat === 'number' && typeof o.lon === 'number') return o;
    } catch (e) {}
    return null;
  }

  function mapWeather(code, isDay) {
    if (code >= 95) return { icon: 'storm', label: 'Thunderstorm' };
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { icon: 'snow', label: 'Snowfall' };
    if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return { icon: 'rain', label: 'Rain' };
    if (code === 45 || code === 48) return { icon: 'fog', label: 'Foggy' };
    if (code === 0) return { icon: isDay ? 'clear-day' : 'clear-night', label: isDay ? 'Clear Sky' : 'Clear Night' };
    if (!isDay) return { icon: 'clear-night', label: 'Cloudy Night' };
    return { icon: code >= 3 ? 'cloudy' : 'partly-cloudy', label: code >= 3 ? 'Overcast' : 'Partly Cloudy' };
  }

  function formatTemp(c) {
    if (c == null || isNaN(c)) return '--°';
    return String(ovCfg.weatherUnits || '').indexOf('Fahrenheit') !== -1
      ? (Math.round(c * 9 / 5 + 32) + '°F')
      : (Math.round(c) + '°C');
  }

  function renderWeather() {
    if (!ensureMounted()) return;
    if (!weatherData) {
      wIconEl.innerHTML = SVG_ICONS['partly-cloudy'];
      return;
    }
    var mapped = mapWeather(weatherData.code, weatherData.isDay);
    wIconEl.innerHTML = SVG_ICONS[mapped.icon] || SVG_ICONS['partly-cloudy'];
    wTempEl.textContent = formatTemp(weatherData.tempC);
    wCondEl.textContent = mapped.label;
    wLocEl.textContent = weatherData.locName || 'Local Weather';
    wFeelsEl.textContent = formatTemp(weatherData.feelsC);
    wWindEl.textContent = Math.round(weatherData.windKmh || 0) + ' km/h';
    wHumEl.textContent = Math.round(weatherData.humidity || 0) + '%';
    autoFitWidgets();
  }

  function fetchWeatherFor(loc, forceRefresh) {
    try {
      if (!forceRefresh) {
        var cRaw = localStorage.getItem(W_CACHE_KEY);
        if (cRaw) {
          var c = JSON.parse(cRaw);
          if (c && c.ts && (Date.now() - c.ts) < W_TTL_MS &&
              Math.abs(c.lat - loc.lat) < 0.05 && Math.abs(c.lon - loc.lon) < 0.05) {
            weatherData = c.data;
            renderWeather();
            return;
          }
        }
      }
    } catch (e) {}

    var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + loc.lat + '&longitude=' + loc.lon +
      '&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day&timezone=auto';
    fetch(url).then(function (r) { return r.json(); }).then(function (d) {
      if (!d || !d.current) return;
      var cur = d.current;
      weatherData = {
        tempC: cur.temperature_2m,
        feelsC: cur.apparent_temperature,
        humidity: cur.relative_humidity_2m,
        code: cur.weather_code,
        windKmh: cur.wind_speed_10m,
        isDay: cur.is_day === 1,
        locName: loc.name || 'Local Weather'
      };
      try {
        localStorage.setItem(W_CACHE_KEY, JSON.stringify({ ts: Date.now(), lat: loc.lat, lon: loc.lon, data: weatherData }));
      } catch (e) {}
      renderWeather();
    }).catch(function () {});
  }

  function syncWeather(forceRefresh) {
    if (!ovCfg.showWeather) return;
    var loc = parseLoc(ovCfg.weatherLocation);
    if (loc) {
      fetchWeatherFor(loc, forceRefresh);
      return;
    }

    try {
      if (!forceRefresh) {
        var cRaw = localStorage.getItem(W_CACHE_KEY);
        if (cRaw) {
          var c = JSON.parse(cRaw);
          if (c && c.ts && (Date.now() - c.ts) < W_TTL_MS && c.data) {
            weatherData = c.data;
            renderWeather();
            return;
          }
        }
      }
    } catch (e) {}

    fetch('https://ipwho.is/').then(function (r) { return r.json(); }).then(function (ip) {
      if (ip && ip.latitude && ip.longitude) {
        fetchWeatherFor({
          lat: Number(ip.latitude),
          lon: Number(ip.longitude),
          name: ip.city ? (ip.city + (ip.country ? ', ' + ip.country : '')) : 'Local Weather'
        }, true);
      }
    }).catch(function () {
      fetch('https://get.geojs.io/v1/ip/geo.json').then(function (r) { return r.json(); }).then(function (g) {
        if (g && g.latitude && g.longitude) {
          fetchWeatherFor({
            lat: Number(g.latitude),
            lon: Number(g.longitude),
            name: g.city ? (g.city + (g.country ? ', ' + g.country : '')) : 'Local Weather'
          }, true);
        }
      }).catch(function () {});
    });
  }

  function applyOverlayConfig(next) {
    if (!next) return;
    var prevLoc = ovCfg.weatherLocation;
    for (var k in next) {
      if (Object.prototype.hasOwnProperty.call(next, k)) ovCfg[k] = next[k];
    }
    applyLayout();
    if (lastPcData) renderPc(lastPcData);

    if (ovCfg.showWeather) {
      var locChanged = String(prevLoc || '') !== String(ovCfg.weatherLocation || '');
      if (!weatherData || locChanged || lastWeatherFetchKey !== String(ovCfg.weatherLocation || '')) {
        lastWeatherFetchKey = String(ovCfg.weatherLocation || '');
        syncWeather(locChanged);
      } else {
        renderWeather();
      }
      if (!weatherTimer) {
        weatherTimer = setInterval(function () { syncWeather(true); }, W_TTL_MS);
      }
    }
  }

  function initBridge() {
    if (window.arkuzo) {
      if (window.arkuzo.onOverlay) window.arkuzo.onOverlay(applyOverlayConfig);
      if (window.arkuzo.onTelemetry) window.arkuzo.onTelemetry(renderPc);
    }

    if (window.chrome && window.chrome.webview) {
      window.chrome.webview.addEventListener('message', function (ev) {
        var m = ev.data;
        if (m && m.type === 'requestBounds') reportWidgetBounds();
      });
    }

    if (window.location.search.indexOf('previewOverlay=1') !== -1) {
      applyOverlayConfig({
        showClock: true,
        clockX: 0.82,
        clockY: 0.04,
        showPc: true,
        showProcesses: true,
        pcX: 0.80,
        pcY: 0.19,
        showWeather: true,
        weatherX: 0.03,
        weatherY: 0.74,
        glassOpacity: 74,
        widgetScale: 100
      });
      weatherData = {
        tempC: 21,
        feelsC: 20,
        humidity: 52,
        code: 2,
        windKmh: 12,
        isDay: true,
        locName: 'Berlin, Germany'
      };
      renderWeather();
      renderPc({
        host: 'DESKTOP-ARKUZO',
        cpuName: 'Intel Core i5-14400F',
        cpu: 12,
        memUsed: 8.4,
        memTotal: 16.0,
        gpu: { name: 'RTX 5060', load: 4, temp: 40, memUsed: 1640, memTotal: 8151 },
        disks: [{ name: 'C:', total: 952.8, free: 216.0 }, { name: 'G:', total: 952.8, free: 205.0 }],
        down: 24576,
        up: 5120,
        uptime: 18420,
        top: [
          { name: 'Arkuzo', pct: 0.4, mem: 145 },
          { name: 'Code', pct: 1.8, mem: 640 },
          { name: 'Discord', pct: 0.3, mem: 420 }
        ]
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      ensureMounted();
      initBridge();
    });
  } else {
    ensureMounted();
    initBridge();
  }
})();
