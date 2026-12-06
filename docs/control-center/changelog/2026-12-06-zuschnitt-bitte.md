## 2026-12-06 · Zuschnitt-Bitte: Mail an verkauf@, wenn etwas von der Rolle zu schneiden ist

- **Geändert:** Für jede bezahlte, offene Bestellung mit Restposten-Ware (Restrolle, Kettelteppich, Raummaß, Zuschnitt) oder einer
  Unterlage aus der Lagerrolle geht automatisch eine interne Mail an das Laden-Postfach: Kommission, Artikel, Farbe, Rolle,
  Zuschnittmaß, Menge, Ausführung, Versandart, Frist (nächster Werktag) und Link. Dazu entsteht je Position die Laden-Aufgabe
  „Rolle schneiden“. Eine Mail je Bestellung, nie doppelt, ein unklarer Versand wird nie wiederholt. Ohne Schalter
  (`sekretaer/zuschnitt-bitte.json`) wird nichts gesendet, der Text liegt nur im Journal. Bestellungen vor dem Stichtag
  bekommen nie eine Mail. Für den Sekretär-Bericht gibt es `zuschnittFuerBericht`.
- **Getestet:** `operations/tests/zuschnitt-bitte.test.mjs` (11 Fälle: Erkennung, eine Mail je Bestellung, kein Doppelversand,
  unklar nie wiederholt, inaktiv, Stichtag, Aufgabe einmal), `npm test`, `npm run -s pruefen`.
- **Risiken/Annahmen:** Restposten-Ware wird an der SKU-Form erkannt (Einzelstücke `SP-…` brauchen keinen Zuschnitt). Der Dienst muss
  nach dem Merge neu gestartet werden; eingeschaltet wird die Mail erst mit `{ "aktiv": true }` im Privatordner. Die Ansicht
  „Noch zu schneiden“ zeigt Restposten-Ware nicht, die Rückmeldung läuft dort über die Laden-Aufgabe.
- **Nächste Stufe:** Schalter einlegen und die erste echte Mail prüfen; danach ggf. Restposten in „Noch zu schneiden“ aufnehmen.
