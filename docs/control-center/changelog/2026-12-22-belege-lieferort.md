## 2026-12-22 · Belege buchen den Versand: Lieferort zählt, Trockenlauf nennt Gründe (w-568)

- **Geändert:** Das stille Abhaken (seit 04.12.2026) bucht nie mehr, wenn der Lieferschein Abholung, Laden oder Kettler nennt
  oder Shopify die Position schon ganz oder teilweise als versendet führt. Neuer Schalter `lieferort` (Standard aus): Nennt der
  Lieferschein den Kunden als Lieferort, wird auch ohne vermerktes Lieferziel gebucht, dann ohne Kundenmail (die Ware ist da).
  Je Buchung eine Protokollzeile mit Beleg. `npm run -s belege -- still --einzeln` zeigt Bestellungen und Gründe.
- **Getestet:** `docs/ai-dashboard/tests/belegvermerke.test.mjs`, `docs/ai-dashboard/tests/lieferbelege.test.mjs`,
  `operations/tests/belegvermerke.test.mjs` (alle Sperrfälle, Obergrenze, zweiter Lauf, storniert); Trockenlauf auf einer
  Kopie der Betriebsdaten.
- **Risiken/Annahmen:** Der Lieferort wird nur beim Lieferscheinformat von Lieferant A erkannt. Ohne den Schalter kann ein
  Lieferschein buchen, bevor sein PDF gelesen ist (wie bisher).
- **Nächste Stufe:** Schalter nach Freigabe einschalten. Sammelrechnungen nennen Rollenware in laufenden Metern, die Bestellung
  in m² – dort ist die volle Menge nicht nachweisbar, `sammelBuchen` bucht sie deshalb nicht.
