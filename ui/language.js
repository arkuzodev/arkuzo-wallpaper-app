/* Shows the window in German. The page is written in English; texts are exchanged as they appear, see lang/de.js. */
(function () {
  'use strict';
  var german = window.arkuzoGerman, patterns, observer = null;
  var ATTRIBUTES = ['title', 'placeholder', 'aria-label'];
  window.untranslated = {};     // for tests/language.py

  function translate(text) {
    var core = text.replace(/\s+/g, ' ').trim();
    if (!/[A-Za-z]{2}/.test(core)) return text;
    var to = Object.prototype.hasOwnProperty.call(german.text, core) ? german.text[core] : null;
    for (var i = 0; to === null && i < patterns.length; i++) {
      var m = patterns[i][0].exec(core);
      if (m) to = patterns[i][1].replace(/\$(\d)/g, function (all, n) { return translate(m[n]); });
    }
    if (to === null) {
      window.untranslated[core] = true;
      return text;
    }
    return text.match(/^\s*/)[0] + to + text.match(/\s*$/)[0];
  }

  function visit(node) {
    if (node.nodeType === 3) {
      var t = translate(node.data);
      if (t !== node.data) node.data = t;
      return;
    }
    if (node.nodeType !== 1 || /^(SCRIPT|STYLE|CODE|IFRAME)$/.test(node.tagName)) return;
    ATTRIBUTES.forEach(function (a) { attribute(node, a); });
    if (node.translate === false) return;      // names the user or a theme author chose
    for (var c = node.firstChild; c; c = c.nextSibling) visit(c);
  }

  function attribute(node, name) {
    var v = node.getAttribute(name);
    if (!v) return;
    var t = translate(v);
    if (t !== v) node.setAttribute(name, t);
  }

  function start() {
    patterns = german.patterns.map(function (p) { return [new RegExp(p[0]), p[1]]; });
    document.documentElement.lang = 'de';
    visit(document.body);
    observer = new MutationObserver(function (changes) {
      changes.forEach(function (c) {
        if (c.type === 'attributes') attribute(c.target, c.attributeName);
        else if (c.type === 'characterData') { if (!c.target.parentElement || c.target.parentElement.closest('[translate=no]') === null) visit(c.target); }
        else if (c.target.closest('[translate=no]') === null) c.addedNodes.forEach(visit);
      });
      observer.takeRecords();     // our own changes
    });
    observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRIBUTES });
  }

  /* The app decides; the last choice is remembered so that the window does not open in the other language first. */
  window.setLanguage = function (language) {
    try { localStorage.setItem('language', language); } catch (e) {}
    if (language === 'de' && !observer) start();
    else if (language !== 'de' && observer) location.reload();
  };
  try { if (localStorage.getItem('language') === 'de') start(); } catch (e) {}
})();
