## 2026-12-04 · Hersteller-Rechnung wird im PDF gelesen und hakt automatisch ab

- **Geändert:** Auf Wunsch des Benutzers („wenn Rechnung vom Hersteller kommt, ist es immer schon raus … immer
  automatisch abhaken“). Das Beleg-PDF wird genauer gelesen: unsere Bestellnummer auch aus „Ihre Referenz“, „Ihre
  Kommission“ und „Referenznummer“ (ohne „#“), das Lieferziel aus der Versand-/Lieferanschrift und die Sendungsnummer.
  Nennt die Rechnung eines Herstellers den Kunden als Lieferziel, bucht der Dienst die Bestellung als versendet – auch
  ohne Schritt „Bestellt“ und ohne Vermerk des Lieferziels. Eine Buchung je Bestellung statt je Position; ist der
  Beleg älter als zehn Tage, ohne Kundenmail.
- **Getestet:** Erkennung an den Formaten dreier Hersteller (erfundene Daten), Direktbuchung mit allen Ausschlüssen,
  Dienstlauf (frischer Beleg mit Mail, alter ohne, zweiter Lauf bucht nichts); `npm run -s pruefen`.
- **Risiken/Annahmen:** „Rechnung = Ware ist raus“ ist die Erfahrung des Benutzers für Hersteller. Das Lieferziel
  gilt erst als Kunde, wenn die Postleitzahl der Lieferadresse der Bestellung im Anschriftfeld der Rechnung steht. Berechnet ein Hersteller Positionen
  einzeln, bucht die erste Rechnung nur bei einer einzigen offenen Position automatisch.
- **Nächste Stufe:** Avisierungs-Mail des Herstellers D als eigener Auslöser; Mengen aus dem PDF abgleichen.
- Codex-Review Runde 1 (2 P1, 1 P2) behoben: Abgleich mit der Postleitzahl der Lieferadresse statt „fremde PLZ“,
  vermerkter Lieferweg zum Kettler schließt aus, Mengenprüfung unabhängig vom Schritt, `stillStreng` gilt auch hier.
- Codex-Review Runde 2 (3 P1) behoben: Belegzeilen müssen zum Artikel passen (Herstellernummer in unserer SKU zählt), ein Teil-Beleg gleich welcher Art sperrt die Bestellung, nur die neueste Rechnung je Bestellung und Lieferant zählt.
- Codex-Review Runde 3 (2 P1) behoben: Artikelnummern werden ganz verglichen und Belegzeilen eindeutig zugeordnet; `stillStreng` beachtet auch im Direktweg ungelesene PDFs. Diese Korrektur ist nicht mehr von Codex gegengelesen (drei Runden ausgeschöpft).
