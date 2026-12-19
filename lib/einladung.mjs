// Einladungen (2.13.0): .ics/text/calendar einer Mail lesen und als Karte zeigen. Antworten nur als Antwort-Mail mit METHOD:REPLY
// (kein Kalender in Post) – die Mail landet im Schreibfenster und geht erst beim Senden raus.
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import * as A from './abgleich.mjs';
import * as SE from './senden.mjs';

const cache = new Map();
function zeilen(t) { return String(t).replace(/\r?\n[ \t]/g, '').split(/\r?\n/); }
function wert(z) { const i = z.indexOf(':'); return i < 0 ? '' : z.slice(i + 1).replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1'); }
function param(z, n) { return new RegExp(`;${n}=("?)([^;:"]*)\\1`, 'i').exec(z.slice(0, z.indexOf(':')))?.[2] || ''; }
function zeit(z) {
  const v = wert(z).trim(); const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(v); if (!m) return null;
  if (!m[4]) return { ms: Date.UTC(+m[1], m[2] - 1, +m[3]), ganztags: true };
  if (m[7]) return { ms: Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]) };
  // Ortszeit mit TZID: für Anzeige genügt die Wanduhrzeit in Berlin (häufigster Fall), sonst als UTC
  const tz = param(z, 'TZID') || 'Europe/Berlin';
  const utc = Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  try { const off = new Date(new Date(utc).toLocaleString('en-US', { timeZone: tz })).getTime() - new Date(new Date(utc).toLocaleString('en-US', { timeZone: 'UTC' })).getTime(); return { ms: utc - off }; } catch { return { ms: utc }; }
}
export function lesen(text) {
  const z = zeilen(text); const methode = (z.find(x => /^METHOD:/i.test(x)) ? wert(z.find(x => /^METHOD:/i.test(x))) : '').toUpperCase();
  const a = z.findIndex(x => /^BEGIN:VEVENT/i.test(x)), e = z.findIndex((x, i) => i > a && /^END:VEVENT/i.test(x)); if (a < 0) return null;
  const ev = z.slice(a + 1, e < 0 ? undefined : e); const f = n => ev.find(x => new RegExp(`^${n}[;:]`, 'i').test(x));
  const beginn = f('DTSTART') ? zeit(f('DTSTART')) : null; if (!beginn) return null;
  const ende = f('DTEND') ? zeit(f('DTEND')) : null;
  const org = f('ORGANIZER');
  return { methode: methode || 'PUBLISH', uid: f('UID') ? wert(f('UID')) : '', titel: f('SUMMARY') ? wert(f('SUMMARY')) : '', ort: f('LOCATION') ? wert(f('LOCATION')) : '',
    beginn: beginn.ms, ende: ende?.ms || null, ganztags: !!beginn.ganztags, sequenz: f('SEQUENCE') ? +wert(f('SEQUENCE')) || 0 : 0,
    veranstalter: org ? { adresse: wert(org).replace(/^mailto:/i, '').toLowerCase(), name: param(org, 'CN') } : null, roh: ev };
}
export async function finden(id, anhaenge) {
  if (cache.has(id)) return cache.get(id);
  const a = anhaenge.find(x => /text\/calendar|application\/ics/i.test(x.typ || '') || /\.ics$/i.test(x.name || '')); if (!a || a.groesse > 300000) { cache.set(id, null); return null; }
  try {
    const t = []; await A.teilHolen(id, a.teil, async d => { for await (const c of d.content) t.push(c); });
    const e = lesen(Buffer.concat(t).toString('utf8')); if (e) e.teil = a.teil;
    cache.set(id, e); if (cache.size > 300) cache.delete(cache.keys().next().value);
    return e;
  } catch { return null; }
}
const ICS_ZEIT = ms => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const TEXT = { ACCEPTED: ['Zugesagt', 'Ich nehme gern teil.'], TENTATIVE: ['Vielleicht', 'Ich kann noch nicht sicher zusagen, versuche aber dabei zu sein.'], DECLINED: ['Abgesagt', 'Leider kann ich nicht teilnehmen.'] };
export async function antwort(id, anhaenge, status, ich) {
  const e = await finden(id, anhaenge); if (!e?.veranstalter?.adresse) throw Object.assign(new Error('Keine Einladung mit Veranstalter gefunden'), { code: 400 });
  if (!TEXT[status]) throw Object.assign(new Error('Ungültig'), { code: 400 });
  const kopie = e.roh.filter(z => /^(UID|DTSTART|DTEND|SEQUENCE|RECURRENCE-ID|ORGANIZER|SUMMARY)[;:]/i.test(z));
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Post//DE', 'METHOD:REPLY', 'BEGIN:VEVENT', ...kopie,
    `ATTENDEE;PARTSTAT=${status}${ich.name ? `;CN="${ich.name.replace(/"/g, '')}"` : ''}:mailto:${ich.adresse}`, `DTSTAMP:${ICS_ZEIT(Date.now())}`, 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
  const up = await SE.hochladen(Readable.from([Buffer.from(ics)]), 'antwort.ics', 'text/calendar; method=REPLY; charset=utf-8');
  return { an: e.veranstalter, text: TEXT[status][1], status: TEXT[status][0], anhang: { upload: up.id, name: 'antwort.ics', typ: 'text/calendar; method=REPLY; charset=utf-8', groesse: up.groesse }, id: crypto.randomUUID() };
}
