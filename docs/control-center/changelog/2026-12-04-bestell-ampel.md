## 2026-12-04 · Bestellliste mit Ampel: „Wir sind dran“ und „Wartet auf Lieferant“ (#2616)

- **Geaendert:** Kunden › Bestellungen zeigt je Bestellung einen Punkt (rot, gelb oder leer) mit Grund und
  nächstem Handgriff. Die offene Liste ist geteilt: oben „Wir sind dran“, darunter „Wartet auf Lieferant“ als
  Einzeiler. „Dringendes zuerst“ ist die Voreinstellung. Von Hand abgehakte Bestellungen ohne Versandbuchung
  kommen nach 7 Tagen gelb zurück. Über der Liste steht ein Hinweis, wenn Bestelldaten oder Lieferantenpost
  nicht aktuell sind. Die übliche Lieferzeit je Lieferant ersetzt 7/14 Tage, sobald sie in den Stammdaten steht.
  Andere Module hängen eigene Gründe über `lib/bestell-zusatzgruende.mjs` ein.
- **Getestet:** `npm run -s pruefen` grün; `dashboard:test` 1684 bestanden (neu `tests/bestell-ampel.test.mjs`,
  9 Fälle); `dashboard:pruefen` für `kunden?tab=bestellungen` und `&bart=ware` bei 1440 und 390 px ohne
  JS-Fehler und ohne seitliches Scrollen, Screenshots gesichtet.
- **Risiken/Annahmen:** Schwellen 7 Tage (Ware liegt, Haken, Zahlung offen) und die Umrechnung der Lieferzeit
  (Werktage × 7/5, rot eine Woche später) sind vorläufig. Einkauf, Heute und Packstation rechnen weiter mit
  7/14 Tagen. Ein Kundentermin wirkt erst, wenn die Zeile `kundentermin` trägt.
- **Naechste Stufe:** Lieferzeiten je Lieferant eintragen (Werkbank), Lieferzeit in den übrigen Ansichten
  durchreichen, Zusatzgründe „Termin offen“ und „Vermutlich versendet“ durch ihre Module befüllen.
