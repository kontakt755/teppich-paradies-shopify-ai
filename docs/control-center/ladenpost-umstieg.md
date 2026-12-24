# Umstieg Outlook → Ladenpost am Laden-PC

Stand 23.12.2026 (nachgezogen nach der Gegenprüfung vom 23.12. abends). Grundlage: Lückenprüfung, Ladenpost Stufe 3 (PR 3494 auf PR 3482) und die Ladentag-Simulation
mit 2, 3 und 4 Plätzen gegen eine Postfach-Attrappe. **Outlook bleibt parallel offen, bis der Inhaber den Umstieg
entscheidet.** Einweisung für die Mitarbeiter: `ladenpost-einweisung.md`.

## Stufen

| Stufe | Voraussetzung | Wer tut was | Abbruch, wenn … |
|---|---|---|---|
| **0 Vorbereitung** | Liste „Vor dem Umstieg“ unten erfüllt, PR 3482 und 3494 gemergt und ausgerollt | Inhaber: Entscheidungen (unten). Technik: Signatur und `laden-personen.json` prüfen, Testmail mit Anhang an eine eigene Adresse. Laden-PC: Outlook-Datendatei, Kalender, Kontakte, Regeln aufnehmen | Testmail kommt nicht an oder liegt nicht unter „Gesendet“ |
| **1 Parallelbetrieb (1 Woche)** | Stufe 0 fertig, Einweisung ausgedruckt am Platz | Mitarbeiter arbeiten in der Ladenpost, **Outlook nur zum Nachsehen**. Regel: geantwortet wird nur in der Ladenpost. Jeder notiert, was fehlt (Zettel am Bildschirm). Technik: täglich `npm run -s postfach:zustellung`, Blick in „Älter“ und in den Posteingang | eine doppelte Antwort an einen Kunden, eine verlorene Mail, eine Mail von kontakt@ mit Inhalt im Laden, „nicht sicher, ob raus“ mehr als einmal am Tag |
| **2 Probetag** | Stufe 1 ohne Abbruch, Rückmeldungen gesichtet | Ein voller Ladentag nur mit Ladenpost, Outlook geschlossen (nicht abgemeldet). Inhaber oder Technik schaut am Ende durch: alle Kunden des Tages unter „Erledigt“ oder mit Zuständigem? | ein Mitarbeiter muss für eine Aufgabe Outlook öffnen, die nicht in der Liste „Was die Ladenpost nicht kann“ steht |
| **3 Umstieg** | Probetag gut, Entscheidung des Inhabers „umsteigen“ | Technik: Outlook-Datendatei sichern und ihren Inhalt ins Postfach zurückkopieren; **Outlook-Konto entfernen, nicht nur schließen** (sonst sortieren Regeln weiter heimlich aus). Lesezeichen Webmail als Notweg. Nach 4 Wochen Kennzahl: offene Kundenmails älter als 2 Tage, doppelte Antworten, verlorene Mails | wie Stufe 1 |
| **Rückweg** | jederzeit | Outlook wieder starten (Konto ist bis Stufe 3 noch da; danach Konto neu einrichten). Die Ladenpost ändert nichts am Postfach, was Outlook stören würde: Ordner, gelesen, beantwortet sind dieselben. Vorgänge, Notizen und „Wer kümmert sich“ gibt es nur in der Ladenpost; vor dem Rückweg offene Vorgänge in „Zu tun im Laden“ oder auf Zettel übertragen | – |

**Merksatz für die Einweisung:** Bei mehreren neuen Mails eines Kunden erst alle öffnen, dann antworten oder klicken.
Fragt die Ladenpost „… noch nicht geöffnet“, ist „Abbrechen“ vorgewählt: die ältere Mail öffnen. Wer „Trotzdem senden“
oder „Trotzdem eintragen“ wählt, nimmt den Kunden mit der ungeöffneten Mail aus „zu tun“. Ist eine ältere Mail offen,
fragt sie nicht: die neuere hält den Kunden dann in „zu tun“. In der Liste steht bei mehreren neuen Mails
„N neue Mails“; „Erledigt“ in der Zeile fragt nicht.

## Vor dem Umstieg muss erfüllt sein

**Offene Befunde aus der Ladentag-Simulation** (Bericht `lp-arbeitstag`, Stand dieses Branches)
- [x] Absturz des Dienstes mitten im Senden: Vermerk „Versand begonnen“ steht vor dem Versand (Arbeitstag B2, Commit
      `4b8a40086`, Tests „Arbeitstag B2“). Seit PR 3507 bleibt ein unklarer Versand stehen, bis jemand rechts
      „Ist angekommen“ oder „Nicht angekommen“ klickt; vorher verfiel er nach 24 Stunden.
- [x] Erste Rückfrage nach einer Antwort eines Kollegen nennt Namen und Uhrzeit (Arbeitstag B1, Commit `4b8a40086`).
      Seit PR 3507 verdeckt ein Anruf oder eine Übernahme „schon beantwortet“ nicht mehr (Gegenprüfung P2-3).
- [x] Nach einer Rückfrage beim Senden zeigte die rechte Spalte bis zu einer Minute den alten Stand („noch nicht geantwortet“),
      und der nächste Klick auf „Erledigt“ wurde abgelehnt: die Ansicht holt die rechte Spalte jetzt sofort neu (LP-LUECKEN-3).
- [x] Schrieb ein Kunde zweimal und war nur die neueste Mail offen, nahm „Erledigt“, „Wieder melden“, „Rückruf“, „Warten
      auf …“ oder „Kunde meldet sich“ ihn aus „zu tun“, obwohl die ältere niemand geöffnet hatte: die Ansicht fragt jetzt
      vorher („… noch nicht geöffnet. Bitte erst alle ansehen. Trotzdem eintragen?“). Als geöffnet gilt eine Mail, die im
      Postfach gelesen ist (auch aus Outlook) oder an diesem Platz geöffnet wurde (LP-LUECKEN-4).
- [x] Dasselbe beim Senden einer Antwort (häufigster Weg, im Probemonat rund 2,5-mal so oft wie die Klicks): die Ansicht
      fragt vorher („… Trotzdem senden“), „Abbrechen“ lässt den Entwurf, wie er ist. Die Frage ist ein eigener Dialog mit
      „Abbrechen“ als Vorgabe; ein zweites Enter bestätigt nicht mehr versehentlich (LP-LUECKEN-5).
- [x] „Ich bin“ blieb nach dem Abmelden am gemeinsamen Rechner stehen (die Nächste handelte unter falschem Namen):
      behoben im Branch `claude/ladenpost-arbeitstag`, Abmelden löscht „Ich bin“.

**Offene Review-Punkte PR 3482** (Stand `claude/ladenpost-zweiplatz` dce7b7da4)
- [ ] Review des letzten Commits (kontakt@ nur für Adressen, die der Laden kennt; Bestätigung an die Empfängermenge
      gebunden; „Neue Mail“ nimmt den gezeigten Stand) abgeschlossen, `review-stand` „aktuell“.
- [ ] **Z12/L5:** „Telefonisch erledigt“ in `#/laden` und der Stand in `#/post` sind noch zwei getrennte Wege.
      Bis das verbunden ist: im Laden nur **einen** Weg für Mails benutzen (Ladenpost).

**Gegenprüfung vom 23.12. abends** (Bericht LP-GEGENPRUEFUNG, Korrekturen in PR 3507)
- [x] kontakt@ wird nur noch für Adressen gefragt, an die der Laden selbst schon geschrieben hat (P1-1). Folge: Schrieb
      ein Kunde nur an verkauf@ und antwortete der Inhaber aus kontakt@, sieht der Laden das erst, wenn er selbst schon
      einmal an diesen Kunden geschrieben hat. Mehr erlaubt nur eine Entscheidung des Inhabers (q-chat-11).
- [x] Rat nach unklarem Versand korrigiert (P2-1), Protokoll ohne Kundenadressen (P2-6), Rückruf-Tag bleibt nach einer
      Mail stehen (P2-5).
- [x] P2-2: Jeder Browser hat eine Platz-Kennung. Derselbe Name an einem anderen Platz fragt wie ein Kollege
      („… an einem anderen Platz“, mit dem Rat, „Ich bin“ zu prüfen). Zwei Fenster am selben Platz fragen, wenn auf dieselbe
      Mail gerade eine Antwort rausging.
- [x] P2-4: Liegt im Ordner „Gesendet“ seit der letzten Kundenmail eine Mail an den Kunden, die nicht über die Ladenpost
      ging (Outlook, Webmail, Handy), fragt die Ladenpost vor dem Senden und nennt Uhrzeit und Betreff. Bleibt trotzdem:
      im Parallelbetrieb nur in der Ladenpost antworten.
- [x] Spam-Ordner: die Startansicht nennt die Zahl ungelesener Mails im Spam und führt hin (nichts wird verschoben).
- [ ] Ältere Laden-Ansicht (`#/laden`) fragt kontakt@ für jeden Absender einer Mail an verkauf@ (Vertraulichkeitsprüfung
      23.12., Befund A). Bewusst nicht geändert: entscheidet der Inhaber mit q-chat-11.

**Technik am Laden-PC**
- [x] Kein eigener Benutzer je Platz: Der Laden-PC bleibt beim Notzugang (Entscheidung des Inhabers 23.12.). Deshalb
      ist „Ich bin“ die einzige Angabe, wer arbeitet; Abmelden löscht sie, sonst gilt sie bis Mitternacht.
- [ ] Outlook-Datendatei (PST/OST) am Laden-PC: liegen Mails nur lokal? Sichern, Inhalt ins Postfach zurück.
- [ ] Outlook-Regeln aufnehmen und entscheiden, was sie ersetzt (Ordner, Weiterleitungen).
- [ ] Outlook-Kalender und -Kontakte: werden sie genutzt? Wenn ja, wohin (die Ladenpost hat beides nicht).
- [ ] Notweg: Lesezeichen Webmail auf jedem Platz, Ansprechpartner bei Störung.
- [ ] Spamschutz des Postfachs prüfen (Ladenpost hat keinen Spam-Knopf).

**Entscheidungen des Inhabers** (aus der Lückenprüfung, Empfehlung zuerst)
- [ ] **KI-Entwurf mit Kundenmails:** „Antwort vorschlagen“ (belegte Fakten, „Bitte prüfen“, Lücken sperren das Senden) ist gebaut und per `ladenpost-ki.json` ausgeschaltet; einschalten erst nach geklärter Abo-Frage (q-chat-12) und wenn `lieferanten/weitere-namen.json` im Privatordner alle Lieferanten nennt, die nicht in den Stammdaten stehen (ohne die Datei gibt es keinen Vorschlag). Bis dahin den alten Knopf „Entwurf von Claude“ nicht benutzen.
- [ ] **Angefangene Mails nach dem Abmelden:** Empfehlung behalten (heute so): sie bleiben am Rechner, die Nächste sieht sie oben und kann sie weiterschreiben oder verwerfen; sonst löschen.
- [ ] **Was aus kontakt@ an den Laden weitergeleitet wird:** Empfehlung nur Lieferanten-Belege, nie Kundenmails.
- [ ] **Reihenfolge:** Empfehlung zunächst nach Wartezeit (heute so); Bestellkunden vorziehen später.
- [ ] **Name des Schreibenden in der Mail** („Viele Grüße, Kevin“): Empfehlung ja, Wortlaut festlegen.
- [ ] **Umstiegstermin** nach dem Probetag.

## Im Laden zu testen (geht nur am echten Platz)

- Anmeldung und Bedienung am Laden-PC (Windows, dortiger Browser, Bildschirmgröße), auch zwei Plätze gleichzeitig.
- Echtes Postfach: Ordnernamen, Menge der Mails, Geschwindigkeit der Übersicht am Morgen, große Anhänge, winmail.dat.
- Echter Versand: Testmail an eigene Adresse, kommt an, liegt unter „Gesendet“, Antwort landet im selben Verlauf (auch in Outlook).
- kontakt@-Abgleich mit dem echten Hauptpostfach: „geantwortet … aus kontakt@“ erscheint bei Kunden, denen der Laden schon geschrieben hat, Inhalt nie.
- Outlook parallel offen: verschiebt eine Outlook-Regel Mails weg, bevor die Ladenpost sie sieht?
- Netzaussetzer im Laden (WLAN, Mac im Ruhezustand): Meldungen verständlich, nichts doppelt.
- Drucken einer Mail am Ladendrucker.
- Zwei Mitarbeiter an einem Rechner nacheinander (Abmelden, „Ich bin“ umstellen).
- Handy eines Mitarbeiters (falls erlaubt): Übersicht und eine Antwort.
