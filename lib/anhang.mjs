// Anhänge ausliefern (2.12.0, 19.12.2026): jede Datei am Telefon öffnen können.
// - Inhalt einmal holen und zwischenspeichern (<daten>/anhang-cache, 0700, ältestes fliegt bei > 1 GB oder nach 14 Tagen)
// - Art am Inhalt erkennen (Magic Bytes), nicht nur am Content-Type (1984 & Co. schicken PDFs als octet-stream)
// - Umwandeln für die Anzeige: Office/iWork → PDF (Collabora convert-to), HEIC/TIFF/BMP → JPEG, Video → MP4 (H.264), Audio → M4A
// - Archive (zip, rar, 7z, tar, gz) per 7z auflisten und einzelne Dateien daraus wieder wie Anhänge behandeln
// - Weitergeleitete Mails (.eml) lesen, Range-Anfragen zum Spulen in Audio/Video
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { simpleParser } from 'mailparser';
import { aufbereiten } from './html.mjs';

let CACHE = '';
export function einrichten(daten) { CACHE = path.join(daten, 'anhang-cache'); fs.mkdirSync(CACHE, { recursive: true, mode: 0o700 }); aufraeumen(); setInterval(aufraeumen, 6 * 3600e3).unref(); }
function aufraeumen() {
  try {
    const l = fs.readdirSync(CACHE).map(n => { const p = path.join(CACHE, n); const s = fs.statSync(p); return { p, t: s.atimeMs, g: s.size, ordner: s.isDirectory() }; }).sort((a, b) => a.t - b.t);
    let summe = l.reduce((s, x) => s + x.g, 0);
    for (const x of l) if (Date.now() - x.t > 14 * 86400e3 || summe > 1e9) { fs.rmSync(x.p, { recursive: true, force: true }); summe -= x.g; }
  } catch {}
}
const COLLABORA = process.env.POST_COLLABORA || 'http://[::1]:9980';
const MAX = 200e6;
const laeuft = new Map();   // Schlüssel → Promise (gleiche Umwandlung nicht doppelt starten)
const einmal = (k, fn) => { if (!laeuft.has(k)) laeuft.set(k, fn().finally(() => laeuft.delete(k))); return laeuft.get(k); };
const fehler = (code, text) => Object.assign(new Error(text), { code });
const aufruf = (prog, args, { zeit = 120000, eingabe } = {}) => new Promise((ok, nein) => {
  const k = execFile(prog, args, { timeout: zeit, maxBuffer: 256e6, encoding: 'buffer' }, (e, out, err) => e ? nein(Object.assign(e, { stderr: String(err || '').slice(-400) })) : ok(out));
  if (eingabe) { k.stdin.end(eingabe); }
});

// ---------- Art erkennen ----------
const ENDUNG = {
  pdf: 'pdf', jpg: 'bild', jpeg: 'bild', png: 'bild', gif: 'bild', webp: 'bild', avif: 'bild', svg: 'svg', heic: 'foto', heif: 'foto', tif: 'foto', tiff: 'foto', bmp: 'foto',
  doc: 'office', docx: 'office', docm: 'office', odt: 'office', rtf: 'office', dot: 'office', dotx: 'office', wpd: 'office',
  xls: 'office', xlsx: 'office', xlsm: 'office', ods: 'office', ppt: 'office', pptx: 'office', pps: 'office', ppsx: 'office', odp: 'office', odg: 'office', vsd: 'office', vsdx: 'office',
  pages: 'iwork', numbers: 'iwork', key: 'iwork',
  csv: 'tabelle', tsv: 'tabelle',
  txt: 'text', log: 'text', md: 'markdown', markdown: 'markdown', json: 'text', xml: 'text', yml: 'text', yaml: 'text', ini: 'text', conf: 'text', sql: 'text', js: 'text', mjs: 'text', ts: 'text', css: 'text', py: 'text', sh: 'text', r: 'text', java: 'text', c: 'text', h: 'text', cpp: 'text', php: 'text', tex: 'text', srt: 'text', vtt: 'text',
  htm: 'html', html: 'html', eml: 'mail', msg: 'outlook', ics: 'kalender', ical: 'kalender', vcs: 'kalender', vcf: 'kontakt', vcard: 'kontakt',
  mp3: 'audio', m4a: 'audio', aac: 'audio', wav: 'audio', flac: 'audio', aif: 'audio', aiff: 'audio', caf: 'audio', ogg: 'audio-um', oga: 'audio-um', opus: 'audio-um', wma: 'audio-um', amr: 'audio-um', weba: 'audio-um',
  mp4: 'video', m4v: 'video', mov: 'video', '3gp': 'video-um', webm: 'video-um', mkv: 'video-um', avi: 'video-um', wmv: 'video-um', flv: 'video-um', ogv: 'video-um', mpg: 'video-um', mpeg: 'video-um',
  zip: 'archiv', rar: 'archiv', '7z': 'archiv', tar: 'archiv', gz: 'archiv', tgz: 'archiv', bz2: 'archiv', xz: 'archiv',
};
const TYP = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', svg: 'image/svg+xml',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', flac: 'audio/flac', aif: 'audio/aiff', aiff: 'audio/aiff', caf: 'audio/x-caf', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime',
  ics: 'text/calendar', ical: 'text/calendar', vcs: 'text/calendar', vcf: 'text/vcard', vcard: 'text/vcard', txt: 'text/plain', csv: 'text/plain', eml: 'message/rfc822' };

function magie(b) {
  const s = (a, z) => b.subarray(a, z).toString('latin1');
  if (s(0, 5) === '%PDF-') return { art: 'pdf', endung: 'pdf' };
  if (b[0] === 0x89 && s(1, 4) === 'PNG') return { art: 'bild', endung: 'png' };
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { art: 'bild', endung: 'jpg' };
  if (s(0, 4) === 'GIF8') return { art: 'bild', endung: 'gif' };
  if (s(0, 4) === 'RIFF' && s(8, 12) === 'WEBP') return { art: 'bild', endung: 'webp' };
  if (s(0, 4) === 'RIFF' && s(8, 12) === 'WAVE') return { art: 'audio', endung: 'wav' };
  if (s(0, 4) === 'RIFF' && s(8, 12) === 'AVI ') return { art: 'video-um', endung: 'avi' };
  if (s(4, 8) === 'ftyp') { const m = s(8, 12); if (/heic|heix|mif1|msf1|heis|hevc/.test(m)) return { art: 'foto', endung: 'heic' }; if (/avif/.test(m)) return { art: 'bild', endung: 'avif' }; if (/M4A |M4B /.test(m)) return { art: 'audio', endung: 'm4a' }; if (/qt  /.test(m)) return { art: 'video', endung: 'mov' }; return { art: 'video', endung: 'mp4' }; }
  if (s(0, 4) === 'II*\0' || s(0, 4) === 'MM\0*') return { art: 'foto', endung: 'tif' };
  if (s(0, 2) === 'BM' && b.length > 26) return { art: 'foto', endung: 'bmp' };
  if (s(0, 6) === 'Rar!\x1a\x07') return { art: 'archiv', endung: 'rar' };
  if (s(0, 6) === '7z\xbc\xaf\x27\x1c') return { art: 'archiv', endung: '7z' };
  if (b[0] === 0x1f && b[1] === 0x8b) return { art: 'archiv', endung: 'gz' };
  if (s(0, 4) === 'OggS') return { art: 'audio-um', endung: 'ogg' };
  if (s(0, 4) === '\x1aE\xdf\xa3') return { art: 'video-um', endung: 'webm' };
  if (s(0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return { art: 'audio', endung: 'mp3' };
  if (s(0, 4) === 'fLaC') return { art: 'audio', endung: 'flac' };
  if (b.readUInt32LE?.(0) === 0x223e9f78) return { art: 'tnef', endung: 'dat' };
  if (s(0, 8) === '\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1') return { art: 'ole', endung: '' };   // doc/xls/ppt/msg – Endung entscheidet
  if (s(0, 4) === 'PK\x03\x04') {
    const kopf = s(0, Math.min(b.length, 4000));
    if (/\[Content_Types\]\.xml|word\/|xl\/|ppt\//.test(kopf)) return { art: 'office', endung: /word\//.test(kopf) ? 'docx' : /xl\//.test(kopf) ? 'xlsx' : /ppt\//.test(kopf) ? 'pptx' : 'docx' };
    if (/mimetypeapplication\/vnd\.oasis\.opendocument\.(text|spreadsheet|presentation|graphics)/.test(kopf)) return { art: 'office', endung: { text: 'odt', spreadsheet: 'ods', presentation: 'odp', graphics: 'odg' }[RegExp.$1] };
    return { art: 'archiv', endung: 'zip' };
  }
  const t = s(0, 400).replace(/^﻿|^\xef\xbb\xbf/, '').trimStart();
  if (/^BEGIN:VCALENDAR/i.test(t)) return { art: 'kalender', endung: 'ics' };
  if (/^BEGIN:VCARD/i.test(t)) return { art: 'kontakt', endung: 'vcf' };
  if (/^<\?xml[\s\S]{0,200}<svg|^<svg/i.test(t)) return { art: 'svg', endung: 'svg' };
  if (/^(<!doctype html|<html)/i.test(t)) return { art: 'html', endung: 'html' };
  if (/^(Received|Return-Path|From|Message-ID|MIME-Version|Delivered-To|X-[\w-]+):/im.test(t.split('\n')[0] || '') && /\n(Subject|From):/i.test(s(0, 8000))) return { art: 'mail', endung: 'eml' };
  return null;
}
function textartig(b) {
  const n = Math.min(b.length, 8000); if (!n) return true; let schlecht = 0;
  for (let i = 0; i < n; i++) { const c = b[i]; if (c === 0) return false; if (c < 9 || (c > 13 && c < 32)) schlecht++; }
  return schlecht / n < 0.02;
}
export function bestimmen(name, typ, b) {
  const endung = (String(name || '').split('.').length > 1 ? String(name).split('.').pop() : '').toLowerCase();
  const m = b ? magie(b) : null;
  let art = ENDUNG[endung] || '';
  if (m && m.art !== 'ole') {
    // Inhalt schlägt Endung, außer die Endung ist genauer (z. B. docx ist auch ein ZIP, Pages ist ein ZIP)
    if (!(m.art === 'archiv' && ['office', 'iwork'].includes(art)) && !(m.art === 'video' && art === 'audio') && !(art === 'markdown' && m.art === 'html')) art = m.art;
  } else if (m?.art === 'ole' && !['office', 'outlook'].includes(art)) art = 'office';
  if (!art) {
    const t = String(typ || '').toLowerCase();
    if (/pdf/.test(t)) art = 'pdf'; else if (/^image\/(jpe?g|png|gif|webp|avif)/.test(t)) art = 'bild'; else if (/^image\/(heic|heif|tiff|bmp)/.test(t)) art = 'foto';
    else if (/^image\/svg/.test(t)) art = 'svg'; else if (/calendar/.test(t)) art = 'kalender'; else if (/vcard/.test(t)) art = 'kontakt'; else if (/rfc822/.test(t)) art = 'mail';
    else if (/^audio\//.test(t)) art = 'audio-um'; else if (/^video\//.test(t)) art = 'video-um'; else if (/^text\/html/.test(t)) art = 'html'; else if (/^text\//.test(t)) art = 'text';
    else if (/word|excel|spreadsheet|presentation|powerpoint|opendocument|rtf/.test(t)) art = 'office'; else if (/zip|rar|7z|tar|compressed/.test(t)) art = 'archiv';
    else if (b && textartig(b)) art = 'text';
  }
  const echteEndung = m?.endung || endung;
  return { art: art || 'unbekannt', endung: echteEndung, typ: TYP[echteEndung] || TYP[endung] || (art === 'text' || art === 'markdown' || art === 'tabelle' ? 'text/plain' : 'application/octet-stream') };
}

// ---------- Quelle: Anhang der Mail, Datei in einem Archiv, Anhang einer angehängten Mail ----------
const schluessel = (...t) => crypto.createHash('sha256').update(t.join('\u0000')).digest('hex').slice(0, 32);
async function zwischen(k, holen) {
  const datei = path.join(CACHE, k);
  try { const b = fs.readFileSync(datei); fs.utimesSync(datei, new Date(), new Date()); return b; } catch {}
  return einmal(k, async () => { const b = await holen(); if (b.length <= MAX) { const tmp = datei + '.' + process.pid + '.neu'; fs.writeFileSync(tmp, b, { mode: 0o600 }); fs.renameSync(tmp, datei); } return b; });
}
// holeAnhang(): Buffer des Mail-Anhangs (teilHolen der App), Ergebnis im Zwischenspeicher
export async function quelle({ mailId, kennung, a, teilHolen, archiv, mailteil }) {
  const k0 = schluessel('roh', mailId, kennung);
  let b = await zwischen(k0, async () => { const teile = []; await teilHolen(mailId, kennung, async d => { for await (const c of d.content) teile.push(c); }); return Buffer.concat(teile); });
  let name = a.name || 'Anhang', typ = a.typ || '', basis = k0;
  for (const [art, wert] of [['archiv', archiv], ['mailteil', mailteil]]) {
    if (wert == null || wert === '') continue;
    // Pfad wie "3" oder "3/1" (verschachtelt: Datei in einem Archiv in einem Archiv)
    for (const nr of String(wert).split('/')) {
      if (art === 'archiv') { const l = await archivListe(basis, b); const e = l.dateien[+nr]; if (!e) throw fehler(404, 'Datei im Archiv fehlt'); const k = schluessel('archiv', basis, nr); b = await zwischen(k, () => archivDatei(basis, b, e.pfad)); name = e.name; typ = ''; basis = k; }
      else { const p = await mailLesen(basis, b); const t = p.anhaenge[+nr]; if (!t) throw fehler(404, 'Anhang fehlt'); const k = schluessel('mailteil', basis, nr); b = await zwischen(k, async () => (await simpleParser(b)).attachments[+nr].content); name = t.name; typ = t.typ; basis = k; }
    }
  }
  return { b, name, typ, basis, ...bestimmen(name, typ, b) };
}

// ---------- Archive über 7z ----------
async function archivListe(basis, b) {
  return einmal('liste' + basis, async () => {
    const datei = path.join(CACHE, basis);
    if (!fs.existsSync(datei)) fs.writeFileSync(datei, b, { mode: 0o600 });
    let out; try { out = (await aufruf('7z', ['l', '-slt', '-ba', '-p', datei], { zeit: 30000 })).toString('utf8'); }
    catch (e) { if (/password|Wrong password|Can not open encrypted/i.test(e.stderr + (e.stdout || ''))) throw fehler(422, 'Das Archiv ist mit Passwort geschützt.'); throw fehler(422, 'Das Archiv lässt sich nicht lesen.'); }
    const dateien = [];
    for (const block of out.split(/\r?\n\r?\n/)) {
      const f = Object.fromEntries(block.split(/\r?\n/).map(z => z.split(' = ')).filter(x => x.length >= 2).map(([k, ...v]) => [k.trim(), v.join(' = ')]));
      if (!f.Path || f.Folder === '+' || /^d/i.test(f.Attributes || '')) continue;
      if (/(^|\/)(__MACOSX|\.DS_Store)/.test(f.Path)) continue;
      dateien.push({ pfad: f.Path, name: f.Path.split('/').pop(), ordner: f.Path.includes('/') ? f.Path.slice(0, f.Path.lastIndexOf('/')) : '', groesse: +f.Size || 0, verschluesselt: f.Encrypted === '+' });
    }
    // gzip/tar.gz: eine Datei ohne Namen → nach dem Archivnamen benennen
    return { dateien: dateien.slice(0, 2000), mehr: dateien.length > 2000 };
  });
}
async function archivDatei(basis, b, pfad) {
  const datei = path.join(CACHE, basis); if (!fs.existsSync(datei)) fs.writeFileSync(datei, b, { mode: 0o600 });
  try { return await aufruf('7z', ['e', '-so', '-p', datei, pfad], { zeit: 60000 }); }
  catch (e) { throw fehler(422, /password/i.test(e.stderr) ? 'Diese Datei im Archiv ist mit Passwort geschützt.' : 'Die Datei lässt sich nicht entpacken.'); }
}
export async function archiv(q) { const l = await archivListe(q.basis, q.b); return { dateien: l.dateien.map((d, nr) => ({ nr, name: d.name, ordner: d.ordner, groesse: d.groesse, verschluesselt: d.verschluesselt, art: bestimmen(d.name, '', null).art })), mehr: l.mehr }; }

// ---------- Angehängte Mail (.eml) ----------
async function mailLesen(basis, b) {
  return einmal('mail' + basis, async () => {
    const p = await simpleParser(b, { skipImageLinks: true, skipTextLinks: true });
    const adr = x => (x?.value || []).map(v => ({ name: v.name || '', adresse: v.address || '' }));
    const anhaenge = (p.attachments || []).map((t, nr) => ({ nr, name: t.filename || `Anhang ${nr + 1}`, typ: t.contentType || '', groesse: t.size || t.content?.length || 0, cid: t.contentId || '', inline: t.contentDisposition === 'inline' }));
    let html = null;
    if (p.html) { const h = aufbereiten(String(p.html), { id: 0, inline: [], bilder: false }); html = { html: h.html, stile: h.stile, blockiert: h.blockiert, tracker: h.tracker }; }
    return { betreff: p.subject || '', von: adr(p.from), an: adr(p.to), cc: adr(p.cc), datum: p.date ? +p.date : null, text: p.text || '', html, anhaenge: anhaenge.filter(a => !(a.inline && a.cid && /^image\//.test(a.typ))).map(a => ({ ...a, art: bestimmen(a.name, a.typ, null).art })) };
  });
}
export const mail = q => mailLesen(q.basis, q.b);

// ---------- Umwandeln ----------
export async function umwandeln(q, ziel) {
  const k = schluessel('als', q.basis, ziel);
  return zwischen(k, async () => {
    if (ziel === 'pdf') {
      if (q.art === 'iwork') { const v = await iworkVorschau(q); if (v.pdf) return v.pdf; throw fehler(422, 'Diese Datei enthält keine Vorschau. Am iPhone mit Teilen → Pages/Numbers/Keynote öffnen.'); }
      const form = new FormData(); form.append('data', new Blob([q.b]), q.name.replace(/[^\w.-]+/g, '_') || 'datei.' + q.endung);
      let r; try { r = await fetch(COLLABORA + '/cool/convert-to/pdf', { method: 'POST', body: form, signal: AbortSignal.timeout(120000) }); }
      catch { throw fehler(503, 'Die Office-Umwandlung (Collabora) antwortet gerade nicht.'); }
      if (!r.ok) throw fehler(422, 'Diese Datei lässt sich nicht als PDF darstellen.');
      return Buffer.from(await r.arrayBuffer());
    }
    if (ziel === 'html') {   // Tabellen (xlsx/xls/ods): als HTML-Tabelle, alle Blätter – am Telefon viel besser lesbar als ein A4-PDF
      const form = new FormData(); form.append('data', new Blob([q.b]), 'tabelle.' + (q.endung || 'xlsx'));
      let r; try { r = await fetch(COLLABORA + '/cool/convert-to/html', { method: 'POST', body: form, signal: AbortSignal.timeout(120000) }); }
      catch { throw fehler(503, 'Die Office-Umwandlung (Collabora) antwortet gerade nicht.'); }
      if (!r.ok) throw fehler(422, 'Diese Tabelle lässt sich nicht darstellen.');
      const h = aufbereiten(await r.text(), { id: 0, inline: [], bilder: false });
      return Buffer.from(JSON.stringify({ html: h.html.replace(/<img\b[^>]*>/gi, ''), stile: h.stile }));
    }
    if (ziel === 'jpg') {
      if (q.art === 'iwork') { const v = await iworkVorschau(q); if (v.bild) return v.bild; throw fehler(422, 'Keine Vorschau enthalten'); }
      const ein = path.join(CACHE, q.basis + '.ein.' + (q.endung || 'bin')), aus = path.join(CACHE, q.basis + '.aus.jpg');
      fs.writeFileSync(ein, q.b, { mode: 0o600 });
      try {
        if (q.endung === 'heic' || q.endung === 'heif') await aufruf('heif-convert', ['-q', '88', ein, aus], { zeit: 60000 });
        else await aufruf('ffmpeg', ['-y', '-v', 'error', '-i', ein, '-frames:v', '1', '-q:v', '3', aus], { zeit: 60000 });
        return fs.readFileSync(aus);
      } catch { throw fehler(422, 'Das Bild lässt sich nicht umwandeln.'); }
      finally { fs.rmSync(ein, { force: true }); fs.rmSync(aus, { force: true }); }
    }
    if (ziel === 'mp4' || ziel === 'm4a') {
      const ein = path.join(CACHE, q.basis + '.ein'), aus = path.join(CACHE, q.basis + '.aus.' + ziel);
      fs.writeFileSync(ein, q.b, { mode: 0o600 });
      const args = ziel === 'mp4'
        ? ['-y', '-v', 'error', '-i', ein, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '24', '-vf', "scale='min(1280,iw)':-2", '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', aus]
        : ['-y', '-v', 'error', '-i', ein, '-vn', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', aus];
      try { await aufruf('nice', ['-n', '10', 'ffmpeg', ...args], { zeit: 300000 }); return fs.readFileSync(aus); }
      catch { throw fehler(422, ziel === 'mp4' ? 'Das Video lässt sich nicht umwandeln.' : 'Die Tonaufnahme lässt sich nicht umwandeln.'); }
      finally { fs.rmSync(ein, { force: true }); fs.rmSync(aus, { force: true }); }
    }
    throw fehler(400, 'Unbekanntes Ziel');
  });
}
// Pages/Numbers/Keynote: ZIP mit QuickLook/Preview.pdf oder preview.jpg
async function iworkVorschau(q) {
  try {
    const l = await archivListe(q.basis, q.b);
    const pdf = l.dateien.find(d => /quicklook\/preview\.pdf$/i.test(d.pfad));
    if (pdf) return { pdf: await archivDatei(q.basis, q.b, pdf.pfad) };
    const bild = l.dateien.filter(d => /preview(-web)?\.jpe?g$|thumbnail\.jpe?g$/i.test(d.pfad)).sort((a, b) => b.groesse - a.groesse)[0];
    if (bild) return { bild: await archivDatei(q.basis, q.b, bild.pfad) };
  } catch {}
  return {};
}

// ---------- Ausliefern mit Range ----------
const SICHER = /^(image\/(png|jpeg|gif|webp|avif)|application\/pdf|text\/plain|text\/calendar|text\/vcard|video\/(mp4|quicktime)|audio\/(mpeg|mp4|aac|wav|flac|aiff|x-caf))$/i;
export function senden(req, res, b, { typ, name, inline }) {
  const sicher = SICHER.test(typ);
  const kopf = { 'Content-Type': sicher ? (typ.startsWith('text/') ? typ + '; charset=utf-8' : typ) : 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=86400',
    'Content-Disposition': `${inline && sicher ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(name)}`, 'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; media-src 'self'; sandbox" };
  if (/^(application\/pdf|video\/|audio\/)/.test(typ)) kopf['Content-Security-Policy'] = "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; media-src 'self'";
  const r = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (r && (r[1] || r[2])) {
    let von = r[1] ? +r[1] : Math.max(0, b.length - +r[2]), bis = r[1] && r[2] ? Math.min(+r[2], b.length - 1) : b.length - 1;
    if (von >= b.length || von > bis) { res.writeHead(416, { 'Content-Range': `bytes */${b.length}` }); return res.end(); }
    res.writeHead(206, { ...kopf, 'Content-Range': `bytes ${von}-${bis}/${b.length}`, 'Content-Length': bis - von + 1 });
    return res.end(req.method === 'HEAD' ? undefined : b.subarray(von, bis + 1));
  }
  res.writeHead(200, { ...kopf, 'Content-Length': b.length }); res.end(req.method === 'HEAD' ? undefined : b);
}
// Was der Betrachter braucht: Art, wie angezeigt wird (als), Größe
const TABELLE = ['xls', 'xlsx', 'xlsm', 'xlsb', 'ods', 'fods'];
export function info(q) {
  const blatt = q.art === 'office' && TABELLE.includes(q.endung);
  const als = blatt ? 'html' : { foto: 'jpg', office: 'pdf', iwork: 'pdf', 'video-um': 'mp4', 'audio-um': 'm4a' }[q.art] || '';
  const art = blatt ? 'blatt' : { 'video-um': 'video', 'audio-um': 'audio', foto: 'bild', iwork: 'pdf', office: 'pdf' }[q.art] || q.art;
  return { art, quelleArt: q.art, als, name: q.name, endung: q.endung, typ: q.typ, groesse: q.b.length, text: q.art === 'unbekannt' && textartig(q.b) };
}
