## 2026-12-29 · Dieselzuschlag der Spedition wird werktags nachgesehen

- **Geändert:** Der Dienst sah nur montags und dienstags um 9:30 Uhr nach. In der Feiertagswoche KW 53 stand der Wert dann noch nicht auf der Seite der Spedition, und der Zuschlag wäre die ganze Woche abgelaufen geblieben. Jetzt sieht er montags bis freitags nach. Steht der Wert schon in der Datei, ändert der Lauf nichts.
- **Getestet:** `plutil -lint` für die Vorlage, `npm run -s pruefen`.
- **Risiken/Annahmen:** Veröffentlicht die Spedition gar keinen Wert für die Woche, bleibt die Störung sichtbar; es wird nie geraten.
- **Nächste Stufe:** keine.
