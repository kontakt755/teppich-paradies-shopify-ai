## 2026-12-23 · Postfach: den ganzen Tag sortieren statt zweimal

- **Geändert:** Die Vorprüfung von `gmail-aufraeumen` startet das Sortieren jetzt, sobald eine neue Mail da ist und
  der letzte Lauf mindestens anderthalb Stunden her ist (`SORTIER_STUNDEN`). Bisher wartete jede neue Mail auf das
  Bündel um 8 oder 14 Uhr; was nach 14 Uhr kam, lag bis zum nächsten Morgen. Die Telegram-Liste kommt unverändert
  nur um 8 und 14 Uhr.
- **Getestet:** `operations/tests/gmail-aufraeumen-vorpruefung.test.mjs` (neuer Fall: Mail am Nachmittag),
  `npm run -s pruefen`.
- **Risiken/Annahmen:** Höchstens sechs bis sieben KI-Läufe am Tag statt zwei, nur bei neuer Mail.
- **Nächste Stufe:** Nach einer Woche zählen, wie viele Mails im Posteingang liegen und wie viele Läufe es waren.
