## 2026-12-31 · Blockierter Gedächtnis-Abgleich meldet sich nach 30 Minuten

- **Geändert:** Bleibt im Gedächtnis-Ordner eine Git-Sperrdatei liegen, scheitert jeder Abgleich. Das Control Center meldete das erst nach 24 Stunden als „nicht hochgeladen“. Jetzt steht nach 30 Minuten „Abgleich blockiert“ da. Anlass: Am 31.12. hing der Abgleich gut fünf Stunden unbemerkt.
- **Getestet:** neuer Test für frische, alte und entfernte Sperrdatei, `npm run -s pruefen`.
- **Risiken/Annahmen:** Es wird nur gemeldet, nichts gelöscht.
- **Nächste Stufe:** keine.
