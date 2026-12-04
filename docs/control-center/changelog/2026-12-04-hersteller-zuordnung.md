## 2026-12-04 · Produktsuche zeigt den echten Hersteller

- **Geaendert:** Die Produktdetailseite der Produktsuche zeigt einen Kasten „Hersteller“ mit
Herstellerprodukt, Beleg, Sicherheit (belegt/wahrscheinlich/nicht belegt) und Links zu
Hersteller und Datenblatt. Quelle ist die lokale Datei `hersteller/zuordnung.json` im
Privatordner (Recherche je Linie für Lieferant A und C); im Repository stehen keine Namen.

- **Getestet:** `docs/ai-dashboard/tests/lexikon-hersteller.test.mjs` (API mit/ohne Datei, Ausgabe escaped), `npm run dashboard:test`, `npm test`.

- **Risiken/Annahmen:** Fehlt die Datei, bleibt der Kasten weg. Die Zuordnung wird nicht
automatisch neu erzeugt, sondern nach einer Recherche ersetzt.

- **Nächste Stufe:** Suche über Herstellerprodukt; Abgleich der Produktdaten mit den Datenblättern.
