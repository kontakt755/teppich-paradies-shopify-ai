## 2026-12-06 · Bestellmail: Großhandelsname und Kollektionen ohne Raummaß

- **Geändert:** Jede Warenposition der Bestellmail nennt den Namen des Artikels beim Großhändler
  (`einkauf.lieferant_produktname`, Zeile „Bezeichnung: …“), wenn er gepflegt ist (Inhaber 06.12.); `resolve.mjs`
  liest dafür `lieferant_produktname` und `lieferant_kollektion` mit. Neue Stammdatenfelder je Lieferant:
  `ware.ohneRaummass` (Teilstrings von Kollektion/Großhandelsname) und `ware.ohneRaummassPufferCm` (Standard 5 cm).
  Für solche Kollektionen bestellt der Kettler-Weg ein Stück in voller Rollenbreite, Länge = längere Seite, die in
  die Rolle passt, plus Puffer, Menge in Laufmetern. Passt das Fertigmaß nicht in die Rolle, steht die Position
  unter „fehlt“ und geht nicht raus.
- **Getestet:** `operations/tests/lieferanten.test.mjs` mit 4 neuen Tests (Bezeichnung, volle Breite + 5 cm,
  Übergröße, Stammdatenprüfung), `npm run -s pruefen`. Echte Bestellung lokal nachgerechnet, nichts gesendet:
  306 × 419 cm auf 400er-Rolle ergibt „4,24 lfm in voller Rollenbreite 400 cm (Zuschnitt 424 cm Länge)“.
- **Risiken/Annahmen:** Die Rollenbreite kommt aus „_Zuschnitt aus Rolle“ der Position oder aus dem
  Großhandelsnamen („400 cm“); fehlt beides, geht die Position nicht raus. Die Kopierliste der Bestellübersicht
  (`kettelZusatz`) und die EK-Schätzung kennen die Stammdaten nicht und nennen weiter den Raummaß-Zuschnitt.
- **Nächste Stufe:** Kopierliste und EK-Schätzung (`bestellwarnung.mjs`) an dieselbe Regel anbinden.
