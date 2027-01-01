## 2026-12-29 · Drei kleine Kaufhürden im Shop behoben

- **Geändert:**
  - Paketrechner: Scheitert das Einlegen, springt die Meldung ins Bild. Bisher stand sie am Handy unter dem Bildrand, wenn der Kauf über die untere Leiste kam.
  - Boden-Finder, Frage 3: „Weiter“ geht auch, wenn nur ein Raum gewählt ist. Bisher blieb der Knopf grau. Der gewählte Raum steht jetzt auch im WhatsApp-Text und im Hinweis vor dem Formular.
  - Warenkorb: Teppiche nach Maß mit Festpreis-Zeile bekommen wieder den Unterlagen-Tipp und passende Unterlagen statt Sockelleisten. Der Festpreis-Artikel hat keinen Produkttyp und wird jetzt an seinem Tag erkannt.
- **Getestet:** neue Fälle in `kaufweg-kleine-haertungen`, `boden-finder-wettlauf` und `cart-passend-dazu`, am alten Stand rot; `npm run -s pruefen`.
- **Risiken/Annahmen:** Festpreis-Zeilen sind immer gekettelte Teppiche (`apps/tp-festpreis/README.md`).
- **Nächste Stufe:** keine.
