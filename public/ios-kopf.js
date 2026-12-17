/* iOS-27-Kopfstreifen (11.12.2026): Ab iOS 27 legt das System in installierten
   Web-Apps eine weiche Unschärfe über die obersten ~40pt. Ein deckendes, fest
   positioniertes Element ganz oben schaltet das ab (iOS nimmt dessen Farbe und
   zeichnet eine feste Statusleiste). Die Farbe wird laufend aus dem Inhalt direkt
   darunter gelesen, passt also zu Hell/Dunkel und jeder Kopfzeile von selbst.
   Nur im App-Modus (display-mode: standalone) und nur im obersten Fenster. */
(function () {
  "use strict";
  if (window.__iosKopf) return;
  window.__iosKopf = 1;
  try { if (window.top !== window.self) return; } catch (e) { return; }
  var mq = window.matchMedia ? window.matchMedia("(display-mode: standalone)") : null;
  var istApp = function () { return (mq && mq.matches) || window.navigator.standalone === true; };
  var d = document, el = null, letzte = "", geplant = false;

  function rgba(s) {
    var m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?/.exec(s || "");
    if (!m) return null;
    var a = m[4] === undefined ? 1 : (m[4].slice(-1) === "%" ? parseFloat(m[4]) / 100 : parseFloat(m[4]));
    return [+m[1], +m[2], +m[3], a];
  }
  function dunkel() {
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
  }
  function farbe() {
    var x = Math.round(window.innerWidth / 2), y = 14;
    var stapel = d.elementsFromPoint ? d.elementsFromPoint(x, y) : [];
    stapel = stapel.concat([d.body, d.documentElement]);
    var r = 0, g = 0, b = 0, a = 0, gesehen = [];
    for (var i = 0; i < stapel.length && a < 0.99; i++) {
      var e = stapel[i];
      if (!e || e === el || gesehen.indexOf(e) >= 0) continue;
      gesehen.push(e);
      var c = rgba(getComputedStyle(e).backgroundColor);
      if (!c || c[3] <= 0) continue;
      var w = (1 - a) * c[3];
      r += c[0] * w; g += c[1] * w; b += c[2] * w; a += w;
    }
    if (a < 0.99) {
      var meta = d.querySelector('meta[name="theme-color"]');
      var f = meta && rgba(hexZuRgb(meta.getAttribute("content")));
      if (!f) f = dunkel() ? [0, 0, 0, 1] : [255, 255, 255, 1];
      var rest = 1 - a;
      r += f[0] * rest; g += f[1] * rest; b += f[2] * rest;
    }
    return "rgb(" + Math.round(r) + "," + Math.round(g) + "," + Math.round(b) + ")";
  }
  function hexZuRgb(h) {
    h = (h || "").trim();
    if (/^#[0-9a-f]{3}$/i.test(h)) h = "#" + h[1] + h[1] + h[2] + h[2] + h[3] + h[3];
    if (!/^#[0-9a-f]{6}$/i.test(h)) return h;
    return "rgb(" + parseInt(h.substr(1, 2), 16) + "," + parseInt(h.substr(3, 2), 16) + "," + parseInt(h.substr(5, 2), 16) + ")";
  }
  function aktualisieren() {
    geplant = false;
    if (!el) return;
    if (!istApp()) { el.style.display = "none"; return; }
    el.style.display = "block";
    var f = farbe();
    if (f !== letzte) { letzte = f; el.style.backgroundColor = f; }
  }
  function planen() {
    if (geplant) return;
    geplant = true;
    (window.requestAnimationFrame || setTimeout)(aktualisieren);
  }
  function start() {
    if (el || !d.body) return;
    el = d.createElement("div");
    el.id = "ios-kopf-streifen";
    el.setAttribute("aria-hidden", "true");
    var s = el.style;
    s.position = "fixed"; s.top = "0"; s.left = "0"; s.right = "0";
    s.width = "100%"; s.height = "11px"; s.pointerEvents = "none";
    s.zIndex = "2147483647"; s.display = "none"; s.margin = "0"; s.padding = "0"; s.border = "0";
    d.body.appendChild(el);
    aktualisieren();
    window.addEventListener("scroll", planen, { passive: true, capture: true });
    window.addEventListener("resize", planen);
    window.addEventListener("pageshow", planen);
    d.addEventListener("visibilitychange", planen);
    if (mq && mq.addEventListener) mq.addEventListener("change", planen);
    if (window.matchMedia) {
      var mqd = window.matchMedia("(prefers-color-scheme: dark)");
      if (mqd.addEventListener) mqd.addEventListener("change", planen);
    }
    if (window.MutationObserver) {
      var mo = new MutationObserver(planen);
      var opt = { attributes: true, attributeFilter: ["class", "style", "data-theme", "data-modus", "data-thema"] };
      mo.observe(d.documentElement, opt);
      mo.observe(d.body, opt);
      new MutationObserver(function (l) {
        for (var i = 0; i < l.length; i++) if (l[i].target !== el) { planen(); return; }
      }).observe(d.body, { childList: true });
    }
    d.addEventListener("click", function () { setTimeout(planen, 60); setTimeout(planen, 400); }, true);
    setInterval(function () { if (!d.hidden) planen(); }, 2000);
    setTimeout(planen, 300); setTimeout(planen, 1200);
  }
  if (d.readyState === "loading") d.addEventListener("DOMContentLoaded", start);
  else start();
})();
