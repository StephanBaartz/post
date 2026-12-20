// Post – kleine Bausteine: Anfragen, Elemente, Symbole, Menüs, Blätter, Meldungen, Zeitformate
// Leere Teile (null/false) beim Einsetzen überspringen, sonst stünde „null“ als Text da
for (const P0 of [Element.prototype, DocumentFragment.prototype]) for (const f of ['append', 'replaceChildren', 'prepend']) { const o = P0[f]; P0[f] = function (...k) { return o.apply(this, k.filter(x => x != null && x !== false)); }; }
// Lesende Abfragen, die sonst sofort antworten: hängt eine länger als ein paar Sekunden (Mac nach dem Aufwachen, Verbindung tot),
// wird sie abgebrochen und einmal neu gesendet (20.12.2026, Klickweg: 230 Hänger am Mac, Server nie langsam). Nur GET, nie Senden/Ändern.
const NEU_SENDEN = [[/^\/api\/(zaehler|liste|start)(\?|$)/, 4000], [/^\/api\/faden\//, 4000], [/^\/api\/mail\//, 10000]];
export async function api(weg, opt = {}) {
  const m0 = opt.methode || (opt.daten !== undefined || opt.roh ? 'POST' : 'GET');
  const frist = m0 === 'GET' && !opt.signal && !opt.zweiter ? NEU_SENDEN.find(([re]) => re.test(weg))?.[1] : null;
  if (!frist) return apiEinmal(weg, opt);
  const ab = new AbortController(); let abgelaufen = false;
  const uhr = setTimeout(() => { abgelaufen = true; ab.abort(); }, frist);
  try { return await apiEinmal(weg, { ...opt, signal: ab.signal }); }
  catch (e) { if (!abgelaufen) throw e; return apiEinmal(weg, { ...opt, zweiter: true }); }
  finally { clearTimeout(uhr); }
}
async function apiEinmal(weg, { methode, daten, roh, signal } = {}) {
  const m = methode || (daten !== undefined || roh ? 'POST' : 'GET');
  const r = await fetch(weg, { method: m, signal, headers: { ...(m !== 'GET' ? { 'X-Post': '1' } : {}), ...(daten !== undefined ? { 'Content-Type': 'application/json' } : {}) }, body: roh ?? (daten !== undefined ? JSON.stringify(daten) : undefined) });
  // Sitzung abgelaufen: Anmeldeseite zeigen (kein Neuladen in Schleife – beim Start fängt app.js den 401 selbst ab)
  if (r.status === 401 && !weg.includes('anmelden')) { if (weg !== '/api/start' && !window.__postAnmeldung) { window.__postAnmeldung = 1; location.reload(); } throw Object.assign(new Error('Nicht angemeldet'), { code: 401 }); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.fehler || `Fehler ${r.status}`), { code: r.status });
  return d;
}
export function el(tag, attr = {}, ...kinder) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attr || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k === 'html') e.innerHTML = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kinder.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
  return e;
}
const P = {
  eingang: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  senden: '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>', pfeilhoch: '<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>',
  gesendet: '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>', entwurf: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  papierkorb: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  archiv: '<rect x="2" y="3" width="20" height="5" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/>',
  spam: '<circle cx="12" cy="12" r="10"/><path d="m4.9 4.9 14.2 14.2"/>', ordner: '<path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z"/>',
  fahne: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><path d="M4 22v-7"/>', fahneVoll: '<path fill="currentColor" d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><path d="M4 22v-7"/>',
  stern: '<path d="M12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2z"/>', sternVoll: '<path fill="currentColor" d="M12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2z"/>',
  punkt: '<circle cx="12" cy="12" r="5" fill="currentColor"/>', uhr: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>', wecker: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2"/><path d="M5 3 2 6"/><path d="m22 6-3-3"/>',
  antworten: '<path d="M9 17 4 12l5-5"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/>', allen: '<path d="M7 17 2 12l5-5"/><path d="m12 17-5-5 5-5"/><path d="M22 18v-2a4 4 0 0 0-4-4H7"/>',
  weiter: '<path d="m15 17 5-5-5-5"/><path d="M4 18v-2a4 4 0 0 1 4-4h12"/>', neu: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  mehr: '<circle cx="5" cy="12" r="1.6" fill="currentColor"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/><circle cx="19" cy="12" r="1.6" fill="currentColor"/>',
  zurueck: '<path d="m15 18-6-6 6-6"/>', rechts: '<path d="m9 18 6-6-6-6"/>', runter: '<path d="m6 9 6 6 6-6"/>', x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  suche: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>', klammer: '<path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/>',
  zahnrad: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  menu: '<path d="M4 6h16"/><path d="M4 12h16"/><path d="M4 18h16"/>', haken: '<path d="M20 6 9 17l-5-5"/>', plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  person: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>', schule: '<path d="M22 10 12 5 2 10l10 5 10-5Z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/>',
  rechnung: '<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/><path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8"/><path d="M12 17.5v-11"/>',
  heute: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/>', glocke: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
  glockeAus: '<path d="M8.7 3A6 6 0 0 1 18 8a21.3 21.3 0 0 0 .6 5"/><path d="M17 17H3s3-2 3-9a4.67 4.67 0 0 1 .3-1.7"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/><path d="m2 2 20 20"/>',
  funken: '<path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/>',
  wolke: '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>', laden: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
  auge: '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>', schild: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10"/>',
  abmelden: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>', aktualisieren: '<path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/>',
  auswahl: '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>', fett: '<path d="M14 12a4 4 0 0 0 0-8H6v8"/><path d="M15 20a4 4 0 0 0 0-8H6v8Z"/>', kursiv: '<path d="M19 4h-9"/><path d="M14 20H5"/><path d="M15 4 9 20"/>',
  unter: '<path d="M6 4v6a6 6 0 0 0 12 0V4"/><path d="M4 20h16"/>', liste: '<path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>', vorlage: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18"/><path d="M9 21V9"/>',
  drucken: '<path d="M6 9V2h12v7"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>', code: '<path d="m16 18 6-6-6-6"/><path d="m8 6-6 6 6 6"/>',
  stumm: '<path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="m22 9-6 6"/><path d="m16 9 6 6"/>', laut: '<path d="M11 5 6 9H2v6h4l5 4V5Z"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/>',
  sperren: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>', zeitung: '<path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2"/><path d="M18 14h-8"/><path d="M15 18h-5"/><path d="M10 6h8v4h-8V6Z"/>',
  sonne: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>', mond: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  filter: '<path d="M3 6h18"/><path d="M7 12h10"/><path d="M10 18h4"/>', hoch: '<path d="m18 15-6-6-6 6"/>', minus: '<path d="M5 12h14"/>', teilen: '<path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="m16 6-4-4-4 4"/><path d="M12 2v13"/>',
  kopieren: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>', gross: '<path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="m21 3-7 7"/><path d="m3 21 7-7"/>',
  nachfassen: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>', zurueckholen: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11"/>',
};
export function sym(name, g = 20, klasse = '') {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', g); s.setAttribute('height', g); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor');
  s.setAttribute('stroke-width', '1.9'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('class', 'sym ' + klasse); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = P[name] || P.punkt; return s;
}
export function knopf(symbol, titel, fn, klasse = '', text = '') {
  return el('button', { class: 'knopf ' + klasse, title: titel, 'aria-label': titel, type: 'button', onclick: e => { e.stopPropagation(); fn(e); } }, sym(symbol), text ? el('span', { class: 'knopf-text', text }) : null);
}

// Menüs
let offenesMenue = null, menueHinter = null;
export function menue(anker, punkte) {
  schliesseMenue();
  const m = el('div', { class: 'menue', role: 'menu' });
  for (const p of punkte) {
    if (!p) continue;
    if (p === '-') { m.append(el('hr')); continue; }
    if (p.titel && !p.fn) { m.append(el('div', { class: 'm-titel', text: p.titel })); continue; }
    m.append(el('button', { class: p.gefahr ? 'gefahr' : '', role: 'menuitem', onclick: e => { e.stopPropagation(); schliesseMenue(); p.fn(); } }, p.sym ? sym(p.sym, 18) : null, el('span', { text: p.text }), p.klein ? el('small', { text: p.klein }) : null));
  }
  if (innerWidth <= 700) { menueHinter = el('div', { class: 'menue-hinter' }); document.body.append(menueHinter); requestAnimationFrame(() => menueHinter?.classList.add('da')); }
  document.body.append(m);
  const r = (anker.getBoundingClientRect ? anker.getBoundingClientRect() : { left: anker.x, right: anker.x, top: anker.y, bottom: anker.y });
  const b = m.offsetWidth, h = m.offsetHeight;
  let x = Math.min(r.left, innerWidth - b - 8), y = r.bottom + 4;
  if (y + h > innerHeight - 8) y = Math.max(8, r.top - h - 4);
  m.style.left = Math.max(8, x) + 'px'; m.style.top = y + 'px';
  requestAnimationFrame(() => m.classList.add('da'));
  offenesMenue = m;
  setTimeout(() => { document.addEventListener('pointerdown', aussen, true); document.addEventListener('keydown', taste, true); });
  return m;
}
// Tipp/Klick neben das Menü schließt es nur – der Klick darf nicht auf das darunterliegende Element durchschlagen
function aussen(e) {
  if (!offenesMenue || offenesMenue.contains(e.target)) return;
  e.preventDefault(); e.stopPropagation(); schliesseMenue();
  const schlucken = x => { x.stopPropagation(); x.preventDefault(); };
  document.addEventListener('click', schlucken, { capture: true, once: true });
  setTimeout(() => document.removeEventListener('click', schlucken, true), 450);
}
function taste(e) { if (e.key === 'Escape') { e.stopPropagation(); schliesseMenue(); } }
export function schliesseMenue() { document.removeEventListener('pointerdown', aussen, true); document.removeEventListener('keydown', taste, true); offenesMenue?.remove(); offenesMenue = null; menueHinter?.remove(); menueHinter = null; }
export const menueOffen = () => !!offenesMenue;

// Blätter (Dialoge)
export function blatt(titel, inhalt, { breit = false, fuss = null, beimSchliessen } = {}) {
  const koerper = el('div', { class: 'blatt-koerper' }, inhalt);
  const b = el('div', { class: 'blatt' + (breit ? ' breit' : ''), role: 'dialog', 'aria-modal': 'true' },
    el('div', { class: 'blatt-kopf' }, el('h2', { text: titel }), knopf('x', 'Schließen', () => zu(), 'grau')), koerper, fuss ? el('div', { class: 'blatt-fuss' }, fuss) : null);
  const h = el('div', { class: 'blatt-hinter', onclick: e => { if (e.target === h) zu(); } }, b);
  const esc = e => { if (e.key === 'Escape' && !menueOffen()) { e.stopPropagation(); zu(); } };
  function zu() { document.removeEventListener('keydown', esc, true); h.classList.remove('da'); setTimeout(() => h.remove(), 220); beimSchliessen?.(); }
  document.addEventListener('keydown', esc, true);
  document.body.append(h); requestAnimationFrame(() => h.classList.add('da'));
  return { zu, koerper, titel: t => (b.querySelector('h2').textContent = t) };
}
export function fragen(titel, text, { ja = 'OK', nein = 'Abbrechen', gefahr = false } = {}) {
  return new Promise(ok => {
    let fertig = false;
    const b = blatt(titel, el('p', { text, style: { lineHeight: '1.45', color: 'var(--text-2)' } }), {
      fuss: [el('button', { class: 'taste', text: nein, onclick: () => b.zu() }), el('button', { class: 'taste ' + (gefahr ? 'gefahr' : 'primaer'), text: ja, onclick: () => { fertig = true; ok(true); b.zu(); } })],
      beimSchliessen: () => { if (!fertig) ok(false); } });
  });
}
export function eingeben(titel, wert = '', { platzhalter = '', ja = 'OK' } = {}) {
  return new Promise(ok => {
    let fertig = false;
    const i = el('input', { class: 'eingabe', value: wert, placeholder: platzhalter, onkeydown: e => { if (e.key === 'Enter') los(); } });
    const los = () => { fertig = true; ok(i.value.trim()); b.zu(); };
    const b = blatt(titel, i, { fuss: [el('button', { class: 'taste', text: 'Abbrechen', onclick: () => b.zu() }), el('button', { class: 'taste primaer', text: ja, onclick: los })], beimSchliessen: () => { if (!fertig) ok(null); } });
    setTimeout(() => i.focus(), 60);
  });
}

// Meldungen
export function meldung(text, { fehler = false, knopf: k, dauer = 3500 } = {}) {
  const m = el('div', { class: 'meldung' + (fehler ? ' fehler' : '') }, el('span', { text }));
  if (k) m.append(el('button', { text: k.text, onclick: () => { k.fn(); weg(); } }));
  document.getElementById('meldungen').append(m);
  requestAnimationFrame(() => m.classList.add('da'));
  const weg = () => { m.classList.remove('da'); setTimeout(() => m.remove(), 250); };
  const t = setTimeout(weg, dauer);
  return { weg: () => { clearTimeout(t); weg(); }, text: s => (m.firstChild.textContent = s) };
}
export const fehler = e => meldung(e?.message || String(e), { fehler: true, dauer: 5000 });

// Zeit
const TAG = 864e5;
export function zeitKurz(ms) {
  const d = new Date(ms), j = new Date(); const h0 = new Date(j).setHours(0, 0, 0, 0);
  if (ms >= h0) return d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  if (ms >= h0 - TAG) return 'Gestern';
  if (ms >= h0 - 6 * TAG) return d.toLocaleDateString('de-DE', { weekday: 'long' });
  return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit' });
}
export function zeitLang(ms) {
  const d = new Date(ms); const h0 = new Date().setHours(0, 0, 0, 0);
  const uhr = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  if (ms >= h0) return `Heute, ${uhr}`; if (ms >= h0 - TAG) return `Gestern, ${uhr}`;
  return d.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'long', year: new Date().getFullYear() === d.getFullYear() ? undefined : 'numeric' }) + ', ' + uhr;
}
export function zeitpunkt(ms) {
  const d = new Date(ms); const h0 = new Date().setHours(0, 0, 0, 0);
  const uhr = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  if (ms < h0 + TAG) return `heute ${uhr}`; if (ms < h0 + 2 * TAG) return `morgen ${uhr}`;
  return d.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' }) + ' ' + uhr;
}
export function groesse(n) { if (n < 1024) return n + ' B'; if (n < 1024 * 1024) return Math.round(n / 1024) + ' KB'; return (n / 1024 / 1024).toFixed(1).replace('.', ',') + ' MB'; }
export const FARBEN = ['#ff9500', '#34c759', '#5ac8fa', '#007aff', '#5856d6', '#af52de', '#ff2d55', '#a2845e', '#64d2ff', '#30b0c7'];
export function avatarFarbe(s) { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return FARBEN[h % FARBEN.length]; }
export function initialen(name, adr) { const t = String(name || adr || '?').replace(/["']/g, '').trim(); const w = t.split(/[\s.@_-]+/).filter(Boolean); return ((w[0]?.[0] || '?') + (w.length > 1 && name ? w[w.length - 1][0] : '')).toUpperCase(); }
export function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
// Zeitpunkte für „Später“ / „Später senden“
export function zeitVorschlaege() {
  const j = new Date(); const h = j.getHours();
  const am = (tage, std, min = 0) => { const d = new Date(); d.setDate(d.getDate() + tage); d.setHours(std, min, 0, 0); return d.getTime(); };
  const l = [];
  l.push({ text: 'In 1 Stunde', bis: Date.now() + 3600e3 });
  if (h < 17) l.push({ text: 'Heute Abend', bis: am(0, 18) });
  l.push({ text: 'Morgen früh', bis: am(1, 8) });
  if (j.getDay() !== 6 && j.getDay() !== 0 && j.getDay() !== 5) l.push({ text: 'Am Wochenende', bis: am(6 - j.getDay(), 9) });
  const bisMontag = ((8 - j.getDay()) % 7) || 7; l.push({ text: 'Nächste Woche', bis: am(bisMontag, 8) });
  return l;
}
export function zeitWaehlen(titel) {
  return new Promise(ok => {
    let fertig = false;
    const d = new Date(Date.now() + 3600e3); d.setMinutes(0, 0, 0);
    const lokal = new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
    const i = el('input', { class: 'eingabe', type: 'datetime-local', value: lokal });
    const b = blatt(titel, i, { fuss: [el('button', { class: 'taste', text: 'Abbrechen', onclick: () => b.zu() }), el('button', { class: 'taste primaer', text: 'Übernehmen', onclick: () => { fertig = true; ok(new Date(i.value).getTime() || null); b.zu(); } })], beimSchliessen: () => { if (!fertig) ok(null); } });
  });
}
