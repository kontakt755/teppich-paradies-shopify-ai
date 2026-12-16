## 2026-12-16 · Kleine, günstige Teppichböden als GLS-Paket bestellen

- **Geaendert:** Teppichboden von Lieferant A, der ohnehin direkt zum Kunden geht, auf die kurze Seite gerollt unter 200 cm, geschätzt höchstens 30 kg und unter 40 €/m² (brutto, nach Rabatt), bekommt in der Bestellübersicht und beim Lieferanten den Hinweis „Klein & günstig: als GLS-Paket bestellen. Nach AB prüfen, was berechnet wird.“ Die Bestellmail bittet dann um Versand als GLS-Paket, Kosten in der AB und Sendungsnummer. Regel: `operations/lib/gls-paket.mjs`.
- **Getestet:** `operations/tests/gls-paket.test.mjs`, `npm run -s pruefen`.
- **Risiken/Annahmen:** Gewicht = Fläche × Gesamtgewicht aus der Produktsuche, ohne Verpackung. Fehlt Preis, Maß oder Gewicht, gibt es keinen Hinweis.
- **Nächste Stufe:** keine.
