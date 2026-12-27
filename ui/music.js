// Adapted from Arkuzo Galaxy's panels.js. Each wallpaper owns its shadow DOM.
window.createGalaxyMusic = function (shadow, slot, changed) {
  let german = false;
  const say = (en, de) => german ? de : en;
  const host = shadow.host, live = {};
  let enabled = false, paused = false, pollTimer, progressTimer;
  let resting = true, restTimer = 0, fade = null, always = false, arranging = false;
  const style = document.createElement('style');
  style.textContent = `  #npf { position: fixed; inset: 0; z-index: 35; display: none; place-items: center; opacity: 0; background: #05060a; color: #fff; --ac: #f472b6; transition: opacity .38s ease; overflow: hidden; }
  #npf.show { display: grid; } #npf.vis { opacity: 1; }
  .nf-bg { position: absolute; inset: -12%; }
  .nf-bg img { width: 100%; height: 100%; object-fit: cover; filter: blur(70px) saturate(1.5) brightness(.5); transform: scale(1.1); transition: opacity .6s; }
  .nf-bg::after { content: ""; position: absolute; inset: 0; background: radial-gradient(ellipse 70% 80% at 32% 50%, rgba(0,0,0,.05), rgba(0,0,0,.6)), linear-gradient(180deg, rgba(0,0,0,.1), rgba(0,0,0,.55)); }
  .nf-in { position: relative; display: grid; grid-template-columns: auto minmax(0, 600px); align-items: center; gap: clamp(28px, 5vw, 80px); padding: 56px clamp(24px, 5vw, 88px); max-width: 100%; box-sizing: border-box; }
  .nf-art { width: min(68vh, 46vw); aspect-ratio: 1; border-radius: 10px; overflow: hidden; display: grid; place-items: center; font-size: 80px; color: var(--c);
    background: radial-gradient(circle at 50% 40%, color-mix(in srgb, var(--ac) 35%, #0b0d12), #0b0d12 75%);
    box-shadow: 0 50px 120px -24px rgba(0,0,0,.85), 0 0 0 1px rgba(255,255,255,.06); }
  .nf-art img { width: 100%; height: 100%; object-fit: cover; display: block; animation: bxdrift 26s ease-in-out infinite alternate; }
  #npf:not(.on) .nf-art img { animation-play-state: paused; }
  .nf-art.swap img { animation: nfswap .6s ease, bxdrift 26s ease-in-out .6s infinite alternate; }
  @keyframes nfswap { from { opacity: 0; transform: scale(.96); } to { opacity: 1; transform: none; } }
  .nf-meta { display: grid; gap: 0; min-width: 0; }
  .nf-app { margin-bottom: 18px; font-size: 13px; }
  #npf.on .eq i { animation: eq 1s ease-in-out infinite; } #npf.on .eq i:nth-child(2) { animation-delay: -.35s; } #npf.on .eq i:nth-child(3) { animation-delay: -.7s; }
  .nf-t { font: 800 clamp(34px, 5vw, 84px)/1.02 var(--font); letter-spacing: -.035em; text-wrap: balance; overflow-wrap: anywhere; text-shadow: 0 4px 30px rgba(0,0,0,.35); }
  .nf-a { margin-top: 14px; font: 600 clamp(16px, 1.7vw, 24px)/1.3 var(--font); color: rgba(255,255,255,.78); }
  .nf-al { margin-top: 8px; display: flex; align-items: center; gap: 7px; font-size: 13.5px; color: rgba(255,255,255,.55); }
  .nf-prog { margin-top: clamp(26px, 5vh, 52px); display: grid; gap: 6px; max-width: 520px; transition: opacity .5s ease; }
  .nf-prog .bx-time { color: rgba(255,255,255,.6); font-size: 12px; }
  .nf-ctl { justify-content: flex-start; gap: 14px; }
  .nf-ctl button { color: #fff; }
  .nf-x { position: absolute; top: max(22px, env(safe-area-inset-top, 0px)); right: 22px; z-index: 2; width: 40px; height: 40px; font-size: 19px; transition: opacity .5s ease; }
  .bx-art.lyr .bx-ph { opacity:.15 }
  #npf.idle { cursor: none; } #npf.idle .nf-prog, #npf.idle .nf-x { opacity: 0; }
  :host(.np-full) #np, :host(.np-full) #npx { opacity: 0 !important; pointer-events: none !important; }
  :host(.np-full) #toast { z-index: 36; }
  /* experimental music video cover: fades in over the still cover once it plays */
  video.mv { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; opacity: 0; transition: opacity .8s ease; pointer-events: none; }
  video.mv.on { opacity: 1; }
  .nf-art { position: relative; }
  .bx-art.lyr video.mv { filter: brightness(.28) saturate(1.2); }
  .nf-sp { display: inline-grid; place-items: center; margin-left: 8px; color: #1db954; font-size: 16px; text-decoration: none; }
  .nf-sp:hover { color: #3be477; }
  /* Spotify connection in Einstellungen → Musik */
  .sp-steps { margin: 2px 0 8px; padding-left: 20px; display: grid; gap: 6px; font-size: 12px; line-height: 1.5; color: var(--text-2); }
  .sp-steps a { color: #1db954; } .sp-steps code { font-size: 11px; padding: 1px 5px; border-radius: 5px; background: rgba(var(--ov), .08); overflow-wrap: anywhere; }
  .sp-id { gap: 8px; } .sp-id input { flex: 1; min-width: 0; height: 32px; border: 0; border-radius: 9px; padding: 0 10px; font: 12.5px var(--mono, ui-monospace, monospace); color: var(--text); background: var(--well, #0b0d12); box-shadow: inset 0 1px 2px rgba(0,0,0,.56); outline: none; }
  .sp-id input:focus { box-shadow: inset 0 1px 2px rgba(0,0,0,.56), inset 0 0 0 1px rgba(29,185,84,.6); }
  #np .cv { position: relative; cursor: zoom-in; }
  #np .cv-x { position: absolute; inset: 0; display: grid; place-items: center; font-size: 17px; color: #fff; background: rgba(0,0,0,.5); opacity: 0; transition: opacity .15s; }
  #np .cv:is(:hover,.music-hover) .cv-x { opacity: 1; }
  @media (max-width: 760px) {
    .nf-in { grid-template-columns: 1fr; justify-items: center; text-align: center; gap: 26px; padding: 64px 22px 30px; }
    .nf-art { width: min(86vw, 48vh); }
    .nf-app, .nf-al { justify-content: center; } .nf-app { margin: 0 auto 12px; }
    .nf-prog { width: min(86vw, 420px); } .nf-ctl { justify-content: space-between; }
  }
  @media (prefers-reduced-motion: reduce) { .nf-art img { animation: none !important; } #npf { transition: none; } }
  #np { position: fixed; left: 50%; bottom: max(24px, env(safe-area-inset-bottom, 0px)); z-index: 7; width: min(420px, calc(100vw - 32px)); height: 58px;
    display: grid; grid-template-columns: 42px minmax(0,1fr) auto; gap: 11px; align-items: center; padding: 0 8px 0 8px; border-radius: 18px; overflow: hidden;
    background: rgba(12,14,19,0.72); backdrop-filter: blur(16px) saturate(1.3); -webkit-backdrop-filter: blur(16px) saturate(1.3);
    box-shadow: 0 0 0 1px rgba(var(--ov), 0.08), 0 16px 40px rgba(0,0,0,0.5);
    opacity: 0; transform: translate(-50%, 22px) scale(.97); pointer-events: none; transition: opacity .35s ease, transform .45s cubic-bezier(.2,.9,.25,1.1), box-shadow .6s; }
  #np.show { opacity: 1; transform: translate(-50%, 0); pointer-events: auto; }
  #np.on { box-shadow: 0 0 0 1px color-mix(in srgb, var(--c) 22%, transparent), 0 16px 40px rgba(0,0,0,0.5), 0 0 34px color-mix(in srgb, var(--c) 14%, transparent); }
  #np .cv { width: 42px; height: 42px; border-radius: 11px; overflow: hidden; display: grid; place-items: center; font-size: 19px; color: var(--c);
    background: linear-gradient(160deg, color-mix(in srgb, var(--c) 28%, #0b0d12), #0b0d12); box-shadow: 0 0 0 1px rgba(var(--ov), 0.08); }
  #np .cv img { width: 100%; height: 100%; object-fit: cover; display: block; }
  #np .np-i { min-width: 0; display: grid; gap: 3px; }
  #np .np-t { font: 650 13.5px/1.2 var(--font-display); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  #np .np-a { display: flex; align-items: center; gap: 7px; min-width: 0; color: var(--muted); font-size: 11.5px; }
  #np .np-s { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
  #np .np-tm { margin-left: auto; padding-left: 6px; color: var(--dim); font-size: 10.5px; font-variant-numeric: tabular-nums; white-space: nowrap; opacity: 0; transition: opacity .2s; }
  #np:hover .np-tm { opacity: 1; }
  .eq { display: inline-flex; align-items: flex-end; gap: 2px; height: 10px; flex: none; }
  #np:not(.on) .eq { display: none; }
  .eq i { width: 2px; height: 10px; transform-origin:bottom; transform:scaleY(.3); border-radius: 1px; background: var(--c); }
  @keyframes eq { 0%, 100% { transform:scaleY(.3); } 50% { transform:scaleY(1); } }
  #np .np-ctl { display: flex; align-items: center; gap: 2px; }
  #np .np-ctl button { width: 34px; height: 34px; border: 0; border-radius: 50%; display: grid; place-items: center; cursor: pointer; font-size: 16px; color: var(--text-2); background: transparent; transition: background .15s, color .15s, transform .1s; }
  #np .np-ctl button:is(:hover,.music-hover) { background: rgba(var(--ov), 0.08); color: var(--text); }
  #np .np-ctl button:active { transform: scale(.92); }
  #np .np-ctl button.main { width: 38px; height: 38px; font-size: 17px; color: #0b0d12; background: #f5f7fb; }
  #np .np-ctl button.main:hover { background: #fff; }
  #np .np-ctl button[disabled] { opacity: .28; cursor: default; background: transparent; }
  #np .np-ctl button.main[disabled] { background: rgba(var(--ov), 0.2); }
  #np .np-line { position: absolute; left: 14px; right: 14px; bottom: 0; height: 2px; border-radius: 2px; background: rgba(var(--ov), 0.07); overflow: hidden; }
  #np .np-line > i { display: block; height: 100%; transform-origin: left; background: var(--c); box-shadow: 0 0 8px var(--c); }
  #np { cursor: pointer; }
  /* big player card above the bar (click the bar) */
  #npx { position: fixed; left: 50%; bottom: calc(max(24px, env(safe-area-inset-bottom, 0px)) + 70px); z-index: 8; width: min(360px, calc(100vw - 32px));
    border-radius: 22px; overflow: hidden; background: #0b0d12; --ac: var(--c, #f472b6);
    box-shadow: 0 0 0 1px rgba(var(--ov), 0.08), 0 28px 70px rgba(0,0,0,0.65), 0 0 80px color-mix(in srgb, var(--ac) 22%, transparent);
    /* the motion is done in panels.js with transform + opacity only; the card stays rendered (opacity 0) so opening needs no repaint */
    opacity: 0; transform: translate(-50%, 0); transform-origin: 50% 100%; pointer-events: none; will-change: transform, opacity;
    contain: layout paint style; backface-visibility: hidden; }
  #npx.show { opacity: 1; pointer-events: auto; }
  #npx:not(.show) .bx-img, #npx:not(.show) .eq i { animation-play-state: paused !important; }
  .bx-art { position: relative; aspect-ratio: 1 / 1; overflow: hidden; background: radial-gradient(circle at 50% 40%, color-mix(in srgb, var(--ac) 35%, #0b0d12), #0b0d12 75%); }
  .bx-art .bx-img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; will-change: transform; animation: bxdrift 26s ease-in-out infinite alternate; }
  #npx:not(.on) .bx-img { animation-play-state: paused; }
  @keyframes bxdrift { 0% { transform: scale(1.02) translate(0, 0); } 50% { transform: scale(1.1) translate(-2%, 1.5%); } 100% { transform: scale(1.06) translate(2%, -1%); } }
  .bx-ph { position: absolute; inset: 0; display: grid; place-items: center; font-size: 80px; color: var(--ac); background: radial-gradient(circle at 50% 40%, color-mix(in srgb, var(--ac) 30%, #0b0d12), #0b0d12 70%); }
  .bx-art::after { content: ""; position: absolute; inset: 0; pointer-events: none;
    background: linear-gradient(180deg, rgba(0,0,0,.45) 0%, rgba(0,0,0,0) 22%, rgba(0,0,0,0) 48%, rgba(4,5,7,.92) 100%); }
  .bx-top { position: absolute; z-index: 1; top: 12px; left: 14px; right: 10px; display: flex; align-items: center; justify-content: space-between; }
  .bx-app { display: inline-flex; align-items: center; gap: 7px; font: 650 12px var(--font); color: #fff; text-shadow: 0 1px 6px rgba(0,0,0,.6); --c: var(--ac); }
  #npx.on .eq i { animation: eq 1s ease-in-out infinite; } #npx.on .eq i:nth-child(2) { animation-delay: -.35s; } #npx.on .eq i:nth-child(3) { animation-delay: -.7s; }
  .bx-x { width: 32px; height: 32px; border: 0; border-radius: 50%; display: grid; place-items: center; cursor: pointer; color: #fff; font-size: 17px; background: rgba(0,0,0,.42); }
  .bx-x:hover { background: rgba(0,0,0,.55); }
  .bx-meta { position: absolute; z-index: 1; left: 18px; right: 18px; bottom: 16px; display: grid; gap: 4px; }
  .bx-t { font: 800 23px/1.15 var(--font-display); letter-spacing: -0.02em; color: #fff; text-shadow: 0 2px 14px rgba(0,0,0,.55);
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .bx-a { font-size: 14px; color: rgba(255,255,255,.82); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .bx-al { display: flex; align-items: center; gap: 6px; font-size: 11.5px; color: rgba(255,255,255,.6); overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .bx-body { padding: 14px 18px 16px; display: grid; gap: 6px;
    background: linear-gradient(180deg, #040507, color-mix(in srgb, var(--ac) 7%, #0b0d12)); }
  .bx-seek { -webkit-appearance: none; appearance: none; width: 100%; height: 18px; margin: 0; background: transparent; cursor: pointer; --p: 0%; }
  .bx-seek::-webkit-slider-runnable-track { height: 4px; border-radius: 2px; background: linear-gradient(90deg, var(--ac) var(--p), rgba(var(--ov), 0.14) var(--p)); }
  .bx-seek::-moz-range-track { height: 4px; border-radius: 2px; background: linear-gradient(90deg, var(--ac) var(--p), rgba(var(--ov), 0.14) var(--p)); }
  .bx-seek::-webkit-slider-thumb { -webkit-appearance: none; width: 13px; height: 13px; margin-top: -4.5px; border-radius: 50%; background: #fff; box-shadow: 0 0 10px color-mix(in srgb, var(--ac) 70%, transparent); opacity: 0; transition: opacity .15s; }
  .bx-seek::-moz-range-thumb { width: 13px; height: 13px; border: 0; border-radius: 50%; background: #fff; }
  .bx-seek:hover::-webkit-slider-thumb, .bx-seek:active::-webkit-slider-thumb, .bx-seek:focus-visible::-webkit-slider-thumb { opacity: 1; }
  .bx-seek:disabled { cursor: default; opacity: .6; }
  .bx-time { display: flex; justify-content: space-between; font-size: 11px; color: var(--dim); font-variant-numeric: tabular-nums; margin-top: -2px; }
  .bx-ctl { display: flex; align-items: center; justify-content: space-between; margin-top: 4px; }
  .bx-ctl button { width: 44px; height: 44px; border: 0; border-radius: 50%; display: grid; place-items: center; cursor: pointer; font-size: 23px; color: var(--text); background: transparent; transition: background .15s, transform .1s, color .15s; }
  .bx-ctl button:is(:hover,.music-hover) { background: rgba(var(--ov), 0.07); }
  .bx-ctl button:active { transform: scale(.92); }
  .bx-ctl button.sm { font-size: 19px; color: var(--muted); }
  .bx-ctl button.act { color: var(--ac); position: relative; }
  .bx-ctl button.act::after { content: ""; position: absolute; bottom: 6px; left: 50%; width: 4px; height: 4px; margin-left: -2px; border-radius: 50%; background: var(--ac); }
  .bx-ctl button.main { width: 58px; height: 58px; font-size: 25px; color: #0b0d12; background: #f5f7fb; box-shadow: 0 6px 22px rgba(0,0,0,.4); }
  .bx-ctl button.main:hover { background: #fff; }
  .bx-ctl button[disabled] { opacity: .25; cursor: default; background: transparent; }
  .bx-ctl button.main[disabled] { background: rgba(var(--ov), 0.25); }
  /* lyrics over the artwork */
  .bx-tb { display: flex; gap: 6px; }
  .bx-x.act { color: var(--ac); background: rgba(0,0,0,.6); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--ac) 50%, transparent); }
  .bx-art.lyr .bx-img { filter: brightness(.28) saturate(1.2); }
  .bx-lyr { position: absolute; z-index: 1; left: 0; right: 0; top: 50px; bottom: 84px; overflow: hidden;
    -webkit-mask-image: linear-gradient(180deg, transparent 0, #000 18%, #000 78%, transparent 100%); mask-image: linear-gradient(180deg, transparent 0, #000 18%, #000 78%, transparent 100%); }
  .bx-lines { padding: 0 20px; transition: transform .32s cubic-bezier(.2,.8,.2,1); will-change: transform; }
  .bx-lines p { margin: 0 0 10px; font: 750 19px/1.3 var(--font-display); letter-spacing: -0.01em; color: rgba(255,255,255,.32); cursor: pointer; transition: color .18s, transform .18s; transform-origin: left center; }
  /* the timing control takes the app name's place top left while lyrics show (centred it ran into the buttons) */
  .bx-art.lyr .bx-app { visibility: hidden; }
  .bx-off { position: absolute; z-index: 2; left: 12px; top: 14px; display: flex; align-items: center; gap: 2px; height: 28px; padding: 0 3px; border-radius: 14px; background: rgba(0,0,0,.45); font-size: 11px; color: rgba(255,255,255,.75); font-variant-numeric: tabular-nums; }
  .bx-off b { font-weight: 600; min-width: 44px; text-align: center; }
  .bx-off button { width: 24px; height: 24px; border: 0; border-radius: 50%; cursor: pointer; color: #fff; background: transparent; font: 600 15px/1 var(--font); }
  .bx-off button:is(:hover,.music-hover) { background: rgba(255,255,255,.12); }
  .bx-lines p:hover { color: rgba(255,255,255,.6); }
  .bx-lines p.cur { color: #fff; transform: scale(1.03); text-shadow: 0 0 18px color-mix(in srgb, var(--ac) 45%, transparent); }
  .bx-lines .dots { letter-spacing: .3em; }
  /* measured songs (Lyric-Edit listened once): the word being sung gets a highlighter stroke in the cover's colour,
     swiped on from the left; the text turns dark on it like on paper */
  /* the swipe only plays when a word gets the marker; when it moves on, the old word drops it at once (no fade-out) */
  .bx-lines .wd { position: relative; display: inline-block; isolation: isolate; }
  .bx-lines .wd::before { content: ""; position: absolute; z-index: -1; left: -4px; right: -4px; top: 8%; bottom: 2%; pointer-events: none;
    background: var(--ac); border-radius: 3px 7px 4px 8px; transform: skewX(-8deg) scaleX(0); transform-origin: left center; visibility: hidden; }
  .bx-lines p.cur .wd.now { color: #0b0b0f; text-shadow: none; }
  .bx-lines p.cur .wd.now::before { visibility: visible; animation: wdmark .14s ease-out both; transform: skewX(-8deg) scaleX(1); }
  @keyframes wdmark { from { transform: skewX(-8deg) scaleX(0); } to { transform: skewX(-8deg) scaleX(1); } }
  .bx-lyr.msg { display: flex; align-items: center; justify-content: center; gap: 8px; font-size: 13px; color: rgba(255,255,255,.7); -webkit-mask-image: none; mask-image: none; }
  .bx-lyr.msg .spin { animation: spin 1s linear infinite; }
  .bx-lyr.plain { overflow-y: auto; -webkit-mask-image: none; mask-image: none; }
  .bx-plain { padding: 6px 20px 16px; font: 600 15px/1.55 var(--font); color: rgba(255,255,255,.85); }
  .bx-art.lyr .bx-meta .bx-t { font-size: 17px; -webkit-line-clamp: 1; }
  .bx-art.lyr .bx-meta .bx-al { display: none; }

  @media (max-width: 1180px) { body.side-open #npx { left: calc(50% + 222px); } }
  body.cine-all #npx { opacity: 0 !important; pointer-events: none !important; }
  @media (prefers-reduced-motion: reduce) { .bx-art .bx-img { animation: none; } }
#np, #npx, #npf {
 --ov:255,255,255; --font:'Segoe UI',sans-serif; --font-display:'Segoe UI Variable Display','Segoe UI',sans-serif;
 --mono:Consolas,monospace; --text:white; --text-2:#dddfe8; --dim:#9ca4b7; --muted:#aeb5c3; --well:#181b27;
 font-family:var(--font); color:white; pointer-events:auto;
}
:where(#np,#npx,#npf) button {background:none;border:none;color:inherit;padding:0;cursor:pointer}
#np { position:relative; left:auto; bottom:auto; width:420px; zoom:var(--s); background:rgba(12,14,19,var(--glass-a)); }
#np,#np.show { transform:none; opacity:1 }
#np .np-tm {opacity:.85}
#npx {bottom:auto}
#npx:not(.show), #npf:not(.show) {display:none}
#npf {z-index:100}
#np .empty {grid-column:1/-1;font:600 14px var(--font);padding-left:10px;color:#c6cada}
:is(#np,#npx,#npf) .ph {display:inline-block;width:1em;height:1em; background:currentColor;mask:var(--icon) center / contain no-repeat}
:host(.music-paused) :is(#np,#npx,#npf) * {animation-play-state:paused!important}
.ph-play {--icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round' d='M6 3L21 12L6 21Z'/%3E%3C/svg%3E")}
.ph-pause {--icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='none' stroke='black' stroke-width='4' stroke-linecap='round' stroke-linejoin='round' d='M7 4V20M17 4V20'/%3E%3C/svg%3E")}
.ph-skip-back {--icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round' d='M5 4V20M19 4L6 12L19 20Z'/%3E%3C/svg%3E")}
.ph-skip-forward {--icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round' d='M19 4V20M5 4L18 12L5 20Z'/%3E%3C/svg%3E")}
.ph-arrows-out-simple {--icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round' d='M14 4H20V10M20 4L14 10M4 14V20H10M4 20L10 14'/%3E%3C/svg%3E")}
.ph-arrows-in-simple {--icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round' d='M20 10H14V4M20 4L14 10M10 20V14H4M4 20L10 14'/%3E%3C/svg%3E")}
.ph-caret-down {--icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round' d='M4 8L12 16L20 8'/%3E%3C/svg%3E")}
.ph-shuffle {--icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round' d='M2 6H5C11 6 13 18 18 18H22M19 15L22 18L19 21M2 18H5L9 14M14 9L17 6H22L19 3M22 6L19 9'/%3E%3C/svg%3E")}
.ph-repeat {--icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round' d='M3 11Q3 5 9 5H20L17 2M20 5L17 8M21 13Q21 19 15 19H4L7 22M4 19L7 16'/%3E%3C/svg%3E")}
.ph-microphone-stage {--icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round' d='M10 6A5 5 0 1 1 18 14L10 6L2 20L4 22L18 14'/%3E%3C/svg%3E")}
.ph-music-notes-simple {--icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round' d='M8 17V6L20 3V15M8 17a3 3 0 1 1 -3 -3H8M20 15a3 3 0 1 1 -3 -3H20'/%3E%3C/svg%3E")}
.ph-vinyl-record {--icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round' d='M12 2A10 10 0 1 1 11.99 2M12 10A2 2 0 1 1 11.99 10'/%3E%3C/svg%3E")}
.ph-circle-notch {--icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round' d='M12 2A10 10 0 1 0 22 12'/%3E%3C/svg%3E")}
.ph-repeat-once {--icon:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round' d='M3 11Q3 5 9 5H20L17 2M20 5L17 8M21 13Q21 19 15 19H4L7 22M4 19L7 16M10 11L13 9V15'/%3E%3C/svg%3E")}
`;
  shadow.appendChild(style);
  function post(message) { window.chrome?.webview?.postMessage(message); }
  var skew = 0;
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  var APP_COLOR = { Spotify: '#1db954', Chrome: '#4285f4', Edge: '#0ea5e9', Firefox: '#ff7139', 'Media Player': '#f472b6', VLC: '#ff8800', Discord: '#5865f2', YouTube: '#ff0033' };
  function mmss(s) { s = Math.max(0, Math.floor(s || 0)); var h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (x < 10 ? '0' : '') + x; }
  function mediaPos(m) {
    var pos = m.position || 0;
    if (m.status === 'playing' && m.at) pos += Math.max(0, (Date.now() - skew - new Date(m.at).getTime()) / 1000) * (m.rate || 1);
    return m.duration ? Math.min(pos, m.duration) : pos;
  }
  // mini player, bottom centre; only there while something plays or is paused
  var npEl = document.createElement('div');
  npEl.id = 'np'; npEl.setAttribute('role', 'region'); npEl.setAttribute('aria-label', 'Now playing');
  slot.appendChild(npEl);
  ['pointerdown', 'wheel', 'touchstart', 'dblclick'].forEach(function (ev) { npEl.addEventListener(ev, function (e) { e.stopPropagation(); }, { passive: true }); });
  // click on the bar (not on a button) opens the big player card
  // the small cover opens the full-screen view (like Spotify's expand arrow on the cover)
  npEl.addEventListener('click', function (e) { e.stopPropagation(); var b = e.target.closest('[data-mc]'); if (b) { if (!b.disabled) mediaCmd(b.getAttribute('data-mc')); return; } if (e.target.closest('[data-np-full]')) { setFull(true); return; } setBig(!bigOpen); });
  var npSig = null;

  // ---------- big player card (opens above the bar) ----------
  var bigEl = document.createElement('div');
  bigEl.id = 'npx'; bigEl.setAttribute('role', 'dialog'); bigEl.setAttribute('aria-label', 'Player');
  shadow.appendChild(bigEl);
  ['pointerdown', 'wheel', 'touchstart', 'dblclick'].forEach(function (ev) { bigEl.addEventListener(ev, function (e) { e.stopPropagation(); }, { passive: true }); });
  var bigOpen = false, bigSig = null, seeking = false, accentFor = '', bigAnim = null;
  var REDUCED_M = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var EASE_OUT = 'cubic-bezier(.2,.9,.3,1)', EASE_IN = 'cubic-bezier(.4,0,1,1)';
  // only transform + opacity: the GPU moves the finished card, nothing gets repainted while it animates
  function setBig(on) {
    var m = live && live.media;
    var want = !!(on && m && m.title);
    if (want === bigOpen) return;
    seeking = false;
    bigOpen = want;
    if (want) bigSig = null;
    scheduleLyrics();
    if (bigAnim) { bigAnim.forEach(function (a) { a.cancel(); }); bigAnim = null; }
    var noAnim = REDUCED_M || !bigEl.animate;
    if (bigOpen) {
      renderBig(); syncBigPos(); syncVideos();
      bigEl.classList.add('show'); place(); poll();
      if (noAnim) return;
      var parts = [];
      // grows up out of the bar: small and low -> full size
      parts.push(bigEl.animate([
        { transform: 'translate(-50%, 34px) scale(.88)', opacity: 0 },
        { transform: 'translate(-50%, 0) scale(1)', opacity: 1 }
      ], { duration: 250, easing: EASE_OUT }));
      var meta = bigEl.querySelector('.bx-meta'), body = bigEl.querySelector('.bx-body');
      if (meta) parts.push(meta.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { duration: 260, delay: 60, easing: EASE_OUT, fill: 'backwards' }));
      if (body) parts.push(body.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 260, delay: 90, easing: EASE_OUT, fill: 'backwards' }));
      bigAnim = parts;
      parts[0].onfinish = function () { if (bigAnim === parts) bigAnim = null; };
      // safety net: a throttled background tab must never leave the card half-open
      setTimeout(function () { if (bigAnim === parts) { parts.forEach(function (a) { try { a.finish(); } catch (e) { /* already done */ } }); bigAnim = null; } }, 700);
    } else {
      syncVideos();
      if (noAnim) { bigEl.classList.remove('show'); return; }
      var out = bigEl.animate([
        { transform: 'translate(-50%, 0) scale(1)', opacity: 1 },
        { transform: 'translate(-50%, 26px) scale(.92)', opacity: 0 }
      ], { duration: 170, easing: EASE_IN, fill: 'forwards' });
      bigAnim = [out];
      var closed = false;
      var endClose = function () { if (closed || bigOpen) return; closed = true; bigEl.classList.remove('show'); out.cancel(); if (bigAnim && bigAnim[0] === out) bigAnim = null; };
      out.onfinish = endClose;
      setTimeout(endClose, 450);   // finish events never fire in a throttled background tab
    }
  }
  bigEl.addEventListener('click', function (e) {
    e.stopPropagation();
    if (e.target.closest('[data-close]')) { setBig(false); return; }
    if (e.target.closest('[data-full]')) { setFull(true); return; }
    var off = e.target.closest('[data-lyroff]');
    if (off) {
      lyrOff = Math.max(-5, Math.min(5, Math.round((lyrOff + +off.getAttribute('data-lyroff')) * 10) / 10));
      try { localStorage.setItem('agx-lyr-off', String(lyrOff)); } catch (x) { /* storage blocked */ }
      var lb = bigEl.querySelector('.bx-off b'); if (lb) lb.textContent = lyrOffLabel();
      lyrIdx = -2; tickLyrics(); return;
    }
    if (e.target.closest('[data-lyr]')) { lyricsOn = !lyricsOn; scheduleLyrics(); try { localStorage.setItem('agx-lyrics', lyricsOn ? '1' : '0'); } catch (x) { /* storage blocked */ } bigSig = null; renderBig(); return; }
    var ln = e.target.closest('[data-lt]');
    if (ln) { var mm = live && live.media; if (mm && mm.canSeek) mediaCmd('seek', Math.max(0, +ln.getAttribute('data-lt') - 0.2)); return; }
    var b = e.target.closest('[data-mc]'); if (b && !b.disabled) mediaCmd(b.getAttribute('data-mc'));
  });
  bigEl.addEventListener('input', function (e) {
    if (!e.target.matches('[data-seek]')) return;
    seeking = true; var t = bigEl.querySelector('[data-bx-pos]'); if (t) t.textContent = mmss(+e.target.value);
    e.target.style.setProperty('--p', (e.target.value / e.target.max * 100) + '%');
  });
  bigEl.addEventListener('change', function (e) { if (e.target.matches('[data-seek]')) { seeking = false; mediaCmd('seek', +e.target.value); } });
  document.addEventListener('pointerdown', function (e) { if (bigOpen && !bigEl.contains(e.target) && !npEl.contains(e.target)) setBig(false); });
  window.addEventListener('keydown', function (e) { if (e.key === 'Escape' && bigOpen) { e.stopImmediatePropagation(); setBig(false); } }, true);
  // a soft accent from the artwork itself (average colour, brightened)
  function pickAccent(src) {
    if (!src || src === accentFor) return; accentFor = src;
    var img = new Image();
    if (/^https?:/.test(src)) img.crossOrigin = 'anonymous';   // Spotify's covers allow it, so the colour can be read
    img.onload = function () {
      try {
        var c = document.createElement('canvas'); c.width = c.height = 12;
        var g = c.getContext('2d'); g.drawImage(img, 0, 0, 12, 12);
        var d = g.getImageData(0, 0, 12, 12).data, r = 0, gg = 0, b = 0, n = 0;
        for (var i = 0; i < d.length; i += 4) { var s = Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]); var w = 1 + s / 32; r += d[i] * w; gg += d[i + 1] * w; b += d[i + 2] * w; n += w; }
        r /= n; gg /= n; b /= n;
        var mx = Math.max(r, gg, b, 1), k = Math.min(2.2, 210 / mx);
        bigEl.style.setProperty('--ac', 'rgb(' + Math.round(Math.min(255, r * k)) + ',' + Math.round(Math.min(255, gg * k)) + ',' + Math.round(Math.min(255, b * k)) + ')');
      } catch (e) { /* tainted canvas: keep the app colour */ }
    };
    img.src = src;
  }
  // ---------- synced lyrics (LRCLIB, a free lyrics database; only title, artist, album and length are sent) ----------
  var lyricsOn = false; try { lyricsOn = localStorage.getItem('agx-lyrics') === '1'; } catch (e) { /* storage blocked */ }
  var LYR = {}, lyrIdx = -1, lyrOff = 0;
  try { lyrOff = +(localStorage.getItem('agx-lyr-off') || 0) || 0; } catch (e) { /* storage blocked */ }
  var LYR_LEAD = 0.45;   // lines light up a touch early, like Spotify
  function lyrKey(m) { return (m.artist || '') + '|' + m.title; }
  function cleanTitle(t) {
    return String(t || '').replace(/\s*[\(\[](feat\.?|ft\.?|with|official|lyrics?|audio|video|visualizer|prod\.?)[^\)\]]*[\)\]]/gi, '')
      .replace(/\s+-\s+(remaster(ed)?|\d{4} remaster|radio edit|single version|live)[^-]*$/i, '').trim();
  }
  function firstArtist(a) { return String(a || '').split(/,|&| x | feat\.? | ft\.? /i)[0].trim(); }
  // enhanced LRC ("<00:12.34> word <00:12.80> word") carries a time per word; it is kept as .w for the lyric edit
  function parseLrc(txt) {
    var out = [];
    String(txt || '').split(/\r?\n/).forEach(function (line) {
      var times = [], m, re = /\[(\d+):(\d+(?:\.\d+)?)\]/g, last = 0;
      while ((m = re.exec(line))) { times.push(+m[1] * 60 + +m[2]); last = re.lastIndex; }
      var x = line.slice(last).trim(), words = null;
      if (/<\d+:\d+(?:\.\d+)?>/.test(x)) {
        words = [];
        x.split(/<(\d+):(\d+(?:\.\d+)?)>/).forEach(function (part, i, a) {
          if (i % 3 !== 0 || i === 0) return;
          var w = part.trim(); if (w) words.push({ t: +a[i - 2] * 60 + +a[i - 1], x: w });
        });
        x = x.replace(/<\d+:\d+(?:\.\d+)?>/g, '').replace(/\s+/g, ' ').trim();
      }
      times.forEach(function (t) { out.push(words && words.length ? { t: t, x: x, w: words } : { t: t, x: x }); });
    });
    return out.sort(function (a, b) { return a.t - b.t; });
  }
  function fetchLyrics(m) {
    var key = lyrKey(m);
    if (LYR[key]) return;
    LYR[key] = { state: 'loading' };
    var base = 'https://lrclib.net/api/', title = cleanTitle(m.title), artist = firstArtist(m.artist);
    var q = function (p) { return Object.keys(p).filter(function (k) { return p[k]; }).map(function (k) { return k + '=' + encodeURIComponent(p[k]); }).join('&'); };
    var done = function (j) {
      if (LYR[key]?.local) return;
      if (j && (j.syncedLyrics || j.plainLyrics)) LYR[key] = { state: 'ok', synced: j.syncedLyrics ? parseLrc(j.syncedLyrics) : null, plain: j.plainLyrics || '' };
      else LYR[key] = { state: 'none' };
      if (live && live.media && lyrKey(live.media) === key) { lyrIdx = -1; bigSig = null; renderBig(); }
    };
    var get = function (p) { return fetch(base + 'get?' + q(p)).then(function (r) { return r.ok ? r.json() : null; }); };
    get({ artist_name: artist, track_name: title, album_name: m.album, duration: m.duration ? Math.round(m.duration) : '' })
      .then(function (j) { return j || get({ artist_name: artist, track_name: title }); })
      .then(function (j) {
        if (j && (j.syncedLyrics || j.plainLyrics)) return j;
        return fetch(base + 'search?' + q({ q: title + ' ' + artist })).then(function (r) { return r.ok ? r.json() : []; })
          .then(function (list) { list = list || []; return list.filter(function (x) { return x.syncedLyrics; })[0] || list.filter(function (x) { return x.plainLyrics; })[0] || null; });
      })
      .then(done).catch(function () { done(null); });
  }
  function lyrLines(m) { var ML = measured(m); if (ML) return ML; var L = LYR[lyrKey(m)]; return L && L.synced; }
  function wordsOf(l) { var ws = l.x.split(/\s+/).filter(Boolean); return l.w && l.w.length === ws.length ? ws : null; }
  function lyricsHtml(m) {
    var L = LYR[lyrKey(m)], ML = measured(m);
    if (ML) {
      return '<div class="bx-off" title="' + say('Lyrics earlier or later', 'Songtext früher/später') + '"><button type="button" data-lyroff="-0.5" aria-label="' + say('Lyrics earlier', 'Songtext früher') + '">−</button><b>' + lyrOffLabel() + '</b><button type="button" data-lyroff="0.5" aria-label="' + say('Lyrics later', 'Songtext später') + '">+</button></div>' +
        '<div class="bx-lyr meas"><div class="bx-lines">' + ML.map(function (l, i) {
          var ws = l.x ? wordsOf(l) : null;
          var inner = !l.x ? '<span class="dots">• • •</span>' : ws ? ws.map(function (w, j) { return '<span class="wd" data-wi="' + j + '">' + esc(w) + '</span>'; }).join(' ') : esc(l.x);
          return '<p data-lt="' + (+l.t).toFixed(2) + '" data-li="' + i + '">' + inner + '</p>';
        }).join('') + '</div></div>';
    }
    if (!L || L.state === 'loading') return '<div class="bx-lyr msg"><i class="ph ph-circle-notch spin"></i>' + say('Looking for lyrics …', 'Songtext wird gesucht …') + '</div>';
    if (L.state === 'none') return '<div class="bx-lyr msg"><i class="ph ph-music-notes-simple"></i>' + say('No lyrics found', 'Kein Songtext gefunden') + '</div>';
    if (L.synced && L.synced.length) {
      return '<div class="bx-off" title="' + say('Lyrics earlier or later', 'Songtext früher/später') + '"><button type="button" data-lyroff="-0.5" aria-label="' + say('Lyrics earlier', 'Songtext früher') + '">−</button><b>' + lyrOffLabel() + '</b><button type="button" data-lyroff="0.5" aria-label="' + say('Lyrics later', 'Songtext später') + '">+</button></div>' +
        '<div class="bx-lyr"><div class="bx-lines">' + L.synced.map(function (l, i) {
        return '<p data-lt="' + l.t.toFixed(2) + '" data-li="' + i + '">' + (l.x ? esc(l.x) : '<span class="dots">• • •</span>') + '</p>';
      }).join('') + '</div></div>';
    }
    return '<div class="bx-lyr plain"><div class="bx-plain">' + esc(L.plain).replace(/\n/g, '<br>') + '</div></div>';
  }
  // highlight the current line and glide the list so it sits in the middle
  function tickLyrics() {
    if (!bigOpen || !lyricsOn) return;
    var m = live && live.media; if (!m) return;
    var LL = lyrLines(m); if (!LL) return;
    var pos = mediaPos(m) + LYR_LEAD + lyrOff, i = -1;
    for (var k = 0; k < LL.length; k++) { if (LL[k].t <= pos) i = k; else break; }
    // measured songs: a small marker under the word being sung (words light up a touch early, like the lines)
    if (i >= 0 && LL[i].w) {
      var wi = -1, wt = pos - LYR_LEAD + 0.05;
      for (var q = 0; q < LL[i].w.length; q++) { if (LL[i].w[q].t <= wt) wi = q; else break; }
      if (i !== lyrIdx || wi !== lyrWord) {
        lyrWord = wi;
        Array.prototype.forEach.call(bigEl.querySelectorAll('.bx-lines .wd.now'), function (x) { x.classList.remove('now'); });   // only ever one word
        var pl = bigEl.querySelector('.bx-lines p[data-li="' + i + '"]');
        var nw = pl && wi >= 0 ? pl.querySelector('.wd[data-wi="' + wi + '"]') : null; if (nw) nw.classList.add('now');
      }
    } else if (lyrWord !== -1) { lyrWord = -1; Array.prototype.forEach.call(bigEl.querySelectorAll('.bx-lines .wd.now'), function (x) { x.classList.remove('now'); }); }
    if (i === lyrIdx) return;
    lyrIdx = i;
    var box = bigEl.querySelector('.bx-lyr'), list = bigEl.querySelector('.bx-lines'); if (!box || !list) return;
    var prev = list.querySelector('.cur'); if (prev) prev.classList.remove('cur');
    var cur = i >= 0 ? list.children[i] : null;
    if (cur) cur.classList.add('cur');
    var y = cur ? box.clientHeight * 0.42 - (cur.offsetTop + cur.offsetHeight / 2) : box.clientHeight * 0.42;
    list.style.transform = 'translateY(' + Math.round(y) + 'px)';
  }
  var lyricsTimer;
  function scheduleLyrics() {
    const running = bigOpen && lyricsOn && active() && live.media?.status === 'playing';
    if (running && !lyricsTimer) lyricsTimer = setInterval(tickLyrics, 50);
    if (!running) { clearInterval(lyricsTimer); lyricsTimer = null; }
  }

  var lyrWord = -1;
  function lyrOffLabel() { return (lyrOff > 0 ? '+' : '') + lyrOff.toFixed(1).replace('.', ',') + ' s'; }

  // ---------- big artwork: Windows only hands out a small thumbnail (150 px from browsers, 300 px from Spotify) ----------
  // The iTunes search (free, no account; only artist, title and album are sent) has the same cover at 1200 px.
  // Taken only when artist and title (or artist and album) match exactly, else the small one stays.
  var HIRES = {};
  function nrm(s) { return cleanTitle(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim(); }
  // ---------- experimental: the official music video's 30 s preview (iTunes) as a moving cover, muted, looped ----------
  // Off by default, per device. Only on an exact artist + title match; songs without a video keep the still cover.
  var MV = {}, mvOn = false;
  function videoFor(m) {
    if (!mvOn || !m || !m.title) return '';
    var k = lyrKey(m);
    if (!(k in MV)) lookupVideo(m, k);
    return MV[k] || '';
  }
  function lookupVideo(m, k) {
    MV[k] = '';
    var a = nrm(firstArtist(m.artist)), t = nrm(m.title);
    if (!a || !t) return;
    fetch('https://itunes.apple.com/search?media=music&entity=musicVideo&limit=10&term=' + encodeURIComponent(firstArtist(m.artist) + ' ' + cleanTitle(m.title)), { credentials: 'omit', referrerPolicy: 'no-referrer' })
      .then(function (r) { return r.ok ? r.json() : { results: [] }; })
      .then(function (j) {
        var hit = (j.results || []).filter(function (r) { var x = nrm(r.artistName || ''); return r.previewUrl && x && (x.indexOf(a) >= 0 || a.indexOf(x) >= 0) && nrm(r.trackName || '') === t; })[0];
        if (!hit) return;
        MV[k] = hit.previewUrl;
        if (live && live.media && lyrKey(live.media) === k) { bigSig = null; renderBig(); fullSig = null; renderFull(); }
      }).catch(function () { /* offline: the still cover stays */ });
  }
  // the video fades in over the cover once it really plays; it pauses with the music
  function videoHtml(src) { return src ? '<video class="mv" src="' + esc(src) + '" muted loop playsinline preload="metadata" disablepictureinpicture></video>' : ''; }
  function wireVideo(root) {
    var v = root.querySelector('video.mv'); if (!v) return;
    v.muted = true;
    v.addEventListener('playing', function () { v.classList.add('on'); });
    v.addEventListener('error', function () { v.remove(); });
    syncVideos();
  }
  // a video only runs while its card or the full screen is open and the music plays (no decoding in hidden cards)
  function syncVideos() {
    var m = live && live.media, playing = !!(m && m.status === 'playing');
    [[bigEl, bigOpen], [fullEl, fullOpen]].forEach(function (x) {
      var v = x[0] && x[0].querySelector('video.mv'); if (!v) return;
      var want = active() && playing && x[1];
      if (want && v.paused) { var p = v.play(); if (p && p.catch) p.catch(function () { /* autoplay refused: the still cover stays */ }); } else if (!want && !v.paused) v.pause();
    });
  }
  function artFor(m) {
    var k = lyrKey(m);
    if (!(k in HIRES)) lookupArt(m, k);
    return HIRES[k] || m.cover || '';
  }
  function lookupArt(m, k) {
    HIRES[k] = '';
    var a = nrm(firstArtist(m.artist)), t = nrm(m.title), al = nrm(m.album || '');
    if (!a || !t) return;
    var artistOk = function (r) { var x = nrm(r.artistName || ''); return x && (x.indexOf(a) >= 0 || a.indexOf(x) >= 0); };
    var search = function (term, entity) {
      return fetch('https://itunes.apple.com/search?media=music&limit=12&entity=' + entity + '&term=' + encodeURIComponent(term), { credentials: 'omit', referrerPolicy: 'no-referrer' })
        .then(function (r) { return r.ok ? r.json() : { results: [] }; }).then(function (j) { return j.results || []; });
    };
    search(firstArtist(m.artist) + ' ' + cleanTitle(m.title), 'song').then(function (list) {
      var hit = list.filter(function (r) { return artistOk(r) && nrm(r.trackName || '') === t; })[0] ||
        (al ? list.filter(function (r) { return artistOk(r) && nrm(r.collectionName || '') === al; })[0] : null);
      if (hit || !al) return hit;
      return search(firstArtist(m.artist) + ' ' + m.album, 'album').then(function (l2) { return l2.filter(function (r) { return artistOk(r) && nrm(r.collectionName || '') === al; })[0] || null; });
    }).then(function (hit) {
      var url = hit && hit.artworkUrl100 ? hit.artworkUrl100.replace(/\/\d+x\d+bb\.(jpg|png)$/, '/1200x1200bb.jpg') : '';
      if (!url) return;
      var img = new Image();
      img.onload = function () {
        HIRES[k] = url;
        if (live && live.media && lyrKey(live.media) === k) { bigSig = null; renderBig(); fullSig = null; renderFull(); }
      };
      img.src = url;   // shown only once it has loaded, so the picture never goes blank
    }).catch(function () { /* offline: the small cover stays */ });
  }

  // Only request large artwork while an expanded view is open.
  function renderBig() {
    if (!bigOpen) return;
    var m = live && live.media;
    if (!m || !m.title || m.status === 'stopped') { if (bigOpen) setBig(false); return; }
    var playing = m.status === 'playing';
    bigEl.classList.toggle('on', playing);
    if (lyricsOn && bigOpen) {
      fetchLyrics(m);
    }
    var L = LYR[lyrKey(m)], meas = lyricsOn && bigOpen && !!measured(m);
    var art = artFor(m), vid = videoFor(m);
    syncVideos();
    var sig = JSON.stringify([m.title, m.artist, m.album, m.app, m.status, vid, art, m.shuffle, m.repeat, m.canPrev, m.canNext, m.canToggle, m.canShuffle, m.canRepeat, m.canSeek, m.duration, lyricsOn, L ? L.state : '', meas]);
    if (bigSig === sig) return;
    bigSig = sig; lyrIdx = -1;
    var c = APP_COLOR[m.app] || '#f472b6', pos = mediaPos(m);
    bigEl.style.setProperty('--c', c);
    if (!m.cover) bigEl.style.setProperty('--ac', c); else pickAccent(m.cover);
    var rep = m.repeat === 'track' ? 'ph-repeat-once' : 'ph-repeat';
    bigEl.innerHTML =
      '<div class="bx-art' + (lyricsOn ? ' lyr' : '') + '">' +
        (art ? '<img class="bx-img" src="' + esc(art) + '" alt="" decoding="async">' : '<div class="bx-ph"><i class="ph ph-music-notes-simple"></i></div>') + videoHtml(vid) +
        (lyricsOn ? lyricsHtml(m) : '') +
        '<div class="bx-top"><span class="bx-app"><span class="eq"><i></i><i></i><i></i></span>' + esc(m.app || '') + '</span><span class="bx-tb">' +
          '<button type="button" class="bx-x' + (lyricsOn ? ' act' : '') + '" data-lyr title="' + (lyricsOn ? say('Hide lyrics', 'Songtext ausblenden') : say('Show lyrics', 'Songtext anzeigen')) + '"><i class="ph ph-microphone-stage"></i></button>' +
          '<button type="button" class="bx-x" data-full title="' + say('Large cover, full screen', 'Großes Cover, ganzer Bildschirm') + '"><i class="ph ph-arrows-out-simple"></i></button>' +
          '<button type="button" class="bx-x" data-close title="' + say('Close (Esc)', 'Schließen (Esc)') + '"><i class="ph ph-caret-down"></i></button></span></div>' +
        '<div class="bx-meta"><div class="bx-t">' + esc(m.title) + '</div><div class="bx-a">' + esc(m.artist || '') + '</div>' +
          (m.album ? '<div class="bx-al"><i class="ph ph-vinyl-record"></i>' + esc(m.album) + '</div>' : '') + '</div>' +
      '</div>' +
      '<div class="bx-body">' +
        (m.duration ? '<input class="bx-seek" type="range" min="0" max="' + Math.round(m.duration) + '" step="1" value="' + Math.round(pos) + '" data-seek aria-label="Position"' + (m.canSeek ? '' : ' disabled') + ' style="--p:' + (pos / m.duration * 100).toFixed(2) + '%">' +
          '<div class="bx-time"><span data-bx-pos>' + mmss(pos) + '</span><span>' + mmss(m.duration) + '</span></div>' : '') +
        '<div class="bx-ctl">' +
          '<button type="button" data-mc="shuffle" class="sm' + (m.shuffle ? ' act' : '') + '" title="' + say('Shuffle', 'Zufallswiedergabe') + '"' + (m.canShuffle ? '' : ' disabled') + '><i class="ph ph-shuffle"></i></button>' +
          '<button type="button" data-mc="prev" title="' + say('Previous', 'Zurück') + '"' + (m.canPrev ? '' : ' disabled') + '><i class="ph ph-skip-back"></i></button>' +
          '<button type="button" data-mc="toggle" class="main" title="' + (playing ? 'Pause' : say('Play', 'Abspielen')) + '"' + (m.canToggle ? '' : ' disabled') + '><i class="ph ' + (playing ? 'ph-pause' : 'ph-play') + '"></i></button>' +
          '<button type="button" data-mc="next" title="' + say('Next', 'Weiter') + '"' + (m.canNext ? '' : ' disabled') + '><i class="ph ph-skip-forward"></i></button>' +
          '<button type="button" data-mc="repeat" class="sm' + (m.repeat && m.repeat !== 'none' ? ' act' : '') + '" title="' + say('Repeat', 'Wiederholen') + '' + (m.repeat === 'track' ? say(': this song', ': dieser Titel') : m.repeat === 'list' ? say(': all', ': alle') : '') + '"' + (m.canRepeat ? '' : ' disabled') + '><i class="ph ' + rep + '"></i></button>' +
        '</div>' +
      '</div>';
    wireVideo(bigEl);
    place(); tickLyrics();
  }
  // ---------- full screen, like Spotify's: the cover as large as the screen allows, the title big beside it, ----------
  // the cover blurred behind everything; the controls fade out when nothing moves for a few seconds
  var fullEl = document.createElement('div');
  fullEl.id = 'npf'; fullEl.setAttribute('role', 'dialog'); fullEl.setAttribute('aria-label', 'Now playing, full screen');
  shadow.appendChild(fullEl);
  ['pointerdown', 'wheel', 'touchstart', 'dblclick'].forEach(function (ev) { fullEl.addEventListener(ev, function (e) { e.stopPropagation(); }, { passive: true }); });
  var fullOpen = false, fullSig = null, fullArt = '', idleT = 0;
  function fullWake() {
    fullEl.classList.remove('idle'); clearTimeout(idleT);
    idleT = setTimeout(function () { if (fullOpen && !seeking) fullEl.classList.add('idle'); }, 3200);
  }
  function setFull(on) {
    var m = live && live.media;
    on = !!(on && m && m.title);
    if (on === fullOpen) return;
    seeking = false;
    fullOpen = on; poll();
    host.classList.toggle('np-full', on);
    if (on) {
      if (bigOpen) setBig(false);
      fullSig = null; fullArt = ''; renderFull();
      fullEl.classList.add('show'); void fullEl.offsetWidth; fullEl.classList.add('vis');
      fullWake();
    } else {
      fullEl.classList.remove('vis'); clearTimeout(idleT); syncVideos();
      setTimeout(function () { if (!fullOpen) { fullEl.classList.remove('show', 'idle'); fullEl.innerHTML = ''; } }, REDUCED_M ? 0 : 380);
    }
  }
  function renderFull() {
    if (!fullOpen) return;
    var m = live && live.media;
    if (!m || !m.title || m.status === 'stopped') { setFull(false); return; }
    var playing = m.status === 'playing', art = artFor(m), vid = videoFor(m);
    fullEl.classList.toggle('on', playing);
    var sig = JSON.stringify([m.title, m.artist, m.album, m.app, m.status, art, vid, !!(m.spotify && m.spotify.elsewhere), m.canPrev, m.canNext, m.canToggle, m.canSeek, m.duration, m.shuffle, m.repeat, m.canShuffle, m.canRepeat]);
    if (fullSig === sig) return;
    fullSig = sig;
    var c = APP_COLOR[m.app] || '#f472b6', pos = mediaPos(m), rep = m.repeat === 'track' ? 'ph-repeat-once' : 'ph-repeat';
    fullEl.style.setProperty('--c', c);
    fullEl.style.setProperty('--ac', bigEl.style.getPropertyValue('--ac') || c);
    var swap = fullArt && art !== fullArt; fullArt = art;
    fullEl.innerHTML =
      '<div class="nf-bg">' + (art ? '<img src="' + esc(art) + '" alt="">' : '') + '</div>' +
      '<button type="button" class="bx-x nf-x" data-nfclose title="' + say('Smaller (Esc)', 'Verkleinern (Esc)') + '"><i class="ph ph-arrows-in-simple"></i></button>' +
      '<div class="nf-in">' +
        '<div class="nf-art' + (swap ? ' swap' : '') + '">' + (art ? '<img src="' + esc(art) + '" alt="Cover: ' + esc(m.album || m.title) + '" decoding="async">' : '<i class="ph ph-music-notes-simple"></i>') + videoHtml(vid) + '</div>' +
        '<div class="nf-meta">' +
          '<div class="bx-app nf-app"><span class="eq"><i></i><i></i><i></i></span>' + esc(m.app || '') + (m.spotify && m.spotify.elsewhere ? say(' · on another device', ' · auf einem anderen Gerät') : '') +
            (m.spotify && m.spotify.url ? '<a class="nf-sp" href="' + esc(m.spotify.url) + '" target="_blank" rel="noopener noreferrer" title="' + say('Open in Spotify', 'In Spotify öffnen') + '"><i class="ph ph-spotify-logo"></i></a>' : '') + '</div>' +
          '<div class="nf-t">' + esc(m.title) + '</div>' +
          '<div class="nf-a">' + esc(m.artist || '') + '</div>' +
          (m.album ? '<div class="nf-al"><i class="ph ph-vinyl-record"></i>' + esc(m.album) + '</div>' : '') +
          '<div class="nf-prog">' +
            (m.duration ? '<input class="bx-seek" type="range" min="0" max="' + Math.round(m.duration) + '" step="1" value="' + Math.round(pos) + '" data-seek aria-label="Position"' + (m.canSeek ? '' : ' disabled') + ' style="--p:' + (pos / m.duration * 100).toFixed(2) + '%">' +
              '<div class="bx-time"><span data-nf-pos>' + mmss(pos) + '</span><span>' + mmss(m.duration) + '</span></div>' : '') +
            '<div class="bx-ctl nf-ctl">' +
              '<button type="button" data-mc="shuffle" class="sm' + (m.shuffle ? ' act' : '') + '" title="' + say('Shuffle', 'Zufallswiedergabe') + '"' + (m.canShuffle ? '' : ' disabled') + '><i class="ph ph-shuffle"></i></button>' +
              '<button type="button" data-mc="prev" title="' + say('Previous', 'Zurück') + '"' + (m.canPrev ? '' : ' disabled') + '><i class="ph ph-skip-back"></i></button>' +
              '<button type="button" data-mc="toggle" class="main" title="' + (playing ? 'Pause' : say('Play', 'Abspielen')) + '"' + (m.canToggle ? '' : ' disabled') + '><i class="ph ' + (playing ? 'ph-pause' : 'ph-play') + '"></i></button>' +
              '<button type="button" data-mc="next" title="' + say('Next', 'Weiter') + '"' + (m.canNext ? '' : ' disabled') + '><i class="ph ph-skip-forward"></i></button>' +
              '<button type="button" data-mc="repeat" class="sm' + (m.repeat && m.repeat !== 'none' ? ' act' : '') + '" title="' + say('Repeat', 'Wiederholen') + '"' + (m.canRepeat ? '' : ' disabled') + '><i class="ph ' + rep + '"></i></button>' +
            '</div></div></div></div>';
    wireVideo(fullEl);
  }
  function syncFullPos() {
    var m = live && live.media;
    if (!fullOpen || !m || !m.duration || seeking) return;
    var pos = mediaPos(m), sk = fullEl.querySelector('[data-seek]'), t = fullEl.querySelector('[data-nf-pos]');
    if (sk) { sk.value = Math.round(pos); sk.style.setProperty('--p', (pos / m.duration * 100).toFixed(2) + '%'); }
    if (t) t.textContent = mmss(pos);
  }
  fullEl.addEventListener('click', function (e) {
    e.stopPropagation(); fullWake();
    if (e.target.closest('[data-nfclose]')) { setFull(false); return; }
    var b = e.target.closest('[data-mc]'); if (b && !b.disabled) mediaCmd(b.getAttribute('data-mc'));
  });
  fullEl.addEventListener('input', function (e) {
    if (!e.target.matches('[data-seek]')) return;
    seeking = true; var t = fullEl.querySelector('[data-nf-pos]'); if (t) t.textContent = mmss(+e.target.value);
    e.target.style.setProperty('--p', (e.target.value / e.target.max * 100) + '%');
  });
  fullEl.addEventListener('change', function (e) { if (e.target.matches('[data-seek]')) { seeking = false; mediaCmd('seek', +e.target.value); } });
  ['pointermove', 'pointerdown', 'keydown'].forEach(function (ev) { fullEl.addEventListener(ev, fullWake, { passive: true }); });
  window.addEventListener('keydown', function (e) {
    if (!fullOpen) return;
    if (e.key === 'Escape') { e.stopImmediatePropagation(); e.preventDefault(); setFull(false); }
    else if (e.key === ' ' && !/INPUT|TEXTAREA/.test(e.target.tagName)) { e.preventDefault(); e.stopImmediatePropagation(); mediaCmd('toggle'); fullWake(); }
  }, true);

  function tickMedia() {
    if (document.hidden) return;
    syncFullPos();
    var m = live && live.media;
    if (!m || !m.duration) return;
    var pos = mediaPos(m), f = npEl.querySelector('[data-np-fill]'), t = npEl.querySelector('[data-np-pos]');
    if (f) f.style.transform = 'scaleX(' + (pos / m.duration).toFixed(4) + ')';
    const time = mmss(pos) + ' / ' + mmss(m.duration);
    if (t && t.textContent !== time) t.textContent = time;
    if (bigOpen) syncBigPos();
  }
  function syncBigPos() {
    var m = live && live.media;
    if (!m || !m.duration || seeking) return;
    var pos = mediaPos(m), sk = bigEl.querySelector('[data-seek]'), bt = bigEl.querySelector('[data-bx-pos]');
    if (sk) { sk.value = Math.round(pos); sk.style.setProperty('--p', (pos / m.duration * 100).toFixed(2) + '%'); }
    if (bt) bt.textContent = mmss(pos);
  }
  var mediaBusy = false, mediaHold = null;
  // a live.js written just before the click still shows the old state; keep the optimistic one until the agent agrees
  function holdMedia() {
    var m = live && live.media, h = mediaHold;
    if (!h || !m) return;
    if (Date.now() > h.until || m.title !== h.title || m.status === h.status) { mediaHold = null; return; }
    m.status = h.status; m.position = h.position; m.at = h.at;
  }
  // between two songs the player briefly reports nothing (or "stopped"): keep the last song for a few seconds,
  // so the bar and the open player card (with lyrics) stay put instead of closing
  var lastMedia = null, goneAt = 0;
  function bridgeMedia() {
    var m = live && live.media, gone = !m || !m.title || m.status === 'stopped';
    if (!gone) { lastMedia = m; goneAt = 0; return; }
    if (!lastMedia) return;
    if (!goneAt) goneAt = Date.now();
    if (Date.now() - goneAt < 5000) live.media = lastMedia;
    else lastMedia = null;
  }
  function mediaCmd(a, arg) {
    if (mediaBusy) return;
    mediaBusy = true; setTimeout(function () { mediaBusy = false; }, 350);
    var m = live && live.media;
    if (a === 'toggle' && m) { // feel instant; live.js confirms it a moment later
      if (m.status === 'playing') { m.position = mediaPos(m); m.status = 'paused'; } else { m.status = 'playing'; m.at = new Date().toISOString(); }
      mediaHold = { until: Date.now() + 4000, title: m.title, status: m.status, position: m.position, at: m.at };
      npSig = null; bigSig = null; fullSig = null; renderMedia(); updatePlayback();
    } else if (a === 'seek' && m) { m.position = arg; m.at = new Date().toISOString(); tickMedia(); }
    else if (a === 'shuffle' && m) { m.shuffle = !m.shuffle; bigSig = null; renderBig(); fullSig = null; renderFull(); }
    else if (a === 'repeat' && m) { m.repeat = m.repeat === 'list' ? 'track' : m.repeat === 'track' ? 'none' : 'list'; bigSig = null; renderBig(); fullSig = null; renderFull(); }
    post({type:'musicCommand',action:a,seconds:arg || 0});
  }
  // On the desktop the player is only there while music plays. After a stop it stays a moment, so it can be started again.
  function rest() {
    const m = live.media;
    if (always || arranging || bigOpen || fullOpen || m && m.title && m.status === 'playing') {
      clearTimeout(restTimer); restTimer = 0; fade?.cancel(); fade = null;
      if (!resting) return;
      resting = false; changed();
      if (!REDUCED_M) npEl.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400, easing: 'ease-out' });
    } else if (!resting && !restTimer) restTimer = setTimeout(() => {
      if (!REDUCED_M) fade = npEl.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 400, easing: 'ease-in', fill: 'forwards' });
      restTimer = setTimeout(() => { restTimer = 0; resting = true; changed(); fade?.cancel(); fade = null; }, 400);
    }, 8000);
  }
  function renderMedia() {
    rest();
    var m = live && live.media;
    var show = !!(m && m.title && m.status !== 'stopped');
    npEl.classList.toggle('show', show);
    renderBig(); renderFull();
    if (!show && npSig === 'empty') return;
    if (!show) { npSig = 'empty'; npEl.classList.remove('on'); npEl.innerHTML = '<div class="empty">♫ &nbsp; Waiting for media</div>'; if (bigOpen) setBig(false); if (fullOpen) setFull(false); return; }
    var playing = m.status === 'playing';
    npEl.classList.toggle('on', playing);
    var sig = JSON.stringify([m.title, m.artist, m.app, m.status, m.coverVersion || m.cover, m.canPrev, m.canNext, m.canToggle, m.duration]);
    if (npSig === sig) return;
    npSig = sig;
    var c = APP_COLOR[m.app] || '#f472b6', pos = mediaPos(m);
    npEl.style.setProperty('--c', c);
    npEl.innerHTML =
      '<div class="cv" data-np-full title="' + say('Large cover, full screen', 'Großes Cover, ganzer Bildschirm') + '">' + (m.cover ? '<img src="' + esc(m.cover) + '" alt="">' : '<i class="ph ph-music-notes-simple"></i>') + '<span class="cv-x"><i class="ph ph-arrows-out-simple"></i></span></div>' +
      '<div class="np-i"><div class="np-t" title="' + esc(m.title) + '">' + esc(m.title) + '</div>' +
        '<div class="np-a"><span class="eq"><i></i><i></i><i></i></span><span class="np-s">' + esc([m.artist, m.app].filter(Boolean).join(' · ')) + '</span>' +
        (m.duration ? '<span class="np-tm" data-np-pos>' + mmss(pos) + ' / ' + mmss(m.duration) + '</span>' : '') + '</div></div>' +
      '<div class="np-ctl">' +
        '<button type="button" data-mc="prev" title="' + say('Previous', 'Zurück') + '"' + (m.canPrev ? '' : ' disabled') + '><i class="ph ph-skip-back"></i></button>' +
        '<button type="button" class="main" data-mc="toggle" title="' + (playing ? 'Pause' : say('Play', 'Abspielen')) + '"' + (m.canToggle ? '' : ' disabled') + '><i class="ph ' + (playing ? 'ph-pause' : 'ph-play') + '"></i></button>' +
        '<button type="button" data-mc="next" title="' + say('Next', 'Weiter') + '"' + (m.canNext ? '' : ' disabled') + '><i class="ph ph-skip-forward"></i></button></div>' +
      (m.duration ? '<i class="np-line"><i data-np-fill style="transform:scaleX(' + (pos / m.duration).toFixed(4) + ')"></i></i>' : '');
  }

  function measured(m) {
    const lines = LYR[lyrKey(m)]?.synced;
    return lines?.some(line => line.w) ? lines : null;
  }

  function active() { return enabled && !paused && !document.hidden; }

  function place() {
    if (!bigOpen) return;
    const rect = slot.getBoundingClientRect();
    const w = bigEl.offsetWidth, h = bigEl.offsetHeight;
    const left = Math.max(w/2+12, Math.min(innerWidth-w/2-12, rect.left+rect.width/2));
    const top = rect.top >= h+24 ? rect.top-h-12 : Math.min(innerHeight-h-12,rect.bottom+12);
    bigEl.style.left = left+'px';
    bigEl.style.top = Math.max(12,top)+'px';
  }

  // The page itself may see a lower ratio than the screen really has (render-scale.js).
  const pixelRatio = () => window.arkuzo?.pixelRatio ? arkuzo.pixelRatio() : devicePixelRatio;
  function poll() {
    if (!active()) return;
    const r = bigEl.getBoundingClientRect(), d = pixelRatio();
    post({type:'musicPoll', knownCover:live.media?.coverVersion || 0, expanded:bigOpen, full:fullOpen, lyrics:bigOpen && lyricsOn,
      x:r.x*d,y:r.y*d,w:r.width*d,h:r.height*d});
  }

  // Four steps a second: an endless animation here would redraw the desktop at the full monitor rate while music plays.
  function tickBars(playing) {
    npEl.querySelectorAll('.eq i').forEach(bar => { bar.style.transform = playing && !REDUCED_M ? 'scaleY(' + (.3 + .7 * Math.random()).toFixed(2) + ')' : ''; });
  }

  function updatePlayback() {
    const playing = active() && live.media?.status === 'playing';
    if (playing && !progressTimer) progressTimer = setInterval(() => { tickMedia(); tickBars(true); },250);
    if (!playing) { clearInterval(progressTimer); progressTimer = null; tickBars(false); }
    scheduleLyrics();
    syncVideos();
    if (active()) { tickMedia(); tickLyrics(); }
  }

  function lifecycle() {
    clearInterval(pollTimer);
    host.classList.toggle('music-paused', !active());
    if (active()) { poll(); pollTimer = setInterval(poll,1000); }
    updatePlayback();
  }

  let drag, pressed, plainY, hovered;
  function pointer(m) {
    const d = pixelRatio(), x = m.x/d, y = m.y/d;
    if (fullOpen) fullWake();
    const el = shadow.elementFromPoint(x,y);
    const target = el?.closest('button,.cv');
    if (target !== hovered) {
      hovered?.classList.remove('music-hover');
      target?.classList.add('music-hover');
      hovered = target;
    }
    if (m.phase === 'down') {
      pressed = el?.closest('#np, #npx, #npf') ? el : null;
      if (!pressed && bigOpen) setBig(false);
      drag = pressed?.closest('[data-seek]:enabled');
      plainY = pressed?.closest('.bx-lyr.plain') ? y : null;
    }
    if (drag) {
      const r = drag.getBoundingClientRect();
      drag.value = (x-r.x)/r.width*drag.max;
      drag.dispatchEvent(new Event('input',{bubbles:true}));
      if (m.phase === 'up') drag.dispatchEvent(new Event('change',{bubbles:true}));
    } else if (pressed && plainY != null) {
      pressed.closest('.bx-lyr.plain').scrollTop += plainY-y;
      plainY = y;
    } else if (m.phase === 'up' && pressed && pressed === el) {
      pressed.click();
    }
    if (m.phase === 'up') { drag = pressed = null; plainY = null; }
  }

  window.chrome?.webview?.addEventListener('message', e => {
    const m = e.data;
    if (m?.type === 'arranging') { arranging = !!m.on; rest(); }
    if (!active() || !m) return;
    if (m.type === 'musicLeave') { hovered?.classList.remove('music-hover'); hovered = null; }
    if (m.type === 'musicCancel') { seeking = false; pressed = drag = null; }
    if (m.type === 'musicDismiss') { seeking = false; pressed = drag = null; setBig(false); }
    if (m.type === 'musicPointer') pointer(m);
    if (m.type === 'musicKey') {
      if (m.key === 'Escape') { if (fullOpen) setFull(false); else setBig(false); }
      if (m.key === ' ' && fullOpen) { mediaCmd('toggle'); fullWake(); }
    }
    if (m.type !== 'musicState') return;
    if (m.media?.spotify && !/^https:\/\/open\.spotify\.com\/track\/[A-Za-z0-9]+$/.test(m.media.spotify.url)) delete m.media.spotify.url;
    if (m.media?.coverVersion && m.media.coverVersion === live.media?.coverVersion && !m.media.cover) {
      m.media.cover = live.media.cover;
    }
    live.media = m.media;
    for (const cache of [LYR, HIRES, MV]) {
      const keys = Object.keys(cache);
      if (keys.length > 32) delete cache[keys[0]];
    }
    if (m.media && m.lines?.length) {
      LYR[lyrKey(m.media)] = {state:'ok',synced:m.lines,local:true};
      bigSig = null;
      lyrIdx = -2;
    }
    bridgeMedia(); holdMedia(); renderMedia(); updatePlayback();
  });
  document.addEventListener('visibilitychange', lifecycle);
  window.arkuzo?.onPause(value => { paused = value; lifecycle(); });
  renderMedia();
  return {place, media: () => live.media, resting: () => resting, configure(cfg) {
    always = !!cfg.musicAlways;
    rest();
    if (german !== (cfg.language === 'de')) {
      german = !german;
      npEl.setAttribute('aria-label', say('Now playing', 'Läuft gerade'));
      npSig = bigSig = fullSig = null;
      renderMedia();
    }
    if (mvOn !== !!cfg.musicVideo) {
      mvOn = !!cfg.musicVideo;
      bigSig = fullSig = null;
      renderMedia();
    }
    enabled = !!cfg.showMusic;
    if (!enabled) { setBig(false); setFull(false); }
    lifecycle();
  }};
};
