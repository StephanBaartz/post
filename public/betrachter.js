// Post – Anhang-Betrachter (2.12.0, 19.12.2026): jede Datei am Telefon öffnen, zoomen, lesen.
// PDF (auch Office/iWork als PDF) über den pdf.js-Viewer: scharf bei jedem Zoom, Textauswahl, Links, Suche, Passwort.
// Bilder (auch HEIC/TIFF/BMP), Text/Markdown/Code, Tabellen (CSV), Audio/Video, Archive, angehängte Mails, Termine, Kontakte, HTML.
// Gesten: zwei Finger zoomen, Doppeltipp zoomt, seitlich wischen = nächster Anhang, nach unten ziehen = schließen. Rechner: Pfeile, Esc, +/−, Strg+Mausrad.
import { api, el, sym, knopf, menue, meldung, fehler, groesse } from './hilfen.js';
import { Z } from './app.js';

let pdfjs = null, pdfWeb = null;
const istIOSApp = () => /iPhone|iPad/.test(navigator.userAgent) && (navigator.standalone === true || matchMedia('(display-mode: standalone)').matches);
const istTelefon = () => matchMedia('(pointer: coarse)').matches;
export const teilUrl = (mailId, a) => `/api/teil/${mailId}/${encodeURIComponent(a.teil)}`;
const mitParam = (url, p) => { const q = new URLSearchParams(); for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== null && v !== '') q.set(k, v === true ? '1' : v); const s = q.toString(); return s ? url + (url.includes('?') ? '&' : '?') + s : url; };

// Art nur nach Name/Typ (für Symbole und Vorschauen in der Mail); der Betrachter fragt den Server, der den Inhalt prüft.
export function artVon(a) {
  const endung = (String(a.name || '').split('.').pop() || '').toLowerCase(), t = String(a.typ || '').toLowerCase();
  if (/pdf/.test(t) || endung === 'pdf') return 'pdf';
  if (/^image\/(png|jpe?g|gif|webp|avif)/.test(t) || ['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif'].includes(endung)) return 'bild';
  if (/^image\/(heic|heif|tiff|bmp)/.test(t) || ['heic', 'heif', 'tif', 'tiff', 'bmp'].includes(endung)) return 'foto';
  if (['doc', 'docx', 'odt', 'rtf', 'pages', 'dotx'].includes(endung) || /word|opendocument\.text|rtf/.test(t)) return 'doc';
  if (['xls', 'xlsx', 'ods', 'numbers', 'xlsm'].includes(endung) || /sheet|excel/.test(t)) return 'xls';
  if (['ppt', 'pptx', 'odp', 'key', 'pps', 'ppsx'].includes(endung) || /presentation|powerpoint/.test(t)) return 'ppt';
  if (['csv', 'tsv'].includes(endung)) return 'csv';
  if (/^text\/plain/.test(t) || ['txt', 'log', 'md', 'json', 'xml'].includes(endung)) return 'text';
  if (/zip|compressed|rar|7z|tar|gzip/.test(t) || ['zip', 'rar', '7z', 'tar', 'gz', 'tgz'].includes(endung)) return 'zip';
  if (/^video\//.test(t) || ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi', '3gp'].includes(endung)) return 'video';
  if (/^audio\//.test(t) || ['mp3', 'm4a', 'wav', 'aac', 'ogg', 'opus', 'flac', 'amr'].includes(endung)) return 'audio';
  if (/calendar/.test(t) || ['ics', 'ical'].includes(endung)) return 'ics';
  if (/vcard/.test(t) || endung === 'vcf') return 'vcf';
  if (/rfc822/.test(t) || endung === 'eml') return 'eml';
  if (/^image\//.test(t)) return 'bild0';
  return '';
}
export const ansehbar = () => true;   // seit 2.12.0 öffnet jeder Anhang im Betrachter (Unbekanntes als Karte mit Teilen)
export const alsPdfVorschau = a => ['doc', 'ppt'].includes(artVon(a));

// Herunterladen: in der iPhone-App über das Teilen-Menü (dort „In Dateien sichern“), sonst normal
export async function laden(mailId, a, url) {
  url = url || teilUrl(mailId, a);
  if (istIOSApp() && navigator.canShare) return teilen(url, a.name, a.typ);
  const x = el('a', { href: url, download: a.name }); document.body.append(x); x.click(); x.remove();
}
async function teilen(url, name, typ) {
  const m = meldung('Wird vorbereitet …', { dauer: 30000 });
  try {
    const b = await (await fetch(url)).blob(); m.weg();
    const datei = new File([b], name, { type: typ || b.type || 'application/octet-stream' });
    if (navigator.canShare?.({ files: [datei] })) { await navigator.share({ files: [datei] }).catch(x => { if (x.name !== 'AbortError') throw x; }); return; }
    const x = el('a', { href: URL.createObjectURL(b), download: name }); document.body.append(x); x.click(); x.remove();
  } catch (e) { m.weg(); fehler(e); }
}
export async function inWolke(mailId, a) {
  try { const r = await api('/api/ablegen', { daten: { id: mailId, teil: a.teil } }); meldung('Abgelegt: ' + r.pfad, { dauer: 4500 }); } catch (e) { fehler(e); }
}

async function pdfBibliothek() { if (!pdfjs) { pdfjs = await import('/lib/pdfjs/pdf.min.mjs'); pdfjs.GlobalWorkerOptions.workerSrc = '/lib/pdfjs/pdf.worker.min.mjs'; } return pdfjs; }
const PDF_OPT = { cMapUrl: '/lib/pdfjs-cmaps/', cMapPacked: true, standardFontDataUrl: '/lib/pdfjs-fonts/', isEvalSupported: false };
const pdfOeffnen = async daten => (await pdfBibliothek()).getDocument({ data: daten, ...PDF_OPT }).promise;
async function viewerBibliothek() {
  if (!pdfWeb) {
    globalThis.pdfjsLib = await pdfBibliothek();
    if (!document.querySelector('link[data-pdf-viewer]')) document.head.append(el('link', { rel: 'stylesheet', href: '/lib/pdfjs-web/pdf_viewer.css', 'data-pdf-viewer': '1' }));
    pdfWeb = await import('/lib/pdfjs-web/pdf_viewer.mjs');
  }
  return pdfWeb;
}

// PDF (und Office als PDF) gleich in der Mail zeigen: die ersten Seiten, sobald die Vorschau ins Bild kommt. Tipp = Vollbild.
const VORSCHAU_SEITEN = 2;
export function pdfVorschau(mail, a, { gross, mehr: mehrMenue } = {}) {
  const url = mitParam(teilUrl(mail.id, a), alsPdfVorschau(a) ? { als: 'pdf', inline: true } : { inline: true });
  const seiten = el('div', { class: 'pv-seiten' }, el('div', { class: 'pv-warten' }, el('span', { class: 'laden-punkt klein' }), alsPdfVorschau(a) ? 'Vorschau wird erstellt …' : 'PDF wird geladen …'));
  const info = el('span', { class: 'pv-info' });
  const endung = (a.name.split('.').pop() || '').toLowerCase().slice(0, 4);
  const box = el('div', { class: 'pdf-vorschau' }, el('div', { class: 'pv-kopf' }, el('span', { class: 'anhang-symbol ' + (artVon(a) === 'pdf' ? 'pdf' : artVon(a)), text: endung }), el('b', { text: a.name }), info,
    el('button', { class: 'knopf grau', title: 'Groß ansehen', onclick: () => gross?.() }, sym('gross', 16)), mehrMenue ? el('button', { class: 'knopf grau', title: 'Mehr', onclick: e => mehrMenue(e.currentTarget) }, sym('mehr', 16)) : null), seiten);
  let gestartet = false;
  const start = async () => {
    if (gestartet) return; gestartet = true;
    try {
      const r = await fetch(url); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).fehler || 'Nicht abrufbar');
      const doc = await pdfOeffnen(await r.arrayBuffer()); if (!box.isConnected) { doc.destroy(); return; }
      const breite = Math.max(240, Math.min((seiten.clientWidth || 600) - 20, 720)), dpr = Math.min(devicePixelRatio || 1, 2);
      seiten.replaceChildren();
      for (let nr = 1; nr <= Math.min(doc.numPages, VORSCHAU_SEITEN); nr++) {
        const seite = await doc.getPage(nr); const roh = seite.getViewport({ scale: 1 }); const vp = seite.getViewport({ scale: breite / roh.width * dpr });
        const c = el('canvas', { class: 'pv-seite', width: Math.floor(vp.width), height: Math.floor(vp.height), title: 'Groß ansehen', onclick: () => gross?.() });
        seiten.append(c); await seite.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      }
      info.textContent = doc.numPages === 1 ? '1 Seite' : `${doc.numPages} Seiten`;
      if (doc.numPages > VORSCHAU_SEITEN) box.append(el('button', { class: 'pv-mehr', text: `Alle ${doc.numPages} Seiten ansehen`, onclick: () => gross?.() }));
      doc.destroy();
    } catch (e) {
      seiten.replaceChildren(el('div', { class: 'pv-warten' }, /passwor/i.test(e.name + e.message) ? 'Mit Passwort geschützt – zum Öffnen antippen.' : 'Vorschau nicht möglich – zum Öffnen antippen.'));
      seiten.firstChild.onclick = () => gross?.();
    }
  };
  if ('IntersectionObserver' in window) { const io = new IntersectionObserver(e => { if (e.some(x => x.isIntersecting)) { io.disconnect(); start(); } }, { rootMargin: '400px' }); requestAnimationFrame(() => io.observe(box)); }
  else setTimeout(start, 50);
  return box;
}

// ───────── Gesten: Zoom-Fläche für Bilder und HTML (Transform), mit Verschieben, Doppeltipp, Strg+Rad ─────────
function zoomFlaeche(rahmen, inhalt, { max = 8, aenderung } = {}) {
  let s = 1, x = 0, y = 0, anim = 0;
  const setzen = (ns, nx, ny, sanft) => {
    const r = rahmen.getBoundingClientRect(), w = inhalt.offsetWidth * ns, h = inhalt.offsetHeight * ns;
    // nicht über den Rand hinaus schieben (kleiner als der Rahmen → mittig)
    const bx = w <= r.width ? (r.width - w) / 2 - (r.width - inhalt.offsetWidth) / 2 : Math.min(Math.max(nx, r.width - w - (r.width - inhalt.offsetWidth) / 2), -(r.width - inhalt.offsetWidth) / 2);
    const by = h <= r.height ? (r.height - h) / 2 - (r.height - inhalt.offsetHeight) / 2 : Math.min(Math.max(ny, r.height - h - (r.height - inhalt.offsetHeight) / 2), -(r.height - inhalt.offsetHeight) / 2);
    s = ns; x = ns === 1 ? 0 : bx; y = ns === 1 ? 0 : by;
    inhalt.style.transition = sanft ? 'transform .22s ease' : 'none';
    inhalt.style.transform = `translate(${x}px, ${y}px) scale(${s})`;
    aenderung?.(s);
  };
  // Punkt (px, py) im Rahmen bleibt beim Zoomen an derselben Stelle
  const zoomUm = (ns, px, py, sanft) => {
    ns = Math.min(max, Math.max(1, ns));
    const r = rahmen.getBoundingClientRect(), ox = r.left + (r.width - inhalt.offsetWidth) / 2, oy = r.top + (r.height - inhalt.offsetHeight) / 2;
    const ix = (px - ox - x) / s, iy = (py - oy - y) / s;
    setzen(ns, px - ox - ix * ns, py - oy - iy * ns, sanft);
  };
  let p0 = null, letzterTipp = 0, tippOrt = null;
  rahmen.addEventListener('touchstart', e => {
    if (e.touches.length === 2) { const [a, b] = e.touches; p0 = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), s, mx: (a.clientX + b.clientX) / 2, my: (a.clientY + b.clientY) / 2, x, y }; }
    else if (e.touches.length === 1) { p0 = { pan: true, sx: e.touches[0].clientX, sy: e.touches[0].clientY, x, y }; }
  }, { passive: true });
  rahmen.addEventListener('touchmove', e => {
    if (!p0) return;
    if (e.touches.length === 2 && p0.d) {
      e.preventDefault();
      const [a, b] = e.touches, d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), mx = (a.clientX + b.clientX) / 2, my = (a.clientY + b.clientY) / 2;
      const r = rahmen.getBoundingClientRect(), ox = r.left + (r.width - inhalt.offsetWidth) / 2, oy = r.top + (r.height - inhalt.offsetHeight) / 2;
      const ns = Math.min(max * 1.2, Math.max(0.7, p0.s * d / p0.d)), ix = (p0.mx - ox - p0.x) / p0.s, iy = (p0.my - oy - p0.y) / p0.s;
      s = ns; x = mx - ox - ix * ns; y = my - oy - iy * ns; inhalt.style.transition = 'none'; inhalt.style.transform = `translate(${x}px, ${y}px) scale(${s})`;
    } else if (e.touches.length === 1 && p0.pan && s > 1.01) {
      e.preventDefault();
      x = p0.x + e.touches[0].clientX - p0.sx; y = p0.y + e.touches[0].clientY - p0.sy; inhalt.style.transition = 'none'; inhalt.style.transform = `translate(${x}px, ${y}px) scale(${s})`;
    }
  }, { passive: false });
  rahmen.addEventListener('touchend', e => {
    if (p0?.d && e.touches.length < 2) { setzen(Math.min(max, Math.max(1, s)), x, y, true); p0 = null; return; }
    if (p0?.pan && e.touches.length === 0) {
      const t = e.changedTouches[0], bewegt = Math.hypot(t.clientX - p0.sx, t.clientY - p0.sy) > 10;
      if (s > 1.01 && bewegt) setzen(s, x, y, true);
      if (!bewegt) {
        const jetzt = Date.now();
        if (jetzt - letzterTipp < 320 && tippOrt && Math.hypot(t.clientX - tippOrt.x, t.clientY - tippOrt.y) < 40) { e.preventDefault(); zoomUm(s > 1.2 ? 1 : 2.6, t.clientX, t.clientY, true); letzterTipp = 0; }
        else { letzterTipp = jetzt; tippOrt = { x: t.clientX, y: t.clientY }; }
      }
      p0 = null;
    }
  });
  rahmen.addEventListener('dblclick', e => { if (istTelefon()) return; zoomUm(s > 1.2 ? 1 : 2.6, e.clientX, e.clientY, true); });
  rahmen.addEventListener('wheel', e => {
    if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoomUm(s * Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY); }
    else if (s > 1.01) { e.preventDefault(); setzen(s, x - e.deltaX, y - e.deltaY); }
  }, { passive: false });
  let maus = null;
  rahmen.addEventListener('mousedown', e => { if (s > 1.01 && e.button === 0) { maus = { sx: e.clientX, sy: e.clientY, x, y }; e.preventDefault(); } });
  addEventListener('mousemove', e => { if (maus) setzen(s, maus.x + e.clientX - maus.sx, maus.y + e.clientY - maus.sy); });
  addEventListener('mouseup', () => { maus = null; });
  const mitte = () => { const r = rahmen.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  return { skala: () => s, rein: () => zoomUm(s * 1.5, ...mitte(), true), raus: () => zoomUm(s / 1.5, ...mitte(), true), passen: () => setzen(1, 0, 0, true) };
}

// ───────── PDF im Vollbild: pdf.js-Viewer + eigene Zwei-Finger-Geste ─────────
async function pdfAnsicht(buehne, url, { werkzeug, lebt, seitenText }) {
  const W = await viewerBibliothek(); const lib = await pdfBibliothek();
  if (!lebt()) return null;
  const viewer = el('div', { class: 'pdfViewer' }), container = el('div', { class: 'bv-pdf' }, viewer);
  buehne.replaceChildren(container);
  const bus = new W.EventBus();
  const links = new W.PDFLinkService({ eventBus: bus, externalLinkTarget: 2, externalLinkRel: 'noopener noreferrer nofollow' });
  const finder = new W.PDFFindController({ eventBus: bus, linkService: links });
  const pv = new W.PDFViewer({ container, viewer, eventBus: bus, linkService: links, findController: finder, textLayerMode: 1, removePageBorders: true, maxCanvasPixels: 16777216 * 2, annotationMode: lib.AnnotationMode.ENABLE });
  links.setViewer(pv);
  let anpassen = 'page-width';
  bus.on('pagesinit', () => { pv.currentScaleValue = anpassen; });
  addEventListener('resize', () => { if (pv.currentScaleValue === 'page-width' || pv.currentScaleValue === 'page-fit') pv.currentScaleValue = pv.currentScaleValue; });
  const task = lib.getDocument({ url, ...PDF_OPT, withCredentials: true });
  task.onPassword = (fertig, grund) => {
    const f = el('input', { class: 'eingabe', type: 'password', placeholder: 'Passwort der PDF', autocomplete: 'off' });
    const los = el('button', { class: 'taste primaer', text: 'Öffnen', onclick: () => fertig(f.value) });
    f.onkeydown = e => { if (e.key === 'Enter') los.click(); };
    const karte = el('div', { class: 'bv-karte' }, el('div', { class: 'bv-karte-symbol' }, sym('sperren', 30)), el('h3', { text: 'Diese PDF ist mit einem Passwort geschützt' }),
      grund === 2 ? el('p', { class: 'bv-fehler', text: 'Das Passwort stimmt nicht.' }) : null, el('div', { class: 'bv-reihe' }, f, los));
    buehne.replaceChildren(el('div', { class: 'bv-mitte' }, karte)); setTimeout(() => f.focus(), 100);
    los.addEventListener('click', () => buehne.replaceChildren(container), { once: true });
  };
  const doc = await task.promise;
  if (!lebt()) { doc.destroy(); return null; }
  if (!container.isConnected) buehne.replaceChildren(container);
  pv.setDocument(doc); links.setDocument(doc, null); finder.setDocument?.(doc);
  const anzeige = el('div', { class: 'bv-seitenzahl', text: `1 / ${doc.numPages}` });
  bus.on('pagechanging', e => { anzeige.textContent = `${e.pageNumber} / ${doc.numPages}`; anzeige.classList.add('da'); clearTimeout(anzeige.t); anzeige.t = setTimeout(() => anzeige.classList.remove('da'), 1600); });
  buehne.append(anzeige); seitenText?.(doc.numPages);
  // Zwei Finger: während der Geste nur strecken (CSS), danach mit pdf.js scharf neu zeichnen und Fingermitte festhalten
  const breiteSkala = () => { const s = pv._pages?.[0]; return s ? (container.clientWidth - 2) / (s.width / pv.currentScale) : pv.currentScale; };
  let g = null, letzterTipp = 0, tippOrt = null;
  const skalaSetzen = (ns, fx, fy) => {
    const alt = pv.currentScale; ns = Math.min(8, Math.max(breiteSkala() * 0.5, ns));
    const r = container.getBoundingClientRect(), px = fx - r.left, py = fy - r.top, cx = container.scrollLeft + px, cy = container.scrollTop + py;
    pv.currentScale = ns; const f = pv.currentScale / alt;
    container.scrollLeft = cx * f - px; container.scrollTop = cy * f - py;
  };
  container.addEventListener('touchstart', e => {
    if (e.touches.length === 2) { const [a, b] = e.touches; g = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), mx: (a.clientX + b.clientX) / 2, my: (a.clientY + b.clientY) / 2, f: 1 }; const r = container.getBoundingClientRect(); viewer.style.transformOrigin = `${container.scrollLeft + g.mx - r.left}px ${container.scrollTop + g.my - r.top}px`; }
  }, { passive: true });
  container.addEventListener('touchmove', e => {
    if (!g || e.touches.length !== 2) return; e.preventDefault();
    const [a, b] = e.touches; g.f = Math.min(8 / pv.currentScale, Math.max(0.4, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / g.d));
    viewer.style.transform = `scale(${g.f})`;
  }, { passive: false });
  container.addEventListener('touchend', e => {
    if (g && e.touches.length < 2) { const f = g.f, mx = g.mx, my = g.my; g = null; viewer.style.transform = ''; if (Math.abs(f - 1) > 0.02) skalaSetzen(pv.currentScale * f, mx, my); return; }
    if (e.touches.length === 0 && e.changedTouches.length === 1 && !window.getSelection()?.toString()) {
      const t = e.changedTouches[0], jetzt = Date.now();
      if (jetzt - letzterTipp < 320 && tippOrt && Math.hypot(t.clientX - tippOrt.x, t.clientY - tippOrt.y) < 40) {
        e.preventDefault(); const b = breiteSkala(); skalaSetzen(pv.currentScale > b * 1.3 ? b : b * 2.5, t.clientX, t.clientY); letzterTipp = 0;
      } else { letzterTipp = jetzt; tippOrt = { x: t.clientX, y: t.clientY }; }
    }
  });
  container.addEventListener('wheel', e => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); skalaSetzen(pv.currentScale * Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY); } }, { passive: false });
  // Suche im PDF
  const suchFeld = el('input', { class: 'bv-such-feld', type: 'search', placeholder: 'Im Dokument suchen', enterkeyhint: 'search' });
  const treffer = el('span', { class: 'bv-treffer' });
  const suchen = (weiter, zurueck) => bus.dispatch('find', { source: null, type: weiter ? 'again' : '', query: suchFeld.value, caseSensitive: false, entireWord: false, highlightAll: true, findPrevious: !!zurueck, matchDiacritics: false });
  suchFeld.oninput = () => suchen(); suchFeld.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); suchen(true, e.shiftKey); } };
  bus.on('updatefindmatchescount', e => { const m = e.matchesCount; treffer.textContent = m.total ? `${m.current} / ${m.total}` : ''; });
  bus.on('updatefindcontrolstate', e => { if (e.state === 1) treffer.textContent = suchFeld.value ? 'nichts' : ''; if (e.matchesCount?.total) treffer.textContent = `${e.matchesCount.current} / ${e.matchesCount.total}`; });
  const suchLeiste = el('div', { class: 'bv-suche', hidden: true }, sym('suche', 16), suchFeld, treffer,
    knopf('hoch', 'Vorheriger Treffer', () => suchen(true, true)), knopf('runter', 'Nächster Treffer', () => suchen(true)), knopf('x', 'Suche schließen', () => { suchLeiste.hidden = true; suchFeld.value = ''; suchen(); }));
  buehne.prepend(suchLeiste);
  werkzeug.append(knopf('suche', 'Im Dokument suchen', () => { suchLeiste.hidden = !suchLeiste.hidden; if (!suchLeiste.hidden) suchFeld.focus(); }, 'bv-k'));
  const zoomKnoepfe = el('div', { class: 'bv-zoom' }, knopf('minus', 'Verkleinern', () => skalaSetzen(pv.currentScale / 1.4, ...mitteVon(container))), el('button', { class: 'bv-breite', text: 'Breite', onclick: () => { pv.currentScaleValue = 'page-width'; } }), knopf('plus', 'Vergrößern', () => skalaSetzen(pv.currentScale * 1.4, ...mitteVon(container))));
  buehne.append(zoomKnoepfe);
  return {
    weg: () => { try { pv.cleanup(); doc.destroy(); } catch {} },
    taste: e => { if (e.key === '+' || e.key === '=') skalaSetzen(pv.currentScale * 1.25, ...mitteVon(container)); else if (e.key === '-') skalaSetzen(pv.currentScale / 1.25, ...mitteVon(container)); else if (e.key === '0') pv.currentScaleValue = 'page-width'; else if ((e.ctrlKey || e.metaKey) && e.key === 'f') { suchLeiste.hidden = false; suchFeld.focus(); } else return false; return true; },
    gezoomt: () => pv.currentScale > breiteSkala() * 1.05, obenAm: () => container.scrollTop <= 2,
  };
}
const mitteVon = c => { const r = c.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };

// ───────── Kleine Leser: Kalender, Kontakt, CSV, Markdown ─────────
function icsLesen(t) {
  const zeilen = t.replace(/\r?\n[ \t]/g, '').split(/\r?\n/), ereignisse = []; let e = null;
  const wert = v => v.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');
  for (const z of zeilen) {
    if (/^BEGIN:VEVENT/i.test(z)) e = {}; else if (/^END:VEVENT/i.test(z)) { if (e) ereignisse.push(e); e = null; }
    else if (e) { const i = z.indexOf(':'); if (i < 0) continue; const [k, ...p] = z.slice(0, i).split(';'); e[k.toUpperCase()] = { wert: wert(z.slice(i + 1)), p: Object.fromEntries(p.map(x => x.split('='))) }; }
  }
  return ereignisse;
}
function icsZeit(f) {
  if (!f) return null; const v = f.wert, m = /^(\d{4})(\d{2})(\d{2})(T(\d{2})(\d{2})(\d{2})?(Z)?)?/.exec(v); if (!m) return null;
  if (!m[4]) return { datum: new Date(+m[1], +m[2] - 1, +m[3]), ganz: true };
  return { datum: m[8] ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[5], +m[6])) : new Date(+m[1], +m[2] - 1, +m[3], +m[5], +m[6]), ganz: false, zone: f.p?.TZID };
}
function vcfLesen(t) {
  const zeilen = t.replace(/\r?\n[ \t]/g, '').split(/\r?\n/), karten = []; let k = null;
  for (const z of zeilen) {
    if (/^BEGIN:VCARD/i.test(z)) k = { tel: [], mail: [], adr: [] }; else if (/^END:VCARD/i.test(z)) { if (k) karten.push(k); k = null; }
    else if (k) { const i = z.indexOf(':'); if (i < 0) continue; const kopf = z.slice(0, i).toUpperCase(), v = z.slice(i + 1).replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1'); const key = kopf.split(';')[0].replace(/^ITEM\d+\./, '');
      if (key === 'FN') k.name = v; else if (key === 'N' && !k.name) k.name = v.split(';').slice(0, 2).reverse().join(' ').trim(); else if (key === 'TEL') k.tel.push(v); else if (key === 'EMAIL') k.mail.push(v);
      else if (key === 'ORG') k.org = v.replace(/;/g, ' '); else if (key === 'TITLE') k.titel = v; else if (key === 'ADR') k.adr.push(v.split(';').filter(Boolean).join(', ')); else if (key === 'NOTE') k.notiz = v; else if (key === 'URL') k.url = v; else if (key === 'BDAY') k.geb = v; }
  }
  return karten;
}
function csvLesen(t) {
  const erste = t.split(/\r?\n/, 1)[0] || '', trenner = [';', '\t', ',', '|'].map(z => [z, erste.split(z).length]).sort((a, b) => b[1] - a[1])[0][0];
  const zeilen = []; let z = [], f = '', q = false;
  for (let i = 0; i < t.length && zeilen.length < 5000; i++) {
    const c = t[i];
    if (q) { if (c === '"' && t[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
    else if (c === '"' && !f) q = true; else if (c === trenner) { z.push(f); f = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; z.push(f); zeilen.push(z); z = []; f = ''; } else f += c;
  }
  if (f || z.length) { z.push(f); zeilen.push(z); }
  return zeilen;
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function markdown(t) {
  const inline = s => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|\W)\*([^*]+)\*/g, '$1<i>$2</i>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
  const aus = []; let liste = null, code = null;
  for (const z of t.split(/\r?\n/)) {
    if (code !== null) { if (/^```/.test(z)) { aus.push(`<pre>${esc(code)}</pre>`); code = null; } else code += z + '\n'; continue; }
    if (/^```/.test(z)) { code = ''; continue; }
    const m = /^\s*([-*+]|\d+\.)\s+(.*)/.exec(z);
    if (m) { const t2 = /\d/.test(m[1]) ? 'ol' : 'ul'; if (liste !== t2) { if (liste) aus.push(`</${liste}>`); aus.push(`<${t2}>`); liste = t2; } aus.push(`<li>${inline(m[2])}</li>`); continue; }
    if (liste) { aus.push(`</${liste}>`); liste = null; }
    const h = /^(#{1,6})\s+(.*)/.exec(z);
    if (h) aus.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`); else if (/^>\s?/.test(z)) aus.push(`<blockquote>${inline(z.replace(/^>\s?/, ''))}</blockquote>`);
    else if (/^(-{3,}|\*{3,})$/.test(z.trim())) aus.push('<hr>'); else if (z.trim()) aus.push(`<p>${inline(z)}</p>`);
  }
  if (liste) aus.push(`</${liste}>`); if (code !== null) aus.push(`<pre>${esc(code)}</pre>`);
  return aus.join('');
}
async function textHolen(url) {
  const b = new Uint8Array(await (await fetch(url)).arrayBuffer());
  let t = new TextDecoder('utf-8').decode(b);
  if ((t.match(/�/g) || []).length > 3) t = new TextDecoder('windows-1252').decode(b);
  return t.replace(/^﻿/, '');
}
function htmlRahmenEinfach(html, stile = '') {
  // allow-same-origin nur zum Messen der Höhe; Skripte bleiben aus (kein allow-scripts, CSP ohne script-src)
  const f = el('iframe', { class: 'bv-html', sandbox: 'allow-same-origin allow-popups allow-popups-to-escape-sandbox', referrerpolicy: 'no-referrer', title: 'Inhalt' });
  f.srcdoc = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><meta name="viewport" content="width=device-width"><base target="_blank">
<style>body{margin:0;padding:16px;font:16px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;color:#1d1d1f;background:#fff;word-wrap:break-word;overflow-wrap:anywhere}img{max-width:100%;height:auto}table{max-width:100%}${stile}</style></head><body>${html}</body></html>`;
  return f;
}

// ───────── Vollbild-Betrachter ─────────
const ART_NAME = { pdf: 'PDF', bild: 'Bild', svg: 'Grafik', text: 'Text', markdown: 'Text', tabelle: 'Tabelle', blatt: 'Tabelle', html: 'Webseite', audio: 'Tonaufnahme', video: 'Video', archiv: 'Archiv', mail: 'E-Mail', kalender: 'Termin', kontakt: 'Kontakt', outlook: 'Outlook-Nachricht', tnef: 'Outlook-Anhang (winmail.dat)', unbekannt: 'Datei' };
let offenerBetrachter = null;
export function ansehen(mail, anhang, { weiterleiten } = {}) {
  offenerBetrachter?.zu(true);
  const liste = mail.anhaenge || [anhang];
  let i = Math.max(0, liste.indexOf(anhang));
  // Stapel: [ { a, pfad: {archiv, mailteil}, name } ] – tiefer in Archive und angehängte Mails hinein
  let stapel = [];
  const titel = el('div', { class: 'bv-titel' }), werkzeug = el('div', { class: 'bv-werkzeug' });
  const buehne = el('div', { class: 'bv-buehne' });
  const zurueckKnopf = knopf('zurueck', 'Zurück', () => { stapel.pop(); zeigen(); }, 'bv-k');
  const links = knopf('zurueck', 'Voriger Anhang (←)', () => geh(-1), 'bv-k bv-pfeil bv-links'), rechts = knopf('rechts', 'Nächster Anhang (→)', () => geh(1), 'bv-k bv-pfeil bv-rechts');
  const huelle = el('div', { class: 'bv', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Anhang' },
    el('div', { class: 'bv-kopf' }, knopf('x', 'Schließen (Esc)', () => zu(), 'bv-k'), zurueckKnopf, titel, werkzeug,
      knopf(istIOSApp() || istTelefon() ? 'teilen' : 'laden', istIOSApp() || istTelefon() ? 'Teilen / Sichern' : 'Herunterladen', () => aktuellLaden(), 'bv-k'),
      knopf('mehr', 'Mehr', e => mehrMenue(e.currentTarget), 'bv-k')),
    buehne, links, rechts);
  let lauf = 0, aktuell = null, ansicht = null;
  history.pushState({ postBetrachter: true }, '');
  // iOS: eigene Gesten statt Seiten-Zoom von Safari
  const gesteStoppen = e => e.preventDefault();
  for (const t of ['gesturestart', 'gesturechange']) document.addEventListener(t, gesteStoppen, { passive: false });
  const zurueckGeste = () => { if (huelle.isConnected) zu(true); };
  addEventListener('popstate', zurueckGeste);
  function zu(ausVerlauf) {
    lauf++; ansicht?.weg?.(); removeEventListener('popstate', zurueckGeste); for (const t of ['gesturestart', 'gesturechange']) document.removeEventListener(t, gesteStoppen); document.removeEventListener('keydown', taste, true);
    huelle.classList.remove('da'); setTimeout(() => huelle.remove(), 220); offenerBetrachter = null;
    if (!ausVerlauf && history.state?.postBetrachter) history.back();
  }
  const url = (extra = {}) => mitParam(teilUrl(mail.id, liste[i]), { ...aktuell?.pfad, ...extra });
  function aktuellLaden() { const nm = aktuell?.info?.name || liste[i].name; laden(mail.id, { ...liste[i], name: nm, typ: aktuell?.info?.typ }, url()); }
  function mehrMenue(anker) {
    const inf = aktuell?.info || {};
    menue(anker, [
      { text: 'Teilen / Sichern', sym: 'teilen', fn: () => teilen(url(), inf.name || liste[i].name, inf.typ) },
      inf.als && inf.als !== 'html' ? { text: `Als ${inf.als.toUpperCase()} teilen`, sym: 'teilen', fn: () => teilen(url({ als: inf.als }), (inf.name || 'Datei').replace(/\.[^.]+$/, '') + '.' + inf.als) } : null,
      inf.art === 'blatt' ? { text: 'Als PDF teilen / drucken', sym: 'drucken', fn: () => teilen(url({ als: 'pdf' }), (inf.name || 'Tabelle').replace(/\.[^.]+$/, '') + '.pdf', 'application/pdf') } : null,
      { text: 'Herunterladen', sym: 'laden', fn: () => { const x = el('a', { href: url(), download: inf.name || liste[i].name }); document.body.append(x); x.click(); x.remove(); } },
      { text: 'In neuem Tab öffnen', sym: 'gross', fn: () => open(url(inf.als ? { als: inf.als, inline: true } : { inline: true }), '_blank', 'noopener') },
      !stapel.length && Z.start?.ich?.ablegen ? { text: `In ${Z.start.ich.ablageName || 'Nextcloud'} ablegen`, sym: 'wolke', fn: () => inWolke(mail.id, liste[i]) } : null,
      !stapel.length && Z.start?.ich?.wolke ? { text: `In ${Z.start.ich.ablageName || 'Nextcloud'} sichern …`, sym: 'ordner', fn: () => import('./wolke.js').then(w => w.mailInWolke(mail, liste[i])) } : null,
      weiterleiten ? { text: 'Mail weiterleiten', sym: 'weiter', fn: () => { zu(); weiterleiten(); } } : null]);
  }
  function geh(r) { if (!stapel.length && liste[i + r]) { i += r; zeigen(); } }
  function taste(e) {
    if (e.target.closest?.('input, textarea')) { if (e.key === 'Escape') { e.target.blur(); e.preventDefault(); } return; }
    if (ansicht?.taste?.(e)) { e.preventDefault(); return; }
    if (e.key === 'Escape') { e.stopPropagation(); if (stapel.length) { stapel.pop(); zeigen(); } else zu(); }
    else if (e.key === 'ArrowLeft' && !ansicht?.gezoomt?.()) geh(-1); else if (e.key === 'ArrowRight' && !ansicht?.gezoomt?.()) geh(1); else return;
    e.preventDefault();
  }
  // Wischen: seitlich = nächster Anhang (nicht im Zoom), nach unten ziehen = schließen (oben am Anfang, nicht im Zoom)
  let w = null;
  buehne.addEventListener('touchstart', e => { w = e.touches.length === 1 && !e.target.closest('input, textarea, video, audio, .bv-tabelle-rahmen') ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() } : null; }, { passive: true });
  buehne.addEventListener('touchmove', e => {
    if (!w || e.touches.length !== 1 || ansicht?.gezoomt?.()) return;
    const dy = e.touches[0].clientY - w.y, dx = e.touches[0].clientX - w.x;
    if (dy > 0 && dy > Math.abs(dx) * 1.5 && (ansicht?.obenAm?.() ?? true)) { buehne.style.transform = `translateY(${dy * 0.6}px)`; buehne.style.opacity = String(Math.max(0.4, 1 - dy / 600)); w.runter = dy; }
  }, { passive: true });
  buehne.addEventListener('touchend', e => {
    buehne.style.transform = ''; buehne.style.opacity = '';
    if (!w || ansicht?.gezoomt?.()) { w = null; return; }
    const t = e.changedTouches[0], dx = t.clientX - w.x, dy = t.clientY - w.y;
    if (w.runter > 120) zu();
    else if (Math.abs(dx) > 80 && Math.abs(dx) > Math.abs(dy) * 2 && Date.now() - w.t < 600) geh(dx < 0 ? 1 : -1);
    w = null;
  });
  async function zeigen() {
    const n = ++lauf, lebt = () => n === lauf && huelle.isConnected;
    ansicht?.weg?.(); ansicht = null; werkzeug.replaceChildren();
    const ebene = stapel[stapel.length - 1];
    aktuell = { pfad: ebene ? ebene.pfad : {}, info: null };
    const name = ebene ? ebene.name : liste[i].name;
    const zaehler = !stapel.length && liste.length > 1 ? `${i + 1} von ${liste.length}` : '';
    titel.replaceChildren(el('b', { text: name }), el('small', { text: [zaehler, ebene ? 'in ' + (stapel[stapel.length - 2]?.name || liste[i].name) : ''].filter(Boolean).join(' · ') || ' ' }));
    zurueckKnopf.hidden = !stapel.length;
    links.hidden = rechts.hidden = stapel.length > 0 || liste.length < 2; links.disabled = i === 0; rechts.disabled = i === liste.length - 1;
    buehne.replaceChildren(el('div', { class: 'bv-mitte' }, el('div', { class: 'laden-punkt' })));
    try {
      const inf = await api(url({ info: true })); if (!lebt()) return;
      aktuell.info = inf;
      titel.lastChild.textContent = [zaehler, ART_NAME[inf.art] || 'Datei', groesse(inf.groesse)].filter(Boolean).join(' · ');
      const quelle = url(inf.als ? { als: inf.als, inline: true } : { inline: true });
      const art = inf.art === 'unbekannt' && inf.text ? 'text' : inf.art;
      if (art === 'pdf') {
        if (inf.als) buehne.replaceChildren(el('div', { class: 'bv-mitte' }, el('div', { class: 'laden-punkt' }), el('p', { class: 'bv-leise', text: inf.quelleArt === 'iwork' ? 'Vorschau wird geholt …' : 'Wird für die Anzeige umgewandelt …' })));
        ansicht = await pdfAnsicht(buehne, quelle, { werkzeug, lebt });
      } else if (art === 'bild' || art === 'svg') {
        let src = quelle;
        if (art === 'svg') { const b = await (await fetch(url({ inline: true }))).blob(); src = URL.createObjectURL(new Blob([b], { type: 'image/svg+xml' })); }   // nur als Bild: Skripte laufen darin nie
        const img = el('img', { class: 'bv-bild', alt: name, src, draggable: 'false' });
        await img.decode().catch(() => { throw new Error('Das Bild lässt sich nicht anzeigen.'); }); if (!lebt()) return;
        const rahmen = el('div', { class: 'bv-zoomrahmen' }, img); buehne.replaceChildren(rahmen);
        const z = zoomFlaeche(rahmen, img, { aenderung: s => rahmen.classList.toggle('gezoomt', s > 1.01) });
        werkzeug.append(knopf('plus', 'Vergrößern (+)', z.rein, 'bv-k bv-nur-gross'));
        ansicht = { gezoomt: () => z.skala() > 1.01, taste: e => { if (e.key === '+' || e.key === '=') z.rein(); else if (e.key === '-') z.raus(); else if (e.key === '0') z.passen(); else return false; return true; }, weg: () => { if (src.startsWith('blob:')) URL.revokeObjectURL(src); } };
      } else if (art === 'text' || art === 'markdown' || art === 'tabelle') {
        const t = await textHolen(url({ inline: true })); if (!lebt()) return;
        let inhalt;
        if (art === 'markdown') inhalt = el('article', { class: 'bv-md' }), inhalt.innerHTML = markdown(t.slice(0, 400000));
        else if (art === 'tabelle') {
          const z = csvLesen(t.slice(0, 3e6)), tab = el('table', { class: 'bv-tabelle' });
          tab.append(el('thead', {}, el('tr', {}, (z[0] || []).map(c => el('th', { text: c })))), el('tbody', {}, z.slice(1).map(r => el('tr', {}, r.map(c => el('td', { text: c }))))));
          inhalt = el('div', { class: 'bv-tabelle-rahmen' }, tab);
          if (z.length >= 5000) inhalt.append(el('p', { class: 'bv-leise', text: 'Nur die ersten 5000 Zeilen.' }));
        } else {
          let text = t.slice(0, 1e6);
          if (/\.json$/i.test(name) || /^\s*[[{]/.test(text)) { try { text = JSON.stringify(JSON.parse(text), null, 2); } catch {} }
          inhalt = el('pre', { class: 'bv-text', text });
        }
        // Schrift mit zwei Fingern größer/kleiner (Text fließt neu um, kein seitliches Scrollen)
        const seite = el('div', { class: 'bv-lesen' }, inhalt); buehne.replaceChildren(seite);
        let gr = +(localStorage.getItem('post.textGroesse') || 16), p = null;
        const setz = v => { gr = Math.min(40, Math.max(10, v)); seite.style.setProperty('--bv-schrift', gr + 'px'); try { localStorage.setItem('post.textGroesse', gr); } catch {} };
        setz(gr);
        seite.addEventListener('touchstart', e => { if (e.touches.length === 2) { const [a, b] = e.touches; p = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), g: gr }; } }, { passive: true });
        seite.addEventListener('touchmove', e => { if (p && e.touches.length === 2) { e.preventDefault(); const [a, b] = e.touches; setz(p.g * Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / p.d); } }, { passive: false });
        seite.addEventListener('touchend', () => { p = null; });
        seite.addEventListener('wheel', e => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); setz(gr * Math.exp(-e.deltaY * 0.01)); } }, { passive: false });
        werkzeug.append(knopf('minus', 'Schrift kleiner', () => setz(gr - 2), 'bv-k bv-a-klein'), knopf('plus', 'Schrift größer', () => setz(gr + 2), 'bv-k'));
        ansicht = { obenAm: () => seite.scrollTop <= 2, taste: e => { if (e.key === '+' || e.key === '=') setz(gr + 2); else if (e.key === '-') setz(gr - 2); else return false; return true; } };
      } else if (art === 'blatt') {
        buehne.replaceChildren(el('div', { class: 'bv-mitte' }, el('div', { class: 'laden-punkt' }), el('p', { class: 'bv-leise', text: 'Tabelle wird aufbereitet …' })));
        const t = await api(url({ als: 'html' })); if (!lebt()) return;
        const f = htmlRahmenEinfach(t.html, (t.stile || '') + 'body{padding:10px;font-size:14px}table{border-collapse:collapse;max-width:none!important}td,th{border:1px solid #d9d9df!important;padding:5px 8px!important;white-space:nowrap}h1{font-size:17px;margin:18px 0 8px}h1:first-child{margin-top:0}hr{display:none}');
        f.classList.add('bv-blatt-html');
        const seite = el('div', { class: 'bv-lesen' }, f); buehne.replaceChildren(seite);
        let gr = 1, p = null;
        const messen = () => { try { const d = f.contentDocument; d.body.style.zoom = gr; f.style.height = (d.documentElement.scrollHeight + 4) + 'px'; f.style.width = Math.max(seite.clientWidth - 24, d.documentElement.scrollWidth + 4) + 'px'; } catch {} };
        f.onload = messen;
        const setz = v => { gr = Math.min(4, Math.max(0.4, v)); messen(); };
        seite.addEventListener('touchstart', e => { if (e.touches.length === 2) { const [a, b] = e.touches; p = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), g: gr }; } }, { passive: true });
        seite.addEventListener('touchmove', e => { if (p && e.touches.length === 2) { e.preventDefault(); const [a, b] = e.touches; setz(p.g * Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / p.d); } }, { passive: false });
        seite.addEventListener('touchend', () => { p = null; });
        seite.addEventListener('wheel', e => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); setz(gr * Math.exp(-e.deltaY * 0.01)); } }, { passive: false });
        werkzeug.append(knopf('minus', 'Kleiner', () => setz(gr / 1.25), 'bv-k bv-a-klein'), knopf('plus', 'Größer', () => setz(gr * 1.25), 'bv-k'));
        ansicht = { obenAm: () => seite.scrollTop <= 2, taste: e => { if (e.key === '+' || e.key === '=') setz(gr * 1.25); else if (e.key === '-') setz(gr / 1.25); else return false; return true; } };
      } else if (art === 'html') {
        const t = await textHolen(url({ inline: true })); if (!lebt()) return;
        const koerper = /<body[^>]*>([\s\S]*)<\/body>/i.exec(t)?.[1] ?? t;
        const stile = [...t.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map(m => m[1]).join('\n');
        const f = htmlRahmenEinfach(koerper.replace(/<script[\s\S]*?<\/script>/gi, ''), stile);
        const rahmen = el('div', { class: 'bv-zoomrahmen bv-papier' }, f); buehne.replaceChildren(el('p', { class: 'bv-leise bv-oben', text: 'Webseite aus dem Anhang – ohne Skripte und ohne fremde Bilder.' }), rahmen);
        const z = zoomFlaeche(rahmen, f); ansicht = { gezoomt: () => z.skala() > 1.01 };
      } else if (art === 'video' || art === 'audio') {
        if (inf.als) buehne.replaceChildren(el('div', { class: 'bv-mitte' }, el('div', { class: 'laden-punkt' }), el('p', { class: 'bv-leise', text: art === 'video' ? 'Video wird für das iPhone umgewandelt …' : 'Tonaufnahme wird umgewandelt …' })));
        if (inf.als) { const r = await fetch(quelle, { headers: { Range: 'bytes=0-1' } }); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).fehler || 'Umwandeln ging nicht'); }
        if (!lebt()) return;
        const m = el(art, { class: 'bv-' + art, controls: true, playsinline: true, preload: 'metadata', src: quelle });
        m.setAttribute('playsinline', ''); m.setAttribute('webkit-playsinline', '');
        buehne.replaceChildren(el('div', { class: 'bv-mitte' }, art === 'audio' ? el('div', { class: 'bv-karte bv-ton' }, el('div', { class: 'bv-karte-symbol' }, sym('laut', 34)), el('h3', { text: name }), m) : m));
        ansicht = { weg: () => { m.pause(); m.removeAttribute('src'); m.load(); } };
      } else if (art === 'archiv') {
        const l = await api(url({ liste: true })); if (!lebt()) return;
        const sucheF = el('input', { class: 'eingabe', type: 'search', placeholder: `In ${l.dateien.length} Dateien suchen` });
        const zeilen = el('div', { class: 'bv-liste' });
        const zeichnen = () => { const q = sucheF.value.toLowerCase(); zeilen.replaceChildren(...l.dateien.filter(d => !q || (d.ordner + '/' + d.name).toLowerCase().includes(q)).slice(0, 500).map(d =>
          el('button', { class: 'bv-zeile', onclick: () => { if (d.verschluesselt) return meldung('Diese Datei ist mit Passwort geschützt.'); stapel.push({ name: d.name, pfad: { ...aktuell.pfad, archiv: [aktuell.pfad.archiv, d.nr].filter(x => x !== undefined && x !== '').join('/') } }); zeigen(); } },
            el('span', { class: 'anhang-symbol ' + symbolKlasse(d.art), text: (d.name.split('.').pop() || '').slice(0, 4) }), el('span', { class: 'bv-zeile-text' }, el('b', { text: d.name }), el('small', { text: [d.ordner, groesse(d.groesse), d.verschluesselt ? '🔒' : ''].filter(Boolean).join(' · ') })), sym('rechts', 16)))); };
        sucheF.oninput = zeichnen; zeichnen();
        buehne.replaceChildren(el('div', { class: 'bv-blatt' }, el('h3', { text: `${l.dateien.length} ${l.dateien.length === 1 ? 'Datei' : 'Dateien'}` }), l.dateien.length > 8 ? sucheF : null, zeilen, l.mehr ? el('p', { class: 'bv-leise', text: 'Zu viele Dateien – nur die ersten 2000.' }) : null));
        ansicht = { obenAm: () => buehne.firstChild.scrollTop <= 2 };
      } else if (art === 'mail') {
        const m = await api(url({ mail: true })); if (!lebt()) return;
        const adr = l => (l || []).map(a => a.name ? `${a.name} <${a.adresse}>` : a.adresse).join(', ');
        const kopf = el('div', { class: 'bv-mailkopf' }, el('h3', { text: m.betreff || '(Kein Betreff)' }), el('div', { text: 'Von: ' + adr(m.von) }), m.an?.length ? el('div', { text: 'An: ' + adr(m.an) }) : null,
          m.cc?.length ? el('div', { text: 'Kopie: ' + adr(m.cc) }) : null, m.datum ? el('div', { class: 'bv-leise', text: new Date(m.datum).toLocaleString('de-DE', { dateStyle: 'full', timeStyle: 'short' }) }) : null);
        const koerper = m.html ? htmlRahmenEinfach(m.html.html, m.html.stile) : el('pre', { class: 'bv-text', text: m.text || '(leer)' });
        const anh = m.anhaenge?.length ? el('div', { class: 'bv-liste' }, m.anhaenge.map(t => el('button', { class: 'bv-zeile', onclick: () => { stapel.push({ name: t.name, pfad: { ...aktuell.pfad, mailteil: [aktuell.pfad.mailteil, t.nr].filter(x => x !== undefined && x !== '').join('/') } }); zeigen(); } },
          el('span', { class: 'anhang-symbol ' + symbolKlasse(t.art), text: (t.name.split('.').pop() || '').slice(0, 4) }), el('span', { class: 'bv-zeile-text' }, el('b', { text: t.name }), el('small', { text: groesse(t.groesse) })), sym('rechts', 16)))) : null;
        const blatt = el('div', { class: 'bv-blatt bv-mail' }, kopf, anh, koerper);
        buehne.replaceChildren(blatt);
        if (koerper.tagName === 'IFRAME') koerper.onload = () => { try { koerper.style.height = (koerper.contentDocument.documentElement.scrollHeight + 4) + 'px'; } catch { koerper.style.height = '70vh'; } };
        ansicht = { obenAm: () => blatt.scrollTop <= 2 };
      } else if (art === 'kalender') {
        const ev = icsLesen(await textHolen(url({ inline: true }))); if (!lebt()) return;
        const fmt = z => !z ? '' : z.ganz ? z.datum.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : z.datum.toLocaleString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
        buehne.replaceChildren(el('div', { class: 'bv-blatt' }, ...ev.map(e => {
          const s = icsZeit(e.DTSTART), en = icsZeit(e.DTEND); const absage = /CANCEL/i.test(e.STATUS?.wert || '') || /CANCEL/i.test(e.METHOD?.wert || '');
          return el('div', { class: 'bv-karte bv-termin' + (absage ? ' abgesagt' : '') }, el('div', { class: 'bv-kal-blatt' }, el('small', { text: s ? s.datum.toLocaleDateString('de-DE', { month: 'short' }) : '' }), el('b', { text: s ? s.datum.getDate() : '?' })),
            el('div', { class: 'bv-termin-text' }, el('h3', { text: (absage ? 'Abgesagt: ' : '') + (e.SUMMARY?.wert || 'Termin') }), el('div', { text: fmt(s) + (en && !s?.ganz ? ' – ' + en.datum.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : '') }),
              e.LOCATION?.wert ? el('div', { class: 'bv-leise', text: '📍 ' + e.LOCATION.wert }) : null, e.ORGANIZER ? el('div', { class: 'bv-leise', text: 'Von ' + (e.ORGANIZER.p?.CN || e.ORGANIZER.wert.replace(/^mailto:/i, '')) }) : null,
              e.DESCRIPTION?.wert ? el('p', { class: 'bv-beschreibung', text: e.DESCRIPTION.wert.slice(0, 3000) }) : null));
        }), ev.length ? null : el('p', { class: 'bv-leise', text: 'Kein Termin in der Datei gefunden.' }),
          el('div', { class: 'bv-reihe' }, el('a', { class: 'taste primaer', href: url({ inline: true }), target: '_blank', rel: 'noopener' }, sym('heute', 15), 'Zum Kalender hinzufügen'), el('button', { class: 'taste', onclick: () => teilen(url(), name, 'text/calendar') }, sym('teilen', 15), 'Teilen'))));
      } else if (art === 'kontakt') {
        const k = vcfLesen(await textHolen(url({ inline: true }))); if (!lebt()) return;
        buehne.replaceChildren(el('div', { class: 'bv-blatt' }, ...k.map(c => el('div', { class: 'bv-karte bv-kontakt' }, el('div', { class: 'bv-avatar', text: (c.name || '?').split(/\s+/).map(x => x[0]).join('').slice(0, 2).toUpperCase() }),
          el('h3', { text: c.name || 'Kontakt' }), c.org || c.titel ? el('div', { class: 'bv-leise', text: [c.titel, c.org].filter(Boolean).join(' · ') }) : null,
          ...c.tel.map(t => el('a', { class: 'bv-kontakt-zeile', href: 'tel:' + t.replace(/[^\d+]/g, '') }, sym('person', 15), t)), ...c.mail.map(m => el('a', { class: 'bv-kontakt-zeile', href: 'mailto:' + m }, sym('eingang', 15), m)),
          ...c.adr.map(a => el('a', { class: 'bv-kontakt-zeile', href: 'https://maps.apple.com/?q=' + encodeURIComponent(a), target: '_blank', rel: 'noopener' }, sym('heute', 15), a)), c.notiz ? el('p', { class: 'bv-beschreibung', text: c.notiz }) : null)),
          el('div', { class: 'bv-reihe' }, el('a', { class: 'taste primaer', href: url({ inline: true }), target: '_blank', rel: 'noopener' }, sym('person', 15), 'Zu Kontakten hinzufügen'), el('button', { class: 'taste', onclick: () => teilen(url(), name, 'text/vcard') }, sym('teilen', 15), 'Teilen'))));
      } else {
        const hinweis = { outlook: 'Outlook-Nachricht (.msg) – lässt sich hier nicht anzeigen. Mit Teilen in Outlook öffnen.', tnef: 'Outlook hat die Anhänge in „winmail.dat“ verpackt. Bitte den Absender, die Datei normal zu schicken, oder mit einer App wie „Winmail Viewer“ öffnen.' }[art]
          || 'Diese Datei kann Post nicht selbst anzeigen. Über Teilen kannst du sie mit einer passenden App öffnen oder in Dateien sichern.';
        buehne.replaceChildren(el('div', { class: 'bv-mitte' }, el('div', { class: 'bv-karte' }, el('span', { class: 'anhang-symbol gross ' + symbolKlasse(inf.quelleArt), text: (inf.endung || '?').slice(0, 4) }), el('h3', { text: name }),
          el('p', { class: 'bv-leise', text: [ART_NAME[art] || 'Datei', inf.typ !== 'application/octet-stream' ? inf.typ : '', groesse(inf.groesse)].filter(Boolean).join(' · ') }), el('p', { text: hinweis }),
          el('div', { class: 'bv-reihe' }, el('button', { class: 'taste primaer', onclick: () => teilen(url(), name, inf.typ) }, sym('teilen', 15), 'Teilen / Öffnen in …'), el('button', { class: 'taste', onclick: () => { const x = el('a', { href: url(), download: name }); document.body.append(x); x.click(); x.remove(); } }, sym('laden', 15), 'Herunterladen')))));
      }
    } catch (e) {
      if (!lebt()) return;
      buehne.replaceChildren(el('div', { class: 'bv-mitte' }, el('div', { class: 'bv-karte' }, el('div', { class: 'bv-karte-symbol' }, sym('schild', 30)), el('h3', { text: 'Lässt sich nicht anzeigen' }), el('p', { class: 'bv-leise', text: e.message || String(e) }),
        el('div', { class: 'bv-reihe' }, el('button', { class: 'taste primaer', onclick: () => teilen(url(), name) }, sym('teilen', 15), 'Teilen / Öffnen in …'), el('button', { class: 'taste', text: 'Nochmal', onclick: () => zeigen() })))));
    }
  }
  document.addEventListener('keydown', taste, true);
  document.body.append(huelle); requestAnimationFrame(() => huelle.classList.add('da'));
  offenerBetrachter = { zu };
  zeigen();
}
const symbolKlasse = art => ({ pdf: 'pdf', bild: 'bild', foto: 'bild', svg: 'bild', office: 'doc', iwork: 'doc', tabelle: 'xls', archiv: 'zip', audio: 'audio', 'audio-um': 'audio', video: 'video', 'video-um': 'video', text: 'text', markdown: 'text' }[art] || '');
