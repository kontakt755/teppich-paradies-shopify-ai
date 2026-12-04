## 2026-12-04 · Belege haken mit ab: „AB da“ und „Rechnung da“ automatisch, „vermutlich versendet“ mit einem Klick

- **Geändert:** Ist ein Lieferantenbeleg einer Shop-Bestellung sicher zugeordnet, vermerkt der Dashboard-Dienst an der
  Position selbst „AB da“ (mit Datum; der Liefertermin laut AB ist im Dialog „AB prüfen“ vorbelegt) und „Rechnung da“.
  Bei Lieferanten, die laut Team am Versandtag berechnen (Stammdaten `rechnungAmVersandtag`), zeigt die Bestellliste
  gelb „vermutlich versendet (Rechnung vom …)“ mit „Versand buchen“ (öffnet den Versand-Dialog) und „stimmt nicht“;
  geht die Ware zum Kettler oder zu uns, steht dort „vermutlich unterwegs zu uns“ ohne Versandknopf. Bestellnummer und
  Liefertermin werden jetzt auch aus dem Beleg-PDF gelesen. Neu: `npm run -s belege -- vermerke | messung | schalter`.
  Der Sekretär-Bericht nennt eine Zeile mit den Zahlen.
- **Getestet:** `docs/ai-dashboard/tests/belegvermerke.test.mjs`, `operations/tests/belegvermerke.test.mjs`
  (Fehlzuordnung, Teilmenge, Kettler-Ziel, Großhändler, Wiederholungslauf, Rücknahme, Trockenmodus), `npm run -s pruefen`,
  Probelauf gegen die echten Belege im Trockenmodus.
- **Risiken/Annahmen:** Der Dienst setzt nie einen Schritt, bestätigt nie eine AB und bucht nie in Shopify. „Rechnung am
  Versandtag“ ist eine Erfahrung des Teams für drei Hersteller, kein Beleg – die Messung läuft mit. Mehrere Positionen
  eines Lieferanten ohne lesbare Mengen im Beleg bleiben bewusst beim Klick. Schalter ohne Datei: trocken.
- **Nächste Stufe:** Stufe 3 (Versandmeldung mit Sendungsnummer setzt „versendet“) erst nach Auswertung der Messung,
  ab 18.12.2026 (Werkbank).
- Codex-Review Runde 2 (3 P2): „Rückstand“/„Nachlieferung“ im Beleg-PDF stoppen wie eine Teilrechnung; die Messung
  zählt nur Vorschläge, die es geben konnte (nicht Lagerware, nicht erst nach „Bestellt“ erfasst, Feld `beiStatus`);
  der Dialog „AB prüfen“ belegt den Termin des gewählten Belegs vor, nie den eines gesperrten oder fremden Vermerks.
