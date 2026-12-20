// Web-Push (RFC 8291/8292) nur mit Bordmitteln (eigene Umsetzung ohne Zusatzpaket). iPhone: App zum Home-Bildschirm, dann erlauben.
import { createCipheriv, createECDH, createPrivateKey, generateKeyPairSync, hkdfSync, randomBytes, sign } from 'node:crypto';
import * as S from './speicher.mjs';

const ERLAUBT = /^https:\/\/(web\.push\.apple\.com|fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)\//;
const b64 = r => Buffer.from(r).toString('base64url');
const hkdf = (ikm, salz, info, n) => Buffer.from(hkdfSync('sha256', ikm, salz, info, n));
const offen = new Map();  // Gerät -> bis (App sichtbar → keine Mitteilung)

function verschluesseln(klartext, abo) {
  const geraet = Buffer.from(abo.keys.p256dh, 'base64url'), auth = Buffer.from(abo.keys.auth, 'base64url');
  const ecdh = createECDH('prime256v1'); const eigener = ecdh.generateKeys(); const salz = randomBytes(16);
  const ikm = hkdf(ecdh.computeSecret(geraet), auth, Buffer.concat([Buffer.from('WebPush: info\0'), geraet, eigener]), 32);
  const key = hkdf(ikm, salz, Buffer.from('Content-Encoding: aes128gcm\0'), 16), nonce = hkdf(ikm, salz, Buffer.from('Content-Encoding: nonce\0'), 12);
  const c = createCipheriv('aes-128-gcm', key, nonce);
  const v = Buffer.concat([c.update(Buffer.concat([Buffer.from(klartext), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const g = Buffer.alloc(4); g.writeUInt32BE(4096);
  return Buffer.concat([salz, g, Buffer.from([eigener.length]), eigener, v]);
}
function vapid() {
  let jwk = S.einstellung('_vapid');
  if (!jwk) { jwk = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ format: 'jwk' }); S.einstellungSetzen('_vapid', jwk); }
  return jwk;
}
export function oeffentlich() { const { x, y } = vapid(); return b64(Buffer.concat([Buffer.from([4]), Buffer.from(x, 'base64url'), Buffer.from(y, 'base64url')])); }
function anmeldung(endpunkt) {
  const k = b64(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const i = b64(JSON.stringify({ aud: new URL(endpunkt).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: process.env.POST_PUSH_KONTAKT || 'mailto:post@post.invalid' }));
  const s = sign('sha256', Buffer.from(`${k}.${i}`), { key: createPrivateKey({ key: vapid(), format: 'jwk' }), dsaEncoding: 'ieee-p1363' });
  return `vapid t=${k}.${i}.${b64(s)}, k=${oeffentlich()}`;
}
export function abonnieren(abo, geraet) {
  if (typeof abo?.endpoint !== 'string' || !ERLAUBT.test(abo.endpoint) || typeof abo.keys?.p256dh !== 'string' || typeof abo.keys?.auth !== 'string')
    throw Object.assign(new Error('Ungültige Anmeldung für Mitteilungen'), { code: 400 });
  S.los('INSERT OR REPLACE INTO push_abos(endpunkt, daten, geraet, angelegt) VALUES(?,?,?,?)', abo.endpoint, JSON.stringify({ endpoint: abo.endpoint, keys: abo.keys }), String(geraet || '').slice(0, 140), Date.now());
}
export function abmelden(endpunkt) { S.los('DELETE FROM push_abos WHERE endpunkt=?', endpunkt); }
export function sichtbar(geraet, an) { if (an) offen.set(geraet, Date.now() + 40000); else offen.delete(geraet); }
function appOffen() { const j = Date.now(); for (const b of offen.values()) if (b > j) return true; return false; }
// Gemeldet wird je Gerät: Wo Post gerade sichtbar offen ist, kommt nichts – die anderen Geräte bekommen die Mitteilung trotzdem
// (und damit auch die Zahl am App-Symbol). Anmeldungen ohne Gerätekennung (ältere) schweigen wie bisher, sobald Post irgendwo offen ist.
export async function melden(daten, { immer = false } = {}) {
  const text = JSON.stringify(daten); const jetzt = Date.now();
  for (const z of S.alle('SELECT * FROM push_abos')) {
    const kennung = String(z.geraet || '').includes('|') ? z.geraet.split('|')[0] : '';
    if (!immer && (kennung ? (offen.get(kennung) || 0) > jetzt : appOffen())) continue;
    const abo = JSON.parse(z.daten);
    try {
      const r = await fetch(abo.endpoint, { method: 'POST', body: verschluesseln(text, abo), signal: AbortSignal.timeout(10000),
        headers: { Authorization: anmeldung(abo.endpoint), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'high' } });
      if (r.status === 404 || r.status === 410) abmelden(abo.endpoint);
    } catch (e) { console.log('Push', e.message); }
  }
}
