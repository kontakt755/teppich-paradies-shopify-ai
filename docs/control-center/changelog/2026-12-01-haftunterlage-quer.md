## 2026-12-01 · Rollenware-Rechner: Haftunterlage darf quer liegen

- **Geaendert:** Der Rechner prüft für die Haftunterlage beide Verlegerichtungen und nimmt die günstigere
  (400 × 350 cm: 3 Bahnen quer = 12 laufende Meter statt 4 Bahnen = 16). Bei Gleichstand bleibt sie längs.
  Quer gelegte Unterlagen heißen im Rechner „… Bahnen quer“ und tragen im Warenkorb „Verlegung: quer zum
  Teppich“. Bei Räumen aus mehreren Teppichbahnen bleibt die Rechnung wie bisher längs. Entscheidung des
  Inhabers vom 01.12.
- **Getestet:** `qa/tests/tp-rollware-haftunterlage.test.mjs` (6 Fälle), `npm run -s pruefen`.
- **Risiken/Annahmen:** Artikelpreise unverändert; es ändert sich nur die berechnete Menge. Die Unterlage hat
  keine Laufrichtung (Annahme aus der Freigabe).
- **Naechste Stufe:** keine.
