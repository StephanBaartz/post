// Post – Regeln (2.13.0): laufen auf dem Server bei neuen Eingangsmails, vor der Mitteilung.
// Verwaltung in den Einstellungen, Anlegen auch aus einer Mail (Rechtsklick / ⋯ → „Regel aus dieser Mail …“).
import { api, el, sym, blatt, fragen, meldung, fehler, zeitKurz } from './hilfen.js';
import { Z } from './app.js';

const FELD = [['von', 'Absender'], ['betreff', 'Betreff'], ['an', 'Empfänger'], ['anhang', 'Anhang']];
const OP = [['enthaelt', 'enthält'], ['ist', 'ist genau'], ['beginnt', 'beginnt mit'], ['endet', 'endet mit'], ['nicht', 'enthält nicht']];
const kontoName = id => { const k = Z.start.konten.find(x => x.id === id); return k ? (k.bezeichnung || k.adresse) : ''; };
const ordnerName = id => Z.start.ordner.find(o => o.id === id)?.name || '?';

export function regelText(r) {
  const b = r.bedingungen.map(c => c.feld === 'anhang' ? (c.op === 'nicht' ? 'ohne Anhang' : 'mit Anhang') : `${FELD.find(f => f[0] === c.feld)[1]} ${OP.find(o => o[0] === c.op)[1]} „${c.wert}“`);
  if (r.ki) b.push(`Claude: „${r.ki}“`);
  const a = r.aktionen, t = [];
  if (a.gelesen) t.push('gelesen'); if (a.markieren) t.push('markieren'); if (a.vip) t.push('VIP'); if (a.stumm) t.push('stumm');
  if (a.ablage === 'archiv') t.push('archivieren'); if (a.ablage === 'loeschen') t.push('löschen'); if (a.ablage === 'verschieben') t.push('→ ' + ordnerName(a.ziel));
  return `Wenn ${b.join(r.alle ? ' und ' : ' oder ')} → ${t.join(', ')}${r.konto ? ' · nur ' + kontoName(r.konto) : ''}`;
}

// Liste in den Einstellungen
export async function regelnBereich(inhalt) {
  inhalt.replaceChildren(el('div', { class: 'laden-punkt' }));
  let d; try { d = await api('/api/regeln'); } catch (e) { inhalt.replaceChildren(el('div', { class: 'hinweis-box fehler', text: e.message })); return; }
  const neu = () => regelBearbeiten({}, () => regelnBereich(inhalt));
  const zeile = (r, i) => {
    const an = el('input', { type: 'checkbox', checked: r.aktiv ? true : null, onchange: async () => { try { await api(`/api/regeln/${r.id}/aktiv`, { daten: { aktiv: an.checked } }); } catch (e) { fehler(e); } } });
    const hoch = el('button', { class: 'knopf grau', title: 'Nach oben', disabled: i === 0 ? true : null, onclick: async () => { const ids = d.regeln.map(x => x.id); [ids[i - 1], ids[i]] = [ids[i], ids[i - 1]]; await api('/api/regeln/reihe', { daten: { ids } }).catch(fehler); regelnBereich(inhalt); } }, sym('hoch', 16));
    return el('div', { class: 'einst regel-zeile' },
      el('div', { style: { minWidth: 0, cursor: 'pointer' }, onclick: () => regelBearbeiten(r, () => regelnBereich(inhalt)) },
        el('div', { class: 'titel', text: r.name || 'Regel ' + (i + 1) }), el('div', { class: 'unter', text: regelText(r) }),
        el('div', { class: 'unter klein', text: r.treffer ? `${r.treffer}× angewendet, zuletzt ${zeitKurz(r.zuletzt)}` : 'Noch nicht angewendet' })),
      el('div', { class: 'reihe', style: { flex: 'none', gap: '4px' } }, hoch, el('label', { class: 'schalter', title: r.aktiv ? 'Aus' : 'An' }, an, el('span'))));
  };
  inhalt.replaceChildren(
    el('p', { class: 'anhang-groesse', style: { lineHeight: '1.5', margin: '0 0 10px' }, text: 'Regeln laufen auf dem Server bei jeder neuen Mail im Eingang, auch wenn Post nirgends offen ist – vor der Mitteilung. Eine Regel aus einer Mail legst du per Rechtsklick (am iPhone: lange drücken oder ⋯) an.' }),
    ...d.regeln.map(zeile),
    el('button', { class: 'taste primaer', style: { marginTop: '8px' }, onclick: neu }, sym('plus', 16), 'Regel anlegen'),
    d.protokoll.length ? el('div', { class: 'einst-gruppe', text: 'Zuletzt angewendet' }) : null,
    d.protokoll.length ? el('div', { class: 'regel-protokoll' }, d.protokoll.slice(0, 25).map(p => el('div', { class: 'unter' }, el('b', { text: zeitKurz(p.zeit) + ' ' }), `${p.von} · ${p.betreff || '(ohne Betreff)'} → ${p.aktionen}`))) : null);
}

// Aus einer Mail: Absender (oder Betreff) als Vorschlag
export function regelAusMail(m) {
  const domain = (m.von || '').split('@')[1] || '';
  regelBearbeiten({ name: m.von_name || m.von, bedingungen: [{ feld: 'von', op: 'enthaelt', wert: m.von }], aktionen: {}, konto: null, vorschlaege: { domain, betreff: m.betreff } });
}

export function regelBearbeiten(r, danach) {
  const kopie = { name: r.name || '', aktiv: r.aktiv !== false, konto: r.konto || null, alle: r.alle !== false, bedingungen: (r.bedingungen || []).map(c => ({ ...c })), ki: r.ki || '', aktionen: { ...(r.aktionen || {}) } };
  if (!kopie.bedingungen.length && !kopie.ki) kopie.bedingungen.push({ feld: 'von', op: 'enthaelt', wert: '' });
  const echte = Z.start.konten.filter(k => k.anbieter !== 'wegwerf');
  const name = el('input', { class: 'eingabe', value: kopie.name, placeholder: 'Name, z. B. „Rechnungen von Telekom“' });
  const konto = el('select', { class: 'eingabe' }, el('option', { value: '', text: 'Alle Konten' }), echte.map(k => el('option', { value: k.id, text: k.bezeichnung || k.adresse, selected: kopie.konto === k.id ? true : null })));
  const alle = el('select', { class: 'eingabe', style: { maxWidth: '230px' } }, el('option', { value: '1', text: 'alle Bedingungen zutreffen', selected: kopie.alle ? true : null }), el('option', { value: '0', text: 'eine Bedingung zutrifft', selected: kopie.alle ? null : true }));
  const bedBox = el('div');
  const bedZeigen = () => bedBox.replaceChildren(...kopie.bedingungen.map((c, i) => {
    const wert = el('input', { class: 'eingabe', value: c.wert || '', placeholder: c.feld === 'von' ? 'name@firma.de oder @firma.de' : 'Text', hidden: c.feld === 'anhang', oninput: e => { c.wert = e.target.value; vorschauSpaeter(); } });
    const op = el('select', { class: 'eingabe', onchange: e => { c.op = e.target.value; vorschauSpaeter(); } }, (c.feld === 'anhang' ? [['enthaelt', 'vorhanden'], ['nicht', 'nicht vorhanden']] : OP).map(([v, t]) => el('option', { value: v, text: t, selected: c.op === v ? true : null })));
    const feld = el('select', { class: 'eingabe', onchange: e => { c.feld = e.target.value; if (c.feld === 'anhang') c.op = 'enthaelt'; bedZeigen(); vorschauSpaeter(); } }, FELD.map(([v, t]) => el('option', { value: v, text: t, selected: c.feld === v ? true : null })));
    return el('div', { class: 'regel-bed' }, feld, op, wert, el('button', { class: 'knopf grau', title: 'Entfernen', onclick: () => { kopie.bedingungen.splice(i, 1); bedZeigen(); vorschauSpaeter(); } }, sym('x', 16)));
  }), el('div', { class: 'reihe', style: { justifyContent: 'flex-start', gap: '6px', flexWrap: 'wrap' } },
    el('button', { class: 'taste klein', style: { flex: 'none' }, onclick: () => { kopie.bedingungen.push({ feld: 'betreff', op: 'enthaelt', wert: '' }); bedZeigen(); } }, sym('plus', 14), 'Bedingung'),
    r.vorschlaege?.domain ? el('button', { class: 'taste klein', style: { flex: 'none' }, onclick: () => { const c = kopie.bedingungen.find(x => x.feld === 'von'); if (c) { c.op = 'endet'; c.wert = '@' + r.vorschlaege.domain; } bedZeigen(); vorschauSpaeter(); } }, 'Ganze Domain @' + r.vorschlaege.domain) : null,
    r.vorschlaege?.betreff ? el('button', { class: 'taste klein', style: { flex: 'none' }, onclick: () => { kopie.bedingungen.push({ feld: 'betreff', op: 'enthaelt', wert: r.vorschlaege.betreff.replace(/^(re|aw|wg|fwd?):\s*/i, '').slice(0, 60) }); bedZeigen(); vorschauSpaeter(); } }, 'Betreff dazu') : null));
  bedZeigen();
  const kiDa = Z.start.ki?.da;
  const ki = el('textarea', { class: 'eingabe', rows: 2, placeholder: kiDa ? 'Optional, z. B. „Rechnungen und Zahlungsbestätigungen“ oder „Werbung, die mich nicht persönlich anspricht“' : 'Claude ist nicht eingerichtet', disabled: kiDa ? null : true, oninput: e => { kopie.ki = e.target.value; } });
  ki.value = kopie.ki;
  const a = kopie.aktionen;
  const haken = (k, t) => { const i = el('input', { type: 'checkbox', checked: a[k] ? true : null, onchange: () => { a[k] = i.checked; } }); return el('label', { class: 'regel-haken' }, i, t); };
  const ordnerWahl = el('select', { class: 'eingabe', style: { maxWidth: '260px' } });
  const ordnerFuellen = () => { const k = +konto.value; ordnerWahl.replaceChildren(...echte.filter(x => !k || x.id === k).flatMap(x => Z.start.ordner.filter(o => o.konto === x.id && o.auswaehlbar !== 0 && !['inbox', 'drafts', 'sent', 'all', 'flagged', 'important'].includes(o.rolle)).map(o => el('option', { value: o.id, text: (echte.length > 1 && !k ? (x.bezeichnung || x.adresse) + ' › ' : '') + o.name, selected: a.ziel === o.id ? true : null })))); };
  konto.onchange = () => { ordnerFuellen(); vorschauSpaeter(); };
  alle.onchange = vorschauSpaeter;
  ordnerFuellen();
  const ablage = el('div', { class: 'regel-ablage' }, ...[['', 'Im Eingang lassen'], ['archiv', 'Archivieren'], ['verschieben', 'Verschieben nach'], ['loeschen', 'Löschen (Papierkorb)']].map(([v, t]) =>
    el('label', { class: 'regel-haken' }, el('input', { type: 'radio', name: 'regel-ablage', value: v, checked: (a.ablage || '') === v ? true : null, onchange: () => { a.ablage = v; ordnerWahl.disabled = v !== 'verschieben'; } }), t, v === 'verschieben' ? ordnerWahl : null)));
  ordnerWahl.disabled = a.ablage !== 'verschieben';
  const vorschau = el('div', { class: 'regel-vorschau' });
  let vt = null;
  function vorschauSpaeter() { clearTimeout(vt); vt = setTimeout(vorschauHolen, 500); }
  async function vorschauHolen() {
    const daten = sammeln();
    if (!daten.bedingungen.some(c => c.feld === 'anhang' || c.wert.trim()) && !daten.ki) { vorschau.replaceChildren(); return; }
    try {
      const v = await api('/api/regeln/vorschau', { daten });
      vorschau.replaceChildren(el('div', { class: 'unter' }, `Passt auf ${v.anzahl} der letzten ${v.aus} Mails im Eingang`, v.kiOffen ? ' (vor der Claude-Prüfung)' : ''),
        ...v.mails.slice(0, 6).map(m => el('div', { class: 'unter klein' }, el('b', { text: (m.von_name || m.von) + ': ' }), m.betreff || '(ohne Betreff)')));
    } catch (e) { vorschau.replaceChildren(el('div', { class: 'unter', text: e.message })); }
  }
  function sammeln() {
    if (a.ablage === 'verschieben') a.ziel = +ordnerWahl.value || 0;
    return { id: r.id, name: name.value, konto: +konto.value || null, alle: alle.value === '1', aktiv: kopie.aktiv, bedingungen: kopie.bedingungen, ki: ki.value.trim(), aktionen: a };
  }
  const fehlerBox = el('div');
  const b = blatt(r.id ? 'Regel bearbeiten' : 'Neue Regel', el('div', { class: 'regel-blatt' },
    el('div', { class: 'frage' }, el('label', { text: 'Name' }), name),
    el('div', { class: 'frage' }, el('label', { text: 'Gilt für' }), konto),
    el('div', { class: 'frage' }, el('label', {}, 'Wenn ', alle), bedBox),
    el('div', { class: 'frage' }, el('label', {}, sym('funken', 13), ' Und Claude bestätigt (Klartext, optional)'), ki,
      el('div', { class: 'klein', text: 'Claude Haiku entscheidet bei jeder neuen Mail, die die Bedingungen oben erfüllt. Zählt zur Tagesgrenze der KI-Hilfe; ist sie erreicht, greift die Regel nicht.' })),
    el('div', { class: 'frage' }, el('label', { text: 'Dann' }), el('div', { class: 'regel-aktionen' }, haken('gelesen', 'Als gelesen markieren'), haken('markieren', 'Markieren (Fahne)'), haken('vip', 'Absender als VIP'), haken('stumm', 'Unterhaltung stummschalten')), ablage),
    vorschau, fehlerBox), {
    breit: true,
    fuss: [r.id ? el('button', { class: 'taste gefahr', text: 'Löschen', onclick: async () => { if (!await fragen('Regel löschen?', 'Die Regel wird entfernt. Schon verschobene Mails bleiben, wo sie sind.', { ja: 'Löschen', gefahr: true })) return; await api('/api/regeln/' + r.id, { methode: 'DELETE' }).catch(fehler); b.zu(); danach?.(); } }) : null,
      r.id ? el('button', { class: 'taste', text: 'Auf Eingang anwenden', onclick: async e => { if (!await fragen('Jetzt auf den Eingang anwenden?', 'Die Regel läuft einmal über die letzten 400 Mails im Eingang. Verschieben/Löschen lässt sich danach nur von Hand zurückholen.', { ja: 'Anwenden' })) return; e.target.disabled = true; try { const x = await api(`/api/regeln/${r.id}/anwenden`, { daten: {} }); Z.start.zaehler = x.zaehler; meldung(`${x.n} Mails bearbeitet`); } catch (y) { fehler(y); } e.target.disabled = false; } }) : null,
      el('button', { class: 'taste primaer', text: 'Sichern', onclick: async () => { fehlerBox.replaceChildren(); try { await api('/api/regeln', { daten: sammeln() }); meldung('Regel gesichert – gilt ab der nächsten neuen Mail'); b.zu(); danach?.(); } catch (e) { fehlerBox.replaceChildren(el('div', { class: 'hinweis-box fehler', text: e.message })); } } })] });
  vorschauSpaeter();
}
