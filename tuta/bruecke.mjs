// Tuta-Brücke für Post: ein unsichtbarer Browser auf dem Server, in dem Tutas eigene Web-App läuft (app.tuta.com).
// Die App ver- und entschlüsselt selbst; die Brücke ruft nur ihre Bausteine auf (window.tutao.locator) und reicht
// das Ergebnis über eine kleine HTTP-Schnittstelle an Post (nur 127.0.0.1, nur mit Schlüssel).
// Tuta bietet weder IMAP noch eine offizielle Brücke – deshalb dieser Weg. Bricht er nach einem Tuta-Update, hier nachziehen.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const HIER = path.dirname(fileURLToPath(import.meta.url));
const DATEN = process.env.POST_DATEN || path.join(HIER, '..', 'daten');
const PROFIL = path.join(DATEN, 'tuta-profil');
const PORT = +(process.env.TUTA_PORT || 11190);
// Gemeinsamer Schlüssel mit Post (lib/tuta.mjs); wird beim ersten Start angelegt
const SCHLUESSEL_DATEI = path.join(DATEN, 'tuta.key');
if (!fs.existsSync(SCHLUESSEL_DATEI)) { fs.mkdirSync(DATEN, { recursive: true, mode: 0o700 }); fs.writeFileSync(SCHLUESSEL_DATEI, crypto.randomBytes(24).toString('hex'), { mode: 0o600 }); }
const SCHLUESSEL = fs.readFileSync(SCHLUESSEL_DATEI, 'utf8').trim();
// Chromium: TUTA_CHROME, sonst der von Playwright geladene Browser (~/.cache/ms-playwright), sonst ein Chromium/Chrome des Systems
const CHROME = process.env.TUTA_CHROME || (() => {
  const lager = path.join(os.homedir(), '.cache', 'ms-playwright');
  try { for (const o of fs.readdirSync(lager).filter(n => /^chromium-\d+$/.test(n)).sort().reverse()) for (const u of ['chrome-linux/chrome', 'chrome-linux64/chrome']) { const d = path.join(lager, o, u); if (fs.existsSync(d)) return d; } } catch {}
  return ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome'].find(d => fs.existsSync(d)) || '';
})();
const APP = 'https://app.tuta.com';
const log = (...t) => console.log(new Date().toISOString(), ...t);

let ctx = null, seite = null, start = null;
async function browser() {
  if (seite && !seite.isClosed()) return seite;
  if (start) return start;
  start = (async () => {
    fs.mkdirSync(PROFIL, { recursive: true, mode: 0o700 });
    ctx = await chromium.launchPersistentContext(PROFIL, { executablePath: CHROME, headless: true, locale: 'de-DE', viewport: { width: 1280, height: 900 },
      args: ['--disable-dev-shm-usage', '--disable-gpu', '--no-first-run', '--js-flags=--max-old-space-size=512'] });
    ctx.on('close', () => { ctx = null; seite = null; });
    seite = ctx.pages()[0] || await ctx.newPage();
    seite.on('crash', () => { log('Seite abgestürzt'); seite = null; });
    await seite.goto(APP + '/login', { waitUntil: 'load', timeout: 60000 });
    await seite.waitForFunction(() => !!window.tutao?.locator, null, { timeout: 60000 });
    await seite.waitForTimeout(2500);
    return seite;
  })();
  try { return await start; } finally { start = null; }
}
const angemeldet = async p => p.evaluate(() => { try { return !!window.tutao.locator.logins.isFullyLoggedIn(); } catch { return false; } });

// ---------- Anmeldung über Tutas eigenes Formular ----------
async function anmelden({ adresse, passwort, code }) {
  const p = await browser();
  if (code) {
    // Zwei-Faktor-Dialog ist offen: Code eintippen und bestätigen
    const feld = p.locator('.dialog input, [role=dialog] input').first();
    await feld.fill(String(code).trim()); await feld.press('Enter');
  } else {
    if (await angemeldet(p)) await abmelden();
    await p.goto(APP + '/login?noAutoLogin=true', { waitUntil: 'load' }); await p.waitForSelector('input[type=password]', { timeout: 30000 });
    await p.fill('input[type=email]', adresse); await p.fill('input[type=password]', passwort);
    // „Passwort speichern“: die App bleibt in diesem Browser angemeldet (auch nach einem Neustart)
    const haken = p.locator('input[type=checkbox]').first();
    if (await haken.count() && !(await haken.isChecked().catch(() => true))) await haken.check({ force: true }).catch(() => {});
    await p.locator('button:has-text("Anmelden"), button:has-text("Log in")').first().click();
  }
  const ende = Date.now() + 60000;
  while (Date.now() < ende) {
    await p.waitForTimeout(700);
    if (await angemeldet(p)) { await p.waitForTimeout(1500); return { ok: true, ...(await ich()) }; }
    const lage = await p.evaluate(() => {
      const dialog = document.querySelector('.dialog, [role=dialog]');
      const text = (dialog?.innerText || '').slice(0, 400);
      const meldung = [...document.querySelectorAll('.flex-center small, .center small, small.center, .login small, p.center')].map(x => x.innerText.trim()).filter(Boolean).join(' ').slice(0, 300);
      return { dialog: !!dialog, eingabe: !!dialog?.querySelector('input'), text, meldung };
    });
    if (lage.dialog && lage.eingabe && /faktor|factor|code|authenti/i.test(lage.text) && !code) return { ok: false, braucht: 'code' };
    if (lage.dialog && /faktor|factor/i.test(lage.text) && !lage.eingabe) return { ok: false, fehler: 'Dieses Konto verlangt einen Sicherheitsschlüssel als zweiten Faktor. Das geht hier nicht – bitte in Tuta zusätzlich eine Authenticator-App (TOTP) einrichten.' };
    if (/ungültige zugangsdaten|invalid (login|credentials)|falsch|incorrect/i.test(lage.meldung)) return { ok: false, fehler: 'Adresse oder Passwort stimmt nicht.' };
    if (/gesperrt|zu viele|too many|blocked/i.test(lage.meldung)) return { ok: false, fehler: 'Tuta blockt gerade weitere Versuche. Bitte später noch einmal probieren.' };
    if (code && lage.dialog && /ungültig|invalid|falsch/i.test(lage.text)) return { ok: false, braucht: 'code', fehler: 'Der Code stimmt nicht.' };
  }
  const rest = await p.evaluate(() => document.body.innerText.slice(0, 300)).catch(() => '');
  return { ok: false, fehler: 'Tuta hat die Anmeldung nicht abgeschlossen. ' + rest.replace(/\s+/g, ' ').slice(0, 160) };
}
async function abmelden() {
  const p = await browser();
  await p.evaluate(async () => { try { await window.tutao.locator.logins.logout(false); } catch {} }).catch(() => {});
  await ctx.clearCookies().catch(() => {});
  await p.evaluate(async () => { try { localStorage.clear(); for (const d of await indexedDB.databases()) indexedDB.deleteDatabase(d.name); } catch {} }).catch(() => {});
  await p.goto(APP + '/login?noAutoLogin=true', { waitUntil: 'load' }).catch(() => {});
  return { ok: true };
}

// ---------- Hilfen, die in der Tuta-Seite laufen ----------
const IN_SEITE = () => {
  if (window.__post) return;
  const L = () => window.tutao.locator;
  const IDS = { Mail: 97, MailSet: 429, MailSetEntry: 1450, File: 13 };
  const typ = (vorlage, name) => { const T = vorlage.constructor; const m = L().clientModelInfo.typeModels.tutanota; const id = Object.keys(m).find(k => m[k].name === name) || IDS[name]; return T && T !== Object ? new T('tutanota', Number(id)) : { ...vorlage, app: 'tutanota', typeId: Number(id) }; };   // je nach Tuta-Stand Klasse oder schlichtes Objekt
  const adr = a => a ? { name: a.name || '', adresse: String(a.address || '').toLowerCase() } : null;
  const ROLLE = { 1: 'inbox', 2: 'sent', 3: 'trash', 4: 'archive', 5: 'junk', 6: 'drafts' };
  const sets = async () => {
    const karte = await L().mailModel.getFolders(); const aus = [];
    for (const sys of karte.values()) {
      const liste = sys.folders.getIndentedList ? sys.folders.getIndentedList() : [];
      for (const e of liste) { const f = e.mailSet || e.folder || e; aus.push({ set: f, tiefe: e.level || 0 }); }
    }
    return aus;
  };
  // loadMailDetails liefert je nach Tuta-Stand eine Liste oder { mailsWithDetails, corruptMailsWithoutDetails }
  const details = async mails => { const r = await L().mailModel.loadMailDetails(mails); return Array.isArray(r) ? r : (r?.mailsWithDetails || []); };
  const setNach = async id => (await sets()).find(s => s.set._id.join('/') === id)?.set;
  const mailKurz = m => ({ id: m._id.join('/'), betreff: m.subject || '', von: adr(m.sender), an: m.firstRecipient ? [adr(m.firstRecipient)] : [], datum: +new Date(m.receivedDate), ungelesen: !!m.unread,
    anhang: (m.attachments || []).length, faden: m.conversationEntry ? m.conversationEntry[0] : '', entwurf: String(m.state) === '0', antwort: String(m.replyType || '0') });
  window.__post = {
    async ich() { const u = L().logins.getUserController(); const d = await L().mailboxModel.getUserMailboxDetails(); const p = await L().mailboxModel.getMailboxProperties(d.mailboxGroupRoot).catch(() => null);
      return { adresse: (u.userGroupInfo?.mailAddress || u.loginUsername || '').toLowerCase(), name: u.userGroupInfo?.name || '', aliasse: (u.userGroupInfo?.mailAddressAliases || []).filter(a => a.enabled).map(a => a.mailAddress.toLowerCase()), bezahlt: !!u.isPaidAccount?.() };
    },
    async ordner() {
      const aus = [];
      for (const { set, tiefe } of await sets()) { let zahl = null; try { zahl = await L().mailModel.getCounterValue(set); } catch {} aus.push({ id: set._id.join('/'), name: set.name || '', art: String(set.folderType), rolle: ROLLE[set.folderType] || '', tiefe, ungelesen: zahl == null ? null : Math.max(0, Number(zahl)) }); }
      return aus;
    },
    // Neueste Mails eines Ordners (mit Inhalt für Mails, die Post noch nicht kennt)
    async mails(setId, anzahl, bekannt) {
      const set = await setNach(setId); if (!set) throw new Error('Ordner fehlt');
      const E = typ(set._type, 'MailSetEntry');
      const eintraege = await L().entityClient.loadRange(E, set.entries, 'zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz', Math.min(anzahl || 60, 200), true);
      const mails = (await L().mailModel.loadAllMails(eintraege.map(e => e.mail))).sort((a, b) => +new Date(b.receivedDate) - +new Date(a.receivedDate));
      const kennt = new Set(bekannt || []); const neu = mails.filter(m => !kennt.has(m._id.join('/'))).slice(0, 40);
      const inhalte = new Map();
      if (neu.length) { try { for (const d of await details(neu)) inhalte.set(d.mail._id.join('/'), d.mailDetails); } catch (e) { console.warn('Details', e); } }
      return mails.map(m => { const k = mailKurz(m); const d = inhalte.get(k.id); if (d) Object.assign(k, window.__post._detail(d)); return k; });
    },
    _detail(d) { const b = d.body || {}; return { html: b.compressedText ?? b.text ?? '', an: (d.recipients?.toRecipients || []).map(adr), cc: (d.recipients?.ccRecipients || []).map(adr), antwortAn: (d.replyTos || []).map(adr), gesendet: d.sentDate ? +new Date(d.sentDate) : 0 }; },
    async mail(id) {
      const m = await L().mailModel.loadMail(id.split('/')); if (!m) throw new Error('Mail fehlt');
      const [d] = await details([m]); if (!d) throw new Error('Inhalt lässt sich nicht laden');
      let dateien = [];
      if ((m.attachments || []).length) { const F = typ(m._type, 'File'); const liste = m.attachments[0][0]; dateien = (await L().entityClient.loadMultiple(F, liste, m.attachments.map(a => a[1]))).map(f => ({ id: f._id.join('/'), name: f.name, typ: f.mimeType || 'application/octet-stream', groesse: Number(f.size || 0), cid: f.cid || '' })); }
      return { ...mailKurz(m), ...window.__post._detail(d.mailDetails), dateien };
    },
    async datei(mailId, dateiId) {
      const m = await L().mailModel.loadMail(mailId.split('/')); const F = typ(m._type, 'File');
      const f = await L().entityClient.load(F, dateiId.split('/')); const df = await L().fileController.getAsDataFile(f);
      let s = ''; const u = df.data; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
      return { name: df.name, typ: df.mimeType, b64: btoa(s) };
    },
    // Senden über Tutas eigenes Schreib-Modell: neue Mail oder Antwort/Weiterleitung (dann hängt Tuta sie an die Unterhaltung).
    // An fremde Adressen geht die Mail unverschlüsselt wie eine normale E-Mail, an Tuta-Adressen verschlüsselt Tuta von selbst.
    async senden(p) {
      const d = await L().mailboxModel.getUserMailboxDetails(); const eig = await L().mailboxModel.getMailboxProperties(d.mailboxGroupRoot);
      const modell = await L().sendMailModel(d, eig);
      const empf = l => (l || []).filter(e => e && e.address).map(e => ({ address: String(e.address).trim().toLowerCase(), name: e.name || null }));
      const an = { to: empf(p.an), cc: empf(p.cc), bcc: empf(p.bcc) };
      const dateien = (p.anhaenge || []).map(a => { const roh = atob(a.b64); const u = new Uint8Array(roh.length); for (let i = 0; i < roh.length; i++) u[i] = roh.charCodeAt(i);
        return { _type: 'DataFile', name: a.name || 'Anhang', mimeType: a.typ || 'application/octet-stream', data: u, size: u.byteLength, id: undefined, cid: undefined }; });
      let vorher = null; if (p.antwortAuf) vorher = await L().mailModel.loadMail(p.antwortAuf.split('/')).catch(() => null);
      try {
        if (vorher) await modell.initAsResponse({ previousMail: vorher, conversationType: p.art === 'weiter' ? '2' : '1', senderMailAddress: p.von, recipients: an, attachments: dateien, subject: p.betreff || '', bodyText: p.html || '', replyTos: [] }, new Map());
        else await modell.initWithTemplate(an, p.betreff || '', p.html || '', dateien, false, p.von);
        await modell.waitForResolvedRecipients();
        if (modell.containsExternalRecipients()) modell.setConfidential(false);
        const r = await modell.send('0', () => Promise.resolve(true), (_, lauf) => lauf);
        if (!r || !r.success) throw new Error('Tuta hat die Mail nicht angenommen');
        return { ok: true, von: modell.getSender() };
      } finally { try { modell.dispose(); } catch {} }
    },
    async gelesen(ids, gelesen) { await L().mailModel.markMails(ids.map(i => i.split('/')), !gelesen); return true; },
    async verschieben(ids, rolle) {
      const ART = { inbox: '1', sent: '2', trash: '3', archive: '4', junk: '5', drafts: '6' };
      const alle = await sets(); const ziel = alle.find(s => String(s.set.folderType) === ART[rolle] || s.set._id.join('/') === rolle)?.set; if (!ziel) throw new Error('Zielordner fehlt');
      await L().mailModel.moveMails(ids.map(i => i.split('/')), ziel, 0); return true;   // Tuta erwartet hier die Mail-Kennungen, nicht die geladenen Mails
    },
    async loeschen(ids) { await L().mailModel.finallyDeleteMails(ids.map(i => i.split('/')), null); return true; },
  };
};
async function ruf(name, ...args) {
  const p = await browser();
  if (!await angemeldet(p)) {
    // Nach einem Neustart meldet sich die App mit den gespeicherten Zugangsdaten selbst wieder an
    await p.goto(APP + '/login', { waitUntil: 'load' }).catch(() => {});
    const ende = Date.now() + 25000; while (Date.now() < ende && !(await angemeldet(p))) await p.waitForTimeout(800);
    if (!await angemeldet(p)) throw Object.assign(new Error('Tuta ist nicht angemeldet'), { code: 401 });
  }
  await p.evaluate(IN_SEITE);
  return p.evaluate(async ([n, a]) => window.__post[n](...a), [name, args]);
}
const ich = () => ruf('ich');

// ---------- HTTP ----------
let reihe = Promise.resolve();
const nacheinander = fn => { const p = reihe.then(fn, fn); reihe = p.catch(() => {}); return p; };
http.createServer(async (req, res) => {
  const antwort = (code, obj) => { const b = Buffer.from(JSON.stringify(obj)); res.writeHead(code, { 'Content-Type': 'application/json', 'Content-Length': b.length }); res.end(b); };
  if (req.headers['x-steuer'] !== SCHLUESSEL || req.headers['x-forwarded-for']) return antwort(403, { fehler: 'verboten' });
  let d = {}; try { const t = []; for await (const c of req) t.push(c); d = JSON.parse(Buffer.concat(t).toString() || '{}'); } catch {}
  const p = new URL(req.url, 'http://x').pathname;
  try {
    if (p === '/status') { const s = seite && !seite.isClosed() ? await angemeldet(seite) : (fs.existsSync(PROFIL) ? await angemeldet(await browser()) : false); return antwort(200, { ok: true, angemeldet: s }); }
    if (p === '/anmelden') return antwort(200, await nacheinander(() => anmelden(d)));
    if (p === '/abmelden') return antwort(200, await nacheinander(abmelden));
    if (p === '/ruf') return antwort(200, { ok: true, ergebnis: await nacheinander(() => ruf(d.name, ...(d.args || []))) });
    // Nur zur Entwicklung (lokal, mit Schlüssel): einen Ausdruck in der Tuta-Seite auswerten, um deren Aufbau zu prüfen
    if (p === '/pruefe') { const pg = await browser(); await pg.evaluate(IN_SEITE).catch(() => {}); return antwort(200, { ok: true, ergebnis: await pg.evaluate(`(async () => { ${d.code} })()`) }); }
    if (p === '/bild') { const pg = await browser(); const b = await pg.screenshot({ type: 'png' }); res.writeHead(200, { 'Content-Type': 'image/png' }); return res.end(b); }
    antwort(404, {});
  } catch (e) { log(p, e.message.split('\n')[0]); antwort(e.code === 401 ? 401 : 500, { ok: false, fehler: e.message.split('\n')[0].slice(0, 300) }); }
}).listen(PORT, '127.0.0.1', () => log('Tuta-Brücke auf 127.0.0.1:' + PORT));
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, async () => { try { await ctx?.close(); } catch {} process.exit(0); });
process.on('unhandledRejection', e => log('Unbehandelt:', e?.message || e));
