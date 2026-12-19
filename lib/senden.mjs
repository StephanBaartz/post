// Senden über SMTP mit Rückgängig-Frist und „Später senden“. Nur auf Knopfdruck aus der App – nie von selbst.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import MailComposer from 'nodemailer/lib/mail-composer/index.js';
import * as S from './speicher.mjs';
import * as A from './abgleich.mjs';
import { smtpAnmeldung } from './zugang.mjs';
import { htmlZuText } from './text.mjs';

let UPLOADS;
export function einrichten(daten) { UPLOADS = path.join(daten, 'uploads'); fs.mkdirSync(UPLOADS, { recursive: true, mode: 0o700 }); setInterval(arbeiten, 3000); aufraeumen(); setInterval(aufraeumen, 3600e3); }
function aufraeumen() { try { for (const f of fs.readdirSync(UPLOADS)) { const p = path.join(UPLOADS, f); if (Date.now() - fs.statSync(p).mtimeMs > 7 * 864e5) fs.rmSync(p, { force: true }); } } catch {} }
export function uploadPfad(id) { if (!/^[a-zA-Z0-9_-]{16,}$/.test(id)) throw Object.assign(new Error('Ungültig'), { code: 400 }); return path.join(UPLOADS, id); }
export async function hochladen(req, name, typ) {
  const id = crypto.randomBytes(16).toString('base64url');
  const ziel = fs.createWriteStream(uploadPfad(id), { mode: 0o600 });
  let n = 0;
  for await (const c of req) { n += c.length; if (n > 30 * 1024 * 1024) { ziel.destroy(); fs.rmSync(uploadPfad(id), { force: true }); throw Object.assign(new Error('Anhang ist größer als 30 MB'), { code: 413 }); } if (!ziel.write(c)) await new Promise(r => ziel.once('drain', r)); }
  await new Promise(r => ziel.end(r));
  fs.writeFileSync(uploadPfad(id) + '.json', JSON.stringify({ name: String(name || 'Anhang').slice(0, 200), typ: String(typ || 'application/octet-stream').slice(0, 100), groesse: n }), { mode: 0o600 });
  return { id, name, typ, groesse: n };
}

async function transport(k) {
  return nodemailer.createTransport({ host: k.smtp_host, port: k.smtp_port, secure: !!k.smtp_tls, requireTLS: !k.smtp_tls && !A.lokal(k.smtp_host),
    auth: await smtpAnmeldung(k), connectionTimeout: 20000, greetingTimeout: 15000, socketTimeout: 60000,
    tls: { rejectUnauthorized: !A.lokal(k.smtp_host) } });
}
export async function smtpPruefen(d) {
  const t = nodemailer.createTransport({ host: d.smtp_host, port: +d.smtp_port, secure: !!+d.smtp_tls, requireTLS: !+d.smtp_tls && !A.lokal(d.smtp_host), auth: d.accessToken ? { type: 'OAuth2', user: d.benutzer, accessToken: d.accessToken } : { user: d.benutzer, pass: d.passwort },
    connectionTimeout: 15000, tls: { rejectUnauthorized: !A.lokal(d.smtp_host) } });
  try { await t.verify(); return { ok: true }; } catch (e) { return { ok: false, fehler: A.fehlerText(e) }; } finally { t.close(); }
}

// Daten aus der App → Nachricht (Objekt für nodemailer)
async function nachricht(d, k) {
  const aliasse = JSON.parse(k.aliasse || '[]');
  const von = [k.adresse, ...aliasse.map(a => a.adresse || a)].map(s => String(s).toLowerCase()).includes(String(d.von || '').toLowerCase()) ? d.von : k.adresse;
  const alias = aliasse.find(a => (a.adresse || a) === von);
  const name = alias?.name || k.anzeigename;
  const m = {
    from: { name, address: von }, to: d.an || [], cc: d.cc || [], bcc: d.bcc || [], subject: d.betreff || '',
    html: d.html || undefined, text: d.html ? htmlZuText(d.html) : (d.text || ''), messageId: d.msgid, date: new Date(),
    headers: { 'X-Mailer': 'Post' }, attachments: [],
  };
  if (d.antwortAufMsgid) { m.inReplyTo = d.antwortAufMsgid; m.references = [...(d.bezuege || '').match(/<[^>]+>/g) || [], d.antwortAufMsgid].slice(-20).join(' '); }
  for (const a of d.anhaenge || []) {
    if (a.upload) { const meta = JSON.parse(fs.readFileSync(uploadPfad(a.upload) + '.json', 'utf8')); m.attachments.push({ filename: meta.name, contentType: meta.typ, path: uploadPfad(a.upload) }); }
    else if (a.mail && a.teil) {   // Anhang aus der Originalmail (Weiterleiten)
      const teile = []; await A.teilHolen(+a.mail, String(a.teil), async dl => { for await (const c of dl.content) teile.push(c); });
      m.attachments.push({ filename: a.name || 'Anhang', contentType: a.typ, content: Buffer.concat(teile) });
    }
  }
  // Bilder aus Signaturen (data:image) als eingebettete Teile (cid) – viele Mail-Programme zeigen data:-Bilder nicht (2.13.0)
  if (m.html) { let n = 0; m.html = m.html.replace(/src=(["'])data:(image\/(?:png|jpe?g|gif|webp));base64,([A-Za-z0-9+/=\s]+)\1/gi, (x, q, typ, b64) => {
    const cid = `bild${++n}.${crypto.randomUUID()}@post`; m.attachments.push({ filename: `bild${n}.${typ.split('/')[1].replace('jpeg', 'jpg')}`, content: Buffer.from(b64.replace(/\s+/g, ''), 'base64'), contentType: typ, cid, contentDisposition: 'inline' }); return `src=${q}cid:${cid}${q}`; }); }
  return m;
}
export function roh(m) { return new Promise((ok, f) => new MailComposer(m).compile().build((e, b) => e ? f(e) : ok(b))); }

export async function entwurfRoh(d) {
  const k = S.eine('SELECT * FROM konten WHERE id=?', d.konto); if (!k) throw Object.assign(new Error('Konto fehlt'), { code: 400 });
  const m = await nachricht({ ...d, msgid: d.msgid || `<${crypto.randomUUID()}@post.entwurf>` }, k);
  return { roh: await roh(m), msgid: m.messageId };
}

// In den Ausgang legen: senden_um = jetzt + Rückgängig-Frist oder geplanter Zeitpunkt
export function einreihen(d, sendenUm) {
  const k = S.eine('SELECT * FROM konten WHERE id=?', d.konto); if (!k) throw Object.assign(new Error('Konto fehlt'), { code: 400 });
  if (k.anbieter === 'wegwerf') throw Object.assign(new Error('Von einer Wegwerf-Adresse lässt sich nicht senden'), { code: 400 });
  if (![...(d.an || []), ...(d.cc || []), ...(d.bcc || [])].length) throw Object.assign(new Error('Bitte mindestens einen Empfänger angeben'), { code: 400 });
  const domain = String(k.adresse).split('@')[1] || 'post.local';
  d.msgid = `<${crypto.randomUUID()}@${domain}>`;
  const r = S.los('INSERT INTO ausgang(konto, daten, senden_um, angelegt) VALUES(?,?,?,?)', d.konto, JSON.stringify(d), sendenUm, Date.now());
  return Number(r.lastInsertRowid);
}
export function zurueckholen(id) {
  const z = S.eine("SELECT * FROM ausgang WHERE id=? AND zustand='wartet'", id);
  if (!z) throw Object.assign(new Error('Zu spät – die Mail ist schon unterwegs'), { code: 409 });
  S.los("UPDATE ausgang SET zustand='zurueck' WHERE id=?", id);
  return JSON.parse(z.daten);
}
export function ausgang() { return S.alle("SELECT id, konto, daten, senden_um, zustand, fehler FROM ausgang WHERE zustand IN ('wartet','fehler') ORDER BY senden_um").map(z => { const d = JSON.parse(z.daten); return { id: z.id, konto: z.konto, senden_um: z.senden_um, zustand: z.zustand, fehler: z.fehler, an: d.an, betreff: d.betreff }; }); }

let laeuft = false;
async function arbeiten() {
  if (laeuft) return; laeuft = true;
  try {
    for (const z of S.alle("SELECT * FROM ausgang WHERE zustand='wartet' AND senden_um<=? ORDER BY senden_um LIMIT 5", Date.now())) {
      S.los("UPDATE ausgang SET zustand='sendet' WHERE id=? AND zustand='wartet'", z.id);
      try { await jetztSenden(JSON.parse(z.daten)); S.los("UPDATE ausgang SET zustand='gesendet', gesendet=? WHERE id=?", Date.now(), z.id); A.ereignisse.emit('gesendet', { id: z.id }); }
      catch (e) { console.log(new Date().toISOString(), 'Senden fehlgeschlagen', z.id, e.message); S.los("UPDATE ausgang SET zustand='fehler', fehler=? WHERE id=?", A.fehlerText(e), z.id); A.ereignisse.emit('sendefehler', { id: z.id, fehler: A.fehlerText(e) }); }
    }
  } finally { laeuft = false; }
}
export function nochmal(id) { S.los("UPDATE ausgang SET zustand='wartet', senden_um=?, fehler='' WHERE id=? AND zustand='fehler'", Date.now(), id); }
export function verwerfen(id) { S.los("UPDATE ausgang SET zustand='verworfen' WHERE id=? AND zustand IN ('fehler','wartet')", id); }

async function jetztSenden(d) {
  const k = S.eine('SELECT * FROM konten WHERE id=?', d.konto);
  const m = await nachricht(d, k);
  const fremd = A.fremd[k.anbieter];   // Konten ohne SMTP (Tuta) senden über ihre Brücke und legen die Kopie selbst ab
  if (fremd && !fremd.senden) throw Object.assign(new Error('Von diesem Konto lässt sich nicht senden'), { code: 400 });
  if (fremd) await fremd.senden(k, d, m);
  else { const t = await transport(k); try { await t.sendMail(m); } finally { t.close(); } }
  console.log(new Date().toISOString(), 'gesendet', k.id, d.msgid);
  // Im Gesendet-Ordner ablegen, falls der Anbieter das nicht selbst tut
  if (!fremd) (async () => {
    try {
      let selbst = k.gesendet_selbst;
      if (selbst == null || selbst === 1) { await new Promise(r => setTimeout(r, 6000)); const da = await A.gesendetDa(k.id, d.msgid); if (selbst == null) S.los('UPDATE konten SET gesendet_selbst=? WHERE id=?', da ? 1 : 0, k.id); if (da) { A.abgleichen(k.id, A.rollenOrdner(k.id, 'sent')?.id).catch(() => {}); return; } }
      await A.ablegen(k.id, 'sent', await roh({ ...m, bcc: m.bcc }), ['\\Seen']);
    } catch (e) { console.log('Gesendet ablegen', e.message); }
  })();
  // Original als beantwortet/weitergeleitet markieren, Entwurf löschen
  if (d.antwortAufId) A.flaggen([+d.antwortAufId], d.art === 'weiter' ? 'weitergeleitet' : 'beantwortet', true).catch(() => {});
  if (d.entwurfId) {
    const e = S.eine('SELECT * FROM entwuerfe WHERE id=?', d.entwurfId);
    if (e) { S.los('DELETE FROM entwuerfe WHERE id=?', e.id); if (e.server_uid) A.entwurfEntfernen(e.konto, e.server_uid).catch(() => {}); }
  }
  if (d.entwurfMail) { const em = S.eine('SELECT konto, uid FROM mails WHERE id=?', +d.entwurfMail); if (em) A.entwurfEntfernen(em.konto, em.uid).catch(() => {}); }
  for (const a of d.anhaenge || []) if (a.upload) { try { fs.rmSync(uploadPfad(a.upload)); fs.rmSync(uploadPfad(a.upload) + '.json'); } catch {} }
  // Nachfassen vormerken
  if (d.nachfassen) S.los('INSERT OR REPLACE INTO spaeter(msgid, konto, bis, art, faden, betreff) VALUES(?,?,?,?,?,?)', d.msgid, d.konto, Date.now() + d.nachfassen * 864e5, 'nachfassen', d.antwortAufMsgid || d.msgid, d.betreff || '');
}
