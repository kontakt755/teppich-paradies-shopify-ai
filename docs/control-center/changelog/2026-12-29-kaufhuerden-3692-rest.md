## 2026-12-29 · Drei weitere Kaufhürden im Shop behoben (Issue 3692)

- **Geändert:**
  - Meter am Handy: Wer „4,5“ ins Zentimeterfeld tippt, bekommt einen Knopf „4,50 m übernehmen“. Die Zifferntastatur hat kein „m“. Umgerechnet wird nur auf Tipp. Den Knopf gibt es nur bei Komma/Punkt oder einer ganzen Zahl unter 10 (dann nach kurzer Tipppause), sonst bleibt der Texthinweis; Vorleseprogramme sagen ihn an. Gilt für Länge und Raumbreite bei Rollenware und für die Raumhilfe bei Rolle und Paket.
  - Größenfilter in „Teppiche in Standardgrößen“: Bei einer Größe mit wenigen Teppichen steht der Weg in die nächste gut bestückte Größe da, wie in der Suche (200 × 300 → 200 × 290 cm). Nicht, wenn zusätzlich Farbe, Preis oder anderes gefiltert ist, der Link nähme das nicht mit. Die Sortierung bleibt erhalten.
  - Maßteppich und Rollenware: „Nicht hinzugefügt“ und der Grund bleiben stehen, bis der Kunde etwas ändert oder erneut tippt. Der Knopf ist sofort wieder frei. Ist das Maß inzwischen leer oder ungültig, steht stattdessen der nächste Schritt da.
- **Getestet:** `qa/tests/kaufhuerden-3692.test.mjs` in Chromium und WebKit (390, 768, 1024, 1440 px); `npm run -s pruefen`; Klickstrecke in einem Development-Theme.
- **Risiken/Annahmen:** Die Liste der gut bestückten Größen steht fest in `snippets/tp-suche-masse.liquid` (gezählt am 29.12.2026).
- **Nächste Stufe:** Der Läufer-Rechner räumt seine Meldung weiter nach 3 bzw. 8 s weg.
