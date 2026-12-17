// Proton: läuft über hydroxide, eine freie Proton-Brücke (Container post-proton auf demselben Rechner, nur 127.0.0.1), die auch ohne
// Bezahltarif geht. Post meldet das Konto dort an und bekommt ein eigenes Brücken-Passwort für IMAP/SMTP.
// Die Brücke hält den Proton-Zugang verschlüsselt (Schlüssel = Brücken-Passwort, das nur Post kennt).
import fs from 'node:fs';
import path from 'node:path';
const DATEN = process.env.POST_DATEN || path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'daten');
const URL_ = process.env.POST_PROTON || 'http://127.0.0.1:11180';
export const IMAP_PORT = 11143, SMTP_PORT = 11025;
function schluessel() { try { return fs.readFileSync(path.join(DATEN, 'proton.key'), 'utf8').trim(); } catch { return ''; } }
async function ruf(weg, daten, zeit = 110000) {
  const k = schluessel(); if (!k) throw Object.assign(new Error('Proton ist auf diesem Server nicht eingerichtet'), { code: 503 });
  let r;
  try { r = await fetch(URL_ + weg, { method: daten ? 'POST' : 'GET', headers: { 'X-Steuer': k, 'Content-Type': 'application/json' }, body: daten ? JSON.stringify(daten) : undefined, signal: AbortSignal.timeout(zeit) }); }
  catch { throw Object.assign(new Error('Die Proton Mail Bridge läuft gerade nicht'), { code: 503 }); }
  return r.json();
}
export async function bereit() { try { return !!(await ruf('/status', null, 4000)).ok; } catch { return false; } }
export const status = () => ruf('/status');
export const anmelden = d => ruf('/anmelden', d);
export const abmelden = name => ruf('/abmelden', { name });
