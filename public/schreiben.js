// Post – Schreiben: Antworten, Weiterleiten, Entwürfe (automatisch gesichert), Anhänge, Vorlagen, KI-Hilfe, Später senden, Nachfassen
import { api, el, sym, knopf, menue, fragen, meldung, fehler, zeitLang, zeitpunkt, groesse, esc, zeitVorschlaege, zeitWaehlen, eingeben } from './hilfen.js';
import { Z, ausgangZeigen } from './app.js';
import { wolkeDa, ausWolke, grossHochladen, grenzeMB } from './wolke.js';
import { offlineAblegen, istNetzfehler } from './extras.js';

const ADR = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]{2,}$/;
const echteKonten = () => Z.start.konten.filter(k => !k.nurEmpfang && k.anbieter !== 'wegwerf');   // nur Konten, die senden können
const eigene = () => echteKonten().flatMap(k => [{ konto: k.id, adresse: k.adresse, name: k.anzeigename }, ...(k.aliasse || []).map(a => ({ konto: k.id, adresse: a.adresse, name: a.name || k.anzeigename }))]);
const textAusHtml = h => { try { return new DOMParser().parseFromString(h || '', 'text/html').body.innerText || ''; } catch { return ''; } };
const htmlAusText = t => esc(t).replace(/\n/g, '<br>');
let offen = null;

export async function entwurfOeffnen(mailId) {
  try {
    const d = await api('/api/mail/' + mailId);
    const html = d.html ? textZuEditor(textAusHtml(d.html.html)) : htmlAusText(d.text || '');
    schreiben({ daten: { konto: d.konto, von: d.von, an: d.an.map(a => ({ name: a.name, address: a.adresse })), cc: (d.cc || []).map(a => ({ name: a.name, address: a.adresse })), betreff: d.betreff, html, entwurfMail: d.id, anhaenge: (d.anhaenge || []).map(a => ({ mail: d.id, teil: a.teil, name: a.name, typ: a.typ, groesse: a.groesse })) } });
  } catch (e) { fehler(e); }
}
function textZuEditor(t) { return htmlAusText(t); }

// Empfänger, Absender und Betreff für eine Antwort bestimmen (auch für die Schnellantwort)
export function antwortKopf(m, art) {
  const meine = eigene(); const eigeneSet = new Set(meine.map(x => x.adresse));
  const an0 = [...(m.an || []), ...(m.cc || [])].map(a => a.adresse);
  // Mails an eine Wegwerf-Adresse beantwortet das erste echte Konto
  const konto = echteKonten().some(k => k.id === m.konto) ? m.konto : echteKonten()[0]?.id;
  const von = meine.find(x => x.konto === konto && an0.includes(x.adresse))?.adresse || echteKonten().find(k => k.id === konto)?.adresse;
  let an = m.rolle === 'sent' ? m.an.map(a => ({ name: a.name, address: a.adresse })) : [{ name: m.von_name, address: m.antwort_an || m.von }], cc = [];
  if (art === 'allen') { const schon = new Set(an.map(a => a.address)); cc = [...(m.rolle === 'sent' ? [] : m.an), ...(m.cc || [])].filter(a => !eigeneSet.has(a.adresse) && !schon.has(a.adresse)).map(a => ({ name: a.name, address: a.adresse })); }
  return { konto, von, an, cc, betreff: /^(re|aw):/i.test(m.betreff) ? m.betreff : 'Re: ' + (m.betreff || '') };
}
const HUELLE = h => `<div style="font-family:-apple-system,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.45">${h.replace(/<blockquote>/g, '<blockquote type="cite" style="margin:6px 0 6px 4px;padding-left:10px;border-left:2px solid #c7c7cc;color:#555">')}</div>`;
const zitat = m => `<br><div class="zitierte"><br>Am ${esc(new Date(m.datum).toLocaleString('de-DE', { dateStyle: 'long', timeStyle: 'short' }))} schrieb ${esc(m.von_name || m.von)}:<br><blockquote>${htmlAusText((m.text || (m.html ? textAusHtml(m.html.html) : '')).slice(0, 50000))}</blockquote></div>`;
// Signatur: je Absenderadresse (HTML, mit Bild) oder die Text-Signatur des Kontos (2.13.0)
export function signaturHtml(kontoId, adresse) {
  const k = Z.start.konten.find(x => x.id === kontoId); if (!k) return '';
  const h = k.signaturen?.[String(adresse || '').toLowerCase()]; if (h) return h;
  return k.signatur ? htmlAusText(k.signatur) : '';
}
// Schnellantwort: Text direkt unter der Unterhaltung, gleiche Rückgängig-Frist wie sonst
export async function schnellSenden(m, text, art = 'antwort') {
  const k = antwortKopf(m, art); const sig = signaturHtml(k.konto, k.von);
  const daten = { ...k, bcc: [], html: HUELLE(htmlAusText(text) + (sig ? '<br><br>-- <br>' + sig : '') + zitat(m)), anhaenge: [], antwortAufId: m.id, antwortAufMsgid: m.msgid, bezuege: m.bezuege, art, nachfassen: 0 };
  let r;
  try { if (!navigator.onLine) throw new TypeError('offline'); r = await api('/api/senden', { daten: { daten } }); }
  catch (e) { if (istNetzfehler(e)) { offlineAblegen(daten); return; } throw e; }
  Z.start.ausgang = r.ausgang; ausgangZeigen();
  const sek = Math.round((r.senden_um - Date.now()) / 1000);
  meldung('Wird gesendet …', { dauer: Math.max(1500, sek * 1000), knopf: sek > 1 ? { text: 'Rückgängig', fn: async () => { try { const z = await api('/api/senden/zurueck', { daten: { id: r.id } }); Z.start.ausgang = z.ausgang; ausgangZeigen(); schreiben({ art, mail: m, text }); } catch (e) { fehler(e); } } } : null });
}

export function schreiben(opt = {}) {
  if (offen) { offen.vorne(); if (!opt.art && !opt.daten && !opt.an) return; }
  if (!echteKonten().length) { meldung('Zum Schreiben bitte zuerst ein Mail-Konto hinzufügen'); return; }
  const m = opt.mail, art = opt.art;
  const d = opt.daten ? structuredClone(opt.daten) : {};
  const meine = eigene();
  // Absender: bei Antworten die Adresse, an die die Mail ging
  let von = d.von, konto = d.konto || opt.konto || m?.konto || echteKonten().find(k => Z.box === 'eingang:' + k.id)?.id || echteKonten()[0].id;
  if (!echteKonten().some(k => k.id === konto)) konto = echteKonten()[0].id;
  if (!von && m) { const an = [...(m.an || []), ...(m.cc || [])].map(a => a.adresse); von = meine.find(x => x.konto === m.konto && an.includes(x.adresse))?.adresse; }
  // Neue Mail ohne Bezug: der zuletzt benutzte Absender (wie Apple Mail)
  if (!von && !m && !d.konto && !opt.konto) { try { const l = JSON.parse(localStorage.getItem('post.absender') || 'null'); const x = l && meine.find(y => y.konto === l.konto && y.adresse === l.adresse); if (x && !Z.box.startsWith('eingang:')) { konto = x.konto; von = x.adresse; } } catch {} }
  if (!von) von = Z.start.konten.find(k => k.id === konto)?.adresse;
  let an = d.an || (opt.an || []).map(a => ({ name: a.name || '', address: a.adresse || a.address })), cc = d.cc || [], bcc = d.bcc || [], betreff = d.betreff ?? opt.betreff ?? '';
  const eigeneSet = new Set(meine.map(x => x.adresse));
  if (m && (art === 'antwort' || art === 'allen')) {
    const ziel = m.rolle === 'sent' ? m.an.map(a => ({ name: a.name, address: a.adresse })) : [{ name: m.von_name, address: m.antwort_an || m.von }];
    an = ziel;
    if (art === 'allen') { const schon = new Set(an.map(a => a.address)); cc = [...(m.rolle === 'sent' ? [] : m.an), ...(m.cc || [])].filter(a => !eigeneSet.has(a.adresse) && !schon.has(a.adresse)).map(a => ({ name: a.name, address: a.adresse })); }
    betreff = /^(re|aw):/i.test(m.betreff) ? m.betreff : 'Re: ' + (m.betreff || '');
  }
  if (m && art === 'weiter') betreff = /^(wg|fwd?):/i.test(m.betreff) ? m.betreff : 'WG: ' + (m.betreff || '');
  const anhaenge = d.anhaenge ? d.anhaenge.slice() : (m && art === 'weiter' ? (m.anhaenge || []).map(a => ({ mail: m.id, teil: a.teil, name: a.name, typ: a.typ, groesse: a.groesse })) : (opt.anhaenge || []).slice());
  const entwurfId = d.entwurfId || Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
  let nachfassen = d.nachfassen || 0;

  // ---------- Felder ----------
  const vonSelect = el('select', { 'aria-label': 'Von' }, echteKonten().map(k => el('optgroup', { label: k.bezeichnung || k.adresse },
    meine.filter(x => x.konto === k.id).map(x => el('option', { value: x.konto + '|' + x.adresse, selected: x.adresse === von && x.konto === konto ? true : null, text: x.adresse })))));
  vonSelect.onchange = () => { const [k, a] = vonSelect.value.split('|'); konto = +k; von = a; signaturSetzen(); geaendert(); };
  const felder = { an: empfaengerFeld('An', an), cc: empfaengerFeld('Kopie', cc), bcc: empfaengerFeld('Blind', bcc) };
  const ccZeigen = !!(cc.length || bcc.length);
  felder.cc.feld.hidden = !ccZeigen; felder.bcc.feld.hidden = !ccZeigen;
  felder.an.feld.append(el('button', { class: 'knopf grau', title: 'Kopie/Blindkopie', hidden: ccZeigen, onclick: e => { felder.cc.feld.hidden = false; felder.bcc.feld.hidden = false; e.currentTarget.hidden = true; } }, el('span', { text: 'Cc/Bcc', style: { fontSize: '13px' } })));
  const betreffFeld = el('input', { value: betreff, 'aria-label': 'Betreff', oninput: () => { titel.textContent = betreffFeld.value || 'Neue E-Mail'; geaendert(); } });
  const editor = el('div', { class: 'editor', contenteditable: 'true', 'data-platzhalter': 'Nachricht', spellcheck: 'true', oninput: () => geaendert() });
  // Inhalt
  if (d.html) editor.innerHTML = d.html;
  else {
    editor.innerHTML = opt.text ? htmlAusText(opt.text) : '<br>';
    if (m && (art === 'antwort' || art === 'allen' || art === 'weiter')) {
      const orig = m.text || (m.html ? textAusHtml(m.html.html) : '');
      const z = el('div', { class: 'zitierte' });
      if (art === 'weiter') z.innerHTML = `<br>Anfang der weitergeleiteten Nachricht:<br><blockquote><b>Von:</b> ${esc(m.von_name ? `${m.von_name} <${m.von}>` : m.von)}<br><b>Betreff:</b> ${esc(m.betreff)}<br><b>Datum:</b> ${esc(zeitLang(m.datum))}<br><b>An:</b> ${esc(m.an.map(a => a.adresse).join(', '))}<br><br>${htmlAusText(orig)}</blockquote>`;
      else z.innerHTML = `<br>Am ${esc(new Date(m.datum).toLocaleString('de-DE', { dateStyle: 'long', timeStyle: 'short' }))} schrieb ${esc(m.von_name || m.von)}:<br><blockquote>${htmlAusText(orig.slice(0, 50000))}</blockquote>`;
      editor.append(z);
    }
    signaturSetzen();
  }
  function signaturSetzen() {
    editor.querySelector('.signatur')?.remove();
    const s = signaturHtml(konto, von);
    if (!s) return;
    const sig = el('div', { class: 'signatur' }); sig.innerHTML = '<br>-- <br>' + s;
    const z = editor.querySelector('.zitierte'); z ? editor.insertBefore(sig, z) : editor.append(sig);
  }
  const anhangListe = el('div', { class: 's-anhaenge' });
  const anhaengeZeigen = () => anhangListe.replaceChildren(...anhaenge.map((a, i) => el('div', { class: 'anhang', title: a.name },
    el('div', { style: { minWidth: 0 } }, el('div', { class: 'anhang-name', text: a.name }), el('div', { class: 'anhang-groesse', text: a.laedt ? 'lädt …' : groesse(a.groesse || 0) })),
    el('button', { title: 'Entfernen', onclick: () => { anhaenge.splice(i, 1); anhaengeZeigen(); geaendert(); } }, sym('x', 14)))));
  anhaengeZeigen();
  const datei = el('input', { type: 'file', multiple: true, hidden: true, onchange: () => { hochladen([...datei.files]); datei.value = ''; } });
  async function hochladen(dateien) {
    for (const f of dateien) {
      // Große Dateien (2.13.0): gleich in die Wolke und nur einen Link in die Mail
      if (wolkeDa() && f.size > grenzeMB() * 1024 * 1024) { grossHochladen(f, linkEinfuegen); continue; }
      if (f.size > 30 * 1024 * 1024) { fehler(new Error(`${f.name} ist größer als 30 MB`)); continue; }
      const a = { name: f.name, typ: f.type || 'application/octet-stream', groesse: f.size, laedt: true }; anhaenge.push(a); anhaengeZeigen();
      try { const r = await api(`/api/hochladen?name=${encodeURIComponent(f.name)}&typ=${encodeURIComponent(a.typ)}`, { roh: f }); a.upload = r.id; delete a.laedt; }
      catch (e) { fehler(e); anhaenge.splice(anhaenge.indexOf(a), 1); }
      anhaengeZeigen(); geaendert();
    }
  }
  // Link auf eine Wolke-Datei in den Text (vor Signatur und Zitat)
  function linkEinfuegen({ url, name, groesse: g, ablauf }) {
    const p = el('div', { class: 'wolke-link' }); p.innerHTML = `📎 <a href="${esc(url)}">${esc(name)}</a> (${esc(groesse(g || 0))}${ablauf ? ', abrufbar bis ' + esc(new Date(ablauf).toLocaleDateString('de-DE')) : ''})`;
    const vor = editor.querySelector('.signatur') || editor.querySelector('.zitierte');
    vor ? editor.insertBefore(p, vor) : editor.append(p);
    geaendert();
  }
  // Nachfassen
  const nfBox = el('input', { type: 'checkbox', checked: nachfassen ? true : null, onchange: () => { nachfassen = nfBox.checked ? (Z.start.einstellungen.nachfassenTage || 3) : 0; } });
  const titel = el('h2', { text: betreff || 'Neue E-Mail' });
  const sendenKnopf = el('button', { class: 'senden-knopf', title: 'Senden (⌘↩)', onclick: () => senden() }, sym('pfeilhoch', 20));
  const ki = Z.start.ki?.da && Z.start.einstellungen.kiAn;
  const werkzeug = el('div', { class: 's-werkzeug' },
    knopf('fett', 'Fett', () => befehl('bold')), knopf('kursiv', 'Kursiv', () => befehl('italic')), knopf('unter', 'Unterstrichen', () => befehl('underline')),
    knopf('liste', 'Aufzählung', () => befehl('insertUnorderedList')),
    knopf('link', 'Link', async () => { const sel = window.getSelection(); const r = sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null; const u = await eingeben('Link einfügen', 'https://'); if (u) { editor.focus(); if (r) { sel.removeAllRanges(); sel.addRange(r); } document.execCommand(r && !r.collapsed ? 'createLink' : 'insertHTML', false, r && !r.collapsed ? u : `<a href="${esc(u)}">${esc(u)}</a>`); } }),
    knopf('klammer', 'Anhang', () => datei.click()),
    wolkeDa() ? knopf('wolke', `Aus ${Z.start.ich.ablageName || 'Nextcloud'}`, () => ausWolke({ hinzu: (a, status) => { if (status === 'weg') anhaenge.splice(anhaenge.indexOf(a), 1); else if (status === true) anhaenge.push(a); anhaengeZeigen(); geaendert(); }, link: linkEinfuegen })) : null,
    knopf('vorlage', 'Vorlagen', e => vorlagenMenue(e.currentTarget)),
    ki ? knopf('funken', 'KI-Hilfe', e => kiMenue(e.currentTarget), 'ki') : null);
  function befehl(c) { editor.focus(); document.execCommand(c); }
  const fenster = el('div', { class: 'schreiben', role: 'dialog', 'aria-label': 'E-Mail schreiben' },
    el('div', { class: 's-kopf' }, el('button', { class: 'knopf', text: 'Abbrechen', onclick: () => schliessen() }), titel, el('button', { class: 'knopf grau', title: 'Später senden', onclick: e => spaeterMenue(e.currentTarget) }, sym('uhr')), sendenKnopf),
    felder.an.feld, felder.cc.feld, felder.bcc.feld,
    el('div', { class: 's-feld', hidden: meine.length < 2 }, el('label', { text: 'Von' }), vonSelect),
    el('div', { class: 's-feld' }, el('label', { text: 'Betreff' }), betreffFeld),
    werkzeug, editor, anhangListe, datei,
    el('div', { class: 's-fuss' }, el('label', {}, nfBox, `Erinnern, falls in ${Z.start.einstellungen.nachfassenTage || 3} Tagen keine Antwort`), el('span', { style: { flex: 1 } }), el('span', { class: 'gespeichert', text: '' })));
  const hinter = el('div', { class: 'schreiben-hinter' }, fenster);
  // Ablegen, Einfügen
  fenster.addEventListener('dragover', e => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); fenster.classList.add('ablage-ziel'); } });
  fenster.addEventListener('dragleave', e => { if (!fenster.contains(e.relatedTarget)) fenster.classList.remove('ablage-ziel'); });
  fenster.addEventListener('drop', e => { if (!e.dataTransfer.files.length) return; e.preventDefault(); fenster.classList.remove('ablage-ziel'); hochladen([...e.dataTransfer.files]); });
  editor.addEventListener('paste', e => {
    const f = [...(e.clipboardData?.files || [])]; if (f.length) { e.preventDefault(); hochladen(f); return; }
    const h = e.clipboardData?.getData('text/html'); if (h) { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); }
  });
  fenster.addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); senden(); } if (e.key === 'Escape' && !document.querySelector('.menue,.blatt-hinter')) { e.stopPropagation(); schliessen(); } });
  document.body.append(hinter); requestAnimationFrame(() => hinter.classList.add('da'));
  setTimeout(() => { if (!felder.an.liste().length) felder.an.eingabe.focus(); else { editor.focus(); const r = document.createRange(); r.setStart(editor, 0); r.collapse(true); const s = getSelection(); s.removeAllRanges(); s.addRange(r); } }, 80);

  // ---------- Entwurf ----------
  let aenderung = 0, gesichert = 0, timer = null, serverTimer = null, serverStand = 0, laufend = Promise.resolve(), zuFenster = false;
  // Lokal nach 3 s, im Ordner Entwürfe (auf allen Geräten sichtbar) nach 15 s Ruhe
  function geaendert() {
    aenderung++; clearTimeout(timer); timer = setTimeout(sichern, 3000);
    clearTimeout(serverTimer); serverTimer = setTimeout(() => { if (!zuFenster && !leer() && aenderung !== serverStand) sichern(true); }, 15000);
  }
  function daten() {
    return { konto, von, an: felder.an.liste(), cc: felder.cc.liste(), bcc: felder.bcc.liste(), betreff: betreffFeld.value, html: editor.innerHTML,
      anhaenge: anhaenge.filter(a => !a.laedt).map(a => a.upload ? { upload: a.upload, name: a.name, typ: a.typ, groesse: a.groesse } : { mail: a.mail, teil: a.teil, name: a.name, typ: a.typ, groesse: a.groesse }),
      antwortAufId: (art === 'antwort' || art === 'allen' || art === 'weiter') ? m?.id : d.antwortAufId, antwortAufMsgid: (art === 'antwort' || art === 'allen') ? m?.msgid : d.antwortAufMsgid,
      bezuege: (art === 'antwort' || art === 'allen') ? m?.bezuege : d.bezuege, art: art || d.art, entwurfId, entwurfMail: d.entwurfMail, nachfassen };
  }
  function sichern(server = false) {
    if (aenderung === gesichert && !server) return laufend;
    const n = aenderung;
    laufend = laufend.then(async () => {
      try { await api('/api/entwurf', { daten: { id: entwurfId, daten: daten(), server } }); gesichert = n; if (server) serverStand = n; fenster.querySelector('.gespeichert').textContent = server ? 'Entwurf gesichert' : 'Gesichert'; } catch {}
    });
    return laufend;
  }
  const leer = () => !felder.an.liste().length && !betreffFeld.value.trim() && !textAusHtml(editor.innerHTML.replace(/<div class="signatur">[\s\S]*$/, '')).trim() && !anhaenge.length;
  async function schliessen(ohneFrage = false) {
    clearTimeout(timer); clearTimeout(serverTimer);
    if (!ohneFrage && !leer() && aenderung > 0) {
      return menue(fenster.querySelector('.s-kopf .knopf'), [
        { text: 'Als Entwurf sichern', sym: 'entwurf', fn: async () => { await sichern(true); zu(); meldung('Entwurf gesichert'); } },
        { text: 'Entwurf löschen', sym: 'papierkorb', gefahr: true, fn: async () => { await api('/api/entwurf/' + entwurfId, { methode: 'DELETE', daten: { entwurfMail: d.entwurfMail } }).catch(() => {}); zu(); } },
        { text: 'Weiter schreiben', sym: 'neu', fn: () => {} }]);
    }
    if (leer() || !aenderung) api('/api/entwurf/' + entwurfId, { methode: 'DELETE', daten: {} }).catch(() => {});
    zu();
  }
  function zu() { zuFenster = true; clearTimeout(timer); clearTimeout(serverTimer); window.visualViewport?.removeEventListener('resize', tastaturPassen); window.visualViewport?.removeEventListener('scroll', tastaturPassen); hinter.classList.remove('da'); setTimeout(() => hinter.remove(), 220); offen = null; }
  // iPhone: Fenster endet über der Tastatur, damit Senden und Text sichtbar bleiben
  function tastaturPassen() { const v = window.visualViewport; if (!v || innerWidth > 700) return; hinter.style.height = v.height + 'px'; hinter.style.top = v.offsetTop + 'px'; hinter.style.bottom = 'auto'; }
  window.visualViewport?.addEventListener('resize', tastaturPassen); window.visualViewport?.addEventListener('scroll', tastaturPassen);

  // ---------- Senden ----------
  async function senden(wann) {
    const dd = daten();
    const falsch = [...dd.an, ...dd.cc, ...dd.bcc].filter(a => !ADR.test(a.address));
    if (!dd.an.length && !dd.cc.length && !dd.bcc.length) { fehler(new Error('Bitte einen Empfänger eintragen')); felder.an.eingabe.focus(); return; }
    if (falsch.length) { fehler(new Error('Ungültige Adresse: ' + falsch.map(a => a.address).join(', '))); return; }
    if (anhaenge.some(a => a.laedt)) { fehler(new Error('Anhänge werden noch hochgeladen')); return; }
    if (!dd.betreff.trim() && !await fragen('Ohne Betreff senden?', 'Die E-Mail hat keinen Betreff.', { ja: 'Senden' })) return;
    // „Anhang vergessen?“ – eigener Text ohne Zitat und Signatur; ein eingefügter Wolke-Link zählt als Anhang
    const eigen = (() => { const k = editor.cloneNode(true); k.querySelectorAll('.zitierte,.signatur').forEach(x => x.remove()); return textAusHtml(k.innerHTML) + ' ' + dd.betreff; })();
    if (/\banh(a|ä)ng|anbei|beigefügt|beiliegend|angehängt|im anhang|attach(ed|ment)|enclosed|siehe pdf|als pdf/i.test(eigen) && !anhaenge.length && !editor.querySelector('.wolke-link') && !await fragen('Anhang vergessen?', 'Im Text steht etwas von einem Anhang, aber es ist keiner dabei.', { ja: 'Trotzdem senden', nein: 'Zurück' })) return;
    // eigene HTML-Hülle
    dd.html = `<div style="font-family:-apple-system,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.45">${dd.html.replace(/<blockquote>/g, '<blockquote type="cite" style="margin:6px 0 6px 4px;padding-left:10px;border-left:2px solid #c7c7cc;color:#555">')}</div>`;
    sendenKnopf.disabled = true; clearTimeout(timer); clearTimeout(serverTimer);
    try {
      if (!navigator.onLine) throw new TypeError('offline');
      await laufend;
      const r = await api('/api/senden', { daten: { daten: dd, wann } });
      try { localStorage.setItem('post.absender', JSON.stringify({ konto, adresse: von })); } catch {}
      clearTimeout(timer); zu(); Z.start.ausgang = r.ausgang; ausgangZeigen();
      if (wann) { meldung('Wird gesendet ' + zeitpunkt(r.senden_um), { dauer: 4000 }); return; }
      const sek = Math.round((r.senden_um - Date.now()) / 1000);
      const t = meldung(`Wird gesendet …`, { dauer: Math.max(1500, sek * 1000), knopf: sek > 1 ? { text: 'Rückgängig', fn: async () => { try { const z = await api('/api/senden/zurueck', { daten: { id: r.id } }); Z.start.ausgang = z.ausgang; ausgangZeigen(); z.daten.html = z.daten.html.replace(/^<div style="[^"]*">/, '').replace(/<\/div>$/, '').replace(/<blockquote type="cite"[^>]*>/g, '<blockquote>'); schreiben({ daten: z.daten, art: z.daten.art }); } catch (e) { fehler(e); } } } : null });
    } catch (e) {
      // Ohne Netz (2.13.0): im Gerät ablegen und später automatisch senden
      if (istNetzfehler(e)) { if (anhaenge.some(a => !a.upload && !a.mail)) { fehler(new Error('Ohne Netz lassen sich keine neuen Anhänge hochladen')); sendenKnopf.disabled = false; return; } offlineAblegen(dd, wann); zu(); return; }
      fehler(e); sendenKnopf.disabled = false;
    }
  }
  function spaeterMenue(anker) {
    menue(anker, [{ titel: 'Später senden' }, ...zeitVorschlaege().filter(v => v.text !== 'In 1 Stunde').map(v => ({ text: v.text, klein: zeitpunkt(v.bis), fn: () => senden(v.bis) })),
      { text: 'Zeitpunkt wählen …', sym: 'heute', fn: async () => { const t = await zeitWaehlen('Senden am'); if (t) senden(t); } }]);
  }
  function vorlagenMenue(anker) {
    const l = Z.start.vorlagen || [];
    menue(anker, [l.length ? { titel: 'Vorlage einfügen' } : { titel: 'Noch keine Vorlagen' },
      ...l.map(v => ({ text: v.name, fn: () => { editor.focus(); document.execCommand('insertHTML', false, htmlAusText(v.text)); if (v.betreff && !betreffFeld.value) betreffFeld.value = v.betreff; geaendert(); } })),
      '-', { text: 'Text als Vorlage sichern …', sym: 'plus', fn: async () => { const name = await eingeben('Name der Vorlage', betreffFeld.value); if (!name) return; const kopie = editor.cloneNode(true); kopie.querySelectorAll('.signatur,.zitierte').forEach(x => x.remove()); const r = await api('/api/vorlagen', { daten: { name, betreff: betreffFeld.value, text: kopie.innerText.trim() } }).catch(fehler); if (r) { Z.start.vorlagen = r.vorlagen; meldung('Vorlage gesichert'); } } }]);
  }
  function eigenerText() { const k = editor.cloneNode(true); k.querySelectorAll('.signatur,.zitierte').forEach(x => x.remove()); return k.innerText.trim(); }
  function eigenenTextErsetzen(t) {
    [...editor.childNodes].forEach(n => { if (!(n.classList?.contains('signatur') || n.classList?.contains('zitierte'))) n.remove(); });
    const neu = document.createElement('div'); neu.innerHTML = htmlAusText(t) + '<br>'; editor.prepend(...neu.childNodes); geaendert();
  }
  function kiMenue(anker) {
    const lauf = async (weg, daten, text) => {
      const m2 = meldung(text + ' …', { dauer: 60000 });
      try { const r = await api(weg, { daten }); eigenenTextErsetzen(r.text); Z.start.ki = r.ki; m2.weg(); meldung('Fertig – du kannst alles noch ändern', { dauer: 2500 }); } catch (e) { m2.weg(); fehler(e); }
    };
    menue(anker, [{ titel: 'KI-Hilfe (Claude Haiku)' },
      { text: 'Aus Stichpunkten schreiben', sym: 'funken', fn: () => { const t = eigenerText(); if (!t) return meldung('Erst ein paar Stichpunkte in die Nachricht schreiben'); lauf('/api/ki/entwerfen', { stichpunkte: t, id: m?.id || d.antwortAufId }, 'Schreibe'); } },
      '-', ...[['korrigieren', 'Rechtschreibung korrigieren'], ['freundlicher', 'Freundlicher'], ['kuerzer', 'Kürzer'], ['formeller', 'Förmlicher (Sie)'], ['lockerer', 'Lockerer (Du)'], ['englisch', 'Ins Englische']]
        .map(([a, t]) => ({ text: t, fn: () => { const x = eigenerText(); if (!x) return meldung('Noch kein Text da'); lauf('/api/ki/umschreiben', { text: x, art: a, id: m?.id || d.antwortAufId }, t); } }))]);
  }

  // ---------- Empfängerfeld ----------
  function empfaengerFeld(beschriftung, start) {
    const werte = start.map(a => ({ name: a.name || '', address: (a.address || a.adresse || '').toLowerCase() })).filter(a => a.address);
    const chips = el('div', { class: 'chips' });
    const eingabe = el('input', { type: 'email', autocomplete: 'off', autocapitalize: 'none', 'aria-label': beschriftung, multiple: true });
    const feld = el('div', { class: 's-feld', onclick: e => { if (e.target === feld || e.target === chips) eingabe.focus(); } }, el('label', { text: beschriftung + ':' }), chips);
    let vs = null, aktiv = 0, treffer = [];
    const zeigen = () => { chips.replaceChildren(...werte.map((a, i) => el('span', { class: 'chip' + (ADR.test(a.address) ? '' : ' falsch'), title: a.address }, el('span', { text: a.name || a.address }), el('button', { title: 'Entfernen', onclick: e => { e.stopPropagation(); werte.splice(i, 1); zeigen(); geaendert(); } }, sym('x', 12)))), eingabe); };
    const hinzu = (a) => { a.address = a.address.trim().toLowerCase().replace(/^mailto:/, ''); if (a.address && !werte.some(x => x.address === a.address)) werte.push(a); eingabe.value = ''; zeigen(); vsWeg(); geaendert(); eingabe.focus(); };
    const vsWeg = () => { vs?.remove(); vs = null; };
    const uebernehmen = () => { const t = eingabe.value.trim(); if (!t) return false; for (const teil of t.split(/[,;]\s*/)) { const mm = /^(.*?)<([^>]+)>$/.exec(teil); hinzu(mm ? { name: mm[1].trim().replace(/^"|"$/g, ''), address: mm[2] } : { name: '', address: teil }); } return true; };
    eingabe.addEventListener('input', async () => {
      const q = eingabe.value.trim();
      if (/[,;]$/.test(eingabe.value)) { uebernehmen(); return; }
      if (q.length < 1) return vsWeg();
      const r = await api('/api/kontakte?q=' + encodeURIComponent(q)).catch(() => ({ kontakte: [] }));
      if (eingabe.value.trim() !== q) return;
      treffer = r.kontakte; aktiv = 0; vsWeg();
      if (!treffer.length) return;
      vs = el('div', { class: 'vorschlaege' }, treffer.map((k, i) => el('button', { class: i === 0 ? 'an' : '', onmousedown: e => { e.preventDefault(); hinzu({ name: k.name, address: k.adresse }); } },
        el('span', {}, k.name || k.adresse, k.vip ? ' ★' : '', k.schueler ? el('span', { class: 'plakette gruen', style: { marginLeft: '6px' }, text: k.schueler }) : null), el('small', { text: k.adresse }))));
      feld.append(vs);
    });
    eingabe.addEventListener('keydown', e => {
      if (vs && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); aktiv = (aktiv + (e.key === 'ArrowDown' ? 1 : -1) + treffer.length) % treffer.length; vs.querySelectorAll('button').forEach((b, i) => b.classList.toggle('an', i === aktiv)); return; }
      if ((e.key === 'Enter' || e.key === 'Tab') && vs && treffer[aktiv]) { e.preventDefault(); hinzu({ name: treffer[aktiv].name, address: treffer[aktiv].adresse }); return; }
      if (e.key === 'Enter' || e.key === ',' || e.key === ';') { if (uebernehmen()) e.preventDefault(); return; }
      if (e.key === 'Backspace' && !eingabe.value && werte.length) { werte.pop(); zeigen(); geaendert(); }
      if (e.key === 'Escape' && vs) { e.stopPropagation(); vsWeg(); }
    });
    eingabe.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== eingabe) { uebernehmen(); vsWeg(); } }, 150));
    zeigen();
    return { feld, eingabe, liste: () => { if (eingabe.value.trim()) uebernehmen(); return werte.slice(); } };
  }
  offen = { vorne: () => fenster.scrollIntoView() };
  if (d.html || opt.text) aenderung = 1;
}
