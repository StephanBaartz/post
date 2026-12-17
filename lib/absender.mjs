// Eigene Absenderadressen eines Kontos finden (wie Apple Mail sie kennt): eigene Domains bei iCloud+, „Senden als“ bei Gmail.
// Quellen: Absender im Ordner Gesendet (sicher), Empfänger im Eingang auf denselben Domains, und bei Passwort-Konten eine
// Nachfrage beim Versandserver, ob er die Adresse als Absender annimmt (MAIL FROM, danach RSET – es wird nichts gesendet).
import net from 'node:net';
import tls from 'node:tls';
import * as S from './speicher.mjs';
import { anmeldung } from './zugang.mjs';

function smtpSitzung(k, auth) {
  return new Promise((ok, fehler) => {
    let sock = k.smtp_tls ? tls.connect({ host: k.smtp_host, port: k.smtp_port, servername: k.smtp_host }) : net.connect({ host: k.smtp_host, port: k.smtp_port });
    let puffer = '', warte = null;
    const zeit = setTimeout(() => { sock.destroy(); fehler(new Error('Zeit abgelaufen')); }, 25000);
    const daten = d => { puffer += d.toString('utf8'); const z = puffer.split('\r\n'); const letzte = z[z.length - 2]; if (letzte && /^\d{3} /.test(letzte) && warte) { const w = warte; warte = null; const t = puffer; puffer = ''; w({ code: +letzte.slice(0, 3), text: t }); } };
    const horche = () => { sock.on('data', daten); sock.on('error', e => { clearTimeout(zeit); fehler(e); }); };
    // jede Antwort höchstens 12 s abwarten
    const sag = t => new Promise((r, n) => { const uhr = setTimeout(() => { warte = null; n(new Error('Server antwortet nicht')); }, 25000); warte = x => { clearTimeout(uhr); r(x); }; if (t != null) sock.write(t + '\r\n'); });
    horche();
    (async () => {
      await sag(null);
      let e = await sag('EHLO post.local');
      if (!k.smtp_tls) {
        if (!/STARTTLS/i.test(e.text)) throw new Error('kein STARTTLS');
        await sag('STARTTLS'); sock.removeAllListeners('data');
        sock = tls.connect({ socket: sock, servername: k.smtp_host }); await new Promise(r => sock.once('secureConnect', r)); horche();
        e = await sag('EHLO post.local');
      }
      const a = await sag('AUTH PLAIN ' + Buffer.from(`\0${auth.user}\0${auth.pass}`).toString('base64'));
      if (a.code !== 235) throw new Error('Anmeldung abgelehnt');
      clearTimeout(zeit);
      ok({ sag, ende: () => { try { sock.write('QUIT\r\n'); sock.end(); } catch {} setTimeout(() => sock.destroy(), 2000); } });
    })().catch(x => { clearTimeout(zeit); sock.destroy(); fehler(x); });
  });
}
// Fragt den Versandserver, welche Adressen er als Absender annimmt. null = Server sagt zu allem Ja (keine Aussage möglich).
export async function probe(k, adressen) {
  const auth = await anmeldung(k); if (!auth.pass || !adressen.length) return null;
  const s = await smtpSitzung(k, auth);
  try {
    const frage = async adr => { const m = await s.sag(`MAIL FROM:<${adr}>`); let gut = m.code === 250; if (gut) { const r = await s.sag(`RCPT TO:<${k.adresse}>`); gut = r.code === 250 || r.code === 251; } await s.sag('RSET'); return gut; };
    const domain = adressen[0].split('@')[1];
    if (await frage(`gibt-es-sicher-nicht-${Date.now() % 100000}@${domain}`)) return null;
    const aus = new Map(); for (const a of adressen.slice(0, 40)) aus.set(a, await frage(a));
    return aus;
  } finally { s.ende(); }
}

const FREMD = /@(icloud\.com|me\.com|mac\.com|gmail\.com|googlemail\.com|proton\.me|protonmail\.com|outlook\.[a-z.]+|hotmail\.[a-z.]+|privaterelay\.appleid\.com)$/;
export async function erkennen(kontoId, { mitProbe = true } = {}) {
  const k = S.eine('SELECT * FROM konten WHERE id=?', kontoId); if (!k || k.anbieter === 'wegwerf' || k.anbieter === 'tuta') return [];
  const vorhanden = JSON.parse(k.aliasse || '[]'); const kennt = new Set([k.adresse, ...vorhanden.map(a => a.adresse)]);
  const neu = new Map();
  // 1. Wovon wurde schon gesendet? (sicher eigene Adressen)
  for (const z of S.alle("SELECT m.von AS adr, (SELECT x.von_name FROM mails x WHERE x.von=m.von AND x.konto=m.konto ORDER BY x.datum DESC LIMIT 1) AS name, count(*) AS n FROM mails m JOIN ordner o ON o.id=m.ordner WHERE o.rolle='sent' AND m.konto=? AND m.von != '' GROUP BY m.von", kontoId))
    if (!kennt.has(z.adr)) neu.set(z.adr, { adresse: z.adr, name: z.name || k.anzeigename, sicher: true });
  // 2. Kandidaten: Empfänger im Eingang und übliche Namen auf den eigenen Domains
  const domains = new Set([...kennt, ...neu.keys()].map(a => a.split('@')[1]).filter(d => d && !FREMD.test('@' + d)));
  const kandidaten = new Set();
  for (const z of S.alle("SELECT j.value->>'adresse' AS adr, count(*) AS n FROM mails m JOIN ordner o ON o.id=m.ordner, json_each(m.an) j WHERE o.rolle='inbox' AND m.konto=? GROUP BY 1", kontoId))
    if (z.adr && domains.has(z.adr.split('@')[1]) && !kennt.has(z.adr) && !neu.has(z.adr)) kandidaten.add(z.adr);
  if (k.anbieter === 'icloud') for (const d of domains) for (const n of ['hallo', 'kontakt', 'info']) {   // wenige Versuche: der Server bremst nach mehreren Ablehnungen
    const a = `${n}@${d}`; if (!kennt.has(a) && !neu.has(a)) kandidaten.add(a); }
  if (kandidaten.size && mitProbe) {
    const nachDomain = new Map(); for (const a of kandidaten) { const d = a.split('@')[1]; if (!nachDomain.has(d)) nachDomain.set(d, []); nachDomain.get(d).push(a); }
    for (const [d, l] of nachDomain) {
      try { const r = await probe(k, l.slice(0, 6)); if (r) for (const [a, gut] of r) if (gut) neu.set(a, { adresse: a, name: [...neu.values()].find(x => x.adresse.endsWith('@' + d))?.name || vorhanden.find(x => x.adresse.endsWith('@' + d))?.name || k.anzeigename }); }
      catch (e) { console.log(new Date().toISOString(), 'Absender-Probe', kontoId, d, e.message); }
      await new Promise(r => setTimeout(r, 1500));
    }
  }
  if (!neu.size) return [];
  const liste = [...vorhanden, ...[...neu.values()].map(a => ({ adresse: a.adresse, name: a.name || '' }))];
  S.los('UPDATE konten SET aliasse=? WHERE id=?', JSON.stringify(liste.slice(0, 30)), kontoId);
  return [...neu.keys()];
}
