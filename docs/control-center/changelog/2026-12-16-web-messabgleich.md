## 2026-12-16 · Webbestellungen und GA4

- **Geändert:** Inhaber sehen unter Onlineshop im Reiter Gewinn den Zeitraum und getrennte Summen für fehlende Treffer und offene Herkunft. Bei fehlendem oder ungültigem Bericht bleibt die Messquote offen. Keine laufende Anbindung, kein Pixelwechsel.
- **Quelle:** ShopifyQL `FROM sales SHOW orders GROUP BY order_id, sales_channel, order_referrer_source` und GA4 `purchase` mit transactionId, sessionSourceMedium und platform. Nur vollständige Berichte mit identischen abgeschlossenen Berliner Kalendertagen, beide Grenzen einschließlich. Vorab Zeiträume, Zeitzonen, Seitenzahl, Stichproben und Schwellenwerte prüfen.
- **Import:** `node operations/scripts/web-messabgleich.mjs` liest über stdin die validierten Summen oder JSON mit shop und ga. Beide enthalten von, bis (JJJJ-MM-TT), zone (Europe/Berlin), vollstaendig (true), rows, GA4 zusätzlich event (purchase) und rowCount. Nur mit `--speichern` landen die erlaubten Summen in der privaten Datei kennzahlen/web-messabgleich.json. Keine Kennungen in Git oder Protokolle schreiben.
- **Getestet:** Synthetische Fälle für Zeitumstellung, Dubletten, Rechte und unvollständige Berichte. Ein Treffer belegt keine Bezahlung oder Werbewirkung.
- **Risiken/Annahmen:** Ein Einzelabgleich setzt vollständige Berichte voraus. Die Aktualisierung erfolgt über den lokalen Import.
- **Nächste Stufe:** Summenbericht im privaten Dienst einlesen und Inhaberansicht am Mac prüfen.
