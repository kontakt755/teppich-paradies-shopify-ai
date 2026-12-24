## 2026-12-24 · Offene Fragen lassen sich zurückziehen und berichtigen

- **Geändert:** `npm run -s entscheidungen -- zurueckziehen <id>` schließt eine überholte offene Frage ohne Antwort, mit Grund und optionalem Verweis; sie verschwindet aus „Entscheidungen“ und bleibt über die Suche als „zurückgezogen, nicht entschieden“ auffindbar. `-- berichtigen <id>` stellt eine offene Frage mit berichtigtem Text unter neuer Nummer und zieht die alte Fassung mit Verweis zurück.
- **Getestet:** neue Tests `entscheidungen-zurueckziehen` (auch über den unveränderten Hook); `npm run -s pruefen`.
- **Risiken/Annahmen:** Ein Dashboard-Dienst mit altem Stand zeigt eine zurückgezogene Frage bis zum nächsten Ausrollen noch als offen; wird sie dort beantwortet, gilt die Antwort. Eine Antwort auf eine schon berichtigte Fassung weist das Control Center ab; die Seite muss neu geladen werden.
- **Nächste Stufe:** keine.
