## 2026-12-24 · AB-Abgleich: vier Reste aus der Prüfung behoben (Schalter bleibt aus)

- **Geaendert:** Nennt eine Auftragsbestätigung mehr gleiche Stücke als bestellt, fällt das auch bei mehreren Positionen
  auf. Zwei Zeilen „je 1 Stück“ zählen zusammen. Bei Meterware ohne Fertigmaß zählt neben der Länge die Stückzahl. Kann
  die Postleitzahl der Lieferanschrift nicht verglichen werden (nur unsere trotz Direktlieferung, Sammel-AB, kein
  Lieferziel, Lieferweg nicht vermerkt), steht das als „nicht prüfbar“ da statt „passt“. Positionsnummern wie „00500“
  gelten nicht mehr als Postleitzahl.
- **Getestet:** Ergänzungen in `operations/tests/ab-abgleich.test.mjs`, `ab-zuordnung.test.mjs` und
  `docs/ai-dashboard/tests/lieferbelege.test.mjs`, nur erfundene Daten; jede Korrektur einzeln zurückgebaut, jedes Mal rot.
- **Risiken/Annahmen:** Ohne Schalter ändert sich im Control Center nichts, nur der Befehl `belege -- ab-abgleich` meldet
  mehr. Steht gar keine Postleitzahl auf der AB, wird sie wie bisher nur nicht als verglichen genannt.
- **Nächste Stufe:** unabhängige Prüfung, dann Entscheidung des Inhabers über den Schalter.
