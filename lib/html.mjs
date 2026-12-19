// HTML-Mails sicher anzeigen: läuft im Browser in einem iframe ohne Skripte (sandbox) mit eigener CSP.
// Hier: gefährliche Teile entfernen, eingebettete Bilder (cid:) auf eigene Adressen, fremde Bilder über den eigenen Vermittler
// (versteckt IP und Lesezeitpunkt, wie Apples Datenschutz für Mail), Zählpixel weg.
import dns from 'node:dns/promises';
import net from 'node:net';

const TRACKER = /(^|\.)(list-manage\.com|mailchimp\.com|sendgrid\.net|mandrillapp\.com|mailgun\.org|hubspot(email)?\.(com|net)|exacttarget\.com|cmail\d*\.com|createsend\d*\.com|mailjet\.com|sendinblue\.com|brevo\.com|newsletter2go\.com|rapidmail\.de|cleverreach\.com|klaviyo\.com|mixpanel\.com|google-analytics\.com|doubleclick\.net|mailtrack\.io|pixel\.)/i;
const attr = (tag, n) => { const m = new RegExp(`\\s${n}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag); return m ? (m[2] ?? m[3] ?? m[4] ?? '') : null; };

export function aufbereiten(html, { id, inline = [], bilder = true }) {
  let blockiert = 0, tracker = 0;
  const cid = new Map(inline.map(a => [a.cid, a.teil]));
  let h = String(html || '');
  h = h.replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|iframe|object|embed|applet|frame|frameset|form|noscript|template|svg|math)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<(script|iframe|object|embed|applet|frame|frameset|form|input|button|select|textarea|link|meta|base)\b[^>]*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src|action|background|poster)\s*=\s*("|')?\s*(javascript|vbscript|data:text\/html)[^"'>\s]*\2?/gi, '$1="#"');
  const umbiegen = (u) => {
    u = u.trim().replace(/&amp;/g, '&');
    if (/^cid:/i.test(u)) { const t = cid.get(decodeURIComponent(u.slice(4)).replace(/[<>]/g, '')); return t ? `/api/teil/${id}/${encodeURIComponent(t)}?inline=1` : ''; }
    if (/^data:image\//i.test(u)) return u;
    if (/^https?:\/\//i.test(u) || /^\/\//.test(u)) {
      if (/^\/\//.test(u)) u = 'https:' + u;
      try { if (TRACKER.test(new URL(u).hostname)) { tracker++; return ''; } } catch { return ''; }
      if (!bilder) { blockiert++; return ''; }
      return `/api/bild?u=${encodeURIComponent(u)}`;
    }
    return '';
  };
  h = h.replace(/<img\b[^>]*>/gi, tag => {
    const w = attr(tag, 'width'), hh = attr(tag, 'height');
    const src = attr(tag, 'src') || '';
    if ((w === '1' || w === '0') && (hh === '1' || hh === '0') && !/^cid:/i.test(src)) { tracker++; return ''; }
    const neu = umbiegen(src);
    return tag.replace(/\s(src|srcset)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '').replace(/^<img/i, `<img src="${neu.replace(/"/g, '&quot;')}"${neu ? '' : ' data-weg="1"'}`);
  });
  h = h.replace(/\sbackground\s*=\s*("([^"]*)"|'([^']*)')/gi, (m, a, b, c) => { const n = umbiegen(b ?? c ?? ''); return n ? ` background="${n}"` : ''; });
  h = h.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/gi, (m, q, u) => { const n = umbiegen(u); return n ? `url("${n}")` : 'none'; });
  h = h.replace(/<a\b/gi, '<a rel="noopener noreferrer" target="_blank"');
  const koerper = /<body[^>]*>([\s\S]*)<\/body>/i.exec(h)?.[1] ?? h.replace(/<\/?(html|head|body)[^>]*>/gi, '');
  const stile = [...h.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map(m => m[1].replace(/@import[^;]+;/gi, '').replace(/@font-face\s*{[^}]*}/gi, '')).join('\n');   // fremde Schriften werden nie geladen
  return { html: koerper.replace(/<style[^>]*>[\s\S]*?<\/style>/gi, ''), stile, blockiert, tracker };
}

export function privat(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const s = ip.toLowerCase();
  return s === '::1' || s === '::' || s.startsWith('fc') || s.startsWith('fd') || s.startsWith('fe80') || s.startsWith('::ffff:') && privat(s.slice(7)) || s.startsWith('fd7a:115c');
}
// Bild-Vermittler: nur öffentliche Adressen, nur Bilder, max. 8 MB, ohne Cookies/Referer
export async function bildHolen(url, { svg = false, max = 8 * 1024 * 1024 } = {}) {
  let u = new URL(url);
  for (let i = 0; i < 4; i++) {
    if (!/^https?:$/.test(u.protocol)) throw Object.assign(new Error('Nicht erlaubt'), { code: 400 });
    const ips = await dns.lookup(u.hostname, { all: true });
    if (!ips.length || ips.some(x => privat(x.address))) throw Object.assign(new Error('Nicht erlaubt'), { code: 403 });
    const r = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(10000), headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)', Accept: 'image/*' } });
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { u = new URL(r.headers.get('location'), u); continue; }
    const typ = r.headers.get('content-type') || '';
    if (!r.ok || !/^image\//i.test(typ) || (/svg/i.test(typ) && !svg)) throw Object.assign(new Error('Kein Bild'), { code: 404 });
    const b = Buffer.from(await r.arrayBuffer());
    if (b.length > max) throw Object.assign(new Error('Zu groß'), { code: 413 });
    return { typ, daten: b };
  }
  throw Object.assign(new Error('Zu viele Weiterleitungen'), { code: 400 });
}
