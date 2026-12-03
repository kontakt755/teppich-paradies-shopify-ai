## 2026-12-03 · Heute: technische Störungen in einer Zeile, keine Doppelmeldungen

- **Geändert:** Ab zwei technischen Störungen (Mac-Dienst, Shop-Kontrolle, Tailscale, Speicher, Sicherung,
  Datenstand, Betrieb) steht auf „Heute“ eine Zeile „Technik: N Störungen“, die alle nennt, statt je einer roten
  Zeile (w-506). „Dashboard-Update hängt“ und „Claude-Gedächtnis nicht hochgeladen“ sind jetzt To-dos beim Inhaber
  (vorher nur unter Insights und in der Zeile „Daten“ fälschlich als „Datenquelle veraltet“ gezählt). Ein roter
  Shop steht nur noch unter „Probleme“, nicht zusätzlich in der Inhaberzeile. „N Angebote nachfassen“ (w-515)
  bleibt unverändert in der Inhaberzeile.
- **Getestet:** `npm run dashboard:test` (neu `tests/stoerungen.test.mjs`, Bündel-Fall in `tests/shop-start.test.mjs`),
  `npm run -s pruefen`, `npm run dashboard:pruefen` (Heute, 1440 und 390 px).
- **Risiken/Annahmen:** Die Chip-Zahlen der Alltagssichten rechnen jetzt je Sicht die ganze Liste (vier Ableitungen
  statt einer); bei den üblichen Datenmengen ohne spürbaren Unterschied. Eine einzelne Störung bleibt unverändert.
- **Nächste Stufe:** Mac-Mitteilungen, die dasselbe wie „Heute“ melden (Claude-Anmeldung, Datenstand), nach
  Entscheidung des Inhabers abschalten.
