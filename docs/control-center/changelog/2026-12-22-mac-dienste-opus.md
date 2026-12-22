## 2026-12-22 · Mac-Dienste mit Opus statt Sonnet

- **Geändert:** Alle Dienste, die Claude starten (Läufe aus `claude-lauf.mjs`, Sekretär-Fragen, Google-Bewertungen, WhatsApp-Dolmetscher, KI-Stand), nutzen jetzt Opus (Benutzer 2026-12-22). Zeitlimits, Stufe, Werkzeuglisten und Wachen sind unverändert.
- **Getestet:** `npm run -s pruefen`; Übersetzung mit Opus neunmal echt gelaufen, 1 bis 2 Sekunden, einmal 16 (Zeitlimit 90).
- **Risiken/Annahmen:** Opus verbraucht mehr vom Wochenlimit. `opus` ist der Alias der installierten Claude-Version und derzeit Opus 5.5. Zurück ohne Codeänderung für `claude-lauf.mjs`: `TP_ROUTINE_MODELL=sonnet`.
- **Nächste Stufe:** Verbrauch nach einer Woche im Control Center ansehen.
