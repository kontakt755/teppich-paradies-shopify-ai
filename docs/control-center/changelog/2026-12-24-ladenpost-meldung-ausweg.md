## 2026-12-24 · Ladenpost: Meldung bei fehlenden Bestelldaten nennt den Ausweg

- **Anlass:** P3 aus der Prüfung von PR 3582. Die Meldung nannte Grund und „dem Inhaber Bescheid geben“, aber nicht, dass
  Einsortieren weiter geht.
- **Geaendert:** `scripts/ladenpost-api.mjs`: Beide Meldungen (Papierkorb und „Erledigt“ bei einer Bestellmail ohne lesbare
  Bestelldaten) enthalten den Satz „Über „In Ordner legen“ kannst du die Mail trotzdem einsortieren.“ Die Logik ist unverändert.
- **Getestet:**
  - `docs/ai-dashboard/tests/ladenpost-luecken.test.mjs` prüft den Satz in beiden Meldungen und dass Einsortieren danach
    wirklich geht. Ohne den Satz ist der Test rot.
  - Anzeige mit `app.css` in Chromium gemessen, bei 390, 768 und 1280 px: vollständig, ohne Abschneiden und ohne seitliches
    Scrollen. Bei 390 px sind es fünf Zeilen.
- **Risiken/Annahmen:** Die Meldung erscheint als Hinweis unten und verschwindet nach 4,2 s, wie alle Fehlerhinweise der
  Ladenpost. Bei rund 240 Zeichen ist das knapp zum Lesen; die Dauer ist nicht geändert.
- **Nächste Stufe:** keine.
