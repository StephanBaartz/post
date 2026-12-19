// Regeln auf dem Server (2.13.0, Vorbild: photon server/src/mail/rules.ts): laufen bei neuen Eingangsmails, bevor gemeldet wird.
// Bedingungen: Absender, Betreff, Empfänger, Anhang – dazu wahlweise eine Klartext-Bedingung, die Claude (Haiku) entscheidet.
// Aktionen: verschieben, archivieren, gelesen, markieren, VIP, löschen (Papierkorb), stummschalten.
import * as S from './speicher.mjs';
import * as A from './abgleich.mjs';
import * as KI from './ki.mjs';

export function einrichten() {
  S.db.exec(`
  CREATE TABLE IF NOT EXISTS regeln (id INTEGER PRIMARY KEY, name TEXT NOT NULL DEFAULT '', aktiv INTEGER NOT NULL DEFAULT 1, reihe INTEGER NOT NULL DEFAULT 0,
    konto INTEGER, alle INTEGER NOT NULL DEFAULT 1, bedingungen TEXT NOT NULL DEFAULT '[]', ki TEXT NOT NULL DEFAULT '', aktionen TEXT NOT NULL DEFAULT '{}',
    treffer INTEGER NOT NULL DEFAULT 0, zuletzt INTEGER NOT NULL DEFAULT 0, angelegt INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS regel_lauf (id INTEGER PRIMARY KEY, zeit INTEGER NOT NULL, regel INTEGER NOT NULL, mail INTEGER NOT NULL, betreff TEXT NOT NULL DEFAULT '', von TEXT NOT NULL DEFAULT '', aktionen TEXT NOT NULL DEFAULT '');
  `);
}

const FELDER = ['von', 'betreff', 'an', 'anhang'];
const OPS = ['enthaelt', 'ist', 'beginnt', 'endet', 'nicht'];
export function pruefen(b) {
  const bed = (Array.isArray(b.bedingungen) ? b.bedingungen : []).slice(0, 12).map(x => ({ feld: FELDER.includes(x.feld) ? x.feld : 'von', op: OPS.includes(x.op) ? x.op : 'enthaelt', wert: String(x.wert ?? '').trim().slice(0, 200) }))
    .filter(x => x.feld === 'anhang' || x.wert);
  const a = b.aktionen || {};
  const ablage = ['verschieben', 'archiv', 'loeschen'].includes(a.ablage) ? a.ablage : '';
  const aktionen = { gelesen: !!a.gelesen, markieren: !!a.markieren, vip: !!a.vip, stumm: !!a.stumm, ablage, ziel: ablage === 'verschieben' ? +a.ziel || 0 : 0 };
  const ki = String(b.ki || '').trim().slice(0, 500);
  if (!bed.length && !ki) throw Object.assign(new Error('Bitte mindestens eine Bedingung angeben'), { code: 400 });
  if (!aktionen.gelesen && !aktionen.markieren && !aktionen.vip && !aktionen.stumm && !ablage) throw Object.assign(new Error('Bitte mindestens eine Aktion wählen'), { code: 400 });
  if (ablage === 'verschieben') {
    const o = S.eine('SELECT konto FROM ordner WHERE id=?', aktionen.ziel); if (!o) throw Object.assign(new Error('Zielordner fehlt'), { code: 400 });
    if (b.konto && +b.konto !== o.konto) throw Object.assign(new Error('Der Zielordner gehört zu einem anderen Konto'), { code: 400 });
  }
  return { name: String(b.name || '').trim().slice(0, 80), aktiv: b.aktiv === false ? 0 : 1, konto: +b.konto || null, alle: b.alle === false ? 0 : 1, bedingungen: bed, ki, aktionen };
}
export function liste() {
  return S.alle('SELECT * FROM regeln ORDER BY reihe, id').map(r => ({ ...r, aktiv: !!r.aktiv, alle: !!r.alle, bedingungen: JSON.parse(r.bedingungen), aktionen: JSON.parse(r.aktionen) }));
}
export function protokoll() { return S.alle('SELECT * FROM regel_lauf ORDER BY id DESC LIMIT 60'); }
export function speichern(b) {
  const r = pruefen(b);
  if (b.id) { S.los('UPDATE regeln SET name=?, aktiv=?, konto=?, alle=?, bedingungen=?, ki=?, aktionen=? WHERE id=?', r.name, r.aktiv, r.konto, r.alle, JSON.stringify(r.bedingungen), r.ki, JSON.stringify(r.aktionen), +b.id); return +b.id; }
  const n = S.eine('SELECT count(*) AS n FROM regeln').n; if (n >= 200) throw Object.assign(new Error('Mehr als 200 Regeln gehen nicht'), { code: 400 });
  return Number(S.los('INSERT INTO regeln(name, aktiv, reihe, konto, alle, bedingungen, ki, aktionen, angelegt) VALUES(?,?,?,?,?,?,?,?,?)', r.name, r.aktiv, n, r.konto, r.alle, JSON.stringify(r.bedingungen), r.ki, JSON.stringify(r.aktionen), Date.now()).lastInsertRowid);
}
export function entfernen(id) { S.los('DELETE FROM regeln WHERE id=?', id); }
export function umschalten(id, aktiv) { S.los('UPDATE regeln SET aktiv=? WHERE id=?', aktiv ? 1 : 0, id); }
export function reihenfolge(ids) { ids.forEach((id, i) => S.los('UPDATE regeln SET reihe=? WHERE id=?', i, +id)); }

// Eine Bedingung gegen eine Mail-Zeile (mails-Tabelle)
function passt1(c, m) {
  if (c.feld === 'anhang') return c.op === 'nicht' ? !m.anhang : !!m.anhang;
  const w = c.wert.toLowerCase();
  const werte = c.feld === 'von' ? [m.von, m.von_name, `${m.von_name} <${m.von}>`] : c.feld === 'betreff' ? [m.betreff]
    : [...JSON.parse(m.an || '[]'), ...JSON.parse(m.cc || '[]')].flatMap(a => [a.adresse, a.name]);
  const l = werte.map(x => String(x || '').toLowerCase());
  const t = x => c.op === 'ist' ? x === w : c.op === 'beginnt' ? x.startsWith(w) : c.op === 'endet' ? x.endsWith(w) : x.includes(w);
  return c.op === 'nicht' ? !l.some(x => x.includes(w)) : l.some(t);
}
function strukturPasst(r, m) {
  if (r.konto && r.konto !== m.konto) return false;
  if (!r.bedingungen.length) return true;
  return r.alle ? r.bedingungen.every(c => passt1(c, m)) : r.bedingungen.some(c => passt1(c, m));
}
// Welche Mails passen auf eine Regel? ki=false: Claude-Bedingung nicht prüfen (Vorschau ohne Kosten)
async function treffer(r, mails, { ki = true } = {}) {
  let l = mails.filter(m => strukturPasst(r, m));
  if (r.ki && l.length) {
    if (!ki) return { l, kiOffen: true };
    const ja = new Set();
    for (let i = 0; i < l.length; i += 20) { try { for (const id of await KI.regelPruefen(r.ki, l.slice(i, i + 20))) ja.add(id); } catch (e) { console.log(new Date().toISOString(), 'Regel-KI', r.id, e.message); } }
    l = l.filter(m => ja.has(m.id));
  }
  return { l, kiOffen: false };
}
async function ausfuehren(r, ml) {
  const ids = ml.map(m => m.id); if (!ids.length) return;
  const a = r.aktionen; const getan = [];
  if (a.gelesen) { await A.flaggen(ids, 'gelesen', true).catch(() => {}); getan.push('gelesen'); }
  if (a.markieren) { await A.flaggen(ids, 'markiert', true).catch(() => {}); getan.push('markiert'); }
  if (a.vip) { for (const m of ml) { S.los('INSERT OR IGNORE INTO kontakte(adresse, name) VALUES(?, ?)', m.von, m.von_name || ''); S.los('UPDATE kontakte SET vip=1 WHERE adresse=?', m.von); } getan.push('VIP'); }
  if (a.stumm) { for (const m of ml) if (m.faden) S.los('INSERT OR IGNORE INTO stumm(faden) VALUES(?)', m.faden); getan.push('stumm'); }
  if (a.ablage === 'archiv') { await A.verschieben(ids, 'archive'); getan.push('archiviert'); }
  else if (a.ablage === 'loeschen') { await A.loeschen(ids); getan.push('gelöscht'); }
  else if (a.ablage === 'verschieben') {
    const o = S.eine('SELECT id, konto, name FROM ordner WHERE id=?', a.ziel);
    const dort = o ? ml.filter(m => m.konto === o.konto && m.ordner !== o.id).map(m => m.id) : [];
    if (dort.length) { await A.verschieben(dort, o.id); getan.push('→ ' + o.name); }
  }
  S.los('UPDATE regeln SET treffer=treffer+?, zuletzt=? WHERE id=?', ids.length, Date.now(), r.id);
  for (const m of ml) S.los('INSERT INTO regel_lauf(zeit, regel, mail, betreff, von, aktionen) VALUES(?,?,?,?,?,?)', Date.now(), r.id, m.id, String(m.betreff || '').slice(0, 120), m.von, getan.join(', '));
  S.los('DELETE FROM regel_lauf WHERE id < (SELECT max(id) - 1000 FROM regel_lauf)');
}

// Neue Eingangsmails: liefert die IDs, die nicht mehr gemeldet werden sollen (gelesen, stumm, weggeräumt).
// Eine Mail wird nur von der ersten Regel weggeräumt, die sie verschiebt/archiviert/löscht; andere Aktionen sammeln sich.
export async function neueMails(ids) {
  const regeln = liste().filter(r => r.aktiv); const still = new Set();
  if (!regeln.length || !ids.length) return still;
  let mails = ids.map(id => S.eine('SELECT * FROM mails WHERE id=?', id)).filter(Boolean);
  for (const r of regeln) {
    if (!mails.length) break;
    const { l } = await treffer(r, mails);
    if (!l.length) continue;
    try { await ausfuehren(r, l); } catch (e) { console.log(new Date().toISOString(), 'Regel', r.id, e.message); continue; }
    const a = r.aktionen;
    for (const m of l) if (a.gelesen || a.stumm || a.ablage) still.add(m.id);
    if (a.ablage) { const weg = new Set(l.map(m => m.id)); mails = mails.filter(m => !weg.has(m.id)); }
    else if (a.gelesen) for (const m of l) m.gelesen = 1;
  }
  return still;
}

// Vorschau (ohne Claude, ohne Änderung): auf welche der letzten Eingangsmails passt diese Regel?
export async function vorschau(b) {
  const r = pruefen({ ...b, aktionen: b.aktionen && Object.values(b.aktionen).some(Boolean) ? b.aktionen : { gelesen: true } });
  const mails = S.alle("SELECT m.* FROM mails m JOIN ordner o ON o.id=m.ordner WHERE o.rolle='inbox' ORDER BY m.datum DESC LIMIT 400");
  const { l, kiOffen } = await treffer(r, mails, { ki: false });
  return { anzahl: l.length, aus: mails.length, kiOffen, mails: l.slice(0, 30).map(m => ({ id: m.id, von: m.von, von_name: m.von_name, betreff: m.betreff, datum: m.datum })) };
}
// Auf die Mails anwenden, die schon im Eingang liegen (nur auf ausdrücklichen Knopfdruck)
export async function jetztAnwenden(id) {
  const r = liste().find(x => x.id === +id); if (!r) throw Object.assign(new Error('Regel fehlt'), { code: 404 });
  const mails = S.alle("SELECT m.* FROM mails m JOIN ordner o ON o.id=m.ordner WHERE o.rolle='inbox' ORDER BY m.datum DESC LIMIT 400");
  const { l } = await treffer(r, mails);
  await ausfuehren(r, l);
  return { n: l.length };
}
