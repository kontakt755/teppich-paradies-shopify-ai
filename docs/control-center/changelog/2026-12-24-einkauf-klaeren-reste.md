## 2026-12-24 · "Lieferant nicht zugeordnet": drei Randfaelle

- **Geaendert:** (1) Laeuft fuer Ware ohne Lieferant schon eine Anfrage, steht "Anfrage nachfassen" zusaetzlich zu "Zuerst
  klären". (2) Fehlt der Lieferant nur einzelnen Positionen, blendet der Block "Musterautomatik" nur noch deren Muster aus,
  nicht alle Musterfaelle der Bestellung. (3) Lagerware ohne Lieferant steht nicht mehr in "Einkauf klaeren" und im
  Sekretaer-Bericht, wie schon in den To-dos.
- **Getestet:** Je Punkt ein Test mit Rueckbau-Probe; Vergleich am aktuellen Bestellexport; `npm run pruefen`.
- **Risiken/Annahmen:** Ist die Regeldatei der Lagerware unlesbar, bleibt die Bestellung in der Liste. "Wer wartet" zeigt
  weiter genau einen Schritt je Bestellung. Restposten-Ware mit Artikelnummer, aber ohne Lieferant bleibt "Zuerst klären":
  ohne diesen Grund stuende sie als "Ware bestellen" da, obwohl sie im Laden liegt.
- **Naechste Stufe:** Restposten-Ware in den To-dos und in "Wer wartet" wie Lagerware behandeln (Issue #3623).
