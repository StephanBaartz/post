// Zugangsdaten verschlüsselt ablegen (AES-256-GCM). Der Schlüssel liegt getrennt von der Datenbank in daten/geheim.key (600).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

let SCHLUESSEL = null;
export function einrichten(daten) {
  const datei = path.join(daten, 'geheim.key');
  if (!fs.existsSync(datei)) fs.writeFileSync(datei, crypto.randomBytes(32).toString('base64'), { mode: 0o600 });
  SCHLUESSEL = Buffer.from(fs.readFileSync(datei, 'utf8').trim(), 'base64');
  if (SCHLUESSEL.length !== 32) throw new Error('geheim.key ist beschädigt');
}
export function verschluesseln(text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', SCHLUESSEL, iv);
  const roh = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return 'v1:' + Buffer.concat([iv, c.getAuthTag(), roh]).toString('base64');
}
export function entschluesseln(wert) {
  if (!wert) return '';
  const b = Buffer.from(String(wert).replace(/^v1:/, ''), 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', SCHLUESSEL, b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}
