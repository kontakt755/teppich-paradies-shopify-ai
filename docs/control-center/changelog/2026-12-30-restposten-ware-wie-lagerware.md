## 2026-12-30 · Restposten-Ware: nichts zu klaeren, zuschneiden statt bestellen

- **Geaendert:** Verkaufte Restposten-Ware (Restrolle, Kettelteppich, Raummass, Zuschnitt, Sonderposten) erkennt die
  Bestelluebersicht jetzt auch an der Artikelnummer; der Bestellexport liefert bei Ware keine Tags, und echte Restrollen
  tragen die Produktart ihrer Ware. Sie macht die Bestellung nicht mehr rot ("ohne Großhändler-ID", "Lieferant nicht
  zugeordnet", "Einkaufsmenge ungeklaert") und verdeckt damit nicht mehr die To-dos der uebrigen Positionen. Das Control
  Center fuehrt sie wie Lagerware: Weg "aus Lager", "Wer wartet" sagt "Aus eigenem Lager zuschneiden", kein "Ware
  bestellen", "Ware ist bestellt" laesst sie aus.
- **Getestet:** Drei neue Tests, vorher rot. Vergleich alt/neu am aktuellen Bestellexport (396 Bestellungen): Ampeln,
  Hinweise, To-dos und "Wer wartet" gleich, das Kennzeichen steht nur an drei abgeschlossenen Bestellungen. `npm run
  pruefen`. Nicht geprueft: Anzeige im Browser.
- **Risiken/Annahmen:** Jede Ware mit einer Restposten-Artikelnummer liegt im Laden (Inhaber 2026-12-01). Fertige
  Sonderposten (SP-…) heissen in "Wer wartet" ebenfalls "zuschneiden", obwohl nichts zu schneiden ist. Restposten-Muster
  unveraendert.
- **Naechste Stufe:** Offene Ware ohne Artikelnummer haelt weiter die ganze Bestellung an (Issue #3623, wartet auf
  Entscheidung).
