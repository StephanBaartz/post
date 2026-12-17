// Anmeldedaten je Konto: klassisch (Benutzer + Passwort) oder Microsoft-Anmeldung (OAuth 2, kein Passwort bei Post).
// Bei Microsoft liegt nur das Erneuerungs-Zeichen verschlüsselt in der Datenbank; das kurzlebige Zugangs-Zeichen bleibt im Speicher.
import * as S from './speicher.mjs';
import { verschluesseln, entschluesseln } from './geheim.mjs';

// Öffentliche Kennung von Mozilla Thunderbird bei Microsoft (steht offen im Thunderbird-Quelltext). Hochschulen und Firmen
// haben Thunderbird fast immer schon freigegeben; eine eigene Kennung müsste die IT der Hochschule erst genehmigen.
export const MS_KENNUNG = process.env.POST_MS_KENNUNG || '9e5f94bc-e8a4-4e73-b8be-63364c29d753';
const MS_UMFANG = 'https://outlook.office.com/IMAP.AccessAsUser.All https://outlook.office.com/SMTP.Send offline_access openid profile email';
const MS = 'https://login.microsoftonline.com';
const frisch = new Map();     // konto-id → { token, bis }
const laufend = new Map();    // anmelde-id → { tenant, device_code, ablauf, adresse, pause }

async function msRuf(tenant, weg, felder) {
  const r = await fetch(`${MS}/${tenant}/oauth2/v2.0/${weg}`, { method: 'POST', body: new URLSearchParams(felder), signal: AbortSignal.timeout(20000) });
  return { ok: r.ok, d: await r.json().catch(() => ({})) };
}
async function mandant(adresse) {
  const domain = adresse.split('@')[1].toLowerCase();
  if (/^(outlook|hotmail|live|msn)\.[a-z.]+$/.test(domain)) return 'consumers';
  try { const r = await fetch(`${MS}/${domain}/v2.0/.well-known/openid-configuration`, { signal: AbortSignal.timeout(8000) }); const d = await r.json(); const m = /microsoftonline\.com\/([0-9a-f-]{36})\//.exec(d.issuer || ''); if (m) return m[1]; } catch {}
  return 'organizations';
}
export async function msStarten(adresse) {
  const tenant = await mandant(adresse);
  const { ok, d } = await msRuf(tenant, 'devicecode', { client_id: MS_KENNUNG, scope: MS_UMFANG });
  if (!ok || !d.device_code) throw Object.assign(new Error('Microsoft lässt die Anmeldung für dieses Konto nicht starten: ' + String(d.error_description || d.error || '').split('\r')[0].slice(0, 200)), { code: 502 });
  const id = crypto.randomUUID();
  laufend.set(id, { tenant, device_code: d.device_code, ablauf: Date.now() + (d.expires_in || 900) * 1000, adresse, pause: (d.interval || 5) * 1000 });
  for (const [k, v] of laufend) if (v.ablauf < Date.now()) laufend.delete(k);
  return { id, code: d.user_code, url: d.verification_uri || 'https://login.microsoft.com/device', ablauf: d.expires_in || 900, pause: d.interval || 5 };
}
// Einmal nachfragen: { wartet } oder { zeichen: {...}, benutzer }
export async function msAbholen(id) {
  const a = laufend.get(id); if (!a) throw Object.assign(new Error('Die Anmeldung ist abgelaufen, bitte neu starten'), { code: 410 });
  const { ok, d } = await msRuf(a.tenant, 'token', { client_id: MS_KENNUNG, grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: a.device_code });
  if (!ok) {
    if (d.error === 'authorization_pending' || d.error === 'slow_down') return { wartet: true };
    laufend.delete(id);
    const t = String(d.error_description || d.error || '');
    if (d.error === 'expired_token') throw Object.assign(new Error('Der Code ist abgelaufen, bitte neu starten'), { code: 410 });
    if (d.error === 'authorization_declined') throw Object.assign(new Error('Die Anmeldung wurde bei Microsoft abgelehnt'), { code: 400 });
    if (/AADSTS(65001|90094|650052|65004)/.test(t)) throw Object.assign(new Error('Deine Hochschule verlangt, dass ein Administrator dieses Mail-Programm freigibt. Ohne diese Freigabe geht es nicht.'), { code: 403 });
    if (/AADSTS(53003|53000|50158|530032)/.test(t)) throw Object.assign(new Error('Die Sicherheitsregeln der Hochschule blocken diese Anmeldung (Gerät oder Ort nicht zugelassen).'), { code: 403 });
    throw Object.assign(new Error('Microsoft meldet: ' + t.split('\r')[0].slice(0, 220)), { code: 400 });
  }
  laufend.delete(id);
  let benutzer = a.adresse;
  try { const p = JSON.parse(Buffer.from(d.id_token.split('.')[1], 'base64url').toString()); benutzer = (p.preferred_username || p.email || p.upn || a.adresse).toLowerCase(); } catch {}
  return { benutzer, token: d.access_token, ablage: 'oauth:' + JSON.stringify({ art: 'ms', tenant: a.tenant, erneuern: d.refresh_token }), bis: Date.now() + (d.expires_in || 3600) * 1000 };
}
async function msErneuern(k, o) {
  const { ok, d } = await msRuf(o.tenant, 'token', { client_id: MS_KENNUNG, grant_type: 'refresh_token', refresh_token: o.erneuern, scope: MS_UMFANG });
  if (!ok || !d.access_token) throw Object.assign(new Error('Microsoft-Anmeldung abgelaufen – bitte das Konto in den Einstellungen neu anmelden'), { authenticationFailed: true, code: 401 });
  if (d.refresh_token && d.refresh_token !== o.erneuern) S.los('UPDATE konten SET passwort=? WHERE id=?', verschluesseln('oauth:' + JSON.stringify({ ...o, erneuern: d.refresh_token })), k.id);
  frisch.set(k.id, { token: d.access_token, bis: Date.now() + (d.expires_in || 3600) * 1000 });
  return d.access_token;
}
// ---------- Google: Anmeldung mit eigenem Google-Zugang der App (einmal in den Einstellungen hinterlegt) ----------
const G_UMFANG = 'https://mail.google.com/ openid email';
const gLaufend = new Map();   // state → { pruefer, adresse, name, ablauf, weiter }
export function googleDaten() { const g = S.einstellung('_google'); return g?.id && g?.geheim ? { id: g.id, geheim: entschluesseln(g.geheim) } : null; }
export function googleSetzen(id, geheim) { if (!id) return S.einstellungSetzen('_google', null); const alt = S.einstellung('_google'); S.einstellungSetzen('_google', { id: String(id).trim(), geheim: geheim ? verschluesseln(String(geheim).trim()) : alt?.geheim }); }
export function googleStart(basis, adresse, name) {
  const g = googleDaten(); if (!g) throw Object.assign(new Error('Die Google-Anmeldung ist noch nicht eingerichtet'), { code: 400 });
  const state = crypto.randomUUID(), pruefer = Buffer.from(crypto.getRandomValues(new Uint8Array(48))).toString('base64url');
  gLaufend.set(state, { pruefer, adresse, name, ablauf: Date.now() + 15 * 60000, weiter: basis + '/api/oauth/google/zurueck' });
  for (const [k, v] of gLaufend) if (v.ablauf < Date.now()) gLaufend.delete(k);
  return crypto.subtle.digest('SHA-256', new TextEncoder().encode(pruefer)).then(h => 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({ client_id: g.id, redirect_uri: basis + '/api/oauth/google/zurueck',
    response_type: 'code', scope: G_UMFANG, access_type: 'offline', prompt: 'consent', state, code_challenge: Buffer.from(h).toString('base64url'), code_challenge_method: 'S256', ...(adresse ? { login_hint: adresse } : {}) }));
}
export async function googleAbschluss(state, code) {
  const a = gLaufend.get(state); if (!a || a.ablauf < Date.now()) throw Object.assign(new Error('Die Anmeldung ist abgelaufen, bitte in Post neu starten'), { code: 410 });
  gLaufend.delete(state); const g = googleDaten();
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ client_id: g.id, client_secret: g.geheim, code, code_verifier: a.pruefer, grant_type: 'authorization_code', redirect_uri: a.weiter }), signal: AbortSignal.timeout(20000) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) throw Object.assign(new Error('Google meldet: ' + String(d.error_description || d.error || r.status).slice(0, 200)), { code: 400 });
  if (!d.refresh_token) throw Object.assign(new Error('Google hat keine dauerhafte Freigabe erteilt. Bitte unter myaccount.google.com/permissions den Zugriff von Post entfernen und neu anmelden.'), { code: 400 });
  let benutzer = a.adresse; try { benutzer = JSON.parse(Buffer.from(d.id_token.split('.')[1], 'base64url').toString()).email.toLowerCase(); } catch {}
  return { benutzer, name: a.name, token: d.access_token, ablage: 'oauth:' + JSON.stringify({ art: 'google', erneuern: d.refresh_token }), bis: Date.now() + (d.expires_in || 3600) * 1000 };
}
async function googleErneuern(k, o) {
  const g = googleDaten(); if (!g) throw Object.assign(new Error('Google-Anmeldung ist nicht mehr eingerichtet'), { authenticationFailed: true, code: 401 });
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body: new URLSearchParams({ client_id: g.id, client_secret: g.geheim, grant_type: 'refresh_token', refresh_token: o.erneuern }), signal: AbortSignal.timeout(20000) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) throw Object.assign(new Error('Google-Anmeldung abgelaufen – bitte das Konto neu anmelden'), { authenticationFailed: true, code: 401 });
  frisch.set(k.id, { token: d.access_token, bis: Date.now() + (d.expires_in || 3600) * 1000 });
  return d.access_token;
}
export function merken(kontoId, token, bis) { frisch.set(kontoId, { token, bis }); }
export const istOauth = k => { try { return entschluesseln(k.passwort).startsWith('oauth:'); } catch { return false; } };
// Für imapflow ({ user, pass } oder { user, accessToken }) und nodemailer
export async function anmeldung(k) {
  const geheim = entschluesseln(k.passwort);
  if (!geheim.startsWith('oauth:')) return { user: k.benutzer, pass: geheim };
  const f = frisch.get(k.id);
  if (f && f.bis - Date.now() > 5 * 60000) return { user: k.benutzer, accessToken: f.token };
  const o = JSON.parse(geheim.slice(6));
  return { user: k.benutzer, accessToken: o.art === 'google' ? await googleErneuern(k, o) : await msErneuern(k, o) };
}
export async function smtpAnmeldung(k) { const a = await anmeldung(k); return a.accessToken ? { type: 'OAuth2', user: a.user, accessToken: a.accessToken } : a; }
