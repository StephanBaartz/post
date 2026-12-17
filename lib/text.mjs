// Hilfen für Text: Vorschau aus Teilstücken dekodieren, HTML zu Text, Betreff vereinheitlichen.
import iconv from 'iconv-lite';
import libqp from 'libqp';

export function dekodieren(buf, kodierung, zeichensatz) {
  let b = buf;
  kodierung = String(kodierung || '').toLowerCase();
  if (kodierung === 'base64') { const s = b.toString('latin1').replace(/[^A-Za-z0-9+/=]/g, ''); b = Buffer.from(s.slice(0, s.length - (s.length % 4)), 'base64'); }
  else if (kodierung === 'quoted-printable') b = libqp.decode(b.toString('latin1').replace(/=[0-9A-F]?$/i, ''));
  const cs = String(zeichensatz || 'utf-8').toLowerCase();
  try { return iconv.encodingExists(cs) ? iconv.decode(b, cs) : b.toString('utf8'); } catch { return b.toString('utf8'); }
}
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß', euro: '€', ndash: '–', mdash: '—', hellip: '…', zwnj: '', shy: '' };
export function entities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1); try { return String.fromCodePoint(n); } catch { return ''; } }
    return ENT[e] ?? ENT[e.toLowerCase()] ?? m;
  });
}
export function htmlZuText(h) {
  return entities(String(h || '')
    .replace(/<(style|script|head|title)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|tr|h\d|li|blockquote)>/gi, '\n').replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, ' ')).replace(/[ \t ​-‍͏]+/g, ' ').replace(/\s*\n\s*/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
// Vorschau: ohne Zitate und Signaturtrenner, eine Zeile
export function vorschauAus(text) {
  const zeilen = [];
  for (const z of String(text || '').split('\n')) {
    const t = z.trim();
    if (/^>/.test(t)) continue;
    if (/^(am|on) .{5,120}(schrieb|wrote).{0,40}:$/i.test(t)) break;
    if (t === '--' || t === '-- ') break;
    if (/^-{4,}\s*(original|ursprüngliche)/i.test(t)) break;
    if (t) zeilen.push(t);
    if (zeilen.join(' ').length > 300) break;
  }
  return zeilen.join(' ').replace(/\s+/g, ' ').slice(0, 280);
}
export const betreffKern = s => String(s || '').replace(/^\s*((re|aw|wg|fw|fwd|antw|sv|vs)(\[\d+\])?\s*:\s*)+/i, '').trim().toLowerCase();
export function kategorieRaten({ betreff, vorschau, von, liste, anhaenge }) {
  const t = `${betreff} ${vorschau}`;
  if (/\b(rechnung|invoice|beleg|quittung|zahlungsbest|receipt|abrechnung|kontoauszug|ihre bestellung|order confirmation|gutschrift|mahnung)/i.test(t) || (anhaenge || []).some(a => /rechnung|invoice|beleg|receipt/i.test(a))) return 'rechnung';
  if (liste) return 'newsletter';
  if (/^(no-?reply|noreply|do-?not-?reply|notification|notifications|benachrichtigung|info|news|alerts?|service|support|mailer-daemon|postmaster)@/i.test(von)) return 'mitteilung';
  return '';
}
