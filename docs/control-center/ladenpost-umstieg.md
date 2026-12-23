# Umstieg Outlook → Ladenpost am Laden-PC

Stand 23.12.2026. Grundlage: Lückenprüfung, Ladenpost Stufe 3 (PR 3494 auf PR 3482) und die Ladentag-Simulation
mit 2, 3 und 4 Plätzen gegen eine Postfach-Attrappe. **Outlook bleibt parallel offen, bis der Inhaber den Umstieg
entscheidet.** Einweisung für die Mitarbeiter: `ladenpost-einweisung.md`.

## Stufen

| Stufe | Voraussetzung | Wer tut was | Abbruch, wenn … |
|---|---|---|---|
| **0 Vorbereitung** | Liste „Vor dem Umstieg“ unten erfüllt, PR 3482 und 3494 gemergt und ausgerollt | Inhaber: Entscheidungen (unten). Technik: Benutzer je Platz anlegen, Signatur und `laden-personen.json` prüfen, Testmail mit Anhang an eine eigene Adresse. Laden-PC: Outlook-Datendatei, Kalender, Kontakte, Regeln aufnehmen | Testmail kommt nicht an oder liegt nicht unter „Gesendet“ |
| **1 Parallelbetrieb (1 Woche)** | Stufe 0 fertig, Einweisung ausgedruckt am Platz | Mitarbeiter arbeiten in der Ladenpost, **Outlook nur zum Nachsehen**. Regel: geantwortet wird nur in der Ladenpost. Jeder notiert, was fehlt (Zettel am Bildschirm). Technik: täglich `npm run -s postfach:zustellung`, Blick in „Älter“ und in den Posteingang | eine doppelte Antwort an einen Kunden, eine verlorene Mail, eine Mail von kontakt@ mit Inhalt im Laden, „nicht sicher, ob raus“ mehr als einmal am Tag |
| **2 Probetag** | Stufe 1 ohne Abbruch, Rückmeldungen gesichtet | Ein voller Ladentag nur mit Ladenpost, Outlook geschlossen (nicht abgemeldet). Inhaber oder Technik schaut am Ende durch: alle Kunden des Tages unter „Erledigt“ oder mit Zuständigem? | ein Mitarbeiter muss für eine Aufgabe Outlook öffnen, die nicht in der Liste „Was die Ladenpost nicht kann“ steht |
| **3 Umstieg** | Probetag gut, Entscheidung des Inhabers „umsteigen“ | Technik: Outlook-Datendatei sichern und ihren Inhalt ins Postfach zurückkopieren; **Outlook-Konto entfernen, nicht nur schließen** (sonst sortieren Regeln weiter heimlich aus). Lesezeichen Webmail als Notweg. Nach 4 Wochen Kennzahl: offene Kundenmails älter als 2 Tage, doppelte Antworten, verlorene Mails | wie Stufe 1 |
| **Rückweg** | jederzeit | Outlook wieder starten (Konto ist bis Stufe 3 noch da; danach Konto neu einrichten). Die Ladenpost ändert nichts am Postfach, was Outlook stören würde: Ordner, gelesen, beantwortet sind dieselben. Vorgänge, Notizen und „Wer kümmert sich“ gibt es nur in der Ladenpost; vor dem Rückweg offene Vorgänge in „Zu tun im Laden“ oder auf Zettel übertragen | – |

## Vor dem Umstieg muss erfüllt sein

**Offene Befunde aus der Ladentag-Simulation** (Bericht `lp-arbeitstag`, Stand dieses Branches)
- [ ] Absturz des Dienstes mitten im Senden: Mail ist raus, aber Kollegen sehen den Kunden weiter als unbeantwortet
      (Doppelantwort möglich). Vermerk muss vor oder unabhängig vom Ende des Sendens stehen.
- [ ] Erste Rückfrage nach einer Antwort eines Kollegen nennt keinen Namen und keine Uhrzeit
      („Auf diese Mail hat inzwischen schon jemand geantwortet“); danach kommt eine zweite Rückfrage mit Namen.
- [ ] Nach einer Rückfrage beim Senden zeigt die rechte Spalte bis zu einer Minute den alten Stand („noch nicht geantwortet“).
- [x] „Ich bin“ blieb nach dem Abmelden am gemeinsamen Rechner stehen (die Nächste handelte unter falschem Namen):
      behoben im Branch `claude/ladenpost-arbeitstag`, Abmelden löscht „Ich bin“.

**Offene Review-Punkte PR 3482** (Stand `claude/ladenpost-zweiplatz` dce7b7da4)
- [ ] Review des letzten Commits (kontakt@ nur für Adressen, die der Laden kennt; Bestätigung an die Empfängermenge
      gebunden; „Neue Mail“ nimmt den gezeigten Stand) abgeschlossen, `review-stand` „aktuell“.
- [ ] **Z12/L5:** „Telefonisch erledigt“ in `#/laden` und der Stand in `#/post` sind noch zwei getrennte Wege.
      Bis das verbunden ist: im Laden nur **einen** Weg für Mails benutzen (Ladenpost).

**Technik am Laden-PC**
- [ ] Eigener Benutzer je Platz im Control Center (Rolle `mitarbeiter`), kein Notzugang mit Inhaber-Rechten.
      Danach prüfen, was diese Rolle außerhalb der Ladenpost sieht (Kundenakte, Senden „vom Firmenpostfach“).
- [ ] Optional: „Ich bin“ mit dem angemeldeten Benutzer vorbelegen (Wechsel ohne Abmelden bleibt sonst möglich).
- [ ] Outlook-Datendatei (PST/OST) am Laden-PC: liegen Mails nur lokal? Sichern, Inhalt ins Postfach zurück.
- [ ] Outlook-Regeln aufnehmen und entscheiden, was sie ersetzt (Ordner, Weiterleitungen).
- [ ] Outlook-Kalender und -Kontakte: werden sie genutzt? Wenn ja, wohin (die Ladenpost hat beides nicht).
- [ ] Notweg: Lesezeichen Webmail auf jedem Platz, Ansprechpartner bei Störung.
- [ ] Spamschutz des Postfachs prüfen (Ladenpost hat keinen Spam-Knopf).

**Entscheidungen des Inhabers** (aus der Lückenprüfung, Empfehlung zuerst)
- [ ] **KI-Entwurf mit Kundenmails:** freigeben erst mit PR 3484 (belegte Fakten, „Bitte prüfen“) und geklärter Abo-Frage; bis dahin nicht benutzen.
- [ ] **Angefangene Mails nach dem Abmelden:** Empfehlung behalten (heute so), weil eigene Benutzer je Platz geplant sind; sonst löschen.
- [ ] **Was aus kontakt@ an den Laden weitergeleitet wird:** Empfehlung nur Lieferanten-Belege, nie Kundenmails.
- [ ] **Reihenfolge:** Empfehlung zunächst nach Wartezeit (heute so); Bestellkunden vorziehen später.
- [ ] **Name des Schreibenden in der Mail** („Viele Grüße, Kevin“): Empfehlung ja, Wortlaut festlegen.
- [ ] **Umstiegstermin** nach dem Probetag.

## Im Laden zu testen (geht nur am echten Platz)

- Anmeldung und Bedienung am Laden-PC (Windows, dortiger Browser, Bildschirmgröße), auch zwei Plätze gleichzeitig.
- Echtes Postfach: Ordnernamen, Menge der Mails, Geschwindigkeit der Übersicht am Morgen, große Anhänge, winmail.dat.
- Echter Versand: Testmail an eigene Adresse, kommt an, liegt unter „Gesendet“, Antwort landet im selben Verlauf (auch in Outlook).
- kontakt@-Abgleich mit dem echten Hauptpostfach: „geantwortet … aus kontakt@“ erscheint, Inhalt nie.
- Outlook parallel offen: verschiebt eine Outlook-Regel Mails weg, bevor die Ladenpost sie sieht?
- Netzaussetzer im Laden (WLAN, Mac im Ruhezustand): Meldungen verständlich, nichts doppelt.
- Drucken einer Mail am Ladendrucker.
- Zwei Mitarbeiter an einem Rechner nacheinander (Abmelden, „Ich bin“ umstellen).
- Handy eines Mitarbeiters (falls erlaubt): Übersicht und eine Antwort.
