// Post – Wolke/Nextcloud (2.13.0): Dateien auswählen und anhängen, Teilen-Links einfügen, Mail als PDF und Anhänge in einen Ordner sichern.
import { api, el, sym, blatt, meldung, fehler, groesse, eingeben, zeitKurz } from './hilfen.js';
import { Z } from './app.js';

const wolkeName = () => Z.start?.ich?.ablageName || 'Nextcloud';
export const wolkeDa = () => !!Z.start?.ich?.wolke;
const ENDUNG_ART = n => { const e = (n.split('.').pop() || '').toLowerCase(); return ['jpg', 'jpeg', 'png', 'heic', 'gif', 'webp'].includes(e) ? 'bild' : e === 'pdf' ? 'pdf' : ['doc', 'docx', 'odt', 'pages'].includes(e) ? 'doc' : ['xls', 'xlsx', 'ods', 'csv', 'numbers'].includes(e) ? 'tabelle' : ''; };

// Durchsuchen: modus 'dateien' (mehrere wählen) oder 'ordner' (Zielordner wählen). Liefert { dateien: [eintrag], pfad, aktion } oder null.
export function wolkeWaehlen({ modus = 'dateien', titel, start, knoepfe }) {
  return new Promise(fertig => {
    let pfad = start || '/', gewaehlt = new Map(), daten = null, ergebnis = null;
    const kopf = el('div', { class: 'wolke-pfad' }), liste = el('div', { class: 'wolke-liste' }), fuss = el('div', { class: 'wolke-fuss' });
    const b = blatt(titel || (modus === 'ordner' ? 'Ordner wählen' : `Aus ${wolkeName()}`), el('div', { class: 'wolke-wahl' }, kopf, liste), { breit: true, fuss, beimSchliessen: () => fertig(ergebnis) });
    const fussZeigen = () => {
      const n = gewaehlt.size;
      fuss.replaceChildren(
        modus === 'ordner' ? el('button', { class: 'taste', onclick: async () => { const name = await eingeben('Neuer Ordner in ' + (pfad === '/' ? wolkeName() : pfad.split('/').pop()), '', { platzhalter: 'Name' }); if (!name) return; try { const r = await api('/api/wolke/ordner', { daten: { pfad: (pfad === '/' ? '' : pfad) + '/' + name.replace(/\//g, '-') } }); pfad = r.pfad; daten = r; zeigen(); } catch (e) { fehler(e); } } }, sym('plus', 15), 'Neuer Ordner') : el('span', { class: 'unter', text: n ? `${n} gewählt · ${groesse([...gewaehlt.values()].reduce((s, x) => s + x.groesse, 0))}` : 'Dateien antippen zum Auswählen' }),
        el('span', { style: { flex: 1 } }),
        ...(knoepfe || [{ text: modus === 'ordner' ? 'Hier sichern' : 'Anhängen', aktion: 'ok', primaer: true }]).map(k => el('button', { class: 'taste' + (k.primaer ? ' primaer' : ''), text: k.text, disabled: modus === 'dateien' && !n ? true : null, onclick: () => { ergebnis = { dateien: [...gewaehlt.values()], pfad, aktion: k.aktion }; b.zu(); } })));
    };
    async function laden(p) {
      liste.replaceChildren(el('div', { class: 'laden-punkt' }));
      try { daten = await api('/api/wolke/liste?pfad=' + encodeURIComponent(p)); pfad = daten.pfad; zeigen(); }
      catch (e) { if (p !== '/') return laden('/'); liste.replaceChildren(el('div', { class: 'hinweis-box fehler', text: e.message })); }
    }
    function zeigen() {
      const teile = pfad.split('/').filter(Boolean);
      kopf.replaceChildren(el('button', { class: 'wolke-krume', onclick: () => laden('/') }, sym('wolke', 15), wolkeName()), ...teile.flatMap((t, i) => [sym('rechts', 13, 'grau'), el('button', { class: 'wolke-krume', text: t, onclick: () => laden('/' + teile.slice(0, i + 1).join('/')) })]));
      const eintraege = daten.eintraege.filter(e => modus === 'dateien' || e.ordner);
      liste.replaceChildren(...(eintraege.length ? eintraege.map(e => {
        const an = gewaehlt.has(e.pfad);
        return el('button', { class: 'wolke-eintrag' + (an ? ' an' : ''), onclick: () => { if (e.ordner) return laden(e.pfad); an ? gewaehlt.delete(e.pfad) : gewaehlt.set(e.pfad, e); zeigen(); } },
          e.ordner ? el('span', { class: 'sym-kachel k-blau', style: { width: '32px', height: '32px' } }, sym('ordner', 18)) : el('span', { class: 'anhang-symbol ' + ENDUNG_ART(e.name), text: (e.name.split('.').pop() || '?').slice(0, 4) }),
          el('span', { class: 'wolke-name' }, el('b', { text: e.name }), el('small', { text: e.ordner ? (e.geaendert ? zeitKurz(e.geaendert) : '') : `${groesse(e.groesse)} · ${e.geaendert ? zeitKurz(e.geaendert) : ''}` })),
          e.ordner ? sym('rechts', 16, 'grau') : el('span', { class: 'wolke-haken' }, an ? sym('haken', 16) : null));
      }) : [el('div', { class: 'leer-klein', text: modus === 'ordner' ? 'Keine Unterordner – hier sichern oder einen neuen anlegen.' : 'Dieser Ordner ist leer.' })]));
      fussZeigen();
    }
    fussZeigen(); laden(pfad);
  });
}

// Schreibfenster: aus der Wolke anhängen oder als Link einfügen. hinzu(anhang) / link({url, name, groesse})
export async function ausWolke({ hinzu, link }) {
  const r = await wolkeWaehlen({ modus: 'dateien', start: lesen('post.wolke.zuletzt') || '/', knoepfe: [{ text: 'Als Link', aktion: 'link' }, { text: 'Anhängen', aktion: 'anhang', primaer: true }] });
  if (!r) return;
  schreiben('post.wolke.zuletzt', r.pfad);
  for (const d of r.dateien) {
    if (r.aktion === 'link' || d.groesse > grenzeMB() * 1024 * 1024) {
      const m = meldung('Link für ' + d.name + ' …', { dauer: 30000 });
      try { const t = await api('/api/wolke/teilen', { daten: { pfad: d.pfad, tage: 0 } }); link({ url: t.url, name: d.name, groesse: d.groesse }); nurIntern(t); } catch (e) { fehler(e); }
      m.weg(); continue;
    }
    const a = { name: d.name, typ: 'application/octet-stream', groesse: d.groesse, laedt: true }; hinzu(a, true);
    try { const x = await api('/api/wolke/anhang', { daten: { pfad: d.pfad } }); Object.assign(a, { upload: x.id, typ: x.typ || a.typ }); delete a.laedt; hinzu(a, false); }
    catch (e) { fehler(e); hinzu(a, 'weg'); }
  }
}
// Große Anhänge automatisch als Link nur, wenn Links auch draußen erreichbar sind; sonst erst über 30 MB (geht als Anhang ohnehin nicht)
export const grenzeMB = () => Z.start?.ich?.wolkeLinkOeffentlich ? (+Z.start?.einstellungen?.grossAlsLinkMB || 20) : 30;
const nurIntern = r => { if (r && r.oeffentlich === false) meldung('Hinweis: Dieser Link ist nur in deinem eigenen Netz (Tailscale) erreichbar – Empfänger außerhalb können ihn nicht öffnen.', { dauer: 9000 }); };
// Große Datei vom Gerät gleich in die Wolke und nur den Link in die Mail
export async function grossHochladen(f, link) {
  const m = meldung(`${f.name} ist groß – lade in ${wolkeName()} und füge einen Link ein …`, { dauer: 600000 });
  try {
    const r = await fetch(`/api/wolke/gross?name=${encodeURIComponent(f.name)}&typ=${encodeURIComponent(f.type || 'application/octet-stream')}&tage=30`, { method: 'POST', headers: { 'X-Post': '1' }, body: f });
    const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error(d.fehler || 'Hochladen fehlgeschlagen');
    link({ url: d.url, name: f.name, groesse: f.size, ablauf: d.ablauf });
    nurIntern(d);
    meldung(`Link eingefügt (gilt ${d.ablauf ? 'bis ' + new Date(d.ablauf).toLocaleDateString('de-DE') : 'ohne Ablauf'})`);
  } catch (e) { fehler(e); } finally { m.weg(); }
}
function lesen(k) { try { return localStorage.getItem(k); } catch { return null; } }
function schreiben(k, v) { try { localStorage.setItem(k, v); } catch {} }

// Mail als PDF und/oder Anhänge in einen Ordner sichern (aus Mail, Anhang-Menü und Betrachter)
export function mailInWolke(d, nurAnhang) {
  const anh = d.anhaenge || [];
  const pdf = el('input', { type: 'checkbox', checked: nurAnhang ? null : true });
  const haken = anh.map(a => ({ a, i: el('input', { type: 'checkbox', checked: nurAnhang ? (nurAnhang.teil === a.teil ? true : null) : null }) }));
  let ordner = Z.start.einstellungen.wolkeOrdner || '/Dokumente';
  const ordnerText = el('b', { text: ordner });
  const fehlerBox = el('div');
  const b = blatt(`In ${wolkeName()} sichern`, el('div', { class: 'wolke-sichern' },
    el('div', { class: 'frage' }, el('label', { text: 'Was' }),
      el('label', { class: 'regel-haken' }, pdf, sym('drucken', 15), 'Mail als PDF'),
      ...haken.map(({ a, i }) => el('label', { class: 'regel-haken' }, i, sym('klammer', 15), `${a.name} (${groesse(Math.round(a.groesse * 0.74))})`))),
    el('div', { class: 'frage' }, el('label', { text: 'Wohin' }), el('button', { class: 'taste', style: { justifyContent: 'flex-start' }, onclick: async () => { const r = await wolkeWaehlen({ modus: 'ordner', start: ordner }); if (r) { ordner = r.pfad; ordnerText.textContent = ordner; } } }, sym('ordner', 16), ordnerText, el('span', { style: { flex: 1 } }), 'Ändern')),
    fehlerBox), {
    fuss: [el('button', { class: 'taste', text: 'Abbrechen', onclick: () => b.zu() }), el('button', { class: 'taste primaer', text: 'Sichern', onclick: async e => {
      const teile = haken.filter(x => x.i.checked).map(x => x.a.teil);
      if (!pdf.checked && !teile.length) return fehlerBox.replaceChildren(el('div', { class: 'hinweis-box fehler', text: 'Bitte etwas auswählen' }));
      e.target.disabled = true; e.target.textContent = 'Sichere …';
      try { const r = await api('/api/wolke/ablegen', { daten: { id: d.id, pdf: pdf.checked, teile, ordner } }); Z.start.einstellungen.wolkeOrdner = r.ordner; b.zu(); meldung(`${r.dateien.length} ${r.dateien.length === 1 ? 'Datei' : 'Dateien'} in ${r.ordner} gesichert`, { dauer: 4500 }); }
      catch (x) { fehlerBox.replaceChildren(el('div', { class: 'hinweis-box fehler', text: x.message })); e.target.disabled = false; e.target.textContent = 'Sichern'; }
    } })] });
}
