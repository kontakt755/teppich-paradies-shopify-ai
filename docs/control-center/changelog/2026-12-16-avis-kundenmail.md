## 2026-12-16 · Kunden bekommen den Liefertermin der Spedition automatisch per E-Mail

- **Geaendert:** Kündigt Lieferant A eine Lieferung direkt zum Kunden an, bekommt der Kunde von selbst eine E-Mail mit
  Tag und Zeitfenster (aus 12:54 Uhr wird „zwischen 12 und 14 Uhr“). Nur für Shop-Bestellungen. Nennt der Lieferant
  später eine andere Zeit, geht eine Korrektur raus; dieselbe Zeit kommt nie doppelt. Die Mail steht im Verlauf.
- **Getestet:** neue Tests in `avis-termin.test.mjs`, Probelauf gegen die echten Avisierungen seit 26.10.: richtige
  Bestellungen erkannt, Lieferungen an Kettler, Laden und zur Abholung ohne Mail.
- **Risiken/Annahmen:** Das Postfach wird alle zwei Stunden gelesen; eine sehr späte Avisierung kann den Kunden erst am
  Morgen erreichen. Avisierungen ohne Uhrzeit lösen keine Mail aus. Schalter `avisMail`, ohne Eintrag trocken.
- **Nächste Stufe:** keine.
