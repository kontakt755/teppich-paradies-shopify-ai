## 2026-12-06 · Bestellmail: Großhandelsname, Kollektionen ohne Raummaß, Ketteln nur über uns

- **Geändert:** Jede Warenposition der Bestellmail nennt den Namen des Artikels beim Großhändler
  (`einkauf.lieferant_produktname`, Zeile „Bezeichnung: …“), wenn er gepflegt ist (Inhaber 06.12.); `resolve.mjs`
  liest dafür `lieferant_produktname` und `lieferant_kollektion` mit. Neue Stammdatenfelder je Lieferant:
  `ware.ohneRaummass` (Teilstrings von Kollektion/Großhandelsname) und `ware.ohneRaummassPufferCm` (Standard wie
  sonst 3 cm, Inhaber 06.12.: „überall 3 cm“). Für solche Kollektionen bestellt der Kettler-Weg ein Stück in voller
  Rollenbreite; die Länge ist die längere Seite, die samt 3 cm Puffer quer in die Rolle passt, plus Puffer,
  auf ganze cm aufgerundet, Menge in Laufmetern. Passt das Fertigmaß nicht, steht die Position unter „fehlt“.
  Der Bestelldialog beschriftet diesen Fall eigens. Der Bestell-Assistent bietet für gekettelte Ware keine
  Alternative mehr an, in der der Lieferant selbst kettelt, wenn `ware.kettelnMoeglich` aus ist (Inhaber 06.12.:
  bei A und C immer über unseren Kettler).
- **Getestet:** `operations/tests/lieferanten.test.mjs` (Bezeichnung, volle Breite + 3 cm, Übergröße, Querpuffer
  398/397 cm, Aufrunden, Stammdatenprüfung), `operations/tests/bestell-assistent.test.mjs` (keine Kettel-Alternative
  ohne `kettelnMoeglich`), `docs/ai-dashboard/tests/kettelpuffer-hinweis.test.mjs`, `npm run -s pruefen`. Echte
  Bestellung lokal nachgerechnet, nichts gesendet: 306 × 419 cm auf 400er-Rolle ergibt 4,22 lfm in voller Breite.
- **Risiken/Annahmen:** Die Rollenbreite kommt aus „_Zuschnitt aus Rolle“ der Position oder aus dem
  Großhandelsnamen („400 cm“); fehlt beides, geht die Position nicht raus. Die Kopierliste der Bestellübersicht
  (`kettelZusatz`) und die EK-Schätzung kennen die Stammdaten nicht und nennen weiter den Raummaß-Zuschnitt.
- **Nächste Stufe:** Kopierliste und EK-Schätzung (`bestellwarnung.mjs`) an dieselbe Regel anbinden.
