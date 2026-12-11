## 2026-12-11 · Bankabgleich: PayPal-Händler und feste Zuordnungen

- **Geaendert:** `belege:bank` ordnet eine PayPal-Lastschrift mit „Ihr Einkauf bei IONOS SE“ jetzt der
  Rechnung dieses Händlers mit gleichem Betrag zu (Güte `betrag-und-haendler`). Neu ist auch die private Datei
  `belege-archiv/bank/feste-zuordnungen.json` für Fälle ohne Regel (eine Google-Rechnung, abgebucht in zwei
  Teilen): Tag, Betrag, Namensteil und Archivdatei; ein Beleg darf dort mehrere Buchungen decken (Güte `fest`).
- **Getestet:** zwei neue Fälle in `operations/tests/belege-bank.test.mjs`, `npm run -s pruefen`.
- **Risiken:** Keine für bestehende Zuordnungen; die neue Stufe greift erst nach allen bisherigen.
- **Nächste Stufe:** Weitere Zahlungsdienstleister (Klarna, Mollie) mit Händler im Zweck ebenso behandeln.
