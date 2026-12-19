// Post – Claude-Assistent (2.13.0): Fragen ans Postfach. Claude sucht und liest selbst, ändert aber nichts:
// Vorschläge kommen als Karten zum Abhaken, Entwürfe öffnen im Schreibfenster.
import { api, el, sym, blatt, meldung, fehler, zeitKurz } from './hilfen.js';
import { Z } from './app.js';
import { schreiben } from './schreiben.js';

let verlauf = [];   // { rolle: 'ich' | 'claude', text, karten }
const BEISPIELE = ['Was ist heute Wichtiges reingekommen?', 'Welche Mails warten noch auf meine Antwort?', 'Finde die letzte Rechnung von der Telekom', 'Räum die Newsletter der letzten Woche auf'];
const ART = { archiv: ['archiv', 'Archivieren'], loeschen: ['papierkorb', 'Löschen'], verschieben: ['ordner', 'Verschieben'], gelesen: ['haken', 'Als gelesen'], ungelesen: ['punkt', 'Als ungelesen'], markieren: ['fahne', 'Markieren'], spam: ['spam', 'Als Werbung'] };

export function assistentOeffnen(vorgabe) {
  if (!Z.start.ki?.da) return meldung('Claude ist nicht eingerichtet (Schlüssel fehlt auf dem Server)', { fehler: true });
  const log = el('div', { class: 'ass-log' });
  const feld = el('textarea', { rows: 1, placeholder: 'Frag dein Postfach …', 'aria-label': 'Frage an Claude', enterkeyhint: 'send' });
  const senden = el('button', { class: 'senden-knopf', title: 'Fragen (↩)', disabled: true }, sym('pfeilhoch', 18));
  const kosten = el('span', { class: 'ass-kosten' });
  const passen = () => { feld.style.height = 'auto'; feld.style.height = Math.min(160, feld.scrollHeight) + 'px'; senden.disabled = !feld.value.trim() || laeuft; };
  let laeuft = false;
  const kostenZeigen = () => { const k = Z.start.ki || {}; kosten.textContent = `Claude Haiku · heute ${(k.heute || 0).toFixed(3).replace('.', ',')} $ von ${k.grenze || 1} $`; };
  const b = blatt('Claude', el('div', { class: 'ass-ansicht' }, log), { breit: true, fuss: [el('div', { class: 'ass-eingabe' }, el('div', { class: 'schnell-feld' }, feld, senden), el('div', { class: 'ass-unten' }, kosten, el('span', { style: { flex: 1 } }), el('button', { class: 'taste klein', text: 'Neues Gespräch', onclick: () => { verlauf = []; zeigen(); feld.focus(); } })))] });
  b.koerper.closest('.blatt')?.classList.add('ass-blatt');
  function zeigen() {
    log.replaceChildren(...(verlauf.length ? verlauf.map(eintrag) : [el('div', { class: 'ass-start' }, el('span', { class: 'sym-kachel k-lila', style: { width: '52px', height: '52px' } }, sym('funken', 28)),
      el('h3', { text: 'Frag dein Postfach' }), el('p', { text: 'Claude sucht und liest deine Mails, fasst zusammen, schlägt Aufräumen vor und entwirft Antworten. Verschoben, gelöscht oder gesendet wird nur, was du selbst bestätigst.' }),
      el('div', { class: 'ass-beispiele' }, BEISPIELE.map(t => el('button', { class: 'taste klein', text: t, onclick: () => { feld.value = t; fragen(); } }))))]));
    log.scrollTop = log.scrollHeight; kostenZeigen();
  }
  function eintrag(v) {
    if (v.rolle === 'ich') return el('div', { class: 'ass-ich' }, el('div', { text: v.text }));
    if (v.laedt) return el('div', { class: 'ass-claude' }, el('span', { class: 'laden-punkt klein' }), el('small', { text: 'Claude sucht …' }));
    return el('div', { class: 'ass-claude' + (v.fehler ? ' fehler' : '') }, v.text ? el('div', { class: 'ass-text', text: v.text }) : null, ...(v.karten || []).map(karte));
  }
  function karte(k) {
    if (k.art === 'mails') return el('div', { class: 'ass-karte' }, el('div', { class: 'ass-karte-titel' }, sym('eingang', 14), k.titel), ...k.mails.map(mailZeile));
    if (k.art === 'entwurf') return el('div', { class: 'ass-karte' }, el('div', { class: 'ass-karte-titel' }, sym('neu', 14), 'Entwurf'),
      k.an.length ? el('div', { class: 'unter', text: 'An: ' + k.an.join(', ') }) : null, el('div', { class: 'unter' }, el('b', { text: k.betreff })),
      el('div', { class: 'ass-entwurf', text: k.text }),
      el('div', { class: 'reihe', style: { justifyContent: 'flex-end' } }, el('button', { class: 'taste klein primaer', onclick: async () => {
        try { if (k.antwortAuf) { const mail = await api('/api/mail/' + k.antwortAuf); schreiben({ art: 'antwort', mail, text: k.text }); } else schreiben({ daten: { konto: k.konto || undefined, an: k.an.map(a => ({ name: '', address: a })), betreff: k.betreff, html: k.text.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])).replace(/\n/g, '<br>') } }); }
        catch (e) { fehler(e); }
      } }, sym('neu', 13), 'Im Schreibfenster öffnen')));
    if (k.art === 'aktionen') return el('div', { class: 'ass-karte' }, el('div', { class: 'ass-karte-titel' }, sym('funken', 14), 'Vorschläge – nichts passiert ohne dich'), ...k.vorschlaege.map(vorschlag));
    return null;
  }
  function mailZeile(m) {
    return el('button', { class: 'ass-mail' + (m.gelesen ? '' : ' ungelesen'), onclick: () => { b.zu(); location.hash = '#m/' + m.id; } },
      el('b', { text: m.von_name || m.von }), el('span', { text: m.betreff || '(Kein Betreff)' }), el('small', { text: zeitKurz(m.datum) }));
  }
  function vorschlag(v) {
    const [symbol, wort] = ART[v.art] || ['funken', v.art]; const gewaehlt = new Set(v.mails.map(m => m.id));
    const knopf = el('button', { class: 'taste klein ' + (v.art === 'loeschen' ? 'gefahr' : 'primaer') });
    const text = () => { knopf.textContent = `${gewaehlt.size} ${v.art === 'verschieben' ? 'nach „' + v.zielName + '“' : wort.toLowerCase()}`; knopf.disabled = !gewaehlt.size; };
    const tun = el('div', { class: 'reihe', style: { justifyContent: 'flex-end', gap: '6px' } }, knopf);
    knopf.onclick = async () => {
      knopf.disabled = true;
      try {
        const art = v.art === 'archiv' ? 'archiv' : v.art; const ids = [...gewaehlt];
        const r = await api('/api/aktion', { daten: { ids, art, ...(v.ziel ? { ziel: v.ziel } : {}) } });
        if (r.zaehler) Z.start.zaehler = r.zaehler;
        tun.replaceChildren(el('span', { class: 'auf-ok' }, sym('haken', 14), 'Erledigt'), r.rueck ? el('button', { class: 'taste klein', text: 'Rückgängig', onclick: async e => { e.target.disabled = true; try { await api('/api/aktion/zurueck', { daten: { marke: r.rueck } }); tun.replaceChildren(el('span', { class: 'auf-ok', text: 'Zurückgeholt' })); } catch (x) { fehler(x); } } }) : null);
        v.erledigt = true;
      } catch (e) { fehler(e); knopf.disabled = false; }
    };
    text();
    return el('div', { class: 'ass-vorschlag' + (v.erledigt ? ' fertig' : '') },
      el('div', { class: 'reihe', style: { justifyContent: 'flex-start', gap: '8px' } }, el('span', { class: 'sym-kachel k-' + (v.art === 'loeschen' ? 'rot' : 'blau'), style: { width: '26px', height: '26px' } }, sym(symbol, 15)), el('b', { text: wort + (v.zielName ? ' → ' + v.zielName : '') })),
      v.grund ? el('div', { class: 'unter', text: v.grund }) : null,
      ...v.mails.map(m => { const h = el('input', { type: 'checkbox', checked: true, onchange: () => { h.checked ? gewaehlt.add(m.id) : gewaehlt.delete(m.id); text(); } }); return el('label', { class: 'ass-wahl' }, h, el('span', { text: `${m.von_name || m.von}: ${m.betreff || '(Kein Betreff)'}` }), el('small', { text: zeitKurz(m.datum) })); }),
      v.erledigt ? el('span', { class: 'auf-ok', text: 'Erledigt' }) : tun);
  }
  async function fragen() {
    const t = feld.value.trim(); if (!t || laeuft) return;
    laeuft = true; feld.value = ''; passen();
    verlauf.push({ rolle: 'ich', text: t }); const platz = { rolle: 'claude', laedt: true }; verlauf.push(platz); zeigen();
    try {
      const r = await api('/api/ki/assistent', { daten: { verlauf: verlauf.filter(v => !v.laedt && !v.fehler).map(v => ({ rolle: v.rolle, text: v.text + (v.karten?.length ? '\n' + kartenText(v.karten) : '') })) } });
      Object.assign(platz, { laedt: false, text: r.text, karten: r.karten }); if (r.ki) Z.start.ki = r.ki;
    } catch (e) { Object.assign(platz, { laedt: false, fehler: true, text: e.message }); }
    laeuft = false; zeigen(); passen(); feld.focus();
  }
  // Damit Claude in Folgefragen weiß, was es gezeigt hat (nur ids und Titel, keine Inhalte)
  const kartenText = k => k.map(x => x.art === 'mails' ? `[gezeigt: ${x.titel}: ids ${x.mails.map(m => m.id).join(', ')}]` : x.art === 'aktionen' ? `[vorgeschlagen: ${x.vorschlaege.map(v => v.art + ' ' + v.mails.map(m => m.id).join(',') + (v.erledigt ? ' (erledigt)' : ' (offen)')).join('; ')}]` : `[Entwurf: ${x.betreff}]`).join('\n');
  feld.addEventListener('input', passen);
  feld.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); fragen(); } });
  senden.onclick = fragen;
  zeigen();
  if (vorgabe) { feld.value = vorgabe; passen(); }
  setTimeout(() => feld.focus(), 120);
}
