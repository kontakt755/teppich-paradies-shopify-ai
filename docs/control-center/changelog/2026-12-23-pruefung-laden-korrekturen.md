## 2026-12-23 · Laden: Aufgaben mit einem Klick abhaken, Rückrufe öffnen; Kennzahlen laden ruhig

- **Geaendert:**
  - Laden (`#/laden`): Eigene Aufgaben („Rolle schneiden“, „Sonstiges“ …) haben „Erledigt“ direkt in der Zeile, auch ohne
    vorher „Übernehmen“ und Namen zu wählen. Vorher drei Klicks, jetzt einer.
  - Laden: Jeder Rückruf hat den Knopf „Öffnen“. Er führt in Kunden › Rückrufe zu genau diesem Auftrag, wo der Rückruf mit Notiz
    abgeschlossen wird; „Zurück zum Laden“ führt wieder in die Laden-Ansicht. Vorher gab es aus der Laden-Ansicht (ohne Menü)
    keinen Weg dorthin, ein Rückruf stand in der Prüfkopie seit 50 Tagen.
  - Heute (Sichten mit Kennzahlen): Solange die Kennzahlen laden, steht „…“ statt „nicht verfügbar“.
- **Getestet:**
  - Neue Tests `tests/laden-ansicht.test.mjs` und `tests/heute-kennzahlen-laden.test.mjs`: vier scheitern am alten Stand,
    alle neun sind grün. `npm run dashboard:test` (2069 bestanden), `npm run -s pruefen`.
  - Klickstrecke gegen die Datenkopie bei 390 px: Aufgabe angelegt, Zeile zeigt „Übernehmen“ und „Erledigt“, ein Klick auf
    „Erledigt“ → Zeile weg, Ablage `erledigtAm` gesetzt; „Öffnen“ am Rückruf → Rückrufliste mit „Erledigt“-Knopf, „Zurück zum
    Laden“ → wieder im Vollbild. Keine JS-Fehler. `dashboard:pruefen` für `laden` bei 390 px: OK, kein Überlauf.
- **Risiken/Annahmen:** „Erledigt“ ohne Übernehmen hält nicht fest, wer abgehakt hat (wie bisher auch nach dem Übernehmen nicht).
- **Nächste Stufe:** „Kunde antwortet nicht“ im Laden ebenfalls mit einem Weg zur Bestellung.
