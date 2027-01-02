---
name: werkzeuge
description: Uebersicht aller Projekt-Werkzeuge (npm run ...) mit Zweck und Zeitpunkt - Guards fuer Liquid, Schema, Templates, Theme-IDs, Schrift, Menue, Farbcodes, Bewertung; Doctors fuer Deploy und PRs; Pruefungen nach einem Import, Auslauf-Pruefung und -Sortierung, Teppich-Basisdaten, Lighthouse, Kurzausgaben, Handoff, Theme-Diff, Wegwerf-Themes. Verwenden, wenn ein passender Check oder Befehl gesucht wird, nach einem Import, nach einem neuen Tag auslauf, bevor jemand "schneller/langsamer" sagt und bevor ein eigenes Pruefskript geschrieben wird.
---

# Werkzeuge

Die
Pflicht-Zeitpunkte (vor jedem Deploy, vor jedem Merge, vor jedem Commit, nach
jedem Import) nennt `AGENTS.md` weiter selbst.

| Befehl | Zweck |
|---|---|
| `npm run -s pruefen` | **vor jedem Commit** und in der PR-Validierung derselbe Lauf: alle Testsuiten, die Guards darunter (ohne menu/unmerged/essential), Theme Check gegen die Baseline, Secret-Scan, Python-Bildtest; meldet alle Fehler auf einmal. Letzte Zeile `BROWSER-TESTS:` = wie viele Tests in Chromium und WebKit wirklich liefen und welche uebersprungen wurden (die CI hat kein WebKit); Wie der Browser endete: `N per Signal beendet` = von aussen beendet (haengt der Browser unter Last beim Schliessen, tut das Playwright nach 30 s selbst; `davon N vor dem Schliessen oder unklar` ansehen), `N nach dem Schliessen abgebrochen` = Ueberlast, die Pruefungen waren fertig, `N abgebrochen` = Fehlercode ohne diesen Beleg, z. B. Browser startet nicht; keine davon macht den Lauf rot; `nicht zuordenbar uebersprungen` = neue Datei, Browser nicht erkennbar: ansehen (nur geprueft Browserfreies in die Liste `KEIN_BROWSER_TEST` in `scripts/browser-zaehlung.mjs`); `Zaehlung unvollstaendig/nicht moeglich` = Zahl nicht verlaesslich (Zaehlen braucht Node ab 24.19 bzw. 26.1). Neue WebKit-Tests: Testname oder Skip-Grund muss den Browser nennen (`skip: 'kein WebKit vorhanden'`), sonst zaehlt ein uebersprungener Test bei Chromium, wenn die Datei nur `chromium` einbindet; nie per `return` ueberspringen; steht auch am Ende jedes `node scripts/test-temp.mjs --test <datei>`. `-- --nur a,b` / `-- --ohne themecheck` (ohne Shopify CLI) |
| `npm run workflow:doctor` | **vor jedem Deploy**: alle Voraussetzungen in einem Lauf |
| `npm run -s deploy:frei` | **vor jedem Merge nach main**: läuft gerade ein Deploy (Preview bis Live)? Exit 1 = nicht mergen |
| `npm run theme:block list\|add\|remove` | Bloecke in Templates setzen, statt im Editor zu klicken |
| `npm run liquid:guard` | ungueltiges Liquid, das Shopify still verwirft |
| `npm run schema:guard` | Block-Schemata, die deployen aber im Editor unsichtbar bleiben |
| `npm run template:guard` | Kollektions-Templates, deren Produktkarte abweicht; Shopify-Blockgrenzen (50 je Section, z. B. Header-Kacheln) |
| `npm run theme:guard` | veraltete Theme-IDs in Anweisungsdateien, ungeschuetztes Live-Theme |
| `npm run schrift:guard` | feste Schriftgroessen (px/rem/clamp) statt der Skala `var(--tp-fs-*)` |
| `npm run gestaltung:guard` | neue feste Hex-Farben und Radien statt der Tokens `var(--tp-...)` aus `snippets/tp-gestaltung.liquid`; zaehlt je Datei gegen `qa/gestaltung-baseline.json` (mehr = Fehler, weniger: Baseline mit `-- --schreiben` senken) |
| `npm run -s vertraulich:guard [-- --text <datei> \| --bestand]` | **empfohlen vor dem Push und vor PR-Text, Kommentar oder Issue** (laeuft in `pruefen` als Hinweis, blockiert nicht): Lieferantennamen, Kundendaten (Name, Mail, Telefon, Anschrift), eigene Kunden-/Rechnungsnummern, Werbe- und Haendlerkonto, Einkaufspreise/Saetze mit Betrag und Einkauf mit Faktor im eigenen Zweig – jeder Commit einzeln, Commit-Texte, Datei- und Zweigname, nicht Eingechecktes; `--text` prueft einen Text vor dem Absenden, `--bestand` alle eingecheckten Dateien (rund 35 s). Exit 1 = Fund (nur beim Einzelaufruf). Ausgabe nicht in PRs kopieren, sie nennt den Fund im Klartext. Nur Hinweis: Umsatz, Bestellzahl und Budget mit Zahl (`.md`, `.csv`, `.json`, Texte), Angebots-/Rechnungsnummern in Tests (erfundene beginnen mit 9) und Modellkennungen im Text. Namen und Ausnahmen (oeffentliche Marken) liegen nur privat unter `$TP_PRIVAT_DIR` (Quellen im Skriptkopf); ohne Liste und in der CI meldet er „uebersprungen“ und prueft nur die festen Muster. Kundendaten nie ins Repository, auch nicht als Hash; bekannte Fehlalarme mit Grund in `scripts/vertraulich-ausnahmen.json`. Erfundene Betraege in Tests: Kommentar `vertraulich-guard: Betraege erfunden` in die Datei. Kein Ersatz fuers Lesen: Ladenkunden ausserhalb der privaten Exporte, einzelne Vor-/Nachnamen, Bestellnummern und frei Formuliertes findet er nicht |
| `npm run menu:guard` | Menuelinks auf leeres Raster oder ins Nichts (braucht Netz; drosselt selbst, Exit 3 = Shop drosselte, spaeter wiederholen) |
| `npm run unmerged:guard` | Bloecke/Templates auf ungemergten Branches |
| `npm run essential:guard` | Pflichtdateien und Template-Verweise vor dem Push |
| `npm run pr:doctor [-- --fix]` | offene PRs: falsche Basis, ueberkreuzte Historie, Konflikte (lokal und laut GitHub - der sieht keine Merge-Treiber), PRs, die noch in die eingefrorene `CHANGELOG.md` schreiben |
| `npm run pr:doctor:melden` | dasselbe als idempotenter PR-Kommentar (CI: Push auf `main`, alle 6 h) |
| `npm run changelog:guard` | Changelog des Control Centers (laeuft in `pruefen`): Dateiname `JJJJ-MM-TT-<kurzname>.md`, Kopfzeile mit Datum, Pflichtabschnitte unter `docs/control-center/changelog/`; `CHANGELOG.md` eingefroren |
| `npm run -s ki:stand [-- --trocken]` | Codex-Kontingent, Musterautomatik, Claude-Version; **stündlich automatisch** (`net.teppich-paradies.ki-stand`). Große Aufbau-Prüfung vierteljährlich von Hand: `/aufbau-pruefen` (Workflow, nur bei Wochenlimit unter etwa 50 %) |
| `npm run -s changelog [-- --letzte N \| --namen]` | die letzten Changelog-Eintraege des Control Centers lesen (Standard 10, neueste zuerst) |
| `npm run auslauf:pruefen` | **woechentlich automatisch**: gibt es jeden Artikel noch beim Lieferanten (A Schnellsuche, C/D/E Produktseite, I aus dem Verlauf des Bestandsabgleichs; B nur offline)? Schreibt `$TP_PRIVAT_DIR/auslauf/status.json`, Befunde als To-do; nur lesend |
| `npm run verlegefotos:abgleich` | Baustellenfotos der Monteure (Social-Eingang, nur gepruefte Bilder) mit dem Shop abgleichen: zeigt je Baustelle „bereit zur Sichtung“, „Produkt zuordnen“ oder „nicht im Shop“; `-- --schreiben` legt die To-dos im Control Center an, `-- --boden <Nr> "Name Farbe"` traegt den verlegten Boden nach. Haengt nie ein Bild an ein Produkt (Sichtfreigabe) |
| `npm run -s altexporte` | Alte Bestellexporte: Trockenlauf; `--verschieben`, `--zurueck`, `--endgueltig` nur nach Freigabe (`operations/README.md`) |
| `npm run -s muster:nachfassen [-- --probe]` | **taeglich automatisch (Mo-Sa 9:30)**: faellige Muster-Nachfragen (Text 1 nach 4 Tagen, Erinnerung nach 10) vom Firmenpostfach verschicken, Zeitleiste „nachgefasst (automatisch)“; `--probe` listet nur; `--direktmuster an|aus|stand` = Schalter fuer Muster, die der Hersteller direkt schickt (Standard aus, verschickt selbst nichts). Braucht `$TP_PRIVAT_DIR/nachfassen/postfach.json` (600), sonst verschickt er nichts → `docs/control-center/ARCHITEKTUR.md` Abschnitt 23 |
| `npm run -s auslauf:sortieren [-- --schreiben]` | **nach jedem neuen Tag `auslauf` und jedem Import in Teppichboden/Teppiche**: Auslaufartikel ans Ende der manuell sortierten Kategorien (Shopify haengt Neues hinten an, also hinter sie); ohne `--schreiben` nur pruefen (Exit 1 = zu tun), mit Rollback-Datei und Gegenprobe |
| `npm run -s ratgeber:abgleich [-- --schreiben --handle a,b \| --alle]` | **nach jeder Aenderung an einem veroeffentlichten Ratgeber-Artikel** in `content/ratgeber/`: Quelle gegen Shop (Text, Tags, `ratgeber.cta`, SEO-Titel/-Beschreibung); ohne `--schreiben` nur lesen (Exit 1 = weicht ab), mit Rollback-Datei und Gegenprobe; schreibt nie Entwuerfe/`weiterleiten`; „Aktualisiert“ aendert sich nur mit `--gross-ueberarbeitet a`; erst Richtung pruefen, Zugang und Export-Weg: `docs/bodenwissen/README.md` |
| `npm run -s preisfilter:abgleich [-- --schreiben]` | **nach jedem Preislauf** (Rueckstellung, Angebotswelle, Einzelpreise) und stuendlich als Dienst: Produkt-Metafeld `custom.meterpreis_bereich` („Preis je m²“, Quelle des Search-&-Discovery-Filters bei Teppichboden) aus dem Meterpreis der Karte nachziehen; ohne `--schreiben` nur pruefen (Exit 1 = zu tun), mit Vorher-Stand, Rueckweg (`--zurueck`) und Gegenprobe → `operations/README.md` „Preisfilter Teppichboden“ |
| `npm run -s import:pruefen` | **nach jedem Import**: neue Produkte (Standard 7 Tage) auf Veroeffentlichung, Bilder, Kategorie, SKU, Muster, `einkauf.farbname` bei Musterbestellung nach Bezeichnung und uebliche Filterfelder der Produktart; im ganzen Bestand ausserdem fehlende Musterfarben, Teppichfliesen ohne `ohne-muster` und noch erreichbare Musterprodukte trotz `ohne-muster`; nur lesend |
| `npm run -s bestand:pruefen -- --holen --ziel <ordner>` / `-- --export <ordner> [--json datei] [--gewichte csv] [--auslauf status.json] [--arbeitsliste csv]` | **vierteljaehrlich und vor groesseren Datenlaeufen**: Qualitaet des ganzen Bestands je Regel (Bilder: nur eins, doppelt, unter 1000 px, Farbe ohne Bild, kein Raumbild, Alt fehlt; Daten: uebliche Felder der Art fehlen, Breite Titel/Variante, Art-Tag, Metaobjekt-Tippfehler; Zuordnung: Hauptkategorie, Filterwerte ohne Produkt, Linie mit Farbluecke; archiviert ohne 301; SEO/Texte doppelt, kurz, gleich, veraltet; Zubehoer; Auslauf-Tag) plus alle Regeln von `import:pruefen` auf dem ganzen Bestand. `--holen` macht **eine** Massenabfrage (ohne `.env.local` ueber die angemeldete Shopify CLI; der fehlen Weiterleitungen und Metaobjekte, die Regeln melden dann „nicht geprueft“), Export nur privat (`~/teppich-paradies-analyse/`), Pruefung ohne Netz. `--gewichte` nimmt eine CSV mit `handle;gewicht` (z. B. aus dem Bilder-Audit), `--auslauf` liest `status.json` der Montagspruefung, ruft sie nie auf. Nur lesend, schreibt nie nach Shopify |
| `npm run sync:grosshandel` / `sync:grosshandel:live` | Abgleich Grosshandelsartikel → Shopify: ohne `:live` nur Trockenlauf mit Bericht; `:live` **schreibt** (setzt `SYNC_APPROVED=true`, neue Artikel als Entwurf) und laeuft **nur mit ausdruecklicher Freigabe** des Inhabers |
| `npm run -s aktion:guard [-- --rabatte <datei.json>] [-- --hinweise]` | **nach jeder Aktionsaenderung** (tp_aktion, automatischer Rabatt, Kollektion): passen Anzeige und Abrechnung zusammen (Prozent, Zeitraum, Kollektion, aktion.* je Produkt, kein Doppelrabatt)? Nur lesend, Exit 1 = Abweichung. Dem Dienst-Token fehlt `read_discounts`: Rabatte per Shopify-MCP lesen (Abfrage im Skriptkopf) und als Datei uebergeben |
| `npm run -s rabatt:plan -- <export.jsonl> <ordner>` | Dauerrabatt-Plan aus einem Varianten-Export: `plan.csv` zur Freigabe plus Bulk-Variablen; schreibt nichts nach Shopify, Ausfuehren ist eine Preisaenderung → Skill `preislogik` |
| `npm run import:linoleum` | Linoleum-Bildimport vorbereiten: liest `products.json`, legt nur eine Protokolldatei an; schreibt nichts nach Shopify |
| `npm run -s restrolle:plan` | Plan und Ablaufliste fuer eine neue Restrolle (vier Produkte), schreibt nichts nach Shopify |
| `npm run -s muster:kauf [-- --tage 90 --nach 30]` | **monatlich**: wie viele Musterkunden binnen 30 Tagen Ware kaufen, je Warengruppe des Musters, nach Versanddauer des Musters (Werktage bis "raus", aus Positionsstatus und Shopify-Versand) und nach Monat; Quote nur ueber Muster mit abgelaufenem Fenster, kleine Gruppen mit Vermerk, kein Ursachenschluss; gibt keine Kundendaten aus; nur lesend |
| `npm run -s belege:monat -- --monat JJJJ-MM [--schreiben]` | **monatlich**: Rechnungs-Archiv und Druck-PDF, Postfach nur lesend, Ablage nur privat (`operations/README.md`) |
| `npm run -s zahlung:sammeldatei [-- --schreiben]` | SEPA-Sammeldatei (pain.001.001.09) und Pruefliste aus dem Belegarchiv: jede offene Rechnung im naechsten Freitagslauf (mit Skonto, solange die Frist laeuft, sonst voller Betrag; ein veralteter Kontoauszug sperrt nicht, die Vormerkliste verhindert Doppelzahlungen, Lieferantenrechnungen werden nicht mehr von Hand ueberwiesen); Bezahlt-Abgleich gegen den Kontoauszug-Export; reine PDF-Rechnungen (ab 01.11.2026) nur mit Nummer, Betrag und IBAN im PDF und aktuellem Auszug, voller Betrag; ohne Flag nur Pruefliste. Rechnungen nicht eingetragener Absender stehen mit Namen als UNKLAR in der Pruefliste; Kontoauszug-CSV (freiwillig) wird aus Downloads geholt, Exporte zusammengefuehrt, Luecke oder unlesbare Buchung sperrt; Anhang ohne Betrag zur lesbaren Rechnung gleicher Nummer gilt als erledigt; `zahlungen/erledigt.json` fuer Belege ohne Zahlung. Freitags 10 Uhr als Mac-Dienst (`dienste-einrichten.sh --sammeldatei`), Mail an `mailAn`. Loest nie eine Zahlung aus, Ablage nur privat (`zahlungen/`) |
| `npm run -s bank:lexware -- <textdatei> [--schreiben]` | Bankumsaetze aus der Lexware-Oberflaeche mit dem Bank-Export vergleichen und als Ergaenzung fuer Sammeldatei und Belegmappe ablegen |
| `npm run -s belege:bank -- <datei>` | Kontoauszug (CSV, CAMT.053) je Empfaenger: Lastschrift oder Ueberweisung, grobe Zuordnung zu Belegen, Ablage nur privat |
| `npm run -s belege:fehlen -- --monat JJJJ-MM [--json]` | **monatlich vor der Belegmappe, sonst nach Bedarf**: welche Abbuchung hat noch keinen Beleg? Nur lesend (Bankauszug als Geruest, gleiche Rechnung wie die Belegmappe), schreibt nichts; Exit 1 = nicht pruefbar (keine Bankdaten oder leeres Archiv) |
| `npm run -s angebot:bestelltext -- <AG-Nr>` / `-- --alle` / `-- --datei <json>` | Bestelltext-Vorschlag je Lieferant aus einem angenommenen Lexware-Angebot, nur zum Kopieren; Uneindeutiges steht unter „Unklar“. `--ablegen` nimmt Antworten von get_lexware_quotation auf stdin → `docs/control-center/ARCHITEKTUR.md`, „Bestelltext aus Angebot“ |
| `npm run -s angebote:trockenlauf [-- --nur AG…,AG…]` | Abgleich „Angebote nachfassen“ nur rechnen: wie viele Angebote beantwortet, nicht prüfbar, ohne Antwort; liest Postfach und Kalender, schreibt nichts, gibt nur Zahlen aus; Exit 1 = Quelle gestört |
| `npm run -s teppich:basis-daten` | **nach jedem Teppich-Import**: prueft `custom.teppich_basis_daten` (Gruppe, Qualitaetszeile, Breiten) gegen die Live-Regeln; `-- --pakete <ordner>` legt Schreibpakete + Rollback an → `docs/lessons/renderzeit-kollektionsseite.md` |
| `npm run -s verschnitt [-- --alle] [-- --json <datei>]` | bestellte gegen verkaufte Flaeche je Bestellposition, Summen je Monat und Lieferant, rechnerische Reststuecke; liest nur |
| `npm run -s bestell-ampel [-- --tage <n>] [-- --alle] [-- --kosten] [-- --probe <csv> [--heute]]` | geschaetzter Deckungsbeitrag je neuer Warenbestellung mit Ampel (rot Verlust, gelb unter 15 % oder 20 €); `--kosten` nennt je Posten tatsaechlich/geschaetzt/unbekannt; `--probe` stellt die Schaetzung wie am Eingangstag gegen eine gepruefte Auswertung (`--heute`: mit heutigen Belegen, ohne den eigenen); liest nur |
| `npm run -s belege -- ab-abgleich [--tage 45] [--alle]` | gelesene Auftragsbestaetigungen gegen Menge, Mass, Farbe und Termin der Bestellung; liest nur, Exit 1 = Abweichung, 2 = nichts geprueft |
| `npm run farbcode:guard` | Farbvarianten, deren Codes durchgezaehlt statt abgeschrieben wurden |
| `npm run bewertung:guard` | Google-Bewertung, die wieder einzeln im Template steht, im Liquid am Monatsstand vorbeiliest oder ohne den Hinweis nach § 5b Abs. 3 UWG steht |
| `npm run -s google-bewertung [-- --schreiben]` | Note und Anzahl von Google ins Shop-Metafeld `custom.google_bewertung`; **monatlich per Dienst**, von Hand nur, wenn das Control Center einen Fehler meldet (`--trotzdem` übernimmt gemeldete Sprünge nach eigener Prüfung) |
| `npm run -s ads:status [-- --datei <json>]` | Tagesergebnis der Google-Ads-Beobachtung für „Heute“ ablegen (Messung, je Kampagne Kosten und Käufe in 14 Tagen); ruft die geplante Aufgabe `shopping-teppichboden-beobachten` auf, ohne Angabe zeigt es den letzten Stand → `operations/README.md` |
| `npm run -s webkit:tests [-- --liste]` | Safari-Tests: startet alle Testdateien, die `webkit` einbinden (Exit 0 gruen, 1 rot, 3 kein Urteil). In PRs mit Theme- oder Test-Aenderungen laeuft dasselbe als Check `WebKit (Safari)`: **rot = echter Testbefund**, vor dem Merge beheben; **grauer Check `WebKit ohne Urteil: …` = Lauf nicht beendet oder Test uebersprungen**, blockiert nicht, dann von Hand auf dem Mac nachpruefen (`gh pr checks` zeigt ihn als `skipping`). Abschalten: `gh workflow disable webkit-tests.yml` |
| `npm run -s last:warten [-- --zeigen]` | **vor jedem eigenen Browser-Lauf** (Playwright, Aufnahmen, Messungen): wartet, bis die Rechnerlast unter 6 je Kern liegt (10 Kerne: 60), hoechstens 15 Minuten, dann laeuft es trotzdem und sagt das; `--zeigen` nur anzeigen (Exit 1 = ueberlastet). `pruefen` und `lighthouse:messen` rufen es selbst auf; in CI aus. Meldung `WARTET` heisst: nicht abbrechen, nichts parallel neu starten |
| `npm run -s seo:monitor [-- --abrufen]` | **nach jedem neuen Search-Console-Export** (oder mit `--abrufen`, sobald der Zugang steht): Rankingchancen, Doppelungen, Gewinner/Verlierer für die Ansicht `#/seo`; ohne KI, Daten nur privat (`operations/README.md`, „SEO-Monitor“) |
| `npm run lighthouse:messen` | **bevor jemand "schneller/langsamer" sagt**: Lighthouse gegen Live, 3 Seiten mit und ohne Cookie-Banner, 5 Runden reihum (rund 25 min); `-- --pruefen` nur Vorpruefung |
| `npm run -s speicher:pruefen [-- --min <GiB>]` | **vor jedem Bildlauf** (Raumbilder, Schaerfe, Bild-Downloads): Exit ungleich 0 heisst nicht starten (1 = unter 20 GiB frei). Bei Rot meldet die Shop-Wache zusaetzlich einmal am Tag in der Arbeitszeit per Mac-Mitteilung |
| `npm run -s ladenpost:monat` | **nach Aenderungen an der Ladenpost** (Vorgaenge, Listen, Senden, Abwesenheit): Monats-Haertetest gegen eine Postfach-Attrappe, 520 Vorgaenge mit 2, 3 und 4 Mitarbeitern, Pruefung nach jedem Schritt, ob ein Kundenanliegen aus allen Listen faellt; dazu 600 Vorgaenge gegen den nachgebauten Mailserver mit Outlook und kontakt@ daneben (rund 6-10 min). `LP_MONAT_SEED=<zahl>` stellt einen gemeldeten Lauf nach; der kurze Monat laeuft in `npm test` mit |
| `npm run -s ladenpost:vorfuehrung` | **Ladenpost vorfuehren oder schulen:** startet auf Port 8095 (`-- --port N`) ein eigenes kleines Control Center nur mit der Ladenpost auf rund 30 erfundenen Beispielkunden (jede Lage: neu, uebergeben, Vertretung, Telefon, faellig, wartet, erledigt und wieder offen, PDF, Rueckfrage vor Doppelantwort, unklarer Versand, kontakt@). Kein echtes Postfach, Netzsperre im Prozess (keine ausgehende Verbindung, kein Prozessstart), Knopf "Auf Anfang zuruecksetzen"; Daten verschwinden beim Beenden (`kill <pid>`) |
| `npm run -s kurz -- <art>` | Theme-Rollen, Push-Ergebnis, Worktrees gefiltert statt als Rohdump |
| `npm run -s abhaken -- "#1335 bestellt"` | **sobald eine Sitzung beim Lieferanten bestellt hat oder etwas angekommen ist**: Status im Control Center setzen, ohne Browser (bestellt, ist da, Kunde informiert, nachgefasst, abhaken, Haken weg); der Dashboard-Dienst bucht und antwortet, Exit 3 = nicht erneut senden |
| `npm run -s handoff` | Uebergabetext fuer die naechste Sitzung aus dem Git-Stand |
| `npm run -s auftrag [-- setzen\|liste\|uebernehmen <id>\|fertig]` | Auftragsstand: Ziel, Erledigtes, naechster Schritt, erteilte Freigaben; der Sitzungsstart zeigt ihn von selbst (auch nach Kompaktierung) |
| `npm run -s ki:frag -- codex\|claude "Frage"` | direkte, nur lesende Rueckfrage an die andere KI; `weiter <ki>` setzt fort, Diff per stdin → Skill `codex` |
| `npm run -s ki:frag -- review <PR>` / `review-stand <PR>` | Codex-Review an den Head-Commit gebunden, in sauberer Kopie; `review-stand` endet nur bei passendem Review mit Exit 0 (vor kritischen Merges) |
| `npm run -s ki:frag -- umsetzen <thema> "Auftrag"` | Codex setzt in einer eigenen Kopie um (ohne Netz und Zugangsdaten, ohne Commit); Claude prueft, testet, committet → Skill `codex` |
| `npm run -s uebergaben [-- --an claude\|codex\|mensch]` | offene und wartende Uebergaben im Vault nach Empfaenger, mit Hinweisen auf unklare Zustaendigkeit und liegengebliebene Aufgaben |
| `npm run -s worktrees:aufraeumen [-- --entfernen]` | nach Merges: zeigt bzw. entfernt gemergte, saubere, ruhende Arbeitskopien (Branches bleiben; von der Codex-App angelegte Kopien unter `.codex/hooks*`/`.agents/` zaehlen als neu erzeugbar, `.router/`-Protokolle werden vorher nach `~/teppich-paradies-analyse/worktree-sicherung-<Datum>/` gesichert); sonntags 4:30 zusaetzlich als Mac-Dienst (`dienste-einrichten.sh --worktrees-aufraeumen`, Probe `node operations/scripts/worktrees-aufraeumen-dienst.mjs --trocken`) |
| `npm run -s automationen:uebersicht [-- --json]` | **vor Aufraeumen oder Ausfallsuche**: alle launchd-Dienste (Takt, Exit, letzter Erfolg) und geplanten App-Aufgaben (abgelaufene Einmal-Aufgaben = Archivkandidaten) in einer Tabelle, am Ende Zeile "Auffaellig"; nur lesend, Cloud-Aufgaben nicht lesbar |
| `npm run -s ki-lernen:vorpruefung` / `auslauf-sammlungen:vorpruefung` / `gmail-aufraeumen:vorpruefung` `[-- --trocken\|--erledigt]` | KI-freie Vorpruefung als **erster Schritt** der gleichnamigen geplanten App-Aufgabe: eine Zeile `START: …` oder `NICHTS: …` (bei NICHTS endet die Aufgabe mit dieser Zeile); `--erledigt` als letzter Schritt eines erfolgreichen Laufs; Ergebnis und Zaehler in `automationen:uebersicht`; `TP_VORPRUEFUNG=aus` erzwingt START → `operations/README.md`, Abschnitt „Vorpruefungen geplanter Aufgaben“ |
| `npm run -s gedaechtnis:sync -- pull\|push` | Vault-Sync von Hand (Codex); bricht bei Fehlern mit Exit 1 ab |
| `npm run theme:diff -- --manifest <datei>` | Theme gegen Repository abgleichen |
| `npm run workflow:scratch -- --theme-id <id>` | Wegwerf-Theme zum Ausprobieren, ohne Evidence |

Weitere Pruefungen (`qa`, `seo:check`, `compare:check`, `sales:check`,
`secret:scan`) stehen im Skill `theme-regeln` unter „Tests“.

## Warten auf CI, Laeufe und Dateien

Immer als Hintergrundbefehl (`run_in_background`) oder Monitor; das Ende wird
von selbst gemeldet, der Ausgabe eines Hintergrundbefehls nicht hinterherlesen.

- CI: `gh pr checks <PR> --watch --fail-fast`
- Rechnerlast: `npm run -s last:warten`; Deploy-Fenster: Skill `tp-ship`, Schritt 4
- Datei oder Zustand: `for i in {1..120}; do <Pruefung> && break; sleep 5; done`,
  immer mit Obergrenze. `sleep` ist nur im Vordergrund tabu.

**Nie `read -t 5 < <(tail -f /dev/null)` als Ersatz fuer `sleep`.** In zsh (Shell
auf dem Mac) endet das nie: Die Zeile wartet auf das Ende des `tail`, das Zeitlimit
greift nicht (in bash schon). Am 24.12.2026 hingen so 18 Shells, und Agenten
warteten auf eine Meldung, die nie kam. Haengt so eine Shell, den
Hintergrundbefehl ueber seine ID stoppen, nicht das `tail` beenden: Sonst laufen
die Befehle dahinter Stunden spaeter noch los.

## Abhaengigkeiten aktualisieren

npm (ab 11.19) fuehrt Installationsskripte von Abhaengigkeiten nur aus, wenn
`allowScripts` in `package.json` sie erlaubt. Puppeteer laedt darueber sein
Chrome; die Freigabe gilt genau fuer die gepruefte Version (`puppeteer@25.16.0`).
Nach einem Puppeteer-Update deshalb `npm install-scripts approve puppeteer`
und `npm ci` - sonst fehlt der passende Browser, und Social-Rendering,
`dashboard:pruefen` und `auslauf:pruefen` scheitern erst im Betrieb.
`npm install-scripts ls` zeigt, was noch ungeprueft ist. Danach
`npm run -s pruefen` (startet auch den Browsertest der Betriebssuite).

Fehlen Bibliotheken (leeres `node_modules`, frischer Worktree), brechen
`qa:unit:test` und `operations:test` sofort mit „FEHLER: Bibliotheken fehlen …“
und dem Befehl `npm ci` ab (`scripts/abhaengigkeiten.mjs`), statt dutzende
rote Tests zu zeigen. `dashboard:pruefen` nimmt puppeteer dann ersatzweise aus
dem Dienst-Checkout `~/tp-dashboard` (`scripts/puppeteer-laden.mjs`) und sagt das.
