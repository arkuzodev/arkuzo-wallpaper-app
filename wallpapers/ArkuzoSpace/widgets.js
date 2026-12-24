/* Arkuzo Space Standalone HUD: Clock + Native PC Telemetry (no external server, no Agents panel) */
(function () {
  'use strict';

  var clockEl = document.getElementById('clock');
  var clockTimeEl = document.getElementById('clock-time');
  var clockDateEl = document.getElementById('clock-date');

  var pcPanel = document.getElementById('widget-pc');
  var pcSubEl = document.getElementById('pc-sub');
  var pcDotEl = document.getElementById('pc-dot');
  var pcBadgeEl = document.getElementById('pc-badge');
  var pcBadgeTxt = document.getElementById('pc-badge-txt');
  var pcBodyEl = document.getElementById('pc-body');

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
    return (d ? d + ' T ' : '') + h + ' Std ' + m + ' Min';
  }

  function meterHtml(pct, c) {
    var w = Math.max(0, Math.min(100, pct || 0)).toFixed(0);
    return '<div class="meter" style="--c:' + c + '"><i style="width:' + w + '%"></i></div>';
  }

  var isPreview = window.location.search.indexOf('preview=1') !== -1;
  var hudEl = document.getElementById('hud');

  // ---------- Clock ----------
  var lastTimeStr = '';
  var lastDateStr = '';
  function tickClock() {
    if (!isPreview && hudEl && (hudEl.hidden || hudEl.style.display === 'none')) return;
    if (!clockEl || clockEl.hidden) return;
    var d = new Date();
    var tStr = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    if (tStr !== lastTimeStr) {
      lastTimeStr = tStr;
      clockTimeEl.textContent = tStr;
    }
    var dStr = d.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
    if (dStr !== lastDateStr) {
      lastDateStr = dStr;
      clockDateEl.textContent = dStr;
    }
  }
  var clockTimer, paused = false;
  function syncClock() {
    clearTimeout(clockTimer);
    if (paused || document.hidden || !clockEl || clockEl.hidden || (hudEl && hudEl.hidden)) return;
    tickClock();
    clockTimer = setTimeout(syncClock, 60000 - Date.now() % 60000);
  }
  document.addEventListener('visibilitychange', syncClock);
  document.addEventListener('DOMContentLoaded', syncClock);
  syncClock();

  // ---------- Native PC Telemetry ----------
  var pcHist = { cpu: [], net: [] };

  function sparkHtml(key, color, max) {
    var h = pcHist[key];
    var n = h.length;
    if (n < 2) return '<svg class="spark" viewBox="0 0 100 20" preserveAspectRatio="none" aria-hidden="true"></svg>';
    var pts = h.map(function (v, i) {
      var x = (100 - ((n - 1 - i) * 100) / 59).toFixed(1);
      var y = (19 - Math.min(1, (v || 0) / max) * 17).toFixed(1);
      return x + ',' + y;
    }).join(' ');
    var x0 = (100 - ((n - 1) * 100) / 59).toFixed(1);
    return '<svg class="spark" viewBox="0 0 100 20" preserveAspectRatio="none" aria-hidden="true">' +
      '<polygon fill="' + color + '" fill-opacity="0.16" points="' + x0 + ',20 ' + pts + ' 100,20"/>' +
      '<polyline fill="none" stroke="' + color + '" stroke-width="1.5" vector-effect="non-scaling-stroke" points="' + pts + '"/>' +
      '</svg>';
  }

  function renderPc(pc) {
    if (!isPreview && hudEl && (hudEl.hidden || hudEl.style.display === 'none')) return;
    if (!pc || !pcPanel) return;
    pcHist.cpu.push(pc.cpu || 0);
    pcHist.net.push(pc.down || 0);
    if (pcHist.cpu.length > 60) pcHist.cpu.shift();
    if (pcHist.net.length > 60) pcHist.net.shift();

    var g = pc.gpu;
    var memPct = pc.memTotal ? (pc.memUsed / pc.memTotal) * 100 : 0;

    pcSubEl.textContent = (pc.host || 'PC') + ' · läuft ' + uptime(pc.uptime || 0);
    pcDotEl.className = 'status-dot';
    pcBadgeEl.className = 'panel-pill';
    pcBadgeTxt.textContent = Math.round(pc.cpu || 0) + '%' + (g && isFinite(g.temp) ? ' · ' + Math.round(g.temp) + '°C' : '');

    var h = '<div class="kpis">';
    h += '<div class="kpi well" style="--c:#38bdf8"><div class="lbl"><i class="dot"></i>CPU</div>' +
      '<div class="val">' + Math.round(pc.cpu || 0) + '<small>%</small></div>' +
      '<div class="sub">' + esc(pc.cpuName || '') + '</div>' +
      sparkHtml('cpu', '#38bdf8', 100) + '</div>';

    h += '<div class="kpi well" style="--c:#a78bfa"><div class="lbl"><i class="dot"></i>RAM</div>' +
      '<div class="val">' + (pc.memUsed || 0).toFixed(1) + '<small>/ ' + (pc.memTotal || 0).toFixed(0) + ' GB</small></div>' +
      '<div class="sub">' + Math.round(memPct) + ' % belegt</div>' +
      meterHtml(memPct, '#a78bfa') + '</div>';

    if (g) {
      var tc = g.temp >= 80 ? '#f87171' : g.temp >= 70 ? '#fbbf24' : '#34d399';
      var vramStr = (g.memUsed / 1024).toFixed(1) + '/' + (g.memTotal / 1024).toFixed(0) + ' GB';
      h += '<div class="kpi well" style="--c:#34d399"><div class="lbl"><i class="dot"></i>GPU</div>' +
        '<div class="val">' + Math.round(g.load || 0) + '<small>%</small></div>' +
        '<div class="sub"><span style="color:' + tc + '">' + Math.round(g.temp || 0) + ' °C</span> · ' + vramStr + (g.power ? ' · ' + Math.round(g.power) + ' W' : '') + '</div>' +
        meterHtml(g.load || 0, '#34d399') + '</div>';
    }

    var netMax = Math.max.apply(null, pcHist.net.concat(102400));
    h += '<div class="kpi well" style="--c:#fbbf24"><div class="lbl"><i class="dot"></i>Netz</div>' +
      '<div class="val" style="font-size:14.5px;margin-top:6px">↓ ' + esc(bytes(pc.down)) + '</div>' +
      '<div class="sub">↑ ' + esc(bytes(pc.up)) + '</div>' +
      sparkHtml('net', '#fbbf24', netMax) + '</div>';
    h += '</div>';

    if (pc.disks && pc.disks.length) {
      h += '<div class="disks">';
      pc.disks.forEach(function (d) {
        var used = d.total ? ((d.total - d.free) / d.total) * 100 : 0;
        var dc = used > 90 ? '#f87171' : '#818cf8';
        h += '<div class="drv well"><div class="drv-top"><b>' + esc(d.name) + '</b><span>' + Math.round(d.free) + ' GB frei · ' + Math.round(used) + '%</span></div>' +
          meterHtml(used, dc) + '</div>';
      });
      h += '</div>';
    }

    if (pc.top && pc.top.length) {
      h += '<div class="procs-wrap"><span class="procs-cap">Top-Prozesse</span><div class="procs well">';
      pc.top.slice(0, 5).forEach(function (t) {
        h += '<div class="procs-row"><span>' + esc(t.name) + '</span><span class="n2">' + (t.pct || 0).toFixed(1) + '%</span><span class="n3">' + Math.round(t.mem || 0) + ' MB</span></div>';
      });
      h += '</div></div>';
    }

    pcBodyEl.innerHTML = h;
  }

  // ---------- Options & Native Host Bridge ----------
  function asBool(v) {
    if (typeof v === 'boolean') return v;
    return String(v).toLowerCase() !== 'false' && String(v) !== '0';
  }

  function applyOption(id, value) {
    if (id === 'diskTint' || id === 'theme' || id === 'stars' || id === 'nebula' || id === 'bloom' || id === 'turbulence' || id === 'speed' || id === 'fps') {
      if (window.SpaceBG && window.SpaceBG.setOptions) {
        var o = {};
        o[id] = value;
        window.SpaceBG.setOptions(o);
      }
    } else if (id === 'glassOpacity') {
      var op = Math.max(0.2, Math.min(1, (Number(value) || 76) / 100));
      document.documentElement.style.setProperty('--glass-a', op.toFixed(2));
    } else if (id === 'showClock' && clockEl) {
      clockEl.hidden = !asBool(value);
      syncClock();
    } else if (id === 'showPc' && pcPanel) {
      pcPanel.hidden = !asBool(value);
    } else if (id === 'showProcesses') {
      document.body.classList.toggle('hide-procs', !asBool(value));
    }
  }

  if (window.arkuzo) {
    window.arkuzo.onTelemetry(renderPc);
    window.arkuzo.onPause(function (value) {
      paused = !!value;
      syncClock();
      if (window.SpaceBG && window.SpaceBG.setPaused) {
        window.SpaceBG.setPaused(paused);
      }
    });
  }

  try {
    if (window.location.search.indexOf('preview=1') !== -1) {
      renderPc({
        host: 'DESKTOP-OKD831H',
        cpuName: 'Intel Core i5-14400F',
        cpu: 14,
        memUsed: 8.6,
        memTotal: 16.0,
        gpu: { name: 'NVIDIA GeForce RTX 5060', load: 3, temp: 41, memUsed: 1840, memTotal: 8151, power: 14 },
        disks: [{ name: 'C:', total: 952.8, free: 216.0 }, { name: 'G:', total: 952.8, free: 205.0 }],
        down: 18432,
        up: 4210,
        uptime: 21400,
        top: [
          { name: 'Antigravity', pct: 1.2, mem: 1120 },
          { name: 'powershell', pct: 0.4, mem: 280 },
          { name: 'svchost', pct: 0.2, mem: 220 },
          { name: 'Discord', pct: 0.2, mem: 540 },
          { name: 'explorer', pct: 0.1, mem: 310 }
        ]
      });
    }
  } catch (e) {}

  if (window.octos && octos.UserOptions) {
    try {
      var uo = new octos.UserOptions();
      var onOpt = function (ev) { if (ev && ev.id) applyOption(ev.id, ev.value); };
      uo.on('load', onOpt);
      uo.on('change', onOpt);
      uo.requestOptions().then(function (all) {
        for (var k in all) {
          if (Object.prototype.hasOwnProperty.call(all, k)) applyOption(k, all[k].value);
        }
      }).catch(function () {});
    } catch (e) {}
  }
})();
