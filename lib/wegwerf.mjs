// Müllmail: Wegwerf-Adressen direkt in Post. Die Adressen kommen vom freien Dienst mail.tm (offene Schnittstelle, kein Konto nötig);
// Post legt je Adresse ein eigenes kleines Postfach an, fragt neue Mails ab und zeigt sie wie normale Mails. Senden geht damit nicht.
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import * as S from './speicher.mjs';
import * as A from './abgleich.mjs';
import { verschluesseln, entschluesseln } from './geheim.mjs';
import { htmlZuText, vorschauAus } from './text.mjs';

const API = process.env.POST_WEGWERF_API || 'https://api.mail.tm';
const laufend = new Map();   // konto-id → { token, timer, zustand, fehler, zuletzt }
let zuschauer = () => 0;
export function einrichten(opt) { zuschauer = opt.zuschauer || zuschauer; }

async function ruf(weg, { methode = 'GET', daten, token } = {}) {
  const r = await fetch(API + weg, { method: methode, signal: AbortSignal.timeout(15000),
    headers: { Accept: 'application/json', ...(daten ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: daten ? JSON.stringify(daten) : undefined });
  if (r.status === 204) return {};
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.detail || j.message || j['hydra:description'] || `Müllmail-Dienst antwortet mit ${r.status}`), { code: r.status === 401 ? 401 : r.status === 429 ? 429 : 502, status: r.status });
  return j;
}
const WORT_A = ['stiller', 'blauer', 'flinker', 'kleiner', 'wilder', 'roter', 'kluger', 'leiser', 'bunter', 'schneller', 'gruener', 'heller'];
const WORT_B = ['fuchs', 'dachs', 'falke', 'otter', 'igel', 'biber', 'luchs', 'rabe', 'hase', 'wal', 'kranich', 'specht'];
const zufallsName = () => `${WORT_A[crypto.randomInt(WORT_A.length)]}-${WORT_B[crypto.randomInt(WORT_B.length)]}-${crypto.randomInt(100, 9999)}`;

export async function anlegen(wunsch) {
  const domains = await ruf('/domains'); const l = (Array.isArray(domains) ? domains : domains['hydra:member'] || []).filter(d => d.isActive !== false);
  if (!l.length) throw Object.assign(new Error('Der Müllmail-Dienst bietet gerade keine Adressen an'), { code: 502 });
  const name = String(wunsch || '').toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 40);
  const passwort = crypto.randomBytes(18).toString('base64url');
  let konto = null, adresse = '';
  for (let n = 0; n < 4 && !konto; n++) {
    adresse = `${n === 0 && name ? name : (name ? name + '-' + crypto.randomInt(10, 999) : zufallsName())}@${l[0].domain}`;
    try { konto = await ruf('/accounts', { methode: 'POST', daten: { address: adresse, password: passwort } }); }
    catch (e) { if (e.status !== 422 || n === 3) throw e.status === 422 ? Object.assign(new Error('Dieser Name ist schon vergeben'), { code: 409 }) : e; }
  }
  const reihe = S.eine('SELECT count(*) AS n FROM konten').n + 100;
  const r = S.los(`INSERT INTO konten(adresse, anzeigename, bezeichnung, farbe, anbieter, imap_host, imap_port, imap_tls, smtp_host, smtp_port, smtp_tls, benutzer, passwort, reihe, angelegt)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, adresse, '', 'Müllmail', '#8e8e93', 'wegwerf', 'wegwerf', 0, 0, 'wegwerf', 0, 0, konto.id, verschluesseln(passwort), reihe, Date.now());
  const id = Number(r.lastInsertRowid);
  S.los("INSERT INTO ordner(konto, pfad, name, rolle, komplett) VALUES(?, 'INBOX', 'Eingang', 'inbox', 1)", id);
  starten(id);
  return { id, adresse };
}

async function token(id, neu = false) {
  const z = laufend.get(id); if (z?.token && !neu) return z.token;
  const k = S.eine('SELECT * FROM konten WHERE id=?', id);
  const t = await ruf('/token', { methode: 'POST', daten: { address: k.adresse, password: entschluesseln(k.passwort) } });
  if (z) z.token = t.token;
  return t.token;
}
async function mitToken(id, fn) { try { return await fn(await token(id)); } catch (e) { if (e.status !== 401) throw e; return fn(await token(id, true)); } }

async function abrufen(id) {
  const z = laufend.get(id); if (!z) return;
  const ordner = S.eine("SELECT * FROM ordner WHERE konto=? AND rolle='inbox'", id); if (!ordner) return;
  try {
    const liste = await mitToken(id, t => ruf('/messages?page=1', { token: t }));
    const mails = Array.isArray(liste) ? liste : liste['hydra:member'] || [];
    const neue = [];
    for (const m of mails.reverse()) {
      const msgid = `<${m.id}@muellmail>`;
      if (S.eine('SELECT 1 FROM mails WHERE konto=? AND msgid=?', id, msgid)) continue;
      const voll = await mitToken(id, t => ruf('/messages/' + m.id, { token: t }));
      const html = Array.isArray(voll.html) ? voll.html.join('\n') : (voll.html || '');
      const text = voll.text || htmlZuText(html);
      const vorschau = vorschauAus(text) || m.intro || '';
      const anh = (voll.attachments || []).map(a => ({ teil: String(a.id), name: a.filename || 'Anhang', typ: a.contentType || 'application/octet-stream', groesse: Math.round((a.size || 0) * 1024 / 0.74), cid: '', url: a.downloadUrl }));
      const uid = (S.eine('SELECT max(uid) AS u FROM mails WHERE ordner=?', ordner.id).u || 0) + 1;
      const datum = new Date(m.createdAt || Date.now()).getTime();
      const an = (m.to || []).map(a => ({ name: a.name || '', adresse: String(a.address || '').toLowerCase() }));
      const r = S.los(`INSERT INTO mails(konto, ordner, uid, msgid, betreff, von_name, von, an, datum, gelesen, groesse, vorschau, anhang, faden, struktur)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, id, ordner.id, uid, msgid, m.subject || '', m.from?.name || '', String(m.from?.address || '').toLowerCase(), JSON.stringify(an), datum, m.seen ? 1 : 0, m.size || 0, vorschau, anh.length ? 1 : 0, msgid, '{}');
      const mid = Number(r.lastInsertRowid);
      S.los('INSERT OR REPLACE INTO inhalte(mail, text, html, anhaenge, koepfe, zeit) VALUES(?,?,?,?,?,?)', mid, text, html, JSON.stringify(anh), JSON.stringify({ fremd: m.id }), Date.now());
      S.los('DELETE FROM suche WHERE rowid=?', mid); S.los('INSERT INTO suche(rowid, betreff, personen, text) VALUES(?,?,?,?)', mid, m.subject || '', `${m.from?.name || ''} ${m.from?.address || ''}`, text.slice(0, 100000));
      neue.push({ id: mid, von: String(m.from?.address || '').toLowerCase(), vonName: m.from?.name || '', betreff: m.subject || '', vorschau, gelesen: !!m.seen, datum, kategorie: '', liste: false });
    }
    S.los('UPDATE ordner SET abgleich=?, gesamt=(SELECT count(*) FROM mails WHERE ordner=?), ungelesen=(SELECT count(*) FROM mails WHERE ordner=? AND gelesen=0) WHERE id=?', Date.now(), ordner.id, ordner.id, ordner.id);
    const vorher = z.zustand; z.zustand = 'bereit'; z.fehler = '';
    if (neue.length) { A.ereignisse.emit('mails', { ordner: ordner.id, konto: id }); A.ereignisse.emit('neu', { konto: id, ordner: ordner.id, mails: neue }); }
    else if (vorher !== 'bereit') A.ereignisse.emit('konto', { konto: id });
  } catch (e) {
    if (e.status === 401 || e.status === 404) { z.zustand = 'fehler'; z.fehler = 'Diese Wegwerf-Adresse gibt es beim Dienst nicht mehr.'; }
    else if (e.status !== 429) { z.zustand = z.zustand === 'bereit' ? 'bereit' : 'fehler'; z.fehler = e.message; }
  }
}
function planen(id) {
  const z = laufend.get(id); if (!z) return;
  const k = S.eine('SELECT angelegt FROM konten WHERE id=?', id); if (!k) return stoppen(id);
  // frisch angelegt oder App offen: alle 12 s, sonst alle 2 Minuten
  const ms = Date.now() - k.angelegt < 30 * 60000 || zuschauer() > 0 ? 12000 : 120000;
  z.timer = setTimeout(async () => { await abrufen(id); planen(id); }, ms);
}
export function starten(id) { stoppen(id); laufend.set(id, { token: null, timer: null, zustand: 'verbinde', fehler: '' }); abrufen(id).then(() => planen(id)); }
export function stoppen(id) { const z = laufend.get(id); if (z) clearTimeout(z.timer); laufend.delete(id); }
export function zustand(id) { const z = laufend.get(id); return z ? { zustand: z.zustand, fehler: z.fehler, push: z.zustand === 'bereit' } : { zustand: 'aus', fehler: '', push: false }; }
export const jetzt = id => abrufen(id);
export async function entfernen(id) {
  const k = S.eine('SELECT * FROM konten WHERE id=?', id);
  try { await mitToken(id, t => ruf('/accounts/' + k.benutzer, { methode: 'DELETE', token: t })); } catch {}
  stoppen(id);
}
const fremdId = mailId => { try { return JSON.parse(S.eine('SELECT koepfe FROM inhalte WHERE mail=?', mailId)?.koepfe || '{}').fremd; } catch { return null; } };
export async function gelesen(konto, mailIds, an) { for (const id of mailIds) { const f = fremdId(id); if (f && an) mitToken(konto, t => ruf('/messages/' + f, { methode: 'PATCH', token: t, daten: { seen: true } })).catch(() => {}); } }
export async function loeschen(konto, mailIds) {
  for (const id of mailIds) { const f = fremdId(id); S.los('DELETE FROM mails WHERE id=?', id); if (f) mitToken(konto, t => ruf('/messages/' + f, { methode: 'DELETE', token: t })).catch(() => {}); }
  const o = S.eine("SELECT id FROM ordner WHERE konto=? AND rolle='inbox'", konto);
  if (o) S.los('UPDATE ordner SET gesamt=(SELECT count(*) FROM mails WHERE ordner=?), ungelesen=(SELECT count(*) FROM mails WHERE ordner=? AND gelesen=0) WHERE id=?', o.id, o.id, o.id);
}
export async function teil(konto, mailId, teilId) {
  const a = JSON.parse(S.eine('SELECT anhaenge FROM inhalte WHERE mail=?', mailId)?.anhaenge || '[]').find(x => x.teil === teilId);
  if (!a?.url) throw Object.assign(new Error('Anhang fehlt'), { code: 404 });
  const r = await mitToken(konto, t => fetch(API + a.url, { headers: { Authorization: 'Bearer ' + t }, signal: AbortSignal.timeout(30000) }).then(x => { if (!x.ok) throw Object.assign(new Error('Anhang nicht abrufbar'), { status: x.status, code: 502 }); return x; }));
  const daten = Buffer.from(await r.arrayBuffer());
  return { content: Readable.from([daten]), daten };
}
