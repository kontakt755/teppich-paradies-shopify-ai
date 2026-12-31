## 2026-12-30 · Kunden "Zu tun": teilweise erstattet zaehlt als bezahlt

- **Geaendert:** Eine teilweise erstattete Bestellung gilt in der Kundenansicht jetzt wie in den To-dos als bezahlt. Ihr
  naechster Schritt kommt damit aus der Zeitleiste (z. B. "Ware beim Lieferanten bestellen"). Vorher
  stand dort "Nichts offen", obwohl ein Rest noch zu liefern war, oder nur der Hinweis, was fehlt. Dieselbe Regel gilt
  damit auch fuer "Kunde ist dran" in der Ansicht Laden.
- **Getestet:** Neuer Test, auf dem alten Stand rot. Vergleich alt/neu am aktuellen Bestellexport: zwei
  laufende, teilweise erstattete Bestellungen wechseln vom Hinweis "ohne Großhändler-ID · Noch nicht versendet" auf den
  Schritt der Zeitleiste, alle uebrigen Zeilen gleich. `npm run pruefen`. Nicht geprueft: Anzeige im Browser.
- **Risiken/Annahmen:** Ganz erstattet, storniert oder unbezahlt bleibt wie bisher. Die Bestellautomatik fuer Muster und
  der Bestell-Assistent halten bei teilweise erstatteten Bestellungen weiter an; dort prueft ein Mensch.
- **Naechste Stufe:** Keine.
