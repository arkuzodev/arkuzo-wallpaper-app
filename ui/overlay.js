/* Arkuzo Universal Desktop Widgets Overlay (Shadow DOM)
   Provides optional Clock, PC Statistics, Weather Statistics, and AI Agents on ALL wallpapers
   with 10 distinct visual styles, custom edge charms/frames, native vector scaling (--s),
   free mouse-drag positioning, automatic resolution autofit, and bounds reporting. */
(function () {
  'use strict';
  if (window.__arkuzoOverlayMounted || /^widget(s|-frame)\.arkuzo\.local$/.test(location.hostname)) return;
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

  // Register local faces without fetching Google CSS on every monitor.
  // FontFaceSet requests a file only when a visible widget uses that face.
  function registerWidgetFonts() {
    [
      ['Plus Jakarta Sans', 'plus-jakarta-sans', '300 700'],
      ['Arkuzo Grotesk', 'space-grotesk', '300 700'],
      ['Arkuzo Chrome', 'chakra-petch', '700'],
      ['Arkuzo Fraktur', 'unifrakturmaguntia', '400']
    ].forEach(function (face) {
      document.fonts.add(new FontFace(face[0], 'url("' + widgetAssetUrl(face[1] + '.woff2') + '")',
        { weight: face[2], display: 'swap' }));
    });
  }

  var OVERLAY_CSS = [
    ':host { all: initial; position: fixed; inset: 0; pointer-events: none; z-index: 2147483647; font-family: "Plus Jakarta Sans", "Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif; color: #f3f7ff; -webkit-font-smoothing: antialiased; text-rendering: geometricPrecision; }',
    '* { box-sizing: border-box; }',
    '[hidden] { display: none !important; }',
    '.ov-slot { position: fixed; top: 0; left: 0; width: max-content; pointer-events: none; contain: layout style; --s: 1; }',

    /* Card Wrapper & Clipped Surface */
    '.ov-card { position: relative; overflow: visible; color: #f3f7ff; }',
    '.ov-card-surface { position: relative; overflow: hidden; border-radius: calc(16px * var(--s)); background: rgba(11, 15, 24, var(--glass-a, 0.74)); border: 1px solid rgba(255, 255, 255, 0.14); backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px); box-shadow: 0 calc(18px * var(--s)) calc(46px * var(--s)) rgba(0, 0, 0, 0.48); }',
    '.ov-card-surface::before { content: ""; position: absolute; inset: 0; pointer-events: none; z-index: 1; background: linear-gradient(135deg, rgba(255, 255, 255, 0.08) 0%, transparent 45%); }',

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

    '.pc-body { position: relative; z-index: 2; }',
    '.kpis { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: calc(8px * var(--s)); }',
    '.kpi { padding: calc(9px * var(--s)) calc(10px * var(--s)); border-radius: calc(11px * var(--s)); background: rgba(255, 255, 255, 0.035); border: 1px solid rgba(255, 255, 255, 0.06); }',
    '.lbl { display: flex; align-items: center; gap: calc(5px * var(--s)); font-size: calc(10px * var(--s)); font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; color: rgba(182, 198, 224, 0.72); }',
    '.dot { width: calc(5px * var(--s)); height: calc(5px * var(--s)); border-radius: 50%; background: var(--c, #38bdf8); }',
    '.val { white-space: nowrap; margin-top: calc(3px * var(--s)); font-size: calc(18px * var(--s)); font-weight: 600; font-variant-numeric: tabular-nums; line-height: 1.15; color: #f8fbff; }',
    '.val small { font-size: calc(11px * var(--s)); font-weight: 500; color: rgba(200, 215, 235, 0.72); margin-left: calc(1px * var(--s)); }',
    '.sub { margin-top: calc(2px * var(--s)); font-size: calc(10.5px * var(--s)); color: rgba(168, 184, 208, 0.72); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
    '.spark { display: block; width: 100%; height: calc(18px * var(--s)); margin-top: calc(5px * var(--s)); }',
    '.meter { height: max(2px, calc(4px * var(--s))); border-radius: 999px; background: rgba(255, 255, 255, 0.08); overflow: hidden; margin-top: calc(7px * var(--s)); }',
    '.meter > i { display: block; height: 100%; border-radius: 999px; background: var(--c, #38bdf8); }',

    '.disks { margin-top: calc(10px * var(--s)); padding-top: calc(9px * var(--s)); border-top: 1px solid rgba(255, 255, 255, 0.08); display: grid; grid-template-columns: auto 1fr auto; gap: calc(6px * var(--s)) calc(8px * var(--s)); }',
    '.disk-row { display: grid; grid-column: 1 / -1; grid-template-columns: subgrid; align-items: center; font-size: calc(10.5px * var(--s)); color: rgba(198, 212, 232, 0.85); font-variant-numeric: tabular-nums; }',
    '.disk-row .meter { margin-top: 0; } .disk-row > :last-child { text-align: right; }',

    '.procs { margin-top: calc(10px * var(--s)); padding-top: calc(9px * var(--s)); border-top: 1px solid rgba(255, 255, 255, 0.08); display: grid; grid-template-columns: 1fr auto auto; gap: calc(4px * var(--s)) calc(10px * var(--s)); }',
    '.procs-hdr { grid-column: 1 / -1; font-size: calc(10px * var(--s)); font-weight: 600; letter-spacing: 0.08em; text-transform: uppercase; color: rgba(168, 184, 208, 0.65); margin-bottom: calc(1px * var(--s)); }',
    '.proc-row { display: grid; grid-column: 1 / -1; grid-template-columns: subgrid; text-align: right; font-size: calc(11px * var(--s)); color: rgba(214, 226, 245, 0.86); font-variant-numeric: tabular-nums; }',
    '.proc-name { text-align: left; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
    '.proc-mem { color: rgba(168, 184, 208, 0.72); }',

    /* Weather Statistics Card */
    '.ov-weather { width: calc(274px * var(--s)); }',
    '.ov-weather .ov-card-surface { padding: calc(15px * var(--s)) calc(17px * var(--s)); }',
    '.w-top { display: flex; align-items: center; gap: calc(13px * var(--s)); position: relative; z-index: 2; }',
    '.w-icon { width: calc(44px * var(--s)); height: calc(44px * var(--s)); flex: none; display: grid; place-items: center; }',
    '.w-icon svg { width: calc(42px * var(--s)); height: calc(42px * var(--s)); filter: drop-shadow(0 calc(3px * var(--s)) calc(10px * var(--s)) rgba(0, 0, 0, 0.35)); }',
    '.w-temp { font-size: calc(30px * var(--s)); font-weight: 600; line-height: 1; font-variant-numeric: tabular-nums; letter-spacing: -0.02em; }',
    '.w-cond { margin-top: calc(3px * var(--s)); font-size: calc(12px * var(--s)); color: rgba(216, 228, 248, 0.85); }',
    '.w-loc { font-size: calc(11.5px * var(--s)); font-weight: 500; color: rgba(203, 218, 240, 0.82); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
    '.w-stats { position: relative; z-index: 2; margin-top: calc(10px * var(--s)); display: grid; grid-template-columns: repeat(3, 1fr); gap: calc(8px * var(--s)); }',
    '.w-stat span { display: block; font-size: calc(10px * var(--s)); text-transform: uppercase; letter-spacing: 0.06em; color: rgba(168, 184, 208, 0.70); }',
    '.w-stat b { display: block; margin-top: calc(2px * var(--s)); font-size: calc(12px * var(--s)); font-weight: 600; font-variant-numeric: tabular-nums; }',

    '.w-range > * { display: block; } .w-hours { position: relative; z-index: 2; display: grid; grid-template-columns: repeat(5, 1fr); text-align: center; font-variant-numeric: tabular-nums; }',
    '.w-hour { display: grid; justify-items: center; align-content: start; font-size: calc(11px * var(--s)); line-height: 1.3; }',
    '.w-hour b { font-size: calc(12.5px * var(--s)); font-weight: 600; } .w-hour small { font-size: 1em; }',
    '.w-ico { width: calc(24px * var(--s)); height: calc(24px * var(--s)); margin: calc(2px * var(--s)) 0; } .w-ico svg { display: block; width: 100%; height: 100%; }',
    '.ov-weather .w-stat { font-size: calc(11px * var(--s)); } .ov-weather .w-stat > * { display: inline; margin: 0; font-size: 1em; } .ov-weather .w-stat b { margin-left: .35em; }',

    /* Profile switcher: the profile buttons of the Widgets page (.wg-prof in style.css) in the colors of each look */
    ':host([data-style="obsidian-glass"]) .ov-profiles { width: calc(240px * var(--s)); }',
    '.ov-profiles .ag-body { display: flex; flex-wrap: wrap; gap: calc(6px * var(--s)) !important; padding-top: calc(4px * var(--s)); }',
    ':host(:is([data-style="neo-brutalist"], [data-style="retro-95"])) .ov-profiles .ag-body { padding: calc(10px * var(--s)); }',
    '.pf-row { pointer-events: auto; cursor: pointer; max-width: 100%; box-sizing: border-box; padding: calc(7px * var(--s)) calc(12px * var(--s)); border-radius: calc(7px * var(--s)); background: linear-gradient(oklch(1 0 0 / .055), oklch(1 0 0 / 0)) color-mix(in srgb, currentColor 14%, transparent); box-shadow: inset 0 1px 0 oklch(1 0 0 / .13), inset 0 -1px 0 rgb(0 0 0 / .22), 0 1px 2px rgb(0 0 0 / .35); }',
    '.pf-row span { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: calc(13px * var(--s)); line-height: calc(18px * var(--s)); font-weight: 500; }',
    '.pf-row.hover { background-color: color-mix(in srgb, currentColor 26%, transparent); }',
    '.pf-row.current { background-color: var(--accent, currentColor); }',
    // Dark letters on a light button and light ones on a dark button
    '.pf-row.current span { color: oklch(from var(--accent, currentColor) clamp(.2, (.62 - l) * 1000, 1) 0 0); font-weight: 600; text-shadow: none; }',

    /* AI Agents Card */
    '.ov-agents { width: calc(298px * var(--s)); }',
    '.ov-agents .ov-card-surface { padding: calc(15px * var(--s)) calc(16px * var(--s)); }',
    '.ag-head { display: flex; align-items: center; justify-content: space-between; gap: calc(10px * var(--s)); margin-bottom: calc(10px * var(--s)); position: relative; z-index: 2; }',
    '.ag-title { font-size: calc(13px * var(--s)); font-weight: 600; letter-spacing: 0.01em; }',
    '.ag-sub { font-size: calc(10.5px * var(--s)); color: rgba(176, 192, 218, 0.72); margin-top: calc(1px * var(--s)); }',
    '.ag-pill { display: inline-flex; align-items: center; gap: calc(6px * var(--s)); padding: calc(3px * var(--s)) calc(9px * var(--s)); border-radius: 999px; background: rgba(56, 189, 248, 0.13); border: 1px solid rgba(56, 189, 248, 0.28); font-size: calc(10.5px * var(--s)); font-weight: 600; color: #bae6fd; flex: none; }',
    '.ag-body { position: relative; z-index: 2; display: grid; grid-template-columns: minmax(0, 1fr); gap: calc(7px * var(--s)); }',
    '.ag-row { display: flex; align-items: center; justify-content: space-between; gap: calc(8px * var(--s)); padding: calc(8px * var(--s)) calc(10px * var(--s)); border-radius: calc(11px * var(--s)); background: rgba(255, 255, 255, 0.04); border: 1px solid rgba(255, 255, 255, 0.07); }',
    '.ag-left { display: flex; align-items: center; gap: calc(8px * var(--s)); min-width: 0; }',
    '.ag-dot { width: calc(7px * var(--s)); height: calc(7px * var(--s)); border-radius: 50%; flex: none; background: #34d399; box-shadow: 0 0 calc(8px * var(--s)) rgba(52, 211, 153, 0.8); }',
    '.ag-dot.working { background: #38bdf8; box-shadow: 0 0 calc(9px * var(--s)) #38bdf8; }',
    '.ag-name-wrap { min-width: 0; }',
    '.ag-name { font-size: calc(12px * var(--s)); font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; display: flex; align-items: center; gap: calc(5px * var(--s)); }',
    '.ag-name em { font-style: normal; min-width: 0; overflow: hidden; text-overflow: ellipsis; }',
    '.ag-subtag { flex: none; font-size: calc(9.5px * var(--s)); padding: calc(1px * var(--s)) calc(5px * var(--s)); border-radius: 999px; background: rgba(255, 255, 255, 0.08); color: rgba(203, 218, 240, 0.82); font-weight: 500; }',
    '.ag-status { font-size: calc(10px * var(--s)); color: rgba(168, 184, 208, 0.72); margin-top: calc(1px * var(--s)); }',
    '.ag-right { text-align: right; font-variant-numeric: tabular-nums; flex: none; }',
    '.ag-cpu { font-size: calc(12px * var(--s)); font-weight: 600; }',
    '.ag-mem { font-size: calc(10px * var(--s)); color: rgba(168, 184, 208, 0.72); }',
    '.ag-empty { padding: calc(12px * var(--s)) calc(10px * var(--s)); text-align: center; font-size: calc(11.5px * var(--s)); color: rgba(176, 192, 218, 0.72); border-radius: calc(11px * var(--s)); background: rgba(255, 255, 255, 0.025); border: 1px dashed rgba(255, 255, 255, 0.10); }',

    /* Graphics card */
    '.ov-gpu { width: calc(274px * var(--s)); }',
    '.ov-gpu .ov-card-surface { padding: calc(15px * var(--s)) calc(17px * var(--s)); }',
    '.gpu-head { position: relative; z-index: 2; margin-bottom: calc(8px * var(--s)); }',
    '.gpu-title { font-size: calc(13px * var(--s)); font-weight: 600; letter-spacing: 0.01em; }',
    '.gpu-sub { font-size: calc(11px * var(--s)); color: rgba(176, 192, 218, 0.75); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: calc(1px * var(--s)); }',
    '.gpu-body { position: relative; z-index: 2; }',
    '.gpu-main { display: grid; grid-template-columns: auto 1fr; gap: calc(14px * var(--s)); align-items: center; }',
    '.gpu-dial { font-variant-numeric: tabular-nums; line-height: 1; white-space: nowrap; }',
    '.gpu-dial b { font-size: calc(34px * var(--s)); font-weight: 600; letter-spacing: -0.02em; }',
    '.gpu-dial small { font-size: calc(14px * var(--s)); color: rgba(200, 215, 235, 0.72); }',
    '.gpu-main .spark { height: calc(34px * var(--s)); margin: 0; }',
    '.gpu-mem { margin-top: calc(10px * var(--s)); display: grid; grid-template-columns: 1fr auto; font-size: calc(11px * var(--s)); color: rgba(198, 212, 232, 0.85); }',
    '.gpu-mem b { color: #f8fbff; font-weight: 600; font-variant-numeric: tabular-nums; } .gpu-mem small, .gpu-stats small { font-weight: 500; opacity: 0.7; font-size: 0.86em; }',
    '.gpu-mem .meter { grid-column: 1 / -1; margin-top: calc(5px * var(--s)); }',
    '.gpu-stats { grid-template-columns: repeat(auto-fit, minmax(0, 1fr)); grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); }',

    /* A widget pulled into its own shape (fitShape below): --bx and --by are the box, .wide, .xwide and .thin the arrangement that fills it best. */
    '.ov-fr { display: none; }',
    '.ov-slot.sized .ov-card { width: calc(var(--bx) * 1px * var(--s)); }',
    '.ov-slot.sized .ov-card .ov-card-surface { display: flex; flex-direction: column; min-height: calc(var(--by) * 1px * var(--s)) !important; }',
    '.ov-slot.sized.measure .ov-card .ov-card-surface { min-height: 0 !important; }',
    '.sized { .pc-body, .gpu-body, .ag-body { flex: 1 1 auto; } .pc-body, .gpu-body { display: flex; flex-direction: column; justify-content: space-between; } .gpu-body:empty { display: none; }',
    '  .kpis { flex: 1 1 auto; align-content: space-evenly; } .gpu-main { flex: 1 1 auto; } .w-top { flex: 1 1 auto; } .ag-body { align-content: start; } .w-side { align-self: center; } .pf-row { flex: 1 1 auto; display: grid; align-content: center; text-align: center; max-height: calc(110px * var(--s)); } .ov-profiles .ag-body { align-content: stretch; } .ov-clock .ov-card-surface { justify-content: center; } }',
    ':host([data-style="obsidian-glass"]) .sized { .kpis { align-content: stretch; } .kpi { grid-template-rows: 1fr 1fr; .lbl { align-self: end; } .sub { align-self: start; } } .kpi .spark { align-self: stretch; height: auto; min-height: calc(26px * var(--s)); max-height: calc(64px * var(--s)); margin: auto 0; } .gpu-main .spark { align-self: stretch; height: auto; min-height: calc(42px * var(--s)); } }',
    /* A widget the user added: its page fills the card, or stands free. The page always has its own size and is enlarged as a whole. */
    '.ov-ownslot .ov-card-surface { height: calc(var(--by) * 1px * var(--s)); }',
    '.own-body { position: relative; flex: 1 1 auto; min-height: 0; }',
    '.ov-own.bare { position: relative; width: calc(var(--bx) * 1px * var(--s)); height: calc(var(--by) * 1px * var(--s)); }',
    '.ov-own.clicks iframe { pointer-events: auto; }',      // otherwise the mouse goes past it to the theme
    '.ov-ownslot iframe { position: absolute; top: 0; left: 0; width: calc(100% / var(--s)); height: calc(100% / var(--s)); border: 0; transform: scale(var(--s)); transform-origin: 0 0; }',
    '.ov-slot.sized:is(.wide, .xwide) {',
    '  .pc-body { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); column-gap: calc(26px * var(--s)); align-content: stretch; }',
    '  .pc-body .kpis { grid-row: 1 / 3; } .pc-body .kpis:only-child { grid-column: 1 / -1; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: calc(26px * var(--s)); }',
    '  .pc-body > :is(.disks, .procs) { grid-column: 2; border-top: 0; margin-top: 0; align-self: center; } .pc-body > .disks:last-child, .pc-body > .procs:nth-child(2) { grid-row: 1 / 3; }',
    '  .gpu-body { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr); column-gap: calc(26px * var(--s)); align-items: center; } .gpu-main { grid-row: 1 / 3; align-self: stretch; } .gpu-main:only-child { grid-column: 1 / -1; } .gpu-mem { align-self: end; margin-top: 0; }',
    '  .ov-weather .ov-card-surface { flex-direction: row; align-items: center; column-gap: calc(26px * var(--s)); } .w-top { flex: 1 1 0; min-width: 0; } .w-hours { flex: 1 1 0; min-width: 0; margin: 0; }',
    '  .ov-agents:not(.ov-profiles) .ag-body:has(.ag-row + .ag-row) { grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: calc(26px * var(--s)); .ag-row:nth-child(2) { border-top: 0; padding-top: 0; } }',
    '}',
    '.ov-slot.sized.xwide .pc-body:has(.disks):has(.procs) { grid-template-columns: minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1.1fr); .kpis { grid-row: 1; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: calc(26px * var(--s)); } .disks { grid-area: 1 / 2; } .procs { grid-area: 1 / 3; } }',
    ':host([data-style="obsidian-glass"]) .sized:is(.wide, .xwide) .kpi { grid-template-columns: minmax(max-content, 1fr) minmax(0, calc(68px * var(--s))) auto; } :host([data-style="obsidian-glass"]) .sized.xwide .kpi:nth-child(2), :host([data-style="obsidian-glass"]) .sized.wide .kpis:only-child .kpi:nth-child(2) { border-top-color: transparent; }',
    '.ov-slot.sized.thin {',
    '  .kpis, .gpu-main { grid-template-columns: minmax(0, 1fr); } .pc-sub, .gpu-sub { flex-basis: 100%; } .ag-head { flex-wrap: wrap; }',
    '  .w-top { flex-direction: column; align-items: flex-start; justify-content: space-evenly; > div:nth-child(2) { flex: none; width: 100%; } } .w-side { align-self: auto; text-align: left; } .w-range { justify-content: flex-start; }',
    '  .w-hours { grid-template-columns: repeat(3, 1fr); } .w-hour:nth-child(n + 4 of .w-hour), .w-curve { display: none; } .w-hour b { height: auto; padding: 0; }',
    '  .proc-mem { display: none; } .disks { grid-template-columns: auto minmax(0, 1fr); .disk-row > :last-child { grid-column: 1 / -1; text-align: left; } }',
    '}',
    ':host([data-style="obsidian-glass"]) .sized.thin .kpi { grid-template-columns: minmax(0, 1fr) auto; grid-template-rows: auto auto minmax(calc(26px * var(--s)), 1fr); .val { grid-area: 1 / 2 / 3 / 3; } .spark, .meter { grid-area: 3 / 1 / 4 / 3; margin: calc(6px * var(--s)) 0 0; } .meter { align-self: start; } }',

    /* Clocks without a card: the letters fill the box. */
    '.sized > .cf, .sized > .ov-clock:not(.ov-card) { box-sizing: border-box; width: calc(var(--bx) * 1px * var(--s)); min-height: calc(var(--by) * 1px * var(--s)); display: flex; flex-direction: column; justify-content: center; }',
    '.sized.measure > .cf, .sized.measure > .ov-clock:not(.ov-card) { width: max-content; min-height: 0; }',
    '.sized > .ov-clock:not(.ov-card) { &[style*="right"] { align-items: flex-end; } &[style*="center"] { align-items: center; } }',
    '.sized.row > .ov-clock:not(.ov-card) { flex-direction: row; align-items: center; justify-content: flex-start; gap: calc(18px * var(--s)); &[style*="right"] { justify-content: flex-end; } &[style*="center"] { justify-content: center; } .ov-clock-date { width: min-content; min-width: 4.8em; text-align: left; white-space: normal; font-size: calc(20px * var(--s)); line-height: 1.2; } }',
    '.sized.tower > .ov-clock:not(.ov-card) .ov-clock-time { display: grid; line-height: .86; justify-items: inherit; i { display: none; } }',
    '.sized.row > .cf { flex-direction: row; align-items: center; justify-content: flex-start; gap: 1.8em; &[data-align="right"] { justify-content: flex-end; } &[data-align="center"] { justify-content: center; } .cf-d { align-self: center; width: min-content; margin: 0; font-size: 2em; line-height: 1.25; white-space: normal; text-align: left; } &:not(.cf-words) .cf-t { flex-direction: row; } }',
    '.sized.tower > .cf:not(.cf-stack, .cf-words, .cf-ring) .cf-t { flex-direction: column; align-items: inherit; gap: .14em; text-box: normal; > i { display: none; } > b { text-box: trim-both cap alphabetic; } }',
    '.sized > :is(.cf-dial, .cf-ring) { align-items: center; }',

    /* Music: a bar, a card with a large cover, or a poster with the cover on top */
    ':host .ov-slot.sized #np { width: calc(var(--bx) * 1px) !important; height: calc(var(--by) * 1px) !important; }',
    ':host .ov-slot.sized:is(.card, .poster) #np { padding: var(--lp, 16px) !important; gap: 0 16px !important; align-items: center !important;',
    '  .np-i { transform: none !important; align-self: center; gap: 4px !important; } .np-t { font-size: 17px !important; line-height: 1.25 !important; } .np-a { font-size: 13px !important; line-height: 1.4 !important; } .eq { height: 12px; }',
    '  .np-line { position: relative !important; inset: auto !important; grid-column: auto !important; width: 100%; height: 4px; } .np-ctl { justify-content: center; gap: 10px !important; }',
    '  .np-ctl button { width: 36px !important; height: 36px !important; } .np-ctl button.main { width: 46px !important; height: 46px !important; } }',
    ':host .ov-slot.sized.card #np { grid-template: "c i" minmax(0, 1fr) "c l" auto "c t" auto / auto minmax(0, 1fr) !important; .cv { grid-area: c; width: auto !important; height: 100% !important; aspect-ratio: 1; min-height: 0; } .np-i { grid-area: i; } .np-line { grid-area: l !important; } .np-ctl { grid-area: t; margin-top: 8px; } }',
    ':host .ov-slot.sized.poster #np { grid-template: "c" minmax(0, 1fr) "i" auto "l" auto "t" auto / minmax(0, 1fr) !important; .cv { grid-area: c; width: auto !important; height: 100% !important; max-width: 100%; aspect-ratio: 1; min-height: 0; justify-self: center; } .np-i { grid-area: i; width: 100%; margin: 12px 0 8px; } .np-line { grid-area: l !important; } .np-ctl { grid-area: t; margin-top: 10px; } }',

    '.ov-winbar, .gpu-body:empty { display: none; }',
    '.spark .now, .w-curve { display: none; }',
    ':host([data-style="obsidian-glass"]) .ov-clock .ov-card-surface { display: contents; }',
    ':host([data-style="obsidian-glass"]) .ov-clock .ov-card-surface::before { content:none; }',

    /* One layout for every look: name left, detail right, no boxes inside a card, what changes over time is a line. */
    ':host([data-style]) {',
    '  .pc-title-wrap, .gpu-head { display: flex; flex-wrap: wrap; flex: 1; align-items: baseline; justify-content: space-between; gap: calc(12px * var(--s)); }',
    '  .pc-head, .ag-head, .gpu-head { margin-bottom: calc(6px * var(--s)); }',
    '  .pc-title, .gpu-title, .ag-title { flex: none; }',
    '  .pc-sub, .gpu-sub, .ag-pill { margin: 0; font-size: calc(12px * var(--s)); font-weight: 500; color: var(--soft); }',
    '  :is(.val, .gpu-dial, .gpu-mem, .gpu-stats) small { color: var(--soft); opacity: 1; font-size: calc(12px * var(--s)); font-weight: 500; }',
    '  .spark { overflow: visible; .now { display: inline; stroke: var(--accent); } }',
    '  :is(.disk-row, .proc-row) { font-size: calc(12px * var(--s)); color: var(--ink); } .proc-mem, .disk-row > :last-child { color: var(--soft); }',
    '  .procs-hdr { font-size: calc(12px * var(--s)); font-weight: 500; letter-spacing: 0; text-transform: none; color: var(--soft); }',
    '  .gpu-main { gap: calc(16px * var(--s)); } .gpu-dial b { font-size: calc(44px * var(--s)); letter-spacing: -.045em; } .gpu-dial small { font-size: calc(16px * var(--s)); }',
    '  .gpu-main .spark { height: calc(42px * var(--s)); }',
    '  .gpu-mem { font-size: calc(12px * var(--s)); color: var(--soft); b { color: var(--ink); } }',
    '  .gpu-stats { margin-top: calc(12px * var(--s)); .w-stat + .w-stat { padding-left: calc(12px * var(--s)); border-left: 1px solid var(--line); }',
    '    span { font-size: calc(11px * var(--s)); letter-spacing: 0; text-transform: none; color: var(--soft); } b { margin-top: 0; font-size: calc(14px * var(--s)); } }',
    '  .w-top { min-height: calc(62px * var(--s)); gap: calc(10px * var(--s)); > div:nth-child(2) { flex: 1; min-width: 0; } }',
    '  .w-icon, .w-icon svg { width: calc(48px * var(--s)); height: calc(48px * var(--s)); filter: none; } .w-icon { margin-left: calc(-4px * var(--s)); }',
    '  .w-temp { font-size: calc(34px * var(--s)); letter-spacing: -.045em; } .w-cond { font-size: calc(12.5px * var(--s)); font-weight: 600; color: var(--ink); } .w-loc { font-size: calc(12px * var(--s)); font-weight: 400; color: var(--soft); }',
    '  .w-side { flex: none; align-self: flex-start; text-align: right; font-size: calc(11px * var(--s)); line-height: calc(15px * var(--s)); }',
    '  .w-range { display: flex; justify-content: flex-end; gap: calc(7px * var(--s)); font-size: calc(12px * var(--s)); line-height: calc(17px * var(--s)); b { font-weight: 600; } span { color: var(--soft); } }',
    '  .ov-weather .w-stats { display: block; margin: 0; .w-stat span { letter-spacing: 0; text-transform: none; color: var(--soft); } b { font-weight: 600; } }',
    '  .w-hours { --ico: 24px; margin: calc(12px * var(--s)) calc(-6px * var(--s)) 0; } .w-ico { width: calc(var(--ico) * var(--s)); height: calc(var(--ico) * var(--s)); }',
    '  .w-curve { display: block; position: absolute; left: 0; top: calc((var(--ico) + 7px) * var(--s)); width: 100%; height: calc(16px * var(--s)); overflow: visible; polyline { fill: none; stroke: var(--accent); stroke-width: 1.75; stroke-linejoin: round; } path { stroke: var(--accent); } }',
    '  .w-hour b { order: -1; height: calc(43px * var(--s)); padding-top: calc((8px + (1 - var(--t)) * 16px) * var(--s)); } .w-hour span, .w-hour small { color: var(--soft); } .w-hour .w-ico { order: -1; }',
    '  .ag-sub { display: none; } .ag-pill { padding: 0; border: 0; background: none; } .ag-body { gap: 0; }',
    '  .ag-row { padding: calc(9px * var(--s)) 0; border: 0; border-top: 1px solid var(--line); border-radius: 0; background: none; } .ag-row:first-child { border-top: 0; } .ag-row:last-child { padding-bottom: 0; }',
    '  .ag-dot { width: calc(9px * var(--s)); height: calc(9px * var(--s)); background: none; border: calc(1.5px * var(--s)) solid var(--soft); box-shadow: none; } .ag-dot.working { background: var(--accent); border-color: var(--accent); }',
    '  .ag-left { gap: calc(11px * var(--s)); } .ag-name, .ag-cpu { font-size: calc(13px * var(--s)); } .ag-status, .ag-mem, .ag-subtag { font-size: calc(11px * var(--s)); color: var(--soft); } .ag-subtag { padding: 0; background: none; }',
    '  .ag-empty { padding: calc(6px * var(--s)) 0 0; border: 0; background: none; text-align: left; font-size: calc(12px * var(--s)); color: var(--soft); }',
    '}',

    /* Obsidian Glass: black glass lit by the wallpaper. No boxes inside a card; what changes over time is a line. */
    ':host([data-style="obsidian-glass"]) {',
    '  --ink: oklch(0.97 calc(0.01 * var(--tint, 0)) var(--hue, 250)); --soft: oklch(0.88 calc(0.022 * var(--tint, 0)) var(--hue, 250));',
    '  --accent: oklch(0.86 calc(0.12 * var(--tint, 0)) var(--hue, 250)); --line: oklch(0.95 calc(0.03 * var(--tint, 0)) var(--hue, 250) / .13);',
    '  --glass: oklch(0.17 calc(0.028 * var(--tint, 0)) var(--hue, 250) / var(--glass-a, .74)); --lift: calc((1 - var(--glass-a, .74)) * .9);',
    '  /* The clearer the glass, the more it darkens what lies behind, so the text stays readable. */ --dim-back: calc(.45 + .55 * var(--glass-a, .74));',
    '  .ov-card-surface, #np { color: var(--ink); background: var(--glass); border: 0; border-radius: calc(20px * var(--s)); backdrop-filter: blur(20px) saturate(1.5) brightness(var(--dim-back)); -webkit-backdrop-filter: blur(20px) saturate(1.5) brightness(var(--dim-back));',
    '    text-shadow: 0 1px 2px rgb(0 0 0 / var(--lift)); box-shadow: inset 0 0 0 1px oklch(1 0 0 / .09), inset 0 1px 0 oklch(1 0 0 / .2), 0 calc(10px * var(--s)) calc(30px * var(--s)) rgb(0 0 0 / .32); }',
    '  .ov-card-surface::before { content: none; }',
    '  .ov-card-surface { padding: calc(16px * var(--s)) calc(18px * var(--s)); }',

    '  .ov-clock { padding-top: calc(13px * var(--s)); text-shadow: 0 0 calc(4px * var(--s)) rgb(0 0 0 / .55), 0 calc(1px * var(--s)) calc(18px * var(--s)) rgb(0 0 0 / .6); }',
    '  .ov-clock-time { font-size: calc(76px * var(--s)); font-weight: 500; letter-spacing: -0.05em; line-height: 1; font-variant-numeric: normal; color: #fff; i { font-style: normal; margin: 0 .03em; position: relative; top: -.06em; } }',
    '  .ov-clock-date { margin-top: 0; font-size: calc(16px * var(--s)); font-weight: 600; letter-spacing: 0; text-transform: none; color: #fff; }',

    '  .pc-title, .gpu-title, .ag-title { flex: none; font-size: calc(14px * var(--s)); letter-spacing: 0; color: var(--ink); }',
    '  .spark { overflow: visible; margin: 0; polyline { stroke: var(--accent); stroke-width: 1.75; stroke-linejoin: round; } polygon { fill: var(--accent); fill-opacity: .13; } .now { display: inline; stroke: var(--accent); } }',
    '  .meter { background: var(--line); i { background: var(--accent); } }',

    '  .kpis { grid-template-columns: minmax(0, 1fr); gap: 0; }',
    '  .kpi { display: grid; grid-template-columns: minmax(0, 1fr) calc(68px * var(--s)) calc(101px * var(--s)); align-items: center; column-gap: calc(8px * var(--s)); padding: calc(9px * var(--s)) 0; border: 0; border-top: 1px solid var(--line); border-radius: 0; background: none; }',
    '  .kpi:first-child { border-top: 0; }',
    '  .lbl { grid-area: 1 / 1; font-size: calc(13px * var(--s)); letter-spacing: 0; text-transform: none; color: var(--ink); .dot { display: none; } }',
    '  .sub { grid-area: 2 / 1; margin: 0; font-size: calc(11px * var(--s)); color: var(--soft); }',
    '  .kpi :is(.spark, .meter) { grid-area: 1 / 2 / 3 / 3; margin: 0; } .kpi .spark { height: calc(26px * var(--s)); }',
    '  .val { grid-area: 1 / 3 / 3 / 4; margin: 0; text-align: right; font-size: calc(19px * var(--s)); letter-spacing: -.02em; color: var(--ink); small { letter-spacing: 0; margin-left: calc(2px * var(--s)); } }',
    '  :is(.disks, .procs) { margin-top: 0; padding: calc(9px * var(--s)) 0 0; border-color: var(--line); } .disks + .procs { margin-top: calc(9px * var(--s)); }',




    '  :is(#np, #npx, #npf) { --font: "Plus Jakarta Sans", "Segoe UI", sans-serif; --font-display: var(--font); --muted: var(--soft); --dim: var(--soft); }',
    '  #np { border-radius: 20px; height: 62px; .np-t { font-size: 14px; } .np-a { font-size: 12px; } .np-tm { font-size: 11.5px; opacity: 1; } .cv { border-radius: 12px; }',
    '    .np-line { left: 20px; right: 20px; background: var(--line); } .np-line > i { background: var(--accent); box-shadow: none; } .eq i { background: var(--accent); } }',
    '}'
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
    clockFace: '',
    clockColor: '',
    clockHours: '24',
    clockDate: true,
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
    showProfiles: false,
    profilesX: 0.03,
    profilesY: 0.42,
    profilesScale: 1.0,
    profiles: [],
    showGpu: false,
    gpuX: 0.58,
    gpuY: 0.19,
    gpuScale: 1.0,
    glassOpacity: 74,
    widgetScale: 100,
    widgetStyle: 'Obsidian Glass'
  };

  var hostEl = null;
  var shadow = null, musicSlot, music, ambient;
  var clockSlot = null, pcSlot = null, weatherSlot = null, agentsSlot = null, gpuSlot = null;
  var clockEl = null, faceEl = null, face = '', clockTimeEl = null, clockDateEl = null;
  var pcEl = null, pcSubEl = null, pcBodyEl = null;
  var weatherEl = null, wIconEl = null, wTempEl = null, wCondEl = null, wLocEl = null, wFeelsEl = null, wWindEl = null, wHumEl = null, wRangeEl = null, wHoursEl = null;
  var gpuEl = null, gpuSubEl = null, gpuBodyEl = null;
  var agentsEl = null, agPillEl = null, agBodyEl = null;
  var profilesSlot = null, profilesEl = null, pfBodyEl = null, pfDrawn = '', pfHover = null;
  var mounted = false, sizeObserver;
  var own = {}, overlayIdle = false;      // the widgets the user added, by key

  var pcHist = { cpu: [], net: [], gpu: [] };
  var lastPcData = null;
  var weatherData = null;
  var lastWeatherFetchKey = '';
  var weatherTimer = null, weatherRetry = 0, clockTimer = null, overlayPaused = false;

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
    return '<div class="meter" style="--c:' + c + ';--p:' + w + '"><i style="width:' + w + '%"></i></div>';
  }

  // Every reading names itself and its level (0-100), so a theme can turn it into its own instrument.
  function kpiOpen(key, pct, color) {
    return '<div class="kpi k-' + key + '" style="--c:' + color + ';--p:' + Math.round(Math.max(0, Math.min(100, pct || 0))) + '">';
  }

  // A round point in a stretched picture: a line without length, with round ends.
  function dot(at) {
    return '<path class="now" d="M' + at + 'h.01" fill="none" stroke-width="6" stroke-linecap="round" vector-effect="non-scaling-stroke"/>';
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
      dot(pts.split(' ').pop()) + '</svg>';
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

  function wrapCard(title, innerHtml) {
    return '<i class="ov-fr"><b></b><b></b><b></b></i><div class="ov-card-surface">' + winBarHtml(title) + innerHtml + '</div>';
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

  var german = false;
  function L(en, de) { return german ? de : en; }

  // Labels that are written once. Everything else asks for its language when it is drawn.
  function applyLanguage() {
    if (german === (ovCfg.language === 'de')) return;
    german = !german;
    agentsEl.querySelector('.ag-title').textContent = L('AI Agents', 'KI-Agenten');
    agentsEl.querySelector('.ag-sub').textContent = L('Live process monitor', 'Laufende Programmierhelfer');
    profilesEl.querySelector('.ag-title').textContent = L('Widget profiles', 'Widget-Profile');
    gpuEl.querySelector('.gpu-title').textContent = L('Graphics card', 'Grafikkarte');
    [L('Feels', 'Gefühlt'), 'Wind', L('Humidity', 'Feuchte')].forEach(function (t, i) {
      weatherEl.querySelectorAll('.w-stat span')[i].textContent = t;
    });
    if (!lastPcData) {
      pcSubEl.textContent = gpuSubEl.textContent = L('Waiting for readings...', 'Warte auf Werte...');
      agPillEl.textContent = L('Scanning...', 'Suche...');
      agBodyEl.firstChild.textContent = L('Scanning running agents...', 'Suche laufende Agenten...');
    }
    if (weatherData) renderWeather();
    else {
      wCondEl.textContent = L('Loading weather...', 'Wetter lädt...');
      wLocEl.textContent = L('Detecting location...', 'Ort wird gesucht...');
    }
    tickClock();
  }

  function ensureMounted() {
    if (mounted) return true;
    var root = document.documentElement || document.body;
    if (!root) return false;

    hideLegacyWallpaperHuds();

    hostEl = document.createElement('div');
    hostEl.id = 'arkuzo-global-overlay-host';
    hostEl.setAttribute('data-style', 'obsidian-glass');
    shadow = hostEl.attachShadow({ mode: 'open' });

    var st = document.createElement('style');
    st.textContent = OVERLAY_CSS + (window.arkuzoClock ? window.arkuzoClock.css : '');
    shadow.appendChild(st);
    registerWidgetFonts();
    if (window.arkuzoClock) window.arkuzoClock.fonts(widgetAssetUrl);
    var skin = document.createElement('link');
    skin.id = 'widget-skins';
    skin.rel = 'stylesheet';
    skin.href = widgetAssetUrl('themes.css');
    skin.onload = autoFitWidgets;
    shadow.appendChild(skin);

    // 1. Clock slot
    clockSlot = document.createElement('div');
    clockSlot.className = 'ov-slot';
    clockEl = document.createElement('div');
    clockEl.className = 'ov-clock ov-card';
    clockEl.innerHTML = wrapCard('Clock.exe', '<div class="ov-clock-time"><span>00</span><i>:</i><span>00</span></div><div class="ov-clock-date"></div>');
    clockTimeEl = clockEl.querySelector('.ov-clock-time');
    clockDateEl = clockEl.querySelector('.ov-clock-date');
    clockSlot.appendChild(clockEl);
    faceEl = document.createElement('div');
    shadow.appendChild(clockSlot);

    // 2. PC Statistics slot
    pcSlot = document.createElement('div');
    pcSlot.className = 'ov-slot';
    pcEl = document.createElement('div');
    pcEl.className = 'ov-card ov-pc';
    pcEl.innerHTML = wrapCard('System.exe',
      '<div class="pc-head">' +
        '<div class="pc-title-wrap"><div class="pc-title">System</div><div class="pc-sub">Waiting for telemetry...</div></div>' +
      '</div>' +
      '<div class="pc-body"></div>'
    );
    pcSubEl = pcEl.querySelector('.pc-sub');
    pcBodyEl = pcEl.querySelector('.pc-body');
    pcSlot.appendChild(pcEl);
    shadow.appendChild(pcSlot);

    // 3. Weather slot
    weatherSlot = document.createElement('div');
    weatherSlot.className = 'ov-slot';
    weatherEl = document.createElement('div');
    weatherEl.className = 'ov-card ov-weather';
    weatherEl.innerHTML = wrapCard('Weather.exe',
      '<div class="w-top">' +
        '<div class="w-icon"></div>' +
        '<div><div class="w-temp">--°</div><div class="w-cond">Loading weather...</div><div class="w-loc">Detecting location...</div></div>' +
        '<div class="w-side">' +
          '<div class="w-range" hidden><b></b><span></span></div>' +
          '<div class="w-stats">' +
            '<div class="w-stat"><span>Feels</span><b>--°</b></div>' +
            '<div class="w-stat"><span>Wind</span><b>-- km/h</b></div>' +
            '<div class="w-stat"><span>Humidity</span><b>--%</b></div>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="w-hours" hidden></div>'
    );
    wIconEl = weatherEl.querySelector('.w-icon');
    wTempEl = weatherEl.querySelector('.w-temp');
    wCondEl = weatherEl.querySelector('.w-cond');
    wLocEl = weatherEl.querySelector('.w-loc');
    var wStatVals = weatherEl.querySelectorAll('.w-stat b');
    wFeelsEl = wStatVals[0];
    wWindEl = wStatVals[1];
    wHumEl = wStatVals[2];
    wRangeEl = weatherEl.querySelector('.w-range');
    wHoursEl = weatherEl.querySelector('.w-hours');
    weatherSlot.appendChild(weatherEl);
    shadow.appendChild(weatherSlot);

    // 4. AI Agents slot (disabled by default)
    agentsSlot = document.createElement('div');
    agentsSlot.className = 'ov-slot';
    agentsEl = document.createElement('div');
    agentsEl.className = 'ov-card ov-agents';
    agentsEl.innerHTML = wrapCard('Agents.exe',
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

    // 5. Graphics card slot
    gpuSlot = document.createElement('div');
    gpuSlot.className = 'ov-slot';
    gpuEl = document.createElement('div');
    gpuEl.className = 'ov-card ov-gpu';
    gpuEl.innerHTML = wrapCard('Graphics.exe',
      '<div class="gpu-head"><div class="gpu-title">Graphics card</div><div class="gpu-sub">Waiting for readings...</div></div>' +
      '<div class="gpu-body"></div>'
    );
    gpuSubEl = gpuEl.querySelector('.gpu-sub');
    gpuBodyEl = gpuEl.querySelector('.gpu-body');
    gpuSlot.appendChild(gpuEl);
    shadow.appendChild(gpuSlot);

    musicSlot = document.createElement('div');
    musicSlot.className = 'ov-slot';
    shadow.appendChild(musicSlot);

    profilesSlot = document.createElement('div');
    profilesSlot.className = 'ov-slot';
    profilesEl = document.createElement('div');
    profilesEl.className = 'ov-card ov-agents ov-profiles';
    profilesEl.innerHTML = wrapCard('Profiles.exe', '<div class="ag-head"><div class="ag-title">Widget profiles</div></div><div class="ag-body"></div>');
    pfBodyEl = profilesEl.querySelector('.ag-body');
    profilesSlot.appendChild(profilesEl);
    shadow.appendChild(profilesSlot);
    root.appendChild(hostEl);
    // Refit after metadata, clock/date or telemetry changes the actual footprint.
    // Observe dimensions only. Moving a slot must never trigger another layout.
    sizeObserver = new ResizeObserver(autoFitWidgets);
    [clockSlot,pcSlot,weatherSlot,agentsSlot,gpuSlot,musicSlot,profilesSlot].forEach(function (slot) {
      sizeObserver.observe(slot);
    });
    mounted = true;
    applyLayout();
    return true;
  }

  var lastTimeStr = '', lastDateStr = '', lastFace = '';
  function tickClock() {
    if (!mounted || !ovCfg.showClock) return;
    var d = new Date();
    var hour = ovCfg.clockHours === '12' ? String(d.getHours() % 12 || 12) : String(d.getHours()).padStart(2, '0');
    var t = hour + ':' + String(d.getMinutes()).padStart(2, '0');
    var ds = ovCfg.clockDate === false ? '' : d.toLocaleDateString(german ? 'de' : /^en/.test(navigator.language) ? undefined : 'en', { weekday: 'long', month: 'short', day: 'numeric' });
    if (face) {
      var now = [face, d.getHours(), t, ds, ovCfg.clockColor, german].join('|');
      if (now !== lastFace) window.arkuzoClock.draw(faceEl, face, d, hour, ds, { color: ovCfg.clockColor, german: german });
      lastFace = now;
      refit(clockSlot, now);
      return;
    }
    if (t !== lastTimeStr) {
      lastTimeStr = t;
      clockTimeEl.innerHTML = '<span>' + hour + '</span><i>:</i><span>' + t.split(':')[1] + '</span>';
    }
    if (ds !== lastDateStr) {
      lastDateStr = ds;
      clockDateEl.textContent = ds;
    }
    refit(clockSlot, t + ds);
  }

  function clampNum(v, lo, hi, fallback) {
    var n = Number(v);
    if (!isFinite(n)) return fallback;
    return Math.max(lo, Math.min(hi, n));
  }

  // ---------- a widget in a shape of its own ----------
  // <key>W and <key>H are the width and height of its box, measured in its usual width. 0: as large as its content.
  var OWN_WIDTH = { clock: 240, pc: 316, weather: 274, gpu: 274, agents: 298, profiles: 240, music: 420 };
  var SHAPES = ['wide', 'xwide', 'thin', 'row', 'tower', 'card', 'poster'];
  function bareClock(slot) { return slot === clockSlot && (hostEl.dataset.style === 'obsidian-glass' || slot.firstElementChild === faceEl); }

  function ownWidth(slot, key) {
    if (bareClock(slot) || hostEl.dataset.style === 'obsidian-glass') return OWN_WIDTH[key];
    var item = slot.firstElementChild;
    return item && parseFloat(getComputedStyle(item).getPropertyValue(slot === musicSlot ? '--bw' : '--w')) || OWN_WIDTH[key];
  }

  // The arrangement and the size of the letters that fill a box of w x h best. Reads the layout a few times, so only when something changed.
  function fitShape(slot, w, h, own, scale) {
    var id = [w, h, own, scale, hostEl.dataset.style, face].join();
    if (slot.__shape === id && slot.__shapeH === slot.offsetHeight) return;
    var card = slot.querySelector('.ov-card-surface'), pads = 0;
    function set(shape, q) {
      SHAPES.forEach(function (name) { slot.classList.toggle(name, name === shape); });
      slot.style.setProperty('--s', String(slot.__appliedScale = scale * q));
      slot.style.setProperty('--bx', w / q);
      slot.style.setProperty('--by', h / q);
    }
    slot.classList.add('sized', 'measure');
    var best = { q: 0, shape: '' };
    function offer(shape, q) { if (q > best.q * 1.06) best = { q: q, shape: shape }; }
    if (slot === musicSlot) {
      var bar = own * (parseFloat(getComputedStyle(slot.firstElementChild).getPropertyValue('--bh')) || 58) / (hostEl.dataset.style === 'obsidian-glass' ? 420 : own);
      // Title, artist, song line and buttons need 104 px, a cover on top of them 130 more.
      set(h / w > .8 ? 'poster' : 'card', 1);
      var pad = getComputedStyle(slot.firstElementChild), sides = parseFloat(pad.paddingLeft) * 2, ends = parseFloat(pad.paddingTop) + parseFloat(pad.paddingBottom);
      if (h / w > .8) offer('poster', Math.min(w / (sides + 180), h / (ends + 248)));
      else if (h / w > .27) offer('card', Math.min(w / (sides + 300), h / (ends + 108)));
      else offer('', Math.min(h / bar, w / (own * .62)));
    } else if (bareClock(slot)) {
      ['', 'row', 'tower'].forEach(function (shape) {
        set(shape, 1);
        offer(shape, Math.min(8, w * scale / slot.offsetWidth, h * scale / slot.offsetHeight));
      });
    } else {
      var fits = function (shape, q) {
        set(shape, q);
        return slot.offsetHeight <= h * scale + 1 && card.scrollWidth <= card.clientWidth + 1;
      };
      set('', 1);
      // What the frame takes is not there for the text.
      var edge = getComputedStyle(card);
      pads = (parseFloat(edge.paddingLeft) + parseFloat(edge.paddingRight)) / (hostEl.dataset.style === 'obsidian-glass' ? scale : 1);
      [['', .85], ['thin', .58], ['wide', 1.45], ['xwide', /gothic|aero|y2k/.test(hostEl.dataset.style) ? 1.7 : 2.3]].forEach(function (s) {
        if (slot === clockSlot && s[0] || s[0] === 'thin' && w > h * 1.1) return;
        var lo = 0, hi = Math.min(2.4, Math.max(1.15, w / own), w / (pads + (own - pads) * (slot === agentsSlot && s[1] === 1.45 ? 1.8 : s[1])));
        if (hi <= best.q) return;
        if (fits(s[0], hi)) lo = hi;
        else for (var i = 0; i < 6; i++) { var q = (lo + hi) / 2; if (fits(s[0], q)) lo = q; else hi = q; }
        offer(s[0], lo);
      });
    }
    set(best.shape, Math.max(.5, best.q));   // letters stay readable: a box too small for that grows downwards
    slot.classList.remove('measure');
    slot.__shape = id;
    slot.__shapeH = slot.offsetHeight;
  }

  function unshape(slot) {
    if (!slot.__shape) return;
    slot.classList.remove.apply(slot.classList, SHAPES.concat('sized'));
    slot.style.removeProperty('--bx');
    slot.style.removeProperty('--by');
    slot.__shape = '';
  }

  function positionSlot(slot, key, baseScale, vw, vh) {
    if (slot.hidden) return;
    var normX = ovCfg[key + 'X'], normY = ovCfg[key + 'Y'];
    var pad = Math.min(24, Math.floor(Math.min(vw, vh) * .045));
    var desiredScale = baseScale * clampNum(ovCfg[key + 'Scale'], 0.55, 1.80, 1.0);
    var own = ownWidth(slot, key), boxW = clampNum(ovCfg[key + 'W'], 0, 6, 0) * own, boxH = clampNum(ovCfg[key + 'H'], 0, 6, 0) * own;
    var sized = boxW > 0 && boxH > 0 && !!slot.firstElementChild;
    if (sized) {
      desiredScale = Math.min(desiredScale, (vw - 2*pad) / boxW, (vh - 2*pad) / boxH);
      fitShape(slot, boxW, boxH, own, desiredScale);
    } else unshape(slot);
    // Intrinsic width stays independent of the slot's current position. Measure
    // including frame, plushes and bezel, then shrink to fit the smaller axis.
    var item = slot.firstElementChild;
    var naturalW = item ? item.offsetWidth : 1;
    var naturalH = item ? item.offsetHeight : 1;
    if (slot !== musicSlot && (hostEl.dataset.style === 'obsidian-glass' || item === faceEl)) {
      // The base stylesheet and the clock styles size each part with --s instead of CSS zoom.
      naturalW /= slot.__appliedScale || 1;
      naturalH /= slot.__appliedScale || 1;
    }
    if (slot === musicSlot && hostEl.dataset.style === 'kawaii-pastel') naturalH += 18;
    var fitScale = Math.min(desiredScale, (vh - 2*pad)/Math.max(1,naturalH),
                            (vw - 2*pad)/Math.max(1,naturalW));
    for (var pass = 0; pass < (sized ? 0 : 3); pass++) {
      if (slot.__appliedScale !== fitScale) {
        slot.style.setProperty('--s', String(fitScale));
        slot.__appliedScale = fitScale;
      }
      var scaledW = slot.offsetWidth, scaledH = slot.offsetHeight;
      var ratio = Math.min(1,(vh-2*pad)/Math.max(1,scaledH),(vw-2*pad)/Math.max(1,scaledW));
      if (ratio > .995) break;     // the margin takes up a rounded pixel
      fitScale *= ratio * .99;
    }
    if (sized) { scaledW = slot.offsetWidth; scaledH = slot.offsetHeight; }
    slot.__unit = own * (sized ? desiredScale : fitScale);
    moveSlot(slot, clampNum(normX, 0, 1, 0.03), clampNum(normY, 0, 1, 0.04), scaledW, scaledH, vw, vh, pad);
  }

  function moveSlot(slot, x, y, scaledW, scaledH, vw, vh, pad) {
    var px = Math.round(Math.max(pad, Math.min(Math.max(pad, vw - scaledW - pad), Math.round(x * vw))));
    var py = Math.round(Math.max(pad, Math.min(Math.max(pad, vh - scaledH - pad), Math.round(y * vh))));

    // Keep the factory right-hand stack intact for taller styles. Explicit
    // coordinates from Adjust Mode always take precedence.
    if (slot === pcSlot && !clockSlot.hidden && x === .80 && y === .19 &&
        ovCfg.clockX === .82 && ovCfg.clockY === .04) {
      var under = clockSlot.offsetTop + clockSlot.offsetHeight + 12;
      if (under + scaledH + pad <= vh) py = Math.max(py, under);
      else if (clockSlot.offsetLeft >= scaledW + pad + 12) px = clockSlot.offsetLeft - scaledW - 12;
    }
    if (slot.__appliedLeft !== px) {
      slot.style.left = px + 'px';
      slot.__appliedLeft = px;
    }
    if (slot.__appliedTop !== py) {
      slot.style.top = py + 'px';
      slot.__appliedTop = py;
    }
  }

  // ---------- widgets the user added ----------
  // Each one is a page in a sandboxed frame (src/OwnWidgets.cs). It only gets what is sent to it here.
  function tell(w, data) { if (w.ready) w.frame.contentWindow.postMessage(data, '*'); }
  function tellAll(data) { for (var key in own) tell(own[key], data); }

  // What the user changed about one widget: LookOptions in src/OwnWidgets.cs.
  var OWN_FONTS = { Jakarta: '"Plus Jakarta Sans"', Grotesk: '"Arkuzo Grotesk"', Chrome: '"Arkuzo Chrome"', Fraktur: '"Arkuzo Fraktur"', 'Segoe UI': '"Segoe UI"', Georgia: 'Georgia', Consolas: 'Consolas' };
  function hexColor(value) { return /^#[0-9a-f]{6}$/i.test(value) ? value : ''; }
  function hasCard(def) {
    var card = ovCfg[def.key + 'Card'];
    return card === 'With card' || (card !== 'Without card' && def.frame);
  }

  function sendLook(w) {
    var s = getComputedStyle(w.slot.querySelector('.ov-card-surface') || w.slot), at = getComputedStyle(hostEl), slug = hostEl.dataset.style;
    var look = { style: slug, text: s.color, muted: at.getPropertyValue('--soft').trim() || 'rgba(218,230,248,.72)',
      accent: at.getPropertyValue('--accent').trim() || '#7dd3fc', font: s.fontFamily, language: german ? 'de' : 'en' };
    var key = w.def.key, own = OWN_FONTS[ovCfg[key + 'Font']], text = hexColor(ovCfg[key + 'Text']);
    if (own) look.font = own + ',' + s.fontFamily;
    if (ovCfg[key + 'Colors']) {
      look.accent = hexColor(ovCfg[key + 'Accent']) || look.accent;
      if (text) { look.text = text; look.muted = text + 'b8'; }
    }
    var json = JSON.stringify(look);
    if (!w.ready || w.look === json) return;
    w.look = json;
    tell(w, { type: 'look', look: look });
  }

  function greet(w) {
    var values = {};
    for (var id in w.def.values) values[id] = { value: w.def.values[id] };
    w.ready = true;
    w.frame.dataset.ready = '';      // a screenshot for an AI waits for it
    w.look = '';
    sendLook(w);
    tell(w, { type: 'saved', json: w.def.saved || '' });
    tell(w, { type: 'options', data: values });
    tell(w, { type: 'access', apps: w.def.apps, dates: w.def.dates });
    if (w.def.pc && lastPcData) tell(w, { type: 'pc', data: lastPcData });
    tell(w, { type: 'idle', idle: overlayIdle });
    tell(w, { type: 'pause', paused: overlayPaused });
  }

  window.addEventListener('message', function (e) {
    if (!e.data || !/^ownWidget(Ready|Save|Open|Edit)$/.test(e.data.type)) return;
    for (var key in own) {
      if (e.source !== own[key].frame.contentWindow) continue;
      if (e.data.type === 'ownWidgetReady') { greet(own[key]); continue; }
      if (e.data.type === 'ownWidgetOpen' || e.data.type === 'ownWidgetEdit') {
        window.chrome.webview.postMessage({ type: e.data.type, key: key, id: e.data.id, field: e.data.field });
        continue;
      }
      own[key].def.saved = String(e.data.json);       // for the next time its page loads
      window.chrome.webview.postMessage({ type: 'ownWidgetSave', key: key, json: own[key].def.saved });
    }
  });

  function syncOwn(list) {
    var gone = Object.assign({}, own);
    list.forEach(function (def) {
      var w = own[def.key], framed = hasCard(def), shape = [def.url, framed, def.name, def.interactive].join('|');
      delete gone[def.key];
      if (w && w.shape === shape) {
        for (var id in def.values) if (JSON.stringify(def.values[id]) !== JSON.stringify(w.def.values[id])) tell(w, { type: 'option', id: id, value: def.values[id] });
        if (def.saved === undefined) def.saved = w.def.saved;
        if (JSON.stringify([def.apps, def.dates]) !== JSON.stringify([w.def.apps, w.def.dates])) tell(w, { type: 'access', apps: def.apps, dates: def.dates });
        w.def = def;
        return;
      }
      if (w) dropOwn(w);
      w = own[def.key] = { def: def, shape: shape, slot: document.createElement('div'), frame: document.createElement('iframe') };
      w.slot.className = 'ov-slot sized ov-ownslot';
      var card = document.createElement('div');
      card.className = (framed ? 'ov-card ov-agents ov-own' : 'ov-own bare') + (def.interactive ? ' clicks' : '');
      if (framed) card.innerHTML = wrapCard(def.name + '.exe', '<div class="own-body"></div>');
      w.frame.title = def.name;
      w.frame.tabIndex = -1;
      w.frame.src = def.url;
      (card.querySelector('.own-body') || card).appendChild(w.frame);
      w.slot.appendChild(card);
      shadow.appendChild(w.slot);
      sizeObserver.observe(w.slot);
    });
    for (var key in gone) { dropOwn(gone[key]); delete own[key]; }
  }

  function dropOwn(w) {
    sizeObserver.unobserve(w.slot);
    w.slot.remove();
  }

  function placeOwn(w, key, baseScale, vw, vh) {
    var pad = Math.min(24, Math.floor(Math.min(vw, vh) * .045)), unit = w.def.width, slot = w.slot;
    var bw = (clampNum(ovCfg[key + 'W'], 0, 6, 0) || 1) * unit, bh = clampNum(ovCfg[key + 'H'], 0, 6, 0) * unit || w.def.height;
    var scale = Math.min(baseScale * clampNum(ovCfg[key + 'Scale'], 0.55, 1.80, 1.0), (vw - 2 * pad) / bw, (vh - 2 * pad) / bh);
    slot.style.setProperty('--s', String(scale));
    slot.style.setProperty('--bx', bw);
    slot.style.setProperty('--by', bh);
    slot.__unit = unit * scale;
    slot.firstChild.style.opacity = clampNum(ovCfg[key + 'Opacity'], 20, 100, 100) / 100;
    moveSlot(slot, clampNum(ovCfg[key + 'X'], 0, 1, 0.4), clampNum(ovCfg[key + 'Y'], 0, 1, 0.4), slot.offsetWidth, slot.offsetHeight, vw, vh, pad);
    sendLook(w);
  }

  function resolveStyleSlug(name) {
    if (!name) return 'obsidian-glass';
    if (STYLE_SLUGS[name]) return STYLE_SLUGS[name];
    var lower = String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return lower || 'obsidian-glass';
  }

  function applyLayout() {
    if (!ensureMounted()) return;
    applyLanguage();
    hideLegacyWallpaperHuds();

    var glassNum = Number(ovCfg.glassOpacity) || 74;
    var alpha = Math.max(0.18, Math.min(1, glassNum / 100)).toFixed(2);
    var slug = resolveStyleSlug(ovCfg.widgetStyle);
    hostEl.style.setProperty('--glass-a', alpha);
    // Obsidian is the original base sheet, including the bare clock and player.
    // Keep the decorative themes out of its cascade altogether.
    var original = slug === 'obsidian-glass';
    var skin = shadow.getElementById('widget-skins');
    var media = original ? 'not all' : 'all';
    if (skin.media !== media) skin.media = media;
    clockEl.classList.toggle('ov-card', !original);
    hostEl.setAttribute('data-style', slug);
    if (original && window.createAmbient) (ambient = ambient || window.createAmbient(hostEl))(ovCfg.picture || '');

    clockSlot.hidden = !ovCfg.showClock;
    pcSlot.hidden = !ovCfg.showPc;
    weatherSlot.hidden = !ovCfg.showWeather;
    if (ovCfg.showMusic && !music && window.createGalaxyMusic) music = window.createGalaxyMusic(shadow, musicSlot, applyLayout);
    if (music) music.configure(ovCfg);
    musicSlot.hidden = !ovCfg.showMusic || !music || music.resting();
    agentsSlot.hidden = !ovCfg.showAgents;
    gpuSlot.hidden = !ovCfg.showGpu;
    profilesSlot.hidden = !ovCfg.showProfiles;
    renderProfiles();
    syncOwn(Array.isArray(ovCfg.own) ? ovCfg.own : []);

    var cx = clampNum(ovCfg.clockX, 0, 1, 0.82);
    clockEl.style.textAlign = faceEl.dataset.align = cx > 0.58 ? 'right' : (cx > 0.36 ? 'center' : 'left');
    clockTimeEl.style.color = clockDateEl.style.color = /^#[0-9a-f]{6}$/i.test(ovCfg.clockColor) ? ovCfg.clockColor : '';
    // A clock style of its own stands free on the wallpaper, without the frame of the look.
    face = window.arkuzoClock && window.arkuzoClock.slug(ovCfg.clockFace) || '';
    var shown = face ? faceEl : clockEl;
    if (clockSlot.firstElementChild !== shown) clockSlot.replaceChildren(shown);
    tickClock();

    [clockSlot, pcSlot, weatherSlot, agentsSlot, gpuSlot, musicSlot, profilesSlot].forEach(function (slot) { if (slot.__shape) slot.__shape = '?'; });
    autoFitWidgets();
  }

  // What a widget shows has changed so much that its box may suit another arrangement.
  function refit(slot, content) {
    if (!slot.__shape || slot.__content === content) return;
    slot.__content = content;
    slot.__shape = '?';
    autoFitWidgets();
  }

  function autoFitWidgets() {
    if (!mounted) return;
    var vw = window.innerWidth || 1920;
    var vh = window.innerHeight || 1080;
    var userScale = Math.max(0.75, Math.min(1.25, (Number(ovCfg.widgetScale) || 100) / 100));
    var baseScale = Math.min(1.12, Math.max(0.76, vh / 1080)) * userScale;

    positionSlot(clockSlot, 'clock', baseScale, vw, vh);
    positionSlot(pcSlot, 'pc', baseScale, vw, vh);
    positionSlot(weatherSlot, 'weather', baseScale, vw, vh);
    positionSlot(gpuSlot, 'gpu', baseScale, vw, vh);
    positionSlot(profilesSlot, 'profiles', baseScale, vw, vh);
    positionSlot(agentsSlot, 'agents', baseScale, vw, vh);

    positionSlot(musicSlot, 'music', baseScale, vw, vh);
    if (music) music.place();
    for (var key in own) placeOwn(own[key], key, baseScale, vw, vh);
    reportWidgetBounds();
  }

  var lastBoundsJson = '';
  function reportWidgetBounds(force) {
    if (!mounted || !window.chrome || !window.chrome.webview) return;
    try {
      var res = {};
      var map = { clock: clockSlot, pc: pcSlot, weather: weatherSlot, agents: agentsSlot, gpu: gpuSlot, music: musicSlot, profiles: profilesSlot };
      for (var key in own) map[key] = own[key].slot;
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
            h: Math.round(rc.height),
            unit: el.__unit || 0          // the usual width at this size: what <key>W and <key>H count in
          };
          if (own[k] && own[k].def.interactive) {
            var pg = own[k].frame.getBoundingClientRect();
            res[k].page = [Math.round(pg.left), Math.round(pg.top), Math.round(pg.width), Math.round(pg.height)];      // where it takes the mouse
          }
        }
      }
      var dpr = (window.arkuzo && window.arkuzo.pixelRatio ? window.arkuzo.pixelRatio() : window.devicePixelRatio) || 1;
      var nextJson = dpr + JSON.stringify(res);
      if (!force && nextJson === lastBoundsJson) return;
      lastBoundsJson = nextJson;
      window.chrome.webview.postMessage({ type: 'widgetBounds', bounds: res, dpr: dpr });
    } catch (e) {}
  }

  window.addEventListener('resize', autoFitWidgets);

  function renderProfiles() {
    if (!ovCfg.showProfiles) return;
    var list = Array.isArray(ovCfg.profiles) ? ovCfg.profiles : [], drawn = JSON.stringify([german, list]);
    if (drawn === pfDrawn) return;
    pfDrawn = drawn;
    pfHover = null;
    pfBodyEl.innerHTML = list.map(function (p) {
      return '<div class="pf-row' + (p.current ? ' current' : '') + '"><span>' + esc(p.name) + '</span></div>';
    }).join('') || '<div class="ag-empty">' + L('Save a profile in Arkuzo first', 'Speichere zuerst ein Profil in Arkuzo') + '</div>';
  }

  // The desktop takes the mouse, so the host says where it is. x and y are screen pixels of this display.
  function profilePointer(m) {
    if (!mounted || !ovCfg.showProfiles) return;
    var dpr = window.arkuzo && window.arkuzo.pixelRatio ? window.arkuzo.pixelRatio() : window.devicePixelRatio;
    var at = shadow.elementFromPoint(m.x / dpr, m.y / dpr), row = at && at.closest('.pf-row');
    if (pfHover !== row) {
      if (pfHover) pfHover.classList.remove('hover');
      if (row) row.classList.add('hover');
      pfHover = row;
    }
    if (!m.click || !row) return;
    var p = ovCfg.profiles[Array.prototype.indexOf.call(pfBodyEl.children, row)];
    if (p) window.chrome.webview.postMessage({ type: 'useProfile', name: p.name });
  }

  var lastAgentsH = -1;
  function renderAgents(agents) {
    if (!mounted || !ovCfg.showAgents) return;
    var list = Array.isArray(agents) ? agents : [];
    var workingCount = 0;
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].status === 'Working') workingCount++;
    }
    if (!list.length) {
      agPillEl.textContent = L('Idle', 'Ruhe');
      agBodyEl.innerHTML = '<div class="ag-empty">' + L('No active AI agents detected', 'Gerade läuft kein KI-Agent') + '</div>';
      var emptyH = agentsSlot.offsetHeight || 0;
      if (lastAgentsH < 0 || Math.abs(emptyH - lastAgentsH) > 2) {
        lastAgentsH = emptyH;
        autoFitWidgets();
      }
      return;
    }

    agPillEl.textContent = workingCount > 0 ? (workingCount + L(' working', ' arbeiten')) : (list.length + L(' active', ' aktiv'));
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
            '<div class="ag-name">' + '<em>' + esc(ag.name || ag.key) + '</em>' + subHtml + '</div>' +
            '<div class="ag-status">' + (isWork ? L('Working', 'Arbeitet') : L('Running', 'Läuft')) + L(' · up ', ' · seit ') + uptime(ag.uptime || 0) + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="ag-right">' +
          '<div class="ag-cpu">' + Number(ag.cpu || 0).toFixed(1) + '%</div>' +
          '<div class="ag-mem">' + Math.round(ag.mem || 0) + ' MB</div>' +
        '</div>' +
      '</div>';
    }
    agBodyEl.innerHTML = html;
    refit(agentsSlot, String(list.length));
    var agH = agentsSlot.offsetHeight || 0;
    if (lastAgentsH < 0 || Math.abs(agH - lastAgentsH) > 2) {
      lastAgentsH = agH;
      autoFitWidgets();
    }
  }

  function stat(label, value) {
    return '<div class="w-stat"><span>' + label + '</span><b>' + value + '</b></div>';
  }

  // Cards differ in what they report. A sensor that is missing gets no empty box.
  function renderGpu(g) {
    if (!mounted || !ovCfg.showGpu) return;
    if (!g) {
      gpuSubEl.textContent = L('No readings from this graphics card', 'Diese Grafikkarte meldet keine Werte');
      gpuBodyEl.innerHTML = '';
      return;
    }
    gpuSubEl.textContent = String(g.name || '').replace(/^(NVIDIA|AMD|Intel(\(R\))?) (GeForce |Radeon |Graphics )?/, '') || g.name;
    var load = Math.max(0, Math.min(100, g.load || 0));
    var h = '<div class="gpu-main" style="--p:' + Math.round(load) + ';--c:#34d399">' +
      '<div class="gpu-dial"><i></i><b>' + Math.round(load) + '</b><small>%</small></div>' + sparkHtml('gpu', '#34d399', 100) + '</div>';
    if (g.memTotal > 0) {
      h += '<div class="gpu-mem"><span>' + L('Memory', 'Speicher') + '</span><b>' + ((g.memUsed || 0) / 1024).toFixed(1) + '<small> / ' + Math.round(g.memTotal / 1024) + ' GB</small></b>' +
        meterHtml((g.memUsed || 0) / g.memTotal * 100, '#a78bfa') + '</div>';
    }
    var s = '';
    if (g.temp) s += stat(L('Heat', 'Temp.'), fmtTemp(g.temp));
    if (g.fan) s += stat(L('Fan', 'Lüfter'), Math.round(g.fan) + '<small> rpm</small>');
    if (g.power) s += stat(L('Power', 'Leistung'), Math.round(g.power) + '%');
    if (g.clock && !(g.temp && g.fan && g.power)) s += stat(L('Clock', 'Takt'), Math.round(g.clock) + '<small> MHz</small>');
    if (s) h += '<div class="w-stats gpu-stats">' + s + '</div>';
    gpuBodyEl.innerHTML = h;
    refit(gpuSlot, h.split('w-stat"').length + '|' + !!g.memTotal);
  }

  var lastPcH = -1;
  function renderPc(pc, layoutOnly) {
    lastPcData = pc;
    if (!ensureMounted() || !pc) return;
    if (!layoutOnly) {
      for (var key in own) if (own[key].def.pc) tell(own[key], { type: 'pc', data: pc });
      pcHist.cpu.push(pc.cpu || 0);
      pcHist.net.push(pc.down || 0);
      if (pcHist.cpu.length > 50) pcHist.cpu.shift();
      if (pcHist.net.length > 50) pcHist.net.shift();
      pcHist.gpu.push((pc.gpu && pc.gpu.load) || 0);
      if (pcHist.gpu.length > 50) pcHist.gpu.shift();
    }
    renderGpu(pc.gpu);
    if (!ovCfg.showPc) {
      if (ovCfg.showAgents) renderAgents(pc.agents);
      return;
    }

    var g = pc.gpu;
    var memPct = pc.memTotal ? (pc.memUsed / pc.memTotal) * 100 : 0;

    pcSubEl.textContent = L('Running for ', 'Läuft seit ') + uptime(pc.uptime || 0);

    var h = '<div class="kpis">';
    h += kpiOpen('cpu', pc.cpu, '#38bdf8') + '<div class="lbl"><i class="dot"></i>CPU</div>' +
      '<div class="val">' + Math.round(pc.cpu || 0) + '<small>%</small></div>' +
      '<div class="sub">' + esc(String(pc.cpuName || '').replace(/\((R|TM)\)|\d+th Gen |(Intel|AMD|Core|Processor|CPU)\b ?|\d+-Core.*|@.*/g, '').trim()) + '</div>' +
      sparkHtml('cpu', '#38bdf8', 100) + '</div>';

    h += kpiOpen('ram', memPct, '#a78bfa') + '<div class="lbl"><i class="dot"></i>RAM</div>' +
      '<div class="val">' + (pc.memUsed || 0).toFixed(1) + '<small>/' + (pc.memTotal || 0).toFixed(0) + ' GB</small></div>' +
      '<div class="sub">' + Math.round(memPct) + '% ' + L('used', 'belegt') + '</div>' +
      meterHtml(memPct, '#a78bfa') + '</div>';

    if (g) {
      h += kpiOpen('gpu', g.load, '#34d399') + '<div class="lbl"><i class="dot"></i>GPU</div>' +
        '<div class="val">' + (isFinite(g.load) ? Math.round(g.load) : 0) + '<small>%</small></div>' +
        '<div class="sub">' + (g.temp ? Math.round(g.temp) + '°C · ' : '') + ((g.memUsed || 0) / 1024).toFixed(1) + 'G</div>' +
        (hostEl.dataset.style === 'obsidian-glass' ? sparkHtml('gpu', '#34d399', 100) : meterHtml(g.load || 0, '#34d399')) + '</div>';
    } else {
      h += kpiOpen('gpu', 0, '#34d399') + '<div class="lbl"><i class="dot"></i>GPU</div>' +
        '<div class="val">--</div><div class="sub">' + L('No readings', 'Keine Werte') + '</div></div>';
    }

    var netMax = Math.max(65536, Math.max.apply(null, pcHist.net.length ? pcHist.net : [65536]));
    h += kpiOpen('net', (pc.down || 0) / netMax * 100, '#fbbf24') + '<div class="lbl"><i class="dot"></i>' + L('Net', 'Netz') + '</div>' +
      '<div class="val">' + bytes(pc.down || 0).replace(' ', '<small> ') + '</small></div>' +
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
          '<span>' + Math.round(d.free || 0) + ' GB ' + L('free', 'frei') + '</span></div>';
      }
      h += '</div>';
    }

    if (ovCfg.showProcesses && pc.top && pc.top.length) {
      h += '<div class="procs"><div class="procs-hdr">' + L('Top Processes', 'Aktivste Programme') + '</div>';
      for (var p = 0; p < Math.min(4, pc.top.length); p++) {
        var pr = pc.top[p];
        h += '<div class="proc-row"><span class="proc-name">' + esc(pr.name) + '</span>' +
          '<span>' + (pr.pct || 0).toFixed(1) + '%</span>' +
          '<span class="proc-mem">' + Math.round(pr.mem || 0) + ' MB</span></div>';
      }
      h += '</div>';
    }

    pcBodyEl.innerHTML = h;
    refit(pcSlot, pcBodyEl.querySelectorAll('.disk-row, .proc-row').length + '|' + !!g);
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
  var W_CACHE_KEY = 'arkuzo_overlay_weather_v2';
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
    if (code === 0) return { label: L('Clear Sky', 'Klarer Himmel'), icon: isDay ? 'clear-day' : 'clear-night' };
    if (code === 1 || code === 2) return { label: L('Partly Cloudy', 'Teils bewölkt'), icon: isDay ? 'partly-cloudy' : 'clear-night' };
    if (code === 3) return { label: L('Overcast', 'Bedeckt'), icon: 'cloudy' };
    if (code === 45 || code === 48) return { label: L('Misty Fog', 'Nebel'), icon: 'fog' };
    if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return { label: L('Rain', 'Regen'), icon: 'rain' };
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return { label: L('Snow', 'Schnee'), icon: 'snow' };
    if (code >= 95) return { label: L('Thunderstorm', 'Gewitter'), icon: 'storm' };
    return { label: L('Cloudy', 'Bewölkt'), icon: 'cloudy' };
  }

  function fmtTemp(c) {
    if (c == null || !isFinite(c)) return '--°';
    var isF = String(ovCfg.weatherUnits || '').indexOf('Fahrenheit') >= 0;
    return isF ? Math.round(c * 9 / 5 + 32) + '°F' : Math.round(c) + '°C';
  }

  function deg(c) { return fmtTemp(c).replace(/[CF]$/, ''); }

  // Every second hour of the next ten.
  function renderHours(hours) {
    var next = hours.filter(function (h, i) { return i % 2 === 1; }).slice(0, 5);
    wHoursEl.hidden = !next.length;
    var temps = next.map(function (h) { return h.tempC; });
    var low = Math.min.apply(null, temps), span = Math.max(4, Math.max.apply(null, temps) - low);
    function level(h) { return ((h.tempC - low) / span).toFixed(2); }
    var line = next.map(function (h, i) { return (10 + i * 20) + ',' + (20 - level(h) * 20).toFixed(1); });
    wHoursEl.innerHTML = '<svg class="w-curve" viewBox="0 0 100 20" preserveAspectRatio="none"><polyline vector-effect="non-scaling-stroke" points="' + line.join(' ') + '"/>' +
      line.map(dot).join('') + '</svg>' + next.map(function (h) {
      var icon = mapWeather(h.code, h.day).icon;
      return '<div class="w-hour" style="--t:' + level(h) + '"><span>' + esc(h.at) + '</span><i class="w-ico" data-w="' + icon + '">' + SVG_ICONS[icon] + '</i><b>' + deg(h.tempC) + '</b>' +
        '<small>' + (h.rain >= 10 ? Math.round(h.rain) + '%' : '') + '</small></div>';
    }).join('');
  }

  function renderWeather() {
    if (!mounted || !weatherData) return;
    var info = mapWeather(weatherData.code, weatherData.isDay);
    wIconEl.innerHTML = SVG_ICONS[info.icon] || SVG_ICONS['cloudy'];
    wIconEl.setAttribute('data-w', info.icon);
    wTempEl.textContent = fmtTemp(weatherData.tempC);
    wCondEl.textContent = info.label;
    wLocEl.textContent = weatherData.locName || L('Local Weather', 'Wetter hier');
    wFeelsEl.textContent = deg(weatherData.feelsC);
    wWindEl.textContent = Math.round(weatherData.windKmh || 0) + ' km/h';
    wHumEl.textContent = Math.round(weatherData.humidity || 0) + '%';
    wRangeEl.hidden = weatherData.maxC == null || weatherData.minC == null;
    wRangeEl.firstChild.textContent = deg(weatherData.maxC);
    wRangeEl.lastChild.textContent = deg(weatherData.minC);
    renderHours(weatherData.hours || []);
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
      '&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day' +
      '&hourly=temperature_2m,precipitation_probability,weather_code,is_day&forecast_hours=12&daily=temperature_2m_max,temperature_2m_min&forecast_days=1&timezone=auto';
    fetch(url).then(function (r) { return r.json(); }).then(function (d) {
      if (!d || !d.current) throw new Error('no weather');
      var cur = d.current, h = d.hourly || {}, day = d.daily || {};
      weatherData = {
        tempC: cur.temperature_2m,
        feelsC: cur.apparent_temperature,
        humidity: cur.relative_humidity_2m,
        code: cur.weather_code,
        windKmh: cur.wind_speed_10m,
        isDay: cur.is_day === 1,
        maxC: (day.temperature_2m_max || [])[0],
        minC: (day.temperature_2m_min || [])[0],
        hours: (h.time || []).map(function (t, i) {
          return { at: t.slice(11, 13), tempC: h.temperature_2m[i], rain: (h.precipitation_probability || [])[i] || 0, code: h.weather_code[i], day: h.is_day[i] === 1 };
        }),
        locName: loc.name || 'Local Weather'
      };
      try {
        localStorage.setItem(W_CACHE_KEY, JSON.stringify({ ts: Date.now(), lat: loc.lat, lon: loc.lon, data: weatherData }));
      } catch (e) {}
      renderWeather();
    }).catch(retryWeather);
  }

  // Often there is no network yet when Windows starts. Without this the widget would stay empty for half an hour.
  function retryWeather() {
    if (!weatherRetry) weatherRetry = setTimeout(function () {
      weatherRetry = 0;
      if (weatherTimer !== null) syncWeather(true);
    }, 60000);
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
      if (!ip || !ip.latitude || !ip.longitude) throw new Error('no place');
      fetchWeatherFor({
        lat: Number(ip.latitude),
        lon: Number(ip.longitude),
        name: ip.city ? (ip.city + (ip.country ? ', ' + ip.country : '')) : 'Local Weather'
      }, true);
    }).catch(function () {
      fetch('https://get.geojs.io/v1/ip/geo.json').then(function (r) { return r.json(); }).then(function (g) {
        if (!g || !g.latitude || !g.longitude) throw new Error('no place');
        fetchWeatherFor({
          lat: Number(g.latitude),
          lon: Number(g.longitude),
          name: g.city ? (g.city + (g.country ? ', ' + g.country : '')) : 'Local Weather'
        }, true);
      }).catch(retryWeather);
    });
  }

  // The Widgets page of the app shows this display: the same readings on a page of the same size, and the wallpaper as it looks now.
  function sendContent(m) {
    function post(d) { window.chrome.webview.postMessage(d); }
    var song = music && ovCfg.showMusic ? music.media() : null;
    if (song && song.cover && song.coverVersion === m.cover) {
      song = Object.assign({}, song);
      delete song.cover;
    }
    post({ type: 'widgetContent', w: window.innerWidth, h: window.innerHeight, pc: lastPcData, hist: pcHist, weather: weatherData, music: song });
    if (m.picture && window.arkuzo && window.arkuzo.picture) window.arkuzo.picture(function (url) { post({ type: 'widgetPicture', picture: url }); });
  }

  function showContent(m) {
    if (m.hist) pcHist = m.hist;
    if (m.pc) renderPc(m.pc, true);
    if (m.weather && JSON.stringify(m.weather) !== JSON.stringify(weatherData)) {
      weatherData = m.weather;
      renderWeather();
    }
  }

  function applyOverlayConfig(next) {
    if (!next) return;
    for (var k in next) {
      if (Object.prototype.hasOwnProperty.call(next, k)) ovCfg[k] = next[k];
    }
    applyLayout();
    if (lastPcData) renderPc(lastPcData, true);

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
        tellAll({ type: 'pause', paused: overlayPaused });
      });
      if (window.arkuzo.onIdle) window.arkuzo.onIdle(function (idle) {
        overlayIdle = !!idle;
        tellAll({ type: 'idle', idle: overlayIdle });
      });
      if (window.arkuzo.onOverlay) window.arkuzo.onOverlay(applyOverlayConfig);
      if (window.arkuzo.onTelemetry) window.arkuzo.onTelemetry(renderPc);
    }

    if (window.chrome && window.chrome.webview) {
      window.chrome.webview.addEventListener('message', function (ev) {
        var m = ev.data;
        if (m && m.type === 'requestBounds') reportWidgetBounds(true);
        if (m && m.type === 'requestContent') sendContent(m);
        if (m && m.type === 'profilePointer') profilePointer(m);
        if (m && m.type === 'ownWidgetText' && own[m.key]) tell(own[m.key], { type: 'text', text: m.text, done: m.done });
        if (m && m.type === 'ownPointerLeft') for (var key in own) if (own[key].def.interactive) tell(own[key], { type: 'pointerLeft' });
        if (m && m.type === 'widgetContent') showContent(m);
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
        maxC: 24,
        minC: 13,
        hours: [],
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
