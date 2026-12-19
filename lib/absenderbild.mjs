// Absenderbilder (2.13.0): Kontaktfoto aus Nextcloud-Kontakten, sonst BIMI-Logo oder Seiten-Symbol der Firmen-Domain
// (nie für Freemail-Domains – dort würde das Gmail-Logo für jede Privatperson stehen). Alles zwischengespeichert in post.db.
import dns from 'node:dns/promises';
import * as S from './speicher.mjs';
import { bildHolen, privat } from './html.mjs';
import { grunddomain } from './phishing.mjs';

const FREEMAIL = new Set(['gmail.com', 'googlemail.com', 'icloud.com', 'me.com', 'mac.com', 'outlook.com', 'outlook.de', 'hotmail.com', 'hotmail.de', 'live.com', 'live.de', 'msn.com', 'yahoo.com', 'yahoo.de', 'ymail.com',
  'gmx.de', 'gmx.net', 'gmx.at', 'gmx.ch', 'gmx.com', 'web.de', 't-online.de', 'magenta.de', 'freenet.de', 'mail.de', 'posteo.de', 'posteo.net', 'mailbox.org', 'proton.me', 'protonmail.com', 'protonmail.ch', 'pm.me',
  'tuta.com', 'tuta.io', 'tutanota.com', 'tutanota.de', 'tutamail.com', 'keemail.me', 'aol.com', 'aol.de', 'arcor.de', 'online.de', 'vodafonemail.de', 'kabelmail.de', 'email.de', 'gmail.de', 'yandex.com', 'mail.ru', 'zoho.com',
  'fastmail.com', 'hey.com', 'duck.com', 'mail.tm', 'hide.me', 'icloud.de', 'bluewin.ch', 'gmx.org']);
let NC = '';
export function einrichten(nc) {
  NC = String(nc || '').replace(/\/$/, '');
  S.db.exec('CREATE TABLE IF NOT EXISTS absenderbilder (schluessel TEXT PRIMARY KEY, typ TEXT NOT NULL DEFAULT \'\', daten BLOB, zeit INTEGER NOT NULL)');
}
const TAG = 864e5;
const lesen = k => S.eine('SELECT typ, daten, zeit FROM absenderbilder WHERE schluessel=?', k);
const merken = (k, typ, daten) => S.los('INSERT OR REPLACE INTO absenderbilder(schluessel, typ, daten, zeit) VALUES(?,?,?,?)', k, typ || '', daten || null, Date.now());

// ---- Kontaktfotos (CardDAV der Nextcloud, einmal am Tag mit der Sitzung, die gerade fragt) ----
let kontakte = { zeit: 0, laeuft: null };
async function kontakteLaden(s) {
  if (!NC || !s?.ncPw || Date.now() - kontakte.zeit < TAG) return;
  if (kontakte.laeuft) return kontakte.laeuft;
  kontakte.laeuft = (async () => {
    const auth = { Authorization: 'Basic ' + Buffer.from(`${s.user}:${s.ncPw}`).toString('base64') };
    const wurzel = `${NC}/remote.php/dav/addressbooks/users/${encodeURIComponent(s.user)}/`;
    const r = await fetch(wurzel, { method: 'PROPFIND', headers: { ...auth, Depth: '1' }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) return;
    const buecher = [...(await r.text()).matchAll(/<d:href>([^<]+)<\/d:href>/g)].map(m => m[1]).filter(h => h.replace(/\/$/, '') !== new URL(wurzel).pathname.replace(/\/$/, ''));
    let n = 0;
    for (const h of buecher.slice(0, 10)) {
      const q = await fetch(new URL(h, NC).href, { method: 'REPORT', headers: { ...auth, Depth: '1', 'Content-Type': 'application/xml' }, signal: AbortSignal.timeout(30000),
        body: '<?xml version="1.0"?><card:addressbook-query xmlns:d="DAV:" xmlns:card="urn:ietf:params:xml:ns:carddav"><d:prop><card:address-data/></d:prop></card:addressbook-query>' }).catch(() => null);
      if (!q?.ok) continue;
      const x = (await q.text()).replace(/&#13;/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
      for (const karte of x.split(/BEGIN:VCARD/i).slice(1)) {
        const z = karte.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
        const mails = z.filter(l => /^(item\d+\.)?EMAIL[;:]/i.test(l)).map(l => l.slice(l.indexOf(':') + 1).trim().toLowerCase()).filter(a => a.includes('@'));
        const foto = z.find(l => /^PHOTO[;:]/i.test(l)); if (!mails.length || !foto) continue;
        const w = foto.slice(foto.indexOf(':') + 1).trim();
        let typ = 'image/jpeg', b64 = '';
        const d = /^data:(image\/[a-z+]+);base64,(.+)$/i.exec(w);
        if (d) { typ = d[1]; b64 = d[2]; } else if (/ENCODING=b/i.test(foto)) { b64 = w; const t = /TYPE=([a-z]+)/i.exec(foto)?.[1]; if (t) typ = 'image/' + t.toLowerCase().replace('jpg', 'jpeg'); }
        if (!b64 || b64.length > 2e6) continue;
        const daten = Buffer.from(b64, 'base64');
        for (const a of mails) { merken('a:' + a, typ, daten); n++; }
      }
    }
    kontakte.zeit = Date.now();
    if (n) console.log(new Date().toISOString(), 'Kontaktfotos', n);
  })().catch(e => console.log('Kontaktfotos', e.message)).finally(() => { kontakte.laeuft = null; });
  return kontakte.laeuft;
}

// ---- Firmen-Domains: BIMI, sonst Symbol der Webseite ----
async function seite(url) {
  let u = new URL(url);
  for (let i = 0; i < 4; i++) {
    const ips = await dns.lookup(u.hostname, { all: true }); if (!ips.length || ips.some(x => privat(x.address))) return null;
    const r = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)', Accept: 'text/html' } });
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { u = new URL(r.headers.get('location'), u); continue; }
    if (!r.ok || !/html/i.test(r.headers.get('content-type') || '')) return null;
    const t = await r.text(); return { html: t.slice(0, 300000), url: u };
  }
  return null;
}
async function domainBild(dom) {
  try {
    const txt = (await dns.resolveTxt('default._bimi.' + dom).catch(() => [])).map(x => x.join('')).find(x => /v=BIMI1/i.test(x));
    const l = txt && /(?:^|;)\s*l=([^;\s]+)/i.exec(txt)?.[1];
    if (l && /^https:/i.test(l)) { const b = await bildHolen(l, { svg: true, max: 64 * 1024 }); if (b) return b; }
  } catch {}
  try {
    const s = await seite('https://' + dom + '/');
    if (s) {
      const links = [...s.html.matchAll(/<link\b[^>]*>/gi)].map(m => m[0]).filter(t => /rel\s*=\s*["']?[^"'>]*(apple-touch-icon|icon)/i.test(t));
      links.sort((a, b) => (/apple-touch/i.test(b) - /apple-touch/i.test(a)) || ((+/sizes=["']?(\d+)/i.exec(b)?.[1] || 0) - (+/sizes=["']?(\d+)/i.exec(a)?.[1] || 0)));
      for (const t of links.slice(0, 4)) { const h = /href\s*=\s*["']([^"']+)/i.exec(t)?.[1]; if (!h) continue; try { const b = await bildHolen(new URL(h.replace(/&amp;/g, '&'), s.url).href, { svg: true, max: 512 * 1024 }); if (b) return b; } catch {} }
    }
  } catch {}
  for (const p of ['/apple-touch-icon.png', '/favicon.ico']) { try { const b = await bildHolen(`https://${dom}${p}`, { max: 512 * 1024 }); if (b && b.daten.length > 200) return b; } catch {} }
  return null;
}
const laufend = new Map();
let aktiv = 0; const warte = [];
async function begrenzt(fn) { while (aktiv >= 4) await new Promise(r => warte.push(r)); aktiv++; try { return await fn(); } finally { aktiv--; warte.shift()?.(); } }
export async function holen(adresse, s) {
  const a = String(adresse || '').toLowerCase().trim(); if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(a)) return null;
  await kontakteLaden(s).catch(() => {});
  const k = lesen('a:' + a); if (k?.daten) return k;
  const host = a.split('@')[1], dom = grunddomain(host);
  if (FREEMAIL.has(host) || FREEMAIL.has(dom)) return null;
  const d = lesen('d:' + dom);
  if (d && (d.daten ? Date.now() - d.zeit < 30 * TAG : Date.now() - d.zeit < 7 * TAG)) return d.daten ? d : null;
  if (!laufend.has(dom)) laufend.set(dom, begrenzt(() => domainBild(dom)).then(b => { merken('d:' + dom, b?.typ || '', b?.daten || null); return b; }).finally(() => laufend.delete(dom)));
  const b = await laufend.get(dom); return b ? { typ: b.typ, daten: b.daten } : null;
}
