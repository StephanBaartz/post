// Lokaler Zwischenspeicher (SQLite, eingebaut in Node): Konten, Ordner, Kopfzeilen, Inhalte, Volltext, Erinnerungen, Warteschlange.
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';

export let db;
export function oeffnen(daten) {
  db = new DatabaseSync(path.join(daten, 'post.db'));
  db.exec(`
  PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=4000;
  CREATE TABLE IF NOT EXISTS konten (
    id INTEGER PRIMARY KEY, adresse TEXT NOT NULL, anzeigename TEXT NOT NULL DEFAULT '', bezeichnung TEXT NOT NULL DEFAULT '',
    farbe TEXT NOT NULL DEFAULT '#007aff', anbieter TEXT NOT NULL DEFAULT '',
    imap_host TEXT NOT NULL, imap_port INTEGER NOT NULL DEFAULT 993, imap_tls INTEGER NOT NULL DEFAULT 1,
    smtp_host TEXT NOT NULL, smtp_port INTEGER NOT NULL DEFAULT 587, smtp_tls INTEGER NOT NULL DEFAULT 0,
    benutzer TEXT NOT NULL, passwort TEXT NOT NULL, aliasse TEXT NOT NULL DEFAULT '[]', signatur TEXT NOT NULL DEFAULT '',
    aktiv INTEGER NOT NULL DEFAULT 1, reihe INTEGER NOT NULL DEFAULT 0, mitteilungen INTEGER NOT NULL DEFAULT 1,
    gesendet_selbst INTEGER, angelegt INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS ordner (
    id INTEGER PRIMARY KEY, konto INTEGER NOT NULL REFERENCES konten(id) ON DELETE CASCADE, pfad TEXT NOT NULL, name TEXT NOT NULL,
    rolle TEXT NOT NULL DEFAULT '', trenner TEXT NOT NULL DEFAULT '/', uidvalidity TEXT NOT NULL DEFAULT '', uidnext INTEGER NOT NULL DEFAULT 0,
    modseq TEXT NOT NULL DEFAULT '', gesamt INTEGER NOT NULL DEFAULT 0, ungelesen INTEGER NOT NULL DEFAULT 0, aelteste INTEGER NOT NULL DEFAULT 0,
    komplett INTEGER NOT NULL DEFAULT 0, abgleich INTEGER NOT NULL DEFAULT 0, auswaehlbar INTEGER NOT NULL DEFAULT 1,
    UNIQUE(konto, pfad)
  );
  CREATE TABLE IF NOT EXISTS mails (
    id INTEGER PRIMARY KEY, konto INTEGER NOT NULL REFERENCES konten(id) ON DELETE CASCADE, ordner INTEGER NOT NULL REFERENCES ordner(id) ON DELETE CASCADE,
    uid INTEGER NOT NULL, msgid TEXT NOT NULL DEFAULT '', betreff TEXT NOT NULL DEFAULT '', von_name TEXT NOT NULL DEFAULT '', von TEXT NOT NULL DEFAULT '',
    an TEXT NOT NULL DEFAULT '[]', cc TEXT NOT NULL DEFAULT '[]', antwort_an TEXT NOT NULL DEFAULT '', datum INTEGER NOT NULL DEFAULT 0,
    gelesen INTEGER NOT NULL DEFAULT 0, markiert INTEGER NOT NULL DEFAULT 0, beantwortet INTEGER NOT NULL DEFAULT 0, weitergeleitet INTEGER NOT NULL DEFAULT 0, entwurf INTEGER NOT NULL DEFAULT 0,
    groesse INTEGER NOT NULL DEFAULT 0, vorschau TEXT NOT NULL DEFAULT '', anhang INTEGER NOT NULL DEFAULT 0, faden TEXT NOT NULL DEFAULT '',
    antwort_auf TEXT NOT NULL DEFAULT '', bezuege TEXT NOT NULL DEFAULT '', liste TEXT NOT NULL DEFAULT '', kategorie TEXT NOT NULL DEFAULT '',
    struktur TEXT NOT NULL DEFAULT '', neu INTEGER NOT NULL DEFAULT 0,
    UNIQUE(ordner, uid)
  );
  CREATE INDEX IF NOT EXISTS mails_datum ON mails(ordner, datum DESC);
  CREATE INDEX IF NOT EXISTS mails_faden ON mails(faden);
  CREATE INDEX IF NOT EXISTS mails_msgid ON mails(msgid);
  CREATE INDEX IF NOT EXISTS mails_von ON mails(von);
  CREATE TABLE IF NOT EXISTS inhalte (mail INTEGER PRIMARY KEY REFERENCES mails(id) ON DELETE CASCADE, text TEXT NOT NULL DEFAULT '', html TEXT NOT NULL DEFAULT '',
    anhaenge TEXT NOT NULL DEFAULT '[]', koepfe TEXT NOT NULL DEFAULT '{}', zeit INTEGER NOT NULL);
  CREATE VIRTUAL TABLE IF NOT EXISTS suche USING fts5(betreff, personen, text, tokenize="unicode61 remove_diacritics 2");
  CREATE TRIGGER IF NOT EXISTS mails_weg AFTER DELETE ON mails BEGIN DELETE FROM suche WHERE rowid=old.id; DELETE FROM inhalte WHERE mail=old.id; END;
  CREATE TABLE IF NOT EXISTS spaeter (msgid TEXT NOT NULL, konto INTEGER NOT NULL, bis INTEGER NOT NULL, art TEXT NOT NULL DEFAULT 'spaeter', faden TEXT NOT NULL DEFAULT '',
    betreff TEXT NOT NULL DEFAULT '', erledigt INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(msgid, konto, art));
  CREATE TABLE IF NOT EXISTS ausgang (id INTEGER PRIMARY KEY, konto INTEGER NOT NULL, daten TEXT NOT NULL, senden_um INTEGER NOT NULL, zustand TEXT NOT NULL DEFAULT 'wartet',
    fehler TEXT NOT NULL DEFAULT '', angelegt INTEGER NOT NULL, gesendet INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS entwuerfe (id TEXT PRIMARY KEY, konto INTEGER, daten TEXT NOT NULL, geaendert INTEGER NOT NULL, server_uid INTEGER NOT NULL DEFAULT 0, server_msgid TEXT NOT NULL DEFAULT '');
  CREATE TABLE IF NOT EXISTS kontakte (adresse TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', an_mich INTEGER NOT NULL DEFAULT 0, von_mir INTEGER NOT NULL DEFAULT 0, zuletzt INTEGER NOT NULL DEFAULT 0,
    vip INTEGER NOT NULL DEFAULT 0, gesperrt INTEGER NOT NULL DEFAULT 0, bilder INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS stumm (faden TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS vorlagen (id INTEGER PRIMARY KEY, name TEXT NOT NULL, betreff TEXT NOT NULL DEFAULT '', text TEXT NOT NULL, reihe INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS einstellungen (schluessel TEXT PRIMARY KEY, wert TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS push_abos (endpunkt TEXT PRIMARY KEY, daten TEXT NOT NULL, geraet TEXT NOT NULL DEFAULT '', angelegt INTEGER NOT NULL);
  `);
  db.exec('DELETE FROM suche WHERE rowid NOT IN (SELECT id FROM mails)');
  return db;
}
export const alle = (sql, ...p) => db.prepare(sql).all(...p);
export const eine = (sql, ...p) => db.prepare(sql).get(...p);
export const los = (sql, ...p) => db.prepare(sql).run(...p);
export function transaktion(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}
const STANDARD = {
  thema: 'system', faeden: true, vorschauZeilen: 2, rueckgaengigSek: 10, bilderLaden: 'proxy', wischLinks: 'archiv', wischRechts: 'gelesen',
  kategorien: true, nachfassenTage: 3, mailsDunkel: true, pdfVorschau: true, mitteilungenNurVip: false, kiAn: true, kiName: '', kiUeberMich: '', ablageOrdner: 'Rechnungen',
  absenderbilder: true, grossAlsLinkMB: 20, wolkeOrdner: '/Dokumente', seitenleiste: null,   // 2.13.0
};
export function einstellung(k) {
  const z = eine('SELECT wert FROM einstellungen WHERE schluessel=?', k);
  return z ? JSON.parse(z.wert) : STANDARD[k];
}
export function einstellungen() {
  const o = { ...STANDARD };
  for (const z of alle('SELECT * FROM einstellungen')) { if (k(z.schluessel)) o[z.schluessel] = JSON.parse(z.wert); }
  return o;
  function k(s) { return !s.startsWith('_'); }
}
export function einstellungSetzen(k, v) {
  los('INSERT INTO einstellungen(schluessel, wert) VALUES(?, ?) ON CONFLICT(schluessel) DO UPDATE SET wert=excluded.wert', k, JSON.stringify(v));
}
