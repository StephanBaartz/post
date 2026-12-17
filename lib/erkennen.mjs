// Einfache Kontoanbindung: aus der Adresse die Server ableiten (bekannte Anbieter, MX-Einträge, Thunderbird-Verzeichnis).
import dns from 'node:dns/promises';

const ANBIETER = {
  icloud: { name: 'iCloud', imap: ['imap.mail.me.com', 993, 1], smtp: ['smtp.mail.me.com', 587, 0], gesendetSelbst: 1, farbe: '#3b82f6', domain: 'icloud.com',
    passwort: 'App-spezifisches Passwort', format: 'xxxx-xxxx-xxxx-xxxx', link: 'https://account.apple.com/account/manage/section/security', linkText: 'Apple-Account öffnen',
    schritte: ['Apple-Account öffnen und anmelden', '„Anmeldung und Sicherheit“ → „App-spezifische Passwörter“', 'Auf ＋ tippen, „Post“ eingeben, erstellen', 'Den Code kopieren und hier einfügen'],
    fehler: 'Mit dem normalen Apple-Passwort geht es nicht – es muss ein app-spezifisches Passwort sein.' },
  gmail: { name: 'Gmail', imap: ['imap.gmail.com', 993, 1], smtp: ['smtp.gmail.com', 465, 1], gesendetSelbst: 1, farbe: '#ea4335', domain: 'gmail.com',
    passwort: 'App-Passwort', format: 'xxxx xxxx xxxx xxxx', link: 'https://myaccount.google.com/apppasswords', linkText: 'Google App-Passwörter öffnen',
    schritte: ['Google App-Passwörter öffnen und anmelden', 'Als Namen „Post“ eingeben, „Erstellen“', 'Den 16-stelligen Code kopieren und hier einfügen'],
    fehler: 'Google braucht ein App-Passwort (dafür muss die Bestätigung in zwei Schritten an sein).' },
  outlook: { name: 'Outlook', imap: ['outlook.office365.com', 993, 1], smtp: ['smtp-mail.outlook.com', 587, 0], gesendetSelbst: 0, farbe: '#0a64d6', domain: 'outlook.com',
    passwort: 'Passwort oder App-Kennwort', link: 'https://account.live.com/proofs/AppPassword', linkText: 'Microsoft App-Kennwort',
    schritte: ['Microsoft-Konto öffnen → Sicherheit → Erweiterte Sicherheitsoptionen', '„Neues App-Kennwort erstellen“', 'Kennwort hier einfügen'],
    fehler: 'Microsoft lässt viele private Konten nur noch mit eigener Microsoft-Anmeldung (OAuth) zu. Klappt das App-Kennwort nicht, sag Bescheid.' },
  proton: { name: 'Proton', farbe: '#6d4aff', domain: 'proton.me', bridge: true, passwort: 'Proton-Passwort', link: 'https://account.proton.me/mail/dashboard', linkText: 'Proton-Konto',
    schritte: ['Mit deinem normalen Proton-Login anmelden (auch Zwei-Faktor-Code)', 'Geht auch mit dem kostenlosen Proton-Tarif'] },
  gmx: { name: 'GMX', imap: ['imap.gmx.net', 993, 1], smtp: ['mail.gmx.net', 587, 0], gesendetSelbst: 0, farbe: '#1c449b', domain: 'gmx.de', passwort: 'GMX-Passwort',
    link: 'https://www.gmx.net/mail/', linkText: 'GMX öffnen', schritte: ['In GMX: Einstellungen → „POP3 & IMAP Abruf“', '„POP3 und IMAP Zugriff erlauben“ einschalten', 'Hier dein normales GMX-Passwort eingeben'],
    fehler: 'In den GMX-Einstellungen muss „POP3 und IMAP Zugriff erlauben“ eingeschaltet sein.' },
  webde: { name: 'WEB.DE', imap: ['imap.web.de', 993, 1], smtp: ['smtp.web.de', 587, 0], gesendetSelbst: 0, farbe: '#f5c400', domain: 'web.de', passwort: 'WEB.DE-Passwort',
    link: 'https://web.de/email/', linkText: 'WEB.DE öffnen', schritte: ['In WEB.DE: Einstellungen → „POP3 & IMAP Abruf“', '„POP3 und IMAP Zugriff erlauben“ einschalten', 'Hier dein normales WEB.DE-Passwort eingeben'],
    fehler: 'In den WEB.DE-Einstellungen muss „POP3 und IMAP Zugriff erlauben“ eingeschaltet sein.' },
  tonline: { name: 'T-Online', imap: ['secureimap.t-online.de', 993, 1], smtp: ['securesmtp.t-online.de', 465, 1], gesendetSelbst: 0, farbe: '#e20074', domain: 't-online.de',
    passwort: 'E-Mail-Passwort', link: 'https://www.telekom.de/kundencenter/startseite', linkText: 'Telekom Kundencenter',
    schritte: ['Telekom Kundencenter → E-Mail → E-Mail-Passwort', 'E-Mail-Passwort anlegen (nicht das Login-Passwort)', 'Hier einfügen'], fehler: 'T-Online braucht das eigene E-Mail-Passwort aus dem Kundencenter.' },
  yahoo: { name: 'Yahoo', imap: ['imap.mail.yahoo.com', 993, 1], smtp: ['smtp.mail.yahoo.com', 465, 1], gesendetSelbst: 1, farbe: '#6001d2', domain: 'yahoo.com', passwort: 'App-Passwort',
    link: 'https://login.yahoo.com/account/security/app-passwords', linkText: 'Yahoo App-Passwörter', schritte: ['Yahoo App-Passwörter öffnen', '„Post“ eingeben, „Passwort generieren“', 'Hier einfügen'], fehler: 'Yahoo braucht ein App-Passwort.' },
  ionos: { name: 'IONOS', imap: ['imap.ionos.de', 993, 1], smtp: ['smtp.ionos.de', 587, 0], gesendetSelbst: 0, farbe: '#003d8f', domain: 'ionos.de', passwort: 'Postfach-Passwort', schritte: ['Das Passwort des E-Mail-Postfachs eingeben'] },
  strato: { name: 'Strato', imap: ['imap.strato.de', 993, 1], smtp: ['smtp.strato.de', 465, 1], gesendetSelbst: 0, farbe: '#ff8800', domain: 'strato.de', passwort: 'Postfach-Passwort', schritte: ['Das Passwort des E-Mail-Postfachs eingeben'] },
  posteo: { name: 'Posteo', imap: ['posteo.de', 993, 1], smtp: ['posteo.de', 587, 0], gesendetSelbst: 0, farbe: '#3c8f3c', domain: 'posteo.de', passwort: 'Posteo-Passwort', schritte: ['Dein normales Posteo-Passwort eingeben'] },
  mailbox: { name: 'mailbox.org', imap: ['imap.mailbox.org', 993, 1], smtp: ['smtp.mailbox.org', 465, 1], gesendetSelbst: 0, farbe: '#0f7fd2', domain: 'mailbox.org', passwort: 'Passwort', schritte: ['Dein mailbox.org-Passwort eingeben'] },
};
export function anbieterListe() {
  return [...['icloud', 'gmail', 'outlook', 'proton'].map(k => ({ key: k, name: ANBIETER[k].name, farbe: ANBIETER[k].farbe, domain: ANBIETER[k].domain })),
    { key: 'tuta', name: 'Tuta', farbe: '#a01e20', domain: 'tuta.com' }, { key: 'wegwerf', name: 'Müllmail', farbe: '#636366', domain: '' },
    // Jedes andere Postfach mit IMAP: bekannte Anbieter, eigene Domains (MX, Thunderbird-Verzeichnis) oder Server von Hand
    { key: 'andere', name: 'Andere', farbe: '#5b6b8c', domain: '' }];
}
export function anbieter(key) { return ANBIETER[key] || null; }
const DOMAINS = {
  'icloud.com': 'icloud', 'me.com': 'icloud', 'mac.com': 'icloud', 'gmail.com': 'gmail', 'googlemail.com': 'gmail',
  'outlook.com': 'outlook', 'outlook.de': 'outlook', 'hotmail.com': 'outlook', 'hotmail.de': 'outlook', 'live.com': 'outlook', 'live.de': 'outlook', 'msn.com': 'outlook',
  'gmx.de': 'gmx', 'gmx.net': 'gmx', 'gmx.at': 'gmx', 'gmx.ch': 'gmx', 'web.de': 'webde', 't-online.de': 'tonline', 'magenta.de': 'tonline',
  'yahoo.com': 'yahoo', 'yahoo.de': 'yahoo', 'proton.me': 'proton', 'protonmail.com': 'proton', 'protonmail.ch': 'proton', 'pm.me': 'proton', 'posteo.de': 'posteo', 'posteo.net': 'posteo', 'mailbox.org': 'mailbox',
};
const MX = [[/\.protonmail\.ch\.?$/i, 'proton'], [/\.mail\.icloud\.com\.?$|\.icloud\.com\.?$/i, 'icloud'], [/google(mail)?\.com\.?$/i, 'gmail'], [/\.protection\.outlook\.com\.?$/i, 'outlook'],
  [/\.gmx\.net\.?$/i, 'gmx'], [/\.web\.de\.?$/i, 'webde'], [/\.(kundenserver|ionos)\.de\.?$/i, 'ionos'], [/\.strato\.de\.?$/i, 'strato'], [/\.mailbox\.org\.?$/i, 'mailbox']];

function aus(key, adresse) {
  const a = ANBIETER[key];
  const basis = { anbieter: key, name: a.name, farbe: a.farbe, benutzer: adresse, gesendet_selbst: a.gesendetSelbst ?? 0, hinweis: a.hinweis || '', link: a.link || '', linkText: a.linkText || '',
    schritte: a.schritte || [], passwort: a.passwort || 'Passwort', format: a.format || '', fehlerHinweis: a.fehler || '', bridge: !!a.bridge };
  if (a.bridge) return { ...basis, imap_host: '127.0.0.1', imap_port: 11143, imap_tls: 0, smtp_host: '127.0.0.1', smtp_port: 11025, smtp_tls: 0 };
  return { ...basis, imap_host: a.imap[0], imap_port: a.imap[1], imap_tls: a.imap[2], smtp_host: a.smtp[0], smtp_port: a.smtp[1], smtp_tls: a.smtp[2] };
}

export async function erkennen(adresse) {
  adresse = String(adresse || '').trim().toLowerCase();
  const domain = adresse.split('@')[1];
  if (!domain || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain)) throw Object.assign(new Error('Bitte eine gültige E-Mail-Adresse eingeben'), { code: 400 });
  if (DOMAINS[domain]) return { ...aus(DOMAINS[domain], adresse), quelle: 'bekannt' };
  // Eigene Domain: an den MX-Einträgen erkennen (z. B. eigene Domain bei iCloud+)
  try {
    const mx = await Promise.race([dns.resolveMx(domain), new Promise((_, n) => setTimeout(() => n(new Error('Zeit')), 5000))]);
    for (const m of mx) for (const [re, key] of MX) if (re.test(m.exchange)) return { ...aus(key, adresse), quelle: 'mx' };
  } catch {}
  // Thunderbird-Verzeichnis (nur die Domain wird abgefragt)
  try {
    const r = await fetch(`https://autoconfig.thunderbird.net/v1.1/${encodeURIComponent(domain)}`, { signal: AbortSignal.timeout(6000) });
    if (r.ok) {
      const x = await r.text();
      const srv = typ => { const m = new RegExp(`<(?:incoming|outgoing)Server type="${typ}">([\\s\\S]*?)</(?:incoming|outgoing)Server>`).exec(x); if (!m) return null;
        const f = n => (new RegExp(`<${n}>([^<]*)</${n}>`).exec(m[1]) || [])[1]; return { host: f('hostname'), port: +f('port'), ssl: f('socketType'), user: f('username') }; };
      const i = srv('imap'), s = srv('smtp');
      if (i?.host && s?.host) {
        const u = String(i.user || '%EMAILADDRESS%').replace('%EMAILADDRESS%', adresse).replace('%EMAILLOCALPART%', adresse.split('@')[0]).replace('%EMAILDOMAIN%', domain);
        return { anbieter: 'thunderbird', name: domain, imap_host: i.host, imap_port: i.port || 993, imap_tls: i.ssl === 'SSL' ? 1 : 0, smtp_host: s.host, smtp_port: s.port || 587,
          smtp_tls: s.ssl === 'SSL' ? 1 : 0, benutzer: u, gesendet_selbst: 0, hinweis: '', link: '', quelle: 'verzeichnis' };
      }
    }
  } catch {}
  return { anbieter: 'eigen', name: domain, imap_host: 'imap.' + domain, imap_port: 993, imap_tls: 1, smtp_host: 'smtp.' + domain, smtp_port: 587, smtp_tls: 0,
    benutzer: adresse, gesendet_selbst: 0, hinweis: 'Server geraten – bitte prüfen.', link: '', quelle: 'geraten' };
}
