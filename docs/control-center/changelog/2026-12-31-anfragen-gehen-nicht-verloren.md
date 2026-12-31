## 2026-12-31 · Service-Anfragen und Rückrufe gehen nicht mehr verloren

- **Geändert:** „Bearbeiten“ bei Service-Anfragen speichert nur die Felder, die man selbst geändert hat. Haben zwei Kollegen dasselbe Feld geändert, kommt eine Meldung, statt den Eintrag des anderen zu überschreiben. Schreibt derselbe Kunde binnen 7 Tagen noch einmal, wird seine noch neue Anfrage zur selben Leistung ergänzt, sonst entsteht eine eigene; dieselbe Nachricht erscheint weiter nur einmal. Ein Rückrufwunsch, der während eines Klicks in der Rückrufliste eintrifft, bleibt erhalten.
- **Getestet:** Ältere Dialoge, gleichzeitige Änderungen, doppelt zugestellte Mails, zweite Anfragen und vorhandene Einträge ohne Umbau, alles mit Testdaten.
- **Risiken/Annahmen:** Schon offene Browserfenster speichern bis zum Neuladen wie bisher. Schickt ein Kunde mehrere verschiedene Anfragen, stehen auch mehrere in der Liste.
- **Nächste Stufe:** Befunde 4 bis 9 aus `docs/analyse/anfrage-bis-angebotsuebergabe-2026-12-31.md`.
