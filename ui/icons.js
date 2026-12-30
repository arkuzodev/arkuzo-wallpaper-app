/* All small icons, 16 x 16 with one stroke. An element with data-icon="name" shows one in front of its text, in its text colour.
   They are masks, so code that writes a new text into a button does not remove its icon. */
(function () {
  'use strict';
  var ICONS = {
    // pages
    library: '<rect x="2" y="3" width="12" height="10" rx="2"/><path d="M2.4 11.3l3.1-3 2.3 2.1 2.4-2.6 3.4 3.3"/><circle cx="5.4" cy="6" r=".9"/>',
    widgets: '<rect x="2" y="2.5" width="5.2" height="5.2" rx="1.4"/><rect x="8.8" y="2.5" width="5.2" height="3.2" rx="1.2"/><rect x="2" y="9.3" width="5.2" height="4.2" rx="1.4"/><rect x="8.8" y="7.3" width="5.2" height="6.2" rx="1.4"/>',
    workshop: '<path d="M3 7.2v5.3a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V7.2M2.2 5.4L3.4 2.5h9.2l1.2 2.9a1.9 1.9 0 0 1-3.8.1 2 2 0 0 1-4 0 1.9 1.9 0 0 1-3.8-.1z"/>',
    settings: '<path d="M2 4.6h6M11.6 4.6H14M2 11.4h2.4M8 11.4h6"/><circle cx="9.8" cy="4.6" r="1.8"/><circle cx="6.2" cy="11.4" r="1.8"/>',
    gear: '<circle cx="8" cy="8" r="2.1"/><path d="M6.8 1.9h2.4l.4 1.8 1.2.7 1.8-.6 1.2 2.1-1.4 1.2v1.8l1.4 1.2-1.2 2.1-1.8-.6-1.2.7-.4 1.8H6.8l-.4-1.8-1.2-.7-1.8.6-1.2-2.1 1.4-1.2V7.1L2.2 5.9l1.2-2.1 1.8.6 1.2-.7z"/>',
    // actions
    add: '<path d="M8 3v10M3 8h10"/>',
    check: '<path d="M3.2 8.4l3.1 3.1 6.5-7"/>',
    select: '<rect x="2.2" y="2.2" width="11.6" height="11.6" rx="2.6"/><path d="M5.2 8.2l2 2 3.7-4.2"/>',
    refresh: '<path d="M13 8a5 5 0 1 1-1.6-3.7M13.2 1.8v3h-3"/>',
    download: '<path d="M8 2.3v7.6M5 7.2l3 2.9 3-2.9M2.8 11v2.6h10.4V11"/>',
    share: '<path d="M8 10V2.5M5.2 5L8 2.3 10.8 5M3 9.5V13h10V9.5"/>',
    rename: '<path d="M3 13l.6-2.8 7-7a1.2 1.2 0 0 1 1.7 0l.5.5a1.2 1.2 0 0 1 0 1.7l-7 7L3 13z"/>',
    trash: '<path d="M2.5 4.2h11M6.2 4V2.6h3.6V4M4 4.4l.6 9h6.8l.6-9M6.7 6.8v4.2M9.3 6.8v4.2"/>',
    arrange: '<path d="M8 2v12M2 8h12M6.2 3.8L8 2l1.8 1.8M6.2 12.2L8 14l1.8-1.8M3.8 6.2L2 8l1.8 1.8M12.2 6.2L14 8l-1.8 1.8"/>',
    archive: '<path d="M2.2 3h11.6v3H2.2zM3.2 6v7h9.6V6M6.4 8.6h3.2"/>',
    sunrise: '<path d="M1.7 12.6h12.6M4.4 12.6a3.6 3.6 0 0 1 7.2 0M8 2.4v3.4M6.3 4l1.7-1.7L9.7 4M2.6 7.6l1.1 1M13.4 7.6l-1.1 1"/>',
    save: '<path d="M4 2.3h8v11.4L8 10.9l-4 2.8z"/>',
    outside: '<path d="M6.5 3.2H3v9.8h9.8V9.5M9.3 2.8h3.9v3.9M13 3L7.6 8.4"/>',
    // what a theme is and does
    all: '<rect x="2.3" y="2.3" width="4.6" height="4.6" rx="1.2"/><rect x="9.1" y="2.3" width="4.6" height="4.6" rx="1.2"/><rect x="2.3" y="9.1" width="4.6" height="4.6" rx="1.2"/><rect x="9.1" y="9.1" width="4.6" height="4.6" rx="1.2"/>',
    star: '<path d="M8 2l1.8 3.8 4.2.6-3 2.9.7 4.1L8 11.4l-3.7 2 .7-4.1-3-2.9 4.2-.6z"/>',
    starred: '<path fill="#000" d="M8 2l1.8 3.8 4.2.6-3 2.9.7 4.1L8 11.4l-3.7 2 .7-4.1-3-2.9 4.2-.6z"/>',
    person: '<circle cx="8" cy="5.2" r="2.7"/><path d="M2.8 13.6c.5-2.8 2.5-4 5.2-4s4.7 1.2 5.2 4"/>',
    logo: '<path d="M8 2l5.2 3v6L8 14l-5.2-3V5zM2.8 5L8 8l5.2-3M8 8v6"/>',
    folder: '<path d="M2 12.6V3.8h4.2l1.5 1.7H14v7.1z"/>',
    film: '<rect x="2" y="3" width="12" height="10" rx="1.8"/><path d="M6.7 6v4l3.3-2z"/>',
    location: '<path d="M8 14s4.6-4 4.6-7.4a4.6 4.6 0 0 0-9.2 0C3.4 10 8 14 8 14z"/><circle cx="8" cy="6.6" r="1.6"/>',
    weather: '<path d="M4.8 12.8h6.6a2.6 2.6 0 0 0 .3-5.2 3.9 3.9 0 0 0-7.5.8 2.2 2.2 0 0 0 .6 4.4z"/><path d="M3 5.6a3 3 0 0 1 3.3-2.7"/>',
    clock: '<circle cx="8" cy="8" r="5.8"/><path d="M8 4.7V8l2.2 1.5"/>',
    sun: '<circle cx="8" cy="8" r="2.7"/><path d="M8 1.7v1.4M8 12.9v1.4M1.7 8h1.4M12.9 8h1.4M3.5 3.5l1 1M11.5 11.5l1 1M12.5 3.5l-1 1M4.5 11.5l-1 1"/>',
    rain: '<path d="M4.8 9.3h6.6a2.5 2.5 0 0 0 .3-5 3.7 3.7 0 0 0-7.2.7 2.2 2.2 0 0 0 .3 4.3zM5.3 11.5l-.7 2M8.3 11.5l-.7 2M11.3 11.5l-.7 2"/>',
    snow: '<path d="M8 2v12M2.8 5l10.4 6M13.2 5L2.8 11M6.4 3L8 4.5 9.6 3M6.4 13L8 11.5 9.6 13"/>',
    wind: '<path d="M2 6.2h7.3a1.9 1.9 0 1 0-1.7-2.7M2 9h10.2a1.9 1.9 0 1 1-1.7 2.7M2 11.8h4.8"/>',
    mist: '<path d="M2.5 4.5h8M5 7h8.5M2.5 9.5h7.5M6 12h7"/>',
    lightning: '<path d="M9.2 1.8L3.8 9h3.7l-.7 5.2L12.2 7H8.5z"/>',
    waves: '<path d="M1.8 6.3c1.5-1.6 2.7-1.6 4.1 0s2.7 1.6 4.2 0 2.7-1.6 4.1 0M1.8 10.5c1.5-1.6 2.7-1.6 4.1 0s2.7 1.6 4.2 0 2.7-1.6 4.1 0"/>',
    ring: '<circle cx="8" cy="8" r="5.8"/><circle cx="8" cy="8" r="2.6"/>',
    sparks: '<path d="M6.3 3.2l1.1 3 3 1.1-3 1.1-1.1 3-1.1-3-3-1.1 3-1.1zM12 9.8l.6 1.5 1.5.6-1.5.6-.6 1.5-.6-1.5-1.5-.6 1.5-.6z"/>',
    search: '<circle cx="7" cy="7" r="4.3"/><path d="M10.3 10.3l3.2 3.2"/>',
    volume: '<path d="M2.5 6.2v3.6h2.3L8 12.6V3.4L4.8 6.2z"/><path d="M10.4 5.9a3 3 0 0 1 0 4.2M12.3 4a5.6 5.6 0 0 1 0 8"/>',
    music: '<path d="M6 11.8V4l7-1.5v7.8"/><circle cx="4.3" cy="11.8" r="1.7"/><circle cx="11.3" cy="10.3" r="1.7"/>',
    palette: '<path d="M8 2a6 6 0 1 0 0 12c1.2 0 1.6-.9 1.2-1.8-.5-1.2.2-2.2 1.5-2.2h1.2A2.1 2.1 0 0 0 14 7.8C14 4.6 11.3 2 8 2z"/><circle cx="5.3" cy="7.6" r=".7"/><circle cx="7.3" cy="5" r=".7"/><circle cx="10.4" cy="5.4" r=".7"/>',
    camera: '<path d="M8 1.9l5.3 3v6.2L8 14.1l-5.3-3V4.9z"/><circle cx="8" cy="8" r="2"/>',
    zoom: '<circle cx="7" cy="7" r="4.5"/><path d="M10.4 10.4l3.4 3.4M5.2 7h3.6M7 5.2v3.6"/>',
    train: '<rect x="3.6" y="2.2" width="8.8" height="8.8" rx="2"/><path d="M3.6 7h8.8M5.3 11l-1.5 2.8M10.7 11l1.5 2.8M6 9h.1M9.9 9h.1"/>',
    speed: '<path d="M3.7 12.5a5.9 5.9 0 1 1 8.6 0M8 8.7l2.6-2.9"/><circle cx="8" cy="8.7" r="1"/>',
    slider: '<path d="M2 8h3.4M9.6 8H14"/><circle cx="7.5" cy="8" r="2.1"/>',
    toggle: '<rect x="1.8" y="4.5" width="12.4" height="7" rx="3.5"/><circle cx="10.7" cy="8" r="1.6"/>',
    list: '<path d="M5.7 4h7.8M5.7 8h7.8M5.7 12h7.8M2.5 4h.1M2.5 8h.1M2.5 12h.1"/>',
    text: '<path d="M3.2 4.6V3h9.6v1.6M8 3v10M6.2 13h3.6"/>',
    // settings
    display: '<rect x="1.8" y="2.5" width="12.4" height="8.5" rx="1.6"/><path d="M8 11v2.5M5.3 13.5h5.4"/>',
    language: '<circle cx="8" cy="8" r="5.9"/><path d="M2.1 8h11.8M8 2.1c1.7 1.7 2.5 3.6 2.5 5.9S9.7 12.2 8 13.9C6.3 12.2 5.5 10.3 5.5 8S6.3 3.8 8 2.1z"/>',
    pause: '<rect x="3.8" y="3" width="2.8" height="10" rx=".9"/><rect x="9.4" y="3" width="2.8" height="10" rx=".9"/>',
    plug: '<path d="M5.5 2v3M10.5 2v3M3.8 5h8.4v2.6a4.2 4.2 0 0 1-8.4 0zM8 11.8V14"/>',
    power: '<path d="M8 2v5.5M4.7 4.2a5.3 5.3 0 1 0 6.6 0"/>',
    hidden: '<path d="M2 2.5l12 11M6 4.1A6.8 6.8 0 0 1 8 3.8c3.7 0 6 4.2 6 4.2a11 11 0 0 1-1.9 2.3M9.5 11.9a5.7 5.7 0 0 1-1.5.2C4.3 12.1 2 8 2 8a11 11 0 0 1 2.2-2.6"/>',
    shield: '<path d="M8 1.9l5 1.9v3.9c0 3-1.9 5.2-5 6.4-3.1-1.2-5-3.4-5-6.4V3.8z"/>',
    battery: '<rect x="1.8" y="4.7" width="10.9" height="6.6" rx="1.6"/><path d="M14.5 7v2M4 7v2M6.3 7v2"/>',
    shuffle: '<path d="M2 4.7h2.3c3.4 0 3.7 6.6 7.4 6.6H14M2 11.3h2.3c1.1 0 1.9-.7 2.5-1.6M9.2 6.3c.6-.9 1.4-1.6 2.5-1.6H14M12.3 2.9L14 4.7l-1.7 1.8M12.3 9.5l1.7 1.8-1.7 1.8"/>',
    moon: '<path d="M13.3 9.7A5.8 5.8 0 1 1 6.3 2.7a4.7 4.7 0 0 0 7 7z"/>',
    branch: '<circle cx="4.5" cy="3.7" r="1.7"/><circle cx="4.5" cy="12.3" r="1.7"/><circle cx="11.5" cy="5.2" r="1.7"/><path d="M4.5 5.4v5.2M11.5 6.9c0 2.2-2.8 2.5-5.8 3.2"/>',
    report: '<path d="M4 1.9h5.2L12.5 5v9.1H4zM9 2v3.3h3.4M6.2 8.2h4.1M6.2 11h4.1"/>',
    size: '<path d="M9.5 2.5h4v4M6.5 13.5h-4v-4M13.3 2.7L9 7M2.7 13.3L7 9"/>',
    opacity: '<path d="M8 2.1s4.4 4.3 4.4 7.3a4.4 4.4 0 0 1-8.8 0C3.6 6.4 8 2.1 8 2.1z"/><path d="M8 11.5a2.2 2.2 0 0 0 2.2-2.1"/>'
  };

  var css = '';
  Object.keys(ICONS).forEach(function (name) {
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" stroke="#000" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">' + ICONS[name] + '</svg>';
    css += '[data-icon=' + name + ']{--icon:url("data:image/svg+xml,' + encodeURIComponent(svg) + '")}';
  });
  var sheet = document.createElement('style');
  sheet.textContent = css;
  document.head.appendChild(sheet);

  // Themes name their options freely, so every option gets an icon: by a word in its id, else by its kind.
  var WORDS = [
    [/location/, 'location'], [/rainbow|color|tint|palette|^theme$/, 'palette'], [/^time|clock|day/, 'clock'], [/lightning|storm/, 'lightning'], [/weather|cloud|nebula/, 'weather'],
    [/^rain|intensity/, 'rain'], [/snow/, 'snow'], [/wind/, 'wind'], [/mist|fog|haze/, 'mist'], [/wave|water|turbulence|fountain/, 'waves'], [/ring|pulse|core/, 'ring'],
    [/spark|ember|star|firefl|bloom|glow/, 'sparks'], [/^light/, 'sun'], [/music|sensitiv|bass|audio/, 'music'], [/zoom/, 'zoom'], [/camera|angle|orbit|parallax/, 'camera'],
    [/train/, 'train'], [/fps|speed|rate/, 'speed'], [/interval|delay/, 'clock'], [/opacity/, 'opacity'], [/size|scale|layout/, 'size']
  ];
  var KINDS = { range: 'slider', number: 'slider', checkbox: 'toggle', color: 'palette', 'color-picker': 'palette', location: 'location', text: 'text' };
  window.optionIcon = function (id, type) {
    var word = WORDS.find(function (w) { return w[0].test(String(id).toLowerCase()); });
    return word ? word[1] : KINDS[type] || 'list';
  };
})();
