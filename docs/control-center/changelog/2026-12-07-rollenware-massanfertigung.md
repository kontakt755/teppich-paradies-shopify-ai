## 2026-12-07 · Warenmail: Fakturasperre entfällt bei jeder Maßanfertigung

- **Geändert:** Eine Maßanfertigung mit Einfassung (Teppich nach Maß) zählt in der Bestellübersicht immer als Rollenware, auch ohne bekannte Rollenbreite. Bisher hing es an „_Zuschnitt aus Rolle“ oder `custom.rollenbreite`; beides fehlt oft (der Konfigurator schreibt die Rolle seit 14.10. nicht mehr). Dadurch stand bei echten Maßteppichen von Lieferant A noch die Fakturasperre in der Bestellmail.
- **Getestet:** `operations/tests/lieferanten.test.mjs` (Maßteppich ohne Rollenbreite: Rollenware, keine Fakturasperre), `npm run -s pruefen`. Echte Bestellung lokal nachgerechnet.
- **Risiken/Annahmen:** Annahme: jede Maßanfertigung mit Einfassung wird aus Teppichboden geschnitten. Die Fakturasperre ist ohnehin eine Einstellung je Lieferant.
- **Nächste Stufe:** Rollenbreite am Produkt pflegen, wo sie fehlt.
