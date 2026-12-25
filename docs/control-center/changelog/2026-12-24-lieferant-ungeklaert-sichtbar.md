## 2026-12-24 · Position ohne Lieferant bleibt in der Bestelluebersicht sichtbar

- **Geaendert:** Offene Ware mit Artikelnummer, aber ohne zugeordneten Lieferanten macht die Auftragsampel und die
  Positionsampel rot ("Lieferant nicht zugeordnet"; bisher gruen). Die Bestellung steht damit auch in "Einkauf klaeren"
  (mit diesem Grund) und im Sekretaer-Bericht (dort wie bisher nur die Nummer). Der Grund gilt nur, solange vor dem
  Bestellen noch jemand klaeren muss: nicht bei schon bestellter oder eingetroffener Ware, gesperrten Mustern, eigenem
  Bestand, Restposten, Bestandsabgang und Route ohne Einkauf. Uebrige Positionen derselben Bestellung behalten ihre
  To-dos (Nachhaken, Rausgeben, Ueberfaellig-Meldung). Das stille Abhaken laut Beleg bleibt unveraendert.
- **Getestet:** Je Regel ein Test mit Rueckbau-Probe; Vergleich am aktuellen Bestellexport ohne Unterschied (Ampeln,
  To-dos, Nachlauf, Liste); Probe mit kuenstlich entfernten Lieferanten; `npm run pruefen`.
- **Risiken/Annahmen:** Faellt im Export nur die Lieferantenabfrage aus, gilt ein gesetzter Verweis nicht als fehlend.
  Das Auftragsband liest die Lieferantenliste jetzt aus dem Export. Muster ohne Lieferant stehen wie bisher nicht in
  "Einkauf klaeren" (ihre Klaerung meldet die Musterautomatik).
- **Naechste Stufe:** keine.
