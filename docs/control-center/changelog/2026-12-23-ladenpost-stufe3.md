## 2026-12-23 · Ladenpost: Übergeben, Wieder melden, Übersicht „Was ist zu tun“, nichts Getipptes geht verloren

- **Geändert:**
  - Beim Öffnen steht die **Übersicht** statt des Posteingangs: An dich übergeben, Kunde wartet auf uns (älteste zuerst),
    Heute fällig, Wir warten, Erledigt eingeklappt. Jede Zeile zeigt ohne Klick, wer sich kümmert, ob und von wem
    geantwortet oder angerufen wurde (aus kontakt@ nur der Zeitpunkt), wer auf wen wartet, wann nachgefasst wird und ob
    es erledigt ist. Der Posteingang ist links und oben einen Klick entfernt. Ohne offene Mail nimmt die Übersicht die
    ganze Breite.
  - **Übergeben an …**: Knopf je Kollege mit kurzer Notiz; der Empfänger sieht den Vorgang oben, der bisherige ist entlastet.
  - **Wieder melden am** auch bei „Wir sind dran“; ein vorgemerkter Tag nimmt den Vorgang aus „Wir sind dran“, bis er fällig
    ist (Liste „Wieder melden“, danach „Heute fällig“). Eine neue Kundenmail geht immer vor.
  - Rechts beim Kunden große Knöpfe in Gruppen: **Telefonat** („Angerufen – erreicht“, „Nicht erreicht“,
    „Rückruf vereinbart …“ mit Tag), **Sonst passiert?**.
  - Eine angefangene Notiz übersteht Neuladen und Wegklicken; nach dem Speichern und beim Abmelden ist sie weg.
  - Angefangene Mails bleiben auch nach dem Abmelden an diesem Rechner. Ein zweiter Platz sieht „Anna schreibt gerade
    (seit 10:05 Uhr)“, nie den Text.
  - Nach „Erledigt“ zehn Sekunden lang **Rückgängig**.
  - Die Suche zeigt über den Mails Kunden aus der Kundenakte („#1234“ findet den Kunden auch, wenn die Bestellmail nur in
    kontakt@ liegt), mit „Kundenakte öffnen“ und „Mails dieses Kunden“.
- **Getestet:** Zwei-Platz-Prüfstand und Ansichtstests (P3–P6, Rückgängig, Suche), `npm run dashboard:test`,
  `npm test`; Klickstrecke im Browser gegen eine Postfach-Attrappe (TLS-IMAP auf localhost, erfundene Mails): Übergeben,
  Notiz nach Neuladen, Rückruf, Erledigt und Rückgängig, „schreibt gerade“, angefangene Mail nach Neuladen, 390 px ohne
  seitliches Scrollen, keine JS-Fehler.
- **Risiken/Annahmen:**
  - Reihenfolge nur nach Wartezeit; Bestellkunden vorziehen braucht neue Logik (Entscheidung offen).
  - Angefangene Mails am gemeinsamen Rechner sieht nach dem Abmelden auch die nächste Anmeldung.
  - „Rückruf vereinbart“ schlägt morgen vor, auch an Ruhetagen.
  - Papierkorb hat noch kein „Rückgängig“ (der Server kennt die neue Kennung der Mail im Papierkorb nicht).
- **Nächste Stufe:** Papierkorb rückgängig, Bestellkunden in der Übersicht kennzeichnen, Abgleich mit `#/laden` (L5).
