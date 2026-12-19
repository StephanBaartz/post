// Post – Ergänzungen 2.13.0: Phishing-Hinweise, Einladungen (.ics), Absenderbilder, Spaltenbreiten, Offline-Ausgang.
import { api, el, sym, meldung, fehler, fragen } from './hilfen.js';
import { Z } from './app.js';

// ---------- Phishing ----------
export function grunddomain(h) {
  const t = String(h || '').toLowerCase().replace(/\.$/, '').split('.').filter(Boolean);
  if (t.length <= 2) return t.join('.');
  return (t[t.length - 1].length === 2 && ['co', 'com', 'org', 'net', 'gov', 'ac', 'or', 'ne', 'edu'].includes(t[t.length - 2])) ? t.slice(-3).join('.') : t.slice(-2).join('.');
}
export function warnKarte(d, neu) {
  const w = d.sicherheit?.warnungen || []; if (!w.length) return null;
  const dom = '@' + grunddomain(d.von.split('@')[1] || '');
  const vertrauen = async muster => { try { await api('/api/vertraut', { daten: { muster } }); meldung(`${muster} gilt jetzt als vertraut`); neu?.(); } catch (e) { fehler(e); } };
  return el('div', { class: 'phish' }, el('div', { class: 'phish-kopf' }, sym('schild', 17), el('b', { text: 'Vorsicht – das könnte Phishing sein' })),
    el('ul', {}, w.map(t => el('li', { text: t }))),
    el('div', { class: 'phish-knoepfe' }, el('span', { class: 'klein', text: 'Keine Zugangsdaten eingeben und nichts bezahlen, ohne es auf anderem Weg zu prüfen.' }), el('span', { style: { flex: 1 } }),
      el('button', { class: 'taste klein', text: 'Absender vertrauen', onclick: () => vertrauen(d.von) }),
      el('button', { class: 'taste klein', text: 'Domain ' + dom + ' vertrauen', onclick: async () => { if (await fragen('Ganze Domain vertrauen?', `Mails von allen Adressen bei ${dom.slice(1)} bekommen keine Warnungen mehr.`, { ja: 'Vertrauen' })) vertrauen(dom); } })));
}
// Links in der Mail: sichtbarer Text ist eine Adresse, das Ziel eine andere Domain → roter Rahmen + Ziel als Hinweis
export function linksPruefen(doc) {
  let n = 0;
  for (const a of doc.querySelectorAll('a[href]')) {
    let ziel; try { ziel = new URL(a.getAttribute('href')); } catch { continue; }
    if (!/^https?:$/.test(ziel.protocol)) continue;
    const t = /(?:https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?:[\/:?#]|\s*$)/i.exec((a.textContent || '').trim());
    if (!t || /@/.test(a.textContent)) continue;
    if (grunddomain(t[1]) === grunddomain(ziel.hostname)) continue;
    a.style.setProperty('outline', '2px solid #ff3b30', 'important'); a.style.setProperty('outline-offset', '1px'); a.style.setProperty('border-radius', '3px');
    a.title = 'Vorsicht: führt zu ' + ziel.hostname; n++;
  }
  return n;
}

// ---------- Einladungen (.ics) ----------
// Server liefert d.einladung = { titel, beginn, ende, ganztags, ort, veranstalter, methode, uid, teil }
export function einladungKarte(d, schreiben) {
  const e = d.einladung; if (!e) return null;
  const zeit = (() => {
    const b = new Date(e.beginn), en = e.ende ? new Date(e.ende) : null;
    const tag = b.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    if (e.ganztags) return tag + ' (ganztägig)';
    return `${tag}, ${b.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}${en ? '–' + en.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : ''} Uhr`;
  })();
  const antwort = async status => {
    try { const r = await api(`/api/einladung/${d.id}/antwort`, { daten: { status } }); schreiben({ art: 'antwort', mail: { ...d, von: r.an.adresse, von_name: r.an.name, antwort_an: r.an.adresse }, text: r.text, anhaenge: [r.anhang] }); meldung('Antwort liegt im Schreibfenster – erst beim Senden geht sie raus', { dauer: 4000 }); }
    catch (x) { fehler(x); }
  };
  const abgesagt = e.methode === 'CANCEL';
  return el('div', { class: 'einladung' + (abgesagt ? ' abgesagt' : '') },
    el('div', { class: 'einl-datum' }, el('small', { text: new Date(e.beginn).toLocaleDateString('de-DE', { month: 'short' }) }), el('b', { text: new Date(e.beginn).getDate() })),
    el('div', { class: 'einl-text' }, el('b', { text: (abgesagt ? 'Abgesagt: ' : '') + (e.titel || 'Termin') }), el('div', { class: 'unter', text: zeit }), e.ort ? el('div', { class: 'unter', text: e.ort }) : null,
      e.veranstalter ? el('div', { class: 'unter klein', text: 'Von ' + (e.veranstalter.name || e.veranstalter.adresse) }) : null),
    e.methode === 'REQUEST' && e.veranstalter?.adresse ? el('div', { class: 'einl-knoepfe' },
      el('button', { class: 'taste klein primaer', text: 'Zusagen', onclick: () => antwort('ACCEPTED') }),
      el('button', { class: 'taste klein', text: 'Vielleicht', onclick: () => antwort('TENTATIVE') }),
      el('button', { class: 'taste klein', text: 'Absagen', onclick: () => antwort('DECLINED') })) : null);
}

// ---------- Absenderbilder ----------
const bildFehlt = new Set();
export function absenderBild(knoten, adresse) {
  if (!adresse || Z.start?.einstellungen?.absenderbilder === false || bildFehlt.has(adresse)) return knoten;
  const i = new Image(); i.alt = ''; i.className = 'avatar-bild'; i.decoding = 'async'; i.loading = 'lazy';
  i.onload = () => { if (i.naturalWidth > 2) knoten.classList.add('mit-bild'); else { bildFehlt.add(adresse); i.remove(); } };
  i.onerror = () => { bildFehlt.add(adresse); i.remove(); };
  i.src = '/api/absenderbild?a=' + encodeURIComponent(adresse);
  knoten.append(i);
  return knoten;
}

// ---------- Spaltenbreiten (Rechner) ----------
const SPALTEN = 'post.spalten';
export function spaltenZiehbar() {
  if (innerWidth <= 700 || matchMedia('(pointer: coarse)').matches && innerWidth < 1000) return;
  const app = document.getElementById('app'); if (!app || app.querySelector('.spalten-griff')) return;
  const setzen = w => { for (const [k, v] of Object.entries(w)) if (v) document.documentElement.style.setProperty('--' + k + '-breite', v + 'px'); else document.documentElement.style.removeProperty('--' + k + '-breite'); };
  let w = {}; try { w = JSON.parse(localStorage.getItem(SPALTEN) || '{}'); } catch {}
  setzen(w);
  for (const [id, k, min, max] of [['sl', 'sl', 200, 480], ['li', 'li', 280, 760]]) {
    const sp = document.getElementById(id); if (!sp) continue;
    const g = el('div', { class: 'spalten-griff', title: 'Ziehen ändert die Breite, Doppelklick setzt zurück', 'data-fuer': id });
    sp.append(g);
    g.addEventListener('dblclick', () => { delete w[k]; setzen({ [k]: 0 }); try { localStorage.setItem(SPALTEN, JSON.stringify(w)); } catch {} });
    g.addEventListener('pointerdown', e => {
      e.preventDefault(); g.setPointerCapture(e.pointerId); document.documentElement.classList.add('zieht-spalte');
      const x0 = e.clientX, b0 = sp.getBoundingClientRect().width;
      const bewegen = ev => { const le = document.getElementById('le')?.getBoundingClientRect().width || 999; const neu = Math.round(Math.min(max, Math.max(min, b0 + ev.clientX - x0))); if (le - (neu - b0) < 380 && neu > b0) return; w[k] = neu; setzen({ [k]: neu }); };
      const ende = () => { g.removeEventListener('pointermove', bewegen); document.documentElement.classList.remove('zieht-spalte'); try { localStorage.setItem(SPALTEN, JSON.stringify(w)); } catch {} };
      g.addEventListener('pointermove', bewegen); g.addEventListener('pointerup', ende, { once: true }); g.addEventListener('pointercancel', ende, { once: true });
    });
  }
}

// ---------- Offline-Ausgang ----------
// Ohne Netz geschriebene Mails liegen im Gerät (localStorage) und gehen raus, sobald wieder Netz da ist.
const OFF = 'post.offline';
export const offlineListe = () => { try { return JSON.parse(localStorage.getItem(OFF) || '[]'); } catch { return []; } };
const offlineSchreiben = l => { try { localStorage.setItem(OFF, JSON.stringify(l)); } catch { meldung('Kein Platz im Gerätespeicher für den Offline-Ausgang', { fehler: true }); } };
export const istNetzfehler = e => !e?.code && (e instanceof TypeError || /fetch|network|netz|load failed/i.test(e?.message || ''));
export function offlineAblegen(daten, wann) {
  const l = offlineListe(); l.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), daten, wann: wann || 0, zeit: Date.now() }); offlineSchreiben(l);
  meldung('Kein Netz – die Mail wartet auf dem Gerät und geht raus, sobald du wieder online bist', { dauer: 5000 });
  offlineAnzeigen();
}
export function offlineVerwerfen(id) { offlineSchreiben(offlineListe().filter(x => x.id !== id)); offlineAnzeigen(); }
let sendetGerade = false;
export async function offlineSenden() {
  if (sendetGerade || !navigator.onLine) return; const l = offlineListe(); if (!l.length) return;
  sendetGerade = true; let n = 0;
  try {
    for (const x of l) {
      try { const r = await api('/api/senden', { daten: { daten: x.daten, wann: x.wann || undefined } }); Z.start.ausgang = r.ausgang; offlineSchreiben(offlineListe().filter(y => y.id !== x.id)); n++; }
      catch (e) { if (istNetzfehler(e)) break; x.fehler = e.message; offlineSchreiben(offlineListe().map(y => y.id === x.id ? x : y)); }
    }
  } finally { sendetGerade = false; offlineAnzeigen(); }
  if (n) meldung(`Wieder online: ${n} ${n === 1 ? 'Mail' : 'Mails'} aus dem Offline-Ausgang ${n === 1 ? 'wird' : 'werden'} gesendet`, { dauer: 4500 });
}
export let offlineAnzeigen = () => {};
export function offlineAnzeigeSetzen(fn) { offlineAnzeigen = fn; }
addEventListener('online', () => setTimeout(offlineSenden, 800));
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') setTimeout(offlineSenden, 1500); });
