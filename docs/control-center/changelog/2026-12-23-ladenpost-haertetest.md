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
- **Risiken/Annahmen:**
  - Wer nicht eingetragen ist, gilt als da: seine Vorgänge bleiben bei ihm. Der Laden muss Abwesenheiten eintragen.
  - Offen und nur dokumentiert: Kundenmail im Spam-Ordner, eine von Outlook in einen Ordner verschobene neue Mail,
    weitergeleitete Anfragen aus kontakt@ und Portal-Anfragen von noreply-Absendern stehen nur im Posteingang oder gar
    nicht in den Listen.
- **Nächste Stufe:**
  - Entscheidungen des Inhabers zu den offenen Wegen (Bericht LP-MONAT), danach Sammel-Übergabe am Feierabend.
