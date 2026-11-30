## 2026-11-30 · Rechnungsprüfung: drei weitere Beleg-Layouts lesbar (#2301)

- **Geaendert:** Strenge Leser für die drei Lieferanten mit den meisten nicht lesbaren Belegen
  (`operations/lib/rechnung-layouts.mjs`): Preis je m² mit Fläche in eigener Zeile, verklebte Spalten mit Fläche im
  Positionsblock, AB mit Stückpreis je Maßanfertigung. Geht eine Zahl nicht auf, bleibt es „nicht lesbar – bitte
  ansehen“.
- **Getestet:** `operations/tests/rechnung-layouts.test.mjs` (erfundene Belege) und `rechnungspruefung.test.mjs`.
  Auf dem echten Bestand (nur lesend, nur Zahlen): November nicht prüfbar 43 → 31, passt 16 → 28; Oktober 44 → 34;
  September 32 → 31; Abweichungen unverändert. Bei den 23 neu bestandenen Rechnungen entspricht die gelesene Summe
  dem Archivbetrag, und ein um 10 % erhöhter Positionsbetrag wird in 31 von 31 Fällen gemeldet.
- **Risiken/Annahmen:** Nicht lesbar bleiben u. a. eine Zuschnitt-AB, in deren Text eine Kostenzeile fehlt, und die
  Layouts kleinerer Lieferanten. „Keine AB gefunden“ (vor allem ein Großhändler ohne AB per Mail) ändert sich nicht.
- **Nächste Stufe:** Nach vier Wochen Probebetrieb auf falsche Abweichungen prüfen.
