## 2026-11-30 · Packstation: Muster ausgelaufener Produkte lassen sich packen (#2442)

- **Geändert:** Wird ein Produkt samt Musterprodukt nach der Bestellung archiviert, zeigte die Packstation
  „Zuordnung fehlt“ und ließ den Umschlag nicht packen. Sagen die Lieferantenangaben eindeutig, welches Muster es
  ist (Name und Farb- oder Artikelnummer, nicht mehrdeutig), ist das jetzt die Zuordnung. Einen Produktaufkleber
  gibt es nicht; die Zeile sagt „von Hand aufs Muster schreiben“ mit der bestellten Farbe. Das gilt auch für Muster
  über das Sammelprodukt „Kostenloses Muster“. Das Begleitblatt kommt ohne QR-Code zur Produktseite
  („Nicht mehr im Sortiment“); sind alle Muster ausgelaufen, fragt Schritt 3 nach etwas Ähnlichem, statt zum
  Bestellen aufzufordern. Archiviertes wird im Shop nicht wieder angezeigt.
- **Getestet:** neue Tests in `muster-packen.test.mjs` und `muster-begleitblatt.test.mjs` (vorher rot, jetzt grün),
  Packliste und Begleitblatt lesend gegen den echten Datenstand, `npm run -s pruefen`, `npm run dashboard:pruefen`.
- **Risiken/Annahmen:** Wortlaut auf dem Blatt ist ein Vorschlag. Menge und Bestellposition müssen weiter stimmen;
  ohne eindeutige Lieferantenangaben bleibt der Umschlag unter „Zu klären“. Der Reiter Musteraufkleber in der
  Bestellung zeigt für Archiviertes weiter keine Zuordnung (dort geht es nur um Aufkleber).
- **Nächste Stufe:** keine.
