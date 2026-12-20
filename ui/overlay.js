/* Arkuzo Universal Desktop Widgets Overlay (Shadow DOM)
   Provides optional Clock, PC Statistics, Weather Statistics, and AI Agents on ALL wallpapers
   with 10 distinct visual styles, custom edge charms/frames, native vector scaling (--s),
   free mouse-drag positioning, automatic resolution autofit, and bounds reporting. */
(function () {
  'use strict';
  if (window.__arkuzoOverlayMounted) return;
  window.__arkuzoOverlayMounted = true;

  var STYLE_SLUGS = {
    'Obsidian Glass': 'obsidian-glass',
    'Dark Gothic': 'dark-gothic',
    'Kawaii Pastel': 'kawaii-pastel',
    'Soft Cloud': 'soft-cloud',
    'Cyberpunk HUD': 'cyberpunk-hud',
    'CRT Terminal': 'crt-terminal',
    'Frutiger Aero': 'frutiger-aero',
    'Y2K Chrome': 'y2k-chrome',
    'Neo-Brutalist': 'neo-brutalist',
    'Retro 95': 'retro-95'
  };

  function widgetAssetUrl(file) {
    var h = (window.location && window.location.hostname) || '';
    if (h.indexOf('arkuzo') >= 0 || (window.chrome && window.chrome.webview)) {
      return 'https://arkuzo-ui.local/widgets/' + file;
    }
    return '/ui/widgets/' + file;
  }

  var OVERLAY_CSS = [
    ':host { all: initial; position: fixed; inset: 0; pointer-events: none; z-index: 2147483647; font-family: "Plus Jakarta Sans", "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif; color: #f3f7ff; -webkit-font-smoothing: antialiased; text-rendering: geometricPrecision; }',
    '* { box-sizing: border-box; }',
    '[hidden] { display: none !important; }',
    '.ov-slot { position: fixed; top: 0; left: 0; pointer-events: none; contain: layout style; --s: 1; }',

    /* Card Wrapper & Clipped Surface */
    '.ov-card { position: relative; overflow: visible; color: #f3f7ff; }',
    '.ov-card-surface { position: relative; overflow: hidden; border-radius: calc(16px * var(--s)); background: rgba(11, 15, 24, var(--glass-a, 0.74)); border: 1px solid rgba(255, 255, 255, 0.14); backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px); box-shadow: 0 calc(18px * var(--s)) calc(46px * var(--s)) rgba(0, 0, 0, 0.48); }',
    ':host([data-opaque="1"]) .ov-card-surface { backdrop-filter: none; -webkit-backdrop-filter: none; }',
    '.ov-card-surface::before { content: ""; position: absolute; inset: 0; pointer-events: none; z-index: 1; background: linear-gradient(135deg, rgba(255, 255, 255, 0.08) 0%, transparent 45%); }',

    /* Per-style Ornament Visibility (hidden by default) */
    '.ov-winbar, .ov-goth-crown, .ov-goth-rose, .ov-kw-charm, .ov-kw-spark, .ov-cloud-puff, .ov-cyber-tag, .ov-cyber-svg, .ov-crt-led, .ov-aero-drop, .ov-y2k-corner, .ov-y2k-spark, .ov-brut-tape { display: none; pointer-events: none; }',

    /* Clock */
    '.ov-clock { position: relative; padding: calc(6px * var(--s)) calc(10px * var(--s)); text-shadow: 0 calc(4px * var(--s)) calc(26px * var(--s)) rgba(0, 0, 0, 0.58); white-space: nowrap; }',
    '.ov-clock-time { font-size: calc(62px * var(--s)); font-weight: 200; letter-spacing: -0.02em; line-height: 0.98; font-variant-numeric: tabular-nums; color: rgba(255, 255, 255, 0.96); }',
    '.ov-clock-date { margin-top: calc(6px * var(--s)); font-size: calc(13px * var(--s)); font-weight: 400; letter-spacing: 0.11em; text-transform: uppercase; color: rgba(218, 230, 248, 0.78); }',

    /* PC Statistics Card */
    '.ov-pc { width: calc(316px * var(--s)); }',
    '.ov-pc .ov-card-surface { padding: calc(15px * var(--s)) calc(16px * var(--s)); }',
    '.pc-head { display: flex; align-items: center; justify-content: space-between; gap: calc(10px * var(--s)); margin-bottom: calc(11px * var(--s)); position: relative; z-index: 2; }',
    '.pc-title-wrap { min-width: 0; }',
    '.pc-title { font-size: calc(13px * var(--s)); font-weight: 600; color: #f8fbff; letter-spacing: 0.01em; }',
    '.pc-sub { font-size: calc(11px * var(--s)); color: rgba(176, 192, 218, 0.75); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: calc(1px * var(--s)); }',
    '.pc-pill { display: inline-flex; align-items: center; gap: calc(6px * var(--s)); padding: calc(3px * var(--s)) calc(9px * var(--s)); border-radius: 999px; background: rgba(56, 189, 248, 0.13); border: 1px solid rgba(56, 189, 248, 0.28); font-size: calc(11px * var(--s)); font-weight: 600; font-variant-numeric: tabular-nums; color: #bae6fd; flex: none; }',
    '.pc-dot { width: calc(6px * var(--s)); height: calc(6px * var(--s)); border-radius: 50%; background: #38bdf8; box-shadow: 0 0 calc(8px * var(--s)) #38bdf8; }',

    '.pc-body { position: relative; z-index: 2; }',
    '.kpis { display: grid; grid-template-columns: 1fr 1fr; gap: calc(8px * var(--s)); }',
    '.kpi { padding: calc(9px * var(--s)) calc(10px * var(--s)); border-radius: calc(11px * var(--s)); background: rgba(255, 255, 255, 0.035); border: 1px solid rgba(255, 255, 255, 0.06); }',
    '.lbl { display: flex; align-items: center; gap: calc(5px * var(--s)); font-size: calc(10px * var(--s)); font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; color: rgba(182, 198, 224, 0.72); }',
    '.dot { width: calc(5px * var(--s)); height: calc(5px * var(--s)); border-radius: 50%; background: var(--c, #38bdf8); }',
    '.val { margin-top: calc(3px * var(--s)); font-size: calc(18px * var(--s)); font-weight: 600; font-variant-numeric: tabular-nums; line-height: 1.15; color: #f8fbff; }',
    '.val small { font-size: calc(11px * var(--s)); font-weight: 500; color: rgba(200, 215, 235, 0.72); margin-left: calc(1px * var(--s)); }',
    '.sub { margin-top: calc(2px * var(--s)); font-size: calc(10.5px * var(--s)); color: rgba(168, 184, 208, 0.72); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
    '.spark { display: block; width: 100%; height: calc(18px * var(--s)); margin-top: calc(5px * var(--s)); }',
    '.meter { height: max(2px, calc(4px * var(--s))); border-radius: 999px; background: rgba(255, 255, 255, 0.08); overflow: hidden; margin-top: calc(7px * var(--s)); }',
    '.meter > i { display: block; height: 100%; border-radius: 999px; background: var(--c, #38bdf8); }',

    '.disks { margin-top: calc(10px * var(--s)); padding-top: calc(9px * var(--s)); border-top: 1px solid rgba(255, 255, 255, 0.08); display: grid; gap: calc(6px * var(--s)); }',
    '.disk-row { display: grid; grid-template-columns: calc(26px * var(--s)) 1fr auto; align-items: center; gap: calc(8px * var(--s)); font-size: calc(10.5px * var(--s)); color: rgba(198, 212, 232, 0.85); font-variant-numeric: tabular-nums; }',
    '.disk-row .meter { margin-top: 0; }',

    '.procs { margin-top: calc(10px * var(--s)); padding-top: calc(9px * var(--s)); border-top: 1px solid rgba(255, 255, 255, 0.08); display: grid; gap: calc(4px * var(--s)); }',
    '.procs-hdr { font-size: calc(10px * var(--s)); font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; color: rgba(168, 184, 208, 0.65); margin-bottom: calc(1px * var(--s)); }',
    '.proc-row { display: grid; grid-template-columns: 1fr auto auto; gap: calc(10px * var(--s)); font-size: calc(11px * var(--s)); color: rgba(214, 226, 245, 0.86); font-variant-numeric: tabular-nums; }',
    '.proc-name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
    '.proc-mem { color: rgba(168, 184, 208, 0.72); }',

    /* Weather Statistics Card */
    '.ov-weather { width: calc(274px * var(--s)); }',
    '.ov-weather .ov-card-surface { padding: calc(15px * var(--s)) calc(17px * var(--s)); }',
    '.w-top { display: flex; align-items: center; gap: calc(13px * var(--s)); position: relative; z-index: 2; }',
    '.w-icon { width: calc(44px * var(--s)); height: calc(44px * var(--s)); flex: none; display: grid; place-items: center; }',
    '.w-icon svg { width: calc(42px * var(--s)); height: calc(42px * var(--s)); filter: drop-shadow(0 calc(3px * var(--s)) calc(10px * var(--s)) rgba(0, 0, 0, 0.35)); }',
    '.w-temp { font-size: calc(30px * var(--s)); font-weight: 600; line-height: 1; font-variant-numeric: tabular-nums; letter-spacing: -0.02em; }',
    '.w-cond { margin-top: calc(3px * var(--s)); font-size: calc(12px * var(--s)); color: rgba(216, 228, 248, 0.85); }',
    '.w-loc { position: relative; z-index: 2; margin-top: calc(10px * var(--s)); padding-bottom: calc(10px * var(--s)); border-bottom: 1px solid rgba(255, 255, 255, 0.09); font-size: calc(11.5px * var(--s)); font-weight: 500; color: rgba(203, 218, 240, 0.82); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
    '.w-stats { position: relative; z-index: 2; margin-top: calc(10px * var(--s)); display: grid; grid-template-columns: repeat(3, 1fr); gap: calc(8px * var(--s)); }',
    '.w-stat span { display: block; font-size: calc(10px * var(--s)); text-transform: uppercase; letter-spacing: 0.06em; color: rgba(168, 184, 208, 0.70); }',
    '.w-stat b { display: block; margin-top: calc(2px * var(--s)); font-size: calc(12px * var(--s)); font-weight: 600; font-variant-numeric: tabular-nums; }',

    /* AI Agents Card */
    '.ov-agents { width: calc(298px * var(--s)); }',
    '.ov-agents .ov-card-surface { padding: calc(15px * var(--s)) calc(16px * var(--s)); }',
    '.ag-head { display: flex; align-items: center; justify-content: space-between; gap: calc(10px * var(--s)); margin-bottom: calc(10px * var(--s)); position: relative; z-index: 2; }',
    '.ag-title { font-size: calc(13px * var(--s)); font-weight: 600; letter-spacing: 0.01em; }',
    '.ag-sub { font-size: calc(10.5px * var(--s)); color: rgba(176, 192, 218, 0.72); margin-top: calc(1px * var(--s)); }',
    '.ag-pill { display: inline-flex; align-items: center; gap: calc(6px * var(--s)); padding: calc(3px * var(--s)) calc(9px * var(--s)); border-radius: 999px; background: rgba(56, 189, 248, 0.13); border: 1px solid rgba(56, 189, 248, 0.28); font-size: calc(10.5px * var(--s)); font-weight: 600; color: #bae6fd; flex: none; }',
    '.ag-body { position: relative; z-index: 2; display: grid; gap: calc(7px * var(--s)); }',
    '.ag-row { display: flex; align-items: center; justify-content: space-between; gap: calc(8px * var(--s)); padding: calc(8px * var(--s)) calc(10px * var(--s)); border-radius: calc(11px * var(--s)); background: rgba(255, 255, 255, 0.04); border: 1px solid rgba(255, 255, 255, 0.07); }',
    '.ag-left { display: flex; align-items: center; gap: calc(8px * var(--s)); min-width: 0; }',
    '.ag-dot { width: calc(7px * var(--s)); height: calc(7px * var(--s)); border-radius: 50%; flex: none; background: #34d399; box-shadow: 0 0 calc(8px * var(--s)) rgba(52, 211, 153, 0.8); }',
    '.ag-dot.working { background: #38bdf8; box-shadow: 0 0 calc(9px * var(--s)) #38bdf8; }',
    '.ag-name-wrap { min-width: 0; }',
    '.ag-name { font-size: calc(12px * var(--s)); font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; display: flex; align-items: center; gap: calc(5px * var(--s)); }',
    '.ag-subtag { font-size: calc(9.5px * var(--s)); padding: calc(1px * var(--s)) calc(5px * var(--s)); border-radius: 999px; background: rgba(255, 255, 255, 0.08); color: rgba(203, 218, 240, 0.82); font-weight: 500; }',
    '.ag-status { font-size: calc(10px * var(--s)); color: rgba(168, 184, 208, 0.72); margin-top: calc(1px * var(--s)); }',
    '.ag-right { text-align: right; font-variant-numeric: tabular-nums; flex: none; }',
    '.ag-cpu { font-size: calc(12px * var(--s)); font-weight: 600; }',
    '.ag-mem { font-size: calc(10px * var(--s)); color: rgba(168, 184, 208, 0.72); }',
    '.ag-empty { padding: calc(12px * var(--s)) calc(10px * var(--s)); text-align: center; font-size: calc(11.5px * var(--s)); color: rgba(176, 192, 218, 0.72); border-radius: calc(11px * var(--s)); background: rgba(255, 255, 255, 0.025); border: 1px dashed rgba(255, 255, 255, 0.10); }',

    /* =====================================================================
       STYLE 2: DARK GOTHIC (Monochrome Obsidian, Cathedral Arch, Black Roses)
       Strictly NO gold, NO warm colors — pitch-black ironwork & bone-white
       ===================================================================== */
    ':host([data-style="dark-gothic"]) { font-family: "Cormorant Garamond", "Georgia", serif; color: #e8e6e1; }',
    ':host([data-style="dark-gothic"]) .ov-card-surface { background: linear-gradient(180deg, rgba(16, 17, 21, var(--glass-a, 0.92)) 0%, rgba(9, 10, 13, 0.96) 100%); border: 1px solid rgba(130, 136, 148, 0.36); border-radius: calc(6px * var(--s)); box-shadow: inset 0 0 0 calc(3px * var(--s)) #090a0d, inset 0 0 0 calc(4px * var(--s)) rgba(145, 152, 166, 0.22), 0 calc(20px * var(--s)) calc(48px * var(--s)) rgba(0, 0, 0, 0.85); }',
    ':host([data-style="dark-gothic"]) .ov-card-surface::before { background: radial-gradient(circle at 50% 0%, rgba(255, 255, 255, 0.04) 0%, transparent 55%); }',
    ':host([data-style="dark-gothic"]) .ov-goth-crown { display: block; position: absolute; left: calc(6px * var(--s)); right: calc(6px * var(--s)); top: calc(-26px * var(--s)); height: calc(30px * var(--s)); z-index: 4; filter: drop-shadow(0 calc(4px * var(--s)) calc(8px * var(--s)) rgba(0, 0, 0, 0.8)); }',
    ':host([data-style="dark-gothic"]) .ov-goth-rose { display: block; position: absolute; z-index: 5; filter: drop-shadow(0 calc(4px * var(--s)) calc(10px * var(--s)) rgba(0, 0, 0, 0.78)); }',
    ':host([data-style="dark-gothic"]) .ov-goth-rose.br { width: calc(44px * var(--s)); height: calc(44px * var(--s)); right: calc(-14px * var(--s)); bottom: calc(-14px * var(--s)); }',
    ':host([data-style="dark-gothic"]) .ov-goth-rose.tl { width: calc(36px * var(--s)); height: calc(36px * var(--s)); left: calc(-12px * var(--s)); bottom: calc(-10px * var(--s)); transform: scaleX(-1) rotate(14deg); }',
    ':host([data-style="dark-gothic"]) .ov-clock-time { font-family: "UnifrakturMaguntia", "Cinzel", Georgia, serif; font-size: calc(68px * var(--s)); font-weight: 400; letter-spacing: 0.03em; color: #f2efe9; text-shadow: 0 calc(3px * var(--s)) calc(16px * var(--s)) #000, 0 0 calc(20px * var(--s)) rgba(255, 255, 255, 0.14); }',
    ':host([data-style="dark-gothic"]) .ov-clock-date { font-family: "Cinzel", Georgia, serif; color: #a1a6b3; letter-spacing: 0.22em; }',
    ':host([data-style="dark-gothic"]) .pc-title, :host([data-style="dark-gothic"]) .ag-title { font-family: "Cinzel", Georgia, serif; color: #f2efe9; letter-spacing: 0.08em; text-transform: uppercase; font-size: calc(12px * var(--s)); }',
    ':host([data-style="dark-gothic"]) .pc-sub, :host([data-style="dark-gothic"]) .ag-sub, :host([data-style="dark-gothic"]) .w-cond, :host([data-style="dark-gothic"]) .w-loc, :host([data-style="dark-gothic"]) .sub, :host([data-style="dark-gothic"]) .ag-status, :host([data-style="dark-gothic"]) .ag-mem, :host([data-style="dark-gothic"]) .proc-mem, :host([data-style="dark-gothic"]) .val small { color: #9ca3af; font-weight: 600; }',
    ':host([data-style="dark-gothic"]) .pc-pill, :host([data-style="dark-gothic"]) .ag-pill { background: rgba(34, 37, 45, 0.85); border-color: rgba(156, 163, 175, 0.42); color: #e5e7eb; border-radius: calc(3px * var(--s)); }',
    ':host([data-style="dark-gothic"]) .pc-dot, :host([data-style="dark-gothic"]) .ag-dot.working { background: #f3f4f6; box-shadow: 0 0 calc(8px * var(--s)) rgba(255, 255, 255, 0.7); }',
    ':host([data-style="dark-gothic"]) .ag-dot { background: #9ca3af; box-shadow: none; }',
    ':host([data-style="dark-gothic"]) .kpi, :host([data-style="dark-gothic"]) .ag-row { background: rgba(20, 22, 28, 0.86); border: 1px solid rgba(130, 136, 148, 0.24); border-radius: calc(4px * var(--s)); }',
    ':host([data-style="dark-gothic"]) .lbl, :host([data-style="dark-gothic"]) .w-stat span, :host([data-style="dark-gothic"]) .procs-hdr { color: #b6bcc8; }',
    ':host([data-style="dark-gothic"]) .dot { background: #d1d5db !important; }',
    ':host([data-style="dark-gothic"]) .val, :host([data-style="dark-gothic"]) .w-temp, :host([data-style="dark-gothic"]) .w-stat b, :host([data-style="dark-gothic"]) .ag-name, :host([data-style="dark-gothic"]) .ag-cpu { color: #f5f3ee; }',
    ':host([data-style="dark-gothic"]) .ag-subtag { background: rgba(156, 163, 175, 0.18); color: #e5e7eb; border-radius: calc(3px * var(--s)); }',
    ':host([data-style="dark-gothic"]) .meter { background: rgba(255, 255, 255, 0.08); border-radius: calc(2px * var(--s)); }',
    ':host([data-style="dark-gothic"]) .meter > i { background: linear-gradient(90deg, #525866, #d1d5db) !important; border-radius: calc(2px * var(--s)); }',
    ':host([data-style="dark-gothic"]) .disks, :host([data-style="dark-gothic"]) .procs, :host([data-style="dark-gothic"]) .w-loc { border-color: rgba(130, 136, 148, 0.22); }',

    /* =====================================================================
       STYLE 3: KAWAII PASTEL (Creamy Strawberry-Milk + Bunny, Bear & Bow Plushies)
       ===================================================================== */
    ':host([data-style="kawaii-pastel"]) { font-family: "Nunito", "Segoe UI", system-ui, sans-serif; color: #542848; }',
    ':host([data-style="kawaii-pastel"]) .ov-card-surface { background: linear-gradient(160deg, rgba(255, 244, 249, var(--glass-a, 0.94)) 0%, rgba(255, 232, 245, 0.95) 55%, rgba(246, 236, 255, 0.95) 100%); border: calc(3px * var(--s)) solid #ffffff; border-radius: calc(24px * var(--s)); box-shadow: 0 calc(14px * var(--s)) calc(34px * var(--s)) rgba(236, 72, 153, 0.22), 0 0 0 calc(2px * var(--s)) rgba(244, 114, 182, 0.45); backdrop-filter: blur(10px); }',
    ':host([data-style="kawaii-pastel"]) .ov-card-surface::before { background: radial-gradient(circle at 20% 10%, rgba(255, 255, 255, 0.8) 0%, transparent 50%); }',
    ':host([data-style="kawaii-pastel"]) .ov-kw-charm { display: block; position: absolute; z-index: 6; filter: drop-shadow(0 calc(4px * var(--s)) calc(8px * var(--s)) rgba(190, 24, 93, 0.22)); }',
    ':host([data-style="kawaii-pastel"]) .ov-kw-charm.bunny { width: calc(48px * var(--s)); height: auto; left: calc(-12px * var(--s)); top: calc(-44px * var(--s)); }',
    ':host([data-style="kawaii-pastel"]) .ov-kw-charm.bear { width: calc(44px * var(--s)); height: auto; right: calc(-22px * var(--s)); bottom: calc(-18px * var(--s)); }',
    ':host([data-style="kawaii-pastel"]) .ov-kw-charm.bow-tr { width: calc(34px * var(--s)); height: auto; right: calc(-14px * var(--s)); top: calc(-14px * var(--s)); transform: rotate(14deg); }',
    ':host([data-style="kawaii-pastel"]) .ov-kw-charm.bow-bl { width: calc(32px * var(--s)); height: auto; left: calc(-16px * var(--s)); bottom: calc(-14px * var(--s)); transform: rotate(-16deg); }',
    ':host([data-style="kawaii-pastel"]) .ov-kw-spark { display: block; position: absolute; z-index: 5; font-size: calc(12px * var(--s)); color: #f472b6; opacity: 0.78; }',
    ':host([data-style="kawaii-pastel"]) .ov-kw-spark.s1 { right: calc(14px * var(--s)); top: calc(44px * var(--s)); color: #c084fc; }',
    ':host([data-style="kawaii-pastel"]) .ov-kw-spark.s2 { left: calc(12px * var(--s)); bottom: calc(34px * var(--s)); color: #fbbf24; }',
    ':host([data-style="kawaii-pastel"]) .ov-clock { text-shadow: 0 calc(3px * var(--s)) calc(14px * var(--s)) rgba(236, 72, 153, 0.35); }',
    ':host([data-style="kawaii-pastel"]) .ov-clock-time { font-family: "Fredoka", "Nunito", sans-serif; font-weight: 700; color: #fff5fa; -webkit-text-stroke: calc(1.5px * var(--s)) rgba(244, 114, 182, 0.72); }',
    ':host([data-style="kawaii-pastel"]) .ov-clock-date { font-family: "Fredoka", "Nunito", sans-serif; color: #fce7f3; font-weight: 600; }',
    ':host([data-style="kawaii-pastel"]) .pc-title, :host([data-style="kawaii-pastel"]) .ag-title, :host([data-style="kawaii-pastel"]) .val, :host([data-style="kawaii-pastel"]) .w-temp, :host([data-style="kawaii-pastel"]) .w-stat b, :host([data-style="kawaii-pastel"]) .ag-name, :host([data-style="kawaii-pastel"]) .ag-cpu { color: #542848; }',
    ':host([data-style="kawaii-pastel"]) .pc-title, :host([data-style="kawaii-pastel"]) .ag-title, :host([data-style="kawaii-pastel"]) .w-temp { font-family: "Fredoka", "Nunito", sans-serif; }',
    ':host([data-style="kawaii-pastel"]) .pc-sub, :host([data-style="kawaii-pastel"]) .ag-sub, :host([data-style="kawaii-pastel"]) .sub, :host([data-style="kawaii-pastel"]) .w-cond, :host([data-style="kawaii-pastel"]) .w-loc, :host([data-style="kawaii-pastel"]) .ag-status, :host([data-style="kawaii-pastel"]) .ag-mem, :host([data-style="kawaii-pastel"]) .proc-mem, :host([data-style="kawaii-pastel"]) .proc-row, :host([data-style="kawaii-pastel"]) .disk-row { color: #834d72; }',
    ':host([data-style="kawaii-pastel"]) .val small { color: #a1688f; }',
    ':host([data-style="kawaii-pastel"]) .lbl, :host([data-style="kawaii-pastel"]) .w-stat span, :host([data-style="kawaii-pastel"]) .procs-hdr { color: #db2777; }',
    ':host([data-style="kawaii-pastel"]) .pc-pill, :host([data-style="kawaii-pastel"]) .ag-pill { background: #ffffff; border-color: #f9a8d4; color: #db2777; }',
    ':host([data-style="kawaii-pastel"]) .pc-dot, :host([data-style="kawaii-pastel"]) .ag-dot.working { background: #ec4899; box-shadow: 0 0 calc(8px * var(--s)) rgba(236, 72, 153, 0.7); }',
    ':host([data-style="kawaii-pastel"]) .ag-dot { background: #a855f7; box-shadow: 0 0 calc(8px * var(--s)) rgba(168, 85, 247, 0.55); }',
    ':host([data-style="kawaii-pastel"]) .kpi, :host([data-style="kawaii-pastel"]) .ag-row { background: rgba(255, 255, 255, 0.80); border: 1px solid rgba(249, 168, 212, 0.55); border-radius: calc(16px * var(--s)); }',
    ':host([data-style="kawaii-pastel"]) .ag-subtag { background: #fce7f3; color: #be185d; }',
    ':host([data-style="kawaii-pastel"]) .meter { background: rgba(244, 114, 182, 0.18); height: max(3px, calc(6px * var(--s))); }',
    ':host([data-style="kawaii-pastel"]) .meter > i { background: linear-gradient(90deg, #f472b6, #c084fc) !important; }',
    ':host([data-style="kawaii-pastel"]) .disks, :host([data-style="kawaii-pastel"]) .procs, :host([data-style="kawaii-pastel"]) .w-loc { border-color: rgba(244, 114, 182, 0.25); }',

    /* =====================================================================
       STYLE 4: SOFT CLOUD (Airy Alabaster Glass + Sculpted Cumulus Puffs)
       ===================================================================== */
    ':host([data-style="soft-cloud"]) { font-family: "Outfit", "Segoe UI", sans-serif; color: #334155; }',
    ':host([data-style="soft-cloud"]) .ov-card-surface { background: linear-gradient(180deg, rgba(252, 253, 255, var(--glass-a, 0.84)) 0%, rgba(235, 243, 252, 0.86) 100%); border: 1px solid rgba(255, 255, 255, 0.92); border-radius: calc(22px * var(--s)); box-shadow: 0 calc(20px * var(--s)) calc(48px * var(--s)) rgba(15, 23, 42, 0.18); }',
    ':host([data-style="soft-cloud"]) .ov-cloud-puff { display: block; position: absolute; z-index: 5; opacity: 0.92; filter: drop-shadow(0 calc(6px * var(--s)) calc(14px * var(--s)) rgba(15, 23, 42, 0.16)); }',
    ':host([data-style="soft-cloud"]) .ov-cloud-puff.tr { width: calc(70px * var(--s)); right: calc(-24px * var(--s)); top: calc(-26px * var(--s)); }',
    ':host([data-style="soft-cloud"]) .ov-cloud-puff.bl { width: calc(72px * var(--s)); left: calc(-28px * var(--s)); bottom: calc(-26px * var(--s)); }',
    ':host([data-style="soft-cloud"]) .ov-cloud-puff.br { width: calc(64px * var(--s)); right: calc(-24px * var(--s)); bottom: calc(-24px * var(--s)); transform: scaleX(-1); }',
    ':host([data-style="soft-cloud"]) .ov-clock { text-shadow: 0 calc(4px * var(--s)) calc(22px * var(--s)) rgba(15, 23, 42, 0.28); }',
    ':host([data-style="soft-cloud"]) .ov-clock-time { font-weight: 200; color: rgba(255, 255, 255, 0.97); }',
    ':host([data-style="soft-cloud"]) .ov-clock-date { color: rgba(241, 245, 249, 0.88); }',
    ':host([data-style="soft-cloud"]) .pc-title, :host([data-style="soft-cloud"]) .ag-title, :host([data-style="soft-cloud"]) .val, :host([data-style="soft-cloud"]) .w-temp, :host([data-style="soft-cloud"]) .w-stat b, :host([data-style="soft-cloud"]) .ag-name, :host([data-style="soft-cloud"]) .ag-cpu { color: #1e293b; }',
    ':host([data-style="soft-cloud"]) .pc-sub, :host([data-style="soft-cloud"]) .ag-sub, :host([data-style="soft-cloud"]) .sub, :host([data-style="soft-cloud"]) .w-cond, :host([data-style="soft-cloud"]) .w-loc, :host([data-style="soft-cloud"]) .ag-status, :host([data-style="soft-cloud"]) .ag-mem, :host([data-style="soft-cloud"]) .proc-mem, :host([data-style="soft-cloud"]) .proc-row, :host([data-style="soft-cloud"]) .disk-row, :host([data-style="soft-cloud"]) .val small { color: #64748b; }',
    ':host([data-style="soft-cloud"]) .lbl, :host([data-style="soft-cloud"]) .w-stat span, :host([data-style="soft-cloud"]) .procs-hdr { color: #788699; }',
    ':host([data-style="soft-cloud"]) .pc-pill, :host([data-style="soft-cloud"]) .ag-pill { background: rgba(255, 255, 255, 0.78); border-color: rgba(148, 163, 184, 0.35); color: #334155; }',
    ':host([data-style="soft-cloud"]) .pc-dot, :host([data-style="soft-cloud"]) .ag-dot.working { background: #60a5fa; box-shadow: none; }',
    ':host([data-style="soft-cloud"]) .ag-dot { background: #6ee7b7; box-shadow: none; }',
    ':host([data-style="soft-cloud"]) .kpi, :host([data-style="soft-cloud"]) .ag-row { background: rgba(255, 255, 255, 0.66); border: 1px solid rgba(203, 213, 225, 0.55); border-radius: calc(15px * var(--s)); }',
    ':host([data-style="soft-cloud"]) .ag-subtag { background: rgba(148, 163, 184, 0.22); color: #475569; }',
    ':host([data-style="soft-cloud"]) .meter { background: rgba(148, 163, 184, 0.20); height: max(3px, calc(5px * var(--s))); }',
    ':host([data-style="soft-cloud"]) .disks, :host([data-style="soft-cloud"]) .procs, :host([data-style="soft-cloud"]) .w-loc { border-color: rgba(148, 163, 184, 0.24); }',

    /* =====================================================================
       STYLE 5: CYBERPUNK HUD (Chamfered Polygon SVG Frame, Cyan & Yellow)
       ===================================================================== */
    ':host([data-style="cyberpunk-hud"]) { font-family: "JetBrains Mono", "Consolas", monospace; color: #e2f9ff; }',
    ':host([data-style="cyberpunk-hud"]) .ov-card-surface { background: linear-gradient(155deg, rgba(6, 13, 26, var(--glass-a, 0.90)) 0%, rgba(12, 8, 28, 0.94) 100%); border: 1px solid rgba(0, 240, 255, 0.55); border-radius: 0; clip-path: polygon(0 calc(12px * var(--s)), calc(12px * var(--s)) 0, calc(100% - calc(16px * var(--s))) 0, 100% calc(16px * var(--s)), 100% calc(100% - calc(12px * var(--s))), calc(100% - calc(12px * var(--s))) 100%, calc(16px * var(--s)) 100%, 0 calc(100% - calc(16px * var(--s)))); box-shadow: 0 0 calc(26px * var(--s)) rgba(0, 240, 255, 0.24); }',
    ':host([data-style="cyberpunk-hud"]) .ov-card-surface::before { background: repeating-linear-gradient(0deg, rgba(0, 240, 255, 0.03) 0px, rgba(0, 240, 255, 0.03) 1px, transparent 1px, transparent 4px); }',
    ':host([data-style="cyberpunk-hud"]) .ov-cyber-tag { font-family: "Orbitron", "JetBrains Mono", monospace; display: inline-block; position: absolute; right: calc(18px * var(--s)); top: calc(-9px * var(--s)); padding: calc(1px * var(--s)) calc(7px * var(--s)); background: #070e1c; border: 1px solid #facc15; color: #facc15; font-size: calc(9px * var(--s)); font-weight: 700; letter-spacing: 0.14em; z-index: 6; }',
    ':host([data-style="cyberpunk-hud"]) .ov-cyber-svg { display: block; position: absolute; inset: calc(-3px * var(--s)); width: calc(100% + calc(6px * var(--s))); height: calc(100% + calc(6px * var(--s))); z-index: 5; }',
    ':host([data-style="cyberpunk-hud"]) .ov-clock-time { font-family: "Orbitron", "JetBrains Mono", monospace; font-weight: 700; color: #00f0ff; text-shadow: 0 0 calc(18px * var(--s)) rgba(0, 240, 255, 0.65); }',
    ':host([data-style="cyberpunk-hud"]) .ov-clock-date { color: #facc15; letter-spacing: 0.18em; }',
    ':host([data-style="cyberpunk-hud"]) .pc-title, :host([data-style="cyberpunk-hud"]) .ag-title { font-family: "Orbitron", "JetBrains Mono", monospace; color: #facc15; text-transform: uppercase; letter-spacing: 0.10em; }',
    ':host([data-style="cyberpunk-hud"]) .pc-pill, :host([data-style="cyberpunk-hud"]) .ag-pill { background: rgba(250, 204, 21, 0.14); border-color: #facc15; color: #facc15; border-radius: calc(2px * var(--s)); }',
    ':host([data-style="cyberpunk-hud"]) .pc-dot, :host([data-style="cyberpunk-hud"]) .ag-dot.working { background: #facc15; box-shadow: 0 0 calc(10px * var(--s)) #facc15; }',
    ':host([data-style="cyberpunk-hud"]) .kpi, :host([data-style="cyberpunk-hud"]) .ag-row { background: rgba(0, 240, 255, 0.05); border: 1px solid rgba(0, 240, 255, 0.25); border-radius: calc(2px * var(--s)); }',
    ':host([data-style="cyberpunk-hud"]) .lbl, :host([data-style="cyberpunk-hud"]) .w-stat span, :host([data-style="cyberpunk-hud"]) .procs-hdr { color: #00f0ff; }',
    ':host([data-style="cyberpunk-hud"]) .meter { border-radius: 0; background: rgba(0, 240, 255, 0.14); height: max(3px, calc(6px * var(--s))); }',
    ':host([data-style="cyberpunk-hud"]) .meter > i { border-radius: 0; background: repeating-linear-gradient(90deg, #00f0ff 0, #00f0ff calc(6px * var(--s)), transparent calc(6px * var(--s)), transparent calc(8px * var(--s))) !important; }',
    ':host([data-style="cyberpunk-hud"]) .disks, :host([data-style="cyberpunk-hud"]) .procs, :host([data-style="cyberpunk-hud"]) .w-loc { border-color: rgba(0, 240, 255, 0.24); }',

    /* =====================================================================
       STYLE 6: CRT TERMINAL (Curved Phosphor Screen + Monitor Bezel + LED)
       ===================================================================== */
    ':host([data-style="crt-terminal"]) { font-family: "JetBrains Mono", "Consolas", monospace; color: #4ade80; }',
    ':host([data-style="crt-terminal"]) .ov-card { padding: calc(7px * var(--s)); border-radius: calc(14px * var(--s)); background: linear-gradient(160deg, #25292e 0%, #16181c 100%); border: 1px solid #383e46; box-shadow: 0 calc(18px * var(--s)) calc(42px * var(--s)) rgba(0, 0, 0, 0.72), inset 0 1px 0 rgba(255, 255, 255, 0.12); }',
    ':host([data-style="crt-terminal"]) .ov-card-surface { background: radial-gradient(circle at 50% 45%, #07190c 0%, #030a05 100%); border: 2px solid #0b110d; border-radius: calc(8px * var(--s)); box-shadow: inset 0 0 calc(28px * var(--s)) rgba(0, 0, 0, 0.9), 0 0 calc(12px * var(--s)) rgba(34, 197, 94, 0.18); backdrop-filter: none; }',
    ':host([data-style="crt-terminal"]) .ov-card-surface::before { background: repeating-linear-gradient(0deg, rgba(0, 255, 102, 0.055) 0px, rgba(0, 255, 102, 0.055) 1px, transparent 1px, transparent 3px); }',
    ':host([data-style="crt-terminal"]) .ov-crt-led { display: block; position: absolute; right: calc(14px * var(--s)); bottom: calc(2.5px * var(--s)); width: calc(5px * var(--s)); height: calc(5px * var(--s)); border-radius: 50%; background: #22c55e; box-shadow: 0 0 calc(6px * var(--s)) #22c55e; z-index: 6; }',
    ':host([data-style="crt-terminal"]) .ov-clock { padding: calc(10px * var(--s)) calc(14px * var(--s)); border-radius: calc(12px * var(--s)); background: linear-gradient(160deg, #25292e 0%, #16181c 100%); border: 1px solid #383e46; box-shadow: 0 calc(14px * var(--s)) calc(30px * var(--s)) rgba(0, 0, 0, 0.65); }',
    ':host([data-style="crt-terminal"]) .ov-clock-time { font-family: "VT323", "JetBrains Mono", monospace; font-size: calc(76px * var(--s)); font-weight: 400; letter-spacing: 0.04em; color: #4ade80; text-shadow: 0 0 calc(16px * var(--s)) rgba(34, 197, 94, 0.72); }',
    ':host([data-style="crt-terminal"]) .ov-clock-date { color: #22c55e; }',
    ':host([data-style="crt-terminal"]) .pc-title::before, :host([data-style="crt-terminal"]) .ag-title::before { content: "> "; }',
    ':host([data-style="crt-terminal"]) .pc-title, :host([data-style="crt-terminal"]) .ag-title, :host([data-style="crt-terminal"]) .val, :host([data-style="crt-terminal"]) .w-temp, :host([data-style="crt-terminal"]) .w-stat b, :host([data-style="crt-terminal"]) .ag-name, :host([data-style="crt-terminal"]) .ag-cpu { color: #86efac; text-shadow: 0 0 calc(8px * var(--s)) rgba(74, 222, 128, 0.35); }',
    ':host([data-style="crt-terminal"]) .pc-sub, :host([data-style="crt-terminal"]) .ag-sub, :host([data-style="crt-terminal"]) .sub, :host([data-style="crt-terminal"]) .w-cond, :host([data-style="crt-terminal"]) .w-loc, :host([data-style="crt-terminal"]) .ag-status, :host([data-style="crt-terminal"]) .ag-mem, :host([data-style="crt-terminal"]) .proc-mem, :host([data-style="crt-terminal"]) .proc-row, :host([data-style="crt-terminal"]) .disk-row, :host([data-style="crt-terminal"]) .val small, :host([data-style="crt-terminal"]) .lbl, :host([data-style="crt-terminal"]) .w-stat span, :host([data-style="crt-terminal"]) .procs-hdr { color: #22c55e; }',
    ':host([data-style="crt-terminal"]) .pc-pill, :host([data-style="crt-terminal"]) .ag-pill { background: rgba(20, 83, 45, 0.45); border-color: #22c55e; color: #86efac; border-radius: 0; }',
    ':host([data-style="crt-terminal"]) .pc-dot, :host([data-style="crt-terminal"]) .ag-dot, :host([data-style="crt-terminal"]) .ag-dot.working { background: #4ade80; box-shadow: 0 0 calc(8px * var(--s)) #4ade80; border-radius: 0; }',
    ':host([data-style="crt-terminal"]) .kpi, :host([data-style="crt-terminal"]) .ag-row { background: rgba(10, 28, 16, 0.72); border: 1px solid rgba(34, 197, 94, 0.30); border-radius: 0; }',
    ':host([data-style="crt-terminal"]) .ag-subtag { background: rgba(34, 197, 94, 0.2); color: #86efac; border-radius: 0; }',
    ':host([data-style="crt-terminal"]) .meter { background: rgba(34, 197, 94, 0.16); border-radius: 0; height: max(3px, calc(6px * var(--s))); }',
    ':host([data-style="crt-terminal"]) .meter > i { background: repeating-linear-gradient(90deg, #4ade80 0, #4ade80 calc(6px * var(--s)), transparent calc(6px * var(--s)), transparent calc(8px * var(--s))) !important; border-radius: 0; }',
    ':host([data-style="crt-terminal"]) .disks, :host([data-style="crt-terminal"]) .procs, :host([data-style="crt-terminal"]) .w-loc { border-color: rgba(34, 197, 94, 0.28); }',

    /* =====================================================================
       STYLE 7: FRUTIGER AERO (2007 Aqua-Emerald Gel Glass + Water Droplets)
       ===================================================================== */
    ':host([data-style="frutiger-aero"]) { font-family: "Plus Jakarta Sans", "Segoe UI", sans-serif; color: #05263e; }',
    ':host([data-style="frutiger-aero"]) .ov-card-surface { background: linear-gradient(155deg, rgba(168, 232, 255, var(--glass-a, 0.84)) 0%, rgba(112, 212, 248, 0.78) 52%, rgba(118, 224, 198, 0.84) 100%); border: 1.5px solid rgba(255, 255, 255, 0.94); border-radius: calc(18px * var(--s)); box-shadow: 0 calc(16px * var(--s)) calc(38px * var(--s)) rgba(8, 110, 145, 0.36), inset 0 1px 0 #ffffff; }',
    ':host([data-style="frutiger-aero"]) .ov-card-surface::before { left: calc(3px * var(--s)); right: calc(3px * var(--s)); top: calc(2px * var(--s)); bottom: auto; height: 44%; border-radius: calc(14px * var(--s)) calc(14px * var(--s)) 55% 55% / calc(14px * var(--s)) calc(14px * var(--s)) calc(22px * var(--s)) calc(22px * var(--s)); background: linear-gradient(180deg, rgba(255, 255, 255, 0.82) 0%, rgba(255, 255, 255, 0.12) 100%); }',
    ':host([data-style="frutiger-aero"]) .ov-aero-drop { display: block; position: absolute; z-index: 5; filter: drop-shadow(0 calc(3px * var(--s)) calc(5px * var(--s)) rgba(6, 78, 110, 0.28)); }',
    ':host([data-style="frutiger-aero"]) .ov-aero-drop.d1 { width: calc(16px * var(--s)); height: calc(16px * var(--s)); left: calc(10px * var(--s)); top: calc(44px * var(--s)); }',
    ':host([data-style="frutiger-aero"]) .ov-aero-drop.d2 { width: calc(20px * var(--s)); height: calc(20px * var(--s)); right: calc(12px * var(--s)); bottom: calc(18px * var(--s)); }',
    ':host([data-style="frutiger-aero"]) .ov-clock { text-shadow: 0 calc(3px * var(--s)) calc(16px * var(--s)) rgba(2, 132, 199, 0.55); }',
    ':host([data-style="frutiger-aero"]) .ov-clock-time { font-weight: 300; color: #ffffff; }',
    ':host([data-style="frutiger-aero"]) .ov-clock-date { color: #e0f2fe; }',
    ':host([data-style="frutiger-aero"]) .pc-title, :host([data-style="frutiger-aero"]) .ag-title, :host([data-style="frutiger-aero"]) .val, :host([data-style="frutiger-aero"]) .w-temp, :host([data-style="frutiger-aero"]) .w-stat b, :host([data-style="frutiger-aero"]) .ag-name, :host([data-style="frutiger-aero"]) .ag-cpu { color: #062846; }',
    ':host([data-style="frutiger-aero"]) .pc-sub, :host([data-style="frutiger-aero"]) .ag-sub, :host([data-style="frutiger-aero"]) .sub, :host([data-style="frutiger-aero"]) .w-cond, :host([data-style="frutiger-aero"]) .w-loc, :host([data-style="frutiger-aero"]) .ag-status, :host([data-style="frutiger-aero"]) .ag-mem, :host([data-style="frutiger-aero"]) .proc-mem, :host([data-style="frutiger-aero"]) .proc-row, :host([data-style="frutiger-aero"]) .disk-row, :host([data-style="frutiger-aero"]) .val small { color: #0e4a63; }',
    ':host([data-style="frutiger-aero"]) .lbl, :host([data-style="frutiger-aero"]) .w-stat span, :host([data-style="frutiger-aero"]) .procs-hdr { color: #0369a1; }',
    ':host([data-style="frutiger-aero"]) .pc-pill, :host([data-style="frutiger-aero"]) .ag-pill { background: linear-gradient(180deg, #ffffff 0%, #bae6fd 100%); border-color: #38bdf8; color: #0369a1; box-shadow: inset 0 1px 0 #fff; }',
    ':host([data-style="frutiger-aero"]) .kpi, :host([data-style="frutiger-aero"]) .ag-row { background: rgba(255, 255, 255, 0.54); border: 1px solid rgba(255, 255, 255, 0.88); border-radius: calc(12px * var(--s)); }',
    ':host([data-style="frutiger-aero"]) .ag-subtag { background: rgba(14, 165, 233, 0.16); color: #0369a1; }',
    ':host([data-style="frutiger-aero"]) .meter { background: rgba(14, 116, 144, 0.18); height: max(3px, calc(6px * var(--s))); box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.16); }',
    ':host([data-style="frutiger-aero"]) .meter > i { background: linear-gradient(180deg, #a7f3d0 0%, #10b981 55%, #0284c7 100%) !important; }',
    ':host([data-style="frutiger-aero"]) .disks, :host([data-style="frutiger-aero"]) .procs, :host([data-style="frutiger-aero"]) .w-loc { border-color: rgba(14, 116, 144, 0.22); }',

    /* =====================================================================
       STYLE 8: Y2K CHROME (Iridescent Brushed Metal + 4 Tribal Chrome Corners)
       ===================================================================== */
    ':host([data-style="y2k-chrome"]) { font-family: "Space Grotesk", "Segoe UI", sans-serif; color: #0f172a; }',
    ':host([data-style="y2k-chrome"]) .ov-card-surface { background: linear-gradient(135deg, rgba(248, 250, 255, var(--glass-a, 0.94)) 0%, rgba(212, 222, 240, 0.94) 36%, rgba(235, 225, 252, 0.94) 68%, rgba(215, 236, 248, 0.95) 100%); border: 2px solid #ffffff; border-radius: calc(18px * var(--s)); box-shadow: 0 calc(16px * var(--s)) calc(38px * var(--s)) rgba(15, 23, 42, 0.45), inset 0 0 0 1px rgba(100, 116, 139, 0.45); }',
    ':host([data-style="y2k-chrome"]) .ov-y2k-corner { display: block; position: absolute; width: calc(52px * var(--s)); height: calc(52px * var(--s)); z-index: 5; filter: drop-shadow(0 calc(2px * var(--s)) calc(4px * var(--s)) rgba(15, 23, 42, 0.35)); }',
    ':host([data-style="y2k-chrome"]) .ov-y2k-corner.tl { left: calc(-7px * var(--s)); top: calc(-7px * var(--s)); }',
    ':host([data-style="y2k-chrome"]) .ov-y2k-corner.tr { right: calc(-7px * var(--s)); top: calc(-7px * var(--s)); transform: scaleX(-1); }',
    ':host([data-style="y2k-chrome"]) .ov-y2k-corner.bl { left: calc(-7px * var(--s)); bottom: calc(-7px * var(--s)); transform: scaleY(-1); }',
    ':host([data-style="y2k-chrome"]) .ov-y2k-corner.br { right: calc(-7px * var(--s)); bottom: calc(-7px * var(--s)); transform: scale(-1, -1); }',
    ':host([data-style="y2k-chrome"]) .ov-y2k-spark { display: block; position: absolute; right: calc(16px * var(--s)); top: calc(52px * var(--s)); font-size: calc(14px * var(--s)); color: #6366f1; z-index: 5; }',
    ':host([data-style="y2k-chrome"]) .ov-clock-time { font-family: "Chakra Petch", "Space Grotesk", sans-serif; font-weight: 700; letter-spacing: 0.04em; color: #f8fafc; text-shadow: 0 calc(3px * var(--s)) calc(14px * var(--s)) rgba(99, 102, 241, 0.55); }',
    ':host([data-style="y2k-chrome"]) .ov-clock-date { font-family: "Chakra Petch", sans-serif; color: #c7d2fe; letter-spacing: 0.18em; }',
    ':host([data-style="y2k-chrome"]) .pc-title, :host([data-style="y2k-chrome"]) .ag-title, :host([data-style="y2k-chrome"]) .val, :host([data-style="y2k-chrome"]) .w-temp, :host([data-style="y2k-chrome"]) .w-stat b, :host([data-style="y2k-chrome"]) .ag-name, :host([data-style="y2k-chrome"]) .ag-cpu { color: #0f172a; }',
    ':host([data-style="y2k-chrome"]) .pc-title, :host([data-style="y2k-chrome"]) .ag-title, :host([data-style="y2k-chrome"]) .w-temp { font-family: "Chakra Petch", "Space Grotesk", sans-serif; }',
    ':host([data-style="y2k-chrome"]) .pc-sub, :host([data-style="y2k-chrome"]) .ag-sub, :host([data-style="y2k-chrome"]) .sub, :host([data-style="y2k-chrome"]) .w-cond, :host([data-style="y2k-chrome"]) .w-loc, :host([data-style="y2k-chrome"]) .ag-status, :host([data-style="y2k-chrome"]) .ag-mem, :host([data-style="y2k-chrome"]) .proc-mem, :host([data-style="y2k-chrome"]) .proc-row, :host([data-style="y2k-chrome"]) .disk-row, :host([data-style="y2k-chrome"]) .val small { color: #475569; }',
    ':host([data-style="y2k-chrome"]) .lbl, :host([data-style="y2k-chrome"]) .w-stat span, :host([data-style="y2k-chrome"]) .procs-hdr { color: #4f46e5; }',
    ':host([data-style="y2k-chrome"]) .pc-pill, :host([data-style="y2k-chrome"]) .ag-pill { background: linear-gradient(180deg, #eef2ff, #c7d2fe); border-color: #818cf8; color: #312e81; }',
    ':host([data-style="y2k-chrome"]) .kpi, :host([data-style="y2k-chrome"]) .ag-row { background: linear-gradient(180deg, rgba(255, 255, 255, 0.88), rgba(226, 232, 240, 0.72)); border: 1px solid rgba(148, 163, 184, 0.65); border-radius: calc(10px * var(--s)); }',
    ':host([data-style="y2k-chrome"]) .ag-subtag { background: #e0e7ff; color: #3730a3; }',
    ':host([data-style="y2k-chrome"]) .meter { background: rgba(15, 23, 42, 0.14); height: max(3px, calc(5px * var(--s))); }',
    ':host([data-style="y2k-chrome"]) .meter > i { background: linear-gradient(90deg, #6366f1, #ec4899, #06b6d4) !important; }',
    ':host([data-style="y2k-chrome"]) .disks, :host([data-style="y2k-chrome"]) .procs, :host([data-style="y2k-chrome"]) .w-loc { border-color: rgba(100, 116, 139, 0.30); }',

    /* =====================================================================
       STYLE 9: NEO-BRUTALIST (Cream Paper, Thick Black Ink, Masking Tape Tabs)
       ===================================================================== */
    ':host([data-style="neo-brutalist"]) { font-family: "JetBrains Mono", "Consolas", monospace; color: #09090b; }',
    ':host([data-style="neo-brutalist"]) .ov-card-surface { background: #f6f2e9; border: 2.5px solid #09090b; border-radius: 0; backdrop-filter: none; -webkit-backdrop-filter: none; box-shadow: calc(6px * var(--s)) calc(6px * var(--s)) 0 #09090b; }',
    ':host([data-style="neo-brutalist"]) .ov-card-surface::before { display: none; }',
    ':host([data-style="neo-brutalist"]) .ov-brut-tape { display: block; position: absolute; z-index: 6; }',
    ':host([data-style="neo-brutalist"]) .ov-brut-tape.t-tl { width: calc(44px * var(--s)); height: calc(14px * var(--s)); left: calc(-12px * var(--s)); top: calc(4px * var(--s)); background: rgba(214, 206, 186, 0.85); border: 1px solid rgba(9, 9, 11, 0.25); transform: rotate(-36deg); }',
    ':host([data-style="neo-brutalist"]) .ov-brut-tape.t-br { width: calc(44px * var(--s)); height: calc(14px * var(--s)); right: calc(-12px * var(--s)); bottom: calc(4px * var(--s)); background: rgba(214, 206, 186, 0.85); border: 1px solid rgba(9, 9, 11, 0.25); transform: rotate(-36deg); }',
    ':host([data-style="neo-brutalist"]) .ov-brut-tape.t-l { width: calc(22px * var(--s)); height: calc(12px * var(--s)); left: calc(-11px * var(--s)); top: 52%; background: #ff5a1f; border: 1.5px solid #09090b; transform: rotate(-8deg); }',
    ':host([data-style="neo-brutalist"]) .ov-brut-tape.t-r { width: calc(22px * var(--s)); height: calc(12px * var(--s)); right: calc(-11px * var(--s)); top: 38%; background: #facc15; border: 1.5px solid #09090b; transform: rotate(7deg); }',
    ':host([data-style="neo-brutalist"]) .ov-clock { background: #f6f2e9; border: 2.5px solid #09090b; box-shadow: calc(6px * var(--s)) calc(6px * var(--s)) 0 #09090b; padding: calc(10px * var(--s)) calc(16px * var(--s)); text-shadow: none; }',
    ':host([data-style="neo-brutalist"]) .ov-clock-time { font-family: "Space Grotesk", sans-serif; font-weight: 700; color: #09090b; }',
    ':host([data-style="neo-brutalist"]) .ov-clock-date { color: #ff5a1f; font-weight: 700; }',
    ':host([data-style="neo-brutalist"]) .pc-title, :host([data-style="neo-brutalist"]) .ag-title, :host([data-style="neo-brutalist"]) .val, :host([data-style="neo-brutalist"]) .w-temp, :host([data-style="neo-brutalist"]) .w-stat b, :host([data-style="neo-brutalist"]) .ag-name, :host([data-style="neo-brutalist"]) .ag-cpu { color: #09090b; font-weight: 700; }',
    ':host([data-style="neo-brutalist"]) .pc-title, :host([data-style="neo-brutalist"]) .ag-title, :host([data-style="neo-brutalist"]) .w-temp { font-family: "Space Grotesk", sans-serif; }',
    ':host([data-style="neo-brutalist"]) .pc-sub, :host([data-style="neo-brutalist"]) .ag-sub, :host([data-style="neo-brutalist"]) .sub, :host([data-style="neo-brutalist"]) .w-cond, :host([data-style="neo-brutalist"]) .w-loc, :host([data-style="neo-brutalist"]) .ag-status, :host([data-style="neo-brutalist"]) .ag-mem, :host([data-style="neo-brutalist"]) .proc-mem, :host([data-style="neo-brutalist"]) .proc-row, :host([data-style="neo-brutalist"]) .disk-row, :host([data-style="neo-brutalist"]) .val small, :host([data-style="neo-brutalist"]) .lbl, :host([data-style="neo-brutalist"]) .w-stat span, :host([data-style="neo-brutalist"]) .procs-hdr { color: #27272a; }',
    ':host([data-style="neo-brutalist"]) .pc-pill, :host([data-style="neo-brutalist"]) .ag-pill { background: #facc15; border: 2px solid #09090b; color: #09090b; border-radius: 0; font-weight: 800; }',
    ':host([data-style="neo-brutalist"]) .pc-dot, :host([data-style="neo-brutalist"]) .ag-dot.working { background: #ff5a1f; box-shadow: none; }',
    ':host([data-style="neo-brutalist"]) .ag-dot { background: #16a34a; box-shadow: none; }',
    ':host([data-style="neo-brutalist"]) .kpi, :host([data-style="neo-brutalist"]) .ag-row { background: #ffffff; border: 2px solid #09090b; border-radius: 0; }',
    ':host([data-style="neo-brutalist"]) .ag-subtag { background: #dbeafe; border: 1px solid #09090b; color: #09090b; border-radius: 0; }',
    ':host([data-style="neo-brutalist"]) .meter { background: #ffffff; border: 1.5px solid #09090b; border-radius: 0; height: max(4px, calc(7px * var(--s))); }',
    ':host([data-style="neo-brutalist"]) .meter > i { background: #09090b !important; border-radius: 0; }',
    ':host([data-style="neo-brutalist"]) .disks, :host([data-style="neo-brutalist"]) .procs, :host([data-style="neo-brutalist"]) .w-loc { border-color: #09090b; }',

    /* =====================================================================
       STYLE 10: RETRO 95 (Beveled Windows 95 Chrome + Pixel Titlebar)
       ===================================================================== */
    ':host([data-style="retro-95"]) { font-family: "Tahoma", "MS Sans Serif", "Segoe UI", sans-serif; color: #000000; }',
    ':host([data-style="retro-95"]) .ov-card-surface { background: #c0c0c0; border: 2px solid #dfdfdf; border-right-color: #404040; border-bottom-color: #404040; border-radius: 0; backdrop-filter: none; -webkit-backdrop-filter: none; box-shadow: 2px 2px 0 #000000; padding: calc(4px * var(--s)) !important; }',
    ':host([data-style="retro-95"]) .ov-card-surface::before { display: none; }',
    ':host([data-style="retro-95"]) .ov-winbar { font-family: "Silkscreen", "Tahoma", monospace; display: flex; align-items: center; justify-content: space-between; padding: calc(3px * var(--s)) calc(5px * var(--s)); margin-bottom: calc(8px * var(--s)); background: linear-gradient(90deg, #000080, #1084d0); color: #ffffff; font-size: calc(10px * var(--s)); font-weight: 400; letter-spacing: 0.02em; }',
    ':host([data-style="retro-95"]) .win95-title { display: inline-flex; align-items: center; gap: calc(5px * var(--s)); }',
    ':host([data-style="retro-95"]) .win95-ico { width: calc(12px * var(--s)); height: calc(12px * var(--s)); flex: none; }',
    ':host([data-style="retro-95"]) .win95-btns { display: flex; gap: calc(2px * var(--s)); }',
    ':host([data-style="retro-95"]) .win95-btns i { display: inline-grid; place-items: center; width: calc(14px * var(--s)); height: calc(12px * var(--s)); background: #c0c0c0; color: #000; font-style: normal; font-size: calc(9px * var(--s)); line-height: 1; border: 1px solid #fff; border-right-color: #404040; border-bottom-color: #404040; }',
    ':host([data-style="retro-95"]) .ov-pc .pc-head, :host([data-style="retro-95"]) .ov-pc .pc-body, :host([data-style="retro-95"]) .ov-weather .w-top, :host([data-style="retro-95"]) .ov-weather .w-loc, :host([data-style="retro-95"]) .ov-weather .w-stats, :host([data-style="retro-95"]) .ov-agents .ag-head, :host([data-style="retro-95"]) .ov-agents .ag-body { padding-left: calc(8px * var(--s)); padding-right: calc(8px * var(--s)); }',
    ':host([data-style="retro-95"]) .ov-pc .pc-body, :host([data-style="retro-95"]) .ov-weather .w-stats, :host([data-style="retro-95"]) .ov-agents .ag-body { padding-bottom: calc(8px * var(--s)); }',
    ':host([data-style="retro-95"]) .ov-clock { background: #c0c0c0; border: 2px solid #dfdfdf; border-right-color: #404040; border-bottom-color: #404040; box-shadow: 2px 2px 0 #000; padding: calc(8px * var(--s)) calc(12px * var(--s)); text-shadow: none; }',
    ':host([data-style="retro-95"]) .ov-clock-time { font-family: "Silkscreen", "Consolas", monospace; font-weight: 400; font-size: calc(48px * var(--s)); color: #000080; background: #ffffff; border: 2px solid #808080; border-right-color: #fff; border-bottom-color: #fff; padding: calc(6px * var(--s)) calc(12px * var(--s)); }',
    ':host([data-style="retro-95"]) .ov-clock-date { color: #000000; font-weight: 700; margin-top: calc(6px * var(--s)); }',
    ':host([data-style="retro-95"]) .pc-title, :host([data-style="retro-95"]) .ag-title, :host([data-style="retro-95"]) .val, :host([data-style="retro-95"]) .w-temp, :host([data-style="retro-95"]) .w-stat b, :host([data-style="retro-95"]) .ag-name, :host([data-style="retro-95"]) .ag-cpu { color: #000000; }',
    ':host([data-style="retro-95"]) .pc-sub, :host([data-style="retro-95"]) .ag-sub, :host([data-style="retro-95"]) .sub, :host([data-style="retro-95"]) .w-cond, :host([data-style="retro-95"]) .w-loc, :host([data-style="retro-95"]) .ag-status, :host([data-style="retro-95"]) .ag-mem, :host([data-style="retro-95"]) .proc-mem, :host([data-style="retro-95"]) .proc-row, :host([data-style="retro-95"]) .disk-row, :host([data-style="retro-95"]) .val small, :host([data-style="retro-95"]) .lbl, :host([data-style="retro-95"]) .w-stat span, :host([data-style="retro-95"]) .procs-hdr { color: #222222; }',
    ':host([data-style="retro-95"]) .pc-pill, :host([data-style="retro-95"]) .ag-pill { background: #dfdfdf; border: 1px solid #fff; border-right-color: #404040; border-bottom-color: #404040; color: #000080; border-radius: 0; }',
    ':host([data-style="retro-95"]) .pc-dot, :host([data-style="retro-95"]) .ag-dot.working { background: #000080; box-shadow: none; }',
    ':host([data-style="retro-95"]) .ag-dot { background: #008080; box-shadow: none; }',
    ':host([data-style="retro-95"]) .kpi, :host([data-style="retro-95"]) .ag-row { background: #ffffff; border: 2px solid #808080; border-right-color: #fff; border-bottom-color: #fff; border-radius: 0; }',
    ':host([data-style="retro-95"]) .ag-subtag { background: #c0c0c0; color: #000; border-radius: 0; }',
    ':host([data-style="retro-95"]) .meter { background: #ffffff; border: 1px solid #808080; border-radius: 0; height: max(4px, calc(7px * var(--s))); }',
    ':host([data-style="retro-95"]) .meter > i { background: repeating-linear-gradient(90deg, #000080 0, #000080 calc(7px * var(--s)), #ffffff calc(7px * var(--s)), #ffffff calc(9px * var(--s))) !important; border-radius: 0; }',
    ':host([data-style="retro-95"]) .disks, :host([data-style="retro-95"]) .procs, :host([data-style="retro-95"]) .w-loc { border-color: #808080; }'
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

  // Widgets stay off until the host says which monitor each one belongs to.
  var ovCfg = {
    showClock: false,
    clockX: 0.82,
    clockY: 0.04,
    clockScale: 1.0,
    showPc: false,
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
    showAgents: false,
    agentsX: 0.03,
    agentsY: 0.04,
    agentsScale: 1.0,
    glassOpacity: 74,
    widgetScale: 100,
    widgetStyle: 'Obsidian Glass'
  };

  var hostEl = null;
  var shadow = null, musicSlot, music;
  var clockSlot = null, pcSlot = null, weatherSlot = null, agentsSlot = null;
  var clockEl = null, clockTimeEl = null, clockDateEl = null;
  var pcEl = null, pcSubEl = null, pcBadgeEl = null, pcBodyEl = null;
  var weatherEl = null, wIconEl = null, wTempEl = null, wCondEl = null, wLocEl = null, wFeelsEl = null, wWindEl = null, wHumEl = null;
  var agentsEl = null, agPillEl = null, agBodyEl = null;
  var mounted = false;

  var pcHist = { cpu: [], net: [] };
  var lastPcData = null;
  var weatherData = null;
  var lastWeatherFetchKey = '';
  var weatherTimer = null, clockTimer = null, overlayPaused = false;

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

  function ornamentsHtml(cyberTag) {
    return '' +
      // Dark Gothic cathedral arch crown + monochromatic black roses
      '<svg class="ov-goth-crown" viewBox="0 0 300 32" preserveAspectRatio="none" fill="none">' +
        '<path d="M18 31 L18 14 L23 4 L28 14 L28 31 M272 31 L272 14 L277 4 L282 14 L282 31" fill="#17191f" stroke="#5b616e" stroke-width="1.3"/>' +
        '<path d="M26 31 C72 28 118 20 150 3 C182 20 228 28 274 31 Z" fill="#14161c" stroke="#6c7382" stroke-width="1.5"/>' +
        '<path d="M68 30 C102 25 128 18 150 8 C172 18 198 25 232 30" stroke="#484d59" stroke-width="1.2"/>' +
        '<circle cx="150" cy="18" r="5.5" fill="#0d0e12" stroke="#7c8494" stroke-width="1.2"/>' +
      '</svg>' +
      '<img class="ov-goth-rose br" src="' + widgetAssetUrl('gothic-rose.png') + '" alt="">' +
      '<img class="ov-goth-rose tl" src="' + widgetAssetUrl('gothic-rose.png') + '" alt="">' +

      // Kawaii Pastel plushies, bow & sparkles
      '<img class="ov-kw-charm bunny" src="' + widgetAssetUrl('kawaii-bunny.png') + '" alt="">' +
      '<img class="ov-kw-charm bear" src="' + widgetAssetUrl('kawaii-bear.png') + '" alt="">' +
      '<img class="ov-kw-charm bow-tr" src="' + widgetAssetUrl('kawaii-bow.png') + '" alt="">' +
      '<img class="ov-kw-charm bow-bl" src="' + widgetAssetUrl('kawaii-bow.png') + '" alt="">' +
      '<span class="ov-kw-spark s1">✦</span><span class="ov-kw-spark s2">♡</span>' +

      // Soft Cloud sculpted puffs
      '<img class="ov-cloud-puff tr" src="' + widgetAssetUrl('cloud-puff.png') + '" alt="">' +
      '<img class="ov-cloud-puff bl" src="' + widgetAssetUrl('cloud-puff.png') + '" alt="">' +
      '<img class="ov-cloud-puff br" src="' + widgetAssetUrl('cloud-puff.png') + '" alt="">' +

      // Cyberpunk HUD tag + rail SVG
      '<span class="ov-cyber-tag">' + esc(cyberTag) + '</span>' +
      '<svg class="ov-cyber-svg" viewBox="0 0 100 100" preserveAspectRatio="none" fill="none">' +
        '<path d="M1 18 L1 5 L5 1 L26 1" stroke="#00f0ff" stroke-width="1.8" vector-effect="non-scaling-stroke"/>' +
        '<path d="M99 82 L99 95 L95 99 L72 99" stroke="#facc15" stroke-width="1.8" vector-effect="non-scaling-stroke"/>' +
      '</svg>' +

      // CRT Terminal power LED
      '<i class="ov-crt-led"></i>' +

      // Frutiger Aero glossy water droplets
      '<svg class="ov-aero-drop d1" viewBox="0 0 24 24"><defs><radialGradient id="ad1" cx="35%" cy="30%" r="70%"><stop offset="0%" stop-color="#fff" stop-opacity="0.95"/><stop offset="45%" stop-color="#bae6fd" stop-opacity="0.45"/><stop offset="100%" stop-color="#0284c7" stop-opacity="0.65"/></radialGradient></defs><circle cx="12" cy="12" r="9.5" fill="url(#ad1)" stroke="#fff" stroke-opacity="0.85" stroke-width="1.1"/><ellipse cx="8.5" cy="8" rx="2.6" ry="1.5" transform="rotate(-25 8.5 8)" fill="#fff" fill-opacity="0.92"/></svg>' +
      '<svg class="ov-aero-drop d2" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.5" fill="url(#ad1)" stroke="#fff" stroke-opacity="0.85" stroke-width="1.1"/><ellipse cx="8.5" cy="8" rx="2.6" ry="1.5" transform="rotate(-25 8.5 8)" fill="#fff" fill-opacity="0.92"/></svg>' +

      // Y2K Chrome 4 corner flourishes & sparkle
      '<img class="ov-y2k-corner tl" src="' + widgetAssetUrl('y2k-chrome-corner.png') + '" alt="">' +
      '<img class="ov-y2k-corner tr" src="' + widgetAssetUrl('y2k-chrome-corner.png') + '" alt="">' +
      '<img class="ov-y2k-corner bl" src="' + widgetAssetUrl('y2k-chrome-corner.png') + '" alt="">' +
      '<img class="ov-y2k-corner br" src="' + widgetAssetUrl('y2k-chrome-corner.png') + '" alt="">' +
      '<span class="ov-y2k-spark">✦</span>' +

      // Neo-Brutalist masking tape & color tabs
      '<i class="ov-brut-tape t-tl"></i><i class="ov-brut-tape t-br"></i><i class="ov-brut-tape t-l"></i><i class="ov-brut-tape t-r"></i>';
  }

  function winBarHtml(title) {
    return '<div class="ov-winbar">' +
      '<span class="win95-title">' +
        '<svg class="win95-ico" viewBox="0 0 16 16" fill="none"><rect x="1" y="2" width="14" height="10" fill="#c0c0c0" stroke="#000"/><rect x="2.5" y="3.5" width="11" height="7" fill="#008080"/><rect x="5" y="13" width="6" height="2" fill="#808080"/></svg>' +
        '<span>' + esc(title) + '</span>' +
      '</span>' +
      '<span class="win95-btns"><i>_</i><i>□</i><i>×</i></span>' +
    '</div>';
  }

  function wrapCard(title, cyberTag, innerHtml) {
    return ornamentsHtml(cyberTag) +
      '<div class="ov-card-surface">' + winBarHtml(title) + innerHtml + '</div>';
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

  function injectWidgetFonts() {
    try {
      if (document.getElementById('arkuzo-widget-fonts')) return;
      var head = document.head || document.documentElement;
      if (!head) return;
      var link = document.createElement('link');
      link.id = 'arkuzo-widget-fonts';
      link.rel = 'stylesheet';
      link.href = 'https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@600;700&family=Cinzel:wght@600;700&family=Cormorant+Garamond:wght@600;700&family=Fredoka:wght@500;600;700&family=JetBrains+Mono:wght@400;600;700&family=Nunito:wght@500;600;700&family=Orbitron:wght@600;700;800&family=Outfit:wght@200;400;500;600&family=Plus+Jakarta+Sans:wght@300;400;600;700&family=Silkscreen:wght@400;700&family=Space+Grotesk:wght@500;700&family=UnifrakturMaguntia&family=VT323&display=swap';
      head.appendChild(link);
    } catch (e) {}
  }

  function ensureMounted() {
    if (mounted) return true;
    var root = document.documentElement || document.body;
    if (!root) return false;

    injectWidgetFonts();
    hideLegacyWallpaperHuds();

    hostEl = document.createElement('div');
    hostEl.id = 'arkuzo-global-overlay-host';
    hostEl.setAttribute('data-style', 'obsidian-glass');
    shadow = hostEl.attachShadow({ mode: 'open' });

    var st = document.createElement('style');
    st.textContent = OVERLAY_CSS;
    shadow.appendChild(st);

    // 1. Clock slot
    clockSlot = document.createElement('div');
    clockSlot.className = 'ov-slot';
    clockEl = document.createElement('div');
    clockEl.className = 'ov-clock';
    clockEl.innerHTML = '<div class="ov-clock-time">00:00</div><div class="ov-clock-date"></div>';
    clockTimeEl = clockEl.querySelector('.ov-clock-time');
    clockDateEl = clockEl.querySelector('.ov-clock-date');
    clockSlot.appendChild(clockEl);
    shadow.appendChild(clockSlot);

    // 2. PC Statistics slot
    pcSlot = document.createElement('div');
    pcSlot.className = 'ov-slot';
    pcEl = document.createElement('div');
    pcEl.className = 'ov-card ov-pc';
    pcEl.innerHTML = wrapCard('System.exe', 'SYS.01',
      '<div class="pc-head">' +
        '<div class="pc-title-wrap"><div class="pc-title">System</div><div class="pc-sub">Waiting for telemetry...</div></div>' +
        '<div class="pc-pill"><i class="pc-dot"></i><span>--%</span></div>' +
      '</div>' +
      '<div class="pc-body"></div>'
    );
    pcSubEl = pcEl.querySelector('.pc-sub');
    pcBadgeEl = pcEl.querySelector('.pc-pill span');
    pcBodyEl = pcEl.querySelector('.pc-body');
    pcSlot.appendChild(pcEl);
    shadow.appendChild(pcSlot);

    // 3. Weather slot
    weatherSlot = document.createElement('div');
    weatherSlot.className = 'ov-slot';
    weatherEl = document.createElement('div');
    weatherEl.className = 'ov-card ov-weather';
    weatherEl.innerHTML = wrapCard('Weather.exe', 'WTH.02',
      '<div class="w-top">' +
        '<div class="w-icon"></div>' +
        '<div><div class="w-temp">--°</div><div class="w-cond">Loading weather...</div></div>' +
      '</div>' +
      '<div class="w-loc">Detecting location...</div>' +
      '<div class="w-stats">' +
        '<div class="w-stat"><span>Feels</span><b>--°</b></div>' +
        '<div class="w-stat"><span>Wind</span><b>-- km/h</b></div>' +
        '<div class="w-stat"><span>Humidity</span><b>--%</b></div>' +
      '</div>'
    );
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

    // 4. AI Agents slot (disabled by default)
    agentsSlot = document.createElement('div');
    agentsSlot.className = 'ov-slot';
    agentsEl = document.createElement('div');
    agentsEl.className = 'ov-card ov-agents';
    agentsEl.innerHTML = wrapCard('Agents.exe', 'AGT.03',
      '<div class="ag-head">' +
        '<div><div class="ag-title">AI Agents</div><div class="ag-sub">Live process monitor</div></div>' +
        '<div class="ag-pill"><span>Scanning...</span></div>' +
      '</div>' +
      '<div class="ag-body"><div class="ag-empty">Scanning running agents...</div></div>'
    );
    agPillEl = agentsEl.querySelector('.ag-pill span');
    agBodyEl = agentsEl.querySelector('.ag-body');
    agentsSlot.appendChild(agentsEl);
    shadow.appendChild(agentsSlot);

    musicSlot = document.createElement('div');
    musicSlot.className = 'ov-slot';
    shadow.appendChild(musicSlot);
    root.appendChild(hostEl);
    mounted = true;
    applyLayout();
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
    var curScale = slot.__appliedScale || 1;
    var curW = slot.offsetWidth || 1;
    var curH = slot.offsetHeight || 1;
    var natW = curW / curScale;
    var natH = curH / curScale;
    var desiredScale = baseScale * clampNum(itemScale, 0.55, 1.80, 1.0);
    var fitScale = Math.min(desiredScale, (vh - 52) / natH, (vw * 0.65) / natW);
    fitScale = Math.max(0.45, fitScale);

    var scaledW = curW;
    var scaledH = curH;
    if (Math.abs(fitScale - curScale) > 0.002) {
      slot.style.setProperty('--s', fitScale.toFixed(4));
      slot.__appliedScale = fitScale;
      scaledW = slot.offsetWidth || (natW * fitScale);
      scaledH = slot.offsetHeight || (natH * fitScale);
    }
    var pad = 24;
    var px = Math.round(clampNum(normX, 0, 1, 0.03) * vw);
    var py = Math.round(clampNum(normY, 0, 1, 0.04) * vh);
    px = Math.round(Math.max(pad, Math.min(Math.max(pad, vw - scaledW - pad), px)));
    py = Math.round(Math.max(pad, Math.min(Math.max(pad, vh - scaledH - pad), py)));

    if (slot.__appliedLeft !== px) {
      slot.style.left = px + 'px';
      slot.__appliedLeft = px;
    }
    if (slot.__appliedTop !== py) {
      slot.style.top = py + 'px';
      slot.__appliedTop = py;
    }
  }

  function resolveStyleSlug(name) {
    if (!name) return 'obsidian-glass';
    if (STYLE_SLUGS[name]) return STYLE_SLUGS[name];
    var lower = String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return lower || 'obsidian-glass';
  }

  function applyLayout() {
    if (!ensureMounted()) return;
    hideLegacyWallpaperHuds();

    var glassNum = Number(ovCfg.glassOpacity) || 74;
    var alpha = Math.max(0.18, Math.min(1, glassNum / 100)).toFixed(2);
    var slug = resolveStyleSlug(ovCfg.widgetStyle);
    hostEl.style.setProperty('--glass-a', alpha);
    hostEl.setAttribute('data-style', slug);
    if (glassNum >= 90 && (slug === 'dark-gothic' || slug === 'kawaii-pastel' || slug === 'y2k-chrome')) {
      hostEl.setAttribute('data-opaque', '1');
    } else {
      hostEl.removeAttribute('data-opaque');
    }

    clockSlot.hidden = !ovCfg.showClock;
    pcSlot.hidden = !ovCfg.showPc;
    weatherSlot.hidden = !ovCfg.showWeather;
    musicSlot.hidden = !ovCfg.showMusic;
    if (ovCfg.showMusic && !music && window.createGalaxyMusic) music = window.createGalaxyMusic(shadow, musicSlot);
    if (music) music.configure(ovCfg);
    agentsSlot.hidden = !ovCfg.showAgents;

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
    positionSlot(agentsSlot, ovCfg.agentsX, ovCfg.agentsY, ovCfg.agentsScale, baseScale, vw, vh);

    positionSlot(musicSlot, ovCfg.musicX, ovCfg.musicY, ovCfg.musicScale, baseScale, vw, vh);
    if (music) music.place();
    reportWidgetBounds();
  }

  var lastBoundsJson = '';
  function reportWidgetBounds(force) {
    if (!mounted || !window.chrome || !window.chrome.webview) return;
    try {
      var res = {};
      var map = { clock: clockSlot, pc: pcSlot, weather: weatherSlot, agents: agentsSlot, music: musicSlot };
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
      var nextJson = JSON.stringify(res);
      if (!force && nextJson === lastBoundsJson) return;
      lastBoundsJson = nextJson;
      window.chrome.webview.postMessage({ type: 'widgetBounds', bounds: res, dpr: window.devicePixelRatio || 1 });
    } catch (e) {}
  }

  window.addEventListener('resize', autoFitWidgets);

  var lastAgentsH = -1;
  function renderAgents(agents) {
    if (!mounted || !ovCfg.showAgents) return;
    var list = Array.isArray(agents) ? agents : [];
    var workingCount = 0;
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].status === 'Working') workingCount++;
    }
    if (!list.length) {
      agPillEl.textContent = 'Idle';
      agBodyEl.innerHTML = '<div class="ag-empty">No active AI agents detected</div>';
      var emptyH = agentsSlot.offsetHeight || 0;
      if (lastAgentsH < 0 || Math.abs(emptyH - lastAgentsH) > 2) {
        lastAgentsH = emptyH;
        autoFitWidgets();
      }
      return;
    }

    agPillEl.textContent = workingCount > 0 ? (workingCount + ' working') : (list.length + ' active');
    var html = '';
    for (var j = 0; j < Math.min(6, list.length); j++) {
      var ag = list[j];
      var isWork = ag.status === 'Working';
      var subs = Number(ag.subprocs || 0);
      var subHtml = subs > 0 ? '<span class="ag-subtag">+' + subs + ' sub</span>' : '';
      html += '<div class="ag-row">' +
        '<div class="ag-left">' +
          '<i class="ag-dot' + (isWork ? ' working' : '') + '"></i>' +
          '<div class="ag-name-wrap">' +
            '<div class="ag-name">' + esc(ag.name || ag.key) + subHtml + '</div>' +
            '<div class="ag-status">' + esc(ag.status || 'Running') + ' · up ' + uptime(ag.uptime || 0) + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="ag-right">' +
          '<div class="ag-cpu">' + Number(ag.cpu || 0).toFixed(1) + '%</div>' +
          '<div class="ag-mem">' + Math.round(ag.mem || 0) + ' MB</div>' +
        '</div>' +
      '</div>';
    }
    agBodyEl.innerHTML = html;
    var agH = agentsSlot.offsetHeight || 0;
    if (lastAgentsH < 0 || Math.abs(agH - lastAgentsH) > 2) {
      lastAgentsH = agH;
      autoFitWidgets();
    }
  }

  var lastPcH = -1;
  function renderPc(pc) {
    lastPcData = pc;
    if (!ensureMounted() || !pc) return;
    pcHist.cpu.push(pc.cpu || 0);
    pcHist.net.push(pc.down || 0);
    if (pcHist.cpu.length > 50) pcHist.cpu.shift();
    if (pcHist.net.length > 50) pcHist.net.shift();
    if (!ovCfg.showPc) {
      if (ovCfg.showAgents) renderAgents(pc.agents);
      return;
    }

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
    var pcH = pcSlot.offsetHeight || 0;
    var pcResized = lastPcH < 0 || Math.abs(pcH - lastPcH) > 2;
    if (pcResized) lastPcH = pcH;
    if (ovCfg.showAgents) {
      renderAgents(pc.agents);
    } else if (pcResized) {
      autoFitWidgets();
    }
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
    if (code === 0) return { label: 'Clear Sky', icon: isDay ? 'clear-day' : 'clear-night' };
    if (code === 1 || code === 2) return { label: 'Partly Cloudy', icon: isDay ? 'partly-cloudy' : 'clear-night' };
    if (code === 3) return { label: 'Overcast', icon: 'cloudy' };
    if (code === 45 || code === 48) return { label: 'Misty Fog', icon: 'fog' };
    if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return { label: 'Rain', icon: 'rain' };
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { label: 'Snow', icon: 'snow' };
    if (code >= 95) return { label: 'Thunderstorm', icon: 'storm' };
    return { label: 'Cloudy', icon: 'cloudy' };
  }

  function fmtTemp(c) {
    if (c == null || !isFinite(c)) return '--°';
    var isF = String(ovCfg.weatherUnits || '').indexOf('Fahrenheit') >= 0;
    return isF ? Math.round(c * 9 / 5 + 32) + '°F' : Math.round(c) + '°C';
  }

  function renderWeather() {
    if (!mounted || !weatherData) return;
    var info = mapWeather(weatherData.code, weatherData.isDay);
    wIconEl.innerHTML = SVG_ICONS[info.icon] || SVG_ICONS['cloudy'];
    wTempEl.textContent = fmtTemp(weatherData.tempC);
    wCondEl.textContent = info.label;
    wLocEl.textContent = weatherData.locName || 'Local Weather';
    wFeelsEl.textContent = fmtTemp(weatherData.feelsC);
    wWindEl.textContent = Math.round(weatherData.windKmh || 0) + ' km/h';
    wHumEl.textContent = Math.round(weatherData.humidity || 0) + '%';
    autoFitWidgets();
  }

  function fetchWeatherFor(loc, forceRefresh) {
    if (!loc) return;
    try {
      if (!forceRefresh) {
        var cRaw = localStorage.getItem(W_CACHE_KEY);
        if (cRaw) {
          var c = JSON.parse(cRaw);
          if (c && c.ts && (Date.now() - c.ts) < W_TTL_MS &&
              Math.abs((c.lat || 0) - loc.lat) < 0.03 && Math.abs((c.lon || 0) - loc.lon) < 0.03 && c.data) {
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
    for (var k in next) {
      if (Object.prototype.hasOwnProperty.call(next, k)) ovCfg[k] = next[k];
    }
    applyLayout();
    if (lastPcData) renderPc(lastPcData);

    syncTimers();
  }

  function updateClock() {
    tickClock();
    clockTimer = setTimeout(updateClock, 60000 - Date.now() % 60000);
  }

  function syncTimers() {
    var active = mounted && !overlayPaused && !document.hidden;
    if (!active || !ovCfg.showClock) {
      clearTimeout(clockTimer);
      clockTimer = null;
    } else if (clockTimer === null) {
      updateClock();
    }

    var key = String(ovCfg.weatherLocation || '');
    var changed = key !== lastWeatherFetchKey;
    if (!active || !ovCfg.showWeather || changed) {
      clearInterval(weatherTimer);
      weatherTimer = null;
    }
    if (!active || !ovCfg.showWeather) return;
    if (weatherTimer === null) {
      lastWeatherFetchKey = key;
      syncWeather(changed);
      weatherTimer = setInterval(function () { syncWeather(true); }, W_TTL_MS);
    } else if (weatherData) {
      renderWeather();
    }
  }

  function initBridge() {
    document.addEventListener('visibilitychange', syncTimers);
    if (window.arkuzo) {
      if (window.arkuzo.onPause) window.arkuzo.onPause(function (paused) {
        overlayPaused = !!paused;
        syncTimers();
      });
      if (window.arkuzo.onOverlay) window.arkuzo.onOverlay(applyOverlayConfig);
      if (window.arkuzo.onTelemetry) window.arkuzo.onTelemetry(renderPc);
    }

    if (window.chrome && window.chrome.webview) {
      window.chrome.webview.addEventListener('message', function (ev) {
        var m = ev.data;
        if (m && m.type === 'requestBounds') reportWidgetBounds(true);
      });
    }

    if (window.location.search.indexOf('previewOverlay=1') !== -1) {
      var mStyle = /[?&]previewStyle=([^&]+)/.exec(window.location.search);
      var pStyle = mStyle ? decodeURIComponent(mStyle[1]) : 'Obsidian Glass';
      applyOverlayConfig({
        showClock: true,
        clockX: 0.82,
        clockY: 0.04,
        showPc: true,
        showProcesses: true,
        pcX: 0.78,
        pcY: 0.21,
        showWeather: true,
        weatherX: 0.03,
        weatherY: 0.72,
        showAgents: true,
        agentsX: 0.03,
        agentsY: 0.05,
        glassOpacity: 84,
        widgetScale: 100,
        widgetStyle: pStyle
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
        cpu: 14,
        memUsed: 8.6,
        memTotal: 16.0,
        gpu: { name: 'RTX 5060', load: 5, temp: 41, memUsed: 1640, memTotal: 8151 },
        disks: [{ name: 'C:', total: 952.8, free: 216.0 }, { name: 'G:', total: 952.8, free: 205.0 }],
        down: 24576,
        up: 5120,
        uptime: 18420,
        top: [
          { name: 'Arkuzo', pct: 0.4, mem: 145 },
          { name: 'Code', pct: 1.8, mem: 640 },
          { name: 'Discord', pct: 0.3, mem: 420 }
        ],
        agents: [
          { key: 'antigravity', name: 'Antigravity', status: 'Working', cpu: 3.4, mem: 840, subprocs: 6, uptime: 1920 },
          { key: 'codex', name: 'Codex', status: 'Running', cpu: 0.2, mem: 215, subprocs: 2, uptime: 640 }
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
