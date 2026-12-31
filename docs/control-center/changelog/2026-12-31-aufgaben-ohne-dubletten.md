## 2026-12-31 · Aufgaben erfassen: Doppelklick und Wiederholung legen nichts doppelt an

- **Geändert:** „Schnell erfassen“ und „Liste einfügen“ geben jedem Speichern eine Kennung mit. Kam die
  Antwort nicht an und wird dieselbe Eingabe innerhalb von 10 Minuten noch einmal gespeichert, bleibt es bei
  einem Eintrag („War schon gespeichert – nicht doppelt angelegt“). Doppeltes Strg+Enter und ein Doppelklick
  auf „Als einzelne Aufgaben anlegen“ speichern nur einmal. Eine abgebrochene Eingabe vererbt ihren Titel
  nicht mehr an die nächste Aufgabe. Eine späte Antwort schließt keinen inzwischen neu geöffneten Dialog mehr. Verglichen wird nie der Titel: Gleichnamige Aufgaben bleiben getrennt,
  vorhandene Einträge werden weder zusammengelegt noch gelöscht.
- **Getestet:** `docs/ai-dashboard/tests/aufgaben-dubletten.test.mjs` mit erfundenen Daten (Dialog, API,
  Server-Route, Rollen); die Dubletten-Fälle waren am alten Stand rot.
- **Risiken/Annahmen:** Nach Neuladen der Seite ist die Kennung weg, dann hilft nur der Hinweis „Gibt es das
  vielleicht schon?“. Erfassen zwei Personen dasselbe, bleiben beide Einträge stehen.
- **Nächste Stufe:** keine.
