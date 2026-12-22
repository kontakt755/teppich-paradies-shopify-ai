## 2026-12-22 · Belege buchen den Versand: Lieferort beachten, Trockenlauf nennt Gründe (w-568)

- **Geändert:** Das stille Abhaken (seit 04.12.2026) bucht auf keinem seiner drei Wege mehr, wenn ein Lieferschein Abholung,
  Laden oder Kettler nennt (gilt für alle Ware dieses Lieferanten in der Bestellung), und lässt Positionen aus, die Shopify
  teilweise als versendet führt. Nennt der auslösende Lieferschein den Kunden, wird ohne Versandmail gebucht (die Ware ist da,
  Entscheidung 22.12.2026). Je Buchung eine Protokollzeile mit Beleg. `npm run -s belege -- still --einzeln` zeigt Bestellungen
  und Gründe.
- **Getestet:** `docs/ai-dashboard/tests/belegvermerke.test.mjs`, `docs/ai-dashboard/tests/lieferbelege.test.mjs`; Trockenlauf
  gegen die Betriebsdaten (nur lesend).
- **Risiken/Annahmen:** Nur weniger Buchungen und weniger Mails, nie mehr. Kommt nach einem
  Abhol-Schein ein korrigierter Schein, muss von Hand gebucht werden. Der Lieferort wird nur beim Lieferscheinformat von
  Lieferant A erkannt. Ein Lieferschein kann wie bisher buchen, bevor sein PDF gelesen ist; dann geht auch die Mail raus.
- **Nächste Stufe:** Sammelrechnungen nennen Rollenware in laufenden Metern, die Bestellung in m² – die volle Menge ist dort
  nicht nachweisbar, `sammelBuchen` bucht sie deshalb nicht.
