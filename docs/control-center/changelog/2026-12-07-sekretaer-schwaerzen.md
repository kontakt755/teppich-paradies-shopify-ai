## 2026-12-07 · Sekretär-Fragen: Schwärzen erkennt mehr Anschriften und Preise

- **Geändert:** Bevor eine freie Telegram-Frage an die KI geht, schwärzt `schwaerzen` jetzt auch Postleitzahl mit Ort in Großbuchstaben (z. B. „16515 ORANIENBURG“) und Beträge ohne Währungszeichen, wenn ein Preiswort davorsteht (Preis, EK, VK, Summe …) oder eine Einheit folgt (je m², pro lfm …). Ersatzregeln dürfen dafür eine Funktion sein.
- **Getestet:** `operations/tests/sekretaer-frage.test.mjs` (30/30, neuer Fall aus Codex-Review Runde 4 zu #2722), `npm run -s pruefen -- --ohne themecheck`.
- **Risiken/Annahmen:** Gewöhnliche Zahlen ohne Preiswort bleiben stehen (Mengen, Maße); dadurch kann ein nackter Betrag ohne Kontext durchrutschen.
- **Nächste Stufe:** keine.
