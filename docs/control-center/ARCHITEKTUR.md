# Control Center – Zielarchitektur und Migrationsstrategie

## Arbeitsplatz: Aufgaben vorbereiten (seit 2026-10-16, #1390)

`#/prozesse` buendelt „E-Mail vorbereiten“, „Angebot vorbereiten“ und „Recherche starten“.
Direkte Einstiege stehen auf „Heute“ und in der Befehlspalette, die vollstaendige Ansicht in der
Seitenleiste unter „Arbeitsplatz“ (am Handy hinter „Mehr“). Heute bleibt die betriebliche Startseite.

Je Aufgabe werden vorhandene Angaben in eine pruefbare Arbeitsanweisung eingebettet. Originaltexte
sind als Quellen markiert; sie ersetzen keine Projektregeln. Je nach Ziel uebernimmt der
Browserbegleiter den Text oder ein offizieller App-Link oeffnet einen Entwurf. Der manuelle Weg
bleibt als Alternative erhalten. Starten erfolgt dort durch die Person. Es gibt keinen KI-Hintergrunddienst, keine neuen
API-Schluessel und keinen automatischen Versand oder Schreibzugriff auf Fachsysteme.

Die Angebotsvorbereitung verlangt den tatsaechlich verfuegbaren, gelesenen Lexware-Skill des
Zielprojekts und stoppt bei dessen Fehlen. Das Dashboard selbst prueft oder installiert diesen Skill
nicht und fuehrt keine Kalkulation aus. Der Kunden-Reiter „Angebote“ bleibt die bestehende
Shopify-Entwurfsbestellungsansicht.

**Private Verknuepfungen:** `GET /api/prozesse/links` liefert
`{standardAnbieter, ziele:{email,angebot,recherche}, bearbeitbar}` mit je `chatgpt`, `codex`, `claude`.
`POST` speichert nur diese Konfiguration atomar und mit Rechten `0600` in
`$TP_PRIVAT_DIR/prozesslinks.json`. Jeder angemeldete Dashboard-Zugang darf sie lesen; aendern darf
nur der Inhaber bzw. der bestehende gemeinsame Passwortzugang. JSON, Herkunft und Ziele werden
serverseitig geprueft. Die Sicherung und die Datenkopie der Browserpruefung enthalten die Datei.
Nur eine fehlende Datei bedeutet Erstbetrieb; beschaedigte Konfigurationen werden nicht als leer
behandelt oder ueberschrieben.

Erlaubt sind HTTPS-Adressen von `chatgpt.com` bzw. `claude.ai` sowie die dokumentierten nativen
App-Links fuer neue/gespeicherte Codex-Chats und Claude-Projekte bzw. lokale Ordner. Abfragen mit
Prompttext, fremde Hosts, Zugangsdaten oder Textfragmente werden abgewiesen. Gespeicherte
Navigationslinks enthalten keinen Kontext. Leere Ziele bleiben sichtbar unkonfiguriert. Allgemeine App-Adressen
sagen ausdruecklich, dass das passende Projekt dort noch auszuwaehlen ist. Native Ordnerziele sind
geraetebezogen; sie uebernehmen weder Cloud-Chats noch deren Quellen oder Skills automatisch.
Referenzen: [Codex-App-Links](https://learn.chatgpt.com/docs/reference/commands),
[Claude-App-Links](https://support.claude.com/en/articles/14729294-open-claude-desktop-with-a-link).

**Fluechtiger Kontext im manuellen Weg:** Kunde/Vorgang und Quelltext liegen ausschliesslich im Browser-Arbeitsspeicher,
nicht in URL, Browserablagen, API-Aufrufen, Protokollen oder einer Vorgangsdatenbank. Verlassen,
Abmelden, `pagehide` (einschliesslich DOM-Standardwerten fuer den Rueckwaerts-Cache) und eine erhaltene
401 verwerfen die Eingaben. Die Zwischenablage entsteht nur nach dem bewussten Kopierknopf und
wird dabei nicht automatisch wieder geloescht. Scheitert der Browser-Kopierweg, bleibt der Text in
der aufklappbaren Vorschau manuell markierbar. Verzoegerte Kopierantworten duerfen nach einem
Kontextwechsel keinen neuen Text kopieren. Stille Datenabgleiche erhalten Wert, Fokus und Cursor
der mit `data-focus-erhalten` markierten Felder.

### Direkte Texteingabe in ein ChatGPT-Projekt (#1397)

Der optionale Browserbegleiter unter `operations/browser-uebergabe/` ersetzt auf einem eingerichteten
Chrome-Arbeitsplatz Kopieren und Einfuegen. Er verwendet dieselben privaten Projektverknuepfungen
und denselben vorbereiteten Auftrag. Ein bewusster Klick auf „Im Projekt einfuegen“ oeffnet eine
neue Projektseite und fuellt dort das noch leere Eingabefeld. Er sendet keine Nachricht und startet
keine KI. Die manuellen Knoepfe bleiben als Alternative erreichbar. Native Codex- und Claude-Ziele
verwenden die unten beschriebene App-Uebergabe.

Die Erweiterung laeuft nur auf explizit eingerichteten Dashboard-Urspruengen und auf ChatGPT-
Projektseiten. Der Generator `operations/scripts/browser-uebergabe-paket.mjs` erzeugt ihre private
Konfiguration ausserhalb des Repositorys. Sie erhaelt keine Cookie-, Zwischenablage- oder allgemeinen
Tab-Leserechte. Die Einrichtung und Standortfreigabe im Browser erfolgen einmalig durch den Inhaber.
Es gibt keinen neuen Server-Endpunkt, keinen API-Schluessel und keine Uebertragung ueber einen
Hintergrundagenten auf einem anderen Rechner.

**Datenweg:** Auf den bewussten Klick folgen eine Nachricht an das isolierte Inhaltsskript, eine
kurzlebige Ablage im Arbeitsspeicher der Erweiterung (`chrome.storage.session`) und die Einfuegung im
neuen Tab. Weder Zieladresse noch Protokolle enthalten den Auftrag. Die Erweiterung verwendet weder
`storage.local` noch Synchronisierung. Wartende Auftraege verfallen nach zwei Minuten; Abschluss,
Fehler, Abbruch und geschlossene Tabs entfernen die Ablage. Nach Einfuegung gehoert der Text zum
ChatGPT-Entwurf und unterliegt dessen Speicherverhalten.

**Erfolgspruefung:** Projektadresse, sichtbare Projektueberschrift, zugehoeriges leeres Eingabefeld,
vollstaendiger Text und aktiver Sendeknopf muessen passen. „Bereit“ bestaetigt nur die Verbindung
zum Begleiter; „eingefuegt“ erst die kontrollierte Texteingabe. Anmeldung, geaenderte Oberflaeche oder
ein bestehender Entwurf werden nicht als Erfolg behandelt. Kontextwechsel, Abmeldung und erhaltene
401 brechen noch wartende Uebergaben ab. Ein bereits eingefuegter ChatGPT-Entwurf wird dabei nicht
geloescht oder ueberschrieben.

Dieser Weg bedient die ChatGPT-Oberflaeche; eine offizielle Projekt-Prompt-API ist nicht belegt.
Die [dokumentierten App-Links](https://learn.chatgpt.com/docs/reference/commands) mit `prompt`
betreffen lokale Chats und ersetzen keine ChatGPT-Projektzuordnung. Einrichtung, Pruefung und
Grenzen stehen in [BROWSER-UEBERGABE.md](BROWSER-UEBERGABE.md).

### Direkte Entwuerfe in Codex und Claude (#1404)

`prozess-app-entwurf.mjs` ergaenzt im echten Uebergabeklick einen fluechtigen offiziellen App-Link.
Codex bekommt `prompt` und behaelt den eingerichteten `path` bzw. `originUrl`. Claude bekommt `q`;
bei Claude Code bleibt `folder` erhalten. Unterstuetzt werden ausschliesslich neue Chats/Code-
Entwuerfe. Bestehende Chats oder Cloud-Projektadressen bekommen keinen vorgetaeuschten Direktweg.
Ein allgemeines neues Chat-Ziel zeigt ausdruecklich, dass noch kein Projekt hinterlegt ist.

Das Dashboard erzeugt den Textparameter des nativen App-Links erst beim Klick. Es schreibt ihn weder in
seine HTTP-Adresse noch in einen dauerhaften `href`, die Konfiguration, Browserablagen oder einen
API-Aufruf. Anders als der ChatGPT-Begleiter verwendet dieser Weg die Textparameter des jeweiligen
App-Protokolls. Betriebssystem und Ziel-App verarbeiten diesen Link; deren Speicherverhalten kann
das Dashboard nicht steuern. Die gemeinsame Validierung gespeicherter Ziele bleibt unveraendert
streng und verbietet darin weiterhin Prompt-Parameter.

Die App-Uebergabe hat keinen Erfolgsrueckkanal. Das Dashboard meldet deshalb nur „Uebergabe
angefordert“, niemals eine bestaetigte Einfuegung. Die Person prueft den Entwurf und startet selbst.
Claude Code verlangt bei Ordnerlinks einen eigenen Bestaetigungsdialog; das Dashboard bestaetigt
ihn nicht. Das vollstaendig kodierte Ziel ist auf 12.000 Zeichen begrenzt, damit insbesondere
Claudes dokumentierte Textkuerzung vermieden wird. Zu lange oder nicht verlustfrei uebertragbare
Angaben bleiben vollstaendig im Eingabefeld und ergeben eine klare Fehlermeldung mit Alternative.
Details und Quellen: [APP-UEBERGABE.md](APP-UEBERGABE.md).

## Starten (Mitarbeiter/Admins)

```
npm run dashboard
```

öffnet den lokalen Server unter `http://localhost:8001`. Voraussetzung: `gh auth login` einmalig auf dem
Mac. Standardmäßig ist der Server an `127.0.0.1` gebunden (kein Zugriff von anderen Geräten im selben
Netz) und verlangt keine Anmeldung – solange weder ein Passwort gesetzt (1c) noch ein Zugang angelegt ist
(1e). Sobald es Zugänge gibt, ist die Anmeldung überall Pflicht, auch am Mac selbst.

## 1c. Netzmodus im Firmennetz (seit 2026-09-23)

Das Control Center kann **auf Wunsch des Inhabers** im Firmennetz erreichbar gemacht werden, z. B. unter
`http://192.168.2.222:8001` – nur für Inhaber, Admins und Mitarbeiter, **nie** für Kunden. Weil es
Kundenbestellungen, Adressen und Einkaufsdaten zeigt, verlangt der Netzmodus zwingend ein Passwort.

**Starten:**

```
export TP_DASHBOARD_PASSWORT="ein-langes-zufaelliges-passwort"   # oder Datei, siehe unten
TP_DASHBOARD_HOST=0.0.0.0 npm run dashboard
```

Danach ist das Control Center unter `http://<Mac-IP-im-Netz>:8001` erreichbar (z. B.
`http://192.168.2.222:8001`), solange der Prozess läuft. Der Server gibt beim Start deutlich aus, unter
welcher Adresse er erreichbar ist:

```
Control Center (Netzmodus): http://0.0.0.0:8001 - erreichbar im Firmennetz.
Zugriff nur mit Passwort. Jede Route verlangt eine Anmeldung; Sitzung 12 Stunden gültig.
```

**Passwort setzen** – zwei gleichwertige Wege, beide **außerhalb des Repositorys**:

1. Umgebungsvariable `TP_DASHBOARD_PASSWORT` (z. B. in `.env.local`, nicht committen).
2. Datei `$TP_PRIVAT_DIR/dashboard-passwort.txt` (Standard `~/teppich-paradies-analyse`, dieselbe
   Konvention wie die übrigen privaten Dateien in Abschnitt 8) – eine Zeile, das Passwort.

Env geht vor Datei. **Startet der Prozess mit `TP_DASHBOARD_HOST` ≠ `127.0.0.1` und ist kein Passwort
gesetzt, verweigert er den Start** mit einer klaren Fehlermeldung – kein versehentlich offenes Dashboard
im Netz.

**Anmeldung:** Wer die Adresse im Browser öffnet, sieht zuerst eine deutsche Anmeldeseite (`/login`) und
gibt das Passwort ein. Bei Erfolg setzt der Server ein zufälliges Sitzungscookie (`HttpOnly`,
`SameSite=Strict`, 12 Stunden gültig) – danach ist das Control Center wie gewohnt nutzbar, im Kopfbereich
erscheint ein Knopf „🔒 Angemeldet" zum Abmelden. Falsche Passwörter werden zeitkonstant geprüft
(`crypto.timingSafeEqual` über SHA-256-Hashes, nie im Klartext verglichen) und pro IP-Adresse gebremst:
nach mehreren Fehlversuchen kurze Sperre. Weder Passwort noch Hash werden geloggt.

**Wichtig – HTTP im lokalen Netz ist unverschlüsselt.** Es gibt kein TLS-Zertifikat für die interne
IP-Adresse. Das Dashboard-Passwort ist deshalb **ausschließlich für dieses Dashboard** zu verwenden – nie
ein Passwort wiederverwenden, das auch woanders (E-Mail, GitHub, Shopify-Login) gilt.

Ist kein Passwort gesetzt und bleibt `TP_DASHBOARD_HOST` auf `127.0.0.1` (Standard), verhält sich der
Server exakt wie vorher: kein Login, kein Unterschied zum bisherigen lokalen Betrieb.

## 1d. Von unterwegs erreichbar über Tailscale (seit 2026-09-25)

**Inhaberentscheidung 2026-09-25:** Das Control Center soll von Arbeit, zu Hause und vom Handy aus
nutzbar sein – für jeden, der einen Zugang bekommt. Gewählter Weg: **Tailscale**, ein privates Netz
zwischen den eigenen Geräten.

**Warum nicht öffentlich.** Das Dashboard zeigt Kundennamen, Anschriften und Bestellungen. Eine
öffentliche Adresse (Cloudflare-Tunnel o. Ä.) hätte verlangt, die DNS-Verwaltung der Shop-Domain von Wix
zu Cloudflare umzuziehen – ein Eingriff an der Domain eines laufenden Shops für eine reine
Bequemlichkeit. Über Tailscale steht nichts im Internet: Wer nicht im Tailnet ist, findet die Adresse
nicht einmal.

**Zwei Schichten, die beide greifen müssen:**

1. **Tailscale** entscheidet, welches *Gerät* den Server überhaupt erreicht.
2. **Der Dashboard-Zugang** (Abschnitte 1c und 1e, Benutzer und Rollen) entscheidet, *wer* was sieht.

Ein Gerät im Tailnet ohne Zugang kommt nicht weiter als bis zur Anmeldeseite.

**Host-Prüfung.** `sameOrigin()` in `scripts/serve-dashboard.mjs` schützt gegen DNS-Rebinding und lässt
deshalb nur bekannte Adressen durch. Dazu gehören jetzt:

- `100.64.0.0/10` – der Bereich, aus dem Tailscale seinen Geräten Adressen gibt. Wer darin liegt, ist
  bereits im eigenen Tailnet; dieselbe Vertrauensstufe wie `192.168.x.x` im Laden.
- Namen aus **`TP_DASHBOARD_EXTRA_HOSTS`** (kommagetrennt) – gedacht für den MagicDNS-Namen, unter dem
  `tailscale serve` das Dashboard per HTTPS ausliefert, z. B. `macmini.tailXXXX.ts.net`.

Bewusst eine Liste ganzer Namen und **kein Muster wie `*.ts.net`**: ein Muster würde jedes fremde Tailnet
mit abdecken. Fehlt der Name, antwortet der Server mit 403 und nennt die Variable – statt des
irreführenden „Nur lokal erlaubt".

**Einrichtung auf dem Mac mini** (er ist der Rechner, auf dem die Daten liegen, und bleibt an):

```
brew install --cask tailscale-app     # einmalig, verlangt das Mac-Passwort
tailscale up                          # oeffnet eine Adresse zum Anmelden
tailscale status                      # zeigt den Namen des Rechners im Tailnet
```

Die CLI liegt bei der Standalone-App unter
`/Applications/Tailscale.app/Contents/MacOS/Tailscale` und steht nicht von selbst im PATH.

**HTTPS ist nicht automatisch dabei.** `tailscale serve --bg 8001` liefert das Dashboard unter
`https://<name>.ts.net` aus – aber nur, wenn im Tailscale-Adminbereich unter *Settings → Feature
previews* **HTTPS Certificates** eingeschaltet ist. Fehlt das, antwortet `tailscale cert` mit
`your Tailscale account does not support getting TLS certs`, und `tailscale serve` bleibt haengen,
statt einen Fehler zu zeigen. Ohne HTTPS laeuft der Zugriff ueber
`http://<name>.ts.net:8001` – die Verbindung ist durch Tailscale (WireGuard) trotzdem verschluesselt,
der Browser zeigt aber „Nicht sicher".

**Schluesselablauf abschalten.** Tailscale laesst den Geraeteschluessel nach 180 Tagen ablaufen; der Mac
mini faellt dann ohne Vorwarnung aus dem Tailnet und das Dashboard ist von unterwegs weg. Im
Adminbereich unter *Machines* beim Mac mini **Disable key expiry** setzen. Fuer einen Rechner, der die
Daten haelt, ist das keine Bequemlichkeit, sondern Betriebsvoraussetzung.

Danach den Namen in den Dienst eintragen (`~/Library/LaunchAgents/net.teppich-paradies.dashboard.plist`,
`EnvironmentVariables` → `TP_DASHBOARD_EXTRA_HOSTS`). **`launchctl kickstart -k` reicht dafuer nicht** –
es startet den Prozess neu, liest die geaenderte Datei aber nicht neu ein, sodass die Variable fehlt und
jeder Zugriff ueber den Namen mit 403 endet. Richtig ist ab- und wieder anmelden:

```
launchctl bootout   gui/$(id -u)/net.teppich-paradies.dashboard
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/net.teppich-paradies.dashboard.plist
```

Gegenprobe, ohne das Passwort zu kennen: eine Anmeldung mit absichtlich falschem Passwort ueber den
Namen muss `401 Name oder Passwort falsch` ergeben (die Herkunftspruefung ist passiert), ueber einen
fremden Namen `403 Nur lokal erlaubt`.

**Auf jedem weiteren Gerät:** Tailscale-App installieren, mit demselben Konto anmelden, fertig – das
Dashboard ist dann unter `https://<name>.ts.net` erreichbar, auch am Handy über „Zum Home-Bildschirm".

**Grenze.** Geht der Mac mini aus oder ist das Internet im Laden weg, ist das Dashboard weg – die Daten
liegen dort und nirgendwo sonst. Das ist gewollt (keine Kundendaten in fremder Hand), aber es heißt: der
Mac mini ist ab jetzt Betriebsmittel, nicht nur Arbeitsplatz. Was nach einem Neustart zu prüfen ist, wie
man aus dem Tagesarchiv wiederherstellt und wie es ohne den Mac mini weitergeht, steht in
`operations/README.md`, Abschnitt „Ausfall des Mac mini“.

**Wache (seit 2026-10-12).** Ist Tailscale am Mac mini gestoppt oder abgemeldet, merkt das im Laden
niemand. Der Server fragt deshalb mit der Shop-Wache (`GET /api/shopwache/status`, Feld `tailscale`)
`tailscale status --json` ab – nur lesend, höchstens einmal je Minute, nie `up`/`login`
(`operations/lib/tailscale.mjs`). Bei `Stopped` oder `NeedsLogin` erscheint beim Inhaber ein To-do in
der Website-Sicht von „Heute“, ein Hinweis oben auf der Shop-Wache und eine Zeile im Systemzustand
(Insights) – jeweils mit dem Handgriff („Tailscale-Symbol in der Menüleiste → Connect“). Läuft Tailscale
oder ist es nicht installiert, steht nirgends etwas. `TP_TAILSCALE_PRUEFEN=0` schaltet die Abfrage ab
(Tests, andere Rechner).

## 1. Leitentscheidung: Eine Wahrheit, nur noch lokaler Betrieb

**GitHub Issues bleiben die führende Aufgabenquelle.** Das Control Center legt kein zweites Aufgabensystem an.
Alles, was den Zustand einer Aufgabe beschreibt (Status, Priorität, Owner, Blocker, Freigabe, Frist,
Akzeptanzkriterien, nächster Schritt), lebt als Label, Assignee oder strukturiertes Body-Feld im Issue.

**Seit 2026-09-23 (Inhaberentscheidung) läuft das Control Center nur noch lokal.** Nur Inhaber, Admins
und Mitarbeiter mit Mac-Zugang und `gh auth` sehen Aufgabendaten; keine öffentliche Auslieferung mehr.
Der frühere „statische" Betrieb über GitHub Pages ist abgeschaltet (siehe Abschnitt 1b).

| Betriebsart | Wie | Datenstand | Aktionen |
|---|---|---|---|
| **lokal** (`npm run dashboard` auf dem Mac, `http://localhost:8001`) | Node-Server, `/api/*` | frisch aus `gh` + lokale KI-Laufdaten | validierte Statuswechsel, Kommentare, Freigaben über `gh` (Keychain-Auth) |
| ohne lokalen Server (z. B. `index.html` direkt geöffnet oder alter Pages-Link) | `GET /api/capabilities` liefert nichts (404) | keiner | keine Daten sichtbar; Hinweis „Nur lokal im Betrieb – `npm run dashboard`" |

Das Frontend erkennt die Betriebsart über `GET /api/capabilities` (404 → nicht lokal). Ohne lokalen Server
lädt die Oberfläche (`kern/daten.mjs`) bewusst kein `issues.json` und zeigt keine Aufgabendaten, auch wenn die Datei technisch
erreichbar wäre. Aktionen werden im lokalen Betrieb nie nur ausgeblendet: der Server prüft Übergänge
serverseitig (`lib/model.mjs` ist dieselbe Datei in Browser und Server).

## 1b. Öffentlichkeit abgeschaltet (2026-09-23)

GitHub Pages für dieses Repository sollte per API deaktiviert werden (`DELETE
/repos/kontakt755/teppich-paradies-shopify-ai/pages`); das schlägt mit dem verfügbaren
GitHub-Token fehl (404), weil das Konto keine Admin-Rechte auf dem Repo hat
(`permissions.admin: false`) – die Pages-API verlangt Admin-Rechte. **Das Abschalten von
GitHub Pages selbst (Settings → Pages → Source: „None") braucht daher weiterhin ein
Admin-Konto oder einen Admin-Token.** Bis dahin bleibt `https://kontakt755.github.io/teppich-paradies-shopify-ai/ai-dashboard/`
technisch erreichbar; als Kompensation zeigt `app.js` dort keine Aufgabendaten mehr (siehe oben) –
das entfernt die Sichtbarkeit, nicht die URL.

Seit 2026-09-30 gibt es `dashboard-data.yml` nicht mehr: `issues.json` und `bodenwissen.json` sind
nicht mehr im Git und entstehen nur noch lokal (`npm run dashboard` baut beide beim Start,
„Jetzt synchronisieren" erneut; der SessionStart-Hook frischt `issues.json` im Hauptcheckout höchstens
stündlich im Hintergrund auf). Damit liegen auch unter der Pages-URL keine Aufgabendaten mehr.

## 1e. Mitarbeiterzugänge (seit 2026-09-24)

Statt eines einzigen gemeinsamen Passworts kann das Control Center Mitarbeiterzugänge führen:
Name/Kürzel + eigenes Passwort je Person, ausschließlich lokal unter
`$TP_PRIVAT_DIR/benutzer.json` (nie im Repository, `chmod 600`, Passwörter als scrypt-Hash).

**Pflege:**

```
npm run benutzer -- anlegen        # fragt Name, Kürzel, Rolle, Passwort (verdeckt)
npm run benutzer -- passwort <kuerzel>
npm run benutzer -- deaktivieren <kuerzel>
npm run benutzer -- liste
```

Rollen: `inhaber` (alles, inkl. Benutzerliste im UI unter „Aktivität"), `mitarbeiter` (Auftragsfluss,
Aufgabenstatus, Aktualisierung anstoßen), `lesen` (nur Ansicht – **serverseitig** durchgesetzt in
`scripts/serve-dashboard.mjs`, nicht nur im Frontend ausgeblendet). Die Oberfläche fragt nur ab, was die
Rolle darf: `/api/agent-runs` nur beim Inhaber, und „lesen“ sieht keine Knöpfe, die der Server ablehnen
würde (Fälle abhaken, „Jetzt aktualisieren“, Auftragsfluss). Geprüft wird das mit
`npm run dashboard:pruefen -- --rollen` (Wegwerf-Zugänge nur in der Datenkopie, jede 403-Antwort ist ein
Fehler).

### Zugänge einrichten (für den Inhaber)

Einmal am Mac mini, in einem Terminal im Repository (die Datei landet unter
`~/teppich-paradies-analyse/benutzer.json`, nie im Repository):

1. **Zuerst den eigenen Zugang:** `npm run benutzer -- anlegen` – Name, Kürzel, Rolle `inhaber`,
   Passwort (verdeckt, zweimal).
2. **Dann je Mitarbeiter einen:** derselbe Befehl, Rolle `mitarbeiter` (wer nur schauen soll: `lesen`).
3. **Zuletzt den Laden:** ein gemeinsamer Zugang für den Ladenrechner, z. B. Kürzel `laden`, Rolle
   `mitarbeiter`. Der Ladenrechner bleibt angemeldet („angemeldet bleiben“ ist dort Standard).

Ab dem ersten angelegten Zugang verlangt das Control Center **immer** Name und Passwort – auch am Mac
selbst. Deshalb zuerst den eigenen. Das bisherige Einzelpasswort bleibt als Notzugang des Inhabers
gültig. Pflege danach: `npm run benutzer -- liste | passwort <kürzel> | deaktivieren <kürzel>`; jeder kann
sein eigenes Passwort im Control Center unter „Passwort ändern“ setzen.

**Notzugang:** Solange keine `benutzer.json` existiert, bleibt das bisherige Einzelpasswort
(`TP_DASHBOARD_PASSWORT` / `dashboard-passwort.txt`) der einzige Zugang – kein Bruch im laufenden
Betrieb. Existiert eine `benutzer.json`, bleibt das Einzelpasswort zusätzlich als Notzugang für den
Inhaber gültig (Rolle `inhaber`), damit sich niemand aussperren kann.

**Wer hat was gemacht:** `operations/lib/auftragsstatus.mjs` (`aktualisiertVon`) und die
GitHub-Kommentare der Aufgabenaktionen tragen jetzt den angemeldeten Anzeigenamen statt des
Mac-Kontos. Ein schlankes lokales Protokoll (`$TP_PRIVAT_DIR/protokoll.jsonl`, nie im Repository)
zeigt die letzten 50 Aktionen unter „Aktivität" im Control Center.

## 2. Statusmodell und Mapping

Ziel-Workflow: `Eingang → Triage → Geplant → Bereit → In Arbeit → Review → Erledigt`,
daneben `Blockiert`, `Warten auf Freigabe`, `Abgebrochen`, `Beobachten`.

| Control-Center-Status | GitHub-Label | Bedeutung | Bemerkung |
|---|---|---|---|
| Eingang | `status:eingang` oder kein status-Label | neu, unbewertet | bestehend |
| Triage | `status:triage` | wird bewertet; fehlende Angaben (Owner, Priorität, nächster Schritt) | **neu** – Issues mit Pflichtlücken werden zusätzlich als Triage-Arbeit markiert, unabhängig vom Label |
| Geplant | `status:geplant` | priorisiert, aber nicht startbar | bestehend |
| Bereit | `status:bereit` | startbar, Owner + nächster Schritt vorhanden | **neu** |
| In Arbeit | `status:in-arbeit` | jemand arbeitet | bestehend |
| In Arbeit (Korrektur) | `status:korrektur` | Review-Findings werden behoben | bestehend; im Kanban Spalte „In Arbeit" mit Badge „Korrektur", Bedeutung geht nicht verloren |
| Review | `status:review` | Ergebnis liegt vor, Prüfung läuft | bestehend, `reviewer:*` sagt wer |
| Warten auf Freigabe | `status:freigabe` | Entscheidung eines Menschen nötig | **neu**; Übergang: bisher `status:blockiert` + `reviewer:mensch` |
| Blockiert | `status:blockiert` | externe Abhängigkeit, mit Pflichtgrund | bestehend; Grund aus Body `## Blocker` bzw. `## Status … Warte auf …` |
| Beobachten | `status:beobachten` | keine Aktion, wird beobachtet | **neu**, optional |
| Erledigt | `status:fertig` oder Issue geschlossen ohne `abgebrochen` | fertig | bestehend |
| Abgebrochen | `status:abgebrochen` + geschlossen | bewusst nicht gemacht, mit Begründung | **neu** |

Solange die neuen Labels nicht angelegt sind, funktioniert das Mapping mit den vorhandenen Labels;
`status:blockiert` + `reviewer:mensch` wird bis dahin als „Warten auf Freigabe" interpretiert (dokumentierte Übergangsregel,
in `lib/model.mjs` als `LEGACY_APPROVAL_RULE` markiert).

Erlaubte Übergänge und Pflichtangaben stehen in `lib/model.mjs` (`TRANSITIONS`, `requirementsFor`).
Beispiele: nach *In Arbeit* nur mit Owner; nach *Review* nur mit Ergebnis (Kommentar); nach *Erledigt*
nur mit abgehakten Akzeptanzkriterien oder ausdrücklicher Bestätigung; nach *Blockiert* nur mit Grund.

## 3. Datenmodell (Felder und führende Quelle)

| Entität / Feld | Führende Quelle | Ablage |
|---|---|---|
| Task: id, title, state, labels, created/updated/closed | GitHub Issue | Issue |
| Task.status | Label `status:*` | Issue |
| Task.priority | Label `priority:*` (P0 kritisch, P1 hoch, P2 normal, P3 niedrig) | Issue |
| Task.area / type | Label `area:*` / `type:*` | Issue |
| Task.owner (fachlich verantwortlich) | **Assignee** | Issue |
| Task.executor (Mensch oder KI) | Body `## Worker` / `## Ausführender`; Fallback: `🤖`-Präfix = KI | Issue-Body |
| Task.nextStep | Body `## Nächster Schritt` | Issue-Body |
| Task.dueDate | Body `## Frist` / `Fällig:` (ISO oder `TT.MM.JJJJ`) | Issue-Body |
| Task.acceptance | Body `## Akzeptanzkriterien` (Checkboxen → done/total) | Issue-Body |
| Task.goal | Body `## Ziel` | Issue-Body |
| Task.dependencies | Body `## Abhängigkeiten` (#Nummern, SHP-IDs) | Issue-Body |
| Blocker: reason, since, party, action | Body `## Blocker` oder `## Status` mit „Warte auf …"; `since` = letzter Label-Wechsel (Events, nur lokal) sonst `updated_at` | Issue-Body |
| Decision: question, options, recommendation, decider, deadline, outcome | Issue mit Template „Entscheidung" (`type:entscheidung`), Ergebnis als Kommentar + Label-Wechsel | Issue |
| AgentRun | Steuerzentrale (`~/Library/…/TP AI Dashboard/dashboard-state.json`) und `.router/ai-usage.jsonl` | **lokal**, read-only im Control Center; Verknüpfung über Issue-Nummer im Run |
| Activity | GitHub Issue-Events + Kommentare (lokal per `gh`), im statischen Modus nur `updated_at` | GitHub |
| IntegrationConnection | `issues.json.sync` (Quelle, Zeitpunkt, Fehler, Anzahl) + lokal `/api/capabilities` | generiert |
| Metric | **noch keine.** Später ausschließlich lokal (öffentliches Repo) | – |

Regeln:

- Stabile externe ID = Issue-Nummer. Kein eigener Task-Store, also keine Sync-Konflikte.
- Der Body-Parser ist tolerant (deutsche Überschriften mit/ohne Umlaut, `:`-Varianten) und wird getestet.
- Fehlende Pflichtfelder werden **nicht** stillschweigend gefüllt, sondern als Triage-Lücke angezeigt.
- Konflikt (z. B. zwei `status:`-Labels) wird angezeigt, nicht aufgelöst.

## 4. Priorisierung „Braucht jetzt Aufmerksamkeit"

Deterministische Punktzahl in `lib/model.mjs` (`attentionScore`), Gründe werden als Text mitgeliefert:

- P0 +50, P1 +30, P2 +10
- Warten auf Freigabe +40 · Blockiert +30 (+1 je Tag Alter, max +15)
- Überfällig +35, heute fällig +25, in 3 Tagen +10
- Eskalation (Label `eskalation` oder Body-Marker) +40
- Andere Aufgaben nennen diese in `## Abhängigkeiten` +8 je abhängiger Aufgabe
- In Arbeit ohne Update seit 7 Tagen +15
- Triage-Lücke (kein Owner bei aktiver Arbeit) +5

Höchstens fünf Einträge; jeder Eintrag zeigt die Gründe.

## 5. Rollen und Rechte (Stand 2026-10-12)

| Rolle | Wer | Was | Wie durchgesetzt |
|---|---|---|---|
| `inhaber` | Inhaber, Notzugang (Einzelpasswort) | alles, auch Entwicklung, Freigaben, Umsatzzahlen, Lexware-Angebote, Zugänge | `NUR_INHABER` in `scripts/serve-dashboard.mjs`; GitHub-Aktionen laufen unter dem `gh`-Konto des Macs |
| `mitarbeiter` | Laden, Einkauf, Monteure | Kundengeschäft, Einkauf, Aufgaben, Sonderposten | Schreibpfade in der `write`-Liste; Inhaber-Ansichten (`ANSICHT_ROLLEN`) nicht erreichbar |
| `lesen` | wer nur schauen soll | nur Ansicht; „Fehler melden“ darf jeder | jeder Schreibpfad 403; Knöpfe ausgeblendet (`istNurLesend`, `data-nicht-lesen`) |

Zugänge und Anmeldung: Abschnitt 1e. Ohne Zugang und ohne Passwort (nur am Mac, `127.0.0.1`) gilt der
Standardbetrieb wie ein Inhaber.

**Gemeinsamer Zugang am Laden-PC (seit 2026-12-23, Paket CC-ROLLEN-BAU).** „Vorbereitet – nur noch prüfen“ erscheint
auf „Heute“ und „Laden“ für alle außer „lesen“ mit den Arten des Ladens (`/api/freigaben/liste?fuer=laden`,
`quellenFuerAnsicht` in `operations/lib/freigabe-liste.mjs`). Technik-Freigaben (GitHub) stehen in der Sicht „Technik“.
Startseite je Rechner: Haken auf „Laden“ (`localStorage` `tp-startseite`, `kern/router.mjs`).
Kennwort eines eigenen Zugangs vergessen: `npm run benutzer -- passwort <kürzel>`.

Externe Schreibaktionen zu Shopify/Google finden **nicht** im Control Center statt (weiterhin nur über
den Workflow mit Gates). Das Control Center schreibt ausschließlich Labels, Assignees und Kommentare nach GitHub.
**Einzige Ausnahme seit 2026-10-08:** „Im Laden verkauft“ in der Ansicht Sonderposten setzt den Bestand
genau eines Sonderpostens von 1 auf 0 und schreibt dessen `sonderposten.verkauft_*`-Felder (Abschnitt 13).
Seit 2026-10-12 zieht derselbe Knopf bei einer Restrolle die verkaufte Länge × Rollenbreite (ganze m²)
vom Bestand ab (Abschnitt 13, „Restrollen“). **Seit 2026-10-13** bucht „An Kunden raus“ die Sendung der
betroffenen Positionen in Shopify, und Shopify schickt die Versandmail (Abschnitt 17). Beide Schreibwege
stehen auf der `write`-Liste: Rolle „lesen“ bekommt 403.

## 6. Migrationsstrategie (keine destruktiven Schritte)

1. `issues.json` bekommt `schema: 2` und neue Felder; alte Felder bleiben, der alte Client würde weiter laufen.
2. Body-Konventionen werden über Issue-Templates (`.github/ISSUE_TEMPLATE/`) vorgegeben, bestehende Issues
   werden **nicht** automatisch umgeschrieben; Lücken erscheinen als Triage.
3. Neue Labels werden per `setup-dashboard.sh` angelegt (Freigabe nötig, siehe Bestandsaufnahme).
   Bis dahin gilt die Übergangsregel für Freigaben.
4. Das Frontend wird ersetzt; das alte `index.html` bleibt bis zum Merge in der Git-Historie erreichbar.

## 7. Nicht-Ziele (Stand 2026-10-12)

Ursprünglich (2026-09-08) standen hier auch „kein Shopify-Lesen“ und „keine Mehrbenutzer-Anmeldung“. Beides
ist überholt: Shopify-Daten kommen als lokaler Export bzw. live (Abschnitte 8–10, 13), Zugänge mit Rollen
gibt es seit 2026-09-24 (1e). Weiterhin **kein** Ziel:

- Google Ads und GA4 im Control Center (erst nach einer Sichtbarkeitsentscheidung; Systemzustand nennt das).
- Schreiben nach Shopify außer dem Ladenverkauf von Sonderposten (Abschnitt 13), der Versandbuchung bei
  „An Kunden raus“ (Abschnitt 17) und bei „Erledigt“ samt Abgleich (Abschnitt 24) – Preise, Produkte und
  Bestellungen bleiben im Shopify-Admin bzw. im Workflow mit Gates. Storniert oder zurückgenommen wird in
  Shopify nie automatisch.
- KI-Automatik mit Schreibzugriff.
- Ein zweiter Aufgabenspeicher neben GitHub Issues (Abschnitt 1); Betriebsdaten liegen nur lokal unter
  `$TP_PRIVAT_DIR`.

## 8. Bereich „Einkauf" (seit 2026-09-22)

Eigener Tab, getrennt vom Aufgabenmodell oben, weil die Daten aus einer anderen Quelle kommen und nie
öffentlich werden dürfen: private Dateien unter `$TP_PRIVAT_DIR` (Standard `~/teppich-paradies-analyse`),
nie `issues.json`, nie GitHub. Drei Unteransichten in `docs/ai-dashboard/ansichten/einkauf.mjs` und
`ansichten/einkauf/` (`viewEinkauf*`):

| Unteransicht | Quelle | Aufbereitung |
|---|---|---|
| Bestellübersicht | `bestelluebersicht/orders.json` | `operations/lib/bestelluebersicht.mjs` (`aufbereiten()`) – dieselbe Logik wie die eigenständige HTML-Ausgabe dort |
| Produktdaten-Status | `einkauf-dryrun/plan.json` | serverseitig zusammengefasst je Produktgruppe, offene Liste paginiert (Datei kann mehrere tausend Varianten haben) |
| Klärung | `einkauf-klaerung/klaerung.json` + `offen.json` | optional, noch nicht befüllt |

Endpunkte: `/api/einkauf/bestellungen`, `/api/einkauf/produktstatus` (Query `page`, `pageSize`, `q`, `gruppe`),
`/api/einkauf/klaerung`, `/api/einkauf/kennzahlen` – alle GET-only, nur im lokalen Server
(`scripts/serve-dashboard.mjs`), nicht auf GitHub Pages. Fehlende private Dateien liefern
`{verfuegbar: false, hinweis}` statt eines Fehlers. Im statischen Modus (`capabilities.mode !== 'local'`)
fragt das Frontend diese Endpunkte gar nicht erst ab und zeigt nur den Hinweis „Nur lokal im Betrieb
verfügbar".

**Lieferanten (seit 2026-10-01):** `/api/einkauf/lieferanten`, `/api/einkauf/lieferant?id=` und
`/api/einkauf/bestellmail` (GET, alle Rollen) liefern Stammdaten, offene Positionen je Stufe und die
fertige Bestellung als Text + `mailto:`-Link (`operations/lib/lieferanten.mjs`). Stammdaten liegen privat
unter `$TP_PRIVAT_DIR/lieferanten/stammdaten.json`; versendet wird nichts. Felder und Beispielantworten:
`operations/README.md`, Abschnitt „Lieferanten".

**Wo der Einkauf endet (seit 2026-10-12):** bei „bei uns eingetroffen“. Die Filter heißen „Noch zu
bestellen · Bestellt · Bei uns eingetroffen · Erledigt“; eine Position auf „An Kunden raus“ zählt im Einkauf
als erledigt (`stufeVon()` in `lib/einkauf-lieferanten.mjs`, `afFilterGruppe()` in
`ansichten/einkauf/auftragsfluss.mjs`). Vorher stand sie unter „Unterwegs“ – 27 Muster, die längst beim
Kunden lagen, zählten als offene Einkäufe. Was danach kommt (nachfassen, abschließen), führt die Zeitleiste
beim Kunden. Alte Links `#/einkauf?af=unterwegs` landen im neuen Schritt. Der Nachhak-Hinweis einer
Lieferantenkarte zählt Aufträge und Positionen getrennt („5 Aufträge warten (15 Positionen)“). Der Server
(`/api/einkauf/lieferanten`, `filterGruppe()`) zählt weiter nach dem alten Schnitt; die Oberfläche nutzt
dafür nur die Stammdaten.

**Auftragsfluss rückgängig (seit 2026-09-24):** `POST /api/einkauf/auftragsstatus` mit
`{orderId, lineItemId, aktion: "wiederOeffnen", notiz?}` öffnet eine erledigte Position wieder
(`oeffneWieder()` in `operations/lib/auftragsstatus.mjs`). Sie fällt auf den letzten belegten Schritt
vor „Erledigt" zurück (ohne solchen: kein Status = noch nicht bestellt). Die Abschlussfelder
(`erledigtAm/Von/Notiz`) wandern mit Zeit, Person und Notiz in `verlauf` (höchstens 20 Einträge);
`wiederGeoeffnetAm/Von` stehen am Datensatz, der Audit-Log erhält `auftragsstatus-wieder-geoeffnet`.
Wartezeiten im Einkauf rechnet das Frontend aus `bestelltAm`/`geliefertAm` (7 Tage gelb, 14 rot;
eine Schwelle für alle Ansichten, Abschnitt 33).

### Einkauf „Je Auftrag“: Arbeitsliste (seit 2026-10-20, #1522)

`lib/auftrags-ablauf.mjs` ordnet jeden offenen Auftrag ein (`einordnung`): **jetzt** (bestellen,
ungeklaert, Ware da ohne „Kunde informiert“, Muster da, Verzug), **unterwegs** und **beiKunde**
(beide eingeklappt). Verzug = Status „bestellt“ seit mindestens 7 Kalendertagen (gelb, ab 14 rot),
bei bestaetigtem Liefertermin erst nach dem Termin (`verzugAmpel()`, Schwelle aus `lib/ampel.mjs`,
bis 06.11.2026 waren es 10 Werktage); dieselbe Regel nutzt das To-do „Nachfragen“ in
`lib/todos.mjs`. Gesperrte Muster zählen nicht als Verzug, die Karte sagt „Muster nicht lieferbar“. „Kunde informiert“ ist ein Ereignis `kunde_informiert` im Auftragsverlauf
(`POST /api/einkauf/auftragsstatus`, aktion `schritt`, nur Warenauftraege, Rolle „lesen“ 403);
`/api/einkauf/bestellungen` liefert es als `kundeInformiert[orderId]`. „Heute“ zaehlt mit
`einkaufZahlen` dieselbe Menge und verlinkt `#/einkauf?ab=bestellen|informieren|verzug`.
Liefer-/Montagetermine der Auftrags-App sind nicht angebunden (kein lesbarer Export mit Bestellnummer).

**Teillieferung und vollständige Muster (seit 2026-11-06, #1996).** `auftragsAblauf()` liefert `eingang`
(`ware`/`muster` je `{ da, gesamt, alle, fehlt }`): erwartet wird Ware mit Lieferweg „über uns“ oder „über
Kettler“ (nicht Hersteller → Kunde/Baustelle, nicht aus Lager, keine Eigenleistung) und jedes nicht
gesperrte Muster; Muster aus eigenem Bestand gelten als da. Schritt 3 bleibt aktiv („Unterwegs · x von y
da“, reine Muster „Muster da · x von y“), bis alles da ist; erst dann wird Schritt 4 aktiv. `einordnung()`
setzt „informieren“ nur, wenn alle erwartete Ware da ist, sonst `teillieferung` (Satz aus
`teilstandText()`, ruhig, ohne Kundennachricht); das schon eingetroffene Teil „über uns“ steht dann unter
„von uns abschicken“ wie auf Heute. „muster_da“ nur, wenn alle offenen, nicht gesperrten Muster da sind und
– sobald der Packstand (`/api/kunden/muster-packen`) geladen ist – der Umschlag packbereit ist (Option
`umschlag`); ein gesperrtes Muster ist eigener Grund „gesperrt“ (rot, nie eingeklappt). Angefangene
Umschläge stehen unter „Unterwegs“, nie unter „Beim Kunden“. Die Kopfzeile zählt jeden Auftrag einmal nach
`hauptGrund()` (`GRUND_REIHENFOLGE`). Filter `art=ware|muster|alle`: Vorgabe „Ware“, solange ein
Warenauftrag zu tun ist; dort stehen reine Musteraufträge, die nur noch verschickt werden, als eine Zeile
mit der Zahl „Packbereit“ der Packstation.

**Derselbe Stand in Bestellungen und auf Heute (seit 2026-11-06, #1996).** `zeilenAblauf(z)` rechnet
`auftragsAblauf()` und `einordnung()` aus einer Zeile von `/api/kunden/bestellungen`: die Positionen der
Zeile bilden je Lieferant die Gruppen wie `gruppieren()` der Bestellübersicht, der Stand je Position kommt
aus `z.positionsstatus`. `warenArbeitsstand()` (`lib/shop-bestellarbeit.mjs`) gibt daraus `teilstand` (Satz
aus `teilstandText()`) und `ampel` (`warenAmpel()`: nur rot – Ware ungeklärt, Termin vorbei, ab 14 Tagen
beim Lieferanten; dieselben Gründe wie `auftragsAmpel()` ohne Muster) zurück. Wartet die Ware nur auf den
Lieferanten, heißt der nächste Schritt der Teilstand, mit Termin „Ware kommt bis …“, sonst „wartet auf
Lieferant · seit n Tagen“ (`tageBeimLieferanten()`, Kalendertage wie die Ampel). Kunden › Bestellungen
zeigt die rote Ampel als Plakette neben dem Stand; die Stand-Farbe selbst ist nur gelb (noch nicht
bestellt) oder ruhig. Die Namen für den Teilstand kommen aus `/api/einkauf/lieferanten` (Bestellungen:
`einkauf.lieferanten`, Heute: `heuteDaten.lieferanten`), wie in „Je Auftrag“. Abgleich in der Datenkopie
am 06.11.: 113 von 113 Aufträgen gleich.

**Gesperrte Muster beim Bestellen (seit 2026-11-06, #1996).** Ein Muster aus `gesperrteMuster`
(`/api/einkauf/bestellungen`, noch nicht bei uns) wird nie bestellt: `startBestellarbeit()` (Heute) zählt es
weder in `gesamt` noch in `blockiert`/`nichtZugeordnet` und gibt nur `gesperrt` als Zahl zurück; Je Auftrag
führt es nicht unter „ungeklärt“; die Kachel „Muster zu bestellen“ zählt es nicht; in den Tabellen steht es mit
„× Gesperrt“ ohne Bestellknopf, außerhalb von Sammelaktion und Kopierliste. „Zuerst klären“ nimmt es aus dem
Grund „ohne Großhändler-ID“ (`ohneGesperrteKlaerung()` in `lib/einkauf-uebersicht.mjs`); dafür liefert die
Bestellübersicht je Auftrag `ohneIdPositionen` und `ampelOhneIdGrund` (Ampel der übrigen Gründe). Eine leere
oder unlesbare Sperrliste filtert nichts.

**Lieferant nicht zugeordnet (seit 2026-12-24).** Offene Ware mit Artikelnummer, aber ohne Lieferant macht die Ampel rot
(`lieferantFehlt` an der Position, `ohneLieferantPositionen` und `ampelOhneLieferantGrund` am Auftrag). Der Grund gilt nur
vor dem Bestellen: `lieferantNochOffen()` in `lib/einkauf-uebersicht.mjs` nimmt schon bestellte oder eingetroffene
Positionen, gesperrte Muster, eigenen Bestand und Lagerware heraus. Restposten, Bestandsabgang und Route `NO_PROCUREMENT`
markiert die Bestellübersicht gar nicht erst. Restposten-Ware (seit 2026-12-30) erkennt sie an Produktart oder Tag „sonderposten“ oder an
der Artikelnummer (`RESTPOSTEN_SKU` in `lib/musterweg.mjs`; der Export liefert bei Ware keine Tags), setzt `restposten`
an der Position und fragt dort weder nach Artikelnummer noch nach Einkaufsmenge. `lieferwegVon()` führt sie wie Lagerware
(„aus Lager“): zuschneiden statt bestellen. Ist er der einzige rote Grund, laufen die übrigen Positionen der Bestellung
in den To-dos weiter (`laeuftWeiter` am To-do): eine laufende Anfrage steht zusätzlich da, und der Block „Musterautomatik“
lässt nur die Muster weg, denen selbst der Lieferant fehlt. Dasselbe gilt seit 2026-12-31 für „ohne Großhändler-ID“
(Issue #3623): eine fehlende Artikelnummer hält nur ihre eigene, noch nicht bestellte Position an; ein anderer roter
Grund (Maßprüfung, Beratung ohne Telefonnummer) hält weiter die ganze Bestellung an. Fehlt im Export die Lieferantenliste (Abfrage gescheitert), gilt ein gesetzter Verweis nicht als
fehlend.

### Lieferweg und Lagerware (seit 2026-11-06, #1995)

Wer die Ware zum Kunden bringt, ist eine reine Regel in `lib/lieferweg.mjs` (Browser und Server):
Vermerk beim Bestellen (`eintrag.ueber`: kunde, kettler, laden, lager) > Lagerware > Stammroute
(`einkauf.route`); Muster und Eigenleistungen haben keinen Weg. Ein Vermerk zaehlt nur, solange die
Position einen Schritt hat; die Regeldatei nur, solange die Ware nicht geliefert ist (was ohne Vermerk
`lager` schon geliefert ist, kam ueber den Lieferanten). Die Stammroute `OWN_STOCK` ist kein Weg „aus
Lager“ - `routeFor` bestellt sie beim Lieferanten. `istLagerware()` heisst genau „Weg aus Lager“, damit
keine Position zugleich bestellt und Lagerware ist. Vor dem Bestellen (kein Schritt) geht der Stammroute
der **Wegvorschlag** vor (seit 2026-11-12): `wegVorschlag()` in `operations/lib/lieferanten.mjs` rechnet je
Position den Weg, den die Bestellmail ohne Wahl im Dialog nimmt (Standard direkt an den Kunden,
`ware.lieferung` des Lieferanten, Kettler-Regel), der Server setzt ihn als `position.wegVorschlag`. Er ist
nur Anzeige und Ablauf: Schreibpruefungen im Server rufen `lieferwegVon(…, { vorschlag: false })`. Lagerware sind Artikel, die wir aus
eigener Rolle zuschneiden, obwohl sie in Shopify als Ware eines Lieferanten gefuehrt werden. Welche das
sind, steht nur in der privaten Regeldatei `$TP_PRIVAT_DIR/lieferanten/lagerware.json`
(`{ "regeln": [{ "skuPraefix", "hinweis" }] }`, nie im Git); `operations/lib/lagerware.mjs` markiert die
Positionen im Bestellmodell (`lagerware`, `lagerHinweis`). Fehlt die Datei, gibt es keine Lagerware; ist sie
beschaedigt, steht `lagerwareFehler` am Modell, Heute meldet es rot, und Ware-Bestellmail sowie „bestellt“
antworten 409 - still leer hiesse, Lagerware landete wieder beim Lieferanten. Lagerware steht in keiner
Bestellmail (`ohneBestellung`), „bestellt“ antwortet 409, der Sammelknopf ueberspringt sie, und es gibt
weder „Nachhaken“ noch „kein Beleg“. Zugeschnitten und Gepackt speichert `setzeSelbstversand()` in
`auftragsstatus.json` (`selbstversand.zugeschnitten|gepackt = { am, von }`; Zugeschnitten setzt „bei uns“
mit Vermerk `lager`), ueber `POST /api/einkauf/auftragsstatus` mit `aktion: 'selbstversand'` (Rolle „lesen“
403, Muster und Direktware 409). Zugeschnitten merkt den Vermerk davor (`ueberVorher`), Rückgängig stellt
ihn wieder her; „Zurück auf offen…“ nimmt beides und den Vermerk `lager` in den Verlauf mit - sonst
bliebe die Position ohne Regel fuer immer Lagerware. Der Sammelschritt „Ware ist angekommen“ setzt nur
Ware vom Lieferanten (Lagerware geht ueber Zugeschnitten, Direktware ueber „Ist beim Kunden…“; bleibt
nichts anderes, 409 mit diesem Hinweis). Verschickt wird ueber den vorhandenen Versand-Dialog (Schritt
„raus“, Buchung in Shopify); im gemischten Auftrag kreuzt er die Direktware nicht vorab an
(`lib/versand.mjs vorauswahl`). Die Shop-Uebersicht zeigt den Block „Von uns abschicken“
(`ansichten/heute/selbst-abschicken.mjs`, Frist ab Zuschnitt bzw. Eingang, „Gepackt“ setzt sie nicht
zurueck); aus dem To-do „Ware ist da – rausgeben“ nimmt sie nur die Positionen heraus, die der Block zeigt
(`lib/todos.mjs rausgebenOhne`). Die Zeitleiste (`auftragsverlauf.mjs`) zaehlt bei gemischten und
teilweise gelieferten Auftraegen jeden Schritt nur fuer die Positionen, die ihn gehen; „Geliefert an uns“
zaehlt nur Ware vom Lieferanten.

### Noch zu schneiden und Versandweg der Unterlage (seit 2026-11-13, #2208)

Eigene Ansicht `#/zuschnitt` (`ansichten/zuschnitt.mjs`), erster Punkt der Seitenleiste mit Zaehler, fuer
jede Rolle sichtbar. Sie zeigt Unterlagen als Rollenware aus bezahlten, offenen Bestellungen in drei Gruppen
(`lib/zuschnitt.mjs zuschnittStand`): „Jetzt schneiden“ (`selbstStand` = zuschneiden), „Geschnitten – noch
nicht verschickt“ (packen/versand) und „Nicht schneiden“. Welche Artikel dazugehoeren, steht weiter nur in
`lieferanten/lagerware.json`: `regeln` = Rolle liegt im Laden (Lagerware wie bisher), die neue, optionale
Liste `ohneRolle` = keine Rolle im Laden. `ohneRolle` ist keine Lagerware (Bestellmail und „bestellt“
bleiben moeglich), setzt `position.ohneRolle` und gewinnt gegen `regeln`, damit eine einzelne Breite aus
einer Regel herausfaellt. Ist eine Rolle leer oder neu da, wird der Eintrag zwischen den Listen verschoben.

Der Versandweg (`versandweg()`, dieselbe Funktion fuer die Seite, „Von uns abschicken“ und die Zeilen der
Ansicht Laden) liest die uebrige Ware derselben Bestellung: geht sie belegt durch unsere Haende (Vermerk
„an uns“/„Kettler“, schon eingetroffen, oder bestellt mit Kettelservice in der Bestellung), heisst es
„Zusammen mit …“; geht sie belegt direkt, „Allein als Päckchen“. Ein Vorschlag vor dem Bestellen und eine
Bestellung ohne Vermerk sind kein Beleg – dann steht „Versandweg noch offen“ statt einer Vermutung (am
12.11. lag ein geschnittenes Vlies im Lager, weil der Teppich direkt vom Hersteller kam). Dasselbe gilt
fuer den eigenen Weg der Unterlage: ohne Rolle im Laden und ohne Vermerk heisst es „Noch nicht bestellt“
bzw. „Weg nicht vermerkt“, nie „Allein als Päckchen“.

Abhaken auf der Seite: „Zugeschnitten“/„Gepackt“/„Verschickt…“ wie bisher, dazu „Bestellt – Hersteller
schickt direkt“ und „Bestellt – kommt zu uns“ (`bestellwegKnoepfe`, `vermerkeBestellweg` in
`einkauf/auftragsfluss.mjs`). Sie nutzen `aktion: 'direktversand'` von `POST /api/einkauf/auftragsstatus`,
das seit 2026-11-13 ausser Mustern auch Unterlagen aus der Liste annimmt (`ueber: 'kunde'|'laden'`;
andere Ware 400, „kommt zu uns“ bei Rolle im Laden 409). `vermerkeDirektversand` traegt dabei eine
Position ohne Schritt als bestellt ein (`auchOffen`) und laesst ein vorhandenes Bestelldatum stehen.
Das ist die einzige Stelle, an der Lagerware „bestellt“ werden darf – bewusst je Position, mit Vermerk
„direkt“, danach gilt der Weg „Hersteller → Kunde“ und „Zugeschnitten“ ist gesperrt.

### Warnung vor dem Bestellen (seit 2026-11-05)

Der Bestellmail-Dialog zeigt je Kommission eine Schätzung, bevor beim Lieferanten bestellt wird
(`operations/lib/bestellwarnung.mjs`, Anzeige `kostenWarnung()` in `ansichten/einkauf/lieferanten.mjs`):
Rohertrag niedrig oder negativ mit Rechnung, bestellte gegen verkaufte Menge (auch das Risiko volle
Rollenbreite), Teillieferung mit erneutem Frachtzuschlag. Nur ein Hinweis: nichts wird gesperrt oder
bestellt, kein Preis geändert. Der Normalfall zeigt nichts; fehlt nur der Einkaufspreis, steht eine
leise Zeile „Rohertrag unbekannt“.

- **Quellen zur Laufzeit, kein eigenes Lager:** EK aus `ek-liste/ableitung-<datum>/ek-varianten.json`
  (die neueste; Zeilen mit `sicherheit: offen` zählen nicht), Lieferkosten aus `kosten` je Lieferant und
  `absender.kettelservice.kosten` in `lieferanten/stammdaten.json`, GLS/GEL über `berechneVersand()`.
  Felder: `operations/lib/lieferanten.beispiel.json`. Abgelaufene Dieselwerte werden mit dem letzten
  Stand gerechnet und im Hinweis genannt.
- **Sichtbarkeit:** Die Warnung hängt nur an `aktion: bestellVorbereitung` (Rolle „lesen“: 403), nicht am
  GET `/api/einkauf/bestellmail`. Einkaufspreis, Rohertrag und Rechnung bekommt nur die Rolle „inhaber“
  (auch der Notzugang), weil der Inhaber über Mitarbeiter nicht entschieden hat. Jede andere Rolle bekommt
  serverseitig `warnungFuerMitarbeiter()`: eine Liste erlaubter Felder, Kopf „vor dem Bestellen mit Ahmet klären“,
  Menge und Teillieferung ohne Betrag. Die Sätze selbst gehen nicht über
  `pruefeStammdaten()` und erscheinen in keiner anderen Antwort.
- **Rechenregeln:** Bestandsabgänge von Bundles (`masspruefung.status: bestand`) zählen im Netto, nicht im Einkauf und Weg. Volle Rollenbreite: kürzeste Länge, bei der die andere Seite quer in die Rolle passt. Paket, Fracht und Mindermenge gelten je Lieferant, Ziel und Bestelltag.
- **Maßformen:** Das Fertigmaß wird wie in der Bestellmail gelesen (`kettelZuschnitt`). Ø 200 cm und oval rechnen als umschließendes Rechteck, so verkauft und schneidet der Shop.
- **Lieferweg:** Schon bestellte Ware ging den vermerkten Weg (`ueber`), sonst gilt die Bestellmail, dann der Vermerk, dann die Regel. Der Teillieferungs-Hinweis zählt alle Bestelltage des Lieferanten, auch an ein anderes Ziel.
- **Mindestmenge:** Der Hinweis steht bei jeder Bestellung dieses Lieferanten und löst deshalb allein keine Warnung aus; als Zusatz bei einer ohnehin gezeigten Warnung bleibt er.
- **Sammellieferung:** Die Fracht wird nur auf die neue Lieferung geteilt, frühere Bestelltage tragen sie voll. Die Mindermenge zählt je Bestellung; das kann unter der Sammellieferung liegen und steht dann als Anmerkung da.
- **Lieber keine Zahl:** „Rohertrag unbekannt“ statt einer Zahl, sobald ein Kostenteil fehlt oder der Fall nicht sicher rechenbar ist (`unsicherheiten()`): Fertigmaß unlesbar, unbekannte Form, Menge passt nicht zum Maß oder Maßprüfung offen, Wunschmaß-Rechner (Maß nur in den Properties), Ketteln außerhalb unseres Kettlers, Ketteln rund oder oval, Einfassung ohne hinterlegte Kosten, bearbeitete Ware ohne Vermerk zum Weg. Übersteigen schon die bekannten Kosten den Verkauf, sagt das der Kopf. Eigene Fahrt im Liefergebiet bleibt eine Anmerkung, sie blockiert die Zahl nicht.
- **Gegenrechnung „Wer kettelt?“ (Benutzer 2026-11-12):** Sind beim Lieferanten `kosten.kettelnJeLfm` und beim Kettler die Preise hinterlegt, rechnet `kettelwegVergleich()` je Bestellung beide Wege: Lieferant kettelt und liefert direkt (Ketteln je Meter, Fracht einmal je Lieferung) gegen eigenen Weg (Kettler, Versand als eine Rolle bis `SCHWELLEN.rolleKg` = 30 kg, darüber je Teppich; mit `kosten.abholungZumKettler` ohne Fracht und Mindermenge, weil wir abholen). Der eigene Weg wird erst ab `SCHWELLEN.kettelwegEuro` (30 €) Ersparnis empfohlen, darunter der Lieferant. Die Empfehlung ersetzt an der Frage im Bestelldialog die Faustregel „über 200 cm meist Lieferant“; Beträge sieht nur der Inhaber. Fehlt ein Preis oder der Versandtarif, bleibt es bei der Faustregel. Geht andere Ware desselben Lieferanten ohnehin direkt, zählt seine Fracht nicht als Ersparnis.
- **Kettler-Weg mit Abholung (Inhaber 2026-12-05):** Die Kostenrechnung nahm für einen Lieferanten mit
  `kosten.abholungZumKettler` schon Abholung an, die Bestellmail bat aber weiter um Lieferung an den Kettler. Seitdem
  gibt es je Lieferant `ware.kettlerAbholort` (Text, geprüft in `pruefeLieferant`): Steht er, schreibt `wareMail()` auf
  dem Kettler-Weg „zur Abholung – bitte nicht liefern“, nennt den Abholort statt der Anschrift des Kettlers, fragt nach
  dem Tag der Abholbereitschaft und setzt den Betreff „Abholung <Ort>“; Zuschnittmaß und „nicht ketteln“ bleiben.
  `leseLieferkosten()` wertet den Abholort wie den alten Schalter, auch bei einem Lieferanten ohne Kostensätze (alles
  andere bleibt dort unbekannt, `anKundenNurImLiefergebiet: null`); der Schalter ohne Abholort steht als Fehler in den
  Stammdaten, weil die Mail dann noch liefern ließe. `lieferziel` und der Vermerk `ueber` bleiben `kettler` – es gibt
  keinen neuen Weg und keinen neuen Schritt. Beim Bestellen schreibt der Server den Abholort aus den Stammdaten des
  Lieferanten der Position an den Eintrag (`abholort`, `kettlerAbholortFuer()` in `scripts/dashboard-api.mjs`); damit
  bleiben vorher bestellte Positionen „unterwegs zum Kettler“. Alle Texte lesen ihn nur über `kettlerAbholort()`
  (`lib/lieferweg.mjs`), das ihn an `ueber: 'kettler'` bindet: Auftragsfluss, Zeile „Je Lieferant“, Band im Einkauf,
  nächster Schritt im Verlauf (`stand.abholung`), Hinweis „Rechnung am Versandtag“. Was abgeholt wird, zählt im Hinweis
  „Zwei Lieferungen“ nicht als Lieferung.
- **Grenzen des Modells:** Paketmaße und Gewicht sind Annahmen (2 kg/m², Rollendurchmesser aus der langen Seite).
  Die EK-Liste ist teils abgeleitet und kann unter echten Rechnungen liegen. Schwellen stehen in `SCHWELLEN`.
  Scheitert die Schätzung, geht der Dialog ohne sie auf (`kostenWarnungFehlt`).

### Einkauf je Lieferant (seit 2026-10-01)

Der Reiter „Bestellungen" zeigt eine Karte je Lieferant (`ansichten/einkauf/lieferanten.mjs`, Regeln ohne
DOM in `lib/einkauf-lieferanten.mjs`, Styles in `stile/einkauf-lieferanten.css`):

- **Zahlen und Überfällig-Hinweis** werden im Browser aus `/api/einkauf/bestellungen` und dem
  Auftragsfluss-Stand gezählt, nicht aus `/api/einkauf/lieferanten` – so passen Zahl und Liste nach
  einem Statuswechsel sofort zusammen. Vom Server kommen Stammdaten und Schwellen (7/14 Tage).
- **Karte in Arbeitsschritten (seit 2026-10-14, Inhaber):** zugeklappt zeigt jede Karte
  1. „Ware bestellen“ (je Position Artikel · Farbe, Bestellmenge, Fertigmaß/Einfassung aus
  `ausfuehrung`, Kunde · Auftrag; blockiert = Artikelnummer fehlt oder Menge ungeklärt, rot mit Grund),
  2. „Muster bestellen“ (je Kommission eine Zeile mit allen Farben), 3. „Nachfassen“ (alle Posten mit
  Wartezeit-Stufe, Ware je Position, Muster je Kommission, Knopf Anrufen/E-Mail/Kontakt). Darunter ruhig:
  „Muster haben wir da“, „Bestellt, im Plan“, „Bei uns eingetroffen“ (je ein paar Zeilen, Rest als
  Positionszahl). Jeder Posten steht in genau einem Abschnitt. Die Kachel „Aufträge nachfassen“ oben
  summiert `ueberfaellig.auftraege` der Karten (`nachfassenSumme()`). Hilfsfunktionen ohne DOM in
  `lib/einkauf-uebersicht.mjs`. „Ist eingetroffen“ an bestellter Ware setzt `geliefert` (derselbe
  Schritt wie in der Tabelle). Aufgeklappt („Positionen bearbeiten“) bleiben die Tabellen unverändert.
  Seit 26.11.2026 ist jede Karte zuerst zu (Zahlen und Knöpfe je Schritt), „Positionen zeigen“ bringt die
  Schritte mit Positionen; „Zuerst klären“ ist zugeklappt, `af`, `lf` und `auftrag` öffnen direkt.
- **Ein Hauptknopf je Bestellweg** (`ware.weg`): „Bestellmail öffnen", „Im Portal bestellen" (öffnet
  das Portal in neuem Tab und zugleich den Dialog), „Anrufen". Ohne Bestellweg: „Bestellliste öffnen".
  „Muster bestellen" erscheint, wenn Muster offen sind.
- **Bestellmail-Dialog**: An, Betreff und Text unverändert aus `/api/einkauf/bestellmail`; `fehlt` und
  `hinweise` sichtbar; bei `mailtoGekuerzt` Hinweis auf „Text kopieren". Nach Öffnen oder Kopieren
  erscheint „Als bestellt markieren?" – setzt die aufgenommenen Positionen über
  `markiereAlsBestellt()` (dieselbe Sammelaktion wie „Alle als bestellt markieren…"). Gesendet wird nie.
- **Positionen** sind aufklappbar (Zustand im Modul, kein `<details>`); darin die bisherigen Tabellen
  je Lieferweg mit allen Aktionen. `#/einkauf?lf=A` öffnet eine Karte aufgeklappt.
- **Lieferant-Detail** `#/einkauf?lieferant=A` (Parameter, keine eigene Route): Kontakt, Bestellweg,
  Lieferzeit (zugesagt aus Stammdaten, tatsächlich aus „bestellt"→„geliefert" in Werktagen), Hinweise,
  offene Posten je Stufe, Verlauf aus den Zeitstempeln des Auftragsflusses. Fehlende Stammdaten
  werden benannt; gepflegt werden sie nur in der privaten Datei, es gibt keinen Editor.
- Rolle „lesen": Statusknöpfe und die Markier-Frage sind ausgeblendet.
- **Lexikon nutzt dieselben Stammdaten (seit 2026-10-12):** Hat eine Variante weder Direkt- noch Suchlink,
  zeigt „Zum Bestellen“ einmal den Bestellweg des Lieferanten (Weg, Kundennummer, Telefon) und je Variante
  den Knopf des Hauptwegs – „Bestellmail“ (fertig mit Artikel- und Farbnummer, dazu „in Gmail“),
  „Portal“ oder „Anrufen“. Ohne Stammdaten steht dort, was fehlt („Was fehlt?“ führt zum Lieferant-Detail,
  wenn es einen Eintrag gibt). Daten: `link.schnellzugriff` bzw. `original.schnellzugriff` aus
  `/api/lexikon/produkt` (`operations/README.md`, „Schnellzugriff im Lexikon“).
- **Ausgelaufenes bleibt auffindbar (seit 2026-11-24):** Der Lexikon-Export lädt auch archivierte Produkte und führt sie
  getrennt unter `archiviert` (nicht in `produkte` – das heißt weiter „gibt es im Shop“). Nur Suchen und Zuordnungen lesen
  beides (`_lexikonMitArchiv()` in `dashboard-api.mjs`): Produktsuche und Produktblatt, Einlagern im Musterlager, Packstation,
  Druckliste. Die Oberfläche kennzeichnet sie mit „! Ausgelaufen“; Musterautomatik, Bestellampel, Kauflinks und Vorschläge
  bleiben ohne Archiv, ein Musteraufkleber entsteht für Ausgelaufenes nicht.

### 8b. Muster: Inhalt auf einen Blick und Musterlager (seit 2026-10-13)

Inhaber 2026-10-13: Bei einer Musterbestellung muss „ganz klipp und klar“ dastehen, welche Muster es sind –
ohne Suchen, ohne Klick. Und Muster, die wir selbst da haben (Probestück 2 × 1 m bei PVC und Linoleum,
künftig Bahnen 4 m × 20 cm der gängigsten Teppichboden-Farben), müssen vermerkt sein, damit sie niemand
noch einmal beim Lieferanten bestellt.

**Inhalt in der Bestellliste.** Kunden › Bestellungen zeigt unter jeder Zeile über die ganze Breite, was
bestellt wurde: „3 Muster · Regalia Teppichboden: Beige Mittel Dunkler, Creme Dunkel · aus dem Musterlager
(Regal B)“ bzw. bei Ware die Artikel mit Farbe und Menge (höchstens drei, dann „+N weitere“). Reine
Musterbestellungen zeigen „kostenlos“ statt „0,00 €“. Die Suche findet auch Produkt und Farbe. Logik ohne
DOM in `docs/ai-dashboard/lib/bestellinhalt.mjs` (`tests/bestellinhalt.test.mjs`); dieselben Texte nutzen die
To-dos auf „Heute“ („Muster bei Lieferant A bestellen · Kunde · Regalia Teppichboden: Sand, Greige“,
„Muster verschicken an … · aus dem Musterlager (Regal B)“).

**Musterlager** (Einkauf › Reiter „Musterlager“, `ansichten/einkauf/musterlager.mjs`, Styles
`stile/muster.css`, Server `operations/lib/musterlager.mjs`). Ablage `$TP_PRIVAT_DIR/musterlager.json`
(Teil von `npm run daten:sichern`), Shopify wird nie geschrieben.

| Art | Bedeutung | Abzählen |
|---|---|---|
| Einzelmuster | fertige Muster | ja – jedes verschickte zählt ab, bei 0 wieder beim Lieferanten |
| Probestück 2 × 1 m | PVC, Linoleum: wir schneiden zu | geschätzt: „reicht noch für ca. N A5-Muster“ (54 je Stück); „Ist leer“ von Hand |
| Bahn 4 m × 20 cm | Teppichboden: wir schneiden zu | geschätzt wie Probestück (27 je Bahn) |

- **Mustergröße A5** (Inhaber 2026-10-15): 14,8 × 21 cm. `musterJeStueck()` nimmt die bessere Lage im
  Stück (Probestück 9 × 6 = 54); bei der Bahn gilt die Bahnbreite 20 cm als lange A5-Seite (1 cm Toleranz),
  abgeschnitten wird alle 14,8 cm (27). `reichtNoch` = Anzahl × Muster je Stück − seit `basisAm` verschickte
  − reservierte. `basisAm` setzt das Anlegen, eine neue Anzahl, ein Artwechsel und „Wieder da“ – dann zählt
  das vorher Abgeschnittene nicht mehr. Ab 5 restlichen Mustern steht der Eintrag auf knapp; ein
  Probestück nennt dann den Nachkaufpreis beim Lieferanten (8–15 € je nach Qualität).
- **Gemischte Musterbestellung** (Inhaber 2026-10-15): Liegt ein Teil im Lager und ein Teil kommt vom
  Lieferanten, geht alles zusammen raus, sobald die Lieferanten-Muster da sind. Solange eines davon nicht
  bestellt oder bestellt ist, gibt es kein To-do „Muster verschicken“ (`lieferantMusterAusstehend()` in
  `lib/todos.mjs`, Server-Spiegel `wartetAufLieferant()`); das Musterlager zeigt die Bestellung als
  „zurückgelegt“. Ist die Ware da, nennt das To-do „rausgeben“ die Lagermuster mit, und der Versand-Dialog
  kreuzt sie vorab an (`vorauswahl()` in `lib/versand.mjs`).
- **Keine Vorratsmuster beim Lieferanten** (Inhaber 2026-10-15): Die Bestellmail bestellt nur, was Kunden
  bestellt haben – kein Hinweis „2–3 Muster mehr zum Einlagern“.
- **Etiketten** (Inhaber 2026-10-15): kleines Etikettengerät, darauf nur Produktname und Farbe – kein
  QR-Code, keine Artikelnummer. Größe und Druck werden erst gebaut, wenn das Gerät feststeht.

- **Schlüssel** ist die SKU ohne „M-“ (Mustervarianten tragen `M-<SKU der Quellvariante>`, bei Teppich nach
  Maß die der Teppichboden-Qualität). Beim Einlagern aus dem Lexikon kommen alle Breiten einer Farbe und das
  Musterprodukt dazu; Muster über das Sammelprodukt „Kostenloses Muster“ nehmen die SKU der Quellvariante.
- **Wirkung:** Eine offene Musterposition (kein Auftragsfluss-Stand, keine ausdrückliche Wahl, Auftrag offen),
  deren Schlüssel im Lager steht, bekommt beim Laden des Modells `musterHerkunft: eigen_versand`,
  `musterHerkunftQuelle: lager` und `musterLager {id, art, artLabel, ort, rest}` (`mitMusterlager()` in
  `scripts/dashboard-api.mjs`, nach der Wahl aus `musterherkunft.json`). Damit gilt alles aus „Muster haben
  wir da“: nicht in der Bestellmail (Grund „aus dem Musterlager (Regal B) – wird von uns verschickt“), nicht
  „Muster noch zu bestellen“, To-do „Muster verschicken an …“. Die älteste Bestellung bekommt das letzte
  Einzelmuster; die nächste geht an den Lieferanten und trägt `musterLagerLeer` („Musterlager: … leer“).
  Eine schon gespeicherte Wahl „Woher? ändern…“ geht vor.
- **Nichts doppelt, bis der Bestand 0 ist (Inhaber 02.11.2026):** Für eine Position, für die ein Stück zurückliegt
  (`lagerGedeckt()`), lehnt der Server „bestellt“ und die neue Wahl „beim Lieferanten“ mit 409 ab; der Sammelschritt
  „bestellt“ überspringt sie. Erst „leer“ im Musterlager gibt sie frei. Die Wahl „haben wir da“ belegt ein Stück
  (`musterLagerReserviert`) und zählt beim Verschicken ab. Auch „Kunde fertig“ und der Einzelstatus „erledigt“ zählen ab.
  Grenze: Direkt in Shopify Versendetes ohne Schritt im Dashboard zählt nicht ab.
- **Festschreiben beim Verschicken:** Erreicht eine so zugeordnete Position „An Kunden raus“ (Einzelstatus,
  Schritt `raus` oder `kunde_hat_muster`), hängt der Server ein `musterherkunft`-Ereignis mit `lagerId` an.
  So zählt das Muster als verschickt, auch wenn der Lagereintrag später leer gesetzt oder entfernt wird.
  „Bestellt“ ist kein Abgang.
- **Vorschläge „Einlagern?“:** eingetroffene Probestücke von PVC/Linoleum (Stand „geliefert“, höchstens
  45 Tage) – „den Rest einlagern?“ – und Farben, die in 120 Tagen mindestens zweimal als Muster bestellt
  wurden. Ein Klick öffnet den Dialog vorbelegt. Dazu **Verlegereste** (Regel 2026-10-21,
  `operations/lib/reste.mjs`): gelieferte Verlegeware Teppichboden/Vinyl von A/C, bei anderer Quelle
  nur mit A/C-Gegenstück in derselben Farbe – „Rest aufheben, beschriften, einlagern“ (Art `rest`).
- **Rest prüfen:** Dialog für Ware, die nicht über den Shop läuft (direkt beim Hersteller bestellt):
  Hersteller, Qualität, Farbnummer → Treffer bei A/C mit Farben, „Als Verlegerest einlagern“ und
  „Etikett“ (ein Aufkleber je Farbe, Lexikon-Etikett ohne Lieferantennamen).
- **Lexikon und Gruppierung (02.11.):** Der Bereich „Im Musterlager“ auf der Produktseite (`ansichten/lexikon-musterlager.mjs`) schreibt über denselben Endpunkt; beide Ansichten rechnen mit `lib/musterlager-bestand.mjs`, weil `anzahl` die Gesamtzahl inklusive Verschicktem ist und `stand.rest` die Reservierten nicht enthält. Jeder Lagereintrag trägt `lieferant {id, name}` (`lieferantJeSchluessel()`: Artikelnummern gegen `einkauf.lieferant` im Lexikon, Ware vor Musterprodukt), die Ansicht ordnet mit `nachLieferant()`.
- **Endpunkte:** `GET /api/einkauf/musterlager` (Einträge mit Stand verbraucht/reserviert/Rest/reichtNoch,
  offene Bestellungen je Eintrag samt `wartetAufLieferant`, Mustergröße, Vorschläge), `GET /api/einkauf/musterlager-farben?handle=` (Farben eines
  Lexikon-Produkts samt Schlüssel), `GET /api/einkauf/reste-abgleich?hersteller=&qualitaet=&farbnummer=`
  (Treffer bei A/C, nur lesend, 400 ohne Hersteller und Qualität), `POST /api/einkauf/musterlager` mit `aktion: einlagern | aendern |
  entfernen` (Schreibpfad: Rolle „lesen“ 403). Ein beschädigtes `musterlager.json` hält keine
  Bestellansicht auf; nur der Reiter meldet den Fehler, und Schreiben verweigert.
- **Aus der Packstation (11.11.):** „Ins Lager aufnehmen…“ an der Musterzeile fragt die Stückzahl (1–99) und lagert über
  `POST /api/kunden/muster-packen` (`aktion: ins-lager`, `lineItemId`, `anzahl`) als Einzelmuster ein – derselbe
  Schreibweg (`einkaufMusterlagerSetzen`), Schlüssel vom Server aus der Bestellposition samt allen Breiten der Farbe.

## 9. Startseite „Heute" (seit 2026-09-23)

`viewHeute()` in `docs/ai-dashboard/ansichten/heute.mjs` ist die betriebliche Startseite.
Seit #1624 (22.10.2026) ist die Shop-Übersicht der direkte Einstieg: zahlende Warenkunden
zuerst, danach Musterbestellungen und Packstation. Allgemeine Laden- und Tagesaufgaben
bleiben über die bewusst gewählten Alltagssichten erreichbar; Systemzustand ist nachrangig.
Der aktuelle Arbeitsablauf steht unter 9f. Die folgenden Quellen beschreiben auch
weiterhin vorhandene Hintergrundzahlen; sie bilden nicht die Reihenfolge der Startseite ab.

| Kachel | Quelle | Inhalt |
|---|---|---|
| „Einkauf – heute zu tun" | `einkaufBestellungen()` + `einkaufAuftragsstatus()` | Positionen zu bestellen, offene Musterbestellungen, Aufträge mit Problem (Ampel rot: Beratung ohne Telefon, Maßprüfung offen, fehlende Großhändler-ID), Positionen je Schritt des Auftragsflusses |
| „Shop-Zahlen" | `einkaufKennzahlen()` → `kennzahlen/shop-snapshot.json` | Bestellungen, Umsatz mit Versand, Durchschnittsbon der letzten 7 und 30 Tage; seit 05.11. zusätzlich `ware`, `muster` und `vorwoche` für die Warenkennzahl |
| „Laden" (seit 2026-10-11) | `/api/laden/zahlen` → Auftrags-App `?ansicht=zahlen` | offene Beratungen (davon neu), fällige Wiedervorlagen, Angebote offen (davon nachfassen), Fälle aus dem Shop (7 Tage), gewonnen/verloren (30 Tage); nur wenn > 0 eine Zeile „Spam-Verdacht“ (seit 2026-10-12) mit Link „Spam prüfen“ direkt in den Filter; Link „Laden-Ansicht öffnen" |
| „Montage" (seit 2026-10-12) | dieselbe Antwort, Objekt `montage` | Einsätze heute/morgen, offen von gestern, Meldungen offen, Anträge offen, neue Aufträge, neue Rückmeldungen – jede Zahl optional; Link „Montage-App öffnen" |

**Kachel „Laden"** (`ansichten/heute/laden.mjs`, Server `scripts/laden-zahlen.mjs`, Sichten „Laden" und
„Alles", nicht „Website"). Die Zahlen kommen aus dem Laden-Modus der Auftrags-App (Google Apps Script,
eigenes Repository), die unter `<App-URL>?ansicht=zahlen&s=<Schlüssel>` **nur Zahlen** liefert – nie Namen
oder Kundendaten. Der Abruf läuft im lokalen Server, nicht im Browser: Apps Script sendet keine
CORS-Kopfzeilen, und der Schlüssel bleibt auf dem Mac. Der Server folgt der Weiterleitung auf
`script.googleusercontent.com`, bricht nach 15 s ab, merkt sich einen Erfolg 5 Minuten und einen
Fehlschlag 1 Minute; gleichzeitige Anfragen teilen sich einen Abruf. Durchgereicht werden nur die
bekannten Zahlenfelder (ganze Zahlen ≥ 0), alles andere fällt weg. Fehlt eines, gilt die ganze Antwort als
unbrauchbar – mit einer Ausnahme: `spamVerdacht` (offene Fälle aus dem Shop, die die App ab Version 43 im
Filter „Spam prüfen“ zurückhält und in keiner anderen Zahl mitzählt) darf fehlen und gilt dann als 0, damit
eine ältere App die Kachel nicht auf „nicht erreichbar“ setzt (`LADEN_ZAHLEN_SPAETER`). Die Kachel zeigt
dafür keine sechste Zahl, sondern nur bei > 0 eine Zeile unter den Zahlen, die Zahl in Bernstein. Die Zeile
endet mit dem Link „Spam prüfen ↗“ (neuer Tab), der direkt in den Filter springt: `spamUrl()` in
`ansichten/heute/laden.mjs` baut ihn per URL-API aus `ladenUrl` – weitere Parameter bleiben, `ansicht=laden`
und `filter=spam` werden gesetzt (Auftrags-App ab Version 47; eine ältere App zeigt die Laden-Ansicht ohne
Filter). Ohne `ladenUrl` (oder kein `https`) bleibt die Zeile ohne Link und nennt den Filter in Worten.

Einrichtung **außerhalb des Repositorys** (es ist öffentlich): in `.env.local` im Ordner des Dienstes
(`~/tp-dashboard/.env.local`, gitignored, dieselbe Datei wie der Shopify-Zugang) oder als
Umgebungsvariable:

```
LADEN_ZAHLEN_URL=https://script.google.com/macros/s/<Deployment-ID>/exec
LADEN_ZAHLEN_SCHLUESSEL=<derselbe Wert wie die Script-Property LADEN_ZAHLEN_SCHLUESSEL der App>
AUFTRAGS_APP_URL=https://script.google.com/macros/s/<Deployment-ID>/exec   # Links Laden und Montage
WERKBANK_URL=https://claude.ai/artifact/<id>                              # Link Werkbank
```

**Weitere Dashboards (seit 2026-10-12).** Die Seitenleiste trägt eine Gruppe „Weitere Dashboards“ mit
Werkbank, Laden (`AUFTRAGS_APP_URL?ansicht=laden`) und Montage (`AUFTRAGS_APP_URL`), je in neuem Tab.
`/api/capabilities` liefert sie als `dashboards: { werkbank, laden, montage }` (`scripts/weitere-dashboards.mjs`);
angenommen wird nur https, fehlt eine Adresse, fehlt der Link. Ohne `AUFTRAGS_APP_URL` gilt die Adresse aus
`LADEN_ZAHLEN_URL` (dieselbe App). Die Werkbank ist für „lesen“ ausgeblendet. Vorher stand die Werkbank-Adresse
fest in `index.html` – im öffentlichen Repository.

**Kachel „Montage“.** Die App liefert in der Zahlenantwort ein Objekt `montage` mit den optionalen ganzen
Zahlen `einsaetzeHeute`, `einsaetzeMorgen`, `meldungenOffen`, `offenVonGestern`, `neueAuftraege`,
`antraegeOffen`, `rueckmeldungenNeu` (`MONTAGE_FELDER` in `scripts/laden-zahlen.mjs`). Jedes Feld wird
einzeln geprüft (ganze Zahl ≥ 0), Unbekanntes und Ungültiges fällt weg, die Laden-Zahlen bleiben davon
unberührt. Die Kachel zeigt nur vorhandene Zahlen (Bernstein bei offen von gestern, Meldungen, Anträgen),
ohne Objekt oder Schlüssel „noch nicht verbunden“, bei unerreichbarer App „nicht erreichbar“. Nur Zahlen, nie
Namen.

Angenommen wird nur `https://script.google.com`, damit ein Tippfehler den Schlüssel nicht an einen fremden
Rechner schickt. Die Datei wird bei jedem Abruf neu gelesen, ein Neustart ist nicht nötig. Fehlt ein Wert,
zeigt die Kachel ruhig „Nicht eingerichtet" – steht die Adresse da und nur der Schlüssel fehlt,
„Schlüssel fehlt“ (`fehlt: 'schluessel'`); ist die App nicht erreichbar oder lehnt den Schlüssel ab,
„nicht erreichbar" mit einem Satz dazu. Der Link „Laden-Ansicht öffnen" ist `<App-URL>?ansicht=laden`
(ohne Schlüssel), öffnet in einem neuen Tab und steht, sobald eine App-Adresse bekannt ist – auch ohne
Schlüssel.

Offene Inhaberentscheidungen sind bereits über die bestehende Band-Kachel „warten auf Freigabe" und den
Abschnitt „Wartet auf dich" abgedeckt (Aufgaben mit `status:freigabe`/Review), dafür wurde nichts Neues
gebaut.

`kennzahlen/shop-snapshot.json` ist ein noch nicht existierender Export-Vertrag unter `$TP_PRIVAT_DIR`:

```json
{
  "erstellt": "2026-09-23T06:00:00.000Z",
  "zeitraeume": {
    "7": { "bestellungen": 12, "umsatz": 4321.5, "waehrung": "EUR", "durchschnitt": 360.13 },
    "30": { "bestellungen": 48, "umsatz": 15234.9, "waehrung": "EUR", "durchschnitt": 317.39 }
  },
  "topProdukte": [{ "titel": "Beispielteppich", "anzahl": 5 }]
}
```

Fehlt die Datei, liefert der Endpunkt `{verfuegbar: false, hinweis, befehl}` statt erfundener Zahlen; die
Kachel zeigt den Hinweis samt Befehl. Der Export selbst laeuft ueber `npm run daten:aktualisieren`
(Abschnitt 10).

### 9b. Eine Arbeitsliste (seit 2026-10-19, #1427)

Inhaber 19.10.: „zu unübersichtlich“. Die bisherigen Aufgaben wurden zu **einer** Liste statt dreier Blöcke
(To-dos, Muster-Karten, Wer wartet) zusammengefasst. Seit #1614 steht diese Liste unter der Bestellarbeit
als „Weitere Aufgaben heute“. Ihre Zahl zählt genau die Zeilen dieser Liste, nicht zusätzlich die
oben nach Lieferant gruppierten Muster. Der
Inhaber wählt per Chip *Laden*, *Website* oder *Alles* (Zahl am Chip = Zeilen dieser Sicht, die
fälligen Muster-Nachfragen und Belege zählen zu Laden). Sieben Zeilen, der Rest hinter „alle anzeigen“.
Fehlt eine Quelle (Bestellungen, Auftragsfluss, Fälle …), steht „Liste unvollständig“ statt „Alles
erledigt“. Darunter ruhig **„Im Hintergrund“**: Muster-Nachfragen (was der automatische Versand
übernimmt; nur was ein Mensch tun muss, steht oben als To-do – `teileNachfassen()`), „Wartet auf andere“
(Lieferant/Kunde, aufklappbar per `?ww=1`), Lieferantenpostfach (§ 25) und der Datenstand. Laden- und
Montage-Kacheln nur, wenn die Apps eingerichtet sind. „Alles“ zeigt die Vereinigung aller Bereiche
(`fuerSicht('alles')`), nicht mehr die frühere Inhaber-Auswahl.

Ein Liefertermin in der Zukunft heißt „kommt bis …“ (Lieferant ist dran), ein überschrittener ist rot
in der Liste – vorher sagte die Warteübersicht „Nachhaken“, während die Liste schwieg.
„In Shopify noch offen“ (§ 24) steht seither als Zeilen dieser Liste (`shopifyAbgleichTodos()`), nicht
als eigener Block.

### 9a. „Heute" mit To-dos (seit 2026-10-01)

**Historischer Aufbau:** Die folgende Darstellung der Reihenfolge ist durch 9b und 9c ersetzt;
die beschriebenen Quellen und To-do-Regeln bleiben erhalten.

Die Startseite zeigt zuerst, was zu tun ist: „N offene To-dos für dich" – je Zeile Titel, eine Zeile
Kontext und genau ein Knopf –, darunter „Wer wartet auf was" (wir / Lieferant / Kunde), die Kacheln
„Laden“ und „Montage“ und beim Inhaber vier Kennzahlen. Die früheren eingeklappten „Weiteren Übersichten“
(`ansichten/heute/bisher.mjs`) sind am 2026-10-12 entfallen: jede Zahl darin stand schon oben oder in
„Kunden“, „Einkauf“, „Entwicklung“ – „bezahlt, noch nicht versandt“ sogar nach dem Shopify-Status und damit
falsch. Was davon nicht doppelt war, lebt weiter: eine Shop-Wache, die sich seit mehr als drei Stunden nicht
gemeldet hat, ist jetzt ein To-do (nur Inhaber), „GitHub synchronisieren“ steht in „Entwicklung“.

**Musterversand (Test 01.12.2026–31.01.2027):** Reine Musterbestellungen kosten dann 4,99 € Versand. Muster
erkennt überall die Position (`operations/lib/muster.mjs`), nie der Betrag. `muster.versandEinnahmen` im
Kennzahlen-Export ist die Summe der reinen Musterbestellungen: Kachel „davon Musterversand“ (nur wenn in
30 Tagen > 0), nie Teil von `ware.umsatz`. `mitBetrag` und der Schnitt lassen reine Musterbestellungen aus.
Die Nachfass-Mail erinnert bei bezahltem Musterversand (`versandBezahlt`, Betrag der reinen Musterbestellung
> 0) an den Gutschein aus der Bestellbestätigung, bis 31.03.2027; der Code steht nie im Repository.
Erstattungsregel (Inhaber 19.11.2026): fehlt ein bestelltes Muster, erstattet ein Mensch in Shopify den
Musterversand ganz, die lieferbaren Muster gehen trotzdem raus. `nurMusterversandErstattet()`
(`operations/lib/muster.mjs`): reine Musterbestellung, voll erstattet, keine Position entfernt, nicht
storniert (eine Teilerstattung bleibt „Restumfang prüfen“). Die Bestellübersicht führt sie dann als `bezahlt: PAID` (Automatik, Packliste, Listen laufen
weiter), die Musterwirkung zählt sie mit. Storniert oder Positionen erstattet: wie bisher heraus.
Die Bestellung trägt dazu `musterversand`: `bezahlt` (reine Musterbestellung, bezahlt, Betrag > 0) oder `erstattet`;
Gratisbestellungen tragen nichts. Die Packstation zeigt bei `bezahlt` und einem gesperrten Muster den Hinweis
„4,99 € in Shopify erstatten (komplett)“ mit Link zur Bestellung (`musterversandErstattung()`,
`versandErstattungHtml()`), bei `erstattet` das Kennzeichen „Versand erstattet“. Erstattet wird nie vom Control Center.

**Kennzahl „Ø je Bestellung ohne Muster“** (seit 2026-10-12, bis 19.11. „Ø je bezahlter Bestellung“): Umsatz geteilt durch die Bestellungen **mit
Betrag** – Musterbestellungen zählen nicht mit (vorher lag der Schnitt dadurch bei einem
Bruchteil des echten). Gerechnet in
`lib/kennzahlen.mjs` aus `umsatz`, `bestellungen` und `kostenlos`, damit auch ein älterer Export stimmt;
`operations/lib/kennzahlen.mjs` liefert seither `mitBetrag` und den korrigierten `durchschnitt`.

To-dos werden nicht erfasst, sondern abgeleitet: `docs/ai-dashboard/lib/todos.mjs` (reine Funktionen,
`tests/todos.test.mjs`) rechnet aus den Antworten der vorhandenen Endpunkte.

| To-do | Quelle | Regel |
|---|---|---|
| Muster bestellen | `/api/kunden/bestellungen` + `/api/einkauf/auftragsstatus` | bezahlt, Position ohne Auftragsfluss-Stand; je Lieferant ein To-do; gelb ab 3, rot ab 7 Tagen |
| Ware bestellen | dieselben + `/api/einkauf/belege` | bezahlt, Position ohne Stand; **je Bestellung** ein To-do, damit kein Kunde in einer Sammelzeile verschwindet; gelb ab 1, rot ab 3 Tagen (seit 2026-11-03). Ohne geladene Belege fehlt nur der Zusatz „kein zugeordneter Beleg“ |
| Laut Beleg bestellt, abhaken | dieselben | wie „Ware bestellen“, aber AB, Lieferschein oder Avis desselben Lieferanten ist sicher zugeordnet: per Mail bestellt, nicht abgehakt. Je Lieferant eine Zeile; Ware anderer Lieferanten derselben Bestellung bleibt unter „Ware bestellen“. Gelb, ab 4 Tagen nach dem Lieferschein rot (noch nicht raus) |
| AB fehlt – beim Lieferanten nachfassen | dieselben | Ware „bestellt“ seit ≥ 2 Werktagen (Mo–Fr, Berliner Kalendertag, Feiertage zählen mit), ohne geprüfte AB (`beschaffung.ab`), ohne Liefertermin und ohne zugeordneten Beleg desselben Lieferanten (unzugeordnete Belege und Vorschläge zählen nicht); gelb, ab 7 Tagen rot, dort übernimmt „Nachhaken“. Nur bei geladenen Belegen. Bis 06.11.2026 „Bestellt, kein zugeordneter Beleg“ ab 3 Kalendertagen |
| Auftragsbestätigung prüfen | `/api/einkauf/belege` (`abweichungen`, Art `ab_pruefen`) | AB sicher oder bestätigt zugeordnet, nicht erledigt, und eine Warenposition dieses Lieferanten steht auf „bestellt“ ohne AB-Vermerk und ohne Liefertermin; gelb. Bestätigt wird nie vom Beleg, nur im Dialog „AB prüfen“ |
| AB weicht ab – klären | `/api/einkauf/auftragsstatus` | geprüfte AB mit mindestens einem Prüfpunkt „weicht ab“ (Menge, Maße, Lieferweg, Zuschläge), Position „bestellt“; gelb |
| Lieferant angefragt / Anfrage nachfassen | dieselben | Ware ohne Stand mit `beschaffung.anfrage`; erscheint statt „Ware bestellen“; neutral, ab 2 Werktagen nach dem Anfragedatum gelb |
| Muster nicht lieferbar | `/api/kunden/bestellungen`, Feld `gesperrteMuster` (Mustersperre) | SKU gesperrt, Position ohne Stand oder „bestellt“; immer rot, bis die Position in der Packstation abgeschlossen ist („Kunde informieren…“ oder „Ohne dieses Muster weiter packen“) |
| Nachhaken | dieselben, Schwellen aus `/api/einkauf/lieferanten` | Stand „bestellt" seit ≥ 7 Tagen gelb, ≥ 14 Tagen rot; je Lieferant |
| Ware ist da – rausgeben | dieselben | Stand „geliefert"; gelb ab 2, rot ab 5 Tagen (seit 2026-11-03) |
| Zuerst klären | Ampel „rot" der Bestellung | immer rot; die Positionen erscheinen nicht zusätzlich unter „bestellen" |
| Zurückrufen | `/api/kunden/rueckrufe` | nicht erledigt und Wiedervorlage heute oder früher; gelb ab 2, rot ab 7 Tagen |
| Angebot nachfassen | `/api/kunden/faelle` | Angebot seit ≥ 7 Tagen offen; rot ab 14 |
| Team-Aufgabe | `/api/org/liste?bereich=alle-aufgaben` | Dringlichkeit „überfällig" (rot) oder „jetzt" (gelb), nicht wartend/zurückgestellt |
| Freigabe | Entwicklungsaufgaben (`issues.json`) | Status Freigabe oder Review durch Mensch; nur Inhaber |
| Shop-Wache | `/api/shopwache/status` | Ampel gelb/rot; nur Inhaber |
| Produktdaten prüfen | `/api/shopwache/status`, Feld `produktpruefung` | nur Befunde, die in den letzten 7 Tagen neu dazukamen, als eine Zeile; rot bei fehlendem Preis, sonst gelb; Knopf ins Lexikon; nur Inhaber, Website-Sicht (§ Datenstand-Dienst) |
| Speicher am Mac mini | `/api/shopwache/status`, Feld `speicher` | gelb unter 40 GiB frei, rot unter 20 GiB (`operations/lib/speicher.mjs`, stündlich von der Shop-Wache gemessen); nur Inhaber, Website-Sicht (seit 2026-10-26) |
| Neue Service-Anfrage | `/api/kunden/serviceanfragen` | Status „neu“; gelb ab 1, rot ab 3 Tagen (seit 2026-10-19) |
| Storno vom Lieferanten | `/api/einkauf/belege` | Storno-Beleg zu einer Shop-Bestellung, nicht erledigt; immer rot (§ 25) |
| Lieferschein da – Ware angekommen? | `/api/einkauf/belege` | Lieferschein, bei uns noch „bestellt“; gelb (§ 25) |
| Lieferantenbelege zuordnen | `/api/einkauf/belege` | Vorschläge („gehört zu #1041?“), eine Sammelzeile (§ 25) |
| In Shopify noch offen | `/api/einkauf/shopify-abgleich` | im Dashboard „raus“/„erledigt“, in Shopify offen; gelb, Knopf „In Shopify nachbuchen“ in der Zeile (§ 24) |

Sortierung: rot vor gelb vor normal, darin das Älteste zuerst.

**Wer sieht was** – ohne neue Rolle: Inhaber (und Notzugang) sehen Freigaben, alles Rote und eigene
fällige Aufgaben; Sprungfelder zeigen, was im Laden, bei der Website und im Büro offen ist (`?sicht=laden`,
`website`, `buero` – Freigaben, neue Aufträge, Hausverwaltungen; seit 2026-11-11 gilt Laden + Website + Büro = Alles;
nur für den Inhaber umschaltbar). Mitarbeiter sehen „Laden" (Kunden- und
Einkaufsschritte, eigene und freie Team-Aufgaben) – oder „Website", wenn die Mehrheit ihrer offenen,
zugewiesenen Aufgaben in `TECHNISCHE_BEREICHE` liegt (`sichtFuer()`). Der Server gibt dafür je Aufgabe
`technisch` und `darfAendern` mit (`operations/lib/organisation.mjs`).

Der Datenstand steht als kleine Zeile unter den To-dos. Ein `letzterFehler`, der älter ist als der
letzte erfolgreiche Stand derselben Quelle, zählt nicht mehr als Warnung (`leseAktualisierungsstand()`
wendet `ohneUeberholtenFehler()` schon beim Lesen an).

**Muster nachfassen** (seit 2026-10-10; Inhaberentscheidung: der Verkauf im Laden fasst nach). Eigene
Karte unter dem Datenstand, in den Sichten „Laden" und „Alles" (nicht „Website"); die offenen Kunden
zählen bei „N offene To-dos" mit. Abgeleitet in `docs/ai-dashboard/lib/muster-nachfassen.mjs`
(`tests/muster-nachfassen.test.mjs`) aus `/api/kunden/bestellungen` samt Zeitleiste – nichts wird
zusätzlich gespeichert:

| Stufe | Regel |
|---|---|
| Erste Nachfrage | Musterbestellung (nicht Test, nicht storniert, nicht abgeschlossen, kein Ergebnis), verschickt bzw. übergeben vor 4 bis 30 Tagen, noch nicht nachgefasst |
| Erinnerung | genau einmal nachgefasst, vor 10 bis 30 Tagen; nach der zweiten Nachfrage nicht mehr |
| Erledigt | nachgefasst in den letzten 7 Tagen, mit wer und wann |

Kontaktweg: E-Mail; Telefon nur bei Rückrufwunsch („Beratung gewünscht"), sonst ein Hinweis. Der Knopf
„Erledigt – nachgefasst" ist der Zeitleisten-Schritt `nachgefasst` (POST `/api/einkauf/auftragsstatus`,
`aktion: "schritt"`), der wer und wann in `auftragsverlauf.json` festhält. Der Textvorschlag kommt aus
`GET /api/kunden/muster-texte`: der Server liest `$TP_PRIVAT_DIR/muster-nachfassen-texte.md` (Vorlage des
Inhabers, Abschnitte „Text 1" und „Erinnerung" mit `**Betreff:**`). Eingesetzt werden Kundenname, der
Name der angemeldeten Person und die festen Shop-Links (Muster, Liefer- & Verlegeservice); eine Zeile mit
einem Platzhalter, der sich nicht sicher füllen lässt (z. B. `{Link Produkt}`), fällt weg. „E-Mail
öffnen" ist ein `mailto:`-Link – gesendet wird nichts. Fehlt die Vorlage, bleiben Liste und Knopf, nur
ohne Textvorschlag. Seit 2026-10-16 verschickt ein täglicher Lauf die Mails selbst (Abschnitt 23);
der Klick bleibt für Ausnahmen und solange das Postfach nicht eingerichtet ist.

**Muster nachfassen und „Wer wartet auf was“** (seit 2026-10-12): Ein Musterauftrag mit fälliger Nachfrage
steht unter „Wir sind dran“ („Muster nachfassen“), nicht mehr zugleich unter „Kunde ist dran“
(`werWartet(…, { nachfassen })` in `lib/todos.mjs`, die orderIds kommen aus `musterNachfassen()`). Nach
„Erledigt – nachgefasst“ wandert er zurück zum Kunden.

**Kunden nach Produkt fragen – Tagesliste und Morgenmail** (seit 2026-12-08, Inhaber: „aktiv starten“): oben im Reiter
die Suche (Parameter `aq`, Name in beliebiger Reihenfolge ohne Akzente oder Bestellnummer mit/ohne `#`,
`sucheFragen()`), darunter **Heute fragen** mit 2 bis 5 Kunden (`heuteFragen()` in `lib/muster-anrufe.mjs`, ohne eigene
Ablage: wer heute schon ein Ergebnis bekam, bleibt abgehakt stehen und belegt einen Platz, die übrigen füllen die
nächsten Offenen – Rückrufwunsch, anrufbar, wieder fällig, frischeste Muster). Je Kunde sieben Ein-Klick-Ergebnisse
(`SCHNELL_ERGEBNISSE`, Wiedervorlage aus dem Ergebnis) und „Anderes / Notiz …“ (bisheriger Dialog). Die volle Liste
steht eingeklappt darunter, die automatischen Nachfrage-Mails ganz unten. Menüzahl = noch offene der Tagesliste.
Morgenmail: `operations/lib/kunden-fragen-mail.mjs`, vom Dienst alle 15 Minuten angestoßen (`kundenFragenMail()` in
`scripts/dashboard-api.mjs`, nicht in der Prüfkopie), Mo–Fr ab 8 Uhr höchstens einmal je Tag an `an` aus
`sekretaer/kunden-fragen.json` bzw. `verkaufAn` der Rechnungsprüfung. Ohne `"aktiv": true` nur Vorschau im Journal
`sekretaer/kunden-fragen-mails.json`; Reservierung vor SMTP, „unklar“ wird nie wiederholt.

**Kunden nach Produkt fragen** (seit 2026-11-05, im Menü direkt unter Packstation, Route `#/kunden?tab=anrufe`): Ziel ist zu erfahren, warum aus Mustern selten
Käufe werden. `lib/muster-anrufe.mjs` rechnet aus den Bestellzeilen, wer dran ist: Muster seit mindestens
5 Tagen beim Kunden, je Kunde eine Zeile, nicht abgeschlossen, nicht auf der Stoppliste, nicht „Möchte keine
Anrufe“. Ergebnis und Notizen liegen in `$TP_PRIVAT_DIR/muster-anrufe.json` (`operations/lib/muster-anrufe.mjs`,
in der Tagessicherung), `GET/POST /api/kunden/muster-anrufe`. Ein Ergebnis schreibt auch die Zeitleiste:
„kein Interesse“ bzw. „Kunde hat bestellt“ beenden die Nachfrage-Mails, ein Gespräch zählt als „nachgefasst“.
Nach 3× „Nicht erreicht“ ist Schluss. Oben zählt die Seite die genannten Gründe (je Kunde die letzte Aussage).
Zwei Spalten: mit und ohne Telefonnummer. Die Sperre `ANRUF_NUR_MIT_RUECKRUFWUNSCH` (§ 7 UWG, siehe oben) liefert
auf `true` die Nummer nur bei Rückrufwunsch; am 2026-11-05 im Chat aufgehoben, die rechtliche Klärung steht aus. Die Rückfrage-Mail ist
ein `mailto:`-Link, gesendet wird von Hand, sie läuft nicht über den pausierten Versandlauf.
Unter den Gründen steht zugeklappt „Vermutungen und Ideen“ (`lib/muster-ideen.mjs`): feste Texte im Repository,
die Zahlen dazu (`kennzahlen`) rechnet der Server zur Laufzeit aus den Bestellzeilen und der Musterwirkung.

### 9b. Kunden „Zu tun“: der nächste Schritt kommt aus der Zeitleiste (seit 2026-10-12)

`/api/kunden/faelle` hängt an jede Bestellzeile den nächsten Schritt der Zeitleiste
(`zeitleisteSchritt`, `operations/lib/auftragsverlauf.mjs`); `naechsterSchritt()` in
`operations/lib/kundenfaelle.mjs` nimmt dann dessen Text. Vorher entschied allein der Shopify-Versandstatus:
17 Fälle hießen „Versenden – bezahlt, noch nicht raus“, obwohl 9 Muster längst beim Kunden und 8 beim
Lieferanten bestellt waren.
Als bezahlt zählt dabei wie in den To-dos auch „teilweise erstattet“ (seit 2026-12-30, Issue #3623): vorher fiel
eine teilweise erstattete Bestellung mit offenem Rest hier auf „Nichts offen“ oder nannte nur, was fehlt.

| Zeitleiste | Dringlichkeit in „Zu tun“ |
|---|---|
| wir dran, fällig seit < 3 Tagen | bald |
| wir dran, fällig seit ≥ 3 Tagen | sofort |
| Lieferant: nachhaken (≥ 7 Tage) | bald |
| Lieferant: Problem (≥ 14 Tage) | sofort |
| Lieferant oder Kunde dran, Frist läuft | nicht in der Liste; gezählt als `wartend` („N weitere Kunden warten nur auf Lieferant oder Kunde“); in der Karte eines Kunden mit anderem To-do als „Lieferant/Kunde ist dran: …“ |

Unbezahlte Bestellungen behalten „Noch nicht bezahlt“ (die Zeitleiste kennt keine Zahlung); ist die
Zeitleiste abgeschlossen, bleibt nur, was sonst fehlt (Maßprüfung, Großhändler-ID). Steht die Ware im
Auftragsfluss auf „An Kunden raus“, Shopify kennt aber keine Sendung, heißt es nur noch als Hinweis „In
Shopify noch nicht als versendet gebucht“ – in der Fallkarte, als `versandHinweis` der Bestellzeile und in der
Spalte „Versand“ der Bestellliste („in Shopify nicht gebucht“); „Noch nicht versendet“ unter „Was fehlt“
entfällt dann. Seit 2026-10-13 bucht „raus“ selbst in Shopify (Abschnitt 17): mit Vermerk „gebucht“ entfällt
der Hinweis, auch wenn der Bestellexport noch den alten Stand zeigt; ist die Buchung gescheitert, heißt er
„Versand in Shopify nicht gebucht – in der Bestellung nachholen“.

**Gesperrte Muster und Rot (seit 2026-11-06, #1996).** `zeitleisten()` im Server reicht die Mustersperre
(`mustersperre.json`, dieselbe Liste wie `gesperrteMuster`) als `gesperrtFuer` an `zeitleistenFuerModell()`.
Ist in einem Musterauftrag ein gesperrtes Muster noch nicht bei uns, heißt der nächste Schritt vor
„bestellen“ und vor „beim Lieferanten“ **„Muster kommt nicht – Kunde informieren (x von y Mustern)“** mit
Link in die Packstation (`mpbereich=klaeren`) – wie das To-do auf Heute. Jeder Schritt trägt `rot`
(lib/ampel.mjs): gesperrt, ab 14 Tagen beim Lieferanten, bestätigter Liefertermin vorbei, Wareneingang
bzw. Fehlmenge klären. `kundenfaelle.mjs` setzt daraus und aus der Bestellampel („Zuerst klären“) `rot` je
Punkt und Fall; nur dann trägt die Fallkarte den roten Rand (`fall-sofort`). „sofort“ bleibt als Wort, der
Reiter heißt „Zu tun · n sofort“. Eine kaputte Sperrablage lässt die Zeitleisten ohne Sperre laufen.

## 10. Datenaktualisierung (seit 2026-09-23)

Lexikon, Bestellübersicht und Kennzahlen sind Momentaufnahmen unter `$TP_PRIVAT_DIR` (Abschnitt 8/9) und
veralten, sobald sich im Shop etwas ändert. `operations/scripts/aktualisieren.mjs`
(`npm run daten:aktualisieren`) erneuert alle drei in einem Lauf – Details, Aufruf und Zugang stehen in
`operations/README.md`, Abschnitt „Aktualisierung (alle Datenquellen in einem Lauf)".

Jeder Teil läuft unabhängig (ein Fehler in einem verhindert die anderen nicht) und schreibt sein Ergebnis
nach `$TP_PRIVAT_DIR/aktualisierung.json`:

```json
{
  "aktualisiertAm": "2026-09-23T06:00:12.000Z",
  "teile": {
    "lexikon": { "zeitpunkt": "2026-09-23T06:00:03.000Z", "dauerMs": 41231, "erfolg": true, "anzahl": 412, "meldung": null },
    "bestellungen": { "zeitpunkt": "2026-09-23T06:00:07.000Z", "dauerMs": 3877, "erfolg": true, "anzahl": 118, "meldung": "3 Seite(n) · 22/24 Quellvarianten der Muster geladen" },
    "kennzahlen": { "zeitpunkt": "2026-09-23T06:00:12.000Z", "dauerMs": 2011, "erfolg": true, "anzahl": 63, "meldung": null }
  }
}
```

Schlägt ein Teil fehl (kein Zugang, API-Fehler), bleibt die vorhandene Ausgabedatei dieses Teils
unverändert stehen – lieber ein alter, erkennbar datierter Stand als gar keine Daten. `aktualisiere()`
übernimmt beim nächsten Lauf den Stand der Teile, die diesmal nicht liefen (`--nur`), statt sie zu löschen.

Der Endpunkt `/api/aktualisierung` (`scripts/dashboard-api.mjs`, Funktion `aktualisierung()`) liest diese
Datei, rechnet je Teil das Alter aus und markiert `veraltet: true` ab 24 Stunden. Die Startseite „Heute"
und „Insights" zeigen das in der Kachel „Systemgesundheit" (`docs/ai-dashboard/bausteine/aktualisierung.mjs`,
`aktualisierungHealth()`): eine Zeile je Datenquelle mit „Stand: …" und, wenn veraltet oder fehlgeschlagen,
dem Hinweis „Daten veraltet – bitte `npm run daten:aktualisieren` ausführen." Wie beim Einkauf-Bereich nur
im lokalen Modus sichtbar (`capabilities.mode === 'local'`) – die Rohdaten bleiben privat.

Täglich automatisch: eine geplante Aufgabe in Claude Desktop (`~/.claude/scheduled-tasks/`, siehe
`operations/README.md`) ruft `npm run daten:aktualisieren` auf einem eingeschalteten Rechner mit Zugang in
`.env.local` auf. War der Rechner zum geplanten Zeitpunkt aus, läuft schlicht nichts – die Alters-Anzeige im
Dashboard macht das sichtbar (kein stiller Fehlschlag), und der nächste manuelle oder geplante Lauf holt
den Stand nach.

**Bestellungen ohne festes Limit (seit 2026-09-23):** `fetchOrdersRelevant`
(`operations/sync/orders.mjs`) holt vollständig paginiert alle Bestellungen der
letzten 90 Tage (`created_at`) ODER alle noch nicht vollständig erfüllten
(`fulfillment_status:unfulfilled`/`:partial`), unabhängig vom Alter – ersetzt
die vorherige Regel „letzte 50 Bestellungen nach `updatedAt`". Details der
Abgrenzung und der Ratenlimit-Wartung (`wartenBeiThrottle`) stehen in
`operations/README.md`.

**Knopf „Jetzt aktualisieren“ (seit 2026-10-12):** Bricht der Lauf selbst ab (Absturz, Zeitlimit von
10 Minuten), behält der Server das Ergebnis als `letzterKnopfLauf: { seit, bis, fehler }` in
`/api/aktualisierung` und `/api/aktualisierung/status`. Die Oberfläche meldet dann „abgebrochen“ statt
„abgeschlossen“ und zeigt im Systemzustand eine Zeile, bis ein späterer Lauf die Daten erneuert hat.
Scheitern nur einzelne Quellen (Exit 1 nach vollständigem Bericht), ist das kein Abbruch – das steht je
Quelle wie bisher.

**Aufgabendaten im Dienst (seit 2026-10-12):** `issues.json` wurde im Dienst nur beim Start, nach einer
Schreibaktion und auf „Jetzt synchronisieren“ neu gebaut. Jetzt zusätzlich alle
`TP_DASHBOARD_NEUBAU_MINUTEN` (Standard 10, `0` = aus), nie überlappend: läuft schon ein Neubau, fällt der
Takt aus; kommt eine Schreibaktion während eines Neubaus, folgt genau ein weiterer. Der Datenstand-Chip
zeigt bei einem Stand von einem anderen Tag das Datum mit („10.10. 09:00“).

**Häufiger als täglich:** `operations/scripts/sync-dienst.mjs`
(`npm run daten:sync-dienst`) führt `aktualisieren()` in einer Dauerschleife
aus statt über eine geplante Aufgabe – Intervall `TP_SYNC_INTERVALL_MINUTEN`
(Standard 10 Minuten), damit eine am Nachmittag eingegangene Bestellung nicht
erst am nächsten Morgen im Control Center sichtbar wird. Das Lexikon läuft nur alle 30, der Lagerbestand alle 60 Minuten mit
(`TP_SYNC_LEXIKON_MINUTEN`, `TP_SYNC_BESTAND_MINUTEN`); der Bestand allein kostete vorher rund 90 von 100
Sekunden je Lauf. Bestellungen im kurzen Takt nur, wenn sich etwas geändert hat, voll alle 30 Minuten
(`TP_SYNC_VOLL_MINUTEN`); während eines Laufs steht `sync-lauf.json`, auf das die Shopify-Schreibdienste
kurz warten (operations/README.md). Jede Zeile im Sync-Protokoll beginnt mit der Uhrzeit. Läuft entweder von
Hand in einem Terminal oder dauerhaft über die launchd-Vorlage
`operations/launchagents/net.teppich-paradies.sync.plist.vorlage`. Ohne Zugang
(`SHOPIFY_ADMIN_TOKEN`/Client-Credentials) startet der Dienst nicht still –
er meldet das Fehlen und beendet sich. Details in `operations/README.md`,
Abschnitt „Sync-Dienst".

## 11. Anreicherung aus Lieferantenseiten (seit 2026-09-24)

Nachbau von zwei zuvor nur lokal liegenden Python-Skripten als getesteter
Teil des Repositorys: `operations/lib/lieferantenseiten.mjs` (Zuordnung
Attributtabelle → Metafeld, Einheiten, Metaobjekt-Zuordnung nur bei exakter
Entsprechung, „nie überschreiben"), `operations/scripts/anreicherung.mjs`
(`npm run daten:anreichern`, Plan/Rollback/offen/Batches, standardmäßig nur
planend – erst `--schreiben` schreibt) und
`operations/scripts/lieferantenseiten-holen.mjs`
(`npm run lieferantenseiten:holen`, höflicher Abruf – eine Seite je 120 s,
fortsetzbar). Details, Ein-/Ausgabedateien und Sicherheitsregeln stehen in
`operations/README.md`, Abschnitt „Anreicherung aus Lieferantenseiten". Kein
neuer Dashboard-Bereich – die geplanten Werte landen wie gehabt unter
`$TP_PRIVAT_DIR/anreicherung/`, nie im Repository.

## 12. Aufbau der Oberfläche in Modulen (seit 2026-10-01)

`docs/ai-dashboard/app.js` war bis dahin eine Datei mit rund 5100 Zeilen; an ihr trafen sich alle
parallel arbeitenden Sitzungen. Sie ist jetzt der Einstieg in native ES-Module – weiterhin ohne
Build-Schritt, ohne Framework, ohne neue Abhängigkeit. Verhalten, Texte, Routen und Rollenprüfung
(`ANSICHT_ROLLEN`, `darfAnsicht` in `kern/router.mjs`) sind unverändert.

| Ordner | Inhalt | darf importieren aus |
|---|---|---|
| `kern/` | Zustand, Helfer, API-Zugriff, Sitzung, Router, Daten, Zeichnen | `kern/`, `lib/` |
| `bausteine/` | was mehrere Ansichten teilen | `kern/`, `lib/`, `bausteine/`; `aktualisierung.mjs` und `palette.mjs` zusätzlich aus Ansichten |
| `ansichten/` | eine Datei je Route, Teilmodule im gleichnamigen Ordner | alles darunter, andere Ansichten nur wo fachlich nötig |
| `ereignisse.mjs`, `app.js` | Verdrahtung | alles |

Dateiliste und „wo dockt etwas Neues an" stehen in `docs/ai-dashboard/README.md`, Abschnitt
„Aufbau der Oberfläche"; `tests/aufbau.test.mjs` prüft die Regeln.

**Auslieferung.** `handleStatic()` in `scripts/serve-dashboard.mjs` liefert jede Datei unterhalb von
`docs/ai-dashboard/` aus (keine Pfadliste, Ausbrüche nach oben werden abgewiesen), `.mjs` und `.js`
als `text/javascript`, alles mit `Cache-Control: no-store`. Einen Service Worker gibt es bewusst
nicht (`index.html`), das PWA-Manifest nennt nur Icons. Für die Module war deshalb keine Änderung am
Server nötig; `tests/server.test.mjs` hält MIME-Typ und `no-store` für jedes Modul fest. Im
Netzmodus verlangt jede Moduldatei die Sitzung – Modul-Skripte derselben Herkunft schicken das
Cookie mit.

**Ladezeit.** Statt einer Anfrage sind es viele kleine (gemessen 22.12.2026 auf „Heute“: 186 Module);
über Tailscale am Handy kostet die Importkette einige Umläufe mehr. Falls das spürbar wird:
`<link rel="modulepreload">` in `index.html` – bewusst noch nicht eingebaut, weil die Liste eine neue
gemeinsame Datei wäre.

**Stylesheets in einem Abruf (seit 2026-12-22).** `index.html` führt weiter je Datei eine `<link>`-Zeile
(`app.css`, `stile/*.css`) – das ist die eine Liste und gilt unverändert, wenn die Datei ohne Server
geöffnet wird. `handleStatic()` liefert daraus eine einzige Zeile (`mitStilBuendel()`) und unter
`/stile-gebuendelt.css` alle Dateien hintereinander in derselben Reihenfolge (`stilBuendel()`, bei jedem
Abruf frisch gelesen, kein Build, `no-store` wie alles). Vorher 25 Abrufe bei jedem Öffnen, jetzt einer.
Die Einzeldateien bleiben abrufbar (eine vor dem Update geöffnete Seite lädt sie weiter).
`tests/server.test.mjs` prüft Vollständigkeit, Reihenfolge und ausgeglichene Klammern je Datei.

**Arbeitsdaten beim Start nur einmal (seit 2026-12-22).** `app.js` fragt `/api/aktualisierung/status`
vor dem ersten Zeichnen (neben `issues.json`, höchstens 1,5 s Wartezeit). Kommt der Stand an, bevor eine
Arbeitsquelle geladen oder unterwegs ist, gilt er als Ausgangspunkt (`lib/arbeitsdaten.mjs`): alles
danach Geholte ist mindestens so neu. Vorher kam der erste Stand nach den ersten Antworten an und holte
alle schon geladenen Quellen ein zweites Mal (Bestellungen, Auftragsstatus, Packliste – zusammen mehrere
MB). Der eigene Abruf `/api/aktualisierung` entfällt dabei, weil der Stand schon da ist. Ist die Seite
beim Start verdeckt oder der Abruf langsam, bleibt es beim bisherigen sicheren Nachladen.

## 13. Sonderposten und „Im Laden verkauft“ (seit 2026-10-08)

Reststücke und Einzelstücke sind Shopify-Produkte mit `productType` „Sonderposten“, genau einer Variante
(SKU `SP-xxxx`) und geführtem Bestand 1 am einzigen Standort. Wird ein Stück im Laden verkauft, muss es
online sofort aus dem Verkauf – sonst bestellt es jemand ein zweites Mal. Konzept: Branch
`feature/weiterentwicklung-sonderposten`, `docs/weiterentwicklung/sonderposten.md`, Abschnitt 6 (Weg B).

**Live statt Export.** Anders als die übrigen Quellen (Abschnitt 10) liest `GET /api/sonderposten/liste`
bei jedem Aufruf direkt aus Shopify (`operations/lib/sonderposten.mjs`, `leseListe`) – wer „verkauft“
klickt, muss den Bestand von jetzt sehen. Zugang wie überall: `operations/sync/zugang.mjs`
(`erzeugeProxy`), einmal je Serverprozess aufgebaut. Ohne Zugang derselbe Hinweis wie bei fehlenden
Exporten. Die Vorlage (SKU `SP-0000` oder Titel „VORLAGE …“) und archivierte Stücke erscheinen nie.

**Buchen** (`POST /api/sonderposten/verkauft`, Rolle `mitarbeiter` oder `inhaber`, „lesen“ 403):

1. Produkt neu lesen; die IDs aus dem Browser werden nur abgeglichen, nie geglaubt.
2. Nur bei geführtem Bestand genau 1 **und** gesperrtem Überverkauf (`inventoryPolicy: DENY`) weiter,
   sonst 409 – nichts geschrieben. Mit `CONTINUE` bliebe das Stück bei Bestand 0 online bestellbar; die
   Liste zeigt dann keinen Knopf, sondern „„Verkauf bei Nichtverfügbarkeit fortsetzen“ ist an – in Shopify
   ausschalten“ (Review 2026-10-09).
3. `inventorySetQuantities` (`available` → 0, `reason: correction`,
   `referenceDocumentUri: tp://laden-verkauf/<SKU>/<Zeit>`) mit `changeFromQuantity: 1` – zwei
   gleichzeitige Klicks buchen nicht doppelt – und `@idempotent` (ab API 2026-04 Pflicht).
   **Antwortverlust:** Kommt auf die Mutation keine Antwort (Netz, Zeitlimit, 5xx), kann Shopify sie
   trotzdem ausgeführt haben. Der Server liest dann erneut: Bestand 0 → gebucht, weiter mit Schritt 4;
   Bestand 1 → 502 „nicht angekommen“; sonst 504 „unklar, Bestand prüfen“ samt Protokolleintrag
   `sonderposten-im-laden-verkauft-unklar`. „Nichts gebucht“ sagt der Server nur, wenn Shopify abgelehnt hat
   oder die Mutation gar nicht gesendet wurde.
4. Erst danach `metafieldsSet`: `verkauft_am` (jetzt), `verkauft_von` (Anzeigename aus der Sitzung),
   `verkauft_kanal` = „Laden“. Scheitert schon Schritt 3, bleiben die Felder unberührt.
5. Protokolleintrag `sonderposten-im-laden-verkauft` (`$TP_PRIVAT_DIR/protokoll.jsonl`).
6. Gegenprobe: Produkt erneut lesen, Bestand und Felder im Ergebnis – `userErrors: []` ist kein Beleg.
   `ok` heißt Bestand 0 **und** online gesperrt (geführt, `DENY`). Scheitert nur das Lesen, ist die Buchung
   trotzdem erfolgt: Antwort 200 mit `gegenprobe: "fehlgeschlagen"`, nie ein Fehler.

**Rückmeldung im Browser** (`lib/sonderposten.mjs`, `meldungNachBuchung`): Kommt vom Dashboard keine
Antwort, heißt es „Ob der Verkauf gebucht wurde, ist unklar – Liste neu laden und Bestand prüfen“, nie
„nichts gebucht“. Ein erneuter Klick kann nicht doppelt buchen (Schritt 1 und 3).

**Recht.** Dafür braucht der Zugang `write_inventory` (Bestand) und `write_products` (Felder),
festgehalten als `SCHREIB_BEREICHE` in `sync/zugang.mjs` und in der Bereichszeile in
`operations/README.md`. Fehlt `write_inventory`, antwortet der Server 403 mit „Bestand kann nicht geändert
werden: dem Control Center fehlt das Shopify-Recht write_inventory …“ und schreibt nichts. Freischalten macht
nur der Inhaber im Dev Dashboard **und** danach im Shop-Admin (Einstellungen → Apps → TP Operations →
„App öffnen“ → neue Berechtigungen bestätigen); erst dann trägt der Token das Recht. Der Dienst hält seinen
Token im Speicher – nach der Freischaltung neu starten. Erteilt seit 2026-10-12 (Version `tp-operations-4`).

**Wer hat verkauft?** Mit persönlichem Konto (Kürzel in `benutzer.json`) kommt der Name aus der Sitzung, nie
aus der Anfrage. Im gemeinsamen Zugang (Einzelpasswort; die Sitzung meldet `{name: 'Inhaber', kuerzel: null}`)
fragt der Dialog „Wer hat verkauft?“ – Pflicht, ohne Vorbelegung, zuletzt benutzte Namen nur als Vorschlag
(`localStorage`, je Gerät). Der Server verlangt den Namen dann (400 `name-fehlt`, kein Shopify-Aufruf),
schreibt ihn in `verkauft_von` und als Benutzer ins Protokoll, mit dem Vermerk „Name im gemeinsamen Zugang
angegeben“. Grund: Inhaber 2026-10-10 – im Laden bucht die gerade verkaufende Person.
Deshalb steht „Sonderposten“ seit 2026-11-06 auch im Menü der Rolle `mitarbeiter` (vorher nur über
die Adresse erreichbar). Mitarbeiter sehen „Im Laden verkauft…“ und „Ladenverkauf buchen…“;
„Restlänge eintragen…“ bleibt Inhabersache (Knopf ausgeblendet, `sonderposten/bestand` in
`NUR_INHABER`). Kommt trotzdem ein 403 ohne Shopify-Grund, sagt die Meldung „… Am Bestand wurde
nichts geändert.“

**Restrollen (seit 2026-10-12, Inhaber).** Rollenware mit Produkt-Tag `sonderposten` und Rollenbreite
(`custom.rollenbreite`, Variante vor Produkt), deren Bestand Shopify in ganzen m² führt – z. B. Passion
Yasmin. Die Liste fragt `(product_type:Sonderposten OR tag:sonderposten)`; Produkte mit dem Tag, aber ohne
Rollenbreite (das Maßprodukt derselben Rolle) erscheinen nicht, weil sie keinen eigenen Bestand haben. Der
Knopf öffnet „Von der Rolle verkauft“: Eingabe der abgeschnittenen Länge in m, immer über die volle
Rollenbreite (ein Teppich 2 × 3 m verbraucht 2 m der 4-m-Rolle). Server (`verkaufeVonRolle`): neu lesen,
Rolle/Bestand geführt/`DENY`/Item-ID prüfen, m² = Länge × Breite in cm gerechnet und auf ganze m²
aufgerundet, mehr als der Rest → 409. Dann `inventorySetQuantities` auf Bestand − m² mit
`changeFromQuantity` = gelesener Bestand und `@idempotent`, Antwortverlust wie oben über erneutes Lesen
geklärt, `referenceDocumentUri: tp://laden-verkauf/<handle>/<Zeit>?laenge_cm=…&qm=…`. Keine
`verkauft_*`-Felder (die Rolle bleibt im Shop, solange etwas da ist); Spur ist der Protokolleintrag
`sonderposten-rolle-im-laden-verkauft` („3,5 m = 14 m² · Bestand 80 → 66 m²“). Fehlt `write_inventory`,
sagt der Dialog, wie man bis dahin in der Shopify-App abzieht. Der Dialog rechnet dieselbe Regel vorher an
(`lib/sonderposten.mjs`, `rollenRechnung`; ein Test hält Browser und Server gleich). Der Shop zeigt den Rest
unter dem Preis aus demselben Bestand (`blocks/tp-aktion-hinweis.liquid`, `snippets/tp-rollenrest.liquid`).

**Gemessene Restlaenge (2026-10-23, #1643).** Im vorhandenen Rollenbereich erfasst der Inhaber
die physisch gemessene Laenge einer einzelnen, durchgehenden Rolle. `POST /api/sonderposten/bestand`
verlangt genau eine bestandsgefuehrte, nicht ueberverkaufbare m²-Variante mit festem Laengenlimit.
Der Dialog zeigt Rollenbreite, physischen/freien Bestand und gebundene, reservierte und sonst
zurueckgehaltene Mengen. Sobald eine davon nicht lesbar oder ungleich 0 ist, bleibt die Inventur
gesperrt; getrennte Reststuecke werden nie zu einer durchgehenden Rolle addiert.

Laenge (0 bis 100 m, Zentimeter) × feste Rollenbreite wird auf volle m² **abgerundet**. Erfasst wird
`on_hand`, nicht `available`: eine nach dem Lesen entstandene Onlinebindung bleibt von Shopify
abgezogen. Der Server liest frisch, vergleicht Item-ID und den vorher angezeigten physischen
Bestand und setzt mit `changeFromQuantity` und einer stabilen UUID je Dialog. Gleichzeitige
physische Bestandsaenderungen werden abgelehnt; Antwortverlust bleibt „unklar“. Protokoll und
Gegenprobe nennen den Vorgang und unterscheiden physisch von frei verfuegbar. Ein unlesbares
oder abweichendes Ergebnis wird nie als bestaetigte Korrektur gemeldet.

Die Rollenabbuchung im Laden ist **vor Zahlung und Zuschnitt** zu bestaetigen. Erst danach den
Verkauf abschliessen; bei unklarer Antwort erst den Bestand pruefen. Eine SumUp-Buchung allein
aendert diesen Shopify-Bestand nicht. Faellt der Ladenverkauf anschliessend aus, prueft der
Inhaber den physischen Bestand und korrigiert ihn ueber denselben Inventurdialog. Das ist keine
automatische Kassenanbindung und keine zweite Lagerverwaltung.

API-Nachweis: [Bestandszustaende](https://shopify.dev/docs/apps/build/orders-fulfillment/inventory-management-apps/manage-quantities-states),
[on_hand mit atomarer Gegenpruefung](https://shopify.dev/docs/api/admin-graphql/2026-10/mutations/inventorySetQuantities).

Die Bestandslaenge ist kein Nachweis fuer eine einzelne bestellbare Warenkorbmenge: 20 m werden
bei 4/5 m Breite korrekt als 80/100 Einheiten angefragt. Ein separat in Shopify eingestelltes
[Add-to-cart limit](https://help.shopify.com/en/manual/checkout-settings/add-to-cart-limit)
kann diese Menge trotzdem begrenzen (Shopify setzt bei kleinen Shops standardmaessig 50).
Vor dem Start den aktuellen Checkout-Wert lesend pruefen; weder Bestandseinheiten umbauen noch
Checkout-Einstellungen ohne eigenen Auftrag aendern.

**QR-Etikett und Laden-Stand (seit 2026-11-06, Inhaber: Laden und Shop immer synchron).**
Jede Rolle hat den Knopf „QR-Etikett drucken…“ (Niimbot B1 50 × 50, freier Aufkleber aus
`lib/freie-etiketten.mjs` mit QR). Der Code führt auf `#/sonderposten?rolle=<Produktnummer>`:
die Ansicht zeigt nur diese Rolle und öffnet „Ladenverkauf buchen“ einmal von selbst. Die Adresse
ist die, unter der das Dashboard gerade offen ist; am Mac selbst (127.0.0.1) nimmt sie die
`netzAdresse` aus der Liste, also den ersten Namen aus `TP_DASHBOARD_EXTRA_HOSTS` als https
(`tailscale serve`). Ohne beides druckt der Dialog nicht. Ein Handy braucht Tailscale oder das
Firmennetz und eine Anmeldung - der QR-Code selbst gibt keinen Zugang.
`/api/sonderposten/liste` liefert zusätzlich `ladenStand` (`ladenStandAusProtokoll`): Ladenbuchungen
der letzten 30 Tage, letzte Buchung, letzte Nachmessung (vor dem Protokoll: Messung vom 28.10.2026)
und ob das Nachmessen fällig ist (30 Tage). Daraus zeigt „Heute“ (Shop-Übersicht und „Im
Hintergrund“) die Zeile „Restrollen“, Bernstein nur bei fälligem Nachmessen. Unlesbares Protokoll:
`ladenStand: null`, die Zeile nennt dann nur den Bestand.

**Tests** sprechen nie echtes Shopify: `tests/_testumgebung.mjs` blendet `.env.local` und die
`SHOPIFY_*`-Variablen aus, die Tests reichen eine Attrappe (`operations/tests/sonderposten-attrappe.mjs`)
über `createApi({ shopifyZugang })` bzw. `ersetzeShopifyZugang()` in `serve-dashboard.mjs` hinein.

## 14. Ansicht „Social Media" (seit 2026-10-12)

`#/social` (`ansichten/social.mjs`, `lib/kampagnenlink.mjs`, `stile/social.css`) bündelt die Links,
die man für Social Media braucht. Für die Rolle „lesen“ ist sie ausgeblendet (`data-nicht-lesen`).

- **Foto-Upload fürs Team:** `GET /api/social/zugaenge` liefert je aktivem Zugang des Social-Moduls
  (`$TP_PRIVAT_DIR/social/upload-zugaenge.json`) eine Zeile; Rolle „lesen“ bekommt 403, auch lesend.
  Das Social-Modul speichert nur den Hash des Links. Den kopierbaren Klartext legt
  `POST /api/social/link-neu` (nur Inhaber) beim Anlegen in `social/upload-links.json` ab (Rechte 600) –
  ein gemerkter Link erscheint nur, solange sein Zugang aktiv ist. Ein neuer Link für einen vorhandenen
  Namen sperrt den alten nicht. „Sperren“ (`POST /api/social/sperren`, nur Inhaber) sperrt wie
  `npm run social -- zugang sperren` alle Links eines Namens und löscht den gemerkten Klartext. Die Adresse davor ist `SOCIAL_UPLOAD_BASIS_URL` aus `social/zugang.env`.
- **Kampagnen-Link:** reines Frontend. Ziel nur auf `teppich-paradies.net`, Kanal → `utm_source`/`utm_medium`
  (social, email, print; Art „Anzeige“ → paid), Kampagnenname klein mit Bindestrichen, Art → `utm_content`.
- **Weitere Links:** Social-Zentrale auf demselben Host, Port 8020; Instagram- und Facebook-Profil.

## 15. „Fehler melden“ und Weitergabe an die Werkbank (seit 2026-10-12)

Mitarbeiter melden im Control Center, was nicht funktioniert; die Technik (Inhaber und Shop-Mitarbeiter)
arbeitet die Meldungen in der **Werkbank Shop & Technik** ab, einem privaten claude.ai-Artefakt. Der
Server kann die Werkbank nicht erreichen (kein Schlüssel, keine API) – die Brücke ist ein geplanter
Claude-Lauf.

```
Knopf „Fehler melden“ ──POST /api/fehler/melden──> $TP_PRIVAT_DIR/fehlermeldungen.json      (nur der Server schreibt)
                                                          │
Mac-Dienst fehler-vorpruefung (alle 15 Min., ohne KI): einreihen ──> $TP_PRIVAT_DIR/fehlermeldungen-warteschlange.json
   (jede Meldung genau einmal; Schreiben in die Werkbank darf der Dienst NICHT, Issue 2950)
Lauf MIT Freigabe (App-Aufgabe werkbank-claude-auftraege) oder Sitzung mit Mensch:
   npm run -s fehler -- offen  ──>  fertige Eintraege  ──>  ArtifactData: items/F-001 anlegen (art "fehler", prio 1, phase heute)
   npm run -s fehler -- uebernommen F-001           (hakt ab, Melder sieht „Bei der Technik“)
Rueckmeldung (unveraendert, nur Lesen, laeuft im Dienst-Lauf):
   ArtifactData query (art == fehler, out_dir) ──> npm run -s fehler -- werkbank-stand --ordner …
                                                          │
                                   $TP_PRIVAT_DIR/fehlermeldungen-abgleich.json              (nur der Abgleich schreibt)
                                                          │
GET /api/fehler/liste ──> Dialog zeigt „Gemeldet“ / „Bei der Technik“ / „Behoben“ + Ergebnis aus der Werkbank
```

- **Wer darf:** melden darf jede angemeldete Rolle, auch „lesen“ (einzige Ausnahme von deren Schreibsperre
  in `serve-dashboard.mjs`) – eine Meldung ändert keine Betriebsdaten. Name und Kürzel kommen aus der
  Sitzung. Die Liste zeigt Mitarbeitern nur die eigenen Meldungen, dem Inhaber (und dem Notzugang) alle.
- **Was mitgeht:** Text, Seite („Wo?“, vorbelegt mit dem Seitentitel), „blockiert die Arbeit“, Adresse
  (Hash), Browser, Fensterbreite und die letzten drei Störungen im Browser (JS-Fehler und gescheiterte
  API-Aufrufe; `kern/api.mjs` meldet sie als Ereignis `tp-api-fehler`). Die Technik-Angaben bleiben auf
  dem Server; `npm run -s fehler -- zeige F-001` zeigt sie.
- **Warteschlange statt Schreiben im Dienst (Issue 2950, 10.12.2026):** Das Artifact-Datenwerkzeug verlangt für
  jeden Schreibzugriff einen Menschen; im nicht-interaktiven Dienst (`dontAsk`) wird daraus eine Ablehnung, und
  keine Freigabe-Schreibweise ändert das. Darum legt der Dienst neue Meldungen ohne KI in
  `fehlermeldungen-warteschlange.json` (`operations/lib/fehler-warteschlange.mjs`) und startet für sie keinen
  Claude-Lauf mehr; `npm run -s fehler -- abgleich` liefert `neu` immer leer, die Nummern stehen in
  `wartetAufUebernahme`. Offen ist, was nicht abgehakt ist und dessen Meldung noch auf „neu“ steht. Bis zur
  Übernahme zeigt das Control Center „Fehlermeldung wartet auf Übernahme“ (Heute und Entscheidungen, dringende
  rot, nur Inhaber; `GET /api/werkbank/fragen` → `fehlerWartend`). Der Melder sieht unverändert „Gemeldet“.
  Der Dienst-Lauf liest weiterhin nur zurück (`werkbank-stand`), Lesen geht ohne Mensch.
- **Zwei Dateien, je ein Schreiber:** Server und Abgleich überschreiben sich so nie gegenseitig. Eine
  kaputte Datei wird nicht als „leer“ gelesen, sondern als Fehler gemeldet – sonst ginge beim nächsten
  Schreiben alles verloren. Beide Dateien sind in `npm run daten:sichern`.
- **In der Werkbank:** Dokument-ID = Meldungsnummer (der Lauf ist dadurch wiederholbar). Offene
  Fehlermeldungen stehen nur im roten Abschnitt „Fehler – muss behoben werden“ oben im Überblick, „blockiert
  die Arbeit“ zuerst. „Erledigt …“ und „Kein Fehler …“ verlangen einen Satz für den Melder; den trägt der
  Abgleich wörtlich zurück. Wird ein Eintrag binnen drei Tagen wieder geöffnet, steht die Meldung wieder
  auf „Bei der Technik“.
- **Datenschutz:** Kundennamen, E-Mail, Telefon und Anschrift ersetzt der Lauf in der Werkbank durch
  „Kunde“; der Originaltext bleibt nur lokal.
- **Bildschirmfotos** (seit 2026-10-12, #1155): bis zu drei je Meldung, per Knopf oder Einfügen (⌘V),
  im Browser auf 2000 px verkleinert (`bausteine/bilder.mjs`, geteilt mit „Fotos“). Der Server nimmt nur
  echte PNG/JPEG/WebP (an den ersten Bytes erkannt, höchstens 4 MB) und legt sie unter
  `$TP_PRIVAT_DIR/fehlermeldungen/F-001-1.jpg` ab (Rechte 600). `GET /api/fehler/bild?id=&nr=` liefert
  sie nur dem Melder und dem Inhaber; eine fremde Meldung antwortet wie eine fehlende (404).
  **In der Werkbank** (Inhaberentscheidung 2026-10-12: „ich will den Anhang sehen“): der Abgleich lädt
  jedes Bild in den Bildspeicher der Werkbank (`Artifact` mit `asset: true`, Fähigkeit `assets` der
  Seite) und trägt `bilder: [{id, url}]` am Eintrag ein; die Seite zeigt sie als Vorschau, ein Klick
  vergrößert. Bildschirmfotos können Kundendaten zeigen – die Werkbank bleibt deshalb privat (Inhaber
  und freigegebene Mitarbeiter). Scheitert ein Upload, steht im Eintrag der Hinweis auf
  `npm run -s fehler -- zeige`.
- **Letzte Schritte und Version:** die letzten sechs Klicks („heute: „Einkauf““) und der Commit des
  laufenden Dienstes gehen mit. Der Dialog zeigt unter „Was automatisch mitgeht“, was das ist.
- **Melden aus der Störung heraus:** `kern/api.mjs` merkt sich Serverfehler (5xx) und fehlende
  Verbindung (`merkeStoerung`); eine rote Rückmeldung in den 3 Sekunden danach trägt den Knopf „Melden“.
  Störungskästen (`stoerungState`) haben ihn immer. Ein JS-Fehler aus dem eigenen Code zeigt einmal je
  Seitenaufruf eine rote Zeile mit „Melden“.
- **Rückmeldung an den Melder:** beim Start und wenn der Tab wieder sichtbar wird (höchstens alle
  5 Minuten) prüft der Browser, ob eine eigene Meldung behoben oder geprüft ist: eine Zeile unten und
  eine Zahl am Knopf, bis der Dialog geöffnet wurde (`localStorage` `tp-fehler-gesehen`). Der Stand
  folgt der Werkbank genauer: „Bei der Technik“, „Wird bearbeitet“ (gestartet), „Wartet auf Entscheidung“.
- **Rückmeldungen verdecken nichts mehr:** die Leiste der Rückmeldungen ist bildschirmbreit und lässt
  Klicks jetzt durch (`pointer-events`); vorher war „Fehler melden“ unten links dahinter nicht klickbar.
- **Grenze:** Der Lauf ist eine geplante Aufgabe der Claude-App auf dem Mac. Ist die App zu, wartet die
  Meldung im Dialog sichtbar auf „Gemeldet“ und wird beim nächsten Lauf übertragen.
- **Seit 2026-10-26 als Mac-Dienst** (`net.teppich-paradies.fehler-vorpruefung`, Abschnitt 28): alle
  15 Minuten prüft ein Skript ohne KI, Claude startet nur bei neuen Meldungen (laufende höchstens alle
  zwei Stunden). Die App-Aufgabe wird beim Einschalten pausiert (nie parallel: sonst doppelte
  Einträge); Rückfall bei „Mac-Dienst gestört“: sie wieder aktivieren.

## 16. Robustheit des Dienstes (seit 2026-10-12)

Befunde einer Prüfung am 2026-10-12, alle mit Test (`tests/robustheit.test.mjs`,
`operations/tests/speicher-lesefehler.test.mjs`):

- **Kein Absturz durch Anfragen.** Ein Cookie `x=%` beendete ohne Anmeldung den ganzen Dienst
  (`decodeURIComponent` in `parseCookies`). Kaputte Cookie-Werte werden übersprungen; `requestHandler`
  fängt jeden Fehler (auch aus `handleApi`/`handleLogin`) und antwortet 500; `uncaughtException` und
  `unhandledRejection` werden protokolliert, der Prozess läuft weiter.
- **Fehlerprotokoll.** `scripts/dashboard-log.mjs`: eine Zeile je Fehlerantwort der API (auch 4xx),
  je abgelehnter Anmeldung und je unerwartetem Fehler – mit ISO-Zeit, Status, Methode und Pfad **ohne**
  Abfrageteil (dort stehen Suchbegriffe wie Kundennamen); nie Cookies, Anfragekörper oder Passwörter.
- **Lesefehler sind keine leeren Daten.** Auftragsstatus, Rückrufe, Fallmarken, Aufgaben/Notizen und
  Benutzer gelten nur bei fehlender (oder 0 Byte großer) Datei als leer. Eine beschädigte oder unlesbare
  Datei wirft; der nächste Klick überschreibt sie nicht mehr mit einem einzigen Eintrag. Ist
  `benutzer.json` beschädigt, antwortet die Anmeldung 503 mit Klartext, der Notzugang (Einzelpasswort)
  kommt weiter herein, und Sitzungen werden nicht gelöscht.
- **Eingabefehler sind 400**, nicht 500 (`OrganisationFehler` in `organisation-speicher.mjs`).
- **Blockieren schreibt `## Blocker`** in den Issue-Body (`mitBlockerAbschnitt` in `lib/model.mjs`), wo
  `parseBody` den Grund liest; vorher stand er nur im Kommentar und die Aufgabe zeigte „Blocker-Grund
  fehlt“. Das Aufgaben-Detail zeigt den Abschnitt nur, solange die Aufgabe blockiert ist.
- **Lexikon im Zwischenspeicher** (`readJsonGecacht`, nach Größe und Änderungszeit): die rund 27 MB
  wurden vorher bei jeder Anfrage synchron gelesen, die Befehlspalette fragt beim Tippen alle 150 ms.
- **Kopfzeilen.** Jede Antwort: `X-Frame-Options: DENY`, `Content-Security-Policy: frame-ancestors 'none'`,
  `nosniff`. Anhänge (`org/anhang-lesen`, `fehler/bild`) nur als Bild, PDF oder Text im Fenster, alles
  andere als Download. Ein zu großer Körper bekommt seine 413, statt dass die Verbindung abreißt.
- **Prüfwerkzeug.** `dashboard:pruefen` räumt Instanz und Datenkopie bei jedem Ende auf (Lauf fertig, Fehler,
  `SIGINT`/`SIGTERM`/`SIGHUP`) und zählt eine Ansicht, die nach 6 s noch „Lade …“ zeigt, als `FEHL`. Mit
  `--offen` bleibt die Instanz nach einem fehlerfreien Lauf stehen; das ausgegebene `kill <pid>` trifft den Server,
  der seine Kopie dann selbst löscht (`TP_DASHBOARD_DATENKOPIE`, `scripts/dashboard-datenkopie.mjs`, nur ein
  eigener markierter Ordner `tp-dashboard-daten-XXXXXX` direkt im Temp-Ordner, der zugleich `TP_PRIVAT_DIR` ist).
  `dashboard-pruefung-lauf.mjs` wartet Browserstart, Browserende und Serverende ab, bevor die Kopie verschwindet.
  Frist je Schritt beim Beenden (Browser schließen, `SIGTERM`, `SIGKILL`): 15 s, einstellbar über
  `TP_DASHBOARD_PRUEF_WARTE_MS` (seit 29.10.2026, w-216; vorher 3 s, die unter Last durch parallele Testläufe nicht
  reichten). Hängt nur das Schließen des Browsers, nachdem alle Ansichten geprüft sind, schreibt der Lauf den Bericht
  trotzdem, beendet den eigenen Browserprozess begrenzt, löscht die Kopie und meldet das als Hinweis; der Exit-Code
  kommt weiter aus dem Prüfergebnis. Exit 2 nur bei Abbruch vor dem Bericht oder liegen gebliebener Datenkopie.
  Bei SIGINT/SIGTERM/SIGHUP endet auch ein laufender Browserstart geordnet; Puppeteers eigene Signalhandler
  bleiben aus. Verwaiste eigene Kopien werden nach einem Tag, eigene Screenshot-Ordner nach drei Tagen
  bereinigt. `dashboard-temp-besitz.mjs` bindet die Kennung an Verzeichnisidentität und Besitzer-PID;
  nur ein toter Besitzer und eine eindeutige freie `lsof`-Prüfung (inklusive cwd) geben sie frei. Unmarkierte
  Altordner, Links und unbekannte Prozesszustände bleiben erhalten. `--aus` entzieht eine frühere automatische
  Ablage dauerhaft der Bereinigung. Die npm-Tests verwenden `test-temp.mjs`: eigener Tempordner und unter
  POSIX eine eigene Prozessgruppe, Signalweitergabe an Enkel, begrenzte Eskalation, Abbruchcodes 130/143/129.
  Erst nach bestätigtem Gruppenende wird gelöscht; unklare Zustände behalten den Ordner und melden den Fehler.
  Windows nutzt `taskkill /T /F`; auf macOS getestet, Windows-Pfad nicht praktisch abgenommen. Bewusst in
  eine eigene Prozessgruppe abgekoppelte Testkinder gehören nicht zur verwalteten Gruppe.
- **Handy.** Der Fuß des „Mehr“-Blatts (Datenstand, Fehler melden, Passwort, Abmelden) bleibt unten
  stehen, zweispaltig; Rückmeldungen erscheinen bei offenem Blatt oben statt darüber.

### Antworten trotz Rechenlast (seit 2026-12-22, #3397)

Der Dienst rechnet seine Takte im selben Thread, der die Seiten ausliefert. Damit er unter Last trotzdem
antwortet, gelten drei Regeln:

- **Takte laufen über die Takt-Reihe** (`scripts/dashboard-takt.mjs`, `einreihen(...)` in
  `scripts/serve-dashboard.mjs`): je Durchgang der Ereignisschleife startet genau ein Lauf, dazwischen kommen
  wartende Anfragen dran; ein Lauf, der schon wartet, wird nicht doppelt eingereiht. Ein neuer Takt wird immer
  mit `einreihen` angelegt, nie direkt an `setInterval` gehängt.
- **Das Bestellmodell wird geteilt** (`bestellModellGeteilt` in `scripts/dashboard-api.mjs`): neu gebaut wird
  nur, wenn sich der Inhalt einer Eingabedatei ändert (Liste `modellEingaben`) oder eine neue Minute beginnt.
  Es ist eingefroren – wer etwas daran ändern will, baut eine Kopie der Stelle. Eine weitere Eingabedatei in
  `bereiteBestellModell` gehört in `modellEingaben`.
- **Kein Vergleich „jeder mit jedem“ mit teurer Zerlegung im Inneren** (Datum, Nummer, Adresse): je Text einmal
  rechnen (`gemerkt` in `docs/ai-dashboard/lib/lieferbelege.mjs`).

Nachmessen: `node --cpu-prof` gegen eine Kopie der Betriebsdaten; Test `tests/dienst-antwortet-unter-last.test.mjs`.

## 17. „An Kunden raus“ bucht den Versand in Shopify (seit 2026-10-13)

Inhaber 2026-10-13 (Werkbank w-079): Wird im Control Center „An Kunden raus“ gesetzt, bucht Shopify die
Erfüllung der betroffenen Positionen, und der Kunde bekommt die Versandmail von Shopify. Teillieferungen und
Musterbestellungen genauso. Code: `operations/lib/versand.mjs` (Shopify), `versandBuchen()` in
`scripts/dashboard-api.mjs` (Ablage, Protokoll), Dialog `ansichten/einkauf/versand.mjs`, Regeln ohne DOM
`lib/versand.mjs`.

**Dialog statt Ein-Klick.** Weil der Klick jetzt eine Mail an den Kunden auslöst, öffnet „Als raus zum Kunden
markieren…“ (Einkauf), „Muster sind verschickt…“/„An Kunden raus…“ (Zeitleiste), „An Kunden raus…“ in der
Bestellliste (Kunden › Bestellungen) und „raus“ unter „Etwas anderes ist passiert …“ den Dialog „An Kunden raus“: Artikel, die noch nicht raus sind, als Häkchen (aus dem Einkauf nur
die angeklickte Position vorgewählt; Eigenleistungen wie Kettelservice gehen mit der letzten Ware mit), optional
Sendungsnummer und Versanddienst (Shopify-Namen, damit Shopify den Verfolgungslink baut; der Dienst wird je Gerät
gemerkt), Häkchen „Kunde bekommt die Versandmail von Shopify“ (vorab an; aus bei persönlich vorbeigebrachten Mustern
und bei einer Versandart mit „Abholung“). Ist die angeklickte Position im Browser-Stand nicht mehr offen, gilt
genau sie – nie eine andere und nie die ganze Bestellung. Gesendet wird `aktion: "schritt", schritt: "raus", lineItemIds, versand: {sendungsnummer, versanddienst,
benachrichtigen}` an `POST /api/einkauf/auftragsstatus`.

**Einzelweg ohne Dialog.** `POST /api/einkauf/auftragsstatus` mit `{orderId, lineItemId, status: "raus"}` (eine
Position, z. B. eine noch zwischengespeicherte alte Oberfläche in einer Schleife) bucht **nicht** sofort – sonst
gäbe es je Artikel eine Buchung und eine Mail. Er setzt den Vermerk „ausstehend“; „In Shopify buchen“ bucht dann
alle wartenden Artikel der Bestellung als ein Paket.

**Ablauf im Server.** Erst der lokale Schritt (die Ware ist raus, das gilt immer), dann die Buchung:

1. Gebucht werden nur Positionen, die **vor** dem Klick noch nicht „raus“ waren. Die Korrektur von „erledigt“
   zurück auf „raus“ bucht nichts; Positionen mit Vermerk „gebucht“/„bereits“ werden nie erneut versucht.
2. Buchungen derselben Bestellung laufen im Prozess nacheinander (`nacheinander()`); zusammen mit dem frischen
   Lesen der offenen Menge bucht ein doppelter Klick nie doppelt.
3. `bucheVersand()`: Bestellung frisch lesen (Fulfillment Orders), je Position einordnen (buchbar, schon
   erfüllt, zurückgehalten, nicht buchbar; abgeschlossene Fulfillment Orders zählen nie als offen; ein Artikel an
   zwei Standorten bleibt Handarbeit; eine nicht vollständig gelesene Bestellung bucht gar nichts). Zurückhaltung
   „Bestand fehlt“ (`INVENTORY_OUT_OF_STOCK`, bei Mustern der Normalfall – am 13.10. bei 2 von 21 offenen
   Musterbestellungen) wird nach ID aufgehoben, und zwar für die ganze Fulfillment Order: bei einer Teillieferung
   werden die übrigen Muster dort ebenfalls buchbar (bewusst; nichts versendet sich davon allein). Andere Gründe
   (Zahlung, Betrugsverdacht, Adresse, von Hand) bleiben. Ob die Aufhebung gewirkt hat, zeigt erst das erneute
   Lesen. Dann `fulfillmentCreate` je Standort mit genau diesen Zeilen und ihrer offenen Menge, `notifyCustomer`,
   `trackingInfo`. Jeder Aufruf hat ein Zeitlimit von 25 s. Kommt keine Antwort, entscheidet erneutes Lesen
   (gebucht / nicht angekommen / unklar; nach einem Zeitlimit nie „nicht angekommen“, weil Shopify noch
   verarbeiten kann). Gegenprobe durch erneutes Lesen.
4. Ergebnis je Position als `shopifyVersand` in `auftragsstatus.json` (`status`: gebucht, bereits, fehler,
   unklar, uebersprungen; `grund`, `meldung`, `am`, `fulfillmentId`, `kundeBenachrichtigt`), Sendungsnummer als
   `sendungsnummer`/`versanddienst`, die Mail-Wahl als `versandMail` (ohne Angabe: ja, außer bei persönlich
   vorbeigebrachten Mustern). „uebersprungen“ heißt endgültig (storniert, Testbestellung – auch laut Shopify –,
   Position nicht mehr in der Bestellung): kein roter Hinweis, kein Nachholen. Protokoll: „Versand in Shopify gebucht“ (mit Sendung, Mail ja/nein) bzw.
   „… nicht gebucht“/„… unklar“ samt Grund; Fehlschläge zusätzlich im Dienstprotokoll (`[versand]`).
5. Antwort mit `shopify: {status, meldung, …}`; die Oberfläche meldet z. B. „Als verschickt eingetragen · In
   Shopify als versendet gebucht – der Kunde bekommt die Versandmail.“ oder rot „… – aber Versand nicht in
   Shopify gebucht: …“.

**Nicht gebucht** werden Testbestellungen (Vermerk „uebersprungen“) und stornierte Bestellungen. „Kunde hat
Muster“ bei Mustern aus eigenem Bestand setzt „raus“ mit: gebucht wird ohne Versandmail (der Kunde hat sie
schon); die Rückmeldung nennt das Ergebnis der Buchung. **Rückwirkend nur auf Klick (seit 2026-10-19):** Positionen, die vor dem 13.10. auf
„raus“ standen, tragen keinen Vermerk. Sie werden gebucht, wenn jemand sie auf „Erledigt“ setzt, oder über „In Shopify nachbuchen“ in der
Abweichungsliste (Abschnitt 24) – nie still im Hintergrund.

**Nachholen.** Scheitert die Buchung (Recht fehlt, kein Zugang, Netz, zurückgehalten), steht der Schritt
trotzdem. Die Zeitleiste zeigt rot „Versand nicht in Shopify gebucht – …“ mit „In Shopify buchen“, die
Einkaufsposition dasselbe; `aktion: "versandNachholen"` bucht genau die Positionen mit Vermerk „fehler“ oder
„unklar“ (sonst 409), je Sendung (Nummer, Dienst, Mail-Wahl) eine eigene Buchung, mit der damals getroffenen
Mail-Wahl.

**Recht.** `write_fulfillments` und `write_merchant_managed_fulfillment_orders` (`SCHREIB_BEREICHE` in
`sync/zugang.mjs`); beide sind erteilt (Lesprobe 2026-10-13 über `currentAppInstallation.accessScopes`).
Kein Vorab-Abgleich mit der beim Start gemeldeten Rechteliste (die veraltet im laufenden Dienst) – Shopify
lehnt ohne Recht vor jeder Änderung ab. Der Dienst hält seinen Token im Speicher: nach einer Freischaltung neu
starten. Fehlen sie, bucht der Server nichts und sagt „dem Control Center fehlt das Shopify-Recht
write_merchant_managed_fulfillment_orders … Bis dahin in Shopify die Bestellung öffnen und „Artikel versenden“
wählen.“

**Tests und Prüfwerkzeug** sprechen nie echtes Shopify: `operations/tests/versand-attrappe.mjs` führt
Fulfillment Orders mit offener Menge. `dashboard:pruefen` startet seine Instanz seit 2026-10-13 ausdrücklich
ohne Shopify-Zugang (`SHOPIFY_*` entfernt, `TP_ENV_LOCAL` ins Leere) – ein Klick auf „raus“ in der Kopie bucht
nie eine echte Sendung.

**Offene Fehlmenge im Dialog (24.10.2026, #1680).** Der Dialog prüft vor dem Anzeigen je offenem Artikel
`darfWeiter(beschaffungsStand(…), 'raus')` – dieselbe Regel wie der Server (Abschnitt 18). Gesperrte Artikel
stehen nicht unter den Häkchen, sondern in einem Hinweis „Noch nicht versandbereit“ bzw. „Nicht alles ist
versandbereit“ mit dem Stand („3 von 4 lfm verwendbar · 1 lfm fehlen“) und dem Knopf „Wareneingang ergänzen…“
(öffnet den Mengendialog aus Abschnitt 18). Ist nichts versandbereit, gibt es keinen Buchen-Knopf. Anlass:
am 19.10. lehnte der Server „raus“ dreimal in 14 Sekunden mit 409 ab, weil der Dialog denselben Knopf weiter
anbot. Fehlt die Bestellmenge im Browser, sperrt der Dialog nichts auf Verdacht; der Server bleibt die Sperre.
Lehnt der Server trotzdem ab, bleibt der Grund im Dialog stehen (nicht nur als Toast).

## 18. Bestätigte Beschaffung und Arbeitsübernahme (#1206)

`auftragsstatus.json` bleibt die einzige lokale Positionsablage. Additiv je Position:
`beschaffung: {liefertermin, grund, wareneingang: {soll, angekommen, verwendbar, einheit,
bestaetigtAm, bestaetigtVon}}` und `uebernahme: {id, person, seit}|null`. Version 1 bleibt lesbar;
ohne Zusatzfelder gilt die bisherige Statuslogik. Ungültiges JSON/Positions-/Zusatzformat verweigert
Schreiben statt als leerer Bestand zu gelten. `POST /api/einkauf/auftragsstatus`, Aktion `beschaffung`,
validiert die Position am vorhandenen Bestellmodell und nimmt Soll/Einheit vom Server; Mengen sind
kumulative menschliche Bestätigungen. Restmenge > 0 bleibt bestellt und sperrt geliefert/raus/erledigt,
auch über den Sammelschritt. Neue Zustände ändern keine Shopify-Mengen/Preise/Varianten.
Seit 24.10. (#1680) zeigt der Mengendialog bei einer Restmenge „Noch offen: …“ mit dem Hinweis, die neue
Gesamtmenge einzutragen, und die Rückmeldung nach einer Teilbestätigung nennt die Fehlmenge und dass die
Position offen bleibt (vorher klang „Liefertermin / Wareneingang bestätigt.“ nach Abschluss).

**Maßanfertigung (#1267).** Ein erkannter Maßteppich wird nur bei endlicher, positiver Breite und
Länge als ein Stück im Fertigmaß bestellt. Fehlende, unlesbare, null oder negative Maße bleiben
mit Klärgrund ungeklärt; die Lieferanten-Mail führt diese Position unter „fehlt“ und enthält sie
nicht im Bestelltext. Rollenbedarf ersetzt kein fehlendes Fertigmaß. Gültige Rechtecke, runde
Teppiche und die Entscheidung des Lieferanten über den Zuschnitt bleiben unverändert.

`bestellSoll` wird nur im lokalen API-Modell aus `currentQuantity` (sonst `quantity`) desselben
Exports über die vorhandene Mengenberechnung abgeleitet. Anders als die offene Einkaufsmenge
bleibt es nach Versand erhalten. `beschaffungsStand()` gleicht bestätigten Eingang beim Lesen
gegen dieses frische Soll ab: größere Sollmenge zeigt den Rest und öffnet die Anzeige wieder,
ohne den bestätigten Eingang zu überschreiben. Sinkt das Soll unter die angekommene Menge,
ändert sich die Einheit oder fehlt die Quelle, erscheinen Klärhinweis und blockierte Folgeschritte.
Mengen werden weder gekürzt noch umgerechnet; eine Korrektur in derselben Einheit bleibt eine
ausdrückliche menschliche Bestätigung. Bei einer neuen Bestätigung wird das aktuelle Soll gespeichert.
`klaerung`/`aktuelleBestellmenge` sind reine Lesefelder, keine zweite Ablage.

Sammelschritte bereiten sämtliche Positionsänderungen an einer frisch gelesenen Datei vor und
schreiben sie erst nach erfolgreicher Prüfung mit einem atomaren Rename. Auftragsereignisse
werden ebenfalls vorbereitet und beschädigte Verlaufsdateien verweigern das Schreiben; bei
einer abgelehnten Positionsprüfung bleiben Status und Ereignisdatei unverändert. Die lokale
Vorprüfung bis zum Write enthält kein `await`; parallel eintreffende Klicks lesen so auch die
Arbeitsübernahme direkt vor ihrer Änderung frisch. Die vorhandene asynchrone Versandsperre
bleibt bestehen. Fehlende Beschaffungs-Zusatzfelder bleiben kompatibel, ungültige Termine,
Hinweise, Einheiten und nichtpositive Sollmengen werden nicht überschrieben.

Aktion `uebernahme` nimmt Positionen und `uebernahmeAktion: nehmen|freigeben|uebernehmen`.
Person/Rolle kommen ausschließlich aus der Sitzung. Mitarbeiter dürfen keine fremde Übernahme
freigeben/übernehmen; Inhaber übernimmt bewusst mit eigenem Knopf. Keine automatische Freigabe
einer bestehenden Übernahme; die bewusste Bestellvorbereitung erwirbt seit #1616 freie Positionen
gemeinsam über denselben Mechanismus.
Alle Positionen einer Sammelübernahme werden vor dem einen atomaren Schreibvorgang geprüft.
Der Endpunkt liegt weiter in der bestehenden Schreib-/Rollenprüfung; Leser erhalten 403.

Heute-Links behalten rohe Auftrags-/Kunden-/Fallkennungen als URL-Parameter und führen zurück zu Heute.
`auftrag` begrenzt Einkauf inklusive Bestelltexte; der Quellspeicher wird nicht gefiltert/verändert.
Muster-Nachfasstexte verwenden maximal drei aktive, eindeutige Varianten aus dem lokalen Lexikon,
nur öffentliche Produkt-URLs und keinerlei private Kundenakten-/Trackinglinks. Die Quelle muss eine
belegte `onlineStoreUrl` und eine eindeutige verfügbare Variante besitzen; ältere Exporte ohne dieses
Feld erzeugen bis zum nächsten regulären Export keine Kauflinks. Aussendung bleibt manuell.

`aktualisierung` und dessen Status ergänzen `betrieb`. Nach erfolgreichem Archiv schreibt die bestehende
Sicherung atomar `sicherungsstand.json` mit letztem Erfolg. Werkbank-Rückmeldungen verwenden nur ihren
vorhandenen Aktualisierungszeitpunkt als `letzteLokaleRueckmeldung` und separat `lokalerStatus`.
Der Gesamtstatus/`vollabgleich` bleibt unbekannt, denn der Zeitstempel belegt keinen vollständigen
Brückenabgleich oder externe Schreibrechte. Fehlende Basis ist unbekannt; über 48 Stunden alt ist ein
lokaler Hinweis, beschädigte Metadaten sind ein Fehler. Unbekannt ist in der Oberfläche neutral.
Montage reicht v49 `letzterLaufMin`/`laufzeitHeuteSek` nur als Integer >= 0 durch; fehlend wird nie 0.
Die QA-Instanz entfernt Shopify-/Auftrags-App-Zugänge und verwendet Testattrappen, nicht den Realbestand.

## 19. Ansicht „Bildrechte“ (seit 2026-10-14, #1285)

Rein lesend, für alle Rollen (auch „lesen“): `ansichten/bildrechte.mjs`, Endpunkt
`GET /api/bildrechte/liste?liste=ungeklaert|zu-klein|ohne-alt&gruppe=<Warengruppe>&page=<n>`
(nicht in der `write`-Liste, kein Inhaber-Pfad). Quelle ist allein das lokale Verzeichnis
`$TP_PRIVAT_DIR/bildrechte/bildrechte.csv` aus `npm run bildrechte:inventur` und der Handpflege
(Konzept `docs/weiterentwicklung/bilder.md` §6); es kommt nie ins Repository oder in `issues.json`.

- Regeln in `prueflisten()` (`operations/lib/bildrechte.mjs`): entfernte Zeilen (Status beginnt mit
  `entfernt` oder Notiz „nicht mehr in Shopify“) fallen weg; ungeklärt = Status `ungeklaert` oder leer;
  zu klein = erfasste Breite < `MINDESTBREITE` (1200); ohne ALT = leerer ALT-Text. Zeilen ohne Breite
  werden als `breiteUnbekannt` gezählt und in der Ansicht erklärt.
- Antwort: Zähler aller drei Listen, Warengruppen der gewählten Liste (nach Anzahl), eine Seite
  à 25 mit Titel, Handle, Warengruppe, Position, Dateiname, Maßen, Namenshinweis und Links. Admin-
  und Shopadresse kommen aus dem Lexikon-Export; Lizenz, Quelle und Beleg verlassen den Server nicht.
- Parameter der Oberfläche: `bl` (Liste), `bg` (Warengruppe), `bs` (Seite); ein Wechsel von `bl`
  oder `bg` setzt die Seite zurück (`setParam`).
- Fehlt die CSV: `verfuegbar: false` mit Befehl. Andere Lesefehler: 500 und Störungshinweis.


## 20. Kunden › „Service-Anfragen“ (seit 2026-10-16, #1361, Werkbank w-030)

**Stand mit einem Klick (24.10., #1680):** Die Einzelansicht einer offenen Anfrage (`anfrage=S-…`, Ziel von
„Anfrage öffnen“ auf „Heute“) zeigt die folgenden Stände als Knöpfe (von „Neu“: Kontaktiert · Termin · Angebot ·
Gewonnen · Verloren; der nächste ist die Hauptaktion). Ein Klick schreibt nur `{id, status}` über den
bestehenden `POST /api/kunden/serviceanfragen` (Teiländerung, Verlaufseintrag wie im Dialog). Vorher ging jeder
Wechsel über „Bearbeiten“ → Auswahlfeld → „Speichern“; am 24.10. standen vier von fünf Anfragen seit ihrer
Übernahme aus dem Postfach (16.10.) unverändert auf „Neu“. Ob sie anderswo bearbeitet wurden, ist offen.

**Offene Folgearbeit (23.10., #1631):** „Heute“ und der Kundenzaehler behalten neben neuen auch
kontaktierte Anfragen, Termine und Angebote, bis die Anfrage gewonnen/verloren ist. Der vorhandene
`naechsterSchritt` wird angezeigt, sonst „Nächsten Schritt klären“. Altersfristen gelten weiterhin nur
fuer neue Anfragen: ein altes Anfragedatum beweist bei einem vereinbarten Termin keinen Verzug.
„Anfrage öffnen“ springt per `anfrage=S-…` gezielt in die bestehende Serviceansicht (auch lesend).
Eine fehlende ID meldet „nicht gefunden“ und bietet den Rueckweg zur Liste.
Wiedervorlagen bleiben ausschliesslich in der vorhandenen Laden-App. Der vorhandene Ladenlink
oeffnet deren Einstieg; er behauptet keine automatische Zuordnung und keinen gemeinsamen Status.
Der absichtlich aggregierte Zahlenendpunkt bleibt unveraendert.

**Noch offene Verknuepfung:** Fuer eine echte Service→Laden-Zuordnung braucht die private Anfrage
eine bestaetigte vorhandene Laden-Vorgangs-ID und die Laden-App einen gezielten Einstieg auf diese
ID. Statushoheit und Wiedervorlage bleiben dort. Eine Zuordnung darf erst nach Gegenlesen des
bestehenden Vorgangs gespeichert werden, nie allein anhand eines aehnlichen Namens. Diese
Schnittstelle und ein Abgleich beider Datenmodelle sind in #1631 bewusst nicht implementiert.

**Vorbereiteter lesender Folgeabgleich (23.10., noch kein Live-Nachweis):**
`scripts/service-laden-abgleich.mjs` fragt einen separaten App-Endpunkt anhand von
SHA-256-Hashes der vorhandenen Gmail-Message-IDs ab. Nur eine exakte, eindeutige
Quellzuordnung liefert den bestehenden Auftrag und dessen Laden-Status. Die
Serviceansicht zeigt diesen Status zusaetzlich und nutzt den bereits vorhandenen
App-Direktlink; sie ueberschreibt weder lokale Statusfelder noch Wiedervorlagen.
Mehrdeutige Treffer bekommen keinen Link. Fehlender Zugang, altes Deployment,
Anmeldeseite oder unvollstaendige Antwort lassen die bisherige Serviceansicht bestehen.
Der reine Zahlenendpunkt bleibt unveraendert, der interne Schluessel ausschliesslich
im lokalen Server. App-Gegenstueck `ServiceAbgleich.js` liegt in einer getrennten
Arbeitskopie. Der ausdrueckliche App-Releaseaufschub bis zur persoenlichen
Google-Anmeldung gilt weiter; lokale Tests sind kein echter Service→Auftrag-Nachweis.

Anfragen für Verlegeservice, Treppe und Aufmaß an einer Stelle, mit Quelle und Status – damit
messbar wird, was die Serviceseiten und die Werbung bringen (Inhaber 15.10.: im Control Center
unter „Kunden“). Reiter `#/kunden?tab=service`, Modul `ansichten/kunden/serviceanfragen.mjs`,
Styles `stile/serviceanfragen.css`.

- **Ablage:** `$TP_PRIVAT_DIR/serviceanfragen.json` (`operations/lib/serviceanfragen.mjs`, Bauart wie
  `rueckrufe.json`: atomar, beschädigt → Fehler statt leer). In `SICHERUNGSPFADE` von
  `npm run daten:sichern`. Nummern `S-001` fortlaufend; Statuswechsel landen im `verlauf` (max. 30).
  Zwei Schreiber (Dashboard-Dienst, Mac-Dienst): Lesen, Ändern und Schreiben laufen unter der gemeinsamen Sperre
  `operations/lib/dateisperre.mjs` (`….json.lock`, wie die Lieferbelege).
- **API:** `GET /api/kunden/serviceanfragen` (alle Rollen), `POST` derselbe Pfad: ohne `id` anlegen,
  mit `id` ändern (in der `write`-Liste, Rolle „lesen“ → 403). Wer angelegt/geändert hat, kommt aus der
  Sitzung. Optionales Feld `mailId`: dieselbe Mail wird nur einmal angelegt (für einen späteren
  automatischen Abgleich).
- **Werte** (`lib/serviceanfragen.mjs`, Browser und Server): Leistung `verlegeservice | treppe |
  aufmass | sonstiges`, Quelle `formular | mail | telefon | whatsapp | laden | werbung`, Status `neu |
  kontaktiert | termin | angebot | gewonnen | verloren`. Pflicht: Datum, Leistung, Quelle und eins von
  Name/Telefon/E-Mail. „Herkunft“ ist Freitext (Betreff der Serviceseite, Anzeige, Empfehlung).
- **Formular-Mail einfügen:** Shopify schickt jede Formularanfrage als „Neue Kundennachricht vom …“
  von `mailer@shopify.com`; der Mailtext enthält `Betreff:` (je Serviceseite fest gesetzt im Abschnitt
  `tp-start-kontakt`, z. B. „Anfrage Treppenverlegung“), `Name:`, `Plz:`, `E-Mail:`, `Telefon:`,
  `Anliegen:`, `Wunschzeitraum:` (freiwillig, seit 2026-10-26, kommt in die Notiz), `Text:`.
  `ausFormularMail()` füllt daraus den Dialog; Leistung zuerst aus dem Betreff, sonst aus dem Anliegen
  („Mieterwechsel / mehrere Wohnungen“ zählt als Verlegeservice). Mails mit `Id: ContactForm-sample`
  oder Feld `Produkt` werden abgelehnt (Musteranfrage, Reklamation), außer sie kommen von der
  Produktseite oder aus dem Maß-Konfigurator (siehe unten). Ein Test prüft, dass jedes Feld und
  jedes Anliegen des Formulars im Mail-Leser eingeordnet ist.
- **Produktseite (seit 2026-11-28):** `/pages/kontakt?thema=…` (`assets/tp-sample-request.js`) setzt im
  Formular `ContactForm-sample` den Betreff und das Feld `Produkt`. „Verlegeanfrage“,
  „Angebotsanfrage“ und „Beratungstermin“ (`BETREFF_PRODUKTSEITE`) sind Service-Anfragen: Leistung
  „Verlegeservice“ bei der Verlegeanfrage, sonst „Sonstiges“, Herkunft ist der Betreff, das Produkt
  steht in der Notiz. „Musteranfrage“, „Kostenlose Musteranfrage“, „Reklamation“ und „Anfrage zum
  Produkt“ bleiben abgewiesen. Ein Test gleicht die Betreffe mit dem Theme-Skript und die Felder mit
  `sections/contact-form.liquid` ab. Vor dem 2026-11-28 geprüfte Mails stehen schon in
  `serviceanfragen-postfach.json` und werden nicht erneut gelesen (bei Bedarf von Hand einfügen).
- **Kontaktseite ohne Thema (seit 2026-12-29):** Nachrichten mit `Id: ContactForm-sample`, aber ohne
  Produkt und ohne Betreff (oder mit „Allgemeine Anfrage“) hießen vorher „Musteranfrage“. Sie lassen sich
  jetzt von Hand einfügen (Herkunft „Kontaktseite“). Automatisch übernommen wird nur, was im Text eine
  Leistung nennt (`leistungAusText()`: Verlegen, Treppe, Aufmaß, Maler); der Rest bleibt wie bisher
  Sache des Postfachs. Schon geprüfte Mails werden nicht erneut gelesen.
- **Maß-Konfigurator (seit 2026-11-28):** Anfrageformen („Schablone“, „Skizze“, „Organische Form“
  und jede Form, die ein Produkt nur auf Anfrage anbietet; `blocks/tp-einfass-konfigurator.liquid`)
  schicken keinen Betreff, sondern `Produkt:`, `Farbe:`, `Form:` (beginnt mit dem Namen der Form),
  Name, E-Mail, `Phone:` und Text. „Rechteck“ zählt nur mit der Kennung `TPEinfassAnfrage-…`. Das
  Feld `Form` macht daraus trotz `Produkt:` eine Service-Anfrage: Leistung „Sonstiges“, Herkunft „Maß-Konfigurator“,
  Produkt, Farbe und Form stehen in der Notiz. `Phone:` wird für jedes Formular als Telefon gelesen.
- **Auswertung oben:** letzte 8 Kalenderwochen inklusive der laufenden, je Woche und je Quelle
  (mit gewonnen/verloren); beide zählen dieselbe Menge.
- **Automatische Übernahme (seit 2026-10-16, Inhaber: ja):** Der Dienst liest kein Postfach. Das tut
  der geplante Claude-Lauf `serviceanfragen-postfach` (Mo–Sa stündlich 8–18 Uhr, nur lesend über
  Gmail): `npm run -s service -- bekannt` liefert die schon geprüften Mail-IDs, der Lauf holt nur neue
  Mails von `mailer@shopify.com`, legt sie als JSON in sein Scratchpad und ruft
  `npm run -s service -- uebernehmen --datei <json>` (`operations/scripts/serviceanfragen.mjs`).
  Übernommen wird nur, was `automatischUebernehmbar()` erlaubt: die festen Betreffe der Serviceseiten
  (`BETREFF_SERVICE`), die drei Produktseiten-Betreffe, die Startseite mit Anliegen
  Verlegen/Aufmaß/Mieterwechsel/Treppe und Maß-Anfragen aus dem Maß-Konfigurator. Eine Mail nie zweimal
  (`mailId`), dieselbe Nachricht mit anderer Kennung auch nicht (`schonErfasst`, Fingerabdruck des Inhalts).
  **Schreibt derselbe Kunde noch einmal** (gleiche E-Mail oder Telefonnummer innerhalb von 7 Tagen, seit
  2026-12-31): Ist seine Anfrage zur selben Leistung noch „neu“, kommt der Text an ihre Notiz
  (`mailErgaenzen`, Kennung unter `weitereMailIds`), sonst entsteht eine eigene Anfrage. Übersprungene Mails merkt sich `serviceanfragen-postfach.json` (schreibt nur
  das Skript; gesichert). Angelegt wird mit Status „neu“ und „Postfach (automatisch)“ als Urheber; die
  Zeile zeigt „aus dem Postfach übernommen“. Ein Test prüft, dass jeder Betreff aus `templates/` in
  der Liste steht oder bewusst ausgenommen ist – eine neue Serviceseite fällt so auf.
- **Falschlieferung wird ein Rückruf (seit 2026-11-13):** „Falsch geliefert – Kunde anrufen“ im Dialog
  „Etwas anderes ist passiert …“ schreibt über `POST /api/kunden/rueckrufe` (`thema`) einen Eintrag mit
  `quelle: 'manuell'` zur Bestellung. `rueckrufliste()` nimmt solche Bestellungen auch ohne Wunsch an der
  Kasse auf (`istManuell`), die Bestellzeile trägt `rueckrufThema`, bis der Rückruf erledigt ist.
- **Musterberatung wird ein Rückruf (seit 2026-11-06):** „Lieber erst beraten lassen?“ im reinen
  Muster-Warenkorb (`snippets/tp-muster-beratungsanfrage.liquid`) schickt Betreff
  `RÜCKRUF – Musterberatung` mit `Muster:` (Musterliste, „ · “ getrennt), Name, Telefon, E-Mail, Text.
  Das ist keine Service-Anfrage: `uebernehmen` legt dafür über `rueckrufAusMail()`
  (`lib/serviceanfragen.mjs`) und `rueckrufAusMailAnlegen()` (`operations/lib/rueckrufe.mjs`) einen
  Eintrag in `rueckrufe.json` an – Schlüssel `mail-<Mail-ID>`, `quelle: 'mail'`, Status „offen“,
  Name, Telefon, E-Mail, Muster, Text und Eingangszeit im Eintrag selbst, weil es keine Bestellung
  gibt. Dieselbe Mail nie zweimal, ein schon bearbeiteter Rückruf wird nicht zurückgesetzt, ohne
  Telefon und E-Mail wird nichts angelegt (Vermerk im Postfach-Log). `GET /api/kunden/rueckrufe` hängt
  diese Einträge an die Rückrufe aus Bestellungen an (`mailRueckrufZeilen`, älteste zuerst); Status
  und Notiz laufen über denselben `POST`. Die Zeile zeigt „noch keine Bestellung“, Musterliste, Text
  und Eingangszeit; „Heute“ bekommt dasselbe To-do „Zurückrufen“ mit denselben Fristen (2/7 Tage ab
  Eingang). Auf diesem Weg entstehen keine Antwortentwürfe: er schreibt nur die lokale Ablage. Ob der
  getrennte Lauf `postfach-entwuerfe` zu solchen Mails einen Gmail-Entwurf anlegt, regelt dessen privater
  Auftrag, nicht dieser Code. **Doppelt abgeschickt** (Doppelklick, zweites Gerät): gleiche E-Mail oder
  Telefonnummer innerhalb von 7 Tagen, solange noch niemand mit dem Kunden gesprochen hat (Status offen
  oder nicht erreicht), ergänzt den vorhandenen Eintrag statt einen zweiten anzulegen
  (`offenerMailRueckruf`): Musterliste und Text der neueren Mail, `zuletztAm`, Kennung unter
  `weitereMailIds`; Status, Notiz, Wiedervorlage und das Alter ab der ersten Mail bleiben. Die Zeile zeigt
  dann „2× angefragt, zuletzt …“. **Ohne Telefon** steht die E-Mail als Link in der Zeile („keine
  Telefonnummer, per Mail antworten“), das To-do sagt dasselbe.
- **Kampagnenfeld:** `snippets/tp-herkunft.liquid` (im Layout) füllt das versteckte Feld
  `contact[Herkunft]` der Formulare auf den Verlegeseiten und der Kontaktseite aus der Adresse der Seite: „Google-Anzeige“ (gclid/gbraid/wbraid),
  „Microsoft-Anzeige“ (msclkid), „Anzeige (<utm_source>)“ bei bezahltem `utm_medium`, sonst „Link
  (<utm_source>)“ bzw. „Link von Facebook/Instagram“, jeweils mit „· Kampagne <utm_campaign>“. Klick-IDs
  gehen nicht mit. Steht „Anzeige“ darin, wird die Quelle „Werbung“. Über Seitenwechsel trägt sie ein
  Eintrag im sessionStorage (nur der Text, nur mit Analyse-Einwilligung) oder, ohne Einwilligung, die
  Adresse der Vorseite. Grenze: ohne Einwilligung ist die Herkunft nach dem zweiten Seitenwechsel
  leer, die Anfrage zählt dann als Formular.

**Stand automatisch zurück (seit 2026-12-23, Paket Nachfassen):** Der Dashboard-Dienst ruft alle 30 Minuten
`api.serviceStatusAbgleich()` auf (`scripts/serve-dashboard.mjs`, nicht in der Prüf-Instanz), unabhängig davon,
ob jemand die Laden-Ansicht offen hat:

- **Kontaktiert** aus beiden Postfächern (`operations/lib/service-kontaktiert.mjs`): Gesendet von kontakt@
  (Gmail, `gesendetAn`) und von verkauf@ (IONOS, `gesendetAusLaden`), nur Kopfzeilen An/Datum, keine Inhalte.
  Eine Mail an die Adresse der Anfrage ab dem Anfragetag zählt; automatische Antworten (`Auto-Submitted`,
  eigene Automatik-Mails) nicht. Verlauf: „Postfach-Abgleich (kontakt@)“ bzw. „(verkauf@)“. Fällt ein Postfach
  aus, zählt das andere; der Fehler steht in `lexware-angebote/service-abgleich.json` (`postfachFehler`).
- **Angebot / Gewonnen** aus der Lexware-Ablage (`operations/lib/service-lexware.mjs`): Kontakt passt nur über
  E-Mail oder Telefon (`telefonSchluessel`), nie über den Namen. Zählt nur ein Angebot ab drei Tage vor dem
  Anfragetag; angenommen → „Gewonnen“, offen → „Angebot“. Nur vorwärts, nie bei Gewonnen/Verloren, und einen
  Schritt, den der Abgleich schon einmal gesetzt hat, nicht noch einmal (Rücknahme von Hand gilt). Mehrdeutig
  (zwei Kontakte zu einer Anfrage, ein Kontakt zu zwei Anfragen): nichts setzen, „Bitte prüfen“ an der Anfrage
  (nur der Grund, keine Angebotsnummer – Lexware bleibt Inhabersache). Verlauf: „automatisch aus Lexware“.
- In Lexware wird nie etwas geschrieben. Die Daten legt die Claude-Routine `lexware-angebote-abruf` ab
  (`operations/scripts/lexware-angebote-ablegen.mjs`): offene Angebote mit Kontakt-ID, angenommene der letzten
  180 Tage (nur Kennungen), dazu mit `--kontakte-fehlen` / `--kontakte` je Kontakt nur E-Mail und Telefon
  (`lexware-angebote/kontakte.json`, höchstens 40 je Lauf, einzeln nacheinander; Schritte im Kopf des Skripts). Die Ablage
  ist der Zwischenspeicher: bekannte Kontakte erst nach 60 Tagen wieder, ohne E-Mail nach 7, gescheiterte im nächsten Lauf.

### 20a. Kunden › Angebote: „Angebote nachfassen“ (w-351, neu gebaut 2026-12-23)

Inhaber und Mitarbeiter, mit Betrag (Entscheidung Inhaber 23.12.2026: „Mitarbeiter, mit Beträgen – der Laden
sieht auch die Summen“). `angebote/lexware` steht deshalb nicht mehr in `NUR_INHABER`; Rolle „lesen“ bekommt
für GET und POST 403. Die Abschlussquote (`abschluss`) liefert `api.lexwareAngebote(benutzer)` nur dem Inhaber;
die Zahl auf „Heute“ bleibt in der Inhaber-Zeile. Je Kunde (Lexware-Kontakt, sonst Name) eine Zeile mit dem
höchsten offenen Angebot, die anderen als „+2 weitere“. Je Zeile: Alter, Angebotsdatum, genauer Betrag brutto
wie im Angebot (Lexware `totalAmount`), Knopf „Anrufen <Nummer>“ (`tel:`), „E-Mail
vorbereiten“ (`mailto:` mit fertigem Text, senden tut der Mensch), „In Lexware öffnen“ und das Ergebnis des
Kontakts. Gruppen und Regeln (`docs/ai-dashboard/lib/angebote-nachfassen.mjs`, `nachfassStufe`):

**Ausbau 23.12.2026 abends (ANGEBOTE-BAU):** Die Einzelprüfung fand unter den offenen Angeboten viele erledigte und
Kunden, die auf unsere Antwort warteten – nach Alter sortiert standen sie unauffällig in der Mitte. Seitdem:

| Gruppe | Regel |
|---|---|
| Heute anrufen – die N wichtigsten | höchstens fünf (`heuteAnrufen`, `HEUTE_ANRUFEN_MAX`): zuerst **Kunde wartet auf uns**, dann „fällig“ nach Nutzen |
| Kunde wartet auf uns (Stufe `wartet_auf_uns`) | jüngste Kundenmail (Angebotsnummer im Betreff oder Adresse aus `kontakte.json`; per Adresse erst ab dem Tag nach dem Angebot; Abwesenheitsnotizen und eigene Adressen zählen nicht; mit Nummer zählt jeder Fremde außer Lieferanten) ist jünger als unsere letzte Mail an ihn, das neueste Angebotsdatum (0 Uhr) und unser letzter Vermerk mit Kontakt („Nicht erreicht“ zählt nicht). Vor jedem Abschluss, jeder Ruhezeit und Wiedervorlage; schlägt auch das automatische Ausblenden (Grund steht dann als Hinweis) |
| Weitere, die heute dran sind | fällig, aber nicht unter den fünf: 7–60 Tage alt (erstes Nachfassen ab Tag 7, zweites ab Tag 14, „nicht erreicht“ am Folgetag wieder, „Kunde meldet sich“ nach 14 Tagen wieder) oder Wiedervorlage erreicht (ein Ergebnis am oder nach dem Tag erledigt sie) |
| Älter als 60 Tage – entscheiden | über 60 Tage, ohne Vermerk der letzten 14 Tage: anrufen oder mit Grund abschließen |
| Wartet oder noch nicht dran | jünger als 7 Tage, gerade vermerkt oder Wiedervorlage in der Zukunft |
| Ausgeblendet, weil erledigt | je Angebot mit Grund (`erledigtGrund`): Rechnung (`rechnungen`, nur wenn der Abruf `relatedVouchers` mitliefert) · Kalendertermin mit der Angebotsnummer am/nach dem Angebotsdatum, kein Aufmaß, Beratung, Rückruf, Nachfassen, Anruf, Ausmessen, Absage, Storno (`TERMIN_KEIN_AUFTRAG`) (Inhaber: Termin heißt angenommen) · anderes Angebot desselben Kontakts innerhalb 31 Tagen angenommen oder mit Termin (Variante; nicht bei Rahmenkunden ab 5 angenommenen Angeboten) · Ergebnis „Beauftragt“, „Abgesagt“, „Kein Interesse“, „Erledigt“ (ganzer Vorgang, „Wieder öffnen“ möglich; gilt nicht für ein später geschriebenes Angebot desselben Kunden) |

**Chance und Nutzen** (`chanceVon`, `CHANCE_GEWICHT`, feste Regel statt KI-Urteil, aus der Einzelprüfung): bis 30 Tage
mittel, über 60 Tage gering, 31–60 Tage unter 3.000 € mittel, sonst gering; Kunde hat sich nach dem Angebot gemeldet:
eine Stufe höher; wartet auf uns: hoch. Nutzen = Betrag × 0,6/0,3/0,1. Sortierung: Stufe, Nutzen, Betrag
(`vorgangReihe`); umschaltbar auf „höchste zuerst“ und „älteste zuerst“ (`las=betrag|alter`).

**Ergebnis, Notiz, Wiedervorlage, zuständig:** Knöpfe „Nicht erreicht“, „Gesprochen“, „Kunde meldet sich“, „Beauftragt“
und die Auswahl „Abgesagt, weil …“ (feste Gründe `ABSAGE_GRUENDE`, speichert mit einem Griff). Aufklappbar Notiz
(ein Satz), Wiedervorlage (Tag) und zuständig (Name/Kürzel). Alles in `lexware-angebote/nachfass.json` am höchsten
Angebot des Vorgangs mit `verlauf` (wer, wann, was, Notiztext; der Verlauf geht nie an die Oberfläche); das Formular sendet nur geänderte Felder (`geaenderteFelder`); beim Zusammenführen mehrerer Angebote eines Kunden gilt je Feld der
jüngste Wert, gelöscht wird mit `''`. Notiz/Wiedervorlage ohne Ergebnis verschieben die Ruhezeiten nicht
(`geaendertAm` statt `aktualisiertAm`). Der Ordner `lexware-angebote` steht als Ganzes in `npm run daten:sichern`.

**Abgleich** (`operations/lib/lexware-angebote-abgleich.mjs`, `api.lexwareAngeboteAbgleich()`, im Dienst stündlich, erster Lauf 95 s
nach dem Start – nur mit Schalter `{"angeboteAbgleich": true}` in `lexware-angebote/einstellungen.json`, Standard aus;
ebenso der halbstündliche Service-Abgleich mit `"serviceAbgleich": true`): liest nur über die vorhandenen Zugänge – verkauf@ (`laden-postfach.json`) alle Ordner außer Gesendet,
Papierkorb, Entwürfe, Spam (EXAMINE, BODY.PEEK, nur Kopfzeilen) plus „Gesendete Objekte“ (`gesendetAusLaden`),
kontakt@ (`nachfassen/postfach.json`, Gmail-Suche nach Angebotsnummern und Kundenadressen, nur Kopfzeilen), die
iCal-Adressen aus `laufzettel/einstellungen.json`. Zeitraum 150 Tage. Gespeichert wird je Angebots-ID nur
`{ kundeAm, kundePostfach, wirAm, wirPostfach }` und das Termin-Datum in `lexware-angebote/abgleich.json` – kein
Betreff, keine Adresse, kein Name. Fällt eine Quelle aus, bleibt deren alter Stand, der Fehler steht in `fehler`
und die Ansicht zeigt „Mails: Stand von …“ (`mailStandAlt`, Zeitpunkt `mailAm`; für den Laden `ladenAm`, der nur von
verkauf@ abhängt). Mitarbeiter sehen nur „hatte zuletzt eine Störung“ und nur bei Störungen von verkauf@/Kalender.

**Unsere Antwort erkennen** (`gelernteAdressen`, 23.12.2026): Antworten tragen oft keine Angebotsnummer. Kennt Lexware
keine Adresse, lernt der Lauf sie aus dem Mailverkehr – aus einer Kundenmail mit der Nummer im Betreff, ersatzweise
aus unserer Mail mit der Nummer an genau einen Fremden, und nur eindeutig (keine Weiterleitung, kein Betreff wie „Termin“ oder „Material“, keine Adresse aus den
Lieferanten-Stammdaten, kein anderer Kontakt, nicht mehrere Fremde). Unsere Mail mit Nummer zählt nur an eine bekannte oder
gelernte Kundenadresse: „WG: Angebot AG…“ an den Verleger beantwortet nichts. Im Zweifel bleibt „wartet“ stehen. Nur im Speicher. In kontakt@ folgt
bei Bedarf eine zweite Suche mit dort gelernten Adressen; ihr Ergebnis geht nur in den Inhaber-Stand `mail`. Eigene Mails
in Themenordnern von verkauf@ zählen mit (`abgelegteAntworten`; Papierkorb nicht, dort liegen auch verworfene Entwürfe),
`googlemail.com` gilt als `gmail.com`, Belegversand (Rechnung, Auftragsbestätigung, Mahnung, Lieferschein … ohne „AW:“) zählt nicht als Antwort. Fehlt die Lexware-Adresse, sagt es die
Ansicht (`ohneAdresseText`); eine Antwort ohne jede Nummer im Verkehr ist nur mit `kontakte.json` erkennbar.

**Nicht prüfbar** (`nichtPruefbar`, `rueckmeldungText`, 24.12.2026): „Keine Rückmeldung“ steht nur da, wenn der Abgleich lief
und Lexware eine Kundenadresse kennt. Sonst steht in der Zeile „Nicht prüfbar, ob der Kunde geantwortet hat“ mit Grund (noch
nicht geholt, Abruf gescheitert, keine Adresse in Lexware, Adresse jünger als der Postfachstand, Postfach beim letzten Lauf
gestört, letzter guter Lauf über 24 Stunden her, Mail mit der Nummer von fremder Adresse schon beantwortet); die Zeile bleibt sichtbar, eine erkannte Kundenmail zählt weiter
als „wartet auf uns“. Ohne Abgleich steht nur das Alter da.

**Trockenlauf** (`npm run -s angebote:trockenlauf`, `api.lexwareAngeboteTrockenlauf()`, 24.12.2026): derselbe Abgleich ohne
Schreiben und unabhängig vom Schalter `angeboteAbgleich`; Ausgabe nur Zahlen (beantwortet, nicht prüfbar mit Gründen, keine
Antwort). `-- --nur AG…` rechnet nur die genannten Angebote, für die Stichprobe vor dem Einschalten.

Eine Mail mit der Angebotsnummer zählt auch von einer Adresse, die Lexware nicht kennt, als Kundenmail (nicht: eigene Adressen,
Lieferanten); schreibt dort der Verleger, ist das ein Fehlalarm. Eine beschädigte `kontakte.json` legt die Routine als
`kontakte.json.defekt-<Zeit>` beiseite, meldet es einmal und füllt neu.

**kontakt@ nur mit eigenem Schalter:** `"angeboteKontaktPostfach": true` neben `angeboteAbgleich`, Standard aus, weil der
Inhaber noch nicht entschieden hat. Ohne ihn wird der Zugang zu kontakt@ nicht einmal gelesen; die Sätze heißen dann
„keine Rückmeldung in verkauf@“ und „bitte erst prüfen, ob schon jemand geantwortet hat“.

**Vertraulichkeit kontakt@ (Laden-Sicht):** Der Abgleich rechnet zwei Stände: `mail` (Inhaber, alle Quellen) und
`laden` (Mitarbeiter und Notzugang am Laden-PC, `ladenSicht`): Kundenmails nur aus verkauf@; aus kontakt@ nur unsere
Antworten, und nur an Adressen, an die der Laden selbst nachweislich schrieb – dieselbe Schranke wie die Ladenpost
(`ladenSchriebAn` aus `operations/lib/ladenpost-vorgaenge.mjs`; fehlt sie, zählt aus kontakt@ nichts). So gibt es in
Quelle, Reihenfolge, Zähler, Zeitstand und Fehlertext nichts, woraus sich kontakt@ ablesen ließe. Die Abschlussquote
sieht nur der Inhaber. „E-Mail vorbereiten“ fehlt
bei wartenden Kunden (die brauchen eine Antwort auf ihre Mail, keinen Standardtext).

Die Zahl am Reiter und auf „Heute“ (`lexwareFaelligAnzahl`) zählt die Kunden, die heute dran sind oder auf uns warten.
`nachfassFaelligZahl(antwort)` liefert `{ faellig, wartetAufUns, entscheiden }` oder `null` (nicht geladen, keine Rechte).

## 21. Insights › „Claude-Verbrauch“ (seit 2026-10-16, #671)

- **Frage:** Wohin geht das Wochenbudget des Max-Plans? Gezeigt wird nur, was die lokalen
  Sitzungsprotokolle von Claude Code belegen.
- **Quelle:** `~/.claude/projects/<Hauptcheckout>*/` (Hauptcheckout, `.claude/worktrees/*`) und
  `~/.claude/projects/<home>-Developer-tp-*` – je Sitzung `<id>.jsonl`, Subagenten unter
  `<id>/subagents/**.jsonl` (Typ aus `.meta.json`), Titel aus `custom-title.json`.
- **Sammeln:** `npm run verbrauch:sammeln` (`operations/scripts/claude-verbrauch.mjs`, Logik in
  `operations/lib/claude-verbrauch.mjs`) liest nur lesend und schreibt
  `$TP_PRIVAT_DIR/verbrauch/claude.json` (Schema 1, nicht im Git). Rund 8 s für eine Woche.
  `/api/verbrauch/claude` (nur Inhaber) liefert die Datei; ist sie älter als 30 Minuten, rechnet der
  Server sie im Hintergrund neu (`TP_VERBRAUCH_AUTO=0` schaltet das ab, die Tests tun das).
- **Regeln:** Zeitraum 7 Kalendertage (Berlin). Eine Antwort zählt einmal (`message.id`, auch wenn
  eine fortgesetzte Sitzung sie mitkopiert). Tokens = Eingabe + Cache schreiben + Cache lesen +
  Ausgabe. Klasse: „Gespräch“, „Geplante Aufgabe“ (erster Auftrag kam vom Zeitplan, Name aus
  `<scheduled-task name=…>`), „Subagent“. Aktive Zeit = Summe der Abstände zwischen Anfragen und
  Antworten bis 15 Minuten. Langsitzung = über 2 h aktiv oder über 500 Werkzeugaufrufe der
  Hauptsitzung. Aufgabe = Nummer aus `npm run task -- <aktion> <n>` in der Sitzung oder Branch
  `task/<n>-…`; Branchnamen sonst nicht (dort stehen PR-Nummern).
- **Datenschutz:** Übernommen werden Zahlen, Modellnamen, Denkstufe, Sitzungstitel, Namen geplanter
  Aufgaben und Aufgabennummern – kein Text aus Anfragen, Antworten oder Werkzeugergebnissen.
- **Nicht belegt, deshalb nicht gezeigt:** Stand des Wochenlimits in Prozent (steht in keiner lokalen
  Datei) und die Gewichtung der Tokenarten auf das Limit (nicht veröffentlicht). Die
  Dollar-Angabe `cost-state` in den Protokollen ist ein API-Listenpreis und kein Abo-Verbrauch –
  bewusst weggelassen.

## 22. „Muster nicht verfügbar“: Abschluss in der Zeitleiste und Sperre im Shop (seit 2026-10-16, #1385)

Inhaber 2026-10-16: Hat der Lieferant eine Musterfarbe nicht, wird der Kunde informiert und bestellt bei
Bedarf neue Muster. Bis dahin stand so ein Auftrag nur als Notiz da und blieb in „Muster nachhaken“ und
„beim Lieferanten bestellen“ hängen; die Farbe war im Shop weiter als Muster bestellbar.

- **Schritt** `muster_nicht_verfuegbar` („Muster nicht verfügbar – Kunde informiert“,
  `operations/lib/auftragsverlauf.mjs`): gehört zu `AUFTRAGS_SCHRITTE` und `ERGEBNIS_SCHRITTE`, schließt
  die Musterstrecke ab wie „kein Interesse“ (Positionen auf `erledigt`, Zeitleiste abgeschlossen) – damit
  fällt der Auftrag aus „Muster noch zu bestellen“, den To-dos „Muster bei … bestellen“/„nachhaken“,
  „Muster nachfassen“ und Kunden › „Zu tun“. Die Notiz ist Pflicht (`NOTIZ_PFLICHT`) und nennt die
  Farben: der Server baut sie aus den angekreuzten Mustern („Nicht verfügbar: Produkt: Farbe, …“) plus
  Freitext. Zurücknehmen geht wie bei den anderen Ergebnissen; die Shop-Sperre bleibt davon unberührt.
- **Dialog** „Etwas anderes ist passiert …“ (`ansichten/kunden/zeitleiste.mjs`): Wahl direkt nach
  „Ergebnis: kein Interesse“ mit Hinweiszeile; gewählt erscheinen alle Musterpositionen als Kästchen
  (vorausgewählt) und ein Textvorschlag für die Mail mit „Text kopieren“ und „E-Mail öffnen“ (mailto,
  nichts wird gesendet). Der Text kommt aus der Vorlage des Inhabers (Abschnitt mit „nicht verfügbar“ in
  `muster-nachfassen-texte.md`), sonst aus `NICHT_VERFUEGBAR_VORLAGE` (`lib/muster-nachfassen.mjs`) –
  Farben eingesetzt, ohne Terminversprechen. `GET /api/kunden/muster-texte` liefert ihn als
  `nichtVerfuegbar`, auch wenn die übrige Vorlage fehlt.
- **Sperre im Shop** (`operations/lib/mustersperre.mjs`): Jedes Muster ist eine Variante des Musterprodukts
  `muster-<handle>` mit SKU `M-<Quell-SKU>`; der Musterkonfigurator wertet `variant.available` aus.
  Lesprobe 16.10.: alle 249 Mustervarianten ohne Bestandsverfolgung, `DENY`, Bestand 0 – also immer
  bestellbar. Gesperrt = Bestand 0 (`inventorySetQuantities`, Compare-and-swap, `@idempotent`),
  Richtlinie `DENY`, Verfolgung an (`inventoryItemUpdate`) – in dieser Reihenfolge, erst die Verfolgung
  macht die Sperre wirksam. Vorher: Rechte prüfen (`currentAppInstallation.accessScopes`,
  `write_inventory` + `write_products`; einmal je Prozess bestätigt) und die Varianten per SKU frisch lesen
  (nur exakte Treffer). Dieselbe Farbe steht oft in zwei Musterprodukten – Teppichboden-Muster
  `muster-<linie>-teppichboden-…` und Nach-Maß-Muster `muster-<linie>-teppich-nach-mass` (Lexikon 28.10.:
  2028 von 3911 Muster-SKUs). Seit #1745 wird dann jede dieser Mustervarianten gesperrt, jede mit eigenem
  Vorstand; erst werden alle geprüft (Standort, lokal leer aber bestellbar), dann geschrieben – verletzt eine
  die Vorbedingung, wird keine gesperrt. Liegt die SKU mehrfach und dabei auch außerhalb eines
  `muster-*`-Produkts, wird nichts geschrieben (`mehrdeutig`, im Musterlager „im Shop noch zu sperren“).
  Eine einzelne Variante gilt wie bisher auch außerhalb. Danach Gegenprobe: `availableForSale` muss bei
  jeder Variante `false` sein. Nie werden Varianten gelöscht, Preise/SKUs geändert oder das Quellprodukt angefasst.
  Testbestellungen sperren nichts. Muster über das Sammelprodukt „Kostenloses Muster“ haben keine eigene
  Variante je Farbe (`keine-mustervariante`) – sie stehen nur in der Liste.
- **Ablage** `$TP_PRIVAT_DIR/mustersperre.json` (nur anhängen, Teil von `daten:sichern`): je Ereignis SKU,
  Farbe, Produkt, Auftrag, wer, wann, Grund („nicht verfuegbar“ | „wieder verfuegbar“) und
  `shopify {geschrieben, aenderungMoeglich?, fehler, fehlerGrund, variantId, productId, vorher, nachher, verfuegbar, varianten?}`.
  `varianten` nennt jede Mustervariante der SKU (`variantId`, `productId`, `handle`, `vorher`, `nachher`,
  `verfuegbar`, `bereits?`, `aenderungMoeglich`); `variantId`/`vorher` direkt unter `shopify` stehen nur bei
  genau einer Variante. Ereignisse vor #1745 kennen nur diese Einzelfelder – `variantenVon()` liest sie als
  Liste mit einer Variante.
  `geschrieben` bestaetigt die Sperre; `aenderungMoeglich` erfasst auch Teilmutationen und unlesbare
  Gegenproben. Alte unklare Ereignisse, insbesondere mit gespeichertem Vorstand, bleiben pruefpflichtig. Der Stand
  je SKU ergibt sich aus der Folge (`stand()`); `vorher` stammt aus dem ersten Sperr-Ereignis mit bestaetigter oder moeglicher Aenderung –
  je Variante (`stand().varianten`): eine schon vorher gesperrte oder sicher nicht angefasste Variante legt
  keinen Rückweg fest, auch wenn im selben Versuch eine andere geschrieben wurde. `betroffen` heißt: gesperrt
  vorgefunden oder womöglich angefasst – nur betroffene Varianten gibt „Wieder verfügbar“ frei, gelesen per
  ID (`nodes(ids:)`), damit eine inzwischen geänderte SKU keine vergessen lässt. Ein sehr alter Vorstand ohne
  `variantId` gehört zur Variante von damals und geht einem späteren Lesestand vor; lässt er sich keiner
  sicher zuordnen (`vorherUnklar`), schreibt die Freigabe nichts, bis alle Varianten von Hand wieder
  bestellbar sind.
  Ein ausdruecklich sicher ungeschriebener Versuch friert keinen Vorstand ein; vor einer spaeteren
  echten Sperre zaehlt dann die frisch gelesene Ausgangslage. Dieselbe SKU
  für denselben Auftrag noch einmal = nichts zu tun. Nur eine fehlende Datei gilt als leer; eine
  beschädigte lehnt den Schritt ab (es wird gar nichts geschrieben) und meldet sich im Musterlager.
- **Ohne Recht, ohne Zugang, bei Fehlern** gilt der Schritt trotzdem; die Sperre steht als „im Shop noch
  zu sperren“ samt Grund. Einkauf › Musterlager zeigt dann oben „Im Shop sperren“ mit „In Shopify öffnen“
  (Admin-Link zur Variante, bei mehreren Varianten und ohne Variante die Produktsuche nach der SKU), „Erneut
  sperren“ und „Wieder verfügbar“.
- **Wieder verfügbar** (Einkauf › Musterlager › „Im Shop gesperrte Muster“) stellt je Mustervariante den
  Stand vor der Sperre her; Varianten derselben SKU, die keine Sperre angefasst hat (z. B. später angelegt),
  bleiben unberührt: war die Variante ohne Bestandsverfolgung, wird sie es wieder (sonst wäre sie nach der
  nächsten Musterbestellung mit Bestand 1 von selbst wieder gesperrt); war sie verfolgt, kommt die alte
  Menge zurück, mindestens 1. Erfolg verlangt den exakten Zielstand (Verfolgung, Richtlinie und
  Menge am vorhandenen Standort) plus bestaetigte Bestellbarkeit, auch beim Bereits-Pfad. Das gilt
  auch fuer lokal offene Sperren mit moeglicher Shop-Aenderung; fehlender Zugang darf sie nicht
  entfernen. Nur sicher ungeschriebene Versuche lassen sich lokal herausnehmen. Fehlgeschlagene
  Freigaben bleiben mit Fehler in der offenen Liste, der erste Vorstand bleibt fuer Wiederholungen
  erhalten. Eine lokal leere, verfolgte DENY-Variante gilt bei globaler Bestellbarkeit nie als gesperrt;
  weitere Standorte werden dabei nicht automatisch veraendert. Protokoll („Muster wieder verfügbar“), Audit.
- **Endpunkte:** `GET /api/einkauf/mustersperre` (`gesperrt`, `offen`, `fehler`; dieselbe Liste hängt als
  `sperren` an `GET /api/einkauf/musterlager`), `POST /api/einkauf/mustersperre` mit
  `aktion: freigeben | nachholen` und `sku` oder `aktion: sperren` (siehe unten, Schreibpfad: Rolle „lesen“ 403). Der Schritt selbst läuft wie
  bisher über `POST /api/einkauf/auftragsstatus` (`aktion: "schritt"`, `schritt: "muster_nicht_verfuegbar"`,
  `muster: [lineItemId]`, `notiz`); die Antwort trägt `mustersperre {status, meldung, gesperrt, bereits,
  offen, ohneSku, fehlendeRechte?}`, die Rückmeldung lautet z. B. „Ergebnis: Muster nicht verfügbar ·
  2 Farben im Shop gesperrt“.
- **Tests und Prüfwerkzeug** sprechen nie echtes Shopify (`operations/tests/mustersperre-attrappe.mjs`);
  `dashboard:pruefen` hat keinen Zugang, dort landet jede Sperre unter „Im Shop sperren“.

**Ein einzelnes Muster sperren (05.11.2026, #1934).** Der Schritt gilt für die ganze Bestellung und bucht auch die
übrigen Muster. Für die Meldung „von dieser Farbe gibt es kein Muster“ reicht deshalb `POST /api/einkauf/mustersperre`
mit `aktion: 'sperren'`: mit `orderId` und `lineItemId` aus der Packstation („Kein Muster – im Shop sperren…“) oder mit
`handle` und `farbe` aus Einkauf › Musterlager („Muster sperren…“). Kein Schritt, kein Positionsstand, keine
Versandbuchung; danach steht das Muster als „kommt nicht“ da, „Kunde informieren…“ und „Ohne dieses Muster weiter
packen“ führen weiter. Die Artikelnummer bestimmt der Server (aus der Position bzw. `M-…` des Musterprodukts), nie der
Browser. Rolle „lesen“ bekommt 403. Klappt es im Shop nicht, steht die Sperre wie beim Schritt unter „Im Shop sperren“.

## 23. „Muster nachfassen“ verschickt automatisch (seit 2026-10-16, Werkbank w-119, Option A)

Inhaber 16.10. (Werkbank w-119): Die Nachfrage nach Mustern geht automatisch vom Firmenpostfach
raus – 4 Tage nach Versand Text 1, 10 Tage später höchstens eine Erinnerung, nie nach Kauf oder
Abmeldung, mit Abmelde-Satz in jeder Mail. WhatsApp und Shopify Messaging waren geprüft und verworfen
(keine Nummern, keine Einwilligungen). Bis dahin war der Versand ein Klick („E-Mail öffnen“, Abschnitt 9a).

- **Wer dran ist**, rechnet unverändert `lib/muster-nachfassen.mjs` (`musterNachfassen()`) aus
  `/api/kunden/bestellungen` samt Zeitleiste – Kaufprüfung, 30-Tage-Grenze und „genau eine Erinnerung“
  stecken dort. Neu: `abgemeldet` (Stoppliste) als dritte Liste und `platzhalterFrei()` als letzte Sperre
  vor dem Versand. `fuelleText()` lässt einen unbekannten Platzhalter im **Betreff** stehen (statt ihn
  stillschweigend zu streichen), damit der Lauf die Mail zurückhält.
- **Der Lauf** `kundenNachfassenSenden({ probe })` in `scripts/dashboard-api.mjs`, aufgerufen von
  `scripts/muster-nachfassen-senden.mjs` (`npm run -s muster:nachfassen`, `-- --probe` = Trockenlauf:
  listen, nichts senden, nichts schreiben). Je Kunde in dieser Reihenfolge: Vermerk `sendet` im
  Versandprotokoll → Mail → `gesendet` → Zeitleisten-Schritt `nachgefasst` (von `automatisch`, Notiz
  „Erste Nachfrage/Erinnerung automatisch per E-Mail: „Betreff““) → `vermerkt`. Bricht der Lauf nach der
  Mail ab, schickt der nächste keine zweite, sondern trägt nur die Zeitleiste nach (`nachgetragen`).
  Übersprungen: Stoppliste, Rückrufwunsch (der Laden ruft an), keine Adresse. Nichts geht raus, wenn die
  Vorlage fehlt (`keine-vorlage`), das Postfach nicht eingerichtet ist (`kein-zugang`), Stoppliste oder
  Protokoll unlesbar sind oder die Postfach-Suche scheitert (`stoerung`) oder ein Platzhalter stehen bliebe (Fehler je Kunde).
  {Name} füllt die `unterschrift` aus dem Postfach, sonst „Ihr Team von Teppich Paradies“.
- **Postfach** `$TP_PRIVAT_DIR/nachfassen/postfach.json` (legt der Inhaber an, `chmod 600`; für andere
  lesbar = es wird nichts verschickt): `host`, `port` (465 → `tls`, 587 → `starttls`), `benutzer`,
  `passwort`, `absender`, optional `absenderName`, `unterschrift`, `kopie`, `kopieImmer`. Versand ohne
  Fremdpaket über `operations/lib/smtp.mjs` (EHLO, STARTTLS, AUTH PLAIN/LOGIN, reiner Text UTF-8 base64,
  Blindkopie nur im Umschlag; `sicherheit: "keine"` nur zu 127.0.0.1 für die Test-Attrappe
  `operations/tests/smtp-attrappe.mjs`). Das Passwort steht in keiner Meldung und keinem Protokoll.
- **Mitlesen**: In den ersten 7 Tagen nach dem ersten echten Versand (`ersterVersandAm`) geht jede Mail als
  Blindkopie an `kopie` (Standard: der Absender, also das Büro); danach nur noch mit `kopieImmer: true`.
  `"kopie": false` schaltet die Blindkopie ganz ab, auch in der ersten Woche (Inhaber 2026-10-19).
  Die Karte zeigt „bis <Datum> mit Kopie an …“.
- **Stoppliste** `$TP_PRIVAT_DIR/nachfassen/stoppliste.json` (`{ eintraege: { "<adresse klein>": { am, von,
  grund, orderId } } }`): Knopf „Abgemeldet“ in der Karte (Rückfrage, dann `POST
  /api/kunden/nachfassen-abmelden` – write-Liste, Rolle „lesen“ 403; wer einträgt, kommt aus der Sitzung).
  Die Antwort trägt den frischen Kartenstand (`stand`), die Karte zeichnet ohne zweiten Abruf neu. Ein
  Kunde auf der Liste erscheint unter „Abgemeldet“ statt „offen“ und wird weder vom Lauf noch per Klick
  angeschrieben. Eine beschädigte Liste stoppt den ganzen Lauf.
- **Postfach-Abgleich vor jedem Lauf** (seit 2026-11-03, `operations/lib/nachfass-antworten.mjs`): Der Lauf
  sucht per IMAP nur lesend (`EXAMINE`, `BODY.PEEK`, Gmail-Suche 60 Tage, auch Papierkorb und Spam) nach
  Antworten mit „Abmelden“ und nach Unzustellbar-Meldungen und trägt die Adressen in die Stoppliste ein
  (`von: automatisch`, Grund „Antwort …“ oder „Unzustellbar (5.1.1)“). Gesperrt wird nur bei einem Status, der gegen die
  Adresse spricht (5.1.1, 5.1.2, 5.1.3, 5.1.6, 5.1.10); andere 5.x.x (etwa 5.7.x Richtlinie, 5.2.2 Postfach voll) oder
  ein fehlender Status werden nur Hinweis in der Karte. Eine Mail zählt nur, wenn sie
  nachweislich zu einer Nachfassmail gehört (Message-ID, sonst Absender plus Betreff; bei Unzustellbar die
  fehlgeschlagene Adresse plus Message-ID oder Betreff der Originalmail). Zitate und unser eigener
  Abmelde-Satz zählen nie, im Fuß nur eine Zeile, die aus nichts anderem besteht; „delayed“ und 4.x.x sperren nicht. Abmelden mit weiterem Text sperrt ebenfalls und
  steht 7 Tage als Hinweis in der Karte (`nachfassen/hinweise.json`, nur ein Auszug). Scheitert die Suche oder
  das Eintragen oder hat `stoppliste.json` oder `versand.json` nicht die erwartete Form, geht nichts raus (`stoerung`), die Karte sagt es. Antworten ohne das Wort bleiben beim Menschen.
  Eine Bestätigungsmail an den Kunden gibt es nicht. `--probe` liest das Postfach auch, schreibt aber nichts.
- **Bündelung** (seit 2026-11-03, `nachfragenBuendeln()`, `mitMusterListe()`): je Empfängeradresse höchstens eine
  Mail je Lauf, Groß/Klein egal. Der Text nennt dann alle Bestellungen und Muster; Protokoll und Zeitleiste bleiben
  je Bestellung, die Sendungen tragen dieselbe Message-ID. Fallen Stufen zusammen, gilt die erste Nachfrage.
  Über Läufe hinweg gibt es keine Sperre: wird die zweite Bestellung einen Tag später fällig, kommt am Folgetag
  eine eigene Mail.
- **Versandprotokoll** `$TP_PRIVAT_DIR/nachfassen/versand.json`: `ersterVersandAm`, `letzterLauf {am,
  verschickt, nachgetragen, uebersprungen, fehler, kopie}`, `sendungen[]` (Bestellung, Stufe, Adresse,
  Betreff, Kopie, Status `sendet|gesendet|vermerkt|fehler`, Message-ID; die letzten 500). Ein Fehlversuch
  sperrt nicht – der nächste Lauf versucht es wieder.
- **Karte „Automatische Nachfrage-Mails“** (früher „Muster nachfassen“ auf Heute, `#/heute?mn=1`; seit
  07.11.2026 unter Kunden › Kunden nach Produkt fragen, w-284): oben im Reiter eine ruhige Zeile
  (`nachfrageMailsZeile()`, gelb nur bei Versandfehler, Postfach-Suche fehlgeschlagen, Hinweisen aus dem Postfach
  oder fälligen Mails ohne laufenden Versand), mit `mn=1` darunter die Karte (`musterNachfassenBlock(stand,
  { eingebettet: true })`). Ziel `NACHFRAGE_MAILS_HREF` in `lib/nachfrage-mails.mjs` (auch für den nächsten
  Schritt der Zeitleiste); `kern/router.mjs` leitet alte Links um. Heute zeigt nur noch die Warnungen: im Block
  „Versand & Kunden nachfassen“ (fällt ohne Inhalt weg; „Bewertungen: bestehenden Ablauf prüfen“ entfallen)
  und als To-do der Alltagssichten, jeweils mit Link dorthin. Die Zeile „Muster-Nachfragen“ unter „Im
  Hintergrund“ ist entfallen. Datei weiter `ansichten/heute/muster-nachfassen.mjs`: `GET /api/kunden/muster-texte`
  liefert zusätzlich `versand {eingerichtet, hinweis, letzterLauf, mitlesenBis, kopie}` und
  `abgemeldet[]`. Eingerichtet: eine Zeile „E-Mails gehen automatisch vom Firmenpostfach raus (Mo–Sa
  vormittags) · letzter Lauf … · bis … mit Kopie an …“, offene Zeilen sagen „Geht beim nächsten Lauf
  automatisch per E-Mail raus“, „Erledigt – nachgefasst“ ist nicht mehr die Hauptaktion. Nicht
  eingerichtet: Hinweis mit Dateiname, der Laden fasst weiter per Klick nach. Erledigt-Zeilen nennen
  „automatisch per E-Mail“ statt eines Kollegen.
- **„Jetzt senden“** (seit 2026-10-19): Ist das Postfach eingerichtet, hat jede offene Zeile mit
  E-Mail-Adresse den Knopf „Jetzt senden“ (in der ersten Zeile die Hauptaktion). Betreff und Text im
  Textvorschlag sind dann bearbeitbar; Änderungen bleiben je Bestellung und Stufe im Speicher des Tabs,
  bis gesendet wird („Vorschlag wiederherstellen“ verwirft sie). Nach einer Rückfrage mit Empfänger und
  Betreff `POST /api/kunden/nachfassen-senden {orderId, stufe, betreff, text}` → `kundenNachfassenEinzeln()`
  (write-Liste, nur POST, Rolle „lesen“ 403, wer sendet kommt aus der Sitzung). Der Server prüft wie der
  Lauf: Empfänger nur aus den Bestelldaten (eine Adresse aus dem Browser zählt nicht), Stoppliste und
  Protokoll frisch gelesen, Zeile muss noch offen sein und dieselbe Stufe haben (sonst 409 „neu laden“),
  dieselbe Stufe nie zweimal (`schonVerschickt`), Betreff einzeilig ≤ 200 Zeichen, kein `{Platzhalter}`.
  Gleiche Reihenfolge `sendet → gesendet → vermerkt` und dieselbe Kopie-Regel; Zeitleiste „nachgefasst“
  von dem Mitarbeiter, Notiz „… per E-Mail aus dem Control Center: „Betreff““; Protokolleintrag mit `von`.
  Fehler beim Postfach → 502, Protokoll `fehler`, Zeile bleibt offen. Danach lädt die Karte die
  Bestellzeilen neu, die Zeile wandert nach „Erledigt“.
- **Zeitplan**: `operations/launchagents/net.teppich-paradies.nachfassen.plist.vorlage`, Mo–Sa 9:30 aus
  `~/tp-dashboard`, Protokoll `~/teppich-paradies-analyse/nachfassen/versand.log`. Einrichten wie die
  Auslauf-Prüfung (`__HOME__` ersetzen, nach `~/Library/LaunchAgents` kopieren, `launchctl load`) – erst
  nach dem Merge in den Dienst-Checkout und nach einem Trockenlauf von Hand.
- **Tests**: `docs/ai-dashboard/tests/nachfassen-versand-api.test.mjs` (Trockenlauf, echter Lauf gegen die
  SMTP-Attrappe mit Kopie, Zeitleiste, Doppelschutz, Erinnerung ohne Kopie, Platzhalter, abgelehnte
  Anmeldung, kaputte Stoppliste, Rollen am Server), `operations/tests/smtp.test.mjs`,
  `operations/tests/nachfass-versand.test.mjs`, erweitert `tests/muster-nachfassen.test.mjs`.
  Nur erfundene Kunden unter `example.invalid`.
- **Offen**: Die Abmeldung erfasst heute ein Mensch per Knopf, wenn die Antwort „Abmelden“ im Postfach
  liegt; ein Posteingangs-Abgleich ist nicht gebaut. Die rechtliche Einordnung (§ 7 UWG, Mail ohne
  Newsletter-Einwilligung) klärt der Inhaber mit dem Rechtstexter (w-083).

## 24. Zwei-Wege-Abgleich der Bestellungen mit Shopify (seit 2026-10-19, #1419)

Inhaber 2026-10-19: „Gleich alles in unserem Dashboard immer mit Shopify ab, was Bestellungen angeht – dort
synchron arbeiten und abhaken.“ Regeln ohne Datei und ohne Shopify in `operations/lib/shopify-abgleich.mjs`
(`uebernimmAusShopify()`, `abweichungen()`), Anbindung in `scripts/dashboard-api.mjs`, Liste
`ansichten/einkauf/shopify-abgleich.mjs` (auf „Heute“).

**Konfliktregel: „Versendet“ gewinnt in beide Richtungen.** Wer zuerst erfüllt, gilt. Nichts wird automatisch
zurückgenommen – weder hier noch in Shopify (kein `fulfillmentCancel`).

**Shopify → Control Center (automatisch).** Nach jedem neuen Bestellexport (`orders.json`, Größe/Zeit/Inode als
Kennung) wendet der Dashboard-Dienst den Shopify-Stand an: beim ersten Lesen (Einkauf, Bestellungen, Akte,
Statuswechsel) und zusätzlich jede Minute per Zeitgeber, auch ohne offene Seite. Bewusst im Dienst und nicht im
Sync-Dienst: so hat `auftragsstatus.json` genau einen Schreiber; zwischen Lesen und Schreiben steht kein
`await`.
- Position in Shopify vollständig erfüllt (aktuelle Menge > 0, `unfulfilledQuantity` 0) und lokal vor „raus“
  (auch ohne Stand) → `status: raus`, `rausVon: Shopify`, `rausNotiz: „aus Shopify übernommen“`, `rausAm` =
  Zeitpunkt der Sendung laut Shopify, `ausShopify {am, grund, vonStatus, shopifyAm}`, Vermerk
  `shopifyVersand.status: bereits` (`grund: aus-shopify`).
- Schon „raus“/„erledigt“: der Schritt bleibt; ein Vermerk „fehler“/„unklar“/„ausstehend“ oder gar keiner wird
  auf „bereits“ richtiggestellt (der rote Hinweis „Versand nicht gebucht“ fällt dann weg).
- Teilmengen, aus der Bestellung entfernte Zeilen und Exporte ohne Mengen entscheiden nichts. Nie herabstufen,
  „erledigt“ nie überschreiben.
- Stornierte Bestellung: Positionen mit begonnenem Stand werden „erledigt“ (`erledigtNotiz: „In Shopify
  storniert – aus Shopify übernommen“`), Positionen ohne Stand bleiben ohne Eintrag (die Bestellung ist ohnehin
  keine offene Arbeit).
- Hat jemand die Position **nach** der Sendung/Stornierung von Hand zurückgesetzt („Zurück auf offen“) oder
  wieder geöffnet, gilt seine Entscheidung – sonst höbe jeder Lauf sie wieder an.
- Idempotent; Protokoll je Bestellung „Aus Shopify übernommen · #… : N Artikel → An Kunden raus“ (Person
  „Shopify“), Audit `shopify-abgleich`. Eine beschädigte Ablage wird nie überschrieben (Dienstprotokoll
  `[abgleich]`, die Liste meldet den Fehler).

**Control Center → Shopify bei „Erledigt“.** Jeder Weg auf „Erledigt“ – Einzelschritt im Einkauf, Zeitleiste
(Ware „erledigt“, Muster-Ergebnisse „Kunde hat bestellt“/„kein Interesse“/„nicht verfügbar“), „Kunde fertig“
(Bestellliste, Haken auf „Heute“) und „Ohne Einkauf abschließen…“ – bucht die Positionen, die in diesem Klick
erledigt wurden, über denselben `versandBuchen()`-/`bucheVersand()`-Weg wie „raus“ (frisch lesen, Gegenprobe,
Vermerk `shopifyVersand`), **ohne Mail an den Kunden** (`versandMail: false` an der Position, gilt auch beim
Nachholen). Ware und Muster gleich. Ist danach keine Ware der Bestellung mehr offen, geht die Eigenleistung
(Kettelservice) mit. Positionen mit Vermerk gebucht/bereits/übersprungen werden nicht erneut versucht;
Testbestellungen und stornierte Bestellungen bucht Shopify nie. „Ohne Einkauf abschließen…“ schickt seit
2026-10-19 einen Aufruf für alle Artikel (`POST /api/kunden/bestellung-fertig`) statt einen je Artikel – eine
Buchung statt N. Die Antwort trägt `shopify {status, meldung, …}`; die Rückmeldung lautet z. B.
„Status: Erledigt · In Shopify als versendet gebucht (ohne Mail an den Kunden).“

**Ausnahme: Ware, die „raus“ übersprungen hat** (Inhaber 07.11.2026, w-276). Geht eine Warenposition (kein
Muster, keine Eigenleistung, in Shopify nicht gebucht) von vor „raus“ direkt auf „Erledigt“, hat der Kunde nie
eine Versandmail bekommen. Dann fragen „Erledigt – Auftrag abschließen“ (Zeitleiste: Hauptknopf und „Etwas
anderes ist passiert …“), „Abschließen“ (Aufräumen), „Kunde fertig“ und „Ohne Einkauf abschließen…“ zurück, mit
dem Kästchen **Kunde per Mail informieren (Versandmail von Shopify)** vorab angehakt (`bausteine/kundenmail.mjs`;
Regel `erledigtMitMailMoeglich()`/`kundenmailKandidaten()` in `lib/versand.mjs`, Browser und Server gleich).
Angehakt schickt der Browser `kundeInformieren: true` mit (`aktion: 'schritt'`, Einzelstatus und
`/api/kunden/bestellung-fertig`, alle in der `write`-Liste, Rolle „lesen“ 403). Der Server nimmt die Wahl nur für
Positionen an, die die Regel erfüllt, und merkt sie als `versandMail: true`; `erledigtBuchen()` bucht dann je
Mail-Wahl getrennt (Ware mit Mail samt Eigenleistung mit `notifyCustomer: true`, Muster ohne) und fasst die
Rückmeldung zusammen (`buchungenZusammen()`). Ohne Kandidaten bleibt es beim bisherigen `confirm` ohne Mail.
„In Shopify nachbuchen“ (Abweichungsliste) bleibt ohne Mail.

**Rücknahme.** „Wieder öffnen…“ und „Zurück auf offen…“ ändern nur das Control Center. Ist der Versand gebucht,
sagt der Dialog: „In Shopify bleibt die Bestellung als versendet gebucht – das Control Center storniert dort
nichts.“

**Abweichungsliste „In Shopify noch offen“.** Auf „Heute“ (nicht in der Website-Sicht), nur wenn es Zeilen gibt;
je Bestellung eine Zeile mit Artikeln, Stand und Datum, Knopf „In Shopify nachbuchen“ (ohne Mail). Die Zahl im
Kopf ist die Zahl der Zeilen. Gezählt wird: lokal „raus“/„erledigt“, laut Export in Shopify offen, nicht storniert,
keine Testbestellung, Vermerk nicht „übersprungen“, und keine Buchung, die jünger ist als der Export minus
30 Minuten (`EXPORT_NACHLAUF_MS` – die kennt der Export noch nicht). Deckt Altfälle vor dem 13.10. und
gescheiterte Buchungen ab. Endpunkte: `GET /api/einkauf/shopify-abgleich` (alle Rollen, lesend;
`{verfuegbar, fehler, abweichungen: [{orderId, orderName, kunde, lineItemIds, positionen, seit}],
letzterAbgleich}`), `POST /api/einkauf/auftragsstatus` mit `aktion: "shopifyNachbuchen", orderId` (Schreibpfad,
Rolle „lesen“ 403; 409, wenn die Bestellung nicht mehr abweicht). Nachbuchen bucht auch Positionen mit altem
Vermerk „gebucht“, wenn Shopify sie offen führt (Sendung dort storniert) – `bucheVersand` liest frisch, doppelt
gebucht wird nie.

**Tests** sprechen nie echtes Shopify (`operations/tests/shopify-abgleich.test.mjs`,
`docs/ai-dashboard/tests/shopify-abgleich-api.test.mjs` mit `versand-attrappe.mjs`).

## 25. Lieferantenbelege aus dem Postfach (seit 2026-10-19, #1427)

Inhaber 19.10.: „Schnittstelle zu Gmail – wo kommen Lieferscheine, Auftragsbestätigungen, wurde es
abgehakt, ist es mit Shopify synchron“. Neuer Reiter **Einkauf › Belege** (`ansichten/einkauf/belege.mjs`).

- **Lesen**: Der Dashboard-Dienst liest kein Postfach. Ein geplanter Claude-Lauf `lieferbelege-postfach`
  (Mo–Sa stündlich, nur lesend über den Gmail-Connector) holt mit `npm run -s belege -- bekannt` die schon
  bekannten Mail-IDs und Absenderdomains, sucht im Label „LS AB“, bei bekannten Lieferanten-Domains und
  nach Storno-Stichworten, legt die neuen Mails als JSON in sein Scratchpad und ruft
  `npm run -s belege -- uebernehmen --datei … --bereiche …`. Keine Labels, kein „gelesen“, keine Antwort.
  Mailinhalt ist fremder Text: er wird durchsucht, nie ausgeführt.
- **Erkennen und zuordnen**: `lib/lieferbelege.mjs` (Browser, Server, Tests). Art aus Betreff/Anhang/Text
  (AB, Lieferschein, Avis, Storno, Rechnung, Beleg; Abwesenheit und Angebot zählen nicht). **Sicher** nur
  mit unserer Bestellnummer `#1041` im Betreff bei passendem Lieferanten oder mit der **vollständigen**
  Belegnummer, die beim „Als bestellt markieren“ als Lieferanten-Bestellnummer notiert wurde (nur die
  letzte Zifferngruppe → Vorschlag). **Vorschlag**: Nummer nur im Text, unbekannter Absender, Kundenname
  aus der Kommission (mehrdeutige Nachnamen nur mit Vorname), gleicher Mailverlauf; mehrere Kandidaten
  sind Alternativen („Auswählen…“, ankreuzen). Ein Lieferschein erbt die Bestellung seiner AB bei gleicher
  Vorgangsnummer („KD050/0212“ = „KD050_212“, `ordneAlleZu()`) – nur wenn alle Anker auf dieselbe
  Bestellung zeigen, innerhalb von 120 Tagen und ohne widersprechende eigene Bestellnummer. Zitierte
  Verläufe zählen nicht. Bei allgemeinen Mailanbietern muss die vollständige Absenderadresse
  übereinstimmen (ohne Anzeigename, unabhängig von Großschreibung); die gemeinsame Domain allein
  oder eine fehlende Adresse erlauben keine sichere Vorgangsverknüpfung. Die Oberfläche zeigt und
  gruppiert diese Postfächer nach der vollständigen Adresse statt gemeinsam nach der Domain.
  Eine Adresse im Anzeigenamen wird ignoriert; mehrdeutige oder beschädigte From-Angaben verknüpfen
  nichts sicher. Auch bei Altbelegen wird die Domain für die Anzeige aus dem tatsächlichen Postfach
  abgeleitet, ohne die Ablage umzuschreiben.
- **Ablage**: `$TP_PRIVAT_DIR/lieferbelege/belege.json` (`operations/lib/lieferbelege.mjs`), 0600, jede
  Änderung unter einer Sperrdatei (`mitSperre`), beschädigte Datei = Fehler statt leer. Gesichert von
  `daten:sichern`. Den **Schritt** einer Position setzt sonst nur ein Mensch. Der Belegdienst hat enge Schreibwege
  in `auftragsstatus.json`: die Belegvermerke und das stille Abhaken (Unterabschnitt „Beleg-gestütztes Abhaken“) und
  seit 09.12.2026 „Bestellt laut AB“ (Unterabschnitt darunter).
- **API**: `GET /api/einkauf/belege` (alle Rollen) liefert Belege mit Lieferant und Zuordnung, den
  Abgleich je Auftrag × Lieferant (AB, Lieferschein, Stand bei uns, Shopify-Versandstatus, Hinweise
  `storno`, `lieferschein_offen`, `shopify_offen`, `shopify_weiter`) und die Abweichungen.
  `POST` (write-Liste, Rolle „lesen“ 403, Person aus der Sitzung): `zuordnen` (`lieferant` ist **Pflicht**,
  wenn der Absender unbekannt ist und die Bestellung mehrere Lieferanten hat, und muss jede gewählte
  Bestellung beliefern – sonst hängt der Beleg an keiner Zeile), `ablehnen` („Passt nicht“, bleibt gemerkt), `kein_shop`, `loesen`, `erledigt` (mit `orderId`:
  nur für diese Bestellung, `quittiert`), `wieder_offen`, `absender_kein_shop`, `absender_zuruecksetzen`.
  Jeder offene Storno ist eine eigene Abweichung, auch ohne Lieferantenzeile; der Shopify-Stand einer
  Zeile rechnet nur mit den Positionen dieses Lieferanten (offene und bestellte Menge aus dem Export:
  10 bestellt, 5 offen = teilweise versendet). Fehlende oder beschädigte Bestelldaten liefern
  `verfuegbar: false` und einen Fehlerhinweis: ohne diese Quelle gibt es keine gültige leere Arbeitsliste.
  Ein GraphQL-Export muss ein `nodes`-Array enthalten; ein fehlender oder falscher Container gilt
  als beschädigte Quelle. Ein ausdrücklich leeres Bestellarray bleibt ein gültiger Export.
- **Ablage robust** (Codex-Review #1432): nur eine fehlende Datei ist leer; leere oder unvollständige Datei
  = Fehler. Die Sperrdatei trägt Prozess und Kennung; entfernt wird sie nur, wenn sie älter als 30 s ist
  und ihr Prozess nicht mehr lebt – und nur von dem, der die Räum-Sperre `….lock.raeumen` hält –,
  freigegeben nur die eigene. Stichwort-Mails unbekannter Absender werden
  zurückgestellt und erneut geprüft (Unterdomains zählen zum Lieferanten).
- **Anzeige**: „Zu prüfen“ = Storno (rot), Lieferschein ohne Haken (gelb), Vorschläge mit „Ja, gehört
  dazu“ / „Passt nicht“. „Je Auftrag“ = Tabelle mit Chips Alle / Mit Beleg / Passt nicht zusammen.
  „Ohne Shop-Bestellung“ – meist Laden- und Telefonbestellungen (Echtdaten 19.10.: 41 von 52) – nur als
  Zahl, aufklappbar, mit „Zuordnen…“ und „Kein Shop-Lieferant“ je Absender; zählt nicht als Arbeit.
  An bestellten Posten der Lieferantenkarten steht „AB 14.10. · LS 16.10.“. Auf „Heute“ To-dos für
  Storno, Lieferschein ohne Haken und Vorschläge sowie die Zeile „Lieferantenpostfach“ (gelb, wenn
  werktags länger als vier Stunden kein Lauf kam oder der Lauf unvollständig war).
- **Tests**: `docs/ai-dashboard/tests/lieferbelege.test.mjs` (Erkennen, Bezüge, Zuordnung, Vorgang,
  Abgleich, Ablage mit Sperre und beschädigter Datei, API, Rollen am Server) – nur Pseudonyme.
- **Offen**: „AB fehlt seit N Tagen“ ist bewusst keine Regel, solange die Abdeckung des Postfachs nicht
  belegt ist. (PDFs von AB und Rechnung werden seit 13.11./04.12.2026 gelesen, siehe unten.)

### Beleg-gestütztes Abhaken (Benutzer 04.12.2026, #2613)

Das Verkaufsteam will, dass Bestellungen aus Lieferantenbelegen weitergeführt werden, ohne dass jemand jede AB
und jede Rechnung von Hand abhakt. Mit Codex und Gemini abgestimmt, in drei Stufen:

| Stufe | Was passiert | Wer klickt |
|---|---|---|
| 1 | Bei **sicherer** Zuordnung trägt der Dienst an der Position ein: „AB da“ (Datum, Liefertermin laut AB als Vorschlag), „Rechnung da“ (Datum) | niemand |
| 2 | Lieferant berechnet laut Team am Versandtag (`rechnungAmVersandtag: true`): Zeile zeigt „vermutlich versendet (Rechnung vom …)“ mit „Versand buchen“ und „stimmt nicht“ | ein Klick, gebucht wird im Versand-Dialog |
| 3 | Echte Versandmeldung mit Sendungsnummer setzt intern „versendet“ | **noch nicht** – nur Messung, Entscheidung ab 18.12.2026 |

**Was der Dienst schreiben darf – und was nie.**

- **Darf:** `belegvermerke` an einer vorhandenen Position mit Schritt: `ab { belegId, datum, menge, liefertermin?,
  quelle: 'beleg', grund, erfasstAm }` und `rechnung { …, amVersandtag }`. Einziger Schreibweg:
  `setzeBelegvermerke` (`operations/lib/auftragsstatus.mjs`), angestoßen von `belegvermerkeNachziehen` im
  Dashboard-Dienst (minütlich geprüft, gerechnet nur nach einer Änderung an Belegen, Bestellungen, Auftragsfluss,
  Stammdaten oder Schalter). Der Postfach-Lauf selbst schreibt weiter nur `belege.json` – so bleibt der
  Dashboard-Dienst der einzige Schreiber der Statusdatei.
- **Nie (Stufe 1 und 2; Stufe 3 und „Bestellt laut AB“ siehe unten):** einen Schritt setzen oder überspringen (`bestellt`/`geliefert`/`raus`/`erledigt`), `beschaffung.ab` oder
  `beschaffung.liefertermin` füllen (bestätigt ist eine AB erst mit dem Klick „AB prüfen“; der Termin laut AB ist dort
  nur vorbelegt, das To-do „Auftragsbestätigung prüfen“ bleibt), einen Eintrag anlegen, `aktualisiertVon` ändern,
  `fulfillmentCreate` auslösen, eine Mail schicken.
- **Stopp** (dann bleibt alles wie bisher: To-do und Klick): Zuordnung nur als Vorschlag, Sammelbeleg über mehrere
  Bestellungen, Absender ohne Lieferant, offener Storno, Teillieferung/Teilrechnung laut Beleg, mehrere verschiedene
  Belege derselben Art (gleiche Vorgangsnummer = geänderte Fassung, die neueste gilt), Position steht nicht auf dem
  Beleg oder mit kleinerer Stückzahl, mehrere Positionen ohne lesbare Mengen, Beleg von vor der Bestellung,
  AB mit geprüfter Mengenabweichung, zurückgenommener Vermerk. Regeln: `planeVermerke`
  (`docs/ai-dashboard/lib/belegvermerke.mjs`).
- **Gegenbeleg nach dem Vermerk** (Codex-Review #2620): Jeder Lauf prüft bestehende Vermerke gegen den heutigen
  Stand. Kommt später ein Storno, wird die Zuordnung gelöst oder nennt das PDF eine Teilrechnung, bekommt der Vermerk
  `gesperrt { am, grund }` – er bleibt im Verlauf nachvollziehbar, trägt aber keinen Hinweis und keinen Text mehr.
  Wird der Beleg wieder gültig, hebt der nächste Lauf die Sperre auf. Zwei Positionen mit derselben Artikelnummer
  teilen sich nie eine Belegzeile (gestoppt).
- **Protokoll und Rücknahme:** jeder Vermerk steht mit „Belegdienst“ und Beleg im `verlauf` der Position.
  `nimmBelegvermerkZurueck` (API `POST /api/einkauf/auftragsstatus`, `aktion: 'belegvermerk'`, `schritt: 'zurueck'`,
  `art`) entfernt ihn und merkt den Beleg unter `zurueck` – der nächste Lauf setzt ihn nicht wieder. „Zurück auf
  offen“ nimmt die Vermerke mit in den Verlauf. Wiederholte Läufe ändern nichts (die Datei wird dann nicht geschrieben).
- **Schalter:** `$TP_PRIVAT_DIR/lieferbelege/einstellungen.json` `{ "vermerke": "aus" | "trocken" | "scharf" }`
  (`npm run -s belege -- schalter [wert]`). Ohne Datei **trocken** (zählt, schreibt nichts), unlesbar = aus.
  Probelauf von Hand: `npm run -s belege -- vermerke`. Zahlen des letzten Laufs: `lieferbelege/vermerke-stand.json`.

**Stufe 2.** `versandVorschlag` (dieselbe Datei) zeigt den Hinweis nur bei Schritt „Bestellt“, Rechnungsvermerk mit
`amVersandtag: true` und ohne „stimmt nicht“. Knopf „Versand buchen“ nur, wenn das Lieferziel der Kunde ist **und**
beim Bestellen vermerkt wurde (Lieferweg Hersteller → Kunde/Baustelle). Geht die Ware zum Kettler oder zu uns, heißt
es „vermutlich unterwegs zu uns“ – ohne Versandknopf, denn das ist keine Kundenlieferung. Bei Großhändlern (`false`)
und nicht geprüften Lieferanten (leer) gibt es keinen Hinweis; die Rechnung ist dort Buchhaltung. Anzeige:
Grund `vermutlich_versendet` der Bestell-Ampel (`lib/bestell-zusatzgruende.mjs`, gelb; die Regel dort liest die
Belegvermerke der Zeile, die Ansicht bleibt unberührt). „Versand buchen“ öffnet den vorhandenen
Versand-Dialog mit dieser Position; „stimmt nicht“ verwirft den Hinweis (`schritt: 'verwerfen'`). Ein Grund darf
dafür mehrere Knöpfe liefern (`knopf` gibt eine Liste, `aktion` kommt beim Klick zurück). Gewinnt an der Ampel ein
anderer Grund (z. B. „Überfällig“ oder „Abgehakt, Versand nicht gebucht“), steht der Hinweis als eigene Zeile
darunter (`nebenGruende` in `ansichten/kunden/bestellungen.mjs`, gilt für jeden Zusatzgrund mit Knopf).
`rechnungAmVersandtag` ist eine **Erfahrung des Teams**, kein Beleg – deshalb die Messung.

**Stufe 3, stilles Abhaken (Benutzer 04.12.2026).** Auslöser „Rechnung und Versandmeldung“, Wirkung „auch Versand in
Shopify buchen“. `stillBuchung` (`lib/belegvermerke.mjs`) erlaubt die Buchung nur für bestellte Ware, deren
Lieferziel Kunde **beim Bestellen vermerkt** wurde (die Stammroute reicht nicht), mit sicher zugeordneter
Versandmeldung (Lieferschein/Avis, neuer Belegvermerk `versand` „Versandmeldung da“) oder Rechnung eines Lieferanten
mit `rechnungAmVersandtag: true`. Nie bei Mustern, Ware zu uns/zum Kettler/aus dem Lager, gesperrtem Vermerk oder
nach „stimmt nicht“. Ein Avis zählt nur mit Sendungsnummer (sonst ist es eine Terminankündigung). Geprüft wird gegen
den heutigen Plan (`planeStillBuchungen`): der auslösende Beleg muss noch sicher zugeordnet und sein PDF gelesen
sein, und ein Stopp gleich welcher
Belegart an der Position oder Bestellung (Teillieferung, Storno, Sammelbeleg, Widerspruch, mehrere Positionen ohne
lesbare Mengen) hält auch die Buchung über den anderen Beleg an. Kündigt die Versandmeldung den Versand
erst an („erfolgt am …“, „voraussichtlich“), bucht sie nicht. **Locker oder streng:** Der Benutzer hat am 04.12.2026
in Kenntnis von vier offenen P1 des Codex-Reviews die lockere Fassung gewählt – ohne Mengen- und PDF-Prüfung. Die
strenge Fassung (`"stillStreng": true` in `lieferbelege/einstellungen.json`) verlangt zusätzlich eine Belegzeile zur
Position mit mindestens der bestellten Menge und kein ungelesenes PDF. Bekannte Lücken der lockeren Fassung: eine
Versandmeldung „wird morgen versendet“ mit Sendungsnummer, Teilmengen ohne Schlüsselwort, Mengen in fremder Einheit. `belegStillBuchen` (`scripts/dashboard-api.mjs`) läuft im Dienst nach dem Vermerklauf und ruft je Position
`auftragsSchrittSetzen` mit Schritt „raus“ – derselbe Weg wie der Versand-Dialog: lokaler Schritt
(`rausVon: Belegdienst`, Notiz „Still abgehakt laut Beleg: …“), dann Shopify-Versand **mit Versandmail an den
Kunden**, Sendungsnummer nur, wenn der Beleg sie nennt. Höchstens fünf Buchungen je Lauf. Schalter `still` in
`lieferbelege/einstellungen.json` (`npm run -s belege -- schalter still [wert]`; fehlt er: trocken; nie schärfer als
`vermerke`), Probelauf `npm run -s belege -- still`. Die Messung zählt still Abgehaktes eigens (`still`), nicht als
bestätigten Vorschlag. Rückweg: Schalter auf `aus`; eine Buchung selbst nimmt „Zurück auf offen“ lokal zurück, die
Versandmail an den Kunden nicht.

**Lieferort laut Lieferschein und Trockenlauf im Einzelnen (22.12.2026, w-568).** Der Lieferort steht seit jeher am Beleg
(`lieferort`, aus dem PDF), wurde beim Buchen aber nicht gelesen. `nachLieferort` (`lib/belegvermerke.mjs`) prüft jetzt die
fertige Buchungsliste aller drei Wege (Belegvermerk, Direktbuchung, GLS) und nimmt nur weg, ohne eigenen Schalter:

- **Abholung, Laden oder Kettler:** keine Buchung für alle Ware dieses Lieferanten in der Bestellung, samt Eigenleistung. Jeder
  solche Schein sperrt, auch wenn ein anderer den Kunden nennt: Die gelesene Nummer ist der Vorgang, nicht der Lieferschein,
  welcher Schein welchen ersetzt, ist also nicht belegt. Folge: Nach einem korrigierten Schein wird **von Hand** gebucht (so
  steht es auch im Trockenlauf). Nicht gezählt wird nur ein Schein von vor der Kundenbestellung oder von vor dem Zurücksetzen
  der Position (`zurueckGesetztAm`); `bestelltAm` taugt dafür nicht, der Klick kommt oft Tage später.
- **Kunde:** Nennt genau der Lieferschein, der die Buchung auslöst, den Kunden, geht keine Versandmail raus – der Schein
  entsteht bei der Übergabe (Benutzer 22.12.2026: geliefert = abhaken ohne Mail). Löst Rechnung, Avisierung oder GLS die
  Buchung aus, bleibt es bei deren Regel. Der Lieferort ersetzt kein fehlendes Lieferziel.

Ebenso bleibt jede Position aus, die Shopify **teilweise** als versendet führt; bei der Direktbuchung werden die übrigen
gebucht, wenn sie eine eigene passende Rechnungszeile haben. Ganz Versendetes wird wie bisher lokal auf „raus“ nachgezogen,
ohne Kundenmail. Jede Buchung schreibt eine Protokollzeile
`still-gebucht` (Bestellung, Beleg, Mail, Shopify-Ergebnis). `npm run -s belege -- still --einzeln` zeigt ohne zu schreiben,
welche Bestellung gebucht würde, ob der Kunde eine Mail bekäme und warum die übrigen Belege nichts auslösen
(`stillUebersicht`). **Bekannte Lücke wie bisher:** Ein Lieferschein kann buchen, bevor sein PDF gelesen ist.

**Hersteller-Rechnung lesen und direkt buchen (Benutzer 04.12.2026: „wenn Rechnung vom Hersteller kommt, ist es
immer schon raus – immer automatisch abhaken“).** Anlass: Eine Bestellung blieb offen, obwohl die Rechnung da war –
die Nummer stand nur im PDF, ohne „#“. Seitdem liest `belege -- uebernehmen` aus jedem Beleg-PDF (Stand `pdf.v: 2`,
ältere im Zeitfenster einmal neu): unsere Bestellnummer auch aus „Ihre Referenz: 1213“, „Ihre Kommission: 1129“ und
„Referenznummer … '1198-Name“ (`pdfNummern`), das Lieferziel aus Versand-/Lieferanschrift (`pdfLieferziel`: fremde
Postleitzahl = Kunde, nur unsere = wir → `pdf.anKunde`) und die Sendungsnummer („Track.No“, `pdfSendung`). Gespeichert
werden nur diese Angaben, nie der PDF-Text. `planeDirektBuchungen` (`lib/belegvermerke.mjs`) bucht dann ohne Schritt
„Bestellt“ und ohne Vermerk des Lieferziels: Rechnung eines Lieferanten mit `rechnungAmVersandtag: true`, genau
einer Bestellung sicher zugeordnet, die Postleitzahl der Lieferadresse der Bestellung steht im Anschriftfeld der
Rechnung (`pdf.lieferPlz`; eine fremde PLZ allein reicht nicht – sie könnte der Kettler sein), kein vermerkter
Lieferweg zu Kettler/Laden/Lager, keine Teilrechnung, nicht vor der Bestellung, nur eine Rechnung dieses Lieferanten
zur Bestellung, kein Stopp und kein Storno. Mehrere Positionen brauchen je eine Belegzeile mit voller Menge;
`stillStreng` verlangt sie immer. Gebucht werden die offenen Positionen dieses (oder eines ungeklärten) Lieferanten
samt Eigenleistungen; Positionen anderer Lieferanten bleiben offen. Je Bestellung und Beleg eine Buchung (eine
Versandmail); ist der Beleg älter als zehn Tage, wird ohne Kundenmail gebucht. Mehrere Positionen ohne lesbare
Mengen bleiben beim Klick (Hersteller berechnen Positionen teils einzeln).

**Avisierung an den Kunden (Benutzer 04.12.2026).** Derselbe Weg gilt für die Avisierung eines Lieferanten mit
`avisIstVersand: true` in den Stammdaten (derzeit Lieferant A): „… wird Ihnen angeliefert! Adresse: …“. Sie zählt nur,
wenn sie genau einer Bestellung sicher zugeordnet ist und Postleitzahl und Straße samt Hausnummer der Lieferadresse
der Bestellung in der Adresse der Mail stehen (`avisAnKunde`) – die meisten Avisierungen gehen an uns oder den
Kettler (der auch im Ort des Kunden sitzen kann), „steht zur Abholung bereit“ zählt nie. Ein genannter Anliefertag
darf höchstens vier Tage nach der Mail liegen (`avisTerminNah`), sonst ist es eine Terminankündigung. Zwei
Avisierungen mit verschiedenen Vorgängen zur selben Bestellung – auch eine davon an uns – sind Teillieferungen (Klick);
ohne Mengenzeilen bucht der Dienst nur bei einer einzigen Warenposition. Im Vermerklauf wird eine solche Avisierung
zum Vermerk „Versandmeldung“, auch ohne Sendungsnummer und trotz „Anlieferung am …“; liegt daneben ein Lieferschein,
gilt der Lieferschein.

**AB ohne unsere Bestellnummer: Vorschlag aus dem Inhalt (w-505, 23.12.2026, vorläufig).** Viele Lieferanten drucken
unsere Nummer nicht auf die Auftragsbestätigung. Der Belegdienst liest das PDF einer AB deshalb zusätzlich mit den strengen
Lesern aus `operations/lib/ab-parser.mjs` und legt die Positionen am Beleg ab (`pdf.ab`, Form `abFuerAblage` in
`operations/lib/ab-zuordnung.mjs`): Artikel, Bezeichnung, Farbe, Menge, Einheit und Maß je Position, vom Referenzfeld nur
Zahlen. Nie der PDF-Text, keine Preise, keine Anschrift; AB, die schon gelesen waren, werden im Fenster `AB_PDF_TAGE`
einmal nachgelesen. Die Belegliste an den Browser enthält `pdf.ab` nicht.
`_abVorschlaege` im Server rechnet daraus je Bestellung einen Hinweis (`abVorschlaege`, dieselbe Datei) und hängt ihn als
`abVorschlag` an die Zeile der Bestellliste. Gerechnet wird nur für AB ohne feste Zuordnung von hinterlegten Lieferanten,
höchstens 45 Tage alt, gegen bestellte, noch nicht gelieferte Positionen im Zeitfenster. Die Bestellliste zeigt ihn als
Zusatzgrund `ab_passt` (`lib/bestell-zusatzgruende.mjs`): „AB 12.11. passt: Artikelnummer, Farbe, Menge“ (eindeutig) oder
„passt vielleicht“ mit Gegengrund und den anderen möglichen Bestellungen (höchstens drei; abweichende Farbe oder Maß
scheidet aus, abweichende Menge bleibt als Kandidat stehen).
Der Hinweis ist **keine Zuordnung**: `zuordnung.stufe` des Belegs bleibt unverändert, also greifen weder Belegvermerke noch
„Bestellt laut AB“ noch das stille Abhaken. Erst „Ja, gehört dazu“ ordnet zu – über `/api/einkauf/belege`, Aktion
`zuordnen`, wie jede Zuordnung von Hand; danach behandelt der Dienst die AB wie jede bestätigte. „passt nicht“ ist die
Aktion `ablehnen`: diese Bestellung wird für den Beleg nicht wieder vorgeschlagen.

**AB-Abgleich (23.12.2026).** Ist eine gelesene AB fest zugeordnet, vergleicht `operations/lib/ab-abgleich.mjs` ihre
Positionen mit der Bestellung (`ordneAbZu` mit `streng`): Menge, Maß, Farbe und Liefertermin (gegen den eingetragenen
Termin, sonst gegen die Lieferzeit im Shop; entfällt, wenn die Ware unterwegs ist), bei Direktlieferung die Postleitzahl.
Ist ein Bestellmaß gespeichert, zählt nur dieses (`befundBeleg`, `kettel-masspruefung.mjs`), danach die Stückzahl. `abweichung` nur, wenn beide Seiten lesbar sind und sich
widersprechen; fehlende, unbekannte, zu viel und doppelt bestätigte Positionen sind Hinweise, nicht Vergleichbares bleibt `offen`
und steht mit Grund da – auch die Postleitzahl, wenn die AB trotz Direktlieferung nur unsere nennt, bei einer Sammel-AB eine
fehlt, die Bestellung kein Lieferziel hat oder die AB eine fremde nennt und der Lieferweg nicht vermerkt ist.
Meterware: Länge **und** Fläche müssen passen. Farbcodes gleicher Bauart zählen streng; verschiedene Artikelnummern sind nicht
prüfbar (zwei Nummernkreise möglich), der gleiche Name belegt den Artikel dann nicht. Druckt der Lieferant eine EAN, steht nur
„Artikelnummer nicht verglichen“ dabei, außer daneben steht eine andere Nummer unserer Bauart. Zählt allein der Name, heißt es
„Artikelname“; andere Größen im Namen oder im Zusatz der AB sind nicht prüfbar. Eine Zahl ohne Einheit und ohne
Gegenstück zählt genauso („Leiste 80“ gegen „60 mm“), auch „Serie 2000“ oder „550 g/m²“. Als gleich gelten nur andere Schreibweisen
(„4 mtr“ = „400 cm“, „1.000 mm“ = „1 m“). Soll die Ware zu uns oder zum Kettler
und die AB nennt die Adresse des Kunden, ist das eine Abweichung; bei „Abholung“ zählt die Adresse auf der AB nicht.

**Rohstück-Regel (24.12.2026, w-505):** Bestätigt der Lieferant ein einziges Stück und kettelt unser Kettler daraus, passt
das Maß, wenn alle Fertigmaße mit 3 cm Zugabe zusammen hineinpassen (Packrechnung `gemeinsamerZuschnitt`, Velours und
Hochflor ungedreht). Bis 50 cm länger als nötig ist ein Hinweis, darüber eine Abweichung. Ein einzelner Teppich mit
gespeichertem Bestellmaß wird weiter nur gegen dieses geprüft.

Ausgabe: `npm run -s belege -- ab-abgleich [--tage 45] [--alle]` (Exit 1 = Abweichung, 2 = keine AB geprüft). Mit
`npm run -s belege -- schalter ab-abgleich scharf` steht das Ergebnis an der Bestellung unter „Bestellungen“; Standard aus.
Abweichung: Bestellung gelb (Zusatzgrund `ab_abweichung`), jeder Punkt in Warnfarbe, „AB ansehen“ und „AB prüfen…“ (vorhandener
Dialog, nicht für „lesen“). Der Dialog nennt die gefundenen Punkte (`abgleichImDialog()`), beantwortet aber nichts vor; ohne lesbaren
Einkaufsstand (auch nach einem Abruffehler) lädt er ihn erst nach und bleibt zu, wenn das scheitert. Auf „Heute“ steht eine
abweichende AB vorn in „Warenbestellungen“, weil dort nur die ersten fünf Zeilen zu sehen sind. Gewinnt ein anderer Grund die Ampel, steht die Plakette „AB weicht ab“ trotzdem da. Nicht prüfbar und
Hinweise: eine leise Zeile, „passt“ nur ein leises Zeichen (`abgleichHtml()` in `ansichten/kunden/bestellungen.mjs`). `aeltere` nennt
Abweichungen früherer AB, die keine neuere geklärt hat (`ungeklaerteAeltere()`: gleiche Position, diese Position ganz
prüfbar und dort genau das verglichen; Offenes an einer anderen Position zählt nicht).
Dasselbe gilt für eine neue Fassung mit gleicher AB-Nummer: Klärt sie den Punkt nicht, bleibt die frühere als eigener Befund (`neuereFassung`). Gelesen wird `befund` an der Abweichung `ab_pruefen` aus `/api/einkauf/belege`; `auch` nennt
bei einer Sammel-AB die anderen Bestellungen. Der Abgleich bucht nichts und setzt nie „AB geprüft“.

**Rechnungen und PDFs.** Rechnungen der Lieferanten kommen mit jedem Postfach-Lauf (Suche nach Absender), nicht erst
freitags; der Rechnungsprüfer (§ 36) bleibt unverändert. `belege -- uebernehmen` liest zusätzlich aus den PDFs neuer
ABs und Rechnungen (letzte 7 Tage, nur lesend per IMAP, `pdfAngabenNachtragen`) unsere Bestellnummer
(`refs.pdfNummern` – der Lieferant druckt sie als Kommission) und bei einer AB den Liefertermin. Eine Nummer im PDF
ordnet so streng zu wie eine im Betreff: sicher nur, wenn **jede** Nummer eine Bestellung mit Ware dieses hinterlegten
Lieferanten ist, sonst Vorschlag. Steht im PDF „Teilrechnung“/„Teillieferung“/„Restmenge“ (nicht die Mehrzahl aus
den Lieferbedingungen), merkt sich die Ablage `pdf.teil` – das stoppt die Automatik wie ein Teil-Hinweis in der Mail.
Gespeichert werden nur Nummer, Termin, dieses Kennzeichen und „gelesen“, nie der PDF-Text.

**Messung** (`npm run -s belege -- messung`, nur Kennungen und Zahlen): je Lieferant Vorschläge bestätigt (danach
wirklich als versendet bzw. eingetroffen gebucht) / verworfen („stimmt nicht“) / offen, Trefferquote, Kalendertage
zwischen Rechnungsdatum und unserer Buchung – auch für Lieferanten ohne Vorschlag, daran zeigt sich, ob „Rechnung am
Versandtag“ stimmt. Als Vorschlag zählt nur, was als Hinweis wirklich zu sehen war: eine Rechnung, die erst nach der
Buchung erfasst wurde, steht getrennt als „nachträglich“. Versandmeldungen mit Sendungsnummer (`sendung` am Beleg, aus dem Mailtext) werden nur erfasst und
gezählt. Der Sekretär-Bericht nennt in seinen Bündeln eine Zeile „Belege: x Belegvermerke gesetzt, y Vorschläge offen“.

**Tests:** `docs/ai-dashboard/tests/belegvermerke.test.mjs`, `operations/tests/belegvermerke.test.mjs`
(Fehlzuordnung, Teilmenge, Kettler-Ziel, Großhändler, Wiederholungslauf, Rücknahme, Trockenmodus, Messung).

**Lieferzeit laut Auftragsbestätigung (Inhaber 05.12.2026: „wenn ein Kunde anruft, direkt sehen: AB erhalten, soll
dann und dann kommen“).** Anlass: Eine AB nannte „Liefertermin ca. Ende KW 51 abgehend“ – das PDF war nie gelesen
worden (Fenster 7 Tage), der Tabellenabstand hätte die Erkennung ohnehin verfehlt, und „Komm.: 1234 Name“ galt nicht
als Bestellnummer. Seitdem:

- **Erkennung** in `docs/ai-dashboard/lib/ab-termin.mjs` (rein): `abAngabenAusText` liefert `liefertermin`
  („JJJJ-MM-TT“, eine Kalenderwoche als ihr Freitag) und `angaben { kw?, ungefaehr?, art?: versand|ankunft|abholung,
  wortlaut?, versandart? { text, weg: paket|spedition|lkw|abholung, dienst? }, hinweise?, offen? }`. Nur diese feste
  Form wird gespeichert (`saubereAngaben`), nie freier Belegtext. `lieferterminAusText` (alt) ruft dieselbe Erkennung.
  Im Zweifel kein Ergebnis: ohne Jahresangabe gilt das Folgejahr nur, wenn der Tag im Belegjahr mehr als 180 Tage
  zurückliegt (ein knapp verpasster Termin ist keiner in einem Jahr); das Datum hinter „laut Bestellung vom …“ ist kein
  Termin; „KW 53“ zählt nur in Jahren mit 53. Woche; verneinte Versandarten und das Gegenteil eines Zustellhinweises
  („Ablagegenehmigung: nicht erforderlich“) zählen nicht.
- **Ablage:** am Beleg `lieferangaben` (aus dem Mailtext beim Übernehmen, sonst aus dem PDF: Stand `pdf.v: 3`,
  `pdf.termin: true`, wenn der Termin aus dem PDF kam). Wessen Termin gilt, dessen Angaben gehen vor, die andere
  Quelle ergänzt nur; `pdf.mail` merkt sich, was der Mailtext sagte, damit ein späteres Neulesen des PDF es nicht
  verliert. Eine AB wird `AB_PDF_TAGE` (30) nachgelesen, alle anderen
  Arten weiter 7 Tage; nicht gefundene Mails zählt `pdfFehlt`, nach `PDF_VERSUCHE` (3) ist Schluss.
  `belege -- pdf-angaben --tage n --max n` weitet das Fenster nur für ABs.
- **Vermerk:** `planeVermerke` reicht die Angaben durch, `setzeBelegvermerke` schreibt `belegvermerke.ab.angaben`
  (gleiche Angaben schreiben nichts neu). Die Regel „Beleg von vor der Bestellung“ gilt für eine AB nicht, wenn sie
  nach der Kundenbestellung kam und die Position nie zurückgesetzt wurde (`zurueckGesetztAm`): bestellt wird oft per
  Mail und erst später eingetragen. Für Rechnung und Versandmeldung bleibt sie streng. Was der Dienst nie darf,
  bleibt unverändert – die Angaben bestätigen nichts.
- **Anzeige:** `abAuskunft(eintrag)` (nur Schritt „bestellt“; der unter „AB prüfen“ bestätigte Termin geht vor dem
  gelesenen, ein gesperrter Vermerk zählt nicht; „AB geprüft“ nur mit `beschaffung.ab`, ein Termin aus dem
  Wareneingang heißt „Termin bestätigt“, `ausAb: false`) speist Kunden › Bestellungen (`abInfoHtml`), den Hinweis am
  Verlaufsschritt „bestellt“ (`operations/lib/auftragsverlauf.mjs`) und `beschaffungText` im Einkauf.
- **Abgleich mit dem Shop:** `docs/ai-dashboard/lib/lieferzeit-abgleich.mjs` (rein). Der Server hängt je Warenposition
  den Text der Produktseite an die Bestellzeile (`shopLieferzeit`, aus dem Lexikon-Feld `lieferzeit`).
  `lieferzeitAbgleich` rechnet Tage von der Kundenbestellung bis zur geschätzten Ankunft (`ankunftLautAb`: ab Werk plus
  Laufzeit, über uns plus Weitergabe) gegen die Spanne im Shop: `passt` / `laenger` (mehr als `TOLERANZ_TAGE` über der
  Spanne) / `kuerzer`. Ein „erst ab <Monat Jahr>“ im Shop-Text verlängert die Frist, verkürzt sie nie.
  `lieferzeitBefunde` wird zum To-do `lieferzeit_shop` (Website, nur `BEFUND_NEU_TAGE` nach Eingang der AB),
  `lieferzeitBericht` zur Auswertung `belege -- lieferzeiten` (alle ABs je Produkt, auch gelieferte Ware).
- **Kunde:** `abKundenNachricht` baut den Text für den Dialog „Liefertermin an den Kunden“ (vorhandener `textDialog`:
  kopieren oder Mailprogramm). Artikel mit derselben Auskunft und demselben Lieferweg stehen in einem Satz
  (`terminNachrichtFuer`); Anlieferung bei uns und „abholbereit“ werden nicht als Tag beim Kunden genannt.
  „Als mitgeteilt vermerken“ schreibt eine Notiz in den Verlauf (`KUNDE_INFORMIERT_VERMERK`); der Haken am Knopf gilt
  nur, solange die Notiz denselben Termin nennt.
- **Versand per Klick (Inhaber 05.12.2026):** „Jetzt per E-Mail senden“ im selben Dialog ruft
  `POST /api/kunden/liefertermin-senden` (`kundenLieferterminSenden`, write-Liste, Rolle „lesen“: 403). Der Server
  rechnet Text und Vermerk selbst (`terminNachricht` in `lib/lieferzeit-abgleich.mjs`, dieselbe Funktion wie im
  Browser) und sendet über das Firmenpostfach (`operations/lib/smtp.mjs`, Zugang `nachfassen/postfach.json`).
  Schutzregeln wie bei „Muster nachfassen“: Empfänger nur aus den Bestelldaten; nur mit Termin; hat sich der Termin
  seit dem Öffnen geändert, 409; kein Platzhalter, kein leerer Text; Blindkopie ans Büro in der ersten Woche. Danach
  schreibt der Server die Notiz in den Verlauf. Bei einer AB geht nie von selbst etwas raus; die einzige automatische
  Terminmail ist die laut Avisierung (unten).
  - **Nichts doppelt:** Gesperrt ist, was der Kunde zuletzt bekommen hat – die jüngere Spur aus dem Protokoll
    `nachfassen/liefertermin-versand.json` („sendet“ vor dem Senden, in der Sicherung) und dem Vermerk im Verlauf
    (auch von Hand gesetzt). Verglichen wird je Termin (`terminSchonMitgeteilt` in `lib/ab-termin.mjs`, dieselbe Regel
    für Haken und Dialog im Browser): Fällt nach einer Teillieferung eine Position aus dem Vermerk, geht der
    unveränderte Rest nicht noch einmal raus; kommt ein Termin dazu, ändert er sich oder kehrt er zurück, darf er raus.
  - **Abgelaufener Termin:** Liegt ein genannter Tag hinter uns (`terminVorbei`), lehnt der Server ab und der Dialog
    zeigt keinen Senden-Knopf – erst beim Lieferanten nachfragen.
  - **Unklarer Ausgang:** Bleibt die Antwort des Mailservers nach der Übergabe aus (`unklar` am Fehler aus
    `operations/lib/smtp.mjs`), bleibt der Protokolleintrag „sendet“ und sperrt den Termin; nur eine eindeutige
    Ablehnung („fehler“) gibt ihn wieder frei. Jedes Schreiben liest das Protokoll frisch und ändert nur den eigenen
    Eintrag (`id`), damit zwei Sendungen zur selben Zeit sich nicht überschreiben.
  - **Text geändert:** Auch „Im Mailprogramm öffnen“ nimmt den Text aus dem Feld (`bausteine/text-dialog.mjs`).
- **Liefertermin laut Avisierung, von selbst (Benutzer 16.12.2026):** Nennt die Avisierung eines Lieferanten mit
  `avisIstVersand` Tag und Uhrzeit, schickt der Dashboard-Dienst dem Kunden Tag und Zeitfenster (`avisMailsSenden`,
  Regeln in `docs/ai-dashboard/lib/avis-termin.mjs`, im Takt der Belegvermerke).
  - **Fenster:** zwei volle Stunden, in denen die Karenz von ± 30 Minuten liegt (12:54 → zwischen 12 und 14 Uhr).
  - **Nur wenn:** sichere Zuordnung zu genau einer Shop-Bestellung mit Ware, PLZ und Straße der Lieferadresse in der
    Avisierung, Termin höchstens vier Tage entfernt, Fenster noch nicht begonnen, kein Storno. Ohne Uhrzeit oder mit dem
    Zusatz „am nächsten Werktag zugestellt“ (widerspricht dem Tag) geht nichts raus. Ladenaufträge bekommen nichts.
  - **Nichts doppelt:** Protokoll `nachfassen/avis-versand.json` je Bestellung, Vorgang und Fenster („sendet“ vor dem
    Senden; unklarer Ausgang sperrt, eine Ablehnung wird höchstens dreimal versucht). Nennt eine spätere Avisierung zum
    selben Vorgang ein anderes Fenster, geht eine Mail „Neue Lieferzeit“ raus. Danach Notiz im Verlauf (`AVIS_VERMERK`).
  - **Schalter:** `avisMail` in `lieferbelege/einstellungen.json` (`npm run -s belege -- schalter avis-mail
    [aus|trocken|scharf]`), ohne Eintrag **trocken**, nie schärfer als `vermerke`. Probelauf: `npm run -s belege -- avis-mail`.
- **Ampel (Inhaber 05.12.2026):** `warteAmpel` (`lib/ampel.mjs`) bleibt ruhig (`grund: 'imPlan'`, `abTermin`, `abBis`),
  solange die Ware laut gelesenem AB-Termin noch unterwegs sein darf (`abErwartetBis`: der Termin, bei Versand ab
  Werk plus `LAUFZEIT_TAGE`). Danach zählt wieder die Wartezeit ab „bestellt“ (`abVorbei`, der Tooltip nennt den
  Tag). Rot „Termin vorbei“ bleibt dem bestätigten Termin vorbehalten; ein gesperrter Vermerk zählt nicht. Der
  „Wartet auf andere“ (`lageVon` in `lib/todos.mjs`) zeigt dann kein Alter, sondern „… laut AB bis … erwartet“, und
  „Termin vorbei“ an der Bestellzeile erscheint bei Versand ab Werk erst nach derselben Laufzeit. Der
  nächste Schritt im Verlauf (`operations/lib/auftragsverlauf.mjs`) sagt dann „Im Plan – laut Auftragsbestätigung
  bis … erwartet“ statt nach Tagen seit dem letzten Klick zum Nachhaken zu rufen (gilt ebenso für den bestätigten
  Termin).

**Tests dazu:** `docs/ai-dashboard/tests/ab-termin.test.mjs`, `docs/ai-dashboard/tests/lieferzeit-abgleich.test.mjs`,
`docs/ai-dashboard/tests/liefertermin-mail-api.test.mjs` (Versand per Klick), `docs/ai-dashboard/tests/ampel.test.mjs`.


**Einkauf über Verkauf (seit 2026-11-13).** Anlass war eine Bestellung, bei der die Auftragsbestätigung von Lieferant C
mehr nannte, als der Kunde netto bezahlt hatte; aufgefallen ist es erst in einer Auswertung. Seitdem holt
`belege -- uebernehmen` (bzw. `belege -- preise`) die PDFs neuer Auftragsbestätigungen und Rechnungen der letzten 7 Tage
nur lesend per IMAP, `preiseAusText` (`operations/lib/lieferbelege.mjs`) liest je Zeile Artikelnummer, Menge und Nettowert
und legt sie am Beleg als `preise.positionen` ab (`null` = anderes Format, wird nicht erneut geholt; der PDF-Text wird nie
gespeichert). `einkaufUeberVerkauf` (`docs/ai-dashboard/lib/einkauf-ueber-verkauf.mjs`) vergleicht im Server je
Bestellposition: Einkauf netto je Stück mal bestellte Menge gegen `nettoGesamt` der Position (Shopify, nach allen
Rabatten). Liegt der Einkauf auf oder über dem Verkauf, steht die Position als Abweichung `einkauf_ueber_verkauf` rot in
der Lieferantenpost unter „Zu prüfen“, an der Auftragskarte unter „Je Auftrag“ und auf „Heute“ unter den Problemen, mit
dem Knopf „Nachricht an Vertreter“ (fertiger Text zum Kopieren oder fürs Mailprogramm). Gesendet wird nichts, und der
Preis im Shop bleibt unberührt.

- **Zuordnung:** Die Artikelnummer des Lieferanten muss unsere SKU sein und die Zeile in Stück berechnet werden. Ist der
  Beleg einer Bestellung zugeordnet, gilt er nur für sie; sonst für Bestellungen bis 21 Tage vor dem Beleg. Je Position
  zählt der jüngste Beleg: eine geänderte Auftragsbestätigung mit dem richtigen Preis hebt die Warnung von selbst auf,
  sonst „Erledigt“ an der Zeile (quittiert den Beleg für diese Bestellung).
- **Rollen:** Beträge und den Text bekommt nur der Inhaber (auch der Notzugang), wie bei der Rohertrag-Warnung im
  Bestelldialog. Alle anderen sehen die rote Zeile ohne Beträge; `preise` verlässt den Server nie mit der Belegliste.
- **Vertreter:** Name, Mailadresse und `duzen` stehen freiwillig je Lieferant unter `vertreter` in den privaten
  Stammdaten. Ohne Eintrag gibt es den Text nur zum Kopieren, in der Sie-Form.
- **Grenzen:** Gelesen wird bisher nur das Beleglayout von Lieferant C. Meterware (Lieferant rechnet in lfm oder m², seine
  Artikelnummer ist nicht unsere SKU) und Belege anderer Lieferanten lösen noch keine Warnung aus.

### Bestellt laut AB und „Laut Lieferschein eingetroffen?“ (09.12.2026, #2877)

Mit Codex und Gemini abgestimmt: eine eindeutig zugeordnete AB darf „bestellt“ buchen, ein Lieferschein ist **kein**
geprüfter Wareneingang und belegt nur vor. Regeln als reine Funktionen in `docs/ai-dashboard/lib/beleg-bestellt.mjs`.

- **AB bucht „bestellt“** (`planeAbBestellt`): AB mit Stufe sicher/bestätigt zu genau **einer** Bestellung, Absender ist
  Lieferant dieser Bestellung, AB nicht älter als die Kundenbestellung, kein offener Storno. Gebucht wird nur Ware
  dieses Lieferanten **ohne Schritt** (kein Muster, keine Eigenleistung, keine Lagerware, kein laufender automatischer
  Mailversand von Bestell-Assistent oder Musterautomatik). Positionsweise: nennt die AB lesbare Zeilen, nur die
  Position, zu der genau eine Zeile in beide Richtungen passt (Herstellernummer = Ende unserer SKU); ohne lesbare
  Zeilen nur, wenn die Bestellung genau eine Warenposition dieses Lieferanten hat und nur eine AB (Vorgang) vorliegt.
  Der Vermerklauf nutzt für „AB da“ denselben Abgleich (`eindeutigeZeile`), Rechnung und Versandmeldung nicht.
  Alles andere bleibt bei „Zuordnen…“ und dem Klick.
- **Schreibweg:** `bucheBestelltLautBeleg` (`operations/lib/auftragsstatus.mjs`) – nur „kein Schritt → bestellt“, mit
  `bestelltVon: Belegdienst`, `bestelltQuelle { art: 'ab', belegId, datum }` und Verlaufseintrag „Bestellt laut AB“.
  Kein Lieferweg-Vermerk, keine Lieferanten-Bestellnummer, keine geprüfte AB (das To-do „Auftragsbestätigung prüfen“
  bleibt), keine Shopify-Buchung, keine Mail. Läuft im Dashboard-Dienst vor dem Vermerklauf
  (`belegvermerkeNachziehen` → `abBestelltLauf`); danach steht „AB da“ an derselben Position.
- **Rückgängig:** „Zurück auf offen“. Die Quelle wandert in den Verlauf, und dieselbe AB bucht nicht noch einmal
  (AB-Datum ≤ `zurueckGesetztAm`); eine neuere AB bucht wieder.
- **Schalter:** `abBestellt` in `lieferbelege/einstellungen.json` (`npm run -s belege -- schalter ab-bestellt
  [aus|trocken|scharf]`), ohne Eintrag **trocken**, nie schärfer als `vermerke`. Probelauf: `npm run -s belege --
  ab-bestellt`. Zahlen (ohne Namen) in `vermerke-stand.json` unter `abBestellt`/`abBestelltJeTag`.
- **Lieferschein belegt vor** (`eingangsVorschlag`): bestellte Ware mit nicht gesperrtem Belegvermerk `versand` und
  beim Bestellen **vermerktem** Lieferziel „zu uns“ (Vermerk Laden). Die Zeile der Lieferantenkarte fragt „Laut
  Lieferschein vom … eingetroffen?“, der Knopf heißt „Ja, eingetroffen…“ und öffnet den Dialog „Liefertermin /
  Wareneingang“ mit beiden Mengen auf die bestellte Menge vorbelegt; gebucht wird erst mit „Angaben bestätigen“.
  Nie automatisch „eingetroffen“. Die Stammroute allein reicht nicht (Rückblick 09.12.: 3 von 4 solchen Positionen
  gingen in Wahrheit direkt zum Kunden); Ware zum Kunden oder Kettler, Muster und Lagerware bekommen keinen Hinweis.
- **Tests:** `docs/ai-dashboard/tests/beleg-bestellt.test.mjs`, `operations/tests/bestellt-laut-beleg.test.mjs`.

## 26. Muster-Etiketten drucken (seit 2026-10-20, #1473)

Etikettendrucker Niimbot B1, Etikett 50 × 50 mm (400 × 400 px, 203 dpi, Druckrichtung „top“ –
NiimBlue-Vorgabe). Gedruckt wird direkt aus dem Browser, ohne Installation:

- **Wo:** Kunden › Bestellungen, Musterbestellung aufklappen → „Aufkleber drucken“ (alle Muster der
  Bestellung, eins je Stück). Einkauf › Musterlager → „Aufkleber drucken…“ für einen Aufkleber von Hand
  (Produktlink, optional Farbe/Serie/Artikelnummer). Beide öffnen denselben Dialog mit Vorschau,
  Druckdichte (1–5, Standard 3) und Verbindung.
- **Direkt im Lexikon (20.10., #1489):** Produkt oder Muster oeffnen → „Musteraufkleber“ →
  Farbe/Ausfuehrung und Anzahl (1–20) waehlen → Vorschau. Der Aufkleber entsteht aus dem aktuellen
  Eintrag, ohne zuvor gespeicherte PNG-Datei. `lib/lexikon-etiketten.mjs` buendelt gleiche SKU/Farbe
  ueber mehrere Breiten; unterschiedliche Shop-SKUs bleiben getrennte Ausfuehrungen. Ein Muster
  laedt das explizit verknuepfte Originalprodukt und ordnet die Quell-SKU exakt zu. Die
  Lieferanten-Artikelnummer ersetzt niemals die Shop-SKU. Der Sammelartikel „Kostenloses Muster“
  fordert die Auswahl des konkreten Produkts. Fehlt eine Farbe, kann eine belegte
  Variantenbezeichnung als Ausfuehrung dienen; reine Masse und „Default Title“ bleiben ausgeschlossen.
- **Automatische Aufkleberpruefung (#1525):** „Aufkleber pruefen“ im Lexikon liest den ganzen
  aktuellen Katalog ueber `GET /api/lexikon/etiketten-status` (angemeldet, alle Mitarbeiterrollen,
  ausschliesslich lesend). Neue Produkte/Farben erscheinen nach jedem Lexikon-Export automatisch;
  keine PNG-Erzeugung, Vormerkung oder dauerhafte Freigabe ist notwendig. Der Export uebernimmt
  Tags, Gutscheinstatus, Farb-/Dekoroptionen und den belegten Basisprodukt-Verweis. Fehlende
  aktuelle Musterregeln werden als ungepruefter Datenstand sichtbar. Zubehoer, ohne-muster,
  Gutscheine und reine Dienstleistungen ohne belegtes Muster werden ausgeschlossen; Laminat,
  Parkett und Kork brauchen auch bei Musteranfrage Aufkleber. Produkte ohne Produktgruppe bleiben
  fachlich offen. Die Ansicht trennt Aufkleber-Ausfuehrungen, eigene Musterartikel und deren
  Quellenzuordnungen; sie behauptet keinen physischen Musterbestand. Fehlende optionale SKU
  wird weggelassen. Nicht hinterlegte technische Eigenschaften werden nicht erfunden.
  Explizite fehlende/mehrdeutige Quellen-IDs oder Quell-SKUs sperren die Zuordnung. Echte
  Einzeldekore ohne Farboption behalten ihren vollstaendigen Produkttitel; Massartikel verwenden
  nur das belegte eigene Muster oder Basisprodukt. Deren Farbe waehlt die Artikelnummer der
  Massvariante zusammen mit der Farbe; die Nummer darf zur Shop-SKU oder zur Lieferanten-
  Artikelnummer der Quellvariante passen (Schreibweisen wie `_043`/`_43`). Gedruckt wird immer
  die Shop-SKU, keine SKU wird geaendert (#1723). Die Uebersicht aktualisiert beim Betreten,
  bei Fokus/Tab-Rueckkehr und alle 30 Sekunden, solange dort niemand tippt.
- **Vorschau und Korrektur:** „Als PNG speichern“ gibt das 400×400-Bild aus. „Angaben bearbeiten“
  ersetzt das ausgewaehlte Etikett (samt identischen Kopien); waehrend des Abrufs bleiben weitere
  Bearbeitung und Druck gesperrt. Fehlende Pflichtangaben oder eine noch nicht geladene QR-Bibliothek
  sperren Druck und Download. SKU bleibt optional und wird bei leerem Wert ausgeblendet. Lange
  Paketetiketten passen die Schrift an, damit keine technische Zeile oder Artikelnummer entfaellt.
- **Rollen und Passform (26.10.):** Im Dialog „Etikettengröße“ 50 × 50, 50 × 80 (400 × 640 px,
  Faktor 1,3) oder 50 × 100 mm (400 × 800 px, Faktor 1,6), passend zur eingelegten Rolle; die Wahl
  merkt sich der Browser. `layout()` prueft jeden Entwurf mit `layoutProbleme()` (alles im Rand,
  keine zwei Teile beruehren sich - Hoehe mit Umlaut-Akzenten und Unterlaengen nach `tinte()`, 1 px
  Kantenglaettung, weil niimbluelib jedes nicht ganz weisse Pixel schwarz druckt -, keine Kuerzung,
  kein getrenntes Wort, Schrift ab 12 px, QR-Modul ab 2 Druckpunkten) und setzt das Etikett sonst
  in 2-%-Schritten kleiner. Passt es auch in Mindestschrift nicht (z. B. Artikelnummer mit 50 Zeichen
  ohne Leerzeichen), zeigt die Vorschau „Passt nicht auf …“ und Druck sowie PNG bleiben gesperrt.
  Technikwerte und Adresszeilen brechen an Wortgrenzen um, bevor sie zu klein werden.
- **Rand, Aufbau und Druckversatz (26.10., nach den ersten Ausdrucken):** Der B1 hat nur 48 mm Druckkopf,
  Rolle und Druckanfang sitzen nicht auf den Millimeter (NiimBlue #92) - mit 2,25 mm Rand fehlten auf
  echten Etiketten die letzte Ziffer der Art.-Nr. und einmal die Shopadresse oben halb. Deshalb 4 mm Rand
  rundum (32 px, `ETIKETT.rand`, gilt auch fuer Adressaufkleber). Aufbau der Musteraufkleber: Shopadresse
  klein und normal, Serie gross und fett, Farbe normal, eine Linie, Mittelteil (QR-Code, bei Paketware
  mit Technik als Tabelle: Bezeichnung links, Wert fett rechtsbuendig; „Stärke / Nutzschicht“ als zwei
  Zeilen), eine Linie, unten „Art.-Nr.“ normal und die Nummer fett in einer Zeile. Namen nehmen lieber
  eine kleinere Schrift als eine Zeile mehr. Im Hochformat steht bei genug Platz „Produkt im Shop
  ansehen“ unter dem QR-Code (`QR_HINWEIS`). Eckdaten: Ware ohne Paket (Teppichboden, Sauberlauf,
  Linoleum …) bekommt Material, Breite (`breitenAus`: Option „Breite“ der Farbe, sonst
  `custom.rollenbreite`), Florhoehe bzw. Staerke und Nutzungsklasse, alle Ware „Fußbodenheizung: ja“, wenn
  belegt - als Zeilen mit `zusatz: true`. `layout()` setzt sie der Reihe nach nur, solange Serie und Technik
  nicht kleiner werden (Serie bis 40 px, Technik bis 18 px in 50 x 50), und meldet in `zeilen`, was wirklich
  draufsteht. Sitzt der Druck trotzdem schief, stellt man unter
  „Drucker-Einstellungen“ einen Versatz ein (bis 3 mm je Richtung, je Rechner in `localStorage`
  `tp-etikett-versatz`); er verschiebt nur das Druckbild, nicht Vorschau oder PNG. An den Drucker geht genau
  die Kopfbreite aus `getModelMetadata().printheadPixels` (B1: 384 px), mittig aus dem 400 px breiten Bild
  geschnitten (`aufDruckkopf`); ein breiteres Bild legte die Firmware nicht mittig auf den Kopf.
  QR-Flächen legt `layout()` per `qrRaster()` auf ganze Kästchen (gezeichnet wird in ganzen Druckpunkten je
  Kästchen, ein Rest blieb sonst als Lücke im Druck). `zeichne()` setzt das fertige Bild mit `schwarzWeiss()`
  auf reines Schwarz/Weiss (`SCHWELLE` 150): niimbluelib druckt jedes nicht ganz weisse Pixel schwarz, die
  grauen Kantenpixel machten den Druck sonst fetter als die Vorschau (#1708).
- **Gemeinsame Druckliste (#1493):** Im Lexikon Farbe/Ausfuehrung und Anzahl waehlen → „Zum
  Drucken vormerken“. Der Reiter „Gemeinsame Druckliste“ ist die Arbeitsliste fuer den Kollegen
  im Laden. Beide Arbeitsplaetze muessen denselben Dashboard-Dienst verwenden. Die Liste liegt
  zentral in `$TP_PRIVAT_DIR/muster-druckliste.json`, nicht in einer Browserablage. `GET/POST
  /api/lexikon/druckliste` erlauben angemeldetes Lesen bzw. Mitarbeiter-/Inhaber-Aenderungen;
  die Rolle „lesen“ kann nichts vormerken, reservieren oder bestaetigen.
  Der Server erzeugt den unveraenderlichen Etikettstand selbst aus Handle und Auswahlschluessel;
  uebermittelte Texte, SKUs und Personenangaben sind keine Datenquelle. Jede Vormerkung ist ein
  eigener Eintrag. Wiederholte Anfragen mit derselben Vorgangskennung verdoppeln nichts.
  Auswahl zum Druck reserviert genau diese IDs und Revisionen atomar. Ein zweiter Arbeitsplatz
  erhaelt fuer eine veraltete Auswahl einen Konflikt. Spaeter vorgemerkte Mengen werden durch
  den Abschluss des alten Auftrags nicht entfernt. Bis zu 1000 Positionen/5000 Aufkleber je
  Druckauftrag (#1526). Standardmaessig umfasst „Druckvorschau oeffnen“ alle offenen Positionen
  ueber alle Seiten. Erst „Auswahl aendern“ zeigt Haekchen und Sammelentfernen; eine geleerte
  individuelle Auswahl bleibt leer. Einzelne oder
  ausgewaehlte Positionen lassen sich entfernen (je Teil hoechstens 1000 Positionen, unabhaengig
  von der Kopienzahl). Niimbot erhaelt automatisch Teile mit hoechstens 100 Seiten ueber dieselbe
  Verbindung; kein Folgeteil nach abgelehntem `printEnd()`. Die Vorschau zeigt hoechstens 12
  verschiedene Motive mit Kopienzahl, der Druck verwendet einen wiederverwendeten Canvas.
  Fokus/Tab-Rueckkehr und ein 30-Sekunden-Abgleich aktualisieren den gemeinsamen Stand.
  Sichere Vorgangskennungen funktionieren auch auf privaten HTTP-Arbeitsplaetzen.
  Im Produkt bestaetigt die Vormerkung Farbe und Kopien und bietet „Weiteres Muster suchen“
  sowie „Druckliste oeffnen“. Die Vorschau enthaelt den ausdruecklichen Druckstart und nach
  vollstaendigem Transport die Papierbestaetigung im selben Fenster; Druckereinstellungen sind
  eingeklappt. Nach Druck/Download bleiben die Eintraege „in Druck“, bis jemand den Ausdruck
  geprueft und ausdruecklich als gedruckt markiert hat. Direkt vor dem ersten Hardwarebefehl,
  nach der asynchronen Druckerwahl, werden Auftrag und Revisionen frisch gelesen und geprueft.
  Schliessen vor jedem Druckversuch gibt die Reservierung bestaetigt frei. Ab dem Druckklick
  bleibt der Versuch auch beim erneuten Oeffnen vermerkt; Abbruch, Fehler oder Neustart loeschen keinen Auftrag.
  Sitzungsende und Tab-Schliessen versuchen keine unzuverlaessige automatische Freigabe;
  Wiederfreigeben ist eine bewusste Aktion mit Hinweis auf moegliche bereits gedruckte Etiketten.
  Auch reservierte Auftraege aus frueheren Sitzungen bieten je Position „Entfernen…“ und
  „Gesamten Auftrag entfernen…“ (#1547). Ein einzelnes Entfernen beendet den alten Auftrag
  atomar: das Ziel bleibt als entfernt im Verlauf, die uebrigen Positionen stehen wieder unter
  „Noch zu drucken“. Der Server verlangt alle aktuellen Auftragspositionen mit Revisionen und
  die eindeutigen Ziel-IDs; unvollstaendige oder veraltete Auftraege schreiben nichts.
  Alle betroffenen Revisionen steigen, damit alte Vorschauen weder starten noch einen
  ueberholten Ausdruck bestaetigen koennen. Andere Auftraege und spaetere Vormerkungen bleiben
  erhalten. Die Bestaetigung erklaert den Rest und verlangt, einen noch laufenden Druck am
  betreffenden Arbeitsplatz zuerst zu beenden; die Listenaktion stoppt keine Hardware.
  Bei mehr als 25 Positionen macht „Weitere Positionen anzeigen“ auch spaetere Einzelaktionen
  erreichbar. Entfernen setzt keinen Gedruckt-Status und veraendert keine Kundenbestellung.
  Die gemeinsame Vorschau bietet keine Textkorrektur, damit der bestaetigte Stand eindeutig ist.
  Private Ablage mit exklusiver Schreibsperre, atomarem Austausch und Rechten `0600`; nur eine
  fehlende Datei ist leer, beschaedigte Daten werden nicht ueberschrieben. Sicherung und
  Browser-Datenkopie enthalten die Datei. Erledigte/entfernte Eintraege bleiben fuer Verlauf und
  Wiederholungsschutz erhalten. Es gibt keinen automatischen Hardwaredruck oder Shopify-Schreibzugriff.
- **Musterbestellungen intern zuordnen (#1506):** Kunden › Bestellungen zeigt bei Musterauftraegen
  den Einstieg „Musteraufkleber ansehen“. Die aufgeklappte Bestellung zeigt Produkt, Farbe,
  echte Shop-SKU, offene Aufklebermenge und Drucklistenstand je Bestellposition. „Aufkleber zur
  Druckliste vormerken“ uebernimmt sie gemeinsam. `GET/POST /api/kunden/musteretiketten` sind nur
  im privaten, angemeldeten Dashboard erreichbar; die Rolle „lesen“ darf ansehen, nicht vormerken.
  Der Browser sendet nur Bestellkennung und Vorgangskennung. Der Server liest Bestellmodell und
  Lexikon ohne Shopify-Schreibzugriff oder Statusabgleich. Eine belegte Quellvarianten-ID hat
  Vorrang vor alten Muster-SKUs; fehlende, veraltete oder mehrdeutige Zuordnungen sperren die
  Vormerkung. Unbekannte Mengen werden nicht als ein Stueck angenommen oder still gekuerzt.
  Pro Quelle `[orderId,lineItemId]` gibt es genau einen unveraenderlichen Drucklisteneintrag,
  auch bei Neuladen oder zwei Arbeitsplaetzen. Gleiche SKU auf zwei Positionen bleibt getrennt.
  Die erste Vormerkung verwendet die offene Menge; die bestellte Gesamtmenge bleibt als stabiler
  Vergleich erhalten. Bereits vorgemerkte, reservierte, gedruckte oder entfernte Positionen werden
  nicht erneut angelegt. Geaenderte Produktdaten oder Bestellmengen verlangen eine bewusste Pruefung;
  ein Konflikt schreibt keinen Teilauftrag. Stornierte, vollstaendig versendete oder lokal als
  „An Kunden raus“ markierte Muster erhalten keine neuen Vormerkungen. Vor einer Druckreservierung
  prueft der Server die verknuepfte Bestellung erneut. „Geliefert“ vom Lieferanten sperrt nicht.
  Die optionale `quelle` steht ausschliesslich neben dem Etikett in der privaten Drucklistenablage.
  Sie enthaelt Bestell-/Positionskennung, Bestellnummer und Bestellmenge, keinen Kundennamen.
  Die Druckliste verlinkt intern zur Bestellung; Canvas, PNG und QR bekommen nur Produktdaten.
  Der bewusste Direkt-/Nachdruck verwendet dieselbe kanonische Zuordnung und die bestellte
  Gesamtmenge, veraendert aber keinen Drucklistenstatus. Es gibt keine Aenderung an Shopseiten,
  Kundenkonto, Bestellmails, Bestellmetafeldern oder Kundenbelegen.
- **Inhalt:** Absender `www.teppich-paradies.net`, Serie, Farbe, bei Paketware (Lexikon-Eigenschaft
  `qmProPaket`) Art, Stärke/Nutzschicht, Nutzungsklassen, Format und daneben der QR-Code, sonst der
  QR-Code größer in der Mitte; unten „Art.-Nr.“ mit der SKU der echten Variante (nie die
  Muster-SKU `TP-MUSTER-…`/`M-…`). Daten aus der Bestellposition und dem Produktlexikon
  (`/api/lexikon/produkt`, nur lesend); fehlt etwas, bleibt es leer und die Vorschau sagt „fehlt: …“.
  `lib/muster-etiketten.mjs` (rein, getestet), `bausteine/etiketten-druck.mjs` (Canvas, Drucker).
- **QR-Code mit Farbe (24.12.):** Hat das Produkt mehrere Farben, trägt die Adresse im Code
  `?variant=<Nummer>` (`farbVariante`), die Produktseite zeigt dann die Farbe des Musters. Bei nur einer
  Farbe oder unklarer Zuordnung bleibt die Adresse ohne Zusatz. Ältere Aufkleber funktionieren weiter;
  vorgemerkte Bestellpositionen werden dadurch nicht „geändert“ (Vergleich ohne Variante, `ohneVariante`).
  Der Zusatz macht den Code feiner. Er bleibt deshalb nur, wenn je Kästchen mindestens 3 Druckpunkte
  (0,375 mm) bleiben und die Schrift nicht kleiner wird; sonst druckt das Layout die Adresse ohne Farbe
  (`mitLesbaremQr`, je Format entschieden).
- **Lexikon:** `nutzschicht`, `format` (`custom.format_cm`) und `arten` sind seit diesem Stand Teil
  der Lexikon-Eigenschaften; sie erscheinen nach dem nächsten Lexikon-Export.
- **Art und „Auch als“ bei Vinyl (25.10., #1682):** Vinyl von der Rolle ist keine Paketware, bekommt
  aber die Trennlinie mit der Art („Vinyl von der Rolle“) und daneben den QR-Code; weitere
  Technikzeilen bleiben Paketware vorbehalten. Darunter steht „Auch als“, wenn derselbe Dekor in einer
  anderen Vinyl-Art im Shop ist. Belegt ist das nur über `gleicherDekor` aus dem Lexikon-Export
  (`operations/lib/lexikon.mjs`): beide Produkte aktiv und veröffentlicht, genau eine Vinyl-Art je
  Produkt, derselbe Shop-Name vor dem Gedankenstrich, derselbe Lieferant und eine gemeinsame
  Dekornummer (mindestens drei Ziffern) in dessen Artikel- oder Farbnummer. Gleicher Name allein
  genügt nicht. Stand 25.10.: 92 Paare Klebe-/Klickvinyl, alle bei einem Lieferanten. Bei Lieferant A
  tragen Klick- und Klebelinien verschiedene Shop-Namen; dort entsteht kein Hinweis, bis eine
  Zuordnung belegt ist. Mit dem Hinweis rutscht die Technik auf dem 50 × 50-Etikett auf die kleinste
  Stufe (16/20 px), Serie, Farbe und QR-Code bleiben gleich groß. Bereits vorgemerkte
  Bestellpositionen, deren Etikett sich dadurch ändert, zeigen „geändert“ und verlangen die übliche
  bewusste Prüfung.
- **Verbindung:** Web Bluetooth (Hauptweg, `NiimbotBluetoothClient`), USB-Kabel per WebSerial als
  Ausweg. Beides nur in **Chrome/Edge** und nur in einem sicheren Kontext: `https://…` oder
  `http://localhost`/`127.0.0.1`. Über `http://<IP>:8001` im Firmennetz geht es nicht – dann die
  Tailscale-Adresse `https://<name>.ts.net` nehmen (Abschnitt 1d). Der Dialog sagt das selbst.
  „Drucker verbinden“ (#1540) erlaubt die Geraeteauswahl und Verbindung vor dem Druckstart.
  Der Verbindungstest erzeugt keinen Druckauftrag, sendet keine Etiketten und setzt weder
  Druckversuch noch Papierbestaetigung. Der spaetere ausdrueckliche Druckklick verwendet die
  bestehende Verbindung; die Auftragspruefung bleibt direkt vor der Hardwareausgabe erhalten.
  Reines Verbinden behaelt die Freigabe beim Schliessen einer ungedruckten Vorschau bei.
  Abgebrochene oder verspaetete Geraeteauswahl darf nach Schliessen/Sitzungsende keine
  Verbindung im Nachfolgedialog hinterlassen. Zum Wechseln der Verbindungsart zuerst trennen.
  Ein alter Verbindungsversuch bleibt bis zum Abschluss seiner Bereinigung global gesperrt;
  ein neues Vorschaufenster darf waehrenddessen weder verbinden noch drucken.
- **Desktop-App starten (#1540):** `scripts/dashboard-app-starten.sh` oeffnet ein eigenes
  Chrome-/Edge-App-Fenster mit `http://localhost:8001` auf dem Dashboard-Mac. Der Starter
  prueft bzw. weckt dort den bestehenden Hintergrunddienst und protokolliert wie der bisherige
  Betriebsstarter. Das installierte App-Symbol delegiert an diesen gemeinsamen Starter.
  `TP_DASHBOARD_APP_URL` darf fuer andere Rechner dieselbe Zentrale per HTTPS angeben;
  eine entfernte Adresse weckt keinen lokalen Dienst. LAN-HTTP wird abgelehnt, Browser-
  Sicherheitspruefungen bleiben aktiv. Der private `start-dashboard.sh`, `einrichten.sh` und
  die betriebseigenen Commits werden nicht ersetzt. Browser/App nutzen dieselbe gemeinsame
  Datenablage; ein Verbindungsstatus ist weiterhin kein physischer Drucknachweis.
- **Fremdcode:** `@mmote/niimbluelib@0.47.1` (UMD) und `qrcode-generator@1.4.4` werden erst im Dialog
  von cdn.jsdelivr.net geladen, fest gepinnt mit SRI-Prüfsumme. Ohne Internet: Vorschau ohne QR,
  Drucken nicht möglich.
- **Eigene Aufkleber (02.11., #1825):** Freier Text ohne Produkt, Knopf in Packstation und Musterlager
  (`lib/freie-etiketten.mjs`, `oeffneEtikettenDruck({ freierText: true })`). Nur dieser Dialog kennt 50 × 20 mm und
  „Eigene Größe…“ (20 bis 50 × 10 bis 200 mm, 8 px je mm) und merkt sie unter eigenen Schlüsseln; der Musterdruck bleibt
  bei seinen drei Größen. Schriftgröße, Schriftstärke, Ausrichtung und Drehen gelten für den ganzen Dialog und stehen im
  Layout-Cache-Schlüssel. Schmale Bilder füllt `aufDruckkopf()` mittig auf die Kopfbreite auf. Nichts wird gespeichert
  oder als gedruckt vermerkt.
- **Offen:** Belegte Klick-/Klebe-Zuordnung bei Lieferant A (verschiedene Shop-Namen je Linie).

## 27. Muster packen (seit 2026-10-21, #1572)

Kunden › Muster packen bündelt alle offenen Musterbestellungen zum Packen. Ohne Porto und ohne
Versandbuchung – dieser Schritt folgt, wenn der Versandweg entschieden ist.

- **Rechnung:** `lib/muster-packen.mjs` (`musterPackliste`) rechnet rein, ohne Ein-/Ausgabe, und
  läuft im Server. Auswahl: offen, bezahlt, nicht storniert, keine Testbestellung, nicht erfüllt;
  je Position nur Muster, deren Auftragsfluss-Status nicht „raus“/„erledigt“ ist. Gruppiert wird
  mit `kundenSchluessel` (Kundensuche), die Anschrift kommt aus der neuesten Bestellung. Der
  Aufkleber stammt aus `musteretikettenFuerAuftrag` – keine eigene Zuordnungslogik. „Vorher“ liest
  `einkauf.produktname/farbnummer/url` der Lexikon-Variante mit derselben SKU bzw. Artikelnummer;
  widersprüchliche Treffer ergeben nichts statt eines geratenen Namens.
- **Ablage:** `operations/lib/muster-packen.mjs` schreibt `$TP_PRIVAT_DIR/muster-packen.json`
  atomar (`{ [packSchluessel]: { zeit, von } }`). Der Schlüssel sind die sortierten Bestell-IDs des
  Kunden; eine neue Bestellung ergibt einen neuen Schlüssel. Fehlende Datei = nichts gepackt,
  beschädigte Datei = Fehler 500 statt Überschreiben.
- **API:** `GET /api/kunden/muster-packen` (nur lesend, angemeldet) und `POST` mit
  `{ packSchluessel, gepackt }` (Schreibliste in `serve-dashboard.mjs`; Rolle „lesen“ 403, fehlender
  Schlüssel 400, Schlüssel nicht in der aktuellen Liste 409).
- **Druck:** derselbe Dialog wie Abschnitt 26 (`oeffneEtikettenDruck`, `allowEditing: false`).
  Etiketten mit `art: 'adresse'` zeichnet `adressLayout` (`lib/adress-etiketten.mjs`) statt des
  Musterlayouts: Absender klein mit Linie, Empfänger so groß wie Breite und Höhe erlauben,
  Inland ohne Land, keine Bestellnummer (22.10.); passt in jedes Format (lange Zeilen brechen um).
  Auf hohen Rollen (50 × 80, 50 × 100) liegt die Adresse quer (Inhaber 28.10.): `adresseQuer(format)`,
  das Layout rechnet im gedrehten Format (Breite = Rollenlänge, Schrift bis 36 px × `faktor`) und meldet
  `quer: true`; `zeichne()` dreht dann um 90° im Uhrzeigersinn. Vorschau und Druckbild zeigen das Etikett,
  wie es aus der Rolle kommt.
- **Haken und „Zu klären“ (22.10.):** zentral in `muster-packen.json` (`haken` je Bestellposition,
  `klaeren` je Umschlag mit den nicht abgehakten Positionen und Notiz); Bereiche Zu packen · Zu klären ·
  Gepackt. Farbbild je Variante aus dem Lexikon-Export, Partnerladen aus den privaten Stammdaten.
- **Ein Umschlag je Bestelltag (29.10.):** `umschlaegeJeBestelltag` in `lib/muster-packen.mjs` teilt die
  offenen Bestellungen eines Empfängers (Kundenidentität + Lieferadresse) nach Kalendertag in Berlin
  (`kalendertag`). Bis dahin war der ganze Empfänger ein Umschlag: eine fertige erste Bestellung wartete
  auf die zweite, und „x von n im Umschlag“ sowie die Wartetage zählten beide zusammen (#1033/#1050).
  Eine Pack- oder Druckmarke (`eintraege`/`gedruckt`), deren Bestellungen alle noch offen sind, hält
  diese Bestellungen auch über mehrere Tage zusammen (der Umschlag liegt so auf dem Packtisch).
  Klärmarken tragen den Schlüssel `<kunde>|adresse:<…>|tag:<JJJJ-MM-TT>`; ältere Marken je Empfänger
  (`…|adresse:<…>`) gelten weiter – bei mehreren Umschlägen dem, in dem ihre fehlenden Muster liegen,
  ohne Positionsangabe allen als fremde Marke mit Vermerk; die älteste Form je Kunde nur als Vermerk.
  Jeder Umschlag kennt die `weitere` desselben Empfängers (Nummern, Datum, Bereich) für die Kopfzeile.
- **Wareneingang (`mp=laden`):** `musterNachLaden` verteilt die noch nicht eingelegten Muster je
  Partnerladen auf die Umschlag-Nummern aus „Zu packen“.
- **Umschlag vorbereitet (#1718, 26.10.):** Inhaber druckt Aufkleber und Adresse oft, bevor alle
  Muster da sind, und legt den Umschlag bereit. Das steht jetzt zentral in `muster-packen.json`
  (`gedruckt` je `packSchluessel`, `{ zeit, von }`) statt nur im Browser des druckenden Geräts
  (`localStorage tp-mp-gedruckt`, bis 26.10.). Gesetzt wird es, wenn ein Druck aus der Packstation
  vollständig beim Drucker ist (`druckFertig` in `oeffneEtikettenDruck`, nicht schon beim Klick),
  oder von Hand mit „Schon gedruckt“; zurücknehmen unter „Mehr …“. `POST` mit
  `{ packSchluessel, aktion: 'gedruckt', gedruckt, seit? }`; `seit` (höchstens 30 Tage alt) übernimmt
  beim ersten Laden alte Gerätevermerke mit ihrem Druckzeitpunkt, danach wird der Browserspeicher
  geleert. Gepackte Umschläge bekommen keinen Vermerk (409) und zeigen keinen. Der Vermerk ändert die
  Arbeitsliste nicht: die Kopfzeile zeigt in jedem offenen Bereich „Umschlag vorbereitet · TT.MM.“,
  Schritt 1 „gedruckt TT.MM., hh:mm · Person“, „Zu klären“ einen Satz im Umschlag.
- **Was schon auf dem Packtisch liegt (#1720, 26.10.):**
  - `stempelHtml(k)` setzt unter den Namen jedes offenen Umschlags Marken, in der Liste wie in der
    Karte von „Muster kommt an“:
    - `.mp-stempel` „Umschlag vorbereitet · TT.MM.“
    - `.mp-stempel-drin` „x von n Mustern schon im Umschlag“
  - Ein Umschlag mit mindestens einem Haken (`angefangen(k)`) trägt `mp-angefangen`. Bis 06.11. war das
    ein Bernstein-Balken links; seit der Ampel (Abschnitt 33) gehört der linke Rand nur ihr, die
    Bernstein-Marke bleibt. In jeder Gruppe steht er oben, direkt nach den roten Umschlägen (`reihe` in
    `viewKundenMusterPacken`).
  - Bernstein, weil ein angefangener Umschlag offene Arbeit ist. „Vorbereitet“ ist nur ein Stand und
    bleibt neutral.
  - „Schon gedruckt“ steht in Schritt 1 am Schritt, sonst (zu klären oder schon ein Haken) unter
    „Mehr …“.
- **Bestelldatum in der Kopfzeile (#1757, 28.10.):** `datumHtml(k)` zeigt ohne Aufklappen „bestellt am
  Di., 20.10. · wartet seit n Tagen“ (bei mehreren Bestellungen „erste Bestellung am …“). Fehlen noch
  Muster, steht dort auch „beim Lieferanten bestellt am …“ (`nochNichtDa`). Aufgeklappt zeigt
  `bestelldatenHtml` das Datum je Bestellnummer.
- **Filter „Umschlag:“ (#1761, 28.10.):** eine zweite Chipzeile unter den Reitern, Parameter
  `mpumschlag` (`vorbereiten`, `vorbereitet`, `drin`). Sie wirkt zusammen mit `mpbereich`, und die
  Chipzahlen zählen nur den gewählten Reiter.
  - „Noch vorbereiten“ = `!istGedruckt(k) && !angefangen(k)`, also genau die Karten, bei denen
    Schritt 1 leuchtet. Die Chips schließen sich nicht aus: Ein vorbereiteter Umschlag kann auch
    schon Muster enthalten.
  - Bei Suche, Direktlink (`umschlag=`) und im Reiter „Gepackt“ gilt der Filter nicht. Dort soll
    nichts verschwinden.
  - Bei „noch vorbereiten“ ersetzt „Diese n Umschläge vorbereiten (x Aufkleber)“
    (`data-mp-vorbereiten`, Packschlüssel in Listenreihenfolge) den Knopf „Alle Packbereiten
    drucken“. Der Knopf nutzt `drucken(…, { nurOffen: true })`, vermerkt nach dem vollständigen Druck
    also selbst „vorbereitet“.
  - Umschläge ohne vollständige Musterzuordnung druckt er nicht und nennt ihre Zahl.
  - Die Zeile fehlt, wenn jeder Chip alles oder nichts zeigt und kein Umschlag mehr vorzubereiten ist
    (spart Höhe am Handy). Sie bleibt, solange „noch vorbereiten“ Treffer hat, weil nur dieser Chip
    zum Sammelknopf führt, und wenn ein Filter gesetzt ist, weil sonst kein Weg zurückführt.

### Gesperrte Muster in der Packstation (seit 2026-11-04, #1899)

`kundenMusterPacken()` liest `mustersperre.json` (aktive Sperren je `M-<SKU>`, auch die im Shop noch nicht
bestätigten) und gibt je Position `gesperrt` zurück, solange das Muster weder abgehakt noch da oder im
Musterlager ist. Ein solcher Umschlag steht unter „Zu klären“. Eine beschädigte Ablage legt die Liste nicht
lahm: `sperrenFehler` wird als roter Hinweis gezeigt.

- **„Kunde informieren…“** (`ansichten/kunden/muster-gesperrt.mjs`) sendet nichts. Nur wenn alle Muster des
  Umschlags gesperrt sind, schließt der Dialog die Bestellung mit dem Schritt `muster_nicht_verfuegbar`
  ab; der Schritt gilt immer für die ganze Bestellung.
  **Ersatz aus dem Musterlager** (seit 2026-11-09): gesperrte Muster tragen in der Packliste `lagerErsatz`
  (`{farbe, frei, produkt}`, höchstens 3, größter freier Bestand zuerst; Server `ersatzVon` →
  `ersatzAusLager()` in `operations/lib/musterlager.mjs` über `farbenFuer` des bestellten Produkts samt Musterprodukt).
  Der Dialog reicht `ersatzFarben(gesperrte)` an `fuelleText` (`lagerFarben`); die Vorlage trägt dafür
  `{Lagerfarben}`, eine eigene Inhaber-Vorlage ohne den Platzhalter bekommt den Absatz vor dem Gruß. Ohne freie
  Lagerfarbe (oder bei beschädigtem Lager) bleibt die Mail wie vorher.
- **„Ohne dieses Muster weiter packen“** (`aktion: 'ohne-muster'`): nur diese Position wird „erledigt“ und über
  `erledigtBuchen` ohne Kundenmail in Shopify gebucht. Sonst bliebe nach dem Verschicken ein leerer Umschlag.
- **Bestellt ohne Bestellmail** (seit 23.12.2026, `operations/lib/bestellt-ohne-mail.mjs`): nach jedem Postfach-Abgleich
  sucht der Dienst als bestellt vermerkte Ware ohne Mail an den Lieferanten in kontakt@ und, nur dafür und höchstens
  stündlich, im Gesendet-Ordner von verkauf@. Ergebnis `sekretaer/bestellt-ohne-mail.json` (nur Kennungen), To-do
  `ohne_bestellmail` ab dem nächsten Werktag. Beleg, Termin, Lieferant mit Weg Telefon/Portal oder eine Notiz
  („telefonisch“, „Portal“ …) heben sie auf; ungeprüft heißt keine Warnung. Fehlt die Nummer im Betreff, zählt eine gesendete Mail an den
  Lieferanten, die Qualität und Farbnummer nennt, wenn nur eine offene Bestellung diesen Artikel hat: dann bleibt
  statt der roten Warnung „AB fehlt“.
- **Doppelte Muster** (seit 23.12.2026): dasselbe Muster für denselben Kunden (E-Mail oder Telefon) bestellt die
  Musterautomatik innerhalb von 30 Tagen nur einmal; die spätere Bestellung wird ein Klärfall mit Nummer der früheren.
- **Musterautomatik** (seit 2026-11-05, `operations/lib/muster-bestellautomatik.mjs`): liest dieselben aktiven
  Sperren, auch unmittelbar vor jeder Mail. Ein gesperrtes Muster wird nie angefragt und steht als Klärfall an der
  Bestellung, die übrigen Muster derselben Bestellung gehen normal raus. Nach „wieder verfügbar“ wird es beim
  nächsten Lauf wieder geplant. Ist die Ablage unlesbar, schickt der Lauf nichts (mehr) und endet mit
  `sperrliste-unlesbar`; der Hinweis steht in `letzterLauf` (Mitteilung über `ki-stand`) und unter
  „Musterbestellungen automatisch“. Nur eine fehlende oder leere Datei heißt „keine Sperre“.
  Bei einer Bestellung mit Ware (`bestellungen[].mitWare`, gleiche Regel wie `auftragsart`) ist das der einzige Weg,
  auch für das letzte Muster im Umschlag: der Schritt „Muster nicht verfügbar“ gehört nicht zu einer Warenbestellung.
- **Reiter „Erledigt“:** die 14 Tage laufen ab `rausAm`/`erledigtAm`, ohne Vermerk ab Bestelldatum; `teilweise`
  erledigte Bestellungen stehen nur in der Suche.

### Eingelegt und gepackt bestätigen den Wareneingang (#1706, 26.10.2026)

Ein Muster, das in der Packstation eingelegt (Haken) oder mit dem Umschlag gepackt wird, ist
nachweislich da. `wareneingangAusPackstation()` in `dashboard-api.mjs` setzt deshalb im selben
Klick jede betroffene Position im Auftragsfluss von „bestellt“ auf „geliefert“ (Vermerk „Eingelegt
in der Packstation“ bzw. „Umschlag gepackt (Packstation)“, handelnde Person = angemeldeter Benutzer).
Vorher blieben solche Muster auf „bestellt“ und erzeugten ein falsches „Beim Lieferanten nachhaken“
und nach 14 Tagen einen Fall in „Alte Bestellungen aufräumen“.

- **Nur vorwärts:** ausschließlich „bestellt“ → „geliefert“. Nie bestellte, schon gelieferte oder
  weitergegebene Positionen bleiben unberührt; ein zurückgenommener Haken bzw. „Gepackt
  zurückgenommen“ stuft nicht zurück.
- **Ausgenommen:** Muster direkt vom Lieferanten an den Kunden (`ueber: 'kunde'`), Positionen in der
  laufenden Musterautomatik (`uebernahme.id === 'musterautomatik'`) und offene Fehlmengen
  (`darfWeiter`).
- **Fehler:** Der Packstand ist dann schon gespeichert. Die Antwort trägt `wareneingang.fehler`,
  und die Packstation zeigt einen Warnhinweis. Bei Erfolg hängt die Meldung zum gepackten Umschlag
  „N Muster als angekommen vermerkt“ an.
- **Lieferantenbelege** (Abschnitt 25) helfen hier nicht: Lieferant A schickt für Muster weder AB
  noch Lieferschein. Die Packstation ist für Muster der einzige Eingangsbeleg.
- **Nachholen:** `packstationWareneingangNachholen()` wendet dieselbe Regel einmal auf Haken und
  gepackte Umschläge aus der Zeit davor an (Vermerk „Aus der Packstation übernommen: … am TT.MM.“).
  Die Funktion hat keinen HTTP-Weg und läuft nur bei angehaltenem Dienst, damit `auftragsstatus.json`
  einen Schreiber behält. Ein zweiter Lauf ändert nichts.

### Verschickt meldet den Versand in Shopify (#1810, #1811, Mitarbeiter 29.10.2026)

Seit 06.11.2026 löst diesen Weg der Klick „Umschlag gepackt“ selbst aus (Abschnitt 32); den Knopf
„Verschickt – Kunde informieren…“ gibt es nur noch unter „Gepackt“ für Umschläge, die nie eingetragen wurden.
Die Aktion `verschickt` ist unverändert, sie heißt im Server `kundenMusterVerschicken`. Ursprünglich galt:
Gepackte Umschläge tragen den Hauptknopf „Verschickt – Kunde informieren“. Er sendet einen einzigen
`POST kunden/muster-packen` mit `{ packSchluessel, aktion: 'verschickt' }`
(`kundenMusterPackenSchreiben`, alle anderen Aktionen gehen unverändert an `kundenMusterPackenSetzen`).
„Umschlag gepackt“ allein bucht nichts. So bleibt „Großbrief vorbereiten“ dazwischen möglich.

- **Je Bestellung des Umschlags** der Schritt „raus“ für ihre Muster, die noch nicht raus sind
  (`auftragsSchrittSetzen`, Notiz „Verschickt aus der Packstation“). Dazu der Lagerabgang und in Shopify
  die Buchung als versendet mit Versandbestätigung, ohne Sendungsnummer. Die Mail-Ausnahme ist dieselbe
  wie beim Schritt „raus“: persönlich vorbeigebrachte Muster ohne Mail. Testbestellungen bucht
  `versandBuchen` nie.
- **Ganz oder gar nicht:** Der Packschlüssel ergibt sich aus den noch offenen Bestellungen. Bis #1811
  rief der Browser je Bestellung einzeln auf. Ein Umschlag mit zwei Bestellungen zerfiel, sobald die
  erste „raus“ war, und scheiterte die zweite, stand ihr Rest ohne Gepackt-Vermerk wieder im Packen.
  Jetzt prüft der Server zuerst alle Bestellungen (`darfWeiter`, `bereiteStatusPositionenVor`:
  Musterautomatik, Fehlmenge). Geht eine nicht, kommt 409 „Nicht verschickt, keine Mail – #…“, und
  nichts ist geschrieben. Danach startet er alle Schritte, ohne auf den vorigen zu warten. Jeder
  schreibt seinen lokalen Stand synchron, bevor die erste Shopify-Buchung abgewartet wird. Fällt eine
  Bestellung trotzdem heraus, bekommt ihr Rest-Umschlag den Gepackt-Vermerk und bleibt unter „Gepackt“.
- **Antwort** `versand: [{ orderId, orderName, status, meldung, kundeBenachrichtigt }]`. Alles außer
  `gebucht`/`bereits` zeigt die Packstation als roten Hinweis mit Link zur Bestellung. Der Hinweis
  bleibt stehen, bis jemand „Verstanden“ klickt (`versandProbleme`), denn der Umschlag ist dann schon
  aus der Liste. Der Hinweis lebt nur im geöffneten Tab; dauerhaft ist der Vermerk an der Bestellung, dort
  „In Shopify buchen“ (mit Mail-Wahl; „In Shopify nachbuchen“ in der Abgleichsliste bucht ohne Mail).
- **Sperren:** nicht jedes Muster abgehakt (Haken weg über veraltete Seite, Muster nachbestellt) → 409;
  Haken an gepackten Umschlägen → 409. Scheitert ein Schritt trotz Vorprüfung, heißt er
  `nicht-eingetragen` (Umschlag bleibt unter „Gepackt“, erneut klicken); scheitern alle → 500, nichts
  passiert. Netzfehler: die neu geladene Liste entscheidet, ob „nicht verschickt“ oder „Ergebnis unklar“.
- **Danach:** Der Umschlag fällt aus der Packliste (`ausserhalb`, Grund `erledigt`) und steht im Reiter
  „Erledigt“. „Muster nachfassen“ (Abschnitt 23) zählt ab dem Schritt „raus“.

**Suche nur in offener Arbeit (Mitarbeiter 29.10.):** `offeneSuche()` in `lib/muster-packen.mjs` sucht
in den offenen Umschlägen und den Warnungen außerhalb der Packliste (storniert, Zahlung offen,
geschlossen). Gepackte Umschläge und versandte bzw. erledigte Bestellungen zählen nicht mit. Vorher
verdrängte ein fertiger Kunde mit dem besseren Treffer den Kunden, der das Muster noch braucht, weil
`packSuche` nur die besten Treffer zeigt. Die Zahl der ausgeblendeten Bestellungen steht unter der Suche
(„N fertige Bestellungen passen auch … Trotzdem zeigen“). Der Klick setzt `mpfertig=<Suchtext>`, das
gilt also nur für genau diese Suche. Die fertigen Treffer stehen dann hinter den offenen. Gleiches gilt
in „Muster kommt an“ (`handTreffer(…, { mitFertigen })`).

### Großbrief vorbereiten (#1591)

Je Kunde öffnet „Großbrief vorbereiten“ die Messwerte zum konkreten Umschlag mit derselben
Lieferanschrift und allen gebündelten Bestellnummern. Gewicht, Dicke und beide Seitenmaße
speichern automatisch zentral unter `$TP_PRIVAT_DIR/muster-grossbrief.json`. Auch unvollständige
Zahleingaben bleiben als Entwurf erhalten. Schließen, Esc und Hintergrundklick warten auf
laufende Speicherung; bei Fehler bleibt der Dialog mit den Eingaben offen. Rolle „lesen“
sieht die gespeicherten Werte, kann sie nicht ändern. Die Bestätigung zum lokalen Bestand
und das Prüfergebnis werden nicht gespeichert; beides ist bei jedem Öffnen neu zu prüfen.

`POST /api/kunden/muster-packen`, `aktion: grossbrief`, nutzt die bestehende Schreib-/Rollen-
und Herkunftsprüfung. Der Server bestimmt aus aktueller Bestellgruppe, Adresse und offenen
Positionen einen Kontext-Hash; geänderte Inhalte bekommen eigene Messwerte. Der Client sendet
Kontext und erwartete Version; veraltete Dialoge/Arbeitsplätze erhalten 409 statt fremde Daten
zu überschreiben. Die Ablage schreibt atomar mit 0600; beschädigte Dateien geben Fehler statt
leere Daten zurück. Sicherung und Browser-Datenkopie enthalten die neue Datei. Es gibt keine
Anbindung an Portokauf, Versandbuchung oder Benachrichtigung. Änderung eines Eingabewerts
verwirft das vorige Prüfergebnis sofort.

`lib/muster-grossbrief.mjs` prüft den tatsächlich gepackten Umschlag: Gewicht, Dicke, beide
Seitenmaße, vollständige Inlandsadresse, vorhandene Zuordnungen und bewusste Bestätigung des
lokalen Bestands inklusive Direktversand-Prüfung. Ohne gemeinsamen Gepackt-Status bleibt die
Prüfung offen. Kein Schätzen aus der Musteranzahl, kein automatischer Wechsel auf Maxibrief.
Eine passende Vorschau bedeutet weder Portokauf noch Versandfreigabe oder tatsächliche Einlieferung.

**Marke nach Datum (09.12.2026, #2876).** Die Tarife stehen als Konfiguration `PORTO_TARIFE` in
`lib/muster-grossbrief.mjs` (Browser und Server; `operations/lib/muster-grossbrief.mjs` reicht sie weiter), je
Zeitraum mit Quelle und Prüfdatum, Produkte vom günstigsten zum teuersten:

| Zeitraum | Marke | bis | Preis |
|---|---|---|---|
| bis 31.12.2026 | Großbrief | 2 cm, 500 g | 1,80 € |
| bis 31.12.2026 | Maxibrief | 5 cm, 1 kg | 2,90 € |
| ab 01.01.2027 | Großbrief | 3 cm, 1 kg | 2,35 € |
| ab 01.01.2027 | Warensendung | 5 cm, 1 kg | 3,10 € |
| ab 01.01.2027 | Maxibrief (38,1 × 30,5 cm) | 3 cm, 2 kg | 5,00 € |

Quelle: deutschepost.de/de/a/aenderungen2027.html, gelesen 09.12.2026; die Werte ab 2027 stehen dort unter
Vorbehalt der Genehmigung durch die Bundesnetzagentur – ändert die Post sie, wird nur der Eintrag angepasst.
Warensendung (deutschepost.de/de/w/buecherundwarensendung.html): Warenproben und Muster sind ausdrücklich
zugelassen, Briefmarken ebenso; über der Adresse steht „Warensendung“, keine briefliche Mitteilung (Rechnung
oder Lieferschein sind erlaubt), keine Sendungsverfolgung, Regellaufzeit 4 Werktage. `portoWahl(messung,
{ heute })` nimmt die günstigste Marke, in die der **gemessene** Umschlag passt; ohne vollständige Messung gibt
es keine Aussage, die Packstation zeigt dann die Faustregel des Tages (`portoRegel`). Nie aus der Musteranzahl
geschätzt, kein Portokauf (Internetmarke bleibt aus, Inhaber 04.11.2026). Der Dialog heißt „Umschlag wiegen und
messen“ und ist erreichbar, sobald alle Muster abgehakt sind (Schritt 3) – nicht erst nach „Gepackt“, das seit
Abschnitt 32 sofort verschickt.

## Bestellungen und Packstation priorisieren (#1604, 22.10.2026)

Direkte Navigation verwendet bestehende Kundenrouten (`tab=bestellungen`, `tab=muster`),
keine zweite Bestell- oder Packdatenbank. Seit #1614 fuehren Seitenleiste und mobile Leiste
in derselben Reihenfolge zu Heute, Muster bestellen, Bestellungen und Packstation. Das mobile
„Mehr“ oeffnet nur das Menueblatt, keine automatisch aufgeklappte Sammelliste.
Die restlichen Links stehen seit 2026-11-11 (#2143) in einer Gruppe „Weitere Bereiche“ und in
„Weitere Dashboards“; Technik, Entscheidungen, Bereiche, Kennzahlen und Verlauf haben keinen
Menuepunkt mehr (Werkbank), ihre Seiten bleiben ueber Hilfe und Suche erreichbar. Die Gruppen sind standardmaessig geschlossen; nur eine bewusst
gewaehlte Gruppe (`tp-nav-gruppe-v2`) und die Gruppe der aktiven Ansicht oeffnen sich.
Der alte `tp-nav-buero`-Wert wird nicht uebernommen. Rollenrechte und HTTPS-Pruefung externer
Dashboardlinks bleiben bestehen. „Muster bestellen“ hat bewusst keinen zusaetzlichen Zahlbadge.

Die Packliste leitet `warten`, `packen`, `klaeren`, `gepackt` aus vorhandenem Status ab:
alle Muster muessen als geliefert/eigener Bestand belegt oder physisch eingelegt bestaetigt sein,
sonst wartet der Umschlag auf Ware. Fehlende Aufkleber-/Adresszuordnung ergibt Klaerbedarf.
Der Packhaken ersetzt keinen Liefer- oder Versandstatus. Nummer des Umschlags = Bestellnummer(n),
auch in der Wareneingangsansicht; Sortierung und das Abschliessen anderer Kunden aendern sie nicht.
Kundendetails sind kompakt aufklappbar. Seit #1614 zeigt die Packstation jeweils eine der
vier Arbeitslisten Packbereit / Wartet auf Ware / Zu klaeren / Gepackt (`mpbereich`), standardmaessig
Packbereit. Die Suche (`mpq`) durchsucht alle vier Listen, auch Produkte und Farbnummern. In der Adresse steht
nur ein Verweis, der Begriff bleibt im Speicher der Seite (`lib/suchverweis.mjs`, ebenso `kq` und `mpfertig`).
Ein Direktumschlag (`umschlag`) oeffnet dessen Arbeitsliste und die passende Karte.
Die Wareneingangsansicht nach Partnerladen (`mp=laden`) bleibt erhalten.

**Alle offenen sofort, mit Anmerkung, Suche nach dem Herstelleretikett (Inhaber 26.10.2026, #1691).**
Seit die Muster automatisch bestellt werden, oeffnet die Packstation mit „Alle offenen“ (Packbereit,
Zu klaeren, Wartet auf Ware; in dieser Reihenfolge, je Liste aelteste zuerst) statt nur mit Packbereit;
die Zahl im Menue zaehlt alle offenen Umschlaege. Die vier Einzellisten bleiben waehlbar. Ein
wartender Umschlag traegt die Anmerkung „Noch nicht da: n von m Mustern. Beim Lieferanten bestellt am …
(automatisch per Mail)“; das Datum und „automatisch“ kommen aus dem Auftragsfluss (`bestelltAm`,
`bestelltVon: 'Musterautomatik'`, `eintragVon` in `musterPackliste`). Packbereit wird ein Umschlag
weiterhin erst, wenn jedes Muster als angekommen belegt oder abgehakt ist - die Packstation behauptet
keinen Wareneingang. Positionen mit `ueber: 'kunde'` (Abschnitt „Muster direkt …“) gelten wie
`SUPPLIER_DIRECT` als Direktversand und stehen unter „Zu klaeren“ statt ewig zu warten.
Die Suche (`packSuche` in `lib/muster-packen.mjs`) liest, was auf dem Muster steht: Herstellername,
Herstellerprodukt, Kollektion, Farb- und Artikelnummer aus dem Lexikon (`einkauf.*` der Variante mit der
Aufkleber-SKU), dazu Kunde, Bestellnummer und unser Aufkleber. Jedes Wort zaehlt einzeln; gezeigt werden
die Umschlaege mit den meisten passenden Woertern, bis zu drei klappen auf, das passende Muster ist
markiert. Woerter, die nirgends vorkommen (z. B. ein Rueckencode wie „TSU“), werden genannt und
verhindern keinen Treffer. Ohne Satzzeichen wird erst ab drei Zeichen verglichen („3N-55“ = „3N55“).

**Alles finden, je Muster neu etikettieren, mit einem Klick packen (26.10.2026, #1694).**
Wunsch: „alles finden“ und Kundenbestellungen „sehr einfach packen und neu etikettieren“.
- *Suche ueberall:* Das Suchfeld steht auch im Wareneingang; mit Suchtext zeigt die Packstation immer
  die Umschlaege. Der Wechsel der Ansicht (jetzt Links) hebt die Suche auf. `musterPackliste` liefert
  zusaetzlich `ausserhalb`: Musterbestellungen, die nicht (mehr) gepackt werden - `zahlungOffen`,
  `geschlossen` (wie bisher gezaehlt), `storniert` und `erledigt` (versendet, Position `raus`/`erledigt`
  oder offene Menge 0), neueste zuerst, nur mit Name, Bestellnummer und den Suchfeldern des Musters.
  `packSuche(kunden, eingabe, ausserhalb)` bewertet sie wie Umschlaege; gezeigt wird nur, was am besten
  passt. Die Ansicht listet sie unter „Außerhalb der Packliste“ mit Grund und Link zur Bestellung, ohne
  Haken, Druck oder Packaktion. Testbestellungen erscheinen nie.
- *Neu etikettieren:* Jedes Muster hat „Aufkleber drucken“ (`aufkleberFuerMuster`: genau dieses Muster
  in bestellter Anzahl, ohne Adresse; nichts bei fehlender Zuordnung) - in allen Arbeitslisten und im
  Wareneingang. Gepackte Umschlaege bieten „Aufkleber erneut drucken (n)“. Drucken schreibt nichts.
- *Packen:* „Alle n Muster eingelegt – Umschlag gepackt“ (Packbereit als Hauptaktion, Wartet auf Ware
  nach Rueckfrage, nie bei Zu klaeren) schickt `aktion: 'gepackt'` mit `alleEingelegt: true` und den
  gezeigten offenen `lineItemIds`. Der Server hakt nur ab, wenn genau diese Muster noch offen sind
  (sonst 409, nichts geschrieben), und prueft danach dieselben Sperren wie beim normalen Packen
  (fehlende Angaben, Direktversand, Hinweise, Klaerung). Der Wareneingang hat den Haken direkt in der
  Zeile; die Rueckmeldung nennt den Umschlag und wie viele Muster dort noch offen sind.

**Baby-einfach: Bestellung in drei Schritten, „Muster kommt an“ (26.10.2026, #1701).**
Ablauf des Packers (Inhaber 26.10.): eine Bestellung samt Adresse ausdrucken, dann schauen, was da ist
und was fehlt. Zwei Reiter: „Bestellung packen“ (Standard, bisher „Nach Kunde packen“) und „Muster kommt an“
(`mp=laden`, bisher „Wareneingang nach Partnerladen“; alte Links gelten weiter).
- *Ein Umschlag, drei Schritte, ein Hauptknopf:* 1 · Bestellung drucken („Aufkleber und Adresse drucken“,
  nur noch nicht abgehakte Muster plus Adresse - `aufkleberFuer(k, { nurOffen: true })`), 2 · Was ist da?
  („Da: x von n · Fehlt: …“, Haken je Muster; Antworten „Fehlt noch – zurücklegen“ = Zu klären und
  „Alle n da – Umschlag gepackt“), 3 · Zukleben („Umschlag gepackt“, davor bei Bedarf „Adressaufkleber
  drucken“). Schritt 1 gilt als erledigt, sobald auf diesem Geraet gedruckt wurde (Druckdialog nach
  „Drucken“ geschlossen oder „Schon gedruckt – weiter“) oder ein Muster abgehakt ist. Der Druckstand liegt
  nur im Browser (`localStorage` `tp-mp-gedruckt`, 14 Tage) und entscheidet allein, welcher Knopf
  leuchtet - kein gemeinsamer Packstand. Zu klaeren: der Hauptknopf ist das Naechstliegende (Fehlendes ist
  da, Lieferadresse, Musterzuordnung, Restumfang, sonst Bestellstand); Gepackt: „Großbrief vorbereiten“.
  Alles Weitere steht unter „Mehr …“. Je Muster bleibt ein leises „Nur diesen nachdrucken“.
- *Muster kommt an:* ein grosses Feld („Was steht auf dem Muster?“, Parameter `mh`). `handTreffer` liefert
  die passenden, noch nicht eingelegten Muster offener Umschlaege in Packreihenfolge als grosse Karten
  (Bild, Farbnummer, „Gehört in #…“, „Aufkleber drucken“, „Eingelegt ✓“; bei mehreren ist die aelteste
  Bestellung markiert), getrennt davon „Schon eingelegt“ und Treffer ausserhalb der Packliste. „Eingelegt ✓“
  setzt den Haken, leert das Feld und setzt den Fokus fuer das naechste Muster; die Rueckmeldung nennt den
  Umschlag und was noch offen ist, bei komplettem Umschlag mit Link „Zum Umschlag“. Ohne Eingabe steht
  darunter der Wareneingang je Partnerladen wie bisher.

Bestelllisten-Arbeitsstand aus bestehenden Zeitleisten, Positionsstatus und Shopify-Status;
keine Umschreibung privater Altstaende. Alte technische Pruefstatus sind im Belegdetail,
nicht als zweiter Hauptstatus. Versand und manueller Listenhaken bleiben unterschiedliche Dinge.
Die Bestellmarken aus Claude #1599 bleiben lokal und sind in der Browser-Datenkopie enthalten.
Seit #1614 stehen nur vier Hauptfilter direkt sichtbar: Offen / Abgehakt oder versandt /
Kontrolle noetig / Alle Bestellungen. Zahlung offen / Bezahlt / Unerfuellt / Storniert /
Beratung offen / Muster / Testbestellung bleiben unter „Weitere Filter“ erhalten; ein aktiver
Zusatzfilter oeffnet diese Gruppe automatisch. Bestehende Such- und Blaetterregeln bleiben erhalten.


## Vollstaendigkeit der Bestell- und Packarbeit (#1608)

Der Betriebs-Export umfasst die letzten 90 Tage sowie noch offene Versand- und Zahlungsfaelle
altersunabhaengig. Bestellungen und ihre Positionen werden bis zur letzten Seite gelesen. Fehlende
Seitendaten, Cursorwiederholungen oder eine waehrend der Positionsabfrage geaenderte Bestellung
werden als Fehler behandelt; der vorige Export bleibt erhalten. Das ersetzt kein historisches Vollarchiv.

Die Bestellansicht bietet alle echten Exportfaelle einschliesslich Storno und Archiv sowie eine
separate Kontrolle fuer manuell abgehakte Faelle ohne Versandnachweis, fehlende Positionskennungen
und offene Versandbuchungen. Explizite Archivfilter verstecken keine alten Treffer.

Die Packstation buendelt nur dieselbe Kundenidentitaet UND Empfaengeradresse. Unbekannte Identitaeten
bleiben pro Bestellung getrennt. Haken und Packmarken behalten ihre vorhandenen Bestell-/Positions-IDs;
neu getrennte Umschlaege erben keine Sammelpackmarke. Teilrueckerstattung und Direktversand sind
Klaerfaelle. Offene Zahlungen und geschlossene Auftraege mit offenen Mustern werden mit Anzahl
und Link zur Bestellliste sichtbar. Der Server prueft vor einer neuen Packmarke Angaben, Klaerungen
und alle Positionshaken erneut; Navigation/Druck sind weiterhin von Versandbuchung getrennt.

Bei Teilrueckerstattung erlaubt eine eigene bewusste Bestaetigung ausschliesslich den geprueften
Restumfang. Der Server akzeptiert dafuer nur ein echtes Boolean, alle Musterhaken und vollstaendige
Angaben. Er speichert `restumfangGeprueft: true` lokal mit der Packmarke. Direktversand oder andere
Klaergruende werden damit nicht freigegeben; Erstattung und Versand werden dadurch nicht veraendert.


### 9c. Bestellarbeit zuerst (#1614, 22.10.2026)

`lib/start-bestellarbeit.mjs` leitet die Startseitenansicht aus den vorhandenen Einkaufsdaten,
Positionsstaenden und Lieferantenstammdaten ab. `ansichten/heute/bestellarbeit.mjs` zeigt offene
Muster automatisch nach Lieferant gruppiert. Das ist eine Lesedarstellung ohne zweite Ablage:
keine neue Datenbank und keine automatisch ausgeloeste Bestellung.

„Bestellung vorbereiten“ verwendet den vorhandenen Lieferantendialog (`data-lf-mail`,
`data-lf-art=muster`); die Person prueft den vorbereiteten Umfang und bestaetigt einen
Bestellstand bewusst ueber die bestehende Aktion. Das Oeffnen des Dialogs ist kein Versand
und kein Bestellnachweis. Lesende Rollen erhalten stattdessen „Ansehen“.

Der direkte Arbeitsweg ist `#/einkauf?tab=lieferant&art=muster&af=offen`.
`art=muster` und `art=ware` projizieren getrennte Einkaufspositionen in die bestehende
Lieferantenansicht. Ohne Artfilter bleibt die gesamte Einkaufsansicht erreichbar.
Weitere Aufgaben und Klaerhinweise bleiben darunter erreichbar. Packstation und
Bestellungen verwenden ihre bestehenden Daten.

Der Umbau startet keine automatischen Nachrichten, Lieferantenbestellungen oder Versandbuchungen.
Bestehende getrennte Versandaktionen und bewusst bestaetigte Bestellaktionen bleiben erhalten.


## Kettler und Packstuecke

**Bezugsweg abwaegen (Inhaber 2026-11-04):** Bei Massware aus der Rolle zeigt der Waren-Bestelldialog je Auftrag einen Hinweis. Liegt die PLZ in unserem Liefergebiet (10-14, 16; dieselbe Grenze wie beim Kettler-Vorschlag), kann die Rolle direkt beim Hersteller guenstiger sein: wir schneiden zu und liefern an. Sonst ist meist der Grosshandel besser, wegen der Speditionskosten. Es ist nur ein Hinweis (`bezugswegHinweis` in `lib/lieferanten.mjs`): keine Preise, kein Umschalten, die Bestellmail bleibt gleich.

**Wer kettelt (Inhaber 2026-11-03):** Steht bei einem Lieferanten in den privaten Stammdaten `ware.kettelnMoeglich: true`, fragt der Bestelldialog bei Direktversand (`SUPPLIER_DIRECT`) je gekettelten Massteppich, ob der Lieferant kettelt und direkt liefert oder ob der Zuschnitt zu unserem Kettler geht. Bis zur Wahl steht der Teppich in keiner Bestellmail. Ueber 200 cm kurzer Seite ist der Lieferant als meist guenstiger markiert, weil vom Kettler sonst die Spedition dazukommt; das ist nur eine Empfehlung. Ohne den Eintrag und bei anderer Ware gilt weiter die Regel „gekettelt zum Kettler“, dort wählt man das Ziel wie bisher mit den Knöpfen im Dialog. Die Wahl laeuft als Parameter `kettelwege` (`<Position>=lieferant|kettler`) durch Vorlage und Vorbereitungsstand; dauerhaft gespeichert wird nur der Vermerk `ueber` beim Bestellen (`kettler` oder `kunde`). Auch die Dialoge ohne Bestellmail (Einzelartikel, „Alle als bestellt markieren“, „Ware ist bestellt“) fragen bei gekettelten Direktversand danach. Die Kundenakte nennt den Weg nur mit Vermerk; fehlt er bei Direktversand, steht dort „Nicht vermerkt, bitte klären“ und der Kettler-Dialog bleibt offen, weil die Ware dort liegen kann.

Der Knopf **Kettler & Versand** in der Waren-Zeitleiste ergaenzt den bestehenden Bestell- und Versandablauf. `kettelversand.json` im Privatverzeichnis fuehrt je Auftrag und Warenposition getrennte Bestaetigungen fuer Eingang beim Kettler und fertiges Ketteln. Weder der alte Status `geliefert` noch ein digitaler Lieferschein beweisen fertiges Ketteln. Beide neuen Schritte erfordern einen Belegvermerk.

Fertige Teppiche derselben Bestellung koennen ein gemeinsames Packstueck bilden. Gemeinsames schadloses Rollen sowie tatsaechlich gemessene Aussenmasse und Bruttogewicht inklusive Verpackung sind ausdruecklich zu bestaetigen. Jede Position darf nur einem Packstueck angehoeren. Der bestehende private GLS/GEL-Tarifrechner prueft die Packstuecke mit Ziel- und Kettler-Abhol-PLZ, Datum, Privatempfang und Warenwert; die guenstigste berechenbare Variante wird vorgeschlagen. Fehlende Tarife und ungeklaerte Zuschlaege bleiben offen.

Die Packhilfe im bestehenden Dialog ergaenzt pro Position belegte Fertigmasse, Form und echte Teppichanzahl aus der Bestellposition sowie Gesamtgewicht und Gesamtdicke aus eindeutig zugeordneten Lexikondaten. Shopify-Flaechenmengen sind keine Stueckzahlen. Fehlende oder widerspruechliche Werte bleiben leer; insbesondere Polgewicht und Florhoehe sind kein Ersatz. Im Dialog lassen sich diese Rechenangaben ergaenzen/aendern. Die Flaeche (Rechteck bzw. Ellipse/Kreis) ergibt mit dem Gesamtgewicht je m² das Nettogewicht, mit eingegebenem Verpackungsgewicht das Bruttogewicht. Ohne Verpackungsgewicht wird kein Bruttogewicht vorgetaeuscht.

Fuer gemeinsames Rollen liegen die kurzen Achsen parallel: laengste kurze Seite als Rollenachse, maximal ueberlappender Querschnitt als Summe aus langer Seite mal Gesamtdicke mal Stueckzahl. Der theoretische Durchmesser ist die Wurzel aus Kernquadrat plus vierfacher Querschnittsflaeche geteilt durch Pi. Kern (Vorgabe 0 cm) und gesamte Verpackungszugabe je Aussenmass (Vorgabe 2 cm) bleiben aenderbar. Aussenmasse werden auf volle cm aufgerundet und fuer den bestehenden Tarifrechner absteigend sortiert. Die benoetigte Dicke wird niemals geraten. Vorschlaege aktualisieren eigene automatische Felder; manuelle Korrekturen bleiben erhalten, ausser bei ausdruecklicher Uebernahme. Eine neue Teppichauswahl leert alte Packwerte und den Warenwert. Jede Aenderung an Rechen-/Packangaben hebt die Mess- und gemeinsame Rollbestaetigung auf. Die Hilfe schreibt nichts; erst die bestehende, physisch bestaetigte Speicheraktion legt ein Packstueck an. Sind alle Teppiche fertig, ist der Kettler-Verlauf platzsparend aufklappbar.

Die Antwort traegt dazu `nachrichten` (Abholer und Kettler, je Text und `wa.me`-Link, `operations/lib/kettel-nachrichten.mjs`, 08.12.2026); der Dialog zeigt sie als Karte „Nachrichten“, solange nicht alle Stuecke fertig sind. Namen und Mobilnummern nur aus den privaten Stammdaten (`absender.kettelservice.ansprechpartner/whatsapp`, `absender.abholer`). `GET /api/einkauf/kettelversand?orderId=...` liest den Stand. `POST /api/einkauf/auftragsstatus` mit `aktion: kettelversand` und `kettelAktion: angekommen|fertig|paket|paketEntfernen|schein` schreibt ausschliesslich diese private Ablage. Leserollen sind gesperrt; Revision und Dateisperre schuetzen gegen konkurrierende Schreiber. Die Datei wird mit den Betriebsdaten gesichert und fuer Browserproben kopiert.

Optionale HTTPS-Portaladressen stehen privat unter `versandkosten/portale.json` als Objekt mit den Schluesseln `GLS` und `GEL`. Ein Portalaufruf ist keine API-Buchung und erzeugt allein keinen Schein. Erst die Sendungsnummer des tatsaechlich erstellten Scheins wird mit Dienst und Zeitpunkt erfasst. Packstuecke mit Schein sind gegen Aenderung und doppeltes Hinterlegen gesperrt; ohne Schein ist Neuplanung moeglich. Der neue Dialog bucht weder Shopify-Fulfillment noch Kundenmail, Abholung oder Zustellung. Bei tatsaechlicher Uebergabe bleibt der vorhandene Dialog **An Kunden raus** zustaendig; GEL ist dort jetzt ebenfalls waehlbar. Eine direkte GLS/GEL-Label-API ist nicht angebunden. Dieselben Portaladressen liefert `GET /api/einkauf/versandtarife` als `portale` mit; der Versandkostenvergleich zeigt damit je Dienst den Knopf „Schein im Portal erstellen“, sobald ein Preis berechnet ist.


### 9d. Arbeitsstand und abgesicherte Bestellvorbereitung (#1616, 22.10.2026)

`operations/lib/arbeitsstand.mjs` bildet aus den lokalen Arbeitsdateien eine Revision.
Die bestehenden Antworten fuer Aktualisierung und Aktualisierungsstatus enthalten
`arbeitsstand: {verfuegbar, kennung}`; Fehler enthalten einen neutralen Hinweis und
Quellennamen, keine Dateiinhalte. Eine Aenderung ist ein Nachladehinweis, kein Beleg fuer
Versand, Wareneingang oder eine physische Handlung. Der Browser fragt im vorhandenen
Statusablauf alle 30 Sekunden sowie bei Tab-Rueckkehr ab und erneuert bereits geladene
Arbeitslisten. Laufende Eingaben und offene Dialoge werden dabei nicht ueberschrieben.
Fehler lassen den letzten sichtbaren Datenstand bestehen und werden als Stoerung behandelt.
Nach Einzel- und abgeschlossenen Sammelaktionen fuer Status oder Wareneingang werden
bereits geladene Bestell- und Packlisten ebenfalls frisch gelesen.

Der vorhandene Schreibendpunkt `POST /api/einkauf/auftragsstatus` bietet zwei Aktionen:

- `bestellVorbereitung`: `lieferant`, `art`, optional `gruppe`, `ziel`, `auftrag` grenzen die
  vorhandene Bestellmail-Aufbereitung ein. Nur tatsaechlich in den Mailabschnitten enthaltene
  Positionen werden gemeinsam ueber `arbeitsuebernahme(..., nehmen)` uebernommen. Eine fremde
  Position verhindert die ganze Uebernahme mit 409; auch Inhaber erzwingen hier nichts.
  Fehlende Angaben und leere Abschnitte bleiben in der bestehenden Vorschau sichtbar.
- `bestellPruefen`: Erzeugt dieselbe Vorlage frisch und vergleicht den uebergebenen
  `mailStand` mit einem semantischen Mailabschnitt. Zusaetzlich muessen alle enthaltenen
  Positionen weiter der handelnden Person gehoeren. Ein geaenderter oder fremder Stand
  liefert 409, ohne automatisch erneut zu uebernehmen. Die Pruefung schreibt keinen
  Bestell- oder Shopify-Stand. Alternativ kann der gesamte `vorbereitungStand` geprueft werden.

Die Antwort behaelt die bisherige Bestellmail-Form und ergaenzt `vorbereitungStand` sowohl
fuer die Gesamtvorlage als auch je `mails[]`-Abschnitt. Der Fingerabdruck bindet Parameter,
Positionskennungen, Mengen, Lieferziel, Empfaenger, Betreff, Text und externen Bestellweg;
fluechtige Wartezeiten und Uebernahmezeitpunkte sind kein Bestandteil. Nach Bestaetigung
eines ersten Abschnitts bleibt ein zweiter unveraenderter Abschnitt pruefbar; Indexpositionen
sind keine Kennung. Der Browser prueft vor Kopieren, externem Oeffnen und Bestellt-Markierung.
Lesende Rollen erhalten fuer beide Aktionen 403 und behalten den bisherigen Lesepfad.

Beim Kopieren beginnt der Clipboard-Aufruf im urspruenglichen Klick; der Text wird erst
nach erfolgreicher Serverpruefung als Inhalt freigegeben. Damit bleibt die Benutzeraktivierung
auch in Browsern mit strenger Gestenbindung erhalten. Ohne diese Schnittstelle bietet der
Dialog nach der Pruefung einen kurzen zweiten Kopierklick und bei Bedarf manuelle Textauswahl.

Die vorhandene ausdrueckliche Inhaber-Uebernahme und Freigabe bleiben erhalten. Die im Betrieb
gewünschte gemeinsame Anmeldung bleibt möglich; sie bedeutet eine gemeinsame Identität und
trennt keine handelnden Personen. Das Dashboard erhaelt keinen verlaesslichen Versandnachweis aus einem externen
Mailprogramm oder Gmail und kann wiederholtes externes Absenden nicht sicher verhindern.
Die Automatik veraendert weder finanzielle noch physische Zustaende: keine Kaeufe, kein
Mailversand, keine Pack- oder Versandbestaetigung. Bestehender Belegabgleich und bestehende
Shopify-Wege bleiben die einzigen jeweiligen Fachablaeufe.

### 9e. Sichere Mitarbeiterwege (#1618, 22.10.2026)

Die lokale Arbeitsrevision beobachtet zusaetzlich Betriebsaufgaben, Rueckrufe, Fallmarken und
Service-Anfragen. Bereits geladene Heute-Aufgaben und Service-Anfragen werden im vorhandenen
geschuetzten Leselauf erneuert; die Aufgabenansicht nutzt denselben Takt mit ihrer eigenen
kurzen Haltbarkeit. Fremde Filterantworten und geoeffnete Detailformulare werden nicht ersetzt.
Fehler erhalten den gueltigen Altstand desselben Filters und bieten einen gezielten Neuabruf.

Heute leitet Vollstaendigkeit aus allen benoetigten Quellen ab. Eine ladende oder nicht
verfuegbare Quelle gilt nicht als leer. Wartende Umschlaege und Bestellkontrollen fuehren
direkt zu den vorhandenen Listen; „Dringendes bearbeiten“ waehlt `bsort=wichtigkeit`.

Gemischter Wareneingang liest vor der Auswahl den frischen Positionsstand. Ein geoeffneter
oder abgebrochener Dialog bestaetigt keinen Eingang. Muster werden einzeln ueber die
vorhandene Statusfunktion bestaetigt, Ware weiterhin ueber vorhandene Mengenangaben.
Packaktionen unterscheiden Schreibfehler von gespeichertem Stand mit fehlgeschlagenem
Neuabruf; vorhandene Listen werden dabei nicht vorzeitig geleert. Lesende Wiederholungen
fuehren keine gespeicherte Schreibaktion erneut aus. Gebuendelte Umschlaege behalten alle
Bestellreferenzen sowie den Rueckweg zum ausgewaehlten Partnerladen.

Der Zahlungsfilter verwendet `bestellZahlungOffen` gemeinsam in Browser und Server.
Explizite Zahlungstreffer werden durch Versand oder das 30-Tage-Anzeigearchiv nicht verdeckt.
Die Suchpalette verlinkt die drei Hauptarbeitswege direkt und uebergibt Team-Aufgabensuchen
an die vorhandene Aufgabenroute; sie baut keinen zweiten Aufgabenindex auf.

### 9f. Shop-Übersicht und Warenfokus (#1624, 22.10.2026)

Ohne `sicht` zeigt `#/heute` die Shop-Übersicht. Oben steht eine kurze konkrete Liste der
offenen Warenbestellungen, zahlende Kunden zuerst, mit Kunde, Bestellnummer, Bestellwert,
Alter und nächstem Schritt. Der direkte Link öffnet die vorhandene Kundenakte zur Bestellung;
die volle Warenliste bleibt erreichbar. Darunter folgen offene Muster nach Lieferant und
Packstation aus den bisherigen Quellen. Versand-/Empfangskontrolle, gepackte Umschläge und
fälliges Nachfassen verweisen in vorhandene Arbeitswege. Lexikon und gemeinsame
Etiketten-Druckliste bleiben direkt erreichbar. Laden, Aufgaben und Technik sind über
„Weitere Bereiche“ zugänglich; `sicht=laden|website|buero|alles|inhaber` erhält die Alltagssichten.

**Eine Projektion, keine zweite Verwaltung.** `lib/shop-bestellarbeit.mjs` verwendet die Antwort
von `/api/kunden/bestellungen`. `operations/lib/bestellliste.mjs` liefert `warenFortschritt` und
`warenWasFehlt` durch die vorhandenen Helfer `fortschritt()` und `wasFehlt()` auf dem Warenanteil
sowie `positionsstatus` je Bestellpositionskennung. Ein explizites `null` ist ein noch nicht
begonnener lokaler Schritt; fehlende oder fehlerhafte Quellen sind unbekannt, keine Null und
kein Abschluss. Warenpositionen sind die im Bestellmodell nicht als Muster gekennzeichneten
Positionen. Ein gemischter Auftrag bleibt in beiden Artwahlen auffindbar; sein Warenfortschritt
wird nicht vom Musterstand bestimmt. Details und bewusste Gesamtbestellaktionen behalten den
vollständigen Auftrag. Es gibt weder neue Statusablage noch automatische Abschlussmarkierung.
Fehlmengen, ausstehende Versandbuchung, unklare Angaben und manuelles Abhaken ohne Versandnachweis
bleiben als Warenarbeit sichtbar. Versandte Aufträge mit ausstehender Zahlung bleiben ebenfalls
sichtbar. Der angezeigte **Bestellwert** umfasst die ganze Bestellung einschließlich eines
eventuellen Musteranteils; er ist kein errechneter Warenumsatz oder Zahlungseingang.

**Art und Status sind unabhängig.** Die Bestellansicht verwendet `bart=ware|muster|alle` neben
`bfilter`, Suche und Sortierung. Ohne `bart` gilt weiterhin alle Arten, damit alte Such- und
Direktlinks keine Muster verlieren. Ein Artwechsel setzt die Blätterseite zurück. Der
Haupteinstieg ist `#/kunden?tab=bestellungen&bart=ware&bsort=wichtigkeit`. Die offene Warenliste,
die Zahl am Hauptmenü (`bestellungenOffen({art: 'ware'})`) und der Startseitenblock verwenden
dieselbe Projektion und denselben Abschlussumfang. Statusfilter und gezielte Kontrollen bleiben
erhalten. Mobil stehen Bestellungen, Muster bestellen, Packstation und Lexikon direkt unten;
Mehr öffnet die bestehende Seitenleiste. Der Hausknopf im Kopf führt zur Shop-Übersicht.
Rollenrechte und die vorhandene geschützte Datenaktualisierung bleiben erhalten.

**Neu seit gestern (#2241, 18.11.2026).** Unter „Probleme“ trägt jedes To-do, das seit dem letzten früheren
Tag neu rot ist, die Marke „neu“; solche Einträge stehen zuerst, der Titel zählt sie („Probleme · 4 · 1 neu seit
gestern“, nach Pausen „seit Freitag“). Damit fallen auch alte Aufträge auf, die erst jetzt rot wurden (offen seit
#561). Der Browser meldet die IDs der roten To-dos per `POST /api/heute/rotstand` (write-Liste, Rolle „lesen“ 403,
nur wenn sich die Menge ändert); `operations/lib/rotstand.mjs` vereinigt sie je Kalendertag (Berlin) in
`$TP_PRIVAT_DIR/heute-rotstand.json` (35 Tage; die Antwort nennt je ID auch `seit` = Tage ohne Lücke rot, die Gesamtübersicht zeigt „seit N Tagen rot“, ab 5 Tagen hervorgehoben, 09.12.2026) und vergleicht mit dem letzten früheren Tag. Am ersten Tag ist nichts
neu. Nur eine fehlende Datei gilt als leer; kaputtes JSON ist ein 500 und wird nicht überschrieben. Scheitert der
Abruf, fehlt nur die Marke.

**Störungen gebündelt (w-506, 03.12.2026).** Technische Störungen (`STOERUNG_ARTEN` in `lib/stoerungen.mjs`:
Mac-Dienst, Shop-Kontrolle, Tailscale, Speicher, Sicherung, Datenstand, Betrieb) stehen ab zwei als **eine** Zeile
„Technik: N Störungen“, die alle nennt (`buendleStoerungen()` am Ende von `todosDerSicht()`); eine Ursache am Mac
machte sonst drei rote Zeilen. Rot wird die Zeile mit der ersten roten Störung, „neu“ hängt an den IDs der Teile
(`teilIds`). Dashboard-Update hängt und Claude-Gedächtnis nicht hochgeladen (`betriebTodos()`, gelb, nur Inhaber in
den Sichten „Alles“/„Website“) standen vorher nur unter Insights und wurden in der Zeile „Daten“ als „Datenquelle
veraltet“ mitgezählt; Betriebszeilen tragen jetzt `betrieb: true` und zählen dort nicht mehr. Ein roter Shop steht
nur unter „Probleme“, nicht zusätzlich in der Inhaberzeile. Die Chip-Zahlen der Alltagssichten zählen die Zeilen
der jeweiligen Sicht (`chipZahlen()` über `todosDerSicht()`). Bestandsaufnahme der übrigen Meldewege
(Mac-Mitteilung, Telegram, Statusdateien): Werkbank w-506.

**Probleme oben (w-206, 29.10.2026).** Die Shop-Übersicht zeigt direkt unter dem Titel die roten
To-dos als Block „Probleme · N“ (`ansichten/heute/probleme.mjs`, reine Funktion; `problemeShop()` in
`heute.mjs` sammelt). Seit dem Rundgang vom 26.10. stand die To-do-Liste nur in den Alltagssichten;
rote Meldungen (Mac-Dienst gestört, Speicher fast voll, Sicherung fehlgeschlagen, aus der Bestellung
entfernte Positionen, überschrittener Liefertermin) wurden hinter „Weitere Bereiche“ übersehen.
Quellen und Ableitung sind dieselben wie in der Gesamtübersicht (`todosDerSicht()`): abgeleitete
To-dos aus `lib/todos.mjs` plus Nachfragen, Versandfehler, Lieferantenbelege, Shopify-Abgleich und
Datenstand. Dafür lädt die Shop-Übersicht zusätzlich Rückrufe, Shopify-Abgleich und Belege (lokal,
zwischengespeichert; die Alltagssichten brauchen sie ohnehin). Der Inhaber sieht alles Rote (Sicht
`alles`), Mitarbeiter ihre Sicht (`laden`), Website- und Technik-Einträge nicht. **Nicht oben** stehen
Laden-/Treppenanfragen, Angebote aus Kundenfällen und Team-Aufgaben (`NEBENBEREICH_ARTEN`: `service`,
`angebot`, `aufgabe`), auch wenn sie rot sind: der Inhaber hat sie am 22.10. in „Weitere Bereiche“
geschoben, die Anfragen stehen dort mit Zahl und Alter; Kundenfälle und Aufgaben werden auf der
Shop-Übersicht deshalb gar nicht geladen. Gelbes und Normales bleibt in den Alltagssichten; drei
Zeilen sichtbar, der Rest klappt auf. Ohne rotes To-do erscheint kein Block. Seit 05.11. steht der
Block unter den Warenbestellungen (Inhaber 22.10.: zahlende Warenkunden zuerst).

**Warenkennzahl (05.11.).** `ansichten/heute/warenkennzahl.mjs`, nur Inhaber, ganz oben: Warenumsatz
und Warenkunden der letzten 7 Tage, die 7 Tage davor, Muster in einer eigenen Zeile. Gerechnet in
`operations/lib/kennzahlen.mjs`: bezahlt, brutto, ohne Versand, Grundlage `currentSubtotalPriceSet`.
Das ist der Stand nach Bestelländerungen; `totalPriceSet` bleibt der Wert bei Bestellung und zählte
eine getauschte Position doppelt (#1056). Service auf einer Warenbestellung zählt mit, allein macht
er niemanden zum Warenkunden. Zeilensummen und Bestellwerte (`summen`, `bestellwert`) zeigen ebenfalls
den aktuellen Stand, stornierte Bestellungen den Wert bei Bestellung. Tests: `warenkennzahl.test.mjs`,
`operations/tests/kennzahlen.test.mjs`.
Tests: `shop-start-probleme.test.mjs`, `shop-start.test.mjs`.

Shopify-Archivierung bleibt ein ausdruecklicher bewusster Abschluss: `closedAt` wird als
`archiviert` durch Auftragsmodell und Bestellzeile weitergereicht. Bei geklaertem finanziellem
Endzustand erscheint der Auftrag unter Fertig/Alle, ohne daraus Versand abzuleiten. Offene
oder unbekannte Zahlungen bleiben weiterhin Warenarbeit. Ein bloss lokaler Haken ohne
Shopify-Archivierung ersetzt dagegen keinen Versandbeleg.

**Musterwirkung als Beobachtung.** `operations/lib/musterwirkung.mjs` liest denselben privaten
Bestellexport; `/api/kunden/musterwirkung` gibt nur Aggregate, Qualität und Abdeckung aus.
`#/kunden?tab=musterwirkung` zeigt Musterkunden mit später belegtem Warenkauf, Warenkäufer ohne
vorher beobachtetes Muster, wiederholte Muster, junge Fälle sowie unklare oder lückenhafte
Verläufe. Kundenkennung hat Vorrang; E-Mail-Zuordnung erfolgt nur ohne Mehrdeutigkeit.
Test, Storno und vollständig erstattete Bestellungen ergeben keinen Kaufbeleg. Ein späterer
Kauf braucht einen strikt späteren Zeitpunkt; ein gemischter Auftrag ist kein Folgekauf.
**Folgekauf je Monat (Issue 3003).** `musterwirkung().kohorten`: Kohorte = Berliner Monat der ersten beobachteten Musterbestellung des Kunden; je Kohorte Anteil mit belegtem späteren Warenkauf bis heute, Anteil binnen 30 Tagen nur über Kunden mit abgelaufenen 30 Tagen, Käufe binnen 7/14/30 Tagen, Median der Tage. Dieselben Belegregeln wie die übrige Musterwirkung; Anzeige als Tabelle im Reiter Musterwirkung. Die Nachfass-Mail dazu ist „Muster nachfassen“ (siehe dort).
Positive Warenwerte müssen aus `LineItem.priceAfterAllDiscountsBeforeTaxesSet` belegt sein.
Das Feld ist gegen Admin-API **2026-07** validiert und steht in der gemeinsamen Feldliste für
erste und weitere Positionsseiten. Originalpreise oder `discountedTotalSet` ersetzen diesen
Beleg nicht. Fehlende Werte, unklare Artikel-/Erstattungszuordnung und fehlende sichere
Identität bleiben sichtbar unklar; alte Exporte werden nicht mit geschätzten Werten ergänzt.

Das **Betriebsfenster** umfasst die letzten 90 Tage plus ältere offene Versand- und
Zahlungsfälle, kein historisches Vollarchiv. Deshalb bedeutet „ohne beobachtetes Muster“
nicht „hat nie Muster bestellt“. Ältere offene Muster vor dem Fenster belegen keine
lückenlos beobachtete Zwischenzeit; mögliche abgeschlossene Zwischenkäufe können fehlen.
Eine junge Musterbestellung ist kein Misserfolg. Die angezeigte Beobachtungsdauer bezieht sich
auf den Exportzeitpunkt; fehlt er, bleibt die Dauer unbekannt. Die Ansicht berechnet weder eine
scheinbar vollständige Konversionsrate noch Kaufursache oder Rentabilität: Material-/Portokosten,
Arbeitszeit und Marge fehlen. Bestellte Musteranzahl belegt kein physisches Packen oder Senden.
Die Analyse trennt deshalb Musterkunden mit mindestens einer vollstaendigen Versandbuchung,
ohne solche Buchung und mit vollstaendigem Zustellnachweis. Fuer Letzteren muessen alle
aktiven, vollstaendig bekannten Sendungen eines erfuellten Musterauftrags zugestellt sein;
Teillieferungen und eine abgeschnittene Sendungsliste genuegen nicht. Fehlende Buchungen
beweisen keinen unterbliebenen physischen Versand.

**Nacharbeit und technische Prüfgrenze.** Gepackt, Porto vorbereitet, versandt und Empfang
bestätigt bleiben unterschiedliche Nachweise. Texte sind erst Entwürfe; der bestehende
Nachfasslauf und seine Fehler werden über die vorhandenen Wege geprüft. Ein bereits
vorhandener Bewertungs-/Flow-Ablauf für Warenbestellungen wird nicht erneut gebaut. Sein
aktueller Live-Zustand und konkrete Versandläufe sind über die verfügbare Anbindung aktuell
technisch nicht lesbar; die Shop-Übersicht behauptet dafür keinen geprüften Versandstatus.
Der Umbau startet keine zweite Bewertungs-, Nachrichten-, Bestell- oder Versandautomatik.


## Kostenlose Muster automatisch bestellen (Inhaber 23.10.2026, #1648)

Der Dashboard-Dienst ruft jede Minute `musterBestellungenAutomatisch()` auf, auch ohne offene Seite. Er verwendet die bestehende Lieferanten-Bestellmail, das Musterlager, den Positionsstatus und das Firmenpostfach. Warenbestellungen und kostenpflichtige Probestuecke bleiben manuell. Pruefinstanzen (`TP_DASHBOARD_DATENKOPIE`) starten den Zeitgeber nie.

Private Freigabe: `$TP_PRIVAT_DIR/muster-bestellung/konfiguration.json` mit `aktiv`, ISO-Zeit `ab` und `lieferanten` je Kuerzel: `kostenlos: true`, `empfaenger`, `lieferziel` sowie `produktgruppen` (exakte Lexikon-Gruppen). Empfaenger und Ziel muessen zu den aktuellen Lieferantenstammdaten passen. Ohne Konfiguration inaktiv. Alte Anfragen werden beim Einschalten nicht nachbestellt; sie erscheinen als Klaerfall.

Voraussetzungen: gueltiger Export, hoechstens 20 Minuten alt, offen und bezahlt (PAID), keine Test-/Stornobestellung, keine bestehende Bearbeitung, bekannte Herstellerartikel-/Farbnummer und Menge. Eigener Bestand wird nicht bestellt. Die kostenlose Lieferantenleistung muss ausdruecklich freigegeben sein; der 0-EUR-Kundenpreis allein reicht nicht. Es werden nur Kundenmengen bestellt, kein Vorrat.

Vor SMTP wird der Versuch dauerhaft in `muster-bestellung/versand.json` reserviert und die Position als von der Automatik uebernommen gesperrt. Eine Prozesssperre schuetzt parallele Laeufe. Erst SMTP-Annahme setzt die vorhandenen Positionen auf Bestellt; Statusnachtrag nach Abbruch sendet nie erneut. Unklarer SMTP-Ausgang bleibt sichtbar und wird nie blind wiederholt. Nach Postfachkontrolle kann der Inhaber die bestehende Arbeitsuebernahme bewusst uebernehmen. Ein Wiedereroeffnen erzeugt keinen zweiten Versand. Aenderungen an Menge oder Artikel nach Versand werden angezeigt. Versandjournal und Konfiguration gehoeren zur Arbeitsstand-Erkennung.

Kunden → Bestellungen zeigt ohne Aufklappen: Muster bestellt, Zeitpunkt, Artikel/Farbe/Menge, Empfaenger und Lieferziel; daneben getrennte Klaerfaelle. Mailbestellung bestaetigt weder physischen Eingang noch Kundenversand. Keine Shopify-Schreibwirkung.

Klaerfaelle tragen die betroffenen Positionen (`lineItemIds`) und `seit`. Die Packstation nennt den Grund bei jedem Muster mit Stand „noch nicht bestellt“ (`automatikGrund`). Seit wann derselbe Grund gilt, merkt sich der Lauf in `muster-bestellung/klaerstand.json`; ein neuer Grund startet die Uhr neu, ohne Eintrag zaehlt das Bestelldatum. Die Datei ist nur eine Stoppuhr: unlesbar gilt sie als leer und sperrt nie den Versand. Haengt ein noch nicht bestelltes Muster laenger als einen Werktag (`MUSTER_KLAER_WERKTAGE`, Mo-Fr, Tag des Beginns zaehlt nicht), entsteht je Grund ein rotes To-do „n Muster haengen: Grund“ (`muster_klaeren` in `lib/todos.mjs`) anstelle von „Muster bei … bestellen“; es steht damit auch unter „Probleme“ auf der Shop-Uebersicht. Klaerfaelle ohne Position (Bestellumfang oder Zahlung nach dem Mailversand geaendert) betreffen bereits bestellte Muster und erzeugen kein To-do.

## Muster direkt vom Lieferanten an den Kunden (24.10.2026, #1680)

Wählt jemand in der Bestellmail für Muster das Lieferziel „Kunden“ (Regel des Inhabers vom 15.10. für
Herstellermuster; seit 23.10. stehen die Stammdaten und die Musterautomatik bei allen Lieferanten auf „Laden“),
speichert „Als bestellt markieren“ an den Positionen `ueber: 'kunde'` (`UEBER_WERTE` in
`operations/lib/auftragsstatus.mjs`, neben `'kettler'` für Ware). Die Musterautomatik setzt denselben Vermerk,
falls ihre Freigabe einmal `lieferziel: "kunde"` nennt; eine Mail an den Laden nimmt ihn zurück.

Tragen alle Muster eines Auftrags den Vermerk, entfällt in der Zeitleiste „Muster bei uns angekommen“
(`zeitleiste()`, `direktversand: true` wie bei Ware im Streckengeschäft). Nächster Schritt: „Lieferant schickt
die Muster direkt an den Kunden“ (wartet, ab 7 Tagen nachhaken, ab 14 Problem) mit „Ist an den Kunden raus…“ →
Versanddialog (Abschnitt 17) → Shopify-Buchung, danach Nachfassen wie gewohnt (Abschnitt 23). Der erledigte
Schritt heisst „Vom Lieferanten direkt an den Kunden verschickt“. Im Einkauf (Bestellungen, Lieferanten,
Ablauf) ersetzt derselbe Knopf „Alle N angekommen“; die Position zeigt „Bestellt · Lieferant schickt direkt
an den Kunden“.

Vorher kannte nur die Bestellmail das Ziel: solche Aufträge warteten auf „bei uns angekommen“, wurden nach
14 Tagen als Problem gemeldet und bekamen weder Shopify-Versand noch Nachfassen. Alte Aufträge ohne Vermerk
werden nicht umgeschrieben (welches Ziel die Mail damals hatte, ist nicht gespeichert). Wer weiss, dass sie
direkt gingen, nimmt „Etwas anderes ist passiert …“ → „An den Kunden verschickt – von uns oder direkt vom
Lieferanten“.

## Alte Bestellungen aufräumen (Inhaber 26.10.2026, #1698)

Inhaber 26.10.: „schaue, welche Bestellungen fertig oder storniert sind, damit sie nicht mehr im Dashboard
stehen – und eine Funktion, die automatisiert prüft, was fertig ist und was nicht; da sind noch sehr alte
Bestellungen drin.“ Entscheidung: Was belegt fertig ist, fällt automatisch heraus; alte Bestellungen ohne
Beleg kommen in eine Aufräumliste mit Vorschlag und werden per Klick abgehakt.

**Belegt fertig (ohne Klick).** `belegtFertigGrund()` in `lib/bestellarbeit.mjs`: in Shopify archiviert
(`closedAt`, Regel vom 21.10.) oder voll erstattet (`REFUNDED`/`VOIDED`). `bestellungAusgeblendet()` zählt
das jetzt mit; vorher stand eine archivierte, nicht versandte Bestellung in Kunden › Bestellungen weiter
unter „Offen“. Storniert, Test, in Shopify versendet und im Auftragsfluss abgeschlossen galten schon.

**Aufräumliste.** Regeln in `lib/aufraeumen.mjs` (Browser und Server, ohne DOM). `kundenBestellungen()`
hängt an jede Zeile `aufraeumen` (`aufraeumFall()`), Packstation-Stand aus `muster-packen.json` als
zusätzlicher Beleg (kaputte Ablage = Beleg fehlt, Liste bleibt). Ein Fall ist eine offene, nicht belegt
fertige Bestellung, deren **letzte Bewegung** mindestens 14 Tage (Muster) bzw. 30 Tage (Ware) zurückliegt.
Bewegung = Bestelldatum, jeder Positionsstand (`aktualisiertAm`, `<status>Am`), Zeitleiste und Notizen,
Haken/Bestellmarke, Packstation (gepackt, Muster abgehakt, zu klären). Jeder Fall nennt die Belege
(bestellt am, angekommen, gepackt, in Shopify zurückgehalten, letzte Notiz, spätere Bestellung) und einen
Vorschlag mit Vermerk:

| Beleg | Vorschlag |
|---|---|
| Letzte Notiz sagt „nicht verfügbar/lieferbar/vorrätig“ oder „ausverkauft“ | Muster nicht verfügbar, Kunde informiert |
| Spätere Warenbestellung desselben Kunden (Zeitleiste) | Kunde hat danach bestellt |
| Alle Muster angekommen oder Umschlag gepackt | Waren da, Versand nur nicht erfasst |
| Nie beim Lieferanten bestellt | beim Kunden nachfragen oder abschließen |
| Teil angekommen | beim Lieferanten nachfragen oder abschließen |
| Alle bestellten Muster mit Vermerk `ueber: 'kunde'` (Abschnitt „Muster direkt …“) | direkt vom Lieferanten an den Kunden (laut Bestellung) |
| sonst (nie angekommen) | Muster kamen nie an – beim Lieferanten nachfragen; **kein Vermerk vorgegeben** |

Ohne Vermerk wird nie „direkt an den Kunden“ angenommen, auch nicht vor dem 24.10. (#1740): Musterbestellungen
an Lieferant A gehen an uns, #1033 wurde am 26.10. so fälschlich abgeschlossen. Fehlt der Vermerk
(`vorschlag.notiz: null`), heißt der Knopf „Abschließen…“ und fragt nach dem Grund; ohne Eingabe passiert nichts.

Ware bekommt nie einen Abschluss-Vorschlag (eine bezahlte Bestellung schließt niemand nebenbei), nur
„Ansehen“ und „Läuft noch“.

**Anzeige und Knöpfe.** `ansichten/heute/aufraeumen.mjs`, Block „Alte Bestellungen aufräumen · N“ auf der
Shop-Übersicht unter „Muster & Packstation“, nur mit Fällen, längste Ruhe zuerst, fünf sichtbar.
**Eine Bestellung einmal (06.11.2026, #1996):** Steht sie schon rot unter „Probleme“ (z. B. „Beim Lieferanten
nachfragen“ für #1049), fehlt sie im Block und zählt dort nicht mit (`aufraeumListe(zeilen, { ohne })`). Die
roten To-dos aus `lib/todos.mjs` tragen dafür `orderIds`, `problemOrderIds()` in `ansichten/heute/probleme.mjs`
sammelt sie. Am Problem-Eintrag hängt dann eine Zeile „#1049: seit 17 Tagen keine Bewegung“ mit denselben
Knöpfen (`aufraeumenUnterProblem()`, dieselben data-Attribute, Klicks über `aufraeumenKlick()`), sodass
Abschließen und „Läuft noch“ erreichbar bleiben. Kein eigener Schreibpfad:
- **Abschließen** (Rückfrage mit Vermerk) = `POST /api/kunden/bestellung-fertig` mit den offenen
  Musterpositionen und `notiz` = Vermerk („Aufgeräumt: …“). Ohne vorgegebenen Vermerk „Abschließen…“:
  der Vermerk ist „Aufgeräumt: <eingegebener Grund>“. Bucht wie jedes „Erledigt“ in Shopify als
  versendet, ohne Mail (Abschnitt 24); scheitert die Buchung, steht die Bestellung unter „In Shopify noch
  offen“ zum Nachbuchen. Bewusst nicht der Schritt „Muster nicht verfügbar“: der sperrte die Farbe heute
  im Shop, obwohl die Notiz Wochen alt ist.
- **Läuft noch** = Zeitleisten-Schritt `notiz` („Läuft noch – beim Aufräumen bestätigt“) über
  `POST /api/einkauf/auftragsstatus`; die Notiz ist eine neue Bewegung, die Liste fragt nach 14 bzw. 30
  Tagen wieder.
- Rolle „lesen“ sieht nur „Ansehen“; beide Endpunkte stehen schon in der Schreibliste.

Die Liste schließt nie selbst ab. Tests: `docs/ai-dashboard/tests/aufraeumen.test.mjs` (Regeln, Grenzen,
Bewegungen, Vorschläge, Block, API mit Uhr), `bestellarbeit`- und `shop-start`-Tests.

### Gepackt, aber nicht als verschickt eingetragen (#1709, 26.10.2026)

Gepackt ist noch nicht versandt (Abschnitt 27). Am 26.10. standen sieben Musterumschläge seit dem 22.10.
gepackt, ohne dass jemand den Versand eingetragen hatte. Dashboard und Liste merkten davon nichts.

- **Nächster Schritt:** `zeitleistenFuerModell(…, { gepackt })` liest den Packstand
  (`gepacktAmFuer()`, neuester Umschlag mit dieser Bestell-ID) und gibt ihn als `gepacktAm` an
  `zeitleiste()`. Steht ein Musterauftrag bei „Gelabelt und an Kunden verschickt“, heißt der Schritt
  „Umschlag gepackt am TT.MM. – zur Post bringen und als verschickt eintragen“ (Knopf wie bisher
  „Muster sind verschickt…“). Der Ablauf selbst bekommt keinen Schritt dazu. Eine kaputte Packablage
  lässt die Zeitleisten ohne diese Angabe laufen.
- **Aufräumliste (bis 06.11.2026):** Ein Musterauftrag mit gepacktem Umschlag, bei dem kein Artikel „raus“
  war, wurde nach 3 Tagen Ruhe ein Fall (`grund: 'gepackt'`) mit „Ist verschickt…“ und „Liegt noch hier“.
  **Seit #1996 entfallen:** Gepackt heißt seit Abschnitt 32 verschickt; was trotzdem gepackt und nie
  eingetragen ist, steht rot in der Packstation (Reiter „Gepackt“, „Verschickt – Kunde informieren…“) und auf
  Heute als rote Plakette „× n Umschläge nicht eingetragen“ in „Muster & Packstation“. `aufraeumFall()` gibt
  für solche Aufträge `null` zurück – auch nach 14 Tagen, denn „Abschließen“ wäre dort falsch (keine
  Versandmail an den Kunden). Ist schon ein Artikel raus, gilt die normale Frist von 14 Tagen. Ein Server
  von vor #1996 liefert bis zum Neustart noch `grund: 'gepackt'`; `aufraeumListe()` zeigt das nicht.

Tests: `operations/tests/auftragsverlauf.test.mjs` (nächster Schritt, fremde und mehrere Umschläge,
Ware, schon verschickt) und `docs/ai-dashboard/tests/aufraeumen.test.mjs` (kein Fall nach 3, 20 oder 40
Tagen, teils verschickt als Ruhefall, alter Server, API mit Packablage, eine Bestellung einmal).

## Dienst zieht main automatisch nach (26.10.2026, #1710)

`~/tp-dashboard` steht auf `dashboard-betrieb` (der Zweig `main` gehoert dem Deploy-Worktree).
Neue Staende von main kamen bis zum 26.10. nur per Hand oder KI-Lauf hinein (Skill
`control-center`, Schritt 9). Seitdem macht das der launchd-Dienst
`net.teppich-paradies.nachziehen` alle 5 Minuten, ohne KI-Kontingent:

1. `git fetch`; ohne neuen Commit endet der Lauf still.
2. `git merge-tree --write-tree HEAD origin/main`. Konflikt: „haengt“, nichts geaendert.
3. Nur der Dienst (`TP_NACHZIEHEN_DIENST=1`) und nur bei Aenderungen mit Neustart: PR-Serien
   buendeln (`nachziehenBuendeln`, Werte in `BUENDELN`). Stand „wartet“ mit dem Grund „bündelt
   Neustarts“, bis der neueste neue Commit 15 Minuten alt ist, hoechstens bis der aelteste
   30 Minuten alt ist. Von Hand gestartet, `--probe` und reine Theme-Aenderungen warten nicht.
4. `git commit-tree` legt den Merge-Commit an, ohne den Checkout zu beruehren. Genau dieser
   Commit wird in einer losgeloesten Arbeitskopie im Temp-Ordner getestet (`dashboard:test`,
   bei `operations/` bzw. `social/` auch `operations:test`/`social:test`), mit leerem
   `TP_PRIVAT_DIR`. Ein gruener Baum wird beim Warten nicht erneut getestet.
5. Ruhe (`operations/lib/betrieb-nachziehen.mjs`): keine aktive Codex-Automation, deren Auftrag
   diesen Checkout nennt, hat einen offenen Lauf (`task_started` ohne `task_complete` im
   Protokoll, hoechstens 30 Minuten alt), und keine Datei direkt im Privatordner wurde in den
   letzten zwei Minuten geschrieben (Unterordner des Sync-Dienstes, `*.log` und
   `aktualisierung.json` zaehlen nicht). Bis zu zehn Minuten Warten, sonst „wartet“.
6. Bei geaendertem `package-lock.json` zuerst `node_modules` gegen die in der Probe frisch
   installierten und getesteten Bibliotheken tauschen (zwei `rename` im Checkout,
   `.nachziehen-module-neu`/`-vorher`; seit #1716, vorher `npm ci` im laufenden Betrieb, das
   `node_modules` erst loescht). Dann `git merge --ff-only` auf den getesteten Commit,
   Neustart per `launchctl kickstart -k` nur fuer geladene, betroffene Dienste
   (`neustartNoetig`): Dashboard bei allem ausser Theme-Ordnern, `.claude/`, `.github/`,
   `docs/lessons|audits/` und Markdown im Wurzelordner; Sync, Telegram-Abholer
   (`auszug-telegram`, Dauerbetrieb seit 08.12.2026) und WhatsApp-Dolmetscher (seit 23.12.2026) bei
   `operations/`; Social bei `social/`. Erfolg = neue PID und `/login` 200 (Social: `/api/status` 401; Sync, Abholer und
   Dolmetscher: dieselbe neue PID 10 Sekunden lang).
   Der Dashboard-Start baut zuerst `issues.json`; scheitert der GitHub-Abruf, startet er mit der
   bisherigen Datei (`--weiter-mit-alten-daten`), deshalb bis zu 4 Minuten Startzeit.
7. Fehler nach dem Vorspulen: `git reset --keep` auf den Commit von vorher, alte Bibliotheken
   zurueckgetauscht (ohne Netz), Dienste erneut, „haengt“ mit dem Grund. Vor dem Tausch liegt der
   HEAD von vorher in `.nachziehen-module-head`; nach einem Abbruch holt `moduleReste` die alten
   Bibliotheken zurueck, wenn node_modules fehlt oder HEAD noch auf dieser Marke steht. Konflikt, rote Probe und gescheiterter Neustart
   sperren genau diesen main-Stand, bis main weiterzieht; eine schmutzige Arbeitskopie oder ein
   falscher Zweig wird bei jedem Lauf neu geprueft. Wird eine Probe-Suite am Zeitlimit (15 Minuten) beendet,
   ist das kein roter Test: der Lauf meldet „wartet“ (Rechner ausgelastet), sperrt nichts und prueft
   denselben Stand beim naechsten Lauf noch einmal ganz; uebernommen wird weiter nur nach gruener Probe.
8. Einmalige Nachpruefung nach roter Probe, **Standard aus**: nur mit `TP_NACHZIEHEN_NEU_PRUEFEN=1` neben
   `TP_NACHZIEHEN_DIENST=1` in den Umgebungswerten des eingerichteten Dienstes (nicht in der Vorlage; ein
   erneutes Einrichten setzt sie zurueck). Derselbe main-Stand wird fruehestens nach 20 Minuten
   (`NEU_PRUEFEN`) genau einmal ganz neu geprueft, nur unter der Lastschwelle von `last:warten`; sonst einmal
   um 20 Minuten verschoben, danach entfaellt sie. Verbraucht (und gespeichert) wird sie, sobald die
   Probekopie steht, vor `npm ci` und Tests. Steigt der Lauf nach dem Erkennen der Sperre vorher aus (eigene
   Aenderungen im Dienst-Ordner, git-Fehler, Buendeln, Probekopie nicht anlegbar), bleiben Sperre,
   Wiederholung und Verschiebung stehen, und der naechste Lauf versucht es wieder. Danach gibt es keine
   zweite: Laeuft sie ins Zeitlimit oder bricht sie ab, bleibt es bei „haengt“ und der Sperre. Ist sie gruen
   und scheitert nur das Uebernehmen, bleibt das gruene Ergebnis gespeichert, und die naechsten Laeufe
   versuchen nur noch das Uebernehmen (ausser bei geaendertem package-lock.json: der Tausch braucht frische
   Bibliotheken aus der Probe). Ist GitHub nicht erreichbar, kann die Anzeige wie ohne Schalter auf „wartet“
   wechseln; die Sperre bleibt. Konflikt und gescheiterter Neustart werden nie wiederholt.
   Keine Nachpruefung gibt es, wenn ein Lauf von Hand den Stand gesperrt hat oder er beim Einschalten schon
   gesperrt war; dann hilft der naechste Commit. Zwei Ausnahmen, wie ohne Schalter: Steht der Dienst-Ordner
   zwischendurch auf dem falschen Zweig oder scheitert ein git-Aufruf vor dem Erkennen der Sperre
   (`symbolic-ref`, `rev-parse`, `rev-list`), faellt die Sperre weg, und der Stand wird danach wieder ganz
   geprueft.

Zustand in `$TP_PRIVAT_DIR/betrieb-nachziehen.json` (Stand, Grund, Verlauf mit hoechstens 30
Wechseln). Ist GitHub nicht erreichbar, während ein main-Stand gesperrt ist, bleibt
„haengt“ mit seinem Grund stehen; ohne Sperre meldet der Lauf „wartet“. `betriebszustand()` liefert daraus `nachziehen`; der Systemzustand zeigt eine Zeile
„Dashboard-Update hängt“ (warn), „Dashboard-Update wartet seit …“ (ueber eine Stunde),
„Automatische Dashboard-Updates laufen nicht“ (zwei Stunden ohne Pruefung) oder ruhig
„Dashboard-Updates: aktuell“. Offene Seiten bemerken die neue Version wie bisher ueber
`/api/version` („Neue Version verfügbar“). Eine Sperrdatei verhindert zwei gleichzeitige Laeufe,
auch wenn jemand `npm run -s betrieb:nachziehen` von Hand startet.

## 28. Routinen als Mac-Dienst (Inhaber 26.10.2026)

Fehlermeldungen → Werkbank, Postfach (Lieferbelege, Service-Anfragen) und die stündliche Prüfung des
Datenstands laufen per launchd statt als geplante Aufgaben der Claude-App: Skript zuerst, Claude
(`claude -p`, Opus, feste Werkzeugliste, Wache als PreToolUse-Hook) nur bei echter Arbeit, der
Datenstand ganz ohne Claude. Das Nachziehen von `~/tp-dashboard` macht `net.teppich-paradies.nachziehen`
(Abschnitt oben); es wartet, solange eine Routine-Sperre frisch ist (`routineLaeuft`), und eine
Routine startet nicht, solange dessen Sperre frisch ist. Einzelheiten, Werkzeuglisten und
Ein-/Abschalten: `operations/README.md`, Abschnitt „Routinen als Mac-Dienst“.

**Im Control Center:** `/api/shopwache/status` liefert `routinen` mit (`operations/lib/routinen.mjs`,
`routinenStand`): je eingerichteter Routine (Plist unter `~/Library/LaunchAgents`) `ok`, `meldung`,
`zeit`, `seit`, `letzterErfolg`, `hinweis` und `stumm`/`stummText` aus
`$TP_PRIVAT_DIR/routinen/*/status*.json`. Stumm = zu lange kein erfolgreicher Lauf, gezählt nur im
Zeitfenster (Fehlermeldungen 2 Std., Postfach 5 Std. Mo–Sa 7–19 Uhr, Datenstand 3 Std. rund um die
Uhr), ab dem letzten Erfolg, frühestens ab der Einrichtung – so fallen auch nie gestartete und
dauernd übersprungene Dienste auf. `lib/todos.mjs` (`ausRoutinen`) macht daraus ein rotes
Website-To-do „Mac-Dienst gestört: …“. Rot, weil sonst Mails nicht ankommen oder Meldungen liegen
bleiben; deshalb sieht es der Inhaber auf seiner Startseite. Jede Statusdatei hat genau einen
Schreiber (das jeweilige Skript), eine kaputte Datei gilt als Fehler.
Tests: `operations/tests/routinen.test.mjs`, `routine-wache.test.mjs`, `claude-lauf.test.mjs`
(mit einem falschen `claude`: fehlendes Pflichtwerkzeug, Zeitlimit mit Enkelprozess, Werkzeugprobe),
`datenstand-pruefen.test.mjs`, `todos.test.mjs`, `api.test.mjs`.

**Datenstand-Dienst, Nacharbeit (30.11., w-415/w-417):** Nach der Prüfung meldet er den
Produktunterschied des Lexikons (`lib/datenstand-nacharbeit.mjs`, Verlauf in
`routinen/datenstand/produkte-aenderungen.json`), baut `bestelluebersicht.html` neu und startet
montags ab 8 Uhr die Musterkunden-Liste (`scripts/musterkunden-liste.mjs`, Regeln in
`lib/musterkunden.mjs`, nur lesend, Ausgabe 0600 unter `musterkunden/`). Die Routine
`musterkunden` erscheint erst nach ihrem ersten Lauf in den Routinen (`erstNachLauf`).
Tests: `datenstand-nacharbeit.test.mjs`, `musterkunden.test.mjs`.

**Produktdaten-Prüfung (30.11.):** Dritter Schritt derselben Nacharbeit
(`lib/produktdaten-pruefung.mjs`), Stand unter `$TP_PRIVAT_DIR/produktpruefung/status.json`.
Geprüft wird nur aktive echte Ware (ohne Muster, Test, Sonderposten, Service, Gutschein): Preis
fehlt/0, kein Bild, Teppichboden von der Rolle ohne Rollenbreite (ohne Fliesen und Paketware),
doppelte SKU, Variante ohne Lieferant bzw. ohne Artikelnummer und Bezeichnung (ohne Wunschmaß und
`NO_PROCUREMENT`), Option „Breite“ widerspricht der Rollenbreite. Seit 30.12. außerdem: aktiv, aber
ohne Shopseite; Paketware (Klick-/Klebevinyl, Laminat, Parkett, Kork) ohne m² je Paket oder ohne
Stärke/Nutzungsklasse (Parkett ohne Klasse); Farbe ohne Bild, wenn andere Farben eins haben;
Teppichboden und Teppich nach Maß ohne Musterprodukt (auch nicht über die Basis) und ohne Tag
`ohne-muster`. Fehlende Einkaufspreise meldet sie nicht (kein Preisfeld im Lexikon-Export). Jeder
Befund behält sein `seit`; `/api/shopwache/status` liefert ihn als Feld `produktpruefung`. Ein Fehler
der Prüfung steht nur im Protokoll des Dienstes, der Datenstand wird davon nicht rot. Tests: `produktdaten-pruefung.test.mjs`.

## 29. Rundgang 26.10.2026 (Paket P5 Control Center)

**Doppelte Sendungsnummer (#30).** `andereBestellungenMitSendung` (`operations/lib/versand.mjs`) sucht
in `auftragsstatus.json`, ob dieselbe Nummer (ohne Leerzeichen und Bindestriche, gross geschrieben) schon an einer
anderen Bestellung steht. `pruefeSendungFrei` (`scripts/dashboard-api.mjs`) laeuft vor jedem
Schreiben, im Schritt „raus“ und beim Status je Position: Treffer = 409 mit
`doppelteSendung { nummer, bestellungen }`. Erst `versand.trotzDoppelt: true` bucht, mit
Protokolleintrag „Sendungsnummer trotz Doppelung eingetragen“. Der Dialog zeigt die Warnung und
macht den Knopf zu „Trotzdem buchen“ – nur fuer genau diese Nummer. Nachgetragene Versaende
(`versandNachholen`) pruefen nicht erneut. Test: `versand-api.test.mjs`.

**Bestellweg in der Kundenakte (#40).** Im Schritt „Ware beim Lieferanten bestellen“ je offenem
Lieferanten „Bestellmail öffnen (Name)“ (derselbe Dialog wie unter Bestellen), danach
„Ware ist bestellt…“ mit Rueckfrage. Namen ueber `lieferantName(id, quelle)`
(`lib/einkauf-lieferanten.mjs`) aus den privaten Stammdaten; UNGEKLAERT = „Lieferant nicht
zugeordnet“, ohne Namen „Lieferant A“. „Default Title“ wird nicht als Farbe gezeigt.
Test: `zeitleiste-bestellweg.test.mjs`.

**Inhaberzeile (#44).** `ansichten/heute/inhaber-zeile.mjs` (reine Funktionen): Shop-Kontrolle,
Knopf „Weitere Kennzahlen“ (`kz` klappt `kennzahlenBlock` auf), offene Entscheidungen, naechste Frist
offener Aufgaben. Die Frist einer Entscheidung zaehlt nur, bis entschieden ist (`fristGilt`): ab
`bereit` meldet sie nichts mehr, das Issue darf fuer Nacharbeit offen bleiben. Nur Inhaber; dafuer laedt die Shop-Übersicht beim Inhaber zusaetzlich
Kennzahlen und Shop-Kontrolle, fuer alle die Service-Anfragen (Zahl an „Weitere Bereiche“).
Angebote zum Nachfassen stehen darin zweigeteilt: Kunden, die auf unsere Antwort warten (rot), und die uebrigen faelligen;
zusammen die Zahl am Reiter „Angebote“. Mitarbeiter bekommen nur diesen Teil (`angeboteZeile()`), nach derselben Rollenregel
wie die Liste (`darfLexware()`: Inhaber und Mitarbeiter, nicht „lesen“).
Tests: `inhaber-ueberblick.test.mjs`, `shop-start.test.mjs`.

**Entscheidungen (#43).** Zaehler in der Seitenleiste und Liste nutzen `offeneEntscheidungen`
(`lib/model.mjs`). Die Werkbank-Fragen bleiben in „Ideen & Fragen“; das Control Center zeigt nur
den Link (https-Ziel aus `capabilities.dashboards.werkbank`).

**Anmeldung (#58).** `operations/lib/anmeldeschutz.mjs`, genutzt von `scripts/dashboard-auth.mjs`,
`scripts/serve-dashboard.mjs` und `social/scripts/server.mjs`:
- Notzugang-Sitzungen tragen `pw`, einen scrypt-Abdruck des gemeinsamen Passworts. Passt er nach
  einem Neustart nicht mehr (Passwort geaendert oder entfernt), ist die Sitzung weg. Alte Sitzungen
  ohne `pw` uebernehmen beim ersten Start den Abdruck des jetzigen Passworts – das Update meldet
  niemanden ab.
- Sperre nach Fehlversuchen je Geraet: von 127.0.0.1 (tailscale serve) gilt der letzte Eintrag von
  `X-Forwarded-For`, sonst `Tailscale-User-Login`; von jeder anderen Adresse werden die Koepfe
  ignoriert. Am Mac selbst ohne Kopf bleibt es 127.0.0.1.
- `POST /api/sitzungen/abmelden` (nur Inhaber, Schreibliste): beendet jede Control-Center-Sitzung
  ausser der eigenen und schreibt `$TP_PRIVAT_DIR/geraete-abgemeldet.json`. Die Social-Zentrale
  liest den Zeitstempel (je Anfrage ein `stat`) und verwirft alle davor angemeldeten Sitzungen.
  Knopf unter Zugänge › „Angemeldete Geräte“ (`team/liste` liefert `angemeldeteGeraete`).
Tests: `auth.test.mjs`, `social/tests/server.test.mjs`.

## 30. Hausverwaltungen (Inhaber 26.10.2026, Werkbank w-154, #1768)

Eigener Bereich `#/hausverwaltungen` (Menü „Kunden & Einkauf“, Inhaber und Mitarbeiter; Rolle „lesen“
sieht alles, schreibt nichts). Abgrenzung: die **Erstansprache** aus der Firmenliste bleibt unter
„Genossenschaften“ (`#/akquise`, Abschnitt oben, #1447). Hier stehen die Verwaltungen, mit denen wir
arbeiten oder arbeiten wollen – mit festen Ansprechpartnern, ihren Objekten und Angeboten.

- **Daten:** `$TP_PRIVAT_DIR/hausverwaltungen/verwaltungen.json` (`{ schema: 1, verwaltungen: [...] }`,
  Dateirechte 0600), in der nächtlichen Sicherung (`SICHERUNGSPFADE` in `operations/scripts/sicherung.mjs`).
  Je Verwaltung: Name, Ansprechpartner, Telefon, E-Mail, Notiz, Stand (`neu`, `angeschrieben`, `antwort`,
  `termin`, `kunde`, `kein-interesse`), „wieder melden am“, `objekte[]`. Je Objekt: Adresse, Wohnungen,
  Ansprechpartner vor Ort, Notiz, `angebote[]`. Je Angebot: Art (`angebot`/`auftrag`), Lexware-Nummer,
  Auftrag in der Auftrags-App, Datum, Stand (`offen`, `angenommen`, `abgelehnt`, `erledigt`), Notiz.
- **Regeln** (`lib/hausverwaltungen.mjs`, Browser und Server): `wendeHvAenderungAn` prüft nur die
  mitgeschickten Felder und gibt einen neuen Bestand zurück. Doppelte Namen (wie `akquiseId`) werden
  abgelehnt. „angeschrieben“ ohne Datum setzt die Wiedervorlage auf +14 Tage, „kein Interesse“ leert sie.
  Entfernen geht nur von unten nach oben: eine Verwaltung ohne Objekte, ein Objekt ohne Angebote.
- **API:** `GET /api/hausverwaltungen/liste`, `POST /api/hausverwaltungen/speichern`
  (`{ ebene: 'verwaltung'|'objekt'|'angebot', verwaltungId, objektId, id, daten, entfernen }`, Schreibliste,
  Fehler 400 mit Klartext). Kaputtes JSON bricht ab und wird nie überschrieben (`_privatJson`). Jede
  Änderung steht im lokalen Protokoll („Hausverwaltung angelegt“ …).
- **Heute:** fällige Wiedervorlagen als To-do „Hausverwaltungen: N wieder melden“ (Bereich Büro, also in der
  Gesamtübersicht `#/heute?sicht=inhaber` wie das To-do der Genossenschaften, nicht auf der Shop-Übersicht);
  bei genau einer Verwaltung führt der Knopf direkt zu ihr (`?hv=<id>`).
- **Grenzen:** Lexware und Auftrags-App sind nur Felder, es wird nichts abgefragt oder verbunden, keine
  Mail versendet. Die Wiedervorlage gilt der Ansprache der Verwaltung, nicht dem einzelnen Vorgang –
  Vorgänge und ihre Wiedervorlagen bleiben in der Auftrags-App (Abschnitt 20).
- Tests: `tests/hausverwaltungen.test.mjs` (Regeln, API, Rollen, Ansicht).

Aufkleber aendern (2026-11-02): `produktEntwurf()` in `lib/freie-etiketten.mjs` macht aus einem Produktetikett aenderbaren Text; `e.schriften` traegt die Schrift je Zeile, `e.url` den QR-Code. Nichts davon wird gespeichert.

## 31. Eingeworfen: Klick, Frist, Buchung (05.11.2026, #1937) – abgelöst am 06.11.2026

Die Prüfung vom 05.11. fand viele Musterbestellungen ohne Versandeintrag. Darauf folgte der Klick
„Eingeworfen“ unter „Gepackt“, gebucht vom Zeitgeber des Dienstes erst nach 5 Minuten Frist mit „Rückgängig“.
Im Alltag drückte ihn niemand: am 06.11. lagen etliche Bestellungen gepackt und nie gebucht, kein
Kunde hatte eine Versandmail. Klick, Frist, Zeitgeber (`einwurfBuchen`, `TP_EINWURF_TEST_SEKUNDEN`) und die
Gruppen „Wird eingetragen“, „Heute gepackt“, „Altfälle“ sind entfernt; was heute gilt, steht in Abschnitt 32.

**Kampagnenkennung.** Links der Muster-Nachfrage tragen `utm_source=muster-nachfass`, `utm_medium=email`,
`utm_campaign=muster-nachfass`, `utm_content=erste|erinnerung` (`nachfassLink`, `fuelleText({ nachfass })`), in
Versandlauf, „Jetzt senden“ und mailto-Vorschlag. Keine Kunden- oder Bestellkennung. Andere Mails aus
`fuelleText` (Muster nicht verfügbar, Rückfrage) bleiben ohne. Lesen: GA4 unter Kampagne `muster-nachfass`;
je Bestellung `customerJourneySummary` der Admin-API, das der Bestellexport noch nicht holt.

Tests: `tests/muster-nachfassen.test.mjs`.

## 32. Gepackt = verschickt (06.11.2026)

Entscheidung des Muster-Verantwortlichen am 06.11.2026: „wenn muster alle da sind und markiert wurden immer
als verschickt markieren und kunden bescheid geben“, auf Rückfrage „sofort beim Packen“. Damit gilt die Regel
aus Abschnitt 31 („gepackt wird nie von selbst zu raus“) nicht mehr.

**Ablauf.** „Umschlag gepackt – verschicken…“ (Schritt 3), „Alle n da – gepackt, verschicken…“ (Schritt 2 bzw.
unter „Mehr“) und „Restumfang geprüft – gepackt, verschicken…“ öffnen zuerst eine Rückfrage in der Karte
(`versandFrageHtml`, kein `window.confirm`: der häufigste Klick des Tages, auch am Handy). Sie nennt, was
passiert („An Kunden raus“, Shopify, Versandmail, kein Zurücknehmen), bei „Alle da“ die Zahl der Muster und
den Hinweis, wenn laut Bestellstand eines nicht angekommen ist, bei Teilerstattung den Restumfang. Die beiden
Browser-Dialoge, die das vorher fragten, sind weg. Esc oder „Abbrechen“ schreibt nichts. Der Ja-Knopf trägt
`id="mpVersandJa"` und `data-focus-erhalten`, damit ein Neuzeichnen den Fokus nicht verliert.

**Server.** `POST kunden/muster-packen` mit `gepackt: true` geht an `kundenMusterGepacktVerschicken` und
verlangt `verschicken: true` (eine noch offene alte Seite bekommt 409 „Seite ist veraltet“, ebenso die alten
Aktionen `eingeworfen` und `eingeworfen-zurueck`). Reihenfolge, ganz oder gar nicht:
1. `gepacktPruefen`: jedes Muster abgehakt (oder `alleEingelegt` mit genau den gezeigten offenen), keine
   offenen Angaben, keine Klärung, kein Direktversand. Sonst 409 „Nicht gepackt, nichts verschickt …“.
2. `rausPlan` für jede Bestellung des Umschlags (Musterautomatik, Fehlmenge). Sonst 409 „Nicht gepackt,
   nichts verschickt, keine Mail – #…“. Bis hier ist nichts geschrieben, auch kein Haken.
3. `kundenMusterPackenSetzen` (Haken, Gepackt-Vermerk, Wareneingang „bestellt“ → „geliefert“, Abschnitt
   „Eingelegt und gepackt bestätigen den Wareneingang“), dann `kundenMusterVerschicken`: Schritt „raus“ je
   Bestellung, Lagerabgang, Shopify mit Versandmail. Ausnahmen unverändert: persönlich vorbeigebrachte Muster
   ohne Mail (die Rückfrage sagt das, Feld `persoenlich` je Muster), Ware einer Mischbestellung bleibt
   unberührt, gesperrte Muster über „Ohne dieses Muster weiter packen“. Bis zur ersten Shopify-Antwort läuft
   alles ohne `await`.

Bleibt „gepackt, nicht verschickt“ doch einmal stehen (lokaler Schritt gescheitert), steht der Umschlag
unter „Gepackt“ und ein roter Hinweis oben.

**Ist nicht jedes Muster abgehakt, bucht „Gepackt“ nichts: 409, kein Gepackt ohne Buchung.** Ein Gepackt-
Vermerk ohne Buchung wäre genau der unsichtbare Zustand, aus dem die 18 Altfälle entstanden.

**Versandhinweise** (`versandProbleme` in `muster-packen.json`, `versandProblemMerken`): Was beim Verschicken
nicht `gebucht`/`bereits` ist (Shopify nicht erreicht, unklar, lokal nicht eingetragen), steht als roter
Hinweis oben in der Packstation, für alle Geräte, bis „Verstanden“ (`aktion: 'versand-verstanden'`) oder bis
derselbe Umschlag sauber verschickt wird. Die frühere Ablage `eingeworfen` wird beim Lesen übernommen: ein
Vermerk mit Problem bleibt, einer ohne Problem wurde nie gebucht und erscheint als „Als eingeworfen vermerkt,
aber nie eingetragen“. Beim nächsten Schreiben verschwindet der alte Schlüssel.

**Sammelleiste „Fertig eingelegt“ (09.12.2026, #2876).** Bisher brauchte jeder Umschlag drei Handgriffe am
Gerät (Haken, Druck, „verschickt“). In „Alle offenen“ und „Packbereit“ steht jetzt über der Liste, was fertig
eingelegt ist (`fertigEingelegt`: jedes Muster abgehakt, nichts zu klären, keine Teilerstattung, kein gesperrtes
Muster, kein Direktversand), je Umschlag mit Kästchen (Standard: gewählt) und der Marke. „Adressaufkleber
drucken (n)“ druckt die Adressen der Auswahl in einem Durchgang (`nurOffen`, Muster sind schon beklebt) und
vermerkt „vorbereitet“. „Diese n Umschläge sind verschickt…“ stellt **eine** Rückfrage mit allen Namen; erst das
Ja bucht. Haken und Druck beweisen keinen Versand, deshalb bleibt die Bestätigung ein bewusster Klick (mit Codex
und Gemini abgestimmt). Gebucht wird nacheinander je Umschlag über denselben Aufruf wie der Einzelknopf
(`gepackt: true, verschicken: true`) – kein neuer Endpunkt, Prüfungen, Shopify-Versand und Versandmail je
Bestellung unverändert. Eine sichere Ablehnung (4xx, „Nicht …“) betrifft nur diesen Umschlag; bei unklarem
Ergebnis (Netz, 5xx) hält der Lauf an und nennt, was zu prüfen ist. Einzelknöpfe, Teilversand, Restumfang,
Packstation-Postnummer und Restposten-Regeln bleiben, wie sie sind. Rolle „lesen“ sieht die Leiste nicht.

**Reiter „Gepackt“** (`gepacktNichtVerschickt`): nur Umschläge, die gepackt und nie eingetragen wurden, älteste
Bestellung zuerst, keine Sammelaktion. Je Umschlag im Kopf „Verschickt – Kunde informieren…“ (dieselbe
Rückfrage, dann `aktion: 'verschickt'`) und, wenn vor heute gepackt (`frueherGepackt`, Berliner Tag), „War schon
früher raus…“ (Versanddialog ohne Mail, nur die Muster des Umschlags). „Heute“ zeigt die Zahl nur, wenn sie
nicht 0 ist („n Umschläge gepackt, nicht verschickt“, Bernstein).

Tests: `tests/packstation-gepackt-verschickt.test.mjs`, `tests/packstation-versandmail.test.mjs` (Altfall-Weg),
`tests/dashboard-abschlusskorrekturen.test.mjs` (Klicks), `tests/packstation-arbeitslisten.test.mjs` (Ansicht).

## 33. Ampel: rot, gelb, ruhig (06.11.2026, #1969)

Freigabe Inhaber 06.11.: **Rot** heißt, etwas hält einen Auftrag oder einen Kunden auf. **Gelb** heißt, es ist
etwas zu tun, aber nichts steht still. Alles andere bleibt ruhig, ohne grüne Fläche. Farbe steht nie allein:
immer Zeichen und Wort (`× Blockiert`, `! Nachhaken · 9 Tage beim Lieferanten`, `✓ … ohne Befund`).

**Ein Ort für die Regeln.** `lib/ampel.mjs` (ohne DOM, auch auf dem Server): `WARTESCHWELLEN`
(`nachhakenTage: 7`, `problemTage: 14`), `warteAmpel()`, `bestellbarkeit()`, `musterlagerAmpel()`,
`dringendereAmpel()`. `operations/lib/lieferanten.mjs` (`WARTE_NACHHAKEN_TAGE`/`WARTE_PROBLEM_TAGE`),
`lib/todos.mjs` (`SCHWELLEN`) und `lib/einkauf-lieferanten.mjs` (`SCHWELLEN_STANDARD`) übernehmen die
Schwelle von dort; `operations/tests/lieferanten.test.mjs` schlägt an, wenn irgendwo wieder eine Zahl steht.
Darstellung: `bausteine/ampel.mjs` (`ampelRand()` für den linken Rand wie `.order-row.rot/.gelb`,
`ampelPlakette()`), Styles in `app.css`, Abschnitt „Ampel“, nur mit den Tokens ok/warn/crit.

**Wartestand (Einkauf Je Lieferant, Je Auftrag, Tabelle „Bestellungen“, Heute).** Kalendertage seit
`bestelltAm` (Berlin, `lib/kalendertage.mjs`). Gelb ab 7, rot ab 14; rot sofort, wenn der bestätigte
Liefertermin vorbei ist, eine zu bestellende Position blockiert ist (Artikelnummer fehlt, Menge ungeklärt)
oder ein bestelltes Muster gesperrt ist. Gesperrte Muster sind kein Verzug: Je Lieferant führt sie im
Abschnitt „Muster nicht lieferbar“, Je Auftrag zeigt den Hinweis mit Weg in die Packstation. Die Sperre
kommt als `gesperrteMuster` (Position-IDs) aus `/api/einkauf/bestellungen` (`operations/lib/mustersperre.mjs`).
Warum Kalendertage: Der Inhaber zählt Wartezeiten in Kalendertagen (Fristen der To-dos, Notiz 28.10.), und
14 Kalendertage sind in einer normalen Woche genau die bisherigen 10 Werktage. Werktage hätten „rot“ auf
drei Kalenderwochen geschoben und Feiertage gebraucht, die niemand pflegt.

**Jede Tageszahl nennt ihren Bezug (seit 06.11.2026, #1996).** `warteAmpel()` liefert `bezug`: `'lieferant'`
(Status bestellt, gezählt ab `bestelltAm`) oder `'hier'` (Status geliefert, ab `geliefertAm`). `warteWort()`
schreibt „Überfällig · 17 Tage beim Lieferanten“, „Nachhaken · 9 Tage beim Lieferanten“ und für Ware bei uns
„Liegt seit 8 Tagen hier“ – nie „Nachhaken“, denn dann sind wir dran, nicht der Lieferant. Stufe, Zeichen
und Schwellen bleiben gleich. `tageMitBezug(tage, bezug)` ist die eine Formulierung; auf „Heute“ reicht
`alterText(tage, t.alterBezug)` sie an die Alters-Marke durch (Nachfragen beim Lieferanten: `lieferant`,
Rausgeben und Von uns abschicken: `hier`, „Zuerst klären“ und „Muster nicht lieferbar“: `kunde` = „Kunde wartet
17 Tage“, gezählt ab der Kundenbestellung). Eine Zahl je Zeile: Der Titel „Beim Lieferanten nachfragen“ und
der Text von „rausgeben“ wiederholen die Tage nicht mehr. In der Packstation steht unter einer Plakette mit
Tagen (`ueberfaellig`, `nachhaken`, `haengt`) nur „Kunde bestellt 19.10.“ statt „wartet seit 18 Tagen“.
To-dos ohne `alterBezug` zeigen weiter nur „n Tage“.

**Lexikon: Bestellbarkeit je Produkt** (`bestellbarkeit()`, Server `lexikonAmpeln()` in
`scripts/dashboard-api.mjs`, je Lexikon-Stand einmal gerechnet). Rot: einer Bestellvariante fehlt
`einkauf.lieferant`, Artikelnummer (oder Produktname beim Lieferanten) oder Bestelleinheit, oder keine
Variante ist verfügbar. Gelb: einzelne Farben/Varianten nicht lieferbar, oder kein Raumbild – nur wenn die
Bildrechte-Liste Bilder mit Typ führt, aber keines vom Typ `raum` (`raumbildJeProdukt()` in
`operations/lib/bildrechte.mjs`); nicht erfasst heißt unbekannt, nicht gelb. Nachtragsangaben wie
`link.status = nur_artikelnummer` bleiben ruhig. Ohne Ampel: Muster-, Test- und Serviceprodukte,
Geschenkgutschein, eigene Restware (Tag `sonderposten`); Wunschmaß- und Original-Varianten zählen nicht als
Bestellvariante. `GET /api/lexikon?ampel=rot|gelb` filtert, `ampel: {rot, gelb, ruhig, filter}` steht in
jeder Antwort, `items[].ampel` und `/api/lexikon/produkt` tragen `{stufe, wort, text}`. Oberfläche: Kopfzeile
„Bestellbarkeit: × Nur rot (n) · ! Nur gelb (n) · ✓ n ohne Befund“ (Parameter `lampel`, setzt die Seite zurück),
Karte mit linkem Rand und Plakette, Grund als kurzer Text, dasselbe oben auf der Produktseite.

**Musterlager** (`musterlagerAmpel()`, `ansichten/einkauf/musterlager.mjs`): als leer gemeldet oder
aufgebraucht rot, knapp gelb (Zuschnitt: reicht noch für höchstens 5 Muster; Einzelmuster: alles Übrige ist
reserviert), sonst ruhig. Einzelmuster werden bewusst nicht ab 5 Stück gelb: es werden keine Bestände
nachgekauft (Inhaber 15.10.), und fast jedes Einzelmuster liegt in kleiner Zahl im Regal.

**Packstation** (Runde 2, 06.11.): `packMusterAmpel()` je Muster, `packUmschlagAmpel()` je Umschlag,
`packRotZaehlung()` für die Reiter, gerechnet in `musterPackliste()` mit `jetzt` des Servers (`muster[].ampel`,
`kunden[].ampel` in `GET /api/kunden/muster-packen`). Je Muster: abgehakt, angekommen, aus dem Musterlager ruhig;
beim Lieferanten bestellt mit `warteAmpel()` (7/14 Tage, Liefertermin aus `beschaffung.liefertermin`); gesperrt
(„Kommt nicht“, geht vor fehlender Zuordnung, weil dann der Kunde informiert werden muss) und Zuordnung fehlt rot;
noch nicht bestellt gelb. Rot wird es, wenn die Musterautomatik es länger als `MUSTER_KLAER_WERKTAGE` festhält
(`automatikHaengtWerktage()` in `lib/todos.mjs`, dieselbe Regel wie das rote To-do „n Muster hängen“; der Server
reicht dafür den Klärfall samt `seit` herein, `automatikFallVon`), sonst ab `FRISTEN.bestellen[1]` (7) Tagen seit der
Kundenbestellung (`offenTage`, `tageSeit()`), genau wie das rote To-do „Muster bei … bestellen“ auf Heute. So wird
ein nie bestelltes Muster auch rot, wenn die Musterautomatik pausiert oder ausfällt (Review #1975). Je Umschlag die
dringendste Stufe, dazu rot: gepackt und nie eingetragen (Reiter „Gepackt“), roter Versandhinweis mit diesem
Packschlüssel (`versandProbleme`), Lieferadresse unvollständig; alles unter „Zu klären“ mindestens gelb („Fehlt noch“,
„Direktversand prüfen“, „Restumfang prüfen“, sonst „Zu klären“). Die Reiter Packbereit, Zu klären, Wartet auf Ware und
Gepackt nennen die roten Umschläge („× 2 überfällig“, „× 4 blockiert“; sind alle rot, nur das Wort); „Alle offenen“
nicht, die Summe stünde sonst zweimal da. In jeder Gruppe stehen rote Umschläge oben, dann angefangene. Weggefallen:
`WARTET_AB_TAGEN = 2` (Bernstein-Datumszeile ab 2 Tagen Kundenwartezeit, #1572, ohne Vorgabe des Inhabers; färbte am
06.11. 16 von 18 Umschlägen), der Bernstein-Rahmen von „Zu klären“ und der Bernstein-Balken angefangener Umschläge.

Tests: `tests/ampel.test.mjs`, `tests/auftrags-ablauf.test.mjs`, `tests/todos.test.mjs`,
`tests/api.test.mjs` (Lexikon-Filter), `operations/tests/bildrechte.test.mjs`, `operations/tests/lieferanten.test.mjs`,
Packstation: `tests/muster-packen.test.mjs`, `tests/packstation-arbeitslisten.test.mjs`, `tests/packstation-gepackt-verschickt.test.mjs`.

### Bestell-Ampel in Kunden › Bestellungen (04.12.2026, #2616)

Benutzer 04.12.: Die Bestellliste zeigt je Bestellung **eine** Ampel. Punkt vorn, daneben immer der Grund als
Plakette und der nächste Handgriff („Lieferanten anrufen · heute“). Ruhig bleibt ohne Farbe (leerer Ring), kein Grün.

**Regel:** `bestellAmpel(zeile, opt)` in `lib/shop-bestellarbeit.mjs`, Rangfolge `BESTELL_GRUENDE` und
`dringendsterGrund()` in `lib/ampel.mjs`. Die dringendste offene Position bestimmt die Farbe.

| Stufe | Gründe (`grund`) |
|---|---|
| rot | `storno` offenes Storno vom Lieferanten (Belegabgleich) · `termin` bestätigter Liefertermin vorbei · `blockiert` Einkauf ungeklärt · `gesperrt` Muster kommt nicht · `rueckruf` · `ueberfaellig` ab 14 Tagen beim Lieferanten · `liegt` Ware vollständig bei uns und seit 7 Tagen nicht raus |
| gelb | `bestellen` bezahlt, nicht bestellt (reine Musterbestellung erst nach 3 Tagen, vorher bestellt die Automatik) · `mass` · `eingetroffen` · `selbst` · `muster_da` · `nachhaken` 7–13 Tage · `haken` · `zahlung` seit 7 Tagen offen · `kontrolle` · Zusatzgründe |
| ruhig | bestellt und im Zeitrahmen, unbezahlt unter Frist, frisch abgehakt, abgeschlossen |

**Storno vom Lieferanten** bleibt rot, bis jemand „Storno erledigt“ drückt, auch an abgehakten und versendeten Bestellungen; so lange
stehen sie in der offenen Liste (`istErledigt()`). „Heute“ zählt dieselben Bestellungen (`lib/kundenanliegen.mjs`);
Menüzahl, Kachel „Bestellungen bearbeiten“ und der Block „Warenbestellungen“ zählen Ware mit offenem Storno ebenfalls mit
(`shopBestellarbeit(…, { stornos })`, sobald die Belege gelesen sind; `ensureKundenBestellungen()` lädt sie mit). Der Block zeigt bei offenem Storno und bei „AB weicht ab“
Plakette und Handgriff derselben Ampel wie die Liste (`belegWarnung()`); die Zeile gilt dann nicht als wartend. Der Knopf nutzt den
vorhandenen Weg `/api/einkauf/belege`, Aktion `erledigt` je Bestellung; die Rolle „lesen“ sieht nur die Mail. Der Klick steht als `storno-erledigt` im
Audit-Protokoll und damit in der Feierabend-Übergabe. Danach darf der Belegdienst
an der Bestellung wieder vermerken. Storno-Mails ohne bestätigte Bestellung (`stornosOhneBestellung()`, ohne Altersgrenze, nicht „Kein
Shop-Auftrag“) stehen über der Liste im Abschnitt „Storno ohne Bestellung“ und zählen auf „Heute“ mit; abgehakt wird der ganze Beleg.

Kein falsches Rot: Fehlt nur die Bestellmenge und die Maßprüfung ist offen, ist es gelb („Maß prüfen“). Ein
Kundentermin heute oder später (`zeile.kundentermin`, ISO-Datum; liefert das Modul Terminkarte) hält
eingetroffene Ware ruhig; ist der Kunde informiert (`verlauf`), zählen die 7 Tage ab der Information. Eine
Teillieferung wartet auf den Rest. Unbezahlte Bestellungen werden nie „zu bestellen“. Im Artfilter „Waren“
(`art: 'ware'`) zählen nur Warenpositionen.

**Von Hand abgehakt.** Ein Haken ohne Versandbuchung blendet 7 Tage aus (`hakenOhneVersandTage()`,
`hakenUeberfaellig()`), danach steht die Bestellung gelb wieder in der offenen Liste („Abgehakt, Versand nicht
gebucht“). Der alte Lieferantenstand dahinter färbt sie dann nicht rot.

**Zwei Abschnitte** im Filter „Offen“: „Wir sind dran“ (rot, gelb) mit vollen Zeilen, darunter „Wartet auf
Lieferant“ (ruhig) als Einzeiler, die sich aufklappen lassen. „Dringendes zuerst“ ist die Voreinstellung
(`sortiereNachAmpel()` in `lib/kunden-bestellgruppen.mjs`: rot, gelb, ruhig, je die älteste zuerst); „Neueste
zuerst“ steht als `bsort=datum` in der Adresse.

**Lieferzeit je Lieferant.** `warteAmpel(…, { lieferzeitWerktage })` rechnet mit `schwellenFuerLieferzeit()`:
gelb, sobald die übliche Lieferzeit abgelaufen ist (Werktage × 7/5, aufgerundet), rot eine Woche später; 5
Werktage ergeben die bisherigen 7/14. Leere Stammdaten ändern nichts. Die Bestellliste reicht die Angabe über
`lieferzeitFuer` durch (`zeilenAblauf()`, `einordnung()`, `verzugAmpel()`). Einkauf „Je Lieferant“/„Je Auftrag“,
Heute und die Packstation rechnen weiter mit 7/14, bis sie dieselbe Angabe durchreichen. Die Umrechnung ist
vorläufig und nicht vom Inhaber bestätigt. Der nächste Schritt je Auftrag (`zeitleiste()` in
`operations/lib/auftragsverlauf.mjs`, „Kunden › Zu tun“ und Kundenakte) bekommt dieselbe Angabe vom Server
(`lieferzeitFuer` aus den Stammdaten): Stufe, „fällig seit“ und der Satz „Üblich ist weniger als … Tage“ kommen
aus derselben Ampel wie die Liste (#3650). Muster bleiben bei 7/14.

**Warnzeile.** Über der Liste steht „Stand nicht aktuell“, wenn die Bestelldaten älter als ihre Grenze sind
(`lib/datenstand.mjs`, 30 Minuten) oder der Postfach-/Beleglauf überfällig oder unvollständig ist (`laufStand()`
in `ansichten/einkauf/belege.mjs`, werktags 4 Stunden). So sieht „keine Warnung“ nicht wie „alles gut“ aus.
Stornos und Postfachstand fragt die Ansicht mit `darfAnsicht('einkauf')` ab. Das sperrt derzeit niemanden: `einkauf` steht nicht in
`ANSICHT_ROLLEN` (`kern/router.mjs`), jede Rolle sieht sie, „lesen“ ohne Knöpfe.

**Einhängepunkt für andere Module: `lib/bestell-zusatzgruende.mjs`.** Wer einen Grund ergänzt, trägt ihn in
`ZUSATZGRUENDE` ein und fasst weder Regel noch Ansicht an:

```js
{ id: 'termin_offen', stufe: 'gelb', wort: 'Termin offen', handgriff: 'Liefertag mit Kunde ausmachen',
  wann: 'heute',                                   // optional
  trifft: (zeile, { jetzt }) => zeile.terminOffen === true,   // false | true | { wort?, handgriff?, wann?, tage?, stufe?, titel? }
  knopf: zeile => ({ text: 'Termin eintragen', href: '#/…' }), // optional; ohne href ruft der Klick `klick`
  klick: async (zeile, { neuLaden, toast }) => { … } }         // optional, nur im Browser
```

`zeile` ist eine Zeile aus `/api/kunden/bestellungen`. Fehlt das Feld (Modul noch nicht gemergt), liefert `trifft`
false und es passiert nichts; ein werfender Eintrag wird übersprungen. Vorbelegt sind `termin_offen`
(`zeile.terminOffen`) und `vermutlich_versendet` (`zeile.vermutlichVersendet`), je `true` oder ein Objekt mit
eigenem Wort. Zusatzgründe stehen bei gleicher Stufe hinter den festen. Tests, die die Ansicht ohne Importe in
einem vm-Kontext laden, spreizen `bestellAmpelKontext` aus `tests/_bestellansicht-kontext.mjs`.

Tests: `tests/bestell-ampel.test.mjs`, `tests/bestellungen-arbeitsfilter.test.mjs`.

## Lieferantenstand je Position (seit 06.11.2026)

Kein zweiter Status: der Auftragsfluss bleibt `null → bestellt → geliefert → raus → erledigt`
(`operations/lib/auftragsstatus.mjs`). Der Lieferantenstand sind Vermerke im vorhandenen
Unterobjekt `beschaffung` derselben Position, geschrieben von `setzeLieferantenstand()`
(`operations/lib/beschaffung.mjs`) über `POST /api/einkauf/auftragsstatus` mit
`aktion: 'lieferantenstand'` und `schritt`:

| Schritt | Wann | Felder |
|---|---|---|
| `anfrage` / `anfrageZurueck` | nur ohne Stand | `beschaffung.anfrage = { am (Tag), lieferant, notiz, erfasstAm, erfasstVon }` |
| `bestelldaten` | nur „bestellt“ | korrigiert `bestelltAm` (tatsächlicher Versand der Bestellung) und `lieferantBestellnummer`; `beschaffung.bestellung = { lieferwegOffen, notiz }` |
| `ab` / `abZurueck` | „bestellt“ oder „geliefert“ | `beschaffung.ab = { nummer, preis, belegId, link (nur https), pruefung: {menge, masse, lieferweg, zuschlaege: ok|abweichung}, abweichung, geprueftAm, geprueftVon }`, dazu `beschaffung.liefertermin` (Pflicht) |

Abgeleitet wird der Stand in `lieferantenStand()` (`docs/ai-dashboard/lib/beschaffung.mjs`):
Offen · Lieferant angefragt · Bestellt (AB fehlt, nach 2 Werktagen „nachfassen“) · AB bestätigt
(Abweichungen gelb, Termin überschritten rot) · danach die bisherigen Schritte. Ein Liefertermin
ohne AB-Vermerk (Altbestand) gilt als bestätigt und mahnt nicht. Muster, Eigenleistung
(Kettelservice) und Lagerware haben keinen Lieferantenstand; der Server lehnt sie mit 409 ab.
„Zurück auf offen“ verschiebt AB, Bestelldaten und den AB-Liefertermin in den Verlauf, die Anfrage
bleibt. Jeder Schritt steht im Verlauf der Position und im Auftragsverlauf (`merke`).

## 34. Ansicht Laden (#/laden, seit 2026-11-10, #2090)

Abgespeckte Vollbild-Ansicht für den Ladenrechner: zwei Spalten, links **Mails**, rechts **Zu tun**. Je Spalte
oben, was noch niemand übernommen hat (rot zuerst, dann das Älteste), darunter eingeklappt „Jemand kümmert sich
(n)“. Ganz oben höchstens eine rote Zeile „Liegt zu lange: …“ (offene, nicht übernommene Einträge in der roten
Stufe). Für alle Rollen offen, kein Menüpunkt; die Rolle „lesen“ sieht die Zeilen, aber keine Knöpfe.

**Kiosk.** Der Laden öffnet `http://<Dashboard-Adresse>/#/laden` im Vollbild des Browsers. Solange die Route offen
ist, trägt `body` die Klasse `nur-laden` (`stile/laden.css`): Seitenleiste, Tab-Leiste, Kopfzeile und Datenstand
sind weg; beim Verlassen kommt alles zurück. Die Ansicht holt ihre Daten alle 3 Minuten neu, solange sie offen ist
(nicht, solange jemand einen Namen wählt oder eine Aufgabe tippt). Der Rückweg ist die Adresse `#/heute`.

**Zuständigkeit ohne Login je Person.** „Übernehmen“ fragt „Wer?“ und zeigt je Name einen Knopf; das Ergebnis steht
als Plakette „<Name> kümmert sich · seit …“ mit „Zurückgeben“ an der Zeile. Wer schneller war, bleibt stehen (kein
stilles Überschreiben).

**Dateien im Privatordner** (nie im Repository; Logik `operations/lib/laden.mjs`):

| Datei | Inhalt |
|---|---|
| `laden-personen.json` | `["Name 1", "Name 2", …]`, von Hand gepflegt, nur gelesen. Fehlt sie, zeigt die Ansicht einen Hinweis, und „Übernehmen“ ist aus. Der Server prüft `wer` gegen diese Liste. |
| `laden-zustaendig.json` | `{ "<schluessel>": { wer, seit } }`; Schlüssel `rueckruf:<id>`, `fall:<id>`, `aufgabe:<id>`, später `mail:<id>` |
| `laden-aufgaben.json` | von Hand angelegte Aufgaben: `id`, `art`, `text`, `erstelltAm`, `erledigtAm` (Erledigte erscheinen nicht mehr) |

Wie bei den anderen Ablagen gilt nur eine **fehlende** Datei als leer; beschädigtes JSON wirft (Test
`operations/tests/laden.test.mjs`).

**Was in „Zu tun“ steht** (nichts doppelt gebaut, Alter und Farbe aus `lib/todos.mjs`):

- **Rückrufe**: offen oder nicht erreicht, Wiedervorlage fällig (`/api/kunden/rueckrufe`, Fristen `FRISTEN.rueckruf`).
  Abgeschlossen wird ein Rückruf nur unter Kunden › Rückrufe (mit Notiz); seit 23.12.2026 führt der Knopf „Öffnen“
  der Zeile dorthin (`?tab=rueckrufe&auftrag=…&von=laden`, Rückweg „Zurück zum Laden“), auch für die Rolle „lesen“.
  Vorher gab es aus der menülosen Laden-Ansicht keinen Weg dorthin.
- **Kunde antwortet nicht**: Bestellungen, bei denen laut Zeitleiste der Kunde dran ist (`naechsterSchritt` mit
  `art: 'wartet'`, `wer: 'kunde'`), erst ab 14 Tagen Wartezeit (`FRISTEN.kunde_antwortet`: 14 gelb, 21 rot); früher stünden alle Musterkunden dort, die sich die Muster noch ansehen.
- **Eigene Aufgaben** über „Aufgabe dazu“: Art (Rolle schneiden · Rechnung kontrollieren · Angebot kontrollieren ·
  Sonstiges) und ein kurzer Text (höchstens 200 Zeichen). Gelb nach 1, rot nach 2 Tagen (`FRISTEN.laden_aufgabe`).
  „Erledigt“ steht seit 23.12.2026 auch ohne vorheriges „Übernehmen“ in der Zeile (ein Klick statt drei).

**API** (`scripts/dashboard-api.mjs`): `GET /api/laden/uebersicht` (Personen, Mails, To-dos mit Zuständigkeit) und
`POST /api/laden/zustaendig`, `/api/laden/aufgabe`, `/api/laden/aufgabe-erledigt` (write-Liste, Rolle „lesen“: 403;
Eingaben serverseitig geprüft). Mails und To-dos teilen sich einen Zeilen-Renderer (`ansichten/laden.mjs`).

**Ware unterwegs (seit 2026-11-11).** Lieferantenrechnungen gehen nie ans Laden-Postfach, eine Rechnung heißt bei
vielen Lieferanten aber „Ware wurde verladen“ (Inhaber 11.11.2026). Unter den Spalten steht deshalb je Rechnung der
letzten 7 Tage eine Zeile „<Lieferant>: Rechnung vom <Datum> da, Ware vermutlich verladen“, mit Bestellnummer oder
Kommission aus dem Betreff, wenn vorhanden. Kein eigener Postfachabruf: Quelle ist die Lieferbeleg-Ablage des
stündlichen Laufs (`lieferbelege/belege.json`, Art `rechnung`). Es zählen nur Absender, die die privaten Stammdaten
(`lieferanten/stammdaten.json`, `postfachDomains`) oder eine Entscheidung im Reiter „Belege“ einem Lieferanten
zuordnen – Dienstleister stehen dort nicht. Gutschriften, Mahnungen und Stornos zählen nicht. Nie Betrag, Anhang
oder Mailtext. Ohne Stammdaten ein Hinweis, ohne Zeilen fällt der Abschnitt weg. „Gesehen“ blendet eine Zeile aus
(`POST /api/laden/telefonisch` mit Schlüssel `ware:<id>`, dieselbe Ablage wie „Telefonisch erledigt“). Es wird
nichts versendet. Logik: `wareUnterwegs()` in `docs/ai-dashboard/lib/laden.mjs`.

**Ware angekommen (seit 2026-11-12).** Digitale Lieferscheine von Lieferant A nennen den Lieferort nur im PDF, und der
Gmail-Konnektor des Claude-Laufs liefert keine Anhänge. Deshalb holt `belege -- uebernehmen` (bzw. `belege -- lieferorte`)
die PDFs offener Lieferscheine der letzten 7 Tage nur lesend per IMAP, `lieferortAusText` (`operations/lib/lieferbelege.mjs`)
liest den Anschriftblock und legt am Beleg nur `lieferort.ort` ab (`laden`, `kettler`, `kunde`, `abholung`, `unklar`; `null` =
anderes Format). `wareAngekommen` (`lib/laden.mjs`) macht daraus die Zeilen im Abschnitt „Ware unterwegs“; `laden` und
`null` erscheinen nie. Unklares wird als „Lieferschein unklar“ gezeigt, nie geraten.

**Mails (seit 2026-11-11): nur lesender IMAP-Abruf.** Das Laden-Postfach ist ein gewöhnliches IMAP-Postfach bei
einem Hoster (kein Gmail); das Hauptpostfach leitet per Filter dorthin weiter. Zwei weitere Dateien im Privatordner
(Logik `operations/lib/laden-mails.mjs`):

| Datei | Inhalt |
|---|---|
| `laden-postfach.json` | `{ host, port (Standard 993), benutzer, passwort }`, von Hand angelegt, `chmod 600`. Fehlt sie: „nicht eingerichtet“. Für andere lesbar oder beschädigt: keine Abfrage, die Ansicht zeigt eine Zeile über der Mail-Spalte. |
| `laden-mails.json` | Zwischenspeicher `{ abgerufenAm, eintraege, fehler }`, nie mit Passwort; bei einem Fehler bleiben die bisherigen Einträge stehen |

Der Abruf sendet ausschließlich `LOGIN`, `EXAMINE INBOX` (der Server muss `[READ-ONLY]` melden, sonst Abbruch),
`UID SEARCH SINCE <14 Tage> UNANSWERED UNDELETED`, `UID FETCH … BODY.PEEK[HEADER.FIELDS (FROM SUBJECT MESSAGE-ID)]`
für die neuesten 50 und `LOGOUT` – kein `STORE`, `COPY`, `EXPUNGE`, `APPEND`; die Mails bleiben ungelesen. Schlüssel
`mail:<16 Hex aus sha1(Message-ID)>`, Betreff und Absender werden dekodiert (RFC 2047), Betreff auf 140 Zeichen gekürzt.

`ladenMails(dir)` bleibt synchron: es liefert den Zwischenspeicher und stößt, wenn er älter als 5 Minuten ist (oder
fehlt) und kein Abruf läuft, genau einen Abruf im Hintergrund an (Wächter im Modul, Fehler werfen nie). Die Ansicht
holt nach 8 Sekunden noch einmal, solange `mails.laeuft` gesetzt ist, sonst alle 3 Minuten wie bisher. Frist:
`FRISTEN.laden_mail` (1 gelb, 2 rot).

**Schon aus dem Hauptpostfach beantwortet.** Antwortet der Laden aus dem Gmail-Hauptpostfach, sieht das Laden-Postfach
das nicht. Ist der Gmail-Zugang (`nachfassen/postfach.json`) vorhanden, sucht der Abruf in einer nur lesenden Sitzung
(`mitNurLesen`) in „Gesendet“ nach Mails an die Absender und setzt `beantwortetAm`. Solche Einträge zeigen den ruhigen
Hinweis „Schon aus dem Hauptpostfach beantwortet“ und zählen nie als „liegt zu lange“. Scheitert dieser Teil, bleibt
der Abruf gültig (ohne Markierung). Die Absenderadresse verlässt den Server nicht (`ladenMailZeilen`).

**Ladenpost Stufe 3 (23.12.2026): Übergeben, Wieder melden, Übersicht, nichts Getipptes geht verloren.**
- Vorgang (`ladenpost-vorgaenge.json`): Aktion `uebergeben` (Ziel `an` aus `laden-personen.json`, Eintrag mit `an` und
  `notiz`) setzt `wer` auf den Empfänger; `uebergabeVon()` meldet die Übergabe, bis der Empfänger etwas einträgt (Notizen
  zählen nicht). `nachfassenAm` gilt seit Stufe 3 auch bei „wir“ („Wieder melden“, Aktion `rueckruf` oder `nachfassen`),
  bleibt bei Übernehmen, Zurückgeben, Übergeben und „Nicht erreicht“; `vorgangStand` meldet ihn als `wiedermelden`, solange
  danach nichts kam. „Erledigt“ speichert `vorher`; `nimmZurueck()` stellt eigene Einträge der letzten Minute wieder her
  (alle oder keiner). Gleiche Zwei-Platz-Regeln wie bei allen Klicks (`pruefeKlick`, 409 mit Namen).
- Übersicht: `post-vorgaenge` liefert je Zeile `letzte` (Antwort mit Namen oder `haupt` = aus kontakt@, nur Zeitpunkt;
  Telefonvermerk; wer erledigt hat), `uebergabe` und `schreibt`. Die Statuszeile baut `statusTeile()` in
  `docs/ai-dashboard/lib/ladenpost.mjs`. Reihenfolge nur nach Wartezeit.
- „schreibt gerade“: `POST /api/laden/post-schreibt` (`{ id, an, wer, fertig? }`, write-Liste) hält je Kundenadresse nur
  Name und Beginn im Arbeitsspeicher, drei Minuten ohne Lebenszeichen und nach dem Senden vorbei. Kein Mailtext auf dem Server.
- Browser: angefangene Mails (`tp-post-brief:*`) bleiben 14 Tage, auch nach dem Abmelden; angefangene Notizen
  (`tp-post-notiz:<adresse>`) bis zum Speichern, beim Abmelden gelöscht.
- Suche: `post-liste` mit `q` liefert zusätzlich `kunden` aus `api.kundenSuche` (Name, Adresse, Bestellnummer, höchstens 5),
  nie Inhalte aus kontakt@.
- Abmelden löscht „Ich bin“ (`tp-post-wer`, `notizenVerwerfen`), damit niemand unter dem Namen des Vorgängers handelt (Ladentag 23.12.).

**Ladenpost: Papierkorb rückgängig, Rückfrage vor „Ist angekommen“ (25.12.2026).**
- `post-verschieben` in den Papierkorb liefert `rueck`, eine zufällige Kennung für genau diese Mail (nur Arbeitsspeicher).
  `{ aktion: 'rueckgaengig', korb }` legt sie in den alten Ordner zurück: einmal, höchstens eine Minute, nur mit demselben Namen
  und Platz. Antwortet das Postfach nicht (503), bleibt die Kennung noch eine Minute gültig und der Knopf steht wieder da.
  Ist die Mail beim zweiten Versuch nicht mehr im Papierkorb, ging nur die Bestätigung verloren: Der Server zieht den Stand
  beim Kunden nach und meldet `nach: null` (die Ansicht nennt dann keinen Ordner). Die neue Mailnummer nennt der Mailserver (`COPYUID`); ohne sie gibt es keinen Knopf, geraten wird nie.
  Galt das Wegwerfen als „Erledigt“, nimmt `nimmZurueck` auch das zurück; hat inzwischen jemand etwas eingetragen, wird
  nichts zurückgesetzt (`standBleibt`). Endgültig gelöscht wird weiter nichts.
- `versand-angekommen` antwortet mit 409 und `rueckruf`, wenn ein Kollege für den Kunden einen Tag vorgemerkt hat
  (`fremderTermin`). Erst mit `bestaetigt` = dieser Kennung wird eingetragen; ändert sich der Tag, fragt der Server neu.

**Ladenpost: Spalten und Flächen (29.12.2026, Vorbild Outlook und Missive).** Vier Flächen im Wechsel: Ordner getönt, Liste
hell, Mail als helles Blatt auf getöntem Grund, Kunde hell. Liste, Mail und Kunde tragen je eine feste Kopfzeile
(`spaltenKopf` in `ansichten/post.mjs`). Ab 861 px füllt die Seite genau das Fenster (`.page:has(> .post-raster)` in
`stile/post.css`); Hinweise über den Spalten nehmen dem Raster Höhe weg. Ohne offene Mail bleibt die Liste an ihrem Platz
(`post-ohne-kunde`), nichts springt beim Öffnen. In der Zeile stehen wichtige Statusteile als Marke, der Rest als ruhiger Text.

**Vorführsystem der Ladenpost (`npm run -s ladenpost:vorfuehrung`, seit 23.12.2026).** Eigener kleiner Server
(`scripts/ladenpost-vorfuehrung.mjs`, nur 127.0.0.1, Port 8095) für Schulung und Ausprobieren: liefert das Control Center
aus `docs/ai-dashboard/` mit Banner „Vorführung – keine echten Mails“ und Knopf „Auf Anfang zurücksetzen“, springt immer
auf `#/post` und beantwortet nur die Ladenpost-Pfade (`ERLAUBTE_API`, alles andere 404). Die Ladenpost selbst läuft echt
(`createLadenpost`), Postfach, Versand, kontakt@, Kundenakte und Entwurf sind Attrappen
(`scripts/ladenpost-vorfuehrung-daten.mjs`, rund 30 erfundene Vorgänge, nachgespielt über dieselben API-Aufrufe wie die
Klicks). Zweite Sicherung: `scripts/ladenpost-vorfuehrung-sperre.mjs` ist der erste Import und sperrt im Prozess jede
ausgehende TCP- und UDP-Verbindung, Namensauflösung (auch eigene Resolver), jeden Prozessstart und Worker-Threads;
`TP_PRIVAT_DIR` und `TP_MASSTEPICH_KONFIG` zeigen auf einen Wegwerfordner, der beim Beenden verschwindet. Die Ports des
echten Betriebs (8001, 8020) lehnt sie ab, ein belegter Port bricht mit Meldung ab. Ohne wirksame Sperre startet die Vorführung nicht. Ein Vorführ-Kollege („Ben“) schreibt an einen
Kunden, sobald dessen Mail geöffnet wird, damit die Rückfrage vor einer Doppelantwort zu sehen ist.

**„Seit gestern“ und Feierabend-Übergabe (seit 2026-12-23).** Oben in `#/laden` und auf Heute (Shop-Sicht und
Alltags-Sichten außer denen ohne Laden) steht die Karte „Seit gestern“ (`bausteine/uebergabe.mjs`). Reihenfolge
(`seitGestern` in `lib/uebergabe.mjs`): offene Übergaben, bezahlte Warenbestellungen, seit dem Bezugspunkt rot
gewordene Zeilen, neue Rückrufe, neue Anfragen, heute fällige Rückrufe, unbezahlte Ware, eine Sammelzeile Muster;
höchstens 5 Zeilen, der Rest als „N weitere“. Bezugspunkt (`seitWann`): die letzte Übergabe, wenn sie jünger als
4 Tage ist, sonst 24 Stunden (montags 48). Die Daten kommen mit `/api/laden/uebersicht` (`seitGestern`,
`uebergaben`, `uebergabeStand`).

Die Übergabe ist **ein Eintrag in `laden-aufgaben.json`** mit `art: 'Übergabe'`, einer je Berliner Tag
(`uebergebe` in `operations/lib/laden.mjs`), keine eigene Ablage. Jede Person hat darin einen Teil
`{ wer, am, text, stand }`; wer am selben Tag noch einmal übergibt, ersetzt den eigenen Teil (Abgleich über `basis` =
`am`), eine zweite Person hängt ihren an. Lesen und Schreiben laufen synchron im einen Dienstprozess, zwei
gleichzeitige Übergaben gehen deshalb nicht verloren (Test mit parallelen Anfragen). `stand` (heute erledigt aus dem Audit-Protokoll, offen je Person, rot geblieben)
rechnet der Server beim Speichern neu; das Formular zeigt die Momentaufnahme beim Öffnen und verschiebt sich nicht,
wenn im Hintergrund neue Daten kommen. „Gelesen“ setzt `erledigtAm` über `/api/laden/aufgabe-erledigt`; eine neue
Übergabe am selben Tag öffnet den Eintrag wieder. In der Aufgabenliste des Ladens erscheinen Übergaben nicht.
Ein zweiter Platz fragt `GET /api/laden/uebergabe` jede Minute ab (`ABFRAGE_MS`). Der Text „Für morgen“ wird beim
Tippen als Entwurf im Browser gemerkt (`tp-uebergabe-entwurf`, nur für denselben Tag), Neuladen verliert nichts.
Rolle „lesen“ sieht die Karte ohne Knöpfe. Audit: `laden-uebergabe`, `laden-uebergabe-gelesen`.

**Zeile „Kundenanliegen“ (Heute, Shop-Sicht).** Unter „Seit gestern“: Rückrufe, Storno vom Lieferanten (derzeit
für jede Rolle), Muster nicht lieferbar, neue Verlegeanfragen – nur Zahlen, jede führt in ihre Liste, Nullen fallen
weg (`lib/kundenanliegen.mjs`, `ansichten/heute/kundenanliegen.mjs`). Dafür lädt die Shop-Sicht wieder Rückrufe und
Belege nach.

`dashboard:pruefen` kopiert seitdem auch `laden-aufgaben.json`, `laden-zustaendig.json` und
`laden-telefonisch.json` in die Datenkopie; vorher zeigte die Prüfkopie nie Zuständigkeiten oder eigene Aufgaben.

## 35. Fragen von Claude zu Werkbank-Aufgaben (18.11.2026, #2250)

Claude-Läufe nehmen offene Werkbank-Aufgaben selbst. Fehlt eine Entscheidung, legt der Lauf eine Frage an; der
Benutzer beantwortet sie unter „Entscheidungen“, der nächste Lauf macht weiter.

- **Speicher:** `$TP_PRIVAT_DIR/werkbank-fragen.json` (`operations/lib/werkbank-fragen.mjs`), nie im Repository –
  die öffentlichen GitHub-Issues der bisherigen Entscheidungen taugen nicht für Werkbank-Inhalte. Fehlende Datei = leer,
  kaputtes JSON = Fehler. Eintrag: `id` (`q-<werkbankId>-<n>`), `werkbankId`, `titel`, `frage`, `optionen` (2–4,
  Empfehlung zuerst), `empfehlung`, `freitextErlaubt`, `gestellt`, `antwort` {`label`, `freitext`, `von`, `am`} oder null,
  `uebernommen`.
- **Befehl:** `npm run -s werkbank:frage -- neu --datei <json> | offen | beantwortet | uebernommen <id>`. Gleiche offene
  Frage zur selben Aufgabe wird nicht doppelt angelegt.
- **Länge (24.12.2026):** Titel 160, Frage 600, Label 80, Beschreibung 300 Zeichen. Freitext und gemerkte
  Entscheidung 4.000 (das Eingabefeld im Control Center 1.000). `entscheidungen -- fragen`, `berichtigen`, `merken` und `antwort` brechen bei zu langem Text ab und
  speichern nichts, auch bei Fragen mit `werkbankId`. Nur `werkbank:frage -- neu` kürzt Titel, Frage und Beschreibung an
  einer Satzgrenze mit „ […]“, vermerkt die Felder in `gekuerzt` und die Prüfsumme des vollen Textes in `frageSumme` (für
  Dubletten und `merken --frage`); ein zu langes Label ist auch dort ein Fehler, die Meldung sagt dem Lauf,
  was zu tun ist. Die Karte zeigt „Text gekürzt, vollständig
  in der Werkbank“. `offen` nennt Altfälle, die möglicherweise abgeschnitten sind. Ist ein gespeicherter Klick zu lang,
  meldet der Hook das im Chat; das Control Center zeigt den Fehler (400) und lässt den Text stehen.
- **Entscheidungsliste aller Chats (23.12.2026):** `npm run -s entscheidungen -- suchen | offen | merken | fragen | antwort | zurueckziehen | berichtigen`
  (`scripts/entscheidungen.mjs`) nutzt dieselbe Datei. Fragen aus Chats haben `werkbankId: null` (`q-chat-<n>`), im Chat
  gefallene Entscheidungen `art: 'entscheidung'` (`e-<n>`); `werkbank:frage -- beantwortet` liefert beide nicht. Schreiben
  läuft über eine Sperrdatei. Der Sitzungsstart nennt nur die Zahl der offenen Fragen (`dashboard-brief.mjs`).
- **Zurückziehen und Berichtigen (24.12.2026), nur bei offenen Fragen:** `zurueckziehen <id> --grund … --von …
  [--ersetzt-durch <id>]` setzt `zurueckgezogen` {`grund`, `von`, `am`, `ersetztDurch`}; `antwort` bleibt null, es ist keine
  Entscheidung. `leseFragen` lässt solche Einträge weg, damit bei allen Lesern `!antwort` weiter „offen“ heißt; die Suche und
  jeder Schreibvorgang nehmen `leseAlleFragen`. `berichtigen <id> --datei <json> --grund … --von …` ändert `titel`, `frage`,
  `optionen`, `empfehlung` (nur die genannten): neue Fassung unter neuer Nummer (`berichtigtAus`), die alte wird im selben
  Schreibvorgang zurückgezogen. So gilt eine Antwort aus einer schon geladenen Seite nie für den neuen Text. Beide weisen Texte mit erkennbaren
  Kunden- oder Zugangsdaten ab (Muster aus `antworten-merken.mjs`); `fragen` prüft das nicht.
- **API:** `GET /api/werkbank/fragen` (offen + 10 zuletzt beantwortete), `POST /api/werkbank/antworten` (in der
  `write`-Liste). Rolle „lesen“ bekommt für beides 403; `von` kommt aus der Sitzung. Eine Frage wird nur einmal beantwortet.
- **Ansicht:** Abschnitt oben in `ansichten/freigaben.mjs`; Zahl über `registriereNavZaehler({ freigaben })` im Zähler
  „Weitere Bereiche“/„Mehr“, auf Heute eine Zeile (`werkbankFragenZeile`). Geladen nur, wenn `darfAnsicht('freigaben')`.

## 36. Rechnungsprüfung (24.11.2026, Werkbank w-414, #2301)

Fester Betrieb seit 22.12.2026 (Entscheidung des Inhabers). „Nicht prüfbar“ heißt weiter: ein Mensch sieht die
Rechnung an – am 18.12. waren das 19 von 22.

Jede Warenrechnung aus dem Rechnungsarchiv wird der Auftragsbestätigung (AB) desselben Lieferantenauftrags zugeordnet
und Position für Position verglichen (Artikel, Menge, Einzelpreis, Fracht und Zuschläge). Die Absprache mit dem
Vertreter prüft weiter ein Mensch an der AB; der Prüfer übernimmt nur den mechanischen Teil.

- **Ablauf:** `operations/scripts/rechnungen-pruefen.mjs` läuft freitags nach `belege:monat --schreiben` mit (Dienst
  `net.teppich-paradies.sammeldatei`, Aufruf aus `belege-monat.mjs`; ein Fehler hält weder Archiv noch Sammeldatei
  auf), von Hand `npm run -s rechnungen:pruefen -- --monat JJJJ-MM [--schreiben]`. Geprüft werden neue Rechnungen und
  solche, die in den letzten 14 Tagen nicht prüfbar waren. AB-PDFs holt er nur lesend aus dem Postfach (wie die
  Lieferbelege, `pdfTexte`), gespeichert wird nie ein Text.
- **Logik:** `operations/lib/rechnungspruefung.mjs`, rein und ohne KI. Zuordnung nur über eine Auftragsnummer des
  Lieferanten, die in AB (PDF oder Dateiname) und Rechnung steht; bei geänderter AB zählt die jüngste, eine
  Sammelrechnung über mehrere Aufträge wird gegen alle gefundenen ABs geprüft. factur-x (CII) wird zeilenweise gelesen;
  PDF-Text (Rechnung ohne XML und alle ABs) besteht die **Rechenprobe**: Menge × Preis = Betrag je Zeile, die Summe
  der Zeilen steht gedruckt auf dem Beleg (oder ergibt mit 19 % den Bruttobetrag). Prozentzuschläge auf eine Position
  werden in den Effektivpreis eingerechnet. Ergebnis je Rechnung genau eins: `passt`, `abweichung` (Position,
  AB-Wert, Rechnungswert, Differenz in Euro; Toleranz 0,05 € je Position, Mehrmenge ab 0,5 %) oder `nicht_pruefbar`
  mit Grund (keine AB, Beleg nicht sicher lesbar, Position in keiner gefundenen AB). Fracht, Zuschnitt, Mindermenge
  und andere Zuschläge werden nur gemeldet, wenn die AB diese Art nirgends nennt oder einen anderen Prozentsatz.
- **Strenge Leser je Aufbau** (30.11.2026, `operations/lib/rechnung-layouts.mjs`): drei Layouts, die die allgemeine
  Rechenprobe nicht lesen kann – Preis je m² mit Fläche in eigener Zeile (AB und Rechnung), verklebte Spalten mit
  „Fläche:“ im Positionsblock (AB und Rechnung), AB mit Stückpreis je Maßanfertigung. Erkannt wird nur am Aufbau.
  Ist ein Layout erkannt, muss jede Betragszeile bekannt sein und jede Zahl aufgehen, sonst „nicht lesbar“ – kein
  Rückfall auf die allgemeine Leseweise. Nennt eine AB nur den Stückpreis und die Rechnung eine andere Menge, wird
  nicht verglichen (könnte m² sein). In diesen ABs decken „Versandart“/„Versandtermin“ keine Fracht ab.
- **Ablage (privat):** `$TP_PRIVAT_DIR/rechnungspruefung/ergebnisse.json` (je Rechnung, Schlüssel sha256 des PDFs,
  dazu die Läufe) und `einstellungen.json`: `mailAnVerkauf` (Standard aus), `verkaufAn`, `warenlieferanten`
  { Rechnungsdomain: AB-Domain | null } für Lieferanten, deren Rechnung von woanders kommt oder die keine AB mailen.
  Warenlieferant ist sonst, wer ABs per Mail schickt oder in den Lieferanten-Stammdaten steht.
- **Sammelrechnungen über Vorgänge** (23.12.2026, nur mit Einstellung): Nennt eine Rechnung je Block nur eine kurze
  Vorgangsnummer, darf der Eintrag in `warenlieferanten` ein Objekt sein: `{ "ab": "<AB-Domain>", "vorgang":
  { "rechnung": "<Muster>", "ab": "<Muster>", "ohneAbBis": <Betrag> } }` (Muster mit genau einer Klammergruppe). Dann
  wird Vorgang gegen Vorgang verglichen, Zuschläge auf den **Betrag**; ein Zuschlag ohne Gegenstück in der AB und ein
  fehlender fester Abzug heißen nie „passt“. Mengen und Zuschläge derselben Position zählen zusammen, auch über
  mehrere Rechnungen (Feld `berechnet` in `ergebnisse.json`, 150 Tage): Ist mehr berechnet als bestätigt, meldet genau
  eine Rechnung „schon auf Rechnung … berechnet“. Das greift erst für Rechnungen, die mit dieser Einstellung geprüft
  wurden. Eine gemeldete Rechnung zählt dabei mit ihrem berechtigten Teil weiter (`zuViel`). Führt die AB dieselbe
  Position mit verschiedenen Preisen, ist zu viel, was über den teuersten Teilen oder der bestätigten Menge liegt; eine
  mögliche Teilmenge ist „nicht prüfbar“. Kleine Vorgänge ohne AB (`ohneAbBis`, ohne Minuszeile,
  zusammen höchstens das Doppelte) blockieren „passt“ nicht; die Wochenzeile nennt sie je Rechnung mit Betrag. Besteht
  die Rechnung nur aus solchen, heißt sie `nicht_verglichen`: in der Wochenzeile getrennt gezählt („nicht verglichen,
  unter Grenze“), keine Aufgabe, erneut versucht wie unter „Nachprüfen“.
- **Nachprüfen (24.12.2026):** Ist an einer Rechnung noch ein Vorgang ungeprüft (`teilweise`, `ungeprueft`), wird sie
  erneut geprüft, auch über den Monatswechsel. Die AB darf bis 14 Tage nach der Rechnung kommen (eine frühere lesbare
  geht vor); geprüft wird, bis ein Lauf mindestens 16 Tage nach der Rechnung stattfand, solange sie aus
  dem laufenden oder dem vorigen Monat stammt. Stützt sich „passt“ auf eine so späte AB, nennt die Wochenzeile es (`spaeteAb`). Kommt eine Abweichung dazu, geht eine Nachtragsmail raus (`gemeldetVorher`), und die
  Zeile im Laden ist trotz „Erledigt“ wieder offen (`nachtrag`). Jede Mail nennt den ungeprüften Rest.
- **Tippfehler in der Vorgangseinstellung** stehen als `vorgangHinweis` im Lauf, in der Wochenzeile und als To-do auf
  „Heute“; je Vorgang Geprüftes bleibt bis zur Reparatur unverändert.
- **Alte Rechnungen nach dem Einschalten prüfen:** je Monat `npm run -s rechnungen:pruefen -- --monat JJJJ-MM --schreiben`,
  der älteste Monat zuerst, vorher `ergebnisse.json` sichern. Jede noch nicht je Vorgang geprüfte Rechnung
  (`jeVorgang` fehlt) wird dabei einmal geprüft, `gemeldetAm` bleibt. Keine Einträge von Hand löschen.
- **Einschalten der Vorgänge und Mail:** Der erste schreibende Lauf hält je Rechnungsdomain `vorgangSeit` in
  `ergebnisse.json` fest. Abweichungen auf Rechnungen, die vorher eingingen, stehen nur im Control Center; eine Mail an
  `verkaufAn` gibt es erst für spätere Rechnungen. Geht die Uhr nach (eine Rechnung liegt in der Zukunft), wird der
  Beginn erst später festgehalten und bis dahin nichts gemailt; ein unlesbarer oder künftiger Beginn wird neu gesetzt.
- **Gutschriften** werden an das Ergebnis ihrer Rechnung gehängt (Rechnungsnummer oder Vorgang) und dort angezeigt; am
  Prüfergebnis ändern sie nichts.
- **Kettelsatz** (nur mit Einstellung `kettler: { absender, sollJeLfm, gueltigAb?, zeile? }`): Kettelzeilen gegen den
  vereinbarten Satz je laufendem Meter. Der Satz ist ein Einkaufspreis und steht nur in der privaten Einstellung;
  fehlt er, ist die Prüfung aus, Lauf und Wochenzeile sagen es. Zeilen nach Stück, m² oder ohne bekannte Einheit sind
  „nicht prüfbar“. „Passt“ gilt nur für die Kettelzeilen; die übrigen Zeilen mit Betrag stehen in `zeilenUngeprueft`
  und zählen in der Wochenzeile als nicht geprüft. Eine Satzabweichung geht nicht per Mail raus.
- **Anzeige** (`docs/ai-dashboard/lib/rechnungspruefung.mjs`): Abweichungen rot auf „Heute“ (über
  `/api/einkauf/belege` → `rechnungen`, auch ohne Bestelldaten) und als rote Zeile „Rechnung prüfen“ unter „Zu tun“
  in der Ansicht Laden mit „Erledigt“ (Ablage `laden-telefonisch.json`, Schlüssel `rechnung:<16 Hex>`); die Plakette
  folgt der Frist einer Laden-Aufgabe. Darunter der Abschnitt **Rechnungen** mit der Wochenzeile „geprüft · passt ·
  offen“ als Lebenszeichen (bleibt der Lauf mehr als 8 Tage aus, wird sie gelb und auf Heute steht ein To-do) und,
  eingeklappt, die nicht prüfbaren der letzten 14 Tage mit „Gesehen“. Einkaufspreise und der Entwurf an den
  Lieferanten (Knopf „Text für den Lieferanten“ auf Heute, nur kopieren, nie senden) für alle – Benutzer 24.11.:
  Mitarbeiter dürfen hier EK sehen (anders als bei „Einkauf über Verkauf“).
- **Zahlungsart in der Sammeldatei** (09.12.2026, #2877; Rechnungserfassung und Zahlungsfreigabe bleiben getrennt):
  `zahlungsartLesen` (`operations/lib/zahlung-sammeldatei.mjs`) liest aus dem Rechnungstext, ob eingezogen wird
  („wird abgebucht/eingezogen“, „Zahlung erfolgt per Lastschrift“) oder überwiesen werden soll (Zahlungsziel, „zahlbar
  bis“, „bei Zahlung angeben“); beides oder keins = nicht lesbar, nie geraten. Sagt eine PDF-Rechnung eindeutig
  „wird eingezogen“, kommt sie nie in die Datei – auch wenn der Lieferant als Überweisung eingetragen ist – und
  steht mit dem Hinweis „wird laut Rechnung eingezogen: nicht überweisen, nur Abbuchung prüfen“ weiter unter „von
  Hand prüfen“ (Status unklar): ein falsch gelesener Satz darf keine Rechnung still aus der Prüfung nehmen. Bedingte
  Sätze („sofern ein Mandat …“), Alternativen („Lastschrift oder Überweisung“) und Verneinungen zählen nicht als
  Einzug. Rechnungen nicht eingetragener Absender nennen die gelesene Zahlungsart im Hinweis; seit 11.12.2026
  (Benutzer: „alles, was mit Karte oder Lastschrift bezahlt wurde, kommt hier nicht rein“) stehen sie bei gelesener
  Lastschrift unter „Lastschrift“ und bei „bereits bezahlt“ (`schonBezahltLesen`) unter „anders bezahlt“, nicht mehr
  unter „von Hand prüfen“. Feste Absender bekommen in der Konfiguration `zahlart` `karte`, `paypal`, `keine` oder
  `lastschrift`. Die Rechnungen holt `belegeAbruf` einmal je Lauf-Woche ab Freitag 10 Uhr, auch nachgeholt, wenn
  der Mac um 10 Uhr aus war (Stand `zahlungen/belege-abruf.json`). Ursache der am 20.11.2026 fehlenden Paketdienst-Rechnung: der Absender war nicht in
  `zahlungen/konfiguration.json` eingetragen und wurde nur unter „Nicht betrachtet: … anderer Lieferanten“ gezählt.
- **Vom Inhaber entschiedene Rechnungen** (11.12.2026): Eine Rechnung unter „von Hand prüfen“, die der Inhaber
  geprüft hat und mit der nächsten Sammeldatei zahlen will, steht privat in `zahlungen/entschieden.json`
  (`{ "<Belegdatei>": { nummer, brutto, zahlbetrag?, bis?, grund? } }`). Die Entscheidung ersetzt nur das Skonto
  (Zahlbetrag höchstens 5 % unter dem Rechnungsbetrag, nur mit `bis`, danach voller Betrag) und bei PDF-Rechnungen
  eine fehlende IBAN – nie eine andere: steht eine andere gültige IBAN oder auch nur das Wort IBAN im PDF, bleibt sie
  unklar. Alle übrigen Sperren gelten weiter (eingetragener Lieferant mit IBAN, Nummer und Betrag genau, EUR, keine
  Gutschrift, kein Einzug, keine Vorkasse), danach Vormerkliste und Bankabgleich wie jede lesbare Rechnung. Der
  Zwischenprüfer liest dieselbe Datei und prüft Zahlbetrag, Frist und fehlende IBAN ebenso (Codex-Review #3037).
  Passt etwas nicht, bleibt sie unklar mit „Entscheidung in entschieden.json nicht angewendet: …“.
  Ausnahme für den Einzug (22.12.2026): `trotzLastschrift: { auszugAb, seit? }` (JJJJ-MM-TT) überweist eine Rechnung mit
  Lastschrift-Vermerk, aber erst, wenn der Kontoauszug bis zu diesem Tag reicht und seit `seit`
  (sonst Rechnungsdatum) jede Buchung an den Lieferanten genau den darin genannten anderen Rechnungen entspricht.
- **Mail an verkauf@:** seit 24.11. eingeschaltet (Ja des Benutzers). Mit `mailAnVerkauf: true` geht je Rechnung mit
  Abweichung genau eine Mail mit Beträgen an `verkaufAn`, auch für noch nicht gemeldete der letzten 30 Tage
  (`gemeldetAm`; mit Vorgangszuordnung ab dem Tag der Prüfung gerechnet und erst ab `vorgangSeit`). Nie eine Mail an Lieferanten.

### 36a. Versand-Istkosten GLS (09.12.2026, Werkbank w-559)

`operations/lib/versand-istkosten.mjs` + `operations/scripts/versand-istkosten.mjs` (`npm run -s versand-istkosten -- --tage 60 [--schreiben]`, freitags nach dem Belegarchiv). Quelle: der Rechnungsanhang der GLS-Wochenrechnung (PDF `…q.a.ar…`): je Sendung Paketnummer, Referenz, Gewicht, Fracht, Zuschlagskennzeichen (N, L, G, I …); Energie und Diesel nur als Summe. Rechenprobe gegen den gedruckten Gesamtbetrag, sonst Fehler. Vergleich mit der privaten Gewichtstabelle (+ Privat, + gekennzeichnete Zuschläge zum Planwert); Abweichung ab 15 % und 3 € setzt den Status `versand-istkosten` auf rot. Zuordnung belegt nur über Sendungsnummer aus `auftragsstatus.json`, sonst „Referenz“ (nicht belegt). Der GLS-Dieselwert (Energie, Diesel Floater, Monat) wird aus der neuesten Rechnung in `tarife.json` übernommen (Grenzen 5–40 % und 0–20 %, Basis ≥ 20 €, Sendedaten in einem Monat, Sicherung `.bak-…-gls-diesel`). GEL-Rechnungen liegen nicht im Belegarchiv: kein GEL-Abgleich, GEL-Diesel kommt weiter von der Seite.

## 37. Ausschreibungen (26.11.2026, Issue #2371)

Ansicht `#/ausschreibungen` (nur Inhaber; Server: `NUR_INHABER` `ausschreibungen/liste`). Ohne KI bei jedem
Öffnen aktuell: `GET /api/ausschreibungen/liste` liest jedes Mal frisch `$TP_PRIVAT_DIR/ausschreibungen/status.json`
(Suchlauf, `operations/scripts/ausschreibungen-pruefen.mjs`) und je Ordner den Kopfblock am Anfang der `CHECKLISTE.md`
(`<!-- uebersicht` mit `schluessel: wert`-Zeilen: status, titel, auftraggeber, ort, leistung, portal, frist, nebenfrist,
stand, naechster_schritt, treffer). Zusammenführen als reine Funktion in `lib/ausschreibungen.mjs`: Ordner haben
Vorrang, Suchtreffer ohne Ordner (Zuordnung über `treffer:` = id, Link oder Portalkennung `CX…`, die als Teil im
Link steht) stehen als „ungeprüft“, ohne Ortsangabe mit „Ort ungeprüft“ (nie ausgefiltert), abgelaufene
Treffer fallen weg, Ordner ohne Kopfblock zeigen „Kopfblock fehlt“. Frist ≤ 7 Tage ist bernsteinfarben, überschrittene
offene Fristen rot. Nur lesend; Daten bleiben lokal, nichts davon im Repository. Wer an einem Verfahren arbeitet,
pflegt den Kopfblock mit (Format: `LIESMICH-UEBERSICHT.md` im lokalen Ausschreibungen-Ordner).

Vorbereitungspaket (03.12.2026): Am Ende des Suchlaufs legt `operations/lib/ausschreibung-paket.mjs` für jeden Treffer
ohne Ordner (genau die „ungeprüften“ aus `fuehreZusammen`) einen Ordner mit `CHECKLISTE.md` (Kopfblock mit Status
`beobachten` und `treffer:`, Fristen rückwärts aus der Abgabefrist) und `KALKULATION.md` (Gerüst ohne Werte) an.
Ohne KI, ohne Netz, nichts Vorhandenes wird überschrieben; abschaltbar mit `TP_AUSSCHREIBUNG_PAKET=aus`, Details in
`operations/README.md`.

Die To-dos auf „Heute“ (nur Inhaber) kommen aus derselben Liste, nicht mehr aus der Shop-Wache: je offenem
Verfahren mit Frist oder Nebenfrist in höchstens 7 Tagen eine Zeile (rot heute, morgen oder bei überschrittener
`frist`), ungeprüfte Treffer mit naher Frist gebündelt, die übrigen neuen in einer zweiten Zeile. Nebenfristen
werden aus dem Freitext `nebenfrist:` gelesen (Datum als `TT.MM.`, `TT.MM.JJJJ` oder `JJJJ-MM-TT`, ein Abschnitt
je Semikolon oder Komma vor einem großgeschriebenen Wort); abgelaufene Nebenfristen gelten als erledigt.

## 38. Onlineshop: Gewinn je Kauf und Preiskontrolle (28.11.2026, Issue #2407)

`#/onlineshop` (Reiter `?teil=preise`) liest `GET /api/onlineshop/gewinn` (nur lesen, kein Schreibpfad).
Wer es sehen darf, entscheidet allein `darfOnlineshop()` in `operations/lib/onlineshop-gewinn.mjs`
(heute: Inhaber und Notzugang); `darfPfad` im Server und die Antwort fragen beide dort,
`ANSICHT_ROLLEN.onlineshop` steuert nur die Navigation.

- **Kaeufe:** bezahlte Bestellungen mit Ware (keine Muster, Test-, stornierte oder ganz erstattete);
  Erloes aus `currentTotalPriceSet` minus `currentTotalTaxSet` (Erstattungen und Aenderungen sind
  darin), ohne Steuer in Shopify mit 19 % herausgerechnet.
- **Kosten:** zuerst die Belegsammlung der neuesten `rentabilitaet-JJJJ-MM-TT/belege-daten.json`
  (Klasse R/AB = belegt, A = geschaetzt, U = nicht verwendet), Zahlungsgebuehr aus `zahlungen.json`,
  sonst nach dem Tarif in `belege-daten.json`. Ohne Beleg rechnet `bestellWarnung(…, immer: true)`
  wie im Bestelldialog; Zusatz nur hier: volle Rollenbreite als Verschnitt (Annahme in der Zeile).
  Fehlt Einkauf, Lieferkosten oder Gebuehrentarif, ist die Zeile „unbekannt“ ohne Zahl.
- **Verschnitt je Monat** (`monatsKopf(…).verschnitt`): nur Kaeufe mit Flaeche im Beleg, nie aus der Schaetzung. Je
  Bestellposition und mit gelesenen AB: `npm run -s verschnitt` (`operations/lib/verschnitt.mjs`, Quellenreihenfolge dort).
- **Preiskontrolle:** Ziel `ZIEL_ROHERTRAG = 0.3`. Je Position zaehlt fuer die Preisfrage der
  Einkauf ohne Verschnitt (Beleg, sonst EK-Liste je Verkaufseinheit). Sortiment: aktive Varianten
  aus `lexikon/produkte.json` gegen die EK-Liste (Zuordnung ueber Handle und Variantentitel, sonst
  SKU), nur wenn `preisJeEinheit` zur Einheit der EK-Liste passt (m², 0,01 m² Konfigurator, Paket,
  Stueck) und sich der Preis seit der Liste nicht mehr als verdoppelt/halbiert hat; sonst
  „nicht vergleichbar“. EK-Aufschlag je Lieferant aus den Stammdaten.
- **Fertigpreis:** `fertigpreis(zeile)` in `operations/lib/bestellwarnung.mjs` erkennt EK-Zeilen, die
  den fertigen Teppich samt Kante meinen (Quelle `Spalte rug_*` bzw. Preisliste „Teppiche PL“ bei
  Teppich/Laeufer nach Mass, nicht bei Bemerkung „nur Material“); Mindestflaeche aus der Bemerkung.
  Solche Positionen gehen standardmaessig direkt vom Hersteller zum Kunden, ohne Verschnitt und nie
  zusaetzlich ueber unseren Kettler; mit Kettler-Vermerk bleibt der Rohertrag „unbekannt“.
  Bestelldialog und Onlineshop rechnen damit gleich.
- **Kaeufe unter Ziel:** `preisKontrolleKaeufe` liefert `kaufFaelle` mit `mindestBrutto`
  (B ≥ (K + fix) / ((1 − Z)/1,19 − p), p = prozentuale Gebuehr), `mehrBrutto` und der groessten
  Ursache (Ware, Kante, Verschnitt, Lieferzuschlaege, Weg). Ketteln/Einfassen sind Herstellkosten:
  reichen Ware + Kante abzueglich Kettelservice-Erloes nicht fuer 30 %, ist es ein Preisfall
  (`ursache: 'preis'`, Produktzeile in `preisFaelle`).
- **Kante im Sortiment:** fuer Teppich nach Mass mit reinem Materialpreis rechnet `kanteFuer` die
  Kante fuer `KANTE_REFERENZ` (200 × 300 cm) mit dem Kettlertarif aus den Stammdaten und zieht den
  Kettelservice-Erloes (Lexikon-Produkt `kettelservice`) ab; Fertigpreise „Kante im Einkaufspreis“,
  nicht belegte Faelle „ohne Kante gerechnet“ (Zaehler in der Antwort).
- `dashboard-pruefen.mjs` kennt zusaetzlich `--breiten 1280` (nicht im Standardlauf) fuer breite Tabellen.
- Die Rechnungspruefung (w-414) ist keine Quelle: ihre Rechnungen sind keiner Kundenbestellung zugeordnet.
- **Bestell-Ampel auf „Heute“** (30.12.2026, `operations/lib/bestell-ampel.mjs`, `GET /api/onlineshop/ampel`): dieselbe
  Rechnung je bezahlter Warenbestellung der letzten 45 Tage und jeder noch offenen, ohne KI, hoechstens alle 5 Minuten neu. Rot = Verlust, gelb = unter
  15 % oder 20 €, „Je nach Weg“ = nur wegen einer Annahme auffaellig (volle Rollenbreite, Weg ueber unser Lager),
  „nicht berechenbar“ mit Grund. Unauffaelliges bekommt keine Zeile, nicht Gerechnetes
  (z. B. unbezahlt) „Gewinn noch nicht geprüft“; es geht keine Benachrichtigung raus. Rollen wie oben.
  Fehlt ein Preis in der EK-Liste, gilt der juengste Beleg desselben Artikels aus der Belegsammlung (`ekAusBelegen`);
  Ketteln rechnet Ansicht und Ampel mit dem Satz der Belegsammlung (`tarife.kettler_bis6qm`), der Bestelldialog weiter mit den Stammdaten.
  Probe: `npm run -s bestell-ampel -- --probe <csv>` schaetzt jede Bestellung wie am Eingangstag, mit `--heute` nach heutigem
  Wissen ohne den eigenen Beleg.
- **Preisquellen der Ampel, in dieser Reihenfolge** (30.12.2026): belegter Preis der EK-Liste · juengster eigener Beleg desselben
  Artikels (Belegsammlung, dazu Rechnungen und Auftragsbestaetigungen ueber die Artikelnummer, `operations/lib/ek-rechnungen.mjs`;
  geht einem nur abgeleiteten Listenpreis vor) · Preis derselben Kollektion oder derselbe Anteil am Listenpreis ("abgeleitet") ·
  Kostenfeld der Variante in Shopify ("hinterlegt"). **„Vorläufig“** steht an der Bestellung, wenn der Einkauf nicht sicher belegt ist
  (`preisUnsicher`): Kostenfeld (auch wenn die EK-Liste ihn von dort uebernommen hat), abgeleiteter Preis, Rollenpreis statt
  Raummass-Preis, oder ein eigener Beleg weicht um mehr als 5 % von der Liste ab. Zuerst zaehlt immer das eigene Produkt, erst danach dieselbe Artikelnummer an einem anderen
  (Rolle, Paspel und fertiger Teppich teilen sich Nummern); das gilt auch im Bestelldialog.
  Ablagen, beide privat und von selbst fortgeschrieben: `rechnungspruefung/belegpreise.json` (Rechnungspruefung mit `--schreiben`, alle Monate des Archivs),
  `lexikon/einkaufskosten.json` (Lexikon-Export; bewusst nicht im Lexikon, das alle sehen).
- **Einheiten:** Ein Rechnungspreis zaehlt nur in der Einheit, in der der Shop verkauft (Grundpreis im Lexikon). Pakete werden ueber
  m² je Paket umgerechnet; passt die Einheit nicht, gibt es keinen Preis.
- **Rolle oder Raummass:** Manche Teppichboden-Linien haben zwei Einkaufspreise je m² unter derselben Artikelnummer. Belege tragen
  deshalb `preisart` (berechnete gegen gebrauchte Flaeche); ein Raummass-Preis geht nie auf die Rolle ueber und umgekehrt. Wunschmass-
  Varianten kauft der Shop immer im Raummass. Kettelteppiche: Linien aus `ware.ohneRaummass` immer in voller Rollenbreite, sonst der
  guenstigere Weg (Raummass-Preis x Stueck gegen Rollenpreis x volle Breite). Fehlt der Raummass-Preis, rechnet die Ampel mit der
  vollen Rollenbreite und zeigt „Vorläufig“.
- **Kostenblatt** (`operations/lib/kostenblatt.mjs`, `npm run -s bestell-ampel -- --kosten`): je Posten tatsaechlich, geschaetzt oder
  unbekannt; Rohertrag, Deckungsbeitrag vor und nach Werbung und Ergebnis nach allen Kosten getrennt. Ein unbekannter Posten macht
  jedes Ergebnis, das ihn braucht, unbekannt. Verpackung braucht `annahmen.verpackung_je_sendung` in der privaten `gemeinkosten.json`.
- **Festpreis-Zeilen** (Menge 1 = ein Teppich) rechnen den Einkauf nach dem Fertigmass; bis 30.12.2026 waren es 0,01 m².

## Zentrale Suche: Rufnummern und Belegnummern (30.11.2026)

`operations/lib/kundensuche.mjs` gilt fuer die Befehlspalette (Cmd+K, `/`) und Kunden › Suche.

- **Telefon** (Kunde, Liefer- und Rechnungsanschrift): Eine Eingabe ab sechs Ziffern wird als Ganzes
  verglichen; `+49`, `0049`, `0`, `(0)` und Trennzeichen sind gleichwertig. Mit `+` oder `0` getippt
  zaehlt sie ab Anfang, ohne Vorwahl als Stueck. Kuerzere Zahlen (Bestellnummer, PLZ) treffen nie
  eine Rufnummer.
- **Sendungs-, Lieferanten-Bestell- und AB-Nummer** aus dem Auftragsfluss: ganze Nummer, abgesetzter
  Teil oder ab sechs Zeichen ein Stueck, mindestens vier Zeichen mit Ziffer, nie bei `#…`. Der Treffer
  nennt Art, Nummer und Bestellung (`trefferNummer`). Alle Rollen sehen diese Felder auch im Einkauf.

## Versandweg je Muster und Restposten-Regel (Inhaber 01.12.2026, Muster #1247)

**Problem.** Die Packstation hielt jedes Muster für „direkt an den Kunden“, dessen Produkt die Stammroute
`SUPPLIER_DIRECT` trägt – auch wenn die Bestellung an uns gegangen war. „Lieferung zu uns“ wurde beim
Bestellen gar nicht festgehalten (Vermerk nur für „Kunde“), „bestellt“ und „vom Hersteller verschickt“ waren
dasselbe, und Restposten (bei uns im Laden) liefen wie Herstellermuster durch Bestellmail und Automatik.

**Regel** (eine Quelle, Browser und Server: `docs/ai-dashboard/lib/musterweg.mjs`, `musterwegVon`):

| Weg | Wort | Beleg |
|---|---|---|
| `hersteller_kunde` | Hersteller → Kunde | Vermerk `ueber: 'kunde'` beim Bestellen oder per Korrektur |
| `hersteller_uns` | Hersteller → zu uns | Vermerk `ueber: 'laden'`, Wareneingang (`geliefert`, auch Teilwareneingang) |
| `eigen` | aus unserem Laden | Musterlager, „Aus eigenem Bestand“, **Restposten** |
| `ungeklaert` | Versandweg ungeklärt | bestellt, aber nirgends vermerkt – die Stammroute ist nur ein `vorschlag` |
| `offen` | noch nicht bestellt | der Weg wird erst mit dem Lieferziel der Bestellnachricht festgelegt |

- **Beleg statt Vermutung:** nur der Vermerk zählt. `ueberQuelle` an der Position nennt, woher er stammt
  (`bestellnachricht`, `musterautomatik`, `dialog`, `sammelaktion`, `korrektur`, `abgleich-journal`, `abgleich-mail`).
- **Neue Bestellungen** tragen den Weg aus der tatsächlich gewählten bzw. versendeten Bestellung ein: Mail-Dialog
  (`lieferanten.mjs` → `markiereMail`: `kunde` → `kunde`, `laden` → `laden`), Musterautomatik (`lieferziel` der
  gesendeten Sendung), „Bestellt“-Dialog und Sammelaktion fragen bei Mustern „Wohin schickt der Hersteller die
  Muster?“ (Pflicht). Die Auftrags-Zeitleiste „Ware ist bestellt“ fragt nicht – das Muster steht dann ehrlich auf
  „Versandweg ungeklärt“.
- **Bestellt ≠ verschickt:** `herstellerVersand { am, von, quelle }` an der Position ist die getrennte,
  menschliche Bestätigung „Hersteller hat verschickt…“ (`aktion: 'herstellerVersand'`, nur bei `bestellt` + `kunde`).
  Sie ändert weder Schritt noch Bestelldatum und löst nie „raus“, eine Shopify-Buchung oder eine Kundenmail aus.
  Zurücknehmbar; ein Wechsel auf „kommt zu uns“ oder „Zurück auf offen“ räumt sie weg (der Verlauf behält sie).
- **Frist „vermutlich beim Kunden“ (Inhaber 25.12.2026):** Ein Direktmuster mit Vermerk `ueber: 'kunde'` und belegter
  Bestellmail (Musterautomatik, Bestell-Assistent oder Bestellnachricht) gilt 5 Werktage nach der Mail als vermutlich
  beim Kunden (`lib/muster-frist.mjs`; ohne Sa, So, bundesweite Feiertage, 24.12. und 31.12.; nennt der Hersteller einen
  späteren Termin, zählt der Tag danach). „Bestellt“ aus Dialog, Sammelaktion oder Korrektur belegt keine Mail: keine
  Frist. Bis dahin „Lieferant schickt die Muster direkt“, danach „Muster vermutlich beim Kunden“, nie gelb oder rot
  (Zeitleiste, Bestellungen, To-dos, Packstation). Der Verlauf bleibt unverändert, nichts wird gebucht.
  **Rot** wird es nur über „Etwas anderes ist passiert …“ → „Kunde vermisst sein Muster“ (Rückruf mit Thema
  „Muster vermisst“, bis er erledigt ist).
  **Grenze des Belegs:** Wirklich gesendet haben nur Musterautomatik und Bestell-Assistent. „Bestellnachricht“ heißt nur,
  dass jemand im Bestelldialog „als bestellt markieren“ geklickt hat; das geht auch bei Portal, Telefon oder nie
  abgeschickter Mail. Dann bleibt das Muster ruhig, obwohl vielleicht nie bestellt wurde.
  In der Liste Bestellungen stehen Aufträge nach der Frist im eigenen Abschnitt „Muster vermutlich beim Kunden“.
- **Nachfrage-Mail aus dieser Frist: Schalter, Standard AUS.** `npm run -s muster:nachfassen -- --direktmuster an|aus|stand`
  (Ablage `$TP_PRIVAT_DIR/nachfassen/direktmuster.json`, kaputt = aus). Eingeschaltet zählt nur ein Auftrag, dessen
  sämtliche reinen 5-Werktage-Fristen nach dem Einschalttag ablaufen und bei dem kein Muster mehr bei uns offen ist.
  Altfälle nie, auch nicht durch einen später gelesenen Herstellertermin (`fristNachBestellmail`). Ausschalten stoppt auch
  die Erinnerung, solange für die erste Nachfrage aus dieser Annahme der Versand oder die Übergabe unbelegt bleibt.
  Bei nachgetragenem Beleg im Auftragsverlauf (Shopify allein genügt nicht) gilt einmalig die Zehntagesfrist ab der ersten Nachfrage, sofern keine Kundenantwort vorliegt. Der Versand hält das als `vermutlich: true` im
  Versandprotokoll und am Ereignis „nachgefasst“ fest; ohne das Feld bleibt die Erinnerung wie immer. Die Mail
  kommt wie sonst 4 Tage später, nie an jemanden, der sein Muster vermisst hat (`direktmuster.nachfassAb` der Zeitleiste).
- **Erinnerung ohne Versandmeldung (07.12.2026, nur noch ohne belegte Bestellmail):** Steht ein Direktmuster seit mehr als 7 Kalendertagen auf
  „bestellt“ und fehlt der Haken „Hersteller hat verschickt“, wird es in der Packstation gelb: Plakette „Seit N Tagen
  ohne Versandmeldung“ (`packMusterAmpel`, Grund `versandmeldung`; im Umschlagkopf vor „Direktversand prüfen“), im
  Kopf die Zeile „Beim Hersteller nachfragen: <Muster> – <Lieferant>“. Nie rot, nur Anzeige: keine Buchung, keine Mail. Anlass: neun Direktmuster standen bis zu
  16 Tage unbemerkt auf „bestellt“. Das Lieferziel im Rechnungs-PDF (`pdfLieferPlz`) liest dafür zuerst den Block
  „Versandanschrift“, erst ohne ihn „Lieferanschrift“ (Lieferant C nennt im Kopf eine Lieferanschrift als Referenz).
- **Korrektur:** Packstation „Kommt direkt zum Kunden…“ / „Kommt zu uns…“ (`aktion: 'direktversand'`, `ueber`),
  gilt für bestellte Muster, ändert nur den Vermerk. Der Umschlag steht bis dahin unter „Zu klären“ mit dem
  Hinweis „Versandweg ungeklärt“ (gelbe Ampel, rot bleibt rot bei Überfälligkeit); „Alle angekommen“ und „Ist an
  den Kunden raus…“ werden für ungeklärte Muster nicht angeboten.
- **Gemischte Bestellungen:** Muster mit belegtem Direktversand bekommen einen **eigenen Umschlag**
  (`packSchluessel` endet auf `#direkt`, Reiter „Vom Hersteller“) – er wird bei uns nie gepackt. Alles andere der
  Bestellung bleibt im Packumschlag und wird normal bearbeitet. Beim Packen werden nie Muster des Direktumschlags
  auf „raus“ gesetzt.
- **Anzeige überall dieselbe:** `bausteine/lieferweg.mjs` `musterwegPlakette` in Packstation (Zeile je Muster), Einkauf
  (Je Lieferant, Je Auftrag, Ablauf: „Versandweg ungeklärt · Muster da 0 von 1“) und Auftragsdetails („Versandweg“).

**Restposten-Regel (dauerhaft).** *Alle Restposten liegen bei uns im Laden.* Ihr Muster wird nie beim Hersteller
bestellt – weder per Bestellmail noch per Musterautomatik, auch nicht nach einer früheren Wahl „Beim Lieferanten
bestellen“ (`musterOhneLieferant`, `restposten: true`). Erkannt wird ein Restposten an (1) Produktart oder Tag
„Sonderposten“ des Quellprodukts (`musterQuelle.restposten`, die Quellvarianten-Abfrage holt `productType` und
`tags`), (2) der SKU-Form der Restposten (`<Rolle>-VOR-ROLLE|-KETTEL|-RAUM|-ZS-<cm>`, `SP-…`). Hat ein Restposten
beides nicht, steht er in keiner Regel – dann hilft die Wahl „Aus eigenem Bestand“ je Bestellung. Ein Restposten
ist **nicht** automatisch gepackt: sein Muster steht in der Packstation auf „Restposten im Laden – noch
zuschneiden“ und wird erst mit dem Haken packbereit; der Server lehnt „direkt zum Kunden“ und „beim Lieferanten
bestellen“ für Restposten mit 409 ab.

**Kennzeichnung in der Packstation.** Restposten-Muster tragen überall dieselbe gestrichelte Marke „✂ Von der Rolle
schneiden · Rolle <Nr>“ (`rollenNummer`: Artikelnummer ohne `-VOR-…`): Kopfzeile, Musterzeile, Suche in „Muster kommt
an“ und die Schneideliste (`schneideliste`, oben in der Sammelliste, je Rolle). Umschläge, in denen nichts mehr
erwartet wird, aber noch zu schneiden ist, stehen im Reiter „✂ Von der Rolle“ (`umschlag.schneiden`,
`zahlen.schneiden`) statt unter „Wartet auf Ware“; die Ampel mahnt ab 2 Tagen. „Muster kommt an“ listet weder
Restposten noch Direktversand – dort kommt kein Paket.

**Plan vor dem Bestellen.** `muster.lieferung` der privaten Lieferanten-Stammdaten (`kunde` | `laden`) erscheint bei
offenen Mustern als „<Lieferant> schickt direkt an den Kunden“ bzw. „bei <Lieferant> bestellen, kommt zu uns“
(`musterwegVon(…, { lieferziel })` → nur `vorschlag`). Er verschiebt keinen Umschlag und belegt nichts.

**Direktumschlag.** Haken, „gepackt“, Druckvermerk und Klärung lehnt der Server dafür mit 409 ab. Kommt ein Muster
per Korrektur doch zu uns (`kunde` → `laden`), verfallen Gepackt- und Gedruckt-Marken dieser Bestellung
(`verwerfeMarken`). Hat eine Bestellung Muster in beiden Umschlägen (`bestellungen[].geteilt`), schließt „Kunde
informieren…“ nie die ganze Bestellung ab: ein gesperrtes Muster geht einzeln weg („Ohne dieses Muster weiter
packen“). „Ist an den Kunden raus…“ im Einkauf nimmt nur die Direktmuster in den Versanddialog (`data-af-nur`).
Im Direktumschlag heißt es „Versand noch nicht bestätigt“ bzw. „Vom Hersteller verschickt“, nie „Fehlt“.

**Bestand abgleichen.** `npm run -s muster:weg-abgleich [-- --mails <ordner>] [-- --schreiben]` (Mac mit privaten
Daten) vergleicht offene bestellte Muster ohne Vermerk mit dem Versandprotokoll der Musterautomatik und gesendeten
Bestellmails. Ein Beleg zählt nur, wenn er höchstens 36 Stunden vom Vermerk „bestellt“ entfernt ist; eine Mail muss
zusätzlich im Abschnitt „Lieferanschrift (Kommission #…)“ genau dieser Bestellung eine Artikelzeile mit Artikelnummer
bzw. Herstellerbezeichnung und – wo bekannt – Farbnummer aus „Farb-Nr.“ bzw. der Bezeichnung enthalten (die
Listennummer zählt nie). Belegtes wird eingetragen (mit Sicherung der Datei), alles andere bleibt „ungeklärt“; Restposten, die
als beim Hersteller bestellt stehen, werden gemeldet, nicht verändert. Eine Mail an den Laden nennt bewusst keine
Kommission und belegt deshalb keine Bestellung.

## Freigabe-Liste: Vorbereitetes des Sekretärs an einer Stelle (03.12.2026)

Unter „Entscheidungen“ steht ganz oben der Abschnitt „Vorbereitet – nur noch prüfen (n)“: alles, was die
Automatik vorbereitet hat und der Inhaber nur noch ansehen und abhaken muss. **v1 sendet nichts und löst nichts
aus** – die Knöpfe „Erledigt“ und „Nicht nötig“ merken sich nur den Haken.

- **Quellen** (privat, nur lesend): Antwort-Entwürfe aus der Messung des Laufs `postfach-entwuerfe` (nur Mails mit
  wirklich angelegtem Entwurf, letzte 14 Tage; gezeigt werden nur Klasse, Eingangszeit und ein Link
  `mail.google.com/…/#all/<Verlauf>`) und neue Ausschreibungen (`neu` in `ausschreibungen/status.json`, Link intern
  auf `#/ausschreibungen`). Keine Inhalte, keine Namen. Logik: `operations/lib/freigabe-liste.mjs`.
- **Nummer:** `F-` plus 6 Hex-Zeichen aus `sha256(<quelle>:<kennung>)`, bleibt über alle Läufe gleich.
- **Haken:** `$TP_PRIVAT_DIR/sekretaer/freigaben.json`, `{ "<nummer>": { status, am, von } }`; der Name kommt aus der
  Sitzung. Fehlende Datei = leer, beschädigte Datei = Fehler (nichts wird überschrieben).
- **API:** `GET /api/freigaben/liste` → `{ offen, erledigtHeute, fehler }` und `POST /api/freigaben/abhaken`
  (`{ nummer, status }`, in der `write`-Liste). Seit Stufe 3 (unten) auch für Mitarbeiter, mit
  Filter nach Art; „lesen“ bekommt 403. Unbekannte Nummer oder Status → 400.
- **Menüzahl:** die offenen Vorschläge zählen bewusst nicht in die Zahl am Menüpunkt „Entscheidungen“.
- **Sekretär-Bericht:** ein Befund „Freigaben offen: n, <Nummern>“ (nur Nummern, nie Inhalte).

### Stufe 2 (03.12.2026)

- **Dritte Quelle „Einkauf klären“:** bezahlte Bestellungen mit offenem oder ungeklärtem Einkauf, nur die
  Vorgangsnummer (`#1234`), „seit“ = Bestellzeit, Knopf „Ansehen“ öffnet `#/einkauf?abq=%231234` (Je Auftrag,
  Suche nach der Nummer). Dieselbe Ermittlung wie im Sekretär-Bericht, herausgelöst nach
  `operations/lib/einkauf-offen.mjs` (`echteBestellungen`, `einkaufOffeneBestellungen`): es gibt keine zweite
  Logik. Diese Art wird **nie von Hand abgehakt** (`abhakbar: false`, die Oberfläche zeigt nur „Ansehen“,
  `hakeAb` lehnt mit 400 ab); die Zeile verschwindet, sobald die Quelle den Einkauf als geklärt meldet.
- **Quellenstand („Herzschlag“):** `GET /api/freigaben/liste` liefert zusätzlich `quellen: [{ name, zuletzt, ok,
  hinweis }]` – je Quelle der letzte vollständig erfolgreiche Lauf. Antwort-Entwürfe: `letzterErfolg` aus dem Status
  des Laufs `postfach-entwuerfe`, `ok` nach dem Fenster und `stummNachMin` der Überwachung in `routinen.mjs` (Nacht
  und Sonntag sind kein Alarm); Ausschreibungen: `geprueftAm`, ok bis 8 Tage; Einkauf: `exportiertAm` des
  Bestell-Exports (sonst Dateizeit), ok bis 26 Stunden. Unter der Liste steht eine ruhige Zeile „Stand: …“; eine
  nicht aktuelle Quelle erscheint in Warnfarbe (`--warn`) mit dem Satz „… nicht aktualisiert – die Liste kann
  unvollständig sein.“ und ersetzt den Leerzustand „Nichts vorbereitet.“.
- **Gründe bei „Nicht nötig“:** der Klick zeigt an der Zeile vier feste Gründe (schon erledigt, Entwurf
  unbrauchbar, nicht relevant, doppelt). `POST /api/freigaben/abhaken` nimmt `grund` (nur diese Werte
  `schon-erledigt`, `unbrauchbar`, `nicht-relevant`, `doppelt`, sonst 400; bei „erledigt“ kein Grund) und speichert
  ihn zusammen mit der Art (`quelle`) im Abhak-Stand. `node operations/scripts/freigaben-auswerten.mjs [--tage 14]`
  zählt je Art: vorgelegt, erledigt, nicht nötig je Grund und die Quote erledigt ÷ abgehakt – nur Zahlen.
- **Telegram gebündelt:** Tagesbericht ab 8 Uhr, zweites Bündel ab 14 Uhr nur bei Neuem; dazwischen nur echte
  Eskalationen. Maßgeblich ist `operations/README.md`, Abschnitt zum Sekretär („Wann“, „Ton oder leise“).

### Stufe 3 (03.12.2026): auch für Mitarbeiter, Karten übernehmen, Einkauf nur bezahlte

- **Rollen:** Der Inhaber (und der Notzugang ohne Benutzer) sieht alle Arten. Die Rolle „mitarbeiter“ sieht nur
  „Einkauf klären“ und „Antwort-Entwurf prüfen“; „Neue Ausschreibung ansehen“ bleibt beim Inhaber. „lesen“ sieht und
  darf nichts (403, wie bei den Werkbank-Fragen). Die Filterung passiert im **Server**: `quellenFuerBenutzer()` in
  `operations/lib/freigabe-liste.mjs` liefert die erlaubten Quellen (`null` = alle, leer = nichts), und
  `offeneFreigaben`, `hakeAb` und `uebernimm` bekommen sie als Parameter `quellen`. Eine gesperrte Quelle wird gar nicht
  gelesen; `quellen` (Quellenstand), `fehler` und `erledigtHeute` enthalten nur Passendes. Ein Mitarbeiter, der eine
  Ausschreibung abhaken oder übernehmen will, bekommt dieselbe 400-Antwort wie bei einer Nummer, die es nicht gibt –
  kein Hinweis, dass sie existiert. `freigaben/liste` und `freigaben/abhaken` stehen deshalb nicht mehr in
  `NUR_INHABER`; `freigaben/liste` sperrt „lesen“ im Zweig der Werkbank-Fragen, `abhaken` und `uebernehmen` stehen in
  der `write`-Liste (Rolle „lesen“: 403).
- **Übernehmen („ich bin dran“):** `POST /api/freigaben/uebernehmen` `{ nummer, aktion: 'nehmen' | 'abgeben' }`. Der Name
  kommt aus der Sitzung (`anzeigename`), nie aus dem Körper. „nehmen“ setzt `zustaendig: { wer, seit }` im
  Abhak-Stand `sekretaer/freigaben.json` und geht auch, wenn schon jemand zuständig ist; der alte Zuständige steht dann in
  `vorher`. „abgeben“ löscht nur die eigene Zuständigkeit (Inhaber: jede; sonst 403); ohne Zuständigkeit ist es ein
  stiller Erfolg. Es gilt für alle sichtbaren Arten, auch „Einkauf klären“. Der Eintrag trägt **keinen `status`** und zählt
  damit **nicht als abgehakt**: `offeneFreigaben` (bleibt offen), `erledigtHeute` und die Auswertung zählen nur Einträge
  mit `status` (`istAbgehakt`). Ein Haken ersetzt den Eintrag (die Zuständigkeit endet), eine schon abgehakte Karte lässt
  sich nicht mehr übernehmen. Verschwindet eine Karte aus der Quelle, bleibt ihr Eintrag liegen (kein Aufräumen) und zählt
  nirgends. `GET /api/freigaben/liste` gibt je Karte `zustaendig: { wer, seit, ich } | null` zurück (`ich` für den
  Anfragenden). Sekretär-Bericht und Stand-Datei bleiben unverändert (nur Nummern).
- **Oberfläche:** Ein Baustein, `docs/ai-dashboard/bausteine/vorbereitet-liste.mjs`, zeigt die Liste an zwei Orten:
  für den Inhaber wie bisher ganz oben unter „Entscheidungen“, für Mitarbeiter auf **„Heute“** (das ist ihr Start;
  `viewShop` in `ansichten/heute.mjs`) – nach den Warenbestellungen und den roten Problemen, vor den Mustern, nur
  wenn etwas ansteht (kompakt: erste 5 Karten, der Rest hinter „n weitere“; leer oder lädt = kein Abschnitt).
  Je Karte: niemand zuständig → „Übernehmen“; bei mir → „Ich bin dran“ + „Abgeben“ (Akzentrand); bei anderem → „<Name>
  ist dran“ + „Übernehmen“. Sortierung: eigene, freie, fremde (jeweils älteste zuerst). Die Liste wird alle 60 Sekunden
  neu geholt (beim Zeichnen), damit Übernahmen der Kollegen sichtbar werden. Der Name ist der Anzeigename des
  Dashboard-Benutzers, wie ihn die Sitzungszeile zeigt.
- **„Einkauf klären“ nur bezahlte:** `einkaufOffenErgebnis()` in `operations/lib/einkauf-offen.mjs` filtert auf das Feld
  `bezahlt` der aufbereiteten Bestellung (Quelle `displayFinancialStatus` des Exports): `PAID` und `PARTIALLY_REFUNDED`
  zählen (dieselbe Regel wie „neu bezahlt“ im Sekretär-Bericht und die Ampel der Bestellübersicht), `PENDING`,
  `AUTHORIZED`, `PARTIALLY_PAID`, `REFUNDED`, `VOIDED` und `EXPIRED` nicht. Kostenlose Bestellungen führt der Export als
  `PAID`, sie bleiben. Gilt für Freigabe-Liste, Sekretär-Befund „Einkauf offen“ und damit die Stand-Datei (eine Funktion).
  Trägt keine Bestellung einen Zahlstatus (alter Export), gilt das alte Verhalten (alle offenen): `hinweis` in der
  Rückgabe, die Quelle „Einkauf“ steht auf `ok: false` mit dem Hinweis, und der Sekretär meldet einen Befund
  „Einkauf: Zahlstatus fehlt im Export …“ – kein stilles Leeren.

- **Sendungswächter (09.12.2026):** Quelle `sendung` („Sendung prüfen“, auch für Mitarbeiter): verschickte GLS-/GEL-Sendungen
  mit überschrittener Laufzeit oder Problem laut Dienst, aus dem Journal des Mac-Dienstes (`operations/lib/sendungswaechter.mjs`,
  `operations/README.md` „Sendungswächter“). Nur Dienst, Sendungs- und Vorgangsnummer; abhakbar (= zugestellt oder geklärt,
  nimmt die Sendung aus der Überwachung). Ohne Journal bleibt die Quelle still; ein Lauf älter als 72 Stunden gilt als zu alt.
- **Bestell-Nachlauf und Nachträge (04.12.2026):** zwei weitere Quellen. „Bestell-Nachlauf“ (`quelle: nachlauf`, auch
  Mitarbeiter, nicht abhakbar) liest `sekretaer/nachlauf.json`; die schreibt nur der Dashboard-Dienst
  (`api.nachlaufSchreiben()`, Zeitgeber in `scripts/serve-dashboard.mjs`, alle 15 Minuten) aus `leiteTodosAb()` –
  Arten `keine_bestaetigung`, `ab_abweichung`, `liefertermin`, `nachhaken` (nur Rot). Die Datei trägt nur
  Vorgangsnummer, Art, Datum, Stufe und einen internen Link. „Ausschreibungs-Nachträge“ (`quelle: nachtrag`, nur
  Inhaber, abhakbar) zeigt öffentliche Änderungen aus `ausschreibungen/nachtraege.json` (schreibt der Suchlauf) und je
  Woche eine Erinnerung ans Portal für Ordner mit Status „bieten“/„in-arbeit“ (Kennung mit dem Montag der Woche, darum
  kommt sie nach dem Abhaken in der nächsten Woche wieder).
- **Belege im Bestell-Nachlauf und Klartext je Karte (04.12.2026):** Wäre eine Bestellung „Lieferung überfällig“ (`verzug`)
  oder „Liefertermin überschritten“ (`termin`), schaut `nachlaufEintraege()` in die Belegzeilen des Control Centers
  (`belegZeilen`, dieselbe Zuordnung wie der Belegabgleich: nur sichere/bestätigte Belege, je Bestellung und Lieferant).
  Hat der Lieferant zu **allen** bestellten Positionen einen Lieferschein oder eine Rechnung, deren Datum am oder nach dem
  Bestelltag der Position liegt, entsteht stattdessen die Art `geliefert` (zusätzlich `belegArt`, `belegDatum`; `seit` = Belegdatum,
  Stufe gelb). Ein Avis zählt nicht, eine AB auch nicht; bei zwei Lieferanten, von denen nur einer geliefert hat, bleibt
  es beim Verzug. Ohne geladene Belege (`belegZeilen === null`) ändert sich nichts. Grund des Fehlers: `abgleich()` gab je
  Zeile nur `ab`, `lieferschein` (auch Avis) und `storno` heraus – eine Rechnung des Lieferanten kam in den Belegzeilen
  gar nicht vor, und die Ableitung von „Verzug“ liest Belege ohnehin nicht. Jetzt trägt die Zeile `rechnung`.
  Die Karte heißt „Lieferant hat geliefert – Bestellung abschließen“ (Zusatz „#1234 · Rechnung vom 13.11.“, Knopf „Auftrag
  öffnen“ zu Bestellen > Je Auftrag). Einen Abschließen-Knopf gibt es bewusst nicht: „Erledigt“ und „raus“ buchen in Shopify,
  „Ware angekommen“ gilt für alle Positionen und wird bei Direktversand und Lagerware abgelehnt. Jede Karte der Freigabe-Liste
  trägt `klartext` (ein fester Satz je Art, `klartextFuer()` in `operations/lib/freigabe-liste.mjs`, Datum aus `seit`); der
  Knopf „Ich kümmere mich“ (früher „Übernehmen“) trägt nur den Namen ein, API-Namen unverändert.
  **Belege zuordnen:** `klassifiziere()` erkennt „Faktura“ als Rechnung, eine reine Gutschrift/Kreditnote als `beleg`;
  `referenzen()` liest `#<3–8 Ziffern>` aus Anhangsnamen (`refs.anhangNummern`); `operations/lib/lieferbeleg-archiv.mjs`
  verbindet über die Gmail-Mail-ID (`manifest.json` des Belegarchivs = Schlüssel in `belege.json`) und liest Bestellbezug
  aus der ZUGFeRD-XML (`refs.archivNummern`, nur im Speicher). `ordneZu()` behandelt alle drei Fundorte gleich streng
  (exakte Nummer, Lieferant passt = sicher). Beim Lesen (`einkaufBelege`) werden gespeicherte Einträge neu bewertet
  (`neuBewertet`); `lieferbelege-neu-bewerten.mjs` schreibt das dauerhaft (Trockenlauf Standard).

## Versand vorbereiten (Inhaber 06.12.2026, Stufe 1 ohne neue Zugänge)

Alles, was Zeit kostet, steht fertig da; der Mensch macht nur den letzten Klick im Versandportal. Regeln und Daten in
`operations/lib/versand-vorbereitung.mjs` (Tests `operations/tests/versand-vorbereitung.test.mjs`), Anzeige im Reiter
**Einkauf › Versand** (`ansichten/einkauf/versand-vorbereiten.mjs`).

- **GLS über easyConnect (seit 09.12.2026, hinter Schalter):** Mit `glsEasyConnect: true` in der privaten
  `versandkosten/portale.json` entfällt bei GLS der Kopierblock. easyConnect importiert die Bestellungen selbst aus
  Shopify und schreibt die Paketnummer dorthin zurück; die Karte liest sie aus dem Bestellmodell (`auftrag.sendungen`)
  und zeigt „Label erstellt“ getrennt von „verschickt“. Eingetragen wird erst bei der Übergabe an GLS. Es gibt nur
  einen Schreiber der Shopify-Sendung: Hat easyConnect gebucht, findet der Schritt „raus“ nichts Offenes mehr
  („bereits“) und schreibt nur den lokalen Stand. Der Schalter bleibt aus, bis der Labeltest belegt ist
  (`docs/weiterentwicklung/versand-schnittstellen.md`, Abschnitt 7).

- **Kandidaten:** Ware, die wir selbst verschicken (Lieferweg „über uns“ oder „aus Lager“) und die angekommen bzw.
  zugeschnitten ist (Schritt „geliefert“, noch nicht „raus“). Nicht dabei: Testbestellung, storniert, Abholung im Laden
  (`versandart`), reine Muster (Packstation), Hersteller-Direktlieferung und Kettler-Ware (eigener Dialog „Kettler &
  Versand“). „Bald“ = Lagerware, die noch zugeschnitten wird. Je Bestellung eine stabile Kurznummer `V<n>`.
- **Wegvorschlag** (`empfehleWeg`): Packstation/Postfiliale → DHL; vollständige Packmaße und Tarif → günstigster
  zulässiger Dienst aus dem GLS/GEL-Vergleich (`berechneVersand`, Dieselwert fortgeschrieben, Summe über die Packstücke),
  nichts zulässig → Spedition; sonst nach Länge/Gewicht (über 200 cm oder 40 kg nicht GLS, über 610 cm oder 100 kg
  Spedition); keine Länge → kein Vorschlag. Packwerte aus der Packhilfe (Lexikon, ohne Verpackung) oder aus dem Fertigmaß
  (kurze Seite + 2 cm); was fehlt, steht als „bitte messen“. Beträge sehen nur Inhaber und Notzugang.
- **Unterlagen:** GLS/DHL: Kopierblock (Empfänger, Anschrift, Telefon für Avis, E-Mail, Gewicht, Maße, Anzahl, Referenz,
  Fehlendes als „FEHLT“). GEL/Spedition: Auftragstext (Abholung Laden, Empfänger, Packstücke, Avis, Wunschtermin = nächster
  Werktag, Referenz); mit `auftragsmail` in `versandkosten/portale.json` legt der Dienst ihn als Gmail-Entwurf ab
  (`entwurfAblegen`, höchstens 3 je Lauf, derselbe Stand nie zweimal, **nie senden**).
- **Je Sendung höchstens ein Auftragsweg:** `gelAuftragsweg` (`operations/lib/gel-portal.mjs`) entscheidet für Karte,
  Knopf, Entwurf und Bericht. Ist das GEL-Portal eingeschaltet, die Sendung schon dort oder der Stand unklar (Datei
  kaputt oder verschwunden), gibt es keinen Auftragstext und keinen Entwurf; die Karte nennt den Grund. Liegt schon ein
  Entwurf, lädt `gelLauf` nichts hoch und meldet es einmal per Telegram, bis ein Mensch entschieden hat. Ob der Dienst
  eine Sendung anlegt, sagt allein seine Kandidatenliste (`_gelKandidaten`): Was er auslässt (älter als 90 Tage, zu
  groß), behält Auftragstext und Entwurf. Hält eine Störung den Upload auf, steht sie auf Karte und im Bericht.
  Ein kopierter Auftragstext (`textKopiert`) sperrt wie ein Entwurf. Aufheben kann nur ein Mensch: Knopf auf der Karte
  mit Rückfrage (`versandMailAufheben`), Vermerk mit Name und Zeit in `mailAufgehoben`. Er wirkt nur auf die Mail-Sperre,
  nicht bei unklarem Stand oder angelegter Sendung. Kopieren auf einer veralteten Seite: Der Server antwortet mit
  `warnung`; liegt die Sendung schon im Portal, entsteht keine neue Mail-Spur.
- **Sendungsnummer zurück:** Karte (Feld → `POST /api/einkauf/auftragsstatus`, Schritt „raus“ mit Nummer, Dienst und
  Kundenmail, doppelte Nummer wie im Dialog nur nach Bestätigung) oder Telegram: `erkenneVersandBefehl` versteht „V3 GLS
  12345678901“, „#1271 GEL 1234“, „V3 Spedition 777“, „V3 abgeholt“; `merkeVersandBefehl` legt ihn in
  `sekretaer/versand-befehle.json` (Schreiber: nur der Telegram-Abholer). Der Dashboard-Dienst holt die Befehle jede Minute
  (`api.versandVorbereitungNachziehen()`, Zeitgeber in `scripts/serve-dashboard.mjs`) und bucht über
  `auftragsSchrittSetzen` – einziger Schreiber von `auftragsstatus.json` bleibt der Dienst.
- **Keine Doppelbuchung:** Journal in `sekretaer/versand-vorbereitung.json` (Schreiber: nur der Dienst): „läuft“ wird vor
  dem Buchen geschrieben, jeder Befehl wird höchstens einmal angefasst; gleiche Nummer an der Bestellung bucht nicht noch
  einmal; nur bereite Positionen (Teilversand, Eigenleistung erst mit der letzten Ware). „Unklar“, „Shopify hat nicht
  gebucht“ und „abgelehnt“ werden nie automatisch wiederholt – Rückmeldung per Telegram, dann „In Shopify nachbuchen“.
- **Bericht:** `versandFuerBericht(privat, jetzt)` liest nur den Schnappschuss des Dienstes (älter als 30 Minuten: leer,
  `veraltet`) und liefert `{ heute, wartet, gebucht }`; Zeilen ohne Namen und Adressen („V3 · #1271 · 2 Rollen 4 m ·
  Vorschlag GEL (Länge 400 cm) · Entwurf liegt bereit“). `formatiereVersandBericht` baut die Textzeilen für das Bündel.


### Abhaken per Telegram (08.12.2026)

Gleiche Bauart wie die Sendungsnummer per Telegram: ablegen außerhalb, eintragen nur im Dashboard-Dienst.

- **Eingang:** `operations/lib/abhaken-befehle.mjs`. Der Abholer erkennt feste Sätze ohne KI (`erkenneAbhaken`: „#1285
  bestellt“, „ist da“/„angekommen“, „Kunde informiert“, „nachgefasst“, „abhaken“/„erledigt“, „Haken weg“; die ganze
  Nachricht muss aus Befehlen bestehen, ein „?“ macht sie zur Frage). Freie Sätze löst der KI-Lauf `sekretaer-frage` auf
  und ruft `sekretaer-antwort.mjs abhaken --id <Frage> --bestellung <Nr.> --aktion <Aktion>`. Beide schreiben nur
  den Ordner `sekretaer/abhaken-befehle/`, je Befehl eine Datei (`merkeAbhaken`, Kennung aus Herkunft und Position,
  exklusiv per `link()` angelegt): zwei Schreiber können sich nie überschreiben, dieselbe Nachricht zweimal ergibt keinen
  zweiten Befehl.
- **Eintragen:** `api.abhakenNachziehen()` – Zeitgeber jede Minute und `watchFile` auf den Eingang in
  `scripts/serve-dashboard.mjs`. Schritte über `auftragsSchrittSetzen` (Akteur „Abhaken (Telegram)“, Notiz „per
  Telegram“), der Haken über `bestellungAbhaken`; dieselben Regeln und Ablehnungen wie bei den Knöpfen. Journal
  `sekretaer/abhaken-journal.json` (Schreiber: nur der Dienst) nach jedem Befehl, danach wird die Befehlsdatei entfernt;
  jeder Befehl genau einmal, Fehler werden gemeldet, nie wiederholt. Rückmeldung per Telegram („Control Center: ✓ …/✗ …“)
  getrennt von der Buchung: sie bleibt im Journal offen (`gemeldet: false`), bis Telegram sie angenommen hat.
- **Nicht per Telegram:** „raus“, „Erledigt“ und die Muster-Ergebnisse („kein Interesse“, „Kunde hat bestellt“, „Kunde
  hat Muster“) – sie buchen in Shopify.


### Mails senden per Telegram (08.12.2026)

Der Sekretär sendet Mails nur nach Ja des Inhabers zu genau dieser Mail (Muster wie der Bestell-Assistent).

- **Weiterleiten an den Laden (w-661, 10.12.2026):** `sekretaer-antwort.mjs weiterleiten --id <Frage> --mail <Gmail-ID>`
  legt einen Vorschlag mit `quelle: "weiterleitung"` an (`operations/lib/sekretaer-weiterleiten.mjs`). Empfänger ist nur
  `verkaufAn` aus `rechnungspruefung/einstellungen.json` (nur eigene Domains), beim Anlegen und vor dem Senden neu gelesen;
  die Originalmail hängt unverändert an; `weitergeleitet` im Mail-Journal sperrt jede Mail nach dem ersten Versand.
- **Vorschlag:** `sekretaer-antwort.mjs mail --id <Frage> --datei <Text> (--antwort-auf <Gmail-ID> | --bestellung <Nr.>)`
  (KI-Lauf `sekretaer-frage`, Wache-Freigabe). Den Empfänger bestimmt das Skript: Kopfzeilen der Mail per IMAP nur lesend
  (`mitNurLesen` → `sucheId`; Antwort-an vor Absender, nie `@teppich-paradies.net`, nie automatische Absender) bzw. die
  Kundenadresse aus `orders.json`. Textregeln `versandTextFehler` (`routine-wache.mjs`). Ablage
  `sekretaer/mails/vorschlaege/M<n>.json`, exklusiv angelegt; Nummern nie wiederverwendet (`zaehler.json`). Telegram
  zeigt die Vorschau geschwärzt mit Knöpfen `mail:<nr>:<id>:ja|nein` (die Kennung macht alte Knöpfe wirkungslos).
- **Entscheidung:** Abholer erkennt „M3 ja/nein/nochmal/zeigen“ und die Knöpfe (`erkenneMailBefehl`, `leseMailKnopf`) und
  legt je Entscheidung eine Datei in `sekretaer/mails/entscheidungen/` ab. „M3 kürzer“ ist kein Befehl, sondern eine
  Frage an die KI: `vorschlag --nr M3` zeigt ihr den alten Text, `mail --ersetzt M3` legt die neue Fassung mit
  Empfänger und Verlauf des alten an; ein neuerer Vorschlag zum selben Ziel ersetzt den alten.
- **Senden:** nur `api.mailsNachziehen()` im Dashboard-Dienst (`watchFile` auf die Entscheidungen, sonst jede Minute):
  `sendet` ins Journal `sekretaer/mails/journal.json`, dann SMTP (`smtp.mjs`, In-Reply-To/References), dann
  `gesendet`. Ablehnung des Servers vor der Übergabe (`sicherNichtGesendet`) → `fehler`, „M3 ja“ versucht erneut;
  sonst `unklar` (ebenso ein verwaistes `sendet` nach Absturz), nie automatisch erneut, nur „M3 nochmal“. `verworfen`
  ist endgültig. Fehlertexte des Servers gehen nur geschwärzt nach Telegram. Vorschläge gelten 72 Stunden. Rückmeldung bleibt im Journal
  offen, bis Telegram sie angenommen hat.


### Lieferzeit angefragt (08.12.2026, #2803)

Waren-Bestellungen tragen optional die Markierung „Lieferzeit angefragt“ mit Weg (`direkt`, `zu_uns`, `beide`),
optionaler Antwort (höchstens 200 Zeichen), Zeitpunkt und Setzer. Ablage nur lokal in
`$TP_PRIVAT_DIR/lieferzeitanfragen.json` (`operations/lib/lieferzeitanfragen.mjs`: atomar, „last write wins“ je
Bestellung, beschädigte Datei wirft). `kundenBestellungen()` liefert je Zeile `lieferzeitAnfrage`; geschrieben wird
nur per POST `/api/kunden/lieferzeit-anfrage` (in der `write`-Liste: Rolle „lesen“ 403). Ergänzen behält den
ursprünglichen Zeitpunkt, damit die Tage seit der Anfrage weiterzählen. Reine Anzeige, ändert keine Ampel und
nichts in Shopify.

## Kennzahlen › „WhatsApp-Dolmetscher“ (09.12.2026)

- **Frage:** Kommen die Aufträge der Verkäufer beim Abholer an, und kommen seine Antworten zurück? Die Karte
  steht auf Kennzahlen (Insights, nur Inhaber) gleich unter dem Systemzustand, weil sie wie dieser nur bei
  einer Störung Handeln verlangt.
- **Quellen (nur lesend):** `launchctl list` für den Dienst `net.teppich-paradies.whatsapp-dolmetscher`;
  `$TP_PRIVAT_DIR/whatsapp/dolmetscher-protokoll.jsonl` (nur die letzten 256 KB, neueste 10 Vorgänge,
  unlesbare Zeilen werden gezählt und genannt); Vorlagenstatus (`laden_auftrag_tr`, `laden_antwort`) bei Meta
  über `vorlagenStatus()` mit dem Zugang aus `whatsapp/zugang.json`. Der Zugang bleibt im Server; die Antwort
  enthält nur Klartext. Der Vorlagenstatus wird 10 Minuten gemerkt (nach einem Fehler 1 Minute) und fehlt bei
  Fehlern einfach.
- **Endpunkt:** `GET /api/dolmetscher/stand`, nur Inhaber (`NUR_INHABER`), nicht in der `write`-Liste. Aufbereitung
  in `docs/ai-dashboard/lib/dolmetscher.mjs`, Darstellung in `ansichten/insights/dolmetscher.mjs`.
- **Auffällig wird nur:** Dienst nicht geladen oder steht still (rote Zeile), abgelehnte oder abgeschaltete
  Vorlage (rot), pausierte oder beanstandete Vorlage (bernstein), Vorgang mit Fehler (Grund in Klartext, rot).
  Ohne Protokoll steht der Leerzustand; lässt sich `launchctl` nicht lesen, steht „nicht feststellbar“ (kein Alarm).
- **Test:** `tests/dolmetscher-karte.test.mjs` (Aufbereitung, API mit Wegwerf-Ordner, Rollen, Darstellung).

## Dolmetscher als eigener Menüpunkt (14.12.2026)

- Die Karte „WhatsApp-Dolmetscher“ liegt nicht mehr auf Kennzahlen (die Seite steht nicht im Menü), sondern auf der eigenen Seite `#/dolmetscher` (`ansichten/dolmetscher.mjs`). Menüpunkt „Dolmetscher“ unter „Weitere Bereiche“, `data-nur-inhaber`; Route in `kern/router.mjs` (`ANSICHT_ROLLEN`, `bekannt`), Seitentitel in `kern/render.mjs`, Suchpalette `bausteine/palette.mjs`.
- Die Karte und ihre Daten (`GET /api/dolmetscher/stand`) bleiben unverändert in `ansichten/insights/dolmetscher.mjs`; `ensureDolmetscher()` zeichnet die Route `dolmetscher` neu. Auf Kennzahlen entfällt die Karte, damit sie nur einmal vorkommt.

## Dolmetscher: Kollegen schreiben dem Abholer (14.12.2026)

- **Zweck:** Alle Kollegen haben denselben Login. Auf `#/dolmetscher` wählt man „Von“ (Verkäufer aus `absender.verkaeufer` der privaten Stammdaten, das Gerät merkt sich die Auswahl), schreibt höchstens 500 Zeichen und drückt „An <Rufname> senden“. Der Abholer bekommt sie von der Firmen-WhatsApp-Nummer wie bisher die Aufträge der Verkäufer (gekürzt auf Deutsch und Türkisch, mit Bitte, Danke und Absender). Seine Antwort steht danach im Verlauf unter der Nachricht. Namen kommen nie aus dem Repository, nur über `/api` aus `$TP_PRIVAT_DIR`.
- **Aufbau (ein Schreiber je Datei):** Das Dashboard schreibt nur in den Postausgang `whatsapp/dolmetscher-postausgang.jsonl` (eine Zeile je Nachricht, nur anhängen; selten aufräumen, nie bei kaputter Zeile). Der Dolmetscher-Dienst (`operations/scripts/whatsapp-dolmetscher.mjs`, `postAbarbeiten()`) liest ihn alle 5 s und verarbeitet jede Nachricht wie einen Auftrag per WhatsApp (gemeinsamer Weg `sendeAuftrag()`: Übersetzung, 24-Stunden-Fenster oder Vorlage, Zustand `auftraege` mit `postId`). Das Ergebnis steht im Protokoll `dolmetscher-protokoll.jsonl` mit `postId`; die Antwort des Abholers wird dem gewählten Absender zugeordnet (Zitat, sonst jüngster Auftrag) und trägt dieselbe `postId`. Aus dem Webserver geht nie etwas direkt raus. Der Verkäufer bekommt bei Nachrichten aus dem Dashboard keine WhatsApp-Bestätigung (Zustellung und Fehler stehen im Verlauf); die übersetzte Antwort geht wie bisher an seine Nummer (außerhalb des 24-Stunden-Fensters als Vorlage `laden_antwort`).
- **Schutzregeln:** Absender muss aus den Stammdaten stammen; leerer Text, ohne Absender, über 500 Zeichen und kaputte ID werden mit Klartext abgewiesen. Doppelklick: Sperre im Frontend, dazu Wiederholungs-ID je Nachricht (dieselbe ID legt nichts doppelt an; jede Änderung an Text oder Absender gibt eine neue). Der Dienst merkt sich jede ID vor dem Senden (`verarbeitet`), also nie doppelt. Rückstau: Eine Nachricht, die älter als 15 Minuten ist, wird nie gesendet (Protokoll „zu alt“, Verlauf „nicht zugestellt“). Läuft der Dienst nicht, wird die Nachricht gar nicht erst gespeichert (503 mit Klartext); drei unabgeholte Nachrichten sind ein Stau (429). Im Testbetrieb (`absender.dolmetscherTest`) geht alles an den Testempfänger, die Seite sagt das.
- **Endpunkte:** `POST /api/dolmetscher/senden` (in der `write`-Liste: Rolle „lesen“ 403, Mitarbeiter und Inhaber 200, Fehler über `apiFehler()`), `GET /api/dolmetscher/verlauf` (alle Rollen; Absenderliste, Rufname, Verlauf der letzten 15 Nachrichten mit Antworten, Dienstzustand). `GET /api/dolmetscher/stand` (Dienstkarte, Meta-Vorlagen, Fehlerdetails) bleibt `NUR_INHABER`. Mitarbeiter sehen bei Fehlern nur „Bitte <Rufname> direkt anrufen“, der Inhaber den Klartext des Dienstes.
- **Oberfläche:** Menüpunkt „Dolmetscher“ ohne `data-nur-inhaber`, `ANSICHT_ROLLEN` ohne `dolmetscher`. Formular wird beim Nachladen nie neu gezeichnet (nur Status und Verlauf), Nachladen alle 20 s, bei wartenden Nachrichten alle 5 s, nur solange die Seite offen ist. Die Dienstkarte darunter zeigt nur der Inhaber. Stile `stile/dolmetscher.css` (nur Tokens).
- **Dateien:** `operations/lib/dolmetscher-postausgang.mjs` (Postausgang, Prüfung, Absender), `docs/ai-dashboard/lib/dolmetscher.mjs` (`verlaufAus`), `ansichten/dolmetscher.mjs`, `scripts/dashboard-api.mjs` (`dolmetscherVerlauf`, `dolmetscherSenden`). Tests: `operations/tests/dolmetscher-postausgang.test.mjs`, `docs/ai-dashboard/tests/dolmetscher-nachricht.test.mjs`.
- **Nach dem Merge:** Der Dolmetscher-Dienst (`net.teppich-paradies.whatsapp-dolmetscher`) muss neu starten, sonst holt er den Postausgang nicht ab (der Automat `betrieb:nachziehen` startet ihn bei Änderungen in `operations/` mit). Das Dashboard zeigt vorher gespeicherte Nachrichten nach 15 Minuten als „nicht zugestellt“.

**Ladenpost „Antwort vorschlagen“ (23.12.2026, Schalter, Vorgabe aus).**
- Schalter `$TP_PRIVAT_DIR/ladenpost-ki.json` `{"aktiv": true}` (`kiSchalter` in `operations/lib/ladenpost-ki.mjs`). Aus:
  `post-ordner` ohne Feld `ki`, `post-entwurf` auf dem alten Weg (`ladenpost-entwurf.mjs`). An: `post-ordner` meldet
  `ki: { vorschlag: true }`, `post-entwurf` liefert `{ vorschlag, kurz, entwurf, heikel, spam, vorsicht, hinweise, pruefen, luecken }`.
- Faktenlage `operations/lib/ladenpost-ki-fakten.mjs` (je Zeile eine Art: firma, bestellung, eingang, kunde, verweis),
  Schutz `operations/lib/ladenpost-ki-schutz.mjs` (je Art, was sie belegen darf; Mailtext belegt nur Namen und Nummern;
  Öffnung/Schließung/Lieferpause müssen die Richtung des Fakts haben), Ansicht `docs/ai-dashboard/ansichten/post-ki.mjs`.
  Produktnamen aus `lexikon/produkte.json` (nur Titel, gemerkt je Stand), Lieferantennamen zur Laufzeit aus den Stammdaten und
  `lieferanten/weitere-namen.json` im Privatordner (nie als Liste im Repository). Fehlt eine der beiden Listen oder ist sie
  unvollständig: kein Vorschlag, kein Aufruf der KI, Meldung an den Mitarbeiter (`VorschlagGesperrt`).
- Notizen und Vermerke am Vorgang gehen nie an die KI und belegen nichts.
- Der Schutz fängt bekannte Muster ab (jede Zahl, jedes Datum, Zeitwörter, Nummern, Links, Produktnamen ohne wörtlichen
  Beleg), keine Vollständigkeit; der Mitarbeiter prüft. Lücken heißen „[… eintragen]“ und laufen über die vorhandene
  Sendesperre `offenerPlatzhalter`; ein von Hand getipptes „[…]“ sperrt nichts.
- Senden bei Text aus einem Vorschlag (`docs/ai-dashboard/lib/ladenpost-ki-senden.mjs`, Ansicht und Server gleich):
  Pflicht-Haken (`ki: { vorschlag, geprueft }` im Sendeaufruf) und Lücken in jeder Schreibweise. Der Server erkennt den
  Vorschlag auch ohne Flag an den Zeilen des letzten Vorschlags je Mail (im Speicher, höchstens 200; Anrede und
  Höflichkeitssätze zählen nicht) und meldet dann `kiHaken`, damit die Ansicht den Haken einblendet. Der Haken ist an jeder
  Mail mit Text aus einem Vorschlag zu sehen, auch in einer neuen Mail. Schalter aus: der Server prüft nichts davon.
- KI-Weg wie bisher: `frageClaude` (`claude -p` ohne Werkzeuge über die lokale Anmeldung, kein API-Schlüssel).

## Google-Suche (SEO) (24.12.2026)

- **Zweck:** `#/seo` (Menü „Weitere Bereiche“, nur Inhaber) zeigt, wie der Shop bei Google gefunden wird: Überblick, Rankingchancen (Filter nach Platzbereich), Doppelungen, Gewinner und Verlierer, Ruhezeiten. Keine Aufgaben, Haken oder Status; die Ansicht verweist auf Werkbank und Technik.
- **Daten:** `npm run seo:monitor` schreibt `$TP_PRIVAT_DIR/seo-monitor/auswertung.json` (Regeln `operations/lib/seo-monitor.mjs`, Ablauf `operations/README.md`, „SEO-Monitor“). `GET /api/seo/monitor` (`NUR_INHABER`) liest nur diese Datei und `ruhezeiten.json`; Alter der Daten und laufende Ruhezeiten rechnet der Server am Tag des Ansehens. Kein Abruf bei Google und keine KI aus dem Dashboard.
- **Öffentlich ist nur der Code:** GitHub Pages veröffentlicht `docs/ai-dashboard`. Dort liegt keine Datendatei; ohne lokalen Dienst gibt es kein `/api/*` und damit keine Zahlen. `tests/seo-ansicht.test.mjs` prüft beides und die Rollen.

## Bestelltext aus Angebot (23.12.2026, Schalter aus)

Reiter „Aus Angebot“ unter Bestellen: aus angenommenen Lexware-Angeboten je Lieferant ein Bestelltext zum Kopieren.
Kein Mailentwurf, kein Versand, kein Status, kein Schreibzugriff.

- **Text:** `operations/lib/bestelltext-angebot.mjs` übersetzt Angebotspositionen in Bestellpositionen und lässt den
  Text von der vorhandenen Bestellmail (`bestellmail` in `operations/lib/lieferanten.mjs`) bauen. Anrede,
  Kundennummer, Kettelmaß in der Referenz und Bestellmaß folgen damit denselben Regeln wie Shop-Bestellungen.
- **Kommission ist Pflicht (Inhaber 25.12.2026):** jede Laden-Bestellung trägt „AG<Nummer> <Kundenname>“
  (`ladenKommission`), in jeder Position und im Betreff, auf dem Kettler-Weg zusätzlich zur Referenz mit dem Kettelmaß.
  Fehlt eins davon am Angebot, gibt es keinen Bestelltext und keine Zeile zum Weiterschreiben, sondern den Grund.
  Shop-Bestellungen bleiben bei der Bestellnummer. Bestellt der Laden frei per Mail, Telefon oder Portal, kann das
  Programm nichts erzwingen; die Regel steht dafür in der Hilfe („Beim Lieferanten bestellen“).
- **Artikel:** nur über das Lexikon und nur eindeutig: Artikelnummer, oder Name plus Farb-/Qualitätsnummer, wobei
  jedes Wort und jede Nummer passen muss. Sonst „Unklar“ mit Grund und eine Zeile zum Weiterschreiben ohne
  Lieferant. Rollenware braucht volle Rollenbreiten, deren Fläche zur Angebotsmenge passt.
- **Unklar statt Text** auch bei: Artikelnummer und Farbe oder Warenart widersprechen sich, Maßteppich mit Sonderform
  oder ohne reine Kettelung, Maß als Bestellmaß bezeichnet, Teppichware in einem Angebot mit Ketteln als eigener
  Position (das Kettelmaß gehört in die Referenz). Fehlt etwas im Text, steht das als erster Hinweis.
- **Im Zweifel zeigen:** Nennt eine Arbeitsposition eine Ware, die nicht als eigene Position dasteht („Teppichboden X 012
  verlegen“), ist sie unklar. Ergibt ein Angebot „nichts zu bestellen“, steht es mit seinen Positionen eingeklappt unter
  der Liste (`ohneBestellung`), nichts fällt still weg. Ein Maßteppich geht nur zum Kettler, wenn nach Abzug von Maß,
  Artikel und Farbe jedes Wort, jede Zahl und jedes Zeichen bekannt ist (`KETTELWORT`), sonst unklar.
- **Reihenfolge** (`fuerAnsicht`): vollständig, teilweise, unklar; Angebote mit Lieferantenpost zur AG-Nummer ans Ende.
- **Anzeige:** Ein Abruf gilt eine Minute. Danach holt die nächste Ansicht neu; ausgeschaltet leert die geladenen Texte.
- **Schon bestellt?** Der Hinweis steht immer oben; liegt Lieferantenpost mit der AG-Nummer vor, steht er als Achtung davor.
- **Daten:** `$TP_PRIVAT_DIR/lexware-angebote/angenommen.json`, gefüllt mit `npm run -s angebot:bestelltext -- --ablegen`
  (Antworten von get_lexware_quotation auf stdin). Ohne Preise, Anschrift und Kontaktdaten, 60 Tage. Kein Dienst ruft das ab.
- **Schalter:** `"bestelltexte": true` in `$TP_PRIVAT_DIR/lexware-angebote/einstellungen.json`. Ohne ihn liefert
  `GET /api/einkauf/angebot-bestelltexte` nur `{ "aktiv": false, "angebote": [] }`, und der Reiter fehlt. Rolle „lesen“ bekommt immer 403.
