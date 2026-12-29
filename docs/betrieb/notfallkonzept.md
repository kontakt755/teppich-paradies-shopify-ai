# Notfallkonzept Betrieb (Stand 06.12.2026)

Gilt für den einen Mac mini, auf dem Control Center, Dienste, Sicherung und Routinen laufen
([Systeminventar](systeminventar.md)). Ausführliche Befehle zur Wiederherstellung: `operations/README.md`,
Abschnitt „Ausfall des Mac mini“. Dieses Dokument ordnet nach **Szenario**: erkennen, sofort handeln,
auf einem neuen Mac wieder anlaufen. Geheimnisse stehen nie hier.

## Grundsätze

1. **Der Shop läuft ohne den Mac.** Shopify, Theme und GitHub sind Cloud. Ein Mac-Ausfall stoppt Büro-Automatik,
   Messungen und Mails, nicht den Verkauf.
2. **Was nur auf dem Mac liegt**, steckt im Tagesarchiv (22:30) und in dessen verschlüsselter Kopie außer Haus (23:00).
   Ohne diese beiden sind Auftragsstatus, Musterlager, Stopplisten, Service-Anfragen, Belege und der Quelltext
   der Auftrags-App weg.
3. **Zugangsdaten sind fast alle absichtlich nicht im Archiv.** Sie werden neu erzeugt (Tabelle unten), nie aus alten Dateien kopiert.
   Ausnahmen stehen in `SICHERUNGSPFADE` (`operations/scripts/sicherung.mjs`), z. B. der Zugang für die Daten von Lieferant A und die
   Upload-Zugänge der Social-Zentrale: deshalb gehört das Tagesarchiv wie die Zugänge selbst behandelt (nie unverschlüsselt weitergeben).
4. **Anmelden macht der Inhaber** (Passwort, Code, Zustimmung). Technik bereitet alles vor und nennt den einen Handgriff.
5. **Nach jedem Szenario:** Prüfliste „Nach einem Neustart prüfen“ in `operations/README.md` durchgehen,
   dann auf „Heute“ im Control Center kein rotes To-do.

## Erreichbarkeit: wer macht was

| Rolle | Aufgabe im Notfall |
|---|---|
| Inhaber | entscheidet, meldet an (Passwort/Code), holt den Schlüssel aus dem Tresor |
| Vertretung: Mitarbeiter Technik | vertritt den Inhaber bei Urlaub oder Krankheit in allen drei Punkten: entscheiden, anmelden, Schlüssel aus dem Tresor holen (Entscheidung Inhaber 29.12.2026) |
| Technik (Mitarbeiter Shop & Technik, Claude-Sitzung) | diagnostiziert, bereitet vor, stellt Dienste wieder her |

## Szenario 1: Der Mac fällt aus (Defekt, Diebstahl, Wasser, Totalverlust)

**Erkennen:** Control Center nicht erreichbar; keine Meldungen aufs Handy; „Heute“ fehlt; Shop-Wache schweigt.
Der Shop selbst ist online.

**Sofort (erste Stunde):**
1. Prüfen, ob es nur Strom/Netz ist: Mac anschließen, anmelden (LaunchAgents starten erst nach der Anmeldung; laut Betriebshandbuch meldet sich der Mac nach Stromausfall selbst an).
2. Ist der Mac verloren: Zugänge sperren, bei denen ein Diebstahl Schaden macht (GitHub-Sitzung, Shopify-Zugang,
   Postfach-App-Passwort, Messenger-Bot, Lexware). Reihenfolge: Postfach, Shopify, GitHub, Rest.
3. Kunden-Mails: Nachfassen und Musterautomatik stehen still. Das ist sicher. Offene Muster- und Montagefälle
   aus Shopify und Postfach von Hand verfolgen.

**Wiederanlauf auf einem neuen Mac** (Dauer geplant: ein halber Tag, ohne Anmeldehürden):
1. Mac einrichten, gleicher Benutzername wie vorher (die Dienst-Plists enthalten absolute Pfade).
2. Homebrew, Node, `gnupg`, `gh`, Tailscale, Claude-App installieren; GitHub und Claude anmelden (Inhaber).
3. Archiv holen: neueste Datei aus dem Cloud-Ordner `*.tar.gz.gpg` laden. Entschlüsseln mit dem **gedruckten Schlüssel**
   (der Schlüsselbund des alten Macs ist weg):
   ```
   gpg --output <datum>.tar.gz --decrypt <datum>.tar.gz.gpg
   ```
4. Weiter nach `operations/README.md` „Wiederherstellen nach einem Ausfall“, Schritte 2–7
   (Code klonen, Daten und Social-Datenbank zurückspielen, Repositorys aus den Bundles, Zugänge neu, Dienste laden, Tailscale).
5. **Auftrags-App:** privates GitHub-Repository `tobiaski737-coder/tp-auftrags-app` (seit 09.12.2026, Werkbank w-598) klonen; ist das Bundle neuer, aus dem Bundle klonen und den Stand dorthin pushen.
6. **Schlüssel wieder in den Schlüsselbund:** `--schluessel-anlegen` legt einen neuen an; er gilt nur für künftige Kopien.
   Alte Kopien bleiben mit dem alten Schlüssel lesbar, ihn also im Tresor behalten.

**Verlustfenster:** bis zu 24 Stunden Daten (Archiv 22:30, Kopie 23:00); uncommittete Änderungen in Arbeitskopien
und die Git-Einstellungen sind nicht im Bundle. Außer Haus liegen die letzten 14 Tageskopien. Vorbereitet, aber aus, bis der Inhaber
entscheidet: je Monat die erste Kopie für 12 Monate (Unterordner `monatlich/`, Einstellung `TP_SICHERUNG_MONATSKOPIE=1`);
damit ließe sich ein still beschädigter Stand bis zu einem Jahr zurückholen, Kundendaten lägen dann aber so lange außer Haus.
Klemmt der Upload in die Dropbox, meldet der Lauf das jede Nacht; Kopien wachsen dann bis zur doppelten Frist (28 Tage),
die letzte bestätigte Kopie wird nie gelöscht.

**Mailprogramm im Laden:** Die Ladenpost läuft im Control Center und fällt mit dem Mac aus. Rückfall am Laden-PC ist das
Webmail des Postfach-Anbieters (Lesezeichen am Laden-PC, Anmeldung mit dem gewohnten Zugang); damit lesen und beantworten,
bis das Control Center wieder läuft. Outlook erst abschalten, wenn dieser Rückfall am Laden-PC einmal ausprobiert ist.

## Szenario 2: Die Platte ist voll

**Erkennen:** Control Center zeigt rot „Mac mini: Speicher …“; Dienste schreiben Fehler („ENOSPC“);
Sicherung meldet „mit Fehler beendet“. Gemessen am 06.12.: 460 GB, 130 GB frei; der Privatordner belegt rund 115 GB
(Bilder, Lieferantendaten), die Tagesarchive 2,3 GB.

**Sofort:**
1. `df -h /` und `du -sh ~/teppich-paradies-analyse/* | sort -rh | head`.
2. Zuerst entbehrliches, nachholbares löschen: Arbeitskopien (`npm run -s worktrees:aufraeumen`), Bilder-Zwischenstände
   im Privatordner, alte Protokolle. **Nie** `sicherungen/`, `*.json`-Stände, Datenbanken oder Bundles anfassen.
3. Danach `npm run daten:sichern` einmal von Hand, damit der Stand wieder heute ist.

**Wiederanlauf:** Dienste, die an voller Platte scheiterten, laufen im nächsten Takt allein. Datenbanken
(Social) auf Unversehrtheit prüfen (`PRAGMA integrity_check`). Dauerlösung: Bilder-Rohdaten auf ein
verschlüsseltes externes Laufwerk auslagern.

## Szenario 3: Anmeldung abgelaufen (Claude, GitHub, clasp, Chrome)

**Erkennen:** Der Zugangs-Wächter (täglich 08:00) setzt den Zugang auf „rot“; Mac-Mitteilung; Werkbank-Eintrag
`wartet-inhaber`. Zeichen im Betrieb: KI-Dienste enden mit „Anmeldung“ im Protokoll, `git push` verlangt Zugang,
`clasp push` scheitert, Chrome-Sitzungen (Shopify-Admin, Ads, Meta) fragen nach Anmeldung.

**Sofort** (der Inhaber, am Mac im Terminal, je ein Befehl):
| Zugang | Handgriff |
|---|---|
| Claude | `claude auth login`, im Browser bestätigen |
| GitHub | `gh auth login`, Code auf github.com/login/device eingeben (geht am Handy) |
| Apps Script (clasp) | in `~/Developer/tp-auftrags-app`: `npx clasp login`, bestätigen |
| Shopify CLI | `shopify store auth` |
| Chrome (Admin, Ads, Meta) | im Browser anmelden; Technik meldet sich nie mit Passwort an |

Eine abgelehnte Anmeldung nicht wiederholen (Kontosperre). Während der Wartezeit alle übrigen Schritte weiterführen.

**Wiederanlauf:** Wächter-Lauf abwarten oder `node operations/scripts/zugaenge-pruefen.mjs` starten; Zustand „ok“.
Betroffene Dienste laufen im nächsten Takt. **Gemessener Stand 06.12.2026:** Apps Script (clasp) ist seit 04.12. rot –
Änderungen an der Auftrags-App lassen sich bis zur Anmeldung nicht veröffentlichen; die laufende App ist nicht betroffen.

## Szenario 4: Shopify-Token ungültig

**Erkennen:** `npm run operations:verbindung` schlägt fehl; `datenstand` meldet „veraltet“ (Sync liefert nichts);
Shop-Zahlen im Control Center stehen; Antworten wie 401/403 im Sync-Protokoll.

**Sofort:**
1. Nur lesend prüfen, ob der Shop selbst erreichbar ist (öffentliche Seite) – er ist es fast immer.
2. Ursache klären: Token abgelaufen, App deinstalliert/Rechte geändert, Passwortänderung beim Admin-Konto.
3. Der Inhaber erzeugt in der Shopify-Verwaltung einen neuen Zugang (Rechte nur wie zuvor: lesen für den Sync,
   Schreibrechte nur dort, wo sie schon waren) und trägt ihn in die lokale Zugangsdatei ein (Fundort: Betriebshandbuch
   des Inhabers; nie in Chat, Repository oder Cloud).
4. Alten Token in Shopify widerrufen.

**Wiederanlauf:** `operations:verbindung` grün, Sync-Dienst neu starten (`launchctl kickstart -k gui/$(id -u)/net.teppich-paradies.sync`),
`datenstand` wird „ok“. Bis dahin Theme-Änderungen über GitHub/CLI-Anmeldung weiter möglich.

## Szenario 5: Das Firmenpostfach ist gesperrt

**Erkennen:** Zugangs-Wächter meldet das Postfach rot, `postfach`-Dienste enden mit Anmeldefehler, Muster-Nachfassmails
bleiben aus, Provider-Mail „Konto gesperrt“.

**Sofort:**
1. **Nichts wiederholen** (jeder weitere Anmeldeversuch verlängert die Sperre). Dienste anhalten, die sich anmelden:
   `launchctl bootout gui/$(id -u)/net.teppich-paradies.nachfassen` (und `postfach`, `mail-entwuerfe`).
2. Inhaber meldet sich im Browser beim Provider an, entsperrt, erzeugt ein **neues App-Passwort** und trägt es lokal ein.
3. Kundenmails laufen derweil über das Webmail des Providers; Telefon und Kontaktformular sind unabhängig.

**Wiederanlauf:** Dienste wieder laden (`launchctl bootstrap …`), ein Lauf mit `--trocken`/Probelauf, dann Stoppliste prüfen
(keine doppelten Nachfassmails nach der Pause: Versandprotokoll und Stoppliste sind im Archiv). Zugangs-Wächter wird „ok“.

## Zugänge nach einem Totalverlust neu anlegen

| Zugang | Wo neu erzeugt | Wohin |
|---|---|---|
| Shopify (Sync, Schreibzugriff) | Shopify-Verwaltung | lokale Zugangsdatei im Dienst-Checkout |
| Control-Center-Benutzer | `npm run benutzer -- anlegen` | `benutzer.json` im Privatordner |
| Firmenpostfach | Provider: neues App-Passwort | lokale Postfach-Datei, Rechte 600 |
| Social/Meta | Meta-Verwaltung, `social/META-EINRICHTUNG.md` | `social/zugang.env` |
| Tailscale | Anmeldung, Schlüsselablauf aus | Tailnet-Name in die Dashboard-Plist |
| Sicherungsschlüssel | gedruckter Schlüssel (Tresor) | Schlüsselbund (`--schluessel-anlegen` nur für **neue** Kopien) |

## Probe der Wiederherstellung

Eine Sicherung zählt erst, wenn die Rückholung bewiesen ist. Probe vom 06.12.2026 (leerer Scratchpad-Ordner,
nichts überschrieben):

| Prüfung | Ergebnis |
|---|---|
| Tagesarchiv 05.12. entpacken | 981 Dateien, 271 MB |
| JSON-Dateien lesen | 0 defekt |
| Dienst-Abzug | 32 Plists |
| Bundle Auftrags-App | `git bundle verify` ok, Klon mit 325 Dateien, 759 Commits |
| Bundle Gedächtnis | ok, Klon mit 572 Dateien |
| Verschlüsselte Kopie 05.12. entschlüsseln | Prüfsumme gleich dem Archiv und dem Stand in `sicherung-ausser-haus.json` |

**Noch offen:** Das Entschlüsseln lief mit dem Schlüssel aus dem Schlüsselbund dieses Macs. Der eigentliche Beweis
(„ohne diesen Mac möglich“, Werkbank w-163/w-535) braucht den **gedruckten Schlüssel**; er wird nur vom Inhaber
am Terminal eingegeben, nie im Chat. Befehl:

```
gpg --output <ordner>/2026-12-05.tar.gz --decrypt "<cloud-ordner>/2026-12-05.tar.gz.gpg"
shasum -a 256 <ordner>/2026-12-05.tar.gz   # soll mit sicherung-ausser-haus.json (sha256) übereinstimmen
```
Wiederholen: vierteljährlich und nach jedem Wechsel von Schlüssel, Mac oder Cloud-Konto.

## Bekannte Lücken (Stand 06.12.2026)

1. Auftrags-App-Quelltext: privates GitHub-Repository seit 09.12.2026 (w-598), wird aber nicht automatisch gepusht; aktuellste Kopie bleibt die verschlüsselte Tagessicherung (≤ 24 h alt).
1a. Erkennung (seit 23.12.2026): Eine Sicherung ohne Erfolg fällt nach 26 Stunden als „stumm“ auf (vorher 50); die Kopie außer Haus
    gilt erst als Erfolg, wenn die Dropbox-App sie hochgeladen hat (bis zu 45 Min. Warten, sonst Fehler „nicht in der Dropbox angekommen“).
2. Ein einziger Rechner; es gibt keinen zweiten Mac, der Dienste übernehmen kann.
3. Wiederherstellung auf einem fremden Mac mit anderem Benutzernamen nicht geprobt (Pfade in Plists).
4. Zugangs-Wächter prüft Bank, Lexware, Google und Messenger nicht.
5. Kopie außer Haus, bekannte Grenzen: Bei unverändertem Archiv zählt nur, dass die Tageskopie da ist – eine danach beschädigte
   Kopie desselben Tages fällt erst mit dem nächsten Archiv auf. Das Alter der Kopien kommt aus Dateiname und Mac-Uhr; geht die Uhr
   weit vor (z. B. ein Jahr), löscht der erste bestätigte Lauf alle anderen Tageskopien (lokal rechnet `sicherung.mjs` genauso).
