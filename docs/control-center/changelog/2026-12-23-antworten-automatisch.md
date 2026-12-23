## 2026-12-23 · Angeklickte Antworten stehen von selbst in der Entscheidungsliste

- **Geändert:** Beantwortet der Benutzer in Claude Code eine anklickbare Frage, speichert ein Hook Frage und Antwort in der Entscheidungsliste aller Chats. „Entscheidungen“ zeigt je die 10 letzten bewussten und automatischen Einträge.
- **Getestet:** neue Tests `antworten-merken` über den echten Hook-Befehl; `npm run -s pruefen`.
- **Risiken/Annahmen:** Rückfragen, Aufschub („später“) sowie erkennbare Zugangs- und Kundendaten werden nicht gespeichert; Namen ohne Anrede erkennt der Hook nicht. Ein Klick beantwortet nie eine offene Frage der Liste, das macht nur `antwort <id>`. Einträge aus Chats sieht im Control Center nur der Inhaber. Getippte Antworten im Chat trägt weiter der Chat ein. Codex und Gemini haben den Hook nicht. Ein gespeicherter Klick ist Auskunft, keine Freigabe.
- **Nächste Stufe:** keine.
