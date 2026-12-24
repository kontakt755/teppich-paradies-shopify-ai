## 2026-12-24 · AB-Abgleich: drei Fälle von falschem „passt“ behoben (Schalter bleibt aus)

- **Geaendert:** Bei Meterware wird neben der Länge die Fläche verglichen, eine falsche Rollenbreite fällt auf. Ein
  Farbcode, der in einem Zeichen abweicht, ist eine Abweichung; eine andere Artikelnummer bei gleichem Namen ist „nicht
  prüfbar“, und „Artikel“ gilt dann nicht als verglichen. Soll die Ware zu uns oder zum Kettler und die
  Auftragsbestätigung nennt die Adresse des Kunden, ist das eine Abweichung. Bei Abholung zählt die gedruckte Adresse
  nicht mehr; soll die Ware direkt zum Kunden, ist „Abholung“ eine Abweichung.
- **Getestet:** Ergänzungen in `operations/tests/ab-abgleich.test.mjs` und `docs/ai-dashboard/tests/lieferbelege.test.mjs`,
  nur erfundene Daten; jede Korrektur einzeln zurückgebaut, jedes Mal rot.
- **Risiken/Annahmen:** Ohne Schalter ändert sich im Control Center nichts. Lieferanten mit eigenem Nummernkreis stehen
  öfter als „nicht prüfbar“ da.
- **Nächste Stufe:** unabhängige Prüfung, dann Entscheidung des Inhabers über den Schalter.
