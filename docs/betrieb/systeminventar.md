# Systeminventar Betrieb (Stand 06.12.2026)

Öffentliche Fassung: Sie nennt Zweck, Takt, Abhängigkeiten und Folge bei Ausfall. Zugangsdaten
stehen hier nie, auch keine Fundorte einzelner Geheimnisse; die führt der Inhaber lokal. Das Notfallkonzept
dazu: [notfallkonzept.md](notfallkonzept.md). Regeln für den Betrieb: `operations/README.md`.

Alles läuft auf **einem** Mac mini (Benutzerkonto des Inhabers; LaunchAgents starten erst nach der Anmeldung,
der Mac meldet sich nach Stromausfall selbst an). Es gibt keinen zweiten Rechner.

## 1. Mac-Dienste (LaunchAgents `net.teppich-paradies.*`, 32 Stück)

Alle laufen aus dem Dienst-Checkout `~/tp-dashboard` (Zweig `dashboard-betrieb`). Protokolle liegen
unter `~/Library/Logs/teppich-paradies-<dienst>.log` oder im jeweiligen Ordner des Privatordners.
Zuständig für alle: Technik (Claude-Sitzung „Betrieb“, Mitarbeiter Shop & Technik); Entscheidungen: Inhaber.

| Dienst | Zweck | Takt | Hängt ab von | Folge bei Ausfall |
|---|---|---|---|---|
| `dashboard` | Control Center (Port 8001) | Dauerlauf | Node, Privatordner, `.env.local` | Büro ohne Übersicht; Kunden nicht betroffen |
| `social` | Social-Zentrale und Upload (Ports 8020/8021) | Dauerlauf | Social-Datenbank, Tailscale-Funnel | Monteur-Upload und Beiträge stehen |
| `sync` | holt Shopify-Daten ins Control Center | Dauerlauf | Shopify-Zugang | Zahlen und Bestellliste veralten |
| `datenstand` | prüft, ob `sync` frische Daten liefert | stündlich | `sync` | Veralten bleibt unbemerkt |
| `shopwache` | prüft den Shop (Stichproben, Störungen) | stündlich | Netz | Shop-Störung fällt später auf |
| `spiegel-waechter` | sucht fremde Spiegelseiten des Shops | täglich 07:10 | Netz | Kopien des Shops bleiben unentdeckt |
| `preisfilter` | gleicht Preisfilter-Daten ab | stündlich | Shopify | Filter und Preise laufen auseinander |
| `bestand-lieferant-i` | Bestandsabgleich eines Lieferanten | 6× täglich | Lieferantenseite | Bestandsangaben veralten |
| `angebote` | Abgleich Angebote ↔ Shop | täglich 00:00 | Lexware-Zugang | Angebotsquote veraltet |
| `auslauf` | prüft auslaufende Produkte | montags 04:00 | Shopify | Auslauf wird später gemeldet |
| `ausschreibungen` | Suche und Vorbereitungspaket für Ausschreibungen | montags 04:30 | Portale, Netz | Fristen werden nicht mehr als To-do geführt |
| `aufgaben` | Aufgabenwächter; **seit 25.12.2026 abgeschaltet** (Inhaber), Plist bleibt | – (vorher täglich 09:30) | Privatordner | Prüfbare Aufgaben und fällige Wiederholungen laufen nicht mehr von selbst, nur noch über den Knopf „Jetzt prüfen“ (Inhaber). Am 25.12.2026 betraf das keine Aufgabe |
| `nachfassen` | Muster-Nachfassmails | Mo–Sa 09:30 | Firmenpostfach (SMTP), Stoppliste | Keine Nachfass-Mails (sicherer Ausfall) |
| `gel-diesel` | trägt den Dieselzuschlag eines Spediteurs nach | montags/dienstags 09:30 | Netz | Versandtarife veralten |
| `fahrten` | holt die GPS-Fahrten des Vortags (nur lesend; erst nach Information der Monteure einschalten) | täglich 09:20 | GPS-Portal, Schlüsselbund | Fahrten fehlen für die Kalkulation |
| `google-antworten`, `google-bewertung` | Entwürfe und Monatsauswertung zu Google-Bewertungen | Mo–Sa 2× täglich / monatlich | Google-Zugang | Bewertungen bleiben unbeantwortet |
| `postfach`, `fehler-vorpruefung` | Lieferbelege, Service-Anfragen, Fehlermeldungen aus dem Postfach | alle 2 h / alle 15 min | Claude-Abo, Postfach-Zugang | Belege und Anfragen werden nicht erfasst |
| `postfach-entwuerfe` | Einordnung und Antwort-Entwürfe (sendet nie) | stündlich, Mo–Sa 7–19 Uhr | Claude-Abo, Postfach | Mails bleiben ohne Entwurf |
| `mail-entwuerfe` | legt Gmail-Entwürfe mit Anhang an (sendet nie) | alle 5 min | Postfach-Konnektor | Entwürfe fehlen |
| `sammeldatei` | SEPA-Sammeldatei für Lieferantenrechnungen | freitags (stündlich geprüft) | Belegarchiv | Zahlung wird von Hand gemacht |
| `auszug-telegram` | Kontoauszug per Nachricht abholen | alle 5 min | Messenger-Zugang | Zahlungsabgleich von Hand |
| `sekretaer` | Betriebsbericht aufs Handy | stündlich | Messenger | Keine Meldungen aufs Handy |
| `stand-datei` | erzeugt `STAND.md` (Betriebsstand für KI-Sitzungen) | stündlich | Privatordner | KI-Sitzungen sehen alten Stand |
| `ki-stand` | Kontingent und Werkzeugstand der KI | stündlich | Claude-Abo | Kontingent unbekannt |
| `zugaenge` | Zugangs-Wächter: prüft Anmeldungen nur lesend | täglich 08:00 | Netz | Abgelaufene Anmeldung fällt spät auf |
| `nachziehen` | zieht den Dienst-Checkout auf `main` nach (getestet, mit Rückweg) | alle 5 min | GitHub | Dienste laufen auf altem Code |
| `worktrees-aufraeumen` | entfernt gemergte Arbeitskopien | sonntags 04:30 | Git | Platte füllt sich langsam |
| `sicherung` | Tagesarchiv der lokalen Betriebsdaten | täglich 22:30 | Privatordner, Git | **Keine Wiederherstellung möglich** |
| `sicherung-ausser-haus` | verschlüsselte Kopie in einen Cloud-Ordner | täglich 23:00 | `sicherung`, gpg, Schlüssel | Bei Mac-Verlust ist alles weg |
| `social-lauf`, `social-takt` | Social-Redaktion täglich / Takt | 06:40 / alle 15 min | Social-Datenbank | Beiträge werden nicht veröffentlicht |

Stand der Läufe: `launchctl list | grep teppich-paradies` (Spalte 2 = letzter Exit-Code, 0 = gut) und
auf „Heute“ im Control Center.

## 2. Geplante Aufgaben der Claude-App und in der Cloud

- App-Aufgaben (rund 57 Ordner unter `~/.claude/scheduled-tasks`, davon rund die Hälfte aktiv) laufen
  **nur bei offener, angemeldeter App**. Wiederkehrende Aufgaben mit festem Betriebsbezug wurden
  nach und nach in Mac-Dienste verlegt; was in der App bleibt, ist Auswertung, Redaktion und Prüfung.
- Läuft eine Aufgabe als Zeitplan, gilt die Wochenlimit-Bremse (ab 85 % Wochenverbrauch laufen nur einmalige Aufgaben).
- Cloud: GitHub Actions (9 Workflows unter `.github/workflows/`: PR-Prüfung, Pages, Datenschutzprüfung,
  Feed- und Bildaufträge, Großhandels-Sync, Aufgabenautomation). Sie laufen ohne den Mac.

## 3. Checkouts und Repositorys

| Ort | Inhalt | Wo gesichert | Bemerkung |
|---|---|---|---|
| `~/teppich-paradies-shopify-ai` | Shop-Repository (Theme, Skills, Hooks, AGENTS.md), öffentlich | GitHub | Hauptcheckout nie bearbeiten, nur lesen; Arbeit in Worktrees |
| `~/tp-dashboard` | Dienst-Checkout, Zweig `dashboard-betrieb` | GitHub (gleiches Repository) | Von hier laufen alle Dienste; nie von Hand ändern |
| `~/tp-bestellungen` | weiterer Checkout desselben Repositorys | GitHub | ersetzbar |
| `~/Developer/tp-auftrags-app` | Auftrags-App der Monteure (Apps Script, Cloudflare) | privates GitHub-Repository (seit 09.12.2026, w-598) und Bundle im Tagesarchiv samt verschlüsselter Kopie | Push nicht automatisch: der neueste Stand ist oft nur im Bundle (≤ 24 h) |
| `~/Developer/tp-werkbank` | Spiegel der Werkbank | privates GitHub-Repository | Quelle ist die Werkbank selbst (claude.ai) |
| Gedächtnis-Vault (`~/.claude/projects/…/memory`) | Entscheidungen, Fallen, Vorlieben | privates GitHub-Repository und Bundle im Tagesarchiv | Sync beim Sitzungsstart und -ende |
| Privatordner `~/teppich-paradies-analyse` | alle lokalen Betriebsdaten | Tagesarchiv, verschlüsselte Kopie | nur auf dem Mac, nie in Git |

## 4. Datenquellen und führende Stelle

Bestellung, Produkt, Sendung = Shopify · Angebot = Lexware · Handwerksauftrag und Termin = Auftrags-App ·
Eingangsrechnung = Postfach/Belegarchiv · Zahlung Ausgang = Bank · Aufgaben und Status = Werkbank ·
Regeln = `AGENTS.md`. Lokal geführt, nur im Tagesarchiv gesichert: Auftragsstatus, Musterlager, Stopplisten,
Service-Anfragen, Lieferbelege, Fehlermeldungen, Social-Datenbank.

## 5. Konten und Zugänge (nur Art, kein Fundort, kein Wert)

| Konto | Wofür | Ablauf/Erneuerung |
|---|---|---|
| Claude-Abo | App-Aufgaben, Mac-Dienste mit KI | `claude auth login` am Mac |
| GitHub | Code, Workflows, Nachziehen | `gh auth login` am Mac |
| Apps Script / Cloudflare | Auftrags-App | `clasp login` am Mac |
| Shopify (Admin-Zugang, CLI) | Shop, Sync | Store-Anmeldung der CLI erneuern |
| Firmenpostfach (IMAP/SMTP, App-Passwort) | Nachfassen, Musterautomatik, Belege | App-Passwort im Postfachanbieter neu erzeugen |
| Gmail-Konnektor | Entwürfe, Einordnung | in der Claude-App neu verbinden |
| Lexware | Angebote | Zugang im Lexware-Konto neu erzeugen |
| Google (Ads, Search Console, Business Profile) | Werbung, Bewertungen | Anmeldung in Chrome |
| Tailscale | Fernzugriff, Upload-Funnel | Anmeldung, „Disable key expiry“ |
| Messenger-Bot | Meldungen aufs Handy | Bot neu anlegen |
| Cloud-Speicher | verschlüsselte Sicherungskopie | Konto des Inhabers |

Der Schlüssel der verschlüsselten Kopie liegt im Schlüsselbund des Mac und zusätzlich ausgedruckt im Tresor.
Der Zugangs-Wächter (`zugaenge`) meldet Claude, GitHub, Apps Script, Shopify CLI und das Postfach.
