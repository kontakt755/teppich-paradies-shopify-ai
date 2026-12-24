## 2026-12-24 · "Lieferant nicht zugeordnet": vier Randfaelle

- **Geaendert:** (1) Restposten-Ware wird auch an der Form der Artikelnummer erkannt und gilt nicht als "Lieferant nicht
  zugeordnet" (der Export liefert an Ware keine Tags). (2) Laeuft fuer Ware ohne Lieferant schon eine Anfrage, steht
  "Anfrage nachfassen" zusaetzlich zu "Zuerst klären". (3) Fehlt der Lieferant nur einzelnen Positionen, blendet der Block
  "Musterautomatik" nur noch deren Muster aus, nicht alle Musterfaelle der Bestellung. (4) Lagerware ohne Lieferant steht
  nicht mehr in "Einkauf klaeren" und im Sekretaer-Bericht, wie schon in den To-dos.
- **Getestet:** Je Punkt ein Test mit Rueckbau-Probe; Vergleich am aktuellen Bestellexport; `npm run pruefen`.
- **Risiken/Annahmen:** Ist die Regeldatei der Lagerware unlesbar, bleibt die Bestellung in der Liste. "Wer wartet" zeigt
  weiter genau einen Schritt je Bestellung. Fehlt die Artikelnummer, haelt das wie bisher die ganze Bestellung an.
- **Naechste Stufe:** Fehlende Artikelnummer ebenso je Position behandeln (eigene Entscheidung, Issue #3623).
