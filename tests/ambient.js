// node tests/ambient.js: the window color taken from a picture.
var assert = require('assert'), fs = require('fs'), path = require('path');
global.window = {};
global.document = { documentElement: { style: {} } };
eval(fs.readFileSync(path.join(__dirname, '..', 'ui', 'ambient.js'), 'utf8').replace(/^\uFEFF/, ''));
function picture(list) { return [].concat.apply([], list.map(function (c) { return c.concat(255); })); }
function fill(n, c) { return Array.apply(null, Array(n)).map(function () { return c; }); }
var grey = window.pictureTint(picture(fill(100, [128, 128, 128])));
assert.strictEqual(grey.strength, 0, 'grey has no color');
assert.strictEqual(window.pictureTint(picture(fill(100, [255, 255, 255]))).strength, 0);
assert.strictEqual(window.pictureTint(picture(fill(100, [0, 0, 0]))).strength, 0);
var orange = window.pictureTint(picture(fill(80, [30, 30, 32]).concat(fill(20, [255, 110, 20]))));
assert(orange.hue > 30 && orange.hue < 75 && orange.strength > .5, JSON.stringify(orange));
var blue = window.pictureTint(picture(fill(100, [40, 80, 200])));
assert(blue.hue > 245 && blue.hue < 285, JSON.stringify(blue));
console.log('ambient: ok');
