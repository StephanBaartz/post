// Phishing-Hinweise (2.13.0, Vorbild: photon phishingHints): nachprüfbare Auffälligkeiten, keine Ratespiele.
// Vertraute Absender (a@b.de oder @b.de für eine ganze Domain) bekommen keine Hinweise und keine roten Link-Rahmen.
import * as S from './speicher.mjs';

export function einrichten() { S.db.exec('CREATE TABLE IF NOT EXISTS vertraut (muster TEXT PRIMARY KEY, angelegt INTEGER NOT NULL)'); }
// Grunddomain: letzte zwei Teile, bei co.uk/com.au usw. drei
export function grunddomain(h) {
  const t = String(h || '').toLowerCase().replace(/\.$/, '').split('.').filter(Boolean);
  if (t.length <= 2) return t.join('.');
  const zweite = t[t.length - 2];
  return (t[t.length - 1].length === 2 && ['co', 'com', 'org', 'net', 'gov', 'ac', 'or', 'ne', 'edu'].includes(zweite)) ? t.slice(-3).join('.') : t.slice(-2).join('.');
}
export const liste = () => S.alle('SELECT muster FROM vertraut ORDER BY muster').map(x => x.muster);
export function setzen(muster, an) {
  const m = String(muster || '').trim().toLowerCase();
  if (!/^[^\s@]*@[a-z0-9.-]+\.[a-z]{2,}$/.test(m)) throw Object.assign(new Error('Ungültig'), { code: 400 });
  const norm = m.startsWith('@') ? '@' + grunddomain(m.slice(1)) : m;
  if (an) S.los('INSERT OR IGNORE INTO vertraut(muster, angelegt) VALUES(?, ?)', norm, Date.now()); else S.los('DELETE FROM vertraut WHERE muster=?', norm);
  return norm;
}
export function istVertraut(adresse) {
  const a = String(adresse || '').toLowerCase(); const d = grunddomain(a.split('@')[1] || '');
  return !!S.eine('SELECT 1 FROM vertraut WHERE muster=? OR muster=?', a, '@' + d);
}
// Marken, die gern vorgetäuscht werden → ihre echten Grunddomains
const MARKEN = {
  paypal: ['paypal.com', 'paypal.de', 'paypal-communication.com'], amazon: ['amazon.de', 'amazon.com', 'amazon.co.uk', 'amazonses.com', 'amazon.fr', 'amazon.it', 'amazon.es'],
  apple: ['apple.com', 'icloud.com', 'me.com', 'itunes.com'], microsoft: ['microsoft.com', 'outlook.com', 'office.com', 'live.com', 'office365.com', 'microsoftonline.com'],
  google: ['google.com', 'gmail.com', 'youtube.com', 'googlemail.com'], sparkasse: ['sparkasse.de', 'sparkasse-mail.de', 's-mail.de'], dhl: ['dhl.de', 'dhl.com', 'deutschepost.de'],
  'deutsche post': ['deutschepost.de', 'dhl.de'], ing: ['ing.de', 'ing.com', 'ing-diba.de'], commerzbank: ['commerzbank.de', 'commerzbank.com'], 'deutsche bank': ['db.com', 'deutsche-bank.de'],
  volksbank: ['vr.de', 'volksbank.de', 'vrbank.de', 'atruvia.de'], postbank: ['postbank.de'], netflix: ['netflix.com'], ebay: ['ebay.de', 'ebay.com'], telekom: ['telekom.de', 't-online.de', 'telekom.com'],
  vodafone: ['vodafone.de', 'vodafone.com'], dkb: ['dkb.de'], comdirect: ['comdirect.de'], n26: ['n26.com'], klarna: ['klarna.com', 'klarna.de'], elster: ['elster.de'], finanzamt: ['elster.de'],
  docusign: ['docusign.net', 'docusign.com'], dropbox: ['dropbox.com', 'dropboxmail.com'], instagram: ['instagram.com', 'facebookmail.com', 'mail.instagram.com'], facebook: ['facebook.com', 'facebookmail.com', 'meta.com'],
  hyperliquid: ['hyperliquid.xyz'], coinbase: ['coinbase.com'], binance: ['binance.com'], kraken: ['kraken.com'],
};
const DRUCK = /(konto|account|zugang).{0,40}(gesperrt|eingeschränkt|deaktiviert|suspended|locked)|verifizier|bestätigen sie (ihre|ihr)|innerhalb von (24|48) stunden|letzte (mahnung|warnung)|ungewöhnliche aktivität|unusual (sign-in|activity)|verify your|passwort (läuft|ist) ab/i;
// Links: sichtbarer Text sieht aus wie eine Adresse, führt aber woandershin
export function linkAbweichungen(html) {
  const aus = [];
  for (const m of String(html || '').matchAll(/<a\b[^>]*href\s*=\s*("([^"]*)"|'([^']*)')[^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = (m[2] ?? m[3] ?? '').replace(/&amp;/g, '&'); const text = m[4].replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim();
    if (!/^https?:/i.test(href)) continue;
    const t = /(?:https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?:[\/:?#]|\s*$)/i.exec(text); if (!t || /@/.test(text)) continue;
    let ziel; try { ziel = new URL(href).hostname; } catch { continue; }
    if (grunddomain(t[1]) !== grunddomain(ziel)) aus.push({ text: t[1].toLowerCase(), ziel: ziel.toLowerCase() });
    if (aus.length > 20) break;
  }
  return aus;
}
export function hinweise(m, inhalt, koepfe, kontakt) {
  if (!m.von || istVertraut(m.von)) return { warnungen: [], vertraut: !!m.von };
  const w = []; const dom = grunddomain(m.von.split('@')[1] || ''); const name = String(m.von_name || '');
  // 1) Anzeigename enthält eine andere Mail-Adresse
  const imNamen = /[\w.+-]+@([\w-]+\.)+[a-z]{2,}/i.exec(name)?.[0];
  if (imNamen && grunddomain(imNamen.split('@')[1]) !== dom) w.push(`Der Name zeigt „${imNamen}“, die Mail kommt aber von ${m.von}.`);
  // 2) Marke im Namen oder Betreff, Absender-Domain passt nicht
  const nb = (name + ' ' + (m.betreff || '')).toLowerCase();
  for (const [marke, doms] of Object.entries(MARKEN)) {
    if (!new RegExp(`\\b${marke}\\b`, 'i').test(name.toLowerCase()) && !(DRUCK.test(nb) && new RegExp(`\\b${marke}\\b`).test(nb))) continue;
    if (!doms.some(d => dom === d || dom.endsWith('.' + d)) && !(kontakt?.von_mir > 0)) { w.push(`Gibt sich als ${marke.replace(/^./, c => c.toUpperCase())} aus, kommt aber von ${dom}.`); break; }
  }
  // 3) Antworten gehen an eine fremde Domain
  const rt = /[\w.+-]+@([\w-]+\.)+[a-z]{2,}/i.exec(String(m.antwort_an || koepfe['reply-to'] || ''))?.[0];
  if (rt && grunddomain(rt.split('@')[1]) !== dom && !(kontakt?.von_mir > 0)) w.push(`Antworten gehen an ${rt}, nicht an ${dom}.`);
  // 4) Echtheitsprüfung des Absenders fehlgeschlagen (wenn der Server sie mitschickt)
  const ar = String(koepfe['authentication-results'] || '').toLowerCase();
  if (/dmarc=fail/.test(ar)) w.push('Die Echtheitsprüfung (DMARC) der Absender-Domain ist fehlgeschlagen.');
  else if (/spf=fail/.test(ar) && /dkim=(fail|none)/.test(ar)) w.push('SPF und DKIM bestätigen den Absender nicht.');
  // 5) Links, deren sichtbare Adresse nicht stimmt
  const links = linkAbweichungen(inhalt.html);
  if (links.length) w.push(`${links.length === 1 ? 'Ein Link zeigt' : links.length + ' Links zeigen'} eine andere Adresse an, als sie öffnen (z. B. „${links[0].text}“ → ${links[0].ziel}).`);
  // 6) Druck + unbekannter Absender
  if (w.length && DRUCK.test(nb + ' ' + String(inhalt.text || '').slice(0, 3000)) && !(kontakt?.an_mich > 2)) w.push('Der Text macht Druck (Sperrung, Frist, Bestätigung) – typisch für Phishing.');
  return { warnungen: w, vertraut: false, links: links.length };
}
