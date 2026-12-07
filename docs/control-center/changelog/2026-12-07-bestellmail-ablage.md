## 2026-12-07 · Bestell-Assistent: gesendete Bestellmail landet in „04 Bestellungen“

- **Geändert:** Die Kopie (Bcc) einer vom Bestell-Assistenten gesendeten Bestellmail lag ungelesen im Posteingang. Beim nächsten Postfach-Abgleich wird ihr Verlauf jetzt nach „04 Bestellungen“ gelegt und aus dem Posteingang genommen (umkehrbar, über `verlaufVerschieben`); misslingt das, wird es beim nächsten Abgleich erneut versucht. Antworten des Lieferanten kommen wie gewohnt in den Posteingang.
- **Getestet:** `operations/tests/bestell-assistent.test.mjs` (61/61), `npm run -s pruefen -- --ohne themecheck`. Live: die Mail zu B2 (#1268) am 07.12. von Hand auf demselben Weg abgelegt.
- **Risiken/Annahmen:** keine neuen.
- **Nächste Stufe:** keine.
