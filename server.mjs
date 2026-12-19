// Post – eigener Mail-Client als Web-App für den eigenen Server (gedacht für den Betrieb hinter Tailscale oder einem HTTPS-Proxy).
// IMAP/SMTP-Zugänge liegen verschlüsselt in daten/post.db (Schlüssel daten/geheim.key, 600). Der Browser sieht nie ein Passwort.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import * as S from './lib/speicher.mjs';
import * as G from './lib/geheim.mjs';
import * as A from './lib/abgleich.mjs';
import * as SE from './lib/senden.mjs';
import * as P from './lib/push.mjs';
import * as KI from './lib/ki.mjs';
// Eigene Erweiterung, nicht Teil der allgemeinen Fassung: ordnet Absender Schülern/Eltern zu. Fehlt die Datei, bleibt die Funktion aus.
const SCH = await import('./lib/schueler.mjs').catch(() => ({ alle: () => [], zu: () => null, fehlt: true }));
import { erkennen, anbieterListe } from './lib/erkennen.mjs';
import * as PR from './lib/proton.mjs';
import * as WE from './lib/wegwerf.mjs';
import * as AN from './lib/anhang.mjs';
import * as TU from './lib/tuta.mjs';
import * as ZU from './lib/zugang.mjs';
import * as AB from './lib/absender.mjs';
import net from 'node:net';
import { aufbereiten, bildHolen } from './lib/html.mjs';
import * as RG from './lib/regeln.mjs';
import * as WO from './lib/wolke.mjs';
import * as PH from './lib/phishing.mjs';
import * as EI from './lib/einladung.mjs';
import * as AB2 from './lib/absenderbild.mjs';
import * as AS from './lib/assistent.mjs';
import { mailPdf, dateiname } from './lib/mailpdf.mjs';
import { htmlZuText, betreffKern } from './lib/text.mjs';

const HIER = path.dirname(fileURLToPath(import.meta.url));
const DATEN = process.env.POST_DATEN || path.join(HIER, 'daten');
fs.mkdirSync(DATEN, { recursive: true, mode: 0o700 });
const CFG = (() => { try { return JSON.parse(fs.readFileSync(path.join(DATEN, 'config.json'), 'utf8')); } catch { return {}; } })();
const PORT = +(process.env.PORT || CFG.port || 8783);
const NC = (CFG.nextcloud || '').replace(/\/$/, '');   // leer = eigene Anmeldung mit einem Passwort (daten/zugang.json)
const ERLAUBT = new Set((CFG.erlaubt || []).map(s => s.toLowerCase()));   // Nextcloud-Konten, die sich anmelden dürfen
const VERSION = fs.readFileSync(path.join(HIER, 'public', 'version.txt'), 'utf8').trim();
const TAGE = 90;
// Öffentliche Adresse der App (für die Google-Anmeldung). Leer = aus der Anfrage ablesen.
const BASIS = (process.env.POST_BASIS || CFG.basis || '').replace(/\/$/, '');
const basisVon = req => BASIS || `${String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim()}://${String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim()}`;
const ueberHttps = req => String(req.headers['x-forwarded-proto'] || '').includes('https') || !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(String(req.headers.host || ''));
const keks = (req, sid, dauer) => `post_sid=${sid}; Path=/; HttpOnly;${ueberHttps(req) ? ' Secure;' : ''} SameSite=Lax; Max-Age=${dauer}`;

G.einrichten(DATEN);
S.oeffnen(DATEN);
A.fremd.wegwerf = WE;
A.fremd.tuta = TU;
SE.einrichten(DATEN);
KI.einrichten(DATEN);
AN.einrichten(DATEN);
RG.einrichten();
// 2.13.0: eigenes Symbol je Postfach, Signaturen je Absenderadresse (nur hinzufügend)
try { S.db.exec("ALTER TABLE konten ADD COLUMN symbol TEXT NOT NULL DEFAULT ''"); } catch {}
S.db.exec('CREATE TABLE IF NOT EXISTS signaturen (adresse TEXT PRIMARY KEY, html TEXT NOT NULL)');
WO.einrichten(NC, CFG.wolkeLinkBasis);
PH.einrichten();
AB2.einrichten(NC);

// ---------- Sitzungen (eigenes Passwort oder Nextcloud-Konto; wahlweise eine vorhandene Sitzung einer Schwester-App) ----------
const hash = s => crypto.createHash('sha256').update(s).digest('hex');
const SITZ = path.join(DATEN, 'sitzungen.json');
let sitzungen = {}; try { sitzungen = JSON.parse(fs.readFileSync(SITZ, 'utf8')); } catch {}
let sGeplant = null;
function sitzungenSpeichern() { clearTimeout(sGeplant); sGeplant = setTimeout(() => { fs.writeFileSync(SITZ + '.tmp', JSON.stringify(sitzungen), { mode: 0o600 }); fs.renameSync(SITZ + '.tmp', SITZ); }, 200); }
function cookies(req) { const o = {}; for (const t of (req.headers.cookie || '').split(';')) { const i = t.indexOf('='); if (i > 0) o[t.slice(0, i).trim()] = decodeURIComponent(t.slice(i + 1).trim()); } return o; }
let wolkeCache = { mtime: 0, daten: {} };
function wolkeSitzung(sid) {
  if (!CFG.wolkeSitzungen || !sid) return null;
  try { const st = fs.statSync(CFG.wolkeSitzungen); if (st.mtimeMs !== wolkeCache.mtime) wolkeCache = { mtime: st.mtimeMs, daten: JSON.parse(fs.readFileSync(CFG.wolkeSitzungen, 'utf8')) }; } catch { return null; }
  const s = wolkeCache.daten[hash(sid)];
  if (!s || Date.now() - s.zuletzt > TAGE * 864e5 || !ERLAUBT.has(String(s.user).toLowerCase())) return null;
  return { user: s.user, name: s.name || s.user, ueber: 'wolke', ncPw: s.pw || '' };
}
function sitzung(req) {
  const c = cookies(req);
  if (c.post_sid) { const s = sitzungen[hash(c.post_sid)];
    if (s) { if (Date.now() - s.zuletzt > TAGE * 864e5) { delete sitzungen[hash(c.post_sid)]; sitzungenSpeichern(); } else { if (Date.now() - s.zuletzt > 36e5) { s.zuletzt = Date.now(); sitzungenSpeichern(); } return { ...s, ncPw: s.nc ? G.entschluesseln(s.nc) : '' }; } } }
  return wolkeSitzung(c.wolke_sid);
}
// Eigene Anmeldung ohne Nextcloud: ein Passwort, als scrypt-Hash in daten/zugang.json. Festgelegt wird es beim ersten Öffnen
// mit einem Einrichtungscode, den der Server beim Start ins Protokoll schreibt – oder vorab über POST_PASSWORT.
const ZUGANG = path.join(DATEN, 'zugang.json');
let zugang = null; try { zugang = JSON.parse(fs.readFileSync(ZUGANG, 'utf8')); } catch {}
function passwortSetzen(pw, name) { const salz = crypto.randomBytes(16); zugang = { salz: salz.toString('base64'), hash: crypto.scryptSync(pw, salz, 64).toString('base64'), name: name || zugang?.name || 'Ich' }; fs.writeFileSync(ZUGANG, JSON.stringify(zugang), { mode: 0o600 }); }
function passwortStimmt(pw) { try { const h = crypto.scryptSync(pw, Buffer.from(zugang.salz, 'base64'), 64), soll = Buffer.from(zugang.hash, 'base64'); return h.length === soll.length && crypto.timingSafeEqual(h, soll); } catch { return false; } }
let einrichtCode = '';
if (!NC) {
  if (!zugang && process.env.POST_PASSWORT) passwortSetzen(process.env.POST_PASSWORT, process.env.POST_NAME || '');
  if (!zugang) { einrichtCode = crypto.randomBytes(4).toString('hex'); console.log(`\nErste Einrichtung: Post im Browser öffnen und mit diesem Code das Passwort festlegen: ${einrichtCode}\n`); }
}
const fehlversuche = new Map();
const clientIp = req => (req.headers['x-forwarded-for'] || '').split(',').pop().trim() || req.socket.remoteAddress;
function gebremst(ip) { const f = fehlversuche.get(ip); if (!f) return false; if (Date.now() - f.seit > 15 * 6e4) { fehlversuche.delete(ip); return false; } return f.n >= 6; }

// ---------- Hilfen ----------
function koepfe(res) {
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; worker-src 'self'; connect-src 'self'; font-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-src 'self' blob:; " +
    `frame-ancestors 'self' ${(CFG.einbetten || []).join(' ')}`);
  res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'no-referrer');
}
function json(req, res, code, obj, extra = {}) {
  let b = Buffer.from(JSON.stringify(obj));
  const k = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra };
  if (b.length > 2048 && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) { b = zlib.gzipSync(b, { level: 5 }); k['Content-Encoding'] = 'gzip'; k.Vary = 'Accept-Encoding'; }
  k['Content-Length'] = b.length; res.writeHead(code, k); res.end(b);
}
// Klickweg: Bedien-Ereignisse (nie Betreff, Absender, Empfänger, Mailtext, Ordner- oder Anhangnamen) an den Sammeldienst.
// Schlüssel daten/klickweg.key. Fehlt der Dienst, gehen die Ereignisse still verloren.
let klickwegSchluessel = null;
const KW_NUTZER = String(CFG.klickwegNutzer || '').toLowerCase();   // nur für dieses Konto zählen (leer = für jedes)
const klickwegDa = () => fs.existsSync(path.join(DATEN, 'klickweg.key')) && fs.existsSync(path.join(HIER, 'public', 'klickweg.js'));
async function klickweg(req, res, s) {
  const b = await koerper(req, 128 * 1024);
  if (KW_NUTZER && String(s.user).toLowerCase() !== KW_NUTZER) return json(req, res, 200, { ok: true });
  if (klickwegSchluessel === null) { try { klickwegSchluessel = fs.readFileSync(path.join(DATEN, 'klickweg.key'), 'utf8').trim(); } catch { klickwegSchluessel = ''; } }
  try {
    const r = await fetch((process.env.KLICKWEG_URL || 'http://127.0.0.1:8479') + '/e', { method: 'POST', body: JSON.stringify(b), signal: AbortSignal.timeout(4000),
      headers: { 'Content-Type': 'application/json', 'X-Klickweg-Schluessel': klickwegSchluessel } });
    const d = await r.json().catch(() => ({}));
    return json(req, res, 200, { ok: r.ok, pausiert: !!d.pausiert });
  } catch { return json(req, res, 200, { ok: false }); }
}

async function koerper(req, max = 2e6) {
  const t = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > max) throw Object.assign(new Error('Zu groß'), { code: 413 }); t.push(c); }
  const s = Buffer.concat(t).toString('utf8'); try { return s ? JSON.parse(s) : {}; } catch { throw Object.assign(new Error('Ungültige Anfrage'), { code: 400 }); }
}
const fehler = (code, text) => Object.assign(new Error(text), { code });
const zahlen = (l, max = 2000) => { if (!Array.isArray(l)) throw fehler(400, 'Ungültig'); return l.slice(0, max).map(Number).filter(Number.isInteger); };

// ---------- Konten (Passwort nie zurück an den Browser) ----------
function kontoOeffentlich(k) {
  return { id: k.id, adresse: k.adresse, anzeigename: k.anzeigename, bezeichnung: k.bezeichnung, farbe: k.farbe, anbieter: k.anbieter, aliasse: JSON.parse(k.aliasse || '[]'),
    signatur: k.signatur, symbol: k.symbol || '', signaturen: Object.fromEntries([k.adresse, ...JSON.parse(k.aliasse || '[]').map(a => a.adresse)].map(a => [a, S.eine('SELECT html FROM signaturen WHERE adresse=?', a)?.html]).filter(x => x[1])), aktiv: !!k.aktiv, mitteilungen: !!k.mitteilungen, imap_host: k.imap_host, imap_port: k.imap_port, imap_tls: k.imap_tls, smtp_host: k.smtp_host,
    smtp_port: k.smtp_port, smtp_tls: k.smtp_tls, benutzer: k.benutzer, oauth: ['wegwerf', 'tuta'].includes(k.anbieter) ? false : ZU.istOauth(k), nurEmpfang: k.anbieter === 'wegwerf', ...A.zustand(k.id) };
}
const FARBEN = ['#007aff', '#34c759', '#ff9500', '#af52de', '#ff2d55', '#5ac8fa', '#ffcc00', '#a2845e'];
async function kontoAnlegen(b) {
  const d = { adresse: String(b.adresse || '').trim().toLowerCase(), passwort: String(b.passwort || ''), benutzer: String(b.benutzer || b.adresse || '').trim(),
    imap_host: String(b.imap_host || '').trim(), imap_port: +b.imap_port || 993, imap_tls: b.imap_tls ? 1 : 0, smtp_host: String(b.smtp_host || '').trim(), smtp_port: +b.smtp_port || 587, smtp_tls: b.smtp_tls ? 1 : 0 };
  if (b.oauth) { d.accessToken = b.oauth.token; d.passwort = b.oauth.ablage; }
  if (!d.adresse || !d.passwort || !d.imap_host || !d.smtp_host) throw fehler(400, 'Bitte Adresse, Passwort und Server angeben');
  // Gleiche Anmeldung schon vorhanden (z. B. eigene Domain bei iCloud)? → als zusätzliche Absenderadresse eintragen
  const gleich = S.alle('SELECT * FROM konten WHERE imap_host=? AND lower(benutzer)=lower(?)', d.imap_host, d.benutzer)[0];
  if (gleich) {
    const al = JSON.parse(gleich.aliasse || '[]');
    if (gleich.adresse !== d.adresse && !al.some(a => a.adresse === d.adresse)) al.push({ adresse: d.adresse, name: String(b.anzeigename || gleich.anzeigename) });
    S.los('UPDATE konten SET aliasse=? WHERE id=?', JSON.stringify(al), gleich.id);
    return { id: gleich.id, alsAlias: true };
  }
  const imap = await A.pruefen(d); if (!imap.ok) throw fehler(400, 'Empfang (IMAP): ' + imap.fehler);
  const smtp = await SE.smtpPruefen(d); if (!smtp.ok && !b.oauth) throw fehler(400, 'Versand (SMTP): ' + smtp.fehler);
  const n = S.eine('SELECT count(*) AS n FROM konten').n;
  const r = S.los(`INSERT INTO konten(adresse, anzeigename, bezeichnung, farbe, anbieter, imap_host, imap_port, imap_tls, smtp_host, smtp_port, smtp_tls, benutzer, passwort, aliasse, signatur, reihe, gesendet_selbst, angelegt)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, d.adresse, String(b.anzeigename || '').slice(0, 100), String(b.bezeichnung || '').slice(0, 60), FARBEN[n % FARBEN.length], String(b.anbieter || '').slice(0, 30),
    d.imap_host, d.imap_port, d.imap_tls, d.smtp_host, d.smtp_port, d.smtp_tls, d.benutzer, G.verschluesseln(d.passwort), JSON.stringify((b.aliasse || []).slice(0, 20)),
    String(b.signatur ?? '').slice(0, 5000), n, b.gesendet_selbst ?? null, Date.now());
  const id = Number(r.lastInsertRowid);
  if (b.oauth) ZU.merken(id, b.oauth.token, b.oauth.bis);
  A.kontoStarten(id);
  setTimeout(() => absenderSuchen(id), 60000);   // wenn „Gesendet“ geladen ist
  return { id, ordner: imap.ordner, sendenGesperrt: smtp.ok ? undefined : smtp.fehler };
}
// Signatur-HTML aus dem Editor: nur einfache Formatierung, Links und eingebettete Bilder (data:image, max. ~400 KB)
function signaturSaeubern(h) {
  let t = String(h).slice(0, 600000);
  t = t.replace(/<(script|style|iframe|object|embed|form|svg|math|link|meta|base)\b[\s\S]*?(<\/\1\s*>|$)/gi, '').replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*("|')\s*(javascript|vbscript|data:(?!image\/(png|jpe?g|gif|webp);base64,))[^"']*\2/gi, '$1=$2#$2');
  return t;
}
async function kontoAendern(id, b) {
  const k = S.eine('SELECT * FROM konten WHERE id=?', id); if (!k) throw fehler(404, 'Konto fehlt');
  const setzen = {};
  for (const f of ['anzeigename', 'bezeichnung', 'farbe', 'signatur']) if (b[f] !== undefined) setzen[f] = String(b[f]).slice(0, f === 'signatur' ? 5000 : 100);
  if (b.aliasse !== undefined) setzen.aliasse = JSON.stringify((b.aliasse || []).slice(0, 20).map(a => ({ adresse: String(a.adresse || '').toLowerCase().trim(), name: String(a.name || '').slice(0, 100) })).filter(a => a.adresse.includes('@')));
  if (b.mitteilungen !== undefined) setzen.mitteilungen = b.mitteilungen ? 1 : 0;
  if (b.symbol !== undefined) setzen.symbol = [...String(b.symbol)].slice(0, 4).join('');
  // Signaturen je Absenderadresse (HTML mit Bild, 2.13.0): { adresse: html | '' }
  if (b.signaturen && typeof b.signaturen === 'object') for (const [a, h] of Object.entries(b.signaturen).slice(0, 25)) { const adr = String(a).toLowerCase(); if (String(h || '').trim()) S.los('INSERT OR REPLACE INTO signaturen(adresse, html) VALUES(?, ?)', adr, signaturSaeubern(h)); else S.los('DELETE FROM signaturen WHERE adresse=?', adr); }
  if (b.reihe !== undefined) setzen.reihe = +b.reihe || 0;
  let neuVerbinden = false;
  if (b.passwort || b.imap_host || b.smtp_host || b.benutzer) {
    if (ZU.istOauth(k)) throw fehler(400, 'Dieses Konto meldet sich über Microsoft an. Zum Ändern bitte entfernen und neu hinzufügen.');
    const d = { benutzer: b.benutzer || k.benutzer, passwort: b.passwort || G.entschluesseln(k.passwort), imap_host: b.imap_host || k.imap_host, imap_port: +(b.imap_port || k.imap_port), imap_tls: b.imap_tls ?? k.imap_tls,
      smtp_host: b.smtp_host || k.smtp_host, smtp_port: +(b.smtp_port || k.smtp_port), smtp_tls: b.smtp_tls ?? k.smtp_tls };
    const imap = await A.pruefen(d); if (!imap.ok) throw fehler(400, 'Empfang (IMAP): ' + imap.fehler);
    const smtp = await SE.smtpPruefen(d); if (!smtp.ok) throw fehler(400, 'Versand (SMTP): ' + smtp.fehler);
    Object.assign(setzen, { benutzer: d.benutzer, passwort: G.verschluesseln(d.passwort), imap_host: d.imap_host, imap_port: d.imap_port, imap_tls: d.imap_tls ? 1 : 0, smtp_host: d.smtp_host, smtp_port: d.smtp_port, smtp_tls: d.smtp_tls ? 1 : 0 });
    neuVerbinden = true;
  }
  if (b.aktiv !== undefined) { setzen.aktiv = b.aktiv ? 1 : 0; neuVerbinden = true; }
  const f = Object.keys(setzen);
  if (f.length) S.los(`UPDATE konten SET ${f.map(x => x + '=?').join(', ')} WHERE id=?`, ...f.map(x => setzen[x]), id);
  if (neuVerbinden) { if (S.eine('SELECT aktiv FROM konten WHERE id=?', id).aktiv) A.kontoStarten(id); else await A.kontoStoppen(id); }
}

// ---------- Konto in einem Schritt: Adresse + Passwort, alles andere findet Post selbst ----------
function erreichbar(host, port) {
  return new Promise(ok => { const s = net.connect({ host, port, timeout: 3500 }); s.on('connect', () => { s.destroy(); ok(true); }); s.on('error', () => ok(false)); s.on('timeout', () => { s.destroy(); ok(false); }); });
}
async function serverSuchen(e, adresse) {
  // unbekannte Domain: übliche Servernamen durchprobieren
  const d = adresse.split('@')[1];
  for (const h of ['imap.' + d, 'mail.' + d, d]) if (await erreichbar(h, 993)) { e.imap_host = h; e.imap_port = 993; e.imap_tls = 1; break; }
  for (const [h, p, t] of [['smtp.' + d, 465, 1], ['smtp.' + d, 587, 0], ['mail.' + d, 465, 1], ['mail.' + d, 587, 0], [d, 587, 0]]) if (await erreichbar(h, p)) { e.smtp_host = h; e.smtp_port = p; e.smtp_tls = t; break; }
  return e;
}
async function kontoSchnell(b) {
  const adresse = String(b.adresse || '').trim().toLowerCase();
  let passwort = String(b.passwort || '');
  const e = b.server ? { ...b.server, anbieter: b.anbieter || 'eigen', name: 'Eigener Server' } : await erkennen(adresse);
  if (e.bridge) throw fehler(400, 'Proton wird über die Proton-Anmeldung verbunden');
  if (e.quelle === 'geraten') await serverSuchen(e, adresse);
  if (e.anbieter === 'gmail' || e.anbieter === 'yahoo') passwort = passwort.replace(/\s+/g, '');
  if (e.anbieter === 'icloud') passwort = passwort.trim().toLowerCase().replace(/\s+/g, '');
  const eigeneDomain = e.anbieter === 'icloud' && !/@(icloud|me|mac)\.com$/.test(adresse);
  // Eigene Domain bei iCloud: gibt es das iCloud-Konto schon, reicht die Adresse – sie wird dort als Absender eingetragen
  if (eigeneDomain) {
    const da = S.eine("SELECT * FROM konten WHERE anbieter='icloud' ORDER BY id LIMIT 1");
    if (da && !b.benutzer) {
      const al = JSON.parse(da.aliasse || '[]');
      if (da.adresse !== adresse && !al.some(a => a.adresse === adresse)) al.push({ adresse, name: String(b.anzeigename || da.anzeigename) });
      S.los('UPDATE konten SET aliasse=? WHERE id=?', JSON.stringify(al), da.id);
      return { id: da.id, alsAlias: true, bei: da.adresse };
    }
    if (!b.benutzer) return { braucht: 'appleid', anbieter: e };
  }
  if (!passwort) return { braucht: 'passwort', anbieter: e };
  const benutzer = String(b.benutzer || e.benutzer || adresse).trim();
  try {
    return { ...(await kontoAnlegen({ ...e, adresse, passwort, benutzer, anzeigename: b.anzeigename, bezeichnung: b.bezeichnung, anbieter: e.anbieter })), anbieter: e };
  } catch (x) {
    if (/Anmeldung abgelehnt/.test(x.message) && e.fehlerHinweis) throw fehler(400, e.fehlerHinweis);
    if (/nicht gefunden|antwortet nicht/.test(x.message) && e.quelle === 'geraten') return { braucht: 'server', anbieter: e, fehler: 'Den Mailserver für diese Adresse konnte ich nicht selbst finden.' };
    throw x;
  }
}
// Einen schon auf dem Server hinterlegten Mail-Zugang übernehmen (Datei laut `meineChatsMail` in config.json, nur auf Knopfdruck). Das Passwort wird nie angezeigt.
function uebernahmeLesen() {
  if (!CFG.meineChatsMail) return null;
  try { const d = JSON.parse(fs.readFileSync(CFG.meineChatsMail, 'utf8')); if (d.adresse && d.passwort) return d; } catch {}
  return null;
}
function uebernahmeAngebot() {
  const d = uebernahmeLesen(); if (!d) return null;
  if (S.eine('SELECT 1 FROM konten WHERE lower(benutzer)=lower(?) OR adresse=lower(?)', d.adresse, d.adresse)) return null;
  return { adresse: d.adresse, name: d.name || '' };
}
async function protonVerbinden(b) {
  const r = await PR.anmelden({ benutzer: String(b.benutzer || '').trim(), passwort: String(b.passwort || ''), code: b.code ? String(b.code).trim() : undefined, postfach: b.postfach ? String(b.postfach) : undefined, weiter: !!b.weiter });
  if (!r.ok) { if (r.braucht) return { braucht: r.braucht, url: r.url }; throw fehler(400, r.fehler || 'Proton-Anmeldung fehlgeschlagen'); }
  const name = String(r.benutzer || b.benutzer || '').trim();
  const adresse = (/@/.test(name) ? name : name + '@proton.me').toLowerCase();
  // Die Brücke braucht nach der ersten Anmeldung einen Moment, bis das Postfach bereit ist
  let letzter;
  for (let n = 0; n < 6; n++) {
    try { return await kontoAnlegen({ adresse, passwort: r.passwort, benutzer: name, anzeigename: b.anzeigename, bezeichnung: b.bezeichnung || 'Proton', anbieter: 'proton', imap_host: '127.0.0.1', imap_port: PR.IMAP_PORT, imap_tls: 0, smtp_host: '127.0.0.1', smtp_port: PR.SMTP_PORT, smtp_tls: 0, gesendet_selbst: 1 }); }
    catch (x) { letzter = x; await new Promise(r2 => setTimeout(r2, 4000)); }
  }
  PR.abmelden(name).catch(() => {});
  throw letzter;
}

// ---------- Eigene Absenderadressen von selbst finden (eigene Domains bei iCloud, „Senden als“ bei Gmail) ----------
async function absenderSuchen(id, opt) {
  try { const neu = await AB.erkennen(id, opt); if (neu.length) { console.log(new Date().toISOString(), 'Absender erkannt', id, neu.length); A.ereignisse.emit('konto', { konto: id }); } return neu; }
  catch (e) { console.log(new Date().toISOString(), 'Absender', id, e.message); return []; }
}
const alleAbsender = async () => { for (const k of A.konten()) if (k.aktiv && k.anbieter !== 'wegwerf') await absenderSuchen(k.id); };
setTimeout(alleAbsender, 75000); setInterval(alleAbsender, 12 * 3600e3);

// ---------- Listen ----------
const eigeneAdressen = () => new Set(S.alle('SELECT adresse, aliasse FROM konten').flatMap(k => [k.adresse, ...JSON.parse(k.aliasse || '[]').map(a => a.adresse)]));
function zeile(m) {
  return { id: m.id, konto: m.konto, ordner: m.ordner, betreff: m.betreff, von_name: m.von_name, von: m.von, an: JSON.parse(m.an || '[]'), datum: m.datum, gelesen: !!m.gelesen,
    markiert: !!m.markiert, beantwortet: !!m.beantwortet, weitergeleitet: !!m.weitergeleitet, entwurf: !!m.entwurf, vorschau: m.vorschau, anhang: !!m.anhang, faden: m.faden, kategorie: m.kategorie,
    rolle: m.rolle || '', vip: !!m.vip, liste: !!m.liste };
}
function boxBedingung(box) {
  const nichtWeg = "o.rolle NOT IN ('trash','junk')";
  const verschoben = `NOT EXISTS (SELECT 1 FROM spaeter s WHERE s.msgid=m.msgid AND s.konto=m.konto AND s.art='spaeter' AND s.erledigt=0 AND s.bis > ${Date.now()})`;
  const ab = box.split(':');
  switch (ab[0]) {
    case 'alle': return [`o.rolle='inbox' AND ${verschoben}`, []];
    case 'eingang': return [`o.rolle='inbox' AND m.konto=? AND ${verschoben}`, [+ab[1]]];
    case 'o': return [`m.ordner=?`, [+ab[1]]];
    case 'vip': return [`k.vip=1 AND ${nichtWeg} AND o.rolle != 'sent'`, []];
    case 'markiert': return [`m.markiert=1 AND ${nichtWeg}`, []];
    case 'ungelesen': return [`m.gelesen=0 AND o.rolle='inbox'`, []];   // dieselben Mails, die die Zahl bei „Alle Eingänge“ zählt
    case 'anhang': return [`m.anhang=1 AND ${nichtWeg}`, []];
    case 'heute': return [`m.datum > ? AND o.rolle='inbox'`, [new Date().setHours(0, 0, 0, 0)]];
    case 'rechnungen': return [`m.kategorie='rechnung' AND ${nichtWeg}`, []];
    case 'gesendet': return [`o.rolle='sent'`, []];
    case 'entwuerfe': return [`o.rolle='drafts'`, []];
    case 'archiv': return [`o.rolle='archive'`, []];
    case 'papierkorb': return [`o.rolle='trash'`, []];
    case 'spaeter': return [`EXISTS (SELECT 1 FROM spaeter s WHERE s.msgid=m.msgid AND s.konto=m.konto AND s.art='spaeter' AND s.erledigt=0)`, []];
    case 'schueler': { const l = SCH.alle().map(x => x.adresse); if (!l.length) return ['0', []]; return [`m.von IN (${l.map(() => '?').join(',')}) AND ${nichtWeg}`, l]; }
    default: throw fehler(400, 'Unbekanntes Postfach');
  }
}
function liste(u) {
  const box = u.searchParams.get('box') || 'alle';
  const vor = +u.searchParams.get('vor') || 9e15;
  const kat = u.searchParams.get('kat') || '';
  const faeden = S.einstellung('faeden') && !['entwuerfe'].includes(box);
  if (box === 'nachfassen') return nachfassenListe();
  const [bed, p] = boxBedingung(box);
  let katBed = '';
  if (u.searchParams.get('nur') === 'ungelesen') katBed += ' AND m.gelesen=0';
  if (kat === 'wichtig') katBed += " AND m.kategorie=''"; else if (['rechnung', 'newsletter', 'mitteilung'].includes(kat)) katBed += ` AND m.kategorie='${kat}'`;
  const zeilen = S.alle(`SELECT m.*, o.rolle, COALESCE(k.vip, 0) AS vip FROM mails m JOIN ordner o ON o.id=m.ordner LEFT JOIN kontakte k ON k.adresse=m.von
    WHERE ${bed}${katBed} AND m.datum < ? ORDER BY m.datum DESC LIMIT ?`, ...p, vor, faeden ? 600 : 80);
  const aus = []; const gesehen = new Map();
  const erinnert = new Map(S.alle("SELECT msgid, konto, bis FROM spaeter WHERE art='spaeter' AND erledigt=1 AND bis > ?", Date.now() - 3 * 864e5).map(s => [s.msgid + '|' + s.konto, s.bis]));
  for (const m of zeilen) {
    const z = zeile(m);
    const e = erinnert.get(m.msgid + '|' + m.konto); if (e) { z.erinnert = e; }
    if (!faeden) { aus.push(z); if (aus.length >= 80) break; continue; }
    const key = m.konto + '|' + (m.faden || m.msgid);
    const da = gesehen.get(key);
    if (da) { da.anzahlBox++; if (!z.gelesen) da.gelesen = false; if (z.markiert) da.markiert = true; if (z.anhang) da.anhang = true; da.ids.push(z.id); continue; }
    z.anzahlBox = 1; z.ids = [z.id]; gesehen.set(key, z); aus.push(z);
    if (aus.length >= 60) break;
  }
  if (faeden) for (const z of aus) { z.anzahl = S.eine("SELECT count(DISTINCT m.msgid) AS n FROM mails m JOIN ordner o ON o.id=m.ordner WHERE m.faden=? AND m.konto=? AND o.rolle NOT IN ('trash','junk')", z.faden, z.konto).n; }
  aus.sort((a, b) => (b.erinnert || b.datum) - (a.erinnert || a.datum));
  const letzte = zeilen.length ? zeilen[Math.min(zeilen.length, aus.length && faeden ? zeilen.length : 80) - 1].datum : 0;
  const weiter = zeilen.length >= (faeden ? 600 : 80) || aus.length >= 60;
  // Ordner, aus dem ältere geladen werden können
  let nachladen = null;
  if (box.startsWith('o:')) { const o = S.eine('SELECT komplett FROM ordner WHERE id=?', +box.slice(2)); nachladen = o && !o.komplett ? +box.slice(2) : null; }
  if (box.startsWith('eingang:')) { const o = A.rollenOrdner(+box.slice(8), 'inbox'); nachladen = o && !o.komplett ? o.id : null; }
  return { mails: aus, weiter, vor: aus.length ? Math.min(...aus.map(a => a.datum)) : 0, nachladen, letzte };
}
function nachfassenListe() {
  const aus = [];
  for (const s of S.alle("SELECT * FROM spaeter WHERE art='nachfassen' AND erledigt=0 ORDER BY bis")) {
    const m = S.eine('SELECT m.*, o.rolle FROM mails m JOIN ordner o ON o.id=m.ordner WHERE m.msgid=? AND m.konto=? LIMIT 1', s.msgid, s.konto);
    if (m) aus.push({ ...zeile(m), faellig: s.bis, nachfassen: true });
    else aus.push({ id: 0, msgid: s.msgid, konto: s.konto, betreff: s.betreff, datum: s.bis, faellig: s.bis, nachfassen: true, an: [], gelesen: true, vorschau: 'Gesendete Mail noch nicht abgeglichen' });
  }
  return { mails: aus, weiter: false };
}
function zaehler() {
  const z = S.eine(`SELECT
    (SELECT count(*) FROM mails m JOIN ordner o ON o.id=m.ordner WHERE o.rolle='inbox' AND m.gelesen=0) AS alle,
    (SELECT count(*) FROM mails m JOIN ordner o ON o.id=m.ordner JOIN kontakte k ON k.adresse=m.von WHERE k.vip=1 AND m.gelesen=0 AND o.rolle='inbox') AS vip,
    (SELECT count(*) FROM mails m JOIN ordner o ON o.id=m.ordner WHERE m.markiert=1 AND o.rolle NOT IN ('trash','junk')) AS markiert,
    (SELECT count(*) FROM spaeter WHERE art='spaeter' AND erledigt=0) AS spaeter,
    (SELECT count(*) FROM spaeter WHERE art='nachfassen' AND erledigt=0 AND bis <= ?) AS nachfassen,
    (SELECT count(*) FROM mails m JOIN ordner o ON o.id=m.ordner WHERE o.rolle='drafts') AS entwuerfe,
    (SELECT count(*) FROM mails m JOIN ordner o ON o.id=m.ordner WHERE o.rolle='inbox' AND m.datum >= ?) AS heute,
    (SELECT count(*) FROM ausgang WHERE zustand IN ('wartet','fehler')) AS ausgang`, Date.now(), new Date().setHours(0, 0, 0, 0));
  return z;
}
function ordnerListe() { return S.alle('SELECT id, konto, pfad, name, rolle, trenner, gesamt, ungelesen, auswaehlbar, komplett FROM ordner ORDER BY konto, CASE rolle WHEN \'inbox\' THEN 0 WHEN \'drafts\' THEN 1 WHEN \'sent\' THEN 2 WHEN \'junk\' THEN 3 WHEN \'trash\' THEN 4 WHEN \'archive\' THEN 5 ELSE 9 END, lower(pfad)'); }

function faden(id) {
  const m = S.eine('SELECT m.*, o.rolle FROM mails m JOIN ordner o ON o.id=m.ordner WHERE m.id=?', id); if (!m) throw fehler(404, 'Mail nicht gefunden');
  if (!S.einstellung('faeden') || !m.faden) return [zeile(m)];
  const ausschluss = ['trash', 'junk'].includes(m.rolle) ? '' : "AND o.rolle NOT IN ('trash','junk')";
  const l = S.alle(`SELECT m.*, o.rolle, COALESCE(k.vip,0) AS vip FROM mails m JOIN ordner o ON o.id=m.ordner LEFT JOIN kontakte k ON k.adresse=m.von WHERE m.faden=? AND m.konto=? ${ausschluss} ORDER BY m.datum`, m.faden, m.konto);
  // dieselbe Mail in mehreren Ordnern nur einmal (z. B. Gesendet + Eingang bei Mail an sich selbst)
  const seen = new Set(); return l.filter(x => { if (seen.has(x.msgid)) return false; seen.add(x.msgid); return true; }).map(zeile);
}
// ── Claude: Stilproben und Aufräum-Vorschläge ──
// Eigener Text einer gesendeten Mail: ohne zitierten Verlauf und ohne Signatur-Block
function eigenerText(t) {
  const z = String(t || '').replace(/\r/g, '').split('\n'); const aus = [];
  for (const x of z) { if (/^(>|Am .{6,80} schrieb|On .{6,80} wrote|-{2,} ?(Urspr|Original|Weitergeleitete)|Von: |From: |-- $)/.test(x)) break; aus.push(x); }
  return aus.join('\n').trim();
}
// Bis zu sechs eigene Mails aus „Gesendet“ desselben Kontos: zuerst solche an dieselbe Person, dann die neuesten
async function stilProben(fadenMails) {
  const letzte = [...fadenMails].reverse().find(m => m.rolle !== 'sent') || fadenMails.at(-1); if (!letzte) return [];
  const kand = S.alle("SELECT m.id, m.an, m.msgid FROM mails m JOIN ordner o ON o.id=m.ordner WHERE m.konto=? AND o.rolle='sent' ORDER BY m.datum DESC LIMIT 60", letzte.konto);
  const imFaden = new Set(fadenMails.map(m => m.id));
  const anPerson = kand.filter(k => !imFaden.has(k.id) && String(k.an).toLowerCase().includes(String(letzte.von).toLowerCase()));
  const reihe = [...anPerson.slice(0, 3), ...kand.filter(k => !imFaden.has(k.id) && !anPerson.includes(k))];
  const proben = [];
  for (const k of reihe.slice(0, 14)) {
    if (proben.length >= 6) break;
    try { const i = await A.inhalt(k.id); const t = eigenerText(i.text || htmlZuText(i.html)); if (t.length >= 60 && t.length <= 2500) proben.push({ an: (JSON.parse(k.an || '[]')[0] || {}).name || '', text: t }); } catch {}
  }
  return proben;
}
const KI_AKTION = { archivieren: 'archiv', loeschen: 'loeschen', verschieben: 'verschieben', beantworten: 'beantworten', behalten: 'behalten' };
async function kiAufraeumen(box, u) {
  if (['papierkorb', 'entwuerfe', 'gesendet', 'nachfassen'].includes(box)) throw fehler(400, 'Dieses Postfach lässt sich nicht aufräumen');
  const uu = new URL(u); uu.searchParams.set('box', box); uu.searchParams.delete('vor'); uu.searchParams.delete('kat'); uu.searchParams.delete('nur');
  const mails = liste(uu).mails.filter(m => m.id && !['sent', 'drafts', 'trash'].includes(m.rolle)).slice(0, 60);
  if (!mails.length) return { gruppen: [], anzahl: 0 };
  const konten = new Map(S.alle('SELECT id, adresse, bezeichnung, anbieter FROM konten').map(k => [k.id, k]));
  const eigeneOrdner = S.alle("SELECT id, konto, name FROM ordner WHERE rolle='' AND auswaehlbar != 0");
  const ordnerJeKonto = {}; for (const m of mails) { const k = konten.get(m.konto); m.kontoName = k?.bezeichnung || k?.adresse || ''; ordnerJeKonto[m.kontoName] ||= eigeneOrdner.filter(o => o.konto === m.konto).map(o => o.name).slice(0, 40); }
  const roh = await KI.aufraeumen(mails, ordnerJeKonto);
  // Vorschläge prüfen: nur bekannte Mails, jede nur einmal, Ordner muss im Konto der Mail liegen
  const nachId = new Map(mails.map(m => [m.id, m])); const benutzt = new Set(); const gruppen = [];
  for (const g of roh) {
    const aktion = KI_AKTION[g.aktion]; if (!aktion) continue;
    let ms = (g.ids || []).map(id => nachId.get(+id)).filter(m => m && !benutzt.has(m.id));
    let ziel = null, zielName = '';
    if (aktion === 'verschieben') {
      const o = eigeneOrdner.find(o => o.name === g.ordner && ms.some(m => m.konto === o.konto)); if (!o) continue;
      ms = ms.filter(m => m.konto === o.konto && m.ordner !== o.id); ziel = o.id; zielName = o.name;
    }
    if (aktion === 'archiv') ms = ms.filter(m => m.rolle !== 'archive');
    if (!ms.length) continue;
    ms.forEach(m => benutzt.add(m.id));
    gruppen.push({ titel: String(g.titel || '').slice(0, 60), grund: String(g.grund || '').slice(0, 200), aktion, ziel, zielName,
      mails: ms.map(m => ({ id: m.id, ids: m.ids || [m.id], konto: m.konto, von_name: m.von_name, von: m.von, betreff: m.betreff, datum: m.datum, gelesen: m.gelesen })) });
  }
  const rang = { beantworten: 0, loeschen: 1, archiv: 2, verschieben: 3, behalten: 4 };
  gruppen.sort((a, b) => rang[a.aktion] - rang[b.aktion]);
  return { gruppen, anzahl: mails.length };
}
async function mailVoll(id, s) {
  const m = S.eine('SELECT m.*, o.rolle FROM mails m JOIN ordner o ON o.id=m.ordner WHERE m.id=?', id); if (!m) throw fehler(404, 'Mail nicht gefunden');
  const i = await A.inhalt(id);
  const anh = JSON.parse(i.anhaenge || '[]');
  const k = S.eine('SELECT * FROM kontakte WHERE adresse=?', m.von) || {};
  const modus = S.einstellung('bilderLaden');
  const bilder = modus !== 'nie' || !!k.bilder;
  let html = null;
  if (i.html) html = aufbereiten(i.html, { id, inline: anh.filter(a => a.cid), bilder });
  const koepfe = JSON.parse(i.koepfe || '{}');
  const lst = m.liste ? JSON.parse(m.liste) : null;
  const ein = await EI.finden(id, anh).catch(() => null);
  return { ...zeile(m), einladung: ein ? { titel: ein.titel, ort: ein.ort, beginn: ein.beginn, ende: ein.ende, ganztags: ein.ganztags, methode: ein.methode, veranstalter: ein.veranstalter } : null, cc: JSON.parse(m.cc || '[]'), antwort_an: m.antwort_an, msgid: m.msgid, bezuege: m.bezuege, text: i.text, html,
    anhaenge: anh.filter(a => !a.inline || !html || !i.html.includes('cid:' + a.cid)), groesse: m.groesse,
    abbestellen: lst?.u ? { einklick: /one-click/i.test(lst.post || ''), mail: /<mailto:/i.test(lst.u), web: /<https?:/i.test(lst.u) } : null,
    schueler: SCH.zu(m.von), kontakt: { vip: !!k.vip, gesperrt: !!k.gesperrt, bilder: !!k.bilder, name: k.name || '' },
    sicherheit: m.rolle === 'sent' || m.rolle === 'drafts' ? { warnungen: [], vertraut: true } : PH.hinweise(m, i, koepfe, k),
    stumm: !!S.eine('SELECT 1 FROM stumm WHERE faden=?', m.faden), spaeter: S.eine("SELECT bis FROM spaeter WHERE msgid=? AND konto=? AND art='spaeter' AND erledigt=0", m.msgid, m.konto)?.bis || null };
}

// ---------- Aktionen ----------
// Rückgängig für alles, was Mails wegbewegt: vorher merken, wo sie lagen (über die Message-ID wiederfinden)
const rueckwege = new Map();
function rueckwegMerken(ids) {
  const l = ids.map(id => S.eine('SELECT konto, msgid, ordner FROM mails WHERE id=?', id)).filter(Boolean);
  if (!l.length) return null;
  const marke = crypto.randomBytes(9).toString('base64url');
  rueckwege.set(marke, l); if (rueckwege.size > 50) rueckwege.delete(rueckwege.keys().next().value);
  return marke;
}
async function rueckgaengig(marke) {
  const l = rueckwege.get(marke); if (!l) throw fehler(410, 'Lässt sich nicht mehr rückgängig machen');
  rueckwege.delete(marke);
  const nachOrdner = new Map();
  for (const e of l) {
    const m = S.eine('SELECT id FROM mails WHERE konto=? AND msgid=? AND ordner != ? ORDER BY id DESC LIMIT 1', e.konto, e.msgid, e.ordner);
    if (m) { if (!nachOrdner.has(e.ordner)) nachOrdner.set(e.ordner, []); nachOrdner.get(e.ordner).push(m.id); }
  }
  let n = 0;
  for (const [ordner, ids] of nachOrdner) { await A.verschieben(ids, ordner); n += ids.length; }
  if (!n) throw fehler(410, 'Die Mail liegt nicht mehr dort');
  return n;
}
async function aktion(b) {
  const ids = zahlen(b.ids);
  if (['archiv', 'loeschen', 'spam', 'eingang', 'verschieben'].includes(b.art)) {
    const imPapierkorb = b.art === 'loeschen' && ids.every(id => S.eine("SELECT 1 FROM mails m JOIN ordner o ON o.id=m.ordner WHERE m.id=? AND o.rolle='trash'", id));
    const marke = imPapierkorb ? null : rueckwegMerken(ids);
    await aktionAusfuehren(b, ids);
    return marke;
  }
  return aktionAusfuehren(b, ids);
}
async function aktionAusfuehren(b, ids) {
  switch (b.art) {
    case 'gelesen': case 'ungelesen': return A.flaggen(ids, 'gelesen', b.art === 'gelesen');
    case 'markieren': case 'entmarkieren': return A.flaggen(ids, 'markiert', b.art === 'markieren');
    case 'archiv': return A.verschieben(ids, 'archive');
    case 'loeschen': return A.loeschen(ids);
    case 'endgueltig': return A.loeschen(ids, { endgueltig: true });
    case 'spam': return A.verschieben(ids, 'junk');
    case 'eingang': return A.verschieben(ids, 'inbox');
    case 'verschieben': return A.verschieben(ids, +b.ziel);
    case 'stumm': case 'laut': for (const id of ids) { const m = S.eine('SELECT faden FROM mails WHERE id=?', id); if (m) S.los(b.art === 'stumm' ? 'INSERT OR IGNORE INTO stumm(faden) VALUES(?)' : 'DELETE FROM stumm WHERE faden=?', m.faden); } return;
    default: throw fehler(400, 'Unbekannte Aktion');
  }
}
async function abbestellen(id) {
  const m = S.eine('SELECT * FROM mails WHERE id=?', id); if (!m?.liste) throw fehler(400, 'Kein Abmelde-Link in dieser Mail');
  const l = JSON.parse(m.liste);
  const web = /<(https?:[^>]+)>/i.exec(l.u)?.[1], mail = /<mailto:([^>]+)>/i.exec(l.u)?.[1];
  if (web && /one-click/i.test(l.post || '')) {
    const r = await fetch(web, { method: 'POST', body: 'List-Unsubscribe=One-Click', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, redirect: 'follow', signal: AbortSignal.timeout(15000) }).catch(() => null);
    if (r && r.status < 400) return { ok: true, art: 'einklick' };
  }
  if (web) return { ok: false, art: 'web', url: web };
  if (mail) { const [adr, q] = mail.split('?'); const p = new URLSearchParams(q || ''); return { ok: false, art: 'mail', an: decodeURIComponent(adr), betreff: p.get('subject') || 'Abmelden', text: p.get('body') || 'Bitte von dieser Liste abmelden.' }; }
  throw fehler(400, 'Kein Abmelde-Link gefunden');
}
// Anhang in Nextcloud ablegen (nur bei Anmeldung über Nextcloud)
async function ablegen(id, teil, s, ordnerName) {
  if (!s.ncPw) throw fehler(400, 'Zum Ablegen bitte mit dem Nextcloud-Konto anmelden');
  const m = S.eine('SELECT * FROM mails WHERE id=?', id); if (!m) throw fehler(404, 'Mail fehlt');
  const i = await A.inhalt(id); const a = JSON.parse(i.anhaenge || '[]').find(x => x.teil === teil); if (!a) throw fehler(404, 'Anhang fehlt');
  const teile = []; await A.teilHolen(id, teil, async d => { for await (const c of d.content) teile.push(c); });
  const jahr = new Date(m.datum).getFullYear();
  const basis = `${NC}/remote.php/dav/files/${encodeURIComponent(s.user)}`;
  const auth = { Authorization: 'Basic ' + Buffer.from(`${s.user}:${s.ncPw}`).toString('base64') };
  const pfad = [ordnerName || S.einstellung('ablageOrdner') || 'Rechnungen', String(jahr)];
  let akt = '';
  for (const p of pfad) { akt += '/' + encodeURIComponent(p); await fetch(basis + akt, { method: 'MKCOL', headers: auth }).catch(() => {}); }
  const datum = new Date(m.datum).toISOString().slice(0, 10);
  const name = `${datum} ${(m.von_name || m.von).replace(/[\\/:*?"<>|]/g, '').slice(0, 40)} - ${a.name.replace(/[\\/:*?"<>|]/g, '_')}`;
  const r = await fetch(basis + akt + '/' + encodeURIComponent(name), { method: 'PUT', headers: { ...auth, 'Content-Type': a.typ }, body: Buffer.concat(teile) });
  if (!r.ok) throw fehler(502, 'Nextcloud hat das Ablegen abgelehnt (' + r.status + ')');
  return { ok: true, pfad: pfad.join('/') + '/' + name };
}

// ---------- Erinnerungen und Nachfassen ----------
setInterval(() => {
  const j = Date.now();
  for (const s of S.alle("SELECT * FROM spaeter WHERE erledigt=0 AND bis <= ?", j)) {
    if (s.art === 'spaeter') {
      S.los("UPDATE spaeter SET erledigt=1 WHERE msgid=? AND konto=? AND art='spaeter'", s.msgid, s.konto);
      const m = S.eine("SELECT m.id FROM mails m JOIN ordner o ON o.id=m.ordner WHERE m.msgid=? AND m.konto=? ORDER BY o.rolle='inbox' DESC LIMIT 1", s.msgid, s.konto);
      if (m) { A.flaggen([m.id], 'gelesen', false).catch(() => {}); P.melden({ titel: 'Erinnerung', text: s.betreff || '(ohne Betreff)', url: `/#m/${m.id}`, tag: 'e' + m.id }, { immer: true }); }
      A.ereignisse.emit('mails', {});
    } else if (s.art === 'nachfassen') {
      // Antwort gekommen? Dann still erledigt.
      const eigene = eigeneAdressen();
      const gesendet = S.eine('SELECT datum, faden FROM mails WHERE msgid=? AND konto=?', s.msgid, s.konto);
      const f = gesendet?.faden || s.faden;
      const antwort = S.alle('SELECT von FROM mails WHERE faden=? AND konto=? AND datum > ?', f, s.konto, gesendet?.datum || 0).some(x => !eigene.has(x.von));
      if (antwort) { S.los("UPDATE spaeter SET erledigt=1 WHERE msgid=? AND konto=? AND art='nachfassen'", s.msgid, s.konto); continue; }
      if (!s.faden.startsWith('gemeldet:')) { S.los("UPDATE spaeter SET faden=? WHERE msgid=? AND konto=? AND art='nachfassen'", 'gemeldet:' + f, s.msgid, s.konto);
        P.melden({ titel: 'Nachfassen?', text: `Noch keine Antwort: ${s.betreff || '(ohne Betreff)'}`, url: '/#b/nachfassen', tag: 'n' + s.msgid }, { immer: true }); }
    }
  }
}, 30000);

// ---------- Neue Mails: Mitteilung, gesperrte Absender ----------
A.ereignisse.on('neu', async ({ konto, mails }) => {
  const k = S.eine('SELECT * FROM konten WHERE id=?', konto);
  // Inhalt neuer Mails gleich holen, damit sie beim Antippen sofort da sind
  (async () => { for (const m of mails.slice(0, 8)) await A.inhalt(m.id).catch(() => {}); })();
  // Regeln (2.13.0) laufen vor der Mitteilung; was sie weggeräumt, gelesen oder stummgeschaltet haben, wird nicht gemeldet
  const gesperrtIds = new Set(mails.filter(m => S.eine('SELECT gesperrt FROM kontakte WHERE adresse=?', m.von)?.gesperrt).map(m => m.id));
  let still = new Set(); try { still = await RG.neueMails(mails.map(m => m.id).filter(id => !gesperrtIds.has(id))); } catch (e) { console.log(new Date().toISOString(), 'Regeln', e.message); }
  for (const m of mails) {
    const kt = S.eine('SELECT vip, gesperrt FROM kontakte WHERE adresse=?', m.von) || {};
    if (kt.gesperrt) { A.verschieben([m.id], 'junk').catch(() => {}); continue; }
    if (still.has(m.id)) continue;
    if (m.gelesen || !k?.mitteilungen) continue;
    const z = S.eine('SELECT faden FROM mails WHERE id=?', m.id);
    if (z && S.eine('SELECT 1 FROM stumm WHERE faden=?', z.faden)) continue;
    if (S.einstellung('mitteilungenNurVip') && !kt.vip && !SCH.zu(m.von)) continue;
    if (m.kategorie === 'newsletter') continue;
    const sch = SCH.zu(m.von);
    P.melden({ titel: (kt.vip ? '★ ' : '') + (m.vonName || m.von) + (sch?.kind ? ` (${sch.kind})` : ''), text: `${m.betreff || '(ohne Betreff)'}\n${m.vorschau}`.slice(0, 220), url: `/#m/${m.id}`, tag: 'm' + m.id, anzahl: zaehler().alle });
  }
});

// ---------- Live-Ereignisse an offene Apps (SSE) ----------
const strom = new Set();
WE.einrichten({ zuschauer: () => strom.size });
TU.einrichten({ zuschauer: () => strom.size });
function senden(art, d) { const t = `event: ${art}\ndata: ${JSON.stringify(d || {})}\n\n`; for (const r of strom) r.write(t); }
for (const art of ['mails', 'konto', 'neu', 'gesendet', 'sendefehler']) A.ereignisse.on(art, d => senden(art, art === 'neu' ? { konto: d.konto, anzahl: d.mails.length } : d));
setInterval(() => { for (const r of strom) r.write(': da\n\n'); }, 25000);

// ---------- Anmeldung ----------
async function anmelden(req, res) {
  const ip = clientIp(req);
  if (gebremst(ip)) return json(req, res, 429, { fehler: 'Zu viele Versuche. Bitte in 15 Minuten erneut probieren.' });
  const b = await koerper(req, 1e4);
  const user = String(b.user || '').trim(), pass = String(b.pass || '');
  const neueSitzung = daten => { const sid = crypto.randomBytes(32).toString('base64url');
    sitzungen[hash(sid)] = { ...daten, seit: Date.now(), zuletzt: Date.now(), geraet: String(req.headers['user-agent'] || '').slice(0, 160) }; sitzungenSpeichern();
    json(req, res, 200, { ok: true }, { 'Set-Cookie': keks(req, sid, TAGE * 86400) }); };
  const daneben = (code, text) => { const f = fehlversuche.get(ip) || { n: 0, seit: Date.now() }; f.n++; fehlversuche.set(ip, f); return json(req, res, code, { fehler: text }); };
  if (!NC) {   // eigene Anmeldung: ein Passwort; beim ersten Mal mit dem Einrichtungscode aus dem Protokoll des Servers
    if (!zugang) {
      if (!einrichtCode || String(b.code || '').trim().toLowerCase() !== einrichtCode) return daneben(401, 'Der Einrichtungscode stimmt nicht. Er steht im Protokoll des Servers.');
      if (pass.length < 8) return json(req, res, 400, { fehler: 'Bitte ein Passwort mit mindestens 8 Zeichen wählen' });
      passwortSetzen(pass, String(b.name || '').trim().slice(0, 60)); einrichtCode = '';
    } else if (!pass || !passwortStimmt(pass)) return daneben(401, 'Das Passwort stimmt nicht');
    fehlversuche.delete(ip);
    return neueSitzung({ user: 'ich', name: zugang.name, nc: '' });
  }
  if (!user || !pass) return json(req, res, 400, { fehler: 'Bitte Benutzer und Passwort eingeben' });
  let ich = null; const kopf = { Authorization: 'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64'), 'OCS-APIRequest': 'true', Accept: 'application/json', 'User-Agent': 'Post', 'X-Forwarded-For': ip };
  try { const r = await fetch(`${NC}/ocs/v2.php/cloud/user?format=json`, { headers: kopf, signal: AbortSignal.timeout(15e3) }); if (r.ok) ich = (await r.json())?.ocs?.data; }
  catch { return json(req, res, 502, { fehler: 'Anmeldedienst (Nextcloud) ist gerade nicht erreichbar' }); }
  if (!ich?.id || !ERLAUBT.has(String(ich.id).toLowerCase())) {
    const f = fehlversuche.get(ip) || { n: 0, seit: Date.now() }; f.n++; fehlversuche.set(ip, f);
    return json(req, res, 401, { fehler: ich?.id ? 'Dieses Konto hat keinen Zugriff' : 'Benutzer oder Passwort stimmt nicht' });
  }
  fehlversuche.delete(ip);
  let app = '';
  try { const r = await fetch(`${NC}/ocs/v2.php/core/getapppassword?format=json`, { headers: kopf }); if (r.ok) app = (await r.json())?.ocs?.data?.apppassword || ''; } catch {}
  neueSitzung({ user: ich.id, name: ich.displayname || ich.id, nc: app ? G.verschluesseln(app) : '' });
}

// ---------- Auslieferung ----------
const PUB = path.join(HIER, 'public');
const TYPEN = { '.mjs': 'text/javascript; charset=utf-8', '.bcmap': 'application/octet-stream', '.pfb': 'application/octet-stream', '.ttf': 'font/ttf', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };
const LIB = { '/lib/pdfjs/': path.join(HIER, 'node_modules/pdfjs-dist/build/'), '/lib/pdfjs-cmaps/': path.join(HIER, 'node_modules/pdfjs-dist/cmaps/'), '/lib/pdfjs-fonts/': path.join(HIER, 'node_modules/pdfjs-dist/standard_fonts/'), '/lib/pdfjs-web/': path.join(HIER, 'node_modules/pdfjs-dist/web/') };
function statisch(req, res, p) {
  if (p === '/' || p === '/index.html') p = '/index.html';
  let wurzel = PUB, datei = path.normalize(path.join(PUB, p));
  for (const [vor, ordner] of Object.entries(LIB)) if (p.startsWith(vor)) { wurzel = ordner.replace(/\/$/, ''); datei = path.normalize(path.join(ordner, p.slice(vor.length))); }
  if (!datei.startsWith(wurzel + path.sep)) { res.writeHead(404); return res.end(); }
  let st; try { st = fs.statSync(datei); if (!st.isFile()) throw 0; } catch { res.writeHead(404); return res.end('Nicht gefunden'); }
  const ext = path.extname(datei);
  const fuellen = ['.html', '.webmanifest'].includes(ext) || p === '/sw.js';
  const etag = `"${VERSION}-${st.size}-${st.mtimeMs | 0}"`;
  if (req.headers['if-none-match'] === etag) { res.writeHead(304); return res.end(); }
  const k = { 'Content-Type': TYPEN[ext] || 'application/octet-stream', ETag: etag, 'Cache-Control': fuellen || ext === '.html' ? 'no-cache' : (/[?&]v=/.test(req.url) ? 'public, max-age=31536000, immutable' : 'no-cache') };
  if (p === '/sw.js') k['Service-Worker-Allowed'] = '/';
  if (fuellen) { const b = Buffer.from(fs.readFileSync(datei, 'utf8').replaceAll('__KLICKWEG__', klickwegDa() ? `<script src="/klickweg.js?v=${VERSION}" data-app="post" data-ziel="/api/klickweg" data-kopf="X-Post:1"></script>` : '').replaceAll('__V__', VERSION)); k['Content-Length'] = b.length; res.writeHead(200, k); return res.end(b); }
  k['Content-Length'] = st.size; res.writeHead(200, k);
  if (req.method === 'HEAD') return res.end();
  pipeline(fs.createReadStream(datei), res).catch(() => {});
}
const bildCache = new Map();

// Langsame Anfragen und Hänger des Servers merken (18.12.2026): daten/langsam.log, nur Pfad (Zahlen ersetzt) und Dauer,
// damit sich unterscheiden lässt, ob der Server hing oder die Verbindung (Tailscale nach dem Aufwachen) langsam war.
const LANGSAM = path.join(DATEN, 'langsam.log');
function langsamMerken(zeile) {
  try { if ((fs.statSync(LANGSAM, { throwIfNoEntry: false })?.size || 0) > 512 * 1024) fs.renameSync(LANGSAM, LANGSAM + '.1'); } catch {}
  fs.appendFile(LANGSAM, new Date().toISOString() + ' ' + zeile + '\n', () => {});
}
{ let soll = Date.now() + 500; setInterval(() => { const n = Date.now(), hang = n - soll; soll = n + 500; if (hang > 300) langsamMerken('hing ' + hang + ' ms'); }, 500).unref(); }

const server = http.createServer(async (req, res) => {
  koepfe(res);
  const u = new URL(req.url, 'http://post'); const p = u.pathname;
  if (p.startsWith('/api/') && p !== '/api/ereignisse') { const t0 = Date.now(); res.on('finish', () => { const ms = Date.now() - t0; if (ms > 1500) langsamMerken(req.method + ' ' + p.replace(/\/\d+/g, '/…') + ' ' + ms + ' ms'); }); }
  try {
    if (p === '/api/gesund') return json(req, res, 200, { ok: true, version: VERSION, konten: A.konten().map(k => ({ id: k.id, ...A.zustand(k.id) })) });
    const schreibend = !['GET', 'HEAD'].includes(req.method);
    if (p.startsWith('/api/') && schreibend && req.headers['x-post'] !== '1') return json(req, res, 403, { fehler: 'Anfrage abgelehnt' });
    if (p === '/api/anmeldung') return json(req, res, 200, { art: NC ? 'nextcloud' : 'lokal', einrichten: !NC && !zugang });
    if (p === '/api/anmelden' && req.method === 'POST') return await anmelden(req, res);
    if (p === '/api/abmelden' && req.method === 'POST') { const sid = cookies(req).post_sid; if (sid) { delete sitzungen[hash(sid)]; sitzungenSpeichern(); } return json(req, res, 200, { ok: true }, { 'Set-Cookie': keks(req, '', 0) }); }
    if (p === '/api/oauth/google/zurueck') {
      const seite = (titel, text, gut) => { const h = `<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Post</title><body style="margin:0;display:grid;place-items:center;min-height:100vh;font:17px -apple-system,system-ui,sans-serif;background:#0a0a0e;color:#f4f4f8;text-align:center;padding:24px;box-sizing:border-box"><div><div style="width:76px;height:76px;border-radius:50%;margin:0 auto 18px;display:grid;place-items:center;font-size:38px;background:${gut ? '#30d158' : '#ff453a'}">${gut ? '✓' : '!'}</div><h1 style="font-size:24px;margin:0 0 8px">${titel}</h1><p style="color:#9b9ba9;line-height:1.45;max-width:340px;margin:0 auto 22px">${text}</p><a href="/" style="display:inline-block;padding:13px 26px;border-radius:13px;background:linear-gradient(135deg,#4f86ff,#9a6bff);color:#fff;text-decoration:none;font-weight:600">Zurück zu Post</a></div></body></html>`; res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'"); res.writeHead(gut ? 200 : 400, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(h); };
      const esc = t => String(t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
      if (u.searchParams.get('error')) return seite('Anmeldung abgebrochen', 'Google hat die Anmeldung nicht abgeschlossen (' + esc(u.searchParams.get('error')) + ').', false);
      try {
        const r = await ZU.googleAbschluss(String(u.searchParams.get('state') || ''), String(u.searchParams.get('code') || ''));
        const da = S.eine("SELECT * FROM konten WHERE adresse=? AND anbieter='gmail'", r.benutzer);
        if (da) {   // vorhandenes Gmail-Konto: vom App-Passwort auf die Google-Anmeldung umstellen
          const imap = await A.pruefen({ imap_host: da.imap_host, imap_port: da.imap_port, imap_tls: da.imap_tls, benutzer: da.benutzer, accessToken: r.token });
          if (!imap.ok) throw fehler(400, imap.fehler);
          S.los('UPDATE konten SET passwort=? WHERE id=?', G.verschluesseln(r.ablage), da.id); ZU.merken(da.id, r.token, r.bis); A.kontoStarten(da.id);
          return seite('Umgestellt', esc(r.benutzer) + ' meldet sich jetzt über Google an. Das App-Passwort wird nicht mehr gebraucht und kann bei Google gelöscht werden.', true);
        }
        await kontoAnlegen({ adresse: r.benutzer, benutzer: r.benutzer, oauth: r, anzeigename: r.name, bezeichnung: 'Gmail', anbieter: 'gmail', imap_host: 'imap.gmail.com', imap_port: 993, imap_tls: 1, smtp_host: 'smtp.gmail.com', smtp_port: 465, smtp_tls: 1, gesendet_selbst: 1 });
        A.ereignisse.emit('konto', {});
        return seite('Verbunden', esc(r.benutzer) + ' ist verbunden. Die Mails werden jetzt geladen.', true);
      } catch (e) { return seite('Das hat nicht geklappt', esc(e.message), false); }
    }
    if (!p.startsWith('/api/')) return statisch(req, res, p);
    const s = sitzung(req);
    if (!s) return json(req, res, 401, { fehler: 'Nicht angemeldet' });
    const M = req.method; let m;
    const ok = (d = { ok: true }) => json(req, res, 200, d);
    // Klickweg (17.12.2026): eigenes Nutzungsprotokoll, weiter an den Sammeldienst (nur wenn daten/klickweg.key da ist)
    if (p === '/api/klickweg' && M === 'POST') return await klickweg(req, res, s);

    if (p === '/api/start') return ok({ ich: { user: s.user, name: s.name, ablegen: !!s.ncPw, wolke: WO.da(s), wolkeLinkOeffentlich: WO.linksOeffentlich(), ablageName: CFG.ablageName || 'Nextcloud' }, schueler: !SCH.fehlt, version: VERSION, konten: A.konten().map(kontoOeffentlich), ordner: ordnerListe(), zaehler: zaehler(),
      einstellungen: S.einstellungen(), ki: KI.status(), push: P.oeffentlich(), vorlagen: S.alle('SELECT * FROM vorlagen ORDER BY reihe, id'), ausgang: SE.ausgang() });
    if (p === '/api/zaehler') return ok({ zaehler: zaehler(), ordner: ordnerListe(), konten: A.konten().map(kontoOeffentlich), ausgang: SE.ausgang() });
    if (p === '/api/ereignisse') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no', Connection: 'keep-alive' });
      res.write('retry: 4000\n\n'); strom.add(res); req.on('close', () => strom.delete(res)); return;
    }
    if (p === '/api/liste') return ok(liste(u));
    if ((m = /^\/api\/faden\/(\d+)$/.exec(p))) return ok({ mails: faden(+m[1]) });
    if ((m = /^\/api\/mail\/(\d+)$/.exec(p))) return ok(await mailVoll(+m[1], s));
    // Teil-Kennung: IMAP-Teilnummer (1.2, TEXT) oder bei Tuta/Müllmail eine Kennung mit Buchstaben und „/“ (kommt %-kodiert).
    // Seit 2.12.0 über lib/anhang.mjs: Art am Inhalt erkennen, Umwandeln (?als=pdf|jpg|mp4|m4a), Archive (?liste, ?archiv=3/1),
    // angehängte Mails (?mail, ?mailteil=2), Infos für den Betrachter (?info), Range-Anfragen zum Spulen.
    if ((m = /^\/api\/teil\/(\d+)\/(.+)$/.exec(p))) {
      let kennung; try { kennung = decodeURIComponent(m[2]); } catch { return json(req, res, 400, { fehler: 'Ungültig' }); }
      const i = S.eine('SELECT anhaenge FROM inhalte WHERE mail=?', +m[1]); const a = JSON.parse(i?.anhaenge || '[]').find(x => x.teil === kennung);
      if (!a) return json(req, res, 404, { fehler: 'Anhang fehlt' });
      const q = await AN.quelle({ mailId: +m[1], kennung, a, teilHolen: A.teilHolen, archiv: u.searchParams.get('archiv'), mailteil: u.searchParams.get('mailteil') });
      if (u.searchParams.has('info')) return ok(AN.info(q));
      if (u.searchParams.has('liste')) return ok(await AN.archiv(q));
      if (u.searchParams.has('mail')) return ok(await AN.mail(q));
      const inline = u.searchParams.has('inline') || u.searchParams.has('ansehen');
      const als = u.searchParams.get('als');
      if (als === 'html') return ok(JSON.parse((await AN.umwandeln(q, 'html')).toString()));
      if (als) { const b = await AN.umwandeln(q, als); return AN.senden(req, res, b, { typ: { pdf: 'application/pdf', jpg: 'image/jpeg', mp4: 'video/mp4', m4a: 'audio/mp4' }[als], name: q.name.replace(/\.[^.]+$/, '') + '.' + als, inline }); }
      return AN.senden(req, res, q.b, { typ: q.typ, name: q.name, inline });
    }
    if ((m = /^\/api\/quelle\/(\d+)$/.exec(p))) { const q = await A.quelle(+m[1]); if (!q) return json(req, res, 404, { fehler: 'Fehlt' }); res.writeHead(200, { 'Content-Type': 'message/rfc822', 'Content-Disposition': `attachment; filename="mail-${m[1]}.eml"` }); return res.end(q); }
    if (p === '/api/bild') {
      const url = u.searchParams.get('u') || '';
      let b = bildCache.get(url);
      if (!b) { b = await bildHolen(url); bildCache.set(url, b); let n = 0; for (const v of bildCache.values()) n += v.daten.length; while (n > 60e6) { const [k1, v1] = bildCache.entries().next().value; bildCache.delete(k1); n -= v1.daten.length; } }
      res.writeHead(200, { 'Content-Type': b.typ, 'Cache-Control': 'private, max-age=604800', 'Content-Length': b.daten.length }); return res.end(b.daten);
    }
    if (p === '/api/aktion' && M === 'POST') { const marke = await aktion(await koerper(req)); return ok({ zaehler: zaehler(), rueck: typeof marke === 'string' ? marke : null }); }
    if (p === '/api/aktion/zurueck' && M === 'POST') { const b = await koerper(req); const n = await rueckgaengig(String(b.marke)); return ok({ n, zaehler: zaehler() }); }
    if (p === '/api/box/gelesen' && M === 'POST') {
      const b = await koerper(req); const [bed, par] = boxBedingung(String(b.box || 'alle'));
      const ids = S.alle(`SELECT m.id FROM mails m JOIN ordner o ON o.id=m.ordner LEFT JOIN kontakte k ON k.adresse=m.von WHERE ${bed} AND m.gelesen=0 LIMIT 5000`, ...par).map(x => x.id);
      if (ids.length) await A.flaggen(ids, 'gelesen', true);
      return ok({ n: ids.length, zaehler: zaehler() });
    }
    if (p === '/api/spaeter' && M === 'POST') {
      const b = await koerper(req); const ml = S.eine('SELECT * FROM mails WHERE id=?', +b.id); if (!ml) throw fehler(404, 'Mail fehlt');
      if (!b.bis) S.los("DELETE FROM spaeter WHERE msgid=? AND konto=? AND art=?", ml.msgid, ml.konto, b.art || 'spaeter');
      else S.los('INSERT OR REPLACE INTO spaeter(msgid, konto, bis, art, faden, betreff, erledigt) VALUES(?,?,?,?,?,?,0)', ml.msgid, ml.konto, +b.bis, b.art === 'nachfassen' ? 'nachfassen' : 'spaeter', ml.faden, ml.betreff);
      A.ereignisse.emit('mails', {}); return ok({ zaehler: zaehler() });
    }
    if (p === '/api/nachfassen/erledigt' && M === 'POST') { const b = await koerper(req); S.los("UPDATE spaeter SET erledigt=1 WHERE msgid=? AND konto=? AND art='nachfassen'", String(b.msgid), +b.konto); return ok({ zaehler: zaehler() }); }
    if (p === '/api/senden' && M === 'POST') {
      const b = await koerper(req, 5e6); const frist = S.einstellung('rueckgaengigSek') * 1000;
      const um = b.wann && +b.wann > Date.now() ? +b.wann : Date.now() + frist;
      const id = SE.einreihen(b.daten || {}, um); return ok({ id, senden_um: um, ausgang: SE.ausgang() });
    }
    if (p === '/api/senden/zurueck' && M === 'POST') { const b = await koerper(req); return ok({ daten: SE.zurueckholen(+b.id), ausgang: SE.ausgang() }); }
    if (p === '/api/ausgang') return ok({ ausgang: SE.ausgang() });
    if (p === '/api/ausgang/nochmal' && M === 'POST') { const b = await koerper(req); SE.nochmal(+b.id); return ok({ ausgang: SE.ausgang() }); }
    if (p === '/api/ausgang/verwerfen' && M === 'POST') { const b = await koerper(req); SE.verwerfen(+b.id); return ok({ ausgang: SE.ausgang() }); }
    if (p === '/api/hochladen' && M === 'POST') return ok(await SE.hochladen(req, u.searchParams.get('name'), u.searchParams.get('typ')));
    // Entwürfe: lokal sofort, auf dem Server (Ordner Entwürfe) beim Schließen – so sieht man sie auch auf anderen Geräten
    if (p === '/api/entwurf' && M === 'POST') {
      const b = await koerper(req, 5e6); const id = /^[a-zA-Z0-9_-]{8,40}$/.test(b.id || '') ? b.id : crypto.randomBytes(9).toString('base64url');
      const alt = S.eine('SELECT * FROM entwuerfe WHERE id=?', id);
      S.los('INSERT OR REPLACE INTO entwuerfe(id, konto, daten, geaendert, server_uid, server_msgid) VALUES(?,?,?,?,?,?)', id, +b.daten?.konto || null, JSON.stringify(b.daten || {}), Date.now(), alt?.server_uid || 0, alt?.server_msgid || '');
      if (b.server && b.daten?.konto) {
        const { roh, msgid } = await SE.entwurfRoh(b.daten);
        const uid = await A.ablegen(+b.daten.konto, 'drafts', roh, ['\\Draft', '\\Seen']).catch(() => null);
        if (alt?.server_uid && alt.konto) A.entwurfEntfernen(alt.konto, alt.server_uid).catch(() => {});
        if (b.daten.entwurfMail) { const em = S.eine('SELECT konto, uid FROM mails WHERE id=?', +b.daten.entwurfMail); if (em) A.entwurfEntfernen(em.konto, em.uid).catch(() => {}); }
        S.los('UPDATE entwuerfe SET server_uid=?, server_msgid=?, konto=? WHERE id=?', uid || 0, msgid, +b.daten.konto, id);
      }
      return ok({ id });
    }
    if ((m = /^\/api\/entwurf\/([a-zA-Z0-9_-]{8,40})$/.exec(p))) {
      const e = S.eine('SELECT * FROM entwuerfe WHERE id=?', m[1]);
      if (M === 'DELETE') { if (e) { S.los('DELETE FROM entwuerfe WHERE id=?', e.id); if (e.server_uid) A.entwurfEntfernen(e.konto, e.server_uid).catch(() => {}); } const b = await koerper(req); if (b.entwurfMail) { const em = S.eine('SELECT konto, uid FROM mails WHERE id=?', +b.entwurfMail); if (em) A.entwurfEntfernen(em.konto, em.uid).catch(() => {}); } return ok(); }
      return ok({ entwurf: e ? JSON.parse(e.daten) : null });
    }
    if (p === '/api/kontakte') {
      const q = String(u.searchParams.get('q') || '').toLowerCase().trim().slice(0, 60);
      if (!q) return ok({ kontakte: S.alle('SELECT * FROM kontakte WHERE vip=1 OR gesperrt=1 ORDER BY name') });
      const l = S.alle(`SELECT adresse, name, von_mir, an_mich, vip FROM kontakte WHERE gesperrt=0 AND (adresse LIKE ? OR lower(name) LIKE ? OR lower(name) LIKE ?) ORDER BY vip DESC, von_mir*3+an_mich DESC, zuletzt DESC LIMIT 8`, q + '%', q + '%', '% ' + q + '%');
      for (const x of SCH.alle()) if ((x.kind + ' ' + x.eltern + ' ' + x.adresse).toLowerCase().includes(q) && !l.some(y => y.adresse === x.adresse)) l.push({ adresse: x.adresse, name: x.eltern || x.kind, schueler: x.kind });
      return ok({ kontakte: l.slice(0, 10).map(k => ({ ...k, schueler: k.schueler || SCH.zu(k.adresse)?.kind || '' })) });
    }
    if (p === '/api/kontakt' && M === 'POST') {
      const b = await koerper(req); const adr = String(b.adresse || '').toLowerCase().trim(); if (!adr.includes('@')) throw fehler(400, 'Adresse fehlt');
      S.los('INSERT OR IGNORE INTO kontakte(adresse, name) VALUES(?, ?)', adr, String(b.name || ''));
      for (const f of ['vip', 'gesperrt', 'bilder']) if (b[f] !== undefined) S.los(`UPDATE kontakte SET ${f}=? WHERE adresse=?`, b[f] ? 1 : 0, adr);
      if (b.gesperrt) { const ids = S.alle("SELECT m.id FROM mails m JOIN ordner o ON o.id=m.ordner WHERE m.von=? AND o.rolle='inbox'", adr).map(x => x.id); if (ids.length) A.verschieben(ids, 'junk').catch(() => {}); }
      return ok({ zaehler: zaehler() });
    }
    // Konten
    if (p === '/api/konto/erkennen' && M === 'POST') { const b = await koerper(req); return ok(await erkennen(b.adresse)); }
    if (p === '/api/anbieter') return ok({ anbieter: anbieterListe(), uebernahme: uebernahmeAngebot(), proton: await PR.bereit(), tuta: await TU.bereit(), google: !!ZU.googleDaten(), googleWeiter: BASIS + '/api/oauth/google/zurueck', googleKennung: S.einstellung('_google')?.id || '' });
    if (p === '/api/konto/schnell' && M === 'POST') { const b = await koerper(req); return ok(await kontoSchnell(b)); }
    if (p === '/api/konto/proton' && M === 'POST') { const b = await koerper(req); return ok(await protonVerbinden(b)); }
    if (p === '/api/konto/google' && M === 'POST') { const b = await koerper(req); return ok({ url: await ZU.googleStart(basisVon(req), String(b.adresse || '').trim().toLowerCase(), String(b.anzeigename || '').slice(0, 100)) }); }
    if (p === '/api/google' && M === 'PUT') { const b = await koerper(req); ZU.googleSetzen(b.id, b.geheim); return ok({ google: !!ZU.googleDaten() }); }
    if (p === '/api/konto/microsoft' && M === 'POST') { const b = await koerper(req); const adr = String(b.adresse || '').trim().toLowerCase(); if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(adr)) throw fehler(400, 'Bitte die E-Mail-Adresse eingeben'); return ok(await ZU.msStarten(adr)); }
    if (p === '/api/konto/microsoft/abholen' && M === 'POST') {
      const b = await koerper(req); const r = await ZU.msAbholen(String(b.id)); if (r.wartet) return ok({ wartet: true });
      const adresse = String(b.adresse || r.benutzer).trim().toLowerCase(); const privat = /@(outlook|hotmail|live|msn)\./.test(adresse);
      try {
        return ok(await kontoAnlegen({ adresse, benutzer: r.benutzer, oauth: r, anzeigename: b.anzeigename, bezeichnung: b.bezeichnung, anbieter: 'outlook', imap_host: 'outlook.office365.com', imap_port: 993, imap_tls: 1,
          smtp_host: privat ? 'smtp-mail.outlook.com' : 'smtp.office365.com', smtp_port: 587, smtp_tls: 0, gesendet_selbst: 1 }));
      } catch (x) { if (/Anmeldung abgelehnt/.test(x.message)) throw fehler(403, 'Die Anmeldung bei Microsoft hat geklappt, aber der Mail-Zugang (IMAP) ist für dieses Konto abgeschaltet. Das kann nur die IT deiner Hochschule freigeben.'); throw x; }
    }
    if (p === '/api/konto/tuta' && M === 'POST') {
      const b = await koerper(req);
      if (S.eine("SELECT 1 FROM konten WHERE anbieter='tuta'")) throw fehler(400, 'Es ist schon ein Tuta-Konto verbunden. Die Brücke kann zurzeit nur eines führen.');
      const r = await TU.anmelden({ adresse: String(b.adresse || '').trim().toLowerCase(), passwort: String(b.passwort || ''), code: b.code ? String(b.code).trim() : undefined });
      if (!r.ok) { if (r.braucht) return ok({ braucht: r.braucht, hinweis: r.fehler }); throw fehler(400, r.fehler || 'Tuta-Anmeldung fehlgeschlagen'); }
      const adresse = (r.adresse || String(b.adresse)).toLowerCase(); const n = S.eine('SELECT count(*) AS n FROM konten').n;
      const x = S.los(`INSERT INTO konten(adresse, anzeigename, bezeichnung, farbe, anbieter, imap_host, imap_port, imap_tls, smtp_host, smtp_port, smtp_tls, benutzer, passwort, aliasse, reihe, angelegt)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, adresse, String(b.anzeigename || r.name || '').slice(0, 100), 'Tuta', '#a01e20', 'tuta', 'tuta', 0, 0, 'tuta', 0, 0, adresse, G.verschluesseln('tuta-sitzung-im-brueckenbrowser'),
        JSON.stringify((r.aliasse || []).map(a => ({ adresse: a, name: '' }))), n, Date.now());
      const id = Number(x.lastInsertRowid); A.kontoStarten(id);
      return ok({ id });
    }
    if (p === '/api/wegwerf' && M === 'POST') { const b = await koerper(req); if (S.eine("SELECT count(*) AS n FROM konten WHERE anbieter='wegwerf'").n >= 20) throw fehler(400, 'Mehr als 20 Wegwerf-Adressen gleichzeitig gehen nicht – lösch erst alte.'); return ok(await WE.anlegen(b.name, { notiz: b.notiz, domain: b.domain })); }
    // Wegwerf-Adressen verwalten (18.12.2026): Liste, Endungen, Zugang für den Web-Login, Notiz, Abholen pausieren
    if (p === '/api/wegwerf' && M === 'GET') { let endungen = []; try { endungen = await WE.domains(); } catch {} return ok({ liste: WE.liste(), endungen, weg: WE.weg() }); }
    if (p === '/api/wegwerf/weg' && M === 'GET') return ok(await WE.wegPruefen());
    if ((m = /^\/api\/wegwerf\/(\d+)\/zugang$/.exec(p)) && M === 'GET') return ok(WE.zugang(+m[1]));
    if ((m = /^\/api\/wegwerf\/(\d+)$/.exec(p)) && M === 'PUT') { const b = await koerper(req); WE.aendern(+m[1], { notiz: b.notiz, aktiv: b.aktiv }); return ok({ liste: WE.liste() }); }
    if (p === '/api/konto/uebernehmen' && M === 'POST') {
      const b = await koerper(req); const d = uebernahmeLesen(); if (!d) throw fehler(404, 'Nichts zu übernehmen');
      const e = await erkennen(d.adresse);
      return ok(await kontoAnlegen({ ...e, adresse: d.adresse.toLowerCase(), passwort: d.passwort, benutzer: d.adresse, anzeigename: b.anzeigename || d.name, bezeichnung: 'iCloud', anbieter: e.anbieter }));
    }
    if (p === '/api/konto' && M === 'POST') { const b = await koerper(req); return ok(await kontoAnlegen(b)); }
    if ((m = /^\/api\/konto\/(\d+)$/.exec(p))) {
      if (M === 'PUT') { await kontoAendern(+m[1], await koerper(req)); return ok({ konten: A.konten().map(kontoOeffentlich) }); }
      if (M === 'DELETE') { const kk = S.eine('SELECT adresse, anbieter FROM konten WHERE id=?', +m[1]); if (kk?.anbieter === 'proton') PR.abmelden(kk.adresse).catch(() => {}); if (kk?.anbieter === 'wegwerf') await WE.entfernen(+m[1]); if (kk?.anbieter === 'tuta') await TU.abmelden(); await A.kontoStoppen(+m[1]); S.los('DELETE FROM suche WHERE rowid IN (SELECT id FROM mails WHERE konto=?)', +m[1]); S.los('DELETE FROM konten WHERE id=?', +m[1]); return ok(); }
    }
    if ((m = /^\/api\/konto\/(\d+)\/absender$/.exec(p)) && M === 'POST') { const neu = await absenderSuchen(+m[1]); return ok({ neu, konten: A.konten().map(kontoOeffentlich) }); }
    if ((m = /^\/api\/konto\/(\d+)\/abgleichen$/.exec(p)) && M === 'POST') { const k = S.eine('SELECT aktiv FROM konten WHERE id=?', +m[1]); if (k?.aktiv) { if (A.zustand(+m[1]).zustand === 'fehler') A.kontoStarten(+m[1]); else A.abgleichen(+m[1]).catch(() => {}); } return ok(); }
    if (p === '/api/abgleichen' && M === 'POST') { const b = await koerper(req); if (b.ordner) { const o = S.eine('SELECT konto FROM ordner WHERE id=?', +b.ordner); if (o) await A.abgleichen(o.konto, +b.ordner).catch(() => {}); } else for (const k of A.konten()) if (k.aktiv) A.abgleichen(k.id).catch(() => {}); return ok(); }
    // Ordner
    if (p === '/api/ordner' && M === 'POST') { const b = await koerper(req); const name = String(b.name || '').trim().replace(/[\/\\*%]/g, '').slice(0, 80); if (!name) throw fehler(400, 'Name fehlt'); await A.ordnerAnlegen(+b.konto, name, b.eltern ? +b.eltern : null); return ok({ ordner: ordnerListe() }); }
    if ((m = /^\/api\/ordner\/(\d+)$/.exec(p))) {
      if (M === 'PUT') { const b = await koerper(req); const name = String(b.name || '').trim().replace(/[\/\\*%]/g, '').slice(0, 80); if (!name) throw fehler(400, 'Name fehlt'); await A.ordnerUmbenennen(+m[1], name); return ok({ ordner: ordnerListe() }); }
      if (M === 'DELETE') { await A.ordnerLoeschen(+m[1]); return ok({ ordner: ordnerListe() }); }
    }
    if ((m = /^\/api\/ordner\/(\d+)\/aelter$/.exec(p)) && M === 'POST') { await A.aelterLaden(+m[1]); return ok(); }
    if ((m = /^\/api\/konto\/(\d+)\/papierkorb-leeren$/.exec(p)) && M === 'POST') { await A.papierkorbLeeren(+m[1]); return ok({ zaehler: zaehler() }); }
    // Suche
    if (p === '/api/suche') {
      const q = String(u.searchParams.get('q') || '').trim().slice(0, 200);
      if (q.length < 2) return ok({ mails: [] });
      let filter = '', par = [];
      const woerter = [];
      for (const t of q.split(/\s+/)) {
        const f = /^(von|an|hat|ist):(.+)$/i.exec(t);
        if (f && f[1].toLowerCase() === 'von') { filter += ' AND (m.von LIKE ? OR lower(m.von_name) LIKE ?)'; par.push(`%${f[2].toLowerCase()}%`, `%${f[2].toLowerCase()}%`); }
        else if (f && f[1].toLowerCase() === 'an') { filter += ' AND lower(m.an) LIKE ?'; par.push(`%${f[2].toLowerCase()}%`); }
        else if (f && /^anhang$/i.test(f[2])) filter += ' AND m.anhang=1';
        else if (f && /^ungelesen$/i.test(f[2])) filter += ' AND m.gelesen=0';
        else if (f && /^markiert$/i.test(f[2])) filter += ' AND m.markiert=1';
        else woerter.push(t.replace(/["*()^:]/g, ''));
      }
      const fts = woerter.filter(Boolean).map(w => `"${w}"*`).join(' ');
      const box = u.searchParams.get('box');
      if (box && box !== 'alle' && box !== 'suche') { try { const [b2, p2] = boxBedingung(box); filter += ' AND ' + b2.replace(/AND NOT EXISTS \(SELECT 1 FROM spaeter[^)]*\)/, ''); par.push(...p2); } catch {} }
      const l = S.alle(`SELECT m.*, o.rolle, COALESCE(k.vip,0) AS vip FROM mails m JOIN ordner o ON o.id=m.ordner LEFT JOIN kontakte k ON k.adresse=m.von
        WHERE ${fts ? 'm.id IN (SELECT rowid FROM suche WHERE suche MATCH ?)' : '1'} ${filter} ORDER BY m.datum DESC LIMIT 200`, ...(fts ? [fts] : []), ...par);
      return ok({ mails: l.map(zeile) });
    }
    if (p === '/api/suche/server' && M === 'POST') {
      const b = await koerper(req); const q = String(b.q || '').trim().slice(0, 200); if (q.length < 2) return ok({ mails: [] });
      const ids = [];
      for (const k of A.konten().filter(k => k.aktiv)) {
        const ordner = b.ordner ? S.alle('SELECT id FROM ordner WHERE id=? AND konto=?', +b.ordner, k.id) : S.alle("SELECT id FROM ordner WHERE konto=? AND rolle IN ('inbox','sent','archive')", k.id);
        for (const o of ordner) ids.push(...await A.serverSuche(k.id, o.id, q).catch(() => []));
      }
      const l = ids.length ? S.alle(`SELECT m.*, o.rolle FROM mails m JOIN ordner o ON o.id=m.ordner WHERE m.id IN (${ids.map(() => '?').join(',')}) ORDER BY m.datum DESC`, ...ids) : [];
      return ok({ mails: l.map(zeile) });
    }
    if (p === '/api/einstellungen' && M === 'PUT') { const b = await koerper(req); for (const [k, v] of Object.entries(b)) if (!k.startsWith('_') && k.length < 40) S.einstellungSetzen(k, v); return ok({ einstellungen: S.einstellungen() }); }
    if (p === '/api/vorlagen' && M === 'POST') { const b = await koerper(req); if (b.id) S.los('UPDATE vorlagen SET name=?, betreff=?, text=? WHERE id=?', String(b.name).slice(0, 80), String(b.betreff || '').slice(0, 200), String(b.text).slice(0, 20000), +b.id); else S.los('INSERT INTO vorlagen(name, betreff, text) VALUES(?,?,?)', String(b.name).slice(0, 80), String(b.betreff || '').slice(0, 200), String(b.text || '').slice(0, 20000)); return ok({ vorlagen: S.alle('SELECT * FROM vorlagen ORDER BY reihe, id') }); }
    if ((m = /^\/api\/vorlagen\/(\d+)$/.exec(p)) && M === 'DELETE') { S.los('DELETE FROM vorlagen WHERE id=?', +m[1]); return ok({ vorlagen: S.alle('SELECT * FROM vorlagen ORDER BY reihe, id') }); }
    if (p === '/api/abbestellen' && M === 'POST') { const b = await koerper(req); return ok(await abbestellen(+b.id)); }
    if (p === '/api/ablegen' && M === 'POST') { const b = await koerper(req); return ok(await ablegen(+b.id, String(b.teil), s, b.ordner)); }
    // KI
    if (p.startsWith('/api/ki/') && M === 'POST') {
      const b = await koerper(req);
      const kontext = async () => { if (!b.id) return []; const l = faden(+b.id).slice(-6); for (const x of l) { try { const i = await A.inhalt(x.id); x.text = i.text || htmlZuText(i.html); } catch {} } return l; };
      if (p === '/api/ki/zusammenfassen') return ok({ text: await KI.zusammenfassen(await kontext()), ki: KI.status() });
      if (p === '/api/ki/vorschlaege') return ok({ vorschlaege: await KI.vorschlaege(await kontext()), ki: KI.status() });
      if (p === '/api/ki/umschreiben') return ok({ text: await KI.umschreiben(b.text, b.art, b.id ? (await kontext()).slice(-2) : null), ki: KI.status() });
      if (p === '/api/ki/entwerfen') return ok({ text: await KI.entwerfen(b.stichpunkte, await kontext()), ki: KI.status() });
      if (p === '/api/ki/antwort') { const l = await kontext(); if (!l.length) throw fehler(400, 'Keine Mail gewählt'); return ok({ text: await KI.antwort(l, await stilProben(l), String(b.vorgabe || '').slice(0, 600)), ki: KI.status() }); }
      if (p === '/api/ki/assistent') { if (!Array.isArray(b.verlauf) || !b.verlauf.length) throw fehler(400, 'Frage fehlt'); return ok(await AS.frage(b.verlauf.slice(-20))); }
      if (p === '/api/ki/aufraeumen') return ok({ ...(await kiAufraeumen(String(b.box || 'alle'), u)), ki: KI.status() });
    }
    // Nextcloud/Wolke (2.13.0)
    if (p === '/api/wolke/liste') return ok(await WO.liste(s, u.searchParams.get('pfad') || '/'));
    if (p === '/api/wolke/anhang' && M === 'POST') { const b = await koerper(req); return ok(await WO.alsAnhang(s, String(b.pfad || ''))); }
    if (p === '/api/wolke/teilen' && M === 'POST') { const b = await koerper(req); return ok(await WO.teilen(s, String(b.pfad || ''), Math.min(365, Math.max(0, +b.tage || 0)))); }
    if (p === '/api/wolke/ordner' && M === 'POST') { const b = await koerper(req); const pf = WO.pfadSauber(b.pfad); await WO.ordnerNeu(s, pf); return ok(await WO.liste(s, pf)); }
    if (p === '/api/wolke/gross' && M === 'POST') { if (!WO.da(s)) throw fehler(400, 'Dafür bitte mit dem Nextcloud-Konto anmelden'); return ok(await WO.grossAlsLink(s, req, String(u.searchParams.get('name') || 'Datei').slice(0, 180), String(u.searchParams.get('typ') || 'application/octet-stream').slice(0, 100), Math.min(365, +u.searchParams.get('tage') || 30))); }
    if (p === '/api/wolke/ablegen' && M === 'POST') { const b = await koerper(req); const ordner = WO.pfadSauber(b.ordner); const l = await WO.mailAblegen(s, +b.id, { pdf: !!b.pdf, teile: Array.isArray(b.teile) ? b.teile.map(String).slice(0, 50) : [], ordner }); S.einstellungSetzen('wolkeOrdner', ordner); return ok({ dateien: l, ordner }); }
    if ((m = /^\/api\/mailpdf\/(\d+)$/.exec(p))) { const b = await mailPdf(+m[1]); res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Length': b.length, 'Cache-Control': 'private, no-store', 'Content-Disposition': `${u.searchParams.has('laden') ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(dateiname(+m[1]))}` }); return res.end(b); }
    // Absenderbild (2.13.0): Kontaktfoto, BIMI oder Seiten-Symbol; 404 = keins (der Browser merkt sich das einen Tag)
    if (p === '/api/absenderbild') {
      const b = S.einstellung('absenderbilder') === false ? null : await AB2.holen(u.searchParams.get('a'), s).catch(() => null);
      if (!b?.daten) { res.writeHead(404, { 'Cache-Control': 'private, max-age=86400' }); return res.end(); }
      res.writeHead(200, { 'Content-Type': b.typ, 'Content-Length': b.daten.length, 'Cache-Control': 'private, max-age=86400', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" }); return res.end(b.daten);
    }
    // Einladung beantworten (2.13.0): erzeugt nur die .ics-Antwort für das Schreibfenster, sendet nichts
    if ((m = /^\/api\/einladung\/(\d+)\/antwort$/.exec(p)) && M === 'POST') {
      const b = await koerper(req); const ml = S.eine('SELECT * FROM mails WHERE id=?', +m[1]); if (!ml) throw fehler(404, 'Mail fehlt');
      const i = await A.inhalt(+m[1]); const k = S.eine('SELECT * FROM konten WHERE id=?', ml.konto);
      const eigene = [k.adresse, ...JSON.parse(k.aliasse || '[]').map(a => a.adresse)]; const an = [...JSON.parse(ml.an || '[]'), ...JSON.parse(ml.cc || '[]')].map(a => a.adresse);
      const adresse = eigene.find(a => an.includes(a)) || k.adresse;
      return ok(await EI.antwort(+m[1], JSON.parse(i.anhaenge || '[]'), String(b.status), { adresse, name: k.anzeigename }));
    }
    // Vertraute Absender (Phishing-Hinweise, 2.13.0)
    if (p === '/api/vertraut' && M === 'GET') return ok({ liste: PH.liste() });
    if (p === '/api/vertraut' && M === 'POST') { const b = await koerper(req); const muster = PH.setzen(b.muster, b.an !== false); return ok({ muster, liste: PH.liste() }); }
    // Regeln (2.13.0)
    if (p === '/api/regeln' && M === 'GET') return ok({ regeln: RG.liste(), protokoll: RG.protokoll() });
    if (p === '/api/regeln' && M === 'POST') { const b = await koerper(req); const id = RG.speichern(b); return ok({ id, regeln: RG.liste() }); }
    if (p === '/api/regeln/vorschau' && M === 'POST') return ok(await RG.vorschau(await koerper(req)));
    if (p === '/api/regeln/reihe' && M === 'POST') { const b = await koerper(req); RG.reihenfolge(zahlen(b.ids, 200)); return ok({ regeln: RG.liste() }); }
    if ((m = /^\/api\/regeln\/(\d+)$/.exec(p)) && M === 'DELETE') { RG.entfernen(+m[1]); return ok({ regeln: RG.liste() }); }
    if ((m = /^\/api\/regeln\/(\d+)\/aktiv$/.exec(p)) && M === 'POST') { const b = await koerper(req); RG.umschalten(+m[1], !!b.aktiv); return ok({ regeln: RG.liste() }); }
    if ((m = /^\/api\/regeln\/(\d+)\/anwenden$/.exec(p)) && M === 'POST') { const r = await RG.jetztAnwenden(+m[1]); return ok({ ...r, zaehler: zaehler(), regeln: RG.liste() }); }
    // Mitteilungen
    if (p === '/api/push/abo' && M === 'POST') { const b = await koerper(req); P.abonnieren(b.abo, b.geraet); return ok(); }
    if (p === '/api/push/test' && M === 'POST') { await P.melden({ titel: 'Post', text: 'Mitteilungen sind eingeschaltet.', url: '/' }, { immer: true }); return ok(); }
    if (p === '/api/sichtbar' && M === 'POST') { const b = await koerper(req); P.sichtbar(String(b.geraet || '').slice(0, 40), !!b.an); return ok(); }
    if (p === '/api/schueler') return ok({ schueler: SCH.alle() });
    return json(req, res, 404, { fehler: 'Unbekannt' });
  } catch (e) {
    const code = Number.isInteger(e.code) && e.code >= 400 && e.code < 600 ? e.code : 500;
    if (e.message === 'aborted' || e.code === 'ECONNRESET') return;   // Browser hat die Anfrage selbst abgebrochen
    if (code === 500) console.log(new Date().toISOString(), p, e.stack || e.message);
    if (!res.headersSent) json(req, res, code, { fehler: code === 500 ? A.fehlerText(e) : e.message }); else res.end();
  }
});
process.on('unhandledRejection', e => console.log(new Date().toISOString(), 'Unbehandelt:', e?.stack || e));
process.on('uncaughtException', e => console.log(new Date().toISOString(), 'Ausnahme:', e?.stack || e));
const HOST = process.env.POST_HOST || CFG.host || '127.0.0.1';   // im Container 0.0.0.0
server.on('error', e => { console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} ist schon belegt – läuft Post bereits?` : e); process.exit(1); });
server.listen(PORT, HOST, () => { console.log(`Post ${VERSION} auf ${HOST}:${PORT}`); A.alleStarten(); });
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, async () => { server.close(); for (const k of A.konten()) await A.kontoStoppen(k.id).catch(() => {}); process.exit(0); });
