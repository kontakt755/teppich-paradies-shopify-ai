## 2026-12-24 · Einkauf: alte Lieferantenfelder nach heutiger Belegung gelesen

- **Geaendert:** Fehlt an einer Variante der Lieferant, leitet der Einkauf ihn aus den Altfeldern vom September 2026 ab.
  Diese tragen die damaligen Buchstaben; ein altes „b“ wurde als heutiger Lieferant B gelesen, gemeint ist C. Ein altes „d“
  gilt jetzt als ungeklärt. Ein gepflegter Lieferant geht weiter vor.
- **Getestet:** `operations/tests/bestelluebersicht.test.mjs` (Kombinationen der Altfelder, Vorrang von `einkauf.lieferant`,
  Ware und Muster in der ganzen Kette). Vergleich alt gegen neu am Export vom 24.12.: keine Abweichung.
- **Risiken/Annahmen:** Vorsorge, derzeit ohne betroffene Position.
- **Naechste Stufe:** keine.
