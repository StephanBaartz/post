# Post

Ein eigener Mail-Client als Web-App für den eigenen Server. Mehrere Postfächer in einer Oberfläche, am Rechner dreispaltig, am Telefon
als App auf dem Home-Bildschirm. Die Mails bleiben bei den Anbietern (IMAP); Post hält nur Kopfzeilen, Vorschau und geöffnete Inhalte
zwischengespeichert.

Die Oberfläche ist auf Deutsch.

## Was Post kann

- **Konten:** iCloud, Gmail, Outlook/Microsoft 365, Proton (auch ohne Bezahltarif), Tuta, Wegwerf-Adressen und jedes andere Postfach
  mit IMAP. Adresse eintippen genügt, die Server findet Post selbst (bekannte Anbieter, MX-Einträge, Thunderbird-Verzeichnis).
  Microsoft läuft ohne App-Passwort über einen Gerätecode, Google wahlweise über die eigene Google-Anmeldung.
- **Lesen:** gemeinsamer Eingang, Unterhaltungen, Kategorien (Wichtig, Rechnungen, Newsletter), Volltextsuche, PDFs erscheinen von selbst in der Mail, weitere
  Anhänge direkt ansehen (Bilder, Text), Zählpixel werden blockiert, Newsletter mit einem Tipp abbestellen. Im Dunkelmodus werden helle Mails umgefärbt.
- **Schreiben:** Antworten direkt unter der Mail, Senden mit Rückgängig-Frist, später senden, Entwürfe, Vorlagen, mehrere Absender
  je Konto, Erinnerung, wenn keine Antwort kommt.
- **Ordnung:** Wischen, Archivieren, Verschieben, „Später erinnern“, VIP, Blockieren, Stummschalten, alles mit Rückgängig.
- **Mitteilungen:** neue Mails in Sekunden (IMAP IDLE), Web-Push auch am iPhone (als App auf dem Home-Bildschirm).
- **Claude (optional):** Antwort im eigenen Ton entwerfen, Postfach in Gruppen aufräumen, zusammenfassen, umformulieren. Nur auf
  Knopfdruck, mit Tagesgrenze. Claude schlägt vor, gesendet oder gelöscht wird nur von Hand.

## Voraussetzungen

- Node.js 24 oder neuer (Post nutzt das eingebaute `node:sqlite`)
- ein Rechner, der durchläuft (Heimserver, Mini-PC, VPS)
- HTTPS vor der App, zum Beispiel `tailscale serve` oder ein Reverse-Proxy wie Caddy. Ohne HTTPS gehen Anmeldung und Mitteilungen
  nur über `http://localhost`.

**Wichtig:** Post ist für eine Person gedacht und sollte nicht offen im Internet stehen. Am einfachsten ist der Betrieb im eigenen
Tailscale-Netz.

## Aufsetzen

```bash
git clone https://github.com/StephanBaartz/post.git
cd post
npm ci --omit=dev
node server.mjs
```

Beim ersten Start schreibt Post einen **Einrichtungscode** ins Protokoll. Dann `http://localhost:8783` öffnen (oder die HTTPS-Adresse),
den Code eingeben und ein Passwort festlegen. Danach unter „Konto hinzufügen“ das erste Postfach verbinden.

Mit Tailscale von überall im eigenen Netz erreichbar machen:

```bash
tailscale serve --bg --https=8469 http://127.0.0.1:8783
```

Als Dienst: siehe `beispiele/post.service`. Mit Docker:

```bash
docker build -t post .
docker run -d --name post --restart unless-stopped -p 127.0.0.1:8783:8783 -v post-daten:/app/daten post
docker logs post     # zeigt den Einrichtungscode
```

## Einstellungen

Alles Veränderliche liegt im Ordner `daten/` (wird beim ersten Start angelegt, Rechte 700). Der Ordner gehört in die Datensicherung
und nie in ein Repo.

| Datei | Inhalt |
|---|---|
| `post.db` | Konten, Zwischenspeicher der Mails, Einstellungen |
| `geheim.key` | Schlüssel, mit dem die Zugangsdaten der Konten verschlüsselt sind (AES-256-GCM) |
| `zugang.json` | Hash des eigenen Passworts |
| `config.json` | optionale Einstellungen, siehe unten |
| `anthropic.key` | optional: API-Schlüssel für die Claude-Hilfe |

`daten/config.json` (alles optional, Beispiel in `beispiele/config.json`):

| Schlüssel | Bedeutung |
|---|---|
| `port`, `host` | Lauschadresse, Vorgabe `127.0.0.1:8783` |
| `basis` | öffentliche Adresse der App, z. B. `https://rechner.tailnetz.ts.net:8469` (nötig für die Google-Anmeldung) |
| `nextcloud` | Adresse einer Nextcloud. Dann meldet man sich mit dem Nextcloud-Konto an statt mit eigenem Passwort, und Anhänge lassen sich dort ablegen |
| `erlaubt` | Liste der Nextcloud-Konten, die sich anmelden dürfen |
| `einbetten` | Adressen, die Post in einem Rahmen einbetten dürfen |

Umgebungsvariablen: `PORT`, `POST_HOST`, `POST_DATEN` (anderer Datenordner), `POST_BASIS`, `POST_PASSWORT` (Passwort beim ersten Start
setzen, statt Einrichtungscode), `POST_NAME`.

Passwort vergessen: `daten/zugang.json` löschen und Post neu starten, dann gibt es einen neuen Einrichtungscode. Die Konten bleiben.

## Zusätze

**Claude:** API-Schlüssel von <https://console.anthropic.com> in `daten/anthropic.key` legen (`chmod 600`). Unter Einstellungen →
KI-Hilfe Namen und einen Satz über sich eintragen. Abgerechnet wird nach Verbrauch, Post bricht bei 1 $ am Tag ab. An Claude gehen beim
Entwurf die Unterhaltung und bis zu sechs eigene gesendete Mails als Stilvorlage, beim Aufräumen nur Absender, Betreff und Vorschau.

**Google ohne App-Passwort:** in der Google Cloud Console einen OAuth-Client (Webanwendung) anlegen, als Weiterleitung
`<basis>/api/oauth/google/zurueck` eintragen und Kennung und Schlüssel unter Einstellungen → Google speichern. Ohne das geht Gmail mit
App-Passwort.

**Proton ohne Bezahltarif:** läuft über [hydroxide](https://codeberg.org/emersion/hydroxide) in einem Container:

```bash
openssl rand -hex 24 > daten/proton.key && chmod 600 daten/proton.key
docker build -t post-proton-frei proton-frei
docker run -d --name post-proton --restart unless-stopped \
  -p 127.0.0.1:11143:1143 -p 127.0.0.1:11025:1025 -p 127.0.0.1:11180:8080 \
  -v post-proton-frei:/root -e STEUER_TOKEN="$(cat daten/proton.key)" post-proton-frei
```

Danach in Post die Proton-Kachel wählen und sich mit dem normalen Proton-Login anmelden.

**Tuta:** Tuta bietet kein IMAP. Die Brücke `tuta/bruecke.mjs` hält Tutas eigene Web-App in einem unsichtbaren Chromium offen:

```bash
npx playwright-core install chromium
node tuta/bruecke.mjs        # als Dienst: beispiele/post-tuta.service
```

Danach in Post die Tuta-Kachel wählen. Lesen, Senden (auch Antworten in der Unterhaltung und Anhänge bis 20 MB), Markieren und Verschieben
gehen. An fremde Adressen sendet Tuta unverschlüsselt wie eine normale E-Mail, an Tuta-Adressen verschlüsselt. Die Brücke
hängt an Tutas Web-App und kann nach deren Updates Anpassungen brauchen.

**Wegwerf-Adressen:** laufen über die offene Schnittstelle von mail.tm, nur Empfang.

## Aufbau

- `server.mjs`: HTTP-Schnittstelle, Sitzungen, Auslieferung der Oberfläche
- `lib/`: Abgleich mit den Mailservern (`abgleich.mjs`), Versand (`senden.mjs`), Speicher (`speicher.mjs`), Anbieter-Erkennung
  (`erkennen.mjs`), Anmeldewege (`zugang.mjs`), Brücken (`proton.mjs`, `tuta.mjs`, `wegwerf.mjs`), Claude (`ki.mjs`), Push (`push.mjs`)
- `public/`: Oberfläche ohne Build-Schritt (ES-Module)

## Sicherheit

- Zugangsdaten der Postfächer liegen verschlüsselt in der Datenbank und gehen nie an den Browser.
- HTML-Mails laufen in einem abgeschotteten Rahmen ohne Skripte; entfernte Bilder holt der Server, Zählpixel werden entfernt.
- Schreibende Anfragen brauchen eine Sitzung und einen eigenen Kopf, Fehlversuche bei der Anmeldung werden gebremst.

## Lizenz

MIT, siehe `LICENSE`.
