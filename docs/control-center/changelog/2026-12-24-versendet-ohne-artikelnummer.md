## 2026-12-24 · Teilversand: versendete Position zaehlt nicht mehr als "ohne Großhändler-ID"

- **Geaendert:** Eine schon verschickte Position ohne Artikelnummer beim Lieferanten (z. B. ein Muster) machte die ganze
  Bestellung rot ("Zuerst klären") und verdraengte das Nachhaken der uebrigen Positionen. Gezaehlt wird jetzt nur, was noch
  offen ist (`idZuKlaeren()` in `operations/lib/bestelluebersicht.mjs`, wie `mengeZuKlaeren()`): Auftragsampel, "Was fehlt",
  "Einkauf klaeren" und Positionsampel im Auftragsband.
- **Getestet:** Neue Tests rot auf dem alten Stand, gruen mit der Aenderung; je Stelle eine Rueckbau-Probe; Vergleich am
  aktuellen Bestellexport; `npm run pruefen`.
- **Risiken/Annahmen:** Reine Anzeige. Offene Positionen und Positionen ohne Mengenangabe bleiben streng. Bestellmengen,
  Bestellgruppen, Bestellmails und Belegbuchung sind unveraendert.
- **Naechste Stufe:** keine.
