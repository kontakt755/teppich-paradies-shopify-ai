## 2026-12-09 · Belege: Vermerk „AB da“ auch bei Zuordnung über die Herstellernummer

- **Geaendert:** Nennt die AB die Artikelnummer des Herstellers (unsere SKU endet darauf), setzt der Vermerklauf jetzt „AB da“ samt Liefertermin-Vorschlag – mit demselben eindeutigen Abgleich, über den „Bestellt laut AB“ bucht (eine gemeinsame Funktion `eindeutigeZeile`). Rechnung und Versandmeldung bleiben bei der vollen Artikelnummer.
- **Getestet:** `node --test docs/ai-dashboard/tests/beleg-bestellt.test.mjs docs/ai-dashboard/tests/belegvermerke.test.mjs operations/tests/bestellt-laut-beleg.test.mjs operations/tests/belegvermerke.test.mjs` (86 von 86, zwei neue Tests für den kombinierten Ablauf), `npm run -s pruefen`. Lesender Vergleich der geplanten Vermerke alt gegen neu im PR.
- **Risiken/Annahmen:** Nur der Hinweis „AB da“ ist betroffen; kein Schritt, keine Versandbuchung.
- **Nächste Stufe:** keine geplant.
