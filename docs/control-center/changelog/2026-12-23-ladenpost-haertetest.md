## 2026-12-23 · Ladenpost: Monats-Härtetest, „Nicht im Laden“, Papierkorb mit Namen

- **Geaendert:**
  - Neu links unter „Was ist zu tun“: **„Nicht im Laden“**. Dort trägt man ein, wer von wann bis wann nicht da ist
    (krank, Urlaub, freier Tag), und entfernt den Eintrag wieder. Die offenen Vorgänge dieser Person stehen dann für
    alle oben unter **„Ohne Vertretung – bitte übernehmen“**, die Zeile sagt „Anna ist nicht da (bis 08.01.)“, rechts
    ist „Von Anna übernehmen“ der Hauptknopf. Nichts wird von selbst umgehängt, keine Mail geht raus. Nach dem letzten
    Tag gehört der Vorgang wieder der Person. An jemanden, der nicht da ist, kann man nicht übergeben.
  - Eine offene Kundenmail in den Papierkorb legen heißt jetzt „Erledigt“ mit Name und Zeit („In den Papierkorb
    gelegt“), wenn vom Kunden sonst nichts mehr offen ist. Vorher verschwand der Kunde spurlos aus allen Listen.
    Dafür muss oben „Ich bin“ gewählt sein.
  - „An dich übergeben“ und „Ohne Vertretung“ zeigen alle Einträge, nicht nur die ersten 25.
  - Jeder Klick rechts sagt oben, was jetzt gilt („Du kümmerst dich um …“, „Anruf eingetragen bei …“,
    „Am 29.12. steht … unter „Heute fällig““, „Zurückgegeben: … Jetzt kümmert sich niemand.“) statt nur „Eingetragen“.
  - Knöpfe deutlicher: „Kunde meldet sich später“ (vorher „Kunde meldet sich“), „Kunde war im Laden“ (vorher „War im Laden“).
  - Einweisung: neue Fünf-Minuten-Karte (fünf Tätigkeiten in je drei Schritten), Abschnitt „Nicht im Laden“, Spam-Ordner.
  - Gegenprüfung (LP-FIX): kontakt@ wird nur noch für Adressen gefragt, an die der Laden selbst schon geschrieben hat
    (eigener Ordner „Gesendet“, „Mail gesendet“ im Vorgang, Versandvermerk), nie wegen Absender oder Antwortadresse einer
    eingehenden Mail; eine Stelle `hauptErlaubt` für Übersicht, Kundenspalte und Senden.
  - Unklarer Versand: der Rat heißt jetzt „Unter „Gesendet“ steht sie in diesem Fall nicht … Kunden anrufen“. Der Vermerk
    verfällt nicht mehr nach 24 Stunden, der Vorgang bekommt die Spur „Versand unklar“, rechts stehen „Ist angekommen“ und
    „Nicht angekommen“. Bis dahin fragt jede weitere Mail an den Kunden nach, auch unter demselben Namen.
  - „Auf diese Mail hat inzwischen schon jemand geantwortet“ kommt auch, wenn ein Anruf oder eine Übernahme dazwischen
    steht; nur eine gesendete Mail eines Kollegen mit Namen ersetzt die Frage.
  - Rückfragen der Ladenpost stehen nicht mehr mit Kundenadresse und kontakt@-Uhrzeit im Dienstprotokoll und in
    „Fehler melden“, nur noch „Rückfrage“.
  - Ein von Hand gesetzter Rückruf- oder Wieder-melden-Tag bleibt nach einer Mail an den Kunden stehen (der frühere Tag gilt).
  - Schreibt der Kunde nach einem Rückruf-Tag und übernimmt danach ein Kollege, gilt der Tag nicht mehr: die neue Mail
    steht unter „Kunde wartet auf uns“ (Fund aus dem Monats-Härtetest).
  - Umstiegsplan: B1/B2 erledigt, Laden-PC bleibt beim Notzugang (Inhaber 23.12.), offene Punkte P2-2, P2-4.
  - Die Übersicht rechnet den Kalendertag schneller (fester Formatierer statt eines neuen je Vorgang).
  - Abschnitte der Startansicht kommen aus einer gemeinsamen Funktion (`startAbschnitte` in `lib/ladenpost.mjs`),
    die Ansicht und Test benutzen.
- **Getestet:**
  - `docs/ai-dashboard/tests/ladenpost-monat.test.mjs`: je Weg, auf dem ein Anliegen aus den Listen fallen kann, ein
    Nachstell-Test; kurzer Monat (10 Tage, 150 Vorgänge) in `npm test`; voller Monat (28 Tage, 520 Vorgänge, 2, 3 und
    4 Mitarbeiter, krank, Urlaub, Teilzeit, Abstürze, Verbindungsabbrüche) mit `npm run -s ladenpost:monat`.
    Prüfung nach jedem Schritt: kein Anliegen verschwindet, keine Doppelantwort ohne Rückfrage, keine Notiz geht
    verloren, nichts aus kontakt@ wird sichtbar.
  - `ladenpost-ansicht.test.mjs`: Abschnitt „Ohne Vertretung“, Eintragen und Entfernen, Übergeben nur an Anwesende,
    Papierkorb schickt „Ich bin“ mit, Rückmeldung je Klick.
  - Fünf-Minuten-Test im Browser gegen eine Attrappe (1440 und 390 px, nur erfundene Daten).
  - LP-FIX: je Befund ein Test, der vorher rot war (`ladenpost-zweiplatz.test.mjs` „LP-FIX …“, `ladenpost-protokoll.test.mjs`),
    dazu Tests für „Ich bin gilt nur heute“, „Senden nur, wenn Bildschirm = Speicher“, „zweiter Reiter ersetzt nie die
    sichtbare Mail“ und den Vermerk bei unklarem Versand (Mutationslauf: jetzt rot, vorher grün).
- **Risiken/Annahmen:**
  - kontakt@ strenger: Schrieb ein Kunde nur an verkauf@ und antwortete der Inhaber aus kontakt@, sieht der Laden das nicht,
    solange er dem Kunden noch nie selbst geschrieben hat. Mehr erlaubt nur eine Entscheidung des Inhabers (q-chat-11).
  - Wer nicht eingetragen ist, gilt als da: seine Vorgänge bleiben bei ihm. Der Laden muss Abwesenheiten eintragen.
  - Offen und nur dokumentiert: Kundenmail im Spam-Ordner, eine von Outlook in einen Ordner verschobene neue Mail,
    weitergeleitete Anfragen aus kontakt@ und Portal-Anfragen von noreply-Absendern stehen nur im Posteingang oder gar
    nicht in den Listen.
- **Nächste Stufe:**
  - Entscheidungen des Inhabers zu den offenen Wegen (Bericht LP-MONAT), danach Sammel-Übergabe am Feierabend.
