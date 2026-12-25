/* The clock styles of the Clock widget. The desktop, the preview and the picker all draw them from here.
   Everything is sized in em: 1em is 10px at normal size. Nothing moves, so a clock costs one drawing per minute. */
(function () {
  'use strict';
  var FACES = [
    ['Swiss', 'swiss'], ['Hairline', 'hairline'], ['Soft', 'soft'], ['Wide', 'wide'], ['Tall', 'tall'],
    ['Mono', 'mono'], ['Editorial', 'editorial'], ['Book', 'book'], ['Deco', 'deco'], ['Two weights', 'duo'],
    ['Stacked', 'stack'], ['Outline', 'outline'], ['Stencil', 'stencil'], ['Dots', 'dots'], ['Segments', 'led'],
    ['Flip board', 'flip'], ['In words', 'words'], ['Dial', 'dial'], ['Ring', 'ring'], ['Day line', 'day']
  ];
  var FONTS = [
    ['Jakarta', 'plus-jakarta-sans', '300 700'], ['Jost', 'jost', '200 700'], ['Inter Tight', 'inter-tight', '700'], ['Anton', 'anton', '400'], ['Bodoni', 'bodoni-moda', '400'],
    ['Book', 'instrument-serif', '400'], ['Unbounded', 'unbounded', '400'], ['Quicksand', 'quicksand', '500'], ['Barlow', 'barlow-condensed', '300'],
    ['Mono', 'dm-mono', '300'], ['Doto', 'doto', '800'], ['Archivo', 'archivo-black', '400'], ['Stencil', 'big-shoulders-stencil', '700'], ['Deco', 'poiret-one', '400']
  ];

  var CSS = [
    '.cf { --sh: 0 0 0; --tile: #15171b; --font: "Arkuzo Jakarta", "Segoe UI", sans-serif; display: flex; flex-direction: column; align-items: flex-start; width: max-content; padding: .8em; font: 400 calc(10px * var(--s, 1))/1 var(--font); color: #fff; white-space: nowrap; text-shadow: 0 0 .4em rgb(var(--sh) / .3), 0 .1em 1.8em rgb(var(--sh) / .45); }',
    '.cf.dark { --sh: 255 255 255; --tile: #f3f3f0; }',
    '.cf[data-align=center] { align-items: center; text-align: center; } .cf[data-align=right] { align-items: flex-end; text-align: right; }',
    '.cf b, .cf i { font-weight: inherit; font-style: normal; }',
    '.cf-t { display: flex; font-size: 8em; text-box: trim-both cap alphabetic; } .cf-t i { margin: 0 .04em; }',
    '.cf-d { margin-top: .95em; font-size: 1.6em; font-weight: 500; text-box: trim-both cap alphabetic; text-shadow: 0 0 .2em rgb(var(--sh) / .5), 0 0 .9em rgb(var(--sh) / .5); }',
    '.cf svg { display: block; overflow: visible; fill: none; stroke: currentColor; filter: drop-shadow(0 .1em .5em rgb(var(--sh) / .35)); }',

    '.cf-swiss { --font: "Arkuzo Inter Tight", "Segoe UI", sans-serif; .cf-t { font-size: 8.4em; font-weight: 700; letter-spacing: -.045em; i { position: relative; top: -.09em; } } .cf-d { font-weight: 700; } }',
    '.cf-hairline { --font: "Arkuzo Jost", sans-serif; .cf-t { font-size: 10.4em; font-weight: 200; letter-spacing: -.02em; } .cf-d { font-weight: 400; font-size: 1.7em; } }',
    '.cf-soft { --font: "Arkuzo Quicksand", sans-serif; .cf-t { font-size: 8.8em; font-weight: 500; letter-spacing: -.03em; } .cf-d { font-size: 1.7em; } }',
    '.cf-wide { .cf-t { font-family: "Arkuzo Unbounded", sans-serif; font-size: 5.8em; } }',
    '.cf-tall { --font: "Arkuzo Barlow", sans-serif; .cf-t { font-size: 13em; font-weight: 300; letter-spacing: -.01em; } .cf-d { font-weight: 300; font-size: 2.3em; } }',
    '.cf-mono { --font: "Arkuzo Mono", Consolas, monospace; .cf-t { font-weight: 300; font-size: 7.4em; letter-spacing: -.03em; i { margin: 0 -.12em; } } .cf-d { font-weight: 300; font-size: 1.6em; } }',
    '.cf-editorial { --font: "Arkuzo Bodoni", Georgia, serif; .cf-t { font-size: 9em; letter-spacing: -.02em; } .cf-d { font: 400 2.1em/1 "Arkuzo Book", Georgia, serif; } }',
    '.cf-book { --font: "Arkuzo Book", Georgia, serif; .cf-t { font-size: 10em; letter-spacing: -.03em; } .cf-d { font-weight: 400; font-size: 2.1em; } }',
    '.cf-deco { --font: "Arkuzo Deco", sans-serif; .cf-t { font-size: 9.4em; } .cf-d { font: 400 1.7em/1 "Arkuzo Jost", sans-serif; } }',
    '.cf-duo { --font: "Arkuzo Jost", sans-serif; .cf-t { font-size: 9em; letter-spacing: -.02em; b { font-weight: 700; } i { width: .1em; margin: 0; visibility: hidden; } b:last-child { font-weight: 200; } } }',
    '.cf-stack { .cf-t { flex-direction: column; align-items: inherit; gap: .1em; font: 400 11em/1 "Arkuzo Anton", Impact, sans-serif; text-box: normal; i { display: none; } b { text-box: trim-both cap alphabetic; } } }',
    '.cf-outline { .cf-t { font-family: "Arkuzo Archivo", Arial Black, sans-serif; font-size: 8em; letter-spacing: -.02em; i { width: .1em; margin: 0; visibility: hidden; }',
    '  b:last-child { color: transparent; -webkit-text-stroke: .022em var(--ink, #fff); text-shadow: none; filter: drop-shadow(0 .02em .08em rgb(var(--sh) / .45)); } } }',
    '.cf-stencil { .cf-t { font: 700 10em/1 "Arkuzo Stencil", Impact, sans-serif; i { margin: 0 .07em; } } }',
    '.cf-dots { .cf-t { font: 800 9.4em/1 "Arkuzo Doto", Consolas, monospace; letter-spacing: -.02em; i { width: .1em; margin: 0 .08em 0 .1em; color: transparent; text-shadow: none; background: radial-gradient(closest-side, var(--ink) 90%, transparent) 0 42% / .1em .1em no-repeat, radial-gradient(closest-side, var(--ink) 90%, transparent) 0 64% / .1em .1em no-repeat; } } }',
    '.cf-led { svg { height: 6.4em; } .off { opacity: .13; } }',
    '.cf-flip { .cf-t { font: 700 7.2em/1 "Arkuzo Inter Tight", sans-serif; letter-spacing: -.03em; text-box: normal; text-shadow: none; gap: .09em; i { display: none; }',
    '  b { position: relative; min-width: 1.5em; padding: .3em .16em; border-radius: .16em; text-align: center; background: linear-gradient(rgb(255 255 255 / .09), rgb(255 255 255 / .02) 50%, transparent 50%) var(--tile); box-shadow: 0 .06em .3em rgb(0 0 0 / .35); }',
    '  span { display: block; text-box: trim-both cap alphabetic; } b::after { content: ""; position: absolute; left: 0; right: 0; top: calc(50% - .01em); height: .02em; background: rgb(0 0 0 / .55); } } }',
    '.cf-words { .cf-t { flex-direction: column; align-items: inherit; gap: .3em; font-size: 4.6em; font-weight: 700; letter-spacing: -.035em; text-box: normal; b { text-box: trim-both cap alphabetic; } b + b { font-weight: 300; } } .cf-d { margin-top: 1.5em; } }',
    '.cf-dial, .cf-ring { .cf-d { align-self: center; } }',
    '.cf-dial { svg { width: 17em; } }',
    '.cf-ring { --font: "Arkuzo Jost", sans-serif; .cf-r { display: grid; place-items: center; > * { grid-area: 1 / 1; } } svg { width: 17em; } .cf-t { font-size: 5em; font-weight: 400; } }',
    '.cf-day { --font: "Arkuzo Jost", sans-serif; svg { width: 24em; margin-top: 1.7em; } .cf-t { font-size: 8.6em; font-weight: 300; letter-spacing: -.02em; } }'
  ].join('\n');

  var EN = ['Twelve', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
  var DE = ['null', 'eins', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun', 'zehn', 'elf', 'zwölf', 'dreizehn', 'vierzehn', 'fünfzehn', 'sechzehn', 'siebzehn', 'achtzehn', 'neunzehn'];
  var EN10 = ['', '', 'twenty', 'thirty', 'forty', 'fifty'], DE10 = ['', '', 'zwanzig', 'dreißig', 'vierzig', 'fünfzig'];

  function german(n) {
    if (n < 20) return DE[n];
    return (n % 10 ? (n % 10 === 1 ? 'ein' : DE[n % 10]) + 'und' : '') + DE10[n / 10 | 0];
  }
  // English speakers say the time in twelve hours, whatever their clock shows.
  function words(h, m, de) {
    if (de) {
      var hour = (h === 1 ? 'ein' : german(h)) + ' Uhr';
      return [hour[0].toUpperCase() + hour.slice(1), m ? german(m) : ''];
    }
    var min = m < 10 ? 'oh ' + EN[m].toLowerCase() : m < 20 ? EN[m].toLowerCase() : EN10[m / 10 | 0] + (m % 10 ? '-' + EN[m % 10].toLowerCase() : '');
    return [EN[h % 12], m ? min : 'o’clock'];
  }

  // Seven segments on a 56 x 100 field: top, upper right, lower right, bottom, lower left, upper left, middle.
  var SEGMENTS = ['M9 5l5-5h28l5 5-5 5H14z', 'M51 9l5 5v29l-5 5-5-5V14z', 'M51 52l5 5v29l-5 5-5-5V57z', 'M9 95l5-5h28l5 5-5 5H14z', 'M5 52l5 5v29l-5 5-5-5V57z', 'M5 9l5 5v29l-5 5-5-5V14z', 'M9 50l5-5h28l5 5-5 5H14z'];
  var LIT = [63, 6, 91, 79, 102, 109, 125, 7, 127, 111];
  function led(h, m) {
    var x = 0, s = '';
    (h + ':' + m).split('').forEach(function (c) {
      if (c === ':') { s += '<path d="M' + (x + 2) + ' 27h10v10h-10zM' + (x + 2) + ' 63h10v10h-10z"/>'; x += 28; return; }
      SEGMENTS.forEach(function (d, i) { s += '<path' + (LIT[c] >> i & 1 ? '' : ' class="off"') + ' transform="translate(' + x + ')" d="' + d + '"/>'; });
      x += 70;
    });
    return '<svg viewBox="0 0 ' + (x - 14) + ' 100" style="fill:currentColor;stroke:none">' + s + '</svg>';
  }

  function line(angle, from, to, width, more) {
    return '<path d="M100 ' + (100 - from) + 'V' + (100 - to) + '" stroke-width="' + width + '" transform="rotate(' + angle + ' 100 100)" ' + (more || '') + '/>';
  }
  function dial(h, m) {
    var s = '<circle cx="100" cy="100" r="99" stroke="none" style="fill:var(--tile)" opacity=".5"/>';
    for (var i = 0; i < 60; i++) s += i % 5 ? line(i * 6, 90, 86, 1.2, 'opacity=".5"') : line(i * 6, 90, i % 15 ? 80 : 74, 3);
    return '<svg viewBox="0 0 200 200" stroke-linecap="round">' + s + line(h % 12 * 30 + m / 2, 0, 46, 7) + line(m * 6, 0, 72, 4) + '<circle cx="100" cy="100" r="6" fill="currentColor" stroke="none"/></svg>';
  }
  function ring(m) {
    return '<svg viewBox="0 0 200 200" stroke-width="6" stroke-linecap="round"><circle cx="100" cy="100" r="96" opacity=".25"/>' +
      (m ? '<circle cx="100" cy="100" r="96" pathLength="60" stroke-dasharray="' + m + ' 60" transform="rotate(-90 100 100)"/>' : '') + '</svg>';
  }
  function day(h, m) {
    var x = (h * 60 + m) / 6, s = '';
    for (var i = 0; i <= 24; i++) s += '<path d="M' + i * 10 + ' ' + (i % 6 ? 6 : 2) + 'V12" opacity="' + (i * 10 <= x ? 1 : .35) + '"/>';
    return '<svg viewBox="0 0 240 14" stroke-width="1.5" stroke-linecap="round">' + s + '<path d="M' + x + ' -2V14" stroke-width="4"/></svg>';
  }

  var registered = false;
  window.arkuzoClock = {
    faces: FACES,
    css: CSS,
    slug: function (name) { return (FACES.find(function (f) { return f[0] === name; }) || [])[1]; },
    // The browser fetches a font only once a visible clock uses it.
    fonts: function (url) {
      if (registered) return;
      registered = true;
      FONTS.forEach(function (f) {
        document.fonts.add(new FontFace('Arkuzo ' + f[0], 'url("' + url(f[1] + '.woff2') + '")', { weight: f[2], display: 'swap' }));
      });
    },
    // The hour is a text, so it can be "9" or "09". date: the finished text, or nothing.
    draw: function (el, slug, now, hour, date, options) {
      var h = now.getHours(), m = now.getMinutes(), mm = (m < 10 ? '0' : '') + m;
      var color = /^#[0-9a-f]{6}$/i.test(options.color) ? options.color : '';
      var dark = color && [.3, .59, .11].reduce(function (sum, k, i) { return sum + k * parseInt(color.substr(1 + i * 2, 2), 16); }, 0) < 90;
      var time = '<div class="cf-t"><b><span>' + hour + '</span></b><i>:</i><b><span>' + mm + '</span></b></div>', html = time;
      if (slug === 'words') html = '<div class="cf-t">' + words(h, m, options.german).map(function (w) { return w && '<b>' + w + '</b>'; }).join('') + '</div>';
      if (slug === 'led') html = led(hour, mm);
      if (slug === 'dial') html = dial(h, m);
      if (slug === 'ring') html = '<div class="cf-r">' + ring(m) + time + '</div>';
      if (slug === 'day') html = time + day(h, m);
      el.className = 'cf cf-' + slug + (dark ? ' dark' : '');
      el.style.color = color;
      el.style.setProperty('--ink', color || '#fff');
      el.innerHTML = html;
      if (!date) return;
      var d = document.createElement('div');
      d.className = 'cf-d';
      d.textContent = date;
      el.appendChild(d);
    }
  };
})();
