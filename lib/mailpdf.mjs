// Mail als PDF (2.13.0): Kopf (Von, An, Datum, Betreff) + Inhalt, gedruckt von einem kurz gestarteten Headless-Chromium.
// Bilder kommen nur über Post selbst (eingebettete Teile, fremde Bilder über den Bild-Vermittler) – die Seite hat kein Netz.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { chromium } from 'playwright-core';
import * as S from './speicher.mjs';
import * as A from './abgleich.mjs';
import { aufbereiten, bildHolen } from './html.mjs';

function chrom() {
  const lager = path.join(os.homedir(), '.cache', 'ms-playwright');
  try {
    for (const o of fs.readdirSync(lager).filter(n => /^chromium_headless_shell-\d+$/.test(n)).sort().reverse()) { const d = path.join(lager, o, 'chrome-linux', 'headless_shell'); if (fs.existsSync(d)) return d; }
    for (const o of fs.readdirSync(lager).filter(n => /^chromium-\d+$/.test(n)).sort().reverse()) { const d = path.join(lager, o, 'chrome-linux', 'chrome'); if (fs.existsSync(d)) return d; }
  } catch {}
  return ['/usr/bin/chromium', '/usr/bin/chromium-browser'].find(d => fs.existsSync(d)) || '';
}
const esc = t => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const adr = l => (l || []).map(a => a.name ? `${esc(a.name)} &lt;${esc(a.adresse)}&gt;` : esc(a.adresse)).join(', ');

let laeuft = Promise.resolve();   // nie zwei Browser gleichzeitig
export function mailPdf(id) { const p = laeuft.then(() => drucken(id)); laeuft = p.catch(() => {}); return p; }
async function drucken(id) {
  const m = S.eine('SELECT * FROM mails WHERE id=?', id); if (!m) throw Object.assign(new Error('Mail fehlt'), { code: 404 });
  const i = await A.inhalt(id); const anh = JSON.parse(i.anhaenge || '[]');
  const h = i.html ? aufbereiten(i.html, { id, inline: anh.filter(a => a.cid), bilder: true }) : null;
  const koerper = h ? h.html : `<pre style="white-space:pre-wrap;font:14px/1.5 -apple-system,Helvetica,Arial,sans-serif">${esc(i.text || '')}</pre>`;
  const sichtbar = anh.filter(a => !a.inline || !i.html?.includes('cid:' + a.cid));
  const datum = new Date(m.datum).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', dateStyle: 'full', timeStyle: 'short' });
  const seite = `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;font:13px/1.45 -apple-system,Helvetica,Arial,sans-serif;color:#1d1d1f}
.kopf{border-bottom:1px solid #d1d1d6;padding:0 0 10px;margin:0 0 14px}.kopf h1{font-size:18px;margin:0 0 8px}.kopf table{border-collapse:collapse}.kopf td{padding:1px 8px 1px 0;vertical-align:top}.kopf td:first-child{color:#6e6e73}
img{max-width:100%;height:auto}${h?.stile || ''}</style></head><body><div class="kopf"><h1>${esc(m.betreff || '(ohne Betreff)')}</h1><table>
<tr><td>Von</td><td>${m.von_name ? `${esc(m.von_name)} &lt;${esc(m.von)}&gt;` : esc(m.von)}</td></tr><tr><td>An</td><td>${adr(JSON.parse(m.an || '[]'))}</td></tr>
${JSON.parse(m.cc || '[]').length ? `<tr><td>Kopie</td><td>${adr(JSON.parse(m.cc))}</td></tr>` : ''}<tr><td>Datum</td><td>${esc(datum)}</td></tr>
${sichtbar.length ? `<tr><td>Anhänge</td><td>${sichtbar.map(a => esc(a.name)).join(', ')}</td></tr>` : ''}</table></div>${koerper}</body></html>`;
  const b = await chromium.launch({ executablePath: chrom(), headless: true, args: ['--no-sandbox'] });
  try {
    const ctx = await b.newContext({ javaScriptEnabled: false });
    const p = await ctx.newPage();
    await p.route('**/*', async r => {
      const u = new URL(r.request().url());
      try {
        if (u.pathname === '/api/bild') { const x = await bildHolen(u.searchParams.get('u')); return r.fulfill({ status: 200, contentType: x.typ, body: x.daten }); }
        const t = /^\/api\/teil\/\d+\/(.+)$/.exec(u.pathname);
        if (t) { const teile = []; await A.teilHolen(id, decodeURIComponent(t[1]), async d => { for await (const c of d.content) teile.push(c); }); return r.fulfill({ status: 200, contentType: anh.find(a => a.teil === decodeURIComponent(t[1]))?.typ || 'application/octet-stream', body: Buffer.concat(teile) }); }
        if (u.href === 'http://post.intern/') return r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: seite });
      } catch {}
      return r.abort();
    });
    await p.goto('http://post.intern/', { waitUntil: 'load', timeout: 30000 }).catch(() => {});
    return await p.pdf({ format: 'A4', printBackground: true, margin: { top: '16mm', bottom: '16mm', left: '14mm', right: '14mm' } });
  } finally { await b.close().catch(() => {}); }
}
export function dateiname(id, endung = 'pdf') {
  const m = S.eine('SELECT betreff, von, von_name, datum FROM mails WHERE id=?', id) || {};
  const t = `${new Date(m.datum || Date.now()).toISOString().slice(0, 10)} ${(m.von_name || m.von || '').slice(0, 40)} - ${(m.betreff || 'Mail').slice(0, 80)}`;
  return t.replace(/[\\/:*?"<>|\r\n]+/g, ' ').replace(/\s+/g, ' ').trim() + '.' + endung;
}
