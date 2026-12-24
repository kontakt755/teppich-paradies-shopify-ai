## 2026-12-24 · Position ohne Lieferant bleibt sichtbar und wird nicht still abgehakt

- **Geaendert:** Offene Ware mit Artikelnummer, aber ohne zugeordneten Lieferanten macht die Auftragsampel und die
  Positionsampel rot ("Lieferant nicht zugeordnet"; bisher gruen). Die Bestellung steht damit auch in "Einkauf klaeren"
  (mit diesem Grund) und im Sekretaer-Bericht (dort wie bisher nur die Nummer). Ausgenommen: Eigenleistung,
  Bestandsabgang und das Muster eines Restpostens. Die Direktbuchung aus Herstellerrechnung oder Avisierung hakt eine
  Position ohne zugeordneten Lieferanten nur noch mit passender Belegzeile ab. Fuer zugeordnete Ware bleibt das stille
  Abhaken unveraendert.
- **Getestet:** Neue Tests rot auf dem alten Stand, gruen mit der Aenderung; Vergleich am aktuellen Bestellexport
  ohne Unterschied (Ampeln, Liste, Modell gleich); `npm run pruefen`.
- **Risiken/Annahmen:** Zwei bestehende Pruefungen verlangten das Gegenteil (Rechnung bzw. Avisierung bucht auch bei
  ungeklaertem Lieferanten ohne Belegzeile) und sind bewusst umgedreht: solche Positionen brauchen jetzt einen Klick
  oder den nachgetragenen Lieferanten.
- **Naechste Stufe:** keine.
