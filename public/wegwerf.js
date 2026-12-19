// Müllmail schnell (18.12.2026): neue Wegwerf-Adresse mit „Wofür?“, Verwalten aller Adressen, Codes und Links in Mails.
// Die Adressen sind eigene Postfächer bei mail.tm (Ausweich mail.gw), ohne Verbindung zu echten Konten. Nur Empfang.
import { api, el, sym, blatt, fragen, meldung, fehler } from './hilfen.js';
import { Z, neuLaden } from './app.js';

const HINWEIS = 'Eigene Postfächer bei mail.tm, ohne Verbindung zu dir. Sie können nur empfangen, nicht senden. Manche Seiten (Banken, große Shops) sperren solche Adressen, und der Dienst kann lange ungenutzte Postfächer löschen. Wichtige Konten also nicht daran hängen.';

export async function kopieren(text, was = 'Adresse') {
  try { await navigator.clipboard.writeText(text); meldung(`${was} kopiert`); }
  catch { meldung(text, { dauer: 9000 }); }
}

const datum = t => (t ? new Date(t).toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric', year: 'numeric' }) : '');

// Ergebnis-Karte: Adresse + Passwort zum Kopieren, Web-Login beim Dienst
function zugangKarte(z) {
  let offen = false;
  const pw = el('code', { class: 'ww-pw', text: '•'.repeat(14) });
  return el('div', { class: 'ww-zugang' },
    el('button', { class: 'ww-adresse', title: 'Antippen zum Kopieren', text: z.adresse, onclick: () => kopieren(z.adresse) }),
    el('div', { class: 'ww-pw-zeile' }, el('span', { class: 'ww-leise', text: 'Passwort' }), pw,
      el('button', { class: 'knopf grau', title: 'Passwort zeigen', 'aria-label': 'Passwort zeigen', onclick: () => { offen = !offen; pw.textContent = offen ? z.passwort : '•'.repeat(14); } }, sym('auge', 16)),
      el('button', { class: 'knopf grau', title: 'Passwort kopieren', 'aria-label': 'Passwort kopieren', onclick: () => kopieren(z.passwort, 'Passwort') }, sym('kopieren', 16))),
    el('div', { class: 'ww-knoepfe' },
      el('button', { class: 'taste primaer', onclick: () => kopieren(z.adresse) }, sym('kopieren', 14), 'Adresse kopieren'),
      navigator.share ? el('button', { class: 'taste', onclick: () => navigator.share({ text: `${z.adresse}\nPasswort: ${z.passwort}` }).catch(() => {}) }, sym('teilen', 14), 'Teilen') : null,
      el('a', { class: 'taste', href: z.web, target: '_blank', rel: 'noopener noreferrer' }, sym('link', 14), 'Web-Login')));
}

// „Neue Adresse“: ein Feld „Wofür?“, auf Wunsch Name und Endung, dann Adresse + Passwort
export function neueAdresse() {
  const notiz = el('input', { class: 'eingabe gross', placeholder: 'Wofür? z. B. Amazon (optional)', maxlength: 80, autocomplete: 'off', enterkeyhint: 'go' });
  const name = el('input', { class: 'eingabe', placeholder: 'Name (leer = zufällig)', maxlength: 40, autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', autocomplete: 'off' });
  const endung = el('select', { class: 'eingabe', 'aria-label': 'Endung' });
  const extra = el('div', { class: 'ww-extra', hidden: true }, name, endung);
  const mehr = el('button', { class: 'taste klein', onclick: () => { extra.hidden = !extra.hidden; mehr.textContent = extra.hidden ? 'Name & Endung wählen' : 'Zufällig lassen'; if (!extra.hidden) name.focus(); } }, 'Name & Endung wählen');
  const box = el('div');
  const los = el('button', { class: 'taste primaer breit ww-los' }, sym('plus', 16), 'Neue Adresse erzeugen');
  const inhalt = el('div', { class: 'ww-neu' }, el('p', { class: 'ww-leise', text: 'Ein eigenes Postfach nur für diesen Zweck. Mails daran erscheinen hier wie alle anderen.' }), notiz, el('div', { class: 'ww-reihe' }, mehr), extra, box, los,
    el('p', { class: 'ww-hinweis', text: HINWEIS }));
  const b = blatt('Neue Adresse', inhalt, { beimSchliessen: () => neuLaden() });
  api('/api/wegwerf').then(r => endung.replaceChildren(...r.endungen.map(d => el('option', { value: d, text: '@' + d })))).catch(() => {});
  setTimeout(() => notiz.focus(), 250);
  const erzeugen = async () => {
    if (los.disabled) return;
    los.disabled = true; los.lastChild.textContent = 'Wird angelegt …'; box.replaceChildren();
    try {
      const r = await api('/api/wegwerf', { daten: { notiz: notiz.value.trim(), name: extra.hidden ? '' : name.value.trim(), domain: extra.hidden ? '' : endung.value } });
      b.titel(notiz.value.trim() ? `Adresse für ${notiz.value.trim()}` : 'Adresse ist bereit');
      inhalt.replaceChildren(el('div', { class: 'ass-erfolg' }, el('div', { class: 'ass-haken' }, sym('haken', 36))), zugangKarte(r),
        el('p', { class: 'ww-leise', text: 'Die Adresse ist schon kopiert. Eingehende Mails erscheinen von selbst, links unter „Müllmail“ und in „Alle Eingänge“.' }),
        el('button', { class: 'taste breit', text: 'Fertig', onclick: () => b.zu() }));
      kopieren(r.adresse);
    } catch (x) { box.replaceChildren(el('div', { class: 'hinweis-box fehler', text: x.message })); los.disabled = false; los.lastChild.textContent = 'Neue Adresse erzeugen'; }
  };
  los.onclick = erzeugen;
  notiz.onkeydown = name.onkeydown = e => { if (e.key === 'Enter') erzeugen(); };
}

// Alle Wegwerf-Adressen: Suche, Notiz, Mails, Passwort, Abholen pausieren, Löschen mit Rückfrage
export function verwalten() {
  const suche = el('input', { class: 'eingabe', type: 'search', placeholder: 'Suchen (Adresse oder Notiz)' });
  const liste = el('div', { class: 'ww-liste' }, el('div', { class: 'laden-punkt' }));
  const wegZeile = el('p', { class: 'ww-weg', text: 'Verbindung wird geprüft …' });
  const inhalt = el('div', { class: 'ww-verwalten' }, el('div', { class: 'ww-reihe' }, suche, el('button', { class: 'taste primaer', onclick: () => { b.zu(); neueAdresse(); } }, sym('plus', 14), 'Neue Adresse')), wegZeile, liste,
    el('p', { class: 'ww-hinweis', text: HINWEIS }));
  // Weg zum Dienst: über Tor (Normalfall) oder direkt (nur Tests). Ohne Tor wird nicht abgerufen.
  api('/api/wegwerf/weg').then(w => {
    wegZeile.className = 'ww-weg' + (w.tor && w.ok ? ' gut' : w.tor ? ' schlecht' : '');
    wegZeile.textContent = !w.tor ? 'Verbindung direkt (ohne Tor).' : w.ok ? `🧅 Über Tor: mail.tm sieht nur einen Tor-Ausgang${w.ip ? ' (gerade ' + w.ip + ')' : ''}, nie die Adresse deines Servers.`
      : '⚠️ Tor ist gerade nicht erreichbar. Neue Adressen und Abrufe warten, bis Tor wieder da ist. Direkt wird nie gefragt.';
  }).catch(() => { wegZeile.textContent = ''; });
  const b = blatt('Wegwerf-Adressen', inhalt, { beimSchliessen: () => neuLaden() });
  let daten = [];
  const zeichnen = () => {
    const q = suche.value.trim().toLowerCase();
    const l = daten.filter(a => !q || (a.adresse + ' ' + a.notiz).toLowerCase().includes(q));
    liste.replaceChildren(...(l.length ? l.map(zeile) : [el('div', { class: 'ww-leise', style: { padding: '12px 0' }, text: q ? 'Nichts gefunden.' : 'Noch keine Wegwerf-Adressen.' })]));
  };
  const aendern = async (a, d) => { try { daten = (await api('/api/wegwerf/' + a.id, { methode: 'PUT', daten: d })).liste; zeichnen(); return true; } catch (x) { fehler(x); return false; } };
  function zeile(a) {
    const z = el('div', { class: 'ww-zeile' + (a.aktiv ? '' : ' aus') });
    const haken = el('input', { type: 'checkbox', checked: a.aktiv ? true : null, onchange: async () => { haken.disabled = true; if (await aendern(a, { aktiv: haken.checked })) meldung(haken.checked ? 'Mails werden wieder abgeholt' : 'Abholen pausiert'); else haken.checked = a.aktiv; haken.disabled = false; } });
    const notiz = el('div', { class: 'ww-notiz' + (a.notiz ? '' : ' leer'), text: a.notiz || 'Ohne Notiz' });
    const zahlen = [`erstellt ${datum(a.angelegt)}`, a.anzahl === 1 ? '1 Mail' : `${a.anzahl} Mails`];
    if (a.ungelesen) zahlen.push(`${a.ungelesen} ungelesen`);
    if (a.zuletzt) zahlen.push(`letzte ${datum(a.zuletzt)}`);
    if (a.anbieter !== 'mail.tm') zahlen.push(a.anbieter);
    z.append(el('div', { class: 'ww-zeile-oben' }, el('button', { class: 'ww-adresse klein', title: 'Antippen zum Kopieren', text: a.adresse, onclick: () => kopieren(a.adresse) }),
      el('label', { class: 'ww-schalter', title: 'Mails abholen' }, el('label', { class: 'schalter' }, haken, el('span')), el('small', { text: a.aktiv ? 'abholen' : 'pausiert' }))),
    notiz, el('div', { class: 'ww-leise klein', text: zahlen.join(' · ') }),
    a.zustand === 'fehler' && a.fehler ? el('div', { class: 'hinweis-box fehler', text: a.fehler }) : null,
    el('div', { class: 'ww-knoepfe' },
      el('button', { class: 'taste klein', onclick: () => { b.zu(); location.hash = '#b/eingang:' + a.id; } }, sym('eingang', 13), 'Mails'),
      el('button', { class: 'taste klein', onclick: async () => { try { const r = await api(`/api/wegwerf/${a.id}/zugang`); kopieren(r.passwort, 'Passwort'); } catch (x) { fehler(x); } } }, sym('sperren', 13), 'Passwort'),
      el('button', { class: 'taste klein', onclick: async () => { try { const r = await api(`/api/wegwerf/${a.id}/zugang`); b.zu(); blatt('Zugang · ' + r.adresse.split('@')[0], [zugangKarte(r)]); } catch (x) { fehler(x); } } }, sym('link', 13), 'Web-Login'),
      el('button', { class: 'taste klein', onclick: () => {
        const f = el('input', { class: 'eingabe', value: a.notiz, maxlength: 80, placeholder: 'Wofür ist die Adresse?' });
        const ok = el('button', { class: 'taste klein primaer', text: 'Speichern', onclick: async () => { ok.disabled = true; if (await aendern(a, { notiz: f.value })) meldung('Notiz gespeichert'); else ok.disabled = false; } });
        f.onkeydown = e => { if (e.key === 'Enter') ok.click(); };
        notiz.replaceWith(el('div', { class: 'ww-reihe' }, f, ok)); f.focus();
      } }, sym('entwurf', 13), 'Notiz'),
      el('button', { class: 'taste klein gefahr', onclick: async () => {
        if (!await fragen('Wegwerf-Adresse löschen?', `${a.adresse} wird auch beim Dienst gelöscht, mit allen Mails darin. Neue Mails an diese Adresse kommen nicht mehr an. Nur pausieren geht mit dem Schalter.`, { ja: 'Löschen', gefahr: true })) return;
        try { await api('/api/konto/' + a.id, { methode: 'DELETE' }); daten = daten.filter(x => x.id !== a.id); zeichnen(); meldung('Gelöscht'); if (Z.box === 'eingang:' + a.id) location.hash = '#b/alle'; } catch (x) { fehler(x); }
      } }, sym('papierkorb', 13), 'Löschen')));
    return z;
  }
  suche.oninput = zeichnen;
  api('/api/wegwerf').then(r => { daten = r.liste; zeichnen(); }).catch(x => liste.replaceChildren(el('div', { class: 'hinweis-box fehler', text: x.message })));
}

// Bestätigungscodes und wichtige Links aus einer Müllmail (oben in der Mail, zum Antippen)
const CODE_NAH = /(code|pin|otp|passcode|verif|bestätig|bestaetig|einmal|token|kennwort|sicherheits|confirm)/i;
export function codesFinden(betreff, text) {
  const q = `${betreff || ''}\n${text || ''}`, aus = [];
  for (const m of q.matchAll(/(?<![\w.,:/€$-])(\d{4,8}|\d{3}[ -]\d{3})(?![\w,:/%€$-]|\.\d)/g)) {
    const w = m[1].replace(/[ -]/g, ''), nah = CODE_NAH.test(q.slice(Math.max(0, m.index - 80), m.index + m[0].length + 20));
    if (!nah || (w.length === 4 && +w >= 1990 && +w <= 2099)) continue;   // nur mit „Code“, „PIN“ o. ä. in der Nähe (sonst Rechnungs-/Bestellnummern)
    if (!aus.includes(w)) aus.push(w);
  }
  for (const m of q.matchAll(/(?<![\w-])([A-Z0-9]{5,8})(?![\w-])/g)) {
    const w = m[1];
    if (/\d/.test(w) && /[A-Z]/.test(w) && CODE_NAH.test(q.slice(Math.max(0, m.index - 80), m.index + 28)) && !aus.includes(w)) aus.push(w);
  }
  return aus.slice(0, 4);
}
export function linksFinden(text, html = '') {
  const href = [...String(html || '').matchAll(/href\s*=\s*["']?(https?:\/\/[^"'\s>]+)/gi)].map(m => m[1].replace(/&amp;/g, '&'));
  const l = [...new Set([...(String(text || '').match(/https?:\/\/[^\s<>()"']+/g) || []), ...href].map(x => x.replace(/[.,;:!?]+$/, '')))];
  return l.filter(x => /(confirm|verif|activ|bestaet|bestät|token|login|reset|magic|signup|register|validate)/i.test(x)).slice(0, 3);
}
export function codeLeiste(betreff, text, html = '') {
  const codes = codesFinden(betreff, text), links = linksFinden(text, html);
  if (!codes.length && !links.length) return null;
  return el('div', { class: 'ww-codes' },
    ...codes.map(c => el('button', { class: 'ww-code', title: 'Code kopieren', onclick: () => kopieren(c, 'Code') }, c)),
    ...links.map(l => { let n = l; try { const u = new URL(l); n = u.hostname.replace(/^www\./, ''); } catch {} return el('span', { class: 'ww-link' },
      el('a', { class: 'taste klein', href: l, target: '_blank', rel: 'noopener noreferrer' }, sym('link', 13), 'Bestätigen auf ' + n),
      el('button', { class: 'knopf grau', title: 'Link kopieren', 'aria-label': 'Link kopieren', onclick: () => kopieren(l, 'Link') }, sym('kopieren', 15))); }));
}
