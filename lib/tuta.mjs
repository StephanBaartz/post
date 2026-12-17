// Tuta in Post: Tuta bietet kein IMAP. Auf dem Server läuft dafür die Tuta-Brücke (tuta/bruecke.mjs): ein unsichtbarer Browser mit
// Tutas eigener Web-App. Dieses Modul fragt die Brücke ab und legt Ordner und Mails wie bei den anderen Konten in den Speicher.
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import * as S from './speicher.mjs';
import * as A from './abgleich.mjs';
import { htmlZuText, vorschauAus } from './text.mjs';

const URL_ = process.env.POST_TUTA || 'http://127.0.0.1:11190';
const DATEN = process.env.POST_DATEN || path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'daten');
const NAMEN = { inbox: 'Eingang', sent: 'Gesendet', drafts: 'Entwürfe', trash: 'Papierkorb', junk: 'Werbung', archive: 'Archiv' };
const laufend = new Map();   // konto-id → { timer, zustand, fehler, runde }
let zuschauer = () => 0;
export function einrichten(opt) { zuschauer = opt.zuschauer || zuschauer; }
const schluessel = () => { try { return fs.readFileSync(path.join(DATEN, 'tuta.key'), 'utf8').trim(); } catch { return ''; } };

async function bruecke(weg, daten, zeit = 90000) {
  const k = schluessel(); if (!k) throw Object.assign(new Error('Die Tuta-Brücke ist auf diesem Server nicht eingerichtet'), { code: 503 });
  let r;
  try { r = await fetch(URL_ + weg, { method: 'POST', headers: { 'X-Steuer': k, 'Content-Type': 'application/json' }, body: JSON.stringify(daten || {}), signal: AbortSignal.timeout(zeit) }); }
  catch { throw Object.assign(new Error('Die Tuta-Brücke läuft gerade nicht'), { code: 503 }); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.fehler || 'Tuta-Brücke meldet einen Fehler'), { code: r.status === 401 ? 401 : 502, status: r.status });
  return d;
}
const ruf = async (name, ...args) => (await bruecke('/ruf', { name, args })).ergebnis;
export async function bereit() { try { return !!(await bruecke('/status', {}, 6000)).ok; } catch { return false; } }
export const anmelden = d => bruecke('/anmelden', d, 100000);
export const abmelden = () => bruecke('/abmelden', {}, 30000).catch(() => {});

const tutaId = mailId => { try { return JSON.parse(S.eine('SELECT struktur FROM mails WHERE id=?', mailId)?.struktur || '{}').tuta || null; } catch { return null; } };
// Mail in einen anderen Ordner umhängen. Die Nummer (uid) zählt je Ordner, deshalb bekommt die Mail im Ziel eine neue –
// sonst stößt sie dort mit einer vorhandenen zusammen (UNIQUE ordner+uid) und das Verschieben/Löschen meldet einen Fehler.
const umhaengen = (mailId, ordnerId, gelesen) => { const uid = (S.eine('SELECT max(uid) AS u FROM mails WHERE ordner=?', ordnerId).u || 0) + 1;
  if (gelesen == null) S.los('UPDATE mails SET ordner=?, uid=? WHERE id=? AND ordner != ?', ordnerId, uid, mailId, ordnerId); else S.los('UPDATE mails SET ordner=?, uid=?, gelesen=? WHERE id=?', ordnerId, uid, gelesen, mailId); };
const zaehlen = ordnerId => S.los('UPDATE ordner SET gesamt=(SELECT count(*) FROM mails WHERE ordner=?), ungelesen=(SELECT count(*) FROM mails WHERE ordner=? AND gelesen=0), abgleich=? WHERE id=?', ordnerId, ordnerId, Date.now(), ordnerId);

function inhaltSichern(mailId, m, dateien) {
  if (!S.eine('SELECT 1 FROM mails WHERE id=?', mailId)) return;   // inzwischen gelöscht oder verschoben
  const html = m.html || ''; const text = htmlZuText(html);
  const anh = dateien ? dateien.map(f => ({ teil: f.id, name: f.name, typ: f.typ, groesse: Math.round(f.groesse / 0.74), cid: f.cid || '' })) : JSON.parse(S.eine('SELECT anhaenge FROM inhalte WHERE mail=?', mailId)?.anhaenge || '[]');
  S.los('INSERT OR REPLACE INTO inhalte(mail, text, html, anhaenge, koepfe, zeit) VALUES(?,?,?,?,?,?)', mailId, text, html, JSON.stringify(anh), JSON.stringify({ tuta: m.id, dateienDa: !!dateien }), Date.now());
  const z = S.eine('SELECT betreff, von_name, von FROM mails WHERE id=?', mailId);
  S.los('DELETE FROM suche WHERE rowid=?', mailId); S.los('INSERT INTO suche(rowid, betreff, personen, text) VALUES(?,?,?,?)', mailId, z?.betreff || '', `${z?.von_name || ''} ${z?.von || ''}`, text.slice(0, 100000));
  return text;
}

async function ordnerAbgleichen(konto) {
  const liste = await ruf('ordner'); const gesehen = new Set();
  for (const o of liste) {
    const name = NAMEN[o.rolle] || o.name || 'Ordner'; gesehen.add(o.id);
    const da = S.eine('SELECT id FROM ordner WHERE konto=? AND pfad=?', konto, o.id);
    if (da) S.los('UPDATE ordner SET name=?, rolle=? WHERE id=?', name, o.rolle, da.id);
    else S.los("INSERT INTO ordner(konto, pfad, name, rolle, trenner, komplett) VALUES(?,?,?,?,'/',1)", konto, o.id, name, o.rolle);
  }
  for (const o of S.alle('SELECT id, pfad FROM ordner WHERE konto=?', konto)) if (!gesehen.has(o.pfad)) S.los('DELETE FROM ordner WHERE id=?', o.id);
}
async function mailsAbgleichen(konto, ordner, erst) {
  const bekannt = new Map(S.alle('SELECT id, struktur, gelesen FROM mails WHERE ordner=?', ordner.id).map(z => { let t = ''; try { t = JSON.parse(z.struktur).tuta; } catch {} return [t, z]; }));
  const ANZAHL = 80;
  const mails = await ruf('mails', ordner.pfad, ANZAHL, [...bekannt.keys()]);
  const neue = []; const da = new Set();
  for (const m of mails) {
    da.add(m.id);
    const alt = bekannt.get(m.id);
    if (alt) { if (!!alt.gelesen === !!m.ungelesen) S.los('UPDATE mails SET gelesen=? WHERE id=?', m.ungelesen ? 0 : 1, alt.id); continue; }
    const msgid = `<${m.id.replace('/', '.')}@tuta>`;
    // schon in einem anderen Ordner dieses Kontos? Dann wurde sie verschoben
    const woanders = S.eine('SELECT id FROM mails WHERE konto=? AND msgid=?', konto, msgid);
    if (woanders) { umhaengen(woanders.id, ordner.id, m.ungelesen ? 0 : 1); continue; }
    const uid = (S.eine('SELECT max(uid) AS u FROM mails WHERE ordner=?', ordner.id).u || 0) + 1;
    const vorschau = m.html != null ? vorschauAus(htmlZuText(m.html)) : '';
    const r = S.los(`INSERT INTO mails(konto, ordner, uid, msgid, betreff, von_name, von, an, cc, antwort_an, datum, gelesen, entwurf, vorschau, anhang, faden, struktur)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, konto, ordner.id, uid, msgid, m.betreff, m.von?.name || '', m.von?.adresse || '', JSON.stringify((m.an || []).filter(Boolean)), JSON.stringify((m.cc || []).filter(Boolean)),
      m.antwortAn?.[0]?.adresse && m.antwortAn[0].adresse !== m.von?.adresse ? m.antwortAn[0].adresse : '', m.datum || Date.now(), m.ungelesen ? 0 : 1, m.entwurf ? 1 : 0, vorschau, m.anhang ? 1 : 0,
      m.faden ? 'tuta:' + m.faden : msgid, JSON.stringify({ tuta: m.id }));
    const id = Number(r.lastInsertRowid);
    if (m.html != null) inhaltSichern(id, m, m.anhang ? null : []);
    neue.push({ id, von: m.von?.adresse || '', vonName: m.von?.name || '', betreff: m.betreff, vorschau, gelesen: !m.ungelesen, datum: m.datum, kategorie: '', liste: false });
  }
  // Was Tuta in diesem Ausschnitt nicht mehr führt, ist weg (gelöscht oder verschoben)
  const aelteste = mails.length >= ANZAHL ? Math.min(...mails.map(m => m.datum)) : 0;
  for (const [t, z] of bekannt) if (!da.has(t)) { const d = S.eine('SELECT datum FROM mails WHERE id=?', z.id); if (d && d.datum >= aelteste) S.los('DELETE FROM mails WHERE id=?', z.id); }
  zaehlen(ordner.id);
  A.ereignisse.emit('mails', { ordner: ordner.id, konto });
  if (neue.length && !erst && ordner.rolle === 'inbox') A.ereignisse.emit('neu', { konto, ordner: ordner.id, mails: neue.filter(n => !n.gelesen) });
}
async function runde(konto) {
  const z = laufend.get(konto); if (!z) return;
  try {
    const erst = !z.runde;
    if (erst || z.runde % 10 === 0) await ordnerAbgleichen(konto);
    const ordner = S.alle("SELECT * FROM ordner WHERE konto=? ORDER BY CASE rolle WHEN 'inbox' THEN 0 WHEN 'sent' THEN 1 WHEN 'drafts' THEN 2 ELSE 3 END", konto);
    for (const o of ordner) { if (o.rolle !== 'inbox' && !erst && z.runde % 4 !== 0) continue; await mailsAbgleichen(konto, o, erst).catch(e => console.log(new Date().toISOString(), 'Tuta Ordner', o.name, e.message)); }
    z.runde++; const vorher = z.zustand; z.zustand = 'bereit'; z.fehler = '';
    if (vorher !== 'bereit') A.ereignisse.emit('konto', { konto });
  } catch (e) {
    const vorher = z.zustand; z.zustand = 'fehler'; z.fehler = e.code === 401 ? 'Tuta ist abgemeldet – bitte das Konto entfernen und neu anmelden.' : e.message;
    if (vorher !== 'fehler') { console.log(new Date().toISOString(), 'Tuta', e.message); A.ereignisse.emit('konto', { konto }); }
  }
}
function planen(konto) { const z = laufend.get(konto); if (!z) return; z.timer = setTimeout(async () => { await runde(konto); planen(konto); }, zuschauer() > 0 ? 25000 : 90000); }
export function starten(konto) { stoppen(konto); laufend.set(konto, { timer: null, zustand: 'verbinde', fehler: '', runde: 0 }); runde(konto).then(() => planen(konto)); }
export function stoppen(konto) { const z = laufend.get(konto); if (z) clearTimeout(z.timer); laufend.delete(konto); }
export function zustand(konto) { const z = laufend.get(konto); return z ? { zustand: z.zustand, fehler: z.fehler, push: z.zustand === 'bereit' } : { zustand: 'aus', fehler: '', push: false }; }
export const jetzt = konto => runde(konto);
// Senden über die Brücke. `m` ist die fertige Nachricht (wie für den SMTP-Versand), `d` die Angaben aus dem Schreibfenster.
export async function senden(k, d, m) {
  const adr = l => (Array.isArray(l) ? l : [l]).filter(Boolean).map(e => typeof e === 'string' ? { address: e, name: '' } : { address: e.address || e.adresse, name: e.name || '' });
  const anhaenge = []; let summe = 0;
  for (const a of m.attachments || []) { const inhalt = a.content ? Buffer.from(a.content) : fs.readFileSync(a.path); summe += inhalt.length;
    if (summe > 20 * 1024 * 1024) throw Object.assign(new Error('Über Tuta gehen höchstens 20 MB Anhänge je Mail'), { code: 400 });
    anhaenge.push({ name: a.filename, typ: a.contentType, b64: inhalt.toString('base64') }); }
  // Antwort auf eine Mail dieses Tuta-Kontos: Tuta hängt sie an die Unterhaltung
  const vorher = d.antwortAufId && S.eine('SELECT konto FROM mails WHERE id=?', +d.antwortAufId)?.konto === k.id ? tutaId(+d.antwortAufId) : null;
  const html = m.html || `<div>${String(m.text || '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])).replace(/\n/g, '<br>')}</div>`;
  await bruecke('/ruf', { name: 'senden', args: [{ von: m.from?.address || k.adresse, an: adr(m.to), cc: adr(m.cc), bcc: adr(m.bcc), betreff: m.subject || '', html, antwortAuf: vorher, art: d.art === 'weiter' ? 'weiter' : 'antwort', anhaenge }] }, 180000);
  setTimeout(() => { const s = S.eine("SELECT * FROM ordner WHERE konto=? AND rolle='sent'", k.id); if (s) mailsAbgleichen(k.id, s, false).catch(() => {}); }, 5000);
}

export async function inhalt(konto, mailId) {
  const da = S.eine('SELECT * FROM inhalte WHERE mail=?', mailId); const m = S.eine('SELECT anhang FROM mails WHERE id=?', mailId);
  let dateienDa = true; try { dateienDa = !m?.anhang || JSON.parse(da?.koepfe || '{}').dateienDa; } catch {}
  if (da && dateienDa) return da;
  const t = tutaId(mailId); if (!t) throw Object.assign(new Error('Mail nicht gefunden'), { code: 404 });
  const voll = await ruf('mail', t);
  S.los('UPDATE mails SET an=?, cc=?, vorschau=CASE WHEN vorschau=\'\' THEN ? ELSE vorschau END WHERE id=?', JSON.stringify(voll.an || []), JSON.stringify(voll.cc || []), vorschauAus(htmlZuText(voll.html || '')), mailId);
  inhaltSichern(mailId, voll, voll.dateien || []);
  const neu = S.eine('SELECT * FROM inhalte WHERE mail=?', mailId); if (!neu) throw Object.assign(new Error('Mail nicht gefunden'), { code: 404 });
  return neu;
}
export async function teil(konto, mailId, teilId) {
  const t = tutaId(mailId); const d = await ruf('datei', t, teilId);
  const daten = Buffer.from(d.b64, 'base64'); return { content: Readable.from([daten]), daten };
}
const ids = mailIds => mailIds.map(tutaId).filter(Boolean);
export async function gelesen(konto, mailIds, an) { const l = ids(mailIds); if (l.length) ruf('gelesen', l, an).catch(e => console.log('Tuta gelesen', e.message)); }
export async function verschieben(konto, mailIds, ziel) {
  const l = ids(mailIds); if (!l.length) return;
  const zo = typeof ziel === 'number' ? S.eine('SELECT * FROM ordner WHERE id=? AND konto=?', ziel, konto) : S.eine('SELECT * FROM ordner WHERE konto=? AND rolle=?', konto, { archive: 'archive', trash: 'trash', junk: 'junk', inbox: 'inbox' }[ziel] || ziel);
  if (!zo) throw Object.assign(new Error('Zielordner fehlt in diesem Konto'), { code: 400 });
  await ruf('verschieben', l, zo.rolle || zo.pfad);
  for (const id of mailIds) umhaengen(id, zo.id);
  for (const o of S.alle('SELECT id FROM ordner WHERE konto=?', konto)) zaehlen(o.id);
}
export async function loeschen(konto, mailIds) {
  const pk = S.eine("SELECT id FROM ordner WHERE konto=? AND rolle='trash'", konto);
  const imPk = mailIds.filter(id => S.eine('SELECT ordner FROM mails WHERE id=?', id)?.ordner === pk?.id), sonst = mailIds.filter(id => !imPk.includes(id));
  if (sonst.length) await verschieben(konto, sonst, 'trash');
  if (imPk.length) { await ruf('loeschen', ids(imPk)); for (const id of imPk) S.los('DELETE FROM mails WHERE id=?', id); }
  for (const o of S.alle('SELECT id FROM ordner WHERE konto=?', konto)) zaehlen(o.id);
}
