## 2026-12-23 · Rechnungsprüfung: Sammelrechnungen je Vorgang, Gutschriften, Kettelsatz (noch ausgeschaltet)

- **Geaendert:** Der Prüfer kann Sammelrechnungen von Lieferant A je Vorgang gegen die passende AB prüfen, Zuschläge auf
  den Betrag vergleichen und doppelt berechnete Vorgänge melden. Kleine Vorgänge ohne AB stehen sichtbar in der
  Wochenzeile. Kettelzeilen lassen sich gegen einen vereinbarten Satz je Meter prüfen. Beides startet erst mit einem
  Eintrag in der privaten Einstellung. Rechnungen nur aus kleinen Vorgängen ohne AB heißen „nicht verglichen“, nie
  „passt“. Nach dem Einschalten gehen keine Mails über ältere Rechnungen raus. Gutschriften stehen an der Rechnung, zu der sie gehören.
- **Getestet:** `operations/tests/rechnungspruefung-vorgang.test.mjs` und `rechnungspruefung.test.mjs` (erfundene Belege),
  dazu ein Trockenlauf über das Archiv, nur lesend: mit der heutigen Einstellung je Rechnung dasselbe Ergebnis wie vorher.
- **Risiken/Annahmen:** Doppelte Berechnung wird nur gegen Rechnungen erkannt, die schon mit der neuen Einstellung
  geprüft sind.
- **Nächste Stufe:** Einschalten nach Entscheidung des Inhabers.
