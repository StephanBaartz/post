// Post – Anhänge in der App ansehen: Bilder, PDF (alle Seiten über pdf.js), Text. Mit Teilen/Sichern, Ablegen in Nextcloud, Weiterleiten.
import { api, el, sym, knopf, meldung, fehler, groesse } from './hilfen.js';
import { Z } from './app.js';

let pdfjs = null;
const istIOSApp = () => /iPhone|iPad/.test(navigator.userAgent) && (navigator.standalone === true || matchMedia('(display-mode: standalone)').matches);
export const teilUrl = (mailId, a) => `/api/teil/${mailId}/${encodeURIComponent(a.teil)}`;
export function artVon(a) {
  const endung = (a.name.split('.').pop() || '').toLowerCase();
  if (/pdf/.test(a.typ) || endung === 'pdf') return 'pdf';
  if (/^image\/(png|jpe?g|gif|webp)/.test(a.typ)) return 'bild';
  if (/^text\/plain/.test(a.typ) || ['txt', 'csv', 'log', 'md'].includes(endung)) return 'text';
  if (/word|document|odt|rtf/.test(a.typ + endung)) return 'doc';
  if (/sheet|excel|csv|xls|ods/.test(a.typ + endung)) return 'xls';
  if (/zip|compressed|rar|7z/.test(a.typ + endung)) return 'zip';
  if (/^image\//.test(a.typ)) return 'bild0';
  return '';
}
export const ansehbar = a => ['pdf', 'bild', 'text'].includes(artVon(a));

// Herunterladen: in der iPhone-App über das Teilen-Menü (dort „In Dateien sichern“), sonst normal
export async function laden(mailId, a) {
  const url = teilUrl(mailId, a);
  if (istIOSApp() && navigator.canShare) {
    const m = meldung('Wird geladen …', { dauer: 30000 });
    try {
      const b = await (await fetch(url)).blob(); m.weg();
      const datei = new File([b], a.name, { type: a.typ || b.type });
      if (navigator.canShare({ files: [datei] })) { await navigator.share({ files: [datei] }).catch(x => { if (x.name !== 'AbortError') throw x; }); return; }
    } catch (e) { m.weg(); fehler(e); return; }
  }
  const x = el('a', { href: url, download: a.name }); document.body.append(x); x.click(); x.remove();
}
export async function inWolke(mailId, a) {
  try { const r = await api('/api/ablegen', { daten: { id: mailId, teil: a.teil } }); meldung('Abgelegt: ' + r.pfad, { dauer: 4500 }); } catch (e) { fehler(e); }
}

async function pdfBibliothek() { if (!pdfjs) { pdfjs = await import('/lib/pdfjs/pdf.min.mjs'); pdfjs.GlobalWorkerOptions.workerSrc = '/lib/pdfjs/pdf.worker.min.mjs'; } return pdfjs; }
const pdfOeffnen = async daten => (await pdfBibliothek()).getDocument({ data: daten, cMapUrl: '/lib/pdfjs-cmaps/', cMapPacked: true, standardFontDataUrl: '/lib/pdfjs-fonts/', isEvalSupported: false }).promise;

// PDF gleich in der Mail zeigen: die ersten Seiten erscheinen von selbst, sobald die Vorschau ins Bild kommt – ohne Tippen, ohne Download.
// Ein Tipp auf eine Seite öffnet die große Ansicht; weitere Seiten lassen sich an Ort und Stelle aufklappen.
const VORSCHAU_SEITEN = 2, VORSCHAU_MAX = 40;
export function pdfVorschau(mail, a, { gross, mehr: mehrMenue } = {}) {
  const seiten = el('div', { class: 'pv-seiten' }, el('div', { class: 'pv-warten' }, el('span', { class: 'laden-punkt klein' }), 'PDF wird geladen …'));
  const info = el('span', { class: 'pv-info' });
  const box = el('div', { class: 'pdf-vorschau' }, el('div', { class: 'pv-kopf' }, el('span', { class: 'anhang-symbol pdf', text: 'pdf' }), el('b', { text: a.name }), info,
    el('button', { class: 'knopf grau', title: 'Groß ansehen', onclick: () => gross?.() }, sym('gross', 16)), mehrMenue ? el('button', { class: 'knopf grau', title: 'Mehr', onclick: e => mehrMenue(e.currentTarget) }, sym('mehr', 16)) : el('button', { class: 'knopf grau', title: istIOSApp() ? 'Teilen / Sichern' : 'Herunterladen', onclick: () => laden(mail.id, a) }, sym(istIOSApp() ? 'teilen' : 'laden', 16))), seiten);
  let gestartet = false;
  const start = async () => {
    if (gestartet) return; gestartet = true;
    try {
      const daten = await (await fetch(teilUrl(mail.id, a) + '?inline=1')).arrayBuffer();
      const doc = await pdfOeffnen(daten); if (!box.isConnected) { doc.destroy(); return; }
      const breite = Math.max(240, Math.min((seiten.clientWidth || 600) - 20, 720)), dpr = Math.min(devicePixelRatio || 1, 2);
      const malen = async nr => {
        const seite = await doc.getPage(nr); const roh = seite.getViewport({ scale: 1 }); const vp = seite.getViewport({ scale: breite / roh.width * dpr });
        const c = el('canvas', { class: 'pv-seite', width: Math.floor(vp.width), height: Math.floor(vp.height), title: 'Groß ansehen', onclick: () => gross?.() });
        seiten.append(c); await seite.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      };
      seiten.replaceChildren();
      const erste = Math.min(doc.numPages, VORSCHAU_SEITEN);
      for (let nr = 1; nr <= erste; nr++) await malen(nr);
      info.textContent = doc.numPages === 1 ? '1 Seite' : `${doc.numPages} Seiten`;
      if (doc.numPages > erste) {
        const bis = Math.min(doc.numPages, VORSCHAU_MAX);
        const mehr = el('button', { class: 'pv-mehr', text: `Weitere ${doc.numPages - erste} ${doc.numPages - erste === 1 ? 'Seite' : 'Seiten'} zeigen`, onclick: async () => {
          mehr.disabled = true; mehr.textContent = 'Wird geladen …';
          try { for (let nr = erste + 1; nr <= bis; nr++) { if (!box.isConnected) break; await malen(nr); } } catch {}
          mehr.remove(); if (doc.numPages > bis) seiten.append(el('p', { class: 'pv-hinweis', text: `Ab Seite ${bis + 1} bitte groß ansehen oder herunterladen.` })); doc.destroy();
        } });
        box.append(mehr);
      } else doc.destroy();
    } catch (e) { seiten.replaceChildren(el('div', { class: 'pv-warten', text: 'Vorschau nicht möglich – oben rechts groß ansehen oder herunterladen.' })); }
  };
  // erst laden, wenn die Vorschau in die Nähe des sichtbaren Bereichs kommt (spart Daten bei langen Unterhaltungen)
  if ('IntersectionObserver' in window) { const io = new IntersectionObserver(e => { if (e.some(x => x.isIntersecting)) { io.disconnect(); start(); } }, { rootMargin: '400px' }); requestAnimationFrame(() => io.observe(box)); }
  else setTimeout(start, 50);
  return box;
}

export function ansehen(mail, anhang, { weiterleiten } = {}) {
  const liste = (mail.anhaenge || []).filter(ansehbar);
  let i = Math.max(0, liste.indexOf(anhang));
  const titel = el('div', { class: 'bt-titel' });
  const buehne = el('div', { class: 'bt-buehne' });
  const zurueck = knopf('zurueck', 'Voriger Anhang', () => geh(-1)), vor = knopf('rechts', 'Nächster Anhang', () => geh(1));
  const hinter = el('div', { class: 'betrachter', role: 'dialog', 'aria-label': 'Anhang' },
    el('div', { class: 'bt-kopf' }, knopf('x', 'Schließen (Esc)', zu), titel,
      el('div', { class: 'werkzeug' }, zurueck, vor,
        Z.start.ich.ablegen ? knopf('wolke', `In ${Z.start.ich.ablageName || 'Nextcloud'} ablegen`, () => inWolke(mail.id, liste[i])) : null,
        weiterleiten ? knopf('weiter', 'Weiterleiten', () => { zu(); weiterleiten(); }) : null,
        knopf(istIOSApp() ? 'teilen' : 'laden', istIOSApp() ? 'Teilen / Sichern' : 'Herunterladen', () => laden(mail.id, liste[i])))),
    buehne);
  let lauf = 0;
  function zu() { lauf++; document.removeEventListener('keydown', taste, true); hinter.classList.remove('da'); setTimeout(() => hinter.remove(), 200); }
  function taste(e) { if (e.key === 'Escape') { e.stopPropagation(); zu(); } else if (e.key === 'ArrowLeft') geh(-1); else if (e.key === 'ArrowRight') geh(1); else return; e.preventDefault(); }
  function geh(r) { if (liste[i + r]) { i += r; zeigen(); } }
  async function zeigen() {
    const n = ++lauf; const a = liste[i]; const url = teilUrl(mail.id, a);
    titel.replaceChildren(el('b', { text: a.name }), el('small', { text: `${groesse(Math.round(a.groesse * 0.74))}${liste.length > 1 ? ` · ${i + 1} von ${liste.length}` : ''}` }));
    zurueck.hidden = vor.hidden = liste.length < 2; zurueck.disabled = i === 0; vor.disabled = i === liste.length - 1;
    buehne.replaceChildren(el('div', { class: 'laden-punkt' })); buehne.scrollTop = 0;
    const art = artVon(a);
    try {
      if (art === 'bild') {
        const img = el('img', { class: 'bt-bild', alt: a.name, src: url + '?inline=1' });
        await img.decode().catch(() => {}); if (n !== lauf) return;
        buehne.replaceChildren(img);
        img.addEventListener('click', () => img.classList.toggle('gross'));
      } else if (art === 'text') {
        const t = await (await fetch(url + '?inline=1')).text(); if (n !== lauf) return;
        buehne.replaceChildren(el('pre', { class: 'bt-text', text: t.slice(0, 500000) }));
      } else if (art === 'pdf') {
        const daten = await (await fetch(url + '?inline=1')).arrayBuffer(); if (n !== lauf) return;
        const doc = await pdfOeffnen(daten);
        if (n !== lauf) return;
        const seiten = el('div', { class: 'bt-seiten' }); buehne.replaceChildren(seiten);
        const breite = Math.min(buehne.clientWidth - 24, 980), dpr = Math.min(devicePixelRatio || 1, 2);
        for (let s = 1; s <= Math.min(doc.numPages, 60); s++) {
          const seite = await doc.getPage(s); if (n !== lauf) return;
          const roh = seite.getViewport({ scale: 1 }); const vp = seite.getViewport({ scale: breite / roh.width * dpr });
          const c = el('canvas', { class: 'bt-seite', width: Math.floor(vp.width), height: Math.floor(vp.height), style: { width: breite + 'px' } });
          seiten.append(c);
          await seite.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
        }
        if (doc.numPages > 60) seiten.append(el('p', { class: 'bt-hinweis', text: `Weitere ${doc.numPages - 60} Seiten: bitte herunterladen.` }));
      }
    } catch (e) { if (n === lauf) buehne.replaceChildren(el('div', { class: 'bt-hinweis' }, el('p', { text: 'Vorschau nicht möglich: ' + e.message }), el('button', { class: 'taste', text: 'Herunterladen', onclick: () => laden(mail.id, a) }))); }
  }
  // Wischen zwischen Anhängen
  let x0 = null;
  buehne.addEventListener('touchstart', e => { x0 = e.touches.length === 1 ? e.touches[0].clientX : null; }, { passive: true });
  buehne.addEventListener('touchend', e => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 90 && !buehne.querySelector('.bt-seiten, .gross')) geh(dx < 0 ? 1 : -1); x0 = null; });
  document.addEventListener('keydown', taste, true);
  document.body.append(hinter); requestAnimationFrame(() => hinter.classList.add('da'));
  zeigen();
}
