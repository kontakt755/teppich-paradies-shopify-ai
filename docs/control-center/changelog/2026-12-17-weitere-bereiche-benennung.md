## 2026-12-17 · Weitere Bereiche: ein Name je Ziel

- **Geaendert:** Auf „Heute“ unter „Weitere Bereiche“ heißt der Chip zur Technik-Seite jetzt „Technik“ (wie ihre Überschrift, vorher „Shop & Technik“) und die unklare „Bisherige Gesamtübersicht“ heißt „Alles auf einer Seite“. Hilfetext angepasst. Befund 4 aus `docs/audits/2026-12-17-control-center-pruefung.md`.

- **Getestet:** `tests/weitere-bereiche-benennung.test.mjs`, `npm run dashboard:test`.

- **Risiken/Annahmen:** Nur Beschriftung, keine Route geändert. Befund 5 (Tippziele 44 px) ist bereits erledigt (`app.css`, `pointer: coarse` und `max-width: 860px`).

- **Nächste Stufe:** Aufgaben haben weiter vier Wege (Befund 3), Entscheidung beim Inhaber.
