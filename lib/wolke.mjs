// Nextcloud/Wolke (2.13.0): Dateien durchsehen, als Anhang holen, Teilen-Links, große Anhänge als Link, Mails/Anhänge ablegen.
// Nutzt das Nextcloud-App-Passwort der Sitzung (Anmeldung über Nextcloud oder die Wolke) – ohne das bleibt alles aus.
import { Readable } from 'node:stream';
import * as S from './speicher.mjs';
import * as A from './abgleich.mjs';
import * as SE from './senden.mjs';
import { mailPdf, dateiname } from './mailpdf.mjs';

let NC = '', LINK_BASIS = '';
// linkBasis (config.json „wolkeLinkBasis“): öffentliche Adresse der Nextcloud für Teilen-Links, z. B. https://cloud.example.de.
// Ohne sie zeigen Links auf die Adresse, die Nextcloud selbst kennt (bei Tailscale nur im eigenen Netz erreichbar).
export function einrichten(nc, linkBasis) { NC = String(nc || '').replace(/\/$/, ''); LINK_BASIS = String(linkBasis || '').replace(/\/$/, ''); }
export const linkOeffentlich = url => { try { const h = new URL(url).hostname; return !/(\.ts\.net|\.local|^localhost|^127\.|^10\.|^192\.168\.|^100\.)/.test(h); } catch { return false; } };
export const linksOeffentlich = () => LINK_BASIS ? linkOeffentlich(LINK_BASIS) : false;
export const da = s => !!(NC && s?.ncPw && s?.user);
const fehler = (code, text) => Object.assign(new Error(text), { code });
function zugang(s) { if (!da(s)) throw fehler(400, 'Dafür bitte mit dem Nextcloud-Konto anmelden'); return { Authorization: 'Basic ' + Buffer.from(`${s.user}:${s.ncPw}`).toString('base64') }; }
const basis = s => `${NC}/remote.php/dav/files/${encodeURIComponent(s.user)}`;
// Pfad säubern: immer mit „/“ vorn, keine „..“-Teile
export function pfadSauber(p) {
  const t = String(p || '/').split('/').filter(x => x && x !== '.' && x !== '..');
  return '/' + t.join('/');
}
const kodiert = p => pfadSauber(p).split('/').map(encodeURIComponent).join('/');
const xmlText = t => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

export async function liste(s, pfad) {
  const p = pfadSauber(pfad);
  const r = await fetch(basis(s) + kodiert(p) + (p === '/' ? '' : '/'), { method: 'PROPFIND', headers: { ...zugang(s), Depth: '1', 'Content-Type': 'application/xml' }, signal: AbortSignal.timeout(20000),
    body: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"><d:prop><d:getcontentlength/><d:getcontenttype/><d:getlastmodified/><d:resourcetype/><oc:size/></d:prop></d:propfind>' });
  if (r.status === 404) throw fehler(404, 'Ordner nicht gefunden');
  if (!r.ok) throw fehler(502, 'Nextcloud antwortet nicht (' + r.status + ')');
  const x = await r.text(); const aus = [];
  const wurzel = decodeURIComponent(new URL(basis(s)).pathname);
  for (const b of x.split(/<d:response>/).slice(1)) {
    const href = decodeURIComponent(xmlText(/<d:href>([^<]*)<\/d:href>/.exec(b)?.[1] || ''));
    const rel = '/' + href.slice(wurzel.length).replace(/^\/+|\/+$/g, '');
    if (rel === p || rel === p.replace(/\/$/, '')) continue;
    const ordner = /<d:collection\s*\/>/.test(b);
    aus.push({ name: rel.split('/').pop(), pfad: rel, ordner, groesse: +(/<d:getcontentlength>(\d+)/.exec(b)?.[1] || /<oc:size>(\d+)/.exec(b)?.[1] || 0),
      typ: /<d:getcontenttype>([^<]*)/.exec(b)?.[1] || '', geaendert: Date.parse(/<d:getlastmodified>([^<]*)/.exec(b)?.[1] || '') || 0 });
  }
  aus.sort((a, b) => (b.ordner - a.ordner) || a.name.localeCompare(b.name, 'de'));
  return { pfad: p, eintraege: aus.filter(e => !e.name.startsWith('.')) };
}
export async function ordnerNeu(s, pfad) { zugang(s); return ordnerAnlegen(s, pfad); }
async function ordnerAnlegen(s, pfad) {
  let akt = '';
  for (const teil of pfadSauber(pfad).split('/').filter(Boolean)) { akt += '/' + encodeURIComponent(teil); await fetch(basis(s) + akt, { method: 'MKCOL', headers: zugang(s) }).catch(() => {}); }
}
// Freien Namen finden: „Datei.pdf“, „Datei (2).pdf“ …
async function freierName(s, ordner, name) {
  const [stamm, endung] = /^(.*?)(\.[^.]{1,8})?$/.exec(name).slice(1);
  for (let n = 1; n < 50; n++) {
    const versuch = n === 1 ? name : `${stamm} (${n})${endung || ''}`;
    const r = await fetch(basis(s) + kodiert(ordner + '/' + versuch), { method: 'HEAD', headers: zugang(s) }).catch(() => null);
    if (!r || r.status === 404) return versuch;
  }
  return Date.now() + '-' + name;
}
export async function ablegen(s, ordner, name, daten, typ) {
  ordner = pfadSauber(ordner); await ordnerAnlegen(s, ordner);
  const frei = await freierName(s, ordner, String(name).replace(/[\\/:*?"<>|\r\n]+/g, '_').slice(0, 180) || 'Datei');
  const r = await fetch(basis(s) + kodiert(ordner + '/' + frei), { method: 'PUT', headers: { ...zugang(s), 'Content-Type': typ || 'application/octet-stream' }, body: daten, duplex: 'half' });
  if (!r.ok) throw fehler(502, 'Nextcloud hat das Ablegen abgelehnt (' + r.status + ')');
  return (ordner === '/' ? '' : ordner) + '/' + frei;
}
// Öffentlicher Link (nur lesen). Ablauf in Tagen (0 = ohne)
export async function teilen(s, pfad, tage = 0) {
  const f = new URLSearchParams({ path: pfadSauber(pfad), shareType: '3', permissions: '1' });
  if (tage) f.set('expireDate', new Date(Date.now() + tage * 864e5).toISOString().slice(0, 10));
  const r = await fetch(`${NC}/ocs/v2.php/apps/files_sharing/api/v1/shares?format=json`, { method: 'POST', headers: { ...zugang(s), 'OCS-APIRequest': 'true', Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' }, body: f, signal: AbortSignal.timeout(20000) });
  const d = await r.json().catch(() => ({}));
  let url = d?.ocs?.data?.url;
  if (!url) throw fehler(502, 'Nextcloud hat keinen Link erstellt' + (d?.ocs?.meta?.message ? ': ' + d.ocs.meta.message : ''));
  if (LINK_BASIS && d.ocs.data.token) url = `${LINK_BASIS}/s/${d.ocs.data.token}`;
  return { url, ablauf: d.ocs.data.expiration || null, oeffentlich: linkOeffentlich(url) };
}
// Datei aus Nextcloud als Anhang in den Ausgangs-Zwischenspeicher holen (wie hochgeladen)
export async function alsAnhang(s, pfad) {
  const r = await fetch(basis(s) + kodiert(pfad), { headers: zugang(s) });
  if (!r.ok) throw fehler(r.status === 404 ? 404 : 502, 'Datei nicht gefunden');
  const name = pfadSauber(pfad).split('/').pop();
  return SE.hochladen(Readable.fromWeb(r.body), name, r.headers.get('content-type') || 'application/octet-stream');
}
// Große Datei vom Gerät direkt nach Nextcloud (Post/Anhänge/<Datum>) und als Link zurück
export async function grossAlsLink(s, req, name, typ, tage) {
  const ordner = `/${S.einstellung('wolkeAnhaenge') || 'Post/Anhänge'}/${new Date().toISOString().slice(0, 10)}`;
  const p = await ablegen(s, ordner, name, req, typ);
  return { pfad: p, ...(await teilen(s, p, tage)) };
}
// Mail als PDF und/oder Anhänge in einen Ordner
export async function mailAblegen(s, id, { pdf = true, teile = [], ordner }) {
  const m = S.eine('SELECT * FROM mails WHERE id=?', id); if (!m) throw fehler(404, 'Mail fehlt');
  if (!ordner) throw fehler(400, 'Ordner fehlt');
  const fertig = [];
  if (pdf) fertig.push(await ablegen(s, ordner, dateiname(id), await mailPdf(id), 'application/pdf'));
  if (teile.length) {
    const i = await A.inhalt(id); const anh = JSON.parse(i.anhaenge || '[]');
    for (const t of teile) {
      const a = anh.find(x => x.teil === String(t)); if (!a) continue;
      const b = []; await A.teilHolen(id, a.teil, async d => { for await (const c of d.content) b.push(c); });
      fertig.push(await ablegen(s, ordner, a.name, Buffer.concat(b), a.typ));
    }
  }
  return fertig;
}
