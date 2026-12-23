## 2026-12-16 · Google-Bewertung im Shop wird wieder abgerufen (#3167)

- **Geaendert:** Die Datenquelle des Bewertungs-Widgets verlangt seit Dezember ein Widget-Token und antwortete dem Monatslauf mit HTTP 400. `scripts/google-bewertung.mjs` laedt jetzt unser Widget im Headless-Browser und liest dessen eigene Antwort fuer Note und Anzahl mit. Kein Token, kein Konto, keine App; Sprunggrenzen, Gegenprobe und To-do bleiben wie bisher.
- **Getestet:** `qa/tests/google-bewertung.test.mjs`, `npm run -s pruefen`; echter Lesetest: 4,9 aus 247, gleich mit dem oeffentlichen Google-Profil vom selben Tag.
- **Risiken/Annahmen:** Die Quelle bleibt undokumentiert und haengt am Widget. Liefert es nichts mehr, bleibt der letzte Wert im Shop stehen und das To-do erscheint. Offizieller Ersatz bleibt die Business Profile API (w-555).
- **Naechste Stufe:** keine geplant.
