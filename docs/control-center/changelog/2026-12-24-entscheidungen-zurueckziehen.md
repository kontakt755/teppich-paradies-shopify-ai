## 2026-12-24 · Offene Fragen lassen sich zurückziehen und berichtigen

- **Geändert:** `npm run -s entscheidungen -- zurueckziehen <id>` schließt eine überholte offene Frage ohne Antwort, mit Grund und optionalem Verweis; sie verschwindet aus „Entscheidungen“ und bleibt über die Suche als „zurückgezogen, nicht entschieden“ auffindbar. `-- berichtigen <id>` ersetzt Text oder Optionen einer offenen Frage und hält die alte Fassung im Verlauf fest.
- **Getestet:** neue Tests `entscheidungen-zurueckziehen` (auch über den unveränderten Hook); `npm run -s pruefen`.
- **Risiken/Annahmen:** Ein Dashboard-Dienst mit altem Stand zeigt eine zurückgezogene Frage bis zum nächsten Ausrollen noch als offen; wird sie dort beantwortet, gilt die Antwort. Wer eine Frage im Browser schon geöffnet hat, sieht nach einer Berichtigung bis zum Neuladen die alte Fassung.
- **Nächste Stufe:** keine.
