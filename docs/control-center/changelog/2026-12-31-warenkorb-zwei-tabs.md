## 2026-12-31 · Warenkorb in zwei Tabs: Ein alter Tab setzt keine Menge mehr zurück

- **Geändert:** Rest aus #3566, kleine Fassung aus dem Prototyp #3729 (`assets/component-cart-items.js`).
  - „Zur Kasse“ schickt nur noch Mengen mit, die von der gezeichneten Seite abweichen. Bisher gingen alle gezeigten Mengen mit: Stand im zweiten Tab schon 8, wurde daraus still wieder 2. War der Warenkorb dort geleert, kam die Fehlerseite 422.
  - Eine getippte, aber nicht gemeldete Menge geht weiter mit. Ging die Antwort auf eine Mengenänderung verloren, gilt weiter, was der Kunde sieht.
- **Getestet:** `qa/tests/warenkorb-zwei-tabs.test.mjs` in Chromium und WebKit, 390 und 1440 px. Die Kassen-Attrappen der Warenkorb-Tests rechnen jetzt den gespeicherten Warenkorb mit, wie am 31.12.2026 im echten Shop gemessen.
- **Risiken/Annahmen:** Der alte Tab zeigt weiter den alten Stand, bis der Kunde etwas ändert oder neu lädt; „+“ rechnet dort auf der alten Menge. Nicht am echten iPhone geprüft. Ohne JavaScript bleibt alles wie bisher.
- **Nächste Stufe:** live ab 11.01.2027, nach #3703 und #3728, vor der Kern-Ruhe ab 18.01.
