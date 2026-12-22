## 2026-12-16 · Bestellexport kennt die Herkunft von Webbestellungen

- **Geaendert:** Webbestellungen bekommen im Export das Feld `herkunft` (erster und letzter Besuch: Kanal, Medium, numerische Kampagnen-ID aus fester Erlaubnisliste; keine Adressen, Klick-IDs oder Suchbegriffe). Status `bereit`, `nicht_bereit`, `fehlt` oder `nicht_abgefragt`. Eigene, optionale Abfrage: scheitert sie, läuft der Bestellexport weiter und der Laufhinweis nennt es.
- **Getestet:** `operations/tests/orders-herkunft.test.mjs` mit synthetischen Daten (Normalisierung, Status, Stapel, Zugriffs- und Schemafehler). Keine Live-Abfrage.
- **Risiken/Annahmen:** Feldzugriff mit dem vorhandenen Token ist ungeprüft. Scheitert ein Lauf, stehen frisch abgerufene Bestellungen bis zum nächsten erfolgreichen Lauf auf `nicht_abgefragt`. Einwilligungen unverändert.
- **Nächste Stufe:** nach dem ersten echten Lauf prüfen, wie oft `bereit` vorkommt.
