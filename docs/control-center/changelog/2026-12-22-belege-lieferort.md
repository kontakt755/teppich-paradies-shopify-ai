## 2026-12-22 · Belege buchen den Versand: Lieferort zählt, Trockenlauf nennt Gründe (w-568)

- **Geändert:** Das stille Abhaken (seit 04.12.2026) bucht auf keinem seiner drei Wege mehr, wenn die jüngste Fassung des
  Lieferscheins Abholung, Laden oder Kettler nennt; über Vermerk und Rechnung auch nicht, wenn Shopify die Position schon ganz
  oder teilweise als versendet führt. Neuer Schalter `lieferort` (Standard aus): Steht auf dem Lieferschein die Lieferadresse der
  Bestellung (PLZ und Straße), wird auch ohne vermerktes Lieferziel gebucht, dann ohne Kundenmail (die Ware ist da); eine andere
  Anschrift oder ein ungelesenes PDF hält an. Je Buchung eine Protokollzeile mit Beleg.
  `npm run -s belege -- still --einzeln` zeigt Bestellungen und Gründe.
- **Getestet:** `docs/ai-dashboard/tests/belegvermerke.test.mjs`, `docs/ai-dashboard/tests/lieferbelege.test.mjs`,
  `operations/tests/belegvermerke.test.mjs`, `operations/tests/lieferort.test.mjs`; Trockenlauf gegen die Betriebsdaten (nur
  lesend); Anschrifterkennung an neun echten Lieferscheinen (PLZ neunmal, Straße achtmal gelesen).
- **Risiken/Annahmen:** Der Lieferort wird nur beim Lieferscheinformat von Lieferant A erkannt. Ohne den Schalter kann ein
  Lieferschein buchen, bevor sein PDF gelesen ist (wie bisher). Steht keine lesbare Straße auf dem Schein, geht wie bisher eine Mail raus.
  Neu gespeichert werden PLZ und normalisierte Straße des Lieferscheins (nur in der privaten Ablage).
- **Nächste Stufe:** Schalter nach Freigabe einschalten. Sammelrechnungen nennen Rollenware in laufenden Metern, die Bestellung
  in m² – dort ist die volle Menge nicht nachweisbar, `sammelBuchen` bucht sie deshalb nicht.
