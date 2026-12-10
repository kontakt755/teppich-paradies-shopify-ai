## 2026-12-08 · Kettel-Nachrichten nur mit den Namen des Lieferanten

- **Geändert:** Die WhatsApp-Texte an Kettler und Abholer nennen die Ware nur noch so, wie sie beim Lieferanten heißt (der Name steht auf dem Stück); unser Shopname erscheint nur, wenn der Lieferantenname fehlt. Die Abholnachricht beginnt mit der Kommission und listet die Artikel einmal (gilt für beide Sprachen), danach je zwei Zeilen Deutsch und Türkisch. Doppelter Punkt nach dem Datum entfernt.
- **Getestet:** `operations/tests/kettel-nachrichten.test.mjs` (Abholtext wortgenau, kein Shopname, Stückzahl ohne Artikelnamen), `npm run -s pruefen`.
- **Risiken/Annahmen:** Fehlt bei einem Stück der Lieferantenname, zählt die Abholnachricht nur die Stücke.
- **Nächste Stufe:** keine.
