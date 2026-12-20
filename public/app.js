// Post – eigener Mail-Client. Aufbau wie Apple Mail: Postfächer | Liste | Lesen (am Handy als Stapel).
import { api, el, sym, knopf, menue, blatt, fragen, eingeben, meldung, fehler, zeitKurz, zeitLang, zeitpunkt, groesse, avatarFarbe, initialen, esc, zeitVorschlaege, zeitWaehlen, menueOffen } from './hilfen.js';
import { schreiben, entwurfOeffnen, schnellSenden } from './schreiben.js';
import { ansehen, ansehbar, artVon, alsPdfVorschau, laden as anhangLaden, inWolke, teilUrl, pdfVorschau } from './betrachter.js';
import { einstellungen, kontoAssistent } from './einstellungen.js';
import { neueAdresse, verwalten as wegwerfVerwalten, codeLeiste, kopieren as wwKopieren } from './wegwerf.js';
import { regelAusMail } from './regeln.js';
import { mailInWolke, wolkeDa } from './wolke.js';
import { assistentOeffnen } from './assistent.js';
import { warnKarte, linksPruefen, einladungKarte, absenderBild, spaltenZiehbar, offlineListe, offlineSenden, offlineVerwerfen, offlineAnzeigeSetzen } from './extras.js';

export const Z = { start: null, box: 'alle', kat: '', mails: [], vor: 0, weiter: false, nachladen: null, offen: null, auswahl: new Set(), waehlt: false, suche: '', laedt: false, faden: [], nur: '', letzteWahl: null };
const $ = s => document.querySelector(s);
const schmal = () => innerWidth <= 700;
export const geraet = (() => { try { let g = localStorage.getItem('post.geraet'); if (!g) { g = Math.random().toString(36).slice(2, 10); localStorage.setItem('post.geraet', g); } return g; } catch { return 'ohne'; } })();

// ---------- Start ----------
async function los() {
  // Vom Gerät gemerkt (18.12.2026): Post steht sofort da, die frischen Daten kommen im Hintergrund nach
  const vorher = ablageLesen('start');
  if (vorher?.konten?.length && vorher.einstellungen) {
    Z.start = vorher; Z.vomGeraet = true; oberflaecheStarten();
    try { Z.start = await api('/api/start'); }
    catch (e) { if (e.code === 401) { ablageLeeren(); location.reload(); } return; }
    Z.vomGeraet = false; ablageSchreiben('start', Z.start);
    themaSetzen(Z.start.einstellungen.thema);
    document.documentElement.style.setProperty('--zeilen', Z.start.einstellungen.vorschauZeilen || 2);
    seitenleiste();
    if (!Z.start.konten.length) willkommen();
    dienstArbeiter();
    return;
  }
  try { Z.start = await api('/api/start'); }
  catch (e) { if (e.code === 401) return anmeldeSeite(); document.getElementById('app').replaceChildren(el('div', { class: 'leer' }, el('h3', { text: 'Post ist gerade nicht erreichbar' }), el('p', { text: e.message }), el('button', { class: 'taste', text: 'Neu laden', onclick: () => location.reload() }))); return; }
  ablageSchreiben('start', Z.start);
  oberflaecheStarten(); dienstArbeiter();
}
function oberflaecheStarten() {
  themaSetzen(Z.start.einstellungen.thema);
  document.documentElement.style.setProperty('--zeilen', Z.start.einstellungen.vorschauZeilen || 2);
  aufbauen();
  if (!Z.start.konten.length) willkommen();
  verbindenLive();
  sichtbarMelden(); tastaturFolgen();
  navigator.serviceWorker?.addEventListener('message', e => { if (e.data?.url) { location.hash = e.data.url.replace(/^\/?#?/, '#'); } });
  window.addEventListener('hashchange', route);
  route();
}
function dienstArbeiter() { if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js?v=' + Z.start.version).catch(() => {}); }
// Ablage auf dem Gerät (localStorage, nur in dieser App): Startdaten und die zuletzt gezeigten Listen.
// Beim Abmelden wird sie geleert.
const ABLAGE = 'post.ablage.';
function ablageLesen(k) { try { return JSON.parse(localStorage.getItem(ABLAGE + k) || 'null'); } catch { return null; } }
function ablageSchreiben(k, v) { try { localStorage.setItem(ABLAGE + k, JSON.stringify(v)); } catch { try { localStorage.removeItem(ABLAGE + 'listen'); } catch {} } }
export function ablageLeeren() { try { for (const k of Object.keys(localStorage)) if (k.startsWith(ABLAGE)) localStorage.removeItem(k); } catch {} }
let listenAblageTimer = null;
function listeAufsGeraet(schluessel, l) {
  clearTimeout(listenAblageTimer);
  listenAblageTimer = setTimeout(() => {
    const alle = ablageLesen('listen') || {};
    alle[schluessel] = { zeit: Date.now(), mails: l.mails.slice(0, 60), vor: l.vor, weiter: l.weiter, nachladen: l.nachladen };
    const behalten = Object.entries(alle).sort((a, b) => b[1].zeit - a[1].zeit).slice(0, 6);
    ablageSchreiben('listen', Object.fromEntries(behalten));
  }, 1500);
}
export async function neuLaden() { Z.start = await api('/api/start'); ablageSchreiben('start', Z.start); document.querySelector('.willkommen')?.remove(); seitenleiste(); listeLaden(); if (!Z.start.konten.length) willkommen(); }
function willkommen() {
  if (document.querySelector('.willkommen')) return;
  document.body.append(el('div', { class: 'willkommen' }, el('div', { class: 'wk-innen' },
    el('img', { src: '/icons/post.svg', alt: '', class: 'wk-bild' }), el('h1', { text: 'Willkommen bei Post' }),
    el('p', { text: 'Dein eigener Mail-Client. Alle Konten an einem Ort, auf deinem Server.' }),
    el('div', { class: 'wk-punkte' }, [['eingang', 'Alle Postfächer zusammen', 'iCloud, Gmail, Outlook, Proton, Tuta, GMX und eigene Domains'], ['glocke', 'Sofort da', 'Neue Mails kommen in Sekunden, auch als Mitteilung aufs iPhone'], ['schild', 'Deins', 'Zugänge liegen verschlüsselt auf deinem Server, Zählpixel werden blockiert']]
      .map(([s2, t, u]) => el('div', { class: 'wk-punkt' }, el('span', {}, sym(s2, 22)), el('div', {}, el('b', { text: t }), el('small', { text: u }))))),
    el('button', { class: 'taste primaer breit', text: 'Erstes Konto hinzufügen', onclick: () => kontoAssistent({ erstes: true, fertig: neuLaden }) }))));
}
function themaSetzen(t) { if (t && t !== 'system') document.documentElement.setAttribute('data-theme', t); else document.documentElement.removeAttribute('data-theme'); try { localStorage.setItem('post.thema', JSON.stringify(t || 'system')); } catch {} }
export { themaSetzen };

async function anmeldeSeite() {
  // Je nach Einrichtung: eigenes Passwort (beim ersten Mal mit Einrichtungscode) oder Nextcloud-Konto
  let art = { art: 'nextcloud' }; try { art = await (await fetch('/api/anmeldung')).json(); } catch {}
  const lokal = art.art === 'lokal', neu = lokal && art.einrichten;
  const user = el('input', { class: 'eingabe', placeholder: 'Benutzer (Nextcloud)', autocomplete: 'username', autocapitalize: 'none', hidden: lokal });
  const code = el('input', { class: 'eingabe', placeholder: 'Einrichtungscode', autocomplete: 'off', autocapitalize: 'none', hidden: !neu });
  const name = el('input', { class: 'eingabe', placeholder: 'Dein Name', autocomplete: 'name', hidden: !neu });
  const pass = el('input', { class: 'eingabe', type: 'password', placeholder: neu ? 'Neues Passwort (mindestens 8 Zeichen)' : 'Passwort', autocomplete: neu ? 'new-password' : 'current-password' });
  const f = el('p', { class: 'anmelden-fehler' });
  const b = el('button', { class: 'taste primaer breit', text: neu ? 'Passwort festlegen' : 'Anmelden' });
  const go = async () => { b.disabled = true; f.textContent = ''; try { await api('/api/anmelden', { daten: { user: user.value, pass: pass.value, code: code.value, name: name.value } }); location.reload(); } catch (e) { f.textContent = e.message; b.disabled = false; } };
  b.onclick = go; pass.onkeydown = e => { if (e.key === 'Enter') go(); };
  document.getElementById('app').replaceChildren(el('div', { class: 'anmelden-seite' }, el('div', { class: 'anmelden' },
    el('img', { class: 'anmelden-symbol', src: '/icons/post.svg', alt: '' }), el('h1', { text: 'Post' }), el('p', { class: 'anmelden-hinweis', text: neu ? 'Erste Einrichtung: Der Code steht im Protokoll des Servers (beim Start von Post). Damit legst du dein Passwort fest.' : lokal ? 'Mit deinem Passwort anmelden.' : 'Mit dem Nextcloud-Konto anmelden.' }), user, code, name, pass, f, b)));
}

// ---------- Aufbau ----------
function aufbauen() {
  const app = document.getElementById('app');
  app.replaceChildren(
    el('aside', { class: 'spalte sl', id: 'sl' }),
    el('section', { class: 'spalte li', id: 'li', tabindex: '-1' }),
    el('section', { class: 'spalte le', id: 'le' }));
  seitenleiste(); listeGeruest(); leseLeer();
  spaltenZiehbar(); offlineAnzeigeSetzen(ausgangZeigen); setTimeout(offlineSenden, 2000);
  document.addEventListener('keydown', tasten);
  document.documentElement.dataset.ebene = 'li';
}

const BOXEN = [
  { box: 'alle', name: 'Alle Eingänge', sym: 'eingang', z: 'alle' },
  { box: 'vip', name: 'VIP', sym: 'stern', z: 'vip', klasse: 'gelb' },
  { box: 'markiert', name: 'Markiert', sym: 'fahne', z: 'markiert', klasse: 'orange' },
  { box: 'ungelesen', name: 'Ungelesen', sym: 'punkt' },
  { box: 'spaeter', name: 'Später', sym: 'wecker', z: 'spaeter', klasse: 'lila' },
  { box: 'nachfassen', name: 'Nachfassen', sym: 'nachfassen', z: 'nachfassen', klasse: 'gruen' },
  { box: 'schueler', name: 'Schüler & Eltern', sym: 'schule', klasse: 'gruen' },
  { box: 'rechnungen', name: 'Rechnungen', sym: 'rechnung' },
  { box: 'anhang', name: 'Mit Anhang', sym: 'klammer', klasse: 'grau' },
  { box: 'heute', name: 'Heute', sym: 'heute', klasse: 'grau' },
];
const SAMMEL = [
  { box: 'entwuerfe', name: 'Entwürfe', sym: 'entwurf', z: 'entwuerfe' },
  { box: 'gesendet', name: 'Gesendet', sym: 'gesendet' },
  { box: 'archiv', name: 'Archiv', sym: 'archiv' },
  { box: 'papierkorb', name: 'Papierkorb', sym: 'papierkorb' },
];
const ROLLEN_SYM = { inbox: 'eingang', sent: 'gesendet', drafts: 'entwurf', trash: 'papierkorb', junk: 'spam', archive: 'archiv' };
let aufGeklappt = (() => { try { return new Set(JSON.parse(localStorage.getItem('post.auf') || '[]')); } catch { return new Set(); } })();
let zuGeklappt = (() => { try { return new Set(JSON.parse(localStorage.getItem('post.zu') || '[]')); } catch { return new Set(); } })();
export function boxName(box) {
  const b = [...BOXEN, ...SAMMEL].find(x => x.box === box); if (b) return b.name;
  if (box.startsWith('eingang:')) { const k = Z.start.konten.find(k => k.id === +box.slice(8)); return k ? (k.anbieter === 'wegwerf' ? 'Müllmail' : (k.bezeichnung || k.adresse)) : 'Eingang'; }
  if (box.startsWith('o:')) { const o = Z.start.ordner.find(o => o.id === +box.slice(2)); return o ? o.name : 'Ordner'; }
  if (box === 'suche') return 'Suche';
  return 'Post';
}
// Adresse in die Zwischenablage legen (Tipp auf das Kontobild); das Bild zeigt kurz einen Haken
function adresseKopieren(a, knopf2) {
  const fertig = () => { meldung('Kopiert: ' + a, { dauer: 2200 }); if (knopf2?.isConnected) { const alt = knopf2.textContent; knopf2.replaceChildren(sym('haken', 18)); knopf2.classList.add('kopiert'); setTimeout(() => { if (knopf2.isConnected) { knopf2.textContent = alt; knopf2.classList.remove('kopiert'); } }, 1100); } };
  const alterWeg = () => { try { const t = document.createElement('textarea'); t.value = a; t.style.cssText = 'position:fixed;opacity:0;top:0'; document.body.append(t); t.select(); const ok = document.execCommand('copy'); t.remove(); if (ok) fertig(); else meldung(a, { dauer: 8000 }); } catch { meldung(a, { dauer: 8000 }); } };
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(a).then(fertig, alterWeg); else alterWeg();
}
let slBild = '';
function seitenleiste() {
  const s = Z.start, z = s.zaehler;
  const sl = $('#sl');
  unterSetzen();
  const bildSl = JSON.stringify([schmal(), z, Z.box, [...aufGeklappt], s.ausgang?.length, offlineListe().length, JSON.stringify(s.einstellungen?.seitenleiste || null), s.konten.map(k => [k.id, k.zustand, k.fehler, k.push, k.farbe, k.bezeichnung, k.adresse, (k.aliasse || []).length]), s.ordner.map(o => [o.id, o.name, o.ungelesen, o.rolle === 'drafts' ? o.gesamt : 0, o.rolle])]);
  if (bildSl === slBild && sl.firstChild) return;
  slBild = bildSl;
  const scroll = sl.querySelector('.rollt')?.scrollTop || 0;
  const geh = b => { location.hash = '#b/' + b; html().classList.remove('sl-offen'); };
  const bild = (symbol, farbe, g = 30) => el('span', { class: 'sym-kachel k-' + farbe, style: { width: g + 'px', height: g + 'px' } }, sym(symbol, Math.round(g * 0.58)));
  const punkt = (b, name, symbol, zahl, farbe = 'grau') => el('div', { class: 'sl-punkt' + (Z.box === b ? ' an' : ''), 'data-box': b, onclick: () => geh(b) },
    bild(symbol, farbe), el('span', { class: 'sl-name', text: name }), zahl ? el('span', { class: 'sl-zahl', text: zahl }) : null, sym('rechts', 15, 'sl-pfeil'));
  const karte = (titel, zeilen, extra) => [titel || extra ? el('div', { class: 'sl-titel' }, el('span', { text: titel }), extra || null) : null, el('div', { class: 'sl-karte' }, zeilen)];
  const umschalten = id => { aufGeklappt.has(id) ? aufGeklappt.delete(id) : aufGeklappt.add(id); try { localStorage.setItem('post.auf', JSON.stringify([...aufGeklappt])); } catch {} seitenleiste(); };
  const echte = s.konten.filter(k => k.anbieter !== 'wegwerf'), wegwerf = s.konten.filter(k => k.anbieter === 'wegwerf');
  const liste = el('div', { class: 'sl-liste' });

  // Suche
  const zurSuche = () => { if (Z.box !== 'alle') geh('alle'); else { html().dataset.ebene = 'li'; if (location.hash === '#postfaecher') history.back(); } setTimeout(() => document.querySelector('.suchfeld input')?.focus(), 350); };
  liste.append(el('button', { class: 'sl-suche', onclick: zurSuche }, sym('suche', 17), 'Suchen'));
  const telefon = schmal();
  // Am Rechner: vier große Kacheln. Am Telefon stehen stattdessen die Konten ganz oben.
  const kachel = (b, name, symbol, farbe, zahl) => el('button', { class: 'kachel' + (Z.box === b ? ' an' : ''), onclick: () => geh(b) },
    el('span', { class: 'kachel-oben' }, bild(symbol, farbe, 36), el('b', { text: zahl || '0', class: zahl ? '' : 'null' })), el('span', { class: 'kachel-name', text: name }));
  // Seitenleiste selbst ordnen/ausblenden (2.13.0): Abschnitte in teile, Reihenfolge und Ausgeblendetes aus den Einstellungen
  const sc = slEinstellung(); const aus = new Set(sc.aus);
  const teile = { kacheln: [], konten: [], postfaecher: [], alleKonten: [], muellmail: [] };
  if (!telefon) teile.kacheln.push(el('div', { class: 'kacheln' }, kachel('alle', 'Alle Eingänge', 'eingang', 'blau', z.alle), kachel('heute', 'Heute', 'heute', 'rot', z.heute),
    kachel('markiert', 'Markiert', 'fahne', 'orange', z.markiert), kachel('vip', 'VIP', 'stern', 'gelb', z.vip)));

  // Konten: je eine Karte, Ordner klappen auf
  const tiefe = o => (o.pfad.match(new RegExp('\\' + (o.trenner || '/'), 'g')) || []).length;
  const ROLLEN_FARBE = { inbox: 'blau', drafts: 'grau', sent: 'blau', junk: 'orange', trash: 'rot', archive: 'lila' };
  if (echte.length) teile.konten.push(el('div', { class: 'sl-titel' + (telefon ? ' erste' : '') }, el('span', { text: 'Konten' }), el('button', { class: 'knopf grau sl-plus', title: 'Konto hinzufügen', onclick: () => kontoAssistent({ fertig: neuLaden }) }, sym('plus', 18))));
  if (telefon && echte.length) { const p = punkt('alle', 'Alle Eingänge', 'eingang', '', 'blau'); p.classList.add('sl-alle'); if (z.alle) p.insertBefore(el('span', { class: 'sl-neu-zahl', text: z.alle }), p.lastChild); teile.konten.push(el('div', { class: 'sl-karte' }, p)); }
  for (const k of echte) {
    if (aus.has('k:' + k.id)) continue;
    const ordner = s.ordner.filter(o => o.konto === k.id && o.auswaehlbar !== 0 && !['all', 'flagged', 'important'].includes(o.rolle));
    const eingang = ordner.find(o => o.rolle === 'inbox'); const auf = aufGeklappt.has('k' + k.id);
    const kopf = el('div', { class: 'sl-konto' + (Z.box === 'eingang:' + k.id ? ' an' : ''), onclick: () => geh('eingang:' + k.id) },
      el('button', { class: 'sym-kachel konto-bild kopier' + (k.symbol ? ' eigenes' : ''), title: 'Adresse kopieren', 'aria-label': 'Adresse kopieren: ' + k.adresse, style: { background: k.farbe, width: '36px', height: '36px' }, text: k.symbol || (k.bezeichnung || k.adresse).slice(0, 1).toUpperCase(),
        onclick: e => { e.stopPropagation(); const knopf2 = e.currentTarget; const adr = [k.adresse, ...(k.aliasse || []).map(a => a.adresse)];
          if (adr.length === 1) adresseKopieren(adr[0], knopf2); else menue(knopf2, [{ titel: 'Welche Adresse kopieren?' }, ...adr.map(a => ({ text: a, sym: 'kopieren', fn: () => adresseKopieren(a, knopf2) }))]); } }),
      el('span', { class: 'sl-konto-text' }, el('b', { text: k.bezeichnung || k.adresse }), el('small', { class: k.zustand === 'fehler' ? 'fehler' : '', text: k.zustand === 'fehler' ? k.fehler : [k.adresse, ...(k.aliasse || []).map(a => a.adresse)].join(', ') })),
      k.zustand === 'verbinde' ? el('span', { class: 'laden-punkt klein' }) : (eingang?.ungelesen ? el('span', { class: 'sl-zahl', text: eingang.ungelesen }) : null),
      el('button', { class: 'knopf grau sl-auf' + (auf ? ' offen' : ''), title: auf ? 'Ordner einklappen' : 'Ordner zeigen', onclick: e => { e.stopPropagation(); umschalten('k' + k.id); } }, sym('runter', 18)));
    if (k.zustand === 'fehler') kopf.addEventListener('click', e => { e.stopImmediatePropagation(); einstellungen('konten', k.id); }, true);
    kopf.addEventListener('contextmenu', e => { e.preventDefault(); kontoMenue(punktAnker(e), k); });
    const zeilen = [kopf];
    if (auf) {
      for (const o of ordner) {
        const p = punkt('o:' + o.id, o.name, ROLLEN_SYM[o.rolle] || 'ordner', o.rolle === 'drafts' ? (o.gesamt || '') : (['sent', 'trash', 'junk', 'archive'].includes(o.rolle) ? '' : (o.ungelesen || '')), ROLLEN_FARBE[o.rolle] || 'grau');
        p.classList.add('sl-ordner'); p.style.paddingLeft = (12 + tiefe(o) * 16) + 'px';
        p.addEventListener('contextmenu', e => { e.preventDefault(); ordnerMenue(e, o, k); });
        ablageZiel(p, o.id); zeilen.push(p);
      }
      if (!k.nurEmpfang && k.anbieter !== 'tuta') zeilen.push(el('div', { class: 'sl-punkt sl-ordner sl-neu', onclick: async () => { const n = await eingeben('Neuer Ordner', '', { platzhalter: 'Name' }); if (n) { try { const r = await api('/api/ordner', { daten: { konto: k.id, name: n } }); Z.start.ordner = r.ordner; seitenleiste(); } catch (x) { fehler(x); } } } }, bild('plus', 'leer'), el('span', { class: 'sl-name', text: 'Neuer Ordner' })));
    }
    teile.konten.push(el('div', { class: 'sl-karte' }, zeilen));
  }

  // Intelligente Postfächer (am Telefon mit dem, was am Rechner die Kacheln zeigen)
  const klug = [punkt('ungelesen', 'Ungelesen', 'punkt', z.alle || '', 'blau')];
  if (telefon) klug.push(punkt('markiert', 'Markiert', 'fahne', z.markiert || '', 'orange'), punkt('vip', 'VIP', 'stern', z.vip || '', 'gelb'), punkt('heute', 'Heute', 'heute', z.heute || '', 'rot'));
  if (z.spaeter) klug.push(punkt('spaeter', 'Später', 'wecker', z.spaeter, 'lila'));
  if (z.nachfassen) klug.push(punkt('nachfassen', 'Nachfassen', 'nachfassen', z.nachfassen, 'gruen'));
  if (s.schueler) klug.push(punkt('schueler', 'Schüler & Eltern', 'schule', '', 'gruen'));
  klug.push(punkt('rechnungen', 'Rechnungen', 'rechnung', '', 'tuerkis'), punkt('anhang', 'Mit Anhang', 'klammer', '', 'grau'));
  for (const p of klug) p.addEventListener('contextmenu', e => { e.preventDefault(); menue(punktAnker(e), [{ text: 'Ausblenden', sym: 'x', fn: () => slSetzen({ aus: [...aus, 'b:' + p.dataset.box] }) }, { text: 'Seitenleiste anpassen …', sym: 'liste', fn: () => einstellungen('seitenleiste') }]); });
  teile.postfaecher.push(...karte('Postfächer', klug.filter(p => !aus.has('b:' + p.dataset.box))));
  teile.alleKonten.push(...karte('Alle Konten', [punkt('entwuerfe', 'Entwürfe', 'entwurf', z.entwuerfe || '', 'grau'), punkt('gesendet', 'Gesendet', 'gesendet', '', 'blau'), punkt('archiv', 'Archiv', 'archiv', '', 'lila'), punkt('papierkorb', 'Papierkorb', 'papierkorb', '', 'rot')]));

  // Müllmail: Wegwerf-Adressen mit eigenem kleinen Postfach
  const neueWegwerf = () => neueAdresse();
  const kopieren = a => navigator.clipboard?.writeText(a).then(() => meldung('Adresse kopiert'), () => meldung(a, { dauer: 8000 }));
  function wegwerfMenue(anker, k) {
    menue(anker, [{ titel: k.adresse }, { text: 'Adresse kopieren', sym: 'kopieren', fn: () => kopieren(k.adresse) }, { text: 'Jetzt abrufen', sym: 'aktualisieren', fn: () => api(`/api/konto/${k.id}/abgleichen`, { daten: {} }).catch(fehler) },
      { text: 'Passwort kopieren', sym: 'sperren', fn: () => api(`/api/wegwerf/${k.id}/zugang`).then(r => wwKopieren(r.passwort, 'Passwort'), fehler) },
      { text: 'Alle Wegwerf-Adressen …', sym: 'liste', fn: wegwerfVerwalten },
      { text: 'Neue Wegwerf-Adresse', sym: 'plus', fn: neueWegwerf }, '-',
      { text: 'Adresse löschen', sym: 'papierkorb', gefahr: true, fn: async () => { if (!await fragen('Wegwerf-Adresse löschen?', `${k.adresse} und alle Mails darin werden gelöscht. Neue Mails an diese Adresse kommen nicht mehr an.`, { ja: 'Löschen', gefahr: true })) return; await api('/api/konto/' + k.id, { methode: 'DELETE' }).catch(fehler); if (Z.box === 'eingang:' + k.id) location.hash = '#b/alle'; await neuLaden(); } }]);
  }
  teile.muellmail.push(...karte('Müllmail', !wegwerf.length ? [el('div', { class: 'sl-punkt', onclick: neueWegwerf }, bild('plus', 'grau'), el('span', { class: 'sl-name', text: 'Neue Wegwerf-Adresse' }))] : wegwerf.map(k => {
    const eingang = s.ordner.find(o => o.konto === k.id && o.rolle === 'inbox');
    const p = el('div', { class: 'sl-punkt' + (Z.box === 'eingang:' + k.id ? ' an' : ''), title: k.adresse, onclick: () => geh('eingang:' + k.id) },
      bild('papierkorb', k.aktiv ? 'grau' : 'leer'), el('span', { class: 'sl-name', text: k.bezeichnung && k.bezeichnung !== 'Müllmail' ? k.bezeichnung : k.adresse.split('@')[0] }), eingang?.ungelesen ? el('span', { class: 'sl-zahl', text: eingang.ungelesen }) : null,
      el('button', { class: 'knopf grau sl-mini', title: 'Adresse kopieren', onclick: e => { e.stopPropagation(); kopieren(k.adresse); } }, sym('kopieren', 16)),
      el('button', { class: 'knopf grau sl-mini', title: 'Mehr', onclick: e => { e.stopPropagation(); wegwerfMenue(e.currentTarget, k); } }, sym('mehr', 16)));
    p.addEventListener('contextmenu', e => { e.preventDefault(); wegwerfMenue({ getBoundingClientRect: () => ({ left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY }) }, k); });
    return p;
  }), el('span', { class: 'ww-titel-knoepfe' }, wegwerf.length ? el('button', { class: 'knopf grau sl-plus', title: 'Alle Wegwerf-Adressen verwalten', onclick: wegwerfVerwalten }, sym('liste', 17)) : null,
    el('button', { class: 'knopf grau sl-plus', title: 'Neue Wegwerf-Adresse', onclick: neueWegwerf }, sym('plus', 18)))));

  for (const t of slReihe(sc)) if (!aus.has(t)) liste.append(...teile[t]);
  liste.append(el('button', { class: 'sl-anpassen', onclick: () => einstellungen('seitenleiste') }, sym('liste', 14), 'Seitenleiste anpassen'));
  const stand = !echte.length ? '' : echte.some(k => k.zustand === 'fehler') ? 'fehler' : echte.every(k => k.push) ? 'gut' : 'wartet';
  const standText = { gut: 'Live verbunden – neue Mails kommen sofort', wartet: 'Verbindung wird aufgebaut …', fehler: 'Ein Konto hat ein Problem' }[stand] || '';
  sl.replaceChildren(
    el('div', { class: 'sl-kopf' }, el('h2', {}, 'Postfächer', stand ? el('span', { class: 'sl-stand ' + stand, title: standText, onclick: () => meldung(standText) }) : null),
      el('button', { class: 'sl-suche sl-suche-unten nur-handy', onclick: zurSuche }, sym('suche', 17), 'Suchen'),   // am Telefon liegt die Suche in der Leiste unten
      el('div', { class: 'werkzeug' },
        s.ausgang?.length || offlineListe().length ? el('button', { class: 'taste klein', text: `${(s.ausgang?.length || 0) + offlineListe().length} im Ausgang`, onclick: ausgangBlatt }) : null,
        el('button', { class: 'taste klein ww-kopf', title: 'Neue Wegwerf-Adresse erzeugen', onclick: () => neueAdresse() }, sym('plus', 13), 'Adresse'),
        knopf('zahnrad', 'Einstellungen', () => einstellungen(), 'grau rund'),
        el('button', { class: 'knopf schreib-knopf', title: 'Neue E-Mail (N)', onclick: () => schreiben({}) }, sym('neu', 18)))),
    el('div', { class: 'rollt' }, liste));
  sl.querySelector('.rollt').scrollTop = scroll;
  try { if (z.alle) navigator.setAppBadge?.(z.alle)?.catch?.(() => {}); else navigator.clearAppBadge?.()?.catch?.(() => {}); } catch {}   // Zahl am App-Symbol
  document.title = z.alle ? `Post (${z.alle})` : 'Post';
}
export const SL_TEILE = [['kacheln', 'Große Kacheln (Rechner)'], ['konten', 'Konten'], ['postfaecher', 'Postfächer'], ['alleKonten', 'Alle Konten'], ['muellmail', 'Müllmail']];
export function slEinstellung() { const v = Z.start.einstellungen.seitenleiste || {}; return { reihe: Array.isArray(v.reihe) ? v.reihe : [], aus: Array.isArray(v.aus) ? v.aus : [] }; }
export function slReihe(sc) { const alle = SL_TEILE.map(x => x[0]); return [...sc.reihe.filter(x => alle.includes(x)), ...alle.filter(x => !sc.reihe.includes(x))]; }
export async function slSetzen(neu) {
  const v = { ...slEinstellung(), ...neu };
  try { const r = await api('/api/einstellungen', { methode: 'PUT', daten: { seitenleiste: v } }); Z.start.einstellungen = r.einstellungen; seitenleiste(); } catch (e) { fehler(e); }
}
const punktAnker = e => ({ x: e.clientX, y: e.clientY, getBoundingClientRect: () => ({ left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY }) });
function kontoMenue(anker, k) {
  const echte = Z.start.konten.filter(x => x.anbieter !== 'wegwerf'); const i = echte.findIndex(x => x.id === k.id);
  const schieben = async r => { const l = echte.slice(); const [x] = l.splice(i, 1); l.splice(i + r, 0, x); try { for (const [n, y] of l.entries()) await api('/api/konto/' + y.id, { methode: 'PUT', daten: { reihe: n } }); await neuLaden(); } catch (e) { fehler(e); } };
  menue(anker, [{ titel: k.bezeichnung || k.adresse },
    { text: 'Symbol ändern …', sym: 'funken', fn: () => symbolWaehlen(k) },
    i > 0 && { text: 'Nach oben', sym: 'hoch', fn: () => schieben(-1) }, i < echte.length - 1 && { text: 'Nach unten', sym: 'runter', fn: () => schieben(1) },
    { text: 'In der Seitenleiste ausblenden', sym: 'x', fn: () => slSetzen({ aus: [...slEinstellung().aus, 'k:' + k.id] }) },
    '-', { text: 'Konto-Einstellungen', sym: 'zahnrad', fn: () => einstellungen('konten', k.id) }, { text: 'Seitenleiste anpassen …', sym: 'liste', fn: () => einstellungen('seitenleiste') }]);
}
const SYMBOLE = ['🏠', '💼', '🎓', '📚', '🛒', '💰', '🏦', '🧾', '✈️', '❤️', '⭐', '🔒', '📮', '🎮', '🎵', '🌍', '🐶', '⚽', '🛠️', '🧪'];
export function symbolWaehlen(k, danach) {
  const eingabe = el('input', { class: 'eingabe', value: k.symbol || '', placeholder: 'Emoji oder 1–2 Buchstaben', maxlength: 8 });
  const sichern = async wert => { try { const r = await api('/api/konto/' + k.id, { methode: 'PUT', daten: { symbol: wert } }); Z.start.konten = r.konten; seitenleiste(); b.zu(); danach?.(); } catch (e) { fehler(e); } };
  const b = blatt('Symbol für ' + (k.bezeichnung || k.adresse), el('div', {}, el('div', { class: 'symbol-raster' }, SYMBOLE.map(x => el('button', { class: 'symbol-wahl', text: x, onclick: () => sichern(x) }))), el('div', { class: 'frage' }, el('label', { text: 'Eigenes' }), eingabe)),
    { fuss: [el('button', { class: 'taste', text: 'Kein Symbol', onclick: () => sichern('') }), el('button', { class: 'taste primaer', text: 'Übernehmen', onclick: () => sichern(eingabe.value.trim()) })] });
}
function ordnerMenue(e, o, k) {
  menue({ x: e.clientX, y: e.clientY, getBoundingClientRect: () => ({ left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY }) }, [
    { text: 'Neuer Unterordner', sym: 'plus', fn: async () => { const n = await eingeben('Neuer Unterordner in „' + o.name + '“'); if (n) { try { const r = await api('/api/ordner', { daten: { konto: k.id, name: n, eltern: o.id } }); Z.start.ordner = r.ordner; seitenleiste(); } catch (x) { fehler(x); } } } },
    !o.rolle && { text: 'Umbenennen', sym: 'entwurf', fn: async () => { const n = await eingeben('Ordner umbenennen', o.name); if (n) { try { const r = await api('/api/ordner/' + o.id, { methode: 'PUT', daten: { name: n } }); Z.start.ordner = r.ordner; seitenleiste(); } catch (x) { fehler(x); } } } },
    o.rolle === 'trash' && { text: 'Papierkorb leeren', sym: 'papierkorb', gefahr: true, fn: async () => { if (await fragen('Papierkorb leeren?', 'Alle Mails im Papierkorb von ' + k.adresse + ' werden endgültig gelöscht.', { ja: 'Leeren', gefahr: true })) { await api(`/api/konto/${k.id}/papierkorb-leeren`, { daten: {} }).catch(fehler); listeLaden(); } } },
    { text: 'Alle als gelesen markieren', sym: 'haken', fn: async () => { const r = await api(`/api/liste?box=o:${o.id}`); const ids = r.mails.flatMap(m => m.ids || [m.id]); if (ids.length) await api('/api/aktion', { daten: { ids, art: 'gelesen' } }).catch(fehler); } },
    !o.rolle && '-', !o.rolle && { text: 'Ordner löschen', sym: 'papierkorb', gefahr: true, fn: async () => { if (await fragen('Ordner löschen?', `„${o.name}“ und alle Mails darin werden auf dem Server gelöscht.`, { ja: 'Löschen', gefahr: true })) { try { const r = await api('/api/ordner/' + o.id, { methode: 'DELETE' }); Z.start.ordner = r.ordner; if (Z.box === 'o:' + o.id) location.hash = '#b/alle'; seitenleiste(); } catch (x) { fehler(x); } } } },
  ]);
}
function ablageZiel(p, ordnerId) {
  p.addEventListener('dragover', e => { if (e.dataTransfer.types.includes('text/x-post-ids')) { e.preventDefault(); p.classList.add('ziel'); } });
  p.addEventListener('dragleave', () => p.classList.remove('ziel'));
  p.addEventListener('drop', async e => { p.classList.remove('ziel'); const ids = JSON.parse(e.dataTransfer.getData('text/x-post-ids') || '[]'); if (!ids.length) return; e.preventDefault(); await aktion(ids, 'verschieben', { ziel: ordnerId }); });
}
const html = () => document.documentElement;

// ---------- Routen ----------
// Wischt man am iPhone vom Rand zurück, bewegt das System die Seite schon selbst – dann nicht noch einmal schieben
let randZeit = 0;
addEventListener('touchstart', e => { const x = e.touches[0]?.clientX ?? 99; if (x < 32 || x > innerWidth - 32) randZeit = Date.now(); else randZeit = 0; }, { passive: true });
addEventListener('touchend', () => { if (randZeit) randZeit = Date.now(); }, { passive: true });
function route() {
  if (Date.now() - randZeit < 900) { html().classList.add('ohne-bewegung'); setTimeout(() => html().classList.remove('ohne-bewegung'), 500); }
  const h = location.hash.slice(1);
  let m;
  if ((m = /^b\/(.+)$/.exec(h))) { const box = decodeURIComponent(m[1]); if (box !== Z.box || !Z.mails.length) { Z.box = box; Z.kat = ''; Z.suche = ''; Z.offen = null; listeGeruest(); listeLaden(); seitenleiste(); } else { Z.offen = null; markieren(); } html().dataset.ebene = 'li'; if (!schmal()) leseLeer(); return; }
  if ((m = /^m\/(\d+)$/.exec(h))) { faden(+m[1]); html().dataset.ebene = 'le'; if (!Z.mails.length) listeLaden(); return; }
  if (h === 'postfaecher') { html().dataset.ebene = 'sl'; return; }
  if (h === 'neu') { schreiben({}); history.replaceState(null, '', '#b/' + Z.box); return; }
  if (!h) { if (!Z.mails.length) listeLaden(); html().dataset.ebene = 'li'; }
}

// ---------- Liste ----------
function listeGeruest() {
  const li = $('#li');
  const titel = el('h1', {}, el('button', { class: 'titel-wahl', title: 'Postfach wählen', 'aria-label': 'Postfach wählen', onclick: e => postfachWahl(e.currentTarget) }, el('span', { text: boxName(Z.box) }), sym('runter', 17))), unter = el('div', { class: 'kopf-unter', id: 'li-unter' });
  const suche = el('input', { type: 'search', placeholder: 'Suchen', value: Z.suche, enterkeyhint: 'search', autocapitalize: 'none',
    oninput: () => { Z.suche = suche.value; clearTimeout(suche.t); suche.t = setTimeout(() => listeLaden(), 250); }, onkeydown: e => { if (e.key === 'Escape') { suche.value = ''; Z.suche = ''; listeLaden(); suche.blur(); } } });
  const wegwerfKonto = Z.box.startsWith('eingang:') ? Z.start.konten.find(k => k.id === +Z.box.slice(8) && k.anbieter === 'wegwerf') : null;
  const eingang = (Z.box === 'alle' || Z.box.startsWith('eingang:')) && !wegwerfKonto;
  const kats = eingang && Z.start.einstellungen.kategorien ? el('div', { class: 'kats' }, el('div', { class: 'segment' }, [['', 'Alle'], ['wichtig', 'Wichtig'], ['rechnung', 'Rechnungen'], ['newsletter', 'Newsletter'], ['mitteilung', 'Mitteilungen']]
    .map(([k, t]) => el('button', { class: Z.kat === k ? 'an' : '', text: t, onclick: e => { Z.kat = k; e.target.parentNode.querySelectorAll('button').forEach(b => b.classList.toggle('an', b === e.target)); listeLaden(); } })))) : null;
  const rollt = el('div', { class: 'rollt', id: 'liste', onscroll: () => {
    if (rollt.scrollTop + rollt.clientHeight < rollt.scrollHeight - 400 || Z.laedt || Z.suche) return;
    if (Z.weiter) listeLaden(true);
    else if (Z.nachladen && !Z.laedtAelter) { Z.laedtAelter = true; const o = Z.nachladen; api(`/api/ordner/${o}/aelter`, { daten: {} }).then(() => listeLaden(true)).catch(() => {}).finally(() => { Z.laedtAelter = false; }); }
  } });
  ziehenZumAktualisieren(rollt);
  li.replaceChildren(
    el('div', { class: 'kopf' },
      el('button', { class: 'knopf nur-schmal', title: 'Postfächer', onclick: () => { if (schmal()) location.hash = '#postfaecher'; else html().classList.toggle('sl-offen'); }   /* Telefon: Zurück führt zur Postfächer-Übersicht (Wunsch 20.12.); die Auswahl gibt es über den Titel */ }, sym(schmal() ? 'zurueck' : 'menu'), schmal() ? el('span', { class: 'knopf-text', text: 'Postfächer' }) : null),
      el('div', { class: 'kopf-titel' }, titel, unter),
      el('div', { class: 'werkzeug' },
        Z.start.ki?.da && Z.start.einstellungen.kiAn ? knopf('funken', 'Claude fragen', () => assistentOeffnen(), 'grau ki-kopf') : null,
        knopf('filter', 'Nur ungelesene', e => { Z.nur = Z.nur ? '' : 'ungelesen'; e.currentTarget.classList.toggle('aktiv', !!Z.nur); listeLaden(); }, 'grau' + (Z.nur ? ' aktiv' : '')),
        knopf('mehr', 'Mehr', e => menue(e.currentTarget, [
          { text: 'Auswählen', sym: 'auswahl', fn: () => auswahlModus(true) },
          Z.start.ki?.da && Z.start.einstellungen.kiAn && !['papierkorb', 'entwuerfe', 'gesendet', 'nachfassen'].includes(Z.box) ? { text: 'Mit Claude aufräumen', sym: 'funken', fn: claudeAufraeumen } : null,
          { text: 'Alle als gelesen markieren', sym: 'haken', fn: async () => { try { const r = await api('/api/box/gelesen', { daten: { box: Z.box } }); Z.start.zaehler = r.zaehler; seitenleiste(); listeLaden(false, true); meldung(r.n ? `${r.n} als gelesen markiert` : 'Alles schon gelesen'); } catch (x) { fehler(x); } } },
          { text: 'Jetzt abrufen', sym: 'aktualisieren', fn: async () => { await api('/api/abgleichen', { daten: Z.box.startsWith('o:') ? { ordner: +Z.box.slice(2) } : {} }).catch(fehler); listeLaden(false, true); } },
          Z.box === 'papierkorb' || Z.start.ordner.find(o => 'o:' + o.id === Z.box)?.rolle === 'trash' ? { text: 'Papierkorb leeren', sym: 'papierkorb', gefahr: true, fn: async () => { if (!await fragen('Papierkorb leeren?', 'Alle Mails im Papierkorb werden endgültig gelöscht.', { ja: 'Leeren', gefahr: true })) return; const o = Z.start.ordner.find(o => 'o:' + o.id === Z.box); for (const k of Z.start.konten) if (!o || o.konto === k.id) await api(`/api/konto/${k.id}/papierkorb-leeren`, { daten: {} }).catch(fehler); listeLaden(); } } : null,
        ]), 'grau'))),
    el('div', { class: 'suchfeld' }, sym('suche', 16), suche, el('button', { class: 'leeren', title: 'Leeren', hidden: !Z.suche, onclick: () => { suche.value = ''; Z.suche = ''; listeLaden(); } }, sym('x', 14))),
    el('div', { class: 'such-hinweis', id: 'such-hinweis', hidden: true }),
    wegwerfKonto ? el('div', { class: 'wegwerf-kopf' }, el('div', {}, el('b', { text: wegwerfKonto.adresse }), el('small', { text: 'Wegwerf-Adresse · nur Empfang' })), el('button', { class: 'taste klein primaer', onclick: () => navigator.clipboard?.writeText(wegwerfKonto.adresse).then(() => meldung('Adresse kopiert'), () => {}) }, sym('kopieren', 13), 'Kopieren')) : null,
    kats, rollt,
    el('button', { class: 'schweb-knopf nur-handy', title: 'Neue E-Mail', onclick: () => schreiben({}) }, sym('neu', 24)),
    el('div', { class: 'auswahl-leiste', id: 'auswahl-leiste', hidden: !Z.waehlt }),
    el('div', { class: 'ausgang-leiste', id: 'ausgang-leiste', hidden: true }));
  ausgangZeigen();
}
// Postfach wechseln, ohne erst zurück zu „Postfächer“ (18.12.2026, Klickweg: oft Liste → Postfächer → Liste)
function postfachWahl(anker, mitUebersicht = false) {   // mitUebersicht: Telefon-Knopf „Postfächer“ öffnet die Auswahl (20.12.2026), die ganze Seite bleibt erreichbar
  const s = Z.start, z = s.zaehler || {};
  const echte = s.konten.filter(k => k.anbieter !== 'wegwerf');
  const p = (b, name, symbol, zahl) => ({ text: name, sym: Z.box === b ? 'haken' : symbol, klein: zahl ? String(zahl) : '', fn: () => { location.hash = '#b/' + b; } });
  const punkte = [...(mitUebersicht ? [{ text: 'Alle Postfächer & Konten', sym: 'menu', fn: () => { location.hash = '#postfaecher'; } }, '-'] : []), p('alle', 'Alle Eingänge', 'eingang', z.alle)];
  if (echte.length > 1) for (const k of echte) { const e = s.ordner.find(o => o.konto === k.id && o.rolle === 'inbox'); punkte.push(p('eingang:' + k.id, k.bezeichnung || k.adresse, 'eingang', e?.ungelesen)); }
  punkte.push('-', p('ungelesen', 'Ungelesen', 'punkt', z.alle), p('markiert', 'Markiert', 'fahne', z.markiert), p('vip', 'VIP', 'stern', z.vip), p('heute', 'Heute', 'heute', z.heute));
  if (z.spaeter) punkte.push(p('spaeter', 'Später', 'wecker', z.spaeter));
  if (z.nachfassen) punkte.push(p('nachfassen', 'Nachfassen', 'nachfassen', z.nachfassen));
  punkte.push('-', p('entwuerfe', 'Entwürfe', 'entwurf', z.entwuerfe), p('gesendet', 'Gesendet', 'gesendet'), p('archiv', 'Archiv', 'archiv'), p('papierkorb', 'Papierkorb', 'papierkorb'));
  for (const k of echte) {
    const ordner = s.ordner.filter(o => o.konto === k.id && o.auswaehlbar !== 0 && !o.rolle);
    if (ordner.length) punkte.push({ titel: echte.length > 1 ? (k.bezeichnung || k.adresse) : 'Ordner' }, ...ordner.map(o => p('o:' + o.id, o.name, 'ordner', o.ungelesen)));
  }
  const m = menue(anker, punkte); m.classList.add('postfach-wahl');
}
let ladeZaehler = 0;
const schwebend = new Map();   // Mail-ID → { weg | gelesen | markiert, bis }
function schwebendMerken(ids, werte) { const bis = Date.now() + 5000; for (const id of ids) schwebend.set(id, { ...(schwebend.get(id) || {}), ...werte, bis }); }
function schwebendAnwenden(mails) {
  const j = Date.now(); for (const [id, w] of schwebend) if (w.bis < j) schwebend.delete(id);
  if (!schwebend.size) return mails;
  const aus = [];
  for (const m of mails) {
    const ids = m.ids || [m.id]; let weg = false;
    for (const id of ids) { const w = schwebend.get(id); if (!w) continue; if (w.weg) weg = true; if (w.gelesen !== undefined) m.gelesen = w.gelesen; if (w.markiert !== undefined) m.markiert = w.markiert; }
    if (!weg) aus.push(m);
  }
  return aus;
}
export async function listeLaden(mehr = false, still = false) {
  const n = ++ladeZaehler; Z.laedt = true;
  const liste = $('#liste'); if (!liste) return;
  const gemerkt = !mehr && !still && !Z.suche ? (listenMerker.get(merkSchluessel()) || ablageLesen('listen')?.[merkSchluessel()] || null) : null;
  if (gemerkt) { Z.mails = gemerkt.mails; Z.vor = gemerkt.vor; Z.weiter = gemerkt.weiter; Z.nachladen = gemerkt.nachladen; zeilenKnoten.clear(); listenBild = ''; liste.replaceChildren(); zeilenZeigen(); liste.scrollTop = 0; }
  if (!mehr && !still && !gemerkt) { listenBild = ''; zeilenKnoten.clear(); }
  if (!mehr && !still && !gemerkt) liste.replaceChildren(...Array.from({ length: 9 }, () => el('div', { class: 'platzhalter' }, el('span', { class: 'ph-bild' }), el('div', {}, el('span', { class: 'ph-z', style: { width: 40 + Math.random() * 30 + '%' } }), el('span', { class: 'ph-z', style: { width: 60 + Math.random() * 35 + '%' } }), el('span', { class: 'ph-z', style: { width: 80 + Math.random() * 15 + '%' } })))));
  try {
    let d;
    if (Z.suche.trim().length >= 2) {
      d = await api(`/api/suche?q=${encodeURIComponent(Z.suche.trim())}&box=${encodeURIComponent(Z.box)}`);
      d.weiter = false;
      const h = $('#such-hinweis'); h.hidden = false;
      h.replaceChildren(`${d.mails.length} Treffer im Speicher · `, el('button', { text: 'Auch auf dem Server suchen', onclick: async () => { h.replaceChildren('Suche auf dem Server …'); try { const r = await api('/api/suche/server', { daten: { q: Z.suche.trim(), ordner: Z.box.startsWith('o:') ? +Z.box.slice(2) : null } }); const ids = new Set(Z.mails.map(m => m.id)); Z.mails.push(...r.mails.filter(m => !ids.has(m.id))); Z.mails.sort((a, b) => b.datum - a.datum); zeilenZeigen(); h.textContent = `${Z.mails.length} Treffer (mit Server)`; } catch (e) { fehler(e); } } }),
        el('span', { text: ' · Filter: von: an: ist:ungelesen ist:markiert hat:anhang', style: { color: 'var(--text-3)' } }));
    } else {
      $('#such-hinweis') && ($('#such-hinweis').hidden = true);
      d = await api(`/api/liste?box=${encodeURIComponent(Z.box)}&kat=${Z.kat}${Z.nur ? '&nur=' + Z.nur : ''}${mehr ? '&vor=' + Z.vor : ''}`);
    }
    if (n !== ladeZaehler) return;
    d.mails = schwebendAnwenden(d.mails);
    if (mehr) { const ids = new Set(Z.mails.map(m => m.id)); Z.mails.push(...d.mails.filter(m => !ids.has(m.id))); } else Z.mails = d.mails;
    Z.vor = d.vor; Z.weiter = d.weiter; Z.nachladen = d.nachladen;
    zeilenZeigen();
    if (!Z.suche.trim()) listeAufsGeraet(merkSchluessel(), { mails: Z.mails, vor: Z.vor, weiter: Z.weiter, nachladen: Z.nachladen });
  } catch (e) { if (gemerkt) return; listenBild = ''; zeilenKnoten.clear(); if (n === ladeZaehler) liste.replaceChildren(el('div', { class: 'leer' }, el('h3', { text: 'Konnte nicht laden' }), el('p', { text: e.message }))); }
  finally { if (n === ladeZaehler) Z.laedt = false; }
}
let listenBild = '';
const zeilenKnoten = new Map();   // Mail-ID → { bild, knoten }: unveränderte Zeilen bleiben im Dokument (kein Flackern)
const listenMerker = new Map();   // Postfach → zuletzt gezeigte Liste (sofort da beim Wechsel)
const merkSchluessel = () => Z.box + '|' + Z.kat + '|' + Z.nur;
// Zeile unter dem Titel: dieselbe Zahl wie in den Postfächern (vom Server gezählt), sonst das, was geladen ist
function unterSetzen() {
  const unter = $('#li-unter'); if (!unter) return;
  const o = Z.box.startsWith('eingang:') ? Z.start.ordner.find(o => o.konto === +Z.box.slice(8) && o.rolle === 'inbox') : Z.box.startsWith('o:') ? Z.start.ordner.find(o => o.id === +Z.box.slice(2)) : null;
  const fest = Z.box === 'alle' || Z.box === 'ungelesen' ? Z.start.zaehler?.alle : o && !['sent', 'drafts', 'trash', 'junk', 'archive'].includes(o.rolle) ? o.ungelesen : null;
  const ung = fest ?? Z.mails.filter(m => !m.gelesen).length;
  unter.textContent = Z.suche ? '' : (ung ? `${ung} ungelesen` : (fest === 0 ? 'Alles gelesen' : ''));
}
function zeilenZeigen() {
  const liste = $('#liste'); if (!liste) return;
  // Während gewischt wird, nichts neu aufbauen; und nur neu aufbauen, wenn sich etwas geändert hat
  if (Z.wischt) { Z.nachWisch = true; return; }
  const zBild = m => `${m.gelesen ? 1 : 0}${m.markiert ? 1 : 0}${m.beantwortet ? 1 : 0}${m.weitergeleitet ? 1 : 0}${m.anhang ? 1 : 0}|${m.anzahl || 1}|${m.datum}|${m.erinnert || ''}|${m.faellig || ''}|${Z.waehlt ? 'w' + (Z.auswahl.has(m.id) ? 1 : 0) : ''}|${m.betreff}|${m.vorschau}|${(m.ids || []).length}`;
  const bild = merkSchluessel() + '|' + Z.suche + '|' + Z.weiter + '|' + Z.nachladen + '|' + Z.mails.map(m => m.id + ':' + zBild(m)).join(';');
  if (bild === listenBild && liste.querySelector('.zeile, .leer')) return;
  listenBild = bild;
  if (!Z.suche) { const gm = { mails: Z.mails, vor: Z.vor, weiter: Z.weiter, nachladen: Z.nachladen }; listenMerker.set(merkSchluessel(), gm); if (listenMerker.size > 30) listenMerker.delete(listenMerker.keys().next().value); if (!Z.laedt) listeAufsGeraet(merkSchluessel(), gm); }
  unterSetzen();
  if (!Z.mails.length) {
    zeilenKnoten.clear();
    liste.replaceChildren(el('div', { class: 'leer' }, sym(Z.suche ? 'suche' : 'eingang', 44), el('h3', { text: Z.suche ? 'Keine Treffer' : Z.nur ? 'Nichts Ungelesenes' : 'Keine E-Mails' }),
      Z.start.konten.length ? null : el('button', { class: 'taste primaer', text: 'Konto hinzufügen', onclick: () => kontoAssistent({ fertig: neuLaden }) })));
    return;
  }
  const mehrereKonten = Z.start.konten.length > 1;
  const wegwerfIds = new Set(Z.start.konten.filter(k => k.anbieter === 'wegwerf').map(k => k.id));
  const soll = []; const gesehen = new Set();
  let gruppe = '';
  const h0 = new Date().setHours(0, 0, 0, 0), wochentag = (new Date().getDay() + 6) % 7;
  const gruppeVon = t => t >= h0 ? 'Heute' : t >= h0 - 864e5 ? 'Gestern' : t >= h0 - wochentag * 864e5 ? 'Diese Woche' : t >= h0 - (wochentag + 7) * 864e5 ? 'Letzte Woche' : new Date(t).toLocaleDateString('de-DE', { month: 'long', year: new Date(t).getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
  const alteGruppen = new Map([...liste.querySelectorAll(':scope > .gruppe')].map(g => [g.textContent, g]));
  for (const m of Z.mails) {
    if (!Z.suche && m.datum) { const g = gruppeVon(m.erinnert || m.datum); if (g !== gruppe) { gruppe = g; soll.push(alteGruppen.get(g) || el('div', { class: 'gruppe', text: g })); alteGruppen.delete(g); } }
    const zb = zBild(m) + (mehrereKonten ? 'k' : '') + m.konto; let e = zeilenKnoten.get(m.id);
    if (!e || e.bild !== zb || e.knoten.classList.contains('geht')) { e = { bild: zb, knoten: zeile(m, mehrereKonten, wegwerfIds.has(m.konto)) }; zeilenKnoten.set(m.id, e); }
    soll.push(e.knoten); gesehen.add(m.id);
  }
  for (const id of zeilenKnoten.keys()) if (!gesehen.has(id)) zeilenKnoten.delete(id);
  if (!Z.weiter) soll.push(el('div', { class: 'listen-fuss' }, Z.nachladen && !Z.suche ? el('button', { class: 'taste klein', text: 'Ältere vom Server laden', onclick: async e => { e.target.disabled = true; e.target.textContent = 'Lädt …'; try { await api(`/api/ordner/${Z.nachladen}/aelter`, { daten: {} }); await listeLaden(true); } catch (x) { fehler(x); } } }) : (Z.mails.length > 8 ? `${Z.mails.length} ${Z.start.einstellungen.faeden ? 'Unterhaltungen' : 'E-Mails'}` : '')));
  // Rollstand halten: die erste sichtbare Zeile bleibt, wo sie ist, auch wenn darüber neue Mails einsortiert werden
  let anker = null, ankerOben = 0;
  if (liste.scrollTop > 4) { const oben = liste.getBoundingClientRect().top; for (const k of liste.children) { if (!k.classList.contains('zeile')) continue; const r = k.getBoundingClientRect(); if (r.bottom > oben + 1 && soll.includes(k)) { anker = k; ankerOben = r.top; break; } } }
  let ref = liste.firstChild;
  for (const n of soll) { if (n === ref) ref = ref.nextSibling; else liste.insertBefore(n, ref); }
  while (ref) { const x = ref.nextSibling; ref.remove(); ref = x; }
  if (anker) liste.scrollTop += anker.getBoundingClientRect().top - ankerOben;
  markieren();
  vorladenLeise();
}
function zeile(m, mehrereKonten, wegwerf) {
  const k = Z.start.konten.find(k => k.id === m.konto);
  const gesendet = m.rolle === 'sent' || m.rolle === 'drafts';
  const wer = gesendet ? 'An: ' + (m.an || []).map(a => a.name || a.adresse).join(', ') : (m.von_name || m.von || '(unbekannt)');
  const ids = m.ids || [m.id];
  const z = el('div', { class: 'zeile' + (m.gelesen ? '' : ' ungelesen') + (Z.auswahl.has(m.id) ? ' gewaehlt' : ''), 'data-id': m.id, draggable: !schmal() && m.id ? 'true' : null });
  const plaketten = [];
  if (m.nachfassen) plaketten.push(el('span', { class: 'plakette gruen', text: m.faellig > Date.now() ? 'ab ' + zeitpunkt(m.faellig) : 'Keine Antwort' }));
  if (m.erinnert) plaketten.push(el('span', { class: 'plakette lila' }, sym('wecker', 11), 'Erinnerung'));
  if (m.entwurf || m.rolle === 'drafts') plaketten.push(el('span', { class: 'plakette orange', text: 'Entwurf' }));
  if (wegwerf && !Z.box.startsWith('eingang:')) plaketten.push(el('span', { class: 'plakette grau' }, sym('papierkorb', 10), 'Müllmail'));
  const innen = el('div', { class: 'zeile-innen' },
    el('div', { class: 'z-rand' }, !m.gelesen ? el('span', { class: 'z-punkt' }) : null, m.vip ? sym('sternVoll', 11, 'z-stern') : null),
    Z.waehlt ? el('span', { class: 'z-haken' }, sym('haken', 16)) : absenderBild(el('span', { class: 'avatar z-avatar', style: { background: avatarFarbe(gesendet ? (m.an?.[0]?.adresse || '') : m.von) }, text: gesendet ? initialen(m.an?.[0]?.name, m.an?.[0]?.adresse) : initialen(m.von_name, m.von) }), gesendet ? m.an?.[0]?.adresse : m.von),
    el('div', { style: { minWidth: 0 } },
      el('div', { class: 'z-kopf' }, el('span', { class: 'z-von', text: wer }), el('span', { class: 'z-zeit' }, m.beantwortet ? sym('antworten', 12) : null, m.weitergeleitet ? sym('weiter', 12) : null, zeitKurz(m.datum))),
      el('div', { class: 'z-betreff' }, el('span', { text: m.betreff || '(Kein Betreff)' }), el('span', { class: 'z-marken' }, ...plaketten, mehrereKonten && k && !wegwerf && !Z.box.startsWith('eingang:') && !Z.box.startsWith('o:') ? el('span', { class: 'z-konto-name', text: k.bezeichnung || k.adresse.split('@')[1] }) : null, m.anhang ? sym('klammer', 13) : null, m.markiert ? sym('fahneVoll', 13, 'z-fahne') : null, m.anzahl > 1 ? el('span', { class: 'z-anzahl', text: m.anzahl }) : null)),
      el('div', { class: 'z-vorschau', text: m.vorschau || ' ' })));
  z.append(el('div', { class: 'wisch' }, el('div', { class: 'w-links' }, sym(m.gelesen ? 'punkt' : 'haken', 22), m.gelesen ? 'Ungelesen' : 'Gelesen'),
    el('div', { class: 'w-rechts' + (Z.start.einstellungen.wischLinks === 'archiv' && m.rolle !== 'archive' ? ' archiv' : '') }, sym(Z.start.einstellungen.wischLinks === 'archiv' && m.rolle !== 'archive' ? 'archiv' : 'papierkorb', 22), Z.start.einstellungen.wischLinks === 'archiv' && m.rolle !== 'archive' ? 'Archiv' : 'Löschen')), innen);
  z.addEventListener('click', e => {
    if (!m.id) return;
    if (Z.waehlt || e.metaKey || e.ctrlKey || e.shiftKey) {
      listenBild = '';
      if (!Z.waehlt) { const offenId = Z.offen; auswahlModus(true); if (e.shiftKey && offenId) { const o = Z.mails.find(x => (x.ids || [x.id]).includes(offenId)); if (o) { Z.auswahl.add(o.id); Z.letzteWahl = o.id; } } }
      if (e.shiftKey && Z.letzteWahl) { const a = Z.mails.findIndex(x => x.id === Z.letzteWahl), b = Z.mails.findIndex(x => x.id === m.id); if (a >= 0 && b >= 0) for (let i = Math.min(a, b); i <= Math.max(a, b); i++) Z.auswahl.add(Z.mails[i].id); }
      else { Z.auswahl.has(m.id) ? Z.auswahl.delete(m.id) : Z.auswahl.add(m.id); }
      Z.letzteWahl = m.id; zeilenZeigen(); auswahlLeiste(); return;
    }
    if (m.rolle === 'drafts') return entwurfOeffnen(m.id);
    location.hash = '#m/' + m.id;
  });
  z.addEventListener('contextmenu', e => { if (!m.id) return; e.preventDefault(); zeilenMenue({ x: e.clientX, y: e.clientY, getBoundingClientRect: () => ({ left: e.clientX, right: e.clientX, top: e.clientY, bottom: e.clientY }) }, m); });
  z.addEventListener('dragstart', e => { const l = Z.auswahl.size && Z.auswahl.has(m.id) ? [...Z.auswahl].flatMap(id => Z.mails.find(x => x.id === id)?.ids || [id]) : ids; e.dataTransfer.setData('text/x-post-ids', JSON.stringify(l)); e.dataTransfer.effectAllowed = 'move'; });
  wischen(z, innen, m);
  if (m.id && m.rolle !== 'drafts') { z.addEventListener('pointerenter', () => vorladen(m.id), { passive: true }); z.addEventListener('touchstart', () => vorladen(m.id), { passive: true }); }
  return z;
}
function zeilenMenue(anker, m) {
  const ids = m.ids || [m.id];
  menue(anker, [
    { text: 'Antworten', sym: 'antworten', fn: async () => schreiben({ art: 'antwort', mail: await api('/api/mail/' + m.id) }) },
    { text: 'Weiterleiten', sym: 'weiter', fn: async () => schreiben({ art: 'weiter', mail: await api('/api/mail/' + m.id) }) },
    '-',
    { text: m.gelesen ? 'Als ungelesen markieren' : 'Als gelesen markieren', sym: m.gelesen ? 'punkt' : 'haken', fn: () => aktion(ids, m.gelesen ? 'ungelesen' : 'gelesen') },
    { text: m.markiert ? 'Markierung entfernen' : 'Markieren', sym: 'fahne', fn: () => aktion(ids, m.markiert ? 'entmarkieren' : 'markieren') },
    { text: 'Später erinnern …', sym: 'wecker', fn: () => spaeterMenue(anker, m) },
    { text: 'Verschieben …', sym: 'ordner', fn: () => verschiebenMenue(anker, ids, m.konto) },
    m.rolle !== 'sent' && m.rolle !== 'drafts' && { text: 'Regel aus dieser Mail …', sym: 'filter', fn: () => regelAusMail(m) },
    '-',
    m.rolle !== 'archive' && { text: 'Archivieren', sym: 'archiv', fn: () => aktion(ids, 'archiv') },
    m.rolle === 'junk' ? { text: 'Kein Werbung', sym: 'eingang', fn: () => aktion(ids, 'eingang') } : { text: 'Werbung (Spam)', sym: 'spam', fn: () => aktion(ids, 'spam') },
    { text: 'Löschen', sym: 'papierkorb', gefahr: true, fn: () => aktion(ids, 'loeschen') },
  ]);
}
function wischen(z, innen, m) {
  let x0 = null, y0 = 0, dx = 0, aktiv = false, breite = 0;
  z.addEventListener('pointerdown', e => { if (e.pointerType !== 'touch' || Z.waehlt || !m.id) return; x0 = e.clientX; y0 = e.clientY; dx = 0; aktiv = false; breite = z.offsetWidth; innen.style.transition = 'none'; });
  z.addEventListener('pointermove', e => {
    if (x0 == null) return;
    const ddx = e.clientX - x0, ddy = e.clientY - y0;
    if (!aktiv) { if (Math.abs(ddy) > 10 && Math.abs(ddy) > Math.abs(ddx)) { x0 = null; return; } if (Math.abs(ddx) > 12) { aktiv = true; Z.wischt = true; z.classList.add('wischt'); z.setPointerCapture(e.pointerId); } else return; }
    dx = ddx; innen.style.transform = `translateX(${dx}px)`;
    z.querySelector('.w-links').style.visibility = dx > 0 ? 'visible' : 'hidden'; z.querySelector('.w-rechts').style.visibility = dx < 0 ? 'visible' : 'hidden';
  });
  const ende = () => {
    if (x0 == null) return; x0 = null; innen.style.transition = '';
    if (!aktiv) return;
    Z.wischt = false; setTimeout(() => { z.classList.remove('wischt'); if (Z.nachWisch) { Z.nachWisch = false; zeilenZeigen(); } }, 300);
    const ids = m.ids || [m.id];
    if (dx > 80) { innen.style.transform = ''; aktion(ids, m.gelesen ? 'ungelesen' : 'gelesen'); }
    else if (dx < -breite * 0.4) { innen.style.transform = `translateX(-${breite}px)`; const art = Z.start.einstellungen.wischLinks === 'archiv' && m.rolle !== 'archive' ? 'archiv' : 'loeschen'; setTimeout(() => aktion(ids, art), 180); }
    else innen.style.transform = '';
    z.addEventListener('click', e => e.stopImmediatePropagation(), { once: true, capture: true });
  };
  z.addEventListener('pointerup', ende); z.addEventListener('pointercancel', ende);
}
function ziehenZumAktualisieren(r) {
  let y0 = null, d = 0;
  const anz = el('div', { class: 'ziehen-anzeige' }, sym('aktualisieren', 18));
  r.addEventListener('touchstart', e => { if (r.scrollTop <= 0) { y0 = e.touches[0].clientY; d = 0; } }, { passive: true });
  r.addEventListener('touchmove', e => { if (y0 == null) return; d = e.touches[0].clientY - y0; if (d > 0 && r.scrollTop <= 0) { if (!anz.isConnected) r.prepend(anz); anz.style.transition = 'none'; anz.style.height = Math.min(70, d / 2) + 'px'; } }, { passive: true });
  r.addEventListener('touchend', async () => { if (y0 == null) return; y0 = null; anz.style.transition = ''; if (d > 120) { anz.style.height = '44px'; await api('/api/abgleichen', { daten: Z.box.startsWith('o:') ? { ordner: +Z.box.slice(2) } : {} }).catch(() => {}); await listeLaden(false, true); } anz.style.height = '0'; });
}
function auswahlModus(an) {
  Z.waehlt = an; Z.auswahl.clear(); Z.letzteWahl = null; $('#li')?.classList.toggle('waehlt', an); zeilenZeigen(); auswahlLeiste();
}
function auswahlLeiste() {
  const l = $('#auswahl-leiste'); if (!l) return;
  l.hidden = !Z.waehlt;
  if (!Z.waehlt) return;
  const ids = () => [...Z.auswahl].flatMap(id => Z.mails.find(x => x.id === id)?.ids || [id]);
  const n = Z.auswahl.size;
  l.replaceChildren(
    el('button', { class: 'taste klein', text: n === Z.mails.length ? 'Keine' : 'Alle', onclick: () => { if (n === Z.mails.length) Z.auswahl.clear(); else Z.mails.forEach(m => m.id && Z.auswahl.add(m.id)); zeilenZeigen(); auswahlLeiste(); } }),
    knopf('haken', 'Gelesen', () => { aktion(ids(), 'gelesen'); auswahlModus(false); }, n ? '' : 'grau'),
    knopf('fahne', 'Markieren', () => { aktion(ids(), 'markieren'); auswahlModus(false); }),
    knopf('ordner', 'Verschieben', e => verschiebenMenue(e.currentTarget, ids(), null, () => auswahlModus(false))),
    knopf('archiv', 'Archivieren', () => { aktion(ids(), 'archiv'); auswahlModus(false); }),
    knopf('papierkorb', 'Löschen', () => { aktion(ids(), 'loeschen'); auswahlModus(false); }, 'gefahr'),
    el('button', { class: 'taste klein', text: 'Fertig', onclick: () => auswahlModus(false) }));
  l.querySelectorAll('.knopf').forEach(b => (b.disabled = !n));
}
function markieren() { document.querySelectorAll('.zeile').forEach(z => { const m = Z.mails.find(x => x.id === +z.dataset.id); z.classList.toggle('an', !!(Z.offen && m && (m.ids || [m.id]).includes(Z.offen))); }); }

// ---------- Aktionen ----------
export async function aktion(ids, art, extra = {}) {
  ids = [...new Set(ids)].filter(Boolean);
  if (!ids.length) return;
  // gleich in der Liste zeigen
  const weg = ['archiv', 'loeschen', 'spam', 'verschieben', 'eingang', 'endgueltig'].includes(art);
  const vorher = Z.mails.slice();
  if (weg) {
    const naechste = Z.offen && ids.includes(Z.offen) ? naechsteMail(1) || naechsteMail(-1) : null;
    const betroffen = Z.mails.filter(m => (m.ids || [m.id]).some(i => ids.includes(i)));
    // Zeile klappt weich zusammen
    for (const m of betroffen) { const z = document.querySelector(`.zeile[data-id="${m.id}"]`); if (z) { z.style.height = z.offsetHeight + 'px'; z.offsetHeight; z.classList.add('geht'); z.style.height = '0px'; } }
    Z.mails = Z.mails.filter(m => !betroffen.includes(m)); schwebendMerken(ids, { weg: true });
    setTimeout(zeilenZeigen, betroffen.length ? 200 : 0);
    if (Z.offen && ids.includes(Z.offen)) { if (naechste && !schmal()) location.hash = '#m/' + naechste.id; else { Z.offen = null; Z.faden = []; if (schmal()) { if (location.hash.startsWith('#m/')) history.back(); } else { leseLeer(); location.hash = '#b/' + Z.box; } } }
  } else {
    for (const m of Z.mails) if ((m.ids || [m.id]).some(i => ids.includes(i))) {
      if (art === 'gelesen') m.gelesen = true; if (art === 'ungelesen') m.gelesen = false; if (art === 'markieren') m.markiert = true; if (art === 'entmarkieren') m.markiert = false;
    }
    if (art === 'gelesen' || art === 'ungelesen') schwebendMerken(ids, { gelesen: art === 'gelesen' }); if (art === 'markieren' || art === 'entmarkieren') schwebendMerken(ids, { markiert: art === 'markieren' });
    zeilenZeigen();
  }
  // Meldung sofort zeigen; „Rückgängig“ wartet nötigenfalls, bis der Server fertig ist
  const lauf = api('/api/aktion', { daten: { ids, art, ...extra } });
  let hinweis = null;
  if (weg && art !== 'endgueltig') hinweis = meldung({ archiv: 'Archiviert', loeschen: 'Gelöscht', spam: 'Als Werbung verschoben', verschieben: 'Verschoben', eingang: 'In den Eingang gelegt' }[art] + (ids.length > 1 ? ` (${ids.length})` : ''),
    { dauer: 6000, knopf: { text: 'Rückgängig', fn: async () => { try { const r = await lauf; if (!r.rueck) return meldung('Das war endgültig und lässt sich nicht zurückholen', { fehler: true }); const z = await api('/api/aktion/zurueck', { daten: { marke: r.rueck } }); schwebend.clear(); Z.start.zaehler = z.zaehler; seitenleiste(); await listeLaden(false, true); meldung('Zurückgeholt', { dauer: 1800 }); } catch (e) { fehler(e); } } } });
  try {
    const r = await lauf;
    if (r.zaehler) { Z.start.zaehler = r.zaehler; seitenleiste(); }
  } catch (e) { hinweis?.weg(); fehler(e); for (const id of ids) schwebend.delete(id); Z.mails = vorher; zeilenZeigen(); }
}
function naechsteMail(r) { const i = Z.mails.findIndex(m => (m.ids || [m.id]).includes(Z.offen)); return i < 0 ? null : Z.mails[i + r] || null; }
export function verschiebenMenue(anker, ids, konto, danach) {
  const k = konto ?? Z.mails.find(m => ids.includes(m.id))?.konto ?? Z.start.konten[0]?.id;
  const ordner = Z.start.ordner.filter(o => o.konto === k && o.auswaehlbar !== 0 && !['flagged', 'important'].includes(o.rolle));
  menue(anker, [{ titel: 'Verschieben nach' }, ...ordner.map(o => ({ text: o.name, sym: ROLLEN_SYM[o.rolle] || 'ordner', fn: () => { aktion(ids, 'verschieben', { ziel: o.id }); danach?.(); } }))]);
}
export function spaeterMenue(anker, m) {
  const setzen = async bis => { try { const r = await api('/api/spaeter', { daten: { id: m.id, bis } }); Z.start.zaehler = r.zaehler; seitenleiste(); meldung(bis ? 'Erinnerung ' + zeitpunkt(bis) : 'Erinnerung entfernt'); if (bis && (Z.box === 'alle' || Z.box.startsWith('eingang:'))) { Z.mails = Z.mails.filter(x => x.id !== m.id); zeilenZeigen(); } } catch (e) { fehler(e); } };
  menue(anker, [{ titel: 'Erinnern – Mail verschwindet bis dahin' }, ...zeitVorschlaege().map(v => ({ text: v.text, klein: zeitpunkt(v.bis), fn: () => setzen(v.bis) })),
    { text: 'Zeitpunkt wählen …', sym: 'heute', fn: async () => { const t = await zeitWaehlen('Erinnern am'); if (t) setzen(t); } },
    m.spaeter && '-', m.spaeter && { text: 'Erinnerung entfernen', sym: 'x', fn: () => setzen(0) }]);
}

// ---------- Lesen ----------
function leseLeer() {
  const z = Z.start?.zaehler?.alle || 0;
  $('#le').replaceChildren(el('div', { class: 'le-leer' }, el('div', {}, el('img', { src: '/icons/post.svg', alt: '', class: 'le-bild' }),
    el('h3', { text: z ? `${z} ungelesene ${z === 1 ? 'E-Mail' : 'E-Mails'}` : 'Alles gelesen' }), el('p', { text: 'Wähle links eine E-Mail aus oder schreib eine neue (Taste N).' }),
    el('button', { class: 'taste', onclick: () => schreiben({}) }, sym('neu', 15), 'Neue E-Mail'))));
}
let fadenZaehler = 0;
const fadenMerker = new Map();   // Mail-ID → Nachrichten der Unterhaltung (sofort da beim Öffnen)
const hoehen = new Map();        // Mail-ID → zuletzt gemessene Höhe des Inhalts (kein Springen beim Wiederöffnen)
const vorladeWarten = [], vorladeLaeuft = new Set();
function vorladen(id) { if (!id || fadenMerker.has(id) || vorladeLaeuft.has(id) || vorladeWarten.includes(id)) return; vorladeWarten.push(id); vorladeWeiter(); }
async function vorladeWeiter() {
  while (vorladeLaeuft.size < 2 && vorladeWarten.length) {
    const id = vorladeWarten.pop(); vorladeLaeuft.add(id);
    (async () => {
      try {
        const l = (await api('/api/faden/' + id)).mails; fadenMerker.set(id, l); if (fadenMerker.size > 150) fadenMerker.delete(fadenMerker.keys().next().value);
        const offen = l.filter((m, i) => m.id === id || i === l.length - 1 || !m.gelesen).slice(-3);
        for (const m of offen) if (!Z.voll[m.id]) { try { Z.voll[m.id] = await api('/api/mail/' + m.id); } catch {} }
      } catch {} finally { vorladeLaeuft.delete(id); vorladeWeiter(); }
    })();
  }
}
// Die obersten Zeilen schon einmal holen, sobald die Liste steht und nichts anderes läuft
let leiseTimer = null;
function vorladenLeise() { clearTimeout(leiseTimer); leiseTimer = setTimeout(() => { if (document.visibilityState !== 'visible' || Z.suche) return; for (const m of Z.mails.slice(0, 8).reverse()) if (m.id && m.rolle !== 'drafts') vorladen(m.id); }, 700); }
async function faden(id, { still = false } = {}) {
  const n = ++fadenZaehler;
  Z.offen = id; markieren();
  const le = $('#le');
  const altRollt = still ? le.querySelector('.rollt') : null; const altScroll = altRollt?.scrollTop || 0;
  let l = still ? null : fadenMerker.get(id);
  const ausMerker = !!l;
  // Kreisel nur zeigen, wenn es wirklich dauert (am Rechner bleibt solange die vorige Mail stehen)
  const kreisel = () => le.replaceChildren(lesekopf(null), el('div', { class: 'rollt' }, el('div', { class: 'laden-punkt' })));
  let kreiselTimer = null;
  if (!still && !l) { if (schmal() || !le.querySelector('.faden')) kreisel(); else kreiselTimer = setTimeout(() => { if (n === fadenZaehler) kreisel(); }, 220); }
  if (!l) try { l = (await api('/api/faden/' + id)).mails; fadenMerker.set(id, l); } catch (e) { clearTimeout(kreiselTimer); if (n === fadenZaehler && !still) le.replaceChildren(lesekopf(null), el('div', { class: 'leer' }, el('h3', { text: 'Nicht gefunden' }), el('p', { text: e.message }))); return; }
  clearTimeout(kreiselTimer);
  if (n !== fadenZaehler) return;
  Z.faden = l;
  const haupt = l.find(m => m.id === id) || l[l.length - 1];
  const letzte = l[l.length - 1];
  const rollt = el('div', { class: 'rollt' });
  const info = el('div', { class: 'faden-info' });
  if (l.length > 1) info.append(el('span', { class: 'plakette grau', text: `${l.length} Nachrichten` }));
  const hk = Z.start.konten.find(k => k.id === haupt.konto);
  if (hk && Z.start.konten.length > 1) info.append(el('span', { class: 'plakette konto' }, el('i', { style: { background: hk.farbe } }), hk.anbieter === 'wegwerf' ? 'Müllmail' + (hk.bezeichnung && hk.bezeichnung !== 'Müllmail' ? ' · ' + hk.bezeichnung : '') : (hk.bezeichnung || hk.adresse)));
  const kiKarte = el('div');
  const ki = Z.start.ki?.da && Z.start.einstellungen.kiAn ? el('div', { class: 'ki-leiste' },
    el('button', { class: 'taste klein', onclick: e => kiZusammenfassen(e.currentTarget, haupt.id, kiKarte) }, sym('funken', 14), 'Zusammenfassen'),
    antwortZiel(l) ? el('button', { class: 'taste klein', onclick: e => kiAntwortMenue(e.currentTarget, antwortZiel(l), null, kiKarte) }, sym('funken', 14), 'Antwort entwerfen') : null) : null;
  const betreff = haupt.betreff || '(Kein Betreff)';
  rollt.append(el('div', { class: 'faden' + (still ? '' : ' neu') }, el('h2', { class: 'faden-betreff' + (betreff.length > 60 ? ' lang' : ''), text: betreff }), info, ki, kiKarte,
    ...l.map(m => nachricht(m, m.id === id || m === letzte || !m.gelesen)), schnellantwort(l)));
  le.replaceChildren(lesekopf(haupt), rollt, schmal() ? leseLeiste(haupt) : null);
  if (still) rollt.scrollTop = altScroll;
  // gelesen markieren
  const ungelesen = l.filter(m => !m.gelesen && m.rolle !== 'sent').map(m => m.id);
  if (ungelesen.length) { aktion(ungelesen, 'gelesen'); for (const m of l) if (ungelesen.includes(m.id)) m.gelesen = true; }
  const ziel = rollt.querySelector(`[data-mail="${id}"]`); if (!still && ziel && l.length > 2 && ziel !== rollt.querySelector('.nachricht')) rollt.scrollTop = Math.max(0, ziel.offsetTop - 70);
  // aus dem Merker gezeigt: im Hintergrund nachsehen, ob inzwischen etwas dazukam
  if (ausMerker) fadenAuffrischen();
  // die nächsten Mails der Liste schon holen (18.12.2026), damit Weiterblättern sofort geht
  if (!still) setTimeout(() => { if (n !== fadenZaehler) return; for (const r of [-1, 2, 1]) { const x = naechsteMail(r); if (x?.id && x.rolle !== 'drafts') vorladen(x.id); } }, 400);
}
// Offene Unterhaltung nachführen (eigene Antwort gesendet, neue Mail gekommen)
async function fadenAuffrischen() {
  if (!Z.offen || !Z.faden.length || document.querySelector('.schnell textarea:focus')?.value) return;
  const offen = Z.offen;
  try {
    const l = (await api('/api/faden/' + offen)).mails; if (Z.offen !== offen) return;
    fadenMerker.set(offen, l);
    const alt = Z.faden;
    if (l.length === alt.length && l.every((m, i) => m.id === alt[i].id)) return;
    const box = document.querySelector('#le .faden'); const schnell = box?.querySelector('.schnell');
    if (box && l.length > alt.length && alt.every((m, i) => m.id === l[i].id)) {
      Z.faden = l;
      for (const m of l.slice(alt.length)) { const k = nachricht(m, true); k.classList.add('frisch'); box.insertBefore(k, schnell || null); }
      const zahl = box.querySelector('.faden-info .plakette.grau'); if (zahl) zahl.textContent = `${l.length} Nachrichten`; else box.querySelector('.faden-info')?.prepend(el('span', { class: 'plakette grau', text: `${l.length} Nachrichten` }));
      const ungelesen = l.slice(alt.length).filter(m => !m.gelesen && m.rolle !== 'sent').map(m => m.id); if (ungelesen.length) aktion(ungelesen, 'gelesen');
    } else faden(offen, { still: true });
  } catch {}
}
const fadenIds = () => Z.faden.map(x => x.id);
function flaggeUmschalten(m) {
  aktion([m.id], m.markiert ? 'entmarkieren' : 'markieren'); m.markiert = !m.markiert;
  document.querySelector('.le .kopf .flagge')?.replaceWith(flaggeKnopf(m));
}
function flaggeKnopf(m) { return knopf(m.markiert ? 'fahneVoll' : 'fahne', m.markiert ? 'Markierung entfernen (S)' : 'Markieren (S)', () => flaggeUmschalten(m), 'flagge ' + (m.markiert ? 'an' : 'grau')); }
function lesekopf(m) {
  const blaettern = r => { const n = naechsteMail(r); if (n) location.replace('#m/' + n.id); };
  return el('div', { class: 'kopf' },
    el('button', { class: 'knopf nur-handy', onclick: () => { if (history.length > 1 && location.hash.startsWith('#m/')) history.back(); else location.hash = '#b/' + Z.box; } }, sym('zurueck'), el('span', { class: 'knopf-text', text: boxName(Z.box) })),
    el('div', { class: 'kopf-titel nur-breit' }),
    m && schmal() ? el('div', { class: 'werkzeug', style: { marginLeft: 'auto' } }, knopf('hoch', 'Vorige E-Mail', () => blaettern(-1), naechsteMail(-1) ? 'grau' : 'grau aus'), knopf('runter', 'Nächste E-Mail', () => blaettern(1), naechsteMail(1) ? 'grau' : 'grau aus')) : null,
    m && !schmal() ? el('div', { class: 'werkzeug', style: { marginLeft: 'auto' } },
      knopf('wecker', 'Später erinnern', e => spaeterMenue(e.currentTarget, m), 'grau'),
      flaggeKnopf(m),
      knopf('ordner', 'Verschieben', e => verschiebenMenue(e.currentTarget, fadenIds(), m.konto), 'grau'),
      m.rolle !== 'archive' ? knopf('archiv', 'Archivieren (E)', () => aktion(fadenIds(), 'archiv'), 'grau') : null,
      knopf('papierkorb', 'Löschen (Entf)', () => aktion(fadenIds(), 'loeschen'), 'grau'),
      el('span', { class: 'trenner' }),
      knopf('antworten', 'Antworten (R)', () => antworten(Z.faden[Z.faden.length - 1]?.id || m.id, 'antwort')),
      knopf('mehr', 'Mehr', e => mehrMenue(e.currentTarget, m), '')) : null);
}
// iPhone: Aktionen unten in Daumennähe
function leseLeiste(m) {
  const blaettern = r => { const n = naechsteMail(r); if (n) location.replace('#m/' + n.id); };
  return el('div', { class: 'le-leiste' },
    knopf('zurueck', 'Zurück zu ' + boxName(Z.box), () => { if (history.length > 1 && location.hash.startsWith('#m/')) history.back(); else location.hash = '#b/' + Z.box; }, 'grau le-zurueck'),
    knopf('papierkorb', 'Löschen', () => aktion(fadenIds(), 'loeschen'), 'grau'),
    m.rolle !== 'archive' ? knopf('archiv', 'Archivieren', () => aktion(fadenIds(), 'archiv'), 'grau') : knopf('ordner', 'Verschieben', e => verschiebenMenue(e.currentTarget, fadenIds(), m.konto), 'grau'),
    knopf('wecker', 'Später erinnern', e => spaeterMenue(e.currentTarget, m), 'grau'),
    knopf('antworten', 'Antworten', () => antworten(Z.faden[Z.faden.length - 1]?.id || m.id, 'antwort')),
    knopf('hoch', 'Vorige E-Mail', () => blaettern(-1), naechsteMail(-1) ? 'grau' : 'grau aus'), knopf('runter', 'Nächste E-Mail', () => blaettern(1), naechsteMail(1) ? 'grau' : 'grau aus'),
    knopf('mehr', 'Mehr', e => mehrMenue(e.currentTarget, m), 'grau'));
}
async function antworten(id, art) { try { schreiben({ art, mail: await api('/api/mail/' + id) }); } catch (e) { fehler(e); } }
function mehrMenue(anker, m) {
  const voll = Z.voll?.[m.id]; const k = t => schmal() ? '' : t;
  menue(anker, [
    { text: 'Antworten', sym: 'antworten', klein: k('R'), fn: () => antworten(m.id, 'antwort') },
    { text: 'Allen antworten', sym: 'allen', klein: k('A'), fn: () => antworten(m.id, 'allen') },
    { text: 'Weiterleiten', sym: 'weiter', klein: k('F'), fn: () => antworten(m.id, 'weiter') },
    '-',
    schmal() ? { text: m.markiert ? 'Markierung entfernen' : 'Markieren', sym: 'fahne', fn: () => flaggeUmschalten(m) } : null,
    schmal() ? { text: 'Verschieben …', sym: 'ordner', fn: () => verschiebenMenue(anker, fadenIds(), m.konto) } : null,
    { text: 'Als ungelesen markieren', sym: 'punkt', klein: k('U'), fn: () => { aktion(fadenIds(), 'ungelesen'); if (schmal()) history.back(); } },
    { text: voll?.stumm ? 'Unterhaltung wieder melden' : 'Unterhaltung stummschalten', sym: voll?.stumm ? 'laut' : 'stumm', fn: () => aktion([m.id], voll?.stumm ? 'laut' : 'stumm').then(() => { if (voll) voll.stumm = !voll.stumm; meldung(voll?.stumm ? 'Keine Mitteilungen mehr für diese Unterhaltung' : 'Wird wieder gemeldet'); }) },
    { text: 'Nachfassen, wenn keine Antwort …', sym: 'nachfassen', fn: () => menue(anker, [{ titel: 'Erinnern, falls keine Antwort kommt' }, ...[1, 3, 7].map(t => ({ text: `in ${t} ${t === 1 ? 'Tag' : 'Tagen'}`, fn: async () => { await api('/api/spaeter', { daten: { id: m.id, bis: Date.now() + t * 864e5, art: 'nachfassen' } }).catch(fehler); meldung('Ich erinnere dich, falls keine Antwort kommt'); } }))]) },
    m.rolle === 'junk' ? { text: 'Keine Werbung', sym: 'eingang', fn: () => aktion(fadenIds(), 'eingang') } : { text: 'Als Werbung (Spam)', sym: 'spam', fn: () => aktion(fadenIds(), 'spam') },
    m.rolle !== 'sent' && { text: 'Regel aus dieser Mail …', sym: 'filter', fn: () => regelAusMail(m) },
    '-',
    wolkeDa() ? { text: `In ${Z.start.ich.ablageName || 'Nextcloud'} sichern …`, sym: 'wolke', fn: async () => { try { mailInWolke(Z.voll[m.id] || (Z.voll[m.id] = await api('/api/mail/' + m.id))); } catch (e) { fehler(e); } } } : null,
    !schmal() ? { text: 'Als PDF öffnen', sym: 'drucken', fn: () => window.open('/api/mailpdf/' + m.id, '_blank') } : null,
    { text: 'Drucken', sym: 'drucken', fn: () => print() },
    { text: 'Original (.eml) laden', sym: 'code', fn: () => { location.href = '/api/quelle/' + m.id; } },
  ]);
}
// Tipp auf den Absender: alles zu dieser Person
function personMenue(anker, m) {
  const voll = Z.voll?.[m.id];
  menue(anker, [{ titel: m.von },
    { text: 'Alle E-Mails von ' + (m.von_name || m.von).split(' ')[0], sym: 'suche', fn: () => { Z.suche = 'von:' + m.von; Z.box = 'alle'; Z.kat = ''; listeGeruest(); listeLaden(); seitenleiste(); if (schmal()) location.hash = '#b/alle'; } },
    { text: 'Neue E-Mail an ' + (m.von_name || m.von).split(' ')[0], sym: 'neu', fn: () => schreiben({ an: [{ name: m.von_name, adresse: m.von }], konto: m.konto }) },
    { text: 'Adresse kopieren', sym: 'kopieren', fn: () => navigator.clipboard?.writeText(m.von).then(() => meldung('Kopiert'), () => {}) },
    '-',
    { text: voll?.kontakt?.vip ? 'Aus VIP entfernen' : 'Als VIP merken', sym: 'stern', fn: async () => { await kontaktSetzen(m.von, { vip: !voll?.kontakt?.vip }); if (voll?.kontakt) voll.kontakt.vip = !voll.kontakt.vip; listeLaden(false, true); } },
    { text: 'Absender blockieren', sym: 'sperren', gefahr: true, fn: async () => { if (await fragen('Absender blockieren?', `Mails von ${m.von} landen ab jetzt direkt in Werbung. Rückgängig unter Einstellungen → Absender.`, { ja: 'Blockieren', gefahr: true })) { await kontaktSetzen(m.von, { gesperrt: true }); listeLaden(false, true); } } }]);
}
export async function kontaktSetzen(adresse, werte) { try { await api('/api/kontakt', { daten: { adresse, ...werte } }); meldung('Gespeichert'); const r = await api('/api/zaehler'); Z.start.zaehler = r.zaehler; seitenleiste(); } catch (e) { fehler(e); } }

// Schnellantwort unter der Unterhaltung
function antwortZiel(l) { const z = [...l].reverse().find(m => m.rolle !== 'sent' && m.rolle !== 'drafts') || l[l.length - 1]; return !z || z.rolle === 'drafts' || !z.von ? null : z; }
function schnellantwort(l) {
  const ziel = antwortZiel(l);
  if (!ziel) return null;
  const an = ziel.rolle === 'sent' ? (ziel.an?.[0]?.name || ziel.an?.[0]?.adresse || '') : (ziel.von_name || ziel.von);
  const feld = el('textarea', { rows: 1, placeholder: `Antwort an ${an} …`, 'aria-label': 'Schnellantwort' });
  const senden = el('button', { class: 'senden-knopf', title: 'Senden (⌘↩)', disabled: true }, sym('pfeilhoch', 18));
  const passen = () => { feld.style.height = 'auto'; feld.style.height = Math.min(220, feld.scrollHeight) + 'px'; senden.disabled = !feld.value.trim(); };
  feld.addEventListener('input', passen);
  const los = async () => {
    const text = feld.value.trim(); if (!text) return;
    senden.disabled = true;
    try { const mail = Z.voll[ziel.id] || await api('/api/mail/' + ziel.id); await schnellSenden(mail, text); feld.value = ''; passen(); feld.blur(); }
    catch (e) { fehler(e); senden.disabled = false; }
  };
  senden.onclick = los;
  feld.addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); los(); } });
  const gross = async art => { try { const mail = Z.voll[ziel.id] || await api('/api/mail/' + ziel.id); const text = feld.value; feld.value = ''; passen(); schreiben({ art, mail, text: text || undefined }); } catch (e) { fehler(e); } };
  const mehrere = (ziel.an?.length || 0) > 1;
  return el('div', { class: 'schnell' }, el('div', { class: 'schnell-feld' }, feld, senden),
    el('div', { class: 'schnell-knoepfe' },
      Z.start.ki?.da && Z.start.einstellungen.kiAn && ziel.rolle !== 'sent' ? el('button', { class: 'taste klein ki-knopf', title: 'Claude entwirft die Antwort – du liest und sendest selbst. Steht schon etwas im Feld, nimmt Claude das als Vorgabe.', onclick: e => kiAntwortMenue(e.currentTarget, ziel, feld) }, sym('funken', 13), 'Claude schreibt') : null,
      el('button', { class: 'taste klein', title: 'Im großen Fenster schreiben (Anhänge, Formatierung)', onclick: () => gross('antwort') }, sym('gross', 13), 'Groß'),
      mehrere ? el('button', { class: 'taste klein', onclick: () => gross('allen') }, sym('allen', 13), 'Allen') : null,
      el('button', { class: 'taste klein', onclick: () => gross('weiter') }, sym('weiter', 13), 'Weiterleiten')));
}

Z.voll = {};
function nachricht(m, offen) {
  const k = Z.start.konten.find(k => k.id === m.konto);
  const eigene = m.rolle === 'sent';
  const box = el('article', { class: 'nachricht' + (eigene ? ' eigene' : ''), 'data-mail': m.id });
  const koerper = el('div', { class: 'n-koerper', hidden: !offen });
  const vorschau = el('div', { class: 'n-vorschau', text: m.vorschau, hidden: offen });
  const an = el('div', { class: 'n-an', hidden: !offen }, 'An: ', ...(m.an || []).flatMap((a, i) => [i ? ', ' : '', el('b', { text: a.name || a.adresse, title: a.adresse })]));
  const plaketten = el('div', { class: 'n-plaketten' });
  const kopf = el('div', { class: 'n-kopf', onclick: () => { const auf = koerper.hidden; koerper.hidden = !auf; vorschau.hidden = auf; an.hidden = !auf; if (auf && !koerper.dataset.da) laden(); } },
    absenderBild(el('button', { class: 'avatar', title: m.von, style: { background: avatarFarbe(m.von) }, text: initialen(m.von_name, m.von), onclick: e => { e.stopPropagation(); personMenue(e.currentTarget, m); } }), m.von),
    el('div', { class: 'n-mitte' }, el('div', { class: 'n-zeile1' }, el('span', { class: 'n-von', text: eigene ? 'Ich' : (m.von_name || m.von), title: m.von }), el('span', { class: 'n-zeit', text: zeitLang(m.datum) }),
      Z.faden.length > 1 ? el('button', { class: 'knopf grau n-mehr', title: 'Mehr', onclick: e => { e.stopPropagation(); menue(e.currentTarget, [
        { text: 'Antworten', sym: 'antworten', fn: () => antworten(m.id, 'antwort') }, { text: 'Allen antworten', sym: 'allen', fn: () => antworten(m.id, 'allen') }, { text: 'Weiterleiten', sym: 'weiter', fn: () => antworten(m.id, 'weiter') }, '-',
        { text: 'Nur diese Nachricht löschen', sym: 'papierkorb', gefahr: true, fn: () => aktion([m.id], 'loeschen').then(() => Z.offen && faden(Z.offen, { still: true })) }]); } }, sym('mehr', 18)) : null), an, vorschau, plaketten));
  box.append(kopf, koerper);
  async function laden() {
    koerper.dataset.da = '1';
    let d = Z.voll[m.id];
    if (!d) { koerper.replaceChildren(el('div', { class: 'laden-punkt klein', style: { margin: '6px 0' } })); koerper.style.minHeight = (hoehen.get(m.id) || 0) + 'px'; }
    if (!d) try { d = await api('/api/mail/' + m.id); Z.voll[m.id] = d; } catch (e) { koerper.replaceChildren(el('div', { class: 'n-hinweis', text: e.message })); return; }
    if (d.cc?.length && !an.querySelector('.n-cc')) an.append(el('div', { class: 'n-cc', text: 'Kopie: ' + d.cc.map(a => a.name || a.adresse).join(', ') }));
    plaketten.replaceChildren();
    if (d.schueler) plaketten.append(el('span', { class: 'plakette gruen', title: d.schueler.eltern ? 'Eltern: ' + d.schueler.eltern : '' }, sym('schule', 11), `${d.schueler.kind || 'Schüler'}${d.schueler.klasse ? ', Kl. ' + d.schueler.klasse : ''}${d.schueler.naechste ? ' · nächste Stunde ' + new Date(d.schueler.naechste.replace(' ', 'T')).toLocaleString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''}`));
    if (d.kontakt?.vip) plaketten.append(el('span', { class: 'plakette orange' }, sym('sternVoll', 11), 'VIP'));
    if (d.kategorie === 'rechnung') plaketten.append(el('span', { class: 'plakette' }, sym('rechnung', 11), 'Rechnung'));
    if (d.spaeter) plaketten.append(el('span', { class: 'plakette lila' }, sym('wecker', 11), 'Erinnerung ' + zeitpunkt(d.spaeter)));
    const teile = [];
    const neuZeigen = () => { delete Z.voll[m.id]; koerper.dataset.da = ''; laden(); };
    if (d.sicherheit?.warnungen?.length) teile.push(warnKarte(d, neuZeigen));
    if (d.einladung) teile.push(einladungKarte(d, schreiben));
    if (k?.anbieter === 'wegwerf') { const c = codeLeiste(m.betreff, d.text || '', d.html?.html || ''); if (c) teile.push(c); }
    if (d.abbestellen) teile.push(el('div', { class: 'n-hinweis' }, sym('zeitung', 15), el('span', { text: 'Newsletter' }), el('span', { style: { flex: 1 } }), el('button', { class: 'taste klein', text: 'Abmelden', onclick: e => abbestellen(e.currentTarget, d) })));
    if (d.html) {
      const h = d.html;
      if (h.tracker || h.blockiert) teile.push(el('div', { class: 'n-hinweis' }, sym('schild', 15), el('span', { text: [h.tracker ? `${h.tracker} Zählpixel blockiert` : '', h.blockiert ? `${h.blockiert} Bilder nicht geladen` : ''].filter(Boolean).join(' · ') }), h.blockiert ? el('button', { class: 'taste klein', text: 'Bilder laden', onclick: async () => { await kontaktSetzen(m.von, { bilder: true }); koerper.dataset.da = ''; laden(); } }) : null));
      teile.push(htmlRahmen(h, m.id, m.von, () => { hoehen.delete(m.id); koerper.dataset.da = ''; laden(); }, { links: !d.sicherheit?.vertraut }));
    } else if ((d.text || '').trim()) teile.push(textAnsicht(d.text));
    else if (!d.anhaenge?.length) teile.push(el('div', { class: 'n-leer', text: 'Diese E-Mail hat keinen Inhalt.' }));
    if (d.anhaenge?.length) teile.push(anhangsListe(d));
    koerper.replaceChildren(...teile); koerper.style.minHeight = '';
  }
  if (offen) laden();
  return box;
}
// Dunkle Darstellung je Absender merken („Original“ gewählt → bleibt hell)
const hellAbsender = (() => { try { return new Set(JSON.parse(localStorage.getItem('post.hell') || '[]')); } catch { return new Set(); } })();
// ── E-Mails für den Dunkelmodus umfärben ──
// Helle Flächen werden dunkel, Schrift wird nur dort gedreht, wo sie sonst nicht mehr lesbar wäre.
// Farbflächen (Knöpfe, Markenfarben), dunkle Flächen und alle Bilder bleiben, wie der Absender sie gestaltet hat.
const NACHT_GRUND = [22, 23, 27];
function farbeLesen(t) { const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?/.exec(t || ''); if (!m) return null; return [+m[1], +m[2], +m[3], m[4] == null ? 1 : (m[4].endsWith('%') ? parseFloat(m[4]) / 100 : +m[4])]; }
const leucht = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
const kontrast = (a, b) => { const x = leucht(a), y = leucht(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
function hslVon(c) { const r = c[0] / 255, g = c[1] / 255, b = c[2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn; if (!d) return [0, 0, l, 0]; const s = d / (1 - Math.abs(2 * l - 1)); const h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return [h * 60, s, l, d]; }
function rgbVon(h, s, l) { const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = l - c / 2; const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x]; return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)]; }
const rgbText = c => `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
const gleich = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
function flaecheNacht(c, heller = 0) { const [h, s, l, bunt] = hslVon(c); if (l < 0.35) return c; if (bunt >= 0.18 && l <= 0.75) return c; return rgbVon(h, s * Math.min(0.8, bunt * 5), 0.085 + (1 - l) * 0.5 + heller); }
function schriftNacht(c, grund) { const [h, s, l] = hslVon(c); const hell = leucht(grund) < 0.3; let n = rgbVon(h, s, hell ? Math.min(0.95, Math.max(1 - l, 0.68)) : Math.max(0.08, Math.min(1 - l, 0.3))); if (kontrast(n, grund) < 4.5) n = hell ? [236, 236, 240] : [24, 24, 28]; return n; }
// Gibt false zurück, wenn die Mail von sich aus schon dunkel gestaltet ist (dann bleibt sie unangetastet).
function nachtFarben(d) {
  const w = d.defaultView, alle = [d.documentElement, d.body, ...d.body.querySelectorAll('*')].slice(0, 5000);
  const seiten = ['Top', 'Right', 'Bottom', 'Left'];
  const bild = alle.map(e => { const c = w.getComputedStyle(e); return { bg: farbeLesen(c.backgroundColor), muster: c.backgroundImage && c.backgroundImage !== 'none', fg: farbeLesen(c.color), rand: seiten.map(x => parseFloat(c['border' + x + 'Width']) > 0 && c['border' + x + 'Style'] !== 'none' ? farbeLesen(c['border' + x + 'Color']) : null) }; });
  // Schon dunkel? Maßgeblich ist die Fläche, die den größten Teil der Mail bedeckt.
  const ganz = d.body.getBoundingClientRect(); const gross = ganz.width * Math.max(1, ganz.height); let haupt = null;
  for (let i = 0; i < Math.min(alle.length, 60); i++) { const b = bild[i].bg; if (!b || b[3] < 0.5) continue; const r = alle[i].getBoundingClientRect(); if (i > 1 && r.width * r.height < gross * 0.45) continue; haupt = b; }
  if (haupt && leucht(haupt) < 0.12) return false;
  const grund = new Map(); const wurzel = { alt: [255, 255, 255], neu: NACHT_GRUND };
  alle.forEach((e, i) => {
    const b = bild[i], eltern = grund.get(e.parentElement) || wurzel; let alt = eltern.alt, neu = eltern.neu;
    if (b.muster) { alt = neu = 'bild'; }
    else if (b.bg && b.bg[3] > 0.08) {
      const unten = eltern.alt === 'bild' ? [255, 255, 255] : eltern.alt, a = b.bg[3];
      alt = [0, 1, 2].map(k => Math.round(b.bg[k] * a + unten[k] * (1 - a)));
      neu = flaecheNacht(alt);
      if (!gleich(alt, neu) || a < 1) e.style.setProperty('background-color', rgbText(neu), 'important');
      // Dunkler Knopf auf vorher heller Fläche: feine Kante, sonst verschwindet er im Dunkeln
      else if (leucht(alt) < 0.06 && eltern.alt !== 'bild' && leucht(eltern.alt) > 0.5 && e !== d.body && e !== d.documentElement) { const r = e.getBoundingClientRect(); if (r.width < 420 && r.height < 90) e.style.setProperty('box-shadow', 'inset 0 0 0 1px rgba(255,255,255,.3)'); }
    }
    grund.set(e, { alt, neu });
    if (neu === 'bild') return;
    const geaendert = alt === 'bild' || !gleich(alt, neu);
    if (b.fg && geaendert && kontrast(b.fg, neu) < 4.5) e.style.setProperty('color', rgbText(schriftNacht(b.fg, neu)), 'important');
    if (geaendert) b.rand.forEach((r, k) => { if (!r || r[3] < 0.1) return; const [, , l, bunt] = hslVon(r); if (l > 0.45 && (bunt < 0.18 || l > 0.75)) e.style.setProperty('border-' + seiten[k].toLowerCase() + '-color', rgbText(flaecheNacht(r, 0.1)), 'important'); });
  });
  return true;
}
function htmlRahmen(h, mailId, absender, neuLaden2, { links = false } = {}) {
  const einfach = !/bgcolor|background(-color|-image)?\s*[:=]|<table/i.test(h.html + (h.stile || ''));
  const dunkel = getComputedStyle(document.documentElement).colorScheme.includes('dark');
  const abdunkeln = dunkel && !einfach && Z.start.einstellungen.mailsDunkel !== false && !hellAbsender.has(absender || '');
  const thema = einfach ? `body{padding:0 !important;background:transparent;color:${dunkel ? '#f2f2f7' : '#1d1d1f'};line-height:1.5;word-wrap:break-word;overflow-wrap:anywhere}img{max-width:100%;height:auto}${dunkel ? 'a{color:#4da3ff}blockquote{color:#98989f;border-color:#48484a}' : ''}` : '';
  // Abdunkeln: Die Mail wird nach dem Laden umgefärbt (nachtFarben). Bis dahin bleibt der Inhalt unsichtbar, damit nichts weiß aufblitzt.
  const faerben = dunkel && (einfach || abdunkeln);
  const nacht = abdunkeln ? 'html{background:transparent}html.post-warten body{visibility:hidden}' : '';
  // Manche Mails setzen html/body auf 100 % Höhe – dann würde der Inhalt abgeschnitten (PayPal). Höhe immer vom Inhalt bestimmen lassen.
  const zwang = 'html,body{height:auto!important;min-height:0!important;max-height:none!important}html{overflow:hidden!important}body{overflow:visible!important}';
  const f = el('iframe', { class: 'n-html' + (einfach ? ' einfach' : '') + (abdunkeln ? ' nacht' : ''), sandbox: 'allow-same-origin allow-popups allow-popups-to-escape-sandbox', referrerpolicy: 'no-referrer', title: 'Inhalt der E-Mail', scrolling: 'no' });
  if (hoehen.has(mailId)) f.style.height = hoehen.get(mailId) + 'px'; else f.style.opacity = '0';
  f.srcdoc = `<!doctype html><html${abdunkeln ? ' class="post-warten"' : ''}><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; font-src 'self' data:"><meta name="referrer" content="no-referrer"><base target="_blank">
<style>html,body{margin:0;padding:0}body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;font-size:15px;color:#1d1d1f}img[data-weg]{display:none}blockquote{margin:6px 0;padding-left:10px;border-left:3px solid #d1d1d6;color:#555}pre{white-space:pre-wrap}a{color:#0066cc}${h.stile || ''}${thema}${nacht}${zwang}</style></head><body>${h.html}</body></html>`;
  // Breite Mails (Newsletter mit festen Tabellen) auf die verfügbare Breite verkleinern, wie Apple Mail
  let platzAlt = -1, natuerlich = 0;
  const passen = () => {
    try {
      const d = f.contentDocument; if (!d?.body) return;
      const platz = f.clientWidth; if (!platz) return;
      if (platz !== platzAlt) { d.body.style.zoom = ''; natuerlich = d.documentElement.scrollWidth; platzAlt = platz; d.body.style.zoom = natuerlich > platz + 2 ? String(Math.max(0.3, platz / natuerlich)) : ''; }
      const hoch = Math.max(24, Math.ceil(Math.max(d.documentElement.getBoundingClientRect().height, d.body.getBoundingClientRect().bottom)));
      if (f.style.height !== hoch + 'px') f.style.height = hoch + 'px';
      if (mailId) hoehen.set(mailId, hoch);
      f.style.opacity = '';
    } catch {}
  };
  f.addEventListener('load', () => {
    try {
      const d = f.contentDocument;
      d.querySelectorAll('img').forEach(i => { const weg = () => { i.style.display = 'none'; passen(); }; if (i.complete && !i.naturalWidth && i.getAttribute('src')) weg(); i.addEventListener('error', weg); i.addEventListener('load', () => { platzAlt = -1; passen(); }); });
      // Zitierten Verlauf einklappen (wie in Textmails): erster Zitatblock und alles danach
      const zitat = d.querySelector('blockquote[type="cite"], .gmail_quote, .zitierte, #divRplyFwdMsg, #appendonsend, .moz-cite-prefix');
      if (zitat && zitat.parentElement && d.body.innerText.replace(zitat.innerText, '').trim().length > 0) {
        const rest = []; for (let n = zitat; n; n = n.nextElementSibling) rest.push(n);
        const zu = an => rest.forEach(n => { n.style.display = an ? 'none' : ''; });
        const k = d.createElement('button'); k.textContent = '• • •'; k.title = 'Zitierten Verlauf zeigen';
        k.setAttribute('style', 'display:block;margin:8px 0;border:1px solid #d1d1d6;background:none;border-radius:6px;color:#6e6e73;font-size:12px;cursor:pointer;padding:0 8px;height:22px');
        let offen = false; k.addEventListener('click', () => { offen = !offen; zu(!offen); passen(); });
        zitat.parentElement.insertBefore(k, zitat); zu(true);
      }
      if (faerben) { try { if (!nachtFarben(d)) f.parentElement?.classList.add('schon-dunkel'); } catch {} }
      if (links) { try { linksPruefen(d); } catch {} }
      new ResizeObserver(passen).observe(d.body); new ResizeObserver(passen).observe(f);
    } catch {}
    try { f.contentDocument.documentElement.classList.remove('post-warten'); } catch {}
    passen(); setTimeout(passen, 400); setTimeout(passen, 1500);
  });
  if (!dunkel || einfach) return f;
  // Umschalter: diese Mail (und künftig diesen Absender) im Original oder abgedunkelt zeigen
  const schalter = el('button', { class: 'nacht-schalter', title: abdunkeln ? 'Im Original (hell) zeigen' : 'Abgedunkelt zeigen', onclick: () => {
    if (abdunkeln) hellAbsender.add(absender || ''); else hellAbsender.delete(absender || '');
    try { localStorage.setItem('post.hell', JSON.stringify([...hellAbsender].slice(-300))); } catch {}
    neuLaden2?.();
  } }, sym(abdunkeln ? 'sonne' : 'mond', 15), abdunkeln ? 'Original' : 'Abdunkeln');
  return el('div', { class: 'n-html-wrap' }, f, el('div', { class: 'nacht-zeile' }, schalter));
}
const URL_RE = /(https?:\/\/[^\s<>"')\]]+[^\s<>"')\].,;:!?])/g;
function textAnsicht(text) {
  const box = el('div', { class: 'n-text' });
  const zeilen = String(text || '').replace(/\r/g, '').split('\n');
  let zitat = [], normal = [];
  const fertigNormal = () => { if (normal.length) { box.append(linkify(normal.join('\n') + '\n')); normal = []; } };
  const fertigZitat = () => { if (!zitat.length) return; const z = el('div', { class: 'zitat', hidden: true }); z.append(linkify(zitat.join('\n'))); const k = el('button', { class: 'zitat-knopf', text: '• • •', title: 'Zitat zeigen', onclick: () => { z.hidden = !z.hidden; } }); box.append(k, z); zitat = []; };
  let imZitat = false;
  for (const z of zeilen) {
    if (/^(am|on) .{5,160}(schrieb|wrote)/i.test(z.trim()) || /^-{3,}\s*(ursprüngliche|original|weitergeleitete|forwarded)/i.test(z.trim())) imZitat = true;
    if (imZitat || /^\s*>/.test(z)) { fertigNormal(); zitat.push(z); } else { fertigZitat(); normal.push(z); }
  }
  fertigNormal(); fertigZitat();
  return box;
}
function linkify(t) {
  const f = document.createDocumentFragment(); let i = 0;
  for (const m of t.matchAll(URL_RE)) { f.append(t.slice(i, m.index)); f.append(el('a', { href: m[0], target: '_blank', rel: 'noopener noreferrer', text: m[0] })); i = m.index + m[0].length; }
  f.append(t.slice(i)); return f;
}
function anhangsListe(d) {
  const bilder = d.anhaenge.filter(a => ['bild', 'foto'].includes(artVon(a)) && a.groesse < 40e6);
  // PDFs und Office-Dateien (als PDF umgewandelt) gleich zeigen (höchstens drei je Mail, je bis rund 15 MB), abschaltbar unter Einstellungen → Allgemein
  const pdfs = Z.start.einstellungen.pdfVorschau !== false ? d.anhaenge.filter(a => (artVon(a) === 'pdf' || alsPdfVorschau(a)) && a.groesse * 0.74 < 15e6).slice(0, 3) : [];
  const rest = d.anhaenge.filter(a => !bilder.includes(a) && !pdfs.includes(a));
  const oeffnen = (e, a) => { if (ansehbar(a)) ansehen(d, a, { weiterleiten: () => schreiben({ art: 'weiter', mail: d }) }); else anhangMenue(e.currentTarget, d, a); };
  const l = el('div', { class: 'anhaenge-box' });
  if (bilder.length) l.append(el('div', { class: 'anhang-bilder' }, bilder.map(a => el('button', { class: 'anhang-kachel', title: a.name, onclick: e => oeffnen(e, a), oncontextmenu: e => { e.preventDefault(); anhangMenue(e.currentTarget, d, a); } },
    el('img', { src: teilUrl(d.id, a) + (artVon(a) === 'foto' ? '?als=jpg&inline=1' : '?inline=1'), alt: a.name, loading: 'lazy', onerror: e => e.target.closest('.anhang-kachel').classList.add('kaputt') }), el('span', { text: a.name })))));
  if (rest.length) l.append(el('div', { class: 'anhaenge' }, rest.map(a => {
    const endung = (a.name.split('.').pop() || '').toLowerCase(); const art = artVon(a);
    return el('div', { class: 'anhang', title: a.name, onclick: e => oeffnen(e, a), oncontextmenu: e => { e.preventDefault(); anhangMenue(e.currentTarget, d, a); } },
      el('div', { class: 'anhang-symbol ' + art, text: endung.slice(0, 4) || '?' }),
      el('div', { style: { minWidth: 0, flex: 1 } }, el('div', { class: 'anhang-name', text: a.name }), el('div', { class: 'anhang-groesse', text: groesse(Math.round(a.groesse * 0.74)) })),
      el('button', { class: 'knopf grau', title: 'Mehr', onclick: e => { e.stopPropagation(); anhangMenue(e.currentTarget, d, a); } }, sym('mehr', 16)));
  })));
  for (const a of pdfs) l.append(pdfVorschau(d, a, { gross: () => ansehen(d, a, { weiterleiten: () => schreiben({ art: 'weiter', mail: d }) }), mehr: anker => anhangMenue(anker, d, a) }));
  if (d.anhaenge.length > 1) l.append(el('button', { class: 'taste klein', style: { marginTop: '8px' }, onclick: async () => { for (const a of d.anhaenge) await anhangLaden(d.id, a); } }, sym('laden', 13), `Alle ${d.anhaenge.length} laden`));
  return l;
}
function anhangMenue(anker, d, a) {
  menue(anker, [
    ansehbar(a) ? { text: 'Ansehen', sym: 'auge', fn: () => ansehen(d, a, { weiterleiten: () => schreiben({ art: 'weiter', mail: d }) }) } : null,
    { text: 'Herunterladen', sym: 'laden', fn: () => anhangLaden(d.id, a) },
    Z.start.ich.ablegen ? { text: `In ${Z.start.ich.ablageName || 'Nextcloud'} ablegen (${Z.start.einstellungen.ablageOrdner || 'Rechnungen'}/${new Date(d.datum).getFullYear()})`, sym: 'wolke', fn: () => inWolke(d.id, a) } : null,
    wolkeDa() ? { text: `In ${Z.start.ich.ablageName || 'Nextcloud'} sichern …`, sym: 'ordner', fn: () => mailInWolke(d, a) } : null,
    { text: 'Weiterleiten', sym: 'weiter', fn: () => schreiben({ art: 'weiter', mail: d }) },
  ]);
}
async function abbestellen(k, d) {
  if (!await fragen('Vom Newsletter abmelden?', `Die Abmeldung geht an den Absender (${d.von}).`, { ja: 'Abmelden' })) return;
  k.disabled = true;
  try {
    const r = await api('/api/abbestellen', { daten: { id: d.id } });
    if (r.ok) { meldung('Abgemeldet'); k.textContent = 'Abgemeldet'; }
    else if (r.art === 'web') { window.open(r.url, '_blank', 'noopener'); k.disabled = false; }
    else if (r.art === 'mail') { schreiben({ an: [{ adresse: r.an }], betreff: r.betreff, text: r.text, konto: d.konto }); k.disabled = false; }
  } catch (e) { fehler(e); k.disabled = false; }
}

// ---------- KI ----------
async function kiZusammenfassen(k, id, ziel) {
  k.disabled = true; ziel.replaceChildren(el('div', { class: 'ki-karte' }, el('div', { class: 'ki-titel' }, sym('funken', 14), 'Zusammenfassung'), el('span', { class: 'laden-punkt klein' })));
  try { const r = await api('/api/ki/zusammenfassen', { daten: { id } }); ziel.replaceChildren(el('div', { class: 'ki-karte' }, el('div', { class: 'ki-titel' }, sym('funken', 14), 'Zusammenfassung'), r.text)); Z.start.ki = r.ki; }
  catch (e) { ziel.replaceChildren(); fehler(e); } finally { k.disabled = false; }
}
async function kiVorschlaege(k, id, ziel) {
  k.disabled = true; ziel.replaceChildren(el('div', { class: 'ki-karte' }, el('div', { class: 'ki-titel' }, sym('funken', 14), 'Antwortvorschläge'), el('span', { class: 'laden-punkt klein' })));
  try {
    const r = await api('/api/ki/vorschlaege', { daten: { id } });
    const mail = await api('/api/mail/' + Z.faden[Z.faden.length - 1].id);
    ziel.replaceChildren(el('div', { class: 'ki-karte' }, el('div', { class: 'ki-titel' }, sym('funken', 14), 'Antwortvorschläge – antippen zum Bearbeiten'),
      el('div', { class: 'ki-vorschlaege' }, r.vorschlaege.map(v => el('button', { onclick: () => schreiben({ art: 'antwort', mail, text: v.text }) }, el('b', { text: v.titel }), String(v.text).slice(0, 160) + (v.text.length > 160 ? ' …' : ''))))));
  } catch (e) { ziel.replaceChildren(); fehler(e); } finally { k.disabled = false; }
}

// Claude entwirft die Antwort im eigenen Ton. Der Entwurf landet immer im Schreibfenster – gesendet wird nur von Hand.
function kiAntwortMenue(anker, ziel, feld, kiKarte) {
  const los = async vorgabe => {
    const m2 = meldung('Claude schreibt die Antwort …', { dauer: 120000 });
    try {
      const [r, mail] = await Promise.all([api('/api/ki/antwort', { daten: { id: ziel.id, vorgabe } }), Z.voll[ziel.id] || api('/api/mail/' + ziel.id)]);
      Z.start.ki = r.ki; m2.weg();
      if (feld) { feld.value = ''; feld.dispatchEvent(new Event('input')); }
      schreiben({ art: 'antwort', mail, text: r.text });
      meldung('Entwurf von Claude – lies ihn durch, bevor du sendest', { dauer: 3500 });
    } catch (e) { m2.weg(); fehler(e); }
  };
  const stich = feld?.value.trim();
  if (stich) return los(stich);
  menue(anker, [{ titel: 'Claude entwirft, du sendest' },
    { text: 'Antwort vorschlagen', sym: 'funken', fn: () => los('') },
    { text: 'Zusagen', sym: 'haken', fn: () => los('Zusagen und freundlich bestätigen.') },
    { text: 'Absagen', sym: 'x', fn: () => los('Freundlich absagen.') },
    { text: 'Erst nachfragen', sym: 'antworten', fn: () => los('Noch nichts zusagen, sondern die offenen Punkte nachfragen.') },
    { text: 'Mit eigener Vorgabe …', sym: 'entwurf', fn: async () => { const v = await eingeben('Was soll in der Antwort stehen?', '', { platzhalter: 'z. B. Donnerstag 16 Uhr passt, 30 € je Stunde', ja: 'Schreiben' }); if (v?.trim()) los(v.trim()); } },
    kiKarte ? '-' : null, kiKarte ? { text: 'Drei kurze Vorschläge zeigen', sym: 'liste', fn: () => kiVorschlaege(anker, ziel.id, kiKarte) } : null]);
}

// Aufräumen mit Claude: Vorschläge in Gruppen, jede Gruppe bestätigst du selbst; jede Aktion hat ihr eigenes „Rückgängig“.
const AUF_ART = { beantworten: ['antworten', 'blau', 'Braucht deine Antwort'], loeschen: ['papierkorb', 'rot', 'Löschen'], archiv: ['archiv', 'lila', 'Archivieren'], verschieben: ['ordner', 'tuerkis', 'Verschieben'], behalten: ['eingang', 'grau', 'Bleibt, wo es ist'] };
async function claudeAufraeumen() {
  const name = boxName(Z.box);
  const inhalt = el('div', { class: 'auf' }, el('div', { class: 'auf-laedt' }, el('span', { class: 'laden-punkt' }), el('b', { text: `Claude sieht sich „${name}“ an …` }), el('small', { text: 'Es wird nichts verschoben oder gelöscht, bevor du es antippst.' })));
  let geaendert = false;
  const b = blatt('Aufräumen mit Claude', inhalt, { breit: true, beimSchliessen: () => { if (geaendert) { schwebend.clear(); listeLaden(false, true); } } });
  let r; try { r = await api('/api/ki/aufraeumen', { daten: { box: Z.box } }); Z.start.ki = r.ki; } catch (e) { b.zu(); return fehler(e); }
  if (!r.gruppen.length) return inhalt.replaceChildren(el('div', { class: 'auf-laedt' }, sym('haken', 40), el('b', { text: 'Hier gibt es nichts aufzuräumen' })));
  const karte2 = g => {
    const [symbol, farbe, wort] = AUF_ART[g.aktion]; const gewaehlt = new Set(g.mails.map(m => m.id));
    const tun = el('div', { class: 'auf-tun' }); const zeilen = el('div', { class: 'auf-mails' });
    const zahl = () => gewaehlt.size;
    const knopfText = () => ({ loeschen: `${zahl()} löschen`, archiv: `${zahl()} archivieren`, verschieben: `${zahl()} nach „${g.zielName}“`, beantworten: `${zahl()} markieren` }[g.aktion]);
    let haupt = null;
    const mailZeile = m => {
      const haken = g.aktion === 'behalten' ? null : el('input', { type: 'checkbox', 'aria-label': 'Auswählen' }); if (haken) { haken.checked = true; haken.onchange = () => { haken.checked ? gewaehlt.add(m.id) : gewaehlt.delete(m.id); if (haupt) { haupt.textContent = knopfText(); haupt.disabled = !zahl(); } }; }
      return el('div', { class: 'auf-mail' + (m.gelesen ? '' : ' ungelesen') }, haken,
        el('button', { class: 'auf-mail-text', title: 'Mail öffnen', onclick: () => { b.zu(); location.hash = '#m/' + m.id; } }, el('b', { text: m.von_name || m.von }), el('span', { text: m.betreff || '(Kein Betreff)' })), el('small', { text: zeitKurz(m.datum) }));
    };
    const alle = g.mails.map(mailZeile); zeilen.append(...alle.slice(0, 4));
    if (alle.length > 4) { const mehr = el('button', { class: 'auf-mehr', text: `Alle ${alle.length} zeigen`, onclick: () => { zeilen.replaceChildren(...alle); } }); zeilen.append(mehr); }
    const k = el('div', { class: 'auf-karte' }, el('div', { class: 'auf-kopf' }, el('span', { class: 'sym-kachel k-' + farbe, style: { width: '34px', height: '34px' } }, sym(symbol, 19)),
      el('div', {}, el('b', { text: g.titel }), el('small', { text: `${wort} · ${g.mails.length} ${g.mails.length === 1 ? 'Mail' : 'Mails'}` })), ), el('p', { class: 'auf-grund', text: g.grund }), zeilen, tun);
    const fertig = (text, zurueck) => { k.classList.add('fertig'); zeilen.remove(); tun.replaceChildren(el('span', { class: 'auf-ok' }, sym('haken', 15), text), zurueck ? el('button', { class: 'taste klein', text: 'Rückgängig', onclick: async e => { e.currentTarget.disabled = true; try { await zurueck(); k.classList.remove('fertig'); tun.replaceChildren(el('span', { class: 'auf-ok', text: 'Zurückgeholt' })); } catch (x) { fehler(x); } } }) : null); };
    if (g.aktion !== 'behalten') {
      haupt = el('button', { class: 'taste ' + (g.aktion === 'loeschen' ? 'gefahr' : 'primaer'), text: knopfText(), onclick: async () => {
        const ids = g.mails.filter(m => gewaehlt.has(m.id)).flatMap(m => m.ids); if (!ids.length) return; haupt.disabled = true;
        try {
          const art = { loeschen: 'loeschen', archiv: 'archiv', verschieben: 'verschieben', beantworten: 'markieren' }[g.aktion];
          const a = await api('/api/aktion', { daten: { ids, art, ...(g.ziel ? { ziel: g.ziel } : {}) } }); if (a.zaehler) { Z.start.zaehler = a.zaehler; seitenleiste(); } geaendert = true;
          const wieder = async z => { if (z.zaehler) { Z.start.zaehler = z.zaehler; seitenleiste(); } };
          fertig({ loeschen: `${ids.length} gelöscht (im Papierkorb)`, archiv: `${ids.length} archiviert`, verschieben: `${ids.length} nach „${g.zielName}“ verschoben`, beantworten: `${ids.length} markiert – du findest sie unter „Markiert“` }[g.aktion],
            g.aktion === 'beantworten' ? async () => wieder(await api('/api/aktion', { daten: { ids, art: 'entmarkieren' } })) : a.rueck ? async () => wieder(await api('/api/aktion/zurueck', { daten: { marke: a.rueck } })) : null);
        } catch (x) { haupt.disabled = false; fehler(x); }
      } });
      tun.append(haupt, el('button', { class: 'taste', text: 'So lassen', onclick: () => fertig('Nicht angefasst') }));
    }
    return k;
  };
  inhalt.replaceChildren(el('p', { class: 'auf-einleitung', text: `${r.anzahl} Unterhaltungen angesehen. Nichts passiert von allein: Du bestätigst jede Gruppe selbst und kannst einzelne Mails abwählen.` }), ...r.gruppen.map(karte2));
}

// ---------- Ausgang ----------
export function ausgangZeigen() {
  const l = $('#ausgang-leiste'); if (!l) return;
  const a = Z.start.ausgang || [];
  const fehlerhaft = a.filter(x => x.zustand === 'fehler');
  const geplant = a.filter(x => x.zustand === 'wartet' && x.senden_um > Date.now() + 60e3);
  const offline = offlineListe();
  l.hidden = !fehlerhaft.length && !geplant.length && !offline.length;
  if (l.hidden) return;
  l.replaceChildren(sym(fehlerhaft.length ? 'spam' : offline.length ? 'wolke' : 'uhr', 16, fehlerhaft.length ? 'rot' : ''), el('span', { class: fehlerhaft.length ? 'fehler' : '', style: { flex: 1 }, text: [fehlerhaft.length ? `${fehlerhaft.length} nicht gesendet` : '', offline.length ? `${offline.length} ${offline.length === 1 ? 'wartet' : 'warten'} auf Netz` : '', geplant.length ? `${geplant.length} geplant` : ''].filter(Boolean).join(' · ') }),
    el('button', { class: 'taste klein', text: 'Ansehen', onclick: ausgangBlatt }));
}
function ausgangBlatt() {
  const inhalt = el('div');
  const zeigen = () => inhalt.replaceChildren(...offlineListe().map(x => el('div', { class: 'einst' },
    el('div', {}, el('div', { class: 'titel', text: x.daten.betreff || '(Kein Betreff)' }), el('div', { class: 'unter', text: `An ${(x.daten.an || []).map(y => y.address || y.adresse).join(', ')} · wartet auf Netz (auf diesem Gerät)${x.fehler ? ' · ' + x.fehler : ''}` })),
    el('div', { class: 'reihe', style: { flex: 'none' } },
      el('button', { class: 'taste klein', text: 'Bearbeiten', onclick: () => { offlineVerwerfen(x.id); b.zu(); schreiben({ daten: x.daten, art: x.daten.art }); } }),
      el('button', { class: 'taste klein gefahr', text: 'Verwerfen', onclick: async () => { if (await fragen('Verwerfen?', 'Diese Mail wird nicht gesendet.', { ja: 'Verwerfen', gefahr: true })) { offlineVerwerfen(x.id); zeigen(); } } })))),
    ...(Z.start.ausgang || []).map(a => el('div', { class: 'einst' },
    el('div', {}, el('div', { class: 'titel', text: a.betreff || '(Kein Betreff)' }), el('div', { class: 'unter', text: `An ${(a.an || []).map(x => x.address || x.adresse || x).join(', ')} · ${a.zustand === 'fehler' ? 'Fehler: ' + a.fehler : 'wird gesendet ' + zeitpunkt(a.senden_um)}` })),
    el('div', { class: 'reihe', style: { flex: 'none' } },
      a.zustand === 'fehler' ? el('button', { class: 'taste klein', text: 'Nochmal', onclick: async () => { Z.start.ausgang = (await api('/api/ausgang/nochmal', { daten: { id: a.id } })).ausgang; zeigen(); ausgangZeigen(); } }) : el('button', { class: 'taste klein', text: 'Bearbeiten', onclick: async () => { try { const r = await api('/api/senden/zurueck', { daten: { id: a.id } }); Z.start.ausgang = r.ausgang; b.zu(); ausgangZeigen(); schreiben({ daten: r.daten }); } catch (e) { fehler(e); } } }),
      el('button', { class: 'taste klein gefahr', text: 'Verwerfen', onclick: async () => { if (await fragen('Verwerfen?', 'Diese Mail wird nicht gesendet.', { ja: 'Verwerfen', gefahr: true })) { Z.start.ausgang = (await api('/api/ausgang/verwerfen', { daten: { id: a.id } })).ausgang; zeigen(); ausgangZeigen(); } } })))));
  zeigen();
  const b = blatt('Ausgang', inhalt);
}

// ---------- Live ----------
let es = null, auffrischen = null;
function verbindenLive() {
  try { es?.close(); } catch {}
  es = new EventSource('/api/ereignisse');
  const neu = () => { clearTimeout(auffrischen); auffrischen = setTimeout(async () => {
    try { const r = await api('/api/zaehler'); Object.assign(Z.start, { zaehler: r.zaehler, ordner: r.ordner, konten: r.konten, ausgang: r.ausgang }); seitenleiste(); ausgangZeigen(); if (!Z.suche && !Z.waehlt) listeLaden(false, true); fadenAuffrischen(); } catch {}
  }, 400); };
  es.addEventListener('mails', neu); es.addEventListener('konto', neu); es.addEventListener('gesendet', neu);
  es.addEventListener('neu', neu);
  es.addEventListener('sendefehler', e => { neu(); fehler(new Error('Senden fehlgeschlagen: ' + (JSON.parse(e.data).fehler || ''))); });
}
// Tastatur am Telefon: Die App endet über der Tastatur, damit die Leiste unten (mit der Suche) sichtbar bleibt.
function tastaturFolgen() {
  const v = window.visualViewport; if (!v) return;
  const passen = () => { const app = document.getElementById('app'); const offen = schmal() && innerHeight - v.height > 120;
    app.style.height = offen ? v.height + 'px' : ''; app.style.top = offen ? v.offsetTop + 'px' : ''; app.style.bottom = offen ? 'auto' : ''; html().classList.toggle('tastatur', offen); };
  v.addEventListener('resize', passen); v.addEventListener('scroll', passen);
}
function sichtbarMelden() {
  const melden = () => api('/api/sichtbar', { daten: { geraet, an: document.visibilityState === 'visible' } }).catch(() => {});
  document.addEventListener('visibilitychange', () => { melden(); if (document.visibilityState === 'visible') { if (es?.readyState === 2) verbindenLive(); api('/api/zaehler').then(r => { Object.assign(Z.start, r); seitenleiste(); listeLaden(false, true); }).catch(() => {}); } });
  setInterval(() => { if (document.visibilityState === 'visible') melden(); }, 30000); melden();
  // Bestehende Anmeldung für Mitteilungen mit der Gerätekennung verknüpfen (damit nur das Gerät schweigt, auf dem Post offen ist)
  try { navigator.serviceWorker?.ready.then(r => r.pushManager?.getSubscription()).then(abo => { if (abo) api('/api/push/abo', { daten: { abo: abo.toJSON(), geraet: geraet + '|' + navigator.userAgent.slice(0, 100) } }).catch(() => {}); }).catch(() => {}); } catch {}
}

// ---------- Tasten ----------
function tasten(e) {
  if (e.target.closest('input, textarea, [contenteditable], select') || document.querySelector('.blatt-hinter, .schreiben-hinter') || menueOffen()) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const m = Z.faden.find(x => x.id === Z.offen) || Z.faden[Z.faden.length - 1];
  const ids = Z.faden.map(x => x.id);
  const gehe = r => { const n = Z.offen ? naechsteMail(r) : Z.mails[0]; if (n) { location.hash = '#m/' + n.id; document.querySelector(`.zeile[data-id="${n.id}"]`)?.scrollIntoView({ block: 'nearest' }); } };
  switch (e.key) {
    case 'n': schreiben({}); break;
    case 'r': if (m) antworten(m.id, 'antwort'); break;
    case 'a': if (m) antworten(m.id, 'allen'); break;
    case 'f': if (m) antworten(m.id, 'weiter'); break;
    case 'e': if (Z.offen) aktion(ids, 'archiv'); break;
    case 'Delete': case 'Backspace': case '#': if (Z.offen) aktion(ids, 'loeschen'); break;
    case 'u': if (Z.offen) aktion(ids, 'ungelesen'); break;
    case 's': if (m) flaggeUmschalten(m); break;
    case 'j': case 'ArrowDown': gehe(1); break;
    case 'k': case 'ArrowUp': gehe(-1); break;
    case '/': document.querySelector('.suchfeld input')?.focus(); break;
    case 'Escape': if (Z.waehlt) auswahlModus(false); break;
    default: return;
  }
  e.preventDefault();
}
window.addEventListener('resize', () => { if (!schmal()) html().classList.remove('sl-offen'); });
los();

// Klickweg (17.12.2026): Einstellungen für das eigene Nutzungsprotokoll (/klickweg.js, nur wenn eingerichtet). Ansicht = Ebene (Postfächer, Liste,
// Mail) und Art des Postfachs (alle, eingang, ordner …), nie Ordner-, Absender- oder Betreff-Namen. Aus Seitenleiste,
// Liste und Lesebereich wird nie Text genommen; Menüpunkte nur als Art (Ordnernamen stehen auch in Menüs).
window.klickwegEinstellen = {
  ansicht: () => {
    if (!Z.start) return '__laden';
    const e = document.documentElement.dataset.ebene;
    if (e === 'sl') return 'postfaecher';
    if (e === 'le') return 'mail';
    const art = String(Z.box || 'alle').split(':')[0];
    const name = { o: 'ordner' }[art] || (/^[a-z]{2,20}$/.test(art) ? art : 'andere');
    return 'liste-' + name + (Z.kat && /^[a-z]{2,20}$/.test(Z.kat) ? '-' + Z.kat : '');
  },
  katalog: () => ['postfaecher', 'liste-alle', 'liste-eingang', 'liste-ordner', 'mail'],
  privat: '#sl, #liste, #le, .postfach-wahl, .ass-ansicht, .ass-eingabe, .wolke-wahl, .wolke-sichern, .regel-blatt, .regel-protokoll, .regel-zeile',
  textNur: '.knopf, .segment button, [role=tab], [role=switch]',
  suche: '.suchfeld input',
};

