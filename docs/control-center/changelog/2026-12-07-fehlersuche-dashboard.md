## 2026-12-07 · Fehlersuche: Doppelklick, beschädigte Ablage, Datum nach Mitternacht

- **Geändert:**
  - Upload-Links (Fotos der Monteure): Ist `social/upload-links.json` beschädigt, galt sie bisher als leer, und der nächste neue Link überschrieb sie mit genau einem Eintrag. Alle gemerkten Links waren dann weg. Jetzt bricht „Neuer Link“ bzw. „Sperren“ mit „beschädigt – nichts überschrieben“ ab. Die Ansicht zeigt die Zugänge weiter, nur ohne Link zum Kopieren.
  - API: Ein Körper, der kein JSON-Objekt ist (`null`, Liste, Zahl), endet mit 400 „JSON-Objekt erwartet“ statt mit einem Serverfehler 500.
  - Bestellen: Die Statusknöpfe („Ist eingetroffen“, „Beim Kettler abgeholt“, „Erledigt“ …) sperren sich während der Anfrage wie die übrigen Knöpfe dort. Ein Doppelklick bucht nur einmal. Nach einem Fehler sind sie wieder klickbar.
  - Laden: Solange dieselbe Anfrage gespeichert und neu geladen wird, zählt sie kein zweites Mal. Mit Enter und dann einem Klick auf „Speichern“ entstand dieselbe Aufgabe sonst zweimal. Andere Zeilen bleiben währenddessen klickbar.
  - Arbeit: „Heute fällig“ und „überfällig“ zählen den Kalendertag in Berlin. Bisher galt zwischen Mitternacht und 1 Uhr (Sommer: 2 Uhr) noch das UTC-Datum vom Vortag.
  - Neue Aufträge: Die Website einer Firma wird nur als http(s)-Adresse verlinkt (`sichereUrl`, wie bei den Ausschreibungen).
- **Getestet:** `docs/ai-dashboard/tests/fehlersuche-oberflaeche.test.mjs` und `fehlersuche-api.test.mjs`: Jeder der sieben Tests schlug vor der Korrektur fehl. Dazu `npm run -s pruefen` und `npm run dashboard:pruefen` (Desktop und Handy).
- **Risiken/Annahmen:** Kein Endpunkt erwartet eine Liste als Körper (alle Aufrufe in der Oberfläche geprüft). Bestell- und Musterweglogik bleibt unverändert, ebenso die Server-Seite der Statusbuchung.
- **Nächste Stufe:** Offen und bewusst nicht geändert (geringe Wirkung): „Muster nicht verfügbar – abschließen“ wiederholt nach einem Teilfehler auch die schon gebuchten Bestellungen. Fall-Marken und Kundentermine nehmen Schlüssel wie `__proto__` an, ohne sie zu speichern.
