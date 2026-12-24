## 2026-12-24 · Prüfschritt findet auch Kundendaten, Kalkulation und Geschäftszahlen

- **Geaendert:** `npm run -s vertraulich:guard` gleicht den eigenen Zweig mit den privaten Kundendaten ab (voller Name, Mail,
  Telefon, Straße mit Hausnummer), dazu eigene Kundennummern bei Lieferanten, Rechnungsnummern ab acht Stellen, Werbe- und
  Händlerkonto. Neue feste Muster: Einkauf mit Faktor oder Prozentsatz und Kontonummern (Fehler), Umsatz, Bestellzahl und
  Budget mit Zahl in Doku und Daten (Hinweis). Neu ist `-- --bestand` für alle eingecheckten Dateien. In der CI laufen die
  festen Muster über den ganzen Bestand, bei reinen Doku-PRs jetzt ebenfalls; dort steht nur die Anzahl je Regel.
- **Getestet:** `qa/tests/vertraulich-guard.test.mjs` (erfundene Daten, frische Test-Repositories), Lauf über den ganzen Bestand.
- **Risiken/Annahmen:** Die Kundendaten liegen nur privat und werden nur gelesen; ein Treffer nennt Ort und Art, nie den Wert.
  Fehlen sie, meldet der Schritt „Kundenabgleich übersprungen“. In `pruefen` bleibt er ein Hinweis, der nicht blockiert.
  Bekannte Fehlalarme stehen mit Grund in `scripts/vertraulich-ausnahmen.json`.
- **Naechste Stufe:** Kontonummern in die private Liste eintragen; der Inhaber entscheidet, ob der Schritt später blockiert.
