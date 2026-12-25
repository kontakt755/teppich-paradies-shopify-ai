## 2026-12-24 · Teilversand: versendete Position gilt nicht mehr als ungeklaerte Einkaufsmenge

- **Geaendert:** War von einer Bestellung ein Teil der Ware schon versendet, zaehlte die versendete Position als
  "Einkaufsmenge UNGEKLAERT": Die Ampel wurde gelb, die Bestellung stand in "Einkauf klaeren" und im Sekretaer-Bericht,
  und die Warenbestellungen nannten "Einkaufsmenge klaeren" statt des echten naechsten Schritts. Gezaehlt wird jetzt nur,
  was noch offen ist (`mengeZuKlaeren()` in `operations/lib/bestelluebersicht.mjs`; dieselbe Bedingung in
  `docs/ai-dashboard/lib/shop-bestellarbeit.mjs`).
- **Getestet:** Neue Tests rot auf dem alten Stand, gruen mit der Aenderung; offene Ware mit wirklich unklarer Menge
  bleibt gelb und in der Liste. Vergleich am aktuellen Bestellexport; `npm run pruefen`.
- **Risiken/Annahmen:** Reine Anzeige. Die Bestellmenge an der Position, Bestellgruppen, Bestellmails und die
  Belegbuchung sind unveraendert.
- **Naechste Stufe:** keine.
