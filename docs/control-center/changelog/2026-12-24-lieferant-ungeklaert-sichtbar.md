## 2026-12-24 · Position ohne Lieferant bleibt in der Bestelluebersicht sichtbar

- **Geaendert:** Offene Ware mit Artikelnummer, aber ohne zugeordneten Lieferanten macht die Auftragsampel und die
  Positionsampel rot ("Lieferant nicht zugeordnet"; bisher gruen). Die Bestellung steht damit auch in "Einkauf klaeren"
  (mit diesem Grund) und im Sekretaer-Bericht (dort wie bisher nur die Nummer). Ausgenommen: Eigenleistung,
  Bestandsabgang und das Muster eines Restpostens. Das stille Abhaken laut Beleg bleibt unveraendert.
- **Getestet:** Neue Tests rot auf dem alten Stand, gruen mit der Aenderung; ein Test haelt fest, dass die rote Ampel
  keine Belegbuchung aufhaelt. Vergleich am aktuellen Bestellexport ohne Unterschied; `npm run pruefen`.
- **Risiken/Annahmen:** Muster ohne Lieferant machen die Ampel rot, stehen aber wie bisher nicht in "Einkauf klaeren"
  (ihre Klaerung meldet die Musterautomatik).
- **Naechste Stufe:** keine.
