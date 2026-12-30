## 2026-12-30 · Heute zeigt, wenn an einer Bestellung zu wenig bleibt

- **Geaendert:** Unter „Heute“ › Warenbestellungen steht an einer Bestellung jetzt rot „Verlust“ oder gelb „Bleibt wenig“ mit der größten Ursache, wenn nach Einkauf, Ketteln, Versand und Zahlungsgebühr zu wenig bleibt. Fehlt ein Einkaufspreis, steht dort „Gewinn nicht berechenbar“ mit Grund. Nur für den Inhaber, keine Benachrichtigung. Fehlende Einkaufspreise kommen, wo möglich, aus Belegen früherer Bestellungen. Behoben: Bei Teppichen mit Festpreis rechneten Bestelldialog und Onlineshop den Einkauf mit 0,01 m² und zeigten viel zu viel Gewinn. Kleine Teppiche mit Mindestpreis sind jetzt berechenbar.

- **Getestet:** Neue Tests für Ampel, Belegpreise, Festpreis und Mindestpreis; Probe gegen die geprüfte Auswertung der bisherigen Bestellungen (`npm run -s bestell-ampel -- --probe`), `npm run -s pruefen`.

- **Risiken/Annahmen:** Es ist eine Schätzung. Die Grenzen (15 %, 20 €) sind eine Annahme. Hängt das Ergebnis nur an Zuschnitt oder Lieferweg, steht eine Spanne statt Rot.

- **Nächste Stufe:** Fehlende Einkaufspreise für Zubehör nachtragen.
