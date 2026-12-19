// Abgleich mit den IMAP-Servern: je Konto eine Arbeitsverbindung und eine Wartende Verbindung (IDLE) auf dem Eingang = Push.
// Der Server hält Kopfzeilen, Vorschau und gelesene Inhalte zwischengespeichert; die Wahrheit bleibt auf dem Mailserver.
import { EventEmitter } from 'node:events';
import { ImapFlow } from 'imapflow';
import { Readable } from 'node:stream';
import libqp from 'libqp';
import { simpleParser } from 'mailparser';
import * as S from './speicher.mjs';
import { anmeldung } from './zugang.mjs';
import { dekodieren, htmlZuText, vorschauAus, kategorieRaten } from './text.mjs';

export const ereignisse = new EventEmitter();
ereignisse.setMaxListeners(100);
const verbindungen = new Map();   // konto-id -> Verbindung
const ERSTE_MENGE = { inbox: 1500, sent: 800, drafts: 300, archive: 500, '': 300, trash: 200, junk: 100 };
const NACHLADEN = +process.env.POST_NACHLADEN || 300;

const ROLLEN = { '\\Inbox': 'inbox', '\\Sent': 'sent', '\\Drafts': 'drafts', '\\Trash': 'trash', '\\Junk': 'junk', '\\Archive': 'archive', '\\Flagged': 'flagged', '\\All': 'all', '\\Important': 'important' };
const NAMEN = [[/^(inbox)$/i, 'inbox'], [/^(sent|sent messages|sent items|gesendet|gesendete (objekte|elemente|nachrichten))$/i, 'sent'],
  [/^(drafts|entwürfe|entwuerfe)$/i, 'drafts'], [/^(trash|deleted messages|deleted items|papierkorb|gelöschte (objekte|elemente))$/i, 'trash'],
  [/^(junk|spam|junk-e-mail|werbung)$/i, 'junk'], [/^(archive|archiv)$/i, 'archive'],
  [/^(all mail|alle nachrichten)$/i, 'all'], [/^(starred)$/i, 'flagged']];   // Sichten der Proton-Brücke (ohne Kennzeichnung vom Server)
const ANZEIGE = { inbox: 'Eingang', sent: 'Gesendet', drafts: 'Entwürfe', trash: 'Papierkorb', junk: 'Werbung', archive: 'Archiv', flagged: 'Markiert', all: 'Alle Nachrichten' };

// Lokale Gegenstellen (Proton-Brücke auf demselben Rechner, Test-Mailserver) haben eigene Zertifikate
export const lokal = h => !!process.env.POST_TLS_LOCKER || ['127.0.0.1', 'localhost', '::1'].includes(String(h));
const adr = a => String(a?.address || '').toLowerCase();
const liste = l => (l || []).map(a => ({ name: a.name || '', adresse: adr(a) })).filter(a => a.adresse);
const jetzt = () => Date.now();
function protokoll(...t) { console.log(new Date().toISOString(), ...t); }

class Verbindung {
  constructor(konto) {
    this.id = konto.id; this.zustand = 'verbinde'; this.fehler = ''; this.arbeit = null; this.warte = null;
    this.auftraege = []; this.laeuft = false; this.geplant = new Map(); this.aus = false; this.versuche = 0; this.vorFehl = new Set();
  }
  konto() { return S.eine('SELECT * FROM konten WHERE id=?', this.id); }
  async neuerClient() {
    const k = this.konto();
    const c = new ImapFlow({ host: k.imap_host, port: k.imap_port, secure: !!k.imap_tls, auth: await anmeldung(k),
      logger: false, emitLogs: false, clientInfo: { name: 'Post' }, connectionTimeout: 20000, greetingTimeout: 15000, socketTimeout: 6 * 60000, maxIdleTime: 4 * 60000,
      tls: { rejectUnauthorized: !lokal(k.imap_host) } });
    c.on('error', e => protokoll('IMAP-Fehler', this.id, e.message));
    return c;
  }
  // Arbeiten nacheinander (eine Verbindung, Ordner-Sperren). `vorn`: was der Nutzer gerade öffnet (Mail-Inhalt, Anhang,
  // ältere Mails) kommt vor den Hintergrund-Abgleich (18.12.2026: Mails warteten sonst 3–10 s hinter dem Rundgang).
  reihe(fn, vorn = false) {
    return new Promise((ok, nein) => {
      const a = { fn, ok, nein };
      if (vorn) this.auftraege.unshift(a); else this.auftraege.push(a);
      this.abarbeiten();
    });
  }
  async abarbeiten() {
    if (this.laeuft) return; this.laeuft = true;
    try {
      while (this.auftraege.length) {
        const a = this.auftraege.shift();
        try { if (this.aus) throw new Error('Konto getrennt'); await this.sicherVerbunden(); a.ok(await a.fn(this.arbeit)); } catch (e) { a.nein(e); }
      }
    } finally { this.laeuft = false; }
  }
  async sicherVerbunden() {
    if (this.arbeit?.usable) return;
    try { this.arbeit?.close(); } catch {}
    try {
      this.arbeit = await this.neuerClient();
      this.arbeit.on('close', () => { if (!this.aus) protokoll('Arbeitsverbindung zu', this.id); });
      await this.arbeit.connect();
      this.zustand = 'bereit'; this.fehler = ''; this.versuche = 0;
    } catch (e) {
      this.zustand = 'fehler'; this.fehler = fehlerText(e);
      ereignisse.emit('konto', { konto: this.id });
      throw e;
    }
  }
  async starten() {
    try {
      await this.reihe(async c => {
        await ordnerAbgleichen(this, c);
        // Fehlende Standardordner anlegen (wie Apple Mail), damit Gesendet/Entwürfe/Papierkorb immer da sind
        let neu = false;
        for (const [rolle, pfad] of [['sent', 'Sent'], ['drafts', 'Drafts'], ['trash', 'Trash']]) {
          if (!S.eine('SELECT 1 FROM ordner WHERE konto=? AND rolle=?', this.id, rolle)) { try { await c.mailboxCreate(pfad); neu = true; } catch {} }
        }
        if (neu) { await ordnerAbgleichen(this, c); for (const [rolle, pfad] of [['sent', 'Sent'], ['drafts', 'Drafts'], ['trash', 'Trash']]) S.los("UPDATE ordner SET rolle=? WHERE konto=? AND pfad=? AND rolle=''", rolle, this.id, pfad); }
      });
      ereignisse.emit('konto', { konto: this.id });
      const inbox = S.eine("SELECT * FROM ordner WHERE konto=? AND rolle='inbox'", this.id);
      if (inbox) await this.reihe(c => mailsAbgleichen(this, c, inbox.id, { erst: true }));
      this.warteStarten();
      // übrige Ordner nach und nach
      for (const o of S.alle("SELECT * FROM ordner WHERE konto=? AND rolle NOT IN ('inbox','all','flagged','important') AND auswaehlbar=1 ORDER BY CASE rolle WHEN 'sent' THEN 0 WHEN 'drafts' THEN 1 WHEN 'archive' THEN 2 ELSE 3 END", this.id)) {
        await this.reihe(c => mailsAbgleichen(this, c, o.id, { erst: true })).catch(e => protokoll('Ordner', o.pfad, e.message));
      }
    } catch (e) { protokoll('Start', this.id, e.message); this.spaeterNochmal(); }
    clearInterval(this.takt);
    this.takt = setInterval(() => this.rundgang().catch(() => {}), 120000);
  }
  spaeterNochmal() {
    if (this.aus) return;
    const ms = Math.min(15 * 60000, 15000 * 2 ** Math.min(this.versuche++, 6));
    clearTimeout(this.neustart); this.neustart = setTimeout(() => this.starten(), ms);
  }
  // Push: eigene Verbindung, die im Eingang wartet (IDLE). Neue Mail → sofort abgleichen.
  async warteStarten() {
    if (this.aus) return;
    try { this.warte?.close(); } catch {}
    const inbox = S.eine("SELECT * FROM ordner WHERE konto=? AND rolle='inbox'", this.id);
    if (!inbox) return;
    let c; try { c = await this.neuerClient(); } catch (e) { protokoll('IDLE', this.id, e.message); clearTimeout(this.warteNeu); this.warteNeu = setTimeout(() => this.warteStarten(), 60000); return; }
    this.warte = c;
    c.on('exists', () => this.planen(inbox.id, 300));
    c.on('expunge', () => this.planen(inbox.id, 800));
    c.on('flags', d => { if (d.uid) flaggenEintragen(inbox.id, d.uid, d.flags); else this.planen(inbox.id, 800); });
    c.on('close', () => { if (!this.aus && this.warte === c) { clearTimeout(this.warteNeu); this.warteNeu = setTimeout(() => this.warteStarten(), 20000); } });
    try { await c.connect(); await c.mailboxOpen(inbox.pfad, { readOnly: true }); }
    catch (e) { protokoll('IDLE', this.id, e.message); clearTimeout(this.warteNeu); this.warteNeu = setTimeout(() => this.warteStarten(), 60000); }
  }
  planen(ordnerId, ms = 500) {
    if (this.geplant.has(ordnerId)) return;
    this.geplant.set(ordnerId, setTimeout(() => {
      this.geplant.delete(ordnerId);
      this.reihe(c => mailsAbgleichen(this, c, ordnerId, {})).catch(e => protokoll('Abgleich', ordnerId, e.message));
    }, ms));
  }
  async rundgang() {
    // Ordnerweise in die Reihe, damit eine Mail, die der Nutzer öffnet, nicht auf den ganzen Rundgang wartet
    const vorher = new Map(S.alle('SELECT id, uidnext, gesamt, ungelesen FROM ordner WHERE konto=?', this.id).map(o => [o.id, o]));
    await this.reihe(c => ordnerAbgleichen(this, c));
    for (const o of S.alle("SELECT * FROM ordner WHERE konto=? AND auswaehlbar=1 AND rolle NOT IN ('all','flagged','important')", this.id)) {
      const v = vorher.get(o.id);
      if (o.rolle === 'inbox' || !v || v.uidnext !== o.uidnext || v.gesamt !== o.gesamt || v.ungelesen !== o.ungelesen || jetzt() - o.abgleich > 15 * 60000)
        await this.reihe(c => mailsAbgleichen(this, c, o.id, {})).catch(e => protokoll('Rundgang', o.pfad, e.message));
    }
    if (!this.warte?.usable) this.warteStarten();
    this.vorholen().catch(() => {});
  }
  // Inhalte der neuesten Mails (60 Tage) im Hintergrund holen, damit sie beim Antippen schon da sind.
  // Höchstens 20 je Rundgang, eine nach der anderen; sobald etwas anderes wartet, ist Schluss bis zum nächsten Rundgang.
  async vorholen() {
    if (this.holtVor || this.aus) return; this.holtVor = true;
    try {
      const l = S.alle(`SELECT m.id FROM mails m JOIN ordner o ON o.id=m.ordner LEFT JOIN inhalte i ON i.mail=m.id
        WHERE m.konto=? AND i.mail IS NULL AND m.groesse < 3145728 AND m.datum > ? AND o.rolle IN ('inbox','sent','archive','')
        ORDER BY m.datum DESC LIMIT 60`, this.id, jetzt() - 60 * 864e5).filter(z => !this.vorFehl.has(z.id)).slice(0, 20);
      for (const z of l) {
        if (this.aus || this.auftraege.length) break;
        await inhalt(z.id, { vorn: false }).catch(() => this.vorFehl.add(z.id));
      }
    } finally { this.holtVor = false; }
  }
  async trennen() {
    this.aus = true; clearInterval(this.takt); clearTimeout(this.neustart); clearTimeout(this.warteNeu);
    for (const t of this.geplant.values()) clearTimeout(t);
    try { await this.arbeit?.logout(); } catch {} try { await this.warte?.logout(); } catch {}
  }
}

export function fehlerText(e) {
  const m = String(e?.responseText || e?.message || e || '');
  if (e?.authenticationFailed || /auth|login|credentials|password/i.test(m)) return 'Anmeldung abgelehnt – Adresse oder (App-)Passwort prüfen.';
  if (/ENOTFOUND|EAI_AGAIN/.test(m)) return 'Server nicht gefunden.';
  if (/ECONNREFUSED|ETIMEDOUT|timeout/i.test(m)) return 'Server antwortet nicht.';
  if (/certificate|self.signed/i.test(m)) return 'Zertifikat des Servers ungültig.';
  return m.slice(0, 200) || 'Unbekannter Fehler';
}

// ---------- Ordner ----------
async function ordnerAbgleichen(v, c) {
  const l = await c.list({ statusQuery: { messages: true, unseen: true, uidNext: true, uidValidity: true } });
  const gesehen = new Set();
  for (const f of l) {
    let rolle = ROLLEN[f.specialUse] || '';
    if (!rolle) for (const [re, r] of NAMEN) if (re.test(f.name) && (r !== 'inbox' || f.path.toUpperCase() === 'INBOX')) { rolle = r; break; }
    if (f.path.toUpperCase() === 'INBOX') rolle = 'inbox';
    if (f.flags?.has('\\Important')) rolle = 'important';   // Gmail „Wichtig“: nur eine Sicht auf dieselben Mails
    const auswaehlbar = f.flags?.has('\\Noselect') || f.flags?.has('\\NonExistent') ? 0 : 1;
    const name = ANZEIGE[rolle] && !f.parentPath ? ANZEIGE[rolle] : f.name;
    const st = f.status || {};
    const alt = S.eine('SELECT id FROM ordner WHERE konto=? AND pfad=?', v.id, f.path);
    if (alt) S.los('UPDATE ordner SET name=?, rolle=?, trenner=?, gesamt=?, ungelesen=?, uidnext=?, auswaehlbar=? WHERE id=?',
      name, rolle, f.delimiter || '/', st.messages ?? 0, st.unseen ?? 0, Number(st.uidNext ?? 0), auswaehlbar, alt.id);
    else S.los('INSERT INTO ordner(konto, pfad, name, rolle, trenner, gesamt, ungelesen, uidnext, auswaehlbar) VALUES(?,?,?,?,?,?,?,?,?)',
      v.id, f.path, name, rolle, f.delimiter || '/', st.messages ?? 0, st.unseen ?? 0, Number(st.uidNext ?? 0), auswaehlbar);
    gesehen.add(f.path);
  }
  for (const o of S.alle('SELECT id, pfad FROM ordner WHERE konto=?', v.id)) if (!gesehen.has(o.pfad)) S.los('DELETE FROM ordner WHERE id=?', o.id);
  // Sichten (Gmail: Alle Nachrichten, Markiert, Wichtig) halten keine eigenen Mails im Speicher
  S.los("DELETE FROM mails WHERE konto=? AND ordner IN (SELECT id FROM ordner WHERE konto=? AND rolle IN ('all','flagged','important'))", v.id, v.id);
}

// ---------- Mails ----------
const ABFRAGE = { uid: true, flags: true, envelope: true, bodyStructure: true, internalDate: true, size: true,
  headers: ['references', 'list-unsubscribe', 'list-unsubscribe-post', 'list-id', 'precedence', 'auto-submitted'] };

function teile(knoten, aus = { text: null, html: null, anhaenge: [], inline: [] }) {
  if (!knoten) return aus;
  if (knoten.childNodes?.length) { for (const k of knoten.childNodes) teile(k, aus); return aus; }
  const typ = String(knoten.type || '').toLowerCase();
  const datei = knoten.dispositionParameters?.filename || knoten.parameters?.name || '';
  const anlage = knoten.disposition === 'attachment' || (datei && !typ.startsWith('text/')) || (!typ.startsWith('text/') && !typ.startsWith('multipart/') && typ !== 'message/delivery-status');
  const teil = knoten.part || '1';
  if (anlage) {
    const e = { teil, name: datei || (typ.startsWith('image/') ? 'Bild' : 'Anhang'), typ, groesse: knoten.size || 0, cid: String(knoten.id || '').replace(/[<>]/g, '') };
    if (e.cid && knoten.disposition !== 'attachment') aus.inline.push(e); else aus.anhaenge.push(e);
  } else if (typ === 'text/plain' && !aus.text) aus.text = { teil, kodierung: knoten.encoding, zeichensatz: knoten.parameters?.charset };
  else if (typ === 'text/html' && !aus.html) aus.html = { teil, kodierung: knoten.encoding, zeichensatz: knoten.parameters?.charset };
  return aus;
}

function kopf(m, name) {
  const h = m.headers?.toString('utf8') || '';
  const re = new RegExp(`^${name}:([^\\n]*(?:\\n[ \\t][^\\n]*)*)`, 'im');
  return (re.exec(h)?.[1] || '').replace(/\r?\n[ \t]+/g, ' ').trim();
}

function fadenBestimmen(msgid, antwortAuf, bezuege) {
  const refs = bezuege.match(/<[^>]+>/g) || [];
  if (antwortAuf) {
    const eltern = S.eine("SELECT faden FROM mails WHERE msgid=? AND faden != '' LIMIT 1", antwortAuf);
    if (eltern) return eltern.faden;
  }
  for (const r of refs) { const z = S.eine("SELECT faden FROM mails WHERE msgid=? AND faden != '' LIMIT 1", r); if (z) return z.faden; }
  return refs[0] || antwortAuf || msgid;
}

function eintragen(v, ordner, m, vorschau, eigeneAdressen) {
  const e = m.envelope || {};
  const msgid = e.messageId || `<uid-${ordner.id}-${m.uid}@post>`;
  const antwortAuf = String(e.inReplyTo || '').trim();
  const bezuege = kopf(m, 'references');
  const t = teile(m.bodyStructure);
  const von = adr(e.from?.[0]); const vonName = e.from?.[0]?.name || '';
  const lst = kopf(m, 'list-unsubscribe');
  const listeArt = lst || kopf(m, 'list-id') || /bulk|list/i.test(kopf(m, 'precedence')) ? 1 : 0;
  const listeInfo = lst ? JSON.stringify({ u: lst, post: kopf(m, 'list-unsubscribe-post') }) : (listeArt ? '{}' : '');
  const flags = m.flags || new Set();
  const datum = (e.date || m.internalDate || new Date()).getTime?.() || jetzt();
  const kat = ordner.rolle === 'inbox' ? kategorieRaten({ betreff: e.subject || '', vorschau, von, liste: !!listeInfo, anhaenge: t.anhaenge.map(a => a.name) }) : '';
  const faden = fadenBestimmen(msgid, antwortAuf, bezuege);
  const r = S.los(`INSERT INTO mails(konto, ordner, uid, msgid, betreff, von_name, von, an, cc, antwort_an, datum, gelesen, markiert, beantwortet, weitergeleitet, entwurf, groesse, vorschau, anhang, faden, antwort_auf, bezuege, liste, kategorie, struktur, neu)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(ordner, uid) DO NOTHING`,
    v.id, ordner.id, m.uid, msgid, e.subject || '', vonName, von, JSON.stringify(liste(e.to)), JSON.stringify(liste(e.cc)), adr(e.replyTo?.[0]) !== von ? adr(e.replyTo?.[0]) : '',
    datum, flags.has('\\Seen') ? 1 : 0, flags.has('\\Flagged') ? 1 : 0, flags.has('\\Answered') ? 1 : 0, flags.has('$Forwarded') ? 1 : 0, flags.has('\\Draft') ? 1 : 0,
    m.size || 0, vorschau, t.anhaenge.length ? 1 : 0, faden, antwortAuf, bezuege, listeInfo, kat, JSON.stringify(m.bodyStructure || {}), 0);
  if (!r.changes) return null;
  const id = Number(r.lastInsertRowid);
  const personen = [vonName, von, ...liste(e.to).flatMap(a => [a.name, a.adresse]), ...liste(e.cc).flatMap(a => [a.name, a.adresse])].join(' ');
  S.los('DELETE FROM suche WHERE rowid=?', id);
  S.los('INSERT INTO suche(rowid, betreff, personen, text) VALUES(?,?,?,?)', id, e.subject || '', personen, vorschau + ' ' + t.anhaenge.map(a => a.name).join(' '));
  // Kontakte merken (für Adressvorschläge)
  const merken = (a, feld) => { if (!a.adresse || eigeneAdressen.has(a.adresse)) return;
    S.los(`INSERT INTO kontakte(adresse, name, ${feld}, zuletzt) VALUES(?,?,1,?) ON CONFLICT(adresse) DO UPDATE SET ${feld}=${feld}+1, zuletzt=max(zuletzt, excluded.zuletzt), name=CASE WHEN excluded.name != '' THEN excluded.name ELSE name END`, a.adresse, a.name || '', datum); };
  if (ordner.rolle === 'sent') for (const a of [...liste(e.to), ...liste(e.cc)]) merken(a, 'von_mir');
  else if (von) merken({ adresse: von, name: vonName }, 'an_mich');
  return { id, von, vonName, betreff: e.subject || '', vorschau, gelesen: flags.has('\\Seen'), datum, kategorie: kat, liste: !!listeInfo };
}

async function vorschauHolen(c, nachrichten) {
  // je Nachricht den Textteil bestimmen, gleiche Teilnummern gemeinsam (nur die ersten 3 KB) holen
  const gruppen = new Map(); const aus = new Map();
  for (const m of nachrichten) {
    const t = teile(m.bodyStructure); const z = t.text || t.html; if (!z) continue;
    const k = z.teil; if (!gruppen.has(k)) gruppen.set(k, []); gruppen.get(k).push({ m, z, html: !t.text });
  }
  for (const [teil, l] of gruppen) {
    for (let i = 0; i < l.length; i += 200) {
      const stueck = l.slice(i, i + 200); const nachUid = new Map(stueck.map(x => [x.m.uid, x]));
      try {
        for await (const r of c.fetch(stueck.map(x => x.m.uid).join(','), { uid: true, bodyParts: [{ key: teil, start: 0, maxLength: 3000 }] }, { uid: true })) {
          const x = nachUid.get(r.uid); if (!x) continue;
          const buf = r.bodyParts?.get(teil) || [...(r.bodyParts?.values() || [])][0];
          if (!buf) continue;
          let s = dekodieren(buf, x.z.kodierung, x.z.zeichensatz);
          if (x.html) s = htmlZuText(s);
          aus.set(r.uid, vorschauAus(s));
        }
      } catch (e) { protokoll('Vorschau', e.message); }
    }
  }
  return aus;
}

export function flaggenEintragen(ordnerId, uid, flags) {
  if (!flags) return;
  const r = S.los('UPDATE mails SET gelesen=?, markiert=?, beantwortet=?, weitergeleitet=? WHERE ordner=? AND uid=?',
    flags.has('\\Seen') ? 1 : 0, flags.has('\\Flagged') ? 1 : 0, flags.has('\\Answered') ? 1 : 0, flags.has('$Forwarded') ? 1 : 0, ordnerId, uid);
  if (r.changes) ereignisse.emit('mails', { ordner: ordnerId });
}

async function mailsAbgleichen(v, c, ordnerId, { erst = false, aelter = false } = {}) {
  const ordner = S.eine('SELECT * FROM ordner WHERE id=?', ordnerId);
  if (!ordner || !ordner.auswaehlbar) return;
  const k = v.konto();
  const eigene = new Set([k.adresse, ...JSON.parse(k.aliasse || '[]').map(a => (a.adresse || a).toLowerCase())]);
  const lock = await c.getMailboxLock(ordner.pfad);
  const neue = [];
  try {
    const mb = c.mailbox;
    if (String(mb.uidValidity) !== ordner.uidvalidity) {
      if (ordner.uidvalidity) S.los('DELETE FROM mails WHERE ordner=?', ordner.id);
      S.los('UPDATE ordner SET uidvalidity=?, aelteste=0, komplett=0 WHERE id=?', String(mb.uidValidity), ordner.id);
    }
    const st = S.eine('SELECT min(uid) AS min, max(uid) AS max, count(*) AS n FROM mails WHERE ordner=?', ordner.id);
    let bereich = null;
    if (aelter) {
      if (!st.min || st.min <= 1) { S.los('UPDATE ordner SET komplett=1 WHERE id=?', ordner.id); return; }
      const uids = (await c.search({ uid: `1:${st.min - 1}` }, { uid: true })) || [];
      if (!uids.length) { S.los('UPDATE ordner SET komplett=1 WHERE id=?', ordner.id); return; }
      bereich = uids.slice(-NACHLADEN).join(',');
      if (uids.length <= NACHLADEN) S.los('UPDATE ordner SET komplett=1 WHERE id=?', ordner.id);
    } else if (!st.n) {
      if (mb.exists) {
        const menge = +process.env.POST_ERSTE || (ERSTE_MENGE[ordner.rolle] ?? ERSTE_MENGE['']);   // POST_ERSTE nur für Tests (Nachladen prüfen)
        const von = Math.max(1, mb.exists - menge + 1);
        bereich = { seq: `${von}:*` };
        if (von === 1) S.los('UPDATE ordner SET komplett=1 WHERE id=?', ordner.id);
      }
    } else {
      // vorhandene: Flaggen + gelöschte in einem Rutsch
      const da = new Map();
      for await (const m of c.fetch(`${st.min}:*`, { uid: true, flags: true }, { uid: true })) da.set(m.uid, m.flags);
      const weg = [];
      S.transaktion(() => {
        for (const z of S.alle('SELECT id, uid, gelesen, markiert, beantwortet, weitergeleitet FROM mails WHERE ordner=?', ordner.id)) {
          const f = da.get(z.uid);
          if (!f) { weg.push(z.id); continue; }
          const n = [f.has('\\Seen') ? 1 : 0, f.has('\\Flagged') ? 1 : 0, f.has('\\Answered') ? 1 : 0, f.has('$Forwarded') ? 1 : 0];
          if (n[0] !== z.gelesen || n[1] !== z.markiert || n[2] !== z.beantwortet || n[3] !== z.weitergeleitet)
            S.los('UPDATE mails SET gelesen=?, markiert=?, beantwortet=?, weitergeleitet=? WHERE id=?', ...n, z.id);
        }
        for (const id of weg) { S.los('DELETE FROM mails WHERE id=?', id); S.los('DELETE FROM suche WHERE rowid=?', id); }
      });
      const hoeher = [...da.keys()].filter(u => u > st.max);
      if (hoeher.length) bereich = hoeher.join(',');
    }
    if (bereich) {
      const roh = [];
      const opt = typeof bereich === 'object' ? {} : { uid: true };
      for await (const m of c.fetch(typeof bereich === 'object' ? bereich.seq : bereich, ABFRAGE, opt)) roh.push(m);
      const vorschau = await vorschauHolen(c, roh);
      S.transaktion(() => {
        for (const m of roh) { const n = eintragen(v, ordner, m, vorschau.get(m.uid) || '', eigene); if (n && !erst && !aelter) neue.push(n); }
      });
    }
    S.los('UPDATE ordner SET abgleich=?, gesamt=?, uidnext=?, ungelesen=(SELECT count(*) FROM mails WHERE ordner=? AND gelesen=0) WHERE id=?',
      jetzt(), mb.exists, Number(mb.uidNext || 0), ordner.id, ordner.id);
  } finally { lock.release(); }
  ereignisse.emit('mails', { ordner: ordner.id, konto: v.id });
  if (neue.length && ordner.rolle === 'inbox') ereignisse.emit('neu', { konto: v.id, ordner: ordner.id, mails: neue });
}

// ---------- Konten ohne IMAP (Müllmail): eigene Wege, hier nur die Weichen ----------
export const fremd = {};   // anbieter → { starten, stoppen, zustand, jetzt, gelesen, loeschen, teil }
const fremdVon = kontoId => fremd[S.eine('SELECT anbieter FROM konten WHERE id=?', kontoId)?.anbieter] || null;

// ---------- Öffentliche Schnittstelle ----------
export function konten() { return S.alle('SELECT * FROM konten ORDER BY reihe, id'); }
export function zustand(id) { const f = fremdVon(id); if (f) return f.zustand(id); const v = verbindungen.get(id); return v ? { zustand: v.zustand, fehler: v.fehler, push: !!v.warte?.usable } : { zustand: 'aus', fehler: '', push: false }; }
export async function alleStarten() { for (const k of konten()) if (k.aktiv) kontoStarten(k.id); }
export function kontoStarten(id) {
  const f = fremdVon(id); if (f) return f.starten(id);
  verbindungen.get(id)?.trennen();
  const v = new Verbindung({ id }); verbindungen.set(id, v); v.starten();
  return v;
}
export async function kontoStoppen(id) { const f = fremdVon(id); if (f) return f.stoppen(id); await verbindungen.get(id)?.trennen(); verbindungen.delete(id); }
function verb(id) { const v = verbindungen.get(id); if (!v) throw Object.assign(new Error('Konto ist nicht verbunden'), { code: 409 }); return v; }

export async function pruefen(daten) {
  const c = new ImapFlow({ host: daten.imap_host, port: +daten.imap_port, secure: !!+daten.imap_tls, auth: daten.accessToken ? { user: daten.benutzer, accessToken: daten.accessToken } : { user: daten.benutzer, pass: daten.passwort }, logger: false,
    connectionTimeout: 15000, greetingTimeout: 10000, tls: { rejectUnauthorized: !lokal(daten.imap_host) } });
  c.on('error', () => {});
  try { await c.connect(); const l = await c.list(); await c.logout(); return { ok: true, ordner: l.length }; }
  catch (e) { try { c.close(); } catch {} return { ok: false, fehler: fehlerText(e) }; }
}

export function abgleichen(kontoId, ordnerId) {
  const f = fremdVon(kontoId); if (f) return f.jetzt(kontoId);
  const v = verb(kontoId);
  if (ordnerId) return v.reihe(c => mailsAbgleichen(v, c, ordnerId, {}), true);
  return v.rundgang();
}
export function aelterLaden(ordnerId) {
  const o = S.eine('SELECT * FROM ordner WHERE id=?', ordnerId); if (!o) return;
  const v = verb(o.konto);
  return v.reihe(c => mailsAbgleichen(v, c, o.id, { aelter: true }), true);
}
// Gruppiert Mail-IDs nach Ordner
function nachOrdner(ids) {
  const g = new Map();
  for (const id of ids) { const m = S.eine('SELECT m.id, m.uid, m.ordner, m.konto, o.pfad, o.rolle FROM mails m JOIN ordner o ON o.id=m.ordner WHERE m.id=?', id); if (!m) continue;
    if (!g.has(m.ordner)) g.set(m.ordner, { ordner: m.ordner, konto: m.konto, pfad: m.pfad, rolle: m.rolle, uids: [], ids: [] });
    g.get(m.ordner).uids.push(m.uid); g.get(m.ordner).ids.push(m.id); }
  return [...g.values()];
}
const FLAG = { gelesen: '\\Seen', markiert: '\\Flagged', beantwortet: '\\Answered', weitergeleitet: '$Forwarded' };
export async function flaggen(ids, feld, an) {
  const flag = FLAG[feld]; if (!flag) throw Object.assign(new Error('Unbekannt'), { code: 400 });
  for (const g of nachOrdner(ids)) {
    S.los(`UPDATE mails SET ${feld}=? WHERE id IN (${g.ids.map(() => '?').join(',')})`, an ? 1 : 0, ...g.ids);
    const f = fremdVon(g.konto);
    if (f) { if (feld === 'gelesen') f.gelesen(g.konto, g.ids, an); S.los('UPDATE ordner SET ungelesen=(SELECT count(*) FROM mails WHERE ordner=? AND gelesen=0) WHERE id=?', g.ordner, g.ordner); ereignisse.emit('mails', { ordner: g.ordner, konto: g.konto }); continue; }
    const v = verb(g.konto);
    await v.reihe(async c => {
      const lock = await c.getMailboxLock(g.pfad);
      try { if (an) await c.messageFlagsAdd(g.uids.join(','), [flag], { uid: true }); else await c.messageFlagsRemove(g.uids.join(','), [flag], { uid: true }); }
      finally { lock.release(); }
    });
    S.los('UPDATE ordner SET ungelesen=(SELECT count(*) FROM mails WHERE ordner=? AND gelesen=0) WHERE id=?', g.ordner, g.ordner);
    ereignisse.emit('mails', { ordner: g.ordner, konto: g.konto });
  }
}
export function rollenOrdner(konto, rolle) { return S.eine('SELECT * FROM ordner WHERE konto=? AND rolle=? ORDER BY length(pfad) LIMIT 1', konto, rolle); }
// Verschieben: ziel = Ordner-ID oder Rolle ('archive','trash','junk','inbox')
export async function verschieben(ids, ziel) {
  for (const g of nachOrdner(ids)) {
    // Wegwerf-Postfächer haben keine Ordner: wegräumen heißt löschen
    const f = fremdVon(g.konto); if (f) { if (f.verschieben) await f.verschieben(g.konto, g.ids, ziel); else await f.loeschen(g.konto, g.ids); ereignisse.emit('mails', { konto: g.konto }); continue; }
    let zo = typeof ziel === 'number' ? S.eine('SELECT * FROM ordner WHERE id=? AND konto=?', ziel, g.konto) : rollenOrdner(g.konto, ziel);
    if (!zo && ziel === 'archive') zo = rollenOrdner(g.konto, 'all');   // Gmail: Archivieren = nur noch in „Alle Nachrichten“
    if (!zo && ziel === 'archive') {   // Kein Archiv-Ordner: anlegen (wie Apple Mail)
      const v = verb(g.konto); await v.reihe(async c => { await c.mailboxCreate('Archive').catch(() => {}); await ordnerAbgleichen(v, c); });
      zo = S.eine("SELECT * FROM ordner WHERE konto=? AND pfad='Archive'", g.konto);
      if (zo && !zo.rolle) S.los("UPDATE ordner SET rolle='archive', name='Archiv' WHERE id=?", zo.id);
    }
    if (!zo) throw Object.assign(new Error('Zielordner fehlt in diesem Konto'), { code: 400 });
    if (zo.id === g.ordner) continue;
    const v = verb(g.konto);
    for (const id of g.ids) { S.los('DELETE FROM mails WHERE id=?', id); S.los('DELETE FROM suche WHERE rowid=?', id); }
    ereignisse.emit('mails', { ordner: g.ordner, konto: g.konto });
    await v.reihe(async c => {
      const lock = await c.getMailboxLock(g.pfad);
      try { await c.messageMove(g.uids.join(','), zo.pfad, { uid: true }); } finally { lock.release(); }
      if (zo.rolle !== 'all') await mailsAbgleichen(v, c, zo.id, {});
      await mailsAbgleichen(v, c, g.ordner, {});
    });
  }
}
// Löschen: in den Papierkorb; liegt sie schon dort (oder gibt es keinen), endgültig
export async function loeschen(ids, { endgueltig = false } = {}) {
  for (const g of nachOrdner(ids)) {
    const f = fremdVon(g.konto); if (f) { await f.loeschen(g.konto, g.ids); ereignisse.emit('mails', { ordner: g.ordner, konto: g.konto }); continue; }
    const pk = rollenOrdner(g.konto, 'trash');
    if (!endgueltig && pk && pk.id !== g.ordner) { await verschieben(g.ids, 'trash'); continue; }
    const v = verb(g.konto);
    for (const id of g.ids) { S.los('DELETE FROM mails WHERE id=?', id); S.los('DELETE FROM suche WHERE rowid=?', id); }
    await v.reihe(async c => { const lock = await c.getMailboxLock(g.pfad); try { await c.messageDelete(g.uids.join(','), { uid: true }); } finally { lock.release(); } });
    ereignisse.emit('mails', { ordner: g.ordner, konto: g.konto });
  }
}
export async function papierkorbLeeren(konto) {
  const pk = rollenOrdner(konto, 'trash'); if (!pk) return;
  const v = verb(konto);
  await v.reihe(async c => { const lock = await c.getMailboxLock(pk.pfad); try { await c.messageDelete('1:*'); } finally { lock.release(); } });
  S.los('DELETE FROM suche WHERE rowid IN (SELECT id FROM mails WHERE ordner=?)', pk.id); S.los('DELETE FROM mails WHERE ordner=?', pk.id);
  ereignisse.emit('mails', { ordner: pk.id, konto });
}
export async function ordnerAnlegen(konto, name, eltern) {
  const v = verb(konto);
  const e = eltern ? S.eine('SELECT * FROM ordner WHERE id=? AND konto=?', eltern, konto) : null;
  const pfad = e ? e.pfad + e.trenner + name : name;
  await v.reihe(async c => { await c.mailboxCreate(pfad); await ordnerAbgleichen(v, c); });
  ereignisse.emit('konto', { konto });
}
export async function ordnerUmbenennen(id, name) {
  const o = S.eine('SELECT * FROM ordner WHERE id=?', id); if (!o || o.rolle) throw Object.assign(new Error('Dieser Ordner lässt sich nicht umbenennen'), { code: 400 });
  const v = verb(o.konto); const teile2 = o.pfad.split(o.trenner); teile2[teile2.length - 1] = name;
  await v.reihe(async c => { await c.mailboxRename(o.pfad, teile2.join(o.trenner)); await ordnerAbgleichen(v, c); });
  ereignisse.emit('konto', { konto: o.konto });
}
export async function ordnerLoeschen(id) {
  const o = S.eine('SELECT * FROM ordner WHERE id=?', id); if (!o || o.rolle) throw Object.assign(new Error('Dieser Ordner lässt sich nicht löschen'), { code: 400 });
  const v = verb(o.konto);
  await v.reihe(async c => { await c.mailboxDelete(o.pfad); await ordnerAbgleichen(v, c); });
  ereignisse.emit('konto', { konto: o.konto });
}

// Inhalt einer Mail (einmal holen, dann aus dem Speicher)
export async function inhalt(id, { vorn = true } = {}) {
  const kf = S.eine('SELECT konto FROM mails WHERE id=?', id); const ff = kf && fremdVon(kf.konto);
  if (ff?.inhalt) return ff.inhalt(kf.konto, id);
  const da = S.eine('SELECT * FROM inhalte WHERE mail=?', id);
  if (da) return da;
  const m = S.eine('SELECT m.*, o.pfad FROM mails m JOIN ordner o ON o.id=m.ordner WHERE m.id=?', id);
  if (!m) throw Object.assign(new Error('Mail nicht gefunden'), { code: 404 });
  const v = verb(m.konto);
  const struktur = JSON.parse(m.struktur || '{}');
  const t = teile(struktur);
  let text = '', html = '', koepfe = {};
  await v.reihe(async c => {
    const lock = await c.getMailboxLock(m.pfad);
    try {
      if (m.groesse < 6 * 1024 * 1024) {
        const r = await c.fetchOne(String(m.uid), { uid: true, source: true }, { uid: true });
        if (!r?.source) throw Object.assign(new Error('Mail liegt nicht mehr auf dem Server'), { code: 410 });
        const p = await simpleParser(r.source, { skipImageLinks: true, skipTextToHtml: true, skipTextLinks: true });
        text = p.text || ''; html = typeof p.html === 'string' ? p.html : '';
        // cid-Verweise auf eigene Teile umbiegen (mailparser hat sie ggf. schon eingebettet)
        for (const [k, val] of p.headers) if (['list-unsubscribe', 'list-unsubscribe-post', 'reply-to', 'x-mailer', 'disposition-notification-to', 'authentication-results'].includes(k)) koepfe[k] = typeof val === 'string' ? val : (val?.text || JSON.stringify(val));
      } else {
        for (const [feld, z] of [['text', t.text], ['html', t.html]]) {
          if (!z) continue;
          const r = await c.fetchOne(String(m.uid), { uid: true, bodyParts: [{ key: z.teil, start: 0, maxLength: 4 * 1024 * 1024 }] }, { uid: true });
          const buf = r?.bodyParts?.get(z.teil) || [...(r?.bodyParts?.values() || [])][0]; if (!buf) continue;
          const s = dekodieren(buf, z.kodierung, z.zeichensatz);
          if (feld === 'text') text = s; else html = s;
        }
      }
    } finally { lock.release(); }
  }, vorn);
  const anhaenge = [...t.anhaenge, ...t.inline.map(a => ({ ...a, inline: true }))];
  // Wurde die Mail gelöscht oder verschoben, während ihr Inhalt geholt wurde, gibt es nichts mehr zu sichern
  if (!S.eine('SELECT 1 FROM mails WHERE id=?', id)) throw Object.assign(new Error('Mail nicht gefunden'), { code: 404 });
  S.los('INSERT OR REPLACE INTO inhalte(mail, text, html, anhaenge, koepfe, zeit) VALUES(?,?,?,?,?,?)', id, text, html, JSON.stringify(anhaenge), JSON.stringify(koepfe), jetzt());
  // Volltext ergänzen
  const z = S.eine('SELECT betreff, von_name, von, an, cc FROM mails WHERE id=?', id);
  if (z) { S.los('DELETE FROM suche WHERE rowid=?', id); S.los('INSERT INTO suche(rowid, betreff, personen, text) VALUES(?,?,?,?)', id, z.betreff, [z.von_name, z.von, z.an, z.cc].join(' '), (text || htmlZuText(html)).slice(0, 200000) + ' ' + anhaenge.map(a => a.name).join(' ')); }
  return S.eine('SELECT * FROM inhalte WHERE mail=?', id);
}
// Einen Teil (Anhang, eingebettetes Bild) holen. Die Kodierung kommt aus der gespeicherten Struktur der Mail
// (manche Server liefern für verschachtelte Teile keine brauchbaren Teil-Kopfzeilen), dekodiert wird hier.
function teilKnoten(k, teil) { if (!k) return null; if ((k.part || '1') === teil && !k.childNodes?.length) return k; for (const c of k.childNodes || []) { const r = teilKnoten(c, teil); if (r) return r; } return null; }
export async function teilHolen(id, teil, ziel) {
  const m = S.eine('SELECT m.*, o.pfad FROM mails m JOIN ordner o ON o.id=m.ordner WHERE m.id=?', id);
  if (!m) throw Object.assign(new Error('Mail nicht gefunden'), { code: 404 });
  const f = fremdVon(m.konto); if (f) return ziel(await f.teil(m.konto, id, teil));
  const knoten = teilKnoten(JSON.parse(m.struktur || '{}'), teil);
  const v = verb(m.konto);
  const roh = await v.reihe(async c => {
    const lock = await c.getMailboxLock(m.pfad);
    try { const r = await c.fetchOne(String(m.uid), { uid: true, bodyParts: [teil] }, { uid: true }); return r?.bodyParts?.get(teil) || [...(r?.bodyParts?.values() || [])][0] || null; }
    finally { lock.release(); }
  }, true);
  if (!roh) throw Object.assign(new Error('Anhang liegt nicht mehr auf dem Server'), { code: 410 });
  const kod = String(knoten?.encoding || '').toLowerCase();
  const daten = kod === 'base64' ? Buffer.from(roh.toString('latin1').replace(/[^A-Za-z0-9+/=]/g, ''), 'base64') : kod === 'quoted-printable' ? libqp.decode(roh.toString('latin1')) : roh;
  await ziel({ content: Readable.from([daten]), daten });
}
export async function quelle(id) {
  const m = S.eine('SELECT m.*, o.pfad FROM mails m JOIN ordner o ON o.id=m.ordner WHERE m.id=?', id);
  if (!m) throw Object.assign(new Error('Mail nicht gefunden'), { code: 404 });
  if (fremdVon(m.konto)) throw Object.assign(new Error('Für Wegwerf-Mails gibt es kein Original'), { code: 404 });
  const v = verb(m.konto);
  return v.reihe(async c => { const lock = await c.getMailboxLock(m.pfad); try { return (await c.fetchOne(String(m.uid), { uid: true, source: true }, { uid: true }))?.source; } finally { lock.release(); } }, true);
}
// Ablegen (gesendete Mail, Entwurf)
export async function ablegen(konto, rolle, roh, flags) {
  const o = rollenOrdner(konto, rolle); if (!o) return null;
  const v = verb(konto);
  return v.reihe(async c => { const r = await c.append(o.pfad, roh, flags); await mailsAbgleichen(v, c, o.id, {}); return r?.uid || null; });
}
export async function entwurfEntfernen(konto, uid) {
  const o = rollenOrdner(konto, 'drafts'); if (!o || !uid) return;
  const v = verb(konto);
  await v.reihe(async c => { const lock = await c.getMailboxLock(o.pfad); try { await c.messageDelete(String(uid), { uid: true }); } finally { lock.release(); } });
  S.los('DELETE FROM mails WHERE ordner=? AND uid=?', o.id, uid);
  ereignisse.emit('mails', { ordner: o.id, konto });
}
// Liegt eine gesendete Mail schon im Gesendet-Ordner? (iCloud/Gmail legen selbst ab)
export async function gesendetDa(konto, msgid) {
  const o = rollenOrdner(konto, 'sent'); if (!o) return true;
  const v = verb(konto);
  return v.reihe(async c => {
    const lock = await c.getMailboxLock(o.pfad);
    try { const r = await c.search({ header: { 'message-id': msgid } }, { uid: true }); return !!r?.length; } finally { lock.release(); }
  });
}
// Suche auf dem Server (ganzer Ordner, auch ältere Mails, die noch nicht im Speicher sind)
export async function serverSuche(kontoId, ordnerId, text) {
  const o = S.eine('SELECT * FROM ordner WHERE id=? AND konto=?', ordnerId, kontoId); if (!o) return [];
  const v = verb(kontoId);
  return v.reihe(async c => {
    const lock = await c.getMailboxLock(o.pfad);
    try {
      const uids = ((await c.search({ text }, { uid: true })) || []).slice(-150);
      const fehlen = uids.filter(u => !S.eine('SELECT 1 FROM mails WHERE ordner=? AND uid=?', o.id, u));
      if (fehlen.length) {
        const k = v.konto(); const eigene = new Set([k.adresse]);
        const roh = []; for await (const m of c.fetch(fehlen.join(','), ABFRAGE, { uid: true })) roh.push(m);
        const vs = await vorschauHolen(c, roh);
        S.transaktion(() => { for (const m of roh) eintragen(v, o, m, vs.get(m.uid) || '', eigene); });
      }
      return uids.map(u => S.eine('SELECT id FROM mails WHERE ordner=? AND uid=?', o.id, u)?.id).filter(Boolean);
    } finally { lock.release(); }
  });
}
