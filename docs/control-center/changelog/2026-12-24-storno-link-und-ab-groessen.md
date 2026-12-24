## 2026-12-24 · „Storno vom Lieferanten“ führt wieder zum Auftrag; AB-Abgleich genauer (Schalter bleibt aus)

- **Geaendert:** Die Zahl „Storno vom Lieferanten“ auf „Heute“ führte auf den am 08.12. entfernten Reiter „Belege“ und
  landete auf „Je Auftrag“, wo kein Storno steht. Sie öffnet jetzt die Bestellliste: bei einer Bestellung genau diese, bei
  mehreren die Liste mit dem Dringenden oben. AB-Abgleich: Kennzahlen wie „Serie 2000“ oder „550 g/m²“ gelten nicht mehr als Größe,
  eine Größe im Zusatzfeld der AB zählt mit, und eine abweichende Nummer neben der EAN macht den Artikel „nicht prüfbar“.
- **Getestet:** Ergänzungen in `docs/ai-dashboard/tests/uebergabe-karte.test.mjs` und `operations/tests/ab-abgleich.test.mjs`,
  nur erfundene Daten; jede Korrektur einzeln zurückgebaut, jedes Mal rot. Link bei 390 und 1440 px angeklickt.
- **Risiken/Annahmen:** Ist eine stornierte Position schon versandt oder abgehakt, zeigt die Bestellliste dafür keine rote
  Ampel; die Zahl auf „Heute“ zählt sie trotzdem. Jede andere Zahl ohne Gegenstück („Leiste 80“ gegen
  „60 mm“) bleibt „nicht prüfbar“; ein Zuschnitt- oder Dickenmaß im Zusatz kann deshalb unnötig „nicht prüfbar“ ergeben.
- **Nächste Stufe:** Entscheidung des Inhabers, wo das Ergebnis des AB-Abgleichs stehen soll.
