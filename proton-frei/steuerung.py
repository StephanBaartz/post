# Steuerung für hydroxide (freie Proton-Brücke): startet „hydroxide serve“ und meldet Konten über „hydroxide auth“ an.
# Kleine HTTP-Schnittstelle nur mit Schlüssel (X-Steuer). Das Proton-Passwort wird nur durchgereicht, nie protokolliert.
import json, os, pty, re, select, signal, subprocess, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

TOKEN = os.environ.get('STEUER_TOKEN', '')
ANSI = re.compile(r'\x1b\[[0-9;?]*[A-Za-z]')
AUTH = os.path.expanduser('~/.config/hydroxide/auth.json')
sperre = threading.Lock()
lauf = None   # laufende Anmeldung: {'fd', 'pid', 'puffer', 'benutzer', 'wartet'}

def dienst():
    while True:
        p = subprocess.Popen(['hydroxide', '-imap-host', '0.0.0.0', '-smtp-host', '0.0.0.0', '-disable-carddav', 'serve'])
        p.wait(); time.sleep(3)

def lesen(a, zeit=0.3):
    try:
        r, _, _ = select.select([a['fd']], [], [], zeit)
        if r:
            d = os.read(a['fd'], 65536)
            if d:
                a['puffer'] += ANSI.sub('', d.decode('utf-8', 'replace')).replace('\r', '')
                return True
    except OSError:
        a['ende'] = True
    return False

def beenden(a):
    try: os.kill(a['pid'], signal.SIGKILL)
    except OSError: pass
    try: os.waitpid(a['pid'], 0)
    except OSError: pass
    try: os.close(a['fd'])
    except OSError: pass

MUSTER = [('ok', r'Bridge password:\s*(\S+)'), ('code', r'2FA TOTP code:'), ('postfach', r'Mailbox password:'), ('pruefung', r'(https://verify\.proton\.me/\S+)')]
def warten(a, ab, zeit=75):
    ende = time.time() + zeit
    while time.time() < ende:
        lesen(a)
        neu = a['puffer'][ab:]
        for name, m in MUSTER:
            x = re.search(m, neu)
            if x:
                return name, x
        # nach dem Login-Passwort fragt hydroxide bei getrenntem Postfach-Passwort erneut „Password:“
        if a.get('ende') or re.search(r'^\d{4}/\d\d/\d\d .*$', neu, re.M) and not re.search(r'Human verification|Please open|verify\.proton', neu):
            lesen(a, 0.5)
            return 'fehler', None
    return 'zeit', None

def fehlertext(roh):
    z = [x for x in roh.splitlines() if re.match(r'^\d{4}/\d\d/\d\d', x)]
    t = re.sub(r'^\d{4}/\d\d/\d\d \d\d:\d\d:\d\d\s*', '', z[-1]) if z else 'Anmeldung fehlgeschlagen'
    if re.search(r'human verification|captcha|9001', t, re.I): return 'Proton verlangt eine Sicherheitsprüfung, die hier nicht geht. Melde dich einmal im Browser bei Proton an und versuche es dann erneut.'
    if re.search(r'incorrect|wrong|invalid|8002|does not exist|credentials', t, re.I): return 'Benutzername, Passwort oder Code stimmt nicht.'
    if re.search(r'too many|temporarily|blocked|2028|85131', t, re.I): return 'Proton blockt gerade weitere Versuche. Bitte später noch einmal probieren.'
    return t[:300]

def anmelden(d):
    global lauf
    with sperre:
        a = lauf
        if d.get('code') and a and a.get('wartet') == 'code':
            ab = len(a['puffer']); os.write(a['fd'], (str(d['code']).strip() + '\n').encode())
        elif d.get('postfach') and a and a.get('wartet') == 'postfach':
            ab = len(a['puffer']); os.write(a['fd'], (d['postfach'] + '\n').encode())
        elif d.get('weiter') and a and a.get('wartet') == 'pruefung':
            ab = len(a['puffer']); os.write(a['fd'], b'\n')
        else:
            if a: beenden(a)
            benutzer = str(d.get('benutzer', '')).strip()
            if not re.match(r'^[A-Za-z0-9._@+-]{1,120}$', benutzer):
                return {'ok': False, 'fehler': 'Bitte den Proton-Benutzernamen oder die Proton-Adresse eingeben.'}
            pid, fd = pty.fork()
            if pid == 0:
                os.execvp('hydroxide', ['hydroxide', 'auth', benutzer])
            a = lauf = {'fd': fd, 'pid': pid, 'puffer': '', 'benutzer': benutzer}
            ende = time.time() + 20
            while time.time() < ende and 'Password:' not in a['puffer'] and not a.get('ende'):
                lesen(a)
            if 'Password:' not in a['puffer']:
                beenden(a); lauf = None
                return {'ok': False, 'fehler': 'Die Proton-Brücke antwortet nicht.'}
            ab = len(a['puffer']); os.write(a['fd'], (d.get('passwort', '') + '\n').encode())
        name, x = warten(a, ab)
        a['wartet'] = name if name in ('code', 'postfach', 'pruefung') else None
        if name == 'ok':
            pw = x.group(1); benutzer = a['benutzer']; beenden(a); lauf = None
            return {'ok': True, 'benutzer': benutzer, 'passwort': pw}
        if name == 'pruefung':
            return {'ok': False, 'braucht': 'pruefung', 'url': x.group(1)}
        if name in ('code', 'postfach'):
            return {'ok': False, 'braucht': name}
        roh = a['puffer'][ab:]; beenden(a); lauf = None
        return {'ok': False, 'fehler': 'Proton antwortet nicht (Zeit abgelaufen).' if name == 'zeit' else fehlertext(roh)}

def konten():
    try: return sorted(json.load(open(AUTH)).keys())
    except Exception: return []

def abmelden(name):
    try:
        d = json.load(open(AUTH)); weg = [k for k in d if k.lower() == name.lower() or k.lower().split('@')[0] == name.lower().split('@')[0]]
        for k in weg: d.pop(k)
        tmp = AUTH + '.neu'
        with open(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), 'w') as f: json.dump(d, f)
        os.replace(tmp, AUTH); return bool(weg)
    except Exception: return False

class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def antwort(self, code, obj):
        b = json.dumps(obj).encode()
        self.send_response(code); self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(b))); self.end_headers(); self.wfile.write(b)
    def erlaubt(self):
        if not TOKEN or self.headers.get('X-Steuer') != TOKEN:
            self.antwort(403, {'fehler': 'verboten'}); return False
        return True
    def do_GET(self):
        if not self.erlaubt(): return
        if self.path == '/status': return self.antwort(200, {'ok': True, 'art': 'hydroxide', 'konten': konten()})
        self.antwort(404, {})
    def do_POST(self):
        if not self.erlaubt(): return
        d = json.loads(self.rfile.read(int(self.headers.get('Content-Length') or 0)) or b'{}')
        if self.path == '/anmelden': return self.antwort(200, anmelden(d))
        if self.path == '/abmelden': return self.antwort(200, {'ok': abmelden(str(d.get('name', '')))})
        self.antwort(404, {})

threading.Thread(target=dienst, daemon=True).start()
ThreadingHTTPServer(('0.0.0.0', 8080), H).serve_forever()
