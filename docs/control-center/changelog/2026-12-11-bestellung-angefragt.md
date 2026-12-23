## 2026-12-11 · „Angefragt – noch nicht bestellen“ je Bestellung

- **Geaendert:** Eine Warenbestellung lässt sich als angefragt vermerken (Kunden › Bestellungen, beim nächsten Schritt). Dann steht oben auf jeder Seite ein roter Kasten „NICHT bestellen“, Bestellnachricht und „bestellt“ sind gesperrt, der Bestell-Assistent schlägt die Ware nicht vor. „Antwort ist da“ hebt alles auf. Ablage nur lokal (`bestell-warten.json`). Muster sind nicht betroffen; Belege vom Lieferanten werden weiter gebucht.
- **Getestet:** `docs/ai-dashboard/tests/bestell-warten-api.test.mjs`, `npm run -s pruefen`, Sichtprüfung Desktop und Handy.
- **Risiken/Annahmen:** Wer außerhalb des Control Centers bestellt (Telefon, Portal), wird nicht technisch gesperrt.
- **Nächste Stufe:** keine.
