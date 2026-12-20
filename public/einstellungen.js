// Post – Einstellungen und Konto-Assistent (Adresse + Passwort, Server erkennt Post selbst)
import { api, el, sym, blatt, fragen, meldung, fehler, avatarFarbe, initialen } from './hilfen.js';
import { Z, neuLaden, themaSetzen, symbolWaehlen, SL_TEILE, slEinstellung, slReihe, slSetzen, geraet } from './app.js';
import { regelnBereich } from './regeln.js';

const FARBEN = ['#007aff', '#34c759', '#ff9500', '#af52de', '#ff2d55', '#5ac8fa', '#ffcc00', '#a2845e'];

export function kontoAssistent({ erstes = false, fertig, direkt } = {}) {
  const inhalt = el('div', { class: 'assistent' });
  const b = blatt(erstes ? 'Willkommen bei Post' : 'Konto hinzufügen', inhalt, { beimSchliessen: () => { if (angelegt) fertig?.(); } });
  let angelegt = 0, liste = [], uebernahme = null, protonDa = false, googleDa = false, tutaDa = false, gewaehlt = null, erkannt = null, erkennTimer = null;
  const name = el('input', { class: 'eingabe', placeholder: 'Dein Name', value: Z.start.konten[0]?.anzeigename || (Z.start.ich.user === 'ich' ? '' : Z.start.ich.name) || '', autocomplete: 'name' });
  const kachelBild = (a, g = 44) => el('span', { class: 'anb-bild', style: { background: a.farbe || '#8e8e93', width: g + 'px', height: g + 'px', fontSize: Math.round(g * 0.42) + 'px' } }, a.key === 'wegwerf' || a.name === 'Müllmail' ? sym('papierkorb', Math.round(g * 0.5)) : a.key === 'andere' ? '@' : (a.name || '?').slice(0, 1));
  api('/api/anbieter').then(r => { liste = r.anbieter; uebernahme = r.uebernahme; protonDa = r.proton; googleDa = r.google; tutaDa = r.tuta; direkt === 'wegwerf' ? wegwerf() : start(); }).catch(() => start());
  inhalt.replaceChildren(el('div', { class: 'laden-punkt' }));

  function start(meldungText) {
    gewaehlt = null; erkannt = null;
    const adresse = el('input', { class: 'eingabe gross', type: 'email', placeholder: 'E-Mail-Adresse', autocapitalize: 'none', autocomplete: 'email', enterkeyhint: 'next' });
    const chip = el('div', { class: 'erkannt' });
    const weiter = el('button', { class: 'taste primaer breit', text: 'Weiter', disabled: true });
    const box = el('div');
    const kacheln = el('div', { class: 'anb-raster' }, liste.map(a => el('button', { class: 'anb', 'data-key': a.key, onclick: () => {
      if (a.key === 'proton') return proton(adresse.value.trim());
      if (a.key === 'tuta') return tuta();
      if (a.key === 'wegwerf') return wegwerf();
      if (a.key === 'andere') {
        gewaehlt = a; kacheln.querySelectorAll('.anb').forEach(x => x.classList.toggle('an', x.dataset.key === 'andere'));
        adresse.placeholder = 'name@dein-anbieter.de';
        if (!adresse.value.trim()) { chip.classList.add('ruhig'); chip.replaceChildren('Jedes Postfach mit IMAP geht: GMX, WEB.DE, T-Online, Yahoo, IONOS, Posteo oder eine eigene Domain. Adresse eintragen, Post sucht die Server selbst.'); }
        adresse.focus(); return pruefen();
      }
      gewaehlt = a; kacheln.querySelectorAll('.anb').forEach(x => x.classList.toggle('an', x.dataset.key === a.key));
      const v = adresse.value.trim();
      if (!v) adresse.placeholder = 'name@' + a.domain; else if (!v.includes('@')) adresse.value = v + '@' + a.domain;
      adresse.focus(); pruefen();
    } }, kachelBild(a), el('span', { text: a.name }))));
    const pruefen = () => {
      const v = adresse.value.trim(); const gueltig = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(v);
      weiter.disabled = !gueltig; clearTimeout(erkennTimer);
      if (!gueltig) { if (!(gewaehlt?.key === 'andere' && !v)) { chip.replaceChildren(); chip.classList.remove('ruhig'); } erkannt = null; return; }
      chip.classList.remove('ruhig');
      erkennTimer = setTimeout(async () => {
        try { const e = await api('/api/konto/erkennen', { daten: { adresse: v } }); if (adresse.value.trim() !== v) return; erkannt = e;
          chip.replaceChildren(sym('haken', 14), e.quelle === 'geraten' ? 'Eigener Mailserver – Post sucht die Einstellungen selbst' : `${e.name} erkannt${e.quelle === 'mx' ? ' (eigene Domain)' : ''}`);
          const bekannt = liste.some(a => a.key === e.anbieter); kacheln.querySelectorAll('.anb').forEach(x => x.classList.toggle('an', bekannt ? x.dataset.key === e.anbieter : x.dataset.key === 'andere')); } catch {}
      }, 300);
    };
    adresse.oninput = pruefen;
    adresse.onkeydown = e => { if (e.key === 'Enter' && !weiter.disabled) weiter.click(); };
    weiter.onclick = async () => {
      const v = adresse.value.trim().toLowerCase();
      if (erkannt?.bridge || /@(proton\.me|protonmail\.(com|ch)|pm\.me)$/.test(v)) return proton(v);
      if (/@(tuta\.(com|io)|tutanota\.(com|de)|tutamail\.com|keemail\.me)$/.test(v)) return tuta(v);
      weiter.disabled = true; weiter.textContent = 'Einen Moment …'; box.replaceChildren();
      try { const r = await api('/api/konto/schnell', { daten: { adresse: v, anzeigename: name.value.trim(), bezeichnung: bezeichnungRaten(v) } }); antwort(r, v); }
      catch (x) { box.replaceChildren(el('div', { class: 'hinweis-box fehler', text: x.message })); weiter.disabled = false; weiter.textContent = 'Weiter'; }
    };
    inhalt.replaceChildren(
      erstes && !angelegt ? el('p', { class: 'ass-einleitung', text: 'Adresse eintragen, Passwort einfügen, fertig. Den Rest findet Post selbst heraus – auch bei eigenen Domains und anderen Anbietern.' }) : null,
      meldungText ? el('div', { class: 'hinweis-box', text: meldungText }) : null,
      uebernahme ? el('button', { class: 'uebernahme', onclick: async e => {
        const k = e.currentTarget; k.disabled = true; k.querySelector('small').textContent = 'Wird verbunden …';
        try { const r = await api('/api/konto/uebernehmen', { daten: { anzeigename: name.value.trim() } }); const adr = uebernahme.adresse; uebernahme = null; erfolg(adr, r, { name: 'iCloud', farbe: '#3b82f6' }); }
        catch (x) { k.disabled = false; k.querySelector('small').textContent = x.message; }
      } }, kachelBild({ name: 'iCloud', farbe: '#3b82f6' }, 40), el('span', {}, el('b', { text: uebernahme.adresse + ' übernehmen' }), el('small', { text: 'Der Zugang ist schon auf dem Server hinterlegt – ein Tipp, kein Passwort nötig' })), sym('rechts', 18)) : null,
      adresse, chip, kacheln,
      el('details', { class: 'ass-mehr' }, el('summary', { text: 'Absendername: ' + name.value }), name),
      box, weiter);
    name.oninput = () => { inhalt.querySelector('.ass-mehr summary').textContent = 'Absendername: ' + name.value; };
    if (!/iPhone|iPad/.test(navigator.userAgent)) setTimeout(() => adresse.focus(), 80);
  }

  function antwort(r, adresse, extra = {}) {
    if (r.braucht === 'passwort' && r.anbieter?.anbieter === 'outlook' && !extra.mitPasswort) return microsoft(adresse, r.anbieter);
    if (r.braucht === 'passwort' && r.anbieter?.anbieter === 'gmail' && googleDa && !extra.mitPasswort) return google(adresse, r.anbieter);
    if (r.braucht) return passwortSchritt(adresse, r.anbieter, r.braucht, r.fehler, extra);
    erfolg(adresse, r, r.anbieter);
  }

  function kopfKarte(adresse, a) {
    return el('div', { class: 'ass-kopf' }, kachelBild(a, 48), el('div', {}, el('b', { text: adresse }), el('small', { text: a.name + (a.quelle === 'mx' ? ' · eigene Domain' : '') })),
      el('button', { class: 'taste klein', text: 'Ändern', onclick: () => start() }));
  }
  function passwortFeld(platzhalter) {
    const pw = el('input', { class: 'eingabe gross', type: 'password', placeholder: platzhalter, autocomplete: 'off', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false' });
    const auge = el('button', { class: 'knopf grau', title: 'Anzeigen', type: 'button', onclick: () => { pw.type = pw.type === 'password' ? 'text' : 'password'; } }, sym('auge', 18));
    const einf = navigator.clipboard?.readText ? el('button', { class: 'taste klein', type: 'button', text: 'Einfügen', onclick: async () => { try { const t = (await navigator.clipboard.readText()).trim(); if (t) { pw.value = t; pw.dispatchEvent(new Event('input')); } } catch { pw.focus(); } } }) : null;
    return { pw, zeile: el('div', { class: 'pw-zeile' }, pw, el('div', { class: 'pw-knoepfe' }, einf, auge)) };
  }
  function fortschritt(schritte) {
    const zeilen = schritte.map(t => el('div', { class: 'fort' }, el('span', { class: 'laden-punkt klein' }), el('span', { text: t })));
    const box = el('div', { class: 'fort-box' }, zeilen.map((z, i) => { z.hidden = i > 0; return z; }));
    let i = 0; const t = setInterval(() => { if (i < zeilen.length - 1) { zeilen[i].classList.add('ok'); zeilen[i].firstChild.replaceWith(sym('haken', 16)); i++; zeilen[i].hidden = false; } }, 1400);
    return { box, stop: () => clearInterval(t) };
  }

  function passwortSchritt(adresse, a, braucht, fehlerText, extra) {
    const { pw, zeile } = passwortFeld(a.format || a.passwort || 'Passwort');
    const appleId = el('input', { class: 'eingabe', type: 'email', placeholder: 'deine-apple-id@icloud.com', autocapitalize: 'none', value: extra.benutzer || '' });
    const srv = extra.server || { imap_host: a.imap_host, imap_port: a.imap_port, smtp_host: a.smtp_host, smtp_port: a.smtp_port };
    const f = { ih: el('input', { class: 'eingabe', value: srv.imap_host, placeholder: 'imap.domain.de' }), ip: el('input', { class: 'eingabe', value: srv.imap_port, inputmode: 'numeric', style: { maxWidth: '84px' } }),
      sh: el('input', { class: 'eingabe', value: srv.smtp_host, placeholder: 'smtp.domain.de' }), sp: el('input', { class: 'eingabe', value: srv.smtp_port, inputmode: 'numeric', style: { maxWidth: '84px' } }), ben: el('input', { class: 'eingabe', value: extra.benutzer || adresse, autocapitalize: 'none' }) };
    const technik = el('details', { class: 'ass-mehr', open: braucht === 'server' ? true : null }, el('summary', { text: 'Server von Hand einstellen' }),
      el('div', { class: 'frage' }, el('label', { text: 'Empfang (IMAP)' }), el('div', { class: 'reihe' }, f.ih, f.ip)), el('div', { class: 'frage' }, el('label', { text: 'Versand (SMTP)' }), el('div', { class: 'reihe' }, f.sh, f.sp)),
      el('div', { class: 'frage' }, el('label', { text: 'Anmeldename' }), f.ben));
    let technikBenutzt = braucht === 'server'; technik.addEventListener('toggle', () => { if (technik.open) technikBenutzt = true; });
    const box = el('div'); if (fehlerText) box.append(el('div', { class: 'hinweis-box fehler', text: fehlerText }));
    const weiter = el('button', { class: 'taste primaer breit', text: 'Verbinden' });
    const schritte = (a.schritte || []).length ? el('ol', { class: 'ass-schritte' }, a.schritte.map(t => el('li', { text: t }))) : null;
    inhalt.replaceChildren(kopfKarte(adresse, a),
      braucht === 'appleid' ? el('div', { class: 'frage' }, el('label', { text: 'Apple-ID' }), appleId, el('div', { class: 'klein', text: 'Eigene Domains bei iCloud+ melden sich mit der Apple-ID an (endet meist auf @icloud.com).' })) : null,
      a.anbieter === 'gmail' && !googleDa ? el('div', { class: 'hinweis-box' }, 'Ohne App-Passwort geht es auch: Dafür einmal die Google-Anmeldung einrichten, danach ist jedes Google-Konto ein Tipp. ', el('a', { href: '#', onclick: e => { e.preventDefault(); b.zu(); einstellungen('google'); } }, 'Jetzt einrichten')) : null,
      schritte, a.link ? el('a', { class: 'taste breit ass-link', href: a.link, target: '_blank', rel: 'noopener' }, a.linkText || 'Dort anlegen', sym('rechts', 16)) : null,
      el('div', { class: 'frage', style: { marginTop: '14px' } }, el('label', { text: a.passwort || 'Passwort' }), zeile, el('div', { class: 'klein', text: 'Wird verschlüsselt auf dem Server abgelegt und nie wieder angezeigt.' })),
      a.anbieter === 'icloud' || a.anbieter === 'gmail' ? null : technik, box, weiter);
    pw.onkeydown = e => { if (e.key === 'Enter') weiter.click(); };
    if (!/iPhone|iPad/.test(navigator.userAgent)) setTimeout(() => (braucht === 'appleid' && !appleId.value ? appleId : pw).focus(), 80);
    weiter.onclick = async () => {
      if (!pw.value.trim()) { pw.focus(); return; }
      const fo = fortschritt(['Empfang wird geprüft', 'Versand wird geprüft', 'Postfächer werden geladen']);
      weiter.disabled = true; weiter.textContent = 'Verbinde …'; box.replaceChildren(fo.box);
      const daten = { adresse, passwort: pw.value, anzeigename: name.value.trim(), bezeichnung: bezeichnungRaten(adresse) };
      if (braucht === 'appleid') daten.benutzer = appleId.value.trim();
      if (technikBenutzt) { daten.benutzer = f.ben.value.trim(); daten.anbieter = a.anbieter; daten.server = { imap_host: f.ih.value.trim(), imap_port: +f.ip.value, imap_tls: +f.ip.value === 993 ? 1 : 0, smtp_host: f.sh.value.trim(), smtp_port: +f.sp.value, smtp_tls: +f.sp.value === 465 ? 1 : 0, benutzer: f.ben.value.trim(), gesendet_selbst: a.gesendet_selbst, fehlerHinweis: a.fehlerHinweis }; }
      try { const r = await api('/api/konto/schnell', { daten }); fo.stop();
        if (r.braucht) return passwortSchritt(adresse, { ...a, ...r.anbieter }, r.braucht, r.fehler, { benutzer: daten.benutzer, server: daten.server });
        erfolg(adresse, r, a); }
      catch (x) { fo.stop(); box.replaceChildren(el('div', { class: 'hinweis-box fehler', text: x.message })); weiter.disabled = false; weiter.textContent = 'Nochmal versuchen'; }
    };
  }

  function proton(vorgabe = '') {
    const a = { name: 'Proton', farbe: '#6d4aff', anbieter: 'proton' };
    const benutzer = el('input', { class: 'eingabe gross', placeholder: 'Proton-Adresse oder Benutzername', autocapitalize: 'none', value: vorgabe, autocomplete: 'username' });
    const { pw, zeile } = passwortFeld('Proton-Passwort');
    const code = el('input', { class: 'eingabe gross', placeholder: '6-stelliger Code', inputmode: 'numeric', autocomplete: 'one-time-code' });
    const postfach = passwortFeld('Postfach-Passwort');
    const codeFrage = el('div', { class: 'frage', hidden: true }, el('label', { text: 'Zwei-Faktor-Code aus deiner Authenticator-App' }), code);
    const pfFrage = el('div', { class: 'frage', hidden: true }, el('label', { text: 'Zweites Passwort (Postfach-Passwort)' }), postfach.zeile);
    const pruefLink = el('a', { class: 'taste breit ass-link', target: '_blank', rel: 'noopener' }, 'Sicherheitsprüfung bei Proton öffnen', sym('rechts', 16));
    const pruefFrage = el('div', { class: 'frage', hidden: true }, el('div', { class: 'hinweis-box', text: 'Proton möchte kurz prüfen, dass du ein Mensch bist. Öffne die Prüfung, löse die Aufgabe dort und tippe danach hier auf „Weiter“.' }), pruefLink);
    const box = el('div'); const weiter = el('button', { class: 'taste primaer breit', text: 'Bei Proton anmelden' });
    let stufe = '';
    inhalt.replaceChildren(el('div', { class: 'ass-kopf' }, kachelBild(a, 48), el('div', {}, el('b', { text: 'Proton Mail' }), el('small', { text: 'auch mit dem kostenlosen Tarif' })), el('button', { class: 'taste klein', text: 'Zurück', onclick: () => start() })),
      protonDa ? null : el('div', { class: 'hinweis-box fehler', text: 'Die Proton-Brücke läuft gerade nicht auf dem Server.' }),
      el('ol', { class: 'ass-schritte' }, el('li', { text: 'Mit deinem normalen Proton-Login anmelden' }), el('li', { text: 'Auf dem Server läuft dafür eine freie Proton-Brücke; sie hält den Zugang verschlüsselt, das Passwort wird nirgends im Klartext gespeichert' })),
      el('div', { class: 'frage' }, benutzer), el('div', { class: 'frage' }, zeile), codeFrage, pfFrage, pruefFrage, box, weiter);
    weiter.onclick = async () => {
      if (!stufe && (!benutzer.value.trim() || !pw.value)) { (benutzer.value.trim() ? pw : benutzer).focus(); return; }
      const fo = fortschritt(stufe ? ['Proton prüft', 'Postfach wird entschlüsselt', 'Postfächer werden geladen'] : ['Anmeldung bei Proton', 'Postfach wird entschlüsselt', 'Postfächer werden geladen']);
      weiter.disabled = true; box.replaceChildren(fo.box);
      const daten = { benutzer: benutzer.value.trim(), passwort: pw.value, anzeigename: name.value.trim() };
      if (stufe === 'code') daten.code = code.value.trim(); if (stufe === 'postfach') daten.postfach = postfach.pw.value; if (stufe === 'pruefung') daten.weiter = true;
      try { const r = await api('/api/konto/proton', { daten }); fo.stop(); box.replaceChildren();
        if (r.braucht) {
          stufe = r.braucht; codeFrage.hidden = r.braucht !== 'code'; pfFrage.hidden = r.braucht !== 'postfach'; pruefFrage.hidden = r.braucht !== 'pruefung';
          if (r.braucht === 'pruefung') pruefLink.href = r.url; else (r.braucht === 'code' ? code : postfach.pw).focus();
          weiter.disabled = false; weiter.textContent = 'Weiter'; return; }
        erfolg(/@/.test(benutzer.value) ? benutzer.value.trim() : benutzer.value.trim() + '@proton.me', r, a); }
      catch (x) { fo.stop(); stufe = ''; codeFrage.hidden = pfFrage.hidden = pruefFrage.hidden = true; code.value = ''; box.replaceChildren(el('div', { class: 'hinweis-box fehler', text: x.message })); weiter.disabled = false; weiter.textContent = 'Nochmal versuchen'; }
    };
    code.onkeydown = pw.onkeydown = e => { if (e.key === 'Enter') weiter.click(); };
  }

  // Microsoft 365 / Outlook: Anmelden bei Microsoft mit einem kurzen Code – kein Passwort und kein App-Kennwort in Post
  async function microsoft(adresse, a) {
    a = { ...a, name: 'Microsoft', farbe: '#0a64d6' };
    let lauf = true, timer = null;
    const box = el('div', { class: 'ms-box' }, el('div', { class: 'laden-punkt' }));
    const zurueck = () => { lauf = false; clearTimeout(timer); start(); };
    inhalt.replaceChildren(el('div', { class: 'ass-kopf' }, kachelBild(a, 48), el('div', {}, el('b', { text: adresse }), el('small', { text: 'Microsoft 365 · Anmeldung ohne Passwort in Post' })), el('button', { class: 'taste klein', text: 'Ändern', onclick: zurueck })), box);
    const neu = async () => {
      box.replaceChildren(el('div', { class: 'laden-punkt' }));
      let d;
      try { d = await api('/api/konto/microsoft', { daten: { adresse } }); }
      catch (x) { box.replaceChildren(el('div', { class: 'hinweis-box fehler', text: x.message }), el('button', { class: 'taste breit', text: 'Nochmal versuchen', onclick: neu })); return; }
      const code = el('button', { class: 'ms-code', title: 'Code kopieren', onclick: async () => { try { await navigator.clipboard.writeText(d.code); hinweis.textContent = 'Code kopiert ✓'; } catch {} } }, d.code);
      const hinweis = el('div', { class: 'klein', style: { textAlign: 'center' }, text: 'Antippen zum Kopieren' });
      const stand = el('div', { class: 'fort-box' }, el('div', { class: 'fort' }, el('span', { class: 'laden-punkt klein' }), el('span', { text: 'Warte auf deine Anmeldung bei Microsoft …' })));
      box.replaceChildren(
        el('ol', { class: 'ass-schritte' }, el('li', { text: 'Code kopieren' }), el('li', { text: 'Microsoft-Seite öffnen, Code einfügen und wie gewohnt mit dem Hochschul-Konto anmelden' }), el('li', { text: 'Fertig – Post merkt das von selbst' })),
        code, hinweis,
        el('a', { class: 'taste primaer breit', style: { marginTop: '14px', textDecoration: 'none' }, href: d.url, target: '_blank', rel: 'noopener', onclick: () => { navigator.clipboard?.writeText(d.code).catch(() => {}); } }, 'Bei Microsoft anmelden', sym('rechts', 16)),
        stand,
        el('button', { class: 'taste breit', style: { marginTop: '4px', background: 'none', color: 'var(--text-2)', fontWeight: 500 }, text: 'Lieber mit (App-)Kennwort anmelden', onclick: () => { lauf = false; clearTimeout(timer); passwortSchritt(adresse, a, 'passwort', '', { mitPasswort: true }); } }));
      const ende = Date.now() + d.ablauf * 1000;
      const fragen2 = async () => {
        if (!lauf || !inhalt.isConnected) return;
        if (Date.now() > ende) { box.replaceChildren(el('div', { class: 'hinweis-box', text: 'Der Code ist abgelaufen.' }), el('button', { class: 'taste primaer breit', text: 'Neuen Code holen', onclick: neu })); return; }
        try {
          const r = await api('/api/konto/microsoft/abholen', { daten: { id: d.id, adresse, anzeigename: name.value.trim(), bezeichnung: bezeichnungRaten(adresse) } });
          if (r.wartet) { timer = setTimeout(fragen2, Math.max(3, d.pause) * 1000); return; }
          lauf = false; erfolg(adresse, r, a);
          if (r.sendenGesperrt) meldung('Empfang läuft. Senden ist für dieses Konto bei Microsoft gesperrt: ' + r.sendenGesperrt, { fehler: true, dauer: 9000 });
        } catch (x) { box.replaceChildren(el('div', { class: 'hinweis-box fehler', text: x.message }), el('button', { class: 'taste breit', text: 'Nochmal versuchen', onclick: neu })); }
      };
      timer = setTimeout(fragen2, Math.max(3, d.pause) * 1000);
    };
    neu();
  }

  // Gmail ohne App-Passwort: Anmelden bei Google, danach kommt man von selbst zurück
  async function google(adresse, a) {
    a = { ...a, name: 'Gmail', farbe: '#ea4335' };
    let lauf = true;
    const box = el('div', {}, el('div', { class: 'laden-punkt' }));
    inhalt.replaceChildren(el('div', { class: 'ass-kopf' }, kachelBild(a, 48), el('div', {}, el('b', { text: adresse }), el('small', { text: 'Google · Anmeldung ohne App-Passwort' })), el('button', { class: 'taste klein', text: 'Ändern', onclick: () => { lauf = false; start(); } })), box);
    let url;
    try { url = (await api('/api/konto/google', { daten: { adresse, anzeigename: name.value.trim() } })).url; }
    catch (x) { box.replaceChildren(el('div', { class: 'hinweis-box fehler', text: x.message })); return; }
    const vorher = new Set(Z.start.konten.filter(k => k.oauth).map(k => k.adresse));
    box.replaceChildren(
      el('ol', { class: 'ass-schritte' }, el('li', { text: 'Bei Google anmelden und den Zugriff auf die Mails erlauben' }), el('li', { text: 'Google zeigt einmal „nicht überprüft“ – das ist deine eigene App: „Erweitert“ → „Weiter“' }), el('li', { text: 'Danach zurück zu Post, das Konto ist da' })),
      el('a', { class: 'taste primaer breit', style: { textDecoration: 'none' }, href: url, target: '_blank', rel: 'noopener' }, 'Mit Google anmelden', sym('rechts', 16)),
      el('div', { class: 'fort-box', style: { marginTop: '12px' } }, el('div', { class: 'fort' }, el('span', { class: 'laden-punkt klein' }), el('span', { text: 'Warte auf deine Anmeldung bei Google …' }))),
      el('button', { class: 'taste breit', style: { background: 'none', color: 'var(--text-2)', fontWeight: 500 }, text: 'Lieber mit App-Passwort anmelden', onclick: () => { lauf = false; passwortSchritt(adresse, a, 'passwort', '', { mitPasswort: true }); } }));
    const schauen = async () => {
      if (!lauf || !inhalt.isConnected) return;
      try { const r = await api('/api/zaehler'); const k = r.konten.find(x => x.adresse === adresse.toLowerCase() && x.oauth && !vorher.has(x.adresse)); if (k) { lauf = false; Z.start.konten = r.konten; return erfolg(adresse, { ordner: 0 }, a); } } catch {}
      setTimeout(schauen, 2500);
    };
    setTimeout(schauen, 4000);
  }

  // Tuta: kein IMAP – auf dem Server läuft Tutas eigene Web-App als Brücke, Post meldet sich dort an
  function tuta(vorgabe = '') {
    const a = { name: 'Tuta', farbe: '#a01e20', anbieter: 'tuta' };
    const adr = el('input', { class: 'eingabe gross', type: 'email', placeholder: 'name@tuta.com', autocapitalize: 'none', value: vorgabe, autocomplete: 'username' });
    const { pw, zeile } = passwortFeld('Tuta-Passwort');
    const code = el('input', { class: 'eingabe gross', placeholder: '6-stelliger Code', inputmode: 'numeric', autocomplete: 'one-time-code' });
    const codeFrage = el('div', { class: 'frage', hidden: true }, el('label', { text: 'Zwei-Faktor-Code aus deiner Authenticator-App' }), code);
    const box = el('div'); const weiter = el('button', { class: 'taste primaer breit', text: 'Bei Tuta anmelden' });
    let stufe = '';
    inhalt.replaceChildren(el('div', { class: 'ass-kopf' }, kachelBild(a, 48), el('div', {}, el('b', { text: 'Tuta Mail' }), el('small', { text: 'über Tutas eigene App auf dem Server' })), el('button', { class: 'taste klein', text: 'Zurück', onclick: () => start() })),
      tutaDa ? null : el('div', { class: 'hinweis-box fehler', text: 'Die Tuta-Brücke läuft gerade nicht auf dem Server.' }),
      el('ol', { class: 'ass-schritte' }, el('li', { text: 'Mit deinem normalen Tuta-Login anmelden' }), el('li', { text: 'Auf dem Server bleibt Tutas Web-App in einem unsichtbaren Browser angemeldet; das Passwort wird bei Post nicht gespeichert' }), el('li', { text: 'Lesen, Senden, Verschieben und Löschen gehen wie bei den anderen Konten' })),
      el('div', { class: 'frage' }, adr), el('div', { class: 'frage' }, zeile), codeFrage, box, weiter);
    weiter.onclick = async () => {
      if (!stufe && (!adr.value.trim() || !pw.value)) { (adr.value.trim() ? pw : adr).focus(); return; }
      const fo = fortschritt(['Anmeldung bei Tuta', 'Postfach wird entschlüsselt', 'Postfächer werden geladen']);
      weiter.disabled = true; box.replaceChildren(fo.box);
      const daten = { adresse: adr.value.trim(), passwort: pw.value, anzeigename: name.value.trim() }; if (stufe === 'code') daten.code = code.value.trim();
      try { const r = await api('/api/konto/tuta', { daten }); fo.stop(); box.replaceChildren();
        if (r.braucht) { stufe = r.braucht; codeFrage.hidden = false; code.value = ''; code.focus(); if (r.hinweis) box.replaceChildren(el('div', { class: 'hinweis-box fehler', text: r.hinweis })); weiter.disabled = false; weiter.textContent = 'Weiter'; return; }
        erfolg(adr.value.trim(), r, a); }
      catch (x) { fo.stop(); stufe = ''; codeFrage.hidden = true; box.replaceChildren(el('div', { class: 'hinweis-box fehler', text: x.message })); weiter.disabled = false; weiter.textContent = 'Nochmal versuchen'; }
    };
    code.onkeydown = pw.onkeydown = e => { if (e.key === 'Enter') weiter.click(); };
  }

  function wegwerf() {
    const a = { name: 'Müllmail', key: 'wegwerf', farbe: '#636366' };
    const wunsch = el('input', { class: 'eingabe gross', placeholder: 'Wunschname (leer = zufällig)', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false' });
    const box = el('div'); const weiter = el('button', { class: 'taste primaer breit', text: 'Wegwerf-Adresse erzeugen' });
    inhalt.replaceChildren(el('div', { class: 'ass-kopf' }, kachelBild(a, 48), el('div', {}, el('b', { text: 'Müllmail' }), el('small', { text: 'Wegwerf-Adresse für Anmeldungen und Bestätigungs-Mails' })), el('button', { class: 'taste klein', text: 'Zurück', onclick: () => start() })),
      el('ol', { class: 'ass-schritte' }, el('li', { text: 'Ein Tipp erzeugt eine neue Adresse, sie steht danach links unter „Müllmail“' }), el('li', { text: 'Mails dorthin kommen in Sekunden an und erscheinen auch in „Alle Eingänge“' }), el('li', { text: 'Nur empfangen, nicht senden. Löschst du die Adresse, ist alles weg' })),
      el('div', { class: 'frage' }, wunsch), box, weiter);
    wunsch.onkeydown = e => { if (e.key === 'Enter') weiter.click(); };
    weiter.onclick = async () => {
      weiter.disabled = true; weiter.textContent = 'Erzeuge …'; box.replaceChildren();
      try { const r = await api('/api/wegwerf', { daten: { name: wunsch.value.trim() } }); angelegt++;
        b.titel('Adresse ist bereit');
        inhalt.replaceChildren(el('div', { class: 'ass-erfolg' }, el('div', { class: 'ass-haken' }, sym('haken', 40)), el('h3', { text: r.adresse }), el('p', { text: 'Diese Adresse kannst du jetzt überall eintragen. Eingehende Mails erscheinen von selbst.' })),
          el('button', { class: 'taste primaer breit', onclick: async e => { try { await navigator.clipboard.writeText(r.adresse); e.currentTarget.textContent = 'Kopiert ✓'; } catch { meldung(r.adresse, { dauer: 8000 }); } } }, sym('kopieren', 16), 'Adresse kopieren'),
          el('button', { class: 'taste breit', style: { marginTop: '8px' }, text: 'Fertig', onclick: () => b.zu() }));
      } catch (x) { box.replaceChildren(el('div', { class: 'hinweis-box fehler', text: x.message })); weiter.disabled = false; weiter.textContent = 'Wegwerf-Adresse erzeugen'; }
    };
  }

  function erfolg(adresse, r, a) {
    angelegt++;
    b.titel('Verbunden');
    inhalt.replaceChildren(el('div', { class: 'ass-erfolg' }, el('div', { class: 'ass-haken' }, sym('haken', 40)),
      el('h3', { text: adresse }), el('p', { text: r.alsAlias ? `ist als Absender am Konto ${r.bei || ''} eingetragen. Mails an diese Adresse kommen dort an, Antworten gehen von ihr raus.` : `ist verbunden${r.ordner ? ` · ${r.ordner} Postfächer` : ''}. Die Mails werden jetzt geladen.` })),
      el('button', { class: 'taste primaer breit', text: 'Fertig', onclick: () => b.zu() }),
      el('button', { class: 'taste breit', style: { marginTop: '8px' }, text: 'Noch ein Konto hinzufügen', onclick: () => { b.titel('Konto hinzufügen'); api('/api/start').then(s => { Z.start = s; }).catch(() => {}); start(); } }));
  }
}
function bezeichnungRaten(a) { const d = (a.split('@')[1] || '').toLowerCase(); if (/icloud|me\.com|mac\.com/.test(d)) return 'iCloud'; if (/gmail|googlemail/.test(d)) return 'Gmail'; const t = d.split('.'); return (t.length > 2 && t[t.length - 2].length <= 3 ? t[t.length - 3] : t[t.length - 2] || t[0]).replace(/^./, c => c.toUpperCase()); }

export function einstellungen(bereich = 'konten', kontoId) {
  const nav = el('div', { class: 'einst-nav' });
  const inhalt = el('div');
  const b = blatt('Einstellungen', [nav, inhalt], { breit: true, beimSchliessen: () => neuLaden() });
  const bereiche = [['konten', 'Konten'], ['allgemein', 'Allgemein'], ['mitteilungen', 'Mitteilungen'], ['regeln', 'Regeln'], ['kontakte', 'Absender'], ['seitenleiste', 'Seitenleiste'], ['vorlagen', 'Vorlagen'], ['google', 'Google'], ['ki', 'KI-Hilfe'], ['ueber', 'Über']];
  const zeig = x => { bereich = x; nav.replaceChildren(el('div', { class: 'segment' }, bereiche.map(([k, t]) => el('button', { class: k === x ? 'an' : '', text: t, onclick: () => zeig(k) })))); ({ konten, allgemein, mitteilungen, regeln: () => regelnBereich(inhalt), kontakte, seitenleiste, vorlagen, google, ki, ueber })[x](); };
  const setzen = async (k, v) => { try { const r = await api('/api/einstellungen', { methode: 'PUT', daten: { [k]: v } }); Z.start.einstellungen = r.einstellungen; } catch (e) { fehler(e); } };
  const einst = (titel, unter, steuer) => el('div', { class: 'einst' }, el('div', {}, el('div', { class: 'titel', text: titel }), unter ? el('div', { class: 'unter', text: unter }) : null), steuer);
  const schalter = (k, fn) => { const i = el('input', { type: 'checkbox', checked: Z.start.einstellungen[k] ? true : null, onchange: () => { setzen(k, i.checked); fn?.(i.checked); } }); return el('label', { class: 'schalter' }, i, el('span')); };
  const auswahl = (k, opts, fn) => el('select', { class: 'eingabe', onchange: e => { const v = isNaN(+e.target.value) || e.target.value === '' ? e.target.value : +e.target.value; setzen(k, v); fn?.(v); } }, opts.map(([v, t]) => el('option', { value: v, text: t, selected: String(Z.start.einstellungen[k]) === String(v) ? true : null })));

  function konten() {
    const k = kontoId && Z.start.konten.find(x => x.id === kontoId);
    if (k) { kontoId = null; return kontoBearbeiten(k); }
    inhalt.replaceChildren(...Z.start.konten.filter(k => k.anbieter !== 'wegwerf').map(k => el('div', { class: 'konto-karte', onclick: () => k.anbieter === 'tuta' ? tutaKarte(k) : kontoBearbeiten(k) },
      el('div', { class: 'avatar', style: { background: k.farbe }, text: initialen(k.bezeichnung || '', k.adresse) }),
      el('div', { style: { flex: 1, minWidth: 0 } }, el('b', { text: k.bezeichnung || k.adresse }), el('div', { class: 'anhang-groesse', text: [k.adresse, ...(k.aliasse || []).map(a => a.adresse)].join(', ') }),
        el('div', { class: 'anhang-groesse', style: { color: k.zustand === 'fehler' ? 'var(--gefahr)' : 'var(--gruen)' }, text: !k.aktiv ? 'Ausgeschaltet' : k.zustand === 'fehler' ? k.fehler : k.push ? 'Verbunden, Push aktiv' : 'Verbinde …' })),
      sym('rechts', 18, 'grau'))),
      el('button', { class: 'taste primaer', style: { marginTop: '8px' }, onclick: () => { b.zu(); kontoAssistent({ fertig: neuLaden }); } }, sym('plus', 16), 'Konto hinzufügen'));
  }
  async function tutaKarte(k) {
    if (await fragen('Tuta-Konto', `${k.adresse} läuft über die Tuta-Brücke auf dem Server. Soll das Konto entfernt und bei Tuta abgemeldet werden?`, { ja: 'Entfernen', nein: 'Behalten', gefahr: true })) { await api('/api/konto/' + k.id, { methode: 'DELETE' }).catch(fehler); await neuLaden(); konten(); }
  }
  function kontoBearbeiten(k) {
    const f = {};
    const feld = (key, titel, attr = {}) => { f[key] = el('input', { class: 'eingabe', value: k[key] ?? '', ...attr }); return el('div', { class: 'frage' }, el('label', { text: titel }), f[key]); };
    const sig = el('textarea', { class: 'eingabe', rows: 4, text: k.signatur || '' }); sig.value = k.signatur || '';
    // Signaturen je Absenderadresse mit Bild (2.13.0)
    const adressen = [k.adresse, ...(k.aliasse || []).map(a => a.adresse)];
    const sigEditoren = adressen.map(a => { const e = el('div', { class: 'editor sig-editor', contenteditable: 'true', 'data-platzhalter': 'Leer = Text-Signatur oben' }); e.innerHTML = k.signaturen?.[a] || ''; return { a, e }; });
    const sigBox = el('div', {}, sigEditoren.map(({ a, e }) => el('div', { class: 'sig-zeile' }, el('div', { class: 'reihe', style: { justifyContent: 'space-between' } }, el('b', { class: 'klein', text: a }),
      el('span', { class: 'reihe', style: { flex: 'none', gap: '4px' } },
        el('button', { class: 'taste klein', onclick: () => bildWaehlen(e) }, sym('plus', 13), 'Bild'),
        el('button', { class: 'taste klein', text: 'Text übernehmen', onclick: () => { e.innerHTML = (sig.value || '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])).replace(/\n/g, '<br>'); } }))), e)));
    function bildWaehlen(ziel) {
      const f = el('input', { type: 'file', accept: 'image/*', onchange: async () => {
        const datei = f.files[0]; if (!datei) return;
        const bild = await createImageBitmap(datei).catch(() => null); if (!bild) return fehler(new Error('Bild lässt sich nicht lesen'));
        const max = 480, m = Math.min(1, max / Math.max(bild.width, bild.height * 2));
        const c = document.createElement('canvas'); c.width = Math.round(bild.width * m); c.height = Math.round(bild.height * m); c.getContext('2d').drawImage(bild, 0, 0, c.width, c.height);
        const png = /png|gif|webp/.test(datei.type); const url = c.toDataURL(png ? 'image/png' : 'image/jpeg', 0.85);
        if (url.length > 400000) return fehler(new Error('Bild ist zu groß – bitte ein kleineres nehmen'));
        ziel.focus(); document.execCommand('insertHTML', false, `<img src="${url}" alt="" style="max-width:${c.width}px;height:auto">`);
      } }); f.click();
    }
    const aliasse = (k.aliasse || []).map(a => ({ ...a }));
    const aliasBox = el('div');
    const aliasZeigen = () => aliasBox.replaceChildren(...aliasse.map((a, i) => el('div', { class: 'reihe', style: { marginBottom: '6px' } },
      el('input', { class: 'eingabe', value: a.adresse, placeholder: 'adresse@domain.de', oninput: e => (a.adresse = e.target.value) }), el('input', { class: 'eingabe', value: a.name, placeholder: 'Name (optional)', oninput: e => (a.name = e.target.value) }),
      el('button', { class: 'knopf grau', style: { flex: 'none' }, onclick: () => { aliasse.splice(i, 1); aliasZeigen(); } }, sym('x', 16)))),
      el('div', { class: 'reihe', style: { justifyContent: 'flex-start', gap: '6px' } }, el('button', { class: 'taste klein', style: { flex: 'none' }, onclick: () => { aliasse.push({ adresse: '', name: '' }); aliasZeigen(); } }, sym('plus', 14), 'Absenderadresse'),
        el('button', { class: 'taste klein', style: { flex: 'none' }, onclick: async e => { e.currentTarget.disabled = true; e.currentTarget.textContent = 'Suche …'; try { const r = await api(`/api/konto/${k.id}/absender`, { daten: {} }); Z.start.konten = r.konten; meldung(r.neu.length ? `${r.neu.length} gefunden: ${r.neu.join(', ')}` : 'Keine weiteren Adressen gefunden', { dauer: 6000 }); kontoBearbeiten(r.konten.find(x => x.id === k.id)); } catch (x) { fehler(x); } } }, sym('suche', 14), 'Von selbst suchen')));
    aliasZeigen();
    let farbe = k.farbe;
    const farben = el('div', { class: 'reihe', style: { justifyContent: 'flex-start' } }, FARBEN.map(c => el('button', { style: { flex: 'none', width: '28px', height: '28px', borderRadius: '50%', border: c === farbe ? '3px solid var(--text)' : '0', background: c, cursor: 'pointer' }, onclick: e => { farbe = c; [...farben.children].forEach(x => (x.style.border = '0')); e.target.style.border = '3px solid var(--text)'; } })));
    const pw = el('input', { class: 'eingabe', type: 'password', placeholder: 'unverändert', autocomplete: 'new-password' });
    const mitt = el('input', { type: 'checkbox', checked: k.mitteilungen ? true : null });
    const aktiv = el('input', { type: 'checkbox', checked: k.aktiv ? true : null });
    const box = el('div');
    inhalt.replaceChildren(
      el('button', { class: 'taste klein', style: { marginBottom: '12px' }, onclick: konten }, sym('zurueck', 14), 'Alle Konten'),
      k.zustand === 'fehler' ? el('div', { class: 'hinweis-box fehler', text: k.fehler }) : null,
      feld('bezeichnung', 'Bezeichnung'), feld('anzeigename', 'Absendername'),
      el('div', { class: 'frage' }, el('label', { text: 'Farbe' }), farben),
      el('div', { class: 'frage' }, el('label', { text: 'Weitere Absenderadressen (eigene Domains, „Senden als“) – Post findet sie von selbst' }), aliasBox),
      el('div', { class: 'frage' }, el('label', { text: 'Symbol in der Seitenleiste' }), el('button', { class: 'taste', style: { justifyContent: 'flex-start', flex: 'none' }, onclick: () => symbolWaehlen(k, () => kontoBearbeiten(Z.start.konten.find(x => x.id === k.id))) }, el('span', { class: 'symbol-vorschau', style: { background: k.farbe }, text: k.symbol || (k.bezeichnung || k.adresse).slice(0, 1).toUpperCase() }), k.symbol ? 'Ändern' : 'Symbol wählen')),
      el('div', { class: 'frage' }, el('label', { text: 'Signatur (Text, für alle Adressen dieses Kontos)' }), sig),
      el('div', { class: 'frage' }, el('label', { text: 'Signatur je Absenderadresse (mit Bild, z. B. Logo) – ersetzt die Text-Signatur' }), sigBox),
      einst('Mitteilungen für dieses Konto', null, el('label', { class: 'schalter' }, mitt, el('span'))),
      einst('Konto eingeschaltet', 'Aus = keine Verbindung, Mails bleiben im Speicher', el('label', { class: 'schalter' }, aktiv, el('span'))),
      el('div', { class: 'einst-gruppe', text: 'Anmeldung' }),
      k.oauth ? el('div', { class: 'hinweis-box', text: 'Dieses Konto meldet sich über Microsoft an (kein Passwort in Post). Zum Ändern das Konto entfernen und neu hinzufügen.' }) : null,
      feld('benutzer', 'Anmeldename', { autocapitalize: 'none' }), el('div', { class: 'frage', hidden: k.oauth ? true : null }, el('label', { text: 'Neues Passwort' }), pw),
      el('div', { class: 'reihe' }, feld('imap_host', 'IMAP-Server'), feld('imap_port', 'Port', { inputmode: 'numeric' })),
      el('div', { class: 'reihe' }, feld('smtp_host', 'SMTP-Server'), feld('smtp_port', 'Port', { inputmode: 'numeric' })),
      box,
      el('div', { class: 'reihe', style: { marginTop: '10px' } },
        el('button', { class: 'taste gefahr', text: 'Konto entfernen', onclick: async () => { if (await fragen('Konto entfernen?', `${k.adresse} wird aus Post entfernt. Auf dem Mailserver bleibt alles erhalten.`, { ja: 'Entfernen', gefahr: true })) { await api('/api/konto/' + k.id, { methode: 'DELETE' }).catch(fehler); await neuLaden(); konten(); } } }),
        el('button', { class: 'taste primaer', text: 'Sichern', onclick: async e => {
          const daten = { signaturen: Object.fromEntries(sigEditoren.map(({ a, e }) => [a, e.innerText.trim() || e.querySelector('img') ? e.innerHTML : ''])), bezeichnung: f.bezeichnung.value, anzeigename: f.anzeigename.value, farbe, signatur: sig.value, aliasse: aliasse.filter(a => a.adresse.includes('@')), mitteilungen: mitt.checked, aktiv: aktiv.checked };
          const technik = ['benutzer', 'imap_host', 'imap_port', 'smtp_host', 'smtp_port'].some(x => String(f[x].value) !== String(k[x]));
          if (pw.value || technik) Object.assign(daten, { passwort: pw.value || undefined, benutzer: f.benutzer.value, imap_host: f.imap_host.value, imap_port: +f.imap_port.value, imap_tls: +f.imap_port.value === 993 ? 1 : 0, smtp_host: f.smtp_host.value, smtp_port: +f.smtp_port.value, smtp_tls: +f.smtp_port.value === 465 ? 1 : 0 });
          e.target.disabled = true; e.target.textContent = pw.value || technik ? 'Prüfe …' : 'Sichere …'; box.replaceChildren();
          try { const r = await api('/api/konto/' + k.id, { methode: 'PUT', daten }); Z.start.konten = r.konten; meldung('Gesichert'); konten(); }
          catch (x) { box.replaceChildren(el('div', { class: 'hinweis-box fehler', text: x.message })); e.target.disabled = false; e.target.textContent = 'Sichern'; }
        } })));
  }
  function allgemein() {
    inhalt.replaceChildren(
      einst('Erscheinungsbild', null, auswahl('thema', [['system', 'Wie das Gerät'], ['hell', 'Hell'], ['dunkel', 'Dunkel']], v => themaSetzen(v))),
      einst('Nach Unterhaltung ordnen', 'Antworten und eigene Mails zusammen zeigen (Threads)', schalter('faeden')),
      einst('Vorschau', null, auswahl('vorschauZeilen', [[0, 'Keine'], [1, '1 Zeile'], [2, '2 Zeilen'], [3, '3 Zeilen']], v => document.documentElement.style.setProperty('--zeilen', v))),
      einst('Kategorien im Eingang', 'Wichtig, Rechnungen, Newsletter, Mitteilungen', schalter('kategorien')),
      einst('PDFs gleich in der Mail zeigen', 'Die ersten Seiten erscheinen von selbst unter dem Text, ohne Tippen und ohne Download', schalter('pdfVorschau')),
      einst('Absenderbilder', 'Kontaktfotos aus Nextcloud, sonst das Logo der Firma (BIMI oder Webseite). Nie für Gmail, GMX & Co.', schalter('absenderbilder')),
      Z.start.ich.wolke && Z.start.ich.wolkeLinkOeffentlich && einst('Große Anhänge als Link', `Größere Dateien kommen in ${Z.start.ich.ablageName || 'Nextcloud'} (Post/Anhänge) und nur der Link in die Mail`, auswahl('grossAlsLinkMB', [[10, 'ab 10 MB'], [20, 'ab 20 MB'], [25, 'ab 25 MB'], [30, 'erst ab 30 MB']])),
      einst('E-Mails abdunkeln', 'Im dunklen Modus werden helle Mails dunkel gezeigt (Bilder bleiben echt). Je Mail über „Original“ abschaltbar', schalter('mailsDunkel')),
      einst('Bilder in E-Mails', 'Über Post laden versteckt deine IP-Adresse und wann du liest; Zählpixel werden immer entfernt', auswahl('bilderLaden', [['proxy', 'Über Post laden'], ['nie', 'Nur auf Wunsch']])),
      einst('Wischen nach links', null, auswahl('wischLinks', [['archiv', 'Archivieren'], ['loeschen', 'Löschen']])),
      einst('Senden rückgängig', 'So lange kann man nach dem Senden noch zurückholen', auswahl('rueckgaengigSek', [[0, 'Aus'], [5, '5 Sekunden'], [10, '10 Sekunden'], [20, '20 Sekunden'], [30, '30 Sekunden']])),
      einst('Nachfassen nach', 'Für „Erinnern, falls keine Antwort“ beim Schreiben', auswahl('nachfassenTage', [[1, '1 Tag'], [2, '2 Tagen'], [3, '3 Tagen'], [5, '5 Tagen'], [7, '1 Woche']])),
      Z.start.ich.ablegen && einst('Ablage für Rechnungen', `Ordner in ${Z.start.ich.ablageName || 'Nextcloud'} für das Ablegen von Anhängen (darin je Jahr ein Unterordner)`, el('input', { class: 'eingabe', style: { maxWidth: '200px' }, value: Z.start.einstellungen.ablageOrdner || 'Rechnungen', onchange: e => setzen('ablageOrdner', e.target.value.trim() || 'Rechnungen') })),
      el('div', { class: 'einst-gruppe', text: 'Tasten (am Rechner)' }),
      el('p', { class: 'anhang-groesse', style: { lineHeight: '1.7' }, text: 'N neue Mail · R antworten · A allen antworten · F weiterleiten · E archivieren · Entf löschen · U ungelesen · S markieren · J/K oder ↑/↓ blättern · / suchen · ⌘↩ senden' }));
  }
  function mitteilungen() {
    const stand = el('div', { class: 'unter' });
    const k = el('button', { class: 'taste primaer', text: 'Auf diesem Gerät einschalten' });
    const pruefen = async () => {
      if (!('serviceWorker' in navigator) || !('PushManager' in window)) { stand.textContent = /iPhone|iPad/.test(navigator.userAgent) ? 'Auf dem iPhone: Post erst über Teilen → „Zum Home-Bildschirm“ als App ablegen und von dort öffnen.' : 'Dieser Browser kann keine Mitteilungen.'; k.hidden = true; return; }
      const reg = await navigator.serviceWorker.ready; const abo = await reg.pushManager.getSubscription();
      stand.textContent = abo && Notification.permission === 'granted' ? 'Eingeschaltet auf diesem Gerät.' : Notification.permission === 'denied' ? 'In den Geräte-Einstellungen blockiert.' : 'Noch nicht eingeschaltet.';
      k.textContent = abo ? 'Test-Mitteilung senden' : 'Auf diesem Gerät einschalten';
    };
    k.onclick = async () => {
      try {
        const reg = await navigator.serviceWorker.ready; let abo = await reg.pushManager.getSubscription();
        if (!abo) {
          if (await Notification.requestPermission() !== 'granted') throw new Error('Mitteilungen wurden nicht erlaubt');
          const raw = Uint8Array.from(atob(Z.start.push.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
          abo = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw });
          await api('/api/push/abo', { daten: { abo: abo.toJSON(), geraet: geraet + '|' + navigator.userAgent.slice(0, 100) } });
          meldung('Mitteilungen eingeschaltet');
        } else { await api('/api/push/abo', { daten: { abo: abo.toJSON(), geraet: navigator.userAgent.slice(0, 100) } }); await api('/api/push/test', { daten: {} }); meldung('Test-Mitteilung gesendet (kommt nur, wenn Post gerade nicht offen ist)', { dauer: 5000 }); }
      } catch (e) { fehler(e); }
      pruefen();
    };
    inhalt.replaceChildren(einst('Neue Mails melden', null, el('div', {}, k)), stand,
      einst(Z.start.schueler ? 'Nur VIP und Schüler/Eltern melden' : 'Nur VIP melden', 'Sonst kommt jede neue Mail (außer Newslettern und stummgeschalteten Unterhaltungen)', schalter('mitteilungenNurVip')),
      el('p', { class: 'anhang-groesse', style: { marginTop: '12px', lineHeight: '1.5' }, text: 'Push kommt sofort: Post wartet auf jedem Konto mit IMAP IDLE auf neue Mails. Das Gerät, auf dem Post gerade offen ist, bleibt still. Je Konto abschaltbar unter Konten.' }),
      el('p', { class: 'anhang-groesse', style: { marginTop: '10px', lineHeight: '1.5' }, text: 'Zahl am App-Symbol: Mit eingeschalteten Mitteilungen zeigt das Symbol von Post die Zahl der ungelesenen Mails. Wer am iPhone nur die Zahl will, schaltet in den iPhone-Einstellungen unter Mitteilungen → Post alles außer „Kennzeichen“ ab.' }));
    pruefen();
  }
  async function kontakte() {
    inhalt.replaceChildren(el('div', { class: 'laden-punkt' }));
    const r = await api('/api/kontakte');
    const zeile = (k, feld, text) => el('div', { class: 'einst' }, el('div', {}, el('div', { class: 'titel', text: k.name || k.adresse }), el('div', { class: 'unter', text: k.adresse })),
      el('button', { class: 'taste klein', text, onclick: async () => { await api('/api/kontakt', { daten: { adresse: k.adresse, [feld]: false } }); kontakte(); } }));
    const vip = r.kontakte.filter(k => k.vip), gesperrt = r.kontakte.filter(k => k.gesperrt);
    const vt = await api('/api/vertraut').catch(() => ({ liste: [] }));
    const vertraut = vt.liste.length ? vt.liste.map(mu => el('div', { class: 'einst' }, el('div', {}, el('div', { class: 'titel', text: mu }), el('div', { class: 'unter', text: mu.startsWith('@') ? 'ganze Domain' : 'Absender' })),
      el('button', { class: 'taste klein', text: 'Entfernen', onclick: async () => { await api('/api/vertraut', { daten: { muster: mu, an: false } }).catch(fehler); kontakte(); } }))) : el('p', { class: 'unter', text: 'Noch niemand. In einer Mail mit Phishing-Hinweis: „Absender vertrauen“.' });
    const neuV = el('input', { class: 'eingabe', placeholder: 'name@firma.de oder @firma.de', autocapitalize: 'none' });
    inhalt.replaceChildren(el('div', { class: 'einst-gruppe', text: 'Vertraut (keine Phishing-Hinweise)' }), vertraut,
      el('div', { class: 'reihe', style: { margin: '6px 0 4px' } }, neuV, el('button', { class: 'taste klein', style: { flex: 'none' }, text: 'Hinzufügen', onclick: async () => { try { await api('/api/vertraut', { daten: { muster: neuV.value.trim() } }); kontakte(); } catch (e) { fehler(e); } } })),
      el('div', { class: 'einst-gruppe', text: 'VIP' }), vip.length ? vip.map(k => zeile(k, 'vip', 'Entfernen')) : el('p', { class: 'unter', text: 'Noch keine. In einer Mail über ⋯ → „Absender als VIP“.' }),
      el('div', { class: 'einst-gruppe', text: 'Blockiert' }), gesperrt.length ? gesperrt.map(k => zeile(k, 'gesperrt', 'Freigeben')) : el('p', { class: 'unter', text: 'Niemand blockiert.' }));
  }
  // Seitenleiste ordnen und ausblenden (2.13.0): Abschnitte, Postfächer, Konten
  function seitenleiste() {
    const sc = slEinstellung(); const aus = new Set(sc.aus); const reihe = slReihe(sc);
    const speichern = async v => { await slSetzen(v); seitenleiste(); };
    const an = (key) => { const i = el('input', { type: 'checkbox', checked: aus.has(key) ? null : true, onchange: () => speichern({ aus: i.checked ? sc.aus.filter(x => x !== key) : [...sc.aus, key] }) }); return el('label', { class: 'schalter', title: 'Zeigen' }, i, el('span')); };
    const pfeile = (l, i, fn) => el('span', { class: 'reihe', style: { flex: 'none', gap: '2px' } }, el('button', { class: 'knopf grau', title: 'Nach oben', disabled: i === 0 ? true : null, onclick: () => fn(i, -1) }, sym('hoch', 16)), el('button', { class: 'knopf grau', title: 'Nach unten', disabled: i === l.length - 1 ? true : null, onclick: () => fn(i, 1) }, sym('runter', 16)));
    const abschnitt = (i, r) => { const l = reihe.slice(); [l[i], l[i + r]] = [l[i + r], l[i]]; speichern({ reihe: l }); };
    const echte = Z.start.konten.filter(k => k.anbieter !== 'wegwerf');
    const kontoSchieben = async (i, r) => { const l = echte.slice(); [l[i], l[i + r]] = [l[i + r], l[i]]; try { for (const [n, y] of l.entries()) await api('/api/konto/' + y.id, { methode: 'PUT', daten: { reihe: n } }); await neuLaden(); seitenleiste(); } catch (e) { fehler(e); } };
    const KLUG = [['ungelesen', 'Ungelesen'], ['markiert', 'Markiert (Telefon)'], ['vip', 'VIP (Telefon)'], ['heute', 'Heute (Telefon)'], ['spaeter', 'Später'], ['nachfassen', 'Nachfassen'], ...(Z.start.schueler ? [['schueler', 'Schüler & Eltern']] : []), ['rechnungen', 'Rechnungen'], ['anhang', 'Mit Anhang']];
    inhalt.replaceChildren(
      el('p', { class: 'anhang-groesse', style: { margin: '0 0 8px', lineHeight: '1.5' }, text: 'Reihenfolge und was zu sehen ist – gilt auf allen Geräten. In der Seitenleiste geht es auch per Rechtsklick (am iPhone lange drücken).' }),
      el('div', { class: 'einst-gruppe', text: 'Abschnitte' }),
      ...reihe.map((key, i) => el('div', { class: 'einst' }, el('div', { class: 'titel', text: SL_TEILE.find(x => x[0] === key)[1] }), el('span', { class: 'reihe', style: { flex: 'none' } }, pfeile(reihe, i, abschnitt), an(key)))),
      el('div', { class: 'einst-gruppe', text: 'Konten' }),
      ...echte.map((k, i) => el('div', { class: 'einst' }, el('div', { class: 'reihe', style: { justifyContent: 'flex-start', gap: '10px' } }, el('span', { class: 'symbol-vorschau', style: { background: k.farbe }, text: k.symbol || (k.bezeichnung || k.adresse).slice(0, 1).toUpperCase(), onclick: () => symbolWaehlen(k, seitenleiste) }), el('div', { class: 'titel', text: k.bezeichnung || k.adresse })),
        el('span', { class: 'reihe', style: { flex: 'none' } }, pfeile(echte, i, kontoSchieben), an('k:' + k.id)))),
      el('div', { class: 'einst-gruppe', text: 'Postfächer' }),
      ...KLUG.map(([b, t]) => el('div', { class: 'einst' }, el('div', { class: 'titel', text: t }), an('b:' + b))),
      el('button', { class: 'taste', style: { marginTop: '10px' }, text: 'Alles zurücksetzen', onclick: () => speichern({ reihe: [], aus: [] }) }));
  }
  function vorlagen() {
    const l = Z.start.vorlagen || [];
    const name = el('input', { class: 'eingabe', placeholder: 'Name, z. B. „Termin bestätigen“' }), betreff = el('input', { class: 'eingabe', placeholder: 'Betreff (optional)' }), text = el('textarea', { class: 'eingabe', rows: 5, placeholder: 'Text' });
    let id = null;
    inhalt.replaceChildren(...l.map(v => el('div', { class: 'einst' }, el('div', {}, el('div', { class: 'titel', text: v.name }), el('div', { class: 'unter', text: v.text.slice(0, 90) })),
      el('div', { class: 'reihe', style: { flex: 'none' } }, el('button', { class: 'taste klein', text: 'Ändern', onclick: () => { id = v.id; name.value = v.name; betreff.value = v.betreff; text.value = v.text; name.focus(); } }),
        el('button', { class: 'taste klein gefahr', text: 'Löschen', onclick: async () => { Z.start.vorlagen = (await api('/api/vorlagen/' + v.id, { methode: 'DELETE' })).vorlagen; vorlagen(); } })))),
      el('div', { class: 'einst-gruppe', text: 'Vorlage anlegen' }), el('div', { class: 'frage' }, name), el('div', { class: 'frage' }, betreff), el('div', { class: 'frage' }, text),
      el('button', { class: 'taste primaer', text: 'Sichern', onclick: async () => { if (!name.value.trim() || !text.value.trim()) return; Z.start.vorlagen = (await api('/api/vorlagen', { daten: { id, name: name.value, betreff: betreff.value, text: text.value } })).vorlagen; vorlagen(); } }));
  }
  async function google() {
    inhalt.replaceChildren(el('div', { class: 'laden-punkt' }));
    const a = await api('/api/anbieter');
    const id = el('input', { class: 'eingabe', placeholder: '…apps.googleusercontent.com', value: a.googleKennung || '', autocapitalize: 'none', spellcheck: 'false' });
    const geheim = el('input', { class: 'eingabe', type: 'password', placeholder: a.google ? 'gespeichert – leer lassen zum Behalten' : 'GOCSPX-…', autocomplete: 'off' });
    const kopie = t => el('button', { class: 'taste klein', style: { flex: 'none' }, text: 'Kopieren', onclick: () => navigator.clipboard?.writeText(t).then(() => meldung('Kopiert'), () => {}) });
    const gmail = Z.start.konten.filter(k => k.anbieter === 'gmail' && !k.oauth);
    inhalt.replaceChildren(
      el('div', { class: 'hinweis-box' + (a.google ? '' : '') }, a.google ? 'Die Google-Anmeldung ist eingerichtet. Neue Gmail-Konten brauchen kein App-Passwort mehr.' : 'Einmal einrichten (etwa 5 Minuten), danach meldest du jedes Google-Konto mit einem Tipp an – ohne App-Passwort. Google verlangt dafür, dass Post bei Google als deine eigene App eingetragen ist.'),
      a.google && gmail.length ? el('div', { class: 'frage' }, el('label', { text: 'Bestehende Gmail-Konten umstellen' }), gmail.map(k => el('button', { class: 'taste', style: { justifyContent: 'flex-start' }, onclick: async () => { try { const r = await api('/api/konto/google', { daten: { adresse: k.adresse, anzeigename: k.anzeigename } }); window.open(r.url, '_blank'); meldung('Bei Google anmelden – danach braucht dieses Konto kein App-Passwort mehr', { dauer: 7000 }); } catch (x) { fehler(x); } } }, sym('rechts', 14), k.adresse + ' auf Google-Anmeldung umstellen'))) : null,
      el('ol', { class: 'ass-schritte' },
        el('li', {}, el('span', {}, 'Die ', el('a', { href: 'https://console.cloud.google.com/projectcreate', target: '_blank', rel: 'noopener', text: 'Google Cloud Console' }), ' öffnen und ein Projekt „Post“ anlegen.')),
        el('li', {}, el('span', {}, 'Unter ', el('a', { href: 'https://console.cloud.google.com/auth/overview', target: '_blank', rel: 'noopener', text: 'Google Auth Platform' }), ' starten: App-Name „Post“, deine Mail-Adresse, Zielgruppe „Extern“.')),
        el('li', {}, el('span', {}, 'Unter „Zielgruppe“ auf „App veröffentlichen“ tippen (Status „In Produktion“). Sonst läuft die Anmeldung alle 7 Tage ab.')),
        el('li', {}, el('span', {}, 'Unter „Clients“ einen Client vom Typ „Webanwendung“ anlegen und diese Weiterleitungs-URI eintragen:')),
        el('div', { class: 'reihe', style: { margin: '0 0 4px 32px' } }, el('input', { class: 'eingabe', readonly: true, value: a.googleWeiter, style: { fontSize: '13px' }, onclick: e => e.target.select() }), kopie(a.googleWeiter)),
        el('li', {}, el('span', {}, 'Client-ID und Clientschlüssel hier eintragen und sichern.'))),
      el('div', { class: 'frage' }, el('label', { text: 'Client-ID' }), id),
      el('div', { class: 'frage' }, el('label', { text: 'Clientschlüssel' }), geheim, el('div', { class: 'klein', text: 'Wird verschlüsselt auf dem Server abgelegt.' })),
      el('div', { class: 'reihe', style: { justifyContent: 'flex-start' } },
        el('button', { class: 'taste primaer', style: { flex: 'none' }, text: 'Sichern', onclick: async () => { if (!id.value.trim() || (!geheim.value.trim() && !a.google)) return meldung('Bitte Client-ID und Clientschlüssel eintragen', { fehler: true }); try { await api('/api/google', { methode: 'PUT', daten: { id: id.value.trim(), geheim: geheim.value.trim() || undefined } }); meldung('Google-Anmeldung eingerichtet'); google(); } catch (x) { fehler(x); } } }),
        a.google ? el('button', { class: 'taste', style: { flex: 'none' }, text: 'Entfernen', onclick: async () => { await api('/api/google', { methode: 'PUT', daten: { id: '' } }).catch(fehler); google(); } }) : null));
  }
  function ki() {
    const s = Z.start.ki || {};
    inhalt.replaceChildren(
      einst('KI-Hilfe anzeigen', s.da ? `${s.modell} · heute ${(s.heute || 0).toFixed(3).replace('.', ',')} $ von ${s.grenze} $` : 'Nicht eingerichtet: Es fehlt der Claude-Schlüssel auf dem Server (daten/anthropic.key).', schalter('kiAn')),
      einst('Dein Name', 'So unterschreibt Claude in Entwürfen. Leer = Absendername des ersten Kontos.', el('input', { class: 'eingabe', style: { maxWidth: '200px' }, placeholder: Z.start.konten[0]?.anzeigename || 'Name', value: Z.start.einstellungen.kiName || '', onchange: e => setzen('kiName', e.target.value.trim()) })),
      el('div', { class: 'frage', style: { marginTop: '12px' } }, el('label', { text: 'Über dich (hilft Claude beim Ton und beim Einordnen)' }),
        el('textarea', { class: 'eingabe', rows: 2, placeholder: 'z. B. Beruf, Firma, wer dir üblicherweise schreibt', text: Z.start.einstellungen.kiUeberMich || '', onchange: e => setzen('kiUeberMich', e.target.value.trim().slice(0, 600)) })),
      el('p', { class: 'anhang-groesse', style: { marginTop: '10px', lineHeight: '1.5' }, text: 'Nur auf Knopfdruck: Antwort im eigenen Ton entwerfen, Postfach in Gruppen aufräumen, Unterhaltung zusammenfassen, aus Stichpunkten schreiben, umformulieren. Beim Entwurf gehen die Unterhaltung und bis zu sechs eigene gesendete Mails als Stilvorlage an Claude (Anthropic-API), beim Aufräumen nur Absender, Betreff und Vorschau. Tagesgrenze 1 $.' }));
  }
  function ueber() {
    inhalt.replaceChildren(el('p', { style: { lineHeight: '1.6' } }, el('b', { text: 'Post ' + Z.start.version }), el('br'), 'Eigener Mail-Client auf dem eigenen Server. Die Mails bleiben auf den Mailservern (IMAP); Post hält Kopfzeilen, Vorschau und gelesene Inhalte zwischengespeichert. Passwörter liegen verschlüsselt auf dem Server und gehen nie an den Browser.'),
      el('div', { class: 'reihe', style: { marginTop: '14px', justifyContent: 'flex-start' } }, el('button', { class: 'taste', text: 'Abmelden', onclick: async () => { await api('/api/abmelden', { daten: {} }); try { for (const k of Object.keys(localStorage)) if (k.startsWith('post.ablage.')) localStorage.removeItem(k); } catch {} location.reload(); } })));
  }
  zeig(bereich);
}
